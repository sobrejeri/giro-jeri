BEGIN;
ALTER TABLE public.regions ADD COLUMN IF NOT EXISTS ibge_code varchar(7);
CREATE UNIQUE INDEX IF NOT EXISTS uq_turiva_region_ibge ON public.regions(ibge_code) WHERE ibge_code IS NOT NULL;

CREATE OR REPLACE FUNCTION public.turiva_regiao_agencia(
 p_agencia uuid, p_regiao uuid, p_ibge text, p_nome text, p_estado text, p_uf text,
 p_slug_base text, p_lat numeric, p_lon numeric, p_raio integer, p_timezone text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE atuais uuid[]; reg public.regions%ROWTYPE; novo boolean:=false; slug_novo text;
BEGIN
 SELECT region_ids INTO atuais FROM public.users
   WHERE id=p_agencia AND user_type='operator' AND is_active AND coalesce(operator_segment,'')<>'parking' FOR UPDATE;
 IF NOT FOUND THEN RETURN '{"estado":"indisponivel"}'::jsonb; END IF;
 IF p_regiao IS NOT NULL THEN
  SELECT * INTO reg FROM public.regions WHERE id=p_regiao;
  IF NOT FOUND THEN RETURN '{"estado":"indisponivel"}'::jsonb; END IF;
 ELSE
  IF p_ibge IS NULL OR p_ibge !~ '^\d{7}$' OR p_nome IS NULL OR char_length(p_nome) NOT BETWEEN 2 AND 100
    OR p_estado IS NULL OR char_length(p_estado) NOT BETWEEN 2 AND 60 OR p_uf IS NULL OR p_uf !~ '^[A-Z]{2}$'
    OR p_slug_base IS NULL OR p_slug_base !~ '^[a-z0-9]+(-[a-z0-9]+)*$' OR char_length(p_slug_base)>80
    OR p_lat IS NULL OR p_lat NOT BETWEEN -35 AND 6 OR p_lon IS NULL OR p_lon NOT BETWEEN -75 AND -28
    OR p_raio IS NULL OR p_raio NOT BETWEEN 5 AND 250 OR p_timezone IS NULL
  THEN RETURN '{"estado":"invalido"}'::jsonb; END IF;
  -- Horários dos pedidos hoje têm referência Fortaleza. Não ativar município
  -- de fuso diferente antes de toda a agenda suportar o respectivo fuso.
  IF NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=p_timezone) THEN RETURN '{"estado":"invalido"}'::jsonb; END IF;
  IF (now() AT TIME ZONE p_timezone) IS DISTINCT FROM (now() AT TIME ZONE 'America/Fortaleza')
    OR ((now()+interval '6 months') AT TIME ZONE p_timezone) IS DISTINCT FROM ((now()+interval '6 months') AT TIME ZONE 'America/Fortaleza')
  THEN RETURN '{"estado":"fuso"}'::jsonb; END IF;
  slug_novo:=p_slug_base||'-'||lower(p_uf);
  PERFORM pg_advisory_xact_lock(hashtextextended('turiva-regiao:'||slug_novo,0));
  -- Código do município ou slug qualificado primeiro. Reutilize aliases
  -- legados (ex. Cruz / Praia do Preá) próximos ou do mesmo estado.
  SELECT * INTO reg FROM public.regions r
   WHERE r.ibge_code=p_ibge
   OR (lower(r.slug)=slug_novo AND r.ibge_code IS NULL)
   OR (lower(r.slug)=p_slug_base AND r.ibge_code IS NULL AND
        (lower(coalesce(r.state,''))=lower(p_estado) OR
         (r.center_latitude BETWEEN p_lat-0.20 AND p_lat+0.20 AND r.center_longitude BETWEEN p_lon-0.20 AND p_lon+0.20)))
   ORDER BY (r.ibge_code=p_ibge) DESC NULLS LAST,(lower(r.slug)=slug_novo) DESC LIMIT 1;
  IF NOT FOUND THEN
   INSERT INTO public.regions(name,slug,city,state,country,timezone,currency,center_latitude,center_longitude,service_radius_km,is_active,sort_order,ibge_code)
   VALUES(p_nome,slug_novo,p_nome,p_estado,'Brasil',p_timezone,'BRL',p_lat,p_lon,p_raio,true,
     (SELECT COALESCE(max(sort_order),0)+1 FROM public.regions),p_ibge)
   ON CONFLICT (slug) DO NOTHING RETURNING * INTO reg;
   novo:=FOUND;
   IF NOT novo THEN
    SELECT * INTO reg FROM public.regions WHERE slug=slug_novo;
    IF reg.id IS NULL OR reg.ibge_code IS DISTINCT FROM p_ibge THEN RETURN '{"estado":"conflito"}'::jsonb; END IF;
   END IF;
  END IF;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=coalesce(reg.timezone,'America/Fortaleza')) THEN RETURN '{"estado":"fuso"}'::jsonb; END IF;
 IF (now() AT TIME ZONE coalesce(reg.timezone,'America/Fortaleza')) IS DISTINCT FROM (now() AT TIME ZONE 'America/Fortaleza')
 THEN RETURN '{"estado":"fuso"}'::jsonb; END IF;
 IF reg.is_active IS DISTINCT FROM true THEN RETURN '{"estado":"inativa"}'::jsonb; END IF;
 IF NOT (reg.id=ANY(coalesce(atuais,'{}'::uuid[]))) THEN
   UPDATE public.users SET region_ids=array_append(coalesce(atuais,'{}'::uuid[]),reg.id) WHERE id=p_agencia;
 END IF;
 RETURN jsonb_build_object('estado','ok','id',reg.id,'name',reg.name,'slug',reg.slug,'novo',novo);
