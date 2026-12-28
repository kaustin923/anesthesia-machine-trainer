// Code Lab page: draws the monitor-defibrillator, the patient and the team from the engine, runs the guide glow, grades and saves.
import * as PF from './platform.js';
import { CodeSim, SCENARIOS, DRUGS, TREATS, NUM, casePolicy, glossFor } from './codelab-engine.js';

const $ = id => document.getElementById(id);
const Q = new URLSearchParams(location.search);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtT = s => { s = Math.max(0, Math.floor(s || 0)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
const mmss = s => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const store = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } } };
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const DEEP = { v: Q.get('v'), seed: Q.has('seed') ? +Q.get('seed') : null };   // from a shared link: used for the first case only
const S = { sim: null, scn: null, mode: Q.get('mode') === 'exam' ? 'exam' : 'guided', speed: 1, turbo: clamp(+Q.get('turbo') || 1, 1, 16), sheet: null, clue: '', hint: null, sound: store.get('codelab-sound', '1') === '1', accum: 0, last: 0, uiT: 0, sayI: 0, finds: ['', ''], done: true, fromScript: false, wantKey: '', wasFast: false, attn: 0, heldClick: false, shockN: 0, chime: 0, zapT: 0, logN: -1, paneN: -1, finArm: 0, seen: {}, gTxt: null, gCur: null };
const STEP = 0.005;
const WHAT = { bleed: 'Cause: bleeding into the belly.', tension: 'Cause: air trapped around the lung.', svt: 'Rhythm: fast narrow SVT, low pressure.', vt: 'Rhythm: VT with a pulse, low pressure.', stable: 'Rhythm: SVT, stable.', block: 'Rhythm: complete heart block.', sinus: 'Rhythm: slow sinus rhythm.', shiver: 'It was shivering, not VF.', loose: 'It was a loose electrode.', real: 'It was real VF.' };

