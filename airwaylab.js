// Airway Lab page: draws the patient and the kit from the engine, runs the guide glow, grades and saves.
import * as PF from './platform.js';
import { AirSim, SCENARIOS, NUM, PLAY, ITEMS, ZONES, zoneOf, sgaBand, casePolicy, callCard, taskLine, attemptRow } from './airwaylab-engine.js';

const $ = id => document.getElementById(id);
const qs = sel => document.querySelector(sel);
const Q = new URLSearchParams(location.search);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtT = s => { s = Math.max(0, Math.floor(s || 0)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const store = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } } };
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const txt = (el, s) => { if (el.textContent !== s) el.textContent = s; };
const cap1 = s => s.charAt(0).toUpperCase() + s.slice(1);
const handName = id => (id === 'nrb' ? 'Non-rebreather' : ITEMS[id].name);

const DEEP = { v: Q.get('v'), seed: Q.has('seed') ? +Q.get('seed') : null };   // from a shared link: used for the first call only
const S = { sim: null, scn: null, n: 0, mode: Q.get('mode') === 'exam' ? 'exam' : 'guided', speed: 1, turbo: clamp(+Q.get('turbo') || 1, 1, 16), sheet: null, sheetSig: '', hint: null, sound: store.get('airwaylab-sound', '1') === '1',
  accum: 0, last: 0, uiT: 0, done: true, fromScript: false, tab: 'o2', seen: 0, attn: 0, lines: [], msg: '', hold: null, skipClick: null, nextBeep: 0, wantEl: null, opener: null };

// ---------------------------------------------------------------- parts drawn once
const GA = psi => 135 + 270 * clamp(psi, 0, 2500) / 2500;                       // gauge: where on the dial a pressure sits, degrees clockwise from 3 o'clock
const P = (r, deg, c) => { const a = deg * Math.PI / 180; return [c + r * Math.cos(a), c + r * Math.sin(a)]; };
function buildKit() {
  let t = ''; for (let psi = 0; psi <= 2500; psi += 100) { const maj = psi % 500 === 0, a = P(maj ? 40 : 44, GA(psi), 62), b = P(50, GA(psi), 62); t += `<path${maj ? ' class="maj"' : ''} d="M${a[0].toFixed(1)} ${a[1].toFixed(1)}L${b[0].toFixed(1)} ${b[1].toFixed(1)}"/>`; }
  $('gTicks').innerHTML = t;
  const r0 = P(47, GA(0), 62), r1 = P(47, GA(NUM.residualPsi), 62); $('gRed').setAttribute('d', `M${r0[0].toFixed(1)} ${r0[1].toFixed(1)}A47 47 0 0 1 ${r1[0].toFixed(1)} ${r1[1].toFixed(1)}`);
  $('gNums').innerHTML = [0, 500, 1000, 1500, 2000, 2500].map(psi => { const p = P(30, GA(psi), 62); return `<span style="left:${(p[0] / 124 * 100).toFixed(1)}%;top:${(p[1] / 124 * 100).toFixed(1)}%">${psi / 100}</span>`; }).join('');
  let k = ''; for (let i = 0; i < 12; i++) { const a = P(34, i * 30, 50), b = P(43, i * 30, 50); k += `<path d="M${a[0].toFixed(1)} ${a[1].toFixed(1)}L${b[0].toFixed(1)} ${b[1].toFixed(1)}"/>`; }
  $('knurl').innerHTML = k;
  const art = { opa: n => `<path class="kart o" d="M5 5h${6 + n * 3}c8 0 12 5 13 13"/>`, npa: n => `<path class="kart n" d="M6 4v14M6 11h${20 + n * 4}"/>`, sga: n => `<path class="kart s" d="M4 6h${12 + n * 2}c6 0 9 4 10 9"/><ellipse class="kart s" cx="${28 + n * 2}" cy="16" rx="5" ry="3.500"/>` };
  $('roll').innerHTML = ['opa80', 'opa90', 'opa100', 'npa6', 'npa7', 'npa8', 'sga3', 'sga4', 'sga5'].map((id, i) => { const it = ITEMS[id]; return `<button type="button" class="kit" data-w="take:${id}" data-item="${id}" aria-label="${esc(it.name)}"><svg viewBox="0 0 40 22" aria-hidden="true">${art[it.kind](i % 3)}</svg><span>${it.kind === 'opa' ? 'Oral ' + it.size + ' mm' : it.kind === 'npa' ? 'Nasal ' + it.size + ' mm' : 'Airway tube ' + it.size}</span><b></b></button>`; }).join('');
}

