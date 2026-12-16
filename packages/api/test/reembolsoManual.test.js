import assert from 'node:assert/strict'
import { test } from 'node:test'
import { montarRotasReembolsoManual } from '../src/services/reembolsoManual.js'

const id='305aaee0-9bf5-4488-8ec6-79ea63c9c6db'
function ensaio(estado='registrado') {
  const rotas={}, acessos=[]
  const db={rpc(nome,args){acessos.push({nome,args});return {data:{estado}}}}
  const router={get(p,...fns){rotas['get:'+p]=fns},post(p,...fns){rotas['post:'+p]=fns}}
  montarRotasReembolsoManual(router,()=>{},()=>{},db)
  async function chamada({ method='post',role='admin',body={valor_centavos:1500,data:'2026-12-16',meio:'pix',referencia:'ref-teste-01',ja_devolvido:true} }={}) {
    const req={user:{id,user_type:role},params:{id},body}
    const res={codigo:200,set(k,v){this[k]=v},status(n){this.codigo=n;return this},sendStatus(n){this.codigo=n;return this},json(o){this.body=o;return this}}
    const [, , admin, handler]=rotas[method+':/:id/reembolso-manual']
    await admin(req,res,()=>handler(req,res,e=>{throw e}))
    return res
  }
  return {chamada,acessos}
}
test('Admin só registra devolução declarada já concluída, por RPC de histórico, sem acionar gateway', async()=>{
  const s=ensaio()
  assert.equal((await s.chamada()).codigo,200)
  assert.deepEqual(s.acessos,[{nome:'turiva_reembolso_manual',args:{p_ator:id,p_booking_id:id,p_valor:1500,p_data:'2026-12-16',p_meio:'pix',p_referencia:'REF-TESTE-01'}}])
})
test('bloqueia operador, data inválida, falta de confirmação e link de comprovante', async()=>{
  const s=ensaio()
  assert.equal((await s.chamada({role:'operator'})).codigo,403)
  const base={valor_centavos:1500,data:'2026-12-16',meio:'pix',referencia:'ref-teste-01',ja_devolvido:true}
  for(const body of [{...base, data:'2026-02-31'},{...base,ja_devolvido:false},{...base,referencia:'https://example.org/recibo'}]) assert.equal((await s.chamada({body})).codigo,400)
  assert.deepEqual(s.acessos,[])
})
test('consulta de pagamentos conjuntos informa a limitação sem tentar devolver ou gravar', async()=>{
  const s=ensaio('pagamento_ambiguo')
  const r=await s.chamada({method:'get'})
  assert.equal(r.codigo,200)
  assert.match(r.body.aviso,/pagamento é conjunto/)
  assert.deepEqual(s.acessos[0].args,{p_ator:id,p_booking_id:id})
  assert.equal((await s.chamada()).codigo,409)
})
