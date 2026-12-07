import 'dotenv/config'
import express from 'express'
import { fileURLToPath } from 'node:url'
import { assertParkingSandbox } from '../packages/api/src/lib/parkingSandbox.js'
import { createParkingSandboxSite } from '../packages/api/src/lib/parkingSandboxSite.js'
import { mountOperatorObserverRenderFixture } from '../packages/api/src/lib/operatorObserverRenderFixture.js'

if (!assertParkingSandbox()) throw new Error('Inicialização destinada somente à homologação isolada.')
if (process.env.TURIVA_SANDBOX_APP_ORIGIN!==process.env.TURIVA_SANDBOX_API_ORIGIN) {
  throw new Error('O pacote integrado precisa de uma única origem HTTPS de teste.')
}
process.env.TURISTA_URL ||= process.env.TURIVA_SANDBOX_APP_ORIGIN
process.env.COOP_URL ||= process.env.TURIVA_SANDBOX_APP_ORIGIN
const {default:api}=await import('../packages/api/src/index.js')
const app=express()
app.set('trust proxy',1)
await mountOperatorObserverRenderFixture({app})
app.use(createParkingSandboxSite(api,{
  turistaDist:fileURLToPath(new URL('../packages/turista/dist/',import.meta.url)),
  operadorDist:fileURLToPath(new URL('../packages/operador/dist/',import.meta.url)),
}))
const port=Number(process.env.PORT||3001)
const server=app.listen(port,process.argv.includes('--local')?'127.0.0.1':'0.0.0.0',()=>{
  console.log('Homologação de estacionamento iniciada na porta '+server.address().port)
})
