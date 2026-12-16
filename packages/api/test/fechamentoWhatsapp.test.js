// Cotação fechada pelo WhatsApp da Turiva (16/12/2026): o cliente não aceita
// no app; Admin/operador registra valor cobrado, valor pago e passageiros, e a
// cotação vira reserva paga para o Despacho. Saldo no embarque trava a conclusão.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

process.env.SUPABASE_URL ||= 'http://localhost'
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'teste'
const { cpfValido, emCentavos, mascararCpf } = await import('../src/routes/fechamentoWhatsapp.js')

const ler = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')
const rota = ler('../src/routes/fechamentoWhatsapp.js')
const migracao = ler('../../../supabase/migrations/20261216170000_turiva_fechamento_cotacao_whatsapp.sql')

test('CPF: confere os dígitos verificadores', () => {
  assert.equal(cpfValido('52998224725'), true)
  assert.equal(cpfValido('52998224724'), false)
  assert.equal(cpfValido('11111111111'), false)
  assert.equal(cpfValido('5299822472'), false)
  assert.equal(mascararCpf('52998224725'), '***.***.***-25')
})

test('valores em reais viram centavos inteiros', () => {
  assert.equal(emCentavos('1.234,56'), 123456)
  assert.equal(emCentavos('500'), 50000)
  assert.equal(emCentavos('150,5'), 15050)
  assert.equal(emCentavos('R$ 80,00'), 8000)
  assert.equal(emCentavos(99.9), 9990)
  assert.equal(emCentavos('0'), null)
  assert.equal(emCentavos('abc'), null)
  assert.equal(emCentavos('-10'), null)
})

test('rota montada e protegida (admin e operadores)', () => {
  const index = ler('../src/index.js')
  assert.match(index, /app\.use\('\/api\/cotacoes-whatsapp', fechamentoWhatsappRoutes\)/)
  assert.match(rota, /router\.use\(authenticate, requireOperator\)/)
  // operador só fecha para si; Admin escolhe o operador
  assert.match(rota, /req\.user\.user_type === 'admin' \? body\.operador_id : req\.user\.id/)
  // número de passageiros tem de bater com a cotação
  assert.match(rota, /passageiros\.length !== Number\(textos\.quote\.people_count\)/)
  // banco sem a migração → 503 amigável, não erro 500
  assert.match(rota, /PGRST202/)
})

test('banco: reserva paga, saldo calculado e conclusão travada até receber o saldo', () => {
  assert.match(migracao, /saldo_centavos\s+bigint GENERATED ALWAYS AS \(total_centavos - pago_centavos\) STORED/i)
  assert.match(migracao, /'paid'::public\.status_commercial/)
  assert.match(migracao, /'whatsapp'::public\.source_channel/)
  assert.match(migracao, /RAISE EXCEPTION 'saldo_whatsapp_pendente'/)
  assert.match(migracao, /REVOKE ALL ON public\.turiva_fechamentos_whatsapp FROM PUBLIC, anon, authenticated/i)
})

test('concluir corrida com saldo pendente responde com mensagem clara', () => {
  const op = ler('../src/routes/operator.js')
  assert.match(op, /saldo_whatsapp_pendente'\) return res\.status\(409\)\.json\(\{ error: 'Registre o saldo recebido no embarque antes de concluir\.'/)
})

test('painel do operador: botão Fechar pelo WhatsApp e aviso de saldo no Despacho', () => {
  const reservas = ler('../../operador/src/pages/Reservas.jsx')
  const despacho = ler('../../operador/src/pages/Despacho.jsx')
  const modal = ler('../../operador/src/components/FecharPeloWhatsapp.jsx')
  assert.match(reservas, /Fechar pelo WhatsApp/)
  assert.match(reservas, /<FecharPeloWhatsapp/)
  assert.match(despacho, /<SaldoWhatsapp booking=\{b\} \/>/)
  assert.match(modal, /Confirmar e enviar para o Despacho/)
  assert.match(modal, /Saldo a receber no embarque/)
})
