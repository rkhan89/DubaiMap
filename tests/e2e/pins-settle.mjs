// Pins: dots while the map moves, squares once it settles (map.js, the PIN_* constants at the top).
//   node tests/e2e/pins-settle.mjs [base url] [shots folder]
import { pathToFileURL } from 'url';
const puppeteer = (await import(pathToFileURL('C:/Users/rkhan/DubaiMap/tests/e2e/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js').href)).default;
const [,, BASEURL = 'http://localhost:5174/', OUT = ''] = process.argv;
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new' });
const p = await b.newPage(); await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
const errs = []; p.on('pageerror', e=>errs.push(e.message));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const BASE = BASEURL + '?local';   // not ?still: this test is about the motion
await p.goto(BASE, { waitUntil: 'networkidle0' });
await p.evaluate(async () => { localStorage.clear(); const S = await import('/store.js'); S.signIn({ email: 'r@example.test' }); S.updateMe({ handle: 'rahim', name: 'Rahim', onboarded: true }); await S.setDemo(true); S.setFlag('coachDone'); S.setFlag('tourDone');
  S.venues().slice(0, 3).forEach(v=>S.addEntry({ venueId:v.id, rating:4 }));   // three of your own, for Me
  localStorage.setItem('bites-scope', JSON.stringify({ mode:'crew' })); S.flush(); });
await p.goto(BASE, { waitUntil: 'networkidle0' }); await sleep(2500);
await p.evaluate(async ()=>{ const MAP = await import('/map.js'); MAP.flyToWorld(MAP.placeWorld({ lat:25.21, lng:55.27 }), 6.5); }); await sleep(2500);
const res = []; const ok = (n, c, i) => res.push((c ? 'ok   ' : 'FAIL ') + n + (i !== undefined ? '  ' + JSON.stringify(i) : ''));
const shot = async n => { if (OUT) await p.screenshot({ path: `${OUT}/${n}.png` }); };
const state = () => p.evaluate(()=>{ const L = document.querySelector('.stamps-layer'); const s = [...L.querySelectorAll('.stamp-anchor.is-single')].filter(a=>{ const r = a.getBoundingClientRect(); return r.x > 0 && r.x < innerWidth && r.y > 60 && r.y < innerHeight - 200; });
  const sq = s.filter(a=>!a.classList.contains('pin-dot'));
  return { moving:L.classList.contains('pins-moving'), singles:s.length, open:sq.length, widths:s.slice(0, 6).map(a=>Math.round(a.querySelector('.stamp').getBoundingClientRect().width)),
    dotFill: s[0] ? getComputedStyle(s[0].querySelector('.st-paper')).backgroundColor : '', delays:sq.slice(0, 14).map(a=>+a.style.getPropertyValue('--pin-i')) }; });
