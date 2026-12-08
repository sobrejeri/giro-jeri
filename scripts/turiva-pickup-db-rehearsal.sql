-- Disposable rehearsal only. Never apply to Turiva production.
CREATE SCHEMA pickup_qr_rehearsal;
REVOKE ALL ON SCHEMA pickup_qr_rehearsal FROM PUBLIC;
CREATE ROLE pickup_demo_browser NOLOGIN;
CREATE ROLE pickup_demo_backend NOLOGIN;

CREATE TABLE pickup_qr_rehearsal.bookings (
  id text PRIMARY KEY, driver_id text NOT NULL, assignment_version text NOT NULL,
  payment_confirmed boolean NOT NULL, status text NOT NULL CHECK (status IN ('dispatched','in_progress','completed','cancelled')),
  pickup_confirmed_at timestamptz
);
CREATE TABLE pickup_qr_rehearsal.credentials (
  booking_id text PRIMARY KEY REFERENCES pickup_qr_rehearsal.bookings(id),
  driver_id text NOT NULL, assignment_version text NOT NULL, digest bytea NOT NULL CHECK (length(digest)=32),
  expires_at timestamptz NOT NULL, failures integer NOT NULL DEFAULT 0 CHECK (failures BETWEEN 0 AND 5),
  used_at timestamptz
);
CREATE TABLE pickup_qr_rehearsal.pickup_events (
  booking_id text PRIMARY KEY REFERENCES pickup_qr_rehearsal.bookings(id),
  driver_id text NOT NULL, assignment_version text NOT NULL, occurred_at timestamptz NOT NULL
);

-- Caller is a trusted backend: p_driver comes from the verified driver session;
-- p_digest is computed server-side for the selected reservation, never sent by the browser.
CREATE FUNCTION pickup_qr_rehearsal.confirm_pickup(p_id text, p_driver text, p_version text, p_digest bytea)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $body$
DECLARE
  b pickup_qr_rehearsal.bookings%ROWTYPE;
  c pickup_qr_rehearsal.credentials%ROWTYPE;
  t timestamptz;
BEGIN
  IF p_id IS NULL OR p_driver IS NULL OR p_version IS NULL OR p_digest IS NULL OR length(p_digest) <> 32 THEN
    RETURN 'unavailable';
  END IF;
  -- Mutating paths always lock the booking before the credential.
  SELECT * INTO b FROM pickup_qr_rehearsal.bookings WHERE id=p_id FOR UPDATE;
  IF NOT FOUND OR b.driver_id<>p_driver OR b.assignment_version<>p_version
     OR b.status<>'dispatched' OR b.payment_confirmed IS NOT TRUE THEN
    RETURN 'unavailable';
  END IF;
  SELECT * INTO c FROM pickup_qr_rehearsal.credentials WHERE booking_id=p_id FOR UPDATE;
  t := clock_timestamp();
  IF NOT FOUND OR c.driver_id<>p_driver OR c.assignment_version<>p_version OR c.used_at IS NOT NULL
     OR c.expires_at<=t THEN RETURN 'unavailable'; END IF;
  IF c.failures>=5 THEN RETURN 'manual_review'; END IF;
  IF c.digest<>p_digest THEN
    UPDATE pickup_qr_rehearsal.credentials SET failures=c.failures+1 WHERE booking_id=p_id;
    RETURN CASE WHEN c.failures=4 THEN 'manual_review' ELSE 'invalid_code' END;
  END IF;

  UPDATE pickup_qr_rehearsal.credentials SET used_at=t WHERE booking_id=p_id;
  UPDATE pickup_qr_rehearsal.bookings SET status='in_progress',pickup_confirmed_at=t WHERE id=p_id;
  INSERT INTO pickup_qr_rehearsal.pickup_events(booking_id,driver_id,assignment_version,occurred_at)
  VALUES (p_id,p_driver,p_version,t);
  RETURN 'pickup_confirmed';
END
$body$;

REVOKE ALL ON ALL TABLES IN SCHEMA pickup_qr_rehearsal FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION pickup_qr_rehearsal.confirm_pickup(text,text,text,bytea) FROM PUBLIC;
GRANT USAGE ON SCHEMA pickup_qr_rehearsal TO pickup_demo_backend;
GRANT SELECT, UPDATE ON pickup_qr_rehearsal.bookings,pickup_qr_rehearsal.credentials TO pickup_demo_backend;
GRANT INSERT ON pickup_qr_rehearsal.pickup_events TO pickup_demo_backend;
GRANT EXECUTE ON FUNCTION pickup_qr_rehearsal.confirm_pickup(text,text,text,bytea) TO pickup_demo_backend;
