// Avisos do aluguel, no app e no WhatsApp: pedido novo, aceite, pedido sem resposta, sinal
// pago, veículo entregue, lembrete da devolução, atraso e devolução. Nada aqui segura a reserva: falhou, fica no registro.
import { supabase } from '../supabase.js';
import { DIAS_SEMANA, diaBR, diaLocal, horaLocal, reais, semanaDe } from '../lib/aluguel.js';
import { agenciasDoPedido, textoDoPeriodo } from './aluguel.js';
import { notifyAdmins, notifyUser } from './notify.js';
import { avisarAluguel, avisarPedidoDeAluguel } from './whatsapp.js';

const RESERVA = 'id, booking_code, user_id, operator_id, service_type, service_id, service_date, service_time, total_amount, payment_model, status_commercial, status_operational';
async function juntar(ids, db) {
  if (!ids.length) return [];
  const [{ data: bs, error }, { data: rs, error: e }] = await Promise.all([db.from('bookings').select(RESERVA).in('id', ids), db.from('aluguel_reservas').select('*').in('booking_id', ids)]);
  if (error || e) throw error || e;
  return (rs || []).map((r) => ({ r, b: (bs || []).find((x) => x.id === r.booking_id), nome: r.condicoes?.nome || 'Veículo' })).filter((x) => x.b);
}
const quando = (d) => `${DIAS_SEMANA[semanaDe(diaLocal(d))].toLowerCase()}, ${diaBR(diaLocal(d)).slice(0, 5)}, às ${horaLocal(d)}`;
const app = (x) => notifyUser({ templateKey: 'aluguel', ...x }).catch(() => {});
const linhasDe = ({ r, b, nome }) => [`🚙 *${nome}*`, `🗓 ${textoDoPeriodo(r)}`, r.condicoes?.local?.nome && `📍 ${r.condicoes.local.nome}`, `🔖 ${b.booking_code}`];

const ateQuando = (d) => `${diaLocal(d) === diaLocal(Date.now()) ? 'hoje' : diaBR(diaLocal(d)).slice(0, 5)} às ${horaLocal(d)}`;

/** Pedido novo: chama as agências que têm o modelo livre e entregam nesse horário. */
export async function avisarPedidoAluguel(id, db = supabase) {
  const [[x], agencias] = await Promise.all([juntar([id], db), agenciasDoPedido(id, db)]);
  if (!x || !agencias.length) return;
  const { r, nome } = x, prazo = ateQuando(r.aceite_ate);
  for (const userId of agencias) app({ userId, bookingId: id, title: r.loja_id ? 'Pedido de aluguel na sua loja 🚙' : 'Novo pedido de aluguel 🚙', body: `${nome} · retirada ${quando(r.inicio)}. Responda até ${prazo}.`, url: `/reservas?pedido=${id}` });
  await avisarPedidoDeAluguel(db, { agencias, id, prazo, daLoja: !!r.loja_id, linhas: [`🚙 *${nome}*`, `🗓 ${textoDoPeriodo(r)}`, `💵 Total: ${reais(x.b.total_amount)}`, `🔖 ${x.b.booking_code}`] });
}
/** Uma agência aceitou: agora o cliente sabe quem atende, onde retira e até quando paga. */
export async function avisarAceiteAluguel(id, db = supabase) {
  const [x] = await juntar([id], db);
  if (!x) return;
  const { r, b, nome } = x, [{ data: u }, { data: p }] = await Promise.all([db.from('users').select('full_name').eq('id', b.operator_id).maybeSingle(), db.from('bookings').select('payment_deadline_at').eq('id', id).maybeSingle()]);
  const agencia = u?.full_name || 'A agência', ate = ateQuando(p?.payment_deadline_at || r.inicio), local = r.condicoes?.local?.nome;
  app({ userId: b.user_id, bookingId: id, title: 'Aluguel aceito! Pague o sinal ✅', body: `${agencia} vai te atender. Pague o sinal até ${ate} para garantir ${nome}.` });
  await avisarAluguel(db, { booking: b, chamada: 'Aluguel aceito ✅', acao: 'Pagar o sinal', linhas: [`🚙 *${nome}*`, `🗓 ${textoDoPeriodo(r)}`, `🏪 Quem atende: *${agencia}*`, local && `📍 Retirada: ${local}`, `🔖 ${b.booking_code}`, '', `Pague o sinal até *${ate}* para garantir o veículo. Depois disso ele volta para a lista.`] });
}
/** Ninguém respondeu a tempo. */
export async function avisarSemAceite(id, db = supabase) {
  const [x] = await juntar([id], db);
  if (!x) return;
  const { r, b, nome } = x;
  notifyAdmins({ bookingId: id, templateKey: 'admin_booking_new', title: 'Aluguel sem resposta', body: `Nenhuma agência aceitou ${nome} (${b.booking_code}), retirada ${quando(r.inicio)}.` }).catch(() => {});
  app({ userId: b.user_id, bookingId: id, title: 'Pedido encerrado', body: `Nenhuma agência confirmou ${nome} a tempo. Nada foi cobrado: tente outro horário ou outro veículo.` });
  await avisarAluguel(db, { booking: b, chamada: 'Pedido encerrado', acao: 'Ver o pedido', linhas: [`🚙 *${nome}*`, `🗓 ${textoDoPeriodo(r)}`, `🔖 ${b.booking_code}`, '', 'Nenhuma agência confirmou a tempo. *Nada foi cobrado.* Tente outro horário ou outro veículo.'] });
}

