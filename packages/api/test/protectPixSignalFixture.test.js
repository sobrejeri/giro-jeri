import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {isPrivateOperatorFixture,protectPixSignalFixture} from '../src/services/homologationBookings.js';
const uuid=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const [atual,anterior,outro,outroPiloto]=[1,2,3,4].map(uuid);
const env={TURIVA_SINAL_REAL_HOMOLOGATION_BOOKING_ID:atual,TURIVA_SINAL_REAL_ARCHIVED_HOMOLOGATION_BOOKING_ID:anterior,TURIVA_HOMOLOGATION_BOOKING_IDS:outroPiloto};
function aciona(id,body={},config=env){
 let next=0;const res={set(k,v){this[k]=v;return this},status(v){this.http=v;return this},json(v){this.body=v;return this}};
 protectPixSignalFixture(config)({params:{id},body},res,()=>next++);
 return {next,res};
}
test('pilotos atual e arquivado não chegam à mutação do fluxo comum',()=>{
 for(const id of [atual,anterior]){
  const r=aciona(id);
  assert.equal(r.next,0);assert.equal(r.res.http,409);
  assert.equal(r.res['Cache-Control'],'private, no-store');
 }
});
test('reserva comum e outro piloto não recebem a trava específica do sinal',()=>{
 for(const id of [outro,outroPiloto]){
  const r=aciona(id,{id:atual,booking_id:atual,is_pilot:true});
  assert.equal(r.next,1);assert.equal(r.res.http,undefined);
 }
 assert.equal(isPrivateOperatorFixture(outroPiloto,env),true);
 assert.equal(aciona(atual,{},{}).next,1);
});
test('checagem está antes da mutação e depois da autenticação nas duas rotas',()=>{
 const ler=nome=>readFileSync(new URL('../src/routes/'+nome+'.js',import.meta.url),'utf8');
 assert.match(ler('bookings'),/router\.post\('\/:id\/cancel', authenticate, protectPixSignalFixture\(\), async/);
 assert.match(ler('admin'),/router\.post\('\/bookings\/:id\/force-complete', requireAdmin, protectPixSignalFixture\(\), async/);
});
