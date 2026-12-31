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
import { cartoesDeVeiculo, fixadoPorEla, lugaresNaLoja, menorNaLoja, precosDaLoja } from '../services/precosAgencia.js';
import { MERCADO, mercadoDe } from '../services/precoDeMercado.js';
import { capacidadeDasRotas } from '../services/capacidadeRotas.js';
import { comPropostasEnviadas, propostaWhatsappRegistrada } from '../services/propostaWhatsappEnviada.js';
import { notifyUser, notifyOperatorsAndAdmin } from '../services/notify.js';
import { notifyOperatorsNewQuote, notifyClientQuoteReady, notifyClientGroupedQuoteReady, notifyClientQuoteReceived, notifyAgenciaPedidoLoja, notifyDonoDoServico } from '../services/whatsapp.js';
import { COTACAO_NO_COMPLETO, semCotacao } from '../services/mensalidade.js';
import { cotacoesDoVendedor, registrarCotacao, soNasCidades } from '../services/vendedores.js';
import { cotacoesNaFila } from '../services/cooperativa.js';
import { naFila } from '../middleware/naFila.js';
import { agenciasParadas, donoDoServico, filtroDoSite, filtrosDaTuriva, marcarAgencia, respondeCotacao, rotasDoSite } from '../services/catalogoAgencia.js';
import { FIXO_NA_LOJA, SO_NA_LOJA, agenciaDaLoja, criadorDaCotacao, foraDaLoja, idDoTrecho, reservarPedido, soltarPedido, pedidosVisiveis, donoDoPedido, soDaLoja, lojaDaCotacao } from '../services/lojaPedidos.js';
import { comSinalNasCotacoes } from '../services/sinal.js';
import { SERVICO_DESLIGADO, cotacoesDesligadas } from '../services/servicoDesligado.js';
import { podeVerCotacao } from '../lib/servicoAgencia.js';
import { locaisDaCidade, padraoRota, conferirLocal } from '../services/locaisServico.js';
import { filtrarRotasDaRegiao, cotacoesNaRegiao, REGIAO_FORA, regioesDaAgencia, podeAtenderRegiao, filtrarDonosVitrine, regiaoDaLinha, contemRegiao } from '../services/regionScope.js';
import { exigirQuemCote, exigirQuemFacaCotacao, semCotacaoOrfa } from '../services/cotacaoNaCidade.js';
import { semModalOrfao } from '../services/modalidades.js';
import { recusaDaCotacao } from '../services/pedidoDividido.js';
import { conferirVeiculosPedidos, veiculosPedidosSchema, veiculosSobCotacao } from '../services/veiculosSobCotacao.js';
import { colunaFaltante } from '../lib/colunaFaltante.js';
import dayjs from 'dayjs';
import { readRoundTripQuote, roundTripQuoteResult, tryGroupedQuoteNotification, groupedQuotePriceInput, groupedQuoteReadyMessage } from '../services/roundTripQuotes.js';

import { buscarPontosCatalogo } from '../services/placeCatalog.js';
import { procurarLugares, centroDaBusca, municipioPorCoordenadas } from '../services/placeSearch.js';
import { guardarIndicacao, indicacaoDaCotacao } from '../services/affiliateCommission.js';
import { protegerCotacoes, contatosLiberados, protegerContato, ocultarContatoTexto, temContatoNaProposta, CONTATO_NA_PROPOSTA } from '../services/contatoCotacao.js';

const router = Router();

// ── GET /api/transfers/places/autocomplete ───────────────
router.get('/places/autocomplete', async (req, res) => {
  try {
    const predictions = await procurarLugares(req.query.q, {
      center: centroDaBusca(req.query.lat, req.query.lon),
      catalogo: (q, center) => buscarPontosCatalogo(supabase,q,center)
    });
    return res.json({ predictions });
  } catch (err) {
    console.warn('[places/autocomplete] busca indisponível:', err.message);
    return res.json({ predictions: [] });
  }
});

