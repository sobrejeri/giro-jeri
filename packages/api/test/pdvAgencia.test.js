// PDV da agência: regras de venda, caixa e balanço (controle da agência, sem cobrança).
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { vendaSchema, despesaSchema, totalItens, codigoRecibo, periodo, resumo, esperadoNoCaixa, textoRecibo } from '../src/lib/pdv.js'
const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')

test('venda: itens obrigatórios, total calculado no servidor e sem campos extras', () => {
  assert.equal(vendaSchema.safeParse({ items: [], payment_method: 'pix' }).success, false)
  const v = vendaSchema.parse({ items: [{ name: 'Litoral Leste', qty: 3, unit_price: '150.5' }], payment_method: 'dinheiro' })
  assert.equal(totalItens(v.items), 451.5); assert.equal(v.status, 'paid')
  assert.equal(vendaSchema.safeParse({ items: [{ name: 'X', qty: 1, unit_price: 10 }], payment_method: 'pix', total: 1 }).success, false, 'total nunca vem do cliente')
  assert.equal(despesaSchema.safeParse({ description: 'Gasolina', total: 0, payment_method: 'pix' }).success, false)
  assert.match(codigoRecibo(() => 0), /^PDV-AAAAAA$/)
})

test('período no horário de Fortaleza e resumo do balanço', () => {
  assert.deepEqual(periodo('diario', '2026-12-22'), { inicio: '2026-12-22T04:00:00.000Z', fim: '2026-12-23T04:00:00.000Z' })
  assert.equal(periodo('semanal', '2026-12-24').inicio, '2026-12-21T04:00:00.000Z', 'semana começa na segunda')
  assert.equal(periodo('mensal', '2026-12-24').fim, '2027-01-01T04:00:00.000Z')
  const r = resumo([
    { kind: 'venda', total: 300, status: 'paid', payment_method: 'pix' },
    { kind: 'venda_livre', total: 50, status: 'paid', payment_method: 'dinheiro' },
    { kind: 'venda', total: 200, status: 'pending', payment_method: 'pix' },
    { kind: 'despesa', total: 80, status: 'paid', payment_method: 'dinheiro' },
    { kind: 'venda', total: 999, status: 'cancelled', payment_method: 'pix' },
  ])
  assert.deepEqual([r.vendas, r.gastos, r.balanco, r.a_receber, r.por_forma.pix], [350, 80, 270, 200, 300])
})

test('caixa: esperado = inicial + dinheiro recebido − dinheiro gasto, só do caixa', () => {
  const caixa = { id: 'c1', opening_amount: 100 }
  assert.equal(esperadoNoCaixa(caixa, [
    { caixa_id: 'c1', kind: 'venda', total: 50, status: 'paid', payment_method: 'dinheiro' },
    { caixa_id: 'c1', kind: 'despesa', total: 30, status: 'paid', payment_method: 'dinheiro' },
    { caixa_id: 'c1', kind: 'venda', total: 70, status: 'paid', payment_method: 'pix' },
    { caixa_id: 'c2', kind: 'venda', total: 500, status: 'paid', payment_method: 'dinheiro' },
    { caixa_id: 'c1', kind: 'venda', total: 40, status: 'pending', payment_method: 'dinheiro' },
  ]), 120)
})

test('recibo para WhatsApp e rotas só da própria agência', () => {
  const t = textoRecibo({ code: 'PDV-AB2345', created_at: '2026-12-22T15:00:00Z', customer_name: 'Cliente Teste', service_date: '2026-12-24',
    items: [{ name: 'Pôr do sol', qty: 2, unit_price: 80 }], total: 160, payment_method: 'pix', status: 'pending' }, 'Agência Exemplo')
  assert.match(t, /Recibo PDV-AB2345/); assert.match(t, /2x Pôr do sol — R\$ 160,00/); assert.match(t, /Pix \(a receber\)/); assert.match(t, /24\/12\/2026/)
  const r = ler('../src/routes/pdv.js')
  for (const tabela of ['pdv_movimentos', 'pdv_clientes', 'pdv_caixas']) assert.ok(r.includes(`from('${tabela}')`))
  assert.equal((r.match(/\.eq\('operator_id', req\.user\.id\)/g) || []).length >= 9, true, 'toda consulta filtra pela agência logada')
  const op = ler('../src/routes/operator.js')
  assert.ok(op.indexOf("router.use('/pdv', pdvRouter)") > op.indexOf('router.use(authenticate, requireOperator)'))
})

