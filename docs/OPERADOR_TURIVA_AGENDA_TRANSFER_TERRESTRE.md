# Turiva · prévia de duração e agenda dos transfers terrestres

## Cobertura observada em produção, em leitura

- 14 rotas ativas de reserva imediata: **9 terrestres**, todas com uma faixa de duração no texto do catálogo, e **5 aéreas**, fora do escopo da frota terrestre.
- As 9 terrestres não têm regra estruturada de duração e folga para a agenda.
- Os dois cadastros terrestres **Jeri → Aeroporto (Cruz)** e **Jeri → Aeroporto (JJD)** têm a mesma faixa, mas não têm identificador de local nem coordenadas completas cadastradas. Confirmar se são duplicatas antes de qualquer alteração ou vinculação de disponibilidade. Não excluir nem unificar reservas.
- **Barrinha → Jeri** é sob cotação e já tem 60 min de percurso + 30 min de folga. Esse registro existente não autoriza copiar sua folga para as outras rotas.

| Trecho terrestre | Duração-base provisória |
| --- | --- |
| Jeri ↔ Jijoca (dois sentidos) | 1 h, limite superior do catálogo |
| Jeri ↔ Preá (dois sentidos) | 1 h, limite superior do catálogo |
| Camocim → Jeri | 2 h, limite superior do catálogo |
| Fortaleza ↔ Jeri (dois sentidos) | 5 h, limite superior do catálogo |
| Jeri → Aeroporto (Cruz/JJD) | 1 h informada nos dois cadastros; conferir antes de aplicar |

A consulta **scripts/turiva-transfer-route-agenda-preview.sql** conferiu as sete sugestões acima sem gravar: compara a rota, a modalidade e o texto originais, e não sobrepõe regra existente. A folga está explicitamente pendente.

## Antes de permitir reserva de motorista e veículo

O mecanismo atual de frota consulta a rota por meio de uma cotação aceita e vinculada à reserva. Uma reserva direta não deve ser tratada como cotação. Só cadastrar duração não conecta automaticamente o fluxo direto à agenda. Para esse fluxo, a próxima implementação deve resolver a rota pelo vínculo salvo na reserva, conferir que pertence ao serviço terrestre selecionado, excluir combos e casos ambíguos e revalidar tudo sob a trava de agenda. Não fazer essa vinculação por nome exibido de rota.

A proteção atual soma percurso e folga e bloqueia sobreposição, mas não calcula o deslocamento físico do destino anterior ao novo embarque. Homologar primeiro os trechos locais Jijoca e Preá, confirmar a folga com o operador e testar reservas adjacentes com pontos de embarque diferentes. Até lá, o primeiro atendimento segue com agenda, veículo, capacidade e preço por veículo conferidos manualmente. Nenhum preço, rota, reserva ou flag foi alterado.

## Pré-validação em homologação

O módulo directTransferAgendaReadiness compara IDs internos de rota e serviço, rejeita cotação, combo, aéreo e troca de rota, e exige regra e deslocamento confirmados. Cinco testes passaram. É uma verificação pura, sem integração com os endpoints de produção e sem autorização para escrever agendas.

## Prévia de agenda: Jijoca e Preá

- Consulta interna somente leitura: scripts/turiva-local-direct-fleet-shadow.sql, com ID da reserva, operador e IDs de recursos do motorista/veículo em contexto de confiança. Não expor como endpoint.
- Restringe a quatro sentidos de reserva terrestre direta e aguardando aceite. Rejeita cotação, combo, discrepância de rota, reserva paga e escopos privados de teste.
- Exige regra estruturada; a hora divulgada no catálogo não assume folga nem escreve no banco. As duas janelas precisam abranger percurso + folga. Usa intervalos fechados no início e abertos no fim; colisão com qualquer recurso ativo bloqueia.
- Janelas adjacentes podem não colidir no relógio e ainda assim ser inviáveis fisicamente. Mesmo no melhor cenário a consulta retorna revisão humana para deslocamento e preço, sem aceitar, cobrar, alocar ou despachar.
- Teste descartável: 60 min de percurso + 30 min de folga **sintética** em cada direção avaliada; conflito aos 89 min rejeitado, chegada ao limite de 90 min exige confirmação humana. Nenhuma folga foi adotada em produção. A consulta compilou em produção no modo leitura com identificadores sem reserva, retornando fora de escopo.

## Folga confirmada para o primeiro transfer supervisionado

Revisar os horários de motorista e veículo com **deslocamento confirmado + 30 minutos** entre o fim físico do serviço anterior e o próximo embarque. Exemplo: para 20 minutos de deslocamento, exigir 50 minutos no total. Conferir também o serviço seguinte, se existir. Uma agenda sem horário comprovado, sem ponto de partida ou com deslocamento desconhecido permanece para revisão manual. Se o veículo já está no local confirmado, continuam necessários 30 minutos. Não usar como constante de duração de viagem nem descontar margem de uma reserva paga.

Regra validada em 11 testes unitários, sem tocar em reservas e sem dependência de gateway. A preparação é interna e o acompanhamento do primeiro transfer usa o critério para revisão humana. A consulta SQL anterior continua uma prévia apenas de janelas e conflitos; ela não substitui a confirmação de deslocamento. A aprovação desta margem não autoriza alterar configurações de produção nem ligar despacho automático.
