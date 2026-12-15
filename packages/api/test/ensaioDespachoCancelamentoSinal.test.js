import test from 'node:test';
import assert from 'node:assert/strict';
import {abrirEnsaio, aplicarEnsaio} from '../src/services/ensaioDespachoCancelamentoSinal.js';
const reserva=(pago=100)=>abrirEnsaio({total:667,sinal:100,pago,agendaAte:390,embarqueEm:1000},true);
const acao=(s,tipo,extra={})=>aplicarEnsaio(s,{versao:s.versao,agora:200,tipo,...extra});
const cancela={politicaDefinida:true,antecedenciaMs:800,tentativa:'ficticia-1'};
test('exige cenário explicitamente simulado',()=>assert.throws(()=>abrirEnsaio({},false)));
test('só despacha sinal confirmado com agenda conferida e vigente',()=>{
  assert.equal(acao(reserva(null),'despachar',{agendaConferida:true}).codigo,'despacho_bloqueado');
  assert.equal(acao(reserva(),'despachar',{agendaConferida:false}).codigo,'despacho_bloqueado');
  assert.equal(acao(reserva(),'despachar',{agendaConferida:true,agora:390}).codigo,'despacho_bloqueado');
  const r=acao(reserva(),'despachar',{agendaConferida:true});
  assert.equal(r.codigo,'despacho_simulado'); assert.equal(r.estado.saldoPresencial,567);
});
test('cancelamento sem política ou fora do prazo encaminha à revisão sem estorno ou retenção automática',()=>{
  const s=reserva();
  for(const cmd of [{},{...cancela,agora:201},{...cancela,agora:1000}]){
    const r=acao(s,'cancelar',cmd);assert.equal(r.codigo,'revisao_humana');assert.equal(r.estado,s);
  }
});
test('Pix inconclusivo não libera reserva; confirmação de encerramento permite cancelar sem estorno',()=>{
  const s=reserva(null);
  assert.equal(acao(s,'cancelar',{gateway:'pendente'}).estado,s);
  const r=acao(s,'cancelar',{gateway:'encerrado_sem_pagamento'});
  assert.equal(r.estado.situacao,'cancelada_sem_pagamento');assert.equal(r.estado.estornado,0);
});
test('conflito: cancelamento iniciado primeiro bloqueia despacho; despacho primeiro impede estorno automático',()=>{
  const s=reserva();
  const c=acao(s,'cancelar',cancela).estado;
  assert.equal(acao(c,'despachar',{agendaConferida:true,versao:0}).codigo,'reler_estado');
  assert.equal(acao(c,'despachar',{agendaConferida:true}).codigo,'despacho_bloqueado');
  const d=acao(s,'despachar',{agendaConferida:true}).estado;
  assert.equal(acao(d,'cancelar',cancela).codigo,'revisao_humana');
});
test('falha ou resposta indeterminada mantém tentativa original sem duplicar',()=>{
  const s=acao(reserva(),'cancelar',cancela).estado;
  const r=acao(s,'conciliar_estorno',{gateway:'inconclusivo',tentativa:'ficticia-1',valor:100});
  assert.equal(r.estado,s);assert.equal(r.estado.refundAttempt,'ficticia-1');assert.equal(r.estado.estornado,0);
  assert.equal(acao(s,'cancelar',{...cancela,tentativa:'outra'}).estado,s);
});
test('concilia apenas a tentativa e o valor exatos do sinal, uma vez só',()=>{
  const s=acao(reserva(),'cancelar',cancela).estado;
  const provar={gateway:'confirmado',tentativa:'ficticia-1',valor:100};
  for(const variante of [{...provar,valor:667},{...provar,tentativa:'outra'}])assert.equal(acao(s,'conciliar_estorno',variante).estado,s);
  const ok=acao(s,'conciliar_estorno',provar);
  assert.equal(ok.estado.estornado,100);assert.equal(ok.estado.saldoPresencial,567);
  assert.equal(acao(ok.estado,'conciliar_estorno',provar).estado,ok.estado);
});
