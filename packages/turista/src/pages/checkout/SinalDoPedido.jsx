import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CarFront, CheckCircle2, ChevronDown, Compass } from 'lucide-react'
import PixSinal from './PixSinal'
import Miniatura from '../../components/Miniatura'
import { pagaTudo } from '../../lib/sinal'
import { BOTAO_CHEIO, CARTAO, LATERAL_PC, moeda } from './pecas'

// Pedido com mais de um serviço: cada um é atendido (e cobrado) à parte, então
// cada um tem o próprio Pix de sinal. Abre um por vez e, pago um, já abre o
// próximo que falta.
export default function SinalDoPedido({ itens, rodape }) {
  const [aberto, abrir] = useState(itens[0]?.id)
  const [pagos, setPagos] = useState([])
  // Quem paga o primeiro quase sempre paga os outros. Fica só nesta tela.
  const [cpf, setCpf] = useState('')

  function pagou(id) {
    setPagos((p) => {
      if (p.includes(id)) return p
      const agora = [...p, id]
      const falta = itens.find((i) => !agora.includes(i.id))
      if (falta) setTimeout(() => abrir(falta.id), 1800)
      else { abrir(null); window.scrollTo({ top: 0, behavior: 'smooth' }) }
      return agora
    })
  }

  // Loja que pede o valor completo: nenhum serviço deixa saldo para o embarque.
  const tudo = itens.every(pagaTudo)
  const total = itens.reduce((s, i) => s + Number(i.amount || 0), 0)
  return (
    <>
      <aside className={`${LATERAL_PC} lg:top-6`}>
      <div className={`${CARTAO} p-4`}>
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-[16px] font-bold leading-tight text-gray-900">Pedido com {itens.length} serviços</h2>
          <p className="shrink-0 text-right"><span className="block text-[12px] leading-tight text-gray-600">Total</span><span className="block whitespace-nowrap text-[16px] font-bold leading-tight text-gray-900">{moeda(total)}</span></p>
        </div>
        <div className="mt-3 flex gap-1.5" aria-hidden="true">{itens.map((i) => <span key={i.id} className={`h-1.5 flex-1 rounded-full ${pagos.includes(i.id) ? 'bg-emerald-500' : 'bg-gray-200'}`} />)}</div>
        <p className="mt-2 text-[13px] leading-snug text-gray-600"><strong className="text-gray-900">{pagos.length} de {itens.length} pagos.</strong> Cada serviço tem o próprio Pix{tudo ? '' : ' de sinal'}.</p>
      </div>
      {rodape}
      </aside>
      <section className="min-w-0 space-y-3" aria-label={tudo ? 'Pagamento de cada serviço' : 'Sinal de cada serviço'}>
      {pagos.length === itens.length && (
        <div role="status" className={CARTAO}>
          <div className="bg-emerald-50 px-4 py-5 text-center">
            <CheckCircle2 size={44} className="mx-auto text-emerald-600" aria-hidden="true" />
            <p className="mt-2 text-[19px] font-bold text-emerald-900">Tudo pago por aqui!</p>
            <p className="mt-0.5 text-[14px] text-emerald-900">Seus {itens.length} serviços estão confirmados. {tudo ? 'Nada a pagar no embarque.' : 'O restante você paga no embarque de cada um.'}</p>
          </div>
          <div className="p-4"><Link to="/minhas-reservas" className={BOTAO_CHEIO}>Ver minhas reservas</Link></div>
        </div>
      )}
      {itens.map((i) => {
        const pago = pagos.includes(i.id), on = aberto === i.id
        return (
          <div key={i.id} className={`${CARTAO} ${on && !pago ? '!border-brand' : ''}`}>
            <button type="button" aria-expanded={on} onClick={() => abrir(on ? null : i.id)}
              className="flex w-full items-center gap-3 p-4 text-left">
              <Miniatura foto={i.cover_image_url} Icone={i.type === 'transfer' ? CarFront : Compass} tamanho="h-12 w-12 rounded-xl" icone={20} />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 break-words text-[15px] font-bold leading-snug text-gray-900">{i.name}</span>
                <span className="flex flex-wrap items-center gap-x-3 text-[13px] text-gray-600">
                  <span>Total {moeda(i.amount)}</span>
                  {pago
                    ? <span className="flex items-center gap-1 font-bold text-emerald-700"><CheckCircle2 size={15} aria-hidden="true" /> {pagaTudo(i) ? 'Pago' : 'Sinal pago'}</span>
                    : !on && <span className="font-bold text-brand">{pagaTudo(i) ? 'Pagar' : 'Pagar sinal'}</span>}
                </span>
              </span>
              <ChevronDown size={18} aria-hidden="true" className={`shrink-0 text-gray-500 transition-transform ${on ? 'rotate-180' : ''}`} />
            </button>
            {on && <div className="border-t border-gray-200 px-3 pb-4 pt-4"><PixSinal reserva={i.id} aoPagar={() => pagou(i.id)} embutido cpfInicial={cpf} aoUsarCpf={setCpf} /></div>}
          </div>
        )
      })}
      </section>
    </>
  )
}
