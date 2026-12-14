// Serviço descartável Render. Não carrega o app Turiva, configurações de produção ou Supabase.
import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';
import {criarControleCartao} from './criar-controle-mp-sinal.mjs';
const MODO='somente_cartao_ficticio_6750';
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function configuracaoControleRender(env,agora=Date.now()){
  if(env.TURIVA_SINAL_CONTROLE_ARMADO!==MODO||
    env.SUPABASE_URL||env.DATABASE_URL||env.MP_ACCESS_TOKEN||env.MERCADO_PAGO_ACCESS_TOKEN||
    env.MERCADOPAGO_ACCESS_TOKEN||env.PAGARME_SECRET_KEY) return null;
  const ate=Date.parse(env.TURIVA_SINAL_CONTROLE_ATE??'');
  if(!Number.isFinite(ate)||ate<=agora||ate>agora+15*60_000||
    !uuid.test(env.TURIVA_SINAL_CONTROLE_TENTATIVA??'')||
    !/^\d{1,32}$/.test(env.TURIVA_SINAL_MP_RECEBEDOR_HML??'')||
    !env.TURIVA_SINAL_CONTROLE_EMAIL||!env.TURIVA_SINAL_MP_ACCESS_TOKEN_HML) return null;
  return {credencial:env.TURIVA_SINAL_MP_ACCESS_TOKEN_HML,recebedorId:env.TURIVA_SINAL_MP_RECEBEDOR_HML,
    emailTeste:env.TURIVA_SINAL_CONTROLE_EMAIL,tentativaId:env.TURIVA_SINAL_CONTROLE_TENTATIVA};
}
export function criarServidorControle({env=process.env,executar=criarControleCartao,log=console.log}={}){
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
      const r=await executar(cfg);
      log(JSON.stringify({controle:r.ok?'confirmado':'inconclusivo',modo:'teste',
        ...(r.ok?{pagamentoId:r.pagamentoId,valorCentavos:r.valorCentavos}:{motivo:r.motivo})}));
    }catch{log(JSON.stringify({controle:'inconclusivo',modo:'teste'}));}
  });
  return server;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
  criarServidorControle().listen(Number(process.env.PORT||10000),'0.0.0.0');
