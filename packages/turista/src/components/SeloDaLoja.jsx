import VerifiedBadge from './VerifiedBadge'
import { lojaAberta } from '../lib/lojaAberta'

// Selo azul ao lado do nome da agência nos cabeçalhos da loja dela. No site
// oficial o cabeçalho é a marca Turiva, sem selo.
export default function SeloDaLoja({ size = 16 }) {
  return lojaAberta() ? <VerifiedBadge tipo="agencia" size={size} className="ml-1.5 -mt-1" /> : null
}
