// Regressões de preço autoritativo por ROTA × VEÍCULO (sem gateway e sem banco).
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { calcularSubtotalVeiculosTransfer, mapaDePrecosDaRota } from '../src/services/transferRoutePricing.js'

const A='aaaaaaaa-1111-4444-8888-000000000001'
const B='bbbbbbbb-2222-4444-8888-000000000002'
const R='cccccccc-3333-4444-8888-000000000003'
const REGION='dddddddd-4444-4444-8888-000000000004'
const transfer = (id, quantity = 1) => ({ vehicleId:id, quantity })
const defaults = [
  { id:A, name:'Jardineira', seat_capacity:12, modal:'terrestre', is_transport:true, is_active:true, is_transfer_allowed:true, requires_opt_in:false },
  { id:B, name:'Hilux 4x4', seat_capacity:5, modal:'terrestre', is_transport:true, is_active:true, is_transfer_allowed:true, requires_opt_in:false },
]
function banco({rules=[],route={id:R,default_price:300,is_active:true,transfers:{modal:'terrestre'}},vehicles=defaults}={}) {
  const tables={transfer_routes:route?[route]:[],vehicle_pricing_rules:rules,vehicles}
  return {from(name){
    assert.ok(name in tables,'tabela inesperada '+name)
    const filters=[]
    const q={
      select:()=>q,
      eq:(field,v)=>{filters.push(x=>x[field]===v);return q},
      in:(field,arr)=>{filters.push(x=>arr.includes(x[field]));return q},
      maybeSingle:async()=>({data:tables[name].find(x=>filters.every(fn=>fn(x)))||null,error:null}),
      then:(ok,fail)=>Promise.resolve({data:tables[name].filter(x=>filters.every(fn=>fn(x))),error:null}).then(ok,fail),
    }
    return q
  }}
}
const precificar=(b,vehicles)=>calcularSubtotalVeiculosTransfer(b,{routeId:R,regionId:REGION,vehicles})
const rate=(vehicle_id,base_price,extras={})=>({vehicle_id,base_price,is_active:true,region_id:null,service_type:'transfer',service_id:R,...extras})

test('rota antiga sem matriz mantém preço de referência por veículo, até cadastrar individuais',async()=>{
  const got=await precificar(banco(),[transfer(A),transfer(B)])
  assert.equal(got.subtotal,600)
  assert.equal(got.priceMode,'legacy_route_default')
  assert.deepEqual(got.details.map(x=>x.unitPrice),[300,300])
})

test('Jardineira R$300 + Hilux R$450 ×2 = R$1.200 na MESMA rota',async()=>{
  const got=await precificar(banco({rules:[rate(A,300),rate(B,450)]}),[transfer(A),transfer(B,2)])
  assert.equal(got.subtotal,1200)
  assert.equal(got.priceMode,'per_vehicle_route')
  assert.deepEqual(got.details.map(x=>[x.vehicleName,x.quantity,x.unitPrice,x.totalPrice]),[
    ['Jardineira',1,300,300],['Hilux 4x4',2,450,900],
  ])
})

test('preços de outra rota não são carregados como se fossem da rota atual',async()=>{
  const got=await precificar(banco({rules:[]}),[transfer(B)])
  assert.equal(got.subtotal,300)
})

test('a presença de matriz bloqueia veículo não cadastrado para a rota',async()=>{
  await assert.rejects(
    precificar(banco({rules:[rate(A,300)]}),[transfer(B)]),
    x=>x.status===400&&/não possui preço/.test(x.message),
  )
})

test('não permite veículo inativo, de outro modal ou não liberado para transfer',async()=>{
  for(const patch of [{is_active:false},{modal:'aereo'},{is_transfer_allowed:false},{is_transport:false}]){
    const b=banco({vehicles:[{...defaults[0],...patch},defaults[1]]})
    await assert.rejects(precificar(b,[transfer(A)]),x=>x.status===400&&/indisponível/.test(x.message))
  }
})

test('sem matriz, veículo restrito requer regra própria; com matriz autoriza',async()=>{
  const helicopter={...defaults[0],modal:'aereo',requires_opt_in:true}
  await assert.rejects(precificar(banco({vehicles:[helicopter]}),[transfer(A)]),x=>x.status===400)
  const route={id:R,default_price:300,is_active:true,transfers:{modal:'aereo'}}
  const got=await precificar(banco({route,vehicles:[helicopter],rules:[rate(A,3000)]}),[transfer(A)])
  assert.equal(got.subtotal,3000)
})

