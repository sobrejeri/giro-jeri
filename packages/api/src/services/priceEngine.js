import { supabase } from '../supabase.js';
import dayjs from 'dayjs';
import { calcularSubtotalVeiculosTransfer } from './transferRoutePricing.js';
import { PESSOA, precosProprios } from './precosAgencia.js';
import { acrescimoDaAgencia, cupomServe, donoDoServico, motivoDaRecusa } from './catalogoAgencia.js';

// =============================================================================
// MOTOR DE PREÇOS — Turiva
//
// Responsável por calcular o valor correto de qualquer reserva.
// O backend é a única fonte de verdade — o frontend só exibe o resultado.
// =============================================================================

// ── Busca configuração do sistema ─────────────────────
async function getSetting(key, defaultValue) {
  const { data } = await supabase
    .from('system_settings')
    .select('setting_value')
    .eq('setting_key', key)
    .single();
  return data ? data.setting_value : defaultValue;
}

// ── Verifica se a data está em alta temporada ─────────
// A temporada é RECORRENTE por mês/dia: "Julho a Janeiro" vale todo ano e VIRA
// o ano (jul→dez do ano X + jan do ano X+1). Por isso comparamos só mês/dia,
// tratando o wrap-around (quando o início é depois do fim no calendário). O ano
// gravado em start_date/end_date é ignorado — evita o bug em que o intervalo
// invertido (2026-07-01 → 2026-01-31) nunca casava e a sobretaxa não era cobrada.
export async function getSeasonAddition(regionId, serviceDate, subtotal) {
  let q = supabase
    .from('high_season_rules')
    .select('additional_type, additional_value, region_id, start_date, end_date, updated_at')
    .eq('is_active', true);
  // Regra da região específica + regra GLOBAL (region_id nulo → vale p/ todas
  // as regiões). Mesmo tratamento dos feriados nacionais.
  q = regionId ? q.or(`region_id.eq.${regionId},region_id.is.null`) : q.is('region_id', null);

  // Desempate entre regras que cobrem a MESMA data (decisão do dono): primeiro
  // a da região específica, depois a ATUALIZADA MAIS RECENTEMENTE. Sem isso, o
  // percentual aplicado dependia da ordem que o banco devolvia — se o admin
  // criasse "+25%" sem desativar a "+10%" antiga, o valor virava sorteio.
  const { data: rows } = await q
    .order('region_id',  { ascending: false, nullsFirst: false })
    .order('updated_at', { ascending: false, nullsFirst: false });

  if (!rows?.length) return 0;

  // Chave mês*100+dia (ex.: 15/07 → 715) — comparável ignorando o ano.
  const md = (d) => {
    const [, m, day] = String(d).slice(0, 10).split('-').map(Number);
    return m * 100 + day;
  };
  const target = md(serviceDate);
  const inRange = (r) => {
    const s = md(r.start_date), e = md(r.end_date);
    return s <= e ? (target >= s && target <= e)   // dentro do mesmo ano
                  : (target >= s || target <= e);  // wrap-around (vira o ano)
  };

  // rows já vem com a regra específica da região antes da global.
  const rule = rows.find(inRange);
  if (!rule) return 0;

  if (rule.additional_type === 'percentage') {
    return Math.round(subtotal * (Number(rule.additional_value) / 100) * 100) / 100;
  }
  return Number(rule.additional_value);
}

// ── Acréscimo de feriado / data comemorativa (data EXATA) ──
// Devolve NULL quando não existe regra para a data — diferente de 0, que é uma
// regra cadastrada com acréscimo zero. A distinção importa: feriado tem
// PRECEDÊNCIA sobre a alta temporada (ver getDateSurcharge), então "feriado com
// 0%" precisa poder zerar a sobretaxa da temporada.
export async function getHolidayAddition(regionId, serviceDate, subtotal) {
  let q = supabase
    .from('holidays')
    .select('additional_type, additional_value, region_id, updated_at')
    .eq('holiday_date', serviceDate)
    .eq('is_active', true)
    .eq('affects_pricing', true);
  // Região específica + feriados nacionais (region_id nulo)
  q = regionId ? q.or(`region_id.eq.${regionId},region_id.is.null`) : q.is('region_id', null);

  // Específico antes do nacional; entre iguais, o atualizado mais recentemente.
  const { data: rows } = await q
    .order('region_id',  { ascending: false, nullsFirst: false })
    .order('updated_at', { ascending: false, nullsFirst: false })
    .limit(1);

  const h = rows?.[0];
  if (!h) return null;                      // nenhuma data especial cadastrada
  if (h.additional_value == null) return 0; // cadastrada sem valor = sem acréscimo
  if (h.additional_type === 'fixed') return Number(h.additional_value);
  return Math.round(subtotal * (Number(h.additional_value) / 100) * 100) / 100;
}

