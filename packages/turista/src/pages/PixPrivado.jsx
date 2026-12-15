import {useRef,useState} from 'react'
import {useParams,useSearchParams} from 'react-router-dom'
import {useQuery} from '@tanstack/react-query'
import {api} from '../lib/api'
import {useAuth} from '../contexts/AuthContext'

const brl=centavos=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(centavos/100)
function Piloto({id,userId}){
  const [cpf,setCpf]=useState(''),[codigo,setCodigo]=useState(''),[erro,setErro]=useState('')
  const [ocupado,setOcupado]=useState(false),[copiado,setCopiado]=useState(false),[tentou,setTentou]=useState(false)
  const travado=useRef(false)
  const q=useQuery({queryKey:['pix-privado',userId,id],queryFn:()=>api.estadoPixPrivado(id),retry:false,gcTime:0,
    refetchInterval:query=>['pix_privado_gerado','em_revisao'].includes(query.state.data?.estado)?4000:false})
  async function executar(e,emitir){
    e.preventDefault()
    if(travado.current||q.data?.estado==='sinal_real_confirmado'||(emitir&&(tentou||q.data?.estado!=='aguardando_emissao')))return
    const doc=cpf.replace(/\D/g,'')
    if(emitir&&doc.length!==11){setErro('Informe os 11 dígitos do CPF.');return}
    if(emitir){setTentou(true);setCpf('')}
    travado.current=true;setOcupado(true);setErro('');setCopiado(false)
    try{
      const r=await (emitir?api.emitirPixPrivado(id,doc):api.codigoPixPrivado(id))
      if(r?.valorCentavos===100&&r.pixCopiaCola)setCodigo(r.pixCopiaCola)
      else setErro('O código ainda não está disponível. Consulte o estado antes de pagar.')
    }catch{
      setErro(emitir?'A emissão não foi confirmada. Não tente gerar outro Pix.':'O código existente não está disponível.')
    }finally{travado.current=false;setOcupado(false);void q.refetch()}
  }
  async function conferir(){
    if(travado.current)return
    if(q.data?.estado!=='pix_privado_gerado'){void q.refetch();return}
    travado.current=true;setOcupado(true);setErro('')
    try{
      const r=await api.conferirPixPrivado(id)
      if(r?.estado==='sinal_real_confirmado'){setCodigo('');setCopiado(false)}
      else setErro('O pagamento ainda não foi confirmado. Se você já pagou, não pague novamente.')
    }catch{setErro('Não foi possível confirmar agora. Se você já pagou, não pague novamente.')}
    finally{travado.current=false;setOcupado(false);void q.refetch()}
  }
  if(q.isLoading)return <p className="p-6" role="status">Conferindo o acesso…</p>
  if(q.isError||!q.data)return <p className="p-6" role="alert">Piloto indisponível para esta conta.</p>
  const confirmado=q.data.estado==='sinal_real_confirmado'
  return <main className="mx-auto max-w-lg space-y-4 p-6">
    <h1 className="text-xl font-semibold">Pix privado do Turiva</h1>
    <p>Teste privado, sem contratação de um transfer.</p>
    {q.data.resumo ? <dl className="space-y-3 rounded-xl border p-4" aria-label="Valores da reserva de teste">
      <div><dt>Total simulado da reserva</dt><dd className="font-semibold">{brl(q.data.resumo.totalCentavos)}</dd></div>
      <div><dt>Sinal online ao Turiva</dt><dd className="font-semibold">{brl(q.data.resumo.sinal.centavos)}</dd></div>
      <div><dt>Saldo presencial demonstrativo</dt><dd className="font-semibold">{brl(q.data.resumo.saldo.centavos)}</dd>
        <dd>Em uma reserva real, o saldo seria pago direto ao executador no embarque. Neste teste, não pague esse valor.</dd></div>
    </dl> : <>
      <p><strong>R$ 1,00</strong> de sinal online no Mercado Pago.</p>
      <p>Saldo presencial de teste: R$ 5,67. Não há cobrança desse saldo nesta tela.</p>
    </>}
    {confirmado?<p role="status" className="font-semibold">Sinal confirmado</p>:<>
      {q.data.estado==='aguardando_emissao'&&!tentou&&<form onSubmit={e=>executar(e,true)} className="space-y-3">
        <label htmlFor="cpf-piloto">CPF de quem vai pagar</label>
        <input id="cpf-piloto" inputMode="numeric" autoComplete="off" className="block w-full rounded border p-3" maxLength={14} value={cpf} onChange={e=>setCpf(e.target.value)}/>
        <button disabled={ocupado} type="submit" className="rounded bg-orange-700 px-4 py-3 text-white">Gerar o único Pix de R$ 1,00</button>
      </form>}
      {q.data.estado==='pix_privado_gerado'&&!codigo&&<button disabled={ocupado} onClick={e=>executar(e,false)} className="rounded border px-4 py-3">Ver Pix já gerado</button>}
      {codigo&&<div className="space-y-2">
        <label htmlFor="pix-privado-codigo">Pix copia e cola</label>
        <textarea id="pix-privado-codigo" className="block w-full rounded border p-3" readOnly value={codigo}/>
        <button className="rounded border px-4 py-3" onClick={async()=>{try{await navigator.clipboard.writeText(codigo);setCopiado(true)}catch{setErro('Selecione e copie o código no campo acima.')}}}>
          {copiado?'Copiado':'Copiar código'}
        </button>
      </div>}
      {erro&&<p role="alert">{erro}</p>}
      <button className="block underline" disabled={ocupado} onClick={conferir}>Conferir confirmação</button>
    </>}
  </main>
}
export default function PixPrivado(){
 const {id:daRota}=useParams(),[params]=useSearchParams(),{user}=useAuth()
 const id=daRota || params.get('reserva')
 if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id??''))return <p className="p-6" role="alert">Abra o link privado completo do seu teste.</p>
 return <Piloto key={user?.id+':'+id} userId={user?.id} id={id}/>
}
