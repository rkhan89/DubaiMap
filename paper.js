// A scrapbook page on paper. Every visit is one page, built from the visit: the photos as taped polaroids (or, with no
// photos, a drawn card of the place's kind), the rating as an ink rubber stamp, the note in handwriting, the place,
// the date in words, the faces of who was there, the reactions, a note on a torn strip, and the page number.
// Every month opens with a cover page: the month's name, a small map of its pins, how many visits and places, who
// went, and how long it has to go (live all month) or its closing stamp once it's over.
//
// Pages are laid out on a fixed design canvas (PAGE_W x PAGE_H) and scaled to fit the screen, so a page looks the
// same on every phone, a sticker's position (0 to 1 on each axis) lands on the same spot, and an export renders
// exactly what's on screen. Tilts are seeded from ids, so nothing moves between renders.
import { APP } from './config.js';
import * as S from './store.js';
import * as M from './model.js';
import * as MAP from './map.js';
import * as RT from './ratings.js';
import { CATEGORIES, catById, iconSvg, esc, fmtDay, fmtRating, tilt, plural, dayWords, facesText } from './data.js';
import { avatarStack } from './avatar.js';
import { icon } from './ui.js';
import { develops } from './feel.js';
import { decoLayerHTML } from './deco.js';
import * as P from './pages.js';

export const PAGE_W = 360, PAGE_H = 600;
export const PAPERS = [['plain','Plain'],['dotted','Dotted'],['grid','Grid'],['kraft','Kraft']];
const zoneLabel = id=>MAP.zoneById(id)?.label || APP.city;

// whose ratings a book shows: a crew's book, that crew's; your own books, everyone you can see
export function rateScope(b){ const c = b && b.kind==='crew' && S.myCrews().find(x=>x.id===b.crewId); return c ? { kind:'crew', crew:c, label:'Crew' } : { kind:'friends', label:'Friends' }; }
export function placeRatingFor(b, venueId){ const w = S.pagesWorld(), sc = rateScope(b); return { ...RT.placeRating(w.entries.filter(e=>e.venueId===venueId), sc, w), label:sc.label }; }
export const venueOfPage = pg => S.venue(pg.entry ? pg.entry.venueId : pg.venueId);
export const peopleOf = pg => pg.entry ? [...new Set([pg.entry.userId, ...(pg.entry.taggedIds||[])])].map(S.user).filter(Boolean) : [S.me()];

// a postage stamp with the place's kind on it and a postmark with the date
export function postageHTML(cat, date, size){
  const c = catById(cat) || CATEGORIES[0];
  const d = date ? new Date(date+'T00:00:00') : null;
  const mark = d && !isNaN(d) ? d.toLocaleDateString('en-GB',{day:'2-digit', month:'short'}).toUpperCase() : 'DXB';
  return `<span class="postage" style="--s:${size||96}px;--c:${c.color}"><span class="pg-face">${iconSvg(c.id, c.color)}<b>${esc(c.label)}</b></span><span class="pg-mark">${esc(mark)}<i>DXB</i></span></span>`;
}
// the ink rubber stamp with the rating ("★ 4"), turned a little by the visit's id
export function rateStampHTML(r, id){
  if (!r) return '';
  return `<span class="kb-ratestamp" style="--r:${(-6 + tilt('rs'+id, 6)).toFixed(1)}deg" role="img" aria-label="Rated ${fmtRating(r)} out of 5"><b>★ ${esc(fmtRating(r))}</b></span>`;
}

// the ink mark a check-in leaves: "CHECKED IN · 20 OCT", turned a little
export function inkMarkHTML(label, date, id){
  const d = date ? new Date(date+'T00:00:00') : null, day = d && !isNaN(d) ? d.toLocaleDateString('en-GB',{ day:'2-digit', month:'short' }).toUpperCase() : '';
  return `<span class="ink-mark kb-checkin" style="--r:${(8 + tilt('ck'+id, 6)).toFixed(1)}deg">${esc(label)}${day?` • ${esc(day)}`:''}</span>`;
}
/* ---------- the photos, by layout ----------
   Hero (the default): the best photo big and taped, up to three more small down the right. Grid: up to four, square.
   Photos beyond what fits show as "+N" (the viewer has them all). Pages saved with the old overlapping "scrapbook"
   layout show as hero. */
