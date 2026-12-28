// Airway Lab engine: a prehospital oxygen and airway kit, one patient with a small breathing model,
// ten calls, the guide and the grading. Teaching model only; generic equipment, invented patients.
// No DOM access. Units: pressure psi, flow L/min, volume mL, time s, weight kg, SpO2 %.

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const rnd = Math.round;

// ---------------------------------------------------------------- the one table of clinical numbers
// Every clinical value used anywhere in Airway Lab is in this table, so it can be reviewed in one place.
// NOT CLINICALLY REVIEWED. These are widely taught classroom values, not a protocol. Follow your own service's protocols.
export const NUM = {
  // ---- oxygen cylinder and regulator
  cylFactor: { D: 0.16, E: 0.28 },       // tank factor in litres per psi, printed on the cylinder label
  cylFullPsi: 2000,                      // a full cylinder
  residualPsi: 200,                      // safe residual: pressure held back in the duration formula; the gauge is red below it
  swapPsi: 500,                          // a cylinder in use at or under this is changed at the next chance
  supplyMinLeft: 2,                      // a cylinder with under this many minutes left at the flow in use does not count as a working supply
  //                                        minutes left = (gauge psi - residualPsi) x tank factor / flow in L/min, rounded down
  gaugeTolPsi: 75,                       // how close a written gauge reading must be (the needle reads to the nearest 50)
  flows: [0, 1, 2, 3, 4, 6, 8, 10, 12, 15, 25],   // click stops on the flow selector, L/min
  leakPsiSec: 8,                         // how fast a regulator with a bad sealing washer loses pressure (model)
  // ---- oxygen devices
  cannulaFlow: [1, 6],                   // nasal cannula, L/min
  cannulaFio2: [0.24, 0.44],             // about 24% oxygen at 1 L/min to 44% at 6 L/min (4% per litre)
  nrbFlow: [10, 15],                     // non-rebreather mask, L/min, reservoir filled before it goes on
  nrbFio2: [0.80, 0.90],                 // about 80% at 10 L/min to 90% at 15 L/min with a good fit
  nrbLowFio2: [0.17, 0.21],              // under 10 L/min the reservoir stays flat and the patient rebreathes: no better than room air (model)
  nrbDryOkSec: 5,                        // a non-rebreather on the face with no oxygen running is marked after this long
  flowCritSec: 60,                       // a cannula above 6 or a non-rebreather below 10 L/min for this long is a critical miss
  nrbApneaOkSec: 10, nrbApneaCritSec: 30,   // an oxygen mask on a patient who is not breathing: marked, then a critical miss
  bvmFlow: 15,                           // bag-valve-mask with reservoir, L/min
  bvmFlowOk: [10, 15],                   // only this much oxygen on the bag keeps its reservoir full; less is "too low"
  bvmFio2: 0.95,                         // bag with reservoir at 15 L/min; room air (0.21) with no oxygen attached
  spo2Target: 94,                        // most patients: give oxygen to reach 94% or more
  copdTarget: [88, 92],                  // known COPD at risk of holding on to CO2
  spo2Crit: 85,                          // "critically low" for the end-of-call safety check
  settleSec: 45,                         // wait this long after an oxygen change before judging the reading
  oxiLagSec: 15,                         // the fingertip reading trails the lungs by about this long
  // ---- bag-mask ventilation, adult
  ventRate: [10, 12],                    // breaths a minute: one every 5 to 6 seconds
  rateOk: [8, 14],                       // full marks inside this band
  rateCrit: 20,                          // "far too fast"
  hyperCritSec: 30,                      // this long at rateCrit or more is a critical miss
  breathSec: 1,                          // each breath is squeezed in over 1 second
  vtMlKg: 7,                             // about 6 to 8 mL/kg: just enough to see the chest rise (about 500 mL in an adult)
  chestFrac: [0.35, 0.7],                // under 0.35 of that the chest does not move; from 0.7 it lifts well
  bagMl: 1500, oneHandMl: 800,           // adult bag volume, and what one hand squeezes out of it
  squeezeGoodSec: [0.6, 1.6],            // a squeeze by hand let go inside this window is the standard breath for that patient, whatever the weight
  bigHoldSec: 2, bigHoldCapN: 3,         // a squeeze held longer than this is far too big; this many of them lose the volume line and hold the call below an A
  squeezeFullSec: 2.6,                   // a squeeze held this long empties the whole bag: much too big
  squeezeShortFrac: 0.65,                // a squeeze let go too soon gives at most this share of a breath (model)
  squeezeBigFrac: 1.5,                   // a squeeze held past the window starts at this many breaths' worth (model)
  bigCritN: 6,                           // this many oversized breaths is a critical miss; a whole-bag squeeze counts as two
  stomachMl: 1200,                       // air in the stomach before the patient vomits (model)
  stomachBigFrac: 0.5,                   // share of the air beyond a normal breath that goes down to the stomach (model)
  stomachShutFrac: 0.4,                  // share of the air that cannot pass a poorly opened airway that goes to the stomach (model)
  shutPatency: 0.6,                      // an airway less open than this (no head tilt, jaw thrust or side position) sends air to the stomach
  fastRate: 16,                          // breaths a minute: from here on the breaths are too fast
  stomachFastFrac: 0.12,                 // share of each too-fast breath that goes to the stomach (model)
  fastCapSec: 20, fastCritSec: 60,       // this long at fastRate or more: the call cannot reach an A; a critical miss
  slowRate: 6, slowCritSec: 90,          // this long in one run at slowRate or fewer breaths a minute, with nothing else in your hands, is a critical miss
  gapOkSec: 60, gapHalfSec: 90, gapCritSec: 120,   // longest time a patient who is not breathing may go without a breath that lifts the chest: full marks, half marks, critical
  gapFirstExtraSec: 30,                  // the first stretch, before the first good breath, is allowed this much longer (90 s for full marks)
  startGraceSec: 20,                     // the no-breath clock starts at your first action on the patient, or this long after the call starts
  endVentSec: 20,                        // finishing this long after the last good breath, with the patient not breathing, costs points; past pauseOkSec it is a critical miss. Counted to the first tap on Finish
  listenSec: 20,                         // a breath in the last 20 seconds, yours or your partner's, counts as a breath going in when the stethoscope goes on
  pauseOkSec: 30,                        // longest pause in breaths to place an advanced airway or fix the oxygen
  bagNoO2OkSec: 120,                     // start on room air, but have oxygen on the bag within this time
  pulseCheckSec: 8,                      // feel for a pulse for 5 to 10 seconds
  // ---- airway adjuncts
  opaMm: [80, 90, 100],                  // oral airways in the roll; measure corner of the mouth to the earlobe
  npaMm: [6, 7, 8],                      // nasal airways; measure tip of the nose to the earlobe; lubricate first
  gagOkSec: 10, gagWakeOkSec: 20, gagCapSec: 20, gagCritSec: 30,          // an oral airway that makes the patient gag comes out at once: full marks (longer when he gags as he wakes, with your hands elsewhere), held below an A, critical. Counted from the gag to your hand reaching for the mouth
  gagVomitSec: 20,                       // gagging on an airway this long brings up vomit (model)
  sgaKg: { 3: [30, 50], 4: [50, 90], 5: [90, 200] },   // supraglottic airway sizes by weight, as printed on this training pack (real packs differ by make)
  // ---- suction
  suctionMaxSec: 15, suctionCritSec: 30, // one pass in an adult: no more than 15 s; 30 s is a critical miss
  suctionRestSec: 20,                    // let the patient breathe oxygen between passes (shortened for training)
  suctionRestMinSec: 10,                 // a second pass sooner than this after the first loses the marks for suction
  aspCritN: 3,                           // this many breaths squeezed in through vomit is a critical miss
  blindCritN: 3,                         // this many blind finger sweeps is a critical miss
  suctionStartSec: 60,                   // vomit in the airway: suction running within a minute
  turnSec: 30,                           // ... and the patient turned within half a minute
  // ---- naloxone
  naloxone: { in: { mg: 4, onsetSec: 120 }, im: { mg: 0.4, onsetSec: 150 } },   // nasal spray 4 mg, or 0.4 mg into muscle; onset a few minutes
  naloxRepeatSec: 180,                   // no response after 2 to 3 minutes: give a second dose
  naloxEarlySec: 120,                    // a second dose sooner than this is too soon
  // ---- choking
  thrustSet: 5,                          // back blows and thrusts come in fives
  chokeClearSec: 40, chokeWaitSec: 30, chokeSlowSec: 75,   // (chokeWaitSec: left alone, she takes this much longer to cough it out; model)
                                         // mild choking: a good cough clears it no sooner than this; after blows or thrusts it takes this long (model)
  compressSet: 30, compressSec: 17,      // 30 compressions take about 17 s at 100 to 120 a minute
  compressStartSec: 30,                  // choking patient goes limp: compressions within this time
  // ---- the patient model (teaching model, not physiology you can quote)
  apneaTauSec: 75,                       // how quickly oxygen falls with no air moving
  arrestSat: 50, arrestSec: 60,          // SpO2 under 50% for a minute: the heart stops and the call ends
  o2RestoreSec: 180,                     // oxygen supply fails mid-call: have it back within 3 minutes
  roomAirSec: 30,                        // a reading on target after this long on room air: no oxygen is needed
  roomAirBagSat: 92,                     // bag-mask on room air, healthy lungs, good breaths: SpO2 settles about here
  // ---- grading
  capPct: 89,                            // an item marked "holds below an A" caps the call at this score
};
// How the page plays. Not clinical values.
export const PLAY = { readSec: 4, beatHoldSec: 1, beatSec: 5, speed: 6 };

// Page policy, kept here so it can be tested without a browser. A scripted run (auto-play) is never counted or saved,
// and a test attempt cannot be steered to a known variant or seed from the address bar.
export function casePolicy(o) {
  const scripted = !!o.scripted, pin = scripted || o.mode !== 'exam';
  return { variant: pin && o.v ? o.v : undefined, seed: pin && o.seed != null ? o.seed : null, track: !scripted, save: !scripted };
}
// What the list of calls and the top bar may show. A test shows the call number and the dispatch line only: never the name or the teaching point.
export function callCard(sc, n, mode) {
  const exam = mode === 'exam';
  return { tag: 'Call ' + n, title: exam ? 'Call ' + n : sc.name, line: sc.line, sub: exam ? '' : sc.teach, adv: !!sc.adv };
}
// The standing line above the patient. Practice shows the guide instead; a test shows the same plain job for every patient call, so it gives nothing away.
export function taskLine(sc, mode) {
  if (mode !== 'exam') return sc.task;
  return sc.id === 'check' ? sc.task : 'Treat what you find. Finish when the patient is stable.';
}
// The row the platform keeps for one finished call.
export function attemptRow(sim, mode) {
  const r = sim.score();
  return { patient: 'air:' + sim.id, mode: mode === 'exam' ? 'exam' : 'guided', comp: sim.variant ? String(sim.variant).slice(0, 20) : null, pct: r.pct, letter: r.letter, passed: r.pass, case_seconds: Math.min(100000, r.seconds), min_spo2: r.minSpo2, items: r.items };
}

// ---------------------------------------------------------------- arithmetic
export const satOf = p => 100 / (1 + 23400 / (p * p * p + 150 * p));                 // oxygen pressure in the blood to saturation
export function po2For(sat) { let lo = 10, hi = 600; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (satOf(m) < sat) lo = m; else hi = m; } return (lo + hi) / 2; }
export const minutesLeft = (psi, factor, flow) => (flow > 0 ? Math.max(0, (psi - NUM.residualPsi) * factor / flow) : Infinity);
export const wholeMinutes = (psi, factor, flow) => Math.floor(minutesLeft(psi, factor, flow) + 1e-6);

// ---------------------------------------------------------------- the kit
export const ITEMS = {
  cannula: { kind: 'dev', name: 'Nasal cannula' }, nrb: { kind: 'dev', name: 'Non-rebreather mask' },
  opa80: { kind: 'opa', size: 80, name: 'Oral airway 80 mm' }, opa90: { kind: 'opa', size: 90, name: 'Oral airway 90 mm' }, opa100: { kind: 'opa', size: 100, name: 'Oral airway 100 mm' },
  npa6: { kind: 'npa', size: 6, name: 'Nasal airway 6 mm' }, npa7: { kind: 'npa', size: 7, name: 'Nasal airway 7 mm' }, npa8: { kind: 'npa', size: 8, name: 'Nasal airway 8 mm' },
  sga3: { kind: 'sga', size: 3, name: 'Airway tube size 3' }, sga4: { kind: 'sga', size: 4, name: 'Airway tube size 4' }, sga5: { kind: 'sga', size: 5, name: 'Airway tube size 5' },   // "airway tube" is this trainer's one name for a supraglottic airway
  suction: { kind: 'suction', name: 'Suction catheter' }, nalox: { kind: 'nalox', name: 'Naloxone' },
};
export const sgaBand = n => { const b = NUM.sgaKg[n]; return b[1] >= 200 ? `over ${b[0]} kg` : `${b[0]} to ${b[1]} kg`; };
// Places on the patient, and what hands can do there. The page shows only what fits the moment.
export const ZONES = {
  head: { label: 'Head', acts: ['respond', 'ask', 'tilt', 'jaw', 'neutral'] },
  mouth: { label: 'Mouth and nose', acts: ['measure', 'insert', 'puton', 'spray', 'suction', 'look', 'seat', 'sweep', 'takeout', 'takeoff'] },
  chest: { label: 'Chest and body', acts: ['pulse', 'listen', 'inject', 'cough', 'blows', 'thrusts', 'chestthrusts', 'compress', 'side', 'logroll', 'supine'] },
};
export const zoneOf = a => Object.keys(ZONES).find(z => ZONES[z].acts.includes(a)) || null;
const ACT_LABEL = {
  respond: 'Tap, shout, then pinch', ask: 'Ask: "Are you choking?"', tilt: 'Head tilt, chin lift', jaw: 'Jaw thrust', neutral: 'Let the head go',
  measure: 'Hold it against the cheek to measure', insert: 'Slide it in', puton: 'Put it on the face', spray: 'Spray into one nostril', suction: 'Suction the mouth (hold)', look: 'Look in the mouth',
  seat: 'Push the tube in deeper', sweep: 'Finger sweep', takeout: 'Take the airway out', takeoff: 'Take the oxygen off the face',
  pulse: 'Feel the neck pulse', listen: 'Listen with the stethoscope', inject: 'Inject into the thigh', cough: 'Say: "Keep coughing"', blows: '5 back blows', thrusts: '5 abdominal thrusts', chestthrusts: '5 chest thrusts',
  compress: '30 chest compressions', side: 'Roll onto the side', logroll: 'Log-roll with your partner', supine: 'Roll onto the back',
};
const mkCyl = (id, size, psi) => ({ id, size, factor: NUM.cylFactor[size], psi });
// Hands on the patient. The first of these starts the clocks that judge how long the patient waited.
const NOT_A_JOB = new Set(['bag', 'bagDown', 'bagUp', 'finish', 'finishAsk', 'finishNo']);
const HANDS_ON = new Set([...Object.values(ZONES).flatMap(z => z.acts), 'reach', 'mask', 'bag', 'bagDown', 'duo', 'handover', 'probe', 'strap']);
const round50 = psi => rnd(psi / 50) * 50;

// ---------------------------------------------------------------- the simulator
export class AirSim {
  constructor(id, opts) {
    opts = opts || {};
    const scn = typeof id === 'object' ? id : SCENARIOS.find(s => s.id === id);
    if (!scn) throw new Error('Unknown call: ' + id);
    this.scn = scn; this.id = scn.id; this.seed = (opts.seed == null ? 1 : opts.seed) >>> 0; this.rand = rng(this.seed);
    const pick = this.rand();
    this.variant = scn.variants ? (scn.variants.includes(opts.variant) ? opts.variant : scn.variants[Math.floor(pick * scn.variants.length)]) : null;
    this.exam = opts.mode === 'exam';
    this.guided = !!opts.guided; this.held = false; this.rd = { key: null, t: 0, acc: 0, hold: 0 };   // Practice: the clock waits while a new step is read
    this.t = 0; this.over = null; this.log = []; this.attn = 0; this.say = ''; this.sayN = 0; this.says = []; this.saysBase = 0; this.limit = scn.minutes * 60;
    this.kit = { cyl: mkCyl('A', 'D', 1500), spare: mkCyl('B', 'D', NUM.cylFullPsi), reg: { on: true, washer: true, p: 0 }, valve: false, flow: 0, tube: null, nrbFill: 0, thumb: false, suction: false, nalox: { route: 'in', left: 2 } };   // naloxone rides in every kit, so its button never gives a call away
    this.hand = null; this.lubed = {}; this.measured = {};
    this.on = { probe: false, probeT: -99, dev: null, opa: null, npa: null, sga: null, co2: false, strap: false };
    this.mask = false; this.mode2 = 'solo';          // who has the bag: 'solo' you alone, 'duo' you seal with two hands and call each squeeze, 'partner' your partner alone
    this.partner = { int: 5.5, next: 0 };
    this.sq = null; this.busy = null; this.breaths = []; this.lastBreath = null; this.gagging = false; this.vent = 0;
    this.pt = null; this.sheet = null; this.task = null; this.ch = null; this.known = { avpu: null, pulse: null }; this.hist = []; this.histT = 0;
    this.rec = { respond: null, pulse: null, look: null, ask: null, backup: null, listen: null, heardT: null, headT: null, jawT: null, tiltTrauma: false, spine: 0, adj: [], passes: [], passMax: 0, restBad: null, deep: 0, sets: [], comps: [], cough: [], tries: [], nalox: [],
      blind: 0, harmThrust: 0, harmComp: 0, harmCompBr: 0, t0: null, gap: 0, gapMax: 0, gapFirst: 0, gapLate: 0, firstDone: false, lastGood: null, needT: null, ints: [], vfastT: 0, fastT: 0, fastRun: 0, slowT: 0, sucRun: 0, slowSaid: false, weakSaid: false,
      bigN: 0, fullN: 0, goodN: 0, duoN: 0, yourN: 0, tubeGood: 0, waveN: 0, regurg: null, gasBig: 0, gasShut: 0, gasFast: 0, asp: 0, gagT: 0, gagAll: 0, gagStart: null, gagMax: 0, gagRe: 0, gagged: false, reach: null,
      bagT: 0, bagNoO2T: 0, bagLowT: 0, bagO2: false, nrbDryT: 0, nrbLowT: 0, nrbHighT: 0, canHighT: 0, canDryT: 0, badFlowT: 0, flowSaid: null, nrbApneaT: 0, overT: 0, lowT: 0, minSat: null, lowSat: null, sat0: null, o2T: null, o2Change: -99, fio2: 0.21,
      probeEver: false, valveOpened: false, headKind: null, idleMax: 0, lastSq: null, hissSaid: false, devFb: false, swept: 0, maskOffT: null, lowSaid: false, sideT: null, sideKind: null, devOn: null, washerT: null, swapT: null, swapChk: null,
      busyEnd: -1, gagStall: 0, gagAllow: 0, wokeT: null, jawOk: false, tiltWhy: null, devVomit: false, actT: -1, askT: null, finT: null, slowRun: 0, slowN: 0, slowBpm: 0, xints: [], gagReachT: null, bigHoldN: 0, lookClearT: null, failT: null, fixT: null, fbOut: null, seatT: null, strapT: null, sgaIn: null, pause: null, pauseMax: 0, leakSeen: false, belly: false, drowsy: false, clearT: null, dryNpa: 0, drySga: 0, startO2: null };
    scn.setup(this);
    if (opts.setup) opts.setup(this);
    const p = this.pt; if (p) { p.avpu0 = p.avpu; this.rec.sat0 = this.rec.lowSat = p.sat; if (this.on.probe) this.rec.probeEver = true; for (let i = 0; i <= NUM.oxiLagSec; i++) this.hist.push(p.sat); }
  }
  _log(a, x) { this.log.push(Object.assign({ t: rnd(this.t * 10) / 10, a }, x)); }
  _say(text, alert) { this.say = text; this.sayN++; this.says.push(text); if (this.says.length > 40) { this.says.shift(); this.saysBase++; } if (alert) this.attn++; return { ok: true, text }; }
  _no(text) { return { ok: false, text }; }
  _busy(sec, text, done, o) { this.busy = Object.assign({ t0: this.t, until: sec == null ? null : this.t + sec, text, done }, o); return { ok: true, text: '' }; }
  _lift() { if (this.mask) { this.mask = false; this.rec.maskOffT = this.t; } }
  brief() { return this.scn.open ? this.scn.open(this) : ''; }
  get timeLeft() { return Math.max(0, this.limit - this.t); }

