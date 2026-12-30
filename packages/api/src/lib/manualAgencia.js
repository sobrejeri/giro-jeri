// Manual da agência: a mesma fonte para a aba Manual do painel e para o chat
// "turivabrasil". Base: "Manual da agência parceira" (dezembro de 2026),
// com os nomes de botão conferidos no painel (test/manualAgencia.test.js falha
// quando um botão citado aqui em **negrito** muda de nome).
// Valores (plano, comissão, sinal) NÃO entram no texto: vêm do servidor na hora.

// `de: 'agencia'` = só a agência faz; `de: 'vendedor'` = página do vendedor;
// `de: 'admin'` = só a administração. Sem `de`, serve a todos.
// `de: 'cooperativa'` = a conta da cooperativa; `de: 'fila'` = quem trabalha na fila dela.
export const GRUPOS = [
  { titulo: 'Primeiro acesso', assuntos: [
    { id: 'acesso', de: 'agencia', icone: 'chave', titulo: 'Entre com a conta da agência', caminho: 'turivabrasil.com/agencia/', passos: [
      ['Confirme o WhatsApp', 'Abra o painel e escolha **Cadastrar minha agência**. Informe o WhatsApp com DDD, toque em **Receber código** e digite os seis números recebidos.'],
      ['Identifique a agência', 'Preencha nome, CNPJ ou CPF, @ da agência, nome do responsável e e-mail. Selecione os locais onde atende. O @ faz parte do endereço da loja.'],
      ['Envie o cadastro', 'Compare os planos e indique o desejado, se a escolha aparecer. Leia os termos e a política de privacidade, marque o aceite e toque em **Enviar para análise**.'],
      ['Acompanhe a resposta', 'Volte ao cadastro com o mesmo WhatsApp. Se houver um ajuste, corrija e toque em **Enviar de novo**. Depois da aprovação, use **Criar minha senha** e repita a senha de pelo menos oito caracteres.'],
    ], aviso: ['Já tem conta?', 'Entre com o CNPJ ou CPF cadastrado e a senha. Se precisar, toque em **Esqueci minha senha** ou use **Entrar com código no WhatsApp**. Também dá para entrar pelo site da Turiva: digite o WhatsApp cadastrado e o código, e você vai direto para o painel. Se este número ainda não foi confirmado para o painel, a tela pede o CNPJ ou CPF do cadastro uma vez. Alterar o e-mail de contato não muda o login por documento e senha. Digite o código e documento somente na própria tela.'] },
    { id: 'painel', icone: 'painel', titulo: 'Conheça o painel', caminho: 'Menu', intro: 'Instale o aplicativo do seu perfil: Turiva Agência em turivabrasil.com/agencia/, Turiva Vendas em turivabrasil.com/vendas/, Turiva Motorista em turivabrasil.com/motorista/ (inclui a equipe da cooperativa) ou Turiva Admin em turivabrasil.com/admin/. No iPhone use Compartilhar e Adicionar à Tela de Início; no Android use Instalar aplicativo. O endereço antigo /operador/ continua funcionando. Cada aplicativo tem sessão e notificações próprias. No celular, toque nas três linhas no alto da tela para abrir o menu. Toque em um item para ir até ele.', areas: [
      ['/dashboard', 'Operações', 'Receba pedidos, despache serviços e acompanhe as reservas.'],
      ['/caixa', 'Caixa', 'Lance as vendas de balcão e consulte o extrato.'],
      ['/clientes', 'Clientes', 'Veja a ficha e as compras de quem comprou no balcão.'],
      ['/servicos', 'Serviços', 'Tudo o que a agência vende: ligue ou desligue o catálogo da Turiva e crie os seus passeios, translados, veículos, temporadas e cupons. A agenda também fica aqui.'],
      ['/precos', 'Preços', 'Defina o seu valor para cada veículo e opcional em cada serviço.'],
      ['/financeiro', 'Financeiro', 'Consulte as reservas feitas pela plataforma.'],
      ['/reputacao', 'Reputação', 'Leia as avaliações dos clientes.'],
      ['/publicacoes', 'Publicações', 'Publique fotos e vídeos na Descubra.'],
      ['/loja', 'Minha loja', 'Ajuste a vitrine e compartilhe o link da agência.'],
      ['/vendedores', 'Vendedores', 'Cadastre quem vende pela agência e acompanhe caixa, vendas e comissões.'],
      ['/plano', 'Meu plano', 'Veja os recursos, o vencimento e o pagamento.'],
      ['/perfil', 'Meu perfil', 'Toque no nome ou na foto, no fim do menu, para conferir os dados e o recebimento.'],
    ], aviso: ['Antes de operar', 'Confira o perfil e os dados de recebimento. As opções do menu variam conforme o plano e o acesso.'] },
  ] },
  { titulo: 'Para quem vende', assuntos: [
    { id: 'vendedor', de: 'vendedor', icone: 'equipe', titulo: 'Venda em nome da agência', caminho: 'Operações, Caixa, Clientes, Financeiro e Manual', abrir: ['/dashboard?tab=novas', 'Abrir Novas'], passos: [
      ['Entre com o seu acesso', 'Abra o link que a agência enviou, crie a senha e entre com o seu CPF. Se preferir, use **Entrar com código no WhatsApp**, aqui ou no site da Turiva. O número é o que a agência cadastrou. Se ele ainda não foi confirmado no painel, a tela pede o CPF do cadastro uma vez, depois do código. Se você já é cliente da Turiva, pode usar o mesmo WhatsApp: a sua conta de cliente continua separada. Quando aparecer Entrar na conta de cliente, use-a para acompanhar pedidos pessoais.'],
      ['Aceite o pedido', 'Os pedidos novos das cidades que você atende chegam no painel e no seu WhatsApp, e também para a agência e os outros vendedores ativos dessas cidades. As suas cidades aparecem em **Meu perfil**, e só a agência altera. Quem tocar em **Aceitar** primeiro atende. Depois disso, a reserva fica só com você e com a agência. Se não puder atender, deixe para um colega ou avise a agência: só ela recusa.'],
      ['Responda a cotação pelo painel', 'O aviso da cotação chega no seu WhatsApp com o link. Abra, informe o valor e toque em **Enviar cotação ao cliente**. Para uma ida e volta agrupada, informe os dois valores e confira o total. O cliente recebe a proposta pelo número da Turiva, com link para visualizar, aceitar e pagar. No site oficial e na loja própria, o contato só é liberado à agência responsável após a confirmação do pagamento.'],
      ['Diga quem você é', 'As mensagens da plataforma mostram o seu nome e o da agência. No pedido feito pelo site oficial, eles aparecem depois do pagamento. Quando você escrever do seu próprio WhatsApp, comece com o seu nome e o nome da agência.'],
      ['Trabalhe com o seu caixa', 'Toque em **Abrir caixa** antes de vender e em **Fechar caixa** no fim do turno. O caixa é só seu, e a agência confere depois. Repasse em Pix é pago pela agência: com você, só em dinheiro da gaveta.'],
      ['Acompanhe a sua comissão', 'Em **Financeiro**, escolha **Hoje**, **7 dias**, **15 dias**, **30 dias** ou **Período**. A comissão conta quando a venda é paga. Na reserva do site com sinal, conta quando o serviço é concluído.'],
    ], aviso: ['O que fica com a agência', 'Serviços, preços, frota, loja, plano e conta de recebimento. Todo pagamento do cliente vai para a agência. Se você não puder cancelar direto, o pedido vai para ela decidir.'] },
    { id: 'minhafila', de: 'fila', icone: 'fila', titulo: 'Trabalhe na fila da cooperativa', caminho: 'Menu › Fila', abrir: ['/fila', 'Abrir Fila'], passos: [
      ['Entre com o seu acesso', 'Abra o link que a cooperativa enviou, crie a senha e entre com o seu CPF. Se preferir, use **Entrar com código no WhatsApp**. O número é o que a cooperativa cadastrou.'],
      ['Veja o seu lugar', 'Em **Fila** aparece a sua posição em cada veículo ou serviço que você faz. A cooperativa escolhe quais são. Atender um buggy muda só o seu lugar na fila do buggy.'],
      ['Responda na sua vez', 'Quando for a sua vez, o pedido aparece em qualquer tela do painel e no seu WhatsApp, com a contagem. O prazo é de 3 minutos, se a cooperativa não mudou. Toque em **Aceitar** ou, na cotação, informe o valor e envie.'],
      ['Sem internet, você não perde a vez', 'Passou o prazo, o próximo também é chamado, e quem aceitar primeiro atende. Quem não respondeu continua na frente para o próximo pedido. Depois de 3 pedidos seguidos sem resposta você fica indisponível, com o lugar guardado: ligue o botão em **Fila** quando voltar.'],
      ['Se não puder atender', 'Toque em **Não posso atender** e confirme. O pedido passa para o próximo na hora e você fica no mesmo lugar. Depois de 3 recusas seguidas, você vai para o final daquela fila.'],
      ['Só o serviço pago gasta a vez', 'Depois do aceite, o cliente tem 1 hora para pagar, e nesse tempo você guarda o lugar. Quando ele paga, você vai para o final da fila. Se não pagar, continua na frente. Se cancelar depois de pago, você volta ao lugar que tinha.'],
      ['Despache com os seus dados', 'Na reserva paga, toque em **Despachar**. O seu nome, WhatsApp e veículo já vêm do cadastro: confira e confirme.'],
      ['Acompanhe os seus repasses', 'Em **Financeiro**, veja quanto você fez, o que os clientes pagaram no embarque, quanto tem a receber da cooperativa e os pagamentos já feitos. O serviço entra na conta depois de concluído.'],
    ], aviso: ['Data ocupada', 'Quem já tem serviço naquele dia é pulado e não perde o lugar. No translado, só o horário fica ocupado. Todos veem a fila e os serviços marcados da cooperativa, mas cada pessoa só mexe nos seus.'] },
  ] },
  { titulo: 'Serviços e loja', assuntos: [
    { id: 'regioes', de: 'agencia', icone: 'servicos', titulo: 'Escolha as regiões de atendimento', caminho: 'Meu Perfil › Regiões de atendimento', abrir: ['/perfil', 'Abrir Meu perfil'], passos: [
      ['Revise os locais atuais', 'Abra a linha **Regiões de atendimento** no perfil. As regiões escolhidas aparecem no topo, e a lista está organizada por estado. O catálogo inicial reúne os 156 municípios defrontantes com o mar (lista IBGE) dos nove estados do Nordeste. Outras cidades podem ser buscadas; Fernando de Noronha ainda não pode ser ativada por causa do fuso da agenda.'],
      ['Escolha as cidades atendidas', 'Abra um estado ou use a busca por cidade ou praia. Marque cada município que a equipe realmente atende e toque em **Salvar regiões**. Sem região selecionada, a agência não recebe novos pedidos nem cadastra novos serviços.'],
      ['Adicione um município novo', 'Use **Adicionar outra cidade** e pesquise nome e estado no catálogo nacional. Selecione a região existente ou o município novo, informe o raio quando solicitado e toque em **Adicionar região**. A ativação é automática quando o fuso é compatível com a agenda.'],
      ['Entenda os dois filtros', 'Em **Serviços**, as cidades de atendimento ficam no alto da tela, em **Alterar**; salve-as primeiro. Passeios e rotas da Turiva seguem o estado dos municípios escolhidos. A frota e os serviços opcionais disponíveis são globais, sem filtro de localização; escolha modalidades e veículos, respeitando as liberações administrativas. Só aparecem para ligar os passeios e rotas que a frota marcada faz. Pedidos combinados são definidos pelo Admin. Pedidos, cotações, loja e atendimento dos vendedores respeitam os municípios de atuação. Em **Vendedores**, você ainda pode definir as cidades de cada pessoa da equipe. O catálogo por estado não autoriza atender o estado inteiro.'],
      ['Confira a vitrine pública', 'Cidades sem serviços disponíveis ou agência apta aparecem bloqueadas para novos pedidos no site. Elas se liberam automaticamente quando têm atendimento e oferta. Para receber pedidos sob cotação, a agência também precisa estar apta a cotar.'],
    ], aviso: ['Mude só a sua cobertura', 'Novos passeios, translados e veículos próprios herdam automaticamente as regiões ativas selecionadas. Alterar a cobertura não apaga as reservas já assumidas; conclua-as normalmente. O vendedor não altera as regiões.'] },
    { id: 'perfil', de: 'agencia', icone: 'chave', titulo: 'Atualize seus dados de perfil', caminho: 'Meu Perfil', abrir: ['/perfil', 'Abrir Meu perfil'], passos: [
      ['Edite um dado por vez', 'Toque na linha de nome, **Nome de usuário**, WhatsApp ou e-mail. Confira o valor antes de salvar. Cada dado é salvo separadamente. O nome de usuário faz parte do link da loja.'],
      ['Revise o contato', 'O número do perfil é usado para receber códigos e avisos de atendimento. O contato público da loja é configurado em Minha loja. Alterar o e-mail não muda o login por CNPJ ou CPF e senha.'],
      ['Confira o recebimento', 'Revise a chave Pix, usada nos repasses da Turiva. Em **Mercado Pago**, conecte a conta da agência para receber a sua parte do sinal na hora, quando a Turiva liberar. O cadastro de recebimento do Pagar.me está temporariamente oculto; os dados anteriores permanecem preservados.'],
      ['Proteja a conta', 'Use **Trocar senha** para solicitar o link de recuperação no WhatsApp cadastrado, quando a opção estiver disponível. Nunca compartilhe senhas nem códigos de verificação.'],
    ], aviso: ['Se o cadastro estiver incorreto', 'O documento de login não é editável diretamente nessa tela. Solicite ajuda à Turiva se houver divergência. Não envie documentos ou dados bancários no chat.'] },
    { id: 'servicos', de: 'agencia', icone: 'servicos', titulo: 'Ative os serviços e a frota', caminho: 'Menu › Serviços', foto: 'servicos', abrir: ['/servicos', 'Abrir Serviços'], passos: [
      ['Comece pela frota', 'Agência nova começa com tudo desligado. Marque primeiro, em **Veículos**, as modalidades e os veículos que a agência tem; depois ligue os passeios e as rotas. Enquanto nada estiver ligado, a loja fica vazia e os pedidos do site não chegam.'],
      ['Ligue os passeios que atende', 'Na aba **Passeios**, procure o roteiro dentro do catálogo por estado e deixe a chave em **Ligado**, ou use **Ligar todos** na categoria. Os pedidos seguem apenas os municípios selecionados no perfil.'],
      ['Confira os translados', 'Abra **Translados**. Leia origem, destino, preço e adicionais. Confira cada sentido da rota e a cobertura da agência; uma rota de outro município do mesmo estado não amplia sua região de atendimento.'],
      ['Informe a frota disponível', 'Em **Veículos**, selecione as modalidades com **Opera** ou **Não opera**. Em **Não opera**, os passeios, rotas e veículos daquela modalidade, inclusive os que você criou, saem da sua loja e do balcão, e os pedidos e cotações dela não chegam. Abra **Escolher os veículos** e marque os que a agência tem; em **Escolher serviços opcionais**, os adicionais. Passeios e rotas que nenhum veículo marcado faz saem da lista e da loja. Helicóptero é exclusivo: se aparecer **Não liberado**, use **Pedir liberação** ou fale com a Turiva.'],
      ['Revise antes de sair', 'Volte às abas e confira se as opções ficaram ativas. Para criar um serviço só seu, toque em **Novo passeio** ou **Novo translado** na mesma tela.'],
    ], aviso: ['Quando desligar', 'A oferta desligada sai da loja e os novos pedidos dela param de chegar. O que você já aceitou continua sob responsabilidade da agência.'] },
    { id: 'passeio', de: 'agencia', icone: 'passeio', titulo: 'Cadastre um passeio', caminho: 'Serviços › Passeios › Novo passeio', foto: 'passeio', abrir: ['/servicos#passeios', 'Abrir Serviços'], passos: [
      ['Comece pelo veículo', 'Se precisar de um veículo próprio, vá a **Veículos › Novo veículo**. Informe nome, tipo, capacidade de passageiros e malas. O veículo novo herda as regiões de atendimento ativas. Toque em **Enviar para aprovação**. O preço é definido em cada serviço.'],
      ['Apresente o passeio', 'Abra **Passeios › Novo passeio**. Escolha a categoria, escreva o nome e um resumo claro. Inclua uma foto que represente o roteiro. O novo serviço herda automaticamente as regiões ativas da agência; confira-as no perfil.'],
      ['Escolha a forma de venda', 'Em **Privativo**, escolha o veículo e informe o preço do grupo. Em **Compartilhado**, informe o preço por pessoa. Use **Sob cotação**, quando disponível, para responder com o valor depois.'],
      ['Diga de onde o passeio sai', 'Em **Local de embarque**, use **Local definido** quando a saída é sempre no mesmo lugar: o cliente vê o nome, a orientação e o mapa, e não pode trocar. Se o passeio sai de mais de um lugar, toque em **Adicionar outro local**: o cliente escolhe um deles ao pedir. Em **O cliente informa**, ele escreve a pousada ou o endereço no carrinho.'],
      ['Descreva o que está incluído', 'Em **Detalhes e horários**, preencha roteiro, duração, limite de pessoas, inclusões, exclusões e regra de cancelamento. Ajuste os horários e toque em **Enviar para aprovação**.'],
    ], aviso: ['Como saber se está visível', 'Procure **No ar**. Se estiver **Recusado**, leia o motivo, edite e reenvie. No privativo, confirme que ao menos um veículo com preço também está ativo e aprovado. Sem preço, no plano Completo, o serviço sai sob cotação.'] },
    { id: 'translado', de: 'agencia', icone: 'translado', titulo: 'Configure um transfer', caminho: 'Serviços › Translados › Novo translado', destaque: { tipo: 'trecho', de: 'Fortaleza', para: 'Jericoacoara' }, abrir: ['/servicos#rotas', 'Abrir Translados'], passos: [
      ['Cadastre o trecho', 'Use pontos diferentes para origem e destino. Um exemplo é Aeroporto de Fortaleza → Vila de Jericoacoara. Inclua observações sobre paradas e bagagem. O novo translado herda as regiões ativas da agência.'],
      ['Confira o sentido contrário', 'Marque **Criar também a volta** para oferecer o trecho inverso com os mesmos preços. Se os valores forem diferentes, cadastre o retorno separadamente.'],
      ['Informe valor e horário', 'Em **Preço por veículo**, associe ao menos um veículo com valor ou use **Sob cotação**, se liberado. Ajuste **Antecedência mínima**, **Saídas a partir de** e **Última saída**. Envie para aprovação.'],
      ['Feche uma data sem disponibilidade', 'Abra **Serviços › Agenda** e toque no dia. Confira se ficou riscado. Toque de novo para reabrir. A mudança vale para novos pedidos da loja e preserva os já reservados.'],
    ], aviso: ['Atenção à volta', 'Cadastrar duas rotas não reserva os dois trechos. Confira se há pedido, data, horário e confirmação para cada sentido antes de programar a equipe.'] },
    { id: 'precos', de: 'agencia', icone: 'caixa', titulo: 'Defina os seus preços', caminho: 'Menu › Preços', abrir: ['/precos', 'Abrir Preços'], passos: [
      ['Leia a grade', 'As linhas são os seus veículos e serviços opcionais. As colunas são os serviços que você ligou. Escolha **Passeios** ou **Translados**. O ponto laranja é um valor seu; o cinza é o preço da Turiva.'],
      ['Mude um valor', 'Toque na célula, digite quanto você cobra e toque em **Salvar valor**. O mesmo serviço pode ter um valor para cada veículo ou opcional. Se a linha tiver outros serviços vazios, dá para usar o mesmo valor neles.'],
      ['Deixe sob cotação', 'No plano Completo, veículo ou opcional sem valor aparece como **Sob cotação**. O cliente vê a opção, faz o pedido e você envia o valor em **Operações**. No plano Essencial, só aparece o que tem valor.'],
      ['Tire um veículo de um serviço', 'Na mesma janela, desligue a chave: o cliente deixa de ver aquele veículo naquele serviço, com valor ou sob cotação. Para voltar ao preço padrão, toque em **Usar o da Turiva**.'],
      ['Venda no balcão', 'Em **Caixa**, escolha o serviço e depois o veículo ou o opcional. O valor da sua tabela entra sozinho. Quando o combinado for outro, digite por cima.'],
    ], aviso: ['Onde o valor vale', 'O seu valor vale na sua loja, no balcão e no turivabrasil.com. Quando mais de uma agência vende o mesmo serviço, o site mostra o menor preço, e quem tem o menor recebe o pedido primeiro, por 15 minutos. No empate, as agências empatadas recebem juntas, e quem aceitar primeiro atende.'] },
    { id: 'loja', de: 'agencia', icone: 'loja', titulo: 'Coloque a loja no ar', caminho: 'Menu › Minha loja', foto: 'loja', abrir: ['/loja', 'Abrir Minha loja'], precos: true, passos: [
      ['Complete a identidade da loja', 'Siga as etapas disponíveis. Confirme o WhatsApp com DDD, envie o logo e a foto de capa, escolha a cor e descreva os serviços. Salve as regiões atendidas, depois marque a frota e os serviços opcionais: só então aparecem os passeios e translados que essa frota faz. Lojas já publicadas permanecem ativas. Se faltar o endereço, ajuste o @ no perfil.'],
      ['Escolha o que aparece', 'Em **Passeios e translados** (ou **Passeios**), ligue o que a agência vende e toque em **Salvar e continuar**. A etapa só fica pronta depois disso. Nada entra na loja sozinho. Confira as pendências em **Complete a sua loja**.'],
      ['Revise e publique', 'Use **Prévia**, confira textos e preços e toque em **Salvar alterações**. Escolha **Ligar loja**. Verifique se aparece **Sua loja está no ar**.'],
      ['Teste o link antes de divulgar', 'Abra **Ver loja** e confira a apresentação no celular. Copie ou compartilhe o endereço da agência. Para conferir o catálogo, basta navegar sem finalizar uma compra.'],
    ], aviso: ['Qual plano usar?', 'Confira em **Meu plano** os valores e os recursos de cada um, como responder cotações e escolher o sinal da sua loja.'] },
  ] },
  { titulo: 'Da solicitação à conclusão', assuntos: [
    { id: 'solicitacao', icone: 'solicitacao', titulo: 'Receba uma solicitação', caminho: 'Operações › Novas', abrir: ['/dashboard?tab=novas', 'Abrir Novas'], passos: [
      ['Confira o pedido e o prazo', 'Leia o serviço, a data, o horário, o embarque, o destino, o número de pessoas, as observações e o valor. Responda dentro do prazo exibido.'],
      ['Confirme a disponibilidade', 'Confirme veículo, capacidade e motorista. Considere a duração da viagem e o tempo de deslocamento até a próxima saída.'],
      ['Escolha o aceite correto', 'Para um serviço com valor definido, toque em **Aceitar**. Se o botão for **Aceitar pedido**, revise todos os itens, pois o aceite vale para o conjunto.'],
      ['Confira o resultado', 'Procure a reserva em **Ativas**. Se aparecer **Aguardando pagamento**, espere a confirmação no painel. Se outra agência aceitou primeiro, atualize a lista.'],
    ], aviso: ['Se não puder atender', 'Só a agência pode recusar: nos pedidos exclusivos em que a opção aparecer, toque em Não posso atender e confirme a recusa. Se você é vendedor, avise a agência ou deixe para outro vendedor. Não assuma uma saída sem disponibilidade.'] },
    { id: 'cotacao', icone: 'cotacao', titulo: 'Envie uma proposta', caminho: 'Operações › Novas', destaque: { tipo: 'exemplo', titulo: 'Exemplo de observação', texto: '“Buggy privativo para duas pessoas, saída da pousada às 9h. Inclui motorista e roteiro Leste. Almoço e entradas à parte.”' }, abrir: ['/dashboard?tab=novas', 'Abrir Novas'], passos: [
      ['Leia os detalhes antes de dar o preço', 'Os pedidos de preço aparecem com o aviso **Nova cotação**. Veja o roteiro solicitado, as paradas, as pessoas e as bagagens. Confira se o valor cobre um trecho ou vários serviços.'],
      ['Abra o formulário de cotação', 'Toque em **Enviar valor do passeio** ou **Enviar valor da corrida**. Para ida e volta agrupadas, use **Definir os 2 valores**, informe cada preço total separadamente e confira a soma. Não digite apenas o sinal.'],
      ['Explique o que o preço cobre', 'Em **Observações para o cliente**, informe os serviços incluídos e o que será pago à parte. Confira os dados e toque em **Enviar cotação ao cliente**.'],
      ['Acompanhe o retorno', '**Aguardando cliente** significa que ainda falta a decisão do turista. Uma cotação vinculada de ida e volta aparece em um único cartão e a proposta informa os preços de cada trecho. O aceite, pagamento e despacho continuam por serviço: só programe os trechos confirmados.'],
    ], aviso: ['WhatsApp na operação', '**Fechar pelo WhatsApp** é exclusivo do Admin da Turiva. Para cotar, use o painel da agência. O envio da ordem de serviço pelo WhatsApp acontece em outra etapa.'] },
    { id: 'pagamento', icone: 'pagamento', titulo: 'Confira o pagamento', caminho: 'Operações › Ativas', destaque: { tipo: 'conta', titulo: 'Exemplo: buggy privativo', total: 'R$ 450,00', sinal: 'R$ 80,00', saldo: 'R$ 370,00' }, abrir: ['/dashboard', 'Abrir Operações'], passos: [
      ['Separe o sinal do saldo', 'O cliente paga o sinal (a Taxa de Reserva) pelo Pix da plataforma. O restante é pago diretamente ao prestador no embarque. Use os valores que aparecem na reserva.'],
      ['Espere a confirmação no painel', 'Enquanto aparecer **Aguardando pagamento**, não despache. Se o cliente mostrar o comprovante e a situação não mudar, atualize a reserva e peça verificação à Turiva antes de cobrar de novo.'],
      ['Localize a reserva paga', 'Procure em **Sem despacho**. A reserva deve estar paga, sem cancelamento e pronta para despacho. Confira código, data e saldo antes de acionar o motorista.'],
    ], aviso: ['Se o saldo for zero', 'Não cobre nada a mais no embarque. Confira o valor já pago e o saldo indicado antes de orientar o cliente.'] },
    { id: 'despacho', icone: 'despacho', titulo: 'Despache a reserva', caminho: 'Operações › Sem despacho › Despachar', foto: 'despacho', abrir: ['/dashboard', 'Abrir Operações'], passos: [
      ['Abra a reserva certa', 'Confira o código, o dia, o horário, a quantidade de passageiros, o embarque e as observações. No calendário, toque em **Ver mais** para exibir as ações.'],
      ['Identifique quem vai executar', 'Em **Quem vai executar**, selecione a função. Para motorista, informe placa, nome e WhatsApp com DDD. Preencha documento e dados de repasse quando o formulário pedir.'],
      ['Confirme o despacho', 'Toque em **Confirmar Despacho**. Se aparecer **Despacho pela agenda**, confira o motorista e o veículo reservados antes de confirmar. Nesse caminho, confira o envio da ordem separadamente.'],
      ['Confira a ordem de serviço (OS)', 'Em **Mais filtros › Despachadas**, confira a OS. Use o ícone de documento para baixar o PDF. Se precisar corrigir o motorista ou a placa, use **Editar** e confira a versão atualizada.'],
    ], aviso: ['Envio ao cliente e ao motorista', 'Verifique se a OS já foi enviada. Quando for preciso, toque em **Enviar OS no WhatsApp** e confira o retorno. Se o envio falhar, verifique os contatos antes de repetir. Não refaça o despacho.'] },
    { id: 'execucao', icone: 'execucao', titulo: 'Registre a execução', caminho: 'Operações › Mais filtros › Despachadas', destaque: { tipo: 'etapas', itens: ['Iniciar', 'Registrar saldo', 'Concluir'] }, abrir: ['/dashboard', 'Abrir Operações'], passos: [
      ['Confirme o embarque real', 'Depois que o cliente embarcar, localize a reserva e toque em **Iniciar › Iniciar serviço**. Se surgir um alerta de data, volte e confira o agendamento antes de prosseguir.'],
      ['Registre o saldo recebido', 'Se houver saldo, espere o prestador confirmar o recebimento. Em **Saldos presenciais**, use **Confirmar saldo recebido** ou marque a opção de saldo recebido ao concluir, se aparecer. Registre uma única vez.'],
      ['Encerre no fim do serviço', 'Em **Em andamento**, toque em **Concluir**. Peça ao cliente o PIN de conclusão, de quatro dígitos, que aparece na reserva dele. Digite o código e confira quem executou o serviço.'],
      ['Confira a conclusão', 'Toque em **Confirmar e concluir**. Abra **Mais filtros › Concluídas** e procure o código. Quem registra as etapas é a agência: o motorista não precisa entrar na conta.'],
    ], aviso: ['Se faltar o PIN ou o pagamento', 'Peça ao cliente que abra a reserva. Se ele não conseguir ver o código, fale com a Turiva. Nunca invente um PIN nem marque um saldo que o prestador não recebeu.'] },
  ] },
  { titulo: 'Administração da Turiva', assuntos: [
    { id: 'cadastrosadmin', de: 'admin', icone: 'equipe', titulo: 'Receba avisos e revise cadastros', caminho: 'Painel Admin › Usuários e Cadastros', passos: [
      ['Ative os avisos no PWA Admin', 'Permita notificações do aparelho. No iPhone, adicione o Admin à Tela de Início, abra por lá e permita os avisos.'],
      ['Confira o cadastro novo', 'Um turista com WhatsApp confirmado gera um aviso que leva à lista de usuários. Uma nova solicitação de agência gera aviso que leva à lista de cadastros. Não é uma aprovação automática.'],
      ['Revise a promoção', 'No painel Admin, em Usuários, confira a conta correta, o CNPJ ou CPF, o WhatsApp e as cidades onde a agência atende antes de salvar a promoção. Não promova uma conta sem autorização.'],
      ['Confira o acesso', 'A conta promovida é direcionada ao painel quando entra pelo site. Se o WhatsApp ainda não estiver confirmado para a agência, a própria tela pede o documento após o código, uma vez. A troca de e-mail de contato não altera o login por documento.'],
    ], aviso: ['Não compartilhe credenciais', 'Não peça OTP, senha, token ou documento pelo chat. Use os fluxos protegidos do Admin. Se a promoção não gravar o documento, não avance até conferir com o suporte.'] },
    { id: 'propostaadmin', de: 'admin', icone: 'cotacao', titulo: 'Cotação de ida e volta pelo WhatsApp', caminho: 'Operações › Novas', abrir: ['/dashboard?tab=novas', 'Abrir Novas'], passos: [
      ['Identifique o grupo', 'A cotação vinculada de ida e volta aparece em um cartão único. Confira datas, horários, origens e destinos dos dois trechos.'],
      ['Preencha a proposta', 'No fluxo exclusivo do Admin, use **Fechar pelo WhatsApp**. Informe os valores separados e confira o total antes de enviar a proposta consolidada.'],
      ['Acompanhe os dois serviços', 'Proposta enviada não equivale a pagamento ou aceite. Confirme o crédito real e registre somente a baixa correta no formulário protegido. Faça despacho e execução de cada trecho conforme seu status.'],
    ], aviso: ['Uma única proposta, dois serviços', 'Evite cobrar ou avisar duas vezes. O agrupamento não transforma todos os trechos em pagos ou executados automaticamente. A agência comum segue o envio de cotação do painel.'] },
  ] },
  { titulo: 'Gestão e rotina', assuntos: [
    { id: 'financeiro', de: 'agencia', icone: 'financeiro', titulo: 'Confira as vendas online', caminho: 'Menu › Financeiro', abrir: ['/financeiro', 'Abrir Financeiro'], passos: [
      ['Escolha o período', 'Use **Hoje**, **Semana**, **Mês** ou **Este ano**. Compare os totais do mesmo período com as reservas em **Operações**.'],
      ['Confira cada parcela', 'Separe o total vendido, o que entrou pela plataforma e o saldo pago diretamente ao prestador. Confira comissões e taxas da sua conta. O total da reserva nem sempre é o valor a receber pela agência.'],
      ['Investigue diferenças', 'Em **Operações**, saia de **Novas**, limpe a busca e pesquise o código. Confira o dia, o pagamento, o registro do saldo e as abas **Concluídas** e **Canceladas** em **Mais filtros**.'],
    ], aviso: ['Evite contar a mesma venda duas vezes', 'As reservas da plataforma ficam em **Financeiro**. O atalho **Extrato** abre as vendas do **Caixa**. Não registre no balcão uma reserva que já veio pela Turiva.'] },
    { id: 'caixa', icone: 'caixa', titulo: 'Registre uma venda local', caminho: 'Menu › Caixa › Vender', foto: 'caixa', abrir: ['/caixa', 'Abrir Caixa'], passos: [
      ['Abra o caixa', 'Toque em **Abrir caixa** e informe o dinheiro que está na gaveta para troco. Com o caixa fechado, nenhum lançamento é aceito.'],
      ['Monte a cesta', 'Toque no + do serviço, ajuste o número de pessoas e confira o valor por pessoa e o total. Use **Lançamento** para uma venda avulsa, sem item no catálogo.'],
      ['Complete os dados da OS', 'Na venda com serviço, informe o veículo ou opcional, quem vai executar e o valor do repasse. Abra a cesta e toque em **Continuar**. Confira cliente, passageiros, data e embarque.'],
      ['Registre a situação correta', 'Escolha a forma de pagamento. Se o valor já entrou, use **Confirmar pagamento**. Se ainda falta receber, marque **Cliente vai pagar depois** e use **Registrar a receber**.'],
      ['Confira o movimento', 'Em **Caixa › Extrato**, consulte **Entradas**, **Saídas**, **A receber** ou **A pagar**. Só use **Recebi** ou **Paguei** depois de conferir o valor. Para recuperar o comprovante, use **Ver recibo**.'],
      ['Feche no fim do turno', 'Toque em **Fechar caixa** e conte o dinheiro da gaveta. Se você não fechar, o caixa fecha sozinho às 00:59, sem a contagem.'],
    ], aviso: ['Venda local ou reserva da Turiva?', 'Use o Caixa para o que foi vendido no balcão. Para atender um pedido que apareceu em **Operações**, trabalhe na própria reserva.'] },
    { id: 'cooperativa', de: 'cooperativa', icone: 'fila', titulo: 'Organize a fila da cooperativa', caminho: 'Menu › Fila', abrir: ['/fila', 'Abrir Fila'], passos: [
      ['Cadastre a equipe', 'Na tela da equipe, informe nome, CPF e WhatsApp. Escolha a categoria: **Motorista**, **Guia** ou toque em **Acrescentar** e escreva outra, como Fotógrafo. Diga também se a pessoa usa veículo próprio.'],
      ['Marque o que cada pessoa faz', 'No cadastro, marque os veículos e serviços opcionais e escreva a placa e o modelo. Cada veículo tem a sua fila, e a pessoa entra só nas que você marcou. Uma cooperativa não tem limite de pessoas.'],
      ['Deixe a fila chamar', 'Cada pedido vai para quem está na frente e tem o veículo, a cidade e a data livres. Sem resposta em 3 minutos, o próximo também é chamado. Quem não respondeu continua na frente. Só o serviço pago leva a pessoa para o final.'],
      ['Acompanhe e ajuste', 'Em **Fila**, veja quem está sendo chamado e os serviços marcados. Toque em uma pessoa para mudar o lugar, com o motivo, ou parar de chamar por enquanto. Use **Trocar** no serviço marcado para passar a outra pessoa. Tudo fica em **Histórico**.'],
      ['Mude as regras', 'Em **Regras**, escolha o tempo para aceitar, o tempo para o cliente pagar e o limite de recusas e de pedidos sem resposta.'],
      ['Despache com os dados certos', 'Ao tocar em **Despachar**, os dados de quem aceitou já vêm preenchidos, com a categoria da pessoa. Quem não usa veículo próprio não precisa de placa.'],
      ['Acerte com a equipe', 'Em **Financeiro › Repasses**, veja quanto cada pessoa fez, tem a receber e já recebeu. A conta sai sozinha: a taxa da Turiva, a parte da cooperativa e o resto para quem fez, menos o que a pessoa já recebeu no embarque. Em **Divisão do valor**, mude a parte da cooperativa se precisar. Abra a pessoa, escolha os serviços e toque em **Registrar pagamento**. O pagamento é feito por você, fora do painel.'],
    ], aviso: ['Quando ninguém aceita', 'Se a fila acabar, você recebe um aviso. Quem foi chamado ainda pode aceitar, e a cooperativa também pode aceitar e escolher quem vai. Vendas do **Caixa** não gastam a vez.'] },
    { id: 'vendedores', de: 'agencia', icone: 'equipe', titulo: 'Monte sua equipe de vendas', caminho: 'Menu › Vendedores', abrir: ['/vendedores', 'Abrir Vendedores'], passos: [
      ['Cadastre o vendedor', 'Toque em **Novo vendedor**. Informe nome, CPF, WhatsApp e comissão. Se quiser, defina desconto máximo e meta. Se a agência atende mais de uma cidade, escolha onde a pessoa trabalha: **Todas as cidades da agência** ou **Só algumas cidades**. Quem já tem conta de cliente pode usar o mesmo número; o acesso de cliente permanece separado. Não pode existir outro acesso ao painel com o número. Toque em **Enviar acesso pelo WhatsApp** para enviar o link de criação de senha.'],
      ['Entenda quem atende', 'A agência recebe os pedidos e cotações de todas as suas cidades. Cada vendedor ativo recebe só os das cidades dele, no painel e no WhatsApp, e no **Caixa** vende só os serviços delas. Um pedido com serviços em cidades diferentes só chega a quem atende todas. Quem aceitar primeiro atende. Para trocar, toque no nome de quem atende na reserva, ou em **Passar para vendedor**.'],
      ['Acompanhe as vendas', 'Escolha **Hoje**, **7 dias**, **15 dias**, **30 dias** ou **Período**, com início e fim. Toque na pessoa para ver vendas, formas de pagamento, despesas, repasses e o que está pendente.'],
      ['Confira o caixa de cada um', 'Na ficha da pessoa, abra **Caixas do período** e toque em **Conferir**. Informe o dinheiro que você recebeu. Se faltar ou sobrar, a diferença fica registrada.'],
      ['Pague a comissão', 'Na ficha, veja **Comissão a pagar** e toque em **Pagar**. O pagamento é feito por você, fora do painel: aqui fica o registro. Venda cancelada não gera comissão.'],
    ], aviso: ['Desativar, bloquear ou excluir', '**Desativar**: ainda entra para consultar e fechar o caixa. **Bloquear**: não entra mais. **Excluir**: sai da equipe, e o histórico fica. Nos três casos, a agência assume e conclui os serviços pendentes.'] },
    { id: 'imprevistos', icone: 'imprevistos', titulo: 'Resolva imprevistos', caminho: 'Use o código da reserva para localizar o pedido', suporte: true, passos: [
      ['A solicitação sumiu', 'Verifique **Novas** e **Ativas**. Limpe os filtros, confira a data e pesquise o código fora de Novas. O prazo pode ter acabado ou outra agência pode ter aceitado.'],
      ['Não chegam pedidos', 'Confira as cidades marcadas no perfil da agência, os serviços ligados, a frota liberada, a agenda e os avisos de Meu plano. Se você é vendedor, peça à agência para conferir esses itens. Se precisar, peça à Turiva para verificar o acesso.'],
      ['O despacho está bloqueado', 'Confira se o pagamento foi confirmado e se o serviço está ativo. Verifique placa, WhatsApp e disponibilidade do motorista e do veículo. Se a agenda indicar conflito, não force a saída.'],
      ['O cliente pediu alteração ou cancelamento', 'Registre o pedido e comunique o responsável da agência. Encaminhe à Turiva para análise quando necessário. Confira a situação antes de mobilizar a equipe. Não prometa devolução nem prazo sem confirmação.'],
      ['A reserva aparece como cancelada', 'Não inicie o serviço. Avise o motorista e confira se há outros trechos ainda ativos. Acompanhe o reembolso separadamente, sem presumir que já foi feito.'],
    ], aviso: ['Ao pedir ajuda', 'Informe código, data, etapa, mensagem de erro e o que já foi tentado. Esconda documentos, chaves Pix e telefones nas imagens. Nunca envie senha, código de acesso ou PIN.'] },
    { id: 'exemplo', icone: 'exemplo', titulo: 'Um pedido do início ao fim', caminho: 'Exercício fictício, sem cobrança nem envio real', passos: [
      ['Na véspera: cotação', 'Dois turistas pedem um buggy privativo para o Lado Leste. Confira veículo e equipe. Envie a proposta de R$ 450,00, com saída às 9h da pousada na vila.'],
      ['Depois do aceite: pagamento', 'O cliente aceita a proposta. A Turiva confirma o sinal de R$ 80,00 via Pix. O saldo de R$ 370,00 será pago diretamente ao prestador.'],
      ['Antes da saída: despacho', 'Em **Sem despacho**, selecione a reserva, confira o motorista e a placa, confirme o despacho e verifique se o cliente e o motorista receberam a OS.'],
      ['9h: embarque', 'Com o embarque confirmado, inicie o serviço. O motorista informa que recebeu os R$ 370,00. Confira e registre o recebimento uma vez.'],
      ['16h: retorno', 'No fim do passeio, peça o PIN ao cliente, confirme a conclusão e confira a reserva em **Concluídas**. Compare os valores no fechamento.'],
    ], aviso: ['Conferência do exemplo', 'R$ 80,00 + R$ 370,00 = R$ 450,00. Os valores servem só para treinar. Nas reservas reais, use os que aparecem no painel.'] },
  ] },
]

