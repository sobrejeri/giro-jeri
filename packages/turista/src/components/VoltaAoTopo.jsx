import { useLayoutEffect } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'

// Tela nova abre do começo. Sem isto a rolagem da tela anterior era mantida: quem
// escolhia um passeio lá embaixo caía no meio do carrinho, sem ver o serviço.
// No "voltar" (POP) não mexe: o navegador devolve a pessoa ao ponto onde estava.
export default function VoltaAoTopo() {
  const { pathname, hash } = useLocation()
  const tipo = useNavigationType()
  useLayoutEffect(() => {
    if (tipo !== 'POP' && !hash) window.scrollTo(0, 0)
  }, [pathname]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}
