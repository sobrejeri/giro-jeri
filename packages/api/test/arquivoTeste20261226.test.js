import test from 'node:test'
import assert from 'node:assert/strict'
import { ARQUIVO_TESTE_RESERVAS, ARQUIVO_TESTE_CODIGOS, ARQUIVO_TESTE_PASSEIOS, ARQUIVO_TESTE_TRANSLADOS, filtroArquivoTeste, semReservasTeste, bloquearOperacaoTesteArquivado } from '../src/services/arquivoTeste20261226.js'
test('o snapshot exclui exclusivamente 23 reservas e 12 cotações identificadas', () => {
  for(const [a,n] of [[ARQUIVO_TESTE_RESERVAS,23],[ARQUIVO_TESTE_CODIGOS,23],[ARQUIVO_TESTE_PASSEIOS,8],[ARQUIVO_TESTE_TRANSLADOS,4]]) {
    assert.equal(a.length,n); assert.equal(new Set(a).size,n)
  }
  for(const id of [...ARQUIVO_TESTE_RESERVAS,...ARQUIVO_TESTE_PASSEIOS,...ARQUIVO_TESTE_TRANSLADOS]) assert.match(id,/^[0-9a-f-]{36}$/)
})
test('um cliente novo permanece visível sem depender de nome, valor ou horário', () => {
  const novo={id:'00000000-0000-4000-8000-000000000123'}
  assert.deepEqual(semReservasTeste([...ARQUIVO_TESTE_RESERVAS.map(id=>({id})),novo]),[novo])
  assert.equal(filtroArquivoTeste(['a','b']),'(a,b)')
})
test('uma ação operacional de teste arquivado é recusada, a reserva nova passa', () => {
  let status, next=0
  const res={status(v){status=v;return this},json(){return this}}
  bloquearOperacaoTesteArquivado({params:{id:ARQUIVO_TESTE_RESERVAS[0]}},res,()=>next++)
  assert.equal(status,409); assert.equal(next,0)
  bloquearOperacaoTesteArquivado({params:{id:'00000000-0000-4000-8000-000000000123'}},res,()=>next++)
  assert.equal(next,1)
})
