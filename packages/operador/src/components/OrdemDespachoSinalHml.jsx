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

export default function OrdemDespachoSinalHml({reservaId}) {
 const [carregando,setCarregando]=useState(true)
 const [enviando,setEnviando]=useState(false)
 const [ordem,setOrdem]=useState(null)
 const [erro,setErro]=useState('')
 const [motorista,setMotorista]=useState('1')
 const [veiculo,setVeiculo]=useState('1')
 const url='/api/ensaio-ordem-sinal/'+encodeURIComponent(reservaId)
 const token=()=>localStorage.getItem('giro_coop_token')
 useEffect(()=>{
  const abort=new AbortController()
  async function consultar(){
   try {
    const r=await fetch(url,{signal:abort.signal,headers:{Authorization:'Bearer '+token()}})
    if(!r.ok)throw Error()
    const o=await r.json()
    if(ordemValida(o))setOrdem(o)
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
 return <section aria-label="Ordem de serviço de teste">
  <h2>Ordem de serviço · Homologação</h2>
  <p>Nenhum motorista será acionado neste teste.</p>
  {carregando?<p role="status">Consultando a ordem…</p>:ordem?<div role="status">
    <strong>Ordem de teste emitida</strong><p>Nº {ordem.id}</p>
    <p>Sinal pago à Turiva: {moeda(ordem.sinalPagoCentavos)}</p>
    <p>Saldo a pagar ao motorista: {moeda(ordem.saldoPresencialCentavos)}</p>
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
