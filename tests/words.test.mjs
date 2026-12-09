// The words on a visit page: the date in words ("Thursday night, 3 December") and who was there ("Kabir, Noor and you").
import test from 'node:test';
import assert from 'node:assert/strict';
import { dayWords, facesText } from '../data.js';

const at = (iso, h) => new Date(iso+'T'+String(h).padStart(2,'0')+':30:00').getTime();
const NOW = at('2026-12-09', 12);

test('the date in words: the part of the day when it was logged on the day', ()=>{
  assert.equal(dayWords('2026-12-03', at('2026-12-03', 21), NOW), 'Thursday night, 3 December');
  assert.equal(dayWords('2026-12-03', at('2026-12-03', 9), NOW), 'Thursday morning, 3 December');
  assert.equal(dayWords('2026-12-03', at('2026-12-03', 14), NOW), 'Thursday afternoon, 3 December');
  assert.equal(dayWords('2026-12-03', at('2026-12-03', 18), NOW), 'Thursday evening, 3 December');
  assert.equal(dayWords('2026-12-03', at('2026-12-03', 2), NOW), 'Thursday night, 3 December');
});
test('the date in words: logged another day, no part of the day; another year, the year', ()=>{
  assert.equal(dayWords('2026-12-03', at('2026-12-05', 21), NOW), 'Thursday, 3 December');
  assert.equal(dayWords('2026-12-03', null, NOW), 'Thursday, 3 December');
  assert.equal(dayWords('2025-12-03', null, NOW), 'Wednesday, 3 December 2025');
  assert.equal(dayWords('', null, NOW), '');
  assert.equal(dayWords('not a date', null, NOW), '');
});
test('who was there: first names, you last', ()=>{
  const me = { id:'me', name:'Rahim' }, k = { id:'k', name:'Kabir Shah' }, n = { id:'n', name:'Noor' }, m = { id:'m', name:'', handle:'maya' }, o = { id:'o', name:'Omar' }, l = { id:'l', name:'Layla' };
  assert.equal(facesText([me], 'me'), 'Just you');
  assert.equal(facesText([k], 'me'), 'Kabir');
  assert.equal(facesText([k, me], 'me'), 'Kabir and you');
  assert.equal(facesText([me, k, n], 'me'), 'Kabir, Noor and you');
  assert.equal(facesText([k, n, m], 'me'), 'Kabir, Noor and @maya');
  assert.equal(facesText([k, n, m, o, l, me], 'me'), 'Kabir, Noor, 3 more and you');
  assert.equal(facesText([], 'me'), '');
});
