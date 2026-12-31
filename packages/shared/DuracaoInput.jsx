import { useState } from 'react'
import { partesDuracao, horasDecimais } from './duracao.mjs'

// Duração, não horário do dia: aceita 24h ou mais. O valor enviado às APIs
// continua em horas decimais; minutos inteiros não se perdem no numeric(5,2).
export default function DuracaoInput({ value, onChange, className = '', labelClass = '', maxHoras = 240 }) {
  const { horas, minutos } = partesDuracao(value)
  const [digitando, setDigitando] = useState(null)
  const vazio = value == null || value === '' || Number(value) === 0
  const emitir = (h, m) => onChange(horasDecimais(h, h === maxHoras && maxHoras === 240 ? 0 : m) ?? '')
  return <fieldset className="min-w-0" data-duration-input>
    <legend className={labelClass}>Duração (hh:mm)</legend>
    <div className="flex items-start gap-1.5">
      <label className="min-w-0 flex-1">
        <input aria-label="Horas de duração" type="text" inputMode="numeric" maxLength={3}
          value={digitando ?? (vazio ? '' : String(horas).padStart(2, '0'))} placeholder="00"
          onFocus={e => { setDigitando(vazio ? '' : String(horas)); e.target.select() }}
          onBlur={() => setDigitando(null)}
          onChange={e => { const t = e.target.value.replace(/\D/g, '').slice(0, 3); const h = Number(t); if (h <= maxHoras) { setDigitando(t); emitir(h, minutos) } }}
          className={className + ' min-w-0 text-center'} />
        <span className="block text-center text-[11px] opacity-70 mt-1">horas</span>
      </label>
      <span aria-hidden="true" className="mt-3 font-bold">:</span>
      <label className="min-w-0 flex-1">
        <select aria-label="Minutos de duração" value={minutos}
          onChange={e => emitir(horas, Number(e.target.value))} className={className + ' min-w-0 text-center'}>
          {Array.from({ length: 60 }, (_, m) => <option key={m} value={m} disabled={horas === 240 && maxHoras === 240 && m > 0}>{String(m).padStart(2, '0')}</option>)}
        </select>
        <span className="block text-center text-[11px] opacity-70 mt-1">minutos</span>
      </label>
    </div>
    {!vazio && <button type="button" onClick={() => onChange('')} className="mt-1 text-xs underline opacity-80">Limpar duração</button>}
    {vazio && <p className="mt-1 text-[11px] opacity-70">Ex.: 00:05 = 5 min</p>}
  </fieldset>
}
