// Scrapbooks: the shelf, cover customiser, the open book (turned page by page, or as a list: by date or by place),
// page editor, book filters, photo viewer. Every visit is a page (pages.js, drawn on paper by paper.js); photos are
// added while logging the visit, so "add photos" anywhere opens the log flow with them picked.
import { BADGES, badgeStatus, stickerHTML } from './badges.js';
import { postageHTML, rateScope, placeRatingFor, venueOfPage, peopleOf, coverHTML as paperCover, coverLook, PAPERS, hydrateSpreadMap } from './paper.js';
import { mountBook, barHTML, preloadBook } from './bookview.js';
import { moments, reduceMotion, buzz } from './feel.js';
import { decorate } from './decorate.js';
import { shareSheet } from './sharesheet.js';
import { decoLayerHTML } from './deco.js';
import { APP } from './config.js';
import * as S from './store.js';
import * as M from './model.js';
import * as MAP from './map.js';
import * as P from './pages.js';
import { CATEGORIES, MEALS, catById, iconSvg, esc, fmtDate, fmtDay, monthKey, fmtMonth, todayISO, plural, tilt } from './data.js';
import { avatarHTML, avatarStack } from './avatar.js';
import { $, icon, toast, openScreen, openSheet, back, closeAll, topbar, polaroidHTML, share, compressImage, toggleHTML, bindToggle, seg, bindSeg, whoText, haptic } from './ui.js';
import { reactionsHTML } from './safety.js';
import { go, state } from './go.js';
import * as RT from './ratings.js';
import { ratersRowHTML, overallHTML, ratersSheet, rateSheet } from './rate.js';
import { readPhotoMeta, groupPhotos, suggestPlace } from './photometa.js';