// ── Acréscimo aplicável à data ──────────────────────────────────────────────
// FERIADO / DATA ESPECIAL TEM PRECEDÊNCIA (decisão do dono). Se existe regra
// para aquela data exata, é ela que vale — mesmo que o percentual seja MENOR
// que o da alta temporada. A razão: a data específica foi cadastrada de
// propósito para aquele dia; a temporada é a regra geral do período.
//
// Nunca soma os dois. Sem data especial cadastrada, vale a alta temporada.
//
// Serviço criado por uma agência (`dono`) segue só as temporadas dela.
export async function getDateSurcharge(regionId, serviceDate, subtotal, dono = null) {
  if (dono) return acrescimoDaAgencia(dono, serviceDate, subtotal);
  const [season, holiday] = await Promise.all([
    getSeasonAddition(regionId, serviceDate, subtotal),
    getHolidayAddition(regionId, serviceDate, subtotal),
  ]);
  return holiday === null ? (season || 0) : holiday;
}

// ── Valida e calcula desconto de cupom ─────────────────
// `cupom: true` = o cliente precisa ler o motivo (não é falha de preço).
const recusa = (message) => ({ status: 400, message, cupom: true });

/** Quanto o cupom tira de um valor: respeita o teto e nunca passa do valor. */
export function descontoDoCupom(coupon, valor) {
  let d = coupon.discount_type === 'percentage'
    ? Math.round(valor * (coupon.discount_value / 100) * 100) / 100
    : Number(coupon.discount_value);
  if (coupon.max_discount_amount) d = Math.min(d, Number(coupon.max_discount_amount));
  return Math.min(d, valor);
}

// `lojaId`: agência da loja em que a compra acontece. `minimoSobre`: no carrinho,
// a compra mínima olha a soma dos serviços, e não cada um.
export async function applyCoupon(code, userId, regionId, serviceType, subtotal, dono = null, { lojaId = null, minimoSobre = null } = {}) {
  if (!code) return { discount: 0, couponId: null };

  const { data: coupon, error } = await supabase
    .from('coupons')
    .select('*')
    .eq('code', code.toUpperCase())
    .eq('is_active', true)
    .single();

  if (error || !coupon) throw recusa('Cupom inválido ou não encontrado');
  if (!cupomServe(coupon, dono, lojaId)) throw recusa(motivoDaRecusa(coupon, lojaId));

  // Verifica vigência
  const now = dayjs();
  if (coupon.valid_from && dayjs(coupon.valid_from).isAfter(now)) throw recusa('Cupom ainda não está válido');
  if (coupon.valid_until && dayjs(coupon.valid_until).isBefore(now)) throw recusa('Cupom expirado');

  // Verifica tipo de serviço
  if (coupon.applicable_service_type && coupon.applicable_service_type !== serviceType) {
    throw recusa(`Cupom válido apenas para ${coupon.applicable_service_type === 'tour' ? 'passeios' : 'translados'}`);
  }

  // Verifica região
  if (coupon.applicable_region_id && coupon.applicable_region_id !== regionId) throw recusa('Cupom não válido para esta região');

  // Verifica valor mínimo
  if (coupon.min_order_amount && (minimoSobre ?? subtotal) < Number(coupon.min_order_amount)) {
    throw recusa(`Pedido mínimo de R$ ${Number(coupon.min_order_amount).toFixed(2).replace('.', ',')} para usar este cupom`);
  }

  // Verifica limite total de uso
  if (coupon.usage_limit_total) {
    const { count } = await supabase
      .from('coupon_redemptions')
      .select('*', { count: 'exact', head: true })
      .eq('coupon_id', coupon.id);

    if (count >= coupon.usage_limit_total) throw recusa('Cupom esgotado');
  }

  // Verifica limite por usuário
  if (coupon.usage_limit_per_user && userId) {
    const { count } = await supabase
      .from('coupon_redemptions')
      .select('*', { count: 'exact', head: true })
      .eq('coupon_id', coupon.id)
      .eq('user_id', userId);

    if (count >= coupon.usage_limit_per_user) throw recusa('Você já utilizou este cupom');
  }

  const discount = descontoDoCupom(coupon, subtotal);
  // Cupom de agência não zera a reserva: abaixo de R$ 1 não há Pix para confirmar.
  if (coupon.owner_operator_id && Math.round((subtotal - discount) * 100) < 100) throw recusa('Este cupom não pode ser usado em um serviço deste valor');

  return { discount, couponId: coupon.id };
}

