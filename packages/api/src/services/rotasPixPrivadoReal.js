// Fronteira HTTPS e persistência do Pix privado. Não serve checkout público.
import {randomUUID} from 'node:crypto';
import {montarResumoFinanceiroPilotoSinal} from './resumoFinanceiroPilotoSinal.js';
import {criarEmissorPilotoReal,criarConciliadorPilotoReal} from './emitirPilotoSinalReal.js';
import {lerSinalMercadoPagoAssinado} from './webhookSinalHml.js';

const ID=/^[0-9]{1,32}$/;
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const MP='https://api.mercadopago.com/v1/payments';
const NOTIFICACAO='https://conteudo.turivabrasil.com/api/payments/sinal-piloto-real/notificacao';

// Delegação: só leitura do piloto 0003, nunca além da janela original.
function leitorDelegadoDaPrevia(c,user,agora){
  return c.reservaId==='52f31b45-8774-421c-8e75-ac3afca1624d' && agora<Date.parse('2026-12-15T10:36:51.231Z') &&
    user?.is_active===true && user.user_type==='admin' && user.id==='99dc2942-ddbe-407c-8e38-5398617eafa9';
}

export function configPilotoPixPrivadoReal(env,agora=Date.now()){
  if(env.TURIVA_SINAL_REAL_MODO!=='um_pix_privado_100')return null;
  let banco;
  try{banco=new URL(env.SUPABASE_URL);}catch{return null;}
  if(banco.origin!=='https://poqiioyadddbuxcohwjy.supabase.co')return null;
  const segredo=env.TURIVA_SINAL_REAL_WEBHOOK_SECRET_PILOTO??env.MERCADO_PAGO_WEBHOOK_SECRET;
  const {TURIVA_SINAL_REAL_RESERVA:reservaId,TURIVA_SINAL_REAL_ADMIN:adminId,TURIVA_SINAL_REAL_COMPRADOR:compradorId,
    TURIVA_SINAL_REAL_CONTROLE_MP:controleRealId,TURIVA_SINAL_REAL_RECEBEDOR_MP:recebedorId,
    TURIVA_SINAL_REAL_ATE:ate,MP_ACCESS_TOKEN:token}=env;
  const ateMs=Date.parse(ate??'');
  const reservasDeTeste=(env.TURIVA_HOMOLOGATION_BOOKING_IDS??'').split(',').map(x=>x.trim().toLowerCase());
  if(!reservasDeTeste.includes(reservaId?.toLowerCase())&&
    !(UUID.test(env.TURIVA_SINAL_REAL_HOMOLOGATION_BOOKING_ID??'')&&env.TURIVA_SINAL_REAL_HOMOLOGATION_BOOKING_ID===reservaId))return null;
  if(![reservaId,adminId,compradorId].every(x=>UUID.test(x??''))||adminId===compradorId||
     ![controleRealId,recebedorId].every(x=>ID.test(x??''))|| !Number.isSafeInteger(ateMs)||ateMs<=agora||
     ateMs-agora>90*60_000||!token?.trim()||!segredo?.trim()||segredo.trim().length<32)return null;
  return {modo:env.TURIVA_SINAL_REAL_MODO,reservaId,adminId,compradorId,controleRealId,recebedorId,token,segredo,ateMs};
}

function cpfValido(cpf){
  if(!/^\d{11}$/.test(cpf??'')||/^(\d)\1{10}$/.test(cpf))return false;
  const n=Array.from(cpf,Number);
  const dv=i=>{const s=n.slice(0,i).reduce((x,v,j)=>x+v*(i+1-j),0);const r=(s*10)%11;return r===10?0:r;};
  return dv(9)===n[9]&&dv(10)===n[10];
}
const formatoDataMp=ms=>new Date(ms).toISOString().replace(/Z$/,'+00:00');
function classificarFalhaMp(http,body){
  const causas=Array.isArray(body?.cause)?body.cause:[];
  const texto=causas.map(x=>typeof x?.description==='string'?x.description.slice(0,300):'').join(' ').slice(0,1600);
  if(/date.of.expiration|expirac|expiration/i.test(texto))return 'validade';
  if(/identification|documento|cpf/i.test(texto))return 'documento';
  if(/notification.url/i.test(texto))return 'notificacao';
  if(/payer|first.name|last.name/i.test(texto))return 'pagador';
  return http>=500?'provedor_indisponivel':http===429?'limite_provedor':'requisicao_rejeitada';
}