test('PDV no celular: carrosséis por categoria, toque não soma pessoa sem querer, topo estilo banco', () => {
  const v = ler('../../operador/src/pages/PdvVender.jsx')
  assert.match(v, /c\.some\(i => i\.service_id === s\.id\) \? c :/, 'segundo toque no cartão não soma pessoa')
  assert.match(v, /grupos\.map\(\(\[nome, itens\]\)/)
  assert.match(v, /Falta informar valor/)
  assert.match(ler('../../operador/src/components/pdv/comum.jsx'), /export function TopoPdv/)
  assert.match(ler('../src/routes/pdv.js'), /categoria: c\?\.name \|\| 'Outros passeios'/)
})

test('Operações no celular: semana como seletor e resumo no cartão escuro', () => {
  const a = ler('../../operador/src/components/AgendaOperacao.jsx')
  assert.match(a, /window\.innerWidth < 1024 \/\/ celular: começa na semana/)
  assert.match(a, /<SeletorSemana /)
  const sel = ler('../../operador/src/components/SeletorSemana.jsx')
  assert.match(sel, /snap-x snap-mandatory overflow-x-auto/, 'arrastar anda dia por dia, com encaixe em cada dia')
  assert.match(sel, /getBoundingClientRect\(\)\.left - a\.getBoundingClientRect\(\)\.left/, 'passo exato (offsetLeft arredondava)')
  assert.match(sel, /trocarMes\(1\)/)
  const adm = ler('../../admin/src/components/AgendaReservas.jsx')
  assert.match(adm, /import SeletorSemana from '\.\.\/\.\.\/\.\.\/operador\/src\/components\/SeletorSemana\.jsx'/, 'Admin usa o mesmo seletor')
  assert.match(ler('../../admin/tailwind.config.js'), /SeletorSemana\.jsx/)
  assert.match(ler('../../operador/src/components/ResumoHoje.jsx'), /rounded-3xl bg-\[#121214\]/)
})

test('Serviços numa tela só e painel Empresa do admin dentro do menu', () => {
  const sv = ler('../../operador/src/components/catalogo/ServicosTuriva.jsx')
  assert.match(sv, /api\.setPreference\(tipo, id, ligar\)/)
  assert.match(sv, /mut\.mutate\(\{ tipo: 'transfer'/, "rota usa entity_type 'transfer' (o banco recusa outro)")
  const app = ler('../../operador/src/App.jsx')
  for (const s of ['veiculos', 'passeios', 'rotas']) assert.match(app, new RegExp(`path="${s}"\\s+element=\\{<Navigate to="/servicos#${s}"`), 'links antigos continuam funcionando')
  assert.match(app, /path="empresa-painel" element=\{<Empresa embutido \/>\}/)
  const emp = ler('../../operador/src/pages/Empresa.jsx')
  assert.match(emp, /\(b\.is_active === true\) - \(a\.is_active === true\)/, 'abre a primeira empresa ativa')
  assert.match(emp, /optgroup label="Inativas"/)
  assert.match(ler('../../operador/src/components/layout/Sidebar.jsx'), /label: 'Painel da empresa'/)
})

test('caixa: dinheiro só com caixa aberto; lembrete 1x por dia após o login', async () => {
  const { precisaDeCaixa } = await import('../src/routes/pdv.js')
  assert.equal(precisaDeCaixa({ payment_method: 'dinheiro', status: 'paid' }), true)
  assert.equal(precisaDeCaixa({ payment_method: 'dinheiro', status: 'pending' }), false, 'a receber não passa pela gaveta')
  assert.equal(precisaDeCaixa({ payment_method: 'pix', status: 'paid' }), false)
  const r = ler('../src/routes/pdv.js')
  assert.match(r, /if \(!caixa\) return res\.status\(409\)\.json\(\{ error: MSG_CAIXA/, 'lançamento só com o caixa aberto')
  const c = ler('../../operador/src/components/pdv/comum.jsx')
  assert.match(c, /localStorage\.getItem\('pdv_lembrete_caixa'\) === hoje/)
  assert.match(c, /textoPular="Agora não"/)
  assert.match(ler('../../operador/src/components/layout/Layout.jsx'), /user\?\.user_type === 'operator' && user\?\.operator_segment !== 'parking'/)
  assert.match(ler('../../operador/src/pages/PdvVender.jsx'), /\|\| travado \|\|/)
})

test('veículos: a agência escolhe dentro do que a administração liberou', async () => {
  const { decidirVeiculoAgencia } = await import('../src/routes/operator.js')
  // comum, sem linha = opera → desligar grava marca da agência
  assert.deepEqual(decidirVeiculoAgencia({ ligar: false, restrito: false, pref: null }), { acao: 'gravar', linha: { is_active: false, notes: '__agencia' } })
  // desligado pela agência → pode religar
  assert.deepEqual(decidirVeiculoAgencia({ ligar: true, restrito: false, pref: { is_active: false, notes: '__agencia' } }), { acao: 'gravar', linha: { is_active: true, notes: null } })
  // bloqueado pelo admin → agência não religa
  assert.equal(decidirVeiculoAgencia({ ligar: true, restrito: false, pref: { is_active: false, notes: null } }).acao, 'negar')
  // restrito sem liberação → não liga
  assert.equal(decidirVeiculoAgencia({ ligar: true, restrito: true, pref: null }).acao, 'negar')
  // restrito liberado → desligar lembra a liberação e religar restaura
  assert.deepEqual(decidirVeiculoAgencia({ ligar: false, restrito: true, pref: { is_active: true, notes: null } }).linha, { is_active: false, notes: '__agencia:lib' })
  assert.equal(decidirVeiculoAgencia({ ligar: true, restrito: true, pref: { is_active: false, notes: '__agencia:lib' } }).linha.is_active, true)
  assert.match(ler('../../operador/src/lib/regraServicos.js'), /v\.requires_opt_in \? pref\.get\('vehicle:' \+ v\.id\)\?\.is_active === true/)
})

test('Financeiro e repasses no estilo app de banco', () => {
  const f = ler('../../operador/src/pages/Financeiro.jsx')
  assert.match(f, /rounded-3xl bg-\[#121214\]/)
  // A agência comum continua com a lista por motorista; a cooperativa vê por pessoa.
  assert.match(f, /'motoristas', 'Repasses', coop \? 'o que cada pessoa fez' : 'motoristas e executores'/)
  assert.match(f, /coop \? <RepassesCooperativa \/> : <RepassesMotoristas \/>/)
  assert.match(ler('../../operador/src/components/RepassesMotoristas.jsx'), /A pagar a motoristas e executores/)
})

test('Operações: novas solicitações em carrossel no topo, com aceite direto', () => {
  const n = ler('../../operador/src/components/NovasSolicitacoes.jsx')
  assert.match(n, /leg \? api\.acceptLeg\(b\.leg_id\) : api\.acceptBooking\(b\.id\)/)
  assert.match(n, /setSaindo\(\(s\) => new Set\(s\)\.add\(c\.id\)\)/, 'aceita some do carrossel na hora')
  assert.match(ler('../../operador/src/pages/Dashboard.jsx'), /<NovasSolicitacoes onAbrirNovas=/)
})

test('Publicações do operador no mesmo modelo do Admin (perfil + grade)', () => {
  const p = ler('../../operador/src/pages/Publicacoes.jsx')
  assert.match(p, /numeros = \[\[posts\.length, 'publicações'\], \[hl\.length, 'destaques'\]/)
  assert.match(p, /<PublicarFeed meId=\{user\?\.id\} soFormulario onPublicado=/)
  assert.match(p, /<StoriesOperador acao=\{acao\} \/>/)
})

test('lançamento completo: serviço, veículo, executor, repasse e OS', async () => {
  const { vendaLivreSchema, resumo, textoOS } = await import('../src/lib/pdv.js')
  const ok = vendaLivreSchema.safeParse({ description: 'Litoral Leste', total: 600, payment_method: 'pix',
    detalhes: { veiculo: 'Buggy 01', data_hora: '2026-12-24T08:00', executor: { nome: 'Motorista Teste', telefone: '(88) 99999-0003', pix: 'chave@exemplo.test' }, repasse: { valor: 200, pago: false } } })
  assert.equal(ok.success, true); assert.equal(ok.data.detalhes.executor.telefone, '88999990003')
  assert.equal(vendaLivreSchema.safeParse({ description: 'X', total: 100, payment_method: 'pix', detalhes: { repasse: { valor: 150 } } }).success, false, 'repasse maior que a venda')
  const r = resumo([{ kind: 'venda_livre', total: 600, status: 'paid', payment_method: 'pix', detalhes: { repasse: { valor: 200, pago: true } } }])
  assert.deepEqual([r.vendas, r.repasses, r.liquido], [600, 200, 400])
  const mov = { code: 'PDV-AB2345', description: 'Litoral Leste', total: 600, payment_method: 'pix', status: 'paid', customer_name: 'Cliente Teste', customer_phone: '88999990002', detalhes: ok.data.detalhes }
  const ex = textoOS(mov, 'Agência Exemplo', 'executor'), cli = textoOS(mov, 'Agência Exemplo', 'cliente')
  assert.match(ex, /Repasse: R\$ 200,00 · a pagar/); assert.match(ex, /Chave Pix: chave@exemplo\.test/); assert.match(ex, /24\/12\/2026 às 08:00/)
  assert.doesNotMatch(cli, /Repasse|Chave Pix/, 'cliente não vê o repasse'); assert.match(cli, /Valor: R\$ 600,00/)
  assert.match(ler('../src/routes/pdv.js'), /router\.get\('\/opcoes'/)
})

test('campos de valor do PDV no formato R$ 0,00', () => {
  const c = ler('../../operador/src/components/pdv/comum.jsx')
  assert.match(c, /export const mascaraDinheiro/)
  assert.match(c, /setValor\(mascaraDinheiro\(e\.target\.value\)\)/, 'abrir/fechar caixa')
  assert.match(c, /set\('repasse', mascaraDinheiro/)
  assert.match(ler('../../operador/src/pages/PdvVender.jsx'), /preco\(i\.key, mascaraDinheiro/)
})

test('celular: puxar da borda abre o menu e o menu não empilha telas no histórico', () => {
  const l = ler('../../operador/src/components/layout/Layout.jsx')
  assert.match(l, /if \(!navOpen && c\.x <= 40 && dx > 60\) setNavOpen\(true\)/)
  assert.match(l, /else if \(navOpen && dx < -60\) setNavOpen\(false\)/)
  assert.match(ler('../../operador/src/components/layout/Sidebar.jsx'), /\n\s+replace \/\* telas do menu/)
})

test('cesta: veículo, executor e repasse por serviço; CPF do cliente na OS', async () => {
  const { vendaSchema, cpfValido, textoOS, executoresDe, resumo } = await import('../src/lib/pdv.js')
  assert.equal(cpfValido('529.982.247-25'), true); assert.equal(cpfValido('111.111.111-11'), false); assert.equal(cpfValido('529.982.247-24'), false)
  const v = vendaSchema.parse({ payment_method: 'pix', service_date: '2026-12-24', detalhes: { horario: '08:00', embarque: 'Pousada Exemplo', cliente_cpf: '529.982.247-25' },
    items: [{ name: 'Litoral Leste', qty: 2, unit_price: 150, veiculo: 'Buggy 01', executor: { nome: 'Motorista Teste', telefone: '88999990003', pix: 'chave@exemplo.test' }, repasse: { valor: 100, pago: true } },
            { name: 'Pôr do sol', qty: 2, unit_price: 80, executor: { nome: 'Guia Teste' }, repasse: { valor: 40 } }] })
  assert.equal(vendaSchema.safeParse({ payment_method: 'pix', items: [{ name: 'X', qty: 1, unit_price: 50, repasse: { valor: 60 } }] }).success, false)
  assert.equal(vendaSchema.safeParse({ payment_method: 'pix', items: [{ name: 'X', qty: 1, unit_price: 50 }], detalhes: { cliente_cpf: '123' } }).success, false)
  const mov = { code: 'PDV-AB2345', items: v.items, total: 460, payment_method: 'pix', status: 'paid', service_date: '2026-12-24', customer_name: 'Cliente Teste', detalhes: v.detalhes }
  const ex = textoOS(mov, 'Agência', 'executor', 'Motorista Teste'), cli = textoOS(mov, 'Agência', 'cliente')
  assert.match(ex, /Litoral Leste/); assert.doesNotMatch(ex, /Pôr do sol/, 'cada executor vê só o serviço dele'); assert.match(ex, /Repasse: R\$ 100,00 · PAGO/); assert.doesNotMatch(ex, /CPF/)
  assert.match(cli, /CPF: 529\.982\.247-25/); assert.doesNotMatch(cli, /Repasse|Chave Pix/); assert.match(cli, /24\/12\/2026 às 08:00/)
  assert.equal(executoresDe(mov).length, 2)
  const r = resumo([{ kind: 'venda', total: 460, status: 'paid', payment_method: 'pix', items: v.items }])
  assert.deepEqual([r.repasses, r.repasses_pendentes, r.liquido], [100, 40, 320])
})

test('OS com mais de um passageiro: nome e CPF de cada um', async () => {
  const { vendaSchema, textoOS } = await import('../src/lib/pdv.js')
  const v = vendaSchema.parse({ payment_method: 'pix', items: [{ name: 'Litoral Leste', qty: 3, unit_price: 100 }],
    detalhes: { cliente_cpf: '529.982.247-25', passageiros: [{ nome: 'Passageira Dois', cpf: '111.444.777-35' }, { nome: 'Passageiro Três' }] } })
  assert.equal(vendaSchema.safeParse({ payment_method: 'pix', items: [{ name: 'X', qty: 1, unit_price: 10 }], detalhes: { passageiros: [{ nome: 'Fulano', cpf: '123.456.789-00' }] } }).success, false)
  const mov = { code: 'PDV-1', items: v.items, total: 300, payment_method: 'pix', status: 'paid', customer_name: 'Cliente Teste', detalhes: v.detalhes }
  const cli = textoOS(mov, 'Agência', 'cliente'), ex = textoOS(mov, 'Agência', 'executor')
  assert.match(cli, /Passageiros \(3\):/); assert.match(cli, /2\. Passageira Dois · CPF 111\.444\.777-35/); assert.match(cli, /3\. Passageiro Três/)
  assert.match(ex, /2\. Passageira Dois/); assert.doesNotMatch(ex, /CPF/, 'executor vê só os nomes')
})


test('OS separa executores homônimos e sem nome; não mistura chaves Pix ou repasses', async () => {
  const { textoOS, executoresDe } = await import('../src/lib/pdv.js')
  const mov = { code:'PDV-TESTE', items:[
    { name:'Ida', executor:{ nome:'Motorista Teste', telefone:'88000000001', pix:'teste-A' }, repasse:{ valor:100 } },
    { name:'Volta', executor:{ nome:'Motorista Teste', telefone:'88000000002', pix:'teste-B' }, repasse:{ valor:200 } },
    { name:'Passeio', executor:{ telefone:'88000000003', pix:'teste-C' }, repasse:{ valor:300 } },
    { name:'Retorno', executor:{ nome:'Motorista Teste', telefone:'88000000001', pix:'teste-A' }, repasse:{ valor:400 } },
  ] }
  const grupos = executoresDe(mov)
  assert.equal(grupos.length,3)
  const [a,b,c] = grupos.map(e => textoOS(mov,'Agência','executor',e.indices))
  assert.match(a,/Ida/); assert.match(a,/Retorno/); assert.doesNotMatch(a,/Volta|Passeio|teste-B|teste-C/)
  assert.match(b,/Volta/); assert.doesNotMatch(b,/Ida|Retorno|Passeio|teste-A|teste-C/)
  assert.match(c,/Passeio/); assert.doesNotMatch(c,/Ida|Retorno|Volta|teste-A|teste-B/)
})

test('Caixa: Vender e Extrato numa tela só; o extrato não lança', () => {
  const app = ler('../../operador/src/App.jsx')
  assert.match(app, /path="caixa"\s+element=\{<PdvCaixa \/>\}/)
  assert.match(app, /path="vender"\s+element=\{<Navigate to="\/caixa" replace \/>\}/)
  assert.match(app, /path="balanco"\s+element=\{<Navigate to="\/caixa\?aba=extrato" replace \/>\}/)
  const b = ler('../../operador/src/pages/PdvBalanco.jsx')
  assert.doesNotMatch(b, /Criar um movimento/)
  assert.match(ler('../../operador/src/components/layout/Sidebar.jsx'), /label: 'Caixa'/)
})

test('formulários do PDV em etapas: uma aberta por vez, lápis reabre, botão final só no fim', () => {
  const c = ler('../../operador/src/components/pdv/comum.jsx')
  assert.match(c, /export function useEtapas\(ultima, jaFeito = false\)/)
  assert.match(c, /aria-label=\{feita \? 'Editar ' \+ titulo : titulo\}/)
  assert.match(c, /Preencha as etapas para concluir/)
  assert.match(ler('../../operador/src/pages/PdvVender.jsx'), /pronto=\{et\.concluiu\}/)
})

test('cesta e lançamento: veículo, executor e repasse obrigatórios', () => {
  const v = ler('../../operador/src/pages/PdvVender.jsx')
  assert.match(v, /function faltaOS\(i\)/)
  assert.match(v, /disabled=\{!cesta\.length \|\| travaCesta\}/)
  assert.match(v, /cesta\.some\(i => faltaOS\(i\)\.length > 0\)/)
  assert.match(ler('../../operador/src/components/pdv/comum.jsx'), /!\(f\.veiculo \|\| f\.opcional\) \|\| !f\.exNome\.trim\(\) \|\| !f\.repasse\.trim\(\)/)
})

test('caixa fecha sozinho às 00:59 (Fortaleza) se ficou aberto', async () => {
  const { ultimoCorte, precisaFecharAuto } = await import('../src/lib/pdv.js')
  // 23/12 02:00 em Fortaleza (05:00Z): corte mais recente = 23/12 00:59 (03:59Z)
  assert.equal(ultimoCorte(new Date('2026-12-23T05:00:00Z')).toISOString(), '2026-12-23T03:59:00.000Z')
  // 22/12 23:00 em Fortaleza (23/12 02:00Z): corte = 22/12 00:59
  assert.equal(ultimoCorte(new Date('2026-12-23T02:00:00Z')).toISOString(), '2026-12-22T03:59:00.000Z')
  const aberto = { opened_at: '2026-12-22T12:00:00Z', closed_at: null }
  assert.equal(precisaFecharAuto(aberto, new Date('2026-12-23T03:58:00Z')), false, 'ainda antes das 00:59')
  assert.equal(precisaFecharAuto(aberto, new Date('2026-12-23T04:00:00Z')), true, 'passou das 00:59')
  assert.equal(precisaFecharAuto({ opened_at: '2026-12-23T04:30:00Z', closed_at: null }, new Date('2026-12-23T12:00:00Z')), false, 'aberto depois do corte')
  const r = ler('../src/routes/pdv.js')
  assert.match(r, /if \(precisaFecharAuto\(data\)\) \{ await fecharCaixaAutomatico\(data\); return null; \}/)
  assert.match(r, /counted_amount: null,/)
  assert.match(ler('../src/index.js'), /fecharCaixasVencidos\(\)/)
})

test('turno de 01:00 às 00:59: extrato, resumo e relatório por turno', async () => {
  const { periodo, diaDoTurno } = await import('../src/lib/pdv.js')
  assert.deepEqual(periodo('diario', '2026-12-22'), { inicio: '2026-12-22T04:00:00.000Z', fim: '2026-12-23T04:00:00.000Z' })
  // 00:30 do dia 23 em Fortaleza (03:30Z) ainda é o turno do dia 22
  assert.equal(diaDoTurno(new Date('2026-12-23T03:30:00Z')), '2026-12-22')
  assert.equal(diaDoTurno(new Date('2026-12-23T04:01:00Z')), '2026-12-23')
  const r = ler('../src/routes/pdv.js')
  assert.match(r, /\.eq\('caixa_id', req\.query\.caixa_id\)/)
  const b = ler('../../operador/src/pages/PdvBalanco.jsx')
  const t = ler('../../operador/src/components/pdv/Turno.jsx')
  assert.match(b, /\['turnos', 'Turnos'\]/); assert.match(b, /import Turno, /); assert.match(t, /function Turno\(/)
  // A lista mostra só o básico; o relatório inteiro aparece ao tocar no turno.
  const turno = t.slice(t.indexOf('function Turno('), t.indexOf('function ContagemModal(')), [resumido, completo] = turno.split('{aberto && <div')
  assert.match(resumido, /useState\(false\)/); assert.match(resumido, /aria-expanded=\{aberto\}/); assert.match(resumido, /selo\[0\]/); assert.match(resumido, /Líquido/); assert.match(resumido, /Vendas/)
  for (const x of ['Despesas', 'Repasses pagos', 'Gaveta: troco inicial', 'Gaveta: contado', 'Informar contagem da gaveta', 'Lançamentos', 'por_forma']) { assert.ok(completo.includes(x), x); assert.ok(!resumido.slice(resumido.indexOf('return <li')).includes(x), x) }
  assert.match(ler('../../operador/src/components/pdv/comum.jsx'), /const r = \(caixa \? caixa\.resumo : mov\?\.resumo\) \|\| \{\}/)
})
