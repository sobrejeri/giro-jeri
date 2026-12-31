import { lerLoja } from '../lib/lojaAgencia.js'
import { ocultarContatoTexto } from './contatoCotacao.js';
import { createHash } from 'node:crypto'
import { vendedorDoAtendimento } from './vendedorDoAtendimento.js'
import { telefoneAvisoPagamento, enviarTextoPagamento, registrarAvisoPagamento } from './avisoPagamentoWhatsapp.js'
import { enviarAvisoCotacaoRecebida } from './cotacaoRecebidaWhatsapp.js'
import { buscarPrestadorOs } from './prestadorOs.js'
// ── whatsapp.js ─────────────────────────────────────────
// Envio de mensagens via Z-API (https://z-api.io).
// Sem credenciais configuradas, vira no-op silencioso — nunca
// derruba o fluxo de cadastro/verificação.

import { foneDespachoWhatsapp } from './fechamentoWhatsappOs.js';
import { papelDe } from '../lib/papelExecutor.js';
import { NomeDoTipo } from '../lib/tipoServico.js';
import { foneLegivel } from '../lib/phone.js';
import { PACOTES } from '../lib/mensalidade.js';
import { saldosDasReservas } from './saldoReserva.js';
import { isPrivateOperatorFixture } from './homologationBookings.js';

const ZAPI_BASE = process.env.ZAPI_BASE_URL || 'https://api.z-api.io';

// URLs dos apps para os deep links das notificações. Defaults já apontam pra
// produção — podem ser sobrescritos por env se o domínio mudar.
const TURISTA_APP = (process.env.TURISTA_APP_URL || 'https://sobrejeri.github.io/giro-jeri').replace(/\/$/, '');
const COOP_APP    = (process.env.COOP_APP_URL    || 'https://sobrejeri.github.io/giro-jeri/operador').replace(/\/$/, '');

// Deep links prontos.
const linkBookingPay  = (id, loja) => `${TURISTA_APP}${loja?.caminho || ''}/minhas-reservas/${id}`;
const linkMyBookings  = (loja) => `${TURISTA_APP}${loja?.caminho || ''}/minhas-reservas`;
// Reserva que nasceu na loja de uma agência: nome dela na mensagem e link de
// volta para a loja, nunca para o site oficial.
// Vale para a que veio de cotação (service_id) e para a comprada direto (id).
const daLoja = async (db, booking) => {
  const { lojaDaCotacao } = await import('./lojaPedidos.js');
  const servico = booking?.service_id === undefined
    ? (await db.from('bookings').select('service_id').eq('id', booking.id).maybeSingle()).data?.service_id : booking.service_id;
  return (await lojaDaCotacao(servico, db)) || lojaDaCotacao(booking?.id, db);
};
const marca = (loja) => (loja ? loja.nome : 'TURIVA');
// ── VENDEDOR DA AGÊNCIA nas mensagens ──
// O vendedor recebe o pedido no WhatsApp do cadastro dele, e quem fala com ele
// (cliente, motorista, agência) sabe o nome e de qual agência. Uma falha aqui
// nunca segura o aviso principal.
const assinatura = async (db, onde) => {
  try { return await vendedorDoAtendimento(db, onde); }
  catch (e) { console.error('[whatsapp] vendedor do atendimento:', e.message); return null; }
};
export const linhaVendedor = (v, { contato = false } = {}) => (v
  ? `👤 ${v.cargo || 'Vendedor'}: *${v.nome}*, da *${v.agencia}*\n` + (contato && toZapiPhone(v.phone) ? `💬 Falar com ${String(v.nome).split(' ')[0]}: https://wa.me/${toZapiPhone(v.phone)}\n` : '') : '');
// Avisa os vendedores ativos destas agências de um pedido que ainda não tem dono,
// só os que trabalham na cidade dele (`onde`: { bookingId } ou { regiao }).
// Um texto por agência: cada um lê em nome de quem está atendendo.
async function avisarVendedores(db, operatorIds, message, onde) {
  try {
    const { zapsDosVendedores } = await import('./vendedores.js');
    for (const v of await zapsDosVendedores([...new Set(operatorIds.filter(Boolean))], onde, db)) {
      await sendToMany([v.phone], `${message}\n\n👤 Você recebeu como vendedor da *${v.agencia}*. Quem responder primeiro atende.`);
    }
  } catch (e) { console.error('[whatsapp] aviso aos vendedores:', e.message); }
}
const linkCoopRides   = ()   => `${COOP_APP}/reservas`;
// Link do PRÓPRIO pedido (reserva ou cotação): abre o painel já nele, com o botão de
// aceitar ou o campo do valor. Quem está sem login entra e cai no mesmo lugar.
const linkPedido      = (id) => linkCoopRides() + (id ? `?pedido=${id}` : '');
// Quem está na fila tem seu próprio PWA; os outros avisos mantêm o painel antigo.
const linkPedidoMotorista = (id) => `${COOP_APP.endsWith('/operador') ? COOP_APP.replace(/\/operador$/, '/motorista') : TURISTA_APP + '/motorista'}/reservas${id ? '?pedido=' + encodeURIComponent(id) : ''}`;
// Link público da Ordem de Serviço (token assinado) — abre sem login e tem
// botão de baixar. Substitui o envio do PDF como anexo, que esbarrava em
// limite de tamanho no caminho app -> API -> Z-API.
const linkOs          = (t)  => `${COOP_APP}/os/${t}`;

export function isWhatsappEnabled() {
  return !!(
    process.env.ZAPI_INSTANCE_ID &&
    process.env.ZAPI_INSTANCE_TOKEN &&
    process.env.ZAPI_CLIENT_TOKEN
  );
}

/**
 * Remove tudo que não for dígito do número E.164.
 * '+5588999999999' → '5588999999999'
 */
export function toZapiPhone(e164) {
  const texto = String(e164 || '').trim(), d = texto.replace(/\D/g, '');
  // Número digitado só com DDD (telefone do motorista no despacho): falta o 55,
  // e sem ele a mensagem não chega.
  return !texto.startsWith('+') && (d.length === 10 || d.length === 11) ? '55' + d : d;
}

const MESSAGES = {
  pt: (code) =>
    `🧡 *Turiva*\nSeu código de verificação: *${code}*\n\nVale por 10 minutos. Não compartilhe este código com ninguém.`,
  en: (code) =>
    `Turiva: your verification code is ${code}. Valid for 10 minutes. Do not share.`,
  es: (code) =>
    `Turiva: tu código de verificación es ${code}. Válido por 10 minutos. No lo compartas.`,
};

/**
 * Envia OTP via WhatsApp (Z-API).
 * @param {{ phone: string, code: string, lang?: string }} opts
 *   phone deve estar em E.164 ('+55...')
 */
function dataCivilWhatsApp(value) {
  const iso = String(value || '').slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().join('/') : 'a definir'
}

export function voltaSolicitadaWhatsApp(quote) {
  if (!quote?.route_id && !quote?.route_label) return null
  const origem = quote.origin_place_name
  const destino = quote.destination_place_name
  if (!origem || !destino) return null
  if (quote.quote_round_trip) {
    const iso = quote.quote_round_trip.service_date
    const hora = quote.quote_round_trip.service_time
    if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)
      || typeof hora !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(hora)
      || iso + hora <= String(quote.service_date || '').slice(0,10) + String(quote.service_time || '').slice(0,5)) return null
    return { origem: destino, destino: origem, data: dataCivilWhatsApp(iso), hora }
  }
  const linhas = String(quote.special_notes || '').split(/\r?\n/)
  if (!/^(?:Rota da vitrine: .* · )?Veículos desejados: .+$/.test(linhas[0])) return null
  const linha = linhas[linhas[1]?.startsWith('Serviços adicionais: ') ? 2 : 1]
  const prefixo = 'Ida e volta (mesmos passageiros, veículos e adicionais). Volta: ' + destino + ' → ' + origem + ', '
  if (!linha?.startsWith(prefixo)) return null
  const dados = /^(\d{2})\/(\d{2})\/(\d{4}) às ((?:[01]\d|2[0-3]):[0-5]\d) \(Fortaleza\)\.$/.exec(linha.slice(prefixo.length))
  if (!dados) return null
  const [, dia, mes, ano, hora] = dados
  const iso = ano + '-' + mes + '-' + dia
  const d = new Date(iso + 'T00:00:00Z')
  if (!Number.isFinite(+d) || d.toISOString().slice(0,10) !== iso
      || iso + hora <= String(quote.service_date || '').slice(0,10) + String(quote.service_time || '').slice(0,5)) return null
  return { origem: destino, destino: origem, data: dataCivilWhatsApp(iso), hora }
}

function bookingSummary(booking) {
  const tipo = NomeDoTipo(booking.service_type)
  const rota = [booking.origin_text, booking.destination_text].filter(Boolean).join(' → ')
  const data = dataCivilWhatsApp(booking.service_date)
  return { tipo, rota, data }
}

const fmtBRL = (v) =>
  Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

// Manda um texto e diz se a Z-API aceitou. Ela pode responder 200 com `error`
// no corpo: isso também é falha. Sem telefone nem credencial no registro.
export async function enviarTexto(phone, message) {
  const { ZAPI_INSTANCE_ID, ZAPI_INSTANCE_TOKEN, ZAPI_CLIENT_TOKEN } = process.env
  try {
    const res = await fetch(`${ZAPI_BASE}/instances/${ZAPI_INSTANCE_ID}/token/${ZAPI_INSTANCE_TOKEN}/send-text`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Client-Token': ZAPI_CLIENT_TOKEN },
      body: JSON.stringify({ phone: toZapiPhone(phone), message }),
      signal: AbortSignal.timeout(15000),
    })
    const corpo = await res.text?.().catch(() => '') || ''
    let erro = null
    try { erro = JSON.parse(corpo)?.error || null } catch { /* resposta que não é JSON */ }
    if (res.ok && !erro) return { ok: true }
    console.error('[whatsapp] Z-API recusou o texto:', res.status, corpo.slice(0, 200))
    return { ok: false, detalhe: `${res.status} ${corpo.slice(0, 200)}` }
  } catch (err) {
    console.error('[whatsapp] envio falhou:', err.message)
    return { ok: false, detalhe: err.message }
  }
}

async function sendToMany(numbers, message) {
  const resultados = await Promise.all(numbers.filter(Boolean).map((phone) => enviarTexto(phone, message)))
  return resultados.length > 0 && resultados.every((r) => r.ok)
}

// Mensagem com link. Vai como TEXTO, o mesmo caminho do código de confirmação:
// a mensagem com botão (send-button-actions) recebe "ok" da Z-API e pode não
// chegar ao aparelho (https://developer.z-api.io/tips/button-status), e sem erro
// não há como perceber. O link fica SOZINHO na linha: colado a um rótulo, o
// WhatsApp às vezes não o torna clicável.
export const textoComLink = (message, rotulo, url) => `${message}\n\n👉 *${rotulo}*\n${url}`
async function enviarComLink(phone, message, rotulo, url) {
  return (await enviarTexto(phone, textoComLink(message, rotulo, url))).ok
}

// ── PEDIDO NOVO (reserva ou cotação) para a agência ──
// Um formato só, para reconhecer de longe no celular: o que foi pedido, quando,
// quantas pessoas, o que falta fazer e o link do próprio pedido.
const quantasPessoas = (n) => `${Number(n) || 1} ${Number(n) > 1 ? 'pessoas' : 'pessoa'}`;
const diaEHora = (data, hora) => dataCivilWhatsApp(data) + (hora ? ` às ${String(hora).slice(0, 5)}` : '');
function avisoDePedido({ chamada, linhas, aviso, acao, id, link = linkPedido(id) }) {
  return textoComLink([`*TURIVA* · ${chamada} 🔔`, '', ...linhas.filter(Boolean), '', aviso].join('\n'), acao, link);
}
// O que o cliente reservou. Um pedido com vários serviços vira uma mensagem só.
async function linhasDasReservas(db, reservas) {
  let lista = reservas, veiculos = [];
  try {
    const { attachServiceDetails } = await import('./serviceDetails.js');
    lista = await attachServiceDetails(db, reservas);
  } catch { /* sem o nome, fica o tipo do serviço */ }
  try {
    const { data } = await db.from('booking_vehicles').select('booking_id, vehicle_name_snapshot, quantity').in('booking_id', reservas.map((b) => b.id));
    veiculos = data || [];
  } catch { /* sem a frota, a mensagem segue sem a linha do veículo */ }
  const trajeto = (b) => ocultarContatoTexto([b.origin_text, b.destination_text].filter(Boolean).join(' → '));
  const nome = (b) => (b.service_type === 'transfer' ? `Translado${trajeto(b) ? `: ${trajeto(b)}` : ''}` : b.service_name || 'Passeio');
  const total = reservas.reduce((t, b) => t + Number(b.total_amount || 0), 0);
  const [b] = lista;
  if (lista.length > 1) {
    return [`*Pedido com ${lista.length} serviços*`, ...lista.map((x, i) => `${i + 1}. ${nome(x)}, ${diaEHora(x.service_date, x.service_time)}`),
      `👥 ${quantasPessoas(Math.max(...lista.map((x) => Number(x.people_count) || 1)))}`, total > 0 && `💰 ${fmtBRL(total)}`];
  }
  const embarque = b.service_type !== 'transfer' && ocultarContatoTexto(b.pickup_place_name || b.origin_text);
  const carros = veiculos.map((v) => (v.quantity > 1 ? `${v.quantity}x ` : '') + v.vehicle_name_snapshot).join(', ');
  return [`*${nome(b)}*`, embarque && `📍 Embarque: ${embarque}`, `🗓 ${diaEHora(b.service_date, b.service_time)}`, `👥 ${quantasPessoas(b.people_count)}`,
    carros && `🚙 ${carros}`, total > 0 && `💰 ${fmtBRL(total)}`, b.booking_code && `🔖 ${b.booking_code}`];
}
// O que o cliente pediu para cotar, sempre sem contato.
const linhasDaCotacao = ({ titulo, rota, quando, pessoas, veiculos }) => [`*${ocultarContatoTexto(titulo)}*`, rota && `📍 ${ocultarContatoTexto(rota)}`,
  `🗓 ${quando}`, `👥 ${quantasPessoas(pessoas)}`, veiculos && `🚙 ${textoSimples(ocultarContatoTexto(veiculos))}`];
