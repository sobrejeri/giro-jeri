// Repasses da cooperativa no banco: quanto cada pessoa fez, quanto tem a receber e o que
// já foi pago. A conta está em lib/repassesCooperativa.js. Entram os serviços do site
// (reservas da cooperativa) e os do balcão (Caixa) em que a pessoa executou.
import { createHash, randomUUID } from 'node:crypto';
import { supabase } from '../supabase.js';
import { acharPessoa, agruparAcertos, cent, chaveFone, chaveNome, parteDaPessoa, partePadrao, partes as tresPartes, pesos, reais, repartir, resumoDaPessoa, situacaoDoRepasse, somarPessoas } from '../lib/repassesCooperativa.js';
import { categoriaDe } from '../lib/filaCooperativa.js';
import { hojeJeri } from './bookingExpiry.js';
import { attachServiceDetails } from './serviceDetails.js';
import { paginas, percentuais, porIds, reservasDeSinal } from './razaoSinal.js';
import { cooperativaDe, cooperativas, esquecerCooperativas } from './cooperativa.js';
import { sinalDaCasa, sinalLivre } from './sinal.js';

const semSql = (e) => ['42P01', 'PGRST205', '42703', 'PGRST204'].includes(e?.code) && /cooperativa_repasses|parte_pct|parte_desde/.test(e.message || '');
export const SEM_SQL = 'Os repasses ainda não foram liberados no banco. Avise o administrador.';
const recusa = (status, msg, mais = {}) => Object.assign(new Error(msg), { status, ...mais });
async function certo(consulta) {
  const { data, error } = await consulta;
  if (semSql(error)) throw recusa(503, SEM_SQL, { code: 'indisponivel' });
  if (error) throw error;
  return data;
}
const iso = (d) => (d ? new Date(d).toISOString() : null);
const diaDe = (d) => new Date(new Date(d).getTime() - 3 * 3600e3).toISOString().slice(0, 10);
const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
/** Identifica quem não é da equipe, sem levar o telefone para o endereço da tela. */
const chaveDeFora = (n, f) => 'fora-' + createHash('sha256').update(`${chaveNome(n)}|${chaveFone(f)}`).digest('hex').slice(0, 16);

const RESERVA = 'id, booking_code, operator_id, service_type, service_id, service_date, service_time, people_count, total_amount, origin_text, destination_text, status_commercial, status_operational, source_channel';
const DESPACHO = 'id, booking_id, driver_name, driver_phone, real_vehicle_text, driver_payout_amount, driver_payout_status, driver_paid_at, driver_payout_notes, updated_at';

/** A equipe inteira, inclusive quem já saiu: Map(id → { id, nome, phone, foto, categoria, pix_key, pix_key_type, ativo }). */
async function lerEquipe(op, coop, db) {
  const [vs, ficha] = await Promise.all([certo(db.from('agencia_vendedores').select('user_id, removido_em').eq('operator_id', op).limit(1000)), certo(db.from('cooperativa_motoristas').select('*').eq('operator_id', op))]);
  const us = await porIds(vs.map((v) => v.user_id), (l) => db.from('users').select('id, full_name, phone, profile_photo_url').in('id', l)), f = new Map(ficha.map((x) => [x.user_id, x]));
  const saiu = new Set(vs.filter((v) => v.removido_em).map((v) => v.user_id));
  return new Map(us.map((u) => [u.id, { id: u.id, nome: u.full_name, phone: u.phone, foto: u.profile_photo_url || null, categoria: categoriaDe(f.get(u.id), coop).nome, pix_key: f.get(u.id)?.pix_key || null, pix_key_type: f.get(u.id)?.pix_key_type || null, ativo: !saiu.has(u.id) }]));
}

// Total, comissão da Turiva e saldo pago no embarque de cada reserva, em centavos.
async function contas(op, reservas, db) {
  const sinal = new Map((await reservasDeSinal({ operadorId: op, db, aoFalhar: (e) => { throw e; } })).map((r) => [r.booking.id, r]));
  const outras = reservas.filter((b) => !sinal.has(b.id)), pct = outras.length ? await percentuais(db, outras) : new Map();
  return new Map(reservas.map((b) => {
    const r = sinal.get(b.id), total = cent(b.total_amount);
    return [b.id, r ? { total: r.total, comissao: r.comissao, saldo: r.saldo } : { total, comissao: Math.round(total * (pct.get(b.id)?.pct || 0) / 100), saldo: 0 }];
  }));
}

