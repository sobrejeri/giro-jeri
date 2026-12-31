// Lojinha da agência (/loja/<slug> no app do turista). As configurações ficam
// em users.store_settings (JSONB). O WhatsApp só é exposto quando a própria
// agência o cadastra aqui e liga a loja: o telefone do cadastro nunca sai.
import { z } from 'zod';
import { SINAL_PADRAO } from './taxas.js';
import { lerBloqueados } from './tiposLiberados.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Partes da loja personalizada que a agência pode esconder.
export const BLOCOS_LOJA = ['montar', 'translado', 'faixa', 'fotos', 'como_funciona'];
// Quanto o cliente paga para confirmar a reserva feita na loja: `sinal_loja`, qualquer
// porcentagem, ou null para seguir o padrão. Só no plano Completo; quem garante é o banco,
// na hora do pedido. `sinal_pct` é a escolha antiga, que só tinha quatro opções.
export { SINAL_PADRAO };
export const OPCOES_SINAL = [15, 30, 50, 100];
export const SINAL_NO_COMPLETO = 'Escolher outra porcentagem de sinal faz parte do plano Completo.';
const sinalValido = (v) => typeof v === 'number' && v >= 1 && v <= 100;
/** As duas escolhas sempre andam juntas: o banco sem o SQL novo só lê a antiga. */
export const juntarSinal = (mudou) => {
  if (mudou.sinal_loja !== undefined) return { sinal_loja: mudou.sinal_loja, sinal_pct: OPCOES_SINAL.includes(mudou.sinal_loja) ? mudou.sinal_loja : SINAL_PADRAO };
  return mudou.sinal_pct === undefined ? {} : { sinal_pct: mudou.sinal_pct, sinal_loja: mudou.sinal_pct === SINAL_PADRAO ? null : mudou.sinal_pct };
};
const COR = /^#[0-9a-f]{6}$/i;
const listaDeIds = (v) => (Array.isArray(v) ? v.filter(id => typeof id === 'string' && UUID.test(id)).slice(0, 60) : null);

const texto = (max) => z.string().trim().max(max).transform(v => v || null).nullable().optional();
export const lojaSchema = z.object({
  active:    z.boolean().optional(),
  frota_conferida: z.boolean().optional(),
  servicos_conferidos: z.boolean().optional(),
  whatsapp:  z.string().trim().transform(v => { const d = v.replace(/\D/g, ''); return d.length === 10 || d.length === 11 ? '55' + d : d }).refine(v => v === '' || (v.length >= 12 && v.length <= 13), 'WhatsApp inválido: use DDD e número').transform(v => v || null).nullable().optional(),
  bio:       texto(280),
  city:      texto(60),
  instagram: z.string().trim().max(100).transform(v => v.replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/\/.*$/, ''))
    .refine(v => v === '' || /^[a-z0-9._]{1,30}$/i.test(v), 'Instagram inválido').transform(v => v || null).nullable().optional(),
  color:     z.string().trim().regex(COR, 'Cor inválida').transform(v => v.toLowerCase()).nullable().optional(),
  // Nome da loja; vazio = o nome do cadastro.
  nome:      z.string().trim().max(60).refine(v => v === '' || v.length >= 2, 'O nome da loja está muito curto')
    .refine(v => !/turiva/i.test(v), 'O nome da loja não pode usar a marca Turiva').transform(v => v || null).nullable().optional(),
  tag_marca:     texto(45),
  cor_fundo:     z.string().trim().regex(COR, 'Cor de fundo inválida').transform(v => v.toLowerCase()).nullable().optional(),
  recado:         texto(140),
  faixa_titulo:   texto(40),
  faixa_destaque: texto(40),
  horario:        texto(80),
  endereco:       texto(140),
  ocultar:        z.array(z.enum(BLOCOS_LOJA)).max(20).transform(a => [...new Set(a)]).optional(),
  mostrar_precos: z.boolean().optional(),
  sinal_pct:      z.number().refine(v => OPCOES_SINAL.includes(v), 'Escolha 15%, 30%, 50% ou 100%').optional(),
  sinal_loja:     z.number().min(1, 'O sinal precisa ser de pelo menos 1%').max(100, 'O sinal não pode passar de 100%')
    .refine(v => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'Use no máximo duas casas').nullable().optional(),
  // "Mais procurados" da loja (passeios do Turiva e serviços próprios).
  destaque_ids:   z.array(z.string().uuid()).max(60).transform(a => [...new Set(a)]).optional(),
  // Ordem dos passeios na loja. O que aparece nela é decidido na tela Serviços
  // (services/lojaPedidos.js, foraDaLoja).
  tour_ids:  z.array(z.string().uuid()).max(60).transform(a => [...new Set(a)]).optional(),
}).strict();

