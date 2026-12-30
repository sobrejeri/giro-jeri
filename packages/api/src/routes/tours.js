import { Router } from 'express';
import { supabase } from '../supabase.js';
import { authenticate, requireAdmin } from '../middleware/auth.js';
import {
  calculatePrivateTour,
  calculateSharedTour,
  suggestVehicles,
} from '../services/priceEngine.js';
import { filterByRadius } from '../services/geo.js';
import { agenciasParadas, filtroDoSite, filtrosDaTuriva, marcarAgencia } from '../services/catalogoAgencia.js';
import { FIXO_NA_LOJA, SO_NA_LOJA, agenciaDaLoja, foraDaLoja } from '../services/lojaPedidos.js';
import { cartoesDeVeiculo, fixadoPorEla, menorNaLoja, precosDaLoja } from '../services/precosAgencia.js';
import { MERCADO, mercadoDe } from '../services/precoDeMercado.js';
import { veiculosSobCotacao } from '../services/veiculosSobCotacao.js';
import { semModalOrfao } from '../services/modalidades.js';
import { semCotacaoOrfa } from '../services/cotacaoNaCidade.js';
import { menoresPrecos } from '../services/menorPreco.js';
import { semCotacao } from '../services/mensalidade.js';
import { COLUNAS_EMBARQUE, COLUNA_OUTROS } from '../lib/embarque.js';
import { regioesDaAgencia, podeAtenderRegiao, filtrarPasseiosDaRegiao, filtrarDonosVitrine, cidadeDoPedido } from '../services/regionScope.js';

const router = Router();
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// Na loja, o passeio da Turiva sai com o valor por pessoa da agência; sem nenhum
// veículo ligado por ela, só no compartilhado. O que a frota dela faz e não tem valor
// sai sob cotação. No que o catálogo deixa sob cotação é o contrário: com valor dela,
// sai com preço fixo; sem valor, segue como está. No site oficial (sem `fora`) é igual,
// com o menor valor entre as agências.
const naLojaDela = (t, item, fora) => {
  if (t.owner_operator_id || t.own || item?.propria) return t;
  if (item?.cotada) return fixadoPorEla(item, fora?.veiculos) ? { ...t, ...FIXO_NA_LOJA, is_private_enabled: menorNaLoja(item, fora?.veiculos) != null, is_shared_enabled: item.pessoa > 0, shared_price_per_person: item.pessoa } : t;
  if (fora?.soCotacao?.includes(t.id)) return { ...t, ...SO_NA_LOJA };
  if (!item) return t;
  const semPrivativo = t.is_private_enabled && t.is_shared_enabled && !fora?.comCotacao?.includes(t.id) && [...item.veiculos.values()].some((e) => !e.ativo) && menorNaLoja(item, fora?.veiculos) == null;
  return { ...t, ...(item.pessoa != null ? { shared_price_per_person: item.pessoa } : {}), ...(semPrivativo ? { is_private_enabled: false } : {}) };
};