async function sobCotacaoNoCadastro(id) {
  const { data } = await supabase.from('tours').select('quote_only').eq('id', id).maybeSingle();
  return data?.quote_only === true;
}

// O valor da agência no formato de uma regra. Desligado por ela, não há regra.
async function regraDaAgencia(vehicleId, { preco, ativo }) {
  if (!ativo) return null;
  const { data: v, error } = await supabase.from('vehicles').select('id, name, seat_capacity, image_url, is_active, is_tour_allowed').eq('id', vehicleId).maybeSingle();
  if (error) throw error;
  return v && v.is_tour_allowed !== false ? { base_price: preco, vehicles: v } : null;
}

// =============================================================================
// CÁLCULO DE PASSEIO PRIVATIVO
// Preço = soma dos veículos escolhidos + alta temporada - cupom
// `agencia`: a dona da loja em que a compra acontece. O valor que ela definiu para o
// veículo vale no lugar do preço da Turiva (services/precosAgencia.js).
// =============================================================================

export async function calculatePrivateTour({
  regionId,
  cidade = null, // a que vai atender: decide o menor valor entre as agências
  tourId,
  serviceDate,
  vehicles,   // [{ vehicleId, quantity }]
  couponCode,
  userId,
  cupom = {}, // { lojaId, minimoSobre }
  agencia = null,
}) {
  if (!vehicles || vehicles.length === 0) {
    throw { status: 400, message: 'Selecione pelo menos um veículo' };
  }

  const dono = await donoDoServico('tour', tourId);
  const meus = dono ? null : (await precosProprios(agencia, 'tour', [tourId], supabase, cidade || regionId)).get(tourId);
  // Passeio sob cotação com valor da agência: o preço antigo da Turiva não vale nele.
  const cotada = !dono && !!agencia && await sobCotacaoNoCadastro(tourId);

  // Busca regras de preço para cada veículo neste passeio
  let subtotal = 0;
  const vehicleDetails = [];

  for (const v of vehicles) {
    // Tenta regra específica para o passeio primeiro, depois regra geral
    let busca = supabase
      .from('vehicle_pricing_rules')
      .select(`
        base_price,
        vehicles ( id, name, seat_capacity, image_url, is_active, is_transport )
      `)
      .eq('vehicle_id', v.vehicleId)
      .eq('service_type', 'tour')
      .eq('is_active', true);
    // Passeio de agência: só os veículos que ela precificou nele.
    busca = dono ? busca.eq('service_id', tourId) : cotada ? busca.is('service_id', null) : busca.or(`service_id.eq.${tourId},service_id.is.null`);
    const meu = meus?.get(v.vehicleId);
    let { data: rule } = meu ? { data: await regraDaAgencia(v.vehicleId, meu) } : await busca
      .order('service_id', { ascending: false, nullsFirst: false }) // específico antes do genérico
      .limit(1)
      .single();
    if (cotada && !meu && rule?.vehicles?.is_transport !== false) rule = null; // sobra só o opcional

    // Desligado ou aguardando aprovação: o carrinho pode ter guardado de antes.
    if (!rule || rule.vehicles?.is_active === false) {
      throw {
        status: 400,
        message: `${rule ? `"${rule.vehicles.name}"` : 'Um dos veículos escolhidos'} não está mais disponível neste passeio. Escolha outro.`,
      };
    }

    const lineTotal = rule.base_price * v.quantity;
    subtotal += lineTotal;

    vehicleDetails.push({
      vehicleId:        v.vehicleId,
      vehicleName:      rule.vehicles.name,
      vehicleCapacity:  rule.vehicles.seat_capacity,
      quantity:         v.quantity,
      unitPrice:        rule.base_price,
      totalPrice:       lineTotal,
    });
  }

  subtotal = Math.round(subtotal * 100) / 100;

  // Alta temporada
  const seasonAddition = await getDateSurcharge(regionId, serviceDate, subtotal, dono);

  const subtotalWithSeason = subtotal + seasonAddition;

  // Cupom
  const { discount, couponId } = await applyCoupon(
    couponCode, userId, regionId, 'tour', subtotalWithSeason, dono, cupom
  );

  const total = Math.round((subtotalWithSeason - discount) * 100) / 100;

  return {
    mode:             'private',
    subtotalAmount:   subtotal,
    seasonAdditional: seasonAddition,
    discountAmount:   discount,
    totalAmount:      Math.max(0, total),
    couponId,
    vehicleDetails,
    breakdown: {
      vehicles:        `R$ ${subtotal.toFixed(2)}`,
      altaTemporada:   seasonAddition > 0 ? `+ R$ ${seasonAddition.toFixed(2)}` : null,
      desconto:        discount > 0 ? `- R$ ${discount.toFixed(2)}` : null,
      total:           `R$ ${Math.max(0, total).toFixed(2)}`,
    },
  };
}

