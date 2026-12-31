import { ocultarContatoTexto } from '../services/contatoCotacao.js';
import { semReservasTeste, reservaTesteArquivada, bloquearOperacaoTesteArquivado } from '../services/arquivoTeste20261226.js';
import { fechamentosWhatsapp } from '../services/fechamentoWhatsappOs.js';
import { scopedAgendaRows, getScopedAgendaOperator } from '../services/sharedTourAgendaRouting.js';
import { comVeiculosPedidos } from '../services/veiculosDoPedido.js'
/**
 * /api/operator — Perfil e preferências de serviço do operador/operador
 * GET   /api/operator/profile               — dados pessoais + conta de recebimento
 * PATCH /api/operator/profile               — atualiza dados pessoais + conta
 * GET   /api/operator/preferences           — lista preferências de serviço
 * PUT   /api/operator/preferences/:type/:id — ativa ou desativa um serviço
 */
import { requireIndependentReceiving } from '../middleware/independentReceiving.js';
import { empresaDoOperador } from '../lib/vinculoEmpresa.js';
import { garantirSlugParceiro } from '../services/partnerSlug.js';
import { lojaSchema, lerLoja, lojaPublica, emMontagem, detalhesVitrine, faltaNaLoja, CONTA_SEM_LOJA, SINAL_NO_COMPLETO, SINAL_PADRAO, juntarSinal } from '../lib/lojaAgencia.js';
import { operatorMensalidade } from './mensalidade.js';
import { pedidosLiberados, foraDaLoja, nadaNaLoja, passeiosDaLoja, contarRotasLoja, rotasDaAgencia, resultadosDaLoja, sinalLiberado, vendasSemComissao } from '../services/lojaPedidos.js';
import { sinalLivre, sinalNaLoja, sinalPadraoDe } from '../services/sinal.js';
import { agenciaBloqueada, noCompleto, semBloqueadas, semCotacao } from '../services/mensalidade.js';
import { comColegas, comVendedor, dasCidades, executorDaAgencia, quemChegouAntes, registrarAtendimento, soNasCidades } from '../services/vendedores.js';
import vendedoresRouter from './vendedores.js';
import cooperativaRouter from './cooperativa.js';
import { naFila } from '../middleware/naFila.js';
import { comFila, executoresDaFila } from '../services/cooperativa.js';
import externalBookings from './externalBookings.js';
import { operatorServices } from './agencyServices.js';
import { catalogoPronto, diasFechados } from '../services/catalogoAgencia.js';
import { prioridadeLonga, reservadaParaOutra, servicosDoOperador, soPara } from '../services/prioridadeAgencia.js';
import { comecarPelaEscolha, nuncaTrabalhou, preferenciasDa, regrasDasAgencias, tipoBloqueado } from '../services/escolhas.js';
import { TIPO_BLOQUEADO, telasDaLoja } from '../lib/tiposLiberados.js';
import { esquecerExclusivos, meiosExclusivos, modaisDesligados } from '../services/modalidades.js';
import { PEDIDO_COM_DESLIGADO, SERVICO_DESLIGADO, reservasDesligadas } from '../services/servicoDesligado.js';
import { hojeFortaleza } from '../lib/mensalidade.js';
import { donoDoNumeroNovo, NUMERO_DE_OUTRA_CONTA } from '../services/numeroEmUso.js';
import { entraPeloDocumento } from '../services/acessoOperador.js';
import { normalizeToE164 } from '../lib/phone.js';
import { catalogoDaAgencia } from './agencyCatalog.js';
import { aceitarSeAluguel, aluguelDaAgencia } from './aluguel.js';
import { duracao } from '../lib/aluguel.js';
import { alugueisDaAgencia, pedidosDaAgencia } from '../services/aluguel.js';
import { ehAluguel, nomeDoTipo } from '../lib/tipoServico.js';
import { precosDaAgencia } from './agencyPrices.js';
import pdvRouter from './pdv.js';
import { Router } from 'express';
import { z }      from 'zod';
import dayjs      from 'dayjs';
import { hojeJeri } from '../services/bookingExpiry.js';
import { iniciosDoPeriodo, diaDoLancamento } from '../services/periodos.js';
import { supabase } from '../supabase.js';
import { authenticate, requireOperator } from '../middleware/auth.js';
import { notifyUser } from '../services/notify.js';
import { jaCreditado } from '../services/settlement.js';
import { fracaoDoPix, paginas, porIds, razaoSinal, reservasDeSinal, GW_LABELS } from '../services/razaoSinal.js';
import { recebidosDiretos } from '../services/recebimentoDireto.js';
import {
  notifyAdminExpiredBooking, notifyClientBookingAccepted,
  notifyClientRideStarted, notifyClientRideCompleted, notifyClientReviewRequest,
  notifyDriverRideStarted,
} from '../services/whatsapp.js';
import { isBookingLegsEngineEnabled } from '../services/featureFlags.js';
import { validarLocais } from '../services/locaisServico.js';
import { esquecerRegioesComServico } from '../services/regioesComServico.js';
import { regioesDaAgencia as coberturaDaAgencia, servicoNaRegiao, REGIAO_FORA, servicoNoEstado, servicosNoEstado, ESTADO_FORA, regiaoDaLinha } from '../services/regionScope.js';
import { cidadesDasAgencias } from '../services/cidadeDaAgencia.js';
import { VEICULO_DESLIGADO, operatorMayAcceptBookingsInRegions, reservasSemVeiculo } from '../services/fleet.js';
import { isMarketplaceConfigured } from '../services/mercadoPago.js';
import { validateUsername } from '../lib/username.js'; // eslint-disable-line no-unused-vars
import { ensurePaymentDeadlineAndNotify } from '../services/legFlow.js';

// Porteiro do Mercado Pago (desativado): os repasses a operadores e motoristas
// são MANUAIS (decisão de produto). Não há split automático, então o operador
// não precisa conectar nada para aceitar corridas — este porteiro nunca bloqueia.
// Mantido como função para não mexer nos pontos de chamada; se um dia o split
// automático voltar, a lógica antiga está no histórico do git.
async function mpGate(_operatorId) {
  return null;
}

// DESATIVADO (a pedido): o operador pode aceitar novas solicitações mesmo com
// uma reserva "aguardando pagamento". O cliente às vezes demora a pagar e isso
// travava o operador de pegar outros serviços. Mantido como no-op para poder
// reativar depois (basta restaurar a checagem comentada abaixo).
async function pagamentoPendenteGate(_operatorId) {
  return null;
  /* Reativar assim:
  const { data } = await supabase
    .from('bookings').select('booking_code').eq('operator_id', _operatorId)
    .in('status_commercial', ['awaiting_payment', 'payment_failed']).limit(1);
  const pend = data?.[0];
  return pend ? `Você tem a reserva ${pend.booking_code} aguardando o pagamento do cliente. Conclua ou aguarde o pagamento antes de aceitar uma nova solicitação.` : null;
  */
}

// Rótulo amigável do serviço para o texto da notificação
const serviceLabel = nomeDoTipo;

// Traduz o `status` cru do recebedor Pagar.me para o que a tela precisa saber:
// a conta está apta a receber com split, ou está em análise, recusada, ou
// suspensa. 'active' é o único estado que recebe. Um status desconhecido é
// tratado como análise (conservador): melhor pedir para aguardar do que
// afirmar que está apto sem certeza.
function mapSituacaoRecebedor(status) {
  switch (String(status || '').toLowerCase()) {
    case 'active':                        return 'apto';
    case 'refused':                       return 'recusado';
    case 'suspended':
    case 'blocked':
    case 'inactive':                      return 'suspenso';
    case 'registration':
    case 'affiliation':
    case '':                              return 'analise';
    default:                              return 'analise';
  }
}

const PROFILE_FIELDS = `
  id, full_name, username, email, phone, document_type, document_number, birth_date,
  user_type, profile_photo_url, address, cep, partner_slug,
  pix_key_type, pix_key,
  bank_name, bank_agency, bank_account_number, bank_account_type, bank_document,
  gateway_recipient_id
`.trim();

// KYC do recebedor (register_information do Pagar.me). Guardado como JSONB em
// users.recipient_kyc. Esquema permissivo (campos opcionais): a exigência do que
// é obrigatório por tipo acontece no createRecipient, com mensagem acionável.
const kycAddressSchema = z.object({
  street:       z.string().max(200).optional().nullable(),
  number:       z.string().max(20).optional().nullable(),
  complement:   z.string().max(100).optional().nullable(),
  neighborhood: z.string().max(120).optional().nullable(),
  city:         z.string().max(120).optional().nullable(),
  state:        z.string().max(2).optional().nullable(),
  zip:          z.string().max(9).optional().nullable(),
  reference:    z.string().max(200).optional().nullable(),
}).partial();
const kycPhoneSchema = z.object({
  ddd:    z.string().max(3).optional().nullable(),
  number: z.string().max(12).optional().nullable(),
}).partial();
const kycPersonSchema = z.object({
  name:                    z.string().max(200).optional().nullable(),
  document:                z.string().max(20).optional().nullable(),
  email:                   z.string().max(200).optional().nullable(),
  birthdate:               z.string().max(10).optional().nullable(),
  mother_name:             z.string().max(200).optional().nullable(),
  monthly_income:          z.union([z.number(), z.string()]).optional().nullable(),
  professional_occupation: z.string().max(120).optional().nullable(),
  phone:                   kycPhoneSchema.optional().nullable(),
  address:                 kycAddressSchema.optional().nullable(),
}).partial();
const recipientKycSchema = z.object({
  kind:                    z.enum(['individual', 'company']).optional().nullable(),
  mother_name:             z.string().max(200).optional().nullable(),
  monthly_income:          z.union([z.number(), z.string()]).optional().nullable(),
  professional_occupation: z.string().max(120).optional().nullable(),
  birthdate:               z.string().max(10).optional().nullable(),
  phone:                   kycPhoneSchema.optional().nullable(),
  address:                 kycAddressSchema.optional().nullable(),
  company_name:            z.string().max(200).optional().nullable(),
  trading_name:            z.string().max(200).optional().nullable(),
  annual_revenue:          z.union([z.number(), z.string()]).optional().nullable(),
  founding_date:           z.string().max(10).optional().nullable(),
  partner:                 kycPersonSchema.optional().nullable(),
}).partial();

const profileSchema = z.object({
  full_name:           z.string().min(2).max(200).optional(),
  // E-mail é a credencial de login (ver PATCH /profile): sincronizado com o
  // Supabase Auth ao mudar. Sem .nullable() de propósito — não pode ficar vazio.
  email:               z.string().email().max(200).optional(),
  username:            z.string().max(30).optional().nullable(),
  phone:               z.string().min(10).max(30).optional().nullable(),
  document_type:       z.enum(['cpf', 'cnpj', 'passport', 'rg', 'cnh', 'other']).optional().nullable(),
  document_number:     z.string().max(30).optional().nullable(),
  birth_date:          z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  address:             z.string().max(300).optional().nullable(),
  cep:                 z.string().max(9).optional().nullable(),
  pix_key_type:        z.enum(['cpf', 'cnpj', 'email', 'phone', 'random_key']).optional().nullable(),
  pix_key:             z.string().max(200).optional().nullable(),
  bank_name:           z.string().max(100).optional().nullable(),
  bank_agency:         z.string().max(20).optional().nullable(),
  bank_account_number: z.string().max(30).optional().nullable(),
  bank_account_type:   z.enum(['corrente', 'poupanca']).optional().nullable(),
  bank_document:       z.string().max(30).optional().nullable(),
  recipient_kyc:       recipientKycSchema.optional().nullable(),
});

import { canRunTransferFixture, isPrivateOperatorFixture } from '../services/homologationBookings.js';
import { createPrivateSharedTourRpcAcceptance, canAcceptPrivateSharedTour } from '../services/privateSharedTourAcceptance.js';
import { fleetCompletionErrors, managedTransferComplete } from '../services/transferFleetCompletion.js';
import { nomesDasCotacoesDePasseio, nomesDosAlugueis } from '../services/serviceDetails.js';

const router = Router();

// ── GET /api/operator/partners ─────────────────────────
// Público: operadores/operadores ativos (só nome + foto) para a vitrine
// de parceiros na home. Não expõe e-mail, telefone, documento nem dados
// bancários. Fica ANTES do middleware de auth de propósito.
router.get('/partners', async (_req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('users')
      .select('id, full_name, profile_photo_url, region_ids')
      .eq('user_type', 'operator')
      .eq('is_active', true)
      .order('full_name', { ascending: true })
      .limit(100);
    if (error) throw error;

    // Reputação real por coop (avaliações verificadas — migration 060). Se a
    // coluna ainda não existir, a vitrine segue sem estrelas.
    let agg = new Map();
    try {
      const { data: revs } = await supabase
        .from('reviews')
        .select('operator_id, rating')
        .eq('is_public', true)
        .not('operator_id', 'is', null);
      for (const r of revs || []) {
        const a = agg.get(r.operator_id) || { sum: 0, count: 0 };
        a.sum += r.rating; a.count += 1;
        agg.set(r.operator_id, a);
      }
    } catch { /* sem migration 060 — sem estrelas */ }

    // Agência com a mensalidade vencida sai da vitrine até regularizar.
    res.json((await semBloqueadas(data || [])).map((c) => {
      const a = agg.get(c.id);
      return {
        ...c,
        rating_average: a ? Math.round((a.sum / a.count) * 10) / 10 : null,
        rating_count:   a ? a.count : 0,
      };
    }));
  } catch (err) { next(err); }
});

// GET /api/operator/:id/public — perfil público do operador (aberto a todos)
router.get('/:id/public', async (req, res, next) => {
  try {
    let { data, error } = await supabase
      .from('users')
      .select('id, full_name, username, profile_photo_url, partner_slug, user_type, is_active')
      .eq('id', req.params.id)
      .eq('user_type', 'operator')
      .maybeSingle();
    if (error?.code === '42703') {
      ({ data, error } = await supabase
        .from('users')
        .select('id, full_name, profile_photo_url, partner_slug, user_type, is_active')
        .eq('id', req.params.id).eq('user_type', 'operator').maybeSingle());
    }
    if (error) throw error;
    if (!data || data.is_active === false) return res.status(404).json({ error: 'Operador não encontrado' });
    // Garante o @ do operador para o perfil público exibi-lo.
    if (!data.username) {
      try {
        const { garantirUsername } = await import('../services/usernameService.js');
        const gerado = await garantirUsername(data.id);
        if (gerado) data.username = gerado;
      } catch { /* melhor-esforço */ }
    }

    let rating_average = null, rating_count = 0;
    try {
      const { data: revs } = await supabase
        .from('reviews').select('rating').eq('is_public', true).eq('operator_id', data.id);
      if (revs?.length) {
        rating_count = revs.length;
        rating_average = Math.round((revs.reduce((s, r) => s + r.rating, 0) / revs.length) * 10) / 10;
      }
    } catch { /* sem migration de reviews */ }

    // Lojinha (lida à parte para tolerar as colunas ausentes: 015 / lojinha).
    let lojaRaw = null, capaRaw = null;
    const { data: ondeAtende } = await supabase.from('users').select('region_ids').eq('id', data.id).maybeSingle();
    {
      const { data: l, error: lErr } = await supabase.from('users').select('store_settings, cover_photo_url').eq('id', data.id).maybeSingle();
      if (!lErr && l) { lojaRaw = l.store_settings; capaRaw = l.cover_photo_url; }
    }
    const { tour_ids: ordem, destaque_ids: destaques, mostrar_precos: comPreco } = lerLoja(lojaRaw);

    // Loja e perfil mostram o mesmo: o que está ligado na tela Serviços. Falhou a
    // leitura das chaves, vale o catálogo todo; falhou a do catálogo, `null`.
    const [fora, { data: marcados }] = await Promise.all([
      foraDaLoja(data.id),
      // is_featured pode não existir ainda (migration 123): segue sem destaques.
      supabase.from('operator_service_preferences').select('entity_id')
        .eq('operator_id', data.id).eq('entity_type', 'tour').eq('is_active', true).eq('is_featured', true),
    ]);
    const daTuriva = await passeiosDaLoja(data.id, { ordem, fora }).then((l) => l.filter((t) => t.na_loja), () => null);
    // Loja sendo montada pela primeira vez: a prévia só mostra serviço depois da frota.
    const semFrotaAinda = emMontagem(lerLoja(lojaRaw));
    const destacados = new Set((marcados || []).map((p) => p.entity_id));

    // Mensalidade vencida: a loja não recebe pedido novo até o admin registrar o pagamento.
    const vencida = await agenciaBloqueada(data.id);
    const store = lojaPublica(vencida ? { ...lojaRaw, active: false } : lojaRaw, capaRaw);
    // Quem já reservou continua podendo falar com a agência. Loja desligada
    // pela própria agência não mostra contato.
    if (vencida && lojaRaw?.active) store.atendimento = lerLoja(lojaRaw).whatsapp || null;
    // Pedidos dentro da loja (passeio sob medida e translado), sem sair para o WhatsApp.
    store.pedidos_no_app = store.active && store.personalizada === true && await pedidosLiberados();
    // Loja personalizada: o catálogo oficial, menos o que a agência não faz
    // (tela Serviços). Sem a leitura, a loja mostra o catálogo todo.
    // Plano Essencial: só valores fixos, então nada "sob cotação" aparece.
    const comCotacao = !(await semCotacao(data.id));
    if (store.personalizada) {
      // O que o cliente paga para confirmar, já com a regra do plano.
      store.sinal_pct = await sinalNaLoja(data.id, lerLoja(lojaRaw));
      store.cotacao = comCotacao;
      // Cidades que ela atende: são as únicas que o cliente escolhe na loja.
      store.regioes = ondeAtende?.region_ids || [];
      store.vitrine_escolhida = !!daTuriva;
      if (fora) Object.assign(store, { veiculos_fora: fora.veiculos, rotas_fora: fora.rotas });
      // O que a própria agência criou: rotas dela e dias em que não atende.
      if (await catalogoPronto()) {
        const { data: rotas } = await supabase.from('transfer_routes').select('id').eq('owner_operator_id', data.id).eq('is_active', true);
        store.rotas_proprias = (rotas || []).map((r) => r.id).filter((id) => !fora?.doMeio.includes(id));
        store.dias_fechados = await diasFechados(data.id, hojeFortaleza());
      }
    }
    // O que a própria agência criou (e a Turiva aprovou) vem primeiro.
    const { data: proprios } = await supabase.from('tours').select('*').eq('owner_operator_id', data.id)
      .eq('approval_status', 'approved').eq('is_active', true).order('created_at', { ascending: false });
    const cartao = (t, price_from) => ({ id: t.id, name: t.name, slug: t.slug, cover_image_url: t.cover_image_url || null, price_from });
    const dela = (proprios || []).filter(t=>regiaoDaLinha(t).some(c=>ondeAtende?.region_ids?.includes(c))).filter((t) => (comCotacao || t.quote_only === false) && !fora?.doMeio.includes(t.id))
      .map((t) => ({ ...cartao(t, t.price_from_hint != null ? Number(t.price_from_hint) : null), own: true, quote_only: t.quote_only !== false, ...detalhesVitrine(t), regioes_exibicao:regiaoDaLinha(t).filter(c=>ondeAtende?.region_ids?.includes(c)) }));
    // No perfil (site oficial), o preço da Turiva; na loja, o que a agência definiu.
    const outros = (daTuriva || []).map((t) => ({ ...cartao(t, t.quote_only || t.fixo_na_loja ? null : t.shared_price_per_person || null), ...detalhesVitrine(t), regioes_exibicao:t.regioes_exibicao }));
    const naLoja = new Map((daTuriva || []).map((t) => [t.id, t.quote_only ? null : Number(t.preco_na_loja) || null]));
    const destaque = destaques ? new Set(destaques) : destacados;
    const store_services = (semFrotaAinda ? [] : [...dela, ...outros]).map((t) => ({ ...t, price_from: comPreco ? naLoja.get(t.id) ?? t.price_from : null, featured: destaque.has(t.id) }));
    // As telas da loja: só as do que ela presta, e em que cidades. Falhou a leitura de
    // uma lista, a tela dela aparece. O aluguel é um lugar só, em qualquer cidade.
    const rotasDela = await rotasDaAgencia(data.id).catch((e) => { console.error('[loja] translados:', e.message); return null; });
    const alugueis = await alugueisDaAgencia(data.id).catch((e) => { console.error('[loja] aluguel:', e.message); return []; });
    store.telas = telasDaLoja({ cidades: ondeAtende?.region_ids || [], bloqueados: fora?.bloqueados,
      passeios: semFrotaAinda || !daTuriva ? null : [...dela.map((d) => (proprios || []).find((t) => t.id === d.id)), ...daTuriva],
      rotas: semFrotaAinda || !rotasDela ? null : rotasDela.map((r) => ({...r.transfers,regioes_exibicao:r.regioes_exibicao})), alugueis });
    const store_alugueis = alugueis.map(({ id, nome, tipo, fotos, lugares, cambio, region_id, preco_hora, preco_dia }) => ({ id, nome, tipo, foto: fotos[0] || null, lugares, cambio, region_id, ...(comPreco ? { preco_hora, preco_dia } : {}) }));
    const store_translados = store.personalizada ? undefined : (semFrotaAinda ? [] : rotasDela || []).map((r) => ({ id: r.id, name: `${r.origin_name} → ${r.destination_name}`, cover_image_url: r.cover_image_url || null }));
    // No perfil, os destacados ("mais buscados") vêm antes. Com a mensalidade
    // vencida, o que é dela sai do ar.
    const services = [...(vencida ? [] : dela), ...outros].map((t) => ({ ...cartao(t, t.price_from), featured: destacados.has(t.id) }))
      .sort((a, b) => b.featured - a.featured);

    // Perfil no app (`?rotas=1`): também os translados que ela faz. A loja não
    // pede: lá a lista de rotas já vem recortada.
    const rotas = req.query.rotas === '1' ? rotasDela || [] : null;
    const cidade = (await cidadesDasAgencias([data.id], supabase).catch(() => new Map())).get(data.id) || null;

    res.json({
      id:                data.id,
      full_name:         data.full_name,
      cidade,
      ...(rotas ? { translados: rotas.filter((r) => !vencida || !r.owner_operator_id).map((r) => ({
        id: r.id, regioes: (r.regioes_exibicao || regiaoDaLinha(r.transfers)).filter((c) => ondeAtende?.region_ids?.includes(c)) })) } : {}),
      username:          data.username || null,
      profile_photo_url: data.profile_photo_url || null,
      partner_slug:      data.partner_slug || null,
      rating_average,
      rating_count,
      services,
      store,
      store_services,
      store_alugueis,
      store_translados,
    });
  } catch (err) { next(err); }
});

