// Regra única do que está ligado na agência, igual à do servidor (services/escolhas.js
// e foraDaLoja, em services/lojaPedidos.js). Sem linha nas preferências = ligado: para
// a agência nova, o servidor já manda como desligado o que ela ainda não escolheu.
// `proprios`: veículos que a agência criou e a Turiva aprovou (GET /operator/catalogo).
// `comPreco`: serviços sob cotação em que a agência já pôs o preço dela (tela Preços).
export function servicosLigados({ passeios, rotas, veiculos, prefs, soFixos, modais, proprios, comPreco }) {
  const pref = new Map((prefs || []).map((p) => [p.entity_type + ':' + p.entity_id, p]))
  // Pausado pela administração ou criado por outra agência: não é desta tela.
  const daTuriva = (l) => (l || []).filter((x) => x.is_active !== false && !x.owner_operator_id)
  // Plano Essencial trabalha só com valor fixo: o da Turiva ou o que ela definiu.
  const bloqueado = (x) => !!soFixos && x.quote_only === true && !comPreco?.(x.id)
  const escolhido = (tipo, x) => pref.get(tipo + ':' + x.id)?.is_active !== false
  const ligado = (tipo, x) => !bloqueado(x) && pref.get(tipo + ':' + x.id)?.is_active !== false
  // Mesma regra do roteamento: veículo restrito (ex.: helicóptero) só com liberação explícita.
  const opera = (v) => (v.requires_opt_in ? pref.get('vehicle:' + v.id)?.is_active === true : pref.get('vehicle:' + v.id)?.is_active !== false)
  // Veículo desligado pela própria agência (pode religar) × bloqueado pela administração.
  const daAgencia = (v) => (pref.get('vehicle:' + v.id)?.notes === (v.requires_opt_in?'__agencia:lib':'__agencia') || (!v.requires_opt_in && pref.get('vehicle:' + v.id)?.notes === '__agencia:lib'))
  // `liberado: false`: modalidade exclusiva (helicóptero) que depende da Turiva.
  const desligados = new Set((modais||[]).filter(m=>m.liberado===false||pref.get('modal:'+m.id)?.is_active===false).map(m=>m.slug))
  const modalLigado = x=>!desligados.has(x.modal||x.categories?.modal||x.transfers?.modal||x.transfer?.modal)
  // Só o que a frota marcada faz: `veiculo_ids` são os veículos que servem ao serviço.
  const semUso = new Set(daTuriva(veiculos).filter((v) => !opera(v) || !modalLigado(v)).map((v) => v.id))
  const semVeiculo = (x) => !!x.veiculo_ids?.length && x.veiculo_ids.every((id) => semUso.has(id))
  const doMeio = { passeios: daTuriva(passeios).filter(modalLigado), rotas: daTuriva(rotas).filter(modalLigado) }
  const foraDaFrota = { passeios: doMeio.passeios.filter(semVeiculo), rotas: doMeio.rotas.filter(semVeiculo) }
  const listas = { passeios: doMeio.passeios.filter((x) => !semVeiculo(x)), rotas: doMeio.rotas.filter((x) => !semVeiculo(x)), veiculos: daTuriva(veiculos) }
  // Veículo de modalidade desligada não entra em pedido nenhum: fora da conta.
  const daFrota = listas.veiculos.filter((v) => v.is_transport === false || modalLigado(v))
  // Tem com o que trabalhar: pelo menos um veículo (não basta serviço opcional).
  const temFrota = daFrota.some((v) => v.is_transport !== false && opera(v)) || (proprios || []).some((v) => !v.opcional && modalLigado(v))
  const conta = (l, fn) => [l.filter(fn).length, l.length]
  return { ...listas, preferencias: prefs || [], ligado, escolhido, bloqueado, opera, daAgencia, modalLigado, foraDaFrota, temFrota, contagem: {
    passeios: conta(listas.passeios, (t) => ligado('tour', t)), rotas: conta(listas.rotas, (r) => ligado('transfer', r)), veiculos: conta(daFrota, opera) } }
}
