// Catálogo próprio da agência: passeios, rotas, veículos, temporadas, cupons e
// dias fechados que ela cria. Regra única, aplicada aqui: o que é de uma agência
// é vendido na loja dela e no site oficial, sempre com o preço, as temporadas e a
// agenda dela; nunca na loja de outra agência. O catálogo da Turiva não muda.
import { supabase } from '../supabase.js';
import { hojeFortaleza } from '../lib/mensalidade.js';
import { bloqueiosDasAgencias } from './escolhas.js';
import { agenciasSemCotacao, semTabela } from './mensalidade.js';
import { precosProprios } from './precosAgencia.js';

const erro = (status, message) => Object.assign(new Error(message), { status, cliente: true });
const semColuna = (e) => e?.code === '42703';

// A migração 20261225100000 já rodou? Enquanto não, ninguém é dono de rota nem
// de veículo, e as consultas não podem citar a coluna.
let pronto = false, conferir = 0;
export async function catalogoPronto(db = supabase) {
  if (db === supabase && (pronto || Date.now() < conferir)) return pronto;
  let error;
  for (const t of ['vehicles', 'transfer_routes', 'transfers', 'coupons']) {
    ({ error } = await db.from(t).select('owner_operator_id').limit(1));
    if (error) break;
  }
  if (!error) ({ error } = await db.from('agencia_temporadas').select('id').limit(1));
  if (!error) ({ error } = await db.from('agencia_dias_fechados').select('dia').limit(1));
  if (db !== supabase) return !error;
  // Só a falta da coluna/tabela quer dizer "não rodou". Falha de rede não pode
  // liberar uma lista sem o filtro.
  if (error && !semColuna(error) && !semTabela(error)) throw error;
  pronto = !error; conferir = Date.now() + 60_000;
  return pronto;
}

// Quem criou serviço e não pode vender no site oficial agora: mensalidade
// vencida ou conta desligada. Na dúvida (falha na leitura) não esconde ninguém.
let paradas = { ate: 0, ids: [] };
export async function agenciasParadas(db = supabase) {
  if (db === supabase && Date.now() < paradas.ate) return paradas.ids;
  const ler = async (q) => { const { data, error } = await q; if (error && !semTabela(error)) console.error('[catalogo] agências paradas:', error.message); return error ? [] : data || []; };
  const [vencidas, desligadas] = await Promise.all([
    ler(db.from('agencia_mensalidades').select('operator_id').lt('vence_em', hojeFortaleza())),
    ler(db.from('users').select('id').eq('user_type', 'operator').eq('is_active', false)),
  ]);
  const ids = [...new Set([...vencidas.map((m) => m.operator_id), ...desligadas.map((u) => u.id)])];
  if (db === supabase) paradas = { ate: Date.now() + 30_000, ids };
  return ids;
}

