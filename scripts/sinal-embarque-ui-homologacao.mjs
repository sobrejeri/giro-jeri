// Ensaio local da UI: componentes e handlers do projeto, perfis e persistência fictícios.
// Rode da raiz com react, react-dom, @tanstack/react-query, esbuild,
// playwright-core e @sparticuz/chromium disponíveis.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {build} from 'esbuild';
import {chromium} from 'playwright-core';
import lambdaChromium from '@sparticuz/chromium';
import {criarPreviaOrdemSinal} from '../packages/api/src/services/previaOrdemSinal.js';
import {criarEmbarqueSinalHml} from '../packages/api/src/services/embarqueSinalHml.js';
const arquivo=fs.readFileSync('packages/operador/src/pages/Reservas.jsx','utf8');
const inicio=arquivo.indexOf('function RegistrarEmbarqueSinalHml');
const fim=arquivo.indexOf('function ConfirmacaoSinalHml',inicio);
assert(inicio>=0&&fim>inicio);
const id='10000000-0000-4000-8000-000000000001', admin='20000000-0000-4000-8000-000000000001';
const helpers=fs.readFileSync('packages/operador/src/lib/api.js','utf8').split('\n')
 .filter(x=>/^  (registrarEmbarqueSinalHml|previaOrdemSinal):/.test(x)).join('\n');
assert.equal(helpers.split('\n').length,2);
const codigo=`
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {QueryClient,QueryClientProvider,useQuery,useMutation} from '@tanstack/react-query';
const params=new URLSearchParams(location.search), id=${JSON.stringify(id)};
async function request(path,opts={}){
  const r=await fetch(path+'?'+params,{method:opts.method,headers:{'Content-Type':'application/json'},body:JSON.stringify(opts.body)});
  const dados=await r.json(); if(!r.ok) throw Error(dados.error); return dados;
}
const api={${helpers}};
${arquivo.slice(inicio,fim)}
createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient()}><PreviaOrdemServico id={id} mostrarEmbarque={params.get('perfil')==='admin'}/></QueryClientProvider>);
`;
const bundle=await build({stdin:{contents:codigo,resolveDir:process.cwd(),loader:'jsx'},bundle:true,write:false});
const ordem=criarPreviaOrdemSinal({ligado:()=>true,lerPlano:async()=>({booking_id:id,total_centavos:45000,sinal_centavos:6750,saldo_centavos:38250,gateway:'mercado_pago',currency:'BRL',presencial_momento:'embarque'})});
let registros=0, pedidos=0;
const server=createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost'), papel=url.searchParams.get('perfil');
 if(url.pathname==='/bundle.js'){res.setHeader('content-type','text/javascript');return res.end(bundle.outputFiles[0].contents);}
 if(url.pathname==='/'){res.setHeader('content-type','text/html; charset=utf-8');return res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script src="/bundle.js"></script>');}
 const response={set(k,v){res.setHeader(k,v)},status(s){res.statusCode=s;return this},json(o){res.setHeader('content-type','application/json');res.end(JSON.stringify(o));}};
 if(url.pathname==='/api/operator/bookings/'+id+'/sinal-ordem-preview')return ordem({params:{id},user:{user_type:papel,id:admin}},response,()=>response.status(500).json({error:'Erro inesperado'}));
 if(url.pathname!=='/api/operator/bookings/'+id+'/sinal-embarque-hml'||req.method!=='POST')return response.status(404).json({error:'Indisponível'});
 pedidos++;
 const chunks=[];for await(const chunk of req) chunks.push(chunk);
 const handler=criarEmbarqueSinalHml({getConfig:()=>({bookingId:id}),registrar:async entrada=>{
  assert.deepEqual(entrada,{p_booking_id:id,p_admin_id:admin,p_conferido:true});
  if(url.searchParams.get('sinal')==='pendente') throw Object.assign(new Error('pendente'),{code:'22023'});
  registros++;return {booking_id:id,registrado_em:'2026-12-14T12:00:00Z'};
 }});
 await handler({params:{id},user:{user_type:papel,id:admin},body:JSON.parse(Buffer.concat(chunks))},response,()=>response.status(500).json({error:'Erro inesperado'}));
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
let browser;
try {
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||await lambdaChromium.executablePath(),args:lambdaChromium.args.filter(a=>a!=='--single-process'),headless:true});
 for(const width of [390,1440]){
  const pagina=await browser.newPage({viewport:{width,height:820}}), base='http://127.0.0.1:'+server.address().port;
  const abrir=async query=>{await pagina.goto(base+'/?'+query);await pagina.getByRole('button',{name:'Prévia da ordem de serviço'}).click();};
  const erros=[]; pagina.on('pageerror',e=>erros.push(e.message));
  const botao=pagina.getByRole('button',{name:'Registrar embarque de teste'});
  await abrir('perfil=admin&sinal=pendente');
  await botao.waitFor();
  assert(await botao.isDisabled());
  await pagina.getByRole('checkbox').check(); await botao.click();
  await pagina.getByRole('alert').filter({hasText:'sinal ainda não foi confirmado'}).waitFor();
  const antes=registros, reqAntes=pedidos;
  await abrir('perfil=admin'); await pagina.getByRole('checkbox').check(); await botao.click();
  await pagina.getByText('Embarque de teste registrado. O saldo presencial não foi marcado como pago.',{exact:true}).waitFor();
  assert(await botao.isDisabled()); assert.equal(registros,antes+1); assert.equal(pedidos,reqAntes+1);
  await pagina.getByText(/Saldo direto ao prestador.*382,50/).waitFor();
  await abrir('perfil=operador'); await pagina.getByText('Prévia indisponível para esta reserva.').waitFor();
  assert.equal(await botao.count(),0);assert.equal(pedidos,reqAntes+1);assert.deepEqual(erros,[]);
  console.log(width+' px: confirmação explícita, sinal pendente, embarque e perfil não-admin passaram.');
  await pagina.close();
 }
} finally {await browser?.close();await new Promise(ok=>server.close(ok));}
