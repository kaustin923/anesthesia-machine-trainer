// Vent Lab page: draws the ventilator and the bedside from the engine, runs the guide glow, grades and saves.
import * as PF from './platform.js';
import { VentSim, SCENARIOS, SETTINGS, CALLS, stepSetting, casePolicy } from './ventlab-engine.js';

const $ = id => document.getElementById(id);
const Q = new URLSearchParams(location.search);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtT = s => { s = Math.max(0, Math.floor(s || 0)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const store = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } } };

const DEEP = { v: Q.get('v'), seed: Q.has('seed') ? +Q.get('seed') : null };   // from a shared link: used for the first case only
const S = { sim: null, scn: null, mode: Q.get('mode') === 'exam' ? 'exam' : 'guided', speed: 1, turbo: clamp(+Q.get('turbo') || 1, 1, 16), sheet: null, hint: null, sound: store.get('ventlab-sound', '1') === '1', accum: 0, last: 0, uiT: 0, logI: 0, finds: ['', ''], done: true, fromScript: false, keySig: '', wantKey: '', nextBeep: 0, heldClick: false };
const CAUSE = { secretions: 'Cause: a mucus plug in the tube.', spasm: 'Cause: bronchospasm.', mainstem: 'Cause: the tube slipped into the right main bronchus.', tension: 'Cause: tension pneumothorax.', disconnect: 'Cause: the circuit came off the tube.', cuff: 'Cause: a cuff leak.', acidosis: 'The gas: respiratory acidosis.', alkalosis: 'The gas: respiratory alkalosis.', pass: 'She was ready.', fail: 'She was not ready yet.' };

