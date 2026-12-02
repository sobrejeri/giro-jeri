-- Fila privada de importação. Preparada para homologação isolada;
-- aplicar via migration registrada somente após aprovação dos testes.
-- Nunca escrever manualmente em storage.objects em produção.
CREATE TABLE public.turiva_metricool_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id integer NOT NULL CHECK (brand_id IN (8523219,8247019,8527528)),
  source_url text NOT NULL,
  destination_slug text NOT NULL CHECK (char_length(destination_slug)<=100 AND destination_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 200),
  body text NOT NULL DEFAULT '' CHECK (char_length(body)<=5000),
  caption text NOT NULL CHECK (char_length(trim(caption)) BETWEEN 1 AND 300),
  credit text NOT NULL CHECK (char_length(trim(credit)) BETWEEN 1 AND 150),
  rights_confirmed boolean NOT NULL CHECK (rights_confirmed),
  actor_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  kind text NOT NULL DEFAULT 'event' CHECK(kind IN ('event','promo')),
  publish boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','processing','completed','failed')),
  claim_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz,
  error_code text CHECK (char_length(error_code)<=100),
  media_id uuid,
  post_id uuid,
  CHECK (source_url ~ ('^https://static[.]metricool[.]com/planner/[0-9]{6}/' || brand_id::text || '-file-[0-9]+[.](jpg|jpeg|png|webp|mp4|webm)$') AND char_length(source_url)<=500),
  CHECK ((status='queued')=(claim_id IS NULL)),
  CHECK ((status='completed')=(media_id IS NOT NULL AND post_id IS NOT NULL))
);
CREATE INDEX turiva_metricool_import_queue ON public.turiva_metricool_imports(created_at,id) WHERE status='queued';
ALTER TABLE public.turiva_metricool_imports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.turiva_metricool_imports FROM PUBLIC,anon,authenticated,service_role;
-- Only the database operator enqueues; the application service can claim/finalize.
GRANT SELECT, UPDATE(status,claim_id,started_at,finished_at,error_code,media_id,post_id)
  ON public.turiva_metricool_imports TO service_role;

CREATE FUNCTION public.claim_turiva_metricool_import()
RETURNS SETOF public.turiva_metricool_imports
LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
  WITH next_job AS (
    SELECT id FROM public.turiva_metricool_imports WHERE status='queued'
      ORDER BY created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED
  )
  UPDATE public.turiva_metricool_imports j
    SET status='processing',claim_id=gen_random_uuid(),started_at=now(),error_code=NULL
    FROM next_job n WHERE j.id=n.id AND j.status='queued' RETURNING j.*;
$$;
REVOKE ALL ON FUNCTION public.claim_turiva_metricool_import() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_turiva_metricool_import() TO service_role;

-- Publication and gallery row are committed in the same transaction.
-- The bytes must already have been stored using the Storage API.
CREATE FUNCTION public.finish_turiva_metricool_import(p_id uuid,p_claim uuid,p_type text,p_path text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE j public.turiva_metricool_imports%ROWTYPE;
  ext text; media_type text; media_url text;
BEGIN
  SELECT * INTO j FROM public.turiva_metricool_imports WHERE id=p_id AND claim_id=p_claim AND status='processing' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'import_claim_invalid'; END IF;
  IF NOT EXISTS (SELECT FROM public.users u WHERE u.id=j.actor_id AND u.user_type='admin' AND u.is_active)
    THEN RAISE EXCEPTION 'import_actor_invalid'; END IF;
  IF NOT j.rights_confirmed OR NOT EXISTS (SELECT FROM guide_private.destinations_keys k WHERE k.slug=j.destination_slug AND k.is_published)
    THEN RAISE EXCEPTION 'import_destination_invalid'; END IF;
  ext:=CASE p_type WHEN 'image/jpeg' THEN 'jpg' WHEN 'image/png' THEN 'png' WHEN 'image/webp' THEN 'webp' WHEN 'video/mp4' THEN 'mp4' WHEN 'video/webm' THEN 'webm' END;
  IF ext IS NULL OR p_path IS DISTINCT FROM j.destination_slug||'/'||j.id::text||'.'||ext
    THEN RAISE EXCEPTION 'import_path_invalid'; END IF;
  IF NOT EXISTS (SELECT FROM storage.objects o WHERE o.bucket_id='guide-media' AND o.name=p_path)
    THEN RAISE EXCEPTION 'import_storage_missing'; END IF;
  media_type:=split_part(p_type,'/',1);
  media_url:='https://conteudo.turivabrasil.com/api/guide-resources/'||j.destination_slug||'/media/'||j.id::text;
  INSERT INTO public.guide_destination_media(id,destination_slug,object_path,media_type,caption,credit,rights_confirmed,is_published,created_by_user_id)
    VALUES(j.id,j.destination_slug,p_path,media_type,j.caption,j.credit,true,j.publish,j.actor_id);
  INSERT INTO public.feed_posts(id,title,body,kind,destination_slug,image_url,video_url,is_published,created_by_user_id)
    VALUES(j.id,j.title,nullif(j.body,''),j.kind,j.destination_slug,
      CASE WHEN media_type='image' THEN media_url END,CASE WHEN media_type='video' THEN media_url END,j.publish,j.actor_id);
  UPDATE public.turiva_metricool_imports SET status='completed',media_id=j.id,post_id=j.id,finished_at=now()
    WHERE id=j.id AND claim_id=p_claim;
  RETURN j.id;
END $$;
REVOKE ALL ON FUNCTION public.finish_turiva_metricool_import(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.finish_turiva_metricool_import(uuid,uuid,text,text) TO service_role;