// ---------------------------------------------------------------- the board
function drawCalls() {
  $('calls').innerHTML = SCENARIOS.map((sc, i) => {
    const c = callCard(sc, i + 1, S.mode), exam = S.mode === 'exam';       // a test shows the call number and the dispatch line only
    return `<li><button type="button" class="bedrow" data-id="${sc.id}"><span class="tag">CALL<b>${i + 1}</b></span><span>${exam ? `<span class="nm">${esc(c.line)}</span>` : `<span class="nm">${esc(c.title)}${c.adv ? '<em>Advanced</em>' : ''}</span><span class="ln">${esc(c.line)}</span><span class="tp">${esc(c.sub)}</span>`}</span><span class="best" data-best="${sc.id}"></span></button></li>`;
  }).join('');
}
function drawBests() {
  PF.listAttempts().then(({ rows }) => {
    SCENARIOS.forEach(sc => {
      const mine = rows.filter(r => r.patient === 'air:' + sc.id && (S.mode !== 'exam' || r.mode === 'exam')), cell = qs(`[data-best="${sc.id}"]`); if (!cell) return;
      if (!mine.length) { cell.textContent = ''; return; }
      const best = mine.reduce((a, r) => (r.pct > a.pct ? r : a), mine[0]);
      cell.className = 'best' + (best.passed ? '' : ' no'); cell.innerHTML = `<b>${best.pct}%</b>best`;
    });
  }).catch(() => {});
}
function setMode(m) {
  const was = S.mode; S.mode = m === 'exam' ? 'exam' : 'guided';
  document.querySelectorAll('.modesw button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === S.mode)));
  $('modeLine').textContent = S.mode === 'guided' ? 'Pick a call. Follow the glow.' : 'Pick a call. No guide. Scored and saved.';
  if (was !== S.mode || !$('calls').firstChild) { drawCalls(); drawBests(); }
}
function setUrl(id) {
  // In a test the address shows the call number, never the name of the problem.
  try { const u = new URL(location.href); if (id) { u.searchParams.set('s', S.mode === 'exam' ? String(SCENARIOS.findIndex(x => x.id === id) + 1) : id); u.searchParams.set('mode', S.mode); } else { u.searchParams.delete('s'); u.searchParams.delete('mode'); } ['v', 'seed', 'auto', 'clicks'].forEach(k => u.searchParams.delete(k)); history.replaceState(null, '', u); } catch (e) { /* file: or sandboxed */ }
}
function showStart() {
  S.sim = null; S.done = true; closeSheet(true); $('debrief').hidden = true; $('call').hidden = true; $('start').hidden = false;
  setMode(S.mode); setUrl(null); drawBests(); window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- a call
function begin(id, mode, opts) {
  opts = opts || {};
  const idx = SCENARIOS.findIndex(s => s.id === id); if (idx < 0) return showStart();
  const scn = SCENARIOS[idx];
  closeSheet(true); $('debrief').hidden = true; setMode(mode || S.mode);
  S.scn = scn; S.n = idx + 1; S.fromScript = !!opts.fromScript;
  // A test attempt takes its variant and seed from chance alone: a link cannot choose the problem. Scripted runs may pin both.
  const pol = casePolicy({ mode: S.mode, scripted: S.fromScript, v: opts.variant || DEEP.v, seed: opts.seed != null ? opts.seed : DEEP.seed });
  const sim = S.sim = new AirSim(id, { seed: pol.seed != null ? pol.seed : Math.floor(Math.random() * 2147483647), variant: pol.variant, mode: S.mode, guided: S.mode === 'guided' }); DEEP.v = DEEP.seed = null;
  Object.assign(S, { accum: 0, done: false, seen: sim.saysBase + sim.says.length, attn: sim.attn, lines: [], msg: '', hold: null, skipClick: null, nextBeep: 0, sheetSig: '', wantEl: null });
  setSpeed(1); setTab(sim.mask || (sim.on && sim.on.sga) ? 'bag' : 'o2');
  $('caseName').innerHTML = `${esc(callCard(scn, S.n, S.mode).title)}<small>${S.mode === 'guided' ? 'Practice' : 'Test'}</small>`;
  $('stage').classList.toggle('nopt', !sim.pt); $('checkCard').hidden = !sim.sheet;
  $('log').innerHTML = ''; $('finding').className = '';
  $('start').hidden = true; $('call').hidden = false; $('autoOut').hidden = !Q.has('auto');
  setUrl(id); window.scrollTo(0, 0);
  finding(sim.brief());
  if (pol.track) PF.track('airway_start', { s: id, mode: S.mode });
  refresh();
}
function setSpeed(n) { S.speed = n; document.querySelectorAll('#speed button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.s === n))); }
function setTab(t) { S.tab = t; document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === t))); document.querySelectorAll('.tray').forEach(x => x.classList.toggle('off', x.dataset.tray !== t)); }
function finding(text, cls) {
  if (!text) return;
  const box = $('finding'), p = box.firstElementChild; box.className = cls || ''; p.textContent = text;
  p.classList.remove('new'); if (!calm()) { void p.offsetWidth; p.classList.add('new'); }
  if (cls === 'no' || S.lines[0] === text) return;
  S.lines.unshift(text); S.lines.length = Math.min(S.lines.length, 5);
  $('log').innerHTML = S.lines.map(l => `<li>${esc(l)}</li>`).join('');
}

// ---------------------------------------------------------------- sound: the oximeter's beep, made here
let ac = null;
// Browsers only allow sound after a real tap or key press, so the context is made there and nowhere else.
function unlockAudio() { if (!S.sound) return; try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); } catch (e) { ac = null; } }
function beep(freq) {
  if (!ac || ac.state !== 'running') return;
  const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime; o.type = 'sine'; o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
  o.connect(g).connect(ac.destination); o.start(t); o.stop(t + 0.1);
}

// ---------------------------------------------------------------- pressing things
const HOLD = { bag: ['bagDown', 'bagUp'], suck: ['suckDown', 'suckUp'], fill: ['fillDown', 'fillUp'] };
function refuse(r) { if (r && !r.ok) { S.msg = r.text; finding(r.text, 'no'); return true; } S.msg = ''; return false; }
function press(w) {
  const sim = S.sim; if (!sim || S.done) return;
  if (w === 'sheet:close') { closeSheet(); glow(); return; }
  if (w.startsWith('zone:')) { S.msg = ''; sim.act('reach:' + w.slice(5)); openSheet({ kind: 'zone', zone: w.slice(5) }); return; }   // the hand is on its way: the patient's clocks know
  if (w === 'finish') { S.msg = ''; openSheet({ kind: 'finish' }); return; }                                                          // Finish always asks first
  if (w === 'finish!') return doFinish();
  const base = w.split(':')[0], r = sim.act(w);
  if (!refuse(r)) {
    if (zoneOf(base) || w === 'key:ok') closeSheet();
    if (base === 'fld') openSheet({ kind: 'keys' });
  }
  if (sim.over) return finishCase();
  refresh();
}
function doFinish() { const sim = S.sim; if (!sim || S.done) return; endHold(); sim.act('finish'); finishCase(); }
// Press and hold: the bag, the suction catheter, the thumb on the reservoir valve. A key press or a scripted click gives one standard action instead.
function startHold(b, pid) {
  const sim = S.sim, kind = b.dataset.hold; if (!sim || S.done || S.hold || !HOLD[kind]) return;
  S.skipClick = b;
  if (refuse(sim.act(HOLD[kind][0]))) { refresh(); return; }
  S.hold = { el: b, kind, until: null, pid: pid == null ? null : pid }; b.classList.add('hold'); setSpeed(1);
  if (typeof pid === 'number') try { b.setPointerCapture(pid); } catch (e) { /* older browsers */ }
  refresh();
}
function endHold() {
  const h = S.hold, sim = S.sim; if (!h) return; S.hold = null; h.el.classList.remove('hold');
  if (sim && !sim.over) { sim.act(HOLD[h.kind][1]); if (h.kind === 'suck') closeSheet(); }
  setTimeout(() => { S.skipClick = null; }, 60); S.heldEl = h.el; S.heldAt = performance.now();
  if (sim && !S.done) refresh();
}

