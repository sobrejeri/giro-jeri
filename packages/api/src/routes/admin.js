import { ARQUIVO_TESTE_RESERVAS, ARQUIVO_TESTE_CODIGOS, filtroArquivoTeste, bloquearOperacaoTesteArquivado } from '../services/arquivoTeste20261226.js';
import { JIJOCA_FIRST_MATRIX_ROUTE, saveJijocaFirstVehicleMatrix } from '../services/jijocaFirstVehicleMatrix.js';
import { scopedAgendaRows } from '../services/sharedTourAgendaRouting.js';
import { Router } from 'express';
import { createOsHandler } from './os.js';
import { COLUNAS_PRESTADOR_OS, dadosPublicosPrestadorOs } from '../services/prestadorOs.js';
import { z }      from 'zod';
import { supabase } from '../supabase.js';
import {
  destinatariosElegiveis,
  dispararEmSegundoPlano,
  montarMensagem,
  isWhatsappEnabled,
  TETO_POR_DISPARO,
} from '../services/couponBroadcast.js';
import { adminServices } from './agencyServices.js';
import { aluguelDoAdmin } from './aluguel.js';
import { catalogoPronto, filtrosDaTuriva } from '../services/catalogoAgencia.js';
import { adminStores } from './agencyStores.js';
import { adminMensalidades } from './mensalidade.js';
import { cadastroAdmin } from './cadastroAgencia.js';
import { authenticate, requireAdmin, requireOperator } from '../middleware/auth.js';
import { notifyUser } from '../services/notify.js';
import { jaCreditado } from '../services/settlement.js';
import { iniciosDoPeriodo, intervalo, diaDoLancamento } from '../services/periodos.js';
import { afiliadosDoPeriodo, lerRazao, mensalidadesDoPeriodo, repassesDasReservas, sinaisCancelados, situacaoDasMensalidades } from '../services/financeiroMes.js';
import { vendasDaLoja } from '../services/lojaPedidos.js';
import { comissoesAguardando, comSituacao, dadosDosAfiliados, pagarComissoes, proximoPagamento } from '../services/pagamentoAfiliados.js';
import { comVendedor, executorDaAgencia } from '../services/vendedores.js';
import { protegerOperacao } from '../services/contatoCotacao.js';
import { hojeJeri } from '../services/bookingExpiry.js';
import { NOTA_DIRETO, razaoSinal, reservasDeSinal, comPagamentoDoSinal, guardarTaxasDasVendas, paginas, GW_LABELS } from '../services/razaoSinal.js';
import { recebidosDiretos } from '../services/recebimentoDireto.js';
import { isMarketplaceConfigured } from '../services/mercadoPago.js';
import { adminTaxas } from './taxas.js';
import { fechamentosWhatsapp, resumoOsWhatsapp, foneDespachoWhatsapp } from '../services/fechamentoWhatsappOs.js';
import { linkSenhaPainel, notifyDispatchOS } from '../services/whatsapp.js';
import { avisar } from '../services/cadastroAgencia.js';
import { esquecerExclusivos, modaisDesligados } from '../services/modalidades.js';
import { agenciaNova, conferirDocumento, entraPeloDocumento, liberarPainel } from '../services/acessoOperador.js';
import { mesmoNumero, normalizeToE164 } from '../lib/phone.js';
import { donoDoNumero, donoDoNumeroNovo } from '../services/numeroEmUso.js';
import { DIAS_PRIMEIRO_ACESSO, signResetToken } from '../lib/resetToken.js';
import { saldosDasReservas } from '../services/saldoReserva.js';
import { trechosDasReservas } from '../services/idaVolta.js';
import { criarReservaManual, responderErroManual } from '../services/reservaManual.js';
import dayjs from 'dayjs';
import crypto from 'node:crypto';
import { empresaDoOperador, semVinculoNoBanco, MSG_MIGRACAO_EMPRESA } from '../lib/vinculoEmpresa.js';
import { verificarSegredosDeCadastro, verificarColunas, verificarTabela } from '../lib/goLiveDiagnostics.js';
import { papelValido } from '../lib/papelExecutor.js';
import { colunaFaltante } from '../lib/colunaFaltante.js';
import { ehAluguel } from '../lib/tipoServico.js';
import { montarLinhaFila, conciliarReserva, ORDEM_CONCILIACAO } from '../services/payoutQueue.js';
import { onlyCommercialParking } from '../services/parking/pilotIsolation.js';

import { createTransferFleetDispatch, createTransferFleetDispatchOption } from '../services/transferFleetDispatch.js';
import { canRunTransferFixture, isPrivateOperatorFixture, onlyPrivateTransferFixture, RESERVA_TESTE_000025 } from '../services/homologationBookings.js';
import { anexarPeriodoDoAluguel, nomesDasCotacoesDePasseio, nomesDosAlugueis } from '../services/serviceDetails.js';
import { cooperativaDe, cooperativas, ligarCooperativa, pessoaDaFila } from '../services/cooperativa.js';

const router = Router();
router.use(authenticate);
// Serviços próprios das agências: fila de aprovação (só admin).
router.use('/agency-services', requireAdmin, adminServices);
router.use('/agency-stores', requireAdmin, adminStores);
router.use('/mensalidades', requireAdmin, adminMensalidades);
router.use('/taxas', requireAdmin, adminTaxas);
router.use('/cadastros', requireAdmin, cadastroAdmin);
router.use('/aluguel', requireAdmin, aluguelDoAdmin); // /admin/aluguel — modelos, valores e termo

// ── GET /api/admin/stats ───────────────────────────────
router.get('/stats', requireAdmin, async (req, res, next) => {
  try {
    // Dia e mês de Jeri: com o relógio do servidor (UTC) o painel virava às 21h.
    const inicios = iniciosDoPeriodo();
    const today   = hojeJeri();
    const monthStart = inicios.month.slice(0, 10);

    const [
      { count: reservasHoje },
      { count: pendentes },
      { count: aguardandoAceite },
      { count: cancelamentos },
      financeiroHoje,
      financeiroMes,
    ] = await Promise.all([
      supabase.from('bookings').select('*', { count: 'exact', head: true })
        .eq('service_date', today).neq('status_commercial', 'cancelled').neq('id', RESERVA_TESTE_000025).not('id', 'in', filtroArquivoTeste(ARQUIVO_TESTE_RESERVAS)),

      supabase.from('bookings').select('*', { count: 'exact', head: true })
        .eq('status_commercial', 'awaiting_payment'),

      // AGUARDANDO ACEITE do operador (`awaiting_acceptance`, migration 035).
      // É a primeira parada do pedido no fluxo atual — cliente solicita, a coop
      // aceita, e SÓ ENTÃO o cliente paga. Estava fora do painel inteiro: a
      // fila mais importante da operação era a única invisível, e o admin não
      // tinha como ver pedido parado esperando alguém aceitar.
      supabase.from('bookings').select('*', { count: 'exact', head: true })
        .eq('status_commercial', 'awaiting_acceptance'),

      supabase.from('bookings').select('*', { count: 'exact', head: true })
        .eq('status_commercial', 'cancelled')
        .or(`cancelled_at.gte.${inicios.day},and(cancelled_at.is.null,booking_date.eq.${today})`),

      // effective_date = dia do recebimento (preenchida pela migration 039);
      // fallback para created_at cobre lançamentos criados antes do reparo.
      supabase.from('financial_ledger').select('amount')
        .eq('entry_type', 'booking_gross')
        .or(`effective_date.gte.${today},and(effective_date.is.null,created_at.gte.${today})`),

      supabase.from('financial_ledger').select('amount')
        .eq('entry_type', 'booking_gross')
        .or(`effective_date.gte.${monthStart},and(effective_date.is.null,created_at.gte.${monthStart})`),
    ]);

    let valorBrutoHoje = (financeiroHoje.data || [])
      .reduce((s, r) => s + Number(r.amount), 0);
    let valorBrutoMes  = (financeiroMes.data || [])
      .reduce((s, r) => s + Number(r.amount), 0);

    // LÍQUIDO REAL, do próprio razão. Era `bruto * 0,93` — 7% chutados no
    // código, enquanto a comissão de verdade é configurável por operador
    // (`platform_split_pct`) ou global (`payment_split_admin_pct`), e a taxa do
    // gateway varia por meio de pagamento. O número certo já estava gravado em
    // `financial_ledger` como `booking_net`; o painel só não o lia.
    // Null quando não há lançamento líquido: melhor não mostrar do que mostrar
    // um valor inventado.
    let valorLiquidoHoje = null;
    let valorLiquidoMes  = null;
    try {
      const somaLiquido = async (desde) => {
        const { data } = await supabase.from('financial_ledger').select('amount')
          .eq('entry_type', 'booking_net')
          .or(`effective_date.gte.${desde},and(effective_date.is.null,created_at.gte.${desde})`);
        return data?.length ? data.reduce((s, r) => s + Number(r.amount), 0) : null;
      };
      [valorLiquidoHoje, valorLiquidoMes] = await Promise.all([
        somaLiquido(today), somaLiquido(monthStart),
      ]);
    } catch (e) {
      console.error('[stats] líquido do razão falhou:', e.message);
    }

    // Reservas pagas por sinal: não passam pelo razão antigo.
    const sinais = await reservasDeSinal({ desde: inicios.month });
    const somaSinais = (lista) => lista.reduce((s, r) => ({
      bruto: s.bruto + r.total / 100, liquido: s.liquido + (r.total - r.taxa) / 100,
    }), { bruto: 0, liquido: 0 });
    const sinaisMes  = somaSinais(sinais);
    const sinaisHoje = somaSinais(sinais.filter((r) => new Date(r.em) >= new Date(inicios.day)));
    valorBrutoHoje += sinaisHoje.bruto;
    valorBrutoMes  += sinaisMes.bruto;
    if (sinaisHoje.bruto > 0) valorLiquidoHoje = (valorLiquidoHoje || 0) + sinaisHoje.liquido;
    if (sinaisMes.bruto  > 0) valorLiquidoMes  = (valorLiquidoMes  || 0) + sinaisMes.liquido;

    // Estacionamento: soma a receita de vaga ao bruto e a comissão da plataforma
    // ao líquido do dia/mês. Best-effort — se falhar, o painel segue sem ele.
    try {
      const { parkingFinanceiro } = await import('../services/parking/financial.js');
      const [pkHoje, pkMes] = await Promise.all([
        parkingFinanceiro({ from: inicios.day }),
        parkingFinanceiro({ from: inicios.month }),
      ]);
      valorBrutoHoje += pkHoje.brutoC / 100;
      valorBrutoMes  += pkMes.brutoC  / 100;
      if (pkHoje.brutoC > 0) valorLiquidoHoje = (valorLiquidoHoje || 0) + pkHoje.comissaoC / 100;
      if (pkMes.brutoC  > 0) valorLiquidoMes  = (valorLiquidoMes  || 0) + pkMes.comissaoC  / 100;
    } catch (e) {
      console.error('[stats] estacionamento no financeiro falhou (ignorado):', e?.message);
    }

    // Estacionamento nos contadores do topo. Mapa de status: aguardando operador
    // → awaiting_partner; aguardando pagamento → accepted_awaiting_payment;
    // reservas de hoje = vagas que começam hoje e não estão mortas; cancelamentos
    // de hoje = canceladas/recusadas criadas hoje (aproximação — não há coluna de
    // "cancelada em"). Best-effort — se falhar, os contadores seguem só de passeios.
    let pkResHoje = 0, pkAgPag = 0, pkAgOp = 0, pkCancel = 0;
    try {
      const amanha = dayjs(inicios.day).add(1, 'day').toISOString();
      const mortos = ['cancelled', 'rejected', 'expired_no_answer', 'expired_no_payment'];
      const [rHoje, rPag, rOp, rCancel] = await Promise.all([
        onlyCommercialParking(supabase.from('parking_reservations').select('*', { count: 'exact', head: true }))
          .gte('start_at', inicios.day).lt('start_at', amanha).not('status', 'in', `(${mortos.join(',')})`),
        onlyCommercialParking(supabase.from('parking_reservations').select('*', { count: 'exact', head: true }))
          .eq('status', 'accepted_awaiting_payment'),
        onlyCommercialParking(supabase.from('parking_reservations').select('*', { count: 'exact', head: true }))
          .eq('status', 'awaiting_partner'),
        onlyCommercialParking(supabase.from('parking_reservations').select('*', { count: 'exact', head: true }))
          .in('status', ['cancelled', 'rejected']).gte('created_at', inicios.day),
      ]);
      pkResHoje = rHoje.count || 0; pkAgPag = rPag.count || 0;
      pkAgOp = rOp.count || 0; pkCancel = rCancel.count || 0;
    } catch (e) {
      console.error('[stats] contadores de estacionamento falharam (ignorado):', e?.message);
    }

    res.json({
      reservas_hoje:      (reservasHoje || 0) + pkResHoje,
      pendencias:         (pendentes || 0) + pkAgPag,
      aguardando_aceite:  (aguardandoAceite || 0) + pkAgOp,
      cancelamentos:      (cancelamentos || 0) + pkCancel,
      valor_bruto_hoje:   valorBrutoHoje,
      valor_liquido_hoje: valorLiquidoHoje,
      valor_bruto_mes:    valorBrutoMes,
      valor_liquido_mes:  valorLiquidoMes,
    });
  } catch (err) { next(err); }
});

// ── GET /api/admin/auth-orphans ────────────────────────
// Diagnóstico de integridade auth ↔ perfil.
// Retorna { orphans: [...], unlinked: [...] }
//   orphans  = auth.users SEM perfil em public.users (criados pelo Dashboard)
//   unlinked = public.users cujo auth_id é NULL ou não existe mais no Auth
router.get('/auth-orphans', requireAdmin, async (req, res, next) => {
  try {
    const { data: { users: authUsers }, error: authErr } =
      await supabase.auth.admin.listUsers({ perPage: 1000 });
    if (authErr) throw authErr;

    const { data: profiles, error: profErr } = await supabase
      .from('users').select('id, auth_id, full_name, email, user_type, created_at');
    // Falha na leitura dos perfis NÃO pode virar "todo mundo é órfão" (a tela
    // mostraria N usuários "sem perfil" + botão Importar que duplicaria).
    if (profErr) throw profErr;

    const authIdSet  = new Set(authUsers.map((u) => u.id));
    const linkedSet  = new Set((profiles || []).map((r) => r.auth_id).filter(Boolean));

    const orphans = authUsers
      .filter((u) => !linkedSet.has(u.id))
      .map((u) => ({
        auth_id:    u.id,
        email:      u.email,
        phone:      u.phone,
        created_at: u.created_at,
      }));

    const unlinked = (profiles || [])
      .filter((p) => !p.auth_id || !authIdSet.has(p.auth_id))
      .map((p) => ({
        id:         p.id,
        auth_id:    p.auth_id,
        full_name:  p.full_name,
        email:      p.email,
        user_type:  p.user_type,
        reason:     !p.auth_id ? 'auth_id nulo' : 'auth_id não existe no Auth',
        created_at: p.created_at,
      }));

    res.json({ orphans, unlinked });
  } catch (err) { next(err); }
});

// ── POST /api/admin/import-auth-user ──────────────────
// Cria perfil na tabela users para um usuário que só existe no Auth.
const importAuthSchema = z.object({
  auth_id:   z.string().uuid(),
  full_name: z.string().min(2).max(200),
  user_type: z.enum(['tourist', 'operator', 'agency', 'admin', 'finance', 'affiliate', 'company']),
  cnpj:      z.string().optional(),
});

router.post('/import-auth-user', requireAdmin, async (req, res, next) => {
  try {
    const body = importAuthSchema.parse(req.body);

    const { data: { user: authUser }, error: authErr } =
      await supabase.auth.admin.getUserById(body.auth_id);
    if (authErr || !authUser) return res.status(404).json({ error: 'Usuário Auth não encontrado' });

    // Guarda anti-duplicata: se a checagem FALHAR (instabilidade), aborta —
    // nunca insere às cegas. Checa por auth_id E por e-mail.
    const existing = await supabase
      .from('users').select('id').eq('auth_id', body.auth_id).maybeSingle();
    if (existing.error) {
      return res.status(503).json({ error: 'Instabilidade momentânea — tente novamente.' });
    }
    if (existing.data) return res.status(409).json({ error: 'Este usuário já tem perfil' });
    if (authUser.email) {
      const byEmail = await supabase
        .from('users').select('id').eq('email', authUser.email).maybeSingle();
      if (byEmail.error) {
        return res.status(503).json({ error: 'Instabilidade momentânea — tente novamente.' });
      }
      if (byEmail.data) {
        return res.status(409).json({ error: 'Já existe perfil com este e-mail — use vincular, não importar.' });
      }
    }

    let docNumber = null;
    let docType   = null;
    let email     = authUser.email;      // e-mail de login (auth)
    let profileEmail = authUser.email;   // e-mail do perfil (users.email)

    if (body.user_type === 'agency') body.user_type = 'operator'; // função antiga: não abria o painel
    if (body.user_type === 'operator') {
      ({ document_number: docNumber, document_type: docType } = await conferirDocumento(body.cnpj));
      // Login do operador é pelo documento → e-mail sintético no auth.
      const syntheticEmail = `${docNumber}@op.girojeri.app`;
      if (email !== syntheticEmail) {
        await supabase.auth.admin.updateUserById(body.auth_id, { email: syntheticEmail });
        email = syntheticEmail;
      }
      // Perfil em branco, a menos que o auth importado já tenha um e-mail real.
      profileEmail = (authUser.email && !authUser.email.endsWith('@op.girojeri.app')) ? authUser.email : null;
    }

    const { data: profile, error: profileErr } = await supabase
      .from('users')
      .insert({
        auth_id:         body.auth_id,
        full_name:       body.full_name,
        email:           profileEmail,
        phone:           authUser.phone || null,
        user_type:       body.user_type,
        document_number: docNumber,
        document_type:   docType,
      })
      .select('id, full_name, email, phone, user_type, is_active, created_at, document_number')
      .single();

    if (profileErr) return res.status(400).json({ error: profileErr.message });

    await supabase.from('audit_logs').insert({
      user_id:         req.user.id,
      entity_type:     'users',
      entity_id:       profile.id,
      action_type:     'import_auth_user',
      new_values_json: { auth_id: body.auth_id, user_type: body.user_type },
    });
    if (body.user_type === 'operator') await agenciaNova(profile.id);

    res.status(201).json(profile);
  } catch (err) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: 'Dados inválidos', details: err.errors });
    next(err);
  }
});

const COM_ANTIGAS = ['operator', 'agency'];
// ── GET /api/admin/users ───────────────────────────────
router.get('/users', requireAdmin, async (req, res, next) => {
  try {
    const { user_type, is_active, search, page = 1, limit = 30, antigas } = req.query;
    const offset = (page - 1) * limit;

    // Vírgula e parênteses são a sintaxe do próprio `or()` do PostgREST: um
    // nome com vírgula quebraria o filtro inteiro e a busca voltaria vazia sem
    // erro visível. `%` e `_` são curingas do ILIKE — quem digita "100%" quer
    // o texto, não um curinga.
    const termo = String(search || '').trim().replace(/[,()%_\\]/g, ' ').trim();

    // Operador aparece na lista pelo DOCUMENTO, não por e-mail — buscar por
    // CNPJ é justamente como se acha um. Sem `document_number` aqui, procurar o
    // operador pelo número que a tela mostra não devolvia nada.
    const filtroBusca = termo
      ? `full_name.ilike.%${termo}%,email.ilike.%${termo}%,phone.ilike.%${termo}%,`
        + `document_number.ilike.%${termo}%`
      : null;

    const comFiltros = (q) => {
      if (is_active !== undefined) q = q.eq('is_active', is_active === 'true');
      if (filtroBusca) q = q.or(filtroBusca);
      return q;
    };

    let query = comFiltros(
      supabase.from('users').select('*', { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1)
    );
    // `antigas`: junto das agências, quem ficou na função antiga "Agência", que não
    // abre o painel e precisa ser acertado.
    const tipos = user_type === 'operator' && antigas === '1' ? COM_ANTIGAS : [user_type];
    if (user_type) query = query.in('user_type', tipos);

    // Contagem por tipo, para as abas. Respeita busca e status — senão a aba
    // diria "12 turistas" e a lista mostraria 2, e o número viraria ruído.
    // NÃO respeita `user_type`: é o que cada aba está escolhendo.
    const TIPOS = ['tourist', 'operator', 'admin'];
    const contar = (tipo) => comFiltros(
      supabase.from('users').select('id', { count: 'exact', head: true })
    ).in('user_type', tipo === 'operator' && antigas === '1' ? COM_ANTIGAS : [tipo]);

    const [{ data, error, count }, ...contagens] = await Promise.all([
      query,
      ...TIPOS.map((t) => contar(t)),
      comFiltros(supabase.from('users').select('id', { count: 'exact', head: true })),
    ]);
    if (error) throw error;

    const counts = { todos: contagens[TIPOS.length]?.count || 0 };
    TIPOS.forEach((t, i) => { counts[t] = contagens[i]?.count || 0; });

    const coops = await cooperativas();
    res.json({ data: coops.size ? data.map((u) => (coops.has(u.id) ? { ...u, cooperativa: coops.get(u.id).papel } : u)) : data, total: count, counts, page: Number(page), limit: Number(limit) });
  } catch (err) { next(err); }
});

// ── POST /api/admin/users ──────────────────────────────
const createUserSchema = z.object({
  full_name: z.string().min(2).max(200),
  email:     z.string().email().optional(),
  phone:     z.string().min(10).max(30).optional(),
  // Aceita CPF (11 díg.) ou CNPJ (14) — cru ou formatado (até 18 com máscara).
  // O tipo real é validado no handler (validateBrDoc). min(14) barrava o CPF cru.
  cnpj:      z.string().min(11).max(18).optional(),
  password:  z.string().min(6),
  user_type: z.enum(['tourist', 'operator', 'agency', 'admin', 'finance', 'affiliate', 'company']),
  // Municípios que o operador atende (migration 106). Filtra as solicitações
  // que ele recebe — opt-in estrito: sem município, não recebe nada.
  region_ids: z.array(z.string().uuid()).optional(),
  company_id: z.string().uuid().nullable().optional(),
}).refine((d) => {
  if (d.user_type === 'operator') return !!d.cnpj;
  if (d.user_type === 'company') return !!d.email;
  return d.email || d.phone;
}, { message: 'Operador requer CNPJ; outros perfis requerem email ou telefone' });

router.post('/users', requireAdmin, async (req, res, next) => {
  try {
    if (req.body?.user_type === 'agency') req.body.user_type = 'operator'; // função antiga: não abria o painel
    const foneOperador = req.body?.user_type === 'operator' && req.body.phone ? normalizeToE164(req.body.phone) : null;
    if (req.body?.user_type === 'operator' && req.body.phone && !foneOperador) return res.status(400).json({ error: 'Confira o WhatsApp: informe o DDD e o número.' });
    const body = createUserSchema.parse(req.body);
    const numero = foneOperador || (['tourist', 'agency'].includes(body.user_type) && body.phone ? normalizeToE164(body.phone) : null);
    const dono = numero ? await donoDoNumero(numero) : null;
    if (dono) return res.status(409).json({ error: numeroDaConta(dono) });
    if (body.company_id) {
      if (body.user_type !== 'operator') return res.status(400).json({ error: 'Somente operadores podem ser vinculados.' });
      const { data: company, error } = await supabase.from('users').select('id').eq('id', body.company_id).eq('user_type', 'company').eq('is_active', true).maybeSingle();
      if (error) throw error;
      if (!company) return res.status(400).json({ error: 'Empresa inválida ou inativa.' });
    }

    // Operador precisa de e-mail real: o login é pelo documento, mas o perfil
    // não pode subir em branco — o admin informa o e-mail do operador.
    if (body.user_type === 'operator' && !(body.email && body.email.trim())) {
      return res.status(400).json({ error: 'Informe o e-mail do operador.' });
    }

    // Operadores autenticam via CNPJ → e-mail sintético interno. O e-mail do
    // PERFIL (profileEmail) é separado do e-mail de login (auth).
    let authEmail = body.email;
    let authPhone = body.phone;
    let profileEmail = body.email;
    let docNumber = null;
    let docType   = null;

    if (body.user_type === 'operator' && body.cnpj) {
      // Operador entra por documento: CNPJ (operador, 14 dígitos) ou CPF
      // (operador pessoa física, 11). Os dois usam o mesmo painel — muda só o
      // documento. O campo segue chamando `cnpj` no corpo por compatibilidade.
      const digits = String(body.cnpj).replace(/\D/g, '');
      const tipo   = digits.length === 11 ? 'cpf' : digits.length === 14 ? 'cnpj' : null;
      if (!tipo) {
        return res.status(400).json({ error: 'Informe um CNPJ (14 dígitos) ou CPF (11 dígitos).' });
      }
      const { validateBrDoc } = await import('../lib/document.js');
      const docErr = validateBrDoc(tipo, digits);
      if (docErr) return res.status(400).json({ error: docErr });

      // Documento já usado por outra conta derrubaria a criação com erro de
      // e-mail duplicado (o e-mail sintético vem do documento) — mensagem clara.
      const { data: jaExiste } = await supabase
        .from('users').select('id').eq('document_number', digits).maybeSingle();
      if (jaExiste) {
        return res.status(409).json({ error: 'Já existe uma conta com este CNPJ/CPF.' });
      }

      // Mantém o domínio sintético: é o que identifica login de operador em
      // todo o sistema — trocar quebraria o acesso de quem já está cadastrado.
      authEmail = `${digits}@op.girojeri.app`;
      authPhone = undefined;
      // Perfil em branco: o operador preenche o e-mail real nos dados pessoais.
      profileEmail = (body.email && body.email.trim()) || null;
      docNumber = digits;
      docType   = tipo;
    }

    const { data: authData, error: authError } = await supabase.auth.admin.createUser({
      email:         authEmail,
      phone:         authPhone,
      password:      body.password,
      email_confirm: true,
    });
    if (authError) return res.status(400).json({ error: authError.message });

    const baseRow = {
      auth_id:         authData.user.id,
      full_name:       body.full_name,
      email:           profileEmail,
      phone:           foneOperador || authPhone,
      user_type:       body.user_type,
      document_number: docNumber,
      document_type:   docType,
      ...(body.company_id ? { company_id: body.company_id } : {}),
    };
    // Municípios de atuação só valem para operador/agência (migration 106).
    const ehOperador = body.user_type === 'operator' || body.user_type === 'agency';
    const rowComMunic = ehOperador && Array.isArray(body.region_ids)
      ? { ...baseRow, region_ids: body.region_ids }
      : baseRow;
    const SEL = 'id, full_name, email, phone, user_type, is_active, created_at, document_number';

    let ins = await supabase.from('users').insert(rowComMunic).select(SEL).single();
    // Coluna region_ids ausente (migração 106 pendente) → refaz sem ela.
    if (ins.error && rowComMunic !== baseRow &&
        (ins.error.code === 'PGRST204' || ins.error.code === '42703' || /region_ids/.test(ins.error.message || ''))) {
      ins = await supabase.from('users').insert(baseRow).select(SEL).single();
    }
    const { data: profile, error: profileError } = ins;

    if (profileError) {
      await supabase.auth.admin.deleteUser(authData.user.id);
      if (semVinculoNoBanco(profileError)) return res.status(409).json({ error: MSG_MIGRACAO_EMPRESA });
      return res.status(400).json({ error: profileError.message });
    }

    await supabase.from('audit_logs').insert({
      user_id:         req.user.id,
      entity_type:     'users',
      entity_id:       profile.id,
      action_type:     'create',
      new_values_json: { user_type: body.user_type, email: body.email },
    });
    if (body.user_type === 'operator') await agenciaNova(profile.id);

    // Agência criada pelo admin: recebe a confirmação e o link da própria senha.
    let whatsapp;
    if (foneOperador) {
      const envio = await avisar('aprovado', { agencia: profile.full_name, phone_e164: foneOperador }, { token: signResetToken(profile.id, 0, DIAS_PRIMEIRO_ACESSO * 1440), dias: DIAS_PRIMEIRO_ACESSO });
      whatsapp = envio.sent ? 'enviado' : 'falhou';
    }
    res.status(201).json({ ...profile, ...(whatsapp ? { whatsapp } : {}) });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: 'Dados inválidos', details: err.errors });
    }
    next(err);
  }
});

