// GA4: basic consent mode, public visitor routes only. No advertising IDs,
 // user identifiers, query strings, private booking/checkout paths or credentials.
const KEY='turiva_analytics_consent_v1'
export const ANALYTICS_CHOICE_EVENT='turiva:analytics-choice'
const hosts=new Set(['turivabrasil.com','www.turivabrasil.com'])
const publicPages=new Set(['/','/eventos','/jericoacoara','/prea','/passeios','/transfers','/passeio-personalizado','/estacionamento','/aluguel','/turiva'])
let configured=null
let lastPage=null
let active=false
export function validAnalyticsId(value){
  const id=typeof value==='string'?value.trim():''
  return /^G-[A-Z0-9]{6,20}$/.test(id)?id:null
}
export function readAnalyticsChoice(win=window){
  try {const value=win.localStorage.getItem(KEY);return ['granted','denied'].includes(value)?value:null} catch{return null}
}
export function writeAnalyticsChoice(value,win=window){
  if(!['granted','denied'].includes(value))return
  try{win.localStorage.setItem(KEY,value)}catch{/* Choice remains valid for this tab. */}
  if(value==='denied')disableAnalytics(win)
  win.dispatchEvent(new CustomEvent(ANALYTICS_CHOICE_EVENT,{detail:value}))
}
export function publicAnalyticsPath(pathname,search=''){
  const path=typeof pathname==='string'?pathname.replace(/\/+$/,'')||'/':''
  if(path==='/eventos')return new URLSearchParams(search).get('aba')==='guia'?'/eventos/?aba=guia':'/eventos/'
  if(publicPages.has(path))return path==='/'?'/':path+'/'
  if(/^\/destinos\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path)&&path.length<=110)return path+'/'
  if(/^\/passeios\/[0-9a-f-]{36}$/i.test(path))return '/passeios/detalhe/'
  return null
}
function referrerOrigin(doc,win){
  try{const u=new URL(doc.referrer);return ['https:','http:'].includes(u.protocol)&&u.origin!==win.location.origin?u.origin+'/':''}catch{return ''}
}
function disableAnalytics(win){
  active=false;lastPage=null
  if(configured){
    win['ga-disable-'+configured]=true
    win.gtag?.('consent','update',{analytics_storage:'denied',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'})
  }
}
// This is the only code that loads the GA4 tag. Existing advertising integrations
// remain independent; saving an Analytics ID must not load them.
export function syncAnalytics({id,choice,pathname,search},win=window,doc=document){
  id=validAnalyticsId(id)
  const path=publicAnalyticsPath(pathname,search)
  if(!id||choice!=='granted'||!path||!hosts.has(win.location.hostname)){
    disableAnalytics(win);return false
  }
  // Never route analytics to a second ID during a loaded session.
  if(configured&&configured!==id){disableAnalytics(win);return false}
  const location=win.location.origin+path
  const referrer=referrerOrigin(doc,win)
  const context={page_location:location,page_referrer:referrer,page_title:'Turiva Brasil — '+path.split('?')[0]}
  if(!configured){
    win.dataLayer=win.dataLayer||[]
    win.gtag=win.gtag||function(){win.dataLayer.push(arguments)}
    win.gtag('consent','default',{analytics_storage:'denied',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'})
    win.gtag('js',new Date())
    configured=id
    win['ga-disable-'+id]=false
    win.gtag('consent','update',{analytics_storage:'granted',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'})
    win.gtag('config',id,{send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false,...context})
    if(!doc.querySelector('script[src^="https://www.googletagmanager.com/gtag/js"]')){
      const script=doc.createElement('script')
      script.async=true;script.src='https://www.googletagmanager.com/gtag/js?id='+encodeURIComponent(id)
      script.referrerPolicy='no-referrer'
      doc.head.appendChild(script)
    }
  }else if(!active){
    win['ga-disable-'+id]=false
    win.gtag('consent','update',{analytics_storage:'granted',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'})
  }
  active=true
  win.gtag('set',context)
  if(lastPage!==location){
    win.gtag('event','page_view',{...context,send_to:id})
    lastPage=location
  }
  return true
}
