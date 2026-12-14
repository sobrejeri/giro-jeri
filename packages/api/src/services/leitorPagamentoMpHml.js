// Transporte de somente leitura do piloto. Sem criação de pagamentos ou log do provedor.
export function criarLeitorPagamentoMpHml({token,fetchImpl=globalThis.fetch}) {
  if(typeof token!=='string' || !token.trim() || typeof fetchImpl!=='function') throw new Error('Leitor de teste indisponível');
  return async (id)=>{
    if(typeof id!=='string' || !/^\d{1,32}$/.test(id)) throw new Error('Identificador de teste inválido');
    try {
      const r=await fetchImpl('https://api.mercadopago.com/v1/payments/'+id,{
        method:'GET',redirect:'error',signal:AbortSignal.timeout(5000),
        headers:{Accept:'application/json',Authorization:'Bearer '+token},
      });
      if(!r.ok) throw new Error();
      const p=await r.json();
      if(!p || Array.isArray(p) || typeof p!=='object') throw new Error();
      return Object.fromEntries(['id','live_mode','collector_id','currency_id','external_reference','transaction_amount',
        'payment_type_id','payment_method_id','installments','status','transaction_amount_refunded','date_approved']
        .filter(k=>Object.hasOwn(p,k)).map(k=>[k,p[k]]));
    } catch {
      throw new Error('Consulta de teste inconclusiva');
    }
  };
}
