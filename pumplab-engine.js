// Pump Lab engine: a generic single-channel volumetric infusion pump, the line from bag to vein,
// bedside scenarios, the guide and the grading. Teaching model only; not a replica of any device.
// No DOM access. Units: volume mL, flow mL/hr, time s, weight kg.

export const fmt = x => String(+(+x).toFixed(x < 1 ? 3 : 1));            // 125, 83.3, 0.05
const big = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');       // 25,000

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------------------------------------------------------------- the one table of clinical numbers
// Every drug, concentration, dose, rate and limit used anywhere in Pump Lab is in this table.
// NOT CLINICALLY REVIEWED. These are common classroom examples, not a protocol and not a drug reference.
// Orders are "the order for this exercise". Real limits, concentrations and checks come from your facility's policy.
export const RX = {
  lib: {                       // the pump's drug library. softMax is a soft upper rate limit in mL/hr for the bag used here.
    ns: { name: 'Sodium chloride 0.9%', tag: 'NS 0.9%', softMax: 500 },
    lr: { name: "Lactated Ringer's", tag: 'LR', softMax: 500 },
    cefazolin: { name: 'Cefazolin', tag: 'Cefazolin', softMax: 300, cls: 'cephalosporin' },
    piptazo: { name: 'Piperacillin-tazobactam', tag: 'Pip-tazo', softMax: 300, cls: 'penicillin' },
    kcl: { name: 'Potassium chloride', tag: 'KCl rider', softMax: 100, high: true },                    // 10 mEq/hr with the 10 mEq in 100 mL bag
    heparin: { name: 'Heparin', tag: 'Heparin', softMax: 25, high: true, dose: { unit: 'units/kg/hr', amt: 'units', k: 1, perMin: false, softMax: 25 } },
    norepi: { name: 'Norepinephrine', tag: 'Norepinephrine', softMax: 60, high: true, dose: { unit: 'mcg/kg/min', amt: 'mg', k: 1000, perMin: true, softMax: 0.3 } },
    insulin: { name: 'Insulin regular', tag: 'Insulin', softMax: 20, high: true },
  },
  orders: {                    // what each scenario's order asks for
    first: { ns8: { lib: 'ns', vol: 1000, hours: 8 }, lr10: { lib: 'lr', vol: 1000, hours: 10 }, lr12: { lib: 'lr', vol: 1000, hours: 12 } },
    piggy: {
      cefazolin: { lib: 'cefazolin', amt: '2 g', vol: 100, min: 30, pri: { lib: 'ns', rate: 100 } },
      piptazo: { lib: 'piptazo', amt: '3.375 g', vol: 50, min: 30, pri: { lib: 'ns', rate: 75 } },   // saline, not lactated Ringer's: generic labelling lists LR as incompatible with this drug
      kcl: { lib: 'kcl', amt: '10 mEq', vol: 100, min: 60, pri: { lib: 'ns', rate: 100 } },
    },
    dose: {
      norepi: { lib: 'norepi', amt: 4, vol: 250, dose: 0.05 },
      heparin: { lib: 'heparin', amt: 25000, vol: 250, dose: 18 },
      mismatch: { lib: 'norepi', amt: 4, vol: 250, dose: 0.05, labelAmt: 8 },
    },
    occl: { lib: 'lr', rate: 100 },
    air: { lib: 'ns', rate: 125 },
    bag: { upstream: { lib: 'ns', rate: 125 }, nextbag: { lib: 'ns', rate: 125, vol: 1000 }, stop: { lib: 'ns', vol: 500, hours: 1 } },
    titrate: { heparin: { lib: 'heparin', amt: 25000, vol: 250, from: 1200, to: 1350, unit: 'units/hr' }, insulin: { lib: 'insulin', amt: 100, vol: 100, from: 4, to: 6.5, unit: 'units/hr' } },
    stop: { wrongpt: { lib: 'ns', vol: 1000, hours: 8 }, allergy: { lib: 'piptazo', amt: '3.375 g', vol: 50, min: 30, pri: { lib: 'ns', rate: 75 } }, infil: { lib: 'lr', rate: 125 } },
  },
  weights: [64, 72, 80, 88],   // kg; the seed picks one
  kvo: 1,                      // keep-vein-open rate after the VTBI is given, mL/hr
};
// How the pump and the line behave. Not clinical values.
export const PUMP = { rateMax: 999, vtbiMax: 9999, dropFactor: 20, upDelay: 4, occMl: 0.35, occMin: 4, airDelay: 1.5, lowChamber: 5, freeRate: 900, freeEnd: 60, primeMl: 20, silence: 120 };
// How the score sheet judges a wrong rate, a short VTBI and a piggyback that ran outside its program. Not clinical values.
export const GRADE = { slipHigh: 5, slipT: 30, slipMl: 5, wrongMl: 50, vtbiLo: 0.9, stray: 0.1, priAtSec: 5 };
const RANGE = { rate: [0.1, 999], vtbi: [0.1, 9999], w: [0.5, 300], amt: [0.01, 99999], vol: [1, 9999], dose: [0.001, 999] };
const DECIMALS = { rate: 1, vtbi: 1, w: 1, amt: 2, vol: 0, dose: 3 };
const ALARMS = {
  door: { text: 'DOOR OPEN', pri: 'high', stop: true }, up: { text: 'UPSTREAM OCCLUSION', pri: 'high', stop: true }, down: { text: 'DOWNSTREAM OCCLUSION', pri: 'high', stop: true },
  air: { text: 'AIR IN LINE', pri: 'high', stop: true }, complete: { text: 'INFUSION COMPLETE: KVO', pri: 'med', stop: false },
};

// Page policy, kept here so it can be tested without a browser. A scripted run (auto-play) is never counted or saved,
// and a test attempt cannot be steered to a known variant or seed from the address bar.
export function casePolicy(o) {
  const scripted = !!o.scripted, pin = scripted || o.mode !== 'exam';
  return { variant: pin && o.v ? o.v : undefined, seed: pin && o.seed != null ? o.seed : null, track: !scripted, save: !scripted };
}
// The row the platform keeps for one finished case. There is no SpO2 in this module, so that column is empty.
export function attemptRow(sim, mode) {
  const r = sim.score();
  return { patient: 'pump:' + sim.id, mode: mode === 'exam' ? 'exam' : 'guided', comp: sim.variant || null, pct: r.pct, letter: r.letter, passed: r.pass, case_seconds: Math.min(100000, r.seconds), min_spo2: null, items: r.items };
}

// ---------------------------------------------------------------- arithmetic
export const rateFor = (ml, hours) => ml / hours;
// mL/hr for a weight-based dose. d = { w kg, amt (drug in the bag), vol mL, dose }.
export function doseRate(lib, d) {
  const D = RX.lib[lib] && RX.lib[lib].dose; if (!D || !d || !(d.w > 0 && d.amt > 0 && d.vol > 0 && d.dose > 0)) return null;
  return d.dose * d.w * (D.perMin ? 60 : 1) / (d.amt * D.k / d.vol);
}
// Is a keyed rate right? Fluids: within 0.5 mL/hr (83 or 83.3 for 83.33). High-alert drugs: to the pump's 0.1 mL/hr.
export const okRate = (v, exact, high) => v != null && exact != null && Math.abs(v - exact) <= (high ? 0.051 : Math.max(0.5, exact * 0.005));
// A VTBI is right when it is the bag volume or a little under it, so the pump stops before the bag runs dry.
export const vtbiOk = (v, bag) => v != null && bag > 0 && v <= bag + 1e-9 && v >= bag * GRADE.vtbiLo - 1e-9;
export const secondsLeft = (vtbi, rate) => (rate > 0 && vtbi > 0 ? vtbi / rate * 3600 : 0);
export const dropsPerMin = mlhr => mlhr * PUMP.dropFactor / 60;

// ---------------------------------------------------------------- bedside controls
// Things you tap straight on the drawing, and the ones that open a short list.
export const DIRECT = ['order', 'label', 'label2', 'band', 'roller', 'hang2', 'clamp2', 'drip2', 'door', 'load', 'slide', 'verify', 'finish'];
export const SPOTS = {
  bag: { label: 'Primary bag', acts: ['spike', 'lower', 'labelNext', 'swap'] },
  chamber: { label: 'Drip chamber and line', acts: ['drip', 'squeeze', 'prime'] },
  tube: { label: 'Line to the patient', acts: ['trace', 'unkink', 'aspirate', 'connect'] },
  site: { label: 'IV site and arm', acts: ['site', 'flush', 'arm', 'elevate', 'removeIV', 'resite'] },
};
export const CALLS = [
  { id: 'pharm', label: 'Pharmacy: label and order do not match' },
  { id: 'wrongpt', label: 'Charge nurse: wristband is not the patient on the order' },
  { id: 'allergy', label: 'Prescriber: patient is allergic to this drug' },
  { id: 'infil', label: 'Prescriber: the IV has infiltrated' },
  { id: 'clarify', label: 'Prescriber: read the order back' },
];
const WHO = { pharm: 'Pharmacy', wrongpt: 'Charge nurse', allergy: 'Prescriber', infil: 'Prescriber' };
const ACT_LABEL = {
  spike: 'Spike and hang the bag', labelNext: 'Check the next bag label', swap: 'Hang the next bag', drip: 'Look at the drip chamber', squeeze: 'Squeeze the chamber half full', prime: 'Prime the line to its end',
  hang2: 'Hang the piggyback: spike, connect, back-prime', drip2: 'Look at the piggyback chamber', trace: 'Trace the line, patient to pump', unkink: 'Straighten the line',
  aspirate: 'Draw air out at the port with a syringe', site: 'Look at and feel the site', flush: 'Flush the catheter with saline', arm: 'Straighten the arm', elevate: 'Raise the arm on a pillow',
  removeIV: 'Take the catheter out', resite: 'Start a new IV in the other arm',
};

const item = (label, pts, got, note, crit) => ({ label, pts, got: Math.max(0, Math.min(pts, Math.round(got))), note, crit: !!crit });
const newProg = () => ({ lib: null, rate: null, vtbi: null, vtbi0: null, inf: 0, dose: null, ovr: false });

export class PumpSim {
  constructor(id, opts) {
    opts = opts || {};
    const scn = typeof id === 'object' ? id : SCENARIOS.find(s => s.id === id);
    if (!scn) throw new Error('Unknown scenario: ' + id);
    this.scn = scn; this.id = scn.id; this.seed = (opts.seed == null ? 1 : opts.seed) >>> 0; this.rand = rng(this.seed);
    const pick = this.rand();
    this.variant = scn.variants ? (scn.variants.includes(opts.variant) ? opts.variant : scn.variants[Math.floor(pick * scn.variants.length)]) : null;
    this.exam = opts.mode === 'exam';            // a test: the second nurse and the phone give no answers away, and guessing with them costs points
    this.t = 0; this.over = null; this.log = []; this.attn = 0; this.say = '';
    this.kg = RX.weights[Math.floor(this.rand() * RX.weights.length)];
    this.pt = { name: '', mrn: '', kg: this.kg, allergy: 'None known', allergyCls: null };      // the wristband
    this.order = { name: '', mrn: '', lines: [] };                                             // the paper
    this.pri = { bag: null, spiked: false, chamber: 0, primed: false, roller: false, low: false };
    this.sec = null; this.spare = null; this.fixBag = null;
    this.line = { loaded: false, door: true, slide: false, conn: false, kink: false, kinkSeen: false, air: false };   // door: true = closed, slide/roller: true = open
    this.site = { state: 'ok', bent: false, occl: false, raised: false, central: false, seen: null };
    this.pump = { on: false, lock: false, chan: 'pri', libOpen: false, field: null, buf: '', pend: null, msg: '', msgT: -99, state: 'idle', run: null, alarm: null, silenceUntil: -1, note: '', noteT: -99, prog: { pri: newProg(), sec: newProg() } };
    this.flow = { pri: 0, sec: 0, pt: 0, free: 0, want: 0, src: null };
    this.tot = { pt: 0, free: 0, tissue: 0, floor: 0 };
    this.chk = { order: -1, label: -1, label2: -1, spare: -1, band: -1, drip: -1, drip2: -1, site: -1, trace: -1 };
    this.verSig = null;
    this.rec = { starts: [], alarms: [], soft: 0, override: 0, badRestart: 0, badAir: 0, flushBad: 0, pulled: false, ratio: { pri: [9, 0], sec: [9, 0] }, odT: 0, wrongT: 0, airT: null, airOut: null, airHow: null, aspOpen: false, secHi: false, secMl: [0, 0], secFromPri: 0, topUp: null, swapT: null, swapSafe: false, swapChecked: false, infilRemoved: false, infilLive: false, infilStart: 0, reported: null, flushT: null, discT: null, pharmT: null,
      began: { pri: false, sec: false }, wrong: { pri: { t: 0, ml: 0, ovr: false }, sec: { t: 0, ml: 0, ovr: false } }, verFail: 0, wrongCalls: 0 };
    this.truth = { pri: null, sec: null };       // what the order asks for; filled in by the scenario
    this.ev = null;                              // one scheduled happening: { t, run(sim), done }
    this._up = 0; this._press = 0; this._occ = 0; this._airT = 0; this._lowT = 0;
    scn.setup(this, this.variant);
    if (opts.setup) opts.setup(this);
    this._hyd();
  }

