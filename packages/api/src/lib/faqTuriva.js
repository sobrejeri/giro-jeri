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

// Vendedor da agência: vale só o que é igual para os dois (pedidos e caixa). O
// resto (plano, loja, repasse, financeiro, recusa) muda para ele: quem responde
// é a IA, que sabe com quem fala.
export const serveAoVendedor = (item) => /^\/(dashboard|caixa)\b/.test(item.link?.[1] || '') && !/recusar/.test(normalizarPergunta(item.perguntas.join(' ')));

export function responderFAQ(perfil, pergunta, vendedor = false) {
  const item = encontrarFAQ(perfil, pergunta);
  if (!item || (vendedor && !serveAoVendedor(item))) return null;
  return item.resposta + (item.link ? '\n\n[' + item.link[0] + '](' + item.link[1] + ')' : '');
}

// O painel de agências usa user_type=operator; o Admin é o operador Turiva.
// No site, inclusive em modo de demonstração Admin, usa-se somente o FAQ turista.
export const perfilPainelFAQ = (user) =>
  user?.user_type === 'admin' ? 'operador' : user?.user_type === 'operator' ? 'agencia' : null;
