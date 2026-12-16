import test from 'node:test'
import assert from 'node:assert/strict'
import { prepararCotacaoIdaVolta as preparar, conferirCotacaoIdaVolta as conferir } from '../src/lib/cotacaoIdaVolta.js'

const ida={route_id:'rota-exemplo',service_date:'2026-12-20',service_time:'10:00',people_count:4,special_notes:'Preferência de veículo'}
const volta={data:'2026-12-20',hora:'11:00'}
test('o trecho avulso e personalizado ficam intactos', () => {
  assert.strictEqual(preparar(ida,null,new Map()),ida)
  const custom={...ida,route_id:undefined}
  assert.strictEqual(preparar(custom,null,new Map()),custom)
})
test('agrupa os dois trechos e preserva informações e chave na nova tentativa', () => {
  const chaves=new Map()
  const gerar=()=>String(chaves.size+1)
  const req=preparar(ida,volta,chaves,gerar)
  assert.deepEqual(req,{...ida,volta_data:volta.data,volta_hora:volta.hora,chave_grupo:'1'})
  assert.equal(preparar(ida,{...volta,hora:'12:00'},chaves,gerar).chave_grupo,'2')
  assert.deepEqual(preparar(ida,volta,chaves,gerar),req)
})
test('não envia datas incompatíveis e só reconhece resposta com os dois trechos', () => {
  assert.throws(()=>preparar(ida,{...volta,hora:'10:00'},new Map()))
  assert.throws(()=>preparar(ida,{...volta,hora:'99:00'},new Map()))
  const req=preparar(ida,volta,new Map(),()=> 'chave')
  assert.throws(()=>conferir(req,{group_id:'grupo',ida:{id:'ida'}}))
  assert.doesNotThrow(()=>conferir(req,{group_id:'grupo',ida:{id:'ida'},volta:{id:'volta'}}))
})