// ---------------------------------------------------------------- ward board
function drawBeds() {
  $('beds').innerHTML = SCENARIOS.map((sc, i) => `<li><button type="button" class="bedrow" data-id="${sc.id}"><span class="tag">BED<b>${i + 1}</b></span><span><span class="nm">${esc(sc.name)}</span><span class="ln">${esc(sc.line)}</span></span><span class="best" data-best="${sc.id}"></span></button></li>`).join('');
}
function drawBests() {
  PF.listAttempts().then(({ rows }) => {
    SCENARIOS.forEach(sc => {
      const mine = rows.filter(r => r.patient === 'vent:' + sc.id), cell = document.querySelector(`[data-best="${sc.id}"]`); if (!cell) return;
      if (!mine.length) { cell.textContent = ''; return; }
      const best = mine.reduce((a, r) => (r.pct > a.pct ? r : a), mine[0]);
      cell.className = 'best' + (best.passed ? '' : ' no'); cell.innerHTML = `<b>${best.pct}%</b>best`;
    });
  }).catch(() => {});
}
function setMode(m) {
  S.mode = m === 'exam' ? 'exam' : 'guided';
  document.querySelectorAll('.modesw button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === S.mode)));
  $('modeLine').textContent = S.mode === 'guided' ? 'Pick a bed. Follow the glow.' : 'Pick a bed. No guide: the alarms tell the story.';
}
function setUrl(id) {
  try { const u = new URL(location.href); if (id) { u.searchParams.set('s', id); u.searchParams.set('mode', S.mode); } else { u.searchParams.delete('s'); u.searchParams.delete('mode'); } ['v', 'seed', 'auto', 'clicks'].forEach(k => u.searchParams.delete(k)); history.replaceState(null, '', u); } catch (e) { /* file: or sandboxed */ }
}
function showStart() {
  S.sim = null; S.done = true; closeSheet(); $('debrief').hidden = true; $('bed').hidden = true; $('start').hidden = false;
  setMode(S.mode); setUrl(null); drawBests(); window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- a case
const NUMS = [['ppeak', 'Ppeak', 'cmH2O', 'p'], ['pplat', 'Pplat', 'cmH2O', 'p'], ['peep', 'PEEP', 'cmH2O', 'p'], ['vte', 'VTe', 'mL', 'v'], ['mve', 'MVe', 'L/min', 'v'], ['rate', 'Rate', '/min', 'f'], ['ie', 'I:E', '', 'f']];
const MECH = [['cstat', 'Cstat', 'Static compliance, mL per cmH2O'], ['raw', 'Raw', 'Airway resistance, cmH2O per L/s'], ['dp', 'Drive P', 'Driving pressure: plateau minus PEEP'], ['tpeep', 'PEEP tot', 'Total PEEP from the expiratory hold'], ['o2', 'O2 %', 'Measured oxygen']];
function begin(id, mode, opts) {
  opts = opts || {};
  const scn = SCENARIOS.find(s => s.id === id); if (!scn) return showStart();
  closeSheet(); $('debrief').hidden = true; setMode(mode || S.mode);
  S.scn = scn; S.fromScript = !!opts.fromScript;
  // A test attempt takes its variant and seed from chance alone: a link cannot choose the diagnosis. Scripted runs may pin both.
  const pol = casePolicy({ mode: S.mode, scripted: S.fromScript, v: opts.variant || DEEP.v, seed: opts.seed != null ? opts.seed : DEEP.seed });
  S.sim = new VentSim(id, { seed: pol.seed != null ? pol.seed : Math.floor(Math.random() * 2147483647), variant: pol.variant }); DEEP.v = DEEP.seed = null;
  S.accum = 0; S.logI = 0; S.finds = ['', '']; S.done = false; S.keySig = ''; S.wantKey = ''; S.slipSig = ''; setSpeed(1); resetWaves();
  const p = S.sim.pt;
  $('caseName').innerHTML = `${esc(scn.name)}<small>${S.mode === 'guided' ? 'Guided' : 'Test'}</small>`;
  $('card').innerHTML = `<b>${p.age} ${p.sex} · ${p.cm} cm · ${p.kg} kg</b><span>${esc(p.why)}</span>`;
  $('nums').innerHTML = NUMS.map(n => `<div class="nv ${n[3]}" id="n-${n[0]}"><span>${n[1]}</span><b>--</b><small>${n[2]}</small></div>`).join('');
  $('mech').innerHTML = MECH.map(n => `<div class="mv" id="m-${n[0]}" title="${n[2]}"><span>${n[1]}</span><b>--</b></div>`).join('');
  drawFindings(); $('start').hidden = true; $('bed').hidden = false; $('autoOut').hidden = !Q.has('auto');
  setUrl(id); window.scrollTo(0, 0);
  if (pol.track) PF.track('vent_start', { s: id, mode: S.mode });
  refresh();
}
function setSpeed(n) { S.speed = n; document.querySelectorAll('#speed button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.s === n))); }

// ---------------------------------------------------------------- waveforms
const COLS = 600, SWEEP = 12, GAP = 12;
const W = { col: -1, has: new Uint8Array(COLS), lo: [0, 1, 2].map(() => new Float32Array(COLS)), hi: [0, 1, 2].map(() => new Float32Array(COLS)), scale: [40, 60, 600] };
function resetWaves() { W.col = -1; W.has.fill(0); W.scale = [40, 60, 600]; }
function record(sim) {
  const c = Math.floor((sim.t % SWEEP) / SWEEP * COLS) % COLS, v = [sim.w.p, sim.w.f, sim.w.v];
  if (c !== W.col) {
    let k = W.col;
    if (k >= 0) { let n = (c - k + COLS) % COLS; while (n-- > 1) { k = (k + 1) % COLS; for (let i = 0; i < 3; i++) { W.lo[i][k] = W.hi[i][k] = v[i]; } W.has[k] = 1; } }   // never leave a stripe when frames are slow
    for (let i = 0; i < 3; i++) { W.lo[i][c] = W.hi[i][c] = v[i]; }
    W.has[c] = 1; W.col = c;
  } else for (let i = 0; i < 3; i++) { if (v[i] < W.lo[i][c]) W.lo[i][c] = v[i]; if (v[i] > W.hi[i][c]) W.hi[i][c] = v[i]; }
}
function rescale() {
  let p = 0, f = 0, v = 0;
  for (let c = 0; c < COLS; c++) if (W.has[c]) { p = Math.max(p, W.hi[0][c]); f = Math.max(f, W.hi[1][c], -W.lo[1][c]); v = Math.max(v, W.hi[2][c]); }
  W.scale = [p < 37 ? 40 : p < 56 ? 60 : 80, f < 56 ? 60 : f < 85 ? 90 : f < 140 ? 150 : 210, v < 560 ? 600 : v < 850 ? 900 : 1200];
}
const cv = $('waves'), cx = cv.getContext('2d');
function sizeCanvas() { const d = Math.min(3, window.devicePixelRatio || 1), w = Math.round(cv.clientWidth * d), h = Math.round(cv.clientHeight * d); if (w && h && (cv.width !== w || cv.height !== h)) { cv.width = w; cv.height = h; } return d; }
function drawWaves() {
  const sim = S.sim; if (!sim || !cv.clientWidth) return;
  const d = sizeCanvas(), Wd = cv.width, H = cv.height, h = H / 3, L = 26 * d, font = '"Barlow Semi Condensed", system-ui, sans-serif';
  cx.clearRect(0, 0, Wd, H);
  const sc = W.scale, T = [
    { n: 'Paw', u: 'cmH2O', c: '#ffd54a', fill: 'rgba(255,213,74,.13)', lo: -sc[0] * 0.06, hi: sc[0], ticks: [0, sc[0] / 2] },
    { n: 'Flow', u: 'L/min', c: '#5de39a', fill: null, lo: -sc[1], hi: sc[1], ticks: [-sc[1] * 2 / 3, 0, sc[1] * 2 / 3] },
    { n: 'Volume', u: 'mL', c: '#58c4ff', fill: 'rgba(88,196,255,.13)', lo: -sc[2] * 0.06, hi: sc[2], ticks: [0, sc[2] * 2 / 3] },
  ];
  T.forEach((t, i) => {
    const y0 = i * h, pad = 7 * d, top = y0 + pad + 9 * d, bot = y0 + h - pad, y = v => bot - (clamp(v, t.lo, t.hi) - t.lo) / (t.hi - t.lo) * (bot - top), x = c => L + c / (COLS - 1) * (Wd - L - 2 * d);
    if (i) { cx.strokeStyle = '#161e24'; cx.lineWidth = d; cx.beginPath(); cx.moveTo(0, y0); cx.lineTo(Wd, y0); cx.stroke(); }
    cx.font = `${10 * d}px ${font}`; cx.textBaseline = 'middle'; cx.textAlign = 'right';
    t.ticks.forEach(k => { cx.strokeStyle = k === 0 ? '#33434e' : '#141d23'; cx.lineWidth = d; cx.beginPath(); cx.moveTo(L, y(k)); cx.lineTo(Wd, y(k)); cx.stroke(); cx.fillStyle = '#62737f'; cx.fillText(String(Math.round(k)), L - 4 * d, y(k)); });
    if (i === 0) {                                         // pressure limit and set PEEP
      cx.setLineDash([4 * d, 4 * d]); cx.strokeStyle = 'rgba(255,59,78,.6)'; cx.beginPath(); cx.moveTo(L, y(sim.lim.pmax)); cx.lineTo(Wd, y(sim.lim.pmax)); cx.stroke();
      cx.strokeStyle = 'rgba(255,213,74,.28)'; cx.beginPath(); cx.moveTo(L, y(sim.set.peep)); cx.lineTo(Wd, y(sim.set.peep)); cx.stroke(); cx.setLineDash([]);
      cx.fillStyle = 'rgba(255,110,122,.9)'; cx.textAlign = 'right'; cx.fillText('limit ' + sim.lim.pmax, Wd - 4 * d, y(sim.lim.pmax) - 7 * d);
    }
    cx.textAlign = 'left'; cx.fillStyle = t.c; cx.font = `600 ${12 * d}px ${font}`; cx.fillText(t.n, L + 5 * d, y0 + 9 * d);
    const nw = cx.measureText(t.n).width; cx.fillStyle = '#62737f'; cx.font = `${10 * d}px ${font}`; cx.fillText(t.u, L + 10 * d + nw, y0 + 9.5 * d);
    const lo = W.lo[i], hi = W.hi[i]; let seg = [], prev = null; const segs = [seg];
    for (let c = 0; c < COLS; c++) {
      const ahead = (c - W.col + COLS) % COLS;
      if (!W.has[c] || (ahead > 0 && ahead <= GAP)) { if (seg.length) { seg = []; segs.push(seg); } prev = null; continue; }
      const a = y(lo[c]), b = y(hi[c]), X = x(c);
      if (prev == null || Math.abs(prev - a) <= Math.abs(prev - b)) { seg.push(X, a); if (b !== a) seg.push(X, b); prev = b; } else { seg.push(X, b); seg.push(X, a); prev = a; }
    }
    segs.forEach(p => {
      if (p.length < 4) return;
      if (t.fill) { cx.beginPath(); cx.moveTo(p[0], y(0)); for (let k = 0; k < p.length; k += 2) cx.lineTo(p[k], p[k + 1]); cx.lineTo(p[p.length - 2], y(0)); cx.closePath(); cx.fillStyle = t.fill; cx.fill(); }
      cx.beginPath(); cx.moveTo(p[0], p[1]); for (let k = 2; k < p.length; k += 2) cx.lineTo(p[k], p[k + 1]);
      cx.strokeStyle = t.c; cx.lineWidth = 1.7 * d; cx.lineJoin = 'round'; cx.stroke();
    });
    if (W.col >= 0) { cx.fillStyle = t.c; cx.beginPath(); cx.arc(x(W.col), y((lo[W.col] + hi[W.col]) / 2), 2.2 * d, 0, 6.3); cx.fill(); }
  });
}

// ---------------------------------------------------------------- sound
let ac = null, noise = null;
// Browsers only allow sound after a real tap or key press, so the context is made there and nowhere else.
function unlockAudio() {
  if (!S.sound) return;
  try { if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); } catch (e) { ac = null; }
}
const audible = () => !!ac && S.sound && ac.state === 'running';
function tone(t0, freq, dur, gain, type) {
  const o = ac.createOscillator(), g = ac.createGain(); o.type = type || 'triangle'; o.frequency.value = freq;
  g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(gain, t0 + 0.012); g.gain.setValueAtTime(gain, Math.max(t0 + 0.013, t0 + dur - 0.03)); g.gain.linearRampToValueAtTime(0, t0 + dur);
  o.connect(g); g.connect(ac.destination); o.start(t0); o.stop(t0 + dur + 0.03);
}
function alarmSound() {
  const sim = S.sim; if (!audible() || !sim || sim.over) return;
  const top = sim.alarms[0]; if (!top || sim.t < sim.silenceUntil) return;
  const now = ac.currentTime; if (now < S.nextBeep) return;
  S.nextBeep = now + (top.pri === 'high' ? 2.8 : top.pri === 'med' ? 5.5 : 15);
  (top.pri === 'high' ? [0, 0.17, 0.34, 0.68, 0.85] : top.pri === 'med' ? [0, 0.24, 0.48] : [0]).forEach(dl => tone(now + 0.03 + dl, top.pri === 'high' ? 932 : top.pri === 'med' ? 698 : 523, 0.12, 0.055));
}
function lungSound(kind) {
  const a = ac; if (!audible() || kind === 'absent') return;
  if (!noise) { noise = a.createBuffer(1, a.sampleRate * 3, a.sampleRate); const dta = noise.getChannelData(0); for (let i = 0; i < dta.length; i++) dta[i] = Math.random() * 2 - 1; }
  const t = a.currentTime + 0.04, src = a.createBufferSource(), bp = a.createBiquadFilter(), g = a.createGain(), lvl = kind === 'quiet' ? 0.05 : 0.17;
  src.buffer = noise; bp.type = 'bandpass'; bp.frequency.value = kind === 'coarse' ? 190 : kind === 'leak' ? 950 : 380; bp.Q.value = 0.9;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(lvl, t + 0.45); g.gain.linearRampToValueAtTime(0.001, t + 0.95); g.gain.linearRampToValueAtTime(lvl * 0.5, t + 1.3); g.gain.linearRampToValueAtTime(0, t + 2.1);
  src.connect(bp); bp.connect(g); g.connect(a.destination); src.start(t); src.stop(t + 2.2);
  if (kind === 'wheeze') { tone(t + 1.0, 415, 1.3, 0.03, 'sine'); tone(t + 1.05, 530, 1.1, 0.018, 'sine'); }
  if (kind === 'coarse') for (let i = 0; i < 16; i++) tone(t + 0.15 + i * 0.11, 95 + (i % 3) * 22, 0.05, 0.06, 'sawtooth');
  if (kind === 'crackles') for (let i = 0; i < 9; i++) tone(t + 0.5 + i * 0.05, 1400 + (i % 4) * 260, 0.012, 0.05, 'square');
}

// ---------------------------------------------------------------- bedside actions
function finding(text) { if (!text) return; S.finds = [text, S.finds[0]]; drawFindings(true); }
function drawFindings(fresh) { const p = $('finding').children; p[0].textContent = S.finds[0]; p[1].textContent = S.finds[1]; if (fresh) { p[0].classList.remove('new'); void p[0].offsetWidth; p[0].classList.add('new'); } }
function press(w) {
  const sim = S.sim; if (!sim || sim.over || !w) return;
  const i = w.indexOf(':'), kind = i < 0 ? w : w.slice(0, i), k = i < 0 ? '' : w.slice(i + 1), sh = S.sheet;
  if (kind === 'set') { S.sheet = k === 'mode' ? { type: 'mode', key: 'mode', val: sim.set.mode, ramp: sim.set.ramp } : { type: 'set', key: k, val: sim.set[k], from: sim.set[k] }; drawSheet(); }
  else if (kind === 'key') { const r = sim.act(k); if (r && (k === 'o2' || k === 'silence' || !r.ok)) finding(r.text); }
  else if (kind === 'act') {
    if (k === 'circuit') { const r = sim.act('circuit'); finding(r.text); S.sheet = { type: 'circuit', depth: sim.tube.depth }; drawSheet(); }
    else if (k === 'call') { S.sheet = { type: 'call' }; drawSheet(); }
    else { const r = sim.act(k); if (r) { finding(r.text); if (r.sound) lungSound(r.sound); } }
  }
  else if (kind === 'sheet' && sh) {
    if (k === 'close') closeSheet();
    else if (k === 'ok') { if (sh.type === 'mode') { sim.change('mode', sh.val); if (sh.val === 'VC') sim.change('ramp', sh.ramp); } else sim.change(sh.key, sh.val); closeSheet(); }
    else if (sh.type === 'set') { sh.val = stepSetting(sh.key, sh.val, k === 'plus' ? 1 : -1); updSheet(); }
    else if (sh.type === 'circuit') { sh.depth = stepSetting('depth', sh.depth, k === 'plus' ? 1 : -1); updSheet(); }
  }
  else if (kind === 'opt' && sh && sh.type === 'mode') { sh.val = k; drawSheet(); }
  else if (kind === 'ramp' && sh && sh.type === 'mode') { sh.ramp = k === '1'; drawSheet(); }
  else if (kind === 'fix' && sh && sh.type === 'circuit') { const r = sim.act('fix', k, sh.depth); if (r) finding(r.text); sh.depth = sim.tube.depth; drawSheet(); }
  else if (kind === 'call' && sh && sh.type === 'call') { const r = sim.act('call', k); if (r) finding(r.text); closeSheet(); }
  refresh();
}

// ---------------------------------------------------------------- setting sheet
function closeSheet() { const had = !!S.sheet, inside = $('sheet').contains(document.activeElement); S.sheet = null; $('sheet').hidden = true; $('sheet').innerHTML = ''; if (had && inside && S.opener && S.opener.isConnected) S.opener.focus({ preventScroll: true }); S.opener = null; }
function drawSheet() {
  const sh = S.sheet, el = $('sheet'), sim = S.sim; if (!sh || !sim) return closeSheet();
  const foot = (ok) => `<div class="sh-row${ok ? '' : ' one'}"><button type="button" class="sbtn" data-w="sheet:close">${ok ? 'Cancel' : 'Close'}</button>${ok ? '<button type="button" class="sbtn go" data-w="sheet:ok">Confirm</button>' : ''}</div>`;
  let h = '';
  if (sh.type === 'set') h = `<div class="sh-h"><h2 id="shTitle">${SETTINGS[sh.key].label}</h2><small id="shSub"></small></div><div class="sh-val"><button type="button" class="rnd" data-w="sheet:minus" aria-label="Lower">&minus;</button><output id="shOut" aria-live="polite"></output><button type="button" class="rnd" data-w="sheet:plus" aria-label="Raise">+</button></div>${foot(true)}`;
  else if (sh.type === 'mode') h = `<div class="sh-h"><h2 id="shTitle">Mode</h2></div><div class="opts">${SETTINGS.mode.opts.map(o => `<button type="button" class="opt${sh.val === o[0] ? ' sel' : ''}" data-w="opt:${o[0]}" aria-pressed="${sh.val === o[0]}"><b>${o[0]}</b>${o[1]}</button>`).join('')}</div>${sh.val === 'VC' ? `<div class="opts two"><button type="button" class="opt${sh.ramp ? '' : ' sel'}" data-w="ramp:0" aria-pressed="${!sh.ramp}">Square flow</button><button type="button" class="opt${sh.ramp ? ' sel' : ''}" data-w="ramp:1" aria-pressed="${!!sh.ramp}">Ramp flow</button></div>` : ''}${foot(true)}`;
  else if (sh.type === 'circuit') { const off = sim.open, cuff = sim.tube.cuff;
    h = `<div class="sh-h"><h2 id="shTitle">Circuit and tube</h2></div>
      <div class="fixrow"><div><span>Circuit</span><b class="${off ? 'bad' : ''}">${off ? 'Off the tube' : 'Connected'}</b></div><button type="button" class="sbtn" data-w="fix:reconnect"${off ? '' : ' disabled'}>Reconnect</button></div>
      <div class="fixrow"><div><span>Cuff pressure</span><b class="${cuff < 15 ? 'bad' : ''}">${cuff} cmH2O${cuff < 15 ? ', soft' : ''}</b></div><button type="button" class="sbtn" data-w="fix:cuff"${cuff < 20 ? '' : ' disabled'}>Inflate</button></div>
      <div class="fixrow"><div><span>Depth at teeth</span><b id="shDepth"></b></div><div class="grp"><button type="button" class="rnd" data-w="sheet:minus" aria-label="Pull back">&minus;</button><button type="button" class="rnd" data-w="sheet:plus" aria-label="Advance">+</button><button type="button" class="sbtn go" id="shSet" data-w="fix:depth">Set</button></div></div>${foot(false)}`; }
  else h = `<div class="sh-h"><h2 id="shTitle">Call the physician</h2></div><div class="opts">${CALLS.map(c => `<button type="button" class="opt" data-w="call:${c.id}">${c.label}</button>`).join('')}</div>${foot(false)}`;
  const act = document.activeElement, was = el.contains(act) ? act.dataset.w : null; if (!was && act && act !== document.body) S.opener = act;
  el.innerHTML = h; el.hidden = false; updSheet();
  if (!S.fromScript) { const f = (was && el.querySelector(`[data-w="${was}"]:not(:disabled)`)) || el; f.focus({ preventScroll: true }); }
}
function updSheet() {
  const sh = S.sheet, sim = S.sim; if (!sh || !sim) return;
  if (sh.type === 'set') {
    const d = SETTINGS[sh.key], v = sh.val, out = $('shOut');
    out.innerHTML = `${sh.key === 'ti' ? v.toFixed(1) : v}<small>${d.unit}</small>`; out.classList.toggle('same', v === sh.from);
    const te = 60 / sim.set.rate - v, sub = sh.key === 'vt' ? `${(v / sim.ibw).toFixed(1)} mL/kg ideal weight` : sh.key === 'rate' ? `one breath every ${(60 / v).toFixed(1)} s` : sh.key === 'ti' ? (te > 0.1 ? `I:E 1:${(te / v).toFixed(1)}` : '') : sh.key === 'pinsp' || sh.key === 'ps' ? `peak ${sim.set.peep + v}` : sh.key === 'fio2' && sim.t < sim.o2Until ? '100% key is active' : '';
    $('shSub').textContent = sub;
  } else if (sh.type === 'circuit') { $('shDepth').textContent = sh.depth + ' cm'; $('shDepth').className = sh.depth >= 26 || sh.depth <= 18 ? 'bad' : ''; $('shSet').disabled = sh.depth === sim.tube.depth; }
}

// ---------------------------------------------------------------- guide glow
function glow() {
  const sim = S.sim, h = sim && S.mode === 'guided' && !sim.over ? sim.hint() : null; S.hint = h;
  const g = $('guide'), txt = sim ? (S.mode === 'guided' ? (h ? h.t : '') : S.scn.task) : '', sub = (h && h.sub) || '';
  if ($('guideText').textContent !== txt) $('guideText').textContent = txt;
  if ($('guideSub').textContent !== sub) { $('guideSub').textContent = sub; $('guideSub').hidden = !sub; }
  g.className = S.mode === 'exam' ? 'task' : h && !h.want ? 'wait' : h && h.wait ? 'wait' : '';
  const want = [], sh = S.sheet, q = w => document.querySelector(`[data-w="${w}"]`);
  if (h && h.want) {
    const i = h.want.indexOf(':'), kind = i < 0 ? h.want : h.want.slice(0, i), k = i < 0 ? '' : h.want.slice(i + 1);
    if (sh) {
      if (kind === 'set' && sh.key === k && sh.type === 'set') {
        // step toward the target; if the dial cannot land on it exactly, stop at the last step short of it instead of going back and forth
        const dir = sh.val < h.val - 1e-6 ? 1 : sh.val > h.val + 1e-6 ? -1 : 0, nx = dir ? stepSetting(k, sh.val, dir) : sh.val, past = dir && (nx === sh.val || (nx - h.val) * dir > 1e-6);
        want.push(q(!dir || (past && sh.val !== sh.from) ? 'sheet:ok' : dir > 0 ? 'sheet:plus' : 'sheet:minus'));
      }
      else if (kind === 'set' && k === 'mode' && sh.type === 'mode') want.push(q(sh.val !== h.val ? 'opt:' + h.val : 'sheet:ok'));
      else if (kind === 'fix' && sh.type === 'circuit') want.push(q(k !== 'depth' ? h.want : sh.depth < h.val ? 'sheet:plus' : sh.depth > h.val ? 'sheet:minus' : 'fix:depth'));
      else if (kind === 'call' && sh.type === 'call') want.push(q(h.want));
      else want.push(q('sheet:close'));
    }
    else if (kind === 'fix') want.push(q('act:circuit'));
    else if (kind === 'call') want.push(q('act:call'));
    else if (kind === 'speed') { if (S.speed < 4) want.push(q('speed')); }
    else want.push(q(h.want));
  } else if (h && sh) want.push(q('sheet:close'));
  document.querySelectorAll('.want').forEach(n => { if (!want.includes(n)) n.classList.remove('want'); });
  want.forEach(n => { if (n) n.classList.add('want'); });
  const key = (h ? h.want || '' : '') + '|' + (sh ? sh.type : '');
  if (key !== S.wantKey) { S.wantKey = key; const n = want[0]; if (n && !sh && !S.fromScript) { const r = n.getBoundingClientRect(); if (r.top < 96 || r.bottom > innerHeight - 8) n.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); } }
}

// ---------------------------------------------------------------- screen refresh (5 times a second)
const put = (el, v) => { v = String(v); if (el && el.textContent !== v) el.textContent = v; };
function refresh() {
  const sim = S.sim; if (!sim) return;
  const m = sim.m, v = sim.set, M = sim.meas, ids = sim.alarms.map(a => a.id), num = (id, val, stale) => { const n = $('n-' + id); if (!n) return; put(n.children[1], val); n.classList.toggle('stale', !!stale); };
  put($('clock'), fmtT(sim.t));
  // settings keys
  const first = v.mode === 'VC' ? 'vt' : v.mode === 'PC' ? 'pinsp' : 'ps', sig = v.mode;
  if (sig !== S.keySig) { S.keySig = sig; $('keys').innerHTML = ['mode', first, 'rate', 'peep', 'fio2', 'ti'].map(k => `<button type="button" class="sk" data-w="set:${k}" aria-label="${SETTINGS[k].label}"${v.mode === 'PS' && (k === 'rate' || k === 'ti') ? ' disabled' : ''}><span>${SETTINGS[k].short}</span><b></b><small>${SETTINGS[k].unit || '&nbsp;'}</small></button>`).join(''); }
  [...$('keys').children].forEach(b => { const k = b.dataset.w.slice(4), boost = k === 'fio2' && sim.t < sim.o2Until; put(b.children[1], b.disabled ? '--' : k === 'ti' ? v.ti.toFixed(1) : boost ? 100 : v[k]); b.classList.toggle('boost', boost); b.classList.toggle('open', !!S.sheet && S.sheet.key === k); });
  // measured values
  num('ppeak', Math.round(m.ppeak)); num('pplat', M.pplat == null ? '--' : Math.round(M.pplat), M.pplat != null && sim.t - M.pplatT > 90);
  num('peep', Math.round(m.peep)); num('vte', Math.round(m.vte * 1000)); num('mve', m.mve.toFixed(1)); num('rate', Math.round(m.rate));
  const ie = $('n-ie'); if (ie) { const ps = v.mode === 'PS'; put(ie.children[0], ps ? 'RSBI' : 'I:E'); put(ie.children[1], ps ? (sim.rsbi == null ? '--' : Math.min(999, Math.round(sim.rsbi))) : m.te >= m.ti ? '1:' + (m.te / Math.max(m.ti, 0.1)).toFixed(1) : (m.ti / Math.max(m.te, 0.1)).toFixed(1) + ':1'); }
  const mech = (id, val, stale) => { const n = $('m-' + id); if (n) { put(n.children[1], val == null ? '--' : val); n.classList.toggle('stale', !!stale); } };
  const oldP = M.pplat != null && sim.t - M.pplatT > 90, oldE = M.tpeep != null && sim.t - M.tpeepT > 90;
  mech('cstat', M.cstat == null ? null : Math.round(M.cstat), oldP); mech('raw', M.raw == null ? null : Math.round(M.raw), oldP); mech('dp', M.dp == null ? null : Math.round(M.dp), oldP);
  mech('tpeep', M.tpeep == null ? null : Math.round(M.tpeep), oldE); mech('o2', sim.fio2Now);
  // alarm bar, lamp, hard keys
  const al = sim.alarms, bar = $('alarmbar'), cur = al.length ? al[Math.floor(performance.now() / 2400) % al.length] : null, sil = sim.t < sim.silenceUntil;
  bar.className = cur ? al[0].pri : ''; put($('alarmText'), cur ? cur.text : 'No alarms'); put($('alarmLive'), al.length ? 'Alarm: ' + al[0].text : ''); put($('alarmMore'), al.length > 1 ? `${al.indexOf(cur) + 1}/${al.length}` : '');
  $('silTag').hidden = !sil; if (sil) put($('silTag'), 'sound off ' + fmtT((sim.silenceUntil - sim.t)).slice(1));
  put($('modeTag'), v.mode === 'VC' ? 'VC' + (v.ramp ? ' ramp' : '') : v.mode); $('lamp').className = al.length ? al[0].pri : '';
  const lit = (w, on) => { const b = document.querySelector(`[data-w="${w}"]`); if (b) b.classList.toggle('lit', !!on); };
  lit('key:insphold', sim.holdReq.insp || sim.phase === 'pause'); lit('key:exphold', sim.holdReq.exp || sim.phase === 'exphold'); lit('key:o2', sim.t < sim.o2Until); lit('key:silence', sil);
  // bedside monitor
  put($('vHr'), Math.round(sim.hr)); put($('vSp'), Math.round(sim.spo2)); put($('vBp'), Math.round(sim.sbp) + '/' + Math.round(sim.dbp)); put($('vMap'), '(' + Math.round(sim.map) + ')'); put($('vEt'), Math.round(m.etco2));
  const cell = (sel, id) => { const c = document.querySelector(sel), a = al.find(x => x.id === id); c.classList.toggle('bad', !!a && a.pri === 'high'); c.classList.toggle('warn', !!a && a.pri !== 'high'); };
  cell('.mc.hr', 'hr'); cell('.mc.sp', 'spo2'); cell('.mc.bp', 'bp');
  // blood gas slip
  const done = sim.abgs.filter(g => g.ready <= sim.t), run = sim.abgs.find(g => g.ready > sim.t), g = done[done.length - 1], slip = $('slip'), sg = (g ? g.t : '') + '|' + (run ? Math.ceil(run.ready - sim.t) : '');
  if (sg !== S.slipSig) {
    const isNew = g && String(g.t) !== String(S.slipSig).split('|')[0]; S.slipSig = sg; slip.hidden = !g && !run;
    slip.innerHTML = (g ? `<span class="hd">Gas ${fmtT(g.t)}</span><span>pH<b>${g.pH.toFixed(2)}</b></span><span>PaCO<sub>2</sub><b>${g.paco2}</b></span><span>PaO<sub>2</sub><b>${g.pao2}</b></span><span>HCO<sub>3</sub><b>${g.hco3}</b></span>` : '<span class="hd">Blood gas</span>') + (run ? `<span>${g ? 'next' : 'running'}<b>${Math.ceil(run.ready - sim.t)} s</b></span>` : '');
    if (isNew) { slip.classList.remove('new'); void slip.offsetWidth; slip.classList.add('new'); if (ids.length === 0 && audible()) tone(ac.currentTime + 0.02, 1175, 0.09, 0.04, 'sine'); }
  }
  const ta = $('tAbg'); ta.classList.toggle('busy', !!run); put(ta.lastElementChild, run ? 'Running' : 'Blood gas');
  // The tile and the picture show what the learner knows: their own disconnect, or a circuit they have looked at and found off.
  const td = $('tDisc'), seen = sim.openSeen; td.classList.toggle('live', seen); put(td.lastElementChild, seen ? 'Reconnect' : 'Disconnect');
  $('torso').classList.toggle('off', seen);
  // results of holds land in the log a moment after the key press
  for (; S.logI < sim.log.length; S.logI++) {
    const e = sim.log[S.logI];
    if (e.a === 'pplat') { finding(`Plateau ${Math.round(e.v)}. Peak ${Math.round(e.ppeak)}.`); flash('n-pplat'); flash('m-dp'); }
    else if (e.a === 'tpeep') { finding(`Total PEEP ${Math.round(e.v)}. Auto-PEEP ${Math.round(e.auto)}.`); flash('m-tpeep'); }
    else if (e.a === 'nohold') finding('No clean hold. Needs a passive breath.');
  }
  rescale(); glow(); alarmSound();
  if (sim.over && !S.done) finishCase();
}
function flash(id) { const n = $(id); if (!n) return; n.classList.add('fresh'); setTimeout(() => n.classList.remove('fresh'), 2500); }

// ---------------------------------------------------------------- main loop
function frame(ts, fromTimer) {
  const sim = S.sim, dt = Math.min(0.1, Math.max(0, (ts - S.last) / 1000)); S.last = ts;
  if (sim && !sim.over) {
    S.accum = Math.min(S.accum + dt * S.speed * S.turbo, 0.6 * S.turbo);
    let n = Math.floor(S.accum / 0.01); S.accum -= n * 0.01;
    while (n-- > 0 && !sim.over) { sim.step(0.01); record(sim); }
    const sR = 1 + 0.085 * Math.min(1.3, sim.side.R), sL = 1 + 0.085 * Math.min(1.3, sim.side.L);
    $('lungR').style.transform = `scale(${sR.toFixed(3)})`; $('lungL').style.transform = `scale(${sL.toFixed(3)})`;
    $('lungR').style.opacity = (0.75 + 0.25 * Math.min(1, sim.side.R)).toFixed(2); $('lungL').style.opacity = (0.75 + 0.25 * Math.min(1, sim.side.L)).toFixed(2);
    drawWaves();
    if (ts - S.uiT > 190 || sim.over) { S.uiT = ts; refresh(); }
  }
  if (!fromTimer) requestAnimationFrame(frame);
}
// If the browser stops painting while the page is still on show, keep the patient's clock running.
setInterval(() => { const now = performance.now(); if (!document.hidden && now - S.last > 150) frame(now, true); }, 80);

// ---------------------------------------------------------------- debrief
function finishCase() {
  S.done = true; closeSheet(); document.querySelectorAll('.want').forEach(n => n.classList.remove('want'));
  const sim = S.sim, scn = S.scn, r = sim.score(), idx = SCENARIOS.indexOf(scn), next = SCENARIOS[(idx + 1) % SCENARIOS.length];
  const head = r.reason === 'arrest' ? 'Patient arrested' : r.reason === 'tubeout' ? 'Tube came out' : r.reason === 'time' && !r.pass ? 'Out of time' : r.pass ? 'Pass' : 'Not yet';
  const li = i => `<li class="${i.got >= i.pts ? 'ok' : i.got > 0 ? 'part' : 'miss'}${i.crit && i.got < i.pts * 0.5 ? ' crit' : ''}"><span class="mk"></span><div><b>${esc(i.label)}</b><small>${esc(i.note)}</small></div><span class="pt">${i.got}/${i.pts}</span></li>`;
  const good = r.items.filter(i => i.got >= i.pts), bad = r.items.filter(i => i.got < i.pts);
  $('debriefCard').innerHTML = `<div class="grade ${r.pass ? 'pass' : 'fail'}"><div class="g">${r.letter}</div><div><h2 id="dbTitle">${head} · ${r.pct}%</h2><p>${esc(scn.name)} · ${S.mode === 'guided' ? 'guided' : 'test'}${sim.variant && CAUSE[sim.variant] ? '<br>' + CAUSE[sim.variant] : ''}</p></div></div>
    <div class="stats"><div>Time<b>${fmtT(r.seconds)}</b></div><div>Lowest SpO2<b>${r.minSpo2}%</b></div></div>
    ${bad.length ? `<h3>To fix</h3><ul class="sc">${bad.map(li).join('')}</ul>` : ''}${good.length ? `<h3>Done right</h3><ul class="sc">${good.map(li).join('')}</ul>` : ''}
    <div id="savedNote"></div>
    <div class="db-row"><button type="button" class="sbtn go" id="again">Try again</button><button type="button" class="sbtn" id="next">Next scenario</button><button type="button" class="sbtn" id="all">All scenarios</button></div>`;
  $('debrief').hidden = false; $('debrief').scrollTop = 0;
  $('again').onclick = () => begin(scn.id, S.mode); $('next').onclick = () => begin(next.id, S.mode); $('all').onclick = showStart;
  if (!S.fromScript) setTimeout(() => { const b = $('again'); if (b) b.focus({ preventScroll: true }); }, 50);
  const pol = casePolicy({ mode: S.mode, scripted: S.fromScript });
  if (pol.track) PF.track('vent_finish', { s: scn.id, v: sim.variant, mode: S.mode, pct: r.pct, pass: r.pass, sec: r.seconds, why: r.reason });
  if (!pol.save) return;
  const note = $('savedNote'), shown = where => { if (S.sim !== sim || !$('savedNote')) return; if (where === 'none') { note.textContent = 'Not saved. This browser is blocking storage.'; return; } if (where === 'account') note.innerHTML = 'Saved to your account. <a href="progress.html">Progress</a>'; else { note.innerHTML = 'Saved on this device. <button type="button" id="fbBtn">Send feedback</button>'; $('fbBtn').onclick = () => PF.openFeedback({ page: 'ventlab', s: scn.id, v: sim.variant, mode: S.mode, pct: r.pct }); } };
  PF.saveAttempt({ patient: 'vent:' + scn.id, mode: S.mode, comp: sim.variant || null, pct: r.pct, letter: r.letter, passed: r.pass, case_seconds: r.seconds, min_spo2: r.minSpo2, items: r.items }).then(res => shown(res.where)).catch(() => {});
}

// ---------------------------------------------------------------- follow the glow: a player that only clicks what glows
async function follow(spec, o) {
  o = o || {}; const parts = String(spec).split(':'), zz = ms => new Promise(r => setTimeout(r, ms)), steps = [];
  begin(parts[0], 'guided', { variant: parts[1], seed: o.seed == null ? 1 : o.seed, fromScript: true });
  if (!S.sim) return { spec, stuck: 'unknown scenario' };
  const sim = S.sim, t0 = performance.now(), max = (o.maxSec || 300) * 1000; let idle = 0, clicks = 0;
  const add = s => { const l = steps[steps.length - 1]; if (l && l[0] === s) l[1]++; else steps.push([s, 1]); };
  while (!sim.over && performance.now() - t0 < max) {
    await zz(o.pace || 80); if (sim.over) break; glow();
    const n = [...document.querySelectorAll('.want')].find(x => x.getClientRects().length && !x.disabled), h = S.hint;
    if (n) { add((n.getAttribute('aria-label') || n.textContent || n.dataset.w).trim().replace(/\s+/g, ' ')); n.click(); idle = 0; if (o.clicks && ++clicks >= o.clicks) { refresh(); return { spec, stopped: clicks, steps: steps.map(s => s[0] + (s[1] > 1 ? ' x' + s[1] : '')) }; } continue; }
    if (h && h.wait) { idle = 0; continue; }
    if (++idle > 50) return { spec, stuck: 'nothing glows for: ' + (h ? h.t + ' [' + h.want + ']' : 'no hint'), steps: steps.map(s => s[0] + (s[1] > 1 ? ' x' + s[1] : '')) };
  }
  const list = steps.map(s => s[0] + (s[1] > 1 ? ' x' + s[1] : ''));
  if (!sim.over) return { spec, stuck: 'timeout at: ' + (S.hint ? S.hint.t : ''), steps: list };
  const r = sim.score();
  return { spec, variant: sim.variant, pct: r.pct, letter: r.letter, pass: r.pass, reason: r.reason, simSeconds: r.seconds, minSpo2: r.minSpo2, lost: r.items.filter(i => i.got < i.pts).map(i => `${i.label} ${i.got}/${i.pts}`), steps: list };
}
async function auto(what) {
  const seed0 = DEEP.seed; DEEP.seed = DEEP.v = null;
  const out = $('autoOut'), all = []; out.hidden = false;
  SCENARIOS.forEach(sc => (sc.variants || [null]).forEach(v => all.push(sc.id + (v ? ':' + v : ''))));
  const list = what === 'all' ? all : what.split(','), res = [];
  for (const spec of list) { const r = await follow(spec, { clicks: +Q.get('clicks') || 0, seed: seed0 != null ? seed0 : 1 }); res.push(r); if (r.stopped) { out.hidden = true; return res; } out.textContent = res.map(x => `${x.spec}: ${x.stuck ? 'STUCK ' + x.stuck : `${x.pct}% ${x.letter} ${x.pass ? 'pass' : 'FAIL'} ${x.simSeconds}s ${x.lost.join('; ')}`}`).join('\n'); }
  document.title = 'VENT AUTO ' + (res.every(x => !x.stuck && x.pass) ? 'OK ' : 'BAD ') + res.map(x => `${x.spec}=${x.stuck ? 'stuck' : x.pct}`).join(' ');
  out.dataset.json = JSON.stringify(res);
  return res;
}
window.__vent = { follow, auto, begin, state: S, get sim() { return S.sim; }, get audio() { return ac ? ac.state : 'none'; } };

// ---------------------------------------------------------------- wiring
let rep = null;
const stopRep = () => { if (rep) { clearTimeout(rep.t); clearInterval(rep.i); rep = null; setTimeout(() => { S.heldClick = false; }, 60); } };
document.addEventListener('pointerdown', e => {
  if (e.isTrusted) unlockAudio(); stopRep();
  const b = e.target.closest && e.target.closest('[data-w="sheet:minus"], [data-w="sheet:plus"]'); if (!b) return;
  const w = b.dataset.w; rep = { t: setTimeout(() => { S.heldClick = true; rep.i = setInterval(() => press(w), 75); }, 420) };
});
['pointerup', 'pointercancel'].forEach(t => document.addEventListener(t, stopRep));
window.addEventListener('blur', stopRep);
document.addEventListener('click', e => {
  const t = e.target.closest ? e.target : e.target.parentElement; if (!t) return;
  const sp = t.closest('#speed button'); if (sp) { setSpeed(+sp.dataset.s); glow(); return; }
  const bed = t.closest('.bedrow'); if (bed) { begin(bed.dataset.id, S.mode); return; }
  const md = t.closest('.modesw button'); if (md) { setMode(md.dataset.mode); return; }
  const b = t.closest('[data-w]'); if (!b || b.disabled) return;
  if (S.heldClick) { S.heldClick = false; return; }
  press(b.dataset.w);
});
document.addEventListener('keydown', e => { if (e.isTrusted && (e.key === 'Enter' || e.key === ' ')) unlockAudio(); if (e.key === 'Escape' && S.sheet) { closeSheet(); refresh(); } });
$('quit').onclick = showStart;
$('sound').onclick = () => { S.sound = !S.sound; store.set('ventlab-sound', S.sound ? '1' : '0'); $('sound').setAttribute('aria-pressed', String(S.sound)); if (S.sound) unlockAudio(); else if (ac) ac.suspend(); };
$('sound').setAttribute('aria-pressed', String(S.sound));
window.addEventListener('resize', () => { if (S.sim) drawWaves(); });

drawBeds(); setMode(S.mode);
PF.mountChip($('acct'), { noProgress: false, pitch: 'Scores stay on this device. A free account keeps them everywhere.' });
if (casePolicy({ mode: S.mode, scripted: !!Q.get('auto') }).track) PF.track('vent_open', { s: Q.get('s') || null });
if (Q.get('s') && SCENARIOS.some(s => s.id === Q.get('s'))) begin(Q.get('s'), S.mode); else showStart();
requestAnimationFrame(ts => { S.last = ts; requestAnimationFrame(frame); });
if (Q.get('auto')) setTimeout(() => auto(Q.get('auto')), 300);