// ---------------------------------------------------------------- call board
// In Test the board, the title bar and the tab title show "Case n" and how the patient presents: never the scenario name or its teaching line.
const TITLE = document.title;
const caseNo = scn => 'Case ' + (SCENARIOS.indexOf(scn) + 1);
const shownName = scn => (S.mode === 'exam' ? caseNo(scn) : scn.name);
function drawCases() {
  const test = S.mode === 'exam';
  $('cases').innerHTML = SCENARIOS.map((sc, i) => `<li><button type="button" class="bedrow" data-id="${sc.id}"><span class="tag">CASE<b>${i + 1}</b></span><span><span class="nm">${esc(test ? caseNo(sc) : sc.name)}</span><span class="ln">${esc(test ? sc.patient.why : sc.line)}</span></span><span class="best" data-best="${sc.id}"></span></button></li>`).join('');
}
function drawBests() {
  PF.listAttempts().then(({ rows }) => {
    SCENARIOS.forEach(sc => {
      const mine = rows.filter(r => r.patient === 'code:' + sc.id), cell = document.querySelector(`[data-best="${sc.id}"]`); if (!cell) return;
      if (!mine.length) { cell.textContent = ''; return; }
      const best = mine.reduce((a, r) => (r.pct > a.pct ? r : a), mine[0]);
      cell.className = 'best' + (best.passed ? '' : ' no'); cell.innerHTML = `<b>${best.pct}%</b>best`;
    });
  }).catch(() => {});
}
function setMode(m) {
  const was = S.mode; S.mode = m === 'exam' ? 'exam' : 'guided';
  if (was !== S.mode || !$('cases').children.length) { drawCases(); if (!$('start').hidden) drawBests(); }
  document.querySelectorAll('.modesw button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === S.mode)));
  $('modeLine').textContent = S.mode === 'guided' ? 'Pick a case. Follow the glow.' : 'Pick a case. No guide: read the screen and the patient.';
}
function setUrl(id) {
  try { const u = new URL(location.href); if (id) { u.searchParams.set('s', id); u.searchParams.set('mode', S.mode); } else { u.searchParams.delete('s'); u.searchParams.delete('mode'); } ['v', 'seed', 'auto', 'clicks'].forEach(k => u.searchParams.delete(k)); history.replaceState(null, '', u); } catch (e) { /* file: or sandboxed */ }
}
function showStart() {
  S.sim = null; S.done = true; closeSheet(); stopTones(); $('debrief').hidden = true; $('bed').hidden = true; $('start').hidden = false;
  document.title = TITLE; setMode(S.mode); setUrl(null); drawBests(); window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- a case
function begin(id, mode, opts) {
  opts = opts || {};
  const scn = SCENARIOS.find(s => s.id === id); if (!scn) return showStart();
  closeSheet(); stopTones(); $('debrief').hidden = true; setMode(mode || S.mode);
  S.scn = scn; S.fromScript = !!opts.fromScript;
  const pol = casePolicy({ mode: S.mode, scripted: S.fromScript, v: opts.variant || DEEP.v, seed: opts.seed != null ? opts.seed : DEEP.seed });
  S.sim = new CodeSim(id, { seed: pol.seed != null ? pol.seed : Math.floor(Math.random() * 2147483647), variant: pol.variant, guided: S.mode === 'guided' }); DEEP.v = DEEP.seed = null;
  S.accum = 0; S.sayI = 0; S.finds = ['', '']; S.done = false; S.wantKey = ''; S.wasFast = false; S.attn = S.sim.attn; S.shockN = 0; S.chime = 0; S.logN = -1; S.paneN = -1; S.finArm = 0; S.seen = {}; S.gTxt = null; S.gCur = null; hideTip(); S.alarmId = ''; S.nextBeep = 0; S.nextTick = 0; S.nextWarn = 0; S.wasCharging = false;
  setSpeed(1); resetWaves();
  const p = S.sim.pt;
  $('caseName').innerHTML = `<span>${esc(shownName(scn))}</span><small>${S.mode === 'guided' ? 'Guided' : 'Test'}</small>`;
  if (!/^CODE AUTO/.test(document.title)) document.title = `${shownName(scn)} · ${TITLE}`;
  $('card').textContent = `${p.age} ${p.sex}`; S.finds = [p.why, ''];
  drawFindings(); $('start').hidden = true; $('bed').hidden = false; $('autoOut').hidden = !Q.has('auto');
  setUrl(id); window.scrollTo(0, 0);
  if (pol.track) PF.track('code_start', { s: id, mode: S.mode });
  refresh();
}
function setSpeed(n) { S.speed = n; document.querySelectorAll('#speed button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.s === n))); }

// ---------------------------------------------------------------- traces: ECG, pulse wave, CO2
const W = { cols: 600, sweep: 6, col: -1, has: null, lo: null, hi: null, mark: null, off: null };
function resetWaves() {
  const n = W.cols; W.col = -1; W.has = new Uint8Array(n); W.mark = new Uint8Array(n); W.off = new Uint8Array(n);
  W.lo = [0, 1, 2].map(() => new Float32Array(n)); W.hi = [0, 1, 2].map(() => new Float32Array(n));
}
resetWaves();
function record(sim) {
  const n = W.cols, c = Math.floor((sim.t % W.sweep) / W.sweep * n) % n, w = sim.w, v = [w.ecg, w.pleth, w.co2];
  if (c !== W.col) {
    let k = W.col;
    if (k >= 0) { let m = (c - k + n) % n; while (m-- > 1) { k = (k + 1) % n; for (let i = 0; i < 3; i++) W.lo[i][k] = W.hi[i][k] = v[i]; W.has[k] = 1; W.mark[k] = 0; W.off[k] = w.off ? 1 : 0; } }   // never leave a stripe when frames are slow
    for (let i = 0; i < 3; i++) W.lo[i][c] = W.hi[i][c] = v[i];
    W.has[c] = 1; W.mark[c] = 0; W.off[c] = w.off ? 1 : 0; W.col = c;
  } else for (let i = 0; i < 3; i++) { if (v[i] < W.lo[i][c]) W.lo[i][c] = v[i]; if (v[i] > W.hi[i][c]) W.hi[i][c] = v[i]; }
  if (w.mark) W.mark[c] = 1;
}
const cv = $('waves'), cx = cv.getContext('2d');
function sizeCanvas() {
  const d = Math.min(3, window.devicePixelRatio || 1), cw = cv.clientWidth, w = Math.round(cw * d), h = Math.round(cv.clientHeight * d);
  if (w && h && (cv.width !== w || cv.height !== h)) { cv.width = w; cv.height = h; }
  const sweep = clamp(Math.round(cw / 52), 4, 12); if (sweep !== W.sweep) { W.sweep = sweep; W.cols = sweep * 100; resetWaves(); }
  return d;
}
function drawWaves() {
  const sim = S.sim; if (!sim || !cv.clientWidth) return;
  const d = sizeCanvas(), Wd = cv.width, H = cv.height, n = W.cols, font = '"Barlow Semi Condensed", system-ui, sans-serif', dev = sim.dev;
  cx.clearRect(0, 0, Wd, H); if (dev.mode === 'off') return;
  const lead = dev.lead === 'pads' ? 'PADS' : dev.lead, GAP = Math.round(n * 0.022), L = 3 * d;
  const T = [
    { n: lead, u: 'x1', c: '#57e389', y0: 0, h: H * 0.54, lo: -1.15, hi: 1.95, dash: true },
    { n: 'Pleth', u: '', c: '#4fd0f6', y0: H * 0.54, h: H * 0.22, lo: -0.12, hi: 1.3 },
    { n: 'CO2', u: sim.w.co2on ? '' : 'no breaths', c: '#f6c94f', y0: H * 0.76, h: H * 0.24, lo: -3, hi: 58, fill: 'rgba(246,201,79,.14)' },
  ];
  const x = c => L + c / (n - 1) * (Wd - L - 2 * d);
  T.forEach((t, i) => {
    const pad = 4 * d, top = t.y0 + pad + (i ? 8 * d : 4 * d), bot = t.y0 + t.h - pad, y = v => bot - (clamp(v, t.lo, t.hi) - t.lo) / (t.hi - t.lo) * (bot - top);
    if (i) { cx.strokeStyle = '#161e24'; cx.lineWidth = d; cx.beginPath(); cx.moveTo(0, t.y0); cx.lineTo(Wd, t.y0); cx.stroke(); }
    const lo = W.lo[i], hi = W.hi[i]; let seg = [], prev = null; const segs = [seg], offs = [];
    for (let c = 0; c < n; c++) {
      const ahead = (c - W.col + n) % n, blank = !W.has[c] || (ahead > 0 && ahead <= GAP);
      if (blank || (t.dash && W.off[c])) { if (seg.length) { seg = []; segs.push(seg); } prev = null; if (!blank) offs.push(c); continue; }
      const a = y(lo[c]), b = y(hi[c]), X = x(c);
      if (prev == null || Math.abs(prev - a) <= Math.abs(prev - b)) { seg.push(X, a); if (b !== a) seg.push(X, b); prev = b; } else { seg.push(X, b); seg.push(X, a); prev = a; }
    }
    if (offs.length) {   // no signal from this lead: a dashed line, as a monitor shows it
      cx.strokeStyle = 'rgba(87,227,137,.5)'; cx.lineWidth = 1.4 * d; cx.setLineDash([7 * d, 6 * d]); cx.beginPath(); let run = null;
      offs.forEach((c, k) => { if (run == null) { cx.moveTo(x(c), y(0)); run = c; } if (k === offs.length - 1 || offs[k + 1] !== c + 1) { cx.lineTo(x(c), y(0)); run = null; } });
      cx.stroke(); cx.setLineDash([]);
    }
    segs.forEach(p => {
      if (p.length < 4) return;
      if (t.fill) { cx.beginPath(); cx.moveTo(p[0], y(0)); for (let k = 0; k < p.length; k += 2) cx.lineTo(p[k], p[k + 1]); cx.lineTo(p[p.length - 2], y(0)); cx.closePath(); cx.fillStyle = t.fill; cx.fill(); }
      cx.beginPath(); cx.moveTo(p[0], p[1]); for (let k = 2; k < p.length; k += 2) cx.lineTo(p[k], p[k + 1]);
      cx.strokeStyle = t.c; cx.lineWidth = (i ? 1.6 : 1.8) * d; cx.lineJoin = 'round'; cx.stroke();
    });
    if (i === 0) {   // sync markers sit above each R wave the device has found
      cx.fillStyle = '#ffffff';
      for (let c = 0; c < n; c++) if (W.mark[c] && W.has[c]) { const ahead = (c - W.col + n) % n; if (ahead > 0 && ahead <= GAP) continue; const X = x(c), Y = t.y0 + 5 * d; if (X < L + 64 * d) continue; cx.beginPath(); cx.moveTo(X - 4 * d, Y); cx.lineTo(X + 4 * d, Y); cx.lineTo(X, Y + 7 * d); cx.closePath(); cx.fill(); }
    }
    cx.textBaseline = 'middle'; cx.textAlign = 'left'; cx.fillStyle = t.c; cx.font = `600 ${12 * d}px ${font}`; cx.fillText(t.n, L + 3 * d, t.y0 + 9 * d);
    if (t.u) { const nw = cx.measureText(t.n).width; cx.fillStyle = '#62737f'; cx.font = `${10 * d}px ${font}`; cx.fillText(t.u, L + 8 * d + nw, t.y0 + 9.5 * d); }
    if (W.col >= 0 && W.has[W.col] && !(t.dash && W.off[W.col])) { cx.fillStyle = t.c; cx.beginPath(); cx.arc(x(W.col), y((lo[W.col] + hi[W.col]) / 2), 2.2 * d, 0, 6.3); cx.fill(); }
  });
}

// ---------------------------------------------------------------- sound
let ac = null, whine = null;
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
function stopTones() { if (whine) { try { whine.o.stop(); } catch (e) { /* already stopped */ } whine = null; } }
function chargeWhine(sec) {   // the capacitor filling: a rising whine for as long as the charge takes
  stopTones(); if (!audible()) return;
  const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime; sec = clamp(sec, 0.3, 8);
  o.type = 'sawtooth'; o.frequency.setValueAtTime(420, t); o.frequency.exponentialRampToValueAtTime(2300, t + sec);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.022, t + 0.05); g.gain.setValueAtTime(0.022, t + sec - 0.03); g.gain.linearRampToValueAtTime(0, t + sec);
  o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + sec + 0.05); whine = { o };
}
function thump() {
  if (!audible()) return; const t = ac.currentTime + 0.01, o = ac.createOscillator(), g = ac.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.22);
  g.gain.setValueAtTime(0.32, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3); o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + 0.32);
  tone(t, 2400, 0.03, 0.05, 'square');
}
// Everything the device and the team make a noise about, decided once a frame from the engine state.
function sounds(sim, rate, beat) {
  if (!audible() || sim.over || sim.held) return;
  const now = ac.currentTime, d = sim.dev, on = d.mode !== 'off', live = rate <= 1.01;
  if (d.charging && !S.wasCharging) chargeWhine((d.chargeEnd - sim.t) / Math.max(1, rate));
  if (!d.charging && S.wasCharging && !d.charged) stopTones();
  S.wasCharging = d.charging;
  if (d.charged) { if (now >= S.nextWarn) { S.nextWarn = now + 0.36; tone(now + 0.01, 1480, 0.13, 0.06, 'square'); tone(now + 0.17, 1180, 0.13, 0.06, 'square'); } return; }
  if (sim.chime !== S.chime) { S.chime = sim.chime; [0, 0.16, 0.32].forEach((dl, i) => tone(now + 0.02 + dl, [784, 988, 1175][i], 0.14, 0.06, 'sine')); }
  if (live && sim.cpr && d.metro && on && now >= S.nextTick) { S.nextTick = now + 60 / NUM.metronome; tone(now + 0.01, 1900, 0.022, 0.05, 'square'); }
  if (live && beat && on && sim.srcOk && !sim.cpr && !sim.artNow) tone(now + 0.005, 880, 0.045, 0.035, 'sine');
  const al = sim.alarm;
  if (al && al.pri === 'high' && now >= S.nextBeep) { S.nextBeep = now + 2.6; [0, 0.17, 0.34].forEach(dl => tone(now + 0.03 + dl, 932, 0.11, 0.05)); }
}

