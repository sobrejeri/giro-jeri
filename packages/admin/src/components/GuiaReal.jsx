import { useCallback, useEffect, useRef, useState } from 'react'
import { Bot, CheckCircle2, FileText, Loader2, RefreshCw, ShieldAlert, Trash2, ZoomIn } from 'lucide-react'
import { api } from '../lib/api'
import Button from './ui/Button'
import Card from './ui/Card'
import Modal from './ui/Modal'
import Regua from './ReguaTaxa'

// Teste com guia VERDADEIRA: uma pessoa, uma guia, duas autorizações do Admin.
const ETAPAS = ['Dados', 'Conferir', 'Guia', 'Pagar', 'Voucher']
const AMBAR = 'bg-amber-900/40 text-amber-300', AZUL = 'bg-sky-900/40 text-sky-300', VERDE = 'bg-green-900/40 text-green-300', VERMELHO = 'bg-red-900/40 text-red-300'
const ESTADO = {
  aguardando_robo: { n: 2, nome: 'Esperando o robô', cor: AMBAR, gira: true, texto: 'O robô vai abrir o portal da Prefeitura e preencher os dados. Nada é enviado nesta etapa.' },
  preenchendo: { n: 2, nome: 'Preenchendo', cor: AZUL, gira: true, texto: 'O robô está preenchendo o formulário oficial. Leva cerca de um minuto e nada é enviado ainda.' },
  revisao: { n: 2, nome: 'Sua conferência', cor: AMBAR, foto: 'revisao', texto: 'Este é o formulário oficial preenchido. Se estiver tudo certo, envie os dados. A guia ainda não será gerada.' },
  dados_liberados: { n: 2, nome: 'Enviando os dados', cor: AZUL, gira: true, foto: 'revisao', texto: 'O robô está enviando os dados. A guia ainda não será gerada.' },
  total: { n: 3, nome: 'Falta gerar', cor: AMBAR, foto: 'total', texto: 'O portal aceitou os dados e calculou a taxa. O próximo passo gera a guia de verdade.' },
  guia_liberada: { n: 3, nome: 'Gerando a guia', cor: AZUL, gira: true, foto: 'total', texto: 'O robô está gerando a guia. Não faça outro pedido.' },
  boleto: { n: 4, nome: 'Aguardando pagamento', cor: AZUL, foto: 'resultado', texto: 'A guia existe no sistema da Prefeitura. Pague pelo boleto oficial, direto para eles.' },
  pago: { n: 5, nome: 'Pago', cor: VERDE, foto: 'resultado', texto: 'O pagamento apareceu no portal. O robô está buscando o voucher.' },
  concluido: { n: 6, nome: 'Voucher pronto', cor: VERDE, foto: 'resultado', texto: 'Teste concluído: guia paga e voucher oficial emitido.' },
  conferir: { n: 3, nome: 'Conferir', cor: VERMELHO, foto: 'resultado', texto: 'Não dá para afirmar se a guia foi gerada. Não faça outro pedido.' },
  parado: { n: 2, nome: 'Parou', cor: VERMELHO, foto: 'parada', texto: 'O robô parou antes de gerar. Nenhuma guia foi criada.' },
}
ESTADO.enviando_dados = ESTADO.dados_liberados; ESTADO.gerando = ESTADO.guia_liberada
const data = (x) => String(x || '').split('-').reverse().join('/')
const reais = (c) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const hora = (x) => new Date(x).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
const hoje = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10)
const mascaraCpf = (v) => v.replace(/\D/g, '').slice(0, 11).replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2')
const CAMPO = 'mt-1.5 h-11 w-full min-w-0 rounded-lg border border-gray-700 bg-gray-900 px-3 text-base text-gray-100 [color-scheme:dark] focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30 lg:text-sm'

const LARGO = 'col-span-2 sm:col-span-1' // no celular, linha inteira: CPF e telefone não cabem em meia

