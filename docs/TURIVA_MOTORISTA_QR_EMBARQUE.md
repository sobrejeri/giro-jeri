# Confirmação de embarque no Turiva

Direção para o fluxo do motorista sem conta permanente: **QR no embarque, não para concluir o serviço**. A opção anterior de digitar o PIN no fim permanece no produto publicado enquanto a substituição é homologada; não misturar os dois fluxos no primeiro piloto.

1. O operador designa motorista e veículo. Após verificação do telefone, o motorista vê os transfers atribuídos e prontos para embarcar (despachados e pagos). Seleciona a corrida correta.
2. O cliente abre a reserva no app. Aparece um QR de uso único, válido por até dois minutos no ensaio, e o equivalente alfanumérico com dez caracteres para digitação se a câmera falhar. O valor do QR não contém nome, telefone, ID da reserva ou link. Não enviar o código em mensagens: o cliente deve mostrá-lo no embarque.
3. Quando o motorista escaneia ou digita, o servidor confere o código, o cliente que o gerou, o motorista previamente verificado, a atribuição vigente, a validade e o número de tentativas. O servidor registra o embarque e muda a corrida para **Em andamento**. Código copiado não garante presença por si só; o uso curto reduz compartilhamento antecipado, não o elimina.
4. Na chegada, o motorista registra o fim em uma ação separada. Se houver divergência, o operador revisa; o QR de embarque não pode ser reutilizado para marcar serviço concluído.

O código neste branch é **só um ensaio da regra**: gera o conteúdo do QR, valida uso, prazo e escopo em memória para dados fictícios. Falta renderizar e escanear o QR nas telas reais, vincular a sessão WhatsApp, persistir o embarque e o consumo do código de modo atômico, limitar emissão e tentativas também no servidor compartilhado, validar o encerramento separado e rodar o teste ponta a ponta. Nada foi publicado ou ligado.
