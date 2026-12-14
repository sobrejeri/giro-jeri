// Somente no terminal de homologação, com segredos injetados pelo ambiente.
import {verificarPilotoSinal} from './src/services/preflightPilotoSinal.js';
import {criarLeitorPagamentoMpHml} from './src/services/leitorPagamentoMpHml.js';
const env=process.env;
const r=await verificarPilotoSinal({env,buscarPagamentoControle:async id=>
  criarLeitorPagamentoMpHml({token:env.TURIVA_SINAL_MP_ACCESS_TOKEN_HML})(id)});
console.log(JSON.stringify(r));
if(!r.pronto) process.exitCode=1;
