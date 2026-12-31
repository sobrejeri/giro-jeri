import test from 'node:test'
import assert from 'node:assert/strict'
import { gruposDeRotas, modalDaRota, buscaRota, aerea } from '../src/lib/modalTranslado.js'
const terra={id:'t',origin_name:'Jeri',destination_name:'Fortaleza',transfers:{modal:'terrestre',is_exclusive:false}}
const ar={id:'a',origin_name:'Jeri',destination_name:'Fortaleza',transfers:{modal:'aereo',is_exclusive:false}}
const ar2={id:'a2',transfers:{modal:'Aéreo',is_exclusive:true}}
const agua={id:'w',transfers:{modal:'aquatico',is_exclusive:true}}
test('carrosséis por modalidade, não por exclusividade: mesmo trecho continua em ambos',()=>{
 assert.deepEqual(gruposDeRotas([ar,agua,terra,ar2]).map(g=>[g.modal,g.rotas.map(r=>r.id)]),[['terrestre',['t']],['aereo',['a','a2']],['aquatico',['w']]])
 assert.equal(aerea(ar),true);assert.equal(aerea(agua),false)
 assert.equal(modalDaRota({}), 'terrestre')
 assert.equal(modalDaRota({transfers:{is_exclusive:true}}),'outros')
 assert.deepEqual(gruposDeRotas([ar]).map(g=>g.modal),['aereo'])
 assert.equal(buscaRota(ar,'aéreo'),true);assert.equal(buscaRota(terra,'aéreo'),false)
 assert.equal(buscaRota(ar,'fortaleza'),true)
})
test('loja com rota própria terrestre não apaga rota aérea igual',async()=>{
 const {abrirLoja,rotasDaLoja}=await import('../src/lib/lojaAberta.js')
 abrirLoja({rotasProprias:new Set(['t']),rotasFora:new Set(),cotacao:true})
 const publicada={...terra,id:'t-turiva'}
 assert.deepEqual(rotasDaLoja([terra,publicada,ar]).map(r=>r.id),['t','a'])
 abrirLoja(null)
})
