// Cadastro de recebimento da empresa; nunca usa a identidade bancária do operador/admin.
import { useEffect, useState } from 'react'
import { api } from '../../lib/api'
import Card, { CardBody } from '../../components/ui/Card'
import Input, { Select } from '../../components/ui/Input'
import Button from '../../components/ui/Button'
import { BANCOS, codigoDoNome, AddressFields, PessoaFisicaFields, mergeKyc } from '../Perfil'

const VAZIO = { document_type: 'cnpj', document_number: '', birth_date: '', bank_name: '', bank_agency: '', bank_account_number: '', bank_account_type: '', bank_document: '', pix_key_type: '', pix_key: '' }
const labels = {apto:'Apto a receber com split',analise:'Cadastro em análise',recusado:'Verificação recusada',suspenso:'Recebedor suspenso',desconhecido:'Status indisponível'}

export default function Conta({companyId = null, ehAdmin = false}) {
  const [form, setForm] = useState(VAZIO)
  const [kyc, setKyc] = useState(() => mergeKyc())
  const [profile, setProfile] = useState(null)
  const [status, setStatus] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [verifyUrl, setVerifyUrl] = useState('')
  const pj = form.document_type === 'cnpj'

  useEffect(() => {
    let mounted = true
    Promise.all([api.getCompanyReceiving(companyId), api.getCompanyReceivingStatus(companyId)])
      .then(([data, state]) => {
        if (!mounted || !data) return
        setProfile(data); setStatus(state)
        setForm(Object.fromEntries(Object.entries(VAZIO).map(([k,v]) => [k, data[k] ?? v])))
        setKyc(mergeKyc(data.recipient_kyc))
      }).catch(e => { if(mounted) setError(e.message) })
      .finally(() => { if(mounted) setLoading(false) })
    const url = new URL(window.location.href)
    const mp = url.searchParams.get('mp')
    if (mp) {
      setMessage(mp === 'connected' ? 'Mercado Pago: autorização concluída.' : 'Não foi possível concluir a autorização do Mercado Pago.')
      url.searchParams.delete('mp'); url.searchParams.delete('motivo')
      window.history.replaceState({}, '', url)
    }
    return () => { mounted = false }
  }, [companyId])

  const campo = k => ({ value: form[k], onChange: e => setForm(f => ({...f,[k]:e.target.value})) })
  function setKycPath(path,value) {
    setKyc(prev => {
      const next = structuredClone(prev)
      const parts = path.split('.')
      let node = next
      for(const key of parts.slice(0,-1)) { node[key] ||= {}; node = node[key] }
      node[parts.at(-1)] = value
      return next
    })
  }
  async function saveProfile() {
    await api.saveCompanyReceiving({...Object.fromEntries(Object.entries(form).map(([k,v])=>[k,String(v).trim() || null])),recipient_kyc:{...kyc,kind:pj?'company':'individual'}}, companyId)
  }
  async function action(fn) {
    if(busy) return
    setBusy(true); setMessage(''); setError(''); setVerifyUrl('')
    try { await fn() } catch(e) { setError(e.message || 'Não foi possível concluir a operação.') } finally { setBusy(false) }
  }
  const save = e => { e.preventDefault(); action(async()=>{await saveProfile();setMessage('Dados de recebimento salvos.')}) }
  const register = () => action(async()=>{
    await saveProfile()
    await api.registerCompanyRecipient()
    setStatus(await api.getCompanyReceivingStatus(companyId))
    setMessage('Cadastro enviado ao Pagar.me. Confira o status.')
  })
  const refresh = () => action(async()=>setStatus(await api.getCompanyReceivingStatus(companyId)))
  const verify = () => action(async()=>{
    const {url} = await api.companyRecipientKyc()
    if(!url) throw new Error('Link indisponível.')
    setVerifyUrl(url)
  })
  const connect = () => action(async()=>{
    const {url} = await api.getMpConnectUrl()
    if(!url) throw new Error('Não foi possível iniciar a autorização.')
    window.location.assign(url)
  })
  const disconnect = () => action(async()=>{
    if(!window.confirm('Desconectar a conta Mercado Pago da empresa?')) return
    await api.disconnectMp()
    setProfile(await api.getCompanyReceiving(companyId))
    setMessage('Mercado Pago desconectado.')
  })
  if(loading) return <p className="text-sm text-gray-600">Carregando dados de recebimento…</p>
  if(!profile) return <p role="alert" className="text-sm text-red-600">{error || 'Não foi possível carregar os dados da empresa.'}</p>
  return (
    <div className="space-y-4">
      <Card><CardBody>
        <h2 className="font-semibold text-gray-900">Recebimento via Mercado Pago</h2>
        <p className="text-sm text-gray-500 mt-2">Autorize a conta Mercado Pago da própria empresa.</p>
        <p className="text-sm mt-2">{profile.mp?.connected?'Conta conectada':profile.mp?.configured?'Conta não conectada':'Integração indisponível na plataforma.'}</p>
        {ehAdmin ? <p className="text-xs text-gray-500 mt-2">Para conectar ou desconectar, entre com o login da empresa.</p> : (
          <div className="mt-3">
            {profile.mp?.connected ? <Button type="button" disabled={busy} onClick={disconnect}>Desconectar Mercado Pago</Button> :
              <Button type="button" disabled={busy || !profile.mp?.configured} onClick={connect}>Conectar Mercado Pago</Button>}
          </div>
        )}
      </CardBody></Card>
      <form onSubmit={save} className="space-y-4">
        <Card><CardBody>
          <h2 className="font-semibold text-gray-900">Recebimento via Pagar.me</h2>
          <p className="text-sm text-gray-500 mt-2">Preencha os dados do titular para cadastrar a empresa como recebedora. O cadastro não altera a regra atual de repasses dos operadores vinculados.</p>
          <fieldset disabled={busy || status?.registered} className="space-y-3 mt-4 min-w-0">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select label="Tipo de recebedor" {...campo('document_type')}>
                <option value="cpf">Pessoa Física (CPF)</option><option value="cnpj">Pessoa Jurídica (CNPJ)</option>
              </Select>
              <Input label={pj?'CNPJ':'CPF'} {...campo('document_number')} />
              <Input label={pj?'Nome cadastrado':'Nome do titular'} value={profile.full_name || ''} readOnly />
              <Input label="E-mail cadastrado" value={profile.email || ''} readOnly />
            </div>
            {pj ? <>
              <p className="text-sm font-semibold text-gray-700">Dados da empresa</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input label="Razão social" value={kyc.company_name || ''} onChange={e=>setKycPath('company_name',e.target.value)}/>
                <Input label="Nome fantasia" value={kyc.trading_name || ''} onChange={e=>setKycPath('trading_name',e.target.value)}/>
                <Input label="Faturamento anual (R$)" type="number" value={kyc.annual_revenue || ''} onChange={e=>setKycPath('annual_revenue',e.target.value)}/>
                <Input label="Data de fundação" type="date" value={kyc.founding_date || ''} onChange={e=>setKycPath('founding_date',e.target.value)}/>
                <Input label="DDD" value={kyc.phone?.ddd || ''} onChange={e=>setKycPath('phone.ddd',e.target.value)}/>
                <Input label="Telefone da empresa" value={kyc.phone?.number || ''} onChange={e=>setKycPath('phone.number',e.target.value)}/>
              </div>
              <AddressFields data={kyc.address} set={(k,v)=>setKycPath('address.'+k,v)}/>
              <p className="text-sm font-semibold text-gray-700 border-t pt-3">Sócio responsável / representante legal</p>
              <PessoaFisicaFields data={kyc.partner} set={(k,v)=>setKycPath('partner.'+k,v)} comIdentificacao/>
            </> : <>
              <Input label="Data de nascimento" type="date" {...campo('birth_date')}/>
              <PessoaFisicaFields data={kyc} set={setKycPath}/>
            </>}
            <p className="text-sm font-semibold text-gray-700 border-t pt-3">Conta bancária (destino do repasse)</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select label="Banco" value={codigoDoNome(form.bank_name)} onChange={e=>{const code=e.target.value;setForm(f=>({...f,bank_name:code?code+' - '+BANCOS.find(b=>b[0]===code)?.[1]:''}))}}>
                <option value="">Selecione</option>{BANCOS.map(([code,name])=><option key={code} value={code}>{code} - {name}</option>)}
              </Select>
              <Select label="Tipo de conta" {...campo('bank_account_type')}><option value="">Selecione</option><option value="corrente">Conta corrente</option><option value="poupanca">Poupança</option></Select>
              <Input label="Agência" {...campo('bank_agency')}/><Input label="Conta com dígito" {...campo('bank_account_number')}/>
              <Input label="CPF/CNPJ do titular" {...campo('bank_document')}/>
            </div>
            <p className="text-sm font-semibold text-gray-700 border-t pt-3">Chave PIX para repasse</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select label="Tipo de chave PIX" {...campo('pix_key_type')}><option value="">Selecione</option><option value="cpf">CPF</option><option value="cnpj">CNPJ</option><option value="email">E-mail</option><option value="phone">Telefone</option><option value="random_key">Aleatória</option></Select>
              <Input label="Chave PIX" {...campo('pix_key')}/>
            </div>
          </fieldset>
          <div className="mt-4 border-t pt-3 space-y-2">
            <p className={'text-sm '+(status?.apto?'text-green-700':'text-gray-600')}>{status?.registered?(labels[status.situacao] || 'Recebedor cadastrado'):'Recebedor ainda não cadastrado'}</p>
            {status?.registered && <p className="text-xs text-gray-500">Para alterar dados de um recebedor cadastrado, solicite ao suporte a atualização no gateway.</p>}
            {!status?.configured && <p className="text-sm text-gray-600">Pagar.me não habilitado pela plataforma.</p>}
            <div className="flex flex-wrap gap-2">
              {!status?.registered && <Button type="submit" disabled={busy || !status}>Salvar dados</Button>}
              {!status?.registered && !ehAdmin && <Button type="button" disabled={busy || !status?.configured} onClick={register}>Salvar e validar no Pagar.me</Button>}
              <Button type="button" disabled={busy} onClick={refresh}>Atualizar status</Button>
              {status?.registered && !status?.apto && !ehAdmin && <Button type="button" disabled={busy || !status.configured} onClick={verify}>Resolver pendência</Button>}
            </div>
            {ehAdmin && <p className="text-xs text-gray-500">O envio ao gateway é realizado pelo titular com o login da empresa.</p>}
            {verifyUrl && <a href={verifyUrl} target="_blank" rel="noreferrer" className="text-sm text-brand underline">Abrir verificação de identidade</a>}
          </div>
        </CardBody></Card>
      </form>
      {message && <p role="status" className="text-sm text-green-700">{message}</p>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </div>
  )
}
