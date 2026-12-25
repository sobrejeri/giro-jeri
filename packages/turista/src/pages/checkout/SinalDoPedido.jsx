import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, ChevronDown } from 'lucide-react'
import PixSinal from './PixSinal'
import { pagaTudo } from '../../lib/sinal'

const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

// Pedido com mais de um serviço: cada um é atendido (e cobrado) à parte, então
// cada um tem o próprio Pix de sinal. Abre um por vez e, pago um, já abre o
// próximo que falta.
export default function SinalDoPedido({ itens }) {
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
      return agora
    })
  }

  // Loja que pede o valor completo: nenhum serviço deixa saldo para o embarque.
  const tudo = itens.every(pagaTudo)
  return (
    <section className="space-y-2.5" aria-label={tudo ? 'Pagamento de cada serviço' : 'Sinal de cada serviço'}>
      <p className="px-1 text-[13px] text-gray-600">
        Cada serviço tem o próprio Pix{tudo ? '' : ' de sinal'}.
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
                ? <span className="flex items-center gap-1 text-[12px] font-bold text-green-600"><CheckCircle2 size={15} /> {pagaTudo(i) ? 'Pago' : 'Sinal pago'}</span>
                : !on && <span className="text-[13px] font-bold text-brand shrink-0">{pagaTudo(i) ? 'Pagar' : 'Pagar sinal'}</span>}
              <ChevronDown size={17} className={`text-gray-400 shrink-0 transition-transform ${on ? 'rotate-180' : ''}`} />
            </button>
            {on && <div className="px-3 pb-3"><PixSinal reserva={i.id} aoPagar={() => pagou(i.id)} embutido cpfInicial={cpf} aoUsarCpf={setCpf} /></div>}
          </div>
        )
      })}
      {pagos.length === itens.length && (
        <div role="status" className="rounded-2xl border border-emerald-200 bg-white p-5 text-center space-y-3">
          <CheckCircle2 size={44} className="mx-auto text-emerald-500" />
          <p className="font-bold text-[16px] text-gray-900">Tudo pago por aqui!</p>
          <p className="text-[13px] text-gray-600">Seus {itens.length} serviços estão confirmados. {tudo ? 'Nada a pagar no embarque.' : 'O restante você paga no embarque de cada um.'}</p>
          <Link to="/minhas-reservas" className="block rounded-xl bg-brand p-3 text-[14px] font-bold text-white">Ver minhas reservas</Link>
        </div>
      )}
    </section>
  )
}
