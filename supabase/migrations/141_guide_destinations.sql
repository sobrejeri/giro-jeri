-- O registro privado contém os endereços dos perfis. O conteúdo dos perfis fixos
-- continua no repositório; apenas o cadastro administrativo contém perfis novos.
CREATE SCHEMA IF NOT EXISTS guide_private;
REVOKE ALL ON SCHEMA guide_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA guide_private TO service_role;
CREATE TABLE IF NOT EXISTS guide_private.destinations_keys (
  slug text PRIMARY KEY,
  is_fixed boolean NOT NULL,
  is_published boolean NOT NULL,
  CHECK (NOT is_fixed OR is_published)
);
ALTER TABLE guide_private.destinations_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON guide_private.destinations_keys FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, DELETE, UPDATE (is_published) ON guide_private.destinations_keys TO service_role;

INSERT INTO guide_private.destinations_keys (slug,is_fixed,is_published)
SELECT slug,true,true FROM unnest(ARRAY[
  'pedra-furada','lagoa-do-paraiso','lagoa-azul','praia-da-malhada','serrote',
  'igreja-nossa-senhora-de-fatima','lagoa-do-amancio','mangue-seco','guriu',
  'tatajuba','barrinha','buraco-azul-caicara','buraco-azul-castelhano'
]) AS fixed(slug)
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION guide_private.valid_sections(sections jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT SET search_path = '' AS $$
  SELECT CASE WHEN jsonb_typeof(sections) <> 'array' THEN false ELSE
    jsonb_array_length(sections) <= 20 AND NOT EXISTS (
      SELECT FROM jsonb_array_elements(sections) AS e(section)
      WHERE CASE WHEN jsonb_typeof(section) <> 'object' THEN true ELSE
        (section - 'title' - 'text') <> '{}'::jsonb
        OR jsonb_typeof(section->'title') IS DISTINCT FROM 'string'
        OR jsonb_typeof(section->'text') IS DISTINCT FROM 'string'
        OR char_length(trim(section->>'title')) NOT BETWEEN 3 AND 180
        OR char_length(trim(section->>'text')) NOT BETWEEN 10 AND 6000 END
    ) AND NOT EXISTS (
      SELECT FROM jsonb_array_elements(sections) AS e(section)
      GROUP BY lower(trim(section->>'title')) HAVING count(*) > 1
    ) END
$$;

DO $install$
BEGIN
  IF to_regclass('public.guide_destinations') IS NULL THEN
    CREATE TABLE public.guide_destinations (
      slug text PRIMARY KEY CHECK (char_length(slug) BETWEEN 2 AND 100
        AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND slug NOT IN ('jericoacoara','prea','admin','api','sitemap','novo')),
      name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 150),
      municipality text NOT NULL CHECK (char_length(trim(municipality)) BETWEEN 2 AND 150),
      region text NOT NULL CHECK (region IN ('jeri','prea','regiao')),
      type text NOT NULL CHECK (char_length(trim(type)) BETWEEN 2 AND 100),
      summary text NOT NULL CHECK (char_length(trim(summary)) BETWEEN 10 AND 2000),
      sections jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (guide_private.valid_sections(sections)),
      source_url text CHECK (source_url ~ '^https://[^/@[:space:]?#]+([/?#][^[:space:]]*)?$' AND char_length(source_url) <= 2000),
      image_url text CHECK (image_url ~ '^https://[^/@[:space:]?#]+([/?#][^[:space:]]*)?$' AND char_length(image_url) <= 2000),
      is_published boolean NOT NULL DEFAULT false,
      created_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT guide_destination_source_to_publish CHECK (NOT is_published OR
        (source_url IS NOT NULL AND jsonb_array_length(sections) >= 2))
    );
    -- Conteúdo editorial de instalação, creditado à fonte oficial e sem autor
    -- humano simulado. O CRUD exige autoria nos inserts a partir desta carga.
    INSERT INTO public.guide_destinations
      (slug,name,municipality,region,type,summary,sections,source_url,is_published)
    VALUES (
      'arvore-da-preguica','Árvore da Preguiça','Parque Nacional de Jericoacoara','jeri','Atrativo natural',
      'No acesso leste do Parque Nacional de Jericoacoara, um mangue-de-botão chama a atenção pelo tronco inclinado.',
      jsonb_build_array(
        jsonb_build_object('title','Por que a árvore cresce deitada?',
          'text','O vento influencia o crescimento desse mangue-de-botão (Conocarpus erectus) e dá à árvore o aspecto de estar deitada.'),
        jsonb_build_object('title','Onde fica no parque?',
          'text','O plano de manejo do Parque Nacional de Jericoacoara situa esse exemplar na área da Estrada de Acesso Leste.')
      ),
      'https://www.gov.br/icmbio/pt-br/assuntos/biodiversidade/unidade-de-conservacao/unidades-de-biomas/marinho/lista-de-ucs/parna-de-jericoacoara/arquivos/copy3_of_encarte_4_PN_de_Jericoacoara_revisto_final.pdf#page=89',
      true
    );
    INSERT INTO guide_private.destinations_keys (slug,is_fixed,is_published)
      SELECT slug,false,is_published FROM public.guide_destinations WHERE slug='arvore-da-preguica';
  END IF;
