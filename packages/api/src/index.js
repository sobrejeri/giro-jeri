import 'dotenv/config';
import { pathToFileURL } from 'node:url';
import express        from 'express';
import cors           from 'cors';
import helmet         from 'helmet';
import rateLimit      from 'express-rate-limit';

import { supabase }   from './supabase.js';
import authRoutes     from './routes/auth.js';
import otpRoutes      from './routes/otp.js';
import whatsappLoginRoutes from './routes/whatsappLogin.js';
import fechamentoWhatsappRoutes from './routes/fechamentoWhatsapp.js';
import broadcastRoutes from './routes/broadcast.js';
import osRoutes       from './routes/os.js';
import toursRoutes    from './routes/tours.js';
import transfersRoutes from './routes/transfers.js';
import privateTransferPixPilot from './routes/privateTransferPixPilot.js';
import tourQuotesRoutes from './routes/tourQuotes.js';
import tourStopsRoutes from './routes/tourStops.js';
import bookingsRoutes from './routes/bookings.js';
import paymentsRoutes from './routes/payments.js';
import adminRoutes    from './routes/admin.js';
import vehiclesRoutes from './routes/vehicles.js';
import catalogRoutes  from './routes/catalog.js';
import operatorRoutes from './routes/operator.js';
import { createTurivaTransferHumanReviewRouter } from './routes/turivaTransferHumanReview.js';
import { authenticate, requireAdmin } from './middleware/auth.js';
import { createTurivaOperatorObserverRouter } from './routes/turivaOperatorObserver.js';
import companyRoutes from './routes/company.js';
import mpOauthRoutes  from './routes/mpOauth.js';
import settingsRoutes from './routes/settings.js';
import feedRoutes     from './routes/feed.js';
import { createPublisherRouter } from './routes/publisher.js';
import guideContentRoutes from './routes/guideContent.js';
import { createDestinationRouter } from './routes/guideDestinations.js';
import { createGuideResourcesRouter, createGuideSeoImageRouter } from './routes/guideResources.js';
import { createPublicSeoRouter } from './routes/publicSeo.js';
import { createCatalogSeoRouter } from './routes/catalogSeo.js';
import storiesRoutes  from './routes/stories.js';
import establishmentsRoutes from './routes/establishments.js';
import exploreRoutes  from './routes/explore.js';
import notificationsRoutes from './routes/notifications.js';
import { createTaxaJeriRouter } from './routes/taxaJeri.js';
import { createGuiaRealRouter } from './routes/taxaGuiaReal.js';
import { createTaxaConsultaRouter } from './routes/taxaConsulta.js';
import { createAjudaRouter } from './routes/ajuda.js';
import { criarOrcamentoGroq } from './services/ajudaChat.js';
import { createAssistenteRouter } from './routes/assistente.js';
import parkingRoutes   from './routes/parking.js';
import { aluguelPublico } from './routes/aluguel.js';
import marketingRoutes from './routes/marketing.js';
import { regionsRouter } from './routes/regions.js';
import { seasonsRouter } from './routes/seasons.js';
import { partnerRouter } from './routes/partner.js';
import { cadastroPublico } from './routes/cadastroAgencia.js';
import { reviewsRouter } from './routes/reviews.js';
import { affiliateRouter } from './routes/affiliate.js';
import { notFound, errorHandler } from './middleware/errorHandler.js';
import { chaveDeUso } from './lib/limiteDeUso.js';

const app  = express();
const PORT = process.env.PORT || 3001;

// Render (e qualquer reverse proxy) envia X-Forwarded-For; sem isso o
// express-rate-limit não consegue identificar o IP real do cliente.
app.set('trust proxy', 1);

// ── Segurança ──────────────────────────────────────────
app.use(helmet());

