import test from 'node:test'
import assert from 'node:assert/strict'
import { parkingAvailability } from '../../turista/src/lib/parkingAvailability.js'
const quote = (disponivel, capacity_scope) => ({ disponibilidade: { disponivel }, capacity_scope })

test('estacionamento: aplica a cota do veículo selecionado, não a primeira cotação', () => {
  assert.deepEqual(parkingAvailability({carro:quote(4,'vehicle_type'),moto:quote(0,'vehicle_type')},{moto:1}),
    {state:'shortage',type:'moto',available:0})
  assert.deepEqual(parkingAvailability({carro:quote(0,'vehicle_type'),moto:quote(2,'vehicle_type')},{moto:1}),
    {state:'available'})
  assert.deepEqual(parkingAvailability({carro:quote(1,'vehicle_type'),moto:quote(1,'vehicle_type')},{carro:1,moto:1}),
    {state:'available'})
})

test('estacionamento: vagas compartilhadas usam a soma, inclusive com resposta antiga', () => {
  const shared={carro:quote(2,'lot'),moto:quote(2,'lot')}
  assert.deepEqual(parkingAvailability(shared,{carro:1,moto:2}),{state:'shortage',available:2})
  assert.deepEqual(parkingAvailability(shared,{carro:1,moto:1}),{state:'available'})
  assert.deepEqual(parkingAvailability({carro:quote(1),moto:quote(1)},{carro:1,moto:1}),
    {state:'shortage',available:1})
  assert.deepEqual(parkingAvailability({carro:quote(2,'vehicle_type'),moto:quote(2,'lot')},{carro:2,moto:1}),
    {state:'shortage',available:2})
})

test('estacionamento: não trata cota ausente ou malformada como disponibilidade', () => {
  for (const invalid of [null, '1', -1, 1.5]) {
    assert.deepEqual(parkingAvailability({moto:quote(invalid,'vehicle_type')},{moto:1}),{state:'unknown'})
  }
  assert.deepEqual(parkingAvailability({carro:quote(4)},{moto:1}),{state:'unknown'})
})