// ---------------------------------------------------------------- sheets: what hands can do at one place, the number pad, finish
const XBTN = '<button type="button" class="sh-x" data-w="sheet:close" aria-label="Close"><svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l10 10M12 2 2 12"/></svg></button>';
function openSheet(sh) {
  const a = document.activeElement; if (!S.sheet) S.opener = a && a !== document.body && !$('sheet').contains(a) ? a : null;
  if (sh.kind === 'finish' && S.sim) S.sim.act('finishAsk');                       // the end of the call is judged from this tap, not from the second one
  S.sheet = sh; S.sheetSig = ''; drawSheet(); $('sheet').hidden = false; if (!S.fromScript) $('sheet').focus({ preventScroll: true }); glow();
}
// Closing a sheet hands the keyboard back to the button that opened it.
function closeSheet(quiet) {
  const was = S.sheet, op = S.opener; S.sheet = null; S.sheetSig = ''; S.opener = null; $('sheet').hidden = true;
  if (was && was.kind === 'finish' && S.sim && !S.sim.over) S.sim.act('finishNo');
  if (was && !quiet && !S.fromScript && op && op.isConnected && op.getClientRects().length) op.focus({ preventScroll: true });
}
function drawSheet() {
  const sh = S.sheet, sim = S.sim, box = $('sheet'); if (!sh || !sim) return;
  if (S.hold && box.contains(S.hold.el)) return;                      // never redraw under a finger
  let sig, html;
  if (sh.kind === 'zone') {
    const acts = ZONES[sh.zone].acts.filter(a => sim.shows(a)), inHand = sim.hand ? handName(sim.hand) : '';
    sig = ['z', sh.zone, acts.map(a => sim.actLabel(a)).join(), S.msg, inHand].join('|');
    html = `<div class="sh-h"><h2 id="shTitle">${esc(ZONES[sh.zone].label)}</h2>${XBTN}</div>${S.msg ? `<p class="sh-msg">${esc(S.msg)}</p>` : ''}${sh.zone === 'mouth' ? `<p class="sh-p">${inHand ? 'In your hand: ' + esc(inHand) + '.' : 'Your hands are empty.'}</p>` : ''}
      <div class="opts">${acts.map(a => `<button type="button" class="opt" data-w="${a}"${a === 'suction' ? ' data-hold="suck"' : ''}><span>${esc(sim.actLabel(a))}</span>${a === 'suction' ? '<em id="sucSec"></em>' : ''}</button>`).join('')}</div>`;
  } else if (sh.kind === 'keys') {
    const f = sim.sheet.field; if (!f) { closeSheet(); return; }
    sig = ['k', f, sim.sheet.buf, S.msg].join('|');
    html = `<div class="sh-h"><h2 id="shTitle">${f === 'psi' ? 'Gauge pressure' : 'Minutes left'}</h2>${XBTN}</div>${S.msg ? `<p class="sh-msg">${esc(S.msg)}</p>` : ''}
      <div class="kdisp"><span>${esc(sim.sheet.buf)}</span><small>${f === 'psi' ? 'psi' : 'min'}</small></div>
      <div class="pad3">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(d => `<button type="button" data-w="key:d${d}">${d}</button>`).join('')}<button type="button" class="clr" data-w="key:clear">Clear</button><button type="button" data-w="key:d0">0</button><button type="button" class="ent" data-w="key:ok">OK</button></div>`;
  } else {
    const h = S.hint, more = S.mode === 'guided' && h && !h.fin;
    sig = 'f' + (more ? 1 : 0);
    html = `<div class="sh-h"><h2 id="shTitle">Finish this call?</h2>${XBTN}</div><p class="sh-p">${more ? 'The guide still has steps for you. ' : ''}The call ends here. Then you see your score.</p>
      <div class="sh-row"><button type="button" class="sbtn" data-w="sheet:close">Keep going</button><button type="button" class="sbtn go" data-w="finish!">Finish</button></div>`;
  }
  if (sig !== S.sheetSig) { S.sheetSig = sig; box.innerHTML = html; }
}

