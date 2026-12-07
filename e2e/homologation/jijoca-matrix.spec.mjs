import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { saveJijocaFirstVehicleMatrix } from '../../packages/api/src/services/jijocaFirstVehicleMatrix.js';

const require = createRequire(join(process.env.PGLITE_FIXTURE_DIR, 'package.json'));
const { PGlite } = require('@electric-sql/pglite');
const { uuid_ossp } = require('@electric-sql/pglite/contrib/uuid_ossp');
const { unaccent } = require('@electric-sql/pglite/contrib/unaccent');
const migration = (name) => readFile(new URL('../../supabase/migrations/' + name + '.sql', import.meta.url), 'utf8');
const origin = 'http://127.0.0.1:5175';
const outbound = '850a3dfe-4e22-4281-b33e-001affa6178f';
const reverse = '835496e7-091d-417c-a04d-75107969af33';
const hilux = 'dfc630a3-7f73-4d8e-bedc-0ec30339afef';
const jardineira = 'b981fa54-1f11-4d8d-acf1-4d6d6c0a2161';
const date = '2026-12-07T12:30:00.012345Z';
const adminToken = 'disposable-test-admin-token';
const endpoint = `/api/admin/transfer-routes/${outbound}/first-vehicle-matrix`;

test('Chromium: cadastra as duas tarifas, reabre a rota e preserva os demais dados', async ({ page }) => {
  const db = new PGlite({ extensions: { uuid_ossp, unaccent } });
  try {
    // Supabase Auth is represented by a shim. Real catalog tables are defined
    // by the repository DDL, and all data is made here, in memory.
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
      CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS 'SELECT NULL::uuid';
    `);
    await db.exec(await migration('001_schema_completo'));
    await db.exec(await migration('089_veiculo_vs_servico'));
    const modalMigration = await migration('073_modal_terrestre_aereo');
    const quoteMigration = await migration('128_cotacao_por_passeio_e_rota');
    // Replay the exact DDL for the two dependent catalog columns, without
    // executing unrelated seeds or creating their quote services.
    const alters = modalMigration.match(/ALTER TABLE (?:vehicles|transfers)\s+ADD COLUMN IF NOT EXISTS modal[^;]*;/g);
    expect(alters).toHaveLength(2);
    await db.exec(alters.join('\n'));
    const quote = quoteMigration.match(/ALTER TABLE transfer_routes ADD COLUMN IF NOT EXISTS quote_only[^;]*;/);
    expect(quote).not.toBeNull();
    await db.exec(quote[0]);
    await db.exec(await migration('174_jijoca_first_vehicle_matrix'));
    await db.exec(`
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;
      UPDATE vehicles SET is_transfer_allowed=false; -- leave unrelated baseline seeds out of this matrix
      INSERT INTO regions(id,name,slug) VALUES ('00000000-0000-4000-8000-000000000001','Região de homologação','homologacao');
      INSERT INTO transfers(id,region_id,name,slug)
      SELECT '00000000-0000-4000-8000-000000000002',id,'Terrestre','terrestre' FROM regions WHERE slug='homologacao';
      INSERT INTO transfer_routes(id,transfer_id,origin_name,destination_name,default_price,updated_at)
      SELECT '${outbound}'::uuid,id,'Jeri','Jijoca',250,'${date}'::timestamptz FROM transfers
      UNION ALL SELECT '${reverse}'::uuid,id,'Jijoca','Jeri',260,'${date}'::timestamptz FROM transfers;
      INSERT INTO vehicles(id,region_id,name,vehicle_type,seat_capacity)
      SELECT '${hilux}'::uuid,id,'Hilux 4x4','hilux_4x4'::vehicle_type,5 FROM regions WHERE slug='homologacao'
      UNION ALL SELECT '${jardineira}'::uuid,id,'Jardineira','jardineira'::vehicle_type,12 FROM regions WHERE slug='homologacao';
      ALTER TABLE vehicle_pricing_rules ADD CONSTRAINT rehearsal_failure CHECK(base_price<>201);
    `);
    const rows = async (sql) => (await db.query(sql)).rows;
    const saves = [];
    const unexpectedWrites = [];
    const handler = saveJijocaFirstVehicleMatrix({ rpc: async (name, args) => {
      expect(name).toBe('save_jijoca_first_vehicle_matrix');
      await db.exec('SET ROLE service_role');
      try {
        const result = await db.query('SELECT public.save_jijoca_first_vehicle_matrix($1,$2,$3,$4) AS result',
          [args.p_route, args.p_expected_updated_at, args.p_hilux_cents, args.p_jardineira_cents]);
        return { data: result.rows[0].result };
      } catch (error) { return { error }; }
      finally { await db.exec('RESET ROLE'); }
    } });
    await page.addInitScript(({ url, token }) => {
      if (location.origin !== url) return;
      localStorage.setItem('giro_admin_token', token);
      localStorage.setItem('giro_admin_user', JSON.stringify({ full_name:'Admin de homologação', user_type:'admin' }));
    }, { url: origin, token: adminToken });
    await page.route('**/*', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      // No traffic to external services, including real API, fonts or storage.
      if (url.origin !== origin) return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const json = (value, status = 200) => route.fulfill({ status, json:value });
      if (req.method() === 'POST' && url.pathname === endpoint) {
        expect(req.headers().authorization).toBe(`Bearer ${adminToken}`);
        const body = req.postDataJSON();
        saves.push(body);
        const result = await new Promise((resolve, reject) => {
          const res = { status(code) { this.code = code; return this; }, json(value) { resolve([value,this.code]); } };
          handler({ params:{ id:outbound }, body }, res, (err) => {
            if (err?.code === '23514') resolve([{error:'Falha de gravação no ensaio'},500]);
            else reject(err || Error('Unexpected middleware handoff'));
          });
        });
        return json(...result);
      }
      if (req.method() !== 'GET' && url.pathname !== '/api/notifications/push-subscribe') {
        unexpectedWrites.push([req.method(), url.pathname]);
        return json({error:'No other writes allowed'},405);
      }
      if (url.pathname === '/api/transfers') return json(await rows('SELECT * FROM transfers'));
      if (url.pathname === '/api/catalog/transfer-routes') return json(await rows(`
        SELECT r.*, to_char(r.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS updated_at,
               jsonb_build_object('name',t.name,'modal',t.modal) AS transfers
        FROM transfer_routes r JOIN transfers t ON t.id=r.transfer_id
      `));
      if (url.pathname === '/api/vehicles') return json(await rows('SELECT * FROM vehicles'));
      if (url.pathname === '/api/regions') return json(await rows('SELECT * FROM regions'));
      if (url.pathname === '/api/admin/pricing-rules' && url.searchParams.get('service_type') === 'transfer')
        return json(await rows('SELECT * FROM vehicle_pricing_rules'));
      return json([]);
    });

    const alerts = [];
    page.on('dialog', async (d) => { alerts.push(d.message()); await d.accept(); });
    await page.goto('/catalogo');
    await page.getByRole('button', { name:'Transfers', exact:true }).click();
    await page.getByRole('button', {name:/Rotas Tabeladas/}).click();
    const edit = async (label) => {
      const card = page.getByText(label, {exact:true}).locator('xpath=../../..');
      await card.getByRole('button', {name:'Ações',exact:true}).click();
      await page.getByRole('button', {name:'Editar',exact:true}).click();
      await expect(page.getByRole('heading', {name:'Editar Rota'})).toBeVisible();
    };
    const firstSave = page.getByRole('button', {name:'Salvar as duas tarifas'});
    const rowsOfPrices = () => rows('SELECT service_id, vehicle_id, base_price FROM vehicle_pricing_rules ORDER BY vehicle_id');

    await edit('Jeri → Jijoca');
    await expect(page.getByText('Jeri → Jijoca', {exact:true})).toBeVisible();
    const hiluxInput = page.getByLabel('Preço Hilux 4x4 nesta rota');
    const jardineiraInput = page.getByLabel('Preço Jardineira nesta rota');
    await hiluxInput.fill('200');
    await firstSave.click();
    await expect.poll(() => alerts.length).toBe(1);
    expect(alerts[0]).toContain('Preencha as duas tarifas');
    expect(saves).toHaveLength(0);
    expect(await rowsOfPrices()).toEqual([]);

    await jardineiraInput.fill('201');
    await firstSave.click();
    await expect.poll(() => alerts.length).toBe(2);
    expect(alerts[1]).toContain('Falha de gravação');
    await expect(firstSave).toBeVisible();
    expect(await rowsOfPrices()).toEqual([]);

    await jardineiraInput.fill('200');
    await firstSave.click();
    await expect(page.getByRole('heading', {name:'Editar Rota'})).toHaveCount(0);
    expect(saves).toHaveLength(2);
    expect(saves[1]).toMatchObject({hilux_cents:20000,jardineira_cents:20000});
    expect((await rowsOfPrices()).map(r => [r.service_id,Number(r.base_price)])).toEqual([[outbound,200],[outbound,200]]);
    expect((await rows('SELECT default_price FROM transfer_routes ORDER BY default_price')).map(r=>Number(r.default_price))).toEqual([250,260]);

    await page.reload();
    await page.getByRole('button', {name:'Transfers',exact:true}).click();
    await page.getByRole('button', {name:/Rotas Tabeladas/}).click();
    await edit('Jeri → Jijoca');
    await expect(firstSave).toHaveCount(0);
    await expect(hiluxInput).toHaveValue(/200(?:\.00)?/);
    await expect(jardineiraInput).toHaveValue(/200(?:\.00)?/);
    await page.keyboard.press('Escape');
    await edit('Jijoca → Jeri');
    await expect(firstSave).toHaveCount(0);
    await expect(hiluxInput).toHaveValue('');
    await expect(jardineiraInput).toHaveValue('');
    expect(unexpectedWrites).toEqual([]);
  } finally {
    await db.close();
  }
});
