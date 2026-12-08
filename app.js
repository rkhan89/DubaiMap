// App shell: map (Me / Crew modes, stamps, peek card), list feed, filters, profile, nav.
import { APP, ENV } from './config.js';
import * as S from './store.js';
import * as M from './model.js';
import * as MAP from './map.js';
import { CATEGORIES, MEALS, catById, iconSvg, esc, fmtRating, ago, agoLong, plural } from './data.js';
import { avatarHTML, avatarStack, spriteSvg, DEFAULT_AVATAR } from './avatar.js';
import { $, $$, icon, toast, openSheet, back, closeAll, popTo, rootLayer, topLayer, stampHTML, catChip, seg, bindSeg, toggleHTML, bindToggle, ratingPill, catPickerHTML, bindCatPicker, haptic } from './ui.js';
import { go, state } from './go.js';
import { applyTheme, onTheme, themePref, setThemePref } from './theme.js';
import { showState, now } from './shows.js';
import './onboarding.js';
import './crew.js';
import './place.js';
import './camera.js';
import './safety.js';
import { popularRowHTML, bindPopularRow, loadPopular } from './popular.js';
import './book.js';
import { primeBadges } from './badges.js';
import './profile.js';
import './share.js';
import { prefs, setPref } from './prefs.js';
import { placesHTML, bindPlaces } from './placesview.js';
import { takeSharedPlace, openSharedPlace, eventSheet } from './events.js';
import { registerSW, scheduleReminders } from './notify.js';
import { maybeStartTour, paintEmptyMap } from './tour.js';
import { readIncoming, pendingShares, takeShare, takeAllShares, shareText } from './incoming.js';
import './errors.js';
import './tapein.js';
import { paintStrip, onThisDay, openMemory } from './memories.js';
import './rate.js';
import './critterui.js';
import { openLandmark } from './landmarkui.js';
import { mountSheet, mountNavB } from './sheet.js';
let paintYou = null;   // step 4, layout B: the You tab
let sheet = null;   // the map sheet (mounted at boot)
import { mountMapSearch } from './searchui.js';
import { checkAiTags, tagAfterUpload } from './aitags.js';
S.onPhotoSaved(id=>tagAfterUpload(id));
checkAiTags();
import { followerHTML } from './critterui.js';
import { colorOf } from './pincolor.js';

const scopeKey = 'bites-scope';
state.scope = (()=>{ const s=M.defaultScope(); try{ const p=JSON.parse(localStorage.getItem(scopeKey)); if (p && p.mode) s.mode=p.mode; }catch(_){} return s; })();
const scope = ()=> state.scope;
function saveScope(){ try{ localStorage.setItem(scopeKey, JSON.stringify({mode:scope().mode})); }catch(_){} }

/* =========================================================
   BRAND
   ========================================================= */
function applyBrand(){
  document.title = APP.name;
}
function paintProfileButtons(){
  const me=S.me();
  $$('.profile-btn').forEach(b=>{ b.innerHTML = me ? avatarHTML(me, 44) : icon('person'); });
  paintYou && paintYou(me, me ? colorOf(me.id) : 'var(--line)');
}
document.addEventListener('click', e=>{
  const b=e.target.closest('[data-act="profile"]'); if (b){ e.preventDefault(); go.profile(); }
  const bk=e.target.closest('[data-act="back"]'); if (bk){ e.preventDefault(); back(); }
});

/* =========================================================
   MAP: stamps + overlays
   ========================================================= */
const PRIO = { crew:5, visited:4, private:3.5, want:3, popular:1, unlit:0 };
// a place nobody in your crews has been, but on today's Popular in Dubai list
const stateOf = sum => sum.state==='unlit' && S.popularRank(sum.v.id) ? 'popular' : sum.state;
let modelCache = [];
function stampItems(){
  modelCache = M.mapModel(scope());
  return modelCache.map(sum=>({ id:sum.v.id, w:MAP.placeWorld(sum.v), prio:PRIO[stateOf(sum)] + (sum.rating||0)/10 + sum.visitorIds.length/100,
    faint:stateOf(sum)==='unlit', zone:sum.v.zone, label:sum.v.name, rating:sum.rating, recent:sum.latest?sum.latest.createdAt:0, data:sum }));
}
function renderStamp(cl){
  if (cl.kind==='area' || cl.items.length>1){
    const cats=[...new Set(cl.items.flatMap(i=>i.data.v.categories||[]))];
    // the owner colour of each place's latest visit (or save), most recent first, at most three
    const dots=[...new Set(cl.items.map(i=>{ const s=i.data, last=s.visits.slice().sort((a,b)=>b.createdAt-a.createdAt)[0]||s.latest; return s.state!=='unlit' && last ? colorOf(last.userId) : null; }).filter(Boolean))].slice(0,3);
    return stampHTML('cluster', {count:cl.items.length, cats, dots});
  }
  const sum=cl.items[0].data, v=sum.v, st=stateOf(sum);
  // whose pin: the latest visit in this view (or the latest save, for a place to try)
  // (a crew pin's face is from a shared visit, never one of your Just me ones)
  const last = sum.visits.filter(e=>st!=='crew' || !e.private).sort((a,b)=>b.createdAt-a.createdAt)[0] || sum.latest;
  const owner = st!=='unlit' && last ? S.user(last.userId) : null;
  const ring = owner ? colorOf(owner.id) : null;
  const shared = st==='visited' || st==='crew' || st==='want';
  return stampHTML(st, {
    cat:M.primaryCat(v),
    visits: st==='visited' ? (sum.myVisitCount||sum.visitCount) : 0,
    rating: st==='crew' ? sum.rating : (sum.myRating||sum.rating),
    ring,
    // shared with a crew (not Just me): the ring band and the owner's face, in Me view too
    shared: !!owner && shared,
    head: owner && shared ? avatarHTML(owner, 18) : '',
  });
}
function rebuild(){
  if (!S.me()) return;
  paintMe();               // a new favourite critter joins you straight away
  const sc=scope();
  const crew=S.myCrew(), members=S.crewMembers();
  // stamps
  MAP.setStamps(stampItems());
  const counts={}; modelCache.forEach(s=>{ if (s.state!=='unlit') counts[s.v.zone]=(counts[s.v.zone]||0)+1; });
  MAP.setAreaCounts(counts);
  MAP.setZoneTint(prefs().zones ? Object.fromEntries(Object.entries(counts).map(([z,n])=>[z, Math.min(1, n/5)])) : null);
  // mode toggle, with how many places each side shows
  const meN = sc.mode==='me' ? modelCache.filter(s=>s.state!=='unlit').length : M.mapModel({...sc, mode:'me', members:null}).filter(s=>s.state!=='unlit').length;
  const crewN = sc.mode==='crew' ? modelCache.filter(s=>s.state!=='unlit').length : M.mapModel({...sc, mode:'crew'}).filter(s=>s.state!=='unlit').length;
  $('#mapMode').innerHTML = `<button data-v="me" class="${sc.mode==='me'?'on':''}">Me <em>${meN}</em></button><button data-v="crew" class="${sc.mode==='crew'?'on':''}"${S.myCrews().length>1?` aria-label="${esc(S.myCrew().name)}: tap again to switch crew"`:''}>${crewLabel()} <em>${crewN}</em></button>`;
  paintBell();
  paintStrip();
  paintEmptyMap(meN + crewN);
  // filter dot
  const filtered = isFiltered();
  $('#btnFilter').classList.toggle('filtered', filtered);
  renderList();
  paintProfileButtons();
  // open screens that know how to repaint (profile, crew, critters, shelf) show the change too
  document.querySelectorAll('#screens .screen').forEach(s=>{ if (s._repaint) try{ s._repaint(); }catch(_){} });
}
function isFiltered(){ const sc=scope(); return !!(sc.cats || sc.meals || sc.members || sc.privacy!=='all' || !sc.status.been || !sc.status.want); }
let rebuildT=null;
function scheduleRebuild(){ clearTimeout(rebuildT); rebuildT=setTimeout(rebuild, 40); }
go.refresh = scheduleRebuild;

