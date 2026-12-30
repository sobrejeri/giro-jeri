import { comCotacao, semBloqueadas } from './mensalidade.js';
import { scopedAgendaRows, getScopedAgendaOperator } from './sharedTourAgendaRouting.js';
import { modaisDasCotacoes, modaisDesligados } from './modalidades.js';
import { abertosDoPedido, quemDesligou, quemDesligouReserva } from './servicoDesligado.js';
import { semOsVeiculos } from './frotaDaCotacao.js';

// ── fleet.js ────────────────────────────────────────────
// Elegibilidade de operadores por FROTA.
//
// DOIS MODELOS, por veículo (coluna vehicles.requires_opt_in, migration 066):
//   • opt-out (padrão, requires_opt_in=false): a coop recebe a solicitação a
//     menos que tenha DESATIVADO o veículo (preferência is_active=false).
//     Serve para veículo comum — buggy, 4x4 — que quase todas operam.
//   • opt-in (requires_opt_in=true): a coop só recebe se tiver ATIVADO o
//     veículo explicitamente (is_active=true). Serve para veículo especial —
//     helicóptero — que quase nenhuma opera.
//
// Fail-open em erro/ausência de dados para o modelo opt-out (nunca deixa de
// notificar por engano). O opt-in NÃO é fail-open: sem opt-in explícito, não
// recebe — é justamente o ponto do recurso.

// ── Municípios de atuação do operador (migration 106) ────────────────────────
// Escala multi-estado: o operador só recebe solicitação cujo booking.region_id
// está entre os municípios que ele atende. OPT-IN ESTRITO: sem município
// marcado, não recebe nada.
//
// Tolerante à migração: enquanto a coluna users.region_ids não existir, devolve
// null — e o chamador NÃO filtra por município (fail-open só nesse intervalo).
// Retorna Map<operatorId, Set<regionId>> ou null (coluna ausente).
export async function operatorRegionSets(supabase, operatorIds) {
  const ids = [...new Set((operatorIds || []).filter(Boolean))];
  if (!ids.length) return new Map();
  const { data, error } = await supabase.from('users').select('id, region_ids').in('id', ids);
  if (error) {
    if (error.code === '42703' || /region_ids/.test(error.message || '')) return null;
    throw error;
  }
  return new Map((data || []).map((u) => [u.id, new Set(u.region_ids || [])]));
}

// O operador atende o município da reserva? Estrito: sem município (Set vazio ou
// ausente) → NÃO atende. `regionSet` vem de operatorRegionSets().get(opId).
export function operatorServesRegion(regionSet, bookingRegionId) {
  if (!regionSet || regionSet.size === 0) return false;
  return !!bookingRegionId && regionSet.has(bookingRegionId);
}

// Fallback de roteamento: municípios do SERVIÇO das reservas que estão SEM
// region_id próprio (legado/bug). Normalmente toda reserva tem region_id — este
// caminho só cobre a anomalia, para o pedido não sumir de vez. transfer →
// transfers.region_ids; tour → união das region_ids das categorias do passeio.
// Retorna Map<bookingId, Set<regionId>>. Tolerante: erro → Set vazio (estrito).
export async function serviceRegionIdsBatch(supabase, bookings) {
  const out = new Map();
  const list = (bookings || []).filter((b) => b?.id && b?.service_id);
  if (!list.length) return out;
  try {
    const transferBk = list.filter((b) => b.service_type === 'transfer');
    const tourBk     = list.filter((b) => b.service_type === 'tour');

    if (transferBk.length) {
      const ids = [...new Set(transferBk.map((b) => b.service_id))];
      const { data } = await supabase.from('transfers').select('id, region_id, region_ids').in('id', ids);
      const byService = new Map((data || []).map((t) => [t.id, new Set([t.region_id, ...(t.region_ids || [])].filter(Boolean))]));
      const restantes = ids.filter(id => !byService.has(id));
      if (restantes.length) {
        const { data: rotas } = await supabase.from('transfer_routes').select('id, transfer_id').in('id', restantes);
        const pais = [...new Set((rotas || []).map(r=>r.transfer_id).filter(Boolean))];
        if (pais.length) {
          const { data: transfers } = await supabase.from('transfers').select('id,region_id,region_ids').in('id', pais);
          const byParent = new Map((transfers || []).map(t=>[t.id,new Set([t.region_id,...(t.region_ids||[])].filter(Boolean))]));
          for (const r of rotas || []) byService.set(r.id, byParent.get(r.transfer_id) || new Set());
        }
      }
      for (const b of transferBk) out.set(b.id, byService.get(b.service_id) || new Set());
    }

    if (tourBk.length) {
      const ids = [...new Set(tourBk.map((b) => b.service_id))];
      const { data: tours } = await supabase.from('tours').select('id, category_id, category_ids, owner_operator_id, region_id, region_ids').in('id', ids);
      const tourCats = new Map();
      const regioesProprias = new Map();
      const catIds = new Set();
      for (const t of tours || []) {
        if (t.owner_operator_id) { regioesProprias.set(t.id,new Set([t.region_id,...(t.region_ids||[])].filter(Boolean))); continue; }
        const cs = [...new Set([t.category_id, ...(t.category_ids || [])].filter(Boolean))];
        tourCats.set(t.id, cs);
        cs.forEach((c) => catIds.add(c));
      }
      let catRegions = new Map();
      if (catIds.size) {
        const { data: cats } = await supabase.from('categories').select('id, region_ids').in('id', [...catIds]);
        catRegions = new Map((cats || []).map((c) => [c.id, c.region_ids || []]));
      }
      for (const b of tourBk) {
        if (regioesProprias.has(b.service_id)) { out.set(b.id, regioesProprias.get(b.service_id)); continue; }
        const s = new Set();
        for (const c of (tourCats.get(b.service_id) || [])) for (const r of (catRegions.get(c) || [])) s.add(r);
        out.set(b.id, s);
      }
    }
  } catch { /* erro → mantém o que deu; faltantes viram Set vazio (estrito) */ }
  return out;
}