// ---------------------------------------------------------------- drawing from the engine
const POS = { supine: 'On the back', side: 'On the side, seen from above', sit: 'Sitting up', stand: 'Standing' };
const AVPU = { A: 'Awake', V: 'Answers to voice', P: 'Moves to pinch', U: 'No response' };
const WAVE = 'M0 26h8c2-17 3-19 6-19h12c2 0 3 19 4 19h14c2-17 3-19 6-19h12c2 0 3 19 4 19h14c2-17 3-19 6-19h8';
function drawPatient(sim) {
  const p = sim.pt, on = sim.on, v = $('view'), up = p.pos === 'sit' || p.pos === 'stand', bvm = sim.mask || !!on.sga;
  const cls = ['c-' + sim.colour(), p.He === 'She' ? 'f' : '', p.age < 45 ? 'young' : '', up ? 'up' : '', p.pos === 'sit' ? 'sit' : '', p.pos === 'side' ? 'side' : '', p.pos === 'supine' && p.head !== 'neutral' ? 'h-' + p.head : '', on.opa ? 'opa' : '', on.npa ? 'npa' : '', on.sga ? 'sga' : '', on.strap ? 'strap' : '',
    on.dev === 'cannula' ? 'can' : '', on.dev === 'nrb' ? 'nrb' : '', bvm ? 'bvm' : '', sim.mask ? 'onmask' : '', sim.busy && sim.busy.kind === 'suction' ? 'suc' : '', p.fluid > 0.15 ? 'vom' : '', on.probe ? 'probe' : '', on.co2 && bvm ? 'co2' : ''].filter(Boolean).map(c => 'v-' + c).join(' ');
  if (v.className !== cls) v.className = cls;
  const eye = p.avpu === 'A' || p.avpu === 'V' ? 'M66 73a3 2.200 0 1 0 6 0a3 2.200 0 1 0-6 0' : 'M66 74c2 2 5 2 7 0'; if ($('eye').getAttribute('d') !== eye) $('eye').setAttribute('d', eye);
  $('nrbRes').style.transform = `scale(1, ${(0.3 + 0.7 * sim.kit.nrbFill).toFixed(2)})`;
  const chips = [`<span>${POS[p.pos] || ''}</span>`];
  if (sim.known.avpu) chips.push(`<span>${AVPU[sim.known.avpu]}</span>`);
  if (p.pos === 'supine' && p.head !== 'neutral') chips.push(`<span class="you">${p.head === 'tilt' ? 'Head tilted' : 'Jaw thrust'}</span>`);
  const ch = chips.join(''); if ($('chips').innerHTML !== ch) $('chips').innerHTML = ch;
  // signs a provider sees and hears
  const r = sim.rr();
  txt($('sCol'), cap1(sim.colour())); txt($('sRate'), p.arrest || !(r > 0) ? 'None' : p.fb >= 1 ? 'No air moving' : r + ' a minute'); txt($('sChest'), sim.chest()); txt($('sSound'), sim.heard());
  // oximeter: a number only once the probe has settled, and it trails the patient
  const sp = sim.spo2(), ox = $('oxi');
  ox.className = !on.probe ? 'off' : sp == null ? '' : 'read' + (sp < NUM.spo2Crit ? ' crit' : sp < NUM.spo2Target ? ' lowsat' : '');
  txt($('oxiN'), sp == null ? '--' : String(sp));
  txt($('oxiPr'), sp != null ? 'Pulse ' + sim.pulseShown() : sim.known.pulse != null ? (sim.known.pulse > 0 ? 'Pulse ' + sim.known.pulse + ', felt' : 'No pulse felt') : !on.probe ? 'Oximeter off' : p.arrest ? 'No reading' : 'Reading');
  ox.setAttribute('aria-label', 'Pulse oximeter' + (sp != null ? ': ' + sp + ' percent' : ''));
  // carbon dioxide monitor: only with the adapter in line
  const e = sim.etco2(); $('capno').hidden = !e;
  if (e) { txt($('capN'), String(e.v)); const d = e.wave ? WAVE : 'M0 26h96'; if ($('capWave').getAttribute('d') !== d) $('capWave').setAttribute('d', d); }
  // something that takes time
  const b = sim.busy, bz = $('busy'); bz.hidden = !b;
  if (b) { txt(bz.firstElementChild, b.text + (b.hold ? ' ' + Math.floor(sim.t - b.t0) + ' s' : '')); bz.lastElementChild.style.width = b.until != null ? clamp((sim.t - b.t0) / Math.max(0.1, b.until - b.t0) * 100, 0, 100).toFixed(0) + '%' : '0'; }
  const ss = $('sucSec'); if (ss) txt(ss, b && b.kind === 'suction' ? Math.floor(sim.t - b.t0) + ' s' : 'hold');
}
function drawCheck(sim) {
  const sh = sim.sheet, T = sim.task;
  txt($('ckJob'), `Job: ${T.flow} L/min for at least ${T.need} minutes.`); txt($('ckRes'), `Keep ${NUM.residualPsi} psi in reserve.`);
  [['ckPsi', 'psi'], ['ckMin', 'min']].forEach(([id, f]) => { const el = $(id), live = sh.field === f; txt(el, live ? sh.buf : sh[f] == null ? '' : String(sh[f])); el.classList.toggle('live', live); });
  $('ckKeep').classList.toggle('on', sh.decide === 'keep'); $('ckSwap').classList.toggle('on', sh.decide === 'swap');
  $('ckKeep').setAttribute('aria-pressed', String(sh.decide === 'keep')); $('ckSwap').setAttribute('aria-pressed', String(sh.decide === 'swap'));
}
function drawO2(sim) {
  const k = sim.kit, on = sim.on, g = sim.gauge, R = sim.rec;
  txt($('cylSize'), 'Size ' + k.cyl.size); txt($('cylFac'), String(k.cyl.factor));
  $('cyl').classList.toggle('regoff', !k.reg.on); $('cyl').classList.toggle('leak', sim.leaking());
  $('valve').classList.toggle('open', k.valve); txt($('valveCap'), k.valve ? 'Valve open' : 'Valve closed'); $('valve').setAttribute('aria-pressed', String(k.valve));
  $('needle').style.transform = `rotate(${(GA(g) - 270).toFixed(1)}deg)`;
  $('gauge').setAttribute('aria-label', `Pressure gauge. Needle near ${Math.round(g / 100) * 100} psi`);
  txt($('flowNum'), String(k.flow)); $('knob').style.transform = `rotate(${NUM.flows.indexOf(k.flow) * 24}deg)`;
  const st = (id, text, cls) => { const el = $(id); txt(el.querySelector('b'), text); el.classList.toggle('on', cls === 'on'); el.classList.toggle('warn', cls === 'warn'); };
  st('bHandle', k.reg.on ? 'on, tight' : 'lifted off', k.reg.on ? 'on' : 'warn');
  st('bWasher', R.washerT != null ? 'checked' : k.reg.on ? 'out of sight' : 'not checked', R.washerT != null ? 'on' : '');
  st('bSpare', k.spare.psi >= 1900 ? 'full' : k.spare.psi < 30 ? 'empty' : 'part used', '');
  $('portCan').classList.toggle('on', k.tube === 'cannula'); $('portNrb').classList.toggle('on', k.tube === 'nrb');
  $('portCan').setAttribute('aria-pressed', String(k.tube === 'cannula')); $('portNrb').setAttribute('aria-pressed', String(k.tube === 'nrb'));
  $('resArt').style.transform = `scale(${(0.35 + 0.65 * k.nrbFill).toFixed(2)}, ${(0.4 + 0.6 * k.nrbFill).toFixed(2)})`;
  const dev = (id, extra) => { const el = qs(`.pick[data-item="${id}"]`), inH = sim.hand === id, onF = on.dev === id; el.classList.toggle('inhand', inH); el.classList.toggle('placed', onF); txt(el.querySelector('b'), inH ? 'in your hand' : onF ? 'on the face' : extra || 'in the kit'); };
  dev('cannula'); dev('nrb', k.nrbFill >= 0.8 ? 'reservoir full' : k.nrbFill > 0.05 ? 'reservoir part full' : 'reservoir flat');
}
function drawBag(sim) {
  const k = sim.kit, on = sim.on, lb = sim.lastBreath, m = sim.mode2, f = sim.o2To('bvm'), bv = $('bvm');
  bv.classList.toggle('maskoff', !sim.mask && !on.sga); bv.classList.toggle('tube', !!on.sga); bv.classList.toggle('o2', k.tube === 'bvm'); bv.classList.toggle('o2on', f > 0); bv.classList.toggle('co2', on.co2);
  txt($('capMask'), on.sga ? 'Bag on the tube' : !sim.mask ? 'Mask off the face' : m === 'duo' ? 'On the face, two hands' : m === 'partner' ? 'On the face, partner' : 'On the face, one hand');
  // While the bag is squeezed, and just after, the caption under it says what the chest does: on a small phone the patient may be off screen.
  const live = sim.sq || (lb && sim.t - lb.t < 3);
  txt($('capBag'), live && (sim.mask || on.sga) ? 'Chest: ' + sim.chest().toLowerCase() : m === 'partner' ? 'Your partner squeezes' : m === 'duo' ? 'Hold: partner squeezes' : 'Press and hold to squeeze'); $('capBag').classList.toggle('live', !!live);
  txt($('capPort'), k.tube === 'bvm' ? (f > 0 ? `Oxygen ${f} L/min` : 'Tube on, no flow') : 'No oxygen tube');
  const st = (id, name, text, cls) => { const el = $(id); if (name) txt(el.querySelector('span'), name); txt(el.querySelector('b'), text); el.classList.toggle('you', cls === 'you'); el.classList.toggle('on', cls === 'on'); };
  st('bDuo', '', m === 'duo' ? 'you seal, partner squeezes' : 'off', m === 'duo' ? 'you' : '');
  st('bHand', m === 'partner' ? 'Take the bag back' : 'Partner takes the bag', m === 'partner' ? 'your partner has it' : 'you have the bag', m === 'partner' ? 'you' : '');
  st('bCo2', '', on.co2 ? 'in line' : 'in the kit', on.co2 ? 'on' : ''); st('bStrap', '', on.strap ? 'strapped' : on.sga ? 'not strapped' : 'no tube in', on.strap ? 'on' : '');
  // Practice shows how many good breaths the call wants; a test shows the count alone.
  const g = sim.goal(), cnt = `Good breaths: ${g.n}${S.mode === 'guided' && g.of ? ' of ' + g.of : ''}`;
  txt($('goodN'), cnt); $('goodN').classList.toggle('met', !!g.of && g.n >= g.of);
  txt($('bagLine'), lb ? `Last squeeze: ${Math.max(0, Math.floor(sim.t - lb.t))} s ago.` : 'No breaths given yet.');
}
const FIT = d => (d === 0 ? 'fits' : d < 0 ? 'too short' : 'too long');
function drawAir(sim) {
  const k = sim.kit, on = sim.on, p = sim.pt, R = sim.rec;
  $('sucUnit').classList.toggle('on', k.suction); $('sucUnit').classList.toggle('used', R.passes.length > 0);
  const st = (id, text, cls) => { const el = $(id); txt(el.querySelector('b'), text); el.classList.toggle('on', cls === 'on'); };
  st('bSuc', k.suction ? 'on' : 'off', k.suction ? 'on' : ''); st('bProbe', on.probe ? 'on a finger' : 'in the kit', on.probe ? 'on' : '');
  st('bLube', sim.hand && sim.lubed[sim.hand] ? 'on it' : 'sachet', ''); st('bRadio', R.backup != null ? 'backup called' : 'call backup', R.backup != null ? 'on' : '');
  document.querySelectorAll('#trayAir .kit').forEach(el => {
    const id = el.dataset.item, it = ITEMS[id], inH = sim.hand === id;
    const placed = (it.kind === 'opa' && on.opa === it.size) || (it.kind === 'npa' && on.npa === it.size) || (it.kind === 'sga' && on.sga && on.sga.size === it.size);
    let s = inH ? 'in your hand' : placed ? (it.kind === 'npa' ? 'in the nose' : 'in the mouth') : '';
    if (!s) {
      if (it.kind === 'nalox') s = k.nalox ? `${k.nalox.route === 'in' ? 'nasal spray' : 'for muscle'}, ${k.nalox.left} left` : '';
      else if (it.kind === 'suction') s = sim.measured[id] ? 'depth marked' : 'in the kit';
      else if (sim.measured[id] && p) s = FIT(it.size - p.size[it.kind]) + (sim.lubed[id] ? ', lubricated' : '');
      else if (sim.lubed[id]) s = 'lubricated';
      else s = it.kind === 'sga' ? sgaBand(it.size) : '';
    } else if (inH && sim.measured[id] && p && (it.kind === 'opa' || it.kind === 'npa')) s = FIT(it.size - p.size[it.kind]) + ', in hand';
    el.classList.toggle('inhand', inH); el.classList.toggle('placed', !!placed); txt(el.querySelector('b'), s);
  });
}
function refresh() {
  const sim = S.sim; if (!sim) return;
  // what was seen and heard since the last look
  const total = sim.saysBase + sim.says.length;
  if (total > S.seen) { const fresh = sim.says.slice(Math.max(0, S.seen - sim.saysBase)), bad = sim.attn !== S.attn; S.seen = total; S.attn = sim.attn; fresh.forEach((l, i) => finding(l, bad && i === fresh.length - 1 ? 'bad' : '')); }
  const left = sim.timeLeft, ck = $('clock'); txt(ck.firstElementChild, fmtT(left)); ck.classList.toggle('low', left < 60); ck.classList.toggle('held', sim.held); $('paused').hidden = !sim.held;
  if (sim.pt) { drawPatient(sim); drawBag(sim); drawAir(sim); }
  if (sim.sheet) drawCheck(sim);
  drawO2(sim);
  const hn = $('handName'); txt(hn, sim.hand ? handName(sim.hand) : 'Nothing'); hn.classList.toggle('none', !sim.hand); $('putDown').hidden = !sim.hand;
  if (S.sheet) { if (S.sheet.kind === 'keys' && !sim.sheet.field) closeSheet(); else drawSheet(); }
  glow();
  const g = $('guide'), h = S.hint;
  if (S.mode === 'guided') { g.className = h && h.wait ? 'wait' : ''; txt($('guideText'), h ? h.t : ''); } else { g.className = 'task'; txt($('guideText'), taskLine(S.scn, S.mode)); }
}
// Smooth parts: the chest and the bag move every frame.
const RISE = 0.3;                                                                // how far the drawn chest lifts for one full breath, as a share of its height
function tick() {
  const sim = S.sim, p = sim && sim.pt; if (!p) return;
  const lb = sim.lastBreath, q = sim.sq; let rise = 0, squeeze = 0;
  if (q) { const e = sim.t - q.t0; rise = sim.lift(); squeeze = (q.hand ? Math.max(sim.squeezeOut(e), sim.stdOut() * Math.min(1, e / NUM.squeezeGoodSec[0])) : sim.stdOut() * Math.min(1, e / NUM.breathSec)) / NUM.bagMl; }   // the chest comes up under your hand
  else if (lb && sim.t - lb.t < 2.2) { const ph = (sim.t - lb.t) / 1.2; rise = lb.lung / p.vt * clamp(1 - ph, 0, 1); }
  else if (!p.arrest && p.fb < 1 && sim.rr() > 0 && !calm()) rise = 0.45 * p.depth * p.drive * (sim.patency() < 0.6 ? 0.35 : 0.8) * (0.5 + 0.5 * Math.sin(sim.t * sim.rr() / 60 * 2 * Math.PI));
  const tor = $('torso'); tor.classList.toggle('live', !!q || !!(lb && sim.t - lb.t < 2.2));
  tor.style.transform = `scaleY(${(1 + RISE * clamp(rise, 0, 1.8)).toFixed(3)})`;
  const sy = (1 - 0.5 * clamp(squeeze, 0, 1)).toFixed(3);
  $('figBag').style.transform = `scaleY(${sy})`; $('bagArt').style.transform = `scaleY(${sy})`;
}