// in several crews the Crew button shows which one (tap it again to switch)
function crewLabel(){ const cs=S.myCrews(); if (cs.length<2) return 'Crew'; const n=S.myCrew().name; return esc(n.length>9 ? n.slice(0,8)+'…' : n)+' ▾'; }
function pickCrew(){
  openSheet(body=>{
    const active=S.myCrew();
    body.innerHTML = `<div class="sheet-head"><div class="grow"><span class="eyebrow">Crew map</span><h2 class="h-md">Show which crew?</h2></div></div>
      <div class="stack mt16">${S.myCrews().map(c=>`<button class="search-result${c.id===active.id?' on':''}" data-crew="${c.id}"><span class="sr-ico">${icon('groups','',c.id===active.id)}</span><span class="grow"><b class="trunc" style="display:block">${esc(c.name)}</b><span class="muted small">${plural(c.memberIds.length,'member')}</span></span>${c.id===active.id?icon('check'):''}</button>`).join('')}</div>`;
    body.querySelectorAll('[data-crew]').forEach(b=>b.onclick=()=>{ S.setActiveCrew(b.dataset.crew); scope().members=null; saveScope(); back(); rebuild(); toast('Showing '+S.myCrew().name); });
  });
}
$('#mapMode').addEventListener('click', e=>{
  const b=e.target.closest('button'); if (!b) return;
  if (b.dataset.v==='crew' && scope().mode==='crew' && S.myCrews().length>1) return pickCrew();
  scope().mode=b.dataset.v; scope().members=null; saveScope(); hidePeek(); rebuild();
});

