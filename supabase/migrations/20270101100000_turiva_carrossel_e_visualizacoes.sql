-- Publicação em carrossel (várias fotos e vídeos) e contagem de visualizações
-- dos vídeos da Descubra. As publicações que já existem continuam iguais.
-- Pode rodar mais de uma vez.
BEGIN;

-- Lista de mídias do carrossel: [{ "type": "image"|"video", "url": "…", "poster": "…" }].
-- Só para quem tem de 2 a 10. A capa segue em image_url/video_url (a primeira).
ALTER TABLE public.feed_posts ADD COLUMN IF NOT EXISTS media jsonb;
ALTER TABLE public.feed_posts ADD COLUMN IF NOT EXISTS view_count integer NOT NULL DEFAULT 0;

ALTER TABLE public.feed_posts DROP CONSTRAINT IF EXISTS feed_posts_media_carrossel;
ALTER TABLE public.feed_posts ADD CONSTRAINT feed_posts_media_carrossel CHECK (
  CASE WHEN media IS NULL THEN TRUE
       WHEN jsonb_typeof(media) <> 'array' THEN FALSE
       ELSE jsonb_array_length(media) BETWEEN 2 AND 10 END);

-- Soma uma visualização (o app avisa a cada vez que o vídeo toca 3 segundos).
-- Só em publicação no ar e com vídeo. Não guarda quem assistiu.
CREATE OR REPLACE FUNCTION public.turiva_registrar_visualizacao(p_post uuid)
RETURNS integer LANGUAGE sql SET search_path = pg_catalog, public, pg_temp AS $$
  UPDATE public.feed_posts SET view_count = view_count + 1
   WHERE id = p_post AND is_published
     AND (video_url IS NOT NULL OR media @> '[{"type":"video"}]'::jsonb)
  RETURNING view_count;
$$;
REVOKE ALL ON FUNCTION public.turiva_registrar_visualizacao(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_registrar_visualizacao(uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
