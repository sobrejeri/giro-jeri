// Área da empresa em pausa: some dos acessos, mas nada é apagado e o dinheiro
// de quem já é vinculado continua indo para o mesmo lugar.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { AREA_EMPRESA } from '../src/lib/areaEmpresa.js'
import { snapshotPayoutBeneficiary } from '../src/services/companyPayout.js'
const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')

test('um interruptor só, e todas as entradas dependem dele', () => {
  assert.equal(typeof AREA_EMPRESA, 'boolean')
  const op = '../../operador/src/'
  assert.match(ler(op + 'pages/Login.jsx'), /\{!identidadePwa && AREA_EMPRESA && <button[^]*?Entrar como empresa/)
  assert.match(ler(op + 'components/layout/Sidebar.jsx'), /AREA_EMPRESA \? \[\['company', 'Empresa'\]\] : \[\]/)
  assert.match(ler(op + 'contexts/AuthContext.jsx'), /AREA_EMPRESA \? \['company'\] : \[\]/)
  assert.match(ler(op + 'pages/Empresa.jsx'), /AREA_EMPRESA \? <PainelEmpresa \{\.\.\.props\} \/> : <Pausada \/>/)
  const u = ler('../../admin/src/pages/Usuarios.jsx')
  assert.match(u, /AREA_EMPRESA \|\| t !== 'company' \|\| t === atual/)
  assert.match(u, /AREA_EMPRESA \|\| modal\?\.user\?\.company_id/, 'quem já está vinculado ainda pode ser desvinculado')
})
test('operador vinculado: a comissão continua com a empresa dele', () => {
  const s = snapshotPayoutBeneficiary({ id: 'o', user_type: 'operator', is_active: true, company_id: 'e' }, { id: 'e', user_type: 'company', is_active: true })
  assert.deepEqual([s.beneficiaryId, s.beneficiaryType], ['e', 'company'])
})