/* ---------- bell: recent crew activity (nothing about it lives on the map) ---------- */
const SEEN_KEY='bites-activity-seen';
const seenAt = ()=>{ try{ return +localStorage.getItem(SEEN_KEY)||0; }catch(_){ return 0; } };
const fmtMonthName = month => new Date(month+'-01T00:00:00').toLocaleDateString('en-GB', { month:'long' });
function crewActivity(){
  const me=S.me(); if (!me) return [];
  const plans = S.events({upcoming:true}).filter(ev=>ev.createdBy!==me.id).map(ev=>({ ev, u:S.user(ev.createdBy), v:S.venue(ev.venueId), at:ev.createdAt })).filter(a=>a.u && a.v);
  // someone tagged you: "Maya tagged you at Ravi" (from any of your crews)
  const tags = S.taggedMe().map(e=>({ e, tag:true, u:S.user(e.userId), v:S.venue(e.venueId), at:e.createdAt })).filter(a=>a.u && a.v);
  // friends reacting to your visits: 'Maya loved your visit to Ravi'
  const rxs = S.entries({ userId:me.id, kind:'visit' }).flatMap(e=>S.reactionsOn(e.id).map(r=>({ rx:r, e, u:S.user(r.userId), v:S.venue(e.venueId), at:r.createdAt }))).filter(a=>a.u && a.v);
  // a memory from this day in an earlier month or year (yours, or a visit you were tagged on)
  const m = onThisDay(true), otd = m ? [{ otd:m, u:me, v:m.venue, at:new Date(new Date().toDateString()).getTime() }] : [];
  // a crew's month dropped (the last 30 days): 'Your October page dropped'
  const drops = S.myCrews().flatMap(c=>S.spreadsOf(c).filter(sp=>sp.dropped && sp.visits && Date.now() - sp.droppedAt < 30*864e5).map(sp=>({ drop:sp, crew:c, u:me, v:{}, at:sp.droppedAt })));
  // the bell is for what needs you; friends' visits and saves are the map sheet's Feed
  return [...otd, ...drops.sort((x,y)=>y.at-x.at), ...[...plans, ...tags, ...rxs].sort((a,b)=>b.at-a.at).slice(0,20)];
}
function paintBell(){
  const acts=crewActivity(), fresh=acts.filter(a=>a.at>seenAt()).length;
  const dot=$('#btnBell .bell-dot'); dot.hidden = !fresh;
  $('#btnBell').setAttribute('aria-label', fresh ? `Crew activity, ${fresh} new` : 'Crew activity');
}
function openActivity(){
  const acts=crewActivity(), since=seenAt(), crew=S.myCrew();
  try{ localStorage.setItem(SEEN_KEY, String(Date.now())); }catch(_){}
  paintBell();
  openSheet(body=>{
    body.innerHTML = `<div class="sheet-head"><div class="grow"><h2 class="h-md">Crew activity</h2><span class="hand">${crew?esc(crew.name):'Your crew'}, newest first</span></div></div>
      ${acts.length ? `<div class="act-list">${acts.map(a=>{
        const z=MAP.zoneById(a.v.zone);
        if (a.drop){ return `<button class="act-row drop${a.at>since?' new':''}" data-drop="${esc(a.drop.id)}"><span class="act-ico">${icon('auto_stories')}</span>
          <span class="grow"><span class="act-text"><b>Your ${esc(fmtMonthName(a.drop.month))} page dropped</b></span><span class="act-sub">${esc(a.crew.name)} • ${a.drop.places} places • tap to open the spread</span></span>${icon('chevron_right')}</button>`; }
        if (a.otd){ return `<button class="act-row otd${a.at>since?' new':''}" data-otd="1"><span class="act-ico">${icon('history')}</span>
          <span class="grow"><span class="act-text"><b>${esc(a.otd.when)}</b> ${esc(a.otd.text)}</span><span class="act-sub">On this day • tap to open the page</span></span>${icon('auto_stories')}</button>`; }
        if (a.ev){ const d=new Date(a.ev.when); return `<button class="act-row${a.at>since?' new':''}" data-event="${a.ev.id}">${avatarHTML(a.u,40)}
          <span class="grow"><span class="act-text"><b>${esc(a.u.name||a.u.handle)}</b> planned <b>${esc(a.v.name)}</b></span>
          <span class="act-sub">${esc(d.toLocaleDateString('en-GB',{weekday:'short', day:'numeric', month:'short'}))} • ${esc(d.toLocaleTimeString('en-GB',{hour:'numeric', minute:'2-digit', hour12:true}).toLowerCase())} • tap to RSVP</span></span>${icon('event')}</button>`; }
        if (a.rx){ return `<button class="act-row${a.at>since?' new':''}" data-venue="${a.v.id}">${avatarHTML(a.u,40)}<span class="grow"><span class="act-text"><b>${esc(a.u.name||a.u.handle)}</b> ${a.rx.kind==='love'?'loved your visit to':'wants to go to'} <b>${esc(a.v.name)}</b></span><span class="act-sub">${esc(z?z.label:'')}</span></span>${icon(a.rx.kind==='love'?'favorite':'bookmark_add','',true)}</button>`; }
        const verb=a.tag?'tagged you at':a.e.kind==='want'?'saved':(a.e.checkin?'checked in at':'visited');
        return `<button class="act-row${a.at>since?' new':''}" ${a.tag && a.e.kind==='visit' && !S.myRatingOn(a.e.id) ? `data-rate-tag="${a.e.id}"` : ''} data-venue="${a.v.id}">${avatarHTML(a.u,40)}
          <span class="grow"><span class="act-text"><b>${esc(a.u.name||a.u.handle)}</b> ${verb} <b>${esc(a.v.name)}</b></span>
          <span class="act-sub">${a.tag && !S.myRatingOn(a.e.id) && a.e.kind==='visit' ? '<b class="act-cta">Add your rating</b> • ' : (a.tag?'You were there together • ':'')}${esc(z?z.label:APP.city)} • ${ago(a.e.createdAt)}${a.e.rating?` • ★ ${fmtRating(a.e.rating)}`:''}</span></span>${icon('chevron_right')}</button>`; }).join('')}</div>`
        : `<div class="empty">${icon('notifications_none')}<p class="muted">${crew?'Tags, plans and reactions from your crew show up here. Their new places are in the map’s Feed.':'Start a crew: their tags, plans and reactions will show up here.'}</p></div>`}`;
    body.querySelectorAll('[data-rate-tag]').forEach(r=>r.addEventListener('click', ev=>{ ev.stopImmediatePropagation(); back(); setTimeout(()=>go.rate(r.dataset.rateTag, ()=>paintBell()), 60); }));
    body.querySelectorAll('[data-venue]').forEach(r=>r.addEventListener('click', ()=>{ back(); setTimeout(()=>go.showOnMap(r.dataset.venue), 60); }));
    body.querySelectorAll('[data-drop]').forEach(r=>r.addEventListener('click', ()=>{ back(); setTimeout(()=>go.openDrop(r.dataset.drop), 120); }));
    body.querySelectorAll('[data-otd]').forEach(r=>r.addEventListener('click', ()=>{ const m=acts.find(a=>a.otd)?.otd; back(); if (m) setTimeout(()=>openMemory(m), 60); }));
    body.querySelectorAll('[data-event]').forEach(r=>r.addEventListener('click', ()=>{ back(); setTimeout(()=>eventSheet(r.dataset.event), 60); }));
  });
}
$('#btnBell').addEventListener('click', openActivity);
go.activity = openActivity;

