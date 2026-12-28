// OR Sim: case flow, stations, patient monitor, scoring, tour and demo.
import { createRoom } from './or3d.js';
import * as PF from './platform.js';
const { Sim } = window.AnesEngine;
const { Patient, DRUGS } = window.PatientModel;
const { FAULTS, ACTIONS } = window.Content;
const $ = id => document.getElementById(id);
// While the start window is open, the controls behind it are out of the tab order and unclickable.
// Best marks are kept per signed-in user, so one student's marks do not show for the next on a shared computer.
const bk = k => { let u = null; try { u = PF.currentUser(); } catch (e) { /* platform not ready */ } return k + (u && u.id ? '@' + String(u.id).slice(0, 8) : ''); };
const behindStart = on => { for (const id of ['top', 'dock', 'hud']) { const el = document.getElementById(id); if (el) el.inert = !!on; } };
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
  { id: 'carter', name: 'Ben Carter', dob: 'February 14, 1988', age: 38, sex: 'M', wt: 84, ht: 180, map: 90, hr: 98, asa: '2E', rsi: true,
    proc: 'Emergency laparoscopic appendectomy', allergies: 'No known drug allergies', npo: 'Full meal 3 h ago, has vomited twice since',
    hx: ['Appendicitis: 18 hours of pain and vomiting', 'No previous anesthetic problems'], meds: 'None', airway: 'Mallampati II, mouth opening 3 fingers, full neck movement, good dentition',
    labs: 'Hb 15.1, K 3.7, WBC 15.2', blurb: 'Full stomach. Rapid sequence: no mask breaths, paralytic straight after induction.' },
];
const elderly = p => p.age >= 65;
// Accepted bolus ranges for the debrief. Per-kg ranges use the dosing weight from the patient model.
const RANGE = {
  midazolam: p => elderly(p) ? [0.5, 1] : [0.5, 2], fentanyl: p => elderly(p) ? [0.5, 1.5] : [0.5, 2], lidocaine: () => [0.3, 1.5],
  propofol: p => elderly(p) ? [0.8, 1.6] : [1.5, 2.5], rocuronium: p => (typeof S === 'undefined' || !S ? p && p.rsi : S.rsi) ? [1, 1.2] : [0.6, 1.2], succinylcholine: () => [1, 1.5],
  phenylephrine: () => [40, 200], ephedrine: () => [5, 25], glycopyrrolate: () => [0.1, 0.4], atropine: () => [0.4, 1],
  cefazolin: p => p.wt >= 120 ? [3000, 3000] : [2000, 2000], ondansetron: () => [4, 4], dexamethasone: () => [4, 10],
  sugammadex: () => [2, 4], neostigmine: () => [0.03, 0.07],
};
const GROUPS = [['Induction', ['midazolam', 'fentanyl', 'lidocaine', 'propofol', 'rocuronium', 'succinylcholine']], ['Emergency drawer', ['phenylephrine', 'ephedrine', 'glycopyrrolate', 'atropine']], ['Reversal', ['sugammadex', 'neostigmine']], ['Other', ['cefazolin', 'ondansetron', 'dexamethasone']]];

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
let S = null, room = null, token = 0, ui = {};
const pick = { pt: PATIENTS[0], mode: 'guided' };
let sim = null;
// iOS can leave the page shifted up after the keyboard closes: put it back.
document.addEventListener('focusout', e => { if (e.target && e.target.tagName === 'INPUT') setTimeout(() => { const a = document.activeElement; if (!a || a.tagName !== 'INPUT') window.scrollTo(0, 0); }, 120); });
window.__or = { get sim() { return sim; }, get speed() { return S ? S.speed : 1; }, want: null };

function range(drug) { const d = DRUGS[drug], r = drug === 'glycopyrrolate' && S.wake ? [0.1, 1] : RANGE[drug](S.def);   // paired with neostigmine: 0.2 mg per 1 mg
  const w = d.perKg ? S.pt.doseWt(drug) : 1; return { lo: r[0] * w, hi: r[1] * w, perKg: d.perKg, r, w }; }

function newCase(def, mode, opts) {
  token++;
  sim = new Sim({ ventDrive: opts.machine });
  const air = () => ({ o2: 0.21, n2o: 0, n2: 0.79, co2: 0, agent: 0 });
  Object.assign(sim, { airway: 'none', mode: 'bag', apl: 0, vapDial: 0, o2Flow: 0, airFlow: 0, n2oFlow: 0, standby: true, spo2: 97, peep: 0, tv: 0.5, rr: 12 });
  sim.lung = { o2: 0.145, n2o: 0, n2: 0.805, co2: 0.05, agent: 0 }; sim.insp = air(); sim.exp = air(); sim.body.agent = 0; sim.pt.vo2 = def.vo2 || 0.25;
  S = { def, mode, opts, rsi: !!def.rsi && !opts.drill, pt: new Patient(def), speed: 1, ev: {}, log: [], flags: {}, maskOn: false, jaw: false, opa: false, intubated: null, cuff: false, attempts: 0, failed: 0,
    mvBreaths: 0, tubeBreaths: 0, br: { lo: 0, up: false, pk: 0 }, lastBreathT: -99, minSpo2: 100, over: false, busy: null, fault: null, snap: {}, bigDose: [], tubeSize: null, autoBag: false, say: '', tofSeen: null, station: null, lma: false, sq: 0, sqPrev: false, sq0: 0, ventT: 0, comp: null,
    terms: {}, facts: {}, latch: null, g: null, gKey: '', gAcc: 0, abxReal: 0, endReady: false, endWait: 0, awakePar: 0, failT: null,
    mon: { probe: false, ecg: false, cuff: false }, nerve: false, kit: { scope: false, suction: false, tube: null }, hold: null, laryng: null, steth: null, heard: {}, mouthT: -9, pview: 'patient', dim: mode !== 'demo' && Math.random() < 0.25 };
  let cid = mode === 'demo' ? 'none' : opts.comp === 'random' ? Object.keys(COMPS)[Math.floor(Math.random() * 3)] : opts.comp; const noMask = S.rsi && (cid === 'spasm' || cid === 'cantvent'); if (noMask) cid = opts.comp === 'random' ? 'eso' : 'none';   // a rapid sequence has no mask-ventilation phase for those to happen in
  if (COMPS[cid]) S.comp = { id: cid, t0: null, active: false, endAt: null };
  $('caseName').textContent = `${def.name} · ${def.age} ${def.sex} · ${def.wt} kg`;
  document.querySelectorAll('#speed button').forEach(b => b.classList.toggle('on', b.dataset.s === '1'));
  $('busy').hidden = true; $('endCard').hidden = true; sfx.suction(false); $('toast').innerHTML = ''; $('debrief').hidden = true; $('start').hidden = true; behindStart(false); $('caption').hidden = true; $('bubble').hidden = true; $('lscope').hidden = true; document.body.classList.remove('scoping'); document.body.classList.toggle('demo', mode === 'demo'); closeMore(); closePanel(); closeMachine();
  ui = { tubeK: 0, pose: {}, allDrugs: false }; hud.reset(); if (room) { room.props.reset(); room.flyTo(null); room.setPatient && room.setPatient(def); }
  say(`${def.name} is on the table, awake, IV running.` + (noMask && opts.comp !== 'random' ? ' Rapid sequence: no mask-ventilation complication this time.' : ''));
  if (mode === 'demo') runDemo();
}

