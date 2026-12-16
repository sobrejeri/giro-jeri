import {test} from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import {readFileSync} from 'node:fs'
import {instalarSinalExterno} from '../src/services/sinalExternoWhatsapp.js'

const bid='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'
async function ensaio(t,flags={}) {
 const app=express(),calls=[]
 app.use(express.json())
 const auth=(req,res,next)=>{
  const role=req.header('x-fixture-role')
  if(!role) return res.sendStatus(401)
  req.user={id:'ator-ficticio',user_type:role};next()
 }
 const db={rpc:async (name,args)=>{
  calls.push({name,args})
  if(flags.err)return {error:{code:flags.err}}
  if(args.p_acao==='listar')return {data:{lista:flags.lista||[{id:bid,estado:'pendente',referencia:'nao-expor'}]}}
  return {data:{id:bid,estado:flags.estado||'pendente',novo:flags.novo===true,total:20000,sinal:3000,saldo:17000,meio:'pix_externo',referencia:'nao-expor'}}
 }}
 instalarSinalExterno(app,auth,db,{habilitado:()=>flags.enabled!==false,aoConfirmar:flags.aoConfirmar,piloto:()=>flags.piloto,exigeOrdem:()=>flags.os===true,pilotoSemOrdem:()=>flags.pilotoSemOrdem})
 const srv=app.listen(0,'127.0.0.1')
 await new Promise(x=>srv.on('listening',x))
 t.after(()=>new Promise(x=>{srv.closeAllConnections();srv.close(x)}))
 const chamar=(path,role,body)=>fetch('http://127.0.0.1:'+srv.address().port+path,{
  method:body?'POST':'GET',headers:{'content-type':'application/json',...(role?{'x-fixture-role':role}:{})},
  ...(body?{body:JSON.stringify(body)}:{}),
 })
 return {calls,chamar}
}
test('consumo autenticado, lista apenas Admin e referência nunca sai da API',async t=>{
 const {chamar,calls}=await ensaio(t)
 assert.equal((await chamar('/'+bid+'/sinal-externo')).status,401)
 assert.equal((await chamar('/controle/sinais-externos','operator')).status,403)
 assert.equal(calls.length,0)
 const res=await chamar('/'+bid+'/sinal-externo','tourist')
 assert.equal(res.headers.get('cache-control'),'private, no-store')
 const v=await res.json()
 assert.equal(v.sinal,3000)
 assert.equal(v.referencia,undefined)
 const a=await (await chamar('/controle/sinais-externos','admin')).json()
 assert.equal(a.lista[0].referencia,undefined)
 assert.equal(calls[0].args.p_reserva,bid)
 assert.equal(calls[0].args.p_ator,'ator-ficticio')
})
test('escrita só Admin; escolher não transmite dados de cartão nem emite cobrança',async t=>{
 const {chamar,calls}=await ensaio(t)
 const url='/'+bid+'/sinal-externo'
 const prep={acao:'preparar',meio:'pix_externo',conferido:true}
 assert.equal((await chamar(url,'operator',prep)).status,403)
 assert.equal((await chamar(url,'admin',{...prep,conferido:false})).status,400)
 assert.equal((await chamar(url,'admin',{acao:'confirmar',meio:'cartao_externo_1x',conferido:true,referencia:'4111111111111111',valor_centavos:3000})).status,400)
 assert.equal(calls.length,0)
 assert.equal((await chamar(url,'admin',prep)).status,200)
 assert.deepEqual(calls[0],{name:'turiva_sinal_externo',args:{p_ator:'ator-ficticio',p_acao:'preparar',p_reserva:bid,p_meio:'pix_externo',p_valor_centavos:null,p_referencia:null,p_conferido:true}})
 assert.equal((await chamar(url,'admin',{acao:'confirmar',meio:'pix_externo',conferido:true,referencia:'E-RECIBO-FICTICIO',valor_centavos:3000})).status,200)
 assert.equal(calls[1].args.p_referencia,'E-RECIBO-FICTICIO')
})
test('flag desligada não grava; quando RPC está indisponível com flag ativa não finge que não há cobrança',async t=>{
 const desligado=await ensaio(t,{enabled:false,err:'PGRST202'})
 assert.equal((await desligado.chamar('/'+bid+'/sinal-externo','admin',{acao:'preparar',meio:'pix_externo',conferido:true})).status,409)
 assert.equal(desligado.calls.length,0)
 const res=await desligado.chamar('/'+bid+'/sinal-externo','tourist')
 assert.deepEqual(await res.json(),{estado:'indisponivel'})
 const ativo=await ensaio(t,{err:'PGRST202'})
 assert.equal((await ativo.chamar('/'+bid+'/sinal-externo','tourist')).status,503)
})
test('montagem no router bookings usa identidade autenticada',()=>{
 const s=readFileSync(new URL('../src/routes/bookings.js',import.meta.url),'utf8')
 assert.match(s,/instalarSinalExterno\(router, authenticate, supabase,/)
})
test('avisa só na primeira confirmação e não expõe o marcador interno',async t=>{
 let n=0
 const flags={estado:'confirmado',novo:true,aoConfirmar:async()=>{n++}}
 const {chamar}=await ensaio(t,flags)
 const p={acao:'confirmar',meio:'pix_externo',valor_centavos:3000,referencia:'REF-FICTICIA',conferido:true}
 const r=await chamar('/'+bid+'/sinal-externo','admin',p)
 assert.equal((await r.json()).novo,undefined)
 assert.equal(n,1)
 flags.novo=false
 assert.equal((await chamar('/'+bid+'/sinal-externo','admin',p)).status,200)
 assert.equal(n,1)
})

test('piloto aceita só a reserva configurada e uma configuração inválida não libera o fluxo',async t=>{
 const outro='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb'
 const flags={piloto:bid,lista:[{id:bid,estado:'elegivel'},{id:outro,estado:'elegivel'}]}
 const {chamar,calls}=await ensaio(t,flags)
 const p={acao:'preparar',meio:'pix_externo',conferido:true}
 assert.equal((await chamar('/'+outro+'/sinal-externo','admin',p)).status,409)
 assert.equal(calls.length,0)
 assert.deepEqual((await (await chamar('/controle/sinais-externos','admin')).json()).lista.map(x=>x.id),[bid])
 assert.equal((await chamar('/'+bid+'/sinal-externo','admin',p)).status,200)
 flags.piloto='configuracao-invalida'
 assert.equal((await chamar('/'+bid+'/sinal-externo','admin',p)).status,409)
 assert.deepEqual((await (await chamar('/controle/sinais-externos','admin')).json()).lista,[])
})

test('baixa com OS rejeita documento inválido e usa gravação atômica sem devolver CPF',async t=>{
 const {chamar,calls}=await ensaio(t,{os:true,estado:'confirmado'})
 const url='/'+bid+'/sinal-externo'
 const p={acao:'confirmar',meio:'pix_externo',valor_centavos:3000,referencia:'E'+'A'.repeat(31),conferido:true}
 const responsavel={nome:'Pessoa Fictícia',cpf:'529.982.247-25'}
 const dados_ordem={total_centavos:20000,responsavel,responsavel_viaja:true,passageiros:[]}
 assert.equal((await chamar(url,'admin',p)).status,400)
 assert.equal((await chamar(url,'admin',{...p,dados_ordem:{...dados_ordem,responsavel:{...responsavel,cpf:'11111111111'}}})).status,400)
 assert.equal((await chamar(url,'admin',{...p,dados_ordem:{...dados_ordem,passageiros:[responsavel]}})).status,400)
 assert.equal(calls.length,0)
 const res=await chamar(url,'admin',{...p,dados_ordem})
 assert.equal(res.status,200)
 assert.equal(calls[0].name,'turiva_confirmar_sinal_com_ordem')
 assert.equal(calls[0].args.p_dados.responsavel.cpf,'52998224725')
 assert.equal((await res.json()).dados_ordem,undefined)
})

test('ativação da OS preserva somente a reserva de teste explicitamente isenta',async t=>{
 const outra='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb'
 const {chamar,calls}=await ensaio(t,{os:true,pilotoSemOrdem:bid,lista:[{id:bid,estado:'pendente',quantidade_passageiros:1},{id:outra,estado:'pendente',quantidade_passageiros:2}]})
 const lista=(await (await chamar('/controle/sinais-externos','admin')).json()).lista
 assert.equal(lista[0].exige_dados_ordem,undefined)
 assert.equal(lista[1].exige_dados_ordem,true)
 const p={acao:'confirmar',meio:'pix_externo',valor_centavos:100,referencia:'E'+'A'.repeat(31),conferido:true}
 assert.equal((await chamar('/'+bid+'/sinal-externo','admin',p)).status,200)
 assert.equal((await chamar('/'+outra+'/sinal-externo','admin',p)).status,400)
 assert.equal(calls[1].name,'turiva_sinal_externo')
})
