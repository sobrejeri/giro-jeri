// Roteiro de um passeio sob cotação escolhido na vitrine.
// O turista não edita a rota nesta tela: respeitamos o que está no cadastro.
// Sem local de embarque cadastrado, quem informa de onde sai é o cliente; sem
// paradas cadastradas, não inventamos nenhuma.
import { embarquesDe } from './embarqueFixo.js'
import { escolherEmbarque } from '../../../api/src/lib/embarque.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Passeio pedido sob cotação: sai do local de embarque do cadastro ou, sem ele,
// de onde o cliente está (`partida`: { nome, lat, lon }).
export const precisaDePartida = (passeio) => !!passeio?.id && !embarquesDe(passeio).length
export function roteiroDoPasseio(passeio, partida) {
  if (!passeio?.id) return null
  const dele = String(partida?.nome || '').trim()
  const locais = embarquesDe(passeio)
  // Com mais de um local no cadastro, `partida` é o que o cliente escolheu entre eles.
  const saida = locais.length ? escolherEmbarque(locais, dele) : (dele.length >= 2 ? { nome: dele, lat: partida.lat ?? null, lon: partida.lon ?? null } : null)
  if (!saida) return null
  return {
    origin_place_name: saida.nome.slice(0, 300),
    ...(saida.lat != null && saida.lon != null ? { origin_latitude: saida.lat, origin_longitude: saida.lon } : {}),
    stops: (Array.isArray(passeio.quote_stops) ? passeio.quote_stops : [])
      .filter((p) => p && typeof p.name === 'string' && p.name.trim())
      .slice(0, 20)
      .map((p) => ({
        name: p.name.trim().slice(0, 300),
        lat: null,
        lng: null,
        ...(typeof p.stop_id === 'string' && UUID.test(p.stop_id) ? { stop_id: p.stop_id } : { outro: true }),
      })),
  }
}
