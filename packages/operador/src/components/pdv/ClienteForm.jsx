import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { api } from '../../lib/api'
import { campo, Modal } from './comum'

// Criar ou editar um cliente do balcão (com `cliente`, edita).
export default function ClienteForm({ cliente, onClose }) {
  const qc = useQueryClient()
  const [f, setF] = useState({ name: cliente?.name || '', phone: cliente?.phone || '', notes: cliente?.notes || '' })
  const set = k => e => setF({ ...f, [k]: e.target.value })
  const m = useMutation({
    mutationFn: () => { const body = { name: f.name, phone: f.phone || undefined, notes: f.notes || undefined }; return cliente ? api.pdvEditarCliente(cliente.id, body) : api.pdvCriarCliente(body) },
    onSuccess: r => { if (cliente) qc.setQueryData(['pdv', 'cliente', cliente.id], r); qc.invalidateQueries({ queryKey: ['pdv'] }); onClose() },
  })
  return <Modal titulo={cliente ? 'Editar cliente' : 'Criar cliente'} onClose={onClose}>
    <form onSubmit={e => { e.preventDefault(); m.mutate() }} className="space-y-3">
      <label className="block text-sm font-semibold text-gray-700">Nome *<input autoFocus={!cliente} value={f.name} onChange={set('name')} required maxLength={200} className={campo}/></label>
      <label className="block text-sm font-semibold text-gray-700">WhatsApp<input value={f.phone} onChange={set('phone')} inputMode="tel" maxLength={30} placeholder="(88) 99999-9999" className={campo}/></label>
      <label className="block text-sm font-semibold text-gray-700">Observações<textarea value={f.notes} onChange={set('notes')} rows={3} maxLength={1000} placeholder="Ex.: prefere sair de manhã" className={campo}/></label>
      {cliente && <p className="text-xs text-gray-500">O nome e o WhatsApp novos valem também para os recibos e as OS deste cliente.</p>}
      {m.isError && <p role="alert" className="text-sm font-semibold text-red-600">{m.error.message}</p>}
      <button type="submit" disabled={m.isPending} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gray-900 font-bold text-white disabled:opacity-60">{m.isPending && <Loader2 size={16} className="animate-spin"/>}{cliente ? 'Salvar alterações' : 'Salvar cliente'}</button>
    </form>
  </Modal>
}