const SLOTS = {
  grid: [[{ x:50, y:50, h:94 }], [{ x:27, y:50, h:62 }, { x:73, y:50, h:62 }],
    [{ x:27, y:26, h:49 }, { x:73, y:26, h:49 }, { x:50, y:75, h:49 }],
    [{ x:27, y:26, h:49 }, { x:73, y:26, h:49 }, { x:27, y:75, h:49 }, { x:73, y:75, h:49 }]],
  hero: [[{ x:50, y:50, h:96 }], [{ x:42, y:47, h:90 }, { x:81, y:74, h:40, small:1 }],
    [{ x:40, y:46, h:88 }, { x:82, y:30, h:36, small:1 }, { x:80, y:75, h:36, small:1 }],
    [{ x:38, y:46, h:86 }, { x:83, y:18, h:30, small:1 }, { x:81, y:50, h:30, small:1 }, { x:83, y:82, h:30, small:1 }]],
};
function photosHTML(pg, layout){
  const max = 4;
  const shown = pg.photos.slice(0, max), more = pg.photos.length - shown.length;
  const slots = SLOTS[layout][shown.length-1];
  const me = S.me();
  return shown.map((p, i)=>{
    const s = slots[i], rot = layout==='grid' ? tilt(p.id, 3) : tilt(p.id, 8);   // −4° to +4° (grid ±1.5°)
    const bm = (p.bookmarkedBy||[]).includes(me.id);
    // a photo added in the last week develops the first time it's on screen here
    const dev = develops(p.id) && Date.now() - (p.createdAt||0) < 7*864e5 ? ` data-develop="${esc(p.id)}"` : '';
    return `<figure class="polaroid kb-pol${s.small?' small':''}" data-photo="${esc(p.id)}" style="--x:${s.x}%;--y:${s.y}%;--h:${s.h}cqh;--r:${rot.toFixed(2)}deg">
      <span class="tape"></span><span class="pol-img"><img src="${esc(S.photoURL(p))}" alt="${esc(p.caption||'')}" loading="lazy"${dev}></span>
      ${s.small ? '' : `<figcaption><span class="cap">${esc(p.caption||'')}</span><button data-heart="${esc(p.id)}" aria-label="${bm?'Remove bookmark':'Bookmark'}">${icon(bm?'bookmark':'bookmark_border','',bm)}</button></figcaption>`}
    </figure>`;
  }).join('') + (more > 0 ? `<button class="kb-more" data-photo="${esc(pg.photos[max].id)}" aria-label="${more} more photos">+${more}</button>` : '');
}

/* ---------- a page ----------
   Photos first, data last: the best photo big and taped with up to three more as small polaroids (no photo yet: a
   drawn card of the place's kind, with "Add a photo" on it for the people who can), the note in handwriting, the
   place, the date in words, and the faces of who was there (a tap shows their ratings and lines). The rating is
   the logger's ink stamp; reactions sit on the foot of the page. No coordinates, area codes or crew averages. */
