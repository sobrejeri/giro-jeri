// Serviço descartável Render. Não carrega o app Turiva, configurações de produção ou Supabase.
import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';
import {criarControlePix} from './criar-controle-pix-mp-sinal.mjs';
import {criarControleCartao} from './criar-controle-mp-sinal.mjs';
import {conferirEvidenciasMpSinal} from './conferir-evidencias-mp-sinal.mjs';
import {criarWebhookSinalHml} from './src/services/webhookSinalHml.js';
import {criarLeitorPagamentoMpHml} from './src/services/leitorPagamentoMpHml.js';
const WEBHOOK='/webhooks/mercado-pago/teste-sinal';
const FIXTURE='10000000-0000-4000-8000-000000000002';
const REPLAY='somente_leitura_evidencias';
const MODO='somente_cartao_ficticio_6750';
const PIX='somente_pix_ficticio_6750';
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function configuracaoControleRender(env,agora=Date.now()){
  const modo=env.TURIVA_SINAL_CONTROLE_ARMADO;
  if(![MODO,PIX,REPLAY].includes(modo)||
    env.SUPABASE_URL||env.DATABASE_URL||env.MP_ACCESS_TOKEN||env.MERCADO_PAGO_ACCESS_TOKEN||
    env.MERCADOPAGO_ACCESS_TOKEN||env.PAGARME_SECRET_KEY) return null;
  const ate=Date.parse(env.TURIVA_SINAL_CONTROLE_ATE??'');
  if(!Number.isFinite(ate)||ate<=agora||ate>agora+15*60_000||
    !uuid.test(env.TURIVA_SINAL_CONTROLE_TENTATIVA??'')||
    !/^\d{1,32}$/.test(env.TURIVA_SINAL_MP_RECEBEDOR_HML??'')||
    !env.TURIVA_SINAL_CONTROLE_EMAIL||!env.TURIVA_SINAL_MP_ACCESS_TOKEN_HML) return null;
  if([PIX,REPLAY].includes(modo)&&!/^\d{1,32}$/.test(env.TURIVA_SINAL_PIX_CONTROLE_CARTAO??''))return null;
  if(modo===REPLAY&&!/^\d{1,32}$/.test(env.TURIVA_SINAL_LEITURA_CONTROLE_PIX??''))return null;
  return {modo:modo===REPLAY?'replay':modo===PIX?'pix':'credit_card',controlePixId:env.TURIVA_SINAL_LEITURA_CONTROLE_PIX,controleCartaoId:env.TURIVA_SINAL_PIX_CONTROLE_CARTAO,credencial:env.TURIVA_SINAL_MP_ACCESS_TOKEN_HML,recebedorId:env.TURIVA_SINAL_MP_RECEBEDOR_HML,
    emailTeste:env.TURIVA_SINAL_CONTROLE_EMAIL,tentativaId:env.TURIVA_SINAL_CONTROLE_TENTATIVA};
}
// Recepção exclusivamente observacional de UM Pix já existente. Sem escrita em agenda ou pagamento.
function conferirConfigWebhook(env,agora){
  if(env.TURIVA_SINAL_CONTROLE_ARMADO!=='desligado'||temVinculoReal(env))return null;
  const ate=Date.parse(env.TURIVA_SINAL_WEBHOOK_ATE??'');
  if(!Number.isFinite(ate)||ate<=agora||ate>agora+15*60_000||
     !/^\d{1,32}$/.test(env.TURIVA_SINAL_LEITURA_CONTROLE_PIX??'')||
     !/^\d{1,32}$/.test(env.TURIVA_SINAL_MP_RECEBEDOR_HML??'')||
     !env.TURIVA_SINAL_MP_ACCESS_TOKEN_HML||
     (env.TURIVA_SINAL_MP_WEBHOOK_SECRET_HML??'').length<32)return null;
  return {bookingId:FIXTURE};
}
const temVinculoReal=env=>Boolean(env.SUPABASE_URL||env.DATABASE_URL||env.MP_ACCESS_TOKEN||env.MERCADO_PAGO_ACCESS_TOKEN||
  env.MERCADOPAGO_ACCESS_TOKEN||env.PAGARME_SECRET_KEY);