// Guarda server-side para ACEITE: a lista ja filtra por municipios, mas um
// cliente poderia chamar POST /accept com um id que nunca viu na lista.
// Na ausencia de regiao configurada, da coluna da migration 106 ou do dado
// minimo da reserva, o aceite falha fechado (ao contrario do feed legado).
export async function operatorMayAcceptBookingsInRegions(supabase, operatorId, bookings) {
  if (!operatorId || !Array.isArray(bookings) || bookings.length === 0) return false;
  const mapa = await operatorRegionSets(supabase, [operatorId]);
  const meusMunicipios = mapa?.get(operatorId);
  if (!meusMunicipios?.size) return false;

  const semRegiao = bookings.filter((b) => !b?.region_id);
  const porServico = semRegiao.length
    ? await serviceRegionIdsBatch(supabase, semRegiao) : new Map();

  return bookings.every((b) => {
    if (!b?.id) return false;
    if (b.region_id) return meusMunicipios.has(b.region_id);
    const fallback = porServico.get(b.id);
    return !!fallback && [...fallback].some((r) => meusMunicipios.has(r));
  });
}

// Veículos EXIGIDOS por cada reserva.
// Ordem de resolução:
//   1. booking_vehicles (reserva privativa: o cliente escolheu os veículos);
//   2. se não houver nenhum — caso do COMPARTILHADO, que não gera
//      booking_vehicles —, cai nas regras de preço do serviço
//      (vehicle_pricing_rules), que é onde mora "quais veículos fazem este
//      passeio". Sem esse passo, um voo compartilhado ficava "sem veículo" e
//      escapava do filtro, indo para todas os operadores.
// Retorna Map<bookingId, string[] vehicleIds>. Em `.opcoes`, as reservas do caso
// 2: ali os veículos são os que PODEM fazer o passeio, e basta trabalhar com um.
export async function requiredVehiclesByBooking(supabase, bookings) {
  const result = new Map(), opcoes = new Set();
  const list = (bookings || []).filter((b) => b?.id);
  if (list.length === 0) return Object.assign(result, { opcoes });

  const ids = list.map((b) => b.id);
  const { data: bvs } = await supabase
    .from('booking_vehicles')
    .select('booking_id, vehicle_id')
    .in('booking_id', ids);

  for (const row of bvs || []) {
    if (!row.vehicle_id) continue;
    if (!result.has(row.booking_id)) result.set(row.booking_id, new Set());
    result.get(row.booking_id).add(row.vehicle_id);
  }

  // Reservas sem booking_vehicles → resolve pelos veículos que atendem o serviço.
  const semVeiculo = list.filter((b) => !result.has(b.id) && b.service_id);
  if (semVeiculo.length > 0) {
    const serviceIds = [...new Set(semVeiculo.map((b) => b.service_id))];
    const { data: regras } = await supabase
      .from('vehicle_pricing_rules')
      .select('service_id, vehicle_id')
      .eq('is_active', true)
      .in('service_id', serviceIds);
    const rules = [...(regras || []), ...await comPrecoDeAgencia(supabase, regras)];

    // Serviço adicional com preço no passeio (o guia) não é exigido de quem
    // atende: no compartilhado ninguém o escolheu, e o operador que desligou o
    // guia deixaria de receber um pedido que não pede guia. Veículo inativo ou
    // criado por uma agência também não é opção para as outras.
    const foraDasOpcoes = await naoSaoOpcao(supabase, (rules || []).map((r) => r.vehicle_id));
    const byService = new Map();
    for (const r of rules || []) {
      if (!r.vehicle_id || foraDasOpcoes.has(r.vehicle_id)) continue;
      if (!byService.has(r.service_id)) byService.set(r.service_id, new Set());
      byService.get(r.service_id).add(r.vehicle_id);
    }
    for (const b of semVeiculo) {
      const vs = byService.get(b.service_id);
      if (vs?.size) { result.set(b.id, vs); opcoes.add(b.id); }
    }
  }

  // Set → array
  return Object.assign(new Map([...result].map(([k, v]) => [k, [...v]])), { opcoes });
}

