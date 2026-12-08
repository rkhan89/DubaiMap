// Supabase: sign-in, loading everything you and your crew can see, writing your changes back,
// photo files in private storage, and live updates from the crew.
//
// store.js keeps the in-memory records every screen reads (so screens stay synchronous and
// work offline). This file keeps them in step with the server:
//   pull()      replaces the server-backed records with what the database says you can see
//   queue(op)   remembers a write and sends it; writes wait in an outbox (saved on the phone)
//               while offline or on a flaky connection, and go out in order when they can
//   subscribe() any change in your crew triggers a (debounced) pull
// Privacy is enforced by the database (row level security, supabase/migrations), not here.
import { SUPABASE } from './config.js';

// pinned to an exact version: a new release can't change what runs here without a deploy
const SDK = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.117.2/+esm';
let sb = null, loading = null;
// ?local runs the app without accounts (tests, previews); it lasts the browser session, so redirects keep it
try{ if (new URLSearchParams(location.search).has('local')) sessionStorage.setItem('koko-local', '1'); }catch(_){}
const localMode = () => { try{ return new URLSearchParams(location.search).has('local') || sessionStorage.getItem('koko-local')==='1'; }catch(_){ return false; } };
export const enabled = () => !!(SUPABASE && SUPABASE.url && SUPABASE.key) && !localMode();
export async function client(){
  if (sb || !enabled()) return sb;
  if (!loading) loading = import(SDK).then(m=>{
    sb = m.createClient(SUPABASE.url, SUPABASE.key, {
      auth:{ persistSession:true, autoRefreshToken:true, detectSessionInUrl:true, flowType:'pkce', storageKey:'koko-auth' },
    });
    return sb;
  }).catch(e=>{ console.warn('Supabase unavailable', e); loading = null; return null; });
  return loading;
}

/* ---------- auth ---------- */
export async function session(){ const c = await client(); if (!c) return null; const { data } = await c.auth.getSession(); return data.session; }
export async function sendCode(email){
  const c = await client(); if (!c) throw new Error('offline');
  const { error } = await c.auth.signInWithOtp({ email, options:{ shouldCreateUser:true, emailRedirectTo: location.origin + '/' } });
  if (error) throw error;
}
export async function verifyCode(email, token){
  const c = await client(); if (!c) throw new Error('offline');
  const { data, error } = await c.auth.verifyOtp({ email, token, type:'email' });
  if (error) throw error;
  return data.session;
}
export async function google(){
  const c = await client(); if (!c) throw new Error('offline');
  const { error } = await c.auth.signInWithOAuth({ provider:'google', options:{ redirectTo: location.origin + '/' } });
  if (error) throw error;
}
export async function signOut(){ const c = await client(); if (c) await c.auth.signOut().catch(()=>{}); }
export async function onAuth(fn){ const c = await client(); if (c) c.auth.onAuthStateChange((ev, s)=>fn(ev, s)); }