export function criarTransportePixPrivadoReal({token,pagador,fetchImpl=globalThis.fetch,diagnostico=()=>{}}){
  async function http(url,init={}){
    const r=await fetchImpl(url,{...init,redirect:'error',signal:AbortSignal.timeout(5000),
      headers:{Authorization:'Bearer '+token,Accept:'application/json',...init.headers}});
    if(!r.ok){
      if(init.method==='POST'){
        let b=null;
        try{b=await r.json();}catch{}
        diagnostico({etapa:'solicitacao_pix',http:r.status,motivo:classificarFalhaMp(r.status,b)});
      }
      throw new Error('Consulta ou submissão inconclusiva');
    }
    const p=await r.json();
    if(!p||Array.isArray(p)||typeof p!=='object')throw new Error('Resposta inválida');
    return {...p,qr_code:p.point_of_interaction?.transaction_data?.qr_code};
  }
  return {
    async ver(id){
      if(typeof id!=='string'||!ID.test(id))throw new Error('ID inválido');
      return http(MP+'/'+id,{method:'GET'});
    },
    async emitir({amount,referencia,venceEm,chaveIdempotencia,compradorId}){
      if(amount!==1||!UUID.test(chaveIdempotencia??'')||referencia!=='sinal-piloto-real:'+chaveIdempotencia||
        !UUID.test(compradorId??'')||!Number.isFinite(Date.parse(venceEm??''))||
        typeof pagador?.email!=='string'||!/^[^@\s]+@[^@\s]+$/.test(pagador.email)||
        !cpfValido(pagador?.cpf)||!pagador?.nome?.trim())throw new Error('Dados inválidos');
      const nomes=pagador.nome.trim().split(/\s+/);
      const first_name=nomes[0],last_name=nomes.slice(1).join(' ');
      return http(MP,{method:'POST',headers:{'Content-Type':'application/json','X-Idempotency-Key':chaveIdempotencia},
        body:JSON.stringify({transaction_amount:1,description:'Turiva Brasil - Pix privado de teste',
          payment_method_id:'pix',external_reference:referencia,notification_url:NOTIFICACAO,
          date_of_expiration:formatoDataMp(Date.parse(venceEm)),payer:{email:pagador.email,first_name,
            ...(last_name?{last_name}:{}),identification:{type:'CPF',number:pagador.cpf}}})});
    },
  };
}

// A reconciliação só usa o pagamento que o banco já vinculou ao titular.
export async function conferirPixPrivadoVinculado({db,c,fetchImpl,now=Date.now}){
  const rpc=async(n,args)=>{const {data,error}=await db.rpc(n,args);if(error)throw error;return data;};
  try{
    const estado=await rpc('ler_estado_pix_piloto_real',{p_reserva:c.reservaId,p_ator:c.compradorId});
    if(estado?.estado==='sinal_real_confirmado')return {estado:'sinal_real_confirmado'};
    if(estado?.estado!=='pix_privado_gerado')return {estado:'indisponivel'};
    const t=await rpc('ler_referencia_pix_piloto_titular',{p_reserva:c.reservaId,p_titular:c.compradorId});
    if(t?.reserva_id!==c.reservaId||!UUID.test(t.tentativa_id??'')||!ID.test(t.pagamento_id??''))return {estado:'indisponivel'};
    const mp=criarTransportePixPrivadoReal({token:c.token,fetchImpl});
    const conciliar=criarConciliadorPilotoReal({now,recebedorId:c.recebedorId,
      lerTentativaVinculada:async id=>{
        const v=await rpc('ler_vinculo_pix_piloto_real',{p_reserva:c.reservaId,p_pagamento:id});
        if(v?.reserva_id!==c.reservaId||v.tentativa_id!==t.tentativa_id)return null;
        return {reservaId:v.reserva_id,tentativaId:v.tentativa_id,gatewayId:v.pagamento_id,
          valorCentavos:v.valor_centavos,venceMs:Date.parse(v.vence_em??'')};
      },
      buscarPagamento:mp.ver,
      gravarProva:v=>rpc('registrar_prova_sinal_real_privado',{p_reserva:v.reservaId,p_tentativa:v.tentativaId,
        p_pagamento:v.gatewayId,p_aprovado_em:v.aprovadoEm}),
    });
    return conciliar({id:t.pagamento_id,consultaTitularAutorizada:true});
  }catch{return {estado:'em_revisao'};}
}

export async function conferirPixPrivadoNoArranque({db,env=process.env,fetchImpl,now=Date.now}){
  const c=configPilotoPixPrivadoReal(env,now());
  if(!c||env.TURIVA_SINAL_REAL_CONFERIR_RESERVA!==c.reservaId)return {estado:'desligado'};
  return conferirPixPrivadoVinculado({db,c,fetchImpl,now});
}

