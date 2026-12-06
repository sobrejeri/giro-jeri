// No external connection is performed and values are never printed.
import 'dotenv/config'
import { parkingSandboxProblems } from '../packages/api/src/lib/parkingSandbox.js'

const errors=parkingSandboxProblems()
if(errors.length) {
  console.error('Configuração de teste bloqueada:\n'+errors.join('\n'))
  process.exitCode=1
} else {
  console.log('Configuração local de sandbox aprovada. Credenciais e URLs ainda precisam ser confirmadas no provedor.')
}
