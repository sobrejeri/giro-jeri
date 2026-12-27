import { useSearchParams } from 'react-router-dom'
import { Tag, Receipt } from 'lucide-react'
import PdvVender from './PdvVender'
import PdvBalanco from './PdvBalanco'
import { useAuth } from '../contexts/AuthContext'
import { useMensalidade } from '../components/Mensalidade'

// Caixa: a tela única do PDV. Aba "Vender" é onde se LANÇA tudo (cesta,
// lançamento, despesa, recibo e OS); aba "Extrato" é só para CONSULTAR e
// conferir (recebi/paguei, cancelar, fechamentos). Antes eram duas telas que
// deixavam lançar a mesma coisa, o que confundia.
const ABAS = [['vender', 'Vender', Tag], ['extrato', 'Extrato', Receipt]]

export default function PdvCaixa() {
  const [params, setParams] = useSearchParams()
  const aba = params.get('aba') === 'extrato' ? 'extrato' : 'vender'
  // Mensalidade vencida: sem venda nova; o extrato serve para receber, pagar e ver a OS.
  // Vendedor desativado também só consulta e fecha o que ficou aberto.
  const { user } = useAuth()
  const vencida = !!useMensalidade().data?.bloqueada || !!user?.vendedor?.pausado
  if (vencida) return <PdvBalanco />
  const ir = (id) => setParams(id === 'vender' ? {} : { aba: id }, { replace: true })
  // No PC as abas dividem a linha com os botões de cada tela (abas à esquerda).
  const abas = <div className="px-4 pt-3 lg:mr-auto lg:w-80 lg:p-0" role="tablist" aria-label="Caixa">
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-gray-200/70 p-1">
        {ABAS.map(([id, rot, Ic]) => <button key={id} type="button" role="tab" aria-selected={aba === id} onClick={() => ir(id)}
          className={`flex h-10 items-center justify-center gap-1.5 rounded-lg text-sm font-bold transition-colors ${aba === id ? 'bg-[#121214] text-white shadow' : 'text-gray-600'}`}>
          <Ic size={16} aria-hidden="true" />{rot}</button>)}
      </div>
    </div>
  return aba === 'vender' ? <PdvVender abas={abas} onExtrato={() => ir('extrato')} /> : <PdvBalanco abas={abas} onVender={() => ir('vender')} />
}