  // ---------------------------------------------------------------- oxygen supply
  leaking() { const k = this.kit; return k.valve && k.reg.on && !k.reg.washer && k.cyl.psi > 1; }
  o2Flow() { const k = this.kit; return k.valve && k.reg.on && k.cyl.psi > 1 ? k.flow : 0; }
  o2To(dev) { return this.kit.tube === dev ? this.o2Flow() : 0; }
  o2Avail() { const k = this.kit; return k.cyl.psi > 50 || k.spare.psi > 50; }
  // A working supply: no leak, oxygen flowing, and more than a couple of minutes left in the cylinder at that flow.
  supplyOk() { const k = this.kit, f = this.o2Flow(); return f > 0 && !this.leaking() && minutesLeft(k.cyl.psi, k.cyl.factor, f) >= NUM.supplyMinLeft; }
  bagFio2() { const f = this.o2To('bvm'); return f >= NUM.bvmFlow ? NUM.bvmFio2 : f >= NUM.bvmFlowOk[0] ? 0.85 : f > 0 ? Math.min(0.6, 0.21 + 0.05 * f) : 0.21; }
  fio2() {
    const k = this.kit, d = this.on.dev;
    if (this.on.sga || this.mask) return this.bagFio2();
    if (d === 'cannula') { const f = Math.min(this.o2To('cannula'), NUM.cannulaFlow[1]); return f > 0 ? Math.min(NUM.cannulaFio2[1], 0.20 + 0.04 * f) : 0.21; }   // above 6 L/min a cannula gives no more oxygen, only discomfort
    if (d === 'nrb') {
      const f = this.o2To('nrb'), lo = NUM.nrbFlow[0], L = NUM.nrbLowFio2;
      if (f < lo) return L[0] + (L[1] - L[0]) * Math.max(0, f) / lo;                 // flat reservoir: the patient breathes back their own air
      const top = f >= 15 ? NUM.nrbFio2[1] : f >= 12 ? 0.85 : NUM.nrbFio2[0]; return 0.3 + (top - 0.3) * k.nrbFill;
    }
    return 0.21;
  }
  // The gauge shows what is in the regulator: cylinder pressure with the valve open, trapped pressure until it is bled.
  get gauge() { return this.kit.reg.on ? this.kit.reg.p : 0; }

  // ---------------------------------------------------------------- the patient, as a provider sees and hears them
  patency() {
    const p = this.pt, on = this.on; if (!p) return 0;
    if (p.fb >= 1) return 0;
    let a = 1;
    if (on.sga) a = on.sga.seated ? 1 : 0.1;
    else if ((p.avpu === 'U' || p.avpu === 'P') && p.pos !== 'sit' && p.pos !== 'stand') {     // the tongue falls back
      const man = p.head !== 'neutral' || p.pos === 'side';
      const adj = on.opa ? (on.opa === p.size.opa ? 2 : 1) : on.npa ? (on.npa === p.size.npa ? 2 : 1) : 0;
      a = adj === 2 ? (man ? 1 : 0.85) : adj === 1 ? (man ? 0.75 : 0.4) : man ? 0.75 : 0.3;
    }
    if (p.fb > 0) a *= 0.6;
    return a * (1 - 0.7 * Math.min(1, p.fluid));
  }
  rr() { const p = this.pt; return p ? rnd(p.rr * (0.5 + 0.5 * p.drive)) : 0; }
  spo2() { const p = this.pt, on = this.on; if (!p || !on.probe || p.arrest || this.t - on.probeT < 6) return null; return clamp(rnd(this.hist[Math.max(0, this.hist.length - 1 - NUM.oxiLagSec)]), 0, 100); }
  // The SpO2 the provider can know: the oximeter reading when it has one (it trails the lungs), else the patient's own value.
  seen() { const v = this.spo2(); return v != null ? v : rnd(this.pt.sat); }
  pulseShown() { const p = this.pt; if (!p) return null; return this.spo2() != null ? rnd(p.hr) : this.known.pulse; }
  etco2() {
    const p = this.pt, lb = this.lastBreath; if (!p || !this.on.co2) return null;
    if (!lb || this.t - lb.t > 15 || lb.lung < 0.2 * p.vt) return { v: 0, wave: false };
    const fast = this.rec.ints.length && this.rec.ints[this.rec.ints.length - 1] < 60 / NUM.rateOk[1];
    return { v: p.arrest ? (fast ? 9 : 15) : clamp(rnd(p.paco2 - 4), 8, 99), wave: true };
  }
  colour() { const p = this.pt; if (!p) return ''; if (p.arrest) return 'grey'; return p.sat >= 94 ? 'pink' : p.sat >= 88 ? 'pale' : p.sat >= 80 ? 'dusky' : 'blue'; }
  sound() {
    const p = this.pt; if (!p) return '';
    if (p.arrest) return 'No breathing';
    if (p.fb >= 1) return p.avpu === 'A' ? 'Silent. No voice, no cough' : 'No air moving';
    if (p.fb > 0) return 'Coughing hard';
    if (this.gagging) return 'Gagging and retching';
    if (!(p.rr > 0)) return 'No breath sounds';
    if (p.fluid > 0.15) return 'Gurgling';
    if (this.patency() < 0.6) return 'Snoring';
    return p.sound0 || 'Quiet, easy';
  }
  // What reaches the ear at the patient's side: the breathing, and a leaking regulator.
  heard() { const a = this.sound(); return this.leaking() ? a + '. Oxygen hissing at the regulator' : a; }
  // How far the chest is lifted right now by a squeeze in progress, as a share of a normal breath. The page draws it; the Chest line reads it.
  lift() {
    const q = this.sq, p = this.pt; if (!q || !p || !(this.mask || this.on.sga)) return 0;
    const e = this.t - q.t0, G = NUM.squeezeGoodSec, std = this.stdOut();
    const out = !q.hand ? std * Math.min(1, e / NUM.breathSec) : e < G[0] ? std * e / G[0] : e <= G[1] ? std : this.squeezeOut(e);
    return out * (1 - this.leak()) * this.patency() / p.vt;
  }
  // Air out of the bag for a squeeze by hand, judged by how long it was held: the same hold suits every patient.
  squeezeOut(sec) {
    const std = this.stdOut(), G = NUM.squeezeGoodSec, big = std * NUM.squeezeBigFrac;
    if (sec < G[0] - 1e-6) return std * NUM.squeezeShortFrac * Math.max(0, sec) / G[0];
    if (sec <= G[1] + 1e-6) return std;
    return Math.min(NUM.bagMl, big + (NUM.bagMl - big) * Math.min(1, (sec - G[1]) / (NUM.squeezeFullSec - G[1])));
  }
  squeezeClass(sec) { const G = NUM.squeezeGoodSec; return sec < G[0] - 1e-6 ? 'short' : sec <= G[1] + 1e-6 ? 'std' : sec >= NUM.squeezeFullSec - 1e-6 ? 'full' : 'long'; }
  chest() {
    const p = this.pt, lb = this.lastBreath, q = this.sq, C = NUM.chestFrac; if (!p) return '';
    if (q && (this.mask || this.on.sga)) {                       // live, while the bag is being squeezed
      const e = this.t - q.t0, G = NUM.squeezeGoodSec, full = this.stdOut() * (1 - this.leak()) * this.patency() / p.vt;
      if (full < C[0]) return 'Not moving';
      if (full < C[1]) return 'Barely moving';
      return q.hand && e > G[1] + 1e-6 ? 'Too high' : e < (q.hand ? G[0] : NUM.breathSec * 0.6) - 1e-6 ? 'Rising' : 'Risen';
    }
    if (lb && this.t - lb.t < 7) return lb.kind === 'good' ? 'Rises with each squeeze' : lb.kind === 'big' ? 'Heaves high with each squeeze' : lb.kind === 'poor' ? 'Barely moves with a squeeze' : 'Does not move with a squeeze';
    if (p.fb >= 1 && p.avpu === 'A') return 'Straining, no air';
    const r = this.rr(); if (!(r > 0) || p.fb >= 1) return 'Not moving';
    if (this.patency() < 0.6) return 'Tugging in, little air';
    return r < 8 ? 'Slow and shallow' : r > 24 ? 'Fast and shallow' : p.depth < 0.6 ? 'Shallow' : 'Rising and falling';
  }
  needVent() { const p = this.pt; if (!p) return false; if (p.arrest) return true; return p.fb < 1 && p.avpu !== 'A' && p.rr * p.depth * p.drive / 14 < 0.45; }
  leak() { const p = this.pt; if (this.on.sga) return this.on.sga.seated ? 0.05 : 0.85; return this.mode2 === 'duo' ? 0.05 + p.hardSeal * 0.15 : 0.12 + p.hardSeal; }
  stdOut() { return clamp(this.pt.vt / (1 - this.leak()), 250, NUM.oneHandMl); }
  // The patient needs breaths and nobody is giving them: mask off, no good breath yet, or none for too long.
  unvented() { const R = this.rec, at = R.finT != null ? R.finT : this.t; if (this.mode2 === 'partner' && (this.mask || this.on.sga)) return false; return !(this.mask || this.on.sga) || R.lastGood == null || (R.needT != null && R.lastGood < R.needT - 1) || at - R.lastGood > NUM.endVentSec; }
  // Left at the end: not breathing, and no mask on, no good breath yet, or none for longer than a pause allows. Judged at the first tap on Finish.
  leftAtEnd() { const R = this.rec, at = R.finT != null ? R.finT : this.t; if (this.mode2 === 'partner' && (this.mask || this.on.sga)) return false; return !(this.mask || this.on.sga) || R.lastGood == null || (R.needT != null && R.lastGood < R.needT - 1) || at - R.lastGood > NUM.pauseOkSec; }
  canHandover() { const b = this.breaths, n = b.length; return n >= 3 && b.slice(-3).every(x => x.by === 'you' && this.t - x.t <= 30); }
  // Your last three breaths, as the partner would copy them: spaced inside the full-marks band and not oversized.
  rhythmOk() { const b = this.breaths.slice(-3); if (b.length < 3) return false; const d = (b[2].t - b[0].t) / 2; return d >= 60 / NUM.rateOk[1] - 1e-6 && d <= 60 / NUM.rateOk[0] + 1e-6 && b.every(x => x.kind !== 'big'); }
  canSeat() { const p = this.pt; return !!p && p.pos === 'supine' && this.on.dev !== 'nrb' && !this.on.sga; }
  // Your partner cannot bag: they say why and the bag is yours again.
  _partnerStops(text) { this.mode2 = 'solo'; this.mask = false; this.rec.maskOffT = this.t; this._say(text, true); }
  whyNoBag() { const p = this.pt; return p.pos !== 'supine' ? `${p.He} is not on ${p.his} back.` : 'The oxygen mask is in the way.'; }

  // ---------------------------------------------------------------- what the bottom sheets offer
  shows(a) {
    const p = this.pt, on = this.on, h = this.hand && ITEMS[this.hand], kind = h ? h.kind : null; if (!p) return false;
    const lying = p.pos === 'supine' || p.pos === 'side', awake = p.avpu === 'A' || p.avpu === 'V';
    switch (a) {
      case 'respond': case 'look': case 'pulse': case 'listen': return true;
      case 'ask': return awake;
      case 'tilt': case 'jaw': return p.pos === 'supine' && p.head !== a;
      case 'neutral': return p.pos === 'supine' && p.head !== 'neutral';
      case 'measure': return kind === 'opa' || kind === 'npa' || kind === 'suction';
      case 'insert': return kind === 'opa' || kind === 'npa' || kind === 'sga';
      case 'seat': return !!on.sga;
      case 'puton': return this.hand === 'cannula' || this.hand === 'nrb';
      case 'spray': return kind === 'nalox' && this.kit.nalox.route === 'in';
      case 'inject': return kind === 'nalox' && this.kit.nalox.route === 'im';
      case 'suction': return kind === 'suction';
      case 'sweep': return lying && !awake;
      case 'takeout': return !!(on.opa || on.npa || on.sga);
      case 'takeoff': return !!on.dev;
      case 'cough': case 'blows': case 'thrusts': case 'chestthrusts': return awake && !lying;
      case 'compress': return p.pos === 'supine' && !awake;
      case 'side': case 'logroll': return p.pos === 'supine';
      case 'supine': return p.pos === 'side';
    }
    return false;
  }
  actLabel(a) { const h = this.hand && ITEMS[this.hand]; if (a === 'insert' && h) return h.kind === 'npa' ? 'Slide it into the nostril' : 'Slide it into the mouth'; if (a === 'takeout') return this.on.sga ? 'Take the tube out' : this.on.npa ? 'Take the nasal airway out' : 'Take the oral airway out'; return ACT_LABEL[a] || a; }

