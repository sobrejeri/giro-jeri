import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import express from 'express'
process.env.SUPABASE_URL='http://127.0.0.1:1'
process.env.SUPABASE_SERVICE_ROLE_KEY='local-fixture-only'
delete process.env.ZAPI_INSTANCE_ID
const {supabase}=await import('../src/supabase.js')
const {default:router}=await import('../src/routes/transfers.js')
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const group=id(1), admin=id(2), tourist=id(3), ida=id(4), volta=id(5)
test('grupo autorizado: confirma os dois valores por RPC e não envia mensagem manual; conflito e grupo inexistente bloqueados',async t=>{
 let role='admin', resultado='ok', existe=true, parcial=false
 const calls=[]
 supabase.auth.getUser=async()=>({data:{user:{id:'fixture'}}})
 supabase.from=table=>{
  const b={select(c){this.so=c;return this},eq(){return this},
   async single(){assert.equal(table,'users');return {data:{id:admin,user_type:role,is_active:true}}},
   async maybeSingle(){assert.equal(table,'system_settings');return {data:{setting_value:'2'}}},
   not(){return this}, is(){return this},
   in(coluna){return coluna==='id'&&this.so==='id, route_id'?this:this.lista()},
   async lista(){
    if(table!=='transfer_quotes')return {data:[]}
    return {data:[{id:ida,user_id:tourist,service_date:'2090-02-18',service_time:'06:00',origin_place_name:'Fortaleza',destination_place_name:'Jeri',status:'pending_quote',people_count:2},{id:volta,user_id:tourist,service_date:'2090-02-18',service_time:'16:00',origin_place_name:'Jeri',destination_place_name:'Fortaleza',status:parcial?'quoted':'pending_quote',people_count:2}]}
   },
   then(resolve,reject){return Promise.resolve(table==='turiva_transfer_quote_group_legs'?{data:existe?[{quote_id:ida,user_id:tourist,direction:'ida'},{quote_id:volta,user_id:tourist,direction:'volta'}]:[]}:{data:[]}).then(resolve,reject)}
  };return b
 }
 supabase.rpc=async(name,args)=>{calls.push({name,args});return {data:{estado:resultado}}}
 const app=express();app.use(express.json());app.use('/api/transfers',router)
 app.use((err,_req,res,_next)=>res.status(500).json({error:err.message}))
 const server=app.listen(0,'127.0.0.1');await once(server,'listening')
 t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}))
 const body={ida_centavos:30000,volta_centavos:40000,entrega_whatsapp_manual:true,taxa_bps:1500,envio_confirmado:true}
 const send=(b=body,auth=true)=>fetch('http://127.0.0.1:'+server.address().port+'/api/transfers/quotes/group/'+group+'/quote',{method:'PATCH',headers:{'Content-Type':'application/json',...(auth?{Authorization:'Bearer fixture'}:{})},body:JSON.stringify(b)})
 assert.equal((await send(body,false)).status,401)
 role='tourist';assert.equal((await send()).status,403);role='admin'
 assert.equal((await send({...body,volta_centavos:0})).status,400)
 existe=false;assert.equal((await send()).status,404);existe=true
 parcial=true;assert.equal((await send()).status,409);parcial=false
 assert.equal(calls.length,0)
 const r=await send({...body,p_ator:tourist,p_grupo:id(99)})
 assert.equal(r.status,200);assert.deepEqual(await r.json(),{group_id:group,proposta_enviada:true,total_centavos:70000})
 assert.equal(calls[0].name,'turiva_precificar_grupo_translado')
 assert.equal(calls[0].args.p_ator,admin);assert.equal(calls[0].args.p_grupo,group)
 assert.equal(calls[0].args.p_ida,30000);assert.equal(calls[0].args.p_volta,40000)
 resultado='conflito';assert.equal((await send()).status,409)
})
