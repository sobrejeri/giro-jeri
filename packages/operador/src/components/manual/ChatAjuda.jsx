import { BadgePercent, CalendarX2, CarFront, Send, Undo2 } from 'lucide-react'
import { api } from '../../lib/api'
import { destinoSeguro } from '../../lib/ajuda'
import { useAuth } from '../../contexts/AuthContext'
import { ehVendedor, telaDoVendedor } from '../../lib/vendedores'
import ChatTuriva from '../../../../shared/ChatTuriva.jsx'
import { privacidadeChat } from '../../../../shared/chatPrivacidade.js'
export { FotoTuriva, NomeTuriva } from '../../../../shared/ChatTuriva.jsx'

// O cartão mostra o assunto curto; o toque envia a pergunta inteira.
export const SUGESTOES = [
  { nome: 'Enviar uma cotação', pergunta: 'Como envio uma cotação?', Icone: Send },
  { nome: 'Despachar uma reserva', pergunta: 'Quando posso despachar uma reserva?', Icone: CarFront },
  { nome: 'Fechar um dia na agenda', pergunta: 'Como fecho um dia na agenda?', Icone: CalendarX2 },
  { nome: 'Cliente quer cancelar', pergunta: 'O cliente pediu para cancelar. O que eu faço?', Icone: Undo2 },
]
// Vendedor: agenda é da agência; no lugar, a comissão dele.
export const sugestoesDe = (vendedor) => (vendedor ? SUGESTOES.map((s) => (s.Icone === CalendarX2 ? { nome: 'Minha comissão', pergunta: 'Sou vendedor. Como funciona a minha comissão?', Icone: BadgePercent } : s)) : SUGESTOES)
const destinoDoVendedor = (h) => { const d = destinoSeguro(h); return !d || d === 'whatsapp' || telaDoVendedor(d.split(/[?#]/)[0]) ? d : null }
const politica = privacidadeChat('pt')
const TEXTOS = {
  janela: 'Conversa com turivabrasil', papel: 'Assistente virtual', titulo: 'Como posso ajudar?',
  subtitulo: 'Pergunte com as suas palavras ou comece por um destes assuntos.',
  outra: 'Começar outra conversa', fechar: 'Fechar o chat', voce: 'Você', pensando: 'Procurando no manual…',
  parou: 'A resposta parou aqui. Peça “continue” se precisar do resto.', falhou: 'Não consegui responder agora.',
  repetir: 'Tentar de novo', falar: 'Falar com a Turiva', campo: 'Sua pergunta', exemplo: 'Escreva a sua dúvida',
  parar: 'Parar a resposta', enviar: 'Enviar pergunta', avisoCurto: politica.avisoCurto, privacidade: politica.link,
  aviso: politica.aviso,
}

export default function ChatAjuda({ tela, ...resto }) {
  const vendedor = ehVendedor(useAuth().user)
  return <ChatTuriva textos={TEXTOS} sugestoes={sugestoesDe(vendedor)} destino={vendedor ? destinoDoVendedor : destinoSeguro} perguntar={(mensagens, sinal) => api.perguntarAjuda({ mensagens, tela }, sinal)} {...resto}/>
}
