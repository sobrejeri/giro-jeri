// Contrato de /v1/payments para o sinal em homologação. Não configura nem
// procura credenciais. O chamador deve fornecer cliente exclusivo de teste.
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const MIN=60_000;
const momento=(n)=>typeof n==='number' && Number.isSafeInteger(n);

export function prepararGatewaySinal({pedido,pagador,cartao,agoraMs,agendaAteMs,maxParcelas=1}) {
  if(!uuid.test(pedido?.chaveIdempotencia??'') ||
     pedido.referencia !== `sinal:${pedido.chaveIdempotencia}` ||
     !Number.isSafeInteger(pedido.valorCentavos) || pedido.valorCentavos<1) throw new Error('Tentativa inválida');
  if(!momento(agoraMs) || !momento(agendaAteMs) || agendaAteMs<=agoraMs) throw new Error('Agenda sem janela de pagamento');
  if(typeof pagador?.email !== 'string' || !pagador.email.includes('@')) throw new Error('Comprador inválido');
  const tipo=pagador.documento?.type, numero=pagador.documento?.number;
  if(typeof numero !== 'string' || !((tipo==='CPF' && /^\d{11}$/.test(numero)) ||
      (tipo==='CNPJ' && /^\d{14}$/.test(numero)))) throw new Error('Documento do comprador inválido');
  const amount=pedido.valorCentavos/100;
  if(!/^\d+(?:\.\d{1,2})?$/.test(String(amount)) || Math.round(amount*100)!==pedido.valorCentavos) throw new Error('Valor inválido');
  const body={transaction_amount:amount,description:'Turiva - sinal de reserva',
    external_reference:pedido.referencia,payer:{email:pagador.email,identification:{type:tipo,number:numero}}};
  if(pedido.metodo==='pix') {
    // 31 min de validade e mais 5 min reservados para conciliação.
    const vence=agoraMs + 31*MIN;
    if(vence+5*MIN>agendaAteMs) throw new Error('Agenda não comporta validade do Pix');
    Object.assign(body,{payment_method_id:'pix',date_of_expiration:new Date(vence).toISOString()});
  } else if(pedido.metodo==='credit_card') {
    if(typeof cartao?.token !== 'string' || !cartao.token ||
      !/^[a-z0-9_]+$/i.test(cartao.metodoId??'') || cartao.metodoId.toLowerCase()==='pix' ||
      !Number.isSafeInteger(cartao.parcelas) || !Number.isSafeInteger(maxParcelas) ||
      cartao.parcelas<1 || cartao.parcelas>maxParcelas || maxParcelas>12) throw new Error('Cartão inválido');
    Object.assign(body,{payment_method_id:cartao.metodoId,installments:cartao.parcelas,token:cartao.token});
  } else throw new Error('Meio inválido');
  return {body,requestOptions:{idempotencyKey:pedido.chaveIdempotencia}};
}

export function criarGatewaySinalHomologacao({client,isolado,recebedorId}) {
  if(isolado!==true || typeof client?.create!=='function' || !/^\d+$/.test(String(recebedorId??''))) throw new Error('Cliente de teste não configurado');
  return async (args)=>{
    const payload=prepararGatewaySinal(args);
    const r=await client.create(payload);
    const tipo=args.pedido.metodo==='pix'?'bank_transfer':'credit_card';
    if(!r?.id || r.live_mode!==false || String(r.collector_id??'')!==String(recebedorId) ||
       r.external_reference!==payload.body.external_reference || r.currency_id!=='BRL' ||
       r.payment_type_id!==tipo || r.transaction_amount!==payload.body.transaction_amount ||
       r.payment_method_id!==payload.body.payment_method_id ||
       (tipo==='credit_card' && r.installments!==payload.body.installments)) throw new Error('Resposta precisa de revisão');
    // Não devolve documento, token ou QR aqui. Somente conciliação pode marcar pago.
    return {id:String(r.id)};
  };
}
