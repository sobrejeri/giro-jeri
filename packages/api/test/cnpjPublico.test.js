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

test('rota pública de settings só devolve CNPJ oficial configurado e válido', async (t) => {
  process.env.SUPABASE_URL = 'http://127.0.0.1:1'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'teste-local-cnpj'
  const { supabase } = await import('../src/supabase.js')
  const { default: settings } = await import('../src/routes/settings.js')
  let valor = '11222333000181'
  t.mock.method(supabase, 'from', table => {
    assert.equal(table, 'system_settings', 'não consulta cadastro de usuários/documentos pessoais')
    return { select: () => ({ in: async (col, keys) => {
      assert.equal(col, 'setting_key')
      assert.ok(keys.includes('turiva_public_cnpj'))
      const data = [
        {setting_key:'turiva_public_cnpj',setting_value:valor},
        {setting_key:'document_number',setting_value:'52998224725'},
      ].filter(row => keys.includes(row.setting_key))
      return { data, error:null }
    } }) }
  })
  const handler = settings.stack.find(l => l.route?.path === '/public').route.stack[0].handle
  const consultar = () => new Promise((resolve, reject) => handler({}, { json: resolve }, reject))
  const aprovado = await consultar()
  assert.equal(aprovado.turiva_public_cnpj, '11.222.333/0001-81')
  assert.equal(Object.hasOwn(aprovado,'document_number'),false)
  for (const doc of ['52998224725','11222333000180',null]) {
    valor = doc
    assert.equal((await consultar()).turiva_public_cnpj,null)
  }
})
