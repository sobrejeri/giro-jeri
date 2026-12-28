import { ARQUIVO_TESTE_TRANSLADOS, filtroArquivoTeste } from '../services/arquivoTeste20261226.js';
import { Router } from 'express';
import { z }      from 'zod';
import { supabase } from '../supabase.js';
import { authenticate, requireOperator } from '../middleware/auth.js';
import {
  calculateTabbedTransfer,
  validateTransferAdvance,
  getDateSurcharge,
} from '../services/priceEngine.js';
import { filterByRadius } from '../services/geo.js';
import { mapaDePrecosDaRota } from '../services/transferRoutePricing.js';
import { menoresPrecos } from '../services/menorPreco.js';
import { comPropostasEnviadas, propostaWhatsappRegistrada } from '../services/propostaWhatsappEnviada.js';
import { notifyUser, notifyOperatorsAndAdmin } from '../services/notify.js';
import { notifyOperatorsNewQuote, notifyClientQuoteReady, notifyClientGroupedQuoteReady, notifyClientQuoteReceived, notifyAgenciaPedidoLoja } from '../services/whatsapp.js';
import { COTACAO_NO_COMPLETO, semCotacao } from '../services/mensalidade.js';
import { cotacoesDoVendedor, registrarCotacao } from '../services/vendedores.js';
import { donoDoServico, filtroDoSite, filtrosDaTuriva, marcarAgencia, rotasDoSite } from '../services/catalogoAgencia.js';
import { agenciaDaLoja, idDoTrecho, reservarPedido, soltarPedido, pedidosVisiveis, donoDoPedido, soDaLoja, lojaDaCotacao, anexarPctNasCotacoes } from '../services/lojaPedidos.js';
import { SERVICO_DESLIGADO, cotacoesDesligadas } from '../services/servicoDesligado.js';
import { podeVerCotacao } from '../lib/servicoAgencia.js';
import { colunaFaltante } from '../lib/colunaFaltante.js';
import dayjs from 'dayjs';
import { readRoundTripQuote, roundTripQuoteResult, tryGroupedQuoteNotification, groupedQuotePriceInput, groupedQuoteReadyMessage } from '../services/roundTripQuotes.js';

const router = Router();

// ── GET /api/transfers/places/autocomplete ───────────────
// Proxy para Google Places Autocomplete usando a chave do servidor — evita
// depender de VITE_GOOGLE_MAPS_KEY no cliente (e expor a chave pública).
// Enviesado para Jericoacoara/Ceará, com fallback Nominatim se não houver chave.
const JERI_LL = { lat: -2.7976, lng: -40.5147 };
router.get('/places/autocomplete', async (req, res) => {
  // Nunca devolve 500 — em qualquer falha (Google off, Nominatim rate-limited,
  // rede instável) responde 200 com predictions: []. Assim o cliente cai no
  // próprio fallback (Nominatim direto do browser) sem ficar esperando.
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 1) return res.json({ predictions: [] });

    const key = process.env.GOOGLE_MAPS_API_KEY;
    if (key) {
      // 1) Places API (New) — obrigatória para chaves criadas após mar/2025
      //    (a legada devolve REQUEST_DENIED/ApiTargetBlocked para chaves novas)
      try {
        const gRes = await fetch('https://places.googleapis.com/v1/places:autocomplete', {
          method:  'POST',
          headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key },
          body: JSON.stringify({
            input:               q,
            languageCode:        'pt-BR',
            regionCode:          'BR',
            includedRegionCodes: ['br'],
            locationBias: {
              circle: { center: { latitude: JERI_LL.lat, longitude: JERI_LL.lng }, radius: 50000 },
            },
          }),
        });
        const gJson = await gRes.json();
        if (gRes.ok) {
          return res.json({
            predictions: (gJson.suggestions || [])
              .map((s) => s.placePrediction)
              .filter(Boolean)
              .map((p) => ({
                id:       p.placeId,
                label:    p.structuredFormat?.mainText?.text || p.text?.text || '',
                sublabel: p.structuredFormat?.secondaryText?.text || '',
                full:     p.text?.text || '',
                source:   'google',
              })),
          });
        }
        console.warn('[places/autocomplete] Places New status=%d %s', gRes.status, gJson.error?.message || '');
      } catch (gErr) {
        console.warn('[places/autocomplete] Places New falhou:', gErr.message);
      }

      // 2) API legada — ainda funciona para chaves antigas
      try {
        const url = new URL('https://maps.googleapis.com/maps/api/place/autocomplete/json');
        url.searchParams.set('input',     q);
        url.searchParams.set('components','country:br');
        url.searchParams.set('location',  `${JERI_LL.lat},${JERI_LL.lng}`);
        url.searchParams.set('radius',    '150000');
        url.searchParams.set('language',  'pt-BR');
        url.searchParams.set('key',       key);
        const gRes = await fetch(url);
        const gJson = await gRes.json();
        if (gJson.status === 'OK' || gJson.status === 'ZERO_RESULTS') {
          return res.json({
            predictions: (gJson.predictions || []).map((p) => ({
              id:       p.place_id,
              label:    p.structured_formatting?.main_text || p.description,
              sublabel: p.structured_formatting?.secondary_text || '',
              full:     p.description,
              source:   'google',
            })),
          });
        }
        console.warn('[places/autocomplete] Google legado status=%s', gJson.status, gJson.error_message);
      } catch (gErr) {
        console.warn('[places/autocomplete] Google legado falhou:', gErr.message);
      }
    }

    // Fallback Nominatim
    try {
      const params = new URLSearchParams({
        q, format: 'json', limit: '6', addressdetails: '1',
        countrycodes: 'br', 'accept-language': 'pt-BR',
        viewbox: '-41.5,-3.8,-39.5,-2.0', bounded: '0',
      });
      const nRes = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, {
        headers: {
          'User-Agent': 'Turiva/1.0 (contato@girojeri.com)',
          'Accept-Language': 'pt-BR',
        },
      });
      if (!nRes.ok) {
        console.warn('[places/autocomplete] Nominatim status=%d', nRes.status);
        return res.json({ predictions: [] });
      }
      const nJson = await nRes.json();
      return res.json({
        predictions: (Array.isArray(nJson) ? nJson : []).map((p) => ({
          id:       String(p.place_id),
          label:    p.display_name.split(',').slice(0, 2).join(', '),
          sublabel: p.display_name.split(',').slice(2, 4).join(',').trim(),
          full:     p.display_name,
          lat:      parseFloat(p.lat),
          lon:      parseFloat(p.lon),
          source:   'nominatim',
        })),
      });
    } catch (nErr) {
      console.warn('[places/autocomplete] Nominatim falhou:', nErr.message);
      return res.json({ predictions: [] });
    }
  } catch (err) {
    console.error('[places/autocomplete] erro inesperado:', err.message);
    res.json({ predictions: [] });
  }
});