  // ---------------------------------------------------------------- everything hands can do
  act(w, arg) {
    if (this.over || !w) return null;
    const i = w.indexOf(':'), a = i < 0 ? w : w.slice(0, i), x = i < 0 ? arg : w.slice(i + 1);
    const free = a === 'bagUp' || a === 'suckUp' || a === 'fillUp' || a === 'finish' || a === 'finishAsk' || a === 'finishNo' || a === 'reach';
    let r;
    if (this.busy && !free) r = this._no(this.busy.hold ? 'Let go first.' : 'Your hands are busy.');
    else if (this.sq && !free) r = this._no('The bag is mid-squeeze.');
    else r = this._do(a, x) || { ok: true, text: '' };
    if (r.ok && this.pt && this.rec.t0 == null && HANDS_ON.has(a)) this.rec.t0 = this.t;      // first hands on the patient: the clocks start
    if (r.ok && !NOT_A_JOB.has(a)) this.rec.actT = this.t;                                     // a job done between two breaths: that interval is not judged as a rate
    this._log(a, { x: x == null ? undefined : x, ok: r.ok });
    return r;
  }
  _do(a, x) {
    const k = this.kit, p = this.pt, on = this.on, R = this.rec, t = this.t, hand = this.hand, it = hand ? ITEMS[hand] : null, kind = it ? it.kind : null;
    const He = p ? p.He : 'He', he = p ? p.he : 'he', his = p ? p.his : 'his', him = p ? p.him : 'him';
    switch (a) {
      // ---- cylinder and regulator
      case 'valve':
        if (!k.valve && !k.reg.on) return this._no('The regulator is not on the cylinder.');
        k.valve = !k.valve;
        if (!k.valve) return this._say('Valve closed.');
        k.reg.p = k.cyl.psi; R.valveOpened = true; if (R.swapT != null && R.swapChk == null && k.reg.washer) R.swapChk = t;
        return this.leaking() ? this._say('Valve open. A loud hiss at the regulator seal.', true) : this._say(k.cyl.psi > 1 ? 'Valve open. The gauge needle climbs. No hiss.' : 'Valve open. The needle does not move.');
      case 'flow': { const F = NUM.flows, i = F.indexOf(k.flow), j = clamp(i + (x === 'down' ? -1 : 1), 0, F.length - 1); if (j === i) return this._no(x === 'down' ? 'The selector is at 0.' : 'The selector is at its last stop.'); k.flow = F[j]; return { ok: true, text: '' }; }
      case 'tube': if (!['cannula', 'nrb', 'bvm'].includes(x)) return this._no('Nothing to connect.'); k.tube = k.tube === x ? null : x; return this._say(k.tube ? `Oxygen tubing on the ${x === 'bvm' ? 'bag' : x === 'nrb' ? 'non-rebreather: a mask with a reservoir bag, for high-flow oxygen' : 'cannula'}.` : 'Oxygen tubing off.');
      case 'handle':
        if (k.reg.on) { if (k.reg.p > 20) return this._no('It will not loosen. There is pressure behind it.'); k.reg.on = false; k.valve = false; return this._say('Regulator off the cylinder.'); }
        k.reg.on = true; return this._say('Regulator seated on the pins and tightened.');
      case 'washer': if (k.reg.on) return this._no('The washer sits under the regulator.'); R.washerT = t; if (k.reg.washer) return this._say('Sealing washer checked: in place, not cracked.'); k.reg.washer = true; return this._say('The old washer is flat and split. New sealing washer fitted.');
      case 'spare': { if (k.reg.on) return this._no('The regulator is still on this cylinder.'); if (this.sheet && !this.sheetAtSwap) { const h = this.sheet; this.sheetAtSwap = { psi: h.psi, psiAt: h.psiAt, psiCyl: h.psiCyl, min: h.min, decide: h.decide }; } const c = k.cyl; k.cyl = k.spare; k.spare = c; R.swapT = t; R.swapChk = null; return this._say('Cylinders changed over.'); }
      // ---- the check sheet (call 1)
      case 'fld': if (!this.sheet) return this._no('No check sheet on this call.'); this.sheet.field = x === 'min' ? 'min' : 'psi'; this.sheet.buf = ''; return { ok: true, text: '' };
      case 'key': { const sh = this.sheet; if (!sh || !sh.field) return this._no('Tap a box on the sheet first.');
        if (x === 'clear') { sh.buf = ''; return { ok: true, text: '' }; }
        if (x === 'back') { sh.buf = sh.buf.slice(0, -1); return { ok: true, text: '' }; }
        if (x === 'ok') { if (!sh.buf) return this._no('The box is empty.'); sh[sh.field] = +sh.buf; if (sh.field === 'psi') { sh.psiAt = this.gauge; sh.psiCyl = k.cyl.id; } sh.field = null; sh.buf = ''; return { ok: true, text: '' }; }   // the needle at the moment of writing is what the reading is judged against
        if (!/^d\d$/.test(x) || sh.buf.length >= 4) return this._no('Four digits at most.'); sh.buf = String(+(sh.buf + x[1])); return { ok: true, text: '' }; }
      case 'decide': if (!this.sheet) return this._no('No check sheet on this call.'); this.sheet.decide = x === 'swap' ? 'swap' : 'keep'; return { ok: true, text: '' };
      // ---- picking things up
      case 'take': {
        if (x === 'none' || x === hand) { this.hand = null; return { ok: true, text: '' }; }
        const d = ITEMS[x]; if (!d) return this._no('That is not in the kit.');
        if (d.kind === 'nalox' && !(k.nalox && k.nalox.left > 0)) return this._no('No naloxone in the kit.');
        if (on.dev === x) return this._do('takeoff');
        if ((d.kind === 'opa' && on.opa === d.size) || (d.kind === 'npa' && on.npa === d.size) || (d.kind === 'sga' && on.sga && on.sga.size === d.size)) return this._do('takeout');
        this.hand = x; return { ok: true, text: '' };
      }
      case 'lube': if (kind !== 'npa' && kind !== 'sga') return this._no('Nothing in your hand needs lubricant.'); this.lubed[hand] = true; return this._say('Lubricant on it.');
      case 'fill': case 'fillDown': {
        if (on.dev === 'nrb') return this._no('The mask is on the face.');
        if (!(this.o2To('nrb') > 0)) return this._no('No oxygen is running into the mask. The reservoir stays flat.');
        k.thumb = true; const f = this.o2To('nrb'), need = (1 - k.nrbFill) / (f / 60);
        return this._busy(a === 'fill' ? clamp(need, 0.5, 8) : null, 'Thumb on the valve. The reservoir fills.', () => { k.thumb = false; return k.nrbFill >= 0.8 ? 'The reservoir bag is full.' : 'The reservoir bag is part full.'; }, { hold: a !== 'fill', kind: 'fill' });
      }
      case 'fillUp': if (this.busy && this.busy.kind === 'fill') this._endBusy(); return { ok: true, text: '' };
      case 'probe': if (!p) return this._no('No patient here.'); on.probe = !on.probe; on.probeT = t; if (on.probe) R.probeEver = true; return on.probe ? this._say(p.arrest ? 'Oximeter on a finger. No reading: no pulse to read.' : 'Oximeter on a finger. It reads SpO2: oxygen in the blood.') : this._say('Oximeter off.');
      case 'suctionpower': k.suction = !k.suction; return this._say(k.suction ? 'Suction unit on. The vacuum gauge climbs.' : 'Suction unit off.');
      case 'backup': R.backup = t; return this._say('Radio: backup is on the way.');
      case 'reach': R.reach = { z: x, t }; if (x === 'mouth' && this.gagging && R.gagReachT == null) R.gagReachT = t; return { ok: true, text: '' };              // a hand goes to a place on the patient (the page opens that sheet)
      // ---- bag-valve-mask
      case 'mask':
        if (!p) return this._no('No patient here.');
        if (this.mask) { this._lift(); if (this.mode2 === 'partner') { this.mode2 = 'solo'; return this._say('Mask lifted off the face. Your partner stops squeezing.'); } return this._say('Mask lifted off the face.'); }
        if (on.sga) return this._no('The bag is on the airway tube. No mask needed.');
        if (p.pos !== 'supine') return this._no(p.pos === 'side' ? `${He} is on ${his} side. The mask cannot seal there.` : `${He} is upright and awake. ${He} pushes the mask away.`);
        if (on.dev === 'nrb') return this._no('The non-rebreather is on the face.');
        this.mask = true; if (this.mode2 === 'partner') this.mode2 = 'solo';
        return this._say(this.mode2 === 'duo' ? 'Mask on. Both your hands seal it.' : 'Mask on. One hand seals it, one hand on the bag.');
      case 'duo': if (!p) return this._no('No patient here.'); this.mode2 = this.mode2 === 'duo' ? 'solo' : 'duo'; return this._say(this.mode2 === 'duo' ? 'Two hands on the mask. Your partner squeezes when you say.' : 'One hand on the mask again, one on the bag.');
      case 'handover':
        if (!p) return this._no('No patient here.');
        if (this.mode2 === 'partner') { this.mode2 = 'solo'; return this._say('You have the bag again.'); }
        if (!this.canHandover()) return this._no('Partner: "I have not seen your rhythm yet."');
        if (!this.mask && !on.sga && !this.canSeat()) return this._no(`Partner: "I can't bag like this. ${this.whyNoBag()}"`);
        // The partner copies your rhythm, never your volume: every partner breath is the standard breath for this patient.
        { const b = this.breaths.slice(-3); this.partner.int = clamp((b[2].t - b[0].t) / 2, 2, 10); this.partner.next = b[2].t + this.partner.int; }
        this.mode2 = 'partner'; if (!this.mask && this.canSeat()) this.mask = true;
        return this._say('Your partner takes the mask and bag, at your rhythm.');
      case 'bag': case 'bagDown':
        if (!p) return this._no('No patient here.');
        if (this.mode2 === 'partner') return this._no('Your partner has the bag.');
        this.sq = { t0: t, hand: a === 'bagDown' }; return { ok: true, text: '' };       // 'bag' is one standard breath (a click or a key); 'bagDown' is a squeeze held by hand
      case 'bagUp': if (this.sq && this.sq.hand) { const q = this.sq, sec = t - q.t0, n0 = this.breaths.length; this.sq = null; this._breath(this.squeezeOut(sec), 'you', q.t0, this.squeezeClass(sec)); if (sec > NUM.bigHoldSec + 1e-6 && this.breaths.length > n0 && this.lastBreath.kind === 'big') R.bigHoldN++; } return { ok: true, text: '' };
      case 'co2': on.co2 = !on.co2; return this._say(on.co2 ? 'CO2 adapter in line. It shows breathed-out carbon dioxide.' : 'CO2 adapter off.');
      case 'strap': if (!on.sga) return this._no('There is no tube to secure.'); on.strap = !on.strap; if (on.strap) R.strapT = t; return this._say(on.strap ? 'Tube strapped in place.' : 'Strap undone.');
      case 'finishAsk': R.askT = t; return { ok: true, text: '' };                      // the Finish sheet opens: the end of the call is judged from this moment
      case 'finishNo': R.askT = null; return { ok: true, text: '' };
      case 'finish': R.finT = R.askT != null ? R.askT : t; this.over = { reason: 'done' }; if (this.busy && this.busy.kind === 'suction') this._pass(this.busy); return { ok: true, text: '' };
    }
    if (!p) return this._no('No patient here.');
    const lying = p.pos === 'supine' || p.pos === 'side', awake = p.avpu === 'A' || p.avpu === 'V';
    switch (a) {
      // ---- head
      case 'respond': return this._busy(2, 'Tap, shout, pinch.', () => { R.respond = this.t; this.known.avpu = p.avpu; return p.avpu === 'A' ? p.says : p.avpu === 'V' ? `${He} opens ${his} eyes when you speak.` : (p.avpu === 'P' ? `No answer. ${He} moans and pulls away from a pinch.` : 'No answer. No movement to a pinch.') + (p.opioid > 0.5 ? ' Pupils are pinpoint.' : ''); });
      case 'ask': R.ask = t; return this._say(p.fb >= 1 ? `${He} nods. No sound comes out.` : p.fb > 0 ? `${He} nods, coughing hard. "Yes," ${he} gasps.` : `"No," ${he} says.`);
      case 'tilt': case 'jaw': case 'neutral':
        if (p.pos !== 'supine') return this._no(`${He} is not lying on ${his} back.`);
        p.head = a; if (a !== 'neutral') { if (R.headT == null) R.headT = t; R.headKind = a; if (a === 'jaw') { R.jawT = t; R.jawOk = this.patency() >= 0.6; } if (a === 'tilt' && p.trauma && (R.jawT == null || R.jawOk)) { R.tiltTrauma = true; R.tiltWhy = R.jawT == null ? 'first' : 'working'; } }
        return this._busy(1, 'Hands on the head.', () => (a === 'neutral' ? 'The head rolls back to neutral.' : a === 'tilt' ? 'Head tilted back, chin lifted.' : 'Jaw pushed forward. The neck has not moved.'));
      // ---- mouth and nose
      case 'look': this._lift(); return this._busy(2, 'Looking in the mouth.', () => { R.look = this.t; return p.fluid > 0.15 ? 'Vomit pooled in the mouth.' : p.fb > 0 ? (this.ch && this.ch.seen ? 'A lump of food at the back of the throat.' : p.avpu === 'A' ? `${He} will not hold still for you to look.` : 'Nothing to see. The object is out of sight.') : on.opa ? 'Mouth is clear. Oral airway in place.' : 'Mouth is clear.'; });
      case 'measure':
        if (kind !== 'opa' && kind !== 'npa' && kind !== 'suction') return this._no('Nothing in your hand to measure.');
        return this._busy(3, 'Holding it against the cheek.', () => { this.measured[hand] = true; if (kind === 'suction') return 'Depth marked: corner of the mouth to the earlobe.'; const d = it.size - p.size[kind], from = kind === 'opa' ? 'the corner of the mouth' : 'the tip of the nose'; return d === 0 ? `It fits: ${from} to the earlobe.` : d < 0 ? `Too ${kind === 'opa' ? 'short' : 'narrow and short'}: it stops well before the earlobe.` : `Too ${kind === 'opa' ? 'long' : 'wide and long'}: it runs past the earlobe.`; });
      case 'insert': {
        if (kind !== 'opa' && kind !== 'npa' && kind !== 'sga') return this._no('Nothing in your hand goes in there.');
        if (on.sga) return this._no('An airway tube is already in.');
        if (kind === 'opa' && on.opa) return this._no('An oral airway is already in.');
        if (kind === 'npa' && on.npa) return this._no('A nasal airway is already in.');
        if (kind === 'sga' && on.opa) return this._no('The oral airway is in the way.');
        if (kind !== 'npa' && !lying) return this._no(`${He} is upright and awake. ${He} clamps ${his} mouth shut.`);
        const id = hand, size = it.size, rec = { t, kind, size, sizeOk: size === p.size[kind], measured: !!this.measured[id], lubed: !!this.lubed[id], kindOk: kind === 'sga' ? true : kind === 'npa' ? true : !p.gag };
        if (kind === 'npa' && size > p.size.npa) return this._busy(3, 'Easing it into the nostril.', () => 'It will not pass. Too wide for this nose.');
        if (kind !== 'npa') this._lift();
        if (kind === 'sga' && R.pause == null) R.pause = R.maskOffT != null ? R.maskOffT : t;   // the pause in breaths runs from the mask coming off the face
        return this._busy(kind === 'opa' ? 4 : kind === 'npa' ? 5 : 8, kind === 'npa' ? 'Sliding it along the floor of the nose.' : kind === 'opa' ? 'Sliding it in over the tongue.' : 'Sliding it in along the roof of the mouth.', () => {
          this.hand = null; R.adj.push(rec);
          if (kind === 'npa') { on.npa = size; if (!rec.lubed) { R.dryNpa++; p.fluid = Math.min(1, p.fluid + 0.08); return 'It goes in dry and scrapes. A little blood in the nose.'; } return 'It slides in. The flange rests at the nostril.'; }
          if (p.gag) { if (kind === 'opa') on.opa = size; else on.sga = { size, seated: false }; return this._gag(true); }
          if (kind === 'opa') { on.opa = size; return size === p.size.opa ? 'It sits over the tongue. The flange rests at the lips.' : size < p.size.opa ? 'It is in, but it looks lost in the mouth.' : 'It is in, but it sticks out past the lips.'; }
          const seated = size === p.size.sga && !(this.shallowFirst && !R.sgaIn); on.sga = { size, seated }; R.sgaIn = this.t; if (seated) R.seatT = this.t; if (!rec.lubed) R.drySga++; this.mask = false; this.mode2 = this.mode2 === 'duo' ? 'solo' : this.mode2;
          return 'The tube is in. The bag goes straight onto it.';
        });
      }
      case 'seat': if (!on.sga) return this._no('There is no tube in.'); return this._busy(3, 'Pushing it in to the mark.', () => { if (on.sga.size === p.size.sga) { if (!on.sga.seated) R.seatT = this.t; on.sga.seated = true; return 'It settles deeper. The bite mark sits at the teeth.'; } return 'It will not settle. It does not fit this patient.'; });
      case 'puton':
        if (hand !== 'cannula' && hand !== 'nrb') return this._no('Nothing in your hand goes on the face.');
        if (on.dev) return this._no('There is already oxygen on the face.');
        this._lift();
        return this._busy(3, hand === 'nrb' ? 'Mask on, strap snug.' : 'Prongs in the nose, loops over the ears.', () => { on.dev = hand; R.devOn = { t: this.t, dev: hand, fill: k.nrbFill, flow: this.o2To(hand) }; if (p.fb > 0) R.devFb = true; if (hand === 'nrb' && p.fluid > 0.3 && R.look == null && !R.passes.length && !R.swept) R.devVomit = true; this.hand = null; return hand === 'nrb' ? (this.o2To('nrb') > 0 ? 'Non-rebreather on.' : `Non-rebreather on. No oxygen is running. ${He} pulls at the mask.`) : 'Cannula on.'; });
      case 'takeoff': if (!on.dev) return this._no('No oxygen on the face.'); { const d = on.dev; R.off = { dev: d, flow: this.o2To(d), sat: p.sat, t }; on.dev = null; return this._say(d === 'nrb' ? 'Non-rebreather off.' : 'Cannula off.'); }
      case 'takeout': {
        if (!(on.opa || on.npa || on.sga)) return this._no('No airway is in.');
        this._lift();
        return this._busy(2, 'Taking it out.', () => { const what = on.sga ? 'tube' : on.opa ? 'oral airway' : 'nasal airway'; if (on.sga) { on.sga = null; on.strap = false; } else if (on.opa) on.opa = null; else on.npa = null; this.gagging = false; R.gagT = 0; R.gagAll = 0; return `The ${what} is out.`; }, { kind: 'takeout' });
      }
      case 'spray': case 'inject': {
        if (kind !== 'nalox' || k.nalox.route !== (a === 'spray' ? 'in' : 'im')) return this._no('Nothing in your hand for that.');
        const d = NUM.naloxone[k.nalox.route];
        return this._busy(3, a === 'spray' ? 'Nozzle in one nostril.' : 'Needle into the thigh.', () => { k.nalox.left--; R.nalox.push({ t: this.t, route: k.nalox.route }); this.hand = null; return a === 'spray' ? `Naloxone ${d.mg} mg sprayed into one nostril.` : `Naloxone ${d.mg} mg into the thigh muscle.`; });
      }
      case 'suction': case 'suckDown': {
        if (kind !== 'suction') return this._no('The suction catheter is not in your hand.');
        if (!k.suction) return this._no('The catheter does not pull. The suction unit is off.');
        this._lift(); const deep = !this.measured.suction; if (deep) R.deep++;
        { const last = R.passes[R.passes.length - 1], rest = last ? t - last.end : null;      // passes with no real rest between them count as one long pass
          return this._busy(a === 'suction' ? 10 : null, 'Suctioning. Count the seconds.', b => this._pass(b, deep), { hold: a !== 'suction', kind: 'suction', rest, cont: rest != null && rest < NUM.suctionRestMinSec }); }
      }
      case 'suckUp': if (this.busy && this.busy.kind === 'suction') this._endBusy(); return { ok: true, text: '' };
      case 'sweep':
        if (!lying || awake) return this._no(`${He} is awake. ${He} bites down.`);
        this._lift();
        return this._busy(3, 'Finger in the mouth.', () => { if (p.fb > 0 && this.ch && this.ch.seen) { if (!(R.look != null && R.look >= this.ch.seenT)) { R.blind++; return 'You sweep without looking. Your finger slides past something.'; } p.fb = 0; R.fbOut = this.t; return 'You hook out a lump of food.'; } if (p.fluid > 0.15) { p.fluid = Math.max(0, p.fluid - 0.15); R.swept++; return p.fluid > 0.15 ? 'You scoop some vomit out. More is pooled deeper.' : 'You scoop the last of the vomit out.'; } R.blind++; return p.fb > 0 ? 'Your finger finds nothing.' : 'Nothing there.'; });
      // ---- chest and body
      case 'pulse': return this._busy(NUM.pulseCheckSec, 'Two fingers on the neck. Count.', () => { R.pulse = this.t; if (p.arrest) return 'No pulse.'; this.known.pulse = rnd(p.hr); return `Pulse at the neck: ${rnd(p.hr)} a minute, ${p.sat < 70 ? 'weak' : 'strong'}.`; });
      case 'listen': { const lb0 = this.lastBreath, going = !!this.sq || this.mode2 === 'partner' && (this.mask || !!on.sga) || (!!lb0 && t - lb0.t <= NUM.listenSec);      // is a breath going in as the stethoscope goes on? Your own or your partner's
        return this._busy(5, 'Stethoscope on the chest.', () => { R.listen = this.t; const lb = this.lastBreath, bagged = !!lb && (going || this.t - lb.t < 12); if (bagged && (lb.kind === 'good' || lb.kind === 'big')) R.heardT = this.t; if (on.sga) return on.sga.seated && bagged ? 'Air enters both lungs. Nothing over the stomach.' : on.sga.seated ? 'No breath going in to hear.' : 'No air entry. Gurgling over the stomach.'; if (bagged) return lb.kind === 'good' || lb.kind === 'big' ? 'Air enters both lungs with each squeeze.' : 'Very little air entry.'; return p.rr > 0 && p.fb < 1 ? `Breath sounds: ${this.sound().toLowerCase()}.` : 'No breath sounds.'; }); }
      case 'cough': if (!awake) return this._no(`${He} cannot hear you.`); R.cough.push(t); return this._busy(2, '"Keep coughing."', () => (p.fb > 0 && p.fb < 1 ? `${He} keeps coughing, hard.` : p.fb >= 1 ? `${He} tries. Nothing moves.` : `${He} gives a small cough.`));
      case 'blows': case 'thrusts': case 'chestthrusts': {
        if (!awake || lying) return this._no(`${He} is on the floor.`);
        const need = p.fb >= 1; if (!need) R.harmThrust++;
        return this._busy(a === 'blows' ? 5 : 6, a === 'blows' ? 'Five firm blows between the shoulder blades.' : a === 'thrusts' ? 'Five thrusts, inward and upward.' : 'Five thrusts on the breastbone.', () => { R.sets.push({ t: this.t, kind: a }); return !need ? (p.fb > 0 ? `${He} was coughing well. Now ${he} is winded and frightened.` : `${He} cries out. That hurt.`) : `Nothing comes out. ${He} still cannot breathe.`; });
      }
      case 'compress':
        if (p.pos !== 'supine' || awake) return this._no(`${He} is not flat on ${his} back.`);
        this._lift(); { const harm = !(p.fb > 0) && p.pulse && !p.arrest; if (harm) { R.harmComp++; if (!this.needVent()) R.harmCompBr++; }
        return this._busy(NUM.compressSec, 'Thirty compressions. Count aloud.', () => { R.comps.push(this.t); return !harm ? '30 compressions done.' : this.needVent() ? `30 compressions done. Partner: "${He} has a pulse. Why compressions?"` : `30 compressions done. ${He} groans. Partner: "${He} is breathing. Stop."`; }); }
      case 'side': case 'logroll':
        if (p.pos !== 'supine') return this._no(`${He} is not on ${his} back.`);
        this._lift(); if (a === 'side' && p.trauma) R.spine++;
        return this._busy(a === 'side' ? 4 : 6, a === 'side' ? 'Rolling onto the side.' : 'Log-roll. Head, neck and back move as one.', () => { p.pos = 'side'; p.head = 'neutral'; if (R.sideT == null) { R.sideT = this.t; R.sideKind = a; } return a === 'side' ? `${He} is on ${his} side. Fluid runs toward the cheek.` : `${He} is on ${his} side, spine in line. Fluid runs toward the cheek.`; });
      case 'supine': if (p.pos !== 'side') return this._no(`${He} is not on ${his} side.`); return this._busy(4, 'Rolling onto the back.', () => { p.pos = 'supine'; return `${He} is flat on ${his} back.`; });
    }
    return this._no('Nothing happens.');
  }
  _pass(b, deep) {
    const p = this.pt, R = this.rec, dur = this.t - b.t0; R.passes.push({ t0: b.t0, end: this.t, dur }); R.passMax = Math.max(R.passMax, dur);
    R.sucRun = (b.cont ? R.sucRun : 0) + dur; if (b.cont && R.sucRun > NUM.suctionMaxSec + 0.05 && (R.restBad == null || b.rest < R.restBad)) R.restBad = b.rest;
    if (deep && p.gag && !this.gagging) return this._gag(false);
    if (p.fluid <= 0.05) { p.fluid = 0; if (R.clearT == null) R.clearT = this.t; return 'The mouth is clear.'; }
    return 'Some is still pooled at the back.';
  }
  // The patient gags on something in the throat. A second try after a gag brings vomit at once.
  _gag(airway, waking) {
    const p = this.pt, R = this.rec, again = R.gagged; R.gagged = true; this.attn++;
    if (airway) { this.gagging = true; R.gagStart = this.t; R.gagAll = 0; R.gagReachT = null; R.gagAllow = Math.max(R.gagAllow, waking ? NUM.gagWakeOkSec : NUM.gagOkSec); if (again) { R.gagRe++; p.fluid = Math.max(p.fluid, 0.8); return `${p.He} gags again and vomits.`; } return `${p.He} gags and retches on it.`; }
    p.fluid = Math.min(1.2, p.fluid + 0.3); return `The catheter went too deep. ${p.He} retches and brings up more.`;
  }
  _endBusy() {
    const b = this.busy; if (!b) return; this.busy = null; this.kit.thumb = false; this.rec.busyEnd = this.t;
    const text = b.done ? b.done(b) : ''; if (text) this._say(text, b.alert);
    if (this.mode2 === 'partner' && !this.mask && !this.on.sga) {                            // the partner puts the mask back when you are clear of the mouth, if it can go back
      if (this.canSeat()) this.mask = true; else this._partnerStops(`Partner: "I can't bag like this. ${this.whyNoBag()}"`);
    }
    if (this.mode2 === 'partner') this.partner.next = Math.max(this.partner.next, this.t + 1);
  }
  // One squeeze of the bag: where the air went. cls says how a squeeze by hand was held: short, std, long or full (the whole bag).
  _breath(out, by, t0, cls) {
    const p = this.pt, R = this.rec, tube = this.on.sga, path = tube ? 'tube' : this.mask ? 'mask' : null;
    if (!path) { if (by === 'you') this._say('The mask is not on a face. The air goes nowhere.'); return; }
    R.lastSq = this.t;
    const C = NUM.chestFrac, leak = this.leak(), pat = this.patency(), toAir = out * (1 - leak), lung = toAir * pat, f = lung / p.vt, long = cls === 'long' || cls === 'full';
    const kind = f >= C[1] ? (long ? 'big' : 'good') : f >= C[0] ? 'poor' : 'none', prev = this.lastBreath, dt = prev ? t0 - prev.t : 99, fast = dt < 60 / NUM.fastRate;
    // Air reaches the stomach only when something is wrong: a breath too big, an airway not opened by hand, or breaths too fast.
    let gBig = 0, gShut = 0, gFast = 0;
    if (path === 'mask' && p.fb < 1) { gBig = Math.max(0, toAir - p.vt) * NUM.stomachBigFrac; gShut = pat < NUM.shutPatency ? toAir * (1 - pat) * NUM.stomachShutFrac : 0; gFast = fast ? toAir * NUM.stomachFastFrac : 0; }
    else if (tube && !tube.seated) gShut = toAir * 0.3;
    const gas = gBig + gShut + gFast; R.gasBig += gBig; R.gasShut += gShut; R.gasFast += gFast;
    const b = { t: t0, out: rnd(out), lung: rnd(lung), kind, by, path, cls: cls || 'std', duo: this.mode2 === 'duo', o2: this.bagFio2() >= 0.5 };
    // The rhythm is judged between breaths given back to back. A gap filled by another job (a pulse check, an airway going in) is judged as a gap, not as a slow rate.
    const excused = !!prev && (R.busyEnd > prev.t || R.actT > prev.t);
    if (prev && dt <= 20) {
      if (!excused) R.ints.push(dt); else R.xints.push(dt);
      if (dt < 60 / NUM.rateCrit) R.vfastT += dt;
      if (fast) { R.fastT += dt; R.fastRun += dt; } else R.fastRun = 0;
    } else R.fastRun = 0;
    // Too slow is a run of slow intervals back to back. One normal interval ends the run; an interval with a job in it neither adds nor ends it.
    if (prev && !excused) { if (this.needVent() && dt >= 60 / NUM.slowRate - 1e-6 && dt <= NUM.gapOkSec) { R.slowRun += dt; R.slowN++; if (R.slowRun > R.slowT) { R.slowT = R.slowRun; R.slowBpm = 60 * R.slowN / R.slowRun; } } else { R.slowRun = 0; R.slowN = 0; } }
    this.breaths.push(b); this.lastBreath = b; if (by === 'you') R.yourN++;
    if (kind === 'good') { R.goodN++; if (b.duo && path === 'mask') R.duoN++; if (tube && tube.seated) { R.tubeGood++; if (this.on.co2) R.waveN++; } }
    if (kind === 'big') { R.bigN++; if (cls === 'full') R.fullN++; if (b.duo && path === 'mask') R.duoN++; }
    if (kind === 'good' || kind === 'big') { R.lastGood = t0; if (this.needVent()) { R.gap = 0; R.firstDone = true; } }
    else if (kind === 'poor' && this.leakyStart && !R.firstDone && this.needVent()) R.gap = 0;      // a mask that cannot seal: a squeeze that moves a little air is the best there is until the tube is in
    if (path === 'mask' && p.fluid > 0.3) R.asp++;
    if (R.pause != null && tube) { R.pauseMax = Math.max(R.pauseMax, t0 - R.pause); R.pause = null; }      // the pause ends at the first squeeze through the tube; whether it lifts the chest is its own line
    if (this.ch && p.fb >= 1) R.tries.push(t0);
    p.stomach += gas;
    if (p.stomach > NUM.stomachMl && R.regurg == null) { R.regurg = this.t; R.regurgWhy = R.gasBig >= R.gasShut && R.gasBig >= R.gasFast ? 'big' : R.gasFast >= R.gasShut ? 'fast' : 'shut'; p.fluid = Math.max(p.fluid, 0.8); p.stomach = 500; this._say(`The belly is tight with air. Vomit wells up in ${p.his} mouth.`, true); return; }
    const hiss = leak >= 0.4 && path === 'mask'; if (hiss && by === 'you' && (kind === 'poor' || kind === 'none')) R.leakSeen = true;
    let text = kind === 'good' ? 'The chest rises and falls.' : kind === 'big' ? (cls === 'full' ? 'The chest heaves high. The whole bag went in.' : 'The chest heaves high. That was a lot of air.')
      : p.fb >= 1 ? 'No chest rise. The air will not go in.' : tube && !tube.seated ? 'No chest rise. Air gurgles out of the mouth.'
      : (kind === 'poor' ? 'The chest barely moves.' : 'No chest rise.') + (hiss ? ' Air hisses out under the mask.' : pat < 0.6 ? ' The bag feels stiff.' : cls === 'short' ? ' The squeeze was very short.' : '');
    let alert = false;
    if (p.fluid > 0.3 && path === 'mask') text += ' Gurgling as the air goes in.';
    else if (p.stomach > 600 && !R.belly && gas > 0) { R.belly = alert = true; text += ' Partner: "The belly is swelling."'; }
    // Too fast: the partner says so, and the pulse weakens if it goes on.
    if (R.fastRun >= 6 && !R.slowSaid) { R.slowSaid = alert = true; text += by === 'you' ? ' Partner: "Slow down."' : ' The breaths are coming very fast.'; }
    if (R.fastRun === 0) R.slowSaid = false;
    if (R.fastT >= 30 && !R.weakSaid && !p.arrest) { R.weakSaid = alert = true; text += ' The pulse at the neck feels weaker.'; }
    if (by === 'you' || !prev || prev.kind !== kind || alert) this._say(text, alert);
  }