// What happened, in one line at the top of the room. Things people say appear as a speech bubble by the patient's head.
let toastT = 0, bubbleT = 0;
function say(text, cls) { if (!S || S.quiet) return; S.log.push({ t: sim.t, text, cls }); S.say = text; const t = $('toast'); t.innerHTML = ''; t.appendChild(el('div', cls || '', text)); clearTimeout(toastT); toastT = setTimeout(() => { t.innerHTML = ''; }, 5600); }
function speak(text, you) { if (!S || S.quiet) return; S.log.push({ t: sim.t, text: (you ? 'You: ' : S.def.name.split(' ')[0] + ': ') + text }); const b = $('bubble'); b.textContent = text; b.className = you ? 'you' : ''; b.hidden = false; clearTimeout(bubbleT); bubbleT = setTimeout(() => { b.hidden = true; }, 4200); }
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
  if (S.wake && S.wake.outAt != null && S.pt.block > 0.15 && !(S.jaw || S.opa || S.lma)) r = Math.max(r, 30 + 160 * S.pt.block);
  sim.upperR = r;
  sim.standby = !(S.maskOn || S.lma || S.intubated);
}
function stepComp(dt) {
  const c = S.comp, pt = S.pt; if (sim.squeeze && !S.sqPrev) S.sq++; S.sqPrev = sim.squeeze; if (S.intubated && sim.mode === 'vent') S.ventT += dt;
  if (!c) return;
  if (c.id === 'spasm') {
    if (c.t0 == null && S.locAt != null && sim.t > S.locAt + 14 && !S.intubated && pt.block < 0.3) { c.t0 = sim.t; c.ptT0 = pt.t; c.active = true; mark('spasm'); realTime(); say('A high-pitched crow, then silence. Chest and belly see-saw but no air moves, and the CO2 trace has gone flat.', 'bad'); }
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
// Wake-up: the end of the case. Reverse the block, wash the agent out, and take the tube out of an awake patient.
function stepWake(dt) {
  const w = S.wake, pt = S.pt, he = S.def.sex === 'M' ? 'He' : 'She'; if (w.n0 == null) w.n0 = pt.tof;
  if (!w.closed && sim.t > w.t0 + 75) { w.closed = true; pt.surg = 0; say("Surgeon: 'Dressing is on. All yours.'"); }
  if (pt.conscious && pt.block > 0.5) w.aware = (w.aware || 0) + dt;
  if (S.intubated) {
    if (!w.cough && pt.hyp < 1.3 && pt.block < 0.5) { w.cough = true; pt.stim = Math.max(pt.stim, 0.45); say('Coughing on the tube. Heart rate and pressure climb.'); }
    if (!w.eyes && pt.conscious && pt.block <= 0.5) { w.eyes = true; pt.roused = true; say('Eyes open.'); }
    return;
  }
  if (w.outAt == null) return;
  if (!S.maskOn && !S.lma) w.maskOff = (w.maskOff || 0) + dt;
  if (!w.floppy && pt.block > 0.15 && pt.Ce.succinylcholine < 0.1 && sim.t > w.outAt + 6) { w.floppy = true; say(`${he} is weak and floppy: see-saw breathing, the airway keeps closing. The block is still there.`, 'bad'); }
  const spasm = S.comp && S.comp.active;
  if (!S.endAt && !spasm && pt.conscious && pt.block < 0.15 && sim.t > w.outAt + 25 && sim.spo2 >= 93 && sim.t - S.lastBreathT < 12) { S.endAt = sim.t + 6; say('Breathing well on the mask, talking. Off to recovery.', 'good'); }
  if (!S.endAt && sim.t > w.outAt + 420) S.endAt = sim.t;
}
function wakeHint(H, T, apl) {
  const w = S.wake, pt = S.pt, wt = S.def.wt, r10 = n => Math.round(n / 10) * 10, m = S.def.sex === 'M', he = m ? 'he' : 'she', him = m ? 'him' : 'her', his = m ? 'his' : 'her', mac = (pt.macFrac || 0).toFixed(1);
  const lastRev = Math.max(w.revAt == null ? -1e9 : w.revAt, w.rev2 == null ? -1e9 : w.rev2), more = () => { const k = pt.tof >= 2 ? 2 : 4; return `sugammadex ${k} mg/kg: ${r10(k * wt)} mg.`; }, roc = pt.Ce.succinylcholine < 0.1, neo = pt.given.some(x => x.drug === 'neostigmine' && x.t >= w.pt0) && !pt.given.some(x => x.drug === 'sugammadex' && x.t >= w.pt0), slow = neo ? 1320 : 240;
  const M = (t, why, want, val) => H('machine', t, why, null, null, { want, val });
  const working = (why, p) => H(null, neo ? `Neostigmine is working. It takes 10 to 20 minutes. Ratio now ${Math.round(pt.tofRatio * 100)}%.` : 'Reversal is working. It takes a minute.', why, null, null, { id: 'reversing', fast: true, p });
  if (w.outAt != null && !S.intubated) {
    if (!S.maskOn && !S.lma) return H('patient', 'Mask on. 100% oxygen.', '', 'mask', 'head');
    if (pt.block > 0.15 && roc && sim.t - lastRev > 150) return H('drugs', `Still weak. Give ${more()}`, 'Support the airway while it works.');
    if ((!pt.conscious || pt.block > 0.15) && !S.jaw && !S.lma) return H('patient', 'Lift the jaw. Keep the airway open.', '', 'jaw', 'head');
    if (!pt.conscious && sim.t - S.lastBreathT > 12) return sim.apl < 12 ? M(`Machine: turn the ${apl('wakebag')} to 20.`, 'Not breathing: you have to give the breaths.', 'apl', 20) : H('patient', 'Squeeze the bag. Watch the chest and the CO2.', '', 'squeeze', 'head');
    return H(null, 'Watch the chest and the CO2 trace.', '', null, null, { idle: true });
  }
  if (sim.mode === 'bag' && pt.drive < 0.3) return M('Not breathing alone yet. Machine: switch back to Vent.', '', 'mode');
  if (!pt.given.some(x => x.drug === 'ondansetron' && x.t >= w.pt0)) return H('drugs', 'Ondansetron 4 mg for nausea.', 'Given near the end so it is still working in recovery.');
  if (w.revAt == null) {
    if (w.tofAt == null) return H('patient', 'Check the twitches before you reverse.', 'The count decides the drug and the dose.', 'tof');
    const n = w.tof.n, tw = `${n} twitch${n === 1 ? '' : 'es'}`; return n >= 2 ? H('drugs', `${tw}. Sugammadex 2 mg/kg: ${r10(2 * wt)} mg.`, 'Neostigmine with glycopyrrolate also works from 2 twitches, but takes 10 minutes or more.') : H('drugs', `${tw}: deep block. Sugammadex 4 mg/kg: ${r10(4 * wt)} mg.`, 'Neostigmine cannot reverse a block this deep. Dose sugammadex on actual weight.');
  }
  if (pt.block >= 0.5) return sim.t - lastRev > slow ? H('drugs', `Block is still there. Give ${more()}`, '') : working('Keep the agent on until the block lifts. Awake and paralysed is the thing to avoid.', clamp((1 - pt.block) / 0.5, 0, 1));
  if (sim.vapDial > 0) return M('Machine: sevoflurane off.', 'The block has lifted, so it is safe to let the agent go.', 'vapDial', 0);
  if (sim.o2Flow < 8) return M('Machine: oxygen (O2) up to 10 L/min.', 'High flow washes the agent out faster.', 'o2Flow', 10);
  if (sim.airFlow > 0.05) return M('Machine: air off. 100% oxygen.', '', 'airFlow', 0);
  if (!has('suctionMouth')) return H('patient', 'Suction the mouth.', 'What pools above the cuff falls onto the cords when the tube comes out.', 'suck', 'head');
  if (!(w.tof && w.tof.r >= 0.9 && w.tof.t >= w.revAt)) {
    if (pt.tofRatio >= 0.9) return H('patient', 'Check the twitches again. You need 90%.', 'Four twitches by eye can still hide a weak patient.', 'tof', null, { look: 'tof' });
    if (sim.t - lastRev > slow) return H('drugs', `Block is still there. Give ${more()}`, '');
    return working('Wait for the ratio before you let the patient wake.', clamp(pt.tofRatio / 0.9, 0, 1));
  }
  const macW = step => T('mac', step) ? 'Gas depth (MAC)' : 'MAC';
  if (sim.mode === 'vent') {
    if (sim.apl > 2) return M(`Machine: turn the ${apl('wakeopen')} to Open.`, `So ${he} can breathe out freely on the bag.`, 'apl', 0);
    if (w.mac0 == null) w.mac0 = Math.max(pt.macFrac, 0.5);
    if (pt.macFrac > (w.washed ? 0.5 : 0.4)) return H(null, `Gas is washing out. ${macW('wash')} ${mac}, wait for 0.4.`, 'Keep ventilating: the lungs are the only way out for the agent.', null, null, { id: 'washout', fast: true, p: clamp((w.mac0 - pt.macFrac) / (w.mac0 - 0.4), 0, 1) });
    w.washed = true;
    return M('Machine: flip the switch from Vent to Bag.', `So ${he} can breathe by ${m ? 'himself' : 'herself'}.`, 'mode');
  }
  if (sim.apl > 2) return M(`Machine: turn the ${apl('wakeopen')} to Open.`, `So ${he} can breathe out freely.`, 'apl', 0);
  if ((w.spN || 0) < 3) return H(null, 'Watch for regular breaths on the bag.', 'The bag moves and CO2 shows with each breath.', null, null, { fast: true, p: (w.spN || 0) / 3 });
  if (!pt.conscious) return H(null, `Breathing. Wait for the eyes to open. ${macW('eyes')} ${mac}.`, 'Between asleep and awake the cords are irritable. Hands off until the eyes open.', null, null, { id: 'eyesopen', fast: true });
  if (!has('commands')) return H('patient', `Ask ${him} to open ${his} eyes and squeeze.`, 'Following commands means awake enough to protect the airway.', 'cmd', 'head');
  if (S.cuff) return H('patient', 'Deflate the cuff.', '', 'cuffDn', 'head');
  return H('patient', 'Pull the tube.', '', 'pull', 'head');
}
function onBreath(vol) {
  if (sim.airway === 'none') return;
  S.lastBreathT = sim.t;
  if (sim.airway === 'mask' && S.pt.drive < 0.05 && !S.pt.conscious && vol > 0.2) { S.mvBreaths++; if (S.mvBreaths >= 2 && mark('mv') && !(S.rsi && sim.spo2 >= 93)) say('Chest rises and the capnograph shows CO2: you can ventilate this patient.', 'good'); }
  if (sim.airway === 'ett') S.tubeBreaths++;
  if (S.rsi && !S.quiet && sim.airway === 'mask' && has('d_propofol') && !S.pt.conscious && S.pt.drive < 0.05 && vol > 0.2 && !has('intubAttempt')) {   // squeezing the bag over a full stomach
    if (sim.spo2 < 93) S.rsiRescue = true; else { S.rsiBag = (S.rsiBag || 0) + 1; if (S.rsiBag === 1) say('Full stomach: every mask breath pushes gas into it. Hands off the bag unless the saturation falls.', 'bad'); if (S.rsiBag === 3 && mark('regurg')) say('Stomach contents well up into the mouth. Stop bagging and get the tube in.', 'bad'); } }
  if (S.wake && sim.mode === 'bag' && !sim.squeeze && S.pt.drive > 0.3) { S.wake.spN = (S.wake.spN || 0) + 1; S.wake.spT = sim.t; }
  if (sim.airway === 'mask' && vol > 0.2 && S.comp && S.comp.id === 'eso' && S.comp.endAt != null) S.comp.reox = true;
}
function tick(dt) {
  const pt = S.pt; if (S.endReady) return;   // the case is finished and waiting for the learner to ask for the grade
  if (S.autoBag) sim.squeeze = (sim.t % 5) < 1.2;
  if (S.laryng) stepLaryng(dt); if (S.steth) stepListen(); stepComp(dt); if (S.wake) stepWake(dt); applyAirway(); pt.step(dt, sim); sim.step(dt);
  const V = sim.pt.V, b = S.br; b.lo = Math.min(b.lo, V);
  if (!b.up && V > b.lo + 0.18) { b.up = true; b.pk = V; } else if (b.up) { if (V > b.pk) b.pk = V; if (V < b.pk - 0.13) { b.up = false; onBreath(b.pk - b.lo); b.lo = V; } }
  S.minSpo2 = Math.min(S.minSpo2, sim.spo2);
  if (!pt.conscious && mark('loc')) { S.locAt = sim.t; say('Eyes closed. Breathing slows.'); }
  if (pt.conscious && has('d_propofol') && !S.flags.drowsy && pt.Ce.propofol > 0.9) { S.flags.drowsy = true; say('Speech slurs. Eyelids are heavy.'); }
  if (S.flags.cuff1 && sim.t > S.flags.cuff1 + 4 && pt.conscious) { S.flags.cuff1 = 0; say('Cuff set to cycle every minute for induction.'); }
  if (S.maskOn && (sim.m.eto2 || 0) >= 85 && sim.t - S.lastBreathT < 15 && mark('preox')) { say('O2 out is above 85. The lungs are full of oxygen.', 'good'); if (S.mode === 'guided') realTime(); }
  if (pt.macFrac >= 0.5) mark('volatile');
  if (pt.fascT > 0 && pt.Ce.succinylcholine > 0.12 && !S.flags.fasc) { S.flags.fasc = true; say('Fasciculations ripple from the face down to the feet.'); }
  if (pt.block > 0.5 && pt.conscious && pt.hypAhead < 1 && !S.flags.awake) { S.flags.awake = true; pt.stim = Math.max(pt.stim, 0.9); say('Heart rate and pressure are climbing. The patient is paralysed but not asleep.', 'bad'); }
  if (pt.block > 0.5 && pt.conscious && pt.hypAhead < 1 && !S.wake) S.awakePar += dt;   // awake and unable to move before or during laryngoscopy
  if (S.rrSeen !== sim.rr) { if (S.rrSeen != null) S.rrT = sim.t; S.rrSeen = sim.rr; }
  if (S.mode === 'guided' && !S.quiet) { S.gAcc += dt; if (S.gAcc >= 0.25) { const d = S.gAcc; S.gAcc = 0; guideStep(d); } }
  if (S.intubated === 'ett' && sim.mode === 'vent' && mark('vent')) { S.incisionAt = sim.t + 150; say("Surgeon: 'Prepping now. Incision in about two minutes. Antibiotic in?'"); }
  if (S.incisionAt && sim.t >= S.incisionAt && !has('incision')) {
    // Guided: the surgeon does not cut until the antibiotic step has been on offer for a minute of the learner's own time.
    if (S.mode === 'guided' && !S.quiet && !has('d_cefazolin') && S.abxReal < 60 && (S.incWait = (S.incWait || 0) + dt / (S.speed || 1)) < 240) { if (!S.flags.abxAsk && S.g && S.g.id === 'abx') { S.flags.abxAsk = 1; say("Surgeon: 'Ready when you are. Is the antibiotic in?'"); } }
    else { mark('incision'); pt.surg = 0.4; S.endAt = sim.t + 100; S.snap.abxBeforeIncision = has('d_cefazolin'); say("Surgeon: 'Incision.'"); }
  }
  if (S.opts.fault && has('vent') && !S.fault && sim.t > S.ev.vent + 60) { const pool = FAULTS.filter(f => !['o2sensor', 'ett', 'crossover'].includes(f.id)); const f = pool[Math.floor(Math.random() * pool.length)]; f.apply(sim); S.fault = { f, t0: sim.t }; }
  if (S.fault && S.fault.fixedAt == null && sim.t > S.fault.t0 + 3 && S.fault.f.fixed(sim)) { S.fault.fixedAt = sim.t; say('Machine problem fixed: ' + S.fault.f.name.toLowerCase() + '.', 'good'); }
  if (S.busy && sim.t >= S.busy.t0 + S.busy.dur) { const done = S.busy.done; S.busy = null; $('busy').hidden = true; done(); refresh(); }
  if (S.mouthT > 0 && sim.t > S.mouthT) S.mouthT = -9;
  if (sim.arrested && !S.over) { say('Cardiac arrest from hypoxia.', 'bad'); if (live()) endReady(); else finish(); return; }
  const faultHold = S.fault && S.fault.fixedAt == null && sim.t < S.fault.t0 + 240; if (S.intubated && sim.mode === 'vent' && !(S.fault && sim.t >= S.fault.t0 && S.fault.fixedAt == null) && sim.m.etco2 != null) S.lastVent = { tv: sim.tv, peep: sim.peep, etco2: sim.m.etco2 };
  if (S.endAt && sim.t >= S.endAt && !faultHold && !S.over) { const long = S.opts.full && !S.wake && S.intubated === 'ett' && has('incision');
    // Guided: the case does not end (or move on to wake-up) while the guide still has a step for the learner; after that it waits for "See your grade".
    if (live() && !(S.g && S.g.idle) && (S.endWait += dt / (S.speed || 1)) < 150) return;
    if (long && sim.mode === 'vent' && !(S.fault && S.fault.fixedAt == null)) toWake(); else { if (long) S.log.push({ t: sim.t, text: 'Wake-up skipped: the patient was not settled on the ventilator at the end of surgery.' }); if (live()) endReady(); else finish(); } }
}
// A guided case played by a person (not a script): it ends with a "See your grade" button instead of the debrief arriving unannounced.
const live = () => S.mode === 'guided' && !S.fromScript && !S.quiet;
function endReady() { if (S.endReady || S.over) return; S.endReady = true; realTime(); sim.squeeze = false; S.autoBag = false; closeMore(); $('endTxt').textContent = sim.arrested ? 'Cardiac arrest.' : S.drill ? 'Drill complete.' : 'Case complete.'; $('endSub').textContent = sim.arrested ? 'The case is over.' : S.drill ? 'That part is done.' : S.wake ? 'The patient is awake and breathing.' : 'Asleep, stable, surgery under way.'; $('endCard').hidden = false; }

// ---------------------------------------------------------------- actions
function busy(label, dur, done) { S.busy = { label, t0: sim.t, dur, done }; $('busyTxt').textContent = label; $('busy').hidden = false; }
function sensor(k, msg) { if (S.mon[k]) return; S.mon[k] = true; ui.flash = k; sfx.snap(); if (k === 'cuff') S.pt.nibp.on = true; const all = S.mon.probe && S.mon.ecg && S.mon.cuff; if (all && mark('monitors')) say('All three monitors on.', 'good'); else say(msg); }
// ---- laryngoscopy. It runs on the case clock, so the patient is not breathing while you work.
function startLaryng(auto) {
  const pt = S.pt; if (S.intubated || S.laryng) return;
  if (!S.kit.scope) return say('Your laryngoscope is still on the airway cart.', 'bad'); if (!S.kit.tube) return say('No tube is ready. Prepare one at the airway cart.', 'bad');
  if (pt.conscious) { S.failed++; mark('intubAttempt'); return say('The patient is awake, gags and pushes your hand away.', 'bad'); }
  S.attempts++; mark('intubAttempt'); S.snap.tofAtAttempt = S.snap.tofAtAttempt == null ? pt.tof : S.snap.tofAtAttempt; S.maskOn = false; S.lma = false; S.jaw = false; pt.stim = 1; sim.squeeze = false; S.autoBag = false;
  const c = S.comp, eso = !!(c && c.id === 'eso' && c.t0 == null), poor = !!(S.def.ramp && !S.ramped);
  S.laryng = { t0: sim.t, auto: !!auto, phase: 'in', lift: 0, view: 0, max: poor ? 0.3 : eso ? 0.56 : 1, eso, poor, passT: null, res: null };
  if (!auto) realTime();
}
function realTime() { if (!S || S.fromScript || S.mode === 'demo') return; S.speed = 1; document.querySelectorAll('#speed button').forEach(b => b.classList.toggle('on', b.dataset.s === '1')); }
function stepLaryng(dt) {
  const L = S.laryng, t = sim.t - L.t0;
  if (L.phase === 'in' && t >= 2.2) L.phase = 'view';
  if (L.phase === 'view') { if (L.auto) L.lift = Math.min(1, L.lift + dt / 7); L.view = Math.min(L.max, L.lift * 1.12); if (L.auto && (L.lift >= 1 || (L.view >= 0.85 && t > 8))) passTube(); }
  if (L.phase === 'tube' && sim.t >= L.passT + 3) seatTube();
  if (L.phase === 'out' && sim.t >= L.outT + 1.2) S.laryng = null;
}
function passTube() {
  const L = S.laryng, pt = S.pt; if (!L || L.phase !== 'view') return;
  if (pt.tof > 1) return endLaryng('The cords are moving and the patient coughs on the blade. Scope out, mask ventilate.');
  if (L.poor) return endLaryng('Only the tip of the epiglottis. The tube will not pass. Mask, then fix the position.');
  if (!L.eso && L.view < 0.72) { if (!L.auto) say('You cannot see the cords yet. Lift more.'); return; }
  L.phase = 'tube'; L.passT = sim.t; L.res = L.eso ? 'eso' : 'ett'; sfx.slide();
}
function seatTube() {
  const L = S.laryng, c = S.comp; S.sq0 = S.sq; S.ventT = 0; S.cuff = false; S.tubeBreaths = 0; S.heard = {}; S.pview = 'head';
  if (L.res === 'eso') { c.t0 = sim.t; c.active = true; S.intubated = 'eso'; mark('esoIntub'); say('Tube in by feel, 22 cm at the teeth. Circuit on.'); }
  else { S.intubated = 'ett'; mark('intub'); say('Tube through the cords, 22 cm at the teeth. Circuit on.', 'good'); }
  L.phase = 'out'; L.outT = sim.t;
}
function endLaryng(msg, cls = 'bad') { const L = S.laryng; if (!L || L.phase === 'out') return; S.failed++; S.failT = sim.t; L.res = null; L.phase = 'out'; L.outT = sim.t; say(msg, cls); }
// ---- listening over the chest and stomach. One breath is given with the bag while the stethoscope is on the spot.
function stepListen() {
  const st = S.steth, t = sim.t - st.t0; if (sim.mode === 'bag') sim.squeeze = t > 0.5 && t < 1.7;
  if (!st.snd && t > 0.55) { st.snd = true; const eso = S.intubated === 'eso'; if (st.spot === 'stomach') { if (eso) sfx.gurgle(); } else if (!eso) sfx.breath(); }
  st.pk = Math.max(st.pk == null ? -9 : st.pk, sim.pt.V); if (st.v0 == null) st.v0 = sim.pt.V;
  if (t < 3) return; S.steth = null; sim.squeeze = false; if (sim.mode === 'bag' && S.intubated !== 'eso' && st.pk - st.v0 < 0.1) { say(sim.apl < 8 ? 'No breath went in: the APL valve is open, so the bag has no pressure. Close it to 20.' : 'No breath went in. Check the bag and the oxygen flow.', 'bad'); return; }
  const eso = S.intubated === 'eso', chest = st.spot !== 'stomach', side = st.spot === 'chestL' ? 'Left' : 'Right';
  S.heard[st.spot] = true;
  if (eso) { say(chest ? `${side} chest: no breath sounds. Flat capnograph.` : 'Stomach: gurgling with the breath.', 'bad'); if (!chest || (S.heard.chestL && S.heard.chestR)) { if (mark('esoSeen')) say('No CO2, no breath sounds, gurgling over the stomach. The tube is in the esophagus.', 'bad'); } return; }
  say(chest ? `${side} chest: clear air entry.` : 'Stomach: quiet.', 'good');
  if (S.heard.chestL && S.heard.chestR && S.heard.stomach && S.tubeBreaths >= 2 && mark('confirm')) say('CO2 on every breath, both lungs, quiet stomach. The tube is in the trachea.', 'good');
}
const A = {
  chart() { mark('chart'); for (const k of FACTS) S.facts[k[0]] = true; },
  fact(k) { S.facts[k] = true; if (FACTS.every(x => S.facts[x[0]]) && mark('chart')) say('Chart read: weight, allergies, airway.', 'good'); },
  id() { mark('id'); speak(`“${S.def.name}. ${S.def.dob}.”`); say('Name and date of birth match the band.', 'good'); },
  allergy() { const d = S.def; mark('allergy'); speak(`“${/^No known/.test(d.allergies) ? 'No allergies' : 'I’m allergic to ' + d.allergies.toLowerCase().replace(/\s*\(.*\)/, '')}. ${/append/i.test(d.proc) ? 'They say it’s my appendix' : 'It’s my gallbladder today'}. ${d.npo.replace(/^Solids (\d+) h ago, water (\d+) h ago$/, 'I ate $1 hours ago and had water $2 hours ago').replace(/^Full meal (\d+) h ago, has vomited twice since$/, 'I had a full meal $1 hours ago and I’ve been sick twice since')}.”`); },
  airwayExam() { mark('airwayExam'); S.mouthT = sim.t + 3; speak('“Open wide and stick out your tongue.”', true); say(S.def.airway.replace(/^(.)/, c => c.toUpperCase()) + '.'); },
  iv() { mark('iv'); say('IV flushes easily. No swelling, no pain.', 'good'); },
  position() { mark('position'); S.ramped = true; say(S.def.ramp ? 'Ramped: ear level with the sternal notch.' : 'Head on the pillow, sniffing position.', 'good'); },
  probe() { sensor('probe', 'Pulse oximeter on the finger.'); }, ecg() { sensor('ecg', 'ECG leads on.'); }, cuffOn() { sensor('cuff', 'Blood pressure cuff on. First reading is cycling.'); },
  monitors() { if (has('monitors')) return; for (const k of ['probe', 'ecg', 'cuff']) S.mon[k] = true; S.pt.nibp.on = true; mark('monitors'); say('Monitors on. First blood pressure is cycling.'); },
  nibp() { if (!S.mon.cuff) return say('The cuff is not on yet.'); S.pt.cycleNibp(); say('Cuff inflating…'); },
  mask() { if (S.intubated) return; if (S.lma) return say('Take the supraglottic airway out first.'); S.maskOn = !S.maskOn; if (S.maskOn) { mark('mask'); S.snap.o2AtMask = sim.o2Flow; if (sim.o2Flow < 5) say('Mask on, but the bag is barely filling. Check the oxygen flow.', 'bad'); else { if (S.pt.conscious) speak('“Normal, deep breaths.”', true); say('Mask on with a tight seal.'); } } else say(S.mode !== 'guided' || S.laryng ? 'Mask off.' : !has('d_propofol') ? (has('preox') ? 'Mask off. The oxygen you stored starts to leak away.' : 'Mask off. Pre-oxygenation has stopped.') : S.pt.conscious ? 'Mask off.' : 'Mask off. No oxygen is reaching the lungs.', S.mode === 'guided' && !S.laryng ? 'bad' : ''); },
  jaw() { S.jaw = !S.jaw; say(S.jaw ? 'Jaw lifted forward, two-hand seal.' : 'Jaw released.'); },
  opa() { if (S.pt.conscious) return say('The patient is awake and gags on it. Take it out.', 'bad'); S.opa = true; mark('opa'); say('Oral airway in. Tongue is off the back of the throat.'); },
  loc() { const pt = S.pt; if (pt.conscious) { if (pt.Ce.propofol > 0.2) say('Drowsy, but the eyes open to voice.'); else speak('“I’m still awake.”'); } else { mark('locCheck'); say('No response, no lash reflex. ' + (pt.drive > 0.05 ? 'Breathing is shallow.' : 'Not breathing.')); } },
  tape() { if (S.pt.conscious) return say('Not while the patient is awake.'); mark('tape'); say('Eyes taped closed.'); },
  tof() { const pt = S.pt; if (!has('monitors')) return say('Put the monitors on first.'); if (pt.conscious && pt.block < 0.3 && !S.wake) return say('Train-of-four hurts when you are awake. Wait until they are asleep.'); S.nerve = true; S.tofSeen = { n: pt.tof, t: sim.t, r: S.wake && pt.tof === 4 ? pt.tofRatio : null }; if (S.wake) { if (S.wake.tofAt == null) S.wake.tofAt = sim.t; S.wake.tof = S.tofSeen; } ui.twitch = { n: pt.tof, at: performance.now() }; if (room) room.twitch(pt.tof); sfx.twitch(pt.tof); if (pt.tof === 0) mark('tof0'); say(`Train-of-four: ${pt.tof} of 4 twitches.` + (S.wake ? (pt.tof === 4 ? ` Ratio ${pt.tofRatio.toFixed(2)}.` : '') : pt.tof === 0 ? ' Fully relaxed.' : ''), S.wake ? (pt.tofRatio >= 0.9 ? 'good' : '') : pt.tof === 0 ? 'good' : ''); },
  intubate() { startLaryng(true); },
  scopeIn() { startLaryng(false); },
  pass() { passTube(); },
  stopScope() { endLaryng('Scope out. Mask back on and ventilate.', ''); },
  cuff() { if (!S.intubated) return; S.cuff = true; mark('cuff'); sfx.air(); say('Cuff up until the leak stops.'); },
  listen(spot) { if (!S.intubated || S.steth) return; if (sim.mode !== 'bag' && S.tubeBreaths < 1) return say('Give a breath first.'); S.steth = { spot, t0: sim.t }; },
  confirm() { if (!S.intubated) return; const tried = S.tubeBreaths >= 2 || S.sq - S.sq0 >= 2 || S.ventT > 10; if (!tried) return say('Give a couple of breaths first, then look for CO2 and listen.');
    if (S.intubated === 'eso') { mark('esoSeen'); return say('No CO2, no breath sounds, gurgling over the stomach. The tube is in the esophagus.', 'bad'); }
    if (S.tubeBreaths < 2) return say('Give a couple of breaths first, then look for CO2 and listen.'); S.heard = { chestL: true, chestR: true, stomach: true }; mark('confirm'); say('CO2 on every breath, both lungs, quiet stomach. The tube is in the trachea.', 'good'); },
  secure() { if (!S.intubated) return; mark('secure'); S.secured = true; say('Tube taped at 22 cm.'); },
  suctionMouth() { if (!S.wake || !S.intubated) return; mark('suctionMouth'); sfx.suction(true); busy('Suctioning the mouth…', 4, () => { sfx.suction(false); say('Mouth and throat are clear.', 'good'); }); },
  commands() { if (!S.wake) return; const pt = S.pt, m = S.def.sex === 'M'; speak('“Open your eyes. Squeeze my hand.”', true);
    if (!pt.conscious) say('No response.'); else if (pt.block > 0.5) say('Eyes wide, no movement: awake and paralysed.', 'bad'); else { mark('commands'); say(pt.block < 0.1 ? `Eyes open. A firm squeeze, and ${m ? 'he' : 'she'} lets go when asked.` : 'Eyes open. The squeeze is weak.', pt.block < 0.1 ? 'good' : ''); } },
  deflate() { if (!S.wake || !S.intubated || !S.cuff) return; S.cuff = false; mark('deflate'); sfx.air(); say('Cuff down.'); },
  extubate() { if (!S.intubated) return; if (S.wake) return pullTube(); const was = S.intubated; S.intubated = null; S.cuff = false; S.secured = false; S.heard = {}; S.steth = null; S.maskOn = true; sim.mode = 'bag';
    if (was === 'eso') { const c = S.comp; c.active = false; c.endAt = sim.t; mark('esoOut'); say('Tube out. Mask on, 100% oxygen. Ventilate before you try again.', 'good'); }
    else { S.flags.pulledGood = true; say('You removed a tube that was in the trachea. Mask back on.', 'bad'); } },
  cricoid() { if (S.intubated) return; if (mark('cricoid')) { speak('“Cricoid pressure on, please.”', true); say('An assistant presses on the cricoid ring and holds it until you say the tube is in.'); } },
  help() { if (mark('help')) { speak('“I need help in here, now.”', true); say('Help is coming with the difficult airway cart.'); } },
  larson() { if (S.intubated) return; if (S.pt.conscious) return say('The patient is awake. Not now.'); if (!S.maskOn) return say('Put the mask on first.'); S.jaw = true; mark('larson'); const ok = sim.apl >= 10 && sim.o2Flow >= 6;
    say(ok ? 'Firm pressure behind both ear lobes, jaw forward, steady pressure on the bag.' : sim.apl < 10 ? 'The APL valve is open, so the bag holds no pressure. Close it to 20–30.' : 'Oxygen flow is too low to keep the bag full.', ok ? '' : 'bad'); },
  lma() { if (S.intubated) return; if (S.pt.conscious) return say('The patient is awake and gags. Not yet.', 'bad'); if (S.lma) { S.lma = false; S.maskOn = true; return say('Supraglottic airway out. Mask back on.'); }
    S.lma = true; S.maskOn = false; mark('lma'); const c = S.comp; say(c && c.active && c.id === 'spasm' ? 'It seats well, but the cords are shut beneath it. Still no air.' : 'Supraglottic airway seated, cuff up, circuit on. Squeeze the bag.'); },
  suction() { mark('suction'); S.kit.suction = true; say('Suction is strong. Yankauer at the head of the bed.', 'good'); },
  scope() { mark('scope'); S.kit.scope = true; S.dim = false; say('Light is bright, blade locked. Scope at the head of the bed.', 'good'); },
  tube(size) { S.tubeSize = size; S.kit.tube = size; mark('tubeReady'); say(`Size ${size} tube ready: cuff tested, stylet in.`, 'good'); },
  give(drug, amount) {
    const d = DRUGS[drug], rg = range(drug); if (!(amount > 0)) return;
    if (S.mode === 'guided' && !S.quiet) {   // Guided stops the mistakes that end a first case before it starts; Test mode lets them happen
      const sleep = drug === 'propofol', nmb = drug === 'rocuronium' || drug === 'succinylcholine', sed = drug === 'midazolam' || drug === 'fentanyl' || drug === 'lidocaine';
      const no = !has('monitors') && (sleep || nmb || sed) || !has('preox') && !has('d_propofol') && (sleep || nmb) ? 'Not yet. Monitors and oxygen first.' : nmb && !has('d_propofol') ? 'Not yet. Propofol first.' : drug !== 'sugammadex' && amount > rg.hi * 3 ? overText(amount, rg) : '';
      if (no) { ui.drugNote = { k: drug, text: no }; sfx.bad(); return say(no, 'bad'); }
    }
    if (amount > rg.hi * 2) S.bigDose.push({ drug, amount });
    if (mark('d_' + drug)) S.snap['first_' + drug] = { amount, eto2: sim.m.eto2 || sim.lung.o2 * 100, monitors: has('monitors'), mv: has('mv'), loc: has('locCheck'), mask: S.maskOn };
    if (S.wake && (drug === 'sugammadex' || drug === 'neostigmine')) { const w = S.wake; if (w.revAt == null) { w.revAt = sim.t; w.nRev = S.pt.tof; } else w.rev2 = sim.t; }
    const light = drug === 'propofol' && amount <= topUp() * 2 && (lightNow() || S.pt.conscious && S.pt.block > 0.3 && !S.wake && sim.t - S.ev.d_propofol > 120); S.pt.give(drug, amount); if (light) S.pt.given[S.pt.given.length - 1].light = true;   // a top-up for a fading first dose is not part of the induction dose
    if (drug === 'propofol' && S.rsi) realTime(); sfx.push(); say(`${d.name} ${amount} ${d.unit} given (${r1(amount / d.conc)} mL).`);
    if (drug === 'propofol' && S.mon.cuff && S.pt.nibp.interval > 60) { S.pt.nibp.interval = 60; S.flags.cuff1 = sim.t; }
  },
};
// Taking the tube out at the end of the case. What happens next depends on the state the patient was in.
function pullTube() {
  const w = S.wake, pt = S.pt, m = S.def.sex === 'M', stage2 = !pt.conscious && pt.hyp < 1.9 && pt.block < 0.6;
  w.snap = { conscious: pt.conscious, commands: has('commands'), stage2, ratio: pt.tofRatio, block: pt.block, tofOK: !!(w.tof && w.revAt != null && w.tof.t >= w.revAt && w.tof.r >= 0.9), spont: sim.mode === 'bag' && (w.spN || 0) >= 3 && sim.t - (w.spT || -99) < 15,
    suction: has('suctionMouth'), cuffDown: !S.cuff, vap: sim.vapDial, o2: sim.o2Flow, fio2: sim.m.fio2 || 0, mac: pt.macFrac };
  w.outAt = sim.t; w.outPt = pt.t; S.intubated = null; S.cuff = false; S.secured = false; S.heard = {}; S.steth = null; S.maskOn = true; S.jaw = false; sim.mode = 'bag'; sim.apl = Math.min(sim.apl, 5); mark('extub'); sfx.air();
  if (!w.snap.cuffDown) say('The cuff was still up as it came through the cords.', 'bad');
  if (stage2) { if (S.comp && S.comp.t0 != null) S.compDone = { comp: S.comp, items: score().items.filter(i => /^(Laryngospasm|Difficult mask ventilation|Esophageal intubation):/.test(i.label)) }; for (const k of ['help', 'cpap', 'larson', 'spasm']) delete S.ev[k]; S.comp = { id: 'spasm', t0: sim.t, ptT0: pt.t, active: true, endAt: null, wake: true }; mark('spasm'); realTime(); say('Tube out. A crow, then silence: the cords have clamped shut. No air is moving.', 'bad'); }
  else if (!pt.conscious) say(`Tube out, but ${m ? 'he' : 'she'} is still deep: no reflexes, barely breathing. Hold the airway open.`, 'bad');
  else say(pt.block > 0.15 ? 'Tube out. Mask on.' : `Tube out. ${m ? 'He' : 'She'} coughs, then takes a deep breath. Mask on.`, pt.block > 0.15 ? '' : 'good');
  setPview('head');
}
const overText = (amount, rg) => amount >= rg.hi * 5 ? 'That is ten times the dose. Check the decimal.' : 'That is far above the usual dose. Check the number.';
const DURING_SCOPE = { pass: 1, stopScope: 1, help: 1 };
function act(name, ...args) { if (!S || S.over || S.busy || S.endReady) return; if (S.laryng && !DURING_SCOPE[name]) return; if (S.steth && name !== 'help') return; A[name](...args); refresh(); }

// ---------------------------------------------------------------- stations
// Chart and drugs are documents, so they open as a sheet. The patient and the airway cart are worked on directly in the room.
const STN = { chart: 'Chart', patient: 'Patient', drugs: 'Drug cart', airway: 'Airway cart', machine: 'Anesthesia machine' }, SHEET = { chart: 1, drugs: 1 };
function openStation(id) {
  ui.glowRow = null;   // scroll to the glowing drug again each time the cart opens
  if (!S || S.laryng) return; closeMore(); if (S.hold && id !== 'airway') putBack();
  if (id === 'machine') { ui.back = S.station === 'patient' || has('mask') ? 'patient' : null; ui.machDid = false; closePanel(); S.station = 'machine'; if (room) room.flyTo('machine'); return openMachine(); }
  if (S.station === id && !SHEET[id]) { S.station = null; closePanel(); if (room) room.flyTo(null); return; }      // tapping the station you are at steps back to the room
  closeMachine(); S.station = id; const sheet = !!SHEET[id]; $('panel').hidden = !sheet; document.body.classList.toggle('panel-open', sheet); $('panelTitle').textContent = STN[id];
  if (id === 'patient') S.pview = has('monitors') ? 'head' : 'patient';
  if (room) room.flyTo(id === 'patient' ? S.pview : id); if (id === 'chart' && S.mode !== 'guided') mark('chart'); renderPanel(); renderTray();
}
function closePanel() { if (S && SHEET[S.station]) S.station = null; $('panel').hidden = true; document.body.classList.remove('panel-open'); }
function leave() { closeMore(); if (S) { if (S.hold) putBack(); S.station = null; } closePanel(); if (room) room.flyTo(null); renderTray(); }
function openMachine() { const f = $('machineFrame'); if (!f.src) f.src = 'machine.html?embed=1'; $('machineWrap').hidden = false; document.body.classList.add('at-machine'); mark('machineOpen'); }
function closeMachine() { $('machineWrap').hidden = true; document.body.classList.remove('at-machine'); $('fixList').hidden = true; if (S && S.station === 'machine') S.station = null; }
function setPview(v, byUser) { if (!S || S.pview === v) return; S.pview = v; if (byUser) ui.userView = performance.now(); if (room && S.station === 'patient') room.flyTo(v, 0.7); renderTray(); }

// The drug the guide is asking for, read from its line (the first one named).
function drugOf(h) { if (!h || h.st !== 'drugs') return null; const t = h.t.toLowerCase(), nm = k => DRUGS[k].name.toLowerCase().split(' ')[0]; return Object.keys(DRUGS).filter(k => t.includes(nm(k))).sort((x, y) => t.indexOf(nm(x)) - t.indexOf(nm(y)))[0] || null; }
function renderPanel() {
  if (!S || !SHEET[S.station]) return; const body = $('panelBody'), d = S.def, pt = S.pt, id = S.station; const keep = body.scrollTop; body.innerHTML = '';
  if (id === 'chart') {
    const flag = /^No known/.test(d.allergies) ? '' : ' class="flag"', guided = S.mode === 'guided';
    // Guided: the three facts that drive the case are tapped to show they were read.
    const fact = (k, html) => guided ? `<button type="button" class="fact${S.facts[k] ? ' seen' : ''}" data-f="${k}">${html}</button>` : html;
    body.appendChild(el('dl', 'kv', `<dt>Name</dt><dd>${d.name}</dd><dt>Born</dt><dd>${d.dob} (${d.age})</dd><dt>Sex</dt><dd>${d.sex === 'M' ? 'Male' : 'Female'}</dd><dt>Weight</dt><dd>${fact('wt', `<b>${d.wt} kg</b>`)}</dd><dt>Height</dt><dd>${d.ht} cm (${Math.floor(d.ht / 2.54 / 12)}'${Math.round(d.ht / 2.54 % 12)}")</dd><dt>Procedure</dt><dd>${d.proc}</dd><dt>ASA class</dt><dd>${d.asa}</dd><dt>Allergies</dt><dd${flag}>${fact('allergy', d.allergies)}</dd><dt>Fasting</dt><dd>${d.npo}</dd><dt>History</dt><dd>${d.hx.join('<br>')}</dd><dt>Medications</dt><dd>${d.meds}</dd><dt>Airway</dt><dd>${fact('airway', d.airway)}</dd><dt>Labs</dt><dd>${d.labs}</dd><dt>Baseline</dt><dd>BP ${Math.round(d.map + 30)}/${Math.round(d.map - 15)}, HR ${d.hr}, SpO2 97% on room air</dd>`));
    body.querySelectorAll('.fact').forEach(b => { b.onclick = () => act('fact', b.dataset.f); });
    body.appendChild(el('h3', '', 'Work it out'));
    const c = el('div', 'calc', `Ideal body weight <input id="ibwIn" inputmode="decimal" value="${S.ibwGuess || ''}"> kg <button id="ibwGo">Check</button><span id="ibwOut"></span>`); body.appendChild(c);
    c.querySelector('#ibwGo').onclick = () => { const v = parseFloat(c.querySelector('#ibwIn').value); if (!(v > 0)) return; S.ibwGuess = v; const ok = Math.abs(v - pt.ibw) <= 2; c.querySelector('#ibwOut').textContent = S.mode === 'exam' ? 'Noted.' : ok ? `Correct (${r1(pt.ibw)} kg).` : 'Not quite. Check the formula below.'; };
    if (S.mode !== 'exam') body.appendChild(el('div', 'note', `${d.sex === 'M' ? '50' : '45.5'} kg + 2.3 kg for every inch over 5 feet. Tidal volume is 6–8 mL per kg of <b>ideal</b> weight.` + (pt.obese ? ' In obesity, dose induction drugs to lean or ideal weight; succinylcholine to actual weight.' : '') + (elderly(d) ? ' Older patients need smaller doses and drop their pressure more.' : '')));
  }
  if (id === 'drugs') {
    const guided = S.mode === 'guided', pin = guided ? drugOf(hint()) : null, rd = x => x >= 10 ? Math.round(x) : r1(x); ui.pinned = pin;
    body.appendChild(el('div', 'note', `<b>${d.wt} kg</b> · ${d.ht} cm · ${d.age} y. Type the dose, then Push. The syringe shows the volume.`));
    const row = k => {
      const dr = DRUGS[k], rg = range(k), n = pt.given.filter(x => x.drug === k).reduce((a, x) => a + x.amount, 0), size = [1, 3, 5, 10, 20].find(v => v >= rg.hi / dr.conc * 1.05) || 20;
      // this patient's own range in the units the box takes, so nobody has to multiply
      const span = rd(rg.lo) + (rg.lo === rg.hi ? '' : ' to ' + rd(rg.hi)) + ' ' + dr.unit, usual = !guided ? '' : rg.perKg ? `Usual ${Math.round(rg.w) === d.wt ? 'for ' + d.wt + ' kg' : 'at ' + Math.round(rg.w) + ' kg dosing weight'}: ${span}` : `Usual: ${span}`;
      const c = el('div', 'drug', `<i style="background:${dr.label}"></i><div><b>${dr.name}</b><small>${dr.conc} ${dr.unit}/mL${n ? ' · given ' + n + ' ' + dr.unit : ''}</small></div><div class="dose"><input inputmode="decimal" aria-label="${dr.name} dose"> ${dr.unit} <button>Push</button></div><div class="syr"><span class="tip"></span><div class="barrel"><div class="fluid" style="background:${dr.label}99"></div></div><span class="rod"></span><span class="cap"></span></div><div class="ml"></div>`);
      c.dataset.d = k;
      const inp = c.querySelector('input'), ml = c.querySelector('.ml'), fluid = c.querySelector('.fluid'), rod = c.querySelector('.rod'), go = c.querySelector('button'), note = ui.drugNote && ui.drugNote.k === k ? ui.drugNote.text : '';
      ml.textContent = note || usual; ml.className = 'ml' + (note ? ' warn' : '');
      const show = f => { fluid.style.width = clamp(f, 0, 1) * 100 + '%'; rod.style.left = `calc(14px + (100% - 44px) * ${clamp(f, 0, 1)})`; };
      inp.oninput = () => { ui.drugNote = null; const v = parseFloat(inp.value); if (!(v > 0)) { ml.textContent = usual; ml.className = 'ml'; c.classList.remove('live'); return; } const vol = v / dr.conc, big = v > rg.hi * 2, stop = guided && v > rg.hi * 3; c.classList.add('live'); show(vol / size); ml.className = 'ml' + (big ? ' warn' : ''); ml.textContent = stop ? overText(v, rg) : big ? `${r1(vol)} mL in a ${size} mL syringe. Far above the usual dose. Check for a decimal error.` : usual ? `${r1(vol)} mL · ${usual}` : `${r1(vol)} mL in a ${size} mL syringe`; };
      go.onclick = () => { const v = parseFloat(inp.value); if (!(v > 0) || go.disabled) return; go.disabled = true; show(0); const my = token; setTimeout(() => { if (token === my) act('give', k, v); }, 320); };
      inp.onkeydown = e => { if (e.key === 'Enter') go.click(); };
      return c;
    };
    // Guided: the drug the guide wants sits at the top, always in the same place; the rest of the cart folds away under "All drugs".
    let box = body;
    if (pin) { body.appendChild(row(pin)); const all = el('details', 'alldrugs'); all.open = !!ui.allDrugs; all.appendChild(el('summary', '', 'All drugs')); all.ontoggle = () => { ui.allDrugs = all.open; }; body.appendChild(all); box = all; }
    GROUPS.forEach(([g, list]) => { const ks = list.filter(k => k !== pin); if (!ks.length) return; box.appendChild(el('h3', '', g)); ks.forEach(k => box.appendChild(row(k))); });
  }
  body.scrollTop = keep;
}
function refresh() { renderPanel(); renderTray(); }

// ---------------------------------------------------------------- in your hands: the strip above the station bar
const tbtn = (label, cls, fn) => { const b = el('button', cls || '', label); b.onclick = fn; return b; };
function closeMore() { const m = $('more'); if (m) m.remove(); }
function openMore() {
  if ($('more')) return closeMore(); const m = el('div'); m.id = 'more'; const pt = S.pt, add = (label, name, show = true) => { if (show) { const b = tbtn(label, '', () => { closeMore(); act(name); }); b.dataset.a = name; m.appendChild(b); } };
  m.appendChild(el('h4', '', 'Rescue')); add('Call for help', 'help', !has('help')); add('Ask for cricoid pressure', 'cricoid', !!S.rsi && !S.intubated && !has('cricoid')); add('Jaw thrust behind the ears, steady pressure on the bag', 'larson', !S.intubated); add(S.lma ? 'Remove the supraglottic airway' : 'Insert a supraglottic airway', 'lma', !S.intubated); add('Take the tube out', 'extubate', !!S.intubated);
  m.appendChild(el('h4', '', 'Blood pressure cuff')); const seg = el('div', 'seg'); [[60, '1 min'], [150, '2.5 min'], [300, '5 min']].forEach(([sec, l]) => { const b = tbtn(l, pt.nibp.interval === sec ? 'on' : '', () => { pt.nibp.interval = sec; mark('nibpFast'); closeMore(); say(`Cuff set to cycle every ${l}.`); }); seg.appendChild(b); }); m.appendChild(seg);
  document.body.appendChild(m);
}
// One glow at a time: the control the guide wants touched next.
const glowing = new Set();
function glow(h, atM) {
  const want = new Set(), q = s => document.querySelector(s), add = n => { if (n) want.add(n); }, L = S.laryng;
  if (h && tourI < 0 && !S.over && !S.endReady) {
    if (atM) { if (h.st !== 'machine') add($('machineClose')); }
    else if (S.hold) add(q('#tray button.act, #tray button.hold'));
    else if (h.st && h.st !== S.station) { add(q(`#dock button[data-st="${h.st}"]`)); add(labels[h.st]); }
    else if (S.station === 'chart') { const n = h.spot && q(`#panelBody .fact[data-f="${h.spot.replace('fact-', '')}"]`); add(n); if (n && ui.glowRow !== h.spot) { ui.glowRow = h.spot; const pb = $('panelBody'); pb.scrollTop += n.getBoundingClientRect().top - pb.getBoundingClientRect().top - (pb.clientHeight - n.offsetHeight) / 2; } }
    else if (S.station === 'drugs') { const k = drugOf(h), row = k && q(`#panelBody .drug[data-d="${k}"]`);
      // Push glows only for a dose that will be accepted without a penalty; otherwise (far over, or a first dose far under the range) the box keeps the glow
      if (row) { const inp = row.querySelector('input'), v = parseFloat(inp.value); add(v > 0 && v <= range(k).hi * 2 && (!/^Give /.test(h.t) || v >= range(k).lo * 0.5) ? row.querySelector('button') : inp); if (ui.glowRow !== k + ui.hintKey && document.activeElement.tagName !== 'INPUT') { ui.glowRow = k + ui.hintKey; $('panelBody').scrollTop = 0; } } }
    else if (S.station === 'patient') { const b = h.spot && q(`#tray [data-k="${h.spot}"]`); if (b) add(b); else if (!q('.spot.next') && h.v && h.v !== S.pview) add(q('#tray [data-k="view"]')); }
    // a wait worth skipping: 4× is the one thing to tap (it is behind the machine while you are there)
    if (h.fast && S.speed < 4 && !atM && !want.size) add(q('#speed button[data-s="4"]'));
  }
  if (L && !L.auto && L.phase === 'view' && S.mode === 'guided') { if (S.pt.tof > 1 && L.lift > 0.3 || L.poor && L.lift >= 0.98) add($('stopBtn')); else if (L.view >= 0.72 || (L.eso && L.lift >= 0.98)) add($('passBtn')); }
  for (const n of glowing) if (!want.has(n)) { n.classList.remove('glow'); glowing.delete(n); }
  for (const n of want) if (!glowing.has(n)) { n.classList.add('glow'); glowing.add(n); }
}
function renderTray() {
  const t = $('tray'); if (!S || S.over) { t.innerHTML = ''; return; }
  const sig = [S.station, S.hold && S.hold.id + S.hold.step, S.maskOn, S.lma, S.intubated, sim.mode, S.mon.cuff, has('monitors'), has('d_propofol'), S.pview, S.kit.scope, S.kit.suction, S.kit.tube, S.pt.conscious, has('help'), !!S.steth, S.pt.drive < 0.3, ui.btn ? ui.btn[0] : ''].join('|'); if (sig === ui.traySig) return; ui.traySig = sig; t.innerHTML = '';
  const st = S.station, kit = () => { const k = S.kit, it = (ok, l) => ok ? `<b>${l} ✓</b>` : `<s>${l}</s>`; return el('div', 'kit', it(k.suction, 'Suction') + it(k.scope, 'Laryngoscope') + it(k.tube, k.tube ? 'Tube ' + k.tube : 'Tube')); };
  if (st === 'airway') {
    const h = S.hold;
    if (!h) { t.appendChild(el('div', 'info', S.kit.scope && S.kit.suction && S.kit.tube ? 'All set. Everything is at the head of the bed.' : 'Tap an item to pick it up.')); t.appendChild(kit()); return; }
    if (h.id === 'scope') { if (h.step === 0) t.appendChild(tbtn('Snap the blade open', 'act', scopeSnap)); else if (h.step === 2) t.appendChild(tbtn('Swap in a fresh handle', 'act', scopeSwap)); else t.appendChild(el('div', 'info', 'Checking the light…')); }
    if (h.id === 'yank') { t.appendChild(el('div', 'gauge', '<svg viewBox="0 0 60 60"><circle cx="30" cy="30" r="27" fill="#f4f6f7" stroke="#8a959e" stroke-width="3"/><path d="M12.5 44A22 22 0 0 1 20 10.4" fill="none" stroke="#c9d3da" stroke-width="4"/><path d="M20 10.4A22 22 0 0 1 47.5 44" fill="none" stroke="#3ecf7a" stroke-width="4"/><g id="sgNeedle" style="transform:rotate(' + (h.step ? -100 : -100) + 'deg)"><rect x="29" y="10" width="2" height="24" rx="1" fill="#c0202c"/></g><circle cx="30" cy="30" r="3.2" fill="#2f363c"/><text x="30" y="50" text-anchor="middle" font-size="7" fill="#3e464d">mmHg</text></svg>')); if (h.step === 0) { const b = el('button', 'hold act', 'Hold: thumb over the tip'); b.onpointerdown = e => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (_) {} b.classList.add('down'); occlude(true); }; b.onpointerup = b.onpointercancel = () => { b.classList.remove('down'); occlude(false); }; t.appendChild(b); } else t.appendChild(el('div', 'info', 'Strong suction.')); }
    if (h.id.startsWith('tube')) { if (h.step === 0) t.appendChild(tbtn('Inflate the cuff', 'act', cuffTest)); else if (h.step === 2) t.appendChild(tbtn('Deflate and load the stylet', 'act', cuffDone)); else t.appendChild(el('div', 'info', h.step === 1 ? 'Filling the cuff…' : 'Stylet in…')); }
    if (h.step === 0 || h.step === 2) t.appendChild(tbtn('Put it back', '', putBack));
    return;
  }
  if (st === 'patient') {
    const dev = S.maskOn || S.lma || S.intubated, asleep = !S.pt.conscious;
    if (ui.btn) { const b = tbtn(ui.btn[1], 'act', () => act(ui.btn[0])); b.dataset.k = ui.btn[0]; t.appendChild(b); }   // the one rescue step the guide is asking for, without opening More
    if (dev && sim.mode === 'bag' && (asleep || S.pt.drive < 0.3)) { const hold = el('button', 'hold', '<i class="ring"></i><span>Squeeze bag</span><small id="bagRead"></small>'); hold.dataset.k = 'squeeze'; const set = v => { if (S && !S.over && !S.steth) { sim.squeeze = v; hold.classList.toggle('down', v); if (v) sfx.bag(); } }; hold.onpointerdown = e => { e.preventDefault(); try { hold.setPointerCapture(e.pointerId); } catch (_) {} set(true); }; hold.onpointerup = hold.onpointercancel = () => set(false); t.appendChild(hold); }
    if (has('monitors') && has('d_propofol')) { const b = tbtn('Check twitches', '', () => act('tof')); b.dataset.k = 'tof'; t.appendChild(b); }
    if (S.mon.cuff) t.appendChild(tbtn('BP', '', () => act('nibp')));
    if (asleep && !has('help') && (!has('confirm') || S.wake)) { const b = tbtn('Help!', 'warn', () => act('help')); b.dataset.k = 'help'; t.appendChild(b); }
    { const b = tbtn(S.pview === 'head' ? 'Wide' : 'Head', '', () => setPview(S.pview === 'head' ? 'patient' : 'head', true)); b.dataset.k = 'view'; t.appendChild(b); }
    if (has('monitors')) { const b = tbtn('More', '', openMore); b.dataset.k = 'more'; t.appendChild(b); }
    return;
  }
  if (!st) t.appendChild(kit());
}

// ---- picking things up at the airway cart
const wait = ms => new Promise(r => setTimeout(r, ms));
function pickUp(id) {
  if (!S || S.over || S.hold || S.laryng || S.station !== 'airway') return false;
  if (id === 'scope' && S.kit.scope) return false; if (id === 'yank' && S.kit.suction) return false; if (id.startsWith('tube') && S.kit.tube === id.slice(4)) return false;
  S.hold = { id, step: 0 }; sfx.pick(); if (id === 'yank') { room.props.gauge(0.16); sfx.suction(true, 0); } renderTray(); return true;
}
function putBack() { if (!S || !S.hold) return; const P = room && room.props; if (P) { P.set('scope', 'open', 0); P.set('scope', 'light', 0); P.gauge(0); P.syringeOn(S.hold.id, false); if (S.hold.id.startsWith('tube')) { P.set(S.hold.id, 'cuff', 0); P.set(S.hold.id, 'stylet', 0); } } sfx.suction(false); S.hold = null; renderTray(); }
async function scopeSnap() { const my = token, h = S.hold, P = room.props; if (!h || h.id !== 'scope' || h.step !== 0) return; h.step = 1; renderTray(); P.bright(S.dim ? 0.1 : 1); P.set('scope', 'open', 1); P.set('scope', 'light', 1); sfx.click(); await wait(900); if (token !== my || S.hold !== h) return;
  if (S.dim) { h.step = 2; say('The light is dim and yellow. You would not see the cords with this.', 'bad'); return renderTray(); } scopeOk(h, my); }
async function scopeSwap() { const my = token, h = S.hold; if (!h || h.step !== 2) return; h.step = 3; renderTray(); sfx.click(); room.props.set('scope', 'light', 0); await wait(350); if (token !== my || S.hold !== h) return; S.dim = false; room.props.bright(1); room.props.set('scope', 'light', 1); await wait(700); if (token !== my || S.hold !== h) return; scopeOk(h, my); }
async function scopeOk(h, my) { act('scope'); sfx.ok(); await wait(900); if (token !== my || S.hold !== h) return; room.props.set('scope', 'open', 0); room.props.set('scope', 'light', 0); S.hold = null; renderTray(); }
let occT = 0;
function occlude(on) { const h = S && S.hold, P = room.props; if (!h || h.id !== 'yank' || h.step !== 0) return; const nd = $('sgNeedle'); if (nd) nd.style.transform = `rotate(${on ? 96 : -100}deg)`;
  if (on) { occT = performance.now(); P.gauge(0.9); sfx.suction(true, 1); return; }
  const held = performance.now() - occT; sfx.suction(true, 0); if (held < 650) { P.gauge(0.16); return say('Keep your thumb on until the needle climbs.'); }
  h.step = 1; P.gauge(0.16); renderTray(); const my = token; act('suction'); sfx.ok(); setTimeout(() => { if (token === my && S.hold === h) { sfx.suction(false); S.hold = null; renderTray(); } }, 800); }
async function cuffTest() { const my = token, h = S.hold, P = room.props; if (!h || h.step !== 0) return; h.step = 1; renderTray(); P.syringeOn(h.id, true); P.plunger(0); await wait(250); if (token !== my || S.hold !== h) return; sfx.air(); P.plunger(1); P.set(h.id, 'cuff', 1); await wait(1100); if (token !== my || S.hold !== h) return; h.step = 2; say('The cuff holds its shape. No leak.', 'good'); renderTray(); }
async function cuffDone() { const my = token, h = S.hold, P = room.props; if (!h || h.step !== 2) return; h.step = 3; renderTray(); P.plunger(0); P.set(h.id, 'cuff', 0); await wait(600); if (token !== my || S.hold !== h) return; P.syringeOn(h.id, false); P.set(h.id, 'stylet', 1); sfx.slide(); await wait(800); if (token !== my || S.hold !== h) return; act('tube', h.id.slice(4)); sfx.ok(); await wait(500); if (token !== my || S.hold !== h) return; S.hold = null; renderTray(); }

// Where each hands-on object should be right now. The room moves it there.
function syncProps() {
  const P = room.props, L = S.laryng, want = {}, hold = S.hold && S.hold.id;
  want.scope = L && L.phase !== 'out' ? 'mouth' : hold === 'scope' ? 'held' : S.kit.scope ? 'ready' : 'home'; want.yank = hold === 'yank' ? 'held' : S.kit.suction ? 'ready' : 'home';
  for (const sz of P.tubes) { const id = 'tube' + sz; want[id] = hold === id ? 'held' : S.kit.tube === sz ? (S.intubated || (L && L.phase === 'tube') ? 'mouth' : 'ready') : 'home'; }
  for (const id in want) { if (ui.pose[id] === want[id]) continue; const was = ui.pose[id]; ui.pose[id] = want[id];
    if (id.startsWith('tube')) { if (want[id] === 'mouth') { if (S.intubated && !L) P.go(id, 'mouth', { instant: true, hide: true }); else P.go(id, 'mouth', { dur: 0.75, hide: true, arc: 0.02 }); continue; } if (was === 'mouth') { P.go(id, 'ready', { instant: true }); continue; } if (want[id] === 'home') { P.set(id, 'stylet', 0); P.set(id, 'cuff', 0); } if (want[id] === 'ready') P.set(id, 'stylet', 1); }
    if (id === 'scope') { const use = want[id] === 'mouth'; if (use || was === 'mouth') { P.set('scope', 'open', use ? 1 : 0); P.set('scope', 'light', use ? 1 : 0); } if (!use) P.set('scope', 'lift', 0); }
    P.go(id, want[id], { dur: want[id] === 'held' ? 0.5 : want[id] === 'mouth' ? 1.0 : 0.8, arc: want[id] === 'ready' && was !== 'mouth' ? 0.3 : 0.06 }); }
  if (L) P.set('scope', 'lift', L.phase === 'view' || L.phase === 'tube' ? L.lift : 0);
}

// ---------------------------------------------------------------- the things you can touch in the room
function spotList() {
  if (!S || S.over || S.laryng || S.mode === 'demo') return []; const st = S.station, pt = S.pt, out = [], add = (id, at, label, run, o = {}) => out.push({ id, at, label, run, ...o });
  if (st === 'airway' && !S.hold && room && !room.props.moving()) {
    if (!S.kit.scope) add('scope', 'scope', 'Laryngoscope', () => pickUp('scope'), { side: 'up' }); if (!S.kit.suction) add('suction', 'yank', 'Suction', () => pickUp('yank'), { side: 'up' });
    for (const sz of room.props.tubes) if (S.kit.tube !== sz) add('tube' + sz, 'tube' + sz, sz, () => pickUp('tube' + sz), { side: 'down' });
  }
  if (st === 'patient') {
    const asleep = !pt.conscious, head = S.pview === 'head', tubed = !!S.intubated;
    if (tubed && S.wake) {
      add('suck', 'mouth', 'Suction mouth', () => act('suctionMouth'), { done: has('suctionMouth'), side: 'up' });
      add('cmd', 'crown', 'Open your eyes', () => act('commands'), { done: has('commands'), side: 'left' });
      add('cuffDn', 'pilot', 'Deflate cuff', () => act('deflate'), { done: !S.cuff });
      if (S.mode !== 'guided' || !S.cuff) add('pull', 'tube', 'Pull the tube', () => act('extubate'), { side: 'left' });   // Guided: not on offer until the cuff is down
      if (!head) add('tof', 'nerve', 'Check twitches', () => act('tof'), { side: 'left' });
    } else if (tubed) {
      add('cuffUp', 'pilot', 'Inflate cuff', () => act('cuff'), { done: S.cuff });
      for (const [k, l] of [['chestL', 'Listen left'], ['chestR', 'Listen right'], ['stomach', 'Listen stomach']]) add(k, k, l, () => act('listen', k), { done: !!S.heard[k], side: k === 'chestR' ? 'left' : k === 'stomach' ? 'up' : '' });
      add('secure', 'tube', 'Tape the tube', () => act('secure'), { done: has('secure') && !!S.secured, side: 'left' });
      if (!head) add('tof', 'nerve', 'Check twitches', () => act('tof'), { side: 'left' });
    } else if (!head) {
      add('id', 'band', 'ID band', () => act('id'), { done: has('id') }); add('iv', 'iv', 'Flush IV', () => act('iv'), { done: has('iv'), side: 'left' });
      add('probe', 'finger', 'SpO2 probe', () => act('probe'), { done: S.mon.probe, side: 'left' }); add('ecg', 'ecg', 'ECG leads', () => act('ecg'), { done: S.mon.ecg, side: 'up' }); add('cuff', 'arm', 'BP cuff', () => act('cuffOn'), { done: S.mon.cuff });
      if (S.def.ramp || has('position')) add('position', 'shoulders', S.def.ramp ? 'Build a ramp' : 'Position', () => act('position'), { done: has('position'), side: 'left' });
      if (!asleep && !tubed && !S.wake) { add('ask', 'crown', 'Ask', () => act('allergy'), { done: has('allergy'), side: 'left' }); add('exam', 'mouth', 'Airway exam', () => act('airwayExam'), { done: has('airwayExam'), side: 'up' }); }
      else add('toHead', 'face', 'Airway', () => setPview('head', true), { side: 'up' });
      if (S.nerve || (has('monitors') && has('d_propofol'))) add('tof', 'nerve', 'Check twitches', () => act('tof'), { side: 'left' });
    } else {
      if (!asleep && !S.wake) { add('ask', 'crown', 'Ask', () => act('allergy'), { done: has('allergy'), side: 'down' }); if (!S.maskOn) add('exam', 'mouth', 'Airway exam', () => act('airwayExam'), { done: has('airwayExam'), side: 'left' }); }
      if (!S.lma) add('mask', 'face', S.maskOn ? 'Take mask off' : 'Mask', () => act('mask'), { on: S.maskOn, side: 'up' });
      if ((has('d_propofol') || asleep) && !S.wake) add('eyes', 'eyes', has('locCheck') ? 'Tape eyes' : 'Lash reflex', () => act(has('locCheck') ? 'tape' : 'loc'), { done: has('tape') });
      if ((asleep || (S.wake && S.wake.outAt != null && pt.block > 0.15)) && S.maskOn) add('jaw', 'jaw', S.jaw ? 'Release jaw' : 'Jaw lift', () => act('jaw'), { on: S.jaw, side: 'left' });
      if (asleep && !S.opa && !S.lma) add('opa', 'chin', 'Oral airway', () => act('opa'), { side: 'left' });
      if ((asleep || has('d_propofol')) && !S.wake) add('intubate', S.kit.scope ? 'scope' : 'crown', 'Intubate', () => act('scopeIn'), { side: 'down' });
    }
  }
  return out;
}
const spotEls = {};
function drawSpots(nextId) {
  const list = room ? spotList() : [], box = $('spots'), seen = {};
  for (const sp of list) { let n = spotEls[sp.id]; if (!n) { n = spotEls[sp.id] = el('button', 'spot', '<i></i><span></span>'); n.type = 'button'; box.appendChild(n); }
    seen[sp.id] = 1; n.onclick = e => { e.stopPropagation(); if (tourI < 0) sp.run(); }; const lab = n.lastChild; if (lab.textContent !== sp.label) lab.textContent = sp.label;
    n.dataset.id = sp.id; n.dataset.side = sp.side || ''; { const sd = sideOf[sp.id] != null ? sideOf[sp.id] : sp.side; n.className = 'spot' + (sd ? ' ' + sd : '') + (sp.done ? ' done' : '') + (sp.on ? ' on' : '') + (sp.id === nextId || (sp.group && sp.group === nextId) ? ' next' : ''); } n.dataset.at = sp.at; }
  for (const id in spotEls) if (!seen[id]) { spotEls[id].remove(); delete spotEls[id]; delete sideOf[id]; }
}
let spread = 0, labTick = 0; const sideOf = {};
// Labels sit beside their marker on whichever side is free, so the marker itself stays exactly on the body part.
function spreadLabels() {
  const ns = Object.values(spotEls).filter(n => n.style.display !== 'none' && !n.classList.contains('done')).sort((x, y) => (y.classList.contains('next') ? 1 : 0) - (x.classList.contains('next') ? 1 : 0));
  const top = $('hud').getBoundingClientRect().bottom + 2, dots = ns.map(n => { const r = n.firstChild.getBoundingClientRect(); return { n, left: r.left - 2, right: r.right + 2, top: r.top - 2, bottom: r.bottom + 2 }; }), put = [];
  const hit = (r, n) => r.left < 3 || r.right > innerWidth - 3 || r.top < top || put.some(p => r.left < p.right + 3 && r.right > p.left - 3 && r.top < p.bottom + 2 && r.bottom > p.top - 2) || dots.some(d => d.n !== n && r.left < d.right && r.right > d.left && r.top < d.bottom && r.bottom > d.top);
  for (const n of ns) { const id = n.dataset.id, lab = n.lastChild, own = n.dataset.side || '', order = [...new Set([sideOf[id] != null ? sideOf[id] : own, own, own === 'left' ? '' : 'left', 'up', 'down', own === 'left' ? 'left' : ''])]; let ok = null, r = null;
    lab.style.translate = '';
    for (const s of order) { n.classList.remove('left', 'up', 'down'); if (s) n.classList.add(s); r = lab.getBoundingClientRect(); if (!r.width) break; if (!hit(r, n)) { ok = s; break; } }
    if (ok == null) { n.classList.remove('left', 'up', 'down'); if (own) n.classList.add(own); r = lab.getBoundingClientRect(); sideOf[id] = own; let dy = 0; for (let k = 0; k < 5; k++) { const p = put.find(p => r.left < p.right + 3 && r.right > p.left - 3 && r.top + dy < p.bottom + 2 && r.bottom + dy > p.top - 2); if (!p) break; dy = p.bottom + 3 - r.top; } if (dy) lab.style.translate = `0 ${Math.round(dy)}px`; put.push({ left: r.left, right: r.right, top: r.top + dy, bottom: r.bottom + dy }); }
    else { sideOf[id] = ok; put.push(r); } }
}
// Markers are hidden while the picture is moving (a camera move, or the view sliding as a sheet opens), so a tap cannot land on one sliding past.
let viewKey = '', viewStill = 0;
const overlap = (a, b, pad = 0) => a.left < b.right + pad && a.right > b.left - pad && a.top < b.bottom + pad && a.bottom > b.top - pad;
function placeSpots() {
  if (++spread % 10 === 0) spreadLabels();
  { const a = room.project('machine'), b = room.project('chart'), c = room.projectPoint('crown'), key = [a.x, a.y, b.x, b.y, c.x, c.y].map(Math.round).join(); if (key !== viewKey) { viewKey = key; viewStill = 0; } else viewStill++; $('spots').classList.toggle('moving', viewStill < 3); }
  const live = [];
  for (const id in spotEls) { const n = spotEls[id], q = room.projectPoint(n.dataset.at); n.style.display = q.visible ? '' : 'none'; if (!q.visible) continue; n._x = q.x; n._y = q.y; if (n.classList.contains('done')) { n.style.left = q.x + 'px'; n.style.top = q.y + 'px'; } else live.push(n); }
  // touch targets stay in the clear part of the picture (never under the monitor or the bottom bar) and apart:
  // no two markers closer than 48 px centre to centre (the one the guide wants moves least)
  const hb = $('hud').getBoundingClientRect(), wide = hb.width > innerWidth * 0.6, yTop = (wide ? hb.bottom : 0) + 26, yBot = Math.max(yTop + 60, $('bottom').getBoundingClientRect().top - 24);
  const keep = n => { n._x = clamp(n._x, 26, innerWidth - 26); n._y = clamp(n._y, yTop, yBot); if (!wide && n._x > hb.left - 26 && n._y < hb.bottom + 26 && n._y > hb.top - 26) { if (hb.bottom + 26 - n._y < n._x - (hb.left - 26)) n._y = hb.bottom + 26; else n._x = hb.left - 26; } };
  live.forEach(keep);
  for (let k = 0; k < 8; k++) { let moved = false;
    for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) { const a = live[i], b = live[j]; let dx = b._x - a._x, dy = b._y - a._y, d = Math.hypot(dx, dy); if (d >= 48) continue; if (d < 0.5) { dx = 0; dy = 1; d = 1; }
      const gap = 48.5 - d, wa = a.classList.contains('next') ? 0.15 : b.classList.contains('next') ? 0.85 : 0.5; a._x -= dx / d * gap * wa; a._y -= dy / d * gap * wa; b._x += dx / d * gap * (1 - wa); b._y += dy / d * gap * (1 - wa); moved = true; }
    if (!moved) break; live.forEach(keep); }
  for (const n of live) { n.style.left = n._x + 'px'; n.style.top = n._y + 'px'; }
  // the speech bubble and the toast never sit on the thing the guide wants touched
  const b = $('bubble'), t = $('toast'), tn = t.firstChild; if (b.hidden && !tn && !t.style.marginTop) return;
  const tgt = (() => { const n = document.querySelector('#spots .spot.next'); if (n && n.style.display !== 'none') { const r = n.getBoundingClientRect(), l = n.lastChild.getBoundingClientRect(); return { left: Math.min(r.left, l.left), right: Math.max(r.right, l.right), top: Math.min(r.top, l.top), bottom: Math.max(r.bottom, l.bottom) }; } const g = document.querySelector('#tray .glow, #dock .glow, #speed .glow'); return g ? g.getBoundingClientRect() : null; })();
  if (!b.hidden) { const q = room.projectPoint('crown'), f = room.projectPoint('face'), x = clamp(f.x, 150, innerWidth - 150), y = Math.max(Math.min(q.y, f.y) - 26, 150); b.classList.remove('below'); b.style.left = x + 'px'; b.style.top = y + 'px';
    if (tgt) { let r = b.getBoundingClientRect(); const hudB = $('hud').getBoundingClientRect().bottom;
      if (overlap(r, tgt, 6)) { const up = tgt.top - 16; if (up - r.height > hudB + 4) b.style.top = up + 'px'; else { b.classList.add('below'); b.style.top = (tgt.bottom + 14) + 'px'; } r = b.getBoundingClientRect(); if (overlap(r, tgt, 2) || r.bottom > $('bottom').getBoundingClientRect().top) { const w = r.width / 2 + 8, left = tgt.left - w - 8, right = tgt.right + w + 8; b.classList.remove('below'); b.style.top = y + 'px'; b.style.left = (left - w > 4 ? left : right) + 'px'; if (overlap(b.getBoundingClientRect(), tgt, 2)) b.hidden = true; } } } }
  if (tn || t.style.marginTop) { t.style.marginTop = ''; if (tn && tgt) { const r = tn.getBoundingClientRect(); if (overlap(r, tgt, 4)) { const down = tgt.bottom + 10 - r.top, room2 = $('bottom').getBoundingClientRect().top - r.height - 8; t.style.marginTop = (r.top + down < room2 ? down : -(r.bottom - tgt.top + 10)) + 'px'; } } }
}