// ── GET /api/transfers/places/details ────────────────────
router.get('/places/details', async (req, res, next) => {
  try {
    const placeId = String(req.query.place_id || '').trim();
    if (!placeId) return res.status(400).json({ error: 'place_id obrigatório' });

    const key = process.env.GOOGLE_MAPS_API_KEY;
    if (!key) return res.json({ details: null });

    // 1) Places API (New)
    try {
      const gRes = await fetch(
        `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=pt-BR`,
        { headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'location,formattedAddress,displayName' } }
      );
      if (gRes.ok) {
        const g = await gRes.json();
        if (g.location) {
          return res.json({
            details: {
              lat:     g.location.latitude,
              lon:     g.location.longitude,
              address: g.formattedAddress || g.displayName?.text || null,
            },
          });
        }
      }
    } catch { /* cai para a API legada */ }

    // 2) API legada (chaves antigas)
    const url = new URL('https://maps.googleapis.com/maps/api/place/details/json');
    url.searchParams.set('place_id', placeId);
    url.searchParams.set('fields',   'geometry,formatted_address,name');
    url.searchParams.set('language', 'pt-BR');
    url.searchParams.set('key',      key);
    const gRes = await fetch(url);
    const gJson = await gRes.json();
    if (gJson.status !== 'OK' || !gJson.result?.geometry?.location) {
      return res.json({ details: null });
    }
    res.json({
      details: {
        lat:     gJson.result.geometry.location.lat,
        lon:     gJson.result.geometry.location.lng,
        address: gJson.result.formatted_address || gJson.result.name || null,
      },
    });
  } catch (err) { next(err); }
});

// ── GET /api/transfers ─────────────────────────────────
router.get('/', async (req, res, next) => {
  try {
    const { region_id, lat, lon, radius } = req.query;

    let query = supabase
      .from('transfers')
      .select(`
        id, name, slug, short_description, pricing_mode,
        estimated_duration_minutes, is_active, display_order, is_exclusive,
        latitude, longitude, service_radius_km,
        regions ( id, name, center_latitude, center_longitude, service_radius_km ),
        transfer_routes (
          id, origin_name, destination_name, default_price, is_active
        )
      `)
      .eq('is_active', true)
      .order('display_order');

    if (region_id) query = query.or(`region_ids.cs.{${region_id}},region_id.eq.${region_id}`);

    const { soDaTuriva } = await filtrosDaTuriva();
    const { data, error } = await soDaTuriva(query);
    if (error) throw error;

    const filtered = lat && lon ? filterByRadius(data, lat, lon, radius) : data;
    res.json(filtered);
  } catch (err) { next(err); }
});

// ── GET /api/transfers/routes ──────────────────────────
/** As rotas que a vitrine mostra. Usada pela tela e pelo assistente do cliente. */
export async function listarRotas(query = {}) {
  const { transfer_id, loja } = query;

  // A janela de saída (069) é opcional: sem a coluna, a lista sai sem ela.
  const montar = (janela = true) => supabase
    .from('transfer_routes')
    // is_exclusive/name do serviço-pai: o app separa os translados exclusivos
    // (ex.: helicóptero) num carrossel próprio, para não misturar com os
    // translados comuns — a diferença de preço confunde o cliente.
    .select('*, transfers ( name, is_exclusive, short_description, full_description, booking_cutoff_time, min_advance_hours' + (janela ? ', service_window_start, service_window_end' : '') + ' )')
    .eq('is_active', true)
    .order('default_price');

  // Site oficial: as rotas criadas pelas agências entram no meio das outras.
  const { doSite } = await filtroDoSite();
  const { soDaTuriva } = await filtrosDaTuriva();
  const buscar = (janela) => {
    let query = montar(janela);
    if (transfer_id) query = query.eq('transfer_id', transfer_id);
    return loja ? soDaTuriva(query) : doSite(query);
  };
  let { data, error } = await buscar(true);
  if (error?.code === '42703') ({ data, error } = await buscar(false));
  if (error) throw error;
  if (!loja) data = rotasDoSite(data);
  // Dentro da loja de uma agência, as rotas que ela criou vêm primeiro.
  const agencia = loja ? await agenciaDaLoja(loja) : null;
  if (agencia) {
    const proprias = await montar().eq('owner_operator_id', agencia.id).eq('approval_status', 'approved');
    if (proprias.error && proprias.error.code !== '42703') throw proprias.error;
    data = [...(proprias.data || []).map((r) => ({ ...r, own: true })), ...(data || [])];
    if (await semCotacao(agencia.id)) data = data.filter((r) => !r.quote_only); // plano Essencial
  }
  data = (data || []).map(marcarAgencia);
  const ids = data.map((r) => r.id).filter(Boolean)
  if (!ids.length) return data || []
  const menores = await menoresPrecos('transfer', ids)
  // Rota de agência sem veículo no ar não tem como ser reservada: fica fora.
  const vendaveis = (data || []).filter((r) => !(r.agencia || r.own) || r.quote_only || menores.has(r.id))
  return vendaveis.map((r) => ({
    ...r, from_price: menores.get(r.id) ?? Number(r.default_price),
    has_vehicle_prices: menores.has(r.id),
  }))
}
router.get('/routes', async (req, res, next) => {
  try { res.json(await listarRotas(req.query)); } catch (err) { next(err); }
});