// ── POST /api/admin/users/:id/reset-password ───────────
const resetPasswordSchema = z.object({
  new_password: z.string().min(6).max(72),
});

router.post('/users/:id/reset-password', requireAdmin, async (req, res, next) => {
  try {
    const { new_password } = resetPasswordSchema.parse(req.body);

    const { data: target } = await supabase
      .from('users').select('auth_id, email, full_name, user_type, document_number').eq('id', req.params.id).single();
    if (!target) return res.status(404).json({ error: 'Usuário não encontrado' });

    // NÃO confiamos cegamente no auth_id do perfil: ele pode estar ausente
    // (perfil sem login) ou cross-linkado. Resolvemos a conta de auth pelo
    // identificador REAL de login de cada tipo e reparamos o vínculo.
    let authId = target.auth_id;
    const docDigits = String(target.document_number || '').replace(/\D/g, '');

    if (target.user_type === 'operator' && docDigits) {
      // Operador loga por documento (e-mail sintético <doc>@op.girojeri.app).
      if (!authId) return res.status(404).json({ error: 'Usuário não encontrado' });
      const syntheticEmail = `${docDigits}@op.girojeri.app`;
      let syntheticUser = null;
      try {
        const { data: list } = await supabase.auth.admin.listUsers({ perPage: 1000 });
        syntheticUser = (list?.users || []).find((u) => u.email === syntheticEmail) || null;
      } catch { /* listagem indisponível — cai no fluxo padrão abaixo */ }

      if (syntheticUser) {
        // Já existe o usuário de login por CPF: reseta a senha NELE e reaponta.
        authId = syntheticUser.id;
        if (target.auth_id !== syntheticUser.id) {
          await supabase.from('users').update({ auth_id: syntheticUser.id }).eq('id', req.params.id);
        }
      } else {
        // Não existe: converte o auth atual para o e-mail sintético (passa a ser
        // a conta de login por CPF). updateUserById abaixo também troca a senha.
        const { error: convErr } = await supabase.auth.admin.updateUserById(target.auth_id, { email: syntheticEmail });
        if (convErr) return res.status(400).json({ error: convErr.message });
      }
    } else {
      // Turista/admin: o login é por E-MAIL. Resolve a conta de auth pelo e-mail
      // do PERFIL. Se NÃO houver conta com esse e-mail mas o perfil já tem uma
      // conta vinculada (ex.: era OPERADOR e o login ficou com o e-mail sintético
      // <doc>@op.girojeri.app ao trocar o tipo), converte o e-mail dessa conta de
      // volta para o real — em vez de CRIAR outra (createUser daria "e-mail já
      // registrado"). Se o e-mail já pertence a OUTRA conta, reusa essa conta.
      const profileEmail = String(target.email || '').trim().toLowerCase();
      if (!profileEmail && !authId) {
        return res.status(400).json({ error: 'Este usuário não tem e-mail no perfil nem login vinculado. Preencha o e-mail antes de definir a senha.' });
      }
      if (profileEmail) {
        const acharPorEmail = async () => {
          try {
            const { data: list } = await supabase.auth.admin.listUsers({ perPage: 1000 });
            return (list?.users || []).find((u) => String(u.email || '').toLowerCase() === profileEmail) || null;
          } catch { return null; }
        };
        let authUser = await acharPorEmail();

        if (authUser) {
          authId = authUser.id;
        } else if (target.auth_id) {
          // Converte o e-mail da conta vinculada para o e-mail real do perfil.
          const { error: convErr } = await supabase.auth.admin.updateUserById(
            target.auth_id, { email: profileEmail, email_confirm: true },
          );
          if (convErr) {
            // E-mail já usado por outra conta de auth → reusa essa conta.
            const dono = await acharPorEmail();
            if (!dono) return res.status(400).json({ error: convErr.message });
            authId = dono.id;
          } else {
            authId = target.auth_id;
          }
        } else {
          // Sem conta de auth nenhuma → cria o login por e-mail + senha.
          const { data: created, error: cErr } = await supabase.auth.admin.createUser({
            email: profileEmail, password: new_password, email_confirm: true,
          });
          if (cErr) return res.status(400).json({ error: cErr.message });
          authId = created.user.id;
        }
        if (authId && target.auth_id !== authId) {
          await supabase.from('users').update({ auth_id: authId }).eq('id', req.params.id);
        }
      }
    }

    if (!authId) return res.status(404).json({ error: 'Usuário não encontrado' });
    const { error } = await supabase.auth.admin.updateUserById(authId, {
      password: new_password,
    });
    if (error) return res.status(400).json({ error: error.message });

    await supabase.from('audit_logs').insert({
      user_id:     req.user.id,
      entity_type: 'users',
      entity_id:   req.params.id,
      action_type: 'update',
      new_values_json: { acao: 'senha_redefinida' },
    });

    res.json({ ok: true });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: 'Senha inválida (mínimo 6 caracteres)' });
    }
    next(err);
  }
});

// ── POST /api/admin/users/:id/reset-link ───────────────
// Gera um link de redefinição de senha de USO ÚNICO e envia para o WhatsApp do
// usuário — o próprio usuário cria a senha nova (com confirmação) na página de
// reset. É o caminho self-service; o reset manual (acima) continua disponível.
// Devolve também o link, para o admin copiar e enviar por outro canal se
// o WhatsApp não estiver configurado.
router.post('/users/:id/reset-link', requireAdmin, async (req, res, next) => {
  try {
    // Tolerante à migration 122 (password_reset_version) ainda não aplicada: sem
    // a coluna, a consulta falhava (42703) e caía em "Usuário não encontrado",
    // sem gerar link nenhum. Nesse caso usamos versão 0 (o link ainda vale 30
    // min; o uso único só entra em vigor quando a migration 122 for aplicada).
    let target = null;
    let version = 0;
    {
      const full = await supabase
        .from('users').select('id, phone, full_name, user_type, document_number, password_reset_version')
        .eq('id', req.params.id).maybeSingle();
      if (full.error?.code === '42703') {
        const base = await supabase.from('users').select('id, phone, full_name, user_type, document_number')
          .eq('id', req.params.id).maybeSingle();
        target = base.data;
      } else {
        target = full.data;
        version = full.data?.password_reset_version ?? 0;
      }
    }
    if (!target?.id) return res.status(404).json({ error: 'Usuário não encontrado' });

    const { notifyPasswordReset, linkPasswordReset, linkSenhaPainel } = await import('../services/whatsapp.js');
    const { entraPeloDocumento } = await import('../services/acessoOperador.js');
    const painel = entraPeloDocumento(target);
    const token = signResetToken(target.id, version);

    let whatsappSent = false;
    if (target.phone) {
      try {
        const r = await notifyPasswordReset(target.phone, token, { painel });
        whatsappSent = r?.sent === true;
      } catch (e) {
        console.error('[reset-link] whatsapp falhou (ignorado):', e?.message);
      }
    }

    await supabase.from('audit_logs').insert({
      user_id:     req.user.id,
      entity_type: 'users',
      entity_id:   req.params.id,
      action_type: 'update',
      new_values_json: { acao: 'link_de_senha' },
    });

    res.json({ ok: true, whatsapp_sent: whatsappSent, has_phone: !!target.phone, link: painel ? linkSenhaPainel(token) : linkPasswordReset(token) });
  } catch (err) { next(err); }
});

// ── GET /api/admin/reset-requests ──────────────────────
// Solicitações de redefinição de senha PENDENTES para o admin logado — fonte
// do card no Dashboard. Reaproveita as notificações internas (uma por admin)
// geradas pelo /auth/forgot-password; "pendente" = ainda não marcada como lida.
// Resolver uma solicitação é marcá-la como lida (POST /api/notifications/:id/read).
router.get('/reset-requests', requireAdmin, async (req, res, next) => {
  try {
    const { data } = await supabase
      .from('notifications')
      .select('id, title, message_body, created_at')
      .eq('user_id', req.user.id)
      .eq('template_key', 'admin_reset_request')
      .is('read_at', null)
      .order('created_at', { ascending: false })
      .limit(20);
    res.json({ items: data || [] });
  } catch (err) { next(err); }
});

// ── DELETE /api/admin/users/:id ────────────────────────
// Apagar de vez, e só quando é seguro.
//
// DESATIVAR é quase sempre o certo: `is_active = false` já barra o acesso no
// middleware de autenticação, e preserva o histórico. Esta rota existe para o
// outro caso — o cadastro de teste que nunca deveria ter existido.
//
// O banco protege o histórico sozinho (`ON DELETE RESTRICT` em bookings,
// reviews, cotações e resgates de cupom), mas um erro de FK cru vira "500" na
// tela. Aqui a checagem vem antes, com a contagem e o motivo.
//
// O que o banco NÃO protege são as 9 tabelas em CASCATA (endereços, favoritos,
// notificações, preferências de operação…). Some tudo junto, em silêncio — mais
// um motivo para só permitir em conta sem movimento.
const VINCULOS_QUE_BLOQUEIAM = [
  { tabela: 'bookings',            coluna: 'user_id',     rotulo: 'reserva(s) como cliente' },
  { tabela: 'bookings',            coluna: 'operator_id', rotulo: 'reserva(s) como operador' },
  { tabela: 'reviews',             coluna: 'user_id',     rotulo: 'avaliação(ões)' },
  { tabela: 'transfer_quotes',     coluna: 'user_id',     rotulo: 'cotação(ões)' },
  { tabela: 'coupon_redemptions',  coluna: 'user_id',     rotulo: 'cupom(ns) resgatado(s)' },
];

router.delete('/users/:id', requireAdmin, async (req, res, next) => {
  try {
    const alvoId = req.params.id;

    // Apagar a própria conta deixaria a plataforma sem quem administra — e o
    // admin logado perderia o acesso no meio da própria ação.
    if (alvoId === req.user.id) {
      return res.status(400).json({ error: 'Você não pode apagar a sua própria conta.' });
    }

    const { data: alvo } = await supabase
      .from('users').select('id, full_name, user_type, auth_id').eq('id', alvoId).maybeSingle();
    if (!alvo) return res.status(404).json({ error: 'Usuário não encontrado' });

    // Movimento em qualquer uma dessas tabelas = conta com história. Desativar,
    // não apagar.
    const impedimentos = [];
    for (const v of VINCULOS_QUE_BLOQUEIAM) {
      const { count, error } = await supabase
        .from(v.tabela).select('id', { count: 'exact', head: true }).eq(v.coluna, alvoId);
      if (error) continue;                       // tabela ausente não bloqueia
      if ((count || 0) > 0) impedimentos.push(`${count} ${v.rotulo}`);
    }
    if (impedimentos.length > 0) {
      return res.status(409).json({
        error: `Esta conta tem histórico e não pode ser apagada: ${impedimentos.join(', ')}. `
             + 'Desative-a — o acesso é bloqueado na hora e os registros continuam existindo.',
        impedimentos,
      });
    }

    // O que a agência criou sai do ar junto: sem dono, viraria catálogo da Turiva.
    if (await catalogoPronto()) {
      for (const tabela of ['tours', 'transfer_routes', 'vehicles']) {
        const { error } = await supabase.from(tabela).update({ is_active: false, approval_status: 'archived' }).eq('owner_operator_id', alvoId);
        if (error) throw error;
      }
    }
    const { error: delErr } = await supabase.from('users').delete().eq('id', alvoId);
    if (delErr) {
      // 23503 = alguma FK que a checagem acima não cobre. Melhor dizer isso do
      // que devolver 500 sem explicação.
      if (delErr.code === '23503') {
        return res.status(409).json({
          error: 'Esta conta está vinculada a outros registros do sistema. Desative-a em vez de apagar.',
        });
      }
      throw delErr;
    }

    // A conta de login vive no Auth do Supabase, separada do perfil. Sem apagar
    // aqui, sobra um login órfão: não entra (o middleware não acha o perfil),
    // mas continua ocupando o e-mail/documento e impede recadastrar.
    // Best-effort: o perfil já foi apagado e não dá para desfazer.
    if (alvo.auth_id) {
      const { error: authErr } = await supabase.auth.admin.deleteUser(alvo.auth_id);
      if (authErr) console.error('[admin] perfil apagado mas o login ficou: %s', authErr.message);
    }

    await supabase.from('audit_logs').insert({
      user_id:         req.user.id,
      entity_type:     'users',
      entity_id:       alvoId,
      action_type:     'delete',
      old_values_json: { full_name: alvo.full_name, user_type: alvo.user_type },
    });

    res.json({ ok: true, apagado: alvo.full_name });
  } catch (err) { next(err); }
});

// ── PATCH /api/admin/users/:id ─────────────────────────
const numeroDaConta = (dono) => `Este WhatsApp já é da conta ${dono.tipo === 'cliente' ? 'de cliente' : 'do painel'} “${dono.nome}”. Use outro número.`;
// A agência entra no painel pelo CNPJ/CPF. Ao promover alguém, ou ao informar outro
// documento, confere tudo antes de gravar. Devolve null quando o login não muda.
async function prepararAcesso(id, updates, documento) {
  if (updates.user_type !== 'operator' && documento === undefined) return null;
  const { data: u, error } = await supabase.from('users').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!u || (updates.user_type ?? u.user_type) !== 'operator') return null;
  const promovendo = u.user_type !== 'operator', tinha = entraPeloDocumento(u);
  if (updates.phone && !mesmoNumero(u.phone, updates.phone)) {
    updates.phone = normalizeToE164(updates.phone, 'BR');
    if (!updates.phone) throw Object.assign(new Error('Confira o WhatsApp: informe o DDD e o número.'), { status: 400, cliente: true });
    // Número novo ainda não foi confirmado por código: não vale para entrar.
    Object.assign(updates, { phone_e164: null, phone_verified: false });
  } else delete updates.phone;
  if (!promovendo && documento === undefined) return null;
  const novo = await conferirDocumento(documento ?? u.document_number, id);
  if (!promovendo && tinha && String(u.document_number).replace(/\D/g, '') === novo.document_number) return null;
  Object.assign(updates, novo);
  return { primeiro: promovendo || !tinha, antes: u };
}

router.patch('/users/:id', requireAdmin, async (req, res, next) => {
  try {
    const allowed = ['user_type', 'is_active', 'phone', 'email', 'platform_split_pct', 'mp_payout_exempt', 'region_ids', 'operator_segment', 'company_id'];
    const updates = Object.fromEntries(
      Object.entries(req.body).filter(([k]) => allowed.includes(k))
    );
    if (updates.user_type === 'agency') updates.user_type = 'operator'; // função antiga: não abria o painel
    const acesso = await prepararAcesso(req.params.id, updates, req.body.document_number);

    // Painel aberto antes da tela de taxas: a troca por aqui também não mexe no passado.
    if ('platform_split_pct' in updates) await guardarTaxasDasVendas({ operadorId: req.params.id });

    const outro = updates.phone ? await donoDoNumeroNovo(req.params.id, updates.phone) : null;
    if (outro) return res.status(409).json({ error: numeroDaConta(outro) });

    if ('company_id' in updates || 'user_type' in updates) {
      const { data: current, error: fetchErr } = await supabase.from('users').select('id, user_type').eq('id', req.params.id).maybeSingle();
      if (fetchErr) throw fetchErr;
      if (!current) return res.status(404).json({ error: 'Usuário não encontrado' });
      // Vínculo atual lido à parte: com a migração 129 pendente a coluna não
      // existe — ninguém está vinculado, e trocar o TIPO continua funcionando.
      const { data: vinc, error: vincErr } = await supabase.from('users').select('company_id').eq('id', req.params.id).maybeSingle();
      const semColuna = semVinculoNoBanco(vincErr);
      if (vincErr && !semColuna) throw vincErr;
      if (semColuna) {
        if (updates.company_id) return res.status(409).json({ error: MSG_MIGRACAO_EMPRESA });
        delete updates.company_id;
      }
      if (updates.company_id === '') updates.company_id = null;
      const targetRole = updates.user_type ?? current.user_type;
      const companyId = updates.company_id === undefined ? (vinc?.company_id ?? null) : updates.company_id;
      if (companyId && targetRole !== 'operator') return res.status(400).json({ error: 'Somente operadores podem ser vinculados a uma empresa.' });
      if ('company_id' in updates && companyId !== null) {
        if (!z.string().uuid().safeParse(companyId).success) return res.status(400).json({ error: 'Empresa inválida.' });
        const { data: company, error: companyErr } = await supabase.from('users').select('id').eq('id', companyId).eq('user_type', 'company').eq('is_active', true).maybeSingle();
        if (companyErr) throw companyErr;
        if (!company) return res.status(400).json({ error: 'Empresa inválida ou inativa.' });
      }
    }
    // Só avisa quando a conta estava desligada: salvar a ficha também manda is_active.
    const { data: antes } = updates.is_active === true ? await supabase.from('users').select('is_active').eq('id', req.params.id).maybeSingle() : { data: null };
    let upd = await supabase.from('users').update(updates).eq('id', req.params.id).select().single();
    // Admin (re)vinculou o operador a uma empresa: ele volta para a equipe. A
    // marca de "removido" (migração 130) sai à parte — a coluna pode não existir.
    if (!upd.error && updates.company_id) {
      await supabase.from('users').update({ company_removed_at: null }).eq('id', req.params.id).then(() => {}, () => {});
    }
    // Colunas de migrations recentes ausentes (region_ids/106, operator_segment/114)
    // → refaz sem a coluna reclamada para não travar as demais edições.
    if (upd.error && (upd.error.code === 'PGRST204' || upd.error.code === '42703')) {
      // Remove as colunas opcionais recentes e tenta de novo (não trava o resto).
      const rest = { ...updates };
      delete rest.region_ids;
      delete rest.operator_segment;
      if (Object.keys(rest).length < Object.keys(updates).length) {
        upd = Object.keys(rest).length
          ? await supabase.from('users').update(rest).eq('id', req.params.id).select().single()
          : await supabase.from('users').select().eq('id', req.params.id).single();
      }
    }
    let { data, error } = upd;

    // Regras do vínculo garantidas pelo BANCO (migração 129) — com mensagem que
    // o admin entende, em vez de "usuário não encontrado".
    if (error?.code === '23503' && /company/.test(error.message || '')) {
      return res.status(409).json({ error: 'Esta empresa tem operadores vinculados. Desvincule os operadores antes de mudar o tipo dela.' });
    }
    // Guard de histórico (135): não atribuir reservas antigas à empresa nova
    // e não fazê-las desaparecer da empresa anterior após re-vínculo.
    if (error?.code === '23514' && /reservas anteriores|users_company_booking_history_guard/.test(error.message || '')) {
      return res.status(409).json({
        error: 'Este operador possui reservas ou vendas externas anteriores. Para mudar a empresa, é necessário preservar o histórico de ambas. O vínculo não foi alterado.',
      });
    }
    if (error?.code === '23514' && /company/.test(error.message || '')) {
      return res.status(400).json({ error: 'Somente operadores podem ser vinculados a uma empresa.' });
    }
    if (error || !data) return res.status(404).json({ error: 'Usuário não encontrado' });

    // Se o TIPO mudou, o IDENTIFICADOR DE LOGIN muda junto: operador/agência loga
    // pelo documento (e-mail sintético <doc>@op.girojeri.app) e admin/turista pelo
    // e-mail real. Antes, trocar o tipo só mexia no perfil e deixava o e-mail da
    // conta de auth defasado — aí o login parava de funcionar (ex.: operador→admin
    // ficava com o e-mail sintético e não entrava pelo e-mail real). Reconcilia
    // aqui (best-effort). A conversão de senha segue pelo reset-password.
    if (acesso) {
      // Sem o login do documento a promoção não serve para nada: se ele falhar,
      // a conta volta a ser o que era e o admin tenta de novo.
      try { data = { ...data, auth_id: await liberarPainel(data) }; } catch (e) {
        console.error('[users PATCH] login por documento falhou:', e?.message);
        const { error: volta } = await supabase.from('users').update(Object.fromEntries([...Object.keys(updates), 'auth_id'].filter((k) => k in acesso.antes).map((k) => [k, acesso.antes[k]]))).eq('id', data.id);
        if (volta) console.error('[users PATCH] não voltou ao que era:', volta.message);
        return res.status(503).json({ error: 'Não foi possível liberar o acesso ao painel agora. Nada foi alterado; tente de novo.' });
      }
    } else if ('user_type' in updates && data.auth_id) {
      try {
        const ehOperador = data.user_type === 'operator' || data.user_type === 'agency';
        const docDigits  = String(data.document_number || '').replace(/\D/g, '');
        const alvoEmail  = ehOperador
          ? (docDigits ? `${docDigits}@op.girojeri.app` : null)
          : (String(data.email || '').trim().toLowerCase() || null);
        if (alvoEmail) {
          const { data: authInfo } = await supabase.auth.admin.getUserById(data.auth_id);
          const emailAtual = String(authInfo?.user?.email || '').toLowerCase();
          if (emailAtual && emailAtual !== alvoEmail) {
            const { error: convErr } = await supabase.auth.admin.updateUserById(data.auth_id, { email: alvoEmail, email_confirm: true });
            if (convErr) console.error('[users PATCH] e-mail de login defasado — ajuste pela Redefinir Senha:', convErr.message);
          }
        }
      } catch (e) {
        console.error('[users PATCH] reconciliação de e-mail de login falhou (ignorado):', e?.message);
      }
    }

    await supabase.from('audit_logs').insert({
      user_id:         req.user.id,
      entity_type:     'users',
      entity_id:       req.params.id,
      action_type:     'update',
      new_values_json: updates.document_number ? { ...updates, document_number: `***${updates.document_number.slice(-4)}` } : updates,
    });

    // Cliente que virou agência começa como qualquer agência nova.
    if (acesso && acesso.antes.user_type !== 'operator') await agenciaNova(data.id);

    let whatsapp, link;
    if (acesso && data.is_active) {
      const contato = { agencia: data.full_name, phone_e164: normalizeToE164(data.phone, 'BR'), final: data.document_number.slice(-4) };
      // Primeira vez com documento: a agência cria a senha pelo link. Só trocou o
      // número: a senha é a mesma, e ela precisa saber com qual entrar.
      const token = acesso.primeiro ? signResetToken(data.id, data.password_reset_version ?? 0, DIAS_PRIMEIRO_ACESSO * 1440) : null;
      if (token) link = linkSenhaPainel(token);
      const envio = contato.phone_e164 ? await avisar(token ? 'aprovado' : 'documento', contato, { token, dias: DIAS_PRIMEIRO_ACESSO }) : null;
      whatsapp = !envio ? 'sem_numero' : envio.sent ? 'enviado' : 'falhou';
      return res.json({ ...data, whatsapp, acesso: acesso.primeiro ? 'novo' : 'trocado', ...(link ? { link, link_dias: DIAS_PRIMEIRO_ACESSO } : {}) });
    }
    if (antes?.is_active === false && data.is_active && data.user_type === 'operator') {
      const envio = data.phone ? await avisar('reativado', { agencia: data.full_name, phone_e164: data.phone }) : null;
      whatsapp = !envio ? 'sem_numero' : envio.sent ? 'enviado' : 'falhou';
    }
    res.json({ ...data, ...(whatsapp ? { whatsapp } : {}) });
  } catch (err) { next(err); }
});

// ── POST /api/admin/users/:id/register-recipient ──────
router.post('/users/:id/register-recipient', requireAdmin, async (req, res, next) => {
  try {
    const { data: user, error: uErr } = await supabase
      .from('users')
      .select(`id, full_name, email, phone, user_type, document_type, document_number,
               pix_key_type, pix_key, bank_name, bank_agency,
               bank_account_number, bank_account_type, bank_document`)
      .eq('id', req.params.id)
      .single();

    if (uErr || !user) return res.status(404).json({ error: 'Usuário não encontrado' });
    if (await empresaDoOperador(user.id)) return res.status(409).json({ error: 'O recebimento é administrado pela empresa vinculada.' });
    if (user.user_type !== 'operator') {
      return res.status(400).json({ error: 'Apenas operadores podem ser registradas como recebedoras' });
    }

    // Lê gateway ativo das configurações
    const { data: settingsRows = [] } = await supabase
      .from('system_settings')
      .select('setting_key, setting_value')
      .like('setting_key', 'payment_%');
    const cfg     = Object.fromEntries(settingsRows.map((s) => [s.setting_key, s.setting_value]));
    const gateway = cfg.payment_gateway || 'manual';
    const env     = cfg.payment_gateway_env || 'sandbox';
    // A chave do Pagar.me tem UMA fonte de verdade: chaveDoPagarme(). Aqui se
    // lia só `payment_gateway_api_key`, enquanto a COBRANÇA prefere
    // `payment_pagarme_api_key`. São dois campos distintos no admin — se eles
    // divergirem (uma de teste, outra de produção, ou de lojas diferentes), o
    // recebedor nasce numa conta e a cobrança acontece em outra. O
    // `recipient_id` não existe lá, e o split é recusado no momento do
    // pagamento, não no cadastro — ou seja, o erro aparece longe da causa.
    const { chaveDoPagarme } = await import('./payments.js');
    const apiKey  = gateway === 'pagarme'
      ? chaveDoPagarme(cfg)
      : (cfg.payment_gateway_api_key || '');

    let recipientId;

    if (gateway === 'manual') {
      const { createRecipient } = await import('../payments/manual.js');
      recipientId = await createRecipient(user);
    } else if (gateway === 'asaas') {
      const { createRecipient } = await import('../payments/asaas.js');
      recipientId = await createRecipient(user, apiKey, env);
    } else if (gateway === 'pagarme') {
      const { createRecipient } = await import('../payments/pagarme.js');
      recipientId = await createRecipient(user, apiKey, env);
    } else {
      return res.status(400).json({ error: `Gateway '${gateway}' não suportado` });
    }

    await supabase.from('users')
      .update({ gateway_recipient_id: recipientId, updated_at: new Date().toISOString() })
      .eq('id', user.id);

    await supabase.from('audit_logs').insert({
      user_id:         req.user.id,
      entity_type:     'users',
      entity_id:       user.id,
      action_type:     'register_recipient',
      new_values_json: { gateway, recipient_id: recipientId },
    });

    res.json({ recipient_id: recipientId, gateway });
  } catch (err) {
    if (err.message) return res.status(400).json({ error: err.message });
    next(err);
  }
});

