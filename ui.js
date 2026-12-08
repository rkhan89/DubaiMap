// Shared UI: layers (full screens + bottom sheets, both closable with the phone's back
// button), toasts, and the components every screen reuses: stamps, polaroids, stars, chips.
import { APP } from './config.js';
import { CATEGORIES, catById, iconSvg, esc, fmtRating, tilt } from './data.js';
import { avatarHTML } from './avatar.js';
import { me as currentUser, myCrews, venues as allVenues } from './store.js';
import { haptic } from './haptics.js';
export { haptic };

export const $ = (s, r)=> (r||document).querySelector(s);
export const $$ = (s, r)=> Array.from((r||document).querySelectorAll(s));
export const icon = (name, cls, fill)=> `<span class="ms${cls?' '+cls:''}"${fill?' style="font-variation-settings:\'FILL\' 1"':''} aria-hidden="true">${name}</span>`;
export function brandName(){ return esc(APP.name); }

/* =========================================================
   LAYERS: screens and sheets share one stack tied to history,
   so Android back / swipe-back closes the top one.
   ========================================================= */
const stack = [];
const nextFrame = fn=> document.documentElement.classList.contains('still') ? fn() : requestAnimationFrame(fn);
let ignorePop = 0, afterPop = null;
window.addEventListener('popstate', ()=>{
  if (ignorePop){ ignorePop--; if (!ignorePop && afterPop){ const f=afterPop; afterPop=null; f(); } return; }
  const top = stack.pop();
  if (top) top.close(true);
});
function pushLayer(layer){
  stack.push(layer);
  history.pushState({layer:stack.length}, '');
}
// close the top layer programmatically (keeps history in step)
export function back(){ if (stack.length) history.back(); }
// something that isn't a screen or sheet but should go on Android back (the map sheet, raised): returns a
// release for when it goes down by itself
export function pushBackLayer(onBack){
  const l = { close:()=>onBack() };
  pushLayer(l);
  return ()=>{ const i = stack.indexOf(l); if (i < 0) return; if (i === stack.length-1){ stack.pop(); ignorePop++; history.back(); } else stack.splice(i, 1); };
}
export function closeAll(then, instant){ popTo(0, then, instant); }
// close everything above the first k layers; then() runs once history has caught up.
// instant: no slide-out (switching tabs, as on iPhone, is a cut, not a transition)
export function popTo(k, then, instant){
  const n=stack.length-k;
  if (n<=0){ if (then) then(); return; }
  stack.splice(k).reverse().forEach(l=>l.close(true, instant));
  ignorePop++; afterPop=then||null; history.go(-n);
}
export function topLayer(){ return stack[stack.length-1]||null; }
export function rootLayer(){ return stack[0]||null; }

