# Publicador Turiva — integração privada (Issue #110)

O Metricool tem três marcas confirmadas em 02/12/2026: Google Negócios — TURIVA BRASIL, ID 8523219; Facebook — TURIVA BRASIL, ID 8247019, página 101526412496637; Instagram — @turivaoficial, ID 8527528. O ChatGPT deve coordenar os quatro canais, sem pedir token do Metricool e sem contratar novo plano. Esta API é somente a parte Turiva.

## Ativação (não ativada por padrão)

- `TURIVA_PUBLISHER_ENABLED=true` após homologação.
- `TURIVA_PUBLISHER_ACTOR_ID`: UUID de um administrador ativo, selecionado pelo responsável. Não use auth_id.
- `TURIVA_PUBLISHER_TOKEN_SHA256`: SHA-256 hexadecimal de token aleatório de 32 bytes (base64url, 43 caracteres). Gere localmente; guarde o token apenas no cofre do plugin e o hash no Render. Nunca commit, chat, logs ou URL. Revogar: desabilitar ou trocar hash. Não utilizar JWT admin nem service_role como token do publicador.

Servidor: https://conteudo.turivabrasil.com/api/publisher. Enviar Authorization: Bearer <token> em todas as rotas. O token não autentica em outros endpoints.

## Operações

1. GET /status verifica autenticação e limite 25 MiB.
2. Consultar destinos publicados no Guia existente e escolher slug correto.
3. POST /gallery/admin/{slug}/media?upload_id={uuid}&caption={texto}&credit={autor}&rights_confirmed=true. Corpo binário original; Content-Type image/jpeg, image/png, image/webp, video/mp4 ou video/webm. Não enviar link arbitrário. O upload retorna ID e fica em rascunho privado.
4. PATCH /gallery/admin/{slug}/media/{id} com JSON {"is_published":true}, somente mídia do responsável configurado; não permite editar ou apagar.
5. POST /posts com JSON {"request_id":"<uuid fixo para a operação>","destination_slug":"pedra-furada","media_id":"<uuid retornado>","title":"...","body":"...","kind":"event","is_published":true}. O tipo event é a categoria existente de novidades/eventos; use promo apenas para oferta real. is_published=false cria rascunho do post, mas não oculta mídia anteriormente publicada. Retorno inclui ID, status, URL pública e URL de mídia autorizada. Sem push automático. Reutilize o mesmo request_id em retry idêntico; 409 se conteúdo diferente.
6. GET /posts/{request_id} verifica resultado; se mídia foi ocultada/removida, media_url=null. Não declara que o Google publicou.
7. Metricool: usar exclusivamente a marca e o provedor correspondentes a cada canal: Google Negócios 8523219 (gmb), Facebook 8247019 (facebook), Instagram @turivaoficial 8527528 (instagram). Validar conexão antes de agendar e nunca usar outra marca. Como as marcas são distintas, fazer chamadas separadas com o mesmo arquivo autorizado e legendas adaptadas. Para foto, Google: publication com legenda até 1500 caracteres quando suportado ou photo para galeria; para vídeo, tipo photo (galeria, sem legenda própria), com atualização textual separada quando solicitada. Facebook: POST para foto, REEL para vídeo compatível. Instagram: POST para foto, REEL para vídeo compatível. Horários no Ceará convertidos para o fuso aceito pelo Metricool. Registrar ID/UUID/horário/status de cada canal; verificar planejador antes de repetir, jamais reenviar canal já confirmado. Distinguir agendado de publicado e conferir resultado real. Sem anúncios ou custos novos.

## Limites e homologação

Não há integração de transporte de anexos ChatGPT neste commit: é preciso instalar/configurar o plugin privado e demonstrar que recebe bytes do anexo, sem colar tokens em chat, sem download de URLs arbitrárias no backend. A API inicial é para posts com destino cadastrado. Artigos exclusivos, posts genéricos sem destino, agendamento no Turiva e auditoria persistente da entrega Google são extensões separadas. Não expor service_role, reservas, pagamentos, usuários ou operações de administração geral.

Testar em CI credencial inválida, escopo, mídia errada, idempotência, regressões. Depois ativar com credencial dedicada e confirmar publicação real de fotografia e vídeo autorizados nos quatro canais. Não publicar mídia fictícia nem enviar notificação em teste. Não afirmar 100% funcional até o teste ponta a ponta.

## Alternativa provisória sem Work

O painel autenticado dispõe de POST /api/admin-publisher/posts, com o mesmo contrato idempotente e exigência de mídia publicada. A rota usa autenticação normal Supabase + requireAdmin, não aceita credencial do plugin e não oferece upload ou edição de galeria. Em Guia & Destinos > Fotos e vídeos, uma mídia já publicada pode gerar uma publicação em Novidades e copiar os dados para a conversa de publicações. As publicações Google, Facebook e Instagram continuam separadas, pelo Metricool no ChatGPT; não são automáticas nem confirmadas pelo painel. A mensagem copiada indica que o Turiva já publicou, para evitar duplicidade. Essa alternativa não ativa a API privada e não depende de nova infraestrutura.