// ── POST /api/admin/payments/reconcile ─────────────────
// Confere no Mercado Pago os pagamentos que a plataforma ainda tem como
// pendentes, e aplica o desfecho real.
//
// A conciliação já existia, mas só rodava quando o CLIENTE abria a lista de
// reservas dele. Se ele pagou e não voltou ao app, ninguém tinha como destravar
// — e foi o que aconteceu: PIX aprovado no Mercado Pago, reserva parada em
// `awaiting_payment`, e nenhuma tela no admin para resolver.
//
// Só leitura no Mercado Pago: consulta status e, quando ele responde
// 'approved', roda o MESMO caminho de aprovação do webhook (financeiro,
// repasses, notificações). Nada aqui cria cobrança nem estorna.
// ── GET /api/admin/pagarme/recipients ─────────────────────────────────────
// Lista os recebedores da conta no Pagar.me. Só leitura, só admin.
//
// Existe porque o split precisa do `re_...` da PRÓPRIA plataforma, e esse id
// não aparece em lugar nenhum do nosso banco — só no painel do gateway. Ter de
// sair do admin, achar o painel certo (empresa vs loja) e copiar à mão foi
// justamente onde a configuração do split emperrou.
router.get('/pagarme/recipients', requireAdmin, async (req, res, next) => {
  try {
    const { data: rows = [] } = await supabase
      .from('system_settings').select('setting_key, setting_value').like('setting_key', 'payment_%');
    const cfg = Object.fromEntries(rows.map((s) => [s.setting_key, s.setting_value]));

    const { chaveDoPagarme } = await import('./payments.js');
    const apiKey = chaveDoPagarme(cfg);
    if (!apiKey) {
      return res.status(400).json({ error: 'Configure a API Key do Pagar.me antes de listar recebedores.' });
    }

    const { listarRecebedores } = await import('../payments/pagarme.js');
    const recebedores = await listarRecebedores(apiKey, req.query.page);

    res.json({
      recebedores,
      // Qual deles já está escolhido como o da plataforma, para a tela marcar.
      plataforma_atual: cfg.payment_pagarme_platform_recipient_id || null,
    });
  } catch (err) { next(err); }
});

router.post('/payments/reconcile', requireAdmin, async (req, res, next) => {
  try {
    const { reconciliarLote } = await import('../services/paymentReconcile.js');
    const { onPaymentApproved, getOperatorMp } = await import('./payments.js');

    const resultado = await reconciliarLote(
      { limite: req.body?.limite },
      {
        aoAprovar:     onPaymentApproved,
        resolverToken: async (operatorId) => (await getOperatorMp(operatorId))?.token || null,
      },
    );

    await supabase.from('audit_logs').insert({
      user_id:         req.user.id,
      entity_type:     'payments',
      entity_id:       null,
      action_type:     'reconcile_payments',
      new_values_json: resultado,
    }).select().maybeSingle();

    res.json(resultado);
  } catch (err) { next(err); }
});

// ── POST /api/admin/payouts/backfill ───────────────────
// Cria os repasses que FALTARAM nas reservas já pagas.
//
// Existe por causa de um defeito real: `onPaymentApproved` chamava
// `gerarRepasses` com `payment.amount`, e essa coluna não existe — a coluna é
// `amount_gross`. O valor virava zero, `repartirReserva` recusava total zero e
// a geração saía em silêncio. Nenhum repasse foi criado desde sempre. Corrigir
// o código não conserta o passado: as reservas já aprovadas não passam de novo
// por ali.
//
// Seguro de rodar quantas vezes quiser: `gerarRepasses` é idempotente
// (UNIQUE booking_id+kind com upsert que ignora conflito). Não cria cobrança,
// não mexe em pagamento, não paga ninguém — só registra o que a plataforma deve.
router.post('/payouts/backfill', requireAdmin, async (req, res, next) => {
  try {
    const dias = Math.min(Number(req.body?.dias) || 90, 365);
    const desde = dayjs().subtract(dias, 'day').toISOString();

    const { data: pagos, error } = await supabase
      .from('payments')
      .select('id, amount_gross, booking_id, created_at')
      .eq('status', 'approved')
      .gte('created_at', desde)
      .order('created_at', { ascending: false })
      .limit(500);
    if (error) throw error;

    const { gerarRepasses } = await import('../services/payouts.js');
    const resultado = { verificados: 0, criados: 0, ignorados: 0, detalhes: [] };

    for (const p of pagos || []) {
      resultado.verificados++;
      const { data: booking } = await supabase
        .from('bookings')
        .select('id, booking_code, operator_id, service_type, service_id, total_amount')
        .eq('id', p.booking_id)
        .maybeSingle();
      if (!booking) { resultado.ignorados++; continue; }

      const valor = Number(p.amount_gross ?? booking.total_amount) || 0;
      const r = await gerarRepasses(booking, valor);
      if (r?.criados) resultado.criados += r.criados;
      else resultado.ignorados++;
      resultado.detalhes.push({ booking_code: booking.booking_code, valor, resultado: r });
    }

    res.json(resultado);
  } catch (err) { next(err); }
});

// ── GET /api/admin/diagnostico/repasses ────────────────
// Por que a tela de repasses está vazia?
//
// Existe porque a pergunta atravessou uma sessão inteira sem resposta: a tela
// mostrava zero e nem o dono nem eu conseguíamos dizer se era falta de
// migration, split ligado, valor errado ou nada pago. Cada hipótese exigia uma
// consulta SQL manual, e adivinhar custou várias rodadas.
//
// Só leitura. Devolve fatos, não opinião.
// ── GET /api/admin/diagnostico/go-live ─────────────────
// "Pronto para o ar?": confere, no servidor (Render), o que está configurado
// e o que falta para operar ao vivo — sem expor NENHUM valor (só liga/desliga).
// Cobre: segredos/credenciais (pagamento, e-mail, maps, push, WhatsApp),
// migrações críticas (prova o schema) e conteúdo mínimo (serviços/operadores).
router.get('/diagnostico/go-live', requireAdmin, async (_req, res, next) => {
  try {
    const env = process.env
    const has = (...keys) => keys.every((k) => !!String(env[k] || '').trim())
    const checagens = []
    // grupo: 'credencial' | 'migracao' | 'conteudo'; sev: 'critico' | 'importante' | 'opcional'
    const add = (grupo, item, ok, sev, detalhe) => checagens.push({ grupo, item, ok, sev, detalhe })

    // ── Credenciais / configuração (env no Render) ──
    const mpToken = env.MERCADO_PAGO_ACCESS_TOKEN || env.MP_ACCESS_TOKEN || ''
    const mpProd  = !!mpToken && !mpToken.startsWith('TEST-')
    add('credencial', 'Mercado Pago (cobrança)', mpProd, 'critico',
      mpProd ? 'produção' : (mpToken ? 'MODO TESTE — dinheiro fictício' : 'não configurado'))
    add('credencial', 'Webhook do Mercado Pago', has('MERCADO_PAGO_WEBHOOK_SECRET'), 'critico',
      has('MERCADO_PAGO_WEBHOOK_SECRET') ? 'assinatura configurada' : 'sem assinatura do webhook')
    add('credencial', 'Mercado Pago (agências conectarem a conta)', isMarketplaceConfigured(), 'importante',
      isMarketplaceConfigured() ? 'configurado' : 'faltam MP_CLIENT_ID e MP_CLIENT_SECRET')
    // O OTP e os tokens aceitam chaves próprias OU derivação segura da service role.
    // Exigir os dois segredos dedicados aqui gerava falso crítico em instalações válidas.
    const segredos = verificarSegredosDeCadastro(env)
    add('credencial', 'Segredos de segurança (OTP/cadastro)', segredos.ok, 'critico', segredos.detalhe)
    add('credencial', 'Banco de dados (Supabase)', has('SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'), 'critico',
      has('SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY') ? 'conectado' : 'não configurado')
    add('credencial', 'E-mail (Brevo ou Resend)', !!(env.BREVO_API_KEY || env.RESEND_API_KEY) && has('EMAIL_FROM'), 'importante',
      (env.BREVO_API_KEY || env.RESEND_API_KEY) ? (has('EMAIL_FROM') ? 'configurado' : 'falta EMAIL_FROM') : 'sem provedor de e-mail')
    add('credencial', 'Google Maps (endereços dos translados)', has('GOOGLE_MAPS_API_KEY'), 'importante',
      has('GOOGLE_MAPS_API_KEY') ? 'configurado' : 'autocomplete de endereço não funciona sem ela')
    add('credencial', 'Notificações push (VAPID)', has('VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT'), 'importante',
      has('VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT') ? 'configurado' : 'faltam chaves VAPID')
    add('credencial', 'WhatsApp (Z-API)', has('ZAPI_INSTANCE_ID', 'ZAPI_INSTANCE_TOKEN', 'ZAPI_CLIENT_TOKEN'), 'importante',
      has('ZAPI_INSTANCE_ID', 'ZAPI_INSTANCE_TOKEN', 'ZAPI_CLIENT_TOKEN') ? 'configurado' : 'faltam credenciais Z-API')
    add('credencial', 'Geoapify (Descubra a Vila)', has('GEOAPIFY_API_KEY'), 'opcional',
      has('GEOAPIFY_API_KEY') ? 'configurado' : 'opcional — só o diretório de lugares')

    // ── Migrações críticas (prova o schema real) ──
    // Nunca considere OK uma consulta que falhou por permissão, conexão ou
    // schema desatualizado. A verificação é somente leitura (HEAD).
    const colsExist = (table, cols) => verificarColunas(supabase, table, cols)
    const colExists = (table, col) => colsExist(table, [col])
    const tableExists = (table) => verificarTabela(supabase, table)
    add('migracao', 'Afiliados (055)',                    await colExists('users', 'affiliate_code'),     'importante', 'tabela/colunas do programa de afiliados')
    add('migracao', 'Chave PIX do afiliado (056)',        await colExists('users', 'affiliate_pix_key'),  'importante', 'cadastro de PIX para o repasse')
    add('migracao', 'Vagas por tipo no estacionamento (120)', await colExists('parking_tariffs', 'capacity'),        'importante', 'capacidade por tipo de veículo')
    add('migracao', 'Alta temporada do estacionamento (121)', await tableExists('parking_season_rules'),             'importante', 'regras de temporada/feriado')
    add('migracao', 'Embarque fixo do passeio (124)',     await colExists('tours', 'meeting_latitude'),   'importante', 'ponto de embarque do helicóptero')
    add('migracao', 'Vários locais de embarque',          await colExists('tours', 'meeting_points_extra'), 'importante', 'passeio que sai de mais de um lugar')
    add('migracao', 'Fila da cooperativa',                await colExists('cooperativa_vagas', 'id'), 'importante', 'fila única da equipe')
    add('migracao', 'Repasses da cooperativa',            await colExists('cooperativas', 'parte_pct') && await colExists('cooperativa_repasses', 'chave'), 'importante', 'quanto cada pessoa tem a receber')
    add('migracao', 'Sinal ajustável',                    await tableExists('agencia_sinais') && await colExists('bookings', 'sinal_bps'), 'importante', 'sinal com qualquer porcentagem')
    add('migracao', 'Sinal dividido na hora',             await colExists('turiva_pix_sinal', 'recebedor_mp'), 'importante', 'a agência recebe a parte dela direto no Mercado Pago')
    add('migracao', 'Passeio personalizado (125)',        await tableExists('tour_quotes'),               'opcional',   'só se for ligar a cotação de passeio')

    // Migrações 128–133: checam objetos essenciais, sem consultar dados privados.
    // A presença de tabelas/colunas não substitui validação de triggers e RLS.
    const mig128 = await colsExist('tours', ['quote_only', 'quote_stops'])
      && await colExists('transfer_routes', 'quote_only')
      && await colExists('tour_quotes', 'tour_id')
      && await colExists('transfer_quotes', 'route_id')
    const mig129 = await colsExist('users', ['company_id', 'company_role'])
      && await colExists('booking_payouts', 'origin_operator_id')
    const mig130 = await colExists('users', 'company_removed_at')
    const mig131 = await tableExists('external_bookings')
    const mig132 = await colExists('operational_assignments', 'executor_role')
    const mig133 = await colsExist('users', ['company_commission_pct', 'company_commission_since'])
      && await tableExists('company_seller_payouts')
    add('migracao', 'Cotação por passeio e rota (128)', mig128, 'importante',
      mig128 ? 'estrutura encontrada' : 'confira 128_cotacao_por_passeio_e_rota.sql')
    add('migracao', 'Vínculo de empresa e comissão (129)', mig129, 'importante',
      mig129 ? 'estrutura encontrada' : 'confira 129_empresa_vinculo_e_comissao.sql')
    add('migracao', 'Equipe da empresa (130)', mig130, 'importante',
      mig130 ? 'estrutura encontrada' : 'confira 130_empresa_equipe.sql')
    add('migracao', 'Reservas externas (131)', mig131, 'importante',
      mig131 ? 'estrutura encontrada' : 'confira 131_reservas_externas.sql')
    add('migracao', 'Papel do executor (132)', mig132, 'importante',
      mig132 ? 'estrutura encontrada' : 'confira 132_papel_do_executor.sql')
    add('migracao', 'Comissão de quem vendeu (133)', mig133, 'importante',
      mig133 ? 'estrutura encontrada' : 'confira 133_comissao_do_vendedor.sql')

    // ── Conteúdo / operação mínima ──
    const contar = async (table, filtros = {}) => {
      try {
        let q = supabase.from(table).select('id', { count: 'exact', head: true })
        for (const [k, v] of Object.entries(filtros)) q = q.eq(k, v)
        const { count, error } = await q
        return error ? null : (count ?? 0)
      } catch { return null }
    }
    const passeios = await contar('tours', { is_active: true })
    const rotas    = await contar('transfer_routes')
    const estac    = await contar('parking_lots', { is_active: true })
    const opers    = await contar('users', { user_type: 'operator', is_active: true })
    add('conteudo', 'Passeios ativos',        (passeios || 0) > 0, 'critico',    `${passeios ?? '—'} cadastrado(s)`)
    add('conteudo', 'Rotas de translado',     (rotas || 0) > 0,    'importante', `${rotas ?? '—'} cadastrada(s)`)
    add('conteudo', 'Estacionamentos ativos', (estac || 0) > 0,    'opcional',   `${estac ?? '—'} ativo(s)`)
    add('conteudo', 'Operadores ativos',      (opers || 0) > 0,    'critico',    `${opers ?? '—'} ativo(s)`)
    const operadoresVinculados = await (async () => {
      try {
        const { count, error } = await supabase.from('users')
          .select('id', { count: 'exact', head: true })
          .eq('user_type', 'operator').eq('is_active', true)
          .not('company_id', 'is', null)
        return error ? null : (count ?? 0)
      } catch { return null }
    })()
    add('conteudo', 'Operadores ativos vinculados a empresa',
      (operadoresVinculados || 0) > 0, 'importante',
      `${operadoresVinculados ?? '—'} vinculado(s) — necessário para testar o painel Empresa`)

    const criticosPendentes = checagens.filter((c) => c.sev === 'critico' && !c.ok).length
    const importantesPendentes = checagens.filter((c) => c.sev === 'importante' && !c.ok).length
    res.json({
      ambiente: env.NODE_ENV || 'development',
      pronto: criticosPendentes === 0,
      resumo: { criticos_pendentes: criticosPendentes, importantes_pendentes: importantesPendentes },
      checagens,
    })
  } catch (err) { next(err); }
})

router.get('/diagnostico/repasses', requireAdmin, async (_req, res, next) => {
  try {
    const out = { checagens: [], conclusao: null };
    const add = (item, valor, ok, dica = null) => out.checagens.push({ item, valor, ok, dica });

    // 1) A tabela dos repasses existe?
    let tabelaOk = true;
    let totalPayouts = 0;
    try {
      const { count, error } = await supabase
        .from('booking_payouts').select('id', { count: 'exact', head: true });
      if (error) throw error;
      totalPayouts = count || 0;
    } catch (e) {
      if (e?.code === '42P01') { tabelaOk = false; }
      else throw e;
    }
    add('Tabela booking_payouts', tabelaOk ? 'existe' : 'NÃO EXISTE', tabelaOk,
        tabelaOk ? null : 'Rode a migration 080_repasses_por_reserva.sql no Supabase.');
    if (tabelaOk) {
      add('Repasses registrados', String(totalPayouts), totalPayouts > 0,
          totalPayouts > 0 ? null : 'Nenhum repasse foi criado ainda.');
    }

    // 2) Há pagamento aprovado? Sem isso não há repasse a criar.
    const { data: aprovados } = await supabase
      .from('payments')
      .select('id, amount_gross, booking_id, split_operator_id, payment_method, created_at')
      .eq('status', 'approved')
      .order('created_at', { ascending: false })
      .limit(20);
    const nAprovados = (aprovados || []).length;
    add('Pagamentos aprovados', String(nAprovados), nAprovados > 0,
        nAprovados > 0 ? null : 'Nenhuma cobrança aprovada — não há o que repassar.');

    // 3) Alguma cobrança foi DIVIDIDA no ato?
    const comSplit = (aprovados || []).filter((p) => p.split_operator_id);
    add('Cobranças divididas pelo gateway (split)', String(comSplit.length), true,
        comSplit.length > 0
          ? 'O operador recebeu direto; estas aparecem como "pago pelo gateway".'
          : 'Nenhuma foi dividida — o valor caiu inteiro na plataforma e o repasse é manual.');

    // 4) As reservas desses pagamentos têm operador? Sem operador não há a quem
    //    repassar, e o repasse simplesmente não nasce.
    const bookingIds = [...new Set((aprovados || []).map((p) => p.booking_id).filter(Boolean))];
    let semOperador = 0, comOperador = 0;
    if (bookingIds.length) {
      const { data: bs } = await supabase
        .from('bookings').select('id, operator_id, total_amount').in('id', bookingIds);
      for (const b of bs || []) (b.operator_id ? comOperador++ : semOperador++);
    }
    add('Reservas pagas COM operador', String(comOperador), comOperador > 0,
        comOperador > 0 ? null : 'Sem operador atribuído não existe repasse a criar.');
    if (semOperador > 0) {
      add('Reservas pagas SEM operador', String(semOperador), false,
          'Estas nunca gerarão repasse — ninguém foi atribuído.');
    }

    // 5) O valor chega? Foi o defeito real: a coluna lida não existia.
    const semValor = (aprovados || []).filter((p) => !(Number(p.amount_gross) > 0)).length;
    add('Pagamentos com valor gravado', String(nAprovados - semValor), semValor === 0,
        semValor === 0 ? null : `${semValor} pagamento(s) sem amount_gross — não dá para repartir.`);

    // 6) Configuração do split
    const { data: cfgRows } = await supabase
      .from('system_settings').select('setting_key, setting_value')
      .in('setting_key', ['payment_split_single_operator', 'payment_gateway', 'payment_split_admin_pct']);
    const cfg = Object.fromEntries((cfgRows || []).map((r) => [r.setting_key, r.setting_value]));
    add('Split no ato (chave)', cfg.payment_split_single_operator || '(não existe)',
        cfg.payment_split_single_operator === 'true',
        cfg.payment_split_single_operator === 'true'
          ? 'Ligado: o operador recebe direto e não há repasse manual a fazer.'
          : 'Desligado: a plataforma recebe tudo e repassa depois.');
    add('Gateway ativo', cfg.payment_gateway || '(não existe)', cfg.payment_gateway === 'mercado_pago');

    // 7) Operadores prontos para receber por split
    const { data: ops } = await supabase
      .from('users').select('full_name, mp_access_token, mp_public_key')
      .eq('user_type', 'operator').eq('is_active', true);
    const prontos = (ops || []).filter((u) => u.mp_access_token && u.mp_public_key).length;
    add('Operadores prontos para split (token + chave pública)',
        `${prontos} de ${(ops || []).length}`, prontos > 0,
        prontos > 0 ? null : 'Sem conta conectada, o split não aplica — cai no repasse manual.');

    // ── Conclusão em uma frase ────────────────────────────────────────────
    if (!tabelaOk) {
      out.conclusao = 'A tabela dos repasses não existe. Rode a migration 080 e depois use "Gerar repasses faltantes".';
    } else if (nAprovados === 0) {
      out.conclusao = 'Ainda não há cobrança aprovada. Nada a repassar.';
    } else if (comOperador === 0) {
      out.conclusao = 'As reservas pagas não têm operador atribuído — não há a quem repassar.';
    } else if (totalPayouts === 0 && comSplit.length === 0) {
      out.conclusao = 'Há reserva paga com operador e nenhum repasse foi criado. Use o botão "Gerar repasses faltantes".';
    } else if (totalPayouts === 0 && comSplit.length > 0) {
      out.conclusao = 'O operador recebeu direto pelo gateway (split). Não há repasse manual a fazer — os valores aparecem nas abas "Pagos" e "Todos".';
    } else {
      out.conclusao = `${totalPayouts} repasse(s) registrados. Se a tela está vazia, confira a aba (A pagar / Pagos / Todos) e o período.`;
    }

    res.json(out);
  } catch (err) { next(err); }
});

// ── GET /api/admin/financial ───────────────────────────
router.get('/financial', requireAdmin, async (req, res, next) => {
  try {
    const { region_id } = req.query;
    // ?mes=2026-11 fecha um mês inteiro; sem ele, vale o período até agora.
    const { mes, de, ate } = intervalo(req.query);
    let leituraIncompleta = false;
    const aoFalhar = () => { leituraIncompleta = true; };

    const doRazao = await lerRazao({ de, ate, regiaoId: region_id || null,
      campos: 'booking_id, entry_type, amount, direction, financial_status, effective_date, payments(gateway_name, payment_method, paid_at)' });
    const sinais = await razaoSinal({ desde: de, ate, regiaoId: region_id || null, aoFalhar });
    const data = [...doRazao, ...sinais];

    const bruto       = sum(data, 'booking_gross',   'inflow');
    const taxas       = Math.round(sum(data, 'gateway_fee', 'outflow') * 100) / 100;
    const liquido     = sum(data, 'booking_net',      'inflow');
    // "Não creditado" = o que ainda NÃO caiu na conta, pela DATA DE LIQUIDAÇÃO
    // de cada pagamento (PIX e Mercado Pago no 1º dia útil, cartão no 2º). Usa o
    // LÍQUIDO (booking_net, já sem a taxa do gateway): é exatamente o que será
    // depositado. Antes somava o que estava 'pending' no razão — status que
    // nunca virava liquidado, então a conta travava no bruto inteiro.
    const naoCredit = Math.round((data || [])
      .filter((r) => r.entry_type === 'booking_net' && r.direction === 'inflow'
        && !r.presencial // o saldo é pago direto a quem atende, não cai na conta
        && !jaCreditado({ gatewayName:   r.payments?.gateway_name,
                          paymentMethod: r.payments?.payment_method,
                          paidAt:        r.payments?.paid_at }))
      .reduce((s, r) => s + (Number(r.amount) || 0), 0) * 100) / 100;
    const comissoes   = sum(data, 'commission_platform', 'outflow');
    const repassesOut = sum(data, 'payout_operator',  'outflow');

    // Comissões de afiliado: vivem na tabela `commissions` (não no ledger).
    // São uma taxa financeira real (repasse ao divulgador) e precisam aparecer
    // no Dashboard. CANCELADAS ficam de fora: reserva cancelada não gera
    // repasse, e somá-las descontava do resultado dinheiro que ninguém recebe.
    const afRows = await afiliadosDoPeriodo({ de, ate });
    const round2 = (v) => Math.round(v * 100) / 100;
    const comissoesAfiliados = round2((afRows || []).reduce((s, r) => s + Number(r.commission_amount || 0), 0));

    // Estacionamento entra na conta (modelo INVERSO ao do passeio): a receita de
    // vaga soma no BRUTO, o líquido do parceiro soma no REPASSE, e a comissão do
    // estacionamento é RESULTADO da plataforma. Taxas de gateway e afiliados não
    // se aplicam ao estacionamento. Best-effort — se falhar, segue só com passeios.
    let parkBruto = 0, parkComissao = 0, parkLiquido = 0;
    try {
      const { parkingFinanceiro } = await import('../services/parking/financial.js');
      const pk = await parkingFinanceiro({ from: de, to: ate });
      parkBruto = pk.brutoC / 100; parkComissao = pk.comissaoC / 100; parkLiquido = pk.liquidoC / 100;
    } catch (e) { aoFalhar(); console.error('[financial] estacionamento falhou (ignorado):', e?.message); }

    // Receita por GATEWAY (MP vs Pagar.me vs manual). Usa o gateway do pagamento
    // ligado a cada lançamento do razão. Só as linhas de dinheiro por pagamento
    // (bruto/taxa/líquido) entram — comissão/repasse não têm gateway. O
    // estacionamento tem apuração própria (parkingFinanceiro) e ainda não é
    // quebrado por gateway, então fica fora deste recorte.
    // Passeios e estacionamento gravam o MP com nomes diferentes
    // ('mercado_pago' vs 'mercadopago') — canoniza para somarem juntos.
    const canonGw = (g) => {
      const s = String(g || 'outros').toLowerCase();
      if (s === 'mercadopago' || s === 'mercado_pago' || s === 'mp') return 'mercado_pago';
      if (s === 'pagarme' || s === 'pagar_me') return 'pagarme';
      return s;
    };
    const byGwRaw = {};
    const bump = (g) => (byGwRaw[g] ||= { bruto: 0, taxas: 0, liquido: 0, operador: 0, comissao: 0 });

    // Passeios/transfers: do razão por pagamento. commission_platform e
    // payout_operator também carregam payment_id → gateway, então entram no
    // recorte (comissão da plataforma e repasse ao operador por gateway).
    for (const row of (data || [])) {
      if (!['booking_gross', 'gateway_fee', 'booking_net', 'commission_platform', 'payout_operator'].includes(row.entry_type)) continue;
      const g = canonGw(row.payments?.gateway_name);
      const slot = bump(g);
      const amt = Number(row.amount) || 0;
      if (row.entry_type === 'booking_gross') slot.bruto   += amt;
      else if (row.entry_type === 'gateway_fee') slot.taxas += amt;
      else if (row.entry_type === 'booking_net') slot.liquido += amt;
      else if (row.entry_type === 'commission_platform') slot.comissao += amt;
      else if (row.entry_type === 'payout_operator')     slot.operador += amt;
    }

    // Estacionamento: bruto/líquido por gateway (sem taxa de gateway no razão); a
    // comissão fica para a plataforma e o restante (bruto − comissão) é o repasse
    // ao dono do lote. Best-effort — se falhar, segue só com passeios.
    try {
      const { parkingFinanceiroPorGateway } = await import('../services/parking/financial.js');
      const pkGw = await parkingFinanceiroPorGateway({ from: de, to: ate });
      for (const [g, v] of Object.entries(pkGw)) {
        const slot = bump(canonGw(g));
        slot.bruto    += v.brutoC / 100;
        slot.liquido  += v.brutoC / 100; // sem taxa de gateway → líquido = bruto
        slot.comissao += v.comissaoC / 100;
        slot.operador += (v.brutoC - v.comissaoC) / 100;
      }
    } catch (e) { console.error('[financial] estacionamento por gateway falhou (ignorado):', e?.message); }

    const by_gateway = Object.entries(byGwRaw)
      .map(([gateway, v]) => ({
        gateway,
        label:    GW_LABELS[gateway] || gateway,
        bruto:    round2(v.bruto),
        taxas:    round2(v.taxas),
        liquido:  round2(v.liquido),
        operador: round2(v.operador),   // repasse ao operador por gateway
        comissao: round2(v.comissao),   // o que fica para a plataforma por gateway
      }))
      .sort((a, b) => b.bruto - a.bruto);

    const brutoTotal     = round2(bruto + parkBruto);
    const comissoesTotal = round2(comissoes + parkComissao);
    const repassesTotal  = round2(repassesOut + parkLiquido);
    const liquidoTotal   = round2(liquido + parkComissao);

    // Resultado da plataforma = o que ela realmente retém: comissões (passeio +
    // estacionamento) menos a taxa de gateway e menos o que é pago aos afiliados.
    const resultado = round2(comissoesTotal - taxas - comissoesAfiliados);

    // Os lançamentos commission_platform/payout_operator só passaram a ser
    // gravados a partir do deploy de 24/07. Períodos que incluem receita ANTERIOR
    // a isso têm booking_gross sem a comissão correspondente — aí `resultado`
    // fica artificialmente baixo (até negativo) e NÃO deve ser lido como
    // prejuízo. Este flag avisa a tela para exibir "—" em vez de um número falso.
    // Vale SÓ para passeios: o estacionamento tem comissão própria, não entra aqui.
    // Venda sem comissão (loja própria, plano Completo) não é dado faltando.
    const semComissao = round2(sinais.filter((r) => r.sem_comissao && r.entry_type === 'booking_gross').reduce((s, r) => s + r.amount, 0));
    const dadosIncompletos = bruto - semComissao > 0.004 && comissoes === 0;

    // Mensalidades das agências: receita da Turiva que não vem de reserva. Não têm
    // região, então ficam de fora quando a tela filtra por uma.
    const opcional = (p, vazio) => p.catch((e) => { aoFalhar(); console.error('[financial] parte ignorada:', e?.message); return vazio; });
    const reservas = [...new Set(data.filter((r) => r.entry_type === 'booking_gross').map((r) => r.booking_id).filter(Boolean))];
    const semMensalidade = { recebido: 0, taxas: 0, pagamentos: [] };
    const [mensalidades, situacaoHoje, repasseAgencias, canceladas] = await Promise.all([
      region_id ? semMensalidade : opcional(mensalidadesDoPeriodo({ de, ate }), semMensalidade),
      region_id ? null : opcional(situacaoDasMensalidades(), null),
      opcional(repassesDasReservas(reservas), null),
      opcional(sinaisCancelados({ de, ate, regiaoId: region_id || null, aoFalhar }), null),
    ]);

    res.json({
      periodo: { mes, de, ate },
      leitura_incompleta: leituraIncompleta,
      // Serviços (resultado_plataforma) + mensalidades, já sem as taxas dos dois.
      ganho_total: round2(resultado + mensalidades.recebido - mensalidades.taxas),
      comissoes_reservas: round2(comissoes),
      comissoes_estacionamento: round2(parkComissao),
      mensalidades, mensalidades_hoje: situacaoHoje,
      repasse_agencias: repasseAgencias,
      canceladas,
      bruto: brutoTotal, taxas, liquido: liquidoTotal,
      nao_creditado: naoCredit,
      // Quanto do bruto entrou pelo app e quanto o cliente paga no embarque.
      sinais_recebidos: round2(sinais.filter((r) => r.entry_type === 'booking_gross' && !r.presencial).reduce((s, r) => s + r.amount, 0)),
      saldo_embarque:   round2(sinais.filter((r) => r.entry_type === 'booking_gross' && r.presencial).reduce((s, r) => s + r.amount, 0)),
      vendas_sem_comissao: semComissao,
      taxas_agencias: sum(data, 'taxa_agencia', 'outflow'),
      comissoes_plataforma: comissoesTotal,
      comissoes_afiliados: comissoesAfiliados,
      repasses: repassesTotal,
      resultado_plataforma: resultado,
      dados_incompletos: dadosIncompletos,
      margem_percent: (brutoTotal > 0 && !dadosIncompletos) ? Math.round((resultado / brutoTotal) * 100) : null,
      by_gateway,
    });
  } catch (err) { next(err); }
});

