// Reading a Google Maps list someone brings in: the CSV Google Takeout makes for each saved list (Saved/<list>.csv:
// Title, Note, URL, …), the GeoJSON of starred places (Saved Places.json), or plain text with one place name or Maps
// link per line. Pure functions, no network and no DOM (unit-tested in tests/takeout.test.mjs). What comes out is a
// list of { name, address, lat, lng, note } to match against the map and the place listing; nothing is looked up here.

export const MAX_ITEMS = 100;          // one import; the place search allows 300 an hour per person

// CSV with quoted fields ("a, b", "say ""hi""") and \r\n or \n line ends
export function parseCSV(text){
  const rows = []; let row = [], cell = '', q = false;
  const s = String(text||'').replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++){
    const c = s[i];
    if (q){
      if (c === '"'){ if (s[i+1] === '"'){ cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ','){ row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r'){
      if (c === '\r' && s[i+1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length){ row.push(cell); rows.push(row); }
  return rows;
}

const num = s => { const n = parseFloat(s); return Number.isFinite(n) ? n : null; };
const okCoords = (lat, lng) => lat != null && lng != null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
const plusDecode = s => { try{ return decodeURIComponent(String(s).replace(/\+/g, ' ')).trim(); }catch(_){ return String(s).replace(/\+/g, ' ').trim(); } };
const clean = s => String(s||'').replace(/\s+/g, ' ').trim().slice(0, 120);

// what a Google Maps place link says about the place: its name and, when the link carries them, its coordinates
export function fromMapsUrl(url){
  let u; try{ u = new URL(url); }catch(_){ return {}; }
  const raw = u.pathname + u.search, out = {};
  const place = decodeURIComponent(u.pathname).match(/\/maps\/place\/([^/]+)/);
  if (place && !/^\s*-?\d+\.\d+\s*,\s*-?\d+\.\d+\s*$/.test(plusDecode(place[1]))) out.name = clean(plusDecode(place[1]));
  const q = u.searchParams.get('q') || u.searchParams.get('query');
  if (!out.name && q && !/^\s*-?\d+\.\d+\s*,/.test(q)) out.name = clean(plusDecode(q));
  // the place's own pin (!3d<lat>!4d<lng>, the last pair), else the map's centre in "@lat,lng"
  const d = [...raw.matchAll(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/g)].pop();
  const at = raw.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  const ll = d ? [num(d[1]), num(d[2])] : at ? [num(at[1]), num(at[2])] : null;
  if (ll && okCoords(ll[0], ll[1])){ out.lat = ll[0]; out.lng = ll[1]; out.pinned = !!d; }
  return out;
}

// a Takeout list CSV: find the header row (Title … URL), then one place per row
export function fromCSV(text){
  const rows = parseCSV(text);
  const h = rows.findIndex(r=>{ const l = r.map(c=>c.trim().toLowerCase()); return l.includes('title') && l.includes('url'); });
  if (h < 0) return null;
  const head = rows[h].map(c=>c.trim().toLowerCase());
  const col = k => head.indexOf(k);
  const iT = col('title'), iU = col('url'), iN = col('note');
  return rows.slice(h + 1).map(r=>{
    const url = (r[iU]||'').trim(), fromUrl = /^https?:\/\//i.test(url) ? fromMapsUrl(url) : {};
    const name = clean(r[iT]) || fromUrl.name || '';
    return name ? { name, address:'', lat:fromUrl.lat ?? null, lng:fromUrl.lng ?? null, pinned:!!fromUrl.pinned, note:iN >= 0 ? clean(r[iN]) : '' } : null;
  }).filter(Boolean);
}

// Takeout's Saved Places.json (a GeoJSON FeatureCollection)
export function fromGeoJSON(j){
  if (!j || !Array.isArray(j.features)) return null;
  return j.features.map(f=>{
    const p = f && f.properties || {}, loc = p.location || {};
    const c = f && f.geometry && Array.isArray(f.geometry.coordinates) ? f.geometry.coordinates : [];
    const fromUrl = p.google_maps_url ? fromMapsUrl(p.google_maps_url) : {};
    const name = clean(loc.name || p.Title || p.name || fromUrl.name);
    if (!name) return null;
    const lat = num(c[1]), lng = num(c[0]);
    const has = okCoords(lat, lng);
    return { name, address:clean(loc.address), lat:has ? lat : fromUrl.lat ?? null, lng:has ? lng : fromUrl.lng ?? null, pinned:has || !!fromUrl.pinned, note:'' };
  }).filter(Boolean);
}

// pasted text: one place per line, a name or a Google Maps link to a place
export function fromLines(text){
  return String(text||'').split(/\r?\n/).map(l=>l.trim()).filter(Boolean).map(l=>{
    const url = (l.match(/https?:\/\/\S+/)||[])[0];
    if (url){
      const u = fromMapsUrl(url), rest = clean(l.replace(url, '').replace(/^[-•*\d.)\s]+/, ''));
      const name = u.name || rest;
      return name ? { name, address:'', lat:u.lat ?? null, lng:u.lng ?? null, pinned:!!u.pinned, note:'', link:url } : { name:'', link:url };
    }
    const name = clean(l.replace(/^[-•*\d.)\s]+/, ''));
    return name ? { name, address:'', lat:null, lng:null, pinned:false, note:'' } : null;
  }).filter(Boolean);
}

const key = s => String(s||'').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// a file's text (or pasted text) → { items, skipped, kind }. Short links (maps.app.goo.gl) can't be read here: they
// are counted in `links` so the screen can say so.
export function readList(text, fileName){
  const t = String(text||'').trim(), name = String(fileName||'').toLowerCase();
  let items = null, kind = 'text_lines';
  if (name.endsWith('.json') || /^\{[\s\S]*"features"/.test(t)){ try{ items = fromGeoJSON(JSON.parse(t)); kind = 'takeout_json'; }catch(_){ items = null; } }
  if (!items && (name.endsWith('.csv') || /(^|\n)\s*"?title"?\s*,/i.test(t))){ items = fromCSV(t); if (items) kind = 'takeout_csv'; }
  if (!items){ items = fromLines(t); kind = 'text_lines'; }
  const links = items.filter(i=>!i.name).length;
  const seen = new Set(), out = [];
  items.filter(i=>i.name).forEach(i=>{ const k = key(i.name); if (k && !seen.has(k)){ seen.add(k); out.push(i); } });
  return { items: out.slice(0, MAX_ITEMS), over: Math.max(0, out.length - MAX_ITEMS), links, kind };
}

// how alike two place names are, 0..1 (shared words over the shorter name; "Ravi" vs "Ravi Restaurant" is 1)
export function nameScore(a, b){
  const w = s => new Set(key(s).split(' ').filter(x=>x.length > 1 || /\d/.test(x)));
  const A = w(a), B = w(b); if (!A.size || !B.size) return 0;
  let n = 0; A.forEach(x=>{ if (B.has(x)) n++; });
  return n / Math.min(A.size, B.size);
}
export const sameName = (a, b) => !!key(a) && key(a) === key(b);
export function metres(a, b){
  const R = 6371e3, r = x=>x*Math.PI/180, dLat = r(b.lat-a.lat), dLng = r(b.lng-a.lng);
  const h = Math.sin(dLat/2)**2 + Math.cos(r(a.lat))*Math.cos(r(b.lat))*Math.sin(dLng/2)**2;
  return 2*R*Math.asin(Math.sqrt(h));
}
// the listing result that is this item, or null: the name has to agree; where the item has its own pin, the result has
// to be within 300 m of it (a same-named branch across town is a different place)
export function pickSeed(item, results){
  const rs = (results||[]).map((p, k)=>({ p, k, n:nameScore(item.name, p.name),
    d: item.lat != null && p.lat != null ? metres(item, p) : null }));
  const ok = rs.filter(r=>r.n >= 0.8 && (r.d === null || !item.pinned || r.d < 300))
    .sort((x, y)=>(x.d ?? 1e9) - (y.d ?? 1e9) || y.n - x.n || x.k - y.k);
  if (ok.length) return ok[0].p;
  // a pinned item whose name is close and whose pin is right there
  const near = rs.find(r=>item.pinned && r.d !== null && r.d < 120 && r.n >= 0.5);
  return near ? near.p : null;
}