export function criarServidorControle({env=process.env,executar=criarControleCartao,executarPix=criarControlePix,executarReplay=conferirEvidenciasMpSinal,fetchImpl,log=console.log}={}){
  let iniciou=false;
  const configWebhook=()=>conferirConfigWebhook(env,Date.now());
  const webhook=criarWebhookSinalHml({obterConfiguracao:configWebhook,
    segredo:env.TURIVA_SINAL_MP_WEBHOOK_SECRET_HML,
    registrarRejeicao:motivo=>log(JSON.stringify({webhookRejeicao:motivo})),
    carregarFixture:async bookingId=>({reserva:{id:bookingId},tentativa:{bookingId},
      vinculo:{idExterno:env.TURIVA_SINAL_LEITURA_CONTROLE_PIX}}),
    async reconciliar(){
      let p;
      try{
        p=await criarLeitorPagamentoMpHml({token:env.TURIVA_SINAL_MP_ACCESS_TOKEN_HML,fetchImpl})(env.TURIVA_SINAL_LEITURA_CONTROLE_PIX);
      }catch{
        log(JSON.stringify({webhookTeste:'consulta_inconclusiva'}));
        return {motivo:'consulta_inconclusiva'};
      }
      const ok=p.live_mode===false&&String(p.id)===env.TURIVA_SINAL_LEITURA_CONTROLE_PIX&&
        String(p.collector_id)===env.TURIVA_SINAL_MP_RECEBEDOR_HML&&p.currency_id==='BRL'&&
        p.transaction_amount===67.5&&p.payment_type_id==='bank_transfer'&&p.payment_method_id==='pix'&&
        /^sinal:[0-9a-f-]{36}$/i.test(p.external_reference??'');
      const estado=ok&&p.status==='pending'?'pix_pendente':ok?'pix_outro_estado':'fora_do_teste';
      log(JSON.stringify({webhookTeste:estado,modo:'somente_leitura'}));
      return {estado};
    },
  });
  const server=createServer(async (req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Type','application/json; charset=utf-8');
    res.setHeader('X-Robots-Tag','noindex, nofollow');
    if(req.method==='GET'&&req.url==='/healthz') return res.end(JSON.stringify({
      ok:true,servico:'turiva-sinal-controle-hml',checkout:false,operacaoReal:false,versao:env.RENDER_GIT_COMMIT||null,
    }));
    if(req.url?.split('?')[0]===WEBHOOK&&configWebhook()){
      if(req.method==='POST'){
        try{
          const partes=[];
          let total=0;
          for await(const dados of req.iterator({destroyOnReturn:false})){
            total+=dados.length;
            if(total>4096){res.statusCode=413;res.end();req.resume();return;}
            partes.push(dados);
          }
          req.body=JSON.parse(Buffer.concat(partes).toString('utf8'));
        }catch{res.statusCode=400;return res.end();}
      }
      return webhook(req,{set(k,v){res.setHeader(k,v);},status(code){res.statusCode=code;return this;},end(){res.end();}});
    }
    res.statusCode=404;return res.end('{"error":"indisponivel"}');
  });
  server.on('listening',async()=>{
    if(iniciou)return;
    iniciou=true;
    if(env.TURIVA_SINAL_WEBHOOK_ATE&&env.TURIVA_SINAL_WEBHOOK_ATE!=='expirado'){
      const segredo=env.TURIVA_SINAL_MP_WEBHOOK_SECRET_HML??'';
      const disposicao=segredo.trim()==='PENDENTE'||!segredo.trim()?'assinatura_nao_salva'
        : segredo.trim().length<32?'assinatura_incompleta'
        : configWebhook()?'janela_aberta':'configuracao_incompleta';
      log(JSON.stringify({webhookConfiguracao:disposicao}));
    }
    const cfg=configuracaoControleRender(env);
    if(!cfg){log(JSON.stringify({controle:'desligado'}));return;}
    try{
      if(cfg.modo==='replay'){
        const r=await executarReplay(cfg);
        log(JSON.stringify({controle:'leitura',resultado:r}));
        return;
      }
      const r=await (cfg.modo==='pix'?executarPix:executar)(cfg);
      log(JSON.stringify({controle:r.ok?'confirmado':'inconclusivo',modo:'teste',metodo:cfg.modo,
        ...((r.ok||(cfg.modo==='pix'&&r.pagamentoId))?{pagamentoId:r.pagamentoId,valorCentavos:r.valorCentavos}:{}),
        ...(cfg.modo==='pix'?{estado:r.estado,qr:r.qr,copiaCola:r.copiaCola}:{}),...(!r.ok?{motivo:r.motivo}:{})}));
    }catch{log(JSON.stringify({controle:'inconclusivo',modo:'teste'}));}
  });
  return server;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
  criarServidorControle().listen(Number(process.env.PORT||10000),'0.0.0.0');
