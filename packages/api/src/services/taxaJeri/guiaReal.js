import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto'
import { prepararPedidoTaxa } from './validation.mjs'

// Teste com guia real: só liga com as três chaves presentes no servidor.
export function guiaRealLigada(env = process.env) {
  return env.TAXA_JERI_HOMOLOGACAO === 'true' && env.TAXA_GUIA_REAL === 'true' && String(env.ROBO_TAXA_TOKEN || '').length >= 32
}
export function limiteGuias(env = process.env) {
  const n = Number(env.TAXA_GUIA_REAL_MAX || 1)
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : 1
}
export function tokenDoRoboConfere(cabecalho, esperado) {
  const recebido = /^Bearer (\S{32,200})$/.exec(cabecalho || '')?.[1]
  if (!recebido || String(esperado || '').length < 32) return false
  const h = (x) => createHash('sha256').update(x).digest()
  return timingSafeEqual(h(recebido), h(esperado))
}

// Dados e arquivos ficam cifrados no banco; cada texto só abre no seu próprio lugar.
export function cofre(segredo) {
  const chave = Buffer.from(hkdfSync('sha256', segredo, 'turiva-guia-real', 'dados-v1', 32))
  return {
    fechar(lugar, conteudo) {
      const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', chave, iv).setAAD(Buffer.from(lugar))
      const corpo = Buffer.concat([c.update(conteudo), c.final()])
      return Buffer.concat([iv, c.getAuthTag(), corpo]).toString('base64')
    },
    abrir(lugar, texto) {
      const b = Buffer.from(String(texto), 'base64'), d = createDecipheriv('aes-256-gcm', chave, b.subarray(0, 12)).setAAD(Buffer.from(lugar))
      d.setAuthTag(b.subarray(12, 28))
      return Buffer.concat([d.update(b.subarray(28)), d.final()])
    },
  }
}

const semAcento = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

// Uma pessoa, pagante e que não mora em Jijoca: isento não gera guia para testar.
export function prepararGuiaReal(corpo, lists, agora = Date.now()) {
  if (corpo?.consent !== true) return { error: 'Confirme que a pessoa autorizou o teste e vai viajar nessas datas.' }
  if (!Array.isArray(corpo.travelers) || corpo.travelers.length !== 1) return { error: 'O teste real é feito com uma pessoa por vez.' }
  const shared = corpo.shared || {}
  let fone = String(shared.phone || '').replace(/\D/g, '')
  if (String(shared.countryId) === '76' && (fone.length === 10 || fone.length === 11)) fone = '55' + fone
  if (fone.length < 10 || fone.length > 15) return { error: 'Informe o telefone da pessoa com DDD.' }
  if (String(shared.countryId) === '76' && semAcento(shared.city).startsWith('jijoca')) return { error: 'Morador de Jijoca de Jericoacoara é isento. Use os dados de um visitante.' }
  const p = prepararPedidoTaxa({ ...corpo, travelers: [{ ...corpo.travelers[0], include: false }] }, lists, fone, agora)
  if (p.error) return { error: p.error }
  if (p.exemptOnly) return { error: 'Esta pessoa é isenta da taxa. O teste precisa de alguém que paga.' }
  const visitante = p.visitors[0], partes = visitante.name.split(' ')
  return {
    dados: { chegada: p.arrival, saida: p.departure, visitante, valor: lists.fee },
    resumo: { nome: partes[0] + (partes.length > 1 ? ' ' + partes.at(-1)[0] + '.' : ''), documento: (visitante.docType === 'CPF' ? 'CPF' : 'Passaporte') + ' •••• ' + visitante.docNumber.slice(-2), chegada: p.arrival, saida: p.departure, valor: lists.fee },
  }
}

export const ehPdf = (b) => b.length > 100 && b.length < 5e6 && b.subarray(0, 5).toString() === '%PDF-'
export const ehPng = (b) => b.length > 100 && b.length < 5e6 && b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
