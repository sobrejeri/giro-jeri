-- =============================================================================
-- 20270109100000_turiva_sinal_ajustavel.sql — O sinal deixa de ser 15% fixo
-- =============================================================================
-- Rodar DEPOIS de 20261229100000_turiva_sinal_da_agencia.sql.
--   • O sinal passa a ser Turiva % + agência %, com qualquer valor. Vale, nesta ordem:
--     o que a agência escolheu para o serviço, o da loja dela (plano Completo), o que o
--     Admin definiu para a agência, o do tipo de serviço e o padrão da casa (15% até
--     alguém mudar). Nunca fica abaixo da taxa da Turiva, que sai dele.
--   • bookings.sinal_bps: gravado pelo BANCO quando uma agência assume a reserva. Mudar a
--     porcentagem depois não muda reserva já aceita, e o valor nunca sobe acima do que o
--     cliente viu ao pedir. Reserva aceita antes deste arquivo continua com 15%.
--   • Pix de sinal muito pequeno vai a R$ 1,00, o mínimo do Mercado Pago.
-- Aditivo e idempotente: pode rodar mais de uma vez. O servidor antigo continua
-- funcionando depois dele.
-- =============================================================================
BEGIN;
SET LOCAL lock_timeout = '10s';

-- 1 ─ Onde cada porcentagem fica (vazio = segue a regra de cima).
ALTER TABLE public.users          ADD COLUMN IF NOT EXISTS sinal_pct numeric(5,2);
ALTER TABLE public.service_modals ADD COLUMN IF NOT EXISTS sinal_pct numeric(5,2);
ALTER TABLE public.bookings       ADD COLUMN IF NOT EXISTS sinal_bps integer;
CREATE TABLE IF NOT EXISTS public.agencia_sinais (
  operator_id  uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  service_type text NOT NULL CHECK (service_type IN ('tour', 'transfer')),
  service_id   uuid NOT NULL,
  sinal_pct    numeric(5,2) NOT NULL CHECK (sinal_pct BETWEEN 1 AND 100),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (operator_id, service_type, service_id)
);
ALTER TABLE public.agencia_sinais ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_sinal_pct_chk') THEN
    ALTER TABLE public.users ADD CONSTRAINT users_sinal_pct_chk CHECK (sinal_pct IS NULL OR sinal_pct BETWEEN 1 AND 100);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_modals_sinal_pct_chk') THEN
    ALTER TABLE public.service_modals ADD CONSTRAINT service_modals_sinal_pct_chk CHECK (sinal_pct IS NULL OR sinal_pct BETWEEN 1 AND 100);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_sinal_bps_chk') THEN
    ALTER TABLE public.bookings ADD CONSTRAINT bookings_sinal_bps_chk CHECK (sinal_bps IS NULL OR sinal_bps BETWEEN 1 AND 10000) NOT VALID;
  END IF;
END $$;
-- Quem já tem taxa própria continua com o sinal de hoje quando o padrão da casa mudar.
UPDATE public.users SET sinal_pct = greatest(platform_split_pct, coalesce((SELECT s.setting_value::numeric FROM public.system_settings s
    WHERE s.setting_key = 'payment_sinal_pct' AND s.setting_value ~ '^\d{1,3}(\.\d+)?$'), 15))
  WHERE user_type::text = 'operator' AND platform_split_pct BETWEEN 0 AND 100 AND sinal_pct IS NULL;
UPDATE public.service_modals SET sinal_pct = greatest(platform_commission_pct, coalesce((SELECT s.setting_value::numeric FROM public.system_settings s
    WHERE s.setting_key = 'payment_sinal_pct' AND s.setting_value ~ '^\d{1,3}(\.\d+)?$'), 15))
  WHERE platform_commission_pct BETWEEN 0 AND 100 AND sinal_pct IS NULL;
ALTER TABLE public.loja_pedidos DROP CONSTRAINT IF EXISTS loja_pedidos_sinal_bps_chk;
ALTER TABLE public.loja_pedidos ADD CONSTRAINT loja_pedidos_sinal_bps_chk CHECK (sinal_bps IS NULL OR sinal_bps BETWEEN 1 AND 10000);

