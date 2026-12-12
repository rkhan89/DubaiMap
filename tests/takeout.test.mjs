// Import a Google Maps list (takeout.js): Takeout's list CSV, Saved Places.json, pasted lines, and the matching rule.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCSV, fromCSV, fromGeoJSON, fromLines, readList, pickSeed, fromMapsUrl, MAX_ITEMS } from '../takeout.js';

test('CSV: quotes, commas and escaped quotes', ()=>{
  assert.deepEqual(parseCSV('a,"b, c","say ""hi"""\r\n1,2,3'), [['a', 'b, c', 'say "hi"'], ['1', '2', '3']]);
});

test('Takeout list CSV: header, a blank line, places (name from Title, else the link)', ()=>{
  const csv = 'Title,Note,URL,Tags,Comment\n,,,,\n"Ravi Restaurant",best mutton,https://www.google.com/maps/place/Ravi+Restaurant/data=!4m2!3m1!1s0x3e5f:0x1,,\n'
    + ',,"https://www.google.com/maps/place/Arabian+Tea+House/@25.2638,55.2998,17z/data=!3m1!4b1!4m6!3m5!1s0x1:0x2!8m2!3d25.2637!4d55.3001",,\n';
  const out = fromCSV(csv);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], { name:'Ravi Restaurant', address:'', lat:null, lng:null, pinned:false, note:'best mutton' });
  assert.equal(out[1].name, 'Arabian Tea House');
  assert.equal(out[1].lat, 25.2637); assert.equal(out[1].lng, 55.3001); assert.equal(out[1].pinned, true);
});

test('Saved Places.json: name, address and coordinates (0,0 means none)', ()=>{
  const j = { type:'FeatureCollection', features:[
    { geometry:{ coordinates:[55.27, 25.2] }, properties:{ location:{ name:'Kinoya', address:'The Greens' } } },
    { geometry:{ coordinates:[0, 0] }, properties:{ google_maps_url:'http://maps.google.com/?cid=123', location:{ name:'Logma' } } },
    { geometry:{ coordinates:[0, 0] }, properties:{} },
  ] };
  const out = fromGeoJSON(j);
  assert.equal(out.length, 2);
  assert.deepEqual([out[0].name, out[0].lat, out[0].lng, out[0].pinned], ['Kinoya', 25.2, 55.27, true]);
  assert.deepEqual([out[1].name, out[1].lat], ['Logma', null]);
});

test('pasted lines: names, bullets and Maps place links; short links have no name', ()=>{
  const out = fromLines('- Ravi Restaurant\n2. Bu Qtair\n\nhttps://www.google.com/maps/place/Al+Ustad+Special+Kabab/@25.26,55.29,17z\nhttps://maps.app.goo.gl/abc');
  assert.deepEqual(out.map(i=>i.name), ['Ravi Restaurant', 'Bu Qtair', 'Al Ustad Special Kabab', '']);
  assert.equal(out[2].pinned, false);          // "@" is the map's centre, not the place's pin
});

test('readList: picks the format, drops repeats, caps the count, counts unreadable short links', ()=>{
  assert.equal(readList('Title,Note,URL\nA,,\nB,,\n', 'Cafes.csv').kind, 'takeout_csv');
  assert.equal(readList(JSON.stringify({ features:[] }), 'Saved Places.json').kind, 'takeout_json');
  const r = readList('Ravi\nravi!\nhttps://maps.app.goo.gl/x\n' + Array.from({ length:MAX_ITEMS + 5 }, (_, i)=>'Place ' + i).join('\n'));
  assert.equal(r.items.length, MAX_ITEMS); assert.equal(r.over, 6); assert.equal(r.links, 1);
  assert.equal(r.items[0].name, 'Ravi');
});

test('fromMapsUrl: a coordinates "place" is not a name', ()=>{
  assert.equal(fromMapsUrl('https://www.google.com/maps/place/25.1,55.2/@25.1,55.2,17z').name, undefined);
});

test('pickSeed: the name has to agree; a pinned item rules out a branch across town', ()=>{
  const ravi = { id:'1', name:'Ravi Restaurant', lat:25.2335, lng:55.2747 }, ravi2 = { id:'2', name:'Ravi Restaurant', lat:25.07, lng:55.14 };
  assert.equal(pickSeed({ name:'Ravi Restaurant', lat:null, lng:null }, [ravi, ravi2]).id, '1');
  assert.equal(pickSeed({ name:'Ravi Restaurant', lat:25.0701, lng:55.1401, pinned:true }, [ravi, ravi2]).id, '2');
  assert.equal(pickSeed({ name:'Ravi', lat:25.2, lng:55.0, pinned:true }, [ravi]), null);
  assert.equal(pickSeed({ name:'Zuma' }, [ravi]), null);
});
