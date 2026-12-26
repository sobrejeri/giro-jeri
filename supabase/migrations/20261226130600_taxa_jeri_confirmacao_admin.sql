-- Prova recente de posse do WhatsApp do próprio Admin, sem mexer no login.
CREATE OR REPLACE FUNCTION public.turiva_taxa_hml_contact(p_actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u record; phone text; e164 text; verified boolean;
BEGIN
 SELECT users.phone AS phone_raw,phone_e164,phone_verified INTO u FROM public.users WHERE id=p_actor AND is_active AND user_type::text='admin';
 IF NOT FOUND THEN RAISE EXCEPTION 'TAXA_FORBIDDEN' USING ERRCODE='42501'; END IF;
 phone:=regexp_replace(coalesce(nullif(trim(u.phone_raw),''),u.phone_e164,''),'[^0-9]','','g');
 IF length(phone) IN (10,11) THEN phone:='55'||phone; END IF;
 IF phone !~ '^[0-9]{12,15}$' THEN RETURN jsonb_build_object('verified',false,'phone',null); END IF;
 e164:=regexp_replace(coalesce(u.phone_e164,''),'[^0-9]','','g');
 verified:=coalesce(u.phone_verified AND e164=phone,false) OR EXISTS(SELECT 1 FROM public.otp_codes o WHERE o.user_id=p_actor AND o.channel::text='whatsapp' AND o.consumed_at>now()-interval '24 hours' AND o.invalidated_at IS NULL AND regexp_replace(o.destination,'[^0-9]','','g')=phone);
 RETURN jsonb_build_object('verified',verified,'phone',phone);
END $$;
REVOKE ALL ON FUNCTION public.turiva_taxa_hml_contact(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_taxa_hml_contact(uuid) TO service_role;
CREATE OR REPLACE FUNCTION public.turiva_taxa_hml_submit(p_actor uuid,p_order uuid,p_arrival date,p_departure date,p_visitors jsonb,p_count integer,p_excluded integer,p_consent boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  own constant text := 'turiva-taxajeri-hml'; phone text; n integer; v jsonb;
  n_now bigint := (extract(epoch from clock_timestamp())*1000)::bigint;
  n_guide integer := 0; snap jsonb; existing uuid; pepper text; fingerprint text;
BEGIN
  SELECT c->>'phone' INTO phone FROM (SELECT public.turiva_taxa_hml_contact(p_actor) c) x WHERE (c->>'verified')::boolean;
  IF phone IS NULL THEN RAISE EXCEPTION 'TAXA_PHONE_REQUIRED' USING ERRCODE='42501'; END IF;
  IF p_order IS NULL OR NOT coalesce(p_consent,false) OR p_arrival IS NULL OR p_departure IS NULL
    OR p_arrival < (now() AT TIME ZONE 'America/Fortaleza')::date OR p_departure-p_arrival NOT BETWEEN 0 AND 9
    OR jsonb_typeof(p_visitors) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'TAXA_INVALID' USING ERRCODE='22023'; END IF;
  PERFORM public.turiva_taxa_hml_purge();
  SELECT salt::text INTO STRICT pepper FROM taxa_jeri.turiva_hml_secret WHERE singleton;
  n := jsonb_array_length(p_visitors);
  IF n NOT BETWEEN 1 AND 12 OR p_count IS NULL OR p_excluded IS NULL OR p_count NOT BETWEEN 1 AND 12 OR p_excluded<0 OR p_count<>n+p_excluded THEN
    RAISE EXCEPTION 'TAXA_INVALID' USING ERRCODE='22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext(own||':'||p_order::text));
  SELECT user_id INTO existing FROM taxa_jeri.turiva_hml_owners WHERE owner=own AND order_id=p_order::text;
  IF FOUND THEN
    IF existing<>p_actor THEN RAISE EXCEPTION 'TAXA_DUPLICATE' USING ERRCODE='23505'; END IF;
    RETURN (SELECT snapshot::jsonb FROM taxa_jeri.emission_orders WHERE owner=own AND id=p_order::text);
  END IF;
  IF (SELECT count(DISTINCT (x->>'docType')||(x->>'docNumber')) FROM jsonb_array_elements(p_visitors) x)<>n THEN
    RAISE EXCEPTION 'TAXA_DUPLICATE_DOC' USING ERRCODE='23505'; END IF;
  FOR v IN SELECT x FROM jsonb_array_elements(p_visitors) x ORDER BY (x->>'docType')||(x->>'docNumber') LOOP
    IF v->>'docType' NOT IN ('CPF','PASSAPORTE') OR length(coalesce(v->>'docNumber','')) NOT BETWEEN 5 AND 20 OR length(coalesce(v->>'name','')) NOT BETWEEN 3 AND 50
    THEN RAISE EXCEPTION 'TAXA_INVALID' USING ERRCODE='22023'; END IF;
    fingerprint:=encode(sha256(convert_to(pepper||':'||(v->>'docType')||':'||(v->>'docNumber'),'UTF8')),'hex');
    PERFORM pg_advisory_xact_lock(hashtext(own||':'||fingerprint));
    IF EXISTS(SELECT 1 FROM taxa_jeri.emission_jobs j WHERE j.owner=own AND j.stage<>'cancelled'
     AND j.visitor::jsonb->>'docFingerprint'=fingerprint
     AND EXISTS(SELECT 1 FROM taxa_jeri.turiva_hml_owners a WHERE a.owner=j.owner AND a.order_id=j.order_id AND a.created_at>n_now-86400000)
     AND j.period_start<=p_departure::text AND j.period_end>=p_arrival::text)
    THEN RAISE EXCEPTION 'TAXA_DUPLICATE_DOC' USING ERRCODE='23505'; END IF;
  END LOOP;
  snap:=jsonb_build_object('id',p_order,'arrival',p_arrival,'departure',p_departure,'count',p_count,'order',
    jsonb_build_object('id',p_order,'mode','boleto','environment','homologacao','status','queued','payable',n,'excluded',p_excluded,'prices',
      jsonb_build_object('base',4150,'included',10,'extra',415,'service',0,'commission',0),'guides',
      (SELECT jsonb_agg(jsonb_build_object('name',x->>'name','status','queued')) FROM jsonb_array_elements(p_visitors) x)));
  INSERT INTO taxa_jeri.emission_orders(owner,id,snapshot) VALUES(own,p_order::text,snap::text);
  INSERT INTO taxa_jeri.turiva_hml_owners(owner,order_id,user_id,created_at) VALUES(own,p_order::text,p_actor,n_now);
  -- A conta Turiva já identifica o titular; não duplicar telefone ou e-mail.
  -- HML não precisa persistir CPF/passaporte, endereço, nascimento, condição, gênero ou hospedagem.
  FOR v IN SELECT x FROM jsonb_array_elements(p_visitors) x LOOP
    fingerprint:=encode(sha256(convert_to(pepper||':'||(v->>'docType')||':'||(v->>'docNumber'),'UTF8')),'hex');
    INSERT INTO taxa_jeri.emission_jobs(owner,id,order_id,guide,period,period_start,period_end,stage,visitor,log,next_run_at,created_at,updated_at)
      VALUES(own,gen_random_uuid()::text,p_order::text,n_guide,0,p_arrival::text,p_departure::text,'generate',
        jsonb_build_object('name',v->>'name','docFingerprint',fingerprint)::text,'[]',n_now,n_now,n_now);
    n_guide:=n_guide+1;
  END LOOP;
  RETURN snap;
END $$;

NOTIFY pgrst, 'reload schema';
