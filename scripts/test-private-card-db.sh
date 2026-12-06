#!/usr/bin/env bash
set -euo pipefail
unset PGHOST PGHOSTADDR PGDATABASE PGPORT PGUSER PGSERVICE PGSERVICEFILE PGOPTIONS
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
B="${PG_BIN:-$(dirname "$(command -v pg_ctl)")}"
TMP="$(mktemp -d)"
trap '"$B/pg_ctl" -D "$TMP/db" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$TMP"' EXIT
"$B/initdb" -D "$TMP/db" -U postgres --auth=trust >/dev/null
"$B/pg_ctl" -D "$TMP/db" -l "$TMP/log" -o "-p 55742 -c listen_addresses='' -c unix_socket_directories=$TMP" -w start >/dev/null
Q=("$B/psql" -h "$TMP" -p 55742 -U postgres -d postgres -X -qAt -v ON_ERROR_STOP=1)
"${Q[@]}" -f "$ROOT/supabase/tests/private-card-pilot/fixture.sql" -f "$ROOT/supabase/migrations/153_parking_private_card_pilot.sql" -f "$ROOT/supabase/tests/private-card-pilot/cases.sql"
SQL="set role service_role; select public.parking_claim_private_card('10000000-0000-4000-8000-000000000001','re_platform01',clock_timestamp()+interval '1 hour')->>'state'"
"${Q[@]}" -c "$SQL" > "$TMP/a" & a=$!
"${Q[@]}" -c "$SQL" > "$TMP/b" & b=$!
wait "$a"; wait "$b"
echo 'Checking simultaneous claim results'
test "$(cat "$TMP/a" "$TMP/b" | sort | tr '\n' ' ')" = 'already_claimed claimed '
echo 'Checking service-role receipt write and immutable order ID'
test "$("${Q[@]}" -c "set role service_role; select public.parking_record_private_card_order(claim_key,'or_first123') from public.parking_private_card_pilot")" = t
test "$("${Q[@]}" -c "set role service_role; select public.parking_record_private_card_order(claim_key,'or_other456') from public.parking_private_card_pilot")" = f
test "$("${Q[@]}" -c "select count(*) from public.parking_private_card_pilot where amount_cents=100 and installments=1 and order_id='or_first123'")" = 1
test "$("${Q[@]}" -c "select count(*) from public.parking_reservations where status='confirmed' and payment_status='paid'")" = 1
echo 'PASS: one slot under concurrency; no order reassignment or Pix mutation'