// ---------------------------------------------------------------- the glow: the one control the guide wants next
function target(w, sim) {
  const sh = S.sheet, x = () => qs('#sheet .sh-x');
  if (w === 'speed') return S.speed === 1 ? $('sp6') : null;
  if (w === 'finish') return sh ? (sh.kind === 'finish' ? qs('#sheet [data-w="finish!"]') : x()) : $('finish');
  const base = w.split(':')[0], z = zoneOf(base);
  if (z) { if (sh && sh.kind === 'zone' && sh.zone === z) return qs(`#sheet [data-w="${w}"]`) || x(); return sh ? x() : qs(`#zones [data-w="zone:${z}"]`); }
  if (base === 'key') { if (sh && sh.kind === 'keys') return qs(`#sheet [data-w="${w}"]`); return sh ? x() : qs(`#checkCard [data-w="fld:${sim.sheet.field}"]`); }
  if (sh) return x();
  const el = qs(`#stage [data-w="${w}"]`); if (!el) return null;
  const tray = el.closest('.tray');
  if (tray && tray.classList.contains('off') && getComputedStyle(tray).display === 'none') return qs(`#tabs [data-tab="${tray.dataset.tray}"]`);
  return el;
}
function glow() {
  const sim = S.sim; let el = null;
  if (sim && !S.done && !sim.over) { const h = S.hint = sim.hint(); if (S.mode === 'guided' && h) { const w = sim.next(h); if (w) el = target(w, sim); } }
  document.querySelectorAll('.want').forEach(n => { if (n !== el) n.classList.remove('want'); });
  if (el && !el.classList.contains('want')) el.classList.add('want');
  // Keep it clear of the sticky top bar and off the bottom edge (the margins live in the style sheet).
  if (el && el !== S.wantEl) {
    const r = el.getBoundingClientRect(), box = el.closest('#sheet'), lim = box ? box.getBoundingClientRect() : { top: $('top').getBoundingClientRect().bottom + 6, bottom: innerHeight - 10 };
    if (r.bottom > lim.bottom || r.top < lim.top) el.scrollIntoView({ block: 'nearest', behavior: calm() || S.fromScript ? 'auto' : 'smooth' });
  }
  S.wantEl = el;
}

