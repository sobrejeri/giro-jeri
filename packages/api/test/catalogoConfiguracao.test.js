import test from 'node:test'
import assert from 'node:assert/strict'
import { decidirModalAgencia, decidirVeiculoAgencia } from '../src/routes/operator.js'
import { faltaNaLoja, lerLoja, lojaPublica, lojaSchema } from '../src/lib/lojaAgencia.js'
import { rotasElegiveisLoja } from '../src/services/lojaPedidos.js'
import { regioesDoCatalogo, filtrarCatalogoPorCidade } from '../../operador/src/lib/configuracaoCatalogo.js'
import { servicosLigados } from '../../operador/src/lib/regraServicos.js'
test('cobertura é somente a seleção salva e ativa',()=>{
 const dados=regioesDoCatalogo({minhas:['1','2','3'],regioes:[{id:'1',state:'CE',is_active:true},{id:'2',state:'CE',is_active:true},{id:'3',state:'BA',is_active:false},{id:'4',state:'BA',is_active:true}]})
 assert.equal(dados.cidades.length,2);assert.deepEqual(dados.estados,['CE'])
})
test('modalidade opt-out preserva bloqueio Admin; opt-in somente quando previamente liberado',()=>{
 assert.equal(decidirModalAgencia({ligar:true,pref:{is_active:false,notes:null}}).acao,'negar')
 const off=decidirModalAgencia({ligar:false,pref:null})
 assert.deepEqual(off.linha,{is_active:false,notes:'__agencia'})
 assert.equal(decidirModalAgencia({ligar:true,pref:off.linha}).acao,'gravar')
 assert.equal(decidirVeiculoAgencia({ligar:true,restrito:true,pref:{is_active:false,notes:'__agencia'}}).acao,'negar')
 assert.equal(decidirVeiculoAgencia({ligar:true,restrito:true,pref:{is_active:false,notes:'__agencia:lib'}}).acao,'gravar')
})
test('catálogo global de frota contém opcionais, não vaza veículos alheios nem burla opt-in',()=>{
 const v=[{id:'a',is_active:true},{id:'op',is_transport:false,is_active:true},{id:'h',requires_opt_in:true},{id:'outro',owner_operator_id:'outra'},{id:'desligado',is_active:false}]
 const d=servicosLigados({veiculos:v,prefs:[],passeios:[],rotas:[]})
 assert.deepEqual(d.veiculos.map(v=>v.id),['a','op','h'])
 assert.equal(d.opera(v[2]),false); assert.equal(d.daAgencia(v[2]),false)
 const filtrado=servicosLigados({veiculos:v,passeios:[{id:'t',categories:{modal:'terrestre'}},{id:'a',categories:{modal:'aereo'}}],rotas:[{id:'r',transfers:{modal:'terrestre'}}],modais:[{id:'m',slug:'terrestre'}],prefs:[{entity_type:'modal',entity_id:'m',is_active:false}]})
 assert.deepEqual(filtrado.passeios.map(t=>t.id),['a']);assert.deepEqual(filtrado.rotas,[]);assert.equal(filtrado.veiculos.length,3)
 const frota=[{id:'buggy',modal:'terrestre',is_transport:true},{id:'heli',modal:'aereo',is_transport:true},{id:'guia',modal:'terrestre',is_transport:false}]
 const so=servicosLigados({veiculos:frota,modais:[{id:'m',slug:'terrestre'}],prefs:[{entity_type:'modal',entity_id:'m',is_active:false}]})
 assert.deepEqual([so.veiculos.length,so.contagem.veiculos],[3,[2,2]],'veículo de modalidade desligada continua na tela, mas fora da conta')
})
test('somente loja personalizada admite rota compatível; simples exige passeio, loja ativa fica ativa',()=>{
 const base={whatsapp:'5585999999999',bio:'Agência',active:true}
 const elementos={foto:'f',capa:'c',rotas:1,passeios:0}
 assert.deepEqual(faltaNaLoja(lerLoja({...base,personalizada:true}),elementos),[])
 assert.deepEqual(faltaNaLoja(lerLoja(base),elementos),['passeios'])
 assert.equal(lerLoja(base).active,true)
 const l=lerLoja({...base,frota_conferida:true}); assert.equal(l.frota_conferida,true)
 assert.equal(lojaSchema.safeParse({frota_conferida:true}).success,true)
 assert.equal(lojaSchema.safeParse({frota_conferida:'sim'}).success,false)
 assert.equal(Object.hasOwn(lojaPublica(l),'frota_conferida'),false)
})
test('rotas elegíveis respeitam preferência, plano, modal/frota, vínculo e compatibilidade',()=>{
 const rs=[{id:'r',quote_only:true},{id:'p',default_price:100},{id:'x',default_price:100},{id:'voo',quote_only:true,modal:'aereo'}]
 const v=[{id:'v',modal:'terrestre',is_active:true,is_transport:true,is_transfer_allowed:true},{id:'a',is_transport:false}]
 const regras=[{service_id:'p',vehicle_id:'v'},{service_id:'x',vehicle_id:'a'}]
 assert.deepEqual(rotasElegiveisLoja(rs,v,regras,{rotas:[],veiculos:[]},false).map(x=>x.id),['r','p'])
 assert.deepEqual(rotasElegiveisLoja(rs,v,regras,{rotas:[],veiculos:[]},true).map(x=>x.id),['p'])
 assert.deepEqual(rotasElegiveisLoja(rs,v,regras,{rotas:[],veiculos:['v']},false),[])
 assert.deepEqual(rotasElegiveisLoja(rs,v,regras,{rotas:['p'],veiculos:[]},true),[])
})

test('filtro visual de cidade respeita locais efetivos e busca de rota/passeio, sem alterar catálogo',()=>{
 const itens=[{id:'p',name:'Lagoa do Paraíso',regioes_exibicao:['jeri','prea']},{id:'r',origin_name:'Fortaleza',destination_name:'Jericoacoara',regioes_exibicao:['jeri'],locais_padrao:['prea']},{id:'s',origin_name:'Camocim',destination_name:'Preá',regioes_exibicao:[]},{id:'n'}]
 assert.deepEqual(filtrarCatalogoPorCidade(itens,'prea').map(x=>x.id),['p'])
 assert.deepEqual(filtrarCatalogoPorCidade(itens,'jeri','fortaleza').map(x=>x.id),['r'])
 assert.deepEqual(filtrarCatalogoPorCidade(itens,'','prea').map(x=>x.id),['s'])
 assert.deepEqual(filtrarCatalogoPorCidade(itens,'','PARAISO').map(x=>x.id),['p'])
 assert.deepEqual(filtrarCatalogoPorCidade(itens).map(x=>x.id),['p','r','s','n'])
 assert.equal(itens.length,4)
})