// O que o cliente vê no site oficial: o catálogo da Turiva e, no meio dele, o
// que as agências criaram e a Turiva aprovou.
export async function filtroDoSite() {
  if (!(await catalogoPronto())) return { doSite: (q) => q, dono: '' };
  const [fora, soFixos] = await Promise.all([agenciasParadas(), agenciasSemCotacao()]);
  const regras = ['approval_status.eq.approved'];
  if (fora.length) regras.push(`owner_operator_id.not.in.(${fora.join(',')})`);
  // Plano Essencial: o que é "sob cotação" sai do ar; o de valor fixo continua.
  if (soFixos.length) regras.push(`or(quote_only.not.is.true,owner_operator_id.not.in.(${soFixos.join(',')}))`);
  const daAgencia = regras.length > 1 ? `and(${regras.join(',')})` : regras[0];
  return { doSite: (q) => q.or(`owner_operator_id.is.null,${daAgencia}`), dono: 'owner_operator_id,' };
}
// Para a tela basta saber que é de uma agência, não de qual. O andamento da
// aprovação também não sai daqui.
export const marcarAgencia = ({ owner_operator_id: dono, approval_status, approval_note, ...x }) => (dono ? { ...x, agencia: true } : x);
// O mesmo trecho (no mesmo meio de transporte) cadastrado mais de uma vez aparece uma
// vez só: o de MENOR valor, seja da Turiva ou de uma agência. No empate, o da Turiva; entre
// agências, o que foi criado antes. Com valor ganha de "sob cotação". As linhas já vêm com
// `from_price` e `agencia` (marcarAgencia); a "sob cotação" de agência vai para o fim.
export function rotasDoSite(rotas) {
  const lista = rotas || [], valor = (r) => (r.quote_only ? Infinity : Number(r.from_price ?? r.default_price) || Infinity);
  const chave = (r) => `${r.transfers?.modal || ''}|${r.origin_name}>${r.destination_name}`.toLowerCase().replace(/\s+/g, ' ');
  const ganha = (a, b) => (valor(a) !== valor(b) ? valor(a) < valor(b) : !!a.agencia !== !!b.agencia ? !a.agencia : String(a.created_at || '') < String(b.created_at || ''));
  const melhor = new Map();
  for (const r of lista) if (r.agencia && (!melhor.has(chave(r)) || ganha(r, melhor.get(chave(r))))) melhor.set(chave(r), r);
  // As da Turiva só saem quando uma agência tem valor menor; entre si, nada muda.
  const ficam = lista.filter((r) => { const m = melhor.get(chave(r)); return !m || m === r || (!r.agencia && !ganha(m, r)); });
  const daTuriva = new Set(ficam.filter((r) => !r.agencia).map(chave));
  const semPreco = (r) => (r.agencia && r.quote_only ? 1 : 0);
  return ficam.filter((r) => !r.agencia || !daTuriva.has(chave(r))).sort((a, b) => semPreco(a) - semPreco(b));
}

// Esta agência recebe cotação do que ela criou, pelo site oficial? `tipo`: 'tour' ou
// 'transfer', que a Turiva pode não ter liberado.
export async function respondeCotacao(dono, tipo) {
  const [paradas, soFixos, bloqueios] = await Promise.all([agenciasParadas(), agenciasSemCotacao(), bloqueiosDasAgencias([dono])]);
  return !paradas.includes(dono) && !soFixos.includes(dono) && !bloqueios.get(dono)?.has(tipo);
}

// Listas de trabalho (vitrine da loja, admin, anúncios): só o catálogo da
// Turiva, mais o passeio de agência "sob cotação", que sempre apareceu.
// Uso: const { soDaTuriva } = await filtrosDaTuriva(); query = soDaTuriva(query).
// (Devolver a consulta de uma função async a executaria antes da hora.)
export async function filtrosDaTuriva() {
  const sim = await catalogoPronto(), soFixos = sim ? await agenciasSemCotacao() : [];
  const cotados = soFixos.length ? `and(quote_only.is.true,owner_operator_id.not.in.(${soFixos.join(',')}))` : 'quote_only.is.true';
  return {
    passeiosDaTuriva: (q) => (sim ? q.or(`owner_operator_id.is.null,${cotados}`) : q),
    soDaTuriva: (q) => (sim ? q.is('owner_operator_id', null) : q),
  };
}

// Dono do serviço ou null (catálogo da Turiva).
const TABELA = { tour: 'tours', transfer: 'transfer_routes' };
export async function donoDoServico(tipo, id, db = supabase) {
  if (!id || !TABELA[tipo]) return null;
  const { data, error } = await db.from(TABELA[tipo]).select('owner_operator_id').eq('id', id).maybeSingle();
  if (semColuna(error)) return null;
  if (error) throw error;
  return data?.owner_operator_id || null;
}

