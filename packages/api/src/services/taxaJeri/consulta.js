import { randomUUID } from 'node:crypto'
import { validCPF } from './validation.mjs'

// Busca de taxas por documento, lida na hora no portal da Prefeitura pelo robô.
// Nada vai para o banco: o pedido vive na memória só enquanto a tela espera a resposta.
export function consultaLigada(env = process.env) {
  return env.TAXA_JERI_HOMOLOGACAO === 'true' && String(env.ROBO_TAXA_TOKEN || '').length >= 32
}

export function lerDocumento(corpo) {
  if (corpo?.docType === 'PASSAPORTE') {
    const n = String(corpo.docNumber || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
    return /^[A-Z0-9]{5,20}$/.test(n) ? { docType: 'PASSAPORTE', docNumber: n } : { codigo: 'documento', error: 'Confira o número do passaporte.' }
  }
  const n = String(corpo?.docNumber || '').replace(/\D/g, '')
  return n.length === 11 && validCPF(n) ? { docType: 'CPF', docNumber: n } : { codigo: 'documento', error: 'Confira o CPF: esse número não é válido.' }
}

const texto = (x, n) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
export const limparItens = (itens) => (Array.isArray(itens) ? itens : []).slice(0, 100).map((i) => ({
  ref: texto(i?.ref, 12).replace(/\D/g, ''), nome: texto(i?.nome, 40), valor: Number.isInteger(i?.valor) ? i.valor : null,
  situacao: texto(i?.situacao, 40), paga: i?.paga === true, boleto: i?.boleto === true, voucher: i?.voucher === true,
})).filter((i) => i.ref)

const falha = (codigo) => Object.assign(new Error(codigo), { codigo })

// Fila em memória entre a tela e o robô. `pedir` espera a resposta; `proxima` espera um pedido.
export function criarFila({ now = () => Date.now(), prazo = 70_000, folga = 15_000, porPessoa = 30, janela = 600_000, maximo = 8 } = {}) {
  const pedidos = new Map(), usos = new Map(), livres = []
  let visto = 0
  const passar = () => {
    for (const p of pedidos.values()) {
      if (!livres.length) return
      if (!p.comRobo) { p.comRobo = true; livres.shift()(p.tarefa) }
    }
  }
  const tirar = (id) => { const p = pedidos.get(id); if (p) { clearTimeout(p.relogio); clearTimeout(p.semRobo); pedidos.delete(id) } return p }
  const ocupado = () => [...pedidos.values()].some((p) => p.comRobo)
  // Ligado: na linha, trabalhando ou visto há poucos segundos (o intervalo entre duas perguntas).
  const ligado = () => livres.length > 0 || ocupado() || now() - visto < folga
  return {
    ligado,
    tamanho: () => pedidos.size,
    // Devolve { resposta, desistir }: se a tela fechar, o pedido sai da fila.
    pedir(dono, tarefa) {
      if (!ligado()) throw falha('desligado')
      if ([...pedidos.values()].some((p) => p.dono === dono)) throw falha('andamento')
      if (pedidos.size >= maximo) throw falha('cheia')
      for (const [d, lista] of usos) { const r = lista.filter((t) => now() - t < janela); r.length ? usos.set(d, r) : usos.delete(d) }
      const feitos = usos.get(dono) || []
      if (feitos.length >= porPessoa) throw falha('limite')
      usos.set(dono, [...feitos, now()])
      const id = randomUUID()
      const resposta = new Promise((ok, erro) => {
        pedidos.set(id, { dono, ok, erro, comRobo: false, tarefa: { id, ...tarefa }, relogio: setTimeout(() => { if (tirar(id)) erro(falha('demorou')) }, prazo),
          // Ninguém pegou o pedido: o robô caiu. Avisa logo, em vez de segurar a tela até o prazo.
          semRobo: setTimeout(() => { if (!ocupado() && tirar(id)) erro(falha('desligado')) }, folga) })
      })
      passar()
      return { resposta, desistir: () => tirar(id)?.erro(falha('desistiu')) }
    },
    // O robô fica na linha até aparecer um pedido; sem nenhum, volta a perguntar.
    proxima(espera = 25_000, aoSair = () => {}) {
      visto = now()
      return new Promise((ok) => {
        let fim
        const entregar = (t) => { clearTimeout(fim); ok(t) }
        const sair = () => { const i = livres.indexOf(entregar); if (i >= 0) livres.splice(i, 1); entregar(null) }
        fim = setTimeout(() => { visto = now(); sair() }, espera)
        aoSair(() => { if (livres.includes(entregar)) { visto = 0; sair() } }) // a ligação caiu com o robô esperando
        livres.push(entregar); passar()
      })
    },
    responder(id, erro, valor) {
      visto = now()
      const p = tirar(id); if (!p) return false
      erro ? p.erro(falha(erro)) : p.ok(valor)
      return true
    },
  }
}
