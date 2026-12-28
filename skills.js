// Skill Checks: short drills on drawn equipment. All content and marking live in skills-data.js.
// URL options: ?d=dose|capno|monitor|timeout|count|gas  &mode=guided|exam  &track=anesthesia|emergency|nursing|respiratory|periop
// A track lists only the drills written for it (D.drillsFor). A drill asked for on a track that does not list it is played on one that does.
// For checking by eye or by script: &show=<pattern, family, fault, count-question or blood gas question id> pins one item, &seed=<n> fixes the round,
// &auto=1 plays the round with right answers and writes the result into the page title,
// &miss=<n> makes the first n answers wrong, &stop=<n> stops the autoplay after n actions, &t=<seconds> moves the trace clock on.
import * as D from './skills-data.js';
import * as PF from './platform.js';

const $ = id => document.getElementById(id);
const qs = new URLSearchParams(location.search);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } },
};
const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
const AUTO = qs.has('auto'), STOP = +qs.get('stop') || 0, MISS = +qs.get('miss') || 0, PIN = qs.get('show'), SEED = +qs.get('seed') || 0, T_OFF = +qs.get('t') || 0;
const SCRIPTED = D.scriptedRun(qs);   // &auto or &show: a check, not a learner. Nothing is saved and nothing is counted.
const count = (name, props) => { if (!SCRIPTED) PF.track(name, props); };
const C = { ecg: '#45e08a', pleth: '#4fd0f6', co2: '#f6c94f' };
const mod = (x, m) => ((x % m) + m) % m, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const fmtT = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
let touched = false;   // browsers refuse to vibrate before a real tap
const buzz = p => { try { if (touched && navigator.vibrate) navigator.vibrate(p); } catch (e) { /* no haptics */ } };
const validTrack = t => D.TRACKS.some(x => x.id === t) ? t : null;
const savedTrack = () => validTrack(store.get('orsim-skill-track'));   // the track the learner last picked themselves
const DRILL_TAG = { dose: 'Dose', capno: 'CO2', monitor: 'Monitor', timeout: 'Time-out', count: 'Count', gas: 'Blood gas' };
const ptsOf = it => it.pts || (it.kind === 'dose' ? it.asks.length : 2);   // points an item is worth
const padUp = it => it.kind === 'dose' || (it.kind === 'count' && S.step === 0);   // the number pad is on screen

const pick = {
  track: validTrack(qs.get('track')) || validTrack(store.get('orsim-skill-track')) || 'anesthesia',
  mode: qs.get('mode') === 'exam' || qs.get('mode') === 'guided' ? qs.get('mode') : store.get('orsim-skill-mode') === 'exam' ? 'exam' : 'guided',
};
let S = null, token = 0;   // S: the round in play

// ---------------------------------------------------------------- sound (off until the learner turns it on)
const sfx = (() => {
  let ctx = null, on = store.get('orsim-skill-snd', false) === true;
  const wake = () => { if (!on) return null; if (!ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; try { ctx = new AC(); } catch (e) { return null; } } if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return ctx; };
  function tone(f, dur, vol, when, type) {
    if (!on || !ctx || ctx.state !== 'running') return;
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + (when || 0); o.type = type || 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.012); g.gain.setValueAtTime(vol, t + Math.max(0.02, dur - 0.03)); g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + dur + 0.03);
  }
  const paint = () => { const b = $('snd'); b.setAttribute('aria-pressed', on ? 'true' : 'false'); b.classList.toggle('is-on', on); };
  return {
    get on() { return on; }, paint, wake,
    toggle() { on = !on; store.set('orsim-skill-snd', on); if (on) { wake(); setTimeout(() => tone(660, 0.09, 0.05), 60); } paint(); },
    alarm(pri) { if (pri === 'high') [0, 0.2, 0.4].forEach(w => tone(932, 0.13, 0.07, w, 'triangle')); else [0, 0.26].forEach(w => tone(698, 0.16, 0.05, w, 'triangle')); },
    pulse(spo2) { tone(330 + Math.max(0, (spo2 == null ? 90 : spo2) - 70) * 18, 0.05, 0.03); },
    right() { tone(880, 0.07, 0.04); tone(1320, 0.09, 0.04, 0.07); }, wrong() { tone(196, 0.16, 0.05, 0, 'square'); },
  };
})();
document.addEventListener('pointerdown', e => { if (e.isTrusted) touched = true; sfx.wake(); }, { passive: true });   // browsers only allow sound after a touch

// ---------------------------------------------------------------- start screen
const bk = k => { const u = PF.currentUser(); return k + (u && u.id ? '@' + String(u.id).slice(0, 8) : ''); };
const best = id => +store.get(bk('orsim-skill-best-' + id), 0) || 0;
function miniDose() { return `<span class="minilab"><i style="background:#f5e04a"></i><b>Propofol</b><strong>10 mg/mL</strong></span><span class="minipad">${'123456789'.split('').map(n => `<i>${n}</i>`).join('')}</span>`; }
// The two operating room drills are pictured with small drawn cards instead of a live trace.
function miniTimeout() { return ['LEFT', 'LEFT', 'RIGHT'].map((w, k) => `<span class="minidoc${k === 2 ? ' x' : ''}"><i></i><i></i><b>${w}</b></span>`).join(''); }
function miniCount() { return `<span class="minisheet"><i><em>Opening</em>10</i><i><em>Added</em>5</i><i><em>Found</em>14</i></span><span class="miniq">?</span>`; }
// The blood gas is pictured with a small slip: three values, two of them flagged.
function miniGas() { return `<span class="minislip"><b>Blood gas</b>${[['pH', '7.28', 'L'], ['PaCO2', '58', 'H'], ['HCO3', '24', '']].map(x => `<i><em>${x[0]}</em>${x[1]}<u>${x[2]}</u></i>`).join('')}</span>`; }
const MINI = { dose: miniDose, timeout: miniTimeout, count: miniCount, gas: miniGas };
function drawHome() {
  const drills = D.drillsFor(pick.track);
  $('trackPick').className = 'seg n' + D.TRACKS.length;
  $('trackPick').innerHTML = D.TRACKS.map(t => `<button type="button" data-track="${t.id}" aria-pressed="${t.id === pick.track}"${t.short ? ` aria-label="${esc(t.name)}"` : ''}>${esc(t.short || t.name)}</button>`).join('');
  $('modePick').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === pick.mode ? 'true' : 'false'));
  $('modeLine').textContent = (D.TRACKS.find(t => t.id === pick.track).who) + '. ' + (pick.mode === 'guided' ? 'Guided shows the answer after each question.' : 'Test gives no help. Score at the end.');
  const fresh = drills.find(d => !best(d.id));
  $('drills').className = 'drills n' + drills.length;
  $('drills').innerHTML = drills.map(d => `<button type="button" class="drill${fresh && fresh.id === d.id ? ' want' : ''}" data-drill="${d.id}">
    <span class="mini ${d.id}">${MINI[d.id] ? MINI[d.id]() : `<canvas data-mini="${d.id}"></canvas>`}</span>
    <span class="dn"><b>${esc(d.name)}</b><small>${esc(d.line)}</small></span>
    <span class="best${best(d.id) ? ' has' : ''}">${best(d.id) ? 'Best ' + best(d.id) + '%' : '10 items'}</span></button>`).join('');
  minis = null;
}
function show(id) { for (const k of ['home', 'play', 'end']) $(k).hidden = k !== id; document.body.classList.toggle('playing', id === 'play'); window.scrollTo({ top: 0, behavior: 'instant' }); }
function goHome() { token++; S = null; drawHome(); show('home'); }
$('trackPick').addEventListener('click', e => { const b = e.target.closest('[data-track]'); if (!b) return; pick.track = b.dataset.track; store.set('orsim-skill-track', pick.track); drawHome(); });
$('modePick').addEventListener('click', e => { const b = e.target.closest('[data-mode]'); if (!b) return; pick.mode = b.dataset.mode; store.set('orsim-skill-mode', pick.mode); drawHome(); });
$('drills').addEventListener('click', e => { const b = e.target.closest('[data-drill]'); if (b) start(b.dataset.drill); });
$('quit').onclick = goHome;
$('snd').onclick = () => sfx.toggle();

