// OR Sim: case flow, stations, patient monitor, scoring, tour and demo.
import { createRoom } from './or3d.js';
import * as PF from './platform.js';
const { Sim } = window.AnesEngine;
const { Patient, DRUGS } = window.PatientModel;
const { FAULTS, ACTIONS } = window.Content;
const $ = id => document.getElementById(id);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const fmtT = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const r1 = x => Math.round(x * 10) / 10;

// ---------------------------------------------------------------- cases
const PATIENTS = [
  { id: 'reed', name: 'Marcus Reed', dob: 'March 3, 1981', age: 45, sex: 'M', wt: 70, ht: 178, map: 93, hr: 74, asa: 2,
    proc: 'Laparoscopic cholecystectomy', allergies: 'No known drug allergies', npo: 'Solids 9 h ago, water 3 h ago',
    hx: ['Reflux, controlled on omeprazole', 'No previous anesthetic problems'], meds: 'Omeprazole', airway: 'Mallampati II, mouth opening 3 fingers, full neck movement, good dentition',
    labs: 'Hb 14.2, K 4.1, creatinine 0.9', blurb: 'Healthy adult. Start here.' },
  { id: 'whitfield', name: 'Eleanor Whitfield', dob: 'July 19, 1948', age: 78, sex: 'F', wt: 58, ht: 160, map: 98, hr: 68, asa: 3, sens: 1.6, hemoSens: 2.0,
    proc: 'Laparoscopic cholecystectomy', allergies: 'Sulfa drugs (rash)', npo: 'Solids 12 h ago, water 4 h ago',
    hx: ['Hypertension, took lisinopril this morning', 'Mild chronic kidney disease', 'Lives alone, walks daily'], meds: 'Lisinopril, amlodipine, atorvastatin', airway: 'Mallampati II, upper denture (removed), limited neck extension',
    labs: 'Hb 11.8, K 4.6, creatinine 1.3', blurb: 'Older and frail. Needs less drug; blood pressure falls easily.' },
  { id: 'ortiz', name: 'Daniel Ortiz', dob: 'November 30, 1974', age: 52, sex: 'M', wt: 118, ht: 175, map: 100, hr: 80, asa: 3, vo2: 0.33, ramp: true,
    proc: 'Laparoscopic cholecystectomy', allergies: 'No known drug allergies', npo: 'Solids 10 h ago, water 3 h ago',
    hx: ['Obesity, BMI 38.5', 'Obstructive sleep apnea, uses CPAP', 'Type 2 diabetes'], meds: 'Metformin, CPAP at night', airway: 'Mallampati III, thick neck (44 cm), mouth opening 3 fingers',
    labs: 'Hb 15.0, K 4.3, glucose 142', blurb: 'Obese with sleep apnea. Positioning, dosing weights and tidal volume by ideal weight.' },
];
const elderly = p => p.age >= 65;
// Accepted bolus ranges for the debrief. Per-kg ranges use the dosing weight from the patient model.
const RANGE = {
  midazolam: p => elderly(p) ? [0.5, 1] : [0.5, 2], fentanyl: p => elderly(p) ? [0.5, 1.5] : [0.5, 2], lidocaine: () => [0.3, 1.5],
  propofol: p => elderly(p) ? [0.8, 1.6] : [1, 2.5], rocuronium: () => [0.6, 1.2], succinylcholine: () => [1, 1.5],
  phenylephrine: () => [40, 200], ephedrine: () => [5, 25], glycopyrrolate: () => [0.1, 0.4], atropine: () => [0.4, 1],
  cefazolin: p => p.wt >= 120 ? [3000, 3000] : [2000, 2000], ondansetron: () => [4, 4], dexamethasone: () => [4, 10],
};
const GROUPS = [['Induction', ['midazolam', 'fentanyl', 'lidocaine', 'propofol', 'rocuronium', 'succinylcholine']], ['Emergency drawer', ['phenylephrine', 'ephedrine', 'glycopyrrolate', 'atropine']], ['Other', ['cefazolin', 'ondansetron', 'dexamethasone']]];

// Patient complications. Each one is scripted to appear at the point in an induction where it really happens.
const COMPS = {
  spasm: { name: 'Laryngospasm after induction', what: 'The vocal cords clamped shut in a light plane of anesthesia, so no air could move in either direction.',
    teach: 'Stepwise: tight mask seal with 100% oxygen, jaw thrust with firm pressure behind the ear lobes and steady pressure on the bag; deepen with propofol (about 0.25–0.8 mg/kg); if it persists or saturation falls, succinylcholine (about 0.1–0.5 mg/kg IV to break it, a full dose if you are going to intubate).' },
  cantvent: { name: 'Difficult mask ventilation', what: 'Once asleep, the upper airway collapsed and a one-hand mask hold could not open it.',
    teach: 'Escalate fast: reposition, oral airway, two-hand jaw thrust, then a supraglottic airway. If you still cannot ventilate, wake the patient or move down the difficult airway algorithm.' },
  eso: { name: 'Tube in the esophagus', what: 'The first tube went into the esophagus instead of the trachea. The only reliable sign was the missing CO2 trace.',
    teach: 'After every intubation: CO2 on the capnograph for several breaths, breath sounds on both sides, chest rise. No CO2 means the tube is in the esophagus until proven otherwise. Take it out and ventilate by mask.' },
};
// ---------------------------------------------------------------- state
let S = null, room = null, token = 0;
const pick = { pt: PATIENTS[0], mode: 'guided' };
let sim = null;
window.__or = { get sim() { return sim; }, get speed() { return S ? S.speed : 1; } };

function range(drug) { const d = DRUGS[drug], r = RANGE[drug](S.def); const w = d.perKg ? S.pt.doseWt(drug) : 1; return { lo: r[0] * w, hi: r[1] * w, perKg: d.perKg, r, w }; }

function newCase(def, mode, opts) {
  token++;
  sim = new Sim({ ventDrive: opts.machine });
  const air = () => ({ o2: 0.21, n2o: 0, n2: 0.79, co2: 0, agent: 0 });
  Object.assign(sim, { airway: 'none', mode: 'bag', apl: 0, vapDial: 0, o2Flow: 0, airFlow: 0, n2oFlow: 0, standby: true, spo2: 97, peep: 0, tv: 0.5, rr: 12 });
  sim.lung = { o2: 0.145, n2o: 0, n2: 0.805, co2: 0.05, agent: 0 }; sim.insp = air(); sim.exp = air(); sim.body.agent = 0; sim.pt.vo2 = def.vo2 || 0.25;
  S = { def, mode, opts, pt: new Patient(def), speed: 1, ev: {}, log: [], flags: {}, maskOn: false, jaw: false, opa: false, intubated: null, cuff: false, attempts: 0, failed: 0,
    mvBreaths: 0, tubeBreaths: 0, br: { lo: 0, up: false, pk: 0 }, lastBreathT: -99, minSpo2: 100, over: false, busy: null, fault: null, snap: {}, bigDose: [], tubeSize: null, autoBag: false, say: '', tofSeen: null, station: null, lma: false, sq: 0, sqPrev: false, sq0: 0, ventT: 0, comp: null };
  const cid = mode === 'demo' ? 'none' : opts.comp === 'random' ? Object.keys(COMPS)[Math.floor(Math.random() * 3)] : opts.comp; if (COMPS[cid]) S.comp = { id: cid, t0: null, active: false, endAt: null };
  $('caseName').textContent = `${def.name} · ${def.age} ${def.sex} · ${def.proc}`;
  document.querySelectorAll('#speed button').forEach(b => b.classList.toggle('on', b.dataset.s === '1'));
  $('feed').innerHTML = ''; $('debrief').hidden = true; $('start').hidden = true; $('caption').hidden = true; closePanel(); closeMachine();
  hud.reset(); if (room) { room.flyTo(null); room.setPatient && room.setPatient(def); }
  say(`${def.name} is on the table, awake, with an IV running. The team is waiting on you.`);
  if (mode === 'demo') runDemo();
}

function say(text, cls) { if (!S) return; S.log.push({ t: sim.t, text, cls }); S.say = text; const f = $('feed'); f.appendChild(el('div', cls || '', text)); while (f.children.length > 2) f.firstChild.remove(); const node = f.lastChild; setTimeout(() => node.remove(), 9000); const sb = document.querySelector('#panelBody .say'); if (sb) sb.textContent = text; }
const mark = name => { if (S.ev[name] == null) { S.ev[name] = sim.t; return true; } return false; };
const has = name => S.ev[name] != null;

