import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, ChevronDown, Copy, Loader2, Lock, MessageCircle } from 'lucide-react'
import { api } from '../../lib/api'
import { campo, cpfOk, dinheiroDe, mascaraCpf, mascaraDinheiro, Modal, paraNumero } from '../pdv/comum'
import { mostraCidades, primeiroNome } from '../../lib/vendedores'
import { EscolhaCidades } from './Cidades'
import FichaNaFila, { corpoDaFicha, faltaNaFicha, fichaInicial } from '../fila/FichaNaFila'
import { nomesDaEquipe } from '../../lib/cooperativa'

// Cadastro e edição do vendedor. O CPF só entra no cadastro: é o login dele.
// `coop` = { papel, frota, categorias }: na cooperativa entram a categoria, o que a pessoa faz e o Pix.
const mascaraFone = (v) => { let d = String(v || '').replace(/\D/g, ''); if (d.length > 11 && d.startsWith('55')) d = d.slice(2); d = d.slice(0, 11)
  return d.length <= 2 ? d : d.length <= 6 ? `(${d.slice(0, 2)}) ${d.slice(2)}` : `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}` }
const soPct = (v) => String(v).replace(/[^\d,.]/g, '').replace('.', ',').slice(0, 5)
const paraPct = (v) => { const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? Math.min(100, n) : 0 }
const dePct = (v) => (v === null || v === undefined ? '' : String(v).replace('.', ','))

function Chave({ titulo, texto, ligado, onChange }) {
  return <label className="flex cursor-pointer items-center gap-3 border-b border-gray-100 py-3 last:border-0">
    <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-gray-900">{titulo}</span><span className="block text-[13px] text-gray-500">{texto}</span></span>
    <input type="checkbox" role="switch" checked={ligado} onChange={(e) => onChange(e.target.checked)} className="peer sr-only"/>
    <span aria-hidden="true" className="relative h-7 w-12 shrink-0 rounded-full bg-gray-300 transition-colors after:absolute after:left-1 after:top-1 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:bg-brand peer-checked:after:translate-x-5 peer-focus-visible:ring-2 peer-focus-visible:ring-brand peer-focus-visible:ring-offset-2 motion-reduce:transition-none"/>
  </label>
}

