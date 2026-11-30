import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('desktop transfer vehicle row uses its own mapped vehicle price', () => {
  const source = readFileSync(new URL('../../turista/src/pages/TransfersDesktop.jsx', import.meta.url), 'utf8');
  const row = source.match(/vehicles\.map\(v => \(\s*<VehicleRow[\s\S]*?\/>/);
  assert.ok(row, 'vehicle selector must render vehicle rows');
  assert.match(row[0], /vehicle=\{v\}/);
  assert.match(row[0], /unitPrice=\{v\.base_price \?\? unitPrice\}/);
  const price = new Function('v', 'unitPrice', 'return ' + row[0].match(/unitPrice=\{([^}]+)\}/)[1]);
  assert.equal(price({base_price: 300}, 450), 300);
  assert.equal(price({base_price: 550}, 450), 550);
  assert.equal(price({base_price: null}, 450), 450);
  assert.equal(price({base_price: 0}, 450), 0);
});
