// PDV da agência: regras puras (validação, totais, período, caixa). As rotas
// ficam em routes/pdv.js. É controle da agência: não cobra o cliente.
import { z } from 'zod';

export const FORMAS = ['pix', 'cartao', 'dinheiro', 'outro'];
export const ROTULO_FORMA = { pix: 'Pix', cartao: 'Cartão', dinheiro: 'Dinheiro', outro: 'Outro' };

const dinheiro = z.coerce.number().positive('Informe um valor maior que zero').max(1_000_000).transform(v => Math.round(v * 100) / 100);
const dia = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida');
const cliente = {
  cliente_id:     z.string().uuid().nullable().optional(),
  customer_name:  z.string().trim().max(200).optional().transform(v => v || null),
  customer_phone: z.string().trim().max(30).optional().transform(v => (v || '').replace(/[^\d+]/g, '') || null),
};

export const itemSchema = z.object({
  service_id: z.string().uuid().nullable().optional(),
  name:       z.string().trim().min(1).max(200),
  qty:        z.coerce.number().int().min(1).max(500),
  unit_price: dinheiro,
}).strict();

export const vendaSchema = z.object({
  items:          z.array(itemSchema).min(1, 'Adicione pelo menos um serviço').max(30),
  payment_method: z.enum(FORMAS),
  status:         z.enum(['paid', 'pending']).default('paid'),
  service_date:   dia.nullable().optional(),
  ...cliente,
}).strict();

export const vendaLivreSchema = z.object({
  description:    z.string().trim().min(2, 'Descreva a venda').max(300),
  total:          dinheiro,
  payment_method: z.enum(FORMAS),
  status:         z.enum(['paid', 'pending']).default('paid'),
  ...cliente,
}).strict();

export const despesaSchema = z.object({
  description:    z.string().trim().min(2, 'Descreva a despesa').max(300),
  total:          dinheiro,
  payment_method: z.enum(FORMAS),
  status:         z.enum(['paid', 'pending']).default('paid'),
}).strict();

export const clienteSchema = z.object({
  name:  z.string().trim().min(2, 'Informe o nome').max(200),
  phone: z.string().trim().max(30).optional().transform(v => (v || '').replace(/[^\d+]/g, '') || null),
  notes: z.string().trim().max(1000).optional().transform(v => v || null),
}).strict();

export const totalItens = items => Math.round(items.reduce((s, i) => s + i.qty * i.unit_price, 0) * 100) / 100;

// Código curto do recibo (sem letras que confundem: 0/O, 1/I).
export function codigoRecibo(rand = Math.random) {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return 'PDV-' + Array.from({ length: 6 }, () => A[Math.floor(rand() * A.length)]).join('');
}

// Período no fuso de Fortaleza (UTC-3, sem horário de verão).
export function periodo(tipo, dataISO) {
  const [y, m, d] = dataISO.split('-').map(Number);
  let ini = new Date(Date.UTC(y, m - 1, d, 3)), fim;
  if (tipo === 'mensal') { ini = new Date(Date.UTC(y, m - 1, 1, 3)); fim = new Date(Date.UTC(y, m, 1, 3)); }
  else if (tipo === 'semanal') { const dow = (ini.getUTCDay() + 6) % 7; ini = new Date(ini.getTime() - dow * 864e5); fim = new Date(ini.getTime() + 7 * 864e5); }
  else fim = new Date(ini.getTime() + 864e5);
  return { inicio: ini.toISOString(), fim: fim.toISOString() };
}

// Resumo do período: entradas pagas, saídas pagas, saldo e o que está a receber/pagar.
export function resumo(movs) {
  const r = { vendas: 0, gastos: 0, a_receber: 0, a_pagar: 0, por_forma: { pix: 0, cartao: 0, dinheiro: 0, outro: 0 } };
  for (const m of movs) {
    if (m.status === 'cancelled') continue;
    const v = Number(m.total) || 0;
    const entrada = m.kind !== 'despesa';
    if (m.status === 'pending') { entrada ? (r.a_receber += v) : (r.a_pagar += v); continue; }
    if (entrada) { r.vendas += v; r.por_forma[m.payment_method] = (r.por_forma[m.payment_method] || 0) + v; } else r.gastos += v;
  }
  const c = n => Math.round(n * 100) / 100;
  return { vendas: c(r.vendas), gastos: c(r.gastos), balanco: c(r.vendas - r.gastos), a_receber: c(r.a_receber), a_pagar: c(r.a_pagar),
    por_forma: Object.fromEntries(Object.entries(r.por_forma).map(([k, v]) => [k, c(v)])) };
}

// Dinheiro esperado na gaveta: valor inicial + vendas em dinheiro − despesas em dinheiro (pagas, do caixa).
export function esperadoNoCaixa(caixa, movs) {
  let v = Number(caixa?.opening_amount) || 0;
  for (const m of movs) {
    if (m.caixa_id !== caixa?.id || m.status !== 'paid' || m.payment_method !== 'dinheiro') continue;
    v += m.kind === 'despesa' ? -Number(m.total) : Number(m.total);
  }
  return Math.round(v * 100) / 100;
}

// Texto do recibo para mandar no WhatsApp.
export function textoRecibo(mov, agencia) {
  const brl = v => 'R$ ' + Number(v).toFixed(2).replace('.', ',');
  const linhas = [`*${agencia}* — Recibo ${mov.code}`, new Date(mov.created_at).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza' })];
  if (mov.customer_name) linhas.push('Cliente: ' + mov.customer_name);
  if (mov.service_date) linhas.push('Data do passeio: ' + mov.service_date.split('-').reverse().join('/'));
  linhas.push('');
  if (Array.isArray(mov.items) && mov.items.length) for (const i of mov.items) linhas.push(`${i.qty}x ${i.name} — ${brl(i.qty * i.unit_price)}`);
  else if (mov.description) linhas.push(mov.description);
  linhas.push('', `*Total: ${brl(mov.total)}*`, `Pagamento: ${ROTULO_FORMA[mov.payment_method] || mov.payment_method}${mov.status === 'pending' ? ' (a receber)' : ''}`);
  return linhas.join('\n');
}
