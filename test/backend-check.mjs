// Checks the live rules of the OR Sim backend with two throwaway accounts, then deletes them.
import crypto from 'node:crypto';
const API = 'https://roionuhtmbcjsiiqicuu.supabase.co', KEY = 'sb_publishable_n4qS5JDCGGarzCj7aOguTA_nZ_66JlK';
let pass = 0, fail = 0; const ok = (name, cond, extra) => { cond ? pass++ : fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' -> ' + extra)); };
const call = async (path, { method = 'GET', token, body, prefer } = {}) => { const r = await fetch(API + path, { method, headers: { apikey: KEY, 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(prefer ? { Prefer: prefer } : {}) }, body: body ? JSON.stringify(body) : undefined }); let j = null; try { j = await r.json(); } catch (e) {} return { s: r.status, j }; };
const mk = async tag => { const email = `qa-${tag}-${crypto.randomBytes(5).toString('hex')}@example.com`, password = crypto.randomBytes(18).toString('base64url'); const r = await call('/auth/v1/signup', { method: 'POST', body: { email, password, data: { display_name: 'QA ' + tag, role: tag === 'a' ? 'srna' : 'hacker', program: 'Test', grad_year: tag === 'a' ? 2028 : 99999 } } }); return { email, password, token: r.j && r.j.access_token, id: r.j && r.j.user && r.j.user.id, s: r.s, j: r.j }; };
const attempt = cid => ({ client_id: cid, patient: 'marcus', mode: 'exam', comp: 'eso', fault: false, machine: 'bellows', pct: 92, letter: 'A', passed: true, case_seconds: 610, min_spo2: 97, items: [{ label: 'x', pts: 5, got: 5, crit: false }], app_version: '0.9' });

let r = await call('/rest/v1/events', { method: 'POST', prefer: 'return=minimal', body: { name: 'visit', anon_id: 'qa-check', props: { qa: true } } }); ok('anon can log an event', r.s === 201, r.s + JSON.stringify(r.j));
r = await call('/rest/v1/events', { method: 'POST', prefer: 'return=minimal', body: { name: 'made_up', anon_id: 'qa-check' } }); ok('unknown event name refused', r.s >= 400, r.s);
r = await call('/rest/v1/events?select=*'); ok('anon cannot read events', r.s >= 400 || (Array.isArray(r.j) && r.j.length === 0), r.s + JSON.stringify(r.j).slice(0, 80));
r = await call('/rest/v1/leads', { method: 'POST', prefer: 'return=minimal', body: { email: 'qa-check@example.com', kind: 'program', program: 'QA check', note: 'automated check, delete' } }); ok('anon can join the list', r.s === 201, r.s + JSON.stringify(r.j));
r = await call('/rest/v1/leads', { method: 'POST', prefer: 'return=minimal', body: { email: 'not-an-email' } }); ok('bad email refused', r.s >= 400, r.s);
r = await call('/rest/v1/leads?select=*'); ok('anon cannot read the list', r.s >= 400 || (Array.isArray(r.j) && r.j.length === 0), r.s + JSON.stringify(r.j).slice(0, 80));
r = await call('/rest/v1/feedback', { method: 'POST', prefer: 'return=minimal', body: { message: 'automated check, delete', page: '/qa' } }); ok('anon can send feedback', r.s === 201, r.s + JSON.stringify(r.j));
r = await call('/rest/v1/feedback?select=*'); ok('anon cannot read feedback', r.s >= 400 || (Array.isArray(r.j) && r.j.length === 0), r.s);
r = await call('/rest/v1/attempts', { method: 'POST', prefer: 'return=minimal', body: attempt('anon-attempt-1') }); ok('anon cannot save an attempt', r.s >= 400, r.s);
r = await call('/rest/v1/profiles?select=*'); ok('anon cannot read profiles', r.s >= 400 || (Array.isArray(r.j) && r.j.length === 0), r.s);
r = await call('/rest/v1/owner_daily?select=*'); ok('anon cannot read owner numbers', r.s >= 400 || (Array.isArray(r.j) && r.j.length === 0), r.s + JSON.stringify(r.j).slice(0, 80));

