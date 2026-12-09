// A month's cover in your journal: worked out from the book's own pages
import test from 'node:test';
import assert from 'node:assert/strict';
import { monthCover, monthEnd } from '../pages.js';

const pg = (id, date, venueId, userId, taggedIds, photos)=>({ id, date, entry:{ id, venueId, userId, taggedIds }, photos:photos||[] });
test('a journal month cover: visits, places, new places, who went, and whether it is over', ()=>{
  const pages = [pg('a', '2026-11-02', 'v1', 'me'), pg('b', '2026-12-01', 'v1', 'me', ['kabir']), pg('c', '2026-12-05', 'v2', 'me', [], [{ id:'p1' }]), pg('d', '2026-12-09', 'v2', 'noor')];
  const c = monthCover('bk', '2026-12', pages, new Set(['v1']));
  assert.equal(c.id, 'bk|2026-12');
  assert.equal(c.local, true);
  assert.equal(c.visits, 3);
  assert.equal(c.places, 2);
  assert.equal(c.newPlaces, 1);
  assert.deepEqual(c.venueIds, ['v1', 'v2']);
  assert.deepEqual(c.people, ['me', 'kabir', 'noor']);
  assert.deepEqual(c.photos.map(p=>p.id), ['p1']);
  assert.equal(monthCover('bk', '2026-11', pages, new Set()).dropped, true);
});
test('a month ends at midnight in Dubai on the 1st', ()=>{
  assert.equal(new Date(monthEnd('2026-12')).toISOString(), '2026-12-31T20:00:00.000Z');
});
