// Mensagem com link sai como TEXTO. Com botão, a Z-API respondia "ok" e a
// agência aprovada não recebia o link para criar a senha.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { avisarAcessoVendedor, avisarCadastroAgencia, notifyPasswordReset } from '../src/services/whatsapp.js';

const VARS = ['ZAPI_INSTANCE_ID', 'ZAPI_INSTANCE_TOKEN', 'ZAPI_CLIENT_TOKEN'];
async function comZapi(responder, fazer) {
  const antes = VARS.map((v) => process.env[v]), real = globalThis.fetch, calls = [];
  VARS.forEach((v) => { process.env[v] = 'teste'; });
  globalThis.fetch = async (url, o) => { calls.push({ url: String(url), corpo: JSON.parse(o.body) }); return responder(); };
  try { return { r: await fazer(), calls }; } finally {
    globalThis.fetch = real;
    VARS.forEach((v, i) => { if (antes[i] === undefined) delete process.env[v]; else process.env[v] = antes[i]; });
  }
}
const ok = () => new Response('{"zaapId":"a","messageId":"b"}', { status: 200 });
const cadastro = { agencia: 'Agência Exemplo', phone_e164: '+5588999990000' };

test('aprovação: o link de criar senha vai como texto, sozinho na linha', async () => {
  const { r, calls } = await comZapi(ok, () => avisarCadastroAgencia('aprovado', cadastro, { token: 'tok.en', dias: 7 }));
  assert.deepEqual(r, { sent: true });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/send-text$/);
  assert.equal(calls[0].corpo.phone, '5588999990000');
  assert.ok(calls[0].corpo.message.split('\n').some((l) => /^https:\/\/\S+\/criar-senha\?token=tok\.en$/.test(l)));
  assert.doesNotMatch(calls[0].corpo.message, /botão/i);
});

test('vendedor e senha nova seguem o mesmo caminho', async () => {
  for (const fazer of [() => avisarAcessoVendedor({ nome: 'Ana', phone: '+5588999990000', agencia: 'X', token: 't', dias: 7 }), () => notifyPasswordReset('+5588999990000', 't', { painel: true })]) {
    const { r, calls } = await comZapi(ok, fazer);
    assert.equal(r.sent, true);
    assert.deepEqual(calls.map((c) => c.url.split('/').pop()), ['send-text']);
    assert.match(calls[0].corpo.message, /\nhttps:\/\/\S+token=t(\n|$)/);
  }
});

test('Z-API recusou (status ou erro no corpo) ou caiu: não diz que enviou', async () => {
  for (const resp of [() => new Response('{"error":"x"}', { status: 400 }), () => new Response('{"error":"not connected"}', { status: 200 }), () => { throw new Error('rede'); }]) {
    for (const [tipo, x] of [['aprovado', { token: 't', dias: 7 }], ['correcao', {}], ['recebido', {}]]) {
      const { r } = await comZapi(resp, () => avisarCadastroAgencia(tipo, { ...cadastro, motivo: 'm' }, x));
      assert.deepEqual(r, { sent: false }, tipo);
    }
    const { r } = await comZapi(resp, () => notifyPasswordReset('+5588999990000', 't'));
    assert.deepEqual(r, { sent: false });
  }
});

test('nenhum aviso usa mais a mensagem com botão', () => {
  for (const f of ['whatsapp.js', 'couponBroadcast.js']) {
    const codigo = fs.readFileSync(new URL('../src/services/' + f, import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(codigo, /send-button|buttonActions/);
  }
});

test('Admin: se não chegou, envia do próprio WhatsApp', () => {
  const tela = fs.readFileSync(new URL('../../admin/src/pages/Cadastros.jsx', import.meta.url), 'utf8');
  assert.equal(tela.match(/<PeloMeuWhatsApp /g).length, 2);
  assert.doesNotMatch(tela, /Ela recebeu no WhatsApp/);
});
