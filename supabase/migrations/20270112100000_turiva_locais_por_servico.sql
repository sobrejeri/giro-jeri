BEGIN;
-- NULL mantém a regra anterior; uma lista substitui os municípios da categoria.
ALTER TABLE public.tours ADD COLUMN IF NOT EXISTS display_region_ids uuid[];
ALTER TABLE public.transfer_routes ADD COLUMN IF NOT EXISTS display_region_ids uuid[];
ALTER TABLE public.operator_service_preferences ADD COLUMN IF NOT EXISTS display_region_ids uuid[];
CREATE INDEX IF NOT EXISTS idx_operator_service_pref_display_regions ON public.operator_service_preferences USING gin(display_region_ids);
CREATE OR REPLACE FUNCTION public.turiva_criar_cotacoes_ida_volta(p_ator uuid,p_chave uuid,p_ida jsonb,p_volta_data date,p_volta_hora time)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE o public.transfer_quotes%ROWTYPE; g public.turiva_transfer_quote_groups%ROWTYPE; rota public.transfer_routes%ROWTYPE;
 ida uuid; volta uuid; resultado jsonb; assinatura bytea; horas integer;
BEGIN
 IF p_ator IS NULL OR p_chave IS NULL OR p_volta_data IS NULL OR p_volta_hora IS NULL
 OR jsonb_typeof(p_ida) IS DISTINCT FROM 'object' OR pg_column_size(p_ida)>16384
 OR EXISTS(SELECT FROM jsonb_object_keys(p_ida) AS k WHERE k NOT IN (
 'region_id','origin_place_id','origin_place_name','origin_latitude','origin_longitude','origin_address_text',
 'destination_place_id','destination_place_name','destination_latitude','destination_longitude','destination_address_text',
 'service_date','service_time','people_count','luggage_count','special_notes','route_id')) THEN RETURN '{"estado":"invalido"}'; END IF;
 PERFORM 1 FROM public.users WHERE id=p_ator AND is_active AND user_type='tourist' FOR SHARE;
 IF NOT FOUND THEN RETURN '{"estado":"indisponivel"}'; END IF;
 assinatura:=sha256(convert_to(jsonb_build_array(p_ida,p_volta_data,p_volta_hora)::text,'UTF8'));
 PERFORM pg_advisory_xact_lock(hashtextextended('turiva-ida-volta:'||p_ator||':'||p_chave,0));
 SELECT * INTO g FROM public.turiva_transfer_quote_groups WHERE user_id=p_ator AND request_key=p_chave;
 IF FOUND THEN
  IF g.request_hash IS DISTINCT FROM assinatura THEN RETURN '{"estado":"conflito"}'; END IF;
  SELECT quote_id INTO STRICT ida FROM public.turiva_transfer_quote_group_legs WHERE group_id=g.id AND direction='ida';
  SELECT quote_id INTO STRICT volta FROM public.turiva_transfer_quote_group_legs WHERE group_id=g.id AND direction='volta';
  RETURN public.turiva_agrupar_cotacoes_transfer(p_ator,ida,volta)||'{"novo":false}'::jsonb;
 END IF;
 BEGIN
  o:=jsonb_populate_record(null::public.transfer_quotes,p_ida);
 EXCEPTION WHEN data_exception THEN RETURN '{"estado":"invalido"}';
 END;
 IF o.region_id IS NULL OR o.service_date IS NULL OR NOT isfinite(o.service_date) OR NOT isfinite(p_volta_data)
  OR o.service_time IS NULL OR o.service_time >= time '24:00' OR p_volta_hora >= time '24:00'
  OR (p_volta_data,p_volta_hora)<=(o.service_date,o.service_time)
  OR o.people_count IS NULL OR o.people_count NOT BETWEEN 1 AND 50
  OR coalesce(o.luggage_count,0) NOT BETWEEN 0 AND 20
  OR char_length(btrim(coalesce(o.origin_place_name,'')))<2 OR char_length(btrim(coalesce(o.destination_place_name,'')))<2
  OR (o.origin_place_id IS NOT NULL AND o.origin_place_id=o.destination_place_id)
  OR coalesce(o.origin_latitude,0) NOT BETWEEN -90 AND 90 OR coalesce(o.destination_latitude,0) NOT BETWEEN -90 AND 90
  OR coalesce(o.origin_longitude,0) NOT BETWEEN -180 AND 180 OR coalesce(o.destination_longitude,0) NOT BETWEEN -180 AND 180
 THEN RETURN '{"estado":"invalido"}'; END IF;
 SELECT setting_value::int INTO horas FROM public.system_settings WHERE setting_key='transfer_min_advance_hours';
 IF (o.service_date+o.service_time) AT TIME ZONE 'America/Fortaleza' < now()+make_interval(hours=>greatest(coalesce(horas,4),0))
 THEN RETURN '{"estado":"invalido"}'; END IF;
 IF o.route_id IS NULL THEN RETURN '{"estado":"invalido"}'; END IF;
 SELECT r.* INTO rota FROM public.transfer_routes r JOIN public.transfers t ON t.id=r.transfer_id
 WHERE r.id=o.route_id AND r.is_active AND r.quote_only AND t.is_active AND EXISTS (SELECT 1 FROM public.regions z WHERE z.id=o.region_id AND z.is_active)
 AND (
   o.region_id=ANY(coalesce(r.display_region_ids, array_remove(ARRAY[t.region_id] || coalesce(t.region_ids,ARRAY[]::uuid[]),NULL)))
   OR (r.owner_operator_id IS NULL AND EXISTS (
     SELECT 1 FROM public.operator_service_preferences p JOIN public.users a ON a.id=p.operator_id
     WHERE p.entity_type='transfer' AND p.entity_id=r.id AND p.is_active
       AND o.region_id=ANY(p.display_region_ids) AND a.is_active AND a.user_type='operator' AND o.region_id=ANY(a.region_ids)
   ))
 )
 AND (r.owner_operator_id IS NULL OR EXISTS (SELECT 1 FROM public.users a WHERE a.id=r.owner_operator_id AND a.is_active AND o.region_id=ANY(a.region_ids)));
 IF NOT FOUND OR o.origin_place_name IS DISTINCT FROM rota.origin_name
  OR o.destination_place_name IS DISTINCT FROM rota.destination_name THEN RETURN '{"estado":"invalido"}'; END IF;
 INSERT INTO public.transfer_quotes(user_id,region_id,origin_place_id,origin_place_name,origin_latitude,origin_longitude,origin_address_text,destination_place_id,destination_place_name,destination_latitude,destination_longitude,destination_address_text,service_date,service_time,people_count,luggage_count,special_notes,source_channel,status,route_id)
 VALUES(p_ator,o.region_id,o.origin_place_id,o.origin_place_name,o.origin_latitude,o.origin_longitude,o.origin_address_text,o.destination_place_id,o.destination_place_name,o.destination_latitude,o.destination_longitude,o.destination_address_text,o.service_date,o.service_time,o.people_count,coalesce(o.luggage_count,0),o.special_notes,'app','pending_quote',rota.id) RETURNING id INTO ida;
 INSERT INTO public.transfer_quotes(user_id,region_id,origin_place_id,origin_place_name,origin_latitude,origin_longitude,origin_address_text,destination_place_id,destination_place_name,destination_latitude,destination_longitude,destination_address_text,service_date,service_time,people_count,luggage_count,special_notes,source_channel,status)
 VALUES(p_ator,o.region_id,o.destination_place_id,o.destination_place_name,o.destination_latitude,o.destination_longitude,o.destination_address_text,o.origin_place_id,o.origin_place_name,o.origin_latitude,o.origin_longitude,o.origin_address_text,p_volta_data,p_volta_hora,o.people_count,coalesce(o.luggage_count,0),o.special_notes,'app','pending_quote') RETURNING id INTO volta;
 resultado:=public.turiva_agrupar_cotacoes_transfer(p_ator,ida,volta);
 IF resultado->>'estado' IS DISTINCT FROM 'agrupado' THEN RAISE EXCEPTION 'Falha ao agrupar a solicitação'; END IF;
 UPDATE public.turiva_transfer_quote_groups SET request_key=p_chave,request_hash=assinatura WHERE id=(resultado->>'grupo_id')::uuid;
 RETURN resultado||jsonb_build_object('novo',true,'rota_ida',coalesce(rota.origin_name,o.origin_place_name)||' → '||coalesce(rota.destination_name,o.destination_place_name));
END $$;
REVOKE ALL ON FUNCTION public.turiva_criar_cotacoes_ida_volta(uuid,uuid,jsonb,date,time) FROM public,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.turiva_criar_cotacoes_ida_volta(uuid,uuid,jsonb,date,time) TO service_role;

NOTIFY pgrst, 'reload schema';
SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='tours' AND column_name='display_region_ids') AS passeios,
       EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='transfer_routes' AND column_name='display_region_ids') AS translados,
       EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='operator_service_preferences' AND column_name='display_region_ids') AS agencias;
COMMIT;
