// Cotação fechada pelo WhatsApp da Turiva (16/12/2026): o cliente não aceita
// no app; Admin/operador registra valor cobrado, valor pago e passageiros, e a
// cotação vira reserva paga para o Despacho. Saldo no embarque trava a conclusão.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

process.env.SUPABASE_URL ||= 'http://localhost'
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'teste'
const { cpfValido, emCentavos, mascararCpf, referenciaExterna } = await import('../src/routes/fechamentoWhatsapp.js')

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
  assert.match(rota, /req\.user\.user_type !== 'admin'/)
  assert.match(rota, /p_operador: req\.user\.id/)
  assert.match(rota, /TURIVA_FECHAMENTO_WHATSAPP === '1'/)
  // número de passageiros tem de bater com a cotação
  assert.match(rota, /passageiros\.length \+ Number\(body\.responsavel_viaja\) !== Number\(textos\.quote\.people_count\)/)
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

test('referência normalizada, sem texto livre e de acordo com o método', () => {
  const p = 'E' + '1'.repeat(31)
  assert.equal(referenciaExterna('pix_externo', ' ' + p.toLowerCase() + ' '), p)
  assert.equal(referenciaExterna('pix_externo', 'comprovante conferido'), null)
  assert.equal(referenciaExterna('cartao_externo_1x', 'nsu:123456'), 'NSU:123456')
  assert.equal(referenciaExterna('cartao_externo_1x', p), null)
})
test('sinal parcial não é quitação e a OS só expõe CPFs mascarados após despacho', () => {
  const os = ler('../src/routes/os.js')
  assert.match(migracao, /referencia\s+text NOT NULL UNIQUE/)
  assert.match(migracao, /p_pago_centavos < p_total_centavos THEN 'deposit'/)
  assert.match(migracao, /'awaiting_dispatch'::public\.status_operational/)
  assert.match(migracao, /turiva_os_fechamento_whatsapp_resumo/)
  assert.match(migracao, /'\*\*\*\.\*\*\*\.\*\*\*-'/)
  assert.match(os, /turiva_os_fechamento_whatsapp_resumo/)
})

test('Operações usa apenas o vínculo real do fechamento itinerário e saldo', async () => {
  const { fecharWhatsappOperacoes, dadosDespachoWhatsapp } = await import('../src/services/fechamentoWhatsappOperacoes.js')
  const fake = { from(nome) {
    assert.equal(nome, 'turiva_fechamentos_whatsapp')
    return { select(colunas) {
      assert.equal(colunas, 'booking_id, saldo_centavos, saldo_recebido_em')
      return { async in(coluna, ids) {
        assert.equal(coluna, 'booking_id')
        assert.deepEqual(ids, ['wa-confirmada', 'whatsapp-legado'])
        return { data: [{ booking_id: 'wa-confirmada', saldo_centavos: 8500, saldo_recebido_em: null }] }
      } }
    } }
  } }
  const achou = await fecharWhatsappOperacoes(fake, [
    { id: 'wa-confirmada', source_channel: 'whatsapp' }, { id: 'whatsapp-legado', source_channel: 'whatsapp' },
    { id: 'app', source_channel: 'app' },
  ])
  assert.deepEqual([...achou], [['wa-confirmada', { saldo_centavos: 8500, saldo_recebido: false }]])
  const despacho = dadosDespachoWhatsapp({
    driver_name: 'Motorista Fictício', driver_phone: '5588999990000', real_vehicle_text: 'Buggy teste',
  }, 'driver')
  assert.equal(despacho.driver_name, 'Motorista Fictício')
  assert.equal(despacho.driver_pix_key, null)
  assert.equal(despacho.driver_payout_amount, null)
  assert.equal(dadosDespachoWhatsapp({ driver_name: 'Motorista Fictício' }, 'driver'), null)
  const painel = ler('../../operador/src/pages/Reservas.jsx')
  assert.match(painel, /invalidateQueries\(\{ queryKey: \['operational'\] \}\)/)
  assert.match(migracao, /RAISE EXCEPTION 'whatsapp_sem_despacho'/)
})