// ── POST /api/transfers/calculate ─────────────────────
// Calcula preço de rota tabelada antes da reserva
// ── GET /api/transfers/routes/:id/vehicles ──────────────────────────────────
// Veículos que ATENDEM esta rota — mesma ideia da matriz dos passeios.
//
// Antes o app listava TODOS os veículos com is_transfer_allowed, para qualquer
// rota. Com o translado aéreo isso quebra dos dois lados: o cliente podia
// escolher um buggy num trecho de helicóptero (e a solicitação ia para as
// operadores de buggy, porque o filtro de frota olha os veículos da reserva),
// e o helicóptero aparecia como opção num translado comum.
//
// Regra:
//   • a rota TEM regras de preço  → só os veículos dessas regras;
//   • a rota NÃO tem regras        → todos os de transfer, MENOS os restritos
//     (requires_opt_in, ex.: helicóptero), que só aparecem onde foram ligados.
//
// Em cima disso, o MODAL (migration 073): a categoria da rota diz se ela é
// terrestre ou aérea, e só entra veículo do mesmo modal. `requires_opt_in`
// resolvia meio caminho — tirava o helicóptero das listas comuns, mas não
// impedia o contrário, um buggy oferecido num trecho aéreo. O modal fecha os
// dois lados, e sem depender de o admin lembrar de cadastrar a matriz rota a
// rota. Sem a 073 aplicada, `modalDaRota` vem nulo e nada é filtrado — o
// comportamento antigo, em vez de uma lista vazia.
router.get('/routes/:id/vehicles', async (req, res, next) => {
  try {
    // Modal da CATEGORIA desta rota (transfer_routes → transfers.modal).
    const { data: rota, error: eRota } = await supabase
      .from('transfer_routes')
      .select('*, transfers ( modal )')
      .eq('id', req.params.id).maybeSingle();
    if (eRota) throw eRota;
    if (!rota || rota.is_active === false) return res.status(404).json({ error: 'Rota indisponível' });
    const modalDaRota = rota?.transfers?.modal || null;
    const mesmoModal = (v) => !modalDaRota || !v.modal || v.modal === modalDaRota;

    const montarRegras = (colunas) => supabase
      .from('vehicle_pricing_rules')
      .select(`
        base_price, region_id,
        vehicles!inner ( ${colunas} )
      `)
      .eq('service_type', 'transfer')
      .eq('service_id', req.params.id)
      .eq('is_active', true)
      .eq('vehicles.is_active', true)
      .eq('vehicles.is_transfer_allowed', true);

    const COLS = `id, name, vehicle_type, seat_capacity, luggage_capacity,
                  image_url, description, display_order, is_active, is_transfer_allowed`;
    // is_transport (089) vai junto para o app tirar serviço adicional (guia) da
    // lista: translado é só transporte.
    let { data: rules, error } = await montarRegras(`${COLS}, modal, is_transport`);
    if (error?.code === '42703') {
      ({ data: rules, error } = await montarRegras(`${COLS}, modal`));
    }
    if (error?.code === '42703') {   // vehicles.modal ausente (073 pendente)
      console.warn('[transfers] vehicles.modal ausente; seguindo sem o filtro de modal:', error.message);
      ({ data: rules, error } = await montarRegras(COLS));
    }
    if (error) throw error;

    // O modal também recorta a MATRIZ: uma regra criada por engano (buggy num
    // trecho aéreo) não deve virar oferta só porque alguém a cadastrou.
    const comRegra = (rules || []).filter((r) => r.vehicles && mesmoModal(r.vehicles) && r.vehicles.is_transport !== false);
    if (comRegra.length > 0) {
      const precos = mapaDePrecosDaRota(comRegra.map((r) => ({
        ...r, vehicle_id: r.vehicles.id, is_active: true,
      })), req.query.region_id || null);
      const map = new Map();
      for (const r of comRegra) {
        const preco = precos.get(r.vehicles.id);
        if (preco && !map.has(r.vehicles.id)) {
          map.set(r.vehicles.id, { ...r.vehicles, base_price: preco });
        }
      }
      return res.json([...map.values()].sort((a, b) => (a.display_order || 0) - (b.display_order || 0)));
    }

    // Rota de agência só leva os veículos que ela escolheu: a frota comum não
    // tem preço ali e o pedido seria recusado no fim.
    if (rota.owner_operator_id) return res.json([]);

    // Sem regra própria: a frota do MODAL da rota.
    //
    // Numa rota AÉREA isso vira "todos os veículos aéreos" — e aí o
    // `requires_opt_in` não se aplica: ele existe para o helicóptero não vazar
    // para as listas comuns, e aqui a lista é justamente a aérea. Sem essa
    // ressalva, uma rota aérea nova (ainda sem matriz de preço) abriria vazia,
    // que é o cadastro incompleto travando a reserva.
    // comTransporte: is_transport (089) separa veículo de serviço adicional.
    // Sem a coluna, cai para o comportamento antigo (tudo é transporte).
    const { soDaTuriva } = await filtrosDaTuriva();
    const montarLivres = (comModal, comOptIn, comTransporte = true) => {
      let q = supabase
        .from('vehicles')
        .select('id, name, vehicle_type, seat_capacity, luggage_capacity, image_url, description, display_order'
                + (comTransporte ? ', is_transport' : ''))
        .eq('is_active', true)
        .eq('is_transfer_allowed', true);
      if (req.query.region_id) q = q.eq('region_id', req.query.region_id);
      if (comModal && modalDaRota) q = q.eq('modal', modalDaRota);
      if (comOptIn) q = q.eq('requires_opt_in', false);
      if (comTransporte) q = q.eq('is_transport', true);
      return soDaTuriva(q).order('display_order');
    };

    const ehAerea = modalDaRota === 'aereo';
    let { data: livres, error: e2 } = await montarLivres(true, !ehAerea);
    if (e2?.code === '42703') {
      // 073 (modal) ou 066 (requires_opt_in) pendente: cai para o comportamento
      // que a coluna existente permitir, em vez de devolver 500.
      console.warn('[transfers] coluna de frota ausente; seguindo sem o filtro:', e2.message);
      ({ data: livres, error: e2 } = await montarLivres(true, !ehAerea, false));
      if (e2?.code === '42703') ({ data: livres, error: e2 } = await montarLivres(false, true, false));
      if (e2?.code === '42703') ({ data: livres, error: e2 } = await montarLivres(false, false, false));
    }
    if (e2) throw e2;
    // Rotas sem matriz ainda usam o valor legado; a API publica o preço
    // efetivo para que o carrinho não invente R$ 0 ou troque o preço no botão.
    res.json((livres || []).map((v) => ({ ...v, base_price: Number(rota.default_price) })));
  } catch (err) { next(err); }
});

router.post('/calculate', async (req, res, next) => {
  try {
    const { region_id, route_id, service_date, service_time, coupon_code, vehicles } = req.body;

    if (!region_id || !route_id || !service_date || !service_time) {
      return res.status(400).json({
        error: 'region_id, route_id, service_date e service_time são obrigatórios',
      });
    }

    const result = await calculateTabbedTransfer({
      regionId:    region_id,
      routeId:     route_id,
      serviceDate: service_date,
      serviceTime: service_time,
      couponCode:  coupon_code,
      vehicles:    vehicles,
      userId:      req.user?.id,
    });

    res.json(result);
  } catch (err) { next(err); }
});

// ── POST /api/transfers/surcharge ─────────────────────
// Acréscimo de data (alta temporada / feriado) sobre um subtotal já conhecido.
// Usado para PREVIEW nas telas (translado e checkout) assim que o cliente
// escolhe a data — sem validação de antecedência e calculado sobre o subtotal
// real (preço da rota × veículos), igual ao que o pagamento cobra.
router.post('/surcharge', async (req, res, next) => {
  try {
    const { region_id, service_date, service_id } = req.body;
    const subtotal = Number(req.body.subtotal) || 0;

    if (!region_id || !service_date || subtotal <= 0) {
      return res.json({ seasonAdditional: 0, total: subtotal });
    }

    const seasonAdditional = await getDateSurcharge(region_id, service_date, subtotal, await donoDoServico('transfer', service_id));
    res.json({
      seasonAdditional,
      total: Math.round((subtotal + seasonAdditional) * 100) / 100,
    });
  } catch (err) { next(err); }
});

