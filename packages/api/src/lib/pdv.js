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

// Detalhes do lançamento (OS): serviço do catálogo, veículo/opcional, executor e repasse.
const txt = (max) => z.string().trim().max(max).optional().transform(v => v || null)
export const detalhesSchema = z.object({
  service_id: z.string().uuid().nullable().optional(),
  veiculo:    txt(120),
  opcional:   txt(120),
  data_hora:  z.string().trim().regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/, 'Data inválida').optional().nullable(),
  embarque:   txt(200),
  executor: z.object({
    nome:     txt(120),
    telefone: z.string().trim().max(30).optional().transform(v => (v || '').replace(/[^\d+]/g, '') || null),
    pix:      txt(140),
  }).strict().optional(),
  repasse: z.object({
    valor: z.coerce.number().min(0).max(1_000_000).transform(v => Math.round(v * 100) / 100),
    pago:  z.boolean().default(false),
  }).strict().optional(),
}).strict()

export const vendaLivreSchema = z.object({
  description:    z.string().trim().min(2, 'Descreva a venda').max(300),
  total:          dinheiro,
  payment_method: z.enum(FORMAS),
  status:         z.enum(['paid', 'pending']).default('paid'),
  detalhes:       detalhesSchema.optional(),
  ...cliente,
}).strict().refine(v => !v.detalhes?.repasse || v.detalhes.repasse.valor <= v.total, { message: 'O repasse não pode ser maior que o valor da venda', path: ['detalhes'] });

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
  const r = { vendas: 0, gastos: 0, a_receber: 0, a_pagar: 0, repasses: 0, repasses_pendentes: 0, por_forma: { pix: 0, cartao: 0, dinheiro: 0, outro: 0 } };
  for (const m of movs) {
    if (m.status === 'cancelled') continue;
    const v = Number(m.total) || 0;
    const entrada = m.kind !== 'despesa';
    const rp = Number(m.detalhes?.repasse?.valor) || 0;
    if (entrada && rp) { if (m.detalhes.repasse.pago) r.repasses += rp; else r.repasses_pendentes += rp; }
    if (m.status === 'pending') { entrada ? (r.a_receber += v) : (r.a_pagar += v); continue; }
    if (entrada) { r.vendas += v; r.por_forma[m.payment_method] = (r.por_forma[m.payment_method] || 0) + v; } else r.gastos += v;
  }
  const c = n => Math.round(n * 100) / 100;
  // Líquido = o que a agência ficou de verdade: vendas − gastos − repasses aos executores.
  return { vendas: c(r.vendas), gastos: c(r.gastos), balanco: c(r.vendas - r.gastos), a_receber: c(r.a_receber), a_pagar: c(r.a_pagar),
    repasses: c(r.repasses), repasses_pendentes: c(r.repasses_pendentes), liquido: c(r.vendas - r.gastos - r.repasses - r.repasses_pendentes),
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

// OS (ordem de serviço) do lançamento. Para o EXECUTOR vai o repasse e a chave
// Pix dele; para o CLIENTE, não (ele vê só o serviço e o que pagou).
export function textoOS(mov, agencia, para = 'executor') {
  const d = mov.detalhes || {};
  const brl = v => 'R$ ' + Number(v).toFixed(2).replace('.', ',');
  const quando = d.data_hora ? d.data_hora.slice(0, 10).split('-').reverse().join('/') + (d.data_hora.length > 10 ? ' às ' + d.data_hora.slice(11, 16) : '') : null;
  const l = [`*ORDEM DE SERVIÇO* ${mov.code}`, `*${agencia}*`, ''];
  l.push('Serviço: ' + (mov.description || (mov.items || []).map(i => i.name).join(', ')));
  if (quando) l.push('Data: ' + quando);
  if (d.embarque) l.push('Embarque: ' + d.embarque);
  if (d.veiculo) l.push('Veículo: ' + d.veiculo);
  if (d.opcional) l.push('Opcional: ' + d.opcional);
  if (mov.customer_name) l.push('Cliente: ' + mov.customer_name + (para === 'executor' && mov.customer_phone ? ' · ' + mov.customer_phone : ''));
  if (d.executor?.nome) l.push((para === 'executor' ? 'Executor: ' : 'Motorista/guia: ') + d.executor.nome + (para === 'cliente' && d.executor.telefone ? ' · ' + d.executor.telefone : ''));
  l.push('');
  if (para === 'executor') {
    if (d.repasse) l.push(`Repasse: ${brl(d.repasse.valor)} · ${d.repasse.pago ? 'PAGO' : 'a pagar'}`);
    if (d.executor?.pix) l.push('Chave Pix: ' + d.executor.pix);
  } else {
    l.push(`Valor: ${brl(mov.total)} · ${mov.status === 'pending' ? 'a pagar' : 'pago (' + (ROTULO_FORMA[mov.payment_method] || mov.payment_method) + ')'}`);
  }
  return l.join('\n');
}
