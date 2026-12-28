// Destaques do perfil: de quem são e o que abre ao tocar.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { agenciasDoFeed, capaDoDestaque, destaqueDaTuriva, itensDoDestaque } from '../../turista/src/lib/destaques.js';

const ler = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const foto = (id, x = {}) => ({ id, media_url: `https://example.test/${id}.jpg`, media_type: 'image', ...x });

test('destaque com fotos abre as fotos, na ordem', () => {
  assert.deepEqual(itensDoDestaque({ id: 'd', cover_image_url: 'c.jpg', stories: [foto('a'), foto('b')] }).map((i) => i.id), ['a', 'b']);
});

test('destaque só com a capa abre a capa, que não pode ser excluída como item', () => {
  const [item, ...resto] = itensDoDestaque({ id: 'd', cover_image_url: 'c.jpg', stories: [] });
  assert.equal(resto.length, 0);
  assert.deepEqual([item.media_url, item.media_type, item.soCapa], ['c.jpg', 'image', true]);
});

test('sem foto e sem capa não há o que abrir', () => {
  assert.deepEqual(itensDoDestaque({ id: 'd', stories: [{ id: 'x', media_url: null }] }), []);
  assert.deepEqual(itensDoDestaque(undefined), []);
});

test('círculo sem capa usa a primeira foto, nunca um vídeo', () => {
  assert.equal(capaDoDestaque({ stories: [foto('v', { media_type: 'video' }), foto('a')] }), foto('a').media_url);
  assert.equal(capaDoDestaque({ stories: [foto('v', { media_type: 'video' })] }), null);
});

test('de quem é: vale o que o servidor diz; sem isso, o autor das publicações', () => {
  const agencias = agenciasDoFeed([{ author_type: 'operator', created_by_user_id: 'ag' }, { author_type: 'admin', created_by_user_id: 'adm' }, { created_by_user_id: 'x' }]);
  assert.deepEqual([...agencias], ['ag']);
  assert.equal(destaqueDaTuriva({ created_by_user_id: 'ag' }, agencias), false);
  assert.equal(destaqueDaTuriva({ created_by_user_id: 'adm' }, agencias), true);
  assert.equal(destaqueDaTuriva({ created_by_user_id: null }, agencias), true);
  assert.equal(destaqueDaTuriva({ da_turiva: false, created_by_user_id: 'adm' }, agencias), false);
  assert.equal(destaqueDaTuriva({ da_turiva: true, created_by_user_id: 'ag' }, agencias), true);
});

test('o perfil da agência mostra os destaques dela, sem botão de publicar', () => {
  assert.match(ler('../../turista/src/pages/PerfilOperador.jsx'), /<Stories owner=\{op\.id\} canManage=\{false\}/);
});

test('story da Turiva não entra em destaque de agência', () => {
  assert.match(ler('../../admin/src/components/CriarPublicacao.jsx'), /destaques\.filter\(\(h\) => !h\.agencia\)/);
  const tela = ler('../../admin/src/pages/Stories.jsx');
  assert.match(tela, /hl_id: daTuriva\[0\]\?\.id/);
});

test('só o Admin troca o dono do destaque', () => {
  assert.match(ler('../src/routes/stories.js'), /agencia_id !== undefined && req\.user\.user_type === 'admin'/);
});