// =============================================================================
// COTAÇÕES (rotas livres via Maps)
// =============================================================================

const quoteSchema = z.object({
  region_id:                z.string().uuid(),
  origin_place_id:          z.string().optional(),
  origin_place_name:        z.string().min(2),
  origin_latitude:          z.number().optional(),
  origin_longitude:         z.number().optional(),
  origin_address_text:      z.string().optional(),
  destination_place_id:     z.string().optional(),
  destination_place_name:   z.string().min(2),
  destination_latitude:     z.number().optional(),
  destination_longitude:    z.number().optional(),
  destination_address_text: z.string().optional(),
  service_date:             z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  service_time:             z.string().regex(/^\d{2}:\d{2}$/),
  people_count:             z.number().int().min(1).max(50),
  luggage_count:            z.number().int().min(0).max(20).default(0),
  special_notes:            z.string().optional(),
  // Rota SOB COTAÇÃO da vitrine (128) de onde o pedido nasceu — a etiqueta
  // que mostra à cooperativa qual rota o cliente escolheu.
  route_id:                 z.string().uuid().optional().nullable(),
  // Pedido feito dentro da loja de uma agência (/loja/<@>): vai só para ela.
  loja:                     z.string().trim().max(81).optional().nullable(),
});

const rotuloDaRota = (r) => (r ? `${r.origin_name} → ${r.destination_name}` : null);

// Etiqueta da rota em cada cotação: { route_id, route_label }. Consulta à parte
// e tolerante — a view do operador não tem a coluna, e sem a migração 128 a
// lista sai como sempre (sem etiqueta).
async function comEtiquetaDaRota(linhas) {
  const lista = linhas || [];
  const ids = lista.map((q) => q.id).filter(Boolean);
  if (!ids.length) return lista;
  try {
    const { data: refs, error } = await supabase.from('transfer_quotes').select('id, route_id').in('id', ids);
    if (error) throw error;
    const rotaIds = [...new Set((refs || []).map((r) => r.route_id).filter(Boolean))];
    if (!rotaIds.length) return lista;
    const { data: rotas } = await supabase
      .from('transfer_routes').select('id, origin_name, destination_name, cover_image_url').in('id', rotaIds);
    const porId = new Map((rotas || []).map((r) => [r.id, r]));
    const porCotacao = new Map((refs || []).map((r) => [r.id, r.route_id]));
    return lista.map((q) => {
      const rotaId = porCotacao.get(q.id);
      return rotaId ? { ...q, route_id: rotaId, route_label: rotuloDaRota(porId.get(rotaId)), cover_image_url: porId.get(rotaId)?.cover_image_url || null } : q;
    });
  } catch (e) {
    console.warn('[transfers] etiqueta da rota indisponível (128 pendente?):', e.message);
    return lista;
  }
}

// Enrich only the exact IDs already selected by the caller's authorized list.
async function comGrupoDaCotacao(linhas) {
  const lista = linhas || [];
  const ids = [...new Set(lista.map(q => q.id).filter(Boolean))];
  if (!ids.length) return lista;
  const { data, error } = await supabase.from('turiva_transfer_quote_group_legs')
    .select('quote_id, user_id, group_id, direction').in('quote_id', ids);
  if (error && ['42P01', 'PGRST205'].includes(error.code)) return lista;
  if (error) throw error;
  const porId = new Map((data || []).filter(q => q.group_id && ['ida', 'volta'].includes(q.direction))
    .map(q => [q.quote_id, q]));
  return lista.map(q => {
    const grupo = porId.get(q.id);
    return grupo && (!q.user_id || q.user_id === grupo.user_id)
      ? { ...q, group_id: grupo.group_id, group_leg: grupo.direction } : q;
  });
}

// Ida e volta pedida na loja de uma agência: as duas cotações nascem reservadas
// para ela (o caminho comum cria o par já visível para todas).
async function idaEVoltaNaLoja({ body, roundTrip, rota, user }) {
  const { loja, route_id: _r, ...base } = body; // eslint-disable-line no-unused-vars
  const dia = (d) => dayjs(d).format('DD/MM');
  const notas = String(base.special_notes || '').split(/\r?\n/).filter((l) => l && !l.startsWith('Ida e volta (mesmos passageiros, veículos e adicionais). Volta: '));
  const comum = { ...base, region_id: rota.transfers.region_id, user_id: user.id, source_channel: 'app', status: 'pending_quote' };
  const [idIda, idVolta] = ['ida', 'volta'].map((d) => idDoTrecho(roundTrip.chave_grupo, d, user.id));
  const linhas = [
    { ...comum, id: idIda, origin_place_name: rota.origin_name, destination_place_name: rota.destination_name,
      special_notes: [...notas, `Também pediu a volta: ${dia(roundTrip.volta_data)} às ${roundTrip.volta_hora}.`].join('\n') },
    { ...comum, id: idVolta, origin_place_name: rota.destination_name, destination_place_name: rota.origin_name,
      service_date: roundTrip.volta_data, service_time: roundTrip.volta_hora,
      special_notes: [...notas, `Volta do translado de ${dia(body.service_date)} às ${body.service_time}.`].join('\n') },
  ];
  // Na volta, o embarque é o destino da ida.
  const v = linhas[1];
  for (const c of ['place_id', 'latitude', 'longitude', 'address_text']) [v['origin_' + c], v['destination_' + c]] = [base['destination_' + c], base['origin_' + c]];
  const resposta = async (novo) => {
    const { data, error } = await supabase.rpc('turiva_agrupar_cotacoes_transfer', { p_ator:user.id,p_ida:idIda,p_volta:idVolta });
    if (error) throw error;
    return { ...roundTripQuoteResult({ ...data, novo }), da_loja: true };
  };
  const { data: jaExiste, error: eBusca } = await supabase.from('transfer_quotes').select('id').in('id', [idIda, idVolta]).eq('user_id', user.id);
  if (eBusca) throw eBusca;
  if (jaExiste?.length === 2) return resposta(false);
  const feitos = [];
  let agencia;
  try {
    for (const l of linhas) { ({ agencia } = await reservarPedido('translado', loja, supabase, l.id, l.service_date)); feitos.push(l.id); }
    // Um insert só: entram os dois trechos ou nenhum.
    let { error } = await supabase.from('transfer_quotes').insert(linhas.map((l, i) => i === 0 ? ({ ...l, route_id: rota.id }) : l));
    if (error && colunaFaltante(error) === 'route_id') ({ error } = await supabase.from('transfer_quotes').insert(linhas));
    if (error) throw error;
  } catch (e) {
    for (const id of feitos) await soltarPedido('translado', id);
    throw e;
  }
  const agrupado = await resposta(true);
  const trecho = `Ida: ${rota.origin_name} → ${rota.destination_name}; volta: ${rota.destination_name} → ${rota.origin_name}`;
  const quando = `Ida ${dia(body.service_date)} às ${body.service_time}; volta ${dia(roundTrip.volta_data)} às ${roundTrip.volta_hora}`;
  notifyUser({ userId: agencia.id, templateKey: 'new_transfer_quote', title: 'Pedido na sua loja',
    body: `${user.full_name} quer ida e volta: ${trecho} em ${quando}. Abra para definir os dois valores.` });
  notifyAgenciaPedidoLoja(supabase, agencia, { titulo: 'Translado, ida e volta', rota: trecho, quando, pessoas: body.people_count,
    veiculos: notas.join('\n').match(/^Veículos desejados: (.+)$/m)?.[1] })
    .catch((err) => console.error('[whatsapp] pedido da loja falhou:', err.message));
  return agrupado;
}

