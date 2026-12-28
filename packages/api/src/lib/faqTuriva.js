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
