import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { PERFIS_PWA, aceitaPerfilPwa, chavesDoPwa, enderecoPwa, perfilDaConta } from '../../operador/src/lib/pwaPerfil.js'
const ler = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8')
const agencia = { user_type: 'operator' }, vendedor = { user_type: 'seller', vendedor: {} }, motorista = { user_type: 'seller', vendedor: { motorista: 'Motorista' } }, guia = { user_type: 'seller', vendedor: { motorista: 'Guia' } }, admin = { user_type: 'admin' }
test('PWA dedicado exige o perfil certo; legado mantém o login de todos', () => {
  for (const [perfil,user] of [['agencia',agencia],['vendas',vendedor],['motorista',motorista],['motorista',guia]]) {
    assert.equal(perfilDaConta(user),perfil)
    for (const p of Object.keys(PERFIS_PWA)) assert.equal(aceitaPerfilPwa(user,p),perfil===p)
    assert.equal(aceitaPerfilPwa(user,''),true)
  }
  for (const p of Object.keys(PERFIS_PWA)) { assert.equal(aceitaPerfilPwa(admin,p),false); assert.equal(aceitaPerfilPwa({},p),false) }
  assert.match(ler('../../operador/src/lib/api.js'), /api\/auth\/me.*Authorization: `Bearer \$\{data\.token\}`/)
  assert.match(ler('../../operador/src/pages/Login.jsx'), /const user = await validarEntradaPwa\(data\)/)
  assert.match(ler('../../operador/src/App.jsx'), /identidadePwa && !aceitaPerfilPwa\(user\)/)
})
test('cada aplicativo tem suas chaves; o site de clientes e o painel legado não mudam', () => {
  const todos = ['', ...Object.keys(PERFIS_PWA)].flatMap(p => Object.values(chavesDoPwa(p)))
  assert.equal(new Set(todos).size, todos.length)
  assert.deepEqual(chavesDoPwa(''), {token:'giro_coop_token',refresh:'giro_coop_refresh',user:'giro_coop_user'})
  for (const p of [...Object.keys(PERFIS_PWA),'admin','operador']) {
    assert.equal(enderecoPwa(p,'/operador/'), `/${p}/`)
    assert.equal(enderecoPwa(p,'/giro-jeri/agencia/'), `/giro-jeri/${p}/`)
  }
  assert.equal(enderecoPwa('//evil.example','/operador/'),null)
})
test('app dedicado é publicado no mesmo domínio, com scoped manifest e ícone de iPhone', () => {
  const workflow = ler('../../../.github/workflows/deploy-turista.yml'), vite = ler('../../operador/vite.config.js')
  for (const perfil of Object.keys(PERFIS_PWA)) {
    assert.ok(workflow.includes(`$ROOT/${perfil}/`))
    for (const icon of ['icon-192.png','icon-512.png','apple-touch-icon.png','favicon-32.png']) assert.ok(fs.statSync(new URL(`../../operador/pwa-icons/${perfil}/${icon}`,import.meta.url)).size>100)
  }
  assert.match(workflow,/for perfil in agencia vendas motorista/)
  assert.match(vite,/id: base, name: identidade.nome/)
  assert.match(vite,/start_url: base, scope: base/)
  assert.match(vite,/cpSync\(join\('pwa-icons', perfil\)/)
})
async function carregar(app, scope, cachesExistentes) {
  const ev={}, apagados=[], client={claim:async()=>{},matchAll:async()=>[]}, self={registration:{scope,showNotification:async()=>{}},location:{origin:'https://app.teste'},addEventListener:(t,f)=>ev[t]=f,clients:client,skipWaiting(){}}
  const caches={keys:async()=>cachesExistentes,delete:async(k)=>{apagados.push(k)}}
  vm.runInNewContext(ler(`../../${app}/public/sw.js`),{self,caches,URL,Promise,console})
  let tarefa;ev.activate({waitUntil:(p)=>tarefa=p});await tarefa
  return { apagados, ev }
}
test('service workers só removem caches da própria instalação', async () => {
  const todos=['turiva-pwa-agencia-shell-op-v1','turiva-pwa-vendas-shell-op-v1','turiva-pwa-motorista-assets-op-v1','turiva-adm-shell-adm-v1','turiva-assets-v1','turiva-img','turiva-op-shell-op-v1']
  for (const perfil of Object.keys(PERFIS_PWA)) {
    const { apagados }=await carregar('operador',`https://app.teste/${perfil}/`,todos)
    assert.deepEqual(apagados,todos.filter(x=>x.startsWith(`turiva-pwa-${perfil}-`)))
  }
  assert.deepEqual((await carregar('admin','https://app.teste/admin/',todos)).apagados,['turiva-adm-shell-adm-v1'])
  assert.deepEqual((await carregar('turista','https://app.teste/',todos)).apagados,['turiva-assets-v1'])
  const {ev}=await carregar('turista','https://app.teste/giro-jeri/',todos)
  for (const p of ['agencia','vendas','motorista','admin','operador']) ev.fetch({request:{method:'GET',mode:'navigate',url:`https://app.teste/giro-jeri/${p}/login`},respondWith:()=>assert.fail('o turista não controla o painel')})
})
