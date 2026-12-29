import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const mobile=readFileSync(new URL('../../turista/src/pages/Tours.jsx',import.meta.url),'utf8');
const folha=readFileSync(new URL('../../turista/src/components/tours/TourSheet.jsx',import.meta.url),'utf8');
const desktop=readFileSync(new URL('../../turista/src/pages/ToursDesktop.jsx',import.meta.url),'utf8');
test('direct tour links keep mobile portal hidden at desktop width',()=>{
 assert.match(folha,/fixed inset-0 bg-black\/55 z-\[70\] lg:hidden/);
 assert.match(folha,/shadow-2xl lg:hidden/);
 assert.match(desktop,/seoTourId && selectedTour/);
 assert.match(desktop,/landingTour\.full_description \|\| landingTour\.short_description/);
 assert.match(desktop,/landingTour\.includes_text/);
 assert.match(desktop,/landingTour\.excludes_text/);
});
test('mobile sheet estimates only a valid shared fare; quote-only links use quote flow',()=>{
 assert.match(folha,/!quoteOnly && mode === 'shared' && tour\.is_shared_enabled/);
 assert.match(folha,/const preco = compartilhado \? Number\(tour\.shared_price_per_person\) : null/);
 assert.match(folha,/t\('toursPg\.estimatedTotal'\)/);
 assert.match(mobile,/ehSobCotacao\(sheetTourFull\)/);
 assert.match(desktop,/const canAdd = !quoteOnly/);
 assert.match(desktop,/navigate\(linkCotacaoDoPasseio\(selectedTour\)\)/);
});
