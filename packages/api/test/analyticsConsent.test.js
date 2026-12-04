import test from 'node:test'
import assert from 'node:assert/strict'
import { validAnalyticsId, publicAnalyticsPath, syncAnalytics } from '../../turista/src/lib/analytics.mjs'
test('GA4 validates identifiers and strips sensitive URLs and query parameters',()=>{
  assert.equal(validAnalyticsId('G-CE18BW6MDB'),'G-CE18BW6MDB')
  assert.equal(validAnalyticsId('AW-123456789'),null)
  assert.equal(publicAnalyticsPath('/eventos/','?aba=guia&email=secret@example.com'),'/eventos/?aba=guia')
  assert.equal(publicAnalyticsPath('/destinos/lagun-beach-club/','?token=secret'),'/destinos/lagun-beach-club/')
  for(const path of ['/checkout/sucesso','/perfil','/minhas-reservas/abc','/redefinir-senha','/oferta/abc','/a/code','/op/123','/admin','/carrinho'])assert.equal(publicAnalyticsPath(path),null)
})
test('no tag before consent or outside public domain; allowed visit sends one clean page_view; withdrawal disables',()=>{
  const id='G-CE18BW6MDB',created=[]
  const win={location:{hostname:'turivabrasil.com',origin:'https://turivabrasil.com'}}
  const doc={referrer:'https://google.com/search?q=private',querySelector:()=>null,createElement:()=>({}),head:{appendChild:s=>created.push(s)}}
  const args={id,choice:null,pathname:'/eventos',search:'?aba=guia&token=private'}
  assert.equal(syncAnalytics(args,win,doc),false)
  assert.equal(created.length,0)
  assert.equal(syncAnalytics({...args,choice:'denied'},win,doc),false)
  assert.equal(syncAnalytics({...args,choice:'granted',pathname:'/checkout/pagamento'},win,doc),false)
  assert.equal(created.length,0)
  const preview={location:{hostname:'localhost',origin:'http://localhost'}}
  assert.equal(syncAnalytics({...args,choice:'granted'},preview,doc),false)
  assert.equal(syncAnalytics({...args,choice:'granted'},win,doc),true)
  assert.equal(created.length,1)
  assert.equal(created[0].src,'https://www.googletagmanager.com/gtag/js?id='+id)
  const events=()=>win.dataLayer.map(v=>Array.from(v)).filter(v=>v[0]==='event'&&v[1]==='page_view')
  assert.equal(events().length,1)
  assert.equal(events()[0][2].page_location,'https://turivabrasil.com/eventos/?aba=guia')
  assert.equal(events()[0][2].page_referrer,'https://google.com/')
  assert.equal(JSON.stringify(win.dataLayer).includes('private'),false)
  assert.equal(syncAnalytics({...args,choice:'granted'},win,doc),true);assert.equal(events().length,1)
  syncAnalytics({...args,choice:'granted',pathname:'/transfers'},win,doc);assert.equal(events().length,2)
  syncAnalytics({...args,choice:'granted',pathname:'/checkout/pagamento'},win,doc)
  assert.equal(win['ga-disable-'+id],true);assert.equal(events().length,2)
  syncAnalytics({...args,choice:'granted'},win,doc);assert.equal(events().length,3)
  syncAnalytics({...args,choice:'denied'},win,doc);assert.equal(win['ga-disable-'+id],true)
  assert.equal(created.length,1)
})
