import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import countryCodes from '../i18n/taxaCountryCodes.json'
import { Link, useNavigate } from 'react-router-dom'
import { Compass, Car, Ticket, CheckCircle2, FileDown } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { api } from '../lib/api'
import './TaxaTurismo.css'
import { TAXA_DRAFT_KEY as key, TAXA_DRAFT_TTL as DRAFT_TTL } from '../lib/taxaJeriFeature'
const today=()=>new Date(Date.now()-10800000).toISOString().slice(0,10)
const blank=()=>({name:'',birth:'',docType:'CPF',docNumber:'',gender:'NaoInfo',condition:'1',include:false})
const initial=()=>({id:crypto.randomUUID(),arrival:today(),departure:today(),shared:{countryId:'76',state:'CE',city:'',streetType:'RUA',street:'',number:'',hotelId:'0',hotelOther:'',email:'',motive:'Turismo e Lazer'},travelers:[blank()],consent:false})
function savedDraft(){try{const d=JSON.parse(sessionStorage.getItem(key));if(d&&Number.isFinite(d.at)&&Date.now()-d.at<DRAFT_TTL&&d.data?.travelers?.length)return d;sessionStorage.removeItem(key)}catch{}return null}
function restore(){return savedDraft()?.data||initial()}
const brl=(x,lang)=>(x/100).toLocaleString(lang==='pt'?'pt-BR':lang,{style:'currency',currency:'BRL'})
const maskCPF=x=>{const d=x.replace(/\D/g,'').slice(0,11);return d.slice(0,3)+(d.length>3?'.'+d.slice(3,6):'')+(d.length>6?'.'+d.slice(6,9):'')+(d.length>9?'-'+d.slice(9):'')}
const dateMask=x=>x.replace(/\D/g,'').slice(0,8).replace(/^(\d{2})(\d)/,'$1/$2').replace(/^(\d{2}\/\d{2})(\d)/,'$1/$2')
const iso=x=>x.split('/').reverse().join('-')
const birthOk=x=>/^\d{2}\/\d{2}\/\d{4}$/.test(x)&&Number.isFinite(Date.parse(iso(x)))&&new Date(iso(x)).toISOString().slice(0,10)===iso(x)&&iso(x)<=today()
const done=t=>t.name.trim().length>=3&&birthOk(t.birth)&& (t.docType==='CPF'?t.docNumber.replace(/\D/g,'').length===11:/^[A-Z0-9]{5,20}$/.test(t.docNumber))
const stages={generate:'waiting',payment:'payment',done:'done'}
export default function TaxaTurismo(){
  const {token}=useAuth(),nav=useNavigate()
  const {t,i18n}=useTranslation(),lang=(i18n.language||'pt').slice(0,2)
  const tr=(k,opts)=>t('taxaJeri.'+k,opts)
  const [draftAt,setDraftAt]=useState(()=>savedDraft()?.at||Date.now())
  const [form,setForm]=useState(restore),[step,setStep]=useState(()=>savedDraft()?.data?.consent?3:1),[config,setConfig]=useState(null),[orders,setOrders]=useState([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[me,setMe]=useState(null)
  const [view,setView]=useState(new URLSearchParams(location.search).has('pedido')?'orders':'form')
  useEffect(()=>{api.taxaConfig().then(setConfig).catch(e=>setError(e.message))},[])
  useEffect(()=>{try{sessionStorage.setItem(key,JSON.stringify({at:draftAt,data:form}))}catch{}},[form,draftAt])
  useEffect(()=>{const timer=setTimeout(()=>{sessionStorage.removeItem(key);setForm(initial());setStep(1);setDraftAt(Date.now());setError('draftExpired')},Math.max(0,draftAt+DRAFT_TTL-Date.now()));return ()=>clearTimeout(timer)},[draftAt])
  const refresh=()=>{if(token){api.taxaMe().then(setMe).catch(e=>setError(e.message));api.taxaPedidos().then(r=>setOrders(r.orders||[])).catch(e=>setError(e.message))}}
  useEffect(refresh,[token])
  const put=(k,v)=>setForm(f=>({...f,[k]:v})), shared=(k,v)=>setForm(f=>({...f,shared:{...f.shared,[k]:v}}))
  const traveler=(i,k,v)=>setForm(f=>({...f,travelers:f.travelers.map((t,j)=>j===i?{...t,[k]:v}:t)}))
  const days=Math.round((Date.parse(form.departure)-Date.parse(form.arrival))/86400000)+1
  const age=t=>{const b=iso(t.birth),d=form.arrival;return +d.slice(0,4)-+b.slice(0,4)-(d.slice(5)<b.slice(5)?1:0)}
  const exempt=t=>birthOk(t.birth)&&(age(t)<=12||age(t)>60||t.condition==='2')&&!t.include
  const due=form.travelers.filter(t=>!exempt(t)).length
  const goLogin=()=>nav('/login',{state:{from:'/taxa-turismo'}})
  async function submit(){setError('');if(!token){goLogin();return}if(!me?.verified){setError('verifyLogin');return}setBusy(true);try{const r=await api.taxaSubmit({...form,travelers:form.travelers.map(t=>({...t,birth:iso(t.birth)}))});if(r.exemptOnly){setError('onlyExempt');return}setForm(initial());sessionStorage.removeItem(key);setDraftAt(Date.now());setStep(1);setView('orders');refresh()}catch(e){setError(e.message)}finally{setBusy(false)}}
  async function download(id,kind){try{const r=await api.taxaDocumento(id,kind);const body=Uint8Array.from(atob(r.file.content),c=>c.charCodeAt(0));const url=URL.createObjectURL(new Blob([body],{type:'application/pdf'}));const a=document.createElement('a');a.href=url;a.download='taxa-'+kind+'-DEMONSTRACAO.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000)}catch(e){setError(e.message)}}
  const lists=config?.lists
  const labels={PASSAPORTE:'passport',NaoInfo:'noGender',Feminino:'female',Masculino:'male','Turismo e Lazer':'leisure','Negócios':'business','Pesquisa':'research','Outros':'other',RUA:'street',AV:'avenue',TRV:'lane',EST:'road',ROD:'highway',OUT:'other'}
  const displayOption=o=>{const value=o.v??o;return labels[value]?tr(labels[value]):o.t??o}
  const countryOptions=lists?.countries.map(c=>{try{return {...c,t:countryCodes[c.v]?new Intl.DisplayNames([lang],{type:'region'}).of(countryCodes[c.v]):c.t}}catch{return c}})||[]
  const shownError=['verifyLogin','onlyExempt','draftExpired'].includes(error)?tr(error):lang==='pt'?error:tr('error')
  const field=(label,value,onChange,props={})=><label>{label}<input aria-label={label} value={value} onChange={e=>onChange(e.target.value)} {...props}/></label>
  const select=(label,value,onChange,opts)=><label>{label}<select aria-label={label} value={value} onChange={e=>onChange(e.target.value)}><option value="">{tr('select')}</option>{opts.map(o=><option key={o.v??o} value={o.v??o}>{displayOption(o)}</option>)}</select></label>
  return <main className="taxa-shell">
    <nav className="taxa-tabs"><Link to="/passeios"><Compass size={17}/>{tr('tours')}</Link><Link to="/transfers"><Car size={17}/>{tr('transfers')}</Link><Link aria-current="page" to="/taxa-turismo"><Ticket size={17}/>{tr('title')}</Link></nav>
    <section className="taxa-hero"><small>JERICOACOARA · TURIVA</small><h1>{tr('title')}</h1><p>{tr('subtitle')}</p></section>
    <p className="taxa-warning">{tr('warning')}</p>
    <p className="taxa-privacy">{tr('retention')} <Link to="/privacidade">{tr('privacyLink')}</Link></p>
    <div className="taxa-switch"><button onClick={()=>setView('form')} aria-pressed={view==='form'}>{tr('new')}</button><button onClick={()=>{setView('orders');refresh()}} aria-pressed={view==='orders'}>{tr('my')}</button></div>
    {error&&<p role="alert" className="taxa-warning">{shownError}</p>}
    {view==='orders'?<section className="taxa-card"><h2>{tr('my')}</h2>{!token?<button onClick={goLogin}>{tr('signIn')}</button>:<><button onClick={refresh}>{tr('refresh')}</button>{orders.length===0&&<p>{tr('empty')}</p>}{orders.map(o=><article key={o.id}><h3>{tr('trip')} {o.snapshot.arrival} → {o.snapshot.departure}</h3>{o.jobs.map(j=><div className="taxa-job" key={j.id}><strong>{j.name}</strong><p>{stages[j.stage]?tr(stages[j.stage]):tr('error')}</p>{j.hasBoleto&&<button onClick={()=>download(j.id,'boleto')}><FileDown size={16}/>{tr('guide')}</button>}{j.hasVoucher&&<button onClick={()=>download(j.id,'voucher')}><FileDown size={16}/>{tr('voucher')}</button>}</div>)}</article>)}</>}</section>:
    <section className="taxa-card"><p className="taxa-progress">{tr('stage',{step})} · {tr(['trip','travelers','review'][step-1])}</p>
    {step===1&&<><h2>{tr('tripData')}</h2><div className="taxa-grid">{field(tr('arrival'),form.arrival,v=>{put('arrival',v);if(form.departure<v)put('departure',v)},{type:'date',min:today()})}{field(tr('departure'),form.departure,v=>put('departure',v),{type:'date',min:form.arrival})}</div><p>{days>0&&Number.isFinite(days)?tr('days',{count:days}):''}</p>{days>10&&<p className="taxa-warning">{tr('renewal')}</p>}{lists&&<>{select(tr('hotel'),form.shared.hotelId,v=>shared('hotelId',v),[{v:'0',t:tr('otherHotel')},...lists.hotels])}{form.shared.hotelId==='0'&&field(tr('hotelName'),form.shared.hotelOther,v=>shared('hotelOther',v.toUpperCase()),{maxLength:50})}{select(tr('motive'),form.shared.motive,v=>shared('motive',v),lists.motives)}</>}<button disabled={!config||days<1||days>10||!form.shared.hotelId||(form.shared.hotelId==='0'&&form.shared.hotelOther.trim().length<3)} onClick={()=>setStep(2)}>{tr('next')}</button></>}
    {step===2&&lists&&<><h2>{tr('residence')}</h2><p className="taxa-counter">{tr('progress',{done:form.travelers.filter(done).length,total:form.travelers.length,pending:form.travelers.filter(t=>!done(t)).length})}</p>
    {select(tr('country'),form.shared.countryId,v=>{shared('countryId',v);shared('state','');shared('city','')},countryOptions)}
    {form.shared.countryId==='76'?<div className="taxa-grid">{select(tr('state'),form.shared.state,v=>{shared('state',v);shared('city','')},lists.states)}{select(tr('city'),form.shared.city,v=>shared('city',v),lists.cities[form.shared.state]||[])}</div>:<div className="taxa-grid">{field(tr('region'),form.shared.state,v=>shared('state',v))}{field(tr('city'),form.shared.city,v=>shared('city',v))}</div>}
    <div className="taxa-grid">{select(tr('streetType'),form.shared.streetType,v=>shared('streetType',v),['RUA','AV','TRV','EST','ROD','OUT'])}{field(tr('address'),form.shared.street,v=>shared('street',v.toUpperCase()))}{field(tr('number'),form.shared.number,v=>shared('number',v.toUpperCase()),{maxLength:5})}{field(tr('email'),form.shared.email,v=>shared('email',v),{type:'email'})}</div>
    {form.travelers.map((t,i)=><article key={i}><h3>{tr('traveller',{n:i+1})} {done(t)&&<CheckCircle2 size={17}/>}</h3>{field(tr('fullName'),t.name,v=>traveler(i,'name',v.toUpperCase()),{maxLength:50})}<div className="taxa-grid">{field(tr('birth'),t.birth,v=>traveler(i,'birth',dateMask(v)),{inputMode:'numeric',placeholder:tr('birthPlaceholder')})}{select(tr('document'),t.docType,v=>setForm(f=>({...f,travelers:f.travelers.map((x,j)=>j===i?{...x,docType:v,docNumber:''}:x)})),['CPF','PASSAPORTE'])}</div>{field(t.docType==='CPF'?'CPF':tr('passport'),t.docNumber,v=>traveler(i,'docNumber',t.docType==='CPF'?maskCPF(v):v.toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,20)),{inputMode:t.docType==='CPF'?'numeric':'text'})}{select(tr('gender'),t.gender,v=>traveler(i,'gender',v),[{v:'NaoInfo',t:tr('noGender')},'Feminino','Masculino'])}<label className="taxa-check"><input type="checkbox" checked={t.condition==='2'} onChange={e=>traveler(i,'condition',e.target.checked?'2':'1')}/>{tr('disability')}</label>{exempt(t)&&<p>{tr('exemption')} <button type="button" className="taxa-secondary" onClick={()=>traveler(i,'include',true)}>{tr('include')}</button></p>}{form.travelers.length>1&&<button className="taxa-secondary" onClick={()=>put('travelers',form.travelers.filter((_,j)=>j!==i))}>{tr('remove')}</button>}</article>)}
    <button className="taxa-secondary" disabled={form.travelers.length>=12} onClick={()=>put('travelers',[...form.travelers,blank()])}>{tr('add')}</button><button disabled={form.travelers.some(t=>!done(t))||!form.shared.city||form.shared.street.trim().length<2} onClick={()=>setStep(3)}>{tr('reviewRequest')}</button></>}
    {step===3&&<><h2>{tr('reviewTitle')}</h2><p>{form.arrival} → {form.departure} · {tr('travellerCount',{count:form.travelers.length})}</p><p>{tr('guideCount',{due,exempt:form.travelers.length-due})}</p><h2>{brl(due*(config?.prices.base||4150),lang)}</h2><p>{tr('estimate')}</p><label className="taxa-check"><input type="checkbox" checked={form.consent} onChange={e=>put('consent',e.target.checked)}/>{tr('consent')}</label>{token&&<p>{me?.verified?tr('verified',{phone:me.phone}):tr('verifyNeeded')}</p>}<button disabled={busy||!form.consent||(token&&!me?.verified)} onClick={submit}>{busy?tr('sending'):token?tr('submit'):tr('loginContinue')}</button>{token&&!me?.verified&&<button className="taxa-secondary" onClick={goLogin}>{tr('verify')}</button>}</>}
    {step>1&&<button className="taxa-secondary" onClick={()=>setStep(s=>s-1)}>{tr('back')}</button>}<button className="taxa-secondary" onClick={()=>{sessionStorage.removeItem(key);setForm(initial());setDraftAt(Date.now());setStep(1);setError('')}}>{tr('clear')}</button></section>}
    <p className="taxa-footer">{tr('footer')}</p>
  </main>
}
