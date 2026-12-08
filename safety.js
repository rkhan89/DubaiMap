// Reactions, report and block (migration 0024).
//   Reactions: one tap on a friend's visit: love it, or "I want to go" (which also saves the place to your own
//   want-to-try list, just for you). No comment threads.
//   Report: any visit, photo, place or person; a reason and an optional note. Nobody sees reports in the app.
//   Block: they can't tag you, and their visits, photos and reactions disappear from your app. Unblock in Settings.
import * as S from './store.js';
import { esc, plural } from './data.js';
import { avatarStack } from './avatar.js';
import { icon, openSheet, back, toast, haptic } from './ui.js';
import { go } from './go.js';

/* ---------- reactions ---------- */
const KINDS = [['love', 'favorite', 'Love it'], ['want', 'bookmark_add', 'I want to go']];

// the reaction row under a visit: yours to tap on a friend's visit; on your own, who reacted
export function reactionsHTML(e){
  const me = S.me(); if (!me || !e || e.kind !== 'visit' || !S.socialOn()) return '';
  const all = S.reactionsOn(e.id);
  if (e.userId === me.id){
    if (!all.length) return '';
    const by = k => all.filter(r=>r.kind === k).map(r=>S.user(r.userId)).filter(Boolean);
    return `<div class="rx-row mine">${KINDS.map(([k, ic, label])=>{ const ppl = by(k); return ppl.length ? `<span class="rx-sum">${icon(ic, '', true)}${avatarStack(ppl, 22, 4)}<span class="muted small">${esc(k === 'love' ? plural(ppl.length, 'love') : plural(ppl.length, 'person', 'people') + ' want to go')}</span></span>` : ''; }).join('')}</div>`;
  }
  return `<div class="rx-row">${KINDS.map(([k, ic, label])=>{ const on = !!S.myReaction(e.id, k), n = all.filter(r=>r.kind === k).length;
    return `<button class="rx${on ? ' on' : ''}" data-rx="${esc(e.id)}" data-rk="${k}" aria-pressed="${on}">${icon(ic, '', on)}<span>${label}</span>${n ? `<em>${n}</em>` : ''}</button>`; }).join('')}</div>`;
}
// one listener for every reaction button inside el; after() repaints
export function bindReactions(el, after){
  el.querySelectorAll('[data-rx]').forEach(b=>b.onclick = ev=>{
    ev.stopPropagation();
    const e = S.entry(b.dataset.rx), wants = ()=>e ? S.entries({ venueId:e.venueId, userId:S.me().id, kind:'want' }).length : 0, had = wants();
    const on = S.toggleReaction(b.dataset.rx, b.dataset.rk);
    haptic(on ? 'tap' : 'tick');
    if (on && b.dataset.rk === 'want' && wants() > had) toast('Saved to try, just for you');
    after && after();
  });
}

/* ---------- report ---------- */
const REASONS = [['spam', 'Spam or an ad'], ['inappropriate', 'Inappropriate photo or words'], ['harassment', 'Bullying or harassment'], ['wrong', 'Wrong or fake place'], ['other', 'Something else']];
export function reportSheet(kind, id, label){
  openSheet(body=>{
    let reason = null;
    const paint = ()=>{
      body.innerHTML = `<div class="sheet-head"><div class="grow"><h2 class="h-md">Report ${esc(label || 'this')}</h2><p class="muted small">Only the Koko team sees reports. ${kind === 'person' ? 'They won’t know it was you.' : 'The person won’t know who reported it.'}</p></div></div>
        <div class="stack mt16">${REASONS.map(([k, t])=>`<button class="person-row${reason === k ? ' on' : ''}" data-reason="${k}" aria-pressed="${reason === k}">${icon(reason === k ? 'check_circle' : 'radio_button_unchecked')}<span class="pr-main"><span class="pr-name">${t}</span></span></button>`).join('')}</div>
        <textarea class="input mt16" id="rpNote" maxlength="500" rows="3" placeholder="Anything we should know? (optional)"></textarea>
        <button class="btn btn-gold btn-block mt16" id="rpGo" ${reason ? '' : 'disabled'}>${icon('flag')}Send report</button>`;
      body.querySelectorAll('[data-reason]').forEach(b=>b.onclick = ()=>{ const note = body.querySelector('#rpNote').value; reason = b.dataset.reason; paint(); body.querySelector('#rpNote').value = note; });
      body.querySelector('#rpGo').onclick = ()=>{ S.report(kind, id, reason, body.querySelector('#rpNote').value.trim()); back(); toast('Thanks. We’ll look at it.'); };
    };
    paint();
  });
}

