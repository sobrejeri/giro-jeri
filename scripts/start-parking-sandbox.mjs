import 'dotenv/config'
import { fileURLToPath } from 'node:url'
import { assertParkingSandbox } from '../packages/api/src/lib/parkingSandbox.js'
import { createParkingSandboxSite } from '../packages/api/src/lib/parkingSandboxSite.js'

if (!assertParkingSandbox()) throw new Error('Inicialização destinada somente à homologação isolada.')
if (process.env.TURIVA_SANDBOX_APP_ORIGIN!==process.env.TURIVA_SANDBOX_API_ORIGIN) {
  throw new Error('O pacote integrado precisa de uma única origem HTTPS de teste.')
}
process.env.TURISTA_URL ||= process.env.TURIVA_SANDBOX_APP_ORIGIN
process.env.COOP_URL ||= process.env.TURIVA_SANDBOX_APP_ORIGIN
const {default:api}=await import('../packages/api/src/index.js')
const app=createParkingSandboxSite(api,{
  turistaDist:fileURLToPath(new URL('../packages/turista/dist/',import.meta.url)),
  operadorDist:fileURLToPath(new URL('../packages/operador/dist/',import.meta.url)),
})
const port=Number(process.env.PORT||3001)
app.listen(port,'0.0.0.0',()=>console.log('Homologação de estacionamento pronta na porta '+port))