const veiculosDaNota = (notas) => String(notas || '').match(/Veículos desejados: (.+)$/m)?.[1];
const acaoDaCotacao = ({ titulo, rota }) => (/ida e volta/i.test(`${titulo} ${rota}`) ? 'Enviar os dois valores' : 'Enviar o valor');
const COMO_COTAR = 'Envie o valor pelo painel. A Turiva manda a proposta ao cliente com o link para aceitar e pagar.';

/** Cooperativa: chegou a vez deste motorista. Reserva (aceitar) ou cotação (enviar o valor). */
export async function chamarMotorista(db, { phone, prazo, veiculo, emoji = '🚘', reserva, tipo, cotacoes }) {
  if (!isWhatsappEnabled() || !phone) return { skipped: true }
  const [q, volta] = cotacoes, rota = (x) => (tipo === 'passeio' ? roteiroTexto(x, { marcarOutro: true }) : [x.origin_place_name, x.destination_place_name].filter(Boolean).join(' → '))
  const linhas = reserva ? await linhasDasReservas(db, [reserva])
    : volta ? [`*Ida:* ${ocultarContatoTexto(rota(q))}, ${diaEHora(q.service_date, q.service_time)}`, `*Volta:* ${ocultarContatoTexto(rota(volta))}, ${diaEHora(volta.service_date, volta.service_time)}`, `👥 ${quantasPessoas(q.people_count)}`]
      : linhasDaCotacao({ titulo: tipo === 'passeio' ? 'Passeio' : 'Translado', rota: rota(q), quando: diaEHora(q.service_date, q.service_time), pessoas: q.people_count })
  return sendToMany([phone], avisoDePedido({
    chamada: reserva ? 'É a sua vez' : 'É a sua vez: cotação', linhas: [...linhas, `${emoji} Sua vaga: *${textoSimples(veiculo)}*`],
    aviso: `Responda em *${prazo}*. Depois disso o pedido também vai para o próximo da fila, e quem aceitar primeiro atende. Sem resposta, você continua no seu lugar.`,
    acao: reserva ? 'Aceitar ou recusar' : volta ? 'Enviar os dois valores' : 'Enviar o valor', id: reserva?.id || q.id,
    link: linkPedidoMotorista(reserva?.id || q.id),
  }))
}

// Envia um DOCUMENTO (PDF) pelo Z-API. `document` aceita URL pública ou data
// URI base64 ('data:application/pdf;base64,...'). Best-effort: registra a falha
// e devolve o resultado, nunca lança — o envio do documento não pode derrubar
// o fluxo que o disparou (ex.: despacho).
async function sendDocument(phone, document, fileName, caption) {
  if (!isWhatsappEnabled() || !phone || !document) return { skipped: true }
  const { ZAPI_INSTANCE_ID, ZAPI_INSTANCE_TOKEN, ZAPI_CLIENT_TOKEN } = process.env
  const url = `${ZAPI_BASE}/instances/${ZAPI_INSTANCE_ID}/token/${ZAPI_INSTANCE_TOKEN}/send-document/pdf`
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Client-Token': ZAPI_CLIENT_TOKEN },
      body: JSON.stringify({
        phone: toZapiPhone(phone),
        document,
        fileName: fileName || 'documento.pdf',
        ...(caption ? { caption } : {}),
      }),
    })
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      console.error('[whatsapp] envio de PDF falhou', res.status, body.slice(0, 300))
      // `detail` volta para a tela do operador: sem a resposta crua do Z-API
      // não dá para saber se o problema é credencial, formato ou o número.
      return { error: true, status: res.status, detail: body.slice(0, 300) }
    }
    return await res.json().catch(() => ({ ok: true }))
  } catch (err) {
    console.error('[whatsapp] envio de PDF falhou:', err.message)
    return { error: true, detail: err.message }
  }
}

// Busca o telefone de um usuário (cliente ou operador) por id.
async function userPhone(supabase, userId) {
  if (!userId) return null
  const { data } = await supabase.from('users').select('phone').eq('id', userId).maybeSingle()
  return data?.phone || null
}

// Nome de um usuário por id (cliente/operador) — para os avisos do admin.
async function userName(supabase, userId) {
  if (!userId) return null
  const { data } = await supabase.from('users').select('full_name').eq('id', userId).maybeSingle()
  return data?.full_name || null
}

// Rótulo do meio de pagamento a partir do que o gateway devolve.
function metodoPagamento(payment) {
  const m = String(payment?.payment_method || payment?.method || '').toLowerCase()
  if (m.includes('pix')) return 'Pix'
  if (m.includes('card') || m.includes('cart') || m.includes('credit')) return 'Cartão'
  if (m.includes('boleto')) return 'Boleto'
  // Baixa manual do Admin em dinheiro ou transferência.
  return { dinheiro: 'Dinheiro', transferencia: 'Transferência' }[payment?.raw_response_json?.forma] || null
}

// Nome do serviço contratado (passeio/rota). Resolve via serviceDetails;
// cai no resumo tipo+rota se não achar.
async function nomeServico(supabase, booking) {
  try {
    const { attachServiceDetails } = await import('./serviceDetails.js')
    const [enriched] = await attachServiceDetails(supabase, [booking])
    if (enriched?.service_name) return enriched.service_name
  } catch { /* cai no resumo abaixo */ }
  const { tipo, rota } = bookingSummary(booking)
  return rota ? `${tipo} · ${rota}` : tipo
}

// Resumo para os avisos. No translado, a linha do serviço é a rota; no passeio,
// origin_text é só o ponto de embarque, então vai o NOME do passeio (antes o
// aviso dizia "Passeio / Pousada X" e ninguém sabia qual passeio era).
async function resumoDaReserva(supabase, booking) {
  const resumo = bookingSummary(booking)
  if (booking.service_type === 'transfer') return resumo
  const embarque = booking.pickup_place_name || booking.origin_text
  let nome = null
  try {
    const { attachServiceDetails } = await import('./serviceDetails.js')
    nome = (await attachServiceDetails(supabase, [booking]))[0]?.service_name || null
  } catch { /* sem o nome, fica só o tipo */ }
  return { ...resumo, rota: [nome, embarque && `📍 Embarque: ${embarque}`].filter(Boolean).join('\n') }
}

/**
 * Checa se um número TEM WhatsApp (Z-API phone-exists) — sem enviar mensagem.
 * Retorna { checked, exists }: checked=false quando o Z-API não está
 * configurado ou a consulta falhou (aí não dá para afirmar nada).
 */
export async function checkPhoneExists(phone) {
  if (!isWhatsappEnabled() || !phone) return { checked: false, exists: null }
  const { ZAPI_INSTANCE_ID, ZAPI_INSTANCE_TOKEN, ZAPI_CLIENT_TOKEN } = process.env
  const url = `${ZAPI_BASE}/instances/${ZAPI_INSTANCE_ID}/token/${ZAPI_INSTANCE_TOKEN}/phone-exists/${toZapiPhone(phone)}`
  try {
    const res = await fetch(url, { headers: { 'Client-Token': ZAPI_CLIENT_TOKEN } })
    if (!res.ok) return { checked: false, exists: null }
    const body = await res.json().catch(() => ({}))
    // Z-API responde { exists: true|false }
    if (typeof body.exists === 'boolean') return { checked: true, exists: body.exists }
    return { checked: false, exists: null }
  } catch (err) {
    console.error('[whatsapp] phone-exists falhou:', err.message)
    return { checked: false, exists: null }
  }
}

// Envia um PIN de localização de TESTE (centro de Jericoacoara) e devolve a
// resposta crua da Z-API — mesmo mecanismo (send-location) dos pins reais de
// embarque/estacionamento, para o painel conferir se o pin está chegando.
export async function sendTestLocation(phone) {
  if (!isWhatsappEnabled()) return { skipped: true, reason: 'Z-API não configurada' }
  const { ZAPI_INSTANCE_ID, ZAPI_INSTANCE_TOKEN, ZAPI_CLIENT_TOKEN } = process.env
  const url = `${ZAPI_BASE}/instances/${ZAPI_INSTANCE_ID}/token/${ZAPI_INSTANCE_TOKEN}/send-location`
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Client-Token': ZAPI_CLIENT_TOKEN },
      body: JSON.stringify({
        phone:     toZapiPhone(phone),
        title:     'Turiva — teste de localização 📍',
        address:   'Jericoacoara, Jijoca de Jericoacoara — CE',
        latitude:  '-2.7975',
        longitude: '-40.5137',
      }),
    })
    const body = await res.json().catch(() => ({}))
    return { ok: res.ok, status: res.status, body }
  } catch (err) {
    return { ok: false, error: err.message }
  }
}

// Envia pra 1 número e RETORNA o resultado da Z-API (usado no diagnóstico).
export async function sendTestMessage(phone) {
  if (!isWhatsappEnabled()) return { skipped: true, reason: 'Z-API não configurada' }
  const { ZAPI_INSTANCE_ID, ZAPI_INSTANCE_TOKEN, ZAPI_CLIENT_TOKEN } = process.env
  const url = `${ZAPI_BASE}/instances/${ZAPI_INSTANCE_ID}/token/${ZAPI_INSTANCE_TOKEN}/send-text`
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Client-Token': ZAPI_CLIENT_TOKEN },
      body: JSON.stringify({
        phone:   toZapiPhone(phone),
        message: '✅ Turiva — teste de integração WhatsApp. Se você recebeu isto, o Z-API está funcionando!',
      }),
    })
    const body = await res.json().catch(() => ({}))
    return { ok: res.ok, status: res.status, body }
  } catch (err) {
    return { ok: false, error: err.message }
  }
}

/**
 * WhatsApp para o AFILIADO — comissão gerada (reserva indicada foi PAGA).
 * Regra do produto: comissão só existe após o pagamento; este aviso sai no
 * mesmo evento. Fire-and-forget: erros logados, nunca derrubam a aprovação.
 */
export async function notifyAffiliateCommission(supabase, { affiliateId, booking, amount }) {
  if (isPrivateOperatorFixture(booking?.id)) return { skipped: true, reason: 'homologação' }
  if (!isWhatsappEnabled() || !affiliateId || !booking) return { skipped: true }

  const phone = await userPhone(supabase, affiliateId)
  if (!phone) return { skipped: true, reason: 'afiliado sem telefone' }

  const { tipo, data } = bookingSummary(booking)
  const message =
    `*TURIVA* · Você ganhou uma comissão! 🤑\n` +
    `\n` +
    `Uma reserva indicada por você acabou de ser *paga*:\n` +
    `${tipo} · 🗓 ${data} · 🔖 ${booking.booking_code || '-'}\n` +
    `\n` +
    `💰 Sua comissão: *${fmtBRL(amount)}*\n` +
    `Pagamos via PIX nos dias *5 e 20*, depois que o serviço é concluído.\n` +
    `\n` +
    `Acompanhe no app: ${TURISTA_APP}/afiliado\n` +
    `Continue divulgando — divulgou, ganhou! 🚀`

  await sendToMany([phone], message)
}

