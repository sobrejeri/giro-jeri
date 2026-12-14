import {createHmac,timingSafeEqual} from 'node:crypto';
import {planoPersistidoParaCheckout} from './planoSinalPersistido.js';

const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const idValido=id=>typeof id==='string'&&/^[0-9]{1,32}$/.test(id);
const novamente=new Set(['consulta_inconclusiva','agenda_inconclusiva','prova_nao_registrada','vinculo_inconclusivo','vinculo_nao_registrado']);

// Adaptador de homologação; não registrar no servidor público nem enviar ao checkout legado.
export function criarWebhookSinalHml({obterConfiguracao,segredo,carregarFixture,reconciliar,registrarRejeicao=()=>{},now=Date.now}){
  return async (req,res)=>{
    const responder=code=>res.status(code).end();
    res.set('Cache-Control','no-store');
    const config=obterConfiguracao();
    if(!config||!uuid.test(config.bookingId??'')||typeof segredo!=='string'||segredo.length<32)return responder(404);
    if(req.method!=='POST')return responder(405);
    const v=lerSinalMercadoPagoAssinado(req,{segredo,now,registrarRejeicao});
    if(!v.id)return responder(v.status);
    const id=v.id;
    if(req.body?.type!=='payment'||req.body?.live_mode===true)return responder(200);
    try{
      const resultado=await carregarFixture(config.bookingId);
      if(!resultado)return responder(200);
      if(resultado.reserva?.id!==config.bookingId||resultado.tentativa?.bookingId!==config.bookingId)return responder(200);
      if(!resultado.vinculo)return responder(503); // Notificação pode chegar antes do vínculo ser salvo.
      if(resultado.vinculo.idExterno!==id)return responder(200);
      // Body só sinaliza o tipo. Somente GET autenticado e o banco podem confirmar.
      const r=await reconciliar({reserva:resultado.reserva,plano:resultado.plano,tentativa:resultado.tentativa});
      return responder(novamente.has(r?.motivo)?503:200);
    }catch{return responder(503);}
  };
}

export function criarLeitorFixtureWebhookSinalHml({db,lerVinculo}){
  async function ler(t,colunas,chave,valor){
    const {data,error}=await db.from(t).select(colunas).eq(chave,valor).maybeSingle();
    if(error)throw error;
    return data;
  }
  return async id=>{
    const a=await ler('booking_sinal_attempts','id,booking_id,metodo,valor_centavos,moeda,gateway,ambiente','booking_id',id);
    if(!a||a.booking_id!==id||a.ambiente!=='homologacao')return null;
    const [reserva,row,vinculo]=await Promise.all([
      ler('bookings','id,user_id,booking_code,service_type,booking_mode,status_commercial,order_group_id','id',id),
      ler('booking_sinal_plans','booking_id,total_centavos,sinal_centavos,saldo_centavos,currency,gateway,max_parcelas,taxa_bps,antecedencia_min,presencial_momento','booking_id',id),
      lerVinculo(a.id),
    ]);
    if(!reserva||!row||row.booking_id!==id||row.max_parcelas!==1)return null;
    return {reserva,plano:planoPersistidoParaCheckout(row),vinculo,tentativa:{
      id:a.id,bookingId:a.booking_id,metodo:a.metodo,valorCentavos:Number(a.valor_centavos),
      moeda:a.moeda,gateway:a.gateway,ambiente:a.ambiente,parcelas:1,
    }};
  };
}

export function lerSinalMercadoPagoAssinado(req,{segredo,now=Date.now,registrarRejeicao=()=>{}}){
    if(typeof segredo!=='string'||segredo.trim().length<32)return {status:401};
    const recusar=motivo=>{registrarRejeicao(motivo);return {status:401};};
    const assinatura=req.headers['x-signature'], pedido=req.headers['x-request-id']??'';
    if(typeof assinatura!=='string'||!assinatura.trim())return recusar('assinatura_ausente');
    if(assinatura.length>512||typeof pedido!=='string'||pedido.length>256)
      return recusar('cabecalho_invalido');
    let url;
    try{url=new URL(req.originalUrl??req.url,'http://local.invalid');}catch{return {status:400};}
    const ids=url.searchParams.getAll('data.id');
    if(ids.length!==1||!idValido(ids[0]))return {status:400};
    const id=ids[0];
    const pares=assinatura.split(',').map(x=>x.split('=').map(y=>y.trim()));
    const tsPares=pares.filter(([k])=>k.toLowerCase()==='ts');
    const macPares=pares.filter(([k])=>k.toLowerCase()==='v1');
    const ts=tsPares[0]?.[1], mac=macPares[0]?.[1];
    if(tsPares.length!==1||macPares.length!==1||tsPares[0].length!==2||macPares[0].length!==2||
      !/^(?:\d{10}|\d{13})$/.test(ts??'')||!/^[0-9a-fA-F]{64}$/.test(mac??''))
      return recusar('assinatura_malformada');
    // Segundos no exemplo da documentação; preserva o texto original no HMAC.
    const instante=Number(ts)*(ts.length===10?1000:1);
    if(Math.abs(now()-instante)>5*60_000)return recusar('data_da_assinatura_fora_da_janela');
    // Mesmo contrato do SDK: se o cabeçalho opcional faltar, não inclui seu campo no HMAC.
    const pedidoParte=pedido.trim()?`request-id:${pedido.trim()};`:'';
    const esperado=createHmac('sha256',segredo.trim()).update(`id:${id};${pedidoParte}ts:${ts};`).digest();
    if(!timingSafeEqual(esperado,Buffer.from(mac,'hex')))return recusar('assinatura_divergente');
    return {id};
}
