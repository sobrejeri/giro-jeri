import { Router } from 'express';
import { anexarDevolucaoCliente } from '../services/devolucaoCliente.js';
import { montarRotasReembolsoManual } from '../services/reembolsoManual.js';
import { fechamentosWhatsapp, saldoPublicoWhatsapp } from '../services/fechamentoWhatsappOs.js';
import { instalarSinalExterno } from '../services/sinalExternoWhatsapp.js';
import { conciliarSinais } from '../services/pixSinalPublico.js';
import { avisarSinalExternoConfirmado } from '../services/whatsapp.js';
import { z }      from 'zod';
import { supabase } from '../supabase.js';
import { montarRotasCancelamentoSinalHml } from '../services/rotasCancelamentoSinalHml.js';
import { authenticate, requireOperator } from '../middleware/auth.js';
import { conferirCompra } from '../services/catalogoAgencia.js';
import { comSinal } from '../services/sinal.js';
import { protegerPartesReserva } from '../services/contatoCotacao.js';
import { comVendedor } from '../services/vendedores.js';
import { podeCancelarReserva } from '../lib/podeCancelarReserva.js';
import { ehAluguel, nomeDoTipo } from '../lib/tipoServico.js';
import {
  calculatePrivateTour,
  calculateSharedTour,
  calculateTabbedTransfer,
  validateTransferAdvance,
} from '../services/priceEngine.js';
import { notifyUser, notifyAdmins } from '../services/notify.js';
import { isBookingLegsEngineEnabled } from '../services/featureFlags.js';
import { sweepExpiredLegBookings } from '../services/legFlow.js';
import { cancelExpiredUnpaidBookings } from '../services/bookingExpiry.js';
import { reconciliarPagamentosDoCliente } from '../services/paymentReconcile.js';
import { onPaymentApproved, getOperatorMp } from './payments.js';
import { checkQuoteOnly } from '../services/sobCotacao.js';
import { MERCADO } from '../services/precoDeMercado.js';

const serviceLabelBk = nomeDoTipo;

import { isHomologationBooking, isPrivateOperatorFixture } from '../services/homologationBookings.js';
import { managedTransferOwnerPin } from '../services/transferFleetCompletion.js';

import { MAX_STORED_PASSENGERS, enforceLegacyPassengerLimit } from '../services/bookingPassengerCount.js';
import { nomesDasCotacoesDePasseio, nomesDosAlugueis, anexarPeriodoDoAluguel, fotosDasCotacoes, fotosDosVeiculos } from '../services/serviceDetails.js';
import { aluguelDaReserva } from '../services/aluguel.js';
import { createOsHandler, osLiberadaAoCliente } from './os.js';
import { embarqueDaReserva } from '../services/embarque.js';

const router = Router();
montarRotasReembolsoManual(router,authenticate,requireOperator,supabase);
instalarSinalExterno(router, authenticate, supabase, {
  // O cliente recebe o texto próprio do sinal externo (chave no servidor); operador,
  // admin, afiliado e cotação seguem o mesmo caminho do Pix.
  aoConfirmar: async (bid, plano) => {
    const { aposSinalConfirmado } = await import('../services/sinalConfirmado.js');
    await aposSinalConfirmado(bid, { origem: 'externo', whatsappCliente: false }).catch((e) => console.error('[sinal-externo] avisos:', e?.message));
    if (process.env.TURIVA_SINAL_EXTERNO_AVISAR_WHATSAPP === '1') await avisarSinalExternoConfirmado(supabase,bid,plano.saldo);
  },
});

// ── POST /api/bookings/cart-snapshot ───────────────────
// Resumo leve do carrinho (que vive no localStorage) para o agendador poder
// lembrar o cliente de finalizar. item_count=0 (ou carrinho vazio) limpa o
// lembrete. Best-effort: se a tabela não existir (migração 097), responde ok.
router.post('/cart-snapshot', authenticate, async (req, res) => {
  try {
    const item_count = Math.max(0, Math.min(99, Number(req.body?.item_count) || 0));
    const summary    = String(req.body?.summary || '').slice(0, 300) || null;
    // Zera o reminded_at sempre que o carrinho muda: uma nova mexida reabre a
    // janela de lembrete (não spamma quem só ajustou algo em seguida — o
    // agendador ainda espera 3h de inatividade).
    const row = { user_id: req.user.id, item_count, summary, updated_at: new Date().toISOString(), reminded_at: null };
    const { error } = await supabase.from('cart_snapshots').upsert(row, { onConflict: 'user_id' });
    if (error && error.code !== '42P01') throw error;
    res.json({ ok: true });
  } catch (err) {
    console.error('[cart-snapshot] falhou:', err.message);
    res.json({ ok: false });
  }
});

