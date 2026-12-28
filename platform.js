// OR Sim platform: accounts, saved scores, feedback, interest list and anonymous usage counts.
// Everything works signed out. Scores are kept on this device and copied to the account at sign-in.
const API = 'https://roionuhtmbcjsiiqicuu.supabase.co';
const KEY = 'sb_publishable_n4qS5JDCGGarzCj7aOguTA_nZ_66JlK'; // public key; access is limited by row level security
const LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/+esm';
export const VERSION = '0.9';
export const ROLES = [['srna', 'Nurse anesthesia student (SRNA)'], ['crna', 'CRNA'], ['aa_student', 'Anesthesiologist assistant student'], ['nursing_student', 'Nursing student'], ['rn', 'Registered nurse'], ['rt_student', 'Respiratory therapy student'], ['rt', 'Respiratory therapist'], ['paramedic', 'Paramedic or EMT'], ['resident', 'Resident or medical student'], ['educator', 'Faculty or simulation educator'], ['other', 'Something else']];

const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } },
};
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
try { if (new URLSearchParams(location.search).has('notrack')) localStorage.setItem('orsim-notrack', '1'); } catch (e) { /* ignore */ }

let sb = null, ready = null, user = null, profile = null;
const subs = new Set();
const emit = () => subs.forEach(f => { try { f(user, profile); } catch (e) { console.error(e); } });
export const onAuth = f => { subs.add(f); if (ready) ready.then(() => f(user, profile)); return () => subs.delete(f); };
export const currentUser = () => user;
export const currentProfile = () => profile;
export const available = () => !!sb;

export function init() {
  if (ready) return ready;
  ready = (async () => {
    try {
      const { createClient } = await import(LIB);
      sb = createClient(API, KEY);
      const { data } = await sb.auth.getSession();
      await setUser(data && data.session ? data.session.user : null);
      // Never call the client from inside this callback; hand off to a timer first.
      sb.auth.onAuthStateChange((ev, session) => setTimeout(async () => { await setUser(session ? session.user : null); emit(); if (ev === 'PASSWORD_RECOVERY') openAccount('newpass'); }, 0));
    } catch (e) { sb = null; }
    emit();
    return sb;
  })();
  return ready;
}
async function setUser(u) {
  const changed = (u && u.id) !== (user && user.id); user = u;
  if (!u) { profile = null; return; }
  if (!changed && profile) return;
  try { const { data } = await sb.from('profiles').select('display_name, role, program, grad_year, plan').eq('id', u.id).maybeSingle(); profile = data || { plan: 'free' }; } catch (e) { profile = { plan: 'free' }; }
  await syncAttempts();
}

// ---------------------------------------------------------------- attempts
const cleanItems = items => (items || []).slice(0, 60).map(i => ({ label: String(i.label).slice(0, 80), pts: +i.pts || 0, got: Math.round((+i.got || 0) * 10) / 10, crit: !!i.crit }));
const row = a => ({ client_id: a.client_id, patient: a.patient, mode: a.mode, comp: a.comp || null, fault: !!a.fault, machine: a.machine || null, pct: a.pct, letter: a.letter, passed: !!a.passed, case_seconds: Math.max(0, Math.min(100000, Math.round(+a.case_seconds || 0))), min_spo2: a.min_spo2 == null ? null : Math.max(0, Math.min(100, Math.round(+a.min_spo2 || 0))), items: a.items, app_version: VERSION, created_at: a.created_at });
async function syncAttempts() {
  if (!sb || !user) return;
  const all = store.get('orsim-attempts', []), mine = all.filter(a => !a.synced && (!a.owner || a.owner === user.id));
  if (!mine.length) return;
  try {
    const { error } = await sb.from('attempts').upsert(mine.map(row), { onConflict: 'user_id,client_id', ignoreDuplicates: true });
    if (!error) { mine.forEach(a => { a.owner = user.id; a.synced = true; }); store.set('orsim-attempts', all); }
  } catch (e) { /* stays on the device and is retried at the next sign-in */ }
}
export async function saveAttempt(a) {
  const rec = { client_id: (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)), owner: user ? user.id : null, synced: false, patient: a.patient, mode: a.mode, comp: a.comp || null, fault: !!a.fault, machine: a.machine || null, pct: Math.max(0, Math.min(100, Math.round(a.pct))), letter: a.letter, passed: !!a.passed, case_seconds: Math.round(a.case_seconds || 0), min_spo2: a.min_spo2 == null ? null : Math.max(0, Math.min(100, Math.round(a.min_spo2 || 0))), items: cleanItems(a.items), created_at: new Date().toISOString() };
  const all = store.get('orsim-attempts', []); all.push(rec); store.set('orsim-attempts', all.slice(-300));
  if (ready) await ready;
  if (sb && user) { await syncAttempts(); return isSynced(rec.client_id) ? { where: 'account', id: rec.client_id } : { where: 'device', id: rec.client_id, failed: true }; }
  return { where: 'device', id: rec.client_id };
}
export const isSynced = id => store.get('orsim-attempts', []).some(x => x.client_id === id && x.synced);
export async function listAttempts() {
  if (ready) await ready;
  if (sb && user) {
    try { const { data, error } = await sb.from('attempts').select('client_id, patient, mode, comp, fault, machine, pct, letter, passed, case_seconds, min_spo2, items, created_at').order('created_at', { ascending: false }).limit(500); if (!error) return { where: 'account', rows: data }; } catch (e) { /* fall back to the device copy */ }
    return { where: 'device', rows: store.get('orsim-attempts', []).filter(a => a.owner === user.id).reverse() };
  }
  return { where: 'device', rows: store.get('orsim-attempts', []).filter(a => !a.owner).reverse() };
}

