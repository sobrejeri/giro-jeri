-- Taxa Jeri integrada: apenas homologação. Nenhum boleto, Pix ou voucher oficial.
-- Reutiliza a estrutura privada existente taxa_jeri, com owner exclusivo e
-- associação ao UUID do usuário Turiva. Não altera tabelas de turismo/parking.
CREATE TABLE IF NOT EXISTS taxa_jeri.turiva_hml_owners (
  owner text NOT NULL DEFAULT 'turiva-taxajeri-hml' CHECK (owner='turiva-taxajeri-hml'),
  order_id text NOT NULL,
  user_id uuid NOT NULL,
  created_at bigint NOT NULL,
  PRIMARY KEY(owner,order_id),
  FOREIGN KEY(owner,order_id) REFERENCES taxa_jeri.emission_orders(owner,id)
);
CREATE INDEX IF NOT EXISTS turiva_hml_owners_user ON taxa_jeri.turiva_hml_owners(user_id,created_at DESC);
CREATE TABLE IF NOT EXISTS taxa_jeri.turiva_hml_notices (
  owner text NOT NULL CHECK (owner='turiva-taxajeri-hml'),
  order_id text NOT NULL,
  kind text NOT NULL CHECK(kind IN ('boleto','voucher')),
  created_at bigint NOT NULL,
  PRIMARY KEY(owner,order_id,kind),
  FOREIGN KEY(owner,order_id) REFERENCES taxa_jeri.turiva_hml_owners(owner,order_id)
);
ALTER TABLE taxa_jeri.turiva_hml_owners ENABLE ROW LEVEL SECURITY;
ALTER TABLE taxa_jeri.turiva_hml_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON taxa_jeri.turiva_hml_owners,taxa_jeri.turiva_hml_notices FROM PUBLIC,anon,authenticated;


-- Sal privado exclusivo da homologação. Não permite reidentificar o documento
-- a partir do payload/lista; nunca reutiliza as chaves de login ou pagamento.
CREATE TABLE IF NOT EXISTS taxa_jeri.turiva_hml_secret (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  salt uuid NOT NULL DEFAULT gen_random_uuid()
);
INSERT INTO taxa_jeri.turiva_hml_secret(singleton) VALUES(true) ON CONFLICT DO NOTHING;
ALTER TABLE taxa_jeri.turiva_hml_secret ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON taxa_jeri.turiva_hml_secret FROM PUBLIC,anon,authenticated,service_role;

-- Remove somente pedidos do owner de demonstração, inclusive PDF/QR,
-- identificador da conta e avisos. Os registros da Taxa Jeri legada e do
-- Turiva (reservas, pagamentos, estacionamento) não são tocados.
CREATE OR REPLACE FUNCTION public.turiva_taxa_hml_purge()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE own constant text:='turiva-taxajeri-hml'; candidate text;
  cutoff bigint := (extract(epoch from clock_timestamp())*1000)::bigint-86400000;
  removed integer:=0;
BEGIN
  FOR candidate IN SELECT order_id FROM taxa_jeri.turiva_hml_owners
    WHERE owner=own AND created_at<=cutoff ORDER BY created_at LIMIT 1000 LOOP
    IF NOT pg_try_advisory_xact_lock(hashtext(own||':'||candidate)) THEN CONTINUE; END IF;
    IF NOT EXISTS(SELECT 1 FROM taxa_jeri.turiva_hml_owners WHERE owner=own AND order_id=candidate AND created_at<=cutoff) THEN CONTINUE; END IF;
    DELETE FROM taxa_jeri.emission_files f USING taxa_jeri.emission_jobs j
      WHERE f.owner=own AND j.owner=own AND j.order_id=candidate AND f.job_id=j.id;
    DELETE FROM taxa_jeri.emission_jobs WHERE owner=own AND order_id=candidate;
    DELETE FROM taxa_jeri.turiva_hml_notices WHERE owner=own AND order_id=candidate;
    DELETE FROM taxa_jeri.customer_orders WHERE owner=own AND order_id=candidate;
    DELETE FROM taxa_jeri.turiva_hml_owners WHERE owner=own AND order_id=candidate;
    DELETE FROM taxa_jeri.emission_orders WHERE owner=own AND id=candidate;
    removed:=removed+1;
  END LOOP;
  RETURN removed;
END $$;
REVOKE ALL ON FUNCTION public.turiva_taxa_hml_purge() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_taxa_hml_purge() TO service_role;

-- O prazo de acesso é absoluto (24 h). A limpeza física roda a cada 15
-- minutos no DB, independentemente de o Render estar acordado, quando pg_cron
-- já está instalado. A habilitação da homologação exige verificação do job.
-- Nada é provisionado automaticamente.
DO $$
BEGIN
  IF to_regprocedure('cron.schedule(text,text,text)') IS NOT NULL THEN
    EXECUTE 'SELECT cron.schedule($1,$2,$3)' USING 'turiva-taxa-hml-purge','*/15 * * * *','SELECT public.turiva_taxa_hml_purge()';
  END IF;
