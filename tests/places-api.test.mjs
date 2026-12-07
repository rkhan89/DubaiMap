// node --test tests/places-api.test.mjs
// /api/places against a fake Supabase: one database call per request (0023), each answer mapped to the right reply,
// and the older three-call path when the new functions aren't there (404). No network.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

let server, calls = [], reply = () => ({ status:404, body:{} });
before(async ()=>{
  server = http.createServer((req, res)=>{
    let raw = ''; req.on('data', c=>raw += c); req.on('end', ()=>{
      calls.push({ path:req.url, auth:req.headers.authorization, body:raw ? JSON.parse(raw) : null });
      const r = reply(req.url, raw ? JSON.parse(raw) : null);
      res.writeHead(r.status, { 'Content-Type':'application/json' }); res.end(JSON.stringify(r.body));
    });
  });
  await new Promise(r=>server.listen(0, r));
  process.env.SUPABASE_URL = 'http://127.0.0.1:' + server.address().port;
});
after(()=>server.close());

const post = async (body, token = 'tok')=>{
  const { POST } = await import('../api/places.js');
  const r = await POST(new Request('http://x/api/places', { method:'POST', headers:{ 'Content-Type':'application/json', ...(token ? { Authorization:'Bearer ' + token } : {}) }, body:JSON.stringify(body) }));
  return { status:r.status, body:await r.json() };
};

test('a search is one call to places_search, as the person', async ()=>{
  calls = []; reply = (p)=>p === '/rest/v1/rpc/places_search' ? { status:200, body:{ state:'ok', results:[{ id:'overture:abcd1234', name:'Karak House' }] } } : { status:500, body:{} };
  const r = await post({ action:'seed_search', input:'karak', lat:25.2, lng:55.27 });
  assert.equal(r.status, 200); assert.equal(r.body.results[0].name, 'Karak House');
  assert.equal(calls.length, 1); assert.equal(calls[0].auth, 'Bearer tok');
  assert.deepEqual(calls[0].body, { p_q:'karak', p_lat:25.2, p_lng:55.27, p_limit:8 });
});
test('details are one call to place_details', async ()=>{
  calls = []; reply = (p)=>p === '/rest/v1/rpc/place_details' ? { status:200, body:{ state:'ok', place:{ id:'overture:abcd1234', name:'Karak House', kinds:['karak'] } } } : { status:500, body:{} };
  const r = await post({ action:'seed_details', id:'overture:abcd1234' });
  assert.equal(r.status, 200); assert.deepEqual(r.body.place.kinds, ['karak']); assert.equal(calls.length, 1);
});
test('the function\'s answers become the usual replies', async ()=>{
  for (const [state, status] of [['rate_limited', 429], ['not_found', 404], ['signed_out', 401]]){
    reply = ()=>({ status:200, body:{ state } });
    const r = await post({ action:'seed_details', id:'overture:abcd1234' });
    assert.equal(r.status, status, state); assert.equal(r.body.state, state);
  }
});
test('a bad or expired sign-in, or none, is signed_out', async ()=>{
  reply = ()=>({ status:401, body:{ message:'JWT expired' } });
  assert.equal((await post({ action:'seed_search', input:'karak' })).body.state, 'signed_out');
  calls = [];
  const r = await post({ action:'seed_search', input:'karak' }, null);
  assert.equal(r.status, 401); assert.equal(calls.length, 0);
});
test('without 0023 (404) it takes the older path: sign-in, limit, then search', async ()=>{
  calls = [];
  reply = (p)=>p.startsWith('/rest/v1/rpc/places_search') ? { status:404, body:{} }
    : p === '/auth/v1/user' ? { status:200, body:{ id:'u1' } }
    : p === '/rest/v1/rpc/places_rate_hit' ? { status:200, body:1 }
    : p === '/rest/v1/rpc/search_place_seed' ? { status:200, body:[{ id:'overture:abcd1234', name:'Karak House', kinds:[] }] } : { status:500, body:{} };
  const r = await post({ action:'seed_search', input:'karak' });
  assert.equal(r.status, 200); assert.equal(r.body.results[0].name, 'Karak House');
  assert.deepEqual(calls.map(c=>c.path), ['/rest/v1/rpc/places_search', '/auth/v1/user', '/rest/v1/rpc/places_rate_hit', '/rest/v1/rpc/search_place_seed']);
});
test('old app versions asking for Google suggestions still get "unavailable", with no database call', async ()=>{
  calls = [];
  const r = await post({ action:'suggest', input:'ka' });
  assert.equal(r.body.state, 'unavailable'); assert.equal(calls.length, 0);
});
