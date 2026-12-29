import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import { regioesDaAgencia, filtrarPasseiosDaRegiao, filtrarRotasDaRegiao, filtrarCategoriasTransladoDaRegiao, filtrarCotacoesDaRegiao, cotacoesNaRegiao, servicosVendaNaRegiao, servicoNaRegiao, filtrarDonosVitrine, regioesDosEstadosAgencia, servicoNoEstado, filtrarFrotaDoCatalogo } from '../src/services/regionScope.js';

const user = {id:'agencia',user_type:'operator'};
const admin = {id:'admin',user_type:'admin'};
const tours = [
  {id:'oficial-j', category_id:'CJ',region_id:'F',is_active:true},
  {id:'oficial-f', category_ids:['CF'],region_id:'J',is_active:true},
  {id:'proprio', owner_operator_id:'agencia',region_ids:['F','J'],is_active:true},
  {id:'outra', owner_operator_id:'outra',region_ids:['J'],is_active:true},
];
const routes = [
  {id:'rota-j', transfer_id:'TJ',is_active:true},
  {id:'rota-f', transfer_id:'TF',is_active:true},
  {id:'rota-outra', transfer_id:'TJ',owner_operator_id:'outra',is_active:true},
];
const base = {
  users: [{id:'agencia',region_ids:['J']}],
  tours, transfer_routes:routes,
  categories:[{id:'CJ',region_ids:['J']},{id:'CF',region_ids:['F']}],
  transfers:[{id:'TJ',region_ids:['J']},{id:'TF',region_ids:['F']}],
  transfer_quotes:[{id:'novo-j',region_id:'J'},{id:'novo-f',region_id:'F'},{id:'antigo',region_id:'F',quoted_by_user_id:'agencia'},{id:'loja',region_id:'F'}],
};
function dbFor(overrides = {}) {
  const data = {...base, ...overrides};
  return {from(table) {
    let rows = [...(data[table] || [])];
    const q = {
      select() { return q; },
      order() { return q; },
      in(col,vals) { rows=rows.filter(r=>vals.includes(r[col]));return q; },
      eq(col,val) { rows=rows.filter(r=>r[col]===val);return q; },
      maybeSingle() {return Promise.resolve({data:rows[0]||null,error:null});},
      then(resolve) {return Promise.resolve({data:rows,error:null}).then(resolve);},
    };
    return q;
  }};
}
const ids = rows => rows.map(r=>r.id);
test('agência/vendedor enxerga apenas categoria ativa nas suas regiões, serviço próprio e rota-pai correspondente', async () => {
  const db = dbFor();
  assert.deepEqual(ids(await filtrarPasseiosDaRegiao(db,user,tours)),['oficial-j','proprio']);
  assert.deepEqual(ids(await filtrarRotasDaRegiao(db,user,routes)),['rota-j']);
  assert.deepEqual(ids(await filtrarCategoriasTransladoDaRegiao(db,user,base.transfers)),['TJ']);
});
test('segunda região amplia serviços; zero regiões não libera catálogo; Admin conserva lista toda', async () => {
  const db = dbFor({users:[{id:'agencia',region_ids:['J','F']}]});
  assert.deepEqual(ids(await filtrarPasseiosDaRegiao(db,user,tours)),['oficial-j','oficial-f','proprio']);
  assert.deepEqual(ids(await filtrarRotasDaRegiao(db,user,routes)),['rota-j','rota-f']);
  const empty = dbFor({users:[{id:'agencia',region_ids:[]}]});
  assert.deepEqual(await filtrarPasseiosDaRegiao(empty,user,tours),[]);
  assert.deepEqual(await filtrarRotasDaRegiao(empty,user,routes),[]);
  assert.deepEqual(await filtrarPasseiosDaRegiao(empty,admin,tours), tours);
  assert.deepEqual(await filtrarRotasDaRegiao(empty,admin,routes), routes);
});
test('PDV e seleção direta não aceitam ID fora da cobertura nem serviço de outra agência', async () => {
  const db = dbFor();
  assert.equal(await servicosVendaNaRegiao(db,user,['oficial-j','rota-j']),true);
  for (const id of ['oficial-f','rota-f','outra','rota-outra','inexistente']) assert.equal(await servicosVendaNaRegiao(db,user,[id]),false);
  assert.equal(await servicoNaRegiao(db,user,'tour','oficial-f'),false);
  assert.equal(await servicosVendaNaRegiao(db,user,[]),true);
});
test('fila lê region_id real, mantém propostas assumidas e pedidos já vinculados; preço novo exige região', async () => {
  const db = dbFor();
  const rows = [{id:'novo-j'},{id:'novo-f'},{id:'antigo'},{id:'loja',da_loja:true}];
  assert.deepEqual(ids(await filtrarCotacoesDaRegiao(db,'translado',user,rows)),['novo-j','antigo','loja']);
  assert.deepEqual(ids(await filtrarCotacoesDaRegiao(db,'translado',admin,rows)),ids(rows));
  assert.equal(await cotacoesNaRegiao(db,user,[{region_id:'J'}]),true);
  assert.equal(await cotacoesNaRegiao(db,user,[{region_id:'J'},{region_id:'F'}]),false);
  assert.equal(await cotacoesNaRegiao(db,user,[{}]),false);
  assert.equal(await cotacoesNaRegiao(db,admin,[{region_id:'F'}]),true);
});
test('vitrine filtra regiões de serviço próprio e rota-pai, inclusive região secundária; cliente envia região', () => {
  const tours = readFileSync(new URL('../src/routes/tours.js',import.meta.url),'utf8');
  const transfers = readFileSync(new URL('../src/routes/transfers.js',import.meta.url),'utf8');
  assert.match(tours,/and\(owner_operator_id\.not\.is\.null,or\(region_ids\.cs\./);
  assert.match(tours,/and\(owner_operator_id\.is\.null,or\(/);
  assert.match(tours,/if \(region_id && dona\)[\s\S]{0,100}region_ids\.cs/);
  const linha = transfers.match(/const atende = (r => !region_id[^;]+);/)[1];
  const r = {transfers:{region_id:'J',region_ids:['J','F']}};
  assert.equal(new Function('region_id','r','return ('+linha+')(r)')('F',r),true);
  assert.equal(new Function('region_id','r','return ('+linha+')(r)')('X',r),false);
  assert.ok(transfers.indexOf('filter(atende)')<transfers.indexOf('rotasDoSite(await semCotacaoOrfa(prontas, region_id))'));
  for (const file of ['Transfers.jsx','TransfersDesktop.jsx']) {
    const src = readFileSync(new URL('../../turista/src/pages/'+file,import.meta.url),'utf8');
    assert.ok(src.includes("queryKey: ['transfer-routes', region?.id || null]"));
    assert.ok(src.includes('api.getTransferRoutes(region?.id ? { region_id: region.id } : {})'));
  }
});
test('desmarcar região não apaga serviço antigo, mas o retira da vitrine pública nessa região', async () => {
  const rows = [{id:'oficial'},{id:'proprio',owner_operator_id:'agencia',region_ids:['J','F']}];
  assert.deepEqual(ids(await filtrarDonosVitrine(dbFor(),rows,'J')),['oficial','proprio']);
  assert.deepEqual(ids(await filtrarDonosVitrine(dbFor(),rows,'F')),['oficial']);
  assert.deepEqual(ids(await filtrarDonosVitrine(dbFor({users:[{id:'agencia',region_ids:['J','F']}]}),rows,'F')),['oficial','proprio']);
  assert.deepEqual(ids(await filtrarDonosVitrine(dbFor({users:[{id:'agencia',region_ids:[]}]}),rows,undefined)),['oficial']);
  assert.deepEqual(rows[1].region_ids,['J','F']);
});


test('catálogo estadual inclui cidades do mesmo estado, exclui outros estados e não amplia fila/PDV',async()=>{
 const regions=[{id:'J',state:null,slug:'jericoacoara',is_active:true},{id:'F',state:'CE',is_active:true},{id:'BA',state:'Bahia',is_active:true},{id:'inativa',state:'Ceará',is_active:false}];
 const tp={id:'ba-tour',category_id:'CBA',region_id:'BA',is_active:true};
 const vs=[{id:'veic-ce',region_id:'F',is_active:true},{id:'veic-ba',region_id:'BA',is_active:true},{id:'veic-outra',region_id:'J',owner_operator_id:'outra',is_active:true}];
 const db=dbFor({regions,tours:[...tours,tp],categories:[...base.categories,{id:'CBA',region_ids:['BA']}],vehicles:vs});
 const scope=await regioesDosEstadosAgencia(db,user);
 assert.deepEqual([...scope.ids],['J','F']);assert.deepEqual(scope.estados,['Ceará']);
 assert.deepEqual(ids(await filtrarPasseiosDaRegiao(db,user,[...tours,tp],scope.ids)),['oficial-j','oficial-f','proprio']);
 assert.deepEqual(ids(await filtrarRotasDaRegiao(db,user,routes,scope.ids)),['rota-j','rota-f']);
 assert.deepEqual(ids(filtrarFrotaDoCatalogo(user,vs)),['veic-ce','veic-ba']);
 assert.equal(await servicoNoEstado(db,user,'tour','oficial-f'),true);
 assert.equal(await servicoNoEstado(db,user,'tour','ba-tour'),false);
 assert.equal(await servicoNoEstado(db,user,'vehicle','veic-ba'),true);
 assert.equal(await servicoNaRegiao(db,user,'tour','oficial-f'),false);
 assert.equal(await cotacoesNaRegiao(db,user,[{region_id:'F'}]),false);
 assert.equal(await servicosVendaNaRegiao(db,user,['oficial-f']),false);
 assert.equal(await servicoNoEstado(db,user,'vehicle','veic-outra'),false);
 assert.equal(await servicoNoEstado(dbFor({regions,vehicles:vs,users:[{id:'agencia',region_ids:[]}]}),user,'vehicle','veic-ba'),true);
 assert.deepEqual(ids(filtrarFrotaDoCatalogo(user,[...vs,{id:'opcional',is_transport:false,is_active:true},{id:'inativo',is_active:false}])),['veic-ce','veic-ba','opcional']);
 const multi=dbFor({regions,users:[{id:'agencia',region_ids:['J','BA']}]});
 assert.deepEqual((await regioesDosEstadosAgencia(multi,user)).estados,['Bahia','Ceará']);
 assert.equal((await regioesDosEstadosAgencia(db,admin)).ids,null);
 assert.equal((await regioesDosEstadosAgencia(dbFor({regions,users:[{id:'agencia',region_ids:[]}]}),user)).ids.size,0);
})