// ── POST /api/admin/financial/reconcile-pagarme-fees ───
// Concilia a taxa REAL da Pagar.me (recebíveis/payables) com o razão.
// DRY-RUN por padrão (só relata). Com { apply: true } atualiza gateway_fee e
// booking_net onde achou taxa real plausível. Experimental: a taxa real só
// existe nos payables (assíncronos) — rode em dry-run e confira contra o painel
// Pagar.me antes de aplicar. Pagamentos de GRUPO (carrinho) não são ajustados
// automaticamente (vários gateway_fee por pagamento) — ficam listados à parte.
router.post('/financial/reconcile-pagarme-fees', requireAdmin, async (req, res, next) => {
  try {
    const days  = Math.min(Math.max(parseInt(req.body?.days, 10) || 30, 1), 180);
    const apply = req.body?.apply === true;

    const { reconcilePagarmeFees } = await import('../services/pagarmeReconcile.js');
    const out = await reconcilePagarmeFees({ days, apply });
    if (out.error === 'sem_api_key') return res.status(400).json({ error: 'Configure a API Key do Pagar.me.' });

    res.json({
      ...out,
      itens: (out.itens || []).slice(0, 100),
      grupos_ignorados: (out.grupos_ignorados || []).slice(0, 50),
      aviso: 'Experimental. A taxa real vem dos recebíveis (payables), assíncronos; rode em dry-run e confira contra o painel Pagar.me antes de aplicar.',
    });
  } catch (err) { next(err); }
});

const baixarOsOperador = createOsHandler({ pdf: true, operadorAutenticado: true });
router.get('/operational/:id/os-pdf', requireOperator, (req, res, next) => {
  if (isPrivateOperatorFixture(req.params.id)) return res.status(409).json({ error: 'Ação indisponível nesta homologação.' });
  return baixarOsOperador(req, res, next);
});

// ── POST /api/admin/operational/:id/os-link ────────────
// Reenvia a Ordem de Serviço (link público) no WhatsApp do cliente e do
// motorista. Separado do /assign: o despacho é a operação crítica e não pode
// depender do envio. Substituiu o /os-pdf, que mandava o PDF em base64 e
// esbarrava no limite de corpo da API.
router.post('/operational/:id/os-link', requireOperator, async (req, res, next) => {
  if (isPrivateOperatorFixture(req.params.id)) return res.status(409).json({ error: 'Ação indisponível nesta homologação.' });
  try {
    const { data: bk } = await supabase.from('bookings')
      .select(`id, booking_code, user_id, operator_id, service_type, booking_mode,
               service_date, service_time, people_count, origin_text, destination_text,
               pickup_place_name, destination_place_name`)
      .eq('id', req.params.id).maybeSingle();
    if (!bk) return res.status(404).json({ error: 'Reserva não encontrada.' });

    // Operador só reenvia OS da própria reserva; admin pode qualquer uma.
    if (req.user.user_type !== 'admin' && bk.operator_id !== req.user.id) {
      return res.status(403).json({ error: 'Reserva de outro operador.' });
    }

    if ((await scopedAgendaRows(supabase,[bk.id])).has(bk.id)) {
      return res.status(409).json({ error: 'Envio de ordem de serviço indisponível nesta homologação.' });
    }

    const { data: assignment } = await supabase.from('operational_assignments')
      .select(`real_vehicle_text, driver_name, driver_phone, dispatch_notes, executor_role${(await cooperativaDe(bk.operator_id)) ? ', executor_titulo' : ''}`)
      .eq('booking_id', bk.id).order('updated_at', { ascending: false }).limit(1).maybeSingle();
    if (!assignment?.driver_name) return res.status(409).json({ error: 'Despache a reserva antes de reenviar a OS.' });

    const r = await notifyDispatchOS(supabase, { booking: bk, assignment: assignment || null });
    if (!r?.sent) return res.status(502).json({ error: 'O WhatsApp não confirmou as duas vias da OS.', ...r });
    res.json(r);
  } catch (err) { next(err); }
});

// ── GET /api/admin/operational ─────────────────────────
// Painel kanban da operação
router.get('/operational', requireOperator, async (req, res, next) => {
  try {
    // `date` continua valendo (um dia só ou 'all'). `from`/`to` chegaram depois,
    // para o painel filtrar por PERÍODO — só um dia não responde "como foi a
    // semana" nem "o que vem pela frente".
    const { date, from, to, service_type, operator_id } = req.query;
    const ISO = /^\d{4}-\d{2}-\d{2}$/;
    const desde = ISO.test(from || '') ? from : null;
    const ate   = ISO.test(to   || '') ? to   : null;
    const showAll    = !desde && !ate && (!date || date === 'all');
    const targetDate = (desde || ate) ? null : (showAll ? null : date);

    // Escopo por operador: um operador (não-admin) só enxerga as PRÓPRIAS
    // reservas no painel operacional/despacho. Admin vê tudo (ou filtra por
    // operator_id quando quiser). Calculado antes de montar a query.
    const isAdmin = req.user?.user_type === 'admin';

    // ATENÇÃO: nada de comentário `--` dentro do select — PostgREST lê como nome
    // de coluna e o endpoint quebra inteiro (painéis zerados). `created_at`
    // ordena pela entrada da solicitação. O embed de operational_assignments
    // inclui os dados de REPASSE do executor (081) para o modal de conclusão
    // pré-preencher CPF/chave PIX a partir do que foi informado no despacho.
    const colunas = (embedAssign) => `
        id, booking_code, payment_model, service_type, service_id, booking_mode, user_id, operator_id,
        order_group_id, created_at, source_channel, region_id,
        service_date, service_time, people_count, total_amount,
        status_commercial, status_operational, payment_status, cancelled_at, cancel_reason,
        pickup_place_name, destination_place_name, special_notes,
        origin_text, destination_text,
        booking_vehicles ( vehicle_id, vehicle_name_snapshot, quantity ),
        operational_assignments ( ${embedAssign} )
      `;
    const montar = (embedAssign) => {
      let q = supabase.from('bookings').select(colunas(embedAssign))
        .neq('status_commercial', 'draft')
        .neq('id', RESERVA_TESTE_000025).not('id', 'in', filtroArquivoTeste(ARQUIVO_TESTE_RESERVAS))
        .order('service_date', { ascending: true });
      if (targetDate)    q = q.eq('service_date', targetDate);
      if (desde)         q = q.gte('service_date', desde);
      if (ate)           q = q.lte('service_date', ate);
      if (service_type)  q = q.eq('service_type', service_type);
      if (!isAdmin)         q = q.eq('operator_id', req.user.id);
      else if (operator_id) q = q.eq('operator_id', operator_id);
      return q;
    };

    // Com os campos de repasse; se as colunas não existirem (migração 066/081
    // pendente), relê SEM elas — o painel não pode quebrar por causa disso.
    const EMBED_FULL = `executor_role,${(await cooperativas()).size ? ' executor_titulo,' : ''} driver_payout_amount, real_vehicle_text, dispatch_notes, driver_name, driver_phone, driver_document, driver_pix_key, driver_pix_key_type, assigned_driver_user_id, assigned_guide_user_id`;
    const EMBED_BASE = 'real_vehicle_text, dispatch_notes, driver_name, driver_phone, assigned_driver_user_id, assigned_guide_user_id';
    let { data, error } = await montar(EMBED_FULL);
    if (error && ['42703', 'PGRST204', 'PGRST200'].includes(error.code)) {
      ({ data, error } = await montar(EMBED_BASE));
    }
    if (error) throw error;
    // Vendedor: só as reservas que ele atende, sem documento nem Pix de quem executa.
    // Aluguel não tem despacho: quem aluga dirige, e a entrega fica na aba Aluguel.
    data = await comVendedor(req, (data || []).filter((b) => !ehAluguel(b)));
    if (req.vendedor) for (const b of data) for (const a of b.operational_assignments || []) { delete a.driver_document; delete a.driver_pix_key; delete a.driver_pix_key_type; }

    // Sem embed por FK (frágil) — busca clientes e operadores à parte e junta em memória.
    const userIds = [...new Set((data || []).map((b) => b.user_id).filter(Boolean))];
    let byId = new Map();
    if (userIds.length > 0) {
      const { data: users, error: uErr } = await supabase
        .from('users').select('id, full_name, phone, user_type, profile_photo_url').in('id', userIds);
      if (uErr) throw uErr;
      byId = new Map((users || []).map((u) => [u.id, u]));
    }
    const idsPrestadores = [...new Set((data || []).map((b) => b.operator_id).filter(Boolean))];
    let prestadores = new Map();
    if (idsPrestadores.length) {
      const { data: ops, error: erroPrestadores } = await supabase.from('users')
        .select(COLUNAS_PRESTADOR_OS).in('id', idsPrestadores);
      if (erroPrestadores) throw erroPrestadores;
      prestadores = new Map((ops || []).map((op) => [op.id, dadosPublicosPrestadorOs(op)]));
    }
    let enriched = (data || []).map((b) => ({
      ...b,
      users:    byId.get(b.user_id) || null,
      operator: b.operator_id ? (prestadores.get(b.operator_id) || null) : null,
    }));

    // Nome/roteiro/duração do serviço: sem isso a tela de despacho e a Ordem de
    // Serviço mostravam só "Passeio — Privativo", sem dizer QUAL passeio.
    const { attachServiceDetails } = await import('../services/serviceDetails.js');
    enriched = await attachServiceDetails(supabase, enriched);
    const porWhatsapp = await fechamentosWhatsapp(supabase,
      enriched.filter(b => b.source_channel === 'whatsapp').map(b => b.id), true);
    enriched = enriched.map(b => porWhatsapp.has(b.id)
      ? { ...b, fechamento_whatsapp: true, dados_ordem: resumoOsWhatsapp(porWhatsapp.get(b.id)) } : b);
    // Reserva com sinal: o PDF da OS baixado no painel mostra quanto falta receber.
    const saldos = await saldosDasReservas(supabase,
      enriched.filter(b => b.payment_model === 'deposit' && !b.dados_ordem).map(b => b.id));
    enriched = enriched.map(b => saldos.has(b.id) ? { ...b, saldo: saldos.get(b.id) } : b);
    // Ida e volta: a OS baixada no painel identifica o trecho e cita o outro.
    const trechos = await trechosDasReservas(supabase, enriched.filter(b => b.service_type === 'transfer').map(b => b.id));
    enriched = enriched.map(b => trechos.has(b.id) ? { ...b, trecho: trechos.get(b.id) } : b);
    // Nome e telefone do cliente só chegam à agência depois do pagamento.
    enriched = enriched.map(b => protegerOperacao(b, req.user));

    // Cancelamentos saem das colunas ativas e viajam à parte: o operador
    // precisa VER a reserva que o cliente cancelou, mas ela não entra no kanban,
    // nas estatísticas, nem nos demais consumidores de `columns` (despacho,
    // painel do admin). Ordenadas do cancelamento mais recente para o mais antigo.
    const ehCancelada = (b) => b.status_commercial === 'cancelled' || b.status_operational === 'cancelled';
    const ativos    = enriched.filter((b) => !ehCancelada(b));
    const cancelled = enriched.filter(ehCancelada)
      .sort((a, b) => String(b.cancelled_at || '').localeCompare(String(a.cancelled_at || '')));

    // Agrupa por status operacional (somente reservas ativas)
    const grouped = {};
    const statuses = ['new','awaiting_dispatch','confirmed','assigned','en_route','in_progress','completed','occurrence'];
    for (const s of statuses) grouped[s] = [];
    for (const b of ativos) {
      const key = b.status_operational || 'new';
      if (grouped[key]) grouped[key].push(canRunTransferFixture(b.id, req.user)
        ? { ...b, private_fleet_dispatch: true } : b);
    }

    res.json({
      date: targetDate || 'all',
      from: desde || null,
      to:   ate   || null,
      total: ativos.length,
      columns: grouped,
      cancelled,
    });
  } catch (err) { next(err); }
});

router.get('/operational/:id/fleet-dispatch', requireOperator, onlyPrivateTransferFixture, createTransferFleetDispatchOption({ db: supabase }));
router.post('/operational/:id/fleet-dispatch', requireOperator, bloquearOperacaoTesteArquivado, onlyPrivateTransferFixture, createTransferFleetDispatch({ db: supabase }));

// ── POST /api/admin/operational/:id/assign ─────────────
router.post('/operational/:id/assign', requireOperator, bloquearOperacaoTesteArquivado, async (req, res, next) => {
  if (isPrivateOperatorFixture(req.params.id)) return res.status(409).json({ error: 'Ação indisponível nesta homologação.' });
  try {
    const {
      assigned_driver_user_id,
      assigned_guide_user_id,
      real_vehicle_text,
      dispatch_notes,
      driver_name,
      driver_phone,
      driver_payout_amount,
    } = req.body;

    const bookingId = req.params.id;

    // Só o dono da reserva despacha. Sem isto, um operador despachava a
    // reserva de OUTRA e a plataforma mandava o itinerário do cliente para o
    // telefone informado por ela. Admin passa direto.
    const { data: alvo } = await supabase
      .from('bookings')
      .select('id, operator_id')
      .eq('id', bookingId)
      .maybeSingle();
    if (!alvo) return res.status(404).json({ error: 'Reserva não encontrada' });
    if (req.user.user_type !== 'admin' && alvo.operator_id !== req.user.id) {
      return res.status(403).json({ error: 'Esta reserva não é da sua operação.' });
    }

    if ((await scopedAgendaRows(supabase,[bookingId])).has(bookingId)) {
      return res.status(409).json({ error: 'Despacho não permitido em reserva de homologação.' });
    }

    const diretoWhatsapp = (await fechamentosWhatsapp(supabase, [bookingId])).has(bookingId);
    const papelWhatsapp = req.body?.executor_role || 'driver';
    const foneWhatsapp = diretoWhatsapp ? foneDespachoWhatsapp(driver_phone) : null;
    if (diretoWhatsapp && (!papelValido(papelWhatsapp)
        || typeof driver_name !== 'string' || !driver_name.trim()
        || !foneWhatsapp
        || (papelWhatsapp !== 'guide' && (typeof real_vehicle_text !== 'string' || !real_vehicle_text.trim())))) {
      return res.status(400).json({ error: 'Informe o nome, WhatsApp e veículo, quando aplicável.' });
    }
    const payload   = {
      booking_id:                bookingId,
      assigned_operator_user_id: req.user.id,
      assigned_driver_user_id:   assigned_driver_user_id || null,
      assigned_guide_user_id:    assigned_guide_user_id   || null,
      real_vehicle_text:         real_vehicle_text        || null,
      dispatch_notes:            dispatch_notes           || null,
      driver_name:               driver_name              || null,
      driver_phone:              foneWhatsapp || driver_phone || null,
      assignment_status:         'assigned',
      updated_at:                new Date().toISOString(),
    };
    // Valor do repasse ao motorista (opcional no despacho — pode ser definido
    // depois na aba de Repasses). Só entra no payload quando informado, para
    // não zerar um valor já combinado ao redespachar.
    if (!diretoWhatsapp && driver_payout_amount !== undefined && driver_payout_amount !== null && driver_payout_amount !== '') {
      payload.driver_payout_amount = Number(driver_payout_amount);
    }

    if (diretoWhatsapp) payload.driver_payout_amount = null;

    // Identificação de quem executa (081). Mesma regra do valor acima: só entra
    // quando veio no corpo, senão um redespacho que não mexeu na chave PIX a
    // apagaria — e o repasse ficaria sem destino sem ninguém perceber.
    for (const campo of ['driver_document', 'driver_pix_key', 'driver_pix_key_type']) {
      const v = diretoWhatsapp ? null : req.vendedor ? undefined : req.body?.[campo];
      if (v !== undefined) payload[campo] = (typeof v === 'string' ? v.trim() : v) || null;
    }
    // Vendedor não informa documento nem Pix: valem os que a agência já usou com essa pessoa.
    if (req.vendedor && !diretoWhatsapp) Object.assign(payload, await executorDaAgencia(req.user.id, payload));
    // O tipo da chave PIX tem CHECK em minúsculas ('cpf','cnpj','email','phone',
    // 'random_key'). Normaliza para não quebrar o despacho se vier 'CPF' (ou de
    // um executor salvo numa versão antiga): maiúsculo violava o CHECK → 500.
    if (payload.driver_pix_key_type) payload.driver_pix_key_type = String(payload.driver_pix_key_type).toLowerCase();

    // Papel de quem executa (132): motorista, guia ou piloto. Só entra quando
    // veio no corpo e é válido — redespacho antigo não rebaixa um piloto a
    // motorista. Guia não tem veículo: o texto de placa não é exigido aqui.
    if (papelValido(req.body?.executor_role)) payload.executor_role = req.body.executor_role;

    // Cooperativa: a categoria de quem executa (Fotógrafo, Condutor...) sai no despacho e na OS.
    const daFila = await pessoaDaFila(alvo.operator_id, payload);
    if (daFila !== undefined) payload.executor_titulo = daFila?.titulo || null;

    // Verifica se já existe um assignment para essa reserva. `.limit(1)` em vez
    // de `.maybeSingle()`: não há UNIQUE em booking_id, e duas linhas fariam o
    // maybeSingle estourar (500) em vez de escolher a mais recente.
    const { data: existentes } = await supabase
      .from('operational_assignments')
      .select('id')
      .eq('booking_id', bookingId)
      .order('updated_at', { ascending: false })
      .limit(1);
    const existing = existentes?.[0];

    // Colunas dos executores (migrations 081/082). Se ainda não existirem no
    // banco (migração pendente), o insert/update devolve 42703 — aí refazemos
    // sem esses campos, para o despacho não quebrar por causa do repasse.
    const COLS_EXTRAS = ['driver_document', 'driver_pix_key', 'driver_pix_key_type', 'driver_payout_amount', 'executor_role', 'executor_titulo'];
    const semExtras = (obj) => {
      const o = { ...obj };
      for (const c of COLS_EXTRAS) delete o[c];
      return o;
    };

    async function gravar(dados) {
      if (existing) {
        return supabase.from('operational_assignments').update(dados).eq('id', existing.id).select().single();
      }
      return supabase.from('operational_assignments').insert(dados).select().single();
    }

    let { data: result, error: gravaErr } = await gravar(payload);
    // Migração 132 pendente: só o PAPEL sai — sem isto, a regra geral abaixo
    // jogaria fora também a chave PIX e o documento do executor.
    if (gravaErr && 'executor_role' in payload && colunaFaltante(gravaErr) === 'executor_role') {
      delete payload.executor_role;
      ({ data: result, error: gravaErr } = await gravar(payload));
    }
    // Recuperáveis ligados aos campos de repasse (081): coluna ausente (42703),
    // violação de CHECK (23514, ex.: tipo de PIX) ou valor inválido (22P02).
    // Nesses casos o DESPACHO em si não pode falhar — regrava sem os extras e
    // o repasse é completado depois na aba de Repasses. Logamos o motivo real.
    if (gravaErr?.message === 'wa_cancelamento_em_revisao') {
      return res.status(409).json({error:'Confira a revisão de cancelamento antes de despachar.'});
    }
    if (gravaErr && ['42703', 'PGRST204', '23514', '22P02'].includes(gravaErr.code)) {
      console.error('[despacho] assign: regravando sem campos de repasse — code=%s msg=%s details=%s',
        gravaErr.code, gravaErr.message, gravaErr.details);
      ({ data: result, error: gravaErr } = await gravar(semExtras(payload)));
    }
    if (gravaErr) {
      console.error('[despacho] assign FALHOU booking=%s code=%s msg=%s details=%s hint=%s',
        bookingId, gravaErr.code, gravaErr.message, gravaErr.details, gravaErr.hint);
      // Devolve o motivo REAL (código + mensagem) em vez de um 500 genérico —
      // assim o operador/admin vê na tela o que o banco recusou e dá para
      // corrigir a causa sem depender do log do servidor.
      return res.status(400).json({
        error: `Falha ao salvar o despacho (${gravaErr.code || 'erro'}): ${gravaErr.message || 'erro no banco'}`,
      });
    }

    // Atualiza status operacional da reserva
    const { error: assignStatusError } = await supabase
      .from('bookings')
      .update({ status_operational: 'assigned' })
      .eq('id', bookingId);
    if (assignStatusError) throw assignStatusError;

    // OS automática (item 12): envia para cliente e motorista via Z-API.
    // Best-effort — nunca derruba a resposta do despacho.
    try {
      const { data: bk } = await supabase.from('bookings')
        .select('id, booking_code, user_id, operator_id, service_type, booking_mode, service_date, service_time, people_count, origin_text, destination_text, pickup_place_name, destination_place_name, pickup_latitude, pickup_longitude')
        .eq('id', bookingId).maybeSingle();
      if (bk) notifyDispatchOS(supabase, { booking: bk, assignment: result })
        .catch((err) => console.error('[whatsapp] OS de despacho falhou:', err.message));
    } catch (err) {
      console.error('[whatsapp] OS de despacho: erro ao carregar reserva:', err.message);
    }

    res.json(result);
  } catch (err) { next(err); }
});

// ── GET /api/admin/bookings/:id/routing ────────────────
// Quem recebeu esta solicitação, e por quê. Roda as MESMAS funções do
// caminho real (services/fleet.js) — se reimplementasse a regra aqui, a tela
// poderia dizer uma coisa e o sistema fazer outra, que é pior que não ter tela.
router.get('/bookings/:id/routing', requireAdmin, async (req, res, next) => {
  try {
    const { explicarRoteamento } = await import('../services/fleet.js');
    const r = await explicarRoteamento(supabase, req.params.id);
    if (r?.erro) return res.status(404).json({ error: r.erro });
    res.json(r);
  } catch (err) { next(err); }
});

