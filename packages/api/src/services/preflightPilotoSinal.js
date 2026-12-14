// Verificação de somente leitura; não faz requisições de emissão.
// O prefixo da credencial não identifica o ambiente. O operador seleciona
// Teste no painel e o preflight também confere um pagamento-controle de teste.
import { configuracaoAceiteSinal } from './confirmacaoSinalHml.js';
function origins(u) {
  try { const x=new URL(u); return x.protocol==='https:' && x.origin===u ? x : null; } catch { return null; }
}
export function lerConfiguracaoPilotoSinal(env) {
  if(env.TURIVA_SINAL_MP_LEITURA_HML!=='true') return null;
  const cfg=configuracaoAceiteSinal(env);
  const origem=origins(env.TURIVA_SINAL_ORIGEM_HML);
  if(!cfg || !origem || origem.hostname==='turivabrasil.com' ||
     origem.hostname.endsWith('.turivabrasil.com') || origem.hostname==='giro-jeri-api.onrender.com' ||
     ['MP_ACCESS_TOKEN','MERCADO_PAGO_ACCESS_TOKEN','MERCADOPAGO_ACCESS_TOKEN','PAGARME_SECRET_KEY']
       .some(k=>Boolean(env[k])) ||
     !/^\d+$/.test(env.TURIVA_SINAL_MP_RECEBEDOR_HML??'') ||
     !/^\d+$/.test(env.TURIVA_SINAL_MP_CONTROLE_HML??'')) return null;
  return {...cfg,origem:origem.origin,recebedorId:env.TURIVA_SINAL_MP_RECEBEDOR_HML,
    pagamentoControleId:env.TURIVA_SINAL_MP_CONTROLE_HML};
}
export async function verificarPilotoSinal({env,buscarPagamentoControle}) {
  const cfg=lerConfiguracaoPilotoSinal(env);
  if(!cfg) return {pronto:false,motivo:'ambiente_sem_isolamento_comprovado'};
  if(!env.TURIVA_SINAL_MP_ACCESS_TOKEN_HML || typeof buscarPagamentoControle!=='function')
    return {pronto:false,motivo:'credencial_de_teste_ausente'};
  let r;
  try { r=await buscarPagamentoControle(cfg.pagamentoControleId); }
  catch { return {pronto:false,motivo:'consulta_de_teste_inconclusiva'}; }
  if(String(r?.id??'')!==cfg.pagamentoControleId || r.live_mode!==false ||
     String(r.collector_id??'')!==cfg.recebedorId || r.currency_id!=='BRL') {
    return {pronto:false,motivo:'pagamento_controle_nao_corresponde_a_conta_de_teste'};
  }
  // Este resultado não é uma autorização para emitir; a rota de emissão
  // permanece inexistente. Sem devolver credencial, resposta crua nem ID.
  return {pronto:true,modo:'teste_confirmado_somente_leitura',emissaoHabilitada:false};
}