router.use(authenticate, requireOperator);
router.use(operatorMensalidade); // /mensalidade — situação, como pagar, "já paguei"
// Resultados do mês da loja: visitas, contatos, pedidos e reservas.
router.get('/loja/resultados', async (req, res, next) => {
  try { res.json(await resultadosDaLoja(req.user.id)); } catch (err) { next(err); }
});
router.use(externalBookings);   // /external-bookings — vendas fora da plataforma
router.use('/pdv', pdvRouter); // PDV da agência (vender, caixa, balanço, clientes)
router.use('/catalogo/precos', precosDaAgencia);
router.use('/catalogo', catalogoDaAgencia);
router.use('/aluguel', aluguelDaAgencia); // /aluguel — veículos que ela aluga, agenda, entrega e devolução
router.use(cooperativaRouter); // /fila e /cooperativa — a fila única dos motoristas
router.use(vendedoresRouter); // /vendedores — equipe, comissão e relatórios; /minhas-vendas — o do vendedor
router.use(operatorServices);   // /services — serviços próprios da agência (aprovação do admin)

// ── GET /api/operator/reviews ──────────────────────────
// Reputação DESTA operador: resumo (média, total, distribuição de estrelas)
// + as avaliações recebidas, com autor e serviço. operator_id = req.user.id
// (a coop só vê as próprias). Tolerante à migration 060 ausente.
router.get('/reviews', async (req, res, next) => {
  try {
    // 1) Avaliações de PASSEIO/TRANSLADO (tabela reviews).
    let rows = [];
    {
      const { data, error } = await supabase
        .from('reviews')
        .select('id, rating, comment_text, service_type, service_id, user_id, created_at')
        .eq('operator_id', req.user.id)
        .eq('is_public', true)
        .order('created_at', { ascending: false })
        .limit(100);
      // Sem migration 060 (coluna operator_id): segue só com o estacionamento.
      if (error && error.code !== '42703') throw error;
      rows = data || [];
    }

    // 2) Avaliações de ESTACIONAMENTO (parking_reviews dos pátios deste
    //    operador). Domínio separado no banco; aqui juntamos para a MESMA tela
    //    de Reputação — senão o operador de estacionamento nunca via nota.
    //    Tolerante à ausência das tabelas de estacionamento.
    let prows = [];
    try {
      const { data: lots } = await supabase
        .from('parking_lots').select('id, name').eq('owner_user_id', req.user.id);
      const lotIds = (lots || []).map((l) => l.id);
      if (lotIds.length) {
        const { data: pr } = await supabase
          .from('parking_reviews')
          .select('id, rating, comment, lot_id, user_id, created_at')
          .in('lot_id', lotIds)
          .order('created_at', { ascending: false })
          .limit(100);
        const lotName = new Map((lots || []).map((l) => [l.id, l.name]));
        prows = (pr || []).map((r) => ({ ...r, _lotName: lotName.get(r.lot_id) }));
      }
    } catch { /* estacionamento ausente → ignora */ }

    // 3) Enriquecimento em memória: autores (das duas fontes) + nome do serviço.
    const userIds  = [...new Set([...rows.map((r) => r.user_id), ...prows.map((r) => r.user_id)].filter(Boolean))];
    const tourIds  = [...new Set(rows.filter((r) => r.service_type === 'tour').map((r) => r.service_id))];
    const routeIds = [...new Set(rows.filter((r) => r.service_type === 'transfer').map((r) => r.service_id))];
    const [usersRes, toursRes, routesRes] = await Promise.all([
      userIds.length  ? supabase.from('users').select('id, full_name, profile_photo_url').in('id', userIds) : { data: [] },
      tourIds.length  ? supabase.from('tours').select('id, name').in('id', tourIds) : { data: [] },
      routeIds.length ? supabase.from('transfer_routes').select('id, origin_name, destination_name').in('id', routeIds) : { data: [] },
    ]);
    const userById  = new Map((usersRes.data  || []).map((u) => [u.id, u]));
    const tourById  = new Map((toursRes.data  || []).map((t) => [t.id, t]));
    const routeById = new Map((routesRes.data || []).map((r) => [r.id, r]));
    const alugados = await nomesDosAlugueis(supabase, rows);
    const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || 'Turista';

    const normTour = (r) => {
      const author = userById.get(r.user_id);
      const route  = routeById.get(r.service_id);
      return {
        id:           r.id,
        rating:       r.rating,
        comment:      r.comment_text,
        created_at:   r.created_at,
        service_type: r.service_type,
        service_name: r.service_type === 'rental' ? alugados.get(r.service_id)?.nome || 'Aluguel' : r.service_type === 'tour'
          ? (tourById.get(r.service_id)?.name || 'Passeio')
          : route ? `${route.origin_name} → ${route.destination_name}` : 'Translado',
        author_name:  firstName(author?.full_name),
        author_photo: author?.profile_photo_url || null,
      };
    };
    const normParking = (r) => {
      const author = userById.get(r.user_id);
      return {
        id:           r.id,
        rating:       r.rating,
        comment:      r.comment,
        created_at:   r.created_at,
        service_type: 'parking',
        service_name: r._lotName || 'Estacionamento',
        author_name:  firstName(author?.full_name),
        author_photo: author?.profile_photo_url || null,
      };
    };

    // 4) Mescla as duas fontes, ordena por data e limita.
    const merged = [...rows.map(normTour), ...prows.map(normParking)]
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
      .slice(0, 100);

    // 5) Resumo combinado: média, total e distribuição 1..5.
    const dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    let sum = 0;
    for (const r of merged) { dist[r.rating] = (dist[r.rating] || 0) + 1; sum += r.rating; }
    const summary = merged.length
      ? { rating_average: Math.round((sum / merged.length) * 10) / 10, rating_count: merged.length, distribution: dist }
      : emptyReviewSummary();

    res.json({ summary, reviews: merged });
  } catch (err) { next(err); }
});

function emptyReviewSummary() {
  return { rating_average: null, rating_count: 0, distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } };
}

// GET /api/operator/profile
// ── Lojinha da agência ─────────────────────────────────
// GET devolve a configuração + o slug do link; PUT salva (mescla com o que
// já existe). Ligar a loja exige WhatsApp: é por ele que o cliente pede cotação.
router.get('/store', async (req, res, next) => {
  try {
    // O endereço da loja é o @ da agência (turivabrasil.com/loja/<@>); sem @, o slug do link /c/.
    let { data, error } = await supabase.from('users').select('id, full_name, store_settings, partner_slug, cover_photo_url, username').eq('id', req.user.id).single();
    if (error?.code === '42703' && /username/.test(error.message || '')) ({ data, error } = await supabase.from('users').select('id, full_name, store_settings, partner_slug, cover_photo_url').eq('id', req.user.id).single());
    if (error?.code === '42703') return res.json({ available: false, store: lerLoja(null) });
    if (error) throw error;
    // Agência nova pode chegar aqui sem @ ou sem o código do link: sem eles a loja não abre.
    data.partner_slug = await garantirSlugParceiro(data);
    if (!data.username) {
      const { garantirUsername } = await import('../services/usernameService.js');
      data.username = await garantirUsername(req.user.id);
    }
    const store = lerLoja(data.store_settings), montando = emMontagem(store);
    // Catálogo da Turiva; `na_loja` vem da tela Serviços (`por_servicos` avisa o painel).
    // Na primeira montagem nada está na loja antes da etapa da frota.
    const fora = montando ? await nadaNaLoja(req.user.id) : await foraDaLoja(req.user.id);
    const catalog = (await passeiosDaLoja(req.user.id, { ordem: store.tour_ids, fora })).map(t => ({ id: t.id, name: t.name, cover_image_url: t.cover_image_url || null,
      price_from: t.quote_only ? null : Number(t.preco_na_loja) || null, na_loja: t.na_loja }));
    // Enquanto a agência não escolhe os destaques aqui, valem os do perfil.
    if (!store.destaque_ids) {
      const { data: prefs } = await supabase.from('operator_service_preferences').select('entity_id')
        .eq('operator_id', req.user.id).eq('entity_type', 'tour').eq('is_active', true).eq('is_featured', true);
      store.destaque_ids = (prefs || []).map(p => p.entity_id);
    }
    // `sinal`: a escolha da porcentagem. Sem o SQL, não aparece no painel. `livre`: aceita
    // qualquer valor (sinal_loja), e `padrao` é o que vale sem escolha.
    const livre = await sinalLivre();
    const sinal = await sinalLiberado() ? { completo: await noCompleto(req.user.id), livre, padrao: livre ? await sinalPadraoDe(req.user.id) : SINAL_PADRAO,
      taxa_pix: fracaoDoPix((await supabase.from('system_settings').select('setting_value').eq('setting_key', 'gateway_fee_pct_pix').maybeSingle()).data?.setting_value) } : null;
    res.json({ available: true, sinal, conta_agencia: req.user.user_type === 'operator', slug: data.username || data.partner_slug || null, username: data.username || null, cover_url: data.cover_photo_url || null, store, catalog, rotas_na_loja: (store.personalizada || store.servicos_bloqueados.includes('tour')) && !montando ? await contarRotasLoja(req.user.id).catch(err=>{console.error('[loja] rotas:',err.message);return 0}) : 0, por_servicos: true,
      alugueis_na_loja: (await alugueisDaAgencia(req.user.id).catch(err=>{console.error('[loja] aluguel:',err.message);return []})).length,
      // Etapas em ordem: a dos serviços só fica pronta quando a agência a salva.
      em_ordem: true, comeca_do_zero: montando && req.user.user_type === 'operator' && await nuncaTrabalhou(req.user.id),
      // O recorte que a prévia usa (a loja no ar recebe o mesmo de GET /operator/:id).
      previa: { vitrine_escolhida: true, veiculos_fora: fora?.veiculos || [], rotas_fora: fora?.rotas || [] } });
  } catch (err) { next(err); }
});

// A agência chegou à etapa da frota sem nunca ter trabalhado: tudo começa desligado
// e ela liga o que faz. Quem já atende fica como está.
router.post('/store/comecar', async (req, res, next) => {
  try {
    if (req.vendedor || req.user.user_type !== 'operator') return res.status(403).json({ error: 'Apenas a agência monta a loja.' });
    const novo = await nuncaTrabalhou(req.user.id);
    if (novo) await comecarPelaEscolha(req.user.id);
    res.json({ ok: true, novo });
  } catch (err) { next(err); }
});

