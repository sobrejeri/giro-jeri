# Google Analytics 4 — Turiva Brasil

ID de métrica informado pelo responsável: G-CE18BW6MDB. Em 04/12/2026 a tabela system_settings não tinha IDs de marketing cadastrados. O app já expõe marketing_ga4_id por /api/settings/public; não gravar ID antes do deploy da versão com consentimento.

Escopo inicial: visitas às páginas públicas do app turista, no domínio turivabrasil.com. Não medir checkout, reservas, perfil, login, tokens, identificadores de usuário, parâmetros livres da URL ou compras nesta etapa. O fluxo de anúncios preexistente permanece independente e nenhum ID de anúncios é configurado. A escolha de métricas é opcional, persistida localmente e revogável em Privacidade. Tag Google só inicia após permissão; sinais publicitários desativados.

GA4: usar page_view manual na navegação SPA. No painel do fluxo de dados Web, desativar Medição otimizada (especialmente alterações de histórico e formulários) antes da homologação real, para não duplicar views nem coletar parâmetros automáticos. Conferir controles de privacidade, Google Signals e configurações de compartilhamento da propriedade. A implementação não configura esses controles remotos. Usar Tag Assistant/Tempo real com uma visita autorizada em produção. Os HTML de SEO do subdomínio conteudo.turivabrasil.com não estão instrumentados nesta etapa.

Após CI e GitHub Pages live, cadastrar somente a chave marketing_ga4_id pelo painel ou banco autorizado; verificar /api/settings/public e relatório Tempo real. Não gerar tráfego artificial ou atribuir recebimento confirmado sem evidência. Nenhum serviço pago contratado.

Referências: https://developers.google.com/analytics/devguides/collection/ga4/views ; https://developers.google.com/tag-platform/security/guides/consent ; https://support.google.com/analytics/answer/6366371 .
