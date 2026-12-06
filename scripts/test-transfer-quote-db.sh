#!/usr/bin/env bash
# PostgreSQL processes only; no network credentials or production DSN.
set -euo pipefail
unset PGHOST PGHOSTADDR PGDATABASE PGPORT PGUSER PGSERVICE PGSERVICEFILE PGOPTIONS
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
B="${PG_BIN:-$(dirname "$(command -v pg_ctl)")}"
TMP="$(mktemp -d)"
trap '"$B/pg_ctl" -D "$TMP/db" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$TMP"' EXIT
"$B/initdb" -D "$TMP/db" -U postgres --auth=trust >/dev/null
"$B/pg_ctl" -D "$TMP/db" -l "$TMP/server.log" -o "-p 55740 -c listen_addresses='' -c unix_socket_directories=$TMP" -w start >/dev/null
Q=("$B/psql" -h "$TMP" -p 55740 -U postgres -d postgres -X -qAt -v ON_ERROR_STOP=1)
"${Q[@]}" -f "$ROOT/supabase/tests/transfer-quote/schema.sql" -f "$ROOT/supabase/migrations/150_accept_transfer_quote_atomic.sql"
"${Q[@]}" -c "SET turiva_transfers.fixture='on'" -f "$ROOT/supabase/tests/transfer-quote/seed.sql" -f "$ROOT/supabase/tests/transfer-quote/cases.sql"
QRY="select accept_transfer_quote('70000000-0000-4000-8000-000000000010','70000000-0000-4000-8000-000000000001')->>'state'"
"${Q[@]}" -c "$QRY" >"$TMP/a" & a=$!
"${Q[@]}" -c "$QRY" >"$TMP/b" & b=$!
wait "$a"; wait "$b"
test "$(cat "$TMP/a" "$TMP/b" | sort | tr '\n' ' ')" = 'accepted already_accepted '
test "$("${Q[@]}" -c 'select count(*) from bookings')" = 1
test "$("${Q[@]}" -c "select count(*) from bookings b join transfer_quotes q on q.booking_id=b.id where q.status='accepted' and b.total_amount=183.25 and b.status_commercial='awaiting_payment' and b.payment_status='pending' and b.acceptance_expires_at<= (b.service_date+b.service_time) at time zone 'America/Fortaleza'")" = 1
echo 'PASS: blocked ineligible transfers; atomic retry and no duplicate bookings'
"${Q[@]}" -f "$ROOT/supabase/migrations/151_require_paid_dispatch.sql"
"${Q[@]}" -c "SET turiva_transfers.fixture='on'" -f "$ROOT/supabase/tests/transfer-quote/dispatch.sql"
echo 'PASS: unpaid dispatch and redispatch after refund rejected'
"${Q[@]}" -f "$ROOT/supabase/migrations/152_transfer_fleet_calendar.sql"
"${Q[@]}" -c "SET turiva_transfers.fixture='on'" -f "$ROOT/supabase/tests/transfer-quote/fleet.sql"
calendar_claim() {
  "${Q[@]}" -c "SELECT public.reserve_paid_transfer_fleet('81000000-0000-4000-8000-0000000000$1','81000000-0000-4000-8000-000000000001','81000000-0000-4000-8000-000000000013','81000000-0000-4000-8000-000000000015')"
}
calendar_claim 28 >"$TMP/fleet-a" & a=$!
calendar_claim 29 >"$TMP/fleet-b" & b=$!
wait "$a"; wait "$b"
test "$(cat "$TMP/fleet-a" "$TMP/fleet-b" | sort | tr '\n' ' ')" = 'reserved schedule_conflict '
test "$("${Q[@]}" -c 'select count(*) from public.transfer_fleet_allocations')" = 4
echo 'PASS: fleet owner, paid status, capacity, availability, and two concurrent allocations'
"${Q[@]}" -c "SET turiva_transfers.fixture='on'" -f "$ROOT/supabase/tests/transfer-quote/fleet-release.sql"
echo 'PASS: future unused resources released on cancellation/full refund, retained after dispatch'
"${Q[@]}" -f "$ROOT/supabase/migrations/154_transfer_fleet_dispatch.sql"
"${Q[@]}" -c "SET turiva_transfers.fixture='on'" -f "$ROOT/supabase/tests/transfer-quote/fleet-dispatch.sql"
echo 'PASS: one atomic fleet dispatch for a paid booking; allocation rolled back after write failure'
DQ="SELECT public.dispatch_paid_transfer_fleet('81000000-0000-4000-8000-000000000035','81000000-0000-4000-8000-000000000001','81000000-0000-4000-8000-000000000014','81000000-0000-4000-8000-000000000016')"
"${Q[@]}" -c "$DQ" >"$TMP/dispatch-a" & a=$!
"${Q[@]}" -c "$DQ" >"$TMP/dispatch-b" & b=$!
wait "$a"; wait "$b"
test "$(cat "$TMP/dispatch-a" "$TMP/dispatch-b" | sort | tr '\n' ' ')" = 'already_dispatched dispatched '
test "$("${Q[@]}" -c "select count(*) from operational_assignments a join bookings b on b.id=a.booking_id where b.booking_code='DISPATCH35'")" = 1
echo 'PASS: two concurrent dispatches return a single assignment'
"${Q[@]}" -f "$ROOT/supabase/migrations/155_transfer_fleet_completion_pin.sql"
"${Q[@]}" -c "SET turiva_transfers.fixture='on'" -f "$ROOT/supabase/tests/transfer-quote/fleet-pin.sql"
echo 'PASS: managed transfer completion is owner-PIN verified, atomic and limited'
"${Q[@]}" -f "$ROOT/supabase/migrations/156_transfer_quote_availability_precheck.sql"
"${Q[@]}" -c "SET turiva_transfers.fixture='on'" -f "$ROOT/supabase/tests/transfer-quote/fleet-precheck.sql"
echo 'PASS: quote fleet precheck verifies candidate, capacity, turnaround and conflicts without allocating'
