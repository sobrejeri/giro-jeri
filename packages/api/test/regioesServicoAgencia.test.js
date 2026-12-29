import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { regioesDoCadastro, regioesSelecionadas } from '../src/lib/regioesServicoAgencia.js';
import { passeioSchema, rotaSchema, veiculoSchema } from '../src/lib/catalogoAgencia.js';
import { abrirLoja, passeiosDaLoja } from '../../turista/src/lib/lojaAberta.js';

const a='10000000-0000-4000-8000-000000000001', b='10000000-0000-4000-8000-000000000002', c='10000000-0000-4000-8000-000000000003';
test('herda as cidades se cliente antigo não passou seleção; permite subset sem trocar principal indevidamente', () => {
  assert.deepEqual(regioesSelecionadas([a,b]), {region_id:a,region_ids:[a,b]});
  assert.deepEqual(regioesSelecionadas([a,b],[b]), {region_id:b,region_ids:[b]});
  assert.deepEqual(regioesSelecionadas([a,b],[b,a],b), {region_id:b,region_ids:[a,b]});
  assert.deepEqual(regioesDoCadastro({region_id:b,region_ids:[a,b]}),[b,a]);
});
test('rejeita cidades fora da agência ou desativadas; rejeita vazio', () => {
  assert.throws(()=>regioesSelecionadas([a,b],[b,c]), {status:403});
  assert.throws(()=>regioesSelecionadas([a,b],[]), {status:400});
  assert.throws(()=>regioesSelecionadas([],undefined), {status:400});
});
test('schemas aceitam seleção apenas em passeio e rota; entradas vazias ou repetidas falham', () => {
  const passeio={name:'Passeio Litoral',short_description:'Passeio regional personalizado',category_id:a,sob_cotacao:true};
  const rota={origin_name:'Cidade A',destination_name:'Cidade B',sob_cotacao:true};
  for(const [schema,dados] of [[passeioSchema,passeio],[rotaSchema,rota]]) {
    assert.deepEqual(schema.parse({...dados,region_ids:[b]}).region_ids,[b]);
    assert.equal(schema.safeParse({...dados,region_ids:[]}).success,false);
    assert.equal(schema.safeParse({...dados,region_ids:[a,a]}).success,false);
    assert.equal(schema.safeParse({...dados,region_ids:['invalido']}).success,false);
  }
  assert.equal(veiculoSchema.safeParse({name:'Helicóptero',seat_capacity:3,region_ids:[a]}).success,false);
});
test('site da agência não recoloca passeio de cidade excluída no resultado filtrado', () => {
  abrirLoja({id:'agencia',proprios:[{id:'local'},{id:'fora'}],passeios:new Set(['oficial'])});
  try {
    const lista=[{id:'oficial',quote_only:false},{id:'local',quote_only:false}];
    assert.deepEqual(passeiosDaLoja(lista,12,b).map(x=>x.id),['local','oficial']);
    assert.deepEqual(passeiosDaLoja([],12,b),[]);
    assert.deepEqual(passeiosDaLoja(lista,12).map(x=>x.id),['local','fora','oficial']);
  } finally { abrirLoja(null); }
});
test('cadastro e edição de passeios e rotas, ida e volta, usam as cidades e validam antes de gravar; frota mantém herança',()=>{
  const ler = p => readFileSync(new URL(p, import.meta.url), 'utf8');
  const server=ler('../src/routes/agencyCatalog.js');
  assert.match(server,/regioesSelecionadas\(await regioesDaAgencia\(req.user.id\), f.region_ids\)/);
  assert.match(server,/criarRota\(req, f, base, capa, regiao\)/);
  assert.match(server,/destination_name: f.origin_name \} \}, capa, regiao\)/);
  assert.match(server,/f.region_ids === undefined \? \{\} : regioesSelecionadas\(await regioesDaAgencia\(req.user.id\), f.region_ids, pai.region_id\)/);
  assert.match(server,/mudar\('transfers', atual.transfer_id, req.user.id, \{ \.\.\.operacao\(f\), \.\.\.regiao/);
  assert.match(server,/mudar\('tours', atual.id, req.user.id, \{ \.\.\.linha, \.\.\.regiao/);
  const form=ler('../../operador/src/components/catalogo/formularios.jsx');
  assert.equal((form.match(/<CidadesDoServico r=\{cidades\}/g)||[]).length,2);
  assert.equal((form.match(/m.mutate\(\{ region_ids: cidades.ids/g)||[]).length,2);
  assert.match(form,/minhas.has\(r.id\)&&r.is_active===true&&r.ativavel!==false/);
  assert.match(form,/export function FormVeiculo[\s\S]*?<RegioesHerdadas/);
  const api=ler('../../turista/src/lib/api.js');
  assert.match(api,/passeiosDaLoja\(lembrarAgencia\(r\), limit, params.region_id\)/);
});
