// Vent Lab engine: one-compartment lung on a generic ICU ventilator, gas exchange, circulation,
// bedside scenarios, the guide and the grading. Teaching model only; not a replica of any device.
// No DOM access. Units: volume L, flow L/s, pressure cmH2O, gas tensions mmHg, time s.

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const r10 = v => Math.round(v / 10) * 10;
const r1 = v => Math.round(v * 10) / 10;

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// Ideal body weight, kg (Devine): 50 (men) or 45.5 (women) + 2.3 kg per inch over 5 ft.
export function ibw(heightCm, sex) { return (sex === 'M' ? 50 : 45.5) + 2.3 * (heightCm / 2.54 - 60); }
// Oxyhaemoglobin saturation 0..1 from PO2 (Severinghaus), with a Bohr shift for pH.
export function sat(po2, pH) { const p = Math.max(0, po2) * Math.pow(10, 0.48 * ((pH == null ? 7.4 : pH) - 7.4)); return p <= 0 ? 0 : 1 / (1 + 23400 / (p * p * p + 150 * p)); }

export const SETTINGS = {
  mode: { label: 'Mode', short: 'Mode', opts: [['VC', 'Volume control'], ['PC', 'Pressure control'], ['PS', 'Pressure support']] },
  vt: { label: 'Tidal volume', short: 'VT', unit: 'mL', min: 200, max: 900, step: 10 },
  pinsp: { label: 'Inspiratory pressure', short: 'Pinsp', unit: 'cmH2O', min: 5, max: 40, step: 1 },
  ps: { label: 'Pressure support', short: 'PS', unit: 'cmH2O', min: 0, max: 25, step: 1 },
  rate: { label: 'Rate', short: 'Rate', unit: '/min', min: 4, max: 40, step: 1 },
  peep: { label: 'PEEP', short: 'PEEP', unit: 'cmH2O', min: 0, max: 24, step: 1 },
  fio2: { label: 'Oxygen', short: 'O2', unit: '%', min: 21, max: 100, step: 5 },
  ti: { label: 'Inspiratory time', short: 'Ti', unit: 's', min: 0.5, max: 2, step: 0.1 },
  depth: { label: 'Tube depth at teeth', short: 'Depth', unit: 'cm', min: 15, max: 30, step: 1 },
};
export function stepSetting(key, v, dir) {
  const d = SETTINGS[key];
  if (key === 'fio2') { const n = dir > 0 ? (v < 25 ? 25 : Math.floor(v / 5) * 5 + 5) : (v <= 25 ? 21 : Math.ceil(v / 5) * 5 - 5); return clamp(n, 21, 100); }
  return clamp(Math.round(Math.round((v + dir * d.step) / d.step) * d.step * 100) / 100, d.min, d.max);
}
// Nearest value the dial can actually show, so a guide target can always be reached with the +/- keys.
export function snapSetting(key, v) {
  const d = SETTINGS[key]; if (!d || d.opts || typeof v !== 'number') return v;
  if (key === 'fio2') return v < 23 ? 21 : clamp(Math.round(v / 5) * 5, 25, 100);
  return clamp(Math.round(Math.round(v / d.step) * d.step * 100) / 100, d.min, d.max);
}
// Page policy, kept here so it can be tested without a browser. A scripted run (auto-play) is never counted or saved,
// and a test attempt cannot be steered to a known variant or seed from the address bar.
export function casePolicy(o) {
  const scripted = !!o.scripted, pin = scripted || o.mode !== 'exam';
  return { variant: pin && o.v ? o.v : undefined, seed: pin && o.seed != null ? o.seed : null, track: !scripted, save: !scripted };
}
export const CALLS = [
  { id: 'decomp', label: 'Needs chest decompression now' },
  { id: 'pressor', label: 'Low pressure, wants fluid' },
  { id: 'xray', label: 'Wants a chest film' },
  { id: 'sedate', label: 'Wants more sedation' },
  { id: 'sbtpass', label: 'Breathing trial passed' },
  { id: 'sbtfail', label: 'Breathing trial failed' },
];
const item = (label, pts, got, note, crit) => ({ label, pts, got: clamp(Math.round(got), 0, pts), note, crit: !!crit });

export class VentSim {
  constructor(id, opts) {
    opts = opts || {};
    const scn = typeof id === 'object' ? id : SCENARIOS.find(s => s.id === id);
    if (!scn) throw new Error('Unknown scenario: ' + id);
    this.scn = scn; this.id = id = scn.id; this.seed = (opts.seed == null ? 1 : opts.seed) >>> 0; this.rand = rng(this.seed);
    const pick = this.rand();
    this.variant = scn.variants ? (scn.variants.includes(opts.variant) ? opts.variant : scn.variants[Math.floor(pick * scn.variants.length)]) : null;
    this.pt = Object.assign({}, scn.patient); this.ibw = ibw(this.pt.cm, this.pt.sex);
    // lungs, gas exchange and circulation
    this.P = { C: 50, cRecruit: 0, R: 10, Rexp: null, alvDead: 0.1, trapDead: 0, vco2: 200, vo2: 250, shunt0: 0.06, recruit: 0.05, vq: 3, vqFrac: 0.06, frc: 2.6, hco3: 24, hb: 13, map0: 88, hr0: 80, pp: 46, preload: 1, transmit: 0.5, drive: null, crackles: false, wheeze: false };
    // faults and treatments in play
    this.F = { rAdd: 0, rExpAdd: 0, cFac: 1, shuntAdd: 0, leak: 0, disc: false, open: false, obstr: 0, tension: null, saw: 0, distress: 0, fluid: 0 };
    this.fx = {};
    this.set = { mode: 'VC', vt: 450, pinsp: 15, ps: 10, rate: 14, peep: 5, fio2: 40, ti: 0.9, ramp: false };
    this.lim = { pmax: 40, plow: 8, vteLo: 0.2, mvLo: 3, mvHi: 15, rrHi: 35 };
    this.tube = { depth: this.pt.sex === 'M' ? 23 : 21, cuff: 25 };
    this.onset = 0; this.t = 0; this.over = null; this.log = []; this.abgs = []; this.alarms = []; this.decision = null; this.harm = {};
    this.holdReq = { insp: false, exp: false }; this.meas = { pplat: null, tpeep: null, cstat: null, raw: null, dp: null };
    this.o2Until = -1; this.silenceUntil = -1; this.sbtT = 0; this.openT = 0; this.lowO2T = 0; this.lowBpT = 0;
    // mechanics state
    this.phase = 'exp'; this.tPh = 0; this.tBr = 0; this.V = 0; this.pawS = 0; this.w = { p: 0, f: 0, v: 0 }; this.volD = 0; this.pkFlow = 0; this.hiP = false;
    this.b = { pk: 0, vi: 0, ve: 0, lungIn: 0, ti: 0 }; this.hist = []; this.lastBreathT = 0; this.lastDur = 4; this.vaRate = 4; this.vaO2 = 0.4; this.itpAvg = 6; this.breaths = 0;
    this.m = { ppeak: 0, vti: 0, vte: 0, eef: 0, pmean: 0, palvEE: 0, palvEI: 0, ti: 1, te: 2, peep: 0, rate: 0, mve: 0, hiP: false, etco2: 0 };
    this.effT0 = -99; this.nextEff = -60; this.effTrig = -99; this.pm = 0; this.side = { L: 1, R: 1 };
    this.PAO2 = 100; this.PaCO2 = 40; this.PaO2 = 90; this.pH = 7.4; this.SaO2 = 97; this.spo2 = 97; this.map = 88; this.hr = 80; this.recruitP = 5; this.msLag = 0; this.acc = 0;
    scn.setup(this);
    if (opts.setup) opts.setup(this);   // test hook: adjust the patient or settings before the warm-up
    this.set0 = Object.assign({}, this.set); this.tube.home = this.tube.depth;   // where the case starts: the guide sends stray settings back here
    if (this.P.Rexp == null) this.P.Rexp = this.P.R;
    this._warm();
  }

  // ---------------------------------------------------------------- derived values
  get open() { return this.F.disc || this.F.open; }
  // What the learner is entitled to know about the circuit: their own disconnect, or a fault they have looked at.
  get openSeen() { return this.F.open || (this.F.disc && !!this.fx.sawOpen); }
  get mainstem() { return this.tube.depth >= 26; }
  get leak() { return this.open ? 1 : clamp(this.F.leak + (this.tube.depth <= 18 ? 0.6 : 0), 0, 0.95); }
  get peepEff() { return this.open ? 0 : this.set.peep * (1 - 0.7 * this.leak); }
  get Cs() { return this.P.C * clamp(1 + this.P.cRecruit * (this.recruitP - 5), 0.6, 1.5) * this.F.cFac * (this.mainstem ? 0.47 : 1) / 1000; }
  get fio2Now() { return this.t < this.o2Until ? 100 : this.set.fio2; }
  get autoPeep() { return Math.max(0, this.m.palvEE - this.peepEff); }   // true value, whether or not it was measured
  get mlkg() { return (this.set.mode === 'VC' ? this.set.vt : this.m.vte * 1000) / this.ibw; }
  get rsbi() { const h = this.hist.slice(-4); if (h.length < 2) return null; const vt = h.reduce((a, x) => a + x.vte, 0) / h.length; return vt > 0.02 ? this.m.rate / vt : 999; }
  get sbp() { return this.map + this.pulse * 2 / 3; }
  get dbp() { return this.map - this.pulse / 3; }
  get pulse() { return this.P.pp * clamp(this.map / this.P.map0, 0.4, 1.1); }
  // Where PaCO2 is heading on the present settings. Volume control is worked out from the settings so it does not lag a change.
  co2Steady(rate) {
    const v = this.set, P = this.P; let va = this.vaRate;
    if (this.co2Known) va = Math.max(0, v.vt / 1000 - 2.2 * this.ibw / 1000) * (1 - clamp(P.alvDead + P.trapDead * this.autoPeep, 0, 0.7)) * (rate || v.rate);
    return 0.863 * P.vco2 / Math.max(va, 0.3);
  }
  get co2Known() { return this.set.mode === 'VC' && !this.open && this.leak < 0.05 && !this.m.hiP && !this.P.drive; }

  // ---------------------------------------------------------------- log queries
  last(a, k) { for (let i = this.log.length - 1; i >= 0; i--) { const e = this.log[i]; if (e.a === a && e.ok !== false && (k == null || e.k === k)) return e; } return null; }   // a refused action does not count as done
  found(a, since, kinds, before) { return this.log.some(e => e.a === a && e.t >= (since || 0) && (before == null || e.t <= before) && (!kinds || kinds.includes(e.f))); }   // a look or listen that showed one of these findings
  did(a, since, k) { const e = this.last(a, k); return !!e && e.t >= (since || 0); }
  tSet() { let t = -1; for (const e of this.log) if (e.a === 'set' && [].includes.call(arguments, e.k)) t = e.t; return t; }
  note(a, extra) { const e = Object.assign({ t: this.t, a }, extra || {}); this.log.push(e); return e; }

