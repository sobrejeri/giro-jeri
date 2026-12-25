-- =============================================================================
-- 20261229100000_turiva_sinal_da_agencia.sql — A agência escolhe o sinal
-- =============================================================================
-- Rodar DEPOIS de 20261227100000_turiva_planos_agencia.sql.
--   • Só no plano Completo em dia, e só na venda feita na loja da própria agência:
--     30%, 50% ou 100% do valor. Em todo o resto o sinal continua 15%.
--   • loja_pedidos.sinal_bps: gravado pelo BANCO no instante do pedido, junto com a
--     comissão zero. Trocar a porcentagem ou o plano depois não muda venda já feita.
--   • Com 100% não sobra saldo no embarque, e o serviço conclui sem registrar saldo.
-- Aditivo e idempotente: pode rodar mais de uma vez. O servidor antigo continua
-- funcionando depois dele. Se algo no banco estiver diferente do esperado, para com
-- um aviso e não muda nada.
-- =============================================================================
BEGIN;
SET LOCAL lock_timeout = '10s';

-- 1 ─ A porcentagem do dia do pedido (3000 = 30%). Vazio = 15%.
ALTER TABLE public.loja_pedidos ADD COLUMN IF NOT EXISTS sinal_bps integer;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'loja_pedidos_sinal_bps_chk') THEN
    ALTER TABLE public.loja_pedidos ADD CONSTRAINT loja_pedidos_sinal_bps_chk CHECK (sinal_bps IS NULL OR sinal_bps IN (3000, 5000, 10000));
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.turiva_loja_pedido_comissao()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.sem_comissao := EXISTS (
    SELECT 1 FROM agencia_mensalidades m
     WHERE m.operator_id = NEW.operator_id AND m.pacote = 'completo'
       AND (m.vence_em IS NULL OR m.vence_em >= (now() AT TIME ZONE 'America/Fortaleza')::date));
  NEW.sinal_bps := CASE WHEN NEW.sem_comissao THEN (
    SELECT CASE u.store_settings->>'sinal_pct' WHEN '30' THEN 3000 WHEN '50' THEN 5000 WHEN '100' THEN 10000 END
      FROM users u WHERE u.id = NEW.operator_id) END;
  RETURN NEW;
END $$;

-- 2 ─ Quanto vale o sinal desta reserva: o que já foi combinado no Pix, depois o
-- pedido da loja (enquanto quem atende é a agência dona dela), depois 15%.
CREATE OR REPLACE FUNCTION public.turiva_sinal_bps(bid uuid)
RETURNS integer LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce(
    (SELECT s.taxa_bps FROM public.booking_sinal_plans s WHERE s.booking_id = bid),
    (SELECT p.sinal_bps FROM public.bookings b JOIN public.loja_pedidos p
        ON p.tipo IN ('passeio', 'translado') AND p.cotacao_id IN (b.id, b.service_id) AND p.operator_id = b.operator_id
      WHERE b.id = bid AND p.sem_comissao AND p.sinal_bps IS NOT NULL LIMIT 1),
    1500);
$$;

-- 3 ─ O plano da reserva aceita pagamento completo (100%, sem saldo). Abaixo de
-- 100%, continua obrigatório sobrar saldo, como sempre foi.
DO $$ DECLARE c record; BEGIN
  FOR c IN SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.booking_sinal_plans'::regclass AND contype = 'c' AND conname NOT LIKE '%\_v2'
      AND (pg_get_constraintdef(oid) ~ 'saldo_centavos > 0|sinal_centavos < total_centavos|taxa_bps <= 9999')
  LOOP EXECUTE format('ALTER TABLE public.booking_sinal_plans DROP CONSTRAINT %I', c.conname); END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'booking_sinal_plans_valores_v2') THEN
    ALTER TABLE public.booking_sinal_plans ADD CONSTRAINT booking_sinal_plans_valores_v2 CHECK (
      taxa_bps BETWEEN 1 AND 10000 AND saldo_centavos >= 0 AND saldo_centavos = total_centavos - sinal_centavos
      AND (saldo_centavos > 0 OR taxa_bps = 10000));
  END IF;
END $$;

-- 4 ─ O Pix do sinal usa a porcentagem da reserva, e a conclusão não espera um
-- saldo que não existe. O resto das duas funções fica como está no banco.
DO $patch$
DECLARE d text; n text;
BEGIN
  d := pg_get_functiondef('public.turiva_pix_preparar(uuid,uuid,text,bigint)'::regprocedure);
  IF position('turiva_sinal_bps' IN d) = 0 THEN
    n := replace(d, 'escolha text;', 'escolha text; taxa integer;');
    n := replace(n, 'entrada:=(total*15+50)/100;', 'taxa:=public.turiva_sinal_bps(bid);entrada:=(total*taxa+5000)/10000;');
    n := replace(n, 'total-entrada,1500,0)', 'total-entrada,taxa,0)');
    n := replace(n, $q$'saldo',total-entrada,$q$, $q$'saldo',total-entrada,'pct',taxa/100,$q$);
    IF position('taxa integer;' IN n) = 0 OR position('taxa:=public' IN n) = 0 OR position('total-entrada,taxa,0)' IN n) = 0
      OR (length(n) - length(replace(n, $q$'pct',taxa/100,$q$, ''))) / length($q$'pct',taxa/100,$q$) <> 2 THEN
      RAISE EXCEPTION 'turiva_pix_preparar está diferente do esperado. Nada foi alterado: envie esta mensagem ao desenvolvedor.';
    END IF;
    EXECUTE n;
  END IF;

  d := pg_get_functiondef('public.turiva_etapas_sinal_operador()'::regprocedure);
  IF position('s.saldo_centavos=0' IN d) = 0 THEN
    n := replace(d, 'where r.booking_id=new.id and r.recebido_em is not null and r.valor=s.saldo_centavos)',
      'where r.booking_id=new.id and r.recebido_em is not null and r.valor=s.saldo_centavos) and not exists(select from public.booking_sinal_plans s where s.booking_id=new.id and s.saldo_centavos=0)');
    IF n = d THEN
      RAISE EXCEPTION 'turiva_etapas_sinal_operador está diferente do esperado. Nada foi alterado: envie esta mensagem ao desenvolvedor.';
    END IF;
    EXECUTE n;
  END IF;
END $patch$;

REVOKE ALL ON FUNCTION public.turiva_sinal_bps(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.turiva_loja_pedido_comissao() FROM PUBLIC;
DO $$ BEGIN
  REVOKE ALL ON FUNCTION public.turiva_sinal_bps(uuid) FROM anon, authenticated;
  REVOKE ALL ON FUNCTION public.turiva_loja_pedido_comissao() FROM anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.turiva_sinal_bps(uuid) TO service_role;
  GRANT EXECUTE ON FUNCTION public.turiva_loja_pedido_comissao() TO service_role;
EXCEPTION WHEN undefined_object THEN NULL; END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;
