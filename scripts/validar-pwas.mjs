import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import { resolve } from 'node:path'
import { PERFIS_PWA } from '../packages/operador/src/lib/pwaPerfil.js'
const raiz = process.env.CUSTOM_DOMAIN ? '' : '/giro-jeri'
const ids = new Set()
for (const [perfil,info] of Object.entries(PERFIS_PWA)) {
  const dir = resolve(`packages/operador/dist-${perfil}`), ler = n=>readFileSync(resolve(dir,n))
  const m=JSON.parse(ler('manifest.webmanifest')), base=`${raiz}/${perfil}/`
  assert.equal(m.id,base); assert.equal(m.scope,base); assert.equal(m.start_url,base); assert.equal(m.name,info.nome); assert.equal(m.display,'standalone'); ids.add(m.id)
  const html=ler('index.html').toString(); assert.ok(html.includes(`<title>${info.nome}</title>`)); assert.ok(html.includes(`content="${info.curto}"`)); assert.ok(html.includes(`${base}assets/`)); assert.ok(html.includes(`href="${base}manifest.webmanifest"`)); assert.ok(html.includes(`href="${base}icons/apple-touch-icon.png"`))
  for (const {src,sizes} of m.icons) { const b=ler(src); const [w,h]=sizes.split('x').map(Number); assert.equal(b.readUInt32BE(16),w); assert.equal(b.readUInt32BE(20),h) }
  assert.equal(ler('icons/apple-touch-icon.png').readUInt32BE(16),180)
  assert.ok(ler('404.html').toString().includes(JSON.stringify(base)))
  assert.ok(JSON.parse(ler('version.json')).buildId)
  console.log(`${info.nome}: ${base} — manifesto, ícones, assets e fallback OK`)
}
assert.equal(ids.size,3)
