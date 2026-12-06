import {useEffect,useRef,useState} from 'react'
import {useParams,useSearchParams} from 'react-router-dom'
import {api} from '../lib/api'

export default function PrivateTransferPixPilot(){
  const params=useParams()
  const [search]=useSearchParams()
  const id=params.id || search.get('reserva') || ''
  const [preview,setPreview]=useState(null)
  const [payment,setPayment]=useState(null)
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  const [now,setNow]=useState(()=>Date.now())
  const inFlight=useRef(false)

  useEffect(()=>{
    let active=true
    setPreview(null);setPayment(null);setMessage('')
    if(!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id)){
      setMessage('Este piloto privado está indisponível para esta conta.')
      return undefined
    }
    api.privateTransferPixPreview(id).then(data=>{if(active)setPreview(data)}).catch(()=>{
      if(active)setMessage('Este piloto privado está indisponível para esta conta.')
    })
    return ()=>{active=false}
  },[id])
  useEffect(()=>{
    if(!payment?.expires_at)return undefined
    const timer=setInterval(()=>setNow(Date.now()),1000)
    return ()=>clearInterval(timer)
  },[payment?.expires_at])

  async function action(method){
    if(inFlight.current)return
    inFlight.current=true;setBusy(true);setMessage('')
    if(method==='issue')setPreview(v=>v?{...v,can_issue:false}:v)
    try{
      const data=await (method==='issue'?api.privateTransferPixIssue(id):api.privateTransferPixCheck(id))
      if(data.pix_code){setNow(Date.now());setPayment(data)}
      if(method==='issue')setPreview(v=>v?{...v,claimed:true,can_check:true}:v)
      if(data.state==='verified_paid'){
        setPayment(null);setMessage('Pix confirmado. Este teste não despacha um veículo.')
      }else if(data.state==='verified_unpaid'){
        setPayment(null);setMessage('Pix encerrado sem pagamento. Não tente pagar o código anterior.')
      }else if(data.state==='check_existing_attempt'){
        setMessage('Já existe uma tentativa. Use “Consultar Pix” sem gerar outra.')
      }else if(data.state==='not_issued'){
        setMessage('O Pix do piloto ainda não foi emitido.')
      }else if(data.state==='unresolved' && !data.pix_code){
        setPayment(null);setMessage('O pagamento ainda não foi confirmado. Não pague novamente.')
      }
    }catch{
      setPayment(null)
      if(method==='issue')setPreview(v=>v?{...v,can_check:true}:v)
      setMessage('Não foi possível confirmar a operação. Consulte o Pix antes de qualquer novo pagamento.')
    }finally{inFlight.current=false;setBusy(false)}
  }

  const remaining=payment?.expires_at ? Math.ceil((Date.parse(payment.expires_at)-now)/1000) : 0
  const visible=remaining>0 && payment?.pix_code
  return <main className="mx-auto max-w-md px-5 py-8">
    <h1 className="text-xl font-bold">Pix de teste do transfer</h1>
    <p className="mt-2">Piloto privado. Não inclui passeio nem deslocamento real.</p>
    {preview && <p className="my-4 text-2xl font-bold">R$ 1,00</p>}
    {!preview && !message && <p role="status" className="mt-4">Conferindo o acesso…</p>}
    <div className="my-4 flex flex-wrap gap-3">
      {preview?.can_issue && <button disabled={busy} onClick={()=>action('issue')}
        className="rounded-lg bg-orange-600 px-4 py-2 text-white disabled:opacity-50">Gerar Pix de R$ 1</button>}
      {preview?.can_check && <button disabled={busy} onClick={()=>action('check')}
        className="rounded-lg border px-4 py-2 disabled:opacity-50">Consultar Pix</button>}
    </div>
    {busy && <p role="status">Conferindo com o Mercado Pago…</p>}
    {visible && <section className="mt-5 space-y-3">
      <p>Vence em {Math.floor(remaining/60)}:{String(remaining%60).padStart(2,'0')}.</p>
      {payment.qr_base64 && <img className="max-w-full" width="260" alt="QR Code Pix de R$ 1"
        src={'data:image/png;base64,'+payment.qr_base64} />}
      <label htmlFor="pix-code" className="block font-semibold">Pix copia e cola</label>
      <textarea id="pix-code" className="w-full rounded border p-2" readOnly value={payment.pix_code} />
      <button className="rounded border px-4 py-2" onClick={async()=>{
        try{await navigator.clipboard.writeText(payment.pix_code);setMessage('Código copiado.')}
        catch{setMessage('Selecione o texto do código acima para copiar.')}
      }}>Copiar código</button>
    </section>}
    {payment && !visible && <p>Este código venceu. Consulte o Pix antes de qualquer novo pagamento.</p>}
    {message && <p role="status" className="mt-5">{message}</p>}
  </main>
}