// ── GET /api/tours ─────────────────────────────────────
/** O que a vitrine mostra. Usada pela tela e pelo assistente do cliente. */
export async function listarPasseios(query = {}) {
  const { region_id, category_id, mode, featured, search, lat, lon, radius, loja } = query;
  // Dentro da loja de uma agência entram os passeios que ela criou; no site
  // oficial, os de todas, no meio dos outros.
  const agencia = loja ? await agenciaDaLoja(loja) : null;
  // Agência no plano Essencial: a loja dela só tem passeio de valor fixo.
  const soFixos = !!agencia && await semCotacao(agencia.id);
  const { passeiosDaTuriva } = await filtrosDaTuriva();
  const { doSite, dono: colunaDono } = await filtroDoSite();
  const userLoja = agencia ? { id:agencia.id, user_type:'operator' } : null;
  const regioesLoja = userLoja ? await regioesDaAgencia(supabase,userLoja) : null;
  if (userLoja && region_id && !podeAtenderRegiao(regioesLoja,region_id)) return [];

  // A localização agora vive na CATEGORIA (migration 103): o passeio aparece
  // nos municípios das categorias em que está. Resolvemos aqui QUAIS categorias
  // atuam no município pedido e depois filtramos os passeios por elas. Sem a
  // migration aplicada (coluna region_ids ausente em categories), caímos no
  // filtro legado por tours.region_ids — o app não quebra na janela do deploy.
  let categoriaIds = null;   // null = usar filtro legado por tours.region_ids
  if (region_id) {
    const { data: cats, error: catErr } = await supabase
      .from('categories').select('id').contains('region_ids', [region_id]);
    if (catErr?.code === '42703') {
      console.warn('[tours] categories.region_ids ausente (migration 103); município no filtro legado tours.region_ids:', catErr.message);
    } else if (catErr) {
      throw catErr;
    } else {
      categoriaIds = (cats || []).map((c) => c.id);
    }
  }

  // Colunas de apresentação do cartão (duração/dificuldade/capacidade/selo).
  // Ficam separadas porque são OPCIONAIS: se alguma faltar no banco, a lista
  // inteira de passeios cairia — e esta é a consulta que sustenta a home e a
  // tela de Passeios. O front já trata a ausência de cada uma (some do
  // cartão), então vale mais devolver a lista sem elas do que devolver 500.
  // A janela de saída vai junto: sem ela o carrinho oferecia horário que o
  // servidor recusa no fim da compra.
  const COLUNAS_APRESENTACAO = 'difficulty_level, max_people, highlight_badge, service_window_start, service_window_end,';
  // `is_exclusive`/`sort_order` da CATEGORIA (migration 071) definem os
  // carrosséis por categoria no app. Entram no mesmo caminho tolerante: sem a
  // migration aplicada, a lista sai com a categoria básica em vez de 500.
  const COLUNAS_CATEGORIA = 'id, name, slug, is_exclusive, sort_order';

  const montar = (apresentacao, colunasCategoria, dona = null) => {
    let q = supabase
      .from('tours')
      .select(`
        id, name, slug, short_description, duration_hours, region_id, region_ids, category_id, category_ids, ${colunaDono}
        is_private_enabled, is_shared_enabled, shared_price_per_person,
        cover_image_url, tags, rating_average, rating_count,
        is_featured, display_order, booking_cutoff_time, min_advance_hours, is_exclusive,
        ${apresentacao}
        latitude, longitude, service_radius_km,
        regions ( id, name, center_latitude, center_longitude, service_radius_km ),
        categories ( ${colunasCategoria} )
      `)
      .eq('is_active', true)
      .order('display_order');

    // Serviços próprios seguem os municípios do serviço; oficiais, das categorias.
    if (dona) q = q.eq('owner_operator_id', dona).eq('approval_status', 'approved');
    else q = loja ? passeiosDaTuriva(q) : doSite(q);
    if (region_id && dona) {
      q = q.or(`region_ids.cs.{${region_id}},region_id.eq.${region_id}`);
    } else if (region_id) {
      if (categoriaIds === null) {
        // Legado (sem a migration 103): filtra pelos municípios do próprio passeio.
        q = q.or(`region_ids.cs.{${region_id}},region_id.eq.${region_id}`);
      } else {
        // Novo: passeio aparece se alguma categoria dele atua no município.
        // Inclui category_id escalar para passeios antigos sem category_ids.
        const lista = categoriaIds.length ? categoriaIds.join(',') : '00000000-0000-0000-0000-000000000000';
        // O que a agência criou vale no município dela, em qualquer categoria:
        // ela escolhe entre todas, e várias não têm município marcado.
        const daCategoria = `category_ids.ov.{${lista}},category_id.in.(${lista})`;
        const daAgencia = `and(owner_operator_id.not.is.null,or(region_ids.cs.{${region_id}},region_id.eq.${region_id}))`;
        q = colunaDono
          ? q.or(`and(owner_operator_id.is.null,or(${daCategoria})),${daAgencia}`)
          : q.or(daCategoria);
      }
    }
    if (category_id) q = q.eq('category_id', category_id);
    if (featured)    q = q.eq('is_featured', true);
    if (mode === 'private')  q = q.eq('is_private_enabled', true);
    if (mode === 'shared')   q = q.eq('is_shared_enabled', true);
    if (search) q = q.ilike('name', `%${search}%`);
    return q;
  };

  // Local de embarque do cadastro (124): sem ele na lista, o carrinho pedia ao
  // cliente um local de saída que o passeio já tem definido.
  const comEmbarque = `${COLUNAS_APRESENTACAO} ${COLUNAS_EMBARQUE}, meeting_instructions,`;
  const comVarios = `${comEmbarque} ${COLUNA_OUTROS},`;
  const tentativas = [[comVarios, COLUNAS_CATEGORIA], [comEmbarque, COLUNAS_CATEGORIA], [COLUNAS_APRESENTACAO, COLUNAS_CATEGORIA], [COLUNAS_APRESENTACAO, 'id, name, slug'], ['', 'id, name, slug']];
  let data, error, colunas;
  for (colunas of tentativas) {
    ({ data, error } = await montar(...colunas));
    if (error?.code !== '42703') break;   // só coluna inexistente tenta de novo
    console.warn('[tours] coluna opcional ausente; tentando sem ela:', error.message);
  }
  if (error) throw error;
  data = await filtrarDonosVitrine(supabase,data,region_id);
  if (!loja) data = await semModalOrfao('tour', data, region_id, agenciasParadas);
  if (agencia) {
    const proprios = await montar(...colunas, agencia.id);
    if (proprios.error && proprios.error.code !== '42703') throw proprios.error;
    const meus = await filtrarPasseiosDaRegiao(supabase,userLoja,proprios.data,regioesLoja);
    const ids = new Set(meus.map(t=>t.id));
    const oficiais = await filtrarPasseiosDaRegiao(supabase,userLoja,data.filter(t=>!t.owner_operator_id && !ids.has(t.id)),regioesLoja);
    data = [...meus.map(t=>({...t, own:true})), ...oficiais];
  }

  data = (data || []).map(marcarAgencia);
  let filtered = lat && lon ? filterByRadius(data, lat, lon, radius) : data;
  let semVeiculo = new Set();   // passeio de agência sem nenhum veículo no ar

  // Preço "a partir de" do PRIVATIVO: menor base_price entre as regras ativas
  // do passeio. A lista não trazia isso, então a home só conseguia mostrar
  // preço de passeio compartilhado — e preço é a principal dúvida antes do
  // clique. Best-effort: se falhar, a lista sai sem o campo.
  try {
    const ids = (filtered || []).map((t) => t.id).filter(Boolean);
    if (ids.length) {
      if (agencia) {
        const [tabela, fora] = await Promise.all([precosDaLoja('tour', ids, { agencia: agencia.id, regiao: region_id || null }), foraDaLoja(agencia.id)]);
        if (fora?.bloqueados.includes('tour')) return [];
        filtered = filtered.map((t) => ({ ...naLojaDela(t, tabela.get(t.id), fora), from_price: menorNaLoja(tabela.get(t.id), fora?.veiculos) }));
      } else {
        const [minimo, mercado] = await Promise.all([menoresPrecos('tour', ids), mercadoDe('tour', ids, { regiao: region_id })]);
        filtered = filtered.map((t) => (mercado.has(t.id) ? { ...naLojaDela(t, mercado.get(t.id)), from_price: menorNaLoja(mercado.get(t.id)) } : { ...t, from_price: minimo.get(t.id) ?? null }));
      }
      semVeiculo = new Set(filtered.filter((t) => (t.agencia || t.own) && !t.is_shared_enabled && t.from_price == null).map((t) => t.id));
    }
  } catch (e) {
    console.error('[tours] preço "a partir de" falhou:', e.message);
  }

  // Todas as categorias do passeio (migration 083). O join `categories` só
  // traz a principal (`category_id`); um passeio que é "Voos Panorâmicos" e
  // também "Compartilhado" precisa aparecer nas duas vitrines.
  // Best-effort e em duas consultas: sem a migration, `category_ids` não
  // existe e a lista sai como sempre, com uma categoria só.
  try {
    const ids = (filtered || []).map((t) => t.id).filter(Boolean);
    if (ids.length) {
      const { data: vinculos, error: eVinc } = await supabase
        .from('tours').select('id, category_ids').in('id', ids);
      if (eVinc?.code === '42703') throw new Error('category_ids ausente (083 pendente)');
      if (eVinc) throw eVinc;

      const todosIds = [...new Set((vinculos || []).flatMap((v) => v.category_ids || []))];
      const porId = new Map();
      if (todosIds.length) {
        const { data: cats } = await supabase
          .from('categories')
          .select('id, name, slug, sort_order, is_exclusive')
          .in('id', todosIds);
        for (const c of cats || []) porId.set(c.id, c);
      }
      const porPasseio = new Map((vinculos || []).map((v) => [v.id, v.category_ids || []]));
      filtered = filtered.map((t) => {
        const lista = (porPasseio.get(t.id) || []).map((cid) => porId.get(cid)).filter(Boolean);
        // Sem vínculo no array, a categoria única continua valendo.
        return { ...t, categorias: lista.length ? lista : (t.categories ? [t.categories] : []) };
      });
    }
  } catch (e) {
    console.warn('[tours] categorias múltiplas indisponíveis:', e.message);
    filtered = (filtered || []).map((t) => ({ ...t, categorias: t.categories ? [t.categories] : [] }));
  }

  // Passeio SOB COTAÇÃO (migration 128): o cartão mostra "Sob cotação" e
  // leva ao "Montar meu passeio" com as paradas do roteiro. Consulta à parte
  // e tolerante, como as categorias: sem a migration a lista sai como sempre.
  try {
    const ids = (filtered || []).map((t) => t.id).filter(Boolean);
    if (ids.length) {
      const { data: cot, error: eCot } = await supabase
        .from('tours').select('id, quote_only, quote_stops').in('id', ids);
      if (eCot) throw eCot;
      const porId = new Map((cot || []).map((c) => [c.id, c]));
      filtered = filtered.map((t) => {
        const c = porId.get(t.id);
        // O valor vai sempre: a loja trata como cotação o passeio próprio sem ele.
        if (t.fixo_na_loja) return { ...t, quote_stops: Array.isArray(c?.quote_stops) ? c.quote_stops : [] };
        if (!c?.quote_only && !t.so_na_loja) return { ...t, quote_only: c?.quote_only ?? null };
        return { ...t, quote_only: true, quote_stops: Array.isArray(c?.quote_stops) ? c.quote_stops : [] };
      });
    }
  } catch (e) {
    console.warn('[tours] sob cotação indisponível (128 pendente?):', e.message);
  }
  if (soFixos) filtered = (filtered || []).filter((t) => !t.quote_only);
  else if (!loja) filtered = await semCotacaoOrfa(filtered, region_id);
  // Sem veículo para escolher não há o que reservar: fica fora até ter um.
  if (semVeiculo.size) filtered = filtered.filter((t) => t.quote_only || !semVeiculo.has(t.id));

  return filtered;
}
router.get('/', async (req, res, next) => {
  try { res.json(await listarPasseios(req.query)); } catch (err) { next(err); }
});

