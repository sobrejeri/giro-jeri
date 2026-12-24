import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { linkWhatsapp, pedidosPendentes, podeAprovar } from '../../admin/src/lib/pedidosCancelamento.js';

const ler = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

test('a Visão geral lista só os pedidos sem decisão, do serviço mais próximo ao mais distante', () => {
  const lista = [
    { id: 'longe', pedido: '2026-01-01T10:00:00Z', data: '2026-02-20' },
    { id: 'sem-pedido', data: '2026-01-05' },
    { id: 'recusado', pedido: '2026-01-01T10:00:00Z', decisao: 'recusar', data: '2026-01-06' },
    { id: 'cancelada', pedido: '2026-01-01T10:00:00Z', cancelada: true, data: '2026-01-06' },
    { id: 'perto', pedido: '2026-01-02T10:00:00Z', data: '2026-01-10' },
  ];
  assert.deepEqual(pedidosPendentes(lista).map((x) => x.id), ['perto', 'longe']);
  assert.deepEqual(pedidosPendentes(undefined), []);
});

test('serviço iniciado ou com saldo recebido só pode ser recusado', () => {
  assert.equal(podeAprovar({ iniciado: false, recebido: null }), true);
  assert.equal(podeAprovar({ iniciado: true }), false);
  assert.equal(podeAprovar({ recebido: '2026-01-01T10:00:00Z' }), false);
});

test('o WhatsApp do cliente respeita o código do país', () => {
  assert.match(linkWhatsapp('(88) 90000-0000', 'GJ1'), /wa\.me\/5588900000000\?/);
  assert.match(linkWhatsapp('+5588900000000', 'GJ1'), /wa\.me\/5588900000000\?/);
  assert.match(linkWhatsapp('+1 555 000 0000', 'GJ1'), /wa\.me\/15550000000\?/);
  assert.equal(linkWhatsapp('', 'GJ1'), null);
});

test('a tela avisa que o sinal não volta sozinho e o sino leva até ela', () => {
  const tela = ler('../../admin/src/components/PedidosCancelamento.jsx');
  assert.match(tela, /não é devolvido automaticamente/);
  assert.match(tela, /decidirSinal\(item\.id, \{ acao, conferido: true \}\)/);
  assert.match(ler('../../admin/src/components/NotificationBell.jsx'), /booking_cancel_request: '\/dashboard#pedidos-cancelamento'/);
});