// ── POST /api/transfers/quotes ─────────────────────────
router.post(['/quotes', '/quotes/round-trip'], authenticate, async (req, res, next) => {
  try {
    const body = quoteSchema.parse(req.body);

    const roundTrip = readRoundTripQuote(req.body);
    if (roundTrip?.error) return res.status(400).json({ error: roundTrip.error });
    const pedidoAgrupado = req.path === '/quotes/round-trip';
    if (pedidoAgrupado !== Boolean(roundTrip)) return res.status(400).json({ error: 'Use o formulário correto para cotar um ou dois trechos.' });
    if (roundTrip) {
      const { data: selected, error: routeError } = await supabase
        .from('transfer_routes')
        .select('id, origin_name, destination_name, transfers!inner(region_id,is_active)')
        .eq('id', body.route_id).eq('is_active', true).eq('quote_only', true)
        .eq('transfers.is_active', true).maybeSingle();
      if (routeError) throw routeError;
      if (!selected?.transfers?.region_id) return res.status(400).json({ error: 'Selecione uma rota ativa da vitrine sob cotação.' });
      await validateTransferAdvance(body.service_date, body.service_time, { serviceId: selected.id });
      await validateTransferAdvance(roundTrip.volta_data, roundTrip.volta_hora, { serviceId: selected.id });
      if (body.loja) return res.status(201).json(await idaEVoltaNaLoja({ body, roundTrip, rota: selected, user: req.user }));
      const { data, error } = await supabase.rpc('turiva_criar_cotacoes_ida_volta', {
        p_ator: req.user.id,
        p_chave: roundTrip.chave_grupo,
        p_ida: {
          ...body, route_id: selected.id, region_id: selected.transfers.region_id,
          origin_place_name: selected.origin_name, destination_place_name: selected.destination_name,
          special_notes: body.special_notes?.split(/\r?\n/).filter(l => !l.startsWith('Ida e volta (mesmos passageiros, veículos e adicionais). Volta: ')).join('\n') || undefined,
        },
        p_volta_data: roundTrip.volta_data,
        p_volta_hora: roundTrip.volta_hora,
      });
      if (error?.code === '23505') return res.status(409).json({ error: 'Esta referência já está associada a outro pedido.' });
      if (error?.code === '22023' || error?.code === '23514') return res.status(400).json({ error: 'Não foi possível validar os dois trechos.' });
      if (error) throw error;
      if (data?.estado === 'conflito') return res.status(409).json({ error: 'Esta referência já está associada a outro pedido.' });
      if (data?.estado === 'indisponivel') return res.status(403).json({ error: 'Esta conta não pode solicitar este pedido.' });
      if (data?.estado === 'invalido') return res.status(400).json({ error: 'Não foi possível validar os dois trechos.' });
      const group = roundTripQuoteResult(data);
      if (group.novo) {
        notifyClientQuoteReceived(supabase, req.user.id, true);
        void notifyOperatorsAndAdmin({ fleetModalSlug:'terrestre',servico:{service_type:'transfer',service_id:selected.id},
          templateKey:'new_transfer_quote',title:'Nova cotação de ida e volta',
          body:`Ida: ${selected.origin_name} → ${selected.destination_name} em ${dayjs(body.service_date).format('DD/MM')} às ${body.service_time}. Volta: ${selected.destination_name} → ${selected.origin_name} em ${dayjs(roundTrip.volta_data).format('DD/MM')} às ${roundTrip.volta_hora}. Defina os dois valores.`
        }).catch(()=>console.error('[push] aviso de ida e volta falhou'));
      }
      // Confirmar o registro no banco é independente do canal de aviso.
      void tryGroupedQuoteNotification(group, {
        ...body, id: group.ida_id, user_id: req.user.id, route_id: selected.id,
        origin_place_name: selected.origin_name, destination_place_name: selected.destination_name,
        region_id: selected.transfers.region_id,
        route_label: rotuloDaRota(selected),
        quote_round_trip: { group_id: group.group_id, volta_id: group.volta_id,
          service_date: roundTrip.volta_data, service_time: roundTrip.volta_hora },
      }, quote => notifyOperatorsNewQuote(supabase, quote), () =>
        console.error('[whatsapp] notificação de cotação ida e volta falhou'));
      return res.status(group.novo ? 201 : 200).json(group);
    }

    // Valida antecedência mínima de 4h
    await validateTransferAdvance(body.service_date, body.service_time);

    // Rota sob cotação de onde o pedido veio: confere que existe (id inventado
    // não vira etiqueta) e guarda o rótulo para os avisos.
    let rota = null;
    if (body.route_id) {
      const { data: r } = await supabase
        .from('transfer_routes').select('id, origin_name, destination_name')
        .eq('id', body.route_id).eq('is_active', true).maybeSingle();
      rota = r || null;
    }
    const { route_id: _routeId, loja: slugLoja, ...semEtiqueta } = body;
    const pedido = slugLoja ? await reservarPedido('translado', slugLoja, supabase, undefined, body.service_date) : null;
    const linha = { ...(pedido ? { id: pedido.id } : {}), ...semEtiqueta, user_id: req.user.id, source_channel: 'app', status: 'pending_quote' };

    let { data, error } = await supabase
      .from('transfer_quotes')
      .insert(rota ? { ...linha, route_id: rota.id } : linha)
      .select()
      .single();
    // Sem a migração 128 (coluna route_id): a etiqueta vai nas observações,
    // que a cooperativa já lê.
    if (error && rota && colunaFaltante(error) === 'route_id') {
      const obs = [`Rota da vitrine: ${rotuloDaRota(rota)}`, linha.special_notes].filter(Boolean).join(' · ');
      ({ data, error } = await supabase
        .from('transfer_quotes').insert({ ...linha, special_notes: obs }).select().single());
    }

    if (error && pedido) await soltarPedido('translado', pedido.id);
    if (error) throw error;

    // Pedido da loja: só a agência dona é avisada, no app e no WhatsApp.
    if (pedido) {
      const quando = `${dayjs(body.service_date).format('DD/MM')} às ${body.service_time}`;
      const trecho = `${body.origin_place_name} → ${body.destination_place_name}`;
      notifyUser({ userId: pedido.agencia.id, templateKey: 'new_transfer_quote', title: 'Pedido na sua loja',
        body: `${req.user.full_name} quer um translado: ${trecho} em ${quando}. Abra para enviar o valor.` });
      notifyAgenciaPedidoLoja(supabase, pedido.agencia, { titulo: 'Translado', rota: trecho, quando, pessoas: body.people_count,
        veiculos: body.special_notes?.match(/^Veículos desejados: (.+)$/m)?.[1] })
        .catch((err) => console.error('[whatsapp] pedido da loja falhou:', err.message));
      return res.status(201).json({ ...data, da_loja: true });
    }

    notifyClientQuoteReceived(supabase, data.user_id);

    // Avisa operadores + admin sobre a nova solicitação de translado personalizado
    await notifyOperatorsAndAdmin({
      // Mesmo corte do WhatsApp logo abaixo: translado personalizado é de rua.
      fleetModalSlug: 'terrestre',
      servico:        { service_type: 'transfer', service_id: rota?.id },
      templateKey: 'new_transfer_quote',
      title:       'Nova cotação de translado',
      body:        `${req.user.full_name} pediu ${rota ? 'o translado da vitrine (sob cotação)' : 'um translado personalizado'}: ${body.origin_place_name} → ${body.destination_place_name} em ${dayjs(body.service_date).format('DD/MM')} às ${body.service_time}. Abra para cotar.`,
    });

    // WhatsApp pras operadores (fire-and-forget) — mesma estratégia da
    // solicitação normal, mas com mensagem indicando que é cotação personalizada
    // e que precisa enviar valor (não só aceitar).
    notifyOperatorsNewQuote(supabase, { ...data, route_label: rotuloDaRota(rota) }).catch((err) =>
      console.error('[whatsapp] notificação de cotação falhou:', err.message));

    res.status(201).json(data);
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: 'Dados inválidos', details: err.errors });
    }
    next(err);
  }
});

