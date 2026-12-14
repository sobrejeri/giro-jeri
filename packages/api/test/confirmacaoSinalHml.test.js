import test from 'node:test';
import assert from 'node:assert/strict';
import {configuracaoAceiteSinal,criarConfirmacaoSinalHml} from '../src/services/confirmacaoSinalHml.js';
const id='10000000-0000-4000-8000-000000000001', admin='10000000-0000-4000-8000-000000000002';
const ref='abcdefghijklmnopqrst';
const base={TURIVA_SINAL_CONFIRMACAO_HML:'true',TURIVA_SINAL_SUPABASE_REF_HML:ref,SUPABASE_URL:`https://${ref}.supabase.co`,TURIVA_SINAL_RESERVA_FIXTURE:id,TURIVA_SINAL_PRESTADOR_FIXTURE:'executor-fixture'};
test('sem configuração explícita ou no banco real o aceite de teste fica desligado',()=>{
  for (const e of [{},{...base,SUPABASE_URL:'https://outro.supabase.co'},{...base,TURIVA_SINAL_SUPABASE_REF_HML:'poqiioyadddbuxcohwjy',SUPABASE_URL:'https://poqiioyadddbuxcohwjy.supabase.co'}]) assert.equal(configuracaoAceiteSinal(e),null);
  assert.equal(configuracaoAceiteSinal(base).bookingId,id);
});
async function exercitar({role='admin',reserva=id,confirmado=true,err=null}={}) {
  let status=200,data,args;
  const h=criarConfirmacaoSinalHml({getConfig:()=>configuracaoAceiteSinal(base),gravar:async x=>{
    args=x;if(err)throw err;
    return [{booking_id:id,gateway:'mercado_pago',currency:'BRL',total_centavos:45000,sinal_centavos:6750,saldo_centavos:38250}];
  }});
  await h({user:{id:admin,user_type:role},params:{id:reserva},body:{totalVistoCentavos:45000,disponibilidadeConferida:confirmado,p_admin_id:'falso',p_taxa_bps:9999}},{
    set(k,v){assert.equal(v,'no-store')},status(n){status=n;return this},json(o){data=o}
  },e=>{throw e});return {status,data,args};
}
test('Admin grava o plano de homologação usando parâmetros do servidor, sem liberar checkout',async()=>{
  const r=await exercitar();
  assert.equal(r.args.p_admin_id,admin);assert.equal(r.args.p_taxa_bps,1500);
  assert.deepEqual(r.data,{simulacao:true,checkoutLiberado:false,totalCentavos:45000,sinalCentavos:6750,saldoCentavos:38250});
});
test('outra reserva, operador e confirmação ausente não gravam plano',async()=>{
  for(const [x,status] of [[{role:'operator'},404],[{reserva:admin},404],[{confirmado:false},422]]){const r=await exercitar(x);assert.equal(r.status,status);assert.equal(r.args,undefined)}
});
test('preço alterado bloqueia a confirmação',async()=>assert.equal((await exercitar({err:{code:'22023'}})).status,409));