// O veículo em que uma agência pôs valor neste serviço também faz o serviço: sem isso,
// quem só tem quadriciclo não receberia o compartilhado de um passeio em que a Turiva não
// deu preço ao quadriciclo. Só onde a Turiva já diz quais são os veículos.
async function comPrecoDeAgencia(supabase, regras) {
  const ids = [...new Set((regras || []).map((r) => r.service_id))];
  if (!ids.length) return [];
  try {
    const { data, error } = await supabase.from('agencia_precos').select('service_id, vehicle_id, preco, ativo').in('service_id', ids);
    if (error) throw error;
    return (data || []).filter((l) => l.vehicle_id && l.ativo !== false && Number(l.preco) > 0);
  } catch { return []; } // sem a tabela, valem só os da Turiva
}

// Dos veículos com preço num passeio, os que não são opção de transporte para
// uma agência qualquer: serviço adicional (is_transport = false, migration 089),
// desativado no catálogo ou criado por uma agência. `*` tolera coluna ausente.
async function naoSaoOpcao(supabase, vehicleIds) {
  const ids = [...new Set((vehicleIds || []).filter(Boolean))];
  if (ids.length === 0) return new Set();
  const { data, error } = await supabase.from('vehicles').select('*').in('id', ids);
  if (error) {
    console.error('[fleet] leitura dos veículos do passeio falhou:', error.message);
    return new Set();
  }
  return new Set((data || []).filter((v) => v.is_transport === false || v.is_active === false || v.owner_operator_id).map((v) => v.id));
}

// Dos veículos informados, quais são RESTRITOS (opt-in). Tolera a coluna
// ausente (migration 066 pendente) devolvendo conjunto vazio — aí tudo volta a
// se comportar como o modelo opt-out de antes.
export async function optInVehicleIds(supabase, vehicleIds) {
  const ids = [...new Set((vehicleIds || []).filter(Boolean))];
  if (ids.length === 0) return new Set();
  const { data, error } = await supabase
    .from('vehicles')
    .select('id')
    .eq('requires_opt_in', true)
    .in('id', ids);
  if (error) {
    if (error.code !== '42703') {
      console.error('[fleet] leitura de requires_opt_in falhou:', error.message);
    }
    return new Set();
  }
  return new Set((data || []).map((v) => v.id));
}

// ── MODAL (migrations 075/076) ──────────────────────────
// Segundo eixo do roteamento, e o mais simples de operar: em vez de ligar
// veículo a veículo, o admin diz que o operador opera terrestre, aéreo,
// aquático… A solicitação só chega a quem opera o modal dela.
//
// Opt-out, igual ao de veículo: sem linha, o operador recebe. Assim ligar o
// recurso não cala ninguém — só quem for desmarcado deixa de receber.

// Modal de cada veículo, já no id de `service_modals` — que é o que a
// preferência guarda em `entity_id`. Map<vehicleId, modalId>.
//
// Vem do VEÍCULO (e não da categoria do serviço) de propósito: é o veículo que
// o operador opera, e ele já está resolvido aqui para o filtro antigo.
export async function modalIdByVehicle(supabase, vehicleIds) {
  const out = new Map();
  const ids = [...new Set((vehicleIds || []).filter(Boolean))];
  if (ids.length === 0) return out;
  try {
    let { data: veics, error } = await supabase
      .from('vehicles').select('id, modal, is_transport').in('id', ids);
    if (error?.code === '42703' && /is_transport/.test(error.message || '')) {   // 089 pendente
      ({ data: veics, error } = await supabase.from('vehicles').select('id, modal').in('id', ids));
    }
    if (error) throw error;
    // Serviço adicional (guia) não tem meio: acompanha passeio de qualquer
    // modal. Contar o modal dele faria "voo + guia" virar COMBO, e o pedido
    // iria para o operador universal em vez de quem voa.
    veics = (veics || []).filter((v) => v.is_transport !== false);
    const slugs = [...new Set(veics.map((v) => v.modal).filter(Boolean))];
    if (slugs.length === 0) return out;

    const { data: modais, error: e2 } = await supabase
      .from('service_modals').select('id, slug').in('slug', slugs);
    if (e2) throw e2;
    const idPorSlug = new Map((modais || []).map((m) => [m.slug, m.id]));
    for (const v of veics || []) {
      const mId = idPorSlug.get(v.modal);
      if (mId) out.set(v.id, mId);
    }
    return out;
  } catch (err) {
    // 073/075 pendentes, ou qualquer falha: sem modal, ninguém é filtrado por
    // ele. Fail-open — nunca deixar de notificar por causa deste filtro.
    if (err?.code !== '42703' && err?.code !== '42P01') {
      console.error('[fleet] leitura de modal falhou:', err?.message);
    }
    return new Map();
  }
}

