// Popular in Dubai: the 10 places most people have checked in to this month, as suggestions. Built once a day in
// the database (migration 0024) from crew-shared visits only, and only places where at least 5 people from 3
// crews have been, so it never points at anyone. No counts, no names, no faces: just the place and its rank.
// On the map they're places nobody in your crews has been yet, with their own marker; in the map sheet, a row.
import * as S from './store.js';
import * as C from './cloud.js';
import * as MAP from './map.js';
import { APP } from './config.js';
import { esc, catById, iconSvg } from './data.js';
import { icon } from './ui.js';
import { go } from './go.js';

let loadedAt = 0;
// fetch the list (once a day is enough: it changes once a day); quietly nothing before 0024 is applied
export async function loadPopular(force){
  if (!S.cloud || !APP.social || !S.me()) return;
  if (!force && Date.now() - loadedAt < 6 * 3600e3) return;
  try{
    const rows = await C.rpc('popular_places_list', {});
    loadedAt = Date.now();
    S.setPopular((rows || []).map(r=>({ venueId:r.venue_id, rank:r.rank, name:r.name, zone:r.zone, lat:r.lat, lng:r.lng, categories:r.categories || [] })));
    go.refresh && go.refresh();
  }catch(_){}
}
go.loadPopular = loadPopular;

// the row in the map sheet: places you haven't been, in rank order
export function popularRowHTML(){
  const mine = new Set(S.entries({ userId:S.me()?.id }).map(e=>e.venueId));
  const list = S.popular().filter(p=>!mine.has(p.venueId) && S.venue(p.venueId)).slice(0, 10);
  if (!list.length) return '';
  return `<div class="row between mt16"><span class="eyebrow">${icon('auto_awesome')} Popular in ${esc(APP.city)} this month</span></div>
    <div class="chip-scroll pop-row mt8">${list.map(p=>{ const c = catById((p.categories || [])[0]), z = MAP.zoneById(p.zone);
      return `<button class="pop-card" data-pop="${esc(p.venueId)}"><span class="pop-ico">${c ? iconSvg(c.id, c.color) : icon('restaurant')}</span><b class="trunc">${esc(p.name)}</b><span class="muted small trunc">${esc(z ? z.label : '')}</span></button>`; }).join('')}</div>`;
}
export function bindPopularRow(el){
  el.querySelectorAll('[data-pop]').forEach(b=>b.onclick = ()=>go.showOnMap(b.dataset.pop));
}