/* ---------- records <-> rows ---------- */
const ts = ms => new Date(ms || Date.now()).toISOString();
const ms = iso => iso ? Date.parse(iso) : Date.now();
// crews a post is shared with (the on-phone sample crew never goes to the server)
const uuids = a => (a||[]).filter(id=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id));
export const MAP = {
  profiles: {
    to: u => ({ id:u.id, handle:u.handle||null, name:u.name||'', tagline:u.tagline||'', avatar:u.avatar||{}, share_default:u.shareDefault||'crew', onboarded:!!u.onboarded, ...(u.pinColor ? { pin_color:u.pinColor } : {}), ...(u.favouriteCritterId ? { favourite_critter_id:u.favouriteCritterId } : {}), ...(typeof u.soundsEnabled === 'boolean' ? { sounds_enabled:u.soundsEnabled } : {}) }),
    from: r => ({ id:r.id, handle:r.handle||'', name:r.name||'', tagline:r.tagline||'', avatar:r.avatar||{}, shareDefault:r.share_default, onboarded:r.onboarded, pinColor:r.pin_color||null, favouriteCritterId:r.favourite_critter_id||null, soundsEnabled:typeof r.sounds_enabled === 'boolean' ? r.sounds_enabled : null, createdAt:ms(r.created_at) }),
    fields: { handle:'handle', name:'name', tagline:'tagline', avatar:'avatar', shareDefault:'share_default', onboarded:'onboarded', pinColor:'pin_color', favouriteCritterId:'favourite_critter_id', soundsEnabled:'sounds_enabled' },
  },
  crews: {
    from: r => ({ id:r.id, name:r.name, tagline:r.tagline||'', code:r.code, ownerId:r.owner_id, memberIds:[], createdAt:ms(r.created_at) }),
    fields: { name:'name', tagline:'tagline' },
  },
  // the places record (0020): details from the seed, the web or a person, and where each came from (fieldSources).
  // The Google place id is never sent: old places keep theirs on the server as a matching key only.
  venues: {
    to: v => ({ id:v.id, name:v.name, zone:v.zone, categories:v.categories||[], lat:v.lat??null, lng:v.lng??null, address:v.address||'', created_by:v.createdBy, created_at:ts(v.createdAt),
      ...(v.seedId ? { seed_id:v.seedId } : {}), ...(v.phone ? { phone:v.phone } : {}), ...(v.website ? { website:v.website } : {}), ...(v.instagram ? { instagram:v.instagram } : {}),
      ...((v.otherSocials||[]).length ? { other_socials:v.otherSocials } : {}), ...(v.fieldSources && Object.keys(v.fieldSources).length ? { field_sources:v.fieldSources } : {}) }),
    from: r => ({ id:r.id, name:r.name, zone:r.zone, categories:r.categories||[], lat:r.lat, lng:r.lng, address:r.address||'', createdBy:r.created_by, createdAt:ms(r.created_at), googlePlaceId:r.google_place_id||null,
      seedId:r.seed_id||null, phone:r.phone||null, website:r.website||null, instagram:r.instagram||null, otherSocials:r.other_socials||[], fieldSources:r.field_sources||{}, verifiedAt:r.verified_at?ms(r.verified_at):null }),
    fields: { name:'name', zone:'zone', categories:'categories', lat:'lat', lng:'lng', address:'address', phone:'phone', website:'website', instagram:'instagram', otherSocials:'other_socials', fieldSources:'field_sources', seedId:'seed_id' },
  },
  // the Inbox: shares to finish later (yours only; deleted once added or removed)
  share_inbox: {
    to: i => ({ id:i.id, user_id:i.userId, source_url:i.sourceUrl||null, source_type:i.sourceType||null, raw_text:i.text||null, title:i.title||null, status:'pending', created_at:ts(i.createdAt) }),
    from: r => ({ id:r.id, userId:r.user_id, sourceUrl:r.source_url||null, sourceType:r.source_type||null, text:r.raw_text||'', title:r.title||'', createdAt:ms(r.created_at) }),
  },
  feedback: { to: f => ({ id:f.id, user_id:f.userId, kind:f.kind, message:f.message, app_info:f.appInfo||{} }) },
  client_errors: { to: e => ({ id:e.id, user_id:e.userId, message:e.message, stack:e.stack||'', where_:e.where||'', app_info:e.appInfo||{} }) },
  entries: {
    to: e => ({ id:e.id, venue_id:e.venueId, user_id:e.userId, kind:e.kind, rating:e.rating||0, notes:e.notes||'', date:e.date, private:!!e.private, crew_ids:uuids(e.crewIds), tagged_ids:uuids(e.taggedIds), ...((e.meals||[]).length ? { meals:e.meals } : {}), ...(Array.isArray(e.dishTags) ? { dish_tags:e.dishTags } : {}), checkin:!!e.checkin, created_at:ts(e.createdAt), ...(e.sourceType ? { source_type:e.sourceType } : {}) }),
    from: r => ({ id:r.id, venueId:r.venue_id, userId:r.user_id, kind:r.kind, rating:+r.rating||0, notes:r.notes||'', date:r.date, private:r.private, crewIds:r.crew_ids||[], taggedIds:r.tagged_ids||[], meals:r.meals||[], ...(r.dish_tags && r.dish_tags.length ? { dishTags:r.dish_tags } : {}), checkin:r.checkin, createdAt:ms(r.created_at), sourceType:r.source_type||null }),
  },
  photos: {
    to: p => ({ id:p.id, user_id:p.userId, venue_id:p.venueId, entry_id:p.entryId||null, caption:p.caption||'', date:p.date, private:!!p.private, crew_ids:uuids(p.crewIds), path:p.path, created_at:ts(p.createdAt) }),
    from: r => ({ id:r.id, userId:r.user_id, venueId:r.venue_id, entryId:r.entry_id, caption:r.caption||'', date:r.date, private:r.private, crewIds:r.crew_ids||[], path:r.path, src:'cloud', bookmarkedBy:r.bookmarked_by||[], createdAt:ms(r.created_at), ...(r.ai_tags && r.ai_tags.length ? { aiTags:r.ai_tags, aiTaggedAt:ms(r.ai_tagged_at) } : {}) }),
    fields: { caption:'caption', private:'private', crewIds:'crew_ids', date:'date' },
  },
  books: {
    // (book_key and paper from 0017_scrapbook_shelf.sql; sent only when set, so an older server still takes the rest)
    to: b => ({ id:b.id, owner_id:b.ownerId, crew_id:b.crewId||null, kind:b.kind, title:b.title||'', byline:b.byline||'', texture:b.texture||null, tint:b.tint||null, pin:b.pin||null, cover_photo_id:b.coverPhotoId||null, filter:b.filter||{}, pages:b.pages||{}, ...(b.bookKey ? { book_key:b.bookKey } : {}), ...(b.paper && b.paper!=='plain' ? { paper:b.paper } : {}) }),
    from: r => ({ id:r.id, ownerId:r.owner_id, crewId:r.crew_id, kind:r.kind, title:r.title, byline:r.byline, texture:r.texture, tint:r.tint, pin:r.pin, coverPhotoId:r.cover_photo_id, filter:r.filter||{}, pages:r.pages||{}, bookKey:r.book_key||null, paper:r.paper||'plain', ...(r.kind==='kind' && r.book_key ? { cat:String(r.book_key).slice(5) } : {}) }),
    fields: { title:'title', byline:'byline', texture:'texture', tint:'tint', pin:'pin', coverPhotoId:'cover_photo_id', filter:'filter', pages:'pages', paper:'paper' },
  },
  // how a scrapbook page is dressed up (the page itself is the visit)
  book_pages: {
    to: p => ({ id:p.id, book_id:p.bookId, entry_id:p.entryId, layout:p.layout||'scrapbook', photo_order:p.order||[], stickers:p.stickers||[], note:p.note||'', updated_by:p.updatedBy, updated_at:ts(p.updatedAt) }),
    from: r => ({ id:r.id, bookId:r.book_id, entryId:r.entry_id, layout:r.layout, order:r.photo_order||[], stickers:r.stickers||[], note:r.note||'', updatedBy:r.updated_by, updatedAt:ms(r.updated_at) }),
  },
  // critters caught: one per person per critter, never edited
  // one-tap reactions and your blocks (0024)
  reactions: {
    to: r => ({ id:r.id, entry_id:r.entryId, user_id:r.userId, kind:r.kind }),
    from: r => ({ id:r.id, entryId:r.entry_id, userId:r.user_id, kind:r.kind, createdAt:ms(r.created_at) }),
  },
  blocks: {
    to: b => ({ id:b.id, blocker_id:b.blockerId, blocked_id:b.blockedId }),
    from: r => ({ id:r.id, blockerId:r.blocker_id, blockedId:r.blocked_id, createdAt:ms(r.created_at) }),
  },
  critter_catches: {
    // (landmark_id only on a landmark critter's find: 0012_landmark_critters.sql)
    to: c => ({ id:c.id, user_id:c.userId, critter_id:c.critterId, caught_at:ts(c.caughtAt), lat:c.lat, lng:c.lng, accuracy_m:c.accuracy, spot:c.spot||'', venue_id:c.venueId||null, ...(c.landmarkId ? { landmark_id:c.landmarkId } : {}) }),
    from: r => ({ id:r.id, userId:r.user_id, critterId:r.critter_id, caughtAt:ms(r.caught_at), lat:r.lat, lng:r.lng, accuracy:r.accuracy_m, spot:r.spot||'', venueId:r.venue_id||null, ...(r.landmark_id ? { landmarkId:r.landmark_id } : {}) }),
  },
  // ratings from people tagged on a visit (one per person per visit)
  visit_ratings: {
    to: r => ({ id:r.id, entry_id:r.entryId, user_id:r.userId, rating:r.rating, note:r.note||'', updated_at:ts(r.updatedAt) }),
    from: r => ({ id:r.id, entryId:r.entry_id, userId:r.user_id, rating:+r.rating, note:r.note||'', updatedAt:ms(r.updated_at) }),
  },
  // stickers and tape on a page (0018_stickers.sql): x, y (and the tape's other end) are 0 to 1 across and down the page
  page_decorations: {
    to: d => ({ id:d.id, page_type:d.pageType, page_id:d.pageId, book_id:d.bookId||null, user_id:d.userId, sticker_id:d.stickerId||null, kind:d.kind, x:d.x, y:d.y,
      x2:d.kind==='tape'?d.x2:null, y2:d.kind==='tape'?d.y2:null, rotation:d.rotation||0, scale:d.scale||1, flip:!!d.flip, z:d.z||0, tape_style:d.kind==='tape'?d.tapeStyle:null }),
    from: r => ({ id:r.id, pageType:r.page_type, pageId:r.page_id, bookId:r.book_id, userId:r.user_id, stickerId:r.sticker_id, kind:r.kind, x:+r.x, y:+r.y,
      x2:r.x2==null?null:+r.x2, y2:r.y2==null?null:+r.y2, rotation:+r.rotation||0, scale:+r.scale||1, flip:!!r.flip, z:r.z||0, tapeStyle:r.tape_style, createdAt:ms(r.created_at), updatedAt:ms(r.updated_at) }),
  },
  // a crew's month (0019_drops_and_sharing.sql): made and dropped by the server, read by the crew
  monthly_spreads: {
    from: r => ({ id:r.id, crewId:r.crew_id, month:r.month, status:r.status, stats:r.stats||{}, photoIds:r.photo_ids||[], droppedAt:r.dropped_at?ms(r.dropped_at):null }),
  },
  // stickers someone has unlocked (milestones, critters, districts)
  user_stickers: {
    to: u => ({ user_id:u.userId, sticker_id:u.stickerId, unlocked_at:ts(u.unlockedAt) }),
    from: r => ({ id:r.user_id+'|'+r.sticker_id, userId:r.user_id, stickerId:r.sticker_id, unlockedAt:ms(r.unlocked_at) }),
  },
  events: {
    to: ev => ({ id:ev.id, crew_id:ev.crewId||null, created_by:ev.createdBy, venue_id:ev.venueId, starts_at:ev.when, note:ev.note||'', rsvps:ev.rsvps||{}, created_at:ts(ev.createdAt) }),
    from: r => ({ id:r.id, crewId:r.crew_id, createdBy:r.created_by, venueId:r.venue_id, when:r.starts_at, note:r.note||'', rsvps:r.rsvps||{}, createdAt:ms(r.created_at) }),
    fields: { venueId:'venue_id', when:'starts_at', note:'note' },
  },
};
// a partial change in row terms (only the fields that changed)
export function patchRow(table, patch){
  const f = MAP[table].fields || {}, out = {};
  Object.keys(patch).forEach(k=>{ if (f[k]) out[f[k]] = f[k]==='crew_ids' ? uuids(patch[k]) : patch[k] ?? null; });
  return out;
}