  // ---------------------------------------------------------------- time
  run(seconds, dt) { dt = dt || 0.1; const n = rnd(seconds / dt); for (let i = 0; i < n && !this.over; i++) this.step(dt); return this; }
  step(dt) {
    if (this.over) return;
    this.held = this.guided && this._reading(dt); if (this.held) return;      // Practice: the patient waits while the learner reads
    this.t += dt; const t = this.t, k = this.kit, c = k.cyl, p = this.pt, R = this.rec;
    // cylinder, regulator, reservoir
    if (k.valve && k.reg.on) {
      const was = c.psi; c.psi = Math.max(0, c.psi - (k.flow / c.factor / 60 + (this.leaking() ? NUM.leakPsiSec : 0)) * dt); k.reg.p = c.psi;
      if (was > 1 && c.psi <= 1) this._say('The hiss of oxygen stops. The gauge needle rests on zero.', true);
    } else if (k.reg.p > 0 && (k.flow > 0 || !k.reg.washer || !k.reg.on)) k.reg.p = Math.max(0, k.reg.p - 800 * dt);
    { const f = this.o2To('nrb'); if (k.thumb) k.nrbFill = Math.min(1, k.nrbFill + f / 60 * dt); else if (this.on.dev === 'nrb') k.nrbFill += ((f >= NUM.nrbFlow[0] ? 1 : 0) - k.nrbFill) * dt / 6; }   // on the face it stays full only from 10 L/min up
    // the bag: a click or key press is one standard breath over a second; a squeeze by hand ends when the hand lets go
    const q = this.sq;
    if (q && !q.hand && t - q.t0 >= NUM.breathSec - 1e-9) { this.sq = null; this._breath(this.stdOut(), 'you', q.t0, 'std'); }
    if (this.mode2 === 'partner' && p && t >= this.partner.next) {
      if (p.fluid > 0.3 && !this.on.sga) this._partnerStops('Partner: "Vomit in the mouth. I have stopped bagging."');       // never bags through vomit
      else if (!this.mask && !this.on.sga) { if (!this.busy) { if (this.canSeat()) this.mask = true; else this._partnerStops(`Partner: "I can't bag like this. ${this.whyNoBag()}"`); } }
      if (this.mode2 === 'partner' && (this.mask || this.on.sga)) { this._breath(this.stdOut(), 'partner', t, 'std'); this.partner.next = t + this.partner.int; }
    }
    // an action that takes time
    const b = this.busy;
    if (b) {
      if (b.kind === 'suction' && p) { p.fluid = Math.max(0, p.fluid - 0.07 * dt); if (b.until != null && p.fluid <= 0) b.until = Math.min(b.until, t); }
      if (b.kind === 'fill' && b.until == null && k.nrbFill >= 1) { /* full: the learner lets go when ready */ }
      if (b.until != null && t >= b.until - 1e-9) this._endBusy();
    }
    if (this.scn.tick) this.scn.tick(this, dt);
    if (p) { this._phys(dt); this._meters(dt); }
    if (!this.over && t >= this.limit) this.over = { reason: 'time' };
  }
  _phys(dt) {
    const p = this.pt, pat = this.patency(), suck = !!this.busy && this.busy.kind === 'suction', fN = this.o2To('nrb');
    const starve = this.on.dev === 'nrb' && fN < NUM.nrbFlow[0] ? 0.6 + 0.03 * Math.max(0, fN) : 1;      // a flat reservoir: every breath is a struggle against the mask
    if (p.copd) p.drive += ((p.sat > 93 ? 0.62 : 1) - p.drive) * dt / 60;
    const ventS = p.fb >= 1 ? 0 : p.rr / 14 * p.depth * p.drive * pat * (suck ? 0.5 : 1) * starve;
    let sum = 0; for (let i = this.breaths.length - 1; i >= 0 && this.breaths[i].t > this.t - 20; i--) sum += this.breaths[i].lung;
    const vent = this.vent = Math.min(1.6, ventS + sum * 3 / (p.vt * 12)), fio2 = suck ? 0.21 : this.fio2();
    if (vent < 0.1) { p.paco2 = Math.min(110, p.paco2 + dt * 4 / 60); p.pao2 += (18 - p.pao2) * dt / (p.apneaTau || NUM.apneaTauSec); }
    else {
      p.paco2 += (clamp(40 / vent, 22, 90) - p.paco2) * dt / 90;
      const PA = Math.max(25, fio2 * 713 - p.paco2 / 0.8), tgt = Math.max(18, p.lungK * Math.pow(PA, p.lungB)); p.pao2 += (tgt - p.pao2) * dt / (tgt > p.pao2 ? 18 : 40);
    }
    p.sat = satOf(p.pao2);
    const hrT = p.arrest ? 0 : p.sat >= 60 ? p.hr0 + clamp((95 - p.sat) * 1.5, 0, 40) : 45; p.hr += (hrT - p.hr) * dt / 8;
    if (Math.abs(fio2 - this.rec.fio2) > 0.015) { this.rec.fio2 = fio2; this.rec.o2Change = this.t; if (fio2 > 0.23 && this.rec.o2T == null) this.rec.o2T = this.t; }
    this.histT += dt; if (this.histT >= 1 - 1e-9) { this.histT = 0; this.hist.push(p.sat); if (this.hist.length > 90) this.hist.shift(); }
  }
  _meters(dt) {
    const p = this.pt, R = this.rec, on = this.on, k = this.kit, lb = this.lastBreath, t = this.t, need = this.needVent();
    { const v = this.spo2(); if (v != null) R.minSat = R.minSat == null ? v : Math.min(R.minSat, v); }      // the lowest reading the oximeter showed: nothing if it was never on
    if (!p.arrest) { R.lowSat = Math.min(R.lowSat, p.sat); if (p.sat < NUM.arrestSat) { R.lowT += dt; if (R.lowT >= NUM.arrestSec) { this.over = { reason: 'arrest' }; this._say(`${p.He} has lost ${p.his} pulse.`, true); } } else R.lowT = 0; }
    // The no-breath clock: starts at the first hands on the patient, or after a short grace. It runs from the last breath that lifted the chest.
    if (R.t0 == null && t >= NUM.startGraceSec) R.t0 = NUM.startGraceSec;
    if (need) {
      if (R.needT == null) R.needT = t;
      if (R.t0 != null) { R.gap += dt; if (R.firstDone) R.gapLate = Math.max(R.gapLate, R.gap); else R.gapFirst = Math.max(R.gapFirst, R.gap); R.gapMax = Math.max(R.gapFirst, R.gapLate); }
      R.idleMax = Math.max(R.idleMax, t - Math.max(R.t0 == null ? t : R.t0, R.lastSq == null ? 0 : R.lastSq));       // longest stretch with no squeeze of the bag at all
    } else { R.needT = null; R.gap = 0; }
    if (lb && t - lb.t < 10) { R.bagT += dt; const f = this.o2To('bvm'); if (f >= NUM.bvmFlowOk[0]) R.bagO2 = true; else { if (this.o2Avail()) R.bagNoO2T += dt; if (f > 0) R.bagLowT += dt; } }
    if (this.gagging) {
      // Judged from the gag to your hand reaching for the mouth; taking it out takes its own time.
      const reaching = (this.busy && this.busy.kind === 'takeout') || (R.gagReachT != null && t - R.gagReachT <= NUM.gagOkSec);      // only the first reach after the gag buys time; opening the panel again does not
      if (!reaching) { R.gagT += dt; R.gagMax = Math.max(R.gagMax, R.gagT); if (R.gagReachT != null) R.gagStall += dt; }
      R.gagAll += dt; if (R.gagAll > NUM.gagVomitSec && !R.gagVomit) { R.gagVomit = true; p.fluid = Math.max(p.fluid, 0.8); this._say(`${p.He} retches again and vomits.`, true); }
    }
    if (on.dev) {
      const f = this.o2To(on.dev), nrb = on.dev === 'nrb', r = nrb ? NUM.nrbFlow : NUM.cannulaFlow;
      if (nrb) { if (f <= 0) R.nrbDryT += dt; else if (f < r[0]) R.nrbLowT += dt; else if (f > r[1]) R.nrbHighT += dt; if (need) R.nrbApneaT += dt; }
      else if (f <= 0) R.canDryT += dt; else if (f > r[1]) R.canHighT += dt;
      R.badFlowT = R.nrbLowT + R.nrbHighT + R.canHighT + R.canDryT;
      // What the patient shows when the flow does not suit the device.
      const sign = nrb && f > 0 && f < r[0] ? 'low' : !nrb && f > r[1] ? 'high' : null;
      if (sign && R.flowSaid !== sign && t - R.devOn.t > 4) { R.flowSaid = sign; this._say(sign === 'low' ? `The reservoir bag stays flat. ${p.He} sucks the mask in with each breath.` : `The cannula blasts ${p.his} nose. ${p.He} winces and pulls at it.`, true); }
      if (!sign) R.flowSaid = null;
    }
    if (p.copd) { if (p.sat > NUM.copdTarget[1] + 0.5) R.overT += dt; if (p.drive < 0.72 && !R.drowsy) { R.drowsy = true; p.avpu = 'V'; this._say(`${p.He} is getting drowsy. ${p.His} breathing is slower.`, true); } }
    if (p.pos === 'side') p.fluid = Math.max(0, p.fluid - 0.01 * dt);
    if (R.failT == null && k.valve && (this.leaking() || k.cyl.psi < NUM.residualPsi) && k.tube) R.failT = t;
    if (R.failT != null && R.fixT == null && this.supplyOk()) R.fixT = t;
    if (!R.hissSaid && this.leaking() && t > 1) { R.hissSaid = true; this._say('A steady hiss comes from the oxygen regulator.', true); }
    if (!R.lowSaid && k.valve && k.tube && this.o2Flow() > 0 && k.cyl.psi < NUM.swapPsi && k.cyl.psi > 1 && t > 1) { R.lowSaid = true; this._say(k.cyl.psi < NUM.residualPsi + 100 ? 'Partner: "The oxygen gauge is nearly in the red."' : `Partner: "The oxygen gauge is under ${NUM.swapPsi}."`, true); }
  }
  _reading(dt) {
    const r = this.rd; r.acc += dt;
    if (r.key == null || r.acc >= 0.1 - 1e-9) {
      const h = this.hint(), press = !!h && !!h.want && !h.wait && h.want !== 'speed', key = press ? this.next(h) + '|' + h.t : '';
      if (key !== r.key) { r.key = key; r.t = 0; r.hold = press ? (h.hold != null ? h.hold : PLAY.readSec) : 0; } else r.t += r.acc;
      r.acc = 0;
    }
    return !!r.key && r.t >= r.hold;
  }

  // ---------------------------------------------------------------- guide and grading
  hint() {
    if (this.over) return null;
    if (this.sq) { const e = this.t - this.sq.t0, G = NUM.squeezeGoodSec; return WAIT(!this.sq.hand ? 'Squeeze. Watch the chest.' : e > G[1] ? 'Too much air. Let go now.' : e >= G[0] - 1e-6 ? 'The chest is up. Let go.' : 'Hold. Watch the chest rise.'); }
    if (this.busy) return WAIT(this.busy.text);
    // Something in a gagging throat comes out before anything else is done.
    let h = (this.pt && gUrgent(this)) || this.scn.hint(this) || FIN('Finish.');
    // Nobody finishes between breaths: a patient who is not breathing gets the next breath first.
    if (h.fin && this.pt && this.needVent() && this.unvented()) h = gBag(this) || WAIT('Wait for the next breath to lift the chest.');
    // Finish is never offered as a success while the score sheet would fail. When the points cannot be won back, the guide says so.
    if (h.fin && !this.wouldPass()) h = { t: 'Points are already lost. Finish and review.', want: 'finish', fin: true, lost: true };
    return h;
  }
  // The grade if Finish were pressed now.
  wouldPass() { return this.score('done').pass; }
  // The one control to press next for a hint.
  next(h) {
    if (!h || !h.want) return null; const w = h.want;
    if (w === 'use') return this.hand === h.item ? h.act : 'take:' + h.item;
    if (w === 'flow') return this.kit.flow < h.val ? 'flow:up' : 'flow:down';
    if (w === 'num') { const sh = this.sheet; if (sh.field !== h.field) return 'fld:' + h.field; if (sh.buf === h.val) return 'key:ok'; if (h.val.startsWith(sh.buf)) return 'key:d' + h.val[sh.buf.length]; return 'key:clear'; }
    return w;
  }
  score(as) {
    const p = this.pt, R = this.rec, k = this.kit, why = (this.over && this.over.reason) || as || null, items = this.scn.grade(this);
    const find = key => items.find(i => i.key === key), has = key => !!find(key);
    // A safety rule joins the sheet as its own line, or tightens the call's own line for the same thing.
    const add = it => { if (!it) return; const old = find(it.key); if (!old) { items.push(it); return; } if (it.crit && !(old.crit && old.got < old.pts * 0.5)) { old.crit = true; old.got = 0; old.note = it.note; } if (it.cap != null && old.got < old.pts) old.cap = old.cap == null ? it.cap : Math.min(old.cap, it.cap); };
    // Unsafe actions cost in every call, not only in the call built to teach them.
    if (why === 'arrest') add(item('Patient kept alive', 30, 0, `SpO2 stayed under ${NUM.arrestSat}% for a minute and the pulse was lost.`, true, 'arrest'));
    if (p) {
      if (R.gapFirst > NUM.gapOkSec + NUM.gapFirstExtraSec || R.gapLate > NUM.gapOkSec) add(G.gap(this, 20));
      if (why === 'done' && this.needVent() && this.unvented()) {
        // Judged at the moment Finish was first tapped. Up to 20 seconds since the last breath is a normal pause; 20 to 30 costs points; longer is leaving the patient.
        const at = R.finT != null ? R.finT : this.t, since = R.lastGood == null || (R.needT != null && R.lastGood < R.needT - 1) ? null : rnd(at - R.lastGood), off = !(this.mask || this.on.sga), left = since == null || off || since > NUM.pauseOkSec;
        add(item('Not left without breaths', left ? 25 : 10, 0, since == null ? `You finished with ${p.him} not breathing and no breath given.` : off ? `You finished with ${p.him} not breathing and the mask off the face.` : `You finished ${since} seconds after the last good breath, with nobody ventilating.` + (left ? '' : ' Give one more breath, then finish.'), left, 'endvent'));
      }
      const fastN = R.ints.filter(d => d < 60 / NUM.rateOk[1]).length;
      if (R.vfastT >= NUM.hyperCritSec || R.fastT > NUM.fastCritSec) add(item('Not ventilated too fast', 20, 0, R.vfastT >= NUM.hyperCritSec ? `About ${rnd(R.vfastT)} seconds at ${NUM.rateCrit} breaths a minute or more. Fast breaths drop the blood pressure and fill the stomach.` : `About ${rnd(R.fastT)} seconds at ${NUM.fastRate} breaths a minute or more. One breath every 5 to 6 seconds.`, true, 'hyper'));
      else if (!has('rate') && (fastN >= 3 || R.fastT >= NUM.fastCapSec)) add(G.rate(this, 10));
      if (R.slowT > NUM.slowCritSec) add(item('Not ventilated too slowly', 20, 0, `About ${rnd(R.slowBpm)} breaths a minute for ${rnd(R.slowT)} seconds in a row. One breath every 5 to 6 seconds.`, true, 'hypo'));
      const w = R.bigN + R.fullN;
      if (w >= NUM.bigCritN || R.regurg != null) { if (!has('hard')) add(G.volume(this, 20)); } else if (w >= 2) add(G.volume(this, 10));
      if (R.bigHoldN >= NUM.bigHoldCapN && has('hard')) { const h = find('hard'); if (h.got > 0) { h.got = 0; h.note += ` ${R.bigHoldN} squeezes were held over ${NUM.bigHoldSec} seconds.`; } capA(h); }
      if (R.gagMax > (R.gagAllow || NUM.gagOkSec) || R.gagRe || R.gagStall > 1) add(G.gag(this, 20));
      if (R.passMax > NUM.suctionMaxSec || R.restBad != null) add(G.suction(this, 15));
      if (R.bagT >= 60 && !R.bagO2 && this.o2Avail()) add(G.bagO2(this, 15));
      if (R.asp > 0) add(capA(item('Mouth cleared before breaths', 15, R.asp === 1 ? 5 : 0, `${R.asp} ${R.asp === 1 ? 'breath was' : 'breaths were'} squeezed in through vomit. Turn and suction first.`, R.asp >= NUM.aspCritN, 'asp'), R.asp >= 2));
      if (R.nrbDryT > NUM.nrbDryOkSec) add(item('No mask without oxygen running', 15, R.nrbDryT > 60 ? 0 : 5, `The non-rebreather was on for ${rnd(R.nrbDryT)} seconds with no oxygen running into it.`, R.nrbDryT > 60, 'dry'));
      if (R.nrbApneaT > NUM.nrbApneaOkSec) add(item('No oxygen mask on a patient not breathing', 15, 0, `A non-rebreather sat on ${p.him} for ${rnd(R.nrbApneaT)} seconds while ${p.he} was not breathing. It gives nothing without a breath.`, R.nrbApneaT > NUM.nrbApneaCritSec, 'nrbapnea'));
      add(G.flow(this, 10));
      if (R.harmThrust) add(item('No blows or thrusts without need', 15, 0, `Blows or thrusts were given ${times(R.harmThrust)} to a patient who could still move air.`, false, 'thrust'));
      if (R.harmComp) add(item('No compressions on a beating heart', 15, 0, R.harmCompBr ? `Compressions were given ${times(R.harmComp)} to a patient who was breathing, with a pulse.` : `Compressions were given ${times(R.harmComp)} to a patient with a pulse and no blocked airway.`, R.harmCompBr > 0 || R.harmComp >= 2, 'comp'));
      if (R.blind) add(capA(item('No blind finger sweep', 10, 0, `A finger went in ${times(R.blind)} with nothing in sight. Sweep only what you can see.`, R.blind >= NUM.blindCritN, 'blind')));
      if (p.trauma && (R.spine || R.tiltTrauma)) add(item('Spine kept in line', 15, 0, R.spine ? 'After a fall, he was rolled without a log-roll. The neck may be broken.' : R.tiltWhy === 'working' ? 'After a fall, the head was tilted though the jaw thrust was keeping the airway open. The neck may be broken.' : 'After a fall, the head was tilted before a jaw thrust was tried. The neck may be broken.', true, 'spine'));
      if (R.deep) add(capA(item('Suction catheter measured', 10, 0, 'The catheter went in without a measured depth.', false, 'deep')));
      if (R.devVomit) add(capA(item('Mouth checked before the mask', 10, 0, 'An oxygen mask went on over vomit in the mouth, with no look and no suction first.', false, 'devvomit')));
      if (R.devFb) add(capA(item('Nothing on the face of a choking patient', 10, 0, 'An oxygen mask went on while she was still choking. It gets in the way of a cough.', false, 'devfb')));
      if (R.dryNpa) add(item('Nasal airway lubricated', 5, 0, 'It went in dry and the nose bled.', false, 'dry-npa'));
      if (R.respond == null && p.avpu0 !== 'A') add(capA(item('Response checked', 5, 0, 'Nobody checked how the patient responds. Tap, shout, pinch.', false, 'respond')));
      if (R.fastT >= NUM.fastCapSec && find('rate') && find('rate').got < find('rate').pts) capA(find('rate'));
    }
    if (why === 'done' && this.leaking()) add(item('No leaking regulator left', 10, 0, 'The regulator was still hissing at the seal when you finished.', false, 'leak'));
    if (why === 'done' && p && !p.arrest && p.sat < NUM.spo2Crit && !this.rising()) add(item('Not left with SpO2 low and falling', 25, 0, `You finished at ${rnd(p.sat)}% and it was not climbing.`, true, 'end'));
    const max = items.reduce((a, i) => a + i.pts, 0), got = items.reduce((a, i) => a + i.got, 0), raw = max ? rnd(got / max * 100) : 0;
    // Some misses hold the call below an A however many points the rest earns.
    const caps = items.filter(i => i.cap != null && i.got < i.pts), pct = caps.length ? Math.min(raw, ...caps.map(i => i.cap)) : raw;
    const crits = items.filter(i => i.crit && i.got < i.pts * 0.5), pass = pct >= 80 && !crits.length;
    const letter = crits.length ? 'F' : pct >= 90 ? 'A' : pct >= 80 ? 'B' : pct >= 70 ? 'C' : 'F';
    const held = caps.length && raw > pct ? caps.reduce((a, i) => (i.cap < a.cap ? i : a)) : null;      // the line that actually held the score down, if any did
    return { items, pct, pass, letter, crits, caps, held, raw, seconds: rnd(this.t), minSpo2: R.minSat == null ? null : clamp(rnd(R.minSat), 0, 100), reason: why || 'open' };
  }
  rising() { const h = this.hist, n = h.length; return n > 20 && this.pt.sat - h[n - 21] >= 1; }
  // Seconds since the clocks started: your first hands on the patient, or a short grace after the call began.
  since(t) { return Math.max(0, t - (this.rec.t0 == null ? Math.min(t, NUM.startGraceSec) : this.rec.t0)); }
  // The count of good breaths the page shows beside the bag. Practice also shows how many the call asks for.
  goal() { const R = this.rec, tube = this.id === 'sga'; return { n: tube ? R.tubeGood : R.goodN, of: this.scn.goodNeed || null }; }
}

