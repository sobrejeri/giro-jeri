// Cooperativa: aceite e valor de cotação do motorista passam pela fila. Ele só responde o
// pedido em que foi chamado, fica com a vaga e, se for o último que faltava, o aceite segue
// pela rota de sempre, em nome da cooperativa. Quem não é motorista passa direto.
import { supabase } from '../supabase.js';
import { AINDA_NAO, impedimento, JA_RECUSOU, OCUPADO, OUTRO_ACEITOU, SEGURANDO } from '../lib/filaCooperativa.js';
import { acordar, cooperativaDe, largar, lerFila, naVez, rodar, tomar } from '../services/cooperativa.js';
import { atribuirReserva } from '../services/vendedores.js';

const COTACAO = { passeio: 'passeio', translado: 'translado', idaEVolta: 'translado' };

// Vagas do pedido desta rota: a reserva sozinha, o carrinho inteiro ou a cotação.
async function vagasDaRota(e, tipo, id) {
  if (COTACAO[tipo]) {
    const { data } = tipo === 'idaEVolta' ? await supabase.from('turiva_transfer_quote_group_legs').select('quote_id').eq('group_id', id) : { data: [{ quote_id: id }] };
    const ids = new Set((data || []).map((x) => x.quote_id));
    return e.vagas.filter((v) => v.tipo === COTACAO[tipo] && (ids.has(v.ref_id) || v.cotacoes.some((q) => ids.has(q.id))));
  }
  const uma = e.vagas.find((v) => v.booking_id === id), pedido = tipo === 'pedido' ? id : uma?.pedido;
  return e.vagas.filter((v) => v.reserva && v.pedido === pedido);
}

async function responder(op, coop, eu, tipo, id) {
  let e = await lerFila(coop), vagas = await vagasDaRota(e, tipo, id);
  const chamada = (v) => v.chamadas.find((c) => c.driver_id === eu), livres = vagas.filter((v) => !v.driver_id), minhas = livres.filter((v) => chamada(v) && chamada(v).resposta !== 'recusou');
  if (!minhas.length) {
    if (vagas.some((v) => v.driver_id === eu)) return { erro: livres.length ? 'A sua parte já está garantida. Falta mais alguém aceitar.' : 'Você já está atendendo este pedido.' };
    if (vagas.length && !livres.length) return { erro: OUTRO_ACEITOU };
    return { erro: livres.some((v) => chamada(v)?.resposta === 'recusou') ? JA_RECUSOU : AINDA_NAO };
  }
  const m = e.motoristas.get(eu), tomadas = [];
  for (const v of minhas) {
    // Quem está voltando do "indisponível" pode aceitar: o aceite já o deixa disponível.
    const por = m && impedimento({ ...m, disponivel: true, cidades: null, lugares: null, chamado_em: [], agenda: m.agenda.filter((a) => !tomadas.includes(a.vaga)) }, { id: v.id, pedido: v.pedido, quando: v.quando, chamados: null });
    const mesmoCarro = por && v.reserva?.booking_mode === 'shared' && e.vagas.some((x) => x.driver_id === eu && x.carro?.endsWith(`|${v.reserva.service_id}|${v.reserva.service_date}|${String(v.reserva.service_time || '').slice(0, 5)}`));
    if (por && !mesmoCarro) { if (!tomadas.length) return { erro: por === 'ocupado' ? OCUPADO : SEGURANDO }; continue; }
    if (await tomar(op, v, eu, chamada(v).vehicle_id || v.vehicle_id)) { tomadas.push(v.id); if (m) m.agenda.push(...v.quando.map((q) => ({ ...q, vaga: v.id }))); }
  }
  if (!tomadas.length) return { erro: OUTRO_ACEITOU };
  e = await lerFila(coop); vagas = e.vagas.filter((v) => tomadas.includes(v.id) || vagas.some((x) => x.id === v.id));
  return { vagas, tomadas: vagas.filter((v) => tomadas.includes(v.id)), faltam: vagas.filter((v) => !v.driver_id).length, nossa: vagas.some((v) => v.reserva && v.reserva.operator_id === op && v.reserva.status_commercial !== 'awaiting_acceptance') };
}

// Faz algo com o resultado da rota antes de a resposta sair.
function aoResponder(res, fn) {
  const json = res.json.bind(res);
  res.json = (corpo) => {
    res.json = json;
    Promise.resolve(fn(res.statusCode < 400)).catch((e) => console.error('[cooperativa] depois do aceite:', e?.message)).then(() => json(corpo));
    return res;
  };
}
// Em cada reserva, quem atende é o motorista da primeira vaga.
async function gravarQuemAtende(vagas) {
  for (const v of vagas) if (v.unidade === 1 && v.driver_id && v.reserva) await atribuirReserva(v.reserva, v.driver_id);
}

export const naFila = (tipo, campo = 'id') => async (req, res, next) => {
  try {
    const eu = req.vendedor, op = eu?.operator_id, coop = eu && (await cooperativaDe(op));
    if (!coop) {
      // A cooperativa respondeu ela mesma, ou é uma agência comum.
      if (!eu && req.user?.user_type === 'operator' && (await cooperativaDe(req.user.id))) aoResponder(res, () => acordar(req.user.id));
      return next();
    }
    const r = await naVez(op, () => responder(op, coop, eu.id, tipo, req.params[campo]));
    if (r.erro) return res.status(409).json({ error: r.erro, code: 'fila' });
    // Cotação, ou pedido que ainda não é da cooperativa e está completo: segue pela rota.
    if (COTACAO[tipo] || (!r.nossa && !r.faltam)) {
      aoResponder(res, async (ok) => {
        if (!ok) await naVez(op, async () => { for (const v of r.tomadas) await largar(v, eu.id); });
        else if (!COTACAO[tipo]) await gravarQuemAtende(r.vagas);
        acordar(op);
      });
      return next();
    }
    if (r.nossa) await gravarQuemAtende(r.tomadas);
    await rodar(op).catch((e) => console.error('[cooperativa] próxima vaga:', e?.message));
    return res.json(r.nossa ? { ok: true, confirmado: true }
      : { ok: true, parcial: true, faltam: r.faltam, message: `A sua parte está garantida. ${r.faltam === 1 ? 'Falta mais uma pessoa' : `Faltam mais ${r.faltam} pessoas`} para completar o pedido.` });
  } catch (e) { return next(e); }
};