const screensRoot = ()=> $('#screens');
// Full-screen page. render(el) fills it; returns the element.
export function openScreen(render, opts){
  opts=opts||{};
  const el=document.createElement('section');
  // tab: a tab's own page (Crew, Shelf): no back button, the tab bar stays.
  // cover: a full-screen flow (sign-in, setup, photo viewer) that hides the tab bar.
  // Everything else is a page pushed on top, with a back button and the tab bar still showing.
  el.className='screen'+(opts.cls?' '+opts.cls:'')+(opts.tab?' tab-root':'')+(opts.cover?' cover':'');
  if (opts.tab) el.dataset.tab=opts.tab;
  el.setAttribute('role','dialog');
  screensRoot().appendChild(el);
  const layer = { el, kind:'screen', tab:opts.tab||null, close:(fromPop, instant)=>{
    if (opts.onClose) opts.onClose();
    if (opts.tab) setTimeout(()=>window.dispatchEvent(new Event('koko:tabclosed')), 0);
    if (instant){ el.remove(); }
    else { el.classList.remove('in'); el.classList.add('out'); setTimeout(()=>el.remove(), 260); }
    if (!fromPop){ const i=stack.indexOf(layer); if (i>-1){ stack.splice(i,1); ignorePop++; history.back(); } }
  }};
  el._layer = layer;
  render(el, layer);
  edgeSwipe(el);
  if (opts.instant){ el.style.transition='none'; el.classList.add('in'); el.offsetWidth; el.style.transition=''; }
  else nextFrame(()=>el.classList.add('in'));
  if (opts.replace && stack.length && stack[stack.length-1].kind==='screen'){
    // swap the current screen for this one (onboarding steps) without growing history
    const prev = stack.pop(); prev.el.remove();
    stack.push(layer); history.replaceState({layer:stack.length}, '');
  } else pushLayer(layer);
  return el;
}
// Swipe in from the left edge to go back, as on iPhone. Only when installed to the home
// screen: in a Safari tab the browser already owns that gesture (and its popstate closes us).
// Screens without a back button (onboarding steps) can't be swiped away either.
const standalone = ()=> navigator.standalone===true || matchMedia('(display-mode: standalone)').matches;
function edgeSwipe(el){
  if (!standalone()) return;
  let x0=null, y0=0, dx=0, lastX=0, lastT=0, v=0, live=false;
  el.addEventListener('touchstart', e=>{
    const t=e.touches[0];
    x0 = (e.touches.length===1 && t.clientX<24 && el.querySelector('[data-act="back"]')) ? t.clientX : null;
    y0=t.clientY; dx=0; v=0; live=false; lastX=t.clientX; lastT=performance.now();
  }, {passive:true});
  el.addEventListener('touchmove', e=>{
    if (x0===null) return;
    const t=e.touches[0], now=performance.now();
    if (!live){
      if (Math.abs(t.clientY-y0) > Math.abs(t.clientX-x0)){ x0=null; return; }
      if (t.clientX-x0 < 8) return;
      live=true; el.style.transition='none'; el.classList.add('swiping');
    }
    v=(t.clientX-lastX)/Math.max(1,now-lastT); lastX=t.clientX; lastT=now;
    dx=Math.max(0, t.clientX-x0);
    el.style.transform=`translateX(${dx}px)`;
    e.preventDefault();
  }, {passive:false});
  const end=()=>{
    if (x0===null) return; x0=null;
    if (!live) return;
    el.style.transition=''; el.classList.remove('swiping');
    if (dx > el.offsetWidth*0.33 || (v>0.5 && dx>24)){ haptic('tap'); el.style.transform='translateX(100%)'; back(); }
    else el.style.transform='';
  };
  el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
}
// iOS Safari only shows :active press states once a touchstart listener exists
document.addEventListener('touchstart', ()=>{}, {passive:true});
// Esc closes the top layer (keyboards on iPad and desktop)
window.addEventListener('keydown', e=>{ if (e.key==='Escape' && stack.length && !e.defaultPrevented && !e.target.closest('input,textarea,select')) back(); });

