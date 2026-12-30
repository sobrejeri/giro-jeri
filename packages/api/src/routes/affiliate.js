// ── affiliate.js ────────────────────────────────────────
// Programa de afiliados "DIVULGOU, GANHOU": qualquer usuário logado ativa seu
// código com 1 toque (/a/<CÓDIGO> no app do turista) e ganha comissão sobre
// reservas pagas de quem indicou (% em system_settings, padrão 5%; PIX nos
// dias 5 e 20, só de serviço concluído — fora do split automático).
//
// Segurança: o resolve público expõe só o primeiro nome + foto (selo
// "Indicado por X"). A atribuição real acontece no servidor, em
// /payments/request e /payments/cart-request, resolvendo o código de novo lá
// (nunca aceita affiliate_id cru) e ignorando autoindicação.
import { Router } from 'express';
import { supabase } from '../supabase.js';
import { authenticate } from '../middleware/auth.js';
import { isValidCPF } from '../lib/document.js';
import { resolveAffiliate } from '../services/affiliateCommission.js';
import { comSituacao } from '../services/pagamentoAfiliados.js';
import { DIAS_PAGAMENTO, diaLocal, pagamentoAPartirDe } from '../lib/pagamentoAfiliado.js';

export { resolveAffiliate };

export const affiliateRouter = Router();

// Gera um código legível: prefixo do primeiro nome + 4 alfanuméricos.
// Sem 0/O/1/I para não confundir quem digita o código de ouvido.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function generateCode(fullName = '') {
  const first = (fullName.trim().split(/\s+/)[0] || 'GIRO')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')  // remove acentos
    .replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 6) || 'GIRO';
  let rand = '';
  for (let i = 0; i < 4; i++) rand += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return `${first}${rand}`;
}

// ── GET /api/affiliate/resolve/:code (público) ──────────
// Valida o código do link/indicação. Só nome + foto — nada sensível.
affiliateRouter.get('/resolve/:code', async (req, res, next) => {
  try {
    const a = await resolveAffiliate(req.params.code);
    if (!a) return res.status(404).json({ error: 'Código de indicação não encontrado' });
    res.json({
      code:  a.affiliate_code,
      name:  (a.full_name || '').split(/\s+/)[0] || 'Afiliado',
      photo: a.profile_photo_url || null,
    });
  } catch (err) { next(err); }
});

// ── POST /api/affiliate/activate (autenticado) ──────────
// Idempotente: já tem código → devolve o mesmo. Colisão de código (índice
// único) → tenta de novo com outro sufixo.
affiliateRouter.post('/activate', authenticate, async (req, res, next) => {
  try {
    const { data: me } = await supabase
      .from('users').select('affiliate_code, full_name').eq('id', req.user.id).single();
    if (me?.affiliate_code) return res.json({ code: me.affiliate_code, existing: true });

    let lastErr = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = generateCode(me?.full_name || req.user.full_name);
      const { error } = await supabase
        .from('users').update({ affiliate_code: code }).eq('id', req.user.id);
      if (!error) return res.json({ code, existing: false });
      lastErr = error; // 23505 = colisão do índice único → tenta outro código
      // Coluna ausente = migration 055 não rodou — repetir não resolve.
      if (error.code === '42703') break;
    }
    if (lastErr?.code === '42703') {
      console.error('[affiliate] users.affiliate_code ausente — rodar migration 055.');
      return res.status(503).json({ error: 'Programa de afiliados em ativação na plataforma — tente novamente em breve.' });
    }
    console.error('[affiliate] falha ao gerar código user=%s err=%s', req.user.id, lastErr?.message);
    res.status(500).json({ error: 'Não foi possível gerar seu código agora — tente de novo.' });
  } catch (err) { next(err); }
});