// ── GET /api/transfers/quotes — turista vê suas cotações
router.get('/quotes', authenticate, async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('transfer_quotes')
      .select('*')
      .eq('user_id', req.user.id)
      .order('created_at', { ascending: false });

    if (error) throw error;
    res.json(await comGrupoDaCotacao(await comEtiquetaDaRota(await anexarPctNasCotacoes(await soDaLoja('translado', data, req.query.loja)))));
  } catch (err) { next(err); }
});

// Contato do cliente numa cotação: só depois que ela vira reserva PAGA.
//
// A cotação é, por definição, anterior ao pagamento — o operador manda o preço
// e o cliente decide. Com telefone em mãos nessa hora, nada impede combinar por
// fora e a cotação simplesmente nunca ser aceita: a plataforma some do negócio
// que ela trouxe.
//
// Para cotar, o operador precisa da rota, da data e do número de pessoas — não
// do nome nem do telefone. O contato aparece depois, na reserva paga.
// O Admin vê o nome (é ele quem fecha a cotação pelo WhatsApp e precisa saber
// com quem fala); o telefone continua só no contato verificado.
function esconderContatoDaCotacao(linhas, usuario) {
  return (linhas || []).map((q) => {
    // Cliente da própria loja da agência: ela atende direto.
    const liberado = (q.status === 'accepted' && q.booking_id) || q.da_loja;
    if (liberado) return q;
    const { client_phone, client_name, client_email, ...resto } = q;
    return { ...resto, ...(usuario?.user_type === 'admin' ? { client_name } : {}), customer_locked: true };
  });
}

// ── GET /api/transfers/quotes/pending — operador ────
router.get('/quotes/pending', authenticate, requireOperator, async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('v_quotes_dashboard')
      .select('*').not('id','in',filtroArquivoTeste(ARQUIVO_TESTE_TRANSLADOS))
      .order('is_urgent', { ascending: false })
      .order('service_date');

    if (error) throw error;
    res.json(await comPropostasEnviadas(supabase, 'translado', esconderContatoDaCotacao(await comGrupoDaCotacao(await comEtiquetaDaRota(await cotacoesDoVendedor(req, 'translado', await pedidosVisiveis('translado', data, req.user)))), req.user), { admin: req.user.user_type === 'admin' }));
  } catch (err) { next(err); }
});

// ── GET /api/transfers/quotes/history — cotações já respondidas (operador)
router.get('/quotes/history', authenticate, requireOperator, async (req, res, next) => {
  try {
    // Sem embed por FK (frágil — depende do PostgREST resolver o relacionamento
    // certo entre as 2 FKs de transfer_quotes para users). Busca os clientes à
    // parte e junta em memória, igual ao /operator/bookings.
    const { data: todas, error } = await supabase
      .from('transfer_quotes')
      .select('*')
      .in('status', ['quoted', 'accepted', 'expired', 'rejected'])
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) throw error;
    const quotes = await cotacoesDoVendedor(req, 'translado', await pedidosVisiveis('translado', todas, req.user));

    const userIds = [...new Set((quotes || []).map((q) => q.user_id).filter(Boolean))];
    let byId = new Map();
    if (userIds.length > 0) {
      const { data: users, error: uErr } = await supabase
        .from('users')
        .select('id, full_name, phone, email')
        .in('id', userIds);
      if (uErr) throw uErr;
      byId = new Map((users || []).map((u) => [u.id, u]));
    }

    // Mesmo corte do /pending: contato só quando a cotação virou reserva paga.
    res.json(await comPropostasEnviadas(supabase, 'translado', (await comGrupoDaCotacao(quotes)).map((q) => {
      const liberado = (q.status === 'accepted' && q.booking_id) || q.da_loja;
      return liberado
        ? { ...q, users: byId.get(q.user_id) || null }
        : { ...q, users: null, customer_locked: true };
    }), { admin: req.user.user_type === 'admin' }));
  } catch (err) { next(err); }
});

