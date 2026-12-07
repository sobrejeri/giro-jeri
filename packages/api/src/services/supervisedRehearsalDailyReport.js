import { buildOperationalDailyReport, renderOperationalDailyReport } from './operationalDailyReport.js';

const ZONE = 'America/Fortaleza';
const DAY_MS = 86_400_000;
const dayParts = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const auditLabels = Object.freeze({
  approved_rehearsal: 'Decisões aprovadas no ensaio',
  rejected_rehearsal: 'Decisões rejeitadas no ensaio',
  duplicate: 'Tentativas repetidas',
  stale_revision: 'Tentativas com versão desatualizada',
  paused: 'Tentativas bloqueadas pela pausa',
  out_of_scope: 'Tentativas fora do escopo registradas nesse piloto',
  invalid: 'Tentativas inválidas registradas nesse piloto',
});
const int = new Intl.NumberFormat('pt-BR');
const own = (value, key) => Object.getOwnPropertyDescriptor(value ?? {}, key)?.value;

function instant(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return NaN;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && new Date(ms).toISOString() === value ? ms : NaN;
}

function localParts(ms) {
  return Object.fromEntries(dayParts.formatToParts(ms)
    .filter(({ type }) => type !== 'literal').map(({ type, value }) => [type, value]));
}

function localMidnight(date) {
  const utcGuess = instant(date + 'T00:00:00.000Z');
  if (!Number.isFinite(utcGuess) || !/^[1-9]\d{3}-\d\d-\d\d$/.test(date)) {
    throw new RangeError('Data civil inválida');
  }
  const guess = localParts(utcGuess);
  const representedMs = Date.UTC(+guess.year, +guess.month - 1, +guess.day,
    +guess.hour, +guess.minute, +guess.second);
  const midnight = utcGuess + (utcGuess - representedMs);
  const local = localParts(midnight);
  if (`${local.year}-${local.month}-${local.day}T${local.hour}:${local.minute}:${local.second}` !== `${date}T00:00:00`) {
    throw new RangeError('Meia-noite local indisponível');
  }
  return midnight;
}

/** Select one closed civil day in Fortaleza, never a rolling 24-hour window. */
export function getClosedFortalezaReportBounds({ localDate, now = new Date() } = {}) {
  if (!(now instanceof Date) || !Number.isFinite(+now) || typeof localDate !== 'string') {
    throw new TypeError('Informe a data local e o relógio de referência');
  }
  const start = localMidnight(localDate);
  const nextDay = new Date(Date.parse(localDate + 'T00:00:00.000Z') + DAY_MS).toISOString().slice(0, 10);
  const end = localMidnight(nextDay);
  if (end - start !== DAY_MS) throw new RangeError('Duração fora do formato do relatório diário');
  if (+now < end) throw new RangeError('O dia local ainda não terminou');
  return Object.freeze({
    fromInclusive: new Date(start).toISOString(),
    toExclusive: new Date(end).toISOString(),
  });
}

function projectAudit(evidence, bounds, cutoffMs) {
  const unknown = () => Object.fromEntries(Object.keys(auditLabels).map((key) => [key, null]));
  const observed = instant(own(evidence, 'capturedAt'));
  if (own(evidence, 'scope') !== 'private_rehearsal'
      || own(evidence, 'complete') !== true
      || own(evidence, 'fromInclusive') !== bounds.fromInclusive
      || own(evidence, 'toExclusive') !== bounds.toExclusive
      || !Number.isFinite(observed) || observed < instant(bounds.toExclusive) || observed > cutoffMs) {
    return unknown();
  }
  const counts = own(evidence, 'counts');
  const projected = Object.fromEntries(Object.keys(auditLabels).map((key) => [key, own(counts, key)]));
  // A partial or malformed census is not evidence that an omitted outcome was zero.
  if (!Object.values(projected).every((n) => Number.isSafeInteger(n) && n >= 0)) return unknown();
  return projected;
}

/**
 * auditSource is a trusted, scope-bound server dependency, not client input.
 * Its attestation must represent full retained ledger coverage for the exact
 * day. This helper intentionally sends nothing, authorizes nothing, and does
 * not reinterpret review decisions as operational or financial activity.
 */
