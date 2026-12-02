import { guidePlaces, placePath } from './guidePlaces.mjs';
import { editorial } from './guideEditorial.mjs';
// Busca local: sem IA externa, sem envio da pergunta a terceiros.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const normalize = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const stop = new Set('a o as os um uma de da do das dos em no na nos nas para por com e ou que qual quais como onde quando quanto custa custam eu posso quero saber sobre me tem fica fazer ir jeri jericoacoara'.split(' '));
const aliases={curiosidades:'curiosidade',atrações:'atracao',atracoes:'atracao',esportes:'esporte',histórias:'historia',historias:'historia',translado:'transfer',translados:'transfer',transfers:'transfer',passeios:'passeio',roteiros:'roteiro',lagoas:'lagoa',carros:'carro',veiculos:'veiculo',estacionar:'estacionamento',estacionamentos:'estacionamento',restaurantes:'restaurante',bares:'bar'};
const tokens = v => [...new Set(normalize(v).split(' ').filter(Boolean).map(w=>aliases[w]||w).filter(w=>!stop.has(w)))];
export const knowledge = [
  {id:'roteiros',kind:'guia',title:'O que fazer em Jericoacoara',text:'Compare os roteiros Litoral Leste, Litoral Oeste e Barrinha. Confira as atrações e paradas de cada passeio, o tempo de duração, os itens incluídos e o tipo de veículo antes de reservar.',keywords:'roteiro roteiro de viagem passeio atrações lagoas praias litoral leste oeste barrinha',link:'/passeios',action:'Comparar passeios'},
  {id:'buggy',kind:'guia',title:'Como escolher um passeio de buggy ou 4x4',text:'Considere o número de passageiros, a duração e se o passeio é privativo ou compartilhado. Confira se os valores são por pessoa ou por veículo e quais despesas são cobradas à parte.',keywords:'buggy jardineira hilux 4x4 veículo privativo compartilhado preço valor',link:'/passeios',action:'Consultar opções'},
  {id:'chegada',kind:'guia',title:'Como chegar em Jericoacoara e organizar o transfer',text:'Informe origem, destino, data, horário, passageiros e bagagem. Se chegar de avião, confirme o horário do voo e o ponto de encontro. Os valores dependem da rota e do veículo.',keywords:'transfer transporte aeroporto fortaleza chegar deslocamento translado',link:'/transfers',action:'Consultar transfers'},
  {id:'parking',kind:'guia',title:'Estacionamento e chegada de carro',text:'Confira as regras de acesso ao destino, horários e condições do estacionamento. Consulte os locais e tarifas disponíveis na plataforma para o período desejado.',keywords:'estacionamento carro veículo acesso estacionar garagem',link:'/estacionamento',action:'Consultar estacionamentos'},
  {id:'noite',kind:'guia',title:'O que fazer à noite em Jeri',text:'Veja as publicações de gastronomia, bares, restaurantes, eventos e novidades no Descubra a Vila. Confirme datas e horários com os responsáveis, especialmente em feriados.',keywords:'noite noturna bar restaurante comida gastronomia evento reveillon festa',link:'/eventos',action:'Descubra a Vila'},
  {id:'reserva',kind:'guia',title:'O que conferir antes de reservar',text:'Confira data, horário, capacidade do veículo, embarque, itens incluídos e regras de alteração e cancelamento. Consulte os valores atuais na plataforma, não em publicações antigas.',keywords:'reserva cancelar cancelamento preço pagamento antecedência horário',link:'/cancelamento',action:'Ver política de cancelamento'},
];
const list=(data,key)=>Array.isArray(data)?data:Array.isArray(data?.[key])?data[key]:[];
const str=v=>typeof v==='string'?v.trim():'';
const media=v=>{try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password?u.href:''}catch{return ''}};
export function buildIndex({tours,transfers,posts,articles,destinations}={}){
  const result=[...knowledge.map(x=>({...x,destination:['buggy','reserva'].includes(x.id)?'ambos':'jeri'})),...editorial.map(x=>{
    const slug=({'pedra-furada':'pedra-furada','lagoa-paraiso':'lagoa-do-paraiso','lagoas-dunas':'lagoa-do-amancio','malhada':'praia-da-malhada','igreja':'igreja-nossa-senhora-de-fatima','mangue':'mangue-seco'})[x.id];
    return slug?{...x,link:placePath(slug),placeSlug:slug,action:'Conhecer destino'}:x;
  }),...guidePlaces.map(p=>({id:'place-'+p.slug,kind:'local',destination:p.region,title:p.name,text:p.summary,keywords:[p.keywords,p.municipality,p.type,...p.sections.map(s=>s.title+' '+s.text)].join(' '),placeSlug:p.slug,link:placePath(p.slug),action:'Conhecer destino',source:p.source}))];
  for(const t of list(tours,'tours')){
    if(!UUID.test(t?.id||'')||!str(t.name)||t.is_active===false)continue;
    result.push({id:'tour-'+t.id,kind:'passeio',title:str(t.name),text:str(t.short_description)||'Confira o roteiro e as condições no catálogo.',keywords:[str(t.categories?.name),str(t.regions?.name),...(Array.isArray(t.tags)?t.tags.filter(x=>typeof x==='string'):[])].join(' ')+' passeio roteiro',image:media(t.cover_image_url),link:'/passeios',state:{selectedId:t.id},action:'Ver passeio'});
  }
  for(const r of list(transfers,'routes')){
    if(!UUID.test(r?.id||'')||!str(r.origin_name)||!str(r.destination_name)||r.is_active===false||r.transfers?.is_active===false)continue;
    result.push({id:'route-'+r.id,kind:'transfer',title:'Transfer de '+r.origin_name+' para '+r.destination_name,text:str(r.description)||str(r.transfers?.short_description)||'Consulte veículos, datas e valores da rota.',keywords:'transfer transporte '+str(r.transfers?.name),image:media(r.cover_image_url),external:'https://conteudo.turivabrasil.com/transfers/'+r.id,link:'/transfers',action:'Ver rota'});
  }
  const knownDestinations=[...guidePlaces,...list(destinations,'data').filter(p=>p?.is_published===true&&typeof p.slug==='string'&&/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.slug))];
  for(const p of list(posts,'data')){
    if(p?.is_published!==true||!UUID.test(p.id||'')||!str(p.title))continue;
    const external=p.public_url==='https://conteudo.turivabrasil.com/descubra/publicacao/'+p.id?p.public_url:null;
    result.push({id:'post-'+p.id,kind:'publicacao',title:str(p.title),text:str(p.body)||str(p.location)||'Veja a publicação no Descubra a Vila.',keywords:str(p.location)+' publicação novidade '+str(p.kind)+' '+(knownDestinations.find(x=>x.slug===p.destination_slug)?.name||''),destinationSlug:knownDestinations.find(x=>x.slug===p.destination_slug)?.slug,destination:knownDestinations.find(x=>x.slug===p.destination_slug)?.region, image:media(p.image_url),date:str(p.event_date||p.created_at).slice(0,10),external,link:'/eventos',action:'Ver publicação'});
  }
  for(const a of list(articles,'data')){
    const place=guidePlaces.find(p=>p.slug===a.destination_slug);
    if(!place||a.is_published!==true||!UUID.test(a.id||'')||!str(a.title)||!str(a.body))continue;
    const kind=({visita:'guia',gastronomia:'cultura',roteiro:'guia',faq:'guia',historia:'historia',curiosidade:'curiosidade',natureza:'natureza',cultura:'cultura'})[a.category];
    if(!kind)continue;
    result.push({id:'article-'+a.id,kind,destination:place.region,destinationSlug:place.slug,title:str(a.title),text:str(a.body),keywords:place.name+' '+place.keywords+' '+a.category,image:media(a.image_url),source:media(a.source_url),link:placePath(place.slug)+'#conteudo-'+a.id,action:'Ler no destino'});
  }
  for(const p of list(destinations,'data')){
    if(p?.is_published!==true||typeof p.slug!=='string'||!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.slug)||!str(p.name)||guidePlaces.some(x=>x.slug===p.slug)||!['jeri','prea','regiao'].includes(p.region))continue;
    const url='https://conteudo.turivabrasil.com/destinos/'+p.slug+'/';
    result.push({id:'dynamic-place-'+p.slug,kind:'local',destination:p.region,title:p.name,text:str(p.summary),keywords:[p.municipality,p.type,...(Array.isArray(p.sections)?p.sections.map(s=>str(s.title)+' '+str(s.text)):[])].join(' '),image:media(p.image_url),source:media(p.source_url),external:url,action:'Conhecer destino'});
  }
  return result.map(item=>{
    if(item.destination)return item;
    const text=normalize([item.title,item.text,item.keywords].join(' '));
    const prea=/\bprea\b/.test(text), jeri=/\b(jeri|jericoacoara|jijoca)\b/.test(text);
    return {...item,destination:prea&&jeri?'ambos':prea?'prea':jeri?'jeri':'indefinido'};
  });
}
export function searchGuide(index,query,kind='todos',destination='todos'){
  const q=normalize(query);
  const hasPrea=/\bprea\b/.test(q), hasJeri=/\b(jeri|jericoacoara|jijoca)\b/.test(q);
  const scope=hasPrea&&hasJeri?'todos':hasPrea?'prea':hasJeri?'jeri':destination;
  const words=tokens(q).filter(w=>w!=='prea'&&w!=='jijoca');
  const named=[...guidePlaces,...index.filter(i=>i.id.startsWith('dynamic-place-')).map(i=>({slug:i.id.slice('dynamic-place-'.length),name:i.title}))].filter(p=>q.includes(normalize(p.name)) || q.includes(normalize(p.slug)));
  const eligible=index.filter(item=>(kind==='todos'||item.kind===kind)&&(scope==='todos'||item.destination===scope||item.destination==='ambos'||named.some(p=>p.slug===item.placeSlug||p.slug===item.destinationSlug)|| (item.id.startsWith('dynamic-place-')&&!!q&&q.includes(normalize(item.title)))));
  if(!q||!words.length)return eligible.filter(item=>kind!=='todos'||!['passeio','transfer','publicacao'].includes(item.kind)).sort((a,b)=>scope==='todos'?0:Number(b.destination===scope)-Number(a.destination===scope)).slice(0,24);
  return eligible.map(item=>{
    const title=tokens(item.title), keys=tokens(item.keywords+' '+item.kind), body=tokens(item.text);
    let score=0,matched=0;
    for(const w of words){
      const s=title.includes(w)?8:keys.includes(w)?4:body.includes(w)?2:0;
      if(s){score+=s;matched++}
    }
    if(matched<Math.max(1,Math.ceil(words.length/2)))return null;
    if(normalize(item.title).includes(q))score+=10;
    if(item.id.startsWith('place-')&&named.some(p=>p.slug===item.placeSlug))score+=30;
    return {item,score,matched};
  }).filter(Boolean).sort((a,b)=>b.matched-a.matched||b.score-a.score).slice(0,24).map(x=>x.item);
}