/* ---------- pull: everything you can see ---------- */
export async function pull(){
  const c = await client(); if (!c) throw new Error('offline');
  const q = t => c.from(t).select('*').then(({data, error})=>{ if (error) throw error; return data; });
  const [profiles, crews, members, venues, entries, photos, books, events] = await Promise.all(
    ['profiles','crews','crew_members','venues','entries','photos','books','events'].map(q));
  const crewMap = {};
  crews.forEach(r=>{ crewMap[r.id] = MAP.crews.from(r); });
  members.sort((a,b)=>a.joined_at.localeCompare(b.joined_at)).forEach(m=>{ if (crewMap[m.crew_id]) crewMap[m.crew_id].memberIds.push(m.user_id); });
  const by = (rows, t)=>Object.fromEntries(rows.map(r=>{ const o = MAP[t].from(r); return [o.id, o]; }));
  const ents = by(entries,'entries');
  // your own share links (owner-only table; missing until migration 0002 runs)
  const sources = await c.from('entry_sources').select('entry_id,source_url').then(r=>r.data||[], ()=>[]);
  sources.forEach(s=>{ if (ents[s.entry_id]) ents[s.entry_id].sourceUrl = s.source_url; });
  // your Inbox (owner-only)
  const inboxRows = await c.from('share_inbox').select('*').eq('status','pending').then(r=>r.data||[], ()=>[]);
  // page settings (missing until migration 0008 runs)
  const pageRows = await c.from('book_pages').select('*').then(r=>r.data||[], ()=>[]);
  // ratings from people tagged on visits you can see (missing until migration 0009 runs)
  const ratingRows = await c.from('visit_ratings').select('*').then(r=>r.data||[], ()=>[]);
  // critters caught by you and your crewmates (missing until migration 0011 runs)
  const catchRows = await c.from('critter_catches').select('*').then(r=>r.data||[], ()=>[]);
  // stickers and tape on pages you can see, and your unlocks (missing until migration 0018 runs)
  const decoRows = await c.from('page_decorations').select('*').then(r=>r.data||[], ()=>[]);
  const unlockRows = await c.from('user_stickers').select('*').then(r=>r.data||[], ()=>[]);
  // your crews' monthly spreads (missing until migration 0019 runs)
  const spreadRows = await c.from('monthly_spreads').select('*').then(r=>r.data||[], ()=>[]);
  // tags on places you can see (missing until migration 0020 runs)
  const venueTagRows = await c.from('venue_tags').select('venue_id,tag_id,added_by').then(r=>r.data||[], ()=>[]);
  // reactions on visits you can see, and your blocks (null until migration 0024 runs: keeps this phone's)
  const reactionRows = await c.from('reactions').select('*').then(r=>r.error ? null : r.data||[], ()=>null);
  const blockRows = await c.from('blocks').select('*').then(r=>r.error ? null : r.data||[], ()=>null);
  return { reactions:reactionRows && by(reactionRows,'reactions'), blocks:blockRows && by(blockRows,'blocks'), venueTags:Object.fromEntries(venueTagRows.map(t=>[t.venue_id+'|'+t.tag_id, { venueId:t.venue_id, tagId:t.tag_id, addedBy:t.added_by }])), spreads:by(spreadRows,'monthly_spreads'), decorations:by(decoRows,'page_decorations'), unlocks:by(unlockRows,'user_stickers'), catches:by(catchRows,'critter_catches'), ratings:by(ratingRows,'visit_ratings'), pages:by(pageRows,'book_pages'), inbox:by(inboxRows,'share_inbox'), users:by(profiles,'profiles'), crews:crewMap, venues:by(venues,'venues'), entries:ents,
           photos:by(photos,'photos'), books:by(books,'books'), events:by(events,'events') };
}