// =============================================================================
// CÁLCULO DE PASSEIO COMPARTILHADO
// Preço = preço por pessoa × quantidade + alta temporada - cupom
// =============================================================================

export async function calculateSharedTour({
  regionId,
  cidade = null, // a que vai atender: decide o menor valor entre as agências
  tourId,
  serviceDate,
  peopleCount,
  couponCode,
  userId,
  cupom = {}, // { lojaId, minimoSobre }
  agencia = null,
}) {
  const dono = await donoDoServico('tour', tourId);
  const { data: tour } = await supabase
    .from('tours')
    .select('*')
    .eq('id', tourId)
    .single();

  if (!tour) throw { status: 404, message: 'Passeio não encontrado' };
  if (!tour.is_shared_enabled) {
    throw { status: 400, message: 'Este passeio não aceita modo compartilhado' };
  }
  // Na loja, o valor por pessoa que a agência definiu.
  const meu = dono ? null : (await precosProprios(agencia, 'tour', [tourId], supabase, cidade || regionId)).get(tourId)?.get(PESSOA)?.preco;
  if (agencia && !dono && tour.quote_only) tour.shared_price_per_person = null; // sob cotação: só vale o dela
  if (meu > 0) tour.shared_price_per_person = meu;
  if (!tour.shared_price_per_person) {
    throw { status: 400, message: 'Preço por pessoa não configurado para este passeio' };
  }

  // Keep the amount representable in PostgreSQL numeric(10,2) without using a passenger cap.
  const amountFitsBooking = (amount) => Number.isFinite(amount) && Math.abs(amount) <= 99_999_999.99;
  const invalidTotal = { status: 400, message: 'O valor calculado excede o intervalo aceito para uma reserva.' };
  const subtotal = Math.round(tour.shared_price_per_person * peopleCount * 100) / 100;
  if (!amountFitsBooking(subtotal)) throw invalidTotal;

  const seasonAddition = await getDateSurcharge(regionId, serviceDate, subtotal, dono);
  const subtotalWithSeason = subtotal + seasonAddition;
  if (!amountFitsBooking(subtotalWithSeason)) throw invalidTotal;

  const { discount, couponId } = await applyCoupon(
    couponCode, userId, regionId, 'tour', subtotalWithSeason, dono, cupom
  );

  const total = Math.round((subtotalWithSeason - discount) * 100) / 100;

  return {
    mode:             'shared',
    pricePerPerson:   tour.shared_price_per_person,
    peopleCount,
    subtotalAmount:   subtotal,
    seasonAdditional: seasonAddition,
    discountAmount:   discount,
    totalAmount:      Math.max(0, total),
    couponId,
    breakdown: {
      porPessoa:     `R$ ${tour.shared_price_per_person.toFixed(2)} × ${peopleCount} pessoas`,
      subtotal:      `R$ ${subtotal.toFixed(2)}`,
      altaTemporada: seasonAddition > 0 ? `+ R$ ${seasonAddition.toFixed(2)}` : null,
      desconto:      discount > 0 ? `- R$ ${discount.toFixed(2)}` : null,
      total:         `R$ ${Math.max(0, total).toFixed(2)}`,
    },
  };
}