export const CHECKLIST = [
  ['Antes de abrir', ['Conferi a agenda, os veículos e os motoristas.', 'Revisei as saídas de hoje e os alertas das próximas 24 horas.', 'Verifiquei os pedidos e os prazos em Novas.']],
  ['Antes de cada saída', ['Confirmei código, data, horário, local e passageiros.', 'Verifiquei o pagamento do sinal e o saldo a receber.', 'Conferi placa, motorista, WhatsApp e ordem de serviço.', 'Verifiquei se o cliente e o motorista receberam a OS.']],
  ['No embarque e no retorno', ['Registrei o início depois do embarque real.', 'Confirmei o saldo recebido ou verifiquei que era zero.', 'Concluí com o PIN e conferi a situação.']],
  ['No fechamento', ['Conferi Financeiro e Caixa separadamente.', 'Anotei pendências, cancelamentos e saídas do próximo turno.']],
]

// Dúvidas que o manual em PDF não cobre. Cada resposta foi conferida no painel.
export const DUVIDAS = [
  ['Como atualizo minhas regiões de atendimento?', 'Abra a linha **Regiões de atendimento** em Meu Perfil, selecione os municípios dentro dos estados e toque em **Salvar regiões**. Se precisar, toque em **Adicionar outra cidade**, busque o município e selecione o resultado. O catálogo de Serviços usa os estados, mas os pedidos e os vendedores seguem as cidades selecionadas.', '/manual/regioes', 'Ler sobre regiões'],
  ['Por que uma cidade está bloqueada no site?', 'Para novos pedidos, ela precisa ter serviços disponíveis e agência ativa apta a atendê-la. Para cotações, precisa haver agência habilitada a responder. Confira os municípios de atendimento e as ofertas.', '/manual/regioes', 'Ler sobre regiões'],
  ['Como altero os dados do novo perfil?', 'Toque na linha do dado em Meu Perfil e salve separadamente. O documento do login permanece protegido. O cadastro Pagar.me permanece oculto; os dados anteriores e o Pix são preservados.', '/perfil', 'Abrir Meu perfil'],
  ['Posso cadastrar alguém que já é cliente como vendedor?', 'Sim. Use os dados corretos em **Novo vendedor**. A conta de cliente não vai para a agência; os dois acessos ficam separados. Não pode haver outro acesso ao painel ou cadastro de agência em análise com o mesmo WhatsApp.', '/vendedores', 'Abrir Vendedores'],
  ['Quantos vendedores posso ter?', 'No plano Essencial, um vendedor ativo. No Completo, quantos quiser. Vendedor desativado, bloqueado ou excluído não conta. Cadastre em **Vendedores › Novo vendedor**.', '/vendedores', 'Abrir Vendedores'],
  ['Para onde vai o dinheiro da venda do vendedor?', 'Para a agência. O vendedor não tem conta de recebimento no painel: o Pix do site e os dados de pagamento são sempre os da agência. O dinheiro que ele recebe na mão entra no caixa dele e é conferido por você em **Vendedores**.', '/vendedores', 'Abrir Vendedores'],
  ['Qual a diferença entre o plano Essencial e o Completo?', 'Os dois têm loja com a sua marca, reserva e pagamento na loja, catálogo, caixa, clientes e agenda. O Essencial trabalha só com valor fixo. O Completo também recebe pedidos de cotação, deixa você escolher o sinal da sua loja e não tem comissão da Turiva no que você vende na sua loja. No site oficial, a comissão é a mesma nos dois.', '/plano', 'Ver Meu plano'],
  ['Como dou baixa em uma reserva?', 'Dar baixa é concluir o serviço. Em **Operações › Em andamento**, toque em **Concluir**, digite o PIN de quatro dígitos do cliente e toque em **Confirmar e concluir**. Se a reserva ainda não estiver em andamento, toque antes em **Iniciar**. Para dar baixa só no saldo pago no embarque, use **Confirmar saldo recebido** em **Saldos presenciais**. Nas vendas do Caixa, abra **Extrato › A receber** e toque em **Recebi**.', '/dashboard', 'Abrir Operações'],
  ['Posso escolher quanto o cliente paga de sinal?', 'Sim, no plano Completo. Em **Minha loja**, abra **Pagamento** e escreva a porcentagem que quiser, de 1% a 100%. Vale para os próximos pedidos da sua loja, e o que já foi pedido não muda. No site da Turiva, vale o sinal combinado com ela.', '/loja', 'Abrir Minha loja'],
  ['Um serviço pode ter outro sinal?', 'Sim, no plano Completo e nas cooperativas. Em **Serviços**, toque em **Definir preço** (ou **Meu preço**, se já tiver um) e preencha **Sinal deste serviço**. Vale na sua loja e no site da Turiva, só para os próximos pedidos.', '/servicos', 'Abrir Serviços'],
  ['Como o pagamento da reserva é dividido?', 'O cliente paga o sinal por Pix na plataforma e o restante no embarque, direto a quem faz o serviço. A comissão da Turiva é uma porcentagem do valor total da reserva e sai do sinal. O que sobra do sinal é da sua agência. A porcentagem que vale para você está em **Meu plano**, e a sua parte de cada reserva aparece em **Financeiro › Meus recebimentos**.', '/plano', 'Ver Meu plano'],
  ['Quando a Turiva me repassa o sinal?', 'Com a sua conta do Mercado Pago conectada e o recebimento na hora liberado pela Turiva, a sua parte cai nela assim que o cliente paga o Pix, já sem a comissão da Turiva e a taxa do Mercado Pago. Sem conta conectada, a Turiva repassa depois do serviço concluído. No plano Completo, nas vendas da sua loja, não há comissão. Confira em **Meu Perfil** se os seus dados de recebimento estão preenchidos.', '/perfil', 'Abrir Meu perfil'],
  ['Como recebo minha parte na hora pelo Mercado Pago?', 'Em **Meu Perfil**, toque em **Mercado Pago** e em **Conectar Mercado Pago**. Entre com a conta da agência e autorize. No aplicativo do Mercado Pago, deixe uma chave Pix cadastrada: sem ela, a cobrança não sai na sua conta e a Turiva recebe por você. O que caiu na sua conta aparece em **Financeiro › Meus recebimentos** como **Direto na sua conta**. Motorista, guia e serviço opcional continuam recebendo no embarque.', '/perfil', 'Abrir Meu perfil'],
  ['O cliente cancelou e o sinal já caiu na minha conta. E agora?', 'Se ele tiver direito à devolução, a Turiva devolve pelo Mercado Pago: sai da sua conta a sua parte e da conta da Turiva a comissão. Deixe saldo na conta para a devolução passar. Fale com a Turiva antes de devolver por conta própria, para o cliente não receber duas vezes.', '/dashboard', 'Abrir Operações'],
  ['Posso cobrar um valor diferente do da Turiva?', 'Sim. Em **Preços**, toque no veículo ou no opcional dentro do serviço, digite o seu valor e toque em **Salvar valor**. Vale na hora, na sua loja, no balcão e no turivabrasil.com, que mostra sempre o menor preço entre as agências. O que você não definir continua com o preço da Turiva.', '/precos', 'Abrir Preços'],
  ['Por que o site mostra um preço menor que o meu?', 'O turivabrasil.com mostra sempre o menor valor entre as agências que fazem o serviço na cidade. Em **Serviços** ou **Preços**, abra o serviço para ver o menor valor do site. Se o seu for o menor, você recebe o pedido primeiro, por 15 minutos; depois ele abre para as outras pelo mesmo valor. Se outra agência tiver o mesmo valor, as duas recebem juntas, e quem aceitar primeiro atende. Na sua loja vale sempre o seu preço.', '/precos', 'Abrir Preços'],
  ['O cliente escolheu um veículo que eu tenho e outro que não tenho. O que acontece?', 'O pedido vai só para a agência que tem todos os veículos e serviços opcionais escolhidos. Se nenhuma tiver, o turivabrasil.com avisa o cliente e divide o pedido: você recebe só a parte que a sua frota atende. Por isso, desligue em **Serviços › Veículos** o que a agência não tem.', '/servicos#veiculos', 'Abrir Veículos'],
  ['E se um veículo meu não tiver valor em um serviço?', 'No plano Completo ele aparece para o cliente como **Sob cotação**: em vez de reservar na hora, ele pede e você responde com o valor. Se você não faz aquele serviço com o veículo, toque na célula em **Preços** e desligue a chave.', '/precos', 'Abrir Preços'],
  ['Como crio um cupom de desconto?', 'Em **Serviços › Cupons**, toque em **Novo cupom**. Ele vale na hora, sem aprovação. O desconto sai da sua venda, e o sinal é calculado sobre o valor já com desconto. Os cupons da Turiva só funcionam no site oficial.', '/servicos#cupons', 'Abrir Cupons'],
  ['Como cobro mais caro na alta temporada?', 'Em **Serviços › Temporadas**, toque em **Nova temporada**. Escolha **Todo ano** ou **Datas exatas** e o acréscimo. Ele entra só nos passeios e translados que você criou. Os da Turiva seguem as temporadas da Turiva. Duas regras no mesmo dia não somam.', '/servicos#temporadas', 'Abrir Temporadas'],
  ['O que acontece se a mensalidade vencer?', 'No dia do vencimento você ainda trabalha. No dia seguinte, o que é novo fica bloqueado: aceitar, cotar, vender, publicar e mexer na loja. O que você já assumiu continua liberado até o fim: despachar, concluir, receber e falar com o cliente. Depois do pagamento, o acesso volta.', '/plano', 'Ver Meu plano'],
  ['Se eu pagar o plano antes do vencimento, perco dias?', 'Não. Os dias que restam são somados. Se você trocar de plano, os dias são convertidos pelo preço do plano novo, e a data aparece antes de você pagar.', '/plano', 'Ver Meu plano'],
  ['Como publico fotos e vídeos?', 'Em **Publicações**, toque em **Novo post** e escolha fotos ou vídeos. Escreva o título e a legenda e toque em **Publicar**. O post aparece na Descubra e no seu perfil público.', '/publicacoes', 'Abrir Publicações'],
  ['Qual aplicativo Turiva devo instalar?', 'Abra turivabrasil.com/agencia/ se administra a agência, /vendas/ se é vendedor, /motorista/ se trabalha na fila da cooperativa, ou /admin/ se é administrador da Turiva. No iPhone, Compartilhar e Adicionar à Tela de Início; no Android, Instalar aplicativo. Entre com sua conta e ative as notificações no aplicativo certo. O painel antigo /operador/ continua funcionando.'],
  ['Como recebo os avisos no celular?', 'Toque em **Ativar** quando o painel mostrar **Ative as notificações**. No iPhone, primeiro adicione o app à Tela de Início (Compartilhar, depois Adicionar à Tela de Início) e abra por lá.'],
  ['Posso mudar o @ da agência?', 'Sim, em **Meu Perfil**, no campo **Nome de usuário**, até 2 vezes a cada 15 dias. O endereço da sua loja usa esse @: se mudar, confira e compartilhe o link novo.', '/perfil', 'Abrir Meu perfil'],
]

