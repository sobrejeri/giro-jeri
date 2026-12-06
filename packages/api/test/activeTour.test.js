import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activeTourOnly, requireActiveTour } from '../src/services/activeTour.js';

const id = 'db0d291d-7a82-447d-90fa-70f73b4d019b';
function catalog({ row, error }) {
  return { from(table) {
    assert.equal(table, 'tours');
    const filters = {};
    return {
      select(columns) { assert.equal(columns, 'id'); return this; },
      eq(field, value) { filters[field] = value; return this; },
      async maybeSingle() {
        assert.deepEqual(filters, { id, is_active: true });
        return { data: row?.id === filters.id && row?.is_active === filters.is_active ? { id: row.id } : null, error };
      },
    };
  } };
}

test('public detail operations continue only for a published tour', async () => {
  for (const [row, expected] of [[{ id, is_active: false }, 404], [undefined, 404], [{ id, is_active: true }, 'next']]) {
    const result = await activeTourOnly(catalog({ row }))({ params: { id } }, {
      status(code) { assert.equal(code, 404); return this; },
      json(body) { assert.deepEqual(body, { error: 'Passeio não encontrado' }); return 404; },
    }, (error) => { assert.equal(error, undefined); return 'next'; });
    assert.equal(result, expected);
  }
});

test('booking precheck fails closed on catalog failures', async () => {
  const error = new Error('database offline');
  await assert.rejects(requireActiveTour(catalog({ error }), id), (actual) => actual === error);
  assert.equal(await requireActiveTour(catalog({ error: { code: '22P02' } }), id), false);
  assert.equal(await requireActiveTour(catalog({ row: { id, is_active: false } }), id), false);
});
