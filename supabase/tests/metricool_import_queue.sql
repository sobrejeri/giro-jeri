-- Only in a disposable PostgreSQL cluster. Storage metadata below is a TEST stub.
\set ON_ERROR_STOP on
\ir guide_release.sql
ALTER TABLE public.users ADD COLUMN user_type text DEFAULT 'admin', ADD COLUMN is_active boolean DEFAULT true;
ALTER TABLE public.feed_posts ADD COLUMN body text, ADD COLUMN kind text, ADD COLUMN image_url text, ADD COLUMN video_url text, ADD COLUMN created_by_user_id uuid;
ALTER TABLE storage.objects ADD COLUMN name text;
\ir ../scripts/metricool_import_queue.sql
DO $$ BEGIN
  ASSERT NOT has_table_privilege('anon','public.turiva_metricool_imports','SELECT');
  ASSERT NOT has_table_privilege('authenticated','public.turiva_metricool_imports','INSERT');
  ASSERT NOT has_table_privilege('service_role','public.turiva_metricool_imports','INSERT');
  ASSERT NOT has_function_privilege('authenticated','public.claim_turiva_metricool_import()','EXECUTE');
  ASSERT NOT has_function_privilege('anon','public.finish_turiva_metricool_import(uuid,uuid,text,text)','EXECUTE');
END $$;
INSERT INTO public.turiva_metricool_imports(id,brand_id,source_url,destination_slug,title,caption,credit,rights_confirmed,actor_id,publish)
VALUES ('00000000-0000-4000-8000-000000000111',8523219,'https://static.metricool.com/planner/202612/8523219-file-123.jpeg','pedra-furada','Teste isolado','Foto','Autor',true,'00000000-0000-4000-8000-000000000001',true),
('00000000-0000-4000-8000-000000000112',8247019,'https://static.metricool.com/planner/202612/8247019-file-456.mp4','pedra-furada','Rascunho isolado','Vídeo','Autor',true,'00000000-0000-4000-8000-000000000001',false);
DO $$ BEGIN
  BEGIN
    INSERT INTO public.turiva_metricool_imports(brand_id,source_url,destination_slug,title,caption,credit,rights_confirmed)
    VALUES (8523219,'https://example.org/file.jpg','pedra-furada','Inválido','Foto','Autor',true);
    RAISE EXCEPTION 'source accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
SET ROLE service_role;
DO $$ DECLARE j public.turiva_metricool_imports%ROWTYPE; v public.turiva_metricool_imports%ROWTYPE;
BEGIN
  SELECT * INTO j FROM public.claim_turiva_metricool_import();
  SELECT * INTO v FROM public.claim_turiva_metricool_import();
  ASSERT j.id IS DISTINCT FROM v.id;
  ASSERT NOT EXISTS (SELECT FROM public.claim_turiva_metricool_import());
  BEGIN PERFORM public.finish_turiva_metricool_import(j.id,j.claim_id,'image/jpeg','wrong/path.jpg'); RAISE EXCEPTION 'wrong path accepted';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='import_path_invalid'; END;
  BEGIN PERFORM public.finish_turiva_metricool_import(j.id,j.claim_id,'image/jpeg','pedra-furada/'||j.id||'.jpg'); RAISE EXCEPTION 'missing object accepted';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='import_storage_missing'; END;
  ASSERT NOT EXISTS (SELECT FROM public.feed_posts WHERE id=j.id);
  -- Test-only simulated storage record; production worker must use Storage API.
  INSERT INTO storage.objects(bucket_id,name) VALUES ('guide-media','pedra-furada/'||j.id||'.jpg'),('guide-media','pedra-furada/'||v.id||'.mp4');
  ASSERT public.finish_turiva_metricool_import(j.id,j.claim_id,'image/jpeg','pedra-furada/'||j.id||'.jpg')=j.id;
  ASSERT EXISTS(SELECT FROM public.feed_posts WHERE id=j.id AND is_published AND image_url LIKE 'https://conteudo.turivabrasil.com/%');
  ASSERT EXISTS(SELECT FROM public.guide_public_destination_media WHERE id=j.id);
  ASSERT public.finish_turiva_metricool_import(v.id,v.claim_id,'video/mp4','pedra-furada/'||v.id||'.mp4')=v.id;
  ASSERT EXISTS(SELECT FROM public.feed_posts WHERE id=v.id AND NOT is_published AND video_url IS NOT NULL);
  ASSERT NOT EXISTS(SELECT FROM public.guide_public_destination_media WHERE id=v.id);
  BEGIN PERFORM public.finish_turiva_metricool_import(j.id,j.claim_id,'image/jpeg','pedra-furada/'||j.id||'.jpg'); RAISE EXCEPTION 'duplicate accepted';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='import_claim_invalid'; END;
  ASSERT (SELECT count(*) FROM public.turiva_metricool_imports WHERE status='completed')=2;
END $$;
RESET ROLE;
SELECT 'PASS: import queue privileges, claims, atomic finish, private draft and duplicate rejection' AS resultado;