  // ---------------------------------------------------------------- learner actions
  change(key, v) {
    if (this.over || !(key in this.set)) return false;
    const d = SETTINGS[key];
    if (key === 'mode') { if (!d.opts.some(o => o[0] === v)) return false; }
    else if (key === 'ramp') v = !!v;
    else v = clamp(+v, d.min, d.max);
    const old = this.set[key]; if (old === v) return false;
    this.set[key] = v; this.note('set', { k: key, v, old });
    return true;
  }
  act(name, a, b) {
    if (this.over) return null;
    const F = this.F, r = { ok: true, text: '' }; let f;   // f: what a look or a listen showed, kept in the log so grading can tell a justified treatment from a guess
    switch (name) {
      case 'insphold': case 'exphold': {
        const k = name === 'insphold' ? 'insp' : 'exp';
        if (this.set.mode === 'PS') { r.ok = false; r.text = 'Needs a control breath.'; break; }
        if (!this.holdReq[k]) this.holdAt = this.t;
        this.holdReq[k] = true; r.text = 'Holding.'; break; }
      case 'o2': this.o2Until = this.t + 120; r.text = '100% oxygen for 2 minutes.'; break;
      case 'silence': this.silenceUntil = this.t + 120; r.text = 'Alarm sound paused 2 minutes.'; break;
      case 'chest': { const c = this._chest(); f = c[0]; r.text = c[1]; if (F.disc) this.fx.sawOpen = true; break; }
      case 'listenL': case 'listenR': { const s = this.sounds()[name === 'listenL' ? 'L' : 'R']; r.sound = f = s; r.text = (name === 'listenL' ? 'Left: ' : 'Right: ') + SOUND_TEXT[s]; break; }
      case 'circuit': r.state = { connected: !this.open, cuff: this.tube.cuff, depth: this.tube.depth }; if (F.disc) this.fx.sawOpen = true;
        f = this.open ? 'off' : this.tube.cuff < 15 ? 'soft' : this.tube.depth >= 26 ? 'deep' : 'ok';
        r.text = this.open ? 'Circuit is off the tube.' : this.tube.cuff < 15 ? 'Cuff is soft.' : this.tube.depth >= 26 ? 'Tube is in deep.' : 'Connected. Cuff firm.'; break;
      case 'fix':
        if (F.disc) this.fx.sawOpen = true;   // a fix is made with hands on the circuit: whoever does one has seen it
        if (a === 'reconnect') { if (F.disc) this.fx.reconAt = this.t; F.disc = false; F.open = false; r.text = 'Circuit reconnected.'; }
        else if (a === 'cuff') { this.tube.cuff = 25; F.leak = 0; r.text = 'Cuff inflated to 25.'; }
        else if (a === 'depth') { this.tube.depth = b = clamp(Math.round(+b), 15, 30); this.tube.moved = true; r.text = 'Tube at ' + this.tube.depth + ' cm.'; if (this.tube.depth <= 16) r.text = 'Tube is out of the airway.'; }
        break;
      case 'suction': this.fx.suction = this.t; this.PAO2 *= 0.93; r.text = F.saw > 0 ? 'Thick plug suctioned out.' : 'Catheter passes easily. Little comes back.'; break;
      // a dose given before anything is wrong treats nothing: it is not allowed to head off a fault that has not started
      case 'neb': if (this.fx.neb == null || this.fx.neb < this.onset) this.fx.neb = this.t; r.text = 'Bronchodilator running in line.'; break;
      case 'abg': {
        if (this.abgs.some(g => this.t < g.ready)) { r.ok = false; r.text = 'A sample is already running.'; break; }
        this.abgs.push({ t: this.t, ready: this.t + 30, pH: Math.round(this.pH * 100) / 100, paco2: Math.round(this.PaCO2), pao2: Math.round(this.PaO2), hco3: Math.round(this.P.hco3), fio2: this.fio2Now });
        r.text = 'Sample sent. Back in 30 seconds.'; break; }
      case 'disconnect':
        // Reaching for a circuit that has already come off finds it off: that is a look, not yet a fix.
        if (F.disc && !F.open && !this.fx.sawOpen) { this.fx.sawOpen = true; r.text = 'Circuit is already off the tube.'; a = 'found'; f = 'off'; }
        else if (this.open) { if (F.disc) this.fx.reconAt = this.t; F.disc = false; F.open = false; r.text = 'Circuit reconnected.'; a = 'off'; }
        else { F.open = true; this.fx.openAt = this.t; r.text = 'Circuit off. Gas escaping.'; a = 'on'; }
        break;
      case 'call': {
        const c = CALLS.find(x => x.id === a); if (!c) { r.ok = false; break; }
        if (a === 'decomp') { if (F.tension && !F.tension.done && this.t >= this.onset) { if (this.fx.decompAt == null) this.fx.decompAt = this.t + 15; r.text = 'Team is on the way with a needle.'; } else { this.harm.decomp = true; r.text = 'Needle placed. No air came out.'; } }
        else if (a === 'pressor') { F.fluid = 8; r.text = 'Fluid bolus running.'; }
        else if (a === 'xray') r.text = 'Film ordered. About 20 minutes.';
        else if (a === 'sedate') { this.fx.sedated = this.t; r.text = 'Sedation given.'; }
        else if (this.id === 'wean') { this.decision = a; r.text = 'Reported.'; }
        else r.text = 'No breathing trial is running.';
        break; }
      case 'finish': break;
      default: r.ok = false;
    }
    this.note(name, { k: a, v: b, ok: r.ok, f });
    if (name === 'finish' || (name === 'call' && this.decision && this.id === 'wean')) this._end('done');
    return r;
  }
  _chest() {
    const F = this.F;
    if (this.open) return ['open', this.P.drive && this._drive().rate ? 'Breathing room air through the open tube.' : 'Chest is not moving.'];
    if (this.leak > 0.3) return ['leak', 'Chest barely rises. Gurgling at the mouth.'];
    if (F.tension && F.tension.k > 0.15) return ['tension', (F.tension.side === 'L' ? 'Left' : 'Right') + ' side high and still. Neck veins full.'];
    if (this.mainstem) return ['oneside', 'Right side rises. Left side is still.'];
    if (F.distress > 8) return ['distress', 'Fast, shallow breaths. Neck muscles working.'];
    if (this.autoPeep > 4) return ['full', 'Chest stays full. Next breath lands before he empties.'];
    if (F.saw > 0) return ['rattle', 'Chest rises less. Rattle with each breath.'];
    if (F.rAdd > 15) return ['slowout', 'Slow, long breath out.'];
    if (this.set.mode === 'PS') return ['calm', 'Breathing easily. Calm.'];
    return ['even', 'Chest rises evenly, both sides.'];
  }
  sounds() {
    const F = this.F, one = s => ({ L: s, R: s });
    if (this.open) return one(this.P.drive && this._drive().rate ? 'quiet' : 'absent');
    if (F.tension && F.tension.k > 0.15) return F.tension.side === 'L' ? { L: 'absent', R: 'quiet' } : { L: 'quiet', R: 'absent' };
    if (this.mainstem) return { L: 'absent', R: 'clear' };
    if (this.leak > 0.3) return one('leak');
    if (F.saw > 0) return one('coarse');
    if (F.rAdd > 15 || this.P.wheeze) return one('wheeze');
    if (this.P.crackles) return one('crackles');
    return one('clear');
  }

