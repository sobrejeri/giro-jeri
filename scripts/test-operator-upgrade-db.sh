#!/usr/bin/env bash
# Disposable PostgreSQL cluster; no external server or credentials.
set -euo pipefail
unset PGHOST PGHOSTADDR PGDATABASE PGPORT PGUSER PGSERVICE PGSERVICEFILE PGOPTIONS
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
B="${PG_BIN:-$(dirname "$(command -v pg_ctl)")}"
TMP="$(mktemp -d)"
trap '"$B/pg_ctl" -D "$TMP/db" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$TMP"' EXIT
"$B/initdb" -D "$TMP/db" -U postgres --auth=trust >/dev/null
"$B/pg_ctl" -D "$TMP/db" -l "$TMP/server.log" -o "-p 55743 -c listen_addresses='' -c unix_socket_directories=$TMP" -w start >/dev/null
Q=("$B/psql" -h "$TMP" -p 55743 -U postgres -d postgres -X -qAt -v ON_ERROR_STOP=1)
M="$ROOT/supabase/migrations"; T="$ROOT/supabase/tests"
"${Q[@]}" -f "$T/transfer-quote/schema.sql"
"${Q[@]}" -c "SET turiva_transfers.fixture='on'" -f "$T/transfer-quote/seed.sql" -f "$T/operator-upgrade/baseline.sql"
"${Q[@]}" -f "$M/150_accept_transfer_quote_atomic.sql" -f "$M/152_transfer_fleet_calendar.sql" -f "$T/operator-upgrade/pilot-layout.sql"
for n in 156 157 158 159 160 162; do "${Q[@]}" -f "$M"/"${n}"_*.sql; done
"${Q[@]}" -c "SET turiva_transfers.fixture='on'" -f "$T/operator-upgrade/paid-pilot.sql"
"${Q[@]}" -c "SET turiva_transfers.fixture='on'" -f "$T/tour-quote/fixture.sql"
for n in 151 154 155 163 164; do "${Q[@]}" -f "$M"/"${n}"_*.sql; done
"${Q[@]}" -c "SET turiva_transfers.fixture='on'" -f "$T/operator-upgrade/verify.sql" -f "$T/tour-quote/cases.sql"
echo 'PASS: upgrade from the closed private pilot preserved its reconciled receipt, kept controls off and enabled no charge or dispatch'
