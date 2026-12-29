import {readFileSync} from 'node:fs';
import {normalizarLocal} from './regionLocations.js';
import {listarLocaisParaBusca} from './regionPages.js';
const osm=JSON.parse(readFileSync(new URL('../data/pontos-osm-jeri.json',import.meta.url),'utf8'));
const termos=q=>normalizarLocal(q).split(' ').filter(w=>w&&!['de','da','do','das','dos','em'].includes(w));
const casa=(q,t)=>termos(q).every(w=>normalizarLocal(t).includes(w));
const dist=(x,center)=>Math.hypot(x.lat-center.lat,(x.lon-center.lng)*Math.cos(center.lat*Math.PI/180));
const ordem=(q,center)=>(a,b)=>{
 const nota=p=>{const n=normalizarLocal(p.name),v=normalizarLocal(q);return n===v?0:n.startsWith(v)?1:casa(q,n)?2:3};
 return nota(a)-nota(b)||dist(a,center)-dist(b,center)||a.name.localeCompare(b.name,'pt-BR');
};
const ponto=(r,source)=>({place_id:r.id,name:r.name,city:r.city||null,state:r.state||null,lat:Number(r.center_latitude),lon:Number(r.center_longitude),display_name:[r.name,r.city!==r.name?r.city:null,r.state].filter(Boolean).join(', '),source});
export function buscarPontosOsm(q,center){
 if(!termos(q).length)return [];
 return osm.filter(p=>dist(p,center)<1&&casa(q,[p.name,p.city,p.state].filter(Boolean).join(' '))&&termos(q).some(w=>normalizarLocal(p.name).includes(w)))
 .map(p=>({...p,display_name:[p.name,p.city||'Região de Jericoacoara',p.state].join(', '),sublabel:[p.city||'Região de Jericoacoara',p.state,'© OpenStreetMap'].join(' · '),source:'osm'}))
 .sort(ordem(q,center)).slice(0,6);
}
export async function buscarPontosCatalogo(db,q,center){
 const [reg,est]=await Promise.all([
  listarLocaisParaBusca(()=>db.from('regions').select('id,name,slug,city,state,center_latitude,center_longitude,timezone,service_radius_km,ibge_code,is_active,catalog_only')).catch(()=>[]),
  (async()=>{const termo=termos(q).find(w=>w.length>=3);if(!termo)return [];try{const {data,error}=await db.from('establishments').select('id,name,locality,latitude,longitude').eq('is_active',true).not('latitude','is',null).not('longitude','is',null).ilike('name','%'+termo+'%').limit(40);return error?[]:data||[]}catch{return []}})(),
 ]);
 const lugares=[...reg.filter(r=>r.center_latitude!=null&&r.center_longitude!=null&&casa(q,[r.name,r.city,r.state].filter(Boolean).join(' '))&&termos(q).some(w=>normalizarLocal(r.name).includes(w))).map(r=>ponto(r,'regiao')),
 ...est.filter(r=>casa(q,[r.name,r.locality].filter(Boolean).join(' '))).map(r=>({place_id:'turiva:'+r.id,name:r.name,city:null,display_name:[r.name,r.locality].filter(Boolean).join(', '),lat:Number(r.latitude),lon:Number(r.longitude),source:'catalogo',sublabel:r.locality||'Catálogo Turiva'}))];
 return lugares.filter(r=>Number.isFinite(r.lat)&&Math.abs(r.lat)<=90&&Number.isFinite(r.lon)&&Math.abs(r.lon)<=180).sort(ordem(q,center)).slice(0,12);
}