// ── POST /api/admin/bookings/:id/force-complete ────────
// Exceção do PIN (096): quando o cliente está sem acesso ao código, o admin
// encerra a corrida manualmente. Fica registrado que foi por override e quem
// fez. O repasse do motorista é gerado a partir do despacho já existente.
router.post('/bookings/:id/force-complete', requireAdmin, bloquearOperacaoTesteArquivado, async (req, res, next) => {
  try {
    const patch = {
      status_operational: 'completed',
      completed_at:       new Date().toISOString(),
    };
    let upd = await supabase
      .from('bookings')
      .update({ ...patch, completion_confirmed_via: 'admin_override', completion_confirmed_by: req.user.id })
      .eq('id', req.params.id)
      .eq('status_commercial', 'paid')
      .select('id, user_id, service_type, booking_code');
    if (upd.error?.code === '42703') {
      upd = await supabase
        .from('bookings')
        .update(patch)
        .eq('id', req.params.id)
        .eq('status_commercial', 'paid')
        .select('id, user_id, service_type, booking_code');
    }
    if (upd.error) throw upd.error;
    const b = upd.data?.[0];
    if (!b) return res.status(409).json({ error: 'Reserva não encontrada ou ainda não paga.' });

    // Aluguel: fecha a devolução que a agência não registrou, para liberar o veículo.
    let semRetirada = false;
    if (ehAluguel(b)) {
      const { data: r, error } = await supabase.from('aluguel_reservas').select('entregue_em, devolvido_em').eq('booking_id', b.id).maybeSingle();
      if (error) throw error;
      semRetirada = !r?.entregue_em;
      if (r?.entregue_em && !r.devolvido_em) {
        const { error: e } = await supabase.from('aluguel_reservas').update({ devolvido_em: patch.completed_at, devolvido_por: req.user.id }).eq('booking_id', b.id).is('devolvido_em', null);
        if (e) throw e;
      }
    }

    // Repasse do motorista a partir do despacho gravado (idempotente).
    try {
      const { data: a } = await supabase
        .from('operational_assignments')
        .select('driver_name, driver_document, driver_pix_key, driver_pix_key_type')
        .eq('booking_id', b.id)
        .order('updated_at', { ascending: false })
        .limit(1);
      const alvo = a?.[0];
      if (alvo?.driver_name) {
        const { gerarRepasseExecucao } = await import('../services/payouts.js');
        await gerarRepasseExecucao(b.id, {
          name:         alvo.driver_name,
          document:     alvo.driver_document,
          pix_key:      alvo.driver_pix_key,
          pix_key_type: alvo.driver_pix_key_type,
        });
      }
    } catch (err) {
      console.error('[admin] repasse na conclusão forçada falhou:', err.message);
    }

    notifyUser({
      userId:      b.user_id,
      bookingId:   b.id,
      templateKey: 'booking_completed',
      title:       semRetirada ? 'Aluguel encerrado' : 'Serviço finalizado ✅',
      body:        semRetirada ? `O período do aluguel ${b.booking_code} terminou sem a retirada do veículo e a reserva foi encerrada. Se tiver dúvida, fale com a Turiva.`
        : `Seu serviço (${b.booking_code}) foi concluído. Conte como foi: avalie sua experiência!`,
    });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// ── GET /api/admin/audit-logs ──────────────────────────
router.get('/audit-logs', requireAdmin, async (req, res, next) => {
  try {
    const { page = 1, limit = 50 } = req.query;
    const offset = (page - 1) * limit;

    const { data, error, count } = await supabase
      .from('audit_logs')
      .select('*, users(full_name, email)', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) throw error;
    res.json({ data, total: count, page: Number(page), limit: Number(limit) });
  } catch (err) { next(err); }
});

// ── GET /api/admin/settings ────────────────────────────
router.get('/settings', requireAdmin, async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('system_settings')
      .select('setting_key, setting_value, value_type, description')
      .order('setting_key');
    if (error) throw error;
    res.json(data);
  } catch (err) { next(err); }
});

// ── PUT /api/admin/settings/:key ───────────────────────
// Upsert: atualiza se existir, cria se a chave ainda não estiver no banco
// (necessário para chaves novas como home_banner_image_url sem depender de seed).
router.put('/settings/:key', requireAdmin, async (req, res, next) => {
  try {
    const { setting_value, value_type, description } = req.body;
    if (req.params.key === 'payment_split_admin_pct') await guardarTaxasDasVendas();
    const row = {
      setting_key:        req.params.key,
      setting_value,
      updated_by_user_id: req.user.id,
    };
    if (value_type)  row.value_type  = value_type;
    if (description)  row.description = description;

    const { data, error } = await supabase
      .from('system_settings')
      .upsert(row, { onConflict: 'setting_key' })
      .select()
      .single();
    if (error) return res.status(400).json({ error: error.message });
    res.json(data);
  } catch (err) { next(err); }
});

// ── POST /api/admin/site-image ─────────────────────────
// Faz upload de uma imagem do site (ex: banner da home) e devolve a URL pública.
// Reaproveita o bucket público "avatars" sob o prefixo "site/".
router.post('/site-image', requireOperator, async (req, res, next) => {
  try {
    const { photo_data, name } = req.body;
    if (!photo_data || typeof photo_data !== 'string') {
      return res.status(400).json({ error: 'Dados de imagem ausentes' });
    }

    const match = photo_data.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
    if (!match) {
      return res.status(400).json({ error: 'Formato inválido. Use JPEG, PNG ou WebP.' });
    }

    const [, mimeType, b64] = match;
    const buffer = Buffer.from(b64, 'base64');
    if (buffer.byteLength > 2 * 1024 * 1024) {
      return res.status(413).json({ error: 'Imagem muito grande. Máximo 2 MB.' });
    }

    const ext  = mimeType.split('/')[1];
    const slug = String(name || 'asset')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'asset';
    const path = `site/${slug}-${Date.now()}.${ext}`;

    const { error: uploadError } = await supabase.storage
      .from('avatars')
      .upload(path, buffer, { contentType: mimeType, upsert: true, cacheControl: '31536000' });

    if (uploadError) return res.status(500).json({ error: uploadError.message });

    const { data: { publicUrl } } = supabase.storage.from('avatars').getPublicUrl(path);

    await supabase.from('audit_logs').insert({
      user_id:         req.user.id,
      entity_type:     'system_settings',
      action_type:     'upload_site_image',
      new_values_json: { path },
    });

    res.json({ url: publicUrl });
  } catch (err) { next(err); }
});

// ── POST /api/admin/storage-sign ───────────────────────
// Gera uma URL assinada para upload direto do browser ao Supabase Storage.
// Usado para vídeos (Stories) e imagens (catálogo) grandes, evitando rotear
// os arquivos pelo servidor. Aceita `filename` (Stories) ou `path` (catálogo).
router.post('/storage-sign', requireOperator, async (req, res, next) => {
  try {
    const { filename, path: clientPath, content_type } = req.body;
    const ref = filename || clientPath;
    if (!ref || !content_type) {
      return res.status(400).json({ error: 'filename (ou path) e content_type são obrigatórios' });
    }

    // Strip codec suffix (e.g. "video/webm;codecs=vp9" → "video/webm")
    const base_type = content_type.split(';')[0].trim().toLowerCase();
    if (!base_type.startsWith('video/') && !base_type.startsWith('image/')) {
      return res.status(400).json({ error: 'Tipo de arquivo não suportado' });
    }

    const ext    = ref.split('.').pop().toLowerCase().slice(0, 5) || 'bin';
    const slug   = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const folder = base_type.startsWith('video/') ? 'site/videos' : 'site/images';
    const path   = `${folder}/${slug}.${ext}`;

    const { data, error } = await supabase.storage
      .from('avatars')
      .createSignedUploadUrl(path, { upsert: true });

    if (error) throw error;

    const { data: { publicUrl } } = supabase.storage.from('avatars').getPublicUrl(path);

    res.json({ signed_url: data.signedUrl, path, public_url: publicUrl });
  } catch (err) { next(err); }
});

// ── GET /api/admin/driver-payouts ──────────────────────
// Repasses aos motoristas. Quando a plataforma opera as corridas, o dinheiro
// cai todo na conta dela e o pagamento ao motorista é feito por fora — esta
// listagem é o controle do que já foi pago e do que ainda deve.
router.get('/driver-payouts', requireAdmin, async (req, res, next) => {
  try {
    const { status, from, to } = req.query;
    let query = supabase
      .from('operational_assignments')
      .select(`id, booking_id, driver_name, driver_phone, real_vehicle_text,
               driver_payout_amount, driver_payout_status, driver_paid_at,
               driver_payout_notes, assignment_status, created_at,
               bookings ( booking_code, service_type, service_date, service_time,
                          total_amount, status_commercial, status_operational, completed_at,
                          origin_text, destination_text )`)
      .not('driver_name', 'is', null)
      .order('created_at', { ascending: false })
      .limit(300);
    if (status) query = query.eq('driver_payout_status', status);

    let { data: rows, error } = await query;
    // Migration 066 pendente: devolve lista vazia em vez de derrubar a tela.
    if (error?.code === '42703') {
      return res.json({ rows: [], totals: { pending: 0, paid: 0, count: 0 }, migration_pending: true });
    }
    if (error) throw error;

    // Filtro por data DO SERVIÇO (não do despacho) — é o que o admin usa para
    // fechar o período de pagamento.
    rows = (rows || []).filter((r) => {
      const d = r.bookings?.service_date;
      if (from && (!d || d < from)) return false;
      if (to   && (!d || d > to))   return false;
      return true;
    });

    const totals = rows.reduce((acc, r) => {
      const v = Number(r.driver_payout_amount) || 0;
      if (r.driver_payout_status === 'paid')    acc.paid    += v;
      if (r.driver_payout_status === 'pending') acc.pending += v;
      return acc;
    }, { pending: 0, paid: 0, count: rows.length });
    totals.pending = Math.round(totals.pending * 100) / 100;
    totals.paid    = Math.round(totals.paid    * 100) / 100;

    res.json({ rows, totals });
  } catch (err) { next(err); }
});

// ── PATCH /api/admin/driver-payouts/:id ────────────────
// Define o valor combinado e/ou dá baixa no repasse (pago fora da plataforma).
router.patch('/driver-payouts/:id', requireAdmin, async (req, res, next) => {
  try {
    const { amount, status, notes } = req.body || {};
    const patch = { updated_at: new Date().toISOString() };

    if (amount !== undefined && amount !== null && amount !== '') {
      const v = Number(amount);
      if (!Number.isFinite(v) || v < 0) {
        return res.status(400).json({ error: 'Valor do repasse inválido.' });
      }
      patch.driver_payout_amount = Math.round(v * 100) / 100;
    }
    if (notes !== undefined) patch.driver_payout_notes = notes || null;

    if (status !== undefined) {
      if (!['pending', 'paid', 'cancelled'].includes(status)) {
        return res.status(400).json({ error: 'Status inválido.' });
      }
      // Repasse ao motorista SÓ depois da reserva concluída (regra de negócio:
      // paga-se depois que o atendimento terminou). Confere no servidor — não
      // basta a tela esconder.
      if (status === 'paid') {
        const { data: asg } = await supabase
          .from('operational_assignments').select('booking_id').eq('id', req.params.id).maybeSingle();
        if (asg?.booking_id) {
          const { data: bk } = await supabase
            .from('bookings').select('status_operational').eq('id', asg.booking_id).maybeSingle();
          if (bk && bk.status_operational !== 'completed') {
            return res.status(409).json({ error: 'Só é possível dar baixa no repasse do motorista depois que a reserva estiver concluída.' });
          }
        }
      }
      patch.driver_payout_status = status;
      // Marca/limpa a data conforme o estado, para o histórico não mentir.
      patch.driver_paid_at = status === 'paid' ? new Date().toISOString() : null;
    }

    const { data, error } = await supabase
      .from('operational_assignments')
      .update(patch)
      .eq('id', req.params.id)
      .select('id, driver_payout_amount, driver_payout_status, driver_paid_at, driver_payout_notes')
      .maybeSingle();

    if (error?.code === '42703') {
      return res.status(400).json({ error: 'Recurso indisponível: aplique a migration 066 no banco.' });
    }
    if (error) return res.status(400).json({ error: error.message });
    if (!data)  return res.status(404).json({ error: 'Despacho não encontrado' });
    res.json(data);
  } catch (err) { next(err); }
});

// ── GET /api/admin/commissions ─────────────────────────
// Comissões do programa de afiliados. affiliate_id não tem FK (schema 001
// deixou "tabela futura"), então o join com users é manual.
router.get('/commissions', requireAdmin, async (req, res, next) => {
  try {
    const { status, situacao } = req.query;
    if (situacao === 'aguardando') return res.json(await comissoesAguardando());
    let query = supabase
      .from('commissions')
      .select('id, booking_id, affiliate_id, commission_percent, commission_amount, payout_status, payout_due_date, payout_paid_at, created_at, bookings ( booking_code, service_type, service_date, status_operational, status_commercial, completed_at, total_amount )')
      .not('affiliate_id', 'is', null)
      .order('created_at', { ascending: false })
      .limit(300);
    if (status) query = query.eq('payout_status', status);
    const { data: rows, error } = await query;
    if (error) throw error;
    const quem = await dadosDosAfiliados((rows || []).map((r) => r.affiliate_id));
    res.json((rows || []).map((r) => ({ ...comSituacao(r), affiliate: quem[r.affiliate_id] || null })));
  } catch (err) { next(err); }
});

// ── Pagamento dos afiliados (dias 5 e 20) ──────────────
router.get('/commissions/proximo', requireAdmin, async (req, res, next) => {
  try { res.set('Cache-Control', 'no-store'); res.json(await proximoPagamento()); } catch (err) { next(err); }
});
const pagamentoAfiliado = z.object({ affiliate_id: z.string().uuid(), ids: z.array(z.string().uuid()).min(1).max(1000), total_centavos: z.number().int().positive() }).strict();
router.post('/commissions/pagar', requireAdmin, async (req, res, next) => {
  try {
    const p = pagamentoAfiliado.safeParse(req.body);
    if (!p.success) return res.status(400).json({ error: 'Confira as comissões e o valor.' });
    res.json(await pagarComissoes({ affiliateId: p.data.affiliate_id, ids: p.data.ids, totalCentavos: p.data.total_centavos }));
  } catch (err) { err.status ? res.status(err.status).json({ error: err.message }) : next(err); }
});
// Uma comissão só (tela antiga aberta). A mesma regra: serviço concluído.
router.put('/commissions/:id/pay', requireAdmin, async (req, res, next) => {
  try {
    if (!z.string().uuid().safeParse(req.params.id).success) return res.status(404).json({ error: 'Comissão não encontrada.' });
    await pagarComissoes({ ids: [req.params.id] });
    res.json({ ok: true, id: req.params.id });
  } catch (err) { err.status ? res.status(err.status).json({ error: err.message }) : next(err); }
});

// ── GET /api/admin/coupons ─────────────────────────────
router.get('/coupons', requireAdmin, async (req, res, next) => {
  try {
    const { is_active, search, page = 1, limit = 50 } = req.query;
    const offset = (page - 1) * limit;
    let query = supabase
      .from('coupons')
      .select('*, coupon_redemptions(count)', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);
    if (is_active !== undefined) query = query.eq('is_active', is_active === 'true');
    if (search) query = query.ilike('code', `%${search}%`);
    const { data, error, count } = await query;
    if (error) throw error;
    // Cupom criado por agência aparece com o nome dela.
    const donas = [...new Set((data || []).map((c) => c.owner_operator_id).filter(Boolean))];
    const { data: nomes } = donas.length ? await supabase.from('users').select('id, full_name').in('id', donas) : { data: [] };
    const enriched = (data || []).map((c) => ({
      ...c,
      ...(c.owner_operator_id ? { agencia: (nomes || []).find((u) => u.id === c.owner_operator_id)?.full_name || 'Agência' } : {}),
      times_used: c.coupon_redemptions?.[0]?.count ?? 0,
    }));
    res.json({ data: enriched, total: count, page: Number(page) });
  } catch (err) { next(err); }
});

router.post('/coupons', requireAdmin, async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('coupons').insert(req.body).select().single();
    if (error) throw error;
    res.status(201).json(data);
  } catch (err) { next(err); }
});

router.put('/coupons/:id', requireAdmin, async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('coupons').update(req.body).eq('id', req.params.id).select().single();
    if (error || !data) return res.status(404).json({ error: 'Cupom não encontrado' });
    res.json(data);
  } catch (err) { next(err); }
});

// Apaga o cupom. `coupon_redemptions.coupon_id` tem ON DELETE RESTRICT, então
// cupom já usado por algum cliente recusa a exclusão — e é o certo: o resgate
// é parte do histórico da reserva. Antes isto só desativava e devolvia 204, e a
// tela dava a exclusão como feita.
router.delete('/coupons/:id', requireAdmin, async (req, res, next) => {
  try {
    const id = req.params.id;
    const { data: cupom } = await supabase
      .from('coupons').select('id, code').eq('id', id).maybeSingle();
    if (!cupom) return res.status(404).json({ error: 'Cupom não encontrado' });

    const { error } = await supabase.from('coupons').delete().eq('id', id);
    if (error) {
      if (error.code === '23503') {
        return res.status(409).json({
          error: `O cupom ${cupom.code} já foi resgatado por algum cliente e não pode ser apagado — `
               + 'o resgate faz parte do histórico da reserva. Desative-o: para de valer e o histórico fica.',
        });
      }
      throw error;
    }
    res.json({ ok: true, apagado: cupom.code });
  } catch (err) { next(err); }
});

// ── Divulgação de cupom por WhatsApp ───────────────────
// Prévia: quantos clientes ainda podem receber ESTE cupom e como fica a
// mensagem. Sempre antes do disparo — o dono precisa ver o texto exato e o
// número de destinatários antes de mandar para a base inteira.
router.get('/coupons/:id/broadcast', requireAdmin, async (req, res, next) => {
  try {
    const { data: cupom, error } = await supabase
      .from('coupons').select('*').eq('id', req.params.id).maybeSingle();
    if (error) throw error;
    if (!cupom) return res.status(404).json({ error: 'Cupom não encontrado' });

    const destinatarios = await destinatariosElegiveis(supabase, cupom.id);

    // Histórico e disparo em andamento, para a tela não oferecer um botão que
    // o banco vai recusar (há UNIQUE de um disparo ativo por cupom).
    const { data: disparos } = await supabase
      .from('coupon_broadcasts')
      .select('*')
      .eq('coupon_id', cupom.id)
      .order('created_at', { ascending: false })
      .limit(5);

    res.json({
      whatsapp_ativo:  isWhatsappEnabled(),
      destinatarios:   destinatarios.length,
      teto_por_disparo: TETO_POR_DISPARO,
      mensagem_exemplo: montarMensagem(cupom, { nome: destinatarios[0]?.full_name || null }),
      em_andamento:    (disparos || []).find((d) => d.status === 'running') || null,
      historico:       disparos || [],
    });
  } catch (err) { next(err); }
});

// Dispara. Responde na hora com o id; o envio segue em segundo plano.
router.post('/coupons/:id/broadcast', requireAdmin, async (req, res, next) => {
  try {
    if (!isWhatsappEnabled()) {
      return res.status(503).json({ error: 'WhatsApp não configurado nesta instalação.' });
    }
    const { data: cupom, error } = await supabase
      .from('coupons').select('*').eq('id', req.params.id).maybeSingle();
    if (error) throw error;
    if (!cupom) return res.status(404).json({ error: 'Cupom não encontrado' });
    if (!cupom.is_active) {
      return res.status(400).json({ error: 'Cupom inativo: reative antes de divulgar.' });
    }
    // A mensagem leva o cliente ao site oficial, onde este cupom não funciona.
    if (cupom.so_na_loja) return res.status(400).json({ error: 'Este cupom vale só na loja da agência. Quem divulga é ela.' });
    if (cupom.valid_until && new Date(cupom.valid_until) < new Date()) {
      return res.status(400).json({ error: 'Cupom já expirou.' });
    }

    const destinatarios = await destinatariosElegiveis(supabase, cupom.id);
    if (destinatarios.length === 0) {
      return res.status(400).json({ error: 'Nenhum cliente novo para receber este cupom.' });
    }

    const { data: disparo, error: errDisparo } = await supabase
      .from('coupon_broadcasts')
      .insert({
        coupon_id:          cupom.id,
        created_by_user_id: req.user.id,
        message:            montarMensagem(cupom),
        total_recipients:   Math.min(destinatarios.length, TETO_POR_DISPARO),
      })
      .select().single();

    // 23505 = já existe disparo 'running' para este cupom (índice único
    // parcial). Acontece com clique duplo ou duas abas do admin abertas.
    if (errDisparo?.code === '23505') {
      return res.status(409).json({ error: 'Já existe um envio em andamento para este cupom.' });
    }
    if (errDisparo) throw errDisparo;

    await supabase.from('audit_logs').insert({
      user_id:         req.user.id,
      entity_type:     'coupons',
      entity_id:       cupom.id,
      action_type:     'broadcast_whatsapp',
      new_values_json: { broadcast_id: disparo.id, destinatarios: disparo.total_recipients },
    });

    dispararEmSegundoPlano(supabase, { broadcastId: disparo.id, cupom, destinatarios });
    res.status(202).json({ id: disparo.id, total: disparo.total_recipients });
  } catch (err) { next(err); }
});

// Andamento de um disparo — a tela consulta enquanto está enviando.
router.get('/broadcasts/:id', requireAdmin, async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('coupon_broadcasts').select('*').eq('id', req.params.id).maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'Envio não encontrado' });
    res.json(data);
  } catch (err) { next(err); }
});

// ── GET /api/admin/seasons ─────────────────────────────
router.get('/seasons', requireAdmin, async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('high_season_rules').select('*, regions(name)').order('start_date');
    if (error) throw error;
    res.json(data);
  } catch (err) { next(err); }
});

router.post('/seasons', requireAdmin, async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('high_season_rules').insert(req.body).select().single();
    if (error) throw error;
    res.status(201).json(data);
  } catch (err) { next(err); }
});

router.put('/seasons/:id', requireAdmin, async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('high_season_rules').update(req.body).eq('id', req.params.id).select().single();
    if (error || !data) return res.status(404).json({ error: 'Regra não encontrada' });
    res.json(data);
  } catch (err) { next(err); }
});

router.delete('/seasons/:id', requireAdmin, async (req, res, next) => {
  try {
    const { error } = await supabase
      .from('high_season_rules').delete().eq('id', req.params.id);
    if (error) throw error;
    res.status(204).end();
  } catch (err) { next(err); }
});

// ── Feriados / datas especiais (dias específicos) ──────
router.get('/holidays', requireAdmin, async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('holidays').select('*, regions(name)').order('holiday_date');
    if (error) throw error;
    res.json(data);
  } catch (err) { next(err); }
});

router.post('/holidays', requireAdmin, async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('holidays').insert(req.body).select().single();
    if (error) throw error;
    res.status(201).json(data);
  } catch (err) { next(err); }
});

router.put('/holidays/:id', requireAdmin, async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('holidays').update(req.body).eq('id', req.params.id).select().single();
    if (error || !data) return res.status(404).json({ error: 'Feriado não encontrado' });
    res.json(data);
  } catch (err) { next(err); }
});

router.delete('/holidays/:id', requireAdmin, async (req, res, next) => {
  try {
    const { error } = await supabase.from('holidays').delete().eq('id', req.params.id);
    if (error) throw error;
    res.status(204).end();
  } catch (err) { next(err); }
});

// ── GET /api/admin/operator-performance ────────────────
// Compara o desempenho de TODAS os operadores: receita gerada, nº de
// passeios e transfers aceitos, total e concluídas. Filtro opcional por data.
router.get('/operator-performance', requireAdmin, async (req, res, next) => {
  try {
    const { date_from, date_to } = req.query;

    let query = supabase
      .from('bookings')
      .select(`
        id, operator_id, service_type, total_amount,
        status_commercial, status_operational,
        operator:users!bookings_operator_id_fkey ( id, full_name, user_type, profile_photo_url )
      `)
      .not('operator_id', 'is', null)
      .neq('status_commercial', 'cancelled')
      .limit(10000);

    if (date_from) query = query.gte('service_date', date_from);
    if (date_to)   query = query.lte('service_date', date_to);

    const { data, error } = await query;
    if (error) throw error;

    const map = new Map();
    const noPeriodo = new Set((data || []).map((b) => b.id));
    for (const b of data || []) {
      const id = b.operator_id;
      if (!map.has(id)) {
        map.set(id, {
          operator_id: id,
          name:        b.operator?.full_name || '—',
          user_type:   b.operator?.user_type || null,
          photo:       b.operator?.profile_photo_url || null,
          revenue:     0, tours: 0, transfers: 0, rentals: 0, total: 0, completed: 0,
        });
      }
      const row    = map.get(id);
      const amount = Number(b.total_amount) || 0;
      row.total += 1;
      if (ehAluguel(b)) row.rentals += 1; else if (b.service_type === 'transfer') row.transfers += 1; else row.tours += 1;
      if (b.status_commercial === 'paid') row.revenue += amount;
      if (b.status_operational === 'completed') row.completed += 1;
    }

    // REPASSE do razão, não estimativa. Era `bruto × 0,93` — 7% chutados no
    // código. Isto aqui é o valor que cada operador TEM A RECEBER: estimar
    // é pior do que não mostrar, porque vira base de conversa sobre dinheiro.
    // `payout_operator` é o lançamento do repasse; sem ele, `net` vem null e a
    // tela mostra "—".
    const repassePorOperador = new Map();
    try {
      const idsOps = [...map.keys()].filter(Boolean);
      if (idsOps.length) {
        const { data: repasses } = await supabase
          .from('financial_ledger')
          .select('amount, booking_id, bookings ( operator_id )')
          .eq('entry_type', 'payout_operator');
        const doSinal = (await razaoSinal()).filter((r) => r.entry_type === 'payout_operator');
        for (const r of [...(repasses || []), ...doSinal]) {
          const opId = r.bookings?.operator_id;
          if (!opId || !noPeriodo.has(r.booking_id)) continue; // só as reservas do período escolhido
          repassePorOperador.set(opId, (repassePorOperador.get(opId) || 0) + Number(r.amount));
        }
      }
    } catch (e) {
      console.error('[operator-performance] repasse do razão falhou:', e.message);
    }

    const operators = [...map.values()]
      .map((r) => ({
        ...r,
        revenue:    Math.round(r.revenue * 100) / 100,
        net:        repassePorOperador.has(r.operator_id)
                      ? Math.round(repassePorOperador.get(r.operator_id) * 100) / 100
                      : null,
        ticket_avg: r.total ? Math.round((r.revenue / r.total) * 100) / 100 : 0,
      }))
      .sort((a, b) => b.revenue - a.revenue);

    const totals = operators.reduce(
      (t, o) => ({
        revenue:   Math.round((t.revenue + o.revenue) * 100) / 100,
        // `net` pode ser null (sem repasse lançado) — somar null viraria NaN
        // no total e a tela mostraria "R$ NaN".
        net:       Math.round((t.net + (o.net || 0)) * 100) / 100,
        tours:     t.tours + o.tours,
        transfers: t.transfers + o.transfers,
        total:     t.total + o.total,
      }),
      { revenue: 0, net: 0, tours: 0, transfers: 0, total: 0 },
    );

    res.json({ operators, totals });
  } catch (err) { next(err); }
});