  // ---------------------------------------------------------------- simulation
  run(seconds, dt) { dt = dt || 0.01; const n = Math.round(seconds / dt); for (let i = 0; i < n && !this.over; i++) this.step(dt); return this; }
  step(dt) {
    if (this.over) return;
    this.t += dt;
    if (this.scn.tick) this.scn.tick(this, dt);
    this._faults(dt);
    this._mech(dt);
    this.acc += dt;
    if (this.acc >= 0.25) { const d = this.acc; this.acc = 0; this._gas(d); this._hemo(d); this._alarms(); this._endCheck(d); }
  }
  _warm() {
    this.V = this.set.peep * this.Cs; this.recruitP = this.set.peep; this.warming = true;
    for (let i = 0; i < 4500; i++) this._mech(0.01);
    const P = this.P, VA = Math.max(this.vaRate, 0.5), fi = this.set.fio2 / 100;
    this.PaCO2 = clamp(0.863 * P.vco2 / VA, 15, 110); this.PAO2 = clamp(713 * fi - 0.863 * P.vo2 / VA, 30, 700); this.vaO2 = fi; this.itpAvg = this.m.pmean ? this.itpAvg : this.set.peep;
    for (let i = 0; i < 8; i++) { this._gas(0.25); this.spo2 = this.SaO2; this._hemo(60); }
    for (let i = 0; i < 1500; i++) { this._mech(0.01); if (i % 25 === 0) { this._gas(0.25); this._hemo(0.25); } }
    this.spo2 = this.SaO2; this.warming = false; this.t = 0; this.log = []; this.minSpo2 = this.spo2; this.minMap = this.map; this.maxPplat = 0; this.lastBreathT = -this.tBr; this.lowO2T = 0; this.lowBpT = 0; this.sbtT = 0;
    this._alarms(); this.base = { ppeak: this.m.ppeak, pplat: this.m.palvEI, vte: this.m.vte, map: this.map, spo2: this.spo2 };
  }
  _drive() {
    const d = this.P.drive; if (!d) return { rate: 0, pmus: 0, dur: 1 };
    const o = typeof d === 'function' ? d(this) : d;
    return this.fx.sedated != null ? { rate: o.rate * 0.45, pmus: o.pmus * 0.4, dur: o.dur || 1 } : o;
  }
  _pmus() {
    const d = this._drive(); if (!d.rate || !d.pmus) return 0;
    const now = this.warming ? this.tw : this.t;
    if (now >= this.nextEff) { this.effT0 = now; this.effDur = d.dur || 1; this.effAmp = d.pmus * (0.94 + 0.12 * this.rand()); this.nextEff = now + 60 / d.rate * (0.95 + 0.1 * this.rand()); }
    const x = (now - this.effT0) / (this.effDur || 1);
    return x >= 0 && x < 1 ? this.effAmp * Math.sin(Math.PI * x) : 0;
  }
  _faults(dt) {
    const F = this.F, T = F.tension;
    if (T && !T.done) {
      if (this.fx.decompAt != null && this.t >= this.fx.decompAt) { T.k = Math.max(0, T.k - dt / 18); if (T.k === 0) T.done = true; }
      else if (this.t >= this.onset) T.k = Math.min(1, T.k + dt * (T.k < 0.3 ? 0.03 : T.k < 0.7 ? 1 / 300 : 1 / 120));   // signs within seconds, about two minutes of holding on, then a fast slide
      F.cFac = 1 - 0.55 * Math.min(1, T.k / 0.3) - 0.15 * T.k; F.shuntAdd = 0.3 * T.k; F.obstr = 58 * Math.pow(T.k, 1.5);
    }
    if (this.open) this.openT += dt;
    // a hold needs a passive breath: give up if the patient keeps triggering or the mode no longer allows it
    const H = this.holdReq;
    if ((H.insp || H.exp) && this.phase !== 'pause' && this.phase !== 'exphold' && (this.set.mode === 'PS' || this.t - this.holdAt > 12)) { H.insp = H.exp = false; this.note('nohold'); }
    if (this.set.mode === 'PS' && this.set.ps <= 8 && !this.open) this.sbtT += dt;
  }
  _mech(dt) {
    if (this.warming) this.tw = (this.tw || -60) + dt;
    const s = this.set, P = this.P, F = this.F, open = this.open, leak = this.leak, Cs = this.Cs, peep = this.peepEff;
    const Ri = P.R + F.rAdd + (this.mainstem ? 3 : 0), Re = P.Rexp + F.rAdd + F.rExpAdd;
    const pm = this._pmus(); this.pm = pm;
    const Pel = this.V / Cs - pm;
    const ctl = s.mode !== 'PS', period = 60 / s.rate, tiSet = Math.min(s.ti, period - 0.3);
    let lung = 0, vent = 0, paw = 0, endInsp = false;
    this.tPh += dt; this.tBr += dt;
    if (this.phase === 'insp') {
      if (s.mode === 'VC') {
        const mean = s.vt / 1000 / tiSet, f = s.ramp ? mean * (1.5 - this.tPh / tiSet) : mean;
        vent = f; lung = open ? 0 : f * (1 - leak); paw = open ? 1.5 * f : Pel + Ri * lung;
        if (this.tPh >= tiSet) endInsp = true;
      } else {
        const target = peep + (s.mode === 'PC' ? s.pinsp : s.ps) * Math.min(1, this.tPh / 0.1);
        if (open) { vent = 1; paw = 1.5; }
        else { const f = clamp((target - Pel) / Ri, 0, 2.5); vent = f; lung = f * (1 - leak); paw = Math.min(target, Pel + Ri * f); }
        this.pkFlow = Math.max(this.pkFlow, vent);
        if (s.mode === 'PC' ? this.tPh >= tiSet : ((this.tPh > 0.3 && vent < 0.25 * this.pkFlow) || this.tPh > 2.2)) endInsp = true;
      }
      if (paw >= this.lim.pmax) { paw = this.lim.pmax; this.hiP = true; endInsp = true; }
      this.b.ti = this.tPh;
    } else if (this.phase === 'pause') {
      paw = open ? 0 : Pel;
      if (this.tPh >= 1) { this._measure('pplat', paw); this.phase = 'exp'; this.tPh = 0; }
    } else if (this.phase === 'exphold') {
      paw = open ? 0 : Pel;
      if (this.tPh >= 1.5) { this._measure('tpeep', paw); this._newBreath(); }
    } else {
      paw = peep;
      if (!open) { lung = Pel > peep ? -(Pel - peep) / Re : Math.min((peep - Pel) / Ri, 1.5); vent = lung < 0 ? lung * (1 - leak) : lung; }
      const due = ctl && this.tBr >= period;
      const trig = !open && pm > 0 && lung > 0.04 && this.tPh > 0.25 && this.effTrig !== this.effT0;
      if (due || trig) {
        if (trig) this.effTrig = this.effT0;
        if (due && !trig && this.holdReq.exp) { this.phase = 'exphold'; this.tPh = 0; this.eef = vent; }
        else { this.eef = vent; this._newBreath(); }
      }
    }
    if (open) lung = -Pel / (Pel > 0 ? Re : Ri);          // lungs open to the room through the tube
    if (endInsp) {
      this.palvEI = (this.V + lung * dt) / Cs;
      if (this.holdReq.insp && ctl) { this.phase = 'pause'; this.tPh = 0; } else { this.phase = 'exp'; this.tPh = 0; }
    }
    this.V = Math.max(0, this.V + lung * dt);
    if (lung > 0) this.b.lungIn += lung * dt;
    if (vent > 0) this.b.vi += vent * dt; else this.b.ve -= vent * dt;
    this.volD = Math.max(0, this.volD + vent * dt);
    this.pawS += (paw - this.pawS) * Math.min(1, dt / 0.02);
    if (this.phase !== 'exp' || endInsp) this.b.pk = Math.max(this.b.pk, paw);
    this.b.psum = (this.b.psum || 0) + paw * dt;
    this.itpAvg += (this.V / Cs - this.itpAvg) * Math.min(1, dt / 4);
    const tide = clamp((this.V - (this.b.v0 || 0)) / 0.45, 0, 1.4), T = F.tension;
    this.side.R = tide * (T && T.side === 'R' ? 1 - 0.95 * Math.min(1, T.k * 3) : 1);
    this.side.L = tide * (this.mainstem ? 0.04 : T && T.side === 'L' ? 1 - 0.95 * Math.min(1, T.k * 3) : 1);
    const ripple = F.saw > 0 && Math.abs(vent) > 0.05 ? F.saw * 0.05 * Math.sin(this.tBr * 58) * Math.sqrt(Math.abs(vent)) : 0;
    this.w.p = this.pawS; this.w.f = (vent + ripple) * 60; this.w.v = this.volD * 1000;
  }
  _measure(kind, value) {
    const m = this.meas, s = this.set;
    if (kind === 'pplat') {
      m.pplat = value; m.pplatT = this.t; this.holdReq.insp = false;
      const base = m.tpeep != null && this.t - m.tpeepT < 120 ? m.tpeep : this.peepEff;
      m.dp = value - base; m.cstat = m.dp > 0.5 ? this.b.vi * 1000 / m.dp : null;
      m.raw = s.mode === 'VC' && !s.ramp && this.b.ti > 0 ? Math.max(0, (this.b.pk - value) / (this.b.vi / this.b.ti)) : null;
      this.note('pplat', { v: r1(value), dp: r1(m.dp), ppeak: r1(this.b.pk) });
    } else {
      m.tpeep = value; m.tpeepT = this.t; this.holdReq.exp = false;
      this.note('tpeep', { v: r1(value), auto: r1(Math.max(0, value - this.peepEff)) });
    }
  }
  _newBreath() {
    const b = this.b, m = this.m, dur = Math.max(this.tBr, 0.2), P = this.P;
    if (this.breaths > 0 || this.warming) {
      m.ppeak = b.pk; m.vti = b.vi; m.vte = b.ve; m.eef = (this.eef || 0) * 60; m.pmean = (b.psum || 0) / dur; m.palvEE = this.V / this.Cs; m.palvEI = this.palvEI || 0;
      m.ti = b.ti; m.te = Math.max(0.1, dur - b.ti); m.peep = this.pawS; m.hiP = this.hiP;
      this.hist.push({ dur, vte: b.ve, lungIn: b.lungIn }); if (this.hist.length > 6) this.hist.shift();
      const h = this.hist.slice(-4); m.rate = 60 / (h.reduce((a, x) => a + x.dur, 0) / h.length); m.mve = m.rate * h.reduce((a, x) => a + x.vte, 0) / h.length;
      const vd = 2.2 * this.ibw / 1000 * (this.mainstem ? 0.85 : 1), dead = clamp(P.alvDead + P.trapDead * this.autoPeep, 0, 0.7);
      const va = Math.max(0, b.lungIn - vd) * (1 - dead) * 60 / dur;
      this.vaRate = this.vaRate * 0.5 + va * 0.5; this.lastDur = dur; this.lastBreathT = this.warming ? 0 : this.t;
      const wash = clamp((b.ve - 0.5 * vd) / (0.6 * vd), 0, 1);
      m.etco2 = this.open ? 0 : Math.max(0, (this.PaCO2 * (1 - 0.9 * dead) - 1) * wash);
      this.maxPplat = Math.max(this.maxPplat || 0, m.palvEI);
    }
    this.breaths++; this.hiP = false; this.pkFlow = 0; this.volD = 0; this.phase = 'insp'; this.tPh = 0; this.tBr = 0;
    this.b = { pk: 0, vi: 0, ve: 0, lungIn: 0, ti: 0, psum: 0, v0: this.V };
  }
  _gas(dt) {
    const P = this.P, F = this.F, fi = this.fio2Now / 100, peep = this.peepEff;
    this.recruitP += (peep - this.recruitP) * Math.min(1, dt / (peep > this.recruitP ? 8 : 5));
    this.msLag += ((this.mainstem ? 1 : 0) - this.msLag) * Math.min(1, dt / 10);
    if (!this.warming && this.t - this.lastBreathT > Math.max(8, 2.5 * this.lastDur)) this.vaRate *= Math.exp(-dt / 3);
    const VA = this.vaRate; this.vaO2 = this.open ? 0.21 : fi;
    const uptake = P.vo2 * clamp(this.PAO2 / 40, 0, 1);
    this.PAO2 = clamp(this.PAO2 + (VA * (713 * this.vaO2 - this.PAO2) - 0.863 * uptake) / P.frc * dt / 60, 8, 713);
    // CO2 store sized so a change in ventilation shows within a few minutes (faster than a real body)
    this.PaCO2 = clamp(this.PaCO2 + clamp((P.vco2 - VA * this.PaCO2 / 0.863) / 11, -60, 6) * dt / 60, 10, 140);
    this.pH = 6.1 + Math.log10(P.hco3 / (0.03 * this.PaCO2));
    const sh = clamp(P.shunt0 * Math.exp(-(this.recruitP - 5) * P.recruit) + F.shuntAdd + 0.22 * this.msLag, 0.02, 0.85); this.shunt = sh;
    const cap = 1.34 * P.hb, Pc = Math.max(this.PAO2 * (1 - P.vqFrac) - P.vq, 6), C = p => cap * sat(p, this.pH) + 0.003 * p;
    const av = 5 * (1 + Math.max(0, 70 - this.map) / 40), Ca = Math.max(C(Pc) - sh / (1 - sh) * av, 0.3);
    let lo = 4, hi = Pc; for (let i = 0; i < 22; i++) { const mid = (lo + hi) / 2; if (C(mid) < Ca) lo = mid; else hi = mid; }
    this.PaO2 = (lo + hi) / 2; this.SaO2 = sat(this.PaO2, this.pH) * 100;
    this.spo2 += (this.SaO2 - this.spo2) * Math.min(1, dt / 9);
    if (!this.warming) this.minSpo2 = Math.min(this.minSpo2, this.spo2);
  }
  _hemo(dt) {
    const P = this.P, F = this.F;
    const drop = P.preload * 3.2 * Math.max(0, P.transmit * this.itpAvg - 4.5) + F.obstr, hyp = this.SaO2 < 65 ? (65 - this.SaO2) * 1.6 : 0;
    this.map += (clamp(P.map0 + F.fluid - drop - hyp, 12, 130) - this.map) * Math.min(1, dt / 12);
    const hrT = this.SaO2 < 50 ? 36 : clamp(P.hr0 + 0.9 * Math.max(0, P.map0 - this.map) + Math.max(0, 92 - this.SaO2) * 1.8 + Math.max(0, this.PaCO2 - 50) * 0.25 + F.distress, 30, 170);
    this.hr += (hrT - this.hr) * Math.min(1, dt / 10);
    if (!this.warming) this.minMap = Math.min(this.minMap, this.map);
  }
  _alarms() {
    const a = [], m = this.m, s = this.set, L = this.lim, ctl = s.mode !== 'PS';
    if (this.t - this.lastBreathT > 20) a.push({ id: 'apnea', pri: 'high', text: 'Apnea' });
    else {
      if (m.hiP) a.push({ id: 'phigh', pri: 'high', text: 'Airway pressure high' });
      if (ctl && m.ppeak < Math.max(L.plow, s.peep + 5)) a.push({ id: 'plow', pri: 'high', text: 'Airway pressure low' });
      if (m.vte < (s.mode === 'VC' ? 0.7 * s.vt / 1000 : L.vteLo)) a.push({ id: 'vtlow', pri: 'med', text: 'Exhaled volume low' });
      if (m.mve < L.mvLo) a.push({ id: 'mvlow', pri: m.mve < 1.5 ? 'high' : 'med', text: 'Minute volume low' });
      if (m.mve > L.mvHi) a.push({ id: 'mvhigh', pri: 'low', text: 'Minute volume high' });
      if (m.rate > L.rrHi) a.push({ id: 'rrhigh', pri: 'med', text: 'Breathing rate high' });
    }
    if (this.spo2 < 90) a.push({ id: 'spo2', pri: this.spo2 < 85 ? 'high' : 'med', text: 'SpO2 low' });
    if (this.map < 65) a.push({ id: 'bp', pri: this.map < 55 ? 'high' : 'med', text: 'Blood pressure low' });
    if (this.hr > 130) a.push({ id: 'hr', pri: 'med', text: 'Heart rate high' }); else if (this.hr < 45) a.push({ id: 'hr', pri: 'high', text: 'Heart rate low' });
    const rank = { high: 0, med: 1, low: 2 }; a.sort((x, y) => rank[x.pri] - rank[y.pri]);
    this.alarms = a;
  }
  _endCheck(dt) {
    this.lowO2T = this.SaO2 < 55 ? this.lowO2T + dt : 0; this.lowBpT = this.map < 40 ? this.lowBpT + dt : 0;
    if (this.tube.depth <= 16) this._end('tubeout');
    else if (this.lowO2T > 20 || this.lowBpT > 15) this._end('arrest');
    else if (this.t >= this.scn.minutes * 60) this._end('time');
  }
  _end(reason) { if (!this.over) this.over = { reason, t: this.t }; }

