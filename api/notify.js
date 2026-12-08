// POST /api/notify  { kind:'tag'|'plan'|'rsvp'|'member'|'reaction', id }  → { state:'ok', sent, gone }
// Called by the app right after you tag someone, make a plan, say you're going, join a crew or react. The database
// (push_targets, migration 0024) checks you really did that, picks who to tell (never someone who blocked you),
// and makes sure each thing is told once; this sends the pushes, encrypted for each phone. Signed-in only.
// Logs carry the kind, the outcome, the counts and the timing; never names, places or ids.
import { json, tokenOf, readJSON, rpc, DEV_NO_AUTH } from './_lib/server.js';
import { sendPush, allowedEndpoint } from './_lib/webpush.js';

const KINDS = ['tag', 'plan', 'rsvp', 'member', 'reaction'];
const vapid = ()=> process.env.VAPID_PRIVATE_KEY && process.env.VAPID_PUBLIC_KEY
  ? { publicKey:process.env.VAPID_PUBLIC_KEY, privateKey:process.env.VAPID_PRIVATE_KEY, subject:process.env.VAPID_SUBJECT || 'https://dubai-bites-pi.vercel.app' } : null;

export async function POST(request, deps = {}){
  const t0 = Date.now(); let kind = 'unknown', state = 'error', sent = 0, gone = 0;
  try{
    const { body, tooBig, bad } = await readJSON(request, 500);
    if (tooBig || bad || !KINDS.includes(body.kind) || typeof body.id !== 'string' || body.id.length > 120) return json(400, { state:'error', message:'Bad request' });
    kind = body.kind;
    const token = tokenOf(request);
    if (!token){ state = 'signed_out'; return json(401, { state }); }
    const keys = deps.vapid || vapid();
    if (!keys || DEV_NO_AUTH){ state = 'off'; return json(200, { state, sent:0 }); }          // push not set up here
    const targets = await (deps.rpc || rpc)(token, 'push_targets', { p_kind:kind, p_id:body.id });
    const list = (targets || []).filter(t=>allowedEndpoint(t.endpoint));
    const results = await Promise.all(list.map(t=>
      sendPush({ endpoint:t.endpoint, p256dh:t.p256dh, auth:t.auth }, { title:t.title, body:t.body, url:t.url || '/', tag:kind }, keys, deps)
        .catch(()=>({ ok:false }))));
    sent = results.filter(r=>r.ok).length;
    const expired = list.filter((t, i)=>results[i].gone);
    gone = expired.length;
    await Promise.all(expired.map(t=>(deps.rpc || rpc)(token, 'drop_push_subscription', { p_endpoint:t.endpoint }).catch(()=>null)));
    state = 'ok'; return json(200, { state, sent, gone });
  }catch(e){
    if (e && (e.status === 401 || e.status === 403)){ state = 'signed_out'; return json(401, { state }); }
    state = 'error';
    return json(502, { state, message:'Couldn’t send that now.' });
  }finally{
    console.log(JSON.stringify({ evt:'notify', kind, state, sent, gone, ms: Date.now() - t0 }));
  }
}
export function GET(){ return json(405, { state:'error', message:'Use POST' }); }