/* ---------- peek card ---------- */
let peekId=null;
function showPeek(venueId){
  haptic('tick');
  sheet && sheet.go(0);   // the place card comes up over a lowered sheet
  const v=S.venue(venueId); if (!v) return;
  const sum=M.venueSummary(v, {...scope(), members:null});
  peekId=venueId;
  const z=MAP.zoneById(v.zone);
  const latest = sum.latest && S.user(sum.latest.userId);
  let tag='', by='';
  // shared with the crew: sea-teal with the crew icon (never colour alone)
  if (sum.state==='crew') tag = sum.rating>=4.5 ? `<span class="tag crew">${icon('group')}Crew favourite</span>` : `<span class="tag crew">${icon('group')}${sum.visitorIds.length} in crew</span>`;
  else if (sum.state==='visited') tag = `<span class="tag">Visited${sum.myVisitCount>1?` ${sum.myVisitCount}x`:''}</span>`;
  else if (sum.state==='private') tag = `<span class="tag dark">${icon('lock','',true)}Only me</span>`;
  else if (sum.state==='want') tag = '<span class="tag">To try</span>';
  else if (S.popularRank(v.id)) tag = `<span class="tag pop">${icon('auto_awesome')}Popular this month</span>`;
  else tag = '<span class="tag soft">Undiscovered</span>';
  if (latest) by = `<span class="hand">${sum.latest.kind==='want'?'Saved':'Added'} by ${esc(latest.id===S.me().id?'you':latest.name||latest.handle)} ${agoLong(sum.latest.createdAt)}</span>`;
  const q = sum.noteEntry;
  const qu = q && S.user(q.userId);
  const photos = S.photos({venueId});
  $('#peek').innerHTML = `
    <div class="sheet-handle"></div>
    <div class="peek-top">${tag}${by}</div>
    ${sum.rating?`<div class="peek-score">${fmtRating(sum.rating)}${icon('star','',true)}</div>`:''}
    <h2 style="padding-right:${sum.rating?'64px':'0'}">${esc(v.name)}</h2>
    <div class="addr">${icon('location_on')}${esc(z?z.label:APP.city)}${(v.categories||[]).length?` • ${esc(catById(v.categories[0])?.label||'')}`:''}</div>
    ${q?`<div class="peek-quote">${avatarHTML(qu,34)}<q>${esc(q.notes)}</q>${photos.length?`<button class="btn btn-soft btn-sm" data-pk="view">View (${photos.length})</button>`:''}</div>`
       : (photos.length?`<div class="peek-quote"><span class="grow muted">${plural(photos.length,'photo')} from the crew</span><button class="btn btn-soft btn-sm" data-pk="view">View</button></div>`:'')}
    <div class="peek-btns">
      <button class="btn btn-soft" data-pk="open">${icon('menu_book')}Details</button>
      <button class="btn btn-checkin" data-pk="log">${icon('where_to_vote')}Check in</button>
    </div>`;
  const p=$('#peek'); p.hidden=false; requestAnimationFrame(()=>p.classList.add('in'));
  MAP.setSelected(venueId);
}
// fly to a place, select it and show its peek card
go.showOnMap = (venueId)=>{
  const v=S.venue(venueId); if (!v) return;
  switchView('map');
  MAP.flyToWorld(MAP.placeWorld(v), 3.6);
  setTimeout(()=>showPeek(venueId), 350);
};
go.peek = showPeek;
function hidePeek(){ const p=$('#peek'); MAP.setSelected(null); if (p.hidden) return; p.classList.remove('in'); peekId=null; setTimeout(()=>{ if (!p.classList.contains('in')) p.hidden=true; }, 280); }
go.hidePeek = hidePeek;
$('#peek').addEventListener('click', e=>{
  const b=e.target.closest('[data-pk]');
  const id=peekId;
  if (!b){ if (e.target.closest('h2, .addr, .peek-top')) go.place(id, { from:'peek' }); return; }
  if (b.dataset.pk==='open') go.place(id, { from:'peek' });
  if (b.dataset.pk==='log') go.log({venueId:id});
  if (b.dataset.pk==='view'){ const ps=S.photos({venueId:id}); if (ps.length) go.viewer(ps.map(p=>p.id), 0); }
});
// swipe the peek up for the full place sheet, down to dismiss
(function(){
  const p=$('#peek'); let y0=null;
  p.addEventListener('pointerdown', e=>{ if (e.target.closest('button')) return; y0=e.clientY; });
  p.addEventListener('pointerup', e=>{ if (y0===null) return; const dy=e.clientY-y0; y0=null; if (dy<-40 && peekId) go.place(peekId, { from:'peek' }); else if (dy>50) hidePeek(); });
})();

/* ---------- cluster list ---------- */
function openClusterList(items){
  openSheet(body=>{
    body.innerHTML = `<div class="sheet-head"><div class="grow"><h2 class="h-md">${items.length} spots here</h2><span class="hand">Zoom in to split them up</span></div></div>
      <div class="stack">${items.map(i=>venueRowHTML(i.data)).join('')}</div>`;
    body.querySelectorAll('[data-venue]').forEach(r=>r.addEventListener('click', ()=>{ back(); setTimeout(()=>go.place(r.dataset.venue), 60); }));
  });
}
function venueRowHTML(sum){
  const v=sum.v, z=MAP.zoneById(v.zone);
  return `<button class="person-row" data-venue="${v.id}" style="text-align:left;width:100%">
    ${stampHTML(sum.state==='cluster'?'visited':sum.state, {cat:M.primaryCat(v), rating:0})}
    <span class="pr-main"><span class="pr-name trunc">${esc(v.name)}</span><span class="pr-sub">${esc(z?z.label:'')}${sum.visitorIds.length?` • ${plural(sum.visitorIds.length,'visitor')}`:''}</span></span>
    ${sum.rating?ratingPill(sum.rating):''}
  </button>`;
}
go.venueRowHTML = venueRowHTML;

/* ---------- area sheet (tap "Business Bay 3") ---------- */
function openArea(zoneId){
  const z=MAP.zoneById(zoneId); if (!z) return;
  const inZone = S.venues().filter(v=>v.zone===zoneId).map(v=>M.venueSummary(v, scope()));
  const lit = inZone.filter(s=>s.state!=='unlit' && M.passes(s, scope())).sort((a,b)=>PRIO[b.state]-PRIO[a.state] || b.rating-a.rating);
  const unlit = inZone.filter(s=>s.state==='unlit');
  openSheet(body=>{
    body.innerHTML = `<div class="sheet-head"><div class="grow"><span class="eyebrow">${scope().mode==='me'?'Your':'Crew'} places in</span><h2 class="h-lg">${esc(z.label)}</h2><span class="hand">${plural(lit.length,'spot')} stamped${unlit.length?`, ${unlit.length} undiscovered`:''}</span></div></div>
      <div class="stack">${lit.map(venueRowHTML).join('') || '<div class="empty"><span class="hand">Nobody’s been here yet</span></div>'}</div>
      ${unlit.length?`<div class="eyebrow mt24">Undiscovered nearby</div><div class="stack mt16">${unlit.slice(0,30).map(venueRowHTML).join('')}</div>`:''}
      <div class="sheet-foot btn-grid"><button class="btn btn-soft" id="aShow">${icon('map')}Show on map</button><button class="btn btn-gold" id="aAdd">${icon('add')}Log here</button></div>`;
    body.querySelectorAll('[data-venue]').forEach(r=>r.addEventListener('click', ()=>{ back(); setTimeout(()=>go.place(r.dataset.venue), 60); }));
    body.querySelector('#aShow').onclick=()=>{ back(); switchView('map'); const pts=lit.map(s=>MAP.placeWorld(s.v)); pts.length?MAP.fitPoints(pts,true):MAP.flyToWorld(MAP.placeWorld({id:'z',zone:zoneId})); };
    body.querySelector('#aAdd').onclick=()=>{ back(); go.log({zone:zoneId}); };
  });
}
go.area = openArea;

