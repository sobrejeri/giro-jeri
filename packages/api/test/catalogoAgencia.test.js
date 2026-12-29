// "Meu catálogo": o que a agência cria vale só na loja dela.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { acrescimoDaAgencia, conferirCompra, conferirDia, cupomServe, regraDaData, regrasParaCalendario } from '../src/services/catalogoAgencia.js'
import { cupomSchema, passeioSchema, rotaSchema, temporadaSchema, veiculoSchema } from '../src/lib/catalogoAgencia.js'
import { faltaNaLoja, lerLoja } from '../src/lib/lojaAgencia.js'
import * as L from '../../turista/src/lib/lojaAberta.js'
const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')
const AG = 'ag', V = '11111111-1111-4111-8111-111111111111'
// banco mínimo: cada tabela é uma lista; os filtros usados aqui de verdade
const banco = (tabelas) => ({ tabelas, from: (t) => { let l = tabelas[t] || []
  const q = { select: () => q, order: () => q, range: () => q, eq: (k, v) => { l = l.filter((x) => x[k] === v); return q }, in: (k, v) => { l = l.filter((x) => v.includes(x[k])); return q }, not: (k) => { l = l.filter((x) => x[k] != null); return q },
    maybeSingle: async () => ({ data: l[0] || null }), then: (ok, no) => Promise.resolve({ data: l }).then(ok, no) }
  return q } })
const erro409 = (p) => assert.rejects(p, (e) => e.status === 409 && e.cliente === true)