// ---------------------------------------------------------------- what the learner does
function finding(text) { if (!text) return; S.finds = [text, S.finds[0]]; drawFindings(true); }
function drawFindings(fresh) { const p = $('finding').children; p[0].textContent = S.finds[0]; p[1].textContent = S.finds[1]; if (fresh) { p[0].classList.remove('new'); void p[0].offsetWidth; p[0].classList.add('new'); } }
function press(w) {
  const sim = S.sim; if (!sim || sim.over || !w) return;
  const i = w.indexOf(':'), kind = i < 0 ? w : w.slice(0, i), k = i < 0 ? '' : w.slice(i + 1); let r = null;
  if (kind === 'mode') r = sim.act('mode', k);
  else if (kind === 'dev') r = k === 'eup' ? sim.act('energy', 1) : k === 'edn' ? sim.act('energy', -1) : sim.act(k);
  else if (kind === 'pace') r = k === 'rup' ? sim.act('prate', 1) : k === 'rdn' ? sim.act('prate', -1) : k === 'mup' ? sim.act('pma', 1) : k === 'mdn' ? sim.act('pma', -1) : sim.act('pace');
  else if (kind === 'pt' || kind === 'team') r = sim.act(k);
  else if (kind === 'act') {
    if (k === 'finish') {
      // Finish sits next to Log. When the case is not at a point where it can end well, the first tap only asks.
      if (!sim.finishable() && !(S.finArm && performance.now() - S.finArm < 6000)) { S.finArm = performance.now(); finding('End the case now? Tap Finish again.'); refresh(); return; }
      r = sim.act('finish');
    }
    else if (k === 'causes') { r = sim.act('causes'); S.clue = r ? r.text : ''; openSheet('causes'); }
    else openSheet(k);
  }
  else if (kind === 'drug') { r = sim.act('drug', k); closeSheet(); }
  else if (kind === 'treat') { r = sim.act('treat', k); closeSheet(); }
  else if (kind === 'sheet') closeSheet();
  if (r && r.text) finding(r.text);
  if (audible() && (kind === 'mode' || kind === 'dev' || kind === 'pace')) tone(ac.currentTime + 0.005, r && r.ok ? 1320 : 300, 0.03, 0.035, 'square');
  refresh();
}

