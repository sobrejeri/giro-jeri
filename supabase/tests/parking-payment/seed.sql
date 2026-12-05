\set ON_ERROR_STOP on
DO $$ BEGIN
  IF current_database() !~ '^turiva_park_pay_fixture_[a-z0-9]+$'
    OR current_setting('turiva_parking.fixture',true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'Only apply to the fresh parking fixture database';
  END IF;
END $$;
CREATE TABLE users (id uuid PRIMARY KEY);
CREATE TABLE regions (id uuid PRIMARY KEY);
