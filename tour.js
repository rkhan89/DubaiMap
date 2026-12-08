// First-run guide: "your map looks empty, let's fix it". Three hints while you pin your first
// place: where to type its name, the save button (who sees it), and the stamp it becomes. The
// rest (the map controls, the tabs, critters) is left to find. Each hint moves on when you do
// the thing; Skip is always there, and it can be replayed from Settings. Also owns the
// empty-map card shown to anyone with nothing on their map.
import * as S from './store.js';
import { icon } from './ui.js';
import { go } from './go.js';

const $ = s => document.querySelector(s);
const has = s => !!$(s);
const logOpen = () => has('#logQ') || has('#lStars') || has('#lWho') || has('#vfN');

// step: { id, target, title, body, next (show a Next button), done (moves on by itself), ctx (where it lives) }
const STEPS = [
  { id:'intro', intro:true },
  { id:'search', target:'#logQ', title:'Where did you go?', body:'Type its name: a café, a karak stop, the shawarma place you swear by. No match? Add it yourself.',
    ctx:logOpen, done:()=>($('#logQ')?.value||'').trim().length>=2 || has('#vfN') || has('#lStars') },
  { id:'save', target:'#lWho', title:'Save it', body:'Rate it if you like, add a photo if you have one. The button says who sees it: Just me, or your crew. You choose every time.',
    ctx:()=>logOpen() || tourSaved, done:()=>tourSaved },
  { id:'stamp', target:'.stamp-anchor.dropped .stamp, .stamp-anchor.selected .stamp, .stamp-anchor .stamp', title:'Your first stamp', body:'Every place you log becomes a stamp here, and a page in your Scrapbook. Tap a stamp any time for its card.', next:true, last:true, wait:1500 },
];

let tourSaved = false, root = null, raf = 0, idx = -1, since = 0, missingSince = 0, scrolledFor = -1;
const finish = ()=>{ S.setFlag('tourDone'); stop(); go.refresh && go.refresh(); if (S.flag('inviteDue')) setTimeout(()=>go.inviteNudge && go.inviteNudge(), 600); };
function stop(){ cancelAnimationFrame(raf); raf = 0; if (root){ root.remove(); root = null; } idx = -1; }
export function tourActive(){ return idx >= 0; }

function mount(){
  root = document.createElement('div'); root.className = 'tour';
  root.innerHTML = `<div class="tour-ring"></div><div class="tour-bubble" role="dialog" aria-live="polite"></div><div class="tour-pause"></div>`;
  document.body.appendChild(root);
  root.addEventListener('click', e=>{
    const x = e.target.closest('[data-t]')?.dataset.t; if (!x) return;
    if (x==='skip') return finish();
    if (x==='next') return advance();
    if (x==='start'){ advance(); go.switchView && go.switchView('map'); go.log({}); }
    if (x==='resume'){ go.log({}); }
    if (x==='photos' || x==='link'){ finish(); startFrom(x); }
  });
}
function advance(){
  idx++;
  while (idx < STEPS.length && STEPS[idx].skipIf && STEPS[idx].skipIf()) idx++;
  since = performance.now(); missingSince = 0; scrolledFor = -1;
  if (idx >= STEPS.length) return finish();
  paintStep();
}
function paintStep(){
  const s = STEPS[idx], bub = root.querySelector('.tour-bubble');
  root.classList.toggle('intro', !!s.intro);
  bub.classList.toggle('paper', !!s.intro);   // the intro card is paper: light in both themes
  const n = STEPS.filter(x=>!x.intro).length, k = STEPS.slice(0, idx).filter(x=>!x.intro).length + 1;
  bub.innerHTML = s.intro
    ? `<span class="tape"></span><div class="tour-art">${icon('add_location_alt','',true)}</div>
       <h2 class="h-lg">Your map looks empty</h2>
       <p class="muted mt8">Let's fix that. Pin a place you've been to recently. It takes about a minute, and you'll see how everything works on the way.</p>
       <button class="btn btn-gold btn-block mt24" data-t="start">${icon('push_pin')}Pin my first place</button>
       <div class="start-alt mt8">${startAlt('t')}</div>
       <button class="btn btn-ghost btn-block mt8" data-t="skip">Skip the tour</button>`
    : `<div class="row between"><span class="tour-step">${k} / ${n}</span><button class="tour-skip" data-t="skip">Skip tour</button></div>
       <b class="tour-title">${s.title}</b><p class="tour-body">${s.body}</p>
       ${s.next ? `<div class="row" style="justify-content:flex-end;margin-top:var(--sp-2)"><button class="btn btn-gold btn-sm" data-t="next">${s.last?'Done':'Next'} ${icon(s.last?'check':'arrow_forward')}</button></div>` : ''}`;
}
function frame(){
  raf = requestAnimationFrame(frame);
  if (!root || idx < 0) return;
  const s = STEPS[idx], ring = root.querySelector('.tour-ring'), bub = root.querySelector('.tour-bubble'), pause = root.querySelector('.tour-pause');
  if (s.intro){ ring.style.display='none'; pause.style.display='none'; bub.style.cssText=''; return; }
  if (s.done && s.done()){ advance(); return; }
  // the step's screen was closed before it finished: offer to pick up again
  const inCtx = !s.ctx || s.ctx();
  if (!inCtx){
    if (!missingSince) missingSince = performance.now();
    if (performance.now()-missingSince > 700){
      ring.style.display='none'; bub.style.display='none';
      pause.style.display='flex';
      pause.innerHTML = `${icon('push_pin')}<span class="grow">Pin your first place?</span><button class="btn btn-gold btn-sm" data-t="resume">Continue</button><button class="icon-btn" data-t="skip" aria-label="Skip the tour">${icon('close')}</button>`;
    }
    return;
  }
  missingSince = 0; pause.style.display='none';
  if (s.wait && performance.now()-since < s.wait){ ring.style.display='none'; bub.style.display='none'; return; }
  const t = [...document.querySelectorAll(s.target)].find(el=>{ const r=el.getBoundingClientRect(); return r.width && r.height; });
  if (!t){ ring.style.display='none'; bub.style.display='none'; return; }
  if (scrolledFor !== idx){ scrolledFor = idx; const r0=t.getBoundingClientRect(); if (r0.top < 70 || r0.bottom > innerHeight-150) t.scrollIntoView({block:'center', behavior:'smooth'}); }
  const r = t.getBoundingClientRect(), pad = 6;
  Object.assign(ring.style, { display:'block', left:(r.left-pad)+'px', top:(r.top-pad)+'px', width:(r.width+pad*2)+'px', height:(r.height+pad*2)+'px' });
  bub.style.display = 'block';
  const bw = Math.min(320, innerWidth-24), bh = bub.offsetHeight || 140;
  const below = r.bottom + 14 + bh < innerHeight - 8 && (r.top < innerHeight*0.55 || r.top - bh - 14 < 60);
  const left = Math.max(12, Math.min(innerWidth-bw-12, r.left + r.width/2 - bw/2));
  bub.style.width = bw+'px'; bub.style.left = left+'px';
  bub.style.top = (below ? r.bottom + 14 : Math.max(12, r.top - bh - 14)) + 'px';
  bub.classList.toggle('above', !below);
  bub.style.setProperty('--ax', Math.max(18, Math.min(bw-18, r.left + r.width/2 - left))+'px');
}

