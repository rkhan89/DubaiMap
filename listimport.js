// Import a Google Maps list: bring a saved list in so a map (yours, or a new crew's) isn't empty on day one.
// Google doesn't let apps read a shared list link, so the list comes as the file Google Takeout makes for it
// (Saved/<list>.csv, or Saved Places.json for starred places), or as pasted place names, one per line.
// Each place is matched the same way as Add from a link: a place already on your map first (no duplicates), then the
// Dubai place listing (/api/places, Overture Maps). You see every match, choose who it's for (Just me or crews), and
// only then are they added, as want-to-trys. Nothing is added that you didn't tick.
import { APP } from './config.js';
import * as S from './store.js';
import * as MAP from './map.js';
import { CATEGORIES, catById, iconSvg, esc, plural } from './data.js';
import { icon, toast, openScreen, topbar, whoHTML, bindWho, whoDefault, whoText } from './ui.js';
import { go } from './go.js';
import { placesApi, zoneFor, seedInitial } from './share.js';
import { readList, pickSeed, sameName, MAX_ITEMS } from './takeout.js';

const CAT_IDS = new Set(CATEGORIES.map(c=>c.id));
// a place already on the map you can see: the same name close by, or the same name anywhere when the list has no pin
function onMap(item){
  if (item.lat != null){ const v = S.venueNear(item.name, item.lat, item.lng); if (v) return v; }
  const same = S.searchVenues(item.name, 20).filter(v=>sameName(v.name, item.name));
  return same.length === 1 ? same[0] : null;
}
const savedByMe = v => { const me = S.me(); return !!(me && v && S.entries({ venueId:v.id, userId:me.id }).length); };

// match one item: { status: 'saved' | 'map' | 'seed' | 'missing' | 'outside', venue?, seed?, zone?, kind? }
async function matchItem(item){
  const v = onMap(item);
  if (v) return savedByMe(v) ? { status:'saved', venue:v } : { status:'map', venue:v };
  const r = await placesApi({ action:'seed_search', input:item.name.slice(0, 100), ...(item.lat != null ? { lat:item.lat, lng:item.lng } : {}) });
  if (r.state === 'rate_limited') return { status:'missing', reason:'busy' };
  if (r.state === 'signed_out') return { status:'missing', reason:'signed_out' };
  const p = r.state === 'ok' ? pickSeed(item, r.results) : null;
  if (!p) return { status:'missing' };
  const byListing = S.venueBySeed(p.id);
  if (byListing) return savedByMe(byListing) ? { status:'saved', venue:byListing } : { status:'map', venue:byListing };
  const zone = zoneFor(p.lat, p.lng);
  if (!zone) return { status:'outside', seed:p };
  const kind = (p.kinds||[]).find(k=>CAT_IDS.has(k) && k!=='shisha' && k!=='karak') || (p.kinds||[]).find(k=>CAT_IDS.has(k)) || null;
  return { status:'seed', seed:p, zone, kind };
}

