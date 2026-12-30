// Cooperativa: quem trabalha em fila única e como as telas chamam a equipe.
import { emMinutos, pessoal } from '../../../api/src/lib/filaCooperativa.js'

/** A cooperativa ou alguém da equipe dela. Agência comum: false. */
export const naFila = (user) => !!(user?.cooperativa || user?.vendedor?.motorista)
/** Quem está na fila: 'Motorista', 'Guia' ou a categoria do cadastro. Vendedor de agência: null. */
export const daEquipe = (user) => user?.vendedor?.motorista || null
/** 'cooperativa' ou 'agência': as duas são femininas, a frase não muda. */
export const casa = (user) => (naFila(user) ? 'cooperativa' : 'agência')

/** Como as telas chamam a equipe. `papel` vazio = vendedores da agência. */
export function nomesDaEquipe(papel) {
  if (!papel) return { um: 'vendedor', varios: 'vendedores', Um: 'Vendedor', Varios: 'Vendedores', menu: 'Vendedores' }
  const p = pessoal(papel)
  return { ...p, menu: papel === 'outro' ? 'Equipe' : p.Varios }
}

export const SITUACAO = {
  livre: { rotulo: 'Livre', cor: 'bg-emerald-50 text-emerald-800' },
  chamado: { rotulo: 'Com pedido na tela', cor: 'bg-orange-50 text-orange-800' },
  aguardando: { rotulo: 'Esperando o cliente pagar', cor: 'bg-amber-50 text-amber-900' },
  ocupado: { rotulo: 'Em serviço hoje', cor: 'bg-sky-50 text-sky-800' },
  indisponivel: { rotulo: 'Indisponível', cor: 'bg-gray-100 text-gray-600' },
}
export const MOTIVO = { sem_resposta: 'não respondeu 3 pedidos seguidos', cooperativa: 'marcado pela cooperativa', motorista: 'avisou que não está disponível' }

/** As regras em frases, para a tela Fila. */
export function regrasDaFila(r, papel) {
  const p = pessoal(papel), aceite = emMinutos(r.minutos_aceite), pagar = emMinutos(r.minutos_pagamento)
  return [
    ['Uma fila para cada veículo ou serviço', 'Atender um buggy muda só o lugar na fila do buggy.'],
    [`${aceite[0].toUpperCase() + aceite.slice(1)} para responder`, 'Sem resposta, o próximo também é chamado. Quem não respondeu continua na frente para o próximo pedido e ainda pode aceitar enquanto ninguém aceitou.'],
    ['Só o serviço pago gasta a vez', `Quando o cliente paga, o ${p.um} vai para o final da fila. O último lugar é sempre de quem aceitou o serviço pago mais recente.`],
    [`O cliente tem ${pagar} para pagar`, 'Nesse tempo, quem aceitou guarda o lugar e não recebe outro pedido. Se o cliente não pagar, a pessoa continua na frente.'],
    ['Data ocupada não perde a vez', 'Quem já tem serviço naquele dia é pulado e continua no mesmo lugar. Translado ocupa só o horário.'],
    ['Cancelou depois de pago', 'A pessoa volta ao lugar que tinha.'],
    ...(r.faltas_max ? [[`${r.faltas_max} ${r.faltas_max === 1 ? 'pedido' : 'pedidos seguidos'} sem resposta`, 'A pessoa fica indisponível e guarda o lugar. É só tocar em Disponível quando voltar. Das 22h às 6h não conta.']] : []),
    ...(r.recusas_max ? [[`${r.recusas_max} ${r.recusas_max === 1 ? 'recusa' : 'recusas seguidas'}`, 'A pessoa vai para o final daquela fila.']] : []),
  ]
}
/** Vários itens do mesmo pedido, um aviso só: a parte de quem está olhando vem primeiro. */
export function filaDoPedido(itens) {
  const fs = itens.map((i) => i.fila).filter(Boolean), minhas = fs.filter((f) => f.minha), faltam = fs.reduce((t, f) => t + f.faltam, 0)
  if (fs.length < 2 && !minhas.length) return fs[0] || null
  const vence_em = minhas.map((f) => f.vence_em).filter(Boolean).sort()[0] || null
  if (minhas.length) return { ...minhas[0], vence_em, vagas_minhas: minhas.map((f) => f.vaga_id) }
  const f = fs.find((x) => x.garantida) || fs.find((x) => x.chamando) || fs[0]
  return { ...f, faltam, motoristas: fs.flatMap((x) => x.motoristas || []), chamados: Math.max(...fs.map((x) => x.chamados || 0)) }
}
export const relogio = (seg) => `${Math.floor(seg / 60)}:${String(seg % 60).padStart(2, '0')}`
export const diaCurto = (iso, hoje) => {
  if (!iso) return ''
  if (iso === hoje) return 'Hoje'
  if (hoje && iso === new Date(Date.parse(hoje + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10)) return 'Amanhã'
  const t = new Date(iso + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }).replace('.', '')
  return t[0].toUpperCase() + t.slice(1)
}