/** WhatsApp para o AFILIADO — o Admin fez o PIX da comissão e marcou como pago. */
export async function notifyAffiliatePaid(supabase, { affiliateId, bookingCode, amount, quantidade = 1 }) {
  if (!isWhatsappEnabled() || !affiliateId) return { skipped: true }
  const phone = await userPhone(supabase, affiliateId)
  if (!phone) return { skipped: true, reason: 'afiliado sem telefone' }

  await sendToMany([phone],
    `*TURIVA* · Comissão paga 💸\n` +
    `\n` +
    `O PIX da sua comissão foi feito: *${fmtBRL(amount)}*\n` +
    `🔖 ${quantidade > 1 ? `${quantidade} reservas indicadas por você` : `Reserva ${bookingCode || '-'}`}\n` +
    `\n` +
    `Veja no app: ${TURISTA_APP}/afiliado\n` +
    `Obrigado por divulgar! 🚀`)
}

/**
 * WhatsApp para o AFILIADO — comissão CANCELADA (a reserva indicada foi
 * cancelada, ou seja, o serviço não foi realizado). Transparência: o afiliado
 * já tinha sido avisado da comissão, então precisa saber que ela caiu.
 * Fire-and-forget: erros logados, nunca derrubam o cancelamento.
 */
export async function notifyAffiliateCommissionCancelled(supabase, { affiliateId, booking, amount }) {
  if (isPrivateOperatorFixture(booking?.id)) return { skipped: true, reason: 'homologação' }
  if (!isWhatsappEnabled() || !affiliateId || !booking) return { skipped: true }

  const phone = await userPhone(supabase, affiliateId)
  if (!phone) return { skipped: true, reason: 'afiliado sem telefone' }

  const { tipo, data } = bookingSummary(booking)
  const message =
    `*TURIVA* · Comissão cancelada\n` +
    `\n` +
    `Uma reserva indicada por você foi *cancelada* e o serviço não será realizado:\n` +
    `${tipo} · 🗓 ${data} · 🔖 ${booking.booking_code || '-'}\n` +
    `\n` +
    `❌ Comissão cancelada: *${fmtBRL(amount)}*\n` +
    `Como a comissão só vale para serviços realizados, esse valor não entra no seu repasse.\n` +
    `\n` +
    `Suas outras indicações seguem normalmente: ${TURISTA_APP}/afiliado\n` +
    `Continue divulgando! 🚀`

  await sendToMany([phone], message)
}

/**
 * WhatsApp da solicitação nova para as agências que a veem no painel: mesmo
 * veículo, serviço ligado e CIDADE. `reservas`: as do mesmo pedido (carrinho), que
 * vão numa mensagem só. Admin não recebe aqui; só após a expiração
 * (notifyAdminExpiredBooking). Erros são logados, nunca derrubam o fluxo.
 */
export async function notifyOperatorsNewBooking(supabase, booking, { exceto = null, reservas = null } = {}) {
  if (isPrivateOperatorFixture(booking?.id)) return { skipped: true, reason: 'homologação' }
  if (!isWhatsappEnabled() || !booking) return { skipped: true }

  // Item 17: só os operadores com a FROTA compatível (não desabilitaram os
  // veículos da reserva). Ex.: helicóptero/UTV não notificam quem não opera.
  const { agenciasDaReserva } = await import('./fleet.js')
  const porAgencia = new Map()
  for (const b of reservas?.length ? reservas : [booking]) {
    for (const op of await agenciasDaReserva(supabase, b.id)) {
      if ([exceto].flat().includes(op.id)) continue
      if (!porAgencia.has(op.id)) porAgencia.set(op.id, { ...op, reservas: [] })
      porAgencia.get(op.id).reservas.push(b)
    }
  }
  if (!porAgencia.size) return { skipped: true }

  // Quem vê os mesmos serviços recebe o mesmo texto.
  const turmas = new Map()
  for (const op of porAgencia.values()) {
    const chave = op.reservas.map((b) => b.id).join()
    if (!turmas.has(chave)) turmas.set(chave, [])
    turmas.get(chave).push(op)
  }
  for (const ops of turmas.values()) {
    const [{ reservas: dela }] = ops
    const message = avisoDePedido({
      chamada: 'Nova solicitação', linhas: await linhasDasReservas(supabase, dela), acao: 'Ver e aceitar', id: dela[0].id,
      aviso: booking.status_commercial === 'paid' ? 'O cliente já pagou e espera uma agência para atender. Quem aceitar primeiro atende.' : porAgencia.size > 1 ? 'O cliente está esperando. Outras agências também receberam: quem aceitar primeiro atende.' : 'O cliente está esperando o aceite para poder pagar.',
    })
    await sendToMany(ops.map((op) => op.phone), message)
    await avisarVendedores(supabase, ops.map((op) => op.id), message, { bookingId: dela[0].id })
  }
}

// Modal de um translado PERSONALIZADO. É de rua por natureza: os translados
// aéreos são rotas fixas (migration 067), não cotação livre. Constante e não
// campo do formulário porque o cliente não escolhe meio ao pedir cotação — se
// um dia escolher, isto vira uma coluna em `transfer_quotes`.
const MODAL_DA_COTACAO = 'terrestre'

/**
 * WhatsApp pras operadores — nova cotação de translado personalizado.
 * Diferente da reserva: a coop precisa abrir e enviar o PREÇO, não só aceitar.
 */
// Aviso complementar ao Admin escolhido no servidor. O contato privado
// permanece exclusivo do Admin; as agências recebem só dados da cotação.
async function enviarCotacaoPrivada([phone], message) {
  const { ZAPI_INSTANCE_ID, ZAPI_INSTANCE_TOKEN, ZAPI_CLIENT_TOKEN } = process.env
  const url = `${ZAPI_BASE}/instances/${ZAPI_INSTANCE_ID}/token/${ZAPI_INSTANCE_TOKEN}/send-text`
  try {
    const resposta = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Client-Token': ZAPI_CLIENT_TOKEN },
      body: JSON.stringify({ phone, message }),
    })
    if (!resposta.ok) throw new Error()
  } catch {
    // Não inclua URL, token, contato nem corpo no log do erro.
    throw new Error('Provedor não aceitou o aviso privado da cotação')
  }
}

// A confirmação de recebimento não confirma reserva nem interfere na resposta da API.
export function notifyClientQuoteReceived(supabase, userId, idaVolta = false) {
  void enviarAvisoCotacaoRecebida(supabase, userId, {
    ativo: isWhatsappEnabled(), enviar: enviarCotacaoPrivada, idaVolta,
  }).catch(() => console.error('[whatsapp] aviso de recebimento da cotação falhou'))
}

export async function notifyPrivateAdminQuote(supabase, quote, tipo, { enviar = enviarCotacaoPrivada } = {}) {
  const id = process.env.TURIVA_COTACAO_WHATSAPP_ADMIN_ID || ''
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id) || !quote?.user_id) return { skipped: true }
  const contatoId = process.env.TURIVA_COTACAO_WHATSAPP_CONTATO_ID || ''
  const contatoHash = process.env.TURIVA_COTACAO_WHATSAPP_CONTATO_HASH || ''
  const contatoSeparado = Boolean(contatoId || contatoHash)
  if (contatoSeparado && (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(contatoId)
    || !/^[a-f\d]{64}$/.test(contatoHash))) return { skipped: true }
  let admin = supabase.from('users').select('id, phone').eq('id', id)
    .eq('user_type', 'admin').eq('is_active', true)
  if (!contatoSeparado) admin = admin.eq('phone_verified', true)
  const responsavel = await admin.maybeSingle()
  if (responsavel.error) throw new Error('Consulta do administrador da cotação falhou')
  if (!responsavel.data) return { skipped: true }
  let telAdmin = toZapiPhone(responsavel.data.phone)
  if (contatoSeparado) {
    // Contato de avisos, não identidade de login. Mudança de número, conta
    // desativada ou perda da verificação interrompem os envios.
    const vinculo = await supabase.from('users').select('phone, phone_e164')
      .eq('id', contatoId).eq('is_active', true).eq('phone_verified', true).maybeSingle()
    if (vinculo.error) throw new Error('Consulta do contato privado da cotação falhou')
    telAdmin = toZapiPhone(vinculo.data?.phone_e164 || vinculo.data?.phone)
    if (createHash('sha256').update(telAdmin).digest('hex') !== contatoHash) return { skipped: true }
  }
  if (!/^55[1-9]\d9\d{8}$/.test(telAdmin)) return { skipped: true }
  const cliente = await supabase.from('users').select('phone, full_name').eq('id', quote.user_id)
    .eq('is_active', true).eq('phone_verified', true).maybeSingle()
  if (cliente.error) throw new Error('Consulta do contato verificado da cotação falhou')
  const telCliente = toZapiPhone(cliente.data?.phone)
  const limpar = (valor, max = 180) => String(valor ?? '').slice(0, max * 2)
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, '[link removido]')
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, ' ').trim().slice(0, max)
  const volta = tipo === 'Translado' ? voltaSolicitadaWhatsApp(quote) : null
  const paradas = tipo === 'Passeio' && Array.isArray(quote.stops) ? quote.stops.slice(0, 20)
    .map(s => limpar(s?.name, 115)).filter(Boolean) : []
  const trecho = tipo === 'Passeio' ? quote.origin_place_name
    : [quote.origin_place_name, quote.destination_place_name].filter(Boolean).join(' → ')
  // Mensagem em blocos (dono, 16/12/2026): o essencial em cima, o pedido do
  // cliente e o contato em seções próprias, a referência no fim. Negrito e
  // itálico são os do WhatsApp (*texto* e _texto_).
  const SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
  const dataBR = (() => {
    const iso = limpar(quote.service_date, 10)
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
    if (!m) return iso
    const dia = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)).getUTCDay()
    return SEMANA[dia] + ', ' + m[3] + '/' + m[2] + '/' + m[1]
  })()
  const hora = limpar(quote.service_time, 5)
  const veiculo = quote.vehicle_type ? limpar(quote.vehicle_type) : ''
  const iconeTipo = /helic/i.test(veiculo) ? '🚁' : tipo === 'Passeio' ? '🧭' : '🚐'
  const pessoas = Number(quote.people_count) || 0
  // As observações chegam como "Descrição do passeio: … · Serviços: … · texto
  // livre". Cada parte vai para o bloco certo: serviços junto do veículo, a
  // descrição no roteiro e só o que o cliente escreveu em "Pedido do cliente".
  const partesNota = String(quote.special_notes || '').split(' · ').map(p => p.trim()).filter(Boolean)
  const tirarNota = (rotulo) => {
    const i = partesNota.findIndex(p => p.toLowerCase().startsWith(rotulo.toLowerCase() + ':'))
    return i < 0 ? '' : partesNota.splice(i, 1)[0].slice(rotulo.length + 1).trim()
  }
  const servicosNota = tirarNota('Serviços')
  const descricaoNota = tirarNota('Descrição do passeio')
  const veiculosNota = tirarNota('Veículos')
  const semTransporte = /\(sem transporte\)/i.test(servicosNota)
  const servicosTexto = servicosNota.replace(/\s*\(sem transporte\)/i, '')
    .split(' + ').map(n => n.trim()).filter(Boolean)
    .map(n => n === n.toUpperCase() ? n.charAt(0) + n.slice(1).toLowerCase() : n).join(' + ')
  const blocos = [
    ['🧡 *TURIVA · ' + (quote.quote_round_trip ? 'Nova cotação de ida e volta' : 'Nova cotação') + '*',
      iconeTipo + ' ' + tipo + (quote.tour_name ? ': *' + limpar(quote.tour_name) + '*' : '')],
    ['📅 *' + dataBR + ' às ' + hora + '* (Fortaleza)',
      '👥 ' + limpar(quote.people_count, 4) + (pessoas === 1 ? ' passageiro' : ' passageiros')
        + (quote.luggage_count > 0 ? ' · 🧳 ' + limpar(quote.luggage_count, 4) + ' bagagens' : ''),
      veiculosNota ? '🚙 Veículos desejados: ' + limpar(veiculosNota, 300)
        : veiculo ? '🚙 Veículo desejado: ' + veiculo
        : semTransporte ? '🚙 Sem transporte' : '',
      servicosTexto ? '🧑‍🏫 Serviços: ' + limpar(servicosTexto, 200) : ''],
    [tipo === 'Passeio' ? '📍 *Roteiro*' : '📍 *Trajeto*',
      trecho ? (volta ? 'Ida solicitada: ' : tipo === 'Passeio' ? 'Partida: ' : 'Rota: ') + limpar(trecho, 350) : '',
      ...paradas.map((nome, i) => (i + 1) + '. ' + nome),
      descricaoNota ? 'Paradas: ' + limpar(descricaoNota, 400) : '',
      volta ? 'Volta solicitada: ' + limpar(volta.origem, 150) + ' → ' + limpar(volta.destino, 150) + ', ' + volta.data + ' às ' + volta.hora + ' (Fortaleza). Ainda não confirmada.' : '',
      quote.origin_address_text ? 'Embarque: ' + limpar(quote.origin_address_text) : '',
      quote.destination_address_text ? 'Destino: ' + limpar(quote.destination_address_text) : ''],
    partesNota.length ? ['📝 *Pedido do cliente*', limpar(partesNota.join('\n'), 800)] : [],
    ['👤 *Cliente*',
      /^55[1-9]\d9\d{8}$/.test(telCliente)
        ? limpar(cliente.data.full_name) + '\nWhatsApp verificado: +' + telCliente
        : 'WhatsApp do cliente não verificado. Consulte o pedido no painel.'],
    [quote.quote_round_trip ? '⚠️ _Defina os dois valores no mesmo pedido. Este aviso não confirma serviço nem pagamento._'
      : '⚠️ _Negocie manualmente. Este aviso não confirma serviço nem pagamento._',
      'Referência: ' + limpar(quote.quote_round_trip?.group_id || quote.id, 64)],
  ]
  // Bloco sem conteúdo além do título (ex.: trajeto vazio) não aparece.
  const msg = blocos.map(b => b.filter(Boolean)).filter(b => b.length > 1 || (b.length === 1 && !/^📍/.test(b[0])))
    .map(b => b.join('\n')).join('\n\n')
  await enviar([telAdmin], msg)
  return { skipped: false }
}