// ── GET /api/tours/:id ─────────────────────────────────
router.get('/:id', async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('tours')
      .select(`
        *,
        regions ( id, name, slug ),
        categories ( id, name, slug ),
        tour_schedules ( id, schedule_name, departure_time, estimated_return_time, active_weekdays )
      `)
      .eq('id', req.params.id)
      .eq('is_active', true)
      .single();

    if (error || !data) return res.status(404).json({ error: 'Passeio não encontrado' });
    // Passeio criado por uma agência abre na loja dela e no site oficial; com
    // preço próprio, nunca na loja de outra.
    if (data.owner_operator_id) {
      const { loja } = req.query;
      const abre = loja ? data.quote_only || (await agenciaDaLoja(loja))?.id === data.owner_operator_id
        : data.approval_status === 'approved' && !(await agenciasParadas()).includes(data.owner_operator_id);
      if (!abre || (data.quote_only && await semCotacao(data.owner_operator_id))) return res.status(404).json({ error: 'Passeio não encontrado' });
    }
    const daLoja = req.query.loja ? await agenciaDaLoja(req.query.loja) : null;
    let t = data;
    if (daLoja && !data.owner_operator_id) {
      const [tabela, fora] = await Promise.all([precosDaLoja('tour', [data.id], { agencia: daLoja.id }), foraDaLoja(daLoja.id)]);
      t = naLojaDela(data, tabela.get(data.id), fora);
    } else if (!req.query.loja && !data.owner_operator_id) {
      const item = (await mercadoDe('tour', [data.id], { regiao: req.query.region_id })).get(data.id);
      if (item) t = naLojaDela(data, item);
    }
    // No plano Essencial a loja só abre o que tem valor fixo.
    if (t.quote_only && req.query.loja && await semCotacao(daLoja?.id)) return res.status(404).json({ error: 'Passeio não encontrado' });
    res.json(marcarAgencia(t));
  } catch (err) { next(err); }
});

