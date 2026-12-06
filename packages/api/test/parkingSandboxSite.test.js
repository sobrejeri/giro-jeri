import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import express from 'express'
import { parkingSandboxGate } from '../src/lib/parkingSandbox.js'
import { createParkingSandboxSite } from '../src/lib/parkingSandboxSite.js'

test('pacote isolado entrega as duas interfaces e não abre rotas administrativas',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'turiva-sandbox-site-'))
  let server
  try {
    const turistaDist=join(dir,'turista')
    const operadorDist=join(dir,'operador')
    for(const [p,label] of [[turistaDist,'turista fixture'],[operadorDist,'operador fixture']]) {
      await mkdir(join(p,'assets'),{recursive:true})
      await writeFile(join(p,'index.html'),'<h1>'+label+'</h1>')
      await writeFile(join(p,'assets','index.js'),label)
    }
    const api=express()
    api.use(parkingSandboxGate)
    api.get('/health',(_req,res)=>res.json({status:'fixture'}))
    api.get('/api/parking/reservations',(_req,res)=>res.status(401).json({error:'auth fixture'}))
    const site=createParkingSandboxSite(api,{turistaDist,operadorDist})
    server=site.listen(0,'127.0.0.1')
    await once(server,'listening')
    const root='http://127.0.0.1:'+server.address().port
    const routes=[
      ['/','homologação de estacionamento'], ['/robots.txt','Disallow: /'],
      ['/estacionamento/reserva/exemplo','turista fixture'], ['/login','turista fixture'],
      ['/operador/estacionamento/meu-local','operador fixture'],
      ['/operador/assets/index.js','operador fixture'], ['/assets/index.js','turista fixture'],
    ]
    for(const [p,body] of routes) {
      const r=await fetch(root+p)
      assert.equal(r.status,200,p)
      assert.match(r.headers.get('x-robots-tag'),/noindex/)
      assert.match(await r.text(),new RegExp(body,'i'))
    }
    assert.deepEqual(await (await fetch(root+'/health')).json(),{status:'fixture'})
    assert.equal((await fetch(root+'/api/parking/reservations')).status,401)
    assert.equal((await fetch(root+'/api/admin/payouts/pay-all',{method:'POST'})).status,404)
    assert.equal((await fetch(root+'/admin')).status,404)
  } finally {
    if(server) await new Promise(resolve=>server.close(resolve))
    await rm(dir,{recursive:true,force:true})
  }
})
