-- Não inferir destinos para as publicações anteriores.
ALTER TABLE public.feed_posts ADD COLUMN IF NOT EXISTS destination_slug text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT FROM pg_constraint WHERE conrelid = 'public.feed_posts'::regclass
      AND conname = 'feed_posts_destination_slug_format'
  ) THEN
    ALTER TABLE public.feed_posts ADD CONSTRAINT feed_posts_destination_slug_format
      CHECK (destination_slug IS NULL OR (
        char_length(destination_slug) <= 100 AND destination_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
      ));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS feed_posts_public_destination_idx
  ON public.feed_posts (destination_slug, created_at DESC)
  WHERE is_published AND destination_slug IS NOT NULL;
CREATE INDEX IF NOT EXISTS feed_posts_destination_fk_idx ON public.feed_posts(destination_slug)
  WHERE destination_slug IS NOT NULL;