END $$;

-- Retorna somente resumo e estado dos documentos; CPF/passaporte nunca
-- aparecem no payload de lista. O arquivo exige autorização própria.
CREATE OR REPLACE FUNCTION public.turiva_taxa_hml_list(p_actor uuid, p_admin boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE autorizado boolean;
BEGIN
  SELECT EXISTS(SELECT 1 FROM public.users WHERE id=p_actor AND is_active=true AND user_type::text='admin') INTO autorizado;
  IF NOT autorizado THEN RAISE EXCEPTION 'TAXA_FORBIDDEN' USING ERRCODE='42501'; END IF;
  PERFORM public.turiva_taxa_hml_purge();
  RETURN COALESCE((
    SELECT jsonb_agg(x.obj ORDER BY x.created_at DESC) FROM (
      SELECT a.created_at,
        jsonb_build_object('id',a.order_id,'snapshot',e.snapshot::jsonb,
          'jobs',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',j.id,'guide',j.guide,'stage',j.stage,
            'name',j.visitor::jsonb->>'name','start',j.period_start,'end',j.period_end,
            'hasBoleto',EXISTS(SELECT 1 FROM taxa_jeri.emission_files f WHERE f.owner=j.owner AND f.job_id=j.id AND f.kind='boleto'),
            'hasVoucher',j.stage='done' AND EXISTS(SELECT 1 FROM taxa_jeri.emission_files f WHERE f.owner=j.owner AND f.job_id=j.id AND f.kind='voucher')
          ) ORDER BY j.guide) FROM taxa_jeri.emission_jobs j WHERE j.owner=a.owner AND j.order_id=a.order_id),'[]'::jsonb),
          'notices',COALESCE((SELECT jsonb_agg(n.kind ORDER BY n.created_at) FROM taxa_jeri.turiva_hml_notices n WHERE n.owner=a.owner AND n.order_id=a.order_id),'[]'::jsonb)) obj
      FROM taxa_jeri.turiva_hml_owners a JOIN taxa_jeri.emission_orders e ON e.owner=a.owner AND e.id=a.order_id
      WHERE a.owner='turiva-taxajeri-hml' AND a.created_at>((extract(epoch from clock_timestamp())*1000)::bigint-86400000) AND (p_admin OR a.user_id=p_actor)
      ORDER BY a.created_at DESC LIMIT 100
    ) x),'[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.turiva_taxa_hml_submit(p_actor uuid,p_order uuid,p_arrival date,p_departure date,p_visitors jsonb,p_count integer,p_excluded integer,p_consent boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  own constant text := 'turiva-taxajeri-hml'; phone text; n integer; v jsonb;
  n_now bigint := (extract(epoch from clock_timestamp())*1000)::bigint;
  n_guide integer := 0; snap jsonb; existing uuid; pepper text; fingerprint text;
BEGIN
  SELECT regexp_replace(coalesce(u.phone_e164,u.phone,''),'[^0-9]','','g') INTO phone
    FROM public.users u WHERE u.id=p_actor AND u.is_active=true AND u.phone_verified=true AND u.user_type::text='admin';
  IF phone IS NULL OR phone !~ '^[0-9]{10,15}$' THEN RAISE EXCEPTION 'TAXA_PHONE_REQUIRED' USING ERRCODE='42501'; END IF;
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

