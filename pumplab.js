// Pump Lab page: draws the pump, the pole and the patient line from the engine, runs the guide glow, grades and saves.
import * as PF from './platform.js';
import { PumpSim, SCENARIOS, RX, SPOTS, CALLS, fmt, secondsLeft, dropsPerMin, casePolicy, attemptRow } from './pumplab-engine.js';

const $ = id => document.getElementById(id);
const Q = new URLSearchParams(location.search);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtT = s => { s = Math.max(0, Math.floor(s || 0)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const store = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } } };
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const DEEP = { v: Q.get('v'), seed: Q.has('seed') ? +Q.get('seed') : null };   // from a shared link: used for the first case only
const S = { sim: null, scn: null, mode: Q.get('mode') === 'exam' ? 'exam' : 'guided', speed: 1, turbo: clamp(+Q.get('turbo') || 1, 1, 16), sheet: null, hint: null, sound: store.get('pumplab-sound', '1') === '1', accum: 0, last: 0, uiT: 0, finds: [], done: true, fromScript: false, wantKey: '', nextBeep: 0, drops: [0, 0], msgSeen: -99, msgAt: 0, noteSeen: -99, noteAt: 0, saySeen: '', alarmSeen: 0, sig: '' };
const CAUSE = { kink: 'Cause: the line was kinked under the arm.', clamp: 'Cause: the clamp to the patient was closed.', position: 'Cause: the elbow was bent over the catheter.', infil: 'Cause: the IV had infiltrated.', upstream: 'Cause: the roller clamp above the pump was closed.', nextbag: 'The order was continuous: hang the next bag.', stop: 'The order was for one bag only.', mismatch: 'The bag was double the ordered concentration.', wrongpt: 'The wristband was not the patient on the order.', allergy: 'The patient was allergic to the drug ordered.' };

