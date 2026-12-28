import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { api } from '../../lib/api'
import { TURISTA_URL } from '../../lib/enderecoSite'
import { conferir, conferirPix, EXEMPLO_PIX, TIPOS_PIX, verFone, verPix } from '../../lib/perfil'
import { Modal } from '../pdv/comum'

// Um dado por vez: abre só o que a pessoa tocou, confere e salva só aquilo.
const campo = 'block h-12 w-full min-w-0 rounded-xl border border-gray-300 bg-white px-3.5 text-[16px] font-medium text-gray-900 placeholder:font-normal placeholder:text-gray-400 focus:border-gray-900 focus:outline-none'
const LOJA = TURISTA_URL.replace(/^https?:\/\//, '') + '/loja/'
// No celular o teclado só sobe quando a pessoa toca no campo.
const comMouse = () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: fine)').matches

export function Janela({ titulo, onClose, onSalvar, erro, salvando, acao = 'Salvar', perigo, parado, children }) {
  return <Modal titulo={titulo} onClose={onClose}>
    <form noValidate onSubmit={(e) => { e.preventDefault(); if (!salvando && !parado) onSalvar() }}>
      {children}
      {erro && <p role="alert" className="mt-3 text-[14px] font-semibold text-red-600">{erro}</p>}
      <button type="submit" disabled={salvando || parado} className={'mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-xl text-[15px] font-bold text-white disabled:opacity-50 ' + (perigo ? 'bg-red-600' : 'bg-brand')}>
        {salvando && <Loader2 size={17} className="animate-spin" aria-hidden="true"/>}{salvando ? 'Salvando…' : acao}</button>
    </form>
  </Modal>
}

export default function EditarDado({ item, perfil, temLoja, onClose, onSalvo }) {
  const [valor, setValor] = useState(() => item.campo === 'phone' ? verFone(perfil?.phone || '') : perfil?.[item.campo] || '')
  const [erro, setErro] = useState(null)
  const salvar = useMutation({ mutationFn: (corpo) => api.updateProfile(corpo), onSuccess: (novo) => onSalvo(novo, item.aviso), onError: (e) => setErro(e.message || 'Não foi possível salvar.') })
  const mudar = (v) => { setErro(null); setValor(v) }
  const enviar = () => { const r = conferir(item.campo, valor); if (r.erro) return setErro(r.erro)
    if (r.valor === (perfil?.[item.campo] || null)) return onClose()
    salvar.mutate({ [item.campo]: r.valor }) }
  const comum = { 'aria-label': item.rotulo, autoFocus: comMouse(), className: campo, value: valor }
  return <Janela titulo={item.rotulo} onClose={onClose} onSalvar={enviar} erro={erro} salvando={salvar.isPending}>
    {item.campo === 'username' ? <>
      <div className="relative"><span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[16px] font-medium text-gray-400" aria-hidden="true">@</span>
        <input {...comum} className={campo + ' pl-8'} maxLength={30} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => mudar(e.target.value.toLowerCase().replace(/[^a-z0-9._]/g, ''))}/></div>
      {temLoja && <p className="mt-3 break-all rounded-xl bg-gray-100 p-3 text-[14px] text-gray-500">{LOJA}<strong className="text-gray-900">{valor || 'seu.nome'}</strong></p>}
      <p className="mt-3 text-[14px] leading-relaxed text-gray-600">{temLoja ? 'Aparece nas publicações e no endereço da loja. Se mudar, compartilhe o link novo.' : 'Aparece nas publicações e no seu perfil.'} Dá para mudar até 2 vezes a cada 15 dias.</p></>
      : item.campo === 'phone' ? <input {...comum} type="tel" inputMode="tel" autoComplete="tel" placeholder="(88) 90000-0000" onChange={(e) => mudar(verFone(e.target.value))}/>
      : item.campo === 'email' ? <input {...comum} type="email" inputMode="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="nome@email.com" maxLength={200} onChange={(e) => mudar(e.target.value)}/>
      : item.campo === 'birth_date' ? <input {...comum} type="date" className={campo + ' appearance-none text-left [&::-webkit-date-and-time-value]:text-left'} onChange={(e) => mudar(e.target.value)}/>
      : <input {...comum} maxLength={200} onChange={(e) => mudar(e.target.value)}/>}
    {item.dica && <p className="mt-3 text-[14px] leading-relaxed text-gray-600">{item.dica}</p>}
  </Janela>
}

