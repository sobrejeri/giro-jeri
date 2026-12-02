// Prévia interna do inventário, NÃO é um feed autorizado pelo Google.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clean=(v,max=16000)=>typeof v==='string'?v.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,max):'';
const https=v=>{try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password?u.href:null}catch{return null}};
const price=v=>{const n=Number(v);return Number.isFinite(n)&&n>0?Math.round(n*100)/100:null};
export function buildThingsToDoPreview(tours,rules){
 if(!Array.isArray(tours)||!Array.isArray(rules))throw new Error('Inventário incompleto');
 const rows=[];
 for(const t of tours){
  if(t.is_active!==true||!uuid.test(t.id||''))continue;
  const issues=[], options=[];
  const title=clean(t.name,150), description=clean(t.full_description||t.short_description), image=https(t.cover_image_url);
  if(!title)issues.push('Título ausente');
  if(!description)issues.push('Descrição ausente');
  if(!image)issues.push('Imagem HTTPS ausente');
  if(t.quote_only===true)issues.push('Sob cotação: sem preço reservável');
  else {
   if(t.is_shared_enabled===true){
    const p=price(t.shared_price_per_person);
    if(p)options.push({id:t.id+'-shared',mode:'shared',name:'Compartilhado',base_price:p,currency:'BRL',unit:'adulto'});
    else issues.push('Preço compartilhado ausente');
   }
   if(t.is_private_enabled===true){
    const regions=new Set([t.region_id,...(Array.isArray(t.region_ids)?t.region_ids:[])].filter(Boolean));
    for(const r of rules){
     const v=r.vehicles;
     if(r.service_id!==t.id||r.is_active!==true||r.service_type!=='tour'||v?.is_active!==true||v.is_tour_allowed!==true||v.is_transport!==true||!uuid.test(v.id||'')||!clean(v.name,100))continue;
     if(r.region_id&&!regions.has(r.region_id))continue;
     if(t.categories?.modal&&v.modal!==t.categories.modal)continue;
     const p=price(r.base_price);
     if(!p||!Number.isInteger(v.seat_capacity)||v.seat_capacity<1)continue;
     options.push({id:t.id+'-'+v.id+'-'+(r.region_id||'global'),mode:'private',name:clean(v.name,100),base_price:p,currency:'BRL',unit:'veiculo',capacity:v.seat_capacity});
    }
    if(!options.some(o=>o.mode==='private'))issues.push('Nenhum veículo privativo com regra específica válida');
   }
  }
  if(!options.length)issues.push('Sem opção com preço base válido');
  // Preços base NÃO equivalem a checkout: sazonalidade, feriados, taxas e
  // disponibilidade precisam passar pelo motor de preços e por teste de reserva.
  issues.push('Validar preço final, disponibilidade, direitos da mídia, categoria Google, POIs e link por opção');
  rows.push({id:t.id,title,description,image,category:clean(t.categories?.name,100),tags:Array.isArray(t.tags)?t.tags.filter(x=>typeof x==='string').map(x=>clean(x,100)).filter(Boolean):[],duration_hours:Number(t.duration_hours)>0?Number(t.duration_hours):null,link:'https://turivabrasil.com/passeios/?passeio='+t.id,options,issues,ready_to_submit:false});
 }
 return {mode:'preview_only',generated_at:new Date().toISOString(),count:rows.length,items:rows};
}
