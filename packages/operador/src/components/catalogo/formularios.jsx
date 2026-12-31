import DuracaoInput from '../../../../shared/DuracaoInput.jsx'
import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { erroNosEmbarques } from '../../../../api/src/lib/embarque.js'
import CampoEmbarque from './CampoEmbarque'
import { Modal, Rotulo, Secao, campo, campoData, dinheiroDe, mascaraDinheiro, paraNumero, useEtapas } from '../pdv/comum'
import { Foto, Opcao, OpcaoCompleto, PrecosVeiculos, Rodape, Segmento, precosIniciais, reais } from './pecas'

// Formulários do que a agência cria (tela Serviços). As regras valem no servidor; aqui só ajudam a
// preencher. Todos recebem { item, dados, onClose, onSalvo }.
const ONDE_VENDE = 'Vendido na sua loja e no site oficial da Turiva. No site oficial, você tem 15 minutos para aceitar antes que o pedido abra para outras agências. Se o cliente escolher veículo ou opcional seu, só você atende.'
// O que acontece ao salvar: depende de ser novo, recusado ou já aprovado.
const aprovacao = (item, muda) => (!item.id ? 'Passa pela aprovação da Turiva antes de aparecer para o cliente.'
  : item.status === 'rejected' ? 'Ao salvar, volta para a aprovação da Turiva.'
  : item.status === 'approved' ? `Mudar ${muda} tira do ar até a Turiva aprovar de novo. O resto muda na hora.` : 'Aguardando a aprovação da Turiva.')
const textoSalvar = (item) => (!item.id || item.status === 'rejected' ? 'Enviar para aprovação' : 'Salvar')
const linhas = (t) => String(t || '').split(/,\s*/).filter(Boolean).join('\n')
// Um item por linha; quem separa por vírgula na mesma linha também acerta.
const virgulas = (t) => String(t || '').split(/\n|,\s+/).map((x) => x.trim().replace(/,/g, '.')).filter(Boolean).map((x) => x[0].toUpperCase() + x.slice(1)).join(', ')
const inteiro = (v) => (v === '' || v == null ? null : Number(String(v).replace(',', '.')))
const listaPrecos = (precos, veiculos) => veiculos.filter((v) => paraNumero(precos[v.id]) > 0).map((v) => ({ id: v.id, preco: paraNumero(precos[v.id]) }))

function useForm(tipo, item, inicial, onSalvo) {
  const [f, setF] = useState(inicial), [erro, setErro] = useState(null)
  const m = useMutation({ mutationFn: (body) => api.salvarCatalogo(tipo, item.id, body), onSuccess: onSalvo, onError: (e) => setErro(e.message || 'Não foi possível salvar.') })
  return { f, erro, setErro, m, set: (k, v) => { setErro(null); setF((x) => ({ ...x, [k]: v })) } }
}

function RegioesHerdadas(){
 const {data,isLoading,isError}=useQuery({queryKey:['minhas-regioes'],queryFn:()=>api.getMyRegions()})
 const minhas=new Set(data?.minhas||[]), ativas=(data?.regioes||[]).filter(r=>minhas.has(r.id))
 return <div className="rounded-xl bg-gray-50 p-3 space-y-1">
  <p className="text-xs font-bold text-gray-700">Locais de prestação do serviço</p>
  {isLoading?<p className="text-xs text-gray-500">Carregando regiões…</p>:ativas.length?<div className="flex flex-wrap gap-1.5">{ativas.map(r=><span key={r.id} className="rounded-full bg-white border px-2 py-1 text-xs font-medium">{r.name}</span>)}</div>:
    <p role="status" className="text-xs text-amber-800">{isError?'Não foi possível consultar as regiões.':'Selecione os locais em Perfil → Regiões de atendimento antes de cadastrar.'}</p>}
  <p className="text-xs text-gray-500">O serviço recebe automaticamente os locais salvos pela agência.</p>
 </div>
}