// ---------------------------------------------------------------- usage counts, feedback, interest list
export function track(name, props) {
  try {
    if (local || navigator.doNotTrack === '1' || localStorage.getItem('orsim-notrack')) return;
    let id = localStorage.getItem('orsim-anon'); if (!id) { id = Math.random().toString(36).slice(2, 12) + Date.now().toString(36); localStorage.setItem('orsim-anon', id); }
    const body = JSON.stringify({ name, anon_id: id, signed_in: !!user, props: props || null });
    fetch(API + '/rest/v1/events', { method: 'POST', keepalive: true, headers: { apikey: KEY, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body }).catch(() => {});
  } catch (e) { /* never let counting break the app */ }
}
async function post(table, body) {
  const headers = { apikey: KEY, 'Content-Type': 'application/json', Prefer: 'return=minimal' };
  if (sb && user) { try { const { data } = await sb.auth.getSession(); if (data.session) headers.Authorization = 'Bearer ' + data.session.access_token; } catch (e) { /* send signed out */ } }
  const r = await fetch(API + '/rest/v1/' + table, { method: 'POST', headers, body: JSON.stringify(body) });
  if (!r.ok) throw new Error('Could not send. Check your connection and try again.');
}
export async function sendFeedback(message, email, context) {
  await post('feedback', { message: String(message).slice(0, 4000), email: email ? String(email).slice(0, 200) : (user ? user.email : null), page: location.pathname.slice(-200), context: Object.assign({ w: innerWidth, h: innerHeight, v: VERSION, touch: matchMedia('(pointer: coarse)').matches }, context || {}) });
  track('feedback');
}
export async function joinList(lead) {
  await post('leads', { email: String(lead.email).trim().slice(0, 200), kind: lead.kind === 'program' ? 'program' : 'individual', role: lead.role ? String(lead.role).slice(0, 40) : null, program: lead.program ? String(lead.program).slice(0, 160) : null, note: lead.note ? String(lead.note).slice(0, 2000) : null });
  track('lead', { kind: lead.kind || 'individual' });
}

// ---------------------------------------------------------------- account window
const CSS = `
.pf-back{position:fixed;inset:0;z-index:60;background:rgba(5,9,12,.8);display:flex;align-items:center;justify-content:center;padding:14px;overflow-y:auto;font-family:'Barlow Semi Condensed',system-ui,sans-serif}
.pf-card{background:#141b21;color:#e8eef2;border:1px solid #2c373f;border-radius:16px;padding:20px 22px;width:min(440px,100%);max-height:100%;overflow-y:auto;box-shadow:0 20px 60px #000a}
.pf-card h2{margin:0 0 4px;font-size:26px}.pf-card p{margin:6px 0;color:#b7c5ce;font-size:15.5px}
.pf-tabs{display:flex;gap:6px;margin:12px 0 4px}.pf-tabs button{flex:1}
.pf-card label{display:block;font-size:13px;letter-spacing:.4px;color:#93a3ae;margin:10px 0 3px;text-transform:uppercase}
.pf-card input,.pf-card select,.pf-card textarea{width:100%;box-sizing:border-box;background:#0e1418;color:#e8eef2;border:1px solid #3a4852;border-radius:8px;padding:9px 10px;font:inherit;font-size:16px}
.pf-card textarea{min-height:120px;resize:vertical}
.pf-card button{font:inherit;font-size:16px;color:#e8eef2;background:#222d36;border:1px solid #3a4852;border-radius:8px;padding:8px 14px;cursor:pointer}
.pf-card button.on,.pf-card button.pf-main{background:#1f6fb0;border-color:#3d93d8;font-weight:600}.pf-card button.pf-main{width:100%;margin-top:14px;padding:11px;font-size:18px}
.pf-card button.pf-link{background:none;border:0;color:#4fb3f6;padding:0;text-decoration:underline}.pf-card button.pf-danger{color:#ff8d8d}
.pf-card button:disabled{opacity:.55;cursor:default}
.pf-row{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:12px}.pf-two{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.pf-chk{display:flex!important;gap:8px;align-items:flex-start;text-transform:none!important;letter-spacing:0!important;font-size:14.5px!important;color:#cfdae1!important}.pf-chk input{width:auto;margin-top:3px}
.pf-msg{margin-top:10px;font-size:15px;min-height:1em}.pf-msg.bad{color:#ff8d8d}.pf-msg.ok{color:#7be0a3}.pf-card a{color:#4fb3f6}
.pf-x{float:right;background:none!important;border:0!important;font-size:22px!important;line-height:1;padding:0 4px!important;color:#93a3ae!important}
.pf-chip{display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:15px}.pf-chip b{font-weight:600}.pf-chip .pf-grow{flex:1}
`;
let back = null;
function shell(html) {
  if (!document.getElementById('pf-css')) { const s = document.createElement('style'); s.id = 'pf-css'; s.textContent = CSS; document.head.appendChild(s); }
  closeWindow(); back = document.createElement('div'); back.className = 'pf-back'; back.innerHTML = `<div class="pf-card" role="dialog" aria-modal="true"><button class="pf-x" aria-label="Close" data-x>×</button>${html}</div>`;
  back.addEventListener('mousedown', e => { if (e.target === back) closeWindow(); }); back.querySelector('[data-x]').onclick = closeWindow;
  document.body.appendChild(back); const f = back.querySelector('input, textarea'); if (f) setTimeout(() => f.focus(), 30);
  return back.querySelector('.pf-card');
}
export function closeWindow() { if (back) { back.remove(); back = null; } }
const say = (card, text, cls) => { const m = card.querySelector('.pf-msg'); if (m) { m.textContent = text || ''; m.className = 'pf-msg ' + (cls || ''); } };
const nice = e => { const t = (e && e.message) || String(e); return /Invalid login/i.test(t) ? 'That email and password do not match an account.' : /already registered/i.test(t) ? 'There is already an account with that email. Sign in instead.' : /rate limit/i.test(t) ? 'Too many tries. Wait a minute and try again.' : /fetch|network/i.test(t) ? 'Could not reach the server. Check your connection.' : t; };
const roleOpts = sel => '<option value="">Choose…</option>' + ROLES.map(([v, l]) => `<option value="${v}"${v === sel ? ' selected' : ''}>${l}</option>`).join('');

export async function openAccount(view) {
  await init();
  if (!sb) { shell('<h2>Accounts are unavailable</h2><p>The account service could not be reached from this network. The simulator still works, and your scores are kept on this device.</p>'); return; }
  if (view === 'newpass' && user) return viewNewPass();
  if (user) return viewAccount();
  return viewAuth(view === 'signin' ? 'signin' : 'signup');
}
function viewAuth(mode) {
  const up = mode === 'signup';
  const card = shell(`<h2>${up ? 'Create your free account' : 'Sign in'}</h2><p>${up ? 'Keep every score, see what you miss most, and pick up on any device.' : 'Welcome back.'}</p>
    <div class="pf-tabs"><button data-m="signup" class="${up ? 'on' : ''}">Create account</button><button data-m="signin" class="${up ? '' : 'on'}">Sign in</button></div>
    <form novalidate>
      ${up ? '<label for="pf-name">Name (optional)</label><input id="pf-name" autocomplete="name" maxlength="60">' : ''}
      <label for="pf-email">Email</label><input id="pf-email" type="email" autocomplete="email" required>
      <label for="pf-pass">Password${up ? ' (8 characters or more)' : ''}</label><input id="pf-pass" type="password" autocomplete="${up ? 'new-password' : 'current-password'}" minlength="8" required>
      ${up ? `<label for="pf-role">I am a</label><select id="pf-role">${roleOpts('')}</select>
      <div class="pf-two"><div><label for="pf-prog">Program or school (optional)</label><input id="pf-prog" maxlength="120"></div><div><label for="pf-year">Graduation year (optional)</label><input id="pf-year" inputmode="numeric" maxlength="4" placeholder="2028"></div></div>
      <label class="pf-chk"><input id="pf-ok" type="checkbox"><span>I agree to the <a href="legal.html#terms" target="_blank" rel="noopener">terms</a> and <a href="legal.html#privacy" target="_blank" rel="noopener">privacy notice</a>. This is a study tool, not clinical guidance.</span></label>` : ''}
      <button class="pf-main" type="submit">${up ? 'Create account' : 'Sign in'}</button>
      <div class="pf-msg" role="status"></div>
      ${up ? '' : '<div class="pf-row"><button type="button" class="pf-link" data-forgot>Forgot your password?</button></div>'}
    </form>`);
  card.querySelectorAll('[data-m]').forEach(b => b.onclick = () => viewAuth(b.dataset.m));
  const q = id => card.querySelector('#' + id), btn = card.querySelector('.pf-main');
  const forgot = card.querySelector('[data-forgot]');
  if (forgot) forgot.onclick = async () => { const email = q('pf-email').value.trim(); if (!email) return say(card, 'Type your email above first.', 'bad'); say(card, 'Sending…'); const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: new URL('progress.html', location.href).href }); say(card, error ? nice(error) : 'If that email has an account, a reset link is on its way. Check your junk folder too.', error ? 'bad' : 'ok'); };
  card.querySelector('form').onsubmit = async e => {
    e.preventDefault(); const email = q('pf-email').value.trim(), password = q('pf-pass').value;
    if (!/^\S+@\S+\.\S+$/.test(email)) return say(card, 'That email does not look right.', 'bad');
    if (password.length < 8) return say(card, 'Use a password of 8 characters or more.', 'bad');
    if (up && !q('pf-ok').checked) return say(card, 'Tick the box to agree to the terms first.', 'bad');
    btn.disabled = true; say(card, up ? 'Creating your account…' : 'Signing in…');
    try {
      if (up) {
        const year = parseInt(q('pf-year').value, 10);
        const { data, error } = await sb.auth.signUp({ email, password, options: { data: { display_name: q('pf-name').value.trim() || null, role: q('pf-role').value || null, program: q('pf-prog').value.trim() || null, grad_year: year >= 2020 && year <= 2045 ? year : null } } });
        if (error) throw error;
        if (!data.session) { say(card, 'Check your email to confirm the account, then sign in.', 'ok'); btn.disabled = false; return; }
        track('signup', { role: q('pf-role').value || null });
      } else { const { error } = await sb.auth.signInWithPassword({ email, password }); if (error) throw error; track('signin'); }
      closeWindow();
    } catch (err) { say(card, nice(err), 'bad'); btn.disabled = false; }
  };
}
function viewAccount() {
  const p = profile || {};
  const card = shell(`<h2>Your account</h2><p>${esc(user.email)} · ${p.plan === 'free' || !p.plan ? 'Beta access (everything unlocked)' : esc(p.plan) + ' plan'}</p>
    <form novalidate>
      <label for="pf-name">Name</label><input id="pf-name" maxlength="60" value="${esc(p.display_name)}">
      <label for="pf-role">I am a</label><select id="pf-role">${roleOpts(p.role)}</select>
      <div class="pf-two"><div><label for="pf-prog">Program or school</label><input id="pf-prog" maxlength="120" value="${esc(p.program)}"></div><div><label for="pf-year">Graduation year</label><input id="pf-year" inputmode="numeric" maxlength="4" value="${esc(p.grad_year)}"></div></div>
      <button class="pf-main" type="submit">Save</button><div class="pf-msg" role="status"></div>
    </form>
    <div class="pf-row"><a href="progress.html">Your progress</a><span style="flex:1"></span><button data-out>Sign out</button></div>
    <div class="pf-row"><button class="pf-link pf-danger" data-del>Delete my account and all saved scores</button></div>`);
  const q = id => card.querySelector('#' + id);
  card.querySelector('form').onsubmit = async e => { e.preventDefault(); const year = parseInt(q('pf-year').value, 10); const next = { display_name: q('pf-name').value.trim() || null, role: q('pf-role').value || null, program: q('pf-prog').value.trim() || null, grad_year: year >= 2020 && year <= 2045 ? year : null }; say(card, 'Saving…'); const { error } = await sb.from('profiles').update(next).eq('id', user.id); if (error) return say(card, nice(error), 'bad'); profile = Object.assign({}, profile, next); emit(); say(card, 'Saved.', 'ok'); };
  card.querySelector('[data-out]').onclick = async () => { await sb.auth.signOut(); closeWindow(); };
  card.querySelector('[data-del]').onclick = async () => { if (!confirm('Delete your account and every saved score? This cannot be undone.')) return; say(card, 'Deleting…'); const { error } = await sb.rpc('delete_my_account'); if (error) return say(card, nice(error), 'bad'); store.set('orsim-attempts', store.get('orsim-attempts', []).filter(a => a.owner !== user.id)); await sb.auth.signOut(); closeWindow(); };
}
function viewNewPass() {
  const card = shell('<h2>Choose a new password</h2><form novalidate><label for="pf-pass">New password (8 characters or more)</label><input id="pf-pass" type="password" autocomplete="new-password" minlength="8"><button class="pf-main" type="submit">Save password</button><div class="pf-msg" role="status"></div></form>');
  card.querySelector('form').onsubmit = async e => { e.preventDefault(); const password = card.querySelector('#pf-pass').value; if (password.length < 8) return say(card, 'Use a password of 8 characters or more.', 'bad'); const { error } = await sb.auth.updateUser({ password }); say(card, error ? nice(error) : 'Password changed. You are signed in.', error ? 'bad' : 'ok'); };
}
export function openFeedback(context) {
  const card = shell(`<h2>Send feedback</h2><p>What is wrong, missing or unrealistic? Clinical corrections are especially welcome.</p>
    <form novalidate><label for="pf-fb">Your message</label><textarea id="pf-fb" maxlength="4000"></textarea>
    ${user ? '' : '<label for="pf-email">Email, if you want a reply (optional)</label><input id="pf-email" type="email" autocomplete="email">'}
    <button class="pf-main" type="submit">Send</button><div class="pf-msg" role="status"></div></form>`);
  card.querySelector('form').onsubmit = async e => { e.preventDefault(); const msg = card.querySelector('#pf-fb').value.trim(), em = card.querySelector('#pf-email'); if (msg.length < 3) return say(card, 'Write a few words first.', 'bad'); const btn = card.querySelector('.pf-main'); btn.disabled = true; say(card, 'Sending…'); try { await sendFeedback(msg, em ? em.value.trim() : null, context); card.querySelector('form').innerHTML = '<p class="pf-msg ok">Thank you. It has been sent.</p>'; } catch (err) { say(card, nice(err), 'bad'); btn.disabled = false; } };
}

// A small strip that shows who is signed in. Put it anywhere: mountChip(element).
export function mountChip(node, opts) {
  opts = opts || {};
  if (!document.getElementById('pf-css')) { const s = document.createElement('style'); s.id = 'pf-css'; s.textContent = CSS; document.head.appendChild(s); }
  const draw = () => {
    if (user) { const name = (profile && profile.display_name) || user.email; node.innerHTML = `<div class="pf-chip"><span>Signed in as <b>${esc(name)}</b></span><span class="pf-grow"></span>${opts.noProgress ? '' : '<a href="progress.html">Your progress</a>'}<button data-a="account">Account</button></div>`; }
    else node.innerHTML = `<div class="pf-chip"><span>${esc(opts.pitch || 'Make a free account to keep your scores on every device.')}</span><span class="pf-grow"></span>${opts.noProgress ? '' : '<a href="progress.html">Your progress</a>'}<button data-a="signin">Sign in</button><button data-a="signup" class="primary">Create free account</button></div>`;
    node.querySelectorAll('[data-a]').forEach(b => b.onclick = () => openAccount(b.dataset.a));
  };
  draw(); onAuth(draw); init();
}
