import test from 'node:test';
import assert from 'node:assert/strict';
import {validarAgendaDoSinal as validar} from '../src/services/agendaSinalHml.js';
const b='b',now=()=>0,ate=new Date(2160000).toISOString();
const base={now,bookingId:b,buyerId:'u',metodo:'pix'};
test('Pix só abre se agenda proteger a reserva certa por 36 minutos',async()=>{
  const f=(x)=>validar({...base,lerAgenda:async(id,titular)=>{assert.deepEqual([id,titular],['b','u']);return x}});
  assert.equal((await f({estado:'protegida',booking_id:b,protegida_ate:ate})).agendaAteMs,2160000);
  for(const x of [{estado:'indisponivel'},{estado:'protegida',booking_id:'outro',protegida_ate:ate},{estado:'protegida',booking_id:b,protegida_ate:new Date(2159999).toISOString()}]) await assert.rejects(f(x));
});
test('sem consulta, nem cartão abre',async()=>await assert.rejects(validar({...base,metodo:'credit_card',lerAgenda:async()=>{throw Error('banco indisponível')}})));
