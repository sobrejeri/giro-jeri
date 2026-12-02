-- O editor e a leitura pública passam pela API. A chave service_role só existe no servidor.
CREATE TABLE IF NOT EXISTS public.guide_place_content (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  destination_slug text NOT NULL CHECK (char_length(destination_slug) <= 100 AND destination_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  category text NOT NULL CHECK (category IN ('historia','curiosidade','natureza','cultura','visita','gastronomia','roteiro','faq','eventos','transporte')),
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 180),
  body text NOT NULL CHECK (char_length(trim(body)) BETWEEN 1 AND 12000),
  source_url text,
  image_url text,
  video_url text,
  is_published boolean NOT NULL DEFAULT false,
  created_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT guide_content_source_to_publish CHECK (
    NOT is_published OR (source_url IS NOT NULL AND source_url ~ '^https://[^/@[:space:]?#]+([/?#][^[:space:]]*)?$')
  )
);
ALTER TABLE public.guide_place_content ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.guide_place_content FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, DELETE ON public.guide_place_content TO service_role;
GRANT UPDATE (destination_slug,category,title,body,source_url,image_url,video_url,is_published,updated_at)
  ON public.guide_place_content TO service_role;
CREATE INDEX IF NOT EXISTS guide_place_content_public_idx
  ON public.guide_place_content(destination_slug, updated_at DESC) WHERE is_published;
CREATE INDEX IF NOT EXISTS guide_place_content_destination_idx ON public.guide_place_content(destination_slug);
CREATE INDEX IF NOT EXISTS guide_place_content_author_idx ON public.guide_place_content(created_by_user_id)
  WHERE created_by_user_id IS NOT NULL;