function Campo({ nome, className = '', children, ...p }) {
  return <label className={`block min-w-0 text-sm font-medium text-gray-300 ${className}`}>{nome}{children ? <select aria-label={nome} className={CAMPO} {...p}>{children}</select> : <input className={CAMPO + (p.type === 'date' ? ' !px-2' : '')} autoComplete="off" {...p} />}</label>
}
const Grupo = ({ titulo, children }) => <fieldset className="border-t border-gray-700 p-4 first:border-t-0"><legend className="float-left mb-3 w-full text-sm font-bold text-gray-100">{titulo}</legend><div className="clear-both grid grid-cols-2 gap-3 lg:grid-cols-4">{children}</div></fieldset>

const VAZIO = { chegada: '', saida: '', motive: 'Turismo e Lazer', hotelId: '0', hotelOther: '', name: '', docType: 'CPF', docNumber: '', birth: '', gender: 'NaoInfo', countryId: '76', state: '', city: '', streetType: 'RUA', street: '', number: '', phone: '', email: '' }

function Formulario({ valor, onEnviar, ocupado }) {
  const [f, setF] = useState(VAZIO), [ok, setOk] = useState(false), [listas, setListas] = useState(null), [erro, setErro] = useState('')
  useEffect(() => { api.taxaListas().then((r) => setListas(r.lists)).catch((e) => setErro(e.message)) }, [])
  const liga = (k, muda = (v) => v) => ({ value: f[k], onChange: (e) => { const v = muda(e.target.value); setF((a) => ({ ...a, [k]: v, ...(k === 'countryId' && { state: '', city: '' }), ...(k === 'state' && a.countryId === '76' && { city: '' }), ...(k === 'docType' && { docNumber: '' }) })) } })
  if (erro) return <p role="alert" className="mt-3 rounded-xl border border-red-800 bg-red-900/30 p-3 text-sm text-red-300">{erro}</p>
  if (!listas) return <p className="mt-6 text-sm text-gray-400">Carregando…</p>
  const br = f.countryId === '76', cpf = f.docType === 'CPF'
  const falta = [[!f.chegada, 'chegada'], [!f.saida, 'saída'], [f.hotelId === '0' && f.hotelOther.trim().length < 3, 'hospedagem'], [f.name.trim().length < 3, 'nome'], [cpf ? f.docNumber.replace(/\D/g, '').length < 11 : f.docNumber.trim().length < 5, cpf ? 'CPF' : 'passaporte'], [!f.birth, 'nascimento'],
    [br && !f.state, 'estado'], [!f.city.trim(), 'cidade'], [f.street.trim().length < 2, 'rua'], [f.phone.replace(/\D/g, '').length < 10, 'telefone'], [!ok, 'autorização da pessoa']].filter(([x]) => x).map(([, n]) => n)
  const enviar = (e) => {
    e.preventDefault(); if (falta.length || ocupado) return
    const { chegada, saida, name, docType, docNumber, birth, gender, ...shared } = f
    onEnviar({ consent: ok, arrival: chegada, departure: saida, shared, travelers: [{ name, docType, docNumber, birth, gender, condition: '1' }] })
  }
  return (
    <form onSubmit={enviar}>
      <Card className="mt-3 overflow-hidden">
        <Grupo titulo="Viagem">
          <Campo nome="Chegada" type="date" min={hoje()} {...liga('chegada')} /><Campo nome="Saída" type="date" min={f.chegada || hoje()} {...liga('saida')} />
          <Campo nome="Motivo" className="col-span-2" {...liga('motive')}>{listas.motives.map((m) => <option key={m}>{m}</option>)}</Campo>
          <Campo nome="Hospedagem" className="col-span-2" {...liga('hotelId')}><option value="0">Não está na lista</option>{listas.hotels.map((h) => <option key={h.v} value={h.v}>{h.t}</option>)}</Campo>
          {f.hotelId === '0' && <Campo nome="Nome da hospedagem" className="col-span-2" maxLength={50} {...liga('hotelOther')} />}
        </Grupo>
        <Grupo titulo="Pessoa que vai viajar">
          <Campo nome="Nome completo" className="col-span-2" maxLength={50} {...liga('name')} />
          <Campo nome="Nascimento" type="date" max={hoje()} {...liga('birth')} /><Campo nome="Gênero" {...liga('gender')}><option value="NaoInfo">Não informar</option><option>Feminino</option><option>Masculino</option></Campo>
          <Campo nome="Documento" className={LARGO} {...liga('docType')}><option value="CPF">CPF</option><option value="PASSAPORTE">Passaporte</option></Campo><Campo nome={cpf ? 'CPF' : 'Passaporte'} className={LARGO} inputMode={cpf ? 'numeric' : undefined} maxLength={cpf ? 14 : 20} {...liga('docNumber', cpf ? mascaraCpf : undefined)} />
          <Campo nome="Telefone com DDD" className={LARGO} type="tel" maxLength={20} {...liga('phone')} /><Campo nome="E-mail (opcional)" className={LARGO} type="email" maxLength={60} {...liga('email')} />
        </Grupo>
        <Grupo titulo="Onde a pessoa mora">
          <Campo nome="País" className="col-span-2" {...liga('countryId')}>{listas.countries.map((c) => <option key={c.v} value={c.v}>{c.t}</option>)}</Campo>
          {br ? <><Campo nome="Estado" {...liga('state')}><option value="">Escolha</option>{listas.states.map((s) => <option key={s.v} value={s.v}>{s.t}</option>)}</Campo><Campo nome="Cidade" disabled={!f.state} {...liga('city')}><option value="">Escolha</option>{(listas.cities[f.state] || []).map((c) => <option key={c}>{c}</option>)}</Campo></>
            : <><Campo nome="Estado ou região" maxLength={30} {...liga('state')} /><Campo nome="Cidade" maxLength={25} {...liga('city')} /></>}
          <Campo nome="Tipo" {...liga('streetType')}>{[['RUA', 'Rua'], ['AV', 'Avenida'], ['TRV', 'Travessa'], ['ROD', 'Rodovia'], ['EST', 'Estrada'], ['SIT', 'Sítio']].map(([v, t]) => <option key={v} value={v}>{t}</option>)}</Campo><Campo nome="Número (ou SN)" maxLength={5} {...liga('number')} />
          <Campo nome="Nome da rua" className="col-span-2" maxLength={40} {...liga('street')} />
        </Grupo>
        <div className="border-t border-gray-700 p-4">
          <label className="flex items-start gap-3 text-sm leading-snug text-gray-200"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-brand" /> A pessoa autorizou o uso dos dados e vai mesmo viajar nessas datas.</label>
          {falta.length > 0 && <p className="mt-4 text-sm text-gray-400">Falta: {falta.slice(0, 3).join(', ')}{falta.length > 3 ? ` e mais ${falta.length - 3}` : ''}</p>}
          <Button size="lg" type="submit" className="mt-2 !h-12 w-full lg:w-auto lg:!px-8" disabled={!!ocupado || falta.length > 0}>{ocupado ? 'Enviando…' : 'Mandar o robô preencher'}</Button>
          <p className="mt-2 text-xs leading-relaxed text-gray-400">O robô só preenche e mostra a foto. A taxa é de {reais(valor)} e só é gerada depois de você autorizar duas vezes.</p>
        </div>
      </Card>
    </form>
  )
}

