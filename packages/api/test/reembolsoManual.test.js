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
    let fim
    await admin(req,res,()=>{fim=handler(req,res,e=>{throw e})})
    await fim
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
test('Pix em revisão explica o que fazer, na consulta e no registro', async()=>{
  const s=ensaio('pix_em_revisao')
  const r=await s.chamada({method:'get'})
  assert.equal(r.codigo,200); assert.match(r.body.aviso,/Confira no Mercado Pago/)
  assert.equal((await s.chamada()).codigo,409)
})
test('SQL: o sinal por Pix do app conta como pagamento, e o servidor lê só duas colunas do saldo', async()=>{
  const { readFileSync } = await import('node:fs')
  const sql=readFileSync(new URL('../../../supabase/migrations/20261231100000_turiva_devolucao_pix_e_saldo_os.sql',import.meta.url),'utf8')
  assert.match(sql,/z\.aprovado IS NOT NULL AND s\.provider_ref=z\.mp/)
  assert.match(sql,/AND NOT z\.teste/)
  assert.match(sql,/SECURITY INVOKER SET search_path = ''/)
  const grants=sql.match(/^GRANT .*$/gm)
  assert.deepEqual(grants,[
    'GRANT EXECUTE ON FUNCTION public.turiva_reembolso_manual(uuid,uuid,bigint,date,text,text) TO service_role;',
    'GRANT SELECT (booking_id, recebido_em) ON public.turiva_revisao_sinal TO service_role;'])
})
test('Admin: devolução só aparece em reserva cancelada com dinheiro que entrou', async()=>{
  const { readFileSync } = await import('node:fs')
  const tela=readFileSync(new URL('../../admin/src/components/Devolucao.jsx',import.meta.url),'utf8')
  const regra=(nome)=>tela.match(new RegExp(nome+' = \\(b\\) => (.*)'))[1]
  const temDevolucao=new Function('b',`const cancelada=(b)=>${regra('cancelada')}; return ${regra('temDevolucao')}`)
  assert.equal(temDevolucao({status_commercial:'cancelled',payment_status:'approved'}),true)
  assert.equal(temDevolucao({status_commercial:'paid',status_operational:'cancelled',payment_status:'approved'}),true)
  assert.equal(temDevolucao({status_commercial:'cancelled',payment_status:'pending'}),false)
  assert.equal(temDevolucao({status_commercial:'paid',status_operational:'completed',payment_status:'approved'}),false)
  assert.match(tela,/if \(!cancelada\(b\) \|\| !b\.payment_status\) return null/,'reserva ativa não mostra nada')
  assert.match(tela,/Sem pagamento\n/,'cancelada sem pagamento explica por que não há devolução')
  const rotas=readFileSync(new URL('../src/routes/admin.js',import.meta.url),'utf8')
  assert.match(rotas,/status_operational, payment_status, created_at/,'lista de reservas')
  assert.match(rotas,/status_operational, payment_status, cancelled_at/,'calendário')
})