// Bottom sheet. render(body, layer). Drag the handle down to dismiss.
export function openSheet(render, opts){
  opts=opts||{};
  const scrim=document.createElement('div'); scrim.className='scrim';
  const el=document.createElement('div');
  el.className='sheet'+(opts.cls?' '+opts.cls:'');
  el.setAttribute('role','dialog');
  el.innerHTML=`<div class="sheet-handle"></div><div class="sheet-inner"></div>`;
  const root = opts.root || document.body;
  root.append(scrim, el);
  const layer = { el, kind:'sheet', close:(fromPop, instant)=>{
    if (opts.onClose) opts.onClose();
    el.classList.remove('in'); scrim.classList.remove('in');
    setTimeout(()=>{ el.remove(); scrim.remove(); }, instant ? 0 : 280);
    if (!fromPop){ const i=stack.indexOf(layer); if (i>-1){ stack.splice(i,1); ignorePop++; history.back(); } }
  }};
  el._layer = layer;
  const inner=el.querySelector('.sheet-inner');
  render(inner, layer);
  scrim.addEventListener('click', ()=>back());
  // drag down to close, as on iPhone: from the grabber, or from anywhere once the content is
  // scrolled to the top. A flick closes it too; pulling up stretches a little and springs back.
  const handle=el.querySelector('.sheet-handle');
  let y0=null, dy=0, lastY=0, lastT=0, v=0;
  const begin=y=>{ y0=lastY=y; dy=0; v=0; lastT=performance.now(); el.style.transition='none'; scrim.style.transition='none'; };
  const move=y=>{
    const t=performance.now(); v=(y-lastY)/Math.max(1,t-lastT); lastY=y; lastT=t;
    dy=y-y0;
    const shown = dy>=0 ? dy : -Math.sqrt(-dy)*2.4;   // rubber band past the top
    el.style.transform=`translateY(${shown}px)`;
    scrim.style.opacity = dy>0 ? String(Math.max(0, 1-dy/el.offsetHeight)) : '';
  };
  const end=()=>{
    if (y0===null) return; y0=null;
    el.style.transition=''; scrim.style.transition='';
    if (dy > el.offsetHeight*0.3 || (v > 0.55 && dy > 16)){
      haptic('tap');
      el.style.transform='translateY(var(--sheet-off))'; scrim.style.opacity='0';
      back();
    } else { el.style.transform=''; scrim.style.opacity=''; }
  };
  handle.addEventListener('pointerdown', e=>{ begin(e.clientY); handle.setPointerCapture(e.pointerId); });
  handle.addEventListener('pointermove', e=>{ if (y0!==null) move(e.clientY); });
  handle.addEventListener('pointerup', end); handle.addEventListener('pointercancel', end);
  // the body: touch events, so the sheet can take over from scrolling at the top edge
  let tx=0, ty=0, armed=false;
  inner.addEventListener('touchstart', e=>{
    const t=e.touches[0]; tx=t.clientX; ty=t.clientY;
    armed = e.touches.length===1 && inner.scrollTop<=0 && !e.target.closest('input,textarea,select,[data-nodrag],.reel,canvas');
  }, {passive:true});
  inner.addEventListener('touchmove', e=>{
    if (!armed) return;
    const t=e.touches[0];
    if (y0===null){
      const ddx=t.clientX-tx, ddy=t.clientY-ty;
      if (Math.abs(ddy)<6 && Math.abs(ddx)<6) return;
      if (ddy<=0 || Math.abs(ddx)>Math.abs(ddy) || inner.scrollTop>0){ armed=false; return; }
      begin(t.clientY);
    }
    e.preventDefault(); move(t.clientY);
  }, {passive:false});
  inner.addEventListener('touchend', ()=>{ armed=false; end(); });
  inner.addEventListener('touchcancel', ()=>{ armed=false; end(); });
  nextFrame(()=>{ el.classList.add('in'); scrim.classList.add('in'); });
  pushLayer(layer);
  return el;
}

/* =========================================================
   TOAST
   ========================================================= */
let toastTimer=null;
// toast(msg) · toast(msg, 'Undo', fn, ms) · toast(msg, [['Undo', fn], ['View on map', fn2]], null, ms)
export function toast(msg, action, fn, ms){
  let el=$('#toast');
  const actions = Array.isArray(action) ? action : (action ? [[action, fn]] : []);
  el.innerHTML=`<span class="toast-msg"></span>${actions.map((_,i)=>`<button class="toast-btn" data-i="${i}"></button>`).join('')}`;
  el.querySelector('.toast-msg').textContent=msg;
  actions.forEach(([label, f], i)=>{ const b=el.querySelector(`[data-i="${i}"]`); b.textContent=label; b.onclick=()=>{ el.classList.remove('show'); f(); }; });
  el.classList.toggle('multi', actions.length>1); el.classList.add('show');
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>el.classList.remove('show'), ms||(actions.length?5000:2400));
}
/* =========================================================
   COMPONENTS
   ========================================================= */
