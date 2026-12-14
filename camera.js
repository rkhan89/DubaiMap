// Camera-first check-in (opt-in: Settings → Camera-first check-in), from the scrapbook's month cover and the guide;
// + never opens it (Dec 14: + always opens quick add). Take the photo, tap the place you're at (the nearest
// places on the map come first, found from where the phone is), then the usual save step opens with the photo
// already in, so "who sees it" is the next and last tap. Cancel the camera and you get the search-first check-in,
// as before. On a computer, or with the setting off (the default), + goes straight to search.
import * as S from './store.js';
import * as M from './model.js';
import * as MAP from './map.js';
import { esc } from './data.js';
import { icon, openScreen, topbar, stampHTML, polaroidHTML, compressImage, toast } from './ui.js';
import { whereAmI } from './locate.js';
import { haversine } from './catch.js';
import { prefs } from './prefs.js';
import { zoneFor } from './share.js';
import { go, state } from './go.js';

const NEAR_M = 300, SHOW = 6;

// a phone a person is holding: a touch screen, and not a test browser driving the page
export const cameraFirst = ()=> prefs().camera !== false && typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
  && !(typeof navigator !== 'undefined' && navigator.webdriver);

// Called from the + tap itself: a file input only opens the camera from inside the person's own tap.
export function quickCheckin(){
  if (!cameraFirst()) return go.log({});
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*'; inp.capture = 'environment';   // the back camera
  inp.hidden = true; document.body.appendChild(inp);
  let settled = false;
  const finish = ()=>{ window.removeEventListener('focus', onFocus); setTimeout(()=>inp.remove(), 0); };
  const fallback = ()=>{ if (settled) return; settled = true; finish(); go.log({}); };   // no photo: search as before
  // some browsers send no 'cancel': coming back to the page with nothing picked counts as one
  const onFocus = ()=> setTimeout(()=>{ if (!settled && !(inp.files && inp.files.length)) fallback(); }, 700);
  inp.addEventListener('cancel', fallback);
  inp.addEventListener('change', async ()=>{
    const f = inp.files && inp.files[0];
    if (!f) return fallback();
    settled = true; finish();
    let photo;
    try{ const blob = await compressImage(f, 1400, 0.8); photo = { blob, url:URL.createObjectURL(blob), caption:'' }; }
    catch(_){ toast('That photo couldn’t be read. Pick the place first, then add it.'); return go.log({}); }
    pickPlace(photo);
  });
  setTimeout(()=>window.addEventListener('focus', onFocus), 300);
  inp.click();
}
go.quickCheckin = quickCheckin;

// places on the map near a point: ones with an exact pin within 300 m, nearest first; then places known only by
// their area (no pin yet) when you're standing in that area
export function nearby(venues, here, zone, max = SHOW, within = NEAR_M){
  const pinned = v=>typeof v.lat === 'number' && typeof v.lng === 'number';
  const close = venues.filter(pinned).map(v=>({ v, m:haversine(here, v) })).filter(x=>x.m <= within).sort((a, b)=>a.m - b.m);
  const inArea = zone ? venues.filter(v=>!pinned(v) && v.zone === zone).map(v=>({ v, m:null })) : [];
  return [...close, ...inArea].slice(0, max);
}
const distText = m => m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1)} km`;

// step 2: where are you? (the photo stays on screen so you know it worked)
function pickPlace(photo){
  let here = null, status = 'finding';
  openScreen(el=>{ el.classList.add('cover');
    const paint = ()=>{
      const list = here ? nearby(S.venues(), here, zoneFor(here.lat, here.lng)) : [];
      el.innerHTML = topbar({ title:'Where are you?', center:true }) + `<div class="screen-body">
        <div class="cam-photo">${polaroidHTML({ src:photo.url, rot:-2 })}</div>
        <div class="stack mt16" id="camList">
          ${status === 'finding' ? `<p class="muted center">${icon('my_location')} Finding where you are…</p>` : ''}
          ${list.map(({ v, m })=>{ const sum = M.venueSummary(v, { ...state.scope, mode:'crew', members:null }), z = MAP.zoneById(v.zone);
            return `<button class="search-result" data-v="${esc(v.id)}">${stampHTML(sum.state, { cat:M.primaryCat(v) })}<span class="grow"><b class="trunc">${esc(v.name)}</b><span class="muted small">${esc(z ? z.label : '')}${m == null ? '' : ' · ' + distText(m)}</span></span></button>`; }).join('')}
          ${status === 'found' && !list.length ? `<p class="muted center">Nothing on the map right here yet. Search for it, or add it.</p>` : ''}
          ${status === 'off' ? `<p class="muted center">Couldn’t find where you are. Search for the place instead.</p>` : ''}
        </div>
        <button class="btn btn-soft btn-block mt16" id="camSearch">${icon('search')}Search or add a place</button>
      </div>`;
      // a place: the save step opens with the photo in, as a check-in here and now
      el.querySelectorAll('[data-v]').forEach(b=>b.onclick=()=>go.log({ venueId:b.dataset.v, here:true, photos:[photo] }));
      el.querySelector('#camSearch').onclick = ()=>go.log({ photos:[photo], ...(here ? { prefill:{ lat:here.lat, lng:here.lng } } : {}) });
    };
    paint();
    whereAmI().then(p=>{ here = p; status = 'found'; if (el.isConnected) paint(); }, ()=>{ status = 'off'; if (el.isConnected) paint(); });
  });
}