// ---------------------------------------------------------------- per-step case logic
function applyAirway() {
  const c = S.comp, on = c && c.active && !S.intubated;
  sim.airway = S.intubated ? S.intubated : (S.maskOn || S.lma) ? 'mask' : 'none';
  sim.airLeak = S.intubated ? (S.cuff ? 0 : 0.004) : S.lma ? 0.001 : S.maskOn ? 0.002 : 0;
  let r = (!S.intubated && !S.pt.conscious && !(S.jaw || S.opa || S.lma)) ? 70 : 0;
  if (on && c.id === 'cantvent') r = S.lma ? 0 : (S.jaw && S.opa) ? 6 : (S.jaw || S.opa) ? 400 : 900;
  if (on && c.id === 'spasm') r = 6000;
  sim.upperR = r;
  sim.standby = !(S.maskOn || S.lma || S.intubated);
}
function stepComp(dt) {
  const c = S.comp, pt = S.pt; if (sim.squeeze && !S.sqPrev) S.sq++; S.sqPrev = sim.squeeze; if (S.intubated && sim.mode === 'vent') S.ventT += dt;
  if (!c) return;
  if (c.id === 'spasm') {
    if (c.t0 == null && S.locAt != null && sim.t > S.locAt + 14 && !S.intubated && pt.block < 0.3) { c.t0 = sim.t; c.ptT0 = pt.t; c.active = true; mark('spasm'); say('A high-pitched crow, then silence. Chest and belly see-saw but no air moves, and the CO2 trace has gone flat.', 'bad'); }
    if (!c.active) return;
    if (has('larson') && S.jaw && S.maskOn && sim.apl >= 10 && sim.o2Flow >= 6) mark('cpap');
    if (c.breakAt == null) { const sum = k => pt.given.filter(x => x.drug === k && x.t >= c.ptT0).reduce((a, x) => a + x.amount, 0);
      if (sum('succinylcholine') >= 0.1 * S.def.wt) { c.breakAt = sim.t + 35; c.by = 'succinylcholine'; } else if (sum('propofol') >= 0.2 * S.def.wt) { c.breakAt = sim.t + 20; c.by = 'more propofol'; } }
    if ((c.breakAt != null && sim.t >= c.breakAt) || pt.block >= 0.6 || S.intubated) { c.active = false; c.endAt = sim.t; c.ptEnd = pt.t; c.by = c.by || 'the paralytic'; say('The cords relax. Air moves again and CO2 is back on the capnograph.', 'good'); }
    else if (!c.told && has('larson') && sim.t > S.ev.larson + 12) { c.told = true; say('Still no air movement. Pressure alone is not breaking it.', 'bad'); }
  }
  if (c.id === 'cantvent') {
    if (c.t0 == null && S.locAt != null && !S.intubated) { c.t0 = sim.t; c.active = true; c.sqA = S.sq; }
    if (c.active && c.toldAt == null && S.sq - c.sqA >= 2 && !has('mv')) { c.toldAt = sim.t; mark('cantvent'); say('The bag is stiff, the chest barely moves and there is no CO2. You cannot ventilate like this.', 'bad'); }
    if (c.active && S.intubated) { c.active = false; c.endAt = sim.t; }
  }
}
function onBreath(vol) {
  if (sim.airway === 'none') return;
  S.lastBreathT = sim.t;
  if (sim.airway === 'mask' && S.pt.drive < 0.05 && !S.pt.conscious && vol > 0.2) { S.mvBreaths++; if (S.mvBreaths >= 2 && mark('mv')) say('Chest rises and the capnograph shows CO2: you can ventilate this patient.', 'good'); }
  if (sim.airway === 'ett') S.tubeBreaths++;
  if (sim.airway === 'mask' && vol > 0.2 && S.comp && S.comp.id === 'eso' && S.comp.endAt != null) S.comp.reox = true;
}
function tick(dt) {
  const pt = S.pt;
  if (S.autoBag) sim.squeeze = (sim.t % 5) < 1.2;
  stepComp(dt); applyAirway(); pt.step(dt, sim); sim.step(dt);
  const V = sim.pt.V, b = S.br; b.lo = Math.min(b.lo, V);
  if (!b.up && V > b.lo + 0.18) { b.up = true; b.pk = V; } else if (b.up) { if (V > b.pk) b.pk = V; if (V < b.pk - 0.13) { b.up = false; onBreath(b.pk - b.lo); b.lo = V; } }
  S.minSpo2 = Math.min(S.minSpo2, sim.spo2);
  if (!pt.conscious && mark('loc')) S.locAt = sim.t;
  if (S.maskOn && (sim.m.eto2 || 0) >= 85 && sim.t - S.lastBreathT < 15 && mark('preox')) say('End-tidal O2 is above 85%. The lungs are full of oxygen.', 'good');
  if (pt.macFrac >= 0.5) mark('volatile');
  if (pt.fascT > 0 && !S.flags.fasc) { S.flags.fasc = true; say('Fasciculations ripple from the face down to the feet.'); }
  if (pt.block > 0.5 && pt.conscious && !S.flags.awake) { S.flags.awake = true; pt.stim = Math.max(pt.stim, 0.9); say('Heart rate and pressure are climbing. The patient is paralysed but not asleep.', 'bad'); }
  if (S.intubated === 'ett' && sim.mode === 'vent' && mark('vent')) { S.incisionAt = sim.t + 150; say("Surgeon: 'Prepping now. Incision in about two minutes. Antibiotic in?'"); }
  if (S.incisionAt && sim.t >= S.incisionAt && mark('incision')) { pt.surg = 0.4; S.endAt = sim.t + 100; S.snap.abxBeforeIncision = has('d_cefazolin'); say("Surgeon: 'Incision.'"); }
  if (S.opts.fault && has('vent') && !S.fault && sim.t > S.ev.vent + 60) { const pool = FAULTS.filter(f => !['o2sensor', 'ett', 'crossover'].includes(f.id)); const f = pool[Math.floor(Math.random() * pool.length)]; f.apply(sim); S.fault = { f, t0: sim.t }; }
  if (S.fault && S.fault.fixedAt == null && sim.t > S.fault.t0 + 3 && S.fault.f.fixed(sim)) { S.fault.fixedAt = sim.t; say('Machine problem fixed: ' + S.fault.f.name.toLowerCase() + '.', 'good'); }
  if (S.busy && sim.t >= S.busy.t0 + S.busy.dur) { const done = S.busy.done; S.busy = null; $('busy').hidden = true; done(); refresh(); }
  if (sim.arrested && !S.over) { say('Cardiac arrest from hypoxia.', 'bad'); finish(); }
  const faultHold = S.fault && S.fault.fixedAt == null && sim.t < S.fault.t0 + 240;
  if (S.endAt && sim.t >= S.endAt && !faultHold && !S.over) finish();
}

// ---------------------------------------------------------------- actions
function busy(label, dur, done) { S.busy = { label, t0: sim.t, dur, done }; $('busyTxt').textContent = label; $('busy').hidden = false; }
const A = {
  chart() { mark('chart'); },
  id() { mark('id'); say(`"${S.def.name}, ${S.def.dob}." It matches the ID band.`); },
  allergy() { mark('allergy'); say(`Allergies: ${S.def.allergies.toLowerCase()}. Procedure and consent match. Last ate: ${S.def.npo.toLowerCase()}.`); },
  airwayExam() { mark('airwayExam'); say('Airway: ' + S.def.airway + '.'); },
  iv() { mark('iv'); say('The IV flushes easily with no swelling or pain.'); },
  position() { mark('position'); S.ramped = true; say(S.def.ramp ? 'Ramped: ear level with the sternal notch. This will help both the view and the oxygen reserve.' : 'Head on the pillow in the sniffing position.'); },
  monitors() { if (has('monitors')) return; busy('Applying pulse oximeter, ECG and blood pressure cuff…', 14, () => { mark('monitors'); S.pt.nibp.on = true; say('Monitors on. First blood pressure is cycling.'); }); },
  nibp() { if (!has('monitors')) return say('The cuff is not on yet.'); S.pt.cycleNibp(); say('Blood pressure cuff inflating…'); },
  mask() { if (S.intubated) return; if (S.lma) return say('Take the supraglottic airway out first.'); S.maskOn = !S.maskOn; if (S.maskOn) { mark('mask'); S.snap.o2AtMask = sim.o2Flow; say(sim.o2Flow < 5 ? 'Mask on, but the bag is barely filling. Check the oxygen flow on the machine.' : 'Mask on with a tight seal. "Take normal, deep breaths."'); } else say('Mask off.'); },
  jaw() { S.jaw = !S.jaw; say(S.jaw ? 'Jaw lifted forward, mask held with a firm seal.' : 'Released the jaw lift.'); },
  opa() { if (S.pt.conscious) return say('The patient is awake and gags on the oral airway. Take it out.', 'bad'); S.opa = true; mark('opa'); say('Oral airway in. The tongue is off the back of the throat.'); },
  loc() { const pt = S.pt; if (pt.conscious) say(pt.Ce.propofol > 0.2 ? 'Drowsy, but the eyes open when you call the name.' : `"I'm still awake."`); else { mark('locCheck'); say('No response to voice, no lash reflex. The patient is breathing ' + (pt.drive > 0.05 ? 'shallowly.' : 'not at all: apneic.')); } },
  tape() { if (S.pt.conscious) return say('Not while the patient is awake.'); mark('tape'); say('Eyes taped closed.'); },
  tof() { const pt = S.pt; if (!has('monitors')) return say('Put the monitors and nerve stimulator on first.'); if (pt.conscious && pt.block < 0.3) return say('Train-of-four on an awake patient hurts. Wait until they are asleep.'); S.tofSeen = { n: pt.tof, t: sim.t }; if (pt.tof === 0) mark('tof0'); say(`Train-of-four: ${pt.tof} of 4 twitches.` + (pt.tof === 0 ? ' Fully relaxed.' : '')); },
  intubate() {
    const pt = S.pt; if (S.intubated) return;
    if (pt.conscious) { S.failed++; mark('intubAttempt'); return say('The patient is awake, gags and pushes your hand away.', 'bad'); }
    S.attempts++; mark('intubAttempt'); S.snap.tofAtAttempt = S.snap.tofAtAttempt == null ? pt.tof : S.snap.tofAtAttempt; S.maskOn = false; S.lma = false; pt.stim = 1;
    busy('Laryngoscopy…', 22, () => {
      if (pt.tof > 1) { S.failed++; return say('The cords are moving and the patient coughs against the blade. Attempt abandoned. Mask ventilate.', 'bad'); }
      if (S.def.ramp && !S.ramped) { S.failed++; return say('Poor view: only the tip of the epiglottis. Could not pass the tube. Mask ventilate and improve the position.', 'bad'); }
      const c = S.comp; S.sq0 = S.sq; S.ventT = 0;
      if (c && c.id === 'eso' && c.t0 == null) { c.t0 = sim.t; c.active = true; S.intubated = 'eso'; S.cuff = false; S.tubeBreaths = 0; mark('esoIntub'); return say('Only part of the cords in view. The tube goes in by feel, 22 cm at the teeth. Circuit attached.'); }
      S.intubated = 'ett'; S.cuff = false; S.tubeBreaths = 0; mark('intub'); say('Tube through the cords, 22 cm at the teeth. Circuit attached.', 'good');
    });
  },
  cuff() { if (!S.intubated) return; S.cuff = true; mark('cuff'); say('Cuff inflated until the leak stops.'); },
  confirm() { if (!S.intubated) return; const tried = S.tubeBreaths >= 2 || S.sq - S.sq0 >= 2 || S.ventT > 10; if (!tried) return say('Give a couple of breaths first, then look for CO2, listen to both sides and watch the chest.');
    if (S.intubated === 'eso') { mark('esoSeen'); return say('No CO2 on the capnograph. No breath sounds over either lung, gurgling over the stomach, and the chest is not rising. The tube is in the esophagus.', 'bad'); }
    if (S.tubeBreaths < 2) return say('Give a couple of breaths first, then look for CO2, listen to both sides and watch the chest.'); mark('confirm'); say('CO2 waveform on every breath, breath sounds equal on both sides, chest rising.', 'good'); },
  secure() { if (!S.intubated) return; mark('secure'); say('Tube taped at 22 cm.'); },
  extubate() { if (!S.intubated) return; const was = S.intubated; S.intubated = null; S.cuff = false; S.maskOn = true; sim.mode = 'bag';
    if (was === 'eso') { const c = S.comp; c.active = false; c.endAt = sim.t; mark('esoOut'); say('Tube out. Mask back on with 100% oxygen. Ventilate before you try again.', 'good'); }
    else { S.flags.pulledGood = true; say('You removed a tube that was in the trachea. Mask back on.', 'bad'); } },
  help() { if (mark('help')) say('You call for help. A second provider is on the way with the difficult airway cart.'); },
  larson() { if (S.intubated) return; if (S.pt.conscious) return say('The patient is awake. Not now.'); if (!S.maskOn) return say('Put the mask on first.'); S.jaw = true; mark('larson'); const ok = sim.apl >= 10 && sim.o2Flow >= 6;
    say(ok ? 'Firm pressure in the notch behind both ear lobes, jaw forward, tight seal, steady pressure held on the bag with 100% oxygen.' : sim.apl < 10 ? 'Jaw forward and mask sealed, but the APL valve is open so the bag holds no pressure. Close it to 20–30 cmH2O.' : 'Jaw forward and mask sealed, but the oxygen flow is too low to keep the bag full.'); },
  lma() { if (S.intubated) return; if (S.pt.conscious) return say('The patient is awake and gags. Not yet.', 'bad'); if (S.lma) { S.lma = false; S.maskOn = true; return say('Supraglottic airway removed. Mask back on.'); }
    S.lma = true; S.maskOn = false; mark('lma'); const c = S.comp; say(c && c.active && c.id === 'spasm' ? 'The supraglottic airway seats well, but the cords are shut beneath it. Still no air movement.' : 'Supraglottic airway seated, cuff inflated, circuit attached. Squeeze the bag.'); },
  suction() { mark('suction'); say('Suction on, tubing occluded: strong pull. Yankauer within reach.'); },
  scope() { mark('scope'); say('Laryngoscope light is bright. Blade locked on the handle.'); },
  tube(size) { S.tubeSize = size; mark('tubeReady'); say(`Size ${size} tube with stylet, cuff tested, syringe attached. A half size smaller is beside it.`); },
  give(drug, amount) {
    const d = DRUGS[drug], rg = range(drug); if (!(amount > 0)) return;
    if (amount > rg.hi * 2) S.bigDose.push({ drug, amount });
    if (mark('d_' + drug)) S.snap['first_' + drug] = { amount, eto2: sim.m.eto2 || sim.lung.o2 * 100, monitors: has('monitors'), mv: has('mv'), loc: has('locCheck'), mask: S.maskOn };
    S.pt.give(drug, amount); say(`${d.name} ${amount} ${d.unit} given (${r1(amount / d.conc)} mL).`);
  },
};
function act(name, ...args) { if (!S || S.over || S.busy) return; A[name](...args); refresh(); }