// ---------------------------------------------------------------- a round
// track: the track to play on, when it is not the one picked on the start screen (a link to a drill that track does not list).
function start(drill, pin, track) {
  const seed = SEED || (Date.now() % 2147483647) || 1; track = D.trackForDrill(drill, track || pick.track, savedTrack());
  S = { drill, track, mode: pick.mode, seed, items: D.genRound(drill, track, seed, { pin }), glossed: new Set(), gloss: '', holdUntil: 0, i: 0, pts: 0, max: 0, streak: 0, bestStreak: 0, token: ++token, t0: performance.now(), away: 0, hidAt: document.hidden ? performance.now() : null, done: false, wait: false, locked: false, model: null };
  S.max = S.items.reduce((a, it) => a + ptsOf(it), 0);
  count('skill_start', { drill, mode: S.mode, track: S.track });
  $('end').innerHTML = ''; show('play'); sfx.paint(); showItem();
}
const coached = () => S.mode === 'guided' && S.i < 2;
// A freshly drawn time-out or count screen ignores taps and keys for a moment, so the second half of a double tap
// cannot answer a screen that has not been read. (Each tap there is a whole point.)
const HOLD_MS = AUTO ? 0 : 400;
const hold = () => { S.holdUntil = performance.now() + HOLD_MS; };
const held = () => performance.now() < S.holdUntil;
const later = (ms, f) => { const t = S.token; setTimeout(() => { if (S && S.token === t && !S.done) f(); }, AUTO ? Math.min(ms, 20) : ms); };
function hud() {
  const ex = S.mode === 'exam';
  $('pips').innerHTML = S.items.map((it, k) => `<i class="${k === S.i && !S.done ? 'now' : ''} ${k < S.i || it.closed ? (ex ? 'seen' : it.full ? 'ok' : it.got ? 'part' : 'bad') : ''}"></i>`).join('');
  $('score').textContent = ex ? Math.min(S.items.length, S.i + 1) : S.pts; $('scoreOf').textContent = ex ? '/ ' + S.items.length : '/ ' + S.max;
  $('streak').parentNode.hidden = ex; $('streak').textContent = S.streak; $('streak').parentNode.classList.toggle('hot', S.streak >= 3);
}
function showItem() {
  const it = S.items[S.i]; S.step = 0; S.locked = false; S.wait = false; S.alarmAt = performance.now() + 900; it.got = 0; it.res = [];
  $('next').hidden = true; $('next').classList.remove('want'); $('fb').className = 'fb'; $('fb').innerHTML = '';
  $('stage').className = 'stage ' + it.kind;
  S.mid = false;
  if (it.kind === 'dose') mountDose(it); else if (it.kind === 'timeout') mountTimeout(it); else if (it.kind === 'count') mountCount(it); else if (it.kind === 'gas') mountGas(it); else mountPattern(it);
  hud();
}
function closeItem(it) {
  it.closed = true; it.full = it.got === ptsOf(it);
  S.streak = it.full ? S.streak + 1 : 0; S.bestStreak = Math.max(S.bestStreak, S.streak); hud();
  if (S.mode === 'guided') { S.wait = true; if (!padUp(it)) { $('next').hidden = false; $('next').classList.add('want'); $('next').textContent = S.i === S.items.length - 1 ? 'See your score' : 'Next'; } else padGlow(); }
  else later(160, nextItem);
}
function nextItem() {
  if (!S || S.done) return;
  if (S.mid) { S.mid = false; S.wait = false; S.step = 1; return renderCountStep(); }   // the count: number marked, now the question
  if (S.i >= S.items.length - 1) return finish(); S.i++; showItem();
}
$('next').onclick = () => { if (S && S.wait) nextItem(); };
// Time with the page hidden (phone locked, another tab) is not part of the round.
document.addEventListener('visibilitychange', () => { if (!S || S.done) return; const now = performance.now(); if (document.hidden) { if (S.hidAt == null) S.hidAt = now; } else if (S.hidAt != null) { S.away += now - S.hidAt; S.hidAt = null; } });
function mark(ok) { if (S.mode !== 'guided') return; if (ok) { buzz(12); sfx.right(); } else { buzz([28, 40, 28]); sfx.wrong(); } }
function flash(node, ok) { if (!node) return; node.classList.remove('ok', 'bad'); void node.offsetWidth; node.classList.add(ok ? 'ok' : 'bad'); }

// ---------------------------------------------------------------- capnograph and patient monitor
const num = (id, label, unit, cls) => `<div class="n ${cls}" id="box-${id}"><span>${label}${unit ? ' <i>' + unit + '</i>' : ''}</span><b id="n-${id}">--</b></div>`;
function mountPattern(it) {
  const d = it.def, cap = it.kind === 'capno';
  S.model = cap ? D.capnoModel(it.id, it.seed) : D.monitorModel(it.id, it.seed); S.tBase = performance.now() - T_OFF * 1000; S.numAt = -1e9; S.lastT = null;
  $('device').innerHTML = `<div class="mon ${it.kind}">
    <div class="hd"><i class="led"></i><b>${cap ? 'CO2' : 'Patient monitor'}</b><span class="grow"></span><i class="bell ${d.alarm || ''}" id="bell" title="Alarm"></i></div>
    <div class="screen"><canvas id="wave" aria-label="${cap ? 'Scrolling carbon dioxide trace' : 'Scrolling ECG, pulse and carbon dioxide traces'}" role="img"></canvas>
      <div class="nums">${cap ? num('et', 'EtCO2', 'mmHg', 'co2 big') + num('rr', 'RR', '/min', 'rr')
        : num('hr', 'HR', '/min', 'hr') + num('spo2', 'SpO2', '%', 'spo2') + `<div class="n bp" id="box-sys"><span>NIBP <i>mmHg</i></span><b id="n-bp">--/--</b><em id="n-map"></em></div>` + `<div class="pair">${num('rr', 'RR', '', 'rr')}${num('et', 'EtCO2', '', 'co2')}</div>`}</div></div>
    <div class="state"><span>${cap ? 'Scene' : 'Patient'}</span><b>${esc(D.sceneText(d, it.track))}</b></div></div>`;
  renderStep();
}
function renderStep() {
  const it = S.items[S.i], opts = S.step === 0 ? it.labels : it.actions;
  $('ask').innerHTML = `<i class="${S.step === 0 ? 'on' : 'done'}">1</i><i class="${S.step === 1 ? 'on' : ''}">2</i><b>${S.step === 0 ? 'What is it?' : 'First move?'}</b>`;
  $('keys').className = 'keys';
  $('keys').innerHTML = opts.map((o, k) => `<button type="button" class="key${coached() && o.correct ? ' want' : ''}" data-k="${k}"><kbd>${k + 1}</kbd><span>${esc(o.text)}</span></button>`).join('');
  if (coached() && S.step === 0) { $('fb').className = 'fb coach'; $('fb').innerHTML = `<b>${esc(it.def.cue)}</b>${S.i === 0 ? ' Tap the glowing answer.' : ''}`; }
  S.locked = false;
}
$('keys').addEventListener('click', e => { const k = e.target.closest('[data-k]'); if (!k || !S) return; const it = S.items[S.i]; if (padUp(it)) press(k.dataset.k); else if (it.kind === 'timeout') pickCard(+k.dataset.k); else answer(+k.dataset.k); });
// The choices on screen: a pattern asks two questions, the count asks one after the number, a blood gas asks one.
const optsNow = it => it.kind === 'gas' ? it.options : it.kind === 'count' || S.step === 1 ? it.actions : it.labels;
function answer(k) {
  if (!S || S.locked || S.wait || S.done) return; const it = S.items[S.i]; if (padUp(it) || it.kind === 'timeout' || (it.kind === 'count' && held())) return;
  if (it.kind === 'gas' && held()) return;   // one tap, one point: the same guard as the count
  const opts = optsNow(it), o = opts[k]; if (!o) return; S.locked = true;
  const right = opts.find(x => x.correct), btns = [...$('keys').children];
  it.res[S.step] = { ok: o.correct, said: o.text, right: right.text }; if (o.correct) { it.got++; S.pts++; }
  btns.forEach(b => b.classList.remove('want'));
  if (S.mode === 'guided') {
    flash(btns[opts.indexOf(right)], true); if (!o.correct) flash(btns[k], false); mark(o.correct);
    $('fb').className = 'fb ' + (o.correct ? 'good' : 'miss');
    $('fb').innerHTML = `<b>${esc(right.text)}.</b> ${esc(it.kind === 'gas' ? it.why : it.kind === 'count' ? it.actWhy : S.step === 0 ? it.def.why : it.def.actWhy)}`;
  } else { btns[k].classList.add('picked'); buzz(8); }
  hud();
  if (it.kind !== 'count' && it.kind !== 'gas' && S.step === 0) later(S.mode === 'guided' ? 950 : 170, () => { S.step = 1; renderStep(); });
  else { $('bell') && $('bell').classList.add('quiet'); closeItem(it); }
}