export function topbar({title, eyebrow, back:showBack=true, actions='', profile=true, center=false, progress=null}){
  return `<header class="topbar${center?' center':''}">
    ${showBack?`<button class="icon-btn" data-act="back" aria-label="Back">${icon('arrow_back')}</button>`:''}
    <div class="tb-title">
      ${eyebrow?`<span class="tb-eyebrow">${esc(eyebrow)}</span>`:''}
      ${title?`<h1>${esc(title)}</h1>`:''}
      ${progress?`<span class="tb-progress">${Array.from({length:progress[1]},(_,i)=>`<i class="${i===progress[0]?'on':''}"></i>`).join('')}</span>`:''}
    </div>
    <div class="tb-actions">${actions}${profile?`<button class="profile-btn" data-act="profile" aria-label="Your profile">${currentUser()?avatarHTML(currentUser(),44):icon('person')}</button>`:''}</div>
  </header>`;
}
// onboarding setup steps (handle, avatar, crew): one indicator, the same on each
export const SETUP_STEPS = 3;
export function setupProgress(n){
  // the bars only (audit Q13); a screen reader hears "Step n of 3"
  return `<div class="mt8 setup-progress" role="progressbar" aria-valuemin="1" aria-valuemax="${SETUP_STEPS}" aria-valuenow="${n}" aria-label="Step ${n} of ${SETUP_STEPS}"><span class="bars" aria-hidden="true">${Array.from({length:SETUP_STEPS},(_,i)=>`<i class="${i<n-1?'done':i===n-1?'on':''}"></i>`).join('')}</span></div>`;
}
export function catChip(id, on, count){
  const c=catById(id); if (!c) return '';
  return `<button class="cat-chip${on?' on':''}" data-cat="${id}" style="--c:${c.color}"><span class="cc-ico">${iconSvg(id, on?'#fff':c.color)}</span>${esc(c.label)}${count!=null?`<em>${count}</em>`:''}</button>`;
}
export function starsStatic(r, size){
  r=+r||0; let o='';
  for (let k=1;k<=5;k++) o+=`<i class="${k<=r?'on':(k-0.5===r?'half':'')}">★</i>`;
  return `<span class="stars" style="font-size:${size||14}px">${o}</span>`;
}
export function ratingPill(r, cls){ return r ? `<span class="rating-pill ${cls||''}">${icon('star','',true)}${fmtRating(r)}</span>` : ''; }
// star input with halves: tap the left half of a star for .5, tap the same value again to clear
export function starInput(el, value, onChange){
  const draw=()=>{ el.innerHTML=[1,2,3,4,5].map(k=>`<button type="button" data-v="${k}" class="${k<=value?'on':(k-0.5===value?'half':'')}" aria-label="${k} star${k>1?'s':''}">★</button>`).join(''); };
  draw();
  el.addEventListener('click', e=>{
    const b=e.target.closest('button'); if (!b) return;
    const r=b.getBoundingClientRect(), half = e.clientX && (e.clientX-r.left) < r.width/2;
    const v=parseInt(b.dataset.v,10)-(half?0.5:0);
    value = v===value ? 0 : v; draw(); haptic('tick'); onChange && onChange(value);
  });
  return { get:()=>value, set:v=>{ value=v; draw(); } };
}

/* ---------- stamps: the six map states ---------- */
// state: unlit | want | visited | private | crew | cluster
export function stampHTML(state, o){
  o=o||{};
  const cat = catById(o.cat) || CATEGORIES[0];
  const ico = iconSvg(cat.id, state==='unlit' ? '#a8957c' : (state==='crew' && !o.ring ? '#486636' : '#7e5700'));
  let inner='', marks='';
  if (state==='cluster'){
    inner = `<span class="st-count">${o.count}</span><span class="st-mini">${(o.cats||[]).slice(0,4).map(c=>iconSvg(c,'#7e5700')).join('')}</span>`;
    // whose places are in it: up to three owner colours, so the crew shows even in the wide view
    if (o.dots && o.dots.length) marks += `<span class="st-dots">${o.dots.map(c=>`<i style="--o:${c}"></i>`).join('')}</span>`;
  } else {
    inner = `<span class="st-ico">${ico}</span>${o.label?`<span class="st-label">${esc(o.label)}</span>`:''}`;
  }
  if (state==='want') marks += `<span class="st-ribbon">TRY</span>`;
  if (state==='visited' && o.visits>1) marks += `<span class="st-badge">#${o.visits}</span>`;
  if ((state==='visited' || state==='crew') && o.rating) marks += `<span class="st-score">★${fmtRating(o.rating)}</span>`;
  if (state==='private') marks += `<span class="st-lock">${icon('lock','',true)}</span>`;
  if (state==='popular') marks += `<span class="st-pop">${icon('auto_awesome','',true)}</span>`;
  if (state==='crew' && o.avatars) marks += `<span class="st-avs">${o.avatars}</span>`;
  // whose it is: the ring in their pin colour, and their face in a small circle (crew view, close up)
  if (o.head) marks += `<span class="st-head">${o.head}</span>`;
  // shared with a crew: a teal band between two ink lines (a shape, not just a colour), with the owner's face
  return `<span class="stamp st-${state}${o.big?' big':''}${o.ring?' owned':''}${o.shared?' shared':''}"${o.ring?` style="--ring:${o.ring}"`:''}><span class="st-paper">${inner}</span>${marks}</span>`;
}

