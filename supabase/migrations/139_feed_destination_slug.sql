-- Nullable: preserves existing posts and permissions; no backfill by guessing names.
ALTER TABLE public.feed_posts ADD COLUMN IF NOT EXISTS destination_slug text;
ALTER TABLE public.feed_posts ADD CONSTRAINT feed_posts_destination_slug_format CHECK (destination_slug IS NULL OR (char_length(destination_slug) <= 100 AND destination_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'));
CREATE INDEX IF NOT EXISTS feed_posts_public_destination_idx ON public.feed_posts (destination_slug, created_at DESC) WHERE is_published = true AND destination_slug IS NOT NULL;
