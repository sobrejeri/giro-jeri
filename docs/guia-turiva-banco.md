# Banco do Guia Turiva

## Identificação e cópia prévia

O repositório aponta para `poqiioyadddbuxcohwjy.supabase.co`. O painel do Supabase identifica o mesmo projeto como **TURIVA**, região `sa-east-1`. Confirme os dois identificadores antes de aplicar SQL.

Execute `supabase/scripts/guide_release_backup.sql` em uma transação nesse projeto antes da migração 139. O script guarda as publicações existentes e a data da captura em `guide_private.release_97_feed_backup`. A cópia fica fora dos schemas da Data API e sem grants para os papéis da aplicação. Reexecutar o script preserva a primeira cópia. Se o Guia já existir na primeira execução, o script interrompe a operação para preservar a base que precisa de uma cópia ampliada. Os passeios e as mídias preexistentes ficam nas próprias tabelas e buckets.

Esta consulta permite conferir a cópia antes e depois da instalação. Alterações editoriais legítimas feitas entre as duas consultas também aparecem como diferenças.

```sql
SELECT count(*) AS capturados, min(b.saved_at) AS captura,
       count(*) FILTER (WHERE f.id IS NULL) AS ausentes,
       count(*) FILTER (WHERE f.id IS NOT NULL
          AND (to_jsonb(f) - 'destination_slug') IS DISTINCT FROM b.original) AS alterados
FROM guide_private.release_97_feed_backup b
LEFT JOIN public.feed_posts f ON f.id=b.id;
```

## Instalação

Aplique cada arquivo oficial em sua própria transação, pela ordem abaixo. O projeto usa arquivos numerados e o histórico remoto pode registrar sua data de aplicação juntamente com o nome.

| Migração | Alteração |
| --- | --- |
| `139_feed_destination_slug.sql` | Vínculo opcional no feed e índices |
| `140_guide_place_content.sql` | Artigos, fontes e permissões do editor |
| `141_guide_destinations.sql` | Registro de slugs, visibilidade, integridade e perfil editorial da Árvore da Preguiça |
| `142_guide_gallery_tours.sql` | Bucket privado no Storage existente, galeria e vínculos a passeios ativos |

Os 13 slugs fixos correspondem aos perfis do repositório. O perfil dinâmico inicial usa como fonte o Plano de Manejo do Parque Nacional de Jericoacoara, encarte 4, página 89 do PDF. A criação ocorreu por carga editorial identificada na migração. Os cadastros feitos pela API exigem o ID do autor. A carga de passeios consulta o catálogo local pelo nome e por um trecho da descrição do atrativo e exige correspondência única. Reaplicar as migrações preserva decisões posteriores de curadoria.

Confira os índices de publicação, os metadados do bucket, as chaves distintas de Caiçara e Castelhano e a resposta dos endpoints antes de habilitar o SEO dinâmico no Render. As consultas de auditoria podem ser executadas pelo administrador do banco.

```sql
SELECT is_fixed, is_published, count(*)
FROM guide_private.destinations_keys GROUP BY is_fixed, is_published;
SELECT destination_slug,tour_name FROM public.guide_public_destination_tours
ORDER BY destination_slug,tour_name;
SELECT id,public,file_size_limit,allowed_mime_types FROM storage.buckets WHERE id='guide-media';
SELECT schemaname, tablename, rowsecurity FROM pg_tables
WHERE schemaname='public' AND tablename IN
 ('guide_place_content','guide_destinations','guide_destination_media','guide_destination_tours');
```

## Homologação isolada

Use um cluster PostgreSQL descartável e um banco vazio com o prefixo `guide_test_`. O script configura as relações anteriores necessárias, exercita `anon`, `authenticated` e `service_role`, restaura os registros da cópia em tabela temporária e confere o conteúdo linha a linha. O segundo script exercita duas transações reais em ordem inversa e consulta a espera por bloqueio para verificar o resultado de ambas.

```sh
PGDATABASE=guide_test_empty psql -X -v ON_ERROR_STOP=1 -f supabase/tests/guide_release.sql
PGDATABASE=guide_test_empty bash supabase/tests/guide_release_concurrency.sh
```

## Reversão

1. Desative `PUBLIC_DESTINATION_SEO_ENABLED` no serviço existente. Republique a versão anterior validada no Render e no Pages. Confirme a abertura de Descubra a Vila, stories, postagens e links diretos dos serviços e a resposta 404 com `noindex` para perfis dinâmicos desativados na versão do Guia.
2. Mantenha as tabelas, os vínculos, a cópia e o bucket privado. A versão anterior pode operar com a coluna adicional anulável. Isso conserva os registros e uploads feitos após a publicação e permite retomar o Guia corrigido. Se uma migração individual falhar, sua transação inteira deve ser revertida antes de corrigir e retomar a partir dela.
3. Para revisar publicações potencialmente afetadas, reconstitua a cópia numa tabela temporária e compare o resultado antes de restaurar um registro específico. Preserve alterações legítimas posteriores e relações existentes de comentários e curtidas. A restauração da cópia em tabela temporária foi exercitada na homologação.

```sql
BEGIN;
CREATE TEMP TABLE revisao_feed_guia (LIKE public.feed_posts) ON COMMIT DROP;
INSERT INTO revisao_feed_guia
SELECT (jsonb_populate_record(NULL::public.feed_posts,b.original)).*
FROM guide_private.release_97_feed_backup b;
SELECT r.id
FROM revisao_feed_guia r LEFT JOIN public.feed_posts f USING(id)
WHERE f.id IS NULL OR (to_jsonb(f)-'destination_slug') IS DISTINCT FROM (to_jsonb(r)-'destination_slug');
ROLLBACK;
```

Se for preciso reverter apenas as políticas novas de leitura de interações, as políticas anteriores continuam instaladas. Ao remover `guide_comments_visible_post` e `guide_likes_visible_post`, comentários e curtidas de publicações em rascunho voltam a seguir as regras anteriores. A reversão da aplicação preserva a proteção atual sem essa intervenção.