/* =========================================================
   FILTER SHEET (Me/Crew, members, categories, status, privacy)
   ========================================================= */
function openFilters(){
  const sc=scope();
  const draft = { mode:sc.mode, members:sc.members?new Set(sc.members):null, cats:sc.cats?new Set(sc.cats):null, meals:sc.meals?new Set(sc.meals):null, privacy:sc.privacy, status:{...sc.status} };
  const members=S.crewMembers();
  openSheet((body)=>{
    const paint=()=>{
      const n = M.mapModel({...draft}).filter(s=>s.state!=='unlit').length;
      body.innerHTML = `
      <div class="sheet-head"><span class="round-btn" style="width:44px;height:44px;box-shadow:none;background:var(--sc-high)">${icon('filter_list')}</span>
        <div class="grow"><h2 class="h-md">Filter the map</h2></div>
        <button class="btn btn-ghost btn-sm" data-f="clear">Clear all</button></div>
      <div class="eyebrow">1. View mode</div>
      <div class="seg seg-white mt8" data-f="mode"><button data-v="me" class="${draft.mode==='me'?'on':''}">${icon('person')}Me Mode</button><button data-v="crew" class="${draft.mode==='crew'?'on':''}">${icon('groups')}Crew View</button></div>
      ${members.length>1?`<div class="row between mt24"><span class="eyebrow">2. Members</span><span class="hand">${draft.mode==='crew'?`${members.length-1} friends in ${esc(APP.city)}`:'Applies in Crew view'}</span></div>
      <div class="chip-scroll mt8" data-f="members"><button class="person-chip${!draft.members?' on':''}" data-m="all">${icon('done_all')}All <em>${M.mapModel({...draft, mode:'crew', members:null}).filter(s=>s.state!=='unlit').length}</em></button>${members.map(u=>`<button class="person-chip${draft.members&&draft.members.has(u.id)?' on':''}" data-m="${u.id}">${avatarHTML(u,30)}${esc(u.id===S.me().id?'You':u.name||u.handle)}</button>`).join('')}</div>`:''}
      <div class="eyebrow mt24">${members.length>1?3:2}. Categories</div>
      <div class="chip-wrap mt16" data-f="cats" id="fCats">${(()=>{ const on=CATEGORIES.map(c=>c.id).filter(id=>!draft.cats||draft.cats.has(id)); return catPickerHTML(on, {open:body.dataset.catsOpen==='1', keep:CATEGORIES.map(c=>c.id).filter(id=>!on.includes(id))}); })()}</div>
      <div class="row between mt24"><span class="eyebrow">${members.length>1?4:3}. Meal</span><span class="hand">${draft.meals?'Tagged visits only':'Any time of day'}</span></div>
      <div class="chip-wrap mt16" data-f="meals">${MEALS.map(m=>`<button class="person-chip meal-chip${draft.meals&&draft.meals.has(m.id)?' on':''}" data-meal="${m.id}">${icon(m.icon)}${m.label}</button>`).join('')}</div>
      <div class="eyebrow mt24">${members.length>1?5:4}. Visit status</div>
      <div class="btn-grid mt16" data-f="status">
        <button class="radio-card${draft.status.been?' on':''}" data-s="been"><span class="rc-head">${icon('verified')}Been here<span class="grow"></span>${draft.status.been?icon('check_box','',true):icon('check_box_outline_blank')}</span><p style="margin-left:0">★★★★☆ <span class="hand">Rated</span></p></button>
        <button class="radio-card${draft.status.want?' on':''}" data-s="want"><span class="rc-head">${icon('bookmark')}Want to try<span class="grow"></span>${draft.status.want?icon('check_box','',true):icon('check_box_outline_blank')}</span><p style="margin-left:0"><span class="tag">To try ribbon</span></p></button>
      </div>
      <div class="eyebrow mt24">${members.length>1?6:5}. Privacy scope</div>
      <div class="opt-grid mt16" style="grid-template-columns:1fr 1fr 1fr" data-f="privacy">
        ${[['shared','Shared only','public'],['private','Private only','lock'],['all','All places','layers']].map(([v,l,ic])=>`<button class="opt-card${draft.privacy===v?' on':''}" data-p="${v}" style="flex-direction:column;justify-content:center;gap:var(--sp-2);padding:var(--sp-3) var(--sp-2);font-family:var(--f-mono);font-size:12px;text-align:center">${icon(ic)}${l}</button>`).join('')}
      </div>
      <div class="person-row mt24" style="box-shadow:none;background:var(--sc-low)">${icon('format_color_fill')}<span class="pr-main"><span class="pr-name">Colour explored areas</span><span class="pr-sub">Areas with ${draft.mode==='me'?'your':'crew'} places glow gold</span></span>${toggleHTML('fZones', prefs().zones, 'Colour explored areas')}</div>
      <div class="sheet-foot"><button class="btn btn-gold btn-block" data-f="apply">${icon('check_circle')}Apply filters (${plural(n,'place')})</button></div>`;
      bindCatPicker(body.querySelector('#fCats'), body);
    };
    paint();
    body.addEventListener('click', e=>{
      if (e.target.closest('#fZones')){ const on=!prefs().zones; setPref('zones', on); e.target.closest('#fZones').classList.toggle('on', on); rebuild(); return; }
      const t=e.target.closest('button'); if (!t) return;
      const f=t.closest('[data-f]')?.dataset.f || t.dataset.f;
      if (f==='clear'){ draft.members=null; draft.cats=null; draft.meals=null; draft.privacy='all'; draft.status={been:true,want:true}; }
      else if (f==='mode' && t.dataset.v){ draft.mode=t.dataset.v; }
      else if (f==='members'){ const id=t.dataset.m; if (id==='all') draft.members=null; else { draft.members=draft.members?new Set(draft.members):new Set(); draft.members.has(id)?draft.members.delete(id):draft.members.add(id); if (!draft.members.size) draft.members=null; } }
      else if (f==='cats' && t.dataset.cat){ const id=t.dataset.cat; const s=draft.cats?new Set(draft.cats):new Set(CATEGORIES.map(c=>c.id)); s.has(id)?s.delete(id):s.add(id); draft.cats = s.size===CATEGORIES.length?null:s; }
      else if (f==='meals' && t.dataset.meal){ const s=draft.meals?new Set(draft.meals):new Set(); s.has(t.dataset.meal)?s.delete(t.dataset.meal):s.add(t.dataset.meal); draft.meals=s.size?s:null; }
      else if (f==='status' && t.dataset.s){ draft.status[t.dataset.s]=!draft.status[t.dataset.s]; if (!draft.status.been && !draft.status.want) draft.status[t.dataset.s==='been'?'want':'been']=true; }
      else if (f==='privacy' && t.dataset.p){ draft.privacy=t.dataset.p; }
      else if (f==='apply'){ Object.assign(scope(), draft); saveScope(); back(); rebuild(); return; }
      else return;
      const st=body.scrollTop; paint(); body.scrollTop=st;
    });
  });
}
$('#btnFilter').addEventListener('click', openFilters);
go.filters = openFilters;

