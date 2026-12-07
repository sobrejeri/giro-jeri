#!/usr/bin/env bash
# Starts its own disposable Postgres. Never reads a configured connection URL.
set -euo pipefail
repo=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d /tmp/turiva-matrix-race.XXXXXX)
export PGHOST="$tmp" PGPORT=55442 PGUSER=postgres PGDATABASE=postgres
unset PGSERVICE PGHOSTADDR PGOPTIONS PGPASSWORD
trap 'pg_ctl -D "$tmp/db" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT
initdb -D "$tmp/db" -U postgres -A trust >/dev/null
pg_ctl -D "$tmp/db" -l "$tmp/server.log" -o "-c listen_addresses= -k $tmp -p $PGPORT" -w start >/dev/null || { cat "$tmp/server.log" >&2; exit 1; }
psql() { command psql -X -v ON_ERROR_STOP=1 "$@"; }
route=850a3dfe-4e22-4281-b33e-001affa6178f
stamp=2026-12-07T12:30:00.012345Z
psql -q <<SQL
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE transfers(id int,is_active boolean,modal text);
CREATE TABLE transfer_routes(id uuid,transfer_id int,is_active boolean,quote_only boolean,default_price numeric,updated_at timestamptz);
CREATE TABLE vehicles(id uuid,is_active boolean,is_transfer_allowed boolean,is_transport boolean,modal text);
CREATE TABLE vehicle_pricing_rules(vehicle_id uuid,service_type text,service_id uuid,region_id uuid,pricing_mode text,base_price numeric,is_active boolean);
INSERT INTO transfers VALUES (1,true,'terrestre');
INSERT INTO transfer_routes VALUES ('$route',1,true,false,250,'$stamp');
INSERT INTO vehicles VALUES
  ('dfc630a3-7f73-4d8e-bedc-0ec30339afef',true,true,true,'terrestre'),
  ('b981fa54-1f11-4d8d-acf1-4d6d6c0a2161',true,true,true,'terrestre');
SQL
psql -q -f "$repo/supabase/migrations/174_jijoca_first_vehicle_matrix.sql"
sql="SELECT public.save_jijoca_first_vehicle_matrix('$route','$stamp',20000,20000);"
# Keep the first writer's transaction open via stdin while a second session tries.
mkfifo "$tmp/writer"
psql -qAt < "$tmp/writer" > "$tmp/first" 2>&1 &
writer=$!
exec 3>"$tmp/writer"
printf 'BEGIN;\n%s\n' "$sql" >&3
for ((i=0;i<100;i++)); do
  if grep -qx saved "$tmp/first"; then break; fi
  sleep 0.03
done
grep -qx saved "$tmp/first"
if psql -qAt -v VERBOSITY=verbose -c "$sql" > "$tmp/second" 2>&1; then
  echo 'Concurrent writer unexpectedly succeeded' >&2
  exit 1
fi
grep -q '55P03' "$tmp/second"
test "$(psql -qAt -c 'SELECT count(*) FROM vehicle_pricing_rules')" = 0
printf 'COMMIT;\n' >&3
exec 3>&-
wait "$writer"
test "$(psql -qAt -c "$sql")" = matrix_already_exists
test "$(psql -qAt -c 'SELECT count(*) FROM vehicle_pricing_rules WHERE base_price=200')" = 2
echo 'PASS: concurrent writer rejected; checkout sees either zero or two committed tariffs.'
