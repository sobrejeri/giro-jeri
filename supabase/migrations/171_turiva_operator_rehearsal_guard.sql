BEGIN;
CREATE SCHEMA turiva_operator_guard;
REVOKE ALL ON SCHEMA turiva_operator_guard FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE turiva_operator_guard.control (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false
);
INSERT INTO turiva_operator_guard.control DEFAULT VALUES;

-- This table is both the append-only claim ledger and the durable acceptance audit.
-- No payload, user data, provider identifiers or caller-defined labels are accepted.
CREATE TABLE turiva_operator_guard.claims (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  operation text NOT NULL CHECK (operation = 'rehearsal'),
  resource_id uuid NOT NULL,
  expected_version bigint NOT NULL CHECK (expected_version >= 0),
  actor text NOT NULL DEFAULT 'turiva_operator' CHECK (actor = 'turiva_operator'),
  outcome text NOT NULL DEFAULT 'claimed_rehearsal' CHECK (outcome = 'claimed_rehearsal'),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  UNIQUE (operation, resource_id, expected_version)
);
ALTER TABLE turiva_operator_guard.control ENABLE ROW LEVEL SECURITY;
ALTER TABLE turiva_operator_guard.claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA turiva_operator_guard FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.claim_turiva_operator_rehearsal_v1(
  p_operation text, p_resource_id uuid, p_expected_version bigint
) RETURNS TABLE (state text, claim_id uuid)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $guard$
DECLARE
  is_enabled boolean;
  new_claim uuid;
BEGIN
  IF p_operation IS DISTINCT FROM 'rehearsal' OR p_resource_id IS NULL
     OR p_expected_version IS NULL OR p_expected_version < 0 THEN
    RETURN QUERY SELECT 'invalid'::text, NULL::uuid;
    RETURN;
  END IF;

  -- Serialize with administrative pause. Once the OFF update commits, no
  -- transaction ordered after that update can create a new claim.
  SELECT c.enabled INTO is_enabled FROM turiva_operator_guard.control AS c
    WHERE c.singleton FOR SHARE;
  IF is_enabled IS DISTINCT FROM true THEN
    RETURN QUERY SELECT 'paused'::text, NULL::uuid;
    RETURN;
  END IF;

  INSERT INTO turiva_operator_guard.claims (operation, resource_id, expected_version)
    VALUES (p_operation, p_resource_id, p_expected_version)
    ON CONFLICT (operation, resource_id, expected_version) DO NOTHING
    RETURNING id INTO new_claim;
  IF new_claim IS NULL THEN
    RETURN QUERY SELECT 'duplicate'::text, NULL::uuid;
  ELSE
    RETURN QUERY SELECT 'claimed_rehearsal'::text, new_claim;
  END IF;
END;
$guard$;
REVOKE ALL ON FUNCTION public.claim_turiva_operator_rehearsal_v1(text, uuid, bigint)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.claim_turiva_operator_rehearsal_v1(text, uuid, bigint)
  TO service_role;
COMMENT ON FUNCTION public.claim_turiva_operator_rehearsal_v1(text, uuid, bigint) IS
  'Rehearsal ledger only: resource UUIDs must be synthetic/internal. Neither verifies resource version against real tables nor authorizes business operations; no business handler.';

COMMIT;