// ---------------------------------------------------------------- surgical time-out: the cards the team reads out
// Front view, so the patient's right is on the left of the picture. R and L sit beside the head as page text, and the
// letter on the marked side lights up. Each spot is [how far from the midline, how far down] in drawing units; a short
// line runs from the mark out to that side, so the side shows in the drawing even where the mark is near the midline.
const SPOT = { eye: [3.4, 8.2], shoulder: [12, 23], breast: [6, 31], hip: [9, 50], groin: [5, 55], wrist: [18.5, 53], knee: [5.5, 76], ankle: [6, 94], foot: [6, 99] };
function figure(part, side) {
  const p = part && SPOT[part], left = side === 'LEFT', x = p ? 30 + (left ? p[0] : -p[0]) : 0, r = part === 'eye' ? 3.4 : 5.2;
  const mk = p ? `<path class="ld" d="M${x + (left ? r : -r)} ${p[1]}H${left ? 58 : 2}"/><circle class="mk" cx="${x}" cy="${p[1]}" r="${r}"/>` : '';
  return `<span class="figw" aria-hidden="true"><i class="rl${p && !left ? ' on' : ''}">R</i><svg class="fig" viewBox="0 0 60 104"><g fill="#74838d"><circle cx="30" cy="9" r="6.6"/><rect x="20" y="18" width="20" height="38" rx="6"/></g><g fill="none" stroke="#74838d" stroke-linecap="round"><path d="M17.5 23L11.5 53M42.5 23L48.5 53" stroke-width="5.6"/><path d="M25 55L24 98M35 55L36 98" stroke-width="7.4"/></g>${mk}</svg><i class="rl${p && left ? ' on' : ''}">L</i></span>`;
}
const born = d => `<span class="ln"><small>Born</small>${esc(d)}</span>`;
const sited = c => `<b class="sd">${esc(c.side)}</b> ${esc(c.part)}`;
const SIGNED = '<svg viewBox="0 0 70 16" role="img" aria-label="Signed"><path d="M2 12c5-9 7-10 8-5s2 6 5 0 4-6 6 0 3 5 6-1 5-4 6 1 4 3 8-3 6-2 8 2 6 3 19-2"/></svg>';
const DOC = {
  band: c => `<span class="pp wb"><i class="snap"></i><span class="tx"><b>${esc(c.name)}</b>${born(c.dob)}<span class="ln"><small>Record</small>${esc(c.mrn)}</span></span><i class="bars"></i></span>`,
  consent: c => `<span class="pp cf"><b>${esc(c.name)}</b>${born(c.dob)}<span class="op"><b class="sd">${esc(c.side)}</b> ${esc(c.op)}</span><span class="sig${c.signed ? '' : ' none'}"><small>Signature</small><i>${c.signed ? SIGNED : '<em>Not signed</em>'}</i></span></span>`,
  list: c => `<span class="pp ol"><b>${esc(c.name)}</b>${born(c.dob)}<span class="op"><b class="sd">${esc(c.side)}</b> ${esc(c.op)}</span><span class="ln"><small>Allergy</small>${esc(c.allergy || 'None known')}</span></span>`,
  site: c => `<span class="pp sm">${figure(c.marked ? c.part : null, c.side)}<span class="tx">${c.marked ? `<small>Marked</small><span class="big">${sited(c)}</span>` : `<small>On the patient</small><span class="big">No mark seen</span>`}</span></span>`,
  allergy: c => `<span class="pp al${c.allergy ? ' red' : ''}"><i class="snap"></i><span class="tx"><span class="who">${esc(c.name)}</span><small>Allergy</small><b>${esc(c.allergy || 'None known')}</b></span></span>`,
  abx: c => `<span class="pp ab"><b>${esc(c.drug)} ${esc(c.dose)}</b><span class="tm ln"><small>Given</small>${c.given ? esc(c.given) : 'Not given'}</span><span class="tm ln"><small>Incision</small>${esc(c.incision)}</span></span>`,
  imaging: c => `<span class="pp im"><i class="lead">${c.side === 'LEFT' ? 'L' : 'R'}</i><span class="id">${esc(c.name)}<br>${esc(c.dob)}</span><span class="big">${sited(c)}</span></span>`,
  implant: c => `<span class="pp ip"><b>${esc(c.what)}</b><span>For ${sited(c)}</span><span class="rm${c.inRoom ? ' in' : ''}">${c.inRoom ? 'In the room' : 'Not in the room'}</span></span>`,
};
function mountTimeout(it) {
  S.model = null; const glow = coached();
  $('device').innerHTML = `<div class="board"><div class="hd"><i class="led"></i><b>Time-out</b><span class="grow"></span><span>Before the incision</span></div>
    <div class="docs n${it.cards.length}">${it.cards.map((c, k) => `<button type="button" class="doc d-${c.id}${glow && k === it.answer ? ' want' : ''}" data-c="${k}"><span class="dt"><kbd>${k + 1}</kbd>${esc(c.title)}</span>${DOC[c.id](c)}</button>`).join('')}</div></div>`;
  $('ask').innerHTML = `<b>${esc(D.TO_ASK)}</b>`;
  $('keys').className = 'keys one';
  $('keys').innerHTML = `<button type="button" class="key go-on${glow && it.answer < 0 ? ' want' : ''}" data-k="-1"><kbd>0</kbd><span>${esc(D.TO_PROCEED)}</span></button>`;
  // Practice: the hint on the first two items, and a few words on a card the first time it is on the board.
  const gl = S.mode === 'guided' ? glossOnce(it.cards.map(c => D.TO_GLOSS[c.id])) : '';
  if (glow || gl) { $('fb').className = 'fb coach'; $('fb').innerHTML = (glow ? `<b>${esc(it.cue)}</b>${S.i === 0 ? ` Tap the glowing ${it.answer < 0 ? 'button' : 'card'}.` : ''}` : '') + gl; }
  hold();
}
// The glosses not yet shown in this round, as lines for the hint area. Each is shown once.
function glossOnce(list) { const fresh = [...new Set(list.filter(g => g && !S.glossed.has(g)))]; fresh.forEach(g => S.glossed.add(g)); return fresh.map(g => `<span class="gl">${esc(g)}</span>`).join(''); }
$('device').addEventListener('click', e => { const c = e.target.closest('[data-c]'); if (c && S) pickCard(+c.dataset.c); });
// k: the card tapped, or -1 for "All correct: proceed". One tap, one point.
function pickCard(k) {
  if (!S || S.locked || S.wait || S.done || held()) return; const it = S.items[S.i]; if (it.kind !== 'timeout' || (k !== -1 && !it.cards[k])) return;
  const node = j => j < 0 ? $('keys').firstElementChild : $('device').querySelector(`[data-c="${j}"]`), ok = D.checkTimeout(it, k); S.locked = true;
  it.res[0] = { ok, said: k < 0 ? D.TO_PROCEED : it.cards[k].title, right: it.right }; if (ok) { it.got++; S.pts++; }
  document.querySelectorAll('#play .want').forEach(n => n.classList.remove('want'));
  if (S.mode === 'guided') {
    flash(node(it.answer), true); if (!ok) flash(node(k), false); mark(ok);
    $('fb').className = 'fb ' + (ok ? 'good' : 'miss'); $('fb').innerHTML = `<b>${esc(it.why)}</b> ${esc(it.todo)}`;
  } else { node(k).classList.add('picked'); buzz(8); }
  hud(); closeItem(it);
}

