import 'dotenv/config'
import { spawnSync } from 'node:child_process'
import { assertParkingSandbox, isParkingSandboxReadOnly } from '../packages/api/src/lib/parkingSandbox.js'

if (!assertParkingSandbox()) throw new Error('Build destinado somente à homologação isolada.')
if (process.env.TURIVA_SANDBOX_APP_ORIGIN!==process.env.TURIVA_SANDBOX_API_ORIGIN) {
  throw new Error('O pacote integrado precisa de uma única origem HTTPS de teste.')
}

const site=new URL(process.env.TURIVA_SANDBOX_APP_ORIGIN)
// Do not inherit VITE_* from a production-oriented workspace or build shell.
const childEnv=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('VITE_')))
for (const workspace of ['turista','operador']) {
  const build=spawnSync('npm',['run','build','--workspace=packages/'+workspace],{
    stdio:'inherit',env:{...childEnv,NODE_ENV:'production',CUSTOM_DOMAIN:site.hostname,VITE_API_URL:'',
      ...(workspace==='operador' && isParkingSandboxReadOnly() ? {VITE_TURIVA_PARKING_QA_LOGIN:'true'} : {})},
  })
  if(build.error||build.status!==0) process.exit(build.status||1)
}
