import { useState } from 'react'

const MAX_STORED_PASSENGERS = 2_147_483_647
export const nextSharedPassengerCount = value => Math.min(MAX_STORED_PASSENGERS, Number(value) + 1)

export function parseSharedPassengerCount(raw) {
  if (!/^[0-9]+$/.test(raw)) return null
  const n = Number(raw)
  return Number.isSafeInteger(n) && n >= 1 && n <= MAX_STORED_PASSENGERS ? n : null
}

export default function SharedPassengerInput({ value, onChange, label, className = '' }) {
  const [blank, setBlank] = useState(false)
  return (
    <input
      type="text" inputMode="numeric" pattern="[0-9]*" aria-label={label}
      className={`w-[6rem] min-w-0 max-w-full rounded-lg border border-gray-200 bg-white px-1 py-0.5 text-center text-[16px] font-bold text-gray-900 tabular-nums focus:border-brand focus:outline-none ${className}`}
      value={blank ? '' : value}
      onFocus={event => event.currentTarget.select()}
      onBlur={() => setBlank(false)}
      onChange={event => {
        const raw = event.currentTarget.value
        if (raw === '') { setBlank(true); return }
        const parsed = parseSharedPassengerCount(raw)
        if (parsed == null) return
        setBlank(false)
        onChange(parsed)
      }}
    />
  )
}