// ---------------------------------------------------------------- the count: a count sheet, the keypad, then one question
function mountCount(it) {
  S.model = null; S.vals = ['']; S.field = 0; const a = it.asks[0];
  S.gloss = S.mode === 'guided' ? glossOnce(it.rows.map(r => D.COUNT_GLOSS[r[0]])) : '';   // practice: a few words on each place the first time a sheet names it
  $('device').innerHTML = `<div class="bench">
    <div class="sheet"><div class="sh"><i class="cl ${it.cls.toLowerCase()}">${esc(it.cls)}</i><b>${esc(it.title)}</b><span>Closing count</span></div>
      <div class="sr"><span>Opening count</span><b>${it.open}</b></div><div class="sr"><span>Added in the case</span><b>${it.added ? '+ ' + it.added : '0'}</b></div>
      <div class="sv">At closing</div>${it.rows.map(r => `<div class="sr"><span>${esc(r[0])}</span><b>${r[1]}</b></div>`).join('')}</div>
    <div class="state" id="now" hidden></div>
    <div class="fields"><button type="button" class="field" data-f="0"><span>${esc(a.label)}</span><b id="f0"></b><i>${esc(a.unit)}</i><em id="fr0"></em></button></div></div>`;
  $('ask').innerHTML = ''; $('keys').className = 'keys pad whole';
  $('keys').innerHTML = ['1', '2', '3', 'back', '4', '5', '6', 'enter', '7', '8', '9', '0'].map(k => k === 'back' ? `<button type="button" class="k back" data-k="back" aria-label="Delete">${BACK}</button>` : k === 'enter' ? `<button type="button" class="k enter" data-k="enter">Enter</button>` : `<button type="button" class="k${k === '0' ? ' zero' : ''}" data-k="${k}">${k}</button>`).join('');
  paintFields(); hold();
}
function submitCount() {
  const it = S.items[S.i], a = it.asks[0], ok = D.checkCount(it, parseFloat(S.vals[0])); S.locked = true;
  it.res[0] = { ok, said: S.vals[0], right: String(a.answer) }; if (ok) { it.got++; S.pts++; }
  if (S.mode === 'guided') {
    const f = $('f0').parentNode; f.classList.remove('active', 'want'); flash(f, ok); if (!ok) $('fr0').textContent = a.answer ? a.answer + ' missing' : '0: all found';
    mark(ok); $('fb').className = 'fb ' + (ok ? 'good' : 'miss'); $('fb').innerHTML = it.work.map(w => `<span>${esc(w)}</span>`).join('');
  }
  if (!it.actions) return closeItem(it);
  hud();
  if (S.mode === 'guided') { S.wait = true; S.mid = true; padGlow(); } else later(170, () => { S.step = 1; renderCountStep(); });   // practice: the learner reads the sum, then taps Next
}
function renderCountStep() {
  const it = S.items[S.i], glow = coached();
  $('now').innerHTML = `<span>Now</span><b>${esc(it.now)}</b>`; $('now').hidden = false; $('f0').parentNode.classList.remove('active');
  $('ask').innerHTML = `<i class="done">1</i><i class="on">2</i><b>${esc(it.q)}</b>`;
  $('keys').className = 'keys';
  $('keys').innerHTML = it.actions.map((o, k) => `<button type="button" class="key${glow && o.correct ? ' want' : ''}" data-k="${k}"><kbd>${k + 1}</kbd><span>${esc(o.text)}</span></button>`).join('');
  $('fb').className = glow ? 'fb coach' : 'fb'; $('fb').innerHTML = glow ? `<b>${esc(D.COUNT_ORDER)}</b>${S.i === 0 ? ' Tap the glowing answer.' : ''}` : '';
  S.locked = false; hold();
}

