// The scrapbook, screen by screen, for a design review: 390 wide, light (and dark for a few), made-up local data.
//   node tests/e2e/scrapshots.mjs <base url> <folder>
import fs from 'fs'; import { pathToFileURL } from 'url';
const puppeteer = (await import(pathToFileURL('C:/Users/rkhan/DubaiMap/tests/e2e/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js').href)).default;
const [,, BASEURL = 'http://localhost:5174/', OUT = 'notes/scrap'] = process.argv;
fs.mkdirSync(OUT, { recursive: true });
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const errs = [];
for (const theme of ['light', 'dark']){
  const p = await b.newPage(); p.on('pageerror', e=>errs.push(e.message));
  await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: theme }]);
  const BASE = BASEURL + '?local&still';
  const shot = async (n, full) => { await p.evaluate(t => { document.documentElement.dataset.theme = t; }, theme); await sleep(400);
    if (full){ const h = await p.evaluate(()=>{ const s = [...document.querySelectorAll('#screens .screen')].pop(); return s ? Math.min(3200, Math.max(844, s.scrollHeight)) : 844; }); await p.setViewport({ width:390, height:h, isMobile:true, hasTouch:true }); await sleep(500); }
    await p.screenshot({ path: `${OUT}/${n}-${theme}.jpg`, type: 'jpeg', quality: 72 });
    if (full){ await p.setViewport({ width:390, height:844, isMobile:true, hasTouch:true }); await sleep(300); } };
  const fresh = async () => { await p.goto(BASE, { waitUntil: 'networkidle0' }); await sleep(2200); };
  const run = async (n, fn, wait = 1400, full = false) => { await fresh(); try{ await p.evaluate(fn); }catch(e){ console.log(n, e.message.split('\n')[0]); } await sleep(wait); await shot(n, full); };
  // a brand-new person: the empty shelf
  await p.goto(BASE, { waitUntil: 'networkidle0' });
  await p.evaluate(async () => { localStorage.clear(); const S = await import('/store.js'); S.signIn({ email: 'new@example.test' }); S.updateMe({ handle: 'newbie', name: 'Newbie', onboarded: true }); S.setFlag('coachDone'); S.setFlag('tourDone'); S.flush(); });
  await run('01-shelf-new', async ()=>{ document.querySelector('#nav [data-tab="shelf"]').click(); }, 1400, true);
  // someone with a crew and a few months of visits
  await p.goto(BASE + '&x=1', { waitUntil: 'networkidle0' });
  await p.evaluate(async () => { localStorage.clear(); const S = await import('/store.js'); S.signIn({ email: 'r@example.test' }); S.updateMe({ handle: 'rahim', name: 'Rahim', onboarded: true }); await S.setDemo(true); S.setFlag('coachDone'); S.setFlag('tourDone');
    S.venues().slice(0, 9).forEach((v, i)=>S.addEntry({ venueId:v.id, rating:3 + (i % 3), notes:i % 2 ? 'Back again for the karak' : '', date:`2026-${String(9 + (i % 3)).padStart(2, '0')}-${String(3 + i * 2).padStart(2, '0')}`, crewIds:[S.myCrew().id], createdAt:Date.now() - (i + 1) * 864e5 * 6 }));
    S.flush(); });
  await run('02-shelf', async ()=>{ document.querySelector('#nav [data-tab="shelf"]').click(); }, 1500, true);
  await run('03-book-journal', async ()=>{ const S = await import('/store.js'), { go } = await import('/go.js'); go.book(S.shelf().everything.id); }, 3500);
  await run('04-book-crew', async ()=>{ const S = await import('/store.js'), { go } = await import('/go.js'); go.book(S.shelf().crews[0].id); }, 3500);
  await run('05-this-month-open', async ()=>{ document.querySelector('#nav [data-tab="shelf"]').click(); await new Promise(r=>setTimeout(r, 1200)); document.querySelector('[data-month-book]').click(); }, 3500);
  await run('06-book-menu', async ()=>{ const S = await import('/store.js'), { go } = await import('/go.js'); go.book(S.shelf().crews[0].id); await new Promise(r=>setTimeout(r, 2500)); document.querySelector('#bkMenu').click(); }, 1200);
  await run('07-older-books', async ()=>{ document.querySelector('#nav [data-tab="shelf"]').click(); await new Promise(r=>setTimeout(r, 1200)); document.querySelector('#shMore').click(); }, 1200);
  await run('08-cover', async ()=>{ const S = await import('/store.js'), { go } = await import('/go.js'); go.cover(S.shelf().everything.id); }, 1500, true);
  await run('09-decorate', async ()=>{ const S = await import('/store.js'), { go } = await import('/go.js'); go.book(S.shelf().crews[0].id); await new Promise(r=>setTimeout(r, 3000)); const w = document.querySelector('#kbWand:not([hidden])'); w && w.click(); }, 1500);
  await run('10-old-kind-book', async ()=>{ const S = await import('/store.js'), { go } = await import('/go.js'); const P = await import('/pages.js'); const k = P.kindCounts(S.me().id, S.pagesWorld())[0]; go.book(S.kindBook(k.cat).id); }, 3000);
  await run('11-page-viewer', async ()=>{ const S = await import('/store.js'), { go } = await import('/go.js'); const ph = S.photos({})[0]; go.viewer([ph.id], 0); }, 1400);
  await run('12-tagged-empty', async ()=>{ const S = await import('/store.js'), { go } = await import('/go.js'); const t = S.shelf().tagged; t ? go.book(t.id) : null; }, 2000);
  // a visit page: a friend's with photos (React, Sticker), and yours with no photo yet (the drawn card, Add a photo)
  const turnTo = async (want)=>{ for (let k = 0; k < 12; k++){ if (await p.evaluate(want)) return; await p.evaluate(()=>document.querySelector('#screens .screen.in:last-of-type [data-kb="prev"]').click()); await sleep(1300); } };
  await run('13-visit-photos', async ()=>{ const S = await import('/store.js'), { go } = await import('/go.js'); go.book(S.shelf().crews[0].id); }, 3500);
  await turnTo(()=>{ const s = document.querySelector('#screens .screen.in:last-of-type'); return !!s.querySelector('.kb-page.open.layout-hero') && !s.querySelector('#kbReact').hidden; }); await shot('13-visit-photos');
  await p.evaluate(()=>document.querySelector('#screens .screen.in:last-of-type #kbReact').click()); await sleep(700); await shot('14-visit-reacted');
  await run('15-visit-drawn', async ()=>{ const S = await import('/store.js'), { go } = await import('/go.js'); const mine = S.entries({ userId:S.me().id, kind:'visit' }).sort((a, c)=>c.date.localeCompare(a.date))[0]; go.book(S.shelf().crews[0].id, { pageId:'x|'+mine.id }); }, 3500);
  await run('16-sticker-tray', async ()=>{ const S = await import('/store.js'), { go } = await import('/go.js'); go.book(S.shelf().crews[0].id); await new Promise(r=>setTimeout(r, 3000)); document.querySelector('#screens .screen.in:last-of-type [data-kb="prev"]').click(); await new Promise(r=>setTimeout(r, 1400)); document.querySelector('#kbWand').click(); }, 1500);
  // a month's cover: this month (live) and a finished one (its closing stamp)
  await run('17-month-cover', async ()=>{ const S = await import('/store.js'), { go } = await import('/go.js'); const sp = S.spreadsOf(S.myCrew()).slice(-1)[0]; go.bookPage(S.shelf().crews[0].id, 'spread|'+sp.id+'|L'); }, 3500);
  await run('18-month-done', async ()=>{ const S = await import('/store.js'), { go } = await import('/go.js'); const sp = S.spreadsOf(S.myCrew()).filter(s=>s.dropped).slice(-1)[0]; go.bookPage(S.shelf().crews[0].id, 'spread|'+sp.id+'|L'); }, 3500);
  await p.close();
}
await b.close();
console.log('saved to', OUT, 'errors:', errs.length, errs.slice(0, 3));