// Does what the control named in a hint would do. Used by the engine-level tests; the page does the same through its buttons.
export function applyHint(sim, h) { const n = sim.next(h); if (!n || n === 'speed') return null; return sim.act(n); }
export function autoplay(id, opts) {
  const sim = new AirSim(id, opts); let guard = 0;
  while (!sim.over && guard++ < 20000) { const h = sim.hint(), r = applyHint(sim, h); sim.run(r && r.ok ? 0.3 : h && h.want === 'speed' ? 3 : 0.3); }
  return sim;
}

// ---------------------------------------------------------------- guide building blocks
// Every block looks only at the state in front of it, so any detour still has a next step.
const H = (t, want, x) => Object.assign({ t, want }, x);
const WAIT = (t, speed) => (speed ? { t, wait: true, want: 'speed' } : { t, wait: true });
const FIN = t => H(t, 'finish', { fin: true });
const USE = (t, item, act) => ({ t, want: 'use', item, act });
const FLOW = (t, val) => ({ t, want: 'flow', val });
const KEYIN = (t, field, val) => ({ t, want: 'num', field, val: String(val) });
const times = n => (n === 1 ? 'once' : n === 2 ? 'twice' : n + ' times');

// The oxygen supply itself: regulator on, sealed, cylinder not empty, valve open.
function gSupply(s, force) {
  const k = s.kit, empty = k.cyl.psi < 30, must = force || empty || !k.reg.washer;
  if (!s.o2Avail() && !force) return null;
  if (k.reg.on && must) {
    if (k.valve) return H(empty ? 'Empty. Close the valve.' : force ? 'Close the cylinder valve.' : 'Leak at the seal. Close the valve.', 'valve');
    if (k.reg.p > 20) return k.flow > 0 ? WAIT('The trapped pressure bleeds off.') : H('Bleed the pressure: turn the flow on.', 'flow:up');
    return H('Loosen the regulator. Lift it off.', 'handle');
  }
  if (!k.reg.on) {
    if (force || empty) return H('Stand the full cylinder in its place.', 'spare');
    if (!k.reg.washer || s.rec.washerT == null) return H(k.reg.washer ? 'Check the sealing washer.' : 'Fit a new sealing washer.', 'washer');
    return H('Seat the regulator on the pins. Tighten it.', 'handle');
  }
  if (!k.valve) return H('Open the cylinder valve.', 'valve');
  return null;
}
function gO2(s, dev, flow, name) {
  const k = s.kit; if (!s.o2Avail()) return null;
  return gSupply(s) || (k.tube !== dev ? H(`Oxygen tubing onto the ${name}.`, 'tube:' + dev) : null) || (k.flow !== flow ? FLOW(`Flow to ${flow} L/min.`, flow) : null);
}
function gNrb(s) {
  const k = s.kit, lo = NUM.nrbFlow[0], hi = NUM.nrbFlow[1]; if (!s.o2Avail()) return null;
  if (s.on.dev === 'cannula') return H('Take the cannula off.', 'takeoff');
  if (s.mode2 === 'partner') return H('Breathing alone now. Stop the bag.', 'handover');
  if (s.mask) return H('Lift the bag mask off.', 'mask');
  const h = gSupply(s) || (k.tube !== 'nrb' ? H('Oxygen tubing onto the non-rebreather.', 'tube:nrb') : null) || (k.flow < lo || k.flow > hi || (s.on.dev !== 'nrb' && k.flow !== hi) ? FLOW(`Flow to ${hi} L/min.`, hi) : null); if (h) return h;
  if (s.on.dev === 'nrb') return null;
  return k.nrbFill < 0.8 ? H('Thumb over the valve. Fill the reservoir.', 'fill') : USE('Mask on. Snug the strap.', 'nrb', 'puton');
}
function gHead(s) {
  const p = s.pt; if (p.pos !== 'supine' || s.on.sga) return null;
  if (p.trauma) return p.head === 'jaw' ? null : H(p.head === 'tilt' ? 'Possible neck injury. Jaw thrust instead.' : 'Possible neck injury. Jaw thrust, no head tilt.', 'jaw');
  return p.head === 'neutral' ? H('Head tilt, chin lift.', 'tilt') : null;
}
// What cannot wait, in any call: something in a gagging throat, or an airway tube that does not belong.
function gUrgent(s) {
  const on = s.on;
  if (s.gagging && (on.opa || on.sga)) return H('Gagging. Take it out now.', 'takeout');
  if (on.sga && s.id !== 'sga') return H(on.sga.seated ? 'No airway tube needed here. Take it out.' : 'That tube is not seated. Take it out.', 'takeout');
  return null;
}
// An oral or nasal airway: oral with no gag reflex, nasal when the patient may gag. Measured, then placed.
function gAdj(s) {
  const p = s.pt, on = s.on, kind = p.gag ? 'npa' : 'opa', id = kind + p.size[kind];
  if (s.gagging) return H('Gagging. Take it out now.', 'takeout');
  if (on.opa && p.gag) return H('A gag reflex. Take the oral airway out.', 'takeout');
  if ((on.opa && on.opa !== p.size.opa) || (on.npa && on.npa !== p.size.npa)) return H('Wrong size. Take it out.', 'takeout');
  if (on.opa || on.npa || on.sga) return null;
  if (!s.measured[id]) return USE(kind === 'opa' ? 'Oral airway. Measure: mouth corner to earlobe.' : 'May gag: nasal airway. Measure: nose tip to earlobe.', id, 'measure');
  if (kind === 'npa' && !s.lubed[id]) return USE('Lubricate the nasal airway.', id, 'lube');
  return USE(kind === 'opa' ? 'Slide it in over the tongue.' : 'Slide it in along the floor of the nose.', id, 'insert');
}
// Vomit in the mouth: turn, suction, no more than 15 seconds a pass.
function gClear(s) {
  const p = s.pt, k = s.kit; if (!(p.fluid > 0.15)) return null;
  if (p.pos === 'supine') return H(p.trauma ? 'Vomit. Log-roll: head, neck, back in line.' : 'Vomit. Roll onto the side.', p.trauma ? 'logroll' : 'side');
  if (p.pos !== 'side') return null;
  if (!k.suction) return H('Switch the suction unit on.', 'suctionpower');
  if (!s.measured.suction) return USE('Measure the catheter: mouth corner to earlobe.', 'suction', 'measure');
  const last = s.rec.passes[s.rec.passes.length - 1];
  if (last && s.t - last.end < NUM.suctionRestSec) return WAIT('Let the patient breathe before the next pass.', true);
  return USE(`Suction. No more than ${NUM.suctionMaxSec} seconds.`, 'suction', 'suction');
}
// The bag mask can go on: patient on the back, no other oxygen on the face.
function gMask(s, text) {
  if (s.on.sga || s.mask) return null;
  if (s.pt.pos !== 'supine') return H('Roll onto the back for the bag.', 'supine');
  if (s.on.dev) return H(s.on.dev === 'nrb' ? 'Take the oxygen mask off first.' : 'Take the cannula off first.', 'takeoff');
  return H(text || 'Mask on the face. Seal it.', 'mask');
}
// The next breath: mask on, wait for the chest to fall, squeeze. The line answers the last squeeze.
function gBag(s) {
  const lb = s.lastBreath, since = lb ? s.t - lb.t : 99;
  if (s.mode2 === 'partner') return null;
  const m = gMask(s); if (m) return m;
  if (since < PLAY.beatSec) return WAIT(lb.kind === 'good' ? 'Chest rose. Let it fall. Count to 5.' : lb.kind === 'big' ? 'Too much air. Let it out. Count to 5.' : 'Let the air out. Count to 5.');
  const mine = lb && lb.by === 'you' && since < 20;
  return H(mine && lb.kind === 'big' ? 'Shorter squeeze. Stop when the chest lifts.' : mine && lb.cls === 'short' ? 'Hold longer. About 1 second.' : 'Squeeze and hold 1 second. Watch the chest.', 'bag', { hold: PLAY.beatHoldSec });
}
// Your partner can take the bag once the mask is on a face and they have seen three steady breaths from you.
function gHand(s, t) {
  if (s.mode2 === 'partner') return null;
  if (!s.mask && !s.on.sga) return gBag(s);
  return s.canHandover() && s.rhythmOk() ? H(t || 'Partner takes the bag. Your hands are free.', 'handover') : gBag(s);
}
// Ventilation carries on while you wait: with the partner if their breaths lift the chest, otherwise back in your hands.
function gKeep(s, text) {
  if (s.mode2 !== 'partner') return gHand(s);
  const lb = s.lastBreath;
  if (lb && lb.by === 'partner' && lb.kind !== 'good' && s.t - lb.t < 12) return H('The chest is not rising well. Take the bag back.', 'handover');
  if (s.partner.int < 60 / NUM.rateOk[1] || s.partner.int > 60 / NUM.rateOk[0]) return H(s.partner.int < 5 ? 'Your partner copied a fast rhythm. Take the bag back.' : 'Your partner copied a slow rhythm. Take the bag back.', 'handover');
  return WAIT(text, true);
}
const adjOk = s => { const p = s.pt, on = s.on; return !s.gagging && (p.gag ? on.npa === p.size.npa && !on.opa : on.opa === p.size.opa || on.npa === p.size.npa); };
const shownOk = (s, lo) => { const v = s.spo2(); return v != null && v >= lo && s.pt.sat >= lo; };
// Oxygen is reaching the patient: a device with oxygen running, or the bag with enough flow.
const o2Reaching = s => (s.on.dev ? s.o2To(s.on.dev) > 0 : (s.mask || !!s.on.sga) && s.o2To('bvm') >= NUM.bvmFlowOk[0]);
// The reading shows the target on room air, and has had time to settle there.
const roomAirOk = (s, lo) => !o2Reaching(s) && shownOk(s, lo || NUM.spo2Target) && s.fio2() < 0.23 && s.t - s.rec.o2Change >= NUM.roomAirSec;