function cotacaoPrivadaAtiva() {
  return process.env.TURIVA_COTACAO_WHATSAPP_PRIVADO === '1'
}

export async function notifyOperatorsNewQuote(supabase, quote) {
  if (!isWhatsappEnabled() || !quote) return { skipped: true }
  const avisoAdmin = cotacaoPrivadaAtiva() ? await notifyPrivateAdminQuote(supabase, quote, 'Translado').catch(() => ({ skipped: true })) : { skipped: true }

  // Cotação nasce SEM veículo — o cliente só diz de onde, para onde e quando —
  // então o filtro por veículo não tem no que se apoiar. O corte é o MODAL:
  // o da rota da vitrine ou, no personalizado, de rua: o operador que só voa não
  // deve receber pedido de buggy, nem o de buggy o de voo.
  const { operadoresDaCotacao } = await import('./fleet.js')
  const operators = await operadoresDaCotacao(supabase, MODAL_DA_COTACAO, { service_type: 'transfer', service_id: quote.route_id, region_id: quote.region_id, special_notes: quote.special_notes })

  if (!operators?.length) return avisoAdmin

  if (quote.quote_round_trip) {
    const volta = voltaSolicitadaWhatsApp(quote)
    if (!volta) return { skipped: true }
    const limpar = s => ocultarContatoTexto(String(s || '')).replace(/\b(?:https?:\/\/|www\.)\S+/gi, '[link removido]')
      .replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim().slice(0, 150)
    const msg = avisoDePedido({
      chamada: 'Nova cotação de ida e volta', acao: 'Enviar os dois valores', id: quote.id,
      linhas: [
        'Ida: ' + limpar(quote.origin_place_name) + ' → ' + limpar(quote.destination_place_name),
        '🗓 ' + dataCivilWhatsApp(quote.service_date) + ' às ' + limpar(quote.service_time),
        'Volta: ' + limpar(volta.origem) + ' → ' + limpar(volta.destino),
        '🗓 ' + volta.data + ' às ' + volta.hora,
        '👥 ' + quantasPessoas(quote.people_count),
        veiculosDaNota(quote.special_notes) && '🚙 ' + limpar(veiculosDaNota(quote.special_notes)),
      ],
      aviso: 'Defina os dois valores no mesmo pedido. A Turiva manda a proposta ao cliente com o link para aceitar e pagar.',
    })
    const enviado = await sendToMany(operators.map((op) => op.phone), msg)
    await avisarVendedores(supabase, operators.map((op) => op.id), msg, { regiao: quote.region_id })
    return enviado
  }

  const message = avisoDePedido({
    chamada: 'Nova cotação', acao: 'Enviar o valor', id: quote.id, aviso: COMO_COTAR,
    // Rota sob cotação (128): a vitrine já tinha esta rota — diz qual é.
    linhas: linhasDaCotacao({ titulo: quote.route_label ? 'Translado da vitrine (sob cotação)' : 'Translado privativo',
      rota: [quote.origin_place_name, quote.destination_place_name].filter(Boolean).join(' → '),
      quando: diaEHora(quote.service_date, quote.service_time), pessoas: quote.people_count, veiculos: veiculosDaNota(quote.special_notes) }),
  })

  await sendToMany(operators.map((op) => op.phone), message)
  await avisarVendedores(supabase, operators.map((op) => op.id), message, { regiao: quote.region_id })
}

// Roteiro em texto (ponto de partida + paradas) para as mensagens de passeio.
// `marcarOutro`: para a cooperativa, o destino escrito pelo cliente (fora da
// lista do admin) vem marcado — é ele que pede avaliação.
function roteiroTexto(quote, { marcarOutro = false } = {}) {
  const paradas = Array.isArray(quote?.stops)
    ? quote.stops.filter((s) => s?.name).map((s) => (marcarOutro && s.outro ? `${s.name} (outro destino)` : s.name))
    : []
  return [quote?.origin_place_name, ...paradas].filter(Boolean).join(' → ')
}

// WhatsApp pras operadores — nova cotação de PASSEIO personalizado. Como o
// translado livre, a coop precisa abrir e enviar o PREÇO (não só aceitar).
export async function notifyOperatorsNewTourQuote(supabase, quote) {
  if (!isWhatsappEnabled() || !quote) return { skipped: true }
  const avisoAdmin = cotacaoPrivadaAtiva() ? await notifyPrivateAdminQuote(supabase, quote, 'Passeio').catch(() => ({ skipped: true })) : { skipped: true }
  // O corte é o meio do passeio ou dos veículos pedidos; sem nenhum, é de rua.
  const { operadoresDaCotacao } = await import('./fleet.js')
  const operators = await operadoresDaCotacao(supabase, MODAL_DA_COTACAO, { service_type: 'tour', service_id: quote.tour_id, vehicle_type: quote.vehicle_type, special_notes: quote.special_notes, region_id: quote.region_id })
  if (!operators?.length) return avisoAdmin
  const message = avisoDePedido({
    chamada: 'Nova cotação de passeio', acao: 'Enviar o valor', id: quote.id, aviso: COMO_COTAR,
    // Passeio sob cotação (128): o nome do passeio é a etiqueta do pedido.
    linhas: linhasDaCotacao({ titulo: quote.tour_name || 'Passeio personalizado', rota: roteiroTexto(quote, { marcarOutro: true }),
      quando: diaEHora(quote.service_date, quote.service_time), pessoas: quote.people_count, veiculos: quote.vehicle_type }),
  })
  await sendToMany(operators.map((op) => op.phone), message)
  await avisarVendedores(supabase, operators.map((op) => op.id), message, { regiao: quote.region_id })
}

