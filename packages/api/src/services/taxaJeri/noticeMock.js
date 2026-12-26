import { enviarTextoPagamento } from '../avisoPagamentoWhatsapp.js'

// Exercita o mesmo contrato do remetente Turiva, sem ler credenciais,
// sem usar telefone de cliente e sem permitir chamada de rede.
export async function simularEnvioTaxa(message) {
  let calls=0
  const response=await enviarTextoPagamento({
    phone:'5500000000000', message,
    base:'https://mock.invalid',instance:'hml',token:'hml',clientToken:'hml',
    fetchImpl:async (url,options)=>{
      const body=JSON.parse(options.body)
      if(!url.startsWith('https://mock.invalid/')||body.message!==message||body.phone!=='5500000000000')throw new Error('mock inválido')
      if(options.method!=='POST'||options.headers['Client-Token']!=='hml')throw new Error('contrato inválido')
      calls++
      return {ok:true,status:200,json:async()=>({messageId:'simulacao-taxajeri'})}
    }
  })
  return {mode:'simulated',accepted:response.accepted&&calls===1,message}
}
