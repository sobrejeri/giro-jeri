import { MessageCircle } from 'lucide-react'
import { useLoja } from './LojaContext'
import { linkCotacao } from './cotacao'

export function LogoDaLoja({ tamanho = 'h-10 w-10 text-lg' }) {
  const { foto, nome } = useLoja()
  return foto ? <img src={foto} alt="" className={tamanho + ' shrink-0 rounded-2xl bg-transparent object-contain'}/>
    : <span aria-hidden="true" className={tamanho + ' grid shrink-0 place-items-center rounded-2xl bg-white font-extrabold text-brand'}>{nome?.[0] || ''}</span>
}

export function BotaoWhatsApp({ pedido, children = 'Pedir cotação no WhatsApp', className = '' }) {
  const { loja, nome } = useLoja()
  return <a href={linkCotacao(loja.whatsapp, nome, pedido)} target="_blank" rel="noopener noreferrer"
    className={'inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[#1fa855] px-5 text-[15px] font-bold text-white hover:bg-[#178a45] ' + className}>
    <MessageCircle size={18} aria-hidden="true"/>{children}</a>
}

// Não aparece no site oficial, nem em loja de pessoa física ou sem CNPJ válido.
export function CnpjDaLoja({ className = 'px-4 py-5' }) {
  const cnpj = useLoja()?.cnpj
  return cnpj ? <p data-testid="cnpj-da-loja" className={'text-center text-[12px] font-medium text-gray-700 ' + className}>CNPJ: {cnpj}</p> : null
}