// Texto escrito pelo cliente: uma linha, sem link nem formatação.
const textoSimples = (v) => String(v || '').replace(/\b(?:https?:\/\/|www\.)\S+/gi, '').replace(/[*_~`\s]+/g, ' ').trim().slice(0, 300)
// Pedido feito na loja da agência: vai só para o WhatsApp de atendimento dela (sem ele,
// o do cadastro). `reservas`: o que foi comprado; na cotação vêm título, rota e data.
export async function notifyAgenciaPedidoLoja(supabase, agencia, { reservas, id, regiao, ...cotacao }) {
  if (!isWhatsappEnabled() || !agencia) return { skipped: true }
  const phone = agencia.loja?.whatsapp || await userPhone(supabase, agencia.id)
  const linhas = reservas ? await linhasDasReservas(supabase, reservas) : linhasDaCotacao(cotacao)
  const alvo = reservas ? reservas[0].id : id
  const texto = (loja, quem) => avisoDePedido({
    chamada: `${reservas ? 'Novo pedido' : 'Nova cotação'} na ${loja}`, linhas, id: alvo, acao: reservas ? 'Ver e aceitar' : acaoDaCotacao(cotacao),
    aviso: `Só ${quem} recebeu este pedido. ${reservas ? 'Aceite para o cliente poder pagar.' : COMO_COTAR}`,
  })
  if (phone) await sendToMany([phone], texto('sua loja', 'a sua agência'))
  await avisarVendedores(supabase, [agencia.id], texto('loja da agência', 'a agência'), reservas ? { bookingId: alvo } : { regiao })
  return phone ? undefined : { skipped: true }
}

// Pedido do site oficial para um serviço que a agência criou, ou vendido pelo valor
// dela (`menor`): ela sabe primeiro. `minutos`: até quando só ela pode aceitar.
export async function notifyDonoDoServico(supabase, donoId, { reservas, id, minutos, menor = false, empate = false, regiao, ...cotacao }) {
  if (!isWhatsappEnabled()) return { skipped: true }
  const phone = await userPhone(supabase, donoId)
  const linhas = reservas ? await linhasDasReservas(supabase, reservas) : linhasDaCotacao(cotacao)
  const alvo = reservas ? reservas[0].id : id
  const texto = (vendedor) => {
    const quem = vendedor ? 'A agência' : 'Você'
    return avisoDePedido({
      chamada: reservas ? 'Nova solicitação' : 'Nova cotação', id: alvo, acao: reservas ? 'Ver e aceitar' : acaoDaCotacao(cotacao),
      linhas,
      aviso: (menor ? `🧡 Pedido pelo ${vendedor ? 'valor da agência' : 'seu valor'}, o menor do site.\n` : `🧡 Pediram um serviço ${vendedor ? 'da agência' : 'seu'}.\n`) + (!reservas ? `Só ${quem.toLowerCase()} recebeu este pedido. ${COMO_COTAR}`
        : empate ? `Outra agência tem o mesmo valor e também recebeu: *quem aceitar primeiro atende*.`
        : minutos ? `${quem} tem *${minutos} minutos* para aceitar antes que o pedido abra para outras agências.`
          : `Só ${quem.toLowerCase()} recebeu este pedido. Aceite para o cliente poder pagar.`),
    })
  }
  await avisarVendedores(supabase, [donoId], texto(true), reservas ? { bookingId: alvo } : { regiao })
  if (!phone) return { skipped: true }
  await sendToMany([phone], texto(false))
}

// Cotação de passeio precificada → cliente vê o valor e decide.
export async function notifyClientTourQuoteReady(supabase, quote, loja = null) {
  if (!isWhatsappEnabled() || !quote) return { skipped: true }
  const phone = await userPhone(supabase, quote.user_id)
  if (!phone) return { skipped: true }
  const rota = roteiroTexto(quote)
  const message =
    `*${marca(loja)}* · Cotação de passeio pronta 💸\n` +
    `\n` +
    `Seu passeio personalizado foi precificado!\n` +
    `${rota ? `${rota}\n` : ''}` +
    `💰 *${fmtBRL(quote.quoted_price)}*\n` +
    (loja ? linhaVendedor(await assinatura(supabase, { tipo: 'passeio', quoteId: quote.id })) : '') +
    `\n` +
    `Aceite e pague para confirmar (válido por tempo limitado).`
  await enviarComLink(phone, message, 'Ver cotação', linkMyBookings(loja))
}

/**
 * WhatsApp para o(s) admin(s) — solicitação que ninguém aceitou em 24h.
 * Chamado de forma lazy pelo /api/operator/bookings ao detectar expiradas
 * ainda sem aviso (flag bookings.admin_notified_expired_at).
 */
export async function notifyAdminExpiredBooking(supabase, booking) {
  if (isPrivateOperatorFixture(booking?.id)) return { skipped: true, reason: 'homologação' }
  if (!isWhatsappEnabled() || !booking) return { skipped: true }

  const { data: admins } = await supabase
    .from('users')
    .select('phone')
    .eq('user_type', 'admin')
    .eq('is_active', true)

  if (!admins?.length) return { skipped: true }

  const { tipo, rota, data } = await resumoDaReserva(supabase, booking)
  const message =
    `*TURIVA* · Solicitação sem operador ⚠️\n` +
    `\n` +
    `Nenhum operador aceitou em 24h.\n` +
    `${tipo}${rota ? `\n${rota}` : ''}\n` +
    `🗓 ${data}\n` +
    `🔖 ${booking.booking_code || '-'}\n` +
    `\n` +
    `Assuma como operador para não perder o atendimento.\n` +
    `👉 Abrir: ${linkCoopRides()}`

  await sendToMany(admins.map((a) => a.phone), message)
}

// Telefones de todos os admins ativos (para os avisos financeiros).
async function adminPhones(supabase) {
  const { data } = await supabase.from('users')
    .select('phone').eq('user_type', 'admin').eq('is_active', true)
  return (data || []).map((a) => a.phone).filter(Boolean)
}

// Admin — pagamento APROVADO. Mensagem rica: valor, cliente, operador que
// aceitou e o serviço. Em carrinho/combo dispara uma por serviço (cada serviço
// pode ter um operador diferente), espelhando o aviso interno. O valor é o do
// SERVIÇO (booking.total_amount), não o total do carrinho.
export async function notifyAdminPaymentApproved(supabase, { booking, payment = null }) {
  if (isPrivateOperatorFixture(booking?.id)) return { skipped: true, reason: 'homologação' }
  if (!isWhatsappEnabled() || !booking) return { skipped: true }
  const fones = await adminPhones(supabase)
  if (!fones.length) return { skipped: true }

  const [cliente, operador, servico] = await Promise.all([
    userName(supabase, booking.user_id),
    userName(supabase, booking.operator_id),
    nomeServico(supabase, booking),
  ])
  const { data } = bookingSummary(booking)
  const sinal  = payment?.sinal || null
  const parcial = sinal?.saldo > 0   // sinal de 100% = pagou tudo
  const noFim  = booking.service_type === 'rental' ? 'na entrega do veículo' : 'no embarque'
  const valor  = fmtBRL(sinal ? sinal.sinal / 100 : booking.total_amount ?? payment?.amount_gross)
  const metodo = metodoPagamento(payment)

  const message =
    `*TURIVA* · ${parcial ? 'Sinal recebido' : 'Pagamento aprovado'} 💰\n` +
    `\n` +
    `💰 *${valor}*${metodo ? ` · ${metodo}` : ''}\n` +
    (parcial ? `🧾 Total ${fmtBRL(sinal.total / 100)} · saldo de ${fmtBRL(sinal.saldo / 100)} ${noFim}\n` : sinal ? `🧾 Valor completo, sem saldo ${noFim}\n` : '') +
    `🙋 Cliente: ${cliente || '—'}\n` +
    `🧭 Operador: ${operador || 'a definir'}\n` +
    `🎟 Serviço: ${servico}\n` +
    `🗓 ${data}\n` +
    `🔖 ${booking.booking_code || '-'}`
  await sendToMany(fones, message)
  return { sent: true }
}

// Admin — pagamento RECUSADO. Enriquece com cliente/operador/serviço quando dá
// para carregar a reserva (as recusas disparam em vários pontos, nem sempre com
// o booking em mãos — por isso aceita bookingId e busca o resto). `valor` chega
// já formatado (ex.: "R$ 350,00").
export async function notifyAdminPaymentRejected(supabase, { booking = null, bookingId = null, code = null, valor = null, motivo = null }) {
  if (isPrivateOperatorFixture(booking?.id) || isPrivateOperatorFixture(bookingId)) return { skipped: true, reason: 'homologação' }
  if (!isWhatsappEnabled()) return { skipped: true }
  const fones = await adminPhones(supabase)
  if (!fones.length) return { skipped: true }

  let bk = booking
  if (!bk && bookingId) {
    const { data } = await supabase.from('bookings')
      .select('id, user_id, operator_id, total_amount, booking_code, service_type, service_id, service_date, origin_text, destination_text')
      .eq('id', bookingId).maybeSingle()
    bk = data || null
  }

  let cliente = null, operador = null, servico = null, codigo = code
  if (bk) {
    ;[cliente, operador, servico] = await Promise.all([
      userName(supabase, bk.user_id),
      userName(supabase, bk.operator_id),
      nomeServico(supabase, bk),
    ])
    codigo = codigo || bk.booking_code
  }

  const message =
    `*TURIVA* · Pagamento recusado ⚠️\n` +
    `\n` +
    (valor    ? `💰 ${valor}\n` : '') +
    (cliente  ? `🙋 Cliente: ${cliente}\n` : '') +
    (operador ? `🧭 Operador: ${operador}\n` : '') +
    (servico  ? `🎟 Serviço: ${servico}\n` : '') +
    (codigo   ? `🔖 ${codigo}\n` : '') +
    (motivo   ? `❌ Motivo: ${motivo}` : 'Uma tentativa de pagamento foi recusada.')
  await sendToMany(fones, message)
  return { sent: true }
}

// ── ORDEM DE SERVIÇO (Despacho) ────────────────────────
// Ao confirmar o despacho, envia a OS automaticamente via Z-API para o CLIENTE
// (dados do veículo/motorista) e para o MOTORISTA (dados da corrida/cliente).
// Envia o PDF da Ordem de Serviço ao cliente e ao motorista. Chamado por um
// endpoint PRÓPRIO (/operational/:id/os-pdf), depois que o despacho já
// aconteceu — o anexo nunca entra no caminho crítico do despacho.
// O PDF é gerado no app do operador (orderPDF.js) e chega em base64, então o
// documento enviado é exatamente o que a coop vê, sem duplicar layout aqui.
export async function sendOsPdf(supabase, { booking, driverPhone, pdfBase64 }) {
  if (isPrivateOperatorFixture(booking?.id)) return { skipped: true, reason: 'homologação' }
  if (!isWhatsappEnabled()) return { skipped: true, reason: 'whatsapp desligado' }
  if (!booking || !pdfBase64) return { skipped: true, reason: 'sem PDF' }

  const file = pdfBase64.startsWith('data:')
    ? pdfBase64
    : `data:application/pdf;base64,${pdfBase64}`
  const name = `OS-${booking.booking_code || 'turiva'}.pdf`

  // O Z-API espera DDI+DDD+número. O telefone do motorista é digitado à mão no
  // despacho e costuma vir sem o 55 — mesma normalização que o app já faz ao
  // compartilhar a OS manualmente (≤11 dígitos = número local → prefixa 55).
  const comDDI = (p) => {
    const d = String(p || '').replace(/\D/g, '')
    return d && d.length <= 11 ? `55${d}` : d
  }

  const alvos = []
  const clientePhone = await userPhone(supabase, booking.user_id)
  if (clientePhone) alvos.push(comDDI(clientePhone))
  if (driverPhone)  alvos.push(comDDI(driverPhone))
  if (alvos.length === 0) return { skipped: true, reason: 'sem telefone' }

  const results = await Promise.all(
    alvos.map(async (p) => ({ phone: p, ...(await sendDocument(p, file, name, 'Ordem de Serviço')) })),
  )
  const enviados = results.filter((r) => r && !r.error && !r.skipped).length
  const falhas   = results.filter((r) => r?.error)
  return {
    sent:  enviados,
    total: alvos.length,
    kb:    Math.round((file.length * 0.75) / 1024),
    ...(falhas.length ? { error: falhas[0].detail || 'falha no envio', status: falhas[0].status } : {}),
  }
}

export async function notifyDispatchOS(supabase, { booking, assignment }) {
  if (isPrivateOperatorFixture(booking?.id)) return { skipped: true, reason: 'homologação' }
  if (!isWhatsappEnabled() || !booking) return { skipped: true }
  // Link da OS (não o PDF): o anexo em base64 estourava o limite de corpo da
  // API. O link abre a OS no navegador, com opção de baixar em PDF.
  // O do cliente é outro link: a cópia dele não traz o recado para o motorista.
  let osUrl = null, osUrlCliente = null
  try {
    const { signOsToken } = await import('../lib/osToken.js')
    osUrl = linkOs(signOsToken(booking.id))
    osUrlCliente = linkOs(signOsToken(booking.id, { via: 'cliente' }))
  } catch (e) {
    console.error('[whatsapp] não foi possível gerar o link da OS:', e.message)
  }
  if (!osUrl || !osUrlCliente) return { sent: false, reason: 'link_indisponivel' }
  let clienteAceito = false, executorAceito = false
  const { tipo, data } = bookingSummary(booking)
  // Qual passeio é: sem isto a mensagem dizia só "Passeio Privativo". No
  // translado, embarque e destino já contam.
  const servico    = booking.service_type === 'tour' ? await nomeServico(supabase, { ...booking, origin_text: null, destination_text: null }) : null
  const linhaServico = servico && servico !== tipo ? `🎟 ${servico}\n` : ''
  const hora       = booking.service_time ? booking.service_time.slice(0, 5) : null
  const quando     = `${data}${hora ? ` às ${hora}` : ''}`
  const veiculo    = assignment?.real_vehicle_text || '—'
  const papel      = papelDe(assignment)   // motorista, guia ou piloto (132)
  const motorista  = assignment?.driver_name || '—'
  const motoFone   = assignment?.driver_phone || ''
  const obs        = assignment?.dispatch_notes ? `\n📝 ${assignment.dispatch_notes}` : ''
  // Pagou só o sinal: as duas vias dizem quanto falta acertar no embarque.
  const saldo      = (await saldosDasReservas(supabase, [booking.id])).get(booking.id)
  const falta      = saldo && !saldo.saldo_recebido && saldo.saldo_centavos > 0 ? fmtBRL(saldo.saldo_centavos / 100) : null
  const pagouTudo  = saldo?.saldo_centavos === 0
  const embarque   = booking.origin_text || booking.pickup_place_name || ''
  const destino    = booking.destination_text || booking.destination_place_name || ''
  const modo       = booking.booking_mode === 'private' ? ` Privativo` : booking.booking_mode === 'shared' ? ` Compartilhado` : ''
  const prestador = await buscarPrestadorOs(supabase, booking.operator_id).catch(() => null)
  const nomePrestador = prestador?.name ? String(prestador.name).replace(/[\r\n*]/g, ' ').trim() : 'Prestador a confirmar'


  // Venda atendida por um vendedor: as duas vias dizem quem é e como falar.
  // Na cooperativa quem atende é quem executa: o nome já está na linha de cima.
  const atende     = await assinatura(supabase, { bookingId: booking.id })
  const vendedor   = atende?.cargo && String(atende.nome).trim() === String(motorista).trim() ? null : atende

  // Cliente
  const clienteOriginal = await userPhone(supabase, booking.user_id)
  const clientePhone = foneDespachoWhatsapp(clienteOriginal) || clienteOriginal
  if (clientePhone) {
    const msg =
      `*Ordem de Serviço* · Tudo pronto para o seu ${tipo.toLowerCase()}! 🎉\nPrestador: *${nomePrestador}*\n\n` + linhaServico +
      `📅 ${quando}\n` +
      (embarque ? `📍 Embarque: ${embarque}\n` : '') +
      (destino  ? `🏁 Destino: ${destino}\n` : '') +
      (papel.veiculo ? `${papel.emoji} ${papel.veiculo}: ${veiculo}\n` : '') +
      `👤 ${papel.nome}: ${motorista}${motoFone ? ` — ${foneLegivel(motoFone)}` : ''}\n` +
      (falta ? `💰 Saldo a pagar no embarque: *${falta}* (o sinal já está pago)\n` : '') +
      linhaVendedor(vendedor, { contato: true }) +
      `🔖 ${booking.booking_code}` +
      `\n\n📄 Ordem de Serviço: ${osUrlCliente}` +
      `\n\nQualquer dúvida, é só chamar. Boa viagem! 🌴`
    clienteAceito = await sendToMany([clientePhone], msg)
  }

  // Motorista (a OS)
  if (motoFone) {
    const { data: cli } = await supabase.from('users')
      .select('full_name, phone').eq('id', booking.user_id).maybeSingle()
    const texto = (colega) =>
      `*Ordem de Serviço* 🚗\nPrestador: *${nomePrestador}*\n\n` +
      `🚙 ${tipo}${modo}\n` + linhaServico +
      `📅 ${quando}\n` +
      `👥 ${booking.people_count || '—'} pax\n` +
      (embarque ? `📍 Embarque: ${embarque}\n` : '') +
      (destino  ? `🏁 Destino: ${destino}\n` : '') +
      (papel.veiculo ? `${papel.emoji} ${papel.veiculo}: ${veiculo}\n` : '') +
      `🙋 Cliente: ${cli?.full_name || '—'}${cli?.phone ? ` — ${foneLegivel(cli.phone)}` : ''}\n` +
      (colega ? `🤝 Você vai com *${motorista}* neste serviço.\n` : '') +
      (falta ? (colega ? `💰 Quem recebe o saldo do cliente é ${motorista}\n` : `💰 *Receber do cliente no embarque: ${falta}*\n`) : pagouTudo ? `✅ Já está tudo pago: não cobre nada no embarque\n` : '') +
      linhaVendedor(vendedor, { contato: true }) +
      `🔖 ${booking.booking_code}` + obs +
      (osUrl ? `\n\n📄 Ordem de Serviço: ${osUrl}` : '')
    executorAceito = await sendToMany([motoFone], texto())
    // Cooperativa, pedido com mais de um veículo: cada pessoa recebe a mesma OS.
    const colegas = booking.operator_id ? await import('./cooperativa.js').then((m) => m.colegasNoServico(booking.id, motoFone, supabase)).catch(() => []) : []
    for (const c of colegas) await sendToMany([c.phone], texto(true))
    // Pin nativo com a localização do turista (ponto de embarque) — o motorista
    // toca e abre a navegação no Waze/Maps. No-op se a reserva não tiver coords.
    await sendLocationPin(motoFone, {
      lat: booking.pickup_latitude, lng: booking.pickup_longitude,
      title: `Embarque${cli?.full_name ? ` — ${cli.full_name}` : ''}`,
      address: embarque,
    })
  }

  return { sent: clienteAceito && executorAceito, clienteAceito, executorAceito }
}

// Ao INICIAR a corrida, reenvia ao MOTORISTA o ponto de embarque com o pin de
// localização do turista. Os dados do motorista já foram preenchidos no
// despacho (tabela operational_assignments), então aqui só carregamos o
// telefone. Best-effort: sem motorista ou sem coordenada, no-op.
export async function notifyDriverRideStarted(supabase, booking, { embarqueConfirmado = false } = {}) {
  if (isPrivateOperatorFixture(booking?.id)) return { skipped: true, reason: 'homologação' }
  if (!isWhatsappEnabled() || !booking) return { skipped: true }
  const { data: asg } = await supabase.from('operational_assignments')
    .select('driver_phone').eq('booking_id', booking.id).maybeSingle()
  const motoFone = asg?.driver_phone
  if (!motoFone) return { skipped: true }
  const embarque = booking.origin_text || booking.pickup_place_name || ''
  const cliNome = await userName(supabase, booking.user_id)
  const msg =
    `*TURIVA* · Corrida iniciada 🚗💨\n\n` +
    `A corrida ${booking.booking_code || '-'} começou.\n` +
    (embarque ? `📍 Embarque: ${embarque}\n` : '') +
    (cliNome ? `🙋 Cliente: ${cliNome}\n` : '') +
    (embarqueConfirmado ? `\nEmbarque confirmado no painel.` : `\nSiga para o ponto de embarque do cliente.`)
  await sendToMany([motoFone], msg)
  if (!embarqueConfirmado) await sendLocationPin(motoFone, {
    lat: booking.pickup_latitude, lng: booking.pickup_longitude,
    title: `Embarque${cliNome ? ` — ${cliNome}` : ''}`,
    address: embarque,
  })
  return { sent: true }
}

// ── RESET DE SENHA ─────────────────────────────────────
// Item 3: envia o link de redefinição de senha por WhatsApp. O token vem do endpoint /forgot-password.
// Exportado: o e-mail de redefinição usa EXATAMENTE este link. Uma segunda
// cópia divergiria no dia em que a rota da página mudasse.
export const linkPasswordReset = (token) => `${TURISTA_APP}/redefinir-senha?token=${encodeURIComponent(token)}`;
// Operador cria a senha no próprio painel (entra pelo CPF/CNPJ, não no site do turista).
export const linkSenhaPainel = (token) => `${COOP_APP}/criar-senha?token=${encodeURIComponent(token)}`;
// Primeiro contato: o WhatsApp pode deixar o link sem toque até a pessoa responder.
const SE_NAO_ABRIR = '\n\nSe o link não abrir, responda *OK* nesta conversa e toque de novo.'
export const linkCadastroAgencia = () => `${COOP_APP}/cadastro`;

export async function notifyPasswordReset(phone, token, { painel = false } = {}) {
  if (!isWhatsappEnabled() || !phone) return { skipped: true }
  const url = painel ? linkSenhaPainel(token) : linkPasswordReset(token)
  const message =
    `*TURIVA* · Redefinição de senha 🔐\n\n` +
    `Recebemos um pedido para redefinir a sua senha. Toque no link para criar ` +
    `uma nova (o link vale por 30 minutos).\n\n` +
    `Se não foi você, é só ignorar esta mensagem.`
  return { sent: await enviarComLink(phone, message, 'Redefinir senha', url) }
}

// ── PLANO DA AGÊNCIA ───────────────────────────────────
// Faltam 5 dias para vencer: sai uma vez por vencimento (services/mensalidade.js).
export async function avisarVencimentoDoPlano(supabase, { userId, situacao: s, opcoes = [] }) {
  if (!isWhatsappEnabled()) return { sent: false }
  const { data: u, error } = await supabase.from('users').select('full_name, phone').eq('id', userId).maybeSingle()
  if (error) throw error
  if (!u?.phone) return { sent: false }
  const plano = PACOTES[s.pacote], teste = s.plano === 'teste', falta = `*${s.dias} dias* (${s.vence_em.split('-').reverse().join('/')})`
  const oQue = teste ? `O seu período grátis${plano ? ` do plano ${plano}` : ''} termina` : plano ? `O seu plano ${plano} vence` : 'A sua mensalidade vence'
  const precos = opcoes.map((o) => (o.nome ? `*${o.nome}*: ${o.texto}` : `Valor: ${o.texto}`)).join('\n')
  const sent = await enviarComLink(u.phone, [
    '*TURIVA* · Plano da agência', `Olá, *${u.full_name}*!\n${oQue} em ${falta}.`, precos,
    `${teste ? 'Para continuar, escolha o plano e pague' : 'Renove'} por Pix no painel. Os dias que restam são somados.`,
    'Sem o pagamento, a loja sai do ar e novos pedidos ficam bloqueados depois dessa data.',
  ].filter(Boolean).join('\n\n'), teste ? 'Escolher plano' : 'Renovar plano', `${COOP_APP}/plano`)
  return { sent }
}

// ── CADASTRO DE AGÊNCIA ────────────────────────────────
// Retorno para quem se cadastrou pelo link, no WhatsApp que a pessoa confirmou.
export async function avisarCadastroAgencia(tipo, cadastro, { token, dias, gratis } = {}) {
  const fone = cadastro?.phone_e164
  if (!isWhatsappEnabled() || !fone) return { sent: false }
  const nome = cadastro.agencia, topo = '*TURIVA* · Cadastro de agência\n\n'
  if (tipo === 'recebido') {
    const ok = await sendToMany([fone], `${topo}Recebemos o cadastro da *${nome}*. ✅\n\nVamos analisar os dados e a resposta chega por aqui.`)
    return { sent: ok }
  }
  // Conta que o admin desligou e ligou de novo: mesma senha de antes.
  if (tipo === 'reativado') {
    return { sent: await enviarComLink(fone, `*TURIVA* · Painel da agência\n\nA conta da *${nome}* está ativa de novo! ✅\n\nEntre com o CNPJ ou CPF do cadastro e a mesma senha de antes.`, 'Entrar no painel', `${COOP_APP}/login`) }
  }
  // O admin trocou o CNPJ/CPF, que é o login: a senha segue a mesma.
  if (tipo === 'documento') {
    return { sent: await enviarComLink(fone, `*TURIVA* · Painel da agência\n\nO CNPJ/CPF de acesso da *${nome}* foi atualizado. Agora você entra com o documento de final *${cadastro.final}* e a mesma senha de antes.\n\nSe não foi você que pediu, fale com a Turiva.`, 'Entrar no painel', `${COOP_APP}/login`) }
  }
  if (tipo === 'aprovado') {
    const sent = await enviarComLink(fone, `${topo}Cadastro da *${nome}* aprovado! 🎉${gratis ? `\n\nVocê começa com *${gratis.tempo} grátis* do plano ${gratis.plano}, até ${gratis.ate}.` : ''}\n\nToque no link abaixo para criar a sua senha e entrar no painel. Ele vale por ${dias} dias e só funciona uma vez.\n\nDepois, você entra com o CNPJ ou CPF do cadastro.${SE_NAO_ABRIR}`, 'Criar minha senha', linkSenhaPainel(token))
    return { sent }
  }
  if (tipo === 'correcao') {
    const sent = await enviarComLink(fone, `${topo}Falta um ajuste no cadastro da *${nome}*:\n\n${cadastro.motivo}\n\nToque no link, confirme este WhatsApp e envie de novo. O que você já preencheu está guardado.`, 'Corrigir cadastro', linkCadastroAgencia())
    return { sent }
  }
  const ok = await sendToMany([fone], `${topo}O cadastro da *${nome}* não foi aprovado neste momento.${cadastro.motivo ? `\n\n${cadastro.motivo}` : ''}`)
  return { sent: ok }
}

// ── ALUGUEL DE VEÍCULOS ──
// Um formato só para o cliente e para a agência. Os textos ficam em avisosAluguel.js.
export async function avisarAluguel(supabase, { booking, agencia = false, chamada, linhas, acao }) {
  if (!isWhatsappEnabled() || !booking || isPrivateOperatorFixture(booking.id)) return { skipped: true }
  const phone = await userPhone(supabase, agencia ? booking.operator_id : booking.user_id)
  if (!phone) return { skipped: true }
  const loja = agencia ? null : await daLoja(supabase, booking)
  const texto = [`*${marca(loja)}* · ${chamada}`, '', ...linhas.filter((l) => typeof l === 'string')].join('\n')
  return { sent: await enviarComLink(phone, texto, acao, agencia ? `${COOP_APP}/aluguel?reserva=${booking.id}` : linkBookingPay(booking.id, loja)) }
}

// Pedido novo: vai para cada agência com o modelo livre, com o link do próprio pedido.
export async function avisarPedidoDeAluguel(supabase, { agencias, id, linhas, prazo, daLoja: naLoja }) {
  if (!isWhatsappEnabled() || !agencias.length || isPrivateOperatorFixture(id)) return { skipped: true }
  const { data } = await supabase.from('users').select('id, phone, store_settings').in('id', agencias)
  // Pedido da loja: vai para o WhatsApp de atendimento dela, quando há um.
  const fones = (data || []).map((u) => (naLoja && lerLoja(u.store_settings).whatsapp) || u.phone)
  return { sent: await sendToMany(fones, avisoDePedido({
    chamada: naLoja ? 'Pedido de aluguel na sua loja' : 'Novo pedido de aluguel', linhas, id, acao: 'Ver e aceitar',
    aviso: `${naLoja ? 'Só a sua agência recebeu este pedido.' : agencias.length > 1 ? 'Outras agências também receberam: quem aceitar primeiro atende.' : 'O cliente está esperando.'} Responda até *${prazo}*. Nada foi cobrado ainda: o cliente paga depois do aceite.`,
  })) }
}

// ── VENDEDOR DA AGÊNCIA ────────────────────────────────
// Primeiro acesso: o vendedor cria a senha pelo link, como a agência.
export async function avisarAcessoVendedor({ nome, phone, agencia, token, dias, cargo }) {
  if (!isWhatsappEnabled() || !phone) return { sent: false }
  const sent = await enviarComLink(phone, `*TURIVA* · Painel ${cargo ? 'da cooperativa' : 'do vendedor'}\n\nOlá, *${nome}*! A *${agencia}* cadastrou você como ${cargo ? cargo.toLowerCase() : 'vendedor'}.${cargo ? ' Pelo painel você acompanha a fila e aceita os pedidos na sua vez.' : ''}\n\nToque no link abaixo para criar a sua senha. Ele vale por ${dias} dias e só funciona uma vez.\n\nDepois, entre com o seu CPF ou com o código por WhatsApp.${SE_NAO_ABRIR}`, 'Criar minha senha', linkSenhaPainel(token))
  return { sent }
}

// ── CLIENTE ────────────────────────────────────────────
// Operador aceitou → cliente precisa PAGAR pra confirmar. Gatilho de
// conversão mais crítico: sem isso o cliente não sabe que pode pagar.
export async function notifyClientBookingAccepted(supabase, booking) {
  if (isPrivateOperatorFixture(booking?.id)) return { skipped: true, reason: 'homologação' }
  if (!isWhatsappEnabled() || !booking) return { skipped: true }
  const phone = await userPhone(supabase, booking.user_id)
  if (!phone) return { skipped: true }
  const loja = await daLoja(supabase, booking)
  const { tipo, rota, data } = await resumoDaReserva(supabase, booking)
  const message =
    `*${marca(loja)}* · Reserva aceita 🎉\n` +
    `\n` +
    `Um operador aceitou seu ${tipo.toLowerCase()}!\n` +
    `${rota ? `${rota}\n` : ''}` +
    `🗓 ${data}\n` +
    `💰 *${fmtBRL(booking.total_amount)}*\n` +
    `🔖 ${booking.booking_code || '-'}\n` +
    (loja ? linhaVendedor(await assinatura(supabase, { bookingId: booking.id })) : '') +
    `\n` +
    `Falta só o pagamento para confirmar.`
  // Item 1: link de pagamento no WhatsApp.
  await enviarComLink(phone, message, 'Pagar agora', linkBookingPay(booking.id, loja))
}

// ── CICLO DA CORRIDA (operador) ─────────────────────
// Ao confirmar o embarque no painel, avisa que o serviço começou.
export async function notifyClientRideStarted(supabase, booking) {
  if (isPrivateOperatorFixture(booking?.id)) return { skipped: true, reason: 'homologação' }
  if (!isWhatsappEnabled() || !booking) return { skipped: true }
  const phone = await userPhone(supabase, booking.user_id)
  if (!phone) return { skipped: true }
  const loja = await daLoja(supabase, booking)
  const { tipo } = bookingSummary(booking)
  const message =
    `*${marca(loja)}* · Embarque confirmado ✅\n\n` +
    `Seu ${tipo.toLowerCase()} (${booking.booking_code || '-'}) começou. Boa viagem! 🌴`
  await sendToMany([phone], message)
}

// Item 4: ao CONCLUIR, avisa o cliente que a corrida foi finalizada.
export async function notifyClientRideCompleted(supabase, booking) {
  if (isPrivateOperatorFixture(booking?.id)) return { skipped: true, reason: 'homologação' }
  if (!isWhatsappEnabled() || !booking) return { skipped: true }
  const phone = await userPhone(supabase, booking.user_id)
  if (!phone) return { skipped: true }
  const loja = await daLoja(supabase, booking)
  const { tipo } = bookingSummary(booking)
  const message =
    `*${marca(loja)}* · Serviço concluído ✅\n\n` +
    `Seu ${tipo.toLowerCase()} (${booking.booking_code || '-'}) foi finalizado. ` +
    `Esperamos que tenha sido incrível! 🌅\n\n` +
    `Obrigado por escolher ${loja ? loja.nome : 'a Turiva'}.`
  await sendToMany([phone], message)
}

// Item 5: ao CONCLUIR, convida o cliente a AVALIAR (link para a reserva).
export async function notifyClientReviewRequest(supabase, booking) {
  if (isPrivateOperatorFixture(booking?.id)) return { skipped: true, reason: 'homologação' }
  if (!isWhatsappEnabled() || !booking) return { skipped: true }
  const phone = await userPhone(supabase, booking.user_id)
  if (!phone) return { skipped: true }
  const loja = await daLoja(supabase, booking)
  const { tipo } = bookingSummary(booking)
  const message =
    `*${marca(loja)}* · Conte como foi! ⭐\n\n` +
    `Que tal avaliar seu ${tipo.toLowerCase()} (${booking.booking_code || '-'})? ` +
    `Sua opinião ajuda o operador e outros viajantes. Leva 1 minutinho. 🙏`
  await enviarComLink(phone, message, 'Avaliar agora', linkBookingPay(booking.id, loja))
}

// Uma única mensagem de proposta para os dois trechos do mesmo pedido.
export async function notifyClientGroupedQuoteReady(supabase, userId, message, loja = null) {
  if (!isWhatsappEnabled() || !userId || !message) return {skipped:true};
  const phone = await userPhone(supabase, userId);
  if (!phone) return {skipped:true};
  await enviarComLink(phone, '*'+marca(loja)+'* · '+message, 'Ver cotação', linkMyBookings(loja));
}
// Cotação personalizada precificada → cliente vê o valor e decide.
export async function notifyClientQuoteReady(supabase, quote, loja = null) {
  if (!isWhatsappEnabled() || !quote) return { skipped: true }
  const phone = await userPhone(supabase, quote.user_id)
  if (!phone) return { skipped: true }
  const rota = [quote.origin_place_name, quote.destination_place_name].filter(Boolean).join(' → ')
  const volta = voltaSolicitadaWhatsApp(quote)
  const message =
    `*${marca(loja)}* · Cotação pronta 💸\n` +
    `\n` +
    `Seu translado personalizado foi precificado!\n` +
    `${rota ? `${rota}\n` : ''}` +
    `💰 *${fmtBRL(quote.quoted_price)}*\n` +
    (loja ? linhaVendedor(await assinatura(supabase, { tipo: 'translado', quoteId: quote.id })) : '') +
    `\n` +
    (volta
      ? 'Você também solicitou a volta. O aceite desta cotação reserva apenas a ida. Combine a volta separadamente antes de pagar.'
      : 'Aceite e pague para confirmar (válido por tempo limitado).')
  await enviarComLink(phone, message, 'Ver cotação', linkMyBookings(loja))
}

// Pin do ponto de EMBARQUE para o TURISTA (onde ele vai embarcar) — igual ao do
// estacionamento. Usa as coordenadas da reserva; busca na tabela se não vieram
// no objeto. Best-effort: sem coordenada (passeio sem embarque fixo e sem ponto
// escolhido), no-op.
async function enviarEmbarquePinCliente(supabase, booking, phone) {
  let lat = booking.pickup_latitude, lng = booking.pickup_longitude
  let nome = booking.pickup_place_name || booking.origin_text
  if (lat == null || lng == null) {
    try {
      const { data } = await supabase.from('bookings')
        .select('pickup_latitude, pickup_longitude, pickup_place_name, origin_text')
        .eq('id', booking.id).maybeSingle()
      if (data) { lat = data.pickup_latitude; lng = data.pickup_longitude; nome = data.pickup_place_name || data.origin_text }
    } catch { /* segue sem o pin */ }
  }
  await sendLocationPin(phone, { lat, lng, title: nome ? `Embarque — ${nome}` : 'Local de embarque', address: nome })
}

// Pagamento confirmado → segurança pro cliente de que deu tudo certo.
export async function notifyClientPaymentConfirmed(supabase, booking, sinal = null) {
  if (isPrivateOperatorFixture(booking?.id)) return { skipped: true, reason: 'homologação' }
  if (!booking) return { skipped: true }
  const phone = await telefoneAvisoPagamento(supabase, booking.user_id, { normalizar: toZapiPhone })
  const loja = await daLoja(supabase, booking)
  const { tipo, rota, data } = await resumoDaReserva(supabase, booking)
  const parcial = sinal?.saldo > 0
  // Carregado aqui: este arquivo recebe o banco de quem chama e não abre conexão própria.
  const { embarqueDaReserva } = await import('./embarque.js')
  const { orientacao } = await embarqueDaReserva(booking, supabase) || {}
  const message =
    `*${marca(loja)}* · ${sinal ? 'Reserva confirmada' : 'Pagamento confirmado'} ✅\n` +
    `\n` +
    `${parcial ? `Recebemos o sinal de ${fmtBRL(sinal.sinal / 100)} do` : 'Pagamento confirmado para a reserva de'} ${tipo.toLowerCase()} abaixo.\n` +
    `${rota ? `${rota}\n` : ''}` +
    (orientacao ? `ℹ️ ${orientacao}\n` : '') +
    `🗓 ${data}${booking.service_time ? ' às ' + String(booking.service_time).slice(0,5) : ''}\n` +
    `🔖 ${booking.booking_code || '-'}\n` +
    (parcial ? `💰 Saldo no embarque: *${fmtBRL(sinal.saldo / 100)}*\n` : sinal ? `💰 Valor completo pago: nada a pagar no embarque\n` : '') +
    linhaVendedor(await assinatura(supabase, { bookingId: booking.id }), { contato: true }) +
    `\n` +
    `O operador já vai cuidar do seu atendimento. Boa viagem! 🚗`
  const resultado = await enviarTextoPagamento({ phone, message: message + '\n\n👉 Ver reserva:\n' + linkBookingPay(booking.id, loja), base: ZAPI_BASE, instance: process.env.ZAPI_INSTANCE_ID, token: process.env.ZAPI_INSTANCE_TOKEN, clientToken: process.env.ZAPI_CLIENT_TOKEN })
  await registrarAvisoPagamento(supabase, { bookingId: booking.id, userId: booking.user_id, templateKey: 'payment_confirmed', resultado })
  if (resultado.accepted) await enviarEmbarquePinCliente(supabase, booking, phone)
  return resultado
}


export function mensagemSinalExternoConfirmado(booking, saldoCentavos) {
 const { tipo, rota, data } = bookingSummary(booking)
 const texto = s => String(s || '').replace(/\b(?:https?:\/\/|www\.)\S+/gi,'').replace(/[\r\n\u0000-\u001F]/g,' ').trim().slice(0,350)
 return [
  'Turiva · Sinal confirmado',
  `${tipo} ${texto(booking.booking_code)}`,
  texto(rota),
  `${data}${booking.service_time ? ' às ' + String(booking.service_time).slice(0,5) : ''}`,
  `Saldo de ${fmtBRL(saldoCentavos / 100)}: pague direto ao prestador.`,
 ].filter(Boolean).join('\n')
}

export async function avisarSinalExternoConfirmado(db, bid, saldo, { enviar = enviarCotacaoPrivada } = {}) {
 if (!isWhatsappEnabled() || isPrivateOperatorFixture(bid) || !Number.isSafeInteger(saldo) || saldo<=0) return {skipped:true}
 const {data:booking,error} = await db.from('bookings')
  .select('id,user_id,booking_code,service_type,origin_text,destination_text,service_date,service_time')
  .eq('id',bid).eq('status_commercial','paid').eq('payment_status','approved').maybeSingle()
 if (error || !booking) return {skipped:true}
 const {data:cliente,error:erroContato} = await db.from('users').select('phone,phone_e164')
  .eq('id',booking.user_id).eq('phone_verified',true).eq('is_active',true).maybeSingle()
 const tel = toZapiPhone(cliente?.phone_e164 || cliente?.phone)
 if (erroContato || !/^55[1-9]\d9\d{8}$/.test(tel)) return {skipped:true}
 await enviar([tel],mensagemSinalExternoConfirmado(booking,saldo))
 return {skipped:false}
}

// ── OPERADOR ────────────────────────────────────────
// Cliente pagou → a coop que aceitou precisa confirmar/despachar. Momento
// em que a coop tem que AGIR, por isso vale o WhatsApp (além da central).
export async function notifyOperatorPaymentReceived(supabase, booking, sinal = null) {
  if (isPrivateOperatorFixture(booking?.id)) return { skipped: true, reason: 'homologação' }
  if (!booking?.operator_id) return { skipped: true }
  const phone = await telefoneAvisoPagamento(supabase, booking.operator_id, { operador: true, normalizar: toZapiPhone })
  const { tipo, rota, data } = await resumoDaReserva(supabase, booking)
  const parcial = sinal?.saldo > 0
  const vendedor = await assinatura(supabase, { bookingId: booking.id })
  const texto = (paraVendedor) =>
    `*TURIVA* · ${parcial ? 'Cliente pagou o sinal' : sinal ? 'Cliente pagou o valor completo' : 'Cliente pagou'} 💰\n` +
    `\n` +
    `${tipo}${rota ? `\n${rota}` : ''}\n` +
    `🗓 ${data}\n` +
    `💰 *${fmtBRL(booking.total_amount)}*\n` +
    (parcial ? `🤝 Receba no embarque: *${fmtBRL(sinal.saldo / 100)}*\n` : sinal ? `✅ Nada a receber no embarque\n` : '') +
    (!paraVendedor && sinal?.repasse > 0 ? (sinal.direto
      ? `🏦 *${fmtBRL(sinal.repasse / 100)}* ${parcial ? 'do sinal ' : ''}já caíram na conta do Mercado Pago da agência\n`
      : sinal.semComissao
      ? `🏪 Venda da sua loja, sem comissão: a Turiva te passa *${fmtBRL(sinal.repasse / 100)}*${parcial ? ' do sinal' : ''}\n`
      : `🏦 Sua parte do sinal: *${fmtBRL(sinal.repasse / 100)}*. A Turiva te passa depois do serviço concluído\n`) : '') +
    `🔖 ${booking.booking_code || '-'}\n` +
    (paraVendedor ? `👤 Você está atendendo como ${(vendedor.cargo || 'vendedor').toLowerCase()} da *${vendedor.agencia}*\n` : vendedor ? `👤 ${vendedor.cargo || 'Vendedor'}: *${vendedor.nome}*\n` : '') +
    `\n` +
    `${sinal ? 'Preencha o despacho' : 'Confirme com o cliente'} e siga com o atendimento.\n` +
    `👉 *Abrir a reserva*\n${linkPedido(booking.id)}`
  const message = texto(false)
  if (vendedor?.phone && isWhatsappEnabled()) await sendToMany([vendedor.phone], texto(true))
  const resultado = await enviarTextoPagamento({ phone, message, base: ZAPI_BASE, instance: process.env.ZAPI_INSTANCE_ID, token: process.env.ZAPI_INSTANCE_TOKEN, clientToken: process.env.ZAPI_CLIENT_TOKEN })
  await registrarAvisoPagamento(supabase, { bookingId: booking.id, userId: booking.operator_id, templateKey: 'payment_received', resultado })
  return resultado
}

// Venda direta pelo link do operador: a reserva já nasce dela e o cliente vai
// pagar. Diferente da fila, aqui NÃO há aceite — então o WhatsApp é o mesmo
// aviso que a central do app dá, agora também no telefone. Vai só para o
// operador dono do link.
export async function notifyOperatorDirectSale(supabase, booking, operatorId) {
  if (isPrivateOperatorFixture(booking?.id)) return { skipped: true, reason: 'homologação' }
  const alvo = operatorId || booking?.operator_id
  if (!isWhatsappEnabled() || !alvo) return { skipped: true }
  const phone = await userPhone(supabase, alvo)
  if (!phone) return { skipped: true }
  const { tipo, rota, data } = await resumoDaReserva(supabase, booking)
  const message =
    `*TURIVA* · Venda direta pelo seu link 🎉\n` +
    `\n` +
    `${tipo}${rota ? `\n${rota}` : ''}\n` +
    `🗓 ${data}\n` +
    `💰 *${fmtBRL(booking.total_amount)}*\n` +
    `🔖 ${booking.booking_code || '-'}\n` +
    `\n` +
    `O cliente já pode pagar. Assim que pagar, você recebe o aviso para seguir.\n` +
    `👉 *Abrir a reserva*\n${linkPedido(booking.id)}`
  await sendToMany([phone], message)
  return { sent: true }
}

// ── ESTACIONAMENTO ──────────────────────────────────────
// Espelha no WhatsApp os avisos que o estacionamento já dá por push/central.
// Deep links: o cliente vê a reserva no app do turista; o parceiro (dono do
// lote) aceita na fila do app do operador.
const linkParkingReserva = (id) => `${TURISTA_APP}/estacionamento/reserva/${id}`
const linkParkingFila    = ()   => `${COOP_APP}/estacionamento/solicitacoes`
const linkParkingReservas = ()  => `${COOP_APP}/estacionamento/reservas`

function parkingSummary(reserva) {
  const data = reserva?.start_at
    ? new Date(reserva.start_at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
    : 'a definir'
  return { data, code: reserva?.code || '-' }
}

// Localização do lote (nome/endereço/coordenadas) para as mensagens ao cliente.
// Best-effort: sem lot_id, sem a coluna ou com erro, devolve null e a mensagem
// segue sem o bloco de "como chegar".
async function lotLocation(supabase, lotId) {
  if (!lotId) return null
  try {
    const { data } = await supabase.from('parking_lots')
      .select('name, address, lat, lng').eq('id', lotId).maybeSingle()
    return data || null
  } catch { return null }
}

// Bloco de texto "como chegar": endereço + links de navegação (Google Maps e
// Waze). Usa as coordenadas quando houver (o link abre direto no ponto); senão
// cai no endereço. Devolve '' quando não há nem endereço nem coordenada.
function comoChegarTexto(lot) {
  if (!lot) return ''
  const temGeo = lot.lat != null && lot.lng != null
  if (!temGeo && !lot.address) return ''
  const q = temGeo ? `${lot.lat},${lot.lng}` : encodeURIComponent(lot.address || lot.name || 'Jericoacoara')
  const gmaps = `https://www.google.com/maps/search/?api=1&query=${q}`
  const waze  = temGeo ? `https://waze.com/ul?ll=${lot.lat},${lot.lng}&navigate=yes` : `https://waze.com/ul?q=${q}&navigate=yes`
  return (
    (lot.address ? `📍 ${lot.address}\n` : '') +
    `🗺 Google Maps: ${gmaps}\n` +
    `🧭 Waze: ${waze}\n`
  )
}

// PIN de localização nativo do WhatsApp (Z-API send-location): o cliente toca e
// abre a navegação no app de mapas que preferir. Best-effort — sem coordenada
// ou se a conta não suportar, apenas ignora (o texto já traz os links).
async function sendLocationPin(phone, { lat, lng, title, address }) {
  if (!isWhatsappEnabled() || !phone || lat == null || lng == null) return { skipped: true }
  const { ZAPI_INSTANCE_ID, ZAPI_INSTANCE_TOKEN, ZAPI_CLIENT_TOKEN } = process.env
  const url = `${ZAPI_BASE}/instances/${ZAPI_INSTANCE_ID}/token/${ZAPI_INSTANCE_TOKEN}/send-location`
  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Client-Token': ZAPI_CLIENT_TOKEN },
      body: JSON.stringify({
        phone: toZapiPhone(phone),
        title: title || 'Estacionamento',
        address: address || '',
        latitude: String(lat),
        longitude: String(lng),
      }),
    })
  } catch (err) {
    console.error('[whatsapp] send-location falhou (ignorado):', err.message)
  }
  return { sent: true }
}

