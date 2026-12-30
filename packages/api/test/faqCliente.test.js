import { test } from 'node:test';
import assert from 'node:assert/strict';
import { responderFAQCliente } from '../src/services/faqCliente.js';
import { montarCatalogo } from '../src/services/assistenteCliente.js';
import { criarOrcamentoGroq } from '../src/services/ajudaChat.js';
import { privacidadeChat } from '../../shared/chatPrivacidade.js';

const catalogo = montarCatalogo([
 { id:'leste', name:'Litoral Leste Tradicional', regions:{name:'Jeri'}, is_private_enabled:true, from_price:420 },
 { id:'voo', name:'Vôo Panorâmico - Litoral Leste', quote_only:true, from_price:500 },
 { id:'oeste', name:'Litoral Oeste – Tatajuba', is_private_enabled:true, from_price:600 },
], [
 { id:'ida', origin_name:'Aeroporto de Fortaleza', destination_name:'Jericoacoara', from_price:700 },
 { id:'volta', origin_name:'Jericoacoara', destination_name:'Fortaleza', from_price:800 },
 { id:'prea', origin_name:'Fortaleza', destination_name:'Praia do Preá', quote_only:true, default_price:500 },
 { id:'jjd', origin_name:'Aeroporto de Jericoacoara (JJD)', destination_name:'Vila de Jericoacoara', from_price:120 },
]);
test('FAQ exato retorna cartões do catálogo sem inventar preços ou inverter o trecho',async()=>{
  let lidas=0; const ler=async()=>{lidas++;return catalogo};
  const ida=await responderFAQCliente('Tem transfer Fortaleza para Jericoacoara?',ler);
  assert.deepEqual(ida.extras.cartoes.map(c=>[c.id,c.preco]),[['ida',700]]);
  const prea=await responderFAQCliente('Tem transfer Fortaleza para Preá?',ler);
  assert.deepEqual(prea.extras.cartoes.map(c=>[c.id,c.preco]),[['prea',null]]);
  const a=await responderFAQCliente('Tem transfer do aeroporto de Jeri para a vila?',ler);
  assert.deepEqual(a.extras.cartoes.map(c=>c.id),['jjd']);
  const l=await responderFAQCliente('Como funciona o passeio Lado Leste?',ler);
  assert.deepEqual(l.extras.cartoes.map(c=>c.id),['leste']);
  const v=await responderFAQCliente('Tem passeio de helicóptero?',ler);
  assert.deepEqual(v.extras.cartoes.map(c=>[c.id,c.preco]),[['voo',null]]);
  assert.equal(lidas,5);
  const geral=await responderFAQCliente('O que é Taxa de Reserva?',ler);assert.deepEqual(geral.extras.cartoes,[]);assert.equal(lidas,5);
  assert.equal(await responderFAQCliente('Quanto custa um roteiro muito diferente?',ler),null);assert.equal(lidas,5);
});
test('falha do catálogo devolve FAQ e link, sem preços e sem chamada de IA',async()=>{
 const r=await responderFAQCliente('Tem transfer Fortaleza para Jericoacoara?', async()=>{throw new Error('banco')});
 assert.match(r.texto,/\/transfers/);assert.deepEqual(r.extras.cartoes,[]);
});
test('os quatro atalhos em pt/en/es respondem localmente; reserva tem quatro passos sem catálogo',async()=>{
 let leu=0;const ler=async()=>{leu++;return catalogo};
 for(const q of ['Como funciona a reserva e o pagamento do sinal?','How do booking and the deposit work?','¿Cómo funcionan la reserva y el pago de la seña?']){
  const r=await responderFAQCliente(q,ler);assert.equal(r.texto.match(/^\d\./gm).length,4);assert.match(r.texto,/porcentagem do total|percentage of the total|porcentaje del total/);
 }
 assert.equal(leu,0);
 for(const q of ['É a minha primeira vez em Jericoacoara. Que passeio vocês indicam?',"It's my first time in Jericoacoara. Which tour do you recommend?",'Es mi primera vez en Jericoacoara. ¿Qué paseo recomiendan?']){
  const r=await responderFAQCliente(q,ler);assert.deepEqual(r.extras.cartoes.map(c=>c.id),['leste','oeste']);
 }
 for(const q of ['Como chego a Jericoacoara? Que translados vocês têm?','How do I get to Jericoacoara? Which transfers do you offer?','¿Cómo llego a Jericoacoara? ¿Qué traslados tienen?']){
  const r=await responderFAQCliente(q,ler);assert.deepEqual(r.extras.cartoes.map(c=>c.id),['ida','jjd']);
 }
 for(const q of ['O que vale a pena conhecer em Jericoacoara e na região?','What is worth seeing in Jericoacoara and the surrounding area?','¿Qué vale la pena conocer en Jericoacoara y alrededores?']){
  const r=await responderFAQCliente(q,ler);assert.match(r.texto,/\/jericoacoara/);
 }
 assert.equal(leu,6);
});
test('turista usa no máximo 60/dia e 6/min preservando capacidade para painel',()=>{
 let agora=0;const o=criarOrcamentoGroq({agora:()=>agora,env:{}});
 for(let i=0;i<10;i++){
  for(let k=0;k<6;k++)assert.equal(o.reservar('assistente'),null);
  assert.equal(o.reservar('assistente'),i===9?'dia':'cheio');
  for(let k=0;k<4;k++)assert.equal(o.reservar('ajuda'),null);
  agora+=60001;
 }
 assert.equal(o.reservar('ajuda'),'dia');assert.equal(o.reservar('assistente'),'dia');
 agora+=86400001;assert.equal(o.reservar('assistente'),null);
});
test('privacidade nos três idiomas, sem prometer ZDR já ativado',()=>{
 for(const lang of ['pt','en','es']){
  const p=privacidadeChat(lang);assert.equal(p.corpo.length,4);assert.match(p.corpo.join(' '),/Groq/);assert.match(p.corpo.join(' '),/30/);assert.ok(p.link && p.aviso && p.avisoCurto);
 }
});
