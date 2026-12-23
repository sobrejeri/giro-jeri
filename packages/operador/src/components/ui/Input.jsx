import { useId } from 'react'

const base = 'w-full px-3 rounded-lg border text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-brand/20 disabled:bg-gray-50 disabled:text-gray-400'

export default function Input({ label, error, className = '', ...props }) {
  const auto = useId()
  const id = props.id || auto
  return (
    <div className="flex flex-col gap-1.5">
      {label && <label htmlFor={id} className="text-sm font-medium text-gray-700">{label}</label>}
      <input
        className={`h-9 ${base} ${error ? 'border-red-400 focus:border-red-400' : 'border-gray-200 focus:border-brand'} ${className}`}
        {...props}
        id={id}
      />
      {error && <p className="text-xs text-red-500">{error}</p>}
    </div>
  )
}

export function Select({ label, error, className = '', children, ...props }) {
  const auto = useId()
  const id = props.id || auto
  return (
    <div className="flex flex-col gap-1.5">
      {label && <label htmlFor={id} className="text-sm font-medium text-gray-700">{label}</label>}
      <select
        className={`h-9 ${base} bg-white ${error ? 'border-red-400' : 'border-gray-200 focus:border-brand'} ${className}`}
        {...props}
        id={id}
      >
        {children}
      </select>
      {error && <p className="text-xs text-red-500">{error}</p>}
    </div>
  )
}

export function Textarea({ label, error, className = '', ...props }) {
  const auto = useId()
  const id = props.id || auto
  return (
    <div className="flex flex-col gap-1.5">
      {label && <label htmlFor={id} className="text-sm font-medium text-gray-700">{label}</label>}
      <textarea
        className={`py-2 ${base} resize-none ${error ? 'border-red-400' : 'border-gray-200 focus:border-brand'} ${className}`}
        {...props}
        id={id}
      />
      {error && <p className="text-xs text-red-500">{error}</p>}
    </div>
  )
}