const A = await mk('a'), B = await mk('b');
ok('sign-up returns a session straight away', !!A.token && !!B.token, A.s + JSON.stringify(A.j).slice(0, 160));
if (A.token && B.token) {
  r = await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: A.email, password: A.password } }); ok('sign-in with password works', r.s === 200 && !!r.j.access_token, r.s);
  r = await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: A.email, password: 'wrong-' + A.password } }); ok('wrong password refused', r.s >= 400, r.s);
  r = await call('/rest/v1/profiles?select=*', { token: A.token }); ok('profile created from sign-up details', r.j.length === 1 && r.j[0].display_name === 'QA a' && r.j[0].role === 'srna' && r.j[0].grad_year === 2028 && r.j[0].plan === 'free', JSON.stringify(r.j));
  r = await call('/rest/v1/profiles?select=*', { token: B.token }); ok('bad sign-up details are dropped, not fatal', r.j.length === 1 && r.j[0].role === null && r.j[0].grad_year === null, JSON.stringify(r.j));
  r = await call('/rest/v1/profiles?id=eq.' + A.id, { method: 'PATCH', token: A.token, prefer: 'return=minimal', body: { plan: 'pro' } }); const r2 = await call('/rest/v1/profiles?select=plan', { token: A.token }); ok('user cannot upgrade their own plan', r.s >= 400 && r2.j[0].plan === 'free', r.s + JSON.stringify(r2.j));
  r = await call('/rest/v1/profiles?id=eq.' + A.id, { method: 'PATCH', token: A.token, prefer: 'return=minimal', body: { program: 'Changed' } }); ok('user can edit their own details', r.s === 204, r.s + JSON.stringify(r.j));
  r = await call('/rest/v1/profiles?id=eq.' + A.id, { method: 'PATCH', token: B.token, prefer: 'return=representation', body: { program: 'Hacked' } }); ok("user cannot edit someone else's profile", Array.isArray(r.j) && r.j.length === 0, r.s + JSON.stringify(r.j));
  r = await call('/rest/v1/attempts', { method: 'POST', token: A.token, prefer: 'return=minimal', body: attempt('qa-attempt-0001') }); ok('signed-in user can save an attempt', r.s === 201, r.s + JSON.stringify(r.j));
  r = await call('/rest/v1/attempts?on_conflict=user_id,client_id', { method: 'POST', token: A.token, prefer: 'return=minimal,resolution=ignore-duplicates', body: [attempt('qa-attempt-0001'), attempt('qa-attempt-0002')] }); ok('re-upload skips duplicates', r.s === 201 || r.s === 200, r.s + JSON.stringify(r.j));
  r = await call('/rest/v1/attempts?select=client_id,pct', { token: A.token }); ok('user reads exactly their own attempts', r.j.length === 2, JSON.stringify(r.j));
  r = await call('/rest/v1/attempts?select=client_id', { token: B.token }); ok("user cannot read someone else's attempts", r.j.length === 0, JSON.stringify(r.j));
  r = await call('/rest/v1/attempts', { method: 'POST', token: B.token, prefer: 'return=minimal', body: { ...attempt('qa-attempt-0003'), user_id: A.id } }); ok('user cannot save an attempt as someone else', r.s >= 400, r.s);
  r = await call('/rest/v1/attempts', { method: 'POST', token: B.token, prefer: 'return=minimal', body: { ...attempt('qa-attempt-0004'), pct: 250 } }); ok('impossible score refused', r.s >= 400, r.s);
  r = await call('/rest/v1/attempts?select=client_id', { method: 'PATCH', token: A.token, prefer: 'return=representation', body: { pct: 100 } }); ok('saved attempts cannot be edited', r.s >= 400 || (Array.isArray(r.j) && r.j.length === 0), r.s + JSON.stringify(r.j));
  r = await call('/rest/v1/feedback', { method: 'POST', token: A.token, prefer: 'return=minimal', body: { message: 'automated check, delete', page: '/qa' } }); ok('signed-in feedback works', r.s === 201, r.s + JSON.stringify(r.j));
  r = await call('/rest/v1/rpc/delete_my_account', { method: 'POST' }); ok('delete account refused when signed out', r.s >= 400, r.s);
  for (const u of [A, B]) { r = await call('/rest/v1/rpc/delete_my_account', { method: 'POST', token: u.token }); ok('user can delete their own account', r.s === 204 || r.s === 200, r.s + JSON.stringify(r.j)); }
  r = await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: A.email, password: A.password } }); ok('deleted account can no longer sign in', r.s >= 400, r.s);
}
console.log(`${pass} passed, ${fail} failed`);
