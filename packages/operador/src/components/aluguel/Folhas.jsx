import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { diaLocal, horaLocal } from '../../../../api/src/lib/aluguel.js'
import { api } from '../../lib/api'
import { periodo, quando } from '../../lib/aluguel'
import { Modal, Rotulo, brl, campo, campoData, dinheiroDe, mascaraDinheiro, paraNumero } from '../pdv/comum'

const TANQUE = [['reserva', 'Reserva'], ['1/4', '1/4'], ['1/2', '1/2'], ['3/4', '3/4'], ['cheio', 'Cheio']]
const Marcar = ({ marcada, onChange, children }) => <label className={'flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border p-3 text-[14px] font-semibold text-gray-900 ' + (marcada ? 'border-gray-900' : 'border-gray-200')}><input type="checkbox" checked={marcada} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5 shrink-0 accent-gray-900"/><span className="min-w-0">{children}</span></label>
const Enviar = ({ m, texto, disabled }) => <>{m.isError && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2.5 text-sm font-semibold text-red-700">{m.error.message}</p>}
  <button type="submit" disabled={disabled || m.isPending} className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand font-bold text-white disabled:bg-gray-200 disabled:text-gray-600">{m.isPending && <Loader2 size={17} className="animate-spin"/>}{texto}</button></>

function Vistoria({ f, set }) {
  return <><div className="mt-3"><p className="text-[13px] font-semibold text-gray-600">Combustível</p>
    <div role="radiogroup" aria-label="Combustível" className="mt-1 grid grid-cols-5 gap-1 rounded-xl bg-gray-100 p-1">{TANQUE.map(([k, r]) => <button key={k} type="button" role="radio" aria-checked={f.combustivel === k} onClick={() => set('combustivel', f.combustivel === k ? null : k)} className={'h-10 rounded-lg px-1 text-[12px] font-bold ' + (f.combustivel === k ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600')}>{r}</button>)}</div></div>
    <Rotulo t="Como está o veículo (opcional)" className="mt-3"><textarea value={f.obs} onChange={(e) => set('obs', e.target.value)} rows={2} maxLength={800} placeholder="Ex.: risco na porta direita" className={campo}/></Rotulo></>
}
const useCampos = (inicial) => { const [f, setF] = useState(inicial); return [f, (k, v) => setF((x) => ({ ...x, [k]: v }))] }
const km = (v) => (v === '' ? null : Number(v))
const Resumo = ({ r }) => <p className="-mt-2 mb-4 text-sm leading-snug text-gray-600"><strong className="text-gray-900">{r.veiculo}</strong> · {periodo(r)}<br/>{r.cliente?.nome} · devolve {quando(r.fim)}</p>

/** Entrega: código do cliente, documentos conferidos, saldo e estado do veículo. */
export function Entregar({ r, onClose, onFeito }) {
  const cnh = r.condicoes?.cnh || 'B', semCnh = cnh === 'nenhuma'
  const [f, set] = useCampos({ codigo: '', nome: r.cliente?.nome || '', documento: '', categoria: semCnh ? '' : cnh, validade: '', conferido: false, recebeu: false, caucao: dinheiroDe(r.condicoes?.caucao || null), km: '', combustivel: null, obs: '' })
  const devendo = r.saldo > 0 && !r.saldo_recebido
  const m = useMutation({ onSuccess: () => onFeito('Veículo entregue. O cliente recebeu o resumo.'), mutationFn: () => api.aluguelEntregar(r.id, { codigo: f.codigo, conferido: f.conferido, recebeu: f.recebeu, caucao: paraNumero(f.caucao) || null, km: km(f.km), combustivel: f.combustivel, obs: f.obs.trim() || null,
    condutor: { nome: f.nome.trim(), documento: f.documento.trim(), categoria: semCnh ? null : f.categoria.trim().toUpperCase(), validade: semCnh ? null : f.validade || null } }) })
  const pronto = f.codigo.length === 4 && f.nome.trim().length > 2 && f.documento.trim().length > 4 && f.conferido && (semCnh || (f.categoria.trim() && f.validade)) && (!devendo || f.recebeu)
  return <Modal titulo="Entregar o veículo" onClose={onClose}><Resumo r={r}/>
    <form onSubmit={(e) => { e.preventDefault(); if (pronto) m.mutate() }}>
      {!r.termo_aceito_em && <p role="status" className="mb-3 rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">O cliente ainda não aceitou o termo. Peça para abrir a reserva no celular e aceitar: o código aparece em seguida.</p>}
      <Rotulo t="Código do cliente (4 números)"><input value={f.codigo} onChange={(e) => set('codigo', e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" autoComplete="off" placeholder="0000" className={campo + ' text-center !text-[24px] font-bold tracking-[0.4em]'}/></Rotulo>
      <h3 className="mt-5 text-[15px] font-bold text-gray-900">Quem vai dirigir</h3>
      <Rotulo t="Nome completo" className="mt-2"><input value={f.nome} onChange={(e) => set('nome', e.target.value)} maxLength={120} className={campo}/></Rotulo>
      <Rotulo t={semCnh ? 'Documento (RG, CPF ou passaporte)' : 'Número da CNH'} className="mt-3"><input value={f.documento} onChange={(e) => set('documento', e.target.value)} inputMode={semCnh ? 'text' : 'numeric'} maxLength={30} autoComplete="off" className={campo}/></Rotulo>
      {!semCnh && <div className="mt-3 grid grid-cols-2 gap-3"><Rotulo t={`Categoria (pede ${cnh})`}><input value={f.categoria} onChange={(e) => set('categoria', e.target.value.replace(/[^a-z]/gi, '').toUpperCase().slice(0, 3))} className={campo}/></Rotulo>
        <Rotulo t="Validade"><input type="date" value={f.validade} min={diaLocal(Date.now())} onChange={(e) => set('validade', e.target.value)} className={campoData}/></Rotulo></div>}
      <div className="mt-3 space-y-2"><Marcar marcada={f.conferido} onChange={(v) => set('conferido', v)}>Conferi os documentos e a idade mínima ({r.condicoes?.idade_min || 18} anos)</Marcar>
        {devendo && <Marcar marcada={f.recebeu} onChange={(v) => set('recebeu', v)}>Recebi o saldo de {brl(r.saldo)}</Marcar>}</div>
      <h3 className="mt-5 text-[15px] font-bold text-gray-900">Estado na entrega</h3>
      <div className="mt-2 grid grid-cols-2 gap-3"><Rotulo t="Caução recebida"><input value={f.caucao} onChange={(e) => set('caucao', mascaraDinheiro(e.target.value))} inputMode="numeric" placeholder="R$ 0,00" className={campo}/></Rotulo>
        <Rotulo t="Quilometragem"><input value={f.km} onChange={(e) => set('km', e.target.value.replace(/\D/g, '').slice(0, 7))} inputMode="numeric" placeholder="Opcional" className={campo}/></Rotulo></div>
      <Vistoria f={f} set={set}/><Enviar m={m} texto="Entregar veículo" disabled={!pronto}/>
    </form></Modal>
}

/** Devolução: estado do veículo, caução e o que ficou a cobrar. */
export function Devolver({ r, onClose, onFeito }) {
  const caucao = Number(r.entrega?.caucao || 0), devendo = r.saldo > 0 && !r.saldo_recebido, tarde = Date.now() > Date.parse(r.fim)
  const [f, set] = useCampos({ km: '', combustivel: null, obs: '', extras: '', caucao: false, recebeu: false }), rodou = f.km && r.entrega?.km != null ? Number(f.km) - r.entrega.km : null
  const m = useMutation({ onSuccess: () => onFeito('Devolução registrada. Aluguel concluído.'), mutationFn: () => api.aluguelDevolver(r.id, { recebeu: f.recebeu, extras: paraNumero(f.extras) || null, caucao_devolvida: caucao > 0 ? f.caucao : null, km: km(f.km), combustivel: f.combustivel, obs: f.obs.trim() || null }) })
  return <Modal titulo="Receber de volta" onClose={onClose}><Resumo r={r}/>
    <form onSubmit={(e) => { e.preventDefault(); m.mutate() }}>
      {tarde && <p className="mb-3 rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">A devolução era até {quando(r.fim)}. Se for cobrar o atraso, anote em Extras.</p>}
      {(r.entrega?.km != null || r.entrega?.combustivel || r.entrega?.obs) && <p className="mb-3 rounded-xl bg-gray-50 p-3 text-[13px] text-gray-700">Na entrega: {[r.entrega.km != null && `${Number(r.entrega.km).toLocaleString('pt-BR')} km`, r.entrega.combustivel && `combustível ${r.entrega.combustivel}`, r.entrega.obs].filter(Boolean).join(' · ')}</p>}
      <div className="grid grid-cols-2 gap-3"><Rotulo t="Quilometragem"><input value={f.km} onChange={(e) => set('km', e.target.value.replace(/\D/g, '').slice(0, 7))} inputMode="numeric" placeholder="Opcional" className={campo}/></Rotulo>
        <Rotulo t="Extras cobrados"><input value={f.extras} onChange={(e) => set('extras', mascaraDinheiro(e.target.value))} inputMode="numeric" placeholder="R$ 0,00" className={campo}/></Rotulo></div>
      {rodou != null && <p className={'mt-1 text-[13px] ' + (rodou < 0 ? 'font-semibold text-red-700' : 'text-gray-600')}>{rodou < 0 ? 'Menor que a quilometragem da entrega.' : `Rodou ${rodou.toLocaleString('pt-BR')} km.`}</p>}
      <Vistoria f={f} set={set}/>
      <div className="mt-3 space-y-2">{devendo && <Marcar marcada={f.recebeu} onChange={(v) => set('recebeu', v)}>Recebi o saldo de {brl(r.saldo)}</Marcar>}{caucao > 0 && <Marcar marcada={f.caucao} onChange={(v) => set('caucao', v)}>Devolvi a caução de {brl(caucao)}</Marcar>}</div>
      <Enviar m={m} texto="Registrar devolução" disabled={devendo && !f.recebeu}/>
    </form></Modal>
}

/** Dias em que o veículo não pode ser alugado: manutenção ou aluguel feito no balcão. */
export function Bloquear({ veiculos, inicial, onClose, onFeito }) {
  const hoje = diaLocal(Date.now()), [f, set] = useCampos({ frota_id: inicial || veiculos[0]?.frota_id, dia_inicio: hoje, hora_inicio: horaLocal(Date.now()).slice(0, 2) + ':00', dia_fim: hoje, hora_fim: '18:00', unidades: 1, motivo: '' })
  const v = veiculos.find((x) => x.frota_id === f.frota_id), m = useMutation({ onSuccess: () => onFeito('Período bloqueado.'), mutationFn: () => api.aluguelBloquear({ ...f, unidades: Number(f.unidades), motivo: f.motivo.trim() || null }) })
  return <Modal titulo="Bloquear período" onClose={onClose}><p className="-mt-2 mb-4 text-sm text-gray-600">Para manutenção ou aluguel que você fechou fora do site. Nesses dias o cliente não consegue reservar.</p>
    <form onSubmit={(e) => { e.preventDefault(); m.mutate() }} className="space-y-3">
      <Rotulo t="Veículo"><select value={f.frota_id} onChange={(e) => { set('frota_id', e.target.value); set('unidades', 1) }} className={campo + ' bg-white'}>{veiculos.map((x) => <option key={x.frota_id} value={x.frota_id}>{x.nome}</option>)}</select></Rotulo>
      {[['Começa', 'inicio'], ['Termina', 'fim']].map(([t, k]) => <div key={k} className="grid grid-cols-[1.4fr_1fr] gap-3"><Rotulo t={t}><input type="date" required min={k === 'fim' ? f.dia_inicio : hoje} value={f['dia_' + k]} onChange={(e) => { set('dia_' + k, e.target.value); if (k === 'inicio' && e.target.value > f.dia_fim) set('dia_fim', e.target.value) }} className={campoData}/></Rotulo><Rotulo t="Hora"><input type="time" required value={f['hora_' + k]} onChange={(e) => set('hora_' + k, e.target.value)} className={campoData}/></Rotulo></div>)}
      {v?.quantidade > 1 && <Rotulo t={`Quantos dos ${v.quantidade}`}><select value={f.unidades} onChange={(e) => set('unidades', e.target.value)} className={campo + ' bg-white'}>{Array.from({ length: v.quantidade }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}</select></Rotulo>}
      <Rotulo t="Motivo (só você vê)"><input value={f.motivo} onChange={(e) => set('motivo', e.target.value)} maxLength={120} placeholder="Ex.: revisão" className={campo}/></Rotulo>
      <Enviar m={m} texto="Bloquear"/>
    </form></Modal>
}
