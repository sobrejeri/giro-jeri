-- Executar uma única vez ANTES da 139 no projeto Turiva identificado. Copia
-- a tabela que receberá a nova coluna, sem alterar nenhuma publicação.
-- A cópia, os hashes e a data ficam fora dos schemas expostos pelo PostgREST.
CREATE SCHEMA IF NOT EXISTS guide_private;
REVOKE ALL ON SCHEMA guide_private FROM PUBLIC,anon,authenticated;
DO $$
BEGIN
  IF to_regclass('guide_private.release_97_feed_backup') IS NULL THEN
    IF EXISTS (SELECT FROM pg_attribute WHERE attrelid='public.feed_posts'::regclass
               AND attname='destination_slug' AND NOT attisdropped)
       OR to_regclass('public.guide_place_content') IS NOT NULL
       OR to_regclass('public.guide_destinations') IS NOT NULL
       OR EXISTS (SELECT FROM storage.buckets WHERE id='guide-media') THEN
      RAISE EXCEPTION 'Guia já instalado parcialmente. Faça um novo snapshot dos dados existentes antes de continuar.';
    END IF;
    CREATE TABLE guide_private.release_97_feed_backup AS
      SELECT id, to_jsonb(p) AS original, now() AS saved_at
      FROM public.feed_posts p;
    ALTER TABLE guide_private.release_97_feed_backup ADD PRIMARY KEY (id);
  END IF;
END $$;
ALTER TABLE guide_private.release_97_feed_backup ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON guide_private.release_97_feed_backup FROM PUBLIC,anon,authenticated,service_role;
