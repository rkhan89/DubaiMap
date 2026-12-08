// Reminders on this phone. Two kinds:
//   - set here, while the app is open or installed and running: a nudge an hour before a crew plan you're going
//     to, and a heads-up two minutes before the first light show at 7 pm;
//   - real push, to a closed app (migration 0024, api/notify.js): a friend tagged you, made a plan, is going to
//     yours, joined your crew or reacted. Turning reminders on subscribes this phone; off unsubscribes it.
//     On an iPhone, push only works once Koko is added to the Home Screen (iOS 16.4+).
import * as S from './store.js';
import { prefs, setPref } from './prefs.js';
import { LIGHT_SHOWS, now } from './shows.js';
import { toast } from './ui.js';
import { go } from './go.js';
import { APP } from './config.js';
import * as C from './cloud.js';

let reg = null, timers = [];
export async function registerSW(){
  if (!('serviceWorker' in navigator)) return;
  try{ reg = await navigator.serviceWorker.register('sw.js'); }catch(_){}
}
async function notify(title, body, url){
  if (!('Notification' in window) || Notification.permission!=='granted') return;
  const opts = { body, icon:'/icons/icon-192.png', badge:'/icons/icon-monochrome-512.png', data:{ url: url||location.origin } };
  try{ const r = reg || await navigator.serviceWorker?.getRegistration(); if (r){ await r.showNotification(title, opts); return; } }catch(_){}
  try{ new Notification(title, opts); }catch(_){}
}
// next "first show minus two minutes" in Dubai time, as a timestamp
function nextShowHeadsUp(){
  const [h, m] = LIGHT_SHOWS.start.split(':').map(Number);
  const f = new Intl.DateTimeFormat('en-CA', { timeZone:LIGHT_SHOWS.timezone, year:'numeric', month:'2-digit', day:'2-digit' });
  const today = f.format(now());   // YYYY-MM-DD in Dubai
  const at = new Date(`${today}T${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:00+04:00`).getTime() - 2*60e3;
  return at > now().getTime() ? at : at + 864e5;
}
export function scheduleReminders(){
  timers.forEach(clearTimeout); timers = [];
  if (!prefs().notify || !('Notification' in window) || Notification.permission!=='granted' || !S.me()) return;
  const t0 = now().getTime(), me = S.me();
  S.events({upcoming:true}).filter(ev=>ev.rsvps[me.id]==='going').forEach(ev=>{
    const at = new Date(ev.when).getTime() - 3600e3, v = S.venue(ev.venueId);
    if (at > t0 && at - t0 < 864e5) timers.push(setTimeout(()=>notify(`${v?v.name:'Crew plan'} in an hour`, ev.note || 'The crew is meeting soon.'), at - t0));
  });
  if (prefs().shows){
    const at = nextShowHeadsUp();
    if (at - t0 < 864e5) timers.push(setTimeout(()=>notify('Burj Khalifa light show at 7', 'Open the map to watch it light up.'), at - t0));
  }
}
go.scheduleReminders = scheduleReminders;
// real push: subscribe this phone and tell the server (or stop). Quietly does nothing where it isn't possible.
const b64ToBytes = s => { const p = s.replace(/-/g, '+').replace(/_/g, '/'); const raw = atob(p + '='.repeat((4 - p.length % 4) % 4)); return Uint8Array.from(raw, c=>c.charCodeAt(0)); };
export async function pushSubscribe(on){
  try{
    if (!S.cloud || !APP.vapidPublic || !('PushManager' in window) || !('serviceWorker' in navigator)) return false;
    const r = reg || await navigator.serviceWorker.ready;
    let sub = await r.pushManager.getSubscription();
    if (!on){ if (sub){ try{ await C.rpc('delete_my_push_subscription', { p_endpoint:sub.endpoint }); }catch(_){} await sub.unsubscribe(); } return true; }
    if (!sub) sub = await r.pushManager.subscribe({ userVisibleOnly:true, applicationServerKey:b64ToBytes(APP.vapidPublic) });
    const k = sub.toJSON().keys || {};
    await C.rpc('save_push_subscription', { p_endpoint:sub.endpoint, p_p256dh:k.p256dh, p_auth:k.auth });
    return true;
  }catch(_){ return false; }
}
go.setNotify = async on=>{
  if (!on){ setPref('notify', false); scheduleReminders(); pushSubscribe(false); return true; }
  if (!('Notification' in window)){ toast("This browser can't show notifications"); return false; }
  const p = await Notification.requestPermission();
  if (p !== 'granted'){ setPref('notify', false); toast('Notifications are blocked for this site'); return false; }
  setPref('notify', true); scheduleReminders(); pushSubscribe(true);
  notify('Reminders are on', "We'll nudge you before crew plans.");
  return true;
};