// ---------------------------------------------------------------- laryngoscopy: what you see down the blade
const glot = (() => {
  const cv = $('glottis'), g = cv.getContext('2d'), W = cv.width, R = W / 2; let tubeK = 0, lastT = 0;
  function draw(L, pt, now) {
    const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now; const v = L.phase === 'in' ? 0 : L.view, inK = L.phase === 'in' ? clamp((sim.t - L.t0) / 2.2, 0, 1) : 1;
    tubeK = L.phase === 'tube' || (L.phase === 'out' && L.res) ? Math.min(1, tubeK + dt / 2.2) : 0;
    g.save(); g.clearRect(0, 0, W, W); g.beginPath(); g.arc(R, R, R, 0, 7); g.clip();
    // back of the throat
    let gr = g.createRadialGradient(R, R * 1.05, 10, R, R, R * 1.1); gr.addColorStop(0, '#e58d84'); gr.addColorStop(0.55, '#c25f5c'); gr.addColorStop(1, '#5b1f24'); g.fillStyle = gr; g.fillRect(0, 0, W, W);
    g.globalAlpha = 0.35; g.strokeStyle = '#8f2f38'; g.lineWidth = 2; for (let i = 0; i < 7; i++) { g.beginPath(); g.moveTo(R + (i - 3) * 46 + Math.sin(i * 7) * 12, W); g.quadraticCurveTo(R + (i - 3) * 30, R * 1.3, R + (i - 3) * 16, R * 0.9); g.stroke(); } g.globalAlpha = 1;
    const gy = W * (0.02 + 0.5 * v), move = pt.tof > 1 ? 0.5 + 0.5 * Math.sin(now / 260) : 0, open = 1 - 0.75 * move, gw = 64 * open + 10, gh = 150;
    // esophagus below the larynx
    g.fillStyle = '#3b0f14'; g.beginPath(); g.ellipse(R, gy + gh * 0.5 + 62, 44, 9, 0, 0, 7); g.fill();
    // aryepiglottic folds and arytenoids
    gr = g.createRadialGradient(R, gy, 20, R, gy, 150); gr.addColorStop(0, '#f1a79b'); gr.addColorStop(1, '#cf6f69'); g.fillStyle = gr; g.beginPath(); g.ellipse(R, gy + 4, 104, 118, 0, 0, 7); g.fill();
    // dark of the trachea with a few rings
    g.fillStyle = '#12060a'; g.beginPath(); g.moveTo(R, gy - gh * 0.5); g.quadraticCurveTo(R + gw * 1.1, gy, R + gw, gy + gh * 0.42); g.quadraticCurveTo(R, gy + gh * 0.56, R - gw, gy + gh * 0.42); g.quadraticCurveTo(R - gw * 1.1, gy, R, gy - gh * 0.5); g.fill();
    g.save(); g.clip(); g.strokeStyle = 'rgba(190, 120, 120, .35)'; g.lineWidth = 5; for (let i = 0; i < 3; i++) { g.beginPath(); g.ellipse(R, gy + 10 + i * 6, 40 - i * 9, 30 - i * 7, 0, 0.15, Math.PI - 0.15); g.stroke(); } g.restore();
    // the cords: two pale bands from the front (top) to the arytenoids
    for (const s of [1, -1]) { gr = g.createLinearGradient(R, gy - gh * 0.5, R + s * gw, gy + gh * 0.42); gr.addColorStop(0, '#fff7ef'); gr.addColorStop(1, '#eadbd0'); g.fillStyle = gr; g.beginPath(); g.moveTo(R + s * 2, gy - gh * 0.5); g.quadraticCurveTo(R + s * gw * 1.08, gy, R + s * gw, gy + gh * 0.42); g.lineTo(R + s * (gw + 20), gy + gh * 0.42); g.quadraticCurveTo(R + s * (gw * 1.08 + 24), gy - 6, R + s * 8, gy - gh * 0.52); g.fill(); }
    for (const s of [1, -1]) { gr = g.createRadialGradient(R + s * 30, gy + gh * 0.5 - 4, 3, R + s * 30, gy + gh * 0.5, 34); gr.addColorStop(0, '#f6b3a6'); gr.addColorStop(1, '#d27870'); g.fillStyle = gr; g.beginPath(); g.ellipse(R + s * 30, gy + gh * 0.5, 31, 23, s * 0.25, 0, 7); g.fill(); }
    // the tube
    if (tubeK > 0) { const tx = R + 150, ty = W + 30, ex = R + (L.res === 'eso' ? 6 : 0), ey = L.res === 'eso' ? gy + gh * 0.5 + 62 : gy + 6, k = Math.min(1, tubeK * 1.25), px = tx + (ex - tx) * k, py = ty + (ey - ty) * k;
      g.lineCap = 'round'; g.strokeStyle = 'rgba(235, 244, 250, .78)'; g.lineWidth = 34; g.beginPath(); g.moveTo(tx, ty); g.quadraticCurveTo(R + 70, gy + 190, px, py); g.stroke(); g.strokeStyle = 'rgba(40, 96, 176, .85)'; g.lineWidth = 3; g.beginPath(); g.moveTo(tx - 10, ty); g.quadraticCurveTo(R + 62, gy + 186, px - 3, py + 4); g.stroke();
      g.fillStyle = 'rgba(205, 228, 245, .55)'; g.beginPath(); g.ellipse(px + (tx - px) * 0.16, py + (ty - py) * 0.16 + 8, 26, 34, 0.6, 0, 7); g.fill(); }
    // epiglottis hangs from the front and hides the larynx until you lift
    const ey = W * (0.58 - 0.47 * v); gr = g.createLinearGradient(0, ey - 160, 0, ey); gr.addColorStop(0, '#d98b80'); gr.addColorStop(1, '#f6c3b3'); g.fillStyle = gr; g.beginPath(); g.moveTo(-10, -10); g.lineTo(W + 10, -10); g.lineTo(W + 10, ey - 90); g.quadraticCurveTo(R + 130, ey - 30, R + 60, ey - 8); g.quadraticCurveTo(R, ey + 14, R - 60, ey - 8); g.quadraticCurveTo(R - 130, ey - 30, -10, ey - 90); g.fill();
    g.strokeStyle = 'rgba(255, 240, 230, .5)'; g.lineWidth = 3; g.beginPath(); g.moveTo(R - 110, ey - 36); g.quadraticCurveTo(R - 60, ey - 6, R, ey + 3); g.quadraticCurveTo(R + 60, ey - 6, R + 110, ey - 36); g.stroke();
    // the blade along the top, with the light on it
    gr = g.createLinearGradient(0, 0, 0, 70); gr.addColorStop(0, '#f4f7f9'); gr.addColorStop(1, '#8e999f'); g.fillStyle = gr; g.beginPath(); g.moveTo(R - 120, -10); g.lineTo(R + 150, -10); g.lineTo(R + 96, 40 - 26 * v); g.quadraticCurveTo(R, 60 - 26 * v, R - 86, 40 - 26 * v); g.fill();
    // light falls off toward the edge; view swings in as the blade goes in
    gr = g.createRadialGradient(R, R * 0.9, R * 0.25, R, R, R); gr.addColorStop(0, 'rgba(255, 244, 220, .12)'); gr.addColorStop(0.7, 'rgba(0, 0, 0, .12)'); gr.addColorStop(1, 'rgba(0, 0, 0, .78)'); g.fillStyle = gr; g.fillRect(0, 0, W, W);
    if (inK < 1) { g.fillStyle = `rgba(0, 0, 0, ${1 - inK})`; g.fillRect(0, 0, W, W); }
    g.restore();
  }
  return { draw };
})();
function scopeUI(now) {
  const L = S && S.laryng, box = $('lscope'), watch = !!L && L.auto && S.mode === 'demo', on = !!L && (!L.auto || watch) && !S.over; if (on !== !box.hidden) { box.hidden = !on; document.body.classList.toggle('scoping', on); box.classList.toggle('watch', watch); if (on) { $('liftHint').hidden = watch; } }
  if (!on) return; glot.draw(L, S.pt, now); $('liftFill').style.height = Math.round(L.lift * 100) + '%';
  const seeing = L.view >= 0.72, best = L.lift >= 0.98, msg = $('lsMsg'), guided = S.mode === 'guided'; let m = '';
  if (L.phase === 'in') m = 'Blade in along the tongue…'; else if (L.phase === 'tube') m = 'Tube advancing…'; else if (L.phase === 'out') m = L.res ? 'Tube in. Scope out.' : 'Scope out.';
  else if (S.pt.tof > 1 && L.lift > 0.3) m = '<b>The cords are moving.</b>' + (guided ? '<small>The paralytic has not worked yet. Stop and mask.</small>' : '');
  else if (seeing) m = 'Cords in view.' + (guided ? '<small>Pass the tube between them.</small>' : '');
  else if (best && L.poor) m = '<b>Only the epiglottis.</b>' + (guided ? '<small>No ramp. Stop, mask and fix the position.</small>' : '');
  else if (best && L.eso) m = '<b>Only the back of the cords.</b>' + (guided ? '<small>This is the best view you will get.</small>' : '');
  else m = guided ? 'Lift along the handle until you see the cords.' : 'Lift.';
  if (msg.dataset.m !== m) { msg.dataset.m = m; msg.innerHTML = m; }
  { const stop = guided && L.phase === 'view' && (S.pt.tof > 1 && L.lift > 0.3 || L.poor && best), ps = $('passBtn'), sb = $('stopBtn'); ps.classList.toggle('primary', !stop); ps.classList.toggle('big', !stop); sb.classList.toggle('primary', stop); sb.classList.toggle('big', stop); }
  $('passBtn').disabled = L.phase !== 'view'; $('stopBtn').disabled = L.phase !== 'view'; if (L.lift > 0.08) $('liftHint').hidden = true;
}
{ const v = document.querySelector('.lsview'); let y0 = null, l0 = 0;
  v.onpointerdown = e => { const L = S && S.laryng; if (!L || L.phase !== 'view') return; e.preventDefault(); try { v.setPointerCapture(e.pointerId); } catch (_) {} y0 = e.clientY; l0 = L.lift; };
  v.onpointermove = e => { const L = S && S.laryng; if (y0 == null || !L || L.phase !== 'view') return; L.lift = clamp(l0 + (y0 - e.clientY) / 170, 0, 1); };
  v.onpointerup = v.onpointercancel = () => { y0 = null; };
  v.onwheel = e => { const L = S && S.laryng; if (L && L.phase === 'view') { e.preventDefault(); L.lift = clamp(L.lift - e.deltaY / 600, 0, 1); } };
  $('passBtn').onclick = () => act('pass'); $('stopBtn').onclick = () => act('stopScope'); }