// the hand-drawn card a page has before anyone adds a photo
function drawnHTML(cat, e, live){
  const c = catById(cat) || CATEGORIES[0], me = S.me();
  const can = live && e && (e.userId===me.id || S.canRate(e));
  return `<div class="vp-drawn"><span class="vp-drawn-ico">${iconSvg(c.id, c.color)}</span><span class="vp-drawn-kind">${esc(c.label)}</span>
    ${can ? `<button class="vp-add" data-addphoto="${esc(e.id)}">${icon('add_a_photo')}Add a photo</button>` : ''}</div>`;
}
// the reactions: loves as an ink heart stamped crooked on the page's corner ("♥ 3"); "Maya wants to go" on its foot
function pageReactionsHTML(e){
  if (!e || e.private || !S.socialOn()) return '';
  const all = S.reactionsOn(e.id), loves = all.filter(r=>r.kind==='love').length, wants = all.filter(r=>r.kind==='want').map(r=>S.user(r.userId)).filter(Boolean);
  if (!loves && !wants.length) return '';
  const wantText = wants.length === 1 ? `${(wants[0].name||'').split(' ')[0] || '@'+wants[0].handle} wants to go` : `${wants.length} want to go`;
  return `${loves ? `<span class="vp-love" role="img" aria-label="${plural(loves, 'love')}">${icon('favorite', '', true)}<b>${loves}</b></span>` : ''}${wants.length ? `<div class="vp-rx"><span class="vp-rxb">${icon('bookmark_add', '', true)}${esc(wantText)}</span></div>` : ''}`;
}
// ctx: { book, n (page number), total, paper, live (in the book: buttons that do things) }
export function pageHTML(pg, ctx){
  const me = S.me(), e = pg.entry, v = venueOfPage(pg), z = MAP.zoneById(v?.zone);
  const cfg = pg.cfg || {}, layout = pg.photos.length ? (cfg.layout==='grid' ? 'grid' : 'hero') : 'plain';
  const cat = v ? M.primaryCat(v) : 'coffee', people = peopleOf(pg);
  const when = [dayWords(pg.date, e && e.createdAt), z ? z.label : ''].filter(Boolean).join(' • ');
  return `<article class="kb-page vp paper-${esc(ctx.paper||'plain')} layout-${layout}" data-page-id="${esc(pg.id)}" ${e?`data-entry="${esc(e.id)}"`:''} aria-label="Page ${ctx.n}: ${esc(v?.name||'A day out')}, ${esc(fmtDay(pg.date))}">
    ${layout==='plain' ? drawnHTML(cat, e, ctx.live) : `<div class="kb-photos vp-photos">${photosHTML(pg, layout)}</div>`}
    ${rateStampHTML(e && e.rating, e ? e.id : pg.id)}
    ${e && e.checkin ? inkMarkHTML('Checked in', pg.date, e.id) : ''}
    <div class="vp-text">
      ${e && e.notes ? `<p class="vp-line">“${esc(e.notes)}”</p>` : ''}
      ${cfg.note ? `<div class="kb-note" style="--r:${tilt('n'+pg.id, 3).toFixed(2)}deg"><span class="tape"></span>${esc(cfg.note)}</div>` : ''}
      <h3 class="vp-name" ${v?`data-venue="${esc(v.id)}"`:''}>${esc(v?.name||'A day out')}</h3>
      <div class="vp-when">${esc(when)}</div>
      ${people.length ? `<button class="vp-faces" ${e?`data-raters="${esc(e.id)}"`:''} aria-label="Who was there: ${esc(facesText(people, me.id))}">${avatarStack(people, 28, 5)}<span>${esc(facesText(people, me.id))}</span></button>` : ''}
    </div>
    ${pageReactionsHTML(e)}
    <span class="kb-num">p. ${ctx.n}</span>
    <div class="kb-deco" aria-hidden="true">${e ? decoLayerHTML(S.decorationsOn('visit', e.id), { meId:me.id }) : ''}</div>
  </article>`;
}

/* ---------- a month's cover page ----------
   The first page of every month in a book, built live all month: the month's name, a crop of the map with its pins,
   how many visits and places (and how many were new), the faces of who went, and how many days it has to go. Once the
   month is over it carries its closing stamp ("December, done"). A crew's month can be decorated ("<spread id>:L");
   your journal's months can't (sp.local). The right-hand "month in photos" page only appears on the story card now. */
