// ── routes/os.js ────────────────────────────────────────
// Link PÚBLICO da Ordem de Serviço: GET /api/os/:token
//
// Aberto de propósito — quem abre é o passageiro ou o motorista, que não têm
// conta. O acesso é controlado pelo token assinado (lib/osToken.js), não por
// sessão. Devolve SÓ o que a OS mostra; nada de dados financeiros da
// operador, cadastro do cliente ou outras reservas.
import { reservaJaPaga } from '../services/contatoCotacao.js';
import { Router } from 'express';
import { supabase } from '../supabase.js';
import { cooperativaDe } from '../services/cooperativa.js';
import { generateOrderPDF } from '../../../operador/src/lib/orderPDF.js';
import { cpfCompletoNaOs, fechamentosWhatsapp, resumoOsWhatsapp } from '../services/fechamentoWhatsappOs.js';
import { saldosDasReservas } from '../services/saldoReserva.js';
import { trechosDasReservas } from '../services/idaVolta.js';
import { verifyOsToken } from '../lib/osToken.js';
import { vendedorDoAtendimento } from '../services/vendedorDoAtendimento.js';

/** A OS entra no detalhe da reserva do cliente depois do serviço finalizado. */
export const osLiberadaAoCliente = (b) => b?.service_type !== 'rental' && b?.status_operational === 'completed' && b.status_commercial !== 'cancelled';

// Logo da agência no PDF: só do nosso armazenamento, pequeno e sem segurar o
// download. Sem ele, o cabeçalho sai com as iniciais.
async function logoEmBase64(url) {
  try {
    if (!url || new URL(url).host !== new URL(process.env.SUPABASE_URL).host) return null;
    const r = await fetch(url, { signal: AbortSignal.timeout(2500) });
    const tipo = r.headers.get('content-type') || '';
    if (!r.ok || !/^image\/(jpeg|png)/.test(tipo)) return null;
    const bytes = Buffer.from(await r.arrayBuffer());
    return bytes.length <= 700_000 ? `data:${tipo.split(';')[0]};base64,${bytes.toString('base64')}` : null;
  } catch { return null; }
}