async function doSite(op, coop, equipe, desde, hoje, db) {
  const minhas = () => db.from('bookings').select(RESERVA).eq('operator_id', op).eq('status_commercial', 'paid').neq('status_operational', 'cancelled');
  // De antes de ser cooperativa, só o que já tinha valor combinado e não foi pago.
  const antigas = await certo(db.from('operational_assignments').select('booking_id, bookings!inner ( operator_id, service_date )').eq('bookings.operator_id', op).lt('bookings.service_date', desde).eq('driver_payout_status', 'pending').gt('driver_payout_amount', 0).limit(500));
  const reservas = [...await paginas(() => minhas().gte('service_date', desde).order('id')), ...await porIds([...new Set(antigas.map((a) => a.booking_id))], (l) => minhas().in('id', l))];
  if (!reservas.length) return [];
  const ids = reservas.map((b) => b.id);
  const [despachos, vagas, veiculos, gravados, conta, comNome] = await Promise.all([
    porIds(ids, (l) => db.from('operational_assignments').select(DESPACHO).in('booking_id', l).order('updated_at', { ascending: false })),
    porIds(ids, (l) => db.from('cooperativa_vagas').select('id, booking_id, unidade, vehicle_id, driver_id, driver_vehicle_id').eq('operator_id', op).in('booking_id', l).order('unidade')),
    porIds(ids, (l) => db.from('booking_vehicles').select('booking_id, vehicle_id, vehicle_name_snapshot, unit_price').in('booking_id', l)),
    paginas(() => db.from('cooperativa_repasses').select('*').eq('operator_id', op).order('chave')).catch((e) => { throw semSql(e) ? recusa(503, SEM_SQL, { code: 'indisponivel' }) : e; }),
    contas(op, reservas, db), attachServiceDetails(db, reservas)]);
  const nome = new Map(comNome.map((b) => [b.id, b.service_name])), gravado = new Map(gravados.map((r) => [r.chave, r]));
  const nomesVeiculos = new Map((await porIds([...new Set(vagas.map((v) => v.driver_vehicle_id || v.vehicle_id).filter(Boolean))], (l) => db.from('vehicles').select('id, name').in('id', l))).map((v) => [v.id, v.name]));
  const por = (linhas) => { const m = new Map(); for (const x of linhas) m.set(x.booking_id, [...(m.get(x.booking_id) || []), x]); return m; };
  const D = por(despachos), V = por(vagas), C = por(veiculos), lista = [...equipe.values()], regra = num(coop.parte_pct);
  return reservas.flatMap((b) => {
    const a = (D.get(b.id) || []).find((x) => x.driver_name) || null, vs = V.get(b.id) || [], conhecido = a && (acharPessoa(vs.map((v) => equipe.get(v.driver_id)).filter(Boolean), { nome: a.driver_name, fone: a.driver_phone }) || acharPessoa(lista, { nome: a.driver_name, fone: a.driver_phone }));
    const quem = a && (conhecido?.id || chaveDeFora(a.driver_name, a.driver_phone)), partes = pesos(vs.map((v) => (C.get(b.id) || []).find((x) => x.vehicle_id === (v.vehicle_id || v.driver_vehicle_id))?.unit_price));
    const nomeDe = (id) => equipe.get(id)?.nome || (id === quem ? a.driver_name : 'Alguém da equipe'), concluido = b.status_operational === 'completed', data = String(b.service_date).slice(0, 10);
    const linhas = repartir(vs, quem).map(({ vaga, pessoa, principal, i }) => {
      const doDespacho = principal && a, chave = doDespacho ? `d:${a.id}` : `v:${vaga}`, r = gravado.get(chave), antes = doDespacho && !r ? a : null;
      const p = parteDaPessoa(conta.get(b.id), vs.length ? partes[i] : 1, regra !== null && coop.parte_desde && data >= coop.parte_desde ? regra : coop.parte_padrao);
      const informado = r ? cent(r.valor) : antes?.driver_payout_status === 'cancelled' ? 0 : num(antes?.driver_payout_amount) !== null ? cent(antes.driver_payout_amount) : null;
      const pago = !!r?.pago_em || (!!doDespacho && a.driver_payout_status === 'paid'), valor = informado ?? (pago ? 0 : p.valor), v = vs[i];
      return { chave, origem: 'site', reserva_id: b.id, codigo: b.booking_code, pessoa, pessoa_nome: nomeDe(pessoa), servico: nome.get(b.id) || (b.service_type === 'transfer' ? 'Translado' : 'Passeio'), data, hora: b.service_time ? String(b.service_time).slice(0, 5) : null, pessoas: b.people_count || null,
        veiculo: (v && nomesVeiculos.get(v.driver_vehicle_id || v.vehicle_id)) || (C.get(b.id)?.length === 1 ? C.get(b.id)[0].vehicle_name_snapshot : null) || (doDespacho ? a.real_vehicle_text : null) || null,
        bruto: reais(p.bruto), turiva: reais(p.turiva), embarque: reais(p.embarque), valor: reais(valor), pela_regra: informado === null && !pago,
        situacao: situacaoDoRepasse({ concluido, pago, valor, embarque: p.embarque }), atrasado: !concluido && data < hoje, principal,
        pago_em: pago ? iso(r?.pago_em || a?.driver_paid_at || a?.updated_at) : null, acerto: pago ? r?.acerto_id || chave : null, forma: r?.forma || null, nota: r?.nota || antes?.driver_payout_notes || null };
    });
    // Pedido com mais de um veículo: o cliente paga o saldo inteiro a quem foi no despacho.
    const cabeca = linhas.find((l) => l.principal);
    if (cabeca && linhas.length > 1 && conta.get(b.id).saldo > 0) {
      for (const l of linhas) if (l !== cabeca) l.recebeu = cabeca.pessoa_nome;
      cabeca.dos_colegas = linhas.filter((l) => l !== cabeca).map((l) => ({ nome: l.pessoa_nome, valor: l.embarque }));
    }
    return linhas;
  });
}