// =============================================================================
// VEÍCULOS OPERADOS POR OPERADOR (Etapa 1 — roteamento do feed, Model B)
// Catálogo de vehicles é global; cada operator pode ter linhas em
// operator_service_preferences (entity_type='vehicle') desativando um
// veículo específico. Sem linha = veículo operado (default opt-out).
// Escrita é admin-only (ver migration 041 e o bloqueio 403 em operator.js).
// =============================================================================

// ── GET /api/admin/operators/:operatorId/vehicles ──────
router.get('/operators/:operatorId/vehicles', requireAdmin, async (req, res, next) => {
  try {
    const { operatorId } = req.params;

    const { data: operator, error: opErr } = await supabase
      .from('users')
      .select('id, full_name, user_type')
      .eq('id', operatorId)
      .eq('user_type', 'operator')
      .maybeSingle();
    if (opErr) throw opErr;
    if (!operator) return res.status(404).json({ error: 'Operador não encontrada' });

    // `requires_opt_in` (migration 066) muda a REGRA de leitura, não é enfeite:
    // veículo restrito só é operado por quem foi liberado explicitamente. Sem
    // trazer a coluna, esta tela calculava tudo como opt-out e mostrava o
    // helicóptero como "liberado" para quem o roteamento barra — o admin marca
    // Aéreo, vê tudo verde, e o voo nunca chega. Falha silenciosa dos dois lados.
    // Veículo criado por agência não se libera: já é dela.
    const { soDaTuriva } = await filtrosDaTuriva();
    let { data: vehicles, error: vErr } = await soDaTuriva(supabase
      .from('vehicles')
      .select('id, name, vehicle_type, seat_capacity, image_url, requires_opt_in, modal')
      .eq('is_active', true))
      .order('display_order', { ascending: true });
    // 42703 = coluna ausente (066 pendente): segue sem ela, tudo como opt-out.
    if (vErr?.code === '42703') {
      ({ data: vehicles, error: vErr } = await supabase
        .from('vehicles')
        .select('id, name, vehicle_type, seat_capacity, image_url')
        .eq('is_active', true)
        .order('display_order', { ascending: true }));
    }
    if (vErr) throw vErr;

    const { data: prefs, error: prefsErr } = await supabase
      .from('operator_service_preferences')
      .select('entity_id, is_active, notes')
      .eq('operator_id', operatorId)
      .eq('entity_type', 'vehicle');
    if (prefsErr) throw prefsErr;

    const prefsById = new Map((prefs || []).map((p) => [p.entity_id, p]));

    const result = (vehicles || []).map((v) => {
      const pref = prefsById.get(v.id);
      return {
        vehicle_id:    v.id,
        name:          v.name,
        vehicle_type:  v.vehicle_type,
        seat_capacity: v.seat_capacity,
        image_url:     v.image_url,
        requires_opt_in: !!v.requires_opt_in,
        modal:         v.modal ?? null,
        // MESMA regra do roteamento (fleet.js → operatorServesVehicles):
        //   restrito  → só opera quem tem liberação EXPLÍCITA;
        //   comum     → opera por padrão, salvo bloqueio explícito.
        // Antes esta linha usava só a segunda, e a tela contradizia o sistema.
        is_active:     v.requires_opt_in
                         ? pref?.is_active === true
                         : (pref ? pref.is_active !== false : true),
        notes:         pref?.notes ?? null,
      };
    });

    res.json(result);
  } catch (err) { next(err); }
});

// =============================================================================
// REPASSES A PAGAR (migration 080)
// No modelo em que a plataforma recebe 100%, é aqui que se vê o que ela DEVE:
// comissão de quem aceitou e valor de quem executou, por reserva.
// =============================================================================

// ── GET /api/admin/payouts ─────────────────────────────
// ── Monta uma linha da fila de repasse a partir da reserva concluída ─────────
// Distingue CONCLUSÃO × PAGAMENTO do cliente × REPASSE ao operador — status
// separados, nunca um só para tudo. Não estima taxa: usa os valores reais do
// repasse calculado na venda; ausente vira null, não um chute.
// montarLinhaFila e conciliarReserva vivem em services/payoutQueue.js (regras
// puras, testáveis em isolamento) — importadas no topo deste arquivo.

// ── GET /api/admin/payouts/fila ────────────────────────────────────────────
// Fila de LIBERAÇÃO (modelo manual): reservas CONCLUÍDAS com repasse do
// operador, ordenadas pela conclusão real (completed_at) ASC — as mais antigas
// primeiro, com desempate estável por id. Paginação, ordenação e contagem no
// SERVIDOR. READ-ONLY: não libera nada aqui (liberar é ação própria, revalidada).
//
// Reservas concluídas SEM completed_at (backfill sem registro de auditoria) NÃO
// entram na fila: vão para a visão de conciliação (?conciliacao=1), pois não há
// data real para ordenar — e não se inventa uma.
router.get('/payouts/fila', requireAdmin, async (req, res, next) => {
  try {
    const page     = Math.max(1, parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(req.query.pageSize, 10) || 30));
    const offset   = (page - 1) * pageSize;
    const conciliacao = String(req.query.conciliacao || '') === '1';

    const ISO = /^\d{4}-\d{2}-\d{2}$/;
    const de  = ISO.test(req.query.from || '') ? req.query.from : null;
    const ate = ISO.test(req.query.to   || '') ? req.query.to   : null;
    const operador = /^[0-9a-fA-F-]{36}$/.test(req.query.operator || '') ? req.query.operator : null;
    const q = String(req.query.q || '').trim().slice(0, 40).replace(/[%,]/g, '');

    // Recorte comum à contagem e à página. Fila = concluídas COM completed_at;
    // conciliação = concluídas SEM completed_at.
    const recorte = (x) => {
      x = x.eq('status_operational', 'completed');
      x = conciliacao ? x.is('completed_at', null) : x.not('completed_at', 'is', null);
      if (operador) x = x.eq('operator_id', operador);
      if (de)  x = x.gte('completed_at', `${de}T00:00:00Z`);
      if (ate) x = x.lte('completed_at', `${ate}T23:59:59Z`);
      if (q)   x = x.ilike('booking_code', `%${q}%`);
      return x;
    };

    const { count: total } = await recorte(
      supabase.from('bookings').select('id', { count: 'exact', head: true })
    );

    const SELECT = `
      id, booking_code, service_type, service_date,
      total_amount, status_commercial, status_operational, completed_at,
      operator:operator_id ( id, full_name, phone, pix_key, pix_key_type, user_type, is_active, profile_photo_url ),
      booking_payouts ( id, kind, amount, status, payee_user_id, paid_at,
        payee:payee_user_id ( id, full_name, user_type, is_active, pix_key, pix_key_type ) ),
      payments ( id, gateway_name, amount_gross, status, paid_at, split_operator_id )
    `;
    let consulta = recorte(supabase.from('bookings').select(SELECT));
    consulta = conciliacao
      ? consulta.order('service_date', { ascending: true }).order('id', { ascending: true })
      : consulta.order('completed_at', { ascending: true }).order('id', { ascending: true });

    const { data: rows, error } = await consulta.range(offset, offset + pageSize - 1);
    if (error) {
      if (['42P01', '42703'].includes(error.code)) {
        return res.json({ rows: [], total: 0, page, pageSize,
          aviso: 'Migrations de repasse pendentes (080/087/090/091).' });
      }
      throw error;
    }

    res.json({
      rows:  (await comPagamentoDoSinal(rows)).map(montarLinhaFila),
      total: total || 0,
      page, pageSize,
    });
  } catch (err) { next(err); }
});

// ── GET /api/admin/payouts/indicadores ──────────────────────────────────────
// Cards da aba, SEM somar valor duplicado: cada reserva cai em UM balde só.
// Adaptado ao modelo manual — NÃO existe "aguardando saldo do gateway" nem
// "transferência em processamento" aqui, porque o repasse é manual; esses
// voltam quando a transferência automática (Parte 4/5) existir.
router.get('/payouts/indicadores', requireAdmin, async (req, res, next) => {
  try {
    // Aguardando conclusão: pago pelo cliente, serviço ainda NÃO concluído.
    // Conjunto disjunto dos demais (que são todos de reservas concluídas).
    const { count: aguardandoConclusao } = await supabase
      .from('bookings').select('id', { count: 'exact', head: true })
      .eq('status_commercial', 'paid').neq('status_operational', 'completed');

    // Concluídas: classifica cada uma pela MESMA regra da fila e agrega.
    const SELECT = `
      id, booking_code, service_type, service_date, total_amount,
      status_commercial, status_operational, completed_at,
      operator:operator_id ( id, full_name, is_active ),
      booking_payouts ( id, kind, amount, status, payee_user_id,
        payee:payee_user_id ( id, full_name, user_type, is_active, pix_key, pix_key_type ) ),
      payments ( id, gateway_name, amount_gross, status, split_operator_id )
    `;
    const { data: concluidas, error } = await supabase
      .from('bookings').select(SELECT)
      .eq('status_operational', 'completed').limit(3000);
    if (error && !['42P01', '42703'].includes(error.code)) throw error;

    const z = () => ({ qtd: 0, valor: 0 });
    const ind = {
      aguardando_conclusao: { qtd: aguardandoConclusao || 0 },
      pronto_para_liberar:  z(),
      repassados:           z(),   // pago manual + split direto (histórico)
      conciliacao:          { qtd: 0 },
      bloqueados:           { qtd: 0 },
    };
    for (const b of await comPagamentoDoSinal(concluidas)) {
      const l = montarLinhaFila(b);
      const v = Number(l.operador_valor) || 0;
      switch (l.situacao) {
        case 'pronto_para_liberar': ind.pronto_para_liberar.qtd++; ind.pronto_para_liberar.valor += v; break;
        case 'pago':
        case 'recebido_no_embarque':
        case 'repassado_gateway':   ind.repassados.qtd++; ind.repassados.valor += v; break;
        case 'conciliacao':         ind.conciliacao.qtd++; break;
        case 'bloqueado':
        case 'cancelado':           ind.bloqueados.qtd++; break;
        // 'aguardando_pagamento' (concluído sem pagamento) é raro e fica fora
        // dos cards principais para não confundir.
      }
    }
    ind.pronto_para_liberar.valor = Math.round(ind.pronto_para_liberar.valor * 100) / 100;
    ind.repassados.valor          = Math.round(ind.repassados.valor * 100) / 100;

    res.json(ind);
  } catch (err) { next(err); }
});

// ── POST /api/admin/payouts/liberar ─────────────────────────────────────────
// LIBERAÇÃO do repasse do operador no modelo MANUAL (a plataforma recebe 100% e
// paga o operador por fora). "Liberar" marca a comissão como PAGA, registrando
// que o pagamento foi feito FORA da plataforma (PIX/banco) — com trilha de
// auditoria de QUEM liberou, QUANDO, QUANTO e para QUEM.
//
// NÃO executa transferência no gateway: não existe essa capacidade aqui, e
// fingir uma (só mudar o status) seria mentir para a conferência. O que esta
// rota faz é REGISTRAR um pagamento manual que o admin fez (ou vai fazer) por
// fora — nada mais.
//
// Recebe booking_ids (1 = individual, N = em lote). Para CADA reserva REVALIDA
// no servidor, pela MESMA regra da fila (montarLinhaFila), se ainda está
// elegível — não confia no que a tela mandou: entre carregar a fila e clicar, a
// reserva pode ter sido cancelada/estornada, ou o repasse já baixado por outro
// admin. Idempotente: a baixa é atômica com WHERE status='pending', então dois
// cliques (ou dois admins) concorrentes baixam UMA vez só; o segundo cai em
// "já liberado", sem duplicar pagamento nem auditoria.
const liberarSchema = z.object({
  booking_ids: z.array(z.string().uuid()).min(1).max(200),
  notes:       z.string().max(500).optional().nullable(),
});

router.post('/payouts/liberar', requireAdmin, async (req, res, next) => {
  try {
    const body    = liberarSchema.parse(req.body);
    const ids     = [...new Set(body.booking_ids)];
    const loteId  = crypto.randomUUID();          // correlaciona as baixas deste clique
    const quando  = new Date().toISOString();
    const nota    = (body.notes || '').trim().slice(0, 500) || null;

    // Revalidação: reconstrói a fila para EXATAMENTE estes bookings, com o mesmo
    // SELECT e a mesma classificação de montarLinhaFila. Nada vem da tela.
    const SELECT = `
      id, booking_code, service_type, service_date,
      total_amount, status_commercial, status_operational, completed_at,
      operator:operator_id ( id, full_name, phone, pix_key, pix_key_type, user_type, is_active, profile_photo_url ),
      booking_payouts ( id, kind, amount, status, payee_user_id, paid_at,
        payee:payee_user_id ( id, full_name, user_type, is_active, pix_key, pix_key_type ) ),
      payments ( id, gateway_name, amount_gross, status, paid_at, split_operator_id )
    `;
    const { data: rows, error } = await supabase
      .from('bookings').select(SELECT).in('id', ids);
    if (error) {
      if (['42P01', '42703'].includes(error.code)) {
        return res.status(409).json({ error: 'Migrations de repasse pendentes (080/090/091).' });
      }
      throw error;
    }

    const porId     = new Map((await comPagamentoDoSinal(rows)).map((b) => [b.id, b]));
    const ignorados = [];
    const elegiveis = [];   // { booking_id, booking_code, payout_id, operador, gateway }

    for (const bid of ids) {
      const b = porId.get(bid);
      if (!b) { ignorados.push({ booking_id: bid, motivo: 'reserva não encontrada' }); continue; }
      const linha = montarLinhaFila(b);
      if (!linha.elegivel_liberar || !linha.payout_id) {
        ignorados.push({
          booking_id:   bid,
          booking_code: linha.booking_code,
          situacao:     linha.situacao,
          motivo:       linha.motivo_bloqueio || `situação: ${linha.situacao}`,
        });
        continue;
      }
      elegiveis.push({
        booking_id:   bid,
        booking_code: linha.booking_code,
        payout_id:    linha.payout_id,
        operador:     linha.operador?.nome || null,
        beneficiario: linha.beneficiario?.nome || null,
        gateway:      linha.gateway,
      });
    }

    // Baixa ATÔMICA e idempotente de todos os elegíveis de uma vez: só transita
    // quem AINDA está 'pending'. O banco decide quem venceu a corrida — só as
    // linhas realmente transitadas voltam no RETURNING (select).
    let pagos = [];
    if (elegiveis.length) {
      // `notes` só entra quando veio de fato: sem isto, liberar sem observação
      // apagaria uma nota que o admin já tivesse deixado no repasse pendente.
      const patch = { status: 'paid', paid_at: quando, updated_at: quando };
      if (nota) patch.notes = nota;
      const { data: upd, error: upErr } = await supabase
        .from('booking_payouts')
        .update(patch)
        .in('id', elegiveis.map((e) => e.payout_id))
        .eq('status', 'pending')
        .select('id, amount, payee_user_id, booking_id');
      if (upErr) throw upErr;
      pagos = upd || [];
    }

    const pagosPorPayout = new Map(pagos.map((p) => [p.id, p]));
    const liberados = [];
    const auditoria = [];
    for (const e of elegiveis) {
      const p = pagosPorPayout.get(e.payout_id);
      if (!p) {
        // Não transitou: alguém baixou entre a leitura e o update (ou já pago).
        ignorados.push({
          booking_id:   e.booking_id,
          booking_code: e.booking_code,
          situacao:     'pago',
          motivo:       'já liberado',
        });
        continue;
      }
      liberados.push({
        booking_id:   e.booking_id,
        booking_code: e.booking_code,
        payout_id:    p.id,
        amount:       Number(p.amount),
        operador:     e.operador,
        beneficiario: e.beneficiario,
      });
      // action_type usa 'manual_override' (valor VÁLIDO do enum audit_action_type)
      // — 'payout_release' NÃO existe no enum e o insert falharia em silêncio
      // (supabase-js devolve {error} sem lançar). O discriminador real vai no
      // JSON: evento='payout_release'. Consulta: action_type='manual_override'
      // AND new_values_json->>'evento'='payout_release'.
      auditoria.push({
        user_id:         req.user.id,
        entity_type:     'booking_payouts',
        entity_id:       p.id,
        action_type:     'manual_override',
        new_values_json: {
          evento:        'payout_release',
          lote_id:       loteId,
          booking_id:    e.booking_id,
          booking_code:  e.booking_code,
          payee_user_id: p.payee_user_id,
          operador:      e.operador,
          amount:        Number(p.amount),
          gateway:       e.gateway,
          metodo:        'manual_externo',    // honesto: NÃO foi transferência de gateway
          released_by:   req.user.full_name || req.user.id,
          released_at:   quando,
          notes:         nota,
        },
      });
    }

    // Auditoria em UM insert. Best-effort: uma liberação REAL nunca é perdida por
    // falha de auditoria, mas o gap é sinalizado (auditoria_ok:false) em vez de
    // engolido — diferente do resto do arquivo, que ignora o erro do insert.
    let auditoriaOk = true;
    if (auditoria.length) {
      const { error: audErr } = await supabase.from('audit_logs').insert(auditoria);
      if (audErr) {
        auditoriaOk = false;
        console.error('[payouts/liberar] auditoria falhou (baixa mantida):', audErr.message);
      }
    }

    const total = liberados.reduce((s, r) => s + Number(r.amount || 0), 0);
    res.json({
      lote_id:      loteId,
      liberados,
      ignorados,
      auditoria_ok: auditoriaOk,
      resumo: {
        solicitados: ids.length,
        liberados:   liberados.length,
        ignorados:   ignorados.length,
        total:       Math.round(total * 100) / 100,
      },
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: 'Dados inválidos', details: err.errors });
    }
    next(err);
  }
});

// ── GET /api/admin/payouts/conciliacao ───────────────────────────────────────
// Conciliação: cruza o que a plataforma RECEBEU (pagamentos aprovados) com o que
// ela DEVE/PAGOU (booking_payouts) e lista o que não fecha — pago sem receber,
// pago em reserva revertida, repasse acima do recebido, split + comissão
// pendente (risco de pagar 2x), concluída sem repasse, concluída sem data.
//
// SÓ LEITURA e SEM gateway: no modelo manual não há saldo nem transferência de
// gateway para conferir, e inventar isso seria mentir. Confere o que ESTÁ no
// banco. Janela limitada às reservas mais recentes (bound de segurança).
router.get('/payouts/conciliacao', requireAdmin, async (req, res, next) => {
  try {
    const SELECT = `
      id, booking_code, service_type,
      status_commercial, status_operational, completed_at, total_amount, created_at,
      operator:operator_id ( id ),
      booking_payouts ( id, kind, amount, status ),
      payments ( amount_gross, status, split_operator_id )
    `;
    const { data: bookings, error } = await supabase
      .from('bookings').select(SELECT)
      .order('created_at', { ascending: false })
      .limit(3000);
    if (error) {
      if (['42P01', '42703'].includes(error.code)) {
        return res.json({ grupos: [], total: 0, aviso: 'Migrations de repasse pendentes (080).' });
      }
      throw error;
    }

    const todas = [];
    // Cancelada com o sinal já na conta da agência: quem devolve não é a Turiva.
    const diretos = await recebidosDiretos((bookings || []).filter((b) => ['cancelled', 'refunded', 'disputed'].includes(b.status_commercial)
      && (b.booking_payouts || []).some((p) => p.kind === 'commission' && p.status === 'paid')).map((b) => b.id));
    for (const b of await comPagamentoDoSinal(bookings)) todas.push(...conciliarReserva(diretos.has(b.id) ? { ...b, direto: true } : b));

    const porTipo = new Map();
    for (const d of todas) {
      if (!porTipo.has(d.tipo)) {
        porTipo.set(d.tipo, { tipo: d.tipo, gravidade: d.gravidade, qtd: 0, total_valor: 0, itens: [] });
      }
      const g = porTipo.get(d.tipo);
      g.qtd += 1;
      if (d.valor) g.total_valor = Math.round((g.total_valor + Number(d.valor)) * 100) / 100;
      if (g.itens.length < 100) g.itens.push(d);   // teto por grupo; qtd conta todos
    }
    const grupos = [...porTipo.values()]
      .sort((a, b) => ORDEM_CONCILIACAO.indexOf(a.tipo) - ORDEM_CONCILIACAO.indexOf(b.tipo));

    res.json({
      grupos,
      total: todas.length,
      reservas_verificadas: (bookings || []).length,
      janela: 'reservas mais recentes (até 3000)',
    });
  } catch (err) { next(err); }
});

router.get('/payouts', requireAdmin, async (req, res, next) => {
  try {
    const { status = 'pending', payee } = req.query;
    // Recorte por período, pela data do SERVIÇO. É como o acerto acontece:
    // "o que devo do mês passado", não "quais linhas o sistema criou". O filtro
    // é aplicado em memória, logo abaixo — `service_date` está na tabela
    // vizinha, e um !inner mudaria o resultado quando a reserva sumisse.
    const ISO = /^\d{4}-\d{2}-\d{2}$/;
    const de  = ISO.test(req.query.from || '') ? req.query.from : null;
    const ate = ISO.test(req.query.to   || '') ? req.query.to   : null;

    // O destino do dinheiro vem junto (081): a chave PIX cadastrada de quem
    // recebe, e quem de fato executou. Sem isso a tela dizia QUANTO e para
    // QUEM, mas não para ONDE — e o admin ia caçar a chave em outro lugar.
    //
    // `operational_assignments` vem aninhado (array): nada impede duas linhas
    // para a mesma reserva, e um join achatado duplicaria o repasse, dobrando
    // o total a pagar na conferência.
    const EXECUTOR = 'driver_name, driver_phone, driver_document, driver_pix_key, '
                   + 'driver_pix_key_type, real_vehicle_text, executed_confirmed_at, updated_at';
    const AVULSO = 'payee_name, payee_document, payee_pix_key, payee_pix_key_type,';
    const montar = ({ comExecutor, comAvulso }) => {
      let q = supabase
        .from('booking_payouts')
        .select(`
          id, kind, amount, status, paid_at, notes, created_at,
          ${comAvulso ? AVULSO : ''}
          payee:payee_user_id ( id, full_name, phone, pix_key, pix_key_type,
                                document_type, document_number ),
          bookings ( booking_code, service_type, service_date, total_amount, status_commercial
                     ${comExecutor ? `, operational_assignments ( ${EXECUTOR} )` : ''} )
        `)
        .order('created_at', { ascending: false })
        .limit(500);
      if (status === 'cancelled') q = q.in('status', ['cancelled', 'pending']);
      else if (status && status !== 'todos') q = q.eq('status', status);
      if (payee) q = q.eq('payee_user_id', payee);
      return q;
    };

    // Degrada em camadas: 082 (destinatário avulso) → 081 (executor) → básico.
    // Cada migration pendente tira uma informação da tela, nunca a tela. Errar
    // para o lado de mostrar menos é melhor que derrubar a única tela que diz
    // o que a plataforma deve.
    let { data, error } = await montar({ comExecutor: true, comAvulso: true });
    if (error) {
      console.warn('[admin] repasse completo indisponível (migration 081/082?):', error.message);
      ({ data, error } = await montar({ comExecutor: true, comAvulso: false }));
    }
    if (error) {
      ({ data, error } = await montar({ comExecutor: false, comAvulso: true }));
    }
    if (error) {
      ({ data, error } = await montar({ comExecutor: false, comAvulso: false }));
    }
    // Sem a 080 a tabela não existe: devolve vazio com um aviso, em vez de 500.
    if (error) {
      if (error.code === '42P01') {
        return res.json({ payouts: [], totais: [], aviso: 'Rode a migration 080_repasses_por_reserva.sql no Supabase.' });
      }
      throw error;
    }

    // Reserva cancelada ou devolvida depois do sinal: o repasse que ainda não saiu
    // não é mais dívida, e somá-lo em "A pagar" mandaria dinheiro a mais.
    for (const p of data || []) {
      if (p.status === 'pending' && ['cancelled', 'refunded'].includes(p.bookings?.status_commercial)) p.status = 'cancelled';
    }
    if (status && status !== 'todos') data = (data || []).filter((p) => p.status === status);

    // Sinal dividido na hora: já caiu na conta da agência, sem baixa para desfazer.
    const comDireto = (data || []).filter((p) => p.kind === 'commission' && p.status === 'paid' && p.notes?.startsWith(NOTA_DIRETO));
    for (const p of comDireto) { p.kind = 'gateway'; p.gateway_split = true; }

    // ── O que o GATEWAY já pagou direto (split) ─────────────────────────────
    // Cobrança dividida no ato deposita a parte do operador na conta dele, e
    // `gerarRepasses` NÃO cria a linha de repasse — senão o admin pagaria de
    // novo (migration 087). Sem trazer essas cobranças para cá, a tela some com
    // o histórico justamente do caso em que o dinheiro JÁ chegou ao operador, e
    // o admin fica sem controle do que cada um recebeu.
    //
    // Entram como PAGAS e sem botão de baixa: não há o que pagar, já foi.
    if (status === 'paid' || status === 'todos') {
      try {
        const { data: splits } = await supabase
          .from('payments')
          .select('id, amount_gross, split_application_fee, paid_at, created_at, split_operator_id, bookings ( booking_code, service_type, service_date, total_amount )')
          .not('split_operator_id', 'is', null)
          .eq('status', 'approved')
          .limit(500);

        const ids = [...new Set((splits || []).map((x) => x.split_operator_id).filter(Boolean))];
        const donos = new Map();
        if (ids.length) {
          const { data: us } = await supabase
            .from('users').select('id, full_name, phone, pix_key, pix_key_type').in('id', ids);
          for (const u of us || []) donos.set(u.id, u);
        }

        for (const x of splits || []) {
          if (payee && x.split_operator_id !== payee) continue;
          const bruto = Number(x.amount_gross) || 0;
          const daPlataforma = Number(x.split_application_fee) || 0;
          const valor = Math.round((bruto - daPlataforma) * 100) / 100;
          if (!(valor > 0)) continue;
          data.push({
            id:       `mp-${x.id}`,
            kind:     'gateway',
            amount:   valor,
            status:   'paid',
            paid_at:  x.paid_at || x.created_at,
            notes:    null,
            created_at: x.created_at,
            payee:    donos.get(x.split_operator_id) || null,
            bookings: x.bookings || null,
            executor: null,
            gateway_split: true,      // a tela esconde a baixa nestas linhas
          });
        }
      } catch (e) {
        // 42703 = colunas de split ausentes (087 pendente): não houve split.
        if (e?.code !== '42703') console.error('[admin/payouts] split:', e?.message);
      }
    }

    // Recorte por período. Repasse sem data de serviço só aparece quando não há
    // filtro: dentro de um intervalo ele não tem como ser classificado, e
    // incluí-lo inflaria o total que o admin vai pagar.
    if (de || ate) {
      data = (data || []).filter((p) => {
        const d = p.bookings?.service_date;
        if (!d) return false;
        if (de  && d < de)  return false;
        if (ate && d > ate) return false;
        return true;
      });
    }

    // Achata para UM executor por repasse — o despacho mais recente da reserva.
    for (const p of data || []) {
      const lista = p.bookings?.operational_assignments;
      if (Array.isArray(lista)) {
        p.executor = [...lista].sort((a, b) =>
          String(b.updated_at || '').localeCompare(String(a.updated_at || '')))[0] || null;
        delete p.bookings.operational_assignments;
      } else {
        p.executor = lista || null;
      }
    }

    // Total por destinatário — é assim que o repasse acontece: um PIX cobrindo
    // várias reservas, não um por reserva.
    //
    // Dois tipos de destinatário e um só agrupamento: o operador/operador,
    // que tem cadastro, e o motorista avulso que o operador mandou a campo
    // (082), identificado pelo nome. Cada linha carrega a CHAVE que vale para
    // ela — a do cadastro ou a copiada do despacho.
    const porQuem = new Map();
    for (const p of data || []) {
      const avulso = !p.payee?.id;
      const nome   = p.payee?.full_name || p.payee_name || null;
      // Chave do agrupamento: quem tem cadastro agrupa por id; sem cadastro,
      // por nome normalizado. Usar o nome cru juntaria "João" e "joão " em
      // grupos diferentes, e o admin faria dois PIX para a mesma pessoa.
      const chave = avulso
        ? (nome ? `nome:${nome.trim().toLowerCase()}` : 'sem-destinatario')
        : p.payee.id;

      if (!porQuem.has(chave)) {
        porQuem.set(chave, {
          chave,
          payee_id:     p.payee?.id || null,
          payee_name:   avulso ? (nome || null) : null,
          avulso,
          nome:         nome || '(sem destinatário)',
          phone:        p.payee?.phone || null,
          pix_key:      p.payee?.pix_key      || p.payee_pix_key      || null,
          pix_key_type: p.payee?.pix_key_type || p.payee_pix_key_type || null,
          documento:    p.payee?.document_number || p.payee_document  || null,
          itens: 0, total: 0,
        });
      }
      const t = porQuem.get(chave);
      t.itens += 1;
      t.total = Math.round((t.total + Number(p.amount)) * 100) / 100;
      // A chave pode faltar na primeira reserva e vir na seguinte — sem isto o
      // grupo inteiro apareceria como "sem chave PIX" por causa da mais antiga.
      if (!t.pix_key && p.payee_pix_key) {
        t.pix_key      = p.payee_pix_key;
        t.pix_key_type = p.payee_pix_key_type || null;
      }
      if (!t.documento && p.payee_document) t.documento = p.payee_document;
    }

    res.json({
      payouts: data || [],
      totais: [...porQuem.values()].sort((a, b) => b.total - a.total),
    });
  } catch (err) { next(err); }
});

