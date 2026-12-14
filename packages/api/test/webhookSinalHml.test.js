import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {criarWebhookSinalHml,criarLeitorFixtureWebhookSinalHml} from '../src/services/webhookSinalHml.js';
import {criarRegistroProvaSinalHml} from '../src/services/registrarProvaSinalHml.js';

const booking='10000000-0000-4000-8000-000000000006';
const tentativa='10000000-0000-4000-8000-000000000007';
const segredo='segredo-local-ficticio-com-mais-de-32-caracteres';
const agora=1_790_000_000_000;
const data=n=>new Date(agora+n).toISOString();

test('HTTP local: webhook só consulta o pagamento da reserva autorizada; pendência não grava prova',async t=>{
  const rejeicoes=[];
  let habilitado=true, buscar=0, escritas=0, vinculo=true, erro=false, aprovado=false, codigoAtual='123';
  const tabelas={
    booking_sinal_attempts:{id:tentativa,booking_id:booking,metodo:'pix',valor_centavos:6750,moeda:'BRL',gateway:'mercado_pago',ambiente:'homologacao'},
    bookings:{id:booking,user_id:'comprador',booking_code:'HML-SINAL-ABC123',service_type:'transfer',booking_mode:'private',status_commercial:'awaiting_payment'},
    booking_sinal_plans:{booking_id:booking,total_centavos:45000,sinal_centavos:6750,saldo_centavos:38250,currency:'BRL',gateway:'mercado_pago',max_parcelas:1},
  };
  const db={from(tab){return {select(){return this;},eq(chave,id){assert.equal(tabelas[tab][chave],id);return this;},async maybeSingle(){return {data:tabelas[tab]};}};}};
  const lerVinculo=async id=>{assert.equal(id,tentativa);return vinculo?{idExterno:codigoAtual,aprovadoAteMs:agora+60000}:null;};
  const provas=new Map();
  const reconciliar=criarRegistroProvaSinalHml({lerVinculo,recebedorId:12,now:()=>agora,
    buscarPagamentoDoTeste:async id=>{
      buscar++;
      assert.equal(id,'123');
      if(erro)throw Error('temporário');
      return {id,live_mode:false,collector_id:12,currency_id:'BRL',transaction_amount:67.50,
        external_reference:'sinal:'+tentativa,payment_type_id:'bank_transfer',payment_method_id:'pix',
        status:aprovado?'approved':'pending',date_approved:data(-1000)};
    },
    lerAgenda:async()=>({booking_id:booking,estado:'protegida',protegida_ate:data(120000)}),
    gravarProva:async p=>{if(!provas.has(p.tentativa_id)){escritas++;provas.set(p.tentativa_id,p);}return provas.get(p.tentativa_id);},
  });
  const handler=criarWebhookSinalHml({segredo,now:()=>agora,obterConfiguracao:()=>habilitado?{bookingId:booking}:null,registrarRejeicao:x=>rejeicoes.push(x),
    carregarFixture:criarLeitorFixtureWebhookSinalHml({db,lerVinculo}),reconciliar});
  const server=createServer(async (req,res)=>{
    const chunks=[];
    for await(const c of req)chunks.push(c);
    req.body=JSON.parse(Buffer.concat(chunks).toString()||'{}');
    await handler(req,{set(k,v){res.setHeader(k,v);},status(n){res.statusCode=n;return this;},end(){res.end();}});
  }).listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const send=async ({id='123',assina=id,ts=String(agora/1000),method='POST',extra='',semPedido=false,semAssinatura=false,body={type:'payment',status:'approved',data:{id:'999'}}}={})=>{
    const v1=createHmac('sha256',segredo).update(`id:${assina};${semPedido?'':'request-id:request-test;'}ts:${ts};`).digest('hex');
    const r=await fetch(`http://127.0.0.1:${server.address().port}/webhook?data.id=${id}${extra}`,{method,
      headers:{...(semPedido?{}:{'x-request-id':'request-test'}),...(semAssinatura?{}:{'x-signature':`ts = ${ts}, v1 = ${v1}`})},
      ...(method==='POST'?{body:JSON.stringify(body)}:{})});
    return r.status;
  };
  habilitado=false;assert.equal(await send(),404);habilitado=true;
  assert.equal(await send({method:'GET'}),405);
  assert.equal(await send({assina:'999'}),401);
  assert.equal(await send({ts:String(agora/1000-301)}),401);
  assert.equal(await send({extra:'&data.id=999'}),400);
  assert.equal(await send({semAssinatura:true}),401);
  assert.deepEqual(rejeicoes,['assinatura_divergente','data_da_assinatura_fora_da_janela','assinatura_ausente']);
  assert.equal(await send({id:'999'}),200);
  assert.equal(await send({body:{type:'payment',live_mode:true}}),200);
  assert.equal(buscar,0);
  vinculo=false;assert.equal(await send(),503);vinculo=true;
  assert.equal(await send({semPedido:true}),200);assert.equal(buscar,1);assert.equal(escritas,0);
  erro=true;assert.equal(await send(),503);erro=false;
  aprovado=true;
  assert.deepEqual(await Promise.all([send(),send()]),[200,200]);
  assert.equal(escritas,1);
});