async function doBalcao(op, equipe, desde, hoje, db) {
  const movs = await paginas(() => db.from('pdv_movimentos').select('id, code, description, items, detalhes, service_date, total, status, created_at').eq('operator_id', op).neq('kind', 'despesa').neq('status', 'cancelled').gte('created_at', `${desde}T00:00:00-03:00`).order('id'))
    .catch((e) => { if (['42P01', 'PGRST205', '42703', 'PGRST204'].includes(e?.code)) return []; throw e; });
  const lista = [...equipe.values()];
  return movs.flatMap((m) => {
    const d = m.detalhes || {}, linha = (i, indice, servico, bruto) => {
      const ex = i?.executor;
      if (!ex?.nome) return [];
      const p = acharPessoa(lista, { nome: ex.nome, fone: ex.telefone }), data = String(m.service_date || d.data_hora || diaDe(m.created_at)).slice(0, 10), valor = cent(i.repasse?.valor), pago = valor > 0 && !!i.repasse?.pago;
      const reg = (d.repasses_pagos || []).filter((x) => x.indice === indice).at(-1), chave = `b:${m.id}:${indice ?? ''}`;
      return [{ chave, origem: 'balcao', mov_id: m.id, indice, codigo: m.code, pessoa: p?.id || chaveDeFora(ex.nome, ex.telefone), pessoa_nome: p?.nome || ex.nome, servico, data, hora: d.horario || (d.data_hora?.length > 10 ? d.data_hora.slice(11, 16) : null), pessoas: i.pessoas || null, veiculo: i.veiculo || i.opcional || null,
        bruto: reais(bruto), turiva: 0, embarque: 0, valor: reais(valor), pela_regra: false, situacao: situacaoDoRepasse({ concluido: data <= hoje, pago, valor, embarque: 0 }), atrasado: false, principal: true,
        pago_em: pago ? iso(reg?.em || m.created_at) : null, acerto: pago ? reg?.acerto || chave : null, forma: i.repasse?.forma || null, nota: reg?.nota || null }];
    };
    return Array.isArray(m.items) && m.items.length ? m.items.flatMap((i, k) => linha(i, k, i.name, cent(i.unit_price) * (Number(i.qty) || 1))) : linha(d, null, m.description, cent(m.total));
  });
}

