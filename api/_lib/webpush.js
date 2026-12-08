// Sending a web push with Node's own crypto (no library): the message is encrypted for the phone's browser
// (RFC 8291, "aes128gcm") and the request is signed with Koko's VAPID key (RFC 8292), so the push service knows
// it came from us. Only the phone that subscribed can read the message; the push service (Apple, Google, Mozilla)
// sees an opaque blob.
import crypto from 'node:crypto';

const b64u = b => Buffer.from(b).toString('base64url');
const unb64u = s => Buffer.from(String(s), 'base64url');
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();

// a new VAPID key pair: public (65-byte point) goes in config.js, private (32 bytes) in a server secret
export function vapidKeys(){
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  return { publicKey: b64u(ecdh.getPublicKey()), privateKey: b64u(ecdh.getPrivateKey()) };
}

function privateKeyObject(publicKey, privateKey){
  const pub = unb64u(publicKey);
  return crypto.createPrivateKey({ format:'jwk', key:{ kty:'EC', crv:'P-256', x:b64u(pub.subarray(1, 33)), y:b64u(pub.subarray(33, 65)), d:privateKey } });
}

// the signed token the push service checks: who we are (sub) and which service it's for (aud), valid 12 hours
export function vapidAuth(endpoint, { publicKey, privateKey, subject }, now = Date.now()){
  const aud = new URL(endpoint).origin;
  const head = b64u(JSON.stringify({ typ:'JWT', alg:'ES256' }));
  const body = b64u(JSON.stringify({ aud, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject }));
  const sig = crypto.sign('sha256', Buffer.from(head + '.' + body), { key: privateKeyObject(publicKey, privateKey), dsaEncoding:'ieee-p1363' });
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${publicKey}`;
}

// encrypt a message for one subscription (keys.p256dh, keys.auth from the browser)
export function encrypt(payload, { p256dh, auth }, { salt = crypto.randomBytes(16), ecdh = null } = {}){
  const uaPublic = unb64u(p256dh), authSecret = unb64u(auth);
  const as = ecdh || (()=>{ const e = crypto.createECDH('prime256v1'); e.generateKeys(); return e; })();
  const asPublic = as.getPublicKey();
  const shared = as.computeSecret(uaPublic);
  const ikm = hmac(hmac(authSecret, shared), Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12);
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const sealed = Buffer.concat([c.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const header = Buffer.alloc(21); salt.copy(header, 0); header.writeUInt32BE(4096, 16); header[20] = asPublic.length;
  return Buffer.concat([header, asPublic, sealed]);
}

// send one push. Returns { ok, status, gone } (gone: the subscription has expired; delete it)
export async function sendPush(sub, message, vapid, deps = {}){
  const body = encrypt(JSON.stringify(message), sub);
  const r = await (deps.fetch || fetch)(sub.endpoint, { method:'POST', signal: AbortSignal.timeout(5000),
    headers:{ 'Content-Encoding':'aes128gcm', 'Content-Type':'application/octet-stream', TTL:'86400', Urgency:'normal',
              Authorization: vapidAuth(sub.endpoint, vapid) }, body });
  return { ok: r.status >= 200 && r.status < 300, status: r.status, gone: r.status === 404 || r.status === 410 };
}

// only the big push services, so a stored endpoint can't make the server call anywhere else
export function allowedEndpoint(u){
  try{ const h = new URL(u); return h.protocol === 'https:' && /(^|\.)(push\.apple\.com|fcm\.googleapis\.com|googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/.test(h.hostname); }
  catch(_){ return false; }
}
