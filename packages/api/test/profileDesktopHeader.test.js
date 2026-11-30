import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../../turista/src/pages/ProfileDesktop.jsx', import.meta.url), 'utf8');

test('desktop profile displays full name and allows wrapping', () => {
  assert.match(source, /const displayName = user\?\.full_name\?\.trim\(\)/);
  assert.match(source, /<h1 className="[^"]*break-words[^"]*">Olá, \{displayName\}/);
});

test('only avatar overlaps cover, not the entire identity row', () => {
  assert.match(source, /<div className="px-6 relative flex items-start gap-5">\s*<div className="relative -mt-12 shrink-0">/);
  assert.match(source, /<div className="min-w-0 flex-1 pt-3 pb-2">/);
  assert.doesNotMatch(source, /className="px-6 -mt-12/);
});