// Só para cooperativas, na frente das outras.
export const DUVIDAS_DA_FILA = [
  ['Fiquei sem internet na minha vez. Perco o lugar?', 'Não. O próximo também é chamado, mas quem não respondeu continua na frente para o próximo pedido e ainda pode aceitar enquanto ninguém aceitou. Só depois de 3 pedidos seguidos sem resposta a pessoa fica indisponível, com o lugar guardado.', '/fila', 'Abrir Fila'],
  ['Quando a pessoa vai para o final da fila?', 'Quando o cliente paga o serviço que ela aceitou. O último lugar é sempre de quem aceitou o serviço pago mais recente. Aceitar e o cliente não pagar não muda o lugar. Recusar 3 pedidos seguidos também leva para o final.', '/fila', 'Abrir Fila'],
  ['O pedido tem dois veículos. Quem atende?', 'São chamadas duas pessoas, cada uma na fila do seu veículo. A reserva é confirmada para o cliente quando a equipe estiver completa.', '/fila', 'Abrir Fila'],
  ['Por que alguém da equipe aparece com valor a devolver?', 'Porque recebeu do cliente, no embarque, mais do que a parte dessa pessoa. Isso acontece quando a taxa da Turiva somada à parte da cooperativa é maior que o sinal pago pela loja. O valor é descontado no próximo pagamento.', '/financeiro?aba=repasses', 'Abrir Repasses'],
  ['Quantas pessoas a cooperativa pode cadastrar?', 'Quantas quiser, em qualquer plano.', '/vendedores', 'Abrir a equipe'],
]

