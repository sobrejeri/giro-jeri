-- =============================================================================
-- 20261225100000_turiva_catalogo_agencia.sql — Catálogo próprio da agência
-- =============================================================================
-- A agência cria os próprios passeios, translados, veículos, temporadas, cupons
-- e dias fechados. O que ela cria vale SÓ na loja dela:
--   • owner_operator_id preenchido = item da agência; NULL = catálogo da Turiva;
--   • passeio, rota e veículo novos passam pela aprovação do admin;
--   • temporada e data especial ficam em tabela à parte: nunca mexem no preço
--     do catálogo da Turiva nem no de outra agência.
-- Precisa da 20261222130000 (serviços próprios). Aditivo e idempotente.
-- =============================================================================

ALTER TABLE vehicles        ADD COLUMN IF NOT EXISTS owner_operator_id UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE vehicles        ADD COLUMN IF NOT EXISTS approval_status   TEXT;
ALTER TABLE vehicles        ADD COLUMN IF NOT EXISTS approval_note     TEXT;
ALTER TABLE transfer_routes ADD COLUMN IF NOT EXISTS owner_operator_id UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE transfer_routes ADD COLUMN IF NOT EXISTS approval_status   TEXT;
ALTER TABLE transfer_routes ADD COLUMN IF NOT EXISTS approval_note     TEXT;
ALTER TABLE transfers       ADD COLUMN IF NOT EXISTS owner_operator_id UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE coupons         ADD COLUMN IF NOT EXISTS owner_operator_id UUID REFERENCES users(id) ON DELETE CASCADE;

DO $$ BEGIN
  ALTER TABLE vehicles ADD CONSTRAINT chk_vehicles_approval_status
    CHECK (approval_status IS NULL OR approval_status IN ('pending', 'approved', 'rejected', 'archived'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE transfer_routes ADD CONSTRAINT chk_transfer_routes_approval_status
    CHECK (approval_status IS NULL OR approval_status IN ('pending', 'approved', 'rejected', 'archived'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS idx_vehicles_owner        ON vehicles (owner_operator_id)        WHERE owner_operator_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_transfer_routes_owner ON transfer_routes (owner_operator_id) WHERE owner_operator_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_coupons_owner         ON coupons (owner_operator_id)         WHERE owner_operator_id IS NOT NULL;

-- 'temporada' repete todo ano (só dia e mês contam); 'data' vale nas datas
-- exatas e tem precedência, como o feriado do catálogo oficial.
CREATE TABLE IF NOT EXISTS agencia_temporadas (
  id               UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  operator_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name             TEXT NOT NULL,
  tipo             TEXT NOT NULL DEFAULT 'temporada' CHECK (tipo IN ('temporada', 'data')),
  start_date       DATE NOT NULL,
  end_date         DATE NOT NULL,
  additional_type  TEXT NOT NULL DEFAULT 'percentage' CHECK (additional_type IN ('percentage', 'fixed')),
  additional_value NUMERIC(10, 2) NOT NULL CHECK (additional_value >= 0),
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_agencia_temporadas_datas CHECK (tipo = 'temporada' OR (end_date >= start_date AND end_date - start_date <= 60))
);
CREATE INDEX IF NOT EXISTS idx_agencia_temporadas_op ON agencia_temporadas (operator_id);

-- Dias em que a loja não recebe pedidos.
CREATE TABLE IF NOT EXISTS agencia_dias_fechados (
  operator_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dia         DATE NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (operator_id, dia)
);

-- Só a API (service role) lê e grava.
ALTER TABLE agencia_temporadas    ENABLE ROW LEVEL SECURITY;
ALTER TABLE agencia_dias_fechados ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON agencia_temporadas, agencia_dias_fechados FROM anon, authenticated;
GRANT  ALL ON agencia_temporadas, agencia_dias_fechados TO service_role;

COMMENT ON COLUMN vehicles.owner_operator_id        IS 'Agência dona do veículo (NULL = frota da Turiva).';
COMMENT ON COLUMN transfer_routes.owner_operator_id IS 'Agência dona da rota (NULL = catálogo da Turiva).';
COMMENT ON COLUMN coupons.owner_operator_id         IS 'Cupom da agência: só vale no que ela criou (NULL = cupom da Turiva).';

NOTIFY pgrst, 'reload schema';

-- VERIFICAÇÃO: deve mostrar 6 linhas.
SELECT table_name, 'owner_operator_id' AS item FROM information_schema.columns
 WHERE table_schema = 'public' AND column_name = 'owner_operator_id' AND table_name IN ('vehicles', 'transfer_routes', 'transfers', 'coupons')
UNION ALL
SELECT table_name, 'tabela nova' FROM information_schema.tables
 WHERE table_schema = 'public' AND table_name IN ('agencia_temporadas', 'agencia_dias_fechados');