// ── GET /api/bookings/conversations — caixa de entrada (estilo WhatsApp) ──
// Registrado ANTES de /:id (senão /:id capturaria "conversations"). Lista as
// reservas do usuário que têm mensagens, com a última, não lidas e a outra parte.
router.get('/conversations', authenticate, async (req, res, next) => {
  try {
    const u = req.user;
    const ehOperador = u.user_type === 'operator' || u.user_type === 'agency';
    const ehTurista  = u.user_type === 'tourist';
    const ehAdmin    = u.user_type === 'admin' || u.user_type === 'finance';
    if (!ehOperador && !ehTurista && !ehAdmin) return res.json([]);

    // Admin/Turiva NÃO vê todas as conversas da plataforma — só aquelas em que o
    // próprio Turiva já participou (mandou mensagem como 'admin'). Antes caía sem
    // filtro e via TODAS (as mesmas mensagens apareciam pra qualquer admin).
    let adminBookingIds = null;
    if (ehAdmin) {
      const { data: am, error: ame } = await supabase
        .from('booking_messages').select('booking_id').eq('sender_role', 'admin').limit(3000);
      if (ame) return res.json([]);
      adminBookingIds = [...new Set((am || []).map((m) => m.booking_id))];
      if (!adminBookingIds.length) return res.json([]);
    }

    let bq = supabase.from('bookings')
      .select('id, booking_code, service_type, user_id, operator_id')
      .order('created_at', { ascending: false }).limit(400);
    if (ehOperador)     bq = bq.eq('operator_id', u.id);
    else if (ehTurista) bq = bq.eq('user_id', u.id);
    else if (ehAdmin)   bq = bq.in('id', adminBookingIds);
    const { data: todas, error: be } = await bq;
    if (be) throw be;
    const bookings = req.vendedor ? await comVendedor(req, todas || []) : todas;
    const ids = (bookings || []).map((b) => b.id);
    if (!ids.length) return res.json([]);

    const { data: msgs, error: me } = await supabase
      .from('booking_messages')
      .select('booking_id, sender_role, body, created_at, read_at')
      .in('booking_id', ids)
      .order('created_at', { ascending: false })
      .limit(3000);
    if (me) { if (me.code === '42P01') return res.json([]); throw me; }

    const meuPapel = ehOperador ? 'operator' : ehTurista ? 'tourist' : 'admin';
    const byBooking = new Map();
    for (const m of msgs || []) {
      let e = byBooking.get(m.booking_id);
      if (!e) { e = { last: m, unread: 0 }; byBooking.set(m.booking_id, e); }
      if (m.sender_role !== meuPapel && !m.read_at) e.unread += 1;
    }
    if (byBooking.size === 0) return res.json([]);

    const outroIds = [...new Set((bookings || [])
      .filter((b) => byBooking.has(b.id))
      .map((b) => (ehOperador || ehAdmin) ? b.user_id : b.operator_id).filter(Boolean))];
    const { data: users } = outroIds.length
      ? await supabase.from('users').select('id, full_name, profile_photo_url').in('id', outroIds)
      : { data: [] };
    const userById = new Map((users || []).map((x) => [x.id, x]));

    const out = (bookings || []).filter((b) => byBooking.has(b.id)).map((b) => {
      const e = byBooking.get(b.id);
      const outro = userById.get((ehOperador || ehAdmin) ? b.user_id : b.operator_id);
      return {
        booking_id:   b.id,
        booking_code: b.booking_code,
        service_type: b.service_type,
        name:         outro?.full_name || ((ehOperador || ehAdmin) ? 'Cliente' : 'Operador'),
        avatar:       outro?.profile_photo_url || null,
        last_body:    e.last.body,
        last_at:      e.last.created_at,
        last_mine:    e.last.sender_role === meuPapel,
        unread:       e.unread,
      };
    }).sort((a, b) => new Date(b.last_at) - new Date(a.last_at));

    res.json(out);
  } catch (err) { next(err); }
});

// ── Schema de criação de reserva ───────────────────────
const createBookingSchema = z.object({
  region_id:         z.string().uuid(),
  service_type:      z.enum(['tour', 'transfer']),
  service_id:        z.string().uuid(),
  route_id:          z.string().uuid().optional(),
  schedule_id:       z.string().uuid().optional(),
  booking_mode:      z.enum(['private', 'shared']),
  service_date:      z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  service_time:      z.string().regex(/^\d{2}:\d{2}$/),
  people_count:      z.number().int().min(1).max(MAX_STORED_PASSENGERS),
  pickup_place_id:   z.string().optional(),
  pickup_place_name: z.string().optional(),
  pickup_latitude:   z.number().optional(),
  pickup_longitude:  z.number().optional(),
  destination_place_id:   z.string().optional(),
  destination_place_name: z.string().optional(),
  destination_latitude:   z.number().optional(),
  destination_longitude:  z.number().optional(),
  origin_text:       z.string().optional(),
  destination_text:  z.string().optional(),
  special_notes:     z.string().optional(),
  coupon_code:       z.string().optional(),
  payment_model:     z.enum(['full', 'deposit', 'pre_auth']).default('full'),
  source_channel:    z.enum(['app','web','whatsapp','agency_link','affiliate_link','admin_manual']).default('app'),
  // Veículos (privativo)
  vehicles:          z.array(z.object({
    vehicleId: z.string().uuid(),
    quantity:  z.number().int().min(1),
  })).optional(),
  // Para transfer via cotação
  quote_id:          z.string().uuid().optional(),
}).superRefine(enforceLegacyPassengerLimit(50));