// ---------------------------------------------------------------- drawing the traces
function fit(cv) { const dpr = Math.min(3, window.devicePixelRatio || 1), w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr); if (w && h && (cv.width !== w || cv.height !== h)) { cv.width = w; cv.height = h; } return dpr; }
function stroke(g, color, lw, dpr) { g.strokeStyle = color; g.lineWidth = lw * dpr; g.lineJoin = 'round'; g.lineCap = 'round'; g.shadowColor = color; g.shadowBlur = 5 * dpr; g.stroke(); g.shadowBlur = 0; }
// Strip chart: newest at the right edge. A "story" trace starts empty, grows from the left, then scrolls, then replays.
function drawCapno(g, W, H, dpr, m, t, bare) {
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  const xL = bare ? 0 : clamp(H / dpr / 11, 24, 34) * dpr, top = (bare ? 5 : 12) * dpr, bot = (bare ? 4 : 9) * dpr, w = W - xL, y = v => H - bot - clamp(v, 0, m.max) / m.max * (H - top - bot), win = m.window;
  if (!bare) { g.font = `500 ${clamp(H / dpr / 26, 10, 14) * dpr}px "Barlow Semi Condensed", sans-serif`; g.textBaseline = 'middle'; g.textAlign = 'right';
    for (const v of [0, 20, 40, 60]) { g.strokeStyle = v ? '#1b2a20' : '#2c3a2c'; g.lineWidth = dpr; g.setLineDash(v ? [2 * dpr, 5 * dpr] : []); g.beginPath(); g.moveTo(xL, Math.round(y(v)) + 0.5); g.lineTo(W, Math.round(y(v)) + 0.5); g.stroke(); g.fillStyle = '#8a7a3a'; g.fillText(String(v), xL - 5 * dpr, y(v)); } g.setLineDash([]); }
  let t1 = t, t0 = t - win, shift = 0;
  if (m.story) { t1 = Math.min(mod(t, m.loop + 2.5), m.loop - 0.01); t0 = Math.max(0, t1 - win); shift = t1 < win ? 0 : t1 - win; } else shift = t - win;
  const X = tt => xL + (tt - shift) / win * w, n = Math.max(2, Math.ceil((X(t1) - X(t0)))), pts = [];
  for (let i = 0; i <= n; i++) { const tt = t0 + (t1 - t0) * i / n; pts.push([X(tt), y(m.sample(tt))]); }
  g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.lineTo(pts[pts.length - 1][0], y(0)); g.lineTo(pts[0][0], y(0)); g.closePath(); g.fillStyle = 'rgba(246,201,79,.13)'; g.fill();
  g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); stroke(g, C.co2, bare ? 1.5 : 2, dpr);
  const e = pts[pts.length - 1]; g.fillStyle = '#fff3c4'; g.beginPath(); g.arc(Math.min(W - 2 * dpr, e[0]), e[1], 2.2 * dpr, 0, 7); g.fill();
  return m.story ? t1 : t;
}
// One sweeping channel with an erase bar, like a bedside monitor.
function sweep(g, x0, y0, w, h, dpr, f, lo, hi, win, t, color, lw) {
  const xc = mod(t, win) / win * w, gap = 12 * dpr, Y = v => y0 + h - (clamp(v, lo, hi) - lo) / (hi - lo) * h;
  g.beginPath();
  for (let px = 0; px < xc; px++) { const yy = Y(f(t - (xc - px) / w * win)); if (px) g.lineTo(x0 + px, yy); else g.moveTo(x0, yy); }   // this pass, up to the bar
  g.lineTo(x0 + xc, Y(f(t)));
  for (let px = Math.ceil(xc + gap), first = true; px <= w; px++, first = false) { const yy = Y(f(t - (xc + w - px) / w * win)); if (first) g.moveTo(x0 + px, yy); else g.lineTo(x0 + px, yy); }   // the pass before, not yet erased
  stroke(g, color, lw, dpr);
  g.fillStyle = '#fff'; g.beginPath(); g.arc(x0 + xc, Y(f(t)), 1.8 * dpr, 0, 7); g.fill();
}
function drawMonitor(g, W, H, dpr, m, t, bare) {
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  const win = clamp(W / dpr / 42, 6, 10), pad = 4 * dpr, rows = bare ? [['ecg', 1]] : [['ecg', 0.4], ['pleth', 0.27], ['co2', 0.33]];
  let y0 = 0;
  for (const [k, share] of rows) {
    const h = H * share;
    if (!bare) { g.strokeStyle = '#141d22'; g.lineWidth = dpr; g.beginPath(); g.moveTo(0, Math.round(y0 + h) - 0.5); g.lineTo(W, Math.round(y0 + h) - 0.5); g.stroke(); }
    if (k === 'ecg') sweep(g, 0, y0 + pad * 2, W, h - pad * 3, dpr, m.ecg, -1.05, 1.25, win, t, C.ecg, 1.5);
    if (k === 'pleth') sweep(g, 0, y0 + pad * 2.5, W, h - pad * 3.5, dpr, m.pleth, -0.2, 1.55, win, t, C.pleth, 1.6);
    if (k === 'co2') sweep(g, 0, y0 + pad * 2.5, W, h - pad * 3.5, dpr, m.co2, -3, 60, win * 3, t, C.co2, 1.6);
    if (!bare) { g.font = `600 ${clamp(H / dpr / 30, 10, 14) * dpr}px "Barlow Semi Condensed", sans-serif`; g.textBaseline = 'top'; g.textAlign = 'left'; g.fillStyle = C[k]; g.globalAlpha = 0.85; g.fillText(k === 'ecg' ? 'II' : k === 'pleth' ? 'Pleth' : 'CO2', 5 * dpr, y0 + 3 * dpr); g.globalAlpha = 1; }
    y0 += h;
  }
}
const setNum = (id, v, alarm) => { const n = $('n-' + id); if (!n) return; const s = v == null ? '--' : String(v); if (n.textContent !== s) n.textContent = s; const box = $('box-' + (id === 'bp' ? 'sys' : id)); if (box) { box.classList.toggle('alarm', !!alarm); box.classList.toggle('off', v == null); } };
function paintNums(m, t) {
  const v = m.nums(t);
  if (m.kind === 'capno') { setNum('et', v.et, v.et != null && D.outOfRange('et', v.et)); setNum('rr', v.rr, v.rr != null && D.outOfRange('rr', v.rr)); return v; }
  setNum('hr', v.hr == null ? '---' : v.hr, v.hr == null || D.outOfRange('hr', v.hr)); setNum('spo2', v.spo2, D.outOfRange('spo2', v.spo2));
  setNum('bp', v.sys == null ? null : v.sys + '/' + v.dia, D.outOfRange('sys', v.sys)); $('n-bp').textContent = v.sys == null ? '--/--' : v.sys + '/' + v.dia; $('n-map').textContent = v.map == null ? '' : '(' + v.map + ')';
  setNum('rr', v.rr, D.outOfRange('rr', v.rr)); setNum('et', v.et ? v.et : null, v.et > 0 && D.outOfRange('et', v.et));
  return v;
}
let minis = null;
const miniModel = { capno: D.capnoModel('normal', 3), monitor: D.monitorModel('sinus', 3) };
function frame(now) {
  requestAnimationFrame(frame);
  if (document.hidden) return;
  if (S && S.model && !$('play').hidden) {
    const cv = $('wave'); if (!cv) return; const dpr = fit(cv), g = cv.getContext('2d'), m = S.model, t = m.start + (now - S.tBase) / 1000;
    let tn = t;
    if (m.kind === 'capno') tn = drawCapno(g, cv.width, cv.height, dpr, m, t); else drawMonitor(g, cv.width, cv.height, dpr, m, t);
    if (now - S.numAt > 400) { S.numAt = now; S.nums = paintNums(m, tn); }
    if (sfx.on && !S.wait && !S.done) {
      const al = S.items[S.i].def.alarm; if (al && now > S.alarmAt) { S.alarmAt = now + (al === 'high' ? 2600 : 4200); sfx.alarm(al); }
      if (m.kind === 'monitor' && m.hasPulse && S.lastT != null) for (const b of m.beats) { const d = mod(t - b.t, m.loop); if (d < t - S.lastT && d >= 0) { sfx.pulse(S.nums && S.nums.spo2); break; } }
    }
    S.lastT = t;
  } else if (!$('home').hidden) {
    if (!minis) minis = [...document.querySelectorAll('canvas[data-mini]')];
    for (const cv of minis) { const dpr = fit(cv), g = cv.getContext('2d'), k = cv.dataset.mini, t = REDUCE ? 20 : now / 1000; if (k === 'capno') drawCapno(g, cv.width, cv.height, dpr, miniModel.capno, t, true); else drawMonitor(g, cv.width, cv.height, dpr, miniModel.monitor, t, true); }
  }
}