export const ASSUNTOS = GRUPOS.flatMap((g) => g.assuntos.map((a) => ({ ...a, grupo: g.titulo })))
const semMarca = (t) => t.replace(/\*\*/g, '')
export const semAcento = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const palheiro = (partes) => semAcento(semMarca(partes.flat(2).filter(Boolean).join(' ')))

// O vendedor só abre as telas dele: dúvida que leva a uma tela da agência não aparece.
const TELAS_DO_VENDEDOR = ['/fila', '/dashboard', '/caixa', '/clientes', '/financeiro', '/manual', '/perfil'];
const abreParaVendedor = (to) => TELAS_DO_VENDEDOR.includes(String(to).split(/[?#]/)[0]);
/** O manual de quem está lendo: a agência não vê a página do vendedor, e vice-versa. */
export function manualDe(vendedor = false, admin = false, fila = false) {
  const troca = fila ? (vendedor ? 'vendedor' : 'vendedores') : null // a página da fila entra no lugar desta
  const serve = (a) => a.id !== troca && (!a.de || a.de === (vendedor ? 'vendedor' : 'agencia') || (fila && a.de === (vendedor ? 'fila' : 'cooperativa')) || (admin && !vendedor && ['admin', 'cooperativa'].includes(a.de)))
  const comFila = (a) => (fila && a.areas ? { ...a, areas: a.areas.flatMap((x) => (x[0] === '/dashboard' ? [x, ['/fila', 'Fila', vendedor ? 'Veja o seu lugar em cada veículo e os serviços marcados.' : 'Acompanhe a ordem de cada veículo e quem está sendo chamado.']] : x[0] === '/vendedores' ? [[x[0], 'Equipe', 'Cadastre quem executa os serviços e o que cada pessoa faz.']] : [x])) } : a)
  const ajuste = (b) => { const a = comFila(b); return (vendedor && a.areas ? { ...a, areas: a.areas.filter(([to]) => abreParaVendedor(to)).map((x) => (x[0] === '/financeiro' ? [x[0], x[1], 'Veja suas vendas, seus caixas e sua comissão.'] : x[0] === '/perfil' ? [x[0], x[1], 'Toque no nome ou na foto, no fim do menu, para trocar a foto.'] : x)) } : a) }
  const daFila = fila ? DUVIDAS_DA_FILA.filter((d) => !vendedor || d[2] === '/fila') : []
  const grupos = GRUPOS.map((g) => ({ ...g, assuntos: g.assuntos.filter(serve).map(ajuste) })).filter((g) => g.assuntos.length)
  return { grupos, assuntos: grupos.flatMap((g) => g.assuntos.map((a) => ({ ...a, grupo: g.titulo }))), duvidas: [...daFila, ...(vendedor ? DUVIDAS.filter((d) => !d[2] || (abreParaVendedor(d[2]) && !['/manual/regioes','/perfil'].includes(d[2]))) : fila ? DUVIDAS.filter((d) => d[2] !== '/vendedores') : DUVIDAS)] }
}

/** Busca simples: todas as palavras precisam aparecer. Diz em qual passo achou. */
export function buscarNoManual(termo, manual = manualDe()) {
  const palavras = semAcento(termo).split(/[^a-z0-9@]+/).filter((p) => p.length > 1)
  if (!palavras.length) return null
  const tem = (t) => palavras.every((p) => t.includes(p))
  return {
    assuntos: manual.assuntos.filter((a) => tem(palheiro([a.titulo, a.caminho, a.intro, a.passos || [], (a.areas || []).map((x) => x.slice(1)), a.aviso])))
      .map((a) => ({ ...a, achou: [...(a.passos || []), a.aviso].find((p) => p && tem(palheiro(p)))?.[0] || null })),
    duvidas: manual.duvidas.filter((d) => tem(palheiro(d.slice(0, 2)))),
  }
}

// Telas para onde o manual e o chat podem levar (o chat não inventa endereço).
export const TELAS = [...new Set([...GRUPOS[0].assuntos[1].areas.map((a) => a[0]), ...ASSUNTOS.map((a) => a.abrir?.[0]), ...DUVIDAS.map((d) => d[2]), '/manual', ...ASSUNTOS.map((a) => '/manual/' + a.id), '/manual/checklist'].filter(Boolean))]

/** O manual de cada perfil em texto, estável para o cache. */
const textoDoManual = ({ grupos, duvidas }, turno = true) => [
  ...grupos.map((g) => [`# ${g.titulo}`, ...g.assuntos.map((a) => [
    `## ${a.titulo}${a.de === 'vendedor' ? ' (só para o vendedor da agência)' : a.de === 'admin' ? ' (só para Admin)' : a.de === 'fila' ? ' (só para quem trabalha na fila)' : a.de === 'cooperativa' ? ' (só para cooperativas)' : a.de ? ' (só a agência)' : ''} [página do manual: /manual/${a.id}]`, `Caminho: ${a.caminho}${a.abrir ? ` [tela: ${a.abrir[0]}]` : ''}`, a.intro,
    ...(a.areas || []).map(([to, nome, t]) => `- ${nome} [tela: ${to}]: ${t}`),
    ...(a.passos || []).map(([t, x], i) => `${i + 1}. ${t}: ${semMarca(x)}`),
    a.destaque?.tipo === 'conta' && `${a.destaque.titulo}: total ${a.destaque.total}, sinal ${a.destaque.sinal}, saldo ${a.destaque.saldo}. Valores ilustrativos.`,
    a.destaque?.tipo === 'exemplo' && `${a.destaque.titulo}: ${a.destaque.texto}`,
    a.aviso && `${a.aviso[0]}: ${semMarca(a.aviso[1])}`,
  ].filter(Boolean).join('\n'))].join('\n\n')),
  '# Dúvidas frequentes\n\n' + duvidas.map(([p, r, to]) => `P: ${p}\nR: ${semMarca(r)}${to ? ` [tela: ${to}]` : ''}`).join('\n\n'),
  turno && '# Checklist de turno [página do manual: /manual/checklist]\n\n' + CHECKLIST.map(([t, l]) => `${t}:\n${l.map((x) => '- ' + x).join('\n')}`).join('\n\n'),
].filter(Boolean).join('\n\n')

export const MANUAL_EM_TEXTO = textoDoManual(manualDe())
export const MANUAL_EM_TEXTO_VENDEDOR = textoDoManual(manualDe(true))
export const MANUAL_EM_TEXTO_ADMIN = textoDoManual(manualDe(false, true))
// Cooperativa: vai depois do manual comum, que continua igual para o cache.
const daFila = (vendedor) => textoDoManual({ grupos: [{ titulo: 'Cooperativa com fila', assuntos: ASSUNTOS.filter((a) => a.id === (vendedor ? 'minhafila' : 'cooperativa')) }], duvidas: DUVIDAS_DA_FILA }, false)
export const MANUAL_DA_COOPERATIVA = daFila(false), MANUAL_DA_EQUIPE = daFila(true)
