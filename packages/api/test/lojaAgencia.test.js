// Lojinha da agência (/loja/<slug>): mini-site com cotação direto no WhatsApp
// da agência, como a Turiva atende hoje.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
import { lojaSchema, lerLoja, lojaPublica } from '../src/lib/lojaAgencia.js'
const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')

test('WhatsApp: aceita com ou sem 55 e recusa número curto', () => {
  assert.equal(lojaSchema.parse({ whatsapp: '(88) 99999-0002' }).whatsapp, '5588999990002')
  assert.equal(lojaSchema.parse({ whatsapp: '+55 88 99999-0002' }).whatsapp, '5588999990002')
  assert.equal(lojaSchema.parse({ whatsapp: '' }).whatsapp, null)
  assert.equal(lojaSchema.safeParse({ whatsapp: '9999' }).success, false)
  assert.equal(lojaSchema.parse({ instagram: 'https://instagram.com/agencia.x/' }).instagram, 'agencia.x')
  assert.equal(lojaSchema.parse({ color: '#A1B2C3' }).color, '#a1b2c3', 'a cor exata da marca')
  assert.equal(lojaSchema.safeParse({ color: 'red;x' }).success, false)
  assert.equal(lojaSchema.safeParse({ extra: 1 }).success, false)
})

test('loja só aparece ligada com WhatsApp; desligada não expõe contato', () => {
  assert.equal(lerLoja({ active: true }).active, false)
  const off = lojaPublica({ active: false, whatsapp: '5588999990002', instagram: 'x' }, 'https://c/capa.jpg')
  assert.equal(off.whatsapp, null); assert.equal(off.instagram, null)
  const on = lojaPublica({ active: true, whatsapp: '5588999990002' }, 'http://inseguro')
  assert.equal(on.whatsapp, '5588999990002'); assert.equal(on.cover_url, null)
})

