// node --test tests/webpush.test.mjs
// The push sender: what a phone's browser does with the message (decrypts it with its own keys, per RFC 8291)
// gets back exactly what we sent; the VAPID token verifies with the public key; only known push services.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { vapidKeys, vapidAuth, encrypt, sendPush, allowedEndpoint } from '../api/_lib/webpush.js';

const b64u = b => Buffer.from(b).toString('base64url'), unb64u = s => Buffer.from(s, 'base64url');
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();

// a pretend browser: its key pair and auth secret, and how it decrypts
function browser(){
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  return { sub:{ endpoint:'https://fcm.googleapis.com/fcm/send/abc', p256dh:b64u(ecdh.getPublicKey()), auth:b64u(auth) },
    decrypt(body){
      const salt = body.subarray(0, 16), rs = body.readUInt32BE(16), idlen = body[20], asPublic = body.subarray(21, 21 + idlen), data = body.subarray(21 + idlen);
      assert.equal(rs, 4096);
      const shared = ecdh.computeSecret(asPublic);
      const ikm = hmac(hmac(auth, shared), Buffer.concat([Buffer.from('WebPush: info\0'), ecdh.getPublicKey(), asPublic, Buffer.from([1])]));
      const prk = hmac(salt, ikm);
      const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16);
      const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12);
      const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(data.subarray(data.length - 16));
      const plain = Buffer.concat([d.update(data.subarray(0, data.length - 16)), d.final()]);
      assert.equal(plain[plain.length - 1], 2, 'last-record delimiter');
      return plain.subarray(0, plain.length - 1).toString();
    } };
}

test('a browser decrypts exactly what was sent', ()=>{
  const b = browser(), msg = JSON.stringify({ title:'Maya tagged you', body:'at Ravi Restaurant', url:'/' });
  assert.equal(b.decrypt(encrypt(msg, b.sub)), msg);
});
test('every message is encrypted differently (new salt and key each time)', ()=>{
  const b = browser();
  assert.notDeepEqual(encrypt('hi', b.sub), encrypt('hi', b.sub));
});
test('the VAPID token is ES256, for the push service, and verifies with the public key', ()=>{
  const keys = vapidKeys(), now = Date.UTC(2026, 11, 7);
  const h = vapidAuth('https://fcm.googleapis.com/fcm/send/abc', { ...keys, subject:'https://dubai-bites-pi.vercel.app' }, now);
  const [, t, k] = h.match(/^vapid t=([^,]+), k=(.+)$/);
  assert.equal(k, keys.publicKey);
  const [head, body, sig] = t.split('.');
  assert.deepEqual(JSON.parse(unb64u(head)), { typ:'JWT', alg:'ES256' });
  const claims = JSON.parse(unb64u(body));
  assert.equal(claims.aud, 'https://fcm.googleapis.com'); assert.equal(claims.exp, now / 1000 + 43200);
  const pub = unb64u(keys.publicKey);
  const key = crypto.createPublicKey({ format:'jwk', key:{ kty:'EC', crv:'P-256', x:b64u(pub.subarray(1, 33)), y:b64u(pub.subarray(33)) } });
  assert.ok(crypto.verify('sha256', Buffer.from(head + '.' + body), { key, dsaEncoding:'ieee-p1363' }, unb64u(sig)));
});
test('sendPush posts the encrypted body with the right headers; 410 means gone', async ()=>{
  const b = browser(), keys = vapidKeys(); let seen = null;
  const fetch = async (url, init)=>{ seen = { url, init }; return new Response(null, { status:410 }); };
  const r = await sendPush(b.sub, { title:'x' }, { ...keys, subject:'mailto:hello@example.test' }, { fetch });
  assert.deepEqual(r, { ok:false, status:410, gone:true });
  assert.equal(seen.init.headers['Content-Encoding'], 'aes128gcm');
  assert.match(seen.init.headers.Authorization, /^vapid t=/);
  assert.equal(b.decrypt(seen.init.body), JSON.stringify({ title:'x' }));
});
test('only the big push services are called', ()=>{
  for (const u of ['https://web.push.apple.com/abc', 'https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x']) assert.ok(allowedEndpoint(u), u);
  for (const u of ['http://fcm.googleapis.com/x', 'https://evil.example.com/x', 'https://fcm.googleapis.com.evil.com/x', 'https://169.254.169.254/']) assert.ok(!allowedEndpoint(u), u);
});