// ── GET /api/tours/:id/vehicles — veículos disponíveis ─
router.get('/:id/vehicles', async (req, res, next) => {
  try {
    // Na loja de uma agência vale a tabela dela (o que ela não definiu, segue igual).
    const daLoja = req.query.loja ? await agenciaDaLoja(req.query.loja) : null;
    if (daLoja) {
      const item = (await precosDaLoja('tour', [req.params.id], { agencia: daLoja.id, regiao: req.query.region_id || null })).get(req.params.id);
      return res.json(item ? cartoesDeVeiculo(item) : []);
    }
    // Site oficial com mais de uma agência no mesmo passeio: o menor valor de cada veículo.
    const disputado = (await mercadoDe('tour', [req.params.id], { regiao: req.query.region_id })).get(req.params.id);
    if (disputado) return res.json(cartoesDeVeiculo(disputado));
    // Só os veículos ATIVOS para ESTE passeio (regra específica no Motor de
    // Preços, com o toggle ligado). Sem regras globais e sem fallback de
    // "todos os veículos" — assim o admin controla, por passeio, quais veículos
    // aparecem no app. O join !inner também exige o VEÍCULO ativo e permitido
    // para passeios — senão uma regra órfã de veículo desativado (que nem
    // aparece na matriz do admin) vazaria para o app.
    // REGIÃO: mesma visão da matriz — só regras da região do passeio (ou sem
    // região). Regra criada sob outra região não vaza para o app.
    // MODAL (migration 073): a categoria do passeio diz se ele é terrestre ou
    // aéreo, e só entra veículo do mesmo modal. Aqui NÃO existe recuo para "toda
    // a frota do modal" como nos translados: no passeio o preço vem da regra do
    // Motor de Preços, então um veículo sem regra só poderia ser oferecido por
    // R$ 0. Passeio sem matriz continua sem veículo — o admin controla, e nunca
    // inventamos preço.
    let { data: tourRow, error: eTour } = await supabase
      .from('tours')
      .select('*, categories ( modal )')
      .eq('id', req.params.id)
      .maybeSingle();
    if (eTour?.code === '42703') {   // 073 ainda não aplicada
      console.warn('[tours] categories.modal ausente (migration 073):', eTour.message);
      ({ data: tourRow } = await supabase
        .from('tours').select('region_id, region_ids').eq('id', req.params.id).maybeSingle());
    }
    const modalDoPasseio = tourRow?.categories?.modal || null;
    const mesmoModal = (v) => !modalDoPasseio || !v.modal || v.modal === modalDoPasseio;
    const userRegion = req.query.region_id || null;
    const tourRegions = [tourRow?.region_id, ...(Array.isArray(tourRow?.region_ids) ? tourRow.region_ids : [])]
      .filter(Boolean);

    // Todas as regras ATIVAS deste passeio (veículo ativo e permitido p/ passeios).
    const montarRegras = (colunas) => supabase
      .from('vehicle_pricing_rules')
      .select(`
        base_price, region_id,
        vehicles!inner ( ${colunas} )
      `)
      .eq('service_type', 'tour')
      .eq('service_id', req.params.id)
      .eq('is_active', true)
      .eq('vehicles.is_active', true)
      .eq('vehicles.is_tour_allowed', true);

    const COLS = `id, name, vehicle_type, seat_capacity, luggage_capacity,
                  image_url, description, display_order`;
    // Tenta com as duas colunas opcionais e vai soltando a que o banco ainda
    // não tem. is_transport (089) diz se o cadastro é transporte ou serviço
    // adicional; sem ela o app trata tudo como transporte, como fazia antes.
    let comServicos = true;
    let { data, error } = await montarRegras(`${COLS}, modal, is_transport`);
    if (error?.code === '42703') {
      console.warn('[tours] coluna opcional de vehicles ausente; tentando sem is_transport:', error.message);
      comServicos = false;
      ({ data, error } = await montarRegras(`${COLS}, modal`));
    }
    if (error?.code === '42703') {   // vehicles.modal ausente (073 pendente)
      console.warn('[tours] vehicles.modal ausente; seguindo sem o filtro de modal:', error.message);
      ({ data, error } = await montarRegras(COLS));
    }
    if (error) throw error;
    // `mesmoModal` recorta a matriz: regra cadastrada por engano (um buggy num
    // voo panorâmico) não vira oferta só por existir. Serviço adicional (o
    // guia) não tem meio de transporte — acompanha passeio de qualquer modal.
    const ehServico = (v) => v?.is_transport === false;
    const all = (data || []).filter((r) => r.vehicles && (ehServico(r.vehicles) || mesmoModal(r.vehicles)));

    // "Matriz = app 1:1" por região: usa só as regras da(s) região(ões) do
    // passeio (ou globais, sem região). Assim uma regra criada sob OUTRA região
    // (ex.: um veículo sem valor na região do passeio) não vaza. Fallback: se
    // NENHUMA regra casar com a(s) região(ões) do passeio (dados antigos com
    // região divergente), usa todas — para não esvaziar um passeio já precificado.
    const inTourRegion = (r) => r.region_id == null || tourRegions.includes(r.region_id);
    const scoped = tourRegions.length ? all.filter(inTourRegion) : all;
    const use = scoped.length ? scoped : all;

    // Deduplica por veículo, preferindo o preço da região do usuário > global.
    const rank = (r) => (userRegion && r.region_id === userRegion) ? 0 : (r.region_id == null) ? 1 : 2;
    const map = new Map();
    for (const r of use.slice().sort((a, b) => rank(a) - rank(b))) {
      if (!map.has(r.vehicles.id)) {
        map.set(r.vehicles.id, { ...r.vehicles, base_price: r.base_price });
      }
    }

    // Serviço adicional vale para QUALQUER passeio: além da regra do passeio,
    // entra pela regra GERAL (service_id nulo), o preço que o admin define no
    // cadastro do serviço. O motor de preço já lê essa regra
    // (calculatePrivateTour: específica antes da geral) — faltava a vitrine
    // oferecer. Veículo de transporte continua só pela matriz, sem exceção.
    if (comServicos && !tourRow?.owner_operator_id) {
      const { data: gerais, error: eGerais } = await supabase
        .from('vehicle_pricing_rules')
        .select(`base_price, region_id, vehicles!inner ( ${COLS}, is_transport )`)
        .eq('service_type', 'tour')
        .is('service_id', null)
        .eq('is_active', true)
        .eq('vehicles.is_active', true)
        .eq('vehicles.is_tour_allowed', true)
        .eq('vehicles.is_transport', false);
      if (eGerais) {
        console.warn('[tours] regra geral de serviço adicional indisponível:', eGerais.message);
      } else if (gerais?.length) {
        // Célula DESLIGADA na matriz deste passeio = "aqui não tem guia". Sem
        // isto a regra geral passaria por cima da escolha do admin.
        const { data: desligadas } = await supabase
          .from('vehicle_pricing_rules')
          .select('vehicle_id')
          .eq('service_type', 'tour')
          .eq('service_id', req.params.id)
          .eq('is_active', false);
        const bloqueados = new Set((desligadas || []).map((r) => r.vehicle_id));
        const daRegiao = (r) => r.region_id == null || !tourRegions.length || tourRegions.includes(r.region_id);
        for (const r of gerais.filter((x) => x.vehicles && daRegiao(x)).sort((a, b) => rank(a) - rank(b))) {
          if (bloqueados.has(r.vehicles.id)) continue;
          if (!map.has(r.vehicles.id)) map.set(r.vehicles.id, { ...r.vehicles, base_price: r.base_price });
        }
      }
    }

    res.json(
      Array.from(map.values()).sort((a, b) => a.display_order - b.display_order)
    );
  } catch (err) { next(err); }
});