// ---------------------------------------------------------------- sound
const buzz = p => { try { if (navigator.vibrate && sfx.on && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) navigator.vibrate(p); } catch (e) { /* no haptics here */ } };
const sfx = (() => {
  let ctx = null, on = true, noiseBuf = null, suck = null; try { on = localStorage.getItem('orsim-sound') !== 'off'; } catch (e) { /* storage unavailable */ }
  const ac = () => { if (!on) return null; if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } } if (ctx.state === 'suspended') ctx.resume(); return ctx; };
  const noise = c => { if (!noiseBuf) { noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; } const n = c.createBufferSource(); n.buffer = noiseBuf; n.loop = true; return n; };
  const env = (c, peak, a, hold, r, t0 = c.currentTime) => { const g = c.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(peak, t0 + a); g.gain.setValueAtTime(peak, t0 + a + hold); g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + hold + r); g.connect(c.destination); return g; };
  const tone = (f, dur, peak = 0.06, type = 'sine', when = 0) => { const c = ac(); if (!c) return; const o = c.createOscillator(); o.type = type; o.frequency.value = f; o.connect(env(c, peak, 0.005, dur * 0.4, dur * 0.6, c.currentTime + when)); o.start(c.currentTime + when); o.stop(c.currentTime + when + dur + 0.05); };
  const hiss = (f, q, peak, a, hold, r, when = 0) => { const c = ac(); if (!c) return; const n = noise(c), bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q; n.connect(bp); bp.connect(env(c, peak, a, hold, r, c.currentTime + when)); n.start(c.currentTime + when); n.stop(c.currentTime + when + a + hold + r + 0.05); };
  return {
    get on() { return on; }, toggle() { on = !on; try { localStorage.setItem('orsim-sound', on ? 'on' : 'off'); } catch (e) { /* storage unavailable */ } if (!on && suck) this.suction(false); return on; }, wake: ac,
    beep(f) { tone(f, 0.07, 0.045); }, click() { buzz(10); hiss(2600, 1.2, 0.25, 0.002, 0.01, 0.05); tone(1400, 0.03, 0.04, 'square'); }, pick() { buzz(8); hiss(900, 0.8, 0.06, 0.01, 0.02, 0.09); }, snap() { buzz(14); hiss(1800, 1.5, 0.12, 0.002, 0.01, 0.06); },
    ok() { buzz(18); tone(660, 0.12, 0.05); tone(990, 0.18, 0.045, 'sine', 0.09); }, bad() { buzz([30, 50, 30]); tone(196, 0.25, 0.06, 'triangle'); },
    air() { hiss(1200, 0.7, 0.07, 0.05, 0.5, 0.25); }, slide() { hiss(500, 0.6, 0.06, 0.05, 0.35, 0.3); }, push() { hiss(700, 0.9, 0.04, 0.03, 0.2, 0.2); }, bag() { hiss(320, 0.5, 0.05, 0.15, 0.5, 0.5); },
    breath() { hiss(420, 0.9, 0.16, 0.35, 0.35, 0.3); hiss(300, 0.9, 0.09, 0.3, 0.3, 0.5, 1.25); },
    gurgle() { for (let i = 0; i < 7; i++) hiss(140 + Math.random() * 160, 6, 0.3, 0.02, 0.03, 0.09, 0.12 * i + Math.random() * 0.05); },
    twitch(n) { for (let i = 0; i < 4; i++) tone(i < n ? 880 : 520, 0.035, i < n ? 0.05 : 0.02, 'square', i * 0.5); },
    suction(run, level = 0) { const c = ac(); if (!run || !c) { if (suck) { try { suck.g.gain.setTargetAtTime(0.0001, suck.c.currentTime, 0.05); suck.n.stop(suck.c.currentTime + 0.3); } catch (e) { /* already stopped */ } suck = null; } return; }
      if (!suck) { const n = noise(c), bp = c.createBiquadFilter(), g = c.createGain(); bp.type = 'bandpass'; bp.Q.value = 0.9; g.gain.value = 0.0001; n.connect(bp); bp.connect(g); g.connect(c.destination); n.start(); suck = { c, n, bp, g }; }
      suck.bp.frequency.setTargetAtTime(level ? 2600 : 1100, c.currentTime, 0.08); suck.g.gain.setTargetAtTime(level ? 0.11 : 0.05, c.currentTime, 0.08); },
  };
})();