// ---------------------------------------------------------------- sheets: drugs, causes, the code log
function closeSheet() { const had = !!S.sheet, inside = $('sheet').contains(document.activeElement); S.sheet = null; $('sheet').hidden = true; $('sheet').innerHTML = ''; if (had && inside && S.opener && S.opener.isConnected) S.opener.focus({ preventScroll: true }); S.opener = null; }
function openSheet(type) { S.sheet = type; S.logN = -1; drawSheet(); }
function logRows(sim) { return sim.events.slice().reverse().map(e => `<li${/^Shock/.test(e.text) ? ' class="big"' : ''}><time>${fmtT(e.t)}</time><span>${esc(e.text)}</span></li>`).join('') || '<li><time></time><span>Nothing logged yet.</span></li>'; }
function drawSheet() {
  const sh = S.sheet, el = $('sheet'), sim = S.sim; if (!sh || !sim) return closeSheet();
  const foot = '<div class="sh-row"><button type="button" class="sbtn" data-w="sheet:close">Close</button></div>'; let h = '';
  if (sh === 'drugs') h = `<div class="sh-h"><h2 id="shTitle">Give a drug</h2><small>IV in place</small></div><div class="opts two">${DRUGS.map(d => `<button type="button" class="opt" data-w="drug:${d.id}"><b>${esc(d.name)}</b>${esc(d.dose)}</button>`).join('')}</div>${foot}`;
  else if (sh === 'causes') h = `<div class="sh-h"><h2 id="shTitle">Causes you can reverse</h2></div><p class="sh-p">${esc(S.clue)}</p><div class="opts">${TREATS.map(t => `<button type="button" class="opt row" data-w="treat:${t.id}">${esc(t.label)}</button>`).join('')}</div>${foot}`;
  else h = `<div class="sh-h"><h2 id="shTitle">Code log</h2><small>${fmtT(sim.t)}</small></div><ol class="loglist" id="logList">${logRows(sim)}</ol>${foot}`;
  const act = document.activeElement; if (!el.contains(act) && act && act !== document.body) S.opener = act;
  el.innerHTML = h; el.hidden = false; S.logN = sim.events.length;
  if (!S.fromScript) el.focus({ preventScroll: true });
}

