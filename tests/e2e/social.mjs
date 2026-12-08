// Reactions, report and block, and the first run (local mode: made-up data, nothing reaches the server).
//   node shot.mjs social 390 light
export default async function social(h){
  const step = async (name, fn)=>{ try{ await fn(); console.log('ok  ', name); } catch(e){ console.log('FAIL', name, '-', (e.message||'').split('\n')[0]); await h.shot('soc-fail-'+name.replace(/\W+/g,'-')); } };
  const text = ()=>h.js(()=>[...document.querySelectorAll('#screens .screen')].pop()?.innerText || '');
  const sheet = ()=>h.js(()=>[...document.querySelectorAll('.sheet')].pop()?.innerText || '');
  await h.seed({ mode:'crew' });
  const ids = await h.js(async ()=>{ const S = await import('/store.js'); const v = S.venues().find(x=>x.name==='Ravi Restaurant'); const k = S.crewMembers().find(u=>u.handle==='kabir'); return { v:v.id, kabir:k.id }; });
  const openRavi = async ()=>{ await h.js(async id=>{ const { go } = await import('/go.js'); go.place(id); }, ids.v); await h.sleep(1100); };

  await step('a friend\'s visit has Love it and I want to go; your own has none', async ()=>{
    await openRavi();
    const r = await h.js(()=>({ rx:document.querySelectorAll('.review [data-rx]').length, more:document.querySelectorAll('.review [data-vmenu]').length }));
    await h.shot('soc-1-place');
    if (r.rx < 2 || r.more < 1) throw new Error(JSON.stringify(r));
  });
  await step('Love it toggles on and off', async ()=>{
    const sel = '.review [data-rk="love"]';
    await h.js(s=>document.querySelector(s).click(), sel); await h.sleep(400);
    const on = await h.js(s=>document.querySelector(s).getAttribute('aria-pressed'), sel);
    await h.js(s=>document.querySelector(s).click(), sel); await h.sleep(400);
    const off = await h.js(s=>document.querySelector(s).getAttribute('aria-pressed'), sel);
    if (on !== 'true' || off !== 'false') throw new Error(on + ' ' + off);
  });
  await step('I want to go saves a place you haven’t been to, just for you (and says so only then)', async ()=>{
    await h.js(()=>document.querySelector('.review [data-rk="want"]').click()); await h.sleep(500);
    const said = await h.js(()=>document.querySelector('#toast.show, #toast.in')?.innerText || '');
    if (/Saved to try/.test(said)) throw new Error('said saved for a place you have been to');
    const other = await h.js(async ()=>{ const S = await import('/store.js'), me = S.me().id;
      const e = S.entries({ kind:'visit' }).find(x=>x.userId !== me && !S.entries({ venueId:x.venueId, userId:me }).length); return e && { id:e.id, v:e.venueId }; });
    await h.js(async id=>{ const { go } = await import('/go.js'); go.place(id); }, other.v); await h.sleep(1000);
    await h.js(()=>[...document.querySelectorAll('#screens .screen')].pop().querySelector('.review [data-rk="want"]').click()); await h.sleep(500);
    const r = await h.js(async id=>{ const S = await import('/store.js'); const w = S.entries({ venueId:id, userId:S.me().id, kind:'want' })[0]; return w ? { private:w.private } : null; }, other.v);
    if (!r || !r.private) throw new Error(JSON.stringify(r));
  });
  await step('a visit\'s ⋯: report it (a reason, then Send)', async ()=>{
    await h.js(()=>document.querySelector('.review [data-vmenu]').click()); await h.sleep(500);
    if (!/Report this visit/.test(await sheet())) throw new Error('no report row');
    await h.js(()=>document.querySelector('.sheet [data-x="flag-visit"]').click()); await h.sleep(600);
    const disabled = await h.js(()=>document.querySelector('#rpGo').disabled);
    await h.js(()=>document.querySelector('[data-reason="spam"]').click()); await h.sleep(200);
    await h.shot('soc-2-report');
    await h.js(()=>document.querySelector('#rpGo').click()); await h.sleep(500);
    if (!disabled || !/We’ll look at it/.test(await h.js(()=>document.querySelector('#toast')?.innerText || ''))) throw new Error('send without a reason, or no thanks');
  });
  await step('block Kabir from his profile: his visit disappears', async ()=>{
    await h.js(async id=>{ const { go } = await import('/go.js'); go.profile(id); }, ids.kabir); await h.sleep(900);
    await h.js(()=>document.querySelector('#prMore').click()); await h.sleep(500);
    await h.js(()=>document.querySelector('[data-safety="block"]').click()); await h.sleep(600);
    if (!/They can’t tag you/.test(await sheet())) throw new Error('no block explainer');
    await h.shot('soc-3-block');
    await h.js(()=>document.querySelector('#blGo').click()); await h.sleep(600);
    await openRavi();
    const t = await text();
    if (/Kabir/.test(t.split('Who’s been')[1] || '') ) throw new Error('Kabir still shows');
  });
  await step('Settings lists him under Blocked people; Unblock brings him back', async ()=>{
    await h.js(async ()=>{ const { go } = await import('/go.js'); go.settings(); }); await h.sleep(800);
    await h.js(()=>document.querySelector('[data-go="blocked"]').click()); await h.sleep(500);
    if (!/Kabir/.test(await sheet())) throw new Error('not listed');
    await h.js(()=>document.querySelector('[data-unblock]').click()); await h.sleep(400);
    const back = await h.js(async id=>{ const S = await import('/store.js'); return S.isBlocked(id); }, ids.kabir);
    if (back) throw new Error('still blocked');
  });
  await step('the crew member menu and a place\'s ⋯ have Report', async ()=>{
    await h.load();
    await h.js(()=>document.querySelector('#nav [data-tab="crew"]').click()); await h.sleep(900);
    await h.js(()=>document.querySelector('[data-member]').click()); await h.sleep(500);
    const m = await sheet();
    await openRavi(); await h.js(()=>document.querySelector('#pMore').click()); await h.sleep(500);
    const p = await sheet();
    if (!/Report/.test(m) || !/Block/.test(m) || !/Report this place/.test(p)) throw new Error(m.slice(0, 80) + ' | ' + p.slice(0, 80));
  });
  await step('Popular in Dubai: a place nobody in your crews has been shows with its own marker, tag and sheet row', async ()=>{
    // the list as the database would send it (made-up place; local mode has no server)
    await h.js(async ()=>{ const S = await import('/store.js'); S.setPopular([{ venueId:'pop-test-1', rank:1, name:'Popular Test Kitchen', zone:'jumeirah', lat:25.2101, lng:55.2552, categories:['restaurant'] }]); });
    await h.load(); await h.sleep(900);
    const sheetRow = await h.js(()=>document.querySelector('.pop-row')?.innerText || '');
    if (!/Popular Test Kitchen/.test(sheetRow)) throw new Error('no sheet row');
    await h.js(()=>document.querySelector('[data-pop="pop-test-1"]').click()); await h.sleep(1800);
    const r = await h.js(()=>({ peek:document.querySelector('#peek')?.innerText || '', marker:!!document.querySelector('.stamp.st-popular') }));
    await h.shot('soc-6-popular');
    if (!/Popular this month/.test(r.peek) || !r.marker) throw new Error(JSON.stringify(r));
  });
  await step('first run: the empty map says check in here, above the sheet', async ()=>{
    // reset from a page that doesn't run the app (the app saves its data again as it unloads)
    await h.page.goto(new URL('privacy.html', h.page.url()).href, { waitUntil:'networkidle0' });
    await h.js(async ()=>{ localStorage.clear(); indexedDB.deleteDatabase('bites-photos'); const S = await import('/store.js'); S.signIn({ email:'new@example.test' }); S.updateMe({ handle:'newbie', name:'Newbie', onboarded:true }); S.setFlag('tourDone'); S.flush(); });
    await h.load(); await h.sleep(800);
    const t = await h.js(()=>document.querySelector('#emptyMap')?.innerText || '');
    const gap = await h.js(()=>Math.round(document.querySelector('#mSheet').getBoundingClientRect().top - document.querySelector('#emptyMap').getBoundingClientRect().bottom));
    if (gap < 0) throw new Error('card behind the sheet by ' + (-gap) + ' px');
    await h.shot('soc-4-empty');
    if (!/Check in here/.test(t)) throw new Error(t.slice(0, 120));
  });
  await step('after your first visit: a card on the map asks for two friends; it never blocks a tap', async ()=>{
    const v = await h.js(async ()=>{ const S = await import('/store.js'); return S.addVenue({ name:'First Spot', zone:'karama', categories:['cafe'], lat:25.2420, lng:55.3010 }).id; });
    await h.js(async id=>{ const { go } = await import('/go.js'); go.log({ venueId:id }); }, v); await h.sleep(900);
    await h.js(()=>document.querySelector('[data-save]').click());
    for (let k = 0; k < 50 && !(await h.js(()=>!!document.querySelector('#inviteCard'))); k++) await h.sleep(250);
    await h.shot('soc-5-invite');
    const card = await h.js(()=>document.querySelector('#inviteCard')?.innerText || '');
    if (!/bring two friends/.test(card)) throw new Error('no invite card');
    // the Scrapbook tab still opens with the card up
    await h.js(()=>document.querySelector('#nav [data-tab="shelf"]').click()); await h.sleep(900);
    if (!(await h.js(()=>!![...document.querySelectorAll('#screens .screen')].find(s=>s.dataset.tab==='shelf')))) throw new Error('the tab tap was swallowed');
    await h.js(()=>document.querySelector('#nav [data-tab="map"]').click()); await h.sleep(600);
    await h.js(()=>document.querySelector('#inviteCard [data-i="close"]').click()); await h.sleep(300);
    const r = await h.js(async ()=>{ const S = await import('/store.js'); return { gone:!document.querySelector('#inviteCard'), shown:S.flag('inviteShown') }; });
    if (!r.gone || !r.shown) throw new Error(JSON.stringify(r));
  });
}