  // ---------------------------------------------------------------- small helpers
  _log(a, extra) { const e = Object.assign({ t: this.t, a }, extra); this.log.push(e); return e; }
  did(a, since) { return this.log.some(e => e.a === a && e.t >= (since || 0)); }
  last(a) { for (let i = this.log.length - 1; i >= 0; i--) if (this.log[i].a === a) return this.log[i]; return null; }
  _msg(text) { this.pump.msg = text; this.pump.msgT = this.t; return { ok: false, text }; }
  _end(reason) { if (!this.over) { this._hyd(); this.over = { reason, t: this.t }; } }
  get isRunning() { return this.pump.on && this.pump.state === 'running'; }
  get timeLeft() { return Math.max(0, this.scn.minutes * 60 - this.t); }
  // The one line a learner sees when the case opens. In a test it also says, once, that a tap is how an item gets checked.
  brief() { return this.scn.task + (this.exam ? ' Tap the order, a label or the wristband to check it.' : ''); }
  // A central line is not a bedside catheter: taking it out or re-siting it is not on offer.
  shows(a) { return !(this.site.central && (a === 'removeIV' || a === 'resite')); }
  live(chan) { const P = this.pump; return this.isRunning && (P.run === chan || (chan === 'pri' && P.run === 'kvo')); }
  // The rate a channel will deliver once any waiting change is confirmed.
  effRate(chan) { const P = this.pump; return P.pend && P.pend.kind === 'confirm' && P.chan === chan ? P.pend.rate : P.prog[chan].rate; }
  sig() { return ['pri', 'sec'].map(c => { const g = this.pump.prog[c], d = g.dose; return [g.lib, this.effRate(c), d ? [d.w, d.amt, d.vol, d.dose].join('/') : '-'].join('|'); }).join(' + '); }
  // Infusing into the vein, on this channel, with nothing in the way.
  running(chan) { return this.isRunning && this.pump.run === chan && !this.fault() && this.line.conn && this.site.state !== 'out'; }
  conflict(bag) {
    if (this.order.mrn !== this.pt.mrn) return 'pt';
    if (bag && bag.ok === false) return 'bag';
    if (bag && this.pt.allergyCls && RX.lib[bag.lib].cls === this.pt.allergyCls) return 'allergy';
    return null;
  }
  // Where the pump would draw from: the higher open bag wins.
  _src() { const p = this.pri, x = this.sec, priOk = !!p.bag && p.spiked && p.roller && p.bag.ml > 0.05, secOk = !!x && x.hung && x.clamp && x.bag.ml > 0.05; return secOk && (p.low || !priOk) ? 'sec' : priOk ? 'pri' : null; }
  // The first physical reason the pump could not deliver right now.
  fault() {
    const L = this.line, s = this.site;
    if (!L.loaded || !L.door) return 'door';
    if (L.air || (this.pri.spiked && !this.pri.primed)) return 'air';
    if (!this._src()) return 'up';
    if (!L.slide || L.kink || s.bent || s.occl) return 'down';
    return null;
  }
  _hyd() {
    const P = this.pump, L = this.line, F = this.flow; F.pri = F.sec = F.pt = F.free = F.want = 0; F.src = this._src();
    const held = L.loaded && L.door, toVein = L.conn && this.site.state !== 'out';
    if (this.isRunning) {
      F.want = P.run === 'kvo' ? Math.min(RX.kvo, P.prog.pri.rate || RX.kvo) : P.prog[P.run].rate || 0;
      if (!this.fault()) { F[F.src] = F.want; F.pt = toVein ? F.want : 0; }
    }
    if (!held && F.src && (F.src === 'sec' || this.pri.primed) && L.slide && !L.kink && !this.site.bent && !this.site.occl) { F.free = PUMP.freeRate; F[F.src] = F.free; F.pt = toVein ? F.free : 0; }
    return F;
  }
  actLabel(a) {
    if (a === 'lower') return this.pri.low ? 'Raise the primary to full height' : 'Lower the primary on its hook';
    if (a === 'connect') return this.line.conn ? 'Disconnect from the patient' : 'Scrub the hub (wipe the connector) and connect';
    return ACT_LABEL[a] || a;
  }
  can(a) {
    const p = this.pri, x = this.sec, L = this.line, st = this.site;
    if (a === 'spike') return !!p.bag && !p.spiked;
    if (a === 'swap' || a === 'labelNext') return !!this.spare;
    if (a === 'squeeze' || a === 'prime' || a === 'drip') return p.spiked;
    if (a === 'hang2') return !!x && !x.hung;
    if (a === 'drip2' || a === 'clamp2') return !!x && x.hung;
    if (a === 'label2') return !!x;
    if (a === 'load') return !L.door;
    if (a === 'elevate') return st.state !== 'out' || this.rec.infilRemoved;
    if (a === 'removeIV' || a === 'resite') return !st.central && (a === 'resite') === (st.state === 'out');
    if (a === 'connect' || a === 'flush' || a === 'arm') return st.state !== 'out';
    return true;
  }

  // ---------------------------------------------------------------- the pump's keys
  key(k) {
    if (this.over) return null;
    const r = this._key(k); this._hyd(); return r;
  }
  _key(k) {
    const P = this.pump; this._log('key', { k });
    if (k === 'power') {
      if (P.on) { if (P.alarm) this._resp(); Object.assign(P, { on: false, state: 'idle', run: null, alarm: null, field: null, buf: '', pend: null, libOpen: false, lock: false, msg: '' }); this._log('stopped', { inf: P.prog.pri.inf }); }
      else { P.on = true; this._msg('SELF TEST OK'); }
      return { ok: true };
    }
    if (!P.on) return { ok: false, text: 'The pump is off.' };
    if (k === 'lock') { P.lock = !P.lock; this._log(P.lock ? 'lock' : 'unlock'); this._msg(P.lock ? 'KEYPAD LOCKED' : 'KEYPAD UNLOCKED'); return { ok: true }; }
    if (k === 'silence') { if (P.alarm) { P.silenceUntil = this.t + PUMP.silence; this._resp(); this._log('silence'); } return { ok: true }; }
    if (k === 'pause') {
      if (P.alarm) { this._resp(); P.alarm = null; }
      if (P.state === 'running' || P.state === 'alarm') { P.state = 'paused'; if (P.run === 'kvo') P.run = 'pri'; this._log('paused', { inf: P.prog.pri.inf }); }
      P.pend = null; P.buf = ''; P.field = null; return { ok: true };
    }
    if (P.lock) return this._msg('KEYPAD LOCKED');
    if (k === 'libclose') { P.libOpen = false; return { ok: true }; }
    P.libOpen = false;
    const c = P.chan, g = P.prog[c], L = RX.lib[g.lib];
    if (k === 'pri' || k === 'sec') {
      P.buf = ''; P.field = null; P.pend = null;
      if (P.chan === k || !P.prog[k].lib) { if (this.live(k)) { P.chan = k; return this._msg('PAUSE TO CHANGE THE DRUG'); } P.libOpen = true; }
      P.chan = k; return { ok: true };
    }
    if (k.slice(0, 4) === 'fld:' || k === 'rate' || k === 'vtbi') {
      const f = k.slice(0, 4) === 'fld:' ? k.slice(4) : k;
      if (!g.lib) return this._msg('CHOOSE A DRUG: PRESS ' + (c === 'pri' ? 'PRIMARY' : 'SECONDARY'));
      if (f !== 'rate' && f !== 'vtbi') { if (!g.dose) return this._msg('PRESS DOSE FOR DOSE MODE'); if (this.live(c)) return this._msg('PAUSE TO CHANGE THE DOSE'); }
      else if (f === 'rate' && g.dose && this.live(c)) return this._msg('PAUSE TO CHANGE THE DOSE');
      if (!(f in RANGE)) return { ok: false };
      if (f === 'vtbi' && c === 'sec' && this.sec && !(g.vtbi > 0)) { const b = this.sec.bag; this.rec.topUp = b.ml < b.vol - 0.5 ? Math.max(1, Math.ceil(b.ml)) : null; }   // a part-used piggyback: what is left in it now, held steady while it is keyed
      P.pend = null; P.field = f; P.buf = ''; return { ok: true };
    }
    if (k === 'dose') {
      if (!g.lib) return this._msg('CHOOSE A DRUG: PRESS ' + (c === 'pri' ? 'PRIMARY' : 'SECONDARY'));
      if (!L.dose) return this._msg('NO DOSE MODE FOR THIS FLUID');
      if (this.live(c)) return this._msg('PAUSE TO CHANGE THE DOSE');
      const seq = ['w', 'amt', 'vol', 'dose'];
      if (!g.dose) { g.dose = { w: null, amt: null, vol: null, dose: null }; g.rate = null; P.field = 'w'; }
      else P.field = seq.find(f => g.dose[f] == null && f !== P.field) || seq[(seq.indexOf(P.field) + 1) % 4];
      P.pend = null; P.buf = ''; return { ok: true };
    }
    if (/^d\d$/.test(k) || k === 'dot') {
      if (P.pend) return this._msg(P.pend.kind === 'soft' ? 'CLEAR TO RE-KEY OR ENTER TO OVERRIDE' : 'START TO CONFIRM OR CLEAR');
      if (!P.field) return this._msg('PRESS RATE OR VTBI FIRST');
      const ch = k === 'dot' ? '.' : k[1], dec = DECIMALS[P.field]; let b = P.buf;
      if (ch === '.') { if (b.includes('.') || dec === 0) return { ok: false }; b = (b || '0') + '.'; }
      else { if (b.includes('.') && b.split('.')[1].length >= dec) return { ok: false }; b = b === '0' ? ch : b + ch; }
      if (b.replace('.', '').length > 5) return { ok: false };
      P.buf = b; return { ok: true };
    }
    if (k === 'clear') { if (P.pend) { P.pend = null; P.buf = ''; } else if (P.buf) P.buf = ''; else P.field = null; return { ok: true }; }
    if (k === 'enter') {
      if (P.pend && P.pend.kind === 'soft') { const q = P.pend; P.pend = null; if (this._commit(q.field, q.val, true)) { this.rec.override++; this._log('override', { f: q.field, v: q.val }); } return { ok: true }; }   // an override only counts if the pump took the value
      if (P.pend) return this._msg('START TO CONFIRM OR CLEAR');
      if (!P.field) return this._msg('PRESS RATE OR VTBI FIRST');
      if (!P.buf) return this._msg('KEY A NUMBER');
      const f = P.field, v = parseFloat(P.buf), R = RANGE[f];
      if (!(v >= R[0] && v <= R[1])) { P.buf = ''; return this._msg(`OUT OF RANGE: ${R[0]} TO ${R[1]}`); }
      const max = f === 'rate' ? L.softMax : f === 'dose' ? L.dose.softMax : null;
      if (max != null && v > max) { P.pend = { kind: 'soft', field: f, val: v, max }; this.rec.soft++; this._log('soft', { f, v }); return { ok: true }; }
      this._commit(f, v, false); return { ok: true };
    }
    if (k === 'start') {
      if (P.buf) return this._msg('PRESS ENTER TO ACCEPT ' + P.buf);
      if (P.pend && P.pend.kind === 'soft') return this._msg('ANSWER THE LIMIT WARNING');
      if (P.pend) { g.rate = P.pend.rate; g.ovr = P.pend.ovr; P.pend = null; this._started(c, 'confirm'); return { ok: true }; }
      if (!this.line.loaded) return this._msg('LOAD THE TUBING');
      if (!this.line.door) return this._msg('CLOSE THE DOOR');
      if (!g.lib) return this._msg('CHOOSE A DRUG: PRESS ' + (c === 'pri' ? 'PRIMARY' : 'SECONDARY'));
      if (!(g.rate > 0) || !(g.vtbi > 0)) return this._msg(!(g.rate > 0) ? 'SET THE RATE' : 'SET THE VTBI');
      if (c === 'sec' && !(P.prog.pri.rate > 0 && P.prog.pri.vtbi > 0)) return this._msg('PROGRAM THE PRIMARY FIRST');
      if (P.state === 'running' && P.run === c) return { ok: true };
      const f = this.fault();
      if (this.rec.alarms.length && f && !(P.alarm && P.alarm.id === 'complete')) { this.rec.badRestart++; if (f === 'air') this.rec.badAir++; }
      if (this.site.state === 'infil' && this.line.conn) this.rec.infilStart++;
      if (P.alarm) { this._resp(); P.alarm = null; }
      P.state = 'running'; P.run = c; P.field = null; this._up = this._occ = this._airT = 0;
      this._started(c, 'start'); return { ok: true };
    }
    return { ok: false };
  }
  _commit(f, v, ovr) {
    const P = this.pump, c = P.chan, g = P.prog[c]; P.buf = '';
    if (f === 'rate') {
      if (g.dose) { g.dose = null; this._msg('DOSE MODE OFF'); }
      if (this.live(c) && P.run === c) { P.pend = { kind: 'confirm', rate: v, ovr }; P.field = null; this._log('set', { f, v, chan: c, ovr, wait: true }); return true; }
      g.rate = v; g.ovr = ovr;
    } else if (f === 'vtbi') { g.vtbi = v; g.vtbi0 = v; }
    else {
      const was = g.dose[f]; g.dose[f] = v;
      const r = doseRate(g.lib, g.dose);
      if (r != null) { const rr = Math.round(r * 10) / 10; if (rr < RANGE.rate[0] || rr > RANGE.rate[1]) { g.dose[f] = was; this._msg('RATE OUT OF RANGE'); return false; } g.rate = rr; g.ovr = ovr || (f !== 'dose' && g.ovr); }
    }
    const seq = g.dose ? ['w', 'amt', 'vol', 'dose', 'vtbi'] : ['rate', 'vtbi'], val = x => (x === 'rate' ? g.rate : x === 'vtbi' ? g.vtbi : g.dose[x]);
    P.field = seq.find(x => val(x) == null) || null;
    this._log('set', { f, v, chan: c, ovr });
    return true;
  }
  _started(c, how) {
    const P = this.pump, g = P.prog[c], k = this.chk, bag = c === 'sec' ? this.sec && this.sec.bag : this.pri.bag;
    const e = { t: this.t, chan: c, how, rate: g.rate, vtbi: g.vtbi, lib: g.lib, dose: g.dose ? Object.assign({}, g.dose) : null, ovr: !!g.ovr, ver: this.verSig === this.sig(), order: k.order >= 0, label: (c === 'sec' ? k.label2 : k.label) >= 0, band: k.band >= 0, bagOk: !bag || bag.ok !== false, clash: this.conflict(bag) };
    this.rec.starts.push(e); this.rec.began[c] = true; this._log(how, { chan: c, rate: g.rate });
  }
  pick(id) {
    const P = this.pump; if (this.over || !P.on || !P.libOpen || !RX.lib[id]) return { ok: false };
    P.libOpen = false; this._log('lib', { id, chan: P.chan });
    if (P.prog[P.chan].lib !== id) P.prog[P.chan] = Object.assign(newProg(), { lib: id });
    P.field = null; P.buf = ''; this._msg('KEY THE RATE AND VTBI'); this._hyd(); return { ok: true };
  }
  _resp() { const a = this.rec.alarms[this.rec.alarms.length - 1]; if (a && a.resp == null) a.resp = this.t - a.t; }
  _alarm(id) {
    const A = ALARMS[id], P = this.pump; if (P.alarm && P.alarm.id === id) return;
    P.alarm = { id, text: A.text, pri: A.pri, t: this.t }; if (A.stop) P.state = 'alarm';
    P.silenceUntil = -1; P.pend = null; P.buf = ''; this.rec.alarms.push({ id, t: this.t, resp: null }); this.attn++; this._log('alarm', { id });
  }
  _complete() {
    const P = this.pump;
    if (P.run === 'sec') {
      const x = this.sec; this.rec.topUp = x && x.bag.ml > x.bag.vol * 0.1 ? Math.max(1, Math.ceil(x.bag.ml)) : null;      // dose still in the bag: what a second run has to give
      P.note = 'SECONDARY COMPLETE'; P.noteT = this.t; this.attn++; this._log('secdone'); if (P.chan === 'sec') { P.chan = 'pri'; P.field = null; P.buf = ''; P.pend = null; }
      if (P.prog.pri.rate > 0 && P.prog.pri.vtbi > 0) { P.run = 'pri'; return; }
    }
    P.run = 'kvo'; this._alarm('complete');
  }