// ── Temporadas e datas especiais ────────────────────────────────────────────
const md = (d) => { const [, m, dia] = String(d).slice(0, 10).split('-').map(Number); return m * 100 + dia; };
const vale = (r, data) => {
  if (r.tipo === 'data') return data >= String(r.start_date).slice(0, 10) && data <= String(r.end_date).slice(0, 10);
  const a = md(data), i = md(r.start_date), f = md(r.end_date);
  return i <= f ? a >= i && a <= f : a >= i || a <= f;
};
// Data exata ganha da temporada; entre iguais, a mexida por último. Nunca somam.
export function regraDaData(regras, data) {
  const servem = (regras || []).filter((r) => r.is_active !== false && vale(r, String(data).slice(0, 10)))
    .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
  return servem.find((r) => r.tipo === 'data') || servem[0] || null;
}
export function valorDaRegra(regra, subtotal) {
  if (!regra) return 0;
  const v = Number(regra.additional_value) || 0;
  return regra.additional_type === 'fixed' ? v : Math.round(subtotal * (v / 100) * 100) / 100;
}
export async function temporadasDaAgencia(operatorId, db = supabase) {
  const { data, error } = await db.from('agencia_temporadas').select('*').eq('operator_id', operatorId).order('start_date');
  if (semTabela(error)) return [];
  if (error) throw error;
  return data || [];
}
export async function acrescimoDaAgencia(operatorId, data, subtotal, db = supabase) {
  return valorDaRegra(regraDaData(await temporadasDaAgencia(operatorId, db), data), subtotal);
}
// No formato que o calendário do app já entende: data especial vira um "feriado"
// por dia; a ordem é a mesma do desempate do servidor.
export function regrasParaCalendario(regras) {
  const linhas = [];
  for (const r of [...(regras || [])].sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')))) {
    if (r.is_active === false) continue;
    const base = { id: r.id, name: r.name, rotulo: r.name, additional_type: r.additional_type, additional_value: Number(r.additional_value), region_id: null };
    if (r.tipo !== 'data') { linhas.push({ ...base, kind: 'season', start_date: r.start_date, end_date: r.end_date }); continue; }
    const d = new Date(String(r.start_date).slice(0, 10) + 'T12:00:00Z'), fim = String(r.end_date).slice(0, 10);
    for (let i = 0; i < 61 && d.toISOString().slice(0, 10) <= fim; i++, d.setUTCDate(d.getUTCDate() + 1)) {
      const dia = d.toISOString().slice(0, 10);
      linhas.push({ ...base, kind: 'holiday', holiday_date: dia, start_date: dia, end_date: dia });
    }
  }
  return linhas;
}

// ── Dias fechados ───────────────────────────────────────────────────────────
export async function diasFechados(operatorId, desde, db = supabase) {
  const { data, error } = await db.from('agencia_dias_fechados').select('dia').eq('operator_id', operatorId).gte('dia', desde).order('dia');
  if (semTabela(error)) return [];
  if (error) throw error;
  return (data || []).map((d) => String(d.dia).slice(0, 10));
}
export async function conferirDia(operatorId, dia, db = supabase) {
  if (!operatorId || !dia) return;
  const { data, error } = await db.from('agencia_dias_fechados').select('dia').eq('operator_id', operatorId).eq('dia', dia).maybeSingle();
  if (semTabela(error)) return;
  if (error) throw error;
  if (data) throw erro(409, `A agência não atende em ${dia.split('-').reverse().join('/')}. Escolha outra data.`);
}