/** Link de primeiro acesso (ou de nova senha), quando o WhatsApp não saiu ou para mandar de outro jeito. */
export function AcessoEnviado({ nome, enviado, link, onClose }) {
  const [copiado, setCopiado] = useState(false)
  const copiar = async () => { try { await navigator.clipboard.writeText(link); setCopiado(true); setTimeout(() => setCopiado(false), 2500) } catch { /* o link fica selecionável */ } }
  return <div>
    <p className={'flex items-start gap-2 rounded-xl p-3 text-sm font-semibold ' + (enviado ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900')}>
      {enviado ? <Check size={18} className="mt-px shrink-0" aria-hidden="true"/> : <MessageCircle size={18} className="mt-px shrink-0" aria-hidden="true"/>}
      {enviado ? `Enviamos o acesso no WhatsApp de ${primeiroNome(nome)}.` : 'O WhatsApp não saiu agora. Copie o link e envie você.'}</p>
    <p className="mt-3 text-sm text-gray-600">{primeiroNome(nome)} cria a senha por este link e depois entra com o CPF ou com o código do WhatsApp. O link vale 7 dias e só funciona uma vez.</p>
    <p className="mt-3 select-all break-all rounded-xl bg-gray-100 p-3 text-[13px] text-gray-700">{link}</p>
    <div className="mt-3 grid grid-cols-2 gap-2">
      <button type="button" onClick={copiar} className="flex h-12 items-center justify-center gap-2 rounded-xl border border-gray-200 font-bold text-gray-900">{copiado ? <Check size={17}/> : <Copy size={17}/>}{copiado ? 'Copiado' : 'Copiar link'}</button>
      <button type="button" onClick={onClose} className="h-12 rounded-xl bg-gray-900 font-bold text-white">Concluir</button>
    </div>
  </div>
}

export default function FormVendedor({ vendedor: v, regioes, coop, onClose }) {
  const qc = useQueryClient(), nomes = nomesDaEquipe(coop?.papel)
  const [f, setF] = useState({ nome: v?.nome || '', cpf: '', telefone: mascaraFone(v?.telefone), comissao: dePct(v?.comissao_pct ?? (coop ? 0 : 5)), desconto: dePct(v ? v.desconto_max_pct : 10), meta: dinheiroDe(v?.meta_mensal), pode_despesas: v?.pode_despesas ?? true, pode_cancelar: v?.pode_cancelar ?? false, cidades: v ? v.cidades : undefined, ...fichaInicial(v, coop) })
  const escolhe = mostraCidades(regioes, v)
  const set = (k, mascara = (x) => x) => (e) => setF((a) => ({ ...a, [k]: mascara(e.target.value) }))
  const m = useMutation({
    mutationFn: () => {
      const corpo = { nome: f.nome.trim(), telefone: f.telefone, comissao_pct: paraPct(f.comissao), desconto_max_pct: f.desconto.trim() === '' ? null : paraPct(f.desconto), meta_mensal: paraNumero(f.meta) > 0 ? paraNumero(f.meta) : null, pode_despesas: f.pode_despesas, pode_cancelar: f.pode_cancelar, ...(escolhe ? { cidades: f.cidades } : {}), ...(coop ? corpoDaFicha(f) : {}) }
      return v ? api.editarVendedor(v.id, corpo) : api.criarVendedor({ ...corpo, cpf: f.cpf })
    },
    onSuccess: () => { for (const k of ['vendedores', 'fila', 'executores']) qc.invalidateQueries({ queryKey: [k] }); if (v) onClose() },
  })
  const cpfErrado = !v && f.cpf.length === 14 && !cpfOk(f.cpf)
  const falta = !f.nome.trim() ? 'o nome' : !v && !cpfOk(f.cpf) ? 'o CPF' : f.telefone.replace(/\D/g, '').length < 10 ? 'o WhatsApp com DDD' : escolhe && f.cidades !== null && !f.cidades?.length ? 'escolher as cidades' : coop ? faltaNaFicha(f) : null
  if (!v && m.isSuccess) return <Modal titulo={coop ? 'Cadastro feito' : 'Vendedor cadastrado'} onClose={onClose}><AcessoEnviado nome={f.nome} enviado={m.data.enviado} link={m.data.link} onClose={onClose}/></Modal>
  const rot = 'block min-w-0 text-[13px] font-semibold text-gray-600', dica = 'mt-1 block text-[12px] font-normal text-gray-500'
  const balcao = <>
      <div className="grid grid-cols-2 gap-3">
        <label className={rot}>Comissão (%)<input value={f.comissao} onChange={set('comissao', soPct)} inputMode="decimal" className={campo}/><span className={dica}>Sobre cada venda paga</span></label>
        <label className={rot}>Desconto máximo (%)<input value={f.desconto} onChange={set('desconto', soPct)} inputMode="decimal" placeholder="Sem limite" className={campo}/><span className={dica}>Vazio: sem limite</span></label>
      </div>
      <label className={rot}>Meta do mês<input value={f.meta} onChange={set('meta', mascaraDinheiro)} inputMode="numeric" placeholder="R$ 0,00" className={campo}/><span className={dica}>Opcional</span></label>
      <fieldset className="rounded-2xl border border-gray-200 px-4 py-1"><legend className="px-1 text-[13px] font-bold text-gray-900">O que pode fazer</legend>
        <Chave titulo="Registrar despesas" texto="Saídas do próprio caixa" ligado={f.pode_despesas} onChange={(x) => setF((a) => ({ ...a, pode_despesas: x }))}/>
        <Chave titulo="Cancelar vendas" texto={f.pode_cancelar ? `Cancela direto, sem passar pela ${coop ? 'cooperativa' : 'agência'}` : `Desligado: o pedido vai para a ${coop ? 'cooperativa' : 'agência'} aprovar`} ligado={f.pode_cancelar} onChange={(x) => setF((a) => ({ ...a, pode_cancelar: x }))}/>
      </fieldset>
  </>
  return <Modal titulo={v ? `Editar ${coop ? 'cadastro' : nomes.um}` : `Novo ${nomes.um}`} onClose={onClose}>
    <form onSubmit={(e) => { e.preventDefault(); if (!falta && !m.isPending) m.mutate() }} className="space-y-3">
      <label className={rot}>Nome<input value={f.nome} onChange={set('nome')} maxLength={200} autoComplete="off" className={campo}/></label>
      <div className={v ? '' : 'grid gap-3 sm:grid-cols-2'}>
        {!v && <label className={rot}>CPF<input value={f.cpf} onChange={set('cpf', mascaraCpf)} inputMode="numeric" placeholder="000.000.000-00" autoComplete="off" aria-invalid={cpfErrado} className={campo}/>{cpfErrado && <span className="mt-1 block text-[12px] text-red-600">CPF inválido</span>}</label>}
        <label className={rot}>WhatsApp<input value={f.telefone} onChange={set('telefone', mascaraFone)} inputMode="tel" placeholder="(88) 90000-0000" autoComplete="off" className={campo}/></label>
      </div>
      <p className="!mt-1 text-[12px] text-gray-500">{coop ? 'É neste WhatsApp que chega o aviso de cada vez na fila e o código para entrar.' : 'É neste WhatsApp que chegam os pedidos novos e o código para entrar.'}</p>
      {coop && <FichaNaFila f={f} setF={setF} coop={coop}/>}
      {escolhe && <EscolhaCidades regioes={regioes} valor={f.cidades} onChange={(cidades) => setF((a) => ({ ...a, cidades }))}/>}
      {coop ? <details className="group rounded-2xl border border-gray-200 px-4"><summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 text-sm font-bold text-gray-900 [&::-webkit-details-marker]:hidden">Vendas no balcão<ChevronDown size={18} className="shrink-0 text-gray-500 transition-transform group-open:rotate-180" aria-hidden="true"/></summary><div className="space-y-3 pb-4">{balcao}</div></details> : balcao}
      <p className="flex items-start gap-2 text-[13px] text-gray-600"><Lock size={15} className="mt-0.5 shrink-0" aria-hidden="true"/>Serviços, catálogo, frota, loja, plano e conta de recebimento ficam só com a {coop ? 'cooperativa' : 'agência'}.</p>
      {m.isError && <p role="alert" className="text-sm font-semibold text-red-600">{m.error.message}</p>}
      <button type="submit" disabled={!!falta || m.isPending} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand font-bold text-white disabled:opacity-50">
        {m.isPending ? <Loader2 size={18} className="animate-spin"/> : !v && <MessageCircle size={18} aria-hidden="true"/>}{v ? 'Salvar' : 'Enviar acesso pelo WhatsApp'}</button>
      {falta && <p className="text-center text-[12px] text-gray-500">Falta {falta}.</p>}
    </form>
  </Modal>
}
