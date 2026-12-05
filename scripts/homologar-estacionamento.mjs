import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { createServer as createVite } from 'vite'
import { actors, sites, parkingLifecycleFixture } from '../e2e/helpers/parking-lifecycle-fixture.mjs'

if (!process.argv.includes('--fixtures')) throw new Error('This server requires --fixtures and is local only.')
const root=fileURLToPath(new URL('../packages/turista/',import.meta.url))
const port=5179
process.env.VITE_API_URL=''
const fixture=await parkingLifecycleFixture()
let vite
try {
  process.chdir(root)
  vite=await createVite({root,appType:'spa',server:{middlewareMode:true,hmr:false}})
} catch(e) { await fixture.close(); throw e }

const testCms=JSON.stringify({customer:actors.customer,token:fixture.apiToken('customer'),sites})
const panel=`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Homologação local Turiva</title><style>
body{font:16px system-ui;max-width:740px;padding:20px;margin:auto;line-height:1.5;color:#142239}
button{padding:10px;margin:5px;cursor:pointer}h1{margin-bottom:0}pre{padding:12px;background:#eef2f6;overflow:auto}
</style><h1>Estacionamento Turiva</h1><p><strong>Teste local:</strong> dados fictícios, cartão simulado, sem envio nem cobrança.</p>
<p>Abra um carrinho fictício, clique em <strong>Solicitar tudo</strong> e volte a esta aba. Depois use os botões abaixo na ordem.</p>
<button onclick="cart('a')">Abrir carrinho da unidade A</button>
<button onclick="cart('b')">Abrir carrinho da unidade B</button>
<h2>Operação de teste</h2>
<button onclick="run('state')">Atualizar reservas</button>
<button onclick="run('before')">Cliente: tentar pagar antes do aceite</button>
<button onclick="run('wrong')">Parceiro da outra unidade: tentar aceitar</button>
<button onclick="run('accept')">Parceiro correto: aceitar</button>
<button onclick="run('other')">Outro cliente: tentar pagar</button>
<button onclick="run('pay')">Cliente: simular pagamento</button>
<button onclick="run('pay')">Cliente: repetir confirmação</button>
<pre id="status" aria-live="polite"></pre>
<script>
const seed=${testCms};
function cart(key){
 const lot=seed.sites[key], start=new Date(Date.now()+432000000).toISOString(),
 end=new Date(Date.parse(start)+86400000).toISOString(), amount=key==='a'?35:55;
 localStorage.setItem('giro_user',JSON.stringify(seed.customer));
 localStorage.setItem('giro_token',seed.token);
 localStorage.setItem('giro_lang','pt');
 localStorage.setItem('turiva_cart_v1',JSON.stringify([{id:'park-'+lot.id+'-'+start+'-'+end,
 kind:'parking', name:lot.name,lot_name:lot.name,lot_id:lot.id,diarias:1,total:amount,
 start_at:start,end_at:end,vehicle_type:'moto',plate:'TST0A00',parking_vehicles:[{vehicle_type:'moto',plate:'TST0A00'}]}]));
 window.open('/carrinho/','_blank','noopener');
}
async function run(action){
 const response=await fetch('/__homologacao/steps/'+action,{method:'POST'});
 document.getElementById('status').textContent=JSON.stringify(await response.json(),null,2);
}
run('state');
</script></html>`

function json(res,code,data) {
  res.writeHead(code,{'content-type':'application/json; charset=utf-8'})
  res.end(JSON.stringify(data))
}
function overview() {
  return {reservas:fixture.reservations.map(r=>({codigo:r.code,unidade:r.lot_id===sites.a.id?'A':'B',estado:r.status,pagamento:r.payment_status,total:r.total_amount})),
    chamadas_simuladas:fixture.gateway.length, chamadas_externas_enviadas:0}
}
const app=createServer(async (req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; media-src 'self' blob:; font-src 'self' data:; frame-src 'none'; base-uri 'self'; form-action 'self'")
  try {
    if (req.headers.host !== '127.0.0.1:'+port) return json(res,421,{error:'Abra pelo endereço local exibido no terminal.'})
    const {pathname}=new URL(req.url,'http://127.0.0.1:'+port)
    if (pathname==='/__homologacao/' && req.method==='GET') {
      res.writeHead(200,{'content-type':'text/html; charset=utf-8'});return res.end(panel)
    }
    const action=pathname.match(/^\/__homologacao\/steps\/(state|before|wrong|accept|other|pay)$/)?.[1]
    if (action && req.method==='POST') {
      if (req.headers.origin !== 'http://127.0.0.1:'+port) return json(res,403,{error:'Origem inválida.'})
      if (action==='state') return json(res,200,overview())
      const r=fixture.reservations.at(-1)
      if (!r) return json(res,409,{error:'Envie o pedido do carrinho primeiro.'})
      const inA=r.lot_id===sites.a.id
      const reply=action==='accept'||action==='wrong'
        ? await fixture.request('/api/parking/reservations/'+r.id+'/accept',{
          actor:action==='accept'?(inA?'ownerA':'ownerB'):(inA?'ownerB':'ownerA'),method:'POST',body:{}})
        : await fixture.pay(r.id,action==='other'?'outsider':'customer')
      return json(res,200,{resposta:reply.status,detalhe:await reply.json(),...overview()})
    }
    if (pathname.startsWith('/api/')) {
      // No browser requests may reach the payment adapter or foreign services.
      const pathAllowed=/^\/api\/parking\/(lots(?:\/[a-f0-9-]{36})?|reservations(?:\/[a-f0-9-]{36})?)$/.test(pathname)
      const isQuote=pathname==='/api/parking/quote'
      if (!pathAllowed && !isQuote) return json(res,req.method==='GET'?200:403,[])
      const actor=req.headers.authorization==='Bearer '+fixture.apiToken('customer')?'customer':undefined
      if (req.method==='POST' && pathname!=='/api/parking/reservations' && !isQuote) return json(res,403,{error:'Ação fora da homologação'})
      if (!['GET','POST'].includes(req.method)) return json(res,405,{error:'Método fora da homologação'})
      let data=''
      for await (const chunk of req) {
        data+=chunk
        if (data.length>8192) return json(res,413,{error:'Dados acima do limite de teste'})
      }
      const reply=await fixture.request(pathname,{actor,method:req.method,body:data?JSON.parse(data):undefined})
      return json(res,reply.status,await reply.json())
    }
    return vite.middlewares(req,res)
  } catch { return json(res,400,{error:'Operação de teste indisponível.'}) }
})
app.listen(port,'127.0.0.1',()=>console.log('Homologação local: http://127.0.0.1:'+port+'/__homologacao/'))
async function stop(){
  await new Promise(resolve=>app.close(resolve))
  await vite.close()
  await fixture.close()
  process.exit(0)
}
process.once('SIGINT',stop)
process.once('SIGTERM',stop)
