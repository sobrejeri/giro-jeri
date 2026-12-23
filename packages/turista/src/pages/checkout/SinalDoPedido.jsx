import { useState } from 'react'
import { CheckCircle2, ChevronDown } from 'lucide-react'
import PixSinal from './PixSinal'

const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

// Pedido com mais de um serviço: cada um é atendido (e cobrado) à parte, então
// cada um tem o próprio Pix de sinal. Abre um por vez e, pago um, já abre o
// próximo que falta.
export default function SinalDoPedido({ itens }) {
  const [aberto, abrir] = useState(itens[0]?.id)
  const [pagos, setPagos] = useState([])

  function pagou(id) {
    setPagos((p) => {
      if (p.includes(id)) return p
      const agora = [...p, id]
      const falta = itens.find((i) => !agora.includes(i.id))
      if (falta) setTimeout(() => abrir(falta.id), 1800)
      return agora
    })
  }

  return (
    <section className="space-y-2.5" aria-label="Sinal de cada serviço">
      <p className="px-1 text-[13px] text-gray-600">
        Cada serviço tem o próprio Pix de sinal.
        <strong className="text-gray-900"> {pagos.length} de {itens.length} pagos.</strong>
      </p>
      {itens.map((i) => {
        const pago = pagos.includes(i.id), on = aberto === i.id
        return (
          <div key={i.id} className={`bg-white rounded-2xl border ${on ? 'border-brand/40' : 'border-gray-100'}`}>
            <button type="button" aria-expanded={on} onClick={() => abrir(on ? null : i.id)}
              className="w-full flex items-center gap-3 p-4 text-left">
              <span className="flex-1 min-w-0">
                <span className="block text-[14px] font-bold text-gray-900 truncate">{i.name}</span>
                <span className="block text-[12px] text-gray-500">Total {moeda(i.amount)}</span>
              </span>
              {pago
                ? <span className="flex items-center gap-1 text-[12px] font-bold text-green-600"><CheckCircle2 size={15} /> Sinal pago</span>
                : !on && <span className="text-[13px] font-bold text-brand shrink-0">Pagar sinal</span>}
              <ChevronDown size={17} className={`text-gray-400 shrink-0 transition-transform ${on ? 'rotate-180' : ''}`} />
            </button>
            {on && <div className="px-3 pb-3"><PixSinal reserva={i.id} aoPagar={() => pagou(i.id)} embutido /></div>}
          </div>
        )
      })}
    </section>
  )
}