router.get('/places/reverse', async (req, res) => {
  const { lat, lon } = req.query;
  if (lat == null || lon == null || lat === '' || lon === '') return res.json({ details: null });
  const details = await municipioPorCoordenadas(Number(lat), Number(lon));
  return res.json({ details });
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
        { headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'location,formattedAddress,displayName' }, signal: AbortSignal.timeout(6000) }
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
    const gRes = await fetch(url, { signal: AbortSignal.timeout(6000) });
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
        estimated_duration_minutes, is_active, display_order, is_exclusive, region_id, region_ids,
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
export async function listarRotas(query = {}, { repetidas = false } = {}) {
  const { transfer_id, loja, region_id } = query;

  // A janela de saída (069) é opcional: sem a coluna, a lista sai sem ela.
  const montar = (janela = true) => supabase
    .from('transfer_routes')
    // is_exclusive/name do serviço-pai: o app separa os translados exclusivos
    // (ex.: helicóptero) num carrossel próprio, para não misturar com os
    // translados comuns — a diferença de preço confunde o cliente.
    .select('*, transfers ( name, is_exclusive, modal, short_description, full_description, booking_cutoff_time, min_advance_hours, region_id, region_ids' + (janela ? ', service_window_start, service_window_end' : '') + ' )')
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
  // A cidade selecionada é de exibição, não o ponto de partida.
  const agencia = loja ? await agenciaDaLoja(loja) : null;
  if (agencia) {
    const proprias = await montar().eq('owner_operator_id', agencia.id).eq('approval_status', 'approved');
    if (proprias.error && proprias.error.code !== '42703') throw proprias.error;
    const user={id:agencia.id,user_type:'operator'}, scope=await regioesDaAgencia(supabase,user);
    if(region_id&&!podeAtenderRegiao(scope,region_id))return [];
    const local=region_id?new Set([region_id]):scope;
    data=[...(await filtrarRotasDaRegiao(supabase,user,(proprias.data||[]).filter(r=>!transfer_id||r.transfer_id===transfer_id),local)).map(r=>({...r,own:true})),...await filtrarRotasDaRegiao(supabase,user,data,local)];
  } else {
    const extras=region_id?await locaisDaCidade(supabase,'transfer',region_id):new Map();
    data=await filtrarDonosVitrine(supabase,(data||[]).filter(r=>!region_id||padraoRota(r).includes(region_id)||(!r.owner_operator_id&&extras.has(r.id))),region_id,padraoRota);
    if (!loja) data = await semModalOrfao('transfer', data, region_id, agenciasParadas);
  }
  data = (data || []).map(marcarAgencia);
  const ids = data.map((r) => r.id).filter(Boolean)
  if (!ids.length) return data || []
  // Na loja de uma agência, os valores e a frota dela.
  if (agencia) {
    const [tabela, fora, soFixos] = await Promise.all([precosDaLoja('transfer', ids, { agencia: agencia.id, regiao: region_id || null }), foraDaLoja(agencia.id), semCotacao(agencia.id)]);
    if (fora?.bloqueados.includes('transfer')) return [];
    return data.map((r) => {
      const item = tabela.get(r.id), menor = menorNaLoja(item, fora?.veiculos);
      if (!r.own && fora?.soCotacao?.includes(r.id)) return { ...r, ...SO_NA_LOJA, from_price: null, has_vehicle_prices: false, max_pessoas: null };
      // Sob cotação no catálogo e com preço dela: na loja sai pelo valor que ela definiu.
      const fixo = fixadoPorEla(item, fora?.veiculos) ? { ...FIXO_NA_LOJA, default_price: menor } : {};
      return { ...r, ...fixo, from_price: menor ?? Number(r.default_price), has_vehicle_prices: !!item?.matriz && menor != null, max_pessoas: lugaresNaLoja(item, fora?.veiculos) };
    }).filter((r) => (!r.own || r.quote_only || r.has_vehicle_prices) && !(soFixos && r.quote_only)); // o Essencial não cota
  }
  const [menores, mercado] = await Promise.all([menoresPrecos('transfer', ids), mercadoDe('transfer', ids, { regiao: region_id })])
  // Rota de agência sem veículo no ar não tem como ser reservada: fica fora.
  const vendaveis = (data || []).filter((r) => !(r.agencia || r.own) || r.quote_only || menores.has(r.id))
  const lugares = repetidas ? new Map() : await capacidadeDasRotas(vendaveis);
  const prontas = vendaveis.map((r) => {
    const rota = {
      ...r, from_price: menores.get(r.id) ?? Number(r.default_price),
      has_vehicle_prices: menores.has(r.id),
      max_pessoas: lugares.get(r.id) || null, // no maior veículo da rota
    }, item = mercado.get(r.id), menor = menorNaLoja(item);
    // Mais de uma agência nesta rota: vale o menor valor entre elas.
    if (menor == null) return rota;
    return { ...rota, ...(fixadoPorEla(item) ? { ...FIXO_NA_LOJA, default_price: menor } : {}), from_price: menor, has_vehicle_prices: item.matriz, max_pessoas: lugaresNaLoja(item) };
  });
  return repetidas ? prontas : rotasDoSite(await semCotacaoOrfa(prontas, region_id));
}
router.get('/routes', async (req, res, next) => {
  try { res.json(await listarRotas(req.query)); } catch (err) { next(err); }
});

// ── GET /api/transfers/routes/:id/vehicles/cotacao ─────
// Os que fazem a rota e não têm valor: o cliente pede a cotação.
router.get('/routes/:id/vehicles/cotacao', async (req, res, next) => {
  try { res.json(await veiculosSobCotacao('transfer', req.params.id, req.query)); } catch (err) { next(err); }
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
    // Na loja de uma agência vale a tabela dela (o que ela não definiu, segue igual).
    const daLoja = req.query.loja ? await agenciaDaLoja(req.query.loja) : null;
    const disputada = daLoja ? null : (await mercadoDe('transfer', [rota.id], { regiao: req.query.region_id })).get(rota.id);
    if (disputada) return res.json(cartoesDeVeiculo(disputada)); // o menor valor de cada veículo
    if (daLoja) return res.json(cartoesDeVeiculo((await precosDaLoja('transfer', [rota.id], { agencia: daLoja.id, regiao: req.query.region_id || null })).get(rota.id)));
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
      // Sem corte por cidade: o veículo é da agência, que o leva aonde atende.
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
    const { region_id, route_id, service_date, service_time, coupon_code, vehicles, loja } = req.body;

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
      agencia:     loja ? (await agenciaDaLoja(loja))?.id || null : MERCADO,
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
  // Quem indicou o cliente (link /a/<código>): vale quando o valor for aceito.
  affiliate_code:           z.string().trim().max(40).optional().nullable(),
  // Os veículos escolhidos, para conferir se fazem mesmo esta rota.
  vehicles:                 veiculosPedidosSchema,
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
  const comum = { ...base, region_id: body.region_id, user_id: user.id, source_channel: 'app', status: 'pending_quote' };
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
    for (const l of linhas) { ({ agencia } = await reservarPedido('translado', loja, supabase, l.id, l.service_date, l.region_id)); feitos.push(l.id); }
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
  notifyUser({ userId: agencia.id, regiao: linhas[0].region_id, templateKey: 'new_transfer_quote', title: 'Pedido na sua loja',
    body: `Cliente solicitou ida e volta: ${trecho} em ${quando}. Abra para definir os dois valores.` });
  notifyAgenciaPedidoLoja(supabase, agencia, { id: linhas[0].id, titulo: 'Translado, ida e volta', rota: trecho, quando, pessoas: body.people_count, regiao: linhas[0].region_id,
    veiculos: notas.join('\n').match(/^Veículos desejados: (.+)$/m)?.[1] })
    .catch((err) => console.error('[whatsapp] pedido da loja falhou:', err.message));
  notifyClientQuoteReceived(supabase, user.id, true);
  return agrupado;
}

const ROTA_PARADA = 'Esta rota não está recebendo pedidos agora. Escolha outra.', DE_OUTRA_AGENCIA = 'Este pedido é de um serviço exclusivo de outra agência.';
// Cotação de uma rota criada por agência, pedida no site oficial: só ela é avisada.
function avisarCriadorDaRota(agenciaId, cliente, { id, rota, quando, pessoas, regiao }) {
  notifyUser({ userId: agenciaId, regiao, templateKey: 'new_transfer_quote', title: 'Nova cotação do seu serviço',
    body: `Cliente solicitou ${ocultarContatoTexto(rota)}. ${quando}. Abra para cotar.` });
  notifyDonoDoServico(supabase, agenciaId, { id, titulo: 'Translado sob cotação', rota, quando, pessoas, regiao })
    .catch((err) => console.error('[whatsapp] cotação da rota da agência falhou:', err.message));
}

// ── POST /api/transfers/quotes ─────────────────────────
router.post(['/quotes', '/quotes/round-trip'], authenticate, async (req, res, next) => {
  try {
    const { vehicles: veiculos, affiliate_code: indicadoPor, ...body } = quoteSchema.parse(req.body);

    const roundTrip = readRoundTripQuote(req.body);
    if (roundTrip?.error) return res.status(400).json({ error: roundTrip.error });
    const pedidoAgrupado = req.path === '/quotes/round-trip';
    if (pedidoAgrupado !== Boolean(roundTrip)) return res.status(400).json({ error: 'Use o formulário correto para cotar um ou dois trechos.' });
    if (roundTrip) {
      // Na loja, a rota com valor também vai por cotação quando o veículo não tem preço.
      const daVitrine = supabase
        .from('transfer_routes')
        .select('id, origin_name, destination_name, transfers!inner(region_id,is_active)')
        .eq('id', body.route_id).eq('is_active', true).eq('transfers.is_active', true);
      const { data: selected, error: routeError } = await (body.loja ? daVitrine : daVitrine.eq('quote_only', true)).maybeSingle();
      if (routeError) throw routeError;
      if (!selected?.transfers?.region_id) return res.status(400).json({ error: 'Selecione uma rota ativa da vitrine sob cotação.' });
      const agenciaLocal=body.loja?await agenciaDaLoja(body.loja):null;
      await conferirLocal(supabase,'transfer',selected.id,body.region_id,agenciaLocal?.id);
      await validateTransferAdvance(body.service_date, body.service_time, { serviceId: selected.id });
      await validateTransferAdvance(roundTrip.volta_data, roundTrip.volta_hora, { serviceId: selected.id });
      await conferirVeiculosPedidos('transfer', selected.id, veiculos, { loja: body.loja, cidade: body.region_id });
      if (body.loja) {
        const daLoja = await idaEVoltaNaLoja({ body, roundTrip, rota: selected, user: req.user });
        await guardarIndicacao('transfer_quotes', [daLoja.ida_id, daLoja.volta_id], indicadoPor, req.user.id);
        return res.status(201).json(daLoja);
      }
      const criou = await donoDoServico('transfer', selected.id);
      if (criou && !(await respondeCotacao(criou, 'transfer'))) return res.status(404).json({ error: ROTA_PARADA });
      await exigirQuemCote(body.region_id);
      const recusa = criou ? null : await recusaDaCotacao(body.region_id, { service_type: 'transfer', service_id: selected.id, special_notes: body.special_notes });
      if (recusa) return res.status(409).json(recusa);
      await exigirQuemFacaCotacao(body.region_id, { service_type: 'transfer', service_id: selected.id });
      const { data, error } = await supabase.rpc('turiva_criar_cotacoes_ida_volta', {
        p_ator: req.user.id,
        p_chave: roundTrip.chave_grupo,
        p_ida: {
          ...body, route_id: selected.id, region_id: body.region_id,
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
        await guardarIndicacao('transfer_quotes', [group.ida_id, group.volta_id], indicadoPor, req.user.id);
        notifyClientQuoteReceived(supabase, req.user.id, true);
        const quando = `Ida ${dayjs(body.service_date).format('DD/MM')} às ${body.service_time}; volta ${dayjs(roundTrip.volta_data).format('DD/MM')} às ${roundTrip.volta_hora}`;
        if (criou) avisarCriadorDaRota(criou, req.user, { id: group.ida_id, rota: `${selected.origin_name} → ${selected.destination_name}, ida e volta`, quando, pessoas: body.people_count, regiao: body.region_id });
        else void notifyOperatorsAndAdmin({ fleetModalSlug:'terrestre',servico:{service_type:'transfer',service_id:selected.id,region_id:body.region_id},
          templateKey:'new_transfer_quote',title:'Nova cotação de ida e volta',
          body:`Ida: ${selected.origin_name} → ${selected.destination_name} em ${dayjs(body.service_date).format('DD/MM')} às ${body.service_time}. Volta: ${selected.destination_name} → ${selected.origin_name} em ${dayjs(roundTrip.volta_data).format('DD/MM')} às ${roundTrip.volta_hora}. Defina os dois valores.`
        }).catch(()=>console.error('[push] aviso de ida e volta falhou'));
      }
      // Confirmar o registro no banco é independente do canal de aviso.
      if (!criou) void tryGroupedQuoteNotification(group, {
        ...body, id: group.ida_id, user_id: req.user.id, route_id: selected.id,
        origin_place_name: selected.origin_name, destination_place_name: selected.destination_name,
        region_id: body.region_id,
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
    let rota = null, criou = null;
    if (body.route_id) {
      const { data: r } = await supabase
        .from('transfer_routes').select('id, origin_name, destination_name')
        .eq('id', body.route_id).eq('is_active', true).maybeSingle();
      rota = r || null;
    }
    const { route_id: _routeId, loja: slugLoja, ...semEtiqueta } = body;
    if(rota){const a=slugLoja?await agenciaDaLoja(slugLoja):null;await conferirLocal(supabase,'transfer',rota.id,body.region_id,a?.id);}
    if (rota && !slugLoja) {
      criou = await donoDoServico('transfer', rota.id);
      if (criou && !(await respondeCotacao(criou, 'transfer'))) return res.status(404).json({ error: ROTA_PARADA });
    }
    if (!slugLoja) {
      await exigirQuemCote(body.region_id);
      const recusa = criou ? null : await recusaDaCotacao(body.region_id, { service_type: 'transfer', service_id: rota?.id, special_notes: body.special_notes });
      if (recusa) return res.status(409).json(recusa);
    }
    if (rota) await conferirVeiculosPedidos('transfer', rota.id, veiculos, { loja: slugLoja, cidade: body.region_id });
    if (!slugLoja) {
      await exigirQuemFacaCotacao(body.region_id, { service_type: 'transfer', service_id: rota?.id });
    }
    const pedido = slugLoja ? await reservarPedido('translado', slugLoja, supabase, undefined, body.service_date, body.region_id) : null;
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
    await guardarIndicacao('transfer_quotes', [data.id], indicadoPor, req.user.id);

    // Pedido da loja: só a agência dona é avisada, no app e no WhatsApp.
    if (pedido) {
      const quando = `${dayjs(body.service_date).format('DD/MM')} às ${body.service_time}`;
      const trecho = ocultarContatoTexto(`${body.origin_place_name} → ${body.destination_place_name}`);
      notifyUser({ userId: pedido.agencia.id, regiao: data.region_id, templateKey: 'new_transfer_quote', title: 'Pedido na sua loja',
        body: `Cliente solicitou um translado: ${trecho} em ${quando}. Abra para enviar o valor.` });
      notifyAgenciaPedidoLoja(supabase, pedido.agencia, { id: data.id, titulo: 'Translado', rota: trecho, quando, pessoas: body.people_count, regiao: data.region_id,
        veiculos: body.special_notes?.match(/^Veículos desejados: (.+)$/m)?.[1] })
        .catch((err) => console.error('[whatsapp] pedido da loja falhou:', err.message));
      notifyClientQuoteReceived(supabase, data.user_id);
      return res.status(201).json({ ...data, da_loja: true });
    }

    notifyClientQuoteReceived(supabase, data.user_id);

    // Rota que uma agência criou: o pedido é só dela.
    if (criou) {
      avisarCriadorDaRota(criou, req.user, { id: data.id, rota: rotuloDaRota(rota), quando: `${dayjs(body.service_date).format('DD/MM')} às ${body.service_time}`, pessoas: body.people_count, regiao: data.region_id });
      return res.status(201).json(data);
    }

    // Avisa operadores + admin sobre a nova solicitação de translado personalizado
    await notifyOperatorsAndAdmin({
      // Mesmo corte do WhatsApp logo abaixo: translado personalizado é de rua.
      fleetModalSlug: 'terrestre',
      servico:        { service_type: 'transfer', service_id: rota?.id, region_id: data.region_id, special_notes: body.special_notes },
      templateKey: 'new_transfer_quote',
      title:       'Nova cotação de translado',
      body:        `Cliente solicitou ${rota ? 'o translado da vitrine (sob cotação)' : 'um translado personalizado'}: ${ocultarContatoTexto(body.origin_place_name)} → ${ocultarContatoTexto(body.destination_place_name)} em ${dayjs(body.service_date).format('DD/MM')} às ${body.service_time}. Abra para cotar.`,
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
    res.json(await comGrupoDaCotacao(await comEtiquetaDaRota(await comSinalNasCotacoes('transfer', await soDaLoja('translado', data, req.query.loja)))));
  } catch (err) { next(err); }
});



// ── GET /api/transfers/quotes/pending — operador ────
router.get('/quotes/pending', authenticate, requireOperator, async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('v_quotes_dashboard')
      .select('*').not('id','in',filtroArquivoTeste(ARQUIVO_TESTE_TRANSLADOS))
      .order('is_urgent', { ascending: false })
      .order('service_date');

    if (error) throw error;
    res.json(await comPropostasEnviadas(supabase, 'translado', await protegerCotacoes(supabase, 'transfer_quotes', await comGrupoDaCotacao(await comEtiquetaDaRota(await cotacoesNaFila(req, 'translado', await cotacoesDoVendedor(req, 'translado', await pedidosVisiveis('translado', data, req.user))))), req.user), { admin: req.user.user_type === 'admin' }));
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

    const liberados = await contatosLiberados(supabase, 'transfer_quotes', quotes, req.user);
    const userIds = [...new Set((quotes || []).filter(q => liberados.has(q.id)).map((q) => q.user_id).filter(Boolean))];
    let byId = new Map();
    if (userIds.length > 0) {
      const { data: users, error: uErr } = await supabase
        .from('users')
        .select('id, full_name, phone, email')
        .in('id', userIds);
      if (uErr) throw uErr;
      byId = new Map((users || []).map((u) => [u.id, u]));
    }

    res.json(await comPropostasEnviadas(supabase, 'translado', (await comGrupoDaCotacao(quotes)).map(q => {
      const protegida = protegerContato(q, req.user, liberados);
      return { ...protegida, users: liberados.has(q.id) ? byId.get(q.user_id) || null : null };
    }), { admin: req.user.user_type === 'admin' }));
  } catch (err) { next(err); }
});

// A precificação de um grupo utiliza os IDs registrados pelo banco, nunca IDs
// recebidos do navegador. Ambos os trechos são gravados numa única transação.
router.patch('/quotes/group/:id/quote', authenticate, requireOperator, soNasCidades('idaEVolta'), naFila('idaEVolta'), async (req,res,next)=>{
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
      if(!dono && !podeVerCotacao(await criadorDaCotacao(id),req.user)) return res.status(403).json({error:DE_OUTRA_AGENCIA});
      if(!dono && await semCotacao(req.user)) return res.status(403).json({error:COTACAO_NO_COMPLETO});
      if(req.user.user_type==='operator' && !dono && (await cotacoesDesligadas('translado',[id],req.user.id)).size)
        return res.status(409).json({error:SERVICO_DESLIGADO});
    }
    const {data:linhas,error:el}=await supabase.from('transfer_quotes')
      .select('id,user_id,region_id,origin_place_name,destination_place_name,service_date,service_time,status,booking_id,people_count').in('id',ids);
    if(el) throw el;
    if(linhas?.length!==2 || linhas.some(q=>q.user_id!==refs[0].user_id || q.status!=='pending_quote' || q.booking_id))
      return res.status(409).json({error:'Um dos trechos já foi respondido. Atualize o painel.'});
    const semLoja = [];
    for (const q of linhas) if (!(await donoDoPedido('translado', q.id))) semLoja.push(q);
    if (semLoja.length && !(await cotacoesNaRegiao(supabase, req.user, semLoja))) return res.status(403).json({error:REGIAO_FORA});
    if (req.user.user_type !== 'admin' && temContatoNaProposta(input.notes)) return res.status(400).json({error:CONTATO_NA_PROPOSTA});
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
router.patch('/quotes/:id/quote', authenticate, requireOperator, soNasCidades('translado'), naFila('translado'), async (req, res, next) => {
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
      .select('id, status, region_id')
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

    if (!(await donoDoPedido('translado', existing.id)) && !(await cotacoesNaRegiao(supabase, req.user, [existing]))) return res.status(403).json({error:REGIAO_FORA});
    if (!podeVerCotacao(await donoDoPedido('translado', existing.id), req.user)) {
      return res.status(403).json({ error: 'Este pedido foi feito na loja de outra agência.' });
    }
    if (!(await donoDoPedido('translado', existing.id)) && !podeVerCotacao(await criadorDaCotacao(existing.id), req.user)) return res.status(403).json({ error: DE_OUTRA_AGENCIA });
    if (await semCotacao(req.user) && !(await donoDoPedido('translado', existing.id))) return res.status(403).json({ error: COTACAO_NO_COMPLETO });
    if (req.user.user_type === 'operator' && !(await donoDoPedido('translado', existing.id)) && (await cotacoesDesligadas('translado', [existing.id], req.user.id)).size) {
      return res.status(409).json({ error: SERVICO_DESLIGADO });
    }

    if (req.user.user_type !== 'admin' && await propostaWhatsappRegistrada(supabase, 'translado', existing.id)) {
      return res.status(409).json({ error: 'Esta cotação está em atendimento pelo WhatsApp da Turiva.' });
    }

    if (req.user.user_type !== 'admin' && temContatoNaProposta(quote_notes)) return res.status(400).json({ error: CONTATO_NA_PROPOSTA });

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
      operator_id:        await donoDoPedido('translado', quote.id) || await criadorDaCotacao(quote.id) || quote.quoted_by_user_id,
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
      ...await indicacaoDaCotacao(quote, req.body?.affiliate_code),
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


