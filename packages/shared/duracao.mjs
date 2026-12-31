// O banco continua guardando horas decimais (numeric(5,2)).
// Arredondar o total, não a fração separada, evita 00:60.
export function partesDuracao(value) {
  if (value == null || value === '' || !Number.isFinite(Number(value)) || Number(value) <= 0) return { horas: 0, minutos: 0 }
  const total = Math.round(Number(value) * 60)
  return { horas: Math.floor(total / 60), minutos: total % 60 }
}
export function horasDecimais(horas, minutos) {
  if (!Number.isInteger(horas) || horas < 0 || !Number.isInteger(minutos) || minutos < 0 || minutos > 59) return null
  const total = horas * 60 + minutos
  return total > 0 ? Math.round(total * 100 / 60) / 100 : null
}
export function duracaoCurta(value) {
  const { horas, minutos } = partesDuracao(value)
  if (!horas && !minutos) return null
  if (!horas) return `${minutos}min`
  return minutos ? `${horas}h${String(minutos).padStart(2, '0')}` : `${horas}h`
}