/* ---------- live updates ---------- */
let channel = null;
export async function subscribe(onChange){
  const c = await client(); if (!c || channel) return;
  channel = c.channel('koko-crew')
    .on('postgres_changes', { event:'*', schema:'public' }, ()=>onChange())
    .subscribe();
}
export async function unsubscribe(){ if (channel && sb){ await sb.removeChannel(channel).catch(()=>{}); } channel = null; }

/* ---------- server functions ---------- */
export async function rpc(name, args){
  const c = await client(); if (!c) throw new Error('offline');
  const { data, error } = await c.rpc(name, args||{});
  if (error) throw error;
  return data;
}
/* ---------- read-only page links (0019_drops_and_sharing.sql) ----------
   The page's picture goes to the private shared-pages bucket as <your id>/<token>.png; the link row says what it's of
   and until when. Anyone with a live link can read that one picture (the bucket's rule checks the link each time). */
export async function shareLinksFor(targetType, targetId){
  const c = await client(); if (!c) throw new Error('offline');
  const { data, error } = await c.from('share_links').select('*').eq('target_type', targetType).eq('target_id', targetId).is('revoked_at', null).order('created_at', { ascending:false });
  if (error) throw error;
  return data || [];
}
export async function makeShareLink({ token, ownerId, targetType, targetId, blob }){
  const c = await client(); if (!c) throw new Error('offline');
  const path = `${ownerId}/${token}.png`;
  const up = await c.storage.from('shared-pages').upload(path, blob, { contentType:'image/png', upsert:true });
  if (up.error) throw up.error;
  const { data, error } = await c.from('share_links').insert({ token, owner_user_id:ownerId, target_type:targetType, target_id:targetId, image_path:path }).select().single();
  if (error){ await c.storage.from('shared-pages').remove([path]).catch(()=>{}); throw error; }
  return data;
}
export async function renewShareLink(id){
  const c = await client(); if (!c) throw new Error('offline');
  const { data, error } = await c.from('share_links').update({ expires_at:new Date(Date.now() + 30*864e5).toISOString() }).eq('id', id).select().single();
  if (error) throw error; return data;
}
export async function revokeShareLink(link){
  const c = await client(); if (!c) throw new Error('offline');
  const { error } = await c.from('share_links').update({ revoked_at:new Date().toISOString() }).eq('id', link.id);
  if (error) throw error;
  if (link.image_path) await c.storage.from('shared-pages').remove([link.image_path]).catch(()=>{});
}
// delete my account: photo files first (the storage API removes the stored files), then everything else
export async function deleteMyFiles(userId){
  const c = await client(); if (!c) throw new Error('offline');
  const bucket = c.storage.from('photos');
  for (let i=0; i<200; i++){
    const { data, error } = await bucket.list(userId, { limit:100 }); if (error) throw error;
    if (!data || !data.length) return;
    const { error:e2 } = await bucket.remove(data.map(f=>userId+'/'+f.name)); if (e2) throw e2;
  }
}
export async function removeMember(crewId, userId){
  const c = await client(); if (!c) throw new Error('offline');
  const { error } = await c.from('crew_members').delete().eq('crew_id', crewId).eq('user_id', userId);
  if (error) throw error;
}

