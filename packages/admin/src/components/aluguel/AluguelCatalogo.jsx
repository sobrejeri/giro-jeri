import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Car, ChevronDown, FileText, Loader2, Plus } from 'lucide-react'
import { TIPOS_ALUGUEL } from '../../../../api/src/lib/aluguel.js'
import { api } from '../../lib/api'
import Button from '../ui/Button'
import Card from '../ui/Card'
import { Textarea } from '../ui/Input'
import MenuAcoes from '../ui/MenuAcoes'
import StatusCatalogo from '../ui/StatusCatalogo'
import FormModelo from './FormModelo'

const reais = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: Number(v) % 1 ? 2 : 0 })
// A API do ar ainda é a antiga: a rota do aluguel não existe.
const SEM_ROTA = /não encontrad|404/i
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`

function Modelo({ v, ocupado, onEditar, onAtivo, onApagar }) {
  const [ver, setVer] = useState(false)
  return <li className="px-4 py-3">
    <div className="flex items-start gap-3">
      <span className="grid h-16 w-20 shrink-0 place-items-center overflow-hidden rounded-lg bg-gray-700 text-gray-500">{v.fotos?.[0] ? <img src={v.fotos[0]} alt="" loading="lazy" className="h-full w-full object-cover"/> : <Car size={22} aria-hidden="true"/>}</span>
      <div className="min-w-0 flex-1"><p className="break-words text-sm font-semibold leading-snug text-gray-100">{v.nome}</p>
        <p className="text-sm text-gray-300">{[v.preco_dia > 0 && `${reais(v.preco_dia)} a diária`, v.preco_hora > 0 && `${reais(v.preco_hora)} a hora`].filter(Boolean).join(' · ')}</p>
        {!v.fotos?.length && <p className="text-xs font-semibold text-amber-400">Sem foto</p>}</div>
      <StatusCatalogo ativo={v.is_active} nome={v.nome} disabled={ocupado} onChange={onAtivo}/>
      <MenuAcoes onEdit={onEditar} onDelete={onApagar} deleteLabel="Apagar"/>
    </div>
    <div className="pl-[92px]">{v.agencias.length ? <button type="button" aria-expanded={ver} onClick={() => setVer(!ver)} className="-mb-2 inline-flex min-h-9 items-center gap-1 text-left text-xs font-semibold text-gray-400">{plural(v.agencias.length, 'agência', 'agências')} · {plural(v.unidades, 'veículo', 'veículos')}<ChevronDown size={14} className={ver ? 'rotate-180' : ''}/></button>
      : <p className="mt-0.5 text-xs text-gray-400">Nenhuma agência marcou ainda: o cliente não vê</p>}</div>
    {ver && <ul className="mt-2 space-y-1 border-l-2 border-gray-700 pl-3">{v.agencias.map((a) => <li key={a.id} className="flex justify-between gap-3 text-sm text-gray-300"><span className="min-w-0 break-words">{a.nome}</span><span className="shrink-0 tabular-nums">{plural(a.quantidade, 'veículo', 'veículos')}</span></li>)}</ul>}
  </li>
}

function Termo({ atual, padrao, onSalvo }) {
  const [aberto, setAberto] = useState(false), [texto, setTexto] = useState(atual || padrao || '')
  const m = useMutation({ mutationFn: () => api.aluguelTermo(texto.trim() && texto.trim() !== padrao?.trim() ? texto.trim() : null), onSuccess: onSalvo })
  const mudou = texto.trim() !== (atual || padrao || '').trim()
  return <Card><button type="button" aria-expanded={aberto} onClick={() => setAberto(!aberto)} className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left"><FileText size={18} className="shrink-0 text-brand" aria-hidden="true"/><span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-gray-100">Termo de responsabilidade</span><span className="block text-xs text-gray-400">O cliente aceita na reserva, antes de receber o código de entrega</span></span><ChevronDown size={18} className={'shrink-0 text-gray-400 ' + (aberto ? 'rotate-180' : '')}/></button>
    {aberto && <div className="space-y-3 border-t border-gray-700 p-4"><p className="rounded-lg bg-amber-900/25 p-3 text-sm text-amber-200">Este texto é um modelo. Peça para um advogado revisar antes de usar com clientes.</p>
      <Textarea aria-label="Termo de responsabilidade" rows={14} maxLength={8000} value={texto} onChange={(e) => { m.reset(); setTexto(e.target.value) }} className="!resize-y leading-relaxed"/>
      <p className="text-xs text-gray-400">Vale para as próximas reservas. Quem já aceitou continua com o texto que leu.</p>
      <div className="flex flex-wrap items-center gap-2"><Button onClick={() => m.mutate()} disabled={!mudou || m.isPending} className="!h-11">{m.isPending && <Loader2 size={15} className="animate-spin"/>}Salvar termo</Button>
        {texto.trim() !== padrao?.trim() && <Button variant="secondary" className="!h-11" onClick={() => { m.reset(); setTexto(padrao) }}>Voltar ao modelo</Button>}
        {m.isSuccess && !mudou && <span role="status" className="text-sm font-semibold text-emerald-400">Termo salvo</span>}{m.isError && <span role="alert" className="text-sm font-semibold text-red-400">{m.error.message}</span>}</div></div>}</Card>
}

/** Catálogo → Aluguel: a Turiva cadastra modelo, foto e valor; as agências marcam o que têm. */
export default function AluguelCatalogo() {
  const qc = useQueryClient(), [form, setForm] = useState(null), [erro, setErro] = useState(null)
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['aluguel-catalogo'], queryFn: api.aluguelCatalogo, retry: (n, e) => n < 2 && !SEM_ROTA.test(e?.message) })
  const atualizar = () => { setErro(null); qc.invalidateQueries({ queryKey: ['aluguel-catalogo'] }) }, falhou = (e) => setErro(e.message || 'Não foi possível salvar.')
  const ativo = useMutation({ mutationFn: ({ id, v }) => api.aluguelAtivo(id, v), onSuccess: atualizar, onError: falhou })
  const apagar = useMutation({ mutationFn: api.aluguelApagarModelo, onSuccess: atualizar, onError: falhou })
  if (isLoading) return <div className="grid h-40 place-items-center"><Loader2 className="animate-spin text-gray-500" aria-label="Carregando"/></div>
  if (data?.disponivel === false || SEM_ROTA.test(error?.message)) return <Card><p className="p-5 text-sm leading-relaxed text-gray-300">O aluguel de veículos fica pronto depois de dois passos: rodar o SQL do aluguel no Supabase e atualizar a API no Render.</p></Card>
  if (error) return <Card><div className="p-5"><p className="text-sm text-gray-300">Não foi possível carregar o catálogo de aluguel.</p><Button className="mt-3 !h-11" onClick={() => refetch()}>Tentar de novo</Button></div></Card>
  const modelos = data.modelos || [], noAr = modelos.filter((v) => v.is_active && v.unidades > 0).length
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><p className="min-w-0 flex-1 basis-64 text-sm leading-snug text-gray-400">Você cadastra o veículo e o valor. Cada agência marca o que tem e quantos. {modelos.length > 0 && <strong className="text-gray-200">{plural(modelos.length, 'cadastrado', 'cadastrados')}, {plural(noAr, 'aparece', 'aparecem')} para o cliente.</strong>}</p>
      <Button className="!h-11" onClick={() => setForm({})}><Plus size={16}/>Novo veículo</Button></div>
    {erro && <p role="alert" className="rounded-lg bg-red-900/25 px-4 py-3 text-sm font-semibold text-red-300">{erro}</p>}
    {!modelos.length && <Card><div className="px-6 py-10 text-center"><Car size={30} className="mx-auto text-gray-600" aria-hidden="true"/><p className="mx-auto mt-3 max-w-sm text-sm text-gray-400">Nenhum veículo ainda. Cadastre buggy, quadriciclo, carro ou moto com foto e valor, e as agências marcam o que têm.</p></div></Card>}
    {Object.entries(TIPOS_ALUGUEL).map(([k, nome]) => [k, nome, modelos.filter((v) => v.tipo === k)]).filter(([, , l]) => l.length).map(([k, nome, l]) => <section key={k}><h2 className="mb-2 px-1 text-sm font-bold text-gray-200">{nome}</h2><Card><ul className="divide-y divide-gray-700/60">{l.map((v) => <Modelo key={v.id} v={v} ocupado={ativo.isPending || apagar.isPending} onEditar={() => setForm(v)} onAtivo={(x) => ativo.mutate({ id: v.id, v: x })}
      onApagar={() => { if (confirm(`Apagar "${v.nome}" do catálogo?\n\nEle some para o cliente e para as agências. Os aluguéis já feitos continuam.`)) apagar.mutate(v.id) }}/>)}</ul></Card></section>)}
    <Termo key={data.termo || ''} atual={data.termo} padrao={data.termo_padrao} onSalvo={atualizar}/>
    {form && <FormModelo item={form} onClose={() => setForm(null)} onSalvo={() => { setForm(null); atualizar() }}/>}
  </div>
}
