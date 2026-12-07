import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSupervisedRehearsalDailyReport, createSupervisedRehearsalAuditSource, getClosedFortalezaReportBounds,
} from '../src/services/supervisedRehearsalDailyReport.js';

const now = new Date('2026-12-07T14:00:00.000Z');
const localDate = '2026-12-06';
const fromInclusive = '2026-12-06T03:00:00.000Z';
const toExclusive = '2026-12-07T03:00:00.000Z';
const bounds = { fromInclusive, toExclusive };
const counts = {
  approved_rehearsal: 1, rejected_rehearsal: 0, invalid: 0, paused: 2,
  out_of_scope: 0, stale_revision: 1, duplicate: 3,
};
const closedEvidence = {
  scope: 'private_rehearsal', ...bounds, complete: true, capturedAt: '2026-12-07T14:00:00.000Z', counts,
};
const buildFrom = (result) => buildSupervisedRehearsalDailyReport({
  localDate, now, auditSource: { async readDailyAggregate() { return result; } },
});

test('report window is the previous Fortaleza civil day, not UTC days or a rolling period', () => {
  assert.deepEqual(getClosedFortalezaReportBounds({ localDate, now }), bounds);
  assert.deepEqual(getClosedFortalezaReportBounds({ localDate, now: new Date(toExclusive) }), bounds);
  assert.throws(() => getClosedFortalezaReportBounds({ localDate, now: new Date('2026-12-07T02:59:59.999Z') }), /ainda não terminou/);
  assert.throws(() => getClosedFortalezaReportBounds({ localDate: '2026-02-30', now }), /inválida/);
});

test('exact attested counts produce a marked rehearsal report without operational or financial claims', async () => {
  const result = await buildFrom({ ...closedEvidence, customerName: 'DO_NOT_REPORT', counts: { ...counts, grossCents: 1000000 } });
  assert.equal(result.mode, 'private_rehearsal');
  assert.equal(result.coverage, 'complete');
  assert.deepEqual(result.audit, counts);
  assert.equal(result.summary.daily.bookingsAccepted, null);
  assert.equal(result.summary.daily.quotesSent, null);
  assert.equal(result.summary.daily.customersServed, null);
  assert.equal(result.summary.money.verifiedGrossCents, null);
  assert.equal(result.summary.payments.gatewayVerifiedPaid, null);
  assert.match(result.text, /^HOMOLOGAÇÃO PRIVADA/);
  assert.match(result.text, /Turiva \| Relatório diário de 06\/12\/2026/);
  assert.match(result.text, /Decisões rejeitadas no ensaio: 0/);
  assert.match(result.text, /Faturamento bruto confirmado pelo gateway: não apurado/);
  assert.doesNotMatch(JSON.stringify(result), /DO_NOT_REPORT|1000000/);
});

test('missing, partial, cross-scope, stale, future or malformed evidence never appears as zero', async () => {
  const cases = [
    null, { ...closedEvidence, scope: 'production' }, { ...closedEvidence, complete: false },
    { ...closedEvidence, fromInclusive: '2026-12-06T03:01:00.000Z' },
    { ...closedEvidence, toExclusive: '2026-12-07T02:59:59.999Z' },
    { ...closedEvidence, capturedAt: '2026-12-07T02:59:59.999Z' },
    { ...closedEvidence, capturedAt: '2026-12-07T14:00:00.001Z' },
    { ...closedEvidence, counts: { ...counts, duplicate: undefined } },
    { ...closedEvidence, counts: { ...counts, duplicate: -1 } },
    { ...closedEvidence, counts: { ...counts, duplicate: Number.MAX_SAFE_INTEGER + 1 } },
  ];
  for (const evidence of cases) {
    const result = await buildFrom(evidence);
    assert.equal(result.coverage, 'unknown');
    assert.ok(Object.values(result.audit).every((n) => n === null));
    assert.match(result.text, /cobertura do dia não confirmada/);
    assert.match(result.text, /Tentativas repetidas: não apurado/);
  }
});

test('storage failures preserve unknown and never leak internal errors', async () => {
  const result = await buildSupervisedRehearsalDailyReport({
    localDate, now, auditSource: { async readDailyAggregate() { throw Error('sensitive error metadata'); } },
  });
  assert.equal(result.coverage, 'unknown');
  assert.doesNotMatch(result.text, /sensitive/);
});

test('SQL adapter projects aggregate counts only, bound to one scope and half-open interval', async () => {
  const tenant = '10000000-1000-1000-1000-100000000123';
  const queryCalls = [];
  const db = { async query(query, params) {
    queryCalls.push(params);
    assert.match(query, /^\s*SELECT\b/i);
    assert.match(query, /scope_id = \$1::uuid/);
    assert.match(query, /created_at >= \$2::timestamptz AND created_at < \$3::timestamptz/);
    assert.doesNotMatch(query, /SELECT\s+\*|actor_id|reviewer_id|resource_id/);
    return { rows: [{ captured_at: now, ledger_total: '7', ...Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, String(v)])) }] };
  } };
  const withoutEvidence = createSupervisedRehearsalAuditSource({ db, scopeId: tenant });
  assert.equal(await withoutEvidence.readDailyAggregate(bounds), null);
  const auditSource = createSupervisedRehearsalAuditSource({ db, scopeId: tenant, coverageInterval: bounds });
  const result = await buildSupervisedRehearsalDailyReport({ localDate, now, auditSource });
  assert.deepEqual(queryCalls, [[tenant, fromInclusive, toExclusive]]);
  assert.deepEqual(result.audit, counts);
  assert.doesNotMatch(JSON.stringify(result), /100000000123/);
});

test('unknown ledger outcomes or a nonmatching total cause the source to fail closed', async () => {
  const auditSource = createSupervisedRehearsalAuditSource({
    db: { async query() { return { rows: [{ captured_at: now, ledger_total: 8, ...counts }] }; } },
    scopeId: '10000000-1000-1000-1000-100000000123',
    coverageInterval: bounds,
  });
  const result = await buildSupervisedRehearsalDailyReport({ localDate, now, auditSource });
  assert.equal(result.coverage, 'unknown');
  assert.ok(Object.values(result.audit).every((n) => n === null));
});