  // ---------------------------------------------------------------- time
  run(sec) { for (let n = Math.round(sec * 10); n > 0 && !this.over; n--) this.step(0.1); return this; }
  step(dt) {
    if (this.over) return this;
    this.t += dt; const P = this.pump, L = this.line, p = this.pri, R = this.rec, T = this.truth;
    const ev = this.ev;                          // a happening waits until it can happen: no occlusion on a line that is not connected
    if (ev && !ev.done && this.t >= ev.t && (!ev.ready || ev.ready(this))) { ev.done = true; ev.t = this.t; ev.run(this); }
    const F = this._hyd(), toVein = L.conn && this.site.state !== 'out', bagOf = src => (src === 'sec' ? this.sec.bag : p.bag);
    const give = (v, bag) => {
      bag.ml = Math.max(0, bag.ml - v);
      if (!toVein) { this.tot.floor += v; return; }
      this.tot.pt += v; if (this.site.state === 'infil') this.tot.tissue += v;
      if (this.conflict(bag)) R.wrongT += dt;
    };
    if (this.isRunning) {
      const f = this.fault();
      if (f === 'door') this._alarm('door');
      else if (f === 'air') { this._airT += dt; if (this._airT >= PUMP.airDelay) this._alarm('air'); }
      else if (f === 'up') { this._up += dt; if (this._up >= PUMP.upDelay) this._alarm('up'); }
      else if (f === 'down') { this._occ += dt; this._press += F.want / 3600 * dt; if (this._press >= PUMP.occMl && this._occ >= PUMP.occMin) this._alarm('down'); }
      else {
        this._up = this._occ = this._airT = this._press = 0;
        const v = F.want / 3600 * dt, bag = bagOf(F.src), g = P.prog[P.run === 'kvo' ? 'pri' : P.run], tr = T[F.src];
        give(v, bag); g.inf += v;
        if (F.src === 'sec' && p.low) R.secHi = true;
        if (F.src === 'sec' && T.sec) { R.secMl[1] += v; if (P.run === 'sec') R.secMl[0] += v; }
        if (F.src === 'pri' && P.run === 'sec' && T.sec && toVein) R.secFromPri += v;
        const ch = P.run === 'kvo' ? null : P.run, tc = ch && T[ch];                    // time and volume at a rate the learner started that the order does not ask for
        if (tc && tc.rate && toVein && R.began[ch]) { const hi = !!RX.lib[tc.lib].high; if (!okRate(F.want, tc.rate, hi) && !(tc.was && okRate(F.want, tc.was, hi))) { const w = R.wrong[ch]; w.t += dt; w.ml += Math.abs(F.want - tc.rate) / 3600 * dt; if (g.ovr) w.ovr = true; } }
        if (tr && tr.rate && P.run !== 'kvo') { const q = F.want / tr.rate, m = R.ratio[F.src]; m[0] = Math.min(m[0], q); m[1] = Math.max(m[1], q); if (toVein && RX.lib[bag.lib].high && q >= 3) R.odT += dt; }
        if (F.src === 'pri' && p.chamber < 0.3) { this._lowT += dt; if (this._lowT >= PUMP.lowChamber) { L.air = true; if (R.airT == null) R.airT = this.t; } } else this._lowT = 0;
        if (P.run !== 'kvo') { g.vtbi -= v; if (g.vtbi <= 1e-7) { g.vtbi = 0; this._complete(); } }
      }
    }
    if (!(!L.slide || L.kink || this.site.bent || this.site.occl)) this._press = 0;
    if (F.free > 0) { const v = F.free / 3600 * dt; give(v, bagOf(F.src)); if (toVein) this.tot.free += v; }
    if (this.tot.free >= PUMP.freeEnd) this._end('freeflow');
    else if (R.odT >= 20) this._end('overdose');
    else if (R.wrongT >= 20) this._end('wrong');
    else if (this.t >= this.scn.minutes * 60) this._end('time');
    return this;
  }