// Dono do lote (parceiro) — nova reserva aguardando aceite.
export async function notifyParkingOwnerNewReservation(supabase, { reserva, ownerUserId, lotName }) {
  if (!isWhatsappEnabled() || !reserva || !ownerUserId) return { skipped: true }
  const phone = await userPhone(supabase, ownerUserId)
  if (!phone) return { skipped: true }
  const { data, code } = parkingSummary(reserva)
  const message =
    `*TURIVA* · Nova reserva de vaga 🅿️\n` +
    `\n` +
    `${lotName ? `${lotName}\n` : ''}` +
    `🗓 ${data}\n` +
    `🔖 ${code}\n` +
    `\n` +
    `Uma reserva está aguardando seu aceite.\n` +
    `👉 Aceitar agora: ${linkParkingFila()}`
  await sendToMany([phone], message)
  return { sent: true }
}

// Cliente — vaga aceita, pague para confirmar (gatilho de conversão).
export async function notifyParkingClientAccepted(supabase, reserva) {
  if (!isWhatsappEnabled() || !reserva) return { skipped: true }
  const phone = await userPhone(supabase, reserva.user_id)
  if (!phone) return { skipped: true }
  const { data, code } = parkingSummary(reserva)
  const lot = await lotLocation(supabase, reserva.lot_id)
  const comoChegar = comoChegarTexto(lot)
  const message =
    `*TURIVA* · Vaga aceita! 🎉\n` +
    `\n` +
    `O estacionamento aceitou sua reserva.\n` +
    (lot?.name ? `🅿️ ${lot.name}\n` : '') +
    `🗓 ${data}\n` +
    (reserva.total_amount != null ? `💰 *${fmtBRL(reserva.total_amount)}*\n` : '') +
    `🔖 ${code}\n` +
    (comoChegar ? `\n${comoChegar}` : '') +
    `\n` +
    `Pague agora para garantir a vaga.`
  await enviarComLink(phone, message, 'Pagar agora', linkParkingReserva(reserva.id))
  // Pin nativo de localização (abre no Waze/Maps com um toque). No-op sem coords.
  await sendLocationPin(phone, { lat: lot?.lat, lng: lot?.lng, title: lot?.name, address: lot?.address })
  return { sent: true }
}