test('quantidade zero, fracionária, muito alta ou veículo repetido são recusados',async()=>{
  for(const input of [[],[transfer(A,0)],[transfer(A,1.2)],[transfer(A,21)],[transfer(A),transfer(A)]]){
    await assert.rejects(precificar(banco(),input),x=>x.status===400)
  }
})

test('rota inexistente ou inativa não vende',async()=>{
  await assert.rejects(precificar(banco({route:null}),[transfer(A)]),x=>x.status===404)
  await assert.rejects(precificar(banco({route:{id:R,is_active:false}}),[transfer(A)]),x=>x.status===404)
})

test('regra do município tem prioridade sobre regra global, independentemente da ordem',()=>{
  const map=mapaDePrecosDaRota([rate(A,320),rate(A,390,{region_id:REGION}),rate(B,470,{region_id:null})],REGION)
  assert.equal(map.get(A),390)
  assert.equal(map.get(B),470)
})

test('contrato: pagamento, reservas, carros, carrinho e editor usam preços da rota',()=>{
  const ler=(p)=>fs.readFileSync(new URL(p,import.meta.url),'utf8')
  const payment=ler('../src/routes/payments.js')
  const booking=ler('../src/routes/bookings.js')
  const route=ler('../src/routes/transfers.js')
  const cart=ler('../../turista/src/pages/CartPage.jsx')
  const page=ler('../../turista/src/pages/Transfers.jsx')
  const desktop=ler('../../turista/src/pages/TransfersDesktop.jsx')
  const admin=ler('../../admin/src/pages/Catalogo.jsx')
  const adminRoutes=ler('../src/routes/admin.js')
  assert.match(payment,/calcularSubtotalVeiculosTransfer\(supabase/)
  assert.doesNotMatch(payment,/Number\(route\.default_price\) \* vehicleCount/)
  assert.match(booking,/vehicles:\s+body\.vehicles \|\| \[\]/)
  assert.match(route,/mapaDePrecosDaRota\(/)
  assert.match(route,/base_price: Number\(rota\.default_price\)/)
  assert.match(cart,/price: isTransfer \? src\.price/)
  assert.match(page,/Number\(vehicle\.base_price \?\? unitPrice \?\? 0\)/)
  assert.match(desktop,/Number\(vehicle\.base_price \?\? unitPrice \?\? 0\)/)
  assert.match(admin,/Preço por veículo nesta rota/)
  assert.match(admin,/service_type: 'transfer', service_id: routeModal\.id/)
  assert.match(adminRoutes,/const serviceType = req\.query\.service_type \|\| 'tour'/)
})

test('prévia Jeri → Jijoca: R$ 200 por veículo sem alterar o preço-base antigo nem outros trechos',async()=>{
  const jj='850a3dfe-4e22-4281-b33e-001affa6178f'
  const reverse='835496e7-091d-417c-a04d-75107969af33'
  const route={id:jj,default_price:250,is_active:true,transfers:{modal:'terrestre'}}
  const rules=[rate(A,200,{service_id:jj,region_id:REGION}),rate(B,200,{service_id:jj,region_id:REGION})]
  const selected=[transfer(A),transfer(B)]
  const baseline=await calcularSubtotalVeiculosTransfer(banco({route}),{routeId:jj,regionId:REGION,vehicles:selected})
  assert.deepEqual(baseline.details.map(x=>x.unitPrice),[250,250])
  const proposal=await calcularSubtotalVeiculosTransfer(banco({route,rules}),{routeId:jj,regionId:REGION,vehicles:selected})
  assert.deepEqual(proposal.details.map(x=>x.unitPrice),[200,200])
  assert.equal(proposal.subtotal,400)
  assert.equal(proposal.priceMode,'per_vehicle_route')
  const unaffected=await calcularSubtotalVeiculosTransfer(banco({route:{...route,id:reverse},rules}),{routeId:reverse,regionId:REGION,vehicles:selected})
  assert.equal(unaffected.priceMode,'legacy_route_default')
})