/* =========================================================
   LIST VIEW (feed)
   ========================================================= */
let listSort='recent', listCat=null;
// List shows the feed or the Places record (remembered on this phone)
const listTabHTML = tab => `<div class="seg" id="lTab" role="tablist" aria-label="List view"><button role="tab" data-tab-l="feed" aria-selected="${tab==='feed'}" class="${tab==='feed'?'on':''}">${icon('auto_stories')}Feed</button><button role="tab" data-tab-l="places" aria-selected="${tab==='places'}" class="${tab==='places'?'on':''}">${icon('storefront')}Places</button></div>`;
function bindListTab(el){ el.querySelector('#lTab').addEventListener('click', e=>{ const b=e.target.closest('[data-tab-l]'); if (!b) return; setPref('listTab', b.dataset.tabL); renderList(); el.scrollTop = 0; }); }
function renderList(){
  const el=$('#listView'); const sc=scope(); const crew=S.myCrew();
  if (prefs().listTab === 'places'){
    el.innerHTML = `<div class="list-inner">${listTabHTML('places')}<div class="mt16">${placesHTML()}</div></div>`;
    bindListTab(el); bindPlaces(el, renderList);
    el.querySelectorAll('[data-venue]').forEach(c=>c.addEventListener('click', ()=>go.place(c.dataset.venue)));
    return;
  }
  const meCount = M.mapModel({...sc, mode:'me', members:null}).filter(s=>s.state!=='unlit').length;
  const crewCount = M.mapModel({...sc, mode:'crew'}).filter(s=>s.state!=='unlit').length;
  let items = modelCache.filter(s=>s.state!=='unlit');
  const byCat={}; items.forEach(s=>(s.v.categories||[]).forEach(c=>byCat[c]=(byCat[c]||0)+1));
  if (listCat) items = items.filter(s=>(s.v.categories||[]).includes(listCat));
  const lastTs = s=>Math.max(0,...s.entries.map(e=>e.createdAt));
  if (listSort==='rating') items.sort((a,b)=>b.rating-a.rating);
  else if (listSort==='name') items.sort((a,b)=>a.v.name.localeCompare(b.v.name));
  else if (listSort==='visits') items.sort((a,b)=>b.visitCount-a.visitCount);
  else items.sort((a,b)=>lastTs(b)-lastTs(a));
  const cats = Object.keys(byCat).filter(c=>catById(c)).sort((a,b)=>byCat[b]-byCat[a]);   // a kind the app doesn't know gets no chip
  const hidden = sc.mode==='crew' ? 0 : M.mapModel({...sc, privacy:'all', cats:null, status:{been:true,want:true}}).filter(s=>s.state!=='unlit').length - meCount;
  const unlitCount = modelCache.filter(s=>s.state==='unlit').length;
  el.innerHTML = `<div class="list-inner">${listTabHTML('feed')}
    <div class="ms-mode mt16"><div class="seg" id="lMode"><button data-v="me" class="${sc.mode==='me'?'on':''}">Me <em>${meCount}</em></button><button data-v="crew" class="${sc.mode==='crew'?'on':''}">Crew <em>${crewCount}</em></button></div>
      <button class="sq-btn${isFiltered()?' filtered':''}" id="lFilter" aria-label="Filters">${icon('tune')}</button></div>
    <div class="chip-scroll mt16" id="lCats">
      <button class="person-chip${!listCat?' on':''}" data-c="" style="padding-left:var(--sp-3)">All <em>${modelCache.filter(s=>s.state!=='unlit').length}</em></button>
      ${cats.map(c=>`<button class="person-chip${listCat===c?' on':''}" data-c="${c}" style="padding-left:var(--sp-2)"><span style="width:26px;height:26px;display:flex">${iconSvg(c, catById(c).color)}</span>${esc(catById(c).label)} <em>${byCat[c]}</em></button>`).join('')}
    </div>
    ${popularRowHTML()}
    <div class="feed-head"><span class="hand">${sc.mode==='crew' && crew ? `${esc(crew.name)} shared feed` : 'Your scrapbook'}</span>
      <select class="sort-sel" id="lSort" aria-label="Sort">${[['recent','Recent visits'],['rating','Top rated'],['visits','Most visited'],['name','A–Z']].map(([v,l])=>`<option value="${v}"${listSort===v?' selected':''}>${l}</option>`).join('')}</select></div>
    ${items.map(feedCardHTML).join('') || `<div class="empty">${stampHTML('unlit',{cat:'coffee', big:true})}<h3 class="h-md">No stamps yet</h3><p class="muted">Pin your first place with the + button. It lands on your map as a stamp.</p></div>`}
    ${items.length?`<div class="feed-end"><span class="tag soft">${icon('local_activity')}End of scrapbook page</span><span class="hand">${hidden>0?`${plural(hidden,'more entry','more entries')} hidden by your filters`:`${unlitCount} undiscovered spots still on the map`}</span></div>`:''}
  </div>`;
  el.querySelector('#lFilter').onclick=openFilters; bindListTab(el); bindPopularRow(el);
  el.querySelector('#lMode').addEventListener('click', e=>{ const b=e.target.closest('button'); if (!b) return; scope().mode=b.dataset.v; scope().members=null; saveScope(); rebuild(); });
  el.querySelector('#lCats').addEventListener('click', e=>{ const b=e.target.closest('[data-c]'); if (!b) return; listCat=b.dataset.c||null; renderList(); });
  el.querySelector('#lSort').onchange=e=>{ listSort=e.target.value; renderList(); };
  el.querySelectorAll('[data-venue]').forEach(c=>c.addEventListener('click', ()=>go.place(c.dataset.venue)));
}
function feedCardHTML(sum){
  const v=sum.v, cat=catById(M.primaryCat(v)), z=MAP.zoneById(v.zone);
  const ph = S.photos({venueId:v.id}).filter(p=>scope().mode==='crew' || p.userId===S.me().id)[0];
  const want = sum.state==='want';
  const priv = sum.state==='private' || (sum.hasPrivate && !sum.others.length);
  let quote='';
  if (sum.noteEntry){
    const u=S.user(sum.noteEntry.userId);
    quote = `<div class="fc-quote"><span class="hand">${u.id===S.me().id?'':esc(u.name||u.handle)+': '}“${esc(sum.noteEntry.notes)}”</span>${sum.visitorIds.length?avatarStack(sum.visitorIds.map(S.user).filter(Boolean),24,3):''}</div>`;
  } else if (want){
    const ws=sum.wantIds.map(S.user).filter(Boolean);
    const names = ws.map(u=>u.id===S.me().id?'you':u.name||u.handle);
    quote = `<div class="fc-quote">${icon('favorite')}<span class="grow">Saved by ${esc(names.slice(0,2).join(' & '))}${names.length>2?` +${names.length-2}`:''}</span>${avatarStack(ws,24,3)}</div>`;
  }
  return `<button class="feed-card${priv?' private':''}" data-venue="${v.id}">
    <span class="fc-thumb">${ph?`<img src="${esc(S.photoURL(ph))}" alt="" loading="lazy">`:iconSvg(cat.id, cat.color)}${priv?`<span class="fc-lock">${icon('lock','',true)}</span>`:(sum.rating?ratingPill(sum.rating):'')}</span>
    <span class="fc-main">
      <span class="fc-cat">${iconSvg(cat.id, cat.color)}${esc(cat.label)}${priv?` <span class="tag soft" style="margin-left:var(--sp-1)">${icon('lock')}Private</span>`:''}</span>
      <span class="fc-name trunc" style="display:block;padding-right:var(--sp-3)">${esc(v.name)}</span>
      <span class="fc-loc">${icon('location_on')}${esc(z?z.label:APP.city)}</span>
      ${quote}
    </span>
    ${want?'<span class="fc-ribbon">TO TRY</span>':`<span class="fc-chev">${icon('chevron_right')}</span>`}
  </button>`;
}