export function createOsHandler({
  db = supabase, pdf = false, operadorAutenticado = false, cliente: viaDoCliente = false,
  verify = verifyOsToken, agora = () => new Date(),
  attach = async (...args) => (await import('../services/serviceDetails.js')).attachServiceDetails(...args),
} = {}) {
  return async (req, res, next) => {
    try {
      res.set('Cache-Control', 'private, no-store');
      res.set('Referrer-Policy', 'no-referrer');
      let bookingId, semRecado = viaDoCliente;
      if (operadorAutenticado || viaDoCliente) {
        bookingId = req.params.id;
        if (!req.user?.id) return res.status(401).json({ error: 'Faça login para baixar a OS.' });
      } else {
        try {
          const link = verify(req.params.token);
          bookingId = link.booking_id;
          semRecado = link.via === 'cliente'; // link que foi para o WhatsApp do cliente
        }
        catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
      }

      const { data: booking, error } = await db
        .from('bookings')
        .select(`id, booking_code, service_type, service_id, booking_mode, service_date,
                 service_time, people_count, total_amount, origin_text, destination_text,
                 pickup_place_name, destination_place_name, special_notes,
                 status_commercial, status_operational, payment_status, user_id, operator_id`)
        .eq('id', bookingId)
        .maybeSingle();
      if (error) throw error;
      if (!booking) return res.status(404).json({ error: 'Ordem de serviço não encontrada.' });

      if (operadorAutenticado && req.user.user_type !== 'admin' && booking.operator_id !== req.user.id) {
        return res.status(403).json({ error: 'Reserva de outro operador.' });
      }
      // A OS traz nome e telefone do cliente: antes do pagamento ela não sai.
      if (operadorAutenticado && !['admin', 'finance'].includes(req.user.user_type) && !reservaJaPaga(booking)) {
        return res.status(409).json({ error: 'A ordem de serviço fica disponível depois do pagamento confirmado.' });
      }
      if (viaDoCliente) {
        // 404, não 403: não confirma que a reserva existe.
        if (req.user.user_type !== 'admin' && booking.user_id !== req.user.id) {
          return res.status(404).json({ error: 'Ordem de serviço não encontrada.' });
        }
        if (!osLiberadaAoCliente(booking)) {
          return res.status(409).json({ error: 'A ordem de serviço fica disponível quando o serviço é finalizado.' });
        }
      }

      // Dados do despacho (veículo real, motorista, observações).
      let { data: assignment, error: aErr } = await db
        .from('operational_assignments')
        .select(`real_vehicle_text, driver_name, driver_phone, dispatch_notes, executor_role${(await cooperativaDe(booking.operator_id, db)) ? ', executor_titulo' : ''}`)
        .eq('booking_id', booking.id).order('updated_at', { ascending: false }).limit(1)
        .maybeSingle();
      // executor_role é da migração 132 — sem ela, todo executor é motorista.
      if (aErr && (aErr.code === '42703' || aErr.code === 'PGRST204')) {
        ({ data: assignment } = await db
          .from('operational_assignments')
          .select('real_vehicle_text, driver_name, driver_phone, dispatch_notes')
          .eq('booking_id', booking.id).order('updated_at', { ascending: false }).limit(1)
          .maybeSingle());
      }

      // Observações do despacho são recado do operador para a equipe dele: o app
      // já as esconde do cliente no detalhe da reserva.
      if (semRecado && assignment) assignment = { ...assignment, dispatch_notes: null };

      // Cliente: só nome e telefone — é o que a OS exibe.
      const { data: cliente } = await db
        .from('users').select('full_name, phone').eq('id', booking.user_id).maybeSingle();

      // Operador responsável (cabeçalho da OS).
      let operador = null;
      if (booking.operator_id) {
        const { data: op } = await db
          .from('users')
          .select('full_name, document_number, phone, profile_photo_url, user_type')
          .eq('id', booking.operator_id).maybeSingle();
        if (op) {
          operador = {
            // Reserva atendida pela conta Admin sai em nome da Turiva, não da pessoa.
            name:              op.user_type === 'admin' ? 'Turiva Passeios & Transfers' : op.full_name,
            cnpj:              String(op.document_number || '').replace(/\D/g, '').length === 14 ? op.document_number : null,
            phone:             op.phone,
            profile_photo_url: op.user_type === 'admin' ? null : op.profile_photo_url,
          };
        }
      }

      // Nome, roteiro e duração do serviço — a OS precisa dizer O QUE foi
      // contratado, não só "Passeio — Privativo".
      const [comServico] = await attach(db, [booking]);

      // Veículos escolhidos na reserva (quando privativo).
      const { data: veiculos } = await db
        .from('booking_vehicles')
        .select('quantity, vehicle_name_snapshot')
        .eq('booking_id', booking.id);

      const fechamento = (await fechamentosWhatsapp(db, [booking.id], true)).get(booking.id);
      const externo = resumoOsWhatsapp(fechamento, { cpfCompleto: pdf && cpfCompletoNaOs(booking.service_date, agora()) });
      let dadosOrdem = externo;
      if (!dadosOrdem) {
        const { data, error: ordemErr } = await db.rpc('turiva_os_sinal_externo_resumo', { p_reserva: booking.id });
        if (ordemErr && !['PGRST202', '42883'].includes(ordemErr.code)) throw ordemErr;
        dadosOrdem = data;
      }
      // Só o sinal entrou? A OS precisa dizer quanto falta receber no embarque.
      const saldo = dadosOrdem ? null : (await saldosDasReservas(db, [booking.id])).get(booking.id);
      // Ida e volta: a OS diz qual trecho é este e cita o outro.
      const trecho = booking.service_type === 'transfer' ? (await trechosDasReservas(db, [booking.id])).get(booking.id) : null;
      // Atendida por um vendedor da agência: a OS diz quem é e o contato.
      const quem = await vendedorDoAtendimento(db, { bookingId: booking.id }).catch(() => null);
      const vendedor = quem && !(quem.cargo && quem.nome === assignment?.driver_name) && { nome: quem.nome, phone: quem.phone, ...(quem.cargo ? { cargo: quem.cargo } : {}) }; // na cooperativa, quem executa já está na OS
      const dados = {
        ...(dadosOrdem ? { dados_ordem: dadosOrdem } : {}),
        ...(fechamento && externo ? { pdf_no_servidor: true } : {}),
        booking: { ...comServico, users: cliente || null, ...(saldo ? { saldo } : {}), ...(trecho ? { trecho } : {}), ...(vendedor ? { vendedor } : {}) },
        assignment: assignment || null,
        operador,
        vehicles: veiculos || [],
      };
      if (!pdf) return res.json(dados);

      // A via com CPF integral sai exclusivamente como PDF, nunca como JSON.
      const documento = generateOrderPDF(
        { ...dados.booking, dados_ordem: dados.dados_ordem, booking_vehicles: dados.vehicles },
        {
          real_vehicle_text: assignment?.real_vehicle_text || '',
          driver_name: assignment?.driver_name || '',
          driver_phone: assignment?.driver_phone || '',
          dispatch_notes: assignment?.dispatch_notes || '',
          executor_role: assignment?.executor_role || 'driver',
          executor_titulo: assignment?.executor_titulo || null,
        },
        operador && { ...operador, logoBase64: await logoEmBase64(operador.profile_photo_url) },
      );
      const codigo = String(booking.booking_code || 'reserva').replace(/[^A-Za-z0-9_-]/g, '_');
      return res.attachment(`OS-${codigo}.pdf`).send(Buffer.from(documento.output('arraybuffer')));
    } catch (err) { next(err); }
  };
}

const router = Router();
router.get('/:token/pdf', createOsHandler({ pdf: true }));
router.get('/:token', createOsHandler());
export default router;