test('item de agência só sai pela loja dela, aprovado e no ar', async () => {
  const db = banco({ tours: [{ id: 'dela', owner_operator_id: AG, approval_status: 'approved', is_active: true }, { id: 'espera', owner_operator_id: AG, approval_status: 'pending', is_active: false }, { id: 'turiva', owner_operator_id: null, is_active: true }],
    vehicles: [{ id: 'quadri', owner_operator_id: AG, approval_status: 'approved', is_active: true }, { id: 'buggy', owner_operator_id: null }] })
  const item = (id, v) => [{ service_type: 'tour', service_id: id, vehicles: v ? [{ vehicle_id: v }] : [] }]
  assert.equal((await conferirCompra(item('dela', 'quadri'), AG, db)).get('dela'), AG)
  await conferirCompra(item('dela', 'buggy'), AG, db); await conferirCompra(item('turiva', 'buggy'), null, db)
  await erro409(conferirCompra(item('dela'), null, db)); await erro409(conferirCompra(item('dela'), 'outra', db)); await erro409(conferirCompra(item('espera'), AG, db))
  await erro409(conferirCompra(item('turiva', 'quadri'), AG, db))
  // Com preço dela na tela Preços, o veículo próprio também faz o passeio da Turiva: só na loja dela.
  const linha = (x) => banco({ ...db.tabelas, agencia_precos: [{ id: 1, operator_id: AG, service_type: 'tour', service_id: 'turiva', vehicle_id: 'quadri', preco: 300, ativo: true, ...x }] })
  assert.deepEqual([...(await conferirCompra(item('turiva', 'quadri'), AG, linha())).exclusivos], [AG])
  await erro409(conferirCompra(item('turiva', 'quadri'), AG, linha({ ativo: false }))); await erro409(conferirCompra(item('turiva', 'quadri'), 'outra', linha())); await erro409(conferirCompra(item('turiva', 'quadri'), null, linha(), { oficial: true }))
})
test('temporada da agência: data exata ganha, vira o ano e nunca soma', async () => {
  const r = [{ id: 1, operator_id: AG, name: 'Alta', tipo: 'temporada', start_date: '2020-12-15', end_date: '2020-01-31', additional_type: 'percentage', additional_value: 20 }, { id: 2, operator_id: AG, name: 'Réveillon', tipo: 'data', start_date: '2026-12-30', end_date: '2027-01-01', additional_type: 'fixed', additional_value: 100 }]
  assert.equal(regraDaData(r, '2026-12-31').id, 2); assert.equal(regraDaData(r, '2027-01-20').id, 1); assert.equal(regraDaData(r, '2026-06-01'), null)
  const db = banco({ agencia_temporadas: r })
  assert.equal(await acrescimoDaAgencia(AG, '2026-12-31', 300, db), 100); assert.equal(await acrescimoDaAgencia(AG, '2027-01-20', 300, db), 60); assert.equal(await acrescimoDaAgencia('outra', '2026-12-31', 300, db), 0)
  assert.deepEqual(regrasParaCalendario(r).filter((x) => x.kind === 'holiday').map((x) => x.holiday_date), ['2026-12-30', '2026-12-31', '2027-01-01'])
})
test('dia fechado recusa; cupom só serve ao catálogo do dono', async () => {
  const db = banco({ agencia_dias_fechados: [{ operator_id: AG, dia: '2026-12-25' }] })
  await erro409(conferirDia(AG, '2026-12-25', db)); await conferirDia(AG, '2026-12-26', db); await conferirDia(null, '2026-12-25', db)
  assert.equal(cupomServe({ owner_operator_id: AG }, AG), true); assert.equal(cupomServe({ owner_operator_id: AG }, null), false); assert.equal(cupomServe({}, AG), false); assert.equal(cupomServe({}, undefined), true)
})
test('formulários recusam o que não dá para vender', () => {
  const p = { name: 'Trilha', short_description: 'Fim de tarde com guia.', category_id: V }
  assert.equal(passeioSchema.safeParse(p).success, false); assert.equal(passeioSchema.safeParse({ ...p, privativo: true }).success, false)
  assert.equal(passeioSchema.safeParse({ ...p, compartilhado: true, preco_pessoa: 80 }).success, true); assert.equal(passeioSchema.safeParse({ ...p, sob_cotacao: true }).success, true)
  assert.equal(passeioSchema.safeParse({ ...p, sob_cotacao: true, owner_operator_id: V }).success, false, 'o dono nunca vem do cliente')
  assert.equal(rotaSchema.safeParse({ origin_name: 'Vila', destination_name: 'vila', veiculos: [{ id: V, preco: 10 }] }).success, false)
  assert.equal(veiculoSchema.safeParse({ name: 'Van' }).success, false); assert.equal(veiculoSchema.safeParse({ name: 'Guia', opcional: true }).success, true)
  const t = { name: 'Alta', start_date: '2026-12-15', end_date: '2026-01-31', additional_type: 'percentage', additional_value: 20 }
  assert.equal(temporadaSchema.safeParse({ ...t, tipo: 'temporada' }).success, true); assert.equal(temporadaSchema.safeParse({ ...t, tipo: 'data' }).success, false)
  assert.equal(cupomSchema.safeParse({ code: 'turiva10', discount_type: 'percentage', discount_value: 10 }).success, false); assert.equal(cupomSchema.safeParse({ code: 'X10', discount_type: 'percentage', discount_value: 100 }).success, false)
})
test('na loja: item próprio com preço é vendido na hora; trecho repetido fica o da agência', () => {
  L.abrirLoja({ id: AG, nome: 'x', passeios: new Set(), proprios: [{ id: 'z' }, { id: 'w' }], veiculosFora: new Set(), rotasFora: new Set(), rotasProprias: new Set(['r9']), diasFechados: new Set(['2026-12-25']) })
  assert.deepEqual(L.passeiosDaLoja([{ id: 'z', quote_only: false, shared_price_per_person: 80 }, { id: 'a' }]), [{ id: 'z', quote_only: false, shared_price_per_person: 80 }, { id: 'w', quote_only: true }])
  const o = 'Vila', d = 'Preá'; assert.deepEqual(L.rotasDaLoja([{ id: 'r9', origin_name: o, destination_name: d }, { id: 'r1', origin_name: 'vila', destination_name: d }, { id: 'r2', origin_name: d, destination_name: o }]).map((r) => r.id), ['r9', 'r2'])
  assert.deepEqual(L.temporadaPropria('tour', 'z'), { service_type: 'tour', service_id: 'z' }); assert.equal(L.temporadaPropria('tour', 'a'), null); assert.equal(L.diaFechado('2026-12-25'), true)
  L.abrirLoja(null); assert.equal(L.diaFechado('2026-12-25'), false); assert.equal(L.temporadaPropria('tour', 'z'), null)
})
test('ligar a loja exige os cinco passos e conta de agência', () => {
  const tudo = { foto: 'f', capa: 'c', passeios: 1 }, loja = lerLoja({ whatsapp: '5588999990002', bio: 'Oi' })
  assert.deepEqual(faltaNaLoja(loja, tudo), []); assert.deepEqual(faltaNaLoja(lerLoja({}), {}), ['WhatsApp', 'logo', 'passeios', 'descrição', 'foto de capa'])
  assert.deepEqual(faltaNaLoja({ ...loja, tour_ids: [V] }, { ...tudo, passeios: 0 }), ['passeios'], 'a escolha antiga não conta: vale o que está ligado em Serviços')
  assert.match(ler('../src/routes/operator.js'), /parsed\.data\.active && !lerLoja\(atual\.store_settings\)\.active/, 'loja já ligada não é derrubada')
  assert.match(ler('../src/routes/partner.js'), /throw error; \/\/ falha não é/)
})
test('listas do site oficial filtram o que é de agência', () => {
  for (const f of ['tours', 'transfers', 'vehicles', 'explore', 'marketing', 'catalog', 'admin']) assert.match(ler(`../src/routes/${f}.js`), /await filtrosDaTuriva\(\)/, f)
})
