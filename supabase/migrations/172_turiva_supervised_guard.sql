BEGIN;

-- Private rehearsal only. Nothing in this migration reads or writes a real
-- booking, touches a payment provider or creates a commercial command.
CREATE TABLE turiva_operator_guard.supervised_control (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false,
  expires_at timestamptz,
  CHECK (NOT enabled OR expires_at IS NOT NULL)
);
INSERT INTO turiva_operator_guard.supervised_control DEFAULT VALUES;

CREATE TABLE turiva_operator_guard.supervised_identities (
  id uuid PRIMARY KEY,
  scope_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('operator','reviewer')),
  active boolean NOT NULL DEFAULT false
);

CREATE TABLE turiva_operator_guard.supervised_resources (
  id uuid PRIMARY KEY,
  scope_id uuid NOT NULL,
  revision bigint NOT NULL CHECK (revision >= 0),
  active boolean NOT NULL DEFAULT false
);

-- Append-only to all application identities; administratively privileged
-- database roles remain trusted. No payloads or unverified IDs are recorded.
CREATE TABLE turiva_operator_guard.supervised_attempts (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  scope_id uuid,
  resource_id uuid,
  actor_id uuid,
  reviewer_id uuid,
  expected_revision bigint CHECK (expected_revision >= 0),
  decision text CHECK (decision IN ('approve','reject')),
  outcome text NOT NULL CHECK (outcome IN ('invalid','paused','out_of_scope',
    'stale_revision','duplicate','approved_rehearsal','rejected_rehearsal')),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  CHECK (actor_id IS NULL OR reviewer_id IS NULL OR actor_id <> reviewer_id),
  CHECK (outcome NOT IN ('approved_rehearsal','rejected_rehearsal') OR
    (scope_id IS NOT NULL AND resource_id IS NOT NULL AND actor_id IS NOT NULL
      AND reviewer_id IS NOT NULL AND expected_revision IS NOT NULL AND decision IS NOT NULL))
);

CREATE UNIQUE INDEX supervised_one_verdict_per_revision
  ON turiva_operator_guard.supervised_attempts(resource_id, expected_revision)
  WHERE outcome IN ('approved_rehearsal','rejected_rehearsal');
CREATE INDEX supervised_attempts_scope_time
  ON turiva_operator_guard.supervised_attempts(scope_id, created_at);

ALTER TABLE turiva_operator_guard.supervised_control ENABLE ROW LEVEL SECURITY;
ALTER TABLE turiva_operator_guard.supervised_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE turiva_operator_guard.supervised_resources ENABLE ROW LEVEL SECURITY;
ALTER TABLE turiva_operator_guard.supervised_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON turiva_operator_guard.supervised_control,
  turiva_operator_guard.supervised_identities, turiva_operator_guard.supervised_resources,
  turiva_operator_guard.supervised_attempts FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.record_turiva_supervised_decision_v1(
  p_resource_id uuid, p_expected_revision bigint, p_actor_id uuid,
  p_reviewer_id uuid, p_decision text
) RETURNS TABLE (state text, attempt_id uuid, effect text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $guard$
DECLARE
  gate boolean;
  expires timestamptz;
  authoritative_revision bigint;
  trusted_scope uuid;
  trusted_resource uuid;
  trusted_actor uuid;
  trusted_reviewer uuid;
  result_state text;
  verdict_id uuid;
  now_at_gate timestamptz;
BEGIN
  IF p_resource_id IS NULL OR p_expected_revision IS NULL OR p_expected_revision < 0
     OR p_actor_id IS NULL OR p_reviewer_id IS NULL OR p_actor_id = p_reviewer_id
     OR p_decision IS NULL OR p_decision NOT IN ('approve','reject') THEN
    result_state := 'invalid';
  ELSE
    -- Lock against administrative pause; hold through commit of the verdict.
    SELECT c.enabled, c.expires_at INTO gate, expires
    FROM turiva_operator_guard.supervised_control c WHERE c.singleton FOR SHARE;
    now_at_gate := pg_catalog.clock_timestamp();
    IF gate IS DISTINCT FROM true OR expires IS NULL OR expires <= now_at_gate
      OR expires > now_at_gate + interval '24 hours' THEN
      result_state := 'paused';
    ELSE
      -- Serialize reviews for this resource with its authoritative revision.
      SELECT r.revision,r.scope_id INTO authoritative_revision,trusted_scope
      FROM turiva_operator_guard.supervised_resources r
      WHERE r.id = p_resource_id AND r.active FOR UPDATE;
      IF FOUND THEN
        SELECT a.id INTO trusted_actor FROM turiva_operator_guard.supervised_identities a
        WHERE a.id = p_actor_id AND a.scope_id = trusted_scope AND a.role = 'operator' AND a.active FOR SHARE;
        SELECT h.id INTO trusted_reviewer FROM turiva_operator_guard.supervised_identities h
        WHERE h.id = p_reviewer_id AND h.scope_id = trusted_scope AND h.role = 'reviewer' AND h.active FOR SHARE;
      END IF;
      IF trusted_scope IS NULL OR trusted_actor IS NULL OR trusted_reviewer IS NULL THEN
        result_state := 'out_of_scope';
        trusted_scope := NULL;
        trusted_actor := NULL;
        trusted_reviewer := NULL;
      ELSE
        trusted_resource := p_resource_id;
        IF expires <= pg_catalog.clock_timestamp() THEN
          result_state := 'paused';
        ELSIF authoritative_revision <> p_expected_revision THEN
          result_state := 'stale_revision';
        ELSE
          result_state := CASE WHEN p_decision = 'approve'
            THEN 'approved_rehearsal' ELSE 'rejected_rehearsal' END;
          INSERT INTO turiva_operator_guard.supervised_attempts AS a
            (scope_id,resource_id,actor_id,reviewer_id,expected_revision,decision,outcome)
          VALUES (trusted_scope,trusted_resource,trusted_actor,trusted_reviewer,
            p_expected_revision,p_decision,result_state)
          ON CONFLICT (resource_id, expected_revision)
            WHERE outcome IN ('approved_rehearsal','rejected_rehearsal')
          DO NOTHING RETURNING a.id INTO verdict_id;
          IF verdict_id IS NOT NULL THEN
            RETURN QUERY SELECT result_state, verdict_id, 'none'::text;
            RETURN;
          END IF;
          result_state := 'duplicate';
        END IF;
      END IF;
    END IF;
  END IF;

  INSERT INTO turiva_operator_guard.supervised_attempts AS a
    (scope_id,resource_id,actor_id,reviewer_id,expected_revision,decision,outcome)
  VALUES (trusted_scope,trusted_resource,trusted_actor,trusted_reviewer,
    CASE WHEN trusted_scope IS NOT NULL THEN p_expected_revision END,
    CASE WHEN trusted_scope IS NOT NULL THEN p_decision END,result_state)
  RETURNING a.id INTO verdict_id;
  RETURN QUERY SELECT result_state, verdict_id, 'none'::text;
END;
$guard$;
REVOKE ALL ON FUNCTION public.record_turiva_supervised_decision_v1(uuid,bigint,uuid,uuid,text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_turiva_supervised_decision_v1(uuid,bigint,uuid,uuid,text)
  TO service_role;
COMMENT ON FUNCTION public.record_turiva_supervised_decision_v1(uuid,bigint,uuid,uuid,text) IS
  'Synthetic rehearsal only. Service must bind actor/reviewer to authenticated server-side identities; this RPC cannot verify the caller session or execute a commercial action.';

COMMIT;
