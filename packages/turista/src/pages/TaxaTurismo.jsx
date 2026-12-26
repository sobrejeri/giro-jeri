import React, { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Compass, Car, Ticket, CheckCircle2, FileDown } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { api } from '../lib/api'
import './TaxaTurismo.css'
const key='turiva-taxa-hml-draft'
const today=()=>new Date(Date.now()-10800000).toISOString().slice(0,10)
const blank=()=>({name:'',birth:'',docType:'CPF',docNumber:'',gender:'NaoInfo',condition:'1',include:false})
const initial=()=>({id:crypto.randomUUID(),arrival:today(),departure:today(),shared:{countryId:'76',state:'CE',city:'',streetType:'RUA',street:'',number:'',hotelId:'0',hotelOther:'',email:'',motive:'Turismo e Lazer'},travelers:[blank()],consent:false})
function restore(){try{const d=JSON.parse(sessionStorage.getItem(key));if(d&&Date.now()-d.at<1800000&&d.data?.travelers?.length)return d.data}catch{}return initial()}
const brl=x=>(x/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})
const maskCPF=x=>{const d=x.replace(/\D/g,'').slice(0,11);return d.slice(0,3)+(d.length>3?'.'+d.slice(3,6):'')+(d.length>6?'.'+d.slice(6,9):'')+(d.length>9?'-'+d.slice(9):'')}
const dateMask=x=>x.replace(/\D/g,'').slice(0,8).replace(/^(\d{2})(\d)/,'$1/$2').replace(/^(\d{2}\/\d{2})(\d)/,'$1/$2')
const iso=x=>x.split('/').reverse().join('-')
const birthOk=x=>/^\d{2}\/\d{2}\/\d{4}$/.test(x)&&Number.isFinite(Date.parse(iso(x)))&&new Date(iso(x)).toISOString().slice(0,10)===iso(x)&&iso(x)<=today()
const done=t=>t.name.trim().length>=3&&birthOk(t.birth)&& (t.docType==='CPF'?t.docNumber.replace(/\D/g,'').length===11:/^[A-Z0-9]{5,20}$/.test(t.docNumber))
const stages={generate:'Aguardando guia',payment:'Aguardando baixa simulada',done:'Voucher de demonstração disponível'}
export default function TaxaTurismo(){
  const {token}=useAuth(),nav=useNavigate()
  const [form,setForm]=useState(restore),[step,setStep]=useState(()=>{try{const d=JSON.parse(sessionStorage.getItem(key));return d&&Date.now()-d.at<1800000&&d.data?.consent?3:1}catch{return 1}}),[config,setConfig]=useState(null),[orders,setOrders]=useState([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[me,setMe]=useState(null)
  const [view,setView]=useState(new URLSearchParams(location.search).has('pedido')?'orders':'form')
  useEffect(()=>{api.taxaConfig().then(setConfig).catch(e=>setError(e.message))},[])
  useEffect(()=>{try{sessionStorage.setItem(key,JSON.stringify({at:Date.now(),data:form}))}catch{}},[form])
  const refresh=()=>{if(token){api.taxaMe().then(setMe).catch(e=>setError(e.message));api.taxaPedidos().then(r=>setOrders(r.orders||[])).catch(e=>setError(e.message))}}
  useEffect(refresh,[token])
  const put=(k,v)=>setForm(f=>({...f,[k]:v})), shared=(k,v)=>setForm(f=>({...f,shared:{...f.shared,[k]:v}}))
  const traveler=(i,k,v)=>setForm(f=>({...f,travelers:f.travelers.map((t,j)=>j===i?{...t,[k]:v}:t)}))
  const days=Math.round((Date.parse(form.departure)-Date.parse(form.arrival))/86400000)+1
  const age=t=>{const b=iso(t.birth),d=form.arrival;return +d.slice(0,4)-+b.slice(0,4)-(d.slice(5)<b.slice(5)?1:0)}
  const exempt=t=>birthOk(t.birth)&&(age(t)<=12||age(t)>60||t.condition==='2')&&!t.include
  const due=form.travelers.filter(t=>!exempt(t)).length
  const goLogin=()=>nav('/login',{state:{from:'/taxa-turismo'}})
  async function submit(){setError('');if(!token){goLogin();return}if(!me?.verified){setError('Confirme seu WhatsApp pelo login do Turiva.');return}setBusy(true);try{const r=await api.taxaSubmit({...form,travelers:form.travelers.map(t=>({...t,birth:iso(t.birth)}))});if(r.exemptOnly){setError(r.message);return}setForm(initial());sessionStorage.removeItem(key);setStep(1);setView('orders');refresh()}catch(e){setError(e.message)}finally{setBusy(false)}}
  async function download(id,kind){try{const r=await api.taxaDocumento(id,kind);const body=Uint8Array.from(atob(r.file.content),c=>c.charCodeAt(0));const url=URL.createObjectURL(new Blob([body],{type:'application/pdf'}));const a=document.createElement('a');a.href=url;a.download='taxa-'+kind+'-DEMONSTRACAO.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000)}catch(e){setError(e.message)}}
  const lists=config?.lists
  const field=(label,value,onChange,props={})=><label>{label}<input value={value} onChange={e=>onChange(e.target.value)} {...props}/></label>
  const select=(label,value,onChange,opts)=><label>{label}<select value={value} onChange={e=>onChange(e.target.value)}><option value="">Selecione</option>{opts.map(o=><option key={o.v??o} value={o.v??o}>{o.t??o}</option>)}</select></label>
  return <main className="taxa-shell">
    <nav className="taxa-tabs"><Link to="/passeios"><Compass size={17}/>Passeios</Link><Link to="/transfers"><Car size={17}/>Translados</Link><Link aria-current="page" to="/taxa-turismo"><Ticket size={17}/>Taxa de Turismo</Link></nav>
    <section className="taxa-hero"><small>JERICOACOARA · TURIVA</small><h1>Taxa de Turismo</h1><p>Organize os dados da viagem em um só lugar.</p></section>
    <p className="taxa-warning">Ambiente de homologação. Use somente dados fictícios. Guias e vouchers demonstrativos, sem cobrança ou validade municipal.</p>
    <div className="taxa-switch"><button onClick={()=>setView('form')} aria-pressed={view==='form'}>Nova solicitação</button><button onClick={()=>{setView('orders');refresh()}} aria-pressed={view==='orders'}>Minhas taxas</button></div>
    {error&&<p role="alert" className="taxa-warning">{error}</p>}
    {view==='orders'?<section className="taxa-card"><h2>Minhas taxas</h2>{!token?<button onClick={goLogin}>Entrar com Turiva</button>:<><button onClick={refresh}>Atualizar situação</button>{orders.length===0&&<p>Nenhuma solicitação de demonstração.</p>}{orders.map(o=><article key={o.id}><h3>Viagem {o.snapshot.arrival} a {o.snapshot.departure}</h3>{o.jobs.map(j=><div className="taxa-job" key={j.id}><strong>{j.name}</strong><p>{stages[j.stage]||j.stage}</p>{j.hasBoleto&&<button onClick={()=>download(j.id,'boleto')}><FileDown size={16}/> Guia de demonstração</button>}{j.hasVoucher&&<button onClick={()=>download(j.id,'voucher')}><FileDown size={16}/> Voucher de demonstração</button>}</div>)}</article>)}</>}</section>:
    <section className="taxa-card"><p className="taxa-progress">Etapa {step} de 3 · {['Viagem','Viajantes','Revisão'][step-1]}</p>
    {step===1&&<><h2>Dados da viagem</h2><div className="taxa-grid">{field('Chegada',form.arrival,v=>{put('arrival',v);if(form.departure<v)put('departure',v)},{type:'date',min:today()})}{field('Saída',form.departure,v=>put('departure',v),{type:'date',min:form.arrival})}</div><p>{days>0&&Number.isFinite(days)?days+' dias de estadia (estimativa)':''}</p>{days>10&&<p className="taxa-warning">Mais de 10 dias: renovação deve ser conferida no portal oficial.</p>}{lists&&<>{select('Hospedagem',form.shared.hotelId,v=>shared('hotelId',v),[{v:'0',t:'Minha hospedagem não está na lista'},...lists.hotels])}{form.shared.hotelId==='0'&&field('Nome da hospedagem',form.shared.hotelOther,v=>shared('hotelOther',v.toUpperCase()),{maxLength:50})}{select('Motivo da viagem',form.shared.motive,v=>shared('motive',v),lists.motives)}</>}<button disabled={!config||days<1||days>10||!form.shared.hotelId||(form.shared.hotelId==='0'&&form.shared.hotelOther.trim().length<3)} onClick={()=>setStep(2)}>Continuar</button></>}
    {step===2&&lists&&<><h2>Viajantes e residência</h2><p className="taxa-counter">{form.travelers.filter(done).length} de {form.travelers.length} cadastros preenchidos · {form.travelers.filter(t=>!done(t)).length} pendentes</p>
    {select('País',form.shared.countryId,v=>{shared('countryId',v);shared('state','');shared('city','')},lists.countries)}
    {form.shared.countryId==='76'?<div className="taxa-grid">{select('Estado',form.shared.state,v=>{shared('state',v);shared('city','')},lists.states)}{select('Cidade',form.shared.city,v=>shared('city',v),lists.cities[form.shared.state]||[])}</div>:<div className="taxa-grid">{field('Estado / região',form.shared.state,v=>shared('state',v))}{field('Cidade',form.shared.city,v=>shared('city',v))}</div>}
    <div className="taxa-grid">{select('Tipo de logradouro',form.shared.streetType,v=>shared('streetType',v),['RUA','AV','TRV','EST','ROD','OUT'])}{field('Endereço',form.shared.street,v=>shared('street',v.toUpperCase()))}{field('Número (ou SN)',form.shared.number,v=>shared('number',v.toUpperCase()),{maxLength:5})}{field('E-mail (opcional)',form.shared.email,v=>shared('email',v),{type:'email'})}</div>
    {form.travelers.map((t,i)=><article key={i}><h3>Viajante {i+1} {done(t)&&<CheckCircle2 size={17}/>}</h3>{field('Nome completo',t.name,v=>traveler(i,'name',v.toUpperCase()),{maxLength:50})}<div className="taxa-grid">{field('Nascimento',t.birth,v=>traveler(i,'birth',dateMask(v)),{inputMode:'numeric',placeholder:'DD/MM/AAAA'})}{select('Documento',t.docType,v=>setForm(f=>({...f,travelers:f.travelers.map((x,j)=>j===i?{...x,docType:v,docNumber:''}:x)})),['CPF','PASSAPORTE'])}</div>{field(t.docType,t.docNumber,v=>traveler(i,'docNumber',t.docType==='CPF'?maskCPF(v):v.toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,20)),{inputMode:t.docType==='CPF'?'numeric':'text'})}{select('Gênero',t.gender,v=>traveler(i,'gender',v),[{v:'NaoInfo',t:'Prefiro não informar'},'Feminino','Masculino'])}<label className="taxa-check"><input type="checkbox" checked={t.condition==='2'} onChange={e=>traveler(i,'condition',e.target.checked?'2':'1')}/>Indicar possível isenção por deficiência (opcional)</label>{exempt(t)&&<p>Possível isenção; conferir requisitos no portal oficial. <button type="button" className="taxa-secondary" onClick={()=>traveler(i,'include',true)}>Incluir guia de teste</button></p>}{form.travelers.length>1&&<button className="taxa-secondary" onClick={()=>put('travelers',form.travelers.filter((_,j)=>j!==i))}>Remover viajante</button>}</article>)}
    <button className="taxa-secondary" disabled={form.travelers.length>=12} onClick={()=>put('travelers',[...form.travelers,blank()])}>+ Adicionar viajante</button><button disabled={form.travelers.some(t=>!done(t))||!form.shared.city||form.shared.street.trim().length<2} onClick={()=>setStep(3)}>Revisar solicitação</button></>}
    {step===3&&<><h2>Revise antes de solicitar</h2><p>{form.arrival} a {form.departure} · {form.travelers.length} viajantes</p><p>{due} guias estimadas · {form.travelers.length-due} possíveis isentos</p><h2>{brl(due*(config?.prices.base||4150))}</h2><p>Estimativa demonstrativa da taxa municipal, sem tarifa do Turiva e sem cobrança nesta versão.</p><label className="taxa-check"><input type="checkbox" checked={form.consent} onChange={e=>put('consent',e.target.checked)}/>Confirmo que usei dados fictícios e autorizo o uso para este teste.</label>{token&&<p>{me?.verified?'WhatsApp verificado '+me.phone:'É necessário confirmar o WhatsApp.'}</p>}<button disabled={busy||!form.consent||(token&&!me?.verified)} onClick={submit}>{busy?'Enviando…':token?'Solicitar demonstração':'Entrar com WhatsApp para continuar'}</button>{token&&!me?.verified&&<button className="taxa-secondary" onClick={goLogin}>Confirmar WhatsApp</button>}</>}
    {step>1&&<button className="taxa-secondary" onClick={()=>setStep(s=>s-1)}>Voltar</button>}<button className="taxa-secondary" onClick={()=>{sessionStorage.removeItem(key);setForm(initial());setStep(1);setError('')}}>Limpar dados de teste</button></section>}
    <p className="taxa-footer">Turiva não é um canal oficial da Prefeitura. A taxa real deve ser paga diretamente pelo canal municipal autorizado.</p>
  </main>
}