// A precificação de um grupo utiliza os IDs registrados pelo banco, nunca IDs
// recebidos do navegador. Ambos os trechos são gravados numa única transação.
router.patch('/quotes/group/:id/quote', authenticate, requireOperator, async (req,res,next)=>{
  try {
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(req.params.id)) return res.status(404).json({error:'Grupo não encontrado.'});
    const input=groupedQuotePriceInput(req.body);
    if(!input) return res.status(400).json({error:'Informe valores válidos para ida e volta.'});
    if(input.manual && req.user.user_type!=='admin') return res.status(403).json({error:'Somente o Admin pode registrar proposta manual.'});
    const {data:refs,error:er}=await supabase.from('turiva_transfer_quote_group_legs')
      .select('quote_id,user_id,direction').eq('group_id',req.params.id);
    if(er) throw er;
    if(refs?.length!==2 || new Set(refs.map(r=>r.direction)).size!==2 || refs[0].user_id!==refs[1].user_id)
      return res.status(404).json({error:'Grupo não encontrado.'});
    const ids=refs.map(r=>r.quote_id);
    // Não amplie o acesso: repetir as verificações de cada cotação avulsa.
    for(const id of ids){
      const dono=await donoDoPedido('translado',id);
      if(!podeVerCotacao(dono,req.user)) return res.status(403).json({error:'Pedido indisponível para esta agência.'});
      if(!dono && await semCotacao(req.user)) return res.status(403).json({error:COTACAO_NO_COMPLETO});
      if(req.user.user_type==='operator' && !dono && (await cotacoesDesligadas('translado',[id],req.user.id)).size)
        return res.status(409).json({error:SERVICO_DESLIGADO});
    }
    const {data:linhas,error:el}=await supabase.from('transfer_quotes')
      .select('id,user_id,origin_place_name,destination_place_name,service_date,service_time,status,booking_id,people_count').in('id',ids);
    if(el) throw el;
    if(linhas?.length!==2 || linhas.some(q=>q.user_id!==refs[0].user_id || q.status!=='pending_quote' || q.booking_id))
      return res.status(409).json({error:'Um dos trechos já foi respondido. Atualize o painel.'});
    const legs=linhas.map(q=>({...q,direction:refs.find(r=>r.quote_id===q.id).direction}));
    const mensagem=groupedQuoteReadyMessage(legs,input,req.params.id);
    if(!mensagem) return res.status(400).json({error:'Confira os trechos e os valores.'});
    const {data:cfg}=await supabase.from('system_settings').select('setting_value').eq('setting_key','quote_expiry_hours').maybeSingle();
    const horas=Number.parseInt(cfg?.setting_value||'2',10)||2;
    const {data:resultado,error}=await supabase.rpc('turiva_precificar_grupo_translado',{
      p_grupo:req.params.id,p_ator:req.user.id,p_ida:input.ida,p_volta:input.volta,
      p_expira:dayjs().add(horas,'hour').toISOString(),p_notas:input.notes,p_manual:input.manual,
      p_taxa_bps:input.bps,p_vendedor:req.vendedor?.id||null,
    });
    if(error?.message==='turiva_cotacao_horario_passado') return res.status(409).json({error:'Um dos horários já passou.'});
    if(error) throw error;
    if(resultado?.estado!=='ok') return res.status(409).json({error:'Não foi possível cotar os dois trechos. Atualize a lista.'});
    // O banco já confirmou os dois valores. Falha do canal de aviso nunca deve
    // transformar o registro em erro de gravação nem induzir novo envio.
    if(!input.manual){
      void (async()=>{
        const loja=await lojaDaCotacao(ids[0]);
        void notifyUser({userId:refs[0].user_id,templateKey:'quote_ready',title:'Cotação de ida e volta pronta 💸',body:mensagem,
          ...(loja ? {url:loja.caminho+'/minhas-reservas'} : {})}).catch(()=>console.error('[push] cotação agrupada falhou'));
        await notifyClientGroupedQuoteReady(supabase,refs[0].user_id,mensagem,loja);
      })().catch(()=>console.error('[whatsapp] aviso de ida e volta falhou'));
    }
    res.json({group_id:req.params.id,proposta_enviada:input.manual,total_centavos:input.ida+input.volta});
  }catch(err){next(err)}
});

// ── PATCH /api/transfers/quotes/:id/quote — operador define preço
router.patch('/quotes/:id/quote', authenticate, requireOperator, async (req, res, next) => {
  try {
    const quoted_price = Number(req.body.quoted_price);
    // Aceita quote_notes ou operator_notes (nome enviado pelo painel da coop.)
    const quote_notes  = req.body.quote_notes ?? req.body.operator_notes ?? null;
    const propostaManual = req.body.entrega_whatsapp_manual === true;
    if (propostaManual && req.user.user_type !== 'admin') {
      return res.status(403).json({ error: 'Somente o administrador pode registrar uma proposta enviada manualmente' });
    }

    if (!Number.isFinite(quoted_price) || quoted_price <= 0) {
      return res.status(400).json({ error: 'Informe um preço válido' });
    }

    // Confirma existência e estado da cotação — erros claros em vez de genérico
    const { data: existing, error: findErr } = await supabase
      .from('transfer_quotes')
      .select('id, status')
      .eq('id', req.params.id)
      .maybeSingle();
    if (findErr) { console.error('[quote] busca falhou:', findErr); return res.status(500).json({ error: findErr.message }); }
    if (!existing) {
      console.warn('[quote] não encontrada id=%s', req.params.id);
      return res.status(404).json({ error: `Cotação ${req.params.id} não encontrada` });
    }
    if (existing.status !== 'pending_quote') {
      return res.status(409).json({ error: 'Esta cotação já foi respondida. Atualize a lista.' });
    }

    if (!podeVerCotacao(await donoDoPedido('translado', existing.id), req.user)) {
      return res.status(403).json({ error: 'Este pedido foi feito na loja de outra agência.' });
    }
    if (await semCotacao(req.user) && !(await donoDoPedido('translado', existing.id))) return res.status(403).json({ error: COTACAO_NO_COMPLETO });
    if (req.user.user_type === 'operator' && !(await donoDoPedido('translado', existing.id)) && (await cotacoesDesligadas('translado', [existing.id], req.user.id)).size) {
      return res.status(409).json({ error: SERVICO_DESLIGADO });
    }

    if (req.user.user_type !== 'admin' && await propostaWhatsappRegistrada(supabase, 'translado', existing.id)) {
      return res.status(409).json({ error: 'Esta cotação está em atendimento pelo WhatsApp da Turiva.' });
    }

    // Prazo para o cliente responder (configurável — padrão 2h)
    const { data: setting } = await supabase
      .from('system_settings')
      .select('setting_value')
      .eq('setting_key', 'quote_expiry_hours')
      .maybeSingle();

    const expiryHours = parseInt(setting?.setting_value || '2');
    const expiresAt   = dayjs().add(expiryHours, 'hour').toISOString();

    const { data, error } = await supabase
      .from('transfer_quotes')
      .update({
        quoted_price,
        quote_notes,
        status:             'quoted',
        quoted_by_user_id:  req.user.id,
        quoted_at:          new Date().toISOString(),
        expires_at:         expiresAt,
      })
      .eq('id', req.params.id)
      .eq('status', 'pending_quote')
      .select('*')
      .single();

    if (error?.message === 'turiva_cotacao_horario_passado') return res.status(409).json({ error: 'O horário do serviço já passou ou está indisponível. Solicite uma nova cotação.' });
    if (error) { console.error('[quote] update falhou:', error); return res.status(500).json({ error: error.message }); }
    if (!data)  return res.status(409).json({ error: 'Cotação já respondida por outro operador.' });
    await registrarCotacao(req, 'translado', data.id);

    // Notifica o cliente na central do app (best-effort)
    if (!propostaManual) {
      const loja = await lojaDaCotacao(data.id);
      notifyUser({
        userId:      data.user_id,
        templateKey: 'quote_ready',
        title:       'Sua cotação está pronta 💸',
        body:        `Seu translado ${data.origin_place_name} → ${data.destination_place_name} saiu por R$ ${quoted_price.toFixed(2)}. Abra o app para aceitar (válido por ${expiryHours}h).`,
        ...(loja ? { url: loja.caminho + '/minhas-reservas' } : {}),
      });

      // WhatsApp pro cliente com o valor — sem isso a cotação some no app.
      notifyClientQuoteReady(supabase, data, loja).catch((err) =>
        console.error('[whatsapp] aviso cliente cotação falhou:', err.message));
    }

    res.json(data);
  } catch (err) { next(err); }
});