/* ---------- polaroid ---------- */
export function polaroidHTML({src, caption, id, rot, tape=true, badge='', cls='', sub=''}){
  const r = rot!=null ? rot : tilt(id||caption||src, 5);
  return `<figure class="polaroid ${cls}" style="--r:${r.toFixed(2)}deg" ${id?`data-photo="${esc(id)}"`:''}>
    ${tape?'<span class="tape"></span>':''}
    <span class="pol-img">${src?`<img src="${esc(src)}" alt="" loading="lazy">`:''}${badge}</span>
    ${caption||sub?`<figcaption>${caption?`<span class="cap">${esc(caption)}</span>`:''}${sub}</figcaption>`:''}
  </figure>`;
}

/* ---------- misc ---------- */
export function seg(name, options, value){
  return `<div class="seg" data-seg="${name}">${options.map(([v,l,ic])=>`<button type="button" data-v="${v}" class="${v===value?'on':''}">${ic?icon(ic):''}${l}</button>`).join('')}</div>`;
}
export function bindSeg(root, name, fn){
  const el=root.querySelector(`[data-seg="${name}"]`); if (!el) return;
  el.addEventListener('click', e=>{
    const b=e.target.closest('button'); if (!b) return;
    if (!b.classList.contains('on')) haptic('tick');
    el.querySelectorAll('button').forEach(x=>x.classList.toggle('on', x===b));
    fn(b.dataset.v);
  });
}
export function toggleHTML(id, on, label){ return `<button type="button" class="switch${on?' on':''}" role="switch" aria-checked="${on}" ${id?`id="${id}"`:''} aria-label="${esc(label||'')}"><i></i></button>`; }
export function bindToggle(el, fn){
  el.addEventListener('click', ()=>{ haptic('tick'); const on=!el.classList.contains('on'); el.classList.toggle('on',on); el.setAttribute('aria-checked',on); fn(on); });
}
export async function share({title, text, url}){
  try{
    if (navigator.share){ await navigator.share({title, text, url}); return 'shared'; }
  }catch(e){ if (e && e.name==='AbortError') return 'cancelled'; }
  try{ await navigator.clipboard.writeText(url||text); toast('Link copied'); return 'copied'; }catch(_){ prompt('Copy this link', url||text); return 'prompted'; }
}
export async function copy(text, msg){ try{ await navigator.clipboard.writeText(text); toast(msg||'Copied'); }catch(_){ prompt('Copy', text); } }
// resize + compress a picked image file to a JPEG blob
export function compressImage(file, maxSide, quality){
  maxSide=maxSide||1280; quality=quality||0.8;
  return new Promise((res, rej)=>{
    const url=URL.createObjectURL(file), img=new Image();
    img.onload=()=>{
      const s=Math.min(1, maxSide/Math.max(img.width,img.height));
      const w=Math.round(img.width*s), h=Math.round(img.height*s);
      const c=document.createElement('canvas'); c.width=w; c.height=h;
      c.getContext('2d').drawImage(img,0,0,w,h);
      URL.revokeObjectURL(url);
      c.toBlob(b=>b?res(b):rej(new Error('encode')), 'image/jpeg', quality);
    };
    img.onerror=()=>{ URL.revokeObjectURL(url); rej(new Error('decode')); };
    img.src=url;
  });
}

/* ---------- "Who's this for?" ----------
   Chosen on every save: Just me, or one or more of your crews. Nothing is picked for you.
   sel: null = not chosen yet, [] = just me, [crewId, …] = those crews */
