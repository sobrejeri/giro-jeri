import { useState } from 'react'

/** Foto do serviço; sem foto cadastrada (ou se ela não abrir), o ícone. */
export default function Miniatura({ foto, Icone, tamanho = 'h-16 w-16 rounded-2xl', icone = 24, apagado = false }) {
  const [falhou, setFalhou] = useState(null)
  if (foto && falhou !== foto) {
    return <img src={foto} alt="" loading="lazy" onError={() => setFalhou(foto)} className={`shrink-0 bg-gray-100 object-cover ${tamanho}`} />
  }
  return <span className={`flex shrink-0 items-center justify-center ${tamanho} ${apagado ? 'bg-gray-100 text-gray-400' : 'bg-brand/10 text-brand'}`}><Icone size={icone} /></span>
}
