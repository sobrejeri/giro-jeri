// Local de embarque do passeio (tours.meeting_*, migração 124). Definido no cadastro,
// vale para todos: o cliente só vê onde ir. Sem ele, quem escolhe é o cliente.
export const EMBARQUE_SEM_NOME = 'Local de embarque definido';
export const COLUNAS_EMBARQUE = 'meeting_point_name, meeting_latitude, meeting_longitude';

const texto = (v) => String(v ?? '').trim();
const numero = (v, limite) => { const n = v === '' || v == null ? NaN : Number(v); return Number.isFinite(n) && Math.abs(n) <= limite ? n : null; };

// O nome já basta. As coordenadas abrem o mapa e viram o pino no WhatsApp.
export function embarqueDe(t) {
  if (!t) return null;
  const nome = texto(t.meeting_point_name), lat = numero(t.meeting_latitude, 90), lon = numero(t.meeting_longitude, 180);
  const ponto = lat != null && lon != null;
  if (nome.length < 2 && !ponto) return null;
  return { nome: nome.length < 2 ? EMBARQUE_SEM_NOME : nome, lat: ponto ? lat : null, lon: ponto ? lon : null, orientacao: texto(t.meeting_instructions) || null };
}

export const linkDoMapa = (e) => (e?.lat != null && e?.lon != null ? `https://www.google.com/maps/search/?api=1&query=${e.lat},${e.lon}` : null);

// Do formulário (Admin e agência) para as colunas. Vazio = o cliente escolhe.
export const colunasDoEmbarque = (e) => ({ meeting_point_name: texto(e?.nome) || null, meeting_latitude: e?.lat ?? null, meeting_longitude: e?.lon ?? null, meeting_instructions: texto(e?.orientacao) || null });
