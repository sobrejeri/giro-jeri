# Publicador Turiva — caminho Supabase + Metricool

Decisão do responsável em 02/12/2026: eliminar a dependência do Work e do plugin privado. Utilizar o conector Metricool existente e o acesso autorizado ao banco TURIVA (`poqiioyadddbuxcohwjy`). Não usar banco VentoKite.

## Fluxo proposto

1. Receber mídia autorizada e assunto na conversa exclusiva. Usar o Metricool para enviar a mídia ao canal escolhido e obter a URL do arquivo do planejador a partir do registro retornado. Confirmar que o registro é da marca correta e que a mídia é a mesma. Não inventar URL. Google 8523219, Facebook 8247019, Instagram 8527528.
2. Enviar os demais canais do Metricool, adaptando formatos, sem repetir agendamentos já confirmados. Distinguir agendamento de publicação e não presumir entrega. Para vídeo Google, tipo photo conforme suporte. Não transferir arquivos de outras marcas.
3. Resolver o slug de destino cadastrado/publicado e o responsável admin ativo explicitamente escolhido. Solicitar direitos/crédito se não conhecidos. Registrar um UUID estável por publicação. Inserir solicitação na fila privada via conector Supabase autorizado, não escrever em storage.objects nem conceder permissões públicas.
4. O processo existente do Render, com flag TURIVA_METRICOOL_IMPORT_ENABLED=true depois de homologação, reivindica uma solicitação por minuto com bloqueio concorrente, copia os bytes do CDN estático permitido para guide-media via Storage API (máx. 25 MiB; JPEG/PNG/WebP/MP4/WebM). Sem redirects, sem URLs de terceiros e sem upsert. Só o banco autorizado pode criar novas solicitações; serviço de aplicação apenas processa a fila.
5. Finalização atômica via função SECURITY INVOKER: valida autor, destino, direitos, caminho e presença do objeto; cria mídia + post com mesmo UUID e marca fila completed. publish=false é rascunho em ambos. publish=true torna ambos públicos. Sem notificações push. Consultar fila e URLs públicas para confirmar. Não repetir se concluída. Se processing/failed, investigar antes de criar outra solicitação; um upload incerto pode deixar objeto órfão privado, nunca sobrescrever nem apagar automaticamente. Nenhuma publicação em produção durante testes.
6. Registrar por canal os IDs de publicação, horários, status e links. Entrega simultânea real ainda depende dos serviços externos; não alegar transação distribuída.

## Ativação
SQL candidato: supabase/scripts/metricool_import_queue.sql. Ainda não aplicado. CI Node + PostgreSQL descartável; registrar migration após aprovação e verificar privilégios/RLS no projeto correto. Ativar flag no Render somente após migração verificada. A API de plugin anterior continua desativada. O caminho admin PR #113 continua disponível como alternativa.

Exemplo SQL de enfileiramento (valores fictícios; preencher somente após autorização e verificar autoria):
```sql
INSERT INTO public.turiva_metricool_imports
(id,brand_id,source_url,destination_slug,title,body,caption,credit,rights_confirmed,actor_id,publish)
VALUES (:request_uuid,:metricool_brand,:verified_source_url,:destination_slug,:title,:body,:caption,:credit,true,:authorized_admin_uuid,:publish)
ON CONFLICT (id) DO NOTHING;
```
Conferir campos da linha existente se houver conflito, não substituir dados. Consultar `status,media_id,post_id,error_code` por id. Um objeto privado só existe quando a Storage API de fato conclui o upload.

## Limites
O formato de URL de imagens foi observado em posts existentes da marca Google; a URL de vídeo e o transporte a partir de um anexo novo ainda precisam de teste real. Nenhum novo plano contratado; sujeito às franquias existentes do Metricool e Supabase. Não usar outras marcas ou armazenar mídia temporária de terceiros como URL final. Não publicar conteúdo fictício, não reusar imagens de posts existentes sem instrução.

## Regra permanente de distribuição interna — 02/12/2026
Toda publicação autorizada do publicador com publish=true deve aparecer na aba **Novidades** (feed_posts) e no perfil do destino em **Guia e destinos** (galeria e publicações vinculadas). A conclusão SQL é atômica: o mesmo UUID identifica a mídia e o post; não inserir outra publicação para Novidades. Validar feed público, galeria e link direto após processamento. O primeiro caso real, Lagun Beach Club, está visível nas duas áreas, conforme capturas enviadas pelo responsável. Para vídeos sem capa própria, o cartão compacto tenta mostrar um quadro inicial sem reprodução automática. Não é uma miniatura JPEG persistente; confirmar comportamento no navegador após deploy.

## SEO automático de mídias
URLs públicas descritivas em /midia-publicacao/:id/turiva-brasil-:slug-{foto|video|capa.jpg}, com checagem de publicação, destino e galeria em cada acesso. Não abrir /api/ no robots.txt e não expor Storage privado. Sitemap de imagens inclui fotos e capas geradas do publicador; sitemap-videos.xml inclui somente vídeos com capa persistente. Página de publicação usa URL rastreável, título e publisher Turiva Brasil. A capa JPEG é derivada do vídeo original pelo FFmpeg nativo do Render, mantida no bucket privado; processamento limitado, habilitado por TURIVA_PUBLISHER_POSTERS_ENABLED=true após CI/deploy. Reaproveita vídeos antigos, sem substituir capas editoriais. O arquivo físico original conserva UUID; nome descritivo é a URL pública. Conferir Search Console da propriedade de domínio e sitemaps após validação HTTP; indexação não garantida. Fonte: https://developers.google.com/search/docs/appearance/google-images e https://developers.google.com/search/docs/appearance/video.
