// Vendedores da agência: regras puras (o que ele acessa, comissão, desconto,
// período e resumo). Banco em services/vendedores.js, rotas em routes/vendedores.js.
import { diaDoTurno, periodo, repassesDe } from './pdv.js';

// ── O que o vendedor acessa ────────────────────────────────────────────────
// Lista do que é permitido: rota nova nasce bloqueada. Três jeitos:
//   proprio  → a conta dele mesmo (perfil e notificações);
//   agencia  → trabalha em nome da agência (`req.user` vira a agência);
//   reserva  → igual, mas só na reserva que ele atende.
const ID = '[^/]+', RESERVA = '([^/]+)';
const regras = (modo, lista) => lista.map((r) => ({ modo, re: new RegExp(`^${r}/?$`) }));
const REGRAS = [
  ...regras('proprio', [
    'GET /api/auth/me', 'POST /api/auth/me/photo',
    'GET /api/notifications', 'POST /api/notifications/(read-all|push-subscribe|push-test)',
    `POST /api/notifications/${ID}/read`, `DELETE /api/notifications/${ID}`,
  ]),
  ...regras('agencia', [
    'GET /api/operator/(bookings|executores|mensalidade|minhas-vendas|meus-repasses)',
    'GET /api/regions/catalog',
    'GET /api/operator/fila', 'POST /api/operator/fila/disponivel', `POST /api/operator/fila/recusar/${ID}`,
    `POST /api/operator/bookings/(group/)?${ID}/accept`, `POST /api/operator/legs/${ID}/accept`,
    'GET /api/admin/operational',
    'GET /api/(transfers/quotes|tour-quotes)/pending', 'GET /api/transfers/quotes/history',
    `PATCH /api/(transfers/quotes|tour-quotes)/${ID}/quote`,
    `PATCH /api/transfers/quotes/group/${ID}/quote`,
    'GET /api/bookings/(conversations|controle/sinais)',
    'GET /api/ajuda', 'POST /api/ajuda',
    'GET /api/operator/pdv/(catalogo|opcoes|movimentos|caixa|caixas|clientes)',
    `GET /api/operator/pdv/clientes/${ID}`, `GET /api/operator/pdv/movimentos/${ID}/recibo`,
    'POST /api/operator/pdv/(vendas|vendas-livres|despesas|clientes)', 'POST /api/operator/pdv/caixa/(abrir|fechar)',
    `POST /api/operator/pdv/caixas/${ID}/contagem`, `POST /api/operator/pdv/movimentos/${ID}/repasse-pago`,
    `PATCH /api/operator/pdv/(movimentos|clientes)/${ID}`,
  ]),
  ...regras('reserva', [
    `POST /api/operator/bookings/${RESERVA}/(?:start|confirm|complete)`,
    `GET /api/admin/operational/${RESERVA}/os-pdf`, `POST /api/admin/operational/${RESERVA}/(?:assign|os-link)`,
    `GET /api/bookings/${RESERVA}/(?:messages|controle-sinal)`, `POST /api/bookings/${RESERVA}/(?:messages|controle-sinal)`,
  ]),
];
/** { modo, reserva? } ou null quando a área é só da agência. */
export function acessoVendedor(metodo, url) {
  const alvo = `${metodo === 'HEAD' ? 'GET' : metodo} ${String(url || '').split('?')[0]}`;
  for (const { modo, re } of REGRAS) {
    const m = re.exec(alvo);
    if (m) return modo === 'reserva' ? { modo, reserva: m[1] } : { modo };
  }
  return null;
}
// Desativado: entra para consultar, fechar o próprio caixa e tirar dúvidas. O
// que estava em aberto com ele já voltou para a agência.
const DESATIVADO = [`POST /api/operator/pdv/caixa/fechar`, `POST /api/operator/pdv/caixas/${ID}/contagem`, 'POST /api/ajuda'].map((r) => new RegExp(`^${r}/?$`));
export function desativadoPode(metodo, url) {
  return metodo === 'GET' || metodo === 'HEAD' || DESATIVADO.some((r) => r.test(`${metodo} ${String(url || '').split('?')[0]}`));
}
export const PAUSADO = 'A agência desativou pedidos e vendas para você.';
export const VENDEDOR_BLOQUEADO = 'Seu acesso está bloqueado. Fale com a agência.';
export const SO_DA_AGENCIA = 'Esta área é só da agência.';