// Caminhos legados de baixa (PUT individual e POST em lote) não passam pela
// classificação da fila. Aplicar o mesmo bloqueio de credor cadastrado inativo
// evita que essas rotas contornem o controle do GET/liberar.
async function beneficiarioCadastradoAtivo(payeeUserId) {
  if (!payeeUserId) return true; // executor avulso, sem cadastro, continua permitido
  const { data: usuario, error } = await supabase.from('users')
    .select('is_active').eq('id', payeeUserId).maybeSingle();
  if (error) throw error;
  return usuario?.is_active === true;
}

// ── PUT /api/admin/payouts/:id ─────────────────────────
const payoutSchema = z.object({
  status: z.enum(['pending', 'paid', 'cancelled']),
  notes:  z.string().max(500).optional().nullable(),
  // O rateio por percentual é um ponto de partida. A diária combinada com o
  // motorista raramente é uma fração exata da reserva, e quem fecha o acerto é
  // o admin — por isso o valor é editável.
  amount: z.coerce.number().min(0).max(1_000_000).optional(),
});

router.put('/payouts/:id', requireAdmin, async (req, res, next) => {
  try {
    const body = payoutSchema.parse(req.body);
    // Voltar este para "a pagar" faria a Turiva pagar o que já caiu na conta da agência.
    const { data: linha } = await supabase.from('booking_payouts').select('booking_id, kind').eq('id', req.params.id).maybeSingle();
    if (linha?.kind === 'commission' && (await recebidosDiretos([linha.booking_id])).size) {
      return res.status(409).json({ error: 'Este valor caiu direto na conta da agência no Mercado Pago. Não há repasse para mudar.' });
    }
    // Repasse SÓ depois da reserva concluída (mesma regra da Fila de liberação).
    // Confere no servidor para não depender da tela.
    if (body.status === 'paid') {
      const { data: po } = await supabase
        .from('booking_payouts').select('booking_id, payee_user_id').eq('id', req.params.id).maybeSingle();
      if (po?.payee_user_id && !(await beneficiarioCadastradoAtivo(po.payee_user_id))) {
        return res.status(409).json({ error: 'Beneficiário inativo ou não confirmado. Revise a conta antes de registrar a baixa.' });
      }
      if (po?.booking_id) {
        const { data: bk } = await supabase
          .from('bookings').select('status_operational').eq('id', po.booking_id).maybeSingle();
        if (bk && bk.status_operational !== 'completed') {
          return res.status(409).json({ error: 'Só é possível liberar o repasse depois que a reserva estiver concluída.' });
        }
      }
    }
    const patch = {
      status:     body.status,
      // Carimba quando vira pago e LIMPA ao voltar para pendente: sem isso um
      // repasse desmarcado ficaria com data de pagamento, e a conferência
      // mostraria "pago em tal dia" para algo que ninguém pagou.
      paid_at:    body.status === 'paid' ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    };
    // Só mexe nas observações quando vieram. Antes, qualquer PUT sem `notes` —
    // marcar pago, ajustar valor — apagava o que o admin tinha anotado ali.
    if (body.notes !== undefined) patch.notes = body.notes ?? null;

    // Mudar o valor de algo JÁ PAGO reescreveria o histórico: a tela passaria a
    // dizer que se pagou R$ X quando saiu R$ Y da conta. Só enquanto pendente.
    if (body.amount !== undefined) {
      const { data: atual } = await supabase
        .from('booking_payouts').select('status').eq('id', req.params.id).maybeSingle();
      if (atual && atual.status !== 'pending') {
        return res.status(400).json({
          error: 'Este repasse já foi baixado. Volte para "a pagar" antes de mudar o valor.',
        });
      }
      patch.amount = body.amount;
    }

    const { data, error } = await supabase
      .from('booking_payouts').update(patch).eq('id', req.params.id).select().maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'Repasse não encontrado' });
    res.json(data);
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: 'Dados inválidos', details: err.errors });
    }
    next(err);
  }
});

// ── POST /api/admin/payouts/pay-all ────────────────────
// Marca TODOS os pendentes de um destinatário como pagos, de uma vez — é como
// o repasse acontece de verdade: um PIX cobrindo várias reservas.
//
// Aceita `payee_user_id` (operador/operador, que tem cadastro) OU
// `payee_name` (motorista avulso declarado no despacho, migration 082).
router.post('/payouts/pay-all', requireAdmin, async (req, res, next) => {
  try {
    const { payee_user_id, payee_name, notes } = req.body || {};
    const nome = (payee_name || '').trim();
    if (!payee_user_id && !nome) {
      return res.status(400).json({ error: 'Informe o operador ou o nome de quem recebe.' });
    }
    if (payee_user_id && !(await beneficiarioCadastradoAtivo(payee_user_id))) {
      return res.status(409).json({ error: 'Beneficiário inativo ou não confirmado. Revise a conta antes de registrar a baixa.' });
    }

    // 1) Seleciona os PENDENTES do destinatário JÁ com o status da reserva —
    // para pagar só os de reservas CONCLUÍDAS (regra: repasse depois do
    // atendimento). Confere no servidor; não confia na tela.
    let sel = supabase
      .from('booking_payouts')
      .select('id, amount, bookings ( status_operational )')
      .eq('status', 'pending');
    if (payee_user_id) {
      sel = sel.eq('payee_user_id', payee_user_id);
    } else {
      // `is('payee_user_id', null)` é essencial: sem ele, um cadastrado cujo
      // nome coincidisse com o do motorista teria os repasses dele baixados
      // junto. `ilike` sem curinga casa o nome inteiro, ignorando maiúsculas.
      sel = sel.is('payee_user_id', null).ilike('payee_name', nome);
    }
    const { data: pend, error: selErr } = await sel;
    if (selErr) throw selErr;

    const elegiveis = (pend || []).filter((p) => p.bookings?.status_operational === 'completed');
    const ignorados = (pend || []).length - elegiveis.length;
    if (!elegiveis.length) {
      return res.json({ marcados: 0, total: 0, ignorados_nao_concluidas: ignorados });
    }

    // 2) Baixa só os elegíveis, idempotente (só quem ainda está 'pending').
    const { data, error } = await supabase
      .from('booking_payouts')
      .update({ status: 'paid', paid_at: new Date().toISOString(),
                notes: notes || null, updated_at: new Date().toISOString() })
      .in('id', elegiveis.map((p) => p.id))
      .eq('status', 'pending')
      .select('id, amount');
    if (error) throw error;

    const total = (data || []).reduce((s, r) => s + Number(r.amount), 0);
    res.json({ marcados: data?.length || 0, total: Math.round(total * 100) / 100, ignorados_nao_concluidas: ignorados });
  } catch (err) { next(err); }
});

// =============================================================================
// MODAIS OPERADOS POR OPERADOR (migrations 075/076)
// O corte grosso do roteamento: em vez de ligar veículo a veículo, o admin diz
// que o operador opera terrestre, aéreo, aquático… Opt-out como o de
// veículo: sem linha = opera. O filtro por veículo continua valendo por cima,
// para o ajuste fino dentro do mesmo modal.
// =============================================================================

// ── GET /api/admin/operators/:operatorId/modals ────────
router.get('/operators/:operatorId/modals', requireAdmin, async (req, res, next) => {
  try {
    const { operatorId } = req.params;

    const { data: operator, error: opErr } = await supabase
      .from('users').select('id').eq('id', operatorId)
      .eq('user_type', 'operator').maybeSingle();
    if (opErr) throw opErr;
    if (!operator) return res.status(404).json({ error: 'Operador não encontrada' });

    const { data: modais, error: mErr } = await supabase
      .from('service_modals')
      .select('id, slug, name, description')
      .eq('is_active', true)
      .order('sort_order', { ascending: true });
    // Sem a 075 aplicada a tabela não existe: devolve lista vazia e a tela
    // some, em vez de quebrar o cadastro inteiro do operador.
    if (mErr) {
      console.warn('[admin] service_modals indisponível (migration 075):', mErr.message);
      return res.json([]);
    }

    const { data: prefs, error: pErr } = await supabase
      .from('operator_service_preferences')
      .select('entity_id, is_active')
      .eq('operator_id', operatorId)
      .eq('entity_type', 'modal');
    if (pErr) throw pErr;
    const porId = new Map((prefs || []).map((p) => [p.entity_id, p]));
    // Meio exclusivo (helicóptero) sem liberação: não opera, mesmo sem linha.
    const semMeio = (await modaisDesligados([operatorId])).get(operatorId);

    // Quantos veículos existem em cada modal — ajuda a entender o peso da
    // escolha antes de desmarcar.
    const { soDaTuriva } = await filtrosDaTuriva();
    const { data: veics } = await soDaTuriva(supabase
      .from('vehicles').select('modal').eq('is_active', true));
    const porModal = new Map();
    for (const v of veics || []) porModal.set(v.modal, (porModal.get(v.modal) || 0) + 1);

    // `accepts_combos` viaja junto: a tela mostra os meios operados e o perfil
    // de combo no mesmo bloco, que é como a decisão é tomada.
    const { data: perfil } = await supabase
      .from('users').select('accepts_combos').eq('id', operatorId).maybeSingle();

    res.set('X-Accepts-Combos', String(perfil?.accepts_combos !== false));
    res.json((modais || []).map((m) => ({
      modal_id:      m.id,
      accepts_combos: perfil?.accepts_combos !== false,
      slug:          m.slug,
      name:          m.name,
      description:   m.description,
      vehicle_count: porModal.get(m.slug) || 0,
      // Opt-out: sem linha explícita, opera (menos o meio exclusivo sem liberação).
      is_active:     porId.has(m.id) ? porId.get(m.id).is_active !== false : !semMeio?.has(m.slug),
    })));
  } catch (err) { next(err); }
});

// ── PUT /api/admin/operators/:operatorId/combos ────────
// Perfil do operador quanto a COMBO (migration 077): o pedido com veículos
// de modais diferentes vai INTEIRO para um operador só — a universal.
// Sem isso o combo exigiria dois operadores, e aí o motor de pernas e o
// split entre 2+ contas, que segue bloqueado em payments.js.
const operatorComboSchema = z.object({ accepts_combos: z.boolean() });

router.put('/operators/:operatorId/combos', requireAdmin, async (req, res, next) => {
  try {
    const { operatorId } = req.params;
    const body = operatorComboSchema.parse(req.body);

    const { data, error } = await supabase
      .from('users')
      .update({ accepts_combos: body.accepts_combos })
      .eq('id', operatorId)
      .eq('user_type', 'operator')
      .select('id, accepts_combos')
      .maybeSingle();
    if (error) {
      if (error.code === '42703') {
        return res.status(400).json({
          error: 'O banco ainda não tem o campo de combo. '
               + 'Rode a migration 077_operador_universal.sql no Supabase.',
        });
      }
      throw error;
    }
    if (!data) return res.status(404).json({ error: 'Operador não encontrada' });
    res.json(data);
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: 'Dados inválidos', details: err.errors });
    }
    next(err);
  }
});

// ── PUT /api/admin/operators/:operatorId/cooperativa — motoristas, guias ou outra categoria em fila única ──
router.put('/operators/:operatorId/cooperativa', requireAdmin, async (req, res, next) => {
  try {
    const { papel } = z.object({ papel: z.enum(['driver', 'guide', 'outro']).nullable() }).strict().parse(req.body);
    const { data: op } = await supabase.from('users').select('id, operator_segment').eq('id', req.params.operatorId).eq('user_type', 'operator').maybeSingle();
    if (!op) return res.status(404).json({ error: 'Agência não encontrada' });
    if (papel && op.operator_segment === 'parking') return res.status(409).json({ error: 'Cooperativa é para passeios e translados.' });
    await ligarCooperativa(op.id, papel);
    await supabase.from('audit_logs').insert({ user_id: req.user.id, entity_type: 'users', entity_id: op.id, action_type: 'update', new_values_json: { cooperativa: papel } }).then(() => {}, () => {});
    res.json({ id: op.id, cooperativa: papel });
  } catch (err) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: 'Dados inválidos' });
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
});

// ── PUT /api/admin/operators/:operatorId/modals/:modalId ──
const operatorModalPrefSchema = z.object({ is_active: z.boolean() });

router.put('/operators/:operatorId/modals/:modalId', requireAdmin, async (req, res, next) => {
  try {
    const { operatorId, modalId } = req.params;
    const body = operatorModalPrefSchema.parse(req.body);

    const { data: operator, error: opErr } = await supabase
      .from('users').select('id').eq('id', operatorId)
      .eq('user_type', 'operator').maybeSingle();
    if (opErr) throw opErr;
    if (!operator) return res.status(404).json({ error: 'Operador não encontrada' });

    const { data: modal, error: mErr } = await supabase
      .from('service_modals').select('id').eq('id', modalId).maybeSingle();
    if (mErr) throw mErr;
    if (!modal) return res.status(404).json({ error: 'Modal não encontrado' });

    const { data, error } = await supabase
      .from('operator_service_preferences')
      .upsert(
        {
          operator_id: operatorId,
          entity_type: 'modal',
          entity_id:   modalId,
          is_active:   body.is_active,
          notes: null,
          updated_at:  new Date().toISOString(),
        },
        { onConflict: 'operator_id,entity_type,entity_id' },
      )
      .select()
      .single();
    if (error) {
      // O CHECK da 006 só aceitava tour|vehicle|transfer até a 076.
      if (error.code === '23514') {
        return res.status(400).json({
          error: 'O banco ainda não aceita preferência por modal. '
               + 'Rode a migration 076_operador_por_modal.sql no Supabase.',
        });
      }
      throw error;
    }

    esquecerExclusivos(); // vale na hora, sem esperar os 30 segundos do que está guardado
    res.json(data);
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: 'Dados inválidos', details: err.errors });
    }
    next(err);
  }
});

// ── GET /api/admin/service-modals ──────────────────────
// Config GLOBAL dos modais (por slug): nome + se é "não combinável"
// (is_standalone). O admin usa para marcar serviços que saem do combo — ex.:
// aéreo, que é cobrado/solicitado à parte e passa pelo split de operador único.
// Tolerante à migração 109 ausente (is_standalone volta false) e à tabela
// ausente (lista vazia).
router.get('/service-modals', requireAdmin, async (_req, res, next) => {
  try {
    let { data, error } = await supabase
      .from('service_modals')
      .select('id, slug, name, is_standalone, executor_operator_id')
      .order('sort_order', { ascending: true });
    if (error?.code === '42703') {
      ({ data, error } = await supabase
        .from('service_modals').select('id, slug, name, executor_operator_id')
        .order('sort_order', { ascending: true }));
    }
    if (error) {
      if (error.code === '42P01') return res.json([]);
      throw error;
    }
    res.json((data || []).map((m) => ({
      id: m.id, slug: m.slug, name: m.name,
      is_standalone: m.is_standalone === true,
      has_fixed_executor: !!m.executor_operator_id,
    })));
  } catch (err) { next(err); }
});

// ── PUT /api/admin/service-modals/:id ──────────────────
// Liga/desliga "solicitar separadamente" (não entra em combo) de um modal.
const modalStandaloneSchema = z.object({ is_standalone: z.boolean() });
router.put('/service-modals/:id', requireAdmin, async (req, res, next) => {
  try {
    const { is_standalone } = modalStandaloneSchema.parse(req.body);
    const { data, error } = await supabase
      .from('service_modals')
      .update({ is_standalone })
      .eq('id', req.params.id)
      .select('id, slug, name, is_standalone')
      .maybeSingle();
    if (error) {
      // Coluna ausente: no UPDATE o PostgREST devolve PGRST204 (não 42703, que é
      // do SELECT). Trata os dois + a mensagem, para avisar em vez de dar 500.
      if (error.code === '42703' || error.code === 'PGRST204' || /is_standalone/.test(error.message || '')) {
        return res.status(400).json({ error: 'Rode a migration 109_standalone_service.sql no Supabase para habilitar este recurso.' });
      }
      throw error;
    }
    if (!data) return res.status(404).json({ error: 'Modal não encontrado' });
    res.json(data);
  } catch (err) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: 'Dados inválidos', details: err.errors });
    next(err);
  }
});

// ── PUT /api/admin/operators/:operatorId/vehicles/:vehicleId ──
const operatorVehiclePrefSchema = z.object({
  is_active: z.boolean(),
  notes:     z.string().max(500).optional().nullable(),
});

router.put('/operators/:operatorId/vehicles/:vehicleId', requireAdmin, async (req, res, next) => {
  try {
    const { operatorId, vehicleId } = req.params;
    const body = operatorVehiclePrefSchema.parse(req.body);

    const { data: operator, error: opErr } = await supabase
      .from('users')
      .select('id')
      .eq('id', operatorId)
      .eq('user_type', 'operator')
      .maybeSingle();
    if (opErr) throw opErr;
    if (!operator) return res.status(404).json({ error: 'Operador não encontrada' });

    const { data: vehicle, error: vErr } = await supabase
      .from('vehicles')
      .select('id')
      .eq('id', vehicleId)
      .maybeSingle();
    if (vErr) throw vErr;
    if (!vehicle) return res.status(404).json({ error: 'Veículo não encontrado' });

    const { data, error } = await supabase
      .from('operator_service_preferences')
      .upsert(
        {
          operator_id: operatorId,
          entity_type: 'vehicle',
          entity_id:   vehicleId,
          is_active:   body.is_active,
          notes:       body.notes ?? null,
          updated_at:  new Date().toISOString(),
        },
        { onConflict: 'operator_id,entity_type,entity_id' },
      )
      .select()
      .single();
    if (error) throw error;

    esquecerExclusivos(); // liberou ou bloqueou o helicóptero: vale já
    res.json(data);
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: 'Dados inválidos', details: err.errors });
    }
    next(err);
  }
});

router.post('/transfer-routes/:id/first-vehicle-matrix', requireAdmin, saveJijocaFirstVehicleMatrix(supabase));

// ── GET /api/admin/pricing-rules ───────────────────────
router.get('/pricing-rules', requireAdmin, async (req, res, next) => {
  try {
    const { region_id, service_id } = req.query;
    const serviceType = req.query.service_type || 'tour';
    if (!['tour', 'transfer'].includes(serviceType)) return res.status(400).json({ error: 'Tipo de serviço inválido' });
    let query = supabase
      .from('vehicle_pricing_rules')
      .select('id, vehicle_id, region_id, service_type, service_id, pricing_mode, base_price, high_season_price, is_active, vehicles(id, name, vehicle_type)')
      .eq('service_type', serviceType)
      .order('created_at', { ascending: false });
    if (region_id)  query = query.eq('region_id', region_id);
    if (service_id) query = query.eq('service_id', service_id);
    const { data, error } = await query;
    if (error) throw error;
    res.json(data);
  } catch (err) { next(err); }
});

router.post('/pricing-rules', requireAdmin, async (req, res, next) => {
  try {
    const { vehicle_id, service_id, region_id, pricing_mode, base_price } = req.body;
    const serviceType = req.body.service_type || 'tour';
    if (!['tour', 'transfer'].includes(serviceType)) return res.status(400).json({ error: 'Tipo de serviço inválido' });
    if (!Number.isFinite(Number(base_price)) || Number(base_price) <= 0) {
      return res.status(400).json({ error: 'Informe um preço por veículo maior que zero.' });
    }
    if (serviceType === 'transfer') {
      if (!service_id || region_id) return res.status(400).json({
        error: 'Preço por veículo de translado exige rota e não deve ter município próprio.',
      });
      if (service_id === JIJOCA_FIRST_MATRIX_ROUTE) {
        const { data: rules, error: rulesError } = await supabase.from('vehicle_pricing_rules')
          .select('id').eq('service_type', 'transfer').eq('service_id', service_id).limit(1);
        if (rulesError) throw rulesError;
        if (!rules?.length) return res.status(409).json({
          error: 'Cadastre as duas primeiras tarifas juntas em Catálogo → Transfers → Rotas Tabeladas.',
        });
      }
      const [{ data: rota, error: eRota }, { data: veiculo, error: eVeiculo }] = await Promise.all([
        supabase.from('transfer_routes').select('id, transfers ( modal )').eq('id', service_id).maybeSingle(),
        supabase.from('vehicles').select('id, modal, is_active, is_transfer_allowed, is_transport')
          .eq('id', vehicle_id).maybeSingle(),
      ]);
      if (eRota) throw eRota;
      if (eVeiculo) throw eVeiculo;
      if (!rota || !veiculo || veiculo.is_active !== true || veiculo.is_transfer_allowed !== true
        || veiculo.is_transport === false
        || (rota.transfers?.modal && veiculo.modal && rota.transfers.modal !== veiculo.modal)) {
        return res.status(400).json({ error: 'Veículo indisponível ou incompatível com a rota.' });
      }
      const { data: existente, error: eExiste } = await supabase.from('vehicle_pricing_rules')
        .select('id').eq('service_type', 'transfer').eq('service_id', service_id)
        .eq('vehicle_id', vehicle_id).is('region_id', null).limit(1);
      if (eExiste) throw eExiste;
      if (existente?.length) return res.status(409).json({ error: 'Preço já existe para esse veículo e rota. Atualize a regra existente.' });
    }
    const { data, error } = await supabase
      .from('vehicle_pricing_rules')
      .insert({
        vehicle_id,
        service_id:   service_id || null,
        service_type: serviceType,
        region_id:    region_id || null,
        pricing_mode: pricing_mode || 'per_vehicle',
        base_price:   Number(base_price),
        is_active:    true,
      })
      .select('id, vehicle_id, region_id, service_type, service_id, pricing_mode, base_price, high_season_price, is_active')
      .single();
    if (error) throw error;
    res.status(201).json(data);
  } catch (err) { next(err); }
});

router.put('/pricing-rules/:id', requireAdmin, async (req, res, next) => {
  try {
    const { base_price, high_season_price, pricing_mode, is_active } = req.body;
    const updates = {};
    if (base_price        !== undefined) updates.base_price        = Number(base_price);
    if (high_season_price !== undefined) updates.high_season_price = high_season_price != null ? Number(high_season_price) : null;
    if (pricing_mode      !== undefined) updates.pricing_mode      = pricing_mode;
    if (is_active         !== undefined) updates.is_active         = is_active;
    const { data, error } = await supabase
      .from('vehicle_pricing_rules').update(updates).eq('id', req.params.id)
      .select('id, vehicle_id, region_id, service_type, service_id, pricing_mode, base_price, high_season_price, is_active')
      .single();
    if (error || !data) return res.status(404).json({ error: 'Regra não encontrada' });
    res.json(data);
  } catch (err) { next(err); }
});

router.delete('/pricing-rules/:id', requireAdmin, async (req, res, next) => {
  try {
    const { error } = await supabase
      .from('vehicle_pricing_rules').delete().eq('id', req.params.id);
    if (error) throw error;
    res.status(204).end();
  } catch (err) { next(err); }
});