// Modais exigidos por um conjunto de veículos. Set<modalId>.
export function modalIdsOf(vehicleIds, modalPorVeiculo) {
  const out = new Set();
  for (const vId of vehicleIds || []) {
    const mId = modalPorVeiculo.get(vId);
    if (mId) out.add(mId);
  }
  return out;
}

// Modais que cada operador DESATIVOU. Map<opId, Set<modalId>>.
export async function modalPrefs(supabase, modalIds, operatorIds) {
  const disabled = new Map();
  const ids = [...new Set((modalIds || []).filter(Boolean))];
  if (ids.length === 0) return disabled;

  let q = supabase
    .from('operator_service_preferences')
    .select('operator_id, entity_id, is_active')
    .eq('entity_type', 'modal')
    .in('entity_id', ids);
  if (operatorIds?.length) q = q.in('operator_id', operatorIds);

  const { data, error } = await q;
  if (error) {
    console.error('[fleet] leitura de preferências de modal falhou:', error.message);
    return disabled;   // fail-open
  }
  for (const p of data || []) {
    if (p.is_active !== false) continue;
    if (!disabled.has(p.operator_id)) disabled.set(p.operator_id, new Set());
    disabled.get(p.operator_id).add(p.entity_id);
  }
  return disabled;
}

// COMBO: reserva que exige veículos de modais DIFERENTES (buggy + barco).
//
// O combo vai INTEIRO para UM operador — a "universal", que opera os dois
// meios e aceita fechar o pedido combinado (migration 077). Um operador,
// um recebedor: o split de recebedor único já funciona, e não é preciso ligar o
// motor de pernas nem liberar o split entre 2+ operadores.
//
// Os dois perfis saem do que já está cadastrado:
//   • categoria única → opera um modal só; nunca casa com um combo, porque não
//     executaria a outra metade;
//   • universal → opera todos os modais do combo E tem accepts_combos.
export function ehCombo(modalIds) {
  return !!modalIds && modalIds.size > 1;
}

// O operador opera TODOS os modais que a reserva exige?
// `aceitaCombo` é consultado só quando a reserva É um combo — serviço de modal
// único chega normalmente a quem não aceita combo.
export function operatorServesModals(opId, modalIds, disabledByOp, aceitaCombo = null) {
  if (!modalIds || modalIds.size === 0) return true;   // sem modal → fail-open
  if (ehCombo(modalIds) && aceitaCombo && aceitaCombo.get(opId) === false) return false;
  const dis = disabledByOp.get(opId);
  if (!dis) return true;
  for (const mId of modalIds) if (dis.has(mId)) return false;
  return true;
}

// accepts_combos de cada operador. Map<opId, boolean>.
// Ausência da coluna (077 pendente) devolve mapa vazio → ninguém é barrado por
// ela, e o combo volta a depender só dos modais operados.
export async function comboPrefs(supabase, operatorIds) {
  const out = new Map();
  const ids = [...new Set((operatorIds || []).filter(Boolean))];
  if (ids.length === 0) return out;
  const { data, error } = await supabase
    .from('users').select('id, accepts_combos').in('id', ids);
  if (error) {
    if (error.code !== '42703') {
      console.error('[fleet] leitura de accepts_combos falhou:', error.message);
    }
    return out;
  }
  for (const u of data || []) out.set(u.id, u.accepts_combos !== false);
  return out;
}

// Preferências de veículo de um conjunto de operadores.
// Retorna { disabled: Map<opId, Set<vehicleId>>, enabled: Map<opId, Set<vehicleId>> }.
export async function vehiclePrefs(supabase, vehicleIds, operatorIds) {
  const disabled = new Map();
  const enabled  = new Map();
  const ids = [...new Set((vehicleIds || []).filter(Boolean))];
  if (ids.length === 0) return { disabled, enabled };

  let q = supabase
    .from('operator_service_preferences')
    .select('operator_id, entity_id, is_active')
    .eq('entity_type', 'vehicle')
    .in('entity_id', ids);
  if (operatorIds?.length) q = q.in('operator_id', operatorIds);

  const { data, error } = await q;
  if (error) {
    console.error('[fleet] leitura de preferências falhou:', error.message);
    return { disabled, enabled };
  }
  for (const p of data || []) {
    const target = p.is_active ? enabled : disabled;
    if (!target.has(p.operator_id)) target.set(p.operator_id, new Set());
    target.get(p.operator_id).add(p.entity_id);
  }
  return { disabled, enabled };
}