END $install$;
ALTER TABLE public.guide_destinations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.guide_destinations FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, DELETE ON public.guide_destinations TO service_role;
GRANT UPDATE (slug,name,municipality,region,type,summary,sections,source_url,image_url,is_published,updated_at)
  ON public.guide_destinations TO service_role;
CREATE INDEX IF NOT EXISTS guide_destinations_public_idx ON public.guide_destinations(slug) WHERE is_published;

CREATE INDEX IF NOT EXISTS guide_destinations_author_idx ON public.guide_destinations(created_by_user_id)
  WHERE created_by_user_id IS NOT NULL;

CREATE OR REPLACE FUNCTION guide_private.require_creator()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.created_by_user_id IS NULL THEN
    RAISE EXCEPTION 'O cadastro deve identificar o autor.' USING ERRCODE = '23502';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER guide_destination_creator BEFORE INSERT ON public.guide_destinations
  FOR EACH ROW EXECUTE FUNCTION guide_private.require_creator();
CREATE OR REPLACE TRIGGER guide_article_creator BEFORE INSERT ON public.guide_place_content
  FOR EACH ROW EXECUTE FUNCTION guide_private.require_creator();

CREATE OR REPLACE FUNCTION guide_private.sync_destination_key()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO guide_private.destinations_keys (slug,is_fixed,is_published)
      VALUES (NEW.slug,false,NEW.is_published);
  ELSIF TG_OP = 'DELETE' THEN
    DELETE FROM guide_private.destinations_keys WHERE slug=OLD.slug AND NOT is_fixed;
  ELSIF NEW.slug IS DISTINCT FROM OLD.slug THEN
    RAISE EXCEPTION 'O endereço do destino é permanente.' USING ERRCODE = '23514';
  ELSIF NEW.is_published IS DISTINCT FROM OLD.is_published THEN
    UPDATE guide_private.destinations_keys SET is_published=NEW.is_published WHERE slug=OLD.slug AND NOT is_fixed;
    IF NOT NEW.is_published THEN
      -- O feed já permite SELECT direto de posts publicados por RLS. Remova o
      -- vínculo público na mesma transação, preservando o post e seu autor.
      UPDATE public.feed_posts SET destination_slug=NULL WHERE destination_slug=OLD.slug;
    END IF;
  END IF;
  RETURN NULL;
END $$;
CREATE OR REPLACE TRIGGER guide_destinations_sync AFTER INSERT OR UPDATE OR DELETE ON public.guide_destinations
  FOR EACH ROW EXECUTE FUNCTION guide_private.sync_destination_key();

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.feed_posts'::regclass AND conname='feed_posts_destination_fk') THEN
    ALTER TABLE public.feed_posts ADD CONSTRAINT feed_posts_destination_fk
      FOREIGN KEY (destination_slug) REFERENCES guide_private.destinations_keys(slug) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.guide_place_content'::regclass AND conname='guide_content_destination_fk') THEN
    ALTER TABLE public.guide_place_content ADD CONSTRAINT guide_content_destination_fk
      FOREIGN KEY (destination_slug) REFERENCES guide_private.destinations_keys(slug) ON DELETE RESTRICT;
  END IF;
END $$;

-- O bloqueio de linha serializa a atribuição de destino com a despublicação concorrente.
CREATE OR REPLACE FUNCTION guide_private.require_published_parent()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS (SELECT FROM guide_private.destinations_keys
      WHERE slug=NEW.destination_slug AND is_published FOR SHARE) THEN
    RAISE EXCEPTION 'O destino não está publicado.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER guide_feed_published_parent BEFORE INSERT OR UPDATE OF destination_slug ON public.feed_posts
  FOR EACH ROW WHEN (NEW.destination_slug IS NOT NULL) EXECUTE FUNCTION guide_private.require_published_parent();
CREATE OR REPLACE TRIGGER guide_article_published_parent BEFORE INSERT OR UPDATE OF destination_slug,is_published ON public.guide_place_content
  FOR EACH ROW WHEN (NEW.is_published) EXECUTE FUNCTION guide_private.require_published_parent();

CREATE OR REPLACE VIEW public.guide_public_place_content WITH (security_invoker = true) AS
  SELECT c.id,c.destination_slug,c.category,c.title,c.body,c.source_url,c.image_url,c.video_url,
         c.is_published,c.created_at,c.updated_at
    FROM public.guide_place_content c JOIN guide_private.destinations_keys k ON k.slug=c.destination_slug
   WHERE c.is_published AND k.is_published;
REVOKE ALL ON public.guide_public_place_content FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.guide_public_place_content TO service_role;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA guide_private FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA guide_private TO service_role;

-- Os grants de leitura do feed continuam iguais. A mídia social pública segue
-- a visibilidade da publicação também no acesso direto ao PostgREST.
DROP POLICY IF EXISTS guide_comments_visible_post ON public.post_comments;
CREATE POLICY guide_comments_visible_post ON public.post_comments AS RESTRICTIVE
  FOR SELECT TO anon,authenticated USING (EXISTS (
    SELECT FROM public.feed_posts p WHERE p.id=post_comments.post_id AND p.is_published
  ));
DROP POLICY IF EXISTS guide_likes_visible_post ON public.post_likes;
CREATE POLICY guide_likes_visible_post ON public.post_likes AS RESTRICTIVE
  FOR SELECT TO anon,authenticated USING (EXISTS (
    SELECT FROM public.feed_posts p WHERE p.id=post_likes.post_id AND p.is_published
  ));
