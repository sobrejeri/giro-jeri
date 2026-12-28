import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle, Loader2 } from 'lucide-react'
import { api } from '../../lib/api'
import { Modal } from '../pdv/comum'

export const useMercadoPago = (ligado = true) => useQuery({ queryKey: ['mp-status'], queryFn: () => api.getMpStatus(), enabled: ligado })

// Recebimento via Mercado Pago (split): a agência conecta a própria conta por
// OAuth e a parte dela cai direto lá, já com a comissão da plataforma descontada.
export default function MercadoPago({ onClose, onDesconectado }) {
  const qc = useQueryClient(), { data: status, isLoading, isError, refetch } = useMercadoPago()
  const [abrindo, setAbrindo] = useState(false), [erro, setErro] = useState(null)
  async function conectar() {
    setErro(null); setAbrindo(true)
    try { const { url } = await api.getMpConnectUrl(); if (!url) throw new Error('Não foi possível iniciar a conexão'); window.location.href = url }
    catch (e) { setErro(e.message || 'Erro ao conectar'); setAbrindo(false) }
  }
  const sair = useMutation({ mutationFn: () => api.disconnectMp(), onSuccess: () => { qc.invalidateQueries({ queryKey: ['mp-status'] }); onDesconectado() }, onError: (e) => setErro(e.message || 'Não foi possível desconectar.') })
  const botao = 'mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-xl text-[15px] font-bold disabled:opacity-60 '
  return <Modal titulo="Mercado Pago" onClose={onClose}>
    {isLoading ? <p className="py-4 text-[15px] text-gray-500">Carregando…</p>
      : isError ? <><p className="text-[15px] text-gray-700">Não foi possível consultar agora.</p><button type="button" onClick={() => refetch()} className={botao + 'bg-gray-900 text-white'}>Tentar de novo</button></>
      : status?.configured === false ? <p className="text-[15px] leading-relaxed text-gray-700">A Turiva ainda não liberou o recebimento pelo Mercado Pago. Enquanto isso, os repasses vão para a sua chave Pix.</p>
      : status?.connected ? <>
        <p className="flex items-center gap-2 text-[15px] font-bold text-emerald-700"><CheckCircle size={18} aria-hidden="true"/>Conta conectada</p>
        <p className="mt-2 text-[15px] leading-relaxed text-gray-700">A sua parte de cada reserva cai direto na sua conta{status.mp_user_id ? <> <span className="whitespace-nowrap">(ID {status.mp_user_id})</span></> : null}.</p>
        <button type="button" onClick={() => sair.mutate()} disabled={sair.isPending} className={botao + 'border border-gray-300 text-gray-900'}>{sair.isPending && <Loader2 size={17} className="animate-spin" aria-hidden="true"/>}{sair.isPending ? 'Desconectando…' : 'Desconectar'}</button></>
      : <><p className="text-[15px] leading-relaxed text-gray-700">Conecte a conta da agência para receber a sua parte de cada reserva direto nela, já com a comissão da plataforma descontada.</p>
        <button type="button" onClick={conectar} disabled={abrindo} className={botao + 'bg-brand text-white'}>{abrindo && <Loader2 size={17} className="animate-spin" aria-hidden="true"/>}{abrindo ? 'Abrindo Mercado Pago…' : 'Conectar Mercado Pago'}</button></>}
    {erro && <p role="alert" className="mt-3 text-[14px] font-semibold text-red-600">{erro}</p>}
  </Modal>
}