// O operador `opId` atende uma reserva que exige `vehicleIds`?
// Regra por veículo: restrito → precisa de opt-in explícito; comum → basta não
// ter desativado. Precisa valer para TODOS os veículos da reserva.
//
// `combo` afrouxa o OPT-IN, e só ele. Decisão do dono: serviço aéreo avulso vai
// para o operador que voa (Frisonfly); combo que INCLUI aéreo vai para o
// operador universal, que fecha o pedido inteiro e subcontrata o trecho.
//
// Sem essa distinção a regra do dono era inexprimível: o opt-in do helicóptero
// bloquearia o universal no combo, a lista sairia vazia e o pedido cairia na
// rede de segurança — indo para TODAS os operadores, o contrário do que se
// queria. Dar opt-in ao universal também não serve: ele passaria a receber os
// voos avulsos.
//
// Não é um buraco: no combo quem faz o corte é o MODAL. Só chega ali quem o
// admin marcou como operando TODOS os meios do pedido e como aceitando combo
// (`operatorServesModals`). Um operador só de buggy não opera aéreo e
// continua fora. O que se dispensa é o opt-in POR VEÍCULO, que existe para o
// avulso e continua valendo lá.
export function operatorServesVehicles(opId, vehicleIds, optIn, prefs, combo = false) {
  if (!vehicleIds || vehicleIds.length === 0) return true; // sem veículo → fail-open
  const dis = prefs.disabled.get(opId);
  const ena = prefs.enabled.get(opId);
  return vehicleIds.every((vId) =>
    (optIn.has(vId) && !combo) ? !!ena?.has(vId) : !dis?.has(vId));
}

// Tudo o que decide se estas agências atendem estas reservas pelo veículo. A
// lista do painel, os avisos, o aceite e a explicação do admin usam a MESMA
// conta (`recusaPeloVeiculo`): divergir faria a agência ser avisada de um pedido
// que não aparece para ela, ou aceitar o que não faz.
async function contextoDosVeiculos(supabase, reservas, operatorIds, veiculos = null) {
  const exigidos = veiculos || await requiredVehiclesByBooking(supabase, reservas);
  const ids = [...new Set([...exigidos.values()].flat())];
  if (!ids.length) return { exigidos };
  const [optIn, prefs, modalPorVeiculo] = await Promise.all([
    optInVehicleIds(supabase, ids), vehiclePrefs(supabase, ids, operatorIds), modalIdByVehicle(supabase, ids),
  ]);
  const temCombo = [...exigidos.values()].some((v) => ehCombo(modalIdsOf(v, modalPorVeiculo)));
  const [modaisDesativados, aceitaCombo] = await Promise.all([
    modalPrefs(supabase, [...modalIdsOf(ids, modalPorVeiculo)], operatorIds),
    temCombo ? comboPrefs(supabase, operatorIds) : new Map(),
  ]);
  return { exigidos, optIn, prefs, modalPorVeiculo, modaisDesativados, aceitaCombo };
}

// Por que esta agência não atende esta reserva? null = atende. O modal é o corte
// grosso (aéreo x terrestre) e o veículo, o ajuste fino; valem os dois.
//   veículo escolhido pelo cliente: precisa trabalhar com TODOS
//   sem escolha (compartilhado):    com pelo menos UM dos que fazem o passeio, em
//                                   cada meio que ele usa
export function recusaPeloVeiculo(ctx, opId, bookingId) {
  const ids = ctx.exigidos.get(bookingId) || [];
  if (!ids.length) return null; // sem veículo → fail-open
  const modais = modalIdsOf(ids, ctx.modalPorVeiculo), combo = ehCombo(modais);
  if (!operatorServesModals(opId, modais, ctx.modaisDesativados, ctx.aceitaCombo)) {
    return combo && ctx.aceitaCombo.get(opId) === false ? 'não aceita pedidos combinados' : 'não opera este meio';
  }
  // `combo` dispensa o opt-in por veículo: ver operatorServesVehicles.
  const trabalha = (lista) => operatorServesVehicles(opId, lista, ctx.optIn, ctx.prefs, combo);
  if (!ctx.exigidos.opcoes?.has(bookingId)) return trabalha(ids) ? null : 'veículo desativado para este operador';
  const meios = modais.size ? [...modais] : [undefined];
  const temUm = meios.every((m) => ids.some((v) => (ctx.modalPorVeiculo.get(v) ?? m) === m && trabalha([v])));
  return temUm ? null : 'não trabalha com nenhum dos veículos deste serviço';
}

