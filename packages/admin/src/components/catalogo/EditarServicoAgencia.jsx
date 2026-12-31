import DuracaoInput from '../../../../shared/DuracaoInput.jsx'
import { useState } from 'react'
import { useQuery, useMutation } from '@tanstack/react-query'
import { api } from '../../lib/api'
import Modal from '../ui/Modal'
import LocalEmbarque from './LocalEmbarque'
import { erroNosEmbarques } from '../../../../api/src/lib/embarque.js'
const campo = 'mt-1 w-full rounded-lg border border-gray-600 bg-gray-900 px-3 py-2.5 text-base text-gray-100'
const tipos = { buggy:'Buggy',quadricycle:'Quadriciclo',utv_2:'UTV 2 lugares',utv_4:'UTV 4 lugares',jardineira:'Jardineira',hilux_4x4:'Hilux 4x4',hilux_sw4:'Hilux SW4',van:'Van',minibus:'Micro-ônibus',boat:'Barco ou lancha',other:'Outro' }
const nomes = {passeio:'passeio',rota:'translado',veiculo:'veículo ou opcional'}
const number = v=>v===''||v==null?null:Number(v)
const Rotulo = ({t,children}) => <label className="block text-sm font-semibold text-gray-300">{t}{children}</label>

function inicial(item,tipo,podeEmbarque) {
  const horarios={min_advance_hours:item.min_advance_hours??'',booking_cutoff_time:item.booking_cutoff_time||'',service_window_start:item.service_window_start||'',service_window_end:item.service_window_end||''}
  if(tipo==='passeio')return {name:item.name,category_id:item.category_id||'',short_description:item.short_description||'',full_description:item.full_description||'',duration_hours:item.duration_hours??'',max_people:item.max_people??'',includes_text:item.includes_text||'',excludes_text:item.excludes_text||'',cancellation_policy_text:item.cancellation_policy_text||'',sob_cotacao:!!item.sob_cotacao,privativo:!!item.privativo,compartilhado:!!item.compartilhado,preco_pessoa:item.preco_pessoa??'',preco_a_partir:item.sob_cotacao?item.preco_a_partir??'':'',...(podeEmbarque?{locais:item.embarque?[item.embarque,...(item.outros_embarques||[])]:[]}:{}),...horarios}
  if(tipo==='rota')return {origin_name:item.origin_name,destination_name:item.destination_name,description:item.description||'',sob_cotacao:!!item.sob_cotacao,...horarios}
  return {name:item.name,vehicle_type:item.vehicle_type||'other',description:item.description||'',seat_capacity:item.seat_capacity??'',luggage_capacity:item.luggage_capacity??'',modal:item.modal||'terrestre',opcional:!!item.opcional,passeios:item.passeios!==false,translados:item.translados!==false}
}
function Form({data,tipo,onClose,onSaved,onSaving}) {
  const {item,opcoes,agencia,revisao}=data
  const [f,setF]=useState(()=>inicial(item,tipo,data.embarque)),[precos,setPrecos]=useState(()=>Object.fromEntries((item.veiculos||[]).map(v=>[v.id,String(v.preco)])))
  const [foto,setFoto]=useState(null),[lendo,setLendo]=useState(false),[erroFoto,setErroFoto]=useState(''),[erro,setErro]=useState('')
  const m=useMutation({mutationFn: body=>api.editAgencyService(item.id,tipo,body),onMutate:()=>onSaving(true),onSettled:()=>onSaving(false),onSuccess:onSaved,onError:e=>setErro(e.message||'Não foi possível salvar.')})
  const set=(k,v)=>{setF(x=>({...x,[k]:v}));setErro('')}
  const txt=(k,label,props={})=><Rotulo key={k} t={label}><input className={campo} value={f[k]??''} onChange={e=>set(k,e.target.value)} {...props}/></Rotulo>
  const area=(k,label,maxLength)=><Rotulo key={k} t={label}><textarea className={campo} rows={3} maxLength={maxLength} value={f[k]??''} onChange={e=>set(k,e.target.value)}/></Rotulo>
  const check=(k,label,disabled=false)=><label key={k} className="flex items-center gap-2 text-sm text-gray-300"><input type="checkbox" checked={!!f[k]} disabled={disabled} onChange={e=>set(k,e.target.checked)}/>{label}</label>
  const cat=opcoes.categorias.find(c=>c.id===f.category_id)
  const disponiveis=opcoes.veiculos.filter(v=>tipo==='passeio'?v.passeios&&(v.opcional||!cat?.modal||!v.modal||cat.modal===v.modal):v.translados&&!v.opcional)
  const usaPrecos=tipo!=='veiculo'&&!f.sob_cotacao&&(tipo==='rota'||f.privativo)
  const faltantes=Object.keys(precos).filter(id=>precos[id]!==''&&!disponiveis.some(v=>v.id===id))
  const salvar=e=>{
    e.preventDefault();setErro('')
    if(erroFoto||lendo)return
    if(usaPrecos&&faltantes.length){setErro('Remova os veículos incompatíveis antes de salvar.');return}
    let dados={...f}
    for(const k of ['duration_hours','max_people','min_advance_hours','preco_pessoa','preco_a_partir','seat_capacity','luggage_capacity']) if(k in dados) dados[k]=number(dados[k])
    if(f.locais){
      const falta=erroNosEmbarques(f.locais)
      if(falta){setErro(falta);return}
      delete dados.locais;dados.embarque=f.locais[0]||null
      if(data.varios_embarques)dados.outros_embarques=f.locais.slice(1)
    }
    if(tipo!=='veiculo'){
      dados.veiculos=usaPrecos?Object.entries(precos).filter(([,p])=>p!=='').map(([id,p])=>({id,preco:Number(p)})):[]
      if(tipo==='passeio'){
        if(f.sob_cotacao){dados.privativo=false;dados.compartilhado=false;dados.preco_pessoa=null}
        else {dados.preco_a_partir=null;if(!f.compartilhado)dados.preco_pessoa=null}
      }
    }else if(f.opcional){delete dados.seat_capacity;dados.vehicle_type='other';dados.passeios=true;dados.translados=false}
    if(foto)dados.foto=foto
    m.mutate({revisao,dados})
  }
  const lerFoto=async e=>{
    const file=e.target.files?.[0];if(!file)return
    setLendo(true);setErroFoto('')
    try{
      if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>3*1024*1024)throw Error('Escolha uma foto JPG, PNG ou WebP de até 3 MB.')
      const reader=new FileReader()
      const url=await new Promise((resolve,reject)=>{reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('Não foi possível ler a foto.'));reader.readAsDataURL(file)})
      setFoto(url)
    }catch(err){setErroFoto(err.message);setFoto(null)}finally{setLendo(false)}
  }
  return <form onSubmit={salvar} className="space-y-4">
    <div className="rounded-xl border border-gray-700 bg-gray-900 p-3 text-sm text-gray-300"><b>Agência criadora:</b> {agencia.nome}<p className="mt-1 text-xs text-gray-400">A autoria, a situação de aprovação e as reservas já registradas não serão alteradas. Os preços valem para novos pedidos. A edição fica registrada no histórico administrativo.</p></div>
    {tipo==='rota'?<div className="grid gap-3 sm:grid-cols-2">{txt('origin_name','Origem',{required:true,maxLength:120})}{txt('destination_name','Destino',{required:true,maxLength:120})}</div>:txt('name','Nome',{required:true,maxLength:tipo==='veiculo'?100:120})}
    {tipo==='passeio'?<><Rotulo t="Categoria"><select className={campo} required value={f.category_id} onChange={e=>set('category_id',e.target.value)}><option value="">Escolha</option>{opcoes.categorias.map(c=><option key={c.id} value={c.id}>{c.nome}</option>)}</select></Rotulo>{txt('short_description','Resumo',{required:true,minLength:10,maxLength:300})}{area('full_description','Descrição e roteiro',3000)}<div className="grid gap-3 sm:grid-cols-2"><DuracaoInput value={f.duration_hours} onChange={v=>set('duration_hours',v)} className={campo + ' px-1'} labelClass="text-sm font-semibold text-gray-300"/>{txt('max_people','Máximo de pessoas',{type:'number',min:1,max:500,step:1})}</div>{area('includes_text','O que inclui',1000)}{area('excludes_text','O que não inclui',1000)}{area('cancellation_policy_text','Política de cancelamento',1000)}</>:area('description','Descrição',tipo==='rota'?1000:500)}
    <div className="space-y-2"><Rotulo t="Foto"><input className={campo} type="file" accept="image/jpeg,image/png,image/webp" onChange={lerFoto} disabled={lendo||m.isPending}/></Rotulo>{(foto||item.cover_image_url||item.image_url)&&<img alt="Foto atual ou prévia do serviço" src={foto||item.cover_image_url||item.image_url} className="h-32 max-w-full rounded-lg object-contain"/>}{foto&&<button type="button" onClick={()=>setFoto(null)} className="text-sm text-gray-300 underline">Manter foto anterior</button>}{lendo&&<p className="text-sm text-gray-400">Carregando foto…</p>}{erroFoto&&<p role="alert" className="text-sm text-red-400">{erroFoto} <button type="button" className="underline" onClick={()=>setErroFoto('')}>Manter foto anterior</button></p>}</div>
    {tipo==='veiculo'?<>{!f.opcional&&<><div className="grid gap-3 sm:grid-cols-2"><Rotulo t="Tipo"><select className={campo} value={f.vehicle_type} onChange={e=>set('vehicle_type',e.target.value)}>{Object.entries(tipos).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></Rotulo><Rotulo t="Modalidade"><select className={campo} value={f.modal} onChange={e=>set('modal',e.target.value)}>{opcoes.modais.map(v=><option key={v.slug} value={v.slug}>{v.name}</option>)}</select></Rotulo>{txt('seat_capacity','Passageiros',{type:'number',min:1,max:100,required:true})}{txt('luggage_capacity','Malas',{type:'number',min:0,max:100})}</div>{check('passeios','Usar em passeios')}{check('translados','Usar em translados')}</>}{f.opcional&&<p className="text-sm text-gray-400">Serviço adicional: preço definido no passeio.</p>}</>:<>
      <fieldset className="space-y-3 rounded-xl border border-gray-700 p-3"><legend className="px-1 font-semibold text-gray-200">Preços e veículos</legend>
      {check('sob_cotacao','Sob cotação',data.so_fixos&&!f.sob_cotacao)}
      {tipo==='passeio'&&f.sob_cotacao&&txt('preco_a_partir','A partir de (R$, opcional)',{type:'number',min:.01,max:99999,step:.01})}
      {tipo==='passeio'&&!f.sob_cotacao&&<>{check('privativo','Privativo')}{check('compartilhado','Compartilhado')}{f.compartilhado&&txt('preco_pessoa','Preço por pessoa (R$)',{type:'number',required:true,min:.01,max:99999,step:.01})}</>}
      {usaPrecos&&<div className="space-y-2"><p className="text-xs text-gray-400">Preencha o valor para disponibilizar um veículo. Em branco, ele fica fora da oferta.</p>
      {disponiveis.map(v=><div key={v.id} className="flex flex-wrap items-center justify-between gap-2"><label className="min-w-0 flex-1 text-sm text-gray-300" htmlFor={'preco-'+v.id}>{v.nome}{v.opcional?' · opcional':v.pendente?' · aguardando aprovação':''}</label><input id={'preco-'+v.id} value={precos[v.id]??''} onChange={e=>setPrecos(x=>({...x,[v.id]:e.target.value}))} type="number" min=".01" max="99999" step=".01" placeholder="R$" className="w-28 rounded-lg border border-gray-600 bg-gray-900 px-3 py-2 text-base text-gray-100"/></div>)}
      {faltantes.map(id=><p key={id} className="text-xs text-amber-300">Veículo anteriormente selecionado não está mais disponível. <button type="button" onClick={()=>setPrecos(x=>({...x,[id]:''}))} className="underline">Remover da oferta</button></p>)}</div>}
      </fieldset>
      {tipo==='passeio'&&data.embarque&&<LocalEmbarque locais={f.locais} varios={data.varios_embarques} onChange={v=>set('locais',v)}/>}
      <fieldset className="grid gap-3 rounded-xl border border-gray-700 p-3 sm:grid-cols-2"><legend className="px-1 font-semibold text-gray-200">Horários e antecedência</legend>{txt('min_advance_hours','Antecedência mínima (horas)',{type:'number',min:0,max:720})}{txt('booking_cutoff_time','Limite para o mesmo dia',{type:'time'})}{txt('service_window_start','Primeira saída',{type:'time'})}{txt('service_window_end','Última saída',{type:'time'})}</fieldset>
    </>}
    {erro&&<p role="alert" className="rounded-lg bg-red-900/30 p-3 text-sm text-red-300">{erro}</p>}
    <div className="flex gap-3"><button type="button" disabled={m.isPending} onClick={onClose} className="flex-1 rounded-lg border border-gray-600 py-3 text-sm font-semibold text-gray-300">Cancelar</button><button type="submit" disabled={m.isPending||lendo||!!erroFoto} className="flex-1 rounded-lg bg-brand py-3 text-sm font-bold text-white disabled:opacity-50">{m.isPending?'Salvando…':'Salvar alterações'}</button></div>
  </form>
}

export default function EditarServicoAgencia({servico,onClose,onSaved}) {
  const [ocupado,setOcupado]=useState(false)
  const q=useQuery({queryKey:['agency-service-edit',servico.tipo,servico.id],queryFn:()=>api.getAgencyServiceEdit(servico.id,servico.tipo),refetchOnWindowFocus:false,staleTime:0})
  // O formulário é montado somente após carregar o cadastro atual.
  return <Modal open title={'Editar '+(nomes[servico.tipo]||'serviço')} size="lg" onClose={()=>{if(!ocupado)onClose()}}>
    {q.isFetching?<p className="text-sm text-gray-400">Carregando cadastro…</p>:q.isError?<p role="alert" className="text-sm text-red-300">{q.error.message} <button type="button" onClick={()=>q.refetch()} className="underline">Tentar novamente</button></p>:q.data&&<Form data={q.data} tipo={servico.tipo} onClose={onClose} onSaved={onSaved} onSaving={setOcupado}/>}
  </Modal>
}