  // ---------------------------------------------------------------- guide and grading
  // The next useful step. Order: finish what is in hand, undo anything the learner did that would keep the patient in trouble,
  // then the scenario's own next step. A recovery wait or a Finish is only offered once nothing of the learner's own making is in the way,
  // and Finish is never offered as a success while the score sheet would fail.
  hint() {
    if (this.over) return null;
    if (this.holdReq.insp || this.holdReq.exp || this.phase === 'pause' || this.phase === 'exphold') return { t: 'Holding. Read the number.', wait: true };
    if (this.F.open && this.id !== 'trap') return { t: 'Reconnect the circuit.', want: 'act:disconnect' };
    let h = this._stray(true) || this.scn.hint(this);
    if (h && (h.rec || (h.fin && !this.wouldPass()))) h = this._stray(false) || (h.fin ? { t: 'Points are already lost. Finish and review.', want: 'act:finish', fin: true, lost: true } : h);
    if (h && h.want && h.want.slice(0, 4) === 'set:' && typeof h.val === 'number') {   // always a value the dial can show, never the one it is already on
      const k = h.want.slice(4), cur = this.set[k]; let val = snapSetting(k, h.val);
      if (val === cur && h.val !== cur) val = stepSetting(k, cur, h.val > cur ? 1 : -1);
      h.val = val;
    }
    return h;
  }
  wouldPass() { return this.score().pass; }
  // A tube or a setting the learner has moved away from where the case started. far: only what is far enough out to be the problem itself.
  _stray(far) {
    const tb = this.tube, v = this.set, wean = this.id === 'wean';
    if (tb.moved && (far ? tb.depth >= 26 || tb.depth <= 18 : tb.depth > 24 || tb.depth < 20)) return { t: `Tube is at ${tb.depth} cm. Set it to ${tb.home}.`, want: 'fix:depth', val: tb.home, lo: tb.home, hi: tb.home };
    if (!wean && v.mode !== 'VC') return { t: v.mode === 'PS' ? 'No breaths of their own. Back to volume control.' : 'Back to volume control.', want: 'set:mode', val: 'VC' };
    const shown = v.mode === 'VC' ? ['vt', 'rate', 'peep', 'ti', 'fio2'] : v.mode === 'PC' ? ['rate', 'peep', 'ti', 'fio2'] : ['peep', 'fio2'];
    for (const k of this.scn.keep || []) {
      if (!shown.includes(k) || v[k] === this.set0[k]) continue;
      const home = this.set0[k], r = this.sane(k), show = x => (k === 'ti' ? x.toFixed(1) : x);
      if (!far && k === 'fio2' && v[k] > home) continue;   // extra oxygen is never what holds a recovery back
      if (!far) return { t: `Put ${KEEP_NAME[k]} back to ${show(home)}.`, want: 'set:' + k, val: home, lo: home, hi: home };
      if (v[k] < r[0] - 1e-9 || v[k] > r[1] + 1e-9) return { t: `${KEEP_NAME[k]} ${show(v[k])} is far off. Back to ${show(home)}.`, want: 'set:' + k, val: home, lo: home, hi: home };
    }
    return null;
  }
  // The band a setting the scenario does not ask to change may sit in before the guide calls it the problem.
  sane(k) {
    const o = this.scn.sane && this.scn.sane[k]; if (o) return o;
    return k === 'vt' ? [Math.ceil(5.5 * this.ibw / 10) * 10, Math.floor(8.5 * this.ibw / 10) * 10] : KEEP_BAND[k];
  }
  score() {
    const items = this.scn.grade(this), why = this.over && this.over.reason;
    if (why === 'arrest') items.push(item('Patient kept alive', 25, 0, 'The patient arrested before the problem was fixed.', true));
    if (why === 'tubeout') items.push(item('Airway kept in place', 25, 0, 'The tube was pulled out of the airway.', true));
    if (this.harm.decomp) items.push(item('No needle without a pneumothorax', 20, 0, 'Decompression was called for a chest that did not need it.', true));
    const max = items.reduce((a, i) => a + i.pts, 0), got = items.reduce((a, i) => a + i.got, 0), pct = max ? Math.round(got / max * 100) : 0;
    const crits = items.filter(i => i.crit && i.got < i.pts * 0.5), pass = pct >= 80 && !crits.length;
    const letter = !pass && crits.length ? 'F' : pct >= 90 ? 'A' : pct >= 80 ? 'B' : pct >= 70 ? 'C' : 'F';
    return { items, pct, pass, letter, crits, seconds: Math.round(this.t), minSpo2: Math.round(this.minSpo2), reason: why || 'open' };
  }
}

const KEEP_BAND = { rate: [10, 24], peep: [0, 8], ti: [0.6, 1.2], fio2: [30, 100] }, KEEP_NAME = { vt: 'Tidal volume', rate: 'Rate', peep: 'PEEP', ti: 'Breath-in time', fio2: 'Oxygen' };
const SOUND_TEXT = { clear: 'clear air entry.', absent: 'no breath sounds.', quiet: 'faint air entry.', coarse: 'coarse rattling.', wheeze: 'tight wheeze, long breath out.', crackles: 'fine crackles.', leak: 'air entry, leak heard at the neck.' };

// Does what the control named in a hint would do. Used by the engine-level tests; the page does the same through its buttons.
export function applyHint(sim, h) {
  if (!h || h.wait || !h.want) return false;
  const [kind, k] = h.want.split(':');
  if (kind === 'set') return sim.change(k, h.val);
  if (kind === 'key' || kind === 'act') return !!sim.act(k);
  if (kind === 'fix') { if (!sim.did('circuit')) sim.act('circuit'); return !!sim.act('fix', k, h.val); }
  if (kind === 'call') return !!sim.act('call', k);
  return false;
}
export function autoplay(id, opts) {
  const sim = new VentSim(id, opts); let guard = 0;
  while (!sim.over && guard++ < 4000) sim.run(applyHint(sim, sim.hint()) ? 2 : 1);
  return sim;
}

// ---------------------------------------------------------------- scenarios
// A plain adult with nothing wrong and nothing scheduled: used by the tests to check the physics on its own.
export const BENCH = { id: 'bench', name: 'Bench', minutes: 60, patient: { age: 40, sex: 'M', cm: 175, kg: 75, why: '' }, setup() {}, hint() { return null; }, grade() { return []; } };
const settle = (s, sec, keys) => s.t - Math.max(0, s.tSet.apply(s, keys)) < sec && s.tSet.apply(s, keys) >= 0;
const WAIT = (t, sub) => (sub ? { t, sub, wait: true, want: 'speed' } : { t, wait: true, want: 'speed' });
const REC = t => ({ t, wait: true, want: 'speed', rec: true });          // waiting for the patient to recover: nothing of the learner's making may be in the way
const FIN = t => ({ t, want: 'act:finish', fin: true });
const PROMPT = 60;   // seconds from onset inside which a treatment given on bedside evidence needs no further work-up
const SIMTIME = { gas: 'Sim time. At the bedside allow 20 to 30 minutes.', sbt: 'Sim time. A real trial runs 30 to 120 minutes.' };
// Rates the grade accepts for a first set-up (12 to 20, heading for a normal CO2), or null when the present rate is one of them.
function rateFix(s) {
  const v = s.set, ok = r => { const c = s.co2Steady(r); return c > 33 && c < 49; }, good = [];
  for (let r = 12; r <= 20; r++) if (ok(r)) good.push(r);
  const inBand = v.rate >= 12 && v.rate <= 20;
  if (!s.co2Known || !good.length) return inBand ? null : { val: 16, lo: 14, hi: 18 };
  if (inBand && ok(v.rate)) return null;
  const val = good.includes(16) ? 16 : good.reduce((a, r) => (Math.abs(s.co2Steady(r) - 40) < Math.abs(s.co2Steady(a) - 40) ? r : a), good[0]);
  return { val, lo: good[0], hi: good[good.length - 1] };
}
// What the learner has done about a peak-pressure problem: the treatment, the work-up, and whether the treatment was justified and prompt.
function peakFacts(s) {
  const t0 = s.onset, sec = s.variant === 'secretions', tr = s.log.find(e => e.a === (sec ? 'suction' : 'neb') && e.t >= t0), right = !!tr;
  const hold = s.log.find(e => e.a === 'pplat' && e.t >= t0), both = s.did('listenL', t0) && s.did('listenR', t0);
  const evid = right && ((hold && hold.t <= tr.t) || s.found('chest', t0, ['rattle', 'slowout'], tr.t) || s.found('listenL', t0, ['coarse', 'wheeze'], tr.t) || s.found('listenR', t0, ['coarse', 'wheeze'], tr.t));
  const other = s.log.some(e => e.a === (sec ? 'neb' : 'suction')), early = s.log.some(e => (e.a === 'suction' || e.a === 'neb') && e.t < t0);
  return { sec, right, hold, both, prompt: !!evid && tr.t - t0 <= PROMPT, other, early };
}
function platFacts(s) {
  const t0 = s.onset, ms = s.variant === 'mainstem', call = s.log.find(e => e.a === 'call' && e.k === 'decomp' && e.t >= t0), move = s.last('fix', 'depth');
  const fixed = ms ? !!s.fx.slipped && s.tube.depth >= 20 && s.tube.depth <= 24 : !!call && s.fx.decompAt != null, tFix = ms ? (move ? move.t : 0) : call ? call.t : 0;
  // the tube sheet shows the depth, so a pull-back is always made on what was seen; a needle needs a one-sided chest first
  const evid = fixed && (ms || s.found('chest', t0, ['tension'], tFix) || s.found('listenL', t0, ['absent'], tFix) || s.found('listenR', t0, ['absent'], tFix));
  const hold = s.log.find(e => e.a === 'pplat' && e.t >= t0), both = s.did('listenL', t0) && s.did('listenR', t0);
  const look = ms ? s.did('circuit', t0) || fixed : s.did('chest', t0) || s.did('circuit', t0);
  return { ms, call, fixed, hold, both, look, o2: s.did('o2', t0), prompt: !!evid && tFix - t0 <= PROMPT };
}