// Tira a foto de capa: a loja volta a usar a cor e a foto de um passeio.
router.delete('/store/capa', async (req, res, next) => {
  try {
    const { error } = await supabase.from('users').update({ cover_photo_url: null, updated_at: new Date().toISOString() }).eq('id', req.user.id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.put('/store', async (req, res, next) => {
  try {
    const parsed = lojaSchema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados inválidos' });
    const { data: atual, error } = await supabase.from('users').select('store_settings, profile_photo_url, cover_photo_url').eq('id', req.user.id).single();
    if (error?.code === '42703') return res.status(503).json({ error: 'A lojinha ainda não foi liberada no banco. Avise o administrador.' });
    if (error) throw error;
    const novoSinal = juntarSinal(parsed.data);
    const proxima = { ...lerLoja(atual.store_settings), ...parsed.data, ...novoSinal };
    if (novoSinal.sinal_loja != null) {
      if (!(await sinalLiberado()) || (novoSinal.sinal_loja !== novoSinal.sinal_pct && !(await sinalLivre()))) return res.status(503).json({ error: 'A escolha do sinal ainda não foi liberada. Avise o administrador.' });
      if (!(await noCompleto(req.user.id))) return res.status(403).json({ error: SINAL_NO_COMPLETO });
    }
    if (proxima.active && !proxima.whatsapp) return res.status(400).json({ error: 'Cadastre o WhatsApp da agência para ligar a loja.' });
    // Ligar é o que libera o link: só com a página pronta e numa conta que a abre.
    if (parsed.data.active && !lerLoja(atual.store_settings).active) {
      if (req.user.user_type !== 'operator') return res.status(409).json({ error: CONTA_SEM_LOJA });
      const { count } = await supabase.from('tours').select('id', { count: 'exact', head: true })
        .eq('owner_operator_id', req.user.id).eq('approval_status', 'approved').eq('is_active', true);
      const falta = faltaNaLoja(proxima, { foto: atual.profile_photo_url, capa: atual.cover_photo_url,
        passeios: (count || 0) + (await passeiosDaLoja(req.user.id)).filter((t) => t.na_loja).length, rotas: await contarRotasLoja(req.user.id), alugueis: (await alugueisDaAgencia(req.user.id)).length });
      if (falta.length) return res.status(400).json({ error: `Para ligar a loja, falta: ${falta.join(', ')}.` });
    }
    const { error: upErr } = await supabase.from('users').update({ store_settings: proxima, updated_at: new Date().toISOString() }).eq('id', req.user.id);
    if (upErr) throw upErr;
    res.json({ store: lerLoja(proxima) });
  } catch (err) { next(err); }
});

router.get('/profile', async (req, res, next) => {
  try {
    let { data, error } = await supabase
      .from('users')
      .select(PROFILE_FIELDS)
      .eq('id', req.user.id)
      .single();
    if (error?.code === '42703') {
      // Migration 054 (partner_slug) ou 061 (username) ainda não rodou — devolve
      // o perfil sem esses campos em vez de quebrar a tela do operador.
      const retry = await supabase
        .from('users')
        .select(PROFILE_FIELDS.replace(', username', '').replace(', partner_slug', ''))
        .eq('id', req.user.id)
        .single();
      data = retry.data; error = retry.error;
    }
    if (error) throw error;

    // Garante um @ para o operador: se ainda não tiver, gera a partir do nome
    // (não conta no limite de trocas). Assim os posts/stories já saem com o @.
    if (data && !data.username) {
      try {
        const { garantirUsername } = await import('../services/usernameService.js');
        const gerado = await garantirUsername(req.user.id);
        if (gerado) data.username = gerado;
      } catch { /* melhor-esforço */ }
    }
    // recipient_kyc (JSONB) vem à parte e tolera a coluna ausente (a migração 107
    // pode não ter rodado): sem ela, o perfil volta sem o bloco de KYC.
    let recipient_kyc = null;
    const { data: k, error: kErr } = await supabase
      .from('users').select('recipient_kyc').eq('id', req.user.id).single();
    if (!kErr) recipient_kyc = k?.recipient_kyc ?? null;
    // Vínculo com empresa (migração 129) lido à parte: sem a coluna, o perfil
    // continua abrindo normalmente.
    const company_id = await empresaDoOperador(req.user.id);
    let receiving_company = null;
    if (company_id) {
      const { data: company, error: companyError } = await supabase.from('users')
        .select('full_name').eq('id', company_id).eq('user_type', 'company').maybeSingle();
      if (companyError) throw companyError;
      receiving_company = company?.full_name || null;
    }
    res.json({ ...data, recipient_kyc, company_id, receiving_company });
  } catch (err) { next(err); }
});

// PATCH /api/operator/profile
router.patch('/profile', async (req, res, next) => {
  try {
    const body = profileSchema.parse(req.body);
    if (body.phone && await donoDoNumeroNovo(req.user.id, body.phone)) return res.status(409).json({ error: NUMERO_DE_OUTRA_CONTA });

    // Nome de usuário: é o que aparece nos posts/stories e permite ENTRAR no app
    // de turista. Valida formato, unicidade (case-insensitive) e o LIMITE de 2
    // trocas a cada 15 dias. Vazio limpa. Mesma regra em todo lugar.
    if (body.username !== undefined) {
      if (body.username === null || body.username.trim() === '') {
        body.username = null;
      } else {
        const { data: atualU } = await supabase
          .from('users').select('username, username_changes').eq('id', req.user.id).maybeSingle();
        const { prepararTrocaUsername } = await import('../services/usernameService.js');
        const r = await prepararTrocaUsername({
          userId: req.user.id, novoRaw: body.username,
          atual: atualU?.username || null, changesAtuais: atualU?.username_changes || [],
        });
        if (r.error) return res.status(r.status || 400).json({ error: r.error });
        body.username = r.username;
        if (r.changes) body.username_changes = r.changes;
      }
    }

    if (body.document_number) {
      if (body.document_type === 'cpf' || body.document_type === 'cnpj') {
        body.document_number = String(body.document_number).replace(/\D/g, '');
      } else if (body.document_type === 'passport') {
        body.document_number = String(body.document_number).trim().toUpperCase();
      }
      const { validateBrDoc } = await import('../lib/document.js');
      const docErr = validateBrDoc(body.document_type, body.document_number);
      if (docErr) return res.status(400).json({ error: docErr });
    }

    // Trocou o WhatsApp: o número novo precisa ser confirmado de novo e o antigo
    // deixa de abrir o painel pelo código.
    if (body.phone !== undefined) {
      const { data: eu } = await supabase.from('users').select('phone, phone_e164').eq('id', req.user.id).maybeSingle();
      const novo = normalizeToE164(body.phone, 'BR');
      if (eu && normalizeToE164(eu.phone_e164 || eu.phone, 'BR') !== novo) Object.assign(body, { phone_e164: null, phone_verified: false });
    }

    // Quem entra pelo CNPJ/CPF usa um acesso com o e-mail técnico do documento
    // (services/acessoOperador.js): o e-mail do perfil é só contato, e mexer no do
    // acesso trancava a agência para fora. Nas outras contas (admin) o e-mail É a
    // credencial, então muda nos dois lugares. E-mail vazio é ignorado.
    if (body.email !== undefined) {
      const novo = String(body.email).trim().toLowerCase();
      if (!novo) {
        delete body.email;
      } else {
        const { data: atual } = await supabase
          .from('users').select('auth_id, email, user_type, document_number').eq('id', req.user.id).maybeSingle();
        if (atual?.auth_id && !entraPeloDocumento(atual) && novo !== String(atual.email || '').toLowerCase()) {
          const { error: authErr } = await supabase.auth.admin
            .updateUserById(atual.auth_id, { email: novo, email_confirm: true });
          if (authErr) {
            const dup = /already|exist|registered|duplicate/i.test(authErr.message || '');
            return res.status(dup ? 409 : 400).json({
              error: dup ? 'Este e-mail já está em uso por outra conta.'
                         : `Não foi possível atualizar o e-mail: ${authErr.message}`,
            });
          }
        }
        body.email = novo;
      }
    }

    // recipient_kyc (JSONB) sai do update base: é tolerante à coluna ausente
    // (migração 107) e não pode derrubar o salvamento do resto do perfil.
    const { recipient_kyc, ...baseBody } = body;

    let { data, error } = await supabase
      .from('users')
      .update({ ...baseBody, updated_at: new Date().toISOString() })
      .eq('id', req.user.id)
      .select(PROFILE_FIELDS)
      .single();
    // username_changes pode não existir (migration 120 pendente) → regrava sem
    // ela (a troca acontece, só o histórico do limite não é guardado).
    if (error && (error.code === '42703' || error.code === 'PGRST204') && 'username_changes' in baseBody) {
      const { username_changes, ...semHist } = baseBody; // eslint-disable-line no-unused-vars
      ({ data, error } = await supabase
        .from('users')
        .update({ ...semHist, updated_at: new Date().toISOString() })
        .eq('id', req.user.id)
        .select(PROFILE_FIELDS)
        .single());
    }
    if (error?.code === '23505' && /email/.test(error.message || '')) return res.status(409).json({ error: 'Este e-mail já está em uso por outra conta.' });
    if (error) throw error;

    let kycSalvo = null;
    if (recipient_kyc !== undefined) {
      const { data: k, error: kErr } = await supabase
        .from('users')
        .update({ recipient_kyc })
        .eq('id', req.user.id)
        .select('recipient_kyc')
        .single();
      if (!kErr) kycSalvo = k?.recipient_kyc ?? null;
      else if (kErr.code !== 'PGRST204' && kErr.code !== '42703') throw kErr;
      // PGRST204 / 42703 = coluna ainda não migrada → ignora (não quebra o salvar).
    }

    // Telefone mudou → rechecagem automática do WhatsApp (as corridas chegam
    // por lá; número inválido = coop sem aviso). Fire-and-forget.
    if (body.phone !== undefined) {
      import('../services/whatsapp.js')
        .then(({ checkPhoneExists }) => checkPhoneExists(body.phone))
        .then((r) => r.checked && supabase.from('users')
          .update({ whatsapp_valid: r.exists, whatsapp_checked_at: new Date().toISOString() })
          .eq('id', req.user.id))
        .catch((err) => console.error('[whatsapp] rechecagem coop falhou:', err.message));
    }

    res.json({ ...data, recipient_kyc: kycSalvo });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: 'Dados inválidos', details: err.errors });
    }
    next(err);
  }
});

// ── GET /api/operator/recipient-status ─────────────────
// O que a tela de Perfil precisa para mostrar o recebimento automático pelo
// Pagar.me: se a plataforma habilitou (tem chave), se este operador já é
// recebedor, e — se ainda não — o que falta cadastrar. Só leitura; o id vem
// mascarado (a tela não precisa do valor inteiro).
router.get('/recipient-status', async (req, res, next) => {
  try {
    const { data: user } = await supabase
      .from('users')
      .select('gateway_recipient_id, document_number, bank_name, bank_agency, bank_account_number')
      .eq('id', req.user.id)
      .single();

    const { data: rows = [] } = await supabase
      .from('system_settings')
      .select('setting_key, setting_value')
      .like('setting_key', 'payment_%');
    const cfg = Object.fromEntries((rows || []).map((s) => [s.setting_key, s.setting_value]));
    const { chaveDoPagarme } = await import('./payments.js');
    const apiKey = chaveDoPagarme(cfg);
    const configured = !!apiKey;

    // O Pagar.me EXIGE conta bancária no recebedor (provado em produção: "The
    // default_bank_account field is required."). Então o que libera a ativação é
    // documento + conta bancária completa — banco (com código, via o seletor),
    // agência e conta. A chave PIX é método extra, não requisito.
    const { codigoDoBanco } = await import('../payments/pagarme.js');
    const missing = [];
    if (!String(user?.document_number || '').replace(/\D/g, '')) missing.push('documento');
    if (!(codigoDoBanco(user) && user?.bank_agency && user?.bank_account_number)) missing.push('banco');

    // KYC completo (register_information) também é pré-requisito para VALIDAR.
    // Só cobra quando a coluna recipient_kyc existe (migração 107); sem ela,
    // preserva o fluxo mínimo de antes (cadastro + verificação externa).
    {
      const { data: k, error: kErr } = await supabase
        .from('users').select('recipient_kyc').eq('id', req.user.id).single();
      if (!kErr && !(k?.recipient_kyc && k.recipient_kyc.kind)) missing.push('dados');
    }

    const rid = user?.gateway_recipient_id || null;

    // Estando cadastrado, o que decide de verdade é o STATUS no Pagar.me — não
    // basta ter o id. Consulta ao vivo; se o gateway não responder, a tela
    // ainda mostra "cadastrado", só sem o desfecho da análise.
    let situacao = null;   // 'apto' | 'analise' | 'recusado' | 'suspenso' | 'desconhecido'
    let apto = false;
    if (rid && configured) {
      try {
        const { getRecipient } = await import('../payments/pagarme.js');
        const info = await getRecipient(apiKey, rid);
        situacao = mapSituacaoRecebedor(info.status);
        apto = situacao === 'apto';
      } catch (e) {
        console.error('[operator] status do recebedor indisponível op=%s: %s', req.user.id, e.message);
        situacao = 'desconhecido';
      }
    }

    res.json({
      configured,
      registered:   !!rid,
      // re_abcd…wxyz — o suficiente para conferir, sem carregar o id inteiro na tela.
      recipient_id: rid ? String(rid).replace(/^(.{7}).+(.{4})$/, '$1…$2') : null,
      can_register: configured && !rid && missing.length === 0,
      missing,
      situacao,
      apto,
    });
  } catch (err) { next(err); }
});

// ── POST /api/operator/recipient-kyc-link ──────────────
// Gera o link de verificação (KYC) do recebedor do operador. É como ele resolve
// pendências sem acesso ao painel do Pagar.me (que é só da plataforma). Só do
// PRÓPRIO recebedor (req.user.id).
router.post('/recipient-kyc-link', requireIndependentReceiving, async (req, res, next) => {
  try {
    const { data: user } = await supabase
      .from('users')
      .select('gateway_recipient_id')
      .eq('id', req.user.id)
      .single();
    const rid = user?.gateway_recipient_id;
    if (!rid) return res.status(400).json({ error: 'Ative o recebimento automático antes de resolver pendências.' });

    const { data: rows = [] } = await supabase
      .from('system_settings')
      .select('setting_key, setting_value')
      .like('setting_key', 'payment_%');
    const cfg = Object.fromEntries((rows || []).map((s) => [s.setting_key, s.setting_value]));
    const { chaveDoPagarme } = await import('./payments.js');
    const apiKey = chaveDoPagarme(cfg);
    if (!apiKey) return res.status(400).json({ error: 'Pagar.me não está configurado.' });

    const { kycLink } = await import('../payments/pagarme.js');
    const link = await kycLink(apiKey, rid);
    res.json(link);
  } catch (err) {
    if (err.status && err.message) return res.status(err.status).json({ error: err.message });
    if (err.message) return res.status(400).json({ error: err.message });
    next(err);
  }
});

// ── POST /api/operator/register-recipient ──────────────
// O operador se cadastra como recebedor no Pagar.me a partir dos dados que já
// preencheu no perfil. Sem isso o split não fecha e a venda cai inteira na
// plataforma (repasse manual). É self-service e só com os dados do PRÓPRIO
// operador (req.user.id) — nunca de outro.
router.post('/register-recipient', requireIndependentReceiving, async (req, res, next) => {
  try {
    const { data: user, error } = await supabase
      .from('users')
      .select(`id, full_name, email, user_type, document_type, document_number, birth_date, phone,
               gateway_recipient_id, pix_key_type, pix_key,
               bank_name, bank_agency, bank_account_number, bank_account_type, bank_document`)
      .eq('id', req.user.id)
      .single();
    if (error) throw error;

    // KYC completo (JSONB) à parte — tolerante à coluna ausente (migração 107).
    // Com ele, o createRecipient monta o register_information e o Pagar.me valida
    // sem o KYC externo; sem ele, cai no cadastro mínimo de antes.
    const { data: k } = await supabase
      .from('users').select('recipient_kyc').eq('id', req.user.id).single();
    if (k?.recipient_kyc) user.recipient_kyc = k.recipient_kyc;

    // Idempotente: já sendo recebedor, não cria outro (recebedor duplicado é
    // dinheiro caindo em dois lugares e reconciliação manual depois).
    if (user.gateway_recipient_id) {
      return res.json({ recipient_id: user.gateway_recipient_id, already: true });
    }

    // MESMA fonte de verdade da cobrança: se o recebedor nascer numa conta e a
    // cobrança acontecer em outra, o split é recusado no pagamento, longe daqui.
    const { data: rows = [] } = await supabase
      .from('system_settings')
      .select('setting_key, setting_value')
      .like('setting_key', 'payment_%');
    const cfg = Object.fromEntries((rows || []).map((s) => [s.setting_key, s.setting_value]));
    const { chaveDoPagarme } = await import('./payments.js');
    const apiKey = chaveDoPagarme(cfg);
    if (!apiKey) {
      return res.status(400).json({ error: 'O recebimento pelo Pagar.me ainda não foi habilitado pelo administrador.' });
    }

    const { createRecipient } = await import('../payments/pagarme.js');
    const recipientId = await createRecipient(user, apiKey, cfg.payment_gateway_env || 'sandbox');

    await supabase.from('users')
      .update({ gateway_recipient_id: recipientId, updated_at: new Date().toISOString() })
      .eq('id', user.id);

    await supabase.from('audit_logs').insert({
      user_id:         req.user.id,
      entity_type:     'users',
      entity_id:       user.id,
      action_type:     'register_recipient_self',
      new_values_json: { gateway: 'pagarme', recipient_id: recipientId },
    });

    res.json({ recipient_id: recipientId });
  } catch (err) {
    // A mensagem de createRecipient é sobre os dados do próprio operador —
    // acionável e não é segredo.
    if (err.message) return res.status(400).json({ error: err.message });
    next(err);
  }
});

// ── POST /api/operator/recipient/anticipation ─────────
// Reaplica transferência (diária) e antecipação automática (modelo D+X)
// num recebedor já criado. São independentes: a transferência costuma ligar sem
// contrato; a antecipação depende do contrato da conta master. Devolve o
// resultado de cada uma para a tela informar o que ficou pendente.
router.post('/recipient/anticipation', requireIndependentReceiving, async (req, res, next) => {
  try {
    const { data: user } = await supabase
      .from('users').select('gateway_recipient_id').eq('id', req.user.id).single()
    if (!user?.gateway_recipient_id) {
      return res.status(400).json({ error: 'Cadastre-se como recebedor no Pagar.me antes de ativar as automações.' })
    }
    const { data: rows = [] } = await supabase
      .from('system_settings').select('setting_key, setting_value').like('setting_key', 'payment_%')
    const cfg = Object.fromEntries((rows || []).map((s) => [s.setting_key, s.setting_value]))
    const { chaveDoPagarme } = await import('./payments.js')
    const apiKey = chaveDoPagarme(cfg)
    if (!apiKey) {
      return res.status(400).json({ error: 'O recebimento pelo Pagar.me ainda não foi habilitado pelo administrador.' })
    }
    const { aplicarAutomacoes } = await import('../payments/pagarme.js')
    const resultado = await aplicarAutomacoes(apiKey, user.gateway_recipient_id)
    res.json({ ok: true, ...resultado })
  } catch (err) {
    if (err.message) return res.status(400).json({ error: err.message })
    next(err)
  }
})

// GET /api/operator/preferences
// O que a agência ligou e desligou (a regra de cada uma: services/escolhas.js).
// Qualquer falha aqui — tabela faltando, RLS, coluna divergente — NÃO deve
// quebrar as telas de Veículos/Passeios/Rotas: devolvemos lista vazia e o
// frontend trata todos os serviços como "disponíveis" por padrão. O erro
// real fica nos logs do Render pra investigação posterior.
router.get('/preferences', async (req, res) => {
  try {
    // Agência que começa pela escolha: o que ela não ligou já vem como desligado.
    res.json(await preferenciasDa(req.user.id));
  } catch (err) {
    console.error('[operator/preferences] exception op=%s err=%s', req.user.id, err?.message);
    res.json([]);
  }
});

// Regras da escolha de veículo pela agência (ver PUT /preferences abaixo).
export const MARCA_AGENCIA = '__agencia';
export function decidirVeiculoAgencia({ ligar, restrito, pref }) {
  const operaHoje = restrito ? pref?.is_active === true : (pref ? pref.is_active !== false : true);
  const desligadoPelaAgencia = pref?.notes === MARCA_AGENCIA + (restrito ? ':lib' : '') || (!restrito && pref?.notes === MARCA_AGENCIA + ':lib');
  if (!ligar) {
    if (!operaHoje) return { acao: 'nada' };
    // ':lib' lembra que era um veículo restrito liberado pelo admin.
    return { acao: 'gravar', linha: { is_active: false, notes: MARCA_AGENCIA + (restrito ? ':lib' : '') } };
  }
  if (operaHoje) return { acao: 'nada' };
  if (!desligadoPelaAgencia) return { acao: 'negar', erro: 'Este veículo não está liberado para a sua agência. Fale com a administração.' };
  return { acao: 'gravar', linha: { is_active: true, notes: null } };
}

export const MEIO_EXCLUSIVO = 'Esta modalidade depende de liberação da Turiva. Fale com a administração.';
// `naoLiberado`: meio exclusivo (helicóptero) que a Turiva não liberou para ela.
export function decidirModalAgencia({ ligar, pref, naoLiberado = false }) {
  if (ligar && naoLiberado) return { acao: 'negar', erro: MEIO_EXCLUSIVO };
  return decidirVeiculoAgencia({ ligar, restrito: false, pref });
}
const naoLiberada = (meios, slug, operatorId) => meios.exclusivos.some((m) => m.slug === slug && !m.liberadas.has(operatorId));
// Quem desliga um meio não passa a fazer o exclusivo que nunca teve: os que estavam
// fechados por falta de liberação ficam desligados de vez.
async function fecharExclusivos(operatorId, antes) {
  const { exclusivos } = await meiosExclusivos(), fechados = exclusivos.filter((m) => antes?.has(m.slug)).map((m) => m.slug);
  if (!fechados.length) return;
  const { data } = await supabase.from('service_modals').select('id').in('slug', fechados);
  const { error } = await supabase.from('operator_service_preferences').upsert((data || []).map((m) => ({ operator_id: operatorId, entity_type: 'modal', entity_id: m.id, is_active: false, notes: MARCA_AGENCIA })), { onConflict: 'operator_id,entity_type,entity_id', ignoreDuplicates: true });
  if (error) throw error;
}

async function gravarEscolhaAgencia(operatorId, type, entityId, pref, d, ligar) {
  if (d.acao === 'negar') return { status: 403, body: { error: type === 'modal' && d.erro !== MEIO_EXCLUSIVO ? 'Modalidade bloqueada pela administração.' : d.erro } };
  if (d.acao === 'nada') return { status: 200, body: { entity_type: type, entity_id: entityId, is_active: ligar, notes: pref?.notes ?? null } };
  const tabela = supabase.from('operator_service_preferences');
  const linha = {...d.linha, updated_at: new Date().toISOString()};
  // Compare-and-set: uma mudança da administração entre leitura e gravação não pode ser sobrescrita.
  const base = pref ? tabela.update(linha).eq('operator_id',operatorId).eq('entity_type',type).eq('entity_id',entityId).eq('is_active',pref.is_active) : tabela.insert({operator_id:operatorId,entity_type:type,entity_id:entityId,...linha});
  const consulta = pref ? (pref.notes == null ? base.is('notes',null) : base.eq('notes',pref.notes)) : base;
  const { data, error } = await consulta.select().maybeSingle();
  if (error?.code === '23505' || (!error && !data)) return {status:409,body:{error:'A liberação mudou. Atualize e tente novamente.'}};
  if (error) throw error;
  return {status:200,body:data};
}
async function escolhaDeVeiculoDaAgencia(operatorId, vehicleId, ligar, type='vehicle') {
  let { data: v, error } = await supabase.from(type==='modal'?'service_modals':'vehicles').select(type==='modal'?'id,slug,is_active':'id, requires_opt_in').eq('id', vehicleId).maybeSingle();
  if (type==='vehicle' && error?.code === '42703') ({ data: v, error } = await supabase.from('vehicles').select('id').eq('id', vehicleId).maybeSingle());
  if (error) throw error;
  if (!v || v.is_active===false) return { status: 404, body: { error: 'Item não encontrado' } };
  const { data: pref, error: prefErr } = await supabase.from('operator_service_preferences').select('is_active, notes')
    .eq('operator_id', operatorId).eq('entity_type', type).eq('entity_id', vehicleId).maybeSingle();
  if (prefErr) throw prefErr;
  if (type==='vehicle') return gravarEscolhaAgencia(operatorId,type,vehicleId,pref,decidirVeiculoAgencia({ ligar, restrito: !!v.requires_opt_in, pref }),ligar);
  const antes = ligar ? null : (await modaisDesligados([operatorId])).get(operatorId);
  const r = await gravarEscolhaAgencia(operatorId,type,vehicleId,pref,decidirModalAgencia({ligar,pref,naoLiberado:naoLiberada(await meiosExclusivos(),v.slug,operatorId)}),ligar);
  if (r.status === 200 && !ligar) await fecharExclusivos(operatorId, antes);
  return r;
}
// Agência nova que ainda não ligou nenhum passeio ou rota: não recebe pedido, e o
// painel avisa (Operações).
async function semServicoLigado(operatorId) {
  const { escolhem, bloqueios } = await regrasDasAgencias([operatorId]), sem = bloqueios.get(operatorId);
  if (!escolhem.size || (sem?.has('tour') && sem.has('transfer'))) return false;
  const [ligou, dela] = await Promise.all([
    supabase.from('operator_service_preferences').select('id').eq('operator_id', operatorId).in('entity_type', ['tour', 'transfer']).eq('is_active', true).limit(1),
    supabase.from('tours').select('id').eq('owner_operator_id', operatorId).eq('is_active', true).limit(1),
  ]);
  return !ligou.error && !ligou.data?.length && !dela.data?.length;
}
router.get('/fleet-config', async (req,res,next)=>{
  try {
    if(req.vendedor) return res.status(403).json({error:'Apenas a agência configura a frota.'});
    const [modais,perfil,exclusivos,naoFaz]=await Promise.all([supabase.from('service_modals').select('id,slug,name,description').eq('is_active',true).order('sort_order'),supabase.from('users').select('accepts_combos').eq('id',req.user.id).maybeSingle(),meiosExclusivos(),modaisDesligados([req.user.id])]);
    if(modais.error)throw modais.error;
    if(perfil.error)throw perfil.error;
    // `liberado: false`: a agência não opera e só a Turiva libera (helicóptero).
    const fechado=m=>naoLiberada(exclusivos,m.slug,req.user.id)&&!!naoFaz.get(req.user.id)?.has(m.slug);
    res.json({modais:(modais.data||[]).map(m=>fechado(m)?{...m,liberado:false}:m),aceita_combos:perfil.data?.accepts_combos!==false,editavel:req.user.user_type==='operator',
      ...(await semServicoLigado(req.user.id)?{sem_servico:true}:{})});
  }catch(err){next(err)}
});

// PUT /api/operator/preferences  { type: 'tour'|'transfer', ids, is_active }
// "Ligar todos" de uma categoria: uma gravação só.
const loteSchema = z.object({ type: z.enum(['tour', 'transfer']), ids: z.array(z.string().uuid()).min(1).max(200), is_active: z.boolean() }).strict();
router.put('/preferences', async (req, res, next) => {
  try {
    if (req.vendedor) return res.status(403).json({ error: 'Apenas a agência configura o catálogo.' });
    const p = loteSchema.safeParse(req.body || {});
    if (!p.success) return res.status(400).json({ error: 'Lista de serviços inválida.' });
    const { type, is_active } = p.data, ids = [...new Set(p.data.ids)];
    if (is_active && await tipoBloqueado(req.user.id, type)) return res.status(403).json({ error: TIPO_BLOQUEADO });
    if (is_active && !(await servicosNoEstado(supabase, req.user, type, ids))) return res.status(403).json({ error: ESTADO_FORA });
    const { data, error } = await supabase.from('operator_service_preferences')
      .upsert(ids.map((entity_id) => ({ operator_id: req.user.id, entity_type: type, entity_id, is_active, updated_at: new Date().toISOString() })), { onConflict: 'operator_id,entity_type,entity_id' })
      .select('entity_type, entity_id, is_active, notes');
    if (error) throw error;
    esquecerExclusivos();
    res.json(data || []);
  } catch (err) { next(err); }
});

// PUT /api/operator/preferences/:type/:id
// body: { is_active: boolean, notes?: string }
router.put('/preferences/:type/:entityId', async (req, res, next) => {
  try {
    const { type, entityId } = req.params;
    const { is_active, notes } = req.body;

    if (!['tour', 'vehicle', 'transfer', 'modal'].includes(type)) {
      return res.status(400).json({ error: 'entity_type inválido' });
    }

    // Veículos: a administração libera/bloqueia (ver /api/admin/operators/:id/vehicles)
    // e, DENTRO do que está liberado, a agência escolhe com quais trabalha.
    // A escolha da agência fica marcada em notes ('__agencia'), para ela poder
    // religar só o que ELA desligou — o bloqueio do admin continua valendo.
    if (req.vendedor) return res.status(403).json({error:'Apenas a agência configura o catálogo.'});
    if (['tour','transfer'].includes(type) && is_active !== false && await tipoBloqueado(req.user.id, type)) return res.status(403).json({error:TIPO_BLOQUEADO});
    if (type==='modal' && req.user.user_type!=='operator') return res.status(403).json({error:'Use o painel administrativo.'});
    if (req.user.user_type === 'operator' && type!=='modal' && (type==='vehicle'||is_active !== false) && !(await servicoNoEstado(supabase, req.user, type, entityId))) return res.status(403).json({error:type==='vehicle'?'Veículo indisponível para esta agência.':ESTADO_FORA});

    if (['vehicle','modal'].includes(type) && req.user.user_type === 'operator') {
      const r = await escolhaDeVeiculoDaAgencia(req.user.id, entityId, is_active !== false, type);
      esquecerExclusivos();
      return res.status(r.status).json(r.body);
    }


    const { data, error } = await supabase
      .from('operator_service_preferences')
      .upsert(
        {
          operator_id: req.user.id,
          entity_type: type,
          entity_id:   entityId,
          is_active:   is_active !== undefined ? is_active : true,
          notes:       notes || null,
          updated_at:  new Date().toISOString(),
        },
        { onConflict: 'operator_id,entity_type,entity_id' },
      )
      .select()
      .single();

    if (error) throw error;
    esquecerExclusivos();
    res.json(data);
  } catch (err) { next(err); }
});

// Locais de um serviço reutilizado: não altera o serviço original nem o liga.
router.put('/preferences/:type/:entityId/locations', async (req,res,next)=>{
  try {
    const {type,entityId}=req.params;
    if(req.vendedor||req.user.user_type!=='operator')return res.status(403).json({error:'Apenas a agência configura os locais.'});
    if(!['tour','transfer'].includes(type)||!z.string().uuid().safeParse(entityId).success)return res.status(400).json({error:'Serviço inválido.'});
    const {data:s,error:e}=await supabase.from(type==='tour'?'tours':'transfer_routes').select('id,owner_operator_id,is_active').eq('id',entityId).maybeSingle();
    if(e)throw e;
    if(!s||s.owner_operator_id||!s.is_active)return res.status(404).json({error:'Serviço da Turiva não encontrado.'});
    if(await tipoBloqueado(req.user.id,type))return res.status(403).json({error:TIPO_BLOQUEADO});
    const ids=await validarLocais(supabase,req.body.display_region_ids,await coberturaDaAgencia(supabase,req.user));
    const {data:atual,error:falha}=await supabase.from('operator_service_preferences').select('id,is_active').eq('operator_id',req.user.id).eq('entity_type',type).eq('entity_id',entityId).maybeSingle();
    if(falha)throw falha;
    const linha={operator_id:req.user.id,entity_type:type,entity_id:entityId,display_region_ids:ids,updated_at:new Date().toISOString()};
    const {error}=atual ? await supabase.from('operator_service_preferences').update({display_region_ids:ids,updated_at:linha.updated_at}).eq('id',atual.id).eq('operator_id',req.user.id) :
      await supabase.from('operator_service_preferences').insert({...linha,is_active:(await preferenciasDa(req.user.id)).find(p=>p.entity_type===type&&p.entity_id===entityId)?.is_active!==false});
    if(error)throw error;
    esquecerExclusivos(); esquecerRegioesComServico();
    res.json({display_region_ids:ids});
  }catch(e){next(e)}
});

// PUT /api/operator/preferences/:type/:entityId/featured
// body: { featured: boolean }
// Marca/desmarca um serviço como "mais buscado" (destaque no perfil público).
// Limite de 5 destaques por operador, aplicado aqui. Destacar implica deixar o
// serviço visível (is_active=true); desmarcar NÃO mexe no is_active (não
// reativa um serviço que o operador tenha escondido).
router.put('/preferences/:type/:entityId/featured', async (req, res, next) => {
  try {
    const { type, entityId } = req.params;
    const featured = !!req.body?.featured;
    if (!['tour', 'transfer'].includes(type)) {
      return res.status(400).json({ error: 'entity_type inválido' });
    }

    if (featured) {
      if (await tipoBloqueado(req.user.id, type)) return res.status(403).json({ error: TIPO_BLOQUEADO });
      if(req.user.user_type==='operator'&&!(await servicoNaRegiao(supabase,req.user,type,entityId)))return res.status(403).json({error:REGIAO_FORA});
      // Trava de 5: conta destaques atuais (ignora o próprio, se já marcado).
      const { data: atuais, error: cErr } = await supabase
        .from('operator_service_preferences')
        .select('entity_id')
        .eq('operator_id', req.user.id)
        .eq('is_featured', true);
      if (cErr && (cErr.code === '42703' || cErr.code === 'PGRST204')) {
        return res.status(503).json({ error: 'Destaque indisponível: migration pendente.' });
      }
      if (!cErr) {
        const jaMarcado = (atuais || []).some((p) => p.entity_id === entityId);
        if (!jaMarcado && (atuais || []).length >= 5) {
          return res.status(400).json({ error: 'Você pode destacar no máximo 5 serviços.' });
        }
      }

      const { data, error } = await supabase
        .from('operator_service_preferences')
        .upsert(
          {
            operator_id: req.user.id,
            entity_type: type,
            entity_id:   entityId,
            is_active:   true,
            is_featured: true,
            updated_at:  new Date().toISOString(),
          },
          { onConflict: 'operator_id,entity_type,entity_id' },
        )
        .select()
        .single();
      if (error) {
        if (error.code === '42703' || error.code === 'PGRST204') {
          return res.status(503).json({ error: 'Destaque indisponível: migration pendente.' });
        }
        throw error;
      }
      return res.json(data);
    }

    // Desmarcar: só zera is_featured de uma linha existente (sem tocar is_active).
    const { data, error } = await supabase
      .from('operator_service_preferences')
      .update({ is_featured: false, updated_at: new Date().toISOString() })
      .eq('operator_id', req.user.id)
      .eq('entity_type', type)
      .eq('entity_id', entityId)
      .select()
      .maybeSingle();
    if (error) {
      if (error.code === '42703' || error.code === 'PGRST204') {
        return res.status(503).json({ error: 'Destaque indisponível: migration pendente.' });
      }
      throw error;
    }
    res.json(data || { entity_id: entityId, is_featured: false });
  } catch (err) { next(err); }
});

// Colunas da reserva sem nenhum embed por FK — embeds dependem do PostgREST
// resolver o relacionamento certo (schema cache, nome de constraint etc.) e já
// se mostraram um ponto frágil. Buscamos os dados do cliente à parte e
// juntamos em memória.
const BOOKING_COLUMNS = `
  id, booking_code, payment_model, service_type, service_id, booking_mode, user_id,
  service_date, service_time, people_count, total_amount, created_at,
  origin_text, destination_text, status_commercial, status_operational, order_group_id, region_id,
  special_notes
`

// Contato do cliente só DEPOIS do pagamento confirmado.
//
// Antes disso o operador não precisa de nome nem telefone para decidir se
// aceita: ele decide pelo serviço, data, local e valor. E com o contato em mãos
// numa reserva ainda não paga, nada impede procurar o cliente por fora e fechar
// direto — a solicitação é cancelada e a plataforma fica de fora do negócio que
// ela mesma trouxe.
//
// Esconder só na tela não resolveria: o dado continuaria na resposta da API,
// visível em qualquer inspetor do navegador. Por isso o corte é aqui.
export function contatoLiberado(booking) {
  return booking?.status_commercial === 'paid'
}

async function attachCustomers(bookings) {
  const ids = [...new Set(bookings.map((b) => b.user_id).filter(Boolean))]
  if (ids.length === 0) return bookings
  const { data: users, error } = await supabase
    .from('users')
    .select('id, full_name, phone')
    .in('id', ids)
  if (error) throw error
  const byId = new Map((users || []).map((u) => [u.id, u]))
  return bookings.map((b) => {
    const liberado = contatoLiberado(b)
    return {
      ...b,
      users: liberado ? (byId.get(b.user_id) || null) : null,
      // A tela precisa distinguir "sem cadastro" de "ainda não liberado" —
      // senão mostraria "—" e pareceria falta de dado.
      customer_locked: !liberado,
      ...(!liberado ? {
        special_notes: ocultarContatoTexto(b.special_notes),
        origin_text: ocultarContatoTexto(b.origin_text),
        destination_text: ocultarContatoTexto(b.destination_text),
      } : {}),
    }
  })
}

// Nome do serviço solicitado. Sem isto o operador via só "Passeio ·
// Privativo" e não sabia QUAL passeio estava aceitando. `service_id` aponta
// para tours OU para transfer_routes/transfer_quotes conforme service_type.
// Best-effort: falha de leitura não derruba o feed (só fica sem o nome).
async function attachServiceNames(bookings) {
  const list = bookings || []
  if (list.length === 0) return list

  const tourIds = [...new Set(list.filter((b) => b.service_type === 'tour' && b.service_id).map((b) => b.service_id))]
  const trIds   = [...new Set(list.filter((b) => b.service_type === 'transfer' && b.service_id).map((b) => b.service_id))]
  const names = new Map()
  const imgs  = new Map()

  if (tourIds.length) {
    const { data } = await supabase.from('tours').select('id, name, cover_image_url').in('id', tourIds)
    for (const t of data || []) { names.set(t.id, t.name); if (t.cover_image_url) imgs.set(t.id, t.cover_image_url) }
    for (const [id, nome] of await nomesDasCotacoesDePasseio(supabase, tourIds.filter((x) => !names.has(x)))) names.set(id, nome)
  }
  if (trIds.length) {
    const { data } = await supabase.from('transfer_routes')
      .select('id, origin_name, destination_name, cover_image_url').in('id', trIds)
    for (const r of data || []) { names.set(r.id, `${r.origin_name} → ${r.destination_name}`); if (r.cover_image_url) imgs.set(r.id, r.cover_image_url) }
  }

  for (const [id, v] of await nomesDosAlugueis(supabase, list)) { names.set(id, v.nome); if (v.foto) imgs.set(id, v.foto) }

  return list.map((b) => {
    // Transfer sem rota tabelada (cotação personalizada): usa origem → destino.
    const fallback = b.service_type === 'transfer'
      ? [b.origin_text, b.destination_text].filter(Boolean).join(' → ') || null
      : null
    return { ...b, service_name: names.get(b.service_id) || fallback, service_image_url: imgs.get(b.service_id) || null }
  })
}

// =============================================================================
// MOTOR DE PERNAS (Etapa 2, Onda A) — feed leg-shaped, atrás da flag
// booking_legs_engine_enabled. Escopo: itens por veículo (passeio privativo +
// transfer de rota). Compartilhado/cotação (sem booking_legs) continuam no
// fluxo antigo mesmo com a flag ligada.
// =============================================================================

const LEG_COLUMNS = `
  id, booking_id, booking_vehicle_id, leg_number, vehicle_id,
  vehicle_name_snapshot, vehicle_type_snapshot, vehicle_capacity_snapshot,
  pax_count, leg_price, operator_id, status_leg, acceptance_expires_at,
  admin_notified_at, created_at
`;

// Pernas na fila (awaiting_acceptance). Coop: só dentro do prazo + roteáveis
// (Model B opt-out, mesmo padrão do filtro por booking). Admin: TUDO, sem
// filtro de prazo nem de veículo — inclusive pernas expiradas/órfãs (Central).
async function fetchPendingLegs({ isAdmin, operatorId }) {
  let q = supabase.from('booking_legs').select(LEG_COLUMNS).eq('status_leg', 'awaiting_acceptance');
  if (!isAdmin) q = q.gt('acceptance_expires_at', new Date().toISOString());

  const { data, error } = await q.order('acceptance_expires_at', { ascending: true });
  if (error) throw error;
  let legs = data || [];

  if (!isAdmin && legs.length > 0) {
    // Model B (opt-out): a perna tem 1 vehicle_id só — filtro trivial. Fail-open
    // em qualquer erro (nunca esconde perna por engano), mesmo padrão do
    // filtro por booking acima.
    try {
      const { data: prefs, error: prefErr } = await supabase
        .from('operator_service_preferences')
        .select('entity_id')
        .eq('operator_id', operatorId)
        .eq('entity_type', 'vehicle')
        .eq('is_active', false);
      if (prefErr) throw prefErr;
      const disabled = new Set((prefs || []).map((r) => r.entity_id));
      legs = legs.filter((l) => !disabled.has(l.vehicle_id));

      // MODAL (076) — e AQUI ele funciona sem a ressalva do combo: a perna tem
      // um veículo só, logo um modal só. É o lugar natural deste filtro. Um
      // pedido buggy + barco vira duas pernas, cada uma para a coop do seu
      // meio; nenhum operador precisa operar os dois.
      const { modalIdByVehicle, modalIdsOf, modalPrefs, operatorServesModals } =
        await import('../services/fleet.js');
      const veicIds = [...new Set(legs.map((l) => l.vehicle_id).filter(Boolean))];
      if (veicIds.length > 0) {
        const modalPorVeiculo = await modalIdByVehicle(supabase, veicIds);
        const todos = modalIdsOf(veicIds, modalPorVeiculo);
        if (todos.size > 0) {
          const desativados = await modalPrefs(supabase, [...todos], [operatorId]);
          legs = legs.filter((l) =>
            operatorServesModals(operatorId, modalIdsOf([l.vehicle_id], modalPorVeiculo), desativados));
        }
      }
    } catch (err) {
      console.error('[operator/legs] filtro por veículo/modal falhou op=%s err=%s — fail-open, sem filtrar',
        operatorId, err?.message);
    }
    // Serviço desligado na tela Serviços: a perna dele também não chega.
    const { data: reservas } = await supabase.from('bookings').select('id, service_type, service_id').in('id', [...new Set(legs.map((l) => l.booking_id))]);
    const desligadas = await reservasDesligadas(reservas, operatorId, supabase, { pedido: false });
    legs = legs.filter((l) => !desligadas.has(l.booking_id));
  }
  return legs;
}

async function pernasDasCidades(req, legs) {
  if (!req.vendedor?.cidades || !legs.length) return legs;
  const { data, error } = await supabase.from('bookings').select('id, region_id, service_type, service_id').in('id', [...new Set(legs.map((l) => l.booking_id))]);
  if (error) throw error;
  const dentro = new Set((await dasCidades(req, data || [])).map((b) => b.id));
  return legs.filter((l) => dentro.has(l.booking_id));
}

// Enriquece cada perna com o mínimo necessário para a coop EXECUTAR (dados do
// pedido pai + do cliente) — de propósito, NÃO inclui total_amount do pedido
// nem as pernas irmãs: a coop enxerga só a própria perna.
async function attachLegContext(legs) {
  if (legs.length === 0) return [];

  const bookingIds = [...new Set(legs.map((l) => l.booking_id))];
  const { data: bookings, error } = await supabase
    .from('bookings')
    .select('id, booking_code, service_type, service_date, service_time, origin_text, destination_text, user_id, order_group_id')
    .in('id', bookingIds);
  if (error) throw error;
  const bookingById = new Map((bookings || []).map((b) => [b.id, b]));

  const userIds = [...new Set((bookings || []).map((b) => b.user_id).filter(Boolean))];
  let usersById = new Map();
  if (userIds.length > 0) {
    const { data: users, error: uErr } = await supabase
      .from('users').select('id, full_name, phone').in('id', userIds);
    if (uErr) throw uErr;
    usersById = new Map((users || []).map((u) => [u.id, u]));
  }

  return legs.map((l) => {
    const b = bookingById.get(l.booking_id);
    const customer = b ? usersById.get(b.user_id) : null;
    return {
      leg_id:                l.id,
      leg_number:            l.leg_number,
      booking_id:            l.booking_id,
      order_group_id:        b?.order_group_id || null,
      booking_code:          b?.booking_code || null,
      service_type:          b?.service_type || null,
      service_date:          b?.service_date || null,
      service_time:          b?.service_time || null,
      origin_text:           b?.origin_text || null,
      destination_text:      b?.destination_text || null,
      vehicle_id:            l.vehicle_id,
      vehicle_name:          l.vehicle_name_snapshot,
      vehicle_type:          l.vehicle_type_snapshot,
      vehicle_capacity:      l.vehicle_capacity_snapshot,
      pax_count:             l.pax_count,
      leg_price:             l.leg_price,
      status_leg:            l.status_leg,
      acceptance_expires_at: l.acceptance_expires_at,
      created_at:            l.created_at,
      people_count:          l.pax_count,       // alias p/ compat. com telas antigas
      // Mesmo corte do feed: contato só depois do pagamento.
      customer:              (b && contatoLiberado(b) && customer)
                               ? { full_name: customer.full_name, phone: customer.phone } : null,
      customer_locked:       !(b && contatoLiberado(b)),
    };
  });
}

// Se o combo fechou (todas as pernas não-canceladas aceitas), avança o pedido
// para 'awaiting_payment' e notifica o cliente para pagar. Faz o papel que o
// design da 042 atribui a um trigger `recompute_booking_from_legs` — esse
// trigger NÃO existe na migration aplicada (conferido em 042); só existe
// `enforce_pay_after_all_legs`, que BLOQUEIA o avanço quando falta aceite, mas
// não o DISPARA sozinho. Ver Riscos/Objeções no handoff.
async function advanceBookingIfComboComplete(bookingId) {
  const { data: legs, error } = await supabase
    .from('booking_legs')
    .select('status_leg')
    .eq('booking_id', bookingId);
  if (error) throw error;

  const relevant = (legs || []).filter((l) => l.status_leg !== 'cancelled');
  const allAccepted = relevant.length > 0 && relevant.every((l) => l.status_leg === 'accepted');
  if (!allAccepted) return { advanced: false };

  const { data: booking, error: bErr } = await supabase
    .from('bookings')
    .select('id, user_id, booking_code, service_type, status_commercial, origin_text, destination_text, service_date, total_amount')
    .eq('id', bookingId)
    .single();
  if (bErr) throw bErr;
  if (booking.status_commercial !== 'awaiting_acceptance') return { advanced: false, booking };

  const { error: upErr } = await supabase
    .from('bookings')
    .update({ status_commercial: 'awaiting_payment' })
    .eq('id', bookingId);
  if (upErr) throw upErr;

  return { advanced: true, booking };
}

// ── GET /api/operator/bookings ─────────────────────────
// Retorna corridas disponíveis (sem operador) + corridas do operador logado.
//
// Janela de 24h:
//  • user_type='operator' → vê APENAS solicitações com
//    acceptance_expires_at > NOW() (dentro do prazo de aceite das coops).
//  • user_type='admin'    → vê TODAS: as do prazo e as expiradas (que o card
//    marca "Prazo esgotado"). Antes via só as expiradas, e o admin que opera
//    pelo app não tinha como aceitar um pedido novo — o cliente ficava sem a
//    opção de pagar. O aceite do admin já não tinha a trava do prazo, e as
//    pernas (fetchPendingLegs) já mostravam tudo para ele.
// Sem a migration 037 (coluna 42703), todo mundo vê tudo como antes.
// Os aluguéis que esta agência pode aceitar, com o período no lugar das pessoas.
async function comAluguel(agencia, lista) {
  if (!lista.length) return [];
  const pedidos = await pedidosDaAgencia(agencia);
  return lista.filter((b) => pedidos.has(b.id)).map((b) => { const p = pedidos.get(b.id); return { ...b, aluguel: p, people_count: null, acceptance_expires_at: p.aceite_ate, veiculos_pedidos: duracao(p.unidade, p.quantidade) }; });
}
router.get('/bookings', async (req, res, next) => {
  try {
    const isAdmin = req.user?.user_type === 'admin';
    const nowIso  = new Date().toISOString();

    // Cleanup oportunista — solicitações cuja data já passou sem ninguém
    // aceitar são canceladas pra não bagunçar nem coop nem admin.
    if (isAdmin) {
      // Dia em Jeri, não em UTC: depois das 21h o UTC já é amanhã, e o pedido
      // de hoje à noite era cancelado antes da hora.
      const today = hojeJeri();
      await supabase.from('bookings')
        .update({ status_commercial: 'cancelled', status_operational: 'cancelled' })
        .eq('status_commercial', 'awaiting_acceptance')
        .is('operator_id', null)
        .lt('service_date', today);
    }

    // Detecção lazy de expiradas: marca as que passaram de 24h e ainda não
    // tiveram aviso enviado ao admin. UPDATE first (race-safe) → pega os
    // ids retornados → dispara WhatsApp pra cada (fire-and-forget).
    try {
      // Pedido que nasceu no nome da agência (veículo próprio, no site oficial) e
      // ficou 24h sem resposta: volta para o admin resolver. O da loja não tem prazo.
      await supabase.from('bookings').update({ operator_id: null })
        .eq('status_commercial', 'awaiting_acceptance').not('operator_id', 'is', null).lt('acceptance_expires_at', nowIso);
      const { data: justExpired } = await supabase
        .from('bookings')
        .update({ admin_notified_expired_at: nowIso })
        .eq('status_commercial', 'awaiting_acceptance')
        .is('operator_id', null)
        .lt('acceptance_expires_at', nowIso)
        .is('admin_notified_expired_at', null)
        .select('id, booking_code, service_type, service_date, origin_text, destination_text');
      if (justExpired?.length) {
        const scoped = await scopedAgendaRows(supabase,justExpired.map(b=>b.id));
        for (const b of justExpired) {
          if (scoped.has(b.id)) continue;
          notifyAdminExpiredBooking(supabase, b).catch((err) =>
            console.error('[whatsapp] aviso admin expirada falhou:', err.message));
        }
      }
    } catch (err) {
      // Coluna admin_notified_expired_at pode não existir antes da migration 038.
      if (err?.code !== '42703') console.error('[operator/bookings] expiry sweep:', err.message);
    }

    // Busca TODAS as solicitações aguardando aceite (sem filtrar a janela no
    // SQL — o filtro .gt/.lt do PostgREST exclui NULL e já se mostrou frágil).
    // A partição da janela de 24h é feita em memória logo abaixo.
    let reqRes = await supabase.from('bookings').select(`${BOOKING_COLUMNS}, acceptance_expires_at, preferred_operator_id, priority_until`)
      .is('operator_id', null)
      .eq('status_commercial', 'awaiting_acceptance');
    if (reqRes.error?.code === '42703') {
      // Migration 037 não rodou — coluna não existe; busca sem ela.
      console.warn('[operator/bookings] coluna acceptance_expires_at ausente — rodar migration 037.');
      reqRes = await supabase.from('bookings').select(BOOKING_COLUMNS)
        .is('operator_id', null)
        .eq('status_commercial', 'awaiting_acceptance');
    }
    if (reqRes.error) throw reqRes.error

    const nowMs = Date.now();
    // Aluguel tem regra própria (quem tem o modelo livre naquele horário): entra adiante.
    const all   = (reqRes.data || []).filter((b) => !ehAluguel(b));
    // exp NULL → tratado como "dentro da janela" (visível pra coop): nunca
    // some por engano. Coop vê dentro do prazo; admin vê todas.
    const within  = all.filter((b) => !b.acceptance_expires_at || new Date(b.acceptance_expires_at).getTime() > nowMs);
    const expired = all.filter((b) =>  b.acceptance_expires_at && new Date(b.acceptance_expires_at).getTime() <= nowMs);
    let acceptanceRows = isAdmin ? all : within;

    // Janela de prioridade da lojinha (migration 102): dentro dela, o pedido só aparece
    // para o operador preferido; depois, entra na fila de todos. São 15 min para
    // a agência que criou o serviço (ou as de menor valor) e ~45s para o operador escolhido pelo cliente. Colunas ausentes (sem migration) → campo undefined → sem
    // efeito. Vale também para o admin, que agora vê os pedidos novos: a
    // promessa da janela exclusiva é do operador.
    const donas = await soPara(acceptanceRows);
    acceptanceRows = acceptanceRows.filter((b) => !donas.has(b.id) || donas.get(b.id).includes(req.user.id));

    // Serviço que este operador criou conserva prioridade e regras de veículo,
    // mas novos pedidos só aparecem nas regiões marcadas.
    const meus = isAdmin || !acceptanceRows.length ? new Set() : await servicosDoOperador(req.user.id, acceptanceRows);
    acceptanceRows = acceptanceRows.map((b) => (meus.has(b.service_id)
      ? { ...b, servico_proprio: true, prioridade_ate: b.priority_until && new Date(b.priority_until).getTime() > nowMs ? b.priority_until : null }
      // Serviço da Turiva em que ela tem o menor valor do site: os mesmos 15 minutos.
      : !isAdmin && (donas.has(b.id) || b.preferred_operator_id === req.user.id) && prioridadeLonga(b) ? { ...b, menor_valor: true, ...(donas.get(b.id)?.length > 1 ? { empate: true } : {}), prioridade_ate: new Date(b.priority_until).getTime() > nowMs ? b.priority_until : null } : b));

    console.log('[operator/bookings] role=%s aguardando=%d dentro_prazo=%d fora_prazo=%d mostra=%d',
      req.user?.user_type, all.length, within.length, expired.length, acceptanceRows.length);

    // Route marked standalone bookings separately; never fall back to the
    // old inferred-fleet logic if the scoped operator cannot be verified.
    const agendaRows = await scopedAgendaRows(supabase, acceptanceRows
      .filter(b => b.service_type === 'tour' && b.booking_mode === 'shared' && !b.order_group_id)
      .map(b => b.id));
    const agendaPending = (await Promise.all(acceptanceRows.filter(b=>agendaRows.has(b.id)).map(async b=>
      isAdmin || await getScopedAgendaOperator(supabase,agendaRows.get(b.id),req.user.id)
        ? {...b, shared_tour_agenda_only:true} : null)))
      .filter(Boolean);
    acceptanceRows = acceptanceRows.filter(b=>!agendaRows.has(b.id));

    // Filtro por MUNICÍPIO de atuação (migration 106): escala multi-estado — a
    // coop só vê solicitação cujo booking.region_id está entre os municípios que
    // ela atende. OPT-IN ESTRITO: sem município marcado, não vê novos pedidos.
    // Admin vê tudo. Reservas já atribuídas seguem no atendimento.
    // Guardo o meu conjunto para reusar no filtro do dispRes mais abaixo.
    let meusMunicipios; // undefined = ainda não buscado; null = coluna ausente
    // Fallback (reservas sem region_id): municípios do serviço. Reusado no dispRes.
    const serveMunicipio = (b, fb) => {
      if (b.region_id) return meusMunicipios.has(b.region_id);
      const set = fb?.get(b.id);
      return !!set && [...set].some((r) => meusMunicipios.has(r));
    };
    if (!isAdmin) {
      try {
        const { operatorRegionSets, serviceRegionIdsBatch } = await import('../services/fleet.js');
        const mapa = await operatorRegionSets(supabase, [req.user.id]);
        meusMunicipios = mapa?.get(req.user.id) || new Set();
        if (meusMunicipios) {
          // Só reservas SEM region_id caem no fallback pelos municípios do serviço.
          const semRegiao = acceptanceRows.filter((b) => !b.region_id);
          const fb = semRegiao.length ? await serviceRegionIdsBatch(supabase, semRegiao) : new Map();
          acceptanceRows = acceptanceRows.filter((b) => serveMunicipio(b, fb));
        }
      } catch (err) {
        console.error('[operator/bookings] filtro por município falhou op=%s err=%s — fila geral indisponível',
          req.user.id, err?.message);
        meusMunicipios = new Set();
        acceptanceRows = []; // Não ampliar acesso em falha de leitura.
      }
    }

    // Roteamento por veículo: comum é opt-out, restrito (requires_opt_in, ex.:
    // helicóptero) só para quem ativou, e o MODAL (076) e o COMBO (077) valem
    // junto. A regra mora em services/fleet.js e é a mesma das notificações, de
    // propósito: se divergirem, a agência recebe WhatsApp de um pedido que não
    // aparece na tela dela. Admin não é filtrado.
    if (!isAdmin && acceptanceRows.length > 0) {
      const semVeiculo = await reservasSemVeiculo(supabase, acceptanceRows, req.user.id, meus);
      acceptanceRows = acceptanceRows.filter((b) => !semVeiculo.has(b.id));
    }

    // dispRes: paid+awaiting_dispatch (sem operador) — fluxo antigo das cotações
    // já pagas. Mostramos pros dois (não tem janela de aceite aqui).
    const dispRes = await supabase.from('bookings').select(BOOKING_COLUMNS)
      .is('operator_id', null)
      .eq('status_commercial', 'paid')
      .eq('status_operational', 'awaiting_dispatch');
    if (dispRes.error) throw dispRes.error

    // Mesmo corte por município no fluxo antigo (paid+awaiting_dispatch), com o
    // mesmo fallback pelos municípios do serviço para reservas sem region_id.
    let dispFiltrado = dispRes.data || [];
    if (!isAdmin && meusMunicipios) {
      const { serviceRegionIdsBatch } = await import('../services/fleet.js');
      const semRegiao = dispFiltrado.filter((b) => !b.region_id);
      const fb = semRegiao.length ? await serviceRegionIdsBatch(supabase, semRegiao) : new Map();
      dispFiltrado = dispFiltrado.filter((b) => serveMunicipio(b, fb));
    }
    // Passeio ou rota que a agência desligou em Serviços: o pedido do site
    // oficial também não chega. Mesma regra dos avisos (fleet.js) e do aceite.
    const daFila = [...acceptanceRows, ...dispFiltrado];
    const desligadas = isAdmin ? new Set() : await reservasDesligadas(daFila, req.user.id);
    // Mensalidade vencida ou vendedor desativado: solicitação nova não aparece; as
    // já aceitas seguem em `mine`.
    const semNovos = req.mensalidadeVencida || req.vendedor?.pausado;
    const alugueis = semNovos || isAdmin || req.vendedor ? [] : await comAluguel(req.user.id, (reqRes.data || []).filter(ehAluguel));
    const pendingRaw = (semNovos ? [] : [...daFila.filter((b) => !desligadas.has(b.id)), ...agendaPending, ...alugueis])
      .filter(b => !isPrivateOperatorFixture(b.id) || canAcceptPrivateSharedTour(b.id, req.user))
      .sort((a, b) => new Date(a.created_at) - new Date(b.created_at))

    // Minhas corridas: aceitas, confirmadas/despachadas ou em andamento.
    // Inclui 'awaiting_dispatch' (estado após "Confirmar") e 'confirmed'/'en_route'
    // para a reserva NÃO sumir da lista da coop no meio do atendimento — é onde
    // ficam os botões Iniciar/Concluir.
    const { data: mineRaw, error: e2 } = await supabase
      .from('bookings').select(BOOKING_COLUMNS)
      .eq('operator_id', req.user.id)
      .in('status_operational', ['assigned', 'awaiting_dispatch', 'confirmed', 'en_route', 'in_progress'])
      .order('service_date', { ascending: true })

    if (e2) throw e2

    // Serviços JÁ CONCLUÍDOS que fazem parte de um PEDIDO (carrinho) ainda ativo
    // — para o card do pedido mostrar cada serviço com seu status (inclusive
    // "Concluído") até o pedido inteiro terminar. Escopo restrito aos grupos com
    // trabalho em aberto (não traz todo o histórico de concluídas).
    // Aluguel não é corrida: a entrega e a devolução ficam na aba Aluguel.
    let mineAll = (mineRaw || []).filter((b) => !ehAluguel(b))
    const activeGroupIds = [...new Set((mineRaw || []).map((b) => b.order_group_id).filter(Boolean))]
    if (activeGroupIds.length > 0) {
      const { data: doneInGroups } = await supabase
        .from('bookings').select(BOOKING_COLUMNS)
        .eq('operator_id', req.user.id)
        .eq('status_operational', 'completed')
        .in('order_group_id', activeGroupIds)
      if (doneInGroups?.length) mineAll = [...mineAll, ...doneInGroups]
    }

    // Pedidos que já nasceram no nome desta agência e esperam o aceite: feitos na
    // loja dela, ou no site oficial com veículo ou opcional dela. Não passam pelos
    // filtros da fila geral: só ela atende.
    const { data: minhasNovas, error: eLoja } = semNovos ? { data: [] } : await supabase
      .from('bookings').select(BOOKING_COLUMNS)
      .eq('operator_id', req.user.id).eq('status_commercial', 'awaiting_acceptance')
      .order('created_at', { ascending: true })
    if (eLoja) throw eLoja
    const daLoja = [...(minhasNovas || []).filter((b) => !ehAluguel(b)), ...(req.vendedor ? [] : await comAluguel(req.user.id, (minhasNovas || []).filter(ehAluguel)))];
    const naLoja = new Set();
    if (daLoja?.length) {
      const { donosDosPedidos } = await import('../services/lojaPedidos.js');
      for (const [tipo, servico] of [['passeio', 'tour'], ['translado', 'transfer'], ['aluguel', 'rental']]) {
        for (const id of (await donosDosPedidos(tipo, daLoja.filter((b) => b.service_type === servico).map((b) => b.id))).keys()) naLoja.add(id);
      }
    }
    pendingRaw.unshift(...(daLoja || []).map((b) => ({ ...b, ...(naLoja.has(b.id) ? { da_loja: true } : { servico_proprio: true, exclusivo: true }) })))

    // Vendedor com cidades definidas: só os pedidos novos delas.
    // Motorista de cooperativa: só os pedidos em que chegou a vez dele.
    const novos = await comFila(req, await dasCidades(req, pendingRaw));
    // Vendedor vê em andamento só o que ele atende; a agência vê tudo, com o nome de quem atende.
    mineAll = await comFila(req, await comVendedor(req, mineAll), { soMeus: false });
    const colegas = req.vendedor && !semNovos && !req.vendedor.motorista ? await attachServiceNames(await comColegas(req)) : undefined;

    const [pending, mine] = await Promise.all([
      attachCustomers(semReservasTeste(novos)).then(attachServiceNames).then((l) => comVeiculosPedidos(l)).then(rows => rows.map(b =>
        canAcceptPrivateSharedTour(b.id, req.user) ? { ...b, private_shared_tour: true } : b)),
      attachCustomers(semReservasTeste(mineAll)).then(attachServiceNames),
    ])

    // ── Flag OFF: resposta idêntica à de hoje (zero regressão). ───────────
    const legsEngineOn = await isBookingLegsEngineEnabled();
    if (!legsEngineOn) {
      return res.json({ pending, mine, colegas });
    }

    // ── Flag ON: pedidos com pernas (privativo/transfer de rota, Onda A)
    // saem da listagem "legacy" e passam a aparecer como pernas isoladas —
    // sem total do pedido, sem pernas irmãs. Pedidos sem pernas (compartilhado
    // /cotação, Onda B) continuam no formato antigo dentro do mesmo array,
    // marcados com kind:'booking' para o frontend discriminar.
    const legPending = semNovos ? [] : (await attachLegContext(await pernasDasCidades(req, await fetchPendingLegs({ isAdmin, operatorId: req.user.id })))).filter(l => !reservaTesteArquivada(l.booking_id));

    const legacyExclude = new Set(legPending.map((l) => l.booking_id));
    try {
      const ids = pending.map((b) => b.id);
      if (ids.length > 0) {
        const { data: withLegs, error } = await supabase
          .from('booking_legs').select('booking_id').in('booking_id', ids);
        if (error) throw error;
        for (const row of withLegs || []) legacyExclude.add(row.booking_id);
      }
    } catch (err) {
      console.error('[operator/bookings] checagem de pedidos com pernas falhou — fail-open (mantém legacy):', err.message);
    }

    const legacyPending = pending
      .filter((b) => !legacyExclude.has(b.id))
      .map((b) => ({ kind: 'booking', ...b }));

    res.json({
      engine:  'legs',
      pending: [...legPending.map((l) => ({ kind: 'leg', ...l })), ...legacyPending],
      mine:    mine.map((b) => ({ kind: 'booking', ...b })),
      colegas,
    });
  } catch (err) { next(err) }
})

// ── POST /api/operator/legs/:legId/accept ──────────────
// Aceite atômico POR PERNA (Etapa 2 / Onda A) — atrás da flag. UPDATE
// condicional garante "primeiro a aceitar vence": 0 linhas afetadas = a perna
// já foi aceita por outra coop, expirou, ou não existe mais.
router.post('/legs/:legId/accept', soNasCidades('perna', 'legId'), async (req, res, next) => {
  try {
    const legsEngineOn = await isBookingLegsEngineEnabled();
    if (!legsEngineOn) {
      return res.status(404).json({ error: 'Motor de pernas não habilitado' });
    }

    // Mesma exigência do aceite por reserva: sem Mercado Pago conectado, o
    // split não teria para onde mandar a parte do operador.
    if (req.user?.user_type !== 'admin') {
      const bloqueio = await mpGate(req.user.id);
      if (bloqueio) return res.status(409).json({ error: bloqueio });
      const pend = await pagamentoPendenteGate(req.user.id);
      if (pend) return res.status(409).json({ error: pend });
    }

    const isAdmin = req.user?.user_type === 'admin';
    const nowIso  = new Date().toISOString();

    // Roteamento (opt-out): uma coop não pode aceitar perna de um veículo que
    // ela desligou em operator_service_preferences. Admin não tem essa
    // restrição. É uma pré-checagem — a atomicidade do "primeiro a aceitar
    // vence" continua garantida pelo UPDATE condicional atômico abaixo.
    if (!isAdmin) {
      const { data: legRow, error: legErr } = await supabase
        .from('booking_legs')
        .select('vehicle_id, booking_id')
        .eq('id', req.params.legId)
        .maybeSingle();
      if (legErr) throw legErr;
      if (!legRow) return res.status(404).json({ error: 'Perna não encontrada' });

      const { data: bookingRegiao, error: bookingRegiaoErr } = await supabase
        .from('bookings').select('id, region_id, service_id, service_type')
        .eq('id', legRow.booking_id).maybeSingle();
      if (bookingRegiaoErr) throw bookingRegiaoErr;
      if (!bookingRegiao) return res.status(404).json({ error: 'Reserva da perna não encontrada' });
      if (!(await operatorMayAcceptBookingsInRegions(supabase, req.user.id, [bookingRegiao]))) {
        return res.status(403).json({ error: 'Este serviço está fora dos seus municípios de atuação.' });
      }
      if ((await reservasDesligadas([bookingRegiao], req.user.id, supabase, { pedido: false })).size) return res.status(409).json({ error: SERVICO_DESLIGADO });

      const { data: disabled, error: prefErr } = await supabase
        .from('operator_service_preferences')
        .select('id')
        .eq('operator_id', req.user.id)
        .eq('entity_type', 'vehicle')
        .eq('entity_id',   legRow.vehicle_id)
        .eq('is_active',   false)
        .maybeSingle();
      if (prefErr) throw prefErr;
      if (disabled) {
        return res.status(403).json({ error: 'Este veículo não é operado por você' });
      }

      // Mesma checagem no MODAL: a coop não aceita perna de um meio que não
      // opera. Sem isto, ela não veria a perna no feed mas conseguiria aceitar
      // por link direto — e a execução cairia em quem não tem o veículo.
      try {
        const { modalIdByVehicle, modalIdsOf, modalPrefs, operatorServesModals } =
          await import('../services/fleet.js');
        const modalPorVeiculo = await modalIdByVehicle(supabase, [legRow.vehicle_id]);
        const doVeiculo = modalIdsOf([legRow.vehicle_id], modalPorVeiculo);
        if (doVeiculo.size > 0) {
          const desativados = await modalPrefs(supabase, [...doVeiculo], [req.user.id]);
          if (!operatorServesModals(req.user.id, doVeiculo, desativados)) {
            return res.status(403).json({ error: 'Este meio de operação não é atendido por você' });
          }
        }
      } catch (err) {
        // Fail-open: erro na checagem não bloqueia aceite legítimo.
        console.error('[operator/legs] checagem de modal falhou op=%s err=%s', req.user.id, err?.message);
      }
    }

    let q = supabase
      .from('booking_legs')
      .update({ operator_id: req.user.id, status_leg: 'accepted' })
      .eq('id', req.params.legId)
      .is('operator_id', null)
      .eq('status_leg', 'awaiting_acceptance');
    if (!isAdmin) q = q.gt('acceptance_expires_at', nowIso);

    const { data, error } = await q.select(
      'id, booking_id, leg_number, vehicle_name_snapshot, leg_price, acceptance_expires_at'
    );
    if (error) throw error;

    if (!data || data.length === 0) {
      return res.status(409).json({ error: 'Perna já aceita, expirada ou indisponível' });
    }

    const leg = data[0];
    await registrarAtendimento(req, [leg.booking_id], { primeiro: true });

    // Fecha o combo? Se todas as pernas não-canceladas já estão aceitas, avança
    // para awaiting_payment. Em qualquer caso (parcial OU completo), grava o
    // prazo de pagamento e notifica o cliente (R3 — checkout parcial). O aviso e
    // o prazo são idempotentes: só disparam no PRIMEIRO aceite do pedido.
    let comboComplete = false;
    try {
      const { advanced, booking } = await advanceBookingIfComboComplete(leg.booking_id);
      comboComplete = advanced;

      // Prazo de pagamento + notificação (parcial ou completo) — idempotente.
      await ensurePaymentDeadlineAndNotify(leg.booking_id, { comboComplete: advanced });

      // WhatsApp só no combo completo (mantém o comportamento anterior).
      if (advanced && booking) {
        notifyClientBookingAccepted(supabase, {
          id: booking.id, booking_code: booking.booking_code, user_id: booking.user_id,
          service_type: booking.service_type, service_date: booking.service_date,
          total_amount: booking.total_amount,
          origin_text: booking.origin_text, destination_text: booking.destination_text,
        }).catch((err) => console.error('[whatsapp] aviso cliente combo completo falhou:', err.message));
      }
    } catch (err) {
      // Não derruba o aceite (já commitado) por falha ao avançar/notificar —
      // loga para investigação; o pedido fica visível na Central do admin.
      console.error('[operator/legs] pós-aceite falhou leg=%s err=%s', leg.id, err.message);
    }

    res.json({ ok: true, leg, combo_complete: comboComplete });
  } catch (err) { next(err) }
})

// ── POST /api/operator/bookings/group/:groupId/accept ──
// Carrinho universal: o pedido inteiro é UMA solicitação. O operador aceita
// TODOS os serviços do grupo de uma vez (atômico, tudo-ou-nada) — nada de item
// aceito solto, pendente, ou pego por outra coop. A coop que aceita executa o
// pedido inteiro. Motor de pernas OFF: os itens são bookings (sem pernas).
// Registrado ANTES de /bookings/:id/accept (rota mais específica).
router.post('/bookings/group/:groupId/accept', soNasCidades('pedido', 'groupId'), naFila('pedido', 'groupId'), async (req, res, next) => {
  try {
    const gid     = req.params.groupId
    const isAdmin = req.user?.user_type === 'admin'
    const nowIso  = new Date().toISOString()

    // Mesma exigência dos demais aceites.
    if (!isAdmin) {
      const bloqueio = await mpGate(req.user.id)
      if (bloqueio) return res.status(409).json({ error: bloqueio })
      const pend = await pagamentoPendenteGate(req.user.id)
      if (pend) return res.status(409).json({ error: pend })
    }

    const { data: groupRows, error: gErr } = await supabase
      .from('bookings')
      .select('id, booking_code, user_id, service_type, service_id, region_id, operator_id, status_commercial, status_operational')
      .eq('order_group_id', gid)
    if (gErr) throw gErr
    if (!groupRows || groupRows.length === 0) {
      return res.status(404).json({ error: 'Pedido não encontrado.' })
    }

    // Itens vivos do pedido (ignora cancelados/expirados).
    if (groupRows.some(b => isPrivateOperatorFixture(b.id))) {
      return res.status(409).json({ error: 'Não é possível aceitar um grupo desta homologação.' });
    }
    const alive = groupRows.filter(
      (b) => !['cancelled', 'expired'].includes(b.status_commercial) && b.status_operational !== 'cancelled'
    )

    // Não basta a listagem ter filtrado o pedido. Revalidar TODOS os serviços
    // diretamente no POST, inclusive quando o id do carrinho veio de fora.
    // Pedido feito na loja desta agência já nasce no nome dela: só falta o aceite.
    const daLoja = alive.some((b) => b.operator_id === req.user.id && b.status_commercial === 'awaiting_acceptance')
    if (!isAdmin && !daLoja && alive.length > 0) {
      const meus = await servicosDoOperador(req.user.id, alive), deFora = alive.filter((b) => b.operator_id !== req.user.id);
      if (deFora.length && !(await operatorMayAcceptBookingsInRegions(supabase, req.user.id, deFora))) {
        return res.status(403).json({ error: 'O pedido possui serviço fora dos seus municípios de atuação.' });
      }
      const espera = await reservadaParaOutra(alive.map((b) => b.id), req.user.id);
      if (espera) return res.status(409).json({ error: espera });
      const abertos = alive.filter((b) => !b.operator_id);
      if ((await reservasDesligadas(abertos, req.user.id)).size) return res.status(409).json({ error: PEDIDO_COM_DESLIGADO });
      if ((await reservasSemVeiculo(supabase, abertos, req.user.id, meus)).size) return res.status(409).json({ error: VEICULO_DESLIGADO });
    }

    // Tudo-ou-nada: se qualquer parte já está com OUTRO operador, ninguém
    // mais pega — o pedido é uma unidade só.
    if (alive.some((b) => b.operator_id && b.operator_id !== req.user.id)) {
      return res.status(409).json({ error: 'Este pedido já foi aceito por outro operador.' })
    }

    // Aceite atômico: um único UPDATE atribui TODAS as reservas aguardando
    // aceite a esta coop e as deixa prontas para pagar.
    let upd = supabase
      .from('bookings')
      .update({ operator_id: req.user.id, status_commercial: 'awaiting_payment', status_operational: 'assigned' })
      .eq('order_group_id', gid)
      .eq('status_commercial', 'awaiting_acceptance')
    upd = daLoja ? upd.eq('operator_id', req.user.id) : upd.is('operator_id', null)
    if (!isAdmin && !daLoja) upd = upd.gt('acceptance_expires_at', nowIso)

    let resAccept = await upd.select('id, booking_code, user_id, service_type')
    if (resAccept.error?.code === '42703') {
      resAccept = await supabase.from('bookings')
        .update({ operator_id: req.user.id, status_commercial: 'awaiting_payment', status_operational: 'assigned' })
        .eq('order_group_id', gid).is('operator_id', null).eq('status_commercial', 'awaiting_acceptance')
        .select('id, booking_code, user_id, service_type')
    }
    if (resAccept.error) throw resAccept.error
    const accepted    = resAccept.data || []
    const mineAlready = alive.filter((b) => b.operator_id === req.user.id).length

    // O pedido já é da agência, mas quem aceitou foi outra pessoa da equipe.
    if (accepted.length === 0 && req.vendedor && alive.length) {
      return res.status(409).json({ error: await quemChegouAntes(req, alive[0].id) || 'Este pedido já foi aceito por outro operador.' })
    }
    if (accepted.length) await registrarAtendimento(req, alive.map((b) => b.id))
    if (accepted.length === 0 && mineAlready === 0) {
      return res.status(409).json({
        error: 'Nenhum serviço do pedido está disponível para aceite (pode ter expirado).',
      })
    }

    // Avisa o cliente UMA vez pelo pedido inteiro (não por serviço). Só o aviso
    // in-app: o template de WhatsApp é de reserva ÚNICA (data/valor/rota) e não
    // descreve um pedido de N serviços — evitamos mensagem com dados vazios.
    const anyB = accepted[0]
    if (anyB) {
      notifyUser({
        userId:      anyB.user_id,
        bookingId:   anyB.id,
        templateKey: 'booking_accepted',
        title:       'Operador aceitou seu pedido! 🎉',
        body:        `Um operador aceitou os ${accepted.length} serviço(s) do seu pedido. Pague tudo junto para confirmar.`,
      })
    }

    res.json({ ok: true, accepted_count: accepted.length, total_items: alive.length })
  } catch (err) { next(err) }
})

// ── POST /api/operator/bookings/:id/accept ─────────────
// Aceite atômico: a primeira operador a aceitar pega a solicitação (ANTES do
// pagamento). A reserva passa para 'awaiting_payment' e o cliente é avisado para
// pagar. O split automático será possível porque o operador já está definida.
router.post('/bookings/:id/accept', aceitarSeAluguel, soNasCidades('reserva'), bloquearOperacaoTesteArquivado, naFila('reserva'), createPrivateSharedTourRpcAcceptance({ db: supabase }), async (req, res, next) => {
  if (isPrivateOperatorFixture(req.params.id)) return res.status(404).json({ error: 'Solicitação fora desta sessão.' });
  try {
    const SELECT = 'id, booking_code, user_id, service_type'

    // Tentativa 1 — fluxo novo: solicitação aguardando aceite → vai para pagamento.
    const isAdmin = req.user?.user_type === 'admin'
    const nowIso  = new Date().toISOString()

    const agenda = (await scopedAgendaRows(supabase,[req.params.id])).get(req.params.id);
    if (agenda && !(await getScopedAgendaOperator(supabase,agenda,req.user.id))) {
      return res.status(403).json({ error: 'Solicitação compartilhada reservada ao operador autorizado.' });
    }

    // Pedido feito na loja desta agência: já é dela, só falta o "sim".
    const { data: daLoja, error: eLoja } = await supabase.from('bookings').select('id')
      .eq('id', req.params.id).eq('operator_id', req.user.id).eq('status_commercial', 'awaiting_acceptance').maybeSingle();
    if (eLoja) throw eLoja;

    // Revalida o município ANTES da atribuição atômica. Um POST direto com
    // ID de reserva de outra cidade não pode contornar o filtro da fila.
    if (!isAdmin && !daLoja) {
      const { data: bookingRegiao, error: bookingRegiaoErr } = await supabase
        .from('bookings').select('id, region_id, service_id, service_type, order_group_id, status_commercial')
        .eq('id', req.params.id).maybeSingle();
      if (bookingRegiaoErr) throw bookingRegiaoErr;
      if (!bookingRegiao) return res.status(404).json({ error: 'Reserva não encontrada.' });
      const minhas = await servicosDoOperador(req.user.id, [bookingRegiao]);
      if (!(await operatorMayAcceptBookingsInRegions(supabase, req.user.id, [bookingRegiao]))) {
        return res.status(403).json({ error: 'Este serviço está fora dos seus municípios de atuação.' });
      }

      const bloqueio = await mpGate(req.user.id)
      if (bloqueio) return res.status(409).json({ error: bloqueio })
      const pend = await pagamentoPendenteGate(req.user.id)
      if (pend) return res.status(409).json({ error: pend })

      // Janela de prioridade (102): só o operador preferido aceita dentro dela.
      const espera = await reservadaParaOutra([req.params.id], req.user.id);
      if (espera) return res.status(409).json({ error: espera });

      if (!agenda && (await reservasDesligadas([bookingRegiao], req.user.id)).size) {
        return res.status(409).json({ error: bookingRegiao.order_group_id ? PEDIDO_COM_DESLIGADO : SERVICO_DESLIGADO });
      }
      if (!agenda && bookingRegiao.status_commercial === 'awaiting_acceptance' && (await reservasSemVeiculo(supabase, [bookingRegiao], req.user.id, minhas)).size) {
        return res.status(409).json({ error: VEICULO_DESLIGADO });
      }
    }

    // Motor de pernas ON: pedidos com booking_legs (privativo/transfer de
    // rota, Onda A) NÃO podem mais ser aceitos por booking inteiro — cada
    // perna é roteada e aceita separadamente (ver POST /legs/:legId/accept).
    // Sem essa guarda a trava do banco (enforce_pay_after_all_legs) já
    // bloquearia a transição, mas com um erro 500 cru; aqui devolvemos uma
    // mensagem clara. Pedidos sem pernas (compartilhado/cotação, Onda B)
    // seguem 100% pelo caminho antigo, mesmo com a flag ligada.
    if (await isBookingLegsEngineEnabled()) {
      const { count, error: legsCheckErr } = await supabase
        .from('booking_legs')
        .select('id', { count: 'exact', head: true })
        .eq('booking_id', req.params.id);
      if (!legsCheckErr && count > 0) {
        return res.status(409).json({
          error: 'Este pedido usa o motor de pernas — aceite cada perna individualmente em POST /api/operator/legs/:legId/accept',
        });
      }
    }

    let acceptQuery = supabase
      .from('bookings')
      .update({
        operator_id:        req.user.id,
        status_commercial:  'awaiting_payment',
        status_operational: 'assigned',
      })
      .eq('id', req.params.id)
      .eq('status_commercial', 'awaiting_acceptance')
    acceptQuery = daLoja ? acceptQuery.eq('operator_id', req.user.id) : acceptQuery.is('operator_id', null)
    // Coop só aceita dentro do prazo de 24h. Admin assume sem restrição
    // (justamente as expiradas que coop não pegou).
    if (!isAdmin && !daLoja) acceptQuery = acceptQuery.gt('acceptance_expires_at', nowIso)

    let resAccept = await acceptQuery.select(SELECT)
    if (resAccept.error?.code === '42703') {
      // Migration 037 ainda não rodou — aceita sem checar janela.
      resAccept = await supabase.from('bookings')
        .update({ operator_id: req.user.id, status_commercial: 'awaiting_payment', status_operational: 'assigned' })
        .eq('id', req.params.id)
        .is('operator_id', null)
        .eq('status_commercial', 'awaiting_acceptance')
        .select(SELECT)
    }
    let { data, error } = resAccept
    if (error) throw error

    // Tentativa 2 — fluxo antigo / cotação já paga: aguardando despacho → só atribui.
    let alreadyPaid = false
    if (!agenda && (!data || data.length === 0)) {
      const r2 = await supabase
        .from('bookings')
        .update({
          operator_id:        req.user.id,
          status_operational: 'assigned',
        })
        .eq('id', req.params.id)
        .is('operator_id', null)
        .eq('status_commercial', 'paid')
        .eq('status_operational', 'awaiting_dispatch')
        .select(SELECT)
      if (r2.error) throw r2.error
      data = r2.data
      alreadyPaid = true
    }

    // Array vazio = outro operador aceitou primeiro (condição de corrida)
    if (!data || data.length === 0) {
      return res.status(409).json({ error: await quemChegouAntes(req, req.params.id) || 'Reserva já foi aceita por outro operador' })
    }

    const b = data[0]
    await registrarAtendimento(req, [b.id])
    if (agenda) return res.json({ ok: true, booking: b });
    notifyUser({
      userId:      b.user_id,
      bookingId:   b.id,
      templateKey: 'booking_accepted',
      title:       alreadyPaid ? 'Reserva confirmada 🎉' : 'Operador aceitou! 🎉',
      body:        alreadyPaid
        ? `Um operador aceitou seu ${serviceLabel(b.service_type)} (${b.booking_code}). Tudo certo para a data marcada!`
        : `Um operador aceitou seu ${serviceLabel(b.service_type)} (${b.booking_code}). Pague para confirmar a reserva.`,
    })

    // WhatsApp pro cliente: só no fluxo novo (aguardava aceite → agora paga).
    // No fluxo antigo (alreadyPaid) já estava pago, então não precisa cobrar.
    if (!alreadyPaid) {
      const { data: full } = await supabase.from('bookings')
        .select('id, booking_code, user_id, service_type, service_date, total_amount, origin_text, destination_text')
        .eq('id', b.id).maybeSingle()
      if (full) notifyClientBookingAccepted(supabase, full).catch((err) =>
        console.error('[whatsapp] aviso cliente aceite falhou:', err.message))
    }

    res.json({ ok: true, booking: b })
  } catch (err) { next(err) }
})

// ── POST /api/operator/bookings/:id/recusar ────────────
// Só pedido da própria loja, ainda sem aceite nem pagamento. Na fila geral não
// existe recusa (outro operador pega); aqui o cliente ficaria esperando à toa.
// Pedido com vários serviços é um só: recusa todos.
router.post('/bookings/:id/recusar', async (req, res, next) => {
  try {
    const { data: alvo, error: eAlvo } = await supabase.from('bookings').select('id, order_group_id')
      .eq('id', req.params.id).eq('operator_id', req.user.id).eq('status_commercial', 'awaiting_acceptance').maybeSingle();
    if (eAlvo) throw eAlvo;
    if (!alvo) return res.status(409).json({ error: 'Este pedido não está mais aguardando a sua resposta.' });
    let q = supabase.from('bookings').update({ status_commercial: 'cancelled', status_operational: 'cancelled' })
      .eq('operator_id', req.user.id).eq('status_commercial', 'awaiting_acceptance');
    q = alvo.order_group_id ? q.eq('order_group_id', alvo.order_group_id) : q.eq('id', alvo.id);
    const { data, error } = await q.select('id, booking_code, user_id, service_type');
    if (error) throw error;
    const b = data?.[0];
    if (!b) return res.status(409).json({ error: 'Este pedido não está mais aguardando a sua resposta.' });
    // Cupom usado no pedido volta a valer.
    await supabase.from('coupon_redemptions').delete().in('booking_id', data.map((x) => x.id)).then(() => {}, () => {});
    notifyUser({ userId: b.user_id, bookingId: b.id, templateKey: 'booking_cancelled', title: 'A agência não pode atender',
      body: `Seu ${data.length > 1 ? 'pedido' : serviceLabel(b.service_type)} (${b.booking_code}) não pôde ser aceito. Nada foi cobrado: escolha outra data ou fale com a agência.` });
    res.json({ ok: true, recusados: data.length });
  } catch (err) { next(err) }
})

// ── POST /api/operator/bookings/:id/start ──────────────
router.post('/bookings/:id/start', bloquearOperacaoTesteArquivado, async (req, res, next) => {
  try {
    if (isPrivateOperatorFixture(req.params.id)) {
      res.set('Cache-Control', 'private, no-store');
      if (!canRunTransferFixture(req.params.id, req.user)) return res.status(404).json({ error: 'Reserva fora deste piloto.' });
      const { data: state, error } = await supabase.rpc('start_private_transfer_operation', {
        p_booking: req.params.id, p_actor: req.user.id,
      });
      if (error) return res.status(503).json({ error: 'Não foi possível consultar a autorização para iniciar o transfer.' });
      if (state === 'not_eligible') return res.status(404).json({ error: 'Reserva fora deste piloto.' });
      if (state !== 'started') return res.status(409).json({ error: 'Registre o despacho do piloto antes de iniciar.' });
      return res.json({ ok: true });
    }
    const diretoWhatsapp = (await fechamentosWhatsapp(supabase, [req.params.id])).has(req.params.id);
    if (diretoWhatsapp) {
      const { data: despacho, error } = await supabase.from('operational_assignments')
        .select('driver_name,driver_phone,real_vehicle_text,executor_role')
        .eq('booking_id', req.params.id).order('updated_at', { ascending: false }).limit(1).maybeSingle()
      if (error) throw error
      if (!despacho?.driver_name || !despacho?.driver_phone || (despacho.executor_role !== 'guide' && !despacho.real_vehicle_text)) {
        return res.status(409).json({ error: 'Despache a reserva antes de iniciar.' })
      }
    }
    // Marca a corrida como em andamento.
    const iniciar = supabase
      .from('bookings')
      .update({ status_operational: 'in_progress' })
      .eq('id', req.params.id)
      .eq('operator_id', req.user.id)
      .eq('status_commercial', 'paid')
      .select('id, user_id, service_type, booking_code, service_date, service_time, origin_text, destination_text, pickup_place_name, pickup_latitude, pickup_longitude')
    // Em andamento ou concluída não começa de novo: o cliente e o motorista
    // receberiam os mesmos avisos outra vez.
    const { data, error } = await (diretoWhatsapp ? iniciar.in('status_operational', ['assigned', 'en_route'])
      : iniciar.not('status_operational', 'in', '(in_progress,completed)'))

    if(error?.message==='sinal_sem_despacho')return res.status(409).json({error:'Despache a corrida com nome, telefone e veículo antes de iniciar.'})
    if(['sinal_em_revisao','wa_cancelamento_em_revisao'].includes(error?.message))return res.status(409).json({error:'Confira o sinal e a revisão do cancelamento com o Admin.'})
    if (error) throw error
    if (!data || data.length === 0) {
      const { data: atual } = await supabase.from('bookings').select('status_operational')
        .eq('id', req.params.id).eq('operator_id', req.user.id).maybeSingle()
      if (atual?.status_operational === 'in_progress') return res.json({ ok: true, ja_iniciada: true })
      if (atual?.status_operational === 'completed') return res.status(409).json({ error: 'Este serviço já foi concluído.' })
      return res.status(409).json({ error: 'Aguardando o pagamento do cliente para iniciar a corrida.' })
    }
    const b = data?.[0]

    // PIN de conclusão (096): 4 dígitos gerados ao iniciar, exibidos SÓ no app
    // do cliente. Só grava se ainda não houver um (guard `.is null`) — reiniciar
    // NÃO troca o código já informado ao motorista, e chamadas concorrentes não
    // sobrescrevem. Coluna ausente (migração pendente) ou qualquer erro é
    // ignorado: a corrida iniciou e o resto segue, só sem a trava.
    let pinAtual = null
    if (b && !diretoWhatsapp) {
      const pin = String(Math.floor(1000 + Math.random() * 9000))
      await supabase
        .from('bookings')
        .update({ completion_pin: pin })
        .eq('id', b.id)
        .is('completion_pin', null)
        .then(() => {}, () => {})
      // Lê o PIN efetivo (o recém-gerado, ou o que já existia num reinício) para
      // avisar o cliente com o código real. Coluna ausente → segue sem PIN.
      const { data: pinRow } = await supabase
        .from('bookings').select('completion_pin').eq('id', b.id).maybeSingle()
        .then((r) => r, () => ({ data: null }))
      pinAtual = pinRow?.completion_pin || null
    }
    if (b) notifyUser({
      userId:      b.user_id,
      bookingId:   b.id,
      templateKey: 'booking_in_progress',
      title:       'Seu serviço começou 🚀',
      body:        `Seu ${serviceLabel(b.service_type)} (${b.booking_code}) está em andamento. Bom passeio!`,
    })
    // Notificação dedicada do código de conclusão (096): chega no aparelho do
    // cliente com o PIN e o aviso de segurança.
    if (b && pinAtual) notifyUser({
      userId:      b.user_id,
      bookingId:   b.id,
      templateKey: 'completion_pin',
      title:       `Seu código de conclusão: ${pinAtual} 🔐`,
      body:        `Informe o código ${pinAtual} SOMENTE ao motorista, e só ao final do serviço. Por segurança, nunca compartilhe por telefone, mensagem ou com terceiros.`,
    })
    // WhatsApp de embarque confirmado (best-effort).
    if (b) notifyClientRideStarted(supabase, b).catch((err) =>
      console.error('[whatsapp] aviso a caminho falhou:', err.message))
    // Na cotação pelo WhatsApp, não reenvia instruções de chegada após o embarque.
    if (b) notifyDriverRideStarted(supabase, b, { embarqueConfirmado: diretoWhatsapp }).catch((err) =>
      console.error('[whatsapp] pin ao motorista (início) falhou:', err.message))
    res.json({ ok: true })
  } catch (err) { next(err) }
})

// ── POST /api/operator/bookings/:id/confirm ───────────
// Operador confirma com o cliente → booking vai para a fila de despacho.
// Só é permitido após o pagamento do cliente.
router.post('/bookings/:id/confirm', bloquearOperacaoTesteArquivado, async (req, res, next) => {
  if (isPrivateOperatorFixture(req.params.id)) return res.status(409).json({ error: 'Ação indisponível nesta homologação.' });
  try {
    const { data, error } = await supabase
      .from('bookings')
      .update({ status_operational: 'awaiting_dispatch' })
      .eq('id', req.params.id)
      .eq('operator_id', req.user.id)
      .eq('status_commercial', 'paid')
      .select('id')

    if (error) throw error
    if (!data || data.length === 0) {
      return res.status(409).json({ error: 'Aguardando o pagamento do cliente para confirmar.' })
    }
    res.json({ ok: true })
  } catch (err) { next(err) }
})

// ── Executor da corrida (081) ─────────────────────────
// Grava, no despacho da reserva, quem de fato executou — com documento e chave
// PIX, que é o que falta para o admin fazer o repasse (079/080).
//
// Escreve no `operational_assignments` de propósito, em vez de criar um cadastro
// próprio: o despacho JÁ é o registro de quem foi a campo (nome, WhatsApp e
// veículo, obrigatórios desde a 017). Uma tabela paralela divergiria dele.
const CAMPOS_EXECUTOR = {
  driver_name:         'name',
  driver_phone:        'phone',
  driver_document:     'document',
  driver_pix_key:      'pix_key',
  driver_pix_key_type: 'pix_key_type',
}

async function registrarExecutor(req, bookingId) {
  if (!bookingId) return

  const patch = {}
  for (const [coluna, campo] of Object.entries(CAMPOS_EXECUTOR)) {
    const v = req.body?.executor?.[campo]
    if (v !== undefined) patch[coluna] = (typeof v === 'string' ? v.trim() : v) || null
  }
  // Nada informado: a conclusão continua valendo, só não confirma executor.
  // Não é erro — o operador pode concluir e acertar o repasse depois.
  if (Object.keys(patch).length === 0) return
  // Vendedor não informa documento nem Pix: valem os que a agência já usou.
  if (req.vendedor) Object.assign(patch, await executorDaAgencia(req.user.id, patch))

  patch.executed_confirmed_at = new Date().toISOString()
  patch.executed_confirmed_by = req.vendedor?.id || req.user.id
  patch.updated_at            = new Date().toISOString()

  // Pega o despacho mais recente da reserva. Nada impede duas linhas para a
  // mesma reserva (não há UNIQUE em booking_id), e `.maybeSingle()` daria erro
  // em vez de escolher — o que derrubaria a confirmação por um detalhe.
  let { data: despachos, error: eBusca } = await supabase
    .from('operational_assignments')
    .select('id, driver_name, driver_document, driver_pix_key, driver_pix_key_type')
    .eq('booking_id', bookingId)
    .order('updated_at', { ascending: false })
    .limit(1)
  // Sem a 081 as colunas novas não existem: busca só o id, que é o necessário
  // para atualizar. O repasse ao executor fica de fora, como deve.
  if (eBusca?.code === '42703') {
    ({ data: despachos, error: eBusca } = await supabase
      .from('operational_assignments')
      .select('id').eq('booking_id', bookingId)
      .order('updated_at', { ascending: false }).limit(1))
  }
  if (eBusca) throw eBusca

  const alvo = despachos?.[0]
  const { error } = alvo
    ? await supabase.from('operational_assignments').update(patch).eq('id', alvo.id)
    : await supabase.from('operational_assignments').insert({
        ...patch,
        booking_id:                bookingId,
        assigned_operator_user_id: req.user.id,
        assignment_status:         'completed',
      })

  // 42703 = coluna ausente (migration 081 pendente). Não é erro de operação:
  // a corrida foi concluída e o resto do despacho continua intacto.
  if (error && error.code !== '42703') throw error

  // Agora que se sabe quem foi a campo, lança o que a plataforma deve a essa
  // pessoa (082). Só sai em modais que o admin configurou para dividir — a
  // própria função decide, e não faz nada quando não é o caso.
  // Vale o que ficou gravado: o que veio na confirmação, e para o que ela não
  // mencionou, o que o despacho já tinha. Usar só o `patch` mandaria o repasse
  // sem chave PIX quando o operador confirmou o nome sem reabrir o resto.
  const executor = {
    name:         patch.driver_name         ?? alvo?.driver_name,
    document:     patch.driver_document     ?? alvo?.driver_document,
    pix_key:      patch.driver_pix_key      ?? alvo?.driver_pix_key,
    pix_key_type: patch.driver_pix_key_type ?? alvo?.driver_pix_key_type,
  }
  const { gerarRepasseExecucao } = await import('../services/payouts.js')
  await gerarRepasseExecucao(bookingId, executor)
}

// ── GET /api/operator/executores ──────────────────────
// Quem este operador já mandou a campo antes, para preencher de novo sem
// redigitar. Redigitar chave PIX a cada corrida é onde o dinheiro vai para a
// conta errada.
router.get('/executores', async (req, res, next) => {
  try {
    // Cooperativa: quem executa é o motorista, com os dados do cadastro dele.
    const daFila = await executoresDaFila(req.user.id, req.vendedor?.id)
    if (req.vendedor && daFila.length) return res.json(daFila.map(({ document: _d, pix_key: _p, pix_key_type: _t, ...m }) => m)) // eslint-disable-line no-unused-vars
    const { data, error } = await supabase
      .from('operational_assignments')
      .select('driver_name, driver_phone, driver_document, driver_pix_key, driver_pix_key_type, updated_at')
      .eq('assigned_operator_user_id', req.user.id)
      .not('driver_name', 'is', null)
      .order('updated_at', { ascending: false })
      .limit(200)
    // Sem a 081 as colunas não existem: devolve vazio em vez de 500, e a tela
    // segue funcionando com digitação manual.
    if (error) {
      if (error.code === '42703') return res.json([])
      throw error
    }

    // Um por nome, ficando com o registro MAIS RECENTE — se o motorista trocou
    // de chave PIX, é a nova que deve aparecer.
    const porNome = new Map(daFila.map((m) => [m.name.trim().toLowerCase(), m]))
    for (const a of data || []) {
      const nome = (a.driver_name || '').trim()
      if (!nome || porNome.has(nome.toLowerCase())) continue
      porNome.set(nome.toLowerCase(), {
        name:         nome,
        phone:        a.driver_phone    || '',
        document:     a.driver_document || '',
        pix_key:      a.driver_pix_key  || '',
        pix_key_type: a.driver_pix_key_type || '',
      })
    }
    // Documento e chave Pix do executor são da agência.
    res.json([...porNome.values()].slice(0, 30 + daFila.length).map((x) => (req.vendedor ? { name: x.name, phone: x.phone } : x)))
  } catch (err) { next(err) }
})

// ── POST /api/operator/bookings/:id/complete ──────────
// Aceita, opcionalmente, a CONFIRMAÇÃO de quem executou (081): nome, documento
// e chave PIX. É o que a tela de repasses mostra para o admin saber a quem
// pagar. Vem aqui, e não só no despacho, porque quem foi a campo pode não ser
// quem foi escalado — e o que interessa para o repasse é quem rodou.
router.post('/bookings/:id/complete', bloquearOperacaoTesteArquivado, async (req, res, next) => {
  try {
    if (isPrivateOperatorFixture(req.params.id)) {
      res.set('Cache-Control', 'private, no-store');
      if (!canRunTransferFixture(req.params.id, req.user)) return res.status(404).json({ error: 'Reserva fora deste piloto.' });
      let state;
      try {
        state = await managedTransferComplete(supabase, req.params.id, req.user.id,
          typeof req.body?.pin === 'string' ? req.body.pin.trim() : '');
      } catch {
        return res.status(503).json({ error: 'Não foi possível verificar o PIN do piloto.' });
      }
      if (state === 'completed' || state === 'already_completed') return res.json({ ok: true, already: state === 'already_completed' });
      const [status, error] = Object.hasOwn(fleetCompletionErrors, state) ? fleetCompletionErrors[state]
        : [503, 'Não foi possível verificar o PIN do piloto.'];
      return res.status(status).json({ error });
    }
    // Trava do PIN (096): busca a reserva do operador e confere o código.
    // Se a coluna não existir (migração pendente), `alvo.completion_pin` vem
    // undefined e a conclusão segue sem trava, como antes.
    let { data: alvo, error: eAlvo } = await supabase
      .from('bookings')
      .select('id, completion_pin')
      .eq('id', req.params.id)
      .eq('operator_id', req.user.id)
      .eq('status_commercial', 'paid')
      .maybeSingle()
    if (eAlvo && eAlvo.code === '42703') {
      ({ data: alvo, error: eAlvo } = await supabase
        .from('bookings')
        .select('id')
        .eq('id', req.params.id)
        .eq('operator_id', req.user.id)
        .eq('status_commercial', 'paid')
        .maybeSingle())
    }
    if (eAlvo) throw eAlvo
    if (!alvo) {
      return res.status(409).json({ error: 'Esta corrida ainda não foi paga pelo cliente.' })
    }
    // Só valida quando HÁ um PIN gravado. Corridas antigas (iniciadas antes
    // desta trava) não têm código e concluem como antes.
    const diretoWhatsapp = (await fechamentosWhatsapp(supabase, [alvo.id])).has(alvo.id);
    const pinInformado = String(req.body?.pin || '').trim()
    if (!diretoWhatsapp && alvo.completion_pin) {
      if (pinInformado !== String(alvo.completion_pin)) {
        return res.status(422).json({ error: 'PIN incorreto. Peça ao cliente o código que aparece no app dele.', code: 'pin_mismatch' })
      }
    }

    const patch = {
      status_operational: 'completed',
      completed_at:       new Date().toISOString(),
    }
    // Registra como a conclusão foi confirmada (best-effort: se as colunas 096
    // não existirem, o update abaixo reexecuta sem elas).
    const concluir = supabase
      .from('bookings')
      .update({ ...patch, completion_confirmed_via: diretoWhatsapp ? 'admin_override' : 'pin', completion_confirmed_by: req.vendedor?.id || req.user.id })
      .eq('id', req.params.id)
      .eq('operator_id', req.user.id)
      .eq('status_commercial', 'paid')
      .select('id, user_id, service_type, booking_code, service_date, service_time, origin_text, destination_text, pickup_place_name')
    // A conclusão é atômica: só uma requisição pode mudar o estado e avisar.
    // A cooperativa exige também que o motorista tenha iniciado o serviço.
    const precisaIniciar = diretoWhatsapp || !!req.vendedor?.motorista
    const soEmAberto = (q) => precisaIniciar
      ? q.eq('status_operational', 'in_progress')
      : q.not('status_operational', 'in', '(completed,cancelled)')
    let updateRes = await soEmAberto(concluir)
    if (!diretoWhatsapp && updateRes.error?.code === '42703') {
      updateRes = await soEmAberto(supabase
        .from('bookings')
        .update(patch)
        .eq('id', req.params.id)
        .eq('operator_id', req.user.id)
        .eq('status_commercial', 'paid')
        .select('id, user_id, service_type, booking_code, service_date, service_time, origin_text, destination_text, pickup_place_name'))
    }
    const { data, error } = updateRes
    if(error?.message==='sinal_sem_saldo')return res.status(409).json({error:'Inicie o serviço e registre o recebimento em Saldos presenciais antes de concluir.'})
    if (error?.message === 'saldo_whatsapp_pendente') return res.status(409).json({ error: 'Registre o saldo recebido no embarque antes de concluir.', code: 'saldo_whatsapp_pendente' })
    if(['sinal_em_revisao','wa_cancelamento_em_revisao'].includes(error?.message))return res.status(409).json({error:'Confira a revisão do sinal com o Admin.'})
    if (error) throw error
    if (!data || data.length === 0) {
      const { data: atual } = await supabase.from('bookings').select('status_operational, status_commercial')
        .eq('id', req.params.id).eq('operator_id', req.user.id).maybeSingle()
      if (atual?.status_operational === 'completed') return res.json({ ok: true, already: true })
      if (atual?.status_operational === 'cancelled') return res.status(409).json({ error: 'Esta corrida foi cancelada.' })
      if (atual?.status_commercial === 'paid' && precisaIniciar) return res.status(409).json({ error: 'Inicie o serviço antes de concluir.' })
      return res.status(409).json({ error: 'Esta corrida ainda não foi paga pelo cliente.' })
    }
    const b = data?.[0]

    // Best-effort de propósito: a corrida JÁ foi concluída acima e o cliente já
    // foi avisado. Falhar em gravar o executor não pode desfazer isso — o dado
    // que se perde o admin consegue lançar na mão, a conclusão não.
    if (!diretoWhatsapp) await registrarExecutor(req, b?.id).catch((err) =>
      console.error('[executor] registro na conclusão falhou:', err.message))
    if (b) notifyUser({
      userId:      b.user_id,
      bookingId:   b.id,
      templateKey: 'booking_completed',
      title:       'Serviço finalizado ✅',
      body:        `Seu ${serviceLabel(b.service_type)} (${b.booking_code}) foi concluído. Conte como foi: avalie sua experiência!`,
    })
    // Pago por sinal: agora o cliente pagou tudo, e os pontos de fidelidade
    // entram. Idempotente.
    if (b) supabase.from('bookings').select('id, user_id, booking_code, total_amount').eq('id', b.id)
      .eq('payment_model', 'deposit').maybeSingle()
      .then(async ({ data: r }) => { if (r) await (await import('../services/loyalty.js')).creditarPontosReserva(r) })
      .catch(() => {})
    // Itens 4 e 5: WhatsApp de conclusão + convite para avaliar (best-effort).
    if (b) {
      notifyClientRideCompleted(supabase, b).catch((err) =>
        console.error('[whatsapp] aviso concluída falhou:', err.message))
      notifyClientReviewRequest(supabase, b).catch((err) =>
        console.error('[whatsapp] convite de avaliação falhou:', err.message))
    }
    res.json({ ok: true })
  } catch (err) { next(err) }
})

// =============================================================================
// FINANCEIRO — escopo do operador (não confundir com /api/admin/financial,
// que é a visão consolidada da plataforma). Aqui filtramos pelos lançamentos
// das reservas atribuídas à próprio operador.
// =============================================================================

function sumByType(rows, entryType, direction) {
  return rows
    .filter((r) => r.entry_type === entryType && r.direction === direction)
    .reduce((s, r) => Math.round((s + Number(r.amount)) * 100) / 100, 0);
}
// IDs das reservas dessa operador. Retorna [] se ela ainda não tem nenhuma.
async function operatorBookingIds(operatorId) {
  const data = await paginas(() => supabase.from('bookings').select('id').eq('operator_id', operatorId).order('id'));
  return data.map((b) => b.id);
}

// ── GET /api/operator/meus-recebimentos ─────────────────
// O que ESTE operador tem a receber e já recebeu, reserva por reserva.
//
// Por que separado do /financial: aquele resumo é o RAZÃO DA PLATAFORMA visto
// pelo operador — "Receita Bruta", "Comissão plataforma", "Receita Líquida".
// Nenhuma dessas linhas responde a pergunta dele, que é "quanto eu ganhei". No
// modelo da 079 a plataforma recebe 100% e repassa depois: o que o operador
// ganha são os `booking_payouts` dele, e só.
//
// Dois tipos, e valem por motivos diferentes:
//   commission → ele ACEITOU a solicitação
//   execution  → ele EXECUTOU o serviço
// Um mesmo operador pode ter os dois na mesma reserva.
//
// Período por data da RESERVA (`service_date`), não por quando o repasse foi
// criado: o operador raciocina por "o que rodei em setembro", não por quando o
// lançamento nasceu no sistema.
router.get('/meus-recebimentos', async (req, res, next) => {
  try {
    const ISO = /^\d{4}-\d{2}-\d{2}$/;
    const de  = ISO.test(req.query.from || '') ? req.query.from : null;
    const ate = ISO.test(req.query.to   || '') ? req.query.to   : null;

    let q = supabase
      .from('booking_payouts')
      .select(`
        id, kind, amount, status, paid_at, created_at,
        bookings ( id, operator_id, status_commercial, payment_model, booking_code, service_type, service_id, service_date, service_time, people_count )
      `)
      .eq('payee_user_id', req.user.id)
      .neq('status', 'cancelled')
      .order('created_at', { ascending: false })
      .limit(500);

    const { data, error } = await q;
    if (error) {
      // 42P01 = tabela ausente (migration 080 pendente). Devolver lista vazia
      // e MAIS NADA seria mentir: o operador leria "não ganhei nada" quando a
      // verdade é "a plataforma ainda não sabe registrar isso". O aviso vai
      // junto, para a tela dizer o que está acontecendo.
      if (error.code === '42P01') {
        return res.json({
          itens: [], a_receber: 0, recebido: 0, total: 0,
          aviso: 'Os repasses ainda não estão registrados nesta plataforma. Fale com o administrador — falta aplicar a migration 080 no banco.',
        });
      }
      throw error;
    }

    // Filtro de período em memória: o recorte é por `service_date`, que está na
    // tabela vizinha — o PostgREST não filtra por coluna de embed sem !inner, e
    // o !inner mudaria o resultado quando a reserva sumisse.
    const dentro = (r) => {
      const d = r.bookings?.service_date;
      if (!d) return !de && !ate;         // sem data não entra em recorte nenhum
      if (de  && d < de)  return false;
      if (ate && d > ate) return false;
      return true;
    };

    // Reserva cancelada ou devolvida não gera repasse: o que não foi pago sai da conta.
    const vale = (r) => r.status === 'paid' || !['cancelled', 'refunded'].includes(r.bookings?.status_commercial);
    // Venda na loja própria, plano Completo: o sinal volta para a agência.
    const daLoja = await vendasSemComissao((data || []).map((r) => r.bookings)).catch(() => new Set());
    // Sinal dividido na hora: caiu na conta do Mercado Pago da agência.
    const diretos = await recebidosDiretos((data || []).filter((r) => r.kind === 'commission' && r.status === 'paid').map((r) => r.bookings?.id)).catch(() => new Map());
    const itens = (data || []).filter(vale).filter(dentro).map((r) => ({
      id:           r.id,
      kind:         r.kind !== 'commission' ? r.kind : diretos.has(r.bookings?.id) ? 'gateway' : daLoja.has(r.bookings?.id) ? 'sinal_loja' : r.bookings?.payment_model === 'deposit' ? 'sinal_agencia' : r.kind,
      amount:       Number(r.amount) || 0,
      status:       r.status,
      paid_at:      r.paid_at,
      booking_code: r.bookings?.booking_code || null,
      service_type: r.bookings?.service_type || null,
      service_id:   r.bookings?.service_id   || null,
      service_name: null,
      service_date: r.bookings?.service_date || null,
      service_time: r.bookings?.service_time || null,
      people_count: r.bookings?.people_count || null,
    }));

    // ── O que o GATEWAY já pagou direto (split) ─────────────────────────────
    // Quando a cobrança é dividida no ato, o operador recebe na conta dele e
    // `gerarRepasses` NÃO cria a linha de comissão — de propósito, senão o
    // admin pagaria de novo o que o Mercado Pago já pagou (migration 087).
    //
    // Só que esta tela lia apenas aquela linha. O efeito era o pior possível
    // para quem confia nela: o operador RECEBEU e o painel dizia zero. Dinheiro
    // que entrou na conta e não aparece em lugar nenhum é o tipo de erro que
    // faz o parceiro desconfiar da plataforma inteira.
    //
    // O que ele ganhou é o cobrado MENOS a parte que ficou com a plataforma
    // (`split_application_fee`) — é assim que o `application_fee` funciona.
    try {
      const { data: pagos } = await supabase
        .from('payments')
        .select('id, amount_gross, split_application_fee, paid_at, created_at, bookings ( booking_code, service_type, service_id, service_date, service_time )')
        .eq('split_operator_id', req.user.id)
        .eq('status', 'approved');

      for (const p of pagos || []) {
        const bruto = Number(p.amount_gross) || 0;
        const daPlataforma = Number(p.split_application_fee) || 0;
        const valor = Math.round((bruto - daPlataforma) * 100) / 100;
        if (!(valor > 0)) continue;
        const item = {
          id:           `mp-${p.id}`,
          kind:         'gateway',
          amount:       valor,
          status:       'paid',          // caiu na conta dele, não é promessa
          paid_at:      p.paid_at || p.created_at,
          booking_code: p.bookings?.booking_code || null,
          service_type: p.bookings?.service_type || null,
          service_id:   p.bookings?.service_id   || null,
          service_name: null,
          service_date: p.bookings?.service_date || null,
          service_time: p.bookings?.service_time || null,
          people_count: null,
        };
        if (dentro({ bookings: p.bookings })) itens.push(item);
      }
    } catch (e) {
      // 42703 = colunas de split ausentes (migration 087 pendente): não houve
      // split, e a lista dos repasses manuais acima já responde sozinha.
      if (e?.code !== '42703') console.error('[recebimentos] split do gateway:', e?.message);
    }

    // ── Saldo que o cliente paga no embarque (reservas por sinal) ────────────
    // Vai direto para a mão do operador, sem passar pela Turiva: entra como
    // recebido quando ele confirma em "Saldos presenciais".
    try {
      const reservas = await reservasDeSinal({ operadorId: req.user.id });
      const recebidos = new Map();
      if (reservas.some((r) => r.origem !== 'whatsapp')) {
        const { data: lista } = await supabase.rpc('turiva_controle_sinal', { ator: req.user.id, acao: 'listar', reserva: null, centavos: null });
        for (const x of Array.isArray(lista) ? lista : []) if (x.recebido) recebidos.set(x.id, x.recebido);
      }
      for (const { booking: b, saldo, saldoEm } of reservas) {
        if (!(saldo > 0) || !dentro({ bookings: b })) continue;
        const em = saldoEm || recebidos.get(b.id) || null;
        itens.push({
          id: `embarque-${b.id}`, kind: 'embarque', amount: saldo / 100, status: em ? 'paid' : 'pending', paid_at: em,
          booking_code: b.booking_code, service_type: b.service_type, service_id: b.service_id, service_name: null,
          service_date: b.service_date, service_time: b.service_time, people_count: b.people_count,
        });
      }
    } catch (e) {
      console.error('[recebimentos] saldo do embarque:', e?.message);
    }

    // Nome do serviço, para a lista não ficar só com códigos. Duas consultas no
    // total (uma por tipo), não uma por linha. Falhar aqui não tira a lista do
    // ar — o valor a receber é o que importa; o nome é orientação.
    try {
      const idsTour  = [...new Set(itens.filter((i) => i.service_type === 'tour'     && i.service_id).map((i) => i.service_id))];
      const idsRota  = [...new Set(itens.filter((i) => i.service_type === 'transfer' && i.service_id).map((i) => i.service_id))];
      const nomes = new Map();
      if (idsTour.length) {
        const { data: ts } = await supabase.from('tours').select('id, name').in('id', idsTour);
        for (const t of ts || []) nomes.set(t.id, t.name);
      }
      if (idsRota.length) {
        const { data: rs } = await supabase
          .from('transfer_routes').select('id, origin_name, destination_name').in('id', idsRota);
        for (const r of rs || []) nomes.set(r.id, `${r.origin_name} → ${r.destination_name}`);
      }
      for (const [id, v] of await nomesDosAlugueis(supabase, itens)) nomes.set(id, v.nome);
      for (const i of itens) i.service_name = nomes.get(i.service_id) || null;
    } catch (e) {
      console.error('[recebimentos] nome do serviço:', e?.message);
    }

    // Mais recente primeiro. As duas fontes (repasse e gateway) chegavam uma
    // depois da outra, e a lista ficava com as datas embaralhadas.
    itens.sort((a, b) => `${b.service_date || ''} ${b.service_time || ''}`.localeCompare(`${a.service_date || ''} ${a.service_time || ''}`));

    const somaSe = (f) => Math.round(itens.filter(f).reduce((s, i) => s + i.amount, 0) * 100) / 100;
    res.json({
      itens,
      a_receber: somaSe((i) => i.status === 'pending'),
      recebido:  somaSe((i) => i.status === 'paid'),
      total:     somaSe(() => true),
    });
  } catch (err) { next(err); }
});

// ── GET /api/operator/financial ─────────────────────────
// Resumo financeiro do período para o operador logado.
router.get('/financial', async (req, res, next) => {
  try {
    const { period = 'month' } = req.query;
    const starts = iniciosDoPeriodo();

    const bookingIds = await operatorBookingIds(req.user.id);
    // Sem reserva ainda pode haver estacionamento: segue com o razão vazio.
    // De 100 em 100: com centenas de reservas, o endereço da consulta passaria do limite.
    const doRazao = await porIds(bookingIds, (ids) => supabase
      .from('financial_ledger')
      .select('entry_type, amount, direction, financial_status, payments(gateway_name, payment_method, paid_at)')
      .in('booking_id', ids)
      .gte('created_at', starts[period] || starts.month));
    const sinais = await razaoSinal({ desde: starts[period] || starts.month, operadorId: req.user.id });
    const data = [...doRazao, ...sinais];

    let   bruto     = sumByType(data, 'booking_gross',        'inflow');
    const taxas     = sumByType(data, 'gateway_fee',          'outflow');
    let   liquido   = sumByType(data, 'booking_net',          'inflow');
    // "Não creditado" = o que ainda NÃO caiu na conta, pela DATA DE LIQUIDAÇÃO
    // de cada pagamento (PIX e Mercado Pago no 1º dia útil, cartão no 2º). Usa o
    // LÍQUIDO (booking_net, já sem a taxa do gateway) — o que de fato será
    // depositado. Antes somava o que estava 'pending' no razão.
    const naoCredit = Math.round((data || [])
      .filter((r) => r.entry_type === 'booking_net' && r.direction === 'inflow'
        && !r.do_sinal // sinal fica com a Turiva; o saldo o operador recebe em mãos
        && !jaCreditado({ gatewayName:   r.payments?.gateway_name,
                          paymentMethod: r.payments?.payment_method,
                          paidAt:        r.payments?.paid_at }))
      .reduce((s, r) => s + (Number(r.amount) || 0), 0) * 100) / 100;
    let   comissoes = sumByType(data, 'commission_platform',  'outflow');
    let   repasses  = sumByType(data, 'payout_operator',      'outflow');
    // Plano Completo: sem comissão na loja própria; a taxa do pagamento é da agência.
    const taxaDela  = sumByType(data, 'taxa_agencia',         'outflow');

    // Receita por GATEWAY (as reservas DESTE operador + o estacionamento dos
    // lotes dele). Mesma lógica do painel admin, só que filtrada ao operador.
    const round2 = (v) => Math.round(v * 100) / 100;
    const canonGw = (g) => {
      const s = String(g || 'outros').toLowerCase();
      if (s === 'mercadopago' || s === 'mercado_pago' || s === 'mp') return 'mercado_pago';
      if (s === 'pagarme' || s === 'pagar_me') return 'pagarme';
      return s;
    };
    const byGwRaw = {};
    const bump = (g) => (byGwRaw[g] ||= { bruto: 0, taxas: 0, liquido: 0, comissao: 0, dela: 0 });
    for (const row of (data || [])) {
      if (!['booking_gross', 'gateway_fee', 'booking_net', 'commission_platform', 'taxa_agencia'].includes(row.entry_type)) continue;
      const slot = bump(canonGw(row.payments?.gateway_name));
      const amt = Number(row.amount) || 0;
      if (row.entry_type === 'booking_gross') slot.bruto   += amt;
      else if (row.entry_type === 'gateway_fee') slot.taxas += amt;
      else if (row.entry_type === 'booking_net') slot.liquido += amt;
      else if (row.entry_type === 'commission_platform') slot.comissao += amt;
      else if (row.entry_type === 'taxa_agencia') slot.dela += amt;
    }
    try {
      const { data: lots } = await supabase.from('parking_lots').select('id').eq('owner_user_id', req.user.id);
      const lotIds = (lots || []).map((l) => l.id);
      if (lotIds.length) {
        const { parkingFinanceiroPorGateway } = await import('../services/parking/financial.js');
        const pkGw = await parkingFinanceiroPorGateway({ from: starts[period] || starts.month, lotIds });
        for (const [g, v] of Object.entries(pkGw)) {
          const slot = bump(canonGw(g));
          slot.bruto    += v.brutoC / 100;
          slot.liquido  += v.brutoC / 100;   // estacionamento não tem taxa de gateway
          slot.comissao += v.comissaoC / 100; // comissão da plataforma sobre o estacionamento
          // O total do topo soma o mesmo que os cartões por meio de pagamento.
          bruto     = round2(bruto     + v.brutoC / 100);
          liquido   = round2(liquido   + v.brutoC / 100);
          comissoes = round2(comissoes + v.comissaoC / 100);
          repasses  = round2(repasses  + (v.brutoC - v.comissaoC) / 100);
        }
      }
    } catch (e) { console.error('[operator/financial] estacionamento por gateway falhou (ignorado):', e?.message); }

    // `voce_recebe` = o que CAI NA CONTA do operador por gateway = bruto MENOS a
    // comissão da plataforma (payout_operator). A TAXA DE GATEWAY não sai do
    // repasse do operador — é a PLATAFORMA que a absorve.
    const by_gateway = Object.entries(byGwRaw)
      .map(([gateway, v]) => ({
        gateway, label: GW_LABELS[gateway] || gateway,
        bruto: round2(v.bruto), taxas: round2(v.taxas), liquido: round2(v.liquido),
        comissao: round2(v.comissao), taxa_pagamento: round2(v.dela), voce_recebe: round2(v.bruto - v.comissao - v.dela),
      }))
      .sort((a, b) => b.bruto - a.bruto);

    res.json({
      bruto, taxas, liquido,
      nao_creditado:        naoCredit,
      saldo_embarque:       round2(sinais.filter((r) => r.entry_type === 'booking_gross' && r.presencial).reduce((s, r) => s + r.amount, 0)),
      comissoes_plataforma: comissoes,
      taxa_pagamento:       taxaDela,
      sem_comissao:         round2(sinais.filter((r) => r.sem_comissao && r.entry_type === 'booking_gross').reduce((s, r) => s + r.amount, 0)),
      repasses,
      margem_percent: bruto > 0 ? Math.round(((bruto - taxas - taxaDela - comissoes) / bruto) * 100) : 0,
      by_gateway,
    });
  } catch (err) { next(err); }
});

// ── GET /api/operator/financial-daily ───────────────────
// Série diária do FATURAMENTO LÍQUIDO do operador (o que ele recebe na conta)
// QUEBRADA POR GATEWAY — uma série por gateway, para separar os recebimentos.
// Líquido = payout_operator (bruto − taxa de gateway − comissão da plataforma).
// Filtrada ao operador: reservas DESTE operador + o estacionamento dos lotes dele.
// → { series: [{ date, <gateway>: valor, … }], gateways: [{ key, label, total }] }.
router.get('/financial-daily', async (req, res, next) => {
  try {
    const days  = Number(req.query.days || 30);
    const since = dayjs(hojeJeri()).subtract(days, 'day').format('YYYY-MM-DD');

    const bookingIds = await operatorBookingIds(req.user.id);

    const doRazao = await porIds(bookingIds, (ids) => supabase
      .from('financial_ledger')
      .select('amount, effective_date, created_at, payments ( gateway_name )')
      .in('booking_id', ids)
      .eq('entry_type', 'payout_operator')
      .eq('direction', 'outflow')
      .gte('effective_date', since));
    const data = [...doRazao, ...(await razaoSinal({ desde: `${since}T03:00:00.000Z`, operadorId: req.user.id }))
      .filter((r) => r.entry_type === 'payout_operator')];

    const canonGw = (g) => {
      const s = String(g || 'outros').toLowerCase();
      if (s === 'mercadopago' || s === 'mercado_pago' || s === 'mp') return 'mercado_pago';
      if (s === 'pagarme' || s === 'pagar_me') return 'pagarme';
      return s;
    };

    // byDay[dia][gateway] = líquido do operador naquele dia, naquele gateway.
    const byDay = {};
    const gwTotal = {};
    const add = (d, gw, v) => {
      if (!d) return;
      (byDay[d] ||= {});
      byDay[d][gw] = (byDay[d][gw] || 0) + v;
      gwTotal[gw] = (gwTotal[gw] || 0) + v;
    };

    for (const row of data || []) {
      const dia = diaDoLancamento(row);
      if (dia >= since) add(dia, canonGw(row.payments?.gateway_name), Number(row.amount) || 0);
    }

    // Estacionamento (bruto) dos lotes do operador, por dia e gateway. Best-effort.
    try {
      const { data: lots } = await supabase.from('parking_lots').select('id').eq('owner_user_id', req.user.id);
      const lotIds = (lots || []).map((l) => l.id);
      if (lotIds.length) {
        const { parkingDiarioPorGateway } = await import('../services/parking/financial.js');
        const pk = await parkingDiarioPorGateway({ since, lotIds });
        for (const [d, porGw] of Object.entries(pk)) {
          // Líquido do operador no estacionamento = bruto − comissão da plataforma.
          for (const [g, v] of Object.entries(porGw)) add(d, canonGw(g), (v.brutoC - v.comissaoC) / 100);
        }
      }
    } catch (e) {
      console.error('[operator/financial-daily] estacionamento falhou (ignorado):', e?.message);
    }

    const round2 = (v) => Math.round(v * 100) / 100;
    const gwKeys = Object.keys(gwTotal);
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

// ── Repasses ao motorista (migration 066) ──────────────────────────────────
// O operador faz o despacho e paga o executor por fora; aqui ele controla o que
// já pagou e o que ainda deve. Escopo: só os despachos de reservas DESTE
// operador (bookings.operator_id = req.user.id). Espelha o painel do admin, que
// a partir de agora é só supervisão (leitura).
router.get('/driver-payouts', async (req, res, next) => {
  try {
    const { status, from, to } = req.query;
    let query = supabase
      .from('operational_assignments')
      .select(`id, booking_id, driver_name, driver_phone, real_vehicle_text,
               driver_payout_amount, driver_payout_status, driver_paid_at,
               driver_payout_notes, assignment_status, created_at,
               bookings!inner ( booking_code, service_type, service_date, service_time,
                          total_amount, status_commercial, status_operational, completed_at,
                          origin_text, destination_text, operator_id )`)
      .eq('bookings.operator_id', req.user.id)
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

    // Filtro por data DO SERVIÇO (não do despacho) — é como se fecha o período.
    const noPeriodo = (r) => {
      const d = r.bookings?.service_date;
      if (from && (!d || d < from)) return false;
      if (to   && (!d || d > to))   return false;
      return true;
    };
    rows = (rows || []).filter(noPeriodo);

    // A situação filtra só a LISTA. Os totais são do período inteiro: com o
    // filtro "A pagar" ligado, "Já repassado" aparecia sempre R$ 0,00.
    let paraSomar = rows;
    if (status) {
      const { data: todos, error: eTot } = await supabase
        .from('operational_assignments')
        .select('driver_payout_amount, driver_payout_status, bookings!inner ( service_date, operator_id )')
        .eq('bookings.operator_id', req.user.id)
        .not('driver_name', 'is', null)
        .order('created_at', { ascending: false })
        .limit(1000);
      if (!eTot) paraSomar = (todos || []).filter(noPeriodo);
    }

    const totals = paraSomar.reduce((acc, r) => {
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

router.patch('/driver-payouts/:id', async (req, res, next) => {
  try {
    const { amount, status, notes } = req.body || {};
    // Dono + estado da reserva numa consulta: só mexe no repasse de uma reserva
    // DESTE operador, e a baixa exige reserva concluída.
    const { data: asg, error: eAsg } = await supabase
      .from('operational_assignments')
      .select('id, bookings!inner ( operator_id, status_operational )')
      .eq('id', req.params.id)
      .maybeSingle();
    if (eAsg?.code === '42703') {
      return res.status(400).json({ error: 'Recurso indisponível: aplique a migration 066 no banco.' });
    }
    if (eAsg) throw eAsg;
    if (!asg || asg.bookings?.operator_id !== req.user.id) {
      return res.status(404).json({ error: 'Repasse não encontrado' });
    }

    const patch = { updated_at: new Date().toISOString() };
    if (amount !== undefined && amount !== null && amount !== '') {
      const v = Number(amount);
      if (!Number.isFinite(v) || v < 0) return res.status(400).json({ error: 'Valor do repasse inválido.' });
      patch.driver_payout_amount = Math.round(v * 100) / 100;
    }
    if (notes !== undefined) patch.driver_payout_notes = notes || null;
    if (status !== undefined) {
      if (!['pending', 'paid', 'cancelled'].includes(status)) {
        return res.status(400).json({ error: 'Status inválido.' });
      }
      if (status === 'paid' && asg.bookings?.status_operational !== 'completed') {
        return res.status(409).json({ error: 'Só é possível dar baixa no repasse do motorista depois que a reserva estiver concluída.' });
      }
      patch.driver_payout_status = status;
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
    if (!data)  return res.status(404).json({ error: 'Repasse não encontrado' });
    res.json(data);
  } catch (err) { next(err); }
});

export default router;