export function EditarPix({ perfil, onClose, onSalvo }) {
  const tinha = !!perfil?.pix_key
  const [tipo, setTipo] = useState(perfil?.pix_key_type || (perfil?.document_type === 'cnpj' ? 'cnpj' : 'cpf')), [chave, setChave] = useState(verPix(perfil?.pix_key_type, perfil?.pix_key)), [erro, setErro] = useState(null)
  const tirar = tinha && !chave.trim()
  const salvar = useMutation({ mutationFn: (corpo) => api.updateProfile(corpo), onSuccess: (novo) => onSalvo(novo, tirar ? 'Chave Pix removida' : 'Chave Pix salva'), onError: (e) => setErro(e.message || 'Não foi possível salvar.') })
  const enviar = () => { if (!tinha && !chave.trim()) return setErro('Escreva a chave Pix.'); const r = conferirPix(tipo, chave); if (r.erro) return setErro(r.erro); salvar.mutate(r.valor) }
  const numero = ['cpf', 'cnpj'].includes(tipo)
  return <Janela titulo="Chave Pix" onClose={onClose} onSalvar={enviar} erro={erro} salvando={salvar.isPending} acao={tirar ? 'Remover chave' : 'Salvar'} perigo={tirar}>
    <div role="radiogroup" aria-label="Tipo da chave" className="flex flex-wrap gap-2">{TIPOS_PIX.map(([t, nome]) =>
      <button key={t} type="button" role="radio" aria-checked={tipo === t} onClick={() => { if (t === tipo) return; setErro(null); setTipo(t); setChave(t === perfil?.pix_key_type ? verPix(t, perfil.pix_key) : '') }}
        className={'h-10 rounded-full px-4 text-[14px] font-semibold ' + (tipo === t ? 'bg-gray-900 text-white' : 'border border-gray-200 text-gray-700')}>{nome}</button>)}</div>
    <input aria-label="Chave Pix" value={chave} onChange={(e) => { setErro(null); setChave(verPix(tipo, e.target.value)) }} placeholder={EXEMPLO_PIX[tipo]} maxLength={200} inputMode={numero ? 'numeric' : tipo === 'phone' ? 'tel' : tipo === 'email' ? 'email' : 'text'} autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off" className={campo + ' mt-4'}/>
    <p className="mt-3 text-[14px] leading-relaxed text-gray-600">{tirar ? 'Sem a chave, a Turiva não consegue fazer o seu repasse por Pix.' : 'É para esta chave que a Turiva envia os seus repasses. Use uma conta da agência.'}</p>
  </Janela>
}

/** Troca de senha pelo mesmo link do "Esqueci a senha", sem sair do painel. */
export function TrocarSenha({ identificador, destino, onClose }) {
  const [erro, setErro] = useState(null)
  const pedir = useMutation({ mutationFn: () => api.forgotPassword({ identifier: identificador }), onError: (e) => setErro(e.message || 'Não foi possível enviar agora.') })
  if (pedir.isSuccess) return <Modal titulo="Confira o seu WhatsApp" onClose={onClose}>
    <p role="status" className="text-[15px] leading-relaxed text-gray-700">O link para criar a senha nova foi para <span className="whitespace-nowrap">{destino}</span>. Se não chegar em alguns minutos, fale com a Turiva.</p>
    <button type="button" onClick={onClose} className="mt-5 h-12 w-full rounded-xl bg-gray-900 text-[15px] font-bold text-white">Entendi</button></Modal>
  return <Janela titulo="Trocar senha" onClose={onClose} onSalvar={() => { setErro(null); pedir.mutate() }} erro={erro} salvando={pedir.isPending} acao="Receber link no WhatsApp">
    <p className="text-[15px] leading-relaxed text-gray-700">Enviamos um link para <span className="whitespace-nowrap">{destino}</span>. Por ele você cria a senha nova; a atual vale até lá.</p></Janela>
}