// A seleção de cada passeio/trecho é independente da cobertura da agência.
// Novos serviços começam com as cidades que ela já atende; edição reabre a
// seleção persistida. Cidades retiradas do Perfil não podem ser marcadas.
function useRegioesServico(item){
 const {data,isLoading,isError}=useQuery({queryKey:['minhas-regioes'],queryFn:()=>api.getMyRegions()})
 const [escolha,setEscolha]=useState(null)
 const minhas=new Set(data?.minhas||[])
 const cidades=(data?.regioes||[]).filter(r=>minhas.has(r.id)&&r.is_active===true&&r.ativavel!==false)
 const iniciais=item.id&&Array.isArray(item.region_ids)?item.region_ids:cidades.map(r=>r.id)
 const ids=cidades.filter(r=>(escolha??iniciais).includes(r.id)).map(r=>r.id)
 return {cidades,ids,isLoading,isError,ok:!isLoading&&!isError&&ids.length>0,
  alternar:id=>setEscolha(ids.includes(id)?ids.filter(x=>x!==id):[...ids,id]), todas:()=>setEscolha(cidades.map(r=>r.id)), limpar:()=>setEscolha([])}
}
function CidadesDoServico({r}){
 return <fieldset className="rounded-xl border border-gray-200 p-3 space-y-2">
  <legend className="px-1 text-xs font-bold text-gray-700">Cidades de atendimento deste serviço *</legend>
  <p className="text-xs text-gray-500">Escolha onde este serviço ficará disponível. Somente os locais que sua agência atende aparecem aqui.</p>
  {r.isLoading?<p className="text-xs text-gray-500">Carregando cidades…</p>:r.isError?<p role="alert" className="text-xs text-amber-800">Não foi possível consultar as cidades. Reabra o formulário.</p>:r.cidades.length?<>
   <div className="flex items-center gap-3 text-xs"><span className="font-semibold">{r.ids.length} selecionada(s)</span><button type="button" onClick={r.todas} className="font-bold text-orange-600">Marcar todas</button><button type="button" onClick={r.limpar} className="text-gray-500">Limpar</button></div>
   <div className="grid gap-1 sm:grid-cols-2 max-h-44 overflow-auto">{r.cidades.map(c=><label key={c.id} className="flex items-center gap-2 rounded-lg border bg-white p-2 text-xs"><input type="checkbox" checked={r.ids.includes(c.id)} onChange={()=>r.alternar(c.id)} className="h-4 w-4 accent-orange-600"/><span>{c.name}{c.state?' · '+c.state:''}</span></label>)}</div>
  </>:<p role="alert" className="text-xs text-amber-800">Selecione os locais em Perfil → Regiões de atendimento antes de cadastrar.</p>}
 </fieldset>
}

function Regras({ f, set }) {
  return <>
    <Rotulo t="Antecedência mínima"><select value={f.min_advance_hours} onChange={(e) => set('min_advance_hours', e.target.value)} className={campo + ' bg-white'}>
      <option value="">Padrão da Turiva</option><option value="0">Sem antecedência</option>{[2, 4, 8, 12, 24, 48, 72].map((h) => <option key={h} value={h}>{h < 24 ? `${h} horas antes` : `${h / 24} dia${h > 24 ? 's' : ''} antes`}</option>)}
      {f.min_advance_hours !== '' && ![0, 2, 4, 8, 12, 24, 48, 72].includes(Number(f.min_advance_hours)) && <option value={f.min_advance_hours}>{f.min_advance_hours} horas antes</option>}</select></Rotulo>
    <div className="grid grid-cols-2 gap-3">
      <Rotulo t="Saídas a partir de"><input type="time" value={f.service_window_start} onChange={(e) => set('service_window_start', e.target.value)} className={campoData}/></Rotulo>
      <Rotulo t="Última saída"><input type="time" value={f.service_window_end} onChange={(e) => set('service_window_end', e.target.value)} className={campoData}/></Rotulo>
    </div>
    <Rotulo t="Para sair no mesmo dia, pedir até"><input type="time" value={f.booking_cutoff_time} onChange={(e) => set('booking_cutoff_time', e.target.value)} className={campoData}/></Rotulo>
    <p className="text-[12px] text-gray-500">Em branco, vale a regra padrão da Turiva.</p>
  </>
}
const regrasDe = (i) => ({ min_advance_hours: i.min_advance_hours ?? '', booking_cutoff_time: i.booking_cutoff_time || '', service_window_start: i.service_window_start || '', service_window_end: i.service_window_end || '' })
const regrasPara = (f) => ({ min_advance_hours: inteiro(f.min_advance_hours), booking_cutoff_time: f.booking_cutoff_time, service_window_start: f.service_window_start, service_window_end: f.service_window_end })