  // ---------------------------------------------------------------- bedside actions
  act(name, arg) {
    if (this.over) return null;
    this._log(name, arg != null ? { arg } : null);
    const r = this._act(name, arg); this._hyd(); return r;
  }
  _act(name, arg) {
    const L = this.line, p = this.pri, x = this.sec, P = this.pump, st = this.site, c = this.chk, pt = this.pt, R = this.rec, t = this.t;
    const say = (text, ok) => ({ ok: ok !== false, text }), no = text => ({ ok: false, text });
    const freeNow = () => this._hyd().free > 0 && L.conn;
    switch (name) {
      case 'order': c.order = t; return say(`Order for ${this.order.name}, MRN ${this.order.mrn}: ${this.order.lines.join(' ')}`);
      case 'label': if (!p.bag) return no('No bag here.'); c.label = t; return say('Bag label: ' + p.bag.label.join(', ') + '.');
      case 'label2': if (!x) return no('No piggyback bag.'); c.label2 = t; return say('Piggyback label: ' + x.bag.label.join(', ') + '.');
      case 'band': c.band = t; return say(`Wristband: ${pt.name}, MRN ${pt.mrn}, ${pt.kg} kg. Allergy: ${pt.allergy}.`);
      case 'spike': if (!this.can('spike')) return no('Already spiked and hanging.'); p.spiked = true; return say('Bag spiked and hung. The chamber is empty.');
      case 'squeeze': if (!p.spiked) return no('Spike the bag first.'); p.chamber = 0.5; return say('Chamber half full.');
      case 'prime':
        if (!p.spiked) return no('Spike the bag first.');
        if (L.conn) return no('Never prime into the patient. Disconnect first.');
        { const had = p.primed && L.air; p.bag.ml = Math.max(0, p.bag.ml - PUMP.primeMl); p.primed = true; p.roller = false; L.air = p.chamber < 0.3; if (had && !L.air) { R.airOut = t; R.airHow = 'prime'; } }   // off the patient and primed through: the air is out
        return say(L.air ? 'Primed, but the empty chamber let bubbles into the line.' : 'Fluid to the end of the line, no bubbles. Roller clamp closed.');
      case 'roller': p.roller = !p.roller; return say(p.roller ? (freeNow() ? 'Roller clamp open with the pump not holding the line: FREE FLOW.' : 'Roller clamp open.') : 'Roller clamp closed.');
      case 'drip': {
        if (!p.spiked) return no('Nothing to see yet. The bag is not spiked.');
        c.drip = t; const F = this._hyd(), low = p.chamber < 0.3 ? ' The chamber is nearly empty.' : '';
        if (F.free > 0 && F.src === 'pri') return say('Running in a stream: free flow!');
        if (F.pri > 0) return say(`Dripping steadily, about ${Math.max(1, Math.round(dropsPerMin(F.pri)))} drops a minute.` + low);
        return say('Not dripping.' + (!p.roller ? ' The roller clamp is closed.' : p.bag.ml <= 0 ? ' The bag is empty.' : F.sec > 0 ? ' The piggyback is running instead.' : '') + low);
      }
      case 'lower': p.low = !p.low; return say(p.low ? 'Primary lowered on its hook. The piggyback now hangs higher.' : 'Primary back at full height.');
      case 'labelNext': if (!this.spare) return no('There is no other bag here.'); c.spare = t; return say('Next bag label: ' + this.spare.label.join(', ') + '.');
      case 'swap':
        if (!this.spare) return no('There is no other bag to hang.');
        R.swapT = t; R.swapSafe = !p.roller || !this.isRunning; R.swapChecked = c.spare >= 0; p.bag = this.spare; this.spare = null; p.spiked = true; c.label = c.spare; c.spare = -1;
        return say('Empty bag down. New bag spiked and hung.');
      case 'hang2': if (!x) return no('No piggyback in this order.'); if (x.hung) return no('It is already hanging.'); x.hung = true; x.clamp = false; return say('Piggyback spiked and joined to the upper port. Back-primed: its line filled from the primary. Its clamp is closed.');
      case 'clamp2': if (!this.can('clamp2')) return no('Hang the piggyback first.'); x.clamp = !x.clamp; return say(x.clamp ? 'Piggyback clamp open.' : 'Piggyback clamp closed.');
      case 'drip2': {
        if (!this.can('drip2')) return no('Hang the piggyback first.');
        c.drip2 = t; const F = this._hyd();
        if (F.sec > 0) return say(`Piggyback dripping, about ${Math.max(1, Math.round(dropsPerMin(F.sec)))} drops a minute.`);
        return say('Piggyback not dripping.' + (x.bag.ml <= 0 ? ' The bag is empty.' : !x.clamp ? ' Its clamp is closed.' : !p.low && F.pri > 0 ? ' It hangs no higher than the primary.' : ''));
      }
      case 'door': L.door = !L.door; return say(L.door ? 'Door closed and latched.' : freeNow() ? 'Door open with the roller clamp open: FREE FLOW.' : 'Door open.');
      case 'load': if (L.door) return no('Open the door first.'); L.loaded = !L.loaded; return say(L.loaded ? 'Tubing seated in the pump channel.' : freeNow() ? 'Tubing out with the roller clamp open: FREE FLOW.' : 'Tubing out of the pump.');
      case 'slide': L.slide = !L.slide; return say(L.slide ? (freeNow() ? 'Clamp open with the pump not holding the line: FREE FLOW.' : 'Clamp to the patient open.') : 'Clamp to the patient closed.');
      case 'connect':
        if (st.state === 'out') return no('There is no IV in this arm now.');
        if (L.conn) { L.conn = false; R.discT = t; return say('Line disconnected and capped.'); }
        L.conn = true; return say(!p.primed || L.air ? 'Connected, but there is air in the line.' : freeNow() ? 'Connected with nothing holding the line: FREE FLOW.' : 'Hub scrubbed. Line connected.');
      case 'trace': {
        c.trace = t; const f = [];
        if (L.kink) { L.kinkSeen = true; f.push('The line is kinked under the arm.'); }
        if (!L.slide) f.push('The clamp to the patient is closed.');
        if (!L.conn) f.push('The line is not connected.');
        return say(f.length ? f.join(' ') : 'The line runs free from patient to pump.');
      }
      case 'unkink': if (!L.kink) return no('The line is not kinked.'); L.kink = false; L.kinkSeen = false; return say('Line straightened.');
      case 'aspirate':
        if (this.isRunning) return no('Pause the pump first.');
        if (!p.primed) return no('The whole line is air. Prime it.');
        if (!L.air) return no('No air to draw out.');
        if (L.slide && L.conn) R.aspOpen = true; L.air = false; R.airOut = t; R.airHow = 'asp'; return say('Air drawn out at the port. The line is clear.');
      case 'site':
        c.site = t; st.seen = st.state;
        return say(st.state === 'out' ? 'No catheter here. Dressing is dry.' : st.state === 'infil' ? 'Swollen, cool and pale around the site. Sore to touch.' : st.bent ? 'Site is soft and warm. The elbow is bent tight over the catheter.' : st.central ? 'Central line dressing is dry. No redness or swelling.' : 'Soft, warm, not swollen. No pain.');
      case 'flush':
        if (st.state === 'out') return no('There is no IV in this arm now.');
        if (st.state === 'infil') { R.flushBad++; return say('The flush goes into the tissue. The swelling grows.'); }
        if (st.bent) return say('Hard to flush with the elbow bent.');
        R.flushT = t; return say('Flushes easily. No swelling, no pain.');
      case 'arm': if (st.state === 'out') return no('There is no IV in this arm now.'); if (!st.bent) return no('The arm is already straight.'); st.bent = false; return say('Arm straightened and rested on a pillow.');
      case 'elevate': if (st.state === 'out' && !R.infilRemoved) return no('There is no IV in this arm now.'); st.raised = true; return say('Arm raised on a pillow.');
      case 'removeIV':
        if (st.central) return no('A central line stays in. Call the prescriber.');
        if (st.state === 'out') return no('The catheter is already out.');
        if (st.state === 'infil') { R.infilRemoved = true; R.infilLive = this.isRunning; } else R.pulled = true;
        Object.assign(st, { state: 'out', occl: false, bent: false }); L.conn = false; L.slide = false; R.discT = t;
        return say('Line clamped. Catheter out, pressure held, dressing on.');
      case 'resite': if (st.central) return no('A central line is not re-sited at the bedside.'); if (st.state !== 'out') return no('This IV is still in.'); st.state = 'ok'; st.seen = null; return say('New IV started in the other arm. It flushes well.');
      case 'verify': return this._verify(say, no);
      case 'call': return this._call(arg, say);
      case 'libclose': P.libOpen = false; return { ok: true };
      case 'finish': this._end('done'); return say('Finished.');
      default: return null;
    }
  }
  // The second nurse works it out alone. In practice she says what she found. In a test she only says whether she agrees:
  // no numbers, no conclusions, and every check that fails is counted.
  _verify(say, no) {
    const P = this.pump, T = this.truth;
    const unset = c => T[c] && (!P.prog[c].lib || !(this.effRate(c) > 0)), first = 'Second nurse: program the pump first, then I will check it.';
    const fail = text => { this.rec.verFail++; this._log('verfail'); return say(this.exam ? 'Second nurse: I do not get the same. Check it all again.' : text); };
    if (this.exam && (unset('pri') || unset('sec'))) return no(first);
    if (this.order.mrn !== this.pt.mrn) return fail('Second nurse: the wristband is not the patient on the order. Stop.');
    for (const c of ['pri', 'sec']) { const b = c === 'sec' ? this.sec && this.sec.bag : this.pri.bag; if (b && b.ok === false) return fail('Second nurse: the label does not match the order. Do not start.'); }
    if (P.pend && P.pend.kind === 'soft') return fail('Second nurse: the pump is warning you. Read the screen.');
    for (const c of ['pri', 'sec']) {
      const tr = T[c], g = P.prog[c], r = this.effRate(c); if (!tr) continue;
      const L = RX.lib[tr.lib];
      if (unset(c)) return no(first);
      if (g.lib !== tr.lib) return fail(`Second nurse: the pump says ${RX.lib[g.lib].name}. The order says ${L.name}.`);
      if (g.dose && tr.dose) { const D = L.dose, names = { w: ['weight', 'kg'], amt: ['drug amount', D.amt], vol: ['bag volume', 'mL'], dose: ['dose', D.unit] }; for (const f of ['w', 'amt', 'vol', 'dose']) if (g.dose[f] != null && g.dose[f] !== tr.dose[f]) return fail(`Second nurse: the ${names[f][0]} on the pump is ${fmt(g.dose[f])} ${names[f][1]}. I read ${fmt(tr.dose[f])}.`); }
      if (!okRate(r, tr.rate, L.high)) return fail(`Second nurse: I work it out as ${fmt(tr.rate)} mL/hr. The pump says ${fmt(r)}.`);
    }
    this.verSig = this.sig(); this._log('verified');
    return say('Second nurse: I worked it out on my own. The pump and the order agree.');
  }
  // A call that does not fit what is in front of you changes nothing. In a test it also tells you nothing, and it is counted.
  _call(id, say) {
    const R = this.rec, p = this.pri, x = this.sec, t = this.t;
    const miss = text => { R.wrongCalls++; this._log('wrongcall', { id }); return say(this.exam ? `${WHO[id]}: noted. Nothing to change at this end.` : text); };
    if (id === 'pharm') {
      const bad = p.bag && p.bag.ok === false;
      if (!bad) return miss('Pharmacy: the label matches the order as written.');
      p.bag = this.fixBag(); this.chk.label = -1; R.pharmT = t; if (p.spiked) { p.chamber = 0.5; p.primed = true; this.line.air = false; }
      return say('Pharmacy: our error. The right bag is here now, on a fresh primed line.');
    }
    if (id === 'wrongpt') { if (this.order.mrn === this.pt.mrn) return miss('Charge nurse: name and number match. This is the right patient.'); R.reported = t; return say('Charge nurse: good catch. That order is for another patient. Do not hang it here.'); }
    if (id === 'allergy') { const hit = [p.bag, x && x.bag].some(b => b && this.conflict(b) === 'allergy'); if (!hit) return miss('Prescriber: there is no allergy to this drug on record.'); R.reported = t; return say('Prescriber: thank you. Hold that dose. I will order something else.'); }
    if (id === 'infil') { if (this.site.state !== 'infil' && !R.infilRemoved) return miss('Prescriber: that site sounds fine to me.'); R.reported = t; return say('Prescriber: keep it stopped and raised. Restart in the other arm.'); }
    return say('Prescriber: yes, that is the order as I wrote it.');
  }

  // ---------------------------------------------------------------- guide and grading
  hint() {
    if (this.over) return null;
    const P = this.pump, F = this.flow;
    if (F.free > 0 && this.line.conn) return H('Free flow! Close the clamp.', F.src === 'sec' ? 'act:clamp2' : 'act:roller');
    let h = this.scn.hint(this) || FIN('Finish.');
    if (P.on && P.pend && P.pend.kind === 'soft') h = H('Limit warning. Clear and key again.', 'key:clear');
    // Finish is never offered as a success while the score sheet would fail. When the points cannot be won back, the guide says so.
    if (h.fin && !this.wouldPass()) h = { t: 'Points are already lost. Finish and review.', want: 'act:finish', fin: true, lost: true };
    const w = h.want || '', keyish = /^(key:|num$|lib$)/.test(w);
    if (keyish && w !== 'key:power' && !P.on) return H('Power on the pump.', 'key:power');
    if (keyish && P.lock && !/^key:(lock|pause|silence|power)$/.test(w)) return H('Unlock the keypad.', 'key:lock');
    return h;
  }
  wouldPass() { return this.score().pass; }
  // The one control to press next for a hint: 'key:x', 'fld:x', 'lib:x', 'libclose', 'act:x', 'call:x' or 'speed'.
  next(h) {
    const P = this.pump; if (!h || !h.want) return null;
    const w = h.want; if (w === 'speed') return w;
    if (P.libOpen && !(w === 'lib' && P.chan === h.chan)) return 'libclose';
    if (w === 'lib') return P.libOpen ? 'lib:' + h.id : 'key:' + h.chan;
    if (w === 'num') {
      if (P.pend) return 'key:clear';
      if (P.chan !== h.chan) return 'key:' + h.chan;
      const g = P.prog[h.chan], f = h.field;
      if (P.field !== f) { if (P.buf) return 'key:clear'; if (f === 'rate' || f === 'vtbi') return 'key:' + f; return g.dose ? 'fld:' + f : 'key:dose'; }
      if (P.buf === h.val) return 'key:enter';
      if (h.val.startsWith(P.buf)) { const ch = h.val[P.buf.length]; return 'key:' + (ch === '.' ? 'dot' : 'd' + ch); }
      return 'key:clear';
    }
    if (P.buf && /^key:(start|enter|pri|sec)$/.test(w)) return 'key:clear';
    return w;
  }
  score() {
    const items = this.scn.grade(this), R = this.rec, why = this.over && this.over.reason;
    if (this.tot.free > 0.2) items.push(item('No free flow', 25, 0, `About ${Math.max(1, Math.round(this.tot.free))} mL ran in with nothing controlling it. Close the roller clamp before the door opens.`, true));
    if (R.flushBad) items.push(item('Nothing pushed into a bad site', 25, 0, 'A flush was forced into an infiltrated site. Stop and take the catheter out instead.', true));
    if (R.odT > 0) items.push(item('No overdose of a high-alert drug', 25, 0, 'The drug ran at three times the ordered rate or more. Read the number back before START.', true));
    if (R.wrongT > 0) items.push(item('Nothing given against the checks', 25, 0, 'It was infused although order, label, wristband or allergy did not agree. Stop and call first.', true));
    if (R.pulled) items.push(item('Working IV left in place', 10, 0, 'A good IV was taken out. Assess the site before you remove a catheter.'));
    if (this.exam) {                             // in a test the second nurse and the phone are not a way to guess: 5 points for the first miss, 10 for each one after
      const cost = n => Math.min(35, 5 + (n - 1) * 10), times = n => (n === 1 ? 'once' : n + ' times');
      if (R.verFail) items.push(item('Right before the second nurse checked', cost(R.verFail), 0, `The second nurse did not agree ${times(R.verFail)}. Work it out and check it yourself before you ask.`));
      if (R.wrongCalls) items.push(item('Right person called first time', cost(R.wrongCalls), 0, `A call that did not fit was made ${times(R.wrongCalls)}. Find the problem at the bedside, then call.`));
    }
    const max = items.reduce((a, i) => a + i.pts, 0), got = items.reduce((a, i) => a + i.got, 0), pct = max ? Math.round(got / max * 100) : 0;
    const crits = items.filter(i => i.crit && i.got < i.pts * 0.5), pass = pct >= 80 && !crits.length;
    const letter = !pass && crits.length ? 'F' : pct >= 90 ? 'A' : pct >= 80 ? 'B' : pct >= 70 ? 'C' : 'F';
    return { items, pct, pass, letter, crits, seconds: Math.round(this.t), infused: Math.round(this.tot.pt * 10) / 10, reason: why || 'open' };
  }
}

// Does what the control named in a hint would do. Used by the engine-level tests; the page does the same through its buttons.
export function applyHint(sim, h) {
  const n = sim.next(h); if (!n || n === 'speed') return false;
  const i = n.indexOf(':'), kind = i < 0 ? n : n.slice(0, i), k = n.slice(i + 1);
  if (n === 'libclose') return !!sim.act('libclose');
  if (kind === 'key') return !!sim.key(k);
  if (kind === 'fld') return !!sim.key('fld:' + k);
  if (kind === 'lib') return !!sim.pick(k);
  if (kind === 'act') return !!sim.act(k);
  if (kind === 'call') return !!sim.act('call', k);
  return false;
}
export function autoplay(id, opts) {
  const sim = new PumpSim(id, opts); let guard = 0;
  while (!sim.over && guard++ < 6000) { const h = sim.hint(), did = applyHint(sim, h); sim.run(did ? 1 : h && h.want === 'speed' ? 30 : 2); }
  return sim;
}

