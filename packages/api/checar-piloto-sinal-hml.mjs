// Executar somente no serviço/terminal de homologação, com segredos injetados pelo ambiente.
import {MercadoPagoConfig,Payment} from 'mercadopago';
import {verificarPilotoSinal} from './src/services/preflightPilotoSinal.js';
const r=await verificarPilotoSinal({env:process.env,buscarPagamentoControle:async (id)=>{
  const cfg=new MercadoPagoConfig({accessToken:process.env.TURIVA_SINAL_MP_ACCESS_TOKEN_HML});
  return new Payment(cfg).get({id});
}});
console.log(JSON.stringify(r));
if(!r.pronto) process.exitCode=1;
