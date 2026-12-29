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

// CPF: 11 dígitos com os dois dígitos verificadores certos.
export function cpfValido(v) {
  const d = String(v || '').replace(/\D/g, '')
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false
  const dv = (n) => { let s = 0; for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r }
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10])
}
// Passageiros da OS (além do cliente principal): nome e CPF de cada um.
export const passageirosSchema = z.array(z.object({
  nome: z.string().trim().min(2, 'Informe o nome do passageiro').max(120),
  cpf:  z.string().trim().optional().transform(v => (v || '').replace(/\D/g, '') || undefined).refine(v => !v || cpfValido(v), 'CPF de passageiro inválido'),
}).strict()).max(60).optional()

const executorSchema = z.object({
  nome:     z.string().trim().max(120).optional().transform(v => v || null),
  telefone: z.string().trim().max(30).optional().transform(v => (v || '').replace(/[^\d+]/g, '') || null),
  pix:      z.string().trim().max(140).optional().transform(v => v || null),
}).strict()
const repasseSchema = z.object({
  valor: z.coerce.number().min(0).max(1_000_000).transform(v => Math.round(v * 100) / 100),
  pago:  z.boolean().default(false),
  // Como o repasse foi pago: em dinheiro, ele sai da gaveta do caixa.
  forma: z.enum(['pix', 'dinheiro']).optional(),
}).strict()

export const itemSchema = z.object({
  service_id: z.string().uuid().nullable().optional(),
  name:       z.string().trim().min(1).max(200),
  qty:        z.coerce.number().int().min(1).max(500),
  unit_price: dinheiro,
  // Vendido por veículo: `qty` são os veículos, e aqui vai quantas pessoas.
  pessoas:    z.coerce.number().int().min(1).max(500).optional(),
  // OS: veículo/opcional, executor e repasse de cada serviço da cesta.
  veiculo:    z.string().trim().max(120).optional().transform(v => v || undefined),
  opcional:   z.string().trim().max(120).optional().transform(v => v || undefined),
  executor:   executorSchema.optional(),
  repasse:    repasseSchema.optional(),
}).strict().refine(i => !i.repasse || i.repasse.valor <= i.qty * i.unit_price, { message: 'O repasse não pode ser maior que o valor do serviço' });