// ── POST /api/bookings ─────────────────────────────────
router.post('/', authenticate, async (req, res, next) => {
  try {
    const body = createBookingSchema.parse(req.body);

    // Sob cotação (128): passeio/rota sem valor fixo não se reserva por aqui.
    const cotacaoErr = await checkQuoteOnly({
      service_type: body.service_type,
      service_id:   body.service_type === 'transfer' ? body.route_id : body.service_id,
      agencia:      MERCADO,
      regiao:       body.region_id,
    });
    if (cotacaoErr) return res.status(400).json({ error: cotacaoErr });

    // Item criado por agência só se compra na loja dela.
    await conferirCompra([{ ...body, service_id: body.service_type === 'transfer' ? body.route_id : body.service_id }]);

    // ── Calcula preço no backend (única fonte de verdade) ──
    let pricing;

    if (body.service_type === 'tour') {
      if (body.booking_mode === 'private') {
        pricing = await calculatePrivateTour({
          regionId:    body.region_id,
          tourId:      body.service_id,
          serviceDate: body.service_date,
          vehicles:    body.vehicles || [],
          couponCode:  body.coupon_code,
          userId:      req.user.id,
          agencia:     MERCADO,
        });
      } else {
        pricing = await calculateSharedTour({
          regionId:    body.region_id,
          tourId:      body.service_id,
          serviceDate: body.service_date,
          peopleCount: body.people_count,
          couponCode:  body.coupon_code,
          userId:      req.user.id,
          agencia:     MERCADO,
        });
      }
    } else {
      // transfer
      if (body.route_id) {
        // Rota tabelada
        pricing = await calculateTabbedTransfer({
          regionId:    body.region_id,
          routeId:     body.route_id,
          serviceDate: body.service_date,
          serviceTime: body.service_time,
          vehicles:    body.vehicles || [],
          couponCode:  body.coupon_code,
          userId:      req.user.id,
          agencia:     MERCADO,
        });
      } else if (body.quote_id) {
        // Transfer por cotação aceita
        const { data: quote } = await supabase
          .from('transfer_quotes')
          .select('*')
          .eq('id', body.quote_id)
          .eq('user_id', req.user.id)
          .eq('status', 'accepted')
          .single();

        if (!quote) {
          return res.status(400).json({ error: 'Cotação não encontrada ou não aceita' });
        }

        pricing = {
          subtotalAmount:   quote.quoted_price,
          seasonAdditional: 0,
          discountAmount:   0,
          totalAmount:      quote.quoted_price,
          couponId:         null,
          vehicleDetails:   [],
        };
      } else {
        return res.status(400).json({ error: 'Informe route_id (rota tabelada) ou quote_id (cotação)' });
      }
    }

    // ── Valida capacidade de veículos no privativo ─────
    if (body.booking_mode === 'private' && pricing.vehicleDetails) {
      const totalCapacity = pricing.vehicleDetails.reduce(
        (sum, v) => sum + v.vehicleCapacity * v.quantity, 0
      );
      if (totalCapacity < body.people_count) {
        return res.status(400).json({
          error: `Capacidade insuficiente. Selecionados: ${totalCapacity} lugares, necessário: ${body.people_count}`,
        });
      }
    }

    // ── Cria a reserva ─────────────────────────────────
    const { data: booking, error: bookingError } = await supabase
      .from('bookings')
      .insert({
        user_id:                  req.user.id,
        region_id:                body.region_id,
        service_type:             body.service_type,
        service_id:               body.service_id,
        route_id:                 body.route_id,
        schedule_id:              body.schedule_id,
        booking_mode:             body.booking_mode,
        service_date:             body.service_date,
        service_time:             body.service_time,
        people_count:             body.people_count,
        pickup_place_id:          body.pickup_place_id,
        pickup_place_name:        body.pickup_place_name,
        pickup_latitude:          body.pickup_latitude,
        pickup_longitude:         body.pickup_longitude,
        destination_place_id:     body.destination_place_id,
        destination_place_name:   body.destination_place_name,
        destination_latitude:     body.destination_latitude,
        destination_longitude:    body.destination_longitude,
        origin_text:              body.origin_text,
        destination_text:         body.destination_text,
        special_notes:            body.special_notes,
        subtotal_amount:          pricing.subtotalAmount,
        season_additional_amount: pricing.seasonAdditional,
        discount_amount:          pricing.discountAmount,
        total_amount:             pricing.totalAmount,
        coupon_id:                pricing.couponId,
        payment_model:            body.payment_model,
        source_channel:           body.source_channel,
        status_commercial:        'awaiting_payment',
        status_operational:       'new',
      })
      .select()
      .single();

    if (bookingError) throw bookingError;

    // ── Salva snapshot dos veículos (privativo) ────────
    if (body.booking_mode === 'private' && pricing.vehicleDetails?.length > 0) {
      const vehicleRows = pricing.vehicleDetails.map(v => ({
        booking_id:                booking.id,
        vehicle_id:                v.vehicleId,
        vehicle_name_snapshot:     v.vehicleName,
        vehicle_capacity_snapshot: v.vehicleCapacity,
        quantity:                  v.quantity,
        unit_price:                v.unitPrice,
        total_price:               v.totalPrice,
      }));

      const { error: vehicleError } = await supabase
        .from('booking_vehicles')
        .insert(vehicleRows);

      if (vehicleError) throw vehicleError;
    }

    // ── Salva snapshot do item principal ───────────────
    const serviceSnapshot = await getServiceSnapshot(body.service_type, body.service_id);
    await supabase.from('booking_items').insert({
      booking_id:           booking.id,
      service_type:         body.service_type,
      service_id:           body.service_id,
      title_snapshot:       serviceSnapshot.name,
      description_snapshot: serviceSnapshot.description,
      quantity:             body.people_count,
      unit_price:           pricing.subtotalAmount / body.people_count,
      total_price:          pricing.totalAmount,
    });

    // ── Registra uso do cupom ──────────────────────────
    if (pricing.couponId) {
      await supabase.from('coupon_redemptions').insert({
        coupon_id:               pricing.couponId,
        user_id:                 req.user.id,
        booking_id:              booking.id,
        discount_applied_amount: pricing.discountAmount,
      });
    }

    // ── Atualiza cotação se veio de quote ──────────────
    if (body.quote_id) {
      await supabase
        .from('transfer_quotes')
        .update({ status: 'paid', booking_id: booking.id })
        .eq('id', body.quote_id);
    }

    res.status(201).json({ booking, pricing });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: 'Dados inválidos', details: err.errors });
    }
    next(err);
  }
});

// Nome e foto do serviço de cada reserva. A tabela `bookings` guarda só o
// service_id — sem isso o app do turista cai no gradiente genérico e no rótulo
// "Passeio · CÓDIGO", e o cliente não reconhece o que reservou. Duas consultas
// em lote (uma por tipo), tolerante a falha: se der erro, a lista sai como antes.
async function enrichServiceInfo(bookings) {
  const tourIds  = [...new Set(bookings.filter(b => b.service_type === 'tour'     && b.service_id).map(b => b.service_id))];
  const routeIds = [...new Set(bookings.filter(b => b.service_type === 'transfer' && b.service_id).map(b => b.service_id))];
  const info = new Map();

  if (tourIds.length > 0) {
    const { data } = await supabase
      .from('tours').select('id, name, cover_image_url').in('id', tourIds);
    for (const t of data || []) info.set(t.id, { name: t.name, cover: t.cover_image_url });
    const cotados = tourIds.filter(x => !info.has(x));
    const fotos = await fotosDasCotacoes(supabase, 'tour', cotados);
    for (const [id, name] of await nomesDasCotacoesDePasseio(supabase, cotados)) info.set(id, { name, cover: fotos.get(id) });
  }
  if (routeIds.length > 0) {
    const { data } = await supabase
      .from('transfer_routes')
      .select('id, origin_name, destination_name, cover_image_url')
      .in('id', routeIds);
    for (const r of data || []) {
      info.set(r.id, {
        name:  [r.origin_name, r.destination_name].filter(Boolean).join(' → ') || null,
        cover: r.cover_image_url,
      });
    }
  }

  for (const [id, v] of await nomesDosAlugueis(supabase, bookings)) info.set(id, { name: v.nome, cover: v.foto });
  const fotosCotadas = await fotosDasCotacoes(supabase, 'transfer', routeIds.filter(x => !info.has(x)));

  for (const b of bookings) {
    let it = b.service_id ? info.get(b.service_id) : null;
    // Translado cotado (sem rota de tabela): o trajeto é o nome.
    if (!it && b.service_type === 'transfer') it = { name: [b.origin_text, b.destination_text].filter(Boolean).join(' → '), cover: fotosCotadas.get(b.service_id) };
    if (!it) continue;
    b.service_name    = it.name  || null;
    b.cover_image_url = it.cover || null;
  }
  const semFoto = bookings.filter(b => b.service_type === 'transfer' && !b.cover_image_url);
  const veiculos = await fotosDosVeiculos(supabase, semFoto.map(b => b.id));
  for (const b of semFoto) if (veiculos.has(b.id)) b.cover_image_url = veiculos.get(b.id);
}