-- 2 ─ A regra, num lugar só. `p_loja`: venda na loja própria do plano Completo, sem
-- comissão. `p_servico` pode ser o serviço ou a cotação dele. 1000 = 10%.
CREATE OR REPLACE FUNCTION public.turiva_sinal_da_agencia(p_agencia uuid, p_tipo text, p_servico uuid, p_loja boolean DEFAULT false)
RETURNS integer LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH s AS (
    SELECT CASE WHEN p_tipo = 'tour' THEN coalesce((SELECT q.tour_id FROM public.tour_quotes q WHERE q.id = p_servico), p_servico)
                ELSE coalesce((SELECT q.route_id FROM public.transfer_quotes q WHERE q.id = p_servico), p_servico) END AS id
  ), u AS (
    SELECT x.platform_split_pct AS taxa, x.sinal_pct AS sinal,
      CASE WHEN x.store_settings ? 'sinal_loja' THEN x.store_settings->>'sinal_loja'
           WHEN x.store_settings->>'sinal_pct' IN ('30', '50', '100') THEN x.store_settings->>'sinal_pct' END AS loja,
      EXISTS (SELECT 1 FROM public.agencia_mensalidades m WHERE m.operator_id = x.id AND m.pacote = 'completo'
                AND (m.vence_em IS NULL OR m.vence_em >= (now() AT TIME ZONE 'America/Fortaleza')::date))
        OR EXISTS (SELECT 1 FROM public.cooperativas c WHERE c.operator_id = x.id AND c.ativa) AS escolhe
    FROM public.users x WHERE x.id = p_agencia AND x.user_type::text = 'operator'
  ), m AS (
    SELECT sm.platform_commission_pct AS taxa, sm.sinal_pct AS sinal FROM public.service_modals sm
    WHERE sm.slug = CASE WHEN p_tipo = 'tour'
      THEN (SELECT c.modal FROM s JOIN public.tours t ON t.id = s.id JOIN public.categories c ON c.id = t.category_id)
      ELSE (SELECT t.modal FROM s JOIN public.transfer_routes r ON r.id = s.id JOIN public.transfers t ON t.id = r.transfer_id) END
  ), casa AS (
    SELECT max(c.setting_value) FILTER (WHERE c.setting_key = 'payment_split_admin_pct') AS taxa,
           max(c.setting_value) FILTER (WHERE c.setting_key = 'payment_sinal_pct') AS sinal
    FROM public.system_settings c WHERE c.setting_key IN ('payment_split_admin_pct', 'payment_sinal_pct')
      AND c.setting_value ~ '^\d{1,3}(\.\d+)?$'
  ), v AS (
    SELECT coalesce(
        (SELECT a.sinal_pct FROM public.agencia_sinais a, s, u WHERE u.escolhe AND a.operator_id = p_agencia AND a.service_type = p_tipo AND a.service_id = s.id),
        (SELECT u.loja::numeric FROM u WHERE p_loja AND u.loja ~ '^\d{1,3}(\.\d+)?$'),
        (SELECT u.sinal FROM u), (SELECT m.sinal FROM m), (SELECT casa.sinal::numeric FROM casa), 15) AS sinal,
      CASE WHEN p_loja THEN 0 ELSE coalesce((SELECT u.taxa FROM u), (SELECT m.taxa FROM m), (SELECT casa.taxa::numeric FROM casa), 0) END AS taxa
  )
  SELECT least(10000, greatest(100, round(v.sinal * 100), round(v.taxa * 100)))::integer FROM v;
$$;

-- 3 ─ Venda na loja do plano Completo: a comissão zero e o sinal do dia do pedido.
CREATE OR REPLACE FUNCTION public.turiva_loja_pedido_comissao()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.sem_comissao := EXISTS (
    SELECT 1 FROM agencia_mensalidades m
     WHERE m.operator_id = NEW.operator_id AND m.pacote = 'completo'
       AND (m.vence_em IS NULL OR m.vence_em >= (now() AT TIME ZONE 'America/Fortaleza')::date));
  NEW.sinal_bps := CASE WHEN NEW.sem_comissao THEN public.turiva_sinal_da_agencia(NEW.operator_id,
    CASE NEW.tipo WHEN 'translado' THEN 'transfer' ELSE 'tour' END, (SELECT b.service_id FROM bookings b WHERE b.id = NEW.cotacao_id), true) END;
  RETURN NEW;
END $$;

-- 4 ─ A reserva guarda o sinal de quem assumiu. O servidor grava antes o maior valor
-- que o cliente viu, e aqui ele só pode baixar. Uma falha nunca impede o aceite.
CREATE OR REPLACE FUNCTION public.turiva_reserva_sinal()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v integer;
BEGIN
  IF NEW.operator_id IS NULL OR NEW.service_type::text NOT IN ('tour', 'transfer') THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.operator_id IS NOT DISTINCT FROM OLD.operator_id THEN RETURN NEW; END IF;
  v := public.turiva_sinal_da_agencia(NEW.operator_id, NEW.service_type::text, NEW.service_id, EXISTS (
    SELECT 1 FROM public.loja_pedidos p WHERE p.cotacao_id = NEW.service_id AND p.operator_id = NEW.operator_id AND p.sem_comissao));
  NEW.sinal_bps := least(v, coalesce(NEW.sinal_bps, v));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'sinal da reserva não gravado: %', SQLERRM;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS turiva_reserva_sinal ON public.bookings;