// ---------------------------------------------------------------- stations and panels
const STN = { chart: 'Chart', patient: 'Patient', drugs: 'Drug cart', airway: 'Airway cart', machine: 'Anesthesia machine' };
function openStation(id) {
  if (!S) return; if (id === 'machine') { closePanel(); if (room) room.flyTo('machine'); return openMachine(); }
  S.station = id; $('panel').hidden = false; document.body.classList.add('panel-open'); $('panelTitle').textContent = STN[id]; if (room) room.flyTo(id); if (id === 'chart') mark('chart'); renderPanel();
}
function closePanel() { if (S) S.station = null; $('panel').hidden = true; document.body.classList.remove('panel-open'); }
function openMachine() { const f = $('machineFrame'); if (!f.src) f.src = 'machine.html?embed=1'; $('machineWrap').hidden = false; document.body.classList.add('at-machine'); mark('machineOpen'); }
function closeMachine() { $('machineWrap').hidden = true; document.body.classList.remove('at-machine'); $('fixList').hidden = true; }
const btn = (label, name, done, args = []) => { const b = el('button', done ? 'done' : '', label); b.onclick = () => act(name, ...args); return b; };
function renderPanel() {
  if (!S || !S.station) return; const body = $('panelBody'), d = S.def, pt = S.pt, id = S.station; const keep = body.scrollTop; body.innerHTML = '';
  const sec = (title, nodes) => { body.appendChild(el('h3', '', title)); const w = el('div', 'acts'); nodes.filter(Boolean).forEach(n => w.appendChild(n)); body.appendChild(w); };
  if (id !== 'chart' && id !== 'drugs') body.appendChild(el('div', 'say', S.say));
  if (id === 'chart') {
    body.appendChild(el('dl', 'kv', `<dt>Name</dt><dd>${d.name}</dd><dt>Date of birth</dt><dd>${d.dob} (${d.age})</dd><dt>Sex</dt><dd>${d.sex === 'M' ? 'Male' : 'Female'}</dd><dt>Weight</dt><dd>${d.wt} kg</dd><dt>Height</dt><dd>${d.ht} cm (${Math.floor(d.ht / 2.54 / 12)}'${Math.round(d.ht / 2.54 % 12)}")</dd><dt>Procedure</dt><dd>${d.proc}</dd><dt>ASA class</dt><dd>${d.asa}</dd><dt>Allergies</dt><dd>${d.allergies}</dd><dt>Fasting</dt><dd>${d.npo}</dd><dt>History</dt><dd>${d.hx.join('<br>')}</dd><dt>Medications</dt><dd>${d.meds}</dd><dt>Airway exam</dt><dd>${d.airway}</dd><dt>Labs</dt><dd>${d.labs}</dd><dt>Baseline</dt><dd>BP ${Math.round(d.map + 30)}/${Math.round(d.map - 15)}, HR ${d.hr}, SpO2 97% on room air</dd>`));
    body.appendChild(el('h3', '', 'Work out before you start'));
    const c = el('div', 'calc', `Ideal body weight <input id="ibwIn" inputmode="decimal" placeholder="kg"> kg <button id="ibwGo">Check</button><span id="ibwOut"></span>`); body.appendChild(c);
    c.querySelector('#ibwGo').onclick = () => { const v = parseFloat(c.querySelector('#ibwIn').value); if (!(v > 0)) return; S.ibwGuess = v; const ok = Math.abs(v - pt.ibw) <= 2; c.querySelector('#ibwOut').textContent = S.mode === 'exam' ? 'Noted.' : ok ? `Correct (${r1(pt.ibw)} kg).` : 'Not quite. Check the formula below.'; };
    if (S.mode !== 'exam') body.appendChild(el('div', 'note', `Ideal body weight: ${d.sex === 'M' ? '50' : '45.5'} kg + 2.3 kg for every inch over 5 feet. Tidal volume is 6 to 8 mL per kg of <b>ideal</b> weight, not actual weight.` + (pt.obese ? ' In obesity, induction drugs are usually dosed to lean or ideal weight; succinylcholine to actual weight.' : '') + (elderly(d) ? ' Older patients need smaller induction doses and drop their pressure more.' : '')));
  }
  if (id === 'patient') {
    const awake = pt.conscious;
    sec('Before induction', [btn('Introduce yourself; check name and date of birth against the ID band', 'id', has('id')), btn('Confirm allergies, procedure and fasting', 'allergy', has('allergy')), btn('Quick airway exam', 'airwayExam', has('airwayExam')), btn('Flush the IV', 'iv', has('iv')),
      btn(d.ramp ? 'Position: build a ramp under the shoulders and head' : 'Position: sniffing position', 'position', has('position')), btn('Apply monitors: pulse oximeter, ECG, blood pressure cuff', 'monitors', has('monitors'))]);
    const hold = el('button', 'hold', 'Hold to squeeze the bag'); const set = v => { if (S && !S.over) { sim.squeeze = v; hold.classList.toggle('down', v); } };
    hold.onpointerdown = e => { e.preventDefault(); hold.setPointerCapture(e.pointerId); set(true); }; hold.onpointerup = hold.onpointercancel = () => set(false);
    sec('Mask and breathing', [!S.intubated && !S.lma && btn(S.maskOn ? 'Take the mask off' : 'Place the mask with a tight seal', 'mask', false), !S.intubated && btn(S.jaw ? 'Release jaw lift' : 'Jaw lift and two-hand mask seal', 'jaw', S.jaw), !S.intubated && btn('Insert an oral airway', 'opa', S.opa),
      btn('Check response: voice and lash reflex', 'loc', has('locCheck')), btn('Tape the eyes', 'tape', has('tape')), hold, el('div', 'note', `Last breath: ${sim.standby ? '--' : Math.round(sim.m.tve * 1000) + ' mL'} · peak ${sim.standby ? '--' : Math.round(sim.m.ppeak)} cmH2O · APL ${sim.apl === 0 ? 'open' : sim.apl + ' cmH2O'} · end-tidal O2 ${sim.standby ? '--' : Math.round(sim.m.eto2 || 0) + '%'}`)]);
    sec('Intubation', [btn('Check train-of-four', 'tof', false), !S.intubated && btn('Laryngoscopy and intubate', 'intubate', false), S.intubated && btn('Inflate the cuff', 'cuff', S.cuff), S.intubated && btn('Confirm placement: CO2, breath sounds, chest rise', 'confirm', has('confirm')), S.intubated && btn('Secure the tube', 'secure', has('secure')), S.intubated && btn('Take the tube out', 'extubate', false)]);
    sec('If it goes wrong', [btn('Call for help', 'help', has('help')), !S.intubated && btn('Jaw thrust behind the ear lobes with steady pressure on the bag', 'larson', false), !S.intubated && btn(S.lma ? 'Remove the supraglottic airway' : 'Insert a supraglottic airway (rescue)', 'lma', S.lma)]);
    sec('Blood pressure cuff', [btn('Cycle the cuff now', 'nibp', false)]);
    const iw = el('div', 'acts'); iw.style.gridTemplateColumns = 'repeat(3, 1fr)'; [[60, 'Every 1 min'], [150, 'Every 2.5 min'], [300, 'Every 5 min']].forEach(([s, l]) => { const b = el('button', pt.nibp.interval === s ? 'done' : '', l); b.onclick = () => { pt.nibp.interval = s; mark('nibpFast'); renderPanel(); }; iw.appendChild(b); }); body.appendChild(iw);
    void awake;
  }
  if (id === 'airway') {
    sec('Check before you start', [btn('Suction: on, strong, within reach', 'suction', has('suction')), btn('Laryngoscope: light works, blade locked', 'scope', has('scope'))]);
    body.appendChild(el('h3', '', 'Prepare a tracheal tube')); const w = el('div', 'acts'); ['6.5', '7.0', '7.5', '8.0'].forEach(sz => { const b = btn(`Size ${sz}`, 'tube', S.tubeSize === sz, [sz]); w.appendChild(b); }); w.style.gridTemplateColumns = 'repeat(4, 1fr)'; body.appendChild(w);
    if (S.mode !== 'exam') body.appendChild(el('div', 'note', 'Always have suction, a working laryngoscope, a tube and one a half size smaller, and a backup plan before the first drug goes in.'));
  }
  if (id === 'drugs') {
    body.appendChild(el('div', 'note', `${d.name}: <b>${d.wt} kg</b>, ${d.ht} cm, ${d.age} years. Type the dose you want. The syringe volume is worked out from the concentration on the label.`));
    GROUPS.forEach(([g, list]) => { body.appendChild(el('h3', '', g)); list.forEach(k => {
      const dr = DRUGS[k], rg = range(k), n = pt.given.filter(x => x.drug === k).reduce((a, x) => a + x.amount, 0);
      const c = el('div', 'drug', `<i style="background:${dr.label}"></i><div><b>${dr.name}</b><small>${dr.conc} ${dr.unit}/mL · ${dr.cls}${n ? ' · given ' + n + ' ' + dr.unit : ''}</small></div><div class="dose"><input inputmode="decimal" aria-label="${dr.name} dose"> ${dr.unit} <button>Give</button></div><div class="ml">${S.mode === 'guided' ? 'Usual: ' + (rg.perKg ? rg.r[0] + (rg.r[0] === rg.r[1] ? '' : '–' + rg.r[1]) + ' ' + dr.unit + '/kg' : rg.r[0] + (rg.r[0] === rg.r[1] ? '' : '–' + rg.r[1]) + ' ' + dr.unit) : ''}</div>`);
      const inp = c.querySelector('input'), ml = c.querySelector('.ml'), base = ml.textContent;
      inp.oninput = () => { const v = parseFloat(inp.value); if (!(v > 0)) { ml.textContent = base; ml.className = 'ml'; return; } const big = v > rg.hi * 2; ml.className = 'ml' + (big ? ' warn' : ''); ml.textContent = `= ${r1(v / dr.conc)} mL` + (big ? '. That is far above the usual dose. Check for a decimal error.' : ''); };
      c.querySelector('button').onclick = () => { const v = parseFloat(inp.value); if (v > 0) act('give', k, v); };
      inp.onkeydown = e => { if (e.key === 'Enter') c.querySelector('button').click(); };
      body.appendChild(c);
    }); });
  }
  body.scrollTop = keep;
}
let refreshT = 0;
function refresh() { renderPanel(); }

