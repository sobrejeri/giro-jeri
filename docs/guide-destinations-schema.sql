-- Proposta para próxima migração; NÃO aplicada automaticamente.
-- Gerar migração oficial no ambiente Supabase antes de implantação.
CREATE TABLE public.guide_destinations (
  slug text PRIMARY KEY CHECK (char_length(slug) BETWEEN 2 AND 100 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 150),
  municipality text NOT NULL CHECK (char_length(municipality) BETWEEN 2 AND 150),
  region text NOT NULL CHECK (region IN ('jeri','prea','regiao')),
  type text NOT NULL CHECK (char_length(type) BETWEEN 2 AND 100),
  summary text NOT NULL CHECK (char_length(summary) BETWEEN 10 AND 2000),
  sections jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(sections)='array' AND jsonb_array_length(sections)<=20),
  source_url text,
  image_url text,
  is_published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT is_published OR (source_url IS NOT NULL AND jsonb_array_length(sections)>=2))
);
ALTER TABLE public.guide_destinations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.guide_destinations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.guide_destinations TO service_role;
CREATE INDEX guide_destinations_public_idx ON public.guide_destinations(slug) WHERE is_published;
