// Camera-first check-in: on a phone, + opens the camera; the photo, then the nearest place, then who sees it.
// Cancelling the camera falls back to the search-first check-in; with the setting off (or on a computer) + goes
// straight to search. Test browsers normally take the search path (navigator.webdriver), so this one presents
// itself as a person's phone and answers the camera with a fixture photo.
//   node shot.mjs camera 390 light
import path from 'path';
export default async function camera(h){
  const p = h.page;
  const step = async (name, fn)=>{ try{ await fn(); console.log('ok  ', name); } catch(e){ console.log('FAIL', name, '-', (e.message||'').split('\n')[0]); await h.shot('camfail-'+name.replace(/\W+/g,'-')); } };
  const text = ()=>h.js(()=>document.querySelector('#screens')?.innerText || '');
  await p.evaluateOnNewDocument(()=>{ Object.defineProperty(navigator, 'webdriver', { get:()=>false }); });
  await h.seed({ mode:'crew' });
  await step('off by default: + goes to search (with Add from a link) until the camera is turned on in Settings', async ()=>{
    const P = await h.js(async ()=>{ const P = await import('/prefs.js'); return P.prefs().camera; });
    if (P !== false) throw new Error('camera on by default');
    await h.js(async ()=>{ const P = await import('/prefs.js'); P.setPref('camera', true); });
  });
  // a café with an exact pin; stand 20 m from it
  const v = await h.js(async ()=>{ const S = await import('/store.js'); const v = S.addVenue({ name:'Camera Test Café', zone:'jumeirah', categories:['cafe'], lat:25.2031, lng:55.2502 }); S.flush(); return { id:v.id, lat:v.lat, lng:v.lng }; });
  await h.load(`at=${v.lat + 0.0002},${v.lng},12`);
  // the camera opens from the scrapbook and the guide (a real tap is needed for a file input); + never opens it
  const addTrigger = ()=>h.js(async ()=>{ const { go } = await import('/go.js'); const b = document.createElement('button'); b.id = 'camTrigger'; b.textContent = 'cam';
    b.style.cssText = 'position:fixed;left:0;top:0;width:60px;height:60px;z-index:99999'; b.onclick = ()=>go.quickCheckin(); document.body.appendChild(b); });
  await addTrigger();
  const before = await h.js(async ()=>{ const S = await import('/store.js'); return S.entries({ userId:S.me().id, kind:'visit' }).length; });

  await step('+ opens quick add (search), never the camera, even with the camera setting on', async ()=>{
    await p.click('#navLog'); await h.sleep(900);
    if (!(await h.js(()=>!!document.querySelector('#logQ')))) throw new Error('no search');
    await h.load(`at=${v.lat + 0.0002},${v.lng},12`); await addTrigger();
  });
  await step('camera-first check-in opens the camera, not search', async ()=>{
    const [chooser] = await Promise.all([p.waitForFileChooser({ timeout:4000 }), p.click('#camTrigger')]);
    if (!chooser.isMultiple && !(await h.js(()=>!!document.querySelector('input[type=file][capture]')))) throw new Error('not a camera input');
    await chooser.accept([path.resolve('fixture.jpg')]); await h.sleep(1500);
  });
  await step('the photo stays on screen; the nearest place comes first', async ()=>{
    const t = await text();
    if (!/Where are you\?/.test(t)) throw new Error(t.slice(0, 120));
    for (let k = 0; k < 20 && !(await h.js(()=>!!document.querySelector('#camList [data-v]'))); k++) await h.sleep(200);
    const r = await h.js(()=>({ photo:!!document.querySelector('.cam-photo img'), first:document.querySelector('#camList [data-v]')?.innerText || '' }));
    await h.shot('cam-1-where');
    if (!r.photo || !/Camera Test Café/.test(r.first) || !/20 m|10 m|30 m/.test(r.first)) throw new Error(JSON.stringify(r));
  });
  await step('tap the place: the save step opens with the photo in', async ()=>{
    await h.js(()=>document.querySelector('#camList [data-v]').click()); await h.sleep(1500);
    const t = await text();
    await h.shot('cam-2-save');
    if (!/Camera Test Café/.test(t) || !/1 of \d+/.test(t)) throw new Error(t.slice(0, 200));
  });
  await step('one more tap (the crew) saves the visit with its photo', async ()=>{
    await h.js(()=>document.querySelector('[data-save]:not([data-save="me"])').click()); await h.sleep(2500);
    const r = await h.js(async ()=>{ const S = await import('/store.js'); const es = S.entries({ userId:S.me().id, kind:'visit' }).sort((a,b)=>b.createdAt-a.createdAt); const e = es[0];
      return { n:es.length, venue:S.venue(e.venueId)?.name, photos:S.photos({ entryId:e.id }).length, private:e.private }; });
    if (r.n !== before + 1 || r.venue !== 'Camera Test Café' || r.photos !== 1 || r.private) throw new Error(JSON.stringify(r));
  });
  await step('cancel the camera: search-first check-in instead', async ()=>{
    await h.load(`at=${v.lat},${v.lng},12`); await addTrigger();
    const [chooser] = await Promise.all([p.waitForFileChooser({ timeout:4000 }), p.click('#camTrigger')]);
    await chooser.cancel(); await h.sleep(1500);
    if (!(await h.js(()=>!!document.querySelector('#logQ')))) throw new Error('no search after cancel');
  });
  await step('camera off in Settings: check-in goes straight to search', async ()=>{
    await h.js(async ()=>{ const P = await import('/prefs.js'); P.setPref('camera', false); });
    await h.load(); await addTrigger();
    await p.click('#camTrigger'); await h.sleep(900);
    if (!(await h.js(()=>!!document.querySelector('#logQ')))) throw new Error('no search');
    await h.js(async ()=>{ const P = await import('/prefs.js'); P.setPref('camera', true); });
  });
}