// start: from the top for someone with nothing logged, or at the map tour otherwise
export function startTour(opts){
  opts = opts || {};
  stop(); tourSaved = false;
  document.querySelector('#emptyMap')?.remove();
  mount();
  // someone who has places already (a replay from Settings) skips the "your map looks empty" card
  const mine = S.me() ? S.entries({userId:S.me().id, kind:'visit'}).length : 0;
  idx = -1;
  if (mine && !opts.fromStart){ idx = 0; go.switchView && go.switchView('map'); go.log && go.log({}); }
  advance();
  raf = requestAnimationFrame(frame);
}
go.startTour = startTour;
go.tourActive = tourActive;
go.coach = ()=>startTour();
go.tourSaved = ()=>{ tourSaved = true; };

// new people get the guide once; people from before it existed already saw the old map tour
export function maybeStartTour(){
  if (!S.me() || S.flag('tourDone') || S.flag('coachDone')) return;
  setTimeout(()=>startTour(), 600);
}

/* ---------- other ways to start: your photos (Import Roll) or a link (Add from link) ---------- */
// Import Roll picks photos on the phone and groups them; nothing is uploaded until you save a visit
function startFrom(x){ if (x==='photos') go.addPhotos && go.addPhotos({}); else go.shareAdd && go.shareAdd(); }
const startAlt = attr => `<button class="btn btn-white btn-sm" data-${attr}="photos">${icon('photo_library')}Start from your photos</button><button class="btn btn-white btn-sm" data-${attr}="link">${icon('link')}Paste a link</button>`;

/* ---------- empty map: a gentle nudge whenever there's nothing to show ---------- */
export function paintEmptyMap(count){
  let el = $('#emptyMap');
  const show = count===0 && !tourActive() && S.me();
  if (!show){ if (el) el.remove(); return; }
  if (!el){
    el = document.createElement('div'); el.id = 'emptyMap'; el.className = 'empty-map paper map-ui';
    el.innerHTML = `<span class="tape"></span><b>Your map looks empty</b><span class="muted small">Out somewhere? Check in where you are, with a photo. It lands here as a stamp, and in your scrapbook.</span>
      <div class="row mt16" style="gap:var(--sp-2)"><button class="btn btn-gold btn-sm" data-e="here">${icon('photo_camera')}Check in here</button><button class="btn btn-soft btn-sm" data-e="pin">${icon('history')}A past visit</button></div>
      <button class="link small mt8" data-e="tour">Show me around</button>
      <div class="start-alt mt8">${startAlt('e')}</div>`;
    el.addEventListener('click', e=>{ const x=e.target.closest('[data-e]')?.dataset.e; if (x==='here') go.quickCheckin ? go.quickCheckin() : go.log({}); if (x==='pin') go.log({}); if (x==='tour') startTour({fromStart:true}); if (x==='photos' || x==='link') startFrom(x); });
    $('#mapWrap').appendChild(el);
  }
}