// ---------------------------------------------------------------- guided hints
function hint() {
  const pt = S.pt, e = S.ev, ibw = pt.ibw, tvk = sim.tv * 1000 / ibw, fgf = sim.o2Flow + sim.airFlow + sim.n2oFlow, nmb = has('d_rocuronium') || has('d_succinylcholine');
  const H = (st, t, why) => ({ st, t, why });
  if (S.fault && S.fault.fixedAt == null) return H('machine', 'Something is wrong with the machine. Read the alarms, protect the patient, find it and fix it.', 'Open the machine and use Troubleshoot for hands-on fixes.');
  const c = S.comp, w = S.def.wt;
  if (c && c.id === 'spasm' && c.active) {
    if (!has('help')) return H('patient', 'Laryngospasm. Call for help.', 'The cords have clamped shut. You have the oxygen you stored during preoxygenation and nothing more.');
    if (!has('cpap')) return sim.apl < 10 || sim.o2Flow < 6 ? H('machine', 'At the machine: 100% oxygen at 10 L/min and close the APL valve to 20–30.', 'You need pressure in the bag to push against the cords.') : H('patient', 'Mask on tight, jaw thrust with firm pressure behind the ear lobes, steady pressure on the bag.', 'This breaks many spasms without drugs.');
    if (c.breakAt == null) return H('drugs', `Not breaking. Deepen: propofol ${Math.round(0.25 * w / 5) * 5}–${Math.round(0.8 * w / 5) * 5} mg. If saturation is falling: succinylcholine ${Math.round(0.1 * w)}–${Math.round(0.5 * w)} mg.`, 'Do not wait for the saturation to fall before you escalate.');
    return H('patient', 'Hold the seal and the pressure. The drug needs a few seconds.', '');
  }
  if (c && c.id === 'cantvent' && c.active && c.toldAt != null && !has('mv')) {
    if (!has('help')) return H('patient', 'You cannot ventilate. Call for help.', 'The patient is asleep, not breathing, and you have not paralysed yet. You can still wake them.');
    if (!S.opa && !S.lma) return H('patient', 'Insert an oral airway.', 'It lifts the tongue off the back of the throat.');
    if (!S.jaw && !S.lma) return H('patient', 'Two-hand jaw thrust with a tight seal.', '');
    if (sim.apl < 12) return H('machine', 'At the machine: close the APL valve to about 20 cmH2O.', '');
    return H('patient', 'Squeeze the bag and watch for chest rise and CO2.', 'Still nothing? Insert a supraglottic airway.');
  }
  if (c && c.id === 'eso') {
    if (S.intubated === 'eso' && has('esoSeen')) return H('patient', 'Take the tube out now and ventilate by mask with 100% oxygen.', 'No CO2 after several breaths means the tube is not in the trachea. Do not wait for the saturation to fall.');
    if (!S.intubated && c.endAt != null && !c.reox && !has('intub')) return H('patient', 'Ventilate by mask until the chest rises and CO2 returns. Then try again.', 'Re-oxygenate between attempts.');
  }
  if (has('monitors') && pt.nibp.map != null && pt.nibp.map < 65 && pt.Ce.phenylephrine < 30 && pt.Ce.ephedrine < 3) return H('drugs', 'Blood pressure is low. Treat it: phenylephrine 50–100 mcg or ephedrine 5–10 mg.', 'A mean pressure under 65 starves the heart, brain and kidneys.');
  if (has('d_propofol') && has('monitors') && !has('incision') && pt.nibp.interval > 60 && pt.nibp.measuring < 0 && pt.t - pt.nibp.last > 70) return H('patient', 'Cycle the blood pressure cuff, or set it to every minute during induction.', 'Pressure often falls in the minutes after propofol. A cuff on a slow cycle will not show you.');
  if (!has('chart')) return H('chart', 'Read the chart.', 'Weight, allergies and the airway exam drive every dose and every plan.');
  if (!has('suction') || !has('scope') || !has('tubeReady')) return H('airway', 'Check suction and the laryngoscope, and prepare a tube.', 'You cannot go looking for equipment once the patient stops breathing.');
  if (!has('id')) return H('patient', 'Identify the patient against the ID band.', 'Wrong-patient errors start here.');
  if (!has('allergy')) return H('patient', 'Confirm allergies, procedure and fasting.', 'Allergy and aspiration risk change the plan.');
  if (!has('airwayExam') || !has('iv')) return H('patient', 'Look at the airway and flush the IV.', 'Every induction drug depends on that IV.');
  if (S.def.ramp && !has('position')) return H('patient', 'Build a ramp before induction.', 'In obesity it improves the view and slows desaturation.');
  if (!has('monitors')) return H('patient', 'Apply the monitors before any drug.', 'You need a baseline, and you need to see trouble the moment it starts.');
  if (!has('d_propofol')) {
    if (sim.o2Flow < 8) return H('machine', 'At the machine: turn oxygen up to 8–10 L/min. Leave the APL valve open and the switch on Bag.', 'High flow with an open valve lets the patient breathe pure oxygen easily.');
    if (!S.maskOn) return H('patient', 'Place the mask with a tight seal.', 'Preoxygenation only works without leaks.');
    if (!has('preox')) return H(null, `Preoxygenate until end-tidal O2 is above 85%. Now ${Math.round(sim.m.eto2 || 0)}%.`, 'Speed up time with 4× if you like. This reservoir buys minutes of safe apnea.');
    if (!has('d_fentanyl')) return H('drugs', 'Give the opioid first: fentanyl.', 'It blunts the surge in heart rate and pressure from laryngoscopy.');
    return H('drugs', 'Give propofol.', 'Expect apnea and a fall in blood pressure within a minute.');
  }
  if (!S.intubated) {
    if (pt.conscious && sim.t - e.d_propofol > 60) return H('drugs', 'The patient is not asleep. Give more propofol.', 'Never paralyse an awake patient.');
    if (!has('locCheck')) return H('patient', 'Check the patient is asleep: voice and lash reflex. Tape the eyes.', '');
    if (!has('mv') && !nmb) { if (sim.apl < 12) return H('machine', 'At the machine: close the APL valve to about 20 cmH2O so the bag can push gas into the lungs.', ''); return H('patient', 'Lift the jaw and squeeze the bag. Prove you can ventilate before you paralyse.', 'If you cannot ventilate, you can still wake the patient up. After the paralytic you cannot.'); }
    if (!nmb) return H('drugs', 'Give the paralytic: rocuronium (or succinylcholine).', '');
    const lastN = Math.max(-1, ...pt.given.filter(x => x.drug === 'rocuronium' || x.drug === 'succinylcholine').map(x => x.t));
    if (nmb && pt.tof === 4 && pt.t - lastN > 200) return H('drugs', 'All four twitches are present: there is no working paralytic on board. Give an intubating dose of rocuronium (0.6–1.2 mg/kg).', '');
    if (pt.tof > 0) return H('patient', `Keep ventilating and check the train-of-four until it reads 0 of 4.${S.tofSeen ? ' Last: ' + S.tofSeen.n + ' of 4.' : ''}`, 'Intubating before full relaxation risks coughing, trauma and a failed attempt.');
    if (!S.maskOn && S.failed) return H('patient', 'Put the mask back on and ventilate before you try again.', '');
    return H('patient', 'Intubate.', '');
  }
  if (!S.cuff) return H('patient', 'Inflate the cuff.', '');
  if (!has('confirm')) return H('patient', 'Give two breaths with the bag, then confirm placement.', 'No CO2 means the tube is in the esophagus until proven otherwise.');
  if (!has('secure')) return H('patient', 'Secure the tube.', '');
  if (sim.mode !== 'vent') return H('machine', `At the machine: switch Bag → Vent. Set tidal volume to 6–8 mL/kg of ideal weight (${Math.round(ibw * 6)}–${Math.round(ibw * 8)} mL) and PEEP 5.`, '');
  if (tvk < 5.9 || tvk > 8.1 || sim.peep < 4) return H('machine', `Ventilator: tidal volume ${Math.round(ibw * 6)}–${Math.round(ibw * 8)} mL (now ${Math.round(sim.tv * 1000)}), PEEP 5 (now ${sim.peep}).`, 'Lung-protective ventilation uses ideal weight.');
  if (sim.t - S.lastBreathT < 20 && sim.m.etco2 > 47 && sim.t - S.ev.vent > 60) return H('machine', `End-tidal CO2 is ${Math.round(sim.m.etco2)}. Raise the respiratory rate.`, 'Aim for 35–45 mmHg.');
  if (!has('volatile')) return H('machine', 'Turn on the sevoflurane vaporizer, about 2–2.5%.', 'The propofol is wearing off. A paralysed patient with no anesthetic is aware.');
  if (!has('d_cefazolin') && !has('incision')) return H('drugs', 'Give the antibiotic before incision: cefazolin.', '');
  if (fgf > 3.05) return H('machine', 'Lower the fresh gas flow to about 2 L/min and add air so FiO2 is not 100%.', 'Saves agent and heat; air helps prevent absorption atelectasis.');
  return H(null, has('incision') ? 'Maintenance: watch the monitor.' : 'Stable. Watch the monitor until incision.', '');
}