/** Sinal pago (chamado por notifyBookingPaid). `sinal`: { sinal, saldo, repasse, direto, semComissao } em centavos. */
export async function avisarAluguelPago(booking, sinal, { whatsappCliente } = {}, db = supabase) {
  const [x] = await juntar([booking.id], db);
  if (!x) return;
  const { r, b, nome } = x, c = r.condicoes || {}, saldo = sinal?.saldo > 0 ? reais(sinal.saldo / 100) : null, base = linhasDe(x);
  notifyAdmins({ bookingId: b.id, templateKey: 'admin_payment_approved', title: 'Aluguel confirmado 💰', body: `${nome} · ${b.booking_code} · sinal de ${reais((sinal?.sinal || 0) / 100)}${saldo ? ` · saldo de ${saldo} na entrega` : ''}` }).catch(() => {});
  app({ userId: b.user_id, bookingId: b.id, title: 'Aluguel confirmado ✅', body: `${nome}: retirada ${quando(r.inicio)}. ${saldo ? `O saldo de ${saldo} você paga na entrega. ` : ''}Abra a reserva e aceite o termo antes de buscar.` });
  app({ userId: b.operator_id, bookingId: b.id, title: 'Novo aluguel 🚙', body: `${nome} · retirada ${quando(r.inicio)}${saldo ? `. Receba ${saldo} na entrega` : ''}.`, url: `/aluguel?reserva=${b.id}` });
  if (whatsappCliente !== false) await avisarAluguel(db, { booking: b, chamada: 'Aluguel confirmado ✅', acao: 'Ver reserva e aceitar o termo', linhas: [...base, '',
    saldo ? `💰 Saldo na entrega: *${saldo}*` : '✅ Valor completo pago', c.caucao > 0 && `🔒 Caução combinada na entrega: ${reais(c.caucao)}`,
    `🪪 Leve ${c.cnh && c.cnh !== 'nenhuma' ? `a CNH (categoria ${c.cnh}) e ` : ''}um documento com foto de quem vai dirigir`, '',
    'Abra a reserva, leia e aceite o termo de responsabilidade: o *código de entrega* aparece ali.'] });
  const parte = sinal?.repasse > 0 ? `🏦 ${sinal.direto ? `*${reais(sinal.repasse / 100)}* já caíram na conta do Mercado Pago da agência` : sinal.semComissao ? `Venda da sua loja, sem comissão: a Turiva te passa *${reais(sinal.repasse / 100)}*` : `Sua parte do sinal: *${reais(sinal.repasse / 100)}*. A Turiva te passa depois da devolução`}` : null;
  await avisarAluguel(db, { booking: b, agencia: true, chamada: 'Novo aluguel confirmado 🚙', acao: 'Abrir a agenda', linhas: [...base, '', saldo ? `🤝 Receba na entrega: *${saldo}*` : '✅ Nada a receber na entrega', parte, '',
    'Na entrega, confira os documentos e peça o código do cliente.'] });
}

