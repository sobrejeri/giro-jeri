-- Banco descartável; reproduz somente as colunas usadas das migrations 001,006 e 007 do Taxa Jeri.
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE TABLE public.users(id uuid PRIMARY KEY,is_active boolean,user_type text,phone_verified boolean,phone_e164 text,phone text);
CREATE SCHEMA taxa_jeri;
CREATE TABLE taxa_jeri.emission_orders(owner text NOT NULL,id text NOT NULL,snapshot text NOT NULL,PRIMARY KEY(owner,id));
CREATE TABLE taxa_jeri.customer_orders(owner text NOT NULL,order_id text NOT NULL,phone text NOT NULL,created_at bigint NOT NULL,PRIMARY KEY(owner,order_id));
CREATE TABLE taxa_jeri.emission_jobs(owner text NOT NULL,id text NOT NULL,order_id text NOT NULL,guide integer NOT NULL,period integer NOT NULL DEFAULT 0,period_start text NOT NULL,period_end text NOT NULL,stage text NOT NULL,visitor text NOT NULL,portal_status text,log text NOT NULL DEFAULT '[]',next_run_at bigint NOT NULL,created_at bigint NOT NULL,updated_at bigint NOT NULL,PRIMARY KEY(owner,id));
CREATE TABLE taxa_jeri.emission_files(owner text NOT NULL,job_id text NOT NULL,kind text NOT NULL,mime text NOT NULL,content bytea NOT NULL,created_at bigint NOT NULL,PRIMARY KEY(owner,job_id,kind));

CREATE TABLE public.otp_codes(user_id uuid,channel text,destination text,consumed_at timestamptz,invalidated_at timestamptz);