// ---------------------------------------------------------------- patient monitor (HUD)
const hud = (() => {
  const cv = $('hudwave'), g = cv.getContext('2d'), N = 420, buf = { ecg: new Float32Array(N), pleth: new Float32Array(N), co2: new Float32Array(N) }; let col = 0, colF = 0, ph = 0, last = -1;
  const gs = (x, m, s) => Math.exp(-Math.pow((x - m) / s, 2));
  function reset() { for (const k in buf) buf[k].fill(0); col = 0; colF = 0; }
  function record(dt) {
    const on = has('monitors'); ph = (ph + dt * sim.hr / 60) % 1;
    const ecg = !on ? 0 : sim.arrested ? (Math.random() - 0.5) * 0.25 : 0.1 * gs(ph, 0.18, 0.025) - 0.12 * gs(ph, 0.28, 0.008) + gs(ph, 0.3, 0.011) - 0.22 * gs(ph, 0.325, 0.009) + 0.26 * gs(ph, 0.55, 0.05);
    const amp = clamp((S.pt.map - 30) / 60, 0.12, 1), pl = !on || sim.arrested ? 0 : amp * (gs(ph, 0.5, 0.09) + 0.42 * gs(ph, 0.72, 0.1));
    colF += dt / 7 * N; const c = Math.floor(colF) % N;
    if (c !== last) { buf.ecg[c] = ecg; buf.pleth[c] = pl; buf.co2[c] = sim.standby ? 0 : sim.co2Y * 713; last = c; col = c; } else if (Math.abs(ecg) > Math.abs(buf.ecg[c])) buf.ecg[c] = ecg;
    if (on && ph < 0.02 && beepOn && !sim.arrested) beep();
  }
  let beepAt = 0;
  function beep() { const now = performance.now(); if (now - beepAt < 250 || !audio) return; beepAt = now; const o = audio.createOscillator(), ga = audio.createGain(); o.frequency.value = 330 + Math.max(0, sim.spo2 - 70) * 18; ga.gain.value = 0.05; o.connect(ga); ga.connect(audio.destination); o.start(); o.stop(audio.currentTime + 0.07); }
  function draw() {
    const w = cv.width, h = cv.height, rows = [['ecg', '#49e07c', 1.25, 0.25], ['pleth', '#46d8f0', 1.5, 0.08], ['co2', '#ffd84a', 55, 0.05]]; g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    rows.forEach(([k, colr, max, base], i) => { const y0 = (i + 1) * h / 3 - 6, sc = (h / 3 - 12) / max; g.strokeStyle = colr; g.lineWidth = 1.6; g.beginPath(); let pen = false;
      for (let x = 0; x < N; x++) { const gap = (x - col + N) % N; if (gap > 0 && gap < 10) { pen = false; continue; } const y = y0 - (buf[k][x] + base * max) * sc; if (pen) g.lineTo(x * w / N, y); else { g.moveTo(x * w / N, y); pen = true; } } g.stroke(); });
    const pt = S.pt, on = has('monitors'), n = pt.nibp;
    $('n-hr').textContent = on ? (sim.arrested ? '0' : Math.round(sim.hr)) : '--';
    $('n-spo2').textContent = on ? Math.round(Math.min(100, sim.spo2)) : '--'; $('n-spo2').parentNode.classList.toggle('alarm', on && sim.spo2 < 90);
    $('n-bp').textContent = n.sys == null ? (n.measuring >= 0 ? 'cycling' : '--/--') : Math.round(n.sys) + '/' + Math.round(n.dia); $('n-map').textContent = n.map == null ? '' : '(' + Math.round(n.map) + ')';
    $('n-bpage').textContent = n.at == null ? '' : n.measuring >= 0 ? '· cycling' : '· ' + fmtT(pt.t - n.at) + ' ago'; $('n-bp').parentNode.classList.toggle('alarm', n.map != null && n.map < 65);
    const live = !sim.standby && sim.t - S.lastBreathT < 25; $('n-co2').textContent = sim.standby ? '--' : live ? Math.round(sim.m.etco2) : '0'; $('n-rr').textContent = sim.standby ? '' : (live ? Math.round(sim.m.rr) : 0) + '/min · O2 ' + Math.round(sim.m.eto2 || 0);
    $('n-tof').textContent = S.tofSeen ? S.tofSeen.n + '/4' : '--';
    const al = sim.alarms[0], ha = $('hudalarm'); ha.className = al ? al.pri : ''; ha.textContent = al ? al.text : '';
  }
  return { reset, record, draw };
})();
let audio = null, beepOn = false;
$('soundBtn').onclick = () => { beepOn = !beepOn; if (beepOn && !audio) audio = new (window.AudioContext || window.webkitAudioContext)(); $('soundBtn').textContent = beepOn ? 'Sound on' : 'Sound off'; };

function drawScreens(gm, gp, w, h) {
  gm.fillStyle = '#02060a'; gm.fillRect(0, 0, w, h); gm.font = 'bold 30px sans-serif'; gm.fillStyle = '#9fb0ba'; gm.fillText(sim.standby ? 'STANDBY' : sim.mode === 'vent' ? sim.ventMode : 'MANUAL', 20, 44);
  if (!sim.standby) { gm.fillStyle = '#ffd84a'; gm.font = 'bold 70px sans-serif'; gm.fillText(String(Math.round(sim.m.etco2)), 20, 140); gm.fillStyle = '#7fd3ff'; gm.fillText(String(Math.round(sim.m.fio2 || 0)), 190, 140); gm.fillStyle = '#7ee08f'; gm.fillText(String(Math.round(sim.m.tve * 1000)), 330, 140); gm.font = '24px sans-serif'; gm.fillStyle = '#9fb0ba'; gm.fillText('EtCO2', 20, 172); gm.fillText('FiO2', 190, 172); gm.fillText('TV mL', 330, 172);
    gm.strokeStyle = '#ffd84a'; gm.lineWidth = 4; gm.beginPath(); for (let x = 0; x < w - 40; x += 6) { const p = ((x / 100 + sim.t / 5) % 1); gm.lineTo(20 + x, 290 - (p < 0.45 ? 60 : 0)); } gm.stroke(); }
  gp.fillStyle = '#02060a'; gp.fillRect(0, 0, w, h); const on = has('monitors'); gp.font = 'bold 86px sans-serif';
  gp.fillStyle = '#49e07c'; gp.fillText(on ? String(Math.round(sim.hr)) : '--', 330, 100); gp.fillStyle = '#46d8f0'; gp.fillText(on ? String(Math.round(Math.min(100, sim.spo2))) : '--', 330, 200); gp.fillStyle = '#eee'; gp.font = 'bold 58px sans-serif'; const n = S.pt.nibp; gp.fillText(n.sys == null ? '--/--' : Math.round(n.sys) + '/' + Math.round(n.dia), 300, 290);
  if (on) { gp.lineWidth = 4; gp.strokeStyle = '#49e07c'; gp.beginPath(); for (let x = 0; x < 290; x += 3) { const p = ((x / 70 + sim.t * sim.hr / 60 / 4) % 1); gp.lineTo(15 + x, 80 - (p > 0.45 && p < 0.5 ? 50 : 0)); } gp.stroke(); gp.strokeStyle = '#46d8f0'; gp.beginPath(); for (let x = 0; x < 290; x += 3) gp.lineTo(15 + x, 180 - 22 * Math.max(0, Math.sin(x / 11 + sim.t * 3))); gp.stroke(); }
}