let s = await state();
ok('settled after load: pins are open squares', !s.moving && s.open > 0 && s.widths.some(w=>w >= 40), s);
await shot('pins-1-settled');
// drag: during the move every pin is a dot
await p.touchscreen.touchStart(195, 420);
for (let i = 1; i <= 10; i++){ await p.touchscreen.touchMove(195 - i * 8, 420 - i * 5); await sleep(16); }
await sleep(220);
s = await state();
ok('while dragging: every pin collapses to a 14 px dot', s.moving && s.widths.every(w=>w <= 16), s);
await shot('pins-2-moving');
await p.touchscreen.touchEnd(); await sleep(120);
s = await state(); ok('120 ms after letting go: still dots (waits for the map to settle)', s.moving, s.moving);
await sleep(1200);
s = await state();
ok('settled again: squares, opening outward from the middle (stagger capped at 12)', !s.moving && s.widths.some(w=>w >= 40) && Math.max(...s.delays) <= 12, s);
// interrupt: start dragging while pins are mid-opening; sampled every frame, the size never jumps
await p.touchscreen.touchStart(200, 430); await p.touchscreen.touchMove(190, 425); await sleep(160); await p.touchscreen.touchEnd();
await p.evaluate(()=>{ window.__w = []; window.__el = null; const t0 = performance.now();
  // follow one pin (the first that opens) the whole time
  const tick = ()=>{ if (!window.__el || !window.__el.isConnected) window.__el = document.querySelector('.stamps-layer .stamp-anchor.is-single:not(.pin-dot) .stamp');
    const e = window.__el; if (e && e.isConnected) window.__w.push(Math.round(e.getBoundingClientRect().width)); else window.__w.push(-1);
    if (performance.now() - t0 < 900) requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
await sleep(330);                                   // settle (200 ms), then partway into opening
await p.touchscreen.touchStart(200, 430); for (let i = 1; i <= 6; i++){ await p.touchscreen.touchMove(200 - i * 6, 430 - i * 3); await sleep(16); }
await sleep(500);
const ws = (await p.evaluate(()=>window.__w)); console.log('widths per frame:', ws.join(' '));
const jumps = ws.slice(1).map((w, i)=>Math.abs(w - ws[i])), peak = Math.max(...ws), peakAt = ws.indexOf(peak);
ok('interrupted mid-opening: it reverses from where it was, no frame jumps more than 12 px', jumps.length > 10 && Math.max(...jumps) <= 12 && ws[ws.length - 1] <= 16 && peak < 46, { maxJump:Math.max(...jumps), peak, frames:ws.length, last:ws[ws.length - 1] });
await p.touchscreen.touchEnd(); await sleep(1600);
// a dot's tap area: tap 15 px off a dot's centre while moving pins are dots
const target = await p.evaluate(()=>{ const a = [...document.querySelectorAll('.stamps-layer .stamp-anchor.is-single.pin-dot, .stamps-layer .stamp-anchor.is-single')][0]; a.classList.add('pin-dot'); const r = a.querySelector('.stamp').getBoundingClientRect(); return { x:r.x + r.width / 2, y:r.y + r.height / 2, w:r.width, id:a._cl ? a._cl.items[0].id : '' }; });
await sleep(250);
const t2 = await p.evaluate(()=>{ const a = document.querySelector('.stamps-layer .stamp-anchor.is-single.pin-dot'); const r = a.querySelector('.stamp').getBoundingClientRect(); return { x:r.x + r.width / 2, y:r.y + r.height / 2, w:r.width }; });
const hit = await p.evaluate((x, y)=>!!document.elementFromPoint(x, y)?.closest('.stamp-anchor'), t2.x + 15, t2.y);
ok('a dot takes a tap 15 px from its centre (44 px tap area)', t2.w <= 16 && hit, { dot:t2.w, hit });
// room: no two open squares overlap
const overlap = await p.evaluate(()=>{ const r = [...document.querySelectorAll('.stamps-layer .stamp-anchor.is-single:not(.pin-dot) .stamp')].map(e=>e.getBoundingClientRect()).filter(r=>r.width > 30);
  for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++){ const a = r[i], c = r[j]; if (a.left < c.right - 2 && c.left < a.right - 2 && a.top < c.bottom - 2 && c.top < a.bottom - 2) return true; } return false; });
ok('no two open pins overlap (a crowded one stays a dot)', !overlap);
// Me: every pin in my colour (fit the map to my own places first)
await p.evaluate(()=>document.querySelector('#lMode [data-v="me"]')?.click()); await sleep(900);
await p.evaluate(async ()=>{ const S = await import('/store.js'), MAP = await import('/map.js'); const e = S.entries({ userId:S.me().id, kind:'visit' })[0]; if (e) MAP.flyToWorld(MAP.placeWorld(S.venue(e.venueId)), 6.5); }); await sleep(2200);
const fills = await p.evaluate(async ()=>{ const S = await import('/store.js'), P = await import('/pincolor.js'); const mine = P.colorOf(S.me().id).toLowerCase();
  const rings = [...document.querySelectorAll('.stamps-layer .stamp-anchor.is-single .stamp')].map(e=>(e.style.getPropertyValue('--ring') || '').toLowerCase());
  return { mine, rings:[...new Set(rings)], mode:document.querySelector('#lMode .on')?.dataset.v, anchors:[...document.querySelectorAll('.stamps-layer .stamp-anchor')].map(a=>a.className).slice(0,5), myVisits:S.entries({ userId:S.me().id, kind:'visit' }).length }; });
ok('Me: every pin is my colour', fills.rings.length >= 1 && fills.rings.every(r=>r === fills.mine), fills);
await shot('pins-3-me');
ok('no page errors', errs.length === 0, errs.slice(0, 3));
console.log(res.join('\n'));
await b.close();