// Diagnóstico temporário e somente de leitura para um aviso de Pix já vinculado.
// Retorna somente códigos estáveis de prontidão; não devolve nomes ou valores da configuração.
export function estadoConfiguracaoAvisoPix(env,agora=Date.now()){
  const id=env.TURIVA_SINAL_REAL_DIAG_AVISO_ID, fim=Date.parse(env.TURIVA_SINAL_REAL_DIAG_AVISO_ATE??'');
  if(!id)return 'nao_solicitado';
  if(!Number.isFinite(fim)||fim<=agora||fim-agora>35*60_000)return 'janela_inativa';
  if(env.SUPABASE_URL?.replace(/\/$/,'')!=='https://poqiioyadddbuxcohwjy.supabase.co')return 'projeto_incompativel';
  if(!ID.test(id)||!UUID.test(env.TURIVA_SINAL_REAL_RESERVA??'')||
     env.TURIVA_SINAL_REAL_RESERVA!==env.TURIVA_SINAL_REAL_HOMOLOGATION_BOOKING_ID||
     !UUID.test(env.TURIVA_SINAL_REAL_COMPRADOR??''))return 'escopo_incompativel';
  const segredo=env.TURIVA_SINAL_REAL_WEBHOOK_SECRET_PILOTO??env.MERCADO_PAGO_WEBHOOK_SECRET;
  if(typeof segredo!=='string'||segredo.trim().length<32)return 'assinatura_nao_carregada';
  return env.TURIVA_SINAL_REAL_WEBHOOK_SECRET_PILOTO?'pronto_chave_isolada':'pronto_chave_geral';
}

export function configDiagnosticoAvisoPix(env,agora=Date.now()){
  const {TURIVA_SINAL_REAL_DIAG_AVISO_ID:id,TURIVA_SINAL_REAL_DIAG_AVISO_ATE:ate,
    TURIVA_SINAL_REAL_RESERVA:reserva,TURIVA_SINAL_REAL_HOMOLOGATION_BOOKING_ID:fixture,
    TURIVA_SINAL_REAL_COMPRADOR:comprador}=env;
  const segredo=env.TURIVA_SINAL_REAL_WEBHOOK_SECRET_PILOTO??env.MERCADO_PAGO_WEBHOOK_SECRET;
  const fim=Date.parse(ate??'');
  if(env.SUPABASE_URL?.replace(/\/$/,'')!=='https://poqiioyadddbuxcohwjy.supabase.co'||
    !ID.test(id??'')||!UUID.test(reserva??'')||reserva!==fixture||!UUID.test(comprador??'')||
    typeof segredo!=='string'||segredo.trim().length<32||!Number.isFinite(fim)||fim<=agora||fim-agora>35*60_000)return null;
  return {id,reserva,comprador,segredo};
}

function avisoDoDiagnostico(req,d){
  if(!d||req.body?.type!=='payment'||req.body?.live_mode!==true)return false;
  try{
    const qs=new URL(req.originalUrl??req.url,'http://local.invalid').searchParams.getAll('data.id');
    return qs.length<=1&&(qs[0]??String(req.body?.data?.id??''))===d.id;
  }catch{return false;}
}

export function diagnosticarAvisoPixNaRotaGeral(req,evento,env=process.env,now=Date.now,registrar=console.info){
  const d=configDiagnosticoAvisoPix(env,now());
  const aviso={body:evento,headers:req.headers,originalUrl:req.originalUrl??req.url};
  if(!avisoDoDiagnostico(aviso,d))return;
  let causa;
  const v=lerSinalMercadoPagoAssinado(aviso,{segredo:env.MERCADO_PAGO_WEBHOOK_SECRET,now,registrarRejeicao:m=>{causa=m;}});
  registrar('[pix-privado-aviso]',JSON.stringify({rota:'geral',estado:v.id?'assinatura_valida':causa??'formato_invalido'}));
}

