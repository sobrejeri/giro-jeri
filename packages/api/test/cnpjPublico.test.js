import test from 'node:test'
import assert from 'node:assert/strict'
import { cnpjPublico } from '../src/lib/cnpjPublico.js'
test('identificação pública da empresa: formata CNPJ válido e apenas ele', () => {
  assert.equal(cnpjPublico({ document_type: 'cnpj', document_number: '12345678000195' }), '12.345.678/0001-95')
  assert.equal(cnpjPublico({ document_type: 'cnpj', document_number: '12.345.678/0001-95' }), '12.345.678/0001-95')
  for (const input of [
    null, {}, { document_type: 'cpf', document_number: '52998224725' },
    { document_type: 'cpf', document_number: '12345678000195' },
    { document_type: 'cnpj', document_number: '52998224725' },
    { document_type: 'cnpj', document_number: '00000000000000' },
    { document_type: 'cnpj', document_number: '12345678000190' },
    { document_type: 'other', document_number: '12345678000195' },
    { document_type: 'cnpj', document_number: 'abc12345678000195' },
  ]) assert.equal(cnpjPublico(input), null)
})