// Cliente — vaga recusada pelo estacionamento.
export async function notifyParkingClientRejected(supabase, reserva) {
  if (!isWhatsappEnabled() || !reserva) return { skipped: true }
  const phone = await userPhone(supabase, reserva.user_id)
  if (!phone) return { skipped: true }
  const { code } = parkingSummary(reserva)
  const message =
    `*TURIVA* · Reserva de vaga recusada\n` +
    `\n` +
    `O estacionamento não pôde aceitar sua reserva (${code}).\n` +
    `Tente outro horário ou local: ${TURISTA_APP}/estacionamento`
  await sendToMany([phone], message)
  return { sent: true }
}

// Pagamento confirmado — avisa o CLIENTE (vaga garantida) e o DONO (vaga paga).
export async function notifyParkingPaid(supabase, { reserva, ownerUserId, lotName }) {
  if (!isWhatsappEnabled() || !reserva) return { skipped: true }
  const { data, code } = parkingSummary(reserva)
  const lot = await lotLocation(supabase, reserva.lot_id)
  const nome = lotName || lot?.name
  const comoChegar = comoChegarTexto(lot)

  const cliPhone = await userPhone(supabase, reserva.user_id)
  if (cliPhone) {
    const msg =
      `*TURIVA* · Vaga confirmada ✅\n` +
      `\n` +
      `Pagamento recebido! Sua vaga está garantida.\n` +
      `${nome ? `🅿️ ${nome}\n` : ''}` +
      `🗓 ${data}\n` +
      `🔖 ${code}` +
      (comoChegar ? `\n\n${comoChegar}` : '')
    await enviarComLink(cliPhone, msg, 'Ver reserva', linkParkingReserva(reserva.id))
    // Pin nativo de localização para o cliente chegar (Waze/Maps). No-op sem coords.
    await sendLocationPin(cliPhone, { lat: lot?.lat, lng: lot?.lng, title: nome, address: lot?.address })
  }

  if (ownerUserId) {
    const donoPhone = await userPhone(supabase, ownerUserId)
    if (donoPhone) {
      const msg =
        `*TURIVA* · Vaga paga 💰\n` +
        `\n` +
        `A reserva ${code} foi paga e está confirmada.\n` +
        (reserva.total_amount != null ? `💰 *${fmtBRL(reserva.total_amount)}*\n` : '') +
        `🗓 ${data}\n` +
        `\n` +
        `👉 Suas reservas: ${linkParkingReservas()}`
      await sendToMany([donoPhone], msg)
    }
  }

  // Admin — mesmo aviso financeiro dos passeios/translados, agora para a vaga.
  // O "operador" aqui é o parceiro (dono do estacionamento) que vai receber.
  const fones = await adminPhones(supabase)
  if (fones.length) {
    const [cliente, parceiro] = await Promise.all([
      userName(supabase, reserva.user_id),
      userName(supabase, ownerUserId),
    ])
    const msg =
      `*TURIVA* · Pagamento aprovado 💰 (Estacionamento)\n` +
      `\n` +
      `💰 *${fmtBRL(reserva.total_amount)}*\n` +
      `🙋 Cliente: ${cliente || '—'}\n` +
      `🧭 Operador: ${parceiro || '—'}\n` +
      `🎟 Serviço: Estacionamento${lotName ? ` — ${lotName}` : ''}\n` +
      `🗓 ${data}\n` +
      `🔖 ${code}`
    await sendToMany(fones, msg)
  }
  return { sent: true }
}

