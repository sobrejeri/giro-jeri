import test from 'node:test'
import assert from 'node:assert/strict'
import { avaliarSinalExterno as avaliar } from './sinalExternoWhatsapp.mjs'
const base={admin:true,canalCotacao:'whatsapp',aceite:true,reservado:true,status:'aguardando_sinal',metodo:'pix_externo',totalCentavos:20000,contaCorreta:true,comprovado:true,referencia:'transacao-teste',valorCentavos:3000}
test('a reserva aguarda a confirmação dos 15%, com checkout bloqueado',()=>{
 assert.deepEqual(avaliar({...base,pedido:'preparar'}),{sinal:3000,saldo:17000,estado:'sinal_combinado_pelo_whatsapp',bloquearCheckout:true,podeDespachar:false})
 assert.equal(avaliar({...base,pedido:'confirmar'}).estado,'selecione_o_canal_antes')
})
test('Pix e cartão 1x confirmados, cada qual pelo seu canal, atualizam a reserva',()=>{
 for(const metodo of ['pix_externo','cartao_externo_1x']) {
  const t=avaliar({...base,pedido:'confirmar',metodo,canalJaEscolhido:metodo})
  assert.equal(t.estado,'sinal_confirmado')
  assert.equal(t.podeDespachar,true)
  assert.equal(t.bloquearCheckout,true)
 }
})
test('conflito de canal, checkout já iniciado, pagamento a mais ou a menos, falta de prova, duplicidade e atraso não liberam',()=>{
 for(const patch of [{valorCentavos:20000},{valorCentavos:2999},{jaUsada:true},{referencia:''},{comprovado:false},{contaCorreta:false},{expirado:true},{status:'cancelada'},{gatewayJaUsado:true},{canalJaEscolhido:'cartao_externo_1x'}]){
  assert.equal(avaliar({...base,pedido:'confirmar',canalJaEscolhido:'pix_externo',...patch}).podeDespachar,false)
 }
})
test('não altera reservas de outros canais e não aceita cartão parcelado',()=>{
 for(const patch of [{canalCotacao:'site'},{admin:false},{aceite:false},{reservado:false},{metodo:'cartao_externo_2x'}]){
  const t=avaliar({...base,pedido:'preparar',...patch})
  assert.equal(t.estado,'fora_do_escopo')
  assert.equal(t.bloquearCheckout,undefined)
 }
})
