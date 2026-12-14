// Serviço descartável Render. Não carrega o app Turiva, configurações de produção ou Supabase.
import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';
import {criarControlePix} from './criar-controle-pix-mp-sinal.mjs';
import {criarControleCartao} from './criar-controle-mp-sinal.mjs';
import {conferirEvidenciasMpSinal} from './conferir-evidencias-mp-sinal.mjs';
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
export function criarServidorControle({env=process.env,executar=criarControleCartao,executarPix=criarControlePix,executarReplay=conferirEvidenciasMpSinal,log=console.log}={}){
  let iniciou=false;
  const server=createServer((req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Type','application/json; charset=utf-8');
    res.setHeader('X-Robots-Tag','noindex, nofollow');
    if(req.method==='GET'&&req.url==='/healthz') return res.end(JSON.stringify({
      ok:true,servico:'turiva-sinal-controle-hml',checkout:false,operacaoReal:false,versao:env.RENDER_GIT_COMMIT||null,
    }));
    res.statusCode=404;return res.end('{"error":"indisponivel"}');
  });
  server.on('listening',async()=>{
    if(iniciou)return;
    iniciou=true;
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
