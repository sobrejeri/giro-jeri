// Regra única do que está ligado na agência. Sem linha nas preferências = ligado,
// igual ao servidor (services/lojaPedidos.js, foraDaLoja).
export function servicosLigados({ passeios, rotas, veiculos, prefs, soFixos, modais }) {
  const pref = new Map((prefs || []).map((p) => [p.entity_type + ':' + p.entity_id, p]))
  // Pausado pela administração ou criado por outra agência: não é desta tela.
  const daTuriva = (l) => (l || []).filter((x) => x.is_active !== false && !x.owner_operator_id)
  // Plano Essencial trabalha só com valor fixo.
  const bloqueado = (x) => !!soFixos && x.quote_only === true
  const ligado = (tipo, x) => !bloqueado(x) && pref.get(tipo + ':' + x.id)?.is_active !== false
  // Mesma regra do roteamento: veículo restrito (ex.: helicóptero) só com liberação explícita.
  const opera = (v) => (v.requires_opt_in ? pref.get('vehicle:' + v.id)?.is_active === true : pref.get('vehicle:' + v.id)?.is_active !== false)
  // Veículo desligado pela própria agência (pode religar) × bloqueado pela administração.
  const daAgencia = (v) => (pref.get('vehicle:' + v.id)?.notes === (v.requires_opt_in?'__agencia:lib':'__agencia') || (!v.requires_opt_in && pref.get('vehicle:' + v.id)?.notes === '__agencia:lib'))
  const desligados = new Set((modais||[]).filter(m=>pref.get('modal:'+m.id)?.is_active===false).map(m=>m.slug))
  const modalLigado = x=>!desligados.has(x.modal||x.categories?.modal||x.transfers?.modal||x.transfer?.modal)
  const listas = { passeios: daTuriva(passeios).filter(modalLigado), rotas: daTuriva(rotas).filter(modalLigado), veiculos: daTuriva(veiculos) }
  // Veículo de modalidade desligada não entra em pedido nenhum: fora da conta.
  const daFrota = listas.veiculos.filter((v) => v.is_transport === false || modalLigado(v))
  const conta = (l, fn) => [l.filter(fn).length, l.length]
  return { ...listas, preferencias: prefs || [], ligado, bloqueado, opera, daAgencia, contagem: {
    passeios: conta(listas.passeios, (t) => ligado('tour', t)), rotas: conta(listas.rotas, (r) => ligado('transfer', r)), veiculos: conta(daFrota, opera) } }
}
