import {useEffect,useState} from 'react'
import {useParams,Link} from 'react-router-dom'
import {useQueryClient} from '@tanstack/react-query'
import {api} from '../../lib/api'
const moeda=c=>(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})
const texto={aprovado:'Sinal confirmado. Não pague novamente.',revisao:'Pagamento em revisão. Não faça outro Pix.',expirado:'O prazo do Pix terminou. Confira o pagamento antes de prosseguir.',encerrada:'Reserva encerrada.',gerando:'Emissão em andamento. Consulte antes de tentar novamente.'}
export default function PixSinal({reserva,aoPagar,embutido=false}){
 const {id}=useParams()
 const bid=reserva||id
 const qc=useQueryClient()
 const [v,set]=useState(null),[erro,falha]=useState(''),[cpf,doc]=useState(''),[busy,aguarde]=useState(false),[copiado,copia]=useState(false)
 async function executar(acao){
  if(busy)return
  aguarde(true);falha('')
  try{
   const r=await api.pixSinal(bid,{acao,...(acao==='sinal'?{cpf:cpf.replace(/\D/g,''),total:v.total}:{})})
   set(r)
   if(r.estado==='pendente')doc('')
  }catch(e){falha(e.message||'Atualize a reserva antes de pagar.')}
  finally{aguarde(false)}
 }
 useEffect(()=>{
  if(!bid)return
  let ativo=true
  api.pixSinal(bid,{acao:'consulta'}).then(r=>{if(ativo)set(r)}).catch(()=>{if(ativo)falha('Não foi possível consultar a reserva.')})
  return ()=>{ativo=false}
 },[bid])
 useEffect(()=>{
  if(v?.estado!=='aprovado')return
  // A lista e o detalhe da reserva não podem continuar pedindo o pagamento.
  qc.invalidateQueries({queryKey:['my-bookings']});qc.invalidateQueries({queryKey:['booking',bid]});qc.invalidateQueries({queryKey:['sinal-detalhe',bid]})
  aoPagar?.()
 },[v?.estado])// eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{
  if(v?.estado!=='pendente')return
  let ativo=true
  const timer=setTimeout(()=>api.pixSinal(bid,{acao:'conferir'}).then(r=>{if(ativo)set(r)}).catch(()=>{if(ativo)falha('Toque em conferir para atualizar.')}),7000)
  return ()=>{ativo=false;clearTimeout(timer)}
 },[bid,v])
 if(!bid||v?.estado==='indisponivel')return <section className="p-5 space-y-3">
  <h2 className="font-bold">Sinal indisponível para esta reserva</h2>
  <p>Se você já recebeu um Pix pelo valor integral, não use esse código. Confira a reserva antes de tentar pagar novamente.</p>
  <Link className="block font-semibold text-brand" to="/minhas-reservas">Minhas reservas</Link>
 </section>
 const oferta=v?.estado==='oferta'
 const emitir=oferta||v?.estado==='gerando'
 return <>
 <section className={embutido?'space-y-3 text-sm px-1':'bg-white border border-orange-200 rounded-2xl p-5 space-y-3 max-w-lg mx-auto my-3 text-sm'}>
 <h2 className="font-bold text-lg">Sinal via Pix</h2>
 {v&&<>
 {v.teste&&<p className="text-amber-800">Teste isolado · Pix real de R$ 1,00. Sem viagem. Saldo simulado.</p>}
 <p>Total da reserva · {moeda(v.total)}</p>
 <p className="text-brand font-bold text-xl">Sinal de 15% · {moeda(v.sinal)}</p>
 <p>{v.teste?'Saldo simulado':'Saldo presencial no embarque'} · {moeda(v.saldo)}</p>
 {texto[v.estado]&&<p role="status" className="font-bold">{texto[v.estado]}</p>}
 {oferta&&v.vencido&&<p role="status" className="bg-amber-50 text-amber-800 rounded-xl p-3">O Pix anterior venceu sem pagamento. Gere um novo para confirmar a reserva.</p>}
 {emitir&&<>
 <p>Ao gerar o Pix, a reserva passa a usar pagamento por sinal. O cancelamento exige revisão manual e não gera estorno automático.</p>
 <label className="block">CPF do pagador<input className="block w-full rounded-xl border p-3 text-base" inputMode="numeric" autoComplete="off" value={cpf} maxLength={14} onChange={e=>doc(e.target.value)}/></label>
 <button type="button" disabled={busy||cpf.replace(/\D/g,'').length!==11} className="bg-brand rounded-xl text-white w-full font-bold p-3 disabled:opacity-50" onClick={()=>executar('sinal')}>{busy?'Aguarde…':'Gerar Pix de '+moeda(v.sinal)}</button>
 </>}
 {v.estado==='pendente'&&v.codigo&&<>
 <p>Válido até {new Date(v.vence).toLocaleTimeString('pt-BR')}</p>
 <textarea aria-label="Pix copia e cola" className="w-full p-2 border rounded-xl" readOnly value={v.codigo} onFocus={e=>e.target.select()}/>
 <button type="button" className="bg-brand text-white w-full rounded-xl p-3 font-bold" onClick={async()=>{try{await navigator.clipboard.writeText(v.codigo);copia(true)}catch{falha('Selecione e copie o código acima.')}}}>{copiado?'Pix copiado':'Copiar Pix'}</button>
 </>}
 </>}
 {erro&&<p className="text-red-700" role="alert">{erro}</p>}
 {!v&&!erro&&<p>Consultando reserva…</p>}
 {(erro||['pendente','expirado','gerando'].includes(v?.estado))&&<button type="button" disabled={busy} onClick={()=>executar('conferir')} className="font-bold border rounded-xl p-3 w-full">Conferir pagamento</button>}
 {!embutido&&<Link className="block text-center font-semibold" to="/minhas-reservas">Minhas reservas</Link>}
 </section>
 </>
}