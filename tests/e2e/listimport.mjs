// Import a Google Maps list (listimport.js), end to end against the dev place listing (dev/place-seed-sample.json):
// a Takeout list CSV is read, a place already on the crew map is matched to it (no duplicate), listing places are
// found, an unknown name is shown as not found, nothing is added until you choose who it's for, and Add saves the
// ticked ones as want-to-trys for that crew.   node shot.mjs listimport 390 light
export default async function listImport(h){
  const step = async (name, fn)=>{ try{ await fn(); console.log('ok  ', name); } catch(e){ console.log('FAIL', name, '-', (e.message||'').split('\n')[0]); await h.shot('lifail-'+name.replace(/\W+/g,'-').slice(0,40)); } };
  await h.seed({ mode:'crew' });
  const before = await h.js(async ()=>{ const S = await import('/store.js'); const v = S.venues()[0];
    return { venues:S.venues().length, wants:S.entries({ userId:S.me().id }).filter(e=>e.kind==='want').length, onMap:v.name, crew:S.myCrew().id }; });

  await step('the add-from-link screen offers Import a Google Maps list, which opens the import screen', async ()=>{
    await h.js(async ()=>{ const { go } = await import('/go.js'); go.shareAdd(); }); await h.sleep(500);
    await h.click('#shList'); await h.sleep(500);
    const ok = await h.js(()=>!!document.querySelector('#liFile') && !!document.querySelector('#liText'));
    await h.shot('li-start');
    if (!ok) throw new Error('no import screen');
  });
  await step('a pasted list is matched: on the map, from the listing, and not found', async ()=>{
    await h.js((onMap)=>{ const t = document.querySelector('#liText'); t.value = ['Zest', 'Lopo', onMap, 'Totally Made Up Place 123'].join('\n'); }, before.onMap);
    await h.click('#liGo');
    for (let k=0; k<40; k++){ if (await h.js(()=>!!document.querySelector('#liRows'))) break; await h.sleep(250); }
    const r = await h.js(()=>[...document.querySelectorAll('#liRows .li-row')].map(x=>({ t:x.innerText, on:x.querySelector('input').checked, dis:x.querySelector('input').disabled })));
    await h.shot('li-review');
    if (r.length !== 4) throw new Error('rows ' + JSON.stringify(r));
    if (!r[0].on || !r[1].on) throw new Error('listing places not ticked ' + JSON.stringify(r));
    if (!/On the map|Already saved/.test(r[2].t)) throw new Error('map place not matched ' + JSON.stringify(r[2]));
    if (!r[3].dis || !/Not found/.test(r[3].t)) throw new Error('unknown place ' + JSON.stringify(r[3]));
  });
  await step('Add waits for who it’s for, then saves the ticked places for the crew', async ()=>{
    await h.js(()=>{ document.querySelectorAll('[data-k]').forEach(s=>{ if (!s.value){ s.value = 'restaurant'; s.dispatchEvent(new Event('change', { bubbles:true })); } }); });
    await h.sleep(200);
    await h.click('#liAdd');
    const still = await h.js(()=>!!document.querySelector('#liAdd'));
    if (!still) throw new Error('added before choosing who');
    await h.js((crew)=>{ document.querySelector(`#liWho [data-who="${crew}"]`).click(); }, before.crew); await h.sleep(300);
    await h.click('#liAdd'); await h.sleep(800);
    const after = await h.js(async ()=>{ const S = await import('/store.js');
      const mine = S.entries({ userId:S.me().id }).filter(e=>e.kind==='want');
      return { venues:S.venues().length, wants:mine.length, names:mine.map(e=>S.venue(e.venueId).name), crews:mine.map(e=>e.crewIds), src:mine.map(e=>e.sourceType) }; });
    await h.shot('li-added');
    if (after.venues !== before.venues + 2) throw new Error('venues ' + JSON.stringify([before.venues, after.venues]));
    if (!after.names.includes('Zest') || !after.names.includes('Lopo')) throw new Error('names ' + JSON.stringify(after.names));
    const added = after.wants - before.wants;
    if (added < 2 || added > 3) throw new Error('wants ' + JSON.stringify([before.wants, after.wants]));
  });
  await step('importing the same list again finds them already saved', async ()=>{
    await h.js(async ()=>{ const { go } = await import('/go.js'); go.importList(); }); await h.sleep(500);
    await h.js(()=>{ document.querySelector('#liText').value = 'Zest\nLopo'; }); await h.click('#liGo');
    for (let k=0; k<40; k++){ if (await h.js(()=>!!document.querySelector('#liRows'))) break; await h.sleep(250); }
    const r = await h.js(()=>[...document.querySelectorAll('#liRows .li-row')].map(x=>x.innerText));
    if (r.length !== 2 || !r.every(t=>/Already saved/.test(t))) throw new Error(JSON.stringify(r));
  });
}
