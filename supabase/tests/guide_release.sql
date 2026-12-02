-- psql -X -v ON_ERROR_STOP=1 -d guide_test_empty -f supabase/tests/guide_release.sql
-- Usa exclusivamente um banco descartável em cluster PostgreSQL 15+ isolado.
\set ON_ERROR_STOP on
DO $$ BEGIN
  IF current_database() NOT LIKE 'guide_test_%' OR to_regclass('public.users') IS NOT NULL
     OR to_regnamespace('auth') IS NOT NULL OR to_regnamespace('storage') IS NOT NULL THEN
    RAISE EXCEPTION 'A homologação exige um banco vazio e isolado com prefixo guide_test_.';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role BYPASSRLS; END IF;
END $$;
CREATE SCHEMA storage;
CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
CREATE TABLE storage.objects(id int GENERATED ALWAYS AS IDENTITY,bucket_id text);
CREATE TABLE public.users(id uuid PRIMARY KEY);
CREATE TABLE public.tours(id uuid PRIMARY KEY,name text,is_active boolean,short_description text);
CREATE TABLE public.feed_posts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),title text,is_published boolean NOT NULL DEFAULT true,created_at timestamptz DEFAULT now());
CREATE TABLE public.post_comments(post_id uuid);
CREATE TABLE public.post_likes(post_id uuid);
ALTER TABLE public.feed_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE POLICY public_feed_posts ON public.feed_posts FOR SELECT USING (is_published);
CREATE POLICY public_post_likes ON public.post_likes FOR SELECT USING (true);
CREATE POLICY public_post_comments ON public.post_comments FOR SELECT USING (true);
-- Simula grants mais amplos que os reais, para demonstrar a proteção do novo bucket.
CREATE POLICY test_legacy_storage_access ON storage.objects FOR ALL USING (true) WITH CHECK (true);
GRANT USAGE ON SCHEMA public,storage TO anon,authenticated,service_role;
GRANT SELECT ON public.feed_posts,public.post_comments,public.post_likes TO anon,authenticated;
GRANT SELECT,INSERT ON storage.objects TO anon,authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public,storage TO service_role;
INSERT INTO public.users VALUES ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
INSERT INTO public.feed_posts(id,title,is_published) VALUES
 ('00000000-0000-4000-8000-000000000003','Post existente',true),
 ('00000000-0000-4000-8000-000000000004','Rascunho existente',false);
INSERT INTO public.post_comments SELECT id FROM public.feed_posts;
INSERT INTO public.post_likes SELECT id FROM public.feed_posts;
INSERT INTO public.tours VALUES ('b858fdd7-b4ff-447c-b65a-f0c98be92a25','VÔO 5 MIN  - Buraco Azul',true,'Buraco Azul (localizado em Caiçara, Cruz)'),
 ('0910fa3a-2ff4-4101-b918-2c6e2a31068b','Litoral Leste Tradicional',true,'Buraco Azul sem identificação'),
 (gen_random_uuid(),'Extremo Leste — Barrinha',true,'Visite a Vila da Barrinha.'),
 (gen_random_uuid(),'Extremo Leste — Barrinha',true,'Passeio na Vila da Barrinha.');
INSERT INTO storage.objects(bucket_id) VALUES ('avatars');
\ir ../scripts/guide_release_backup.sql
\ir ../migrations/139_feed_destination_slug.sql
\ir ../migrations/140_guide_place_content.sql
\ir ../migrations/141_guide_destinations.sql
\ir ../migrations/142_guide_gallery_tours.sql

-- Aplicar de novo deve preservar alterações editoriais, inclusive a remoção de um vínculo inicial.
DO $$ BEGIN
  ASSERT EXISTS (SELECT FROM public.guide_destinations WHERE slug='arvore-da-preguica'
     AND created_by_user_id IS NULL AND is_published AND source_url LIKE 'https://www.gov.br/icmbio/%');
  ASSERT EXISTS (SELECT FROM guide_private.destinations_keys WHERE slug='arvore-da-preguica' AND is_published AND NOT is_fixed);
  ASSERT (SELECT count(*) FROM public.guide_destination_tours)=1;
  ASSERT (SELECT destination_slug FROM public.guide_destination_tours)='buraco-azul-caicara';