function Foto({ id, tipo, versao }) {
  const [url, setUrl] = useState(null), [aberta, setAberta] = useState(false), [erro, setErro] = useState(false)
  useEffect(() => {
    let vivo = true, u; setUrl(null); setErro(false)
    api.guiaRealArquivo(id, tipo).then((a) => { if (!vivo) return; u = URL.createObjectURL(paraArquivo(a)); setUrl(u) }).catch(() => vivo && setErro(true))
    return () => { vivo = false; if (u) URL.revokeObjectURL(u) }
  }, [id, tipo, versao])
  if (erro) return <p className="text-sm text-gray-400">Não foi possível abrir a foto do portal.</p>
  if (!url) return <div className="h-40 animate-pulse rounded-lg bg-gray-700/60" />
  return (
    <>
      <button type="button" onClick={() => setAberta(true)} className="group relative block w-full overflow-hidden rounded-lg border border-gray-600 bg-white" aria-label="Ampliar a foto do portal">
        <img src={url} alt="Tela do portal da Prefeitura" className="max-h-72 w-full object-contain object-top lg:max-h-96" />
        <span className="absolute bottom-2 right-2 flex items-center gap-1.5 rounded-lg bg-gray-900/90 px-3 py-2 text-xs font-semibold text-white"><ZoomIn size={14} aria-hidden="true" /> Ampliar</span>
      </button>
      <Modal open={aberta} onClose={() => setAberta(false)} title="Foto do portal" size="xl"><div className="overflow-auto rounded-lg bg-white"><img src={url} alt="Tela do portal da Prefeitura" className="w-[1100px] max-w-none" /></div></Modal>
    </>
  )
}
const paraArquivo = (a) => new Blob([Uint8Array.from(atob(a.content), (c) => c.charCodeAt(0))], { type: a.mime })