// ---------------------------------------------------------------- guide glow
function glow() {
  const sim = S.sim, h = sim && S.mode === 'guided' && !sim.over ? sim.hint() : null; S.hint = h;
  const g = $('guide'), txt = sim ? (S.mode === 'guided' ? (h ? h.t : '') : sim.task()) : '';
  if ($('guideText').textContent !== txt) $('guideText').textContent = txt;
  if (txt !== S.gTxt) {   // a few plain words for a term the first time the guide uses it; it stays while that line is up
    if (S.gCur) S.seen[S.gCur.k] = 1;
    S.gTxt = txt; S.gCur = S.mode === 'guided' ? glossFor(txt, S.seen) : null;
    const gl = $('guideGloss'); gl.textContent = S.gCur ? S.gCur.t : ''; gl.hidden = !S.gCur;
  }
  g.className = (S.mode === 'exam' ? 'task' : h && (h.wait || !h.want) ? 'wait' : '') + (S.gCur ? ' gl' : '');
  const want = [], sh = S.sheet, q = w => document.querySelector(`[data-w="${w}"]`);
  if (h && h.want) {
    const i = h.want.indexOf(':'), kind = i < 0 ? h.want : h.want.slice(0, i), d = sim.dev, P = sim.pacer;
    if (sh) want.push(q((kind === 'drug' && sh === 'drugs') || (kind === 'treat' && sh === 'causes') ? h.want : 'sheet:close'));
    else if (kind === 'drug') want.push(q('act:drugs'));
    else if (kind === 'treat') want.push(q('act:causes'));
    else if (kind === 'speed') { if (S.speed < 4) want.push(q('speed')); }
    else if (h.want === 'dev:energy') want.push(q(d.energy < h.val ? 'dev:eup' : 'dev:edn'));
    else if (h.want === 'pace:rate') want.push(q(P.rate < h.val ? 'pace:rup' : 'pace:rdn'));
    else if (h.want === 'pace:ma') want.push(q(P.ma < h.val ? 'pace:mup' : 'pace:mdn'));
    else want.push(q(h.want));
  } else if (h && sh) want.push(q('sheet:close'));
  document.querySelectorAll('.want').forEach(n => { if (!want.includes(n)) n.classList.remove('want'); });
  want.forEach(n => { if (n) n.classList.add('want'); });
  const key = (h ? h.want || '' : '') + '|' + (sh || '');
  if (key !== S.wantKey) { S.wantKey = key; const n = want[0]; if (n && !sh && !S.fromScript) { const r = n.getBoundingClientRect(); if (r.top < 96 || r.bottom > innerHeight - 8) n.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' }); } }
}

// ---------------------------------------------------------------- screen refresh (5 times a second)
const put = (el, v) => { v = String(v); if (el && el.textContent !== v) el.textContent = v; };
const cell = (id, label, val, unit, cls) => { const n = $(id); put(n.children[0], label); put(n.children[1], val); put(n.children[2], unit || ''); const c = 'sv' + (cls ? ' ' + cls : ''); if (n.className !== c) n.className = c; };
function refresh() {
  const sim = S.sim; if (!sim) return;
  const d = sim.dev, P = sim.pacer, on = d.mode !== 'off', al = sim.alarm, hr = sim.hrShown, perf = !sim.pulseless, q = w => document.querySelector(`[data-w="${w}"]`);
  put($('clock'), fmtT(sim.t));
  const held = !!sim.held && !sim.over; if ($('paused').hidden === held) $('paused').hidden = !held; $('clock').classList.toggle('held', held);
  // screen
  $('screen').classList.toggle('off', !on);
  put($('modeTag'), d.mode === 'defib' ? 'Defib' : d.mode === 'pacer' ? 'Pacer' : 'Monitor'); put($('leadTag'), d.lead === 'pads' ? 'Pads' : 'Lead ' + d.lead);
  const bar = $('statusbar'), bc = al ? al.pri : ''; if (bar.className !== bc) bar.className = bc;
  put($('alarmText'), al ? al.text : sim.cpr ? 'CPR in progress' : ''); put($('alarmLive'), al && (al.pri === 'high' || al.pri === 'charged') ? al.text : '');
  const lamp = on && al && (al.pri === 'high' || al.pri === 'charged') ? al.pri : on && d.charging ? 'med' : ''; if ($('lamp').className !== lamp) $('lamp').className = lamp;
  put($('vHr'), !on || hr == null ? '--' : hr);
  put($('vSp'), on && perf && !sim.cpr ? Math.round(sim.spo2) : '--');
  put($('vEt'), on && sim.w.co2on ? Math.round(sim.et) : '--');
  put($('vBp'), on && perf && !sim.cpr && sim.sbp > 30 ? Math.round(sim.sbp) + '/' + Math.round(sim.dbp) : '--/--');   // a cuff cannot read through compressions
  document.querySelector('.nv.hr').classList.toggle('bad', !!al && al.pri === 'high');
  // settings strip
  if (d.mode === 'pacer') {
    cell('c1', 'Rate', P.rate, '/min'); cell('c2', 'Out', P.ma, 'mA', P.on ? 'warn' : ''); cell('c3', '', P.on ? 'PACING' : 'STANDBY', '', 'word ' + (P.on ? 'on' : 'dim'));
  } else {
    cell('c1', d.charged ? 'Charged' : d.charging ? 'Charging' : 'Energy', d.energy, 'J', d.charged ? 'arm' : d.charging ? 'flash' : d.mode === 'defib' ? '' : 'dim');
    cell('c2', '', 'SYNC', '', 'word ' + (d.sync ? 'on' : 'dim')); cell('c3', 'Shocks', sim.shocks.length + (sim.fx.pre || 0), '');
  }
  const ct = sim.cyc.t, run = sim.code && (sim.cpr || ct > 0);
  cell('c4', 'CPR', run ? mmss(ct) : '-:--', '', !run ? 'dim' : sim.cpr ? (ct >= NUM.cycleSec ? 'flash' : 'on') : 'warn');
  // keys
  const lit = (w, onn, cls) => { const b = q(w); if (b) b.classList.toggle(cls || 'lit', !!onn); };
  ['off', 'monitor', 'defib', 'pacer'].forEach(m => { lit('mode:' + m, d.mode === m); q('mode:' + m).setAttribute('aria-pressed', String(d.mode === m)); });
  lit('dev:sync', d.sync); lit('dev:metro', d.metro && on); lit('dev:charge', d.charging, 'busy'); lit('dev:shock', d.charged, 'armed'); lit('pace:start', P.on);
  put(q('pace:start').lastElementChild, P.on ? 'Stop pacing' : 'Start pacing');
  const dfb = $('defib'); dfb.classList.toggle('pacer', d.mode === 'pacer'); dfb.classList.toggle('armed', d.charged);
  // patient and team
  const fig = $('figure'), cl = { pads: sim.padsOn, leads: sim.leadsOn, cpr: sim.cpr, vent: sim.vent, awake: sim.conscious && !sim.sedated && perf, arrest: sim.skin === 'grey', back: sim.skin === 'back', shiver: sim.art === 'shiver' };   // colour follows what the team has confirmed, not the instant the heart restarts
  for (const k in cl) fig.classList.toggle(k, !!cl[k]);
  const press2 = (w, v) => q(w).setAttribute('aria-pressed', String(!!v));
  press2('pt:pads', sim.padsOn); press2('pt:leads', sim.leadsOn); press2('team:cpr', sim.cpr); press2('team:vent', sim.vent); press2('team:clear', sim.clear); press2('team:help', sim.help);
  put(q('team:cpr').lastElementChild, sim.cpr ? 'Stop' : 'Compress');
  const arm = S.finArm && performance.now() - S.finArm < 6000; put(q('act:finish').lastElementChild, arm ? 'Tap again to end' : 'Finish'); q('act:finish').classList.toggle('ask', !!arm);
  const chips = [];
  if (d.charged) chips.push(sim.handsOff ? '<span class="ok">All clear</span>' : '<span class="bad">Hands on patient</span>'); else if (sim.handsOff) chips.push('<span class="ok">All clear</span>');
  if (sim.cpr) chips.push(`<span class="go">Compressing ${NUM.metronome}/min</span>`);
  if (sim.vent) chips.push('<span class="air">Bag-mask</span>');
  if (sim.busy) chips.push('<span class="busy">Pulse check</span>');
  if (sim.pacing) chips.push(`<span class="busy">Pacing ${P.ma} mA</span>`);
  const ch = chips.join(''); if ($('chips').innerHTML !== ch) $('chips').innerHTML = ch;
  const pt = $('patient'); pt.classList.toggle('danger', d.charged && !sim.handsOff); pt.classList.toggle('safe', d.charged && sim.handsOff);
  // what the team reports a moment later (pulse checks, drug effects)
  for (; S.sayI < sim.says.length; S.sayI++) finding(sim.says[S.sayI].text);
  if (sim.shocks.length !== S.shockN) { S.shockN = sim.shocks.length; thump(); if (!calm()) { fig.classList.remove('zap'); void fig.offsetWidth; fig.classList.add('zap'); } }
  if (S.sheet === 'log' && sim.events.length !== S.logN) { S.logN = sim.events.length; const l = $('logList'); if (l) l.innerHTML = logRows(sim); }
  if (sim.events.length !== S.paneN) { S.paneN = sim.events.length; $('logPaneList').innerHTML = logRows(sim); }   // the same log, kept open beside the patient on a wide screen
  glow();
  if (sim.over && !S.done) finishCase();
}

// ---------------------------------------------------------------- main loop
function frame(ts, fromTimer) {
  const sim = S.sim, dt = Math.min(0.25, Math.max(0, (ts - S.last) / 1000)); S.last = ts;   // a slow frame still counts in full; a long sleep does not
  if (sim && !sim.over) {
    // the clock: fast-forward is for waiting; when there is something to do it drops back to real time
    const h = S.mode === 'guided' ? sim.hint() : null, fast = !!h && h.want === 'speed';
    if (sim.attn !== S.attn) { S.attn = sim.attn; if (S.speed !== 1 && !fast) setSpeed(1); }
    if (S.wasFast && !fast && S.speed !== 1) setSpeed(1);
    S.wasFast = fast;
    const rate = S.speed * (S.fromScript && !fast ? 1 : S.turbo);
    S.accum = Math.min(S.accum + dt * rate, Math.max(0.6 * S.turbo, 0.3 * rate));
    let n = Math.floor(S.accum / STEP), beat = false; S.accum -= n * STEP;
    while (n-- > 0 && !sim.over) { sim.step(STEP); if (sim.held) { S.accum = 0; break; } record(sim); if (sim.w.beat) beat = true; if (sim.attn !== S.attn && S.fromScript) { S.accum = 0; break; } }
    drawWaves(); sounds(sim, rate, beat);
    if (ts - S.uiT > 190 || sim.over) { S.uiT = ts; refresh(); }
  } else if (sim && !S.done) refresh();
  if (!fromTimer) requestAnimationFrame(frame);
}
// If the browser stops painting while the page is still on show, keep the patient's clock running.
setInterval(() => { const now = performance.now(); if (!document.hidden && now - S.last > 150) frame(now, true); }, 80);

// ---------------------------------------------------------------- debrief
function finishCase() {
  S.done = true; closeSheet(); stopTones(); document.querySelectorAll('.want').forEach(n => n.classList.remove('want'));
  const sim = S.sim, scn = S.scn, r = sim.score(), idx = SCENARIOS.indexOf(scn), next = SCENARIOS[(idx + 1) % SCENARIOS.length];
  const head = r.reason === 'died' ? 'Patient lost' : r.reason === 'time' && !r.pass ? 'Out of time' : r.pass ? 'Pass' : 'Not yet';
  const li = i => `<li class="${i.got >= i.pts ? 'ok' : i.got > 0 ? 'part' : 'miss'}${i.crit && i.got < i.pts * 0.5 ? ' crit' : ''}"><span class="mk"></span><div><b>${esc(i.label)}</b><small>${esc(i.note)}</small></div><span class="pt">${i.got}/${i.pts}</span></li>`;
  const good = r.items.filter(i => i.got >= i.pts), bad = r.items.filter(i => i.got < i.pts);
  $('debriefCard').innerHTML = `<div class="grade ${r.pass ? 'pass' : 'fail'}"><div class="g">${r.letter}</div><div><h2 id="dbTitle">${head} · ${r.pct}%</h2><p>${esc(scn.name)} · ${S.mode === 'guided' ? 'guided' : 'test'}${sim.variant && WHAT[sim.variant] ? '<br>' + WHAT[sim.variant] : ''}${r.capped ? '<br><b class="capn">' + esc(r.capped) + '</b>' : ''}</p></div></div>
    <div class="stats"><div>Time<b>${fmtT(r.seconds)}</b></div><div>Shocks<b>${r.shocks}</b></div>${r.ccf != null ? `<div>Hands on<b>${r.ccf}%</b></div>` : `<div>Lowest SpO2<b>${r.minSpo2}%</b></div>`}</div>
    ${bad.length ? `<h3>To fix</h3><ul class="sc">${bad.map(li).join('')}</ul>` : ''}${good.length ? `<h3>Done right</h3><ul class="sc">${good.map(li).join('')}</ul>` : ''}
    ${r.notes.length ? `<h3>Worth knowing</h3><ul class="notes">${r.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
    <div id="savedNote"></div>
    <div class="db-row"><button type="button" class="sbtn go" id="again">Try again</button><button type="button" class="sbtn" id="next">Next scenario</button><button type="button" class="sbtn" id="all">All scenarios</button></div>`;
  $('debrief').hidden = false; $('debrief').scrollTop = 0;
  $('again').onclick = () => begin(scn.id, S.mode); $('next').onclick = () => begin(next.id, S.mode); $('all').onclick = showStart;
  if (!S.fromScript) setTimeout(() => { const b = $('again'); if (b) b.focus({ preventScroll: true }); }, 50);
  const pol = casePolicy({ mode: S.mode, scripted: S.fromScript });
  if (pol.track) PF.track('code_finish', { s: scn.id, v: sim.variant, mode: S.mode, pct: r.pct, pass: r.pass, sec: r.seconds, why: r.reason });
  if (!pol.save) return;
  const note = $('savedNote'), shown = where => { if (S.sim !== sim || !$('savedNote')) return; if (where === 'none') { note.textContent = 'Not saved. This browser is blocking storage.'; return; } if (where === 'account') note.innerHTML = 'Saved to your account. <a href="progress.html">Progress</a>'; else { note.innerHTML = 'Saved on this device. <button type="button" id="fbBtn">Send feedback</button>'; $('fbBtn').onclick = () => PF.openFeedback({ page: 'codelab', s: scn.id, v: sim.variant, mode: S.mode, pct: r.pct }); } };
  PF.saveAttempt({ patient: 'code:' + scn.id, mode: S.mode, comp: sim.variant || null, pct: r.pct, letter: r.letter, passed: r.pass, case_seconds: r.seconds, min_spo2: r.minSpo2, items: r.items }).then(res => shown(res.where)).catch(() => {});
}

// ---------------------------------------------------------------- follow the glow: a player that only clicks what glows
async function follow(spec, o) {
  o = o || {}; const parts = String(spec).split(':'), zz = ms => new Promise(r => setTimeout(r, ms)), steps = [];
  if (!o.resume) begin(parts[0], 'guided', { variant: parts[1], seed: o.seed == null ? 1 : o.seed, fromScript: true });
  if (!S.sim) return { spec, stuck: 'unknown scenario' };
  const sim = S.sim, t0 = performance.now(), max = (o.maxSec || 420) * 1000; let idle = 0, clicks = 0;
  const add = s => { const l = steps[steps.length - 1]; if (l && l[0] === s) l[1]++; else steps.push([s, 1]); };
  const list = () => steps.map(s => s[0] + (s[1] > 1 ? ' x' + s[1] : ''));
  while (!sim.over && performance.now() - t0 < max) {
    await zz(o.pace || 80); if (sim.over) break; glow();
    const n = [...document.querySelectorAll('.want')].find(x => x.getClientRects().length && !x.disabled), h = S.hint;
    if (n) { add((n.getAttribute('aria-label') || n.textContent || n.dataset.w).trim().replace(/\s+/g, ' ')); n.click(); idle = 0; if (o.clicks && ++clicks >= o.clicks) { refresh(); return { spec, stopped: clicks, steps: list() }; } continue; }
    if (h && h.wait) { idle = 0; continue; }
    if (++idle > 50) return { spec, stuck: 'nothing glows for: ' + (h ? h.t + ' [' + h.want + ']' : 'no hint'), steps: list() };
  }
  if (!sim.over) return { spec, stuck: 'timeout at: ' + (S.hint ? S.hint.t : ''), steps: list() };
  const r = sim.score();
  return { spec, variant: sim.variant, pct: r.pct, letter: r.letter, pass: r.pass, reason: r.reason, simSeconds: r.seconds, minSpo2: r.minSpo2, ccf: r.ccf, lost: r.items.filter(i => i.got < i.pts).map(i => `${i.label} ${i.got}/${i.pts}`), steps: list() };
}
async function auto(what) {
  const seed0 = DEEP.seed; DEEP.seed = DEEP.v = null;
  const out = $('autoOut'), all = []; out.hidden = false;
  SCENARIOS.forEach(sc => (sc.variants || [null]).forEach(v => all.push(sc.id + (v ? ':' + v : ''))));
  const list = what === 'all' ? all : what.split(','), res = [];
  for (const spec of list) { const r = await follow(spec, { clicks: +Q.get('clicks') || 0, seed: seed0 != null ? seed0 : 1 }); res.push(r); if (r.stopped) { out.hidden = true; return res; } out.textContent = res.map(x => `${x.spec}: ${x.stuck ? 'STUCK ' + x.stuck : `${x.pct}% ${x.letter} ${x.pass ? 'pass' : 'FAIL'} ${x.simSeconds}s ${x.lost.join('; ')}`}`).join('\n'); }
  document.title = 'CODE AUTO ' + (res.every(x => !x.stuck && x.pass && x.pct === 100) ? 'OK ' : 'BAD ') + res.map(x => `${x.spec}=${x.stuck ? 'stuck' : x.pct}`).join(' ');
  out.dataset.json = JSON.stringify(res);
  return res;
}
window.__code = { follow, auto, begin, press, showTip, state: S, get sim() { return S.sim; }, get audio() { return ac ? ac.state : 'none'; } };

// ---------------------------------------------------------------- wiring
let rep = null;
const stopRep = () => { if (rep) { clearTimeout(rep.t); clearInterval(rep.i); rep = null; setTimeout(() => { S.heldClick = false; }, 60); } };
// Press and hold a key or a number that carries a tip: a few plain words appear above it, and the press itself does nothing.
let tipT = null, tipHide = null;
function hideTip() { clearTimeout(tipT); clearTimeout(tipHide); tipT = null; const n = $('tip'); if (n) n.hidden = true; }
function showTip(el) {
  const n = $('tip'), r = el.getBoundingClientRect(); n.textContent = el.dataset.tip; n.hidden = false;
  const w = n.offsetWidth, h = n.offsetHeight; n.style.left = clamp(r.left + r.width / 2 - w / 2, 6, innerWidth - w - 6) + 'px'; n.style.top = (r.top - h - 8 < 4 ? r.bottom + 8 : r.top - h - 8) + 'px';
  clearTimeout(tipHide); tipHide = setTimeout(hideTip, 4000);
}
document.addEventListener('pointerdown', e => {
  if (e.isTrusted) unlockAudio(); stopRep(); hideTip();
  const tp = e.target.closest && e.target.closest('[data-tip]');
  if (tp && !tp.hasAttribute('data-rep')) tipT = setTimeout(() => { tipT = null; if (tp.matches('button')) S.heldClick = true; showTip(tp); }, 550);
  const b = e.target.closest && e.target.closest('[data-rep]'); if (!b) return;
  const w = b.dataset.w; rep = { t: setTimeout(() => { S.heldClick = true; rep.i = setInterval(() => press(w), 110); }, 420) };
});
['pointerup', 'pointercancel'].forEach(t => document.addEventListener(t, () => { stopRep(); clearTimeout(tipT); tipT = null; if (S.heldClick && !rep) setTimeout(() => { S.heldClick = false; }, 80); }));
window.addEventListener('blur', stopRep);
document.addEventListener('click', e => {
  const t = e.target.closest ? e.target : e.target.parentElement; if (!t) return;
  const sp = t.closest('#speed button'); if (sp) { setSpeed(+sp.dataset.s); glow(); return; }
  const row = t.closest('.bedrow'); if (row) { begin(row.dataset.id, S.mode); return; }
  const md = t.closest('.modesw button'); if (md) { setMode(md.dataset.mode); return; }
  const b = t.closest('[data-w]'); if (!b || b.disabled) return;
  if (S.heldClick) { S.heldClick = false; return; }
  press(b.dataset.w);
});
document.addEventListener('keydown', e => { if (e.isTrusted && (e.key === 'Enter' || e.key === ' ')) unlockAudio(); if (e.key === 'Escape' && S.sheet) { closeSheet(); refresh(); } });
$('quit').onclick = showStart;
$('sound').onclick = () => { S.sound = !S.sound; store.set('codelab-sound', S.sound ? '1' : '0'); $('sound').setAttribute('aria-pressed', String(S.sound)); if (S.sound) unlockAudio(); else { stopTones(); if (ac) ac.suspend(); } };
$('sound').setAttribute('aria-pressed', String(S.sound));
window.addEventListener('resize', () => { if (S.sim) drawWaves(); });

setMode(S.mode);
PF.mountChip($('acct'), { noProgress: false, pitch: 'Scores stay on this device. A free account keeps them everywhere.' });
if (casePolicy({ mode: S.mode, scripted: !!Q.get('auto') }).track) PF.track('code_open', { s: Q.get('s') || null });
if (!Q.get('auto') && Q.get('s') && SCENARIOS.some(s => s.id === Q.get('s'))) begin(Q.get('s'), S.mode); else showStart();   // with ?auto the script starts every case itself, so no code_start is sent
requestAnimationFrame(ts => { S.last = ts; requestAnimationFrame(frame); });
if (Q.get('auto')) setTimeout(() => auto(Q.get('auto')), 300);