// Normaliza o que veio do banco (pode ser null, de versão antiga, etc.).
export function lerLoja(raw) {
  const s = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const str = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
  const whatsapp = typeof s.whatsapp === 'string' && /^\d{12,13}$/.test(s.whatsapp) ? s.whatsapp : null;
  return {
    active: s.active === true && !!whatsapp,
    // Etapas da montagem que a agência salvou: a frota e, depois dela, os serviços.
    frota_conferida: s.frota_conferida === true,
    servicos_conferidos: s.servicos_conferidos === true,
    // Agência nova: só vale o que ela ligou em Serviços (services/escolhas.js). Quem
    // marca é o servidor (não está no lojaSchema).
    servicos_por_escolha: s.servicos_por_escolha === true,
    // Loja completa com a marca da agência. Só o admin libera (não está no
    // lojaSchema: a agência não consegue ligar sozinha).
    personalizada: s.personalizada === true,
    // Tipos de serviço que a Turiva não liberou para ela. Também só o admin muda.
    servicos_bloqueados: lerBloqueados(s.servicos_bloqueados),
    whatsapp,
    bio: str(s.bio, 280),
    city: str(s.city, 60),
    instagram: typeof s.instagram === 'string' && /^[a-z0-9._]{1,30}$/i.test(s.instagram) ? s.instagram : null,
    color: typeof s.color === 'string' && COR.test(s.color) ? s.color.toLowerCase() : null,
    nome: str(s.nome, 60),
    tag_marca: str(s.tag_marca, 45),
    cor_fundo: typeof s.cor_fundo === 'string' && COR.test(s.cor_fundo) ? s.cor_fundo.toLowerCase() : null,
    recado: str(s.recado, 140),
    faixa_titulo: str(s.faixa_titulo, 40),
    faixa_destaque: str(s.faixa_destaque, 40),
    horario: str(s.horario, 80),
    endereco: str(s.endereco, 140),
    ocultar: Array.isArray(s.ocultar) ? BLOCOS_LOJA.filter(b => s.ocultar.includes(b)) : [],
    mostrar_precos: s.mostrar_precos !== false,
    sinal_pct: OPCOES_SINAL.includes(s.sinal_pct) ? s.sinal_pct : SINAL_PADRAO,
    sinal_loja: 'sinal_loja' in s ? (sinalValido(s.sinal_loja) ? s.sinal_loja : null) : s.sinal_pct !== SINAL_PADRAO && OPCOES_SINAL.includes(s.sinal_pct) ? s.sinal_pct : null,
    // null = ainda não escolheu (seguem os destaques do perfil).
    destaque_ids: listaDeIds(s.destaque_ids),
    // null = ainda não arrumou (vale a ordem do catálogo).
    tour_ids: listaDeIds(s.tour_ids),
  };
}

// Loja que nunca foi ao ar e ainda não passou pela etapa da frota: nada aparece
// nela, nem na prévia. Primeiro a agência diz com o que trabalha.
export const emMontagem = (loja) => !loja.active && !loja.frota_conferida;

// O que falta para a loja ir ao ar. O link só é compartilhado com ela pronta.
// `passeios`: quantos ela mostra, entre os próprios e os ligados em Serviços. Quem só
// aluga veículos abre a loja com eles.
export function faltaNaLoja(loja, { foto, capa, passeios = 0, rotas = 0, alugueis = 0 } = {}) {
  const sem = loja.servicos_bloqueados || [];
  // Translado sozinho abre a loja completa; na simples, só a de quem não faz passeios.
  const comRota = !sem.includes('transfer') && (loja.personalizada || sem.includes('tour'));
  const oque = [!sem.includes('tour') && 'passeios', comRota && 'translados'].filter(Boolean).join(' ou ') || 'veículos para alugar';
  return [[loja.whatsapp, 'WhatsApp'], [foto, 'logo'], [passeios > 0 || alugueis > 0 || (comRota && rotas > 0), oque], [loja.bio, 'descrição'], [capa, 'foto de capa']]
    .filter(([ok]) => !ok).map(([, nome]) => nome);
}
export const CONTA_SEM_LOJA = 'A loja só abre em conta de agência. Esta é uma conta de administração: entre com a conta da agência para ligar a loja.';

// Versão pública: sem loja ligada, nada de contato.
export function lojaPublica(raw, coverUrl) {
  const l = lerLoja(raw);
  const cover_url = typeof coverUrl === 'string' && /^https:\/\//.test(coverUrl) ? coverUrl : null;
  const { tour_ids, destaque_ids, sinal_pct, sinal_loja, frota_conferida, servicos_conferidos, servicos_por_escolha, servicos_bloqueados, ...publico } = l; // eslint-disable-line no-unused-vars
  if (!l.active) return { active: false, personalizada: false, nome: l.nome, color: l.color, tag_marca: l.tag_marca, cor_fundo: l.cor_fundo, cover_url, bio: l.bio, city: l.city, instagram: null, whatsapp: null };
  return { ...publico, cover_url };
}

// O que o cartão da loja personalizada mostra além do nome e da foto. Só o que
// já é público no catálogo.
export const detalhesVitrine = (t) => ({
  short_description: t.short_description || null,
  duration_hours:    t.duration_hours ?? null,
  difficulty_level:  t.difficulty_level || null,
  max_people:        t.max_people ?? null,
});
