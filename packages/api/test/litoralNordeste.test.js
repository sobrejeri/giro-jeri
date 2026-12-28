import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { municipioPorCodigo, fusoCompativel } from '../src/services/regionLocations.js'
const sql=readFileSync(new URL('../../../supabase/migrations/20270103120000_turiva_litoral_nordeste.sql',import.meta.url),'utf8')
test('cidades litorâneas do IBGE: 156 códigos únicos dos nove estados e coordenadas reais',()=>{
 const linhas=[...sql.matchAll(/^\('(\d{7})','(?:[^']|'')+','([A-Z]{2})','(?:[^']|'')+','[^']+',(-?[\d.]+),(-?[\d.]+),'([^']+)'\)/gm)]
 assert.equal(linhas.length,156)
 assert.equal(new Set(linhas.map(x=>x[1])).size,156)
 const cont={}
 for(const [,code,uf,lat,lon,tz] of linhas){
  const c=municipioPorCodigo(code);assert.equal(c.uf,uf);assert.equal(c.lat,+lat);assert.equal(c.lon,+lon)
  cont[uf]=(cont[uf]||0)+1
  assert.equal(fusoCompativel(tz),code!=='2605459')
 }
 assert.deepEqual(cont,{MA:33,PI:4,CE:20,RN:23,PB:10,PE:14,AL:15,SE:7,BA:30})
})
test('catálogo é aditivo e bloqueado para acesso direto; sem app antigo mostrar cidades vazias',()=>{
 assert.match(sql,/ADD COLUMN IF NOT EXISTS catalog_only boolean NOT NULL DEFAULT false/)
 assert.match(sql,/WHERE r.catalog_only AND r.is_active/)
 assert.match(sql,/t\.approval_status='approved'/)
 assert.match(sql,/tr\.approval_status='approved'/)
 assert.match(sql,/r\.id=ANY\(u\.region_ids\)/)
 assert.match(sql,/FROM PUBLIC,anon,authenticated,service_role/)
 assert.match(sql,/coalesce\(ibge_code,c.code\)/)
 assert.doesNotMatch(sql,/DELETE FROM|TRUNCATE TABLE|DROP TABLE/i)
})