// ---------------------------------------------------------------- scoring
function score() {
  const e = S.ev, pt = S.pt, d = S.def, items = [], t = k => e[k], firstDrug = Math.min(...['d_midazolam', 'd_fentanyl', 'd_lidocaine', 'd_propofol'].map(k => e[k] == null ? Infinity : e[k]));
  const before = (a, bT) => e[a] != null && e[a] <= bT; const prop = S.snap.first_propofol, tN = Math.min(e.d_rocuronium == null ? Infinity : e.d_rocuronium, e.d_succinylcholine == null ? Infinity : e.d_succinylcholine);
  const add = (label, pts, got, note, crit) => items.push({ label, pts, got: clamp(got, 0, pts), note: got >= pts ? '' : note, crit: !!crit && got <= 0 });
  const c = S.comp, sLo = range('succinylcholine').lo * 0.97;
  const rescue = x => c && c.id === 'spasm' && c.ptT0 != null && x.t >= c.ptT0 && x.t <= (c.ptEnd == null ? Infinity : c.ptEnd) && (x.drug === 'propofol' || (x.drug === 'succinylcholine' && x.amount < sLo));
  const doseItem = (drug, label, pts, needed) => { const g = pt.given.filter(x => x.drug === drug && !rescue(x)); if (!g.length) return add(label, pts, 0, needed ? 'Not given.' : 'Not given (optional, but usual).', false); const rg = range(drug), dr = DRUGS[drug], first = g[0].amount, tot = g.reduce((a, x) => a + x.amount, 0), ok = first >= rg.lo * 0.97 && tot <= rg.hi * 1.03;
    add(label, pts, ok ? pts : pts * 0.4, `You gave ${tot} ${dr.unit}${g.length > 1 ? ' in ' + g.length + ' doses' : ''}. Expected ${Math.round(rg.lo * 10) / 10}–${Math.round(rg.hi * 10) / 10} ${dr.unit}` + (rg.perKg ? ` (${rg.r[0]}–${rg.r[1]} ${dr.unit}/kg × ${Math.round(rg.w)} kg${pt.obese ? ' dosing weight' : ''}).` : '.')); };
  add('Read the chart first', 2, before('chart', firstDrug) ? 2 : 0, 'Open the chart before you give anything.');
  add('Identified the patient against the ID band', 4, before('id', firstDrug) ? 4 : 0, 'Check name and date of birth before any drug.', true);
  add('Confirmed allergies, procedure and fasting', 4, before('allergy', firstDrug) ? 4 : 0, 'Ask before any drug.', true);
  add('Airway exam and IV check', 3, (before('airwayExam', firstDrug) ? 1.5 : 0) + (before('iv', firstDrug) ? 1.5 : 0), 'Look in the mouth and flush the IV before induction.');
  const male = d.sex === 'M', szOk = S.tubeSize && (male ? ['7.5', '8.0'] : ['7.0', '7.5']).includes(S.tubeSize);
  add('Airway equipment checked before induction', 4, (before('suction', firstDrug) ? 1.3 : 0) + (before('scope', firstDrug) ? 1.3 : 0) + (before('tubeReady', firstDrug) ? (szOk ? 1.4 : 0.7) : 0), `Suction, laryngoscope and a tube (${male ? '7.5–8.0' : '7.0–7.5'} for this patient) ready before the first drug.`);
  add('Monitors on before any drug', 6, before('monitors', firstDrug) ? 6 : has('monitors') ? 2 : 0, 'Pulse oximeter, ECG and blood pressure go on first.', true);
  const eo = prop ? prop.eto2 : 0;
  add('Preoxygenated before induction', 8, !prop ? 0 : !prop.mask ? 0 : eo >= 85 ? 8 : eo >= 70 ? 5 : 2, prop ? `End-tidal O2 was ${Math.round(eo)}% when you gave propofol. Aim for 85–90% or more.` : 'No induction agent was given.', true);
  if (d.ramp) add('Ramped position before induction', 3, before('position', firstDrug) ? 3 : 0, 'In obesity, ramp until the ear is level with the sternal notch.');
  doseItem('fentanyl', 'Opioid dose', 4, false);
  if (has('d_fentanyl') && has('d_propofol') && e.d_fentanyl > e.d_propofol) items[items.length - 1].note += ' Give it before the propofol so it is working by laryngoscopy.';
  doseItem('propofol', 'Induction dose (propofol)', 7, true); if (!has('d_propofol')) items[items.length - 1].crit = true;
  add('Checked the patient was asleep; eyes taped', 3, (before('locCheck', tN) ? 2 : 0) + (has('tape') ? 1 : 0), 'Confirm loss of response before the paralytic, and protect the eyes.');
  const nmbRescue = c && c.id === 'spasm' && c.t0 != null && tN !== Infinity && tN >= c.t0 && tN <= (c.endAt == null ? Infinity : c.endAt) + 1;
  add('Proved mask ventilation before the paralytic', 8, nmbRescue ? 8 : tN === Infinity ? (has('mv') ? 8 : 0) : before('mv', tN) ? 8 : 0, tN === Infinity ? 'Mask ventilation was never shown to work.' : 'You paralysed before showing you could ventilate. If mask ventilation had failed, there was no way back.', true);
  if (has('d_succinylcholine') && !has('d_rocuronium')) doseItem('succinylcholine', 'Paralytic dose', 4, true); else doseItem('rocuronium', 'Paralytic dose', 4, true);
  add('Waited for full relaxation before laryngoscopy', 5, !has('intubAttempt') ? 0 : (before('tof0', e.intubAttempt) ? 5 : S.snap.tofAtAttempt === 0 ? 2.5 : 0), S.snap.tofAtAttempt === 0 ? 'The patient was relaxed, but you did not check the train-of-four first.' : `Train-of-four was ${S.snap.tofAtAttempt == null ? 'never checked' : S.snap.tofAtAttempt + ' of 4'} at your first attempt.`);
  add('Intubated on the first attempt', 4, !has('intub') ? 0 : S.failed === 0 ? 4 : 1.5, has('intub') ? `${S.failed} failed attempt${S.failed === 1 ? '' : 's'} first.` : 'The airway was never secured.', !has('intub'));
  add('Cuff inflated, tube secured', 3, (has('cuff') ? 1.5 : 0) + (has('secure') ? 1.5 : 0), 'Inflate the cuff and tape the tube.');
  add('Confirmed tube placement', 6, !has('confirm') ? 0 : (e.vent != null && e.vent < e.confirm ? 3 : 6), has('confirm') ? 'Confirm with CO2 and breath sounds before you switch to the ventilator.' : 'Never confirmed with CO2, breath sounds and chest rise.', true);
  const tvk = sim.tv * 1000 / pt.ibw, onVent = S.intubated && sim.mode === 'vent', co2ok = sim.m.etco2 >= 33 && sim.m.etco2 <= 47;
  add('Ventilator set for this patient', 7, !onVent ? 0 : (tvk >= 5.9 && tvk <= 8.1 ? 4 : tvk >= 5 && tvk <= 9 ? 2 : 0) + (sim.peep >= 4 && sim.peep <= 8 ? 1.5 : 0) + (co2ok ? 1.5 : 0), onVent ? `Tidal volume ${Math.round(sim.tv * 1000)} mL is ${r1(tvk)} mL/kg of ideal weight (${Math.round(pt.ibw)} kg); aim for 6–8. PEEP ${sim.peep}. End-tidal CO2 ${Math.round(sim.m.etco2)}.` : 'The patient was never put on the ventilator.', true);
  add('Kept the patient asleep (anesthetic on in time)', 7, !has('intub') ? 0 : pt.awareT < 15 ? (pt.macFrac >= 0.6 ? 7 : 4) : pt.awareT < 60 ? 3 : 0, pt.awareT >= 15 ? `Paralysed with too little anesthetic for ${Math.round(pt.awareT)} s: a risk of awareness. Start the vapor as soon as the tube is confirmed.` : `End-tidal agent is only ${r1(pt.macFrac)} MAC. Aim for about 0.8–1.2.`, true);
  const fgf = sim.o2Flow + sim.airFlow + sim.n2oFlow;
  add('Fresh gas turned down for maintenance', 3, !onVent ? 0 : (fgf <= 3.05 ? 2 : 0) + ((sim.m.fio2 || 100) < 90 ? 1 : 0), `Fresh gas ${r1(fgf)} L/min, FiO2 ${Math.round(sim.m.fio2 || 0)}%. About 2 L/min with some air is typical.`);
  add('Blood pressure kept up', 6, pt.lowMapT < 45 ? 6 : pt.lowMapT < 150 ? 3 : 0, `Mean pressure was under 65 for ${Math.round(pt.lowMapT)} s (lowest ${Math.round(pt.minMap)}). Cycle the cuff often after induction and treat early.`);
  add('Oxygen saturation kept safe', 8, S.minSpo2 >= 94 ? 8 : S.minSpo2 >= 90 ? 4 : 0, `Lowest SpO2 was ${Math.round(S.minSpo2)}%.`, true);
  const abx = pt.given.find(x => x.drug === 'cefazolin'), ar = range('cefazolin');
  add('Antibiotic before incision', 3, !abx ? 0 : (S.snap.abxBeforeIncision === false ? 1 : (abx.amount === ar.lo ? 3 : 2)), abx ? `Cefazolin ${ar.lo / 1000} g is the dose for this patient, within 60 minutes before incision.` : 'No antibiotic was given.');
  if (c && c.t0 != null) { const T = COMPS[c.id].teach, end = c.endAt == null ? Infinity : c.endAt, dt = c.endAt == null ? null : c.endAt - c.t0;
    if (c.id === 'spasm') {
      add('Laryngospasm: called for help', 2, has('help') && e.help <= end ? 2 : has('help') ? 1 : 0, 'Call early. You may need a second pair of hands within seconds.');
      add('Laryngospasm: oxygen, jaw thrust and steady pressure first', 4, has('cpap') && e.cpap <= end ? 4 : has('larson') ? 2 : 0, 'First move: tight seal, jaw thrust with firm pressure behind the ear lobes, APL closed to 20–30, 100% oxygen.');
      add('Laryngospasm: broken quickly', 8, dt == null ? 0 : dt <= 90 ? 8 : dt <= 180 ? 5 : 2, (dt == null ? 'It was never broken. ' : `Broken after ${Math.round(dt)} s with ${c.by}. `) + T, true);
    }
    if (c.id === 'cantvent' && (c.toldAt != null || has('mv'))) { const mt = !has('mv') ? null : c.toldAt == null ? 0 : e.mv - c.toldAt;
      add('Difficult mask ventilation: called for help', 2, c.toldAt == null ? 2 : has('help') && (!has('mv') || e.help <= e.mv) ? 2 : has('help') ? 1 : 0, 'Call as soon as the first breaths fail.');
      add('Difficult mask ventilation: opened the airway and ventilated', 8, mt == null ? (has('intub') ? 2 : 0) : mt <= 75 ? 8 : mt <= 150 ? 5 : 2, (mt == null ? 'Ventilation was never established by mask or supraglottic airway. ' : `Ventilating ${Math.round(mt)} s after the first failed breaths. `) + T, true);
    }
    if (c.id === 'eso') {
      add('Esophageal intubation: recognised and tube removed', 10, dt == null ? 0 : dt <= 60 ? 10 : dt <= 120 ? 7 : dt <= 240 ? 4 : 2, (dt == null ? 'The tube was never removed. ' : `Tube removed after ${Math.round(dt)} s. `) + T, true);
      add('Esophageal intubation: re-oxygenated by mask before the second attempt', 3, c.reox ? 3 : 0, 'Ventilate with 100% oxygen between attempts. Do not go straight back in.');
    }
  }
  if (S.flags.pulledGood) items.push({ label: 'Removed a correctly placed tube', pts: 0, got: -5, note: 'CO2 was there on every breath. Check before you pull.', crit: false });
  if (S.fault) { const dt = S.fault.fixedAt == null ? null : S.fault.fixedAt - S.fault.t0; add('Machine fault found and fixed: ' + S.fault.f.name, 8, dt == null ? 0 : dt < 90 ? 8 : 5, dt == null ? 'Not fixed. ' + S.fault.f.teach : `Fixed after ${Math.round(dt)} s. ` + S.fault.f.teach); }
  if (S.bigDose.length) items.push({ label: 'Dose far above the usual range', pts: 0, got: -5, note: S.bigDose.map(b => `${DRUGS[b.drug].name} ${b.amount} ${DRUGS[b.drug].unit}`).join(', ') + '. Check for a tenfold error before you push.', crit: false });
  if (sim.arrested) items.push({ label: 'Patient arrested', pts: 0, got: -20, note: 'Prolonged hypoxia led to cardiac arrest.', crit: true });
  const max = items.reduce((a, i) => a + i.pts, 0), got = Math.max(0, items.reduce((a, i) => a + i.got, 0)), pct = Math.round(got / max * 100), crits = items.filter(i => i.crit);
  const pass = pct >= 80 && !crits.length, letter = !pass && crits.length ? 'F' : pct >= 90 ? 'A' : pct >= 80 ? 'B' : pct >= 70 ? 'C' : 'F';
  return { items, pct, pass, letter, crits };
}
function finish() {
  if (!S || S.over) return; S.over = true; const graded = S.mode !== 'demo' && !S.fromScript; sim.squeeze = false; S.autoBag = false; closePanel(); closeMachine(); $('caption').hidden = true;
  const r = score(), e = S.ev, pt = S.pt, key = 'orsim-best-' + S.def.id; if (S.mode !== 'demo') { try { const b = +localStorage.getItem(key) || 0; if (r.pct > b) localStorage.setItem(key, r.pct); } catch (x) { /* storage unavailable */ } }
  const lost = r.items.filter(i => i.got < i.pts || i.got < 0).sort((a, b) => (b.crit - a.crit) || ((b.pts - b.got) - (a.pts - a.got)));
  const stat = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
  $('debriefCard').innerHTML = `<div class="grade ${r.pass ? 'pass' : 'fail'}"><div class="g">${r.letter}</div><div><h2>${r.pass ? 'Pass' : 'Not yet'} · ${r.pct}%</h2><p>${S.def.name}, ${S.def.proc.toLowerCase()}${S.mode === 'demo' ? ' · demonstration run' : S.mode === 'exam' ? ' · exam mode' : ' · guided mode'}</p><p>${r.crits.length ? 'Critical steps missed: ' + r.crits.map(c => c.label.toLowerCase()).join('; ') + '.' : r.pass ? 'No critical steps missed.' : 'No critical steps missed, but 80% is the pass mark.'}</p></div></div>
  <div class="stats">${stat(Math.round(S.minSpo2) + '%', 'lowest SpO2')}${stat(Math.round(pt.minMap), 'lowest mean pressure')}${stat(e.intub != null && e.d_propofol != null ? fmtT(e.intub - e.d_propofol) : '--', 'propofol to tube')}${stat(fmtT(sim.t), 'case time')}</div>
  ${S.comp && S.comp.t0 != null ? `<h3>The complication: ${COMPS[S.comp.id].name.toLowerCase()}</h3><p>${COMPS[S.comp.id].what} ${COMPS[S.comp.id].teach}</p>` : ''}
  ${lost.length ? '<h3>What to do differently</h3><ol class="improve">' + lost.slice(0, 6).map(i => `<li class="${i.crit ? 'crit' : ''}"><b>${i.label}.</b> ${i.note}</li>`).join('') + '</ol>' : '<h3>Clean run</h3><p>Nothing to fix. Try exam mode, a harder patient, a complication or a machine fault.</p>'}
  <h3>Score sheet</h3><table class="sc">${r.items.map(i => `<tr class="${i.got >= i.pts && i.pts > 0 ? 'ok' : i.got > 0 ? 'part' : 'miss'}"><td>${i.got >= i.pts && i.pts > 0 ? '✓' : i.got > 0 ? '◐' : '✗'}</td><td>${i.label}${i.note ? '<small>' + i.note + '</small>' : ''}</td><td>${r1(i.got)} / ${i.pts}</td></tr>`).join('')}</table>
  <h3>Timeline</h3><div class="tl">${S.log.map(l => `<div class="${l.cls || ''}">${fmtT(l.t)} · ${l.text}</div>`).join('')}</div>
  <div id="savedNote" class="saved"></div>
  <div class="row"><button class="primary big" id="again">Run it again</button><button id="change">Change patient or mode</button><span class="grow"></span><button id="fbBtn2" class="quiet">Send feedback</button></div>
  <p class="fine">Scoring follows a standard adult induction sequence and common teaching dose ranges. It has not been reviewed by a practising anesthesia provider. Your program's rubric and your preceptor come first.</p>`;
  $('debrief').hidden = false; $('again').onclick = () => newCase(S.def, S.mode === 'demo' ? 'guided' : S.mode, S.opts); $('change').onclick = showStart;
  $('fbBtn2').onclick = () => PF.openFeedback({ patient: S.def.id, mode: S.mode, comp: S.comp ? S.comp.id : null, pct: r.pct });
  PF.track('case_finish', { patient: S.def.id, mode: S.mode, comp: S.comp ? S.comp.id : null, pct: r.pct, pass: r.pass, sec: Math.round(sim.t) });
  if (graded) {
    const note = $('savedNote'), def = S.def, shown = where => { if (S.def !== def || !S.over || !$('savedNote')) return; if (where === 'account') note.innerHTML = 'Saved to your account. <a href="progress.html">See your progress</a>'; else if (PF.currentUser()) note.textContent = 'Saved on this device. It will be copied to your account when the connection is back.'; else { note.innerHTML = 'Saved on this device only. <button id="keepBtn" class="primary">Create a free account to keep it</button> <a href="progress.html">See your progress</a>'; $('keepBtn').onclick = () => PF.openAccount('signup'); } };
    PF.saveAttempt({ patient: def.id, mode: S.mode, comp: S.comp ? S.comp.id : null, fault: !!(S.opts && S.opts.fault), machine: S.opts && S.opts.machine, pct: r.pct, letter: r.letter, passed: r.pass, case_seconds: sim.t, min_spo2: S.minSpo2, items: r.items }).then(res => { shown(res.where); if (res.where !== 'account') { const off = PF.onAuth(u => { if (!u) return; off(); shown(PF.isSynced(res.id) ? 'account' : 'device'); }); } }).catch(() => {});
  }
}