// Antes de a reserva existir: (agência, [veículo]) → ela atenderia um pedido com todos?
export async function leitorDeAtendimento(supabase, vehicleIds, operatorIds) {
  const ctx = await contextoDosVeiculos(supabase, [], operatorIds, new Map([['pedido', vehicleIds]]));
  return (opId, ids) => !recusaPeloVeiculo({ ...ctx, exigidos: new Map([['pedido', ids]]) }, opId, 'pedido');
}

// Destas reservas, as que não são para esta agência por causa do veículo.
// Set(booking.id). O carrinho é aceito inteiro ou nada: um item que ela não faz
// tira o pedido todo. `minhas`: serviços que ela criou, que sempre são dela.
export async function reservasSemVeiculo(supabase, reservas, operatorId, minhas = new Set()) {
  const fora = new Set();
  if (!reservas?.length) return fora;
  try {
    const todas = [...new Map([...await abertosDoPedido(reservas, supabase), ...reservas].map((b) => [b.id, b])).values()];
    const ctx = await contextoDosVeiculos(supabase, todas, [operatorId]);
    const recusadas = todas.filter((b) => !minhas.has(b.service_id) && recusaPeloVeiculo(ctx, operatorId, b.id));
    const ids = new Set(recusadas.map((b) => b.id)), pedidos = new Set(recusadas.map((b) => b.order_group_id).filter(Boolean));
    for (const b of reservas) if (ids.has(b.id) || pedidos.has(b.order_group_id)) fora.add(b.id);
    return fora;
  } catch (err) {
    console.error('[fleet] filtro por veículo falhou op=%s err=%s — sem filtrar', operatorId, err?.message);
    return new Set(); // fail-open: nunca esconde pedido por engano
  }
}
export const VEICULO_DESLIGADO = 'Este pedido usa um veículo com que você não trabalha. Confira em Serviços, na aba Veículos.';

// Operadores que atendem um MODAL, sem passar por reserva nenhuma.
//
// Serve para a COTAÇÃO de translado personalizado: ela nasce sem veículo — o
// cliente só diz de onde, para onde e quando —, então não há o que filtrar por
// veículo. Sem isso a cotação era disparada para TODAS os operadores ativos,
// e a que só opera helicóptero recebia pedido de translado de rua.
//
// Fail-open em qualquer erro: notificar demais é melhor do que a cotação não
// chegar a ninguém e o cliente ficar sem resposta.

// Operadores ATIVOS que atendem passeio/translado (frota). Exclui o segmento de
// estacionamento (migração 114): quem só cuida de vaga não deve receber pedido
// de passeio/translado. Tolerante: sem a coluna operator_segment, cai para
// todos os operadores (fail-open, como era antes).
async function activeFleetOperators(supabase) {
  const { data, error } = await supabase
    .from('users')
    .select('id, phone, operator_segment')
    .eq('user_type', 'operator')
    .eq('is_active', true);
  if (error) {
    const { data: d2 } = await supabase
      .from('users').select('id, phone').eq('user_type', 'operator').eq('is_active', true);
    return semBloqueadas(d2 || [], supabase);
  }
  // Mensalidade vencida não pega serviço novo: não é avisada (app nem WhatsApp).
  return semBloqueadas((data || []).filter((o) => o.operator_segment !== 'parking'), supabase);
}

// Agências que fazem TODOS estes meios. Quem desligou a modalidade não é avisado
// nem quando ninguém mais a faz: o pedido também não aparece para ela no painel, e
// o admin fica sabendo (notifyOperatorsAndAdmin).
async function agenciasDosModais(supabase, meios) {
  const operators = await activeFleetOperators(supabase);
  if (!meios.length || !operators.length) return operators;
  try {
    const fora = await modaisDesligados(operators.map((o) => o.id), supabase, { exclusivos: meios.length < 2 });
    return operators.filter((o) => !meios.some((m) => fora.get(o.id)?.has(m)));
  } catch (err) {
    console.error('[fleet] elegibilidade por modal falhou, notificando todas:', err?.message);
    return operators;
  }
}

