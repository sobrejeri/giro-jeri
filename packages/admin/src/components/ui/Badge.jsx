const styles = {
  company: 'bg-indigo-900/40 text-indigo-300',
  seller: 'bg-teal-900/40 text-teal-300',
  draft:           'bg-gray-700 text-gray-300',
  pending_payment:  'bg-amber-900/40 text-amber-400',
  awaiting_acceptance: 'bg-sky-900/40 text-sky-400',
  awaiting_payment: 'bg-amber-900/40 text-amber-400',
  paid:            'bg-green-900/40 text-green-400',
  payment_failed:  'bg-red-900/40 text-red-400',
  cancelled:       'bg-gray-700 text-gray-400',
  refunded:        'bg-purple-900/40 text-purple-400',
  new:              'bg-blue-900/40 text-blue-400',
  awaiting_dispatch:'bg-amber-900/40 text-amber-400',
  confirmed:        'bg-teal-900/40 text-teal-400',
  assigned:         'bg-indigo-900/40 text-indigo-400',
  en_route:         'bg-orange-900/40 text-orange-400',
  in_progress:      'bg-brand/20 text-brand',
  completed:        'bg-green-900/40 text-green-400',
  occurrence:       'bg-red-900/40 text-red-400',
  // Repasse de comissão (payout_status)
  pending:          'bg-amber-900/40 text-amber-400',
  ready:            'bg-blue-900/40 text-blue-400',
  pending_quote:    'bg-amber-900/40 text-amber-400',
  quoted:           'bg-blue-900/40 text-blue-400',
  accepted:         'bg-teal-900/40 text-teal-400',
  expired:          'bg-gray-700 text-gray-400',
  rejected:         'bg-red-900/40 text-red-400',
  tour:             'bg-purple-900/40 text-purple-400',
  transfer:         'bg-sky-900/40 text-sky-400',
  rental:           'bg-amber-900/40 text-amber-300',
  tourist:          'bg-green-900/40 text-green-400',
  operator:         'bg-indigo-900/40 text-indigo-400',
  admin:            'bg-red-900/40 text-red-400',
  agency:           'bg-purple-900/40 text-purple-400',
  finance:          'bg-teal-900/40 text-teal-400',
  affiliate:        'bg-orange-900/40 text-orange-400',
  // booleanos
  true:             'bg-green-900/40 text-green-400',
  false:            'bg-gray-700 text-gray-400',
}

const labels = {
  company: 'Empresa', seller: 'Vendedor',
  draft: 'Rascunho', awaiting_acceptance: 'Ag. Aceite', pending_payment: 'Ag. Pagamento', awaiting_payment: 'Ag. Pagamento', paid: 'Pago',
  payment_failed: 'Falha Pgto', cancelled: 'Cancelado', refunded: 'Reembolsado',
  new: 'Novo', awaiting_dispatch: 'Ag. Despacho', confirmed: 'Confirmado',
  assigned: 'Atribuído', en_route: 'A Caminho', in_progress: 'Em Andamento',
  completed: 'Concluído', occurrence: 'Ocorrência',
  pending: 'Pendente', ready: 'Pronto p/ pagar',
  pending_quote: 'Ag. Cotação', quoted: 'Cotado', accepted: 'Aceito',
  expired: 'Expirado', rejected: 'Rejeitado',
  tour: 'Passeio', transfer: 'Transfer', rental: 'Aluguel',
  tourist: 'Turista', operator: 'Agência', admin: 'Admin',
  agency: 'Agência', finance: 'Financeiro', affiliate: 'Afiliado',
  true: 'Ativo', false: 'Inativo',
}

// Rótulo desconhecido nunca deve vazar o valor cru do banco
// ('awaiting_acceptance' apareceu na tela porque foi adicionado ao enum depois
// e ninguém lembrou do mapa). Aqui viramos snake_case em texto legível — não
// traduz, mas evita a cara de erro até alguém acrescentar o rótulo certo.
function humanizar(key) {
  if (!key || key === 'undefined' || key === 'null') return '—'
  return key.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
}

export default function Badge({ value, className = '' }) {
  const key = String(value)
  const cls = styles[key] || 'bg-gray-700 text-gray-300'
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${cls} ${className}`}>
      {labels[key] || humanizar(key)}
    </span>
  )
}