const TINTS = ['#e5a93c','#8B5A2B','#486636','#3b2717','#f2cfb4','#fdae7e'];
const TEXTURES = [['leather','Leather','layers'],['cloth','Cloth Loom','grid_4x4'],['paperback','Paperback','menu_book']];
const ROMAN = n=>{ const m=[[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],[50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']]; let s=''; for (const [v,r] of m) while(n>=v){ s+=r; n-=v; } return s; };
const zoneLabel = id=>MAP.zoneById(id)?.label || APP.city;
const BATCH = 6;          // pages added to the feed at a time

/* ---------- what a book holds ---------- */
// its pages (an album's own filter applies, plus any filter from the filter sheet)
function pagesOf(b, f){ return P.bookPages(b, S.pagesWorld(), { ...(b.filter||{}), ...(f||{}) }); }
// the photos on its pages
function bookPhotos(b, f){ return pagesOf(b, f).flatMap(p=>p.photos); }
// pages as plain records, for the filter sheet's counts and choices
function pageRecs(b, f){ return pagesOf(b, f).map(p=>({ id:p.id, date:p.date, venueId:p.entry?p.entry.venueId:p.venueId, entryId:p.entry?p.entry.id:null, userId:p.entry?p.entry.userId:S.me().id, private:p.entry?!!p.entry.private:true })); }
function filterCount(f){ return f ? ['months','cats','venues','members','tagged'].reduce((n,k)=>n+((f[k]||[]).length?1:0),0) + (f.privacy&&f.privacy!=='all'?1:0) : 0; }

/* =========================================================
   SHELF
   ========================================================= */
// The Scrapbook tab: this month first (your crew's book, else your journal), filling up as you go; "on this day" when
// there is one; then your books, one per crew and your journal. Search is the header's magnifier (it searches every
// book). Older books (Tagged, a book per kind of place, albums) are behind the header's ⋮, still readable.
const daysLeftInMonth = ()=>{ const d = new Date(), end = new Date(d.getFullYear(), d.getMonth() + 1, 0); return end.getDate() - d.getDate(); };
// the book a visit's page lives in: a crew book you're in, else your journal
const bookFor = e=>S.bookOfEntry(e);
function shelf(){
  openScreen(el=>{
    el.innerHTML = topbar({title:'Scrapbook', back:false, actions:`<button class="icon-btn" id="bkSearch" aria-label="Search your scrapbooks">${icon('search')}</button><button class="icon-btn" id="shMore" aria-label="More">${icon('more_vert')}</button>`}) + `<div class="screen-body">
        <div id="shDyn"></div>
      </div>`;
    const dyn = el.querySelector('#shDyn');
    el.querySelector('#shMore').onclick = ()=>olderBooks();
    preloadBook();
    const paint=()=>{
      const sh = S.shelf(); if (!sh) return;
      const w = S.pagesWorld(), crew = S.myCrew();
      const main = (crew && sh.crews.find(b=>b.crewId===crew.id)) || sh.everything;
      const mk = monthKey(todayISO());
      const monthPgs = pagesOf(main).filter(p=>p.entry && monthKey(p.date)===mk);
      const ago = P.yearAgo(todayISO(), w);
      const books = [...sh.crews, sh.everything];
      // nothing logged yet: a made-up month to show what's coming, and one thing to do
      const first = books.every(b=>!pagesOf(b).length);
      dyn.innerHTML = first ? sampleMonthHTML(mk) + (sh.crews.length ? '' : noCrewHTML()) : `
        ${thisMonthHTML(main, monthPgs, mk)}
        ${ago ? yearAgoHTML(ago, bookFor(ago)) : ''}
        <h2 class="shelf-h mt24">${icon('auto_stories')}Your books</h2>
        <div class="shelf-books mt8">${books.map(b=>bookCardHTML(b, pagesOf(b), b.kind==='crew' ? (S.myCrews().find(c=>c.id===b.crewId)?.name || coverLook(b).title) : 'Your journal')).join('')}</div>
        ${sh.crews.length ? '' : noCrewHTML()}`;
      const fs = dyn.querySelector('#tmFirst'); if (fs) fs.onclick = ()=>go.quickCheckin ? go.quickCheckin() : go.log({});
      tapeInNew(dyn, first);
      dyn.querySelectorAll('[data-book]').forEach(x=>x.onclick=()=>openBook(x.dataset.book));
      dyn.querySelectorAll('[data-spread]').forEach(x=>x.onclick=()=>openBook(x.dataset.inbook, { pageId:x.dataset.spread }));
      const tm = dyn.querySelector('[data-month-book]');
      if (tm) tm.onclick = e=>{ if (e.target.closest('[data-tm-add]')) return go.quickCheckin ? go.quickCheckin() : go.log({}); openBook(tm.dataset.monthBook, { month:tm.dataset.month }); };
      const nc = dyn.querySelector('#shNoCrew'); if (nc) nc.onclick = ()=>go.crew();
      const cv = dyn.querySelector('.tm-map canvas'); if (cv) hydrateSpreadMap(cv);
    };
    paint(); el._repaint=paint;
    const off=S.onChange(()=>{ if (el.isConnected) paint(); else off(); });
  }, { tab:'shelf', instant:true });
}
const noCrewHTML = ()=>`<button class="shelf-book ghost wide mt16" id="shNoCrew"><span class="sb-ghost">${icon('group_add')}</span><b>Start a crew</b><span class="sb-meta">Your crew's visits fill a book of their own, month by month</span></button>`;
// the first run: a made-up month (sample photos, real places), clearly labelled, and one button
const SAMPLE = ['demo/d05.jpg', 'demo/d14.jpg', 'demo/d21.jpg', 'demo/d09.jpg'];
function sampleMonthHTML(mk){
  const month = fmtMonth(mk).split(' ')[0], places = S.venues().filter(v=>v.zone).slice(0, 5).map(v=>v.id);
  return `<div class="tm-head mt8"><span class="eyebrow">How your first month could look</span></div>
    <div class="tm-spread tm-sample mt8" aria-label="A made-up example of a month in your scrapbook">
      <span class="tm-pg tm-l"><span class="tm-month">${esc(month)}</span><span class="tm-how">6 visits • 5 places • with your crew</span>
        ${places.length ? `<span class="tm-map"><canvas data-map-venues="${esc(places.join(','))}"></canvas><span class="kb-pins"></span></span>` : ''}
        <span class="tm-note">“Karak after the beach, again”</span></span>
      <span class="tm-pg tm-r">${SAMPLE.map((src, i)=>`<span class="tm-pol tm-p${i}"><img src="${esc(src)}" alt="" loading="lazy"></span>`).join('')}
        <span class="tm-tag">Example</span></span>
    </div>
    <p class="muted small mt8 center">Every place you check in becomes a page, taped into this month.</p>
    <button class="btn btn-gold btn-block mt16" id="tmFirst">${icon('add_location_alt')}Check in somewhere</button>`;
}
// a page that landed since you last looked tapes itself into this month (once; remembered on this phone)
const TM_SEEN = 'koko-tm-seen';
function tapeInNew(dyn, sample){
  // only while you can see it: not under a sheet, another screen or the taped-in moment (it waits till you're back)
  const scr = dyn.closest('.screen'), top = [...document.querySelectorAll('#screens .screen.in')].pop();
  clearTimeout(dyn._tw);
  if (!dyn.isConnected) return;
  if (scr !== top || document.hidden || document.querySelector('.sheet.in, .tapein')){ dyn._tw = setTimeout(()=>tapeInNew(dyn, sample), 500); return; }
  const items = [...dyn.querySelectorAll('.tm-spread:not(.tm-sample) [data-tm-entry]')], ids = items.map(x=>x.dataset.tmEntry);
  let seen = null; try{ seen = JSON.parse(localStorage.getItem(TM_SEEN)); }catch(_){}
  if (sample){ try{ localStorage.setItem(TM_SEEN, '[]'); }catch(_){} return; }
  if (Array.isArray(seen)) items.filter(x=>!seen.includes(x.dataset.tmEntry)).forEach((x, i)=>{ x.classList.add('tm-new', 'tm-d'+Math.min(i, 3)); if (!i) setTimeout(()=>moments.tape(), 450); });
  try{ localStorage.setItem(TM_SEEN, JSON.stringify([...new Set([...(seen||[]), ...ids])].slice(-200))); }catch(_){}
}
// this month, as an open spread: its name, how it's going and who's been on the left; its newest pages taped on the
// right (a photo each, or a little drawn card of the place's kind)
function thisMonthHTML(b, pgs, mk){
  const crew = b.kind==='crew' && S.myCrews().find(c=>c.id===b.crewId);
  const name = crew ? crew.name : 'Your journal';
  const newest = pgs.slice().sort((a, c)=>(c.date||'').localeCompare(a.date||'') || (c.entry.createdAt||0)-(a.entry.createdAt||0)).slice(0, 4);
  const places = [...new Set(pgs.map(p=>p.entry.venueId))];
  const people = [...new Set(pgs.flatMap(p=>[p.entry.userId, ...(p.entry.taggedIds||[])]))].map(S.user).filter(Boolean);
  const month = fmtMonth(mk).split(' ')[0], left = daysLeftInMonth();
  const how = pgs.length ? `${plural(pgs.length,'visit')} • ${plural(places.length,'place')}` : 'Nothing yet';
  return `<div class="tm-head mt8"><span class="eyebrow">This month • ${esc(name)}</span></div>
    <div class="tm-spread mt8" data-month-book="${esc(b.id)}" data-month="${esc(mk)}" role="button" tabindex="0" aria-label="Open ${esc(month)} in ${esc(name)}">
      <span class="tm-pg tm-l"><span class="tm-month">${esc(month)}</span><span class="tm-how">${how} • ${left ? plural(left,'day')+' to go' : 'last day'}</span>
        ${places.length ? `<span class="tm-map"><canvas data-map-venues="${esc(places.slice(0, 8).join(','))}"></canvas><span class="kb-pins"></span></span>` : ''}
        ${people.length ? `<span class="tm-faces">${avatarStack(people, 26, 6)}</span>` : ''}</span>
      <span class="tm-pg tm-r">${newest.length ? newest.map((p, i)=>{ const ph = p.photos[0], v = S.venue(p.entry.venueId), c = catById(v ? M.primaryCat(v) : 'coffee') || CATEGORIES[0];
          return `<span class="tm-pol tm-p${i}${ph ? '' : ' tm-drawn'}" data-tm-entry="${esc(p.entry.id)}">${ph ? `<img src="${esc(S.photoURL(ph))}" alt="" loading="lazy">` : `<span class="tm-ico">${iconSvg(c.id, c.color)}</span>`}</span>`; }).join('')
        : `<span class="tm-empty">${icon('photo_camera')}<b>${pgs.length ? 'No photos yet' : 'This month’s first page'}</b><button class="btn btn-gold btn-sm" data-tm-add="1">Check in</button></span>`}
        <span class="tm-live"><i></i>Live</span></span>
    </div>`;
}
// older books, still readable: Tagged, a book per kind of place, your albums
function olderBooks(){
  const sh = S.shelf(); if (!sh) return;
  const w = S.pagesWorld(), me = S.me();
  const kinds = P.kindCounts(me.id, w).filter(k=>catById(k.cat));
  openSheet(body=>{
    const row = (id, ic, name, sub)=>`<button class="person-row" data-old="${esc(id)}">${icon(ic)}<span class="pr-main"><span class="pr-name">${esc(name)}</span><span class="pr-sub">${esc(sub)}</span></span>${icon('chevron_right')}</button>`;
    body.innerHTML = `<div class="sheet-head"><div class="grow"><h2 class="h-md">More books</h2><p class="muted small">Your scrapbook is a book per crew and your journal now. These older ways in still work.</p></div></div>
      <div class="stack mt16">
        ${sh.tagged ? row(sh.tagged.id, 'sell', 'Tagged', 'Visits friends tagged you on (also in your journal)') : ''}
        ${kinds.map(k=>row(S.kindBook(k.cat).id, 'category', catById(k.cat).label, plural(k.pages, 'page'))).join('')}
        ${sh.albums.map(b=>row(b.id, 'collections_bookmark', coverLook(b).title || 'Album', plural(pagesOf(b).length, 'page'))).join('')}
        <button class="person-row" data-old-import="1">${icon('upload_file')}<span class="pr-main"><span class="pr-name">Add past visits from your photos</span><span class="pr-sub">Import Roll</span></span>${icon('chevron_right')}</button>
      </div>`;
    body.querySelectorAll('[data-old]').forEach(x=>x.onclick=()=>{ back(); setTimeout(()=>openBook(x.dataset.old), 260); });
    body.querySelector('[data-old-import]').onclick=()=>{ addPhotos({}); back(); };   // the picker opens from the tap itself
  });
}
// a book on the shelf: its cover, its name, how many pages and the date of the newest
const shortDate = d => d ? fmtDate(d, { day:'numeric', month:'short' }) : '';
function bookCardHTML(b, pages, label, big){
  const st = P.bookStats(pages);
  return `<button class="shelf-book${big?' big':''}" data-book="${esc(b.id)}" aria-label="${esc(label)}: ${plural(st.pages,'page')}${st.latest?`, newest ${esc(shortDate(st.latest))}`:''}">
    <span class="sb-cover"><span class="sb-cover-in">${coverHTML(b, st.pages)}</span></span>
    <b>${esc(label)}</b><span class="sb-meta">${plural(st.pages,'page')}${st.latest?` • ${esc(shortDate(st.latest))}`:''}</span></button>`;
}
// "A year ago today": the page waits at the top of the shelf
function yearAgoHTML(e, everything){
  const v = S.venue(e.venueId), ph = S.photos({ entryId:e.id })[0], years = +todayISO().slice(0,4) - +e.date.slice(0,4);
  return `<button class="year-ago mt16" data-spread="${esc(P.pageId(everything.id, e.id))}" data-inbook="${esc(everything.id)}">
    <span class="ya-img">${ph ? `<img src="${esc(S.photoURL(ph))}" alt="" loading="lazy">` : postageHTML(v ? M.primaryCat(v) : 'coffee', e.date, 54)}</span>
    <span class="grow"><span class="eyebrow">${years === 1 ? 'A year ago today' : `${years} years ago today`}</span><b class="trunc">${esc(v?.name || 'A day out')}</b><span class="hand">${esc(fmtDate(e.date, { day:'numeric', month:'long', year:'numeric' }))}</span></span>${icon('chevron_right')}</button>`;
}
function describeFilter(f){
  f=f||{}; const bits=[];
  if (f.cats&&f.cats.length) bits.push(f.cats.map(c=>catById(c)?.label).join(', '));
  if (f.months&&f.months.length) bits.push(f.months.map(fmtMonth).join(', '));
  if (f.venues&&f.venues.length) bits.push(plural(f.venues.length,'place'));
  return bits.join(' • ') || 'Every page';
}
go.shelf = shelf;

/* =========================================================
   COVER CUSTOMISER
   ========================================================= */
// the closed book (paper.js draws it; the book view uses the same one as its hard cover)
function coverHTML(b, count){ return paperCover(b, count, bookPhotos(b)); }
function coverScreen(bookId){
  const b0=S.book(bookId); if (!b0) return;
  const look=coverLook(b0);
  const d={title:look.title, byline:b0.byline||'', texture:b0.texture, tint:look.tint, pin:look.pin, paper:b0.paper||'plain'};
  openScreen(el=>{
    const paint=()=>{
      const b={...b0, ...d};
      const count=pagesOf(b0).length;
      el.innerHTML = topbar({title:'Cover', actions:`<button class="icon-btn" id="cvOpen" aria-label="Open book">${icon('menu_book')}</button>`, profile:true}) + `<div class="screen-body">
        <div class="row between mt8"><span class="tag rust">${icon('menu_book')}Closed book preview</span><button class="btn btn-dark btn-sm" id="cvSave" style="border-radius:999px">${icon('check')}Save Cover</button></div>
        <div class="card-peach mt16" style="padding:var(--sp-3) var(--sp-3) var(--sp-3)"><button id="cvTap" style="display:block;width:100%">${coverHTML(b, count)}</button><p class="center hand mt16">☝ Tap book cover to open spread 📖</p></div>
        <div class="panel mt16"><div class="panel-head">${icon('texture')}<h3>Material Texture</h3><span class="eyebrow" style="color:var(--rust)">${esc(TEXTURES.find(t=>t[0]===d.texture)[1])}</span></div>
          <div class="tex-grid">${TEXTURES.map(([v,l,ic])=>`<button class="tex${d.texture===v?' on':''}" data-tex="${v}"><span class="t-ico">${icon(ic)}</span>${l}</button>`).join('')}</div></div>
        <div class="panel mt16"><div class="panel-head">${icon('description')}<h3>Paper</h3><span class="eyebrow" style="color:var(--rust)">${esc(PAPERS.find(x=>x[0]===d.paper)[1])}</span></div>
          <div class="tex-grid paper-grid">${PAPERS.map(([v,l])=>`<button class="tex${d.paper===v?' on':''}" data-paper="${v}" aria-pressed="${d.paper===v}"><span class="t-ico paper-swatch paper-${v}"></span>${l}</button>`).join('')}</div></div>
        <div class="panel mt16"><div class="panel-head">${icon('palette')}<h3>Cover Tint Palette</h3></div>
          <div class="row" style="justify-content:space-between">${TINTS.map(c=>`<button class="sw${d.tint===c?' on':''}" data-tint="${c}" style="background:${c};flex:0 1 50px;height:auto;aspect-ratio:1;min-width:var(--tap)" aria-label="Tint"></button>`).join('')}</div></div>
        <div class="panel mt16"><div class="panel-head"><span class="ms">title</span><h3>Title &amp; Spine Tagline</h3></div>
          <label class="row" style="background:var(--card);border-radius:12px;padding:0 var(--sp-3);height:56px"><input id="cvT" maxlength="36" value="${esc(d.title)}" style="flex:1;border:0;outline:0;font-family:var(--f-head);font-weight:800;font-size:19px;min-width:0"><span class="eyebrow">Title</span></label>
          <label class="row mt8" style="background:var(--card);border-radius:12px;padding:0 var(--sp-3);height:50px"><input id="cvB" maxlength="50" value="${esc(d.byline)}" placeholder="Picked by @${esc(S.me().handle)}" style="flex:1;border:0;outline:0;font-size:15px;min-width:0"><span class="eyebrow">Byline</span></label></div>
        <div class="panel mt16"><div class="panel-head">${icon('verified')}<h3>Cover Enamel Pin</h3><span class="mono muted" style="font-size:11px">Tap to pin</span></div>
          <div class="chip-scroll" style="margin:0 calc(var(--sp-3) * -1);padding:2px var(--sp-3) var(--sp-2)">${CATEGORIES.map(c=>`<button class="enamel${d.pin===c.id?' on':''}" data-pin="${c.id}"><span class="e-ico">${iconSvg(c.id, d.pin===c.id?'#fff':c.color)}</span>${esc(c.label)}</button>`).join('')}</div></div>
        <button class="btn btn-gold btn-block mt24" id="cvPrev">${icon('menu_book')}Preview Open Book ${icon('arrow_forward')}</button>
        ${b0.kind==='album'?`<button class="btn btn-danger btn-block mt16" id="cvDel">${icon('delete')}Delete album</button>`:''}
      </div>`;
      const keep=fn=>{ const s=el.scrollTop; fn(); el.scrollTop=s; };
      el.querySelectorAll('[data-tex]').forEach(x=>x.onclick=()=>keep(()=>{ d.texture=x.dataset.tex; paint(); }));
      el.querySelectorAll('[data-tint]').forEach(x=>x.onclick=()=>keep(()=>{ d.tint=x.dataset.tint; paint(); }));
      el.querySelectorAll('[data-pin]').forEach(x=>x.onclick=()=>keep(()=>{ d.pin=x.dataset.pin; paint(); }));
      el.querySelectorAll('[data-paper]').forEach(x=>x.onclick=()=>keep(()=>{ d.paper=x.dataset.paper; paint(); }));
      el.querySelector('#cvT').onchange=e=>keep(()=>{ d.title=e.target.value.trim()||b0.title; paint(); });
      el.querySelector('#cvB').onchange=e=>keep(()=>{ d.byline=e.target.value.trim(); paint(); });
      const saveIt=()=>{ S.saveBook(bookId, d); };
      el.querySelector('#cvSave').onclick=()=>{ saveIt(); toast('Cover saved'); };
      const open=()=>{ saveIt(); openBook(bookId, {fromCover:true}); };
      el.querySelector('#cvTap').onclick=open; el.querySelector('#cvPrev').onclick=open; el.querySelector('#cvOpen').onclick=open;
      const del=el.querySelector('#cvDel'); if (del) del.onclick=()=>{ S.deleteBook(bookId); back(); toast('Album deleted'); };
    };
    paint();
  });
}
go.cover = coverScreen;

/* =========================================================
   THE OPEN BOOK: a feed of pages you scroll through, newest first
   (By Date: one page per visit, under month headings; By Place: a chapter per place)
   ========================================================= */
const starsHTML = r => { r=+r||0; if (!r) return ''; let s=''; for (let i=1;i<=5;i++) s += icon(r>=i?'star':(r>=i-.5?'star_half':'star'), r>=i-.5?'on':'off', r>=i-.5); return `<span class="pg-stars" aria-label="${r} stars">${s}</span>`; };
function pageHTML(b, pg){
  const me=S.me(), e=pg.entry, v=venueOfPage(pg), z=MAP.zoneById(v?.zone);
  const cfg=pg.cfg||{}, layout=pg.photos.length ? (cfg.layout||'scrapbook') : 'plain';
  const people=peopleOf(pg), cat=v?M.primaryCat(v):'coffee';
  const by = e && e.userId!==me.id ? S.user(e.userId) : null;
  // a page in your Tagged book says which crew it came from
  const fromCrews = b.kind==='tagged' && e ? S.crewsOf(e).map(c=>c.name) : [];
  const meals = e ? (e.meals||[]).map(id=>MEALS.find(m=>m.id===id)).filter(Boolean) : [];
  const photos = pg.photos.map((p,i)=>{
    const bm=(p.bookmarkedBy||[]).includes(me.id);
    return polaroidHTML({ src:S.photoURL(p), id:p.id, cls:(layout==='scrapbook'?(i%2?'r':'l')+' wide':(layout==='hero'&&i===0?'hero wide':'')), rot:layout==='scrapbook'?tilt(p.id,5):(layout==='grid'?tilt(p.id,2):0),
      caption:p.caption||'', sub:`<button data-heart="${p.id}" aria-label="Bookmark" style="color:var(--rust)">${icon(bm?'bookmark':'bookmark_border','',bm)}</button>` });
  }).join('');
  return `<article class="page layout-${layout}" data-page-id="${esc(pg.id)}"><span class="bookmark"></span>
    ${e?`<button class="icon-btn page-edit" data-editpage="${esc(pg.id)}" aria-label="Dress up this page">${icon('auto_fix_high')}</button>`:''}
    ${e ? `<div class="page-deco" aria-hidden="true">${decoLayerHTML(S.decorationsOn('visit', e.id).filter(d=>d.kind==='sticker'), { meId:me.id, pct:true })}</div>` : ''}
    <div class="page-date"><span class="cap">${esc(fmtDay(pg.date))}</span><div class="page-geo">${esc((z?z.label:APP.city).toUpperCase())}${z?` • ${z.lat.toFixed(4)}° N, ${z.lng.toFixed(4)}° E`:''}</div></div>
    <div class="pg-head">
      ${pg.photos.length ? '' : `<span class="pg-stamp">${postageHTML(cat, pg.date, 92)}</span>`}
      <div class="grow" style="min-width:0">
        <h3 class="pg-place" ${v?`data-venue="${v.id}"`:''}>${esc(v?.name||'A day out')}</h3>
        <div class="pg-meta">${esc(catById(cat)?.label||'')}${e&&e.kind==='visit'&&by?` • logged by ${esc(by.name||by.handle)}`:''}</div>
        <div class="pg-chips">${meals.map(m=>`<span class="tag soft">${icon(m.icon)}${esc(m.label)}</span>`).join('')}${e&&e.private?`<span class="tag dark">${icon('lock','',true)}Only you</span>`:''}${e&&e.checkin?`<span class="tag green">${icon('where_to_vote')}Checked in</span>`:''}</div>
      </div>
    </div>
    ${cfg.note?`<div class="page-note"><span class="tape"></span>${esc(cfg.note)}</div>`:''}
    ${photos?`<div class="page-photos">${photos}</div>`:''}
    ${e&&e.notes?`<p class="pg-notes">“${esc(e.notes)}”</p>`:''}
    <div class="pg-foot">${e ? (()=>{ const pr = placeRatingFor(b, e.venueId); const row = ratersRowHTML(e, rateScope(b)); return `${overallHTML(pr, pr.label)}${row}`; })() : `${avatarStack(people, 30, 5)}<span class="hand">Just you</span>`}
      ${fromCrews.length?`<span class="tag soft pg-from">${icon('groups')}From ${esc(fromCrews.join(', '))}</span>`:''}</div>
    ${e && S.canRate(e) ? `<div class="pg-actions"><button class="btn btn-gold btn-sm" data-rate="${esc(e.id)}">${icon('add_a_photo')}${S.myRatingOn(e.id) || pg.photos.some(p=>p.userId===me.id) ? 'Edit yours' : 'Add yours'}</button><button class="btn btn-soft btn-sm" data-addplace="${esc(e.venueId)}">${icon('add_location_alt')}Log a new visit</button></div>` : ''}
  </article>`;
}
// the photos on a page, for the viewer
const photoIdsOf = (pgs, id) => (pgs.find(p=>p.photos.some(x=>x.id===id)) || { photos:[] }).photos.map(p=>p.id);

/* ---------- the book screen's header: back, title, search, cover, share; then Book or List, by date or by place,
   and the filter ---------- */
const VIEW_KEY = 'koko-book-view';
const viewPref = ()=>{ try{ return localStorage.getItem(VIEW_KEY)==='list' ? 'list' : 'book'; }catch(_){ return 'book'; } };
const EYEBROW = { crew:'Crew scrapbook', tagged:'Tagged scrapbook', kind:'Kind book', album:'Album', personal:'Just me and tagged' };
// the open book's header: its name, Share and ⋮ (cover, search); under it, the months to jump between, newest first
function pagesHead(b, pgs){
  const months = [...new Set(pgs.map(p=>monthKey(p.date)).filter(Boolean))].reverse();
  return topbar({ title:coverLook(b).title || b.title, eyebrow:EYEBROW[b.kind] || 'Scrapbook', profile:false,
    actions:`<button class="icon-btn" id="bkShare" aria-label="Share">${icon('share')}</button><button class="icon-btn" id="bkMenu" aria-label="More">${icon('more_vert')}</button>` }) +
    (months.length > 1 ? `<div class="kb-months" role="tablist" aria-label="Months">${months.map(mk=>`<button type="button" class="kb-month" role="tab" data-month="${esc(mk)}">${esc(fmtMonth(mk))}</button>`).join('')}</div>` : '');
}
function bookMenu(b){
  openSheet(body=>{
    body.innerHTML = `<h2 class="h-md">${esc(coverLook(b).title || b.title)}</h2><div class="stack mt16">
      <button class="person-row" data-bm="search">${icon('search')}<span class="pr-main"><span class="pr-name">Search your scrapbooks</span><span class="pr-sub">Places, people, dishes, months</span></span></button>
      <button class="person-row" data-bm="cover">${icon('palette')}<span class="pr-main"><span class="pr-name">Cover</span><span class="pr-sub">Photo, colour and name</span></span></button></div>`;
    body.querySelector('[data-bm="search"]').onclick = ()=>{ back(); setTimeout(()=>go.scrapbookSearch && go.scrapbookSearch(), 260); };
    body.querySelector('[data-bm="cover"]').onclick = ()=>{ back(); setTimeout(()=>coverScreen(b.id), 260); };
  });
}
function bookHead(b, view, mode, nf){
  return topbar({ title:coverLook(b).title || b.title, eyebrow:EYEBROW[b.kind] || 'Scrapbook', profile:false,
    actions:`<button class="icon-btn" id="bkSearch" aria-label="Search scrapbooks">${icon('search')}</button><button class="icon-btn" id="bkCover" aria-label="Customise cover">${icon('palette')}</button><button class="icon-btn" id="bkShare" aria-label="Share">${icon('share')}</button>` }) +
    `<div class="kb-controls" role="toolbar" aria-label="How to show the pages">
      <div class="seg seg-view" data-seg="bview" role="group" aria-label="View">${[['book','Book','menu_book'],['list','List','view_agenda']].map(([v,l,ic])=>`<button type="button" data-v="${v}" class="${v===view?'on':''}" aria-pressed="${v===view}">${icon(ic)}${l}</button>`).join('')}</div>
      <div class="seg seg-icons" data-seg="bmode" role="group" aria-label="Order">${[['date','By date','calendar_month'],['place','By place','location_on']].map(([v,l,ic])=>`<button type="button" data-v="${v}" class="${v===mode?'on':''}" aria-pressed="${v===mode}" aria-label="${l}" title="${l}">${icon(ic)}</button>`).join('')}</div>
      <button class="sq-btn${nf?' filtered':''}" id="bkFilter" aria-label="Filter pages">${icon('tune')}</button>
    </div>`;
}
// Book (turned page by page, the default) or List (the feed), remembered on this phone
function openBook(bookId, opts){
  opts = opts || {};
  return openPages(bookId, opts);           // one way to look: the book, by month (the list view is gone from the screen)
}
function switchView(bookId, view, st){
  try{ localStorage.setItem(VIEW_KEY, view); }catch(_){}
  (view==='list' ? openFeed : openPages)(bookId, { ...st, replace:true });
}
function openFeed(bookId, opts){
  opts=opts||{};
  const b=S.book(bookId); if (!b) return;
  let mode=opts.mode||'date', filter=opts.filter||{}, shown=BATCH, pgs=[], chapters=[], io=null;
  openScreen(el=>{
    const emptyHTML = nf => b.kind==='crew'
      ? `<div class="card-soft mt16 center" style="padding:var(--sp-5) var(--sp-3)"><div style="width:110px;margin:0 auto">${postageHTML('karak', todayISO(), 110)}</div>
         <h3 class="h-lg mt24">${nf?'No pages match these filters':'No pages yet'}</h3><p class="muted mt8">${nf?'Try widening the months or kinds of place.':`Every visit you or someone in <b style="color:var(--rust)">${esc(S.myCrews().find(c=>c.id===b.crewId)?.name||'your crew')}</b> shares with the crew becomes a page here, photos or not.`}</p>
         <button class="btn btn-gold btn-block mt24" id="bkAdd">${icon('add_location_alt')}Log a visit</button></div>`
      : `<div class="card-soft mt16 center" style="padding:var(--sp-5) var(--sp-3)"><div style="width:110px;margin:0 auto">${postageHTML('coffee', todayISO(), 110)}</div>
         <h3 class="h-lg mt24">${nf?'No pages match these filters':b.kind==='tagged'?'Nobody has tagged you yet':'Every visit becomes a page'}</h3>
         <p class="muted mt8">${nf?'Try widening the months or kinds of place.':b.kind==='tagged'?'When a crewmate tags you on a visit, its page lands here too.':'Log a place you’ve been and it’s taped in here, with or without photos.'}</p>
         ${b.kind==='tagged'?'':`<button class="btn btn-gold btn-block mt24" id="bkAdd">${icon('add_location_alt')}Log a visit</button>`}</div>`;
    const monthHead = d => `<div class="feed-month"><span>${esc(fmtMonth(monthKey(d)))}</span></div>`;
    // the next slice of the feed
    const slice = (from, to)=>{
      if (mode==='date') return pgs.slice(from, to).map((p,i)=>{ const prev=pgs[from+i-1]; return (!prev || monthKey(prev.date)!==monthKey(p.date) ? monthHead(p.date) : '') + pageHTML(b, p); }).join('');
      return chapters.slice(from, to).map((c,i)=>chapterHTML(c, from+i)).join('');
    };
    const total = ()=> mode==='date' ? pgs.length : chapters.length;
    const chapterHTML = (c, n)=>{
      const v=S.venue(c.venueId), cat=catById(v?M.primaryCat(v):'coffee');
      const people=[...new Map(c.pages.flatMap(peopleOf).map(u=>[u.id,u])).values()];
      const dates=c.pages.map(p=>p.date).sort();
      return `<section class="page chapter mt16" data-chapter="${esc(c.venueId)}">
        <div class="chapter-head"><div class="grow"><span class="hand">Chapter ${ROMAN(n+1)}</span><h2 ${v?`data-venue="${v.id}"`:''} style="cursor:pointer">${esc(v?.name||'Somewhere')}</h2></div>
          <span class="cat-tile"><span class="ct-ico">${iconSvg(cat.id,'#7e5700')}</span><b>${esc(cat.label)}</b></span></div>
        <div class="chapter-meta"><div>${icon('near_me')}<b>${esc(zoneLabel(v?.zone))}</b></div>${(()=>{ const pr = placeRatingFor(b, c.venueId); return pr.raters ? `<div>${overallHTML(pr, pr.label)}</div>` : ''; })()}
          <div>${icon('calendar_month')}${plural(c.pages.length,'visit')}${dates.length?` • ${esc(fmtDate(dates[0],{month:'short',year:'numeric'}))}${monthKey(dates[0])!==monthKey(dates[dates.length-1])?` – ${esc(fmtDate(dates[dates.length-1],{month:'short',year:'numeric'}))}`:''}`:''}</div></div>
        ${people.length?`<div class="visited-by">${avatarStack(people,32,4)}<span>${esc(people.map(u=>u.id===S.me().id?'you':(u.name||u.handle)).join(', '))}</span></div>`:''}
        ${c.pages.map(p=>`<div class="visit-rule">${esc(fmtDate(p.date,{day:'numeric',month:'short',year:'numeric'}).toUpperCase())}${p.entry&&p.entry.rating?` • ★ ${p.entry.rating}`:''}</div>
          ${p.photos.length?`<div class="photo-grid">${p.photos.map(ph=>polaroidHTML({src:S.photoURL(ph), id:ph.id, caption:ph.caption||'', rot:tilt(ph.id,4)})).join('')}</div>`:`<p class="pg-notes" style="margin-top:var(--sp-2)">${p.entry&&p.entry.notes?`“${esc(p.entry.notes)}”`:'<span class="muted">No photos, just the memory.</span>'}</p>`}`).join('')}
        ${b.kind!=='tagged'?`<button class="btn btn-dark btn-block mt24" data-addplace="${esc(c.venueId)}">${icon('add_a_photo')}Log another visit here</button>`:''}
      </section>`;
    };
    const more = ()=>{
      if (shown >= total()) return;
      const from = shown; shown = Math.min(total(), shown + BATCH);
      const s = el.querySelector('#bkMore'); if (!s) return;
      s.insertAdjacentHTML('beforebegin', slice(from, shown));
      if (shown >= total()){ s.remove(); io && io.disconnect(); }
    };
    const paint=()=>{
      pgs = pagesOf(b, filter);
      const byV = new Map(); pgs.forEach(p=>{ const k=p.entry?p.entry.venueId:p.venueId; if (!byV.has(k)) byV.set(k, []); byV.get(k).push(p); });
      chapters = [...byV].map(([venueId, pages])=>({ venueId, pages })).sort((a,c)=>(c.pages[0].date||'').localeCompare(a.pages[0].date||''));
      // opening at a page: load the feed down to it
      if (opts.pageId){ const i = pgs.findIndex(p=>p.id===opts.pageId); if (i>=0){ mode='date'; shown = Math.max(shown, i+2); } }
      shown = Math.min(Math.max(shown, BATCH), total() || BATCH);
      const nf=filterCount(filter);
      const head = bookHead(b, 'list', mode, nf) + `<div class="screen-body">`;
      let body='';
      if (b.kind!=='crew' && pgs.some(p=>p.entry && p.entry.private)) body += `<div class="privacy-banner mt16">${icon('shield_lock')}<span><b>Just me pages are only visible to you.</b> They never appear in a crew’s book.</span></div>`;
      body += pgs.length ? `<div class="feed">${slice(0, shown)}${shown<total()?`<div class="feed-more" id="bkMore"><span class="skeleton"></span>Taping in more pages…</div>`:`<p class="book-end hand">${mode==='date'?`The first page • ${plural(pgs.length,'page')}`:`${plural(chapters.length,'place')}`}</p>`}</div>` : emptyHTML(nf);
      el.innerHTML = head + body + `</div>`;
      bindSeg(el,'bmode',v=>{ mode=v; shown=BATCH; opts.pageId=null; paint(); el.scrollTop=0; });
      bindSeg(el,'bview',v=>{ if (v==='book') switchView(b.id, 'book', { mode, filter }); });
      el.querySelector('#bkFilter').onclick=()=>bookFilters(b, filter, f=>{ filter=f; shown=BATCH; paint(); });
      el.querySelector('#bkCover').onclick=()=>coverScreen(b.id);
      el.querySelector('#bkShare').onclick=()=>shareSheet({ book:b, html:coverHTML(b, pgs.length) });
      const add=el.querySelector('#bkAdd'); if (add) add.onclick=()=>go.log(b.kind==='crew'?{ who:[b.crewId] }:{});
      io && io.disconnect();
      const s=el.querySelector('#bkMore');
      if (s && 'IntersectionObserver' in window){ io = new IntersectionObserver(es=>{ if (es.some(x=>x.isIntersecting)) more(); }, { root:el, rootMargin:'600px 0px' }); io.observe(s); }
      else if (s) s.onclick = more;
      if (opts.pageId){ const t=el.querySelector(`[data-page-id="${CSS.escape(opts.pageId)}"]`); if (t) requestAnimationFrame(()=>{ el.scrollTop = t.offsetTop - 70; t.classList.add('flash'); }); opts.pageId=null; }
    };
    // one set of handlers for everything in the feed (pages keep arriving as you scroll)
    el.addEventListener('click', e=>{
      const t=e.target;
      const heart=t.closest('[data-heart]'); if (heart){ e.stopPropagation(); const on=S.toggleBookmark(heart.dataset.heart); heart.innerHTML=icon(on?'bookmark':'bookmark_border','',on); toast(on?'Bookmarked':'Bookmark removed'); return; }
      const ed=t.closest('[data-editpage]'); if (ed){ const pg=pgs.find(p=>p.id===ed.dataset.editpage); if (pg && pg.entry) decorate({ book:b, pg, n:pgs.length - pgs.indexOf(pg), after:()=>{ const s=el.scrollTop; paint(); el.scrollTop=s; } }); return; }
      const ph=t.closest('[data-photo]'); if (ph){ const ids = mode==='date' ? photoIdsOf(pgs, ph.dataset.photo) : pgs.flatMap(p=>p.photos).filter(p=>p.venueId===S.photo(ph.dataset.photo)?.venueId).map(p=>p.id); go.viewer(ids, ids.indexOf(ph.dataset.photo)); return; }
      const ap=t.closest('[data-addplace]'); if (ap){ go.log({ venueId:ap.dataset.addplace, ...(b.kind==='crew'?{ who:[b.crewId] }:{}) }); return; }
      const rt=t.closest('[data-rate]'); if (rt){ rateSheet(rt.dataset.rate, ()=>{ const s=el.scrollTop; paint(); el.scrollTop=s; }); return; }
      const rs=t.closest('[data-raters]'); if (rs){ const en=S.entry(rs.dataset.raters); if (en) ratersSheet(en, rateScope(b)); return; }
      const vn=t.closest('[data-venue]'); if (vn){ go.place(vn.dataset.venue); return; }
    });
    // repaint when something changes (a new page, a crewmate's edit), keeping your place
    const off=S.onChange(w=>{ if (!el.isConnected){ off(); io && io.disconnect(); return; } if (['entries','photos','pages','sync','books','ratings'].includes(w)){ const s=el.scrollTop; paint(); el.scrollTop=s; } });
    // a quick tactile placeholder while the first photos decode
    el.innerHTML = topbar({title:b.title, eyebrow:'Scrapbook'}) + `<div class="screen-body"><div class="page mt16"><div class="skeleton" style="height:22px;width:60%"></div><div class="skeleton mt24" style="height:220px;border-radius:14px"></div><p class="row mono mt16" style="font-size:11px;gap:var(--sp-2);justify-content:center;color:var(--green)">● Taping in your pages…</p></div></div>`;
    const first=bookPhotos(b).slice(0,3).map(p=>new Promise(r=>{ const i=new Image(); i.onload=i.onerror=r; i.src=S.photoURL(p); }));
    Promise.race([Promise.all(first), new Promise(r=>setTimeout(r,700))]).then(()=>{ if (el.isConnected) paint(); });
  }, { replace:!!opts.replace, instant:!!opts.replace });
}

/* =========================================================
   THE BOOK, PAGE BY PAGE: the cover swings open, then one visit per page in date order (oldest first, as a book
   reads), or place by place. The pager under the book turns pages, says where you are and jumps to the newest.
   The wand dresses up the page you're on.
   ========================================================= */
// the order of the pages: by date, oldest first; by place, each place's visits together (the place you've been
// most recently last), in date order
// (by date, each month opens with its cover page: a crew's month from its spread, any other book's from its pages)
function bookOrder(pgs, mode, spreads, bookId){
  const asc = pgs.slice().sort((a,c)=>(a.date||'').localeCompare(c.date||'') || (a.createdAt||0)-(c.createdAt||0));
  if (mode !== 'place'){
    if (!spreads) return asc;
    const out = [], byMonth = new Map(spreads.map(sp=>[sp.month, sp])), seen = new Set();
    asc.forEach((p, i)=>{ const m = (p.date||'').slice(0,7), prev = asc[i-1];
      if (m && (!prev || (prev.date||'').slice(0,7) !== m)){ const sp = byMonth.get(m) || P.monthCover(bookId, m, asc, seen); out.push({ id:'spread|'+sp.id+'|L', spread:sp, side:'L', date:m+'-01', photos:[] }); }
      out.push(p); if (p.entry) seen.add(p.entry.venueId); });
    return out;
  }
  const by = new Map(); asc.forEach(p=>{ const k = p.entry ? p.entry.venueId : p.venueId; if (!by.has(k)) by.set(k, []); by.get(k).push(p); });
  return [...by.values()].sort((a,c)=>(a[a.length-1].date||'').localeCompare(c[c.length-1].date||'')).flat();
}
// where you left each book (this phone only): it opens there next time, or at the newest page
const LAST_KEY = 'koko-book-last';
const lastRead = (key)=>{ try{ return (JSON.parse(localStorage.getItem(LAST_KEY)||'{}'))[key] || null; }catch(_){ return null; } };
const rememberPage = (key, pageId)=>{ try{ const m = JSON.parse(localStorage.getItem(LAST_KEY)||'{}'); m[key] = pageId; localStorage.setItem(LAST_KEY, JSON.stringify(m)); }catch(_){ } };
function openPages(bookId, opts){
  opts = opts || {};
  const b = S.book(bookId); if (!b) return;
  let mode = opts.mode || 'date', filter = opts.filter || {}, view = null, pgs = [];
  // the pages in order, each month behind its cover (not while filtered)
  const orderOf = ()=>bookOrder(pagesOf(b, filter), mode, filterCount(filter) ? null : b.kind==='crew' ? S.spreadsOf(S.myCrews().find(c=>c.id===b.crewId)) : [], b.id);
  openScreen(el=>{
    el.classList.add('book-screen');
    const paint = (startAt)=>{
      view && view.destroy();
      pgs = orderOf();
      const nf = filterCount(filter);
      el.innerHTML = pagesHead(b, pgs) + `<div class="kb-stage" id="kbStage"></div>
        ${pgs.length ? barHTML() : ''}`;
      el.querySelector('#bkMenu').onclick = ()=>bookMenu(b);
      // a month: its first page
      el.querySelectorAll('[data-month]').forEach(x=>x.onclick = ()=>{ const k = pgs.findIndex(p=>monthKey(p.date)===x.dataset.month); if (k >= 0 && view) view.riffle(k); });
      el.querySelector('#bkShare').onclick = ()=>{ const pg = view && pgs[view.index]; shareSheet(pg && pg.spread ? { book:b, spread:pg.spread, side:pg.side } : pg && pg.entry ? { book:b, pg, n:view.index+1 } : { book:b, html:coverHTML(b, pgs.length) }); };
      const stage = el.querySelector('#kbStage'), wand = el.querySelector('#kbWand') || document.createElement('button');
      const count = el.querySelector('.kb-count'), react = el.querySelector('#kbReact'), addPh = el.querySelector('#kbAddPhoto');
      // the bar: React on a friend's visit (on yours, who reacted), Your photo for the people on it, Sticker on any
      // page you can dress up
      const paintBar = (pg)=>{
        const e = pg && pg.entry, me = S.me();
        wand.hidden = !(pg && (pg.entry || (pg.spread && !pg.spread.dropped && !pg.spread.local)));
        const mine = e && e.userId === me.id, loves = e ? S.reactionsOn(e.id).length : 0;
        react.hidden = !(e && !e.private && S.socialOn() && (!mine || loves));
        if (!react.hidden){
          const on = !mine && !!S.myReaction(e.id, 'love');
          react.classList.toggle('on', on);
          if (mine) react.removeAttribute('aria-pressed'); else react.setAttribute('aria-pressed', on);
          react.innerHTML = icon('favorite', '', on || mine) + `<span>${mine ? plural(loves, 'reaction') : on ? 'Loved' : 'React'}</span>`;
        }
        addPh.hidden = !(e && (mine || S.canRate(e)));
      };
      const onPage = (i)=>{
        if (count) count.textContent = i < 0 ? `Cover • ${plural(pgs.length,'page')}` : i >= pgs.length ? 'The end' : `Page ${i+1} of ${pgs.length}`;
        const pg = pgs[i];
        paintBar(pg);
        if (pg) rememberPage(b.id+'|'+mode, pg.id);
        // the month strip follows the page you're on
        const mk = pg ? monthKey(pg.date) : null;
        el.querySelectorAll('[data-month]').forEach(x=>{ const on = x.dataset.month === mk; x.classList.toggle('on', on); x.setAttribute('aria-selected', on); if (on) x.scrollIntoView({ block:'nearest', inline:'center' }); });
        el.querySelector('[data-kb="prev"]') && (el.querySelector('[data-kb="prev"]').disabled = i < 0);
        el.querySelector('[data-kb="next"]') && (el.querySelector('[data-kb="next"]').disabled = i >= pgs.length);
      };
      if (!pgs.length){ stage.innerHTML = emptyBookHTML(b, nf); const add = stage.querySelector('#bkAdd'); if (add) add.onclick = ()=>go.log(b.kind==='crew'?{ who:[b.crewId] }:{}); return; }
      // no page asked for: the cover swings open onto the page you were last on, else the newest
      const was = lastRead(b.id+'|'+mode), wi = was ? pgs.findIndex(p=>p.id===was) : -1;
      view = mountBook(stage, { book:b, pages:pgs, paper:b.paper||'plain', count:pgs.length, photos:pgs.flatMap(p=>p.photos), startAt, openTo: wi >= 0 ? wi : pgs.length-1, onPage, onAction:act });
      el.querySelector('[data-kb="prev"]').onclick = ()=>view.prev();
      el.querySelector('[data-kb="next"]').onclick = ()=>view.next();
      react.onclick = ()=>{ const e = pgs[view.index] && pgs[view.index].entry; if (!e) return;
        if (e.userId === S.me().id) return reactionsSheet(e);
        const on = S.toggleReaction(e.id, 'love'); haptic(on ? 'tap' : 'tick'); paintBar(pgs[view.index]); view.refill(view.index);
        if (on){ const st = view.pageEl(view.index)?.querySelector('.vp-love'); if (st) st.classList.add('stamp-in'); } };
      addPh.onclick = ()=>{ const e = pgs[view.index] && pgs[view.index].entry; if (e) addYourPhoto(e, ()=>paint(view.index)); };
      wand.onclick = ()=>{ const pg = pgs[view.index]; if (pg && (pg.entry || (pg.spread && !pg.spread.local))) decorate({ book:b, pg, n:view.index+1, after:()=>paint(view.index) }); };
    };
    // taps inside a page
    const act = (e)=>{
      const t = e.target;
      const heart = t.closest('[data-heart]'); if (heart){ e.stopPropagation(); const on = S.toggleBookmark(heart.dataset.heart); heart.innerHTML = icon(on?'bookmark':'bookmark_border','',on); toast(on?'Bookmarked':'Bookmark removed'); return; }
      const ph = t.closest('[data-photo]'); if (ph){ const spEl = ph.closest('[data-spread]'), sp = spEl && pgs.find(p=>p.spread && p.spread.id===spEl.dataset.spread); const ids = sp ? sp.spread.photos.map(p=>p.id) : photoIdsOf(pgs, ph.dataset.photo); go.viewer(ids, ids.indexOf(ph.dataset.photo), ph.querySelector('img')); return; }
      const rt = t.closest('[data-rate]'); if (rt){ rateSheet(rt.dataset.rate, ()=>paint(view && view.index)); return; }
      const rs = t.closest('[data-raters]'); if (rs){ const en = S.entry(rs.dataset.raters); if (en) ratersSheet(en, rateScope(b)); return; }
      const ap = t.closest('[data-addplace]'); if (ap){ go.log({ venueId:ap.dataset.addplace, ...(b.kind==='crew'?{ who:[b.crewId] }:{}) }); return; }
      const aph = t.closest('[data-addphoto]'); if (aph){ const en = S.entry(aph.dataset.addphoto); if (en) addYourPhoto(en, ()=>paint(view && view.index)); return; }
      const vn = t.closest('[data-venue]'); if (vn){ go.place(vn.dataset.venue); return; }
    };
    // keys: left and right turn pages
    const key = e=>{ if (!el.isConnected){ removeEventListener('keydown', key); return; } if (!view || e.target.closest('input,textarea')) return; if (e.key==='ArrowRight') view.next(); if (e.key==='ArrowLeft') view.prev(); };
    addEventListener('keydown', key);
    // repaint when something changes (a new page, a crewmate's edit), staying on the same page
    const off = S.onChange(w=>{ if (!el.isConnected){ off(); view && view.destroy(); return; } if (['entries','photos','pages','sync','books','ratings'].includes(w)) paint(view ? view.index : undefined); });
    // opened at a month (this month, from the Scrapbook tab): its newest page, so the month just added is in view
    const atMonth = opts.month ? (()=>{ const o = orderOf(); let k = -1; o.forEach((p, i)=>{ if (p.entry && monthKey(p.date)===opts.month) k = i; }); return k >= 0 ? k : undefined; })() : undefined;
    const at = atMonth !== undefined ? atMonth : opts.pageId ? (()=>{ const i = orderOf().findIndex(p=>p.id===opts.pageId || (p.entry && opts.pageId.endsWith('|'+p.entry.id))); return i >= 0 ? i : undefined; })() : undefined;
    // the monthly drop: open on the page before the month's cover, turn onto it as the closing stamp slams down,
    // then the share card slides up
    requestAnimationFrame(()=>{
      if (!opts.dropSpread) return paint(at);
      const order = orderOf();
      const k = order.findIndex(p=>p.spread && p.spread.id===opts.dropSpread && p.side==='L');
      paint(k > 0 ? k - 1 : undefined);
      if (k < 0) return;
      setTimeout(()=>{ if (!el.isConnected || !view) return; const st = view.pageEl(k)?.querySelector('.mc-done'); if (st) st.classList.add('slam'); view.turnTo(k); moments.drop();
        setTimeout(()=>{ if (el.isConnected) shareSheet({ book:b, spread:pgs[k].spread, side:'L' }); }, 1500); }, 1400);
    });
  }, { replace:!!opts.replace, instant:!!opts.replace, onClose:()=>{ view && view.destroy(); } });
}
// Your photo: on your own visit, its log; tagged on a friend's, your side of it (stars, a line, photos)
function addYourPhoto(e, after){ if (e.userId === S.me().id) return go.log({ entryId:e.id }); rateSheet(e.id, after); }
// who reacted to your visit
function reactionsSheet(e){
  openSheet(body=>{ body.innerHTML = `<div class="sheet-head"><div class="grow"><h2 class="h-md">Reactions</h2><span class="hand">${esc(S.venue(e.venueId)?.name||'')}</span></div></div><div class="mt16">${reactionsHTML(e)}</div>`; });
}
// open a crew's dropped month from the bell: the spread, then its share card
go.openDrop = (spreadId)=>{
  const crewId = String(spreadId).split('|')[0];
  const book = S.shelf()?.crews.find(x=>x.crewId===crewId); if (!book) return;
  openPages(book.id, { dropSpread:spreadId });
};
// the monthly recap is the crew's spread now: the newest one of the crew you're looking at (no crew: Everything)
go.recap = ()=>{
  const crew = S.myCrew(), book = crew && S.shelf()?.crews.find(x=>x.crewId===crew.id);
  const sp = crew && S.spreadsOf(crew).slice(-1)[0];
  if (book && sp) return openPages(book.id, { pageId:'spread|'+sp.id+'|L' });
  const sh = S.shelf(); if (sh) openBook(sh.everything.id);
};
function emptyBookHTML(b, nf){
  return `<div class="card-soft center kb-empty" style="padding:var(--sp-5) var(--sp-3)"><div style="width:110px;margin:0 auto">${postageHTML(b.kind==='crew'?'karak':(b.cat||'coffee'), todayISO(), 110)}</div>
    <h3 class="h-lg mt24">${nf?'No pages match these filters':b.kind==='tagged'?'Nobody has tagged you yet':'Every visit becomes a page'}</h3>
    <p class="muted mt8">${nf?'Try widening the months or kinds of place.':b.kind==='tagged'?'When a crewmate tags you on a visit, its page lands here too.':'Log a place you’ve been and it’s taped in here, with or without photos.'}</p>
    ${b.kind==='tagged'||nf?'':`<button class="btn btn-gold btn-block mt24" id="bkAdd">${icon('add_location_alt')}Log a visit</button>`}</div>`;
}
go.book = openBook;
// open the book a page is in, at that page
go.bookPage = (bookId, pageId)=>openBook(bookId, { pageId });

/* =========================================================
   19. BOOK FILTERS
   ========================================================= */
function bookFilters(b, current, apply){
  const d={ months:[...(current.months||[])], cats:[...(current.cats||[])], venues:[...(current.venues||[])], members:[...(current.members||[])], tagged:[...(current.tagged||[])], privacy:current.privacy||'all' };
  const base = b ? pageRecs({...b, filter:{}}) : pageRecs({ kind:'album', id:'_all' });
  const months=[...new Set(base.map(p=>monthKey(p.date)))].sort().reverse();
  const people=b && b.kind==='crew' ? S.crewMembers() : [];
  // people you've been tagged with (either way) in this book's photos
  const withIds=[...new Set(base.flatMap(p=>{ const e=p.entryId&&S.entry(p.entryId); if (!e) return []; const t=(e.taggedIds||[]).filter(id=>id!==S.me().id); return e.userId!==S.me().id && (e.taggedIds||[]).includes(S.me().id) ? [...t, e.userId] : t; }))];
  const withPeople=withIds.map(S.user).filter(Boolean);
  let q='';
  openSheet(body=>{
    const paint=()=>{
      const n=pageRecs(b||{kind:'album', id:'_all'}, d).length;
      const vHits = q ? S.searchVenues(q, 6).filter(v=>base.some(p=>p.venueId===v.id)) : [];
      const topVenues = [...new Set(base.map(p=>p.venueId))].slice(0,6).filter(id=>!d.venues.includes(id));
      const nV = new Set(pageRecs(b||{kind:'album', id:'_all'}, d).map(p=>p.venueId)).size;
      body.innerHTML = `<div class="sheet-head"><div class="grow"><h2 class="h-lg">Filter pages</h2></div><button class="btn btn-ghost btn-sm" data-x="clear">Clear all</button></div>
        <div class="row between mt8"><span class="eyebrow" style="color:var(--ink)">${icon('calendar_month')} Month</span></div>
        <div class="month-row mt16"><button class="month-chip${!d.months.length?' on':''}" data-month="">All Time</button>${months.map(m=>`<button class="month-chip${d.months.includes(m)?' on':''}" data-month="${m}">${d.months.includes(m)?icon('check'):''}${esc(fmtMonth(m))}</button>`).join('')}</div>
        <div class="row between mt24"><span class="eyebrow" style="color:var(--ink)">${icon('local_cafe')} Category (taste &amp; mood)</span>${d.cats.length?`<span class="tag" style="background:var(--rust);color:var(--on-deep);text-transform:none">${d.cats.length} Selected</span>`:''}</div>
        <div class="cat-grid5 mt16">${CATEGORIES.map(c=>`<button class="cat-cell${d.cats.includes(c.id)?' on':''}" data-cat="${c.id}"><span class="cc">${iconSvg(c.id, d.cats.includes(c.id)?'#fff':c.color)}</span><span>${esc(c.label)}</span></button>`).join('')}</div>
        <div class="row between mt24"><span class="eyebrow" style="color:var(--ink)">${icon('location_on')} Places &amp; spots</span></div>
        <label class="search mt16">${icon('search')}<input id="bfQ" placeholder="Search a place" value="${esc(q)}"></label>
        <div class="chip-scroll mt16">${d.venues.map(id=>`<button class="person-chip on" data-venue-x="${id}" style="padding-left:var(--sp-3);background:var(--rust-soft);box-shadow:0 3px 0 var(--rust)">${icon('location_on')}${esc(S.venue(id)?.name||'')}${icon('close')}</button>`).join('')}${(q?vHits.map(v=>v.id):topVenues).filter(id=>!d.venues.includes(id)).map(id=>`<button class="person-chip" data-venue-add="${id}" style="padding-left:var(--sp-3)">${esc(S.venue(id)?.name||'')}</button>`).join('')}</div>
        ${people.length>1?`<div class="row between mt24"><span class="eyebrow" style="color:var(--ink)">${icon('group')} Crew members (shared book)</span></div><p class="muted small mt4">Pages by who logged the visit</p>
        <div class="chip-scroll mt16"><button class="person-chip${!d.members.length?' on':''}" data-mem="">${icon('groups')}Everyone</button>${people.map(u=>`<button class="person-chip${d.members.includes(u.id)?' on':''}" data-mem="${u.id}">${avatarHTML(u,30)}@${esc(u.id===S.me().id?'you':u.handle)}${d.members.includes(u.id)?icon('check_circle'):''}</button>`).join('')}</div>`:''}
        ${withPeople.length?`<div class="row between mt24"><span class="eyebrow" style="color:var(--ink)">${icon('group')} Tagged with</span></div><p class="muted small mt4">Visits you went on together</p>
        <div class="chip-scroll mt16" data-f="tagged">${withPeople.map(u=>`<button class="person-chip${d.tagged.includes(u.id)?' on':''}" data-with="${u.id}">${avatarHTML(u,30)}@${esc(u.handle)}${d.tagged.includes(u.id)?icon('check_circle'):''}</button>`).join('')}</div>`:''}
        ${!b||b.kind!=='crew'?`<div class="row between mt24"><span class="eyebrow" style="color:var(--ink)">${icon('visibility')} Who can see</span></div>
        <div class="mt16">${seg('priv',[['all','All pages','menu_book'],['shared','Shared','groups'],['private','Just me','lock']],d.privacy)}</div>`:''}
        <div class="sheet-foot"><button class="btn btn-gold btn-block" data-x="apply">${icon('menu_book')}${b?`Show ${plural(n,'Page')} (Apply)`:`Use ${plural(n,'page')}`}</button><p class="center hand mt8">Matching ${plural(nV,'place')} in your scrapbook</p></div>`;
      const qi=body.querySelector('#bfQ'); qi.oninput=()=>{ q=qi.value; const pos=qi.selectionStart; keep(); const n2=body.querySelector('#bfQ'); n2.focus(); n2.setSelectionRange(pos,pos); };
      bindSeg(body,'priv',v=>{ d.privacy=v; keep(); });
    };
    const keep=()=>{ const s=body.scrollTop; paint(); body.scrollTop=s; };
    body.addEventListener('click', e=>{
      const t=e.target.closest('button'); if (!t) return;
      const tog=(arr,v)=>{ const i=arr.indexOf(v); i>-1?arr.splice(i,1):arr.push(v); };
      if (t.dataset.x==='clear'){ d.months=[]; d.cats=[]; d.venues=[]; d.members=[]; d.tagged=[]; d.privacy='all'; }
      else if (t.dataset.x==='apply'){ back(); apply({...d}); return; }
      else if ('month' in t.dataset){ t.dataset.month ? tog(d.months,t.dataset.month) : d.months=[]; }
      else if (t.dataset.cat){ tog(d.cats,t.dataset.cat); }
      else if (t.dataset.with){ tog(d.tagged,t.dataset.with); }
      else if (t.dataset.venueX){ tog(d.venues,t.dataset.venueX); }
      else if (t.dataset.venueAdd){ d.venues.push(t.dataset.venueAdd); q=''; }
      else if ('mem' in t.dataset){ t.dataset.mem ? tog(d.members,t.dataset.mem) : d.members=[]; }
      else return;
      keep();
    });
    paint();
  });
}

/* =========================================================
   20. PHOTO VIEWER
   ========================================================= */
// from: the photo on the page you tapped; it lifts out of the page to full width (reduced motion: the usual slide)
function viewer(ids, index, from){
  ids=ids.filter(id=>S.photo(id)); if (!ids.length) return;
  let i=Math.max(0, Math.min(index||0, ids.length-1));
  const lift = !!(from && from.isConnected && !reduceMotion());
  openScreen(el=>{ el.classList.add('cover'); if (lift) el.classList.add('lift-in');
    const paint=()=>{
      const p=S.photo(ids[i]); if (!p){ back(); return; }
      const me=S.me(), mine=p.userId===me.id, v=S.venue(p.venueId), u=S.user(p.userId);
      const bm=(p.bookmarkedBy||[]).includes(me.id);
      el.innerHTML = topbar({title:'Photo', actions:''}) + `<div class="screen-body">
        <div class="viewer-bar"><button class="icon-btn" data-act="back" aria-label="Close">${icon('close')}</button><span class="count"><span>${icon('photo_library')}${i+1} OF ${ids.length}</span></span>
          <button class="icon-btn" id="vShare" aria-label="Share">${icon('ios_share')}</button><button class="icon-btn" id="vBm" aria-label="Bookmark">${icon(bm?'bookmark':'bookmark_border','',bm)}</button></div>
        <div class="viewer-card mt16"><span class="tape-label">${esc(APP.city.toUpperCase())} MEMORY</span>
          <div class="viewer-img" id="vImg"><img src="${esc(S.photoURL(p))}" alt="${esc(p.caption||'')}"><span class="pol-badge">${icon('camera')}${esc(zoneLabel(v?.zone).toUpperCase())}</span>${p.private?`<span class="pol-badge tr">${icon('lock')}Only me</span>`:''}</div>
          <div class="caption-box">${mine?`<input id="vCap" value="${esc(p.caption||'')}" placeholder="Write a caption…" maxlength="60"><button class="icon-btn" style="background:var(--rust-fixed);width:40px;height:40px" id="vCapBtn" aria-label="Edit caption">${icon('edit')}</button>`:`<span class="cap">${esc(p.caption||'')}</span>`}</div>
          ${v?`<button class="meta-chip" id="vPlace">${icon('location_on')}<b>${esc(v.name)}</b> • ${esc(zoneLabel(v.zone))}${icon('chevron_right')}</button><br>`:''}
          <span class="meta-chip dim">${icon('schedule')}${esc(fmtDate(p.date))} • @${esc(u?(u.id===me.id?'you':u.handle):'')}</span>
        </div>
        ${mine?`<div class="btn-grid mt24"><button class="btn btn-soft" id="vPriv">${icon(p.private?'lock':'lock_open')}${p.private?'Private':'Shared'}</button><button class="btn btn-gold" id="vCover">${icon('menu_book')}Set as Cover</button></div>
        <button class="btn btn-danger btn-block mt16" id="vDel">${icon('delete')}Delete Photo</button>`:`<button class="btn btn-gold btn-block mt24" id="vCover">${icon('menu_book')}Set as Crew Book Cover</button>`}
      </div>`;
      el.querySelector('#vBm').onclick=()=>{ const on=S.toggleBookmark(p.id); toast(on?'Bookmarked to your shelf':'Bookmark removed'); paint(); };
      el.querySelector('#vShare').onclick=async()=>{
        try{
          const blob=await (await fetch(S.photoURL(p))).blob();
          const file=new File([blob], (p.caption||'memory').replace(/\W+/g,'-')+'.jpg', {type:'image/jpeg'});
          if (navigator.canShare && navigator.canShare({files:[file]})) return await navigator.share({files:[file], title:p.caption||v?.name||APP.name});
        }catch(_){}
        share({title:v?.name||APP.name, text:`${p.caption||''} at ${v?.name||''}`, url:location.origin});
      };
      const vp=el.querySelector('#vPlace'); if (vp) vp.onclick=()=>go.place(v.id);
      const cap=el.querySelector('#vCap'); if (cap){ cap.onchange=()=>{ S.updatePhoto(p.id,{caption:cap.value.trim()}); toast('Caption saved'); }; el.querySelector('#vCapBtn').onclick=()=>cap.focus(); }
      const pr=el.querySelector('#vPriv'); if (pr) pr.onclick=()=>{
        const e=p.entryId&&S.entry(p.entryId);
        if (p.private && e && e.private) return toast('This photo’s log is private. Share the log from its place page first.');
        if (p.private){ const mine=S.myCrews().map(c=>c.id), on=(e&&e.crewIds||[]).filter(id=>mine.includes(id)); const to=on.length?on:(S.myCrew()?[S.myCrew().id]:[]); /* only crews you're in: a tagged friend's visit may be shared with others */ S.updatePhoto(p.id,{private:false, crewIds:to}); toast(whoText(to)); }
        else { S.updatePhoto(p.id,{private:true, crewIds:[]}); toast('Only you can see this photo'); }
        paint();
      };
      el.querySelector('#vCover').onclick=()=>{
        const books=S.books(); const target = mine ? books.find(b=>b.kind==='personal') : books.find(b=>b.kind==='crew');
        if (!target) return toast('Start a crew to have a crew book');
        if (target.kind==='crew' && p.private) return toast('Private photos can’t go on the crew book');
        S.saveBook(target.id,{coverPhotoId:p.id}); toast(`Set as the cover of ${target.title}`);
      };
      const del=el.querySelector('#vDel'); if (del) del.onclick=()=>{
        openSheet(body=>{
          body.innerHTML=`<h2 class="h-md">Delete this photo?</h2><p class="muted mt8">It's removed from your books and the crew strip. This can't be undone.</p><div class="btn-grid mt24"><button class="btn btn-soft" data-x="n">Keep</button><button class="btn btn-danger" data-x="y">Delete</button></div>`;
          body.querySelector('[data-x="n"]').onclick=()=>back();
          body.querySelector('[data-x="y"]').onclick=async()=>{ await S.deletePhoto(p.id); back(); ids.splice(i,1); toast('Photo deleted'); if (!ids.length) setTimeout(()=>back(),300); else { i=Math.min(i,ids.length-1); setTimeout(paint,300); } };
        });
      };
      // swipe between photos; swipe down (from the top of the screen) puts it back
      const img=el.querySelector('#vImg'); let x0=null;
      img.addEventListener('pointerdown', e=>{ x0=e.clientX; });
      img.addEventListener('pointerup', e=>{ if (x0===null) return; const dx=e.clientX-x0; x0=null; if (Math.abs(dx)>50){ i = (i + (dx<0?1:-1) + ids.length) % ids.length; paint(); } });
      let t0=null; const body=el.querySelector('.screen-body');
      img.addEventListener('touchstart', e=>{ const t=e.touches[0]; t0 = (body ? body.scrollTop : el.scrollTop) <= 0 && e.touches.length===1 ? { x:t.clientX, y:t.clientY } : null; }, { passive:true });
      img.addEventListener('touchend', e=>{ if (!t0) return; const t=e.changedTouches[0], dx=t.clientX-t0.x, dy=t.clientY-t0.y; t0=null; if (dy > 90 && Math.abs(dx) < 60) back(); }, { passive:true });
    };
    const key=e=>{ if (!el.isConnected){ document.removeEventListener('keydown', key); return; } if (e.key==='ArrowRight'){ i=(i+1)%ids.length; paint(); } if (e.key==='ArrowLeft'){ i=(i-1+ids.length)%ids.length; paint(); } };
    document.addEventListener('keydown', key);
    paint();
    if (lift) liftInto(from, el.querySelector('#vImg img'));
  }, {cls:'viewer', instant:lift});
}
// the shared-element lift: a copy of the page's photo grows from where it sat to where the viewer shows it
function liftInto(src, dst){
  const a = src.getBoundingClientRect();
  if (!dst || !a.width){ return; }
  dst.classList.add('lift-hide');
  requestAnimationFrame(()=>{
    const b = dst.getBoundingClientRect();
    if (!b.width){ dst.classList.remove('lift-hide'); return; }
    const g = document.createElement('img'); g.src = src.currentSrc || src.src; g.alt = ''; g.className = 'lift-ghost';
    Object.assign(g.style, { left:b.left+'px', top:b.top+'px', width:b.width+'px', height:b.height+'px' });
    document.body.appendChild(g); buzz('light');
    const anim = g.animate([{ transform:`translate(${a.left-b.left}px,${a.top-b.top}px) scale(${a.width/b.width},${a.height/b.height})`, borderRadius:'2px' }, { transform:'none', borderRadius:'14px' }],
      { duration:340, easing:'cubic-bezier(.2,.9,.3,1)' });
    const done = ()=>{ dst.classList.remove('lift-hide'); g.remove(); };
    anim.onfinish = done; anim.oncancel = done; setTimeout(done, 700);
  });
}
go.viewer = viewer;

/* =========================================================
   ADD PHOTOS: pick from the camera roll, then log the visit they're from
   (there's one flow: the photos arrive already in the log form)
   ========================================================= */
// Import Roll (and the camera button): pick photos; they're grouped into visits by the day and place they were taken
// (photometa.js reads that from each photo before it's shrunk), and each group suggests the place it most likely is
// (the nearest place already on your map). You confirm or pick another; each group then goes through the usual
// Check in screen with its photos and date, one after another. From a place or a book, it's one visit as before.
const ROLL_MAX = 40;
async function addPhotos(opts){
  opts=opts||{};
  const fromBook = opts.bookId ? S.book(opts.bookId) : null;
  const who = fromBook && fromBook.kind==='crew' && S.myCrews().some(c=>c.id===fromBook.crewId) ? [fromBook.crewId] : undefined;
  const input=document.createElement('input'); input.type='file'; input.accept='image/*'; input.multiple=true;
  input.style.display='none'; document.body.appendChild(input);
  input.onchange=async()=>{
    const files=[...input.files]; input.remove();
    const one = !!opts.venueId;                         // adding to a known place: one visit
    const cap = one ? APP.photosPerLog : ROLL_MAX;
    if (files.length > cap) toast(one ? `One visit holds ${APP.photosPerLog} photos; the first ${APP.photosPerLog} are in` : `The first ${ROLL_MAX} photos are in`);
    const photos=[];
    for (const f of files.slice(0, cap)){
      try{
        const meta = await readPhotoMeta(f);
        const blob=await compressImage(f, 1400, 0.8);
        const t=new Date(f.lastModified||Date.now()), iso=`${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,'0')}-${String(t.getDate()).padStart(2,'0')}`;
        const date = meta.date && meta.date <= todayISO() ? meta.date : iso <= todayISO() ? iso : todayISO();
        photos.push({ blob, url:URL.createObjectURL(blob), caption:'', date, time:meta.time || f.lastModified || 0, lat:meta.lat, lng:meta.lng });
      }catch(_){ toast(`Couldn't read ${f.name}`); }
    }
    if (!photos.length) return;
    const groups = one ? [{ date:photos.map(p=>p.date).sort()[0], at:null, photos }] : groupPhotos(photos, APP.photosPerLog);
    groups.forEach(g=>{ g.venue = opts.venueId ? S.venue(opts.venueId) : suggestPlace(g, S.venues()); });
    // one group and nothing to suggest: straight to Check in, as before
    if (groups.length === 1 && (one || !groups[0].venue)) return fileGroup(groups[0], who, []);
    rollSheet(groups, who);
  };
  input.click();
}
// one group into the Check in screen (with the place if you confirmed one); the rest wait for "Next"
function fileGroup(g, who, rest, venueId){
  go.log({ venueId:venueId || undefined, who, photos:g.photos.map(p=>({ blob:p.blob, url:p.url, caption:'' })), date:g.date,
    after: rest.length ? ()=>toast(`${plural(rest.length, 'more visit')} from your roll to file`, 'Next', ()=>rollSheet(rest, who), 8000) : null });
}
function rollSheet(groups, who){
  openSheet(body=>{
    const paint = ()=>{
      const n = groups.reduce((k, g)=>k + g.photos.length, 0);
      body.innerHTML = `<div class="sheet-head"><div class="grow"><span class="eyebrow">Import Roll</span><h2 class="h-md">${plural(n, 'photo')}, ${plural(groups.length, 'visit')}</h2>
          <span class="hand">Grouped by the day and place they were taken</span></div></div>
        <div class="stack mt16">${groups.map((g, i)=>`<div class="roll-group card">
          <div class="roll-thumbs">${g.photos.slice(0, 4).map(p=>`<img src="${esc(p.url)}" alt="">`).join('')}${g.photos.length > 4 ? `<span class="roll-more">+${g.photos.length - 4}</span>` : ''}</div>
          <div class="row between mt8"><b>${esc(fmtDate(g.date, { weekday:'short', day:'numeric', month:'short', year:'numeric' }))}</b><span class="muted small">${plural(g.photos.length, 'photo')}</span></div>
          <p class="muted small mt4">${g.venue ? `${icon('location_on')}Taken at or near <b>${esc(g.venue.name)}</b>` : g.at ? `${icon('location_on')}No place on your map there yet` : `${icon('location_off')}These photos don't say where they were taken`}</p>
          <div class="btn-grid mt8">${g.venue
            ? `<button class="btn btn-gold btn-sm" data-use="${i}">${icon('check')}${esc(g.venue.name)}</button><button class="btn btn-soft btn-sm" data-pick="${i}">Another place</button>`
            : `<button class="btn btn-gold btn-sm" data-pick="${i}">${icon('search')}Choose the place</button><button class="btn btn-ghost btn-sm" data-skip="${i}">Skip</button>`}</div>
        </div>`).join('')}</div>`;
      const take = (i, venueId)=>{ const g = groups[i], rest = groups.filter((_, k)=>k !== i); back(); setTimeout(()=>fileGroup(g, who, rest, venueId), 250); };
      body.querySelectorAll('[data-use]').forEach(b=>b.onclick=()=>take(+b.dataset.use, groups[+b.dataset.use].venue.id));
      body.querySelectorAll('[data-pick]').forEach(b=>b.onclick=()=>take(+b.dataset.pick, null));
      body.querySelectorAll('[data-skip]').forEach(b=>b.onclick=()=>{ const g = groups.splice(+b.dataset.skip, 1)[0]; g.photos.forEach(p=>URL.revokeObjectURL(p.url)); groups.length ? paint() : back(); });
    };
    paint();
  });
}
go.addPhotos = addPhotos;

// search inside a book: the same search bar, as a sheet (searchui.js); the Shelf has it at the top
if (typeof document !== 'undefined') document.addEventListener('click', e=>{ if (e.target.closest('#bkSearch')) go.scrapbookSearch && go.scrapbookSearch(); });
