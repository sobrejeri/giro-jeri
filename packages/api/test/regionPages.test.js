import {test} from 'node:test';
import assert from 'node:assert/strict';
import {lerRegioes} from '../src/services/regionPages.js';
import {readFileSync} from 'node:fs';
import {municipioPorCodigo,fusoCompativel} from '../src/services/regionLocations.js';
test('catálogo nacional não é truncado em mil registros',async()=>{
 const todos=Array.from({length:6500},(_,i)=>({id:String(i).padStart(5,'0')}));const ranges=[];
 const result=await lerRegioes(()=>({order(key){assert.equal(key,'id');return this},range(a,b){ranges.push([a,b]);return Promise.resolve({data:todos.slice(a,b+1)})}}));
 assert.deepEqual(result,todos);assert.equal(ranges.length,7);
});
test('catálogo nacional tem todos os códigos únicos, pontos e Barra Grande no Piauí',()=>{
 const sql=readFileSync(new URL('../../../supabase/migrations/20270103130000_turiva_catalogo_regioes_brasil.sql',import.meta.url),'utf8');
 const codes=[...sql.matchAll(/^\('(\d{7})',/gm)].map(x=>x[1]);assert.equal(codes.length,5571);assert.equal(new Set(codes).size,5571);
 assert.ok(codes.every(x=>municipioPorCodigo(x)));assert.match(sql,/city='Cajueiro da Praia',state='Piauí',timezone='America\/Fortaleza',center_latitude=-2.91137,center_longitude=-41.40985/);
 assert.match(sql,/'Barra Grande','Maraú','Bahia','barra-grande-marau-ba'/);assert.match(sql,/'2304251','Cruz','Cruz','Ceará','cruz-ce'/);assert.match(sql,/WHERE slug='cruz' AND name='Praia do Preá'/);assert.match(sql,/ON CONFLICT DO NOTHING/);assert.doesNotMatch(sql,/DELETE FROM public|TRUNCATE TABLE|DROP TABLE public/i);
 assert.equal(fusoCompativel('America/Fortaleza'),true);assert.equal(fusoCompativel('America/Rio_Branco'),false);
});
