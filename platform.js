// OR Sim platform: accounts, saved scores, feedback, interest list and anonymous usage counts.
// Everything works signed out. Scores are kept on this device; an account keeps a copy of them.
// The account library is fetched only when it is needed: a stored session, a sign-in link, or the account window.
const API = 'https://roionuhtmbcjsiiqicuu.supabase.co';
const KEY = 'sb_publishable_n4qS5JDCGGarzCj7aOguTA_nZ_66JlK'; // public key; access is limited by row level security
const LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/+esm';
export const VERSION = '0.9';
export const ROLES = [['srna', 'Nurse anesthesia student (SRNA)'], ['crna', 'CRNA'], ['aa_student', 'Anesthesiologist assistant student'], ['nursing_student', 'Nursing student'], ['rn', 'Registered nurse'], ['rt_student', 'Respiratory therapy student'], ['rt', 'Respiratory therapist'], ['paramedic', 'Paramedic or EMT'], ['resident', 'Resident or medical student'], ['educator', 'Faculty or simulation educator'], ['other', 'Something else']];

const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },   // false: the browser refused the write
};
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
try { if (new URLSearchParams(location.search).has('notrack')) localStorage.setItem('orsim-notrack', '1'); } catch (e) { /* ignore */ }

// The sign-in library keeps its session under this key. Reading it tells us, without the library, whether anyone is signed in here.
const TOKEN = 'sb-' + new URL(API).hostname.split('.')[0] + '-auth-token';
const hasStored = () => { try { return localStorage.getItem(TOKEN) != null; } catch (e) { return false; } };
const storedUser = () => { const v = store.get(TOKEN, null); return v && v.user && v.user.id ? v.user : null; };
// A link from an email (password reset) carries its result in the address. Read it before the library clears it.
const HASH = (() => { try { return String(location.hash || ''); } catch (e) { return ''; } })();
const fromLink = /[#&](access_token|error|error_code|error_description)=/.test(HASH);
let wantNewPass = /[#&]type=recovery(&|$)/.test(HASH), linkFailed = /[#&]error(_code|_description)?=/.test(HASH), recoveryDone = false;
const WAIT = 6000;   // how long a page waits for the account library before carrying on without it

let sb = null, ready = null, user = null, profile = null;
let bootP = null, booted = false, settled = false, unreachable = false, signingIn = false, asking = false, stamp = 0, lastSig = null;
const subs = new Set();
const call = f => { try { f(user, profile); } catch (e) { console.error(e); } };
const sig = () => [sb ? 1 : 0, unreachable ? 1 : 0, user ? user.id + '/' + user.email : '', stamp].join('|');
// Listeners hear about a change once: a repeat of the same state (a refreshed token, a tab coming back) is not passed on.
function emit() { const s = sig(); if (s === lastSig) return; lastSig = s; subs.forEach(call); }
export const onAuth = f => { subs.add(f); if (settled) Promise.resolve().then(() => { if (subs.has(f)) call(f); }); return () => subs.delete(f); };
export const currentUser = () => user;
export const currentProfile = () => profile;
export const available = () => !!sb;
export const accountDown = () => unreachable;   // signed in on this browser, but the account service did not answer

// Call on every page. Signed out, it costs nothing: no library, no request.
export function init() {
  if (ready) return ready;
  ready = (hasStored() || fromLink ? reach() : Promise.resolve(null)).then(() => { settled = true; emit(); return sb; });
  return ready;
}
// The account client, or null if the library has not arrived after about six seconds. A late arrival still finishes in the background.
function reach() {
  if (booted) return Promise.resolve(sb);
  return Promise.race([boot(), new Promise(r => setTimeout(r, WAIT, null))]).then(() => { if (!booted) { unreachable = hasStored(); settled = true; emit(); } return booted ? sb : null; });
}
function boot() {
  if (bootP) return bootP;
  bootP = (async () => {
    try {
      const { createClient } = await import(LIB);
      sb = createClient(API, KEY);
      // Subscribe before anything is awaited: the password-recovery event fires once, straight after the client starts.
      // Never call the client from inside this callback; hand off to a timer first.
      sb.auth.onAuthStateChange((ev, session) => setTimeout(() => authEvent(ev, session), 0));
      const { data } = await sb.auth.getSession();
      await setUser(data && data.session ? data.session.user : null);
    } catch (e) { sb = null; bootP = null; }   // a later click may try again
    booted = !!sb; unreachable = !sb && hasStored();
    settled = true; emit();
    if (sb) afterLink();
    return sb;
  })();
  return bootP;
}
async function authEvent(ev, session) {
  if (!sb) return;
  if (ev === 'PASSWORD_RECOVERY' && !recoveryDone) wantNewPass = true;
  await setUser(session ? session.user : null);
  if (!booted || asking) return;   // boot() reports the first state itself; an open question reports when it is answered
  if (user && signingIn) { signingIn = false; if (unclaimedRows().length) { asking = true; try { await askAdopt(); } finally { asking = false; } } }
  emit(); afterLink();
}
function afterLink() {
  if (wantNewPass && user) { wantNewPass = false; linkFailed = false; recoveryDone = true; openAccount('newpass'); }
  else if (linkFailed || (wantNewPass && !user)) {
    wantNewPass = false; linkFailed = false; recoveryDone = true;
    try { if (/[#&]error/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* leave the address alone */ }
    if (!user) viewAuth('signin', 'That link has expired or was already used. Type your email and choose “Forgot your password?” for a new one.');
  }
}
let userQ = Promise.resolve();   // one change at a time, so two events cannot fetch the profile twice
const setUser = u => (userQ = userQ.then(() => setUserNow(u)));
async function setUserNow(u) {
  try {
    const changed = (u && u.id) !== (user && user.id); user = u || null;
    if (!u) { profile = null; return; }
    if (!changed && profile) return;
    try { const { data } = await sb.from('profiles').select('display_name, role, program, grad_year, plan').eq('id', u.id).maybeSingle(); profile = data || { plan: 'free' }; } catch (e) { profile = { plan: 'free' }; }
    await syncAttempts();
  } catch (e) { /* stay as we are */ }
}

// ---------------------------------------------------------------- attempts
// One record per graded run, kept in this browser. `owner` is the account it belongs to (null: made while signed out),
// `synced` says the account has it, `rejected` that the server refused it, `skip` that a signed-in learner said "not mine".
const ATT = 'orsim-attempts', KEEP = 300, REFUSED = [400, 409, 413, 422];
const mem = [];   // records this page could not write to storage; they live until the page closes
const disk = () => { const v = store.get(ATT, []); return Array.isArray(v) ? v.filter(a => a && typeof a === 'object') : []; };
const rows = () => disk().concat(mem);
// Keep the newest 300, but only ever drop records the account already has.
export const trimAttempts = all => { let drop = all.length - KEEP; return drop > 0 ? all.filter(a => !(a.synced && drop-- > 0)) : all; };
const write = all => store.set(ATT, trimAttempts(all)) || store.set(ATT, all.filter(a => !a.synced));   // if the browser is full, let go of copies the account has
// Change records in place, wherever they live. Storage is read again first, so a save made meanwhile is never overwritten.
function update(fn) { const all = disk(); let n = 0; all.concat(mem).forEach(a => { if (fn(a)) n++; }); if (n) { write(all); stamp++; } return n; }
const int = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(+v || 0)));
const cleanItems = items => (items || []).slice(0, 60).map(i => ({ label: String(i.label).slice(0, 80), pts: +i.pts || 0, got: Math.round((+i.got || 0) * 10) / 10, crit: !!i.crit }));
const row = a => ({ client_id: a.client_id, patient: a.patient, mode: a.mode, comp: a.comp || null, fault: !!a.fault, machine: a.machine || null, pct: a.pct, letter: a.letter, passed: !!a.passed, case_seconds: int(a.case_seconds, 0, 100000), min_spo2: a.min_spo2 == null ? null : int(a.min_spo2, 0, 100), items: a.items, app_version: VERSION, created_at: a.created_at });
const waiting = uid => rows().filter(a => !a.synced && a.rejected !== VERSION && a.owner === uid);
let syncQ = Promise.resolve();
const syncAttempts = () => (syncQ = syncQ.then(syncNow, syncNow));
async function syncNow() {
  if (!sb || !user) return;
  const uid = user.id, mine = waiting(uid); if (!mine.length) return;
  const send = async list => { try { const r = await sb.from('attempts').upsert(list.map(row), { onConflict: 'user_id,client_id', ignoreDuplicates: true }); return r.error ? (r.status || 0) : 200; } catch (e) { return 0; } };
  const ok = new Set(), bad = new Set(); let up = true;   // up: the server is still answering
  for (let i = 0; i < mine.length && up; i += 100) {
    const part = mine.slice(i, i + 100), s = await send(part);
    if (s === 200) part.forEach(a => ok.add(a.client_id));
    else if (!REFUSED.includes(s)) up = false;   // no connection, or the server is unwell: everything stays for the next try
    else if (part.length === 1) bad.add(part[0].client_id);
    // The server refused the batch. Send the records one at a time, so one bad record cannot hold back the good ones.
    else for (const a of part) { const s1 = await send([a]); if (s1 === 200) ok.add(a.client_id); else if (REFUSED.includes(s1)) bad.add(a.client_id); else { up = false; break; } }
  }
  // A refused record stays on the device and is not sent again by this version of the app.
  if (ok.size || bad.size) update(a => { if (ok.has(a.client_id)) { a.synced = true; a.owner = uid; delete a.rejected; return true; } if (bad.has(a.client_id)) { a.rejected = VERSION; return true; } return false; });
}
// Resolves to { where, id, saved }. where: 'account' (the account has it), 'device' (kept in this browser) or 'none'
// (nothing could be kept: saved is false). failed: true means it did not reach an account it should have reached.
export async function saveAttempt(a) {
  a = a || {};
  const me = user || storedUser(), id = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
  const rec = { client_id: id, owner: me ? me.id : null, synced: false, patient: String(a.patient == null ? '' : a.patient).slice(0, 40), mode: a.mode, comp: a.comp ? String(a.comp).slice(0, 20) : null, fault: !!a.fault, machine: a.machine ? String(a.machine).slice(0, 20) : null, pct: int(a.pct, 0, 100), letter: a.letter, passed: !!a.passed, case_seconds: int(a.case_seconds, 0, 100000), min_spo2: a.min_spo2 == null ? null : int(a.min_spo2, 0, 100), items: cleanItems(a.items), created_at: new Date().toISOString() };
  const all = disk(); all.push(rec);
  const kept = write(all) && disk().some(x => x.client_id === id);   // read it back: some browsers refuse without saying so
  if (!kept) mem.push(rec);
  if (ready) await ready;
  if (!booted && !unreachable && hasStored()) await reach();   // a save for a signed-in learner needs the account
  if (sb && user) {
    if (rec.owner !== user.id) update(x => (x.client_id === id && !x.owner ? ((x.owner = user.id), true) : false));
    await syncAttempts();
    if (isSynced(id)) return { where: 'account', id, saved: true };
    return kept ? { where: 'device', id, saved: true, failed: true } : { where: 'none', id, saved: false, failed: true };
  }
  if (!kept) return { where: 'none', id, saved: false, failed: true };
  return me ? { where: 'device', id, saved: true, failed: true } : { where: 'device', id, saved: true };
}
export const isSynced = id => rows().some(x => x.client_id === id && x.synced);
const COLS = 'client_id, patient, mode, comp, fault, machine, pct, letter, passed, case_seconds, min_spo2, items, created_at';
const when = a => Date.parse(a.created_at) || 0, newest = list => list.map((a, i) => [a, i]).sort((x, y) => when(y[0]) - when(x[0]) || y[1] - x[1]).map(x => x[0]);
const here = a => (a.synced ? a : Object.assign({}, a, { local: true }));   // local: on this device only
// Resolves to { where, rows }, newest first. Signed in, rows are the account's plus any on this device that have not reached it
// (each marked local: true). unreachable: true means the account could not be read and rows are this device's copy.
let listing = null;   // callers that ask at the same moment, in the same state, share one request
export function listAttempts() { const key = sig(); if (!listing || listing.key !== key) { const l = listing = { key, p: list().finally(() => { if (listing === l) listing = null; }) }; } return listing.p; }
async function list() {
  await init();
  if (sb && user) {
    const uid = user.id;
    try {
      const { data, error } = await sb.from('attempts').select(COLS).order('created_at', { ascending: false }).limit(500);
      if (!error && Array.isArray(data)) { const got = new Set(data.map(r => r.client_id)), extra = rows().filter(a => a.owner === uid && !a.synced && !got.has(a.client_id)).map(here); return { where: 'account', rows: extra.length ? newest(data.concat(extra)) : data, local: extra.length }; }
    } catch (e) { /* fall back to the device copy */ }
    return { where: 'device', rows: newest(rows().filter(a => a.owner === uid).map(here)), unreachable: true };
  }
  const su = unreachable ? storedUser() : null;
  if (su) return { where: 'device', rows: newest(rows().filter(a => a.owner === su.id).map(here)), unreachable: true };
  return { where: 'device', rows: rows().filter(a => !a.owner).reverse() };
}
// Scores made on this device while nobody was signed in. They are never added to an account without asking:
// on a shared computer they may be someone else's.
const unclaimedRows = () => rows().filter(a => !a.owner && !a.skip && !a.synced);
export const unclaimed = () => (sb && user ? unclaimedRows().length : 0);
export async function claimAttempts(yes) {
  if (!sb || !user) return { added: 0 };
  const uid = user.id, ids = new Set(unclaimedRows().map(a => a.client_id)); if (!ids.size) return { added: 0 };
  update(a => { if (!ids.has(a.client_id)) return false; if (yes) a.owner = uid; else a.skip = true; return true; });
  if (yes) await syncAttempts();
  emit();
  return { added: yes ? ids.size : 0 };
}
// Try again when the connection comes back, or the tab is looked at again, if anything is still waiting.
async function retry() {
  const me = user || storedUser(); if (!me || !waiting(me.id).length) return;
  if (!booted) await reach();
  if (sb && user) { await syncAttempts(); emit(); }
}
try { addEventListener('online', retry); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') retry(); }); } catch (e) { /* no window */ }

// ---------------------------------------------------------------- usage counts, feedback, interest list
// Counts are a plain request: they never need the account library and never carry an email.
export function track(name, props) {
  try {
    if (local || navigator.doNotTrack === '1' || localStorage.getItem('orsim-notrack')) return;
    let id = localStorage.getItem('orsim-anon'); if (!id) { id = Math.random().toString(36).slice(2, 12) + Date.now().toString(36); localStorage.setItem('orsim-anon', id); }
    const body = JSON.stringify({ name, anon_id: id, signed_in: !!(user || hasStored()), props: props || null });
    fetch(API + '/rest/v1/events', { method: 'POST', keepalive: true, headers: { apikey: KEY, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body }).catch(() => {});
  } catch (e) { /* never let counting break the app */ }
}
// Errors from here carry plain words in .message and a .kind: 'refused' (the server would not take the value),
// 'network' (it could not be reached) or 'server' (it answered, but not with a yes).
const fail = (kind, text) => Object.assign(new Error(text), { kind });
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;   // the same shape the database checks
async function post(table, body, anon) {
  const headers = { apikey: KEY, 'Content-Type': 'application/json', Prefer: 'return=minimal' };
  if (!anon && sb && user) { try { const { data } = await sb.auth.getSession(); if (data.session) headers.Authorization = 'Bearer ' + data.session.access_token; } catch (e) { /* send signed out */ } }
  let r;
  try { r = await fetch(API + '/rest/v1/' + table, { method: 'POST', headers, body: JSON.stringify(body) }); }
  catch (e) { throw fail('network', 'Could not reach the server. Check your connection and try again.'); }
  if (r.ok) return;
  if (REFUSED.includes(r.status)) throw fail('refused', table === 'leads' ? 'That email address was not accepted. Check it and try again.' : 'That message was not accepted. Try a shorter one.');
  throw fail('server', r.status === 429 ? 'Too many tries. Wait a minute and try again.' : 'The server could not take that just now. Try again in a minute.');
}
// A field people never see. Programs that fill in every box fill this one too, and what they send is dropped.
const HP = 'confirm_topic';
export function guardForm(form) {
  if (!form || form.querySelector('input[name="' + HP + '"]')) return;
  const d = document.createElement('div'); d.setAttribute('aria-hidden', 'true'); d.style.cssText = 'position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden';
  d.innerHTML = `<label>Leave this box empty <input type="text" name="${HP}" tabindex="-1" autocomplete="off"></label>`; form.appendChild(d);
}
const trapped = () => { try { return [...document.querySelectorAll('input[name="' + HP + '"]')].some(i => i.value !== ''); } catch (e) { return false; } };
try { document.querySelectorAll('form.lead, form[data-guard]').forEach(guardForm); } catch (e) { /* no page */ }
// opts.anonymous: send without the account email and without the account id.
export async function sendFeedback(message, email, context, opts) {
  if (trapped()) return;
  const anon = !!(opts && opts.anonymous);
  await post('feedback', { message: String(message).slice(0, 4000), email: email ? String(email).slice(0, 200) : (!anon && user ? user.email : null), page: location.pathname.slice(-200), context: Object.assign({ w: innerWidth, h: innerHeight, v: VERSION, touch: matchMedia('(pointer: coarse)').matches }, context || {}) }, anon);
  track('feedback');
}
export async function joinList(lead) {
  lead = lead || {};
  if (lead[HP] || trapped()) return;
  const email = String(lead.email == null ? '' : lead.email).trim().slice(0, 200);
  if (email.length < 5 || !EMAIL.test(email)) throw fail('refused', 'That email address does not look right. Check it and try again.');
  await post('leads', { email, kind: lead.kind === 'program' ? 'program' : 'individual', role: lead.role ? String(lead.role).slice(0, 40) : null, program: lead.program ? String(lead.program).slice(0, 160) : null, note: lead.note ? String(lead.note).slice(0, 2000) : null });
  track('lead', { kind: lead.kind || 'individual' });
}

// ---------------------------------------------------------------- account window
// Every rule for the window sits under #pf-win and starts from the browser's own defaults (all: revert),
// so the window looks the same whatever style sheet the host page has.
const W = '#pf-win', F = "'Barlow Semi Condensed',system-ui,sans-serif";
const CSS = `
${W}{position:fixed;inset:0;z-index:10000;box-sizing:border-box;background:rgba(5,9,12,.8);display:flex;padding:14px;overflow-y:auto;overscroll-behavior:contain;font:400 16px/1.4 ${F};color:#e8eef2;text-align:left;letter-spacing:0;text-transform:none;-webkit-text-size-adjust:100%;color-scheme:dark}
${W} *{box-sizing:border-box}
${W} .pf-card{position:relative;margin:auto;background:#141b21;color:#e8eef2;border:1px solid #2c373f;border-radius:16px;padding:20px 22px;width:min(440px,100%);box-shadow:0 20px 60px #000a;outline:0}
${W} h2{all:revert;box-sizing:border-box;margin:0 40px 4px 0;font:700 26px/1.15 ${F};letter-spacing:0;color:#e8eef2}
${W} p{all:revert;box-sizing:border-box;margin:6px 0;font:400 16px/1.4 ${F};color:#b7c5ce}
${W} p.pf-fine{font-size:14.5px;color:#93a3ae}
${W} a{all:revert;color:#4fb3f6;text-decoration:underline;font:inherit}
${W} a.pf-tap{display:inline-flex;align-items:center;min-height:44px}
${W} form{all:revert;display:block;margin:0}
${W} label{all:revert;box-sizing:border-box;display:block;margin:10px 0 3px;font:400 13px/1.3 ${F};letter-spacing:.4px;text-transform:uppercase;color:#93a3ae}
${W} input,${W} select,${W} textarea{all:revert;box-sizing:border-box;display:block;width:100%;min-height:44px;margin:0;background:#0e1418;color:#e8eef2;border:1px solid #3a4852;border-radius:8px;padding:9px 10px;font:400 16px/1.3 ${F}}
${W} textarea{min-height:120px;resize:vertical}
${W} input[type=checkbox]{all:revert;box-sizing:border-box;flex:none;width:20px;height:20px;min-height:0;margin:1px 0 0;accent-color:#1f6fb0}
${W} button{all:revert;box-sizing:border-box;min-height:44px;margin:0;padding:0 14px;font:400 16px/1.2 ${F};color:#e8eef2;background:#222d36;border:1px solid #3a4852;border-radius:8px;cursor:pointer;white-space:nowrap;text-align:center}
${W} button.on,${W} button.pf-main{background:#1f6fb0;border-color:#3d93d8;color:#fff;font-weight:600}
${W} button.pf-main{display:block;width:100%;min-height:48px;margin-top:14px;font-size:18px}
${W} button.pf-link{min-height:44px;background:none;border:0;color:#4fb3f6;padding:0;text-decoration:underline;white-space:normal;text-align:left}
${W} button.pf-danger{color:#ff8d8d}
${W} button:disabled{opacity:.55;cursor:default}
${W} button.pf-x{position:absolute;top:6px;right:6px;width:44px;height:44px;min-height:0;padding:0;background:none;border:0;font-size:26px;line-height:1;color:#93a3ae}
${W} [hidden]{display:none!important}
${W} :focus-visible{outline:2px solid #7fd3ff;outline-offset:2px}
${W} .pf-tabs{display:flex;gap:6px;margin:12px 0 4px}${W} .pf-tabs button{flex:1 1 0;min-width:0;padding:0 6px}
${W} .pf-row{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:12px;color:#b7c5ce}${W} .pf-grow{flex:1}
${W} .pf-two{display:grid;grid-template-columns:1fr 1fr;gap:10px;align-items:end}
${W} label.pf-chk{display:flex;gap:9px;align-items:flex-start;margin:12px 0 0;text-transform:none;letter-spacing:0;font-size:15px;line-height:1.35;color:#cfdae1;cursor:pointer}
${W} .pf-msg{margin:10px 0 0;font-size:15px;min-height:1.4em;color:#b7c5ce}${W} .pf-msg.bad{color:#ff8d8d}${W} .pf-msg.ok{color:#7be0a3}
${W} b{font-weight:600;color:#e8eef2;overflow-wrap:anywhere}
.pf-chip{display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:15px}.pf-chip b{font-weight:600}.pf-chip .pf-grow{flex:1}
.pf-chip button.primary{background:#1f6fb0!important;border-color:#3d93d8!important;color:#fff!important;font-weight:600}.pf-chip button.primary:hover{background:#2a82c9!important}
`;
const addCss = () => { if (!document.getElementById('pf-css')) { const s = document.createElement('style'); s.id = 'pf-css'; s.textContent = CSS; document.head.appendChild(s); } };
let back = null, opener = null, winId = 0, whenClosed = null, unlock = null;
const tabbable = () => (back ? [...back.querySelectorAll('a[href], button, input, select, textarea')].filter(n => !n.disabled && n.tabIndex >= 0 && n.getClientRects().length) : []);
function shell(html, focus) {
  addCss();
  const from = back ? opener : document.activeElement, done = whenClosed; whenClosed = null;
  if (back) back.remove();
  else { const r = document.documentElement, o = r.style.overflow, p = r.style.paddingRight, gap = innerWidth - r.clientWidth; r.style.overflow = 'hidden'; if (gap > 0) r.style.paddingRight = gap + 'px'; unlock = () => { r.style.overflow = o; r.style.paddingRight = p; }; }   // the page behind stays put
  if (done) done();
  opener = from; winId++;
  back = document.createElement('div'); back.id = 'pf-win';
  back.innerHTML = `<div class="pf-card" role="dialog" aria-modal="true" aria-labelledby="pf-title" tabindex="-1"><button type="button" class="pf-x" aria-label="Close" data-x>×</button>${html}</div>`;
  const card = back.querySelector('.pf-card'), h = card.querySelector('h2'); if (h) h.id = 'pf-title';
  back.addEventListener('mousedown', e => { if (e.target === back) closeWindow(); }); card.querySelector('[data-x]').onclick = () => closeWindow();
  document.body.appendChild(back);
  const f = (focus !== 'card' && card.querySelector(focus || 'input:not([type=checkbox]):not([hidden]), textarea')) || card, mine = back;
  setTimeout(() => { if (back === mine) f.focus(); }, 30);
  return card;
}
export function closeWindow() {
  if (!back) return;
  back.remove(); back = null; winId++;
  if (unlock) { unlock(); unlock = null; }
  const o = opener, done = whenClosed; opener = null; whenClosed = null;
  try { if (o && o.focus && document.contains(o)) o.focus(); } catch (e) { /* the opener is gone */ }
  if (done) done();
}
try {
  // While the window is open: Escape closes it, Tab stays inside it, and the host page's own keys do not fire.
  document.addEventListener('keydown', e => {
    if (!back) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeWindow(); return; }
    if (e.key === 'Tab') { const t = tabbable(), i = t.indexOf(document.activeElement); if (!t.length) e.preventDefault(); else if (e.shiftKey ? i <= 0 : i < 0 || i === t.length - 1) { e.preventDefault(); t[e.shiftKey ? t.length - 1 : 0].focus(); } }
    e.stopPropagation();
  }, true);
} catch (e) { /* no page */ }
const say = (card, text, cls) => { const m = card.querySelector('.pf-msg'); if (m) { m.textContent = text || ''; m.className = 'pf-msg ' + (cls || ''); } };
const nice = e => { const t = (e && e.message) || String(e); return e && e.kind ? t : /Invalid login/i.test(t) ? 'That email and password do not match an account.' : /already registered/i.test(t) ? 'There is already an account with that email. Sign in instead.' : /rate limit/i.test(t) ? 'Too many tries. Wait a minute and try again.' : /session missing|not authenticated|jwt/i.test(t) ? 'You are no longer signed in. Sign in and try again.' : /different from the old/i.test(t) ? 'That is your current password. Choose a different one.' : /fetch|network|load failed/i.test(t) ? 'Could not reach the server. Check your connection.' : t; };
const roleOpts = sel => '<option value="">Choose…</option>' + ROLES.map(([v, l]) => `<option value="${v}"${v === sel ? ' selected' : ''}>${l}</option>`).join('');

// Opens at once. If the account library is not here yet, the window says so while it loads.
export async function openAccount(view) {
  if (!booted) {
    shell('<h2>Account</h2><p class="pf-msg" role="status">Loading…</p>', 'card'); const id = winId;
    await reach();
    if (winId !== id) return;   // closed, or something else opened, while it loaded
    if (!booted) {
      const card = shell('<h2>Accounts are unavailable</h2><p>The account service could not be reached from this network. Everything else still works, and your scores are kept on this device.</p><button type="button" class="pf-main" data-again>Try again</button>', '[data-again]');
      card.querySelector('[data-again]').onclick = () => openAccount(view); return;
    }
  }
  if (view === 'newpass' && user) return viewNewPass();
  if (user) return viewAccount();
  return viewAuth(view === 'signin' ? 'signin' : 'signup');
}
function viewAuth(mode, note) {
  const up = mode === 'signup';
  const card = shell(`<h2>${up ? 'Create your free account' : 'Sign in'}</h2><p>${up ? 'Keep every score, see what you miss most, and pick up on any device.' : 'Welcome back.'}</p>
    <div class="pf-tabs"><button type="button" data-m="signup" class="${up ? 'on' : ''}" aria-pressed="${up}">Create account</button><button type="button" data-m="signin" class="${up ? '' : 'on'}" aria-pressed="${!up}">Sign in</button></div>
    <form novalidate>
      ${up ? '<label for="pf-name">Name (optional)</label><input id="pf-name" autocomplete="name" maxlength="60">' : ''}
      <label for="pf-email">Email</label><input id="pf-email" type="email" autocomplete="email" required>
      <label for="pf-pass">Password${up ? ' (8 characters or more)' : ''}</label><input id="pf-pass" type="password" autocomplete="${up ? 'new-password' : 'current-password'}" minlength="8" required>
      ${up ? `<label for="pf-role">I am a</label><select id="pf-role">${roleOpts('')}</select>
      <div class="pf-two"><div><label for="pf-prog">Program or school (optional)</label><input id="pf-prog" maxlength="120"></div><div><label for="pf-year">Graduation year (optional)</label><input id="pf-year" inputmode="numeric" maxlength="4" placeholder="2028"></div></div>
      <label class="pf-chk"><input id="pf-ok" type="checkbox"><span>I agree to the <a href="legal.html#terms" target="_blank" rel="noopener">terms</a> and <a href="legal.html#privacy" target="_blank" rel="noopener">privacy notice</a>. This is a study tool, not clinical guidance.</span></label>` : ''}
      <button class="pf-main" type="submit">${up ? 'Create account' : 'Sign in'}</button>
      <div class="pf-msg${note ? ' bad' : ''}" role="status">${esc(note)}</div>
      ${up ? '' : '<div class="pf-row"><button type="button" class="pf-link" data-forgot>Forgot your password?</button></div>'}
    </form>`);
  card.querySelectorAll('[data-m]').forEach(b => b.onclick = () => viewAuth(b.dataset.m));
  const q = id => card.querySelector('#' + id), btn = card.querySelector('.pf-main');
  const forgot = card.querySelector('[data-forgot]');
  if (forgot) forgot.onclick = async () => { const email = q('pf-email').value.trim(); if (!email) return say(card, 'Type your email above first.', 'bad'); say(card, 'Sending…'); let error = null; try { ({ error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: new URL('progress.html', location.href).href })); } catch (e) { error = e; } say(card, error ? nice(error) : 'If that email has an account, a reset link is on its way. Check your junk folder too.', error ? 'bad' : 'ok'); };
  card.querySelector('form').onsubmit = async e => {
    e.preventDefault(); const email = q('pf-email').value.trim(), password = q('pf-pass').value;
    if (!/^\S+@\S+\.\S+$/.test(email)) return say(card, 'That email does not look right.', 'bad');
    if (password.length < 8) return say(card, 'Use a password of 8 characters or more.', 'bad');
    if (up && !q('pf-ok').checked) return say(card, 'Tick the box to agree to the terms first.', 'bad');
    btn.disabled = true; say(card, up ? 'Creating your account…' : 'Signing in…');
    signingIn = true;   // the learner chose to sign in on this page: scores already on the device are offered to them
    try {
      if (up) {
        const year = parseInt(q('pf-year').value, 10);
        const { data, error } = await sb.auth.signUp({ email, password, options: { data: { display_name: q('pf-name').value.trim() || null, role: q('pf-role').value || null, program: q('pf-prog').value.trim() || null, grad_year: year >= 2020 && year <= 2045 ? year : null } } });
        if (error) throw error;
        if (!data.session) { signingIn = false; say(card, 'Check your email to confirm the account, then sign in.', 'ok'); btn.disabled = false; return; }
        track('signup', { role: q('pf-role').value || null });
      } else { const { error } = await sb.auth.signInWithPassword({ email, password }); if (error) throw error; track('signin'); }
      if (back && back.contains(card)) closeWindow();
    } catch (err) { signingIn = false; say(card, nice(err), 'bad'); btn.disabled = false; }
  };
}
function viewAccount() {
  const p = profile || {};
  const card = shell(`<h2>Your account</h2><p><b>${esc(user.email)}</b> · ${p.plan === 'free' || !p.plan ? 'Beta access (everything unlocked)' : esc(p.plan) + ' plan'}</p>
    <form novalidate>
      <label for="pf-name">Name</label><input id="pf-name" maxlength="60" value="${esc(p.display_name)}">
      <label for="pf-role">I am a</label><select id="pf-role">${roleOpts(p.role)}</select>
      <div class="pf-two"><div><label for="pf-prog">Program or school</label><input id="pf-prog" maxlength="120" value="${esc(p.program)}"></div><div><label for="pf-year">Graduation year</label><input id="pf-year" inputmode="numeric" maxlength="4" value="${esc(p.grad_year)}"></div></div>
      <button class="pf-main" type="submit">Save</button><div class="pf-msg" role="status"></div>
    </form>
    <div class="pf-row"><span>Password</span><span class="pf-grow"></span><button type="button" data-pass>Change password</button></div>
    <div class="pf-row"><a class="pf-tap" href="progress.html">Your progress</a><span class="pf-grow"></span><button type="button" data-out>Sign out</button></div>
    <div class="pf-row"><button type="button" class="pf-link pf-danger" data-del>Delete my account and all saved scores</button></div>`, '#pf-name');
  const q = id => card.querySelector('#' + id);
  card.querySelector('form').onsubmit = async e => { e.preventDefault(); const year = parseInt(q('pf-year').value, 10); const next = { display_name: q('pf-name').value.trim() || null, role: q('pf-role').value || null, program: q('pf-prog').value.trim() || null, grad_year: year >= 2020 && year <= 2045 ? year : null }; say(card, 'Saving…'); let error = null; try { ({ error } = await sb.from('profiles').update(next).eq('id', user.id)); } catch (x) { error = x; } if (error) return say(card, nice(error), 'bad'); profile = Object.assign({}, profile, next); stamp++; emit(); say(card, 'Saved.', 'ok'); };
  card.querySelector('[data-pass]').onclick = () => viewNewPass(true);
  card.querySelector('[data-out]').onclick = async () => { try { await sb.auth.signOut(); } catch (e) { /* signed out here either way */ } closeWindow(); };
  card.querySelector('[data-del]').onclick = async () => { if (!confirm('Delete your account and every saved score? This cannot be undone.')) return; say(card, 'Deleting…'); const uid = user.id; let error = null; try { ({ error } = await sb.rpc('delete_my_account')); } catch (x) { error = x; } if (error) return say(card, nice(error), 'bad'); const keep = disk().filter(a => a.owner !== uid); store.set(ATT, keep); for (let i = mem.length - 1; i >= 0; i--) if (mem[i].owner === uid) mem.splice(i, 1); try { await sb.auth.signOut(); } catch (e) { /* the account is gone */ } closeWindow(); };
}
// Reached from a reset link, or from "Change password" in the account window (then there is a way back).
function viewNewPass(fromAccount) {
  const card = shell(`<h2>Choose a new password</h2><p>For <b>${esc(user.email)}</b>.</p>
    <form novalidate><input type="text" autocomplete="username" value="${esc(user.email)}" hidden>
      <label for="pf-pass">New password (8 characters or more)</label><input id="pf-pass" type="password" autocomplete="new-password" minlength="8">
      <label class="pf-chk"><input id="pf-show" type="checkbox"><span>Show password</span></label>
      <button class="pf-main" type="submit">Save password</button><div class="pf-msg" role="status"></div>
      ${fromAccount ? '<div class="pf-row"><button type="button" class="pf-link" data-back>Back to your account</button></div>' : ''}
    </form>`);
  const pass = card.querySelector('#pf-pass'), btn = card.querySelector('.pf-main'), goBack = card.querySelector('[data-back]');
  card.querySelector('#pf-show').onchange = e => { pass.type = e.target.checked ? 'text' : 'password'; };
  if (goBack) goBack.onclick = () => viewAccount();
  card.querySelector('form').onsubmit = async e => {
    e.preventDefault(); const password = pass.value; if (password.length < 8) return say(card, 'Use a password of 8 characters or more.', 'bad');
    btn.disabled = true; say(card, 'Saving…'); let error = null; try { ({ error } = await sb.auth.updateUser({ password })); } catch (x) { error = x; }
    if (error) { btn.disabled = false; return say(card, nice(error), 'bad'); }
    card.querySelector('form').innerHTML = '<p class="pf-msg ok" role="status">Password changed. You are signed in.</p><button type="button" class="pf-main" data-done>Done</button>';
    const done = card.querySelector('[data-done]'); done.onclick = () => closeWindow(); done.focus();
  };
}
// Shown once, straight after a learner signs in on a device that holds scores made while signed out.
function askAdopt() {
  return new Promise(done => {
    const n = unclaimedRows().length; if (!n) return done();
    const one = n === 1, card = shell(`<h2>${n} score${one ? '' : 's'} on this device</h2><p>${one ? 'It was' : 'They were'} saved here while nobody was signed in. Add ${one ? 'it' : 'them'} to your account?</p>
      <div class="pf-row"><button type="button" class="on" data-yes>Add</button><button type="button" data-no>Not mine</button></div>
      <p class="pf-fine">“Not mine” leaves ${one ? 'it' : 'them'} on this device and out of your account.</p><div class="pf-msg" role="status"></div>`, 'card');
    whenClosed = done;   // closing without choosing asks again next time
    const pick = yes => async () => { card.querySelectorAll('button').forEach(b => { b.disabled = true; }); if (yes) say(card, 'Adding…'); await claimAttempts(yes); if (back && back.contains(card)) closeWindow(); else done(); };
    card.querySelector('[data-yes]').onclick = pick(true); card.querySelector('[data-no]').onclick = pick(false);
  });
}
export function openFeedback(context) {
  const card = shell(`<h2>Send feedback</h2><p>What is wrong, missing or unrealistic? Clinical corrections are especially welcome.</p>
    <form novalidate><label for="pf-fb">Your message</label><textarea id="pf-fb" maxlength="4000"></textarea>
    ${user ? `<p>We will reply to <b>${esc(user.email)}</b>, the email on your account.</p><label class="pf-chk"><input id="pf-anon" type="checkbox"><span>Send without my email or account</span></label>` : '<label for="pf-email">Email, if you want a reply (optional)</label><input id="pf-email" type="email" autocomplete="email">'}
    <button class="pf-main" type="submit">Send</button><div class="pf-msg" role="status"></div></form>`);
  const form = card.querySelector('form'); guardForm(form);
  form.onsubmit = async e => { e.preventDefault(); const msg = card.querySelector('#pf-fb').value.trim(), em = card.querySelector('#pf-email'), an = card.querySelector('#pf-anon'); if (msg.length < 3) return say(card, 'Write a few words first.', 'bad'); const btn = card.querySelector('.pf-main'); btn.disabled = true; say(card, 'Sending…'); try { await sendFeedback(msg, em ? em.value.trim() : null, context, { anonymous: !!(an && an.checked) }); form.innerHTML = '<p class="pf-msg ok" role="status">Thank you. It has been sent.</p>'; } catch (err) { say(card, nice(err), 'bad'); btn.disabled = false; } };
}

// A small strip that shows who is signed in. Put it anywhere: mountChip(element).
export function mountChip(node, opts) {
  opts = opts || {}; addCss();
  const link = opts.noProgress ? '' : '<a href="progress.html">Your progress</a>';
  const draw = () => {
    const at = document.activeElement, had = node.contains(at), opened = !!opener && node.contains(opener), was = ((opened ? opener : at).dataset || {}).a;
    if (user) { const name = (profile && profile.display_name) || user.email; node.innerHTML = `<div class="pf-chip"><span>Signed in as <b>${esc(name)}</b></span><span class="pf-grow"></span>${link}<button type="button" data-a="account">Account</button></div>`; }
    else if (unreachable) node.innerHTML = `<div class="pf-chip"><span>Your account could not be reached. Scores are kept on this device for now.</span><span class="pf-grow"></span>${link}<button type="button" data-a="signin">Try again</button></div>`;
    else node.innerHTML = `<div class="pf-chip"><span>${esc(opts.pitch || 'Make a free account to keep your scores on every device.')}</span><span class="pf-grow"></span>${link}<button type="button" data-a="signin">Sign in</button><button type="button" data-a="signup" class="primary">Create free account</button></div>`;
    node.querySelectorAll('[data-a]').forEach(b => b.onclick = () => openAccount(b.dataset.a));
    // The strip was redrawn under the keyboard: keep the place, and give a closing window somewhere to return to.
    const b = (was && node.querySelector('[data-a="' + was + '"]')) || node.querySelector('button'); if (opened) opener = b; else if (had && b && !back) b.focus();
  };
  draw(); onAuth(draw); init();
}