// Quem pode chamar esta API pelo navegador.
//
// `new URL(u).origin` normaliza: as variáveis podem vir com caminho
// (https://site.com/operador), e o navegador compara só o origin.
//
// `CORS_ORIGINS` (lista separada por vírgula) existe para os casos que não
// cabem nas três variáveis — um domínio antigo durante a migração, um preview.
//
// As portas locais só entram FORA de produção: com `credentials: true`, deixar
// localhost autorizado num servidor público é abrir uma porta que ninguém
// precisa.
function origensPermitidas() {
  const brutas = [
    process.env.TURISTA_URL,
    process.env.COOP_URL,
    process.env.ADMIN_URL,
    ...(process.env.CORS_ORIGINS || '').split(','),
  ];
  if (process.env.NODE_ENV !== 'production') {
    brutas.push('http://localhost:5173', 'http://localhost:5174', 'http://localhost:5175');
  }
  const origens = new Set();
  for (const u of brutas) {
    const s = (u || '').trim();
    if (!s) continue;
    try { origens.add(new URL(s).origin); } catch { origens.add(s); }
  }
  return [...origens];
}

const ORIGENS_OK = origensPermitidas();
console.log('[cors] origens autorizadas: %s', ORIGENS_OK.join(', ') || '(NENHUMA — o app não vai conseguir chamar a API)');

app.use(cors({
  origin(origin, cb) {
    // Sem cabeçalho Origin: curl, health check do Render, webhook do Mercado
    // Pago. Não é chamada de navegador e CORS não se aplica.
    if (!origin || ORIGENS_OK.includes(origin)) return cb(null, true);
    // Sem este aviso, um bloqueio de CORS só aparece no console do NAVEGADOR e
    // o servidor não registra nada — o diagnóstico vira adivinhação. Aqui o log
    // diz a origem recusada e quais estavam valendo.
    console.warn('[cors] origem recusada: %s · autorizadas: %s', origin, ORIGENS_OK.join(', '));
    // `false`, não um Error: recusar sem cabeçalho é a resposta correta. Um
    // Error viraria 500 e mascararia o motivo real.
    cb(null, false);
  },
  credentials: true,
}));

// Webhook do gateway: precisa do body raw, não parseado
app.use('/api/payments/webhook', express.raw({ type: 'application/json' }));

// 8mb: o maior corpo é a OS em PDF (base64) que o operador envia no
// WhatsApp. O app já reduz o logo e refaz sem ele quando passa de ~3mb — este
// limite é só a folga para o caso de um PDF fora do padrão.
app.use(express.json({ limit: '8mb' }));
app.use(express.urlencoded({ extended: true }));

// Rate limiting: por sessão (ou endereço, sem login) e um teto por endereço, que
// cabe uma equipe inteira no mesmo Wi-Fi.
const limiteGeral = (max, keyGenerator) => rateLimit({
  windowMs: 15 * 60 * 1000,
  max,
  ...(keyGenerator ? { keyGenerator } : {}),
  message:  { error: 'Muitas requisições. Tente novamente em alguns minutos.' },
});
app.use('/api/', limiteGeral(10000), limiteGeral(2000, chaveDeUso));

// Rate limiting mais restrito para auth
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max:      50,
  message:  { error: 'Muitas tentativas de login. Aguarde 15 minutos.' },
});
app.use('/api/auth/login',           authLimiter);
app.use('/api/auth/register',        authLimiter);
app.use('/api/auth/forgot-password', authLimiter);
// Troca de senha pelo link: o endpoint altera a senha da conta e não tinha
// limite nenhum — era o alvo natural para martelar tentativas de token.
app.use('/api/auth/reset-password',  authLimiter);
// Renovação de sessão: limite próprio e folgado. O refresh token do Supabase é
// aleatório e longo (não sofre força bruta), e os apps chamam este endpoint
// sozinhos ao expirar o token — com o limite estrito, vários usuários atrás do
// mesmo IP (NAT de operadora, escritório) seriam deslogados sem motivo.
app.use('/api/auth/refresh', rateLimit({
  windowMs: 15 * 60 * 1000,
  max:      300,
  message:  { error: 'Muitas renovações de sessão. Aguarde alguns minutos.' },
}));
// Ativação de afiliado gera escrita com índice único — sem limite, um bot
// logado poderia martelar tentativas de colisão de código.
app.use('/api/affiliate/activate',   authLimiter);

// Rate limiting específico para OTP (mais restrito que authLimiter)
const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max:      20,
  message:  { error: 'Muitas tentativas de verificação. Aguarde 15 minutos.' },
});
app.use('/api/auth/otp', otpLimiter);
// Entrada só com WhatsApp (pedir cotação sem cadastro / voltar para acompanhar).
// Cada "start" manda uma mensagem de WhatsApp: limite próprio por IP, além do
// teto por número (1/min, 5/h) que o serviço de código já aplica.
app.use('/api/auth/whatsapp', rateLimit({
  windowMs: 15 * 60 * 1000,
  max:      20,
  message:  { error: 'Muitas tentativas. Aguarde alguns minutos e tente de novo.' },
}));