// A parte de quem fez sem regra própria: sai do sinal da cooperativa, definido pelo Admin.
async function partePadraoDe(op, db) {
  if (!await sinalLivre(db)) return partePadrao();
  const [u, casa] = await Promise.all([certo(db.from('users').select('sinal_pct').eq('id', op).maybeSingle()), sinalDaCasa(db)]);
  return partePadrao(num(u?.sinal_pct), casa);
}
/** Todos os serviços da equipe com a conta de cada um, do mais recente para o mais antigo. */
export async function lerRepasses(op, db = supabase) {
  const c = await cooperativaDe(op, db);
  if (!c) throw recusa(404, 'Os repasses são das cooperativas.');
  if (!('parte_pct' in c)) throw recusa(503, SEM_SQL, { code: 'indisponivel' });
  const coop = { ...c, parte_padrao: await partePadraoDe(op, db) };
  const equipe = await lerEquipe(op, coop, db), desde = diaDe(coop.created_at), hoje = hojeJeri();
  const servicos = (await Promise.all([doSite(op, coop, equipe, desde, hoje, db), doBalcao(op, equipe, desde, hoje, db)])).flat();
  return { coop, equipe, hoje, servicos: servicos.sort((a, b) => `${b.data}${b.hora || ''}`.localeCompare(`${a.data}${a.hora || ''}`) || a.chave.localeCompare(b.chave)) };
}
// As três partes de hoje. A taxa da Turiva é a da cooperativa ou, sem acordo, a da casa.
async function regraDe(op, coop, db) {
  const [u, g] = await Promise.all([certo(db.from('users').select('platform_split_pct').eq('id', op).maybeSingle()), certo(db.from('system_settings').select('setting_value').eq('setting_key', 'payment_split_admin_pct').maybeSingle())]);
  return { ...tresPartes(num(u?.platform_split_pct) ?? num(g?.setting_value) ?? 0, num(coop.parte_pct), coop.parte_padrao), desde: num(coop.parte_pct) === null ? null : coop.parte_desde };
}
const pessoaPublica = (p, id, nome) => (p ? { id: p.id, nome: p.nome, foto: p.foto, categoria: p.categoria, ativo: p.ativo, pix_key: p.pix_key, pix_key_type: p.pix_key_type } : { id, nome, foto: null, categoria: 'Fora da equipe', fora: true, ativo: false, pix_key: null, pix_key_type: null });

/** A equipe no período: quanto cada pessoa fez, tem a receber e já recebeu. */
export async function repassesDaEquipe(op, p, { completo = false } = {}, db = supabase) {
  const { coop, equipe, servicos } = await lerRepasses(op, db), por = new Map([...equipe.values()].filter((x) => x.ativo).map((x) => [x.id, []]));
  for (const s of servicos) por.set(s.pessoa, [...(por.get(s.pessoa) || []), s]);
  const pessoas = [...por].map(([id, l]) => ({ ...pessoaPublica(equipe.get(id), id, l[0]?.pessoa_nome), ...resumoDaPessoa(l, p) }))
    .filter((x) => x.ativo || x.abertos || x.feitos || x.pagamentos || x.agendados)
    .sort((a, b) => b.a_receber - a.a_receber || b.feitos - a.feitos || a.nome.localeCompare(b.nome));
  return { periodo: { de: p.de, ate: p.ate }, papel: coop.papel, regra: await regraDe(op, coop, db), total: somarPessoas(pessoas), pessoas,
    ...(completo ? { servicos: servicos.filter((s) => s.data >= p.de && s.data <= p.ate && s.situacao !== 'agendado').map(publico(true)) } : {}) };
}
// A pessoa da fila não vê a taxa da Turiva nem a parte da cooperativa.
const publico = (casa) => ({ turiva, mov_id: _m, indice: _i, ...s }) => (casa ? { ...s, turiva } : s);