/* ---------- photos: private bucket, signed links ---------- */
const signed = new Map();   // path -> { url, until }
export function signedURL(path){ const s = signed.get(path); return s && s.until > Date.now() ? s.url : ''; }
export async function sign(paths){
  const c = await client(); if (!c) return 0;
  const need = [...new Set(paths)].filter(p=>p && !signedURL(p));
  let n = 0;
  for (let i=0; i<need.length; i+=100){
    const { data, error } = await c.storage.from('photos').createSignedUrls(need.slice(i, i+100), 7*24*3600);
    if (error) continue;
    data.forEach(d=>{ if (d.signedUrl){ signed.set(d.path, { url:d.signedUrl, until:Date.now()+6.5*24*3600e3 }); n++; } });
  }
  return n;
}

/* ---------- the outbox: writes wait here until the server has them ---------- */
// op: { k:'put'|'ins'|'upd'|'del'|'rpc'|'upload'|'rmfile', t:table, id, row, patch, fn, args, path }
let outbox = [], outKey = null, flushing = false, retryT = null, onSynced = null, onFailed = null, getBlob = null, onPhotoSaved = null;
export function setOutboxOwner(userId, hooks){
  outKey = userId ? 'koko-outbox-'+userId : null;
  try{ outbox = outKey ? JSON.parse(localStorage.getItem(outKey)) || [] : []; }catch(_){ outbox = []; }
  onSynced = hooks && hooks.synced; onFailed = hooks && hooks.failed; getBlob = hooks && hooks.blob; onPhotoSaved = hooks && hooks.photoSaved;
}
const persist = ()=>{
  if (outKey) try{ localStorage.setItem(outKey, JSON.stringify(outbox)); }catch(_){}
  // screens that show sync status (the Crew tab) listen for this
  if (typeof window!=='undefined') window.dispatchEvent(new CustomEvent('koko:outbox', { detail:{ waiting:outbox.length } }));
};
export function pending(){ return outbox.slice(); }
export function queue(op){
  // a newer full write of the same record replaces an older one still waiting
  if (op.k==='put') outbox = outbox.filter(o=>!(o.k==='put' && o.t===op.t && o.id===op.id));
  if (op.k==='del') outbox = outbox.filter(o=>!((o.k==='put'||o.k==='upd') && o.t===op.t && o.id===op.id));
  outbox.push(op); persist(); flush();
}
const transient = e => !e || e.message==='offline' || /fetch|network|timeout|Failed to fetch|NetworkError|503|502|504/i.test(String(e.message||e)) || e.status>=500 || e.status===0;
async function send(c, o){
  const T = o.t && c.from(o.t);
  const res =
    o.k==='put'    ? await T.upsert(o.row) :
    o.k==='ins'    ? await T.upsert(o.row, { onConflict:o.t==='user_stickers' ? 'user_id,sticker_id' : 'id', ignoreDuplicates:true }) :
    o.k==='upd'    ? await T.update(o.patch).eq('id', o.id) :
    o.k==='del'    ? await T.delete().eq('id', o.id) :
    o.k==='rpc'    ? await c.rpc(o.fn, o.args||{}) :
    // a tag on a place (0020): keyed by the place and the tag, not an id
    o.k==='tagadd' ? await c.from('venue_tags').upsert({ venue_id:o.venueId, tag_id:o.tagId }, { onConflict:'venue_id,tag_id', ignoreDuplicates:true }) :
    o.k==='tagdel' ? await c.from('venue_tags').delete().eq('venue_id', o.venueId).eq('tag_id', o.tagId) :
    o.k==='rmfile' ? await c.storage.from('photos').remove([o.path]) :
    o.k==='notify' ? await notify(c, o) :
    o.k==='upload' ? await (async()=>{ const blob = getBlob && await getBlob(o.id); if (!blob) return { error:null }; return c.storage.from('photos').upload(o.path, blob, { contentType:'image/jpeg', upsert:true }); })() :
    { error:null };
  // a server without a newer migration yet doesn't know a column (0013: dish_tags; 0017: paper, book_key,
  // sounds_enabled; 0020: the place details): send the record without it rather than lose it
  const said = res && res.error ? String(res.error.message||'') + String(res.error.details||'') : '';
  const col = said && ['dish_tags','paper','book_key','sounds_enabled','seed_id','phone','website','instagram','other_socials','field_sources'].find(k=>((o.row && k in o.row) || (o.patch && k in o.patch)) && said.includes(k));
  if (col){
    const strip = x => { if (!x) return x; const y = { ...x }; delete y[col]; return y; };
    const next = { ...o, row:strip(o.row), patch:strip(o.patch) };
    if (next.k==='upd' && !Object.keys(next.patch||{}).length) return;
    return send(c, next);
  }
  if (res && res.error) throw res.error;
}
// tell the people a tag, plan, RSVP, join or reaction concerns (best effort: a failed push is not retried)
async function notify(c, o){
  try{
    const { data } = await c.auth.getSession(); const token = data && data.session && data.session.access_token; if (!token) return { error:null };
    await fetch('/api/notify', { method:'POST', headers:{ 'Content-Type':'application/json', Authorization:'Bearer '+token }, body:JSON.stringify({ kind:o.kind, id:o.id }) });
  }catch(_){}
  return { error:null };
}
export async function flush(){
  if (flushing || !outbox.length) return;
  if (typeof navigator!=='undefined' && navigator.onLine===false) return;
  const c = await client(); if (!c) return;
  flushing = true;
  try{
    while (outbox.length){
      const o = outbox[0];
      try{ await send(c, o); if (o.t === 'photos' && (o.k === 'put' || o.k === 'ins') && onPhotoSaved) setTimeout(()=>onPhotoSaved(o.id), 0); }
      catch(e){
        if (transient(e)){ clearTimeout(retryT); retryT = setTimeout(flush, 15000); break; }
        console.warn('Koko sync: dropped a write the server refused', o, e);
        onFailed && onFailed(o, e);
      }
      outbox.shift(); persist();
    }
  } finally { flushing = false; }
  if (!outbox.length) onSynced && onSynced();
}
if (typeof window!=='undefined'){
  window.addEventListener('online', ()=>flush());
  document.addEventListener('visibilitychange', ()=>{ if (!document.hidden) flush(); });
}
