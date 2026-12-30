import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const ler = p => readFileSync(new URL(p, import.meta.url),'utf8');
test('aviso ocupa catálogo e detalhe públicos enquanto pausado sem desmontar reservas antigas',()=>{
 const app=ler('../../turista/src/App.jsx');
 assert.match(app,/path="estacionamento" element=\{<SeTem tela="vagas"><EstacionamentoDisponibilidade><Estacionamento \/><\/EstacionamentoDisponibilidade>/);
 assert.match(app,/path="estacionamento\/:id"\s+element=\{<EstacionamentoDisponibilidade><EstacionamentoDetalhe \/><\/EstacionamentoDisponibilidade>/);
 assert.match(app,/path="estacionamento\/reserva\/:id" element=\{<PrivateRoute><EstacionamentoReserva/);
 const tela=ler('../../turista/src/components/EstacionamentoDisponibilidade.jsx');
 assert.match(tela,/if \(!isError && data\?\.parking_paused === false\) return children/);
 assert.match(tela,/estacionamentoPg.wait.heading/);
 assert.doesNotMatch(tela,/parkingLots|parkingQuote|parkingReservation/);
});
test('configuração pública segue mesma pausa de novas reservas no servidor e aviso tem três idiomas',()=>{
 const settings=ler('../src/routes/settings.js'),parking=ler('../src/routes/parking.js');
 assert.match(settings,/map.parking_paused = process.env.TURIVA_PARKING_PAUSED === 'true'/);
 assert.match(parking,/if\(process.env.TURIVA_PARKING_PAUSED==='true'\)/);
 for(const lang of ['pt','en','es']){
  const s=JSON.parse(ler('../../turista/src/i18n/locales/'+lang+'.json'));
  for(const k of ['title','badge','heading','message','tours','transfers'])assert.ok(s.estacionamentoPg.wait[k]);
 }
});
