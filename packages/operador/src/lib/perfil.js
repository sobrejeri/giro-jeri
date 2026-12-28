// Regras da tela Meu perfil: o que mostrar em cada linha e como conferir cada dado
// antes de salvar. Funções puras, sem tela.
import { isValidCNPJ, isValidCPF } from '../../../api/src/lib/document.js'
import { formatDoc, mascaraFone } from './documento.js'
import { telefoneBR } from './textos.js'

const so = (v) => String(v || '').replace(/\D/g, '')
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export const TIPOS_PIX = [['cnpj', 'CNPJ'], ['cpf', 'CPF'], ['phone', 'Celular'], ['email', 'E-mail'], ['random_key', 'Aleatória']]
export const EXEMPLO_PIX = { cnpj: '00.000.000/0000-00', cpf: '000.000.000-00', phone: '(88) 90000-0000', email: 'nome@email.com', random_key: 'Cole a chave aleatória' }

/** (88) 99999-0000, mesmo quando veio com +55; número de fora do Brasil fica com o +. */
export const verFone = (v) => (/^\+55\d{10,11}$/.test(String(v || '').replace(/[^\d+]/g, '')) ? telefoneBR(v) : mascaraFone(v))
/** Como a chave aparece enquanto a pessoa digita e na linha do perfil. */
export function verPix(tipo, chave) {
  const v = String(chave || '')
  if (tipo === 'cpf') return formatDoc(so(v).slice(0, 11))
  if (tipo === 'cnpj') return so(v).length > 11 ? formatDoc(v) : so(v)
  if (tipo === 'phone') return verFone(v)
  return v
}
export const rotuloPix = (tipo) => TIPOS_PIX.find(([t]) => t === tipo)?.[1] || 'Chave'

/** Celular do jeito que o servidor guarda: +55 e só números. De fora do Brasil, começa com +. */
export function foneParaSalvar(v) {
  const d = so(v)
  if (String(v || '').trim().startsWith('+') && !d.startsWith('55')) return d.length >= 8 && d.length <= 15 ? '+' + d : null
  const n = d.length > 11 && d.startsWith('55') ? d.slice(2) : d
  return n.length === 10 || n.length === 11 ? '+55' + n : null
}

/** { valor } pronto para salvar ou { erro } em português. */
export function conferir(campo, bruto) {
  const v = String(bruto || '').trim()
  if (campo === 'full_name') return v.length >= 2 ? { valor: v } : { erro: 'Escreva o nome da agência.' }
  if (campo === 'username') return /^[a-z0-9._]{3,30}$/.test(v) ? { valor: v } : { erro: 'Use de 3 a 30 letras, números, ponto ou sublinhado.' }
  if (campo === 'email') return EMAIL.test(v) ? { valor: v.toLowerCase() } : { erro: 'Confira o e-mail.' }
  if (campo === 'phone') { const f = foneParaSalvar(v); return f ? { valor: f } : { erro: 'Confira o número com DDD.' } }
  if (campo === 'birth_date') return !v || /^\d{4}-\d{2}-\d{2}$/.test(v) ? { valor: v || null } : { erro: 'Confira a data.' }
  return { valor: v || null }
}
export function conferirPix(tipo, bruto) {
  const v = String(bruto || '').trim()
  if (!v) return { valor: { pix_key_type: null, pix_key: null } }
  if (!tipo) return { erro: 'Escolha o tipo da chave.' }
  const ok = (pix_key) => ({ valor: { pix_key_type: tipo, pix_key } })
  if (tipo === 'cpf') return isValidCPF(v) ? ok(so(v)) : { erro: 'Confira o CPF.' }
  if (tipo === 'cnpj') return isValidCNPJ(v) ? ok(so(v)) : { erro: 'Confira o CNPJ.' }
  if (tipo === 'phone') { const f = foneParaSalvar(v); return f ? ok(f) : { erro: 'Confira o celular com DDD.' } }
  if (tipo === 'email') return EMAIL.test(v) ? ok(v.toLowerCase()) : { erro: 'Confira o e-mail.' }
  return /^[0-9a-f]{8}(-?[0-9a-f]{4}){3}-?[0-9a-f]{12}$/i.test(v) ? ok(v.toLowerCase()) : { erro: 'Confira a chave aleatória: são 32 letras e números.' }
}

/** Linha das regiões: "Jericoacoara", "Jericoacoara e Preá", "Jericoacoara e mais 3". */
export function resumoRegioes(d) {
  const minhas = new Set(d?.minhas || []), nomes = (d?.regioes || []).filter((r) => r.is_active && minhas.has(r.id)).map((r) => r.name)
  return nomes.length > 2 ? `${nomes[0]} e mais ${nomes.length - 1}` : nomes.join(' e ')
}
/** O documento do cadastro, que também é o login do painel. Pelo tamanho: cadastro antigo pode ter o tipo errado. */
export function documento(p) {
  const v = String(p?.document_number || '').trim(), d = so(v)
  if (!v) return null
  const tipo = /[a-z]/i.test(v) ? null : d.length === 14 ? 'CNPJ' : d.length === 11 ? 'CPF' : null
  return { rotulo: tipo || 'Documento', valor: tipo ? formatDoc(d) : v, login: tipo ? d : null }
}
