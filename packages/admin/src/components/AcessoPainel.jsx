import { useState } from 'react'
import { CheckCircle2, Copy } from 'lucide-react'
import Button from './ui/Button'
import Input from './ui/Input'
import { validateBrDoc } from '../../../api/src/lib/document.js'
import { formatDoc, mascaraFone } from '../../../operador/src/lib/documento.js'

// A agência entra no painel pelo CNPJ/CPF. Aqui ficam o campo que o admin preenche
// ao promover (ou corrigir) uma conta e o resultado, com o link para criar a senha.
// O número salvo vem com +55; aqui aparece como a pessoa escreve.
export const foneLegivel = (v) => mascaraFone(String(v || '').replace(/^\+55(?=\d{10,11}$)/, ''))
const digitos = (v) => String(v || '').replace(/\D/g, '')
const tipoDoc = (v) => ({ 11: 'cpf', 14: 'cnpj' }[digitos(v).length])
export const documentoDaConta = (u) => (['cpf', 'cnpj', null, undefined, ''].includes(u?.document_type) && tipoDoc(u?.document_number) ? digitos(u.document_number) : '')
export const documentoLegivel = (u) => { const d = documentoDaConta(u); return d && `${tipoDoc(d).toUpperCase()}: ${formatDoc(d)}` }

/** O que falta para a conta de agência abrir o painel (null = nada). */
export const faltaNoAcesso = (u) => (u.user_type === 'agency' ? 'Sem acesso ao painel' : u.user_type === 'operator' && !documentoDaConta(u) ? 'Falta CNPJ/CPF' : null)

const semNumero = (u) => digitos(u.phone).length < 10
/** Situação do formulário: está virando agência? o login vai mudar? */
export function situacaoDoAcesso(u, form) {
  const agencia = form.user_type === 'operator', promovendo = agencia && u.user_type !== 'operator', atual = documentoDaConta(u), novo = digitos(form.documento)
  return { agencia, promovendo, atual, novo, mudou: agencia && !!novo && (promovendo || novo !== atual), pedeFone: agencia && (promovendo || semNumero(u)) }
}
/** Só o que o servidor precisa receber; nada quando o login não muda. */
export const corpoDoAcesso = (u, form) => {
  const s = situacaoDoAcesso(u, form)
  return { ...(s.mudou ? { document_number: s.novo } : {}), ...(s.pedeFone && form.phone.trim() ? { phone: form.phone.trim() } : {}) }
}

export function CamposAcesso({ user, form, onChange }) {
  const s = situacaoDoAcesso(user, form), [saiu, setSaiu] = useState(false)
  if (!s.agencia) return null
  const erro = saiu && s.novo ? (tipoDoc(s.novo) ? validateBrDoc(tipoDoc(s.novo), s.novo) : 'Confira: o CPF tem 11 números e o CNPJ, 14.') : null
  const aviso = user.user_type === 'agency' ? 'Esta conta ficou em uma função antiga, que não abre o painel. Informe o CNPJ ou CPF e salve para liberar o acesso.'
    : s.promovendo ? 'A conta passa a entrar no painel da agência e deixa de entrar no site como cliente. As reservas já feitas continuam guardadas.' : null
  return <>
    {aviso && <p className="rounded-xl border border-amber-700/50 bg-amber-900/20 px-3 py-2.5 text-sm leading-relaxed text-amber-200">{aviso}</p>}
    <div>
      <Input label="CNPJ ou CPF" value={form.documento} onChange={(e) => onChange({ documento: formatDoc(e.target.value) })} onFocus={() => setSaiu(false)} onBlur={() => setSaiu(true)}
        inputMode="numeric" autoComplete="off" placeholder="Só números" required={s.promovendo || !!s.atual} error={erro} />
      <p className="mt-1.5 text-sm text-gray-400">{s.atual && s.mudou && !s.promovendo ? 'O login muda: a agência entra com este número e a mesma senha de antes. Ela é avisada no WhatsApp.' : 'É com ele que a agência entra no painel.'}</p>
    </div>
    {s.pedeFone && <div>
      <Input label="WhatsApp da agência" type="tel" value={form.phone} onChange={(e) => onChange({ phone: mascaraFone(e.target.value) })} placeholder="(88) 99999-9999" />
      <p className="mt-1.5 text-sm text-gray-400">Recebe o link para criar a senha e os avisos de novos pedidos.</p>
    </div>}
  </>
}

const RECADO = {
  novo: { enviado: (f) => `Enviamos o link para criar a senha no WhatsApp ${f}.`, falhou: () => 'O WhatsApp não saiu. Copie o link e envie para a agência.', sem_numero: () => 'A conta está sem WhatsApp. Copie o link e envie para a agência.' },
  trocado: { enviado: (f) => `A agência foi avisada no WhatsApp ${f}. A senha continua a mesma.`, falhou: () => 'O WhatsApp não saiu. Avise a agência que o login mudou; a senha continua a mesma.', sem_numero: () => 'A conta está sem WhatsApp. Avise a agência que o login mudou; a senha continua a mesma.' },
}
export function AcessoLiberado({ conta, onFechar }) {
  const [copiado, setCopiado] = useState(false)
  const copiar = () => navigator.clipboard?.writeText(conta.link).then(() => { setCopiado(true); setTimeout(() => setCopiado(false), 1800) }, () => {})
  return <div className="space-y-4">
    <div className="flex gap-3"><CheckCircle2 size={22} className="mt-0.5 shrink-0 text-green-400" aria-hidden="true" />
      <div className="min-w-0"><p className="font-semibold text-gray-100">{conta.full_name}</p><p className="mt-0.5 text-sm text-gray-300">Login no painel: <strong className="whitespace-nowrap text-gray-100">{documentoLegivel(conta).replace(':', '')}</strong></p></div></div>
    <p className="text-sm leading-relaxed text-gray-300">{(RECADO[conta.acesso]?.[conta.whatsapp] || RECADO.novo.falhou)(foneLegivel(conta.phone))}</p>
    {conta.link && <div><div className="flex gap-2">
      <input readOnly value={conta.link} aria-label="Link para criar a senha" onFocus={(e) => e.target.select()} className="h-10 min-w-0 flex-1 rounded-lg border border-gray-700 bg-gray-900 px-3 text-sm text-gray-300 focus:border-brand focus:outline-none" />
      <Button type="button" variant="secondary" onClick={copiar} className="shrink-0 gap-1.5"><Copy size={14} aria-hidden="true" />{copiado ? 'Copiado' : 'Copiar'}</Button></div>
      <p className="mt-1.5 text-sm text-gray-400">Vale por {conta.link_dias} dias e só funciona uma vez.</p></div>}
    {conta.operator_segment !== 'parking' && !conta.region_ids?.length && <p className="rounded-xl border border-amber-700/50 bg-amber-900/20 px-3 py-2.5 text-sm text-amber-200">Nenhuma cidade marcada: a agência ainda não recebe pedidos.</p>}
    <Button type="button" className="w-full" onClick={onFechar}>Concluir</Button>
  </div>
}