export const daysToGo = (month, now)=>{ const end = P.monthEnd(month), t = now == null ? Date.now() : now; return t >= end ? 0 : Math.floor((end - t) / 864e5); };
export function spreadPageHTML(sp, side, ctx){
  const me = S.me(), crew = S.myCrews().find(c=>c.id===sp.crewId), d = new Date(sp.month+'-01T00:00:00');
  const title = d.toLocaleDateString('en-GB', { month:'long', year:'numeric' }).toUpperCase();
  const deco = sp.local ? '' : decoLayerHTML(S.decorationsOn('spread', sp.id+':'+side), { meId:me.id });
  if (side === 'L'){
    const month = d.toLocaleDateString('en-GB', { month:'long' }), year = d.getFullYear();
    const name = crew ? crew.name : (ctx.book && ctx.book.kind !== 'everything' && ctx.book.title) || 'Your journal';
    const people = (sp.people||[]).map(S.user).filter(Boolean), left = sp.dropped ? 0 : daysToGo(sp.month);
    const how = `${plural(sp.visits, 'visit')} • ${plural(sp.places, 'place')}${sp.newPlaces && sp.newPlaces < sp.places ? ` • ${sp.newPlaces} new` : ''}`;
    return `<article class="kb-page kb-spread spread-l mc paper-${esc(ctx.paper||'plain')}${sp.dropped ? ' done' : ''}" data-page-id="${esc('spread|'+sp.id+'|L')}" data-spread="${esc(sp.id)}" aria-label="${esc(name)}, ${esc(month)} ${year}: ${esc(how)}">
      <header class="mc-head"><span>${esc(name)}</span><span>${year}</span></header>
      <h2 class="mc-month">${esc(month)}</h2>
      <p class="mc-how">${esc(how)}</p>
      ${sp.venueIds.length ? `<span class="kb-pc-map kb-spread-map mc-map"><canvas class="kb-map" data-map-venues="${esc(sp.venueIds.join(','))}" aria-label="Map of the places from ${esc(month)}"></canvas><span class="kb-pins"></span></span>` : '<span class="mc-map mc-blank"></span>'}
      ${people.length ? `<div class="mc-faces">${avatarStack(people, 30, 4)}<span>${esc(facesText(people, me.id))}</span></div>` : ''}
      ${sp.dropped ? `<span class="mc-done" role="img" aria-label="${esc(month)}, done">${esc(month)}, done</span>` : `<span class="mc-live"><i></i>${left >= 1 ? `${plural(left, 'day')} to go` : 'Last day'}</span>`}
      <span class="kb-num">${esc(month)}</span>
      <div class="kb-deco" aria-hidden="true">${deco}</div>
    </article>`;
  }
  const photos = sp.photos.slice(0, 6);
  return `<article class="kb-page kb-spread spread-r paper-${esc(ctx.paper||'plain')}" data-page-id="${esc('spread|'+sp.id+'|R')}" data-spread="${esc(sp.id)}" aria-label="${esc(crew?.name||'Crew')} drop, ${esc(title)}, photos">
    <header class="kb-head kb-head-r"><span class="kb-date">The month in photos</span><span class="kb-geo">${plural(sp.visits, 'visit')} • ${plural(sp.places, 'place')}</span></header>
    <div class="kb-spread-photos n${photos.length}">${photos.length ? photos.map(p=>{ const v = S.venue(p.venueId), u = S.user(p.userId);
      return `<figure class="polaroid kb-sp-pol" data-photo="${esc(p.id)}" style="--r:${tilt(p.id, 8).toFixed(2)}deg"><span class="tape"></span><span class="pol-img"><img src="${esc(S.photoURL(p))}" alt="${esc(p.caption||v?.name||'')}" loading="lazy"></span>
        <figcaption><span class="cap">${esc(v?.name||'')}</span><span class="who">${esc(u ? (u.name||'').split(' ')[0] || '@'+u.handle : '')}</span></figcaption></figure>`; }).join('')
      : `<p class="kb-notes">No photos this month, just the stamps.</p>${sp.venueIds.slice(0, 4).map(id=>{ const v = S.venue(id); return v ? `<span class="kb-sp-stamp">${postageHTML(M.primaryCat(v), sp.month+'-01', 70)}<b>${esc(v.name)}</b></span>` : ''; }).join('')}`}</div>
    <span class="kb-num">Crew diary</span>
    <div class="kb-deco" aria-hidden="true">${deco}</div>
  </article>`;
}
// fit every pin of a month on the map crop: the closest zoom where they all show
export function hydrateSpreadMap(cv){
  const vs = cv.dataset.mapVenues.split(',').map(id=>S.venue(id)).filter(Boolean);
  const pins = cv.parentElement.querySelector('.kb-pins');
  if (!vs.length) return;
  const ws = vs.map(v=>MAP.placeWorld(v)), c = { x:ws.reduce((s,p)=>s+p.x,0)/ws.length, y:ws.reduce((s,p)=>s+p.y,0)/ws.length };
  MAP.whenReady(()=>requestAnimationFrame(()=>{
    if (!cv.isConnected) return;
    const W = cv.clientWidth, H = cv.clientHeight;
    const zoom = [9, 7, 5.5, 4.5, 3.5, 2.8, 2.2, 1.7, 1.3, 1].find(z=>ws.every(p=>{ const q = MAP.snapshotPoint(cv, c, z, p); return q.x > 14 && q.x < W-14 && q.y > 14 && q.y < H-14; })) || 1;
    let tries = 0;
    const draw = ()=>{ if (!cv.isConnected) return; if (!MAP.drawSnapshot(cv, c, zoom) && ++tries < 40) return setTimeout(draw, 150); };
    draw();
    pins.innerHTML = ws.map((p, i)=>{ const q = MAP.snapshotPoint(cv, c, zoom, p); return `<i style="left:${q.x.toFixed(1)}px;top:${q.y.toFixed(1)}px">${i+1}</i>`; }).join('');
  }));
}