/* =========================================================
   NAV
   ========================================================= */
// the tab bar shows which tab you're in, on every page but full-screen flows
function navOn(t){ $$('#nav [data-tab]').forEach(b=>{ const on=b.dataset.tab===t; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current'); }); }
function switchView(v){
  state.view=v;
  navOn(v);
  $('#mapView').classList.add('active');
  MAP.resize();
  hidePeek();
}
go.switchView = switchView;
// Tabs work as on iPhone: switching is instant and starts from that tab's own page;
// tapping the tab you're already in goes back to its top. Crew and Shelf are pages of
// their own (tab roots); the Map (with its sheet) is the view underneath everything.
const tabRoot = { crew:go.crew, shelf:go.shelf, you:()=>go.profile(null, { tab:'you' }) };
function toTab(t){
  const root=rootLayer();
  if (root && root.tab===t){
    if (topLayer()===root) root.el.scrollTo({top:0, behavior:'smooth'}); else popTo(1, null, true);
    return;
  }
  closeAll(()=>{
    if (tabRoot[t]) tabRoot[t](); else if (state.view!==t) switchView(t);
    navOn(t);
  }, true);
}
// pages stop at the top of the tab bar (styles.css reads --nav-h)
const navEl=$('#nav'), setNavH=()=>document.documentElement.style.setProperty('--nav-h', navEl.offsetHeight+'px');
setNavH(); if (window.ResizeObserver) new ResizeObserver(setNavH).observe(navEl); else addEventListener('resize', setNavH);
go.crew = ()=>toTab('crew');
go.shelf = ()=>toTab('shelf');
go.tab = toTab;
// a tab's page closed some other way (Android back): the bar follows
window.addEventListener('koko:tabclosed', ()=>{ const r=rootLayer(); navOn(r && r.tab || state.view); });
$('#nav').addEventListener('click', e=>{
  const b=e.target.closest('button'); if (!b) return;
  haptic(b.id==='navLog' ? 'tap' : 'tick');
  // + is Check in: adding from a link and the Inbox are on its first step
  if (b.id==='navLog') return go.quickCheckin ? go.quickCheckin() : go.log({});
  if (b.dataset.tab) toTab(b.dataset.tab);
});

// back online with shares waiting: a nudge
window.addEventListener('online', ()=>{ const n = S.me() ? S.inbox().length : 0; if (n) toast(`Back online. ${plural(n,'share')} waiting in your Inbox`, 'Open', ()=>go.inbox(), 6000); });

/* map controls */
mountMapSearch($('#mapSearch'));
$('#btnFit').onclick=()=>{ const pts=modelCache.filter(s=>s.state!=='unlit').map(s=>MAP.placeWorld(s.v)); pts.length?MAP.fitPoints(pts,true):MAP.fitCity(true); };
$('#btnLocate').onclick=()=>MAP.startTracking(true);



/* =========================================================
   BOOT
   ========================================================= */
async function boot(){
  if (new URLSearchParams(location.search).has('still')) document.documentElement.classList.add('still');
  onTheme(t=>{ MAP.setTheme(t); tickShow(); });
  MAP.setCars(prefs().cars);
  MAP.setTheme(applyTheme());
  setInterval(tickShow, 1000);
  document.addEventListener('visibilitychange', ()=>{ if (!document.hidden) tickShow(); });
  applyBrand();
  // a preview build (staging) says so, and whether it's on real data, so it's never mistaken for the live app
  if (ENV === 'preview'){ const r = document.createElement('div'); r.className = 'env-ribbon'; r.setAttribute('role', 'status');
    r.textContent = APP.stagingSupabase ? 'Preview build · test data' : 'Preview build · real data'; document.body.appendChild(r); }
  await S.init();
  S.onChange(what=>{ if (what==='quota') toast('Storage is full on this phone. Export a backup and remove some photos.'); if (what==='sync-error') toast('One change couldn’t be saved to your account, so it was undone.'); scheduleRebuild(); paintProfileButtons(); });
  MAP.initMap({
    wrap:$('#mapWrap'), canvas:$('#mapCanvas'), overlay:$('#mapOverlay'),
    renderStamp,
    initialPoints:()=>modelCache.filter(s=>s.state!=='unlit').map(s=>MAP.placeWorld(s.v)),
    onStampTap:(item)=>showPeek(item.id),
    onClusterList:(items)=>openClusterList(items),
    onAreaTap:(z)=>openArea(z),
    onMeTap:()=>go.editAvatar(),
    onEmptyTap:()=>hidePeek(),
    onLandmarkTap:(lm)=>{ hidePeek(); openLandmark(lm.id); },
    onDragStart:()=>{ hidePeek(); sheet && sheet.stop==='half' && sheet.go(0); },
    onLocation:(st)=>{
      const b=$('#btnLocate');
      b.classList.toggle('busy', st==='busy'); b.classList.toggle('on', st==='on');
      if (st==='outside') toast("You're outside the map. Come back to Dubai!");
      if (st==='denied') toast('Location permission is off for this site.');
      if (st==='error') toast("Couldn't get your location.");
    },
  });
  MAP.whenReady(()=>{ $('#mapLoading').classList.add('done'); });
  sheet = mountSheet({ host:$('#mapView'), list:$('#listView'), peekTo:()=>$('#lTab') }); renderList(); sheet.go(0, false);
  paintYou = mountNavB({ nav:$('#nav') }); paintProfileButtons();
  // the map frames pins in the strip between the search bar and the sheet's peek
  const insets=()=>{ const r=$('#mapView').getBoundingClientRect(); MAP.setInsets(Math.round($('.map-top').getBoundingClientRect().bottom - r.top), sheet.peek); };
  insets(); if (window.ResizeObserver) new ResizeObserver(insets).observe($('#mapView'));
  paintMe();
  const join = new URLSearchParams(location.search).get('join');
  if (join){ state.pendingJoin = join.toUpperCase(); history.replaceState(null,'',location.pathname); }
  state.pendingPlace = takeSharedPlace();
  state.sharesRead = readIncoming();          // something shared to Koko from the phone's Share menu
  registerSW();
  loadPopular();
  document.addEventListener('visibilitychange', ()=>{ if (!document.hidden) loadPopular(); });
  if (!S.isOnboarded()){ go.onboarding(); noteWaitingShare(); }
  else {
    rebuild(); primeBadges(); scheduleReminders();
    // the first-visit invite that couldn't show earlier (you were busy): now, on the map
    if (S.flag('inviteDue') && !S.flag('inviteShown')) setTimeout(()=>go.inviteNudge && go.inviteNudge(), 2500);
    if (state.pendingJoin) go.inviteLanding(state.pendingJoin);
    else if (state.pendingPlace){ const p=state.pendingPlace; state.pendingPlace=null; MAP.whenReady(()=>openSharedPlace(p)); }
    else openWaitingShare(()=>MAP.whenReady(maybeStartTour));
  }
}
/* Burj Khalifa light shows (schedule in shows.js), recomputed from the clock every second */
function tickShow(){ MAP.setShow(prefs().shows ? showState(now()) : null); }
go.tickShow = tickShow;
go.closeAll = closeAll;
// you on the map, and your favourite critter walking beside you (like a companion in an old Game Boy game)
function paintMe(){ const me=S.me(); if (me) MAP.setMeSprite(spriteSvg({...DEFAULT_AVATAR, ...(me.avatar&&me.avatar.pixel||{})}, 3) + followerHTML(me.id)); }
go.paintMe = paintMe;
go.afterOnboarding = ()=>{
  paintMe(); rebuild();
  MAP.whenReady(()=>{
    MAP.fitCity(false);
    // open on your first stamp if you have one; otherwise fit whatever is lit (or the whole city)
    const me=S.me(), first=me && S.entries({userId:me.id, kind:'visit'}).map(e=>({e, v:S.venue(e.venueId)})).filter(x=>x.v)
      .sort((a,b)=>String(a.e.date||'').localeCompare(String(b.e.date||'')) || (a.e.createdAt||0)-(b.e.createdAt||0))[0];
    if (first) return MAP.flyToWorld(MAP.placeWorld(first.v));
    const pts=modelCache.filter(s=>s.state!=='unlit').map(s=>MAP.placeWorld(s.v)); if (pts.length) MAP.fitPoints(pts,false);
  });
  primeBadges(); scheduleReminders();
  if (state.pendingJoin){ const code=state.pendingJoin; state.pendingJoin=null; go.inviteLanding(code); }
  else if (state.pendingPlace){ const p=state.pendingPlace; state.pendingPlace=null; MAP.whenReady(()=>openSharedPlace(p)); }
  else openWaitingShare(()=>MAP.whenReady(maybeStartTour));
};
// a share waiting on this phone opens in "Add from link" (once you're signed in); otherwise carry on
async function openWaitingShare(otherwise){
  await state.sharesRead;
  // the newest opens now; any others shared meanwhile go to the Inbox
  const all = await takeAllShares();
  const item = all.pop() || null;
  all.forEach(s=>S.addToInbox({ sourceUrl:s.url||null, text:s.text, title:s.title }));
  if (all.length) setTimeout(()=>toast(`${plural(all.length,'more share')} saved to your Inbox`, 'Open', ()=>go.inbox()), item ? 2500 : 0);
  if (!item) return otherwise && otherwise();
  const prefill = shareText(item);
  if (prefill) go.shareAdd(prefill, item); else otherwise && otherwise();
}
// signed out: say the share is safe and will open after signing in
async function noteWaitingShare(){
  await state.sharesRead;
  if (!(await pendingShares()).length) return;
  const welcome = document.querySelector('#screens > .screen');
  if (!welcome || welcome.querySelector('.share-waiting')) return;
  const n = document.createElement('div'); n.className = 'note share-waiting';
  n.innerHTML = `${icon('bookmark_added')}<span><b>Your shared place is saved.</b> Sign in and it'll open, ready to add.</span>`;
  (welcome.querySelector('.screen-body') || welcome).prepend(n);
}
boot();
