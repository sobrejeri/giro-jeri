import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { api } from '../../lib/api'
import { Local } from '../catalogo/CampoEmbarque'
import { Rotulo, campo, campoData } from '../pdv/comum'

const ANTES = [[60, '1 hora'], [120, '2 horas'], [180, '3 horas'], [360, '6 horas'], [720, '12 horas'], [1440, '1 dia'], [2880, '2 dias']], FOLGA = [[0, 'Sem folga'], [30, '30 minutos'], [60, '1 hora'], [120, '2 horas'], [180, '3 horas'], [1440, '1 dia']]
const Cartao = ({ titulo, children }) => <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-gray-100 sm:p-5"><h2 className="mb-3 text-[16px] font-bold text-gray-900">{titulo}</h2><div className="space-y-3">{children}</div></section>

/** Cidade, onde entrega, horário e antecedência. Vale para todos os veículos. */
export default function RegrasAluguel({ regras, onSalvo }) {
  const r = regras || {}, [f, setF] = useState({ cidade: r.region_id || '', local: { nome: r.local_texto || '', lat: r.lat ?? null, lon: r.lng ?? null }, abre: String(r.abre || '08:00').slice(0, 5), fecha: String(r.fecha || '18:00').slice(0, 5), antes: r.antecedencia_min ?? 60, folga: r.intervalo_min ?? 60 })
  const { data: reg } = useQuery({ queryKey: ['minhas-regioes'], queryFn: () => api.getMyRegions() }), cidades = (reg?.regioes || []).filter((x) => (reg?.minhas || []).includes(x.id)), cidade = f.cidade || (cidades.length === 1 ? cidades[0].id : ''), escolhida = cidades.filter((x) => x.id === cidade)
  const set = (k, v) => { m.reset(); setF((x) => ({ ...x, [k]: v })) }
  const m = useMutation({ onSuccess: () => onSalvo(regras ? 'Regras salvas.' : 'Regras salvas. Agora marque os veículos que você tem.'), mutationFn: () => api.aluguelRegras({ region_id: cidade, local_texto: f.local.nome.trim(), lat: f.local.lat ?? null, lng: f.local.lon ?? null, abre: f.abre, fecha: f.fecha, antecedencia_min: Number(f.antes), intervalo_min: Number(f.folga) }) })
  const opcoes = (l, atual) => <>{!l.some(([n]) => n === Number(atual)) && <option value={atual}>{atual} minutos</option>}{l.map(([n, t]) => <option key={n} value={n}>{t}</option>)}</>
  return <form onSubmit={(e) => { e.preventDefault(); m.mutate() }} className="grid gap-3 lg:grid-cols-2 lg:items-start">
    <Cartao titulo="Onde o cliente retira e devolve">
      {cidades.length > 1 && <><Rotulo t="Cidade"><select value={cidade} required onChange={(e) => { set('cidade', e.target.value); if (e.target.value !== cidade) set('local', { nome: '', lat: null, lon: null }) }} className={campo + ' bg-white'}><option value="">Escolha</option>{cidades.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Rotulo><p className="!mt-1 text-[12px] text-gray-600">Você recebe os pedidos de aluguel desta cidade.</p></>}
      {!!reg && !cidades.length && <p className="rounded-xl bg-amber-50 p-3 text-[13px] font-semibold text-amber-900">Marque em Meu Perfil as cidades que você atende.</p>}
      <Local key={cidade} soLugar valor={f.local} onChange={(v) => set('local', v)} cidadesDoServico={escolhida.length ? escolhida : cidades}/></Cartao>
    <Cartao titulo="Horários">
      <div className="grid grid-cols-2 gap-3"><Rotulo t="Abre"><input type="time" required value={f.abre} onChange={(e) => set('abre', e.target.value)} className={campoData}/></Rotulo><Rotulo t="Fecha"><input type="time" required value={f.fecha} onChange={(e) => set('fecha', e.target.value)} className={campoData}/></Rotulo></div>
      <Rotulo t="O cliente pode reservar até"><select value={f.antes} onChange={(e) => set('antes', e.target.value)} className={campo + ' bg-white'}>{opcoes(ANTES, f.antes)}</select></Rotulo><p className="!mt-1 text-[12px] text-gray-600">antes da retirada, se tiver veículo livre.</p>
      <Rotulo t="Folga entre um aluguel e outro"><select value={f.folga} onChange={(e) => set('folga', e.target.value)} className={campo + ' bg-white'}>{opcoes(FOLGA, f.folga)}</select></Rotulo><p className="!mt-1 text-[12px] text-gray-600">Tempo para limpar e conferir o veículo.</p>
    </Cartao>
    <div className="lg:col-span-2">{m.isError && <p role="alert" className="mb-2 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{m.error.message}</p>}
      <button type="submit" disabled={m.isPending || !cidade || f.local.nome.trim().length < 3} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand font-bold text-white disabled:bg-gray-200 disabled:text-gray-600 lg:w-72">{m.isPending && <Loader2 size={17} className="animate-spin"/>}Salvar regras</button></div>
  </form>
}
