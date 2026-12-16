-- O gerador de booking_code usa bookings_seq e os gatilhos usam tabelas de public.
-- Resolver essas referências somente no fechamento, com pg_temp por último.
DO $guard$
BEGIN
  IF has_schema_privilege('anon','public','CREATE') OR has_schema_privilege('authenticated','public','CREATE') THEN
    RAISE EXCEPTION 'public deve ser protegido contra criação de objetos pelos clientes';
  END IF;
END $guard$;
ALTER FUNCTION public.turiva_fechar_cotacao_whatsapp(uuid,text,uuid,uuid,bigint,bigint,text,jsonb,jsonb)
  SET search_path TO pg_catalog, public, pg_temp;