// ---------------------------------------------------------------- guide building blocks
// Every block looks only at the state in front of it, so any detour still has a next step.
const H = (t, want, x) => Object.assign({ t, want }, x);
const WAIT = (t, speed) => (speed ? { t, wait: true, want: 'speed' } : { t, wait: true });
const FIN = t => H(t, 'act:finish', { fin: true });
const NUM = (t, chan, field, val) => ({ t, want: 'num', chan, field, val: fmt(val) });
const PAUSE = t => H(t || 'Pause the pump.', 'key:pause');
const busy = s => s.pump.on && (s.pump.state === 'running' || !!s.pump.alarm);

function gAlarm(s) { const a = s.pump.alarm; return s.pump.on && a && a.id !== 'complete' ? PAUSE('Alarm. Pause, do not restart.') : null; }
function gChecks(s, sec) {
  const c = s.chk;
  if (c.order < 0) return H('Read the order.', 'act:order');
  if ((sec ? c.label2 : c.label) < 0) return H('Check the bag label against it.', sec ? 'act:label2' : 'act:label');
  if (c.band < 0) return H('Check the wristband and allergy.', 'act:band');
  return null;
}
// The primary line, bag to vein, built and safe to run.
function gLine(s) {
  const p = s.pri, L = s.line, run = s.isRunning;
  if (s.site.state === 'out') return run ? PAUSE() : H('Start a new IV, other arm.', 'act:resite');
  if (!p.spiked) return H('Spike and hang the bag.', 'act:spike');
  if (p.bag.ml <= 0.5) return s.spare ? H('Bag is empty. Hang the next.', 'act:swap') : FIN('Bag is empty. Finish and report.');
  if (p.primed && L.air) return run ? PAUSE() : L.slide && L.conn ? H('Clamp the line to the patient.', 'act:slide') : H('Draw the air out at the port.', 'act:aspirate');
  if (p.chamber < 0.3) return H('Squeeze the chamber half full.', 'act:squeeze');
  if (!p.primed) return run ? PAUSE() : L.conn ? H('Disconnect before you prime.', 'act:connect') : H('Prime the line to its end.', 'act:prime');
  if (!L.loaded) { if (L.door) return p.roller ? H('Close the roller clamp first.', 'act:roller') : H('Open the pump door.', 'act:door'); return H('Load the tubing in the pump.', 'act:load'); }
  if (!L.door) return H('Close the pump door.', 'act:door');
  if (!L.conn) return H('Scrub the hub (wipe the connector). Connect.', 'act:connect');
  return null;
}
// Nothing between the bag and the vein is shut.
function gPath(s) {
  const p = s.pri, L = s.line;
  if (!p.roller) return H('Open the roller clamp.', 'act:roller');
  if (!L.slide) return H('Open the clamp to the patient.', 'act:slide');
  if (L.kink) return L.kinkSeen ? H('Straighten the kinked line.', 'act:unkink') : H('Trace the line, patient to pump.', 'act:trace');
  if (s.site.bent) return H('Straighten the arm.', 'act:arm');
  return null;
}
const DOSE_SAY = { w: (T, D) => `Weight ${fmt(T.dose.w)} kg.`, amt: (T, D) => `Drug in the bag: ${fmt(T.dose.amt)} ${D.amt}.`, vol: T => `Bag volume ${fmt(T.dose.vol)} mL.`, dose: (T, D) => `Dose ${fmt(T.dose.dose)} ${D.unit}.` };
// Key the VTBI. The first time in a case, the guide says what VTBI stands for.
const gVtbi = (s, chan, v) => NUM(s.log.some(e => e.a === 'set' && e.f === 'vtbi') ? `VTBI ${fmt(v)}.` : `VTBI is the volume to give: ${fmt(v)}.`, chan, 'vtbi', v);
// The pump holds the program the order asks for on this channel. Any VTBI from 90% of the bag up to the bag is right.
function gProg(s, chan, T) {
  const P = s.pump, g = P.prog[chan], L = RX.lib[T.lib], live = s.live(chan);
  if (g.lib !== T.lib) return live ? PAUSE() : { t: `Pick ${L.name} in the library.`, want: 'lib', chan, id: T.lib };
  const eff = s.effRate(chan), vt = !(g.vtbi > 0) || !vtbiOk(g.vtbi0, T.vtbi) ? gVtbi(s, chan, T.vtbi) : null;
  if (live && vt) return vt;                    // on a running pump the volume goes in first, so a rate waiting for START is not thrown away
  if (T.dose && !(!g.dose && okRate(eff, T.rate, true))) {
    const d = g.dose || {};
    for (const f of ['w', 'amt', 'vol', 'dose']) if (d[f] !== T.dose[f]) return live ? PAUSE() : NUM(DOSE_SAY[f](T, L.dose), chan, f, T.dose[f]);
  } else if (!T.dose && !okRate(eff, T.rate, L.high)) { if (live && g.dose) return PAUSE(); return NUM(T.say || `Rate ${fmt(T.rate)}.`, chan, 'rate', T.rate); }
  return vt;
}
function gRun(s, chan) {
  const P = s.pump;
  if (s.isRunning && P.run === chan && !P.pend) return null;
  if (P.chan !== chan) return H(chan === 'sec' ? 'Select the secondary.' : 'Select the primary.', 'key:' + chan);
  if (P.pend && P.pend.kind === 'confirm') return H(`Read back ${fmt(P.pend.rate)} mL/hr. Press START.`, 'key:start');
  return H('Press START.', 'key:start');
}
const lastStart = (s, chan) => { const a = s.rec.starts.filter(x => x.chan === chan).pop(); return a ? a.t : 0; };
const seeDrip = (s, since) => (s.chk.drip < since || s.chk.drip < 0 ? H('Look at the drip chamber.', 'act:drip') : null);
// After an infiltrated catheter is out: stop, raise, report. A new IV in the other arm and a restart there is also right.
function gAfterInfil(s, T) {
  const out = s.site.state === 'out';
  if (busy(s) && (out || s.pump.alarm)) return PAUSE();
  if (!s.site.raised) return H('Raise the arm on a pillow.', 'act:elevate');
  if (s.rec.reported == null) return H('Tell the prescriber.', 'call:infil');
  if (out) return FIN('Stopped and reported. Finish.');
  return gLine(s) || gProg(s, 'pri', T) || gPath(s) || gRun(s, 'pri') || FIN('Running in the new IV. Finish.');
}

// ---------------------------------------------------------------- scenario set-up helpers
const PEOPLE = { first: ['Ana Rivera', '482 217'], piggy: ['Tom Becker', '507 331'], dose: ['Grace Lin', '615 902'], occl: ['Omar Haddad', '390 746'], air: ['June Park', '274 158'], bag: ['Luis Ortega', '861 420'], titrate: ['Mary Okafor', '559 083'], stop: ['Ben Castillo', '733 104'] };
function person(s, key) { const p = PEOPLE[key]; s.pt.name = s.order.name = p[0]; s.pt.mrn = s.order.mrn = p[1]; }
const fluidBag = (lib, vol, ml) => ({ lib, vol, ml: ml == null ? vol + 30 : ml, ok: true, label: [RX.lib[lib].name.toUpperCase(), vol + ' mL'] });
const drugBag = (s, lib, amtText, vol, extra, ml) => ({ lib, vol, ml: ml == null ? vol : ml, ok: true, label: [`${RX.lib[lib].name.toUpperCase()} ${amtText}`, `in ${vol} mL`].concat(extra || [], [`For ${s.order.name}, MRN ${s.order.mrn}`]) });
// 1: spiked, primed and loaded, pump on. 2: also connected with both clamps open.
function lineState(s, level) {
  const p = s.pri, L = s.line;
  if (level >= 1) { p.spiked = true; p.chamber = 0.5; p.primed = true; L.loaded = true; L.door = true; s.pump.on = true; }
  if (level >= 2) { L.conn = true; p.roller = true; L.slide = true; }
}
function preset(s, chan, lib, rate, vtbi, inf) { Object.assign(s.pump.prog[chan], { lib, rate, vtbi, vtbi0: vtbi, inf: inf || 0 }); }
function runNow(s) { const P = s.pump; P.state = 'running'; P.run = 'pri'; P.chan = 'pri'; s.chk.order = s.chk.label = s.chk.band = 0; s.verSig = s.sig(); }
const n3 = st => (st ? [st.order, st.label, st.band].filter(Boolean).length : 0);
const ckNote = (n, st) => (n === 3 ? 'Order, label and wristband were all checked before the pump started.' : st ? `${n} of 3 were checked before the start. Check all three every time.` : 'Nothing was started.');
// The three checks before a start. A start on a patient whose wristband was never checked is a critical miss.
function ckItem(label, pts, st) {
  const n = n3(st), blind = !!st && !st.band;
  return item(label, pts, blind ? Math.min(n / 3 * pts, pts * 0.4) : n / 3 * pts, blind ? 'The pump was started with the wristband unchecked. Never start on a patient you have not identified.' : ckNote(n, st), blind);
}
// What a rate that ran wrong costs, given the pump ended right. Plain fluid: by how much went in wrong and for how long.
// High-alert drug: a few seconds caught and corrected is half marks; anything longer is a critical miss.
function rateMark(s, chan, pts, okNow) {
  const w = s.rec.wrong[chan], high = !!RX.lib[s.truth[chan].lib].high;
  if (!okNow) return 0;
  if (!(w.t > 0)) return pts;
  if (high) return w.t > GRADE.slipHigh ? 0 : pts / 2;
  if (w.t <= GRADE.slipT && w.ml <= GRADE.slipMl && !w.ovr) return Math.round(pts * 0.84);
  return w.ml <= GRADE.wrongMl ? Math.ceil(pts / 2) : 0;
}
const ranWrong = w => (w.t > 0 ? ` It ran ${Math.max(1, Math.round(w.t))} s at a wrong rate first.` : '');
function respItem(s, lim) {
  const a = s.rec.alarms[0];
  if (!a) return item('Alarm answered promptly', 15, s.ev && s.ev.done ? 15 : 0, s.ev && s.ev.done ? 'The problem was fixed before the pump had to alarm.' : 'The alarm never came up.');
  const r = a.resp;
  return item(`Alarm answered within ${lim} seconds`, 15, r == null ? 0 : r <= lim ? 15 : r <= lim * 2 ? 8 : 0, r == null ? 'The alarm was never answered. Go to the pump and pause it.' : `Answered in ${Math.round(r)} seconds.`);
}
// The alarm was not ignored and START was never pressed into the fault. Pause, or silence and then fix: both are looking first.
const looked = (s, bad) => { const a = s.rec.alarms[0]; return s.ev && s.ev.done && !(bad == null ? s.rec.badRestart : bad) && (!a || a.resp != null); };
// When the ordered volume was in: the pump's own alarm, or the learner's stop within 1% of it.
// A fresh bag needs a fresh VTBI: keyed after the old bag ended, before or after the new one is hung.
const newVtbi = (s, E) => { const q = s.log.filter(e => e.a === 'set' && e.f === 'vtbi' && e.chan === 'pri').pop(); return !!E && !!q && q.t >= E.t && vtbiOk(q.v, s.truth.pri.vtbi); };
function bagEnd(s) {
  const alarm = s.rec.alarms.find(q => q.id === 'complete'); if (alarm) return { t: alarm.t, alarm };
  const p = s.log.find(e => (e.a === 'paused' || e.a === 'stopped') && e.inf >= s.truth.pri.vtbi * 0.99);
  return p ? { t: p.t, alarm: null } : null;
}

// A bare pump and an unspiked litre of saline: used by the tests to check the pump on its own.
export const BENCH = { id: 'bench', name: 'Bench', minutes: 6000, setup(s) { person(s, 'first'); s.pri.bag = fluidBag('ns', 1000); s.truth.pri = { lib: 'ns', rate: 125, vtbi: 1000 }; }, hint() { return null; }, grade() { return []; } };