// ── Cidades ────────────────────────────────────────────────────────────────
export const CIDADE_FORA = 'Este pedido é de uma cidade que você não atende. Fale com a agência.';
export const VENDA_FORA = 'Este serviço é de uma cidade que você não atende. Fale com a agência.';
/**
 * Onde o vendedor trabalha. Sem escolha: null, em todas as cidades da agência,
 * inclusive as que ela marcar depois. Com escolha: só as que a agência ainda
 * atende. Se não sobrar nenhuma, a lista vazia faz ele não receber nada.
 */
export function cidadesDoVendedor(dele, daAgencia) {
  if (!Array.isArray(dele) || !dele.length) return null;
  const agencia = new Set(daAgencia || []);
  return [...new Set(dele)].filter((id) => agencia.has(id));
}
/** `servicos`: as cidades possíveis de cada serviço do pedido. Ele é aceito inteiro, então todos precisam ser das cidades da pessoa. */
export const atendeCidades = (cidades, servicos) => !cidades
  || (servicos.length > 0 && servicos.every((s) => s.some((id) => cidades.includes(id))));

// Quantos vendedores cada plano permite. Sem plano controlado: sem limite.
export const LIMITE_VENDEDORES = { essencial: 1 };
export const limiteDoPlano = (pacote) => LIMITE_VENDEDORES[pacote] ?? null;

// ── Dinheiro ───────────────────────────────────────────────────────────────
const cent = (v) => Math.round(Number(v || 0) * 100);
const reais = (c) => Math.round(c) / 100;
export const comissaoDe = (valor, pct) => reais(cent(valor) * Number(pct || 0) / 100);

// Menor preço que o vendedor pode cobrar. Sem preço no catálogo ou sem limite: null.
export function precoMinimo(preco, descontoMax) {
  if (!(Number(preco) > 0) || descontoMax === null || descontoMax === undefined) return null;
  return reais(Math.max(0, Math.ceil(cent(preco) * (100 - Number(descontoMax)) / 100 - 1e-6)));
}

// Situação de uma venda para a comissão: 'ganha', 'prevista' ou 'nada'.
// Reserva com sinal só conta quando o serviço termina, porque antes disso o
// cliente ainda deve o resto.
export function situacaoVenda(v) {
  if (v.origem === 'balcao') return v.status === 'paid' ? 'ganha' : v.status === 'pending' ? 'prevista' : 'nada';
  if (v.status_operational === 'cancelled') return 'nada';
  if (v.status_commercial === 'paid') return v.payment_model === 'deposit' && v.status_operational !== 'completed' ? 'prevista' : 'ganha';
  return ['awaiting_payment', 'payment_failed'].includes(v.status_commercial) ? 'prevista' : 'nada';
}

// ── Período ────────────────────────────────────────────────────────────────
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const existe = (d) => DIA.test(d || '') && !Number.isNaN(Date.parse(d + 'T00:00:00Z')) && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d;
/** De e até (dias inteiros, inclusive) → intervalo do caixa (01:00 às 00:59). */
export function lerPeriodo({ de, ate } = {}, hoje = diaDoTurno()) {
  if ((de && !existe(de)) || (ate && !existe(ate))) return { erro: 'Data inválida.' };
  const fim = ate || (de && de > hoje ? de : hoje), ini = de || fim;
  if (ini > fim) return { erro: 'A data inicial precisa ser antes da final.' };
  if ((Date.parse(fim) - Date.parse(ini)) / 864e5 > 366) return { erro: 'Escolha um período de até 1 ano.' };
  return { de: ini, ate: fim, inicio: periodo('diario', ini).inicio, fim: periodo('diario', fim).fim };
}

