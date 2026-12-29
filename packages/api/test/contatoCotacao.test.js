import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { protegerCotacoes, ocultarContatoTexto, temContatoNaProposta, protegerPartesReserva, protegerOperacao, reservaJaPaga } from '../src/services/contatoCotacao.js';

const agencia={id:'operadora',user_type:'operator'};
const admin={id:'gestor',user_type:'admin'};
const q=(id, status='accepted', extra={}) => ({ id,status,client_name:'Cliente Exemplo',client_phone:'88999999999',client_email:'cliente@example.com',users:{full_name:'Cliente Exemplo',phone:'88999999999'},special_notes:'Levar bagagem. ligar (88) 99999-9999, cliente@example.com',...extra });
const banco=(quotes,bookings,erro=false) => ({ from(t){return {select(){return {async in(_,ids){if(erro)return {error:new Error('offline')}; return {data:(t==='bookings'?bookings:quotes).filter(r=>ids.includes(r.id))}}}}}} });
const vinculo=(id,booking_id)=>({id,status:'accepted',booking_id,user_id:'viajante'});
const reserva=(id, status_commercial, operator_id='operadora', user_id='viajante')=>({id,status_commercial,operator_id,user_id});

for(const t of ['tour_quotes','transfer_quotes']) {
  test(t+': aceitar cotação e criar Pix pendente não libera nome, telefone nem e-mail',async()=>{
    const [v]=await protegerCotacoes(banco([vinculo('q','b')],[reserva('b','awaiting_payment')]),t,[q('q')],agencia);
    assert.equal(v.customer_locked,true);
    for(const f of ['client_name','client_phone','client_email','users'])assert.equal(v[f],undefined);
    assert.equal(v.special_notes,'Levar bagagem. ligar [contato protegido], [contato protegido]');
  });
  test(t+': só o pagamento confirmado da agência responsável libera o contato',async()=>{
    const quotes=[q('pago'),q('outra'),q('erro'),q('aguardando'),q('semReserva','pending_quote')];
    const vinculos=quotes.slice(0,4).map(x=>vinculo(x.id,x.id+'b'));
    const reservas=[reserva('pagob','paid'),reserva('outrab','paid','outra-agencia'),reserva('errob','paid','operadora','outro-viajante'),reserva('aguardandob','awaiting_payment')];
    const a=await protegerCotacoes(banco(vinculos,reservas),t,quotes,agencia);
    assert.deepEqual(a.map(v=>v.customer_locked),[false,true,true,true,true]);
    assert.equal(a[0].client_phone,'88999999999');
  });
  test(t+': falha de consulta deixa contato fechado, Admin preserva nome',async()=>{
    const [a]=await protegerCotacoes(banco([],[],true),t,[q('q')],admin);
    assert.equal(a.customer_locked,true);assert.equal(a.client_name,'Cliente Exemplo');assert.equal(a.client_phone,undefined);
  });
  test(t+': loja própria também protege contato antes do pagamento',async()=>{
    const [a]=await protegerCotacoes(banco([],[]),t,[q('q','pending_quote',{da_loja:true})],agencia);
    assert.equal(a.customer_locked,true);
  });
}
test('observação legítima continua; telefone, e-mail e links externos são bloqueados',()=>{
  assert.equal(ocultarContatoTexto('Embarque às 09:30, Rua 12, número 500. R$ 1.750,00'),'Embarque às 09:30, Rua 12, número 500. R$ 1.750,00');
  for(const x of ['WhatsApp (88) 99999-9999','88999999999','+55 88 99999-9999','cliente@example.com','wa.me/5588999999999','https://example.org'])assert.equal(temContatoNaProposta(x),true,x);
});
test('API: fila e histórico passam pela proteção; Admin manual usa regra exclusiva',()=>{
  const tour=fs.readFileSync(new URL('../src/routes/tourQuotes.js',import.meta.url),'utf8');
  const tr=fs.readFileSync(new URL('../src/routes/transfers.js',import.meta.url),'utf8');
  assert.match(tour,/protegerCotacoes\(supabase, 'tour_quotes'/);
  assert.match(tr,/protegerCotacoes\(supabase, 'transfer_quotes'/);
  assert.match(tr,/contatosLiberados\(supabase, 'transfer_quotes', quotes/);
  assert.match(tr,/protegerContato\(q, req.user, liberados\)/);
  assert.match(tour,/propostaManual && req.user.user_type !== 'admin'/);
  assert.match(tr,/propostaManual && req.user.user_type !== 'admin'/);
});

test('detalhe da reserva pendente não entrega contato à agência nem ao turista',()=>{
  const b={user_id:'viajante',operator_id:'operadora',status_commercial:'awaiting_payment',users:{phone:'88999999999'},operator:{phone:'88988888888'},special_notes:'Telefone 88999999999',payments:[{status:'pending',amount_gross:1,raw_response_json:{payer:{email:'cliente@example.com'}},card_holder_name:'Cliente Exemplo',gateway_checkout_url:'https://checkout.example'}]};
  assert.equal(protegerPartesReserva(b,agencia).users,null);
  assert.deepEqual(protegerPartesReserva(b,agencia).payments,[{status:'pending',amount_gross:1}]);
  assert.equal(protegerPartesReserva(b,agencia).special_notes,'Telefone [contato protegido]');
  assert.equal(protegerPartesReserva(b,{id:'viajante',user_type:'tourist'}).operator,null);
  assert.equal(protegerPartesReserva({...b,status_commercial:'paid'},agencia).users.phone,'88999999999');
  assert.equal(protegerPartesReserva(b,admin).users.phone,'88999999999');
  const src=fs.readFileSync(new URL('../src/routes/bookings.js',import.meta.url),'utf8');
  assert.match(src,/res\.json\(protegerPartesReserva\(data, req.user\)\)/);
});

test('avisos das cotações: agência recebe link e não contato, loja tem recibo ao cliente',()=>{
  const wa=fs.readFileSync(new URL('../src/services/whatsapp.js',import.meta.url),'utf8');
  const tour=fs.readFileSync(new URL('../src/routes/tourQuotes.js',import.meta.url),'utf8');
  const tr=fs.readFileSync(new URL('../src/routes/transfers.js',import.meta.url),'utf8');
  assert.match(wa,/const avisoAdmin = cotacaoPrivadaAtiva/);
  assert.doesNotMatch(wa,/if \(cotacaoPrivadaAtiva\(\)\) return notifyPrivateAdminQuote/);
  assert.match(wa,/avisoDePedido\(\{\s*chamada: 'Nova cotação', acao: 'Enviar o valor', id: quote\.id/);
  assert.match(tour,/notifyClientQuoteReceived\(supabase, data.user_id\)\s*return res.status\(201\).json\(\{ \.\.\.data, da_loja: true/);
  assert.match(tr,/notifyClientQuoteReceived\(supabase, data.user_id\);\s*return res.status\(201\).json\(\{ \.\.\.data, da_loja: true/);
  assert.match(tr,/notifyClientQuoteReceived\(supabase, user.id, true\);/);
  assert.doesNotMatch(tour,/req.user.full_name\} (quer|pediu)/);
  assert.doesNotMatch(tr,/req.user.full_name\} (quer|pediu)/);
});

test('jeitos comuns de escrever o contato também são protegidos',()=>{
  for(const x of ['88 9 9999-0001','(88) 9 9999-0001','088 99999-0001','88/99999-0001','99999-0001','9 9999-0001','+351 912 345 678','+1 415 555 1234','instagram.com/agencia','me segue em @agencia.exemplo','agenciaexemplo.com.br'])assert.equal(temContatoNaProposta(x),true,x);
  for(const x of ['Voo LA 3412 às 14:30, 12 pessoas','Rua das Flores, 1200, CEP 62598-000','Saída 29/12/2026 às 08:00','-2.79751234, -40.51371234','R$ 1.890,00 ou 2 x 945,00','Inclui guia, água e seguro'])assert.equal(temContatoNaProposta(x),false,x);
});

test('painel de operações: nome e telefone só depois do pagamento',()=>{
  const b={id:'r',status_commercial:'awaiting_payment',payment_status:'pending',users:{full_name:'Cliente Exemplo',phone:'88999999999'},special_notes:'Ligar 88 9 9999-9999. Levar cadeirinha'};
  const v=protegerOperacao(b,agencia);
  assert.equal(v.users,null);assert.equal(v.customer_locked,true);
  assert.equal(v.special_notes,'Ligar [contato protegido]. Levar cadeirinha');
  assert.equal(protegerOperacao(b,admin),b);
  const paga={...b,status_commercial:'paid'};assert.equal(protegerOperacao(paga,agencia),paga);
  // Cancelada depois de paga: a agência já tinha o contato. Sem pagamento, continua fechado.
  assert.equal(reservaJaPaga({status_commercial:'cancelled',payment_status:'approved'}),true);
  assert.equal(reservaJaPaga({status_commercial:'cancelled',payment_status:'pending'}),false);
  const src=fs.readFileSync(new URL('../src/routes/admin.js',import.meta.url),'utf8');
  assert.match(src,/enriched = enriched\.map\(b => protegerOperacao\(b, req\.user\)\)/);
});