export function whoDefault(sel){ return sel!==undefined && sel!==null ? sel : (myCrews().length ? null : []); }
export function whoHTML(sel){
  const crews = myCrews();
  if (!crews.length) return `<div class="note">${icon('lock')}<span><b>Just you</b> for now. Start or join a crew to share places.</span></div>`;
  const card = (id, on, ic, title, sub)=>`<button type="button" class="radio-card${on?' on':''}" data-who="${id}" aria-pressed="${on}"><span class="rc-head">${icon(ic,'',on)}<span class="trunc">${title}</span></span><p class="trunc">${sub}</p></button>`;
  return `<div class="who-grid" role="group" aria-label="Who's this for?">${card('me', !!sel && !sel.length, 'lock', 'Just me', 'Only you can see it')}${crews.map(c=>card(c.id, !!sel && sel.includes(c.id), 'groups', esc(c.name), c.memberIds.length+(c.memberIds.length===1?' member':' members'))).join('')}</div>`
    + (crews.length>1 ? `<p class="muted small mt8">Pick one crew or several.</p>` : '');
}
export function bindWho(root, get, set){
  root.querySelectorAll('[data-who]').forEach(b=>b.onclick=()=>{
    const id = b.dataset.who, prev = get() || [];
    if (id==='me') return set([]);
    const next = prev.includes(id) ? prev.filter(x=>x!==id) : [...prev, id];
    set(next.length ? next : null);
  });
}
// "Only you can see it." / "Shared with Family and Work."
export function whoText(sel){
  const names = myCrews().filter(c=>(sel||[]).includes(c.id)).map(c=>c.name);
  if (!names.length) return 'Only you can see it.';
  return 'Shared with '+(names.length===1 ? names[0] : names.slice(0,-1).join(', ')+' and '+names[names.length-1])+'.';
}
// a small sheet asking who something is for, then done(sel)
export function askWho({ title, action, sel }, done){
  if (!myCrews().length) return done([]);
  let cur = sel===undefined ? null : sel;
  openSheet((body, layer)=>{
    const paint = ()=>{
      body.innerHTML = `<div class="sheet-head"><div class="grow"><span class="eyebrow">Who's this for?</span><h2 class="h-md">${esc(title||'Who can see it?')}</h2></div></div>
        <div class="mt16">${whoHTML(cur)}</div>
        <div class="sheet-foot"><button class="btn btn-gold btn-block" id="awGo">${esc(action||'Done')}</button></div>`;
      bindWho(body, ()=>cur, v=>{ cur=v; paint(); });
      body.querySelector('#awGo').onclick = ()=>{ if (cur===null) return toast('Choose who it’s for'); layer.close(); done(cur); };
    };
    paint();
  });
}

/* ---------- category picker: the 3 most used (plus anything picked), "+N more" for the rest ---------- */
const CAT_ORDER = ['restaurant','coffee','karak','dessert','shisha','burger','icecream','pizza','fastfood','cafeteria','matcha','acai','froyo'];
export function topCategories(n){
  const count = {}; allVenues().forEach(v=>(v.categories||[]).forEach(c=>{ count[c]=(count[c]||0)+1; }));
  const order = id => { const i=CAT_ORDER.indexOf(id); return i<0 ? 99 : i; };
  return CATEGORIES.map(c=>c.id).sort((a,b)=>(count[b]||0)-(count[a]||0) || order(a)-order(b)).slice(0, n||3);
}
// on: ids shown selected; keep: ids always visible (e.g. picked ones); open: show everything
export function catPickerHTML(on, opts){
  opts = opts||{};
  const top = topCategories(3), keep = new Set([...top, ...(opts.keep||on||[])]);
  const order = [...top, ...CATEGORIES.map(c=>c.id).filter(id=>!top.includes(id))];
  const extra = order.filter(id=>!keep.has(id)).length;
  return order.map(id=>catChip(id, on.includes(id)).replace('class="cat-chip', 'class="cat-chip'+(keep.has(id)?'':' cat-extra'))).join('')
    + (extra ? `<button type="button" class="cat-more" data-cat-more aria-expanded="${!!opts.open}">${opts.open ? icon('expand_less')+'Fewer' : icon('expand_more')+'+'+extra+' more'}</button>` : '');
}
// call after painting: wrap = the chip container, host = an element that outlives repaints (keeps it open)
export function bindCatPicker(wrap, host){
  if (!wrap) return;
  wrap.classList.add('cat-picker'); wrap.classList.toggle('open', host.dataset.catsOpen==='1');
  const b = wrap.querySelector('[data-cat-more]'); if (!b) return;
  b.onclick = e=>{ e.stopPropagation(); const open = host.dataset.catsOpen!=='1'; host.dataset.catsOpen = open?'1':''; wrap.classList.toggle('open', open); b.setAttribute('aria-expanded', open);
    const n = wrap.querySelectorAll('.cat-extra').length; b.innerHTML = open ? icon('expand_less')+'Fewer' : icon('expand_more')+'+'+n+' more'; };
}
