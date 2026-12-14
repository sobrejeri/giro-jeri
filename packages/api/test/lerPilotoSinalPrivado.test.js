import test from 'node:test'; import assert from 'node:assert/strict';
import { criarLeituraPilotoSinalPrivado } from '../src/services/lerPilotoSinalPrivado.js';
const id='10000000-0000-4000-8000-000000000001';
const entrar=async ({cfg=true,idUsuario=id,estado='previa_privada',emissao=false}={})=>{
  let calls=0,status=200,data;
  const h=criarLeituraPilotoSinalPrivado({ligado:()=>cfg,consultar:async (b,u)=>{
    calls++;assert.equal(b,id);assert.equal(u,idUsuario);
    return {estado,emissao_habilitada:emissao,segredo:'não deve sair'};
  }});
  await h({params:{id},user:{id:idUsuario}},{set(k,v){assert.equal(v,'no-store')},status(n){status=n;return this},json(x){data=x}},e=>{throw e});
  return {status,data,calls};
};
test('sem ativação ou sessão válida nem consulta',async()=>{
  for(const x of [{cfg:false},{idUsuario:''}]){const r=await entrar(x);assert.equal(r.status,404);assert.equal(r.calls,0)}
});
test('prévia privada devolve só o modo; estado divergente não abre',async()=>{
  assert.deepEqual((await entrar()).data,{modo:'piloto_privado',emissaoHabilitada:false});
  assert.equal((await entrar({estado:'indisponivel'})).status,404);assert.equal((await entrar({emissao:true})).status,404);
});
