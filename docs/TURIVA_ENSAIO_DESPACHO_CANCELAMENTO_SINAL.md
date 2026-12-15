# Ensaio fechado: despacho e cancelamento após o sinal

Não é uma rota. Não conecta ao gateway ou ao banco. Executar: `node --test packages/api/test/ensaioDespachoCancelamentoSinal.test.js`.

- Usa somente uma reserva fictícia com R$ 1,00 de sinal e R$ 5,67 de saldo presencial não cobrado.
- Despacho exige sinal confirmado e agenda válida, conferida.
- Cancelamento recebido antes de despachar bloqueia a atribuição; depois do despacho passa para revisão.
- Pix inconclusivo não encerra a reserva nem permite reembolso.
- Política não definida ou fora da antecedência: revisão, sem retenção ou estorno automático.
- Reembolso iniciado não vira confirmado na tela até a conciliação. Valor elegível é o sinal, não o total ou saldo presencial.
- Próxima integração: persistir as transições numa única operação no banco com controle de concorrência, associar tentativa estável e conciliar a resposta do Mercado Pago antes de exibir reembolso. Usar ambiente isolado sem clientes; nenhuma alteração nesse PR ativa produção.
- A antecedência adotada em um cenário do teste é fictícia. Falta aprovar política comercial, conferir obrigações com jurídico/contabilidade e homologar em ambiente isolado.
