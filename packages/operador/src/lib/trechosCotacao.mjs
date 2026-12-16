// As observações são preferências do cliente. Esta leitura é exclusivamente
// visual: não cria reserva, não muda preço e não confirma disponibilidade.
const PREFIXO = 'Ida e volta (mesmos passageiros, veículos e adicionais). Volta: '

function dataValida(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false
  const d = new Date(iso + 'T00:00:00Z')
  return Number.isFinite(+d) && d.toISOString().slice(0, 10) === iso
}

export function trechosSolicitados(q) {
  if (!q || q._kind === 'tour' || !(q.route_id || q.route_label)) return null
  const { origin_place_name: origem, destination_place_name: destino, service_date: dataIda, service_time } = q
  const horaIda = String(service_time || '').slice(0, 5)
  const horaValida = h => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(h)
  if (typeof origem !== 'string' || !origem.trim() || typeof destino !== 'string' || !destino.trim()
      || !dataValida(dataIda) || !horaValida(horaIda)) return null

  const inicio = PREFIXO + destino + ' → ' + origem + ', '
  const linhas = String(q.special_notes || '').split(/\r?\n/)
  // O pedido estruturado pela tela vem antes de qualquer observação livre.
  // Aceita também o prefixo usado quando a etiqueta foi salva em observações.
  const indice = /^(?:Rota da vitrine: .* · )?Veículos desejados: .+$/.test(linhas[0])
    ? (linhas[1]?.startsWith('Serviços adicionais: ') ? 2 : 1)
    : -1
  const linha = linhas[indice]
  if (!linha?.startsWith(inicio)) return null
  const partes = /^(\d{2})\/(\d{2})\/(\d{4}) às (\d{2}:\d{2}) \(Fortaleza\)\.$/.exec(linha.slice(inicio.length))
  if (!partes) return null
  const [, dia, mes, ano, horaVolta] = partes
  const dataVolta = ano + '-' + mes + '-' + dia
  if (!dataValida(dataVolta) || !horaValida(horaVolta) || dataVolta + horaVolta <= dataIda + horaIda) return null
  return {
    ida: { origem, destino, data: dataIda, hora: horaIda },
    volta: { origem: destino, destino: origem, data: dataVolta, hora: horaVolta },
    notas: linhas.filter((_, i) => i !== indice).join('\n'),
  }
}