// ---------------------------------------------------------------- score sheet lines
const capped = (it, when, cap, extra) => { if (when && it.got > cap) { it.got = cap; it.note += extra; } return it; };
const item = (label, pts, got, note, crit, key) => ({ label, pts, got: clamp(rnd(got), 0, pts), note, crit: !!crit, key: key || null });
// A miss that holds the whole call below an A, however many points the rest earns.
const capA = (it, when) => { if (it && when !== false && it.got < it.pts) it.cap = NUM.capPct; return it; };
const G = {
  respond(s, pts) { const ok = s.rec.respond != null; return item('Response checked', pts, ok ? pts : 0, ok ? 'You tapped, shouted and pinched before treating.' : 'Nobody checked how the patient responds. Tap, shout, pinch.', false, 'respond'); },
  checks(s, pts) { const R = s.rec, n = (R.respond != null) + (R.pulse != null); return item('Response and pulse checked', pts, pts * n / 2, n === 2 ? 'Response and neck pulse were both checked.' : R.respond != null ? 'The pulse was never felt. No breathing: check for a pulse.' : R.pulse != null ? 'The pulse was felt, but the response was never checked.' : 'Neither response nor pulse was checked.', false, 'respond'); },
  // The first stretch, before the first good breath, is allowed longer than any later one.
  gap(s, pts) {
    const R = s.rec, a = rnd(R.gapFirst), b = rnd(R.gapLate), X = NUM.gapFirstExtraSec, ok = NUM.gapOkSec, first = a - X >= b, over = Math.max(a - X, b), L = 'Never left without breaths';
    if (!R.firstDone) return item(L, pts, 0, R.yourN ? 'No breath lifted the chest.' : 'No breath was given.', over > NUM.gapCritSec, 'gap');
    return item(L, pts, over <= ok ? pts : over <= NUM.gapHalfSec ? pts / 2 : 0,
      (first ? `First breath that lifted the chest: ${a} seconds after you reached the patient.` : `Longest stretch with no breath that lifted the chest: ${b} seconds.`) + (over > ok ? ` Keep it under ${first ? ok + X : ok}.` : ''), over > NUM.gapCritSec, 'gap');
  },
  rate(s, pts) {
    const d = s.rec.ints, n = d.length, x = s.rec.xints, lo = 60 / NUM.rateOk[1], hi = 60 / NUM.rateOk[0];
    if (n < 3) {
      // breaths fitted between other jobs: no back-to-back run to time, so judge only that none came too fast
      if (n + x.length >= 3 && !d.concat(x).some(v => v < lo)) return item('Rate 10 to 12 a minute', pts, pts, 'Breaths were kept going between jobs, none too fast.', false, 'rate');
      return item('Rate 10 to 12 a minute', pts, 0, 'Too few breaths in a row to judge a rate.', false, 'rate');
    }
    const okN = d.filter(x => x >= lo - 1e-6 && x <= hi + 1e-6).length, ok = n - okN <= 1 ? 1 : okN / n,      /* one stray interval never costs marks */ fast = d.filter(x => x < lo).length, avg = rnd(60 / (d.reduce((a, x) => a + x, 0) / n));
    return item('Rate 10 to 12 a minute', pts, ok >= 0.8 ? pts : ok >= 0.5 ? pts / 2 : 0, `About ${avg} breaths a minute.` + (ok >= 0.8 ? '' : fast >= n - fast - rnd(ok * n) ? ' Often too fast: one breath every 5 to 6 seconds.' : ' Often too slow: one breath every 5 to 6 seconds.'), false, 'rate');
  },
  volume(s, pts) {
    const R = s.rec, n = s.breaths.length, big = R.bigN, w = big + R.fullN, vom = R.regurg != null, crit = w >= NUM.bigCritN || vom, why = R.regurgWhy;
    const note = vom ? (why === 'big' ? 'Too much air went in. The stomach filled and the patient vomited. Shorter squeezes.' : why === 'fast' ? 'The breaths came too fast. The stomach filled and the patient vomited.' : 'Air was squeezed in with the airway not opened. The stomach filled and the patient vomited.')
      : big ? `${big} of ${n} breaths were too big.${R.fullN ? ` ${R.fullN === 1 ? 'One' : R.fullN} emptied the whole bag.` : ''} Let go when the chest lifts.` : n ? 'No breath was too big.' : 'No breaths were given.';
    const held = R.bigHoldN >= NUM.bigHoldCapN;
    return capA(item('Just enough air to lift the chest', pts, crit || !n || held ? 0 : w <= 1 ? pts : w <= 3 ? pts / 2 : 0, note + (held && !vom ? ` ${R.bigHoldN} squeezes were held over ${NUM.bigHoldSec} seconds.` : ''), crit, 'hard'), held);
  },
  rise(s, pts, need) { const g = s.rec.goodN, big = s.rec.bigN; return item('Chest seen to rise', pts, g >= need ? pts : g >= need / 2 ? pts / 2 : 0, g ? `${g} ${g === 1 ? 'breath' : 'breaths'} lifted the chest well.` + (g < need ? ` This call asks for ${need}.` : '') : big ? `No breath was the right size. ${big} lifted the chest too high.` : 'No breath lifted the chest.'); },
  bagO2(s, pts) {
    const R = s.rec, tm = rnd(R.bagNoO2T), L = 'Oxygen on the bag', F = NUM.bvmFlowOk;
    if (!(R.bagT > 0)) return item(L, pts, 0, 'The bag was never used.', false, 'bagO2');
    if (!s.o2Avail() && !R.bagO2) return item(L, pts, pts, 'No oxygen was left to attach.', false, 'bagO2');
    if (!R.bagO2) return R.bagLowT > 5 ? capA(item(L, pts, 0, `Oxygen reached the bag, but the flow was too low. The bag needs ${F[0]} to ${F[1]} L/min.`, false, 'bagO2')) : item(L, pts, 0, 'The bag ran on room air the whole time. A cylinder was right there.', R.bagT >= 60, 'bagO2');
    return item(L, pts, tm <= NUM.bagNoO2OkSec ? pts : tm <= NUM.bagNoO2OkSec * 2 ? pts / 2 : 0, tm < 1 ? 'Oxygen was on the bag from the first breath.' : `Oxygen reached the bag after ${tm} seconds of breaths without enough.`, false, 'bagO2');
  },
  // Open by hand, or lying on the side: both keep the tongue off the back of the throat.
  head(s, pts) {
    const R = s.rec, p = s.pt, L = 'Airway opened by hand';
    if (R.headT == null) return p.pos === 'side' ? item(L, pts, pts, 'On the side the tongue falls forward. The airway stayed open.') : item(L, pts, 0, p.trauma ? 'The jaw was never pushed forward.' : 'The head was never tilted.');
    if (R.tiltTrauma) return item(L, pts, pts * 0.4, 'The head was tilted with a possible neck injury. Jaw thrust first.');
    return item(L, pts, pts, R.headKind === 'jaw' ? (p.trauma ? 'Jaw thrust, with the neck kept still.' : 'Jaw thrust.') : R.jawT != null ? 'Jaw thrust first, then a head tilt.' : 'Head tilt, chin lift.');
  },
  // Graded on what is in the patient at the end, or on the last one used if the patient has woken.
  adjunct(s, pts) {
    const p = s.pt, on = s.on, R = s.rec, L = 'Right oral or nasal airway, measured', need = p.avpu === 'U' || p.avpu === 'P';
    const kind = on.opa ? 'opa' : on.npa ? 'npa' : null, recs = R.adj.filter(a => a.kind !== 'sga');
    if (on.sga && s.id !== 'sga') return item(L, pts, 0, 'An airway tube was left in where an oral or nasal airway would do.');
    let a = null;
    if (kind) a = recs.filter(x => x.kind === kind && x.size === on[kind]).pop() || { kind, size: on[kind], sizeOk: on[kind] === p.size[kind], measured: true, lubed: true, kindOk: true, given: true };
    else if (!need && recs.length) a = recs[recs.length - 1];                         // awake again: the airway did its job and came out
    if (!a) {
      if (!need) return item(L, pts, 0, 'No oral or nasal airway was placed while the patient needed one.');
      if (recs.some(x => x.kindOk)) return item(L, pts, pts * 0.3, 'The airway was taken out again while the patient still needed it.');
      if (p.pos === 'side' && !s.needVent()) return item(L, pts, pts * 0.5, 'No oral or nasal airway was placed. On the side the airway stayed open without one.');
      return item(L, pts, 0, 'No oral or nasal airway was placed.');
    }
    const what = a.kind === 'opa' ? 'oral' : 'nasal';
    if (a.kind === 'opa' && kind && p.gag) return item(L, pts, 0, 'An oral airway was left in a patient who gags. A nasal airway is tolerated.');
    if (a.given) return item(L, pts, pts, `The ${what} airway was already in when you took over.`);
    // sized by elimination: the sizes either side were both held to the face and seen not to fit
    const others = Object.keys(ITEMS).filter(k => ITEMS[k].kind === a.kind && ITEMS[k].size !== a.size), elim = !a.measured && a.sizeOk && others.length > 0 && others.every(k => s.measured[k]);
    if (elim) a = Object.assign({}, a, { measured: true });
    const got = pts * (0.4 + (a.sizeOk ? 0.3 : 0) + (a.measured ? (a.kind === 'npa' ? 0.15 : 0.3) : 0) + (a.kind === 'npa' && a.lubed ? 0.15 : 0));
    return capA(item(L, pts, got, `The ${what} airway was ${a.sizeOk ? 'the right size' : 'the wrong size'}, ${elim ? 'sized against the other two' : a.measured ? 'measured first' : 'not measured'}${a.kind === 'npa' ? (a.lubed ? ', lubricated' : ', not lubricated') : ''}.`), !a.sizeOk || !a.measured);
  },
  gag(s, pts) {
    const R = s.rec, m = rnd(R.gagMax), stall = R.gagStall > 1, crit = R.gagRe > 0 || R.gagMax > NUM.gagCritSec;
    const note = R.gagRe ? 'The oral airway was pushed back in after a gag, and the patient vomited.' : stall ? `You reached for the mouth, then left the airway in a gagging throat ${rnd(R.gagStall)} seconds more.` : m ? `The patient gagged on it for ${m} seconds before you reached to take it out.` : 'Nothing was left in a gagging throat.';
    // a slow reach costs points; only past gagCapSec, or reaching and then leaving it in, holds the call below an A
    return capA(item('Airway out at the first gag', pts, crit ? 0 : R.gagMax <= (R.gagAllow || NUM.gagOkSec) && !stall ? pts : pts / 2, note, crit, 'gag'), crit || R.gagMax > NUM.gagCapSec || stall);
  },
  suction(s, pts) {
    const R = s.rec, raw = R.passMax, m = rnd(raw), lim = NUM.suctionMaxSec, L = `No suction pass over ${lim} seconds`, rest = R.restBad;
    if (!R.passes.length) return item(L, pts, 0, 'No suction was done.', false, 'suction');
    const got = rest != null ? 0 : raw <= lim + 0.05 ? pts : m <= 20 ? pts / 2 : 0;
    return capA(item(L, pts, got, `Longest pass: ${m} seconds.` + (raw > lim + 0.05 ? ' The patient gets no air while you suction.' : '') + (rest != null ? ` A second pass came after only ${rnd(rest)} seconds. Let the patient breathe between passes.` : ''), raw >= NUM.suctionCritSec - 0.05, 'suction'), raw > lim + 0.05);
  },
  sat(s, pts, lo, hi) {
    const R = s.rec, L = 'SpO2 on target at the end', tgt = hi ? `${lo} to ${hi}%` : `${lo}% or more`;
    if (!R.probeEver) return capA(item(L, pts, 0, 'No oximeter was ever put on. Nothing showed the SpO2.', false, 'sat'));
    if (s.needVent() && s.leftAtEnd()) return item(L, pts, 0, 'The patient was not breathing and nobody was ventilating at the end.', false, 'sat');
    const read = s.spo2() != null, v = s.seen(), end = read ? `The oximeter read ${v}% at the end.` : s.on.probe ? `The oximeter had not settled. SpO2 was about ${v}% at the end.` : `The oximeter was off at the end. SpO2 was about ${v}%.`;
    if (hi && v > hi) return item(L, pts, v <= hi + 2 ? pts / 2 : 0, `${end} The target here is ${tgt}.`, false, 'sat');
    // a reading that lags behind a fast climb is not a settled reading: with an upper limit, the patient's real level decides
    if (hi && read && rnd(s.pt.sat) > hi) { const tr = rnd(s.pt.sat); return item(L, pts, tr <= hi + 2 ? pts / 2 : 0, `The oximeter read ${v}% and was still climbing fast, past ${hi}%. Wait for it to settle. The target here is ${tgt}.`, false, 'sat'); }
    return item(L, pts, v >= lo ? pts : v >= lo - 3 && s.rising() ? pts / 2 : 0, end + (v >= lo ? '' : ` The target is ${tgt}.`), false, 'sat');
  },
  // Oxygen at the end. Where the call is not about oxygen, a steady on-target reading on room air needs none.
  oxygen(s, pts, must) {
    const on = s.on, L = 'Oxygen on at the right flow', f = on.dev ? s.o2To(on.dev) : 0, r = on.dev === 'nrb' ? NUM.nrbFlow : NUM.cannulaFlow;
    if (!on.dev) {
      if (o2Reaching(s)) return item(L, pts, pts, `Oxygen ran to the bag at ${s.o2To('bvm')} L/min.`);
      if (!must && roomAirOk(s)) return item(L, pts, pts, `SpO2 held at ${s.spo2()}% on room air with the airway open. No oxygen was needed.`);
      return item(L, pts, 0, 'No oxygen device was on the face at the end.');
    }
    const ok = f >= r[0] && f <= r[1];
    return item(L, pts, ok ? pts : f > 0 ? pts / 2 : 0, `${on.dev === 'nrb' ? 'Non-rebreather' : 'Cannula'} at ${f} L/min.` + (ok ? '' : ` It needs ${r[0]} to ${r[1]}.`));
  },
  // A device run outside its flow range: marked after 15 seconds, a critical miss after a minute.
  flow(s, pts) {
    const R = s.rec, lo = rnd(R.nrbLowT), hi = rnd(R.canHighT), top = rnd(R.nrbHighT), N = NUM.nrbFlow, C = NUM.cannulaFlow;
    if (lo <= 15 && hi <= 15 && top <= 15) return null;
    const note = lo > 15 && lo >= hi ? `The non-rebreather ran under ${N[0]} L/min for ${lo} seconds. Its bag goes flat and the patient rebreathes.` : hi > 15 ? `The cannula ran above ${C[1]} L/min for ${hi} seconds. It gives no more oxygen and hurts the nose.` : `The non-rebreather ran above ${N[1]} L/min for ${top} seconds. That only empties the cylinder.`;
    const f = s.on.dev ? s.o2To(s.on.dev) : 0, left = s.on.dev === 'cannula' ? f > C[1] && hi > 15 : s.on.dev === 'nrb' ? f > 0 && f < N[0] && lo > 15 : false;      // still wrong at the end: never corrected
    return capA(item('Flow matched to the device', pts, 0, note + (left ? ' It was still set that way at the end.' : ''), lo > NUM.flowCritSec || hi > NUM.flowCritSec || left, 'flow'), lo > 30 || hi > 30 || top > 30 || left);      // a slip put right within half a minute costs marks, not the A
  },
};

// ---------------------------------------------------------------- patients
const PEOPLE = {
  sob: ['Walter Greaves', 71, 'm'], snore: ['Dennis Okoro', 58, 'm'], vomit: ['Ray Lindqvist', 44, 'm'], apnea: ['Nora Whitlock', 63, 'f'], seal: ['Hugh Varga', 67, 'm'],
  opioid: ['Jesse Brandt', 29, 'm'], choke: ['Irene Castellano', 52, 'f'], sga: ['Otto Reinholt', 70, 'm'], tank: ['Stan Mirza', 66, 'm'],
};
function patient(s, key, o) {
  const who = PEOPLE[key], m = who[2] === 'm', i = Math.floor(s.rand() * 3);
  const p = s.pt = Object.assign({ name: who[0], age: who[1], He: m ? 'He' : 'She', he: m ? 'he' : 'she', his: m ? 'his' : 'her', His: m ? 'His' : 'Her', him: m ? 'him' : 'her',
    kg: 75, avpu: 'U', gag: false, rr: 14, depth: 1, drive: 1, pulse: true, hr0: 90, pos: 'supine', head: 'neutral', fluid: 0, fb: 0, hardSeal: 0, trauma: false, copd: false, arrest: false, opioid: 0,
    lungB: 1, lungK: 0.85, spo2: 96, paco2: 40, stomach: 0, sound0: '', says: '', size: { opa: NUM.opaMm[i], npa: NUM.npaMm[i] } }, o);
  p.vt = rnd(p.kg * NUM.vtMlKg / 10) * 10;
  p.size.sga = p.kg < NUM.sgaKg[4][0] ? 3 : p.kg <= NUM.sgaKg[4][1] ? 4 : 5;
  p.pao2 = po2For(p.spo2); p.sat = satOf(p.pao2); p.hr = p.hr0 + clamp((95 - p.sat) * 1.5, 0, 40);
  if (o.lungB != null) p.lungK = p.pao2 / Math.pow(Math.max(25, 0.21 * 713 - p.paco2 / 0.8), p.lungB);   // sick lungs: steady at the starting SpO2 on room air, and slow to answer to oxygen
  return p;
}
const pick = (s, a) => a[Math.floor(s.rand() * a.length)];