/** Uma pessoa: o que está em aberto (de qualquer data), o que fez no período e os pagamentos. */
export async function repassesDaPessoa(op, id, p, { paraEla = false } = {}, db = supabase) {
  const { coop, equipe, servicos } = await lerRepasses(op, db), meus = servicos.filter((s) => s.pessoa === id), quem = equipe.get(id);
  if (!quem && !meus.length) throw recusa(404, 'Pessoa não encontrada na equipe.');
  const ver = publico(!paraEla);
  return { periodo: { de: p.de, ate: p.ate }, papel: coop.papel, ...(paraEla ? {} : { regra: await regraDe(op, coop, db) }), pessoa: pessoaPublica(quem, id, meus[0]?.pessoa_nome), resumo: resumoDaPessoa(meus, p),
    abertos: meus.filter((s) => s.situacao === 'aberto').map(ver), agendados: meus.filter((s) => s.situacao === 'agendado').reverse().slice(0, 100).map(ver),
    servicos: meus.filter((s) => s.situacao !== 'agendado' && s.data >= p.de && s.data <= p.ate).slice(0, 500).map(ver),
    pagamentos: agruparAcertos(meus, p).slice(0, 100).map((a) => ({ ...a, itens: meus.filter((s) => a.servicos.includes(s.chave)).map(({ chave, codigo, servico, data, valor }) => ({ chave, codigo, servico, data, valor })), servicos: undefined, ...(paraEla ? { desfaz: false } : {}) })) };
}

// ── Gravar ──────────────────────────────────────────────────────────────────
const linhaDe = (op, s, mais = {}) => ({ operator_id: op, chave: s.chave, driver_id: s.pessoa.startsWith('fora-') ? null : s.pessoa, pessoa: s.pessoa_nome, valor: s.valor ?? 0, acerto_id: null, pago_em: null, forma: null, nota: null, updated_at: new Date().toISOString(), ...mais });
const gravar = (linhas, db) => certo(db.from('cooperativa_repasses').upsert(linhas, { onConflict: 'operator_id,chave' }));
// O despacho guarda o mesmo valor: é o que o Admin e a OS leem.
async function espelhar(s, campos, db) {
  if (!s.chave.startsWith('d:')) return;
  const { error } = await db.from('operational_assignments').update({ ...campos, updated_at: new Date().toISOString() }).eq('id', s.chave.slice(2));
  if (error) console.error('[repasses] despacho não atualizado:', s.codigo, error.message);
}
const espelhoDoValor = (valor) => ({ driver_payout_amount: valor > 0 ? valor : null, driver_payout_status: valor === null || valor > 0 ? 'pending' : 'cancelled', driver_paid_at: null });

/** Informa o valor de um serviço (0 = nada a passar; null = volta para a conta automática). */
export async function definirValor(op, chave, valor, db = supabase) {
  const s = (await lerRepasses(op, db)).servicos.find((x) => x.chave === chave);
  if (!s) throw recusa(404, 'Serviço não encontrado.');
  if (s.origem === 'balcao') throw recusa(409, 'O repasse do balcão é informado na venda, no Caixa.');
  if (s.situacao === 'pago') throw recusa(409, 'Este serviço já está pago. Desfaça o pagamento para mudar o valor.');
  if (s.situacao === 'agendado') throw recusa(409, 'Conclua o serviço em Operações antes de informar o valor.');
  if (valor !== null && valor > s.bruto) throw recusa(409, 'O repasse não pode ser maior que o valor do serviço.');
  if (valor === null) await certo(db.from('cooperativa_repasses').delete().eq('operator_id', op).eq('chave', chave));
  else await gravar([linhaDe(op, { ...s, valor })], db);
  await espelhar(s, espelhoDoValor(valor), db);
  return { ...s, valor };
}

/**
 * Registra um pagamento. `total` é o que a tela mostrou: se a conta mudou no caminho, nada
 * é gravado. `pagarBalcao(serviço, extra)` dá baixa no Caixa.
 */