-- Apenas simulação manual pelo administrador. Não há acesso à Prefeitura,
-- geração de referência oficial, carteira, gateway ou confirmação real.
CREATE OR REPLACE FUNCTION public.turiva_taxa_hml_advance(p_actor uuid,p_order uuid,p_kind text,p_documents jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE own constant text:='turiva-taxajeri-hml'; expected text; target text; new_status text;
  n integer; doc jsonb; b bytea; snap jsonb; n_now bigint:=(extract(epoch from clock_timestamp())*1000)::bigint;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.users WHERE id=p_actor AND is_active=true AND user_type::text='admin') THEN RAISE EXCEPTION 'TAXA_FORBIDDEN' USING ERRCODE='42501'; END IF;
  IF p_kind IS NULL OR p_kind NOT IN ('boleto','voucher') OR jsonb_typeof(p_documents) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'TAXA_INVALID' USING ERRCODE='22023'; END IF;
  PERFORM public.turiva_taxa_hml_purge();
  expected:=CASE p_kind WHEN 'boleto' THEN 'generate' ELSE 'payment' END;
  target:=CASE p_kind WHEN 'boleto' THEN 'payment' ELSE 'done' END;
  new_status:=CASE p_kind WHEN 'boleto' THEN 'boleto' ELSE 'done' END;
  PERFORM pg_advisory_xact_lock(hashtext(own||':'||p_order::text));
  SELECT e.snapshot::jsonb INTO snap FROM taxa_jeri.emission_orders e JOIN taxa_jeri.turiva_hml_owners a ON a.owner=e.owner AND a.order_id=e.id
     WHERE e.owner=own AND e.id=p_order::text AND a.created_at>n_now-86400000;
  IF NOT FOUND THEN RAISE EXCEPTION 'TAXA_NOT_FOUND' USING ERRCODE='P0002'; END IF;
  SELECT count(*) INTO n FROM taxa_jeri.emission_jobs WHERE owner=own AND order_id=p_order::text;
  IF n=0 OR jsonb_array_length(p_documents)<>n OR
    (SELECT count(DISTINCT x->>'id') FROM jsonb_array_elements(p_documents)x)<>n OR
    EXISTS(SELECT 1 FROM taxa_jeri.emission_jobs WHERE owner=own AND order_id=p_order::text AND stage<>expected)
  THEN RAISE EXCEPTION 'TAXA_STAGE' USING ERRCODE='23505'; END IF;
  FOR doc IN SELECT x FROM jsonb_array_elements(p_documents)x LOOP
    IF NOT EXISTS(SELECT 1 FROM taxa_jeri.emission_jobs WHERE owner=own AND order_id=p_order::text AND id=doc->>'id')
      OR length(coalesce(doc->>'content','')) NOT BETWEEN 100 AND 300000 THEN RAISE EXCEPTION 'TAXA_INVALID' USING ERRCODE='22023'; END IF;
    b:=decode(doc->>'content','base64');
    IF substring(b FROM 1 FOR 5)<>convert_to('%PDF-','UTF8') THEN RAISE EXCEPTION 'TAXA_INVALID' USING ERRCODE='22023'; END IF;
    INSERT INTO taxa_jeri.emission_files(owner,job_id,kind,mime,content,created_at) VALUES(own,doc->>'id',p_kind,'application/pdf',b,n_now);
  END LOOP;
  UPDATE taxa_jeri.emission_jobs SET stage=target,portal_status='SIMULADO SEM VALIDADE',updated_at=n_now WHERE owner=own AND order_id=p_order::text;
  snap:=jsonb_set(snap,'{order,status}',to_jsonb(new_status));
  snap:=jsonb_set(snap,'{order,guides}',(SELECT jsonb_agg(x||jsonb_build_object('status',new_status)) FROM jsonb_array_elements(snap#>'{order,guides}')x));
  UPDATE taxa_jeri.emission_orders SET snapshot=snap::text WHERE owner=own AND id=p_order::text;
  INSERT INTO taxa_jeri.turiva_hml_notices(owner,order_id,kind,created_at) VALUES(own,p_order::text,p_kind,n_now);
  RETURN snap;
END $$;

CREATE OR REPLACE FUNCTION public.turiva_taxa_hml_document(p_actor uuid,p_job uuid,p_kind text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE doc jsonb;
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN ('boleto','voucher') THEN RETURN NULL; END IF;
  PERFORM public.turiva_taxa_hml_purge();
  SELECT jsonb_build_object('mime',f.mime,'content',encode(f.content,'base64')) INTO doc
  FROM taxa_jeri.emission_files f
  JOIN taxa_jeri.emission_jobs j ON j.owner=f.owner AND j.id=f.job_id
  JOIN taxa_jeri.turiva_hml_owners a ON a.owner=j.owner AND a.order_id=j.order_id
  JOIN public.users u ON u.id=p_actor AND u.is_active=true AND u.user_type::text='admin'
  WHERE f.owner='turiva-taxajeri-hml' AND f.job_id=p_job::text AND f.kind=p_kind
    AND a.created_at>((extract(epoch from clock_timestamp())*1000)::bigint-86400000) AND (a.user_id=p_actor OR u.user_type::text='admin')
    AND (p_kind='boleto' OR j.stage='done');
  RETURN doc;
END $$;

-- As funções não podem ser invocadas diretamente pelo turista ou operador.
REVOKE ALL ON FUNCTION public.turiva_taxa_hml_list(uuid,boolean),public.turiva_taxa_hml_submit(uuid,uuid,date,date,jsonb,integer,integer,boolean),public.turiva_taxa_hml_advance(uuid,uuid,text,jsonb),public.turiva_taxa_hml_document(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_taxa_hml_list(uuid,boolean),public.turiva_taxa_hml_submit(uuid,uuid,date,date,jsonb,integer,integer,boolean),public.turiva_taxa_hml_advance(uuid,uuid,text,jsonb),public.turiva_taxa_hml_document(uuid,uuid,text) TO service_role;