// ---------------------------------------------------------------- ward board
function drawBeds() {
  $('beds').innerHTML = SCENARIOS.map((sc, i) => `<li><button type="button" class="bedrow" data-id="${sc.id}"><span class="tag">BED<b>${i + 1}</b></span><span><span class="nm">${esc(sc.name)}</span><span class="ln">${esc(sc.line)}</span></span><span class="best" data-best="${sc.id}"></span></button></li>`).join('');
}
function drawBests() {
  PF.listAttempts().then(({ rows }) => {
    SCENARIOS.forEach(sc => {
      const mine = rows.filter(r => r.patient === 'pump:' + sc.id), cell = document.querySelector(`[data-best="${sc.id}"]`); if (!cell) return;
      if (!mine.length) { cell.textContent = ''; return; }
      const best = mine.reduce((a, r) => (r.pct > a.pct ? r : a), mine[0]);
      cell.className = 'best' + (best.passed ? '' : ' no'); cell.innerHTML = `<b>${best.pct}%</b>best`;
    });
  }).catch(() => {});
}
function setMode(m) {
  S.mode = m === 'exam' ? 'exam' : 'guided';
  document.querySelectorAll('.modesw button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === S.mode)));
  $('modeLine').textContent = S.mode === 'guided' ? 'Pick a bed. Follow the glow.' : 'Pick a bed. No guide: read the order, then the pump.';
}
function setUrl(id) {
  try { const u = new URL(location.href); if (id) { u.searchParams.set('s', id); u.searchParams.set('mode', S.mode); } else { u.searchParams.delete('s'); u.searchParams.delete('mode'); } ['v', 'seed', 'auto', 'clicks'].forEach(k => u.searchParams.delete(k)); history.replaceState(null, '', u); } catch (e) { /* file: or sandboxed */ }
}
function showStart() {
  S.sim = null; S.done = true; closeSheet(); $('debrief').hidden = true; $('bed').hidden = true; $('start').hidden = false;
  setMode(S.mode); setUrl(null); drawBests(); window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- a case
function begin(id, mode, opts) {
  opts = opts || {};
  const scn = SCENARIOS.find(s => s.id === id); if (!scn) return showStart();
  closeSheet(); $('debrief').hidden = true; setMode(mode || S.mode);
  S.scn = scn; S.fromScript = !!opts.fromScript;
  // A test attempt takes its variant and seed from chance alone: a link cannot choose the problem. Scripted runs may pin both.
  const pol = casePolicy({ mode: S.mode, scripted: S.fromScript, v: opts.variant || DEEP.v, seed: opts.seed != null ? opts.seed : DEEP.seed });
  const sim = S.sim = new PumpSim(id, { seed: pol.seed != null ? pol.seed : Math.floor(Math.random() * 2147483647), variant: pol.variant, mode: S.mode }); DEEP.v = DEEP.seed = null;
  Object.assign(S, { accum: 0, finds: [], done: false, wantKey: '', drops: [0, 0], msgSeen: sim.pump.msgT, msgAt: -1e9, noteSeen: sim.pump.noteT, noteAt: -1e9, saySeen: '', alarmSeen: sim.attn, sig: '', nextBeep: 0 });
  setSpeed(1);
  $('caseName').innerHTML = `${esc(scn.name)}<small>${S.mode === 'guided' ? 'Guided' : 'Test'}</small>`;
  $('order').innerHTML = `<span class="hd">Order for this exercise</span><b>${esc(sim.order.name)} · MRN ${esc(sim.order.mrn)}</b>${sim.order.lines.map(l => `<span>${esc(l)}</span>`).join('')}<i class="tick" aria-hidden="true"></i>`;
  $('band').innerHTML = `<b>${esc(sim.pt.name)}</b><span>MRN ${esc(sim.pt.mrn)} · ${sim.pt.kg} kg</span><span class="${sim.pt.allergyCls || sim.pt.allergy !== 'None known' ? 'alg' : ''}">Allergy: ${esc(sim.pt.allergy)}</span><i class="tick" aria-hidden="true"></i>`;
  $('colSec').hidden = $('yline').hidden = !sim.sec; $('pole').classList.toggle('solo', !sim.sec);
  $('notes').innerHTML = ''; $('finding').className = '';
  $('start').hidden = true; $('bed').hidden = false; $('autoOut').hidden = !Q.has('auto');
  setUrl(id); window.scrollTo(0, 0);
  finding(sim.brief(), true);
  if (pol.track) PF.track('pump_start', { s: id, mode: S.mode });
  refresh();
}
function setSpeed(n) { S.speed = n; document.querySelectorAll('#speed button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.s === n))); }

// ---------------------------------------------------------------- sound: the pump's own tones, made here
let ac = null;
// Browsers only allow sound after a real tap or key press, so the context is made there and nowhere else.
function unlockAudio() {
  if (!S.sound) return;
  try { if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); } catch (e) { ac = null; }
}
const audible = () => !!ac && S.sound && ac.state === 'running';
function tone(t0, freq, dur, gain, type) {
  const o = ac.createOscillator(), g = ac.createGain(); o.type = type || 'triangle'; o.frequency.value = freq;
  g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(gain, t0 + 0.008); g.gain.setValueAtTime(gain, Math.max(t0 + 0.009, t0 + dur - 0.02)); g.gain.linearRampToValueAtTime(0, t0 + dur);
  o.connect(g); g.connect(ac.destination); o.start(t0); o.stop(t0 + dur + 0.03);
}
function keyClick(ok) { if (audible()) tone(ac.currentTime + 0.005, ok === false ? 220 : 1320, ok === false ? 0.12 : 0.035, 0.035, 'square'); }
function chirp(freqs) { if (audible()) freqs.forEach((f, i) => tone(ac.currentTime + 0.02 + i * 0.13, f, 0.11, 0.045, 'sine')); }
function alarmSound() {
  const sim = S.sim; if (!audible() || !sim || sim.over) return;
  const a = sim.pump.on && sim.pump.alarm; if (!a || sim.t < sim.pump.silenceUntil) return;
  const now = ac.currentTime; if (now < S.nextBeep) return;
  const hi = a.pri === 'high'; S.nextBeep = now + (hi ? 2.4 : 6);
  (hi ? [[0, 988], [0.16, 784], [0.32, 988], [0.62, 784], [0.78, 988]] : [[0, 660], [0.3, 523]]).forEach(q => tone(now + 0.03 + q[0], q[1], hi ? 0.11 : 0.2, 0.05, 'square'));
}

// ---------------------------------------------------------------- bedside actions
function finding(text, quiet) {
  if (!text) return; S.finds.unshift(text); S.finds.length = Math.min(S.finds.length, 6);
  const f = $('finding'), p = f.firstElementChild; p.textContent = text;
  f.className = /FREE FLOW|free flow/.test(text) ? 'bad' : /^Patient:/.test(text) ? 'say' : '';
  if (!quiet) { p.classList.remove('new'); void p.offsetWidth; p.classList.add('new'); }
  $('notes').innerHTML = S.finds.map((t, i) => `<li${i ? '' : ` class="${f.className}"`}>${esc(t)}</li>`).join('');
}
function press(w) {
  const sim = S.sim; if (!sim || sim.over || !w) return;
  if (S.mode === 'exam' && S.speed > 1) setSpeed(1);                   // in a test any tap brings the clock back to real time, so a stray 100x cannot eat the case
  const i = w.indexOf(':'), kind = i < 0 ? w : w.slice(0, i), k = i < 0 ? '' : w.slice(i + 1);
  if (kind === 'key' || kind === 'fld') {
    const was = sim.pump.on, m0 = sim.pump.msgT, r = sim.key(kind === 'fld' ? w : k);
    if (sim.pump.msgT === m0) S.msgAt = -1e9;                          // any key clears the last message from the screen
    keyClick(r && r.ok === false && (was || k !== 'power') ? false : true);
    if (!was && k !== 'power') finding('The pump is off.');
    if (k === 'start' && r && r.ok && sim.isRunning) chirp([784, 1047]);
  }
  else if (kind === 'spot') { S.sheet = k === 'call' ? { type: 'call' } : { type: 'spot', id: k }; drawSheet(); }
  else if (kind === 'act') { const r = sim.act(k); if (r) finding(r.text); if (S.sheet && S.sheet.type !== 'lib') closeSheet(); }
  else if (kind === 'call') { const r = sim.act('call', k); if (r) finding(r.text); closeSheet(); }
  else if (kind === 'lib') { sim.pick(k); keyClick(true); }
  else if (kind === 'sheet') { if (S.sheet && S.sheet.type === 'lib') sim.act('libclose'); closeSheet(); }
  refresh();
}

// ---------------------------------------------------------------- bottom sheet: a short list of things to do, people to call, or the drug library
function closeSheet() { const had = !!S.sheet, inside = $('sheet').contains(document.activeElement); S.sheet = null; $('sheet').hidden = true; $('sheet').innerHTML = ''; if (had && inside && S.opener && S.opener.isConnected) S.opener.focus({ preventScroll: true }); S.opener = null; }
function drawSheet() {
  const sh = S.sheet, el = $('sheet'), sim = S.sim; if (!sh || !sim) return closeSheet();
  const foot = '<div class="sh-row one"><button type="button" class="sbtn" data-w="sheet:close">Close</button></div>';
  let h = '';
  if (sh.type === 'spot') h = `<div class="sh-h"><h2 id="shTitle">${esc(SPOTS[sh.id].label)}</h2></div><div class="opts">${SPOTS[sh.id].acts.filter(a => sim.shows(a)).map(a => `<button type="button" class="opt" data-w="act:${a}"${sim.can(a) ? '' : ' disabled'}>${esc(sim.actLabel(a))}</button>`).join('')}</div>${foot}`;
  else if (sh.type === 'call') h = `<div class="sh-h"><h2 id="shTitle">Call</h2></div><div class="opts">${CALLS.map(c => `<button type="button" class="opt" data-w="call:${c.id}">${esc(c.label)}</button>`).join('')}</div>${foot}`;
  else { const cur = sim.pump.prog[sim.pump.chan].lib;
    h = `<div class="sh-h"><h2 id="shTitle">${sim.pump.chan === 'sec' ? 'Secondary' : 'Primary'}: drug library</h2></div><div class="opts lib">${Object.keys(RX.lib).map(id => `<button type="button" class="opt${cur === id ? ' sel' : ''}" data-w="lib:${id}"><span>${esc(RX.lib[id].name)}</span>${RX.lib[id].high ? '<em>high-alert</em>' : ''}</button>`).join('')}</div>${foot}`; }
  const act = document.activeElement; if (!el.contains(act) && act && act !== document.body) S.opener = act;
  el.className = sh.type; el.innerHTML = h; el.hidden = false;
  if (!S.fromScript) el.focus({ preventScroll: true });
}

// ---------------------------------------------------------------- guide glow
function targets(n) {
  const q = w => document.querySelector(`[data-w="${w}"]`), sh = S.sheet, close = () => q('sheet:close');
  if (!n) return [];
  if (n === 'speed') return S.speed < 100 ? [q('speed')] : [];
  if (n === 'libclose') return [close()];
  const kind = n.slice(0, n.indexOf(':'));
  if (kind === 'lib') return [sh && sh.type === 'lib' ? q(n) : null];
  if (kind === 'key' || kind === 'fld') return [sh ? close() : q(n)];
  if (kind === 'call') return [sh ? (sh.type === 'call' ? q(n) : close()) : q('spot:call')];
  const a = n.slice(4), spot = Object.keys(SPOTS).find(k => SPOTS[k].acts.includes(a));
  if (!spot) return [sh ? close() : q(n)];
  return [sh ? (sh.type === 'spot' && sh.id === spot ? q(n) : close()) : q('spot:' + spot)];
}
function glow() {
  const sim = S.sim, h = sim && S.mode === 'guided' && !sim.over ? sim.hint() : null; S.hint = h;
  if (h && !h.wait && S.speed > 1) setSpeed(1);                       // the clock only runs fast while there is nothing to do
  const g = $('guide'), txt = sim ? (S.mode === 'guided' ? (h ? h.t : '') : S.scn.task) : '';
  if ($('guideText').textContent !== txt) $('guideText').textContent = txt;
  g.className = S.mode === 'exam' ? 'task' : h && h.wait ? 'wait' : '';
  const n = h ? sim.next(h) : null, want = targets(n).filter(Boolean);
  document.querySelectorAll('.want').forEach(x => { if (!want.includes(x)) x.classList.remove('want'); });
  want.forEach(x => x.classList.add('want'));
  const key = (n || '') + '|' + (S.sheet ? S.sheet.type : '');
  if (key !== S.wantKey) { S.wantKey = key; const x = want[0]; if (x && !S.sheet && !S.fromScript) { const r = x.getBoundingClientRect(); if (r.top < 100 || r.bottom > innerHeight - 64) x.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' }); } }
}

// ---------------------------------------------------------------- what the pump's screen says
const FIELD = { rate: 'RATE', vtbi: 'VTBI', w: 'WEIGHT', amt: 'DRUG AMOUNT', vol: 'BAG VOLUME', dose: 'DOSE' };
const ADVICE = { door: 'CLOSE THE DOOR', up: 'CHECK BAG AND CLAMP ABOVE THE PUMP', down: 'CHECK LINE AND SITE BELOW THE PUMP', air: 'CLEAR THE AIR BEFORE RESTART', complete: 'VTBI GIVEN. KEEPING VEIN OPEN 1 mL/hr' };
function prompt(sim, now) {
  const P = sim.pump, g = P.prog[P.chan], L = g.lib && RX.lib[g.lib];
  if (P.pend && P.pend.kind === 'soft') return ['warn', `ABOVE SOFT LIMIT ${fmt(P.pend.max)} ${P.pend.field === 'dose' ? L.dose.unit : 'mL/hr'}`, 'CLEAR = RE-KEY · ENTER = OVERRIDE'];
  if (P.pend) return ['ask', `NEW RATE ${fmt(P.pend.rate)} mL/hr. WAS ${fmt(g.rate)}`, 'START = CONFIRM · CLEAR = CANCEL'];
  if (now - S.noteAt < 9000 && P.note && S.noteAt >= S.msgAt) return ['msg', P.note, 'BACK ON PRIMARY'];
  if (now - S.msgAt < 4000 && P.msg) return ['msg', P.msg, ''];
  if (P.alarm) return ['warn', ADVICE[P.alarm.id], P.alarm.id === 'complete' ? '' : 'PAUSE, THEN FIND THE CAUSE'];
  if (P.lock) return ['', 'KEYPAD LOCKED', ''];
  if (P.field) return ['', `KEY ${FIELD[P.field]}, THEN ENTER`, ''];
  if (!g.lib) return ['', `PRESS ${P.chan === 'sec' ? 'SECONDARY' : 'PRIMARY'} TO CHOOSE A DRUG`, ''];
  if (P.state === 'running') return ['', '', ''];
  if (!(g.rate > 0)) return ['', L.dose ? 'PRESS RATE, OR DOSE FOR DOSE MODE' : 'PRESS RATE', ''];
  if (!(g.vtbi > 0)) return ['', 'PRESS VTBI', ''];
  return ['', P.state === 'paused' ? 'PAUSED. START TO RESUME' : 'READY. PRESS START', ''];
}

// ---------------------------------------------------------------- screen refresh (5 times a second)
const put = (el, v) => { v = String(v); if (el && el.textContent !== v) el.textContent = v; };
const cls = (el, name, on) => { if (el) el.classList.toggle(name, !!on); };
const attr = (el, k, v) => { v = String(v); if (el.getAttribute(k) !== v) el.setAttribute(k, v); };
const hmm = s => { const m = Math.ceil(s / 60); return m <= 0 ? '-:--' : Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0'); };
const vol = v => (v == null ? '---' : v >= 100 || Number.isInteger(v) ? String(Math.round(v * 10) / 10) : v.toFixed(1));
function refresh() {
  const sim = S.sim; if (!sim) return;
  const P = sim.pump, L = sim.line, p = sim.pri, x = sim.sec, st = sim.site, F = sim.flow, c = P.chan, g = P.prog[c], lib = g.lib ? RX.lib[g.lib] : null, now = performance.now(), run = sim.isRunning, k = sim.chk;
  put($('clock').firstElementChild, fmtT(Math.ceil(sim.timeLeft))); cls($('clock'), 'low', sim.timeLeft < 120);
  if (P.msgT !== S.msgSeen) { S.msgSeen = P.msgT; S.msgAt = now; }
  if (P.noteT !== S.noteSeen) { S.noteSeen = P.noteT; S.noteAt = now; chirp([660, 880, 660]); }
  if (sim.say !== S.saySeen) { S.saySeen = sim.say; finding(sim.say); chirp([523]); }
  if (P.libOpen && !(S.sheet && S.sheet.type === 'lib')) { S.sheet = { type: 'lib' }; drawSheet(); } else if (!P.libOpen && S.sheet && S.sheet.type === 'lib') closeSheet();

  // ---- pump screen
  const scr = $('scr'), al = P.on ? P.alarm : null, sil = !!al && sim.t < P.silenceUntil;
  cls(scr, 'off', !P.on);
  const bar = $('sbar'); bar.className = !P.on ? '' : al ? al.pri : run ? 'run' : P.state === 'paused' ? 'paused' : '';
  put($('sAlarm'), !P.on ? '' : al ? al.text : run ? (P.run === 'sec' ? 'SECONDARY RUNNING' : P.run === 'kvo' ? 'KVO 1 mL/hr' : x || c === 'sec' ? 'PRIMARY RUNNING' : 'RUNNING') : P.state === 'paused' ? 'PAUSED' : 'STANDBY');
  put($('alarmLive'), al ? 'Pump alarm: ' + al.text : '');
  $('sSil').hidden = !sil; if (sil) put($('sSil'), 'quiet ' + fmtT(P.silenceUntil - sim.t).slice(1));
  $('sLock').hidden = !P.lock; put($('sChan'), c === 'sec' ? 'SEC' : 'PRI');
  const conc = g.dose && g.dose.amt > 0 && g.dose.vol > 0 ? `${fmt(g.dose.amt * lib.dose.k / g.dose.vol)} ${lib.dose.perMin ? 'mcg' : lib.dose.amt}/mL` : '';
  put($('sDrug').children[0], lib ? lib.name.toUpperCase() : 'NO DRUG CHOSEN'); put($('sDrug').children[1], conc); put($('sDrug').children[2], lib && lib.high ? 'HIGH-ALERT' : '');
  const cell = (el, f, val, calc) => { const ed = P.field === f, b = el.children[1]; put(b, ed ? (P.buf || '') + '_' : val); cls(el, 'edit', ed); cls(el, 'calc', calc); };
  const pendR = P.pend && (P.pend.kind === 'confirm' || P.pend.field === 'rate');
  cell($('fRate'), 'rate', pendR ? fmt(P.pend.kind === 'confirm' ? P.pend.rate : P.pend.val) : g.rate == null ? '---' : fmt(g.rate), !!g.dose && g.rate != null); cls($('fRate'), 'pend', pendR);
  cell($('fVtbi'), 'vtbi', vol(g.vtbi));
  put($('vInf'), g.inf.toFixed(1)); put($('vLeft'), hmm(secondsLeft(g.vtbi, g.rate)));
  const o = c === 'sec' ? 'pri' : 'sec', og = P.prog[o], oc = $('vOther'); cls(oc, 'none', !og.lib);
  put(oc.children[0], o === 'pri' ? 'PRIMARY' : 'SECONDARY'); put(oc.children[1], og.rate == null ? '---' : fmt(og.rate)); put(oc.children[2], !og.lib ? '' : run && P.run === o ? 'running' : o === 'sec' && og.vtbi0 != null && !(og.vtbi > 0) ? 'done' : o === 'pri' && run ? 'waits' : 'mL/hr');
  const dz = $('sDose'), d = g.dose; cls(dz, 'on', !!d);
  [['w', 'kg'], ['amt', lib && lib.dose ? lib.dose.amt : ''], ['vol', 'mL'], ['dose', lib && lib.dose ? lib.dose.unit : '']].forEach((q, i) => { const el = dz.children[i], f = q[0], ed = P.field === f, pd = P.pend && P.pend.field === f; put(el.children[1], ed ? (P.buf || '') + '_' : pd ? fmt(P.pend.val) : d && d[f] != null ? fmt(d[f]) : '--'); put(el.children[2], q[1]); cls(el, 'edit', ed); cls(el, 'pend', pd); });
  const pr = P.on ? prompt(sim, now) : ['', '', ''], pe = $('sPrompt'); pe.className = pr[0]; const ptxt = pr[1] + (pr[2] ? '\n' + pr[2] : ''); if (pe.textContent !== ptxt) pe.textContent = ptxt;
  $('lamp').className = al ? al.pri : '';
  // ---- key lights
  const lit = (w, on) => cls(document.querySelector(`[data-w="${w}"]`), 'lit', on && P.on);
  lit('key:pri', c === 'pri'); lit('key:sec', c === 'sec'); lit('key:rate', P.field === 'rate'); lit('key:vtbi', P.field === 'vtbi'); lit('key:dose', !!d); lit('key:lock', P.lock);
  lit('key:silence', sil); lit('key:pause', P.state === 'paused' || P.state === 'alarm'); lit('key:start', run); lit('key:power', true);
  // ---- pole
  const rig = $('rig'), col1 = $('colPri'), fill = (id, top, bot, frac) => { const h = Math.max(0, (bot - top) * clamp(frac, 0, 1)), el = $(id); attr(el, 'y', (bot - h).toFixed(1)); attr(el, 'height', h.toFixed(1)); };
  cls(col1, 'low', p.low); cls(col1, 'nospike', !p.spiked); cls(col1, 'primed', p.primed); cls(col1, 'air', L.air); cls(col1, 'open', p.roller); cls(col1, 'stream', F.free > 0 && F.src === 'pri');
  fill('lvl1', 20, 66, p.bag ? p.bag.ml / (p.bag.vol + 30) : 0); fill('ch1', 78, 106, p.spiked ? p.chamber : 0);
  $('tag1').innerHTML = p.bag ? tagHtml(p.bag, k.label >= 0) : '';
  put($('pillCh').children[1], !p.spiked ? 'not spiked' : p.chamber < 0.05 ? 'empty' : p.chamber < 0.3 ? 'nearly empty' : 'half full');
  put($('pillRc').children[1], p.roller ? 'open' : 'closed'); cls($('pillRc'), 'shut', !p.roller); cls($('pillCh'), 'shut', !p.spiked || p.chamber < 0.3);
  if (x) {
    const col2 = $('colSec'); cls(col2, 'nospike', !x.hung); cls(col2, 'primed', x.hung); cls(col2, 'open', x.clamp); cls(col2, 'stream', F.free > 0 && F.src === 'sec'); cls($('yline'), 'primed', x.hung); cls($('yline'), 'nospike', !x.hung);
    fill('lvl2', 18, 54, x.bag.ml / x.bag.vol); fill('ch2', 78, 106, x.hung ? 0.5 : 0);
    $('tag2').innerHTML = tagHtml(x.bag, k.label2 >= 0);
    put($('pillCh2').children[1], !x.hung ? 'not hung' : 'half full'); cls($('pillCh2'), 'shut', !x.hung); put($('pillRc2').children[1], !x.hung ? 'not hung' : x.clamp ? 'open' : 'closed'); cls($('pillRc2'), 'shut', x.hung && !x.clamp);
    put(col2.querySelector('.bagbtn em'), x.hung ? 'Piggyback' : 'Hang');
  }
  cls(rig, 'primed', p.primed); cls(rig, 'air', L.air); cls(rig, 'nospike', !p.spiked);
  // ---- door
  const door = $('door'); cls(door, 'open', !L.door); cls(door, 'loaded', L.loaded); cls(door, 'running', run && !sim.fault());
  door.style.setProperty('--pd', clamp(140 / Math.max(1, F.want || 1), 0.35, 3).toFixed(2) + 's');
  put($('latch').children[2], L.door ? 'closed' : 'open'); cls($('latch'), 'lit', !L.door); put($('loadk').children[1], L.loaded ? 'loaded' : 'out'); cls($('loadk'), 'shut', !L.loaded);
  cls($('airSens'), 'alarm', !!al && al.id === 'air'); cls(door.querySelector('.sens.up'), 'alarm', !!al && al.id === 'up'); cls(door.querySelector('.sens.dn'), 'alarm', !!al && al.id === 'down');
  // ---- patient line
  put($('pillSl').children[2], L.slide ? 'open' : 'closed'); cls($('pillSl'), 'shut', !L.slide);
  put($('pillLine').children[2], !L.conn ? 'not connected' : L.kinkSeen ? 'kinked' : 'connected'); cls($('pillLine'), 'shut', !L.conn || L.kinkSeen);
  const arm = $('arm'); cls(arm, 'conn', L.conn); cls(arm, 'out', st.state === 'out'); cls(arm, 'infil', st.state === 'infil' && st.seen === 'infil'); cls(arm, 'raised', st.raised); cls(arm, 'bent', st.bent && k.site >= 0 && st.seen !== null);
  put($('pillSite').children[1], st.state === 'out' ? 'catheter out' : st.seen == null ? (st.central ? 'central line' : 'forearm') : st.state === 'infil' ? 'swollen, cool' : st.bent ? 'elbow bent' : 'looks fine');
  cls($('pillSite'), 'shut', st.state !== 'ok' && st.seen != null);
  cls($('order'), 'seen', k.order >= 0); cls($('band'), 'seen', k.band >= 0);
  if (sim.attn !== S.alarmSeen) { S.alarmSeen = sim.attn; if (al && !S.fromScript && !calm()) { const r = $('scr').getBoundingClientRect(); if (r.top < 90 || r.top > innerHeight - 120) $('pump').scrollIntoView({ block: 'start', behavior: 'smooth' }); } }
  glow(); alarmSound();
  if (sim.over && !S.done) finishCase();
}
function tagHtml(bag, seen) {
  const sig = bag.label.join('|') + seen; if (bag._sig === sig && bag._html) return bag._html;
  const line = l => esc(l).replace(/(\d) (g|mg|mL|mEq|units)\b/g, '$1\u00a0$2');
  bag._sig = sig; return (bag._html = bag.label.map((l, i) => (i ? `<span>${line(l)}</span>` : `<b>${line(l)}</b>`)).join('') + `<i class="tick${seen ? ' on' : ''}" aria-hidden="true"></i>`);
}
// innerHTML only when it changes, so a tap is never lost to a redraw
const _setHtml = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML').set;
['tag1', 'tag2'].forEach(id => { const el = $(id); let last = ''; Object.defineProperty(el, 'innerHTML', { set(v) { if (v !== last) { last = v; _setHtml.call(el, v); } }, get() { return last; } }); });

// ---------------------------------------------------------------- main loop
function drip(i, mlhr, dt) {
  const el = $(i ? 'drop2' : 'drop1'), dps = dropsPerMin(mlhr) / 60 * S.speed * S.turbo;
  if (!(mlhr > 0) || dps > 5) { S.drops[i] = 0.6; return; }
  S.drops[i] += dps * dt;
  if (S.drops[i] >= 1) { S.drops[i] = 0; el.classList.remove('fall'); void el.getBoundingClientRect(); el.classList.add('fall'); }
}
function frame(ts, fromTimer) {
  const sim = S.sim, dt = Math.min(0.1, Math.max(0, (ts - S.last) / 1000)); S.last = ts;
  if (sim && sim.over && !S.done) refresh();                          // ended from outside the loop (a test hook): still show the debrief
  if (sim && !sim.over) {
    S.accum = Math.min(S.accum + dt * S.speed * S.turbo, 0.6 * S.turbo * S.speed);
    let n = Math.floor(S.accum / 0.1); S.accum -= n * 0.1; const a0 = sim.attn;
    while (n-- > 0 && !sim.over) { sim.step(0.1); if (sim.attn !== a0) { setSpeed(1); S.accum = 0; break; } }   // anything that needs you brings the clock back to real time
    const F = sim.flow, fast = dps => dps * S.speed * S.turbo > 5;
    drip(0, F.pri, dt); drip(1, F.sec, dt);
    $('colPri').classList.toggle('pour', F.pri > 0 && (F.free > 0 || fast(dropsPerMin(F.pri) / 60))); $('colSec').classList.toggle('pour', F.sec > 0 && (F.free > 0 || fast(dropsPerMin(F.sec) / 60)));
    if (ts - S.uiT > 190 || sim.over || sim.attn !== a0) { S.uiT = ts; refresh(); }
  }
  if (!fromTimer) requestAnimationFrame(frame);
}
// If the browser stops painting while the page is still on show, keep the clock running.
setInterval(() => { const now = performance.now(); if (!document.hidden && now - S.last > 150) frame(now, true); }, 80);

// ---------------------------------------------------------------- debrief
const HEAD = { freeflow: 'Free flow', overdose: 'Overdose', wrong: 'Given in error' };
function finishCase() {
  S.done = true; closeSheet(); document.querySelectorAll('.want').forEach(n => n.classList.remove('want'));
  const sim = S.sim, scn = S.scn, r = sim.score(), idx = SCENARIOS.indexOf(scn), next = SCENARIOS[(idx + 1) % SCENARIOS.length];
  const head = HEAD[r.reason] || (r.reason === 'time' && !r.pass ? 'Out of time' : r.pass ? 'Pass' : 'Not yet');
  const li = i => `<li class="${i.got >= i.pts ? 'ok' : i.got > 0 ? 'part' : 'miss'}${i.crit && i.got < i.pts * 0.5 ? ' crit' : ''}"><span class="mk"></span><div><b>${esc(i.label)}</b><small>${esc(i.note)}</small></div><span class="pt">${i.got}/${i.pts}</span></li>`;
  const good = r.items.filter(i => i.got >= i.pts), bad = r.items.filter(i => i.got < i.pts);
  $('debriefCard').innerHTML = `<div class="grade ${r.pass ? 'pass' : 'fail'}"><div class="g">${r.letter}</div><div><h2 id="dbTitle">${head} · ${r.pct}%</h2><p>${esc(scn.name)} · ${S.mode === 'guided' ? 'guided' : 'test'}${sim.variant && CAUSE[sim.variant] ? '<br>' + CAUSE[sim.variant] : ''}</p></div></div>
    <div class="stats"><div>Time<b>${fmtT(r.seconds)}</b></div><div>Given<b>${r.infused} mL</b></div></div>
    ${bad.length ? `<h3>To fix</h3><ul class="sc">${bad.map(li).join('')}</ul>` : ''}${good.length ? `<h3>Done right</h3><ul class="sc">${good.map(li).join('')}</ul>` : ''}
    <p class="pol">The order and limits here are for this exercise only. At the bedside, follow your facility's policy.</p>
    <div id="savedNote"></div>
    <div class="db-row"><button type="button" class="sbtn go" id="again">Try again</button><button type="button" class="sbtn" id="next">Next scenario</button><button type="button" class="sbtn" id="all">All scenarios</button></div>`;
  $('debrief').hidden = false; $('debrief').scrollTop = 0;
  $('again').onclick = () => begin(scn.id, S.mode); $('next').onclick = () => begin(next.id, S.mode); $('all').onclick = showStart;
  if (!S.fromScript) setTimeout(() => { const b = $('again'); if (b) b.focus({ preventScroll: true }); }, 50);
  const pol = casePolicy({ mode: S.mode, scripted: S.fromScript });   // scripted runs are neither counted nor saved
  if (pol.track) PF.track('pump_finish', { s: scn.id, v: sim.variant, mode: S.mode, pct: r.pct, pass: r.pass, sec: r.seconds, why: r.reason });
  if (!pol.save) return;
  const note = $('savedNote'), shown = where => { if (S.sim !== sim || !$('savedNote')) return; if (where === 'none') { note.textContent = 'Not saved. This browser is blocking storage.'; return; } if (where === 'account') note.innerHTML = 'Saved to your account. <a href="progress.html">Progress</a>'; else { note.innerHTML = 'Saved on this device. <button type="button" id="fbBtn">Send feedback</button>'; $('fbBtn').onclick = () => PF.openFeedback({ page: 'pumplab', s: scn.id, v: sim.variant, mode: S.mode, pct: r.pct }); } };
  PF.saveAttempt(attemptRow(sim, S.mode)).then(res => shown(res.where)).catch(() => {});
}

// ---------------------------------------------------------------- follow the glow: a player that only clicks what glows
async function follow(spec, o) {
  o = o || {}; const parts = String(spec).split(':'), zz = ms => new Promise(r => setTimeout(r, ms)), steps = [];
  if (!o.resume) begin(parts[0], 'guided', { variant: parts[1], seed: o.seed == null ? 1 : o.seed, fromScript: true });
  if (!S.sim || S.mode !== 'guided') return { spec, stuck: 'unknown scenario' };
  const sim = S.sim, t0 = performance.now(), max = (o.maxSec || 300) * 1000; let idle = 0, clicks = 0;
  const add = s => { const l = steps[steps.length - 1]; if (l && l[0] === s) l[1]++; else steps.push([s, 1]); };
  const list = () => steps.map(s => s[0] + (s[1] > 1 ? ' x' + s[1] : ''));
  while (!sim.over && performance.now() - t0 < max) {
    await zz(o.pace || 80); if (sim.over) break; glow();
    const n = [...document.querySelectorAll('.want')].find(x => x.getClientRects().length && !x.disabled), h = S.hint;
    if (n) { add((n.getAttribute('aria-label') || n.textContent || n.dataset.w).trim().replace(/\s+/g, ' ')); n.click(); idle = 0; if (o.clicks && ++clicks >= o.clicks) { refresh(); return { spec, stopped: clicks, steps: list() }; } continue; }
    if (h && h.wait) { idle = 0; continue; }
    if (++idle > 50) return { spec, stuck: 'nothing glows for: ' + (h ? h.t + ' [' + sim.next(h) + ']' : 'no hint'), steps: list() };
  }
  if (!sim.over) return { spec, stuck: 'timeout at: ' + (S.hint ? S.hint.t : ''), steps: list() };
  const r = sim.score();
  return { spec, variant: sim.variant, pct: r.pct, letter: r.letter, pass: r.pass, reason: r.reason, simSeconds: r.seconds, infused: r.infused, lost: r.items.filter(i => i.got < i.pts).map(i => `${i.label} ${i.got}/${i.pts}`), steps: list() };
}
async function auto(what) {
  const seed0 = DEEP.seed; DEEP.seed = DEEP.v = null;
  const out = $('autoOut'), all = []; out.hidden = false;
  SCENARIOS.forEach(sc => (sc.variants || [null]).forEach(v => all.push(sc.id + (v ? ':' + v : ''))));
  const list = what === 'all' ? all : what.split(','), res = [];
  for (const spec of list) { const r = await follow(spec, { clicks: +Q.get('clicks') || 0, seed: seed0 != null ? seed0 : 1 }); res.push(r); if (r.stopped) { out.hidden = true; return res; } out.textContent = res.map(x => `${x.spec}: ${x.stuck ? 'STUCK ' + x.stuck : `${x.pct}% ${x.letter} ${x.pass ? 'pass' : 'FAIL'} ${x.simSeconds}s ${x.lost.join('; ')}`}`).join('\n'); }
  document.title = 'PUMP AUTO ' + (res.every(x => !x.stuck && x.pass && x.pct === 100) ? 'OK ' : 'BAD ') + res.map(x => `${x.spec}=${x.stuck ? 'stuck' : x.pct}`).join(' ');
  out.dataset.json = JSON.stringify(res);
  return res;
}
window.__pump = { follow, auto, begin, press, state: S, get sim() { return S.sim; }, get audio() { return ac ? ac.state : 'none'; } };

// ---------------------------------------------------------------- wiring
document.addEventListener('pointerdown', e => { if (e.isTrusted) unlockAudio(); });
document.addEventListener('click', e => {
  const t = e.target.closest ? e.target : e.target.parentElement; if (!t) return;
  const sp = t.closest('#speed button'); if (sp) { setSpeed(+sp.dataset.s); glow(); return; }
  const bed = t.closest('.bedrow'); if (bed) { begin(bed.dataset.id, S.mode); return; }
  const md = t.closest('.modesw button'); if (md) { setMode(md.dataset.mode); return; }
  const b = t.closest('[data-w]'); if (!b || b.disabled) return;
  press(b.dataset.w);
});
// A keyboard works the keypad too: digits, the decimal point, Enter and Backspace.
document.addEventListener('keydown', e => {
  if (e.isTrusted && (e.key === 'Enter' || e.key === ' ' || /^[0-9.]$/.test(e.key))) unlockAudio();
  if (e.key === 'Escape' && S.sheet) { press('sheet:close'); return; }
  if (!S.sim || S.sim.over || $('bed').hidden || S.sheet || e.ctrlKey || e.metaKey || e.altKey) return;
  const a = document.activeElement, tag = a && a.tagName, onKeypad = !a || a === document.body || (a.closest && a.closest('.keys, .screen'));
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (/^[0-9]$/.test(e.key)) { press('key:d' + e.key); e.preventDefault(); }
  else if (e.key === '.' || e.key === ',') { press('key:dot'); e.preventDefault(); }
  else if (e.key === 'Backspace') { press('key:clear'); e.preventDefault(); }
  else if (e.key === 'Enter' && onKeypad && S.sim.pump.field && S.sim.pump.buf) { press('key:enter'); e.preventDefault(); }
});
$('quit').onclick = showStart;
$('sound').onclick = () => { S.sound = !S.sound; store.set('pumplab-sound', S.sound ? '1' : '0'); $('sound').setAttribute('aria-pressed', String(S.sound)); if (S.sound) unlockAudio(); else if (ac) ac.suspend(); };
$('sound').setAttribute('aria-pressed', String(S.sound));

drawBeds(); setMode(S.mode);
PF.mountChip($('acct'), { noProgress: false, pitch: 'Scores stay on this device. A free account keeps them everywhere.' });
const SCRIPTED = !!Q.get('auto');                                    // a scripted visit sends no usage events and saves nothing
if (casePolicy({ mode: S.mode, scripted: SCRIPTED }).track) PF.track('pump_open', { s: Q.get('s') || null });
if (Q.get('s') && SCENARIOS.some(s => s.id === Q.get('s'))) begin(Q.get('s'), S.mode, { fromScript: SCRIPTED }); else showStart();
requestAnimationFrame(ts => { S.last = ts; requestAnimationFrame(frame); });
if (Q.get('auto')) setTimeout(() => auto(Q.get('auto')), 300);