// ── Resumo do vendedor ─────────────────────────────────────────────────────
// `movs`: lançamentos do Caixa dele; `reservas`: reservas que ele atende, com
// comissao_pct e atendida_em. Só o que caiu no período.
export function resumoVendedor({ movs = [], reservas = [] }) {
  const r = { vendido: 0, vendas: 0, balcao: 0, site: 0, a_receber: 0, pendentes: 0, canceladas: 0, despesas: 0, repasses: 0, comissao: 0, comissao_prevista: 0,
    por_forma: { pix: 0, cartao: 0, dinheiro: 0, outro: 0, site: 0 } };
  const dias = new Map(), noDia = (quando, v) => {
    const d = diaDoTurno(new Date(quando)), x = dias.get(d) || { dia: d, valor: 0, vendas: 0 };
    x.valor += v; x.vendas += 1; dias.set(d, x);
  };
  for (const m of movs) {
    if (m.status === 'cancelled') { if (m.kind !== 'despesa') r.canceladas += 1; continue; }
    const v = cent(m.total);
    if (m.kind === 'despesa') { if (m.status === 'paid') r.despesas += v; continue; }
    for (const rp of repassesDe(m)) r.repasses += cent(rp.valor);
    const c = cent(comissaoDe(m.total, m.comissao_pct));
    if (m.status === 'pending') { r.a_receber += v; r.pendentes += 1; r.comissao_prevista += c; continue; }
    r.vendido += v; r.balcao += v; r.vendas += 1; r.comissao += c;
    r.por_forma[m.payment_method in r.por_forma ? m.payment_method : 'outro'] += v;
    noDia(m.paid_at || m.created_at, v);
  }
  for (const b of reservas) {
    const v = cent(b.total_amount), s = situacaoVenda(b);
    if (s === 'nada') { r.canceladas += 1; continue; }
    const c = cent(comissaoDe(b.total_amount, b.comissao_pct));
    if (s === 'ganha') r.comissao += c; else r.comissao_prevista += c;
    if (b.status_commercial !== 'paid') { r.a_receber += v; r.pendentes += 1; continue; }
    r.vendido += v; r.site += v; r.vendas += 1; r.por_forma.site += v;
    noDia(b.atendida_em, v);
  }
  const dinheiro = ['vendido', 'balcao', 'site', 'a_receber', 'despesas', 'repasses', 'comissao', 'comissao_prevista'];
  for (const k of dinheiro) r[k] = reais(r[k]);
  for (const k of Object.keys(r.por_forma)) r.por_forma[k] = reais(r.por_forma[k]);
  return { ...r, media: r.vendas ? reais(cent(r.vendido) / r.vendas) : 0,
    dias: [...dias.values()].map((d) => ({ ...d, valor: reais(d.valor) })).sort((a, b) => a.dia.localeCompare(b.dia)) };
}

// Soma os resumos da equipe.
export function somarEquipe(lista) {
  const t = { vendido: 0, vendas: 0, a_receber: 0, despesas: 0, repasses: 0, comissao: 0, comissao_prevista: 0, canceladas: 0 };
  for (const x of lista) for (const k of Object.keys(t)) t[k] += ['vendas', 'canceladas'].includes(k) ? x[k] : cent(x[k]);
  for (const k of Object.keys(t)) if (!['vendas', 'canceladas'].includes(k)) t[k] = reais(t[k]);
  return t;
}

// Diferença do caixa: o que a agência recebeu na conferência vale mais do que a
// contagem do vendedor. Sem nenhum dos dois, ninguém contou ainda.
export function diferencaCaixa(c) {
  const contado = c.conferido_valor ?? c.counted_amount;
  return contado === null || contado === undefined || c.expected_amount === null || c.expected_amount === undefined ? null : reais(cent(contado) - cent(c.expected_amount));
}

