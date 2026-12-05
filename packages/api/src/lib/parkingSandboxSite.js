import express from 'express'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

export function createParkingSandboxSite(api,{turistaDist,operadorDist}) {
  const turista=resolve(turistaDist)
  const operador=resolve(operadorDist)
  for (const dist of [turista,operador]) {
    if (!existsSync(resolve(dist,'index.html'))) throw new Error('Faltam as telas compiladas da homologação.')
  }
  const landing=`<!doctype html>
<html lang="pt-BR"><meta charset="utf-8"><meta name="robots" content="noindex,nofollow">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Turiva | Homologação</title>
<body><h1>Turiva: homologação de estacionamento</h1>
<p>Use somente contas e pagamentos oficiais de teste. Nenhuma reserva comercial.</p>
<ul><li><a href="/estacionamento">Abrir tela do turista</a></li><li><a href="/operador/">Abrir painel do operador</a></li></ul>
</body></html>`

  const site=express()
  site.use((_req,res,next)=>{
    res.set('X-Robots-Tag','noindex, nofollow, noarchive')
    next()
  })
  site.get('/robots.txt',(_req,res)=>res.type('text/plain').send('User-agent: *\nDisallow: /\n'))
  site.get('/',(_req,res)=>res.type('html').send(landing))
  // Dispatch API requests before serving static files; do not strip their prefix.
  site.use((req,res,next)=>/^\/(?:api(?:\/|$)|health\/?$)/.test(req.path)?api(req,res,next):next())
  site.use('/operador',express.static(operador,{index:false,redirect:false}))
  site.use(express.static(turista,{index:false,redirect:false}))
  site.get(['/operador','/operador/{*page}'],(_req,res)=>res.sendFile(resolve(operador,'index.html')))
  site.get(['/login','/carrinho','/minhas-reservas','/estacionamento','/estacionamento/{*page}'],
    (_req,res)=>res.sendFile(resolve(turista,'index.html')))
  site.use((_req,res)=>res.sendStatus(404))
  return site
}
