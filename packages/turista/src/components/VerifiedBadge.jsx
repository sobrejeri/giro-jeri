import { useId } from 'react'

// Selo de conta verificada, sempre junto do nome ou do @ de quem publica ou
// vende: AZUL nas agências, DOURADO nas contas da Turiva (admin). Cliente não
// tem selo. Usado no site do cliente, no painel da agência e no Admin.
const AZUL = 'M11.06 1.39Q12 0.21 12.94 1.39Q13.88 2.56 15.19 1.84Q16.51 1.11 16.93 2.55Q17.34 4 18.84 3.83Q20.34 3.66 20.17 5.16Q20 6.66 21.45 7.07Q22.89 7.49 22.16 8.81Q21.44 10.12 22.61 11.06Q23.79 12 22.61 12.94Q21.44 13.88 22.16 15.19Q22.89 16.51 21.45 16.93Q20 17.34 20.17 18.84Q20.34 20.34 18.84 20.17Q17.34 20 16.93 21.45Q16.51 22.89 15.19 22.16Q13.88 21.44 12.94 22.61Q12 23.79 11.06 22.61Q10.12 21.44 8.81 22.16Q7.49 22.89 7.07 21.45Q6.66 20 5.16 20.17Q3.66 20.34 3.83 18.84Q4 17.34 2.55 16.93Q1.11 16.51 1.84 15.19Q2.56 13.88 1.39 12.94Q0.21 12 1.39 11.06Q2.56 10.12 1.84 8.81Q1.11 7.49 2.55 7.07Q4 6.66 3.83 5.16Q3.66 3.66 5.16 3.83Q6.66 4 7.07 2.55Q7.49 1.11 8.81 1.84Q10.12 2.56 11.06 1.39z'
const DOURADO = 'M11.15 1.2Q12 0.3 12.85 1.2L14.83 3.3L17.66 2.76Q18.88 2.53 19.03 3.76L19.4 6.62L22.01 7.86Q23.13 8.38 22.53 9.47L21.15 12L22.53 14.53Q23.13 15.62 22.01 16.14L19.4 17.38L19.03 20.24Q18.88 21.47 17.66 21.24L14.83 20.7L12.85 22.8Q12 23.7 11.15 22.8L9.17 20.7L6.34 21.24Q5.12 21.47 4.97 20.24L4.6 17.38L1.99 16.14Q0.87 15.62 1.47 14.53L2.85 12L1.47 9.47Q0.87 8.38 1.99 7.86L4.6 6.62L4.97 3.76Q5.12 2.53 6.34 2.76L9.17 3.3z'

/** 'operator' → selo azul; 'admin' → dourado; o resto (cliente) → sem selo. */
export const seloDe = (userType) => (userType === 'operator' ? 'agencia' : userType === 'admin' ? 'admin' : null)

export default function VerifiedBadge({ tipo, size = 15, className = '' }) {
  const cor = `selo${useId().replace(/:/g, '')}`
  if (tipo !== 'agencia' && tipo !== 'admin') return null
  const admin = tipo === 'admin'
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={`inline-block shrink-0 ${className}`} role="img" aria-label={admin ? 'Turiva verificada' : 'Agência verificada'}>
      {admin ? (
        <>
          <defs>
            <linearGradient id={cor} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#FFE13A" /><stop offset=".4" stopColor="#FBC20D" /><stop offset=".78" stopColor="#F3A51E" /><stop offset="1" stopColor="#EC8A2B" />
            </linearGradient>
          </defs>
          <path fill={`url(#${cor})`} d={DOURADO} />
          <path fill="none" stroke="#fff" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" d="M7.4 12.5l2.8 2.7 5.8-5.5" />
        </>
      ) : (
        <>
          <path fill="#007FFF" d={AZUL} />
          <path fill="#fff" stroke="#fff" strokeWidth=".7" strokeLinejoin="round" d="M6.6 10.6l3.4 3.4 7.6-7.5 1.7 1.8-9.3 9.2-5.1-5.1z" />
        </>
      )}
    </svg>
  )
}