// ---------------------------------------------------------------- the guide: one short next step
// H(station, text, why, spot, view, extra). spot is the marker or tray button to pulse; view is the patient view it lives in.
// extra: id (the same step whatever numbers are in the line), want / val (the machine control and the setting), fast (a wait: 4× glows, and the
// speed drops back to 1× when the wait ends), p (0..1 progress of a timed wait), look (monitor reading to ring), btn ([action, label]: a button
// put in the tray for this step), idle (nothing left to ask).
// A term (APL, PEEP, MAC ...) gets a few plain words the first time it comes up in a case; S.terms remembers which step that was.
const lc1 = s => /^[A-Z][a-z]+\b/.test(s) ? s[0].toLowerCase() + s.slice(1) : s;
function hint0(probe) {
  const pt = S.pt, e = S.ev, ibw = pt.ibw, tvk = sim.tv * 1000 / ibw, fgf = sim.o2Flow + sim.airFlow + sim.n2oFlow, nmb = has('d_rocuronium') || has('d_succinylcholine');
  const H = (st, t, why, spot, v, o) => Object.assign({ st, t, why, spot, v, id: t.replace(/[\d.]+/g, '#') }, o), male = S.def.sex === 'M';
  const T = (k, step) => { if (S.terms[k] == null && !probe) S.terms[k] = step; return S.terms[k] === step; };
  const apl = step => T('apl', step) ? 'pop-off (APL) valve' : 'APL valve', aplTo20 = (step, why, pre) => H('machine', `${pre || ''}Machine: turn the ${apl(step)} to 20.`, why, null, null, { want: 'apl', val: 20 });
  const o2Up = why => H('machine', 'Machine: oxygen (O2) up to 10 L/min.', why, null, null, { want: 'o2Flow', val: 10 });
  if (S.laryng) return null;
  if (S.endReady || S.drillDone) return H(null, sim.arrested ? 'Cardiac arrest. The case is over.' : S.drill ? 'Drill complete.' : 'Case complete.', '', null, null, { idle: true, id: 'end' });
  const c = S.comp, w = S.def.wt;
  // Urgent lines. They wait (probe) while the learner is at a sheet or the machine finishing the step they were sent to do.
  if (!probe) {
    if (S.fault && S.fault.fixedAt == null) return H('machine', 'Machine alarm. Find it and fix it.', 'Read the alarm, keep the patient ventilated, then use Troubleshoot.');
    if (c && c.id === 'spasm' && c.active) {
      if (!has('help')) return H('patient', 'Laryngospasm. Call for help.', 'The cords have clamped shut. All you have is the oxygen you stored.', 'help');
      if (!has('cpap')) return sim.o2Flow < 6 ? o2Up('You need a full bag to push against the cords.') : sim.apl < 10 ? aplTo20('spasm', 'You need pressure in the bag to push against the cords.') : H('patient', 'Jaw thrust and steady pressure on the bag.', 'This breaks many spasms without drugs.', 'larson', 'head', { btn: ['larson', 'Jaw thrust + pressure'] });
      if (c.breakAt == null) return H('drugs', `Not breaking. Propofol ${Math.round(0.25 * w / 5) * 5}–${Math.round(0.8 * w / 5) * 5} mg. Falling sats: succinylcholine ${Math.round(0.1 * w)}–${Math.round(0.5 * w)} mg.`, 'Do not wait for the saturation to fall before you escalate.');
      return H('patient', 'Hold the seal. The drug needs a few seconds.', '', null, null, { p: clamp(1 - (c.breakAt - sim.t) / (c.by === 'succinylcholine' ? 35 : 20), 0, 1) });
    }
    if (c && c.id === 'cantvent' && c.active && c.toldAt != null && !has('mv')) {
      if (!has('help')) return H('patient', 'You cannot ventilate. Call for help.', 'Asleep, not breathing, not yet paralysed. You can still wake them.', 'help');
      if (!S.opa && !S.lma) return H('patient', 'Put in an oral airway.', 'It lifts the tongue off the back of the throat.', 'opa', 'head');
      if (!S.jaw && !S.lma) return H('patient', 'Lift the jaw.', '', 'jaw', 'head');
      if (sim.apl < 12) return aplTo20('cantvent', '');
      return H('patient', 'Squeeze the bag. Watch the chest and the CO2.', 'Still nothing? More, then a supraglottic airway.', 'squeeze', 'head');
    }
    if (c && c.id === 'eso') {
      if (S.intubated === 'eso' && has('esoSeen')) return H('patient', 'Wrong place. Take the tube out.', 'No CO2 after several breaths means the tube is not in the trachea.', 'extubate', null, { btn: ['extubate', 'Take the tube out'] });
      if (!S.intubated && c.endAt != null && !c.reox && !has('intub')) return H('patient', 'Squeeze the bag until CO2 returns, then try again.', 'Re-oxygenate between attempts.', 'squeeze', 'head');
    }
    if (has('monitors') && pt.nibp.map != null && pt.nibp.map < 65 && pt.Ce.phenylephrine < 30 && pt.Ce.ephedrine < 3) return H('drugs', 'Pressure is low. Phenylephrine 50–100 mcg.', 'A mean under 65 starves the heart, brain and kidneys. Ephedrine 5–10 mg also works.');
    if (lightNow()) return H('drugs', `Getting light. Propofol ${topUp()} mg more.`, 'The first dose is wearing off and the gas is not on yet. Awake and paralysed is the thing to prevent.', null, null, { id: 'light' });
  }
  if (S.wake) return wakeHint(H, T, apl);
  { const h = S.hold, k = h && (h.id === 'scope' ? 'scope' : h.id === 'yank' ? 'suction' : 'tubeReady'); if (h) return H('airway', has(k) && h.step ? 'Checked. Back on the cart.' : h.id === 'scope' ? (h.step === 2 ? 'Dim light. Swap the handle.' : h.step === 3 ? 'Fresh handle going on.' : h.step === 1 ? 'Look at the bulb.' : 'Snap the blade open and look at the light.') : h.id === 'yank' ? 'Hold your thumb over the tip. Watch the gauge.' : h.step === 0 ? 'Inflate the cuff and check it holds.' : h.step === 1 ? 'Watch the cuff fill.' : h.step === 2 ? 'Deflate it and load the stylet.' : 'Stylet going in.', ''); }
  // Asleep or not breathing before the induction was meant to start: say so, then mask and bag.
  if (!probe && !has('d_propofol') && !S.intubated && (!pt.conscious || pt.drive < 0.3)) {
    const what = !pt.conscious ? 'Asleep early' : 'Breathing has stopped early';
    if (!S.maskOn && !S.lma) return H('patient', `${what}. Mask on now.`, 'The drugs worked before you were ready. Oxygen and breaths come first.', 'mask', 'head');
    if (sim.o2Flow < 8) return o2Up('');
    if (sim.t - S.lastBreathT > 8) { if (sim.apl < 12) return aplTo20('early', 'Then the bag can push gas into the lungs.'); if (!pt.conscious && !S.jaw && !S.lma) return H('patient', 'Lift the jaw.', 'It pulls the tongue off the back of the throat.', 'jaw', 'head'); return H('patient', `${what}. Squeeze the bag.`, 'Give a breath every few seconds until they breathe again.', 'squeeze', 'head'); }
  }
  if (!has('chart')) { const why = 'Weight, allergies and the airway exam drive every dose.', f = FACTS.find(k => !S.facts[k[0]]); return S.station === 'chart' && f ? H('chart', f[2], why, 'fact-' + f[0], null, { id: 'chart' }) : H('chart', 'Read the chart.', why, null, null, { id: 'chart' }); }
  if (!has('suction') || !has('scope') || !has('tubeReady')) {
    const why = 'You cannot go looking for equipment once the patient stops breathing.';
    if (!has('suction')) return H('airway', 'Test the suction.', why, 'suction'); if (!has('scope')) return H('airway', 'Check the laryngoscope light.', why, 'scope');
    return H('airway', `Prepare a tube: ${male ? '7.5 or 8.0' : '7.0 or 7.5'}.`, 'Usual adult sizes: 7.0–7.5 for women, 7.5–8.0 for men.', 'tube' + (male ? '7.5' : '7.0'));
  }
  if (!has('id')) return H('patient', 'Check the ID band.', 'Wrong-patient errors start here.', 'id', 'patient');
  if (!has('allergy') && pt.conscious) return H('patient', 'Ask about allergies and fasting.', 'Allergy and aspiration risk change the plan.', 'ask', 'patient');
  if (!has('airwayExam') && pt.conscious) return H('patient', 'Airway exam: look in the mouth.', 'A poor view is better found now than at laryngoscopy.', 'exam', 'patient');
  if (!has('iv')) return H('patient', 'Flush the IV.', 'Every induction drug depends on it.', 'iv', 'patient');
  if (S.def.ramp && !has('position')) return H('patient', 'Build a ramp under the shoulders.', 'In obesity it improves the view and slows desaturation.', 'position', 'patient');
  if (!has('monitors')) { const why = 'Monitors go on before any drug, so you have a baseline.'; return !S.mon.probe ? H('patient', 'Clip the SpO2 probe on a finger.', why, 'probe', 'patient') : !S.mon.ecg ? H('patient', 'Stick on the ECG leads.', why, 'ecg', 'patient') : H('patient', 'Wrap the BP cuff on the arm.', why, 'cuff', 'patient'); }
  if (S.drill && S.drill.id === 'preop' && pt.nibp.sys == null) return H(null, 'Wait for the first blood pressure.', 'The cuff takes about half a minute. That reading is your baseline.', null, null, { id: 'bpwait', fast: true, p: clamp((sim.t - e.monitors) / 35, 0, 1) });
  if (!has('d_propofol')) {
    if (sim.o2Flow < 8) return S.maskOn && sim.spo2 < 93 ? Object.assign(o2Up('The mask is on with no oxygen flowing: the patient is rebreathing.'), { t: 'Saturation falling. Machine: oxygen (O2) up to 10 L/min.' }) : o2Up('Leave the APL valve open and the switch on Bag, so the patient breathes pure oxygen easily.');
    if (!S.maskOn) return H('patient', 'Mask on, tight seal.', 'Preoxygenation only works without leaks.', 'mask', 'head');
    if (!has('preox')) { const live = !sim.standby && sim.t - S.lastBreathT < 25, v = sim.m.eto2 || 0; return H(null, `Hold the mask on. O2 out: ${live ? Math.round(v) : '–'} of 85.`, 'Watch O2 out on the monitor. 85 means the lungs are full of oxygen.', null, null, { id: 'preox', fast: true, look: 'o2', p: live ? clamp((v - 15) / 70, 0, 1) : 0 }); }
    if (!has('d_fentanyl')) return H('drugs', 'Give fentanyl first.', 'It blunts the surge in heart rate and pressure from laryngoscopy.');
    return H('drugs', 'Give propofol.', S.rsi ? 'Have the paralytic drawn up. It goes in straight after.' : 'Expect apnea and a fall in pressure within a minute.');
  }
  if (!S.intubated) {
    if (S.rsi && !nmb) return H('drugs', `Rapid sequence${T('rsi', 'sux') ? ' (no mask breaths)' : ''}: succinylcholine ${Math.round(S.def.wt / 5) * 5}–${Math.round(1.5 * S.def.wt / 5) * 5} mg now.`, 'No waiting: a full stomach can come back up. Rocuronium 1–1.2 mg/kg is the alternative.');
    if (!S.maskOn && !S.lma) return H('patient', S.failed ? 'Mask back on. Ventilate before you try again.' : 'Mask back on.', 'Oxygen first. The next attempt can wait.', 'mask', 'head');
    if (S.rsi && !has('cricoid') && !S.failed && pt.tof > 0) return H('patient', `Ask for cricoid pressure${T('cricoid', 'cric') ? ' (a press on the neck)' : ''}.`, 'Taught in most programs for a full stomach, though the evidence is debated.', 'cricoid', 'head', { btn: ['cricoid', 'Ask for cricoid pressure'] });
    if (pt.conscious && sim.t - e.d_propofol > 60) return has('locCheck') || nmb ? H('drugs', `Waking up. Propofol ${topUp()} mg now.`, 'The first dose has worn off. Never leave a paralysed patient awake.', null, null, { id: 'awake' }) : H('drugs', 'Still awake. More propofol.', 'Never paralyse an awake patient.', null, null, { id: 'awake' });
    if (pt.conscious) return H('patient', 'Wait for the eyes to close.', 'Propofol takes 30–60 seconds.', null, 'head', { p: clamp(Math.max(pt.hyp, (sim.t - e.d_propofol) / 90), 0, 1) });
    if (!has('locCheck')) return H('patient', 'Check the lash reflex.', 'No blink means asleep.', 'eyes', 'head');
    if (!has('tape')) return H('patient', 'Tape the eyes closed.', 'It protects the corneas.', 'eyes', 'head');
    if (!has('mv') && !nmb) { if (sim.apl < 12) return aplTo20('mv', 'Then the bag can push gas into the lungs.'); if (!S.jaw && !S.lma) return H('patient', 'Lift the jaw.', 'It pulls the tongue off the back of the throat.', 'jaw', 'head'); return H('patient', 'Squeeze the bag. Watch the chest rise.', 'Prove you can ventilate before you paralyse. If you cannot, you can still wake the patient.', 'squeeze', 'head'); }
    if (!nmb) return H('drugs', 'Give rocuronium.', 'Or succinylcholine.');
    const lastN = Math.max(-1, ...pt.given.filter(x => x.drug === 'rocuronium' || x.drug === 'succinylcholine').map(x => x.t));
    if (nmb && pt.tof > 0 && pt.t - lastN > 200) return H('drugs', pt.tof === 4 ? 'Four twitches: no paralytic working. Rocuronium 0.6–1.2 mg/kg.' : 'Still twitching. Give more paralytic.', '');
    const off = S.rsi && sim.spo2 >= 93 && !has('intubAttempt');   // a full stomach: no mask breaths unless the saturation falls or a first attempt has failed
    if (S.rsi && sim.spo2 < 93 && pt.tof > 0) { const why = 'The saturation is falling: gentle breaths now matter more than the full stomach.'; if (sim.apl < 12) return aplTo20('rsi', why, 'Saturation falling. '); if (!S.jaw) return H('patient', 'Lift the jaw.', why, 'jaw', 'head'); if (sim.spo2 < 90) return H('patient', 'Gentle breaths on the bag until the saturation recovers.', why, 'squeeze', 'head'); }
    if (pt.tof > 0) { const sux = pt.Ce.succinylcholine > pt.Ce.rocuronium || (has('d_succinylcholine') && !has('d_rocuronium')), p = clamp(Math.max((pt.t - lastN) / (sux ? 60 : 130) * 0.9, pt.block / 0.9), 0, 1), why = 'Intubating before full relaxation risks coughing, trauma and a failed attempt.';
      if (!off && sim.apl < 12) return aplTo20('mv', 'Then the bag can push gas into the lungs.'); if (!off && !S.jaw && !S.lma && !S.opa) return H('patient', 'Lift the jaw.', 'It pulls the tongue off the back of the throat.', 'jaw', 'head');
      return off ? H('patient', 'Hands off the bag while the paralytic works.', why, null, 'head', { p, id: 'nmbwait' }) : H('patient', 'Squeeze the bag while the paralytic works.', why, 'squeeze', 'head', { p, ring: true, id: 'nmbwait' }); }
    if (!has('tof0')) return H('patient', `Check the twitches${T('tof', 'tof0') ? '. 0 of 4 means relaxed' : ''}.`, 'A nerve stimulator on the wrist: four pulses, count the thumb twitches (train-of-four, TOF).', 'tof', 'head', { look: 'tof' });
    if (S.failed && S.failT != null && S.lastBreathT < S.failT) { if (sim.apl < 12) return aplTo20('mv', 'Then the bag can push gas into the lungs.'); if (!S.jaw && !S.lma && !S.opa) return H('patient', 'Lift the jaw.', '', 'jaw', 'head'); return H('patient', 'Squeeze the bag. Watch the chest rise.', 'Oxygen in before the next attempt.', 'squeeze', 'head'); }
    return H('patient', 'Intubate.', '', 'intubate', 'head');
  }
  if (!S.cuff) return H('patient', 'Inflate the cuff.', 'It seals the trachea.', 'cuffUp');
  if (!has('confirm') && sim.mode === 'bag' && sim.apl < 12) return aplTo20('confirm', 'With the valve open the bag cannot push a breath into the lungs.');
  if (!has('confirm')) { const k = ['chestL', 'chestR', 'stomach'].find(x => !S.heard[x]); return k ? H('patient', 'Listen: left chest, right chest, stomach.', 'Each tap gives one breath. No CO2 means the tube is in the esophagus until proven otherwise.', k) : H('patient', 'Squeeze the bag again and watch for CO2.', '', 'squeeze'); }
  if (!has('secure')) return H('patient', 'Tape the tube.', '', 'secure');
  // ---- after the tube, one fixed order: ventilator on, vapor on, breath size, PEEP, antibiotic, rate, fresh gas
  const co2 = sim.m.etco2, co2Live = e.vent != null && sim.t - S.lastBreathT < 20 && sim.t - e.vent > 60 && co2 != null, settling = sim.t - (S.rrT == null ? -1e9 : S.rrT) < 75, mac = pt.macFrac || 0;
  const rate = () => H('machine', `${T('etco2', 'rate') ? 'EtCO2 (breathed-out CO2)' : 'EtCO2'} is ${Math.round(co2)}. Raise the rate.`, 'Aim for 35–45 mmHg. More breaths a minute clear more CO2.', null, null, { id: 'rate', want: 'rr', val: Math.min(30, Math.max(sim.rr + 1, Math.ceil(sim.rr * co2 / 42))), look: 'co2' });
  if (sim.mode !== 'vent') return H('machine', 'Machine: flip the switch from Bag to Vent.', 'The ventilator takes over the breathing.', null, null, { id: 'vent', want: 'mode' });
  if (!has('volatile') && sim.vapDial < 1.5) return H('machine', `Machine: sevoflurane${T('sevo', 'vapor') ? ' (the sleep gas)' : ''} on, 2%.`, 'The propofol is wearing off. A paralysed patient with no anesthetic is aware.', null, null, { id: 'vapor', want: 'vapDial', val: 2 });
  if (tvk < 5.9 || tvk > 8.1) return H('machine', `Machine: tidal volume${T('tv', 'tv') ? ' (breath size)' : ''} to ${Math.round(7 * ibw / 25) * 25} mL.`, `6–8 mL per kg of ideal weight: ${Math.round(ibw * 6)}–${Math.round(ibw * 8)} mL for this patient.`, null, null, { id: 'tv', want: 'tv', val: Math.round(7 * ibw / 25) * 25 });
  if (sim.peep < 4) return H('machine', `Machine: set PEEP to 5${T('peep', 'peep') ? ' (keeps the lungs open)' : ''}.`, 'A little pressure left in the lungs at the end of each breath.', null, null, { id: 'peep', want: 'peep', val: 5 });
  if (!probe && co2Live && co2 > 55 && !settling) return rate();
  if (!has('d_cefazolin')) return H('drugs', has('incision') ? 'Antibiotic is late. Give cefazolin now.' : 'Antibiotic before incision: give cefazolin.', 'It works best when it is in the blood before the first cut.', null, null, { id: 'abx' });
  if (co2Live && co2 > 47 && !settling && (!probe || S.latch.id === 'rate')) return rate();   // does not cut in on a machine step already under the learner's finger
  if (!has('volatile')) return H(null, `Sevoflurane is building. ${T('mac', 'build') ? 'Gas depth (MAC)' : 'MAC'} ${mac.toFixed(1)} of 0.5.`, 'It takes a minute or two. Aim for about 1 MAC in the end.', null, null, { id: 'build', fast: true, p: clamp(mac / 0.5, 0, 1) });
  if (!probe && e.vent != null && sim.t - e.vent <= 60) return H(null, 'Watch the EtCO2 number settle.', 'The first minute on the ventilator shows whether the breaths are enough. Aim for 35–45 mmHg.', null, null, { id: 'co2wait', fast: true, look: 'co2', p: clamp((sim.t - e.vent) / 60, 0, 1) });
  if (fgf > 3.05 && sim.n2oFlow > 0.05) return H('machine', 'Machine: nitrous oxide (N2O) off.', '', null, null, { id: 'n2o', want: 'n2oFlow', val: 0 });
  if (fgf > 3.05 && sim.o2Flow > 1.05) return H('machine', 'Machine: oxygen (O2) down to 1 L/min.', 'Low flow saves gas and keeps the lungs warm and moist.', null, null, { id: 'o2down', want: 'o2Flow', val: 1 });
  if (fgf > 3.05) return H('machine', 'Machine: air down to 1 L/min.', 'Low flow saves gas and keeps the lungs warm and moist.', null, null, { id: 'airdown', want: 'airFlow', val: 1 });
  if (sim.airFlow < 0.45 && (sim.m.fio2 || 100) >= 90 && gasMix() >= 0.9) return H('machine', 'Machine: air up to 1 L/min.', 'A lower oxygen percent helps keep the small airways open.', null, null, { id: 'air', want: 'airFlow', val: 1 });
  if (co2Live && co2 > 47) return H(null, `Rate changed. EtCO2 is coming down: ${Math.round(co2)}.`, 'It takes a minute or two to settle. Aim for 35–45 mmHg.', null, null, { id: 'settle', fast: true, look: 'co2', p: clamp((sim.t - S.rrT) / 75, 0, 1) });
  return has('incision') ? H(null, 'Stable. Watch the monitor.', '', null, null, { id: 'stable', fast: true, idle: true, p: S.endAt ? clamp(1 - (S.endAt - sim.t) / 100, 0, 1) : null })
    : H(null, 'Stable. Incision is coming.', '', null, null, { id: 'stable', fast: true, idle: true, p: S.incisionAt ? clamp(1 - (S.incisionAt - sim.t) / 150, 0, 1) : null });
}
// The guide does not change its mind while you are at the sheet or the machine doing what it asked: an urgent line waits until that step is done.
function hint() {
  const h = hint0(false), L = S.latch;
  if (L && h && h.id !== L.id && S.station === L.st) { const k = hint0(true); if (k && k.id === L.id) return k; }
  S.latch = h && h.st && h.st === S.station && (h.st === 'machine' || SHEET[h.st]) ? { id: h.id, st: h.st } : null;
  return h;
}
// Asleep on a fading propofol dose, paralytic on board, no vapor yet: about a minute from waking up paralysed.
const lightNow = () => { const pt = S.pt, e = S.ev; return !S.wake && e.d_propofol != null && (e.d_rocuronium != null || e.d_succinylcholine != null) && !pt.conscious && pt.hyp < 1.2 && sim.t - e.d_propofol > 120 && pt.block > 0.3 && !(S.intubated && sim.vapDial >= 1) && pt.t - Math.max(-1e9, ...pt.given.filter(x => x.drug === 'propofol').map(x => x.t)) > 45; };
const topUp = () => Math.max(20, Math.round(0.4 * S.pt.doseWt('propofol') / 10) * 10);
const gasMix = () => { const f = sim.o2Flow + sim.airFlow + sim.n2oFlow; return f > 0 ? (sim.o2Flow + 0.21 * sim.airFlow) / f : 1; };
const FACTS = [['wt', 'Weight', 'Tap the weight.'], ['allergy', 'Allergies', 'Tap the allergies.'], ['airway', 'Airway', 'Tap the airway exam.']];
// What the guide is asking for right now, kept up to date on the case clock (so it also holds when a script steps the case).
function guideStep(dt) {
  const h = hint(), key = h ? h.id : '';
  if (h && h.id === 'abx') S.abxReal += dt / (S.speed || 1);
  if (key !== S.gKey) { S.gKey = key; if (S.speed > 1 && !(h && h.fast)) realTime(); }
  S.g = h;
}