CREATE TRIGGER turiva_reserva_sinal BEFORE INSERT OR UPDATE OF operator_id ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.turiva_reserva_sinal();

-- 5 ─ Quanto vale o sinal desta reserva: o que já foi combinado no Pix, a venda da loja,
-- o que ficou gravado no aceite (antes dele, o máximo que o cliente viu). Aceita antes
-- deste arquivo = 15%, como era.
CREATE OR REPLACE FUNCTION public.turiva_sinal_bps(bid uuid)
RETURNS integer LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce(
    (SELECT s.taxa_bps FROM public.booking_sinal_plans s WHERE s.booking_id = bid),
    (SELECT p.sinal_bps FROM public.bookings b JOIN public.loja_pedidos p ON p.cotacao_id = b.id AND p.operator_id = b.operator_id
      WHERE b.id = bid AND p.sem_comissao AND p.sinal_bps IS NOT NULL LIMIT 1),
    (SELECT b.sinal_bps FROM public.bookings b WHERE b.id = bid),
    (SELECT p.sinal_bps FROM public.bookings b JOIN public.loja_pedidos p ON p.cotacao_id = b.service_id AND p.operator_id = b.operator_id
      WHERE b.id = bid AND p.sem_comissao AND p.sinal_bps IS NOT NULL LIMIT 1),
    (SELECT public.turiva_sinal_da_agencia(NULL, b.service_type::text, b.service_id) FROM public.bookings b
      WHERE b.id = bid AND b.operator_id IS NULL AND b.service_type::text IN ('tour', 'transfer')),
    1500);
$$;
-- O mesmo em centavos: o do Pix, se já existe; senão, a porcentagem sobre o total.
CREATE OR REPLACE FUNCTION public.turiva_sinal_centavos(bid uuid)
RETURNS bigint LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce((SELECT s.sinal_centavos FROM public.booking_sinal_plans s WHERE s.booking_id = bid),
    (SELECT (round(b.total_amount * 100)::bigint * public.turiva_sinal_bps(bid) + 5000) / 10000 FROM public.bookings b WHERE b.id = bid));
$$;

-- 6 ─ Leituras em lote para as telas.
CREATE OR REPLACE FUNCTION public.turiva_sinais_das_reservas(p_ids uuid[])
RETURNS TABLE (id uuid, bps integer) LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT x, public.turiva_sinal_bps(x) FROM unnest(p_ids) x;
$$;
CREATE OR REPLACE FUNCTION public.turiva_sinais_das_agencias(p_agencias uuid[], p_tipo text, p_servico uuid)
RETURNS TABLE (id uuid, bps integer) LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT x, public.turiva_sinal_da_agencia(x, p_tipo, p_servico) FROM unnest(p_agencias) x;
$$;
CREATE OR REPLACE FUNCTION public.turiva_sinais_das_cotacoes(p_tipo text, p_ids uuid[])
RETURNS TABLE (id uuid, bps integer) LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT q.id, CASE WHEN q.booking_id IS NOT NULL THEN public.turiva_sinal_bps(q.booking_id)
    ELSE public.turiva_sinal_da_agencia(q.quem, p_tipo, q.id, EXISTS (
      SELECT 1 FROM public.loja_pedidos p WHERE p.cotacao_id = q.id AND p.operator_id = q.quem AND p.sem_comissao)) END
  FROM (SELECT t.id, t.booking_id, t.quoted_by_user_id AS quem FROM public.tour_quotes t WHERE p_tipo = 'tour' AND t.id = ANY (p_ids)
        UNION ALL
        SELECT t.id, t.booking_id, t.quoted_by_user_id FROM public.transfer_quotes t WHERE p_tipo = 'transfer' AND t.id = ANY (p_ids)) q;
$$;
-- Só os serviços em que a agência escolheu outro sinal. `p_loja`: dentro da loja dela.
CREATE OR REPLACE FUNCTION public.turiva_sinais_da_loja(p_agencia uuid, p_loja boolean)
RETURNS TABLE (id uuid, bps integer) LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT a.service_id, public.turiva_sinal_da_agencia(p_agencia, a.service_type, a.service_id, p_loja)
  FROM public.agencia_sinais a WHERE a.operator_id = p_agencia;
$$;

