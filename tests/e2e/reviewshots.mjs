// A walk through Koko as it is, for a design review: every main screen at 390 (light, and dark for the key ones),
// with the made-up sample crew. Signed out first (welcome), then signed in.
//   node tests/e2e/reviewshots.mjs <base url> <folder>
import fs from 'fs'; import { pathToFileURL } from 'url';
const puppeteer = (await import(pathToFileURL('C:/Users/rkhan/DubaiMap/tests/e2e/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js').href)).default;
const [,, BASEURL = 'http://localhost:5174/', OUT = 'notes/review'] = process.argv;
fs.mkdirSync(OUT, { recursive: true });
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const errs = [];
for (const theme of ['light', 'dark']){
  const p = await b.newPage(); p.on('pageerror', e=>errs.push(e.message));
  await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: theme }]);
  const BASE = BASEURL + '?local&still';
  const shot = async n => { await p.evaluate(t => { document.documentElement.dataset.theme = t; }, theme); await sleep(300); await p.screenshot({ path: `${OUT}/${n}-${theme}.jpg`, type: 'jpeg', quality: 70 }); };
  // each screen starts from a fresh load (closing screens steps back through history, which would leave the app)
  const fresh = async () => { await p.goto(BASE, { waitUntil: 'networkidle0' }); await sleep(2200); };
  const run = async (n, fn, wait = 1200, reload = true) => { if (reload) await fresh(); try{ await p.evaluate(fn); }catch(e){ console.log(n, e.message.split('\n')[0]); } await sleep(wait); await shot(n); };
  // signed out
  await p.goto(BASE, { waitUntil: 'networkidle0' }); await p.evaluate(()=>localStorage.clear());
  await p.goto(BASE, { waitUntil: 'networkidle0' }); await sleep(3000); await shot('01-welcome');
  // signed in with the sample crew
  await p.evaluate(async theme => { const S = await import('/store.js'); S.signIn({ email: 'r@example.test' }); S.updateMe({ handle: 'rahim', name: 'Rahim', onboarded: true }); await S.setDemo(true); S.setFlag('coachDone'); S.setFlag('tourDone'); if (S.setPref) S.setPref('theme', theme); localStorage.setItem('bites-scope', JSON.stringify({ mode: 'crew' })); S.flush(); }, theme);
  await p.goto(BASE, { waitUntil: 'networkidle0' }); await sleep(3000);
  await shot('02-map');
  await run('03-pin-card', async ()=>{ const S = await import('/store.js'), { go } = await import('/go.js'); go.showOnMap(S.venues().find(v=>v.name==='Ravi Restaurant').id); }, 1800);
  await run('04-sheet-half', ()=>document.querySelector('.ms-grab').click(), 900);
  await run('05-sheet-full', ()=>document.querySelector('.ms-grab').click(), 900, false);
  await run('06-place', async ()=>{ const S = await import('/store.js'), { go } = await import('/go.js'); go.place(S.venues().find(v=>v.name==='Ravi Restaurant').id); }, 1500);
  await run('07-checkin-search', async ()=>{ const { go } = await import('/go.js'); document.querySelector('#navLog').click(); }, 1200);
  await run('08-checkin-place', async ()=>{ const { go } = await import('/go.js'), S = await import('/store.js'); go.log({ venueId:S.venues().find(v=>v.name==='Ravi Restaurant').id }); }, 1500);
  await run('09-crew', async ()=>{ const { go } = await import('/go.js'); document.querySelector('#nav [data-tab="crew"]').click(); }, 1300);
  await run('10-bell', async ()=>{ const { go } = await import('/go.js'); go.activity(); }, 1200);
  await run('11-scrapbook', async ()=>{ const { go } = await import('/go.js'); document.querySelector('#nav [data-tab="shelf"]').click(); }, 1500);
  await run('12-book', async ()=>{ const S = await import('/store.js'), { go } = await import('/go.js'); go.book(S.shelf().crews[0].id); }, 3000);
  await run('13-critters', async ()=>{ const { go } = await import('/go.js'); go.critters(); }, 1300);
  await run('14-you', async ()=>{ const { go } = await import('/go.js'); document.querySelector('.nav-you').click(); }, 1300);
  await run('15-add-link', async ()=>{ const { go } = await import('/go.js'); go.shareAdd(); }, 1200);
  await p.close();
}
await b.close();
console.log('saved to', OUT, 'errors:', errs.length, errs.slice(0, 3));