// ---------------------------------------------------------------- dose math: label, wristband, keypad
const GLYPH = {
  syringe: c => `<rect x="15" y="3" width="18" height="4" rx="1.5"/><rect x="22.5" y="7" width="3" height="19"/><rect x="10" y="26" width="28" height="4" rx="1.5"/><rect x="15" y="30" width="18" height="46" rx="2.5" fill="#ffffff10"/><rect x="16.2" y="44" width="15.6" height="30.8" rx="1.5" fill="${c}" stroke="none" opacity=".55"/><rect x="16" y="40" width="16" height="4" fill="#3d4a53" stroke="none"/><path d="M15 38h5M15 50h5M15 56h5M15 62h5M15 68h5" stroke-width="1"/><rect x="21" y="76" width="6" height="6" rx="1"/><path d="M24 82v11" stroke-width="1.2"/>`,
  vial: c => `<rect x="15" y="8" width="18" height="9" rx="2" fill="${c}" opacity=".9"/><rect x="18.5" y="17" width="11" height="7"/><rect x="11" y="24" width="26" height="62" rx="5" fill="#ffffff10"/><path d="M12 52h24v29a4 4 0 01-4 4H16a4 4 0 01-4-4z" fill="${c}" stroke="none" opacity=".4"/><rect x="11" y="38" width="26" height="26" fill="#f4f4ef" stroke="none" opacity=".92"/><rect x="11" y="38" width="26" height="5" fill="${c}" stroke="none"/><path d="M15 49h18M15 54h13M15 59h16" stroke="#555" stroke-width="1.4"/>`,
  bag: c => `<path d="M24 3v7M19 3h10"/><path d="M12 10h24a5 5 0 015 5v48c0 7-8 12-17 12S7 70 7 63V15a5 5 0 015-5z" fill="#ffffff10"/><path d="M8 34h32v29c0 6-7 11-16 11S8 69 8 63z" fill="${c === '#e8e8e8' ? '#8fd0ff' : c}" stroke="none" opacity=".32"/><rect x="14" y="20" width="20" height="24" rx="2" fill="#f4f4ef" stroke="none" opacity=".92"/><path d="M17 26h14M17 31h10M17 36h12" stroke="#555" stroke-width="1.4"/><path d="M19 75v8M29 75v6M19 83v10"/><rect x="16.5" y="84" width="5" height="7" rx="1.5" fill="#ffffff18"/>`,
  bottle: () => `<rect x="12" y="8" width="24" height="13" rx="2.5" fill="#e8e8e8" opacity=".9"/><path d="M14 11v7M18 11v7M22 11v7M26 11v7M30 11v7M34 11v7" stroke="#777" stroke-width="1"/><rect x="9" y="21" width="30" height="66" rx="6" fill="#c9792a" opacity=".55"/><rect x="9" y="34" width="30" height="34" fill="#f4f4ef" stroke="none" opacity=".94"/><path d="M13 42h22M13 48h15M13 54h19M13 60h12" stroke="#555" stroke-width="1.4"/>`,
  cylinder: () => `<rect x="21" y="3" width="6" height="7" rx="1"/><path d="M17 10h14v5H17z"/><path d="M13 30c0-9 4-15 11-15s11 6 11 15v52a5 5 0 01-5 5H18a5 5 0 01-5-5z" fill="#2f8f57" opacity=".85"/><path d="M13 30c0-9 4-15 11-15s11 6 11 15" fill="#e8e8e8" opacity=".5" stroke="none"/><rect x="13" y="42" width="22" height="20" fill="#f4f4ef" stroke="none" opacity=".94"/><path d="M17 48h14M17 53h9M17 57h12" stroke="#555" stroke-width="1.4"/>`,
};
const glyph = (kind, c) => `<svg class="glyph" viewBox="0 0 48 96" fill="none" stroke="#cfd8de" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${GLYPH[kind](c || '#e8e8e8')}</svg>`;
function gauge(psi) {
  const a = Math.PI * (1 - clamp(psi / 2200, 0, 1)), nx = 60 + 34 * Math.cos(a), ny = 56 - 34 * Math.sin(a), tick = v => { const b = Math.PI * (1 - v / 2200); return `<path d="M${60 + 40 * Math.cos(b)} ${56 - 40 * Math.sin(b)}L${60 + 46 * Math.cos(b)} ${56 - 46 * Math.sin(b)}"/>`; };
  const lab = (v, s) => { const b = Math.PI * (1 - v / 2200); return `<text x="${60 + 29 * Math.cos(b)}" y="${58 - 29 * Math.sin(b)}">${s}</text>`; };
  return `<svg class="gauge" viewBox="0 0 120 66" aria-hidden="true"><path d="M14 56a46 46 0 0192 0" fill="#f4f4ef" stroke="#8b9ba6" stroke-width="2"/><path d="M14 56a46 46 0 016.6-23.8" fill="none" stroke="#d64545" stroke-width="5"/><g stroke="#222" stroke-width="1.6">${[0, 500, 1000, 1500, 2000].map(tick).join('')}</g><g font-size="8.5" font-family="Barlow Semi Condensed, sans-serif" font-weight="600" fill="#222" text-anchor="middle">${lab(500, '500') + lab(1000, '1000') + lab(1500, '1500') + lab(2000, '2000')}</g><path d="M60 56L${nx.toFixed(1)} ${ny.toFixed(1)}" stroke="#111" stroke-width="2.4" stroke-linecap="round"/><circle cx="60" cy="56" r="4" fill="#111"/></svg>`;
}
function artHTML(a) {
  if (a.kind === 'vent') return `<div class="lcd">${a.rows.map(r => `<div class="${r[1] === '?' ? 'q' : ''}"><span>${esc(r[0])}</span><b>${esc(r[1])}</b><i>${esc(r[2])}</i></div>`).join('')}</div>`;
  if (a.kind === 'scale') return `<div class="lcd scale"><span>Scale</span><div class="big"><b>${esc(a.value)}</b><i>${esc(a.unit)}</i></div></div>`;
  const lab = `<div class="lab" style="--c:${a.color || '#e8e8e8'}"><b>${esc(a.name)}</b><strong>${esc(a.strength)}</strong><small>${esc(a.size)}</small></div>`;
  if (a.kind === 'cylinder') return `<div class="art">${glyph('cylinder')}${lab}<div class="dial">${gauge(a.psi)}<b>${D.fmt(a.psi)} psi</b><span>Flow ${a.flow} L/min</span></div></div>`;
  return `<div class="art">${glyph(a.kind, a.color)}${lab}${a.tag ? `<div class="tag"><small>Tubing</small><b>${esc(a.tag)}</b></div>` : ''}</div>`;
}
function bandHTML(b) { return `<div class="band"><i class="snap"></i><div><small>ID ${esc(b.id)}</small><b>${esc(b.who)}</b></div><div class="wt"><small>Weight</small><b>${esc(b.wt)}</b></div>${b.ht ? `<div><small>Height</small><b>${esc(b.ht)}</b></div>` : ''}<i class="bars"></i></div>`; }
const BACK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h11v12H9l-6-6zM12.5 9.5l5 5m0-5l-5 5"/></svg>';
function mountDose(it) {
  S.model = null; S.vals = it.asks.map(() => ''); S.field = 0;
  $('device').innerHTML = `<div class="bench">
    <div class="order"><span>Order</span><b>${esc(it.order)}</b></div>
    ${artHTML(it.art)}${bandHTML(it.band)}
    ${it.ref && S.mode === 'guided' ? `<div class="ref">${esc(it.ref)}</div>` : ''}
    <div class="fields n${it.asks.length}">${it.asks.map((a, k) => `<button type="button" class="field" data-f="${k}" aria-label="${esc(a.label)} in ${esc(a.unit)}"><span>${esc(a.label)}</span><b id="f${k}"></b><i>${esc(a.unit)}</i><em id="fr${k}"></em></button>`).join('')}</div></div>`;
  $('ask').innerHTML = ''; $('keys').className = 'keys pad';
  $('keys').innerHTML = ['1', '2', '3', 'back', '4', '5', '6', 'enter', '7', '8', '9', '.', '0'].map(k => k === 'back' ? `<button type="button" class="k back" data-k="back" aria-label="Delete">${BACK}</button>` : k === 'enter' ? `<button type="button" class="k enter" data-k="enter">Enter</button>` : `<button type="button" class="k${k === '0' ? ' zero' : ''}" data-k="${k}">${k}</button>`).join('');
  paintFields();
}
$('device').addEventListener('click', e => { const f = e.target.closest('[data-f]'); if (!f || !S || S.locked || S.wait || !padUp(S.items[S.i])) return; S.field = +f.dataset.f; paintFields(); });
const target = a => String(a.answer);
function paintFields() {
  const it = S.items[S.i];
  it.asks.forEach((a, k) => { $('f' + k).textContent = S.vals[k]; const f = $('f' + k).parentNode; f.classList.toggle('active', k === S.field && !S.wait); f.classList.toggle('want', coached() && k === S.field && !S.wait && S.vals[k] === ''); });
  const gloss = it.kind === 'count' ? S.gloss : '';   // the count: what the places on the sheet mean, the first time each is named
  if ((coached() || gloss) && !S.wait) { const a = it.asks[S.field], line = it.kind === 'count' ? it.cue : it.work[it.asks.length === 1 ? it.work.length - 1 : S.field]; $('fb').className = 'fb coach'; $('fb').innerHTML = (coached() ? `<b>${esc(line)}</b>${S.i === 0 ? ` Type ${esc(target(a))}, then Enter.` : ''}` : '') + gloss; }
  padGlow();
}
// In the first two practice items the next key to press glows.
function padGlow() {
  const keys = [...$('keys').querySelectorAll('.k')]; keys.forEach(k => k.classList.remove('want')); if (!S || !padUp(S.items[S.i])) return;
  const ent = keys.find(k => k.dataset.k === 'enter'); if (ent) ent.textContent = S.wait ? (S.i === S.items.length - 1 && !S.mid ? 'Score' : 'Next') : 'Enter';
  if (S.wait) { if (ent) ent.classList.add('want'); return; }
  if (!coached()) return;
  const want = target(S.items[S.i].asks[S.field]), have = S.vals[S.field], k = have === want ? 'enter' : want.startsWith(have) ? want[have.length] : 'back', b = keys.find(x => x.dataset.k === k); if (b) b.classList.add('want');
}
function press(k) {
  if (!S || S.done || !padUp(S.items[S.i])) return; const it = S.items[S.i], whole = it.kind === 'count';   // the count takes whole numbers, two digits at most
  if (S.wait) { if (k === 'enter') nextItem(); return; }
  if (S.locked || (whole && held())) return;
  document.querySelectorAll('.field.bad').forEach(f => f.classList.remove('bad'));   // the "type something" shake from an Enter on an empty field is not a mark: clear it on the next key
  let v = S.vals[S.field];
  if (k === 'back') v = v.slice(0, -1);
  else if (k === 'enter') {   // an empty field is never marked: Enter goes to it instead
    const go = D.afterEnter(S.vals, S.field);
    if (go === S.field) { flash($('f' + S.field).parentNode, false); return; }
    if (go >= 0) { S.field = go; paintFields(); return; }
    return whole ? submitCount() : submitDose();
  }
  else if (k === '.') { if (!whole && !v.includes('.') && v.length < 6) v = (v === '' ? '0' : v) + '.'; }
  else if (/^\d$/.test(k)) { if (v.length < (whole ? 2 : 7) && !(v === '0')) v += k; else if (v === '0') v = k; }
  S.vals[S.field] = v; buzz(5); paintFields();
}
function submitDose() {
  const it = S.items[S.i], vals = S.vals.map(parseFloat), res = D.checkDose(it, vals); S.locked = true;
  it.res = res.map((ok, k) => ({ ok, said: S.vals[k] + ' ' + it.asks[k].unit, right: D.askText(it.asks[k]) })); it.got = res.filter(Boolean).length; S.pts += it.got;
  if (S.mode === 'guided') {
    res.forEach((ok, k) => { const f = $('f' + k).parentNode; f.classList.remove('active', 'want'); flash(f, ok); if (!ok) $('fr' + k).textContent = D.askText(it.asks[k]); });
    mark(res.every(Boolean)); $('fb').className = 'fb ' + (res.every(Boolean) ? 'good' : 'miss'); $('fb').innerHTML = it.work.map(w => `<span>${esc(w)}</span>`).join('');
  }
  closeItem(it);
}

