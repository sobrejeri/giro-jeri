import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

const cidades=JSON.parse(gunzipSync(readFileSync(new URL('../data/municipios/municipios.json.gz',import.meta.url))).toString('utf8'))
export const normalizarLocal=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()
export const slugLocal=s=>normalizarLocal(s).replace(/ /g,'-')
const fusosDoDia=new Map();let diaDosFusos='';
export function fusoCompativel(tz,agora){
  if(agora===undefined){const hoje=new Date();const dia=hoje.toISOString().slice(0,10);if(dia!==diaDosFusos){fusosDoDia.clear();diaDosFusos=dia}
    if(!fusosDoDia.has(tz))fusosDoDia.set(tz,fusoCompativel(tz,hoje));return fusosDoDia.get(tz)}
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

// Pontos de referência informados e conferidos pelo responsável do Turiva.
// Não são municípios IBGE, nem substituem a coordenada do centro municipal.
// Fonte do município: Prefeitura de Acaraú (microrregião Barrinha de Baixo);
// o ponto exato foi selecionado pelo administrador no mapa em 29/12/2026.
const localidadesConhecidas = [
  { place_id:'localidade:barrinha-de-baixo-ce', name:'Barrinha de Baixo', display_name:'Barrinha de Baixo – Acaraú, Ceará',
    city:'Acaraú',state:'Ceará',uf:'CE',lat:-2.809706,lon:-40.357400,timezone:'America/Fortaleza',source:'localidade' },
];
export function buscarLocalidadesConhecidas(query) {
  const q=normalizarLocal(query);
  if(q.length<2)return [];
  const palavras=q.split(' ').filter(Boolean);
  return localidadesConhecidas.filter(p=>palavras.every(w=>normalizarLocal(p.display_name+' '+p.uf).includes(w)))
    .map(p=>({...p,ativavel:fusoCompativel(p.timezone)}));
}
function valido(lat,lon){
  return Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180;
}
function googleComponent(components,type){
  return (components||[]).find(c=>c.types?.includes(type));
}
function palavrasBusca(query){
  return normalizarLocal(query).split(' ').filter(w=>w.length>1&&!['de','da','do','das','dos','em','brasil'].includes(w));
}
function correspondeAoPedido(query,label){
  const palavras=palavrasBusca(query), bolsa=normalizarLocal(label).split(' ');
  return palavras.every(p=>bolsa.includes(p));
}
function dadosGoogle(query,{id,lat,lon,name,formatted,components,modern=false,partial=false}){
  if(!id||!name||!formatted||!valido(lat,lon)||partial)return null;
  const comp=t=>googleComponent(components,t);
  const curto=c=>modern?c?.shortText:c?.short_name, longo=c=>modern?c?.longText:c?.long_name;
  if(String(curto(comp('country'))||'').toUpperCase()!=='BR')return null;
  // Não aceite o centro de Acaraú como substituto para Barrinha de Baixo.
  if(!correspondeAoPedido(query,name+' '+formatted))return null;
  const city=longo(comp('administrative_area_level_2'))||longo(comp('locality'))||null;
  const state=longo(comp('administrative_area_level_1'))||null;
  const uf=curto(comp('administrative_area_level_1'))||null;
  return {place_id:'google:'+id,name,display_name:formatted,lat,lon,city,state,uf,
    timezone:uf?fusoLeste[uf]||null:null,source:'google'};
}
// Busca externa de localidades do ADMIN. Reutiliza as credenciais já
// existentes. Não muda a busca de municípios nem a criação das agências.
export async function buscarLocalAdminOnline(query,{googleKey=process.env.GOOGLE_MAPS_API_KEY,geoKey=process.env.GEOAPIFY_API_KEY,fetcher=fetch}={}){
  const conhecido=buscarLocalidadesConhecidas(query);
  if(conhecido.length)return {unavailable:false,results:conhecido};
  let respondeu=false;
  if(googleKey){
    try{
      const url=new URL('https://maps.googleapis.com/maps/api/geocode/json');
      url.search=new URLSearchParams({address:query,components:'country:BR',language:'pt-BR',region:'br',key:googleKey});
      const r=await fetcher(url,{signal:AbortSignal.timeout(5000)});
      if(r.ok){
        const body=await r.json();
        respondeu=['OK','ZERO_RESULTS'].includes(body.status);
        const hits=(body.results||[]).map(x=>dadosGoogle(query,{
          id:x.place_id,lat:x.geometry?.location?.lat,lon:x.geometry?.location?.lng,
          name:x.address_components?.[0]?.long_name||x.formatted_address?.split(',')[0],
          formatted:x.formatted_address,components:x.address_components,partial:x.partial_match===true
        })).filter(Boolean).slice(0,6);
        if(hits.length)return {unavailable:false,results:hits};
      }
    }catch{}
    // Locais que não são endereços formais também existem no Places.
    try{
      const r=await fetcher('https://places.googleapis.com/v1/places:searchText',{
        method:'POST',signal:AbortSignal.timeout(5000),headers:{'Content-Type':'application/json','X-Goog-Api-Key':googleKey,
          'X-Goog-FieldMask':'places.id,places.displayName,places.formattedAddress,places.location,places.addressComponents'},
        body:JSON.stringify({textQuery:query,languageCode:'pt-BR',regionCode:'BR',pageSize:6})
      });
      if(r.ok){
        respondeu=true;
        const body=await r.json();
        const hits=(body.places||[]).map(x=>dadosGoogle(query,{
          id:x.id,lat:x.location?.latitude,lon:x.location?.longitude,name:x.displayName?.text,
          formatted:x.formattedAddress,components:x.addressComponents,modern:true
        })).filter(Boolean).slice(0,6);
        if(hits.length)return {unavailable:false,results:hits};
      }
    }catch{}
  }
  if(geoKey){
    const r=await buscarLocalOnline(query,{key:geoKey,fetcher});
    if(!r.unavailable)respondeu=true;
    const hits=r.results.filter(p=>correspondeAoPedido(query,p.name+' '+p.display_name));
    if(hits.length)return {unavailable:false,results:hits};
  }
  return {unavailable:!respondeu,results:[]};
}