// ── GET /api/affiliate/me (autenticado) ─────────────────
// Painel do afiliado: código + comissões (com código da reserva) + totais.
affiliateRouter.get('/me', authenticate, async (req, res, next) => {
  try {
    // Percentual vigente (admin ajusta em Configurações/Afiliados)
    const { data: st } = await supabase
      .from('system_settings').select('setting_value')
      .eq('setting_key', 'affiliate_commission_percent').maybeSingle();
    const taxa = Number(st?.setting_value ?? 5);
    const percent = Number.isFinite(taxa) ? taxa : 5; // 0 = programa em pausa

    // Chave PIX junto (fallback sem as colunas enquanto a 056 não roda)
    let { data: me, error: meErr } = await supabase
      .from('users').select('affiliate_code, affiliate_pix_key, affiliate_pix_key_type')
      .eq('id', req.user.id).single();
    if (meErr?.code === '42703') {
      const retry = await supabase.from('users').select('affiliate_code').eq('id', req.user.id).single();
      me = retry.data;
    }
    if (!me?.affiliate_code) return res.json({ code: null, percent, commissions: [], totals: { pending: 0, paid: 0 } });

    const { data: commissions } = await supabase
      .from('commissions')
      .select('id, commission_percent, commission_amount, payout_status, payout_due_date, payout_paid_at, created_at, bookings ( booking_code, service_type, service_date, status_operational, status_commercial, completed_at, total_amount )')
      .eq('affiliate_id', req.user.id)
      .order('created_at', { ascending: false })
      .limit(100);

    // Totais e gráfico contam TODAS as comissões; a lista mostra as 100 últimas.
    const todas = await comissoesDoAfiliado(req.user.id);
    const sum = (...st) => Math.round(todas
      .filter((c) => st.includes(c.payout_status))
      .reduce((s, c) => s + Number(c.commission_amount || 0), 0) * 100) / 100;
    const valem = todas.filter((c) => c.payout_status !== 'cancelled');
    // Só o que já foi concluído entra no próximo dia 5 ou 20.
    const hoje = diaLocal(), proximo = pagamentoAPartirDe(hoje);
    const noProximo = todas.filter((c) => ['pagar', 'liberada'].includes(c.situacao) && c.pagamento_em <= proximo);
    const desde = Date.now() - 100 * 86400000; // cobre 15 dias e os dois meses anteriores

    res.json({
      code: me.affiliate_code,
      percent,
      pix_key:      me.affiliate_pix_key || null,
      pix_key_type: me.affiliate_pix_key_type || null,
      commissions: (commissions || []).map((c) => { const { bookings: b, ...x } = comSituacao(c, hoje); return { ...x, pagamento_em: x.pagamento_em && x.pagamento_em < hoje ? proximo : x.pagamento_em, bookings: b && { booking_code: b.booking_code, service_type: b.service_type, service_date: b.service_date, total_amount: b.total_amount } }; }),
      pagamento: { dias: DIAS_PAGAMENTO, dia: proximo, total: noProximo.reduce((s, c) => s + Math.round(Number(c.commission_amount) * 100), 0) / 100, quantidade: noProximo.length },
      totals: { pending: sum('pending', 'ready'), paid: sum('paid'), count: valem.length },
      serie: valem.filter((c) => Date.parse(c.created_at) >= desde)
        .map((c) => ({ created_at: c.created_at, commission_amount: c.commission_amount })),
    });
  } catch (err) { next(err); }
});

// O banco devolve no máximo 1000 linhas por consulta.
async function comissoesDoAfiliado(id) {
  const todas = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await supabase.from('commissions')
      .select('commission_amount, payout_status, created_at, bookings ( service_date, status_operational, status_commercial, completed_at )')
      .eq('affiliate_id', id).order('created_at', { ascending: false }).order('id').range(de, de + 999);
    if (error) throw error;
    todas.push(...(data || []).map((c) => comSituacao(c)));
    if ((data || []).length < 1000) return todas;
  }
}

// ── PUT /api/affiliate/pix (autenticado) ────────────────
// Cadastra/atualiza a chave PIX de recebimento das comissões. Ela aparece
// para o admin na tela Afiliados — o repasse sai sem precisar de contato.
// Chave vazia = remover. Validação leve por tipo (o admin confere ao pagar).
const PIX_TYPES = ['cpf', 'phone', 'email', 'random'];
affiliateRouter.put('/pix', authenticate, async (req, res, next) => {
  try {
    const { pix_key, pix_key_type } = req.body || {};
    const key  = String(pix_key ?? '').trim();
    const type = String(pix_key_type ?? '').trim().toLowerCase();

    if (key) {
      if (!PIX_TYPES.includes(type)) {
        return res.status(400).json({ error: 'Tipo de chave inválido (cpf, phone, email ou random)' });
      }
      if (key.length > 140) return res.status(400).json({ error: 'Chave PIX muito longa' });
      const digits = key.replace(/\D/g, '');
      if (type === 'cpf'   && !isValidCPF(digits)) return res.status(400).json({ error: 'CPF inválido. Confira os números.' });
      if (type === 'phone' && (digits.length < 10 || digits.length > 13)) return res.status(400).json({ error: 'Celular inválido (use DDD + número)' });
      if (type === 'email' && !/^\S+@\S+\.\S+$/.test(key)) return res.status(400).json({ error: 'E-mail inválido' });
      if (type === 'random' && key.length < 30) return res.status(400).json({ error: 'Chave aleatória inválida (30+ caracteres)' });
    }

    const { error } = await supabase.from('users').update({
      affiliate_pix_key:      key || null,
      affiliate_pix_key_type: key ? type : null,
    }).eq('id', req.user.id);

    if (error?.code === '42703') {
      console.error('[affiliate] colunas de PIX ausentes — rodar migration 056.');
      return res.status(503).json({ error: 'Cadastro de chave PIX em ativação na plataforma — tente novamente em breve.' });
    }
    if (error) throw error;
    res.json({ ok: true, pix_key: key || null, pix_key_type: key ? type : null });
  } catch (err) { next(err); }
});
