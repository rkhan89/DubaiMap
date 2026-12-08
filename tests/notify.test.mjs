// node --test tests/notify.test.mjs
// /api/notify with a fake database and a fake push service: who the database names gets a push, an expired
// subscription is dropped, unknown push hosts are never called, and nothing goes out without push set up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { POST } from '../api/notify.js';
import { vapidKeys } from '../api/_lib/webpush.js';

const keys = { ...vapidKeys(), subject:'https://example.test' };
const sub = host => { const e = crypto.createECDH('prime256v1'); e.generateKeys(); return { endpoint:`https://${host}/send/${crypto.randomUUID()}`, p256dh:e.getPublicKey().toString('base64url'), auth:crypto.randomBytes(16).toString('base64url'), title:'Maya tagged you', body:'at Ravi', url:'/' }; };
const req = (body, token = 'tok')=> new Request('http://x/api/notify', { method:'POST', headers:{ 'Content-Type':'application/json', ...(token ? { Authorization:'Bearer ' + token } : {}) }, body:JSON.stringify(body) });

test('the people the database names each get one push; an expired one is dropped', async ()=>{
  const a = sub('fcm.googleapis.com'), b = sub('web.push.apple.com'), calls = [], posted = [];
  const rpc = async (token, fn, args)=>{ calls.push([token, fn, args]); return fn === 'push_targets' ? [a, b] : null; };
  const fetch = async (url)=>{ posted.push(url); return new Response(null, { status: url === b.endpoint ? 410 : 201 }); };
  const r = await POST(req({ kind:'tag', id:'e1' }), { rpc, fetch, vapid:keys });
  assert.equal(r.status, 200); assert.deepEqual(await r.json(), { state:'ok', sent:1, gone:1 });
  assert.deepEqual(calls[0], ['tok', 'push_targets', { p_kind:'tag', p_id:'e1' }]);
  assert.deepEqual(calls[1], ['tok', 'drop_push_subscription', { p_endpoint:b.endpoint }]);
  assert.deepEqual(posted.sort(), [a.endpoint, b.endpoint].sort());
});
test('a stored endpoint on an unknown host is never called', async ()=>{
  const bad = { ...sub('fcm.googleapis.com'), endpoint:'https://evil.example.com/x' }, posted = [];
  const r = await POST(req({ kind:'plan', id:'ev1' }), { rpc:async ()=>[bad], fetch:async u=>{ posted.push(u); return new Response(null, { status:201 }); }, vapid:keys });
  assert.deepEqual(await r.json(), { state:'ok', sent:0, gone:0 }); assert.equal(posted.length, 0);
});
test('an expired sign-in is signed_out, not an error', async ()=>{
  const r = await POST(req({ kind:'tag', id:'x' }), { vapid:keys, rpc:async ()=>{ throw Object.assign(new Error('push_targets 401'), { status:401 }); } });
  assert.equal(r.status, 401); assert.equal((await r.json()).state, 'signed_out');
});
test('bad requests, no sign-in, and no push keys', async ()=>{
  assert.equal((await POST(req({ kind:'nope', id:'x' }), { vapid:keys })).status, 400);
  assert.equal((await POST(req({ kind:'tag', id:'x' }, null), { vapid:keys })).status, 401);
  const r = await POST(req({ kind:'tag', id:'x' }), { rpc:async ()=>{ throw new Error('should not be called'); } });
  assert.equal((await r.json()).state, 'off');
});