// ---------------------------------------------------------------- the calls
export const SCENARIOS = [
  // ---------------------------------------------------------------- 1
  { id: 'check', name: 'Cylinder check', line: 'Start of shift. Check the oxygen before the first call.', teach: 'Read the gauge, work out the minutes, decide.', task: 'Fill in the check sheet. Leave the cylinder ready. Then Finish.', minutes: 10, variants: ['keep', 'swap', 'big'],
    open: s => `Check sheet: will this cylinder last ${s.task.need} minutes at ${s.task.flow} L/min?`,
    setup(s) {
      const v = s.variant, k = s.kit, size = v === 'big' ? 'E' : 'D', psi = pick(s, v === 'keep' ? [1700, 1800, 1900, 2000] : v === 'swap' ? [700, 800, 900, 1000] : [1000, 1100, 1200]);
      k.cyl = mkCyl('A', size, psi); k.spare = mkCyl('B', size, NUM.cylFullPsi);
      s.task = { flow: v === 'big' ? 10 : 15, need: v === 'big' ? 20 : 15, psi0: psi, factor: NUM.cylFactor[size], min: wholeMinutes(psi, NUM.cylFactor[size], v === 'big' ? 10 : 15) };
      s.task.right = s.task.min >= s.task.need ? 'keep' : 'swap';
      s.sheet = { psi: null, psiAt: 0, psiCyl: null, min: null, decide: null, field: null, buf: '' };
    },
    hint(s) {
      const k = s.kit, sh = sheetOf(s), T = s.task, R = s.rec;
      if (!checkOk.psi(s)) {
        if (s.gauge < 100) { const h = gSupply(s); if (h) return h.want === 'valve' && !k.valve ? H('Open the valve. Watch the gauge needle.', 'valve') : h; }
        return KEYIN('Read the needle. Write the pressure.', 'psi', round50(s.gauge));
      }
      const min = checkMin(s), right = checkRight(s), swapped = k.cyl.id !== sh.psiCyl;
      if (!checkOk.min(s)) return KEYIN(`(${checkRef(s)} − ${NUM.residualPsi}) × ${T.factor} ÷ ${T.flow}. Round down.`, 'min', min);
      if (sh.decide !== right) return H(right === 'keep' ? `${min} minutes covers the ${T.need} needed. Keep it.` : `${min} minutes is short of ${T.need}. Swap it.`, 'decide:' + right);
      if (right === 'swap') { if (!swapped) return gSupply(s, true); if (!k.reg.on || !k.reg.washer) return gSupply(s); if (R.swapChk == null) return H('Open the valve. Listen for a hiss.', 'valve'); }
      else if (!k.reg.on || !k.reg.washer) { const h = gSupply(s); if (h) return h; }
      if (k.valve) return H('All checked. Close the valve.', 'valve');
      if (k.reg.p > 20) return k.flow > 0 ? WAIT('The trapped pressure bleeds off.') : H('Bleed the regulator: turn the flow on.', 'flow:up');
      if (k.flow > 0) return FLOW('Flow back to 0.', 0);
      return FIN('Sheet done. Valve closed, gauge at zero. Finish.');
    },
    grade(s) {
      const k = s.kit, sh = sheetOf(s), T = s.task, R = s.rec, ref = checkRef(s), min = checkMin(s), right = checkRight(s), read = sh.psi != null, live = sh.psiAt > 50;
      const swapped = sh.psiCyl ? k.cyl.id !== sh.psiCyl : k.cyl.id !== 'A', ready = !k.valve && k.reg.on && k.reg.p <= 20 && k.flow === 0, running = k.valve && k.reg.on && k.flow > 0, dm = sh.min == null ? null : Math.abs(sh.min - min);
      return [
        // judged against the needle at the moment the reading was written; a number written with the valve closed was not read off anything
        item('Gauge read', 20, checkOk.psi(s) ? 20 : 0, !read ? 'No pressure was written down.' : !live ? `You wrote ${sh.psi} psi with the needle on zero. Open the valve to read the gauge.` : `You wrote ${sh.psi} psi. The needle was on ${ref}.`, read && !live),
        item('Minutes worked out', 25, dm == null ? 0 : dm <= 1 ? 25 : dm <= 3 ? 10 : 0, sh.min == null ? 'No minutes were written down.' : `You wrote ${sh.min} minutes. (${ref} − ${NUM.residualPsi}) × ${T.factor} ÷ ${T.flow} = ${min}.`),
        item('Keep or swap', 20, sh.decide === right ? 20 : 0, sh.decide == null ? 'No decision was ticked.' : `You ticked ${sh.decide}. ${min} minutes against ${T.need} needed means ${right}.`, sh.decide === 'keep' && right === 'swap'),
        right === 'swap'
          ? capA(item('Cylinder changed and sealed', 20, swapped && k.reg.on && k.reg.washer ? (R.swapChk != null ? 20 : 12) : 0, !swapped ? (sh.decide === 'swap' ? 'You ticked swap, then left the short cylinder in service.' : 'The short cylinder is still in service.') : !k.reg.on ? 'The regulator was left off the new cylinder.' : R.swapChk != null ? 'New cylinder on, washer in place, valve opened to check: no hiss.' : 'New cylinder on, but the valve was never opened to check it.', !swapped), swapped)
          : item('Good cylinder left in service', 20, sh.decide == null ? 0 : !swapped && k.reg.on && k.reg.washer ? 20 : swapped && k.reg.on ? 10 : 0, sh.decide == null ? 'No decision was made about the cylinder.' : swapped ? 'A cylinder with enough in it was swapped out. That wastes a good cylinder.' : k.reg.on ? 'The cylinder stayed in service.' : 'The regulator was left off the cylinder.'),
        item('Left closed and bled', 15, !R.valveOpened ? 0 : ready ? 15 : !k.valve && k.reg.on ? 8 : 0, !R.valveOpened ? 'The valve was never opened, so nothing was checked.' : ready ? 'Valve closed, gauge at zero, flow at 0.' : running ? `Oxygen was left running at ${k.flow} L/min. The cylinder would be empty before the first call.` : k.valve ? 'The valve was left open.' : !k.reg.on ? 'The regulator was left off.' : k.flow > 0 ? 'The flow selector was left on.' : 'Pressure was left trapped in the regulator.', running),
      ];
    } },
  // ---------------------------------------------------------------- 2
  { id: 'sob', name: 'Short of breath', line: '71-year-old man, short of breath at home.', teach: 'Pick the device for the need. Step the flow to reach the target.', task: 'Treat him. Finish when the SpO2 is on target and steady.', minutes: 10, variants: ['mild', 'severe', 'copd'],
    open: s => `${s.pt.name}, ${s.pt.age}, sits bolt upright in a chair, working to breathe.`,
    setup(s) {
      const v = s.variant, j = Math.floor(s.rand() * 3) - 1;
      patient(s, 'sob', Object.assign({ avpu: 'A', gag: true, pos: 'sit', kg: 82 }, v === 'severe' ? { rr: 30, depth: 0.55, spo2: 82 + j, paco2: 34, lungB: 0.373, hr0: 104, sound0: 'Crackles, fast and laboured', says: '"Can\'t... get my... breath." Two words at a time.', needNrb: true }
        : v === 'mild' ? { rr: 22, depth: 0.7, spo2: 91 + j, paco2: 36, lungB: 0.6, hr0: 92, sound0: 'A faint wheeze', says: '"I feel a bit short of breath since this morning." Full sentences.' }
        : { rr: 24, depth: 0.45, spo2: 84 + j, paco2: 52, lungB: 0.386, hr0: 98, copd: true, sound0: 'Wheezing through pursed lips', says: '"It\'s my COPD again, my bad lungs. I use oxygen at home." Short phrases.' }));
    },
    hint(s) {
      const p = s.pt, k = s.kit, R = s.rec, lo = p.copd ? NUM.copdTarget[0] : NUM.spo2Target, hi = p.copd ? NUM.copdTarget[1] : 100, dev = s.on.dev, C = NUM.cannulaFlow;
      if (R.respond == null) return H('Talk to him. Hear how he answers.', 'respond');
      if (!s.on.probe) return H('Clip the oximeter on a finger.', 'probe');
      const v = s.spo2(); if (v == null) return WAIT('Wait for the reading.');
      if (!s.o2Avail()) return FIN('No oxygen left. Finish.');
      if (!dev) {
        if (p.needNrb || (R.off && R.off.dev === 'cannula' && R.off.flow >= C[1] && rnd(p.sat) < lo)) return gNrb(s);
        return gO2(s, 'cannula', 2, 'cannula') || USE(p.copd ? 'Long-term lung disease (COPD): start low. Cannula on.' : 'Cannula on: prongs in the nose.', 'cannula', 'puton');
      }
      const settled = s.t - R.o2Change >= NUM.settleSec, sat = rnd(p.sat);   // the guide acts only when the reading and the patient agree
      if (dev === 'cannula') {
        const h = gSupply(s) || (k.tube !== 'cannula' ? H('Oxygen tubing onto the cannula.', 'tube:cannula') : null) || (k.flow < C[0] ? FLOW('Flow to 2 L/min.', 2) : k.flow > C[1] ? FLOW(`A cannula takes ${C[1]} at most.`, C[1]) : null); if (h) return h;
        if (settled && v < lo && sat < lo) return k.flow < C[1] ? FLOW(`Still under ${lo}%. One step more.`, NUM.flows[NUM.flows.indexOf(k.flow) + 1]) : H('Not enough. Change to the non-rebreather.', 'takeoff');
        if (settled && v > hi && sat > hi) return k.flow > C[0] ? FLOW(`Over ${hi}%. Too much for COPD. One step down.`, NUM.flows[NUM.flows.indexOf(k.flow) - 1]) : H(`Over ${hi}% on 1 L/min. Take the cannula off.`, 'takeoff');
      } else {
        if (!(s.o2To('nrb') > 0)) return H('No oxygen in that mask. Take it off.', 'takeoff');
        if (!p.needNrb && !(R.off && R.off.dev === 'cannula') && !(R.devOn && R.devOn.flow > 0)) return H('Start with the cannula. Take the mask off.', 'takeoff');
        const h = gNrb(s); if (h) return h;
        if (settled && p.copd && v > hi && sat > hi) return H(`Over ${hi}%. Too much for COPD. Mask off.`, 'takeoff');
      }
      if (settled && v >= lo && v <= hi && sat >= lo && sat <= hi) return FIN(`SpO2 ${v}% and steady. Finish.`);
      return WAIT(`Give it ${NUM.settleSec} seconds. Watch the SpO2.`, true);
    },
    grade(s) {
      const p = s.pt, R = s.rec, d = R.devOn, lo = p.copd ? NUM.copdTarget[0] : NUM.spo2Target, given = R.o2T != null, t = given ? s.since(R.o2T) : null, bad = rnd(R.badFlowT), drop = rnd(R.sat0 - R.lowSat), over = rnd(R.overT);
      return [
        item('Oximeter on', 10, s.on.probe ? 10 : 0, s.on.probe ? 'The oximeter was on a finger.' : 'No oximeter: you had no number to treat to.'),
        item('Oxygen running within 2 minutes', 15, t == null ? 0 : t <= 120 ? 15 : t <= 240 ? 8 : 0, t == null ? 'No oxygen ever reached the patient.' : `Oxygen reached the patient at ${rnd(t)} seconds.`),
        item('Device ready before it went on', 10, !d ? 0 : d.dev === 'nrb' ? (d.fill >= 0.8 ? 10 : d.flow > 0 ? 5 : 0) : d.flow > 0 || (given && R.canDryT <= 10) ? 10 : 5, !d ? 'No device went on.' : d.dev === 'nrb' ? (d.fill >= 0.8 ? 'The reservoir was full before the mask went on.' : 'The mask went on with a flat reservoir. Fill it with a thumb on the valve first.') : d.flow > 0 ? 'Oxygen was running before the cannula went on.' : given && R.canDryT <= 10 ? 'Oxygen was running within seconds of the cannula going on.' : 'The cannula went on with no oxygen running.'),
        capped(Object.assign(G.oxygen(s, 20, true), { key: 'flow' }), bad > 15, 10, ` Earlier the flow did not suit the device for ${bad} seconds.`),
        G.sat(s, 30, lo, p.copd ? NUM.copdTarget[1] : 0),
        p.copd ? item('Not over-oxygenated', 15, !given ? 0 : over <= 45 ? 15 : over <= 120 ? 8 : 0, !given ? 'No oxygen was given.' : over < 1 ? `SpO2 never went over ${NUM.copdTarget[1]}%.` : `SpO2 was over ${NUM.copdTarget[1]}% for ${over} seconds.` + (R.drowsy ? ' He grew drowsy and breathed slower.' : ''))
          : item('SpO2 never fell further', 15, !given ? 0 : drop <= 3 ? 15 : drop <= 6 ? 8 : 0, !given ? 'No oxygen was given.' : drop <= 0 ? 'SpO2 never dropped below where it started.' : `SpO2 fell ${drop} points from where it started.`),
      ];
    } },
  // ---------------------------------------------------------------- 3
  { id: 'snore', name: 'Noisy breathing', line: 'Man found on the floor at home. Not answering.', teach: 'Open the airway. Measure the oral or nasal airway to size it.', task: 'Treat him. Finish when he moves air quietly and the SpO2 is up.', minutes: 10, variants: ['plain', 'trauma', 'gag'],
    open: s => (s.variant === 'trauma' ? `${s.pt.name}, ${s.pt.age}, lies at the foot of a ladder. Loud snoring breaths.` : `${s.pt.name}, ${s.pt.age}, lies on his back on the kitchen floor. Loud snoring breaths.`),
    setup(s) { const v = s.variant; patient(s, 'snore', { kg: 88, avpu: v === 'gag' ? 'P' : 'U', gag: v === 'gag', trauma: v === 'trauma', rr: 16, depth: 0.85, spo2: 89 + Math.floor(s.rand() * 2), paco2: 52, hr0: 88 }); },
    hint(s) {
      const R = s.rec;
      if (R.respond == null) return H('Check for a response.', 'respond');
      let h = gClear(s) || gHead(s) || gAdj(s); if (h) return h;
      if (!s.on.probe) return H('Clip the oximeter on a finger.', 'probe');
      if (!s.on.dev && roomAirOk(s)) return FIN('Quiet breathing, SpO2 on target. Finish.');
      h = gNrb(s); if (h) return h;
      if (!s.o2Avail() && !o2Reaching(s)) return FIN('No oxygen left. Finish.');
      if (!shownOk(s, NUM.spo2Target)) return WAIT('Quiet breathing now. Watch the SpO2 climb.', true);
      return FIN('Airway open, oxygen on. Finish.');
    },
    grade(s) { return [G.respond(s, 10), G.head(s, 20), G.adjunct(s, 35), G.oxygen(s, 15), G.sat(s, 20, NUM.spo2Target)]; } },
  // ---------------------------------------------------------------- 4
  { id: 'vomit', name: 'Gurgling', line: 'Man collapsed in a bar. Bystanders say he was sick.', teach: 'Turn, suction, then oxygen.', task: 'Treat him. Finish when the mouth is clear and the SpO2 is up.', minutes: 10, variants: ['side', 'trauma', 'heavy'],
    open: s => (s.variant === 'trauma' ? `${s.pt.name}, ${s.pt.age}, lies at the bottom of the cellar steps. Wet, gurgling breaths.` : `${s.pt.name}, ${s.pt.age}, lies on his back between the tables. Wet, gurgling breaths.`),
    setup(s) { const v = s.variant; patient(s, 'vomit', { kg: 84, avpu: 'U', trauma: v === 'trauma', rr: 14, depth: 0.8, spo2: (v === 'heavy' ? 86 : 88) + Math.floor(s.rand() * 2), paco2: 48, hr0: 94, fluid: v === 'heavy' ? 1.7 : 0.6 }); },
    hint(s) {
      const R = s.rec;
      let h = gClear(s); if (h) return h;
      const last = R.passes[R.passes.length - 1];
      if (R.look == null || (last && R.look < last.end)) return H('Look in the mouth.', 'look');
      if (R.respond == null) return H('Check for a response.', 'respond');
      if (!s.on.probe) return H('Clip the oximeter on a finger.', 'probe');
      if (!s.on.dev && roomAirOk(s)) return FIN('Mouth clear, SpO2 on target. Finish.');
      h = gNrb(s); if (h) return h;
      if (!s.o2Avail() && !o2Reaching(s)) return FIN('No oxygen left. Finish.');
      if (!shownOk(s, NUM.spo2Target)) return WAIT('Mouth clear. Watch the SpO2 climb.', true);
      return FIN('Clear airway, oxygen on. Finish.');
    },
    grade(s) {
      const R = s.rec, p = s.pt, t1 = R.sideT == null ? null : s.since(R.sideT), t2 = R.passes.length ? s.since(R.passes[0].t0) : null, clear = p.fluid <= 0.15;
      // The mouth can clear without suction: it drains on the side, or a finger scoops it out. Suction is then not owed.
      const spared = !R.passes.length && clear && (R.sideT != null || R.swept > 0), how = R.sideT != null ? 'The mouth drained clear on the side. No suction was needed.' : 'The mouth was scooped clear by finger. No suction was needed.';
      return [
        t1 == null && clear && R.passes.length ? capA(item('Turned to drain', 15, 8, 'Suctioned clear on his back. Turning first lets it drain away from the lungs.', false, 'spine')) : item('Turned to drain', 15, t1 == null ? 0 : (p.trauma && R.sideKind === 'side' ? 5 : t1 <= NUM.turnSec ? 15 : t1 <= NUM.turnSec * 2 ? 8 : 0), t1 == null ? 'He was left flat on his back with vomit in the mouth.' : p.trauma && R.sideKind === 'side' ? 'He was rolled without a log-roll. A fall means a possible neck injury.' : `On his side ${rnd(t1)} seconds after you reached him${p.trauma ? ', spine in line' : ''}.`, false, 'spine'),
        spared ? item('Suction within a minute', 20, 20, how) : item('Suction within a minute', 20, t2 == null ? 0 : t2 <= NUM.suctionStartSec ? 20 : t2 <= NUM.suctionStartSec * 2 ? 10 : 0, t2 == null ? 'No suction was done.' : `Suction started ${rnd(t2)} seconds after you reached him.`),
        spared ? item('Catheter measured first', 10, 10, how, false, 'deep') : item('Catheter measured first', 10, R.passes.length && !R.deep ? 10 : 0, !R.passes.length ? 'No suction was done.' : R.deep ? 'The catheter went in without a measured depth.' : 'Measured mouth corner to earlobe before it went in.', false, 'deep'),
        spared ? item(`No suction pass over ${NUM.suctionMaxSec} seconds`, 15, 15, how, false, 'suction') : G.suction(s, 15),
        item('Mouth clear at the end', 15, clear ? 15 : 0, clear ? 'The mouth was clear.' : 'Vomit was still pooled in the mouth.'),
        G.oxygen(s, 10), G.sat(s, 15, NUM.spo2Target),
      ];
    } },
  // ---------------------------------------------------------------- 5
  { id: 'apnea', name: 'Not breathing', line: 'Woman collapsed at home. Family say she is not breathing.', teach: 'Seal, squeeze, watch the chest. One breath every 5 to 6 seconds.', task: 'Treat her. Finish when she is ventilated well and the SpO2 is up.', minutes: 10, variants: ['std', 'frail'], goodNeed: 6,
    open: s => `${s.pt.name}, ${s.pt.age}, lies still on the bedroom floor. Her chest is not moving.`,
    setup(s) { const v = s.variant; patient(s, 'apnea', Object.assign({ avpu: 'U', rr: 0, depth: 0, spo2: 88, paco2: 55, hr0: 96 }, v === 'frail' ? { kg: 45, age: 84 } : { kg: 70 })); },
    hint(s) {
      const R = s.rec;
      if (R.respond == null) return H('Check for a response.', 'respond');
      if (R.pulse == null) return H('Not breathing. Feel for a pulse.', 'pulse');
      let h = gClear(s) || gHead(s); if (h) return h;
      if (R.yourN < 4 && s.mode2 !== 'partner') return gBag(s);
      if (!adjOk(s)) return gHand(s) || gAdj(s);
      if (s.o2Avail() && s.o2To('bvm') < NUM.bvmFlow) return gHand(s) || gO2(s, 'bvm', NUM.bvmFlow, 'bag');
      if (!s.on.probe) return gHand(s) || H('Clip the oximeter on a finger.', 'probe');
      if (R.goodN < 6 || !shownOk(s, NUM.spo2Target)) return gKeep(s, 'Partner keeps the rhythm. Watch chest and SpO2.');
      return gMask(s) || FIN('Chest rising, oxygen on, SpO2 up. Finish.');
    },
    grade(s) { return [G.checks(s, 10), G.gap(s, 20), G.head(s, 5), G.adjunct(s, 10), G.rise(s, 15, 6), G.rate(s, 15), G.volume(s, 10), G.bagO2(s, 10), G.sat(s, 5, NUM.spo2Target)]; } },
  // ---------------------------------------------------------------- 6
  { id: 'seal', name: 'Hard to seal', line: 'Unresponsive man, not breathing. Fire crew on scene.', teach: 'No chest rise: reposition, oral airway, two hands on the mask.', task: 'Take over the airway. Finish when the chest rises and the SpO2 climbs.', minutes: 10, variants: ['beard', 'noteeth'], goodNeed: 6,
    open: s => (s.variant === 'beard' ? `${s.pt.name}, ${s.pt.age}, a big man with a full beard. Firefighter: "He has a pulse. I can't get air in."` : `${s.pt.name}, ${s.pt.age}, thin, no teeth, sunken cheeks. Firefighter: "He has a pulse. I can't get air in."`),
    setup(s) {
      const v = s.variant, k = s.kit;
      patient(s, 'seal', Object.assign({ avpu: 'U', rr: 0, depth: 0, spo2: 86, paco2: 58, hr0: 100 }, v === 'beard' ? { kg: 96, hardSeal: 0.55 } : { kg: 60, age: 81, hardSeal: 0.6 }));
      k.valve = true; k.reg.p = k.cyl.psi; k.tube = 'bvm'; k.flow = NUM.bvmFlow; s.on.probe = true; s.known.avpu = 'U'; s.known.pulse = rnd(s.pt.hr); s.rec.respond = s.rec.pulse = 0;
    },
    hint(s) {
      const R = s.rec;
      let h = gClear(s) || gHead(s) || gAdj(s); if (h) return h;
      if (s.mode2 === 'partner') return H('One pair of hands cannot seal this face. Take it back.', 'handover');
      if (s.mode2 === 'solo' && R.leakSeen) return gMask(s) || H('Leak under one hand. Both hands seal: partner squeezes.', 'duo');
      if (!s.on.probe && R.goodN >= 6) return H('Clip the oximeter on a finger.', 'probe');
      if (R.goodN >= 6 && s.o2Avail() && s.o2To('bvm') < NUM.bvmFlowOk[0]) { const h2 = gO2(s, 'bvm', NUM.bvmFlow, 'bag'); if (h2) return h2; }
      if (R.goodN < 6 || !shownOk(s, 90)) return gBag(s);
      return gMask(s) || FIN('Good seal, chest rising, SpO2 climbing. Finish.');
    },
    grade(s) {
      // scored on the breaths that went in with two hands on the mask, not on where your hands are at Finish
      const R = s.rec, n = R.duoN;
      return [G.head(s, 10), G.adjunct(s, 15), item('Two-person seal', 25, n >= 3 ? 25 : n ? 12 : 0, n ? `${n} ${n === 1 ? 'breath' : 'breaths'} went in with both your hands sealing the mask.` : 'One hand could not seal this face. Use both hands and let your partner squeeze.'), G.rise(s, 20, 6), G.rate(s, 10), G.volume(s, 10), G.sat(s, 10, 90)];
    } },
  // ---------------------------------------------------------------- 7
  { id: 'opioid', name: 'Slow breathing', line: 'Man found in a stairwell, barely breathing.', teach: 'Breathe for him first. Then naloxone. Then look again.', task: 'Treat him. Finish when he breathes well on his own with oxygen on.', minutes: 14, variants: ['in', 'im', 'repeat'],
    open: s => `${s.pt.name}, ${s.pt.age}, slumped on a landing. Blue lips. A breath every 15 seconds.`,
    setup(s) {
      const v = s.variant; patient(s, 'opioid', { kg: 78, avpu: 'U', rr: 4, depth: 0.5, spo2: 82, paco2: 62, hr0: 60, opioid: 1 }); s.pt.pos = 'supine';
      s.kit.nalox = { route: v === 'im' ? 'im' : 'in', left: 2 }; s.needDoses = v === 'repeat' ? 2 : 1;
    },
    tick(s, dt) {
      const p = s.pt, R = s.rec, d = R.nalox[s.needDoses - 1], on = NUM.naloxone[s.kit.nalox.route].onsetSec;
      if (d && s.t >= d.t + on && p.opioid > 0) {
        const was = p.opioid; p.opioid = Math.max(0, p.opioid - dt / 40); p.rr = 4 + 10 * (1 - p.opioid); p.depth = 0.5 + 0.4 * (1 - p.opioid);
        if (was >= 0.4 && p.opioid < 0.4) { p.avpu = 'P'; p.gag = true; s.known.avpu = 'P'; if (s.on.opa || s.on.sga) s._say(s._gag(true, true)); else s._say('He stirs and takes a deep breath.', true); }
        if (was >= 0.1 && p.opioid < 0.1) { s.rec.wokeT = s.t; p.avpu = 'V'; s.known.avpu = 'V'; s._say('He opens his eyes and breathes steadily.', true); }
      }
    },
    hint(s) {
      const p = s.pt, R = s.rec, k = s.kit, route = k.nalox.route, n = R.nalox.length, last = R.nalox[n - 1], D = NUM.naloxone[route];
      if (R.respond == null) return H('Check for a response.', 'respond');
      if (R.pulse == null) return H('Barely breathing. Feel for a pulse.', 'pulse');
      let h = gClear(s); if (h) return h;
      if (p.opioid >= 0.4) {
        h = gHead(s); if (h) return h;
        if (R.yourN < 4 && s.mode2 !== 'partner') return gBag(s);
        if (!adjOk(s)) return gHand(s) || gAdj(s);
        if (s.o2Avail() && s.o2To('bvm') < NUM.bvmFlow) return gHand(s) || gO2(s, 'bvm', NUM.bvmFlow, 'bag');
        if (!s.on.probe) return gHand(s) || H('Clip the oximeter on a finger.', 'probe');
        h = gHand(s); if (h) return h;
        const give = t => USE(t, 'nalox', route === 'in' ? 'spray' : 'inject');
        if (!n) return k.nalox.left > 0 ? give(route === 'in' ? `He is ventilated. Now naloxone: ${D.mg} mg nasal spray.` : `He is ventilated. Now naloxone: ${D.mg} mg into muscle.`) : gKeep(s, 'Keep ventilating.');
        if (p.opioid < 1 || s.t - last.t < NUM.naloxRepeatSec || k.nalox.left < 1) return gKeep(s, 'Naloxone takes a few minutes. Keep ventilating.');
        return give(route === 'in' ? 'No change after 3 minutes. Second dose, other nostril.' : 'No change after 3 minutes. Second dose.');
      }
      if (s.gagging || s.on.opa) return H('He is waking and gags. Oral airway out.', 'takeout');
      if (p.opioid > 0.1) return s.mode2 === 'partner' ? WAIT('He is breathing more. Partner eases off.') : s.needVent() ? gBag(s) : WAIT('He is breathing more. Watch him.');
      if (s.mode2 === 'partner') return H('He breathes for himself. Stop the bag.', 'handover');
      if (!s.on.probe) return H('Clip the oximeter on a finger.', 'probe');
      if (!s.on.dev && !s.mask && roomAirOk(s)) return FIN('Awake, breathing, SpO2 on target. Finish.');
      h = gNrb(s); if (h) return h;
      if (!s.o2Avail() && !o2Reaching(s)) return FIN('No oxygen left. Finish.');
      if (!shownOk(s, NUM.spo2Target)) return WAIT('Breathing 14 a minute. Watch the SpO2.', true);
      return FIN('Awake, breathing, oxygen on. Finish.');
    },
    grade(s) {
      const p = s.pt, R = s.rec, n = R.nalox.length, early = R.nalox.some((d, i) => i > 0 && d.t - R.nalox[i - 1].t < NUM.naloxEarlySec), woke = p.opioid < 0.1, D = NUM.naloxone[s.kit.nalox.route];
      const first = R.nalox[0], b4 = first ? s.breaths.filter(b => b.t < first.t && b.kind !== 'none').length : 0, bagged = woke && s.mask && (s.mode2 === 'partner' || (s.lastBreath != null && s.t - s.lastBreath.t <= NUM.endVentSec));      // a mask resting on the face with no squeeze is not bagging
      return [
        G.checks(s, 10), G.gap(s, 20), G.adjunct(s, 5), G.bagO2(s, 10),
        capA(item('Breaths before the drug', 10, !n ? 0 : b4 >= 2 ? 10 : 0, !n ? 'No naloxone was given.' : b4 >= 2 ? `${b4} breaths went in before the naloxone.` : 'Naloxone went in before he was being ventilated. Air first: the drug takes minutes.'), n > 0),
        capA(item('Naloxone, right dose and spacing', 15, !n ? 0 : early ? 8 : n < s.needDoses ? 8 : 15, !n ? 'No naloxone was given.' : early ? 'The second dose came less than 2 minutes after the first.' : n < s.needDoses ? 'One dose did nothing and no second dose followed.' : `${n === 1 ? 'One dose' : 'Two doses'} of ${D.mg} mg, ${n === 1 ? 'and he woke' : 'about 3 minutes apart'}.`), early),
        G.rate(s, 10),
        capA(item('Reassessed as he woke', 10, woke && !bagged && !s.on.opa ? 10 : woke ? 5 : 0, !woke ? 'He was not yet breathing for himself when the call ended.' : s.on.opa ? 'He was awake with an oral airway still in.' : bagged ? 'He was breathing for himself and still being bagged.' : 'Airway out and the bag stopped once he breathed for himself.', !woke), woke),
        capped(G.sat(s, 10, NUM.spo2Target), !(o2Reaching(s) || roomAirOk(s)), 5, ' No oxygen was on his face at the end.'),
      ];
    } },
  // ---------------------------------------------------------------- 8
  { id: 'choke', name: 'Choking', line: 'Diner at a restaurant. Staff say she cannot breathe.', teach: 'Can she cough? If not: blows and thrusts. Limp: compressions, look, breaths.', task: 'Treat her. Finish when her airway is clear and she is breathing.', minutes: 10, variants: ['severe', 'pregnant', 'mild'],
    open: s => (s.variant === 'mild' ? `${s.pt.name}, ${s.pt.age}, stands by her table, red in the face, coughing loudly.` : s.variant === 'pregnant' ? `${s.pt.name}, ${s.pt.age}, heavily pregnant, stands gripping her throat. No sound.` : `${s.pt.name}, ${s.pt.age}, stands gripping her throat with both hands. No sound.`),
    setup(s) {
      const v = s.variant; patient(s, 'choke', Object.assign({ avpu: 'A', gag: true, pos: 'stand', rr: 18, depth: 1, kg: 68, hr0: 110, apneaTau: 90 }, v === 'mild' ? { fb: 0.5, spo2: 96, says: 'She waves you off, coughing.' } : { fb: 1, spo2: 95, says: 'She stares at you, eyes wide. No sound.', age: v === 'pregnant' ? 31 : 52 }));
      s.pt.pregnant = v === 'pregnant'; s.ch = { seen: false, seenT: null, downT: null, good: 0, back: false };
    },
    tick(s) {
      const p = s.pt, R = s.rec, c = s.ch;
      // A good cough clears it, but never so soon that there was no time to ask and encourage. Blows or thrusts she did not need make it slower.
      if (s.variant === 'mild') { const seenT = R.ask != null ? R.ask : R.cough.length ? R.cough[0] : null, due = R.harmThrust ? NUM.chokeSlowSec : seenT != null ? Math.max(NUM.chokeClearSec, seenT + 3) : NUM.chokeClearSec + NUM.chokeWaitSec;      /* she keeps coughing a while longer if nobody has spoken to her yet, so a slow reader can still ask */
        if (p.fb > 0 && !s.busy && s.t >= due) { p.fb = 0; R.fbOut = s.t; s._say(R.harmThrust ? 'At last a piece of bread comes up. She is shaken and sore.' : 'A piece of bread flies out. She breathes, then laughs shakily.', true); } return; }
      if (p.avpu === 'A' && p.fb >= 1 && !s.busy && (R.sets.length >= 2 || p.sat < 78)) { p.avpu = 'U'; p.gag = false; p.pos = 'supine'; p.rr = 0; p.depth = 0; c.downT = s.t; s.known.avpu = 'U'; s._say('She goes limp. You lower her to the floor.', true); }
      if (c.downT != null && p.fb >= 1 && R.comps.length >= 2 && !c.seen) { c.seen = true; c.seenT = s.t; }
      if (p.fb === 0 && !c.back && c.downT != null) { const n = s.breaths.filter(b => b.t > R.fbOut && (b.kind === 'good' || b.kind === 'big')).length; if (n >= 2 && !s.sq) { c.back = true; p.rr = 16; p.depth = 0.85; p.avpu = 'P'; p.gag = true; s.known.avpu = 'P'; s._say('She coughs, then pulls in a breath of her own.', true); } }
    },
    hint(s) {
      const p = s.pt, R = s.rec, c = s.ch;
      if (s.variant === 'mild') {
        if (p.fb > 0) { if (s.on.dev) return H('She needs to cough. Take that off her face.', 'takeoff'); if (R.ask == null) return H('Ask: "Are you choking?"', 'ask'); const lc = R.cough[R.cough.length - 1]; return lc == null || s.t - lc > 10 ? H('A strong cough. Tell her to keep coughing.', 'cough') : WAIT('Stay close. Hands off while she coughs well.'); }
        if (!s.on.probe) return H('It is out. Clip the oximeter on.', 'probe');
        return FIN('Airway clear, breathing easily. Finish.');
      }
      if (p.avpu === 'A' && p.fb >= 1) {
        if (s.on.dev) return H('A mask will not help. Take it off.', 'takeoff');
        if (R.ask == null) return H('Ask: "Are you choking?"', 'ask');
        return R.sets.length % 2 === 0 ? H('Cannot cough or speak. 5 back blows.', 'blows') : p.pregnant ? H('Pregnant: 5 chest thrusts, not the belly.', 'chestthrusts') : H('5 abdominal thrusts, above the navel.', 'thrusts');
      }
      if (p.fb >= 1) {
        if (R.backup == null) return H('She is limp. Radio for backup.', 'backup');
        let h = gClear(s); if (h) return h;                                    // vomit comes out before anything else goes in
        if (p.pos !== 'supine') return H('Compressions need her flat. Roll onto the back.', 'supine');
        const lc = R.comps[R.comps.length - 1], lt = R.tries[R.tries.length - 1];
        if (lc == null || lc < c.downT) return H('Start 30 chest compressions.', 'compress');
        if (R.look == null || R.look < lc) return H('Open the mouth. Look for the object.', 'look');
        if (c.seen) return H('You can see it. Hook it out.', 'sweep');
        if (lt != null && lt > lc) return H('Air will not go in. 30 more compressions.', 'compress');
        return gHead(s) || gMask(s, 'Nothing seen. Mask on, try a breath.') || H('Try one breath.', 'bag');
      }
      if (!c.back) return gClear(s) || gHead(s) || gBag(s);
      let h = gClear(s); if (h) return h;
      if (!s.on.probe) return H('She is breathing. Clip the oximeter on.', 'probe');
      if (!s.on.dev && !s.mask && roomAirOk(s)) return FIN('Object out, breathing, SpO2 on target. Finish.');
      h = gNrb(s); if (h) return h;
      if (!s.o2Avail() && !o2Reaching(s)) return FIN('No oxygen left. Finish.');
      if (!shownOk(s, NUM.spo2Target)) return WAIT('Breathing again. Watch the SpO2 climb.', true);
      return FIN('Object out, breathing, oxygen on. Finish.');
    },
    grade(s) {
      const p = s.pt, R = s.rec, c = s.ch, out = p.fb === 0;
      if (s.variant === 'mild') {
        const told = R.cough.length > 0, stayed = out && !R.harmThrust;
        return [
          item('Asked if she was choking', 20, R.ask != null ? 20 : 0, R.ask != null ? 'You asked. She could answer and cough.' : 'Nobody asked her. One question tells you if she can move air.'),
          item('Encouraged to cough', 25, told || stayed ? 25 : 0, told ? 'You told her to keep coughing.' : stayed ? 'You stayed close and let her cough. That is the right care.' : 'She was not told to keep coughing.'),
          item('Hands off a good cough', 30, R.harmThrust || !out ? 0 : 30, R.harmThrust ? 'She was coughing well and was hit or squeezed anyway.' : out ? 'No blows or thrusts while she could cough.' : 'You left before her cough had cleared it.', false, 'thrust'),
          item('Stayed until it cleared', 15, out ? 15 : 0, out ? 'You stayed until the bread came out.' : 'You left while she was still choking.', !out),
          item('Oximeter on', 10, s.on.probe ? 10 : 0, s.on.probe ? 'SpO2 was checked afterwards.' : 'SpO2 was never checked.'),
        ];
      }
      const sets = R.sets, belly = p.pregnant && sets.some(x => x.kind === 'thrusts'), c1 = c.downT == null ? null : R.comps.find(t => t > c.downT), dc = c1 == null ? null : c1 - NUM.compressSec - c.downT;
      const after = R.fbOut == null ? 0 : s.breaths.filter(b => b.t > R.fbOut && (b.kind === 'good' || b.kind === 'big')).length;
      return [
        item('Asked if she was choking', 10, R.ask != null ? 10 : 0, R.ask != null ? 'You asked. She could not make a sound.' : 'Nobody asked her. One question tells you if she can move air.'),
        item('Blows and thrusts while awake', 20, !sets.length ? 0 : belly ? 8 : 20, !sets.length ? 'No back blows or thrusts were given while she stood choking.' : belly ? 'Abdominal thrusts were used in late pregnancy. Use chest thrusts.' : `${sets.length} ${sets.length === 1 ? 'set' : 'sets'} of five were given.`, !sets.length),
        item('Backup called', 5, R.backup != null ? 5 : 0, R.backup != null ? 'Backup was called.' : 'Nobody called for backup.'),
        capA(item('Compressions once she was limp', 20, dc == null ? 0 : dc <= NUM.compressStartSec ? 20 : dc <= NUM.compressStartSec * 2 ? 10 : 0, c.downT == null ? 'She had not yet gone limp.' : dc == null ? 'She was limp and no compressions were started.' : `Compressions started ${rnd(Math.max(0, dc))} seconds after she went limp.`, c.downT != null && dc == null), dc != null),
        item('Looked before sweeping', 15, R.blind ? 0 : R.look != null ? 15 : 0, R.blind ? 'A finger went in with nothing in sight.' : R.look != null ? 'The mouth was checked and only a seen object was removed.' : 'Nobody looked in the mouth.', false, 'blind'),
        item('Object out', 10, out ? 10 : 0, out ? 'The object came out.' : 'The airway was still blocked when the call ended.', !out),
        item('Breaths once it was clear', 10, after >= 2 ? 10 : after ? 5 : 0, !out ? 'No breath could go in.' : `${after} ${after === 1 ? 'breath' : 'breaths'} lifted the chest after the object came out.`),
        capped(G.sat(s, 10, NUM.spo2Target), out && !(o2Reaching(s) || roomAirOk(s)), 5, ' No oxygen was reaching her at the end.'),
      ];
    } },
  // ---------------------------------------------------------------- 9
  { id: 'sga', name: 'Bag-mask failing', adv: true, line: 'Cardiac arrest. Compressions in progress.', teach: 'Place the airway tube (a supraglottic airway), then prove it: chest, both lungs, CO2 waveform.', task: 'Manage the airway. Finish when the airway is in, confirmed and secured.', minutes: 10, variants: ['first', 'shallow'], goodNeed: 4,
    open: s => `${s.pt.name}, ${s.pt.age}, about ${s.pt.kg} kg. A firefighter is compressing. The bag-mask leaks and the belly is swelling.`,
    setup(s) {
      const k = s.kit; patient(s, 'sga', { kg: pick(s, [45, 72, 105]), avpu: 'U', rr: 0, depth: 0, arrest: true, pulse: false, hardSeal: 0.65, stomach: 700, hr0: 0, spo2: 70 }); const p = s.pt;
      p.head = 'tilt'; s.on.opa = p.size.opa; s.mask = true; k.valve = true; k.reg.p = k.cyl.psi; k.tube = 'bvm'; k.flow = NUM.bvmFlow; s.known.avpu = 'U'; s.rec.respond = s.rec.pulse = 0; s.rec.headT = 0; s.rec.headKind = 'tilt'; s.shallowFirst = s.variant === 'shallow'; s.leakyStart = true;
    },
    hint(s) {
      const p = s.pt, R = s.rec, on = s.on, id = 'sga' + p.size.sga;
      if (p.pos !== 'supine') return H('Compressions need him flat. Roll onto the back.', 'supine');
      if (on.dev) return H('He is not breathing. Take that off his face.', 'takeoff');
      if (on.sga) {
        if (on.sga.size !== p.size.sga) return H('Wrong size for this weight. Take it out.', 'takeout');
        const bag = () => (s.mode2 === 'partner' ? WAIT('Your partner squeezes. Watch the chest.') : gBag(s));      // the partner may bag through the tube while you prove it
        const tried = s.breaths.some(b => b.path === 'tube' && b.t >= R.sgaIn);
        if (!on.sga.seated) return tried ? H('No rise, air at the mouth. Push it in to the mark.', 'seat') : bag();
        if (!on.co2) return H('Fit the CO2 adapter on the tube.', 'co2');
        if (R.waveN < 2) return bag();
        if (R.heardT == null || R.heardT < R.seatT) { const lb = s.lastBreath; return s.mode2 === 'partner' || (lb && s.t - lb.t < NUM.listenSec - 8) ? H('Waveform seen. Listen: both lungs, then stomach.', 'listen') : gBag(s); }
        if (!on.strap) return H('Confirmed. Strap the tube in place.', 'strap');
        if (R.tubeGood < 4 || R.ints.length + R.xints.length < 4) return bag();
        return FIN('Tube in, confirmed, secured. Finish.');
      }
      // keep the bag going while the tube is made ready: back to the bag whenever the last squeeze is getting old
      if (s.mask && s.mode2 !== 'partner' && !s.sq && (R.lastSq == null || s.t - R.lastSq > PLAY.beatSec + 1)) return H('Keep squeezing while you get the tube ready.', 'bag', { hold: PLAY.beatHoldSec });
      if (!s.lubed[id]) return USE(`About ${p.kg} kg: size ${p.size.sga}. Lubricate it.`, id, 'lube');
      if (on.opa) return H('Take the oral airway out.', 'takeout');
      return USE('Slide it in along the roof of the mouth.', id, 'insert');
    },
    grade(s) {
      const p = s.pt, R = s.rec, on = s.on, a = R.adj.filter(x => x.kind === 'sga'), last = a[a.length - 1], pm = rnd(Math.max(R.pauseMax, R.pause != null ? s.t - R.pause : 0)), P = NUM.pauseOkSec;
      const conf = on.co2 && R.waveN >= 2, heard = R.heardT != null && R.seatT != null && R.heardT >= R.seatT;
      return [
        item('Right size for the weight', 15, last && last.sizeOk ? 15 : 0, !last ? 'No airway tube was placed.' : last.sizeOk ? `Size ${last.size} for about ${p.kg} kg, as the pack says.` : `Size ${last.size} went in. The pack says size ${p.size.sga} for about ${p.kg} kg.`),
        item('Lubricated', 5, last && last.lubed ? 5 : 0, !last ? 'No airway tube was placed.' : last.lubed ? 'It was lubricated before it went in.' : 'It went in dry.'),
        // the pause to place it: from the mask coming off the face to the first breath through the tube. Time before that is judged by the no-breath line.
        item(`Breaths paused under ${P} seconds`, 20, !last ? 0 : pm <= P ? 20 : pm <= P * 2 ? 10 : 0, !last ? 'No airway tube was placed.' : `From mask off to the first breath through the tube: ${pm} seconds.` + (pm > P ? ' Have the tube ready before the mask comes off.' : ''), !!last && pm > P * 2, 'pause'),
        item('Chest rises through the tube', 15, R.tubeGood >= 4 ? 15 : R.tubeGood ? 8 : 0, R.tubeGood ? `${R.tubeGood} ${R.tubeGood === 1 ? 'breath' : 'breaths'} lifted the chest through the tube.` : 'No breath through the tube lifted the chest.', !!last && !R.tubeGood),
        capA(item('CO2 waveform seen', 15, conf ? 15 : 0, conf ? 'The waveform showed with each breath.' : on.co2 ? 'The adapter was on but no waveform was seen.' : 'The CO2 adapter was never fitted. A waveform is the best proof.')),
        capA(item('Both lungs heard', 10, heard ? 10 : 0, heard ? 'Air heard on both sides, nothing over the stomach.' : R.listen == null ? 'Nobody listened to the chest.' : R.seatT == null || R.listen < R.seatT ? 'You listened before the tube was seated, not after.' : 'You listened with no breath going in. There was nothing to hear.')),
        capA(item('Tube secured', 10, on.strap ? 10 : 0, on.strap ? 'Strapped in place.' : 'The tube was left unsecured.')),
        G.rate(s, 10),
      ];
    } },
  // ---------------------------------------------------------------- 10
  { id: 'tank', name: 'Oxygen trouble', line: 'Taking over ventilation in the back of the ambulance.', teach: 'The bag works without oxygen. Keep squeezing while it is fixed.', task: 'Keep him ventilated. Deal with whatever goes wrong. Finish when all is well.', minutes: 10, variants: ['empty', 'leak'],
    open: s => `${s.pt.name}, ${s.pt.age}, not breathing, strong pulse. Oral airway in, oxygen at 15. Your partner hands you the bag.`,
    setup(s) {
      // His lungs are healthy: well ventilated on room air he settles in the low 90s, and oxygen takes him higher.
      const v = s.variant, k = s.kit; patient(s, 'tank', { kg: 80, avpu: 'U', rr: 0, depth: 0, spo2: NUM.roomAirBagSat, paco2: 40, lungB: 0.5, hr0: 84 }); const p = s.pt;
      p.head = 'tilt'; s.on.opa = p.size.opa; s.mask = true; s.on.probe = true; k.tube = 'bvm'; k.flow = NUM.bvmFlow; k.valve = true; s.known.avpu = 'U'; s.known.pulse = 84; s.rec.respond = s.rec.pulse = 0; s.rec.headT = 0; s.rec.headKind = 'tilt';
      if (v === 'empty') k.cyl.psi = 250 + 10 * Math.floor(s.rand() * 3); else { k.cyl.psi = 1400; k.reg.washer = false; }
      k.reg.p = k.cyl.psi; p.pao2 = p.lungK * Math.pow(NUM.bvmFio2 * 713 - 50, p.lungB); p.sat = satOf(p.pao2); p.hr = p.hr0;
    },
    hint(s) {
      const k = s.kit, R = s.rec, low = k.cyl.psi < NUM.swapPsi && k.spare.psi > k.cyl.psi, bad = s.leaking() || low || !k.reg.on || !k.valve || !k.reg.washer;
      let h = gClear(s) || gHead(s) || gAdj(s); if (h) return h;
      if (bad && s.o2Avail()) {
        if (s.mode2 !== 'partner') return gHand(s, s.leaking() ? 'Hissing at the regulator. Partner keeps bagging.' : low ? 'Gauge almost in the red. Partner keeps bagging.' : 'Oxygen is off. Partner keeps bagging.');
        return gSupply(s, low) || gHand(s);
      }
      h = gO2(s, 'bvm', NUM.bvmFlow, 'bag'); if (h) return gHand(s) || h;
      if (!s.on.probe) return gHand(s) || H('Clip the oximeter on a finger.', 'probe');
      if (R.ints.length < 4 || !shownOk(s, NUM.spo2Target)) return gKeep(s, 'Oxygen is back. Watch the SpO2.');
      return gMask(s) || FIN('Oxygen back on, breaths never stopped. Finish.');
    },
    grade(s) {
      const k = s.kit, R = s.rec, f = s.o2To('bvm'), sound = !s.leaking() && f >= NUM.bvmFlowOk[0], full = sound && k.cyl.psi >= NUM.swapPsi, part = sound && s.supplyOk();
      const early = R.failT == null && full, dt = R.failT != null && R.fixT != null ? rnd(R.fixT - R.failT) : null, g = rnd(R.gapMax), lim = NUM.o2RestoreSec;
      return [
        item('Breaths never stopped', 30, !R.firstDone ? 0 : g <= NUM.pauseOkSec ? 30 : g <= NUM.gapOkSec ? 15 : 0, !R.firstDone ? 'No breath lifted the chest.' : g < 1 ? 'He was ventilated the whole time.' : `Longest stretch with no breath that lifted the chest: ${g} seconds.`, g > NUM.gapCritSec, 'gap'),
        item('Oxygen supply fixed', 25, full ? 25 : part ? 15 : 0, full ? `Oxygen at ${f} L/min from a sound cylinder, no leak.` : part ? `Oxygen is flowing with no leak, but the cylinder is under ${NUM.swapPsi} psi. Change it next.` : s.leaking() ? 'The regulator was still leaking at the seal.' : k.cyl.psi < NUM.swapPsi ? 'The cylinder in use was empty or nearly empty.' : 'Oxygen was not reaching the bag.'),
        capA(item(`Fixed within ${lim / 60} minutes`, 15, early ? 15 : dt == null ? 0 : dt <= lim ? 15 : dt <= lim * 2 ? 8 : 0, early ? 'You changed it before the gauge reached the red line.' : dt == null ? 'The supply was never put right.' : `Supply put right ${dt} seconds after it failed.` + (dt > lim ? ` Aim for under ${lim}.` : '')), dt != null),
        capA(item('Sealing washer checked', 10, R.washerT != null && k.reg.washer ? 10 : 0, R.washerT != null ? 'The washer was checked with the regulator off.' : 'The washer was never checked. A bad washer is the usual leak.')),
        G.rate(s, 10), G.sat(s, 10, NUM.spo2Target),
      ];
    } },
];
// The check sheet is judged against the needle at the moment the pressure was written down.
// The check is graded on the sheet as it stood when the cylinder was changed: a later reading of the new cylinder is not the old one's answer.
const sheetOf = s => { const sh = s.sheet, z = s.sheetAtSwap; if (!z) return sh; return { psi: z.psi != null ? z.psi : sh.psi, psiAt: z.psi != null ? z.psiAt : sh.psiAt, psiCyl: z.psi != null ? z.psiCyl : sh.psiCyl, min: z.min != null ? z.min : sh.min, decide: z.decide != null ? z.decide : sh.decide }; };
const checkRef = s => { const sh = sheetOf(s); return sh.psiAt > 50 ? round50(sh.psiAt) : s.gauge > 50 ? round50(s.gauge) : s.task.psi0; };
const checkMin = s => wholeMinutes(checkRef(s), s.task.factor, s.task.flow);
const checkRight = s => (checkMin(s) >= s.task.need ? 'keep' : 'swap');
const checkOk = {
  psi: s => { const sh = sheetOf(s); return sh.psi != null && sh.psiAt > 50 && Math.abs(sh.psi - sh.psiAt) <= NUM.gaugeTolPsi; },
  min: s => sheetOf(s).min != null && Math.abs(sheetOf(s).min - checkMin(s)) <= 1,
};

// A bare kit and a healthy sleeping adult: used by the tests to check the equipment on its own.
export const BENCH = { id: 'bench', name: 'Bench', line: '', minutes: 600, setup(s) { patient(s, 'tank', { kg: 70, avpu: 'U', rr: 0, depth: 0, spo2: 96 }); s.pt.size = { opa: 90, npa: 7, sga: 4 }; }, hint() { return null; }, grade() { return []; } };