export function FormPasseio({ item, dados, onClose, onSalvo }) {
  const novo = !item.id, podeEmbarque = !!dados.embarque, total = podeEmbarque ? 4 : 3, et = useEtapas(total, !novo)
  const cidades = useRegioesServico(item)
  const [foto, setFoto] = useState(null)
  const { f, set, erro, setErro, m } = useForm('passeios', item, {
    name: item.name || '', category_id: item.category_id || '', short_description: item.short_description || '', full_description: item.full_description || '',
    privativo: novo || item.privativo, compartilhado: !!item.compartilhado, sob_cotacao: !!item.sob_cotacao, preco_pessoa: dinheiroDe(item.preco_pessoa), preco_a_partir: item.sob_cotacao ? dinheiroDe(item.preco_a_partir) : '',
    precos: precosIniciais(item.veiculos), duration_hours: item.duration_hours ?? '', max_people: item.max_people ?? '', inclui: linhas(item.includes_text), nao: linhas(item.excludes_text), cancelamento: item.cancellation_policy_text || '', locais: item.embarque ? [item.embarque, ...(item.outros_embarques || [])] : [], ...regrasDe(item) }, onSalvo)
  const cat = dados.opcoes.categorias.find((c) => c.id === f.category_id)
  const veiculos = dados.opcoes.veiculos.filter((v) => v.passeios && (v.opcional || !cat?.modal || !v.modal || v.modal === cat.modal))
  const precos = listaPrecos(f.precos, veiculos), temCarro = precos.some((p) => !veiculos.find((v) => v.id === p.id).opcional)
  const ok1 = f.name.trim().length > 2 && f.category_id && f.short_description.trim().length > 9
  const falta2 = f.sob_cotacao ? null : !f.privativo && !f.compartilhado ? 'Escolha como o passeio é vendido.' : f.compartilhado && !(paraNumero(f.preco_pessoa) > 0) ? 'Informe o preço por pessoa.' : f.privativo && !temCarro ? 'Informe o preço de pelo menos um veículo.' : null
  // Locais que a agência já usou: um toque repete o mesmo ponto neste passeio.
  const usados = [...new Map((dados.passeios || []).filter((p) => p.id !== item.id && p.embarque).flatMap((p) => [p.embarque, ...(p.outros_embarques || [])]).map((e) => [e.nome.toLowerCase(), e])).values()].slice(0, 6)
  const faltaLocal = erroNosEmbarques(f.locais)
  const salvar = () => {
    if (!cidades.ok) return setErro('Selecione pelo menos uma cidade de atendimento.')
    if (!ok1) return setErro('Preencha nome, categoria e resumo (pelo menos 10 letras).')
    if (falta2) return setErro(falta2)
    if (podeEmbarque && faltaLocal) return setErro(faltaLocal)
    m.mutate({ region_ids: cidades.ids, name: f.name, category_id: f.category_id, short_description: f.short_description, full_description: f.full_description, privativo: f.privativo, compartilhado: f.compartilhado, sob_cotacao: f.sob_cotacao,
      preco_pessoa: f.compartilhado && !f.sob_cotacao ? paraNumero(f.preco_pessoa) : null, preco_a_partir: f.sob_cotacao && paraNumero(f.preco_a_partir) > 0 ? paraNumero(f.preco_a_partir) : null, veiculos: f.privativo && !f.sob_cotacao ? precos : [],
      duration_hours: inteiro(f.duration_hours), max_people: inteiro(f.max_people), includes_text: virgulas(f.inclui), excludes_text: virgulas(f.nao), cancellation_policy_text: f.cancelamento, ...(podeEmbarque ? { embarque: f.locais[0] || null, ...(dados.varios_embarques ? { outros_embarques: f.locais.slice(1) } : {}) } : {}), ...regrasPara(f), ...(foto ? { foto } : {}) })
  }
  const resumoPreco = f.sob_cotacao ? 'Sob cotação' : [f.compartilhado && `${f.preco_pessoa} por pessoa`, f.privativo && `${precos.length} ${precos.length === 1 ? 'opção' : 'opções'} no privativo`].filter(Boolean).join(' · ')
  return <Modal titulo={novo ? 'Novo passeio' : 'Editar passeio'} onClose={onClose} largo>
    <div className="space-y-3">
      <Secao {...et.props(1)} titulo="O passeio" resumo={f.name} podeAvancar={!!ok1 && cidades.ok} falta={!cidades.ok ? "Selecione pelo menos uma cidade de atendimento." : "Preencha nome, categoria e resumo (pelo menos 10 letras)."}>
        <CidadesDoServico r={cidades}/>
        <Foto atual={foto || item.cover_image_url} onFoto={setFoto} onErro={setErro} rotulo="Foto do passeio"/>
        <Rotulo t="Nome *"><input value={f.name} onChange={(e) => set('name', e.target.value)} maxLength={120} placeholder="Ex.: Pôr do sol de quadriciclo" className={campo}/></Rotulo>
        <Rotulo t="Categoria *"><select value={f.category_id} onChange={(e) => set('category_id', e.target.value)} className={campo + ' bg-white'}><option value="">Escolha</option>{dados.opcoes.categorias.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></Rotulo>
        <Rotulo t="Resumo *"><input value={f.short_description} onChange={(e) => set('short_description', e.target.value)} maxLength={300} placeholder="Uma frase sobre o que o cliente vai viver" className={campo}/></Rotulo>
      </Secao>
      <Secao {...et.props(2)} titulo="Preço" resumo={resumoPreco} podeAvancar={!falta2} falta={falta2}>
        {!f.sob_cotacao && <>
          <Opcao titulo="Privativo" dica="O cliente escolhe o veículo e vai só o grupo dele." marcada={f.privativo} onChange={(v) => set('privativo', v)}><PrecosVeiculos veiculos={veiculos} precos={f.precos} onChange={(v) => set('precos', v)} nome="passeios"/></Opcao>
          <Opcao titulo="Compartilhado" dica="Cada pessoa paga a sua vaga." marcada={f.compartilhado} onChange={(v) => set('compartilhado', v)}><Rotulo t="Preço por pessoa *"><input value={f.preco_pessoa} onChange={(e) => set('preco_pessoa', mascaraDinheiro(e.target.value))} inputMode="numeric" placeholder="R$ 0,00" className={campo}/></Rotulo></Opcao>
        </>}
        {dados.so_fixos && !f.sob_cotacao ? <OpcaoCompleto titulo="Sob cotação"/> : <Opcao titulo="Sob cotação" dica="O cliente pede e você responde o valor. Só você recebe esses pedidos." marcada={f.sob_cotacao} onChange={(v) => set('sob_cotacao', v)}><Rotulo t="A partir de (opcional)"><input value={f.preco_a_partir} onChange={(e) => set('preco_a_partir', mascaraDinheiro(e.target.value))} inputMode="numeric" placeholder="R$ 0,00" className={campo}/></Rotulo></Opcao>}
        {!f.sob_cotacao && <p className="text-[12px] text-gray-500">{ONDE_VENDE}</p>}
      </Secao>
      {podeEmbarque && <Secao {...et.props(3)} titulo="Local de embarque" resumo={f.locais.map((e) => e.nome).filter(Boolean).join(' · ') || 'O cliente informa'} podeAvancar={!faltaLocal} falta={faltaLocal}>
        <CampoEmbarque locais={f.locais} onChange={(v) => set('locais', v)} varios={dados.varios_embarques} usados={usados} cidadesDoServico={cidades.cidades.filter(r=>cidades.ids.includes(r.id))}/>
      </Secao>}
      <Secao {...et.props(total)} titulo="Detalhes e horários" resumo="Roteiro, o que inclui e regras">
        <Rotulo t="Roteiro"><textarea value={f.full_description} onChange={(e) => set('full_description', e.target.value)} rows={4} maxLength={3000} className={campo}/></Rotulo>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <DuracaoInput value={f.duration_hours} onChange={v => set('duration_hours', v)} className={campo + ' px-1 bg-white'} labelClass="text-[13px] font-semibold text-gray-600"/>
          <Rotulo t="Máximo de pessoas"><input value={f.max_people} onChange={(e) => set('max_people', e.target.value.replace(/\D/g, '').slice(0, 3))} inputMode="numeric" className={campo}/></Rotulo>
        </div>
        <Rotulo t="O que inclui (um por linha)"><textarea value={f.inclui} onChange={(e) => set('inclui', e.target.value)} rows={3} maxLength={900} placeholder={'Guia local\nÁgua'} className={campo}/></Rotulo>
        <Rotulo t="O que não inclui (um por linha)"><textarea value={f.nao} onChange={(e) => set('nao', e.target.value)} rows={2} maxLength={900} placeholder="Almoço" className={campo}/></Rotulo>
        <Regras f={f} set={set}/>
      </Secao>
    </div>
    <p className="mt-3 text-[12px] text-gray-500">{aprovacao(item, 'nome, texto ou foto')}</p>
    <Rodape erro={erro} salvando={m.isPending} pronto={et.concluiu} onClick={salvar} texto={textoSalvar(item)}/>
  </Modal>
}

export function FormRota({ item, dados, onClose, onSalvo }) {
  const novo = !item.id, et = useEtapas(3, !novo)
  const cidades = useRegioesServico(item)
  const [foto, setFoto] = useState(null)
  const { f, set, erro, setErro, m } = useForm('rotas', item, { origin_name: item.origin_name || '', destination_name: item.destination_name || '', description: item.description || '', sob_cotacao: !!item.sob_cotacao, criar_volta: novo, precos: precosIniciais(item.veiculos), ...regrasDe(item) }, onSalvo)
  const veiculos = dados.opcoes.veiculos.filter((v) => v.translados && !v.opcional), precos = listaPrecos(f.precos, veiculos)
  const igual = f.origin_name.trim().toLowerCase() === f.destination_name.trim().toLowerCase()
  const ok1 = f.origin_name.trim().length > 1 && f.destination_name.trim().length > 1 && !igual, ok2 = f.sob_cotacao || precos.length > 0
  const falta1 = igual && f.origin_name.trim() ? 'A origem e o destino precisam ser diferentes.' : 'Informe a origem e o destino.'
  const salvar = () => {
    if (!cidades.ok) return setErro('Selecione pelo menos uma cidade de atendimento.')
    if (!ok1) return setErro(falta1)
    if (!ok2) return setErro('Informe o preço de pelo menos um veículo.')
    m.mutate({ region_ids: cidades.ids, origin_name: f.origin_name, destination_name: f.destination_name, description: f.description, sob_cotacao: f.sob_cotacao, veiculos: f.sob_cotacao ? [] : precos, ...(novo ? { criar_volta: f.criar_volta } : {}), ...regrasPara(f), ...(foto ? { foto } : {}) })
  }
  return <Modal titulo={novo ? 'Novo translado' : 'Editar translado'} onClose={onClose} largo>
    <div className="space-y-3">
      <Secao {...et.props(1)} titulo="Trecho" resumo={`${f.origin_name} → ${f.destination_name}`} podeAvancar={ok1 && cidades.ok} falta={!cidades.ok ? 'Selecione pelo menos uma cidade de atendimento.' : falta1}>
        <CidadesDoServico r={cidades}/>
        <Rotulo t="De onde sai *"><input value={f.origin_name} onChange={(e) => set('origin_name', e.target.value)} maxLength={120} placeholder="Ex.: Vila de Jericoacoara" className={campo}/></Rotulo>
        <Rotulo t="Para onde vai *"><input value={f.destination_name} onChange={(e) => set('destination_name', e.target.value)} maxLength={120} placeholder="Ex.: Aeroporto de Fortaleza" className={campo}/></Rotulo>
        {novo && <Opcao titulo="Criar também a volta" dica="O mesmo trecho ao contrário, com os mesmos preços." marcada={f.criar_volta} onChange={(v) => set('criar_volta', v)}/>}
        <Rotulo t="Observação (opcional)"><input value={f.description} onChange={(e) => set('description', e.target.value)} maxLength={1000} placeholder="Ex.: parada para almoço no caminho" className={campo}/></Rotulo>
        <Foto atual={foto || item.cover_image_url} onFoto={setFoto} onErro={setErro} rotulo="Foto (opcional)"/>
      </Secao>
      <Secao {...et.props(2)} titulo="Preço por veículo" resumo={f.sob_cotacao ? 'Sob cotação' : precos.length ? `${precos.length} veículo${precos.length > 1 ? 's' : ''}, a partir de ${reais(Math.min(...precos.map((p) => p.preco)))}` : ''} podeAvancar={ok2} falta="Informe o preço de pelo menos um veículo.">
        {!f.sob_cotacao && <PrecosVeiculos veiculos={veiculos} precos={f.precos} onChange={(v) => set('precos', v)} nome="translados"/>}
        {dados.so_fixos && !f.sob_cotacao ? <OpcaoCompleto titulo="Sob cotação"/> : <Opcao titulo="Sob cotação" dica="O cliente pede e você responde o valor. Aparece na sua loja e no turivabrasil.com, e o pedido chega só para você." marcada={f.sob_cotacao} onChange={(v) => set('sob_cotacao', v)}/>}
        {!f.sob_cotacao && <p className="text-[12px] text-gray-500">{ONDE_VENDE}</p>}
      </Secao>
      <Secao {...et.props(3)} titulo="Horários" resumo="Antecedência e horário de saída"><Regras f={f} set={set}/></Secao>
    </div>
    <p className="mt-3 text-[12px] text-gray-500">{aprovacao(item, 'o trecho, a observação ou a foto')}</p>
    <Rodape erro={erro} salvando={m.isPending} pronto={et.concluiu} onClick={salvar} texto={textoSalvar(item)}/>
  </Modal>
}

export const TIPO_VEICULO = { buggy: 'Buggy', quadricycle: 'Quadriciclo', utv_2: 'UTV 2 lugares', utv_4: 'UTV 4 lugares', jardineira: 'Jardineira', hilux_4x4: 'Hilux 4x4', hilux_sw4: 'Hilux SW4', van: 'Van', minibus: 'Micro-ônibus', boat: 'Barco ou lancha', other: 'Outro' }
export function FormVeiculo({ item, dados, onClose, onSalvo }) {
  const novo = !item.id
  const [foto, setFoto] = useState(null)
  const { f, set, erro, setErro, m } = useForm('veiculos', item, { opcional: !!item.opcional, name: item.name || '', vehicle_type: item.vehicle_type || 'buggy', description: item.description || '', seat_capacity: item.seat_capacity ?? '', luggage_capacity: item.luggage_capacity || '', modal: item.modal || dados.opcoes.modais[0]?.slug || 'terrestre',
    passeios: item.passeios !== false, translados: item.translados !== false }, onSalvo)
  const salvar = () => m.mutate({ opcional: f.opcional, name: f.name, vehicle_type: f.opcional ? 'other' : f.vehicle_type, description: f.description, modal: f.modal, passeios: f.opcional || f.passeios, translados: !f.opcional && f.translados,
    ...(f.opcional ? {} : { seat_capacity: inteiro(f.seat_capacity) || undefined, luggage_capacity: inteiro(f.luggage_capacity) }), ...(foto ? { foto } : {}) })
  return <Modal titulo={novo ? 'Novo veículo' : f.opcional ? 'Editar serviço opcional' : 'Editar veículo'} onClose={onClose}>
    <div className="space-y-3">
      {novo&&<RegioesHerdadas/>}
      {novo && <Segmento rotulo="Tipo" valor={f.opcional ? 's' : 'v'} onChange={(k) => set('opcional', k === 's')} opcoes={[['v', 'Veículo'], ['s', 'Serviço opcional']]}/>}
      {f.opcional && <p className="text-[12px] text-gray-500">Algo a mais que o cliente pode somar ao passeio, como fotógrafo ou guia.</p>}
      <Foto atual={foto || item.image_url} onFoto={setFoto} onErro={setErro} rotulo={f.opcional ? 'Foto (opcional)' : 'Foto do veículo'}/>
      <Rotulo t="Nome *"><input value={f.name} onChange={(e) => set('name', e.target.value)} maxLength={100} placeholder={f.opcional ? 'Ex.: Fotógrafo' : 'Ex.: Buggy vermelho'} className={campo}/></Rotulo>
      {!f.opcional && <>
        <div className="grid grid-cols-2 gap-3">
          <Rotulo t="Tipo"><select value={f.vehicle_type} onChange={(e) => set('vehicle_type', e.target.value)} className={campo + ' bg-white'}>{Object.entries(TIPO_VEICULO).map(([k, r]) => <option key={k} value={k}>{r}</option>)}</select></Rotulo>
          <Rotulo t="Anda em"><select value={f.modal} onChange={(e) => set('modal', e.target.value)} className={campo + ' bg-white'}>{dados.opcoes.modais.map((x) => <option key={x.slug} value={x.slug}>{x.name}</option>)}</select></Rotulo>
          <Rotulo t="Passageiros *"><input value={f.seat_capacity} onChange={(e) => set('seat_capacity', e.target.value.replace(/\D/g, '').slice(0, 3))} inputMode="numeric" className={campo}/></Rotulo>
          <Rotulo t="Malas"><input value={f.luggage_capacity} onChange={(e) => set('luggage_capacity', e.target.value.replace(/\D/g, '').slice(0, 3))} inputMode="numeric" className={campo}/></Rotulo>
        </div>
        <Opcao titulo="Usar em passeios" marcada={f.passeios} onChange={(v) => set('passeios', v)}/>
        <Opcao titulo="Usar em translados" marcada={f.translados} onChange={(v) => set('translados', v)}/>
      </>}
      <Rotulo t="Descrição (opcional)"><input value={f.description} onChange={(e) => set('description', e.target.value)} maxLength={500} className={campo}/></Rotulo>
      <p className="text-[12px] text-gray-500">O preço é definido em cada passeio ou translado. O item vale só nos serviços que você criar. {aprovacao(item, f.opcional ? 'nome, descrição ou foto' : 'nome, foto, tipo ou número de passageiros')}</p>
    </div>
    <Rodape erro={erro} salvando={m.isPending} onClick={salvar} texto={textoSalvar(item)}/>
  </Modal>
}

const Valor = ({ f, set, tipo, valor, rotulo }) => <div className="grid grid-cols-2 items-end gap-3">
  <div><p className="mb-1 text-[13px] font-semibold text-gray-600">{rotulo}</p><Segmento rotulo={rotulo} valor={f[tipo]} onChange={(k) => { set(tipo, k); set(valor, '') }} opcoes={[['percentage', '%'], ['fixed', 'R$']]}/></div>
  <input aria-label="Valor" value={f[valor]} onChange={(e) => set(valor, f[tipo] === 'fixed' ? mascaraDinheiro(e.target.value) : e.target.value.replace(/[^\d,]/g, '').slice(0, 5))} inputMode={f[tipo] === 'fixed' ? 'numeric' : 'decimal'} placeholder={f[tipo] === 'fixed' ? 'R$ 0,00' : 'Ex.: 20'} className={campo + ' h-[50px]'}/></div>
const doValor = (tipo, v) => (v == null ? '' : tipo === 'fixed' ? dinheiroDe(v) : String(v).replace('.', ','))

export function FormTemporada({ item, onClose, onSalvo }) {
  const { f, set, erro, setErro, m } = useForm('temporadas', item, { name: item.name || '', tipo: item.tipo || 'temporada', start_date: String(item.start_date || '').slice(0, 10), end_date: String(item.end_date || '').slice(0, 10), additional_type: item.additional_type || 'percentage', valor: doValor(item.additional_type, item.additional_value), is_active: item.is_active !== false }, onSalvo)
  const exata = f.tipo === 'data'
  const salvar = () => {
    if (!f.start_date || !f.end_date) return setErro('Informe o primeiro e o último dia.')
    if (f.valor === '') return setErro('Informe o acréscimo.')
    m.mutate({ name: f.name, tipo: f.tipo, start_date: f.start_date, end_date: f.end_date, additional_type: f.additional_type, additional_value: paraNumero(f.valor), is_active: f.is_active })
  }
  return <Modal titulo={item.id ? 'Editar temporada' : 'Nova temporada'} onClose={onClose}>
    <div className="space-y-3">
      <Rotulo t="Nome *"><input value={f.name} onChange={(e) => set('name', e.target.value)} maxLength={80} placeholder={exata ? 'Ex.: Réveillon' : 'Ex.: Alta temporada'} className={campo}/></Rotulo>
      <Segmento rotulo="Quando vale" valor={f.tipo} onChange={(k) => set('tipo', k)} opcoes={[['temporada', 'Todo ano'], ['data', 'Datas exatas']]}/>
      <div className="grid grid-cols-2 gap-3">
        <Rotulo t="Primeiro dia"><input type="date" value={f.start_date} onChange={(e) => set('start_date', e.target.value)} className={campoData}/></Rotulo>
        <Rotulo t="Último dia"><input type="date" value={f.end_date} onChange={(e) => set('end_date', e.target.value)} className={campoData}/></Rotulo>
      </div>
      <p className="text-[12px] text-gray-500">{exata ? 'Vale só nestas datas e tem prioridade sobre a temporada.' : 'Repete todo ano. Só o dia e o mês contam.'}</p>
      <Valor f={f} set={set} tipo="additional_type" valor="valor" rotulo="Acréscimo em"/>
      <p className="rounded-xl bg-gray-50 p-3 text-[12px] text-gray-600">O acréscimo entra só nos passeios e translados que você criou. Os da Turiva seguem as temporadas da Turiva. Duas regras no mesmo dia nunca somam.</p>
    </div>
    <Rodape erro={erro} salvando={m.isPending} onClick={salvar}/>
  </Modal>
}

// Onde o cupom funciona. "Loja" é o padrão do cupom novo de quem vende pela loja.
const ONDE_CUPOM = [
  ['loja', 'Só na minha loja', 'Em todo passeio e translado com preço na sua loja, inclusive os da Turiva. Não funciona no site da Turiva nem em outras lojas.'],
  ['meus', 'Nos serviços que eu criei', 'Na sua loja e no site da Turiva. Não vale para os serviços da Turiva.'],
]
export function FormCupom({ item, dados, onClose, onSalvo }) {
  const { f, set, erro, setErro, m } = useForm('cupons', item, { code: item.code || '', discount_type: item.discount_type || 'percentage', valor: doValor(item.discount_type, item.discount_value), valid_until: item.valid_until || '', usage_limit_total: item.usage_limit_total ?? '', umaVez: item.id ? item.usage_limit_per_user === 1 : true, min_order_amount: item.min_order_amount ? dinheiroDe(item.min_order_amount) : '', onde: item.applicable_service_type || '', lugar: (item.id ? item.so_na_loja : dados.personalizada) ? 'loja' : 'meus', is_active: item.is_active !== false }, onSalvo)
  const salvar = () => {
    if (!(paraNumero(f.valor) > 0)) return setErro('Informe o desconto.')
    m.mutate({ code: f.code, discount_type: f.discount_type, discount_value: paraNumero(f.valor), valid_until: f.valid_until, usage_limit_total: inteiro(f.usage_limit_total), usage_limit_per_user: f.umaVez ? 1 : null, min_order_amount: f.min_order_amount ? paraNumero(f.min_order_amount) : null, applicable_service_type: f.onde || null, ...(dados.cupom_da_loja ? { so_na_loja: f.lugar === 'loja' } : {}), is_active: f.is_active })
  }
  return <Modal titulo={item.id ? 'Editar cupom' : 'Novo cupom'} onClose={onClose}>
    <div className="space-y-3">
      <Rotulo t="Código *"><input value={f.code} onChange={(e) => set('code', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20))} autoCapitalize="characters" autoCorrect="off" spellCheck={false} placeholder="Ex.: VERAO10" className={campo + ' font-bold tracking-wide'}/></Rotulo>
      <Valor f={f} set={set} tipo="discount_type" valor="valor" rotulo="Desconto em"/>
      {dados.cupom_da_loja && <fieldset className="space-y-2"><legend className="mb-1 text-[13px] font-semibold text-gray-700">Onde funciona</legend>
        {ONDE_CUPOM.map(([k, titulo, dica]) => <label key={k} className={'flex cursor-pointer items-start gap-3 rounded-xl border p-3 ' + (f.lugar === k ? 'border-gray-900' : 'border-gray-200')}>
          <input type="radio" name="onde-funciona" checked={f.lugar === k} onChange={() => set('lugar', k)} className="mt-0.5 h-5 w-5 shrink-0 accent-gray-900"/>
          <span className="min-w-0 flex-1"><span className="block text-[14px] font-bold text-gray-900">{titulo}</span><span className="block text-[12px] leading-snug text-gray-500">{dica}{k === 'loja' && !dados.personalizada && ' Precisa da loja personalizada ligada.'}</span></span></label>)}</fieldset>}
      <Rotulo t="Vale para"><select value={f.onde} onChange={(e) => set('onde', e.target.value)} className={campo + ' bg-white'}><option value="">Passeios e translados</option><option value="tour">Só passeios</option><option value="transfer">Só translados</option></select></Rotulo>
      <div className="grid grid-cols-2 gap-3">
        <Rotulo t="Válido até"><input type="date" value={f.valid_until} onChange={(e) => set('valid_until', e.target.value)} className={campoData}/></Rotulo>
        <Rotulo t="Total de usos"><input value={f.usage_limit_total} onChange={(e) => set('usage_limit_total', e.target.value.replace(/\D/g, '').slice(0, 5))} inputMode="numeric" placeholder="Sem limite" className={campo}/></Rotulo>
      </div>
      <Rotulo t="Compra mínima"><input value={f.min_order_amount} onChange={(e) => set('min_order_amount', mascaraDinheiro(e.target.value))} inputMode="numeric" placeholder="Sem mínimo" className={campo}/></Rotulo>
      <Opcao titulo="Um uso por cliente" marcada={f.umaVez} onChange={(v) => set('umaVez', v)}/>
      <p className="rounded-xl bg-gray-50 p-3 text-[12px] text-gray-600">{dados.cupom_da_loja ? 'O desconto sai da sua venda. O sinal do cliente é calculado sobre o valor já com desconto.' : 'Vale só no que você criou, na sua loja e no site oficial.'}</p>
    </div>
    <Rodape erro={erro} salvando={m.isPending} onClick={salvar}/>
  </Modal>
}