// ---------------------------------------------------------------- blood gas: a slip off the analyser, one line about the patient, one question
// The slip is drawn from item.slip as the data file built it: value, flag and normal range for each row, then the oxygen in use.
function slipHTML(s) {
  const row = x => `<div class="sl-r${x.flag ? ' out' : ''}"><span>${esc(x.label)}</span><b>${esc(x.value)}</b><i${x.flag ? ` aria-label="${x.flag === 'L' ? 'low' : 'high'}"` : ''}>${esc(x.flag)}</i><em>${esc(x.range)}${x.unit ? ' ' + esc(x.unit) : ''}</em></div>`;
  const ab = s.rows.filter(x => x.key !== 'po2'), ox = s.rows.filter(x => x.key === 'po2');
  return `<div class="slip" role="group" aria-label="Blood gas slip"><div class="sl-h"><b>Blood gas</b><span>Arterial</span></div>
    <div class="sl-m"><span>Sample ${esc(s.no)}</span><span>${esc(s.time)}</span><span>37.0 °C</span></div>
    <div class="sl-c"><span>Test</span><span>Result</span><span></span><span>Normal range</span></div>
    ${ab.map(row).join('')}<div class="sl-d"></div>${ox.map(row).join('')}
    <div class="sl-o"><span>Oxygen given</span><b>${esc(s.on)}</b></div>
    <div class="sl-f">L below range · H above range</div></div>`;
}
function mountGas(it) {
  S.model = null; const glow = coached();
  $('device').innerHTML = `<div class="board gasb"><div class="hd"><i class="led"></i><b>Blood gas</b><span class="grow"></span><span>Arterial sample</span></div>
    <div class="slipbay">${slipHTML(it.slip)}</div>
    <div class="state"><span>Patient</span><b>${esc(it.story)}</b></div></div>`;
  $('ask').innerHTML = `<b>${esc(it.ask)}</b>`;
  $('keys').className = 'keys n' + it.options.length;
  $('keys').innerHTML = it.options.map((o, k) => `<button type="button" class="key${glow && o.correct ? ' want' : ''}" data-k="${k}"><kbd>${k + 1}</kbd><span>${esc(o.text)}</span></button>`).join('');
  // Practice: the hint on the first two items, and a few words on each value the first time a question turns on it.
  const gl = S.mode === 'guided' ? glossOnce(it.gloss.map(k => D.GAS_GLOSS[k])) : '';
  if (glow || gl) { $('fb').className = 'fb coach'; $('fb').innerHTML = (glow ? `<b>${esc(it.cue)}</b>${S.i === 0 ? ' Tap the glowing answer.' : ''}` : '') + gl; }
  hold();
}

