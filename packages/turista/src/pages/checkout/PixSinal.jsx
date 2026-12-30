import {useEffect,useState} from 'react'
import {useParams,Link,useNavigate} from 'react-router-dom'
import {useTranslation} from 'react-i18next'
import {useQuery,useQueryClient} from '@tanstack/react-query'
import {AlertTriangle,CheckCircle2,Info} from 'lucide-react'
import {api} from '../../lib/api'
import {textoPct} from '../../lib/sinal'
import {quandoBR} from '../../components/AluguelDaReserva'
import {BOTAO_CHEIO,BOTAO_CLARO,CARTAO,COLUNA_UNICA_PC,CodigoPix,Contagem,Esperando,SeloPix,TopoCheckout,Valores,moeda as emReais} from './pecas'
const moeda=c=>emReais(c/100)
const texto={aprovado:'Sinal confirmado. Não pague novamente.',revisao:'Pagamento em revisão. Não faça outro Pix.',expirado:'O prazo do Pix terminou. Confira o pagamento antes de prosseguir.',encerrada:'Reserva encerrada.',gerando:'Emissão em andamento. Consulte antes de tentar novamente.'}
// Só a aparência: 12345678900 vira 123.456.789-00. O envio continua só com números.
const comPontos=s=>s.replace(/\D/g,'').slice(0,11).replace(/(\d{3})(\d)/,'$1.$2').replace(/(\d{3})(\d)/,'$1.$2').replace(/(\d{3})(\d{1,2})$/,'$1-$2')
const Aviso=({tom='amber',children})=>{
 const c=tom==='ok'?'bg-emerald-50 text-emerald-900':tom==='ruim'?'bg-red-50 text-red-800':'bg-amber-50 text-amber-900',Icone=tom==='ok'?CheckCircle2:AlertTriangle
 return <p role={tom==='ruim'?'alert':'status'} className={'flex items-start gap-2.5 rounded-xl px-3.5 py-3 text-[14px] font-semibold leading-snug '+c}><Icone size={18} className="mt-px shrink-0" aria-hidden="true"/><span>{children}</span></p>
}
export default function PixSinal({reserva,aoPagar,embutido=false,cpfInicial='',aoUsarCpf}){
 const {id}=useParams()
 const {t}=useTranslation()
 const navigate=useNavigate()
 const bid=reserva||id
 const qc=useQueryClient()
 const [v,set]=useState(null),[erro,falha]=useState(''),[aviso,avisa]=useState(''),[cpf,doc]=useState(comPontos(cpfInicial)),[busy,aguarde]=useState(false)
 async function executar(acao){
  if(busy)return
  aguarde(true);falha('');avisa('')
  try{
   const r=await api.pixSinal(bid,{acao,...(acao==='sinal'?{cpf:cpf.replace(/\D/g,''),total:v.total}:{})})
   set(r)
   if(acao==='sinal')aoUsarCpf?.(cpf)
   if(r.estado==='pendente')doc('')
   if(acao==='conferir'&&r.estado==='pendente')avisa('O pagamento ainda não chegou. Se você acabou de pagar, aguarde alguns segundos.')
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
 // Confere sozinha a cada 7 s, e na hora em que a pessoa volta do app do banco. Uma
 // falha de internet não pode parar a conferência: tenta de novo na volta seguinte.
 useEffect(()=>{
  if(v?.estado!=='pendente')return
  let ativo=true,timer,indo=false
  const conferir=()=>{
   if(indo)return
   indo=true;clearTimeout(timer)
   api.pixSinal(bid,{acao:'conferir'}).then(r=>{if(ativo){falha('');set(r)}}).catch(()=>{if(ativo)falha('Sem conexão agora. Vamos conferir de novo em instantes.')})
    .finally(()=>{indo=false;if(ativo)timer=setTimeout(conferir,7000)})
  }
  const voltou=()=>{if(document.visibilityState==='visible')conferir()}
  timer=setTimeout(conferir,7000)
  document.addEventListener('visibilitychange',voltou)
  return ()=>{ativo=false;clearTimeout(timer);document.removeEventListener('visibilitychange',voltou)}
 },[bid,v?.estado])
 // Aberto por link direto (/checkout/sinal/…): a tela traz o próprio topo.
 const solto=!reserva&&!embutido
 // Aluguel: mostra o veículo e o período, e o saldo é pago na entrega.
 const {data:dela}=useQuery({queryKey:['booking',bid],queryFn:()=>api.getBooking(bid),enabled:solto&&!!bid,retry:1})
 const alug=dela?.service_type==='rental'?dela.aluguel:null,onde=alug?'na entrega':'no embarque'
 const tela=c=>solto?<div className="min-h-screen"><TopoCheckout titulo={t('payment.title')} onVoltar={()=>navigate('/minhas-reservas')} passo={dela?.service_type==='rental'?0:v?.estado==='aprovado'?4:3} largura="lg:max-w-[728px]"/><main className={'space-y-3 px-4 pb-10 pt-4 lg:pt-6 '+COLUNA_UNICA_PC}>{c}</main></div>:c
 const minhasReservas=<Link className="flex min-h-[44px] items-center justify-center text-[14px] font-semibold text-gray-700" to="/minhas-reservas">Minhas reservas</Link>
 if(!bid||v?.estado==='indisponivel')return tela(<section className={(embutido?'':CARTAO+' ')+'space-y-3 p-4'}>
  <h2 className="text-[16px] font-bold text-gray-900">Sinal indisponível para esta reserva</h2>
  <p className="text-[14px] leading-snug text-gray-700">Se você já recebeu um Pix pelo valor integral, não use esse código. Confira a reserva antes de tentar pagar novamente.</p>
  <Link className={BOTAO_CLARO} to="/minhas-reservas">Minhas reservas</Link>
 </section>)
 // A loja da agência pode pedir outra porcentagem; 100% = nada fica para o embarque.
 const pct=v?.pct||15,tudo=v?.saldo===0
 // Pago: a tela muda de verdade. Antes o formulário só ganhava uma linha a mais e
 // parecia que o pagamento ainda estava em andamento.
 if(v?.estado==='aprovado'&&!v.teste&&!embutido)return tela(<section role="status" className={CARTAO}>
  <div className="bg-emerald-50 px-4 py-5 text-center">
   <CheckCircle2 size={44} className="mx-auto text-emerald-600" aria-hidden="true"/>
   <h2 className="mt-2 text-[19px] font-bold text-emerald-900">{tudo?'Pagamento confirmado':'Sinal confirmado'}</h2>
   <p className="mt-0.5 text-[14px] text-emerald-900">Sua reserva está confirmada. Não pague novamente.</p>
  </div>
  <div className="space-y-4 p-4">
   <Valores linhas={[{rotulo:'Você pagou',valor:moeda(v.sinal)},!tudo&&{rotulo:'Restante para pagar '+onde,valor:moeda(v.saldo)}]}/>
   {tudo&&<p className="text-[14px] text-gray-700">Valor completo pago. Nada a pagar {onde}.</p>}
   <Link className={BOTAO_CHEIO} to={'/minhas-reservas/'+bid}>Ver minha reserva</Link>
  </div>
 </section>)
 const oferta=v?.estado==='oferta'
 const emitir=oferta||v?.estado==='gerando'
 const pendente=v?.estado==='pendente'&&v.codigo
 const conferirAgora=(erro||['pendente','expirado','gerando'].includes(v?.estado))&&<button type="button" disabled={busy} onClick={()=>executar('conferir')} className={BOTAO_CLARO}>{busy?'Conferindo…':pendente?'Já paguei, conferir agora':'Conferir pagamento'}</button>
 return tela(<>
 {alug&&<section className={CARTAO+' flex items-center gap-3 p-3.5'}>
  {alug.veiculo?.foto&&<img src={alug.veiculo.foto} alt="" className="h-16 w-20 shrink-0 rounded-xl bg-gray-100 object-cover"/>}
  <div className="min-w-0"><h2 className="truncate text-[15px] font-bold text-gray-900">{alug.veiculo?.nome}</h2><p className="text-[13px] leading-snug text-gray-700">Retirada: {quandoBR(alug.inicio)}<br/>Devolução: {quandoBR(alug.fim)}</p></div>
 </section>}
 <section className={embutido?'':CARTAO}>
 {v&&<div className={embutido?'px-1 pb-4':'p-4'}>
  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
   <SeloPix/>
   <div className="min-w-[132px] flex-1">
    <h2 className="text-[13px] leading-tight text-gray-600">{tudo?'Valor completo por Pix':`Sinal de ${textoPct(pct)} por Pix`}</h2>
    <p className="whitespace-nowrap text-[26px] font-bold leading-tight text-gray-900">{moeda(v.sinal)}</p>
   </div>
   {pendente&&<Contagem ate={v.vence}/>}
  </div>
  {tudo?<p className="mt-3 rounded-xl bg-gray-50 px-3.5 py-3 text-[14px] text-gray-700">Nada a pagar {onde}.</p>
   :<Valores className="mt-3 rounded-xl bg-gray-50 px-3.5 py-3" linhas={[{rotulo:'Total da reserva',valor:moeda(v.total)},{rotulo:v.teste?'Saldo simulado':'Restante, pago '+onde,valor:moeda(v.saldo)}]}/>}
 </div>}
 <div className={'space-y-4 '+(embutido?'px-1':'p-4')+(v?' border-t border-gray-200'+(embutido?' pt-4':''):'')}>
 {v?.teste&&<p className="text-[13px] text-amber-800">Teste isolado · Pix real de R$ 1,00. Sem viagem. Saldo simulado.</p>}
 {v&&texto[v.estado]&&<Aviso tom={v.estado==='aprovado'?'ok':undefined}>{tudo&&v.estado==='aprovado'?'Pagamento confirmado. Não pague novamente.':texto[v.estado]}</Aviso>}
 {oferta&&v.vencido&&<Aviso>O Pix anterior venceu sem pagamento. Gere um novo para confirmar a reserva.</Aviso>}
 {emitir&&<form className="space-y-3 lg:grid lg:grid-cols-2 lg:items-end lg:gap-x-3 lg:gap-y-4 lg:space-y-0" onSubmit={e=>{e.preventDefault();executar('sinal')}}>
  <label className="block text-[14px] font-semibold text-gray-900">CPF de quem vai pagar
   <input className="mt-1.5 block h-[50px] w-full rounded-xl border border-gray-300 px-3.5 text-[17px] font-normal tabular-nums text-gray-900 outline-none placeholder:text-gray-500 focus:border-brand focus:ring-2 focus:ring-brand/20" placeholder="000.000.000-00" inputMode="numeric" autoComplete="off" value={cpf} maxLength={14} onChange={e=>doc(comPontos(e.target.value))}/>
  </label>
  <button type="submit" disabled={busy||cpf.replace(/\D/g,'').length!==11} className={BOTAO_CHEIO}>{busy?'Aguarde…':'Gerar Pix de '+moeda(v.sinal)}</button>
  <p className="flex items-start gap-2 text-[12px] leading-snug text-gray-600 lg:col-span-2"><Info size={15} className="mt-px shrink-0" aria-hidden="true"/><span>{t('policy.cancel')}</span></p>
 </form>}
 {pendente&&<><CodigoPix codigo={v.codigo} valor={moeda(v.sinal)} onErro={falha}/><Esperando/></>}
 {erro&&<Aviso tom="ruim">{erro}</Aviso>}
 {aviso&&!erro&&<p role="status" className="text-center text-[13px] text-gray-700">{aviso}</p>}
 {!v&&!erro&&<p role="status" className="py-4 text-center text-[14px] text-gray-600">Consultando reserva…</p>}
 {conferirAgora}
 </div>
 </section>
 {!embutido&&minhasReservas}
 </>)
}