// Admin — pagamento de vaga RECUSADO. Mesmo aviso financeiro dos passeios, para
// o estacionamento. `cliente` chega do checkout; o parceiro/lote vêm do lot_id.
export async function notifyAdminParkingRejected(supabase, { reserva, cliente = null, motivo = null }) {
  if (!isWhatsappEnabled() || !reserva) return { skipped: true }
  const fones = await adminPhones(supabase)
  if (!fones.length) return { skipped: true }

  let lotName = null, parceiro = null
  if (reserva.lot_id) {
    const { data: lot } = await supabase.from('parking_lots')
      .select('name, owner_user_id').eq('id', reserva.lot_id).maybeSingle()
    lotName = lot?.name || null
    if (lot?.owner_user_id) parceiro = await userName(supabase, lot.owner_user_id)
  }
  const nomeCli = cliente?.full_name || await userName(supabase, reserva.user_id)
  const { code } = parkingSummary(reserva)

  const message =
    `*TURIVA* · Pagamento recusado ⚠️ (Estacionamento)\n` +
    `\n` +
    (reserva.total_amount != null ? `💰 ${fmtBRL(reserva.total_amount)}\n` : '') +
    (nomeCli  ? `🙋 Cliente: ${nomeCli}\n` : '') +
    (parceiro ? `🧭 Operador: ${parceiro}\n` : '') +
    `🎟 Serviço: Estacionamento${lotName ? ` — ${lotName}` : ''}\n` +
    `🔖 ${code}\n` +
    (motivo ? `❌ Motivo: ${motivo}` : 'Uma tentativa de pagamento foi recusada.')
  await sendToMany(fones, message)
  return { sent: true }
}

export async function sendWhatsappOtp({ phone, code, lang = 'pt' }) {
  if (!isWhatsappEnabled()) return { skipped: true };

  const msgFn = MESSAGES[lang] || MESSAGES['pt'];
  const message = msgFn(code);

  const { ZAPI_INSTANCE_ID, ZAPI_INSTANCE_TOKEN, ZAPI_CLIENT_TOKEN } = process.env;
  const url = `${ZAPI_BASE}/instances/${ZAPI_INSTANCE_ID}/token/${ZAPI_INSTANCE_TOKEN}/send-text`;

  try {
    const res = await fetch(url, {
      method:  'POST',
      headers: {
        'Content-Type': 'application/json',
        'Client-Token':  ZAPI_CLIENT_TOKEN,
      },
      body: JSON.stringify({
        phone:   toZapiPhone(phone),
        message,
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      console.error('[whatsapp] Z-API respondeu', res.status, body.slice(0, 300));
      return { error: true };
    }

    return await res.json();
  } catch (err) {
    console.error('[whatsapp] falha ao enviar:', err.message);
    return { error: true };
  }
}


