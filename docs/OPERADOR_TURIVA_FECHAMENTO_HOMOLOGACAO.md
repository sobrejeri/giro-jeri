# Turiva · fechamento técnico de homologação das etapas 13–16

Este branch é apenas de homologação. Não publicar o pacote no Render comercial. O observador da etapa 12 é independente e não habilita ações.

| Etapa | Entrega isolada | Limite para uso comercial |
| --- | --- | --- |
| 13 — segurança | Registro durável de tentativas no banco do ensaio; uma decisão por recurso e revisão; pausa e prazo explícitos; estado fechado por padrão. | O guard não envolve reserva, cobrança, mensagens, despacho, PIN ou outros escritores reais. Ainda é necessário vincular a política e a auditoria às transações reais de cada ação habilitada. |
| 14 — autonomia | Revisão de ensaio usa identidade independente e escopo fornecidos pelo servidor, não pelo corpo de uma solicitação. A aprovação de ensaio nunca autoriza um efeito externo. | Vincular operador e revisor à autenticação da plataforma, a um recurso verificado e a uma interface restrita. O módulo não se registra na API comercial. |
| 15 — piloto | O ensaio integrado cobre passeio compartilhado de 100 passageiros sem frota, transfer, estacionamento, aprovação/rejeição, repetição e pausa. Testes de regressão verificam proteções existentes do checkout e dos fluxos físicos sem efetuar serviços. | Ainda não houve um piloto comercial com revisão humana real, notificação ou atendimento físico; o ensaio não substitui essa validação. |
| 16 — relatório | Relatório de um dia fechado de Fortaleza, com contagens de auditoria do ensaio e cobertura explícita. Tentativa de ensaio não conta como venda, despacho ou cliente atendido. | Os eventos operacionais e os pagamentos verificáveis de produção não foram integrados ao relatório. Sem fonte confirmada, métricas ficam como “não apurado”. Não houve agendamento de relatório comercial. |

## Como reproduzir

Use o workflow **Turiva - homologacao privada**. Ele só executa testes em banco descartável, não lê segredos do negócio e não publica o site. O ensaio integrado insere decisões sintéticas, lê auditoria agregada e verifica que não existe tabela operacional no banco de teste.

## Limites de um futuro piloto real

- Uma modalidade, um período delimitado, um responsável humano e uma forma de pausar. Somente após autorização específica.
- Compartilhado: não exigir frota ou teto fixo para agendar; logística é do operador, fora da plataforma.
- Não aceitar/despachar sem os dados operacionais exigidos no respectivo fluxo. Em caso de pagamento inconclusivo, nenhuma nova cobrança ou despacho automático.
- Sem fechamento fictício: estacionamento e registros físicos só com confirmação presencial ou integração confiável; PIN de quatro dígitos aplicado apenas onde é exigido e não incluído no relatório.
- A checagem diária de observação que já existe permanece em leitura. Aprovação deste ensaio não ativa comercial nem autoriza repetir os testes de Pix e cartão aprovados anteriormente.
