# Turiva: piloto privado e validação de pagamento para despacho

## Resultado verificado em produção, sem operação comercial

- Piloto avulso do passeio Litoral Oeste — Tatajuba (12/12, 09h Fortaleza) com uma conta compradora e um operador fictícios.
- Pausa confirmada antes da abertura. Uma única solicitação para uma pessoa, aceita pelo operador do recorte. O registro permaneceu sem pagamento; foi arquivado sem acionar mensagens ou cancelamentos comerciais.
- Auditoria após encerramento: 0 pagamentos, 0 atribuições, 0 notificações no pedido de teste, 0 perfis de teste ativos e 0 reservas marcadas ativas. Chaves da API e do banco desligadas. Código público mantido em `da105503`.
- Não reabrir esse piloto para pagamentos/serviços reais. As barreiras do piloto são intencionalmente mais rígidas que as da futura operação comercial.

## Regra comercial candidata, não publicada

- 21 verificações isoladas no PostgreSQL passaram com migrações e dados sintéticos: aceite de recibo exatamente vinculado e atestado pelo servidor; rejeição de assinatura local insuficiente, pagamento pendente, forjado, manual, insuficiente, de outra reserva, em moeda errada ou sem captura. Caminho legado e proibições do piloto permanecem aplicáveis.
- O módulo `dispatchReceiptProof.js` é candidato sem chamada em produção. Ele acrescenta 41 testes para evidências do Mercado Pago e do Pagar.me. Sem prova positiva não libera nada. Pagamento sintético aprovado não pode alterar a reserva do piloto publicado.
- A evidência do Mercado Pago deve vir da consulta completa autenticada ao pagamento (`getMpPaymentCompleto`), nunca do corpo de um aviso ou só do status. Para Pagar.me, use a busca autenticada por pedido exato (`consultarPedido`) e a verificação do recebedor/estorno pelo lado do servidor. Não aceitar pedido inferido por busca ampla.
- Para habilitação futura, falta conectar os leitores reais do servidor ao orquestrador candidato e ligar ambas as consultas oficiais ao armazenamento de comprovantes do servidor. O registro precisa vincular credencial/recebedor, transação única, identificador da reserva, moeda, valor integral esperado e estado de estorno. Não tratar a credencial do cliente como contexto confiável.
- Gate comercial deve ser idempotente e atômico no banco, sem aceitar modificações diretas do cliente. Revalidar revogação do comprovante antes do despacho, definir o escalonamento em caso de contestação após atribuição, repetir testes integrados em ambiente isolado e pedir autorização explícita para publicação/ativação. Não repetir cobrança real para concluir homologação.