export async function buildSupervisedRehearsalDailyReport({ localDate, now, auditSource } = {}) {
  const cutoffMs = now === undefined ? null : +now;
  const bounds = getClosedFortalezaReportBounds({ localDate, now: now ?? new Date() });
  if (typeof auditSource?.readDailyAggregate !== 'function') {
    throw new TypeError('Fonte de auditoria de ensaio obrigatória');
  }

  let audit;
  try {
    const evidence = await auditSource.readDailyAggregate(bounds);
    audit = projectAudit(evidence, bounds, cutoffMs ?? Date.now());
  } catch {
    // Unavailable storage is unknown, not a zero-activity day.
    audit = projectAudit(null, bounds, cutoffMs ?? Date.now());
  }
  const coverage = Object.values(audit).every((n) => n !== null) ? 'complete' : 'unknown';
  const summary = buildOperationalDailyReport(bounds);
  const text = [
    'HOMOLOGAÇÃO PRIVADA | Este relatório não representa a operação comercial.',
    renderOperationalDailyReport(bounds),
    '',
    coverage === 'complete' ? 'Auditoria do ensaio supervisionado' : 'Auditoria do ensaio: cobertura do dia não confirmada',
    ...Object.entries(auditLabels).map(([key, label]) => `${label}: ${audit[key] === null ? 'não apurado' : int.format(audit[key])}`),
  ].join('\n');
  return { mode: 'private_rehearsal', coverage, audit, summary, text };
}

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const SCOPED_CENSUS = `
  SELECT pg_catalog.statement_timestamp() AS captured_at,
    count(*) FILTER (WHERE outcome = 'approved_rehearsal') AS approved_rehearsal,
    count(*) FILTER (WHERE outcome = 'rejected_rehearsal') AS rejected_rehearsal,
    count(*) FILTER (WHERE outcome = 'duplicate') AS duplicate,
    count(*) FILTER (WHERE outcome = 'stale_revision') AS stale_revision,
    count(*) FILTER (WHERE outcome = 'paused') AS paused,
    count(*) FILTER (WHERE outcome = 'out_of_scope') AS out_of_scope,
    count(*) FILTER (WHERE outcome = 'invalid') AS invalid,
    count(*) AS ledger_total
  FROM turiva_operator_guard.supervised_attempts
  WHERE scope_id = $1::uuid
    AND created_at >= $2::timestamptz AND created_at < $3::timestamptz
`;

function dbCount(value) {
  if (typeof value === 'string' && /^(0|[1-9][0-9]*)$/.test(value)) value = Number(value);
  if (typeof value === 'bigint' && value <= BigInt(Number.MAX_SAFE_INTEGER)) value = Number(value);
  return Number.isSafeInteger(value) && value >= 0 ? value : NaN;
}

/**
 * Read-only adapter for a runner's private rehearsal DB connection.
 * coverageInterval is independently known from the test/pilot runner. It MUST
 * represent a sealed ledger interval, not process uptime, current time, or the
 * existence of the ledger tables. Unknown coverage means no query or zero.
 * The live Supabase service role is not granted direct ledger-table access.
 */
export function createSupervisedRehearsalAuditSource({ db, scopeId, coverageInterval } = {}) {
  if (typeof db?.query !== 'function' || typeof scopeId !== 'string' || !UUID.test(scopeId)) {
    throw new TypeError('Banco privado e escopo de ensaio obrigatórios');
  }
  const first = instant(own(coverageInterval, 'fromInclusive'));
  const last = instant(own(coverageInterval, 'toExclusive'));
  return Object.freeze({
    async readDailyAggregate(bounds) {
      const from = instant(own(bounds, 'fromInclusive'));
      const to = instant(own(bounds, 'toExclusive'));
      if (!Number.isFinite(first) || !Number.isFinite(last) || !Number.isFinite(from) || !Number.isFinite(to)
          || !(first <= from && from < to && to <= last)) return null;
      const { rows } = await db.query(SCOPED_CENSUS, [scopeId, bounds.fromInclusive, bounds.toExclusive]);
      if (!Array.isArray(rows) || rows.length !== 1) return null;
      const [row] = rows;
      const when = own(row, 'captured_at');
      const capturedAt = when instanceof Date ? when.toISOString()
        : typeof when === 'string' && Number.isFinite(Date.parse(when)) ? new Date(when).toISOString() : null;
      const counts = Object.fromEntries(Object.keys(auditLabels).map((key) => [key, dbCount(own(row, key))]));
      const all = dbCount(own(row, 'ledger_total'));
      const sum = Object.values(counts).reduce((a, b) => a + b, 0);
      if (!Number.isSafeInteger(all) || !Number.isSafeInteger(sum) || all !== sum) return null;
      return { scope: 'private_rehearsal', ...bounds, complete: true, capturedAt, counts };
    },
  });
}