END $$;
UPDATE public.guide_destinations SET is_published=false WHERE slug='arvore-da-preguica';
DELETE FROM public.guide_destination_tours;
\ir ../scripts/guide_release_backup.sql
\ir ../migrations/139_feed_destination_slug.sql
\ir ../migrations/140_guide_place_content.sql
\ir ../migrations/141_guide_destinations.sql
\ir ../migrations/142_guide_gallery_tours.sql

DO $$ BEGIN
  ASSERT EXISTS (SELECT FROM public.guide_destinations WHERE slug='arvore-da-preguica' AND NOT is_published);
  ASSERT (SELECT count(*) FROM guide_private.destinations_keys WHERE is_fixed AND is_published)=13;
  ASSERT (SELECT count(*) FROM public.guide_destination_tours)=0;
  ASSERT (SELECT count(*) FROM public.feed_posts f JOIN guide_private.release_97_feed_backup b
    ON b.id=f.id WHERE b.original=(to_jsonb(f)-'destination_slug'))=2;
  ASSERT NOT has_table_privilege('service_role','guide_private.release_97_feed_backup','SELECT');
  ASSERT (SELECT count(*) FROM storage.buckets WHERE id='guide-media' AND NOT public)=1;
  ASSERT NOT has_column_privilege('service_role','public.guide_place_content','created_by_user_id','UPDATE');
  ASSERT NOT has_column_privilege('service_role','public.guide_destinations','created_by_user_id','UPDATE');
  ASSERT NOT has_column_privilege('service_role','public.guide_destination_media','object_path','UPDATE');
END $$;

SET ROLE service_role;
INSERT INTO public.guide_destinations(slug,name,municipality,region,type,summary,created_by_user_id)
VALUES ('teste-do-guia','Destino de teste','Município','regiao','Local','Resumo da homologação','00000000-0000-4000-8000-000000000001');
DO $$ BEGIN
  BEGIN
    UPDATE public.guide_destinations SET slug='novo-slug' WHERE slug='teste-do-guia';
    RAISE EXCEPTION 'Permitiu renomear slug.';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.guide_destinations(slug,name,municipality,region,type,summary,created_by_user_id)
    VALUES ('buraco-azul-castelhano','Perfil duplicado','Município','regiao','Local','Resumo de teste', '00000000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'Permitiu substituir destino fixo.';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    UPDATE public.guide_destinations SET is_published=true WHERE slug='teste-do-guia';
    RAISE EXCEPTION 'Publicou sem fonte ou seções.';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.guide_place_content(destination_slug,category,title,body,created_by_user_id,is_published)
    VALUES ('pedra-furada','curiosidade','Teste','Texto','00000000-0000-4000-8000-000000000001',true);
    RAISE EXCEPTION 'Publicou artigo sem fonte.';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.feed_posts(title,destination_slug) VALUES ('Inválido','teste-do-guia');
    RAISE EXCEPTION 'Vinculou publicação a rascunho.';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.guide_place_content(destination_slug,category,title,body,created_by_user_id)
    VALUES ('desconhecido','natureza','Teste','Texto','00000000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'Aceitou destino desconhecido.';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.guide_place_content(destination_slug,category,title,body) VALUES ('pedra-furada','natureza','Teste','Texto');
    RAISE EXCEPTION 'Aceitou conteúdo sem autor.';
  EXCEPTION WHEN not_null_violation THEN NULL; END;
END $$;
INSERT INTO public.guide_place_content(destination_slug,category,title,body,created_by_user_id)
VALUES ('teste-do-guia','transporte','Artigo em edição','Texto','00000000-0000-4000-8000-000000000001');
UPDATE public.guide_destinations SET source_url='https://example.org/fonte', is_published=true,
 sections='[{"title":"Acesso","text":"Descrição de acesso"},{"title":"História","text":"Descrição de história"}]' WHERE slug='teste-do-guia';
UPDATE public.guide_place_content SET source_url='https://example.org/fonte',is_published=true WHERE destination_slug='teste-do-guia';
INSERT INTO public.feed_posts(title,destination_slug) VALUES ('Vinculado','teste-do-guia');
INSERT INTO public.guide_destination_tours(destination_slug,tour_id)
VALUES ('teste-do-guia','b858fdd7-b4ff-447c-b65a-f0c98be92a25');
INSERT INTO public.guide_destination_media(id,destination_slug,object_path,media_type,rights_confirmed,is_published,created_by_user_id)
VALUES ('00000000-0000-4000-8000-000000000080','teste-do-guia','teste-do-guia/00000000-0000-4000-8000-000000000080.jpg','image',true,true,'00000000-0000-4000-8000-000000000002');
INSERT INTO storage.objects(bucket_id) VALUES ('guide-media');
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.guide_public_place_content)=1;
  ASSERT (SELECT count(*) FROM public.guide_public_destination_media)=1;
  ASSERT (SELECT count(*) FROM public.guide_public_destination_tours WHERE tour_name='VÔO 5 MIN  - Buraco Azul')=1;
  BEGIN UPDATE public.guide_destination_media SET rights_confirmed=false; RAISE EXCEPTION 'Publicou sem direitos.';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN UPDATE public.guide_destination_media SET pending_delete=true; RAISE EXCEPTION 'Publicou mídia pendente de remoção.';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN DELETE FROM public.guide_destinations WHERE slug='teste-do-guia'; RAISE EXCEPTION 'Excluiu destino com referências.';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
END $$;
UPDATE public.guide_destinations SET is_published=false WHERE slug='teste-do-guia';
DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT FROM public.guide_public_place_content);
  ASSERT NOT EXISTS (SELECT FROM public.guide_public_destination_media);
  ASSERT NOT EXISTS (SELECT FROM public.guide_public_destination_tours);
  ASSERT EXISTS (SELECT FROM public.feed_posts WHERE title='Vinculado' AND destination_slug IS NULL);
