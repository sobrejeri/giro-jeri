import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { alterarStatusCatalogo, CHAVES_STATUS } from '../../admin/src/lib/statusCatalogo.mjs'
import { alterarAtivoServicoAgencia } from '../src/routes/agencyServices.js'

test('todos os itens usam só is_active e permitem desativar e reativar sem excluir', async () => {
  const tipos = { passeio: 'updateTour', categoria: 'updateCategory', transfer: 'updateTransfer',
    rota: 'updateTransferRoute', modal: 'updateModal', veiculo: 'updateVehicle', parada: 'updateTourStop' }
  for (const [tipo, metodo] of Object.entries(tipos)) {
    const chamadas = []
    const api = { [metodo]: async (id, body) => { chamadas.push([id, body]); return { id, ...body } } }
    await alterarStatusCatalogo(api, { tipo, id: 'item', ativo: false })
    await alterarStatusCatalogo(api, { tipo, id: 'item', ativo: true })
    assert.deepEqual(chamadas, [['item', { is_active: false }], ['item', { is_active: true }]])
    assert.ok(CHAVES_STATUS[tipo].length)
  }
})
test('não informa sucesso se API não salvou o estado; erro do modal não é ignorado', async () => {
  await assert.rejects(alterarStatusCatalogo({ updateTour: async () => ({ is_active: true }) }, { tipo: 'passeio', id: 'x', ativo: false }), /não confirmou/)
  await assert.rejects(alterarStatusCatalogo({ updateModal: async () => { throw Error('Modal está em uso') } }, { tipo: 'modal', id: 'x', ativo: false }), /Modal está em uso/)
  await assert.rejects(alterarStatusCatalogo({}, { tipo: 'veiculo', id: 'x', ativo: 'false' }), /inválido/)
})
test('as listas do Admin usam o botão compartilhado; exclusão de veículo não finge desativar', () => {
  const ler = s => readFileSync(new URL(s, import.meta.url), 'utf8')
  const c = ler('../../admin/src/pages/Catalogo.jsx')
  for (const t of ['passeio','categoria','transfer','rota','modal','veiculo']) assert.match(c, new RegExp("StatusCatalogo[^\\n]*tipo: '" + t + "'"))
  assert.doesNotMatch(c, /deleteLabel="Desativar"/)
  assert.match(ler('../../admin/src/components/ParadasPasseio.jsx'), /<StatusCatalogo/)
  assert.match(ler('../../admin/src/pages/ServicosAgencias.jsx'), /<StatusCatalogo/)
  assert.match(ler('../../admin/src/components/ui/StatusCatalogo.jsx'), /onChange\(!ativo\)/)
  assert.match(ler('../src/routes/admin.js'), /router.use\('\/agency-services', requireAdmin, adminServices\)/)
})

const ID='4b88d89a-b753-4b01-aaf8-5951a4b5ed08', DONO='d82ba12e-eca9-4dcd-a637-2c693bb245ab'
function banco(item) {
  const escritas=[]
  const db={ from: (t) => {
    let filtros=[], update=null
    const ver=()=>item && filtros.every(f=>f(item))
    const q={ select:()=>q, eq:(k,v)=>{filtros.push(x=>x[k]===v);return q}, not:(k,op,v)=>{filtros.push(x=>x[k]!==v);return q},
      update:(x)=>{update=x;return q}, maybeSingle:async()=>{if(!ver())return {data:null};if(update){escritas.push([t,update]);Object.assign(item,update)}return {data:{...item}}} }
    return q
  }}
  return {db,escritas}
}
const item=(extra={})=>({id:ID,owner_operator_id:DONO,approval_status:'approved',is_active:true,name:'Serviço teste',...extra})
const exec=(b,tipo,ativo,extra={})=>alterarAtivoServicoAgencia({id:ID,tipo,ativo,db:b.db,validarVeiculo:async()=>null,restrito:async()=>false,...extra})
test('serviço aprovado de agência pausa e volta preservando aprovação, dono e preço', async()=>{
  for (const [tipo,tabela] of [['passeio','tours'],['rota','transfer_routes'],['veiculo','vehicles']]) {
    const x=item({price_from_hint:123}),b=banco(x)
    assert.equal((await exec(b,tipo,false)).status,200)
    assert.equal(x.is_active,false)
    assert.equal((await exec(b,tipo,true)).status,200)
    assert.equal(x.is_active,true)
    assert.equal(x.approval_status,'approved');assert.equal(x.owner_operator_id,DONO);assert.equal(x.price_from_hint,123)
    assert.deepEqual(b.escritas,[[tabela,{is_active:false}],[tabela,{is_active:true}]])
  }
})
test('não ativa serviço pendente, recusado, arquivado ou sem agência nem contorna requisito de veículo/plano', async()=>{
  for(const x of [item({approval_status:'pending'}),item({approval_status:'rejected'}),item({approval_status:'archived'}),item({owner_operator_id:null})]) {
    const b=banco(x); assert.equal((await exec(b,'passeio',true)).status,409);assert.equal(b.escritas.length,0)
  }
  const b=banco(item({is_active:false,quote_only:true}))
  assert.equal((await exec(b,'passeio',true,{restrito:async()=>true})).status,409)
  assert.equal((await exec(b,'passeio',true,{validarVeiculo:async()=> 'Nenhum veículo aprovado'})).status,409)
  assert.equal((await exec(b,'passeio','true')).status,400)
  assert.equal(b.escritas.length,0)
})