// Cadastro de agência por link: público e manda WhatsApp, então o pedido de código
// tem limite próprio por IP, além do teto por número e do teto geral do serviço.
app.use('/api/agencias/cadastro/codigo', rateLimit({
  windowMs: 15 * 60 * 1000,
  max:      20,
  message:  { error: 'Muitas tentativas. Aguarde alguns minutos e tente de novo.' },
}));
app.use('/api/agencias/cadastro', rateLimit({
  windowMs: 15 * 60 * 1000,
  max:      120,
  message:  { error: 'Muitas tentativas. Aguarde alguns minutos e tente de novo.' },
}));

// ── Health check ───────────────────────────────────────
// Além do status, verifica a CHAVE do Supabase de duas formas (sem expor nada
// sensível): o papel declarado na chave e um teste REAL de bypass de RLS
// (lê a contagem de `users`, tabela protegida — anon enxerga 0; service_role
// enxerga tudo). rls_bypass=true = chave certa; false = chave anon no deploy.
app.get('/health', async (_req, res) => {
  let keyRole = 'desconhecido';
  try {
    const k = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
    if (k.startsWith('sb_secret_')) keyRole = 'sb_secret (service)';
    else if (k.startsWith('sb_publishable_')) keyRole = 'sb_publishable (ANON — errada)';
    else if (k.split('.').length === 3) {
      keyRole = JSON.parse(Buffer.from(k.split('.')[1], 'base64').toString()).role || 'jwt sem role';
    }
  } catch { /* mantém desconhecido */ }

  let rlsBypass = null;
  try {
    const { count, error } = await supabase
      .from('users')
      .select('id', { count: 'exact', head: true });
    if (!error) rlsBypass = (count ?? 0) > 0;
  } catch { /* deixa null = não conseguiu testar */ }

  res.json({
    status:       'ok',
    sinal_externo_api: true,
    version:      '2.0.0',
    commit:       process.env.RENDER_GIT_COMMIT || null,
    timestamp:    new Date().toISOString(),
    supabase_key: keyRole,
    rls_bypass:   rlsBypass,
    // Quem pode chamar esta API pelo navegador. Fica aqui porque diagnosticar
    // CORS pelo log do servidor exige acesso ao painel, e o erro só aparece no
    // console de quem está navegando. Com isto, abrir /health no navegador
    // responde de uma vez: o deploy pegou? as variáveis chegaram?
    // Não expõe nada sensível — são domínios públicos do próprio produto.
    cors_origins: ORIGENS_OK,
  });
});

