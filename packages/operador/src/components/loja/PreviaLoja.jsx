import { useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'

// Prévia ao vivo: é a própria loja, num quadro, recebendo o que está sendo
// editado (o outro lado é turista/src/loja/previa.js). Nada é salvo por aqui.
export default function PreviaLoja({ url, loja, foto, versao, className = '' }) {
  const quadro = useRef(null)
  const [pronta, setPronta] = useState(false)
  const origem = new URL(url).origin
  const mandar = (m) => quadro.current?.contentWindow?.postMessage({ tipo: 'loja-previa', ...m }, origem)
  useEffect(() => {
    const ouvir = (e) => { if (e.source === quadro.current?.contentWindow && e.origin === origem && e.data?.tipo === 'loja-previa-pronta') setPronta((n) => (n || 0) + 1) }
    window.addEventListener('message', ouvir)
    return () => window.removeEventListener('message', ouvir)
  }, [origem])
  const texto = JSON.stringify({ loja, foto })
  useEffect(() => { if (pronta) mandar(JSON.parse(texto)) }, [pronta, texto]) // eslint-disable-line react-hooks/exhaustive-deps
  // Passeios e fotos já salvos: a loja busca de novo.
  useEffect(() => { if (pronta && versao) mandar({ recarregar: true }) }, [versao]) // eslint-disable-line react-hooks/exhaustive-deps
  return <div className={'relative overflow-hidden bg-white ' + className}>
    {!pronta && <span className="absolute inset-0 grid place-items-center text-gray-300"><Loader2 size={26} className="animate-spin" aria-hidden="true"/></span>}
    <iframe ref={quadro} title="Prévia da sua loja" src={url + '/?previa=1'} className="relative h-full w-full border-0"/>
  </div>
}
