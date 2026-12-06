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
# Model the already-live private pilot's narrow schema first. Browser fixtures
# also run migration 154 on a fresh table without this compatibility column.
"${Q[@]}" -c 'ALTER TABLE public.transfer_fleet_allocations ADD COLUMN assignment_id uuid UNIQUE REFERENCES public.operational_assignments(id) ON DELETE RESTRICT'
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
"${Q[@]}" -f "$ROOT/supabase/migrations/157_transfer_quote_fleet_hold.sql"
"${Q[@]}" -c "SET turiva_transfers.fixture='on'" -f "$ROOT/supabase/tests/transfer-quote/fleet-hold.sql"
hold_claim() {
  "${Q[@]}" -c "select public.accept_transfer_quote_with_hold('81000000-0000-4000-8000-00000000018$1','70000000-0000-4000-8000-000000000001','81000000-0000-4000-8000-000000000013','81000000-0000-4000-8000-000000000015')->>'state'"
}
hold_claim 3 >"$TMP/hold-a" & a=$!
hold_claim 4 >"$TMP/hold-b" & b=$!
wait "$a"; wait "$b"
test "$(cat "$TMP/hold-a" "$TMP/hold-b" | sort | tr '\n' ' ')" = 'accepted schedule_conflict '
test "$("${Q[@]}" -c "select count(*) from public.transfer_quotes q join public.transfer_fleet_allocations a on a.booking_id=q.booking_id where q.id IN ('81000000-0000-4000-8000-000000000183','81000000-0000-4000-8000-000000000184') and a.released_at is null and a.hold_expires_at is not null")" = 1
echo 'PASS: one fleet hold on concurrent conflicting accepts; expiration and paid promotion verified'
"${Q[@]}" -f "$ROOT/supabase/migrations/158_transfer_fleet_checkout_gate.sql"
"${Q[@]}" -c "SET turiva_transfers.fixture='on'" -f "$ROOT/supabase/tests/transfer-quote/fleet-checkout.sql"
echo 'PASS: managed transfer checkout gate is owner-scoped, read-only and deadline-aware'
"${Q[@]}" -f "$ROOT/supabase/migrations/159_transfer_pix_window.sql"
"${Q[@]}" -c "SET turiva_transfers.fixture='on'" -f "$ROOT/supabase/tests/transfer-quote/fleet-pix-window.sql"
PQ="select public.plan_transfer_fleet_pix_window(booking_id,user_id)->>'state' from public.transfer_quotes where id='81000000-0000-4000-8000-000000000193'"
"${Q[@]}" -c "$PQ" >"$TMP/pix-a" & a=$!
"${Q[@]}" -c "$PQ" >"$TMP/pix-b" & b=$!
wait "$a"; wait "$b"
test "$(cat "$TMP/pix-a" "$TMP/pix-b" | sort | tr '\n' ' ')" = 'already_planned planned '
echo 'PASS: one Pix window, 31-minute expiry, five-minute calendar buffer, no gateway calls'
"${Q[@]}" -f "$ROOT/supabase/migrations/160_transfer_pix_agenda_verification.sql"
"${Q[@]}" -f "$ROOT/supabase/migrations/161_transfer_pix_test_issuance_context.sql"
"${Q[@]}" -c "SET turiva_transfers.fixture='on'" -f "$ROOT/supabase/tests/transfer-quote/fleet-pix-agenda.sql"
echo 'PASS: inconclusive Pix keeps its seat, verified unpaid releases, paid dispatch needs matched evidence'
"${Q[@]}" -f "$ROOT/supabase/migrations/162_private_transfer_pix_pilot.sql"
"${Q[@]}" -c "SET turiva_transfers.fixture='on'" -f "$ROOT/supabase/tests/transfer-quote/private-pix-pilot.sql"
echo 'PASS: private transfer Pix claim is default-off, R$1-only, one-shot and unable to dispatch'
"${Q[@]}" -f "$ROOT/supabase/migrations/163_transfer_fleet_dispatch_option.sql"
"${Q[@]}" -c "SET turiva_transfers.fixture='on'" -f "$ROOT/supabase/tests/transfer-quote/fleet-post-payment-lifecycle.sql"
echo 'PASS: one simulated transfer from matching Pix evidence through dispatch and private PIN, with atomic audit'
"${Q[@]}" -c "SET turiva_transfers.fixture='on'" -f "$ROOT/supabase/tests/tour-quote/fixture.sql"
"${Q[@]}" -f "$ROOT/supabase/migrations/164_accept_tour_quote_atomic.sql" -f "$ROOT/supabase/tests/tour-quote/cases.sql"
TQ="select public.accept_tour_quote('82000000-0000-4000-8000-000000000031','70000000-0000-4000-8000-000000000001')->>'state'"
"${Q[@]}" -c "$TQ" >"$TMP/tour-a" & a=$!
"${Q[@]}" -c "$TQ" >"$TMP/tour-b" & b=$!
wait "$a"; wait "$b"
test "$(cat "$TMP/tour-a" "$TMP/tour-b" | sort | tr '\n' ' ')" = 'accepted already_accepted '
test "$("${Q[@]}" -c "select count(*) from public.bookings where service_type='tour' and service_id='82000000-0000-4000-8000-000000000031'")" = 1
echo 'PASS: private tour quote eligibility, failed-insert rollback, and a single booking on concurrent acceptance'
"${Q[@]}" -c "SET turiva_transfers.fixture='on'" -f "$ROOT/supabase/tests/shared-tour-capacity/fixture.sql"
"${Q[@]}" -f "$ROOT/supabase/tests/shared-tour-capacity/hold.sql" -f "$ROOT/supabase/tests/shared-tour-capacity/cases.sql"
shared_claim() {
  "${Q[@]}" -c "SET turiva_shared_tour.fixture='on'; select public.rehearse_shared_tour_capacity_hold('83000000-0000-4000-8000-0000000000$1')"
}
shared_claim 31 >"$TMP/shared-a" & a=$!
shared_claim 32 >"$TMP/shared-b" & b=$!
wait "$a"; wait "$b"
test "$(cat "$TMP/shared-a" "$TMP/shared-b" | sort | tr '\n' ' ')" = 'capacity_exceeded held '
shared_winner=31
if grep -qx capacity_exceeded "$TMP/shared-a"; then shared_winner=32; fi
test "$(shared_claim "$shared_winner")" = 'already_held'
test "$("${Q[@]}" -c "select count(*) from public.shared_tour_capacity_holds h join public.bookings b on b.id=h.booking_id where h.people_count=1 and b.status_commercial='awaiting_acceptance' and b.payment_status='pending'")" = 1
test "$("${Q[@]}" -c "select used_capacity from public.services_availability where id='83000000-0000-4000-8000-000000000021'")" = 9
echo 'PASS: exactly one last-seat hold, retry is idempotent, and no acceptance or payment is changed'
"${Q[@]}" -f "$ROOT/supabase/tests/shared-tour-capacity/lifecycle.sql" -f "$ROOT/supabase/tests/shared-tour-capacity/lifecycle-cases.sql"
echo 'PASS: shared tour hold binds to checkout, pending preserves seat, verified unpaid releases, matched payment retains'