// ── Rotas ──────────────────────────────────────────────
app.use('/api/auth',      authRoutes);
app.use('/api/auth/otp',  otpRoutes);
app.use('/api/auth/whatsapp', whatsappLoginRoutes);
app.use('/api/tours',     toursRoutes);
app.use('/api/transfers', transfersRoutes);
app.use('/api/private-transfer-pix', privateTransferPixPilot);
app.use('/api/tour-quotes', tourQuotesRoutes);
app.use('/api/cotacoes-whatsapp', fechamentoWhatsappRoutes); // cotação fechada pelo WhatsApp da Turiva
app.use('/api/tour-stops', tourStopsRoutes);   // paradas do Montar meu passeio (lista do admin)
app.use('/api/bookings',  bookingsRoutes);
app.use('/api/payments',  paymentsRoutes);
app.use('/api/regions',   regionsRouter);
app.use('/api/seasons',   seasonsRouter);
app.use('/api/os',        osRoutes);            // link público da Ordem de Serviço
app.use('/api/broadcast', broadcastRoutes);     // oferta por WhatsApp: ver, aceitar, sair
app.use('/api/partner',   partnerRouter);
app.use('/api/agencias/cadastro', cadastroPublico); // cadastro de agência por link
app.use('/api/reviews',   reviewsRouter);
app.use('/api/affiliate', affiliateRouter);
app.use('/api/admin',     adminRoutes);
app.use('/api/vehicles',  vehiclesRoutes);
app.use('/api/catalog',   catalogRoutes);
app.use('/api/operator',  operatorRoutes);
app.use('/api/operator-observer', createTurivaOperatorObserverRouter({db:supabase}));
app.use('/api/private-transfer-review', createTurivaTransferHumanReviewRouter({authenticate}));
app.use('/api/company', companyRoutes);
app.use('/api/mp',        mpOauthRoutes);
app.use('/api/settings',  settingsRoutes);
app.use('/api/feed',      feedRoutes);
app.use('/api/publisher', createPublisherRouter(supabase));
app.use('/api/admin-publisher', createPublisherRouter(supabase, { adminSession: true }));
app.use('/api/guide-content', guideContentRoutes);
app.use('/api/guide-resources', createGuideResourcesRouter(supabase));
app.use(createDestinationRouter(supabase));
app.use(createPublicSeoRouter(supabase));
app.use(createCatalogSeoRouter(supabase));
app.use(createGuideSeoImageRouter(supabase));
app.use('/api/stories',   storiesRoutes);
app.use('/api/establishments', establishmentsRoutes);
app.use('/api/explore',   exploreRoutes);    // Explorar Turiva (mapa) — só admin por enquanto
app.use('/api/notifications', notificationsRoutes);
app.use('/api/taxa-jeri', createTaxaJeriRouter({db:supabase,authenticate,requireAdmin}));
app.use('/api/taxa-real', createGuiaRealRouter({db:supabase,authenticate,requireAdmin})); // guia real: só Admin e robô
app.use('/api/taxa-consulta', createTaxaConsultaRouter({authenticate,requireAdmin})); // busca por documento: lê o portal na hora, sem banco
const orcamentoGroq = criarOrcamentoGroq();
app.use('/api/ajuda', createAjudaRouter({ authenticate, orcamento: orcamentoGroq })); // chat da agência sobre o painel; desligado sem GROQ_API_KEY
app.use('/api/assistente', createAssistenteRouter({ authenticate, orcamento: orcamentoGroq })); // assistente do cliente no site; só Admin até ASSISTENTE_CLIENTE=true
app.use('/api/aluguel',   aluguelPublico);    // aluguel de veículos por hora ou diária
app.use('/api/parking',   parkingRoutes);     // estacionamento (vertical própria)
app.use('/api/marketing', marketingRoutes);   // feed de catálogo p/ anúncios (público)

// ── Erros ──────────────────────────────────────────────
app.use(notFound);
app.use(errorHandler);

