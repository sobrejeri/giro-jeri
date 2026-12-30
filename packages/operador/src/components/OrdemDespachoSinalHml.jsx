import { CHAVES_SESSAO } from '../lib/chavesSessao.js'
import React,{useEffect,useState} from 'react'

const aviso={
 agenda_conflitante:'Motorista ou veículo indisponível nesse horário.',
 cancelamento_em_revisao:'Há um pedido de cancelamento em revisão.',
 ordem_ja_emitida:'Já existe uma ordem para esta reserva.',
 motorista_indisponivel:'Motorista indisponível.',
 veiculo_indisponivel:'Veículo indisponível ou sem capacidade.',
 indisponivel:'Emissão indisponível. Confira o sinal e a agenda.',
}
const moeda=c=>(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})
const ordemValida=o=>o?.estado==='ordem_simulada'&&Number.isSafeInteger(o.id)&&o.id>0&&o.mensagemEnviada===false&&
  [o.sinalPagoCentavos,o.saldoPresencialCentavos].every(n=>Number.isSafeInteger(n)&&n>0)

function OrdemSimulada({reservaId}) {
 const [carregando,setCarregando]=useState(true)
 const [enviando,setEnviando]=useState(false)
 const [ordem,setOrdem]=useState(null)
 const [erro,setErro]=useState('')
 const [execucao,setExecucao]=useState('aguarda_embarque')
 const [observado,setObservado]=useState(false)
 const [saldoConferido,setSaldoConferido]=useState(false)
 const [saldoRegistrado,setSaldoRegistrado]=useState(false)
 const [motorista,setMotorista]=useState('1')
 const [veiculo,setVeiculo]=useState('1')
 const url='/api/bookings/'+encodeURIComponent(reservaId)+'/sinal-hml/ordem'
 const token=()=>localStorage.getItem(CHAVES_SESSAO.token)
 useEffect(()=>{
  const abort=new AbortController()
  async function consultar(){
   try {
    const r=await fetch(url,{signal:abort.signal,headers:{Authorization:'Bearer '+token()}})
    if(!r.ok)throw Error()
    const o=await r.json()
    if(ordemValida(o)){
     setOrdem(o)
     setSaldoRegistrado(o.saldoPresencialRegistrado===true)
     if(['aguarda_embarque','em_andamento','concluido'].includes(o.execucao))setExecucao(o.execucao)
    }
    else if(o?.estado!=='sem_ordem')throw Error()
   }catch{if(!abort.signal.aborted)setErro('Não foi possível conferir a ordem. Reabra a tela antes de tentar.')}
   finally{if(!abort.signal.aborted)setCarregando(false)}
  }
  consultar()
  return ()=>abort.abort()
 },[url])
 async function gerar(e){
  e.preventDefault()
  if(carregando||enviando||ordem||erro.startsWith('Não foi possível'))return
  setEnviando(true);setErro('')
  try {
   const r=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+token(),'Content-Type':'application/json'},
    body:JSON.stringify({motorista:Number(motorista),veiculo:Number(veiculo)})})
   const p=await r.json()
   if(r.ok&&ordemValida(p))setOrdem(p)
   else if(r.status===409&&Object.hasOwn(aviso,p.estado))setErro(aviso[p.estado])
   else throw Error()
  }catch{setErro('Não foi possível confirmar o resultado. Reabra a tela antes de tentar.')}
  finally{setEnviando(false)}
 }
 async function confirmar(e){
  e.preventDefault()
  if(!ordem||!observado||enviando||execucao==='concluido'||erro.startsWith('Não foi possível'))return
  const etapa=execucao==='aguarda_embarque'?'embarque':'conclusao'
  setEnviando(true);setErro('')
  try{
   const r=await fetch(url+'/execucao',{method:'POST',headers:{Authorization:'Bearer '+token(),'Content-Type':'application/json'},
    body:JSON.stringify({etapa,observado:true})})
   const p=await r.json()
   if(r.ok&&p.estado==='registrado'&&p.etapa===etapa&&p.saldoConfirmado===false&&p.mensagemEnviada===false){
    setExecucao(etapa==='embarque'?'em_andamento':'concluido');setObservado(false)
   }else if(r.status===409){
    setErro(aviso[p.estado]??'Não foi possível confirmar a etapa. Reabra a tela para conferir.')
   }else throw Error()
  }catch{setErro('Não foi possível confirmar a etapa. Reabra a tela para conferir.')}
  finally{setEnviando(false)}
 }
 async function registrarSaldo(event){
  event.preventDefault()
  if(!ordem||!saldoConferido||saldoRegistrado||execucao==='aguarda_embarque'||enviando||erro.startsWith('Não foi possível'))return
  setEnviando(true);setErro('')
  try{
   const r=await fetch('/api/bookings/'+encodeURIComponent(reservaId)+'/sinal-hml/saldo-presencial',{method:'POST',headers:{Authorization:'Bearer '+token(),'Content-Type':'application/json'},
    body:JSON.stringify({valorCentavos:ordem.saldoPresencialCentavos,conferido:true})})
   const p=await r.json()
   if(r.ok&&p.estado==='confirmado_presencial'&&p.valorCentavos===ordem.saldoPresencialCentavos&&p.gatewayAlterado===false){
    setSaldoRegistrado(true);setSaldoConferido(false)
   }else if(r.status===409&&Object.hasOwn(aviso,p.estado))setErro(aviso[p.estado])
   else throw Error()
  }catch{setErro('Não foi possível confirmar o registro do saldo. Reabra a tela para conferir.')}
  finally{setEnviando(false)}
 }
 return <section aria-label="Ordem de serviço de teste">
  <h2>Ordem de serviço · Homologação</h2>
  <p>Nenhum motorista será acionado neste teste.</p>
  {carregando?<p role="status">Consultando a ordem…</p>:ordem?<div role="status">
    <strong>Ordem de teste emitida</strong><p>Nº {ordem.id}</p>
    <p>Sinal pago à Turiva: {moeda(ordem.sinalPagoCentavos)}</p>
    <p>{saldoRegistrado?'Saldo recebido pelo motorista':'Saldo a pagar ao motorista'}: {moeda(ordem.saldoPresencialCentavos)}</p>
    <p>{execucao==='concluido'?'Transfer concluído (teste)':execucao==='em_andamento'?'Em andamento (teste)':'Aguardando embarque (teste)'}</p>
    <p>Registrar a viagem não confirma o pagamento presencial.</p>
    <p>{saldoRegistrado?'Saldo presencial registrado (teste)':'Saldo presencial ainda não confirmado'}</p>
    {!saldoRegistrado&&execucao!=='aguarda_embarque'&&<form onSubmit={registrarSaldo}>
     <label><input type="checkbox" checked={saldoConferido} onChange={e=>setSaldoConferido(e.target.checked)} disabled={enviando}/>
      Conferi o recebimento do saldo pelo motorista</label>
     <button disabled={enviando||!saldoConferido||erro.startsWith('Não foi possível')}>Registrar saldo presencial de teste</button>
    </form>}
    {execucao!=='concluido'&&<form onSubmit={confirmar}>
     <label><input type="checkbox" checked={observado} onChange={e=>setObservado(e.target.checked)} disabled={enviando}/>
      {execucao==='aguarda_embarque'?'Conferi que o cliente embarcou':'Conferi que o serviço terminou'}</label>
     <button disabled={!observado||enviando||erro.startsWith('Não foi possível')}>
      {execucao==='aguarda_embarque'?'Registrar embarque de teste':'Registrar conclusão de teste'}
     </button>
    </form>}
  </div>:<form onSubmit={gerar}>
    <label>Motorista de teste <select value={motorista} onChange={e=>setMotorista(e.target.value)} disabled={enviando}>
      <option value="1">Motorista 1</option><option value="2">Motorista 2</option>
    </select></label>
    <label>Veículo de teste <select value={veiculo} onChange={e=>setVeiculo(e.target.value)} disabled={enviando}>
      <option value="1">Veículo 1</option><option value="2">Veículo 2</option>
    </select></label>
    <button disabled={enviando||erro.startsWith('Não foi possível')}>Emitir ordem de teste</button>
  </form>}
  {erro&&<p role="alert">{erro}</p>}
 </section>
}

