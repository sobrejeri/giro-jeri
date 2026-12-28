import { FAQ_TURIVA } from './faqTurivaDados.js';

// Um cadastro pode ser comum a agência e operador. Turista nunca recebe
// respostas operacionais. O perfil é escolhido pela rota e pela autenticação,
// não pelo corpo enviado pelo navegador. Não fazemos busca aproximada que possa
// responder incorretamente sobre aceite, pagamento, cancelamento ou despacho.
export const normalizarPergunta = (texto) => String(texto || '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const perfis = ['turista', 'agencia', 'operador'];
const indices = new Map(perfis.map((perfil) => [perfil, new Map()]));
for (const item of FAQ_TURIVA) {
  for (const perfil of item.perfis) {
    const indice = indices.get(perfil);
    if (!indice) throw new Error('Perfil de FAQ inválido');
    for (const texto of item.perguntas) {
      const chave = normalizarPergunta(texto);
      if (!chave) throw new Error('Pergunta de FAQ vazia');
      // Empate: nunca escolher arbitrariamente um procedimento.
      if (indice.has(chave)) indice.set(chave, null);
      else indice.set(chave, item);
    }
  }
}

export const encontrarFAQ = (perfil, pergunta) => indices.get(perfil)?.get(normalizarPergunta(pergunta)) || null;

// Respostas específicas do vendedor, conforme a seção "Venda em nome da agência"
// do manual. Somente a identidade de vendedor autenticada pode usar este índice.
const faqVendedor = [
  {
    perguntas: ['Onde vejo minha comissão?', 'Como vejo minha comissão?', 'Onde acompanho minhas comissões?', 'Onde consulto minhas comissões?', 'Como consultar minha comissão?'],
    resposta: 'Abra **Financeiro** e escolha o período: Hoje, 7 dias, 15 dias, 30 dias ou Período. Ali você acompanha a sua comissão.',
    link: ['Abrir Financeiro', '/financeiro'],
  },
  {
    perguntas: ['Quando minha comissão conta?', 'Quando ganho comissão?', 'Quando é contabilizada minha comissão?', 'Quando entra minha comissão?', 'Quando a comissão de uma venda é registrada?'],
    resposta: 'A comissão conta quando a venda é paga. Na reserva do site com sinal, conta quando o serviço é concluído. Venda cancelada não gera comissão.',
    link: ['Abrir Financeiro', '/financeiro'],
  },
  {
    perguntas: ['Quem pode recusar um pedido?', 'Posso recusar um pedido?', 'Como recusar um pedido?', 'Vendedor pode recusar uma solicitação?', 'Posso recusar uma solicitação?'],
    resposta: 'Só a agência pode recusar um pedido. Se não puder atender, deixe para outro vendedor ou avise a agência.',
  },
  {
    perguntas: ['O Pix da venda cai na minha conta?', 'O Pix do cliente vai para mim?', 'Quem recebe o Pix do cliente?', 'Recebo o Pix da venda?', 'Para qual conta vai o Pix da venda?'],
    resposta: 'Não. O pagamento do cliente vai para a agência. O seu caixa é individual; a agência confere o dinheiro da gaveta e registra os repasses e comissões.',
    link: ['Abrir Caixa', '/caixa'],
  },
  {"perguntas":["Sou vendedor. Como funciona a minha comissão?"],"resposta":"Confira a comissão em **Financeiro**. Ela é contabilizada quando a venda é paga; na reserva do site com sinal, só ao concluir o serviço. O pagamento da comissão é feito pela agência.","link":["Abrir Financeiro","/financeiro"]},
  {"perguntas":["Como entro como vendedor pelo WhatsApp?","Posso entrar no painel do vendedor pelo site?","Por que pediram meu CPF no login?"],"resposta":"Use o WhatsApp cadastrado pela agência na entrada do site ou do painel e confirme o código. Se o número ainda não foi confirmado para o painel, a própria tela pede o CPF do cadastro uma vez. Nunca compartilhe o código ou seu documento aqui."},
  {"perguntas":["Já sou cliente e vendedor, posso usar o mesmo WhatsApp?","Como alternar entre cliente e vendedor?"],"resposta":"A conta de cliente e a de vendedor são separadas, mesmo com o mesmo WhatsApp. Use o login do site para acessar o painel e a opção Entrar na conta de cliente, quando aparecer, para acompanhar pedidos pessoais."},
  {"perguntas":["Quais cidades eu posso atender?","Posso vender em outra cidade?","Por que não vejo serviços de outra cidade?"],"resposta":"A sua cobertura vem da agência. Você recebe e atende os pedidos das cidades selecionadas por ela, conforme serviços e regras da conta. Para alterar a cobertura, fale com a agência; não há seleção própria de cidades para o vendedor."},
  {"perguntas":["Como responder ida e volta como vendedor?","Tem dois valores na cotação, como envio?"],"resposta":"Em **Operações › Novas**, abra o cartão agrupado de ida e volta, informe o preço de cada trecho, confira o total e envie ao cliente pelo painel. Confirme e execute cada serviço conforme a situação dele.","link":["Abrir Novas","/dashboard?tab=novas"]},
  {"perguntas":["Por que o vendedor não pode cadastrar regiões?","O vendedor pode alterar a região da agência?"],"resposta":"A gestão das regiões, dos serviços, preços, frota e loja é da agência. Se precisar atender um novo município, combine com ela."},
  {"perguntas":["O cliente já tem cadastro, posso vender para ele?","Minha conta de cliente fica com a agência?"],"resposta":"O seu acesso de cliente continua separado do acesso de vendedor. No Caixa, identifique o cliente da venda pelo fluxo disponível; nunca use a própria conta do cliente ou peça seu código de login."},
];
const indiceVendedor = new Map();
for (const item of faqVendedor) for (const pergunta of item.perguntas) {
  const chave = normalizarPergunta(pergunta);
  if (!chave || indiceVendedor.has(chave)) throw new Error('FAQ de vendedor inválido ou duplicado');
  indiceVendedor.set(chave, item);
}

// Reaproveite para vendedor apenas as respostas comuns de Operações e Caixa.
export const serveAoVendedor = (item) => /^\/(dashboard|caixa)\b/.test(item.link?.[1] || '') && !/recusar/.test(normalizarPergunta(item.perguntas.join(' ')));

export function responderFAQ(perfil, pergunta, vendedor = false) {
  const item = vendedor && perfil === 'agencia' ? indiceVendedor.get(normalizarPergunta(pergunta)) || encontrarFAQ(perfil, pergunta) : encontrarFAQ(perfil, pergunta);
  if (!item || (vendedor && (perfil !== 'agencia' || (!indiceVendedor.has(normalizarPergunta(pergunta)) && !serveAoVendedor(item))))) return null;
  return item.resposta + (item.link ? '\n\n[' + item.link[0] + '](' + item.link[1] + ')' : '');
}

// O painel de agências usa user_type=operator; o Admin é o operador Turiva.
// No site, inclusive em modo de demonstração Admin, usa-se somente o FAQ turista.
export const perfilPainelFAQ = (user) =>
  user?.user_type === 'admin' ? 'operador' : user?.user_type === 'operator' ? 'agencia' : null;