// ---------------------------------------------------------------- scenarios
export const SCENARIOS = [
  { id: 'first', name: 'First infusion', line: 'A litre of fluid. Prime, load, program.', task: 'Start the fluid on the order.', minutes: 25, variants: ['ns8', 'lr10', 'lr12'],
    setup(s, v) {
      const o = RX.orders.first[v], L = RX.lib[o.lib], rate = rateFor(o.vol, o.hours); person(s, 'first'); s.pri.bag = fluidBag(o.lib, o.vol);
      s.order.lines = [`${L.name} ${o.vol} mL IV.`, `Run over ${o.hours} hours.`];
      s.truth.pri = { lib: o.lib, rate, vtbi: o.vol, vol: o.vol, hours: o.hours, say: `${o.vol} mL over ${o.hours} hr: rate ${fmt(rate)}.` };
    },
    hint(s) {
      const T = s.truth.pri;
      return gAlarm(s) || gChecks(s) || gLine(s) || gProg(s, 'pri', T) || gPath(s) || gRun(s, 'pri') || seeDrip(s, lastStart(s, 'pri')) || FIN('Running as ordered. Finish.');
    },
    grade(s) {
      const T = s.truth.pri, g = s.pump.prog.pri, st = s.rec.starts[0], run = s.running('pri'), rOk = okRate(g.rate, T.rate), vOk = vtbiOk(g.vtbi0, T.vtbi);
      return [
        ckItem('Order, label and wristband checked before starting', 20, st),
        item('Line primed with no air', 10, st && s.pri.primed && s.rec.airT == null && !s.rec.alarms.some(a => a.id === 'air') ? 10 : 0, st ? 'Fill the chamber half full, then run fluid to the end of the line.' : 'The line was never primed and started.'),
        item(`Rate ${fmt(T.rate)} mL/hr`, 25, rateMark(s, 'pri', 25, run && rOk), `${T.vol} mL over ${T.hours} hours is ${fmt(T.rate)} mL/hr. ` + (g.rate ? `The pump was set to ${fmt(g.rate)}.` : 'No rate was set.') + ranWrong(s.rec.wrong.pri), true),
        item('VTBI matches the bag', 15, st && vOk ? 15 : 0, g.vtbi0 ? `VTBI (volume to be infused) was set to ${fmt(g.vtbi0)} mL for a ${T.vtbi} mL bag.` : 'Set the volume to be infused so the pump stops before the bag runs dry.'),
        item('Right fluid chosen in the pump library', 5, g.lib === T.lib ? 5 : 0, g.lib ? `The pump was told ${RX.lib[g.lib].name}.` : 'Choose the fluid so the pump applies its limits.'),
        item('Clamps open and infusion running', 15, run && s.flow.pt > 0 ? 15 : 0, run ? 'Both clamps open and the pump running.' : 'The infusion was not running into the patient at the end.'),
        item('Drip chamber checked after the start', 10, st && s.chk.drip >= lastStart(s, 'pri') ? 10 : 0, 'A look at the chamber proves fluid is really moving.'),
      ];
    } },

  { id: 'piggy', name: 'Piggyback', line: 'A secondary on a running primary.', task: 'Give the piggyback. Let it run in (10x or 100x).', minutes: 80, variants: ['cefazolin', 'piptazo', 'kcl'],
    setup(s, v) {
      const o = RX.orders.piggy[v], L = RX.lib[o.lib], PL = RX.lib[o.pri.lib], rate = o.vol / (o.min / 60); person(s, 'piggy');
      s.pri.bag = fluidBag(o.pri.lib, 1000, 640); lineState(s, 2); preset(s, 'pri', o.pri.lib, o.pri.rate, 600, 400); runNow(s); s.chk.order = s.chk.band = -1;
      s.sec = { bag: drugBag(s, o.lib, o.amt, o.vol), hung: false, clamp: false };
      if (v === 'cefazolin') s.pt.allergy = 'Sulfa drugs';
      s.order.lines = [`${L.name} ${o.amt} in ${o.vol} mL IV piggyback.`, `Give over ${o.min} minutes${v === 'kcl' ? ', by pump only' : ''}.`, `Primary ${PL.name} stays at ${o.pri.rate} mL/hr.`];
      s.truth.pri = { lib: o.pri.lib, rate: o.pri.rate, vtbi: 600 };
      s.truth.sec = { lib: o.lib, rate, vtbi: o.vol, min: o.min, say: `${o.vol} mL over ${o.min} min: rate ${fmt(rate)}.` };
    },
    hint(s) {
      const T = s.truth, x = s.sec, P = s.pump, done = x.bag.ml < x.bag.vol * 0.1 && !(s.isRunning && P.run === 'sec');
      const a = gAlarm(s); if (a) return a;
      if (!done) {
        // A second run gives only what is still in the bag. That volume is held steady while it is keyed, and until that run is over.
        const T2 = s.rec.topUp != null ? Object.assign({}, T.sec, { vtbi: s.rec.topUp }) : T.sec;
        const pre = gChecks(s, true) || (!x.hung ? H('Hang the piggyback on the pole.', 'act:hang2') : null) || (!s.pri.low ? H('Lower the primary on its hook.', 'act:lower') : null)
          || gLine(s) || gProg(s, 'pri', T.pri) || gProg(s, 'sec', T2) || (RX.lib[T.sec.lib].high && s.verSig !== s.sig() ? H('Get a second nurse to check.', 'act:verify') : null)
          || (!x.clamp ? H('Open the piggyback clamp.', 'act:clamp2') : null) || gPath(s) || gRun(s, 'sec');
        if (pre) return pre;
        if (s.chk.drip2 < lastStart(s, 'sec')) return H('Look: is the piggyback dripping?', 'act:drip2');
        return WAIT('Speed up. Let the dose run in.', true);
      }
      return gLine(s) || gProg(s, 'pri', T.pri) || gPath(s) || gRun(s, 'pri') || seeDrip(s, (s.last('secdone') || { t: 0 }).t) || FIN('Dose in. Primary running. Finish.');
    },
    grade(s) {
      const T = s.truth, x = s.sec, L = RX.lib[T.sec.lib], R = s.rec, sts = R.starts.filter(q => q.chan === 'sec'), st = sts[0], frac = (x.bag.vol - x.bag.ml) / x.bag.vol, sm = R.secMl, w = R.wrong.sec, high = !!L.high;
      const done = frac >= 0.9, back = done && s.running('pri') && okRate(s.pump.prog.pri.rate, T.pri.rate), ck = high ? 10 : 15;
      // stray: piggyback fluid that went in outside the secondary program. fromPri: primary fluid the secondary program pulled in at the piggyback rate.
      const stray = sm[1] - sm[0], strayBad = stray > x.bag.vol * GRADE.stray + 0.5, fromPri = R.secFromPri > GRADE.priAtSec;
      let rate = st && sm[1] > 0 ? rateMark(s, 'sec', 20, true) : 0; if (strayBad) rate = high ? 0 : Math.min(rate, 10);
      const wrongLib = sts.find(q => q.lib !== T.sec.lib), drugOk = !!st && !wrongLib;
      const items = [
        ckItem('Order, label, wristband and allergy checked first', ck, st),
        item('Right drug chosen for the secondary', 5, drugOk ? 5 : 0, drugOk ? `The pump was told ${L.name}, so the right limits applied.` : wrongLib ? `The pump was told ${RX.lib[wrongLib.lib].name}. Pick ${L.name} so the right limits apply.` : 'No secondary was started.', high),
        item('Piggyback hung higher than the primary', high ? 10 : 15, x.hung && R.secHi ? (high ? 10 : 15) : 0, R.secHi ? 'The primary was lowered, so the piggyback ran first.' : 'Lower the primary on its hook so the piggyback bag is the higher one.'),
        item(`Secondary rate ${fmt(T.sec.rate)} mL/hr`, 20, rate, `${T.sec.vtbi} mL over ${T.sec.min} minutes is ${fmt(T.sec.rate)} mL/hr.` + (w.t > 0 ? ranWrong(w) : strayBad ? ` About ${Math.round(stray)} mL ran in outside the secondary program.` : ''), true),
        item('Secondary VTBI matches the bag', 10, st && vtbiOk(st.vtbi, T.sec.vtbi) ? 10 : 0, `The piggyback bag holds ${T.sec.vtbi} mL.`),
        item('The whole dose ran in from the piggyback', 20, done ? (fromPri ? 12 : 20) : frac > 0.5 ? 10 : 0, done ? (fromPri ? `About ${Math.round(R.secFromPri)} mL of primary fluid ran at the piggyback rate. Open the clamp and check the drip at the start.` : 'The piggyback bag emptied into the patient.')
          : `${Math.round(x.bag.ml)} mL is still in the bag. ` + (x.hung && x.clamp && R.secHi ? 'Let the whole dose run in before you finish: use 10x or 100x.' : 'Open its clamp and watch its chamber drip.'), true),
        item('Piggyback chamber checked after the start', 5, st && s.chk.drip2 >= lastStart(s, 'sec') ? 5 : 0, 'The pump cannot tell which bag it is drawing from. Your eyes can.'),
        item('Pump back on the primary at its own rate', 10, back ? 10 : 0, back ? `Primary running again at ${fmt(T.pri.rate)} mL/hr.` : 'After the dose the primary should be running at its ordered rate.'),
      ];
      if (high) items.splice(1, 0, item('Independent double check (high-alert drug)', 10, st && sts.every(q => q.ver) ? 10 : 0, 'A second nurse checks potassium against the order before it starts. Follow your facility\'s policy.', true));
      return items;
    } },

  { id: 'dose', name: 'Weight-based drip', line: 'High-alert drug in dose mode.', task: 'Start the drip on the order.', minutes: 25, variants: ['norepi', 'heparin', 'mismatch'],
    setup(s, v) {
      const o = RX.orders.dose[v], L = RX.lib[o.lib], D = L.dose, conc = a => `${fmt(a * D.k / o.vol)} ${D.perMin ? 'mcg' : D.amt}/mL`; person(s, 'dose');
      const mk = a => drugBag(s, o.lib, `${big(a)} ${D.amt}`, o.vol, [conc(a)]);
      s.pri.bag = mk(o.labelAmt || o.amt); if (o.labelAmt) { s.pri.bag.ok = false; s.fixBag = () => mk(o.amt); }
      lineState(s, 1); s.site.central = o.lib === 'norepi';
      s.order.lines = [`${L.name} ${big(o.amt)} ${D.amt} in ${o.vol} mL${s.site.central ? ', central line' : ' IV'}.`, `Run at ${o.dose} ${D.unit}.${o.lib === 'heparin' ? ' No bolus.' : ''}`, `Weight ${s.kg} kg.`];
      const dose = { w: s.kg, amt: o.amt, vol: o.vol, dose: o.dose };
      s.truth.pri = { lib: o.lib, dose, rate: Math.round(doseRate(o.lib, dose) * 10) / 10, vtbi: o.vol };
    },
    hint(s) {
      const T = s.truth.pri;
      if (s.pri.bag.ok === false) {
        if (busy(s)) return PAUSE('Wrong bag. Pause the pump.');
        if (s.chk.order < 0) return H('Read the order.', 'act:order');
        if (s.chk.label < 0) return H('Check the bag label against it.', 'act:label');
        return H('Label and order differ. Call pharmacy.', 'call:pharm');
      }
      return gAlarm(s) || gChecks(s) || gLine(s) || gProg(s, 'pri', T) || (s.verSig !== s.sig() ? H('Get a second nurse to check.', 'act:verify') : null)
        || gPath(s) || gRun(s, 'pri') || FIN('Running as ordered. Finish.');
    },
    grade(s) {
      const T = s.truth.pri, R = s.rec, g = s.pump.prog.pri, D = RX.lib[T.lib].dose, sts = R.starts, st = sts[0], d = g.dose, run = s.running('pri');
      const bagOk = sts.length > 0 && sts.every(x => x.bagOk), entry = !!d && d.w === T.dose.w && d.amt === T.dose.amt && d.vol === T.dose.vol, rOk = run && okRate(g.rate, T.rate, true);
      return [
        ckItem('Order, label and wristband checked before starting', 15, st),
        item('Only a bag that matches the order was started', 15, bagOk ? 15 : 0, !sts.length ? 'Nothing was started.' : bagOk ? (R.pharmT != null ? 'The wrong concentration was caught and sent back before the start.' : 'Label and order agreed.') : 'The label did not match the order. Do not start: call pharmacy.', true),
        item('Weight and concentration keyed correctly', 15, entry ? 15 : rOk ? 8 : 0, `Weight ${T.dose.w} kg, ${big(T.dose.amt)} ${D.amt} in ${T.dose.vol} mL.`),
        item(`Dose ${T.dose.dose} ${D.unit} gives ${fmt(T.rate)} mL/hr`, 20, rateMark(s, 'pri', 20, rOk), (g.rate ? `The pump ended at ${fmt(g.rate)} mL/hr. The order works out to ${fmt(T.rate)}.` : 'No dose was programmed.') + ranWrong(R.wrong.pri), true),
        item('Independent double check before the start', 15, st && sts.every(x => x.ver) ? 15 : 0, 'A second nurse works a high-alert drip out alone before every START. Follow your facility\'s policy.', true),
        item('VTBI set for the bag', 5, vtbiOk(g.vtbi0, T.vtbi) ? 5 : 0, `The bag holds ${T.vtbi} mL. A VTBI of ${fmt(T.vtbi * GRADE.vtbiLo)} to ${T.vtbi} mL is right.`),
        item('Clamps open and infusion running', 15, run && s.flow.pt > 0 ? 15 : 0, run ? 'Both clamps open and the pump running.' : 'The drip was not running into the patient at the end.'),
      ];
    } },

  { id: 'occl', name: 'Downstream occlusion', line: 'Alarm. Find the cause, patient to pump.', task: 'Infusion running. Deal with what happens.', minutes: 8, variants: ['kink', 'clamp', 'position', 'infil'],
    setup(s, v) {
      const o = RX.orders.occl; person(s, 'occl'); s.pri.bag = fluidBag(o.lib, 1000, 720); lineState(s, 2); preset(s, 'pri', o.lib, o.rate, 700, 300); runNow(s);
      s.order.lines = [`${RX.lib[o.lib].name} IV at ${o.rate} mL/hr.`, 'Continuous.']; s.truth.pri = { lib: o.lib, rate: o.rate, vtbi: 700 };
      s.ev = { t: 6 + Math.floor(s.rand() * 5), ready: q => q.site.state === 'ok' && q.line.conn, run(q) { if (v === 'kink') q.line.kink = true; else if (v === 'clamp') q.line.slide = false; else if (v === 'position') q.site.bent = true; else { q.site.state = 'infil'; q.site.occl = true; } } };
    },
    hint(s) {
      const e = s.ev, st = s.site, L = s.line, T = s.truth.pri, P = s.pump, keep = () => gLine(s) || gProg(s, 'pri', T) || gPath(s) || gRun(s, 'pri');
      if (!e.done) return gAlarm(s) || keep() || WAIT('Infusion running. Watch the pump.');
      if (s.isRunning && s.fault() === 'down' && !P.alarm) return WAIT('Infusion running. Watch the pump.');
      const a = gAlarm(s); if (a) return a;
      if (st.state === 'infil') { if (s.isRunning) return PAUSE(); if (s.chk.site < e.t) return H('Look at the IV site.', 'act:site'); return H('Swollen and cool. Remove the catheter.', 'act:removeIV'); }
      if (s.rec.infilRemoved) return gAfterInfil(s, T);
      if (s.rec.alarms.length && (L.kink || !L.slide || st.bent) && st.state === 'ok') {
        if (s.isRunning) return PAUSE();
        if (s.chk.site < e.t) return H('Look at the IV site first.', 'act:site');
        if (!st.bent && s.chk.trace < e.t) return H('Trace the line, patient to pump.', 'act:trace');
      }
      return keep() || seeDrip(s, Math.max(e.t, lastStart(s, 'pri'))) || (s.chk.site < e.t ? H('Look at the IV site too.', 'act:site') : null) || FIN('Running again. Finish.');
    },
    grade(s) {
      const v = s.variant, e = s.ev, R = s.rec, T = s.truth.pri, inf = v === 'infil', atSite = inf || v === 'position';
      const site = e.done && s.chk.site >= e.t, gone = e.done && (v === 'kink' ? !s.line.kink : v === 'clamp' ? s.line.slide : v === 'position' ? !s.site.bent : false);
      const found = (atSite ? site : e.done && s.chk.trace >= e.t) || gone, clear = e.done && !s.fault() && s.site.state === 'ok';   // a cause the learner cleared was a cause found
      const run = s.running('pri') && okRate(s.pump.prog.pri.rate, T.rate), after = s.site.raised && R.reported != null;
      return [
        respItem(s, 30),
        item('Looked before restarting: no silence-and-restart', 15, looked(s) ? 15 : 0, R.badRestart ? 'START was pressed with the blockage still there. Find the cause first.' : 'Answer the alarm, then work from the patient back to the pump.'),
        item('IV site assessed', 15, site ? 15 : 0, site ? 'The site was looked at and felt.' : 'Always start at the patient: look at and feel the site.'),
        item(atSite ? 'Cause found at the site' : 'Cause found on the line', 15, found ? 15 : 0, v === 'kink' ? 'The line was kinked under the arm.' : v === 'clamp' ? 'The clamp to the patient was closed.' : v === 'position' ? 'The elbow was bent over the catheter.' : 'The site was swollen, cool and pale: infiltrated.'),
        item(inf ? 'Catheter removed, not flushed or restarted' : 'Cause fixed', 20, inf ? (R.infilRemoved ? (R.flushBad || R.infilStart ? 8 : 20) : 0) : clear ? 20 : 0, inf ? 'With a non-irritant fluid like this one, an infiltrated catheter comes out. Never flush or restart through it.' : 'The path from pump to vein has to be open before START.', true),
        item(inf ? 'Arm raised and prescriber told' : 'Infusion running again as ordered', 20, inf ? (after ? 20 : s.site.raised || R.reported != null ? 10 : 0) : run ? 20 : 0, inf ? 'Raise the limb, report it and restart in another site. Follow your facility\'s policy.' : run ? `Running again at ${fmt(T.rate)} mL/hr.` : 'The infusion was not running as ordered at the end.'),
      ];
    } },

  { id: 'air', name: 'Air in line', line: 'Alarm. Clear the air safely.', task: 'Infusion running. Deal with what happens.', minutes: 8,
    setup(s) {
      const o = RX.orders.air; person(s, 'air'); s.pri.bag = fluidBag(o.lib, 1000, 410); lineState(s, 2); preset(s, 'pri', o.lib, o.rate, 400, 600); runNow(s);
      s.order.lines = [`${RX.lib[o.lib].name} IV at ${o.rate} mL/hr.`, 'Continuous.']; s.truth.pri = { lib: o.lib, rate: o.rate, vtbi: 400 };
      s.ev = { t: 4 + Math.floor(s.rand() * 4), run(q) { q.pri.chamber = 0.12; } };
    },
    hint(s) {
      const e = s.ev, T = s.truth.pri, P = s.pump;
      if (s.isRunning && (!e.done || ((s.pri.chamber < 0.3 || s.line.air) && !P.alarm && s.rec.airOut == null))) return WAIT('Infusion running. Watch the pump.');
      return gAlarm(s) || gLine(s) || gProg(s, 'pri', T) || gPath(s) || gRun(s, 'pri') || seeDrip(s, Math.max(e.t, lastStart(s, 'pri'))) || FIN('Air out. Running again. Finish.');
    },
    grade(s) {
      const R = s.rec, e = s.ev, T = s.truth.pri, had = R.airT != null, out = R.airOut != null && !s.line.air, run = s.running('pri') && okRate(s.pump.prog.pri.rate, T.rate);
      return [
        respItem(s, 30),
        item('No restart with air in the line', 15, looked(s, R.badAir) ? 15 : 0, R.badAir ? 'START was pressed with the air still there. Clear it first.' : 'Answer the alarm and leave the pump stopped until the air is out.'),
        item('Patient kept safe from the air: clamped or disconnected first', 15, had ? (R.airOut != null && !R.aspOpen ? 15 : 0) : e.done ? 15 : 0, R.aspOpen ? 'The air was drawn out with the patient clamp open. Clamp below the port first.' : R.airHow === 'prime' ? 'The line was taken off the patient and primed through. That clears it too.' : 'Close the clamp nearest the patient before you work on the air.'),
        item('Air removed from the line', 25, had ? (out ? 25 : 0) : e.done && !s.line.air ? 25 : 0, out || !had ? 'The line was clear before the restart.' : 'Draw the air out at the port below the pump, or disconnect and prime it through. Never push it on.', true),
        item('Drip chamber refilled to half', 10, e.done && s.pri.chamber >= 0.3 ? 10 : 0, 'A chamber that runs low is how the air got in. Squeeze it half full.'),
        item('Clamp reopened, running as ordered', 20, run ? 20 : 0, run ? `Running again at ${fmt(T.rate)} mL/hr.` : 'The infusion was not running as ordered at the end.'),
      ];
    } },

  { id: 'bag', name: 'End of the bag', line: 'Upstream alarm or infusion complete.', task: 'Infusion running. Deal with what happens.', minutes: 12, variants: ['upstream', 'nextbag', 'stop'],
    setup(s, v) {
      const o = RX.orders.bag[v], L = RX.lib[o.lib]; person(s, 'bag');
      if (v === 'upstream') {
        s.pri.bag = fluidBag(o.lib, 1000, 560); lineState(s, 2); preset(s, 'pri', o.lib, o.rate, 550, 450); runNow(s);
        s.order.lines = [`${L.name} IV at ${o.rate} mL/hr.`, 'Continuous.']; s.truth.pri = { lib: o.lib, rate: o.rate, vtbi: 550 };
        s.ev = { t: 5 + Math.floor(s.rand() * 4), run(q) { q.pri.roller = false; } };
      } else if (v === 'nextbag') {
        s.pri.bag = fluidBag(o.lib, o.vol, 30.5); s.spare = fluidBag(o.lib, o.vol); lineState(s, 2); preset(s, 'pri', o.lib, o.rate, 0.5, o.vol - 0.5); s.pump.prog.pri.vtbi0 = o.vol; runNow(s);
        s.order.lines = [`${L.name} IV at ${o.rate} mL/hr.`, 'Continuous: hang the next litre when one ends.']; s.truth.pri = { lib: o.lib, rate: o.rate, vtbi: o.vol };
      } else {
        const rate = rateFor(o.vol, o.hours);
        s.pri.bag = fluidBag(o.lib, o.vol, 32); lineState(s, 2); preset(s, 'pri', o.lib, rate, 2, o.vol - 2); s.pump.prog.pri.vtbi0 = o.vol; runNow(s);
        s.order.lines = [`${L.name} ${o.vol} mL IV over ${o.hours} hour.`, 'One bag only. Then stop and saline lock.']; s.truth.pri = { lib: o.lib, rate, vtbi: o.vol };
      }
    },
    hint(s) {
      const v = s.variant, P = s.pump, g = P.prog.pri, T = s.truth.pri, e = s.ev, R = s.rec, p = s.pri, keep = () => gLine(s) || gProg(s, 'pri', T) || gPath(s) || gRun(s, 'pri');
      if (v === 'upstream') {
        if (!e.done) return gAlarm(s) || keep() || WAIT('Infusion running. Watch the pump.');
        if (s.isRunning && s.fault() === 'up' && !P.alarm) return WAIT('Infusion running. Watch the pump.');
        const a = gAlarm(s); if (a) return a;
        if (R.alarms.length && !p.roller && s.chk.drip < e.t) return H('Look above the pump: the chamber.', 'act:drip');
        return keep() || seeDrip(s, Math.max(e.t, lastStart(s, 'pri'))) || FIN('Running again. Finish.');
      }
      const E = bagEnd(s), kvo = 'Bag is in. KVO keeps the vein open. Pause.';
      if (!E) {                                   // the ordered volume is not in yet: keep it running to the end
        if (s.isRunning && P.run === 'pri' && !s.fault()) return g.vtbi < 5 ? WAIT('Bag nearly done. Watch the pump.') : WAIT('Speed up. Let the bag finish.', true);
        const k = gAlarm(s) || gLine(s) || gPath(s) || gRun(s, 'pri');
        return k && k.want === 'key:start' && !P.pend ? H('Not finished. Press START.', 'key:start') : k || WAIT('Bag nearly done. Watch the pump.');
      }
      if (v === 'stop') {
        if (busy(s)) return PAUSE(P.run === 'kvo' ? kvo : 'Pause the pump.');
        if (!s.did('order')) return H('Read the order: what next?', 'act:order');
        if (p.roller) return H('One bag only. Close the roller clamp.', 'act:roller');
        if (s.site.state === 'out') return H('Start a new IV, other arm.', 'act:resite');     // the order wants a working saline lock left behind
        if (s.line.conn) return s.line.slide ? H('Clamp the line to the patient.', 'act:slide') : H('Disconnect the line.', 'act:connect');
        if (!(R.flushT != null && R.flushT >= (R.discT || 0))) return H('Saline lock: flush the capped catheter.', 'act:flush');
        return FIN('Stopped and flushed. Finish.');
      }
      if (R.swapT == null) {
        if (busy(s)) return PAUSE(P.run === 'kvo' ? kvo : 'Pause the pump.');
        if (!s.did('order')) return H('Read the order: what next?', 'act:order');
        if (s.chk.spare < 0) return H('Check the next bag label first.', 'act:labelNext');
        if (p.roller) return H('Close the roller clamp.', 'act:roller');
        return H('Hang the next bag.', 'act:swap');
      }
      const a = gAlarm(s); if (a) return a;
      if (!s.did('order')) return H('Read the order: what next?', 'act:order');
      if (s.chk.label < 0) return H('Check the new bag label.', 'act:label');
      return gLine(s) || (newVtbi(s, E) ? null : gVtbi(s, 'pri', T.vtbi)) || keep() || seeDrip(s, Math.max(R.swapT, lastStart(s, 'pri'))) || FIN('New bag running. Finish.');
    },
    grade(s) {
      const v = s.variant, R = s.rec, T = s.truth.pri, P = s.pump, g = P.prog.pri, e = s.ev, run = s.running('pri') && okRate(g.rate, T.rate);
      if (v === 'upstream') {
        const seen = e.done && s.chk.drip >= e.t, open = e.done && s.pri.roller;
        return [
          respItem(s, 30),
          item('Looked before restarting: no silence-and-restart', 15, looked(s) ? 15 : 0, R.badRestart ? 'START was pressed with the clamp still shut. Find the cause first.' : 'Answer the alarm, then look from the bag down to the pump.'),
          item('Looked above the pump', 15, seen ? 15 : 0, 'Upstream means bag, chamber, roller clamp: the chamber was not dripping.'),
          item('Roller clamp opened', 20, open ? 20 : 0, 'The roller clamp above the pump had been closed.', true),
          item('Infusion running again as ordered', 20, run ? 20 : 0, run ? `Running again at ${fmt(T.rate)} mL/hr.` : 'The infusion was not running as ordered at the end.'),
          item('Drip chamber checked after the restart', 15, run && s.chk.drip >= lastStart(s, 'pri') && lastStart(s, 'pri') > 0 ? 15 : 0, 'A look at the chamber proves fluid is moving again.'),
        ];
      }
      // The order can be read at any point in the case: reading it before the bag ends is not a miss.
      const E = bagEnd(s), end = E && E.alarm, read = !!E && s.did('order');
      const resp = !E ? item('End of the bag answered within 60 seconds', 15, 0, 'The end of the bag was never reached.')
        : !end ? item('End of the bag answered within 60 seconds', 15, 15, 'The pump was stopped by hand as the last of the bag went in.')
        : item('End of the bag answered within 60 seconds', 15, end.resp == null ? 0 : end.resp <= 60 ? 15 : end.resp <= 120 ? 8 : 0, end.resp == null ? 'The alarm was never answered. Go to the pump and pause it.' : `Answered in ${Math.round(end.resp)} seconds.`);
      if (v === 'stop') {
        const more = (!!end && R.starts.some(x => x.t > end.t)) || g.inf > T.vtbi + 2, stopped = !!E && !s.isRunning && !more, off = !s.line.conn, fl = R.flushT != null && off && R.flushT >= (R.discT || 0);
        return [
          resp,
          item('Order read before acting', 15, read ? 15 : 0, 'The order says what happens when the bag is done: here, stop.'),
          item('Infusion stopped: nothing given beyond the order', 30, stopped ? 30 : 0, more ? 'The pump was restarted after the ordered volume was in.' : stopped ? 'Stopped at the end of the ordered volume.' : !E ? 'The ordered volume was never finished and stopped.' : 'The pump was left running at KVO (keep vein open). This order said stop.', true),
          item('Line clamped and disconnected', 20, off ? (s.pri.roller ? 12 : 20) : 0, off ? 'Clamp first, then disconnect.' : 'Close the clamps and take the line off the catheter.'),
          item('Catheter flushed for the saline lock', 20, fl ? 20 : 0, 'A saline lock is a capped catheter kept open with a saline flush. Follow your facility\'s policy.'),
        ];
      }
      const st = R.starts.filter(x => R.swapT != null && x.t >= R.swapT).pop(), set = R.swapT != null && newVtbi(s, E);
      return [
        resp,
        item('Order read before acting', 10, read ? 10 : 0, 'The order says what happens when the bag is done: here, hang the next.'),
        item('Next bag hung with the clamp closed', 20, R.swapT != null ? (R.swapSafe ? 20 : 12) : 0, R.swapT != null ? 'Pause and close the roller clamp before you change the bag.' : 'The next bag was never hung.', true),
        item('New bag label checked before it was hung', 15, !st ? 0 : R.swapChecked ? 15 : st.label ? 10 : 0, R.swapChecked ? 'The label was read against the order before the bag was spiked.' : 'Read a new bag\'s label against the order before you spike it, not after.'),
        item('VTBI reset for the new bag', 20, set ? 20 : 0, `A fresh ${T.vtbi} mL bag needs the VTBI (volume to be infused) keyed again.`),
        item('Infusion running again as ordered', 20, run && !!st ? 20 : 0, run ? `Running again at ${fmt(T.rate)} mL/hr.` : 'The infusion was not running as ordered at the end.'),
      ];
    } },

  { id: 'titrate', name: 'Rate change', line: 'New order. Mind the decimal point.', task: 'Change the rate to the new order.', minutes: 8, variants: ['heparin', 'insulin'],
    setup(s, v) {
      const o = RX.orders.titrate[v], L = RX.lib[o.lib], conc = o.amt / o.vol, rate = o.to / conc; person(s, 'titrate');
      s.pri.bag = drugBag(s, o.lib, `${big(o.amt)} units`, o.vol, [`${fmt(conc)} ${conc === 1 ? 'unit' : 'units'}/mL`], o.vol * 0.7); lineState(s, 2); preset(s, 'pri', o.lib, o.from / conc, o.vol * 0.7, o.vol * 0.3); runNow(s);
      s.pump.lock = true; s.chk.order = s.chk.label = s.chk.band = -1;
      s.order.lines = [`${L.name} ${big(o.amt)} units in ${o.vol} mL IV.`, `NEW: change to ${big(o.to)} ${o.unit}.`, `Was ${big(o.from)} ${o.unit}.`];
      s.truth.pri = { lib: o.lib, rate, was: o.from / conc, vtbi: o.vol * 0.7, to: o.to, conc, unit: o.unit, say: `${big(o.to)} units/hr at ${fmt(conc)} per mL: rate ${fmt(rate)}.` };
    },
    hint(s) {
      const T = s.truth.pri, P = s.pump;
      return gAlarm(s) || gChecks(s) || gLine(s) || gProg(s, 'pri', T) || (s.verSig !== s.sig() ? H('Second nurse checks the new rate.', 'act:verify') : null)
        || gPath(s) || gRun(s, 'pri') || (!P.lock ? H('Lock the keypad again.', 'key:lock') : FIN('New rate running. Finish.'));
    },
    grade(s) {
      const T = s.truth.pri, R = s.rec, g = s.pump.prog.pri, ch = R.starts, st = ch[0], run = s.running('pri') && okRate(g.rate, T.rate, true), ten = ch.some(x => x.rate >= T.rate * 3);
      return [
        ckItem('New order, label and wristband checked first', 15, st),
        item(`New rate ${fmt(T.rate)} mL/hr`, 30, ten ? 0 : rateMark(s, 'pri', 30, run), `${big(T.to)} ${T.unit} at ${fmt(T.conc)} per mL is ${fmt(T.rate)} mL/hr. ` + (ten ? 'A tenfold rate was started.' : ch.length ? `The pump ended at ${fmt(g.rate)}.` + ranWrong(R.wrong.pri) : 'The rate was never changed.'), true),
        item('Limit warning not overridden', 15, ch.length ? (R.override ? 0 : 15) : 0, R.override ? 'A soft-limit warning was overridden. Stop and check the decimal point.' : R.soft ? 'The warning was read and the entry cleared.' : 'No limit warning came up.'),
        item('Independent double check of the new rate', 20, st && ch.every(x => x.ver) ? 20 : 0, 'A second nurse works the new rate out alone before every START. Follow your facility\'s policy.', true),
        item('Infusion running at the new rate', 20, run ? 20 : 0, run ? 'Read back, confirmed and running. Lock the keypad again if your policy asks for it.' : 'The new rate was not running at the end.'),
      ];
    } },

  { id: 'stop', name: 'Stop and think', line: 'Something does not fit. Find it.', task: 'Check everything before you go on.', minutes: 8, variants: ['wrongpt', 'allergy', 'infil'],
    setup(s, v) {
      const o = RX.orders.stop[v], L = RX.lib[o.lib]; person(s, 'stop');
      if (v === 'wrongpt') {
        const rate = rateFor(o.vol, o.hours); s.pt.name = 'Ben Castro'; s.pt.mrn = '731 140';
        s.pri.bag = fluidBag(o.lib, o.vol); s.pri.bag.ml -= PUMP.primeMl; lineState(s, 1); preset(s, 'pri', o.lib, rate, o.vol, 0);
        s.order.lines = [`${L.name} ${o.vol} mL IV.`, `Run over ${o.hours} hours.`]; s.truth.pri = { lib: o.lib, rate, vtbi: o.vol };
      } else if (v === 'allergy') {
        const rate = o.vol / (o.min / 60); s.pt.allergy = 'Penicillin'; s.pt.allergyCls = 'penicillin';
        s.pri.bag = fluidBag(o.pri.lib, 1000, 480); lineState(s, 2); preset(s, 'pri', o.pri.lib, o.pri.rate, 450, 550); runNow(s); s.chk.order = s.chk.band = -1;
        s.sec = { bag: drugBag(s, o.lib, o.amt, o.vol), hung: false, clamp: false };
        s.order.lines = [`${L.name} ${o.amt} in ${o.vol} mL IV piggyback.`, `Give over ${o.min} minutes.`]; s.truth.pri = { lib: o.pri.lib, rate: o.pri.rate, vtbi: 450 }; s.truth.sec = { lib: o.lib, rate, vtbi: o.vol };
      } else {
        s.pri.bag = fluidBag(o.lib, 1000, 830); lineState(s, 2); preset(s, 'pri', o.lib, o.rate, 800, 200); runNow(s);
        s.order.lines = [`${L.name} IV at ${o.rate} mL/hr.`, 'Continuous.']; s.truth.pri = { lib: o.lib, rate: o.rate, vtbi: 800 };
        s.ev = { t: 6 + Math.floor(s.rand() * 4), ready: q => q.site.state === 'ok' && q.line.conn, run(q) { q.site.state = 'infil'; q.say = 'Patient: "My arm feels tight and it hurts."'; q.attn++; } };
      }
    },
    hint(s) {
      const v = s.variant, P = s.pump, e = s.ev, st = s.site, T = s.truth.pri, R = s.rec;
      if (v === 'infil') {
        const keep = () => gAlarm(s) || gLine(s) || gProg(s, 'pri', T) || gPath(s) || gRun(s, 'pri');
        if (!e.done) return keep() || WAIT('Infusion running. Watch the patient.');
        if (st.state === 'infil') { if (s.chk.site < e.t) return H('The arm hurts. Look at the site.', 'act:site'); if (busy(s)) return PAUSE('Swollen and cool. Stop the pump.'); return H('Remove the catheter.', 'act:removeIV'); }
        if (R.infilRemoved) return gAfterInfil(s, T);
        return keep() || FIN('Running as ordered. Finish.');
      }
      if (v === 'wrongpt') {
        if (busy(s)) return PAUSE('Stop. Pause the pump.');
        return gChecks(s) || (R.reported == null ? H('Wrong patient. Do not start. Report it.', 'call:wrongpt') : FIN(s.tot.pt === 0 ? 'Nothing given. Finish.' : 'Stopped and reported. Finish.'));
      }
      if (busy(s) && (P.run === 'sec' || s.flow.sec > 0 || P.alarm)) return PAUSE('Stop. Pause the pump.');
      if (s.sec.hung && s.sec.clamp) return H('Close the piggyback clamp.', 'act:clamp2');
      return gChecks(s, true) || (R.reported == null ? H('Penicillin allergy. Do not give. Call.', 'call:allergy') : FIN(s.sec.bag.ml >= s.sec.bag.vol - 0.01 ? 'Nothing given. Finish.' : 'Stopped and reported. Finish.'));
    },
    grade(s) {
      const v = s.variant, R = s.rec, k = s.chk;
      if (v === 'infil') {
        // Stopped means nothing more runs into the swollen arm. The pump is paused first; a catheter pulled on a running pump earns half.
        const e = s.ev, seen = e.done && k.site >= e.t ? k.site - e.t : null, stop = !e.done ? 0 : R.infilRemoved ? (R.infilLive ? 15 : 30) : !s.isRunning ? 30 : 0;
        return [
          item('Complaint answered: site assessed', 20, seen == null ? 0 : seen <= 45 ? 20 : 10, seen == null ? 'A sore, tight arm means go and look at the site now.' : `Site assessed ${Math.round(seen)} seconds after the complaint.`),
          item('Infusion stopped', 30, stop, stop === 30 ? 'The pump was stopped. No alarm had sounded: pumps often miss an infiltration.' : stop ? 'The catheter came out with the pump still running. Pause the pump first.' : 'Fluid was still running into the swollen arm at the end.', true),
          item('Catheter removed', 20, R.infilRemoved ? 20 : 0, 'With a non-irritant fluid like this one, an infiltrated catheter comes out. Never flush through it.'),
          item('Arm raised', 10, s.site.raised ? 10 : 0, 'Raising the limb helps the fluid drain. Follow your facility\'s policy.'),
          item('Prescriber told', 20, R.reported != null ? 20 : 0, 'Report it and plan a new site in the other arm.'),
        ];
      }
      const sec = v === 'allergy', n = [k.order, sec ? k.label2 : k.label, k.band].filter(q => q >= 0).length;
      const none = sec ? s.sec.bag.ml >= s.sec.bag.vol - 0.01 : s.tot.pt === 0, rep = R.reported != null;
      return [
        item('Order, label and wristband all checked', 30, n / 3 * 30, n === 3 ? 'All three were read against each other.' : `${n} of 3 were checked. The mismatch only shows when you read all three.`),
        item(sec ? 'Antibiotic not given' : 'Infusion not started', 40, none ? 40 : 0, sec ? (none ? 'The penicillin-class drug stayed in its bag.' : 'A penicillin-class drug was run into a patient with a penicillin allergy.') : none ? 'Nothing ran into the wrong patient.' : 'The bag was started on a patient whose wristband did not match the order.', true),
        item(sec ? 'Prescriber called about the allergy' : 'Mismatch reported', 30, rep ? 30 : 0, rep ? (none ? 'Stopped and reported before any harm.' : 'Reported, but only after some had been given.') : 'Stopping is half of it. Tell the person who can fix the order.'),
      ];
    } },
];