// Quem recebe pedido de cotação do site oficial: os do modal, menos quem está no
// plano Essencial (trabalha só com valores fixos) e quem desligou o passeio ou a
// rota em Serviços. `servico`: { service_type, service_id, vehicle_type, special_notes }; sob medida
// não tem service_id. O meio é o do serviço (ou dos veículos pedidos); sem nenhum
// dos dois, vale `modalSlug`.
export async function operadoresDaCotacao(supabase, modalSlug, servico = null) {
  // Cotações não têm booking ainda: region_id vem do registro já persistido.
  // Se não há região, não disparar os dados para uma agência arbitrária; o
  // Admin continua recebendo o alerta pelo notifyOperatorsAndAdmin.
  if (!servico?.region_id) return [];
  const meios = servico.service_id || servico.vehicle_type
    ? await modaisDasCotacoes([{ ...servico, id: 'pedido' }], supabase).then((m) => [...m.get('pedido')], () => [modalSlug]) : [modalSlug];
  const doMeio = menos(await comCotacao(await agenciasDosModais(supabase, meios.filter(Boolean)), supabase), await quemDesligou([servico], supabase));
  // Só quem trabalha com os veículos e os opcionais pedidos.
  const ops = menos(doMeio, (await semOsVeiculos([{ ...servico, id: 'pedido' }], doMeio.map((o) => o.id), supabase)).get('pedido') || new Set());
  try {
    const mapa = await operatorRegionSets(supabase, ops.map(o => o.id));
    return ops.filter(o => operatorServesRegion(mapa?.get(o.id), servico.region_id));
  } catch { return []; }
}
const menos = (operadores, fora) => (fora.size ? operadores.filter((o) => !fora.has(o.id)) : operadores);

// Operadores ativos ELEGÍVEIS para uma reserva. Retorna [{ id, phone }].
export async function eligibleOperatorsForBooking(supabase, bookingId) {
  if (bookingId) {
    try {
      const agenda = (await scopedAgendaRows(supabase,[bookingId])).get(bookingId);
      if (agenda) {
        const chosen = await getScopedAgendaOperator(supabase,agenda,agenda.shared_tour_agenda_operator_id,{includePhone:true});
        return chosen ? [chosen] : [];
      }
    } catch { return []; }
  }
  const operators = await activeFleetOperators(supabase);
  if (!bookingId || operators.length === 0) return operators;
  // Depois da rede de segurança, de propósito: quem desligou o serviço não é
  // avisado nem quando ninguém mais atende. Nesse caso o admin fica sabendo
  // (notifyOperatorsAndAdmin).
  return menos(await operadoresPeloVeiculo(supabase, operators, bookingId), await quemDesligouReserva(bookingId, supabase));
}

// Quem recebe o WhatsApp de uma reserva nova: as elegíveis que atendem a CIDADE dela.
// É o mesmo corte da fila do painel; sem ele a agência recebia no WhatsApp um pedido
// que não aparecia na tela dela.
export async function agenciasDaReserva(supabase, bookingId) {
  const ops = await eligibleOperatorsForBooking(supabase, bookingId) || [];
  if (!ops.length) return ops;
  try {
    const { data: b } = await supabase.from('bookings').select('id, region_id, service_type, service_id').eq('id', bookingId).maybeSingle();
    if (!b) return ops;
    const cidades = b.region_id ? new Set([b.region_id]) : (await serviceRegionIdsBatch(supabase, [b])).get(b.id) || new Set();
    const mapa = await operatorRegionSets(supabase, ops.map((o) => o.id));
    return mapa ? ops.filter((o) => [...cidades].some((c) => operatorServesRegion(mapa.get(o.id), c))) : ops;
  } catch (err) {
    console.error('[fleet] corte por município do aviso falhou:', err?.message);
    return ops; // avisar demais é melhor que o pedido não chegar a ninguém
  }
}

async function operadoresPeloVeiculo(supabase, operators, bookingId) {
  try {
    const { data: bk } = await supabase
      .from('bookings').select('*').eq('id', bookingId).maybeSingle();
    if (!bk) return operators;

    const doPedido = [bk, ...(await abertosDoPedido([bk], supabase)).filter((b) => b.id !== bk.id)];
    const ctx = await contextoDosVeiculos(supabase, doPedido, operators.map((o) => o.id));
    const atende = (op, b) => !recusaPeloVeiculo(ctx, op.id, b.id);

    // Carrinho: só quem faz tudo, porque o aceite leva o pedido inteiro. Não
    // sobrou ninguém? O admin é avisado (notifyOperatorsAndAdmin).
    if (doPedido.length > 1) return operators.filter((op) => doPedido.every((b) => atende(op, b)));

    // REDE DE SEGURANÇA. Lista vazia = ninguém recebe WhatsApp
    // (`notifyOperatorsNewBooking` faz skipped), e o pedido fica parado em
    // silêncio até alguém reparar. Isso é pior do que avisar demais.
    // Acontece de verdade num combo sem operador universal que cubra
    // aqueles meios — cadastro incompleto, não regra de negócio.
    const elegiveis = operators.filter((op) => atende(op, bk));
    if (elegiveis.length === 0) {
      console.warn('[fleet] reserva %s sem NENHUM operador elegível — notificando todas. '
        + 'Confira os meios operados e quem aceita combo no admin.', bookingId);
      return operators;
    }
    return elegiveis;
  } catch (err) {
    console.error('[fleet] elegibilidade falhou, notificando todos:', err?.message);
    return operators; // fail-open
  }
}