END $$;
REVOKE ALL ON FUNCTION public.turiva_regiao_agencia(uuid,uuid,text,text,text,text,text,numeric,numeric,integer,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.turiva_regiao_agencia(uuid,uuid,text,text,text,text,text,numeric,numeric,integer,text) TO service_role;
-- A agência pode escolher quais regiões já ativas fazem parte da sua cobertura.
-- A fila de serviços assumidos e as reservas existentes não são alteradas.
CREATE OR REPLACE FUNCTION public.turiva_definir_regioes_agencia(p_agencia uuid,p_regioes uuid[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE n integer; selecionadas uuid[];
BEGIN
 PERFORM 1 FROM public.users WHERE id=p_agencia AND user_type='operator' AND is_active AND coalesce(operator_segment,'')<>'parking' FOR UPDATE;
 IF NOT FOUND THEN RETURN '{"estado":"indisponivel"}'::jsonb; END IF;
 IF p_regioes IS NULL OR cardinality(p_regioes)>500 OR array_position(p_regioes,NULL) IS NOT NULL THEN RETURN '{"estado":"invalido"}'::jsonb; END IF;
 SELECT array_agg(id ORDER BY ordem) INTO selecionadas FROM (SELECT id,min(ordem) ordem FROM unnest(p_regioes) WITH ORDINALITY AS u(id,ordem) GROUP BY id) d;
 selecionadas:=coalesce(selecionadas,'{}'::uuid[]);
 SELECT count(*) INTO n FROM public.regions r WHERE id=ANY(selecionadas) AND is_active
 AND EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=coalesce(r.timezone,'America/Fortaleza'))
 AND (now() AT TIME ZONE coalesce(r.timezone,'America/Fortaleza'))=(now() AT TIME ZONE 'America/Fortaleza')
 AND ((now()+interval '6 months') AT TIME ZONE coalesce(r.timezone,'America/Fortaleza'))=((now()+interval '6 months') AT TIME ZONE 'America/Fortaleza');
 IF n<>cardinality(selecionadas) THEN RETURN '{"estado":"invalido"}'::jsonb; END IF;
 UPDATE public.users SET region_ids=selecionadas WHERE id=p_agencia;
 RETURN jsonb_build_object('estado','ok','region_ids',selecionadas);
END $$;
REVOKE ALL ON FUNCTION public.turiva_definir_regioes_agencia(uuid,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.turiva_definir_regioes_agencia(uuid,uuid[]) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