// =============================================================================
// CÁLCULO DE TRANSFER COM ROTA TABELADA
// Preço = preço da rota + alta temporada - cupom
// =============================================================================

export async function calculateTabbedTransfer({
  regionId,
  routeId,
  serviceDate,
  serviceTime,
  vehicles,
  couponCode,
  userId,
  cupom = {}, // { lojaId, minimoSobre }
  agencia = null,
}) {
  // Valida antecedência mínima (por serviço, senão setting global)
  await validateTransferAdvance(serviceDate, serviceTime, { serviceId: routeId });

  const { subtotal, details } = await calcularSubtotalVeiculosTransfer(supabase, {
    routeId, regionId, vehicles, agencia,
  });
  const dono = await donoDoServico('transfer', routeId);
  const { data: route } = await supabase.from('transfer_routes')
    .select('origin_name, destination_name').eq('id', routeId).maybeSingle();
  if (!route) throw { status: 404, message: 'Rota não encontrada ou indisponível' };
  const seasonAddition = await getDateSurcharge(regionId, serviceDate, subtotal, dono);
  const subtotalWithSeason = subtotal + seasonAddition;

  const { discount, couponId } = await applyCoupon(
    couponCode, userId, regionId, 'transfer', subtotalWithSeason, dono, cupom
  );

  const total = Math.round((subtotalWithSeason - discount) * 100) / 100;

  return {
    type:             'tabbed_route',
    routeName:        `${route.origin_name} → ${route.destination_name}`,
    vehicles:         details,
    vehicleDetails:   details,
    subtotalAmount:   subtotal,
    seasonAdditional: seasonAddition,
    discountAmount:   discount,
    totalAmount:      Math.max(0, total),
    couponId,
    breakdown: {
      rota:          `R$ ${subtotal.toFixed(2)}`,
      altaTemporada: seasonAddition > 0 ? `+ R$ ${seasonAddition.toFixed(2)}` : null,
      desconto:      discount > 0 ? `- R$ ${discount.toFixed(2)}` : null,
      total:         `R$ ${Math.max(0, total).toFixed(2)}`,
    },
  };
}

// =============================================================================
// VALIDAÇÃO DE ANTECEDÊNCIA MÍNIMA PARA TRANSFER
// =============================================================================

export async function validateTransferAdvance(serviceDate, serviceTime, opts = {}) {
  return validateAdvance('transfer', serviceDate, serviceTime, opts);
}

/**
 * Antecedência mínima de PASSEIO e de TRANSLADO, num lugar só.
 *
 * Passeio nunca teve validação nenhuma aqui: `tours.min_advance_hours` existe
 * desde a migration 049 e não era lido em canto nenhum — o admin preenchia e
 * não acontecia nada. O único freio do passeio era o `booking_cutoff_time`, que
 * restringe a DATA e ignora o horário. Dava para pedir um passeio para hoje às
 * 21:30 faltando duas horas.
 *
 * A regra, decidida com o dono:
 *   • o serviço pode definir a sua (`min_advance_hours`, no catálogo);
 *   • sem isso, TRANSLADO usa o padrão global `transfer_min_advance_hours`, e
 *     PASSEIO não tem mínimo — nele o freio segue sendo o cutoff.
 *
 * Zero horas = sem exigência, e é uma escolha válida do admin. Por isso o teste
 * é `!= null` no valor cadastrado, não a verdade do número.
 *
 * @param {'tour'|'transfer'} tipo
 */
