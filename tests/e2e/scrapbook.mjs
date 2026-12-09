// The scrapbook: the tab (this month, a book per crew and your journal; older books behind ⋮), the book turned page by page
// (cover, paper pages, the pager), the List toggle, the cover editor's paper, and the Sounds switch.
//   node shot.mjs scrapbook 390 light
export default async function scrapbook(h){
  const step = async (name, fn)=>{ try{ await fn(); console.log('ok  ', name); } catch(e){ console.log('FAIL', name, '-', (e.message||'').split('\n')[0]); await h.shot('sbfail-'+name.replace(/\W+/g,'-').slice(0,40)); } };
  const expect = (cond, msg)=>{ if (!cond) throw new Error(msg); };
  const top = 'document.querySelector("#screens .screen.in:last-of-type")';
  await h.seed({ mode:'crew' });
  // a crewmate's visit with photos tags you, so you have a Tagged book and pages with photos
  await h.js(async ()=>{
    const S = await import('/store.js');
    const me = S.me(), e = S.entries().find(x=>x.userId!==me.id && S.photos({ entryId:x.id }).length);
    if (e) S.updateEntry(e.id, { taggedIds:[...(e.taggedIds||[]), me.id] });
    S.flush();
  });
  await step('the Scrapbook tab: this month on top, then a book per crew and your journal; nothing else', async ()=>{
    await h.click('[data-tab="shelf"]'); await h.sleep(900);
    const r = await h.js(()=>{ const s = document.querySelector('#screens .screen.in:last-of-type');
      return { month:!!s.querySelector('.tm-spread[data-month-book]'), books:[...s.querySelectorAll('.shelf-book b')].map(b=>b.textContent),
        old:['#shAlbum','#shImport','#shCritters','#shAllKinds','.spine','.shelf-strip','#shSearchHost'].filter(q=>s.querySelector(q)), more:!!s.querySelector('#shMore'), mag:!!s.querySelector('#bkSearch') }; });
    expect(r.month, 'no this-month spread');
    expect(r.books.includes('Your journal') && r.books.length >= 2, 'books '+JSON.stringify(r.books));
    expect(!r.old.length, 'old shelf pieces still there: '+r.old.join(' '));
    expect(r.more && r.mag, 'header: search and more');
    await h.shot('sb-shelf');
  });
  await step('the ⋮ keeps the older books readable (Tagged, kinds)', async ()=>{
    await h.click('#screens .screen.in:last-of-type #shMore'); await h.sleep(700);
    const r = await h.js(async ()=>{ const S=await import('/store.js'); return { rows:[...document.querySelectorAll('.sheet [data-old] .pr-name')].map(x=>x.textContent), tagged:!!S.shelf().tagged }; });
    expect(r.rows.length >= 2 && (!r.tagged || r.rows.includes('Tagged')), 'older books '+JSON.stringify(r));
    await h.shot('sb-older');
    await h.js(async ()=>{ const U=await import('/ui.js'); U.closeAll(); }); await h.sleep(500);
  });
  await step('this month opens the crew book on this month, as a book', async ()=>{
    await h.click('[data-tab="shelf"]'); await h.sleep(900);
    await h.js(()=>document.querySelector('#screens .screen.in:last-of-type [data-month-book]').click());
    for (let k = 0; k < 40 && !(await h.js(()=>/Page \d+ of/.test(document.querySelector('#screens .screen.in:last-of-type .kb-count')?.textContent||''))); k++) await h.sleep(250);
    const r = await h.js(()=>{ const s = document.querySelector('#screens .screen.in:last-of-type');
      return { book:!!s.querySelector('.kb-book'), on:s.querySelector('.kb-month.on')?.dataset.month, eyebrow:s.querySelector('.eyebrow, .topbar-eyebrow')?.textContent||'',
        old:['[data-seg="bview"]','[data-seg="bmode"]','#bkFilter','#bkCover'].filter(q=>s.querySelector(q)) }; });
    const mk = new Date().toISOString().slice(0, 7);
    expect(r.book, 'no book');
    expect(!r.old.length, 'old book controls: '+r.old.join(' '));
    expect(!r.on || r.on === mk, 'month strip on '+r.on);
    await h.shot('sb-this-month');
  });
  await step('your journal opens as a book: the cover swings open onto the newest page', async ()=>{
    await h.js(async ()=>{ const S=await import('/store.js'), {go}=await import('/go.js');
      // a Just me visit, so the journal has a page
      [3, 4, 5].forEach(i=>S.addEntry({ venueId:S.venues()[i].id, rating:4, private:true, date:new Date().toISOString().slice(0,10) })); S.flush(); go.book(S.shelf().everything.id); });
    for (let k = 0; k < 40 && !(await h.js(()=>/Page \d+ of/.test(document.querySelector('#screens .screen.in:last-of-type .kb-count')?.textContent||''))); k++) await h.sleep(250);
    const r = await h.js(()=>{ const s = document.querySelector('#screens .screen.in:last-of-type');
      return { book:!!s.querySelector('.kb-book'), count:s.querySelector('.kb-count')?.textContent, pages:s.querySelectorAll('.kb-page').length }; });
    expect(r.book && r.pages > 0, 'no book '+JSON.stringify(r));
    const m = /Page (\d+) of (\d+)/.exec(r.count||'');
    expect(m && m[1]===m[2], 'not the newest page: '+r.count);
    await h.shot('sb-book-p1');
  });
  await step('the pager turns pages', async ()=>{
    await h.click('#screens .screen.in:last-of-type [data-kb="prev"]'); await h.sleep(1100);
    const c = await h.js(()=>document.querySelector('#screens .screen.in:last-of-type .kb-count').textContent);
    const m = /Page (\d+) of (\d+)/.exec(c||'');
    expect(m && +m[1]===+m[2]-1, 'after previous: '+c);
    await h.shot('sb-book-p2');
    await h.click('#screens .screen.in:last-of-type [data-kb="next"]'); await h.sleep(1200);
    await h.shot('sb-book-last');
  });
  await step('a crew book: the month strip jumps to a month', async ()=>{
    await h.js(async ()=>{ const S=await import('/store.js'), {go}=await import('/go.js'); go.book(S.shelf().crews[0].id); }); await h.sleep(2600);
    const months = await h.js(()=>[...document.querySelectorAll('#screens .screen.in:last-of-type .kb-month')].map(x=>x.dataset.month));
    expect(months.length >= 2, 'months '+JSON.stringify(months));
    await h.js(m=>document.querySelector(`#screens .screen.in:last-of-type .kb-month[data-month="${m}"]`).click(), months[months.length-1]); await h.sleep(1500);
    const on = await h.js(()=>document.querySelector('#screens .screen.in:last-of-type .kb-month.on')?.dataset.month);
    expect(on === months[months.length-1], 'jumped to '+on+' not '+months[months.length-1]);
    await h.shot('sb-crew-month');
  });
  await step('a kind book has an automatic cover', async ()=>{
    await h.js(async ()=>{ const S=await import('/store.js'), P=await import('/pages.js'), {go}=await import('/go.js'); const k = P.kindCounts(S.me().id, S.pagesWorld())[0]; go.book('kind:'+k.cat, { startAt:-1 }); });
    await h.sleep(500); await h.shot('sb-kind-cover'); await h.sleep(2200); await h.shot('sb-kind-p1');
  });
  await step('the cover editor picks the paper (from the book ⋮)', async ()=>{
    await h.click('#screens .screen.in:last-of-type #bkMenu'); await h.sleep(600);
    await h.js(()=>document.querySelector('.sheet [data-bm="cover"]').click()); await h.sleep(1100);
    await h.click('#screens .screen.in:last-of-type [data-paper="kraft"]'); await h.sleep(300);
    expect(await h.js(()=>document.querySelector('#screens .screen.in:last-of-type [data-paper="kraft"]').classList.contains('on')), 'kraft not chosen');
    await h.js(()=>{ const b=document.querySelector('#screens .screen.in:last-of-type [data-paper]'); b.scrollIntoView({block:'center'}); }); await h.sleep(300);
    await h.shot('sb-cover-paper');
    await h.click('#screens .screen.in:last-of-type #cvPrev'); await h.sleep(2800);
    expect(await h.js(()=>!!document.querySelector('#screens .screen.in:last-of-type .kb-page.paper-kraft')), 'kraft paper not on the pages');
    await h.shot('sb-kraft');
  });
  await step('with reduced motion, pages cross-fade (no curl)', async ()=>{
    await h.page.emulateMediaFeatures([{ name:'prefers-reduced-motion', value:'reduce' }]);
    await h.js(async ()=>{ const U=await import('/ui.js'), S=await import('/store.js'), {go}=await import('/go.js'); U.closeAll(); setTimeout(()=>go.book(S.shelf().everything.id), 400); });
    await h.sleep(2200);
    const r = await h.js(()=>{ const s = document.querySelector('#screens .screen.in:last-of-type'); return { fade:!!s.querySelector('.kb-fade'), curl:!!s.querySelector('.stf__parent'), count:s.querySelector('.kb-count')?.textContent }; });
    expect(r.fade && !r.curl, 'reduced motion '+JSON.stringify(r));
    await h.click('#screens .screen.in:last-of-type [data-kb="prev"]'); await h.sleep(500);
    const c2 = await h.js(()=>document.querySelector('#screens .screen.in:last-of-type .kb-count').textContent);
    expect(/Page \d+ of/.test(c2) && c2 !== r.count, 'fade previous: '+r.count+' then '+c2);
    await h.page.emulateMediaFeatures([{ name:'prefers-reduced-motion', value:'no-preference' }]);
  });
  await step('Settings has the Sounds switch, off by default on the web', async ()=>{
    await h.js(async ()=>{ const {go}=await import('/go.js'); const U=await import('/ui.js'); U.closeAll(); go.settings(); }); await h.sleep(900);
    const on = await h.js(()=>document.querySelector('#sSounds')?.getAttribute('aria-checked'));
    expect(on === 'false', 'sounds switch '+on);
  });
  await step('motions: a month jump flips to its cover; a love stamps the corner; a photo lifts into the viewer and a swipe down puts it back', async ()=>{
    await h.load();
    await h.js(async ()=>{ const S=await import('/store.js'), {go}=await import('/go.js'); go.book(S.shelf().crews[0].id); });
    for (let k = 0; k < 40 && !(await h.js(()=>/Page \d+ of/.test(document.querySelector('#screens .screen.in:last-of-type .kb-count')?.textContent||''))); k++) await h.sleep(250);
    await h.sleep(800);
    const m = await h.js(async ()=>{ const s = document.querySelector('#screens .screen.in:last-of-type'), ms = [...s.querySelectorAll('[data-month]')], t = ms[ms.length-1]; t.click(); await new Promise(r=>setTimeout(r, 1800)); return { want:t.dataset.month, open:s.querySelector('.kb-page.open')?.dataset.pageId||'' }; });
    expect(m.open.endsWith(m.want+'|L'), 'month jump '+JSON.stringify(m));
    const r = await h.js(async ()=>{ const s = document.querySelector('#screens .screen.in:last-of-type'), S = await import('/store.js');
      for (let k = 0; k < 30; k++){ const pg = s.querySelector('.kb-page.open'), e = pg && S.entry(pg.dataset.entry||''), r = s.querySelector('#kbReact');
        if (e && e.userId !== S.me().id && !r.hidden && /React/.test(r.textContent) && pg.querySelector('.kb-pol img')) break;
        s.querySelector('[data-kb="next"]').click(); await new Promise(r=>setTimeout(r, 900)); }
      s.querySelector('#kbReact').click(); await new Promise(r=>setTimeout(r, 150));
      const pg = s.querySelector('.kb-page.open');
      return { stamp:pg?.querySelector('.vp-love')?.className||'', bar:s.querySelector('#kbReact').textContent }; });
    expect(/stamp-in/.test(r.stamp) && /Loved/.test(r.bar), 'react '+JSON.stringify(r));
    await h.shot('sb-loved');
    const l = await h.js(async ()=>{ const s = document.querySelector('#screens .screen.in:last-of-type'); s.querySelector('.kb-page.open .kb-pol img').click(); await new Promise(r=>setTimeout(r, 100));
      const mid = !!document.querySelector('.lift-ghost'); await new Promise(r=>setTimeout(r, 900));
      const img = document.querySelector('.screen.viewer #vImg'); const T = y=>new Touch({ identifier:1, target:img, clientX:200, clientY:y });
      img.dispatchEvent(new TouchEvent('touchstart', { touches:[T(300)], changedTouches:[T(300)], bubbles:true })); img.dispatchEvent(new TouchEvent('touchend', { touches:[], changedTouches:[T(440)], bubbles:true }));
      await new Promise(r=>setTimeout(r, 800));
      return { mid, gone:!document.querySelector('.lift-ghost'), viewer:!!document.querySelector('.screen.viewer.in'), book:!!document.querySelector('#screens .screen.in:last-of-type .kb-book') }; });
    expect(l.mid && l.gone && !l.viewer && l.book, 'lift and swipe down '+JSON.stringify(l));
  });
  // last: a brand-new person on this phone (everything above is wiped)
  await step('first run: a made-up month and one button; the first check-in tapes into the real month', async ()=>{
    await h.load(); await h.js(()=>{ localStorage.clear(); addEventListener('pagehide', ()=>localStorage.clear()); }); await h.load();
    await h.js(async ()=>{ const S=await import('/store.js'); S.signIn({ email:'first@example.test' }); S.updateMe({ handle:'first', name:'First', onboarded:true }); S.setFlag('coachDone'); S.setFlag('tourDone'); S.flush(); });
    await h.load();
    await h.click('[data-tab="shelf"]'); await h.sleep(900);
    const r = await h.js(()=>{ const s = document.querySelector('#screens .screen.in:last-of-type'); return { sample:!!s.querySelector('.tm-sample'), eyebrow:s.querySelector('.tm-head .eyebrow')?.textContent, btn:s.querySelector('#tmFirst')?.textContent.trim(), books:s.querySelectorAll('.shelf-book:not(.ghost)').length }; });
    expect(r.sample && /How your first month could look/.test(r.eyebrow) && /Check in somewhere/.test(r.btn) && !r.books, 'first run '+JSON.stringify(r));
    await h.shot('sb-first-run');
    await h.js(async ()=>{ const S=await import('/store.js'); const v = S.addVenue({ name:'Test Karak', zone:'satwa', categories:['karak'], lat:25.23, lng:55.28 }); S.addEntry({ venueId:v.id, rating:4, date:new Date().toISOString().slice(0,10) }); });
    for (let k = 0; k < 16 && !(await h.js(()=>document.querySelectorAll('.tm-pol.tm-new').length)); k++) await h.sleep(250);
    const t = await h.js(()=>{ const s = document.querySelector('#screens .screen.in:last-of-type'); return { sample:!!s.querySelector('.tm-sample'), real:!!s.querySelector('.tm-spread[data-month-book]'), taped:s.querySelectorAll('.tm-pol.tm-new').length,
      top:s.className, over:[...document.querySelectorAll('.sheet.in, .tapein')].map(x=>x.className+':'+(x.innerText||'').slice(0, 60)) }; });
    expect(!t.sample && t.real && t.taped === 1, 'after the first check-in '+JSON.stringify(t));
  });
}
