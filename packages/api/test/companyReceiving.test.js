import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('company onboarding is mounted after company authentication and target selection', () => {
  const s = read('../src/routes/company.js');
  assert.match(s, /router\.use\(authenticate, requireRole\('company', 'admin'\)\)/);
  assert.match(s, /router\.use\(empresaAlvo\);\s*router\.use\(companyReceiving\)/);
  const r = read('../src/routes/companyReceiving.js');
  assert.match(r, /\.eq\('id', id\)\.eq\('user_type', 'company'\)\.eq\('is_active', true\)/);
  assert.match(r, /if \(req\.actorId\) return res\.status\(403\)/);
  assert.match(r, /router\.post\('\/receiving\/register', companyOnly/);
  assert.match(r, /router\.post\('\/receiving\/kyc-link', companyOnly/);
  assert.match(r, /createRecipient\(user,apiKey,env,\{automations:false\}\)/);
  assert.match(r, /\.is\('gateway_recipient_id',null\)/);
});

test('company OAuth signed state carries role and redirects to company account', () => {
  const s = read('../src/routes/mpOauth.js');
  assert.match(s, /signState\(req\.user\.id, req\.user\.user_type\)/);
  assert.match(s, /signed\?\.role === 'company'\) returnPath = '\/empresa'/);
  assert.match(s, /signed\.role !== operator\.user_type/);
  assert.match(s, /await empresaDoOperador\(operatorId\)/);
});

test('company UI uses scoped profile API and blocks admin gateway actions', () => {
  const s=read('../../operador/src/pages/empresa/Conta.jsx');
  assert.match(s, /api\.saveCompanyReceiving\(/);
  assert.match(s, /api\.registerCompanyRecipient\(\)/);
  assert.match(s, /!ehAdmin && <Button type="button"/);
  const a=read('../../operador/src/lib/api.js');
  assert.match(a, /request\(path, options, true, companyTarget\)/);
  assert.match(a, /'X-Company-Id': companyTarget/);
});
