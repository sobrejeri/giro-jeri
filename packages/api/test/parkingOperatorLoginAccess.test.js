import assert from 'node:assert/strict'
import test from 'node:test'
import { canOpenOperatorSession, operatorLoginRequest } from '../../operador/src/lib/loginAccess.js'

const qa = { sandbox: true, company: false }
const account = { user_type: 'operator', email: 'qa-parking-owner-a@example.invalid' }
test('homologação aceita e-mail dos operadores fictícios, sem documento e sem abrir perfis de outros papéis', () => {
  assert.deepEqual(operatorLoginRequest({ ...qa, email: ' QA-parking-owner-a@example.invalid ', password: 'fake', cnpj: 'não enviar' }), { email: account.email, password: 'fake' })
  assert.throws(() => operatorLoginRequest({ ...qa, email: 'outro@example.invalid', password: 'fake' }), /contas fictícias/)
  assert.equal(canOpenOperatorSession(account, qa), true)
  assert.equal(canOpenOperatorSession({ ...account, user_type: 'admin' }, qa), false)
  assert.equal(canOpenOperatorSession({ ...account, user_type: 'tourist' }, qa), false)
  assert.equal(canOpenOperatorSession({ ...account, email: 'outro@example.invalid' }, qa), false)
})

test('build comum mantém operadores por documento e empresas por e-mail', () => {
  assert.deepEqual(operatorLoginRequest({ sandbox: false, company: false, cnpj: 'documento', email: account.email, password: 'fake' }), { cnpj: 'documento', password: 'fake' })
  assert.deepEqual(operatorLoginRequest({ sandbox: false, company: true, email: ' empresa@example.invalid ', password: 'fake' }), { email: 'empresa@example.invalid', password: 'fake' })
  assert.equal(canOpenOperatorSession({ user_type: 'operator' }, { sandbox: false, company: false }), true)
  assert.equal(canOpenOperatorSession({ user_type: 'company' }, { sandbox: false, company: true }), true)
  assert.equal(canOpenOperatorSession({ user_type: 'operator' }, { sandbox: false, company: true }), false)
})