-- 7 ─ O Pix do sinal mostra a porcentagem com casas (7,5%) e nunca fica abaixo de R$ 1.
DO $patch$
DECLARE d text; n text;
BEGIN
  d := pg_get_functiondef('public.turiva_pix_preparar(uuid,uuid,text,bigint)'::regprocedure);
  IF position('round(taxa/100.0' IN d) = 0 THEN
    n := replace(d, $q$'pct',taxa/100,$q$, $q$'pct',round(taxa/100.0,2),$q$);
    n := replace(n, 'entrada:=(total*taxa+5000)/10000;', 'entrada:=(total*taxa+5000)/10000;'
      || ' if entrada<100 and total>=100 then taxa:=least(10000,ceil(1000000.0/total))::integer;entrada:=(total*taxa+5000)/10000;end if;');
    IF position('round(taxa/100.0' IN n) = 0 OR position('ceil(1000000.0/total)' IN n) = 0 THEN
      RAISE EXCEPTION 'turiva_pix_preparar está diferente do esperado. Nada foi alterado: envie esta mensagem ao desenvolvedor.';
    END IF;
    EXECUTE n;
  END IF;
END $patch$;

-- 8 ─ O sinal registrado pelo Admin (combinado no WhatsApp) segue a mesma porcentagem.
-- Se as funções estiverem diferentes do esperado, elas ficam como estão, com 15%.
DO $patch$
DECLARE d text; n text; e text; m text;
BEGIN
  IF to_regprocedure('public.turiva_sinal_externo(uuid,text,uuid,text,bigint,text,boolean)') IS NULL
    OR to_regprocedure('public.turiva_sinal_externo_elegivel(public.bookings,uuid)') IS NULL THEN RETURN; END IF;
  d := pg_get_functiondef('public.turiva_sinal_externo(uuid,text,uuid,text,bigint,text,boolean)'::regprocedure);
  e := pg_get_functiondef('public.turiva_sinal_externo_elegivel(public.bookings,uuid)'::regprocedure);
  IF position('turiva_sinal_centavos' IN d) > 0 THEN RETURN; END IF;
  n := replace(d, $q$'sinal',round(x.total_amount*15),'saldo',round(x.total_amount*100)-round(x.total_amount*15)$q$,
    $q$'sinal',public.turiva_sinal_centavos(x.id),'saldo',round(x.total_amount*100)-public.turiva_sinal_centavos(x.id)$q$);
  n := replace(n, 'v_sinal:=round(b.total_amount*15);', 'v_sinal:=public.turiva_sinal_centavos(b.id);');
  n := replace(n, 'v_total-v_sinal,1500,0,', 'v_total-v_sinal,public.turiva_sinal_bps(b.id),0,');
  m := replace(e, 'round(b.total_amount*15)>=100', 'public.turiva_sinal_centavos(b.id)>=100');
  IF (length(n) - length(replace(n, 'turiva_sinal_centavos', ''))) / length('turiva_sinal_centavos') <> 3
    OR position('turiva_sinal_bps' IN n) = 0 OR m = e THEN
    RAISE NOTICE 'Sinal externo: função diferente do esperado, ficou como estava.';
    RETURN;
  END IF;
  EXECUTE n;
  EXECUTE m;
END $patch$;

-- 9 ─ Só o servidor usa.
DO $$ DECLARE f text; r text; BEGIN
  FOREACH f IN ARRAY ARRAY['turiva_sinal_da_agencia(uuid,text,uuid,boolean)', 'turiva_sinal_bps(uuid)', 'turiva_sinal_centavos(uuid)',
    'turiva_sinais_das_reservas(uuid[])', 'turiva_sinais_das_agencias(uuid[],text,uuid)', 'turiva_sinais_das_cotacoes(text,uuid[])',
    'turiva_sinais_da_loja(uuid,boolean)', 'turiva_loja_pedido_comissao()', 'turiva_reserva_sinal()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM %I', f, r); END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f); END IF;
  END LOOP;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON TABLE public.agencia_sinais FROM %I', r); END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN GRANT ALL ON TABLE public.agencia_sinais TO service_role; END IF;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT to_regclass('public.agencia_sinais') IS NOT NULL
         AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'turiva_reserva_sinal' AND tgrelid = 'public.bookings'::regclass) AS sinal_ajustavel,
       position('round(taxa/100.0' IN pg_get_functiondef('public.turiva_pix_preparar(uuid,uuid,text,bigint)'::regprocedure)) > 0 AS pix_do_sinal,
       coalesce(position('turiva_sinal_centavos' IN pg_get_functiondef(to_regprocedure('public.turiva_sinal_externo(uuid,text,uuid,text,bigint,text,boolean)'))) > 0, true) AS sinal_externo;
