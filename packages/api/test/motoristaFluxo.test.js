import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
// Exercita o código real da fila e das rotas com PostgREST simulado.
// Não usa banco, WhatsApp ou pagamento de produção.
import {supabase} from '../src/supabase.js'
import {rodar, telaDaFila, recusar, gravarMotorista, comFila, lerFila, cooperativaDe} from '../src/services/cooperativa.js'
import {vendedorLogado, atendeReserva} from '../src/services/vendedores.js'
import {naFila} from '../src/middleware/naFila.js'
import operatorRouter from '../src/routes/operator.js'
import {acessoVendedor} from '../src/lib/vendedores.js'
const op=randomUUID(), a=randomUUID(), b=randomUUID(), c=randomUUID(), vehicle=randomUUID(), region=randomUUID(), tour=randomUUID(), booking=randomUUID()
const time = new Date(Date.now()-3600000).toISOString(), future = new Date(Date.now()+86400000*4).toISOString().slice(0,10)
const tables = {
 cooperativas:[{operator_id:op,ativa:true,papel:'driver',created_at:time,minutos_aceite:3,minutos_pagamento:120,recusas_max:3,faltas_max:3}],
 users:[{id:op,user_type:'operator',is_active:true,full_name:'Cooperativa Fictícia',region_ids:[region]},...[a,b,c].map((id,i)=>({id,user_type:'seller',is_active:true,full_name:'Motorista Teste '+(i+1),region_ids:[region],phone:null}))],
 agencia_vendedores:[a,b,c].map(id=>({user_id:id,operator_id:op,removido_em:null,pausado_em:null,created_at:time,comissao_pct:0})),
 cooperativa_motoristas:[a,b,c].map(user_id=>({user_id,operator_id:op,disponivel:true,faltas:0})),
 cooperativa_fila:[a,b,c].map((driver_id,i)=>({driver_id,operator_id:op,vehicle_id:vehicle,vez_em:new Date(Date.now()-100000+i*1000).toISOString(),recusas:0,veiculo_texto:'Buggy TESTE'})),
 vehicles:[{id:vehicle,name:'Buggy Teste',is_transport:true,seat_capacity:4,is_active:true,is_tour_allowed:true}],
 tours:[{id:tour,name:'Passeio Teste'}],
 bookings:[{id:booking,user_id:randomUUID(),booking_code:'HML-MOTORISTA',operator_id:op,service_type:'tour',service_id:tour,booking_mode:'private',region_id:region,service_date:future,service_time:'09:00',people_count:2,total_amount:200,status_commercial:'awaiting_payment',status_operational:'assigned',created_at:new Date(Date.now()-30000).toISOString(),completion_pin:null}],
 booking_vehicles:[{booking_id:booking,vehicle_id:vehicle,quantity:1}],
 cooperativa_vagas:[],cooperativa_chamadas:[],reserva_vendedor:[],notifications:[]
}
// Modela os filtros PostgREST, somente memória; nenhum acesso a produção.
class Query {
 constructor(t){this.t=t;this.f=[];this.kind='select';this.orders=[];this.n=Infinity;this.offset=0}
 select(){this.returning=true;return this} eq(k,v){this.f.push(r=>r[k]===v);return this} neq(k,v){this.f.push(r=>r[k]!==v);return this} is(k,v){this.f.push(r=>v===null?r[k]==null:r[k]===v);return this}
 in(k,v){this.f.push(r=>v.includes(r[k]));return this} gte(k,v){this.f.push(r=>r[k]>=v);return this} gt(k,v){this.f.push(r=>r[k]>v);return this} lte(k,v){this.f.push(r=>r[k]<=v);return this} lt(k,v){this.f.push(r=>r[k]<v);return this}
 not(k,op,v){if(op==='in')this.f.push(r=>!v.slice(1,-1).split(',').includes(r[k]));else if(op==='is')this.f.push(r=>v===null?r[k]!=null:r[k]!==v);else throw Error('unsupported not '+op);return this}
 order(k,v){this.orders.push([k,v?.ascending!==false]);return this} limit(n){this.n=n;return this} range(a,b){this.offset=a;this.n=b-a+1;return this}
 maybeSingle(){this.one=true;return this} single(){this.one=true;return this}
 update(d){this.kind='update';this.d=d;return this} insert(d){this.kind='insert';this.d=d;return this} upsert(d,opt){this.kind='upsert';this.d=d;this.opt=opt;return this} delete(){this.kind='delete';return this}
 then(resolve,reject){return Promise.resolve().then(()=>this.run()).then(resolve,reject)}
 run(){const rows=tables[this.t]??(tables[this.t]=[]);let found=rows.filter(r=>this.f.every(f=>f(r)));if(this.kind==='update')found.forEach(r=>Object.assign(r,structuredClone(this.d)));
 if(this.kind==='delete'){tables[this.t]=rows.filter(r=>!found.includes(r));}
 if(['insert','upsert'].includes(this.kind)){found=[];for(const data of [this.d].flat()){const cols=this.opt?.onConflict?.split(',')||['id'];const old=this.kind==='upsert'&&rows.find(r=>cols.every(k=>r[k]===data[k]));if(old){if(!this.opt.ignoreDuplicates)Object.assign(old,structuredClone(data));found.push(old);}else{const r={id:randomUUID(),created_at:new Date().toISOString(),...structuredClone(data)};rows.push(r);found.push(r)}}}
 found.sort((a,b)=>{for(const [k,asc] of this.orders){const x=String(a[k]??'').localeCompare(String(b[k]??''));if(x)return asc?x:-x;}return 0});found=found.slice(this.offset,this.offset+this.n);return {data:this.one?structuredClone(found[0]??null):structuredClone(found),error:null}}
}
supabase.from=t=>new Query(t)
supabase.rpc=async(name,args)=>({data:null,error:null})
globalThis.fetch=async()=>{throw Error('Rede externa indisponível no teste')}
const check=(nome,fn)=>Promise.resolve().then(fn).then(()=>console.log('OK:',nome))
const get=who=>telaDaFila(op,who)
await check('contas da cooperativa reconhecidas como motoristas',async()=>{const v=await vendedorLogado(tables.users[1]);assert.equal(v.vendedor.motorista,'Motorista');assert.equal(v.agencia.id,op)})
await check('motorista indisponível não recebe chamada e volta mantendo posição',async()=>{await gravarMotorista(op,a,{disponivel:false});await rodar(op,[booking]);const v=tables.cooperativa_vagas[0];assert.ok(v);assert.equal(tables.cooperativa_chamadas[0].driver_id,b);assert.equal((await get(a)).eu.disponivel,false);await gravarMotorista(op,a,{disponivel:true});assert.equal((await get(a)).filas[0].motoristas[0].id,a)})
let v=tables.cooperativa_vagas[0];
await check('chamada exclusiva e outro motorista não pode aceitar antes da sua vez',async()=>{assert.equal((await get(b)).chamando[0].posso_aceitar,true);assert.equal((await get(a)).chamando[0].posso_aceitar,false);assert.equal((await comFila({vendedor:{id:a,operator_id:op}},tables.bookings)).length,0);assert.equal((await comFila({vendedor:{id:b,operator_id:op}},tables.bookings)).length,1)})
await check('recusa chama o próximo, respeita ordem',async()=>{await recusar(op,v.id,b);await rodar(op);assert.equal(tables.cooperativa_chamadas.at(-1).driver_id,a)})
await check('tempo esgotado chama terceiro; primeiro ainda pode aceitar enquanto ninguém aceitou',async()=>{tables.cooperativa_chamadas.at(-1).vence_em=new Date(Date.now()-1000).toISOString();await rodar(op);assert.equal(tables.cooperativa_chamadas.at(-1).driver_id,c);assert.equal((await get(a)).chamando[0].posso_aceitar,true);assert.equal((await get(c)).chamando[0].posso_aceitar,true);assert.equal((await get(b)).chamando[0].posso_aceitar,false)})
const req=(id,body={})=>({user:{id:op,user_type:'operator'},vendedor:{id,operator_id:op,motorista:'Motorista'},params:{id:booking},body})
const exec=(handler,id,body={})=>new Promise((resolve,reject)=>{const res={statusCode:200,status(s){this.statusCode=s;return this},json(data){resolve({status:this.statusCode,data});return this},set(){return this}};handler(req(id,body),res,(e)=>e?reject(e):resolve({status:200,next:true}));})
await check('dois aceites concorrentes: somente um fica com a vaga',async()=>{const [ra,rc]=await Promise.all([exec(naFila('reserva'),a),exec(naFila('reserva'),c)]);assert.equal([ra,rc].filter(r=>r.status===200).length,1);assert.equal([ra,rc].filter(r=>r.status===409).length,1);assert.ok([a,c].includes(v.driver_id));assert.equal(tables.reserva_vendedor[0].seller_id,v.driver_id)})
const winner=v.driver_id, loser=winner===a?c:a;
await check('motorista acessa somente a reserva atribuída e não repasses da cooperativa',async()=>{assert.equal(await atendeReserva(winner,booking),true);assert.equal(await atendeReserva(loser,booking),false);assert.equal(acessoVendedor('GET','/api/operator/cooperativa/repasses'),null);assert.equal(acessoVendedor('POST','/api/operator/cooperativa/repasses/pagar'),null);assert.equal(acessoVendedor('POST','/api/operator/bookings/'+booking+'/start').modo,'reserva')})
await check('pagamento confirmado muda a posição e mostra agendado',async()=>{const antes=await get(winner);assert.equal(antes.marcados[0].pago,false);assert.equal(antes.marcados[0].situacao,'pagamento');assert.equal(antes.filas[0].motoristas[0].id,a);tables.bookings[0].status_commercial='paid';const r=await get(winner);assert.equal(r.marcados[0].pago,true);assert.equal(r.marcados[0].situacao,'agendado');assert.equal(r.filas[0].motoristas.at(-1).id,winner)})
const handler=path=>operatorRouter.stack.find(l=>l.route?.path==='/bookings/:id/'+path).route.stack.at(-1).handle
await check('motorista não consegue concluir serviço sem iniciar',async()=>{assert.equal((await exec(handler('complete'),winner)).status,409);assert.equal(tables.bookings[0].status_operational,'assigned')})
await check('início bloqueado sem pagamento; pago inicia e cria PIN',async()=>{const bk=tables.bookings[0];bk.status_commercial='awaiting_payment';assert.equal((await exec(handler('start'),winner)).status,409);bk.status_commercial='paid';const r=await exec(handler('start'),winner);assert.equal(r.status,200,JSON.stringify(r));assert.equal(bk.status_operational,'in_progress');assert.match(bk.completion_pin,/^\d{4}$/);const pin=bk.completion_pin;await exec(handler('start'),winner);assert.equal(bk.completion_pin,pin);assert.equal((await get(winner)).marcados[0].situacao,'andamento')})
await check('PIN errado bloqueado, PIN correto conclui e tira serviço de marcados',async()=>{const bk=tables.bookings[0];const wrong=bk.completion_pin==='0000'?'1111':'0000';assert.equal((await exec(handler('complete'),winner,{pin:wrong})).status,422);assert.equal(bk.status_operational,'in_progress');const resultados=await Promise.all([exec(handler('complete'),winner,{pin:bk.completion_pin}),exec(handler('complete'),winner,{pin:bk.completion_pin})]);assert.equal(resultados.filter(r=>r.status===200&&r.data.already===true).length,1);assert.equal(resultados.filter(r=>r.status===200&&!r.data.already).length,1);assert.equal(bk.status_operational,'completed');assert.equal((await get(winner)).marcados.length,0);assert.equal(bk.completion_confirmed_by,winner)})
console.log('RESULTADO: fluxo isolado aprovado; todos os dados em memória.')
await new Promise(r=>setTimeout(r,100))
const count=()=>tables.notifications.filter(n=>n.template_key==='booking_completed').length
const n1=count(), finished=tables.bookings[0].completed_at
assert.equal(n1,1)
await new Promise(r=>setTimeout(r,20))
const repeat=await exec(handler('complete'),winner,{pin:tables.bookings[0].completion_pin})
await new Promise(r=>setTimeout(r,100))
console.log('REPETIR CONCLUSÃO:',JSON.stringify({status:repeat.status,notificacoesAntes:n1,notificacoesDepois:count(),mudouData:finished!==tables.bookings[0].completed_at}))
assert.equal(repeat.data.already,true);assert.equal(count(),n1);assert.equal(tables.bookings[0].completed_at,finished)
// O WhatsApp é capturado localmente: sem envio, sem telefone real.
await check('chamada WhatsApp usa link do novo aplicativo Motorista',async()=>{
  const {chamarMotorista}=await import('../src/services/whatsapp.js')
  const keys=['ZAPI_INSTANCE_ID','ZAPI_INSTANCE_TOKEN','ZAPI_CLIENT_TOKEN']
  const backup=keys.map(k=>process.env[k]);keys.forEach(k=>process.env[k]='ficticio')
  const previous=globalThis.fetch;let message
  globalThis.fetch=async(_url,opts)=>{message=JSON.parse(opts.body).message;return {ok:true,text:async()=>'{}'}}
  try{
    assert.equal(await chamarMotorista(supabase,{phone:'5500000000000',prazo:'3 minutos',veiculo:'Buggy',reserva:tables.bookings[0],tipo:'reserva',cotacoes:[]}),true)
    assert.ok(message.includes('/motorista/reservas?pedido='+booking),message)
    assert.ok(!message.includes('/operador/reservas?pedido='))
  }finally{globalThis.fetch=previous;keys.forEach((k,i)=>backup[i]===undefined?delete process.env[k]:process.env[k]=backup[i])}
})
