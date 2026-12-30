-- Sinal dividido na hora pelo Mercado Pago, em 2 partes: a cobrança nasce na conta da
-- agência (ou da cooperativa) e a comissão da Turiva cai na conta da Turiva. Quem não
-- conectou a conta continua como antes: a Turiva recebe e repassa. Motorista, guia e
-- serviço opcional recebem no embarque, fora da plataforma.
-- Pode ser rodado mais de uma vez. Começa DESLIGADO: o Admin liga quando estiver pronto.
BEGIN;

-- 1 ─ Quem recebe cada Pix fica gravado ANTES da cobrança: consulta, cancelamento e
-- devolução precisam falar com a mesma conta, mesmo que o cadastro mude depois.
ALTER TABLE public.turiva_pix_sinal
  ADD COLUMN IF NOT EXISTS recebedor_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS recebedor_mp text,
  ADD COLUMN IF NOT EXISTS recebedor_em timestamptz,
  ADD COLUMN IF NOT EXISTS recebedor_recusou text,
  ADD COLUMN IF NOT EXISTS parte_turiva bigint,
  ADD COLUMN IF NOT EXISTS parte_pct numeric(5,2),
  ADD COLUMN IF NOT EXISTS liquido bigint,
  ADD COLUMN IF NOT EXISTS devolvido bigint;
COMMENT ON COLUMN public.turiva_pix_sinal.recebedor_mp IS 'Conta do Mercado Pago da agência que recebeu direto. Vazio = conta da Turiva.';
COMMENT ON COLUMN public.turiva_pix_sinal.parte_turiva IS 'Comissão da Turiva descontada na hora, em centavos.';
COMMENT ON COLUMN public.turiva_pix_sinal.liquido IS 'O que caiu na conta da agência, já sem a comissão e sem a taxa do Mercado Pago, em centavos.';
CREATE INDEX IF NOT EXISTS turiva_pix_sinal_recebedor ON public.turiva_pix_sinal (recebedor_id) WHERE recebedor_mp IS NOT NULL;

-- 2 ─ A primeira decisão vale: tocar duas vezes em pagar não troca a conta.
CREATE OR REPLACE FUNCTION public.turiva_pix_recebedor(tid uuid, quem uuid DEFAULT NULL, conta text DEFAULT NULL, turiva bigint DEFAULT NULL, pct numeric DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'pg_temp' AS $f$
DECLARE v public.turiva_pix_sinal%rowtype; dona uuid; entrada bigint;
BEGIN
  SELECT * INTO v FROM public.turiva_pix_sinal WHERE tentativa = tid FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF v.recebedor_em IS NULL AND v.mp IS NULL AND v.aprovado IS NULL THEN
    SELECT operator_id INTO dona FROM public.bookings WHERE id = v.booking_id;
    SELECT sinal_centavos INTO entrada FROM public.booking_sinal_plans WHERE booking_id = v.booking_id;
    IF v.teste OR quem IS NULL OR quem IS DISTINCT FROM dona OR conta IS NULL OR conta !~ '^[1-9][0-9]{0,19}$'
      OR turiva IS NULL OR turiva < 0 OR entrada IS NULL OR turiva >= entrada THEN
      UPDATE public.turiva_pix_sinal SET recebedor_em = now() WHERE tentativa = tid RETURNING * INTO v;
    ELSE
      UPDATE public.turiva_pix_sinal SET recebedor_em = now(), recebedor_id = quem, recebedor_mp = conta, parte_turiva = turiva, parte_pct = pct
        WHERE tentativa = tid RETURNING * INTO v;
    END IF;
  END IF;
  RETURN jsonb_build_object('id', v.recebedor_id, 'conta', v.recebedor_mp, 'turiva', v.parte_turiva, 'pct', v.parte_pct);
END $f$;

-- 3 ─ A conta da agência não aceitou a cobrança (sem chave Pix, por exemplo): a Turiva
-- recebe este Pix. Só enquanto não existe cobrança gravada.
CREATE OR REPLACE FUNCTION public.turiva_pix_recebedor_recusado(tid uuid, conta text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'pg_temp' AS $f$
BEGIN
  UPDATE public.turiva_pix_sinal SET recebedor_recusou = conta, recebedor_id = NULL, recebedor_mp = NULL, parte_turiva = NULL, parte_pct = NULL
    WHERE tentativa = tid AND mp IS NULL AND aprovado IS NULL AND recebedor_mp = conta;
  RETURN FOUND;
END $f$;

-- 4 ─ O que de fato caiu na conta da agência e o que já voltou para o cliente.
CREATE OR REPLACE FUNCTION public.turiva_pix_direto_valores(tid uuid, pagamento text, caiu bigint DEFAULT NULL, voltou bigint DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'pg_temp' AS $f$
BEGIN
  UPDATE public.turiva_pix_sinal SET liquido = coalesce(caiu, liquido), devolvido = greatest(coalesce(voltou, devolvido), devolvido)
    WHERE tentativa = tid AND mp = pagamento AND recebedor_mp IS NOT NULL AND coalesce(caiu, 0) >= 0 AND coalesce(voltou, 0) >= 0;
  RETURN FOUND;
END $f$;

-- 5 ─ Chave geral, desligada.
INSERT INTO public.system_settings (setting_key, setting_value, value_type, description)
VALUES ('sinal_recebimento_direto', 'false', 'boolean', 'Sinal dividido na hora pelo Mercado Pago: a agência com conta conectada recebe a parte dela direto.')
ON CONFLICT (setting_key) DO NOTHING;

-- 6 ─ Só o servidor usa.
DO $$ DECLARE f text; r text; BEGIN
  FOREACH f IN ARRAY ARRAY['turiva_pix_recebedor(uuid,uuid,text,bigint,numeric)', 'turiva_pix_recebedor_recusado(uuid,text)', 'turiva_pix_direto_valores(uuid,text,bigint,bigint)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM %I', f, r); END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f); END IF;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'turiva_pix_sinal'
          AND column_name IN ('recebedor_id', 'recebedor_mp', 'recebedor_em', 'recebedor_recusou', 'parte_turiva', 'parte_pct', 'liquido', 'devolvido')) = 8 AS conta_de_quem_recebe,
       to_regprocedure('public.turiva_pix_recebedor(uuid,uuid,text,bigint,numeric)') IS NOT NULL
         AND to_regprocedure('public.turiva_pix_recebedor_recusado(uuid,text)') IS NOT NULL
         AND to_regprocedure('public.turiva_pix_direto_valores(uuid,text,bigint,bigint)') IS NOT NULL AS divisao_na_hora,
       EXISTS (SELECT 1 FROM public.system_settings WHERE setting_key = 'sinal_recebimento_direto') AS chave_geral;