export const vendaSchema = z.object({
  items:          z.array(itemSchema).min(1, 'Adicione pelo menos um serviço').max(30),
  payment_method: z.enum(FORMAS),
  status:         z.enum(['paid', 'pending']).default('paid'),
  service_date:   dia.nullable().optional(),
  // Dados da OS no nível da venda: horário, embarque e CPF do cliente.
  detalhes:       z.object({
    horario:     z.string().regex(/^\d{2}:\d{2}$/, 'Horário inválido').optional().nullable(),
    embarque:    z.string().trim().max(200).optional().transform(v => v || undefined),
    cliente_cpf: z.string().trim().optional().transform(v => (v || '').replace(/\D/g, '') || undefined)
      .refine(v => !v || cpfValido(v), 'CPF inválido'),
    passageiros: passageirosSchema,
  }).strict().optional(),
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
  cliente_cpf: z.string().trim().optional().transform(v => (v || '').replace(/\D/g, '') || undefined).refine(v => !v || cpfValido(v), 'CPF inválido'),
  passageiros: passageirosSchema,
  executor: z.object({
    nome:     txt(120),
    telefone: z.string().trim().max(30).optional().transform(v => (v || '').replace(/[^\d+]/g, '') || null),
    pix:      txt(140),
  }).strict().optional(),
  repasse: repasseSchema.optional(),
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

// ── Ficha do cliente ───────────────────────────────────────────────────────
// O mesmo número pode ter sido digitado com ou sem +55: compara todas as formas.
export function variantesTelefone(tel) {
  let d = String(tel || '').replace(/\D/g, '');
  if (/^55\d{10,11}$/.test(d)) d = d.slice(2);
  return d.length < 8 ? [] : [d, '55' + d, '+55' + d, '+' + d];
}
// Um telefone pode ser de mais de uma pessoa (pousada, família): além do número,
// o primeiro nome precisa bater. Sem nome, vale só o número.
const primeiroNome = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().split(/\s+/)[0];
export const mesmaPessoa = (a, b) => !primeiroNome(a) || !primeiroNome(b) || primeiroNome(a) === primeiroNome(b);

// Totais das compras do cliente (canceladas e despesas ficam de fora).
export function resumoCliente(movs) {
  const r = { comprado: 0, a_receber: 0, compras: 0, ultima_compra: null };
  for (const m of movs) {
    if (m.status === 'cancelled' || m.kind === 'despesa') continue;
    const v = Math.round(Number(m.total) * 100) || 0;
    if (m.status === 'pending') r.a_receber += v; else r.comprado += v;
    r.compras += 1;
    if (!r.ultima_compra || String(m.created_at) > r.ultima_compra) r.ultima_compra = m.created_at || null;
  }
  return { ...r, comprado: r.comprado / 100, a_receber: r.a_receber / 100 };
}
// Linha do histórico: só o que a ficha mostra.
export const compraDaFicha = (m) => ({
  id: m.id, kind: m.kind, description: m.description, total: Number(m.total), payment_method: m.payment_method, status: m.status,
  code: m.code, created_at: m.created_at, paid_at: m.paid_at, data_servico: m.service_date || m.detalhes?.data_hora?.slice(0, 10) || null,
});

export const totalItens = items => Math.round(items.reduce((s, i) => s + i.qty * i.unit_price, 0) * 100) / 100;

// Código curto do recibo (sem letras que confundem: 0/O, 1/I).
export function codigoRecibo(rand = Math.random) {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return 'PDV-' + Array.from({ length: 6 }, () => A[Math.floor(rand() * A.length)]).join('');
}

// Dia do caixa = turno: vai de 01:00 às 00:59 (Fortaleza, UTC−3), igual ao
// fechamento automático. 01:00 em Fortaleza = 04:00 UTC.
export const HORA_VIRADA_UTC = 4;
export const diaDoTurno = (agora = new Date()) => new Date(agora.getTime() - HORA_VIRADA_UTC * 3600e3).toISOString().slice(0, 10);
export function periodo(tipo, dataISO) {
  const [y, m, d] = dataISO.split('-').map(Number);
  const H = HORA_VIRADA_UTC;
  let ini = new Date(Date.UTC(y, m - 1, d, H)), fim;
  if (tipo === 'mensal') { ini = new Date(Date.UTC(y, m - 1, 1, H)); fim = new Date(Date.UTC(y, m, 1, H)); }
  else if (tipo === 'semanal') { const dow = (ini.getUTCDay() + 6) % 7; ini = new Date(ini.getTime() - dow * 864e5); fim = new Date(ini.getTime() + 7 * 864e5); }
  else fim = new Date(ini.getTime() + 864e5);
  return { inicio: ini.toISOString(), fim: fim.toISOString() };
}

// Fechamento automático do caixa: todo dia às 00:59 (Fortaleza, UTC−3 =
// 03:59 UTC), se não foi fechado antes à mão. Fica sem "contado" (ninguém
// contou a gaveta) e com uma observação.
export const NOTA_FECHAMENTO_AUTO = 'Fechado automaticamente às 00:59 (fim do turno)';
export function ultimoCorte(agora = new Date()) {
  const c = new Date(Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth(), agora.getUTCDate(), 3, 59));
  if (c > agora) c.setUTCDate(c.getUTCDate() - 1);
  return c;
}
// Primeiro corte das 00:59 DEPOIS de um instante. Um caixa esquecido por vários
// dias fecha no turno em que foi usado, e não no corte mais recente.
export function proximoCorte(instante) {
  const c = ultimoCorte(new Date(instante));
  c.setUTCDate(c.getUTCDate() + 1);
  return c;
}
export function corteDoCaixa(caixa, movs = [], agora = new Date()) {
  const usos = [caixa.opened_at, ...movs.map(m => m.paid_at || m.created_at)].filter(Boolean).map(v => new Date(v).getTime());
  const c = proximoCorte(Math.max(...usos)), limite = ultimoCorte(agora);
  return c < limite ? c : limite;
}
export const precisaFecharAuto = (caixa, agora = new Date()) => !!caixa && !caixa.closed_at && new Date(caixa.opened_at) < ultimoCorte(agora);

// Repasses de um movimento: o do lançamento (indice null) ou um por serviço da cesta.
export function repassesDe(m) {
  const l = [];
  const por = (rp, ex, indice, servico) => { const valor = Number(rp?.valor) || 0; if (valor > 0) l.push({ indice, servico, valor, pago: !!rp.pago, forma: rp.forma || null, executor: ex?.nome || null, pix: ex?.pix || null }); };
  if (m.detalhes?.repasse) por(m.detalhes.repasse, m.detalhes.executor, null, m.description);
  (Array.isArray(m.items) ? m.items : []).forEach((i, k) => por(i?.repasse, i?.executor, k, i?.name));
  return l;
}

// Resumo do período: entradas pagas, saídas pagas, saldo e o que está a receber/pagar.
export function resumo(movs) {
  const r = { vendas: 0, gastos: 0, a_receber: 0, a_pagar: 0, repasses: 0, repasses_pendentes: 0, por_forma: { pix: 0, cartao: 0, dinheiro: 0, outro: 0 } };
  for (const m of movs) {
    if (m.status === 'cancelled') continue;
    const v = Number(m.total) || 0;
    const entrada = m.kind !== 'despesa';
    // Repasse não pago só desconta quando a venda foi recebida: antes disso o
    // valor da venda também não entrou, e o líquido ficaria negativo à toa.
    if (entrada) for (const rp of repassesDe(m)) {
      if (rp.pago) r.repasses += rp.valor; else if (m.status === 'paid') r.repasses_pendentes += rp.valor;
    }
    if (m.status === 'pending') { entrada ? (r.a_receber += v) : (r.a_pagar += v); continue; }
    if (entrada) { r.vendas += v; r.por_forma[m.payment_method] = (r.por_forma[m.payment_method] || 0) + v; } else r.gastos += v;
  }
  const c = n => Math.round(n * 100) / 100;
  // Líquido = o que a agência ficou de verdade: vendas − gastos − repasses aos executores.
  return { vendas: c(r.vendas), gastos: c(r.gastos), balanco: c(r.vendas - r.gastos), a_receber: c(r.a_receber), a_pagar: c(r.a_pagar),
    repasses: c(r.repasses), repasses_pendentes: c(r.repasses_pendentes), liquido: c(r.vendas - r.gastos - r.repasses - r.repasses_pendentes),
    por_forma: Object.fromEntries(Object.entries(r.por_forma).map(([k, v]) => [k, c(v)])) };
}

// Dinheiro esperado na gaveta: valor inicial + vendas em dinheiro − despesas em
// dinheiro − repasses pagos com o dinheiro desta gaveta (`comRepasse`: os
// movimentos com repasse pago neste caixa, mesmo que a venda seja de outro turno).
export function esperadoNoCaixa(caixa, movs, comRepasse = []) {
  let v = Number(caixa?.opening_amount) || 0;
  for (const m of movs) {
    if (m.caixa_id !== caixa?.id || m.status !== 'paid' || m.payment_method !== 'dinheiro') continue;
    v += m.kind === 'despesa' ? -Number(m.total) : Number(m.total);
  }
  for (const m of comRepasse) {
    if (m.status === 'cancelled') continue;
    for (const p of m.detalhes?.repasses_pagos || []) if (p.caixa_id === caixa?.id && p.forma === 'dinheiro') v -= Number(p.valor) || 0;
  }
  return Math.round(v * 100) / 100;
}

// Data (e hora) do serviço. No Lançamento ela fica em `detalhes.data_hora`; na
// cesta, em `service_date` + `detalhes.horario`.
function quandoServico(mov) {
  const d = mov.detalhes || {};
  const dataHora = d.data_hora || (mov.service_date ? mov.service_date + (d.horario ? 'T' + d.horario : '') : null);
  return dataHora ? dataHora.slice(0, 10).split('-').reverse().join('/') + (dataHora.length > 10 ? ' às ' + dataHora.slice(11, 16) : '') : null;
}

// Texto do recibo para mandar no WhatsApp.
export function textoRecibo(mov, agencia) {
  const brl = v => 'R$ ' + Number(v).toFixed(2).replace('.', ',');
  const linhas = [`*${agencia}* — Recibo ${mov.code}`, new Date(mov.created_at).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza' })];
  if (mov.customer_name) linhas.push('Cliente: ' + mov.customer_name);
  if (mov.vendedor?.nome) linhas.push('Vendedor: ' + mov.vendedor.nome);
  const quando = quandoServico(mov);
  if (quando) linhas.push('Data do serviço: ' + quando);
  linhas.push('');
  if (Array.isArray(mov.items) && mov.items.length) for (const i of mov.items) linhas.push(`${i.qty}x ${i.name}${i.pessoas ? ` (${[i.veiculo || i.opcional, i.pessoas + (i.pessoas === 1 ? ' pessoa' : ' pessoas')].filter(Boolean).join(', ')})` : ''} — ${brl(i.qty * i.unit_price)}`);
  else if (mov.description) linhas.push(mov.description);
  linhas.push('', `*Total: ${brl(mov.total)}*`, `Pagamento: ${ROTULO_FORMA[mov.payment_method] || mov.payment_method}${mov.status === 'pending' ? ' (a receber)' : ''}`);
  return linhas.join('\n');
}

// OS (ordem de serviço). Para o EXECUTOR vai o repasse e a chave Pix dele
// (e só os serviços dele); para o CLIENTE vai o serviço e o valor, sem repasse.
// O CPF do cliente aparece só na OS do cliente e na impressa (não no executor).
const cpfFmt = (d) => d && d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : d
export function textoOS(mov, agencia, para = 'executor', soExecutor = null) {
  const d = mov.detalhes || {};
  const brl = v => 'R$ ' + Number(v).toFixed(2).replace('.', ',');
  const quando = quandoServico(mov);
  const l = [`*ORDEM DE SERVIÇO* ${mov.code}`, `*${agencia}*`, ''];
  if (mov.vendedor?.nome) l.push('Vendedor: ' + mov.vendedor.nome + (mov.vendedor.phone ? ' · ' + mov.vendedor.phone : ''));
  if (quando) l.push('Data: ' + quando);
  if (d.embarque) l.push('Embarque: ' + d.embarque);
  if (mov.customer_name) l.push('Cliente: ' + mov.customer_name + (para === 'executor' && mov.customer_phone ? ' · ' + mov.customer_phone : ''));
  if (para !== 'executor' && d.cliente_cpf) l.push('CPF: ' + cpfFmt(d.cliente_cpf));
  // Demais passageiros: o executor recebe só os nomes (CPF é dado pessoal).
  if (Array.isArray(d.passageiros) && d.passageiros.length) {
    l.push('', `Passageiros (${d.passageiros.length + (mov.customer_name ? 1 : 0)}):`)
    if (mov.customer_name) l.push('1. ' + mov.customer_name + (para !== 'executor' && d.cliente_cpf ? ' · CPF ' + cpfFmt(d.cliente_cpf) : ''))
    d.passageiros.forEach((p, k) => l.push(`${k + (mov.customer_name ? 2 : 1)}. ${p.nome}` + (para !== 'executor' && p.cpf ? ' · CPF ' + cpfFmt(p.cpf) : '')))
  }
  l.push('');
  const itens = Array.isArray(mov.items) && mov.items.length
    ? mov.items.filter((i, index) => Array.isArray(soExecutor) ? soExecutor.includes(index) : (!soExecutor || (i.executor?.nome || '') === soExecutor))
    : [{ name: mov.description, qty: null, veiculo: d.veiculo, opcional: d.opcional, executor: d.executor, repasse: d.repasse }]
  for (const it of itens) {
    l.push('• ' + (it.qty ? it.qty + 'x ' : '') + (it.name || 'Serviço'))
    if (it.pessoas) l.push('  Pessoas: ' + it.pessoas)
    if (it.veiculo) l.push('  Veículo: ' + it.veiculo + (it.pessoas && it.qty > 1 ? ' (' + it.qty + ')' : ''))
    if (it.opcional) l.push('  Opcional: ' + it.opcional)
    if (it.executor?.nome) l.push('  ' + (para === 'executor' ? 'Executor: ' : 'Motorista/guia: ') + it.executor.nome + (para !== 'executor' && it.executor.telefone ? ' · ' + it.executor.telefone : ''))
    if (para === 'executor') {
      if (it.repasse) l.push(`  Repasse: ${brl(it.repasse.valor)} · ${it.repasse.pago ? 'PAGO' : 'a pagar'}`)
      if (it.executor?.pix) l.push('  Chave Pix: ' + it.executor.pix)
    }
  }
  if (para !== 'executor') l.push('', `Valor: ${brl(mov.total)} · ${mov.status === 'pending' ? 'a pagar' : 'pago (' + (ROTULO_FORMA[mov.payment_method] || mov.payment_method) + ')'}`);
  return l.join('\n');
}

// Executores da venda (um botão de OS para cada um).
export function executoresDe(mov) {
  const lista = Array.isArray(mov.items) && mov.items.length ? mov.items.map(i => i.executor) : [mov.detalhes?.executor]
  const m = new Map()
  for (const [indice, e] of lista.entries()) {
    if (!e?.nome && !e?.telefone) continue
    const telefone = String(e.telefone || '').replace(/\D/g, '')
    // Sem telefone não sabemos se dois nomes iguais são a mesma pessoa.
    // Com telefone, nome e telefone identificam o destinatário da OS.
    const chave = telefone ? JSON.stringify([e.nome || '', telefone]) : 'sem-telefone:' + indice
    const anterior = m.get(chave)
    if (anterior) anterior.indices.push(indice)
    else m.set(chave, { nome: e.nome || null, telefone: e.telefone || null, indices: [indice] })
  }
  return [...m.values()]
}