export async function validateAdvance(tipo, serviceDate, serviceTime, opts = {}) {
  let minHours = null;

  if (opts.serviceId) {
    if (tipo === 'transfer') {
      // service_id de translado é um transfer_route → a regra mora no pai.
      const { data } = await supabase
        .from('transfer_routes')
        .select('transfers ( min_advance_hours )')
        .eq('id', opts.serviceId)
        .maybeSingle();
      const perService = data?.transfers?.min_advance_hours;
      if (perService != null) minHours = Number(perService);
    } else {
      const { data, error } = await supabase
        .from('tours')
        .select('min_advance_hours')
        .eq('id', opts.serviceId)
        .maybeSingle();
      // 42703 = coluna ausente (049 pendente). Sem a coluna não há regra a
      // aplicar, e derrubar a reserva por isso seria pior que não validar.
      if (error?.code !== '42703' && data?.min_advance_hours != null) {
        minHours = Number(data.min_advance_hours);
      }
    }
  }

  if (minHours == null) {
    if (tipo !== 'transfer') return;   // passeio sem regra própria: nada a exigir
    minHours = parseInt(await getSetting('transfer_min_advance_hours', '3'));
  }
  if (!Number.isFinite(minHours) || minHours <= 0) return;

  // service_time é horário LOCAL de Jericoacoara/Fortaleza (UTC-3 o ano todo).
  // Ancorar o offset -03:00 evita interpretar como UTC (dava 3h de erro e
  // recusava agendamentos válidos). minAllowed = instante atual + minHours.
  const serviceDateTime = dayjs(`${serviceDate}T${String(serviceTime).slice(0, 5)}:00-03:00`);
  const minAllowed      = dayjs().add(minHours, 'hour');

  if (serviceDateTime.isBefore(minAllowed)) {
    const minLocal = new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Fortaleza', day: '2-digit', month: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false,
    }).format(minAllowed.toDate());
    const frase = tipo === 'transfer'
      ? `Transfers precisam ser agendados com pelo menos ${minHours} horas de antecedência.`
      : `Este passeio precisa ser agendado com pelo menos ${minHours} horas de antecedência.`;
    throw { status: 400, message: `${frase} Horário mínimo: ${minLocal}.` };
  }
}

// =============================================================================
// SUGESTÃO INTELIGENTE DE VEÍCULOS
// Para reservas privativas: sugere combinações que atendam X pessoas
// =============================================================================

