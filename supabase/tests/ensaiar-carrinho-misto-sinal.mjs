import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { planejarCarrinhoSinal } from '../../packages/api/src/services/planejarCarrinhoSinal.js';
if(process.env.TURIVA_CARRINHO_ENSAIO!=='1')throw Error('Somente ensaio isolado.');
const sql=async query=>(await promisify(execFile)('psql',['-X','-qAt','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','55431','-U','ensaio','-d','ensaio_previa_comercial_descartavel','-c',query],
 {env:{PATH:process.env.PATH,PGPASSWORD:'ensaio-sem-valor',PGOPTIONS:'-c statement_timeout=6000'},timeout:8000})).stdout.trim();
assert.equal(await sql('select current_database()'),'ensaio_previa_comercial_descartavel');
const cart=[
 {id:'vaga',tipo:'parking',totalCentavos:6000},
 {id:'passeio',tipo:'tour',grupo:'turismo',totalCentavos:10003,aceito:true},
 {id:'transfer',tipo:'transfer',grupo:'turismo',totalCentavos:10003,aceito:true}
];
const [estacionamento,combo]=planejarCarrinhoSinal(cart);
assert.deepEqual(estacionamento,{tipo:'estacionamento',sinalCentavos:900,saldoCentavos:5100,cobrancaHabilitada:false,
 itens:[{id:'vaga',sinalCentavos:900,saldoCentavos:5100}]});
assert.deepEqual(combo,{tipo:'combo_turismo',sinalCentavos:3001,saldoCentavos:17005,cobrancaHabilitada:false,itens:[
 {id:'passeio',sinalCentavos:1501,saldoCentavos:8502},{id:'transfer',sinalCentavos:1500,saldoCentavos:8503}]});
assert.deepEqual(planejarCarrinhoSinal([cart[0],cart[2],cart[1]])[1].itens.sort((a,b)=>a.id.localeCompare(b.id)),combo.itens);
assert.throws(()=>planejarCarrinhoSinal([{...cart[0],grupo:'turismo'},...cart.slice(1)]));
assert.throws(()=>planejarCarrinhoSinal([cart[1],{...cart[2],aceito:false}]));
// Ensaio, não é modelo de persistência ou migration do sistema real.
await sql(`create schema carrinho_misto_ensaio;
 create table carrinho_misto_ensaio.vaga(id int primary key);
 insert into carrinho_misto_ensaio.vaga values(1);
 create table carrinho_misto_ensaio.solicitacao(id int primary key, vaga int references carrinho_misto_ensaio.vaga,
   periodo tstzrange not null, expira timestamptz not null, liberada timestamptz);
 alter table carrinho_misto_ensaio.solicitacao add exclude using gist(vaga with =, periodo with &&) where (liberada is null);
 create function carrinho_misto_ensaio.tentar(p_id int) returns text language plpgsql as $$
 begin
   perform 1 from carrinho_misto_ensaio.vaga where id=1 for update;
   update carrinho_misto_ensaio.solicitacao set liberada=clock_timestamp() where vaga=1 and liberada is null and expira<=clock_timestamp();
   if exists(select 1 from carrinho_misto_ensaio.solicitacao where id=p_id and liberada is null) then return 'ja_reservada';end if;
   begin
     insert into carrinho_misto_ensaio.solicitacao values(p_id,1,tstzrange('2099-01-01T12:00Z','2099-01-02T12:00Z','[)'),
        clock_timestamp()+interval '15 minutes',null);
     return 'vaga_protegida';
   exception when exclusion_violation then return 'sem_vaga';
   end;
 end $$;`);
const tentativas=await Promise.all([1,2].map(id=>sql('select carrinho_misto_ensaio.tentar('+id+')')));
assert.deepEqual([...tentativas].sort(),['sem_vaga','vaga_protegida']);
assert.equal(await sql('select count(*) from carrinho_misto_ensaio.solicitacao where liberada is null'),'1');
const vencedor=tentativas.indexOf('vaga_protegida')+1, outro=vencedor===1?2:1;
assert.equal(await sql('select carrinho_misto_ensaio.tentar('+vencedor+')'),'ja_reservada');
await sql("update carrinho_misto_ensaio.solicitacao set expira=clock_timestamp()-interval '1 minute'");
assert.equal(await sql('select carrinho_misto_ensaio.tentar('+outro+')'),'vaga_protegida');
assert.equal(await sql('select count(*) from carrinho_misto_ensaio.solicitacao where liberada is null'),'1');
assert.equal(await sql('select count(*) from public.payments'),'0');
console.log('Última vaga protegida até expirar; centavo do combo distribuído sem incluir estacionamento.');
