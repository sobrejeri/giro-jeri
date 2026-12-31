// Ferramentas de personalização da loja (Minha loja).
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
import { lojaSchema, lerLoja, lojaPublica } from '../src/lib/lojaAgencia.js'
import { corLegivel, corFundoLegivel } from '../../turista/src/loja/tema.js'
const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')
const ID = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001', ligada = { active: true, whatsapp: '5588999990002' }

test('nome, textos e blocos: vazio volta ao padrão e a marca Turiva é protegida', () => {
  const l = lojaSchema.parse({ nome: '  Jeri Aventura ', recado: '', ocultar: ['fotos', 'fotos'], mostrar_precos: false })
  assert.equal(l.nome, 'Jeri Aventura'); assert.equal(l.recado, null); assert.deepEqual(l.ocultar, ['fotos'])
  assert.equal(lojaSchema.safeParse({ nome: 'Turiva Oficial' }).success, false)
  assert.equal(lojaSchema.safeParse({ ocultar: ['pagamento'] }).success, false)
  assert.equal(lojaSchema.safeParse({ personalizada: true }).success, false, 'só o admin libera a loja completa')
})

test('loja antiga, sem os campos novos, continua igual', () => {
  const l = lerLoja(ligada)
  assert.deepEqual(l.ocultar, []); assert.equal(l.mostrar_precos, true); assert.equal(l.destaque_ids, null); assert.equal(l.nome, null)
  assert.deepEqual(lerLoja(lerLoja({ ...ligada, nome: 'Jeri', ocultar: ['faixa'], destaque_ids: [ID] })), lerLoja({ ...ligada, nome: 'Jeri', ocultar: ['faixa'], destaque_ids: [ID] }), 'reler não perde nada (o admin regrava as configurações)')
})

test('a loja pública recebe os textos, não as listas internas; desligada só guarda o nome', () => {
  const p = lojaPublica({ ...ligada, nome: 'Jeri', recado: 'Oi', destaque_ids: [ID] }, null)
  assert.equal(p.recado, 'Oi'); assert.equal('destaque_ids' in p, false)
  const off = lojaPublica({ active: false, nome: 'Jeri', recado: 'Oi', endereco: 'Rua X' }, null)
  assert.equal(off.nome, 'Jeri'); assert.equal(off.recado, undefined); assert.equal(off.endereco, undefined)
})

test('texto branco dá para ler em qualquer cor escolhida; as da paleta não mudam', () => {
  const luz = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((t, v, i) => t + v * [0.2126, 0.7152, 0.0722][i], 0)
  for (const c of ['#ffffff', '#ffff00', '#7fffd4', '#ffc0cb']) assert.ok(1.05 / (luz(corLegivel(c)) + 0.05) >= 3.6, c)
  for (const c of ['#e35400', '#0e7c86', '#1d4ed8', '#7c3aed', '#be185d', '#15803d', '#111827']) assert.equal(corLegivel(c), c)
})

test('prévia ao vivo só aceita mensagem do próprio site e não conta visita', () => {
  const previa = ler('../../turista/src/loja/previa.js'), ctx = ler('../../turista/src/loja/LojaContext.jsx')
  assert.match(previa, /e\.origin === origem && e\.source === window\.parent/)
  assert.match(ctx, /const conta = !emPrevia\(\)/)
})

test('Pix dividido do estacionamento: a consulta com o token do operador está ao alcance', () => {
  const rotas = ler('../src/routes/payments.js'), i = rotas.indexOf('const mp = await getOperatorMp(opId)', rotas.indexOf("from('parking_payments')"))
  assert.match(rotas.slice(i, i + 420), /getMpPaymentCompleto: consultar \} = await import[\s\S]*await consultar\(gatewayId, mp\.token\)/)
})

test('todo pedido de translado leva veículo ou serviço opcional, na loja e no site oficial', () => {
  const op = ler('../../turista/src/components/OpcoesCotacaoTranslado.jsx')
  assert.match(op, /const faltaItem = !rota && !\(veiculosEscolhidos\.length \|\| extrasEscolhidos\.length\)/)
  assert.match(op, /voltaValida\) : !faltaItem,/)
  assert.match(ler('../../turista/src/pages/PasseioPersonalizado.jsx'), /const temItem\s+= veiculoEscolhido \|\| servicosEscolhidos\.length > 0/)
})

test('tag e fundo independentes: validação, normalização, persistência na loja e restauração', () => {
  const campos = lojaSchema.parse({tag_marca:'  Transfer Jericoacoara  ',cor_fundo:'#E6F3FF'})
  assert.deepEqual(campos,{tag_marca:'Transfer Jericoacoara',cor_fundo:'#e6f3ff'})
  assert.equal(lojaSchema.safeParse({tag_marca:'x'.repeat(46)}).success,false)
  assert.equal(lojaSchema.safeParse({cor_fundo:'url(https://exemplo.invalid)'}).success,false)
  const original=lerLoja(ligada), nova=lerLoja({...original,...campos})
  assert.equal(lojaPublica(nova).tag_marca,campos.tag_marca)
  assert.equal(lojaPublica(nova).cor_fundo,campos.cor_fundo)
  assert.equal(nova.color,original.color)
  assert.equal(lerLoja({}).tag_marca,null); assert.equal(lerLoja({}).cor_fundo,null)
  assert.deepEqual(lojaSchema.parse({tag_marca:' ',cor_fundo:null}),{tag_marca:null,cor_fundo:null})
  assert.equal(corFundoLegivel('#e6f3ff'),'#e6f3ff')
  assert.notEqual(corFundoLegivel('#123456'),'#123456')
  assert.equal(corFundoLegivel(null),null)
})
