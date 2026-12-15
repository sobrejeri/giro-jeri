import {criarAcaoOrdemSinalAgendaHml} from './ordemSinalAgendaHml.js';
import {criarAcaoOrdemSinalHml} from './ordemSinalHml.js';
import {criarPedidoCancelamentoSinalHml,criarLeituraAdminCancelamentoSinalHml,criarEncaminhamentoCancelamentoSinalHml,criarRegistroSaldoPresencialSinalHml} from './pedidoCancelamentoSinalHml.js';
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function configCancelamentoSinalHml(env=process.env) {
  // A rota só existe em teste, com Supabase local, fixture exata e aceite explícito.
  if(env.NODE_ENV!=='test'||env.TURIVA_CANCELAMENTO_SINAL_HML!=='1'||!UUID.test(env.TURIVA_CANCELAMENTO_SINAL_FIXTURE_ID??''))return null;
  if(env.SUPABASE_URL!=='http://127.0.0.1:54321')return null;
  return {ambiente:'homologacao_isolada',reservaId:env.TURIVA_CANCELAMENTO_SINAL_FIXTURE_ID};
}
export function montarRotasCancelamentoSinalHml(router,{authenticate,db,conciliarOrdemAgenda,env=process.env}) {
  const configurar=()=>configCancelamentoSinalHml(env);
  if(!configurar())return false;
  const rpc=n=>async args=>{
    const {data,error}=await db.rpc(n,args);
    if(error)throw error;
    return data;
  };
  const caminho='/:id/sinal-hml/pedido-cancelamento';
  router.post(caminho,authenticate,criarPedidoCancelamentoSinalHml({configurar,registrar:rpc('solicitar_cancelamento_sinal_hml')}));
  router.get(caminho,authenticate,criarLeituraAdminCancelamentoSinalHml({configurar,ler:rpc('ler_pedido_cancelamento_sinal_hml')}));
  router.post(caminho+'/encaminhar',authenticate,criarEncaminhamentoCancelamentoSinalHml({configurar,encaminhar:rpc('encaminhar_cancelamento_sinal_hml')}));
  router.post('/:id/sinal-hml/saldo-presencial',authenticate,criarRegistroSaldoPresencialSinalHml({configurar,registrar:rpc('registrar_saldo_presencial_sinal_hml')}));
  const ordem='/:id/sinal-hml/ordem';
  router.get(ordem,authenticate,criarAcaoOrdemSinalHml({configurar,rpc:rpc('ler_ordem_sinal_hml'),acao:'ler'}));
  router.post(ordem,authenticate,criarAcaoOrdemSinalHml({configurar,rpc:rpc('gerar_ordem_sinal_hml'),acao:'gerar'}));
  router.post(ordem+'/execucao',authenticate,criarAcaoOrdemSinalHml({configurar,rpc:rpc('registrar_execucao_sinal_hml'),acao:'executar'}));
  if(env.TURIVA_ORDEM_SINAL_AGENDA_HML==='1' && /^[1-9][0-9]{0,19}$/.test(env.TURIVA_ORDEM_AGENDA_PAGAMENTO_HML??'')
      && typeof conciliarOrdemAgenda==='function'){
    const path='/:id/sinal-hml/ordem-agenda';
    const args={configurar,pagamento:env.TURIVA_ORDEM_AGENDA_PAGAMENTO_HML,conciliar:conciliarOrdemAgenda,
      emitir:rpc('emitir_ordem_sinal_agenda_hml'),ler:rpc('ler_ordem_sinal_agenda_hml')};
    router.get(path,authenticate,criarAcaoOrdemSinalAgendaHml({...args,gerar:false}));
    router.post(path,authenticate,criarAcaoOrdemSinalAgendaHml({...args,gerar:true}));
  }
  return true;
}
