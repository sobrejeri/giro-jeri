import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import countryCodes from '../i18n/taxaCountryCodes.json'
import { Link, useNavigate } from 'react-router-dom'
import { Compass, Car, Ticket, Check, CheckCircle2, ChevronDown, FileDown, FlaskConical, Info, Loader2, MessageCircle, RefreshCw, ShoppingCart } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { useCart } from '../contexts/CartContext'
import { api } from '../lib/api'
import { logoDaMarca, nomeDaMarca } from '../lib/lojaAberta'
import SeloDaLoja from '../components/SeloDaLoja'
import NotificationBell from '../components/NotificationBell'
import HeaderLanguagePicker from '../components/HeaderLanguagePicker'
import FalhaAoCarregar from '../components/FalhaAoCarregar'
import BuscaTaxa from '../components/BuscaTaxa'
import { BOTAO_CHEIO, BOTAO_CLARO, CARTAO, COLUNAS_PC, moeda } from './checkout/pecas'
import './ToursVisual2026.css'
import { TAXA_DRAFT_KEY as key, TAXA_DRAFT_TTL as DRAFT_TTL } from '../lib/taxaJeriFeature'
const today=()=>new Date(Date.now()-10800000).toISOString().slice(0,10)
const blank=()=>({name:'',birth:'',docType:'CPF',docNumber:'',gender:'NaoInfo',condition:'1',include:false})
const initial=()=>({id:crypto.randomUUID(),arrival:today(),departure:today(),shared:{countryId:'76',state:'CE',city:'',streetType:'RUA',street:'',number:'',hotelId:'0',hotelOther:'',email:'',motive:'Turismo e Lazer'},travelers:[blank()],consent:false})
function savedDraft(){try{const d=JSON.parse(sessionStorage.getItem(key));if(d&&Number.isFinite(d.at)&&Date.now()-d.at<DRAFT_TTL&&d.data?.travelers?.length)return d;sessionStorage.removeItem(key)}catch{}return null}
function restore(){return savedDraft()?.data||initial()}
const maskCPF=x=>{const d=x.replace(/\D/g,'').slice(0,11);return d.slice(0,3)+(d.length>3?'.'+d.slice(3,6):'')+(d.length>6?'.'+d.slice(6,9):'')+(d.length>9?'-'+d.slice(9):'')}
const dateMask=x=>x.replace(/\D/g,'').slice(0,8).replace(/^(\d{2})(\d)/,'$1/$2').replace(/^(\d{2}\/\d{2})(\d)/,'$1/$2')
const iso=x=>x.split('/').reverse().join('-')
const birthOk=x=>/^\d{2}\/\d{2}\/\d{4}$/.test(x)&&Number.isFinite(Date.parse(iso(x)))&&new Date(iso(x)).toISOString().slice(0,10)===iso(x)&&iso(x)<=today()
const done=t=>t.name.trim().length>=3&&birthOk(t.birth)&& (t.docType==='CPF'?t.docNumber.replace(/\D/g,'').length===11:/^[A-Z0-9]{5,20}$/.test(t.docNumber))
// Datas por extenso no idioma da pessoa (26 de dez. de 2026), nunca 2026-12-26.
const dataCurta=(x,lang)=>/^\d{4}-\d{2}-\d{2}$/.test(x||'')?new Date(x+'T12:00:00').toLocaleDateString(lang==='pt'?'pt-BR':lang==='en'?'en-GB':lang,{day:'2-digit',month:'short',year:'numeric'}):'—'
// Ida e volta no mesmo dia vira uma data só.
const periodo=(a,b,lang)=>a===b?dataCurta(a,lang):`${dataCurta(a,lang)} – ${dataCurta(b,lang)}`
const relogioDe=s=>`${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`
const CAMPO='block h-12 w-full min-w-0 appearance-none rounded-xl border border-gray-300 bg-white px-3.5 text-left text-[16px] font-normal text-gray-900 outline-none placeholder:text-gray-500 focus:border-brand focus:ring-2 focus:ring-brand/15'
// flex + justify-end: quando um rótulo quebra em duas linhas, os campos da fileira continuam alinhados.
const ROTULO='flex min-w-0 flex-col justify-end text-[13px] font-semibold text-gray-700'
// Abaixo de 360px uma data não cabe em meia largura: vira uma coluna só.
const GRADE='grid grid-cols-1 gap-x-2.5 gap-y-3.5 min-[360px]:grid-cols-2'
const LARGO='min-[360px]:col-span-2'
const CHIP={generate:'bg-amber-50 text-amber-800',payment:'bg-sky-50 text-sky-800',done:'bg-emerald-50 text-emerald-800'}
const stages={generate:'waiting',payment:'payment',done:'done'}
export default function TaxaTurismo(){
  const {token}=useAuth(),{count:cartCount}=useCart(),nav=useNavigate(),formRef=useRef(null),topoRef=useRef(null)
  const {t,i18n}=useTranslation(),lang=(i18n.language||'pt').slice(0,2)
  const tr=(k,opts)=>t('taxaJeri.'+k,opts)
  const [draftAt,setDraftAt]=useState(()=>savedDraft()?.at||Date.now())
  const [form,setForm]=useState(restore),[step,setStep]=useState(()=>savedDraft()?.data?.consent?3:1),[config,setConfig]=useState(null),[orders,setOrders]=useState([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[me,setMe]=useState(null)
  const [code,setCode]=useState(''),[codeSent,setCodeSent]=useState(false),[waBusy,setWaBusy]=useState(false),[waErro,setWaErro]=useState(''),[espera,setEspera]=useState(0)
  const [enviado,setEnviado]=useState(false)
  const [pedidoDoLink]=useState(()=>new URLSearchParams(location.search).get('pedido'))
  const [view,setView]=useState(pedidoDoLink?'orders':'form')
  const [falhou,setFalhou]=useState(false),[lendo,setLendo]=useState(false),[aberto,setAberto]=useState(0)
  const lerConfig=()=>{setLendo(true);api.taxaConfig().then(c=>{setConfig(c);setFalhou(false)}).catch(()=>setFalhou(true)).finally(()=>setLendo(false))}
  useEffect(lerConfig,[])
  useEffect(()=>{try{sessionStorage.setItem(key,JSON.stringify({at:draftAt,data:form}))}catch{}},[form,draftAt])
  useEffect(()=>{const timer=setTimeout(()=>{sessionStorage.removeItem(key);setForm(initial());setStep(1);setAberto(0);setDraftAt(Date.now());setError('draftExpired')},Math.max(0,draftAt+DRAFT_TTL-Date.now()));return ()=>clearTimeout(timer)},[draftAt])
  const refresh=()=>{if(token){api.taxaMe().then(setMe).catch(e=>setError(e.message));api.taxaPedidos().then(r=>setOrders(r.orders||[])).catch(e=>setError(e.message))}}
  useEffect(refresh,[token])
  useEffect(()=>{if(espera<=0)return;const relogio=setTimeout(()=>setEspera(espera-1),1000);return ()=>clearTimeout(relogio)},[espera])
  const put=(k,v)=>setForm(f=>({...f,[k]:v})), shared=(k,v)=>setForm(f=>({...f,shared:{...f.shared,[k]:v}}))
  const traveler=(i,k,v)=>setForm(f=>({...f,travelers:f.travelers.map((t,j)=>j===i?{...t,[k]:v}:t)}))
  const days=Math.round((Date.parse(form.departure)-Date.parse(form.arrival))/86400000)+1
  const age=t=>{const b=iso(t.birth),d=form.arrival;return +d.slice(0,4)-+b.slice(0,4)-(d.slice(5)<b.slice(5)?1:0)}
  const exempt=t=>birthOk(t.birth)&&(age(t)<=12||age(t)>60||t.condition==='2')&&!t.include
  const due=form.travelers.filter(t=>!exempt(t)).length
  const goLogin=()=>nav('/login',{state:{from:'/taxa-turismo'}})
  // Código do WhatsApp: o erro aparece junto do campo e o reenvio espera o prazo do servidor.
  const pedirCodigo=async()=>{setWaBusy(true);setWaErro('');try{const r=await api.taxaWhatsAppRequest();if(r.verified){refresh();return}setCode('');setCodeSent(true);setEspera(r.retry_after||60)}catch(e){setWaErro(e.status===429?'waHold':e.status===503?'waFail':'error');if(e.status===429){setCodeSent(true);setEspera(e.payload?.retry_after||60)}}finally{setWaBusy(false)}}
  const confirmarCodigo=async()=>{setWaBusy(true);setWaErro('');try{setMe(await api.taxaWhatsAppVerify(code));setCode('');setCodeSent(false)}catch(e){setWaErro(e.status===400?'waWrong':'error')}finally{setWaBusy(false)}}
  async function submit(){setError('');if(!token){goLogin();return}if(!me?.verified){setError('verifyLogin');return}setBusy(true);try{const r=await api.taxaSubmit({...form,travelers:form.travelers.map(t=>({...t,birth:iso(t.birth)}))});if(r.exemptOnly){setError('onlyExempt');return}setForm(initial());sessionStorage.removeItem(key);setDraftAt(Date.now());setStep(1);setAberto(0);setView('orders');setEnviado(true);refresh();requestAnimationFrame(()=>topoRef.current?.scrollIntoView({block:'start'}))}catch(e){setError(e.message)}finally{setBusy(false)}}
  async function download(id,kind){try{const r=await api.taxaDocumento(id,kind);const body=Uint8Array.from(atob(r.file.content),c=>c.charCodeAt(0));const url=URL.createObjectURL(new Blob([body],{type:'application/pdf'}));const a=document.createElement('a');a.href=url;a.download='taxa-'+(kind==='boleto'?'guia':'voucher')+'-DEMONSTRACAO.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000)}catch(e){setError(e.message)}}
  const lists=config?.lists
  const labels={PASSAPORTE:'passport',NaoInfo:'noGender',Feminino:'female',Masculino:'male','Turismo e Lazer':'leisure','Negócios':'business','Pesquisa':'research','Outros':'other',RUA:'street',AV:'avenue',TRV:'lane',EST:'road',ROD:'highway',OUT:'other'}
  const displayOption=o=>{const value=o.v??o;return labels[value]?tr(labels[value]):o.t??o}
  const countryOptions=lists?.countries.map(c=>{try{return {...c,t:countryCodes[c.v]?new Intl.DisplayNames([lang],{type:'region'}).of(countryCodes[c.v]):c.t}}catch{return c}})||[]
  const shownError=['verifyLogin','onlyExempt','draftExpired'].includes(error)?tr(error):lang==='pt'?error:tr('error')
  // Trocar de etapa volta ao começo do formulário: no celular o botão fica lá embaixo.
  const irPara=n=>{setError('');setStep(n);if(n===2)setAberto(form.travelers.findIndex(x=>!done(x)));requestAnimationFrame(()=>formRef.current?.scrollIntoView({block:'start'}))}
  const limpar=()=>{sessionStorage.removeItem(key);setForm(initial());setAberto(0);setDraftAt(Date.now());setStep(1);setError('')}
  const nomeDoViajante=i=>tr('traveller',{n:i+1})
  const faltas=step===1
    ?[!(days>=1)&&tr('departure'),(!form.shared.hotelId||(form.shared.hotelId==='0'&&form.shared.hotelOther.trim().length<3))&&tr(form.shared.hotelId?'hotelName':'hotel')].filter(Boolean)
    :step===2?[!form.shared.city&&tr('city'),form.shared.street.trim().length<2&&tr('address'),...form.travelers.map((x,i)=>!done(x)&&nomeDoViajante(i))].filter(Boolean)
    :token&&me?[!form.consent&&tr('needConsent'),!me.verified&&tr('needWhats')].filter(Boolean):[]

  const field=(label,value,onChange,props={},classe='')=><label className={`${ROTULO} ${classe}`}>{label}<input aria-label={label} value={value} onChange={e=>onChange(e.target.value)} className={`${CAMPO} mt-1.5`} {...props}/></label>
  const select=(label,value,onChange,opts,classe='')=><label className={`${ROTULO} ${classe}`}>{label}<span className="relative mt-1.5 block"><select aria-label={label} value={value} onChange={e=>onChange(e.target.value)} className={`${CAMPO} truncate pr-9`}><option value="">{tr('select')}</option>{opts.map(o=><option key={o.v??o} value={o.v??o}>{displayOption(o)}</option>)}</select><ChevronDown size={18} aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-500"/></span></label>
  const linha=(rotulo,valor)=><div className="flex items-baseline justify-between gap-3"><dt className="min-w-0 text-[14px] text-gray-600">{rotulo}</dt><dd className="shrink-0 text-[14px] font-bold text-gray-900">{valor}</dd></div>
  const resumo=classe=><section className={`${CARTAO} p-4 ${classe}`}>
    <h2 className="text-[16px] font-bold text-gray-900">{tr('summary')}</h2>
    <dl className="mt-3 space-y-2">{linha(tr('arrival'),dataCurta(form.arrival,lang))}{linha(tr('departure'),dataCurta(form.departure,lang))}{linha(tr('travelers'),form.travelers.length)}{linha(tr('slips'),due)}{form.travelers.length>due&&linha(tr('exempts'),form.travelers.length-due)}</dl>
    <div className="mt-3 flex items-baseline justify-between gap-3 border-t border-gray-100 pt-3"><span className="text-[15px] font-bold text-gray-900">{tr('total')}</span><strong className="whitespace-nowrap text-[20px] text-gray-900">{moeda((due*(config?.prices.base||4150))/100)}</strong></div>
    <p className="mt-1.5 text-[12px] leading-snug text-gray-600">{tr('estimate')}</p>
  </section>

  // A mesma régua no formulário e nos pedidos; `n` é a etapa atual, acima do total quer dizer tudo pronto.
  const regua=(nomes,n)=><ol className={nomes.length===4?'flex gap-2':'grid grid-cols-3 gap-2'}>{nomes.map((nome,i)=>{const feito=i+1<n,atual=i+1===n;return <li key={nome} aria-current={atual?'step':undefined} className="min-w-0 flex-auto">
    <span className={`block h-1 rounded-full ${feito||atual?'bg-brand':'bg-gray-200'}`}/>
    <span className={`mt-1.5 flex items-center gap-1 text-[12px] leading-tight ${atual?'font-bold text-gray-900':feito?'font-medium text-gray-700':'text-gray-500'}`}>{feito&&nomes.length<4&&<Check size={13} strokeWidth={3} aria-hidden="true" className="shrink-0 text-brand"/>}<span className="min-w-0 truncate">{tr(nome)}</span></span></li>})}</ol>

  const viajante=(x,i)=>{const pronto=done(x),expandido=aberto===i;return <article key={i} className="overflow-hidden rounded-2xl border border-gray-200">
    <h3><button type="button" aria-expanded={expandido} onClick={()=>setAberto(expandido?-1:i)} className="flex min-h-[52px] w-full items-center gap-3 px-3.5 py-2.5 text-left">
      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[13px] font-bold ${pronto?'bg-emerald-50 text-emerald-700':'bg-orange-50 text-orange-700'}`}>{pronto?<Check size={16} strokeWidth={3}/>:i+1}</span>
      <span className="min-w-0 flex-1"><span className="block break-words text-[15px] font-bold leading-snug text-gray-900">{x.name.trim()||nomeDoViajante(i)}</span>{!expandido&&<span className={`block text-[12px] ${pronto?'text-gray-600':'font-semibold text-amber-800'}`}>{pronto?(exempt(x)?tr('exemptTag'):nomeDoViajante(i)):tr('incomplete')}</span>}</span>
      <ChevronDown size={18} aria-hidden="true" className={`shrink-0 text-gray-500 transition-transform ${expandido?'rotate-180':''}`}/>
    </button></h3>
    {expandido&&<div className={`${GRADE} border-t border-gray-100 p-3.5`}>
      {field(tr('fullName'),x.name,v=>traveler(i,'name',v.toUpperCase()),{maxLength:50,autoComplete:'off'},LARGO)}
      {field(tr('birth'),x.birth,v=>traveler(i,'birth',dateMask(v)),{inputMode:'numeric',placeholder:tr('birthPlaceholder')})}
      {select(tr('document'),x.docType,v=>setForm(f=>({...f,travelers:f.travelers.map((y,j)=>j===i?{...y,docType:v,docNumber:''}:y)})),['CPF','PASSAPORTE'])}
      {field(x.docType==='CPF'?'CPF':tr('passport'),x.docNumber,v=>traveler(i,'docNumber',x.docType==='CPF'?maskCPF(v):v.toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,20)),{inputMode:x.docType==='CPF'?'numeric':'text',autoComplete:'off'},LARGO+' lg:col-span-1')}
      {select(tr('gender'),x.gender,v=>traveler(i,'gender',v),[{v:'NaoInfo',t:tr('noGender')},'Feminino','Masculino'],LARGO+' lg:col-span-1')}
      <label className={`${LARGO} flex min-h-[44px] items-center gap-2.5 text-[13px] leading-snug text-gray-700`}><input type="checkbox" checked={x.condition==='2'} onChange={e=>traveler(i,'condition',e.target.checked?'2':'1')} className="h-5 w-5 shrink-0 accent-[#ff6200]"/>{tr('disability')}</label>
      {exempt(x)&&<div className={`${LARGO} rounded-xl bg-emerald-50 p-3 text-[13px] leading-snug text-emerald-900`}><p>{tr('exemption')}</p><button type="button" className="mt-1 min-h-[36px] font-bold underline" onClick={()=>traveler(i,'include',true)}>{tr('include')}</button></div>}
      {form.travelers.length>1&&<button type="button" className={`${LARGO} min-h-[44px] text-[14px] font-semibold text-red-700`} onClick={()=>{put('travelers',form.travelers.filter((_,j)=>j!==i));setAberto(-1)}}>{tr('remove')}</button>}
    </div>}
  </article>}

  const avisoDeErro=<p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-[14px] leading-snug text-red-800">{shownError}</p>
  const whatsapp=me?.verified?<p className="mt-4 flex items-center gap-2 rounded-xl bg-emerald-50 px-3.5 py-3 text-[14px] font-semibold text-emerald-800"><CheckCircle2 size={18} aria-hidden="true" className="shrink-0"/>{tr('verified',{phone:me.phone})}</p>
    :<section className="mt-4 rounded-2xl border border-gray-200 p-4" aria-labelledby="taxa-whats">
      <h3 id="taxa-whats" className="flex items-center gap-2 text-[15px] font-bold text-gray-900"><MessageCircle size={18} aria-hidden="true" className="shrink-0 text-emerald-600"/>{tr('waTitle')}</h3>
      {!me?.phone?<><p className="mt-1 text-[13px] leading-snug text-gray-600">{tr('waNoPhone')}</p><a href="/admin/perfil" className={`${BOTAO_CLARO} mt-3`}>{tr('waOpenProfile')}</a></>
      :!codeSent?<><p className="mt-1 text-[13px] leading-snug text-gray-600">{tr('waHint',{phone:me.phone})}</p>{waErro&&<p role="alert" className="mt-2 text-[13px] font-semibold text-red-700">{tr(waErro)}</p>}<button type="button" className={`${BOTAO_CLARO} mt-3`} disabled={waBusy||espera>0} onClick={pedirCodigo}>{waBusy?tr('sending'):espera>0?tr('waWait',{tempo:relogioDe(espera)}):tr('waSend')}</button></>
      :<form onSubmit={e=>{e.preventDefault();if(code.length===6&&!waBusy)confirmarCodigo()}}><p role="status" className="mt-1 text-[13px] leading-snug text-gray-600">{tr('waSent',{phone:me.phone})}</p>
        <input aria-label={tr('waCode')} aria-invalid={waErro==='waWrong'||undefined} autoFocus placeholder="000000" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e=>{setCode(e.target.value.replace(/\D/g,'').slice(0,6));setWaErro('')}} className={`mt-3 block h-14 w-full rounded-xl border bg-white pl-[.35em] text-center text-[24px] font-bold tracking-[.35em] text-gray-900 outline-none placeholder:text-gray-300 focus:ring-2 focus:ring-brand/15 ${waErro?'border-red-400 focus:border-red-500':'border-gray-300 focus:border-brand'}`}/>
        {waErro&&<p role="alert" className="mt-2 text-[13px] font-semibold text-red-700">{tr(waErro)}</p>}
        <button type="submit" className={`${BOTAO_CHEIO} mt-3`} disabled={waBusy||code.length!==6}>{tr('waVerify')}</button>
        <button type="button" className="mt-1 min-h-[44px] w-full text-[13px] font-semibold text-gray-600 underline disabled:no-underline" disabled={waBusy||espera>0} onClick={pedirCodigo}>{espera>0?tr('waWait',{tempo:relogioDe(espera)}):tr('waResend')}</button>
      </form>}
    </section>

  const formulario=<div className={COLUNAS_PC+' !px-0 !pt-0'}>
    <section ref={formRef} className={`${CARTAO} scroll-mt-4 p-4 lg:scroll-mt-20 lg:p-5`}>
      {regua(['trip','travelers','review'],step)}
      {falhou?<FalhaAoCarregar aoTentar={lerConfig} lendo={lendo} titulo={tr('loadError')} dica={tr('loadHint')} className="mt-4 !p-0 !shadow-none"/>:!lists?<p role="status" className="flex items-center justify-center gap-2 py-12 text-[14px] text-gray-600"><Loader2 size={18} className="animate-spin text-brand"/>{tr('loading')}</p>:<>
      {step===1&&<><h2 className="mt-5 text-[18px] font-bold text-gray-900">{tr('tripData')}</h2>
        <div className={`mt-3 ${GRADE}`}>
          {field(tr('arrival'),form.arrival,v=>{put('arrival',v);if(form.departure<v)put('departure',v)},{type:'date',min:today()})}{field(tr('departure'),form.departure,v=>put('departure',v),{type:'date',min:form.arrival})}
          {days>0&&Number.isFinite(days)&&<p className={`${LARGO} -mt-1.5 text-[13px] text-gray-600`}>{tr('days',{count:days})}</p>}
          {days>10&&<p role="alert" className={`${LARGO} rounded-xl bg-amber-50 p-3 text-[13px] leading-snug text-amber-900`}>{tr('renewal')}</p>}
          {select(tr('hotel'),form.shared.hotelId,v=>shared('hotelId',v),[{v:'0',t:tr('otherHotel')},...lists.hotels],LARGO)}
          {form.shared.hotelId==='0'&&field(tr('hotelName'),form.shared.hotelOther,v=>shared('hotelOther',v.toUpperCase()),{maxLength:50},LARGO)}
          {select(tr('motive'),form.shared.motive,v=>shared('motive',v),lists.motives,LARGO)}
        </div></>}
      {step===2&&<><h2 className="mt-5 text-[18px] font-bold text-gray-900">{tr('home')}</h2>
        <div className={`mt-3 ${GRADE}`}>
          {select(tr('country'),form.shared.countryId,v=>{shared('countryId',v);shared('state','');shared('city','')},countryOptions,LARGO)}
          {form.shared.countryId==='76'?<>{select(tr('state'),form.shared.state,v=>{shared('state',v);shared('city','')},lists.states)}{select(tr('city'),form.shared.city,v=>shared('city',v),lists.cities[form.shared.state]||[])}</>:<>{field(tr('region'),form.shared.state,v=>shared('state',v))}{field(tr('city'),form.shared.city,v=>shared('city',v))}</>}
          {select(tr('streetType'),form.shared.streetType,v=>shared('streetType',v),['RUA','AV','TRV','EST','ROD','OUT'])}{field(tr('number'),form.shared.number,v=>shared('number',v.toUpperCase()),{maxLength:5})}
          {field(tr('address'),form.shared.street,v=>shared('street',v.toUpperCase()),{maxLength:40},LARGO)}
          {field(tr('email'),form.shared.email,v=>shared('email',v),{type:'email'},LARGO)}
        </div>
        <div className="mt-6 flex flex-wrap items-baseline justify-between gap-x-3"><h2 className="text-[18px] font-bold text-gray-900">{tr('travelers')}</h2><p className="taxa-counter text-[13px] font-semibold text-gray-600">{tr('progress',{done:form.travelers.filter(done).length,total:form.travelers.length})}</p></div>
        <div className="mt-3 space-y-2.5">{form.travelers.map(viajante)}</div>
        {form.travelers.length<12&&<button type="button" className={`${BOTAO_CLARO} mt-2.5`} onClick={()=>{setAberto(form.travelers.length);put('travelers',[...form.travelers,blank()])}}>{tr('add')}</button>}</>}
      {step===3&&<><h2 className="mt-5 text-[18px] font-bold text-gray-900">{tr('reviewTitle')}</h2>
        <ul className="mt-2 divide-y divide-gray-100">{form.travelers.map((x,i)=><li key={i} className="flex items-center justify-between gap-3 py-2.5"><span className="min-w-0"><span className="block break-words text-[15px] font-semibold leading-snug text-gray-900">{x.name}</span><span className="block text-[12px] text-gray-600">{x.docType==='CPF'?'CPF':tr('passport')} {x.docNumber}</span></span><span className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-semibold ${exempt(x)?'bg-emerald-50 text-emerald-800':'bg-gray-100 text-gray-700'}`}>{exempt(x)?tr('exemptTag'):moeda((config.prices.base)/100)}</span></li>)}</ul>
        {resumo('mt-3 bg-gray-50 !shadow-none lg:hidden')}
        <label className="mt-4 flex items-start gap-3 text-[14px] leading-snug text-gray-700"><input type="checkbox" checked={form.consent} onChange={e=>put('consent',e.target.checked)} className="mt-px h-5 w-5 shrink-0 accent-[#ff6200]"/>{tr('consent')}</label>
        {token&&me&&whatsapp}</>}
      {error&&error!=='draftExpired'&&<div className="mt-5">{avisoDeErro}</div>}
      {faltas.length>0&&<p className="mt-5 text-[13px] leading-snug text-gray-600">{tr(step===3?'pending':'missing',{list:faltas.join(', ')})}</p>}
      <div className={`flex gap-2.5 ${faltas.length?'mt-2':'mt-5'}`}>
        {step>1&&<button type="button" className={`${BOTAO_CLARO} !w-auto shrink-0 !px-5`} onClick={()=>irPara(step-1)}>{tr('back')}</button>}
        {step===1&&<button type="button" className={BOTAO_CHEIO} disabled={faltas.length>0||days>10} onClick={()=>irPara(2)}>{tr('next')}</button>}
        {step===2&&<button type="button" className={BOTAO_CHEIO} disabled={faltas.length>0} onClick={()=>irPara(3)}>{tr('reviewRequest')}</button>}
        {step===3&&<button type="button" className={BOTAO_CHEIO} disabled={busy||!form.consent||(token&&!me?.verified)} onClick={submit}>{busy?tr('sending'):token?tr('submit'):tr('loginContinue')}</button>}
      </div>
      <button type="button" className="mt-2 min-h-[44px] w-full text-[13px] font-semibold text-gray-600 underline" onClick={limpar}>{tr('clear')}</button>
      </>}
    </section>
    <aside className="hidden lg:sticky lg:top-20 lg:block">{resumo('')}</aside>
  </div>

  const entrar=<section className={`${CARTAO} p-5 text-center`}><Ticket size={30} aria-hidden="true" className="mx-auto text-brand"/><p className="mt-2 text-[15px] text-gray-700">{tr('signInHint')}</p><button type="button" className={`${BOTAO_CHEIO} mx-auto mt-4 lg:max-w-[320px]`} onClick={goLogin}>{tr('signIn')}</button></section>
  // Só aparece quando existe pedido de demonstração; a busca acima dela é real.
  const demonstracao=(orders.length>0||enviado)&&<section aria-labelledby="taxa-demo">
    <div className="flex items-center justify-between gap-3"><h2 id="taxa-demo" className="flex min-w-0 items-center gap-1.5 text-[16px] font-bold text-gray-900"><FlaskConical size={16} aria-hidden="true" className="shrink-0 text-amber-700"/>{tr('demoTitulo')}</h2><button type="button" onClick={()=>{setEnviado(false);refresh()}} className="flex min-h-[44px] shrink-0 items-center gap-1.5 text-[14px] font-bold text-orange-700"><RefreshCw size={16} aria-hidden="true"/>{tr('refresh')}</button></div>
    <p className="text-[13px] leading-snug text-gray-600">{tr('testDocs')}</p>
    {enviado&&<p role="status" className="mt-2 flex items-start gap-2 rounded-xl bg-emerald-50 px-3.5 py-3 text-[14px] leading-snug text-emerald-900"><CheckCircle2 size={18} aria-hidden="true" className="mt-px shrink-0 text-emerald-700"/><span><b>{tr('sentTitle')}</b> {tr('sentHint')}</span></p>}
    {orders.length>0&&<div className="mt-3 grid gap-3 lg:grid-cols-2 lg:items-start">{orders.map(o=>{const etapa=o.jobs[0]?.stage,juntos=o.jobs.every(j=>j.stage===etapa),chip=e=><span className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-semibold ${CHIP[e]||'bg-red-50 text-red-800'}`}>{stages[e]?tr(stages[e]):tr('error')}</span>;return <article key={o.id} className={`${CARTAO} ${o.id===pedidoDoLink?'!border-brand':''}`}>
      <div className="px-4 pt-3.5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5"><h3 className="text-[16px] font-bold text-gray-900">{periodo(o.snapshot.arrival,o.snapshot.departure,lang)}</h3>{juntos&&chip(etapa)}</div>
        <p className="mt-0.5 text-[13px] text-gray-600">{tr('orderCode',{code:o.id.slice(0,8).toUpperCase()})} · {tr('slipCount',{count:o.jobs.length})}</p>
        {juntos&&stages[etapa]&&<div className="mt-3.5">{regua(['stRequest','stSlip','stPayment','stVoucher'],{generate:2,payment:3,done:5}[etapa])}</div>}
      </div>
      <ul className="mt-3.5 divide-y divide-gray-100 border-t border-gray-100">{o.jobs.map(j=><li key={j.id} className="px-4 py-3">
        <div className="flex items-center justify-between gap-3"><p className="min-w-0 break-words text-[15px] font-semibold text-gray-900">{j.name}</p>{juntos?<span className="shrink-0 text-[14px] font-semibold text-gray-700">{moeda((o.snapshot.order?.prices?.base||4150)/100)}</span>:chip(j.stage)}</div>
        {(j.hasBoleto||j.hasVoucher)&&<div className={`mt-2.5 grid gap-2 ${j.hasBoleto&&j.hasVoucher?'grid-cols-2':''}`}>{[['boleto','guide','stSlip',j.hasBoleto],['voucher','voucher','stVoucher',j.hasVoucher]].map(([tipo,nome,curto,tem])=>tem&&<button key={tipo} type="button" aria-label={`${tr(nome)} · ${j.name}`} onClick={()=>download(j.id,tipo)} className={`${tipo==='voucher'?BOTAO_CHEIO:BOTAO_CLARO} !min-h-[46px] !px-3 !py-2`}><FileDown size={17} aria-hidden="true"/>{tr(curto)}</button>)}</div>}
      </li>)}</ul></article>})}</div>}
  </section>
  // Quem acabou de pedir (ou veio pelo aviso) vê primeiro o próprio pedido.
  const demoPrimeiro=enviado||!!pedidoDoLink
  const pedidos=!token?entrar:<div className="space-y-5">{demoPrimeiro&&demonstracao}<BuscaTaxa/>{!demoPrimeiro&&demonstracao}</div>

  const abas=[['/passeios',Compass,t('estacionamentoPg.desktop.breadcrumbTours')],['/transfers',Car,t('estacionamentoPg.list.tabTransfers')],['/taxa-turismo',Ticket,tr('title')]]
  return <main className="taxa-shell turiva-tours-visual2026 lg:mx-auto lg:max-w-[1080px] lg:px-6 lg:pb-12 lg:pt-6">
    <div className="t2026-header px-4 pt-5 pb-3 lg:hidden">
      <div className="relative flex min-h-[44px] items-center justify-start">
        <div className="flex min-w-0 items-center gap-2.5">
          <img src={logoDaMarca()} alt="" className="h-10 w-10 shrink-0 rounded-2xl"/>
          <div className="min-w-0 leading-none"><p className="font-giro text-[19px] font-bold leading-none tracking-[0.02em] text-gray-900">{nomeDaMarca('TURIVA')}<SeloDaLoja/></p><p className="mt-1 text-[11.5px] leading-none text-gray-500">Passeios &amp; Transfers</p></div>
        </div>
        <div className="absolute right-0 flex items-center gap-2"><NotificationBell/>
          <button type="button" onClick={()=>nav('/carrinho')} aria-label={t('toursPg.cartAria')} className="relative flex h-9 w-9 items-center justify-center rounded-full bg-gray-100 text-gray-600 transition-transform active:scale-95"><ShoppingCart size={16}/>{cartCount>0&&<span className="absolute -right-1 -top-1 flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold text-white">{cartCount}</span>}</button></div>
      </div>
      <HeaderLanguagePicker/>
    </div>
    <div className="t2026-location relative z-10 mx-4 -mt-5 flex items-center gap-3 rounded-[18px] bg-white px-4 py-2.5 shadow-md lg:mx-0 lg:mt-0 lg:bg-transparent lg:p-0 lg:shadow-none">
      <Ticket size={22} aria-hidden="true" className="shrink-0 text-brand lg:h-7 lg:w-7"/>
      <div className="min-w-0"><h1 className="text-[17px] font-bold leading-tight text-gray-900 lg:text-[26px]">{tr('title')}</h1><p className="mt-0.5 text-[12.5px] leading-snug text-gray-600 lg:text-[15px]">{tr('subtitle')}</p></div>
    </div>
    <div ref={topoRef} className="t2026-content scroll-mt-4 px-4 pt-4 pb-10 lg:scroll-mt-20 lg:space-y-5 lg:px-0 lg:pb-0">
      <nav className="t2026-tabs flex rounded-2xl bg-gray-100 p-1 lg:hidden" data-taxa="sim">{abas.map(([to,Icone,nome])=><Link key={to} to={to} aria-current={to==='/taxa-turismo'?'page':undefined} className="flex items-center justify-center text-gray-500"><Icone size={16} className="shrink-0"/>{nome}</Link>)}</nav>
      {view==='form'&&<div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-[13px] leading-snug text-amber-950">
        <p className="flex items-center gap-1.5 text-[14px] font-bold"><FlaskConical size={16} aria-hidden="true" className="shrink-0"/>{tr('testTitle')}</p>
        {/* O aviso inteiro na entrada; nas outras etapas basta a linha curta. */}
        {step>1?<p className="mt-0.5">{tr('testShort')}</p>:<><p className="mt-1">{tr('warning')}</p><p className="mt-1">{tr('retention')} <Link to="/privacidade" className="font-bold underline">{tr('privacyLink')}</Link></p></>}
      </div>}
      <div className="grid grid-cols-2 gap-2 lg:max-w-[420px]">{[['form','new'],['orders','my']].map(([v,nome])=><button key={v} type="button" aria-pressed={view===v} onClick={()=>{setView(v);setError('');setEnviado(false);if(v==='orders')refresh()}} className={`min-h-[46px] rounded-xl border px-2 text-[14px] font-bold leading-tight transition-colors ${view===v?'border-brand bg-orange-50 text-orange-800':'border-gray-200 bg-white text-gray-700'}`}>{tr(nome)}</button>)}</div>
      {error&&(view==='orders'||error==='draftExpired')&&avisoDeErro}
      {view==='orders'?pedidos:formulario}
      <p className="flex items-start gap-2 px-1 text-[12px] leading-snug text-gray-600"><Info size={15} aria-hidden="true" className="mt-px shrink-0"/><span>{tr('footer')}</span></p>
    </div>
  </main>
}
