import {useEffect,useState} from 'react'
import {useParams,Link} from 'react-router-dom'
import {useQueryClient} from '@tanstack/react-query'
import {CheckCircle2} from 'lucide-react'
import {api} from '../../lib/api'
const moeda=c=>(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})
// O QR é renderizado localmente a partir do mesmo código retornado pela API.
// Não solicita outro Pix nem envia o código a um serviço de imagens.
function PixQr({codigo}){
 const [img,setImg]=useState('')
 const [falhou,setFalhou]=useState(false)
 useEffect(()=>{
  let ativo=true
  import('qrcode').then(m=>(m.default||m).toDataURL(codigo,{width:512,margin:4,errorCorrectionLevel:'M'}))
   .then(url=>{if(ativo)setImg(url)})
   .catch(()=>{if(ativo)setFalhou(true)})
  return ()=>{ativo=false}
 },[codigo])
 return <div className="text-center space-y-2">
  <p className="font-semibold">Escaneie o QR Code no app do seu banco</p>
  {img?<img src={img} alt="QR Code Pix da reserva" width={256} height={256} className="mx-auto block w-full max-w-[256px] h-auto rounded-xl border border-gray-200"/>:!falhou?<p role="status" className="text-gray-500">Preparando QR Code…</p>:<p role="status" className="text-gray-600">Não foi possível exibir o QR Code. Use o Pix Copia e Cola abaixo.</p>}
  <p className="text-gray-600">Está usando o mesmo celular? Copie o código abaixo.</p>
 </div>
}
const texto={aprovado:'Sinal confirmado. Não pague novamente.',revisao:'Pagamento em revisão. Não faça outro Pix.',expirado:'O prazo do Pix terminou. Confira o pagamento antes de prosseguir.',encerrada:'Reserva encerrada.',gerando:'Emissão em andamento. Consulte antes de tentar novamente.'}
export default function PixSinal({reserva,aoPagar,embutido=false,cpfInicial='',aoUsarCpf}){
 const {id}=useParams()
 const bid=reserva||id
 const qc=useQueryClient()
 const [v,set]=useState(null),[erro,falha]=useState(''),[cpf,doc]=useState(cpfInicial),[busy,aguarde]=useState(false),[copiado,copia]=useState(false)
 async function executar(acao){
  if(busy)return
  aguarde(true);falha('')
  try{
   const r=await api.pixSinal(bid,{acao,...(acao==='sinal'?{cpf:cpf.replace(/\D/g,''),total:v.total}:{})})
   set(r)
   if(acao==='sinal')aoUsarCpf?.(cpf)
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
  qc.invalidateQueries({queryKey:['my-bookings'],refetchType:'all'});qc.invalidateQueries({queryKey:['booking',bid],refetchType:'all'});qc.invalidateQueries({queryKey:['sinal-detalhe',bid],refetchType:'all'})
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
 // Pago: a tela muda de verdade. Antes o formulário só ganhava uma linha a mais e
 // parecia que o pagamento ainda estava em andamento.
 // A loja da agência pode pedir outra porcentagem; 100% = nada fica para o embarque.
 const pct=v?.pct||15,tudo=v?.saldo===0
 if(v?.estado==='aprovado'&&!v.teste&&!embutido)return <section role="status" className="bg-white border border-emerald-200 rounded-2xl p-5 space-y-3 max-w-lg mx-auto my-3 text-sm text-center">
  <CheckCircle2 size={48} className="mx-auto text-emerald-500"/>
  <h2 className="font-bold text-lg">{tudo?'Pagamento confirmado':'Sinal confirmado'}</h2>
  <p>Você pagou <strong>{moeda(v.sinal)}</strong> e sua reserva está confirmada. Não pague novamente.</p>
  {tudo?<p className="bg-gray-50 rounded-xl p-3">Valor completo pago. Nada a pagar no embarque.</p>
   :<p className="bg-gray-50 rounded-xl p-3">Restante para pagar no embarque<strong className="block text-lg">{moeda(v.saldo)}</strong></p>}
  <Link className="block bg-brand text-white rounded-xl p-3 font-bold" to={'/minhas-reservas/'+bid}>Ver minha reserva</Link>
 </section>
 const oferta=v?.estado==='oferta'
 const emitir=oferta||v?.estado==='gerando'
 return <>
 <section className={embutido?'space-y-3 text-sm px-1':'bg-white border border-orange-200 rounded-2xl p-5 space-y-3 max-w-lg mx-auto my-3 text-sm'}>
 <h2 className="font-bold text-lg">{tudo?'Pagamento via Pix':'Sinal via Pix'}</h2>
 {v&&<>
 {v.teste&&<p className="text-amber-800">Teste isolado · Pix real de R$ 1,00. Sem viagem. Saldo simulado.</p>}
 {tudo?<><p className="text-brand font-bold text-xl">Valor completo · {moeda(v.sinal)}</p>
 <p>Nada a pagar no embarque.</p></>:<><p>Total da reserva · {moeda(v.total)}</p>
 <p className="text-brand font-bold text-xl">Sinal de {pct}% · {moeda(v.sinal)}</p>
 <p>{v.teste?'Saldo simulado':'Saldo presencial no embarque'} · {moeda(v.saldo)}</p></>}
 {texto[v.estado]&&<p role="status" className="font-bold">{tudo&&v.estado==='aprovado'?'Pagamento confirmado. Não pague novamente.':texto[v.estado]}</p>}
 {oferta&&v.vencido&&<p role="status" className="bg-amber-50 text-amber-800 rounded-xl p-3">O Pix anterior venceu sem pagamento. Gere um novo para confirmar a reserva.</p>}
 {emitir&&<>
 <p>{tudo?'':'Ao gerar o Pix, a reserva passa a usar pagamento por sinal. '}O cancelamento exige revisão manual e não gera estorno automático.</p>
 <label className="block">CPF do pagador<input className="block w-full rounded-xl border p-3 text-base" inputMode="numeric" autoComplete="off" value={cpf} maxLength={14} onChange={e=>doc(e.target.value)}/></label>
 <button type="button" disabled={busy||cpf.replace(/\D/g,'').length!==11} className="bg-brand rounded-xl text-white w-full font-bold p-3 disabled:opacity-50" onClick={()=>executar('sinal')}>{busy?'Aguarde…':'Gerar Pix de '+moeda(v.sinal)}</button>
 </>}
 {v.estado==='pendente'&&v.codigo&&<>
 <p>Válido até {new Date(v.vence).toLocaleTimeString('pt-BR')}</p>
 <PixQr key={v.codigo} codigo={v.codigo}/>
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