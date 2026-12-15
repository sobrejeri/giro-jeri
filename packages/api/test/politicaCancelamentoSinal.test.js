import test from 'node:test';
import assert from 'node:assert/strict';
import { avaliarCancelamentoSinal } from '../src/services/politicaCancelamentoSinal.js';
const avaliar=d=>avaliarCancelamentoSinal(d,{ambiente:'ensaio_descartavel'});
const dados=()=>({
 reserva:{id:'reserva-teste',sinalCentavos:100,saldoCentavos:567,politicaAceita:'teste-v1',statusExecucao:'aguardando_inicio',
  saldoPresencialRegistrado:false,contratadoEm:'2026-12-14T10:00:00-03:00',inicioEm:'2026-12-16T10:00:00-03:00'},
 pedido:{reservaId:'reserva-teste',solicitadoEm:'2026-12-15T13:00:00Z'},
 prova:{reservaId:'reserva-teste',estado:'confirmado',moeda:'BRL',valorCentavos:100,estornadoCentavos:0},
 politica:{versao:'teste-v1',antecedenciaMinutos:1440,publicadaEm:'2026-12-13T10:00:00-03:00'}
});
test('limite inclusivo da política de teste, devolução só do sinal e nunca automática',()=>{
 assert.deepEqual(avaliar(dados()),{estado:'elegivel_sinal_integral',valorCentavos:100,versao:'teste-v1',
  incluiSaldoPresencial:false,estornoAutorizado:false});
});
for(const [nome,campo,alteracao,motivo] of [
 ['um segundo depois','pedido',{solicitadoEm:'2026-12-15T13:00:01Z'},'fora_do_prazo_configurado'],
 ['abertura sem fuso','pedido',{solicitadoEm:'2026-12-15T13:00:00'},'conferir_horarios'],
 ['horário no começo do serviço','pedido',{solicitadoEm:'2026-12-16T10:00:00-03:00'},'conferir_horarios'],
 ['política alterada','politica',{versao:'outra'},'conferir_politica'],
 ['política publicada depois','politica',{publicadaEm:'2026-12-14T10:00:01-03:00'},'conferir_politica'],
 ['sem prazo','politica',{antecedenciaMinutos:null},'conferir_politica'],
 ['viagem começou','reserva',{iniciadoEm:'2026-12-16T10:00:00-03:00'},'conferir_execucao'],
 ['saldo presencial registrado','reserva',{saldoPresencialRegistrado:true},'conferir_execucao'],
 ['outra cobrança','prova',{reservaId:'outra'},'vinculo_nao_confirmado'],
 ['sinal parcialmente devolvido','prova',{estornadoCentavos:1},'conferir_pagamento'],
 ['cobrança pelo total','prova',{valorCentavos:667},'conferir_pagamento']
]) test(nome,()=>{
 const d=dados();Object.assign(d[campo],alteracao);
 assert.deepEqual(avaliar(d),{estado:'revisao_manual',motivo,estornoAutorizado:false});
});

test('lançamento começa em revisão manual, mesmo com política, prazo e sinal válidos',()=>{
 const esperado={estado:'revisao_manual',motivo:'revisao_manual_inicial',estornoAutorizado:false};
 assert.deepEqual(avaliarCancelamentoSinal(dados()),esperado);
 assert.deepEqual(avaliarCancelamentoSinal({...dados(),ambiente:'ensaio_descartavel'}),esperado);
 assert.deepEqual(avaliarCancelamentoSinal(dados(),{ambiente:'producao'}),esperado);
});
