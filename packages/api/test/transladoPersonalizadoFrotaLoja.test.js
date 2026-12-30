import test from 'node:test';
import assert from 'node:assert/strict';
import { veiculosParaTransladoPersonalizado } from '../../turista/src/lib/transporte.js';
import { abrirLoja, veiculosDaLoja } from '../../turista/src/lib/lojaAberta.js';
import { readFileSync } from 'node:fs';

const v = (id, modal, extra = {}) => ({ id, modal, is_active: true, is_transfer_allowed: true, is_transport: true, ...extra });
const helicoptero = v('own-heli', 'aereo');
const heliOptIn = v('global-heli', 'aereo', { requires_opt_in: true });
const carro = v('carro', 'terrestre');
const barco = v('barco', 'aquatico');
const lista = [helicoptero, heliOptIn, carro, barco, v('inativo', 'aereo', {is_active:false}), v('sem-transfer', 'aereo', {is_transfer_allowed:false}), v('extra', 'terrestre', {is_transport:false})];

test('Frisonfly: cotação personalizada mostra próprio helicóptero e somente frota autorizada', () => {
  abrirLoja({id:'frisonfly', veiculosFora:new Set(['global-heli','carro','barco'])});
  try { assert.deepEqual(veiculosParaTransladoPersonalizado(veiculosDaLoja(lista), true).map(x=>x.id), ['own-heli']); }
  finally { abrirLoja(null); }
});
test('loja que liberou helicóptero do catálogo também pode cotá-lo', () => {
  abrirLoja({id:'frisonfly', veiculosFora:new Set(['carro','barco'])});
  try { assert.deepEqual(veiculosParaTransladoPersonalizado(veiculosDaLoja(lista), true).map(x=>x.id), ['own-heli','global-heli']); }
  finally { abrirLoja(null); }
});
test('site Turiva preserva translado personalizado terrestre e separa extras', () => {
  assert.deepEqual(veiculosParaTransladoPersonalizado(lista).map(x=>x.id), ['carro']);
});
test('loja aquática respeita sua frota e não lista inativos ou extras como transporte', () => {
  abrirLoja({id:'nautica', veiculosFora:new Set(['own-heli','global-heli','carro'])});
  try { assert.deepEqual(veiculosParaTransladoPersonalizado(veiculosDaLoja(lista), true).map(x=>x.id), ['barco']); }
  finally { abrirLoja(null); }
});
test('desktop e celular usam o componente e o catálogo separados por loja', () => {
  const ler = nome => readFileSync(new URL('../../turista/src/'+nome, import.meta.url),'utf8');
  for (const p of ['pages/Transfers.jsx','pages/TransfersDesktop.jsx']) assert.match(ler(p), /<OpcoesCotacaoTranslado opcoes=\{opcoesCotacao\}/);
  const hook = ler('components/OpcoesCotacaoTranslado.jsx');
  assert.match(hook, /veiculosParaTransladoPersonalizado\(lista\(adicionais.data\), !!loja\)/);
  assert.match(hook, /\['transfer-quote-catalog', loja\?\.id \|\| null, regionId \|\| null\]/);
});