// ---------------------------------------------------------------- patient monitor (HUD)
const hud = (() => {
  const cv = $('hudwave'), g = cv.getContext('2d'), N = 420, buf = { ecg: new Float32Array(N), pleth: new Float32Array(N), co2: new Float32Array(N) }; let col = 0, colF = 0, ph = 0, last = -1, beepAt = 0;
  const gs = (x, m, s) => Math.exp(-Math.pow((x - m) / s, 2));
  function reset() { for (const k in buf) buf[k].fill(0); col = 0; colF = 0; last = -1; }
  function record(dt) {
    const m = S.mon; ph = (ph + dt * sim.hr / 60) % 1;
    const ecg = !m.ecg ? 0 : sim.arrested ? (Math.random() - 0.5) * 0.25 : 0.1 * gs(ph, 0.18, 0.025) - 0.12 * gs(ph, 0.28, 0.008) + gs(ph, 0.3, 0.011) - 0.22 * gs(ph, 0.325, 0.009) + 0.26 * gs(ph, 0.55, 0.05);
    const amp = clamp((S.pt.map - 30) / 60, 0.12, 1), pl = !m.probe || sim.arrested ? 0 : amp * (gs(ph, 0.5, 0.09) + 0.42 * gs(ph, 0.72, 0.1));
    colF += dt / 7 * N; const c = Math.floor(colF) % N;
    if (c !== last) { const co2 = sim.standby ? 0 : sim.co2Y * 713; let x = last < 0 || (c - last + N) % N > 8 ? c : (last + 1) % N;   // a step can cross more than one column: fill them all, or stale ones show as a comb
      for (;;) { buf.ecg[x] = ecg; buf.pleth[x] = pl; buf.co2[x] = co2; if (x === c) break; x = (x + 1) % N; } last = c; col = c; } else if (Math.abs(ecg) > Math.abs(buf.ecg[c])) buf.ecg[c] = ecg;
    if (m.probe && ph < 0.02 && !sim.arrested && S.mode !== 'demo') { const now = performance.now(); if (now - beepAt > 250) { beepAt = now; sfx.beep(330 + Math.max(0, sim.spo2 - 70) * 18); } }
  }
  const set = (id, v) => { const n = $(id); if (n.textContent !== v) n.textContent = v; };
  function draw() {
    const w = cv.width, h = cv.height, rows = [['ecg', '#49e07c', 1.25, 0.25], ['pleth', '#46d8f0', 1.5, 0.08], ['co2', '#ffd84a', 55, 0.05]]; g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    rows.forEach(([k, colr, max, base], i) => { const y0 = (i + 1) * h / 3 - 6, sc = (h / 3 - 12) / max; g.strokeStyle = colr; g.lineWidth = 1.6; g.beginPath(); let pen = false;
      for (let x = 0; x < N; x++) { const gap = (x - col + N) % N; if (gap > 0 && gap < 10) { pen = false; continue; } const y = y0 - (buf[k][x] + base * max) * sc; if (pen) g.lineTo(x * w / N, y); else { g.moveTo(x * w / N, y); pen = true; } } g.stroke(); });
    const pt = S.pt, m = S.mon, n = pt.nibp, box = id => $(id).parentNode, off = (id, v) => box(id).classList.toggle('off', v);
    set('n-hr', m.ecg || m.probe ? (sim.arrested ? '0' : String(Math.round(sim.hr))) : '--'); off('n-hr', !(m.ecg || m.probe));
    set('n-spo2', m.probe ? String(Math.round(Math.min(100, sim.spo2))) : '--'); off('n-spo2', !m.probe); box('n-spo2').classList.toggle('alarm', m.probe && sim.spo2 < 90);
    set('n-bp', !m.cuff ? '--/--' : n.sys == null ? (n.measuring >= 0 ? '···' : '--/--') : Math.round(n.sys) + '/' + Math.round(n.dia)); set('n-map', !m.cuff || n.map == null ? '' : '(' + Math.round(n.map) + ')'); off('n-bp', !m.cuff);
    set('n-bpage', !m.cuff ? '' : n.measuring >= 0 ? '· cycling' : n.at == null ? '' : '· ' + fmtT(pt.t - n.at) + ' ago'); box('n-bp').classList.toggle('alarm', m.cuff && n.map != null && n.map < 65);
    const gas = !sim.standby, live = gas && sim.t - S.lastBreathT < 25; set('n-co2', !gas ? '--' : live ? String(Math.round(sim.m.etco2)) : '0'); set('n-rr', !gas ? '' : (live ? Math.round(sim.m.rr) : 0) + '/min'); off('n-co2', !gas);
    set('n-o2', !gas ? '--' : Math.round(sim.m.fio2 || 21) + ' · ' + (live ? Math.round(sim.m.eto2 || 0) : '--')); off('n-o2', !gas);
    set('n-tof', S.tofSeen ? (S.tofSeen.r != null ? Math.round(S.tofSeen.r * 100) + '%' : S.tofSeen.n + '/4') : '--'); off('n-tof', !S.tofSeen);
    if (ui.flash) { const id = { probe: 'n-spo2', ecg: 'n-hr', cuff: 'n-bp' }[ui.flash]; ui.flash = null; const b = box(id); b.classList.remove('new'); void b.offsetWidth; b.classList.add('new'); }
    const al = sim.alarms[0], ha = $('hudalarm'); ha.className = al ? al.pri : ''; set('hudalarm', al ? al.text : ''); set('hudcalm', calmLine(al));
  }
  return { reset, record, draw };
})();

// Guided: an alarm that is expected at this point gets one calm line under it, so it does not read as an emergency.
function calmLine(al) {
  if (!al || S.mode !== 'guided' || (S.comp && S.comp.active) || S.fault || sim.spo2 < 92 || sim.arrested) return '';
  const pt = S.pt, e = S.ev, tubed = S.intubated === 'ett', w = S.wake;
  if (w) { if (!S.intubated) return ''; if (al.id === 'mac' && sim.vapDial === 0) return 'Expected. You turned the gas off.'; if (sim.mode === 'bag' && w.revAt != null && (al.id === 'apnea' || al.id === 'mv' || al.id === 'etco2hi')) return 'Expected while they start to breathe alone.'; return ''; }
  if (al.id === 'apnea') { if (S.laryng) return ''; if (!S.intubated && !pt.conscious && has('d_propofol')) return S.rsi && !has('intubAttempt') ? 'Expected. No mask breaths now. The tube goes in next.' : !has('mv') ? 'Expected. Propofol stops breathing. You breathe for them next.' : 'Expected between squeezes. Keep squeezing the bag.'; return tubed && sim.mode === 'bag' ? 'Expected. The ventilator takes over soon.' : ''; }
  if (!tubed) return '';
  if ((al.id === 'mv' || al.id === 'tve') && (sim.mode === 'bag' || sim.t - e.vent < 60)) return 'Expected until the ventilator has run a minute.';
  if (al.id === 'etco2hi' && (sim.mode === 'bag' || sim.t - e.vent < 60)) return 'Expected after the tube. It comes down on the ventilator.';
  if (al.id === 'etco2hi' && sim.t - (S.rrT == null ? -1e9 : S.rrT) < 75) return 'Expected. It comes down over a minute or two.';
  if (al.id === 'mac' && sim.vapDial >= 1.5 && !has('volatile')) return 'Expected. The gas is still building.';
  return '';
}

function drawScreens(gm, gp, w, h) {
  gm.fillStyle = '#02060a'; gm.fillRect(0, 0, w, h); gm.font = 'bold 30px sans-serif'; gm.fillStyle = '#9fb0ba'; gm.fillText(sim.standby ? 'STANDBY' : sim.mode === 'vent' ? sim.ventMode : 'MANUAL', 20, 44);
  if (!sim.standby) { gm.fillStyle = '#ffd84a'; gm.font = 'bold 70px sans-serif'; gm.fillText(String(Math.round(sim.m.etco2)), 20, 140); gm.fillStyle = '#7fd3ff'; gm.fillText(String(Math.round(sim.m.fio2 || 0)), 190, 140); gm.fillStyle = '#7ee08f'; gm.fillText(String(Math.round(sim.m.tve * 1000)), 330, 140); gm.font = '24px sans-serif'; gm.fillStyle = '#9fb0ba'; gm.fillText('EtCO2', 20, 172); gm.fillText('FiO2', 190, 172); gm.fillText('TV mL', 330, 172);
    gm.strokeStyle = '#ffd84a'; gm.lineWidth = 4; gm.beginPath(); for (let x = 0; x < w - 40; x += 6) { const p = ((x / 100 + sim.t / 5) % 1); gm.lineTo(20 + x, 290 - (p < 0.45 ? 60 : 0)); } gm.stroke(); }
  gp.fillStyle = '#02060a'; gp.fillRect(0, 0, w, h); const on = S.mon.probe || S.mon.ecg; gp.font = 'bold 86px sans-serif';
  gp.fillStyle = '#49e07c'; gp.fillText(on ? String(Math.round(sim.hr)) : '--', 330, 100); gp.fillStyle = '#46d8f0'; gp.fillText(on ? String(Math.round(Math.min(100, sim.spo2))) : '--', 330, 200); gp.fillStyle = '#eee'; gp.font = 'bold 58px sans-serif'; const n = S.pt.nibp; gp.fillText(n.sys == null ? '--/--' : Math.round(n.sys) + '/' + Math.round(n.dia), 300, 290);
  if (on) { gp.lineWidth = 4; gp.strokeStyle = '#49e07c'; gp.beginPath(); for (let x = 0; x < 290; x += 3) { const p = ((x / 70 + sim.t * sim.hr / 60 / 4) % 1); gp.lineTo(15 + x, 80 - (p > 0.45 && p < 0.5 ? 50 : 0)); } gp.stroke(); gp.strokeStyle = '#46d8f0'; gp.beginPath(); for (let x = 0; x < 290; x += 3) gp.lineTo(15 + x, 180 - 22 * Math.max(0, Math.sin(x / 11 + sim.t * 3))); gp.stroke(); }
}