// ---------------------------------------------------------------- start screen
function showStart() {
  $('debrief').hidden = true; $('start').hidden = false; const w = $('ptPick'); w.innerHTML = '';
  PATIENTS.forEach(p => { let best = 0; try { best = +localStorage.getItem('orsim-best-' + p.id) || 0; } catch (x) { /* storage unavailable */ } const b = el('button', p === pick.pt ? 'on' : '', `<b>${p.name}</b><span>${p.age} ${p.sex}, ${p.wt} kg. ${p.blurb}${best ? ' Best: ' + best + '%.' : ''}</span>`); b.onclick = () => { pick.pt = p; showStart(); }; w.appendChild(b); });
}
document.querySelectorAll('#modePick button').forEach(b => b.onclick = () => { pick.mode = b.dataset.m; document.querySelectorAll('#modePick button').forEach(x => x.classList.toggle('on', x === b)); $('go').textContent = pick.mode === 'demo' ? 'Watch the demo' : 'Start case'; });
const begin = mode => { PF.track('case_start', { patient: pick.pt.id, mode: mode || pick.mode, comp: $('compPick').value }); return newCase(pick.pt, mode || pick.mode, { machine: $('machPick').value, fault: $('faultOpt').checked, comp: $('compPick').value }); };
$('go').onclick = () => begin();
PF.mountChip($('acct')); PF.track('sim_open'); $('fbBtn').onclick = () => PF.openFeedback({ screen: 'start' });
$('startTour').onclick = () => { begin('guided'); startTour(); };
$('menuBtn').onclick = showStart; $('finishBtn').onclick = () => { if (S && !S.over) finish(); };
$('tourBtn').onclick = () => { if (!S || S.over) begin('guided'); startTour(); };
$('panelClose').onclick = () => { closePanel(); if (room) room.flyTo(null); };
$('machineClose').onclick = () => { closeMachine(); if (room) room.flyTo(null); };
$('fixBtn').onclick = () => { const f = $('fixList'); f.hidden = !f.hidden; if (!f.hidden) { f.innerHTML = ''; const amb = el('button', '', sim.ambu ? 'Return patient to the circuit' : 'Rescue: self-inflating bag + backup O2'); amb.onclick = () => { sim.ambu = !sim.ambu; say(sim.ambu ? 'Ventilating with the self-inflating bag and backup oxygen.' : 'Patient back on the circuit.'); f.hidden = true; }; f.appendChild(amb);
  ACTIONS.forEach(a => { const b = el('button', '', a.label); b.onclick = () => { const hit = a.run(sim); say(hit ? a.label + ': that was the problem.' : a.label + ': nothing wrong there.', hit ? 'good' : ''); f.hidden = true; }; f.appendChild(b); }); } };
document.querySelectorAll('#speed button').forEach(b => b.onclick = () => { if (!S) return; S.speed = +b.dataset.s; document.querySelectorAll('#speed button').forEach(x => x.classList.toggle('on', x === b)); });
document.querySelectorAll('#dock button').forEach(b => b.onclick = () => openStation(b.dataset.st));

// ---------------------------------------------------------------- 3D room and labels
const labels = {};
try {
  room = createRoom($('scene'), { onPick: id => openStation(id), onHover: id => { for (const k in labels) labels[k].classList.toggle('hover', k === id); } });
  for (const id in STN) { const l = el('div', 'lab', STN[id]); l.onclick = () => openStation(id); $('labels').appendChild(l); labels[id] = l; }
  window.__room = room;
} catch (err) { console.warn('3D view unavailable; using the station bar only.', err); $('scene').style.display = 'none'; }

// ---------------------------------------------------------------- tour (spotlight walkthrough)
const TOUR = [
  [null, 'Welcome to the operating room', 'You are the anesthesia provider. Your job: get this patient safely asleep, secure the airway, and keep them stable until the surgeon cuts. After the tour, drag to look around the room.'],
  ['#dock', 'Five stations', 'Chart, patient, drug cart, airway cart and anesthesia machine. Tap a station here, or tap the object itself in the room.'],
  ['lab:chart', 'Start at the chart', 'Weight, height, allergies, history and the airway exam. You will need them for every dose and for the ventilator.'],
  ['lab:patient', 'The patient', 'Everything you do with your hands: identify, apply monitors, hold the mask, squeeze the bag, check the twitches, intubate.'],
  ['lab:drugs', 'The drug cart', 'Type the dose you have calculated. The syringe volume comes from the concentration on the label. Nothing stops you giving the wrong dose, just like real life.'],
  ['lab:airway', 'The airway cart', 'Suction, laryngoscope and tubes. Check them and pick a tube size before the first drug goes in.'],
  ['lab:machine', 'The anesthesia machine', 'Oxygen flow, the bag and APL valve, the ventilator and the vaporizer. It is the full machine simulator, connected to this patient.'],
  ['#hud', 'The monitor', 'Heart rate, saturation, blood pressure, CO2 and twitches. It stays blank until you put the monitors on. The cuff only updates when it cycles.'],
  ['#speed', 'Time', 'The case runs in real time. Speed it up while you preoxygenate or wait for the paralytic.'],
  ['#coach', 'Guided mode', 'The yellow box tells you the next step and why. Exam mode hides it.'],
  ['#finishBtn', 'Your grade', 'The case ends shortly after incision, or when you press this. You get a score, pass or fail, and a list of what to do differently.'],
];
let tourI = -1, tourDir = 1;
function startTour() { closePanel(); closeMachine(); if (room) room.flyTo(null); tourI = 0; tourDir = 1; showTour(); }
// Where a tour step points. Station steps light up the object in the room (label plus the space under it);
// if that is off screen or hidden they fall back to the station's button in the bar.
function tourRect(sel) {
  if (!sel) return null;
  const box = n => { if (!n) return null; const r = n.getBoundingClientRect(); return r.width > 2 && r.height > 2 && r.right > 4 && r.bottom > 4 && r.left < innerWidth - 4 && r.top < innerHeight - 4 ? r : null; };
  if (sel.startsWith('lab:')) { const id = sel.slice(4), sb = room && room.screenBox && !document.body.classList.contains('at-machine') ? room.screenBox(id) : null;
    if (sb) { const L = Math.max(6, sb.left - 10), T = Math.max(48, sb.top - 34), R = Math.min(innerWidth - 6, sb.right + 10), B = Math.min(innerHeight - 6, sb.bottom + 10), full = (sb.right - sb.left) * (sb.bottom - sb.top);
      if (R - L > 60 && B - T > 60 && (R - L) * (B - T) > full * 0.45) return { left: L, top: T, width: R - L, height: B - T }; }
    const b = box(document.querySelector(`#dock button[data-st="${id}"]`)); return b ? { left: b.left - 6, top: b.top - 6, width: b.width + 12, height: b.height + 12 } : null; }
  const r = box(document.querySelector(sel)); return r ? { left: r.left - 8, top: r.top - 8, width: r.width + 16, height: r.height + 16 } : null;
}
function placeTour() {
  if (tourI < 0) return; const sp = $('spot'), tip = $('tip'), r = tourRect(TOUR[tourI][0]);
  sp.classList.toggle('none', !r); const q = r || { left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 };
  Object.assign(sp.style, { left: q.left + 'px', top: q.top + 'px', width: q.width + 'px', height: q.height + 'px' });
  const tw = tip.offsetWidth, th = tip.offsetHeight; let x, y;
  if (!r) { x = innerWidth / 2 - tw / 2; y = innerHeight / 2 - th / 2; }
  else { x = clamp(q.left + q.width / 2 - tw / 2, 12, innerWidth - tw - 12); y = q.top + q.height + 14; if (y + th > innerHeight - 10) y = q.top - th - 14;
    if (y < 10) { y = clamp(q.top + q.height / 2 - th / 2, 10, innerHeight - th - 10); x = q.left + q.width + 14; if (x + tw > innerWidth - 10) x = q.left - tw - 14; x = clamp(x, 10, innerWidth - tw - 10); } }
  tip.style.left = x + 'px'; tip.style.top = y + 'px';
}
function showTour() {
  const sp = $('spot'), tip = $('tip'), sh = $('tourShield');
  // skip a step whose target is not on screen (for example the hint box in exam mode)
  while (tourI >= 0 && tourI < TOUR.length && TOUR[tourI][0] && !tourRect(TOUR[tourI][0])) tourI += tourDir;
  if (tourI < 0 || tourI >= TOUR.length) { sp.hidden = true; tip.hidden = true; sh.hidden = true; tourI = -1; return; }
  const [, title, text] = TOUR[tourI];
  $('tipT').textContent = title; $('tipP').textContent = text; $('tipN').textContent = (tourI + 1) + ' of ' + TOUR.length; $('tipNext').textContent = tourI === TOUR.length - 1 ? 'Start' : 'Next'; tip.hidden = false; sp.hidden = false; sh.hidden = false;
  placeTour();
}
$('tipNext').onclick = () => { tourDir = 1; tourI++; showTour(); }; $('tipSkip').onclick = () => { tourI = -1; showTour(); };

