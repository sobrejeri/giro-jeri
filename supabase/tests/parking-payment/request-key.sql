-- Existing reservations can coexist with NULL keys. The database, not the
-- HTTP process, decides duplicate requests scoped to a particular buyer.
DO $$
DECLARE k text := '189c4044-6783-48d9-847d-b78bb4f50575:1';
BEGIN
  UPDATE parking_reservations SET request_key = k WHERE code = 'PKTEST-01';
  BEGIN
    UPDATE parking_reservations SET request_key = k WHERE code = 'PKTEST-02';
    RAISE EXCEPTION 'Same buyer and request key was unexpectedly allowed';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  UPDATE parking_reservations SET request_key = k,
    user_id = '10000000-0000-4000-8000-000000000001' WHERE code = 'PKTEST-02';
  IF (SELECT count(*) FROM parking_reservations WHERE request_key = k) <> 2 THEN
    RAISE EXCEPTION 'Same key for different buyers should be allowed';
  END IF;
END;
$$;