function Andamento({ g, valor, robo, ocupado, onAcao, onErro }) {
  const e = ESTADO[g.estado] || ESTADO.conferir, [ciente, setCiente] = useState(false), [apagar, setApagar] = useState(false), tem = (t) => g.arquivos.includes(t)
  const bt = (acao, nome, op = {}) => <Button size="lg" variant={op.variant} className={`!h-12 !text-base ${op.className || ''}`} disabled={!!ocupado || op.disabled} onClick={() => onAcao(acao, op.corpo)}>{ocupado === acao ? 'Um momento…' : nome}</Button>
  async function baixar(tipo) {
    try { const url = URL.createObjectURL(paraArquivo(await api.guiaRealArquivo(g.id, tipo))), a = document.createElement('a'); a.href = url; a.download = `taxa-turismo-${tipo}-${g.portal.ref || 'oficial'}.pdf`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 30000) } catch (x) { onErro(x.message) }
  }
  const campos = g.portal.campos || [], podeCancelar = ['aguardando_robo', 'preenchendo', 'revisao', 'total'].includes(g.estado)
  return (
    <Card className="mt-3 overflow-hidden" role="group" aria-label="Guia real em andamento">
      <div className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5"><h2 className="font-bold text-gray-100">{g.resumo.nome}</h2><span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${e.cor}`}>{e.nome}</span></div>
        <p className="mt-0.5 text-sm text-gray-400">{g.resumo.documento} · {data(g.resumo.chegada)} a {data(g.resumo.saida)}</p>
        <div className="mt-4"><Regua n={e.n} etapas={ETAPAS} /></div>
      </div>
      <div className="space-y-4 border-t border-gray-700 p-4">
        <p aria-live="polite" className="flex items-start gap-2.5 text-sm leading-relaxed text-gray-200">{e.gira && <Loader2 size={18} aria-hidden="true" className="mt-0.5 shrink-0 animate-spin text-brand" />}<span>{e.texto}</span></p>
        {g.motivo && <p className="rounded-lg bg-gray-900/70 p-3 text-sm leading-relaxed text-gray-300">{g.motivo}</p>}
        {g.estado === 'aguardando_robo' && !robo && <p className="rounded-lg border border-amber-700/50 bg-amber-900/20 p-3 text-sm text-amber-200">O robô está desligado. Ligue o serviço dele no Render para continuar.</p>}
        {e.foto && tem(e.foto) && <Foto id={g.id} tipo={e.foto} versao={g.estado} />}
        {g.estado === 'revisao' && <>
          <p className="flex items-center gap-2 text-sm text-green-300"><CheckCircle2 size={16} aria-hidden="true" className="shrink-0" /> {campos.filter((c) => c.ok).length} de {campos.length} campos iguais ao pedido</p>
          {g.portal.anteriores > 0 && <p className="rounded-lg border border-amber-700/50 bg-amber-900/20 p-3 text-sm text-amber-200">Este documento já tem {g.portal.anteriores === 1 ? 'uma guia' : `${g.portal.anteriores} guias`} no portal. Confira se não é da mesma viagem.</p>}
        </>}
        {['total', 'guia_liberada', 'gerando'].includes(g.estado) && <dl className="grid grid-cols-2 gap-2">{[['Dias no portal', g.portal.qtde], ['Total no portal', reais(g.portal.valor ?? valor)]].map(([r, v]) => <div key={r} className="rounded-lg bg-gray-900/70 px-3 py-2.5"><dt className="text-xs text-gray-400">{r}</dt><dd className="text-lg font-bold text-gray-100">{v}</dd></div>)}</dl>}
        {g.portal.ref && <dl className="grid grid-cols-2 gap-2">{[['Número da guia', g.portal.ref], ['Situação no portal', g.portal.situacao || 'Ainda sem leitura']].map(([r, v]) => <div key={r} className="min-w-0 rounded-lg bg-gray-900/70 px-3 py-2.5"><dt className="text-xs text-gray-400">{r}</dt><dd className="break-words font-bold text-gray-100">{v}</dd></div>)}</dl>}
        {(tem('boleto') || tem('voucher')) && <div className="grid gap-2 sm:grid-cols-2">{[['voucher', 'Voucher oficial'], ['boleto', 'Boleto oficial']].map(([t, n]) => tem(t) && <Button key={t} size="lg" variant={t === 'voucher' || !tem('voucher') ? 'primary' : 'secondary'} className="!h-12" onClick={() => baixar(t)}><FileText size={18} aria-hidden="true" /> {n}</Button>)}</div>}
        {g.estado === 'boleto' && !tem('boleto') && <p className="text-sm text-gray-400">O boleto ainda não abriu no portal. O robô tenta de novo sozinho.</p>}
        {g.estado === 'total' && <label className="flex items-start gap-3 rounded-lg border border-red-800/70 bg-red-900/20 p-3 text-sm leading-snug text-red-100"><input type="checkbox" checked={ciente} onChange={(x) => setCiente(x.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-brand" /> Sei que esta guia é verdadeira e fica em aberto no nome da pessoa até ser paga.</label>}
        <div className="flex flex-col gap-2 sm:flex-row">
          {g.estado === 'revisao' && bt('liberar-dados', 'Enviar os dados', { className: 'sm:flex-1' })}
          {g.estado === 'total' && bt('liberar-guia', 'Gerar guia real', { className: 'sm:flex-1', disabled: !ciente, corpo: { ciente: true } })}
          {['boleto', 'pago', 'conferir'].includes(g.estado) && bt('conferir-agora', <><RefreshCw size={17} aria-hidden="true" /> {g.estado === 'conferir' ? 'Procurar a guia agora' : 'Conferir pagamento agora'}</>, { variant: 'secondary', className: 'sm:flex-1' })}
          {g.estado === 'parado' && !g.gerou && g.tem_dados && bt('tentar-de-novo', 'Tentar de novo', { className: 'sm:flex-1' })}
          {podeCancelar && bt('cancelar', 'Cancelar', { variant: 'secondary', className: 'sm:w-40' })}
          {g.estado === 'parado' && !g.gerou && bt('cancelar', 'Descartar', { variant: 'secondary', className: 'sm:w-40' })}
        </div>
        {['revisao', 'total'].includes(g.estado) && <p className="text-xs text-gray-400">O robô espera sua resposta por 15 minutos. Depois disso ele fecha o portal sem gerar nada.</p>}
        {['boleto', 'pago', 'conferir'].includes(g.estado) && g.proxima_em && <p className="text-xs text-gray-400">Próxima conferência por volta das {hora(g.proxima_em)}. {robo ? '' : 'O robô precisa estar ligado.'}</p>}
        {['boleto', 'pago', 'concluido', 'conferir'].includes(g.estado) && (apagar
          ? <div className="rounded-lg border border-red-800/70 bg-red-900/20 p-3"><p className="text-sm text-red-100">Some daqui com dados, fotos, boleto e voucher. A guia continua existindo na Prefeitura. Baixe os arquivos antes.</p><div className="mt-3 flex gap-2">{bt('apagar', 'Apagar', { variant: 'danger', className: 'flex-1' })}<Button size="lg" variant="secondary" className="!h-12 flex-1" onClick={() => setApagar(false)}>Voltar</Button></div></div>
          : <button type="button" onClick={() => setApagar(true)} className="flex min-h-10 items-center gap-2 text-sm font-medium text-gray-400 hover:text-gray-200"><Trash2 size={15} aria-hidden="true" /> Apagar os dados deste teste</button>)}
      </div>
    </Card>
  )
}

export default function GuiaReal() {
  const [r, setR] = useState(null), [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(''), pedido = useRef(0)
  const ler = useCallback(async () => { const n = ++pedido.current; try { const x = await api.guiaReal(); if (n === pedido.current) setR(x) } catch (e) { if (n === pedido.current) setR((a) => a || { ligada: false, fora: e.message }) } }, [])
  const g = r?.guia, rapido = g && !['boleto', 'pago', 'concluido', 'parado'].includes(g.estado)
  useEffect(() => { ler() }, [ler])
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) ler() }, rapido ? 4000 : 20000); return () => clearInterval(t) }, [ler, rapido])
  async function fazer(nome, fn) { setOcupado(nome); setErro(''); try { await fn() } catch (e) { setErro(e.message) } finally { await ler(); setOcupado('') } }
  if (!r) return <p className="mt-6 text-sm text-gray-400">Carregando…</p>
  if (!r.ligada) return (
    <Card className="mt-4 px-4 py-8 text-center"><Bot size={34} aria-hidden="true" className="mx-auto text-gray-500" /><p className="mt-2 font-semibold text-gray-200">Teste real desligado</p><p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-gray-400">Falta ligar no servidor e no robô, dentro do Render. Enquanto isso, nada chega ao portal da Prefeitura.</p></Card>
  )
  return (
    <div className="max-w-3xl">
      <div className="mt-4 flex items-center justify-between gap-3"><p className="text-sm text-gray-400">Uma pessoa por vez, no portal oficial.</p><span className={`flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${r.robo ? VERDE : 'bg-gray-700 text-gray-300'}`}><Bot size={14} aria-hidden="true" /> {r.robo ? 'Robô ligado' : 'Robô desligado'}</span></div>
      <p className="mt-3 flex items-start gap-2 rounded-xl border border-red-800/70 bg-red-900/20 p-3 text-sm leading-snug text-red-100"><ShieldAlert size={17} aria-hidden="true" className="mt-px shrink-0" /><span><b>Guia verdadeira.</b> O que for gerado aqui vale na Prefeitura e precisa ser pago. Não use dados fictícios.</span></p>
      {erro && <p role="alert" className="mt-3 rounded-xl border border-red-800 bg-red-900/30 p-3 text-sm text-red-300">{erro}</p>}
      {g ? <Andamento key={g.id + g.estado} g={g} valor={r.valor} robo={r.robo} ocupado={ocupado} onErro={setErro} onAcao={(acao, corpo) => fazer(acao, () => api.guiaRealAcao(g.id, acao, corpo))} />
        : r.geradas >= r.limite ? <Card className="mt-3 px-4 py-8 text-center"><CheckCircle2 size={34} aria-hidden="true" className="mx-auto text-green-400" /><p className="mt-2 font-semibold text-gray-200">Teste real já usado</p><p className="mx-auto mt-1 max-w-sm text-sm text-gray-400">{r.geradas} de {r.limite} {r.limite === 1 ? 'guia permitida' : 'guias permitidas'}. Para fazer outra, aumente o limite no servidor.</p></Card>
          : <Formulario valor={r.valor} ocupado={ocupado} onEnviar={(corpo) => fazer('criar', () => api.guiaRealCriar(corpo))} />}
    </div>
  )
}