END $$;

SET ROLE anon;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.post_comments)=1;
  ASSERT (SELECT count(*) FROM public.post_likes)=1;
  ASSERT (SELECT count(*) FROM storage.objects)=1;
  ASSERT NOT EXISTS (SELECT FROM storage.objects WHERE bucket_id='guide-media');
  BEGIN INSERT INTO storage.objects(bucket_id) VALUES ('guide-media'); RAISE EXCEPTION 'Upload web direto permitido.';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM count(*) FROM public.guide_destinations; RAISE EXCEPTION 'Permitiu ler rascunhos.';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET ROLE authenticated;
DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT FROM storage.objects WHERE bucket_id='guide-media');
  BEGIN DELETE FROM public.guide_place_content; RAISE EXCEPTION 'Permitiu apagar sem autorização.';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM count(*) FROM public.guide_public_destination_media; RAISE EXCEPTION 'Expôs metadados do Storage.';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET ROLE service_role;
DELETE FROM public.guide_place_content;
DELETE FROM public.guide_destination_media;
DELETE FROM public.guide_destination_tours;
UPDATE public.guide_destinations SET is_published=true WHERE slug='teste-do-guia';
UPDATE public.feed_posts SET destination_slug='teste-do-guia' WHERE title='Vinculado';
DELETE FROM public.guide_destinations WHERE slug='teste-do-guia';
DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT FROM guide_private.destinations_keys WHERE slug='teste-do-guia');
  ASSERT EXISTS (SELECT FROM public.feed_posts WHERE title='Vinculado' AND destination_slug IS NULL);
END $$;
RESET ROLE;
DELETE FROM public.guide_destinations WHERE slug='arvore-da-preguica';
\ir ../migrations/141_guide_destinations.sql
DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT FROM public.guide_destinations WHERE slug='arvore-da-preguica');
  ASSERT NOT EXISTS (SELECT FROM guide_private.destinations_keys WHERE slug='arvore-da-preguica');
END $$;
-- Reconstitui os registros históricos fora da tabela ativa e confere o snapshot linha a linha.
CREATE TEMP TABLE restored_posts (LIKE public.feed_posts);
INSERT INTO restored_posts SELECT (jsonb_populate_record(NULL::public.feed_posts, b.original)).*
  FROM guide_private.release_97_feed_backup b;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM restored_posts)=2;
  ASSERT NOT EXISTS (SELECT FROM restored_posts f JOIN guide_private.release_97_feed_backup b USING(id)
                     WHERE to_jsonb(f)-'destination_slug' IS DISTINCT FROM b.original);
END $$;
SELECT 'PASS: migrações 139–142, backup/restore, reaplicação, autoria, FKs, RLS e visibilidade' AS resultado;