// ---------------------------------------------------------------- the clock
function frame(ts, fromTimer) {
  const dt = Math.min(0.25, Math.max(0, (ts - S.last) / 1000)); S.last = ts;
  const sim = S.sim;
  if (sim && !S.done) {
    S.accum = Math.min(S.accum + dt * S.speed * S.turbo, 0.6 * S.turbo * S.speed);
    let n = Math.floor(S.accum / 0.1); S.accum -= n * 0.1; const a0 = sim.attn;
    while (n-- > 0 && !sim.over) {
      sim.step(0.1);
      if (S.hold && S.hold.until != null && sim.t >= S.hold.until - 1e-6) endHold();     // a scripted squeeze lets go on time
      if (sim.attn !== a0) { setSpeed(1); S.accum = 0; break; }                    // anything that needs you brings the clock back to real time
      if (S.speed > 1 && S.mode === 'guided') { const h = sim.hint(); if (h && !(h.wait && h.want === 'speed')) { setSpeed(1); S.accum = 0; break; } }
    }
    if (sim.over) finishCase();
    else {
      tick();
      if (S.sound && ac && sim.pt && S.speed === 1 && S.turbo === 1 && !sim.held && ts >= S.nextBeep) { const sp = sim.spo2(); if (sp != null) { beep(420 + (sp - 70) * 13); S.nextBeep = ts + 60000 / clamp(sim.pt.hr, 30, 180); } }
      if (ts - S.uiT > 190 || sim.attn !== a0) { S.uiT = ts; refresh(); }
    }
  }
  if (!fromTimer) requestAnimationFrame(frame);
}
// If the browser stops painting while the page is still on show, keep the clock running.
setInterval(() => { const now = performance.now(); if (!document.hidden && now - S.last > 150) frame(now, true); }, 80);

