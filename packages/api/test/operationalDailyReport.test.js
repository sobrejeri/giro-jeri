import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOperationalDailyReport as build, renderOperationalDailyReport as render }
  from '../src/services/operationalDailyReport.js';
const window = { fromInclusive:'2026-12-06T03:00:00.000Z', toExclusive:'2026-12-07T03:00:00.000Z' };

test('requires a calendar day in Fortaleza using inclusive/exclusive UTC boundaries', () => {
  assert.equal(build(window).date,'2026-12-06');
  assert.throws(() => build({...window, toExclusive:'2026-12-07T03:00:00.001Z'}), RangeError);
  assert.throws(() => build({fromInclusive:'2026-12-06T00:00:00.000Z', toExclusive:'2026-12-07T00:00:00.000Z'}), RangeError);
  assert.throws(() => build({...window, fromInclusive:'2026-02-30T03:00:00.000Z'}), TypeError);
});

test('keeps zero distinct from absent, unknown, and unverified', () => {
  const input = {...window, daily:{quotesSent:0, bookingsAccepted:null}, payments:{localOnlyPaid:4, pending:0}};
  const report = build(input);
  assert.equal(report.daily.quotesSent, 0);
  assert.equal(report.daily.bookingsAccepted,null);
  assert.equal(report.payments.gatewayVerifiedPaid,null);
  assert.match(render(input), /Cotações enviadas: 0/);
  assert.match(render(input), /Confirmados pelo gateway: não apurado/);
  assert.match(render(input), /Marcados como pagos sem verificação: 4/);
});

test('only known fields and counts are included; getters on extra keys are never invoked', () => {
  let calls = 0;
  const input = {...window, source:'fake@example.com', daily:{requestsReceived:7, get unknown(){calls++;return 'private-name'}},
    backlog:{unknown:15,enRoute:3,pendingServices:5,humanReview:2}, verifiedGrossByModalityCents:{parking:99}};
  const out = render(input);
  assert.match(out,/A caminho: 3/);
  assert.match(out,/Serviços pendentes \(distintos\): 5/);
  assert.match(out,/Precisam de intervenção humana: 2/);
  assert.match(out,/Estacionamento: R\$ 0,99/);
  assert.doesNotMatch(out,/unknown|private-name|fake@example/);
  assert.equal(calls,0);
});

test('rejects malformed numeric aggregates without echoing potentially private values', () => {
  for (const n of ['user@example.com', 1.1, -1, Infinity, Number.MAX_SAFE_INTEGER+1, true]) {
    assert.throws(() => build({...window,money:{verifiedGrossCents:n}}), {message:'Agregado inválido'});
  }
});

test('formats cents exactly, never infers a payout or finance coverage from bookings', () => {
  const out = render({...window,money:{verifiedGrossCents:Number.MAX_SAFE_INTEGER,verifiedCommissionCents:0}});
  assert.match(out,/R\$ 90\.071\.992\.547\.409,91/);
  assert.match(out,/Comissão da plataforma sobre pagamentos verificados: R\$ 0,00/);
  assert.match(out,/Repasses efetivados e conciliados: não apurado/);
});