export async function pagarServicos(op, { pessoa, itens, forma, nota, total }, pagarBalcao, db = supabase) {
  const { servicos } = await lerRepasses(op, db), escolhidos = servicos.filter((s) => s.pessoa === pessoa && itens.includes(s.chave));
  if (escolhidos.length !== new Set(itens).size || escolhidos.some((s) => s.situacao !== 'aberto')) throw recusa(409, 'Algum serviço já foi pago ou mudou. Atualize a tela.');
  const soma = reais(escolhidos.reduce((t, s) => t + cent(s.valor), 0));
  if (cent(soma) !== cent(total)) throw recusa(409, 'O valor mudou. Confira o total e tente de novo.');
  const acerto_id = randomUUID(), pago_em = new Date().toISOString(), site = escolhidos.filter((s) => s.origem === 'site'), balcao = escolhidos.filter((s) => s.origem === 'balcao');
  // O balcão vem antes: ele depende do caixa aberto e pode ser recusado.
  if (balcao.length) await pagarBalcao(balcao, { em: pago_em, acerto: acerto_id, ...(nota ? { nota } : {}) });
  if (site.length) {
    await gravar(site.map((s) => linhaDe(op, s, { acerto_id, pago_em, forma, nota: nota || null })), db);
    for (const s of site) await espelhar(s, { driver_payout_amount: s.valor > 0 ? s.valor : null, driver_payout_status: s.valor > 0 ? 'paid' : 'cancelled', driver_paid_at: s.valor > 0 ? pago_em : null, driver_payout_notes: nota || { pix: 'Pix', dinheiro: 'Dinheiro' }[forma] || null }, db);
  }
  return { acerto: acerto_id, em: pago_em, valor: soma, servicos: escolhidos };
}
/** Desfaz um pagamento: os serviços do site voltam a ficar em aberto. O do balcão se corrige no Caixa. */
export async function desfazerAcerto(op, id, db = supabase) {
  const do_ = (await lerRepasses(op, db)).servicos.filter((s) => s.situacao === 'pago' && s.acerto === id), site = do_.filter((s) => s.origem === 'site');
  if (!do_.length) throw recusa(404, 'Pagamento não encontrado.');
  if (!site.length) throw recusa(409, 'Este pagamento é do balcão. Ele fica registrado no caixa do dia.');
  await gravar(site.map((s) => linhaDe(op, s)), db);
  for (const s of site) await espelhar(s, espelhoDoValor(s.valor), db);
  return { pessoa: do_[0].pessoa, valor: reais(site.reduce((t, s) => t + cent(s.valor), 0)), ficaram: do_.length - site.length };
}
// O que já foi feito fica com o valor de hoje, mesmo que a regra mude.
async function guardarFeitos(op, servicos, hoje, db) {
  const feitos = servicos.filter((s) => s.origem === 'site' && s.pela_regra && (s.situacao !== 'agendado' || s.data < hoje));
  for (let i = 0; i < feitos.length; i += 500) await gravar(feitos.slice(i, i + 500).map((s) => linhaDe(op, s)), db);
}
/** Antes de o Admin mudar o sinal: vale para as cooperativas que seguem o padrão. */
export async function guardarRepassesFeitos(agencia = null, db = supabase) {
  for (const [op, c] of await cooperativas(db)) {
    if ((agencia && op !== agencia) || !('parte_pct' in c) || num(c.parte_pct) !== null) continue;
    const { servicos, hoje } = await lerRepasses(op, db);
    await guardarFeitos(op, servicos, hoje, db);
  }
}
/**
 * Muda quanto do serviço é de quem fez (null = volta ao padrão). Vale para serviços de hoje
 * em diante: o que já foi feito guarda o valor da regra antiga.
 */
export async function mudarRegra(op, { pessoa_pct }, db = supabase) {
  const { coop, servicos, hoje } = await lerRepasses(op, db), atual = num(coop.parte_pct);
  if (atual !== pessoa_pct) {
    await guardarFeitos(op, servicos, hoje, db);
    await certo(db.from('cooperativas').update({ parte_pct: pessoa_pct, parte_desde: pessoa_pct === null ? null : hoje, updated_at: new Date().toISOString() }).eq('operator_id', op));
    esquecerCooperativas();
  }
  return { pessoa_pct, desde: pessoa_pct === null ? null : atual === pessoa_pct ? coop.parte_desde : hoje };
}