export async function avisarEntrega(id, db = supabase) {
  const [x] = await juntar([id], db);
  if (!x) return;
  const volta = quando(x.r.fim);
  app({ userId: x.b.user_id, bookingId: id, title: 'Veículo entregue 🚙', body: `Bom passeio! A devolução é ${volta}.` });
  await avisarAluguel(db, { booking: x.b, chamada: 'Veículo entregue 🚙', acao: 'Ver a reserva', linhas: [...linhasDe(x), '', `Devolva ${volta}. Dirija com cuidado e bom passeio! 🌴`] });
}

export async function avisarDevolucao(id, db = supabase) {
  const [x] = await juntar([id], db);
  if (!x) return;
  // Pago por sinal: agora está tudo pago, e os pontos de fidelidade entram. Idempotente.
  if (x.b.payment_model === 'deposit') await (await import('./loyalty.js')).creditarPontosReserva(x.b).catch(() => {});
  app({ userId: x.b.user_id, bookingId: id, templateKey: 'booking_completed', title: 'Devolução registrada ✅', body: `O aluguel ${x.b.booking_code} foi encerrado. Conte como foi: avalie sua experiência!` });
  await avisarAluguel(db, { booking: x.b, chamada: 'Devolução registrada ✅', acao: 'Avaliar agora', linhas: [`🚙 *${x.nome}*`, `🔖 ${x.b.booking_code}`, '', 'Obrigado! Que tal contar como foi? Leva 1 minutinho.'] });
}

/** Lembrete 2 horas antes da devolução e aviso de atraso, uma vez cada. */
export async function lembrarDevolucoes({ jaFoi, db = supabase, agora = Date.now() }) {
  const { data, error } = await db.from('aluguel_reservas').select('booking_id, fim').not('entregue_em', 'is', null).is('devolvido_em', null).lt('fim', new Date(agora + 2 * 3600_000).toISOString());
  if (error) { if (!['42P01', 'PGRST205'].includes(error.code)) console.error('[aluguel] lembretes:', error.message); return; }
  for (const x of await juntar((data || []).map((l) => l.booking_id), db)) {
    const { r, b, nome } = x, atrasado = Date.parse(r.fim) + 30 * 60_000 < agora;
    if (!atrasado) {
      if (Date.parse(r.fim) < agora || !await jaFoi(b.user_id, 'aluguel_volta', b.id)) continue;
      app({ userId: b.user_id, bookingId: b.id, title: 'Hora de devolver ⏰', body: `A devolução de ${nome} é ${quando(r.fim)}.` });
      await avisarAluguel(db, { booking: b, chamada: 'A devolução está chegando ⏰', acao: 'Ver a reserva', linhas: [`🚙 *${nome}*`, `🗓 Devolver ${quando(r.fim)}`, r.condicoes?.local?.nome && `📍 ${r.condicoes.local.nome}`, '', 'Precisa de mais tempo? Fale com a agência antes do horário.'] });
    } else if (await jaFoi(b.operator_id, 'aluguel_atraso', b.id)) {
      app({ userId: b.operator_id, bookingId: b.id, title: 'Devolução atrasada ⚠️', body: `${nome} (${b.booking_code}) deveria ter voltado ${quando(r.fim)}.`, url: `/aluguel?reserva=${b.id}` });
      await avisarAluguel(db, { booking: b, agencia: true, chamada: 'Devolução atrasada ⚠️', acao: 'Abrir a agenda', linhas: [`🚙 *${nome}*`, `🗓 Deveria ter voltado ${quando(r.fim)}`, `🔖 ${b.booking_code}`] });
      app({ userId: b.user_id, bookingId: b.id, title: 'Devolução atrasada ⚠️', body: `${nome} deveria ter voltado ${quando(r.fim)}. Fale com a agência.` });
    }
  }
}
