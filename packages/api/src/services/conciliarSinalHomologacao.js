// Concilia somente com consulta autenticada do Mercado Pago de teste.
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const dinheiro = (v) => {
  const m=/^(\d+)(?:\.(\d{1,2}))?$/.exec(String(v));
  if(!m) return null;
  const n=Number(BigInt(m[1])*100n+BigInt((m[2]||'').padEnd(2,'0')));
  return Number.isSafeInteger(n)?n:null;
};
const revisao=(motivo)=>({estado:'revisao',motivo});

export function criarConciliadorSinal({buscarPagamentoDoTeste, recebedorId}) {
  if(typeof buscarPagamentoDoTeste!=='function' || !/^\d+$/.test(String(recebedorId??''))) throw new Error('Conta de teste indefinida');
  return async ({tentativa, plano, idExterno, aprovadoAteMs, agendaProtegida})=>{
    if(!uuid.test(tentativa?.id??'') || tentativa.ambiente!=='homologacao' ||
       !['pix','credit_card'].includes(tentativa.metodo) || tentativa.gateway!=='mercado_pago' || tentativa.moeda!=='BRL' ||
       plano?.bookingId!==tentativa.bookingId || plano?.modelo!=='sinal_online_saldo_presencial' ||
       tentativa.valorCentavos!==plano.sinalOnlineCentavos || !Number.isSafeInteger(tentativa.valorCentavos) ||
       tentativa.valorCentavos<1 || !/^\d+$/.test(String(idExterno??''))) return revisao('tentativa_incompativel');
    let r;
    try { r=await buscarPagamentoDoTeste(String(idExterno)); } catch { return revisao('consulta_inconclusiva'); }
    if(!r) return revisao('consulta_inconclusiva');
    const ehPix=tentativa.metodo==='pix';
    if(String(r.id)!==String(idExterno) || r.live_mode!==false ||
       String(r.collector_id??'')!==String(recebedorId) || r.currency_id!=='BRL' ||
       r.external_reference!==`sinal:${tentativa.id}` || dinheiro(r.transaction_amount)!==tentativa.valorCentavos ||
       (ehPix ? r.payment_type_id!=='bank_transfer' || r.payment_method_id!=='pix' :
         r.payment_type_id!=='credit_card' || r.installments!==tentativa.parcelas)) return revisao('pagamento_incompativel');
    if(['pending','in_process','authorized'].includes(r.status)) return {estado:'pendente'};
    if(r.status!=='approved' || dinheiro(r.transaction_amount_refunded??0)!==0) return revisao('nao_aprovado_ou_estornado');
    const aprovadoMs=Date.parse(r.date_approved??'');
    if(!Number.isSafeInteger(aprovadoAteMs) || !Number.isFinite(aprovadoMs) ||
       aprovadoMs>aprovadoAteMs || agendaProtegida!==true) return revisao('prazo_ou_agenda');
    return {estado:'sinal_pago_em_teste',tentativaId:tentativa.id,valorCentavos:tentativa.valorCentavos,moeda:'BRL'};
  };
}