export async function suggestVehicles({ regionId, tourId, peopleCount }) {
  // Só os veículos ATIVOS para ESTE passeio (regra específica ligada no Motor
  // de Preços) — mesma regra do catálogo, para a sugestão não propor veículo
  // que não aparece na lista.
  const { data: rules } = await supabase
    .from('vehicle_pricing_rules')
    .select(`
      base_price, region_id,
      vehicles!inner (
        id, name, seat_capacity, vehicle_type, image_url, display_order
      )
    `)
    .eq('service_type', 'tour')
    .eq('service_id', tourId)
    .eq('is_active', true)
    .eq('vehicles.is_active', true)
    .eq('vehicles.is_tour_allowed', true);

  const allRules = (rules || []).filter((r) => r.vehicles);
  if (allRules.length === 0) return [];

  // Mesma visão do catálogo: só regras da(s) região(ões) do passeio (ou globais);
  // fallback para todas se nada casar (dados antigos com região divergente).
  const { data: tourRow } = await supabase
    .from('tours').select('region_id, region_ids').eq('id', tourId).maybeSingle();
  const tourRegions = [tourRow?.region_id, ...(Array.isArray(tourRow?.region_ids) ? tourRow.region_ids : [])]
    .filter(Boolean);
  const inTourRegion = (r) => r.region_id == null || tourRegions.includes(r.region_id);
  const scoped = tourRegions.length ? allRules.filter(inTourRegion) : allRules;
  const useRules = scoped.length ? scoped : allRules;

  // Preferência de preço por região do usuário > global.
  const rank = (r) => (regionId && r.region_id === regionId) ? 0 : (r.region_id == null) ? 1 : 2;

  // Deduplica: para cada veículo, pega o preço da região preferida
  const vehicleMap = new Map();
  for (const r of useRules.slice().sort((a, b) => rank(a) - rank(b))) {
    if (!vehicleMap.has(r.vehicles.id)) {
      vehicleMap.set(r.vehicles.id, {
        id:        r.vehicles.id,
        name:      r.vehicles.name,
        capacity:  r.vehicles.seat_capacity,
        type:      r.vehicles.vehicle_type,
        imageUrl:  r.vehicles.image_url,
        price:     r.base_price,
        order:     r.vehicles.display_order,
      });
    }
  }

  const available = Array.from(vehicleMap.values())
    .sort((a, b) => a.order - b.order);

  const suggestions = [];

  // ── Estratégia 1: menor número de veículos ─────────
  // Busca o veículo com maior capacidade que atenda sozinho
  const singleVehicle = available
    .filter(v => v.capacity >= peopleCount)
    .sort((a, b) => a.price - b.price)[0]; // mais barato entre os que atendem

  if (singleVehicle) {
    suggestions.push({
      label:       'Menos veículos',
      description: 'Um único veículo para seu grupo',
      vehicles:    [{ ...singleVehicle, quantity: 1 }],
      totalPrice:  singleVehicle.price,
      totalCapacity: singleVehicle.capacity,
    });
  }

  // ── Estratégia 2: melhor custo-benefício ───────────
  // Minimiza o custo total usando combinações
  const cheapest = findCheapestCombination(available, peopleCount);
  if (cheapest && JSON.stringify(cheapest.vehicles) !== JSON.stringify(suggestions[0]?.vehicles)) {
    suggestions.push({
      label:       'Melhor custo',
      description: 'Combinação mais econômica',
      ...cheapest,
    });
  }

  // ── Estratégia 3: aventura (buggys/quadris) ────────
  const adventureVehicles = available.filter(v =>
    ['buggy', 'quadricycle', 'utv_2', 'utv_4'].includes(v.type)
  );
  const adventureCombination = findCheapestCombination(adventureVehicles, peopleCount);
  if (adventureCombination) {
    suggestions.push({
      label:       'Aventura',
      description: 'Buggys e UTVs para mais emoção',
      ...adventureCombination,
    });
  }

  // ── Estratégia 4: premium (Hilux) ──────────────────
  const premiumVehicles = available.filter(v =>
    ['hilux_4x4', 'hilux_sw4'].includes(v.type)
  );
  const premiumCombination = findCheapestCombination(
    [...premiumVehicles, ...available], peopleCount, premiumVehicles
  );
  if (premiumCombination && premiumCombination.vehicles.some(v =>
    ['hilux_4x4', 'hilux_sw4'].includes(v.type))
  ) {
    suggestions.push({
      label:       'Premium',
      description: 'Conforto com Hilux para seu grupo',
      ...premiumCombination,
    });
  }

  // Remove sugestões duplicadas
  const unique = [];
  const seen   = new Set();
  for (const s of suggestions) {
    const key = s.vehicles.map(v => `${v.id}:${v.quantity}`).sort().join(',');
    if (!seen.has(key)) { seen.add(key); unique.push(s); }
  }

  return unique.slice(0, 4); // máximo 4 sugestões
}

// ── Algoritmo guloso: encontra combinação mais barata ─
function findCheapestCombination(vehicles, peopleNeeded, preferredFirst = []) {
  if (!vehicles || vehicles.length === 0) return null;

  // Ordena por custo por assento (mais eficiente primeiro)
  const sorted = [...vehicles].sort((a, b) =>
    (a.price / a.capacity) - (b.price / b.capacity)
  );

  let remaining = peopleNeeded;
  const chosen  = new Map(); // vehicleId → quantity
  let totalPrice = 0;
  let totalCap   = 0;

  for (const v of sorted) {
    if (remaining <= 0) break;
    const qty = Math.ceil(remaining / v.capacity);
    chosen.set(v.id, { ...v, quantity: qty });
    remaining  -= v.capacity * qty;
    totalPrice += v.price * qty;
    totalCap   += v.capacity * qty;
  }

  if (remaining > 0) return null; // não conseguiu atender

  return {
    vehicles:      Array.from(chosen.values()),
    totalPrice:    Math.round(totalPrice * 100) / 100,
    totalCapacity: totalCap,
  };
}
