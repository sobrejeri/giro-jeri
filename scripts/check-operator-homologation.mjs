// Read-only, no auth or payment calls. Fails closed on parking-only services,
// missing proof, or redirects. This is not a gateway certification.
import {pathToFileURL} from 'node:url'

const defaultOrigin='https://turiva-estacionamento-homologacao.onrender.com'
export const requiredCapabilities=['shared_tour_inventory','shared_tour_operator_acceptance']
export function operatorHomologationOrigin(value){
  const url=new URL(value)
  if(url.protocol!=='https:'||url.username||url.password||url.port||url.pathname!=='/'||
     url.search||url.hash||!/^turiva-[a-z0-9-]+-homologacao\.onrender\.com$/.test(url.hostname))
    throw new Error('Informe a origem HTTPS do serviço de homologação do Turiva, não a produção.')
  return url.origin
}

export async function checkOperatorHomologation(value=defaultOrigin,request=fetch){
  const origin=operatorHomologationOrigin(value)
  const endpoint=origin+'/health'
  const blocked=(reason,extra={})=>({ready:false,endpoint,reason,...extra})
  try{
    const response=await request(endpoint,{method:'GET',headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(45_000)})
    if(!response.ok)return blocked('health_unavailable',{status:response.status})
    const data=await response.json()
    if(data?.status!=='ok')return blocked('health_unavailable',{status:response.status})
    if(data.environment==='parking-sandbox')return blocked('parking_only',{environment:'parking-sandbox'})
    if(data.environment!=='operator-sandbox')return blocked('environment_not_verified')
    if(data.isolated_database!==true)return blocked('isolated_database_not_verified')
    if(!['disabled','simulated'].includes(data.payment_mode)||data.notifications_enabled!==false)
      return blocked('side_effects_not_disabled')
    if(!Array.isArray(data.capabilities))return blocked('operator_capabilities_missing',{missing:requiredCapabilities})
    const missing=requiredCapabilities.filter(key=>!data.capabilities.includes(key))
    if(missing.length)return blocked('operator_capabilities_missing',{missing})
    return {ready:true,endpoint,environment:'operator-sandbox',payment_mode:data.payment_mode}
  }catch{
    return blocked('health_unavailable')
  }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const result=await checkOperatorHomologation(process.argv[2])
    console.log(JSON.stringify(result,null,2))
    if(!result.ready)process.exitCode=1
  }catch(error){
    console.error(error.message)
    process.exitCode=2
  }
}
