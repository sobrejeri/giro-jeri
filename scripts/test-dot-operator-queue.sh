#!/usr/bin/env bash
# Starts a fresh loopback-only PostgreSQL cluster. Never accepts a remote DSN.
set -euo pipefail
unset PGHOST PGHOSTADDR PGDATABASE PGPORT PGUSER PGSERVICE PGSERVICEFILE PGOPTIONS
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PG_BIN="${PG_BIN:-$(dirname "$(command -v pg_ctl)")}"
TMP="$(mktemp -d)"
PORT="${DOT_FIXTURE_PORT:-55832}"
trap '"$PG_BIN/pg_ctl" -D "$TMP/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$TMP"' EXIT
"$PG_BIN/initdb" -D "$TMP/data" -U postgres --auth=trust >/dev/null
"$PG_BIN/pg_ctl" -D "$TMP/data" -l "$TMP/server.log" -o "-p $PORT -c listen_addresses=127.0.0.1 -c unix_socket_directories=''" -w start >/dev/null
BASE=("$PG_BIN/psql" -X -h 127.0.0.1 -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q)
"${BASE[@]}" -d postgres -c 'create database turiva_dot_fixture_local'
Q=("${BASE[@]}" -d turiva_dot_fixture_local -At)
FIX="$ROOT/supabase/tests/dot-operator-queue"
if "${Q[@]}" -f "$FIX/schema.sql" >/dev/null 2>&1; then echo 'Fixture guard was bypassed'; exit 1; fi
"${Q[@]}" -c 'set turiva_dot.fixture=on' -f "$FIX/schema.sql"
"${Q[@]}" -f "$FIX/contracts.sql"
"${Q[@]}" -c "select turiva_dot_fixture.enqueue('test_race_evt','test_trip','transfer_roundtrip','reservation.requested')" >/dev/null
# Two independent connections contend for one event: only one lease can be issued.
"${Q[@]}" -c "select event_id from turiva_dot_fixture.claim('experiencias')" >"$TMP/first" & one=$!
"${Q[@]}" -c "select event_id from turiva_dot_fixture.claim('experiencias')" >"$TMP/second" & two=$!
wait "$one"; wait "$two"
test "$(cat "$TMP/first" "$TMP/second")" = test_race_evt
"$PG_BIN/pg_ctl" -D "$TMP/data" -w restart -m fast >/dev/null
test "$("${Q[@]}" -c "select state from turiva_dot_fixture.work where event_id='test_race_evt'")" = leased
test "$("${Q[@]}" -c "select count(*) from turiva_dot_fixture.work_log where event_id='test_race_evt' and action='claimed'")" = 1
echo 'PASS: concurrent claim is unique and persisted across a PostgreSQL restart'
if [ "${DOT_FIXTURE_WITH_HTTP:-0}" = 1 ]; then
  TURIVA_DOT_QUEUE_SCENARIO=fixtures DOT_FIXTURE_PORT="$PORT" DOT_FIXTURE_PSQL="$PG_BIN/psql" \
    node "$ROOT/scripts/dot-operator-queue-scenario.mjs"
fi