// ── GET /api/admin/financial-daily ─────────────────────
// Série temporal para o gráfico de faturamento
router.get('/financial-daily', requireAdmin, async (req, res, next) => {
  try {
    const { days = 30 } = req.query;
    // Mesmo período do /financial, para o gráfico somar o que está no topo da tela.
    const doMes = req.query.mes || req.query.period ? intervalo(req.query) : null;
    const since = doMes ? doMes.de.slice(0, 10) : dayjs(hojeJeri()).subtract(Number(days) || 30, 'day').format('YYYY-MM-DD');
    const fora = doMes?.ate ? doMes.ate.slice(0, 10) : doMes ? '9999' : null; // primeiro dia depois do período

    // GANHO DO TURIVA por dia, QUEBRADO POR GATEWAY — uma série por gateway
    // (Pagar.me, Mercado Pago, …) para separar os recebimentos no gráfico.
    // Ganho de uma reserva = comissão da plataforma − taxa de gateway − afiliados;
    // cada reserva é atribuída ao gateway do seu pagamento (commission_platform e
    // gateway_fee carregam payment_id → payments.gateway_name). Estacionamento
    // entra pela sua própria comissão por gateway. É o `resultado_plataforma` do
    // /financial, só que por dia e por gateway. effective_date NULL → created_at.
    const doRazao = await paginas(() => supabase
      .from('financial_ledger')
      .select('booking_id, amount, entry_type, effective_date, created_at, payments ( gateway_name )')
      .in('entry_type', ['commission_platform', 'gateway_fee'])
      .eq('direction', 'outflow')
      .or(`effective_date.gte.${since},and(effective_date.is.null,created_at.gte.${since})`)
      .order('created_at').order('id'));

    const data = [...doRazao, ...(await razaoSinal({ desde: `${since}T03:00:00.000Z`, ate: doMes?.ate }))
      .filter((r) => ['commission_platform', 'gateway_fee'].includes(r.entry_type))];

    // Passeios/transfers gravam o MP com nomes diferentes ('mercado_pago' vs
    // 'mercadopago') — canoniza para as séries somarem no mesmo gateway.
    const canonGw = (g) => {
      const s = String(g || 'outros').toLowerCase();
      if (s === 'mercadopago' || s === 'mercado_pago' || s === 'mp') return 'mercado_pago';
      if (s === 'pagarme' || s === 'pagar_me') return 'pagarme';
      return s;
    };

    // byDay[dia][gateway] = ganho do Turiva naquele dia, naquele gateway.
    const byDay = {};
    const gwTotal = {};
    const add = (d, gw, v) => {
      if (!d || (fora && (d < since || d >= fora))) return;
      (byDay[d] ||= {});
      byDay[d][gw] = (byDay[d][gw] || 0) + v;
      gwTotal[gw] = (gwTotal[gw] || 0) + v;
    };

    // Mapa reserva → gateway (para os afiliados, que não têm pagamento junto).
    const gwByBooking = {};
    for (const row of data || []) {
      const g = row.payments?.gateway_name;
      if (g && row.booking_id) gwByBooking[row.booking_id] = canonGw(g);
    }

    for (const row of data || []) {
      const d   = row.effective_date ? diaDoLancamento(row) : diaDoLancamento({ ...row, effective_date: String(row.created_at || '').slice(0, 10) });
      const gw  = canonGw(row.payments?.gateway_name) || gwByBooking[row.booking_id] || 'outros';
      const amt = Number(row.amount) || 0;
      // Comissão SOMA (entra para o Turiva); taxa de gateway SUBTRAI.
      if (row.entry_type === 'commission_platform') add(d, gw, amt);
      else if (row.entry_type === 'gateway_fee')     add(d, gw, -amt);
    }

    // Comissão de afiliados (tabela `commissions`, fora do razão): SUBTRAI do
    // ganho, no gateway da reserva. Canceladas ficam de fora.
    try {
      const { data: afRows } = await supabase
        .from('commissions')
        .select('booking_id, commission_amount, created_at')
        .not('affiliate_id', 'is', null)
        .neq('payout_status', 'cancelled')
        .gte('created_at', since);
      for (const r of afRows || []) {
        const gw = gwByBooking[r.booking_id] || 'outros';
        add(diaDoLancamento({ ...r, effective_date: String(r.created_at || '').slice(0, 10) }), gw, -(Number(r.commission_amount) || 0));
      }
    } catch (e) {
      console.error('[financial-daily] afiliados falhou (ignorado):', e?.message);
    }

    // Estacionamento: comissão da plataforma por dia E por gateway. Best-effort.
    try {
      const { parkingDiarioPorGateway } = await import('../services/parking/financial.js');
      const pk = await parkingDiarioPorGateway({ since });
      for (const [d, porGw] of Object.entries(pk)) {
        for (const [g, v] of Object.entries(porGw)) add(d, canonGw(g), v.comissaoC / 100);
      }
    } catch (e) {
      console.error('[financial-daily] estacionamento falhou (ignorado):', e?.message);
    }

    // Mensalidades das agências, na data em que foram pagas (sem a taxa do Pix).
    try {
      const m = await mensalidadesDoPeriodo({ de: `${since}T03:00:00.000Z`, ate: doMes?.ate });
      for (const p of m.pagamentos) add(diaDoLancamento({ created_at: p.data, effective_date: String(p.data).slice(0, 10) }), 'mensalidade', p.valor - p.taxa);
    } catch (e) {
      console.error('[financial-daily] mensalidades falhou (ignorado):', e?.message);
    }

    const round2 = (v) => Math.round(v * 100) / 100;
    const gwKeys = Object.keys(gwTotal);
    // Cada ponto traz TODOS os gateways (0 onde não houve), para o gráfico
    // desenhar as séries sem buracos.
    const series = Object.entries(byDay)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, porGw]) => {
        const o = { date };
        for (const k of gwKeys) o[k] = round2(porGw[k] || 0);
        return o;
      });
    const gateways = gwKeys
      .map((k) => ({ key: k, label: GW_LABELS[k] || k, total: round2(gwTotal[k] || 0) }))
      .sort((a, b) => b.total - a.total);

    res.json({ series, gateways });
  } catch (err) { next(err); }
});

// ── GET /api/admin/financial-bookings ──────────────────
// Planilha por RESERVA: cada linha é uma reserva que passou pela plataforma no
// período, com o bruto pago pelo cliente, a comissão e o que FICA PARA O TURIVA
// (comissão − taxa de gateway − afiliados daquela reserva). É o detalhamento que
// fecha com o "Ganho do Turiva". O estacionamento NÃO entra aqui — não é uma
// reserva com operador —, só no ganho total do topo.
router.get('/financial-bookings', requireAdmin, async (req, res, next) => {
  try {
    const { de, ate } = intervalo(req.query);

    // Embed simples de bookings (comprovadamente ok). O nome do operador vem
    // num SELECT à parte para evitar embed aninhado users←bookings←ledger.
    // `payments` embed: o lançamento aponta para o pagamento APROVADO (payment_id),
    // então dá a forma de pagamento (PIX/cartão) e a data do pagamento da reserva.
    const doRazao = await lerRazao({ de, ate, tipos: ['booking_gross', 'commission_platform', 'gateway_fee'],
      campos: 'booking_id, entry_type, amount, direction, created_at, payments ( payment_method, paid_at ), bookings ( booking_code, operator_id, service_type, service_id, created_at )' });
    // Lista incompleta não pode virar planilha do contador: falhou, a tela pede de novo.
    const data = [...doRazao, ...await razaoSinal({ desde: de, ate, aoFalhar: (e) => { throw e; } })];

    const rows = new Map(); // booking_id → acumulado da reserva
    for (const r of data || []) {
      const bid = r.booking_id;
      if (!bid) continue;
      if (!rows.has(bid)) {
        rows.set(bid, {
          booking_id:   bid,
          booking_code: r.bookings?.booking_code || '—',
          operator_id:  r.bookings?.operator_id || null,
          service_type: r.bookings?.service_type || null,
          service_id:   r.bookings?.service_id || null,
          created_at:   r.bookings?.created_at || r.created_at,
          forma_pagamento: null, paid_at: null,
          bruto: 0, comissao: 0, gateway: 0, afiliado: 0, sinal: 0, saldo: 0,
        });
      }
      const row = rows.get(bid);
      if (!row.forma_pagamento && r.payments?.payment_method) row.forma_pagamento = r.payments.payment_method;
      if (!row.paid_at && r.payments?.paid_at)               row.paid_at         = r.payments.paid_at;
      const amt = Number(r.amount) || 0;
      if (r.entry_type === 'booking_gross'            && r.direction === 'inflow') {
        row.bruto += amt;
        if (r.sem_comissao) row.sem_comissao = true;
        if (r.do_sinal) row[r.presencial ? 'saldo' : 'sinal'] += amt;
      }
      else if (r.entry_type === 'commission_platform' && r.direction === 'outflow') row.comissao += amt;
      else if (r.entry_type === 'gateway_fee'         && r.direction === 'outflow') row.gateway  += amt;
    }

    // Operador (nome, tipo e foto) num SELECT por id, depois um mapa.
    const opIds = [...new Set([...rows.values()].map((r) => r.operator_id).filter(Boolean))];
    const opById = new Map();
    if (opIds.length) {
      const { data: us } = await supabase.from('users').select('id, full_name, user_type, profile_photo_url').in('id', opIds);
      for (const u of us || []) opById.set(u.id, u);
    }

    // Afiliados por reserva (tabela `commissions`, canceladas fora). Reduz o
    // que fica para o Turiva naquela reserva.
    for (const a of await afiliadosDoPeriodo({ de, ate })) {
      const row = rows.get(a.booking_id);
      if (row) row.afiliado += Number(a.commission_amount) || 0;
    }

    // Quais foram vendidas dentro da loja da própria agência.
    const daLoja = await vendasDaLoja([...rows.values()].map((r) => ({ id: r.booking_id, service_id: r.service_id, operator_id: r.operator_id })));

    const round2 = (v) => Math.round(v * 100) / 100;
    const METODO = { pix: 'PIX', credit_card: 'Crédito', debit_card: 'Débito', externo: 'WhatsApp' };
    const list = [...rows.values()]
      .map((r) => {
        const op = opById.get(r.operator_id);
        return {
          booking_id:         r.booking_id,
          booking_code:       r.booking_code,
          operator_id:        r.operator_id,
          da_loja:            daLoja.has(r.booking_id),
          operador:           op?.full_name || '—',
          operador_user_type: op?.user_type || null,
          operador_photo:     op?.profile_photo_url || null,
          service_type:       r.service_type,
          forma_pagamento:    METODO[r.forma_pagamento] || r.forma_pagamento || '—',
          data:               r.paid_at || r.created_at,
          bruto:              round2(r.bruto),
          sinal:              round2(r.sinal),   // pago pelo app; o resto (saldo) é no embarque
          saldo:              round2(r.saldo),
          comissao:           round2(r.comissao),
          taxa:               round2(r.gateway),
          afiliado:           round2(r.afiliado),
          sem_comissao:       r.sem_comissao === true,   // loja própria, plano Completo
          turiva:             round2(r.comissao - r.gateway - r.afiliado),
        };
      })
      .sort((a, b) => b.turiva - a.turiva || b.bruto - a.bruto);

    res.json(list);
  } catch (err) { next(err); }
});

// ── POST /api/admin/bookings/manual ───────────────────
// Cria reserva manual (walk-in, telefone, WhatsApp)
// ── GET /api/admin/bookings ────────────────────────────
router.get('/bookings', requireAdmin, async (req, res, next) => {
  try {
    const { page = 1, limit = 30, search, status, service_type, date_from, date_to } = req.query;
    const offset = (Number(page) - 1) * Number(limit);

    let query = supabase
      .from('bookings')
      // Sem comentário dentro da string: isto vira a lista de colunas do
      // PostgREST, não SQL. `payments` é embed — uma reserva pode ter várias
      // tentativas, e o método que interessa é o da que foi APROVADA.
      .select(`
        id, booking_code, service_type, service_id, booking_mode, service_date, service_time,
        people_count, total_amount, status_commercial, status_operational, payment_status, created_at,
        user_id, operator_id, region_id, order_group_id, source_channel, origin_text, destination_text,
        payments ( payment_method, status, paid_at, created_at )
      `, { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(offset, offset + Number(limit) - 1);

    // Os filtros que NÃO são status ficam separados: as abas contam quantas
    // reservas há em cada status dentro do recorte atual (tipo, período, busca),
    // e para isso a contagem não pode levar o próprio status junto.
    // Limpeza visual solicitada no painel: somente estas onze reservas de teste.
    // O financeiro e as consultas operacionais não usam este filtro.
    const reservasTesteArquivadas = [...new Set([
      ...ARQUIVO_TESTE_CODIGOS,
      'GJ-2026-000015',
      'GJCOY8UY',
      'QA-3b2d4a80-T',
      'QA-3b2d4a80-A',
      'QA-3b2d4a80-B',
      'GJ04DA019647FA4D85',
      'GJ243C18E0C3CE4540',
      'GJTYY25O',
      'GJFJXHJ7',
      'GJF8ESKP',
      'GJZY3H95',
      'GJ-2026-000025',
    ])];
    const semStatus = (q) => {
      // Busca exata do código arquivado mantém o registro localizável no Admin.
      if (!reservasTesteArquivadas.includes(String(search || '').trim().toUpperCase())) {
        q = q.not('booking_code', 'in', `(${reservasTesteArquivadas.join(',')})`);
      }
      if (service_type) q = q.eq('service_type', service_type);
      if (date_from)    q = q.gte('service_date', date_from);
      if (date_to)      q = q.lte('service_date', date_to);
      // `%` e `_` são curingas do ILIKE; um código de reserva não os contém.
      if (search)       q = q.ilike('booking_code', `%${String(search).replace(/[%_\\]/g, '')}%`);
      return q;
    };

    query = semStatus(query);
    if (status) query = query.eq('status_commercial', status);

    // `awaiting_acceptance` entrou no enum na migration 035 e ficou de fora do
    // filtro da tela — não dava para listar a fila de aceite, que é justamente
    // a que precisa de ação.
    const STATUS = ['awaiting_acceptance', 'awaiting_payment', 'paid',
                    'cancelled', 'payment_failed', 'refunded', 'draft'];
    const contar = (st) => semStatus(
      supabase.from('bookings').select('id', { count: 'exact', head: true })
    ).eq('status_commercial', st);

    const [principal, ...contagens] = await Promise.all([
      query,
      ...STATUS.map(contar),
      semStatus(supabase.from('bookings').select('id', { count: 'exact', head: true })),
    ]);
    // Filtro "Aluguel" num banco que ainda não tem esse tipo: lista vazia, não erro.
    if (principal.error?.code === '22P02' && service_type === 'rental') return res.json({ data: [], total: 0, counts: { todos: 0 }, page: Number(page) });
    const { data, error, count } = principal;
    if (error) throw error;

    const counts = { todos: contagens[STATUS.length]?.count || 0 };
    STATUS.forEach((st, i) => { counts[st] = contagens[i]?.count || 0; });

    // Sem embed por FK (frágil) — busca clientes à parte e junta em memória.
    const userIds = [...new Set((data || []).map((b) => b.user_id).filter(Boolean))];
    let byId = new Map();
    if (userIds.length > 0) {
      const { data: users, error: uErr } = await supabase
        .from('users').select('id, full_name, phone, email').in('id', userIds);
      if (uErr) throw uErr;
      byId = new Map((users || []).map((u) => [u.id, u]));
    }
    // ── Qual serviço, de que categoria, e se veio num combo ──────────────
    // `service_id` não tem FK (aponta para tours OU transfer_routes conforme o
    // tipo), então o join é feito aqui, em duas consultas em lote.
    const linhas = data || [];

    // ── Forma de recebimento, por reserva ───────────────────────────────────
    // Uma reserva pode ter VÁRIAS tentativas de pagamento (a GJO7NHT5 tem cinco:
    // quatro manuais e uma no Mercado Pago). O que interessa é o método da que
    // foi APROVADA — as outras são tentativas que não viraram dinheiro.
    //
    // Sem aprovada, mostra a mais recente e marca como não confirmada: é útil
    // saber que o cliente TENTOU pagar no cartão e não passou.
    for (const b of linhas) {
      const tentativas = Array.isArray(b.payments) ? b.payments : [];
      const aprovada = tentativas.find((p) => p.status === 'approved');
      const recente  = [...tentativas].sort((a, c) =>
        String(c.paid_at || c.created_at || '').localeCompare(String(a.paid_at || a.created_at || '')))[0];
      const escolhida = aprovada || recente || null;
      b.payment_method = escolhida?.payment_method || null;
      b.payment_confirmed = !!aprovada;
      delete b.payments;
    }
    // Reserva criada pelo Admin: dinheiro e transferência não são método do banco,
    // ficam no registro do pagamento.
    const manuais = linhas.filter((b) => b.source_channel === 'admin_manual' && b.payment_confirmed && !b.payment_method);
    if (manuais.length) {
      const { data: regs } = await supabase.from('payments')
        .select('booking_id, raw_response_json').eq('gateway_name', 'manual').in('booking_id', manuais.map((b) => b.id));
      const formas = new Map((regs || []).map((p) => [p.booking_id, p.raw_response_json?.forma]));
      for (const b of manuais) b.payment_method = formas.get(b.id) || null;
    }

    const idsTour  = [...new Set(linhas.filter((b) => b.service_type === 'tour')
                                       .map((b) => b.service_id).filter(Boolean))];
    const idsRota  = [...new Set(linhas.filter((b) => b.service_type === 'transfer')
                                       .map((b) => b.service_id).filter(Boolean))];

    // Reservas criadas juntas pelo carrinho compartilham `order_group_id`
    // (migration 050). Sozinha no grupo — ou sem grupo — é solo; com companhia,
    // é combo. Contar as do grupo INTEIRO, não as desta página: o combo pode
    // estar dividido entre duas páginas da listagem.
    const grupos = [...new Set(linhas.map((b) => b.order_group_id).filter(Boolean))];

    const [rTours, rRotas, rGrupos] = await Promise.all([
      idsTour.length
        ? supabase.from('tours').select('id, name, categories ( name, modal )').in('id', idsTour)
        : Promise.resolve({ data: [] }),
      idsRota.length
        ? supabase.from('transfer_routes')
            .select('id, origin_name, destination_name, transfers ( name, modal )').in('id', idsRota)
        : Promise.resolve({ data: [] }),
      grupos.length
        ? supabase.from('bookings').select('id, order_group_id').in('order_group_id', grupos)
        : Promise.resolve({ data: [] }),
    ]);

    const porTour = new Map((rTours.data || []).map((t) => [t.id, t]));
    const cotados = await nomesDasCotacoesDePasseio(supabase, idsTour.filter((id) => !porTour.has(id)));
    const porRota = new Map((rRotas.data || []).map((r) => [r.id, r]));
    const alugados = await nomesDosAlugueis(supabase, linhas);
    const tamanhoDoGrupo = new Map();
    for (const b of rGrupos.data || []) {
      tamanhoDoGrupo.set(b.order_group_id, (tamanhoDoGrupo.get(b.order_group_id) || 0) + 1);
    }

    const enriched = linhas.map((b) => {
      const t = b.service_type === 'tour' ? porTour.get(b.service_id) : null;
      const r = b.service_type === 'tour' ? null : porRota.get(b.service_id);
      const noGrupo = b.order_group_id ? (tamanhoDoGrupo.get(b.order_group_id) || 1) : 1;
      return {
        ...b,
        users: byId.get(b.user_id) || null,
        service_name: t?.name || cotados.get(b.service_id) || alugados.get(b.service_id)?.nome
          || (r ? `${r.origin_name} → ${r.destination_name}` : null)
          || (b.service_type === 'transfer' ? [b.origin_text, b.destination_text].filter(Boolean).join(' → ') || null : null),
        // Passeio tem categoria própria; no translado, o "tipo de translado"
        // (`transfers.name`) cumpre o mesmo papel de agrupador.
        category_name: t?.categories?.name || r?.transfers?.name || null,
        modal:         t?.categories?.modal || r?.transfers?.modal || null,
        combo:         noGrupo > 1,
        combo_total:   noGrupo,
      };
    });

    await anexarPeriodoDoAluguel(supabase, enriched);
    res.json({ data: enriched, total: count || 0, counts, page: Number(page) });
  } catch (err) { next(err); }
});

router.post('/bookings/manual', requireAdmin, async (req, res, next) => {
  try {
    const { onPaymentApproved } = await import('./payments.js');
    res.status(201).json(await criarReservaManual(supabase, { corpo: req.body, admin: req.user, aprovar: onPaymentApproved }));
  } catch (err) { responderErroManual(err, res, next); }
});

// ── Helpers ────────────────────────────────────────────
function sum(rows, entryType, direction) {
  return rows
    .filter(r => r.entry_type === entryType && r.direction === direction)
    .reduce((s, r) => s + Number(r.amount), 0);
}
// ── GET /api/admin/payments/audit ─────────────────────
// Auditoria de uma tentativa de pagamento: junta o que o banco tem com o que o
// Mercado Pago diz, e responde as perguntas que se faz depois de uma recusa —
// quantas linhas existem para a transação, qual foi o status_detail real, se o
// webhook chegou, se houve efeito duplicado.
//
// Existe porque, sem ela, auditar exigia abrir o Supabase, o painel do MP e o
// log do Render em três abas e cruzar à mão. Só leitura: não cobra, não
// reprocessa, não altera nada.
//
// Uso: /api/admin/payments/audit?booking_code=GJ0CJF00
//      /api/admin/payments/audit?payment_id=<uuid interno>
//      /api/admin/payments/audit?mp_id=<id da cobrança no MP>
router.get('/payments/audit', requireAdmin, async (req, res, next) => {
  try {
    const { booking_code, payment_id, mp_id } = req.query;

    let q = supabase
      .from('payments')
      .select('id, booking_id, gateway_name, gateway_transaction_id, payment_method, status, ' +
              'amount_gross, installments, card_brand, card_last_four, gateway_fee_pct, ' +
              'split_operator_id, split_application_fee, ledger_created, paid_at, created_at, ' +
              'bookings(booking_code, operator_id, status_commercial, status_operational, total_amount)')
      .order('created_at', { ascending: false })
      .limit(10);

    if (payment_id)   q = q.eq('id', payment_id);
    else if (mp_id)   q = q.eq('gateway_transaction_id', String(mp_id));

    let { data: linhas, error } = await q;
    if (error) throw error;

    if (booking_code) {
      linhas = (linhas || []).filter((p) => p.bookings?.booking_code === booking_code);
      if (!linhas.length) {
        const { data: bk } = await supabase
          .from('bookings').select('id').eq('booking_code', booking_code).maybeSingle();
        if (bk) {
          const r = await supabase
            .from('payments')
            .select('id, booking_id, gateway_name, gateway_transaction_id, payment_method, status, ' +
                    'amount_gross, installments, card_brand, card_last_four, gateway_fee_pct, ' +
                    'split_operator_id, split_application_fee, ledger_created, paid_at, created_at, ' +
                    'bookings(booking_code, operator_id, status_commercial, status_operational, total_amount)')
            .eq('booking_id', bk.id)
            .order('created_at', { ascending: false });
          linhas = r.data || [];
        }
      }
    }

    // Recusa no Checkout Pro pode não ter linha local: a cobrança nasce lá e o
    // webhook só liga as pontas quando ela avança. Sem este caminho, auditar
    // uma recusa exigia abrir o painel do Mercado Pago — justamente o que este
    // endpoint existe para evitar. Com o número da operação em mãos, pergunta
    // direto ao gateway.
    if (!linhas?.length) {
      if (mp_id) {
        try {
          const { getMpPaymentAudit } = await import('../services/mercadoPago.js');
          const soNoGateway = await getMpPaymentAudit(String(mp_id), null);
          if (soNoGateway) {
            return res.json({
              pagamento: null,
              banco: {
                registros_para_esta_transacao: 0,
                duplicidade: 'não — esta cobrança não tem linha local',
                observacao: 'A cobrança existe no Mercado Pago e NÃO foi gravada aqui. ' +
                  'Normal numa recusa do Checkout Pro: a reserva segue aguardando pagamento.',
              },
              mercado_pago: soNoGateway,
              webhook: { eventos_recebidos: 0, eventos: [] },
              tentativas: [],
            });
          }
        } catch (e) {
          return res.status(502).json({ error: `Cobrança não encontrada aqui nem no Mercado Pago: ${e.message}` });
        }
      }
      return res.status(404).json({ error: 'Nenhum pagamento encontrado para o filtro informado' });
    }

    const alvo = linhas[0];

    // Quantas linhas existem para ESTA transação — a pergunta que o erro de
    // unicidade levantou. O esperado é exatamente 1.
    let registrosDaTransacao = null;
    if (alvo.gateway_transaction_id) {
      const { count } = await supabase
        .from('payments')
        .select('id', { count: 'exact', head: true })
        .eq('gateway_transaction_id', alvo.gateway_transaction_id);
      registrosDaTransacao = count;
    }

    // Webhooks recebidos para este pagamento.
    const { data: eventos } = await supabase
      .from('payment_events')
      .select('id, event_name, processing_status, created_at')
      .eq('payment_id', alvo.id)
      .order('created_at', { ascending: false })
      .limit(20);

    // A verdade sobre a cobrança vem do Mercado Pago, não da nossa linha.
    let mp = null, mpErro = null;
    if (alvo.gateway_name === 'mercado_pago' && alvo.gateway_transaction_id
        && !String(alvo.gateway_transaction_id).startsWith('TEST-')) {
      try {
        const { getMpPaymentAudit } = await import('../services/mercadoPago.js');
        const { getOperatorMp } = await import('./payments.js');
        const opMp = await getOperatorMp(alvo.bookings?.operator_id);
        mp = await getMpPaymentAudit(alvo.gateway_transaction_id, opMp?.token);
      } catch (e) { mpErro = e.message; }
    }

    // Tentativas anteriores da mesma reserva: antifraude do MP reage a
    // repetição de valor/pagador, e é isso que se quer enxergar aqui.
    const { data: irmas } = await supabase
      .from('payments')
      .select('id, gateway_transaction_id, status, amount_gross, created_at')
      .eq('booking_id', alvo.booking_id)
      .order('created_at', { ascending: false })
      .limit(20);

    res.json({
      pagamento: {
        payment_id_interno:     alvo.id,
        booking_id:             alvo.booking_id,
        booking_code:           alvo.bookings?.booking_code || null,
        gateway:                alvo.gateway_name,
        gateway_transaction_id: alvo.gateway_transaction_id,
        payment_method:         alvo.payment_method,
        status_no_banco:        alvo.status,
        amount_gross:           alvo.amount_gross,
        installments:           alvo.installments,
        cartao:                 alvo.card_brand ? `${alvo.card_brand} ****${alvo.card_last_four || '????'}` : null,
        ledger_created:         alvo.ledger_created,
        paid_at:                alvo.paid_at,
        created_at:             alvo.created_at,
      },
      banco: {
        registros_para_esta_transacao: registrosDaTransacao,
        duplicidade: registrosDaTransacao == null ? 'sem id de gateway'
          : registrosDaTransacao === 1 ? 'não — exatamente 1 registro'
          : `SIM — ${registrosDaTransacao} registros`,
        tentativas_desta_reserva: (irmas || []).length,
      },
      mercado_pago: mp || { erro: mpErro || 'não consultado (pagamento fora do MP)' },
      split: {
        aplicado:        alvo.split_operator_id ? 'sim' : 'não',
        operador_id:     alvo.split_operator_id || null,
        application_fee: alvo.split_application_fee ?? null,
        // Confere o que foi de fato cobrado como comissão contra o valor bruto.
        pct_efetivo: (alvo.split_application_fee != null && Number(alvo.amount_gross) > 0)
          ? Math.round((Number(alvo.split_application_fee) / Number(alvo.amount_gross)) * 10000) / 100
          : null,
      },
      webhook: {
        eventos_recebidos: (eventos || []).length,
        eventos: eventos || [],
      },
      tentativas: irmas || [],
    });
  } catch (err) { next(err); }
});

export default router;