/* ---------- block ---------- */
export function blockSheet(u, after){
  const name = u.name || '@' + u.handle;
  openSheet(body=>{
    body.innerHTML = `<div class="sheet-head"><div class="grow"><h2 class="h-md">Block ${esc(name)}?</h2></div></div>
      <ul class="muted mt8 block-list"><li>They can’t tag you on visits.</li><li>Their visits, photos and reactions disappear from your Koko.</li><li>They won’t be told, and they stay in any crew you share (the crew owner can remove them).</li></ul>
      <button class="btn btn-danger btn-block mt16" id="blGo">${icon('block')}Block ${esc(name)}</button>
      <button class="btn btn-ghost btn-block mt8" id="blNo">Cancel</button>`;
    body.querySelector('#blGo').onclick = ()=>{ S.block(u.id); back(); toast(`${name} is blocked`); go.refresh && go.refresh(); after && after(); };
    body.querySelector('#blNo').onclick = ()=>back();
  });
}

// a person's menu items (crew member menu, a friend's profile, a visit's ⋯): report and block / unblock
export function personSafetyHTML(u){
  if (!S.socialOn()) return '';
  const blocked = S.isBlocked(u.id);
  return `<button class="person-row" data-safety="flag-it">${icon('flag')}<span class="pr-main"><span class="pr-name">Report ${esc(u.name || '@' + u.handle)}</span></span></button>
    <button class="person-row" data-safety="${blocked ? 'unblock' : 'block'}"${blocked ? '' : ' style="color:var(--red)"'}>${icon('block')}<span class="pr-main"><span class="pr-name">${blocked ? 'Unblock' : 'Block'} ${esc(u.name || '@' + u.handle)}</span></span></button>`;
}
export function bindPersonSafety(el, u, after){
  const q = k => el.querySelector(`[data-safety="${k}"]`);
  if (q('flag-it')) q('flag-it').onclick = ()=>{ back(); setTimeout(()=>reportSheet('person', u.id, u.name || '@' + u.handle), 260); };
  if (q('block')) q('block').onclick = ()=>{ back(); setTimeout(()=>blockSheet(u, after), 260); };
  if (q('unblock')) q('unblock').onclick = ()=>{ S.unblock(u.id); back(); toast(`${u.name || '@' + u.handle} is unblocked`); go.refresh && go.refresh(); after && after(); };
}

// a visit's ⋯ (on someone else's visit): report it, or report / block the person
export function visitMenu(e, after){
  const u = S.user(e.userId), v = S.venue(e.venueId); if (!u) return;
  openSheet(body=>{
    body.innerHTML = `<h2 class="h-md">${esc(u.name || '@' + u.handle)}’s visit${v ? ' to ' + esc(v.name) : ''}</h2><div class="stack mt16">
      <button class="person-row" data-x="flag-visit">${icon('flag')}<span class="pr-main"><span class="pr-name">Report this visit</span></span></button>
      ${personSafetyHTML(u)}</div>`;
    body.querySelector('[data-x="flag-visit"]').onclick = ()=>{ back(); setTimeout(()=>reportSheet('visit', e.id, 'this visit'), 260); };
    bindPersonSafety(body, u, after);
  });
}

// Settings → Privacy → Blocked people
export function blockedSheet(){
  openSheet(body=>{
    const paint = ()=>{
      const list = S.blockedIds().map(S.user).filter(Boolean);
      body.innerHTML = `<div class="sheet-head"><div class="grow"><h2 class="h-md">Blocked people</h2></div></div>
        ${list.length ? `<div class="stack mt16">${list.map(u=>`<div class="person-row"><span class="pr-main"><span class="pr-name">${esc(u.name || '@' + u.handle)}</span><span class="pr-sub">@${esc(u.handle)}</span></span><button class="btn btn-soft btn-sm" data-unblock="${esc(u.id)}">Unblock</button></div>`).join('')}</div>`
          : `<p class="muted mt16">Nobody. Block someone from their profile or a visit’s ⋯ menu.</p>`}`;
      body.querySelectorAll('[data-unblock]').forEach(b=>b.onclick = ()=>{ S.unblock(b.dataset.unblock); go.refresh && go.refresh(); paint(); });
    };
    paint();
  });
}
go.blockedSheet = blockedSheet;
go.reportSheet = reportSheet;
