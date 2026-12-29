// Local de embarque do passeio (tours.meeting_*, migração 124; os demais locais em
// meeting_points_extra). Definido no cadastro, vale para todos: com um só, o cliente
// apenas vê onde ir; com vários, escolhe um deles. Sem nenhum, quem informa é o cliente.
export const EMBARQUE_SEM_NOME = 'Local de embarque definido';
export const COLUNAS_EMBARQUE = 'meeting_point_name, meeting_latitude, meeting_longitude';
export const COLUNA_OUTROS = 'meeting_points_extra';
export const MAX_EMBARQUES = 10;

const texto = (v) => String(v ?? '').trim();
const numero = (v, limite) => { const n = v === '' || v == null ? NaN : Number(v); return Number.isFinite(n) && Math.abs(n) <= limite ? n : null; };
const chave = (v) => texto(v).replace(/\s+/g, ' ').toLowerCase();
export const mesmoLocal = (a, b) => !!chave(a) && chave(a) === chave(b);

function local(nome, lat, lon, orientacao) {
  const n = texto(nome), la = numero(lat, 90), lo = numero(lon, 180), ponto = la != null && lo != null;
  if (n.length < 2 && !ponto) return null;
  return { nome: n.length < 2 ? EMBARQUE_SEM_NOME : n, lat: ponto ? la : null, lon: ponto ? lo : null, orientacao: texto(orientacao) || null };
}

// O nome já basta. As coordenadas abrem o mapa e viram o pino no WhatsApp.
export const embarqueDe = (t) => (t ? local(t.meeting_point_name, t.meeting_latitude, t.meeting_longitude, t.meeting_instructions) : null);

// Lista limpa: sem nome não entra (o cliente não teria como escolher) e nome repetido conta uma vez.
export function limparEmbarques(lista) {
  const vistos = new Set(), saida = [];
  for (const x of Array.isArray(lista) ? lista : []) {
    const e = texto(x?.nome).length > 1 ? local(x.nome, x.lat, x.lon, x.orientacao) : null;
    if (!e || vistos.has(chave(e.nome))) continue;
    vistos.add(chave(e.nome)); saida.push(e);
  }
  return saida.slice(0, MAX_EMBARQUES);
}

/** Todos os locais do passeio, com o principal primeiro. Sem o principal, não há nenhum. */
export function embarquesDe(t) {
  const principal = embarqueDe(t);
  if (!principal) return [];
  const outros = limparEmbarques(t[COLUNA_OUTROS]).filter((e) => !mesmoLocal(e.nome, principal.nome));
  return [principal, ...outros].slice(0, MAX_EMBARQUES);
}

/** O local do pedido: o único, ou o que o cliente escolheu pelo nome. null = ainda falta escolher. */
export const escolherEmbarque = (locais, ...nomes) => (locais?.length === 1 ? locais[0]
  : (locais || []).find((e) => nomes.some((n) => mesmoLocal(n, e.nome))) || null);

export const linkDoMapa = (e) => (e?.lat != null && e?.lon != null ? `https://www.google.com/maps/search/?api=1&query=${e.lat},${e.lon}` : null);

// Do formulário (Admin e agência) para as colunas. Vazio = o cliente escolhe.
export const colunasDoEmbarque = (e) => ({ meeting_point_name: texto(e?.nome) || null, meeting_latitude: e?.lat ?? null, meeting_longitude: e?.lon ?? null, meeting_instructions: texto(e?.orientacao) || null });
// `outros` só entra quando a tela mandou: sem isso, o que está gravado fica como está.
export const colunasDosOutros = (principal, outros) => (outros === undefined ? {}
  : { [COLUNA_OUTROS]: principal ? limparEmbarques(outros).filter((e) => !mesmoLocal(e.nome, principal.nome)).slice(0, MAX_EMBARQUES - 1) : [] });

// Formulários do Admin e da agência: trabalham com a lista inteira, o principal primeiro.
export const EMBARQUE_VAZIO = { nome: '', lat: null, lon: null, orientacao: '' };
export function erroNosEmbarques(locais) {
  if (locais.some((e) => texto(e.nome).length < 2)) return locais.length > 1 ? 'Escreva o nome de cada local de embarque.' : 'Escreva o nome do local de embarque.';
  return new Set(locais.map((e) => chave(e.nome))).size < locais.length ? 'Dois locais de embarque estão com o mesmo nome.' : null;
}