/* ---------- the map postcard on a page with no photos ----------
   A crop of the pixel map around the pin. Drawn when the page is about to show (it's a live canvas that sharpens as
   the map's pieces arrive), then kept as a picture so turning pages doesn't redraw it. */
const mapPics = new Map();
export function hydrateMaps(root){
  root.querySelectorAll('canvas.kb-map[data-map-venues]:not([data-drawn])').forEach(cv=>{ cv.dataset.drawn = '1'; hydrateSpreadMap(cv); });
  root.querySelectorAll('canvas.kb-map[data-map-venue]:not([data-drawn])').forEach(cv=>{
    const v = S.venue(cv.dataset.mapVenue); if (!v) return;
    cv.dataset.drawn = '1';
    const key = v.id + '|' + document.documentElement.dataset.theme;
    if (mapPics.has(key)){ swap(cv, mapPics.get(key)); return; }
    MAP.whenReady(()=>requestAnimationFrame(()=>{
      if (!cv.isConnected) return;
      let tries = 0;
      const draw = ()=>{ if (!cv.isConnected) return; if (!MAP.drawSnapshot(cv, MAP.placeWorld(v), 7) && ++tries < 40) return setTimeout(draw, 150);
        // keep the sharpened picture once the pieces have had a moment to arrive
        setTimeout(()=>{ try{ const url = cv.toDataURL('image/webp', 0.85); mapPics.set(key, url); }catch(_){} }, 1800); };
      draw();
    }));
  });
}
function swap(cv, url){ const img = new Image(); img.className = 'kb-map'; img.alt = cv.getAttribute('aria-label') || ''; img.src = url; cv.replaceWith(img); }

/* ---------- the hard cover ---------- */
const LIGHT_TINTS = ['#f2cfb4','#fdae7e','#e5a93c'];
// a kind book's automatic cover: its stamp colour and icon
export function coverLook(b){
  if (b.kind==='kind'){ const c = catById(b.cat) || CATEGORIES[0]; return { tint:b.tint || c.color, title:b.title || c.label, pin:b.pin || c.id }; }
  // your own book is your journal (it was "Koko • Vol. 1"; a name you chose stays)
  const journal = b.kind==='personal' && (!b.title || / • Vol\. 1$/.test(b.title));
  return { tint:b.tint || '#8B5A2B', title:journal ? 'Your journal' : b.title, pin:b.pin || 'coffee' };
}
export function coverHTML(b, count, photos){
  const look = coverLook(b);
  const cover = b.coverPhotoId && S.photo(b.coverPhotoId);
  const light = LIGHT_TINTS.includes(look.tint);
  const zc = {}; (photos||[]).forEach(p=>{ const zz = S.venue(p.venueId)?.zone; if (zz) zc[zz] = (zc[zz]||0) + 1; });
  const zs = Object.keys(zc).sort((a,c)=>zc[c]-zc[a]).slice(0,2);
  const me = S.me(), crew = b.kind==='crew' ? S.myCrews().find(c=>c.id===b.crewId) : S.myCrew();
  const by = b.byline || (b.kind==='crew'&&crew ? `${crew.name} • shared journal` : b.kind==='kind' ? `Every ${look.title.toLowerCase()} stop, by @${me.handle}` : `Picked by @${me.handle}${crew?` • ${crew.name}`:''}`);
  return `<div class="cover ${esc(b.texture||'leather')}" style="background-color:${esc(look.tint)};${light?'color:var(--ink)':''}">
    ${cover?`<span class="cv-photo" style="background-image:url('${S.photoURL(cover)}')"></span>`:''}
    <span class="cv-count">${count}</span>
    <h2 class="cv-title">${esc(look.title)}</h2><span class="cv-rule"></span>
    <span class="cv-by">${esc(by)}</span>
    <span class="cv-pin">${iconSvg(look.pin,'#7e5700')}</span>
    <span class="cv-geo">${esc(zs.map(zoneLabel).join(' • ')||APP.city)}</span>
  </div>`;
}
