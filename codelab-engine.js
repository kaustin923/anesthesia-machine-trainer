// Code Lab engine: a generic monitor-defibrillator, a patient whose rhythm and circulation answer to what is
// done and to time, eight resuscitation scenarios, the guide and the grading.
// Teaching model only; not a replica of any device and not a copy of any published algorithm chart.
// No DOM access. Units: time s, energy J, ECG mV, pressures mmHg, pacer current mA.

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const g = (x, w) => Math.exp(-(x * x) / (2 * w * w));
const TAU = Math.PI * 2;
const mmss = s => { s = Math.max(0, Math.floor(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------------------------------------------------------------- teaching numbers, all in one place
// Mainstream adult teaching values. NOT clinically reviewed. Where courses differ the common value is used
// and the debrief says "follow your local protocol". Change them here and the guide and grading follow.
export const NUM = {
  defibJ: [120, 200],        // biphasic adult defibrillation, per device guidance; later shocks the same or higher
  defibDefaultJ: 150,        // what the device selects at power-on
  cvNarrowJ: [50, 100],      // synchronized cardioversion, narrow regular tachycardia
  cvWideJ: [100, 200],       // synchronized cardioversion, wide regular tachycardia (100 J first is the common teaching)
  cvGuideJ: { svt: 70, vt: 100 },
  epiMg: 1,                  // arrest dose, IV or IO push
  epiRepeatSec: [180, 300],  // every 3 to 5 minutes
  epiAfterShock: 2,          // shockable rhythm: after the second shock (some courses say the third)
  amioMg: [300, 150],        // first and second dose in a shockable arrest
  amioAfterShock: 3,         // after the third shock
  atropineMg: 1,             // bradycardia, repeat every 3 to 5 minutes
  atropineMaxMg: 3,
  adenosineMg: [6, 12],      // fast push, first then second dose
  compPerMin: [100, 120],    // compression rate; the metronome ticks at 110
  metronome: 110,
  ventPerMin: 10,            // bag-mask breaths during CPR (2 after every 30 compressions)
  cycleSec: 120,             // compressions between rhythm checks
  pulseCheckSec: 6,          // a pulse check here takes 6 s; the teaching limit is 10 s
  resumeSec: 10,             // compressions back on within this long after a shock
  ccfGoal: 0.8,              // share of the arrest with hands on the chest: aim for 80%, at least 60%
  ccfMin: 0.6,
  firstShockSec: 90,         // first shock for a witnessed shockable arrest in these cases
  paceRate: [60, 80],        // transcutaneous pacing rate
  paceMarginMa: [2, 15],     // current left above the capture threshold (about 10%)
  holdChargeSec: 60,         // an unused charge is dumped after this long
  noFlowDeathSec: 300,       // total time with no blood flow after which the case is lost
  // grading and guide limits (added after review; none of the values above changed)
  readFromSec: 100,          // a look at the rhythm from 1:40 on the CPR timer counts as the two-minute check
  checkLateSec: 150,         // a check after 2:30 is late
  checkMissSec: 180,         // three minutes of compressions with no look at the rhythm is a missed check
  pauseSec: [10, 20, 30],    // longest hands-off time in an arrest: full marks, half marks, critical beyond the last
  checkAllowSec: 5,          // of a pause, this much is allowed for reading the rhythm; the pulse check itself is not counted
  amioMaxMg: 450,            // 300 + 150 in one arrest
  adenosineMaxMg: 30,        // 6 + 12 + 12
  grossFactor: 1.5,          // a total this many times the most that is taught is a gross overdose
  readSec: 4,                // Practice mode: the patient clock waits once a step that needs a press has shown this long
  skinSec: 30,               // colour returns this long after the heart restarts if nobody has felt the pulse
};
export const ENERGIES = [2, 5, 10, 20, 30, 50, 70, 100, 120, 150, 170, 200];
export const LEADS = ['pads', 'I', 'II', 'III'];
export const DRUGS = [
  { id: 'epi1', name: 'Epinephrine', dose: '1 mg push' },
  { id: 'amio300', name: 'Amiodarone', dose: '300 mg push' },
  { id: 'amio150', name: 'Amiodarone', dose: '150 mg push' },
  { id: 'atro1', name: 'Atropine', dose: '1 mg' },
  { id: 'atro05', name: 'Atropine', dose: '0.5 mg' },
  { id: 'aden6', name: 'Adenosine', dose: '6 mg fast push' },
  { id: 'aden12', name: 'Adenosine', dose: '12 mg fast push' },
  { id: 'sed', name: 'Sedation', dose: 'and pain relief' },
  { id: 'epiinf', name: 'Epinephrine drip', dose: '2 to 10 mcg/min' },
];
export const TREATS = [
  { id: 'fluid', label: 'Fluid and blood, wide open' },
  { id: 'decomp', label: 'Needle the chest' },
  { id: 'calcium', label: 'Calcium for high potassium' },
];
// Which runs count, and who may pin the variant and seed. A scripted run (auto, follow) never saves or reports usage.
// A Test run cannot be pinned by a link, so the learner cannot know the variant in advance. Same rule as Vent Lab.
export function casePolicy(o) {
  const scripted = !!o.scripted, pin = scripted || o.mode !== 'exam';
  return { variant: pin && o.v ? o.v : undefined, seed: pin && o.seed != null ? o.seed : null, track: !scripted, save: !scripted };
}
const item = (label, pts, got, note, crit) => ({ label, pts, got: clamp(Math.round(got), 0, pts), note, crit: !!crit });

// ---------------------------------------------------------------- rhythms
// rate per minute, the complex drawn for each beat, and the pressure the rhythm makes. `none` means no pulse.
const RH = {
  nsr: { rate: 82, tpl: 'n', sbp: 122, dbp: 76 },
  stach: { rate: 104, tpl: 'n', sbp: 98, dbp: 60 },
  brady: { rate: 38, tpl: 'n', sbp: 78, dbp: 44 },
  chb: { rate: 32, tpl: 'esc', pRate: 88, sbp: 72, dbp: 40 },
  svt: { rate: 188, tpl: 'svt', sbp: 78, dbp: 50, jit: 0.004 },
  vt: { rate: 176, tpl: 'vt', sbp: 76, dbp: 46, jit: 0.006 },
  pvt: { rate: 214, tpl: 'vt', none: true, jit: 0.012 },
  pea: { rate: 112, tpl: 'n', none: true },
  vf: { rate: 0, none: true },
  asys: { rate: 0, none: true },
};
// Each complex is a few Gaussian bumps [height mV, time after the beat starts, width]; r is where the R wave peaks.
const TPL = {
  n: { r: 0.04, w: [[0.13, -0.13, 0.022], [-0.06, 0.02, 0.007], [1.0, 0.04, 0.0095], [-0.2, 0.062, 0.009]], T: [0.26, 0.3, 0.055] },
  svt: { r: 0.035, w: [[0.85, 0.035, 0.0095], [-0.24, 0.058, 0.009]], T: [0.17, 0.17, 0.034], fixT: true },
  vt: { r: 0.07, w: [[1.0, 0.07, 0.04], [-0.6, 0.19, 0.055]], T: null },
  esc: { r: 0.07, w: [[-0.12, 0.02, 0.012], [0.9, 0.07, 0.03], [-0.28, 0.135, 0.022]], T: [-0.3, 0.38, 0.08], fixT: true },
  paced: { r: 0.09, w: [[1.0, 0.09, 0.04], [-0.15, 0.17, 0.03]], T: [-0.42, 0.36, 0.075], fixT: true },
};
function beatV(b, x) {
  const T = TPL[b.k]; let v = 0;
  for (const c of T.w) v += c[0] * g(x - c[1], c[2]);
  if (T.T) { const k = T.fixT ? 1 : clamp(Math.sqrt(b.rr), 0.6, 1.1); v += T.T[0] * g(x - T.r - (T.T[1] - T.r) * k, T.T[2] * k); }
  return v;
}
const LEAD_GAIN = { pads: 0.85, I: 0.6, II: 1, III: 0.55 };

export class CodeSim {
  constructor(id, opts) {
    opts = opts || {};
    const scn = typeof id === 'object' ? id : SCENARIOS.find(s => s.id === id);
    if (!scn) throw new Error('Unknown scenario: ' + id);
    this.scn = scn; this.id = scn.id; this.seed = (opts.seed == null ? 1 : opts.seed) >>> 0; this.rand = rng(this.seed); this.nz = rng(this.seed ^ 0x9e3779b9);
    const pick = this.rand();
    this.variant = scn.variants ? (scn.variants.includes(opts.variant) ? opts.variant : scn.variants[Math.floor(pick * scn.variants.length)]) : null;
    this.pt = Object.assign({}, scn.patient);
    this.t = 0; this.over = null; this.log = []; this.events = []; this.says = []; this.attn = 0; this.chime = 0; this.fx = {};
    // the device
    this.dev = { mode: 'off', lead: 'pads', energy: NUM.defibDefaultJ, charging: false, chargeEnd: 0, charged: false, chargedAt: 0, sync: false, pending: 0, msg: '', msgUntil: 0, metro: true };
    this.pacer = { on: false, rate: 70, ma: 0 }; this.thr = 60 + 5 * Math.floor(this.rand() * 3);   // capture threshold: 60, 65 or 70 mA
    // the patient and the team
    this.padsOn = false; this.leadsOn = false; this.cpr = false; this.vent = false; this.clear = false; this.help = false;
    this.conscious = true; this.sedated = false; this.rr = 16; this.agonal = false; this.art = null; this.cause = null;
    this.rhy = null; this.beats = []; this.pw = []; this.spikes = []; this.nextBeat = 0.3; this.nextP = 0.2; this.nextSpike = null; this.vfp = [0, 1.3, 2.9, 0.4];
    this.V = 0.9; this.need = 1; this.eff = 0;   // heart muscle reserve 0..1, shocks needed, effective shocks given
    // the resuscitation as the learner runs it
    this.code = false; this.onsetT = 0; this.recog = { resp: false, pulse: false }; this.cyc = { n: 0, t: 0, read: null }; this.lastCls = null; this.everCpr = false;
    this.shocks = []; this.codeShocks = 0; this.delays = []; this.awaitResume = null; this.stops = []; this.reads = [];
    this.ccfNum = 0; this.ccfDen = 0; this.noFlow = 0; this.goodCpr = 0; this.gc0 = 0; this.cprT = 0; this.ventT = 0; this.firstCprT = null;
    this.epi = []; this.amio = []; this.aden = []; this.atroMg = 0; this.drugFx = []; this.treatedAt = null; this.wrongTreat = [];
    this.harm = {}; this.crit = {}; this.busy = null; this.viewT = 0; this.known = { pulseT: -99, pulse: null, respT: -99 };
    this.roscAt = null; this.roscKnownAt = null; this.convertedAt = null; this.captureAt = null; this.shockT = -9; this.lastShockText = '';
    // what the debrief needs to know about how the arrest was run
    this.guided = !!opts.guided; this.held = false; this.rd = { key: null, t: 0, acc: 0 };   // Practice mode: the clock waits while a new step is read
    this.arrs = []; this.arr = null; this.pauses = []; this.pz = null; this.missed = 0; this.rx = []; this.ventHold = false; this.alarms = {}; this.tk = 0;
    this.sbp = 120; this.dbp = 76; this.spo2 = 97; this.minSpo2 = 97; this.et = 36; this.co2v = 0; this.w = { ecg: 0, pleth: 0, co2: 0, off: true, mark: false, beat: false };
    this._rhythm('nsr');
    scn.setup(this);
    if (opts.setup) opts.setup(this);   // test hook: change the patient or the device before the clock starts
    this.sbp = this.pulseless ? 0 : this.rhy.sbp; this.dbp = this.pulseless ? 0 : this.rhy.dbp; this.spo2 = this.minSpo2 = this.pulseless ? 90 : 97; this.et = this.pulseless ? 6 : 36;
    this.log = []; this.attn = 0;
  }

  // ---------------------------------------------------------------- derived values
  get pulseless() { return !!this.rhy.none; }
  get srcOk() { return this.dev.lead === 'pads' ? this.padsOn : this.leadsOn; }
  get pacing() { return this.pacer.on && this.dev.mode === 'pacer' && this.padsOn; }
  get capture() { return this.pacing && this.pacer.ma >= this.thr && !this.pulseless && this.rhy.rate < this.pacer.rate; }
  get hrTrue() { return this.capture ? this.pacer.rate : this.rhy.rate; }
  get artNow() { return this.art && this.dev.lead !== 'pads' && (this.art === 'shiver' || this.dev.lead !== 'I') ? this.art : null; }
  get rSense() { return this.srcOk && !this.cpr && this.rhy.rate > 0; }
  get cls() { const id = this.rhy.id; return id === 'vf' || id === 'pvt' ? 'shock' : id === 'asys' ? 'flat' : 'org'; }
  get ccf() { return this.ccfDen > 5 ? this.ccfNum / this.ccfDen : null; }
  get handsOff() { return this.clear && !this.cpr && !this.busy && !this.vent; }   // nobody touching: not the compressor, not the bag-mask
  // Skin colour follows what the team knows: grey until a pulse is felt, or half a minute after the heart restarts.
  get skin() { return this.pulseless || (this.code && this.roscAt != null && this.t - this.roscAt < NUM.skinSec) ? 'grey' : this.roscAt != null ? 'back' : 'well'; }
  // what the screen shows
  get hrShown() {
    if (this.dev.mode === 'off' || !this.srcOk || this.cpr) return null;
    if (this.artNow === 'shiver') return 150 + Math.floor(60 * (0.5 + 0.5 * Math.sin(this.t * 1.7)));
    if (this.artNow === 'loose' || this.rhy.id === 'vf') return null;
    return Math.round(this.hrTrue);
  }
  get alarm() {
    const d = this.dev, id = this.rhy.id, hr = this.hrShown;
    if (d.mode === 'off') return null;
    if (d.charged) return { id: 'charged', pri: 'charged', text: `Charged ${d.energy} J. Stand clear` };
    if (d.charging) return { id: 'charging', pri: 'med', text: `Charging ${d.energy} J` };
    if (this.t < d.msgUntil) return { id: 'msg', pri: 'med', text: d.msg };
    if (!this.srcOk) return { id: 'off', pri: 'low', text: d.lead === 'pads' ? 'Pads off' : 'Leads off' };
    if (this.cpr) return null;
    if (this.artNow) return { id: 'art', pri: 'high', text: this.artNow === 'shiver' ? 'VF / VT' : 'Asystole' };
    if (id === 'vf' || id === 'pvt' || id === 'vt') return { id: 'vf', pri: 'high', text: 'VF / VT' };
    if (id === 'asys') return { id: 'asys', pri: 'high', text: 'Asystole' };
    if (this.pacing) return { id: 'pace', pri: 'low', text: 'Pacing' };
    if (hr > 150) return { id: 'hrhi', pri: 'med', text: 'Heart rate high' };
    if (hr < 45) return { id: 'hrlo', pri: 'med', text: 'Heart rate low' };
    return null;
  }

  // ---------------------------------------------------------------- log
  last(a, k) { for (let i = this.log.length - 1; i >= 0; i--) { const e = this.log[i]; if (e.a === a && (k == null || e.k === k)) return e; } return null; }
  did(a, since, k) { const e = this.last(a, k); return !!e && e.t >= (since || 0); }
  note(a, extra) { const e = Object.assign({ t: this.t, a }, extra || {}); this.log.push(e); return e; }
  _ev(text) { this.events.push({ t: this.t, text }); }
  _say(text) { this.says.push({ t: this.t, text }); }
  _msg(text, sec) { this.dev.msg = text; this.dev.msgUntil = this.t + (sec || 4); }

  // ---------------------------------------------------------------- rhythm changes
  _rhythm(id, o) {
    const was = this.rhy ? this.pulseless : false;
    this.rhy = Object.assign({ id }, RH[id], o || {});
    this.beats = this.beats.filter(b => b.t <= this.t); this.pw = this.pw.filter(p => p <= this.t);
    this.nextBeat = this.t + (this.rhy.pause != null ? this.rhy.pause : 0.3); this.nextP = this.t + 0.2;
    if (this.pulseless && !was) this._onset();
  }
  _onset() {   // the heart has just stopped pumping
    this.code = true; this.onsetT = this.t; this.recog = { resp: false, pulse: false }; this.cyc = { n: 0, t: 0, read: null }; this.lastCls = null; this.everCpr = false;
    this.conscious = false; this.agonal = this.rhy.id === 'vf' || this.rhy.id === 'pvt'; this.gc0 = this.goodCpr; this.roscAt = null; this.attn++;
    if (this.arrs) { this.arr = { t: this.t, dur: 0, cpr: false }; this.arrs.push(this.arr); }
  }
  _rosc() {
    this._rhythm('stach', { pause: 1.6 }); this.roscAt = this.t; this.agonal = false; this.rr = 10;
  }
  _roscCheck() {
    const id = this.rhy.id;
    if (id !== 'asys' && id !== 'pea') return;
    if (this.scn.rosc) { if (this.scn.rosc(this)) this._rosc(); return; }
    // a non-shockable arrest comes back with enough good CPR and epinephrine, once any cause is treated
    if (this.epi.length && this.goodCpr - this.gc0 >= 190 + 1.5 * Math.max(0, this.noFlow - 45) && (!this.cause || this.treatedAt != null)) this._rosc();
  }

  // ---------------------------------------------------------------- learner actions
  act(name, a) {
    if (this.over) return null;
    this.rd = { key: null, t: 0, acc: 0 };   // any press lets the clock run again
    const d = this.dev, P = this.pacer, r = { ok: true, text: '' }, t = this.t, he = this.pt.sex === 'F' ? 'She' : 'He';
    switch (name) {
      case 'mode': {
        if (!['off', 'monitor', 'defib', 'pacer'].includes(a) || a === d.mode) { r.ok = false; break; }
        if (d.charged || d.charging) { d.charged = d.charging = false; this._say('Charge dumped inside the device.'); }
        d.pending = 0;
        if (a !== 'pacer' && P.on) { P.on = false; this.nextSpike = null; this._ev('Pacing stopped'); }
        if (a !== 'defib') d.sync = false;
        if (d.mode === 'off') { d.energy = NUM.defibDefaultJ; d.lead = 'pads'; d.sync = false; P.ma = 0; P.rate = 70; this.viewT = 0; }
        d.mode = a; d.msgUntil = 0;
        r.text = a === 'off' ? 'Device off.' : a === 'monitor' ? 'Monitor on.' : a === 'defib' ? `Manual defib. ${d.energy} J selected.` : 'Pacer ready. Output 0 mA.';
        break; }
      case 'lead': {
        if (d.mode === 'off') { r.ok = false; r.text = 'The device is off.'; break; }
        d.lead = LEADS.includes(a) ? a : LEADS[(LEADS.indexOf(d.lead) + 1) % LEADS.length]; a = d.lead; this.viewT = 0;
        r.text = (a === 'pads' ? 'Lead: pads' : 'Lead ' + a) + (this.srcOk ? '.' : a === 'pads' ? '. No pads on.' : '. No electrodes on.');
        break; }
      case 'energy': {
        if (d.mode !== 'defib') { r.ok = false; r.text = d.mode === 'off' ? 'The device is off.' : 'Energy is set in DEFIB mode.'; break; }
        let i = 0; ENERGIES.forEach((e, k) => { if (Math.abs(e - d.energy) < Math.abs(ENERGIES[i] - d.energy)) i = k; });
        const n = ENERGIES[clamp(i + (a > 0 ? 1 : -1), 0, ENERGIES.length - 1)];
        if (n === d.energy) { r.ok = false; break; }
        d.energy = a = n;
        if (d.charged || d.charging) { d.charged = d.charging = false; d.pending = 0; this._msg('Energy changed. Disarmed'); r.text = 'Energy changed. Charge dumped.'; }
        break; }
      case 'charge': {
        if (d.mode !== 'defib') { r.ok = false; r.text = d.mode === 'off' ? 'The device is off.' : 'Charge works in DEFIB mode.'; if (d.mode !== 'off') this._msg('Select defib'); break; }
        if (!this.padsOn) { r.ok = false; r.text = 'No pads on the patient.'; this._msg('Attach pads'); break; }
        if (d.charged || d.charging) { r.ok = false; break; }
        d.charging = true; d.chargeEnd = t + 1.5 + d.energy / 60; a = d.energy; r.text = `Charging to ${d.energy} J.`;
        break; }
      case 'disarm':
        if (d.charged || d.charging) { d.charged = d.charging = false; d.pending = 0; this._msg('Disarmed'); r.text = 'Charge dumped inside the device.'; } else r.ok = false;
        break;
      case 'sync':
        if (d.mode !== 'defib') { r.ok = false; r.text = d.mode === 'off' ? 'The device is off.' : 'SYNC works in DEFIB mode.'; break; }
        d.sync = !d.sync; d.pending = 0; a = d.sync ? 'on' : 'off'; r.text = d.sync ? 'SYNC on. A marker sits on each R wave.' : 'SYNC off.';
        break;
      case 'shock': {
        if (d.mode !== 'defib' || !d.charged) { r.ok = false; r.text = d.charging ? 'Still charging.' : 'Not charged.'; break; }
        if (d.sync) {
          if (this.rSense) { d.pending = t + 2.5; r.text = 'Holding. Fires on the next R wave.'; }
          else { r.ok = false; this._msg('No R wave. No shock', 6); r.text = 'SYNC is on and there is no R wave. Nothing fired.'; this.note('nofire'); }
          break;
        }
        this._fire(); r.text = this.lastShockText;
        break; }
      case 'metro': d.metro = !d.metro; a = d.metro ? 'on' : 'off'; break;
      case 'prate': if (d.mode !== 'pacer') { r.ok = false; break; } P.rate = a = clamp(P.rate + (a > 0 ? 5 : -5), 30, 180); break;
      case 'pma': if (d.mode !== 'pacer') { r.ok = false; break; } P.ma = a = clamp(P.ma + (a > 0 ? 5 : -5), 0, 140); break;
      case 'pace':
        if (d.mode !== 'pacer') { r.ok = false; r.text = 'Select PACER first.'; break; }
        if (!this.padsOn) { r.ok = false; r.text = 'No pads on the patient.'; this._msg('Attach pads'); break; }
        P.on = !P.on; a = P.on ? 'on' : 'off'; this.nextSpike = null; this._ev(P.on ? `Pacing started at ${P.rate}/min` : 'Pacing stopped'); r.text = P.on ? `Pacing at ${P.rate} a minute, ${P.ma} mA.` : 'Pacing stopped.';
        break;
      case 'respond':
        this.clear = false; this.known.respT = t; if (this.pulseless || !this.conscious) this.recog.resp = true;
        r.text = this.pulseless ? 'No response.' : this.roscAt != null ? 'No response yet. Breathing.' : this.sedated ? 'Drowsy from the sedation.' : this.scn.say ? this.scn.say(this) : 'Awake and talking.';
        break;
      case 'breath':
        r.text = this.pulseless ? (this.agonal && t - this.onsetT < 90 ? 'Slow gasps. Not real breathing.' : 'Chest is not moving.') + (this.vent ? ' The bag moves it.' : '') : `Breathing ${this.rr} a minute.`;
        break;
      case 'pulse':
        if (this.busy) { r.ok = false; r.text = 'Already feeling for it.'; break; }
        if (this.cpr) this._cprOff();
        this.clear = false; this.busy = { kind: 'pulse', until: t + NUM.pulseCheckSec }; r.text = 'Feeling for a pulse...';
        break;
      case 'pads':
        this.padsOn = !this.padsOn; this.clear = false; a = this.padsOn ? 'on' : 'off'; this.viewT = 0;
        if (!this.padsOn) { if (d.charged || d.charging) { d.charged = d.charging = false; } if (P.on) { P.on = false; this._ev('Pacing stopped'); } }
        this._ev(this.padsOn ? 'Pads on' : 'Pads off'); r.text = this.padsOn ? 'Pads on: right upper chest, left side.' : 'Pads peeled off.';
        break;
      case 'leads':
        this.clear = false; this.viewT = 0;
        if (this.art && this.leadsOn) { r.text = this.art === 'shiver' ? 'Electrodes moved onto bone. Blanket on.' : 'Loose electrode pressed back on.'; this.art = null; a = 'fix'; }
        else { this.leadsOn = !this.leadsOn; a = this.leadsOn ? 'on' : 'off'; r.text = this.leadsOn ? 'ECG electrodes on.' : 'ECG electrodes off.'; }
        break;
      case 'cpr':
        if (this.cpr) { this._cprOff(); a = 'off'; r.text = 'Compressions paused.'; }
        else { this._cprOn(); a = 'on'; r.text = `Compressions on, ${NUM.metronome} a minute.`; }
        break;
      case 'vent':
        if (!this.vent && !this.pulseless && this.conscious) { r.ok = false; r.text = `${he} is breathing without help.`; break; }
        this.vent = !this.vent; this.ventHold = false; a = this.vent ? 'on' : 'off'; if (this.vent) this.clear = false;
        r.text = this.vent ? (this.pulseless ? 'Bag-mask on. Two breaths after every 30.' : 'Bag-mask breaths, 10 a minute.') : 'Bag-mask put down.';
        break;
      case 'clear':
        if (this.cpr) this._cprOff();
        if (this.busy) this.busy = null;
        if (this.vent) { this.vent = false; this.ventHold = true; }   // the mask comes off the face; it goes back with the compressions
        this.clear = true; r.text = this.ventHold ? 'Everyone clear. Mask lifted. Nobody is touching.' : 'Everyone clear. Nobody is touching.';
        break;
      case 'help': if (this.help) { r.text = 'Help is already here.'; break; } this.help = true; this._ev('Help called'); r.text = 'Help is coming with the cart.'; break;
      case 'vagal':
        this.clear = false;
        r.text = this.pulseless ? 'No response.' : this.rhy.id === 'svt' ? 'Bears down hard. No change.' : 'No effect.';
        break;
      case 'drug': r.text = this._drug(a, r); if (r.ok) this.clear = false; break;
      case 'causes': r.text = this.scn.clue ? this.scn.clue(this) : 'Nothing points to a cause.'; break;
      case 'treat': {
        const tr = TREATS.find(x => x.id === a); if (!tr) { r.ok = false; break; }
        this._ev(tr.label); this.clear = false;
        if (a === this.cause) { if (this.treatedAt == null) { this.treatedAt = t; this.gcT = this.goodCpr; } r.text = a === 'fluid' ? 'Fluid and blood running wide open.' : a === 'decomp' ? 'Needle in. A long hiss of air.' : 'Calcium given.'; }
        else { this.wrongTreat.push(a); if (a === 'decomp') this.harm.decomp = true; r.text = a === 'decomp' ? 'Needle in. No air came out.' : a === 'fluid' ? 'Fluid running. No change.' : 'Calcium given. No change.'; }
        break; }
      case 'finish': break;
      default: r.ok = false;
    }
    this.note(name, { k: a, ok: r.ok });
    if (name === 'finish') this._end('done');
    return r;
  }
  _cprOn() {
    if (this.cpr) return;
    this.cpr = true; this.clear = false; this.busy = null;
    if (this.ventHold) { this.vent = true; this.ventHold = false; }
    if (this.code) {
      if (this.firstCprT == null) this.firstCprT = this.t;
      this.everCpr = true; if (this.arr) this.arr.cpr = true;
      if (this.awaitResume != null) { this.delays.push(this.t - this.awaitResume); this.awaitResume = null; }
      const c = this.cyc; if (c.read && c.read.cls !== 'shock') this.cyc = { n: c.n + 1, t: 0, read: null };   // decision made: not shockable, next two minutes
    }
    this._ev('Compressions on');
  }
  _cprOff() {
    if (!this.cpr) return;
    this.cpr = false; const c = this.cyc;
    if (this.code && c.n > 0 && c.t < NUM.readFromSec && !(c.read && c.read.cls === 'shock')) this.stops.push({ t: this.t, cycT: c.t, n: c.n });
    this._ev('Compressions paused');
  }
  _drug(id, r) {
    const D = DRUGS.find(x => x.id === id), t = this.t, rid = this.rhy.id, he = this.pt.sex === 'F' ? 'She' : 'He';
    if (!D) { r.ok = false; return ''; }
    this._ev(`${D.name} ${D.dose}`);
    this.rx.push({ t, id, name: D.name.toLowerCase(), code: this.code || this.pulseless, rid, rosc: this.roscAt != null, shockPath: this.cls === 'shock' || this.lastCls === 'shock' || this.codeShocks > 0 });
    const later = (sec, run) => this.drugFx.push({ at: t + sec, run });
    switch (id) {
      case 'epi1':
        if (this.pulseless || this.code) { this.epi.push(t); return 'Epinephrine 1 mg in. Flushed.'; }
        this.harm.epiPulse = true; this.rhy.rate = Math.min(220, this.rhy.rate + 45); this.rhy.sbp = (this.rhy.sbp || 100) + 70; return 'Heart races. Pressure shoots up.';
      case 'amio300': case 'amio150':
        this.amio.push({ t, mg: id === 'amio300' ? 300 : 150, shocks: this.codeShocks });
        if (!this.pulseless && (rid === 'brady' || rid === 'chb')) { this.harm.wrongDrug = true; return 'Given. The slow heart is no better.'; }
        return `Amiodarone ${id === 'amio300' ? 300 : 150} mg in.`;
      case 'atro1': case 'atro05': {
        const mg = id === 'atro1' ? 1 : 0.5; this.atroMg += mg;
        if (this.pulseless) return 'Given. Not an arrest drug.';
        if (rid === 'brady') later(15, () => { this._rhythm('nsr', mg >= 1 ? { rate: 68, sbp: 112, dbp: 68 } : { rate: 58, sbp: 100, dbp: 62 }); this.convertedAt = this.t; this._say('The rate is picking up.'); });
        else if (rid === 'chb') later(15, () => this._say('No change after the atropine.'));
        else if (rid === 'svt' || rid === 'vt') { this.harm.wrongDrug = true; return 'Given. Still racing.'; }
        return `Atropine ${mg} mg in.`; }
      case 'aden6': case 'aden12': {
        const mg = id === 'aden6' ? 6 : 12; this.aden.push({ t, mg });
        if (this.pulseless) return 'Given. No effect.';
        if (rid === 'svt') later(8, () => {
          if (this.rhy.id !== 'svt') return;
          if (mg >= 12 || this.aden.filter(x => x.mg === 6).length >= 2) { this._rhythm('nsr', { rate: 86, sbp: 118, dbp: 72, pause: 2.8 }); this.convertedAt = this.t; this._say('A long pause, then a steady rhythm.'); }
          else this._say('No change after 6 mg.');
        });
        else later(8, () => this._say('No change after the adenosine.'));
        return `Adenosine ${mg} mg, flushed hard. "I feel awful."`; }
      case 'sed':
        if (this.pulseless) return 'Not needed. No response to anything.';
        this.sedated = true; return `Sedated. ${he} is breathing.`;
      case 'epiinf':
        if (this.pulseless) { this.harm.epiDose = true; return 'A drip is not the arrest dose.'; }
        if (rid === 'brady') later(20, () => { this._rhythm('nsr', { rate: 62, sbp: 104, dbp: 64 }); this.convertedAt = this.t; this._say('The drip is working. Rate is up.'); });
        else if (rid === 'chb') later(20, () => { this.rhy.rate = 40; this.rhy.sbp = 80; this._say('A little faster. Still too slow.'); });
        else if (rid === 'svt' || rid === 'vt') this.harm.wrongDrug = true;
        return 'Epinephrine drip running.';
    }
    return '';
  }
  _fire() {
    const d = this.dev, t = this.t, safe = this.handsOff, id = this.rhy.id, cls = this.cls, perf = !this.pulseless;
    const rec = { t, E: d.energy, sync: d.sync, safe, rhy: id, cls, perf, art: this.art, awake: this.conscious && !this.sedated, code: this.code, n: this.cyc.n, changed: false };
    this.shocks.push(rec); if (this.code) this.codeShocks++;
    d.charged = false; d.pending = 0; d.sync = false; this.shockT = t; this.clear = false; this.busy = null;
    if (this.cpr) { this.cpr = false; this._ev('Compressions paused'); }
    this._ev(`Shock ${this.shocks.length}: ${rec.E} J${rec.sync ? ' sync' : ''}`); this._msg(`Shock delivered ${rec.E} J`, 5);
    this.lastShockText = safe ? `Shock delivered, ${rec.E} J.` : 'Shock! Someone was still touching.';
    if (!safe) this.crit.unsafe = true;
    if (rec.awake) { this.harm.awake = true; this._say(`${this.pt.sex === 'F' ? 'She' : 'He'} screams. Fully awake for that.`); }
    if (cls === 'shock') {
      if (rec.E >= NUM.defibJ[0]) this.eff++;
      if (this.eff >= this.need && this.V > 0.3 && rec.E >= NUM.defibJ[0]) { this._rosc(); rec.changed = true; }
    } else if (!perf) this.crit.nonshock = true;
    else if (!rec.sync) {   // an unsynchronized shock can land on the T wave
      this.crit.unsync = true; this._rhythm('vf'); this.V = 0.85; this.need = this.eff + 1; rec.changed = true; this._say('The rhythm breaks up into VF.');
    } else if ((id === 'svt' && rec.E >= NUM.cvNarrowJ[0]) || (id === 'vt' && rec.E >= NUM.cvWideJ[0])) {
      this._rhythm('nsr', { rate: 88, sbp: 114, dbp: 70, pause: 1.3 }); this.convertedAt = t; rec.changed = true;
    } else if (id === 'svt' || id === 'vt') this._say('No change. Still fast.');
    else this.harm.shockNoNeed = true;
    if (this.code) { this.cyc = { n: this.cyc.n + 1, t: 0, read: null }; this.awaitResume = t; }
    this.attn++;
  }
  _pulseDone() {
    const has = !this.pulseless, k = this.known; this.busy = null; k.pulseT = this.t; k.pulse = has; this.attn++;
    let text;
    if (!has) { text = this.agonal && this.t - this.onsetT < 90 ? 'No pulse. Only gasping.' : 'No pulse. Not breathing.'; this.recog.pulse = true; }
    else {
      const rate = Math.round(this.hrTrue);
      text = this.capture ? `Pulse ${rate}, in step with the pacer.` : this.pacer.on ? `Pulse ${rate}. Not following the spikes.` : `Pulse ${rate}, ${this.sbp < 90 ? 'weak' : 'strong'}.`;
      if (this.code) { this.code = false; this.roscKnownAt = this.t; if (this.awaitResume != null) { this.delays.push(99); this.awaitResume = null; } this._ev('Pulse found'); text = `Pulse is back, ${rate} a minute.`; }
    }
    this.note('pulseR', { v: has }); this._say(text);
  }

  // ---------------------------------------------------------------- simulation
  run(seconds, dt) { dt = dt || 0.02; const n = Math.round(seconds / dt); for (let i = 0; i < n && !this.over; i++) this.step(dt); return this; }
  step(dt) {
    if (this.over) return;
    this.held = this.guided && this._reading(dt); if (this.held) return;   // Practice mode: the patient waits while the learner reads
    this.t += dt; const t = this.t, d = this.dev;
    if (this.scn.tick) this.scn.tick(this, dt);
    if (this.busy && t >= this.busy.until) this._pulseDone();
    for (const f of this.drugFx) if (!f.done && t >= f.at) { f.done = true; f.run(); this.attn++; }
    if (d.charging && t >= d.chargeEnd) { d.charging = false; d.charged = true; d.chargedAt = t; this.attn++; }
    if (d.charged && t - d.chargedAt > NUM.holdChargeSec) { d.charged = false; d.pending = 0; this._msg('Charge dumped'); }
    if (d.pending && t > d.pending) { d.pending = 0; this._msg('No R wave. No shock', 6); }
    // circulation
    if (this.pulseless) {
      if (this.cpr) { this.cprT += dt; this.goodCpr += dt * (this.vent ? 1 : this.scn.hypoxic ? 0.2 : 0.5); this.V = Math.min(0.85, this.V + dt / 600); }
      else { this.noFlow += dt; this.V = Math.max(0, this.V - dt / 200); }
      if (this.cls === 'shock' && this.V < 0.12) { this._rhythm('asys'); this.gc0 = this.goodCpr; this.fx.faded = t; }
      this._roscCheck();
    }
    if (this.code && this.everCpr) { this.ccfDen += dt; if (this.cpr) this.ccfNum += dt; }   // hands-on share of the code as the team ran it
    if (this.code && this.arr) this.arr.dur += dt;
    // hands-off time with no pulse, once compressions have started; the seconds spent feeling for a pulse are not counted
    if (this.code && this.everCpr && !this.cpr && this.pulseless) { if (!this.pz) this.pz = { t, dur: 0, read: false }; if (!this.busy) this.pz.dur += dt; }
    else if (this.pz) { this.pauses.push(this.pz); this.pz = null; }
    if (this.cpr) {
      if (this.vent) this.ventT += dt;
      if (this.code) {
        const c = this.cyc, was = c.t, k = x => Math.floor((x - NUM.checkMissSec) / NUM.cycleSec); c.t += dt;
        if (was < NUM.cycleSec && c.t >= NUM.cycleSec) { this._msg('2:00 Check rhythm', 8); this.attn++; this.chime++; }
        if (!c.read && c.t >= NUM.checkMissSec && (was < NUM.checkMissSec || k(c.t) > k(was))) this.missed++;   // a check skipped, and again for every further two minutes
      }
      else if (this.conscious) { this.cpr = false; this.harm.cprAwake = true; this._say('"Get off me!" The patient is awake.'); }
    }
    if (this.capture) { if (this.captureAt == null) { this.captureAt = t; this.attn++; } if (this.conscious && !this.sedated && !this.fx.pain && t - this.captureAt > 4) { this.fx.pain = t; this._say('"That hurts!" The chest jumps with each beat.'); } }
    else this.captureAt = null;
    // a rhythm check: hands off, a readable trace, at the right moment
    this.viewT = d.mode !== 'off' && this.srcOk && !this.cpr ? this.viewT + dt : 0;
    if (this.code && this.viewT >= 1.5) {
      const c = this.cyc;
      if (!c.read && (c.n === 0 || c.t >= NUM.readFromSec)) { c.read = { t, cls: this.cls, lead0: d.lead, seen: {} }; this.reads.push({ t, n: c.n, cycT: c.t, cls: c.read.cls }); this.lastCls = c.read.cls; this.attn++; if (this.pz) this.pz.read = true; }
      else if (c.read && c.read.cls !== this.cls && t - c.read.t > 20) { c.read.cls = this.lastCls = this.cls; c.read.t = t; this.attn++; }
      if (c.read) c.read.seen[d.lead] = true;
    }
    this.tk += dt; if (this.tk >= 0.25) { this.tk = 0; const al = this.alarm; if (al && al.pri === 'high') this.alarms[al.id] = al.text; }   // what the alarm said, for the debrief
    this._vitals(dt); this._wave(dt);
    if (this.noFlow > NUM.noFlowDeathSec) this._end('died');
    else if (t >= this.scn.minutes * 60) this._end('time');
  }
  _vitals(dt) {
    const perf = !this.pulseless, cap = this.capture, k = Math.min(1, dt / 6);
    this.sbp += ((perf ? (cap ? 110 : this.rhy.sbp) : 0) - this.sbp) * k; this.dbp += ((perf ? (cap ? 66 : this.rhy.dbp) : 0) - this.dbp) * k;
    const sT = perf ? (this.roscAt != null && !this.vent ? 93 : 97) : this.cpr ? (this.vent ? 88 : 72) : 45;
    this.spo2 += (sT - this.spo2) * Math.min(1, dt / (sT < this.spo2 ? 40 : 15)); this.minSpo2 = Math.min(this.minSpo2, this.spo2);
    const eT = perf ? (this.roscAt != null && this.t - this.roscAt < 90 ? 46 : 37) : this.cpr ? (this.vent ? 17 : 12) : 4;
    this.et += (eT - this.et) * Math.min(1, dt / 5);
  }
  // one sample of each trace; the page calls step() 200 times a second of patient time
  _wave(dt) {
    const t = this.t, d = this.dev, r = this.rhy, P = this.pacer, w = this.w; w.mark = false; w.beat = false;
    // schedule heart beats a little ahead so a P wave can come before its QRS
    if (r.rate > 0) while (this.nextBeat <= t + 0.35) {
      this.beats.push({ t: this.nextBeat, k: r.tpl, rr: 60 / r.rate, perf: !r.none, amp: clamp((r.sbp - r.dbp) / 44, 0.3, 1.1) || 0 });
      this.nextBeat += 60 / r.rate * (1 + (r.jit == null ? 0.02 : r.jit) * (this.nz() * 2 - 1));
    }
    if (r.pRate) while (this.nextP <= t + 0.2) { this.pw.push(this.nextP); this.nextP += 60 / r.pRate; }
    // pacer: a spike at the set rate; it captures when the current is over threshold; a sensed beat holds the next spike back
    if (this.pacing) {
      if (this.nextSpike == null) this.nextSpike = t + 0.25;
      if (t >= this.nextSpike) {
        const st = this.nextSpike; this.spikes.push(st); this.nextSpike = st + 60 / P.rate;
        const lastV = this.beats.reduce((m, b) => (b.t <= t ? Math.max(m, b.t) : m), -9);
        if (P.ma >= this.thr && !r.none && r.rate > 0 && st - lastV > 0.3) {
          this.beats = this.beats.filter(b => b.t <= t);
          this.beats.push({ t: st + 0.02, k: 'paced', rr: 60 / P.rate, perf: true, amp: 1, paced: true });
          this.nextBeat = st + 60 / r.rate + 0.1;
        }
      }
    } else this.nextSpike = null;
    let v = 0, pl = 0;
    for (const b of this.beats) {
      const x = t - b.t;
      if (x > -0.4 && x < 0.9) v += beatV(b, x);
      if (!b.done && x >= TPL[b.k].r) {
        b.done = true; w.beat = true;
        if (this.pacing && !b.paced) this.nextSpike = Math.max(this.nextSpike || 0, b.t + 60 / P.rate);
        if (d.mode === 'defib' && d.sync && this.srcOk && !this.cpr) { w.mark = true; if (d.pending && d.charged) this._fire(); }
      }
      if (b.perf) { const y = x - 0.2; if (y > 0 && y < 0.9) pl += b.amp * (g(y - 0.11, 0.055) + 0.38 * g(y - 0.36, 0.09)); }
    }
    for (const p of this.pw) { const x = t - p; if (x > -0.2 && x < 0.2) v += 0.17 * g(x, 0.026); }
    for (const s of this.spikes) { const x = t - s; if (x >= 0 && x < 0.008) v += 1.7; }
    if (this.beats.length > 8) this.beats.splice(0, this.beats.length - 8);
    if (this.pw.length > 8) this.pw.splice(0, this.pw.length - 8);
    if (this.spikes.length > 6) this.spikes.splice(0, this.spikes.length - 6);
    if (r.id === 'vf') {   // no complexes: a wandering 3 to 7 Hz wave that shrinks as the heart tires (coarse to fine)
      const A = clamp(0.08 + 0.72 * (this.V - 0.15), 0.07, 0.7), p = this.vfp;
      p[0] += TAU * (4.7 + 1.1 * Math.sin(t * 0.83)) * dt; p[1] += TAU * (7.3 + 1.4 * Math.sin(t * 0.47 + 1)) * dt; p[2] += TAU * (2.6 + 0.5 * Math.sin(t * 0.31)) * dt; p[3] += TAU * 0.37 * dt;
      v += A * (0.62 + 0.38 * Math.sin(p[3])) * (Math.sin(p[0]) + 0.55 * Math.sin(p[1]) + 0.4 * Math.sin(p[2]));
    }
    v *= LEAD_GAIN[d.lead] || 1;
    v += 0.012 * (this.nz() * 2 - 1) + 0.02 * Math.sin(t * 1.3);
    const f = NUM.metronome / 60;
    if (this.cpr) v = v * 0.5 + 0.8 * Math.sin(TAU * f * t) + 0.24 * Math.sin(2 * TAU * f * t + 0.7) + 0.08 * Math.sin(3 * TAU * f * t) + 0.05 * (this.nz() * 2 - 1);
    const art = this.artNow;
    if (art === 'shiver') {   // muscle tremor: fast, ragged, the QRS still poking through
      const m = 0.6 + 0.4 * Math.sin(t * 2.3) * Math.sin(t * 0.9 + 1);
      v += m * (0.2 * Math.sin(TAU * 9.3 * t) + 0.17 * Math.sin(TAU * 12.9 * t + 1) + 0.13 * Math.sin(TAU * 17.4 * t + 2) + 0.1 * Math.sin(TAU * 31 * t) + 0.12 * (this.nz() * 2 - 1)) + 0.2 * Math.sin(TAU * 0.45 * t);
    } else if (art === 'loose') {   // an electrode lifting: the trace swings off, snaps flat, then jumps
      const ph = (t * 0.55) % 1, wild = ph < 0.55;
      v = wild ? 1.25 * Math.sin(TAU * 0.9 * t) * Math.sin(TAU * 0.23 * t + 1) + 0.5 * Math.sin(TAU * 3.1 * t) + 0.25 * (this.nz() * 2 - 1) : 0.015 * (this.nz() * 2 - 1);
    }
    const sx = t - this.shockT; if (sx >= 0 && sx < 1.2) v += 4 * Math.exp(-sx / 0.14);
    const on = d.mode !== 'off';
    w.off = !on || !this.srcOk; w.ecg = w.off ? 0 : v;
    if (this.cpr) pl = 0.2 * Math.pow(0.5 + 0.5 * Math.sin(TAU * f * t - 1), 2);
    w.pleth = on ? pl : 0;
    // capnogram: only when breaths are passing the sensor (bag-mask in use, or a patient breathing on their own)
    const rate = this.vent ? NUM.ventPerMin : !this.pulseless ? this.rr : 0;
    const out = rate > 0 && ((t * rate / 60) % 1) < 0.42;
    this.co2v += ((out ? this.et : 0) - this.co2v) * Math.min(1, dt / (out ? 0.14 : 0.07));
    w.co2 = on ? this.co2v : 0; w.co2on = on && rate > 0;
  }
  _end(reason) { if (!this.over) this.over = { reason, t: this.t }; }

  // ---------------------------------------------------------------- guide and grading
  // Practice mode only. True while a step that needs a press has been showing for more than a few seconds: the patient
  // clock (and with it every timer, crash and grade limit) waits for the press. Test mode never calls this.
  _reading(dt) {
    const r = this.rd; r.acc += dt;
    if (r.key == null || r.acc >= 0.1) {
      const h = this.hint(), key = h && h.want && !h.wait && h.want !== 'speed' ? h.want + '|' + h.t : '';
      if (key !== r.key) { r.key = key; r.t = 0; } else r.t += r.acc;
      r.acc = 0;
    }
    return !!r.key && r.t >= NUM.readSec;
  }
  // The scenario's next step. Finish is never offered as a success while the score sheet would fail.
  hint() {
    if (this.over) return null;
    let h = this.scn.hint(this) || FIN('Finish.');
    if (h.want === 'act:finish' && !this.wouldPass()) h = { t: 'Points are already lost. Finish and review.', want: 'act:finish', lost: true };
    return h;
  }
  wouldPass() {
    const k = this.log.length + ':' + this.t;
    if (!this._wp || this._wp.k !== k) this._wp = { k, v: this.score('done').pass };
    return this._wp.v;
  }
  finishable() { const h = this.hint(); return !!h && h.want === 'act:finish'; }   // the page asks for a second tap on Finish when this is false
  task() { return (this.scn.now && this.scn.now(this)) || this.scn.task; }        // the one line a Test run shows
  // Drugs given with no reason, in too large a total, or far too much.
  _rxAudit() {
    const wrong = [], over = [], gross = [], G2 = NUM.grossFactor, uniq = a => a.filter((x, i) => a.indexOf(x) === i);
    for (const x of this.rx) {
      const k = x.id.replace(/\d+$/, ''), slowRh = x.rid === 'brady' || x.rid === 'chb', fastRh = x.rid === 'svt' || x.rid === 'vt';
      if (k === 'amio') { if (x.code ? !x.shockPath : !(x.rid === 'vt' && x.id === 'amio150')) wrong.push(x.name); }
      else if (k === 'atro') { if (x.code || !slowRh) wrong.push(x.name); }
      else if (k === 'aden') { if (x.code || !fastRh) wrong.push(x.name); }
      else if (k === 'epiinf') { if (x.code ? true : !(slowRh || x.rosc)) wrong.push('an epinephrine drip'); }
    }
    const e = this.epi, soon = e.some((x, i) => i && x - e[i - 1] < NUM.epiRepeatSec[0]);
    if (e.some((x, i) => e[i + 2] != null && e[i + 2] - x < NUM.epiRepeatSec[0])) gross.push('epinephrine three times inside 3 minutes');
    const am = this.amio.filter(x => x.code).reduce((n, x) => n + x.mg, 0), ad = this.aden.reduce((n, x) => n + x.mg, 0), at = this.atroMg;
    if (am >= NUM.amioMaxMg * G2) gross.push(`amiodarone ${am} mg`); else if (am > NUM.amioMaxMg) over.push(`amiodarone ${am} mg (${NUM.amioMaxMg} mg at most)`);
    if (at >= NUM.atropineMaxMg * G2) gross.push(`atropine ${at} mg`); else if (at > NUM.atropineMaxMg && this.id !== 'brady') over.push(`atropine ${at} mg (${NUM.atropineMaxMg} mg at most)`);
    if (ad >= NUM.adenosineMaxMg * G2) gross.push(`adenosine ${ad} mg`); else if (ad > NUM.adenosineMaxMg) over.push(`adenosine ${ad} mg`);
    return { wrong: uniq(wrong), over, gross, soon };
  }
  // The scenario's own sheet first (it adds to 100), then one line for each unsafe thing that was done, whatever the scenario.
  // `as` is the ending to assume for a case still running: the guide uses it to ask "would this pass if Finish were pressed now?"
  score(as) {
    const why = this.over ? this.over.reason : as || null, items = this.scn.grade(this, why), base = items.length;
    const has = re => items.some(i => re.test(i.label)), add = (label, pts, note, crit, got) => items.push(item(label, pts, got || 0, note, crit));
    const He = this.pt.sex === 'F' ? 'She' : 'He', H = this.harm, C = this.crit;
    if (why === 'died') add('Blood flow kept going', 25, 'Too long with nobody on the chest. Compressions come before everything else.', true);
    else if (this.arrs.some(a => !a.cpr && a.dur > 10)) add('Compressions started in the arrest', 20, 'No pulse, and nobody ever pushed on the chest. Compressions come before everything else.', true);
    else if (why === 'done' && this.code && !this.cpr) add('Not left without a pulse', 20, 'The case was ended with no pulse confirmed and nobody compressing.', true);
    else if (why === 'done' && this.code) add('Code run until a pulse was found', 15, 'The case was ended with compressions still going and no pulse yet.');
    if (H.decomp) add('No needle without a collapsed lung', 15, 'The chest was needled when nothing pointed to trapped air.', true);
    if (H.epiPulse) add('No arrest-dose epinephrine with a pulse', 15, 'A 1 mg push is for a heart that has stopped.', true);
    if (C.unsafe && !has(/^Team clear before every shock/)) add('Nobody touching when the shock fires', 15, 'A shock went off with someone touching. Call clear, look, then press.', true);
    if (C.unsync && !has(/^SYNC on for the shock|^No shock for a stable patient/)) add('No unsynchronized shock on a beating heart', 20, 'A shock without SYNC hit a heart that had a pulse and threw it into VF. Feel for a pulse first.', true);
    if (C.nonshock && !has(/^No shock for (a flat line|an organised rhythm)/)) add('No shock when there is nothing to shock', 20, 'A flat line or a rhythm with no pulse was shocked. It only stops the compressions.', true);
    if (H.awake && !has(/^Sedation before the shock/)) add('Not awake for a shock', 10, `${He} was wide awake when the shock went off.`);
    if (H.shockNoNeed) add('No shock for a rhythm that did not need one', 15, 'A synchronized shock was given to a rhythm that was not the problem.');
    if (H.cprAwake) add('No compressions on an awake patient', 12, `${He} was awake with a pulse. Check for a response and a pulse before pushing.`);
    const rx = this._rxAudit(), soon = rx.soon && !rx.gross.length && !has(/^Epinephrine 1 mg/);
    if (rx.gross.length || rx.wrong.length || rx.over.length || soon) add('Right drug, right dose, right gap', 12,
      (rx.gross.length ? `Far too much: ${rx.gross.slice(0, 2).join(', ')}. Check the dose and the clock before every push.`
        : rx.wrong.length ? `Given with no reason for it: ${rx.wrong.slice(0, 3).join(', ')}. Every drug needs a rhythm that calls for it.`
          : rx.over.length ? `More than is taught: ${rx.over.slice(0, 2).join(', ')}.` : 'Epinephrine repeated inside 3 minutes. Leave 3 to 5 minutes between doses.').slice(0, 138), rx.gross.length > 0);
    const P = NUM.pauseSec, mx = this.pauses.concat(this.pz ? [this.pz] : []).reduce((m, p) => Math.max(m, p.read ? p.dur - NUM.checkAllowSec : p.dur), 0);
    if (mx > P[0]) add('Longest pause in compressions', 20, mx <= P[1] ? `Hands were off the chest for ${sec(mx)} at one point. Keep every pause under ${P[0]} seconds.` : `Hands were off the chest for ${sec(mx)} with no pulse. No blood moves in a pause: keep each under ${P[0]} seconds.`, mx > P[2], mx <= P[1] ? 10 : 0);
    if (this.missed) add('Rhythm looked at every 2 minutes', 15, `Compressions ran past ${NUM.checkMissSec / 60} minutes with no rhythm check${this.missed > 1 ? ', ' + this.missed + ' times' : ''}. A shockable rhythm can be missed.`);
    const max = items.reduce((a, i) => a + i.pts, 0), got = items.reduce((a, i) => a + i.got, 0), cap = this.scn.cap ? this.scn.cap(this) : null; let pct = max ? Math.round(got / max * 100) : 0;
    const capped = cap && pct > 79 ? cap : null; if (capped) pct = 79;   // some misses cap the grade at C whatever else went well
    const crits = items.filter(i => i.crit && i.got < i.pts * 0.5), pass = pct >= 80 && !crits.length;
    const letter = !pass && crits.length ? 'F' : pct >= 90 ? 'A' : pct >= 80 ? 'B' : pct >= 70 ? 'C' : 'F';
    const notes = (this.scn.notes ? this.scn.notes(this) : []).concat(this.arrs.length && !this.pulseless && why !== 'died' ? [POST_ARREST] : []);
    return { items, base, notes, capped, pct, pass, letter, crits, seconds: Math.round(this.t), minSpo2: Math.round(clamp(this.minSpo2, 0, 100)), reason: why || 'open', shocks: this.shocks.length, ccf: this.ccf == null ? null : Math.round(this.ccf * 100) };
  }
}
const POST_ARREST = 'Once the pulse is back the work goes on: protect the airway, give enough oxygen but not too much, hold the blood pressure up, get a 12-lead ECG, treat the cause and control the temperature.';

// A few plain words for each term, shown the first time the guide uses it and on a long press of the key.
export const GLOSS = [
  { k: 'SYNC', re: /\bSYNC\b/, t: 'SYNC: times the shock to the heartbeat' },
  { k: 'Vagal', re: /\bvagal\b/i, t: 'Vagal: bearing down hard, to slow the heart' },
  { k: 'Disarm', re: /\bdisarm\b/i, t: 'Disarm: dump the charge inside the device' },
  { k: 'Lead', re: /\blead\b/i, t: 'Lead: which wires the trace is read through' },
  { k: 'capture', re: /\bcaptur/i, t: 'Capture: every pacer spike makes a heartbeat' },
  { k: 'mA', re: /\bmA\b/, t: 'mA: pacer current, in milliamps' },
  { k: 'PEA', re: /\bPEA\b/, t: 'PEA: a rhythm on the screen but no pulse' },
  { k: 'EtCO2', re: /\bEtCO2\b/, t: 'EtCO2: carbon dioxide in the breath out' },
];
// The gloss for the first term in `text` that is not yet in `seen` (an object the caller keeps for the case), or null.
export function glossFor(text, seen) { const x = GLOSS.find(e => e.re.test(text || '') && !(seen && seen[e.k])); return x || null; }

// Does what the control named in a hint would do: one press, as the page does it. Used by the engine tests.
export function applyHint(sim, h) {
  if (!h || !h.want || h.want === 'speed') return false;
  const i = h.want.indexOf(':'), kind = h.want.slice(0, i), k = h.want.slice(i + 1), d = sim.dev, P = sim.pacer, ok = r => !!r && r.ok;
  if (kind === 'mode') return ok(sim.act('mode', k));
  if (kind === 'dev') return ok(k === 'energy' ? sim.act('energy', d.energy < h.val ? 1 : -1) : sim.act(k));
  if (kind === 'pace') return ok(k === 'rate' ? sim.act('prate', P.rate < h.val ? 1 : -1) : k === 'ma' ? sim.act('pma', P.ma < h.val ? 1 : -1) : sim.act('pace'));
  if (kind === 'drug') return ok(sim.act('drug', k));
  if (kind === 'treat') { if (!sim.did('causes')) sim.act('causes'); return ok(sim.act('treat', k)); }
  return ok(sim.act(k));
}
const QUICK = /^(dev:energy|dev:lead|pace:ma|pace:rate)$/;
export function autoplay(id, opts) {
  const sim = new CodeSim(id, opts); let guard = 0;
  while (!sim.over && guard++ < 6000) { const h = sim.hint(); sim.run(applyHint(sim, h) ? (QUICK.test(h.want) ? 0.4 : 1.5) : 1); }
  return sim;
}

// ---------------------------------------------------------------- the guide for any arrest
const WAIT = t => ({ t, wait: true, want: 'speed' });
const HOLD = t => ({ t, wait: true });
const FIN = t => ({ t, want: 'act:finish' });
const CPR = t => ({ t, want: 'team:cpr' });
const PULSING = () => HOLD('Feeling for a pulse. Ten seconds at most.');
function deviceReady(s) {   // what stands between the team and a shock through the pads
  const d = s.dev;
  if (d.mode !== 'defib') return { t: d.mode === 'off' ? 'Turn on the defibrillator.' : 'Switch to manual defib.', want: 'mode:defib' };
  if (!s.padsOn) return { t: 'Stick the pads on.', want: 'pt:pads' };
  if (!s.srcOk) return { t: 'Select PADS as the lead.', want: 'dev:lead', val: 'pads' };
  return null;
}
// Patient first, then compressions, then the device. One constant (NUM.cycleSec) times the check for the guide, the chime and the grade.
export function arrestHint(s) {
  const d = s.dev, c = s.cyc, R = s.recog, rd = c.read, he = s.pt.sex === 'F' ? 'she' : 'he', canView = d.mode !== 'off' && s.srcOk, live = d.charged || d.charging;
  if (s.busy) return PULSING();
  if (!R.resp) return { t: `Check if ${he} responds.`, want: 'pt:respond' };
  if (!s.help) return { t: 'No response. Call for help.', want: 'team:help' };
  if (!R.pulse) return { t: 'Check breathing and pulse.', want: 'pt:pulse' };
  if (rd && rd.cls === 'shock') {
    if (!s.cpr && !live) return CPR(`${s.rhy.id === 'vf' ? 'VF' : s.rhy.id === 'pvt' ? 'VT, no pulse' : 'Shockable'}. Compressions on while charging.`);
    const need = deviceReady(s); if (need) return need;
    if (d.sync) return { t: 'No pulse: turn SYNC off.', want: 'dev:sync' };
    if (d.energy < NUM.defibJ[0] || (!live && d.energy < NUM.defibDefaultJ)) return { t: `Energy up to ${NUM.defibDefaultJ} J.`, want: 'dev:energy', val: NUM.defibDefaultJ };   // stays until the dial reads it
    if (!live) return { t: `Charge to ${d.energy} J.`, want: 'dev:charge' };
    if (d.charging) return s.cpr ? HOLD('Charging. Keep compressing.') : CPR('Compressions on while it charges.');
    if (!s.handsOff) return { t: 'Charged. Everyone clear.', want: 'team:clear' };
    return { t: 'All clear. Shock.', want: 'dev:shock' };
  }
  if (rd) {
    if (live) return { t: 'Not shockable. Disarm.', want: 'dev:disarm' };
    if (rd.cls === 'flat') {
      // a second lead only when there is a screen to read it on: with the device off the line is believed and compressions go on
      if (canView && s.leadsOn && s.padsOn && Object.keys(rd.seen).length < 2) return d.lead === rd.lead0 ? { t: 'Flat line. Confirm in another lead.', want: 'dev:lead' } : HOLD('Hold still. Read this lead.');
      return CPR('Asystole. No shock. Compressions on.');
    }
    if (s.known.pulseT < rd.t && !(c.n === 0 && s.t - s.known.pulseT < 60)) return { t: 'Organised rhythm. Check the pulse.', want: 'pt:pulse' };
    return CPR('Rhythm but no pulse. Compressions on.');
  }
  const VENT = { t: 'Start bag-mask breaths.', want: 'team:vent' };
  if (c.n === 0) {   // nothing read yet in this arrest
    if (!s.cpr) return canView ? HOLD('Hands off. Read the rhythm.') : CPR('No pulse. Start compressions.');
    if (!s.vent) return VENT;
    return deviceReady(s) || CPR('Pause compressions. Read the rhythm.');
  }
  if (!s.cpr) {
    if (c.t >= NUM.readFromSec && canView) return HOLD('Hands off. Read the rhythm.');
    return CPR(s.awaitResume != null ? 'Compressions straight back on.' : 'Compressions back on.');
  }
  if (!s.vent) return VENT;
  const need = deviceReady(s); if (need) return need;
  if (c.t >= NUM.cycleSec) return CPR('Two minutes. Pause, read the rhythm.');
  const shockPath = s.lastCls === 'shock', lastEpi = s.epi.length ? s.epi[s.epi.length - 1] : null;
  if ((!shockPath || s.codeShocks >= NUM.epiAfterShock) && (lastEpi == null || s.t - lastEpi >= 240)) return { t: lastEpi == null ? 'Epinephrine 1 mg.' : 'Four minutes on. Epinephrine 1 mg again.', want: 'drug:epi1' };
  if (shockPath && s.codeShocks >= NUM.amioAfterShock && !s.amio.length) return { t: 'Amiodarone 300 mg.', want: 'drug:amio300' };
  if (shockPath && s.codeShocks >= NUM.amioAfterShock + 2 && s.amio.length === 1) return { t: 'Amiodarone 150 mg.', want: 'drug:amio150' };
  if (!shockPath && !s.did('causes', s.onsetT)) return { t: 'Why did this happen? Open causes.', want: 'act:causes' };
  if (s.cause && s.treatedAt == null && s.did('causes', s.onsetT)) return { t: s.cause === 'fluid' ? 'Bleeding inside. Fluid and blood, fast.' : s.cause === 'decomp' ? 'Trapped air. Needle the chest.' : 'High potassium. Give calcium.', want: 'treat:' + s.cause };
  return WAIT('Keep compressing. Rhythm check at 2:00.');
}

// ---------------------------------------------------------------- score lines shared by the arrest cases
const sec = x => Math.round(x) + ' s';
// when the first treatment began: a drug, a manoeuvre, pacing, or charging the defibrillator
const firstTx = s => { const e = s.log.find(x => x.ok && (x.a === 'drug' || x.a === 'treat' || x.a === 'vagal' || x.a === 'charge' || (x.a === 'pace' && x.k === 'on'))); return e ? e.t : Infinity; };
const G = {
  clear: (s, pts) => { const n = s.shocks.length, ok = n && s.shocks.every(x => x.safe); return item('Team clear before every shock', pts, ok ? pts : 0, !n ? 'No shock was given.' : ok ? 'Clear was called and hands were off for each shock.' : 'A shock went off with someone touching. Call clear, look, then press.', true); },
  energy: (s, pts) => { const sh = s.shocks.filter(x => x.cls === 'shock'), ok = sh.length && sh.every(x => x.E >= NUM.defibJ[0] && x.E <= NUM.defibJ[1]); return item('Shock energy 120 to 200 J', pts, ok ? pts : 0, sh.length ? `Shocked at ${sh.map(x => x.E).join(', ')} J. Biphasic adult dose is 120 to 200 J: follow the device guidance.` : 'No shock was given for the shockable rhythm.'); },
  first: (s, pts, lim, crit) => { const f = s.shocks.find(x => x.cls === 'shock'), dt = f ? f.t - s.fx.t0 : null; return item(`First shock inside ${lim} seconds`, pts, f ? (dt <= lim ? pts : dt <= lim * 1.7 ? pts * 0.5 : 0) : 0, f ? `First shock at ${sec(dt)}. Every minute in VF lowers the odds.` : 'No shock was given. VF and pulseless VT need one fast.', crit); },
  // a shock still waiting for its compressions when the case is ended counts as never restarted
  resume: (s, pts, why) => {
    const open = s.awaitResume != null ? s.t - s.awaitResume : null, left = open != null && (why === 'done' || open > NUM.resumeSec);
    const all = s.delays.concat(open == null ? [] : [left ? 99 : open]), mx = all.length ? Math.max.apply(null, all) : null;
    return item('Compressions back on within 10 s of each shock', pts, mx == null ? 0 : mx <= NUM.resumeSec ? pts : mx <= 20 ? pts * 0.5 : 0, mx == null ? 'No shock was given.' : mx >= 99 ? 'Compressions never restarted after a shock. Do not wait to see the rhythm.' : `Longest gap after a shock: ${sec(mx)}. Do not wait to see the rhythm.`);
  },
  ccf: (s, pts) => { const c = s.ccf; return item('Hands on the chest 80% of the arrest', pts, c == null ? 0 : c >= NUM.ccfGoal ? pts : c >= NUM.ccfMin ? pts * 0.5 : 0, c == null ? 'Compressions were never started.' : `Compressions ran ${Math.round(c * 100)}% of the time. Aim for 80% or more, never under 60%.`); },
  checks: (s, pts) => { const late = s.reads.filter(r => r.n > 0 && r.cycT > NUM.checkLateSec).length, n = s.reads.filter(r => r.n > 0).length; return item('Rhythm checked every 2 minutes', pts, n && !s.stops.length && !late ? pts : n ? pts * 0.4 : 0, !n ? 'No rhythm check after the first one.' : s.stops.length ? `Compressions stopped early ${s.stops.length} time${s.stops.length > 1 ? 's' : ''}. Wait for the 2-minute mark.` : late ? 'A cycle ran well past 2 minutes before the check.' : 'Each check came at the 2-minute mark.'); },
  start: (s, pts) => { const dt = s.firstCprT == null ? null : s.firstCprT - s.fx.t0; return item('Compressions started inside 45 seconds', pts, dt == null ? 0 : dt <= 45 ? pts : dt <= 75 ? pts * 0.5 : 0, dt == null ? 'Compressions were never started.' : `First compression at ${sec(dt)}. Check, call, then push.`); },
  epiEarly: (s, pts) => {
    const e = s.epi, none = s.firstCprT == null, dt = e.length && !none ? e[0] - s.firstCprT : null, soon = e.some((x, i) => i && x - e[i - 1] < NUM.epiRepeatSec[0]);
    return item('Epinephrine 1 mg early', pts, !e.length || none ? 0 : soon ? pts * 0.5 : dt <= 150 ? pts : pts * 0.5, !e.length ? 'Not given. With no shockable rhythm it is the first drug, then every 3 to 5 minutes.' : none ? 'Given with nobody compressing. Without compressions the drug never reaches the heart.' : soon ? 'Repeated too soon. Leave 3 to 5 minutes between doses.' : `First dose ${sec(Math.max(0, dt))} after compressions began. Repeat every 3 to 5 minutes.`);
  },
  epiShock: (s, pts) => { const e = s.epi, sh = s.shocks.filter(x => x.code), s2 = sh[NUM.epiAfterShock - 1], soon = e.some((x, i) => i && x - e[i - 1] < NUM.epiRepeatSec[0]); return item('Epinephrine 1 mg after the second shock', pts, !e.length ? 0 : soon || !s2 || e[0] < s2.t ? pts * 0.5 : pts, !e.length ? 'Not given. 1 mg after the second shock, then every 3 to 5 minutes.' : soon ? 'Repeated too soon. Leave 3 to 5 minutes between doses.' : !s2 || e[0] < s2.t ? 'Given before the second shock. Courses differ: follow local protocol.' : '1 mg after the second shock. Some courses say the third: follow local protocol.'); },
  rosc: (s, pts) => item('Pulse back, and confirmed', pts, s.roscKnownAt != null ? pts : s.roscAt != null ? pts * 0.4 : 0, s.roscKnownAt != null ? `Pulse felt at ${mmss(s.roscKnownAt)}.` : s.roscAt != null ? 'The heart restarted but nobody felt for a pulse.' : 'No pulse by the end.'),
  breaths: (s, pts) => { const f = s.cprT > 5 ? s.ventT / s.cprT : 0; return item('Breaths given with compressions', pts, f >= 0.7 ? pts : f >= 0.3 ? pts * 0.5 : 0, f >= 0.7 ? 'Bag-mask breaths ran alongside the compressions.' : 'Bag-mask breaths were missing for much of the CPR. Two after every 30.'); },
  noShock: (s, pts, what) => item(`No shock for ${what}`, pts, s.crit.nonshock ? 0 : pts, s.crit.nonshock ? 'A shock was given with nothing to shock. It only stops the compressions.' : 'Nothing shockable, and no shock given.', true),
  // spoken to and pulse felt, and both before the first treatment
  checked: (s, pts) => {
    const a = s.log.find(e => e.a === 'respond'), b = s.log.find(e => e.a === 'pulseR'), tx = firstTx(s), n = (a ? 1 : 0) + (b ? 1 : 0), first = a && b && a.t <= tx && b.t - NUM.pulseCheckSec <= tx;
    return item('Patient checked first', pts, first ? pts : n ? pts * 0.5 : 0, first ? 'Looked, spoke and felt the pulse before treating.' : n === 2 ? 'The patient was checked, but only after treatment had begun. Look and feel first.' : n ? `Only ${a ? 'spoken to' : 'the pulse felt'}. Speak to the patient and feel the pulse before treating.` : 'Never spoken to, pulse never felt. Check the patient before touching the machine.');
  },
};
const t0 = s => { s.fx.t0 = s.t; };
const ALARM = (s, id, rest) => (s.alarms[id] ? [`The alarm said "${s.alarms[id]}". ${rest}`] : []);

// ---------------------------------------------------------------- scenarios
// A healthy adult with nothing scheduled: used by the tests to check the device on its own.
export const BENCH = { id: 'bench', name: 'Bench', minutes: 60, patient: { age: 40, sex: 'M', why: '' }, setup(s) { s.fx.t0 = 0; }, hint() { return null; }, grade() { return []; } };

// name and line are shown in Practice only. A Test run shows "Case n", the patient's presenting line (patient.why) and the task.
export const SCENARIOS = [
  { id: 'vf', name: 'VF arrest', line: 'Shock, compress, repeat. Drugs on time.', task: 'He just collapsed. Run the code.', minutes: 10,
    patient: { age: 58, sex: 'M', why: 'Chest pain in the waiting room. Just collapsed.' },
    setup(s) { t0(s); s._rhythm('vf'); s.V = 0.9; s.need = 3; },
    clue() { return 'Crushing chest pain before he fell. Think heart attack.'; },
    hint(s) { return s.code ? arrestHint(s) : FIN('Pulse is back. Finish.'); },
    grade(s, why) {
      const a = s.amio[0], s3 = s.shocks.filter(x => x.code)[NUM.amioAfterShock - 1];
      return [
        G.first(s, 15, NUM.firstShockSec), G.energy(s, 10), G.clear(s, 15), G.resume(s, 10, why), G.ccf(s, 15), G.checks(s, 5), G.epiShock(s, 10),
        item('Amiodarone 300 mg after the third shock', 10, !a ? 0 : a.mg === 300 && s3 && a.t >= s3.t ? 10 : 5, !a ? 'Not given. 300 mg after the third shock, 150 mg if a second dose is needed.' : a.mg !== 300 ? 'First dose is 300 mg. The 150 mg is the second dose.' : s3 && a.t >= s3.t ? '300 mg after the third shock.' : 'Given before the third shock. Commonly taught after it.'),
        G.breaths(s, 5), G.rosc(s, 5),
      ];
    } },

  { id: 'pvt', name: 'Pulseless VT', line: 'Looks like VT. Is there a pulse?', task: 'Set for cardioversion. She just went limp.', minutes: 8,
    patient: { age: 66, sex: 'F', why: 'Fast VT. Pads on, SYNC on, 100 J dialled.' },
    setup(s) { t0(s); Object.assign(s.dev, { mode: 'defib', lead: 'pads', sync: true, energy: 100 }); s.padsOn = true; s.leadsOn = true; s._rhythm('pvt'); s.V = 0.9; s.need = 2; },
    clue() { return 'Known weak heart. VT before she lost her pulse.'; },
    hint(s) { return s.code ? arrestHint(s) : FIN('Pulse is back. Finish.'); },
    notes(s) { return ALARM(s, 'vf', 'A monitor cannot feel a pulse: this trace with no pulse is an arrest, with a pulse it is a cardioversion.'); },
    grade(s, why) {
      const sh = s.shocks, f = sh[0], pb = s.log.find(e => e.a === 'pulseR'), before = pb && (!f || pb.t < f.t), un = sh.length && sh.every(x => !x.sync);
      return [
        item('Pulse checked before the first shock', 15, before ? 15 : 0, before ? 'No pulse felt: this is an arrest, not a cardioversion.' : 'The same trace with and without a pulse needs different treatment. Feel first.'),
        item('SYNC off for a pulseless rhythm', 10, un ? 10 : 0, !sh.length ? 'No shock was given.' : un ? 'Unsynchronized, full-energy shocks.' : 'SYNC is for a patient with a pulse. Pulseless VT is shocked like VF.'),
        G.energy(s, 10), G.first(s, 15, NUM.firstShockSec), G.clear(s, 15), G.resume(s, 10, why), G.ccf(s, 10), G.epiShock(s, 10), G.rosc(s, 5),
      ];
    } },

  { id: 'asys', name: 'Asystole', line: 'Flat line. Nothing to shock.', task: 'Ward patient found blue. Run the code.', minutes: 8, hypoxic: true,
    patient: { age: 71, sex: 'M', why: 'Ward patient on a morphine pump. Found blue.' },
    setup(s) { t0(s); s.leadsOn = true; s._rhythm('asys'); s.V = 0.5; },
    clue() { return 'Morphine pump running. Breathing stopped first: low oxygen.'; },
    hint(s) { return s.code ? arrestHint(s) : !s.did('causes') ? { t: 'Pulse is back. Now ask why it stopped.', want: 'act:causes' } : FIN('Pulse is back. Finish.'); },
    grade(s) {
      const two = s.reads.length && s.log.some(e => e.a === 'lead' && e.t >= s.reads[0].t - 30 && e.ok), cz = s.did('causes');
      return [
        G.start(s, 15), G.noShock(s, 20, 'a flat line'),
        item('Flat line checked in a second lead', 5, two ? 5 : 0, two ? 'Flat in two leads: real asystole, not a loose wire.' : 'A flat line can be a wire off. Look in another lead before believing it.'),
        G.epiEarly(s, 15), G.breaths(s, 10), G.ccf(s, 15), G.checks(s, 5),
        item('Looked for a cause to reverse', 10, cz ? 10 : 0, cz ? 'Low oxygen from the morphine: the breaths were the treatment. Stop the pump as well.' : 'A flat line has a cause. Run through the reversible ones while compressing.'),
        G.rosc(s, 5),
      ];
    } },

  { id: 'pea', name: 'PEA', line: 'A rhythm on the screen. No pulse.', task: 'Gone quiet. The monitor looks fine.', minutes: 8, variants: ['bleed', 'tension'],
    patient: { age: 45, sex: 'M', why: 'Crushed by a forklift an hour ago. Gone quiet.' },
    setup(s) { t0(s); Object.assign(s.dev, { mode: 'monitor', lead: 'II' }); s.leadsOn = true; s._rhythm('pea', { rate: s.variant === 'bleed' ? 118 : 126 }); s.V = 0.6; s.cause = s.variant === 'bleed' ? 'fluid' : 'decomp'; },
    clue(s) { return s.variant === 'bleed' ? 'Belly tight and swelling. Neck veins flat.' : 'Left chest not moving. Neck veins bulging.'; },
    rosc(s) { return s.treatedAt != null && s.goodCpr - s.gcT >= 45; },
    hint(s) { return s.code ? arrestHint(s) : !s.did('causes') ? { t: 'Pulse is back. Now ask why it stopped.', want: 'act:causes' } : FIN('Pulse is back. Finish.'); },
    grade(s) {
      const bl = s.variant === 'bleed', p = s.log.find(e => e.a === 'pulseR'), cz = s.did('causes'), tr = s.treatedAt != null, wrong = s.wrongTreat.length, back = s.roscAt != null;
      return [
        item('Pulse checked: not fooled by the monitor', 10, p ? (p.t <= 60 ? 10 : 5) : 0, p ? `Pulse felt for at ${sec(p.t)}. A tidy rhythm proves nothing.` : 'The trace looked fine and nobody felt for a pulse.'),
        G.start(s, 10), G.noShock(s, 20, 'an organised rhythm'), G.epiEarly(s, 10), G.ccf(s, 10),
        item('Looked for a cause to reverse', 10, cz ? 10 : 0, cz ? (bl ? 'Tight belly, flat veins: bleeding.' : 'Silent side, full veins: trapped air.') : 'PEA nearly always has a cause. Look for it while compressing.'),
        item(bl ? 'Fluid given for the bleeding' : 'Chest decompressed', 20, tr ? 20 : 0, tr ? `Treated at ${mmss(s.treatedAt)}.${back ? ' The pulse came back after that.' : ''}${bl ? ' Fluid buys time: he needs blood and the bleeding stopped.' : ''}` : 'CPR and epinephrine cannot fix this alone. Treat the cause.', true),
        item('No wrong treatment', 5, wrong ? 0 : 5, wrong ? 'A treatment was given that did not match the findings.' : 'Only the matching treatment was given.'),
        G.rosc(s, 5),
      ];
    } },

  { id: 'tachy', name: 'Fast heart, with a pulse', line: 'Stable or not decides the treatment.', task: 'Racing heart. Decide and treat.', minutes: 6, variants: ['svt', 'vt', 'stable'],
    patient: { age: 52, sex: 'F', why: 'Sudden racing heart.' },
    setup(s) {
      t0(s); const v = s.variant; s.rr = 22;
      s._rhythm(v === 'vt' ? 'vt' : 'svt', v === 'stable' ? { rate: 178, sbp: 118, dbp: 74 } : null);
      s.pt.why = v === 'stable' ? 'Racing heart for an hour. No pain.' : 'Racing heart, now chest pain and faint.';
    },
    say(s) { return s.rhy.id !== 'svt' && s.rhy.id !== 'vt' ? 'Awake. "That feels better."' : s.variant === 'stable' ? 'Alert. "My heart is racing." No pain.' : 'Awake but grey and sweaty. Chest pain.'; },
    tick(s) { if (s.variant === 'vt' && s.rhy.id === 'vt' && s.t > 250 && !s.fx.crash) { s.fx.crash = s.t; s._rhythm('pvt'); s.V = 0.8; s.need = s.eff + 1; } },
    clue() { return 'A fast rhythm that stopped pumping.'; },
    notes(s) { return s.variant === 'vt' ? ALARM(s, 'vf', 'It reads the wire, not the patient: she was awake with a pulse, so SYNC stayed on.') : []; },
    hint(s) {
      if (s.code) return arrestHint(s);
      if (s.busy) return PULSING();
      const d = s.dev, id = s.rhy.id, fast = id === 'svt' || id === 'vt', she = 'she', live = d.charged || d.charging;
      if (!s.did('respond')) return { t: `Check how ${she} is.`, want: 'pt:respond' };
      if (!s.did('pulseR')) return { t: 'Check the pulse.', want: 'pt:pulse' };
      if (fast && s.variant === 'stable') {
        if (live) return { t: 'Stable: no shock. Disarm.', want: 'dev:disarm' };
        if (d.mode === 'off') return { t: 'Turn the monitor on.', want: 'mode:monitor' };
        if (!s.leadsOn && !s.padsOn) return { t: 'Attach the ECG electrodes.', want: 'pt:leads' };
        if (!s.srcOk) return s.leadsOn ? { t: 'Select lead II.', want: 'dev:lead', val: 'II' } : { t: 'Select PADS as the lead.', want: 'dev:lead', val: 'pads' };
        if (!s.did('vagal')) return { t: 'Stable and narrow. Try a vagal manoeuvre.', want: 'team:vagal' };
        if (s.drugFx.some(f => !f.done)) return HOLD('Watch the rhythm.');
        if (!s.aden.length) return { t: 'No change. Adenosine 6 mg, fast.', want: 'drug:aden6' };
        return { t: 'Still fast. Adenosine 12 mg.', want: 'drug:aden12' };
      }
      if (fast) {
        if (d.mode !== 'defib') return { t: 'Weak pulse, chest pain. Manual defib on.', want: 'mode:defib' };
        if (!s.padsOn) return { t: 'Stick the pads on.', want: 'pt:pads' };
        if (!s.srcOk) return { t: 'Select PADS as the lead.', want: 'dev:lead', val: 'pads' };
        if (d.pending) return HOLD('Holding. It fires on an R wave.');
        if (!d.sync) return { t: 'Low pressure: cardiovert. Turn SYNC on.', want: 'dev:sync' };
        // the energy line stays until the dial reads the taught value; a charge already made inside the accepted range is left alone
        const E = NUM.cvGuideJ[id], R = id === 'svt' ? NUM.cvNarrowJ : NUM.cvWideJ, ok = live ? d.energy >= R[0] && d.energy <= R[1] : d.energy === E || (d.energy >= R[0] && d.energy < E);
        if (!ok) return { t: `${id === 'svt' ? 'Narrow and regular' : 'Wide and regular'}: energy ${E} J.`, want: 'dev:energy', val: E };
        if (s.conscious && !s.sedated) return { t: 'She is awake. Give sedation.', want: 'drug:sed' };
        if (!live) return { t: `Charge to ${d.energy} J.`, want: 'dev:charge' };
        if (d.charging) return HOLD('Charging.');
        if (!s.handsOff) return { t: 'Charged. Everyone clear.', want: 'team:clear' };
        return { t: 'Shock. It waits for an R wave.', want: 'dev:shock' };
      }
      if (live) return { t: 'Rhythm is fixed. Disarm.', want: 'dev:disarm' };
      const chg = s.convertedAt != null ? s.convertedAt : s.roscKnownAt;
      if (chg != null && s.known.pulseT < chg) return { t: 'The rhythm changed. Check the pulse.', want: 'pt:pulse' };
      return FIN('Steady rhythm, good pulse. Finish.');
    },
    grade(s) {
      const v = s.variant, sh = s.shocks, id = s.rhy.id, steady = !s.pulseless && id !== 'svt' && id !== 'vt', chg = s.convertedAt != null ? s.convertedAt : s.roscKnownAt, conv = steady && chg != null, re = conv && s.known.pulseT >= chg, a = s.aden;
      const back = (pts, lost) => item('Rhythm back to normal', pts, conv ? pts : 0, conv ? `Steady rhythm at ${mmss(chg)}.` : lost);
      const first = a[0], order = a.length >= 2 && a[0].mg === 6 && a[1].mg === 12, six2 = a.length >= 2 && a[0].mg === 6 && a[1].mg === 6, byDrug = conv && s.convertedAt != null && !sh.some(x => x.t <= s.convertedAt);
      const aden = pts => item('Adenosine 6 mg, then 12 mg', pts, order ? pts : first && first.mg === 12 ? pts * 2 / 3 : six2 && byDrug ? pts * 2 / 3 : first ? pts / 3 : 0,
        order ? (byDrug ? '6 mg did nothing, 12 mg broke it. Always a fast push and flush.' : '6 mg, then 12 mg, each as a fast push and flush.') : first && first.mg === 12 ? 'Started at 12 mg. The first dose is 6 mg, then 12 mg.' : six2 && byDrug ? 'Two 6 mg doses broke it. The second dose is usually 12 mg.' : first ? 'Only 6 mg was given and the rhythm held. The next dose is 12 mg.' : 'Not given. 6 mg fast push, then 12 mg if it holds.');
      if (v === 'stable') {
        const vg = s.log.find(e => e.a === 'vagal'), vFirst = vg && (!first || vg.t <= first.t) && (!sh.length || vg.t <= sh[0].t);
        return [
          G.checked(s, 10),
          item('Vagal manoeuvre tried first', 20, vFirst ? 20 : vg ? 10 : 0, vFirst ? 'The free, safe step came first.' : 'For a stable narrow regular rhythm, try a vagal manoeuvre before any drug.'),
          aden(30),
          item('No shock for a stable patient', 25, s.crit.unsync ? 0 : sh.length ? 13 : 25, s.crit.unsync ? 'An unsynchronized shock on a beating heart can cause VF.' : sh.length ? 'She was shocked while stable. Electricity is for the unstable patient.' : 'Good pressure, awake, no pain: no shock needed.', true),
          back(15, 'Still fast at the end.'),
        ];
      }
      // A regular narrow rhythm broken by adenosine with no shock needed: an accepted first move when it does not hold up the shock.
      if (v === 'svt' && !sh.length && byDrug && !s.fx.crash) {
        const dt = s.convertedAt - s.fx.t0;
        return [
          G.checked(s, 10), aden(25),
          item('Converted without holding up a shock', 25, dt <= 120 ? 25 : dt <= 240 ? 13 : 0, dt <= 120 ? `Adenosine broke it in ${sec(dt)}. Accepted for a regular narrow rhythm; the shock stays ready.` : `It took ${sec(dt)}. When she is this unwell, do not let a drug hold up the shock.`),
          back(25, 'Not converted by the end.'),
          item('Pulse checked after the rhythm changed', 15, re ? 15 : 0, re ? 'A new rhythm, and a pulse to go with it.' : 'When the rhythm changes, feel for the pulse that should come with it.'),
        ];
      }
      const allSync = sh.length ? sh.every(x => x.sync || x.cls === 'shock') && !s.crit.unsync : false, cv = sh.filter(x => x.sync), f = cv[0], sedBefore = f && s.log.some(e => e.a === 'drug' && e.k === 'sed' && e.t < f.t);
      const rng2 = v === 'svt' ? NUM.cvNarrowJ : NUM.cvWideJ, eOk = cv.length && cv.every(x => x.E >= rng2[0] && x.E <= rng2[1]), eNear = cv.length && cv.every(x => x.E >= 50 && x.E <= 200);
      return [
        G.checked(s, 10),
        item('SYNC on for the shock', 20, allSync ? 20 : 0, s.crit.unsync ? 'Unsynchronized shock on a beating heart: it fell on the T wave and caused VF.' : cv.length ? 'Each shock with a pulse rode an R wave. Check SYNC again before any second shock.' : sh.length ? 'The only shocks came after the pulse was lost, and those are given with SYNC off.' : 'Unstable with a pulse needs a synchronized shock.', true),
        item(v === 'svt' ? 'Energy 50 to 100 J for narrow regular' : 'Energy 100 J or more for wide regular', 15, eOk ? 15 : eNear ? 8 : 0, cv.length ? `Cardioverted at ${cv.map(x => x.E).join(', ')} J. ${v === 'svt' ? 'Narrow regular: 50 to 100 J.' : 'Wide regular: 100 J first.'} Follow local protocol.` : 'No synchronized shock was given.'),
        item('Sedation before the shock', 15, sedBefore ? 15 : 0, sedBefore ? 'Sedated first. A shock while awake is remembered.' : f ? 'She was awake for the shock. Sedate first unless it would delay a crashing patient.' : 'No synchronized shock was given.'),
        G.clear(s, 15),
        back(15, 'Not converted by the end.'),
        item('Pulse checked after the shock', 10, re ? 10 : 0, re ? 'A new rhythm, and a pulse to go with it.' : 'After any shock, feel for the pulse that should come with the new rhythm.'),
      ];
    } },

  { id: 'brady', name: 'Slow heart', line: 'Atropine, then pace to capture.', task: 'Slow pulse, low pressure. Treat it.', minutes: 7, variants: ['block', 'sinus'],
    patient: { age: 78, sex: 'M', why: 'Dizzy and grey. Nearly fainted twice.' },
    setup(s) { t0(s); s.rr = 18; s._rhythm(s.variant === 'block' ? 'chb' : 'brady'); },
    say(s) { return s.capture || s.rhy.rate >= 50 ? 'More awake. Colour is coming back.' : 'Drowsy and confused. Cold, clammy skin.'; },
    tick(s) { if (s.rhy.id === 'chb' && !s.capture && s.t > 340 && !s.fx.crash) { s.fx.crash = s.t; s._rhythm('asys'); s.V = 0.5; } },
    clue() { return 'The heart slowed until it stopped.'; },
    felt(s) { return s.capture && s.known.pulseT >= s.captureAt && !!s.known.pulse; },
    // pacing that looks right on the screen but was never checked at the pulse cannot score above a C
    cap(s) { return s.variant === 'block' && s.capture && !this.felt(s) ? 'Capped at C: capture was never confirmed with a pulse.' : null; },
    notes(s) { return s.log.some(e => e.a === 'pace' && e.k === 'on') ? ['Feel for the paced pulse at the groin, away from the twitching chest muscle, or watch the pulse wave on the screen.'] : []; },
    hint(s) {
      if (s.code) return arrestHint(s);
      if (s.busy) return PULSING();
      const d = s.dev, P = s.pacer, slow = !s.capture && s.rhy.rate < 50;
      if (!s.did('respond')) return { t: 'Check how he is.', want: 'pt:respond' };
      if (!s.did('pulseR')) return { t: 'Check the pulse.', want: 'pt:pulse' };
      if (d.mode === 'off') return { t: 'Turn the monitor on.', want: 'mode:monitor' };
      if (d.charged || d.charging) return { t: 'Nothing to shock. Disarm.', want: 'dev:disarm' };
      if (!s.padsOn) return { t: 'Stick the pads on.', want: 'pt:pads' };
      if (!s.srcOk) return { t: 'Select PADS as the lead.', want: 'dev:lead', val: 'pads' };
      if (slow) {
        if (s.drugFx.some(f => !f.done)) return HOLD('Give the drug a moment.');
        if (!s.atroMg && d.mode !== 'pacer') return { t: 'Slow, low pressure. Atropine 1 mg.', want: 'drug:atro1' };   // a learner who goes straight to the pacer is not sent back
        if (d.mode !== 'pacer') return { t: 'No change. Switch to PACER.', want: 'mode:pacer' };
        if (P.rate < NUM.paceRate[0] || P.rate > NUM.paceRate[1]) return { t: 'Set the rate to 70.', want: 'pace:rate', val: 70 };
        if (!P.on) return { t: 'Start pacing.', want: 'pace:start' };
        return { t: 'Raise the current until every spike captures.', want: 'pace:ma', val: s.thr };
      }
      if (s.capture) {
        if (s.known.pulseT < s.captureAt) return { t: `Capture at ${P.ma} mA. Check the pulse.`, want: 'pt:pulse' };
        if (P.ma < s.thr + NUM.paceMarginMa[0] || P.ma > s.thr + NUM.paceMarginMa[1]) return { t: `Pulse matches. Set ${s.thr + 5} mA for a margin.`, want: 'pace:ma', val: s.thr + 5 };
        if (!s.sedated) return { t: 'Pacing hurts. Give pain relief.', want: 'drug:sed' };
        if (s.sbp < 90) return WAIT('Watch the pressure come up.');
        return FIN('Paced, pulse felt, pressure up. Finish.');
      }
      const chg = s.convertedAt != null ? s.convertedAt : s.roscKnownAt;
      if (chg != null && s.known.pulseT < chg) return { t: `Rate ${Math.round(s.rhy.rate)}. Check the pulse.`, want: 'pt:pulse' };
      if (s.sbp < 90) return WAIT('Watch the pressure come up.');
      return FIN('Rate and pressure are back. Finish.');
    },
    grade(s) {
      const P = s.pacer, at = s.log.find(e => e.a === 'drug' && (e.k === 'atro1' || e.k === 'atro05')), paceOn = s.log.find(e => e.a === 'pace' && e.k === 'on' && e.ok), d1 = at && at.k === 'atro1';
      const tooMuch = s.atroMg > NUM.atropineMaxMg, ok = s.sbp >= 90 && s.hrTrue >= 50 && !s.pulseless, cap = s.capture, felt = this.felt(s), end = `Ended at ${Math.round(s.hrTrue)} a minute, pressure ${Math.round(s.sbp)}.`;
      if (s.variant === 'sinus') {
        const re = (s.convertedAt != null && (s.known.pulseT >= s.convertedAt || s.known.respT >= s.convertedAt)) || felt, other = cap ? 'Pacing' : s.rx.some(x => x.id === 'epiinf') ? 'The drip' : 'Something else', early = paceOn && (!at || paceOn.t < at.t);
        return [
          G.checked(s, 15),
          // the first drug. Skipping it is only critical when the patient was left slow: a safe recovery by pacing or a drip keeps half
          item('Atropine 1 mg given', 35, !at ? (ok ? 18 : 0) : d1 ? 35 : 25, !at ? (ok ? `Not given. ${other} brought the rate up, but atropine 1 mg is the quick first step.` : 'Not given. Atropine 1 mg is the first drug for a slow heart with low pressure.') : d1 ? '1 mg, repeated every 3 to 5 minutes if needed, 3 mg at most.' : '0.5 mg was given. 1 mg is the current common dose: follow local protocol.', !ok),
          item('No more than 3 mg in total', 10, tooMuch ? 0 : 10, `${s.atroMg} mg given in all. The ceiling is 3 mg.`),
          item('Drug tried before electricity', 10, early ? 0 : 10, early ? 'Pacing was started before any drug. This slow sinus rhythm answers to atropine.' : paceOn ? 'The drug came first, pacing after.' : 'No pacing was needed. Pads on early is still good readiness.'),
          item('Rate and pressure recovered', 20, ok ? 20 : 0, end, true),
          item('Checked again after the rate came up', 10, re ? 10 : 0, re ? 'A better number on the screen, and a better patient.' : 'When the rate comes up, feel the pulse and speak to the patient again.'),
        ];
      }
      const m = P.ma - s.thr, rateOk = P.rate >= NUM.paceRate[0] && P.rate <= NUM.paceRate[1], sed = s.did('drug', 0, 'sed');
      return [
        G.checked(s, 10),
        // either order is taught for complete block: atropine then pacing, or straight to pacing
        item('Atropine tried, or straight to pacing', 15, tooMuch ? 0 : paceOn ? 15 : at ? (d1 ? 15 : 10) : 0,
          tooMuch ? 'More than 3 mg of atropine in total is too much.' : !at && paceOn ? 'Paced without waiting for atropine. Many courses teach that for complete block: follow local protocol.' : at && paceOn && paceOn.t < at.t ? 'Pacing came first and atropine after. Either order is taught for complete block.'
            : at && paceOn ? `Atropine ${d1 ? '1' : '0.5'} mg did nothing for this block, so pacing came next.${d1 ? '' : ' 1 mg is the common dose.'}` : at ? 'Atropine was given, but it rarely works in complete block. Pacing was the next step.' : 'Neither atropine nor pacing was started.'),
        item('Pacer rate 60 to 80', 10, paceOn && rateOk ? 10 : 0, paceOn ? `Pacer rate ${P.rate} a minute.` : 'The pacer was never started.'),
        item('Current raised to capture', 20, cap ? 20 : 0, cap ? `Every spike followed by a wide beat from ${s.thr} mA.` : P.on ? `Stopped at ${P.ma} mA with spikes but no beats. Keep raising it.` : 'No capture. Drugs did not fix this block: pacing was the answer.', true),
        item('Capture confirmed with a pulse check', 15, felt ? 15 : 0, felt ? 'A pulse at the pacer rate: the beats on screen are real.' : cap ? 'Grade capped at C. Wide beats can fool the eye: feel for a pulse at the pacer rate.' : 'No capture, so nothing to confirm.'),
        item('Small margin above threshold', 15, cap && m >= NUM.paceMarginMa[0] && m <= NUM.paceMarginMa[1] ? 15 : cap ? 7 : 0, cap ? `Captured at ${s.thr} mA, left at ${P.ma} mA. Leave about 10% above: follow local protocol.` : 'No capture, so no margin.'),
        item('Pain relief for a paced patient', 5, sed ? 5 : 0, sed ? 'Skin and muscle pacing hurts. Sedation given.' : 'Each paced beat hurts an awake patient. Give pain relief or sedation.'),
        item('Blood pressure recovered', 10, ok ? 10 : 0, end),
      ];
    } },

  { id: 'after', name: 'After the shock', line: 'A rhythm is not a pulse. Keep compressing.', task: 'Code running. You have the defibrillator.', minutes: 9,
    patient: { age: 61, sex: 'M', why: 'Collapsed in VF. One shock given. CPR is running.' },
    setup(s) {
      t0(s); s.dev.mode = 'defib'; s.padsOn = true; s._rhythm('vf'); s.V = 0.7; s.need = 1; s.agonal = false;
      s.cpr = true; s.vent = true; s.help = true; s.recog = { resp: true, pulse: true }; s.everCpr = true; s.arr.cpr = true; s.firstCprT = 0; s.cyc = { n: 1, t: 108, read: null }; s.codeShocks = 1; s.lastCls = 'shock'; s.fx.pre = 1;
      s.events.push({ t: 0, text: 'Before you arrived: 1 shock, CPR running' });
    },
    tick(s) {
      if (s.fx.refib == null && s.roscAt != null && ((s.roscKnownAt != null && s.t - s.roscKnownAt > 20) || s.t - s.roscAt > 200)) { s.fx.refib = s.t; s.fx.rosc1 = s.roscKnownAt; s._rhythm('vf'); s.V = 0.8; s.need = s.eff + 1; s.roscKnownAt = null; }
    },
    clue() { return 'Heart attack this morning. VF from an irritable heart.'; },
    // once the pulse is back the line says to stay, in Practice and in Test, and it stays up so that it gives nothing away later
    now(s) { return s.roscKnownAt != null || s.fx.rosc1 != null ? 'Stay with him. Watch the monitor.' : null; },
    hint(s) {
      if (s.code) return arrestHint(s);
      if (s.busy) return PULSING();
      if (s.fx.refib == null) return WAIT('Stay with him. Watch the monitor.');
      return FIN('Pulse back again. Finish.');
    },
    grade(s, why) {
      const sh = s.shocks, f = sh[0], rf = s.fx.refib, read1 = f && s.reads.find(r => r.t > f.t), early = f ? s.stops.filter(x => x.t > f.t && (!read1 || x.t < read1.t)).length : 0;
      const full = f && read1 && !early && read1.cycT >= NUM.readFromSec, k1 = s.fx.rosc1 != null ? s.fx.rosc1 : rf == null ? s.roscKnownAt : null, atCheck = k1 != null && read1 && k1 > read1.t && k1 - read1.t < 30;
      const s2 = rf != null ? sh.find(x => x.t > rf) : null, d2 = s2 ? s2.t - rf : null;
      const out = [
        item('Shock given at the rhythm check', 10, f ? (f.t <= 45 ? 10 : f.t <= 90 ? 5 : 0) : 0, f ? `Shock at ${sec(f.t)}: VF at the 2-minute check.` : 'The check showed VF and no shock was given.'),
        G.clear(s, 15), G.resume(s, 15, why),
        item('Full 2 minutes of compressions before looking', 20, full ? 20 : f && read1 && early <= 1 && read1.cycT >= 60 ? 10 : 0, !f ? 'No shock was given.' : full ? 'A rhythm appeared on screen and compressions carried on to the 2-minute mark.' : read1 ? 'Compressions stopped early to look. A stunned heart needs the full 2 minutes.' : 'There was no 2-minute rhythm check after the shock.'),
        item('Pulse checked at the 2-minute rhythm check', 10, atCheck ? 10 : k1 != null ? 4 : 0, atCheck ? 'Organised rhythm at the check, then a pulse check.' : k1 != null ? 'The pulse was found, but not at a planned rhythm check.' : 'An organised rhythm at the check calls for a pulse check.'),
        item('VF spotted again and shocked inside 60 s', 20, s2 ? (d2 <= 60 ? 20 : d2 <= 120 ? 10 : 0) : 0, rf == null ? 'The case ended before a pulse was confirmed.' : s2 ? `VF came back at ${mmss(rf)}. Shocked ${sec(d2)} later.` : `VF came back at ${mmss(rf)} and was not shocked.`, true),
        G.ccf(s, 10),
      ];
      // The pulse was confirmed and the case ended before VF returned: the second arrest never happened, so it is not marked.
      return rf == null && k1 != null ? out.filter(i => !/^VF spotted again/.test(i.label)) : out;
    } },

  { id: 'monitor', name: 'Alarm on the monitor', line: 'Wild trace. Patient or wires?', task: 'Monitor alarm in recovery. Sort it out.', minutes: 6, variants: ['shiver', 'loose', 'real'],
    patient: { age: 67, sex: 'F', why: 'Hip surgery this morning. Monitor is alarming.' },
    setup(s) {
      t0(s); s.dev.mode = 'monitor'; s.dev.lead = 'pads'; s.leadsOn = true;
      if (s.variant === 'real') { s._rhythm('vf'); s.V = 0.9; s.need = 1; } else { s._rhythm('nsr', { rate: 84 }); s.art = s.variant; }
    },
    say(s) { return s.variant === 'shiver' ? 'Awake. Teeth chattering. "So cold."' : 'Awake, reading. "What is that noise?"'; },
    clue() { return 'Big operation today. Heart under strain.'; },
    notes(s) {
      const v = s.variant;
      return v === 'real' ? ALARM(s, 'vf', 'This time the patient matched it: no response and no pulse.')
        : ALARM(s, 'art', v === 'shiver' ? 'It was reading shivering muscle, not the heart: she was awake with a strong pulse.' : 'It was reading a loose wire, not the heart: she was awake with a strong pulse.');
    },
    // the patient first, then the screen, then the wires
    hint(s) {
      const d = s.dev;
      if (s.code) return arrestHint(s);
      if (s.busy) return PULSING();
      if (s.variant === 'real' || s.crit.unsync) return FIN('Pulse is back. Finish.');
      if (!s.did('respond')) return { t: 'Alarm. Look at the patient first.', want: 'pt:respond' };
      if (d.charged || d.charging) return { t: 'Awake and talking. Disarm.', want: 'dev:disarm' };
      if (d.mode === 'off') return { t: 'Turn the monitor on.', want: 'mode:monitor' };
      if (!s.did('lead', 0, 'II') && !(s.srcOk && d.lead === 'pads')) {   // no trace has been looked at yet
        if (!s.leadsOn) return { t: 'Put the ECG electrodes back on.', want: 'pt:leads' };
        return { t: d.lead === 'pads' ? 'Dashed line: no pads on. Select lead II.' : `Lead ${d.lead}. Press again for lead II.`, want: 'dev:lead', val: 'II' };
      }
      if (!s.did('pulseR')) return { t: 'Awake. Check the pulse.', want: 'pt:pulse' };
      if (s.art) return { t: !s.leadsOn ? 'Put the ECG electrodes back on.' : s.art === 'shiver' ? 'Shivering, not VF. Re-site the electrodes.' : 'A loose electrode. Stick it back on.', want: 'pt:leads' };
      return FIN('Clean, steady rhythm. Finish.');
    },
    grade(s, why) {
      const sh = s.shocks, viaII = s.did('lead', 0, 'II'), shown = s.srcOk && s.dev.mode !== 'off', lead = viaII || shown, chg = s.log.find(e => e.a === 'charge' && e.ok), look = s.log.find(e => e.a === 'respond' || e.a === 'pulse');
      const leadNote = viaII ? 'The pads lead had no pads on, so it showed a dashed line. Lead II had the trace.' : shown ? (s.dev.lead === 'pads' ? 'Pads went on, so the pads lead showed the trace.' : `Lead ${s.dev.lead} showed the trace.`) : 'The screen was left on a dashed line: pads lead with no pads on. Lead II had the trace.';
      if (s.variant === 'real') {
        const f = sh[0], lookFirst = look && (!f || look.t < f.t);
        return [
          item('A lead that shows the rhythm', 10, lead ? 10 : 0, leadNote),
          item('Patient checked: no response, no pulse', 15, lookFirst ? 15 : 0, lookFirst ? 'The patient matched the screen: real VF.' : 'Even real VF is confirmed on the patient first. It takes seconds.'),
          G.first(s, 20, 120, true), G.energy(s, 10), G.clear(s, 15), G.resume(s, 10, why), G.ccf(s, 10), G.rosc(s, 10),
        ];
      }
      const lookFirst = look && (!chg || look.t < chg.t), p = s.did('pulseR'), sv = s.variant === 'shiver', sideStep = s.art === 'loose' && shown && !s.artNow;
      return [
        item('A lead that shows the rhythm', 15, lead ? 15 : 0, leadNote),
        item('Patient checked before the defibrillator', 25, lookFirst ? 25 : 0, lookFirst ? `Awake and talking: whatever the screen says, ${sv ? 'it is not VF' : 'her heart has not stopped'}.` : look ? 'The defibrillator was charged before anyone looked at her. Look and speak first.' : 'Treat the patient, not the monitor. Look and speak before you charge.', true),
        item('Pulse felt', 15, p ? 15 : 0, p ? 'A strong pulse while the screen looks like chaos.' : 'A pulse check settles it in seconds.'),
        item('No charge and no shock for artefact', 25, sh.length ? 0 : chg ? 13 : 25, sh.length ? 'An awake patient was shocked for a wiring problem.' : chg ? 'The defibrillator was charged for artefact, then stood down.' : 'The defibrillator stayed quiet.', true),
        item('Trace cleaned up', 20, !s.art ? 20 : sideStep ? 10 : 0, !s.art ? (sv ? 'Shivering muscle: electrodes moved onto bone and the patient warmed.' : 'A loose electrode, pressed back on.') : sideStep ? `Lead ${s.dev.lead} gave a clean trace, but the loose electrode was left. Press it back on.` : s.artNow ? 'The wild trace was still on the screen at the end. The next alarm will be ignored.' : 'The cause of the alarm was never found or fixed.'),
      ];
    } },
];
