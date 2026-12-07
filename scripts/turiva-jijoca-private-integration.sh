#!/usr/bin/env bash
set -euo pipefail
repo=$(cd "$(dirname "$0")/.." && pwd)
scratch=$(mktemp -d "${RUNNER_TEMP:-/tmp}/turiva-jijoca-private.XXXXXX")
trap 'supabase stop --workdir "$scratch" --no-backup >/dev/null 2>&1 || true; rm -rf "$scratch"' EXIT
supabase init --workdir "$scratch" >/dev/null
sed -i 's/^project_id = .*/project_id = "turiva-jijoca-ci"/' "$scratch/supabase/config.toml"
grep -qx 'project_id = "turiva-jijoca-ci"' "$scratch/supabase/config.toml"
mkdir -p "$scratch/supabase/migrations"
# Apply the repository schema and only the catalog deltas relevant to this
# rehearsal. Never copy production data or use remotely configured credentials.
cp "$repo/supabase/migrations/001_schema_completo.sql" "$scratch/supabase/migrations/20261207000100_catalog_base.sql"
cp "$repo/supabase/migrations/089_veiculo_vs_servico.sql" "$scratch/supabase/migrations/20261207000200_vehicle_transport.sql"
python - "$repo" "$scratch" <<'PY'
from pathlib import Path
import re,sys
repo=Path(sys.argv[1])/'supabase/migrations'
target=Path(sys.argv[2])/'supabase/migrations'
modal=re.findall(r'ALTER TABLE (?:vehicles|transfers)\s+ADD COLUMN IF NOT EXISTS modal[^;]*;', (repo/'073_modal_terrestre_aereo.sql').read_text())
quote=re.search(r'ALTER TABLE transfer_routes ADD COLUMN IF NOT EXISTS quote_only[^;]*;', (repo/'128_cotacao_por_passeio_e_rota.sql').read_text())
assert len(modal)==2 and quote
(target/'20261207000300_catalog_route_modal.sql').write_text('\n'.join(modal+[quote[0]])+'\n')
PY
cp "$repo/supabase/migrations/174_jijoca_first_vehicle_matrix.sql" "$scratch/supabase/migrations/20261207000400_first_vehicle_matrix.sql"
cat > "$scratch/supabase/seed.sql" <<'SQL'
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;
UPDATE public.vehicles SET is_transfer_allowed=false;
INSERT INTO public.regions(id,name,slug) VALUES ('00000000-0000-4000-8000-000000000001','Homologação','homologacao');
INSERT INTO public.transfers(id,region_id,name,slug) VALUES
 ('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','Terrestre','terrestre');
INSERT INTO public.transfer_routes(id,transfer_id,origin_name,destination_name,default_price,updated_at) VALUES
 ('850a3dfe-4e22-4281-b33e-001affa6178f','00000000-0000-4000-8000-000000000002','Jeri','Jijoca',250,'2026-12-07T12:30:00.012345Z'),
 ('835496e7-091d-417c-a04d-75107969af33','00000000-0000-4000-8000-000000000002','Jijoca','Jeri',260,'2026-12-07T12:30:00.012345Z');
INSERT INTO public.vehicles(id,region_id,name,vehicle_type,seat_capacity) VALUES
 ('dfc630a3-7f73-4d8e-bedc-0ec30339afef','00000000-0000-4000-8000-000000000001','Hilux 4x4','hilux_4x4',5),
 ('b981fa54-1f11-4d8d-acf1-4d6d6c0a2161','00000000-0000-4000-8000-000000000001','Jardineira','jardineira',12);
-- Intentional failure case: a request with any test fare of 201 must roll back.
ALTER TABLE public.vehicle_pricing_rules ADD CONSTRAINT rehearsal_failure CHECK(base_price<>201);
SQL
supabase start --workdir "$scratch" -x studio,imgproxy,mailpit,postgres-meta,edge-runtime,logflare,vector,supavisor > "$scratch/start.log" 2>&1 || {
  grep -Ei 'error|failed|SQLSTATE' "$scratch/start.log" | tail -18 || true
  exit 1
}
supabase status --workdir "$scratch" -o json > "$scratch/local-status.json"
cd "$repo"
TURIVA_DISPOSABLE_STACK=1 node scripts/turiva-jijoca-private-integration.mjs "$scratch/local-status.json"
