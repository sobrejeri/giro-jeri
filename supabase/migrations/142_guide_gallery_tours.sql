-- Compartilha o projeto Storage do Turiva. Um bucket privado evita que uma URL
-- pública do Storage revele mídia em rascunho ou removida da galeria.
INSERT INTO storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
VALUES ('guide-media','guide-media',false,26214400,
        ARRAY['image/jpeg','image/png','image/webp','video/mp4','video/webm'])
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM storage.buckets WHERE id='guide-media' AND NOT public
      AND file_size_limit=26214400 AND allowed_mime_types @> ARRAY['image/jpeg','image/png','image/webp','video/mp4','video/webm']
      AND allowed_mime_types <@ ARRAY['image/jpeg','image/png','image/webp','video/mp4','video/webm']) THEN
    RAISE EXCEPTION 'O bucket guide-media existente é incompatível. Confira sua configuração antes de prosseguir.';
  END IF;
END $$;
-- Mesmo que uma policy permissiva mais geral seja acrescentada no futuro, as
-- roles dos visitantes não podem acessar pelo Storage os arquivos privados do Guia.
DROP POLICY IF EXISTS guide_media_server_only ON storage.objects;
CREATE POLICY guide_media_server_only ON storage.objects AS RESTRICTIVE FOR ALL TO anon,authenticated
USING (bucket_id <> 'guide-media') WITH CHECK (bucket_id <> 'guide-media');

CREATE TABLE IF NOT EXISTS public.guide_destination_media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  destination_slug text NOT NULL REFERENCES guide_private.destinations_keys(slug) ON DELETE RESTRICT,
  object_path text NOT NULL UNIQUE,
  media_type text NOT NULL CHECK (media_type IN ('image','video')),
  caption text CHECK (char_length(caption) <= 1000),
  credit text CHECK (char_length(credit) <= 300),
  rights_confirmed boolean NOT NULL DEFAULT false,
  is_published boolean NOT NULL DEFAULT false,
  pending_delete boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  created_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT is_published OR (rights_confirmed AND NOT pending_delete)),
  CHECK (split_part(object_path,'/',1)=destination_slug AND split_part(split_part(object_path,'/',2),'.',1)=id::text AND object_path ~
    '^[a-z0-9-]+/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpe?g|png|webp|mp4|webm)$'),
  CHECK ((media_type='image')=(object_path ~ '[.](jpe?g|png|webp)$'))
);
ALTER TABLE public.guide_destination_media ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.guide_destination_media FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, DELETE ON public.guide_destination_media TO service_role;
GRANT UPDATE (caption,credit,rights_confirmed,is_published,pending_delete,sort_order,updated_at)
  ON public.guide_destination_media TO service_role;
CREATE INDEX IF NOT EXISTS guide_destination_media_order_idx
  ON public.guide_destination_media(destination_slug,sort_order,id);
CREATE INDEX IF NOT EXISTS guide_media_author_idx ON public.guide_destination_media(created_by_user_id)
  WHERE created_by_user_id IS NOT NULL;
CREATE OR REPLACE TRIGGER guide_media_creator BEFORE INSERT ON public.guide_destination_media
  FOR EACH ROW EXECUTE FUNCTION guide_private.require_creator();
CREATE OR REPLACE TRIGGER guide_media_published_parent BEFORE INSERT OR UPDATE OF is_published ON public.guide_destination_media
  FOR EACH ROW WHEN (NEW.is_published) EXECUTE FUNCTION guide_private.require_published_parent();

CREATE OR REPLACE VIEW public.guide_public_destination_media WITH (security_invoker = true) AS
  SELECT m.id,m.destination_slug,m.object_path,m.media_type,m.caption,m.credit,m.sort_order
  FROM public.guide_destination_media m JOIN guide_private.destinations_keys k ON k.slug=m.destination_slug
  WHERE k.is_published AND m.is_published AND m.rights_confirmed AND NOT m.pending_delete;
REVOKE ALL ON public.guide_public_destination_media FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.guide_public_destination_media TO service_role;

DO $$
BEGIN
  IF to_regclass('public.guide_destination_tours') IS NULL THEN
    CREATE TABLE public.guide_destination_tours (
      destination_slug text NOT NULL REFERENCES guide_private.destinations_keys(slug) ON DELETE RESTRICT,
      tour_id uuid NOT NULL REFERENCES public.tours(id) ON DELETE CASCADE,
      sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (destination_slug,tour_id)
    );
    -- A descrição vigente deve citar o ponto e haver exatamente um passeio
    -- ativo correspondente. IDs são resolvidos neste catálogo. A carga única
    -- respeita futuras exclusões e não desambigua nomes pela proximidade.
    INSERT INTO public.guide_destination_tours (tour_id,destination_slug,sort_order)
    SELECT (array_agg(t.id))[1],confirmed.slug,confirmed.pos
    FROM (VALUES
      ('Extremo Leste — Barrinha','barrinha','Vila da Barrinha',0),
      ('Lagoa Azul Exclusiva','lagoa-azul','Tempo livre na Lagoa Azul',0),
      ('Lagoa do Paraíso Exclusiva','lagoa-do-paraiso','Direto para a Lagoa do Paraíso',0),
      ('Litoral Leste Tradicional','lagoa-azul','Lagoa Azul e Lagoa do Paraíso',1),
      ('Litoral Leste Tradicional','lagoa-do-paraiso','Lagoa Azul e Lagoa do Paraíso',1),
      ('Litoral Oeste — Tatajuba','mangue-seco','Mangue Seco',0),
      ('Litoral Oeste — Tatajuba','tatajuba','Lago de Tatajuba',0),
      ('VÔO 5 MIN  - Buraco Azul','buraco-azul-caicara','Buraco Azul (localizado em Caiçara, Cruz)',0)
    ) AS confirmed(tour_name,slug,description_fragment,pos)
    JOIN public.tours t ON t.name=confirmed.tour_name AND t.is_active
        AND position(confirmed.description_fragment IN t.short_description) > 0
    GROUP BY confirmed.tour_name,confirmed.slug,confirmed.pos HAVING count(*)=1;
  END IF;
END $$;
ALTER TABLE public.guide_destination_tours ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.guide_destination_tours FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,DELETE,UPDATE (sort_order) ON public.guide_destination_tours TO service_role;
CREATE INDEX IF NOT EXISTS guide_destination_tours_tour_idx ON public.guide_destination_tours(tour_id);
CREATE OR REPLACE VIEW public.guide_public_destination_tours WITH (security_invoker = true) AS
  SELECT l.destination_slug,l.tour_id,t.name AS tour_name,l.sort_order
    FROM public.guide_destination_tours l JOIN guide_private.destinations_keys k ON k.slug=l.destination_slug
    JOIN public.tours t ON t.id=l.tour_id WHERE k.is_published AND t.is_active;
REVOKE ALL ON public.guide_public_destination_tours FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.guide_public_destination_tours TO service_role;
