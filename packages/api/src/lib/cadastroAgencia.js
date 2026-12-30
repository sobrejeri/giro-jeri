// Cadastro de agência por link (turivabrasil.com/operador/cadastro): regras puras.
import crypto from 'crypto';
import { z } from 'zod';
import { secretFor } from './tokenSecret.js';
import { validateBrDoc } from './document.js';
import { validateUsername } from './username.js';
import { PACOTES } from './mensalidade.js';

export const VALE_HORAS = 2;
const b64 = (v) => Buffer.from(v).toString('base64url');
const assinar = (corpo) => crypto.createHmac('sha256', secretFor('agencia-cadastro')).update(corpo).digest('base64url');

// Prova de que o WhatsApp foi confirmado pelo código. Só serve para ver e enviar
// o próprio cadastro: não abre o painel.
export function assinarCadastro(phone, agora = Date.now()) {
  const corpo = b64(JSON.stringify({ p: 'agencia-cadastro', phone, exp: Math.floor(agora / 1000) + VALE_HORAS * 3600 }));
  return `${corpo}.${assinar(corpo)}`;
}
export function lerCadastro(token, agora = Date.now()) {
  const [corpo, sig] = String(token || '').split('.');
  if (!corpo || !sig) return null;
  const certo = assinar(corpo);
  if (sig.length !== certo.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(certo))) return null;
  try {
    const c = JSON.parse(Buffer.from(corpo, 'base64url').toString('utf8'));
    return c.p === 'agencia-cadastro' && c.phone && c.exp > agora / 1000 ? c.phone : null;
  } catch { return null; }
}

const texto = (max) => z.string().trim().max(max).nullish().transform((v) => v || null);
const ARROBA = /^@/;
export const cadastroSchema = z.object({
  agencia:     z.string().trim().min(2, 'Informe o nome da agência.').max(120),
  responsavel: z.string().trim().min(3, 'Informe o nome de quem responde pela agência.').max(120),
  documento:   z.string().transform((v) => v.replace(/\D/g, '')).superRefine((d, c) => {
    const erro = d.length === 11 ? validateBrDoc('cpf', d) : d.length === 14 ? validateBrDoc('cnpj', d) : 'Informe um CNPJ (14 números) ou CPF (11 números).';
    if (erro) c.addIssue({ code: 'custom', message: erro });
  }),
  email:       z.string().trim().toLowerCase().max(200).email('Informe um e-mail válido.'),
  username:    z.string().transform((v) => v.trim().replace(ARROBA, '')).superRefine((v, c) => {
    const { error } = validateUsername(v);
    if (error) c.addIssue({ code: 'custom', message: error.replace('nome de usuário', '@') });
  }).transform((v) => v.toLowerCase()),
  region_ids:  z.array(z.string().uuid()).min(1, 'Escolha pelo menos uma cidade.').max(40).transform((a) => [...new Set(a)]),
  cadastur:    texto(30),
  instagram:   texto(31).transform((v) => (v ? v.replace(ARROBA, '') : null)).refine((v) => !v || /^[a-z0-9._]{1,30}$/i.test(v), 'Informe só o @ do Instagram.'),
  mensagem:    texto(500),
  pacote:      z.enum(Object.keys(PACOTES)).nullish().transform((v) => v || null),
  cooperativa: z.enum(['driver', 'guide', 'outro']).nullish(), // trabalha com uma equipe em fila única
  aceite:      z.literal(true, { errorMap: () => ({ message: 'Aceite os termos para enviar.' }) }),
}).strict();

// O que a própria agência vê do pedido dela.
export const paraAgencia = (c) => c && ({
  status: c.status, agencia: c.agencia, enviado_em: c.enviado_em, motivo: ['correcao', 'recusado'].includes(c.status) ? c.motivo : null,
  ...(c.status === 'correcao' ? { dados: { agencia: c.agencia, responsavel: c.responsavel, documento: c.document_number, email: c.email, username: c.username,
    region_ids: c.region_ids || [], cadastur: c.cadastur, instagram: c.instagram, mensagem: c.mensagem, pacote: c.pacote, cooperativa: c.cooperativa || null } } : {}),
});
export const situacaoDoCadastro = (linhas) => {
  // O pedido em aberto manda; sem ele, vale o mais recente.
  const l = [...(linhas || [])].sort((a, b) => String(b.enviado_em).localeCompare(String(a.enviado_em)));
  return l.find((c) => ['pendente', 'correcao'].includes(c.status)) || l[0] || null;
};
