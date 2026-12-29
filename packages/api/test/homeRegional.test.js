import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { nomeDaCidade, ehJeri, guiaDaCidade, nomeCurtoDaCidade, tituloBannerRegional, imagemBannerRegional, centroDaDescoberta, consultaMapa, etiquetaServico } from '../../turista/src/lib/homeRegional.mjs'

const lauro={ id:'lauro', name:'Lauro de Freitas',center_latitude:-12.893,center_longitude:-38.327 }
const jeri={id:'jeri',name:'Jericoacoara',center_latitude:-2.7939,center_longitude:-40.5137}
const prea={id:'prea',name:'Praia do Preá'}
const copy={descobrir:'Descubra Lauro de Freitas',fallback:'Lauro de Freitas te espera!'}
test('título antigo do banner e templates acompanham realmente a cidade selecionada',()=>{
  assert.equal(tituloBannerRegional('Descubra Jericoacoara',lauro,copy),copy.descobrir)
  assert.equal(tituloBannerRegional('Descubra {{cidade}}',lauro,copy),copy.descobrir)
  assert.equal(tituloBannerRegional('Viva o melhor de Jeri',lauro,copy),copy.descobrir)
  assert.equal(tituloBannerRegional('Viaje com a Turiva',lauro,copy),'Viaje com a Turiva')
  assert.equal(tituloBannerRegional('',lauro,copy),copy.fallback)
  assert.equal(tituloBannerRegional('Descubra Jericoacoara',null,copy),copy.fallback)
})
test('guia e fotografia exclusivos da região original não se passam por outra cidade',()=>{
  assert.equal(guiaDaCidade(lauro),null)
  assert.equal(guiaDaCidade(jeri),'jericoacoara/')
  assert.equal(guiaDaCidade(prea),'prea/')
  assert.equal(ehJeri({name:'Jijoca de Jericoacoara'}),false)
  assert.equal(nomeCurtoDaCidade({name:'Jijoca de Jericoacoara'}),'Jijoca de Jericoacoara')
  assert.equal(imagemBannerRegional(lauro,'foto-jeri','foto-lauro'),'foto-lauro')
  assert.equal(imagemBannerRegional(lauro,'foto-jeri',null),null)
  assert.equal(imagemBannerRegional(jeri,'foto-jeri','outra'),'foto-jeri')
})
test('busca Descubra respeita seleção manual mesmo com GPS em outro município',()=>{
  const gps={lat:-2.79,lon:-40.51}
  assert.deepEqual(centroDaDescoberta(lauro,gps,true),{lat:-12.893,lon:-38.327})
  assert.deepEqual(centroDaDescoberta(jeri,gps,false),gps)
  assert.equal(centroDaDescoberta({id:'incompleta'},gps,true),null)
  assert.equal(centroDaDescoberta(null,gps,false),null)
  assert.equal(consultaMapa({name:'Hotel da Praia'},lauro),'Hotel da Praia, Lauro de Freitas')
  assert.equal(consultaMapa({name:'Hotel',address:'Rua da Praia'},lauro),'Hotel, Rua da Praia, Lauro de Freitas')
})
test('etiqueta e pastilha usam a categoria de catálogo e não uma tag antiga',()=>{
  assert.equal(etiquetaServico({categories:{name:'Transfer sob cotação'},tags:['Pôr do Sol']}),'Transfer sob cotação')
  assert.equal(etiquetaServico({tags:['Praia']}),'Praia')
  assert.equal(etiquetaServico({}),null)
})
test('Home, Descubra e feed usam localidade selecionada; chaves estão em três idiomas',()=>{
  const ler=p=>readFileSync(new URL('../../turista/src/'+p,import.meta.url),'utf8')
  const home=ler('pages/HomeDesktop.jsx'), feed=ler('pages/Feed.jsx'), desc=ler('pages/DiscoverVillage.jsx')
  assert.match(home,/tituloBannerRegional\(bannerTitle, region/)
  assert.match(home,/imagemBannerRegional\(region, bannerImg/)
  assert.match(home,/setChip\(''\).*region\?\.id/)
  assert.match(home,/tag=\{tagFor\(tour\)\}/)
  assert.match(feed,/centroDaDescoberta\(region, userCoords, manualRegion\)/)
  assert.doesNotMatch(feed,/Jericoacoara começa aqui|JERI_CENTER|place\.name\} Jericoacoara/)
  assert.match(desc,/setSEO\(\{title:titulo\}\)/)
  for(const idioma of ['pt','en','es']) {
    const i=JSON.parse(ler('i18n/locales/'+idioma+'.json'))
    assert.match(i.homePg.discoverPlace,/\{\{place\}\}/)
    assert.match(i.homePg.pageTitle,/\{\{place\}\}/)
    assert.match(i.feedPg.tripStartsHere,/\{\{place\}\}/)
  }
})