// ── Compra ──────────────────────────────────────────────────────────────────
// Última palavra antes de criar a reserva: item de agência só sai aprovado, no ar,
// pela loja dela ou pelo site oficial (`oficial`), e o veículo de uma agência só
// serve aos serviços dela e, na loja dela, aos da Turiva em que ela pôs preço para
// ele. Devolve Map(serviço → dono); em `.exclusivos`, os donos
// cujo veículo ou opcional próprio foi escolhido: só eles podem atender.
export async function conferirCompra(itens, agenciaId = null, db = supabase, { oficial = false } = {}) {
  const fora = () => erro(409, 'Um dos itens não está mais disponível. Remova e escolha outro.');
  const lista = (itens || []).filter((i) => i?.service_id);
  const donos = new Map();
  donos.exclusivos = new Set();
  for (const [tipo, tabela] of Object.entries(TABELA)) {
    const ids = [...new Set(lista.filter((i) => i.service_type === tipo).map((i) => i.service_id))];
    if (!ids.length) continue;
    const { data, error } = await db.from(tabela).select('id, owner_operator_id, approval_status, is_active').in('id', ids).not('owner_operator_id', 'is', null);
    if (semColuna(error)) continue;
    if (error) throw error;
    for (const s of data || []) {
      if ((!oficial && s.owner_operator_id !== agenciaId) || s.approval_status !== 'approved' || s.is_active === false) throw fora();
      donos.set(s.id, s.owner_operator_id);
    }
  }
  if (oficial && donos.size) {
    const [paradas, bloqueios] = await Promise.all([agenciasParadas(db), bloqueiosDasAgencias([...new Set(donos.values())], db)]);
    for (const i of lista) { const dono = donos.get(i.service_id); if (dono && ((dono !== agenciaId && paradas.includes(dono)) || bloqueios.get(dono)?.has(i.service_type))) throw fora(); }
  }
  const veiculos = [...new Set(lista.flatMap((i) => (i.vehicles || []).map((v) => v.vehicle_id || v.vehicleId)).filter(Boolean))];
  if (veiculos.length) {
    const { data, error } = await db.from('vehicles').select('id, owner_operator_id, approval_status, is_active').in('id', veiculos).not('owner_operator_id', 'is', null);
    if (error && !semColuna(error)) throw error;
    const daAgencia = new Map((error ? [] : data || []).map((v) => [v.id, v]));
    for (const i of lista) for (const v of i.vehicles || []) {
      const x = daAgencia.get(v.vehicle_id || v.vehicleId);
      if (!x) continue;
      if (x.approval_status !== 'approved' || x.is_active === false) throw fora();
      if (donos.get(i.service_id) !== x.owner_operator_id && (oficial || !agenciaId || x.owner_operator_id !== agenciaId || donos.has(i.service_id)
        || !(await precosProprios(agenciaId, i.service_type, [i.service_id], db)).get(i.service_id)?.get(x.id)?.ativo)) throw fora();
      donos.exclusivos.add(x.owner_operator_id);
    }
  }
  return donos;
}

// Cupom da agência só desconta do que ela criou; o da Turiva, só do catálogo dela
// e só no site oficial: na loja, a venda é da agência e o desconto sairia dela.
// `so_na_loja`: vale em tudo que a dona vende, mas só quando a compra é na loja
// dela. `lojaId` é a agência da loja em que a compra acontece (null = site oficial).
export const cupomServe = (cupom, dono, lojaId = null) => (cupom?.so_na_loja
  ? !!lojaId && cupom.owner_operator_id === lojaId
  : !(lojaId && !cupom?.owner_operator_id) && (cupom?.owner_operator_id || null) === (dono || null));
export const motivoDaRecusa = (cupom, lojaId = null, varios = false) => (cupom?.so_na_loja ? 'Este cupom vale só na loja da agência que o criou'
  : lojaId && !cupom?.owner_operator_id ? 'Este cupom não vale nesta loja'
    : varios ? 'Este cupom não vale para os serviços escolhidos' : 'Este cupom não vale para o serviço escolhido');
// A coluna `so_na_loja` já existe? (migração 20261230100000)
let cupomPronto = false, conferirCupom = 0;
export async function cupomDeLojaLiberado(db = supabase) {
  if (db === supabase && (cupomPronto || Date.now() < conferirCupom)) return cupomPronto;
  const { error } = await db.from('coupons').select('so_na_loja').limit(1);
  if (db !== supabase) return !error;
  cupomPronto = !error; conferirCupom = Date.now() + 60_000;
  return cupomPronto;
}
