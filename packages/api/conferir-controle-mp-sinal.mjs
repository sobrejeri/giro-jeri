// Prova de acesso ao extrato de TESTE do Mercado Pago. Não carrega .env nem fala com o Supabase.
import {pathToFileURL} from 'node:url';
import {criarLeitorPagamentoMpHml} from './src/services/leitorPagamentoMpHml.js';
const somenteLeitura={alteraReserva:false,emissaoHabilitada:false};
const falha=motivo=>({pronto:false,motivo,...somenteLeitura});
const idValido=v=>typeof v==='string'&&/^\d{1,32}$/.test(v);
export async function conferirControleMp({recebedorId,pagamentoId,token,fetchImpl}){
  if(!idValido(recebedorId)||!idValido(pagamentoId)) return falha('informe_recebedor_e_pagamento_de_teste');
  if(typeof token!=='string'||!/^[-A-Za-z0-9_]{15,256}$/.test(token)) return falha('credencial_de_teste_ausente_ou_invalida');
  let p;
  try { p=await criarLeitorPagamentoMpHml({token,fetchImpl})(pagamentoId); }
  catch { return falha('consulta_ao_provedor_inconclusiva'); }
  if(p.live_mode!==false||String(p.id??'')!==pagamentoId||String(p.collector_id??'')!==recebedorId||p.currency_id!=='BRL')
    return falha('pagamento_nao_e_de_teste_da_conta_esperada');
  return {pronto:true,escopo:'consulta_de_teste_confirmada',...somenteLeitura};
}

// A lista é indicativa da conta; não habilita débito nem substitui homologação por BIN.
export async function consultarDebitoMpTeste({recebedorId,pagamentoId,token,fetchImpl=globalThis.fetch}){
  const controle=await conferirControleMp({recebedorId,pagamentoId,token,fetchImpl});
  if(!controle.pronto)return controle;
  try{
    const r=await fetchImpl('https://api.mercadopago.com/v1/payment_methods',{
      method:'GET',redirect:'error',signal:AbortSignal.timeout(5000),
      headers:{Accept:'application/json',Authorization:'Bearer '+token},
    });
    if(!r.ok)throw Error();
    const dados=await r.json();
    if(!Array.isArray(dados))throw Error();
    const ids=[...new Set(dados.filter(m=>m?.status==='active'&&m.payment_type_id==='debit_card'&&
      typeof m.id==='string'&&/^[a-z0-9_]{1,40}$/.test(m.id)).map(m=>m.id))].sort();
    return {pronto:true,escopo:'catalogo_debito_teste',debitoReportado:ids.length>0,metodos:ids,...somenteLeitura};
  }catch{return falha('catalogo_de_teste_inconclusivo');}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [ack,recebedorId,pagamentoId,...extras]=process.argv.slice(2);
  let out;
  if(!['--somente-teste','--listar-debito'].includes(ack)||extras.length||!idValido(recebedorId)||!idValido(pagamentoId)||process.stdin.isTTY) {
    out=falha('uso_invalido_consulte_o_guia_de_homologacao');
  } else {
    let token='';
    process.stdin.setEncoding('utf8');
    for await(const trecho of process.stdin){token+=trecho;if(token.length>260){token='';break;}}
    const consultar=ack==='--listar-debito'?consultarDebitoMpTeste:conferirControleMp;
    out=await consultar({recebedorId,pagamentoId,token:token.trim()});
  }
  console.log(JSON.stringify(out));
  if(!out.pronto)process.exitCode=1;
}