// ---------------------------------------------------------------- demo (the case done for you, with narration)
async function runDemo() {
  const my = token, live = () => S && token === my && !S.over, sleep = ms => new Promise(r => setTimeout(r, ms));
  const until = async fn => { while (live() && !fn()) await sleep(120); };
  const cap = async (title, text, st, ms = 3600) => { if (!live()) return; $('caption').hidden = false; $('caption').innerHTML = `<b>${title}</b>${text}`; if (st === 'machine') { closePanel(); room && room.flyTo('machine'); } else if (st) openStation(st); await sleep(ms); };
  const d = S.def, pt = S.pt, w = n => Math.round(n / 5) * 5, speed = s => { S.speed = s; document.querySelectorAll('#speed button').forEach(x => x.classList.toggle('on', +x.dataset.s === s)); };
  const prop = w((elderly(d) ? 1.2 : 2) * pt.doseWt('propofol')), fent = w(1.5 * pt.doseWt('fentanyl') / 5) * 5 > 150 ? 150 : Math.round(1.5 * pt.doseWt('fentanyl') / 25) * 25, roc = w(0.7 * pt.doseWt('rocuronium')), tv = Math.round(7 * pt.ibw / 10) * 10;
  await cap('Chart', `${d.name}, ${d.age}, ${d.wt} kg. ${d.allergies}. Ideal weight ${Math.round(pt.ibw)} kg, so tidal volume will be about ${tv} mL.`, 'chart', 4500);
  await cap('Airway cart', 'Suction on, laryngoscope checked, tube and a smaller one ready. All before any drug.', 'airway', 1200); act('suction'); act('scope'); act('tube', d.sex === 'M' ? '7.5' : '7.0'); await sleep(2200);
  await cap('Patient', 'Identify the patient, confirm allergies and fasting, look at the airway, flush the IV.', 'patient', 1200); act('id'); await sleep(900); act('allergy'); await sleep(900); act('airwayExam'); act('iv'); if (d.ramp) act('position'); await sleep(1500);
  await cap('Monitors first', 'Pulse oximeter, ECG and blood pressure go on before any drug.', 'patient', 800); act('monitors'); speed(2); await until(() => has('monitors')); await until(() => pt.nibp.sys != null);
  await cap('Machine', 'Oxygen to 10 L/min, APL valve open, switch on Bag.', 'machine', 2600); sim.o2Flow = 10; sim.apl = 0;
  await cap('Preoxygenate', 'Mask on with a tight seal. Watch end-tidal O2 climb past 85%. This is the reserve that keeps the patient safe while they are not breathing.', 'patient', 1500); act('mask'); speed(4); await until(() => has('preox')); speed(1);
  await cap('Opioid', `Fentanyl ${fent} mcg first, to blunt the response to laryngoscopy.`, 'drugs', 2200); act('give', 'fentanyl', fent); await sleep(2500);
  await cap('Induction', `Propofol ${prop} mg${elderly(d) ? ', a reduced dose for an older patient' : ''}. Expect apnea and a drop in pressure.`, 'drugs', 2200); act('give', 'propofol', prop); speed(2); await until(() => !pt.conscious); speed(1);
  await cap('Asleep?', 'No response to voice, no lash reflex. Tape the eyes.', 'patient', 1500); act('loc'); await sleep(1000); act('tape');
  await cap('Can I ventilate?', 'Close the APL to 20, lift the jaw, squeeze the bag. Chest rise and CO2 prove it. Only now is it safe to paralyse.', 'patient', 1200); sim.apl = 20; act('jaw'); S.autoBag = true; speed(2); await until(() => has('mv')); speed(1);
  await cap('Paralytic', `Rocuronium ${roc} mg. Keep ventilating while it works.`, 'drugs', 2200); act('give', 'rocuronium', roc); speed(4); await until(() => pt.tof === 0); speed(1);
  await cap('Twitches', 'Train-of-four reads 0 of 4. Now intubate.', 'patient', 1500); act('tof'); await sleep(1500); S.autoBag = false; sim.squeeze = false; act('intubate'); speed(2); await until(() => S.intubated || !S.busy); speed(1);
  await cap('Confirm', 'Cuff up, two breaths, CO2 on the capnograph, breath sounds both sides. Then secure the tube.', 'patient', 1200); act('cuff'); S.autoBag = true; speed(2); await until(() => S.tubeBreaths >= 2); speed(1); act('confirm'); await sleep(1200); act('secure'); S.autoBag = false; sim.squeeze = false;
  await cap('Ventilator', `Switch to the ventilator: ${tv} mL (7 mL/kg of ideal weight), rate 12, PEEP 5. Sevoflurane on so the patient stays asleep as the propofol wears off. Fresh gas down to 2 L/min with air.`, 'machine', 5200); sim.mode = 'vent'; sim.tv = tv / 1000; sim.rr = 12; sim.peep = 5; sim.vapDial = 3; sim.o2Flow = 1; sim.airFlow = 1;
  await cap('Antibiotic', `Cefazolin ${range('cefazolin').lo / 1000} g before incision.`, 'drugs', 2200); act('give', 'cefazolin', range('cefazolin').lo); closePanel(); room && room.flyTo(null); speed(4);
  let pressors = 0; while (live() && !has('incision')) { if (pt.nibp.map != null && pt.nibp.map < 65 && pt.Ce.phenylephrine < 30 && pressors < 4) { pressors++; await cap('Low pressure', 'Mean pressure is under 65. Phenylephrine 100 mcg.', 'drugs', 1800); act('give', 'phenylephrine', 100); closePanel(); } if (pt.macFrac > 1.05) sim.vapDial = 2; await sleep(400); }
  await cap('Incision', 'Stable on the ventilator, asleep, pressure treated. That is a complete induction. The score sheet shows every step.', null, 4200); if (live()) finish();
}

// ---------------------------------------------------------------- main loop
let lastTs = performance.now(), acc = 0, uiT = 0;
function frame(ts) {
  const dtReal = Math.min(0.1, (ts - lastTs) / 1000); lastTs = ts;
  if (S && !S.over) {
    acc += dtReal * S.speed; let n = 0; while (acc >= 0.02 && n < 40) { tick(0.02); hud.record(0.02); acc -= 0.02; n++; if (S.over) break; } if (n === 40) acc = 0;
    if (ts - uiT > 100) {
      uiT = ts; hud.draw(); $('clock').textContent = fmtT(sim.t);
      const h = S.mode === 'guided' ? hint() : null; $('hint').innerHTML = h ? h.t + (h.why ? `<small>${h.why}</small>` : '') : ''; $('mhint').textContent = h ? h.t : 'Drag the knobs. Tap a key on the display, turn the wheel, press to confirm.';
      for (const k in labels) labels[k].classList.toggle('next', !!h && h.st === k); document.querySelectorAll('#dock button').forEach(b => b.classList.toggle('next', !!h && h.st === b.dataset.st));
      const e = S.ev, ph = S.intubated ? 4 : has('d_propofol') ? (has('mv') || has('d_rocuronium') || has('d_succinylcholine') ? 3 : 2) : has('mask') ? 1 : 0; [...$('phases').children].forEach((li, i) => { li.className = i < ph ? 'done' : i === ph ? 'cur' : ''; }); void e;
      if (S.busy) $('busyBar').style.width = clamp((sim.t - S.busy.t0) / S.busy.dur * 100, 0, 100) + '%';
      if (S.station === 'patient' && ts - refreshT > 1000 && !sim.squeeze && document.activeElement.tagName !== 'INPUT') { refreshT = ts; renderPanel(); }
    }
  }
  if (tourI >= 0) placeTour();
  if (room && room.setInset) { const p = $('panel'); let ins = [0, 0, 0, 0];
    if (!p.hidden && !document.body.classList.contains('at-machine')) { const r = p.getBoundingClientRect(), hr = $('hud').getBoundingClientRect(), top = hr.width > innerWidth * 0.6 ? hr.bottom : 48;
      ins = r.width < innerWidth * 0.7 ? (r.left < innerWidth / 2 ? [r.right, 0, 0, 0] : [0, 0, innerWidth - r.left, 0]) : [0, top, 0, innerHeight - r.top]; }
    room.setInset(...ins); }
  if (room) {
    const st = S ? { breath: clamp(sim.pt.V / 0.6, 0, 1.3), monitors: has('monitors'), mask: S.maskOn, ett: !!S.intubated || S.lma, eyesOpen: S.pt.conscious, taped: has('tape'), bag: clamp(sim.res / 3, 0.1, 1) * (sim.squeeze ? 0.6 : 1), bellows: sim.mode === 'vent' ? clamp(sim.res / 1.5, 0, 1) : 1, absorbent: sim.f.absorbent, draped: has('incision'), drawScreens } : null;
    room.update(dtReal, st);
    for (const id in labels) { const p = room.project(id); const l = labels[id]; l.style.display = p.visible && !document.body.classList.contains('at-machine') ? '' : 'none'; l.style.left = p.x + 'px'; l.style.top = p.y + 'px'; }
  }
  requestAnimationFrame(frame);
}
// advance(): step the case synchronously (used by automated checks; independent of the frame clock)
window.__orapp = { get S() { return S; }, act, openStation, finish, score, begin, hint, PATIENTS, COMPS, advance(sec) { for (let i = 0; i < sec / 0.02 && S && !S.over; i++) { tick(0.02); hud.record(0.02); } } };
showStart();
// Links can open straight into a mode: sim.html?mode=demo, sim.html?tour=1
{ const q = new URLSearchParams(location.search), m = q.get('mode'); if (q.has('tour')) { begin('guided'); startTour(); } else if (['demo', 'guided', 'exam'].includes(m)) begin(m); }
requestAnimationFrame(frame);
