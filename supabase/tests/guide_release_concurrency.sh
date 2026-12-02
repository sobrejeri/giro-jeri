#!/usr/bin/env bash
# Rode no mesmo banco descartável após guide_release.sql. Requer psql no PATH.
set -euo pipefail
if [[ $(psql -XAtqc 'select current_database()') != guide_test_* ]]; then
  echo 'Escolha o banco descartável criado para guide_release.sql.' >&2
  exit 1
fi
psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
SET ROLE service_role;
INSERT INTO public.guide_destinations(slug,name,municipality,region,type,summary,source_url,sections,is_published,created_by_user_id)
VALUES ('concorrencia-guia','Teste de concorrência','Município','regiao','Local','Descrição local para teste',
 'https://example.org/teste','[{"title":"Teste A","text":"Texto para o teste A"},{"title":"Teste B","text":"Texto para o teste B"}]',
 true,'00000000-0000-4000-8000-000000000001');
SQL

# Aguarda barreiras reais (confirmação de transação aberta e lock da segunda sessão).
with_concurrent_write() {
  local first="$1" second="$2" ready output input database_session contender waiting
  coproc WRITER { psql -XqAt -v ON_ERROR_STOP=1; }
  database_session=$WRITER_PID
  output=${WRITER[0]}
  input=${WRITER[1]}
  printf "BEGIN; SET ROLE service_role; %s; SELECT 'ready';\n" "$first" >&"$input"
  IFS= read -r ready <&"$output"
  [[ "$ready" == ready ]]
  PGAPPNAME=guide_concurrent_writer psql -Xq -v ON_ERROR_STOP=1 -c "SET ROLE service_role; $second" &
  contender=$!
  waiting=false
  for ((i=0; i<100; i++)); do
    if [[ $(psql -XqAtc "select exists(select from pg_stat_activity where application_name='guide_concurrent_writer' and wait_event_type='Lock')") == t ]]; then
      waiting=true
      break
    fi
    sleep .05
  done
  printf 'COMMIT;\n\\q\n' >&"$input"
  wait "$database_session"
  wait "$contender"
  [[ "$waiting" == true ]]
}

with_concurrent_write \
  "INSERT INTO public.feed_posts(title,destination_slug) VALUES ('Post concorrente','concorrencia-guia')" \
  "UPDATE public.guide_destinations SET is_published=false WHERE slug='concorrencia-guia'"

psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
DO $$ BEGIN
  ASSERT EXISTS (SELECT FROM public.feed_posts WHERE title='Post concorrente' AND destination_slug IS NULL);
END $$;
UPDATE public.guide_destinations SET is_published=true WHERE slug='concorrencia-guia';
SQL

with_concurrent_write \
  "UPDATE public.guide_destinations SET is_published=false WHERE slug='concorrencia-guia'" \
  "DO \$\$ BEGIN
    INSERT INTO public.feed_posts(title,destination_slug) VALUES ('Vínculo vencido','concorrencia-guia');
    RAISE EXCEPTION 'Associação a destino despublicado foi aceita.';
  EXCEPTION WHEN check_violation THEN NULL; END \$\$;"

psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT FROM public.feed_posts WHERE title='Vínculo vencido');
END $$;
DELETE FROM public.guide_destinations WHERE slug='concorrencia-guia';
DELETE FROM public.feed_posts WHERE title='Post concorrente';
SQL
echo 'PASS: publicação e despublicação simultâneas em ambas as ordens.'