test('página e painel: cotação pelo WhatsApp, sem carrinho', () => {
  assert.match(ler('../../turista/src/App.jsx'), /<Route path="\/loja\/:slug\/\*" element=\{<AbrirLoja \/>\} \/>/)
  const loja = ler('../../turista/src/pages/LojaAgencia.jsx')
  assert.match(ler('../../turista/src/loja/cotacao.js'), /https:\/\/wa\.me\/\$\{whatsapp\}\?text=/)
  assert.doesNotMatch(loja, /useCart|upsertItem/)
  assert.match(ler('../../turista/src/loja/LojaContext.jsx'), /!loja\.active \|\| !loja\.whatsapp \? 'desligada'/)
  assert.match(ler('../src/routes/partner.js'), /res\.json\(\{ id: p\.id, slug: p\.partner_slug/)
  const rotas = ler('../src/routes/operator.js')
  assert.ok(rotas.indexOf("router.put('/store'") > rotas.indexOf('router.use(authenticate, requireOperator)'), 'salvar a loja exige login de operador')
  assert.match(ler('../../operador/src/App.jsx'), /<Route path="loja"\s+element=\{<MinhaLoja \/>\} \/>/)
})

test('a ordem dos passeios na loja não mexe no que está ligado em Serviços', () => {
  assert.deepEqual(lojaSchema.parse({ tour_ids: ['aaaaaaaa-aaaa-4aaa-8aaa-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001'] }).tour_ids, ['aaaaaaaa-aaaa-4aaa-8aaa-000000000001'])
  assert.equal(lerLoja({}).tour_ids, null)
  assert.equal('tour_ids' in lojaPublica({ active: true, whatsapp: '5588999990002', tour_ids: [] }, null), false)
  const rotas = ler('../src/routes/operator.js')
  assert.match(rotas, /store_services,/)
  assert.doesNotMatch(rotas, /operator_service_preferences'\)\s*\.(upsert|update|insert)[^;]*tour_ids/, 'a ordem não grava nas preferências')
  assert.match(ler('../../turista/src/pages/LojaAgencia.jsx'), /dados\?\.store_services/)
})

test('endereço da loja é o @ da agência: turivabrasil.com/loja/becodepedra', () => {
  const parceiro = ler('../src/routes/partner.js')
  assert.match(parceiro, /await resolvePartner\(req\.params\.slug\) \|\| await resolverEnderecoDaLoja\(req\.params\.slug\)/)
  assert.match(parceiro, /\.eq\('username', s\)\.eq\('user_type', 'operator'\)/, 'só @ de agência abre loja')
  assert.match(parceiro, /res\.json\(\{ id: p\.id, slug: p\.partner_slug/, 'a venda continua atribuída pelo slug do link /c/')
  assert.doesNotMatch(ler('../src/routes/payments.js'), /resolverEnderecoDaLoja/, 'pagamento não muda')
  assert.match(ler('../src/routes/operator.js'), /slug: data\.username \|\| data\.partner_slug \|\| null/)
  // @ não tem hífen e o slug do /c/ sempre tem: um nunca abre a loja do outro.
  assert.doesNotMatch('becodepedra', /-/)
  assert.match(ler('../../operador/src/pages/MinhaLoja.jsx'), /\{ENDERECO\}<strong className="text-white">\{data\.slug\}/)
})

test('agência nova ganha o código do link: sem ele a loja dizia "não encontrada"', async () => {
  const { garantirSlugParceiro, slugParceiro } = await import('../src/services/partnerSlug.js')
  const id = 'abcd1234-1111-4111-8111-111111111111'
  assert.equal(slugParceiro('Agência Exemplo & Cia', id), 'agencia-exemplo-cia-abcd')
  assert.equal(slugParceiro('', id), 'agencia-abcd')
  const banco = (respostas) => { const gravou = []; return { gravou, from: () => { const q = { update(v) { gravou.push(v.partner_slug); return q }, select: () => q, eq: () => q, is: () => q, maybeSingle: async () => respostas.shift() }; return q } } }
  assert.equal(await garantirSlugParceiro({ id, partner_slug: 'ja-tem' }, null), 'ja-tem')
  const novo = banco([{ data: { partner_slug: 'x-abcd' } }]); assert.equal(await garantirSlugParceiro({ id, full_name: 'X' }, novo), 'x-abcd')
  const repetido = banco([{ error: { code: '23505' } }, { data: { partner_slug: 'x-abcd1234' } }])
  await garantirSlugParceiro({ id, full_name: 'X' }, repetido); assert.deepEqual(repetido.gravou, ['x-abcd', 'x-abcd1234'])
  const corrida = banco([{ data: null }, { data: { partner_slug: 'outro-abcd' } }]); assert.equal(await garantirSlugParceiro({ id, full_name: 'X' }, corrida), 'outro-abcd')
  assert.match(ler('../src/routes/partner.js'), /partner_slug: await garantirSlugParceiro\(data\)/)
  assert.match(ler('../src/routes/operator.js'), /data\.partner_slug = await garantirSlugParceiro\(data\)/)
})

test('Minha loja no celular: cabe na tela, avisa o erro e desliga sem depender do formulário', () => {
  const t = ler('../../operador/src/pages/MinhaLoja.jsx')
  assert.match(t, /grid grid-cols-1 items-start gap-5 lg:grid-cols-/)
  assert.match(t, /if \(form\.active\) return situacao\.mutate\(\{ active: false \}\)/)
  assert.match(t, /if \(!zapOk\) return pedirZap\(\)/); assert.match(t, /isError && !data/)
  // @ que começa com "admin" ou "operador" não pode ser mandado para o painel.
  assert.match(ler('../../../.github/workflows/deploy-turista.yml'), /\/\^\\\/operador\(\\\/\|\\\$\)\//)
})

test('primeira montagem em etapas: uma por vez, salva antes de seguir e ligar é a última', () => {
  const t = ler('../../operador/src/pages/MinhaLoja.jsx'), m = ler('../../operador/src/components/loja/MontarLoja.jsx')
  assert.deepEqual([...t.matchAll(/\{ titulo: '([^']+)', feita:/g)].map((x) => x[1]), ['Contato', 'Logo e cor', 'Foto de capa', 'Descrição', 'Regiões de atendimento', 'Veículos para alugar', 'Frota e serviços opcionais'])
  assert.match(t, /\.\.\.\(soAluga \? \[\{ titulo: 'Veículos para alugar'[\s\S]+?\}\] : \[\s+\{ titulo: 'Frota e serviços opcionais'/, 'quem só aluga troca frota e passeios por uma etapa só')
  assert.match(t, /titulo: vende\.replace\(' ou ', ' e '\), feita: servicosOk/, 'a última etapa fala só do que a agência pode vender')
  assert.match(t, /const FROTA = 6 /, 'posição da etapa da frota na lista acima')
  assert.match(t, /conferida = data\.em_ordem \? data\.store\.servicos_conferidos === true : true\s[\s\S]{0,120}?const servicosOk = frotaOk && temServico && conferida/, 'passeios nunca ficam prontos sozinhos')
  assert.match(m, /liberada=\{e\.feita \|\| atual === i \+ 1\}/, 'a próxima só abre com a anterior pronta')
  assert.match(m, /falta < 0 && atual === final \?/, 'ligar só com tudo pronto')
  assert.match(t, /salvar\.mutate\(corpo\(\), \{ onSuccess: \(\) => setEtapa\(seguinte\(n\)\) \}\)/, 'erro ao salvar não avança')
  assert.match(t, /!personalizada && form\.active && aba === 'visual' && <ConvitePersonalizada\/>/, 'a oferta do plano não aparece na montagem')
})

test('@ com hífen, criado fora do cadastro, também abre a loja', () => {
  assert.match(ler('../src/routes/partner.js'), /\[a-z0-9\]\(\?:\[a-z0-9\._-\]\{1,28\}\[a-z0-9\]\)/)
})