// ---------------------------------------------------------------- scoring
const maintSnap = () => { const on = !!S.intubated && sim.mode === 'vent', v = on ? null : S.lastVent; return { onVent: on || !!v, tv: v ? v.tv : sim.tv, peep: v ? v.peep : sim.peep, etco2: v ? v.etco2 : sim.m.etco2, mac: S.pt.macFrac, awareT: S.pt.awareT, fgf: sim.o2Flow + sim.airFlow + sim.n2oFlow, fio2: sim.m.fio2, mix: gasMix() }; };
// An hour of surgery in one step: induction drugs gone, some opioid left, the paralytic partly worn off (how far depends on the patient).
function hourLater() { const pt = S.pt, d = S.def; pt.pending.length = 0; for (const k in pt.A) pt.A[k] = pt.Ce[k] = 0; pt.A.fentanyl = pt.Ce.fentanyl = 0.4; pt.A.rocuronium = pt.Ce.rocuronium = d.id === 'ortiz' ? 0.72 : d.id === 'whitfield' ? 0.42 : 0.455; pt.sugCap = 0; pt.stim = 0; sim.body.agent = Math.max(sim.body.agent, sim.lung.agent * 0.87); }
const compId = () => S.compDone ? S.compDone.comp.id : S.comp && !S.comp.wake ? S.comp.id : null;
function toWake() { S.snap.maint = maintSnap(); S.endAt = null; hourLater(); if (S.comp && S.comp.t0 == null) S.comp = null; S.tofSeen = null; S.pt.nibp.interval = 150; S.wake = { t0: sim.t, pt0: S.pt.t, n0: null }; S.log.push({ t: sim.t, text: 'One hour of surgery later. Rocuronium was topped up during the case; the last dose was 25 minutes ago.' }); say(`An hour later. Rocuronium was topped up during surgery. Surgeon: 'Last stitches going in. Start waking ${S.def.sex === 'M' ? 'him' : 'her'} up.'`); refresh(); }
function score() {
  const e = S.ev, pt = S.pt, d = S.def, items = [], t = k => e[k], firstDrug = Math.min(...['d_midazolam', 'd_fentanyl', 'd_lidocaine', 'd_propofol'].map(k => e[k] == null ? Infinity : e[k]));
  const before = (a, bT) => e[a] != null && e[a] <= bT; const prop = S.snap.first_propofol, tN = Math.min(e.d_rocuronium == null ? Infinity : e.d_rocuronium, e.d_succinylcholine == null ? Infinity : e.d_succinylcholine);
  const add = (label, pts, got, note, crit) => items.push({ label, pts, got: clamp(got, 0, pts), note: got >= pts ? '' : note, crit: !!crit && got <= 0 });
  const c = S.comp, sLo = range('succinylcholine').lo * 0.97;
  const c0 = S.compDone ? S.compDone.comp : null, inSpasm = (k, x) => k && k.id === 'spasm' && k.ptT0 != null && x.t >= k.ptT0 && x.t <= (k.ptEnd == null ? Infinity : k.ptEnd);
  const rescue = x => (inSpasm(c, x) || inSpasm(c0, x)) && (x.drug === 'propofol' || (x.drug === 'succinylcholine' && x.amount < sLo));
  const doseItem = (drug, label, pts, needed) => { const wk = S.wake && !S.drill && !['sugammadex', 'neostigmine', 'glycopyrrolate', 'ondansetron'].includes(drug) ? S.wake.pt0 : Infinity, g = pt.given.filter(x => x.drug === drug && !rescue(x) && !x.light && x.t < wk); if (!g.length) return add(label, pts, 0, needed ? 'Not given.' : 'Not given (optional, but usual).', false); const rg = range(drug), dr = DRUGS[drug], first = g[0].amount, tot = g.reduce((a, x) => a + x.amount, 0), ok = first >= rg.lo * 0.97 && tot <= rg.hi * 1.03;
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
  add('Checked the patient was asleep; eyes taped', 3, ((S.rsi ? has('locCheck') : before('locCheck', tN)) ? 2 : 0) + (has('tape') ? 1 : 0), S.rsi ? 'Confirm loss of response before you reach for the scope, and protect the eyes.' : 'Confirm loss of response before the paralytic, and protect the eyes.');
  const nmbR = k => k && k.id === 'spasm' && k.t0 != null && tN !== Infinity && tN >= k.t0 && tN <= (k.endAt == null ? Infinity : k.endAt) + 1, nmbRescue = nmbR(c) || nmbR(c0);
  if (S.rsi) { const gap = tN === Infinity || e.d_propofol == null ? null : tN - e.d_propofol;
    add('Rapid sequence: paralytic straight after the induction agent', 8, gap == null ? 0 : gap < -5 ? 0 : gap <= 30 ? 8 : gap <= 60 ? 5 : 2, gap == null ? 'No paralytic was given.' : gap < -5 ? 'The paralytic went in before the induction agent: paralysed while awake.' : `The paralytic followed the propofol by ${Math.round(gap)} s. In a rapid sequence it goes in at once.`, gap == null || gap < -5);
    add('Rapid sequence: no mask breaths on a full stomach', 6, !S.rsiBag ? 6 : S.rsiBag < 3 ? 2 : 0, `You gave ${S.rsiBag || 0} mask breath${S.rsiBag === 1 ? '' : 's'} with the saturation still safe. Gentle breaths are for a falling saturation only.` + (has('regurg') ? ' The stomach emptied into the mouth.' : ''));
    add('Rapid sequence: asked for cricoid pressure', 2, has('cricoid') && (e.intubAttempt == null || e.cricoid <= e.intubAttempt) ? 2 : 0, 'Still taught in most programs for a full stomach, though the evidence is debated. Follow your program.');
  } else add('Proved mask ventilation before the paralytic', 8, nmbRescue ? 8 : tN === Infinity ? (has('mv') ? 8 : 0) : before('mv', tN) ? 8 : 0, tN === Infinity ? 'Mask ventilation was never shown to work.' : 'You paralysed before showing you could ventilate. If mask ventilation had failed, there was no way back.', true);
  if (has('d_succinylcholine') && !has('d_rocuronium')) doseItem('succinylcholine', 'Paralytic dose', 4, true); else doseItem('rocuronium', 'Paralytic dose', 4, true);
  add('Waited for full relaxation before laryngoscopy', 5, !has('intubAttempt') ? 0 : (before('tof0', e.intubAttempt) ? 5 : S.snap.tofAtAttempt === 0 ? 2.5 : 0), S.snap.tofAtAttempt === 0 ? 'The patient was relaxed, but you did not check the train-of-four first.' : `Train-of-four was ${S.snap.tofAtAttempt == null ? 'never checked' : S.snap.tofAtAttempt + ' of 4'} at your first attempt.`);
  add('Intubated on the first attempt', 4, !has('intub') ? 0 : S.failed === 0 ? 4 : 1.5, has('intub') ? `${S.failed} failed attempt${S.failed === 1 ? '' : 's'} first.` : 'The airway was never secured.', !has('intub'));
  add('Cuff inflated, tube secured', 3, (has('cuff') ? 1.5 : 0) + (has('secure') ? 1.5 : 0), 'Inflate the cuff and tape the tube.');
  add('Confirmed tube placement', 6, !has('confirm') ? 0 : (e.vent != null && e.vent < e.confirm ? 3 : 6), has('confirm') ? 'Confirm with CO2 and breath sounds before you switch to the ventilator.' : 'Never confirmed with CO2, breath sounds and chest rise.', true);
  const M = S.snap.maint || maintSnap(), tvk = M.tv * 1000 / pt.ibw, onVent = M.onVent, co2ok = M.etco2 >= 33 && M.etco2 <= 47;
  add('Ventilator set for this patient', 7, !onVent ? 0 : (tvk >= 5.9 && tvk <= 8.1 ? 4 : tvk >= 5 && tvk <= 9 ? 2 : 0) + (M.peep >= 4 && M.peep <= 8 ? 1.5 : 0) + (co2ok ? 1.5 : 0), onVent ? `Tidal volume ${Math.round(M.tv * 1000)} mL is ${r1(tvk)} mL/kg of ideal weight (${Math.round(pt.ibw)} kg); aim for 6–8. PEEP ${M.peep}. End-tidal CO2 ${Math.round(M.etco2)}.` : 'The patient was never put on the ventilator.', true);
  // Awake and paralysed before the tube (the propofol wore off, or was too little) counts here too, not only a late vapor.
  const ap = S.awakePar || 0, asleep = !has('intub') ? 0 : M.awareT < 15 ? (M.mac >= 0.6 ? 7 : 4) : M.awareT < 60 ? 3 : 0;
  add('Kept the patient asleep (anesthetic on in time)', 7, ap < 5 ? asleep : Math.min(asleep, ap < 15 ? 5 : ap < 60 ? 3 : 1), ap >= 5 ? `Awake and paralysed for ${Math.round(ap)} s: the propofol wore off, or was too little, before the gas took over. Keep the time from propofol to vapor short, and top up if it drags.` : M.awareT >= 15 ? `Paralysed with too little anesthetic for ${Math.round(M.awareT)} s: a risk of awareness. Start the vapor as soon as the tube is confirmed.` : `End-tidal agent is only ${r1(M.mac)} MAC. Aim for about 0.8–1.2.`, true);
  const fgf = M.fgf;
  add('Fresh gas turned down for maintenance', 3, !onVent ? 0 : (fgf <= 3.05 ? 2 : 0) + ((M.fio2 || 100) < 90 || (M.mix != null && M.mix < 0.9) ? 1 : 0), `Fresh gas ${r1(fgf)} L/min, FiO2 ${Math.round(M.fio2 || 0)}%. About 2 L/min with some air is typical.`);   // air in the fresh gas counts as soon as it is set: the measured percent takes minutes to follow at low flow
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
  if (S.compDone) for (const i of S.compDone.items) items.push({ ...i, label: c && c.id === c0.id ? i.label.replace(':', ' (at induction):') : i.label });
  if (S.wake) { const w = S.wake, x = w.snap, m = d.sex === 'M', sum = (k, all) => pt.given.filter(v => v.drug === k && v.t >= w.pt0 && (all || w.outPt == null || v.t <= w.outPt)).reduce((s, v) => s + v.amount, 0), sug = sum('sugammadex'), neo = sum('neostigmine'), gly = sum('glycopyrrolate'), n0 = w.nRev == null ? w.n0 : w.nRev, need = n0 >= 2 ? 2 : 4, late = sum('sugammadex', 1) + sum('neostigmine', 1) > 0;
    add('Emergence: antiemetic before the end', 2, sum('ondansetron') >= 4 ? 2 : 0, 'Ondansetron 4 mg near the end of the case.');
    add('Emergence: twitch check before reversal', 3, w.tofAt != null && (w.revAt == null || w.tofAt <= w.revAt) ? 3 : 0, 'The twitch count decides which reversal drug works, and how much.');
    let rv = late ? 1 : 0, rn = late ? 'Reversal came only after the tube was out.' : 'No reversal was given.';
    if (sug > 0) { const mk = sug / d.wt; rv = mk >= need * 0.9 && mk <= (need === 2 ? 4.4 : 8.8) ? 6 : 2; rn = `With ${n0} of 4 twitches: sugammadex ${need} mg/kg of actual weight, ${Math.round(need * d.wt)} mg. You gave ${sug} mg.`; }
    else if (neo > 0) { const mk = neo / d.wt, okDose = mk >= 0.029 && mk <= 0.072 && neo <= 5.01, okGly = gly >= neo * 0.15; rv = n0 < 2 ? 1 : okDose && okGly ? 6 : okDose ? 3 : 2;
      rn = n0 < 2 ? `Neostigmine cannot reverse a block with ${n0} of 4 twitches. Sugammadex 4 mg/kg does.` : !okGly ? 'Give glycopyrrolate 0.2 mg with each 1 mg of neostigmine, or the heart rate falls.' : `Neostigmine 0.03–0.07 mg/kg, 5 mg at most. You gave ${neo} mg.`; }
    add('Emergence: reversal drug and dose', 6, rv, rn);
    add('Emergence: never awake while paralysed', 4, (w.aware || 0) < 5 ? 4 : w.aware < 30 ? 2 : 0, 'Reverse the block before the agent wears off. Awake and unable to move is terrifying.');
    if (!x) add('Emergence: tube out with the patient awake', 8, 0, 'The tube was never taken out.', true);
    else {
      add('Emergence: agent off and 100% oxygen before extubation', 3, (x.vap === 0 ? 1 : 0) + (x.o2 >= 6 ? 1 : 0) + (x.fio2 >= 85 ? 1 : 0), 'Vaporizer off, oxygen at 8–10 L/min, air off.');
      add('Emergence: suctioned the mouth first', 3, x.suction ? 3 : 0, 'What pools above the cuff runs onto the cords when the tube comes out.');
      add('Emergence: tube out with the patient awake', 8, x.conscious && x.commands ? 8 : x.conscious ? 5 : 0, x.stage2 ? 'Taken out between asleep and awake, when the cords are most irritable. They clamped shut.' : x.conscious ? `Awake, but you did not check that ${m ? 'he' : 'she'} follows commands.` : 'Taken out deep: no airway reflexes and little drive to breathe. That needs a reason and a plan.', !x.conscious);
      add('Emergence: train-of-four ratio 0.9 or more at extubation', 6, x.ratio >= 0.9 ? (x.tofOK ? 6 : 4) : 0, x.ratio >= 0.9 ? 'The block had gone, but you did not confirm it with a twitch check after reversal.' : `The ratio was ${x.ratio.toFixed(2)}. Residual block means a weak cough, a floppy airway and low oxygen in recovery.`, x.ratio < 0.7);
      add('Emergence: breathing without help before extubation', 4, x.spont ? 4 : 0, 'Switch to the bag with the APL open and see regular breaths with CO2 first.');
      add('Emergence: cuff down before the tube came out', 3, x.cuffDown ? 3 : 0, 'A full cuff dragged through the cords injures them.');
      add('Emergence: oxygen by mask afterwards', 2, (w.maskOff || 0) < 10 ? 2 : 0, 'Keep the mask on with oxygen until the patient is settled.');
    }
  }
  if (S.flags.pulledGood) items.push({ label: 'Removed a correctly placed tube', pts: 0, got: -5, note: 'CO2 was there on every breath. Check before you pull.', crit: false });
  if (S.fault) { const dt = S.fault.fixedAt == null ? null : S.fault.fixedAt - S.fault.t0; add('Machine fault found and fixed: ' + S.fault.f.name, 8, dt == null ? 0 : dt < 90 ? 8 : 5, dt == null ? 'Not fixed. ' + S.fault.f.teach : `Fixed after ${Math.round(dt)} s. ` + S.fault.f.teach); }
  if (S.bigDose.length) items.push({ label: 'Dose far above the usual range', pts: 0, got: -5, note: S.bigDose.map(b => `${DRUGS[b.drug].name} ${b.amount} ${DRUGS[b.drug].unit}`).join(', ') + '. Check for a tenfold error before you push.', crit: false });
  if (sim.arrested) items.push({ label: 'Patient arrested', pts: 0, got: -20, note: 'Prolonged hypoxia led to cardiac arrest.', crit: true });
  if (S.drill) { const keep = items.filter(i => i.pts === 0 || S.drill.keep.test(i.label)); items.length = 0; items.push(...keep); }
  const max = items.reduce((a, i) => a + i.pts, 0), got = Math.max(0, items.reduce((a, i) => a + i.got, 0)), pct = Math.round(got / max * 100), crits = items.filter(i => i.crit);
  const pass = pct >= 80 && !crits.length, letter = !pass && crits.length ? 'F' : pct >= 90 ? 'A' : pct >= 80 ? 'B' : pct >= 70 ? 'C' : 'F';
  return { items, pct, pass, letter, crits };
}
function finish() {
  if (!S || S.over) return; S.over = true; const graded = S.mode !== 'demo' && !S.fromScript && !S.drill; $('lscope').hidden = true; document.body.classList.remove('scoping'); closeMore(); S.hold = null; S.laryng = null; S.steth = null; $('tray').innerHTML = ''; sfx.suction(false); S.busy = null; $('busy').hidden = true; $('endCard').hidden = true; sim.squeeze = false; S.autoBag = false; closePanel(); closeMachine(); $('caption').hidden = true;
  const r = score(), e = S.ev, pt = S.pt, key = bk(S.drill ? 'orsim-drill-' + S.drill.id : 'orsim-best-' + S.def.id); if (S.mode !== 'demo') { try { const b = +localStorage.getItem(key) || 0; if (r.pct > b) localStorage.setItem(key, r.pct); } catch (x) { /* storage unavailable */ } }
  const lost = r.items.filter(i => i.got < i.pts || i.got < 0).sort((a, b) => (b.crit - a.crit) || ((b.pts - b.got) - (a.pts - a.got)));
  const stat = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
  const drillFor = i => !S.drill && S.mode !== 'demo' && (DRILLS.find(x => !x.comp && (x.link || x.keep).test(i.label)) || DRILLS.find(x => x.comp && S.comp && x.comp === S.comp.id && x.keep.test(i.label)));
  // One "what next" button, right under the advice: the drill for the biggest miss, or the next step up after a pass.
  const fresh = { machine: $('machPick').value, fault: false, comp: 'none', full: false }, dTop = lost.length ? drillFor(lost[0]) : null, pi = PATIENTS.indexOf(S.def), nd = S.drill ? DRILLS[DRILLS.indexOf(S.drill) + 1] : null;
  const next = S.mode === 'demo' ? null : S.drill ? (r.pct < 80 ? null : nd ? ['Next: ' + nd.name.toLowerCase() + ' drill', () => startDrill(nd.id)] : ['Next: a whole case', () => newCase(S.def, 'guided', fresh)])
    : !r.pass ? (dTop ? ['Next: practice ' + dTop.name.toLowerCase(), () => startDrill(dTop.id)] : null) : S.mode === 'guided' ? ['Next: the same case in Test mode', () => newCase(S.def, 'exam', S.opts)] : PATIENTS[pi + 1] ? ['Next: ' + PATIENTS[pi + 1].name, () => { pick.pt = PATIENTS[pi + 1]; newCase(pick.pt, S.mode, S.opts); }] : null;
  $('debriefCard').innerHTML = `<p class="printonly">OR Sim debrief · ${new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })} · Name: ______________________</p><div class="grade ${r.pass ? 'pass' : 'fail'}"><div class="g">${r.letter}</div><div><h2>${r.pass ? 'Pass' : 'Not yet'} · ${r.pct}%</h2><p>${S.def.name}, ${S.def.proc.toLowerCase()}${S.drill ? ' · drill: ' + S.drill.name.toLowerCase() : S.mode === 'demo' ? ' · demonstration run' : S.mode === 'exam' ? ' · test mode' : ' · guided mode'}</p><p>${r.crits.length ? 'Critical steps missed: ' + r.crits.map(c => c.label.toLowerCase()).join('; ') + '.' : r.pass ? 'No critical steps missed.' : 'No critical steps missed, but 80% is the pass mark.'}</p></div></div>
  <div class="stats">${stat(Math.round(S.minSpo2) + '%', 'lowest SpO2')}${stat(Math.round(pt.minMap), 'lowest mean pressure')}${S.wake ? stat(S.wake.snap ? Math.round(S.wake.snap.ratio * 100) + '%' : '--', 'twitch ratio at tube out') + stat(fmtT(sim.t - S.wake.t0), (S.drill ? 'drill' : 'wake-up') + ', case clock') : stat(e.intub != null && e.d_propofol != null ? fmtT(e.intub - e.d_propofol) : '--', 'propofol to tube, case clock') + stat(fmtT(sim.t), 'case clock at the end')}</div>
  ${S.comp && S.comp.t0 != null ? `<h3>The complication: ${COMPS[S.comp.id].name.toLowerCase().replace('after induction', S.comp.wake ? 'at extubation' : 'after induction')}</h3><p>${COMPS[S.comp.id].what} ${COMPS[S.comp.id].teach}</p>` : ''}
  ${lost.length ? '<h3>What to do differently</h3><ol class="improve">' + lost.slice(0, 6).map(i => { const d = drillFor(i); return `<li class="${i.crit ? 'crit' : ''}"><b>${i.label}.</b> ${i.note}${d ? ` <button class="mini" data-drill="${d.id}">Practice ${d.name.toLowerCase()}</button>` : ''}</li>`; }).join('') + '</ol>' : `<h3>Clean run</h3><p>Nothing to fix.${S.drill ? '' : ' Next step up: Test mode, a harder patient or a complication.'}</p>`}
  <div class="row nextrow"><button class="primary big" id="again">Run it again</button>${next ? `<button class="big" id="nextBtn">${next[0]}</button>` : ''}</div>
  <div id="savedNote" class="saved"></div>
  <details class="more" id="sheetFold"${innerWidth > 760 ? ' open' : ''}><summary>Full score sheet</summary><table class="sc">${r.items.map(i => `<tr class="${i.got >= i.pts && i.pts > 0 ? 'ok' : i.got > 0 ? 'part' : 'miss'}"><td>${i.got >= i.pts && i.pts > 0 ? '✓' : i.got > 0 ? '◐' : '✗'}</td><td>${i.label}${i.note ? '<small>' + i.note + '</small>' : ''}</td><td>${r1(i.got)} / ${i.pts}</td></tr>`).join('')}</table>
  <h3>Timeline (case clock)</h3><div class="tl">${S.log.map(l => `<div class="${l.cls || ''}">${fmtT(l.t)} · ${l.text}</div>`).join('')}</div></details>
  <div class="row"><button id="change">Change patient or mode</button><button id="printBtn">Print or save as PDF</button><span class="grow"></span><button id="fbBtn2" class="quiet">Send feedback</button></div>
  <p class="fine">Times are on the case clock, which runs faster than a real clock whenever you speed the case up. Scoring follows a standard adult induction sequence and common teaching dose ranges. It has not been reviewed by a practising anesthesia provider. Your program's rubric and your preceptor come first.</p>`;
  $('debriefCard').querySelectorAll('[data-drill]').forEach(b => { b.onclick = () => startDrill(b.dataset.drill); }); $('debrief').hidden = false; $('debrief').scrollTop = 0; $('again').onclick = () => S.drill ? startDrill(S.drill.id) : newCase(S.def, S.mode === 'demo' ? 'guided' : S.mode, S.opts); $('change').onclick = showStart; $('printBtn').onclick = () => { $('sheetFold').open = true; window.print(); };
  if (next) $('nextBtn').onclick = next[1];
  $('fbBtn2').onclick = () => PF.openFeedback({ patient: S.def.id, mode: S.mode, comp: S.comp ? S.comp.id : null, pct: r.pct });
  PF.track(S.drill ? 'drill_finish' : 'case_finish', { drill: S.drill ? S.drill.id : null, patient: S.def.id, mode: S.mode, comp: S.comp ? S.comp.id : null, pct: r.pct, pass: r.pass, sec: Math.round(sim.t) });
  if (graded) {
    const note = $('savedNote'), def = S.def, shown = where => { if (S.def !== def || !S.over || !$('savedNote')) return; if (where === 'none') { note.textContent = 'Not saved. This browser is blocking storage.'; return; } if (where === 'account') note.innerHTML = 'Saved to your account. <a href="progress.html">See your progress</a>'; else if (PF.currentUser()) note.textContent = 'Saved on this device. It will be copied to your account when the connection is back.'; else { note.innerHTML = 'Saved on this device only. <button id="keepBtn" class="primary">Create a free account to keep it</button> <a href="progress.html">See your progress</a>'; $('keepBtn').onclick = () => PF.openAccount('signup'); } };
    PF.saveAttempt({ patient: (S.opts && S.opts.full && S.wake && !S.drill ? 'long:' : '') + def.id, mode: S.mode, comp: compId(), fault: !!(S.opts && S.opts.fault), machine: S.opts && S.opts.machine, pct: r.pct, letter: r.letter, passed: r.pass, case_seconds: sim.t, min_spo2: S.minSpo2, items: r.items }).then(res => { shown(res.where); if (res.where !== 'account') { const off = PF.onAuth(u => { if (!u) return; off(); shown(PF.isSynced(res.id) ? 'account' : 'device'); }); } }).catch(() => {});
  }
}

// ---------------------------------------------------------------- practice drills: one part of the case
// `to` is how far the case is run for you (correctly) before you take over. `keep` picks the score lines that count.
const DRILLS = [
  { id: 'setup', name: 'Set up the room', sub: 'Suction, scope, tube', to: null, keep: /chart|equipment/i, done: () => has('chart') && has('suction') && has('scope') && has('tubeReady') },
  { id: 'preop', name: 'Pre-op check', sub: 'ID, airway, monitors', to: 'kit', keep: /Identified|allergies|Airway exam|Monitors|Ramped/, done: () => has('id') && has('allergy') && has('airwayExam') && has('iv') && has('monitors') && (!S.def.ramp || has('position')) && S.pt.nibp.sys != null },
  { id: 'induce', name: 'Induction', sub: 'Oxygen, doses, mask', to: 'monitors', keep: /Preoxygenated|Opioid|Induction dose|asleep; eyes|Proved mask|Paralytic dose|saturation|Blood pressure/, done: () => has('mv') && (has('d_rocuronium') || has('d_succinylcholine')) && has('tof0') },
  { id: 'tube', name: 'Intubation', sub: 'Scope, tube, listen, tape', to: 'relaxed', keep: /Intubated|Cuff inflated|Confirmed tube|saturation/, done: () => has('confirm') && has('secure') && has('cuff') },
  { id: 'vent', name: 'Maintenance', sub: 'Ventilator, vapor, antibiotic', to: 'secured', keep: /Ventilator|Kept the patient asleep|Fresh gas|Antibiotic|Blood pressure|saturation/, done: null },
  { id: 'wake', name: 'Wake-up', sub: 'Reverse, extubate', to: 'maint', keep: /Emergence|Laryngospasm|saturation/, link: /Emergence/, done: null },
  { id: 'spasm', name: 'Laryngospasm', sub: 'Emergency', comp: 'spasm', to: 'asleep', keep: /Laryngospasm|saturation/, done: () => S.comp.endAt != null },
  { id: 'cantvent', name: 'Cannot ventilate', sub: 'Emergency', comp: 'cantvent', to: 'asleep', keep: /Difficult mask|saturation/, done: () => has('mv') },
  { id: 'eso', name: 'Wrong-place tube', sub: 'Emergency', comp: 'eso', to: 'relaxed', keep: /Esophageal|Confirmed tube|saturation/, done: () => has('confirm') && has('secure') },
];
const STAGES = ['kit', 'preop', 'monitors', 'preox', 'asleep', 'relaxed', 'tubed', 'secured', 'maint'];
function prep(stage) {
  if (!stage) return; S.quiet = true; const d = S.def, pt = S.pt, r5 = n => Math.round(n / 5) * 5; let n = 0;
  const run = (fn, max) => { for (let i = 0; i < max / 0.02 && !fn() && !S.over; i++) { tick(0.02); if (++n % 500 === 0 && pt.nibp.map != null && pt.map < 62 && pt.Ce.phenylephrine < 30) pt.give('phenylephrine', 100); } };
  const fent = Math.min(150, Math.round(1.5 * pt.doseWt('fentanyl') / 25) * 25), prop = r5((elderly(d) ? 1.2 : 2) * pt.doseWt('propofol')), roc = r5(0.7 * pt.doseWt('rocuronium'));
  const steps = {
    kit() { A.chart(); A.suction(); A.scope(); A.tube(d.sex === 'M' ? '7.5' : '7.0'); }, preop() { A.id(); A.allergy(); A.airwayExam(); A.iv(); if (d.ramp) A.position(); },
    monitors() { A.monitors(); run(() => pt.nibp.sys != null, 90); }, preox() { sim.o2Flow = 10; sim.apl = 0; A.mask(); run(() => has('preox'), 400); },
    asleep() { A.give('fentanyl', fent); run(() => false, 20); A.give('propofol', prop); run(() => !pt.conscious, 120); A.loc(); A.tape(); },
    relaxed() { sim.apl = 20; A.jaw(); S.autoBag = true; run(() => has('mv'), 60); A.give('rocuronium', roc); run(() => pt.tof === 0, 300); A.tof(); S.autoBag = false; sim.squeeze = false; },
    tubed() { A.intubate(); run(() => S.intubated && !S.laryng, 60); A.cuff(); }, secured() { S.autoBag = true; run(() => S.tubeBreaths >= 2, 30); A.confirm(); A.secure(); S.autoBag = false; sim.squeeze = false; },
    // an hour later: on the ventilator at about 1 MAC, induction drugs gone, the paralytic partly worn off (how far depends on the patient)
    maint() { mark('vent'); mark('volatile'); mark('incision'); S.incisionAt = null; A.give('cefazolin', range('cefazolin').lo);
      Object.assign(sim, { mode: 'vent', tv: Math.round(7 * pt.ibw / 25) * 25 / 1000, rr: 12, peep: 5, o2Flow: 1, airFlow: 1, n2oFlow: 0, vapDial: 2 }); sim.lung.agent = 0.019; sim.insp.agent = 0.02; sim.exp.agent = 0.019; sim.body.agent = 0.0165;
      hourLater(); pt.surg = 0.4; pt.nibp.interval = 150;
      run(() => false, 75); S.tofSeen = null; S.minSpo2 = Math.min(100, sim.spo2); S.wake = { t0: sim.t, pt0: pt.t, n0: pt.tof }; },
  };
  for (const st of STAGES) { steps[st](); if (st === stage) break; }
  S.quiet = false; S.log = []; S.mouthT = -9; S.station = null; ui.twitch = null; $('bubble').hidden = true; hud.reset();
}
function startDrill(id) {
  const dr = DRILLS.find(x => x.id === id); if (!dr || !room) return; PF.track('drill_start', { drill: id, patient: pick.pt.id });
  newCase(pick.pt, 'guided', { machine: $('machPick').value, fault: false, comp: dr.comp || 'none', drill: id }); S.drill = dr; prep(dr.to);
  say({ setup: 'Nothing is checked yet. Chart first, then the airway cart.', preop: 'Your equipment is ready. The patient is waiting.', induce: 'Monitors are on. Preoxygenate, then induce.', tube: 'Asleep, relaxed, 0 of 4 twitches. Your turn.', vent: 'The tube is in and confirmed. Set up the machine.', spasm: 'The patient has just gone to sleep. Start mask ventilation.', cantvent: 'The patient has just gone to sleep. Start mask ventilation.', eso: 'Asleep, relaxed, 0 of 4 twitches. Intubate.', wake: `Surgeon: 'Last stitches going in. Start waking ${pick.pt.sex === 'M' ? 'him' : 'her'} up.'` }[id]);
  if (dr.comp === 'spasm' || dr.comp === 'cantvent') { sim.apl = 20; S.jaw = false; }
  if (dr.to) openStation(id === 'vent' ? 'machine' : 'patient'); refresh();
}

// ---------------------------------------------------------------- start screen
function showStart() {
  $('busy').hidden = true; $('endCard').hidden = true; sfx.suction(false); $('debrief').hidden = true; $('start').hidden = false; behindStart(true); $('menu').hidden = true; const w = $('ptPick'); w.innerHTML = '';
  const best = k => { try { return +localStorage.getItem(bk(k)) || 0; } catch (x) { return 0; } };
  PATIENTS.forEach(p => { const b0 = best('orsim-best-' + p.id), b = el('button', p === pick.pt ? 'on' : '', `<b>${p.name}</b><span>${p.age} ${p.sex}, ${p.wt} kg. ${p.blurb}${b0 ? ' Best: ' + b0 + '%.' : ''}</span>`); b.onclick = () => { pick.pt = p; showStart(); }; w.appendChild(b); });
  if (!room) { w.innerHTML = '<p class="boot fail">This browser cannot draw the 3D room (WebGL is off or not supported). Try a current Chrome, Safari or Edge.</p>'; document.body.classList.add('no3d'); }
  const dw = $('drillPick'); dw.innerHTML = ''; DRILLS.forEach(dr => { const b0 = best('orsim-drill-' + dr.id), b = el('button', '', `${b0 ? '<em>' + b0 + '%</em>' : ''}<b>${dr.name}</b><span>${dr.sub}</span>`); b.onclick = () => startDrill(dr.id); dw.appendChild(b); });
}
document.querySelectorAll('#modePick button').forEach(b => b.onclick = () => { pick.mode = b.dataset.m; document.querySelectorAll('#modePick button').forEach(x => x.classList.toggle('on', x === b)); });
const begin = mode => { if (!room) return showStart(); PF.track('case_start', { patient: pick.pt.id, mode: mode || pick.mode, comp: $('compPick').value }); return newCase(mode === 'demo' && pick.pt.rsi ? PATIENTS[0] : pick.pt, mode || pick.mode, { machine: $('machPick').value, fault: $('faultOpt').checked, comp: $('compPick').value, full: $('fullOpt').checked && mode !== 'demo' }); };
$('go').onclick = () => { sfx.wake(); begin(); }; $('demoBtn').onclick = () => begin('demo');
PF.mountChip($('acct')); PF.track('sim_open'); $('fbBtn').onclick = () => PF.openFeedback({ screen: 'start' });
$('startTour').onclick = () => { begin('guided'); startTour(); };
const menu = $('menu'), shut = () => { menu.hidden = true; $('menuOpen').setAttribute('aria-expanded', 'false'); };
$('menuOpen').onclick = e => { e.stopPropagation(); menu.hidden = !menu.hidden; $('menuOpen').setAttribute('aria-expanded', String(!menu.hidden)); $('soundBtn').textContent = 'Sound: ' + (sfx.on ? 'on' : 'off'); };
document.addEventListener('pointerdown', e => { if (!menu.hidden && !menu.contains(e.target) && e.target !== $('menuOpen')) shut(); const m = $('more'); if (m && !m.contains(e.target) && !e.target.closest('#tray')) closeMore(); });
$('menuBtn').onclick = () => { shut(); showStart(); }; $('finishBtn').onclick = () => { shut(); if (S && !S.over) finish(); };
$('restartBtn').onclick = () => { shut(); if (!S) return; if (S.drill) startDrill(S.drill.id); else newCase(S.def, S.mode, S.opts); };
$('tourBtn').onclick = () => { shut(); if (!S || S.over) begin('guided'); startTour(); };
$('soundBtn').onclick = () => { $('soundBtn').textContent = 'Sound: ' + (sfx.toggle() ? 'on' : 'off'); };
$('fbBtn3').onclick = () => { shut(); PF.openFeedback({ screen: 'case', patient: S && S.def.id }); };
$('panelClose').onclick = leave;
$('endGo').onclick = () => { if (S && !S.over) finish(); };
// Leaving the machine mid-wait, or on the way to a sheet, lands at the patient rather than in the empty room.
$('machineClose').onclick = () => { const h = ui.hint, to = h && h.st && h.st !== 'machine' && !SHEET[h.st] ? h.st : ui.back; closeMachine(); if (to && S && !S.over) openStation(to); else if (room) room.flyTo(null); renderTray(); };
$('fixBtn').onclick = () => { const f = $('fixList'); f.hidden = !f.hidden; if (!f.hidden) { f.innerHTML = ''; const amb = el('button', '', sim.ambu ? 'Return patient to the circuit' : 'Rescue: self-inflating bag + backup O2'); amb.onclick = () => { sim.ambu = !sim.ambu; say(sim.ambu ? 'Ventilating with the self-inflating bag and backup oxygen.' : 'Patient back on the circuit.'); f.hidden = true; }; f.appendChild(amb);
  ACTIONS.forEach(a => { const b = el('button', '', a.label); b.onclick = () => { const hit = a.run(sim); say(hit ? a.label + ': that was the problem.' : a.label + ': nothing wrong there.', hit ? 'good' : ''); f.hidden = true; }; f.appendChild(b); }); } };
document.querySelectorAll('#speed button').forEach(b => b.onclick = () => { if (!S || S.laryng) return; S.speed = +b.dataset.s; document.querySelectorAll('#speed button').forEach(x => x.classList.toggle('on', x === b)); });
document.querySelectorAll('#dock button').forEach(b => b.onclick = () => { sfx.wake(); openStation(b.dataset.st); });
$('hint').onclick = () => { const h = ui.hint; if (!h) return; if (h.st && h.st !== S.station) return openStation(h.st); const w = $('why'); if (h.why) { w.textContent = h.why; w.hidden = !w.hidden; } };
// A phone must never zoom the page: a double tap or pinch on the room strands people in a zoomed view.
document.addEventListener('gesturestart', e => e.preventDefault()); document.addEventListener('dblclick', e => e.preventDefault(), { passive: false });

// ---------------------------------------------------------------- 3D room and labels
const labels = {};
try {
  if (new URLSearchParams(location.search).has('no3d')) throw new Error('3D off by request');
  room = createRoom($('scene'), { onPick: id => { if (S && S.station === id && !SHEET[id]) return; openStation(id); }, onProp: id => S && S.station === 'airway' ? pickUp(id) : false, onHover: id => { for (const k in labels) labels[k].classList.toggle('hover', k === id); } });
  for (const id in STN) { const l = el('div', 'lab', STN[id]); l.onclick = () => openStation(id); $('labels').appendChild(l); labels[id] = l; }
  window.__room = room;
} catch (err) { console.warn('3D view unavailable.', err); room = null; $('scene').style.display = 'none'; }

// ---------------------------------------------------------------- tour (spotlight walkthrough)
const TOUR = [
  [null, 'You are the anesthesia provider', 'Get this patient safely asleep, secure the airway, and keep them stable until incision. Drag to look around the room.'],
  ['#dock', 'Five places to work', 'Chart, patient, drugs, airway cart, machine. Tap one here, or tap the thing itself in the room.'],
  ['#hint', 'Your next step', 'The yellow bar always says what to do next. Tap it to go there. Test mode hides it.'],
  ['lab:airway', 'Check your equipment', 'Pick up each item and test it: thumb over the suction, snap the blade open, inflate the cuff.'],
  ['lab:patient', 'Hands on the patient', 'Tap the dots: ID band, finger probe, leads, cuff, mask, eyes. Later you lift the laryngoscope yourself and listen to the chest.'],
  ['lab:drugs', 'Drugs', 'Type the dose and push. In Test mode nothing stops a wrong dose.'],
  ['lab:machine', 'The machine', 'Oxygen flow, the bag and APL valve, the ventilator and the vaporizer.'],
  ['#hud', 'The monitor', 'Each number wakes up when you attach its sensor. Oxygen in and out sits under CO2.'],
  ['#speed', 'Time', 'The case runs in real time. Speed it up while you wait; Guided drops back to 1× by itself.'],
  ['#menuOpen', 'Menu', 'Restart, end the case for your grade, or switch patient and mode.'],
];
let tourI = -1, tourDir = 1;
function startTour() { if (!room) return; leave(); closeMachine(); tourI = 0; tourDir = 1; showTour(); }
// Where a tour step points. Station steps light up the object in the room (label plus the space under it);
// if that is off screen or hidden they fall back to the station's button in the bar.
function tourRect(sel) {
  if (!sel) return null;
  const box = n => { if (!n) return null; const r = n.getBoundingClientRect(); return r.width > 2 && r.height > 2 && r.right > 4 && r.bottom > 4 && r.left < innerWidth - 4 && r.top < innerHeight - 4 ? r : null; };
  if (sel.startsWith('lab:')) { const id = sel.slice(4), sb = room && room.screenBox && !document.body.classList.contains('at-machine') ? room.screenBox(id) : null;
    if (sb) { const hb = $('hud').getBoundingClientRect(), bt = $('bottom').getBoundingClientRect(), L = Math.max(6, sb.left - 10), T = Math.max(hb.width > innerWidth * 0.6 ? hb.bottom + 6 : 48, sb.top - 34), R = Math.min(innerWidth - 6, sb.right + 10), B = Math.min(bt.top - 6, sb.bottom + 10), full = (sb.right - sb.left) * (sb.bottom - sb.top);
      if (R - L > 60 && B - T > 60 && (R - L) * (B - T) > full * 0.45) return { left: L, top: T, width: R - L, height: B - T }; }
    const b = box(document.querySelector(`#dock button[data-st="${id}"]`)); return b ? { left: b.left - 4, top: b.top - 4, width: b.width + 8, height: b.height + 8 } : null; }
  const r = box(document.querySelector(sel)); return r ? { left: r.left - 6, top: r.top - 6, width: r.width + 12, height: r.height + 12 } : null;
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
  // skip a step whose target is not on screen (for example the yellow bar in exam mode)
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
  const go = st => { if (!live()) return; if (st === 'machine') { leave(); room && room.flyTo('machine'); } else if (st === 'head' || st === 'patient') { if (S.station !== 'patient') openStation('patient'); S.pview = st; room && room.flyTo(st, 0.8); } else if (st && S.station !== st) openStation(st); };
  const cap = async (title, text, st, ms = 3200) => { if (!live()) return; $('caption').hidden = false; $('caption').innerHTML = `<b>${title}</b>${text}`; go(st); await sleep(ms); };
  const d = S.def, pt = S.pt, w = n => Math.round(n / 5) * 5, speed = s => { S.speed = s; document.querySelectorAll('#speed button').forEach(x => x.classList.toggle('on', +x.dataset.s === s)); }, P = room && room.props;
  const prop = w((elderly(d) ? 1.2 : 2) * pt.doseWt('propofol')), fent = Math.min(150, Math.round(1.5 * pt.doseWt('fentanyl') / 25) * 25), roc = w(0.7 * pt.doseWt('rocuronium')), tv = Math.round(7 * pt.ibw / 10) * 10, size = d.sex === 'M' ? '7.5' : '7.0';
  await cap('Chart', `${d.name}, ${d.age}, ${d.wt} kg. ${d.allergies}. Ideal weight ${Math.round(pt.ibw)} kg, so tidal volume will be about ${tv} mL.`, 'chart', 4200);
  await cap('Airway cart', 'Test everything before any drug. Suction first: thumb over the tip, the needle climbs.', 'airway', 1300);
  if (P && live()) { S.hold = { id: 'yank', step: 1 }; P.gauge(0.16); await sleep(1100); P.gauge(0.9); await sleep(1100); P.gauge(0.16); } act('suction'); await sleep(500); S.hold = null; await sleep(700);
  await cap('Laryngoscope', 'Snap the blade open. A bright white light, or you swap the handle.', 'airway', 300);
  if (P && live()) { S.hold = { id: 'scope', step: 1 }; await sleep(900); P.bright(1); P.set('scope', 'open', 1); P.set('scope', 'light', 1); await sleep(1300); } act('scope'); await sleep(600); if (P) { P.set('scope', 'open', 0); P.set('scope', 'light', 0); } S.hold = null; await sleep(700);
  await cap('Tube', `Size ${size}. Inflate the cuff to check it holds, deflate, load the stylet.`, 'airway', 300);
  if (P && live()) { const id = 'tube' + size; S.hold = { id, step: 1 }; await sleep(900); P.syringeOn(id, true); P.plunger(1); P.set(id, 'cuff', 1); await sleep(1100); P.plunger(0); P.set(id, 'cuff', 0); await sleep(600); P.syringeOn(id, false); P.set(id, 'stylet', 1); await sleep(700); } act('tube', size); await sleep(500); S.hold = null; await sleep(600);
  await cap('Patient', 'Check the band, ask about allergies and fasting, look in the mouth, flush the IV.', 'patient', 1200); act('id'); await sleep(1400); act('allergy'); await sleep(2200); act('airwayExam'); await sleep(1500); act('iv'); if (d.ramp) { await sleep(800); act('position'); } await sleep(1000);
  await cap('Monitors first', 'Finger probe, ECG leads, blood pressure cuff. Each number wakes up as its sensor goes on.', 'patient', 900); act('probe'); await sleep(1100); act('ecg'); await sleep(1100); act('cuffOn'); speed(2); await until(() => pt.nibp.sys != null); speed(1);
  await cap('Machine', 'Oxygen to 10 L/min, APL valve open, switch on Bag.', 'machine', 2400); sim.o2Flow = 10; sim.apl = 0;
  await cap('Preoxygenate', 'Mask on with a tight seal. Watch oxygen out climb past 85. That reserve keeps the patient safe while they are not breathing.', 'head', 1400); act('mask'); speed(4); await until(() => has('preox')); speed(1);
  await cap('Opioid', `Fentanyl ${fent} mcg first, to blunt the response to laryngoscopy.`, 'drugs', 2000); act('give', 'fentanyl', fent); await sleep(2200);
  await cap('Induction', `Propofol ${prop} mg${elderly(d) ? ', a smaller dose for an older patient' : ''}. Expect apnea and a drop in pressure.`, 'drugs', 2000); act('give', 'propofol', prop); go('head'); speed(2); await until(() => !pt.conscious); speed(1);
  await cap('Asleep?', 'No lash reflex. Tape the eyes.', 'head', 1300); act('loc'); await sleep(1000); act('tape');
  await cap('Can I ventilate?', 'APL to 20, lift the jaw, squeeze the bag. Chest rise and CO2 prove it. Only now is it safe to paralyse.', 'head', 1200); sim.apl = 20; act('jaw'); S.autoBag = true; speed(2); await until(() => has('mv')); speed(1);
  await cap('Paralytic', `Rocuronium ${roc} mg. Keep ventilating while it works.`, 'drugs', 2000); act('give', 'rocuronium', roc); go('patient'); speed(4); await until(() => pt.tof === 0); speed(1);
  await cap('Twitches', 'Four pulses to the wrist, no thumb movement: 0 of 4.', 'patient', 1200); act('tof'); await sleep(2400); S.autoBag = false; sim.squeeze = false;
  await cap('Intubate', 'Blade in, lift along the handle, cords in view, tube through.', 'head', 900); act('intubate'); await until(() => S.intubated && !S.laryng);
  await cap('Confirm', 'Cuff up. Listen left, right, stomach. CO2 on every breath. Then tape the tube.', 'head', 900); act('cuff'); await sleep(900); for (const k of ['chestL', 'chestR', 'stomach']) { act('listen', k); await until(() => !S.steth); await sleep(300); } if (!has('confirm')) { S.autoBag = true; await until(() => S.tubeBreaths >= 2); S.autoBag = false; sim.squeeze = false; act('confirm'); } await sleep(900); act('secure'); await sleep(900);
  await cap('Ventilator', `Bag to Vent: ${tv} mL (7 mL/kg of ideal weight), rate 12, PEEP 5. Sevoflurane on. Fresh gas down to 2 L/min with air.`, 'machine', 4800); sim.mode = 'vent'; sim.tv = tv / 1000; sim.rr = 12; sim.peep = 5; sim.vapDial = 3; sim.o2Flow = 1; sim.airFlow = 1;
  await cap('Antibiotic', `Cefazolin ${range('cefazolin').lo / 1000} g before incision.`, 'drugs', 2000); act('give', 'cefazolin', range('cefazolin').lo); leave(); speed(4);
  let pressors = 0; while (live() && !has('incision')) { if (pt.nibp.map != null && pt.nibp.map < 65 && pt.Ce.phenylephrine < 30 && pressors < 4) { pressors++; await cap('Low pressure', 'Mean pressure is under 65. Phenylephrine 100 mcg.', 'drugs', 1600); act('give', 'phenylephrine', 100); leave(); } if (pt.macFrac > 1.05) sim.vapDial = 2; await sleep(400); }
  await cap('Incision', 'Asleep, stable, on the ventilator. That is a complete induction. The score sheet shows every step.', null, 3800); if (live()) finish();
}

// ---------------------------------------------------------------- main loop
let lastTs = performance.now(), acc = 0, uiT = 0;
function frame(ts) {
  const dtReal = Math.min(0.1, (ts - lastTs) / 1000); lastTs = ts; const atM = document.body.classList.contains('at-machine');
  if (S && !S.over) {
    acc += dtReal * S.speed; let n = 0; while (acc >= 0.02 && n < 40) { tick(0.02); hud.record(0.02); acc -= 0.02; n++; if (S.over) break; } if (n === 40) acc = 0;
    scopeUI(ts);
    if (ts - uiT > 100 && S && !S.over) {
      uiT = ts; hud.draw(); $('clock').textContent = fmtT(sim.t);
      const h = S.mode === 'guided' ? hint() : null, hk = h ? h.t + '|' + h.st + '|' + S.station : ''; ui.hint = h; ui.btn = h && h.btn && S.station === 'patient' ? h.btn : null; if (h && h.st === 'machine' && atM) ui.machDid = true;
      if (hk !== ui.hintKey) { ui.hintKey = hk; $('why').hidden = true; const hb = $('hint'); { const ph = $('phint'); ph.hidden = !h; ph.textContent = h ? (h.st && h.st !== S.station ? 'Next: ' + lc1(h.t.replace(/^Machine: /, '')) : h.t) : ''; } hb.innerHTML = ''; if (h) { hb.appendChild(el('span', '', h.t)); if (h.st && h.st !== S.station) hb.appendChild(el('span', 'go', STN[h.st].replace(/^Anesthesia /, '').replace(/^(.)/, c => c.toUpperCase()) + ' ›')); else if (h.why) hb.appendChild(el('span', 'q', '?')); } }
      // a timed wait shows how far along it is
      { const wb = $('waitbar'), p = h && h.p != null && !S.endReady ? h.p : null; wb.hidden = p == null; if (p != null) $('waitFill').style.width = Math.round(clamp(p, 0, 1) * 100) + '%'; }
      // the machine page is told which control the guide wants, and the setting
      window.__or.want = h && h.st === 'machine' && !S.endReady ? h.want || null : null; window.__or.wantVal = h && h.st === 'machine' && h.val != null ? h.val : null;
      $('mhint').textContent = !h ? '' : h.st === 'machine' ? h.t.replace(/^Machine: /, '').replace(/^(.)/, c => c.toUpperCase()) : (ui.machDid ? 'Done here. ' : 'Not needed here yet. ') + (h.st ? 'Next: ' + lc1(h.t) : h.t);
      document.querySelectorAll('#dock button').forEach(b => b.classList.toggle('cur', S.station === b.dataset.st)); $('n-o2').parentNode.classList.toggle('look', !!h && h.look === 'o2'); $('n-tof').parentNode.classList.toggle('look', !!h && h.look === 'tof' && !!S.tofSeen); $('n-co2').parentNode.classList.toggle('look', !!h && h.look === 'co2');
      if (h && h.v && h.st === 'patient' && S.station === 'patient' && h.v !== S.pview && ts - (ui.userView || 0) > 6000) setPview(h.v);
      if (S.station === 'drugs' && S.mode === 'guided' && drugOf(h) !== ui.pinned && document.activeElement.tagName !== 'INPUT') renderPanel();
      renderTray(); { const inTray = h && h.spot && S.station === 'patient' && document.querySelector(`#tray [data-k="${h.spot}"]`); drawSpots(h && h.st === S.station && !inTray ? h.spot : null); } glow(h, atM);
      { const sq = document.querySelector('#tray [data-k="squeeze"]'), on = !!(h && h.ring); if (sq) { sq.classList.toggle('timing', on); if (on) sq.style.setProperty('--p', Math.round(clamp(h.p, 0, 1) * 100)); } }
      const br = $('bagRead'); if (br) { if (sim.squeeze) ui.sqPk = Math.max(ui.sqPk || 0, sim.pt.V - S.br.lo); else if (sim.t - S.lastBreathT > 4) ui.sqPk = 0; br.textContent = sim.squeeze ? `${Math.round(Math.max(0, sim.Pc || 0))} cmH2O · ${Math.round((ui.sqPk || 0) * 1000)} mL` : sim.apl < 8 ? 'APL valve open: no pressure' : ui.sqPk > 0.05 ? `last breath ${Math.round(ui.sqPk * 1000)} mL` : 'hold to give a breath'; }
      const ph = S.intubated ? 4 : has('d_propofol') ? (has('mv') || has('d_rocuronium') || has('d_succinylcholine') ? 3 : 2) : has('mask') ? 1 : 0; [...$('phases').children].forEach((li, i) => { li.className = i < ph ? 'done' : i === ph ? 'cur' : ''; });
      if (S.busy) $('busyBar').style.width = clamp((sim.t - S.busy.t0) / S.busy.dur * 100, 0, 100) + '%';
      if (S.drill && S.drill.done && !S.drillDone && S.drill.done()) { S.drillDone = true; if (!S.endAt) S.endAt = sim.t + 1; say('Drill complete.', 'good'); }
    }
  } else { scopeUI(ts); if (ts - uiT > 300) { uiT = ts; drawSpots(null); } }
  if (tourI >= 0) placeTour();
  { const hb = $('hud').getBoundingClientRect(); document.documentElement.style.setProperty('--hudb', (hb.width > innerWidth * 0.6 ? hb.bottom : 46) + 'px'); }
  if (room && room.setInset) { let ins = [0, 0, 0, 0]; const p = $('panel'), hr = $('hud').getBoundingClientRect(), wide = hr.width <= innerWidth * 0.6, top = wide ? 46 : hr.bottom, bt = $('bottom').getBoundingClientRect(), ls = $('lscope');
    if (!atM) { if (!p.hidden) { const r = p.getBoundingClientRect(); ins = r.width < innerWidth * 0.7 ? [r.right, 0, 0, 0] : [0, top, 0, innerHeight - r.top]; }
      else if (!ls.hidden) { const r = ls.getBoundingClientRect(); ins = r.width > innerWidth * 0.7 ? [0, top, 0, innerHeight - r.top] : [0, top, 0, 0]; }
      else if (S && S.station) ins = [0, top, wide && innerWidth > 900 ? hr.width * 0.5 : 0, innerHeight - bt.top]; }
    room.setInset(...ins); }
  if (room) {
    let st = null;
    if (S) { const L = S.laryng, pt = S.pt, m = S.mon, tubeGo = (L && (L.phase === 'tube' || (L.phase === 'out' && L.res))) || (S.intubated && !L);
      ui.tubeK = tubeGo ? Math.min(1, ui.tubeK + dtReal / (L ? 2.6 : 0.01)) : S.wake && S.wake.outAt != null ? Math.max(0, ui.tubeK - dtReal / 0.9) : 0; if (!S.over) syncProps();
      st = { breath: clamp(sim.pt.V / 0.6, 0, 1.3), probe: m.probe, ecg: m.ecg, cuff: m.cuff, nerve: S.nerve, mask: S.maskOn && !L, ett: ui.tubeK > 0 && !S.lma, tubeK: ui.tubeK, lma: S.lma, opa: S.opa && !S.intubated && !S.lma, mouthOpen: !!L || S.mouthT > 0, secured: !!S.secured && !!S.intubated, cuffUp: S.cuff, steth: S.steth ? S.steth.spot : null,
        circuit: !!(S.maskOn || S.lma || (S.intubated && !L)), eyesOpen: pt.conscious, taped: has('tape') && !(S.wake && S.wake.closed), bag: clamp(sim.res / 3, 0.1, 1) * (sim.squeeze ? 0.6 : 1), bellows: sim.mode === 'vent' ? clamp(sim.res / 1.5, 0, 1) : 1, absorbent: sim.f.absorbent, draped: has('incision') && !(S.wake && S.wake.closed), drawScreens }; }
    room.update(dtReal, st);
    const free = !S || !S.station || atM; if (++labTick % 15 === 0) { const put = []; Object.values(labels).filter(l => l.style.display !== 'none').sort((x, y) => (y.classList.contains('glow') ? 1 : 0) - (x.classList.contains('glow') ? 1 : 0)).forEach(l => { l.style.translate = ''; const r = l.getBoundingClientRect(); let dy = 0; for (let k = 0; k < 4; k++) { const hit = put.find(p => r.left < p.right + 4 && r.right > p.left - 4 && r.top + dy < p.bottom + 2 && r.bottom + dy > p.top - 2); if (!hit) break; dy = hit.top - 4 - r.bottom; } if (dy) l.style.translate = `0 ${Math.round(dy)}px`; put.push({ left: r.left, right: r.right, top: r.top + dy, bottom: r.bottom + dy }); }); }
    for (const id in labels) { const p = room.project(id), l = labels[id]; l.style.display = p.visible && free && !atM && !(S && S.laryng) ? '' : 'none'; { const w = l.offsetWidth / 2 + 5; l.style.left = clamp(p.x, w, innerWidth - w) + 'px'; } l.style.top = p.y + 'px'; }
    placeSpots();
  }
  requestAnimationFrame(frame);
}
// advance(): step the case synchronously (used by automated checks; independent of the frame clock)
window.__orapp = { get S() { return S; }, act, openStation, finish, score, begin, hint, startDrill, spots: () => spotList().map(s => s.id), calm: () => calmLine(sim.alarms[0]), view: v => setPview(v, true), DRILLS, PATIENTS, COMPS, sfx, advance(sec) { for (let i = 0; i < sec / 0.02 && S && !S.over; i++) { tick(0.02); hud.record(0.02); } } };
showStart();
{ const sa = matchMedia('(display-mode: standalone)').matches || navigator.standalone; if ($('a2hs') && !sa && matchMedia('(pointer: coarse)').matches) $('a2hs').hidden = false; }
// Links can open straight into a mode or drill: sim.html?mode=demo, sim.html?tour=1, sim.html?drill=tube
{ const q = new URLSearchParams(location.search), m = q.get('mode'), p0 = PATIENTS.find(p => p.id === q.get('pt')); if (p0) { pick.pt = p0; showStart(); }
  if (q.has('tour')) { begin('guided'); startTour(); } else if (q.get('drill')) startDrill(q.get('drill')); else if (['demo', 'guided', 'exam'].includes(m)) begin(m); }
requestAnimationFrame(frame);
