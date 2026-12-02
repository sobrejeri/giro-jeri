-- Conteúdo editorial complementar de atrações. Somente API com service role.
CREATE TABLE IF NOT EXISTS public.guide_place_content (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  destination_slug text NOT NULL CHECK (char_length(destination_slug) <= 100 AND destination_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  category text NOT NULL CHECK (category IN ('historia','curiosidade','natureza','cultura','visita','gastronomia','roteiro','faq')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 180),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 12000),
  source_url text,
  image_url text,
  video_url text,
  is_published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.guide_place_content ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.guide_place_content FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.guide_place_content TO service_role;
CREATE INDEX IF NOT EXISTS guide_place_content_public_idx ON public.guide_place_content(destination_slug, updated_at DESC) WHERE is_published = true;
