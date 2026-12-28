import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

const cidades=JSON.parse(gunzipSync(readFileSync(new URL('../data/municipios/municipios.json.gz',import.meta.url))).toString('utf8'))
export const normalizarLocal=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()
export const slugLocal=s=>normalizarLocal(s).replace(/ /g,'-')
export function fusoCompativel(tz,agora=new Date()){
  try {
    const fmt=t=>new Intl.DateTimeFormat('en-CA',{timeZone:t,dateStyle:'short',timeStyle:'short'})
    const a=fmt(tz),b=fmt('America/Fortaleza')
    return [0,180,365].every(d=>a.format(new Date(+agora+d*86400000))===b.format(new Date(+agora+d*86400000)))
  }catch{return false}
}
const fusoLeste={CE:'America/Fortaleza',PI:'America/Fortaleza',MA:'America/Fortaleza',RN:'America/Fortaleza',PB:'America/Fortaleza',BA:'America/Bahia',PE:'America/Recife',AL:'America/Maceio',SE:'America/Maceio',TO:'America/Araguaina',AP:'America/Belem'}
const index=cidades.map(([code,name,uf,state,lat,lon,timezone])=>({code,name,uf,state,lat,lon,timezone:timezone==='America/Sao_Paulo'?(fusoLeste[uf]||timezone):timezone,display_name:name+' – '+uf,source:'municipios',place_id:'ibge:'+code,city:name,busca:normalizarLocal(name+' '+uf+' '+state),nome:normalizarLocal(name)}))
const porCodigo=new Map(index.map(c=>[c.code,c]))
export const municipioPorCodigo=code=>porCodigo.get(String(code))||null
function publico({busca,nome,...rest}){return {...rest,ativavel:fusoCompativel(rest.timezone)}}
export function buscarMunicipios(query,limit=12){
  const q=normalizarLocal(query);if(q.length<2)return []
  const palavras=q.split(' ')
  const pontos=c=>c.nome===q?0:c.nome.startsWith(q)?1:c.busca.startsWith(q)?2:c.nome.includes(q)?3:4
  return index.filter(c=>palavras.every(w=>c.busca.includes(w))).sort((a,b)=>pontos(a)-pontos(b)||a.name.localeCompare(b.name,'pt-BR')).slice(0,limit).map(publico)
}
export async function buscarLocalOnline(query,{key=process.env.GEOAPIFY_API_KEY,fetcher=fetch}={}){
 if(!key)return {unavailable:true,results:[]}
 const url=new URL('https://api.geoapify.com/v1/geocode/search')
 url.search=new URLSearchParams({text:query,format:'json',limit:'6',lang:'pt',filter:'countrycode:br',apiKey:key})
 try {
  const r=await fetcher(url,{signal:AbortSignal.timeout(7000)})
  if(!r.ok)return {unavailable:true,results:[]}
  const body=await r.json()
  return {unavailable:false,results:(Array.isArray(body.results)?body.results:[]).filter(x=>x.country_code==='br'&&
   Number.isFinite(x.lat)&&Number.isFinite(x.lon)&&Math.abs(x.lat)<=90&&Math.abs(x.lon)<=180&&typeof x.formatted==='string')
   .slice(0,6).map(x=>({place_id:'geo:'+String(x.place_id),name:x.name||x.address_line1||x.city||x.formatted,display_name:x.formatted,lat:x.lat,lon:x.lon,city:x.city||null,state:x.state||null,timezone:x.timezone?.name||null,source:'geoapify'}))}
 }catch{return {unavailable:true,results:[]}}
}