export const SCENARIOS = [
  { id: 'first', name: 'First settings', line: 'New tube. Size the breath to the patient.', task: 'Just intubated. Set the ventilator for her.', minutes: 8, keep: ['ti'],
    patient: { age: 58, sex: 'F', cm: 160, kg: 82, why: 'Overdose with aspiration. Not protecting her airway.' },
    setup(s) { Object.assign(s.P, { C: 46, R: 10, shunt0: 0.12, recruit: 0.09, vqFrac: 0.45, vco2: 185, map0: 84, hr0: 88, crackles: true }); Object.assign(s.set, { vt: 650, rate: 10, peep: 0, fio2: 100, ti: 1 }); },
    hint(s) {
      const k = s.ibw, v = s.set, tgt = r10(7 * k), sp = Math.round(s.spo2);
      if (v.mode !== 'VC') return { t: 'Use volume control.', want: 'set:mode', val: 'VC' };
      if (v.vt / k > 8 || v.vt / k < 6) return { t: `Ideal weight ${Math.round(k)} kg. Tidal volume ${tgt}.`, want: 'set:vt', val: tgt, lo: Math.ceil(6 * k / 10) * 10, hi: Math.floor(8 * k / 10) * 10 };
      const rr = rateFix(s);   // same test as the grade: a rate from 12 to 20 that clears the CO2 at this breath size
      if (rr) return { t: rr.val === 16 ? 'Rate 16.' : `Rate ${rr.val} to clear the CO2.`, want: 'set:rate', val: rr.val, lo: rr.lo, hi: rr.hi };
      if (v.peep < 5 || v.peep > 8) return { t: 'PEEP 5.', want: 'set:peep', val: 5, lo: 5, hi: 8 };
      if (v.fio2 > 60) return { t: `Oxygen is still ${v.fio2}%. Down to 60%.`, want: 'set:fio2', val: 60, lo: 60, hi: 60 };
      if (s.o2Until > 0 && s.t < s.o2Until + 40) return WAIT('Let the 100% oxygen wear off.');
      if (settle(s, 40, ['fio2', 'peep'])) return WAIT('Let the SpO2 settle.');
      const lastO2 = s.last('set', 'fio2'), cameUp = !!lastO2 && lastO2.v > lastO2.old;   // after a step back up, do not step down again for the same reading
      if (s.spo2 > (cameUp ? 97.4 : 96.4) && v.fio2 > 30) { const nv = snapSetting('fio2', v.fio2 - 10); return { t: `SpO2 ${sp}. Oxygen down to ${nv}%.`, want: 'set:fio2', val: nv, lo: nv, hi: nv }; }
      if (s.spo2 < 91.5 && v.fio2 < 60) { const nv = Math.min(60, snapSetting('fio2', v.fio2 + 10)); return { t: `SpO2 ${sp}. Oxygen up to ${nv}%.`, want: 'set:fio2', val: nv, lo: stepSetting('fio2', v.fio2, 1), hi: nv }; }
      if (s.spo2 < 91.5 && v.peep < 8) return { t: `SpO2 ${sp}. PEEP up to 8.`, want: 'set:peep', val: 8, lo: v.peep + 1, hi: 8 };
      if (!s.did('pplat', Math.max(0, s.tSet('vt', 'peep')))) return { t: 'Insp hold. Check the plateau.', want: 'key:insphold' };
      return FIN('Settings fit her. Finish.');
    },
    grade(s) {
      const k = s.ibw, v = s.set, q = s.mlkg, co2 = s.co2Steady(), sp = s.spo2, held = s.did('pplat', Math.max(0, s.tSet('vt', 'peep')));
      return [
        item('Tidal volume 6 to 8 mL/kg ideal weight', 30, q >= 5.8 && q <= 8.2 ? 30 : q > 8.2 && q <= 9.2 ? 12 : 0, `Ended at ${q.toFixed(1)} mL/kg for an ideal weight of ${Math.round(k)} kg. Height sets lung size, not the scale.`, true),
        item('Rate that clears CO2', 15, v.rate >= 12 && v.rate <= 20 && co2 > 32 && co2 < 50 ? 15 : co2 > 28 && co2 < 60 ? 8 : 0, `Rate ${v.rate} heads for a CO2 near ${Math.round(co2)}.`),
        item('PEEP 5 to start', 15, v.peep >= 5 && v.peep <= 8 ? 15 : 0, `Ended on PEEP ${v.peep}. A tube takes away the natural PEEP.`),
        item('Oxygen turned down from 100%', 20, v.fio2 <= 60 && sp >= 91 ? 20 : v.fio2 <= 60 ? 10 : v.fio2 < 100 ? 8 : 0, `Ended on ${v.fio2}% with SpO2 ${Math.round(sp)}.`),
        item('SpO2 held in the 92 to 97 band', 10, sp >= 91.5 && sp <= 97.4 ? 10 : sp >= 90 ? 5 : 0, sp > 97.4 ? 'SpO2 above 97 means oxygen can still come down.' : `SpO2 ${Math.round(sp)} at the end.`),
        item('Plateau checked after sizing the breath', 10, held && s.meas.pplat <= 30 ? 10 : 0, held ? `Plateau ${Math.round(s.meas.pplat)}.` : 'An inspiratory hold confirms the breath is safe.'),
      ];
    } },

  { id: 'ards', name: 'Protect the lung', line: 'ARDS. Small breaths, check the plateau.', task: 'ARDS. Make these settings lung-protective.', minutes: 8, keep: ['ti'], sane: { ti: [0.6, 1] },
    patient: { age: 46, sex: 'M', cm: 178, kg: 95, why: 'Severe pneumonia. Both lungs white on the film.' },
    setup(s) { Object.assign(s.P, { C: 21, cRecruit: 0.035, R: 12, alvDead: 0.3, vco2: 240, vo2: 280, shunt0: 0.38, recruit: 0.05, vqFrac: 0.2, frc: 1.2, hco3: 23, hb: 11, map0: 78, hr0: 108, preload: 1.2, transmit: 0.25, crackles: true }); Object.assign(s.set, { vt: 560, rate: 16, peep: 5, fio2: 80, ti: 0.9 }); },
    hint(s) {
      const k = s.ibw, v = s.set, q = v.vt / k, v6 = r10(6 * k), v5 = r10(5 * k), tCh = Math.max(0, s.tSet('vt', 'peep', 'mode', 'pinsp')), M = s.meas;
      const tHold = Math.max(tCh, s.tSet('rate', 'ti')), held = s.did('pplat', tHold);   // the guide wants the plateau read on what is actually set now
      if (v.mode !== 'VC') return { t: 'Use volume control.', want: 'set:mode', val: 'VC' };
      if (v.fio2 < 60 && s.spo2 < 88) return { t: `SpO2 ${Math.round(s.spo2)}. Oxygen back up to 80%.`, want: 'set:fio2', val: 80, lo: 60, hi: 100 };   // hypoxia first
      if (q > 6.5 || q < 3.8) return { t: q < 3.8 ? `Too small to clear CO2. Tidal volume ${v6}.` : `ARDS: 6 mL/kg. Tidal volume ${v6}.`, want: 'set:vt', val: v6, lo: Math.ceil(5.5 * k / 10) * 10, hi: Math.floor(6.5 * k / 10) * 10 };
      const want = q > 5.3 ? [26, 24, 30] : [30, 28, 35];
      if (v.rate < want[1] || v.rate > 35) return { t: `Smaller breaths: rate up to ${want[0]}.`, want: 'set:rate', val: want[0], lo: want[1], hi: want[2] };
      if (v.peep < 10 || v.peep > 16) return { t: 'High oxygen needs more PEEP. Set 12.', want: 'set:peep', val: 12, lo: 10, hi: 14 };
      if (!held && s.t - tHold < 20) return WAIT('Let the lung settle.');
      if (!held) return { t: 'Insp hold. Read the plateau.', want: 'key:insphold' };
      if (M.dp > 15.4 && q > 5.3) return { t: `Driving pressure ${Math.round(M.dp)}. Tidal volume ${v5}.`, want: 'set:vt', val: v5, lo: v5 - 20, hi: v5 + 10 };
      if (M.pplat > 30.4 && q > 4.3) { const nv = r10(4 * k); return { t: `Plateau ${Math.round(M.pplat)}. Tidal volume ${nv}.`, want: 'set:vt', val: nv, lo: nv - 10, hi: nv + 10 }; }
      if (settle(s, 45, ['peep', 'fio2'])) return WAIT('Let the SpO2 settle.');
      if (s.spo2 < 88 && v.fio2 < 100) { const nv = v.fio2 < 70 ? 80 : snapSetting('fio2', Math.min(100, v.fio2 + 10)); return { t: `SpO2 ${Math.round(s.spo2)}. Oxygen up to ${nv}%.`, want: 'set:fio2', val: nv, lo: stepSetting('fio2', v.fio2, 1), hi: 100 }; }
      const tAll = Math.max(tCh, s.tSet('rate')), g = s.abgs[s.abgs.length - 1];   // only a sample that was actually sent counts
      if ((!g || g.t < tAll) && s.t - tAll < 90) return WAIT('Give the CO2 two minutes.', SIMTIME.gas);
      if (!g || g.t < tAll) return { t: 'Draw a blood gas.', want: 'act:abg' };
      if (s.t < g.ready) return WAIT('Gas is running.');
      if (g.pH < 7.2 && v.rate < 35) return { t: `pH ${g.pH.toFixed(2)}. Rate up to ${Math.min(35, v.rate + 4)}.`, want: 'set:rate', val: Math.min(35, v.rate + 4), lo: Math.min(35, v.rate + 2), hi: 35 };
      return FIN(`pH ${g.pH.toFixed(2)}. Accept the CO2. Finish.`);
    },
    grade(s) {
      const k = s.ibw, q = s.mlkg, v = s.set, pl = s.m.palvEI, dp = pl - s.m.palvEE, tCh = Math.max(0, s.tSet('vt', 'peep', 'mode', 'pinsp')), held = s.did('pplat', tCh), gas = s.abgs.filter(g => g.ready <= s.t).pop();
      return [
        item('Tidal volume about 6 mL/kg ideal weight', 25, q <= 6.6 && q >= 3.8 ? 25 : q <= 7.2 ? 12 : 0, `Ended at ${q.toFixed(1)} mL/kg for an ideal weight of ${Math.round(k)} kg.`, true),
        item('Plateau measured on the final settings', 15, held ? 15 : s.did('pplat') ? 7 : 0, held ? `Plateau ${Math.round(s.meas.pplat)} on the hold.` : 'Repeat the inspiratory hold after each change to volume or PEEP.'),
        item('Plateau 30 or less', 15, pl <= 30.5 ? 15 : 0, `Plateau ended at ${Math.round(pl)}.`, true),
        item('Driving pressure 15 or less', 10, dp <= 15.4 ? 10 : dp <= 17 ? 5 : 0, `Plateau minus PEEP ended at ${Math.round(dp)}.`),
        item('PEEP raised to match the oxygen need', 10, v.peep >= 8 && v.peep <= 16 ? 10 : v.peep > 16 && v.peep <= 20 ? 5 : 0, `Ended on PEEP ${v.peep} with ${v.fio2}% oxygen.`),
        item('SpO2 88 or better', 10, s.spo2 >= 88 ? 10 : s.spo2 >= 85 ? 5 : 0, `SpO2 ${Math.round(s.spo2)} at the end.`),
        item('Gas checked, higher CO2 accepted', 10, gas && gas.t >= Math.max(0, s.tSet('vt')) && s.pH >= 7.2 ? 10 : gas ? 5 : 0, gas ? `Last gas pH ${gas.pH.toFixed(2)}, CO2 ${gas.paco2}. A pH above 7.20 is tolerated.` : 'A gas after the change shows the cost of the smaller breath. Bedside: 20 to 30 minutes later.'),
        item('Blood pressure kept', 5, s.minMap >= 60 ? 5 : 0, `Lowest mean pressure ${Math.round(s.minMap)}.`),
      ];
    } },

  { id: 'trap', name: 'Trapped gas', line: 'Obstructed lungs that cannot empty.', task: 'COPD, just intubated. Pressure is falling.', minutes: 6, keep: ['vt', 'peep', 'fio2'],
    patient: { age: 67, sex: 'M', cm: 172, kg: 61, why: 'COPD flare. Tired out on the mask.' },
    setup(s) { Object.assign(s.P, { C: 65, R: 16, Rexp: 36, alvDead: 0.2, trapDead: 0.03, vco2: 210, shunt0: 0.08, vqFrac: 0.3, frc: 3, hco3: 30, map0: 84, hr0: 96, preload: 1.1, transmit: 0.7, wheeze: true }); Object.assign(s.set, { vt: 520, rate: 22, peep: 5, fio2: 40, ti: 1.3 }); },
    tick(s, dt) { if (s.fx.neb != null && !s.fx.nebDone) { s.P.Rexp = Math.max(29, s.P.Rexp - dt * 0.25); if (s.P.Rexp <= 29) s.fx.nebDone = true; } },
    hint(s) {
      const v = s.set, tCh = Math.max(0, s.tSet('rate', 'ti', 'vt', 'mode'));
      if (s.F.open) return s.map >= 66 || s.t - s.fx.openAt > 25 ? { t: 'Gas is out. Reconnect.', want: 'act:disconnect' } : { t: 'Let the trapped gas out.', wait: true };
      if (v.mode !== 'VC') return { t: 'Use volume control.', want: 'set:mode', val: 'VC' };
      if (!s.did('tpeep')) return { t: 'Flow never reaches zero. Exp hold.', want: 'key:exphold' };
      if (s.map < 60 && s.autoPeep > 5 && !s.did('disconnect')) return { t: 'Pressure crashing. Disconnect briefly.', want: 'act:disconnect' };
      if (v.rate > 14) return { t: 'Give time to breathe out. Rate 12.', want: 'set:rate', val: 12, lo: 10, hi: 14 };
      if (v.rate < 10) return { t: 'Too slow to clear CO2. Rate 12.', want: 'set:rate', val: 12, lo: 10, hi: 14 };
      if (v.ti > 0.9) return { t: 'Shorter breath in: 0.8 seconds.', want: 'set:ti', val: 0.8, lo: 0.6, hi: 0.9 };
      if (s.fx.neb == null) return { t: 'Give a bronchodilator.', want: 'act:neb' };
      if (s.t - tCh < 25) return WAIT('Watch the flow reach zero.');
      if (!s.did('tpeep', tCh)) return { t: 'Exp hold again.', want: 'key:exphold' };
      if (s.map < 65) return REC('Pressure is coming back.');
      return FIN('Trapping gone. Finish.');
    },
    grade(s) {
      const v = s.set, te = s.m.te, ap = s.autoPeep, tCh = Math.max(0, s.tSet('rate', 'ti', 'vt', 'mode')), long = s.openT > 60;
      return [
        item('Auto-PEEP measured with an expiratory hold', 15, s.did('tpeep') ? 15 : 0, s.did('tpeep') ? `First hold showed total PEEP ${s.log.find(e => e.a === 'tpeep').v}.` : 'The hold shows the pressure hidden behind the set PEEP.'),
        item('More time to breathe out', 20, te >= 3 ? 20 : te >= 2.2 ? 10 : 0, `Ended with ${te.toFixed(1)} s to exhale at rate ${v.rate}.`),
        item('Trapped pressure cleared', 25, ap <= 3 ? 25 : ap <= 5 ? 12 : 0, `Auto-PEEP ended at ${ap.toFixed(1)}.`, true),
        item('Blood pressure recovered', 15, s.map >= 65 ? 15 : s.map >= 60 ? 7 : 0, `Mean pressure ${Math.round(s.map)} at the end.`),
        item('Hold repeated after the change', 10, s.did('tpeep', tCh) && tCh > 0 ? 10 : 0, 'A second hold proves the change worked.'),
        item('Kept safe while fixing it', 10, s.minSpo2 >= 88 && s.pH >= 7.2 && !long ? 10 : 0, long ? 'The circuit was left off too long.' : `Lowest SpO2 ${Math.round(s.minSpo2)}, pH ${s.pH.toFixed(2)}.`),
        item('Bronchodilator given', 5, s.fx.neb != null ? 5 : 0, 'Opening the airways shortens the breath out.'),
      ];
    } },

  { id: 'peak', name: 'Peak pressure alarm', line: 'Peak climbs. The plateau tells you where.', task: 'Routine check. Deal with what happens.', minutes: 5, variants: ['secretions', 'spasm'], keep: ['vt', 'rate', 'peep', 'ti', 'fio2'],
    patient: { age: 71, sex: 'F', cm: 163, kg: 58, why: 'Pneumonia, day 3 on the ventilator.' },
    setup(s) { Object.assign(s.P, { C: 45, R: 11, shunt0: 0.1, vqFrac: 0.2, map0: 82, hr0: 84 }); Object.assign(s.set, { vt: 420, rate: 16, peep: 5, fio2: 40, ti: 0.8 }); s.onset = 10; },
    tick(s, dt) {
      const F = s.F, e = s.t - s.onset; if (e < 0) return;
      if (s.variant === 'secretions') {
        if (s.fx.suction == null || s.fx.suction < s.onset) { F.rAdd = Math.min(40, e * 8) + clamp((e - 5) * 0.05, 0, 14); F.saw = 1; F.shuntAdd = Math.min(0.22, e * 0.0009); }
        else { F.rAdd = Math.max(0, F.rAdd - dt * 30); F.saw = 0; F.shuntAdd = Math.max(0, F.shuntAdd - dt * 0.006); s.fx.fixed = true; }
      } else if (s.fx.neb == null || s.fx.neb < s.onset) { F.rAdd = Math.min(32, e * 6) + clamp((e - 6) * 0.04, 0, 20); F.rExpAdd = Math.min(12, e * 2.4); }
      else { const k = Math.min(1, dt / 12); if (s.t - s.fx.neb > 4) { F.rAdd += (3 - F.rAdd) * k; F.rExpAdd += (1 - F.rExpAdd) * k; s.fx.fixed = true; } }
    },
    hint(s) {
      const t0 = s.onset, g = peakFacts(s);
      if (s.t < t0 + 6) return WAIT('All quiet. Watch the screen.');
      if (!g.right) {
        if (!g.hold) return { t: 'High pressure. Insp hold.', want: 'key:insphold' };
        if (!s.did('listenL', t0)) return { t: 'Plateau is normal: airway problem. Listen left.', want: 'act:listenL' };
        if (!s.did('listenR', t0)) return { t: 'Listen right.', want: 'act:listenR' };
        return g.sec ? { t: 'Rattling. Suction the tube.', want: 'act:suction' } : { t: 'Wheeze. Give a bronchodilator.', want: 'act:neb' };
      }
      if (!g.prompt) {   // treated without the work-up, or late: confirm it the same way
        if (!g.hold) return { t: 'Treated. Insp hold to check the plateau.', want: 'key:insphold' };
        if (!s.did('listenL', t0)) return { t: 'Listen left to confirm.', want: 'act:listenL' };
        if (!s.did('listenR', t0)) return { t: 'Listen right to confirm.', want: 'act:listenR' };
      }
      if (s.m.ppeak > 30 || s.m.hiP || s.spo2 < 90) return REC('Watch the peak come down.');
      return FIN('Pressure is back down. Finish.');
    },
    grade(s) {
      const g = peakFacts(s), sec = g.sec, hold = g.hold, other = s.did('call', 0, 'decomp') || s.did('fix', 0, 'depth'), wrong = other || g.other || g.early;
      const seen = 'Treated on clear bedside signs inside a minute.';
      return [
        item('Peak compared with plateau', 20, hold || g.prompt ? 20 : 0, hold ? `Peak ${Math.round(hold.ppeak)}, plateau ${Math.round(hold.v)}. A wide gap means resistance.` : g.prompt ? seen + ' A hold would confirm it.' : 'An inspiratory hold separates airway from lung.'),
        item('Listened to both sides', 10, g.both || g.prompt ? 10 : 0, sec ? 'Coarse rattling points to secretions.' : 'A tight wheeze points to bronchospasm.'),
        item(sec ? 'Suctioned the tube' : 'Gave a bronchodilator', 35, g.right ? 35 : 0, sec ? 'A mucus plug was narrowing the tube.' : 'The airways were in spasm.', true),
        item('Peak pressure back under 30', 15, s.m.ppeak < 30 && !s.m.hiP ? 15 : 0, `Peak ended at ${Math.round(s.m.ppeak)}.`),
        item('SpO2 stayed above 88', 10, s.minSpo2 >= 88 ? 10 : 0, `Lowest SpO2 ${Math.round(s.minSpo2)}.`),
        item('No wrong turns', 10, wrong ? 0 : 10, other ? 'The tube and the chest were not the problem.' : g.early ? 'Treatment was given before anything was wrong.' : g.other ? (sec ? 'The bronchodilator was not needed: rattling means a plug.' : 'Suction was not needed: a wheeze means spasm.') : 'One problem, one treatment. Nothing extra was given.'),
      ];
    } },

  { id: 'plat', name: 'Both pressures up', line: 'Peak and plateau rise together.', task: 'Just turned for care. Deal with what happens.', minutes: 5, variants: ['mainstem', 'tension'], keep: ['vt', 'rate', 'peep', 'ti', 'fio2'],
    patient: { age: 34, sex: 'M', cm: 180, kg: 84, why: 'Car crash. Rib fractures, head injury.' },
    setup(s) { Object.assign(s.P, { C: 55, R: 9, shunt0: 0.07, vqFrac: 0.15, map0: 88, hr0: 86 }); Object.assign(s.set, { vt: 520, rate: 14, peep: 5, fio2: 50, ti: 0.9 }); s.lim.pmax = 30; s.onset = 10; if (s.variant === 'tension') s.F.tension = { side: s.rand() < 0.5 ? 'L' : 'R', k: 0, done: false }; },
    tick(s) { if (s.variant === 'mainstem' && s.t >= s.onset && !s.fx.slipped) { s.fx.slipped = true; s.tube.depth = 27; s.tube.moved = false; } },   // it slipped by itself: the guide must not give that away as a stray setting
    hint(s) {
      const t0 = s.onset, T = s.F.tension, g = platFacts(s), ms = g.ms;
      if (s.t < t0 + 6) return WAIT('All quiet. Watch the screen.');
      const solved = ms ? !s.mainstem : s.fx.decompAt != null;
      if (!solved) {
        if (!g.o2) return { t: 'Give 100% oxygen.', want: 'key:o2' };
        if (!g.hold) return { t: 'High pressure. Insp hold.', want: 'key:insphold' };
        if (!s.did('listenR', t0)) return { t: 'Plateau is up too. Listen right.', want: 'act:listenR' };
        if (!s.did('listenL', t0)) return { t: 'Listen left.', want: 'act:listenL' };
        if (!s.did('chest', t0)) return { t: 'One side silent. Look at the chest.', want: 'act:chest' };
        if (!ms) return { t: 'Tension pneumothorax. Call for decompression.', want: 'call:decomp' };
        if (!s.did('circuit', t0)) return { t: 'One side still. Check the tube.', want: 'act:circuit' };
        return { t: `${s.tube.depth} cm is too deep. Pull back to 23.`, want: 'fix:depth', val: 23, lo: 21, hi: 24 };
      }
      if (s.tube.depth < 20 || s.tube.depth > 24) return { t: 'Set the tube to 23 cm.', want: 'fix:depth', val: 23, lo: 21, hi: 24 };
      if (!g.prompt) {   // fixed without the work-up, or late: confirm it the same way
        if (!g.hold) return { t: 'Insp hold. Check the plateau now.', want: 'key:insphold' };
        if (!s.did('listenR', t0)) return { t: 'Listen right to confirm.', want: 'act:listenR' };
        if (!s.did('listenL', t0)) return { t: 'Listen left to confirm.', want: 'act:listenL' };
        if (!g.look) return { t: 'Look at the chest.', want: 'act:chest' };
        if (!g.o2 && s.spo2 < 92) return { t: 'SpO2 still low. Give 100% oxygen.', want: 'key:o2' };
      }
      if ((T && !T.done) || s.map < 65 || s.spo2 < 92 || s.m.hiP) return REC(T ? 'Air is out. Watch him recover.' : 'Both sides moving. Watch him recover.');
      return FIN('Both lungs working. Finish.');
    },
    grade(s) {
      const t0 = s.onset, g = platFacts(s), ms = g.ms, hold = g.hold, call = g.call, quick = ms ? true : call && call.t - t0 <= 120, rx = s.did('suction') || s.did('neb');
      const seen = 'Fixed on clear bedside signs inside a minute.';
      return [
        item('100% oxygen while you look', 10, g.o2 || g.prompt ? 10 : 0, g.o2 || !g.prompt ? 'Buys time when one lung is out of action.' : seen + ' No time to need it.'),
        item('Peak compared with plateau', 15, hold || g.prompt ? 15 : 0, hold ? `Peak ${Math.round(hold.ppeak)}, plateau ${Math.round(hold.v)}. Both up means the lung or chest.` : g.prompt ? seen + ' A hold would confirm it.' : 'An inspiratory hold separates airway from lung.'),
        item('Listened to both sides', 15, g.both || g.prompt ? 15 : 0, 'One silent side narrows it to the tube or the chest.'),
        item(ms ? 'Tube depth checked' : 'Tube ruled out as the cause', 10, g.look || g.prompt ? 10 : 0, ms ? 'The tube had slipped to 27 cm.' : 'A high, still side with full neck veins is the chest, not the tube.'),
        item(ms ? 'Tube pulled back to 21 to 24 cm' : 'Called for decompression', 35, g.fixed ? (quick ? 35 : 20) : 0, ms ? `Tube ended at ${s.tube.depth} cm at the teeth.` : call ? `Called ${Math.round(call.t - t0)} s after it began.` : 'Silent side plus falling pressure is tension until proved otherwise.', true),
        item('Patient stayed out of danger', 10, s.minSpo2 >= 85 && s.minMap >= 50 ? 10 : 0, `Lowest SpO2 ${Math.round(s.minSpo2)}, lowest mean pressure ${Math.round(s.minMap)}.`),
        item('No harmful moves', 5, !s.harm.decomp && !rx && s.tube.depth >= 20 && (ms || s.tube.depth <= 24) ? 5 : 0, rx ? 'Suction and nebulisers do nothing for a slipped tube or a collapsed lung.' : 'A needle or a tube pull is only right for the matching problem.'),
      ];
    } },

  { id: 'low', name: 'Low pressure alarm', line: 'The breath is going somewhere else.', task: 'Back from a scan. Deal with what happens.', minutes: 5, variants: ['disconnect', 'cuff'], keep: ['vt', 'rate', 'peep', 'ti', 'fio2'],
    patient: { age: 62, sex: 'F', cm: 165, kg: 70, why: 'Bowel surgery, slow to wake.' },
    setup(s) { Object.assign(s.P, { C: 50, R: 10, shunt0: 0.09, vqFrac: 0.2, frc: 3, map0: 86, hr0: 78 }); Object.assign(s.set, { vt: 420, rate: 16, peep: 5, fio2: 40, ti: 0.9 }); s.onset = 10; },
    tick(s, dt) {
      if (s.t < s.onset) return;
      if (s.variant === 'disconnect') { if (!s.fx.popped) { s.fx.popped = true; s.F.disc = true; } }
      else if (!s.fx.soft) { s.fx.soft = true; s.tube.cuff = 6; s.F.leak = 0.5; }
      else if (s.tube.cuff < 15) s.F.leak = Math.min(0.8, s.F.leak + dt * 0.001);
    },
    // Patient and connection first. The 100% key only helps while some breath still reaches the lungs, so it is not asked for with the circuit off.
    hint(s) {
      const t0 = s.onset, dc = s.variant === 'disconnect', bad = dc ? s.F.disc : s.tube.cuff < 15;
      if (s.t < t0 + 6) return WAIT('All quiet. Watch the screen.');
      if (bad) {
        if (!s.did('chest', t0)) return { t: 'Low pressure. Look at the chest.', want: 'act:chest' };
        if (!dc && !s.did('o2', t0)) return { t: 'Some breath gets in. Give 100% oxygen.', want: 'key:o2' };
        if (!s.did('circuit', t0)) return { t: 'Check the circuit and tube.', want: 'act:circuit' };
        return dc ? { t: 'Circuit is off. Reconnect it.', want: 'fix:reconnect' } : { t: 'Cuff is soft. Inflate it.', want: 'fix:cuff' };
      }
      if (s.spo2 < 90 && s.t >= s.o2Until) return { t: 'Breaths are back. Give 100% oxygen.', want: 'key:o2' };
      if (s.spo2 < 92 || s.alarms.some(a => /plow|vtlow|mvlow/.test(a.id))) return REC('Volumes are back. Watch the SpO2.');
      return FIN('Breaths are reaching her. Finish.');
    },
    grade(s) {
      const t0 = s.onset, dc = s.variant === 'disconnect', fx = dc ? (!s.F.disc && s.fx.reconAt != null ? { t: s.fx.reconAt } : null) : s.log.find(e => e.a === 'fix' && e.k === 'cuff' && e.t >= t0);
      const dt = fx ? fx.t - t0 : 999, o2 = s.did('o2', t0), wrong = s.did('suction') || s.did('neb') || s.did('call', 0, 'decomp') || s.set.vt > 470;   // before the alarm counts too: nothing called for them
      const look = s.log.find(e => e.t >= t0 && (e.a === 'chest' || e.a === 'circuit' || e.a === 'fix' || (e.a === 'disconnect' && e.k === 'found'))), sawCirc = s.did('circuit', t0) || s.did('disconnect', t0, 'found') || (dc && !!s.fx.sawOpen);
      const first = !!look && (!fx || look.t <= fx.t) && !s.log.some(e => e.a === 'set' && e.t >= t0 && e.t < look.t);   // eyes on the patient before hands on the settings
      return [
        dc ? item('Patient checked before the machine', 15, first ? 15 : 0, 'The 100% key does nothing while the circuit is off. Look first; bag if in doubt.')
          : item('100% oxygen while you fix it', 15, o2 || dt <= 30 ? 15 : 0, o2 || dt > 30 ? 'Some breath still gets past a soft cuff, so oxygen buys time.' : 'Fixed inside 30 s. No time to need it.'),
        item('Looked at the patient and the circuit', 20, sawCirc ? 20 : look ? 10 : 0, 'Trace the gas path from the patient back to the machine.'),
        item(dc ? 'Circuit reconnected' : 'Cuff re-inflated', 40, fx ? (dt <= 90 ? 40 : dt <= 150 ? 28 : 20) : 0, fx ? `Fixed ${Math.round(dt)} s after it began.` : dc ? 'The circuit had come off the tube.' : 'The cuff had gone soft and the breath leaked past it.', true),
        item('SpO2 stayed above 88', 15, s.minSpo2 >= 88 ? 15 : s.minSpo2 >= 82 ? 7 : 0, `Lowest SpO2 ${Math.round(s.minSpo2)}.`),
        item('No wrong turns', 10, wrong ? 0 : 10, 'Suction, drugs or bigger breaths do not fix a leak.'),
      ];
    } },

  { id: 'gas', name: 'Blood gas', line: 'Read the gas. Move the minute volume.', task: 'Sedated on full support. Check a gas and adjust.', minutes: 8, variants: ['acidosis', 'alkalosis'], keep: ['peep', 'ti', 'fio2'],
    patient: { age: 55, sex: 'M', cm: 175, kg: 88, why: 'Sepsis. Deeply sedated, no breaths of his own.' },
    setup(s) { Object.assign(s.P, { C: 50, R: 10, shunt0: 0.1, vqFrac: 0.2, vco2: s.variant === 'acidosis' ? 225 : 200, map0: 80, hr0: 98 }); Object.assign(s.set, s.variant === 'acidosis' ? { vt: 420, rate: 12 } : { vt: 600, rate: 16 }, { peep: 5, fio2: 40, ti: 0.9 }); },
    hint(s) {
      const k = s.ibw, v = s.set, done = s.abgs.filter(g => g.ready <= s.t), g0 = done[0], run = s.abgs.some(g => g.ready > s.t), tCh = s.tSet('rate', 'vt', 'mode', 'pinsp');
      if (v.mode !== 'VC') return { t: 'Use volume control.', want: 'set:mode', val: 'VC' };
      if (!s.abgs.length) return { t: 'Draw a blood gas.', want: 'act:abg' };
      if (!g0) return WAIT('Gas is running.');
      const ss = s.co2Steady(), q = v.vt / k, nv = r10(7 * k), vr = { want: 'set:vt', val: nv, lo: Math.ceil(6 * k / 10) * 10, hi: Math.floor(8 * k / 10) * 10 };
      if (q > 8.05) return Object.assign({ t: `Breath is too big. Tidal volume ${nv}.` }, vr);
      if (q < 5.95) return Object.assign({ t: `Breath is too small. Tidal volume ${nv}.` }, vr);
      if (ss > 47 && v.rate < 30) { const nr = clamp(Math.round(v.rate * ss / 40), v.rate + 2, 30); return { t: `pH ${g0.pH.toFixed(2)}, CO2 ${g0.paco2}. Rate up to ${nr}.`, want: 'set:rate', val: nr, lo: nr - 2, hi: Math.min(30, nr + 2) }; }
      if (ss < 35 && v.rate > 8) { const nr = clamp(Math.round(v.rate * ss / 40), 8, v.rate - 2); return { t: `pH ${g0.pH.toFixed(2)}, CO2 ${g0.paco2}. Rate down to ${nr}.`, want: 'set:rate', val: nr, lo: Math.max(8, nr - 1), hi: nr + 1 }; }
      if (run) return WAIT('Gas is running.');
      // same test as the grade: the repeat gas only counts when it was drawn two minutes or more after the last change
      const re = done.filter(g => tCh >= 0 && g.t >= tCh + 120).pop();
      if (!re) { if (s.t - tCh < 150) return WAIT('CO2 moves slowly. Wait 3 minutes.', SIMTIME.gas); return { t: 'Draw another gas.', want: 'act:abg' }; }
      const off = x => Math.abs(x - 7.4), can = off(6.1 + Math.log10(s.P.hco3 / (0.03 * ss))) < off(g0.pH) - 0.06;
      if (can && !(off(re.pH) < off(g0.pH) - 0.04)) { if (s.t - re.t < 90) return WAIT('pH is still moving. Wait.', SIMTIME.gas); return { t: 'Draw another gas.', want: 'act:abg' }; }
      return FIN(`pH ${re.pH.toFixed(2)}. Heading back to normal. Finish.`);
    },
    grade(s) {
      const acid = s.variant === 'acidosis', done = s.abgs.filter(g => g.ready <= s.t), tCh = s.tSet('rate', 'vt', 'mode', 'pinsp'), first = s.abgs[0], ss = s.co2Steady(), q = s.mlkg;
      const before = first && (tCh < 0 || first.t <= s.log.find(e => e.a === 'set').t), re = done.filter(g => tCh >= 0 && g.t >= tCh + 120).pop(), lastG = done[done.length - 1];
      const dir = tCh >= 0 && (acid ? ss < 60 : ss > 31), onTarget = ss >= 34 && ss <= 48, better = re && first && Math.abs(re.pH - 7.4) < Math.abs(first.pH - 7.4) - 0.04;
      return [
        item('Gas drawn before changing anything', 15, before ? 15 : first ? 6 : 0, first ? `First gas: pH ${first.pH.toFixed(2)}, CO2 ${first.paco2}.` : 'No gas was drawn.'),
        item(acid ? 'Minute volume raised' : 'Minute volume lowered', 35, dir && onTarget ? 35 : dir ? 20 : 0, tCh < 0 ? 'Settings were never changed.' : `Final settings head for a CO2 near ${Math.round(ss)}. ${acid ? 'High CO2 needs more ventilation.' : 'Low CO2 needs less.'}`, true),
        item('Tidal volume kept at 6 to 8 mL/kg', 15, q <= 8.2 && q >= 5.8 ? 15 : 0, `Ended at ${q.toFixed(1)} mL/kg. Change the rate before the breath size.`),
        item('Gas repeated after the change', 20, re ? 20 : lastG && tCh >= 0 && lastG.t >= tCh ? 10 : 0, re ? `Repeat gas: pH ${re.pH.toFixed(2)}, CO2 ${re.paco2}. At the bedside wait 20 to 30 minutes.` : 'Repeat it 2 minutes after the change here; 20 to 30 minutes at the bedside.'),
        item('pH moved toward normal', 15, better ? 15 : 0, re ? `pH went from ${first.pH.toFixed(2)} to ${re.pH.toFixed(2)}.` : 'No repeat gas to show it.'),
      ];
    } },

  { id: 'wean', name: 'Ready to wean?', line: 'Breathing trial. Pass or fail.', task: 'Awake, improving. Run a breathing trial and report it.', minutes: 6, variants: ['pass', 'fail'], keep: ['vt', 'rate', 'peep', 'ti', 'fio2'], sane: { fio2: [25, 100] },
    patient: { age: 64, sex: 'F', cm: 162, kg: 66, why: 'Pneumonia, day 6. Awake, follows commands.' },
    setup(s) {
      const weak = s.variant === 'fail';
      Object.assign(s.P, { C: weak ? 32 : 48, R: weak ? 12 : 10, shunt0: weak ? 0.14 : 0.08, vqFrac: 0.2, map0: 86, hr0: weak ? 92 : 80 });
      Object.assign(s.set, { vt: 400, rate: 12, peep: 5, fio2: 35, ti: 0.9, ps: 12 }); s.P.vco2 = 185;
      s.fx.tired = 0;
      s.P.drive = sim => {
        const v = sim.set, f = sim.fx.tired;
        if (v.mode !== 'PS') return { rate: weak ? 18 : 14, pmus: 3, dur: 0.9 };
        const lowS = Math.max(0, 8 - v.ps), hiS = Math.max(0, v.ps - 8);
        return weak ? { rate: clamp(24 + 9 * f + lowS - hiS, 14, 40), pmus: 8 - 3 * f, dur: 0.8 - 0.1 * f } : { rate: clamp(16 + 0.6 * lowS - 0.4 * hiS, 10, 24), pmus: 8.5, dur: 1.05 };
      };
    },
    tick(s, dt) {
      const weak = s.variant === 'fail', on = s.set.mode === 'PS' && s.set.ps <= 8; if (!weak) return;
      s.fx.tired = clamp(s.fx.tired + (on ? dt / 80 : -dt / 40), 0, 1); s.F.distress = 30 * s.fx.tired; s.F.shuntAdd = 0.05 * s.fx.tired;
      // clear failure: half a minute in, visibly working hard, rate over volume well past 105. From here stopping early is the right call.
      if (on && s.fx.failAt == null && s.sbtT >= 30 && s.F.distress > 8 && s.rsbi != null && s.rsbi > 120) s.fx.failAt = s.t;
    },
    hint(s) {
      const v = s.set, n = s.rsbi == null ? 0 : Math.round(s.rsbi), pass = s.variant === 'pass', failing = !pass && s.fx.failAt != null, enough = s.sbtT >= 90 || failing;
      if (v.mode !== 'PS') {
        if (!enough) return { t: s.sbtT < 1 ? 'Awake and stable. Switch to pressure support.' : 'Too short to judge. Back to pressure support.', want: 'set:mode', val: 'PS' };
        return { t: pass ? 'Report the pass.' : 'Report the failed trial.', want: pass ? 'call:sbtpass' : 'call:sbtfail' };
      }
      if (failing) return v.ps >= 10 ? { t: 'Resting on more support. Report the failed trial.', want: 'call:sbtfail' } : { t: `Rate over volume is ${n}. Failing. Back to volume control.`, want: 'set:mode', val: 'VC' };
      if (v.ps > 8 || v.ps < 5) return { t: 'Low support for the trial: 5.', want: 'set:ps', val: 5, lo: 5, hi: 7 };
      if (s.sbtT < 100) return WAIT('Watch rate and volume for 2 minutes.', SIMTIME.sbt);
      if (pass) return { t: `Rate over volume is ${n}. Under 105. Report a pass.`, want: 'call:sbtpass' };
      return { t: `Rate over volume is ${n}. Failing. Back to volume control.`, want: 'set:mode', val: 'VC' };
    },
    grade(s) {
      const pass = s.variant === 'pass', right = s.decision === (pass ? 'sbtpass' : 'sbtfail'), psSet = s.log.filter(e => e.a === 'set' && e.k === 'ps').pop(), lowPs = s.sbtT > 5, rested = s.set.mode !== 'PS' || s.set.ps >= 10;
      const early = !pass && s.fx.failAt != null && s.sbtT < 90, sec = Math.round(s.sbtT);
      return [
        item('Trial run on low pressure support', 25, lowPs && s.set.peep <= 8 ? 25 : s.did('set', 0, 'mode') ? 8 : 0, lowPs ? `Pressure support ${psSet ? psSet.v : s.set.ps} with PEEP ${s.set.peep}.` : 'Support of 5 to 8 lets the patient do the work.'),
        item('Watched long enough to judge', 15, s.sbtT >= 90 || early ? 15 : s.sbtT >= 45 ? 7 : 0, early ? `Stopped at ${sec} s on clear signs of failure. No need to push a tiring patient.` : `Trial lasted ${sec} s here; 30 to 120 minutes at the bedside. First breaths can flatter.`),
        item(pass ? 'Reported a pass' : 'Reported a fail', 40, right ? 40 : 0, s.decision ? (pass ? 'Slow, deep breaths: rate over volume stayed under 105.' : 'Fast, shallow breaths: rate over volume climbed past 105.') : 'No result was reported.', true),
        item(pass ? 'Left comfortable' : 'Returned to full support', 10, pass || rested ? 10 : 0, pass ? 'Nothing to undo after a pass.' : 'A tired patient goes back on full support to rest.'),
        item('SpO2 stayed above 88', 10, s.minSpo2 >= 88 ? 10 : 0, `Lowest SpO2 ${Math.round(s.minSpo2)}.`),
      ];
    } },
];