// Abre porta só quando ESTE arquivo é o executado (`npm run start` e
// `npm run dev`, que é o que o Render roda). Importar o app — como os testes
// fazem — não pode mais ligar um servidor: além de prender o processo aberto,
// binda uma porta que ninguém pediu.
const executadoDireto =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (executadoDireto) {
  app.listen(PORT, () => {
    console.log(`🚀 Turiva API v2 rodando na porta ${PORT}`);
    console.log(`   Ambiente: ${process.env.NODE_ENV || 'development'}`);
  });
  if (process.env.TURIVA_TRANSFER_PIX_PILOT_DIAGNOSTIC_ON_START === 'true') {
    import('./services/privateTransferPixPilotDiagnostics.js')
      .then(m => m.inspectPrivateTransferPix({db:supabase,env:process.env}))
      .then(result => console.info('[private-transfer-pix-diagnostic]', JSON.stringify(result)))
      .catch(() => console.info('[private-transfer-pix-diagnostic] unavailable'));
  }
  // Temporary, read-only and limited to the previously paid R$1 Pix.
  if (process.env.TURIVA_STAGE11_PIX_READ_ONLY === 'true') {
    import('./services/privateHistoricalPixProbe.js')
      .then(m => m.probePrivateHistoricalPix({db:supabase,env:process.env}))
      .then(result => console.info('[stage11-existing-pix-read-only]', JSON.stringify(result)))
      .catch(() => console.info('[stage11-existing-pix-read-only] unavailable'));
  }
  if (process.env.TURIVA_SINAL_REAL_BUSCAR_TENTATIVA) {
    import('./services/recuperarPixPrivadoReal.js')
      .then(m => m.recuperarPixPrivadoReal({db:supabase,env:process.env}))
      .then(r => console.info('[pix-privado-recuperacao]',JSON.stringify(r)))
      .catch(() => console.info('[pix-privado-recuperacao] indisponivel'));
  }
  if (process.env.TURIVA_SINAL_REAL_OBSERVAR_POS_PRAZO === 'true') {
    import('./services/observarPixPrivadoPosPrazo.js')
      .then(m => m.agendarObservacaoPix(process.env))
      .catch(() => console.info('[pix-privado-pos-prazo] indisponivel'));
  }
  if (process.env.TURIVA_SINAL_REAL_ENCERRAR_RESERVA) {
    import('./services/fecharPixPrivadoNoArranque.js')
      .then(m => m.fecharPixPrivadoNoArranque({db:supabase,env:process.env}))
      .then(r => console.info('[pix-privado-baixa]',JSON.stringify(r)))
      .catch(() => console.info('[pix-privado-baixa] indisponivel'));
  }
  if (process.env.TURIVA_SINAL_REAL_CONFERIR_RESERVA) {
    import('./services/rotasPixPrivadoReal.js')
      .then(m => m.conferirPixPrivadoNoArranque({db:supabase,env:process.env}))
      .then(r => console.info('[pix-privado-conferencia]',JSON.stringify(r)))
      .catch(() => console.info('[pix-privado-conferencia] indisponivel'));
  }
  if (process.env.TURIVA_SINAL_REAL_DIAG_AVISO_ID) {
    import('./services/rotasPixPrivadoReal.js')
      .then(m => console.info('[pix-privado-config]',m.estadoConfiguracaoAvisoPix(process.env)))
      .catch(() => console.info('[pix-privado-config] indisponivel'));
  }
  // Fila privada do publicador; desativada até homologação do banco.
  if (process.env.TURIVA_METRICOOL_IMPORT_ENABLED === 'true') {
    import('./services/metricoolImport.js')
      .then(m => m.startMetricoolImport(supabase))
      .catch(() => console.error('[metricool-import] inicialização falhou'));
  }
  if (process.env.TURIVA_PUBLISHER_POSTERS_ENABLED === 'true') {
    import('./services/publisherVideoPoster.js')
      .then(m => m.startPublisherVideoPosters(supabase))
      .catch(() => console.error('[publisher-poster] inicialização falhou'));
  }
  // PDV: fecha às 00:59 (Fortaleza) os caixas que ficaram abertos. Roda a cada
  // 5 min; além disso, qualquer acesso ao caixa já fecha o vencido na hora.
  import('./routes/pdv.js').then((m) => {
    const tick = () => m.fecharCaixasVencidos().then((n) => { if (n) console.log(`[pdv] ${n} caixa(s) fechado(s) automaticamente`) }).catch((e) => console.error('[pdv] fechamento automático falhou:', e.message));
    setTimeout(tick, 30_000).unref?.(); setInterval(tick, 5 * 60_000).unref?.();
  }).catch((e) => console.error('[pdv] fechamento automático não iniciou:', e.message));
  // Serviço de agência no site oficial: passados os 15 min sem aceite de quem
  // criou, o pedido abre e as outras agências são avisadas.
  Promise.all([import('./services/prioridadeAgencia.js'), import('./routes/payments.js')]).then(([m, p]) => {
    const tick = () => m.liberarPrioridades({ avisar: p.avisarPedidoAberto }).catch((e) => console.error('[prioridade] varredura falhou:', e.message));
    setTimeout(tick, 20_000).unref?.(); setInterval(tick, 60_000).unref?.();
  }).catch((e) => console.error('[prioridade] não iniciou:', e.message));
  // Cooperativa: passa a vez a cada 20 s (só faz algo se houver cooperativa ligada).
  import('./services/cooperativa.js').then((m) => {
    const tick = () => m.rodarTodas().catch((e) => console.error('[cooperativa] fila:', e.message)).finally(() => setTimeout(tick, 20_000).unref?.());
    setTimeout(tick, 15_000).unref?.();
  }).catch((e) => console.error('[cooperativa] não iniciou:', e.message));
  // Agendador das notificações automáticas (aniversário, lembrete de reserva).
  import('./services/notificationScheduler.js')
    .then((m) => m.startNotificationScheduler())
    .catch((e) => console.error('[scheduler] não iniciou:', e.message));
}

export default app;
