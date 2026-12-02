import assert from 'node:assert/strict';
import test from 'node:test';
import { editorial } from '../../turista/src/lib/guideEditorial.mjs';
import { findPlace, guidePlaces, placePath } from '../../turista/src/lib/guidePlaces.mjs';

function assertSource(source) {
  const url = new URL(source);
  assert.equal(url.protocol, 'https:');
  assert.ok(url.pathname !== '/', 'cite the specific document');
  assert.equal(url.username + url.password, '');
}

test('catalogue retains both Buracos Azuis and Lagoa Azul as independently sourced places', () => {
  const places = ['buraco-azul-caicara', 'buraco-azul-castelhano', 'lagoa-azul'].map(findPlace);
  assert.deepEqual(places.map(place => place.municipality), ['Cruz', 'Acaraú', 'Cruz']);
  assert.equal(new Set(places.map(place => placePath(place.slug))).size, 3);
  assert.equal(new Set(places.map(place => place.source)).size, 3);
  assert.notEqual(findPlace('igreja-nossa-senhora-de-fatima').source, findPlace('praia-da-malhada').source);
});

test('every curated place cites its source and resolves every related place', () => {
  const slugs = guidePlaces.map(place => place.slug);
  assert.equal(new Set(slugs).size, slugs.length);
  for (const place of guidePlaces) {
    assertSource(place.source);
    assert.ok(place.sourceLabel, place.slug);
    assert.ok(place.sections.length > 0, place.slug);
    for (const section of place.sections) {
      if (section.source) {
        assertSource(section.source);
        assert.ok(section.sourceLabel, section.title);
      }
    }
    for (const slug of place.related) assert.ok(findPlace(slug), slug);
  }
});

test('editorial answers cite their documents and retain exact destination links', () => {
  assert.equal(new Set(editorial.map(answer => answer.id)).size, editorial.length);
  for (const answer of editorial) {
    assertSource(answer.source);
    if (answer.placeSlug) {
      const place = findPlace(answer.placeSlug);
      assert.ok(place, answer.id);
      assert.equal(answer.link, placePath(place.slug));
      assert.equal(answer.destination, place.region);
    }
  }
  const topics = new Set(editorial.map(answer => answer.kind));
  for (const topic of ['local', 'historia', 'natureza', 'cultura', 'curiosidade', 'gastronomia', 'evento', 'transporte']) {
    assert.ok(topics.has(topic), topic);
  }
});
