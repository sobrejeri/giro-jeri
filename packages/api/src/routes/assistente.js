// Assistente do cliente no site oficial (/api/assistente). Enquanto não for
// liberado, só responde ao Admin. Funciona sem login depois de liberado.
import { Router } from 'express';
import { responderFAQCliente } from '../services/faqCliente.js';
import { criarLimites } from '../services/ajudaChat.js';
import { assistenteLigado, criarCatalogo, lerFim, montarPedidoDoCliente } from '../services/assistenteCliente.js';
import { criarConversa } from './ajuda.js';
import { listarPasseios } from './tours.js';
import { listarRotas } from './transfers.js';

// A tela traduz pelo código; estes textos são a reserva em português.
const AVISOS = {
  andamento: 'Espere a resposta anterior terminar.',
  pessoa: 'Você chegou ao limite de perguntas de hoje. Fale com a Turiva pelo WhatsApp.',
  dia: 'O assistente chegou ao limite de hoje. Fale com a Turiva pelo WhatsApp.',
};
const FORA = 'O assistente está fora do ar agora. Fale com a Turiva pelo WhatsApp.';
const FALHAS = {
  conta: FORA, pedido: FORA, cheio: 'O assistente está ocupado agora. Tente de novo em um minuto.',
  falhou: 'Não consegui responder agora. Tente de novo.', vazio: 'Não consegui responder agora. Tente de novo.',
  recusou: 'Não posso responder essa pergunta aqui. Tente perguntar de outro jeito.',
};

export function createAssistenteRouter({ authenticate, env = process.env, cliente, orcamento, catalogo = criarCatalogo({ passeios: listarPasseios, rotas: listarRotas }),
  limites = criarLimites({ env, chave: 'ASSISTENTE', pessoa: 20, geral: 60 }) }) {
  const router = Router(), ligada = (req) => assistenteLigado(req.user, env);
  const quem = (req) => req.user?.id || `ip:${req.ip}`;
  // Visitante sem login passa direto; com login, vale a conta.
  router.use((req, res, next) => (req.headers.authorization ? authenticate(req, res, next) : next()));
  router.use((_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
  router.get('/', (req, res) => res.json({ ligado: ligada(req), restantes: ligada(req) ? limites.restantes(quem(req)) : 0 }));
  router.post('/', criarConversa({
    ligada, limites, cliente, env, orcamento, faq: (_req, pergunta) => responderFAQCliente(pergunta, catalogo), extrasFAQ: { cartoes: [], conferir: false }, nome: 'assistente', avisos: AVISOS, falhas: FALHAS, quem,
    montar: async (req, p, mensagens) => {
      req.catalogo = await catalogo();
      return montarPedidoDoCliente({ mensagens, catalogo: req.catalogo, idioma: p.idioma });
    },
    extras: (req, texto, mensagens) => lerFim(texto, mensagens, req.catalogo),
  }));
  return router;
}
