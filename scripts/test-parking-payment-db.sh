#!/usr/bin/env bash
# Real parking RPC fixture with a fresh throwaway socket. Never accepts a DSN.
set -euo pipefail
unset PGHOST PGHOSTADDR PGDATABASE PGPORT PGUSER PGSERVICE PGSERVICEFILE PGOPTIONS
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PG_BIN="${PG_BIN:-$(dirname "$(command -v pg_ctl)")}"
D="$(mktemp -d)"; PORT=55839
trap '"$PG_BIN/pg_ctl" -D "$D/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
"$PG_BIN/initdb" -D "$D/data" -U postgres --auth=trust >/dev/null
"$PG_BIN/pg_ctl" -D "$D/data" -l "$D/server.log" -o "-p $PORT -c listen_addresses=127.0.0.1 -c unix_socket_directories=''" -w start >/dev/null
Q=("$PG_BIN/psql" -X -h 127.0.0.1 -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -qAt)
"${Q[@]}" -d postgres -c 'create database turiva_park_pay_fixture_local'
DB=("${Q[@]}" -d turiva_park_pay_fixture_local)
"${DB[@]}" -c 'set turiva_parking.fixture=on' -f "$ROOT/supabase/tests/parking-payment/seed.sql"
for m in 107_parking_foundation 108_parking_accept_fn 109_parking_payment 120_parking_capacity_by_vehicle; do
  "${DB[@]}" -f "$ROOT/supabase/migrations/$m.sql"
done
"${DB[@]}" -f "$ROOT/supabase/tests/parking-payment/cases.sql"
FN="$ROOT/supabase/migrations/143_parking_confirm_capacity_by_vehicle.sql"
[ "${PARKING_TEST_OLD_BASELINE:-0}" = 1 ] || "${DB[@]}" -f "$FN"
"${DB[@]}" -f "$ROOT/supabase/migrations/144_parking_request_replay.sql"
"${DB[@]}" -f "$ROOT/supabase/tests/parking-payment/request-key.sql"
actorA=10000000-0000-4000-8000-000000000001
actorB=10000000-0000-4000-8000-000000000002
rid() { printf '10000000-0000-4000-8000-0000000000%s' "$1"; }
test "$("${DB[@]}" -c "select parking_accept_reservation('$(rid 01)','$actorB',false)->>'error'")" = forbidden
test "$("${DB[@]}" -c "select parking_accept_reservation('$(rid 03)','$actorB',false)->>'ok'")" = true
test "$("${DB[@]}" -c "select parking_confirm_payment('$(rid 04)')->>'error'")" = no_capacity || { echo 'FAIL: expired moto hold ignored vehicle-specific capacity' >&2; exit 1; }
test "$("${DB[@]}" -c "select parking_confirm_payment('$(rid 05)')->>'error'")" = no_capacity
test "$("${DB[@]}" -c "select count(*) from parking_reservations where code in ('PKTEST-04','PKTEST-05') and payment_status='paid'")" = 0
# Two clients compete for the last moto spot in the same unit.
for i in 01 02; do
  "${DB[@]}" -c "select parking_accept_reservation('$(rid "$i")','$actorA',false)" >"$D/accept-$i" &
  if [ "$i" = 01 ]; then a=$!; else b=$!; fi
done
wait "$a"; wait "$b"
test "$(grep -h -c '"ok": true' "$D"/accept-* | awk '{s+=$1} END {print s}')" = 1
grep -qh 'no_capacity' "$D"/accept-*
# First hold a unit lock so both confirmation requests are observed waiting.
test "$("${DB[@]}" -c "select parking_accept_reservation('$(rid 06)','$actorA',false)->>'ok'")" = true
PGAPPNAME=turiva_hold "${DB[@]}" -c "begin; select pg_advisory_xact_lock(hashtext('$(rid a1)')); select pg_sleep(6); commit;" >"$D/gate" &
gate=$!
wait_for() {
  for _ in $(seq 1 100); do
    if [ "$("${DB[@]}" -c "$1")" = "$2" ]; then return 0; fi
    sleep .05
  done
  echo 'FAIL: PostgreSQL did not report the expected lock state' >&2
  return 1
}
wait_for "select count(*) from pg_stat_activity where application_name='turiva_hold' and wait_event='PgSleep'" 1
for i in 1 2; do
  PGAPPNAME=turiva_confirm "${DB[@]}" -c "select parking_confirm_payment('$(rid 06)')" >"$D/pay-$i" &
  if [ "$i" = 1 ]; then a=$!; else b=$!; fi
done
wait_for "select count(*) from pg_stat_activity where application_name='turiva_confirm' and wait_event='advisory'" 2
wait "$gate"; wait "$a"; wait "$b"
test "$(grep -h -c '"already": true' "$D"/pay-* | awk '{s+=$1} END {print s}')" = 1
test "$(grep -h -c '"ok": true' "$D"/pay-* | awk '{s+=$1} END {print s}')" = 2
test "$("${DB[@]}" -c "select count(*) from parking_capacity_blocks where reservation_id='$(rid 06)' and status='active' and kind='confirmed'")" = 1
echo 'PASS: actual parking RPCs enforce partner/unit isolation, last spot, type-specific expiry, shared fallback and repeat confirmation'

