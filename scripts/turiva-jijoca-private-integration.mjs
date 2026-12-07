import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import express from 'express';
import { createClient } from '@supabase/supabase-js';

if (process.env.TURIVA_DISPOSABLE_STACK !== '1') throw new Error('Disposable stack only');
const cfg = JSON.parse(await readFile(process.argv[2], 'utf8'));
const endpoint = new URL(cfg.API_URL);
assert.equal(endpoint.protocol, 'http:');
assert.ok(['127.0.0.1', 'localhost'].includes(endpoint.hostname));
assert.equal(endpoint.port, '54321');
assert.match(cfg.DB_URL, /^postgresql:\/\/postgres:postgres@(127\.0\.0\.1|localhost):54322\/postgres$/);
assert.ok(cfg.SERVICE_ROLE_KEY && cfg.ANON_KEY);
Object.assign(process.env, {
  SUPABASE_URL: endpoint.origin,
  SUPABASE_SERVICE_ROLE_KEY: cfg.SERVICE_ROLE_KEY,
  SUPABASE_ANON_KEY: cfg.ANON_KEY,
});
const { default: router } = await import('../packages/api/src/routes/admin.js');
const root = createClient(endpoint.origin, cfg.SERVICE_ROLE_KEY, { auth:{ persistSession:false,autoRefreshToken:false } });
const roleClient = () => createClient(endpoint.origin, cfg.ANON_KEY, { auth:{ persistSession:false,autoRefreshToken:false } });
function dataOf({data, error}) {
  if (error) throw Error(error.message);
  return data;
}
async function signIn(role) {
  const email = `jijoca-${role}-${randomUUID()}@example.test`;
  const password = `Ci!${randomUUID()}`;
  const auth = dataOf(await root.auth.admin.createUser({ email,password,email_confirm:true }));
  dataOf(await root.from('users').insert({ auth_id:auth.user.id, email, full_name:'Perfil fictício da homologação', user_type:role }));
  const client = roleClient();
  const session = dataOf(await client.auth.signInWithPassword({email,password})).session;
  assert.ok(session.access_token);
  return { client, token:session.access_token };
}

const app = express();
app.use(express.json());
app.use('/api/admin',router);
app.use((error,_req,res,_next) => res.status(500).json({ code:error.code || 'unexpected' }));
const server = app.listen(0,'127.0.0.1');
await once(server,'listening');
try {
  const out='850a3dfe-4e22-4281-b33e-001affa6178f';
  const back='835496e7-091d-417c-a04d-75107969af33';
  const admin = await signIn('admin');
  const tourist = await signIn('tourist');
  const body={ expected_updated_at:'2026-12-07T12:30:00.012345Z',hilux_cents:20000,jardineira_cents:20000 };
  const uri = (id) => `http://127.0.0.1:${server.address().port}/api/admin/transfer-routes/${id}/first-vehicle-matrix`;
  async function save(token, payload = body, route = out) {
    const headers={'content-type':'application/json'};
    if (token) headers.authorization=`Bearer ${token}`;
    const r=await fetch(uri(route),{method:'POST',headers,body:JSON.stringify(payload)});
    return {status:r.status, data:await r.json()};
  }
  const pricing = async () => dataOf(await root.from('vehicle_pricing_rules').select('service_id,vehicle_id,base_price').eq('service_type','transfer'));
  for (const client of [roleClient(),tourist.client,admin.client]) {
    const {error}=await client.rpc('save_jijoca_first_vehicle_matrix',{
      p_route:out,p_expected_updated_at:body.expected_updated_at,p_hilux_cents:20000,p_jardineira_cents:20000,
    });
    assert.equal(error?.code,'42501','direct RPC must be denied even to logged-in admins');
  }
  assert.equal((await save(null)).status,401);
  assert.equal((await save(tourist.token)).status,403);
  assert.equal((await save(admin.token,body,back)).status,404);
  assert.equal((await save(admin.token,{...body,jardineira_cents:null})).status,400);
  assert.deepEqual(await pricing(),[]);
  assert.deepEqual(await save(admin.token,{...body,jardineira_cents:20100}),{status:500,data:{code:'23514'}});
  assert.deepEqual(await pricing(),[]);
  assert.deepEqual(await save(admin.token),{status:201,data:{saved:true}});
  assert.equal((await save(admin.token)).status,409);
  const prices=await pricing();
  assert.equal(new Set(prices.map(x=>x.vehicle_id)).size,2);
  assert.deepEqual(prices.map(x=>[x.service_id,Number(x.base_price)]),[[out,200],[out,200]]);
  const routes=dataOf(await root.from('transfer_routes').select('id,default_price').in('id',[out,back]));
  assert.deepEqual(Object.fromEntries(routes.map(r=>[r.id,Number(r.default_price)])),{[out]:250,[back]:260});
  console.log('PASS: real Supabase login, Express admin guard, private RPC, atomic two-fare save and no reverse-route changes.');
} finally {
  await new Promise((resolve) => server.close(resolve));
}