// Quem paga por sinal ainda deve o resto no embarque: a lista precisa dos dois
// valores para não anunciar o total como pago.
async function anexarSinal(bookings) {
  const porId = new Map(bookings.filter(b => b.payment_model === 'deposit').map(b => [b.id, b]));
  if (!porId.size) return;
  const { data } = await supabase.from('booking_sinal_plans')
    .select('booking_id, sinal_centavos, saldo_centavos').in('booking_id', [...porId.keys()]);
  for (const p of data || []) {
    porId.get(p.booking_id).sinal = { sinal_centavos: Number(p.sinal_centavos), saldo_centavos: Number(p.saldo_centavos) };
  }
}

// ── GET /api/bookings ──────────────────────────────────
router.get('/', authenticate, async (req, res, next) => {
  try {
    const { status_commercial, status_operational, page = 1, limit = 20 } = req.query;
    const offset = (page - 1) * limit;

    // Varredura lazy (R3): cancela reservas com prazo de pagamento vencido antes
    // de o cliente ver a lista. Best-effort e inerte com a flag off.
    await sweepExpiredLegBookings().catch(() => {});
    // Reservas NÃO PAGAS cuja DATA do serviço já passou → Canceladas, para não
    // aparecerem como pagáveis. Best-effort.
    await cancelExpiredUnpaidBookings().catch(() => {});

    // Conciliação lazy: confere no Mercado Pago os pagamentos AINDA PENDENTES
    // deste cliente antes de montar a lista. É o momento certo — quem pagou o
    // PIX no app do banco e fechou o Turiva volta justamente aqui para ver se
    // caiu. Cobre o caso do aviso do MP que não chegou (rede, deploy, API fora).
    // Só leitura no MP e best-effort: a lista abre mesmo com o MP fora do ar.
    await reconciliarPagamentosDoCliente(req.user.id, {
      aoAprovar:     onPaymentApproved,
      resolverToken: async (operatorId) => (await getOperatorMp(operatorId))?.token || null,
    }).catch(() => {});
    // O mesmo para o sinal: pagou o Pix, fechou o app e o aviso não chegou.
    await conciliarSinais(req.user.id, supabase).catch(() => {});

    let query = supabase
      .from('bookings')
      .select(`
        id, booking_code, service_type, service_id, booking_mode, source_channel, operator_id,
        service_date, service_time, people_count,
        total_amount, payment_model, payment_status, status_commercial, status_operational,
        pickup_place_name, destination_place_name,
        origin_text, destination_text, order_group_id,
        created_at,
        booking_vehicles ( vehicle_name_snapshot, quantity, unit_price ),
        payments ( status, paid_at )
      `, { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    // "Minhas Reservas" = as reservas do PRÓPRIO usuário logado, seja qual for o
    // papel. Isto aqui é a tela do turista (só o app do turista chama esta rota).
    // O admin vê tudo no painel; o operador vê a fila/atribuídas no app do
    // operador (GET /api/operator/bookings) — não aqui. Antes, admin/finance
    // caíam SEM filtro e viam TODAS as reservas da plataforma (pareciam
    // repetidas ao entrar como admin), e o operador via as atribuídas em vez das
    // próprias. Agora todo mundo vê só as suas.
    query = query.eq('user_id', req.user.id);
    // Dentro da loja de uma agência, só o que é com ela.
    if (req.query.loja) {
      const { agenciaDaLoja } = await import('../services/lojaPedidos.js');
      const agencia = await agenciaDaLoja(req.query.loja);
      if (!agencia) return res.json({ data: [], total: 0, page: Number(page), limit: Number(limit) });
      query = query.eq('operator_id', agencia.id);
    }

    if (status_commercial)  query = query.eq('status_commercial', status_commercial);
    if (status_operational) query = query.eq('status_operational', status_operational);

    const { data, error, count } = await query;
    if (error) throw error;

    await enrichServiceInfo(data || []).catch(() => {});
    await anexarSinal(data || []).catch(() => {});
    await anexarPeriodoDoAluguel(supabase, data || []);
    await comSinal(data || []).catch((e) => console.error('[sinal] reservas:', e?.message));
    await anexarDevolucaoCliente(supabase, data || []).catch(e => console.error('[devolução cliente]', e.code || 'indisponível'));
    const baixas = await fechamentosWhatsapp(supabase, (data || []).filter(b => b.source_channel === 'whatsapp')
      .map(b => b.id), 'saldo');
    for (const reserva of data || []) {
      if (baixas.has(reserva.id)) reserva.saldo_whatsapp = saldoPublicoWhatsapp(baixas.get(reserva.id));
    }

    res.json({ data, total: count, page: Number(page), limit: Number(limit) });
  } catch (err) { next(err); }
});

// ── GET /api/bookings/:id ──────────────────────────────
async function controleWhatsapp(req,acao) {
  const {data,error}=await supabase.rpc('turiva_controle_wa_cancelamento',{
    ator:req.user.id,acao,reserva:req.params.id||null
  });
  if(error || data==null) throw error || new Error('Revisão de cancelamento indisponível');
  return data;
}
async function controleSinal(req,acao,centavos=null){
  const wa=await controleWhatsapp(req,acao);
  if(acao!=='listar' && wa!=='comum') return wa;
  const {data,error}=await supabase.rpc('turiva_controle_sinal',{
    ator:req.user.id,acao,reserva:req.params.id||null,centavos
  });
  if(error || data==null) throw error || new Error('Consulta indisponível');
  if(acao==='listar' && Array.isArray(data) && Array.isArray(wa)){
    const porId=new Map([...data,...wa].map(item=>[item.id,item]));
    return [...porId.values()].sort((a,b)=>String(b.pedido||'').localeCompare(String(a.pedido||'')));
  }
  return data;
}
router.get('/controle/sinais',authenticate,requireOperator,async(req,res,next)=>{
  try {
    let lista=await controleSinal(req,'listar');
    if(!Array.isArray(lista))return res.sendStatus(403);
    if(req.vendedor)lista=await comVendedor(req,lista);
    res.set('Cache-Control','no-store').json({lista});
  }catch(e){next(e)}
});
router.get('/:id/controle-sinal',authenticate,async(req,res,next)=>{
  try{
    const item=await controleSinal(req,'consulta');
    if(item==='negado')return res.sendStatus(404);
    res.set('Cache-Control','no-store').json({item:item==='comum'?null:item});
  }catch(e){next(e)}
});
router.post('/:id/controle-sinal',authenticate,requireOperator,async(req,res,next)=>{
  try{
    const {acao,centavos,conferido}=req.body||{};
    if(req.user.user_type!=='admin'&&acao!=='receber')return res.status(403).json({error:'Apenas o Admin decide cancelamentos.'});
    if(!['pedir','aprovar','recusar','receber','embarcar','concluir'].includes(acao)||conferido!==true||
      (acao==='receber'&&(!Number.isSafeInteger(centavos)||centavos<=0)))return res.sendStatus(400);
    const estado=await controleSinal(req,acao,acao==='receber'?centavos:null);
    if(!['registrado','em_revisao'].includes(estado))return res.status(409).json({error:'Ação bloqueada. Confira a reserva e os registros de pagamento e embarque.'});
    if(['aprovar','recusar'].includes(acao))avisarDecisaoDoCancelamento(req.params.id,acao==='aprovar').catch(e=>console.error('[cancelamento] avisos:',e?.message));
    res.json({estado});
  }catch(e){next(e)}
});
router.get('/:id', authenticate, async (req, res, next) => {
  try {
    // Varredura lazy (R3): garante que uma reserva com prazo vencido apareça já
    // cancelada quando o cliente abre o detalhe. Best-effort e inerte com flag off.
    await sweepExpiredLegBookings().catch(() => {});

    // A conciliação rodava só na LISTA. Quem abria o DETALHE direto — que é o
    // caminho de quem acabou de pagar e quer conferir aquela reserva — via
    // "Aguardando pagamento" e um botão "Pagar agora" numa reserva já paga.
    // Duas telas do mesmo pedido discordando, e a mais perigosa oferecendo
    // pagar de novo.
    //
    // Mesmas contenções da lista: só leitura no Mercado Pago, só pagamento
    // 'pending', best-effort. O detalhe abre mesmo com o gateway fora do ar.
    await reconciliarPagamentosDoCliente(req.user.id, {
      aoAprovar:     onPaymentApproved,
      resolverToken: async (operatorId) => (await getOperatorMp(operatorId))?.token || null,
    }).catch(() => {});

    const { data, error } = await supabase
      .from('bookings')
      .select(`
        *,
        regions ( name ),
        booking_vehicles ( * ),
        booking_items ( * ),
        payments ( * )
      `)
      .eq('id', req.params.id)
      .single();

    if (error || !data) return res.status(404).json({ error: 'Reserva não encontrada' });

    // Turista só acessa sua própria reserva
    // Quem pode abrir ESTA reserva. Operador só a sua: ver a fila para aceitar
    // é outra rota (GET /api/operator/bookings) e não justifica ler qualquer
    // reserva da plataforma — aqui vêm contato e dados do cliente.
    const dono = req.user.user_type === 'admin' || req.user.user_type === 'finance'
      || (req.user.user_type === 'tourist' && data.user_id === req.user.id)
      || ((req.user.user_type === 'operator' || req.user.user_type === 'agency')
          && data.operator_id === req.user.id);
    if (!dono) {
      console.warn('[bookings] leitura negada: reserva=%s usuário=%s tipo=%s',
        req.params.id, req.user.id, req.user.user_type);
      // 404, não 403: não confirma que a reserva existe.
      return res.status(404).json({ error: 'Reserva não encontrada' });
    }

    if (data.source_channel === 'whatsapp') {
      const baixa = (await fechamentosWhatsapp(supabase, [data.id], 'saldo')).get(data.id);
      if (baixa) {
        data.saldo_whatsapp = saldoPublicoWhatsapp(baixa);
        delete data.completion_pin;
      }
    }

    // PIN de conclusão (096) é segredo do CLIENTE — o operador não pode vê-lo,
    // senão ele concluiria sozinho e a trava não valeria nada. Só o próprio
    // turista dono da reserva recebe o código.
    const donoTurista = req.user.user_type === 'tourist' && data.user_id === req.user.id;
    if (!donoTurista) delete data.completion_pin;
    else if (isPrivateOperatorFixture(data.id)) {
      res.set('Cache-Control', 'private, no-store');
      delete data.completion_pin;
      if (data.service_type === 'transfer' && isHomologationBooking(data.id)
        && isHomologationBooking(data.id, { TURIVA_HOMOLOGATION_BOOKING_IDS: process.env.TURIVA_TRANSFER_HOMOLOGATION_BOOKING_IDS })
        && process.env.TURIVA_TRANSFER_FLEET_DISPATCH_ENABLED === 'true') {
        const result = await managedTransferOwnerPin(supabase, data.id, req.user.id);
        if (result.pin) data.completion_pin = result.pin;
      }
    }
    // Mesma identificação visual da lista (nome + foto do serviço) no detalhe.
    await enrichServiceInfo([data]).catch(() => {});
    // O sinal desta reserva: já pago, ou a porcentagem que a loja da agência pede.
    await anexarSinal([data]).catch(() => {});
    await comSinal([data]).catch((e) => console.error('[sinal] reserva:', e?.message));
    if (data.user_id === req.user.id) {
      await anexarDevolucaoCliente(supabase, [data]).catch(e => console.error('[devolução cliente]', e.code || 'indisponível'));
    }

    // Sem embed por FK (frágil) — busca cliente/operador à parte e junta em memória.
    const ids = [data.user_id, data.operator_id].filter(Boolean);
    if (ids.length > 0) {
      const { data: users } = await supabase
        .from('users').select('id, full_name, phone, email').in('id', ids);
      const byId = new Map((users || []).map((u) => [u.id, u]));
      data.users    = byId.get(data.user_id) || null;
      data.operator = data.operator_id ? (byId.get(data.operator_id) || null) : null;
    }

    // ── Despacho, para o cliente ────────────────────────────────────────────
    // O operador despacha (motorista, veículo, telefone) e o cliente não via
    // NADA disso: a tela dele continuava idêntica a antes do despacho, e a
    // impressão era de que o sistema não tinha atualizado.
    //
    // Só depois de PAGO, e só os campos que interessam a quem vai embarcar.
    // `dispatch_notes` e `confirmation_notes` ficam de fora de propósito: são
    // recado interno do operador para a equipe dele, não para o cliente.
    if (data.status_commercial === 'paid') {
      try {
        const { data: desp } = await supabase
          .from('operational_assignments')
          .select('*')   // executor_role (migração 132) pode não existir ainda
          .eq('booking_id', data.id)
          .order('created_at', { ascending: false })
          .limit(1);
        const d = desp?.[0];
        if (d && (d.driver_name || d.real_vehicle_text)) {
          data.dispatch = {
            driver_name:  d.driver_name || null,
            driver_phone: d.driver_phone || null,
            vehicle_text: d.real_vehicle_text || null,
            role:         d.executor_role || 'driver',
            ...(d.executor_titulo ? { title: d.executor_titulo } : {}),
            dispatched_at: d.created_at || null,
          };
        }
      } catch (e) {
        // 42703 = driver_name/driver_phone ausentes (migration 017 pendente).
        // Ficar sem o bloco do motorista é bem melhor que derrubar o detalhe.
        if (e?.code !== '42703') console.error('[bookings] despacho:', e?.message);
      }
    }

    data.os_disponivel = osLiberadaAoCliente(data);

    // Adiciona link do Maps se tiver coordenadas
    if (data.pickup_latitude && data.destination_latitude) {
      data.maps_route_url =
        `https://www.google.com/maps/dir/?api=1` +
        `&origin=${data.pickup_latitude},${data.pickup_longitude}` +
        `&destination=${data.destination_latitude},${data.destination_longitude}` +
        `&travelmode=driving`;
    }

    // ── Motor de pernas (Etapa 2, Onda A) — atrás da flag ────────────────
    // Quando ligado E o pedido tem pernas (privativo/transfer de rota), expõe
    // legs[] + agregado + total dinâmico (soma das pernas aceitas). Pedidos
    // sem pernas (compartilhado/cotação, Onda B) ficam exatamente como hoje.
    if (await isBookingLegsEngineEnabled()) {
      const { data: legs, error: legsErr } = await supabase
        .from('booking_legs')
        .select(`
          id, leg_number, vehicle_id, vehicle_name_snapshot, vehicle_type_snapshot,
          vehicle_capacity_snapshot, pax_count, leg_price, operator_id,
          status_leg, acceptance_expires_at
        `)
        .eq('booking_id', data.id)
        .order('leg_number', { ascending: true });

      if (!legsErr && legs && legs.length > 0) {
        const accepted  = legs.filter((l) => l.status_leg === 'accepted');
        const pendingL  = legs.filter((l) => l.status_leg === 'awaiting_acceptance');
        const cancelled = legs.filter((l) => l.status_leg === 'cancelled');
        const expired   = legs.filter((l) => l.status_leg === 'expired');

        data.legs = legs;
        data.legs_summary = {
          total_legs:      legs.length,
          accepted_count:  accepted.length,
          pending_count:   pendingL.length,
          cancelled_count: cancelled.length,
          expired_count:   expired.length,
          // Combo fechado = nenhuma perna pendente/expirada e ao menos 1 aceita.
          all_accepted:    accepted.length > 0 && pendingL.length === 0 && expired.length === 0,
          // Total dinâmico (R3): soma só das pernas ACEITAS — é o valor que o
          // cliente pagaria hoje via checkout parcial.
          dynamic_total_accepted: Math.round(accepted.reduce((s, l) => s + Number(l.leg_price), 0) * 100) / 100,
        };
      } else if (legsErr) {
        console.error('[bookings/:id] leitura de booking_legs falhou (segue sem legs[]):', legsErr.message);
      }
    }

    // Local definido no cadastro: a tela mostra a orientação e o mapa.
    const embarque = await embarqueDaReserva(data);
    if (embarque) data.embarque = embarque;
    // Aluguel: período, termo de responsabilidade, código de entrega e devolução.
    if (ehAluguel(data)) data.aluguel = await aluguelDaReserva(data, { cliente: data.user_id === req.user.id });

    // O aceite já atribui operator_id, mas ainda não confirma a Taxa de Reserva.
    // Tanto na loja própria quanto no site oficial o contato fica fechado.
    res.json(protegerPartesReserva(data, req.user));
  } catch (err) { next(err); }
});

// ── GET /api/bookings/:id/os[/pdf] ─────────────────────
// Ordem de Serviço do próprio cliente, com a reserva finalizada.
router.get('/:id/os', authenticate, createOsHandler({ cliente: true }));
router.get('/:id/os/pdf', authenticate, createOsHandler({ cliente: true, pdf: true }));

montarRotasCancelamentoSinalHml(router,{authenticate,db:supabase});

// ── POST /api/bookings/:id/cancel ─────────────────────
router.post('/:id/cancel', authenticate, async (req, res, next) => {
  try {
    const { cancel_reason } = req.body;

    const { data: booking, error: findErr } = await supabase
      .from('bookings')
      .select('*')
      .eq('id', req.params.id)
      .single();

    if (findErr || !booking) return res.status(404).json({ error: 'Reserva não encontrada' });

    // Só o turista ficava restrito à própria reserva: qualquer agência logada
    // cancelava a de outra. 404, como no GET, para não confirmar que ela existe.
    if (!podeCancelarReserva(req.user, booking)) {
      console.warn('[bookings] cancelamento negado: reserva=%s usuário=%s tipo=%s', booking.id, req.user.id, req.user.user_type);
      return res.status(404).json({ error: 'Reserva não encontrada' });
    }

    if (['cancelled', 'completed'].includes(booking.status_commercial)) {
      return res.status(400).json({ error: 'Esta reserva não pode ser cancelada' });
    }

    if (booking.source_channel === 'whatsapp') {
      const estado = await controleWhatsapp(req,'pedir');
      if (estado === 'em_revisao') { avisarPedidoDeCancelamento(booking, cancel_reason); return res.status(202).json({estado}); }
      if (estado === 'negado') return res.sendStatus(404);
      if (estado !== 'comum') return res.status(409).json({error:'Este pedido não pode ser aberto. Consulte a reserva ou fale com a Turiva.'});
    }
    const plano=await supabase.from('booking_sinal_plans').select('booking_id').eq('booking_id',booking.id).maybeSingle();
    if(plano.error)throw plano.error;
    // Mantém revisão manual para reservas com plano de sinal: renovar e cancelar
    // em transações separadas permitiria emitir outro Pix entre as duas etapas.
    if(plano.data){
      const estado=await controleSinal(req,'pedir');
      if(estado==='em_revisao'){avisarPedidoDeCancelamento(booking,cancel_reason);return res.status(202).json({estado});}
      return res.status(409).json({error:'Pedido indisponível ou já decidido. Consulte a reserva.'});
    }
    const { data, error } = await supabase
      .from('bookings')
      .update({
        status_commercial:  'cancelled',
        status_operational: 'cancelled',
        cancel_reason,
        cancelled_at: new Date().toISOString(),
      })
      .eq('id', req.params.id)
      .select()
      .single();

    if (error) throw error;

    // Comissão de afiliado: serviço não realizado não gera comissão. Cancela a
    // comissão pendente e avisa quem indicou (app + WhatsApp). Best-effort —
    // nunca derruba o cancelamento da reserva.
    if (booking.affiliate_id) {
      const { cancelAffiliateCommission } = await import('../services/affiliateCommission.js');
      cancelAffiliateCommission({ ...booking, ...data }).catch((err) =>
        console.error('[afiliado] cancelamento de comissão falhou booking=%s err=%s', booking.id, err.message));
    }

    // Notifica a contraparte sobre o cancelamento
    const canceledByTourist = req.user.user_type === 'tourist';
    const tipo = serviceLabelBk(booking.service_type);
    if (canceledByTourist) {
      // Cliente cancelou → avisa quem ia atender e o admin. Os outros operadores
      // não têm nada com esta reserva e não recebem.
      if (booking.status_commercial === 'paid' || booking.operator_id) {
        const aviso = { bookingId: booking.id, templateKey: 'booking_cancelled', title: 'Reserva cancelada',
          body: `O cliente cancelou o ${tipo} ${booking.booking_code}.` };
        if (booking.operator_id) notifyUser({ userId: booking.operator_id, ...aviso });
        notifyAdmins(aviso);
      }
    } else {
      // Operação cancelou → avisa o turista
      notifyUser({
        userId:      booking.user_id,
        bookingId:   booking.id,
        templateKey: 'booking_cancelled',
        title:       'Reserva cancelada',
        body:        `Seu ${tipo} (${booking.booking_code}) foi cancelado. Em caso de dúvida, fale com o suporte.`,
      });
    }

    res.json({
      booking: data,
      cancellation: { message: 'Reserva cancelada. Se houve pagamento, a equipe analisa a devolução.' },
    });
  } catch (err) { next(err); }
});

// ── PATCH /api/bookings/:id/status — operação ─────────
router.patch('/:id/status', authenticate, requireOperator, async (req, res, next) => {
  try {
    const { status_operational, notes } = req.body;
    if(status_operational==='cancelled'){
      const plano=await supabase.from('booking_sinal_plans').select('booking_id').eq('booking_id',req.params.id).maybeSingle();
      if(plano.error)throw plano.error;
      if(plano.data)return res.status(409).json({error:'Use a revisão manual de sinais no painel Admin.'});
    }

    const validStatuses = [
      'awaiting_dispatch', 'confirmed', 'assigned',
      'en_route', 'in_progress', 'completed', 'cancelled', 'occurrence',
    ];

    if (!validStatuses.includes(status_operational)) {
      return res.status(400).json({ error: 'Status inválido' });
    }

    if (isPrivateOperatorFixture(req.params.id)) {
      return res.status(409).json({ error: 'Use as ações do piloto para iniciar ou concluir.' });
    }

    const updates = { status_operational };
    if (status_operational === 'completed') {
      updates.completed_at = new Date().toISOString();
    }

    // `requireOperator` só garante que quem chamou É operador — não que a
    // reserva seja DELE. Sem este recorte, qualquer operador autenticado
    // mudava o status operacional de qualquer reserva da plataforma, inclusive
    // concluir ou cancelar a corrida de um concorrente.
    //
    // O recorte vai no próprio UPDATE (e não num SELECT antes) para não abrir
    // janela entre conferir e gravar: se a reserva não for dele, nenhuma linha
    // é afetada e a resposta é 404 — igual à de reserva inexistente, para não
    // confirmar a existência de reservas alheias.
    let q = supabase.from('bookings').update(updates).eq('id', req.params.id);
    if (req.user.user_type !== 'admin') q = q.eq('operator_id', req.user.id);

    const { data, error } = await q.select().single();

    if (['wa_cancelamento_requer_revisao','wa_cancelamento_em_revisao'].includes(error?.message)) {
      return res.status(409).json({error:'Use a revisão manual de cancelamento no painel Admin.'});
    }
    if (error || !data) {
      console.warn('[bookings] status negado: reserva=%s usuário=%s tipo=%s',
        req.params.id, req.user.id, req.user.user_type);
      return res.status(404).json({ error: 'Reserva não encontrada' });
    }

    // Log de auditoria manual para observações
    if (notes) {
      await supabase.from('audit_logs').insert({
        user_id:        req.user.id,
        entity_type:    'bookings',
        entity_id:      data.id,
        action_type:    'status_change',
        new_values_json: { status_operational, notes },
      });
    }

    if (isPrivateOperatorFixture(data.id)) delete data.completion_pin;
    res.json(data);
  } catch (err) { next(err); }
});

// ── Helpers ────────────────────────────────────────────

// Cancelamento de reserva com sinal pago passa pela análise do admin: ele e o
// operador precisam saber que o pedido chegou.
function avisarPedidoDeCancelamento(booking, motivo) {
  const tipo = serviceLabelBk(booking.service_type), porque = String(motivo || '').trim().slice(0, 160);
  const base = { bookingId: booking.id, templateKey: 'booking_cancel_request', title: 'Pedido de cancelamento' };
  notifyAdmins({ ...base, body: `O cliente pediu para cancelar o ${tipo} ${booking.booking_code}${porque ? ` ("${porque}")` : ''}. Decida na Visão geral do Admin.` });
  if (booking.operator_id) notifyUser({ userId: booking.operator_id, ...base,
    body: `O cliente pediu para cancelar o ${tipo} ${booking.booking_code}. Aguarde a análise da Turiva antes de sair para o atendimento.` });
}

// Decisão do admin: cliente e operador ficam sabendo, e a comissão do afiliado cai junto.
async function avisarDecisaoDoCancelamento(id, aprovado) {
  const { data: b, error } = await supabase.from('bookings').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!b) return;
  const tipo = serviceLabelBk(b.service_type), base = { bookingId: b.id, templateKey: aprovado ? 'booking_cancelled' : 'booking_cancel_refused',
    title: aprovado ? 'Reserva cancelada' : 'Reserva mantida' };
  if (b.user_id) notifyUser({ userId: b.user_id, ...base, body: aprovado
    ? `O cancelamento do seu ${tipo} (${b.booking_code}) foi aprovado. Em caso de dúvida, fale com o suporte.`
    : `O cancelamento do seu ${tipo} (${b.booking_code}) não foi aprovado e a reserva continua valendo. Em caso de dúvida, fale com o suporte.` });
  if (b.operator_id) notifyUser({ userId: b.operator_id, ...base, body: aprovado
    ? `O ${tipo} ${b.booking_code} foi cancelado e saiu da sua agenda.` : `O ${tipo} ${b.booking_code} continua valendo. Siga com o atendimento.` });
  if (aprovado && b.affiliate_id) await (await import('../services/affiliateCommission.js')).cancelAffiliateCommission(b);
}

async function getServiceSnapshot(serviceType, serviceId) {
  if (serviceType === 'tour') {
    const { data } = await supabase
      .from('tours')
      .select('name, short_description')
      .eq('id', serviceId)
      .single();
    return { name: data?.name || '', description: data?.short_description || '' };
  } else {
    const { data } = await supabase
      .from('transfers')
      .select('name, short_description')
      .eq('id', serviceId)
      .single();
    return { name: data?.name || '', description: data?.short_description || '' };
  }
}

// =============================================================================
// CHAT POR RESERVA (item 7) — cliente ↔ operador (admin vê tudo)
// =============================================================================

// Estados ANTES do pagamento: cliente e operador ainda não conversam entre si.
// O atendimento só é liberado quando a reserva está paga (evita combinarem por
// fora sem pagar, e mantém a identidade das partes oculta até lá). O admin/Turiva
// não tem esse limite — precisa dar suporte a qualquer momento.
const CHAT_PRE_PAGAMENTO = ['draft', 'awaiting_acceptance', 'awaiting_payment', 'payment_failed'];

// Quem pode ver/enviar mensagens desta reserva, e com qual papel.
async function acessoChat(req, bookingId) {
  const { data: b } = await supabase
    .from('bookings').select('id, user_id, operator_id, status_commercial').eq('id', bookingId).maybeSingle();
  if (!b) return { ok: false, code: 404 };
  const u = req.user;
  if (u.user_type === 'admin' || u.user_type === 'finance') return { ok: true, role: 'admin', booking: b };

  const souDono     = u.user_type === 'tourist' && b.user_id === u.id;
  const souOperador = (u.user_type === 'operator' || u.user_type === 'agency') && b.operator_id === u.id;
  if (!souDono && !souOperador) return { ok: false, code: 404 };

  // Parte da reserva, mas ainda sem pagamento → chat bloqueado (403 com aviso).
  if (CHAT_PRE_PAGAMENTO.includes(b.status_commercial)) {
    return { ok: false, code: 403, error: 'O chat fica disponível após o pagamento.' };
  }
  return { ok: true, role: souDono ? 'tourist' : 'operator', booking: b };
}

// ── GET /api/bookings/:id/messages ─────────────────────
router.get('/:id/messages', authenticate, async (req, res, next) => {
  try {
    const acc = await acessoChat(req, req.params.id);
    if (!acc.ok) return res.status(acc.code).json({ error: acc.error || 'Reserva não encontrada' });
    const { data, error } = await supabase
      .from('booking_messages')
      .select('id, sender_user_id, sender_role, body, created_at, read_at')
      .eq('booking_id', req.params.id)
      .order('created_at', { ascending: true })
      .limit(500);
    if (error) { if (error.code === '42P01') return res.json([]); throw error; }
    // Marca como lidas as mensagens que NÃO são deste papel (best-effort).
    supabase.from('booking_messages')
      .update({ read_at: new Date().toISOString() })
      .eq('booking_id', req.params.id).is('read_at', null).neq('sender_role', acc.role)
      .then(() => {}, () => {});
    res.json(data || []);
  } catch (err) { next(err); }
});

// ── POST /api/bookings/:id/messages ────────────────────
router.post('/:id/messages', authenticate, async (req, res, next) => {
  try {
    const acc = await acessoChat(req, req.params.id);
    if (!acc.ok) return res.status(acc.code).json({ error: acc.error || 'Reserva não encontrada' });
    const body = String(req.body?.body || '').trim().slice(0, 2000);
    if (!body) return res.status(400).json({ error: 'Mensagem vazia' });

    const { data, error } = await supabase
      .from('booking_messages')
      .insert({ booking_id: req.params.id, sender_user_id: req.user.id, sender_role: acc.role, body })
      .select('id, sender_user_id, sender_role, body, created_at')
      .single();
    if (error) {
      if (error.code === '42P01') return res.status(503).json({ error: 'Chat indisponível (migração 100 pendente).' });
      throw error;
    }

    // Avisa a OUTRA parte (push + central). Cliente→operador ou operador→cliente.
    const b = acc.booking;
    const destino = acc.role === 'tourist' ? b.operator_id : b.user_id;
    if (destino) {
      notifyUser({
        userId:      destino,
        bookingId:   b.id,
        templateKey: 'chat_message',
        title:       acc.role === 'tourist' ? 'Nova mensagem do cliente 💬' : 'Nova mensagem do operador 💬',
        body:        body.slice(0, 140),
      });
    }
    res.status(201).json(data);
  } catch (err) { next(err); }
});

// ── DELETE /api/bookings/:id/messages/:msgId ───────────
// Só o AUTOR da mensagem (ou admin) pode excluir.
router.delete('/:id/messages/:msgId', authenticate, async (req, res, next) => {
  try {
    const acc = await acessoChat(req, req.params.id);
    if (!acc.ok) return res.status(acc.code).json({ error: acc.error || 'Reserva não encontrada' });
    const { data: msg } = await supabase
      .from('booking_messages').select('id, sender_user_id')
      .eq('id', req.params.msgId).eq('booking_id', req.params.id).maybeSingle();
    if (!msg) return res.status(404).json({ error: 'Mensagem não encontrada' });
    if (acc.role !== 'admin' && msg.sender_user_id !== req.user.id) {
      return res.status(403).json({ error: 'Só quem enviou pode excluir.' });
    }
    await supabase.from('booking_messages').delete().eq('id', req.params.msgId);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// ── DELETE /api/bookings/:id/conversation — apaga a conversa inteira ───
// Remove todas as mensagens da reserva. Acessível às partes da reserva.
router.delete('/:id/conversation', authenticate, async (req, res, next) => {
  try {
    const acc = await acessoChat(req, req.params.id);
    if (!acc.ok) return res.status(acc.code).json({ error: acc.error || 'Reserva não encontrada' });
    await supabase.from('booking_messages').delete().eq('booking_id', req.params.id);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

export default router;

