// **negrito** do manual e do chat, sem interpretar mais nada (nunca HTML).
export default function Texto({ t, forte = 'font-semibold text-gray-900' }) {
  return String(t || '').split(/\*\*(.+?)\*\*/g).map((p, i) => (i % 2 ? <strong key={i} className={forte}>{p}</strong> : p))
}
