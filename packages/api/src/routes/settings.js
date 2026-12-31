// ── settings.js ────────────────────────────────────────
// Configurações públicas lidas pelo app do turista (sem autenticação).
import { cnpjPublico } from '../lib/cnpjPublico.js';
import { Router } from 'express';
import { z } from 'zod';
import { supabase } from '../supabase.js';
import { agenciasParadas, donoDoServico } from '../services/catalogoAgencia.js';
import { agenciaDaLoja } from '../services/lojaPedidos.js';
import { cidadeDoPedido } from '../services/regionScope.js';
import { faixaDoSinal, sinalLivre, sinalNaLoja } from '../services/sinal.js';

const router = Router();

// Apenas chaves seguras para exposição pública.
const PUBLIC_KEYS = [
  'home_banner_image_url',
  'home_banner_title',
  'home_banner_subtitle',
  'whatsapp_support_number',
  // Perfil do Instagram no rodapé. Vazio = o app esconde o ícone, em vez de
  // mostrar um link para "#".
  'instagram_url',
  'app_version',
  'default_currency',
  'turiva_public_cnpj',
  // Fotos de fundo dos quadros "Descubra" da home. Vazio = a home cai no
  // degradê, então dá para publicar sem imagem nenhuma e ir trocando depois.
  'descubra_restaurantes_image_url',
  'descubra_eventos_image_url',
  'descubra_lugares_image_url',
  'descubra_dicas_image_url',
  // Formas de pagamento que o checkout oferece. São só chaves de exibição —
  // a chave da API e o segredo do webhook NUNCA entram aqui.
  'payment_method_pix',
  'payment_method_credit',
  'payment_method_debit',
  'payment_max_installments',
  // Tabela de acréscimo do parcelamento (JSON { "2": 3.06, ... } em %). O
  // checkout usa para mostrar o valor já com juros; vazio = tabela padrão.
  'payment_installment_fees',
  // 'bricks' (cartão digitado no site) ou 'checkout_pro' (cliente vai para a
  // página do Mercado Pago). O app precisa saber para decidir se mostra o
  // formulário de cartão ou um botão que redireciona.
  'payment_card_flow',
  // Cartão restrito a quem tem conta no Mercado Pago. O app precisa saber para
  // dizer isso ANTES do clique, e para apontar o PIX a quem não tem conta —
  // descobrir a restrição já dentro da página deles é o pior lugar possível.
  'payment_mp_wallet_only',
  // Terceira opção de cartão: o formulário do Mercado Pago DENTRO do site, ao
  // lado dos botões que redirecionam. É o caminho de quem não tem conta no
  // Mercado Pago e por isso não consegue usar o Checkout Pro.
  'payment_card_form_inline',
  // Chave PÚBLICA do Pagar.me (pk_). NÃO é segredo — vive no navegador e serve
  // para tokenizar o cartão no formulário inline, sem o número passar pelo
  // nosso servidor. A Secret Key (sk_) e o webhook secret NUNCA saem daqui.
  'payment_pagarme_public_key',
  // Rastreamento de marketing. São IDs PÚBLICOS por natureza — o pixel/tag vive
  // no navegador do visitante. O app do turista lê daqui e injeta os scripts +
  // dispara os eventos de conversão. Segredos (ex.: token da Conversions API)
  // NUNCA entram nesta lista.
  'marketing_meta_pixel_id',
  'marketing_ga4_id',
  'marketing_google_ads_id',
  'marketing_google_ads_purchase_label',
];

// Chaves que decidem QUAIS botões de cartão o checkout mostra. Não vão na lista
// acima porque não são copiadas do banco: são calculadas — ver abaixo.
const CHAVES_CARTAO = ['payment_card_acquirers', 'payment_gateway_card', 'payment_gateway',
  'payment_pagarme_api_key'];

