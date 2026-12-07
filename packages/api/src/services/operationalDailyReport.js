// Inputs come from an internal read-only aggregate, never from a client or webhook.
const ZONE = 'America/Fortaleza';
const DAY = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const HOUR = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const DAILY = {
  requestsReceived: 'Solicitações recebidas', bookingsAccepted: 'Reservas aceitas',
  quotesSent: 'Cotações enviadas', servicesCompleted: 'Serviços concluídos',
  customersServed: 'Clientes atendidos (distintos)', incidents: 'Ocorrências registradas',
  issuesIdentified: 'Problemas identificados',
};
const BACKLOG = {
  awaitingAcceptance: 'Aguardando aceite', awaitingPayment: 'Aguardando pagamento',
  confirmed: 'Confirmado', awaitingDispatch: 'Aguardando despacho', dispatched: 'Despachado',
  enRoute: 'A caminho', inProgress: 'Em andamento', pendingServices: 'Serviços pendentes (distintos)', humanReview: 'Precisam de intervenção humana',
};
const MONEY = {
  verifiedGrossCents: 'Faturamento bruto confirmado pelo gateway',
  verifiedCommissionCents: 'Comissão da plataforma sobre pagamentos verificados',
  verifiedPayoutCents: 'Repasses efetivados e conciliados',
  pendingPayoutCents: 'Repasses pendentes registrados',
};
const PAYMENTS = {
  gatewayVerifiedPaid: 'Confirmados pelo gateway', localOnlyPaid: 'Marcados como pagos sem verificação',
  pending: 'Pendentes registrados', reversed: 'Revertidos e verificados no gateway',
};
const MODALITIES = {
  privateTour: 'Passeio privativo', sharedTour: 'Passeio compartilhado',
  customTour: 'Passeio personalizado', transfer: 'Transfer', combo: 'Combo', parking: 'Estacionamento',
};
const value = (obj, key) => Object.getOwnPropertyDescriptor(obj ?? {}, key)?.value;
const counts = (obj, keys) => Object.fromEntries(Object.keys(keys).map((key) => {
  const count = value(obj, key);
  if (count == null) return [key, null];
  if (!Number.isSafeInteger(count) || count < 0) throw new TypeError('Agregado inválido');
  return [key, count === 0 ? 0 : count];
}));
function instant(input) {
  if (typeof input !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(input)) throw new TypeError('Data inválida');
  const result = new Date(input);
  if (!Number.isFinite(+result) || result.toISOString() !== input) throw new TypeError('Data inválida');
  return result;
}
export function buildOperationalDailyReport(aggregate) {
  const start = instant(value(aggregate, 'fromInclusive'));
  const end = instant(value(aggregate, 'toExclusive'));
  const next = new Date(+start + 86_400_000);
  if (+end !== +next || HOUR.format(start) !== '00:00:00' || HOUR.format(end) !== '00:00:00'
    || !value(aggregate, 'fromInclusive').endsWith('.000Z')) throw new RangeError('Informe um dia completo de Fortaleza');
  const parts = Object.fromEntries(DAY.formatToParts(start).map(({ type, value }) => [type, value]));
  return {
    date: parts.year + '-' + parts.month + '-' + parts.day, timeZone: ZONE,
    fromInclusive: start.toISOString(), toExclusive: end.toISOString(),
    daily: counts(value(aggregate, 'daily'), DAILY),
    backlog: counts(value(aggregate, 'backlog'), BACKLOG),
    payments: counts(value(aggregate, 'payments'), PAYMENTS),
    money: counts(value(aggregate, 'money'), MONEY),
    verifiedGrossByModalityCents: counts(value(aggregate, 'verifiedGrossByModalityCents'), MODALITIES),
  };
}
const formattedInt = new Intl.NumberFormat('pt-BR');
const display = (n, money) => {
  if (n === null) return 'não apurado';
  if (!money) return formattedInt.format(n);
  const cents = BigInt(n);
  return 'R$ ' + formattedInt.format(cents / 100n) + ',' + String(cents % 100n).padStart(2, '0');
};
const section = (title, values, labels, money = false) => [
  '', title, ...Object.entries(labels).map(([key, label]) => label + ': ' + display(values[key], money)),
];
export function renderOperationalDailyReport(aggregate) {
  const report = buildOperationalDailyReport(aggregate);
  const [year, month, day] = report.date.split('-');
  return [
    'Turiva | Relatório diário de ' + day + '/' + month + '/' + year + ' (Fortaleza)',
    ...section('Movimento do dia', report.daily, DAILY),
    ...section('Fila ao fim do dia (categorias podem se sobrepor)', report.backlog, BACKLOG),
    ...section('Pagamentos (status ao fim do dia para pagamentos originados no período)', report.payments, PAYMENTS),
    ...section('Valores apurados', report.money, MONEY, true),
    ...section('Faturamento verificado por modalidade', report.verifiedGrossByModalityCents, MODALITIES, true),
  ].join('\n');
}
