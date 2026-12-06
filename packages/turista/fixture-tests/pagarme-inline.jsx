// Vite development fixture only. No private key or real payment server.
import React, {useState} from 'react'
import {createRoot} from 'react-dom/client'
import {FormularioCartaoPagarme} from '../src/pages/checkout/CheckoutPayment.jsx'

if (!import.meta.env.DEV || !['127.0.0.1','localhost'].includes(location.hostname)) {
  throw new Error('Use only in local test')
}
const nativeFetch=window.fetch.bind(window)
window.fixtureTokenCalls=0
window.fetch=async(input,init)=>{
  const url=new URL(input,location.href)
  if(url.origin==='https://api.pagar.me'&&url.pathname==='/core/v5/tokens'
    &&url.searchParams.get('appId')==='pk_test_fixture'&&init?.method==='POST'){
    // No nested inspection, logs, or persistence of card/CPF data.
    window.fixtureTokenCalls++
    return Response.json({id:'tok_fixture_'+window.fixtureTokenCalls})
  }
  if(url.origin==='https://viacep.com.br'){
    return Response.json({logradouro:'Rua de teste',localidade:'Cidade de teste',uf:'CE'})
  }
  if(url.origin===location.origin&&url.pathname==='/__fixture-card-submit')return nativeFetch(input,init)
  throw new Error('Chamada externa bloqueada no ensaio.')
}
function Fixture(){
  const [approved,setApproved]=useState(false)
  async function onPagar(body){
    const response=await fetch('/__fixture-card-submit',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
    })
    if(!response.ok)throw new Error('Resposta indisponível. Tente novamente.')
    setApproved(true)
    return {status:'approved'}
  }
  return approved?<p>Pagamento simulado confirmado</p>:(
    <FormularioCartaoPagarme amount={100} publicKey="pk_test_fixture" maxParcelas={2}
      installmentFees={{2:3.06}} onPagar={onPagar}/>
  )
}
createRoot(document.getElementById('root')).render(<Fixture/>)
