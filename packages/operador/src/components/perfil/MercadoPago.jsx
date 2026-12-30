import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle, Loader2 } from 'lucide-react'
import { api } from '../../lib/api'
import { Modal } from '../pdv/comum'

export const useMercadoPago = (ligado = true) => useQuery({ queryKey: ['mp-status'], queryFn: () => api.getMpStatus(), enabled: ligado })

// O que a agência precisa saber antes de depender desta conta.
const ComoFunciona = () => <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[14px] leading-relaxed text-gray-600 marker:text-gray-400">
  <li>Deixe uma chave Pix cadastrada no aplicativo do Mercado Pago. Sem ela, a cobrança não sai na sua conta e a Turiva recebe por você.</li>
  <li>Se o cliente cancelar com direito à devolução, a sua parte volta desta conta. Deixe saldo para isso.</li>
  <li>Motorista, guia e serviço opcional recebem no embarque.</li></ul>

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
        {status.valida === false
          ? <p role="alert" className="rounded-xl bg-amber-50 p-3 text-[15px] leading-relaxed text-amber-900"><strong>A autorização venceu.</strong> Conecte a conta de novo. Até lá, a Turiva recebe o sinal e repassa para você.</p>
          : <p className="flex items-center gap-2 text-[15px] font-bold text-emerald-700"><CheckCircle size={18} aria-hidden="true"/>Conta conectada{status.mp_user_id ? <span className="font-normal text-gray-500">ID {status.mp_user_id}</span> : null}</p>}
        {status.valida !== false && (status.direto
          ? <><p className="mt-2 text-[15px] leading-relaxed text-gray-700">Quando o cliente paga o sinal, a sua parte cai na hora nesta conta, já sem a comissão da Turiva e a taxa do Mercado Pago.</p><ComoFunciona/></>
          : <p className="mt-2 text-[15px] leading-relaxed text-gray-700">Sua conta está pronta. Por enquanto a Turiva recebe o sinal e repassa a sua parte depois do serviço. Quando o recebimento na hora for ligado, ela passa a cair direto aqui.</p>)}
        {status.valida === false && <button type="button" onClick={conectar} disabled={abrindo} className={botao + 'bg-brand text-white'}>{abrindo ? 'Abrindo Mercado Pago…' : 'Conectar de novo'}</button>}
        <button type="button" onClick={() => { setErro(null); sair.mutate() }} disabled={sair.isPending} className={botao + 'border border-gray-300 text-gray-900'}>{sair.isPending && <Loader2 size={17} className="animate-spin" aria-hidden="true"/>}{sair.isPending ? 'Desconectando…' : 'Desconectar'}</button></>
      : <><p className="text-[15px] leading-relaxed text-gray-700">Conecte a conta da agência para receber a sua parte do sinal direto nela, já sem a comissão da Turiva e a taxa do Mercado Pago.{status?.direto === false && ' O recebimento na hora ainda vai ser ligado pela Turiva; até lá, o repasse segue pela sua chave Pix.'}</p>
        <ComoFunciona/>
        <button type="button" onClick={conectar} disabled={abrindo} className={botao + 'bg-brand text-white'}>{abrindo && <Loader2 size={17} className="animate-spin" aria-hidden="true"/>}{abrindo ? 'Abrindo Mercado Pago…' : 'Conectar Mercado Pago'}</button></>}
    {erro && <p role="alert" className="mt-3 text-[14px] font-semibold text-red-600">{erro}</p>}
  </Modal>
}