// ── POST /api/transfers/quotes/:id/accept — cliente aceita
router.post('/quotes/:id/accept', authenticate, async (req, res, next) => {
  try {
    const { data: quote, error } = await supabase
      .from('transfer_quotes')
      .select('*')
      .eq('id', req.params.id)
      .eq('user_id', req.user.id)
      .eq('status', 'quoted')
      .single();

    if (error || !quote) {
      return res.status(404).json({ error: 'Cotação não encontrada ou não disponível' });
    }

    // Verifica se não expirou
    if (quote.expires_at && dayjs().isAfter(dayjs(quote.expires_at))) {
      await supabase
        .from('transfer_quotes')
        .update({ status: 'expired' })
        .eq('id', quote.id);
      return res.status(400).json({ error: 'Esta cotação expirou. Solicite uma nova.' });
    }

    const { data: aceite, error: erroAceite } = await supabase.from('transfer_quotes')
      .update({ status: 'accepted', client_responded_at: new Date().toISOString() })
      .eq('id', quote.id).eq('user_id', req.user.id).eq('status','quoted').select('id').maybeSingle();
    if (erroAceite?.message === 'turiva_cotacao_horario_passado') return res.status(409).json({ error: 'O horário do serviço já passou ou está indisponível. Solicite uma nova cotação.' });
    if (erroAceite) throw erroAceite;
    if (!aceite) return res.status(409).json({ error: 'Cotação não está mais disponível.' });

    // Cria a reserva já atribuída ao operador que cotou — pula a fila geral
    // de aceite, pois o preço e o prestador já foram negociados na cotação.
    // Janela: cliente tem 24h pra pagar; depois disso o sweep do admin vê
    // como expirada e libera a agenda da coop (sem isso, ficava preso).
    const bookingCode = `GJ${Date.now().toString(36).toUpperCase().slice(-6)}`;
    const baseQuoteBooking = {
      booking_code:       bookingCode,
      user_id:            req.user.id,
      region_id:          quote.region_id,
      service_type:       'transfer',
      service_id:         quote.id,
      operator_id:        await donoDoPedido('translado', quote.id) || quote.quoted_by_user_id,
      booking_mode:       'private',
      service_date:       quote.service_date,
      service_time:       quote.service_time,
      people_count:       quote.people_count,
      origin_text:        quote.origin_place_name,
      destination_text:   quote.destination_place_name,
      // Coordenadas do embarque (vindas da cotação) → pin de localização do
      // motorista no WhatsApp, igual ao passeio.
      pickup_latitude:    quote.origin_latitude ?? null,
      pickup_longitude:   quote.origin_longitude ?? null,
      pickup_place_name:  quote.origin_place_name || null,
      // Veículo pedido, adicionais e observações do cliente seguem para a
      // reserva: sem isto o motorista saía sem saber da cadeirinha ou do carro.
      special_notes:      [quote.special_notes,
        quote.quote_notes ? `Combinado com o operador: ${quote.quote_notes}` : null].filter(Boolean).join('\n') || null,
      total_amount:       quote.quoted_price,
      status_commercial:  'awaiting_payment',
      status_operational: 'assigned',
      payment_status:     'pending',
    };
    let { data: booking, error: bErr } = await supabase
      .from('bookings')
      .insert({
        ...baseQuoteBooking,
        acceptance_expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      })
      .select('id, booking_code')
      .single();
    if (bErr?.code === '42703') {
      // Migration 037 ainda não rodou — insere sem o campo.
      const retry = await supabase.from('bookings').insert(baseQuoteBooking).select('id, booking_code').single();
      booking = retry.data; bErr = retry.error;
    }
    if (bErr) throw bErr;

    await supabase.from('transfer_quotes').update({ booking_id: booking.id }).eq('id', quote.id);

    res.json({
      message:      'Cotação aceita! Prossiga para o pagamento.',
      quoted_price: quote.quoted_price,
      quote_id:     quote.id,
      booking_id:   booking.id,
      booking_code: booking.booking_code,
    });
  } catch (err) { next(err); }
});

// ── POST /api/transfers/quotes/:id/reject — cliente recusa
router.post('/quotes/:id/reject', authenticate, async (req, res, next) => {
  try {
    const { rejection_reason } = req.body;

    const { data, error } = await supabase
      .from('transfer_quotes')
      .update({
        status:               'rejected',
        rejection_reason,
        client_responded_at:  new Date().toISOString(),
      })
      .eq('id', req.params.id)
      .eq('user_id', req.user.id)
      .eq('status', 'quoted')
      .select()
      .single();

    if (error || !data) {
      return res.status(404).json({ error: 'Cotação não encontrada' });
    }

    res.json({ message: 'Cotação recusada.' });
  } catch (err) { next(err); }
});

// ── POST /api/transfers/quotes/:id/cancel — cliente cancela a solicitação
// Funciona em qualquer estado ativo (aguardando preço, cotada ou aceita).
router.post('/quotes/:id/cancel', authenticate, async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('transfer_quotes')
      .update({ status: 'cancelled', client_responded_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .eq('user_id', req.user.id)
      .in('status', ['pending_quote', 'quoted', 'accepted'])
      .select('id, booking_id')
      .single();

    if (error || !data) {
      return res.status(404).json({ error: 'Cotação não encontrada ou já finalizada' });
    }

    // Cancela em cascata o booking gerado pela cotação (se já havia sido
    // criado no /accept e ainda estiver aguardando pagamento). Sem isso, o
    // booking ficaria órfão em awaiting_payment ocupando a agenda da coop.
    if (data.booking_id) {
      await supabase.from('bookings')
        .update({ status_commercial: 'cancelled', status_operational: 'cancelled' })
        .eq('id', data.booking_id)
        .eq('status_commercial', 'awaiting_payment');
    }

    res.json({ message: 'Solicitação cancelada.' });
  } catch (err) { next(err); }
});

export default router;