export function importList(opts){
  opts = opts || {};
  if (!S.me()) return toast('Sign in first');
  openScreen(el=>{ el.classList.add('cover');
    let rows = null, info = null, busy = false, who = whoDefault(), adding = false;
    const paintStart = (err)=>{
      el.innerHTML = topbar({ title:'Import a list', eyebrow:'Google Maps' }) + `<div class="screen-body">
        <h1 class="h-lg mt16">Bring in a Google Maps list</h1>
        <p class="muted mt8">Fill the map with places you've already saved. You'll see every match and choose who it's for before anything is added.</p>
        <div class="card-soft mt24">
          <b>From Google Takeout</b>
          <ol class="ios-steps mt8">
            <li>Go to <b>takeout.google.com</b>, tap <b>Deselect all</b>, then tick <b>Saved</b> (your lists) and, for starred places, <b>Maps (your places)</b>.</li>
            <li>Create the export and download it when Google emails you (it's a zip).</li>
            <li>Open the zip and pick a list's file here: <b>Saved/&lt;list name&gt;.csv</b>, or <b>Saved Places.json</b>.</li>
          </ol>
          <label class="btn btn-gold btn-block mt16" style="position:relative">${icon('upload_file')}Choose the list file<input type="file" id="liFile" accept=".csv,.json,text/csv,application/json,text/plain" style="position:absolute;inset:0;opacity:0"></label>
        </div>
        <label class="eyebrow mt24" for="liText" style="display:block">Or paste place names, one per line</label>
        <textarea class="input mt8 share-in" id="liText" maxlength="20000" placeholder="Ravi Restaurant&#10;Arabian Tea House&#10;https://www.google.com/maps/place/…"></textarea>
        <button class="btn btn-soft btn-block mt16" id="liGo">${icon('travel_explore')}Find these places</button>
        ${err ? `<div class="note mt16">${icon('help')}<span>${esc(err)}</span></div>` : ''}
        <p class="muted small mt24">Up to ${MAX_ITEMS} places at a time. A shared list link (maps.app.goo.gl) can't be read by apps, so use the Takeout file or paste the names.</p>
      </div>`;
      el.querySelector('#liFile').addEventListener('change', async e=>{
        const f = e.target.files && e.target.files[0]; if (!f) return;
        if (f.size > 2e6) return paintStart('That file is too big for one list. Pick a single list’s file from the Saved folder.');
        let text = ''; try{ text = await f.text(); }catch(_){ return paintStart(`Couldn’t read ${f.name}.`); }
        run(text, f.name);
      });
      el.querySelector('#liGo').onclick = ()=>{ const t = el.querySelector('#liText').value; if (!t.trim()) return toast('Paste some place names, or choose a file'); run(t, ''); };
    };
    const run = async (text, fileName)=>{
      if (busy) return;
      const got = readList(text, fileName);
      if (!got.items.length) return paintStart(got.links ? 'Short Google Maps links can’t be read here. Paste the place names, or use the Takeout file.' : 'We couldn’t find any places in that. Check it’s a list file from Takeout’s Saved folder.');
      busy = true; info = got;
      rows = got.items.map(item=>({ item, m:null, on:false, kind:null }));
      let done = 0;
      const paintProgress = ()=>{
        el.innerHTML = topbar({ title:'Import a list', eyebrow:'Google Maps' }) + `<div class="screen-body">
          <div class="share-loading card row mt24"><span class="brand-pin small" aria-hidden="true"></span><span class="grow"><b>Finding ${plural(rows.length, 'place')}…</b><span class="muted small" style="display:block">${done} of ${rows.length} checked against the map and the Dubai place listing</span></span></div></div>`;
      };
      paintProgress();
      // three at a time, in order
      let next = 0;
      const worker = async ()=>{ while (next < rows.length){ const r = rows[next++];
        try{ r.m = await matchItem(r.item); }catch(_){ r.m = { status:'missing' }; }
        r.on = r.m.status === 'seed' || r.m.status === 'map'; r.kind = r.m.kind || null;
        done++; if (el.isConnected) paintProgress(); } };
      await Promise.all([worker(), worker(), worker()]);
      busy = false;
      if (el.isConnected) paintReview();
    };
    const label = r=>{
      const m = r.m;
      if (m.status === 'saved') return { tag:'Already saved', on:false };
      if (m.status === 'map') return { tag:'On the map', on:true };
      if (m.status === 'seed') return { tag:'', on:true };
      if (m.status === 'outside') return { tag:'Outside Dubai', on:false };
      return { tag: m.reason === 'busy' ? 'Try again later' : 'Not found', on:false };
    };
    const paintReview = ()=>{
      const st = el.querySelector('.screen-body')?.scrollTop || 0;
      const can = rows.filter(r=>label(r).on), picked = can.filter(r=>r.on);
      const missing = rows.filter(r=>r.m.status==='missing' || r.m.status==='outside').length, saved = rows.filter(r=>r.m.status==='saved').length;
      const needKind = picked.filter(r=>r.m.status==='seed' && !r.kind).length;
      el.innerHTML = topbar({ title:'Import a list', eyebrow:'Google Maps' }) + `<div class="screen-body">
        <h1 class="h-lg mt16">${can.length ? `Found ${plural(can.length, 'place')}` : 'Nothing new to add'}</h1>
        <p class="muted mt8">${[saved ? `${plural(saved, 'place')} you've already saved` : '', missing ? `${plural(missing, 'place')} we couldn't match` : '', info.over ? `${info.over} more past the first ${MAX_ITEMS}` : ''].filter(Boolean).join(' • ') || 'Untick any you don’t want.'}</p>
        ${can.length ? `<div class="row between mt16"><span class="eyebrow">Places</span><button class="link small" id="liAll">${picked.length === can.length ? 'Untick all' : 'Tick all'}</button></div>` : ''}
        <div class="stack mt8" id="liRows">${rows.map((r, i)=>{
          const l = label(r), v = r.m.venue, p = r.m.seed;
          const z = MAP.zoneById(v ? v.zone : r.m.zone), cat = catById(v ? (v.categories||[])[0] : r.kind);
          const name = v ? v.name : p ? p.name : r.item.name;
          const sub = [z ? z.label : (p && p.address) || '', l.tag].filter(Boolean).join(' • ');
          return `<div class="li-row${l.on ? '' : ' off'}">
            <label class="search-result grow"${l.on ? '' : ' aria-disabled="true"'}><input type="checkbox" data-i="${i}"${r.on ? ' checked' : ''}${l.on ? '' : ' disabled'} style="width:22px;height:22px;flex:none">
              <span class="sr-ico">${cat ? iconSvg(cat.id, cat.color) : icon(l.on ? 'storefront' : 'help')}</span>
              <span class="grow" style="min-width:0"><b class="trunc" style="display:block">${esc(name)}</b><span class="muted small trunc" style="display:block">${esc(sub || (name !== r.item.name ? r.item.name : ''))}</span></span></label>
            ${r.m.status === 'seed' && r.on ? `<select class="input li-kind" data-k="${i}" aria-label="Kind of place for ${esc(name)}"><option value="">Kind…</option>${CATEGORIES.map(c=>`<option value="${c.id}"${c.id===r.kind?' selected':''}>${esc(c.label)}</option>`).join('')}</select>` : ''}
          </div>`; }).join('')}</div>
        ${can.length ? `<div class="eyebrow mt24">Who's this for?</div><div class="mt8" id="liWho">${whoHTML(who)}</div>
        <div class="sheet-foot mt24"><button class="btn btn-gold btn-block" id="liAdd"${picked.length && !adding ? '' : ' disabled'}>${icon('bookmark_add')}${picked.length ? `Add ${plural(picked.length, 'place')} to want-to-try` : 'Tick a place to add'}</button>
          ${needKind ? `<p class="muted small mt8 center">Pick a kind for ${plural(needKind, 'place')} first.</p>` : ''}</div>`
        : `<button class="btn btn-soft btn-block mt24" id="liAgain">${icon('upload_file')}Try another list</button>`}
        <p class="g-attr mt16">Matched with the Dubai place listing (<b>Overture Maps</b>)</p>
      </div>`;
      const body = el.querySelector('.screen-body'); if (body) body.scrollTop = st;
      el.querySelectorAll('[data-i]').forEach(c=>c.onchange = ()=>{ rows[+c.dataset.i].on = c.checked; paintReview(); });
      el.querySelectorAll('[data-k]').forEach(s=>s.onchange = ()=>{ rows[+s.dataset.k].kind = s.value || null; paintReview(); });
      const all = el.querySelector('#liAll'); if (all) all.onclick = ()=>{ const on = !(picked.length === can.length); can.forEach(r=>r.on = on); paintReview(); };
      const w = el.querySelector('#liWho'); if (w) bindWho(w, ()=>who, v=>{ who = v; paintReview(); });
      const again = el.querySelector('#liAgain'); if (again) again.onclick = ()=>paintStart();
      const add = el.querySelector('#liAdd'); if (add) add.onclick = ()=>addAll();
    };
    const addAll = ()=>{
      const picked = rows.filter(r=>r.on && label(r).on);
      if (!picked.length) return;
      if (picked.some(r=>r.m.status==='seed' && !r.kind)) return toast('Pick what kind of place each one is');
      if (who === null){ el.querySelector('#liWho')?.scrollIntoView({ block:'center', behavior:'smooth' }); return toast('Choose who it’s for'); }
      adding = true;
      let n = 0;
      picked.forEach(r=>{
        let v = r.m.venue;
        if (!v){
          // a place re-checked here: someone may have added it since the match
          v = S.venueBySeed(r.m.seed.id);
          if (!v){
            const base = seedInitial(r.m.seed, r.m.zone);
            v = S.addVenue({ ...base, categories:[r.kind], seedId:r.m.seed.id, fieldSources:{ ...base.fieldSources, categories:'user' } });
          }
        }
        if (savedByMe(v)) return;
        S.addEntry({ venueId:v.id, kind:'want', crewIds:who, meals:[], sourceType:'google_maps' });
        n++;
      });
      go.switchView && go.switchView('map'); go.refresh && go.refresh();
      el._layer && el._layer.close();
      toast(n ? `Added ${plural(n, 'place')}. ${who.length ? whoText(who) : 'Only you can see them.'}` : 'They were already saved');
    };
    paintStart();
  });
}
go.importList = importList;