// ── Por que esta solicitação foi para estes operadores? ──────────────────────
// Devolve a MESMA decisão de `eligibleOperatorsForBooking`, mas explicada:
// quais veículos o serviço exige, em que meios eles caem, e para cada operador
// se recebeu ou não — com o motivo.
//
// Existe porque "a notificação está indo para todo mundo" é impossível de
// confirmar ou desmentir olhando a tela: o filtro roda no servidor e não deixa
// rastro. Sem isto, a discussão vira palpite dos dois lados.
//
// Usa as mesmas funções do caminho real. Se um dia divergirem, esta tela mente
// — por isso ela chama as funções, em vez de reimplementar a regra.
export async function explicarRoteamento(supabase, bookingId) {
  const { data: ops } = await supabase
    .from('users').select('id, full_name')
    .eq('user_type', 'operator').eq('is_active', true);
  const operators = ops || [];

  const { data: bk } = await supabase
    .from('bookings').select('id, service_id, service_type, order_group_id').eq('id', bookingId).maybeSingle();
  if (!bk) return { erro: 'Reserva não encontrada' };

  const agenda = (await scopedAgendaRows(supabase,[bookingId])).get(bookingId);
  if (agenda) {
    const selected = await getScopedAgendaOperator(supabase,agenda,agenda.shared_tour_agenda_operator_id);
    return {
      motivo_geral:'agenda_compartilhada',
      explicacao:'A saída é encaminhada ao operador autorizado da região, sem reservar veículo pelo Turiva.',
      veiculos:[], modais:[], combo:false,
      operadores:operators.map(o=>({
        id:o.id,nome:o.full_name,recebeu:o.id===selected?.id,
        motivo:o.id===selected?.id?'operador autorizado':'fora do recorte ou não elegível',
      })),
    };
  }

  const desligou = await quemDesligouReserva(bookingId, supabase);
  const semOsDesligados = (lista) => lista.map((o) => (desligou.has(o.id) ? { ...o, recebeu: false, motivo: 'desligou este serviço na tela Serviços' } : o));
  const doPedido = [bk, ...(await abertosDoPedido([bk], supabase)).filter((b) => b.id !== bk.id)];
  const ctx = await contextoDosVeiculos(supabase, doPedido, operators.map((o) => o.id));
  const vehicleIds = ctx.exigidos.get(bookingId) || [];

  // Sem veículo identificado o filtro abre para todos, de propósito: é melhor
  // avisar demais que deixar o pedido parado. Precisa aparecer na tela.
  if (!doPedido.some((b) => ctx.exigidos.get(b.id)?.length)) {
    return {
      motivo_geral: 'sem_veiculo',
      explicacao: 'Não foi possível identificar o veículo deste serviço, então a '
                + 'solicitação foi para TODOS os operadores. Costuma ser preço de '
                + 'veículo não cadastrado para este passeio no Motor de Preços.',
      veiculos: [], modais: [], combo: false,
      operadores: semOsDesligados(operators.map((o) => ({ id: o.id, nome: o.full_name, recebeu: true, motivo: 'filtro não pôde ser aplicado' }))),
    };
  }

  const nomesVeic = await supabase.from('vehicles').select('id, name, modal').in('id', vehicleIds);
  const modalIds = modalIdsOf(vehicleIds, ctx.modalPorVeiculo);
  const combo    = ehCombo(modalIds);

  const operadores = operators.map((o) => {
    const recusa = recusaPeloVeiculo(ctx, o.id, bookingId)
      || (doPedido.some((b) => recusaPeloVeiculo(ctx, o.id, b.id)) ? 'não atende outro serviço do mesmo carrinho' : null);
    return { id: o.id, nome: o.full_name, recebeu: !recusa, motivo: recusa || 'opera o meio e o veículo' };
  });

  // A rede de segurança da rota real: ninguém elegível = todos recebem. Não vale
  // para o carrinho, que só vai para quem faz tudo (ou para o admin).
  const nenhum = doPedido.length === 1 && operadores.every((o) => !o.recebeu);
  return {
    motivo_geral: nenhum ? 'rede_de_seguranca' : 'filtrado',
    explicacao: nenhum
      ? 'Nenhum operador passou no filtro, então a solicitação foi para TODOS — '
      + 'pedido parado em silêncio é pior que aviso a mais. Confira os meios '
      + 'operados no cadastro de cada operador.'
      : null,
    veiculos: (nomesVeic.data || []).map((v) => ({ nome: v.name, modal: v.modal })),
    modais: [...modalIds],
    combo,
    operadores: semOsDesligados(nenhum
      ? operadores.map((o) => ({ ...o, recebeu: true, motivo: `${o.motivo} — mas recebeu pela rede de segurança` }))
      : operadores),
  };
}