// ── GET /api/settings/public ───────────────────────────
router.get('/public', async (_req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('system_settings')
      .select('setting_key, setting_value')
      .in('setting_key', [...PUBLIC_KEYS, ...CHAVES_CARTAO]);
    if (error) throw error;

    const todas = Object.fromEntries((data || []).map((s) => [s.setting_key, s.setting_value]));
    const map = Object.fromEntries(PUBLIC_KEYS.map((k) => [k, todas[k]])
      .filter(([, v]) => v !== undefined));
    // Só a identificação empresarial explícita, validada; nunca outros documentos.
    map.turiva_public_cnpj = cnpjPublico({document_type:'cnpj',document_number:map.turiva_public_cnpj});

    // A chave pública do Pagar.me pode vir do banco (campo do admin) ou do
    // ambiente (Render) — o mesmo espelho da Secret Key. Sem nenhuma das duas,
    // o app simplesmente não mostra o formulário inline do Pagar.me.
    if (!map.payment_pagarme_public_key && process.env.PAGARME_PUBLIC_KEY) {
      map.payment_pagarme_public_key = process.env.PAGARME_PUBLIC_KEY;
    }
    // Blindagem: esta rota é PÚBLICA. Só expõe a chave se ela for realmente
    // pública (pk_). Se alguém digitar a Secret Key (sk_) no campo errado, ela
    // é REMOVIDA em vez de vazar um segredo para clientes anônimos.
    if (map.payment_pagarme_public_key &&
        !String(map.payment_pagarme_public_key).trim().startsWith('pk_')) {
      delete map.payment_pagarme_public_key;
    }

    // ── Quais botões de cartão o checkout pode mostrar ───────────────────
    // CALCULADO, e só com o que está REALMENTE PRONTO. A lista bruta diria
    // "Pagar.me" mesmo sem chave cadastrada, e o cliente clicaria num botão que
    // responde 503 — pior que não ter o botão. Aqui só sai o adquirente que
    // consegue cobrar agora.
    //
    // O SEGREDO NÃO SAI: vai um booleano derivado da existência da chave, nunca
    // a chave. Esta rota é pública e sem autenticação.
    const { acquirersDeCartao, chaveDoPagarme } = await import('./payments.js');
    const prontos = acquirersDeCartao(todas).filter((g) => {
      if (g === 'pagarme') return !!chaveDoPagarme(todas);
      if (g === 'asaas')   return false;   // sem integração
      return true;                          // mercado_pago: as credenciais já são exigidas no /intent
    });
    map.payment_card_acquirers = prontos.join(',');

    // O mesmo sinal que bloqueia novas reservas na API controla o aviso público.
    map.parking_paused = process.env.TURIVA_PARKING_PAUSED === 'true';
    res.json(map);
  } catch (err) { next(err); }
});

// ── Quanto o cliente paga para confirmar ───────────────
// Antes de pedir, o site mostra o sinal de cada item. No site oficial ele depende de quem
// aceitar: { min, max }, entre as agências que podem. Na loja, é o da agência. Item null =
// sem resposta: o site segue com o de sempre.
const pedidoDeSinal = z.object({
  loja: z.string().trim().max(80).nullish(),
  itens: z.array(z.object({
    service_type: z.enum(['tour', 'transfer']), service_id: z.string().uuid(),
    region_id: z.string().uuid().nullish(), cidade_id: z.string().uuid().nullish(),
    veiculos: z.array(z.string().uuid()).max(30).default([]),
  }).strict()).min(1).max(30),
}).strict();
router.post('/sinal', async (req, res, next) => {
  try {
    const lido = pedidoDeSinal.safeParse(req.body || {});
    if (!lido.success) return res.status(400).json({ error: 'Itens inválidos.' });
    res.set('Cache-Control', 'no-store');
    const { loja: slug, itens } = lido.data;
    if (!await sinalLivre()) return res.json({ itens: itens.map(() => null) });
    const agencia = slug ? await agenciaDaLoja(slug) : null;
    if (slug && !agencia) return res.json({ itens: itens.map(() => null) });
    res.json({ itens: await Promise.all(itens.map(async (it) => {
      if (agencia) { const pct = await sinalNaLoja(agencia.id, agencia.loja, it); return { min: pct, max: pct }; }
      const [cidade, dono] = await Promise.all([cidadeDoPedido(supabase, it, { paradas: agenciasParadas }), donoDoServico(it.service_type, it.service_id)]);
      return faixaDoSinal({ ...it, cidade, dono });
    })) });
  } catch (err) { next(err); }
});

export default router;