// ---------------------------------------------------------------- debrief
function finishCase() {
  if (S.done) return;
  S.done = true; S.hold = null; closeSheet(true); document.querySelectorAll('.want, .hold').forEach(n => n.classList.remove('want', 'hold'));
  const sim = S.sim, scn = S.scn, r = sim.score(), idx = SCENARIOS.indexOf(scn), next = SCENARIOS[(idx + 1) % SCENARIOS.length], c = callCard(scn, S.n, S.mode);
  const head = r.reason === 'arrest' ? 'Patient lost' : r.reason === 'time' && !r.pass ? 'Out of time' : r.pass ? 'Pass' : 'Not yet';
  const li = i => `<li class="${i.got >= i.pts ? 'ok' : i.got > 0 ? 'part' : 'miss'}${i.crit && i.got < i.pts * 0.5 ? ' crit' : ''}"><span class="mk"></span><div><b>${esc(i.label)}</b><small>${esc(i.note)}</small></div><span class="pt">${i.got}/${i.pts}</span></li>`;
  const good = r.items.filter(i => i.got >= i.pts), bad = r.items.filter(i => i.got < i.pts);
  $('debriefCard').innerHTML = `<div class="grade ${r.pass ? 'pass' : 'fail'}"><div class="g">${r.letter}</div><div><h2 id="dbTitle">${head} · ${r.pct}%</h2><p>${esc(c.title)} · ${S.mode === 'guided' ? 'practice' : 'test'}${r.crits.length ? '<br>A critical item was missed. That fails the call.' : !r.pass ? '<br>80% passes.' : r.held ? `<br>Held at ${r.held.cap}% by: ${esc(r.held.label)}.` : ''}</p></div></div>
    <div class="stats"><div>Time<b>${fmtT(r.seconds)}</b></div><div>Lowest SpO₂ shown<b>${r.minSpo2 == null ? '–' : r.minSpo2 + '%'}</b></div></div>
    ${bad.length ? `<h3>To fix</h3><ul class="sc">${bad.map(li).join('')}</ul>` : ''}${good.length ? `<h3>Done right</h3><ul class="sc">${good.map(li).join('')}</ul>` : ''}
    <p class="pol">The numbers here are common teaching values. On the road, follow your own protocols.</p>
    <div id="savedNote"></div>
    <div class="db-row"><button type="button" class="sbtn go" id="again">Try again</button><button type="button" class="sbtn" id="next">Next call</button><button type="button" class="sbtn" id="all">All calls</button></div>`;
  $('debrief').hidden = false; $('debrief').scrollTop = 0;
  $('again').onclick = () => begin(scn.id, S.mode); $('next').onclick = () => begin(next.id, S.mode); $('all').onclick = showStart;
  if (!S.fromScript) setTimeout(() => { const b = $('again'); if (b) b.focus({ preventScroll: true }); }, 50);
  const pol = casePolicy({ mode: S.mode, scripted: S.fromScript });   // scripted runs are neither counted nor saved
  if (pol.track) PF.track('airway_finish', { s: scn.id, v: sim.variant, mode: S.mode, pct: r.pct, pass: r.pass, sec: r.seconds, why: r.reason });
  if (!pol.save) return;
  const note = $('savedNote'), shown = where => { if (S.sim !== sim || !$('savedNote')) return; if (where === 'account') note.innerHTML = 'Saved to your account. <a href="progress.html">Progress</a>'; else { note.innerHTML = 'Saved on this device. <button type="button" id="fbBtn">Send feedback</button>'; $('fbBtn').onclick = () => PF.openFeedback({ page: 'airwaylab', s: scn.id, v: sim.variant, mode: S.mode, pct: r.pct }); } };
  PF.saveAttempt(attemptRow(sim, S.mode)).then(res => shown(res.where)).catch(() => {});
}

// ---------------------------------------------------------------- follow the glow: a player that only clicks what glows
async function follow(spec, o) {
  o = o || {}; const parts = String(spec).split(':'), zz = ms => new Promise(r => setTimeout(r, ms)), steps = [];
  if (!o.resume) begin(parts[0], 'guided', { variant: parts[1], seed: o.seed == null ? 1 : o.seed, fromScript: true });
  if (!S.sim || S.mode !== 'guided') return { spec, stuck: 'unknown call' };
  S.fromScript = true;   // a run a script has touched is never counted or saved, even one a learner started
  const sim = S.sim, t0 = performance.now(), max = (o.maxSec || 300) * 1000; let idle = 0, clicks = 0;
  const add = s => { const l = steps[steps.length - 1]; if (l && l[0] === s) l[1]++; else steps.push([s, 1]); };
  const list = () => steps.map(s => s[0] + (s[1] > 1 ? ' x' + s[1] : ''));
  const mine = () => S.sim === sim && S.fromScript;                               // the learner quit, or started a call of their own: hands off
  const gone = () => ({ spec, left: true, stuck: 'the call was closed', steps: list() });
  while (!sim.over && performance.now() - t0 < max) {
    await zz(o.pace || 80); if (!mine()) return gone(); if (sim.over) break; glow();
    const n = [...document.querySelectorAll('.want')].find(x => x.getClientRects().length && !x.disabled), h = S.hint;
    if (n) {
      add((n.getAttribute('aria-label') || n.textContent || n.dataset.w || '').trim().replace(/\s+/g, ' ')); idle = 0;
      if (n.dataset.hold === 'bag') {                                               // the bag is pressed and held about a second, as a thumb would
        if (S.hold) continue;
        n.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, button: 0 }));
        if (S.hold) { S.hold.until = sim.t + (o.hold || 1); while (S.hold && mine() && !sim.over && performance.now() - t0 < max) await zz(8); if (!mine()) return gone(); } else S.skipClick = null;
      } else n.click(); if (o.clicks && ++clicks >= o.clicks) { refresh(); return { spec, stopped: clicks, steps: list() }; } continue;
    }
    if (h && h.wait) { idle = 0; continue; }
    if (++idle > 50) return { spec, stuck: 'nothing glows for: ' + (h ? h.t + ' [' + sim.next(h) + ']' : 'no hint'), steps: list() };
  }
  if (!mine()) return gone();
  if (!sim.over) return { spec, stuck: 'timeout at: ' + (S.hint ? S.hint.t : ''), steps: list() };
  if (!S.done) finishCase();
  const r = sim.score();
  return { spec, variant: sim.variant, pct: r.pct, letter: r.letter, pass: r.pass, reason: r.reason, simSeconds: r.seconds, minSpo2: r.minSpo2, lost: r.items.filter(i => i.got < i.pts).map(i => `${i.label} ${i.got}/${i.pts}`), steps: list() };
}
async function auto(what) {
  const seed0 = DEEP.seed; DEEP.seed = DEEP.v = null;
  const out = $('autoOut'), all = []; out.hidden = false;
  SCENARIOS.forEach(sc => (sc.variants || [null]).forEach(v => all.push(sc.id + (v ? ':' + v : ''))));
  const list = what === 'all' ? all : what.split(','), res = [];
  for (const spec of list) {
    const r = await follow(spec, { clicks: +Q.get('clicks') || 0, seed: seed0 != null ? seed0 : 1 }); res.push(r);
    if (r.stopped || r.left) { out.hidden = true; document.title = 'AIRWAY AUTO STOP ' + spec; return res; }
    out.textContent = res.map(x => `${x.spec}: ${x.stuck ? 'STUCK ' + x.stuck : `${x.pct}% ${x.letter} ${x.pass ? 'pass' : 'FAIL'} ${x.simSeconds}s ${x.lost.join('; ')}`}`).join('\n');
  }
  document.title = 'AIRWAY AUTO ' + (res.every(x => !x.stuck && x.pass && x.pct === 100) ? 'OK ' : 'FAIL ') + res.map(x => `${x.spec}=${x.stuck ? 'stuck' : x.pct}`).join(' ');
  out.dataset.json = JSON.stringify(res);
  return res;
}
window.__air = { follow, auto, begin, press, refresh, state: S, get sim() { return S.sim; }, get audio() { return ac ? ac.state : 'none'; } };