// ── GET /api/tours/:id/vehicles/cotacao ────────────────
// Os que fazem o passeio e não têm valor: o cliente pede a cotação.
router.get('/:id/vehicles/cotacao', async (req, res, next) => {
  try { res.json(await veiculosSobCotacao('tour', req.params.id, req.query)); } catch (err) { next(err); }
});

// ── POST /api/tours/:id/suggest-vehicles ───────────────
router.post('/:id/suggest-vehicles', async (req, res, next) => {
  try {
    const { region_id, people_count } = req.body;

    if (!region_id || !people_count) {
      return res.status(400).json({ error: 'region_id e people_count são obrigatórios' });
    }

    const suggestions = await suggestVehicles({
      regionId:    region_id,
      tourId:      req.params.id,
      peopleCount: Number(people_count),
    });

    res.json(suggestions);
  } catch (err) { next(err); }
});

// ── POST /api/tours/:id/calculate ─────────────────────
// Calcula o preço antes de criar a reserva
router.post('/:id/calculate', async (req, res, next) => {
  try {
    const {
      region_id, mode, service_date, people_count,
      vehicles, coupon_code, loja, cidade_id,
    } = req.body;

    if (!region_id || !mode || !service_date) {
      return res.status(400).json({ error: 'region_id, mode e service_date são obrigatórios' });
    }

    const agencia = loja ? (await agenciaDaLoja(loja))?.id || null : MERCADO;
    const cidade = loja ? null : await cidadeDoPedido(supabase, { service_type: 'tour', service_id: req.params.id, region_id, cidade_id: UUID.test(cidade_id || '') ? cidade_id : null }, { paradas: agenciasParadas });
    let result;
    if (mode === 'private') {
      result = await calculatePrivateTour({
        regionId:    region_id,
        cidade,
        tourId:      req.params.id,
        serviceDate: service_date,
        vehicles:    vehicles || [],
        couponCode:  coupon_code,
        userId:      req.user?.id,
        agencia,
      });
    } else if (mode === 'shared') {
      result = await calculateSharedTour({
        regionId:    region_id,
        cidade,
        tourId:      req.params.id,
        serviceDate: service_date,
        peopleCount: Number(people_count),
        couponCode:  coupon_code,
        userId:      req.user?.id,
        agencia,
      });
    } else {
      return res.status(400).json({ error: 'mode deve ser private ou shared' });
    }

    res.json(result);
  } catch (err) { next(err); }
});

// ── POST /api/tours (admin) ────────────────────────────
router.post('/', authenticate, requireAdmin, async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('tours')
      .insert(req.body)
      .select()
      .single();
    if (error) throw error;
    res.status(201).json(data);
  } catch (err) { next(err); }
});

// ── PUT /api/tours/:id (admin) ─────────────────────────
router.put('/:id', authenticate, requireAdmin, async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('tours')
      .update(req.body)
      .eq('id', req.params.id)
      .select()
      .single();
    if (error || !data) return res.status(404).json({ error: 'Passeio não encontrado' });
    res.json(data);
  } catch (err) { next(err); }
});

export default router;