"${DB[@]}" -f "$ROOT/supabase/tests/parking-payment/initial-charge.sql"
buyer="$(rid 03)"
# Card and Pix contend on the same reservation row. Only the winner opens a charge.
for method in pagarme mercadopago; do
  "${DB[@]}" -c "select parking_claim_initial_payment('$(rid 07)','$buyer','$method',35)->>'result'" >"$D/claim-$method" &
  if [ "$method" = pagarme ]; then a=$!; else b=$!; fi
done
wait "$a"; wait "$b"
test "$(cat "$D"/claim-* | sort | tr '\n' ' ')" = 'claimed pending '
test "$("${DB[@]}" -c "select count(*) from parking_payments where reservation_id='$(rid 07)'")" = 1
"${DB[@]}" -c "update parking_payments set status='failed' where reservation_id='$(rid 07)'"
test "$("${DB[@]}" -c "select parking_claim_initial_payment('$(rid 07)','$buyer','pagarme',35)->>'result'")" = claimed
"${DB[@]}" -c "update parking_payments set status='approved' where reservation_id='$(rid 07)' and status='pending'"
test "$("${DB[@]}" -c "select parking_claim_initial_payment('$(rid 07)','$buyer','mercadopago',35)->>'result'")" = review
echo 'PASS: initial charge contention is serialized across payment methods; owner, legacy pending and approved receipts are respected'
"${DB[@]}" -f "$ROOT/supabase/tests/parking-payment/gate-lifecycle.sql"
echo 'PASS: actual PostgreSQL gate requires payment, respects unit, and honors one-time and expiring PINs'

# Separately rehearse installation from a blank database. Never use a
# production dump or run the general migration directory wholesale.
"${Q[@]}" -d postgres -c 'create database turiva_park_pay_fixture_bootstrap'
CLEAN=("${Q[@]}" -d turiva_park_pay_fixture_bootstrap)
"${CLEAN[@]}" -c 'set turiva_parking.fixture=on' -f "$ROOT/supabase/tests/parking-payment/seed.sql"
for m in 107_parking_foundation 108_parking_accept_fn 109_parking_payment \
  110_parking_entry_withdrawal 111_parking_reviews 112_parking_extension \
  113_parking_refund 115_parking_walkin 116_parking_change_requests \
  117_parking_address 118_parking_overstay_fee 119_parking_stay_withdrawal_pin \
  120_parking_capacity_by_vehicle 121_parking_season_rules 143_parking_confirm_capacity_by_vehicle \
  144_parking_request_replay 145_parking_initial_payment_claim 146_parking_withdrawal_disambiguate; do
  "${CLEAN[@]}" -f "$ROOT/supabase/migrations/$m.sql"
done
"${CLEAN[@]}" -c 'set turiva_parking.fixture=on' -f "$ROOT/supabase/tests/parking-payment/bootstrap.sql"
echo 'PASS: blank parking schema boots with two synthetic lots and an isolated R$1 payment claim'

"${CLEAN[@]}" -f "$ROOT/supabase/migrations/147_parking_private_pix_claim.sql"
"${CLEAN[@]}" -c 'set turiva_parking.fixture=on' -f "$ROOT/supabase/tests/parking-payment/private-pix-claim.sql"
# Separate connections race even with two individually valid reservations.
for i in 11 12; do
  "${CLEAN[@]}" -c "select parking_claim_private_pix('30000000-0000-4000-8000-0000000000$i','30000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-0000000000b1','30000000-0000-4000-8000-000000000001','123456')->>'result'" >"$D/pilot-$i" &
  if [ "$i" = 11 ]; then a=$!; else b=$!; fi
done
wait "$a"; wait "$b"
test "$(cat "$D"/pilot-* | sort | tr '\n' ' ')" = 'already_claimed claimed '
test "$("${CLEAN[@]}" -c "select count(*) from parking_private_pix_pilot where amount_cents=100 and currency='BRL' and idempotency_key is not null")" = 1
test "$("${CLEAN[@]}" -c 'select count(*) from parking_payments')" = 0
test "$("${CLEAN[@]}" -c "select count(*) from parking_reservations where payment_status<>'none'")" = 0
echo 'PASS: private pilot accepts one claim for R$1 and cannot mark any reservation paid'
"${CLEAN[@]}" -f "$ROOT/supabase/migrations/148_parking_private_pix_receipt.sql"
"${CLEAN[@]}" -f "$ROOT/supabase/tests/parking-payment/private-pix-receipt.sql"
echo 'PASS: private pilot receipt is bound to the original claim, and cannot be replaced'
"${CLEAN[@]}" -f "$ROOT/supabase/migrations/149_parking_private_pix_confirm.sql"
"${CLEAN[@]}" -f "$ROOT/supabase/tests/parking-payment/private-pix-confirm.sql"
echo 'PASS: verified private Pix confirms the claimed fixture only, without operational or financial effects'