// ---------------------------------------------------------------- keyboard
document.addEventListener('keydown', e => {
  if (!S || S.done || $('play').hidden || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.repeat && /^\d$/.test(e.key)) { e.preventDefault(); return; }   // a held number key must not answer the items that follow, unseen
  const it = S.items[S.i];
  if (e.key === 'Escape') { goHome(); return; }
  if (padUp(it)) {
    const k = /^\d$/.test(e.key) ? e.key : e.key === '.' || e.key === ',' ? '.' : e.key === 'Backspace' || e.key === 'Delete' ? 'back' : e.key === 'Enter' ? 'enter' : e.key === 'Tab' && !S.wait && it.asks.length > 1 ? 'tab' : null;
    if (!k) return; e.preventDefault(); if (k === 'tab') { S.field = (S.field + 1) % it.asks.length; paintFields(); } else press(k); return;
  }
  if (S.wait && (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight')) { e.preventDefault(); nextItem(); return; }
  if (it.kind === 'timeout') { if (/^\d$/.test(e.key)) { e.preventDefault(); pickCard(+e.key - 1); } return; }   // 1 to 6 for a card, 0 for "All correct"
  if (/^[1-4]$/.test(e.key)) { e.preventDefault(); answer(+e.key - 1); }
});

// ---------------------------------------------------------------- debrief
function itemLabel(it) { return DRILL_TAG[it.kind] + ': ' + (it.kind === 'dose' ? it.title : it.name + (it.id === 'vtp' ? ', pulse' : it.id === 'vt' ? ', no pulse' : '')); }
function finish() {
  S.done = true; const now = performance.now(), sec = D.roundSeconds(now - S.t0, S.away + (S.hidAt != null ? now - S.hidAt : 0)), pct = Math.round(S.pts / S.max * 100), letter = D.letterFor(pct), passed = pct >= D.PASS, drill = D.DRILLS.find(d => d.id === S.drill), real = !SCRIPTED;
  const was = best(S.drill), record = pct > was; if (record && real) store.set(bk('orsim-skill-best-' + S.drill), pct);
  const missed = S.items.filter(it => !it.full);
  const row = it => it.kind === 'dose'
    ? `<li><b>${esc(it.name)}</b><span>${it.asks.map(a => esc(D.askText(a))).join(' · ')}</span><small>You typed ${it.res.map((r, k) => `<i class="${r.ok ? 'y' : 'x'}">${esc(r.said)}</i>`).join(' ')}. ${esc(it.work[it.work.length - 1])}</small></li>`
    : it.kind === 'timeout' ? `<li><b>${esc(it.name)}</b><span>${esc(it.right)}</span><small>You tapped: ${esc(it.res[0].said)}. ${esc(it.why)}</small></li>`
    : it.kind === 'gas' ? `<li><b>${esc(it.title)}</b><span>${esc(it.right)}</span><small>${esc(it.story)}. ${esc(it.read)}. You said: ${esc(it.res[0].said)}. ${esc(it.why)}</small></li>`
    : it.kind === 'count' ? `<li><b>${esc(it.title)}</b><span>${it.missing} unaccounted for${it.actions ? ' · ' + esc(it.res[1].right) : ''}</span><small>You typed <i class="${it.res[0].ok ? 'y' : 'x'}">${esc(it.res[0].said)}</i>.${it.res[1] && !it.res[1].ok ? ` You said: ${esc(it.res[1].said)}.` : ''} ${esc(it.work[it.work.length - 1])}</small></li>`
    : `<li><b>${esc(it.name)}</b><span>${esc(it.res[1].right)}</span><small>You said: ${it.res.filter(r => !r.ok).map(r => esc(r.said)).join(', ')}. ${esc(it.def.cue)}</small></li>`;
  const stat = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
  $('end').innerHTML = `<div class="card">
    <div class="grade ${passed ? 'pass' : 'fail'}"><div class="g">${letter}</div><div><h1>${pct}% · ${passed ? 'Pass' : 'Not yet'}</h1><p>${esc(drill.name)} · ${S.mode === 'exam' ? 'Test' : 'Guided'} · ${esc(D.TRACKS.find(t => t.id === S.track).name)}</p></div></div>
    <div class="stats">${stat(S.pts + '/' + S.max, 'points')}${stat(fmtT(sec), 'time')}${stat(S.bestStreak, 'best streak')}${stat(Math.max(was, pct) + '%', record && was ? 'new best' : 'your best')}</div>
    ${missed.length ? `<h2>Missed</h2><ul class="missed">${missed.map(row).join('')}</ul>` : '<h2>Clean round</h2><p class="clean">Nothing missed. Try Test mode or another drill.</p>'}
    <div class="row"><button type="button" class="primary big want" id="again">Play again</button><button type="button" class="big" id="others">Other drills</button></div>
    <p class="saved" id="savedNote"></p>
    <p class="links"><a href="progress.html">Your progress</a><a href="sim.html">Full simulator</a><button type="button" class="ghost" id="fbBtn">Send feedback</button></p></div>`;
  show('end');
  const drillId = S.drill, mode = S.mode, track = S.track, tk = S.token;
  $('again').onclick = () => start(drillId, PIN && D.drillOfPattern(PIN) === drillId ? PIN : undefined, track); $('others').onclick = goHome;
  $('fbBtn').onclick = () => PF.openFeedback({ screen: 'skills', drill: drillId, mode, track, pct });
  count('skill_finish', { drill: drillId, mode, track, pct, sec });
  if (AUTO) document.title = `AUTO done ${drillId} ${track} ${mode} ${pct}% ${letter} ${S.pts}/${S.max} items=${S.items.length} missed=${missed.length}`;
  if (!real) { $('savedNote').textContent = 'Check run: not saved.'; return; }
  // The progress page was built for cases: it prints lowest SpO2 for every row. 100 reads as "nothing happened" there; 0 would read as a death.
  PF.saveAttempt({ patient: 'skill:' + drillId, mode, comp: track, pct, letter, passed, case_seconds: sec, min_spo2: 100, items: S.items.map(it => ({ label: itemLabel(it), pts: ptsOf(it), got: it.got, crit: false })) })
    .then(res => { const n = $('savedNote'); if (n && S && S.token === tk) n.textContent = res.where === 'account' ? 'Saved to your account.' : res.where === 'none' ? 'Not saved. This browser is blocking storage.' : 'Saved on this device.'; }).catch(() => {});
}

// ---------------------------------------------------------------- autoplay, for checking the whole flow without hands
async function autoplay() {
  const nap = ms => new Promise(r => setTimeout(r, ms)); let acts = 0;
  while (S && !S.done) {
    await nap(25); if (!S || S.done) break;
    if (STOP && acts >= STOP) { document.title = 'AUTO stopped after ' + acts; return; }
    const it = S.items[S.i], wrong = S.i < MISS;
    if (S.wait) { if (padUp(it)) press('enter'); else $('next').click(); acts++; continue; }
    if (S.locked) continue;
    if (it.kind === 'timeout') { const k = wrong ? (it.answer < 0 ? 0 : -1) : it.answer; (k < 0 ? $('keys').firstElementChild : $('device').querySelector(`[data-c="${k}"]`)).click(); }
    else if (padUp(it)) { const a = it.asks[S.field], s = String(it.kind === 'count' ? a.answer + (wrong ? 1 : 0) : wrong ? D.fmt(a.answer * 10).replace(/,/g, '') : a.answer); if (S.vals[S.field] === '') for (const ch of s) press(ch); press('enter'); }
    else { const opts = optsNow(it), k = opts.findIndex(o => wrong ? !o.correct : o.correct); $('keys').children[k].click(); }
    acts++;
  }
}
window.addEventListener('error', e => { if (AUTO) document.title = 'AUTO error ' + (e.message || ''); });

// ---------------------------------------------------------------- go
drawHome(); sfx.paint();
PF.mountChip($('acct'));
count('skills_open');
requestAnimationFrame(frame);
{
  const pinDrill = PIN ? D.drillOfPattern(PIN) : null, listed = D.drillsFor(pick.track);
  const d = pinDrill || (D.DRILLS.some(x => x.id === qs.get('d')) ? qs.get('d') : AUTO ? (listed.some(x => x.id === 'capno') ? 'capno' : listed[0].id) : null);
  if (pinDrill === 'dose' && !validTrack(qs.get('track'))) pick.track = D.trackOfFamily(PIN) || pick.track;
  if (d) { start(d, pinDrill ? PIN : undefined); if (AUTO) autoplay(); }   // start() finds a track that lists the drill: the one asked for, else the saved one, else the first
}
// Hook for the check scripts. It can read the answers, so it is only there when the address asks for a check run.
if (SCRIPTED || SEED || qs.has('notrack')) window.__skills = { get S() { return S; }, D, start, answer, press };
