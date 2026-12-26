import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { chromium } from 'playwright'
import { criarConsultas, nomeCurto, resumir } from '../consulta.mjs'
import { portalSimulado } from './portal-simulado.mjs'

const TOKEN = 'chave-de-teste-com-mais-de-32-letras-ok', CPF = '52998224725'
const titulo = (ref, situacao, doc = CPF) => ({ doc, nome: 'CLIENTE DE TESTE', ref, valor: '41,50', situacao })
let nav; before(async () => { nav = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined }) }); after(() => nav.close())

// Roda as tarefas em ordem e devolve o que o robô respondeu e o que ele escreveu no registro.
async function cena(modo, tarefas) {
  const portal = await portalSimulado(modo), respostas = [], registro = [], fila = tarefas.map((t, i) => ({ id: 't' + i, docType: 'CPF', docNumber: CPF, ...t }))
  const api = createServer(async (q, r) => {
    let c = ''; for await (const x of q) c += x; r.setHeader('content-type', 'application/json')
    if (q.headers.authorization !== 'Bearer ' + TOKEN) { r.statusCode = 401; return r.end('{}') }
    if (q.url.endsWith('/proxima')) return r.end(JSON.stringify({ tarefa: fila.shift() || null }))
    respostas.push(JSON.parse(c)); r.end('{}')
  })
  await new Promise((ok) => api.listen(0, '127.0.0.1', ok))
  const robo = criarConsultas({ api: 'http://127.0.0.1:' + api.address().port, token: TOKEN, portal: portal.url, abrirNavegador: async () => nav, diz: (...x) => registro.push(x.join(' ')) })
  while (await robo.rodada()); await robo.fechar(); portal.fechar(); api.close()
  const e = portal.estado; assert.equal(e.cadastros, 0); assert.equal(e.geradas, 0)
  assert.doesNotMatch(registro.join('\n'), new RegExp(CPF + '|CLIENTE|9001'))
  return { respostas, registro, e }
}
const pdf = (r) => Buffer.from(r.pdf, 'base64').toString()

test('situação decide os botões e o nome sai curto', () => {
  const b = (situacao) => { const r = resumir(titulo('1', situacao)); return [r.paga, r.boleto, r.voucher] }
  assert.deepEqual(b('Aberto'), [false, true, false]); assert.deepEqual(b('Pago'), [true, false, true]); assert.deepEqual(b('Cancelado'), [false, false, false]); assert.deepEqual(b('Outra'), [false, false, false]); assert.deepEqual(b('Lançada'), [false, true, false])
  assert.equal(nomeCurto('  CLIENTE  DE TESTE '), 'CLIENTE T.'); assert.equal(nomeCurto('SO'), 'SO'); assert.equal(nomeCurto(''), '')
})
test('lista, boleto e voucher na mesma página, conferindo a situação atual', async () => {
  const { respostas: r, e } = await cena({ titulos: [titulo('900101', 'Pago'), titulo('900102', 'Aberto'), titulo('900103', 'Aberto', '11144477735')] }, [{ tipo: 'lista' }, { tipo: 'boleto', ref: '900102' }, { tipo: 'voucher', ref: '900101' }])
  assert.deepEqual(r[0].itens.map((i) => [i.ref, i.nome, i.valor, i.paga]), [['900102', 'CLIENTE T.', 4150, false], ['900101', 'CLIENTE T.', 4150, true]]); assert.ok(!JSON.stringify(r[0]).includes(CPF))
  assert.match(pdf(r[1]), /BOLETO-900102/); assert.match(pdf(r[2]), /VOUCHER-900101/); assert.ok(e.envios.every((x) => !/CONFIRMAR|GERAR O BOLETO/.test(x)))
})
test('documento sem taxa volta vazio; troca de documento na mesma página não mistura', async () => {
  const { respostas: r } = await cena({ titulos: [titulo('900101', 'Aberto')] }, [{ tipo: 'lista', docNumber: '39053344705' }, { tipo: 'lista' }, { tipo: 'lista', docNumber: '11144477735' }])
  assert.deepEqual(r.map((x) => x.itens.length), [0, 1, 0])
})
test('PDF pedido depois que a página fechou refaz a consulta; guia que sumiu avisa', async () => {
  const { respostas: r } = await cena({ titulos: [titulo('900101', 'Aberto')] }, [{ tipo: 'boleto', ref: '900101' }, { tipo: 'boleto', ref: '777' }])
  assert.match(pdf(r[0]), /BOLETO-900101/); assert.deepEqual(r[1], { erro: 'sumiu' })
})

test('nunca oferece nem baixa voucher sem confirmação de pagamento', async () => {
 const {respostas:r,e}=await cena({titulos:[titulo('900101','Lançada'),titulo('900102','Outra'),titulo('900103','Cancelada')]},[{tipo:'lista'},{tipo:'voucher',ref:'900101'},{tipo:'voucher',ref:'900102'},{tipo:'boleto',ref:'900103'}]);
 assert.deepEqual(r[0].itens.map(i=>[i.ref,i.boleto,i.voucher]),[['900103',false,false],['900102',false,false],['900101',true,false]]);
 assert.deepEqual(r.slice(1),[{erro:'sumiu'},{erro:'sumiu'},{erro:'sumiu'}]); assert.equal(e.geradas,0)
})

test('o PDF chega em aba nova, em quadro ou na própria página; endereço de fora é recusado e identificado', async () => {
  for (const entrega of ['aba', 'quadro', 'mesma']) { const { respostas: r } = await cena({ entrega, titulos: [titulo('900101', 'Lançada'), titulo('900102', 'Lançada')] }, [{ tipo: 'boleto', ref: '900102' }, { tipo: 'boleto', ref: '900101' }]); assert.match(pdf(r[0]), /BOLETO-900102/, entrega); assert.match(pdf(r[1]), /BOLETO-900101/, entrega) }
  const { respostas: r, registro } = await cena({ entrega: 'externo', titulos: [titulo('900101', 'Lançada')] }, [{ tipo: 'boleto', ref: '900101' }]); assert.deepEqual(r[0], { erro: 'semPdf' }); assert.match(registro.join(), /outro endereço exemplo\.invalid/)
})