// ---------------------------------------------------------------- wiring
document.addEventListener('pointerdown', e => {
  if (e.isTrusted && e.pointerType === 'mouse') unlockAudio();           // a finger going down is not yet a gesture a browser accepts for sound; lifting it is
  const t = e.target.closest ? e.target : e.target.parentElement, b = t && t.closest('[data-hold]');
  if (b && !b.disabled && !(e.button > 0)) startHold(b, e.pointerId);
});
// Only the finger (or key) that started a squeeze can end it: a second finger lifting elsewhere does not.
['pointerup', 'pointercancel'].forEach(ev => document.addEventListener(ev, e => { if (ev === 'pointerup' && e.isTrusted) unlockAudio(); if (S.hold && S.hold.pid != null && e.pointerId !== S.hold.pid) return; endHold(); }));
window.addEventListener('blur', () => endHold());
// In Test the clock is real time: coming back to a hidden tab, the call has moved on by the time away (never past the time left).
let hidAt = null;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hidAt = performance.now(); endHold(); return; }
  const sim = S.sim, away = hidAt == null ? 0 : (performance.now() - hidAt) / 1000; hidAt = null; S.last = performance.now();
  if (!sim || S.done || sim.over || S.mode !== 'exam' || S.fromScript || away < 0.5) return;
  let n = Math.floor(Math.min(away, sim.timeLeft) / 0.1); while (n-- > 0 && !sim.over) sim.step(0.1);
  if (sim.over) finishCase(); else refresh();
});
document.addEventListener('contextmenu', e => { if (e.target.closest && e.target.closest('[data-hold]')) e.preventDefault(); });
document.addEventListener('click', e => {
  const t = e.target.closest ? e.target : e.target.parentElement; if (!t) return;
  const sp = t.closest('#speed button'); if (sp) { setSpeed(+sp.dataset.s); glow(); return; }
  const row = t.closest('.bedrow'); if (row) { begin(row.dataset.id, S.mode); return; }
  const md = t.closest('.modesw button'); if (md) { setMode(md.dataset.mode); return; }
  const tab = t.closest('#tabs button'); if (tab) { setTab(tab.dataset.tab); glow(); return; }
  const b = t.closest('[data-w]'); if (!b || b.disabled) return;
  if (b.dataset.hold && S.skipClick === b) { S.skipClick = null; return; }      // the press was already handled as a hold
  if (b.dataset.hold && ((S.hold && S.hold.el === b) || (S.heldEl === b && performance.now() - S.heldAt < 700))) return;                        // a held key repeats its click: the squeeze is already under way
  if (b.dataset.hold === 'bag' && S.mode === 'exam' && !S.fromScript) { S.msg = 'Press and hold the bag.'; refresh(); return; }   // in Test a breath is as long as you hold, never a ready-made one
  press(b.dataset.w);
});
// Enter or Space on a press-and-hold control is a hold: key down squeezes, key up lets go.
const holdKey = e => (e.key === 'Enter' || e.key === ' ') && e.target && e.target.closest && e.target.closest('[data-hold]');
document.addEventListener('keyup', e => { if (S.hold && S.hold.pid === 'key' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); endHold(); } });
// A keyboard works the number pad too: digits, Enter and Backspace.
document.addEventListener('keydown', e => {
  { const hb = holdKey(e); if (hb && !hb.disabled && !e.ctrlKey && !e.metaKey && !e.altKey) { if (e.isTrusted) unlockAudio(); e.preventDefault(); if (!e.repeat) startHold(hb, 'key'); return; } }
  if (e.isTrusted && (e.key === 'Enter' || e.key === ' ' || /^[0-9]$/.test(e.key))) unlockAudio();
  if (e.key === 'Escape' && S.sheet) { press('sheet:close'); return; }
  const sim = S.sim; if (!sim || sim.over || S.done || $('call').hidden || e.ctrlKey || e.metaKey || e.altKey) return;
  if (!S.sheet || S.sheet.kind !== 'keys') return;
  if (/^[0-9]$/.test(e.key)) { press('key:d' + e.key); e.preventDefault(); }
  else if (e.key === 'Backspace') { press('key:back'); e.preventDefault(); }
  else if (e.key === 'Enter' && sim.sheet.buf) { press('key:ok'); e.preventDefault(); }
});
$('quit').onclick = showStart;
$('sound').onclick = () => { S.sound = !S.sound; store.set('airwaylab-sound', S.sound ? '1' : '0'); $('sound').setAttribute('aria-pressed', String(S.sound)); if (S.sound) unlockAudio(); else if (ac) ac.suspend(); };
$('sound').setAttribute('aria-pressed', String(S.sound));

buildKit(); setMode(S.mode);
PF.mountChip($('acct'), { noProgress: false, pitch: 'Scores stay on this device. A free account keeps them everywhere.' });
const SCRIPTED = !!Q.get('auto');                                    // a scripted visit sends no usage events and saves nothing
if (casePolicy({ mode: S.mode, scripted: SCRIPTED }).track) PF.track('airway_open', { s: /^\d+$/.test(Q.get('s') || '') ? (SCENARIOS[+Q.get('s') - 1] || {}).id || null : Q.get('s') || null });
const FIRST = (q => { if (!q) return null; if (/^\d+$/.test(q)) { const sc = SCENARIOS[+q - 1]; return sc ? sc.id : null; } return SCENARIOS.some(s => s.id === q) ? q : null; })(Q.get('s'));   // a call by name, or by its number on the board
if (FIRST) begin(FIRST, S.mode, { fromScript: SCRIPTED }); else showStart();
requestAnimationFrame(ts => { S.last = ts; requestAnimationFrame(frame); });
if (Q.get('auto')) setTimeout(() => auto(Q.get('auto')), 300);