export function criarRotasPixPrivadoReal({db,env=process.env,fetchImpl,now=Date.now,
  diagnostico=x=>console.info('[pix-privado-emissao]',JSON.stringify(x))}){
  const cfg=()=>configPilotoPixPrivadoReal(env,now());
  const rpc=async (n,args)=>{const {data,error}=await db.rpc(n,args);if(error)throw error;return data;};
  const ocultar=res=>res.status(404).json({error:'Piloto indisponível'});
  return {
    async emitir(req,res){
      res.set('Cache-Control','no-store');
      const c=cfg();
      if(!c||req.params.id!==c.reservaId||req.user?.id!==c.compradorId||req.user?.user_type!=='tourist')return ocultar(res);
      if(c.ateMs-now()<36*60_000)return res.status(409).json({error:'A janela de emissão terminou'});
      const pagador={email:req.user.email,cpf:req.body?.cpf,nome:req.user.full_name};
      if(!cpfValido(pagador.cpf)||typeof pagador.email!=='string'||!/^[^@\s]+@[^@\s]+$/.test(pagador.email)||!pagador.nome?.trim())
        return res.status(400).json({error:'Confira o CPF e o nome do titular antes de tentar'});
      const mp=criarTransportePixPrivadoReal({token:c.token,pagador,fetchImpl,diagnostico});
      const emitir=criarEmissorPilotoReal({config:cfg,now,diagnostico,
        lerControleReal:mp.ver,emitirPix:mp.emitir,
        reivindicar:({reservaId,adminId,tentativaId})=>rpc('reivindicar_sinal_real_privado',
          {p_reserva:reservaId,p_admin:adminId,p_tentativa:tentativaId}),
        vincular:({reservaId,tentativaId,gatewayId,venceu})=>rpc('vincular_sinal_real_privado',
          {p_reserva:reservaId,p_tentativa:tentativaId,p_pagamento:gatewayId,p_vence:new Date(venceu).toISOString()}),
      });
      const resultado=await emitir({reservaId:c.reservaId,adminId:c.adminId,tentativaId:randomUUID()});
      if(resultado.estado!=='pix_privado_gerado'){
        diagnostico({etapa:'resultado_emissao',estado:resultado.estado});
        return res.status(409).json({estado:resultado.estado});
      }
      return res.json({estado:resultado.estado,pixCopiaCola:resultado.codigo,valorCentavos:100});
    },
    async notificacao(req,res){
      res.set('Cache-Control','no-store');
      const d=configDiagnosticoAvisoPix(env,now());
      // O diagnóstico repete a validação real; não consulta a API do gateway e não grava prova.
      if(avisoDoDiagnostico(req,d)){
        let causa;
        const verificado=lerSinalMercadoPagoAssinado(req,{segredo:d.segredo,now,registrarRejeicao:m=>{causa=m;}});
        if(!verificado.id){
          diagnostico({etapa:'aviso_privado',estado:causa??'formato_invalido'});
          return res.status(verificado.status).end();
        }
        try{
          const confirmado=await rpc('pix_privado_ja_conciliado_para_diagnostico',{p_reserva:d.reserva,p_pagamento:d.id});
          if(confirmado!==true){
            diagnostico({etapa:'aviso_privado',estado:'vinculo_ou_prova_indisponivel'});
            return res.status(503).end();
          }
          diagnostico({etapa:'aviso_privado',estado:'assinatura_valida_pix_ja_confirmado'});
          return res.status(200).end();
        }catch{diagnostico({etapa:'aviso_privado',estado:'consulta_indisponivel'});return res.status(503).end();}
      }
      const c=cfg();
      if(!c)return res.status(404).end();
      let causa;
      const v=lerSinalMercadoPagoAssinado(req,{segredo:c.segredo,now,registrarRejeicao:m=>{causa=m;}});
      if(!v.id){
        // Sem cabeçalhos, IDs ou dados de cliente no log.
        diagnostico({etapa:'webhook_piloto_ativo',estado:causa??'formato_invalido'});
        return res.status(v.status).end();
      }
      if(req.body?.type!=='payment'||req.body?.live_mode===false)return res.status(200).end();
      const mp=criarTransportePixPrivadoReal({token:c.token,fetchImpl});
      const conciliar=criarConciliadorPilotoReal({now,recebedorId:c.recebedorId,
        lerTentativaVinculada:async id=>{
          const t=await rpc('ler_vinculo_pix_piloto_real',{p_reserva:c.reservaId,p_pagamento:id});
          return t&&{reservaId:t.reserva_id,tentativaId:t.tentativa_id,gatewayId:t.pagamento_id,
            valorCentavos:t.valor_centavos,venceMs:Date.parse(t.vence_em??'')};
        },
        buscarPagamento:mp.ver,
        gravarProva:t=>rpc('registrar_prova_sinal_real_privado',{p_reserva:t.reservaId,p_tentativa:t.tentativaId,
          p_pagamento:t.gatewayId,p_aprovado_em:t.aprovadoEm}),
      });
      const r=await conciliar({id:v.id,notificacaoAutenticada:true});
      diagnostico({etapa:'webhook_piloto_ativo',estado:r.estado});
      // Reentrega se associação ainda não chegou ou consulta/gravação inconclusiva.
      return res.status(['em_revisao','indisponivel'].includes(r.estado)?503:200).end();
    },
    async conferir(req,res){
      res.set('Cache-Control','no-store');
      const c=cfg();
      if(!c||req.params.id!==c.reservaId||req.user?.id!==c.compradorId||req.user?.user_type!=='tourist')return ocultar(res);
      const r=await conferirPixPrivadoVinculado({db,c,fetchImpl,now});
      return res.status(r.estado==='em_revisao'?503:r.estado==='indisponivel'?409:200).json(r);
    },
    async recuperar(req,res){
      res.set('Cache-Control','no-store');
      const c=cfg();
      if(!c||req.params.id!==c.reservaId||req.user?.id!==c.compradorId||req.user?.user_type!=='tourist')return ocultar(res);
      try{
        const t=await rpc('ler_referencia_pix_piloto_titular',{p_reserva:c.reservaId,p_titular:c.compradorId});
        if(!t||t.reserva_id!==c.reservaId||!UUID.test(t.tentativa_id??'')||!ID.test(t.pagamento_id??'')||
          !Number.isFinite(Date.parse(t.vence_em??''))||Date.parse(t.vence_em)<=now())return ocultar(res);
        const mp=criarTransportePixPrivadoReal({token:c.token,fetchImpl});
        const p=await mp.ver(t.pagamento_id);
        if(p.live_mode!==true||p.status!=='pending'||String(p.id)!==t.pagamento_id||String(p.collector_id)!==c.recebedorId||
          p.external_reference!=='sinal-piloto-real:'+t.tentativa_id||p.transaction_amount!==1||p.currency_id!=='BRL'||
          p.payment_method_id!=='pix'||p.payment_type_id!=='bank_transfer'||
          Date.parse(p.date_of_expiration??'')!==Date.parse(t.vence_em)||typeof p.qr_code!=='string'||!p.qr_code.trim())return ocultar(res);
        return res.json({pixCopiaCola:p.qr_code,valorCentavos:100});
      }catch{return res.status(503).json({error:'Código não disponível'});}
    },
    async previaDespacho(req,res){
      res.set('Cache-Control','no-store');
      const c=cfg();
      if(!c||req.params.id!==c.reservaId||req.user?.user_type!=='admin'||(req.user.id!==c.adminId&&!leitorDelegadoDaPrevia(c,req.user,now())))return ocultar(res);
      try{
        const r=await rpc('ler_previa_despacho_sinal_privado',{p_reserva:c.reservaId,p_admin:c.adminId});
        if(!r||r.estado==='indisponivel')return ocultar(res);
        if(r.estado==='sinal_nao_confirmado'||r.estado==='agenda_sem_garantia')
          return res.json({estado:r.estado,simulacao:true,despachoAutorizado:false});
        if(r.estado!=='apto_para_simular'||r.simulacao!==true||r.despachoAutorizado!==false||
          r.saldoPresencialCobrado!==false||r.saldoCentavos!==567)return res.status(503).json({error:'Prévia não disponível'});
        return res.json({estado:r.estado,simulacao:true,despachoAutorizado:false,saldoPresencialCobrado:false,saldoCentavos:r.saldoCentavos});
      }catch{return res.status(503).json({error:'Prévia não disponível'});}
    },
    async estado(req,res){
      res.set('Cache-Control','no-store');
      const c=cfg();
      if(!c||req.params.id!==c.reservaId)return ocultar(res);
      const delegado=leitorDelegadoDaPrevia(c,req.user,now());
      const papel=req.user?.id===c.compradorId&&req.user?.user_type==='tourist'?'tourist':
        (delegado||req.user?.id===c.adminId&&req.user?.user_type==='admin')?'admin':null;
      if(!papel)return ocultar(res);
      try{
        const estado=await rpc('ler_estado_pix_piloto_real',{p_reserva:c.reservaId,p_ator:delegado?c.adminId:req.user.id});
        if(!estado||estado?.estado==='indisponivel')return ocultar(res);
        const resumo=montarResumoFinanceiroPilotoSinal(estado,papel);
        if(!resumo)return res.status(503).json({error:'Resumo não disponível'});
        if(delegado)return res.json({estado:estado.estado,resumo});
        return res.json({...estado,resumo});
      }catch{return res.status(503).json({error:'Estado não disponível'});}
    },
  };
}
