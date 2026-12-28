// platform.js checks: accounts, score saving, feedback and usage counts, with the browser and the backend replaced by stubs.
// Nothing here touches the network. Run: node test/platform.test.js
'use strict';
const { register } = require('node:module');
let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name + (detail ? '  [' + detail + ']' : '')); }
  else { fail++; console.log('  FAIL ' + name + (detail ? '  [' + detail + ']' : '')); }
}
const realTimeout = setTimeout, nap = ms => new Promise(r => realTimeout(r, ms));
// The six-second wait for the account library is shortened so the checks run quickly.
global.setTimeout = (f, ms, ...a) => realTimeout(f, ms >= 1000 ? 60 : ms, ...a);

// The account library is asked for by web address. Here that address resolves to a stand-in, chosen by the importing page's query:
// lib=ok (default), lib=fail (the download fails), lib=stall (it never arrives until the test opens the gate).
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  if (!spec.startsWith('https://cdn.jsdelivr.net/')) return next(spec, ctx);
  const q = new URL(ctx.parentURL).searchParams, kind = q.get('lib') || 'ok', id = q.get('case');
  const body = 'globalThis.__lib.asked.push(' + JSON.stringify(id) + ');' + (kind === 'fail' ? 'throw new Error("blocked");' : kind === 'stall' ? 'await globalThis.__lib.gate;' : '') + 'export const createClient = (...a) => globalThis.__lib.createClient(...a);';
  return { url: 'data:text/javascript,' + encodeURIComponent(body), shortCircuit: true };
}`));

const UID = '11111111-1111-4111-8111-111111111111', EMAIL = 'fixture.student@example.test';
const SESSION = { access_token: 'fixture-token', refresh_token: 'fixture-refresh', user: { id: UID, email: EMAIL } };
const TOKEN_KEY = 'sb-roionuhtmbcjsiiqicuu-auth-token';
const ATT = (o = {}) => Object.assign({ patient: 'reed', mode: 'exam', comp: null, fault: false, machine: 'bellows', pct: 88, letter: 'B', passed: true, case_seconds: 612, min_spo2: 93, items: [{ label: 'Preoxygenated', pts: 8, got: 8, crit: false }] }, o);
let seq = 0;
const REC = (o = {}) => Object.assign({ client_id: 'fixture-' + String(++seq).padStart(4, '0'), owner: null, synced: false, patient: 'vent:peak', mode: 'guided', comp: null, fault: false, machine: null, pct: 80, letter: 'B', passed: true, case_seconds: 200, min_spo2: 95, items: [], created_at: new Date(Date.UTC(2026, 11, 1, 0, seq)).toISOString() }, o);

// A page to load platform.js into: storage, address, a very small document, fetch, and a stand-in account service.
let caseNo = 0;
async function page(o = {}) {
  const env = { data: new Map(), refuse: false, fetches: [], fetchMode: 'ok', server: new Map(), upserts: [], gets: 0, profiles: 0, net: 'up', status: 0, reject: null, session: o.session === undefined ? null : o.session, recovery: !!o.recovery, listeners: {}, docListeners: {}, made: [], asked: [], hp: [], subs: [] };
  if (o.session) env.data.set(TOKEN_KEY, JSON.stringify(o.session));
  if (o.attempts) env.data.set('orsim-attempts', JSON.stringify(o.attempts));
  (o.server || []).forEach(r => env.server.set(r.client_id, r));
  global.localStorage = { getItem: k => (env.data.has(k) ? env.data.get(k) : null), setItem(k, v) { if (env.refuse) throw new Error('QuotaExceededError'); env.data.set(k, String(v)); }, removeItem: k => env.data.delete(k) };
  global.location = { hostname: 'orsim.example', search: '', hash: o.hash || '', pathname: '/progress.html', href: 'https://orsim.example/progress.html' };
  global.history = { replaceState() { global.location.hash = ''; } };
  global.addEventListener = (t, f) => { (env.listeners[t] = env.listeners[t] || []).push(f); };
  global.innerWidth = 390; global.innerHeight = 844; global.matchMedia = () => ({ matches: false });
  const el = () => { const e = { innerHTML: '', style: {}, dataset: {}, value: '', children: [], querySelector: () => el(), querySelectorAll: () => [], addEventListener() {}, appendChild(c) { e.children.push(c); env.made.push(c); }, remove() {}, contains: () => true, focus() {}, setAttribute() {} }; return e; };
  global.document = { visibilityState: 'visible', activeElement: null, head: el(), body: el(), documentElement: { style: {}, clientWidth: 390 }, getElementById: () => null, createElement: () => el(), contains: () => false, addEventListener: (t, f) => { (env.docListeners[t] = env.docListeners[t] || []).push(f); }, querySelectorAll: sel => (/confirm_topic/.test(sel) ? env.hp : []) };
  global.fetch = async (url, opts) => { env.fetches.push({ url: String(url), opts }); if (env.fetchMode === 'down') throw new TypeError('Failed to fetch'); const s = env.fetchMode === 'ok' ? 201 : env.fetchMode; return { ok: s < 300, status: s }; };
  let open; const gate = new Promise(r => { open = r; });
  global.__lib = { asked: env.asked, gate, createClient() {
    const cbs = [];
    // Like the real library: the recovery event goes once, on a 0 ms timer, to whoever is listening by then.
    realTimeout(() => { if (env.recovery) cbs.slice().forEach(cb => cb('PASSWORD_RECOVERY', env.session)); cbs.slice().forEach(cb => cb('INITIAL_SESSION', env.session)); }, 0);
    env.fire = (ev, s) => cbs.forEach(cb => cb(ev, s));
    return { auth: { onAuthStateChange(cb) { cbs.push(cb); return { data: { subscription: { unsubscribe() {} } } }; }, async getSession() { await nap(5); return { data: { session: env.session }, error: null }; }, async signOut() { env.session = null; env.fire('SIGNED_OUT', null); return { error: null }; } },
      from(table) {
        if (table === 'profiles') return { select: () => ({ eq: () => ({ async maybeSingle() { env.profiles++; await nap(2); return { data: { display_name: 'Sam', plan: 'free' }, error: null }; } }) }) };
        return {
          async upsert(rows) { env.upserts.push(rows); await nap(2); if (env.net === 'down') return { error: { message: 'TypeError: Failed to fetch' }, status: 0 }; if (env.status) return { error: { message: 'no' }, status: env.status }; if (env.reject && rows.some(env.reject)) return { error: { code: '23514', message: 'violates check constraint' }, status: 400 }; rows.forEach(r => env.server.set(r.client_id, r)); return { error: null, status: 201 }; },
          select: () => ({ order: () => ({ async limit() { env.gets++; await nap(2); if (env.net === 'down') return { data: null, error: { message: 'TypeError: Failed to fetch' } }; return { data: [...env.server.values()].sort((a, b) => (a.created_at < b.created_at ? 1 : -1)), error: null }; } }) }),
        };
      } };
  } };
  env.open = open;
  env.PF = await import('../platform.js?case=' + (++caseNo) + (o.lib ? '&lib=' + o.lib : ''));
  env.stored = () => JSON.parse(env.data.get('orsim-attempts') || '[]');
  env.online = () => Promise.all((env.listeners.online || []).map(f => f()));
  env.windows = () => env.made.map(m => m.innerHTML).filter(h => /pf-card/.test(h));
  return env;
}

(async () => {
  console.log('Every name the pages use is still exported');
  {
    const e = await page(), PF = e.PF;
    const fns = ['onAuth', 'currentUser', 'currentProfile', 'available', 'init', 'saveAttempt', 'isSynced', 'listAttempts', 'track', 'sendFeedback', 'joinList', 'closeWindow', 'openAccount', 'openFeedback', 'mountChip'];
    check('functions: ' + fns.join(', '), fns.every(n => typeof PF[n] === 'function'), fns.filter(n => typeof PF[n] !== 'function').join(' ') || 'all present');
    check('VERSION and ROLES', typeof PF.VERSION === 'string' && Array.isArray(PF.ROLES) && PF.ROLES.length === 11);
    check('new: unclaimed, claimAttempts, accountDown, guardForm, trimAttempts', ['unclaimed', 'claimAttempts', 'accountDown', 'guardForm', 'trimAttempts'].every(n => typeof PF[n] === 'function'));
  }

  console.log('Signed out: no account library, and usage counts still go (S14)');
  {
    const e = await page(), PF = e.PF; let heard = 0, who = 'unset';
    PF.onAuth(u => { heard++; who = u; });
    const sb = await PF.init(); await nap(5);
    check('init resolves to null without asking for the library', sb === null && e.asked.length === 0);
    check('the page is told once, signed out', heard === 1 && who === null, 'calls ' + heard);
    PF.track('visit', { ref: 'example.org', src: null });
    const ev = e.fetches[0], body = ev && JSON.parse(ev.opts.body);
    check('a count is one plain request to the events table', e.fetches.length === 1 && /\/rest\/v1\/events$/.test(ev.url) && ev.opts.method === 'POST');
    check('a count carries name, random id, signed-in flag and props, nothing else', body && Object.keys(body).sort().join() === 'anon_id,name,props,signed_in' && body.signed_in === false && !/@/.test(ev.opts.body), ev && ev.opts.body);
    const res = await PF.saveAttempt(ATT()), list = await PF.listAttempts();
    check('a save stays on the device', res.where === 'device' && res.saved === true && !res.failed && list.where === 'device' && list.rows.length === 1);
    check('still no library after a save and a list', e.asked.length === 0 && PF.available() === false);
    let late = 0; PF.onAuth(() => late++); await nap(5);
    check('a listener added later hears the state once', late === 1);
  }

  console.log('A stored session loads the library and signs in');
  {
    const e = await page({ session: SESSION }), PF = e.PF; let heard = 0;
    PF.onAuth(() => heard++);
    await PF.init(); await nap(30);
    check('library asked for once', e.asked.length === 1);
    check('signed in', PF.currentUser() && PF.currentUser().email === EMAIL && PF.available());
    check('the page is told once, not once per event', heard === 1, 'calls ' + heard);
    check('profile read once', e.profiles === 1, 'reads ' + e.profiles);
    const r1 = await PF.saveAttempt(ATT()), r2 = await PF.saveAttempt(ATT());
    check('saves reach the account', r1.where === 'account' && r2.where === 'account' && e.server.size === 2 && PF.isSynced(r1.id));
    const sent = e.upserts[0][0];
    check('the row has the 14 existing columns', Object.keys(sent).join() === 'client_id,patient,mode,comp,fault,machine,pct,letter,passed,case_seconds,min_spo2,items,app_version,created_at', Object.keys(sent).length + ' keys');
    const r3 = await PF.saveAttempt(ATT({ patient: 'x'.repeat(90), comp: 'y'.repeat(50), machine: 'z'.repeat(50), pct: 140, case_seconds: 1e9, min_spo2: 250 })), big = e.server.get(r3.id);
    check('values are held to the table limits', big && big.patient.length === 40 && big.comp.length === 20 && big.machine.length === 20 && big.pct === 100 && big.case_seconds === 100000 && big.min_spo2 === 100);
    const r4 = await PF.saveAttempt(ATT({ pct: NaN, min_spo2: null })), odd = e.server.get(r4.id);
    check('a score that is not a number is sent as 0, a missing SpO2 as null', odd && odd.pct === 0 && odd.min_spo2 === null);
  }

  console.log('Storage refuses the write (S8a)');
  {
    const e = await page(), PF = e.PF; await PF.init(); e.refuse = true;
    const res = await PF.saveAttempt(ATT()), list = await PF.listAttempts();
    check('signed out: the result says nothing was saved', res.where === 'none' && res.saved === false && res.failed === true, JSON.stringify(res));
    check('it is still listed while the page is open', list.rows.length === 1 && e.stored().length === 0);
  }
  {
    const e = await page({ session: SESSION }), PF = e.PF; await PF.init(); e.refuse = true;
    const res = await PF.saveAttempt(ATT());
    check('signed in: the record is sent straight to the account', res.where === 'account' && res.saved === true && e.server.size === 1 && PF.isSynced(res.id), JSON.stringify(res));
    e.net = 'down'; const res2 = await PF.saveAttempt(ATT());
    check('signed in, no storage, no connection: the result says it failed', res2.where === 'none' && res2.saved === false && res2.failed === true, JSON.stringify(res2));
    e.net = 'up'; await e.online();
    check('and it is sent when the connection is back', PF.isSynced(res2.id) && e.server.size === 2);
  }

  console.log('One refused row does not block the rest (S8b)');
  {
    const poison = REC({ owner: UID, letter: 'D', patient: 'air:bvm' });
    const e = await page({ session: SESSION, attempts: [poison, REC({ owner: UID }), REC({ owner: UID })] }), PF = e.PF;
    e.reject = r => !['A', 'B', 'C', 'F'].includes(r.letter);
    await PF.init();
    check('after the batch is refused, rows go one at a time', e.upserts.map(u => u.length).join() === '3,1,1,1', e.upserts.map(u => u.length).join());
    check('the two good rows reached the account', e.server.size === 2);
    const st = e.stored();
    check('the refused row is marked and kept on the device', st.length === 3 && st[0].rejected === PF.VERSION && !st[0].synced && st[1].synced && st[2].synced);
    const before = e.upserts.length, res = await PF.saveAttempt(ATT());
    check('the next save goes alone: the refused row is not sent again', res.where === 'account' && e.upserts.length === before + 1 && e.upserts[before].length === 1);
    const list = await PF.listAttempts(), mark = list.rows.find(r => r.client_id === poison.client_id);
    check('the list shows the account rows plus the refused one, marked local', list.where === 'account' && list.rows.length === 4 && mark && mark.local === true && list.local === 1);
  }
  {
    const e = await page({ session: SESSION, attempts: [REC({ owner: UID }), REC({ owner: UID })] }), PF = e.PF; e.status = 503;
    await PF.init();
    check('a server fault (503) marks nothing as refused', e.upserts.length === 1 && e.stored().every(a => !a.rejected && !a.synced));
    e.status = 401; await PF.saveAttempt(ATT());
    check('nor does an expired sign-in (401)', e.stored().every(a => !a.rejected && !a.synced) && e.stored().length === 3);
    e.status = 0; await e.online();
    check('all three go once the server answers', e.server.size === 3 && e.stored().every(a => a.synced));
  }

  console.log('Retry when the connection returns (S8c)');
  {
    const e = await page({ session: SESSION }), PF = e.PF; await PF.init(); e.net = 'down';
    const res = await PF.saveAttempt(ATT());
    check('offline: kept on the device and flagged', res.where === 'device' && res.saved === true && res.failed === true && !PF.isSynced(res.id));
    let heard = 0; PF.onAuth(() => heard++); await nap(5); heard = 0;
    const n = e.upserts.length; e.net = 'up'; await e.online();
    check('the online event sends it', e.upserts.length === n + 1 && PF.isSynced(res.id) && e.server.size === 1);
    check('and the page is told, so it can redraw', heard === 1, 'calls ' + heard);
    const m = e.upserts.length; await e.online();
    check('nothing waiting, nothing sent', e.upserts.length === m);
  }

  console.log('The account library stalls or fails (S8d)');
  {
    const mine = REC({ owner: UID, synced: true }), waiting = REC({ owner: UID }), other = REC({ owner: 'someone-else', synced: true }), loose = REC();
    const e = await page({ session: SESSION, lib: 'stall', attempts: [mine, waiting, other, loose] }), PF = e.PF; let heard = 0; PF.onAuth(() => heard++);
    const t0 = Date.now(), sb = await PF.init(), took = Date.now() - t0;
    check('init gives up waiting instead of hanging', sb === null && took < 1500, took + ' ms with the wait shortened');
    check('the page is told the account could not be reached', heard === 1 && PF.accountDown() === true && PF.currentUser() === null);
    const list = await PF.listAttempts();
    check('device scores for that account are listed, with a flag', list.where === 'device' && list.unreachable === true && list.rows.length === 2 && list.rows.every(r => r.owner === UID));
    check('the one not yet in the account is marked local', list.rows.filter(r => r.local).length === 1 && list.rows.find(r => r.local).client_id === waiting.client_id);
    const t1 = Date.now(), res = await PF.saveAttempt(ATT());
    check('a save does not wait again, and belongs to the stored account', Date.now() - t1 < 40 && res.where === 'device' && res.failed === true && e.stored().find(a => a.client_id === res.id).owner === UID);
    e.open(); await nap(80);
    check('when the library arrives late the learner is signed in and told', PF.currentUser() && PF.accountDown() === false && heard === 2, 'calls ' + heard);
    check('and the waiting scores are copied', e.server.size === 2 && PF.isSynced(res.id) && PF.isSynced(waiting.client_id));
  }
  {
    const e = await page({ session: SESSION, lib: 'fail', attempts: [REC({ owner: UID })] }), PF = e.PF;
    const sb = await PF.init(), list = await PF.listAttempts();
    check('a failed download falls back to the device list', sb === null && PF.accountDown() && list.unreachable === true && list.rows.length === 1);
  }

  console.log('Trimming to the newest 300 never drops unsynced rows (S8e)');
  {
    const e = await page(), PF = e.PF;
    const mix = Array.from({ length: 350 }, (_, i) => REC({ owner: UID, synced: i % 7 !== 0 })), un = mix.filter(a => !a.synced).length, out = PF.trimAttempts(mix);
    check('350 rows become 300 and every unsynced row is kept', out.length === 300 && out.filter(a => !a.synced).length === un, un + ' unsynced kept');
    check('the rows dropped are the oldest synced ones', out[0] === mix[0] && !out.includes(mix[1]) && out[out.length - 1] === mix[349]);
    const all = Array.from({ length: 320 }, () => REC());
    check('320 unsynced rows are all kept', PF.trimAttempts(all).length === 320);
    check('300 or fewer are left alone', PF.trimAttempts(mix.slice(0, 300)).length === 300);
  }
  {
    const seed = Array.from({ length: 298 }, () => REC()).concat(Array.from({ length: 5 }, () => REC({ owner: UID, synced: true })));
    const e = await page({ attempts: seed }), PF = e.PF; await PF.init();
    const res = await PF.saveAttempt(ATT()), st = e.stored();
    check('through a save: 298 unsynced + 5 synced + 1 new leaves 300, all 299 unsynced kept', st.length === 300 && st.filter(a => !a.synced).length === 299 && st.some(a => a.client_id === res.id), st.length + ' rows');
  }

  console.log('Signed in: account rows plus device rows that have not arrived (S8f)');
  {
    const a1 = REC({ owner: UID, synced: true }), a2 = REC({ owner: UID, synced: true }), late = REC({ owner: UID }), stranger = REC({ owner: 'someone-else' });
    const e = await page({ session: SESSION, attempts: [a1, a2, late, stranger], server: [a1, a2] }), PF = e.PF; e.net = 'down';
    await PF.init(); e.net = 'up'; e.status = 503;
    const [l1, l2] = await Promise.all([PF.listAttempts(), PF.listAttempts()]);
    check('two callers at once share one request', e.gets === 1 && l1 === l2, 'requests ' + e.gets);
    check('the list has both account rows and the waiting one, newest first', l1.where === 'account' && l1.rows.map(r => r.client_id).join() === [late, a2, a1].map(r => r.client_id).join());
    check('only the waiting row is marked local; another account\'s row is left out', l1.rows.filter(r => r.local).length === 1 && l1.rows[0].local === true && !l1.rows.some(r => r.client_id === stranger.client_id));
    e.net = 'down'; const l3 = await PF.listAttempts();
    check('if the account cannot be read, the device copy is listed with a flag', l3.where === 'device' && l3.unreachable === true && l3.rows.length === 3);
  }

  console.log('Scores made signed out are not added to an account without asking (S10)');
  {
    const e = await page({ session: SESSION, attempts: [REC(), REC(), REC(), REC({ owner: UID })] }), PF = e.PF; await PF.init();
    check('at sign-in only the learner\'s own row is sent', e.upserts.length === 1 && e.upserts[0].length === 1 && e.server.size === 1);
    check('three are waiting for an answer', PF.unclaimed() === 3);
    const list = await PF.listAttempts();
    check('they are not shown as the account\'s', list.rows.length === 1);
    let heard = 0; PF.onAuth(() => heard++); await nap(5); heard = 0;
    const r = await PF.claimAttempts(true);
    check('"Add" gives them to the account and sends them', r.added === 3 && e.server.size === 4 && PF.unclaimed() === 0 && e.stored().every(a => a.owner === UID && a.synced));
    check('and the page is told', heard === 1);
  }
  {
    const e = await page({ session: SESSION, attempts: [REC(), REC()] }), PF = e.PF; await PF.init();
    const r = await PF.claimAttempts(false), st = e.stored();
    check('"Not mine" sends nothing and leaves them unowned on the device', r.added === 0 && e.upserts.length === 0 && st.length === 2 && st.every(a => a.owner === null && a.skip === true && !a.synced));
    check('and they are never offered again', PF.unclaimed() === 0);
    const e2 = await page({ attempts: st }), list = await e2.PF.listAttempts();
    check('signed out, they are still listed on the device', list.rows.length === 2);
    const e3 = await page({ session: SESSION, attempts: st }); await e3.PF.init();
    check('a later sign-in does not ask about them or send them', e3.PF.unclaimed() === 0 && e3.upserts.length === 0);
  }

  console.log('Feedback while signed in (S9)');
  {
    const e = await page({ session: SESSION }), PF = e.PF; await PF.init(); e.fetches.length = 0;
    await PF.sendFeedback('fixture feedback, never sent', null, { screen: 'test' });
    const f1 = e.fetches.find(f => /\/feedback$/.test(f.url)), b1 = JSON.parse(f1.opts.body);
    check('by default it carries the account email and the sign-in token', b1.email === EMAIL && /^Bearer /.test(f1.opts.headers.Authorization || ''));
    e.fetches.length = 0; await PF.sendFeedback('fixture feedback, never sent', null, { screen: 'test' }, { anonymous: true });
    const f2 = e.fetches.find(f => /\/feedback$/.test(f.url)), b2 = JSON.parse(f2.opts.body);
    check('"send without my email" carries neither', b2.email === null && !f2.opts.headers.Authorization && !f2.opts.body.includes(EMAIL));
    check('both carry only the existing columns', Object.keys(b1).join() === 'message,email,page,context' && Object.keys(b2).join() === 'message,email,page,context');
  }

  console.log('Lead and feedback errors say what went wrong (S15)');
  {
    const e = await page(), PF = e.PF, grab = async p => { try { await p; return null; } catch (x) { return x; } };
    let x = await grab(PF.joinList({ email: 'a@b@c.example', kind: 'program' }));
    check('an email the database would refuse is caught before sending', x && x.kind === 'refused' && e.fetches.length === 0 && /email/.test(x.message), x && x.message);
    e.fetchMode = 400; x = await grab(PF.joinList({ email: 'fixture@example.test', kind: 'program' }));
    check('a refusal from the server (400) says the value was not accepted', x && x.kind === 'refused' && /not accepted/.test(x.message), x && x.message);
    e.fetchMode = 'down'; x = await grab(PF.joinList({ email: 'fixture@example.test', kind: 'program' }));
    check('a network failure says so in plain words', x && x.kind === 'network' && /Could not reach the server/.test(x.message) && !/fetch/i.test(x.message), x && x.message);
    x = await grab(PF.sendFeedback('fixture feedback', null, null));
    check('the same for feedback', x && x.kind === 'network' && !/fetch/i.test(x.message));
    e.fetchMode = 500; x = await grab(PF.joinList({ email: 'fixture@example.test' }));
    check('a server fault (500) is a third message', x && x.kind === 'server' && !/not accepted|connection/.test(x.message), x && x.message);
    e.fetchMode = 'ok'; e.fetches.length = 0; await PF.joinList({ email: ' fixture@example.test ', kind: 'program', program: 'P', note: 'N' });
    const lead = JSON.parse(e.fetches[0].opts.body);
    check('a good lead is sent with the existing columns', /\/leads$/.test(e.fetches[0].url) && Object.keys(lead).join() === 'email,kind,role,program,note' && lead.email === 'fixture@example.test');
    e.fetches.length = 0; await PF.joinList({ email: 'bot@example.test', confirm_topic: 'buy now' });
    check('a filled hidden field passed by the page drops the lead quietly', e.fetches.length === 0);
    e.hp.push({ value: 'spam' }); await PF.joinList({ email: 'bot@example.test' }); await PF.sendFeedback('spam spam spam', null, null);
    check('a filled hidden field on the page drops leads and feedback quietly', e.fetches.length === 0);
    e.hp.length = 0; await PF.joinList({ email: 'fixture@example.test' });
    check('an empty hidden field lets the lead through', e.fetches.filter(f => /\/leads$/.test(f.url)).length === 1);
  }

  console.log('Password reset link (B1)');
  {
    const e = await page({ session: SESSION, recovery: true, hash: '#access_token=fixture&refresh_token=fixture&token_type=bearer&type=recovery' }), PF = e.PF;
    e.data.delete(TOKEN_KEY);   // a reset link arrives on a browser with no stored session
    await PF.init(); await nap(60);
    const w = e.windows();
    check('the link loads the library with no stored session', e.asked.length === 1 && PF.currentUser() && PF.currentUser().email === EMAIL);
    check('"Choose a new password" opens', w.length >= 1 && /Choose a new password/.test(w[w.length - 1]), w.length + ' window(s)');
    check('it opens once', w.filter(h => /Choose a new password/.test(h)).length === 1);
    check('it has a new-password field and names the account', /id="pf-pass" type="password" autocomplete="new-password"/.test(w[w.length - 1]) && w[w.length - 1].includes(EMAIL));
  }
  {
    // The address no longer says "recovery": only the library's one-shot event does. The listener must already be subscribed.
    const e = await page({ session: SESSION, recovery: true }), PF = e.PF;
    await PF.init(); await nap(60);
    check('the one-shot recovery event is heard (subscribed before any wait)', e.windows().filter(h => /Choose a new password/.test(h)).length === 1);
  }
  {
    const e = await page({ hash: '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired' }), PF = e.PF;
    await PF.init(); await nap(60);
    const w = e.windows();
    check('an expired link opens Sign in with a plain message', w.length === 1 && /<h2>Sign in<\/h2>/.test(w[0]) && /link has expired/.test(w[0]) && !/Choose a new password/.test(w[0]));
  }
  {
    const e = await page({ session: SESSION }), PF = e.PF; await PF.init(); await nap(30);
    check('an ordinary signed-in load opens no window', e.windows().length === 0);
    await PF.openAccount('account'); const w = e.windows();
    check('the account window has a "Change password" row', w.length === 1 && /data-pass>Change password</.test(w[0]));
    check('the window is a named dialog with a close button', /role="dialog" aria-modal="true" aria-labelledby="pf-title"/.test(w[0]) && /aria-label="Close"/.test(w[0]));
  }
  {
    const e = await page({ lib: 'stall' }), PF = e.PF; await PF.init();
    const p = PF.openAccount('signin'); await nap(5);
    check('the account window opens at once with "Loading…" while the library is fetched', e.windows().length === 1 && /Loading…/.test(e.windows()[0]) && e.asked.length === 1);
    await p; const w = e.windows();
    check('and says so plainly if it does not arrive, with a way to try again', /Accounts are unavailable/.test(w[w.length - 1]) && /Try again/.test(w[w.length - 1]));
  }

  console.log('Progress page labels (S7)');
  {
    const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
    const html = fs.readFileSync(path.join(root, 'progress.html'), 'utf8'), block = html.slice(html.indexOf('// labels:start'), html.indexOf('// labels:end'));
    const L = new Function(block + '\nreturn { label, MODS, NAMES, VARIANTS, TRACKS, NO_SPO2, byModule };')();
    const show = a => { const l = L.label(a); return l.group + ' · ' + l.name + (l.detail ? ' (' + l.detail + ')' : ''); };
    for (const [pre, file, title] of [['vent', 'ventlab-engine.js', 'Vent Lab'], ['pump', 'pumplab-engine.js', 'Pump Lab'], ['code', 'codelab-engine.js', 'Code Lab'], ['air', 'airwaylab-engine.js', 'Airway Lab']]) {
      let E = null; try { E = await import('../' + file); } catch (x) { console.log('  skip ' + file + ' could not be loaded: ' + String(x.message).slice(0, 60)); continue; }
      const off = E.SCENARIOS.filter(sc => { const l = L.label({ patient: pre + ':' + sc.id }); return l.group !== title || l.name !== sc.name; }).map(sc => sc.id);
      check(title + ': every scenario prints the name its own page uses', off.length === 0, off.join(' ') || E.SCENARIOS.length + ' scenarios');
      if (pre === 'air') { check('Airway Lab: a variant with no plain name is left off', E.SCENARIOS.every(sc => (sc.variants || []).every(v => L.label({ patient: 'air:' + sc.id, comp: v }).detail === ''))); continue; }
      const bare = []; let n = 0; E.SCENARIOS.forEach(sc => (sc.variants || []).forEach(v => { n++; const d = L.label({ patient: pre + ':' + sc.id, comp: v }).detail; if (!d || !/^[A-Z]/.test(d)) bare.push(sc.id + '/' + v); }));
      check(title + ': every variant has plain words', bare.length === 0, bare.join(' ') || n + ' variants');
      const known = new Set(E.SCENARIOS.flatMap(sc => (sc.variants || []).map(v => sc.id + '/' + v))), stale = Object.entries(L.VARIANTS[pre] || {}).flatMap(([id, o]) => Object.keys(o).map(v => id + '/' + v)).filter(k => !known.has(k));
      check(title + ': no label is left over for a variant that no longer exists', stale.length === 0, stale.join(' '));
    }
    const SK = await import('../skills-data.js');
    check('Skill Checks: every drill and track has its name', SK.DRILLS.every(d => L.label({ patient: 'skill:' + d.id }).name === d.name) && SK.TRACKS.every(t => L.label({ patient: 'skill:dose', comp: t.id }).detail === t.name));
    const pts = [...fs.readFileSync(path.join(root, 'orapp.js'), 'utf8').matchAll(/\{ id: '(\w+)', name: '([^']+)', dob:/g)].map(m => [m[1], m[2]]);
    check('Operating room: every patient has their name', pts.length >= 4 && pts.every(([id, name]) => L.label({ patient: id }).name === name && L.label({ patient: 'long:' + id }).name === name), pts.map(p => p[0]).join(' '));
    check('examples read as plain words', show({ patient: 'vent:peak', comp: 'secretions' }) === 'Vent Lab · Peak pressure alarm (Secretions)' && show({ patient: 'pump:stop', comp: 'wrongpt' }) === 'Pump Lab · Stop and think (Wrong patient)' && show({ patient: 'code:tachy', comp: 'svt' }) === 'Code Lab · Fast heart, with a pulse (SVT, unstable)' && show({ patient: 'skill:count', comp: 'periop' }) === 'Skill Checks · The count (Operating room nurse)' && show({ patient: 'long:carter', comp: 'eso', fault: true }) === 'Operating room · Ben Carter (Long case, tube in the esophagus, machine fault)', show({ patient: 'vent:wean', comp: 'fail' }));
    check('an unknown variant is dropped, never printed raw', show({ patient: 'vent:peak', comp: 'zz9' }) === 'Vent Lab · Peak pressure alarm' && show({ patient: 'pump:first', comp: '<b>' }) === 'Pump Lab · First infusion' && show({ patient: 'reed', comp: 'toString' }) === 'Operating room · Marcus Reed');
    check('an unknown Airway Lab id is put in plain words', show({ patient: 'air:bag_valve-mask', comp: 'adult' }) === 'Airway Lab · Bag valve mask');
    check('an unknown prefix falls back to a title-cased module name', show({ patient: 'airway:bvm' }) === 'Airway · Bvm' && show({ patient: 'new_module:first-try' }) === 'New Module · First try', show({ patient: 'new_module:first-try' }));
    check('odd values still give a label', [undefined, null, {}, { patient: null }, { patient: ':' }, { patient: 'vent:' }, { patient: 'constructor' }, { patient: '__proto__:x' }].every(a => { const l = L.label(a); return typeof l.group === 'string' && l.group && typeof l.name === 'string' && l.name && !/undefined|null|\[object/.test(l.group + l.name + l.detail); }));
    const sorted = ['skill:dose', 'airway:bvm', 'air:choke', 'code:vf', 'pump:first', 'vent:wean', 'vent:ards', 'whitfield', 'long:carter'].map(p => L.label({ patient: p })).sort(L.byModule).map(l => l.group + '/' + l.name).join(' | ');
    check('best scores sort by module in a fixed order, then by name', sorted === 'Operating room/Ben Carter | Operating room/Eleanor Whitfield | Vent Lab/Protect the lung | Vent Lab/Ready to wean? | Pump Lab/First infusion | Code Lab/VF arrest | Airway Lab/Choking | Skill Checks/Dose math | Airway/Bvm', sorted);
    check('lowest SpO2 is left out for skill, pump and code rows', L.NO_SPO2.slice().sort().join() === 'code,pump,skill');
    check('the two pages name the standard footer line', ['progress.html', 'legal.html'].every(f => fs.readFileSync(path.join(root, f), 'utf8').includes('Training aid only. Not clinically reviewed. Not for patient care.')));
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