export default function OrdemDespachoSinalHml({reservaId}){
 const usarAgenda=import.meta.env.DEV&&new URLSearchParams(window.location.search).get('fluxoOrdem')==='agenda';
 return usarAgenda?<OrdemAgendaHml key={reservaId} reservaId={reservaId}/>:<OrdemSimulada key={reservaId} reservaId={reservaId}/>;
}
function OrdemAgendaHml({reservaId}){
 const url='/api/bookings/'+encodeURIComponent(reservaId)+'/sinal-hml/ordem-agenda'
 const [ordem,setOrdem]=useState(null),[pronto,setPronto]=useState(false),
   [enviando,setEnviando]=useState(false),[erro,setErro]=useState('')
 const cabecalho=()=>({Authorization:'Bearer '+localStorage.getItem(CHAVES_SESSAO.token)})
 const valida=o=>o?.estado==='ordem_emitida'&&[o.ordemId,o.sinalCentavos,o.saldoCentavos].every(n=>Number.isSafeInteger(n)&&n>0)
   &&o.saldoPresencialCobrado===false&&o.mensagemEnviada===false
 useEffect(()=>{
   const abort=new AbortController()
   fetch(url,{headers:cabecalho(),signal:abort.signal}).then(async r=>{
     if(!r.ok)throw Error()
     const o=await r.json()
     if(valida(o))setOrdem(o)
     else if(o?.estado!=='sem_ordem')throw Error()
     setPronto(true)
   }).catch(()=>{if(!abort.signal.aborted)setErro('Não foi possível consultar a ordem. Reabra a tela.')})
   return ()=>abort.abort()
 },[url])
 async function emitir(){
   if(!pronto||ordem||enviando)return
   setEnviando(true);setErro('')
   try{
     const r=await fetch(url,{method:'POST',headers:{...cabecalho(),'Content-Type':'application/json'},body:'{}'})
     const o=await r.json()
     if(r.ok&&valida(o))setOrdem(o)
     else if(r.status===409)setErro({
       sinal_requer_conferencia:'Sinal não confirmado. Confira o pagamento antes de emitir.',
       agenda_sem_garantia:'Motorista ou veículo indisponível nesse horário.',
       cancelamento_em_revisao:'Há um pedido de cancelamento em revisão.'
     }[o.estado]??'Emissão indisponível.')
     else throw Error()
   }catch{setPronto(false);setErro('Não foi possível confirmar a emissão. Reabra a tela.')}
   finally{setEnviando(false)}
 }
 return <section aria-label="Ordem de serviço de teste">
   <h2>Ordem de serviço · Homologação</h2>
   <p>Usa motorista e veículo já reservados. Nenhum motorista será acionado neste teste.</p>
   {ordem?<div role="status"><strong>Ordem de teste emitida</strong><p>Nº {ordem.ordemId}</p>
    <p>Sinal pago à Turiva: {moeda(ordem.sinalCentavos)}</p>
    <p>Saldo a pagar ao motorista: {moeda(ordem.saldoCentavos)}</p></div>:
   <button type="button" disabled={!pronto||enviando} onClick={emitir}>Emitir ordem de teste</button>}
   {erro&&<p role="alert">{erro}</p>}
 </section>
}
