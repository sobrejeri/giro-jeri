// Ensaio local das três prévias reais com sessões fictícias e API local.
// Rode com react, react-dom, @tanstack/react-query, esbuild, playwright-core
// e @sparticuz/chromium instalados em um workspace de teste.
import fs from 'node:fs';
import {createServer} from 'node:http';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright-core';
import lambdaChromium from '@sparticuz/chromium';
import {criarCheckoutSinalLeitura} from '../packages/api/src/services/checkoutSinalLeitura.js';
import {criarPreviaOrdemSinal} from '../packages/api/src/services/previaOrdemSinal.js';

const id='10000000-0000-4000-8000-000000000001';
const row={booking_id:id,total_centavos:45000,sinal_centavos:6750,saldo_centavos:38250,gateway:'mercado_pago',currency:'BRL',presencial_momento:'embarque'};
const read=(p,a,b)=>{
  const s=fs.readFileSync(p,'utf8'),i=s.indexOf(a),j=s.indexOf(b,i+a.length);
  assert(i>=0 && j>i,'Componentes movidos; atualize o ensaio');
  return s.slice(i,j).replace('export default function','function');
};
const componentes=[
  read('packages/turista/src/pages/checkout/CheckoutPayment.jsx','const dinheiroSinal =','function CheckoutPaymentLegado'),
  read('packages/turista/src/pages/BookingDetail.jsx','export default function BookingDetail()','function BookingDetailLegado'),
  read('packages/operador/src/pages/Reservas.jsx','function PreviaOrdemServico','function PreviaSinal'),
].join('\n');
const entrada=`
import React,{useState,useEffect} from 'react';
import {createRoot} from 'react-dom/client';
import {QueryClient, QueryClientProvider, useQuery} from '@tanstack/react-query';
const q=new URLSearchParams(location.search), id=${JSON.stringify(id)};
const perfil=q.get('perfil')||'titular', tela=q.get('tela');
const user={id:perfil,user_type:perfil==='admin'?'admin':'tourist'};
const useAuth=()=>({user}),useParams=()=>({id}),useLocation=()=>({state:{existing_booking_id:id}});
const ler=async (path)=>{
  const r=await fetch(path,{headers:{'x-fixture-role':perfil,'x-fixture-prova':q.get('prova')||''}});
  if(!r.ok) throw Error('Sem acesso');return r.json();
};
const api={getSinalCheckout:()=>ler('/fixture/checkout'),previaOrdemSinal:()=>ler('/fixture/ordem')};
function CheckoutPaymentLegado(){return <p>Checkout anterior</p>}
function BookingDetailLegado(){return <p>Reserva anterior</p>}
${componentes}
createRoot(document.getElementById('root')).render(
  <QueryClientProvider client={new QueryClient()}>
  {tela==='ordem'?<PreviaOrdemServico id={id}/>:tela==='voucher'?<BookingDetail/>:<CheckoutPayment/>}
  </QueryClientProvider>
);
`;
const bundle=await build({stdin:{contents:entrada,resolveDir:process.cwd(),loader:'jsx'},bundle:true,write:false,
  define:{'import.meta.env.VITE_SINAL_PREVIEW':'"true"','process.env.NODE_ENV':'"production"'}});
const prova=async()=>({estado:'sinal_pago_em_teste',tentativaId:id,valorCentavos:6750,moeda:'BRL'});
const checkout=criarCheckoutSinalLeitura({ligado:()=>true,
  lerReservaDoTitular:async(_,u)=>u==='titular'?{id,user_id:u}:null,lerPlano:async()=>row});
const ordem=criarPreviaOrdemSinal({ligado:()=>true,lerPlano:async()=>row});
const checkoutConfirmado=criarCheckoutSinalLeitura({ligado:()=>true,lerProva:prova,lerReservaDoTitular:async(_,u)=>u==='titular'?{id,user_id:u}:null,lerPlano:async()=>row});
const ordemConfirmada=criarPreviaOrdemSinal({ligado:()=>true,lerProva:prova,lerPlano:async()=>row});
const http=createServer((req,res)=>{
  if(req.url==='/bundle.js'){res.setHeader('Content-Type','text/javascript');return res.end(bundle.outputFiles[0].contents)}
  if(!req.url.startsWith('/fixture/')){
    res.setHeader('Content-Type','text/html; charset=utf-8');
    return res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script src="/bundle.js"></script>');
  }
  const role=req.headers['x-fixture-role'];
  const response={set(k,v){res.setHeader(k,v)},status(s){res.statusCode=s;return this},json(o){res.setHeader('Content-Type','application/json');res.end(JSON.stringify(o))}};
  const confirmada=req.headers['x-fixture-prova']==='sim';
  const consulta=req.url.endsWith('/ordem')?(confirmada?ordemConfirmada:ordem):(confirmada?checkoutConfirmado:checkout);
  return consulta({params:{id},user:{id:role,user_type:role==='admin'?'admin':'tourist'}},response,()=>{res.statusCode=500;res.end()});
});
await new Promise(ok=>http.listen(0,'127.0.0.1',ok));
const url='http://127.0.0.1:'+http.address().port;
let browser;
try {
  browser=await chromium.launch({executablePath:await lambdaChromium.executablePath(),args:lambdaChromium.args.filter(a=>a!=='--single-process'),headless:true});
  for(const width of [390,1440]) {
    const context=await browser.newContext({viewport:{width,height:820}});
    const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
    for(const [tela,heading] of [['checkout','Pagamento da reserva'],['voucher','Prévia do voucher']]){
      await page.goto(url+'/?tela='+tela);
      await page.getByRole('heading',{name:heading}).waitFor();
      const body=await page.locator('body').innerText();
      assert.match(body,/67,50/);assert.match(body,/382,50/);
      assert.equal(await page.getByRole('button',{name:'Pagar'}).count(),0);
    }
    await page.goto(url+'/?tela=ordem&perfil=admin');
    await page.getByRole('button',{name:'Prévia da ordem de serviço'}).click();
    await page.getByText('Ordem de serviço · homologação').waitFor();
    assert.match(await page.locator('body').innerText(),/Sinal ainda não confirmado/);
    assert.match(await page.locator('body').innerText(),/382,50/);
    await page.goto(url+'/?tela=voucher&prova=sim');
    await page.getByText(/Sinal online ao Turiva:.*confirmado em teste/).waitFor();
    assert.match(await page.locator('body').innerText(),/382,50/);
    await page.goto(url+'/?tela=ordem&perfil=admin&prova=sim');
    await page.getByRole('button',{name:'Prévia da ordem de serviço'}).click();
    await page.getByText(/Sinal ao Turiva:.*confirmado em teste/).waitFor();
    assert.match(await page.locator('body').innerText(),/382,50/);
    await page.goto(url+'/?tela=voucher&perfil=outra&prova=sim');
    await page.getByRole('alert').waitFor();
    assert.doesNotMatch(await page.locator('body').innerText(),/67,50|382,50/);
    await page.goto(url+'/?tela=ordem&perfil=outra');
    await page.getByRole('button',{name:'Prévia da ordem de serviço'}).click();
    await page.getByText('Prévia indisponível para esta reserva.').waitFor();
    assert.doesNotMatch(await page.locator('body').innerText(),/67,50|382,50/);
    assert.deepEqual(errors,[]);
    await context.close();
    console.log(width+'px: checkout, voucher, ordem Admin e negativas passaram');
  }
} finally { await browser?.close();await new Promise(ok=>http.close(ok)); }
