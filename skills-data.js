/*
 * Skill Checks: data, item generators, waveform generators and answer checking.
 * No DOM in this file, so it runs in the browser and in Node (see test/skills.test.js).
 *
 * Teaching content. Nothing here has been clinically reviewed. Every dose, concentration and first action
 * is listed in plain tables below so a clinician can read and correct them in one place. The same goes for the
 * time-out cards and the count: every rule and every line of wording is in the tables of sections 4 and 5. The blood gas
 * drill keeps every number and threshold in one table (GAS) at the top of section 6.
 */

// ---------------------------------------------------------------- small helpers
export function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const pick = (r, a) => a[Math.floor(r() * a.length)];
const int = (r, lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
export function shuffle(r, a) { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; }
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const n4 = x => Math.round(x * 1e4) / 1e4;
const mod = (x, m) => ((x % m) + m) % m;
// A "clean" number is one a learner can type: two decimals at most, one decimal once it is 1 or more.
export const clean = x => Math.abs(x * 100 - Math.round(x * 100)) < 1e-6 && (x < 1 || Math.abs(x * 10 - Math.round(x * 10)) < 1e-6);
export const fmt = x => (Math.round(x * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });

export const TRACKS = [
  { id: 'anesthesia', name: 'Anesthesia', who: 'Nurse anesthesia, anesthesiologist assistant' },
  { id: 'emergency', name: 'Emergency', who: 'Paramedic, EMT' },
  { id: 'nursing', name: 'Nursing', who: 'Nursing student' },
  { id: 'respiratory', name: 'Respiratory', who: 'Respiratory therapy' },
  { id: 'periop', name: 'Operating room nurse', short: 'OR nurse', who: 'Circulating nurse, scrub nurse, surgical tech' },
];
export const DRILLS = [
  { id: 'dose', name: 'Dose math', line: 'Label, wristband, keypad.' },
  { id: 'capno', name: 'Read the CO2 trace', line: 'Name it. Then act.' },
  { id: 'monitor', name: 'Read the monitor', line: 'What is wrong? First move?' },
  { id: 'timeout', name: 'Surgical time-out', line: 'One card may be wrong.' },
  { id: 'count', name: 'The count', line: 'What is missing? Then act.' },
  { id: 'gas', name: 'Blood gas', line: 'Read the slip. Name it. Act.' },
];
// Which drills a track lists, in order. A track not named here lists the shared drills: the three it shipped with, then the blood gas.
// The operating room nurse track has no dose math and no CO2 trace: neither is that team's job at the table,
// so the track lists only the drills written for it, plus the monitor (with operating-room captions). It has no blood gas either.
export const SHARED_DRILLS = ['dose', 'capno', 'monitor', 'gas'];
export const TRACK_DRILLS = { periop: ['timeout', 'count', 'monitor'] };
export const drillsFor = track => (TRACK_DRILLS[track] || SHARED_DRILLS).map(id => DRILLS.find(d => d.id === id));
const offers = (track, drill) => drillsFor(track).some(d => d.id === drill);
// The track to play a drill on: the one asked for when it lists the drill, otherwise the first track that does.
export const trackForDrill = (drill, track, saved) => offers(track, drill) ? track : saved && TRACKS.some(t => t.id === saved) && offers(saved, drill) ? saved : (TRACKS.find(t => offers(t.id, drill)) || { id: track }).id;
export const ROUND = 10;
export const PASS = 80;
export const letterFor = pct => pct >= 90 ? 'A' : pct >= 80 ? 'B' : pct >= 70 ? 'C' : 'F';

// ================================================================ 1. DOSE MATH
// Marking rule: a typed number is right when it is within 5% of the answer. Where a range is accepted
// (a usual dose range, or 6 to 8 mL/kg), anything from 5% under the low end to 5% over the high end is right.
// Tolerance does not stack across the two fields: a volume is right when it is within 5% of the true volume,
// whatever dose was typed beside it. On a range item, where the learner chooses the dose, the volume must also
// match the dose they typed (within 5%), and still may not sit more than 5% outside the true volume range.
// A cylinder time may be rounded down (the safe way) or to the nearest minute: `upTo` holds the nearest minute.
export const TOL = 0.05;

// Concentrations copied from DRUGS in patient.js (per mL) and bolus ranges copied from RANGE in orapp.js.
// test/skills.test.js fails if either file changes, so the drill and the simulator cannot drift apart.
// sizes: the containers the drill can picture, smallest first, as [amount, mL, art]. These are this module's own
// (not simulator values). The generator pictures the smallest one that holds the dose, or the top of the accepted
// range on a recall item, and never asks for more than the largest holds.
export const SIM_DRUGS = {
  propofol: { name: 'Propofol', cls: 'Induction agent', unit: 'mg', conc: 10, color: '#f5e04a', sizes: [[200, 20], [500, 50, 'vial']] },
  fentanyl: { name: 'Fentanyl', cls: 'Opioid', unit: 'mcg', conc: 50, color: '#58b5e8', sizes: [[250, 5]] },
  rocuronium: { name: 'Rocuronium', cls: 'Paralytic', unit: 'mg', conc: 10, color: '#ef5350', sizes: [[50, 5], [100, 10]] },
  succinylcholine: { name: 'Succinylcholine', cls: 'Paralytic', unit: 'mg', conc: 20, color: '#ef5350', sizes: [[200, 10]] },
  lidocaine: { name: 'Lidocaine 2%', cls: 'Local anesthetic', unit: 'mg', conc: 20, color: '#9aa4ad', size: '100 mg in 5 mL' },
  ondansetron: { name: 'Ondansetron', cls: 'Antiemetic', unit: 'mg', conc: 2, color: '#e8c9a0', size: '4 mg in 2 mL' },
  dexamethasone: { name: 'Dexamethasone', cls: 'Steroid', unit: 'mg', conc: 4, color: '#e8c9a0', size: '20 mg in 5 mL' },
  cefazolin: { name: 'Cefazolin', cls: 'Antibiotic', unit: 'mg', conc: 100, color: '#e8e8e8', size: '1 g in 10 mL' },
};
// [low, high] per kg. `old` is true at 65 and over, the same cut-off the simulator uses.
export const SIM_RANGE = {
  propofol: old => old ? [0.8, 1.6] : [1.5, 2.5],
  fentanyl: old => old ? [0.5, 1.5] : [0.5, 2],
  rocuronium: () => [0.6, 1.2],
  succinylcholine: () => [1, 1.5],
};
// The per-kg figures an order can quote. Each one sits inside the simulator range above.
const AN_PERKG = { propofol: [1, 1.5, 2, 2.5], fentanyl: [0.5, 1, 1.5, 2], rocuronium: [0.6, 1, 1.2], succinylcholine: [1, 1.5] };
const AN_WORD = { propofol: 'Induction dose', fentanyl: 'Induction dose', rocuronium: 'Intubating dose', succinylcholine: 'Intubating dose' };

// Ideal body weight, the same formula as weights() in patient.js.
export const ibwKg = (sex, inch) => Math.max(40, (sex === 'M' ? 50 : 45.5) + 2.3 * (inch - 60));
export const lbToKg = lb => lb / 2.2;
export const VT_PER_KG = [6, 8];   // the simulator grades tidal volume against 6 to 8 mL/kg of ideal weight

// Emergency track. Ordered dose is printed on the order, so nothing is recalled. Values are this module's own,
// chosen as commonly taught weight-based doses; weights are limited so no result passes a usual single-dose ceiling,
// and the generator never asks for more than the pictured container holds.
export const EM_DRUGS = [
  { name: 'Epinephrine', label: '0.1 mg/mL', size: '1 mg in 10 mL', conc: 0.1, unit: 'mg', perKg: [0.01], who: 'child', wt: [10, 40], art: 'syringe', color: '#b08adf' },
  { name: 'Atropine', label: '0.1 mg/mL', size: '1 mg in 10 mL', conc: 0.1, unit: 'mg', perKg: [0.02], who: 'child', wt: [10, 25], art: 'syringe', color: '#6fbf73' },
  { name: 'Amiodarone', label: '50 mg/mL', size: '150 mg in 3 mL', conc: 50, unit: 'mg', perKg: [5], who: 'child', wt: [10, 30], art: 'vial', color: '#e8e8e8' },
  { name: 'Adenosine', label: '3 mg/mL', size: '6 mg in 2 mL', conc: 3, unit: 'mg', perKg: [0.1], who: 'child', wt: [10, 40], art: 'vial', color: '#e8e8e8' },
  { name: 'Midazolam', label: '5 mg/mL', size: '10 mg in 2 mL', conc: 5, unit: 'mg', perKg: [0.1], who: 'child', wt: [10, 40], art: 'vial', color: '#f08a24' },
  { name: 'Diphenhydramine', label: '50 mg/mL', size: '50 mg in 1 mL', conc: 50, unit: 'mg', perKg: [1], who: 'child', wt: [10, 40], art: 'vial', color: '#e8e8e8' },
  { name: 'Dextrose 10%', label: '0.1 g/mL', size: '25 g in 250 mL', conc: 0.1, unit: 'g', perKg: [0.5], who: 'child', wt: [10, 40], art: 'bag', color: '#e8e8e8' },
  { name: 'Ketamine', label: '50 mg/mL', size: '500 mg in 10 mL', conc: 50, unit: 'mg', perKg: [1, 1.5, 2], who: 'adult', art: 'vial', color: '#f5e04a' },
  { name: 'Etomidate', label: '2 mg/mL', size: '40 mg in 20 mL', conc: 2, unit: 'mg', perKg: [0.3], who: 'adult', art: 'vial', color: '#f5e04a' },
  { name: 'Fentanyl', label: '50 mcg/mL', size: '250 mcg in 5 mL', conc: 50, unit: 'mcg', perKg: [1], who: 'adult', art: 'vial', color: '#58b5e8' },
  { name: 'Rocuronium', label: '10 mg/mL', size: '100 mg in 10 mL', conc: 10, unit: 'mg', perKg: [1], who: 'adult', art: 'vial', color: '#ef5350' },
  { name: 'Succinylcholine', label: '20 mg/mL', size: '200 mg in 10 mL', conc: 20, unit: 'mg', perKg: [1.5], who: 'adult', art: 'vial', color: '#ef5350' },
  { name: 'Lidocaine 2%', label: '20 mg/mL', size: '100 mg in 5 mL', conc: 20, unit: 'mg', perKg: [1, 1.5], who: 'adult', art: 'syringe', color: '#9aa4ad' },
];
// Drip rates are kept to what can be counted at the chamber: a microdrip set (60 drops/mL) to 100 drops/min, a macro set to 125.
export const DRIP = { volumes: [50, 100, 250, 500, 1000], minutes: [15, 20, 30, 60, 120, 240, 480], sets: [10, 15, 20, 60], maxMicro: 100, maxMacro: 125 };
export const dripCap = set => set >= 60 ? DRIP.maxMicro : DRIP.maxMacro;
// mL held by a pictured container, read from its label ("150 mg in 3 mL"). null when the label gives none.
export const sizeMl = size => { const m = /in ([\d.]+) mL/.exec(size || ''); return m ? +m[1] : null; };

// Nursing track. On-hand strengths and ordered amounts are this module's own, chosen as commonly stocked strengths.
export const RN_VOL = [
  { name: 'Morphine', conc: 4, unit: 'mg', orders: [2, 4, 6], color: '#58b5e8' },
  { name: 'Hydromorphone', conc: 2, unit: 'mg', orders: [0.5, 1], color: '#58b5e8' },
  { name: 'Furosemide', conc: 10, unit: 'mg', orders: [20, 40, 60, 80] },
  { name: 'Ondansetron', conc: 2, unit: 'mg', orders: [4, 8] },
  { name: 'Ketorolac', conc: 30, unit: 'mg', orders: [15, 30] },
  { name: 'Metoclopramide', conc: 5, unit: 'mg', orders: [5, 10] },
  { name: 'Diphenhydramine', conc: 50, unit: 'mg', orders: [25, 50] },
  { name: 'Dexamethasone', conc: 4, unit: 'mg', orders: [4, 8, 10] },
  { name: 'Gentamicin', conc: 40, unit: 'mg', orders: [60, 80, 100] },
  { name: 'Lorazepam', conc: 2, unit: 'mg', orders: [1, 2], color: '#f08a24' },
  { name: 'Naloxone', conc: 0.4, unit: 'mg', orders: [0.4, 0.8] },
  { name: 'Heparin', conc: 5000, unit: 'units', orders: [5000, 7500] },
  { name: 'Digoxin', conc: 0.25, unit: 'mg', orders: [0.125, 0.25], orderAs: 'mcg' },   // ordered in mcg, labelled in mg
  { name: 'Cefazolin', conc: 100, unit: 'mg', orders: [1000, 2000], orderAs: 'g' },      // ordered in g, labelled in mg
];
export const RN_INF = [
  { name: 'Heparin', amt: 25000, unit: 'units', ml: 250, rates: [800, 1000, 1200, 1500, 1800] },
  { name: 'Heparin', amt: 25000, unit: 'units', ml: 500, rates: [1000, 1200, 1500] },
  { name: 'Insulin regular', amt: 100, unit: 'units', ml: 100, rates: [2, 3, 4, 5, 6, 8, 10] },
  { name: 'Diltiazem', amt: 125, unit: 'mg', ml: 125, rates: [5, 10, 15] },
  { name: 'Magnesium sulfate', amt: 20, unit: 'g', ml: 500, rates: [1, 2] },
  { name: 'Potassium chloride', amt: 20, unit: 'mEq', ml: 100, rates: [10] },
];
export const RN_FLUID = [[1000, 8], [1000, 10], [500, 4], [500, 5], [250, 2], [100, 0.5], [50, 0.5]];   // [mL, hours]
export const RN_MCG = [
  { name: 'Dopamine', mg: 400, ml: 250, doses: [2, 5, 10], color: '#b08adf' },
  { name: 'Dobutamine', mg: 500, ml: 250, doses: [2.5, 5, 10], color: '#b08adf' },
  { name: 'Norepinephrine', mg: 4, ml: 250, doses: [0.05, 0.1, 0.2], color: '#b08adf' },
  { name: 'Nitroprusside', mg: 50, ml: 250, doses: [0.5, 1, 2] },
  { name: 'Propofol', mg: 1000, ml: 100, doses: [25, 50], color: '#f5e04a' },
];
export const RN_TAB = [
  { name: 'Metoprolol', tab: 25, unit: 'mg', orders: [12.5, 25, 50] },
  { name: 'Furosemide', tab: 40, unit: 'mg', orders: [20, 40, 80] },
  { name: 'Warfarin', tab: 5, unit: 'mg', orders: [2.5, 5, 7.5] },
  { name: 'Acetaminophen', tab: 325, unit: 'mg', orders: [650] },
  { name: 'Prednisone', tab: 10, unit: 'mg', orders: [20, 30, 40] },
  { name: 'Potassium chloride', tab: 10, unit: 'mEq', orders: [20, 40] },
  { name: 'Levothyroxine', tab: 50, unit: 'mcg', orders: [0.1, 0.15], orderAs: 'mg' },   // ordered in mg, tablets in mcg
  { name: 'Digoxin', tab: 0.125, unit: 'mg', orders: [125, 250], orderAs: 'mcg' },       // ordered in mcg, tablets in mg
];
// Respiratory track. Cylinder factors in litres per psi, printed on the label so nothing is memorised.
export const CYL = [{ size: 'D', factor: 0.16 }, { size: 'E', factor: 0.28 }, { size: 'M', factor: 1.56 }];
export const CYL_RESERVE = 200;

export const DOSE_FAMILIES = {
  anesthesia: ['an-induction', 'an-opioid', 'an-paralytic', 'an-vt'],
  emergency: ['em-drug', 'em-lb', 'em-drip', 'em-drug'],
  nursing: ['rn-vol', 'rn-inf', 'rn-mcg', 'rn-tab'],
  respiratory: ['rt-ibw', 'rt-vt', 'rt-mv', 'rt-cyl'],
};
export const FAMILY_NAME = {
  'an-induction': 'Induction agent', 'an-opioid': 'Opioid', 'an-paralytic': 'Paralytic', 'an-vt': 'Tidal volume',
  'em-drug': 'Weight-based drug', 'em-lb': 'Pounds to kilograms', 'em-drip': 'Drip rate',
  'rn-vol': 'Volume to draw up', 'rn-inf': 'Infusion rate', 'rn-mcg': 'mcg/kg/min to mL/hr', 'rn-tab': 'Tablets',
  'rt-ibw': 'Ideal weight', 'rt-vt': 'Tidal volume', 'rt-mv': 'Minute ventilation', 'rt-cyl': 'Cylinder time',
};

// Heights are whole inches so the ideal-weight sum is exact; the wristband prints both units.
const HEIGHTS = [[60, 152], [61, 155], [62, 157], [63, 160], [64, 163], [65, 165], [66, 168], [67, 170], [68, 173], [69, 175], [70, 178], [71, 180], [72, 183], [73, 185], [74, 188]];
function adult(r, o = {}) {
  const sex = r() < 0.5 ? 'M' : 'F', [inch, cm] = pick(r, sex === 'M' ? HEIGHTS.slice(4) : HEIGHTS.slice(0, 11));
  let wt = Math.round((19 + r() * 12) * Math.pow(cm / 100, 2));   // body mass index 19 to 31: the simulator doses on actual weight below 35
  // heavy: actual weight 45 to 65% over ideal, so a volume worked from the wristband weight (even at 6 mL/kg) lands above
  // 8 mL/kg of ideal weight plus tolerance, and the weight itself cannot pass as the ideal weight.
  if (o.heavy) wt = Math.round(ibwKg(sex, inch) * (1.45 + r() * 0.2));
  if (o.step) wt = Math.round(wt / o.step) * o.step;
  return { sex, inch, cm, wt, age: o.old ? int(r, 66, 88) : int(r, 19, 64), id: String(int(r, 10000, 99999)) };
}
function child(r, lo, hi, step) {
  let wt = int(r, lo, hi); if (step) wt = clamp(Math.round(wt / step) * step, lo, hi);
  return { sex: r() < 0.5 ? 'M' : 'F', wt, age: clamp(Math.round((wt - 8) / 2.6), 1, 13), id: String(int(r, 10000, 99999)) };
}
const band = (p, o = {}) => ({ id: p.id, who: p.age + ' y ' + p.sex, wt: o.lb ? fmt(p.wt * 2.2) + ' lb' : p.wt + ' kg', ht: o.ht && p.cm ? p.cm + ' cm · ' + p.inch + ' in' : '' });
const perKgLine = (p, lb, pk, unit, dose) => (lb ? `${fmt(p.wt * 2.2)} lb ÷ 2.2 = ${p.wt} kg. ` : '') + `${p.wt} kg × ${pk} ${unit}/kg = ${fmt(dose)} ${unit}`;
const ask = (key, label, unit, answer, more) => Object.assign({ key, label, unit, answer: n4(answer) }, more || {});

const GEN = {
  'an-induction': r => anDrug(r, 'propofol'),
  'an-opioid': r => anDrug(r, 'fentanyl'),
  'an-paralytic': r => anDrug(r, r() < 0.6 ? 'rocuronium' : 'succinylcholine'),
  'an-vt': r => tidal(r),
  'rt-vt': r => tidal(r),
  'em-drug': emDrug, 'em-lb': emLb, 'em-drip': emDrip,
  'rn-vol': rnVol, 'rn-inf': rnInf, 'rn-mcg': rnMcg, 'rn-tab': rnTab,
  'rt-ibw': rtIbw, 'rt-mv': rtMv, 'rt-cyl': rtCyl,
};

function anDrug(r, key) {
  const d = SIM_DRUGS[key], recall = r() < 0.35;
  let p, pk, dose, vol, lb, range, size;
  const fits = () => d.sizes.find(s => s[0] >= (recall ? range[1] * p.wt : dose) - 1e-9);
  for (let i = 0; i < 80; i++) {
    // A recall item is marked against a range, and a range wide enough for the drug is wide enough to swallow
    // unconverted pounds, so recall items always carry a kilogram wristband.
    lb = !recall && r() < 0.35; p = adult(r, { old: r() < 0.25, step: lb ? 5 : 0 }); range = SIM_RANGE[key](p.age >= 65);
    pk = pick(r, AN_PERKG[key].filter(x => x >= range[0] && x <= range[1])); dose = n4(pk * p.wt); vol = n4(dose / d.conc); size = fits();
    if (clean(dose) && clean(vol) && size) break;
    if (i === 79) { p.wt = 60; pk = range[0]; dose = n4(pk * 60); vol = n4(dose / d.conc); size = fits() || d.sizes[d.sizes.length - 1]; }
  }
  const art = { kind: size[2] || 'syringe', color: d.color, name: d.name, strength: d.conc + ' ' + d.unit + '/mL', size: `${fmt(size[0])} ${d.unit} in ${size[1]} mL`, cls: d.cls };
  if (!recall) return { art, band: band(p, { lb }), order: `Give ${pk} ${d.unit}/kg IV`,
    asks: [ask('dose', 'Dose', d.unit, dose), ask('vol', 'Volume', 'mL', vol, { from: { key: 'dose', mul: 1 / d.conc } })],
    work: [perKgLine(p, lb, pk, d.unit, dose), `${fmt(dose)} ${d.unit} ÷ ${d.conc} ${d.unit}/mL = ${fmt(vol)} mL`] };
  const lo = n4(range[0] * p.wt), hi = n4(range[1] * p.wt);
  return { art, band: band(p, { lb }), order: AN_WORD[key] + (p.age >= 65 ? ', age ' + p.age : ''), recall: true,
    asks: [ask('dose', 'Dose', d.unit, dose, { lo, hi }), ask('vol', 'Volume', 'mL', vol, { lo: n4(lo / d.conc), hi: n4(hi / d.conc), from: { key: 'dose', mul: 1 / d.conc } })],
    work: [(lb ? `${fmt(p.wt * 2.2)} lb ÷ 2.2 = ${p.wt} kg. ` : '') + `${range[0]}–${range[1]} ${d.unit}/kg × ${p.wt} kg = ${fmt(lo)}–${fmt(hi)} ${d.unit}`, `÷ ${d.conc} ${d.unit}/mL = ${fmt(lo / d.conc)}–${fmt(hi / d.conc)} mL`] };
}
const ibwRef = sex => `Ideal weight (${sex === 'M' ? 'male' : 'female'}): ${sex === 'M' ? '50' : '45.5'} + 2.3 × (inches − 60)`;
const ibwLine = p => `${p.sex === 'M' ? '50' : '45.5'} + 2.3 × (${p.inch} − 60) = ${fmt(ibwKg(p.sex, p.inch))} kg`;
function tidal(r) {
  const p = adult(r, { heavy: true }), ibw = ibwKg(p.sex, p.inch), lo = n4(VT_PER_KG[0] * ibw), hi = n4(VT_PER_KG[1] * ibw);
  return { art: { kind: 'vent', rows: [['Tidal volume', '?', 'mL'], ['Target', '6–8', 'mL/kg ideal']] }, band: band(p, { ht: true }), order: 'Set the tidal volume', ref: ibwRef(p.sex),
    asks: [ask('vt', 'Tidal volume', 'mL', Math.round(7 * ibw), { lo, hi })],
    work: ['Ideal weight ' + ibwLine(p), `${fmt(ibw)} kg × 6–8 mL/kg = ${Math.round(lo)}–${Math.round(hi)} mL`] };
}
function emDrug(r) {
  const d = pick(r, EM_DRUGS), holds = sizeMl(d.size); let p, pk, dose, vol, lb;
  for (let i = 0; i < 80; i++) {
    lb = r() < 0.4; p = d.who === 'child' ? child(r, d.wt[0], d.wt[1], lb ? 5 : 0) : adult(r, { step: lb ? 5 : 0 });
    pk = pick(r, d.perKg); dose = n4(pk * p.wt); vol = n4(dose / d.conc);
    if (clean(dose) && clean(vol) && vol <= holds + 1e-9) break;
    if (i === 79) { p.wt = d.who === 'child' ? 15 : 60; lb = false; pk = d.perKg[0]; dose = n4(pk * p.wt); vol = n4(dose / d.conc); }
  }
  return { art: { kind: d.art, color: d.color, name: d.name, strength: d.label, size: d.size }, band: band(p, { lb }), order: `Ordered: ${pk} ${d.unit}/kg`,
    asks: [ask('dose', 'Dose', d.unit, dose), ask('vol', 'Volume', 'mL', vol, { from: { key: 'dose', mul: 1 / d.conc } })],
    work: [perKgLine(p, lb, pk, d.unit, dose), `${fmt(dose)} ${d.unit} ÷ ${d.conc} ${d.unit}/mL = ${fmt(vol)} mL`] };
}
function emLb(r) {
  const kid = r() < 0.4, p = kid ? child(r, 9, 40) : adult(r), lb = Math.round(p.wt * 2.2), kg = Math.round(lb / 2.2 * 10) / 10;
  return { art: { kind: 'scale', value: String(lb), unit: 'lb' }, band: { id: p.id, who: p.age + ' y ' + p.sex, wt: lb + ' lb', ht: '' }, order: 'Weight in kilograms',
    asks: [ask('kg', 'Weight', 'kg', kg)], work: [`${lb} lb ÷ 2.2 = ${fmt(kg)} kg`] };
}
function emDrip(r) {
  let v, m, s, rate;
  for (let i = 0; i < 200; i++) { v = pick(r, DRIP.volumes); m = pick(r, DRIP.minutes); s = pick(r, DRIP.sets); rate = v * s / m; if (Number.isInteger(rate) && rate >= 10 && rate <= dripCap(s)) break; if (i === 199) { v = 500; m = 60; s = 15; rate = 125; } }
  const p = adult(r), over = m >= 60 ? (m / 60) + ' hr' : m + ' min';
  return { art: { kind: 'bag', color: '#e8e8e8', name: 'Normal saline', strength: fmt(v) + ' mL', size: '0.9% sodium chloride', tag: s + ' drops/mL' }, band: band(p), order: `Run over ${over}`,
    asks: [ask('gtt', 'Drip rate', 'drops/min', rate)],
    work: [(m >= 60 ? `${over} = ${m} min. ` : '') + `${fmt(v)} mL × ${s} drops/mL = ${fmt(v * s)} drops`, `${fmt(v * s)} ÷ ${m} min = ${rate} drops/min`] };
}
function rnVol(r) {
  const d = pick(r, RN_VOL), o = pick(r, d.orders), vol = n4(o / d.conc), p = adult(r);
  const shown = d.orderAs === 'mcg' ? fmt(o * 1000) + ' mcg' : d.orderAs === 'g' ? fmt(o / 1000) + ' g' : fmt(o) + ' ' + d.unit;
  const conv = d.orderAs ? `${shown} = ${fmt(o)} ${d.unit}. ` : '';
  return { art: { kind: 'vial', color: d.color || '#e8e8e8', name: d.name, strength: fmt(d.conc) + ' ' + d.unit + '/mL', size: 'On hand' }, band: band(p), order: `Ordered: ${shown}`,
    asks: [ask('vol', 'Volume', 'mL', vol)], work: [conv + `${fmt(o)} ${d.unit} ÷ ${fmt(d.conc)} ${d.unit}/mL = ${fmt(vol)} mL`] };
}
function rnInf(r) {
  const p = adult(r);
  if (r() < 0.3) { const [v, h] = pick(r, RN_FLUID), rate = v / h, over = h < 1 ? (h * 60) + ' min' : h + ' hr';
    return { art: { kind: 'bag', color: '#e8e8e8', name: 'Normal saline', strength: fmt(v) + ' mL', size: '0.9% sodium chloride' }, band: band(p), order: `Run over ${over}`,
      asks: [ask('rate', 'Pump rate', 'mL/hr', rate)], work: [(h < 1 ? `${over} = ${h} hr. ` : '') + `${fmt(v)} mL ÷ ${h} hr = ${fmt(rate)} mL/hr`] }; }
  const d = pick(r, RN_INF), o = pick(r, d.rates), per = d.amt / d.ml, rate = n4(o / per);
  return { art: { kind: 'bag', color: '#e8e8e8', name: d.name, strength: `${fmt(d.amt)} ${d.unit}`, size: `in ${d.ml} mL` }, band: band(p), order: `Ordered: ${fmt(o)} ${d.unit}/hr`,
    asks: [ask('rate', 'Pump rate', 'mL/hr', rate)],
    work: [`${fmt(d.amt)} ${d.unit} ÷ ${d.ml} mL = ${fmt(per)} ${d.unit}/mL`, `${fmt(o)} ${d.unit}/hr ÷ ${fmt(per)} ${d.unit}/mL = ${fmt(rate)} mL/hr`] };
}
function rnMcg(r) {
  let d, p, dose, rate, per;
  for (let i = 0; i < 200; i++) { d = pick(r, RN_MCG); p = adult(r); dose = pick(r, d.doses); per = d.mg * 1000 / d.ml; rate = n4(dose * p.wt * 60 / per);
    if (Math.abs(rate * 10 - Math.round(rate * 10)) < 1e-6 && rate >= 2 && rate <= 80) break;
    if (i === 199) { d = RN_MCG[0]; p.wt = 80; dose = 5; per = 1600; rate = 15; } }
  return { art: { kind: 'bag', color: d.color || '#e8e8e8', name: d.name, strength: `${fmt(d.mg)} mg`, size: `in ${d.ml} mL · ${fmt(d.mg / d.ml)} mg/mL` }, band: band(p), order: `Ordered: ${dose} mcg/kg/min`,
    asks: [ask('rate', 'Pump rate', 'mL/hr', rate)],
    work: [`${dose} × ${p.wt} kg × 60 = ${fmt(dose * p.wt * 60)} mcg/hr`, `÷ ${fmt(per)} mcg/mL = ${fmt(rate)} mL/hr`] };
}
function rnTab(r) {
  const d = pick(r, RN_TAB), o = pick(r, d.orders), p = adult(r);
  const inTab = d.orderAs === 'mg' ? o * 1000 : d.orderAs === 'mcg' ? o / 1000 : o, n = n4(inTab / d.tab);
  const shown = fmt(o) + ' ' + (d.orderAs || d.unit), conv = d.orderAs ? `${shown} = ${fmt(inTab)} ${d.unit}. ` : '';
  return { art: { kind: 'bottle', color: '#e8e8e8', name: d.name, strength: fmt(d.tab) + ' ' + d.unit, size: 'per tablet' }, band: band(p), order: `Ordered: ${shown} by mouth`,
    asks: [ask('tab', 'Give', 'tablets', n)], work: [conv + `${fmt(inTab)} ${d.unit} ÷ ${fmt(d.tab)} ${d.unit} = ${fmt(n)} tablet${n === 1 ? '' : 's'}`] };
}
function rtIbw(r) {
  const p = adult(r, { heavy: true }), ibw = ibwKg(p.sex, p.inch), k = pick(r, [6, 7, 8]), vt = Math.round(k * ibw);
  return { art: { kind: 'vent', rows: [['Tidal volume', '?', 'mL'], ['Target', String(k), 'mL/kg ideal']] }, band: band(p, { ht: true }), order: `Ideal weight, then ${k} mL/kg`, ref: ibwRef(p.sex),
    asks: [ask('ibw', 'Ideal weight', 'kg', ibw), ask('vt', 'Tidal volume', 'mL', vt, { from: { key: 'ibw', mul: k } })],
    work: [ibwLine(p), `${fmt(ibw)} kg × ${k} mL/kg = ${vt} mL`] };
}
function rtMv(r) {
  const p = adult(r); let vt, rr;
  do { vt = pick(r, [350, 400, 450, 500, 550, 600]); rr = int(r, 10, 24); } while (!clean(vt * rr / 1000));
  if (r() < 0.6) { const mv = n4(vt * rr / 1000);
    return { art: { kind: 'vent', rows: [['Tidal volume', String(vt), 'mL'], ['Rate', String(rr), '/min'], ['Minute volume', '?', 'L/min']] }, band: band(p), order: 'Minute ventilation',
      asks: [ask('mv', 'Minute volume', 'L/min', mv)], work: [`${vt} mL × ${rr} /min = ${fmt(vt * rr)} mL/min`, `= ${fmt(mv)} L/min`] }; }
  let rate; do { rate = pick(r, [10, 12, 14, 15, 16, 18, 20]); } while (!clean(vt * rate / 1000));
  const mv = n4(vt * rate / 1000);
  return { art: { kind: 'vent', rows: [['Tidal volume', String(vt), 'mL'], ['Minute volume', fmt(mv), 'L/min'], ['Rate', '?', '/min']] }, band: band(p), order: `Rate for ${fmt(mv)} L/min`,
    asks: [ask('rr', 'Rate', '/min', rate)], work: [`${fmt(mv)} L/min = ${fmt(mv * 1000)} mL/min`, `${fmt(mv * 1000)} ÷ ${vt} mL = ${rate} /min`] };
}
function rtCyl(r) {
  let c, psi, flow, res, min;
  for (let i = 0; i < 100; i++) { c = pick(r, CYL); psi = 100 * int(r, 5, 22); flow = pick(r, c.size === 'M' ? [4, 6, 8, 10, 15] : [2, 3, 4, 6, 8, 10]); res = r() < 0.5 ? CYL_RESERVE : 0; min = n4((psi - res) * c.factor / flow); if (min >= 8 && min <= 900) break; if (i === 99) { c = CYL[1]; psi = 1500; flow = 4; res = 0; min = 105; } }
  // The answer is the time rounded down: a cylinder that runs dry early is the unsafe mistake. The nearest minute is accepted too.
  const p = adult(r), whole = Math.abs(min - Math.round(min)) < 1e-6, ans = whole ? Math.round(min) : Math.floor(min);
  return { art: { kind: 'cylinder', name: 'Oxygen', strength: c.size + ' cylinder', size: `Factor ${c.factor} L/psi`, psi, flow }, band: band(p), order: res ? `Minutes to the ${res} psi reserve` : 'Minutes until empty',
    asks: [ask('min', 'Time', 'min', ans, { upTo: Math.round(min) })],
    work: [(res ? `${fmt(psi)} − ${res} = ${fmt(psi - res)} psi. ` : '') + `${fmt(psi - res)} psi × ${c.factor} = ${fmt((psi - res) * c.factor)} L`, `${fmt((psi - res) * c.factor)} L ÷ ${flow} L/min = ` + (whole ? `${ans} min` : `${fmt(min)} min, call it ${ans}`)] };
}

export function genDose(track, r, family) {
  const fams = DOSE_FAMILIES[track] || DOSE_FAMILIES.anesthesia, fam = family && GEN[family] ? family : pick(r, fams);
  const it = GEN[fam](r); it.family = fam; it.track = track; it.kind = 'dose'; it.title = FAMILY_NAME[fam]; it.name = it.art.name ? it.art.name + ' · ' + FAMILY_NAME[fam].toLowerCase() : FAMILY_NAME[fam];
  return it;
}
const within = (v, lo, hi) => v >= lo * (1 - TOL) - 1e-9 && v <= hi * (1 + TOL) + 1e-9;
// values: one number per ask, in order. Returns one true/false per ask.
export function checkDose(item, values) {
  const good = {};
  return item.asks.map((a, i) => {
    const v = values[i]; if (typeof v !== 'number' || !isFinite(v) || v <= 0) return false;
    // One true answer: within 5% of it, or of the span from the answer up to `upTo` where rounding either way is allowed.
    let ok = a.lo != null ? within(v, a.lo, a.hi) : within(v, a.answer, a.upTo != null ? a.upTo : a.answer);
    // A range item lets the learner choose the dose, so the volume must also be the volume of the dose they typed.
    if (ok && a.lo != null && a.from && good[a.from.key] != null) { const own = good[a.from.key] * a.from.mul; ok = within(v, own, own); }
    if (ok) good[a.key] = v;
    return ok;
  });
}
// What to print as the right answer for one ask.
const fmtA = x => x >= 100 ? fmt(Math.round(x)) : fmt(x);
export const askText = a => (a.lo != null ? fmtA(a.lo) + '–' + fmtA(a.hi) : fmt(a.answer)) + ' ' + a.unit;
// Enter on the keypad. Returns the field to go to, or -1 when every field has a number and the item can be marked.
// The field itself comes back when nothing is typed in it. An earlier field left empty is visited before marking.
export function afterEnter(vals, field) {
  const blank = v => v == null || v === '' || v === '.';
  if (blank(vals[field])) return field;
  const empty = vals.findIndex(blank); if (empty >= 0) return empty;
  return field < vals.length - 1 ? field + 1 : -1;
}
// Seconds to record for a round: time with the page in view, never more than an hour (the backend refuses over 100000).
export const MAX_SECONDS = 3600;
export const roundSeconds = (elapsedMs, hiddenMs = 0) => clamp(Math.round(((+elapsedMs || 0) - (+hiddenMs || 0)) / 1000), 0, MAX_SECONDS);
// A scripted run (&auto=1 or &show=<id>) is a check, not a learner: it is neither saved nor counted.
export const scriptedRun = qs => qs.has('auto') || !!qs.get('show');

// ================================================================ 2. CAPNOGRAPHY
// First actions. Wording can differ by track; `all` is the default.
export const ACTIONS = {
  watch: { all: 'Keep watching' },
  pull: { all: 'Remove tube, mask ventilate' },
  dilate: { all: 'Give a bronchodilator', anesthesia: 'Deepen, give bronchodilator' },
  flow: { all: 'Check the exhalation valve', anesthesia: 'Raise fresh gas flow' },
  more: { all: 'Support the breathing' },
  less: { all: 'Slow the ventilation' },
  sync: { all: 'Check sedation and settings', anesthesia: 'Deepen or re-paralyze' },
  circuit: { all: 'Check tube and circuit' },
  perfusion: { all: 'Check pulse and pressure' },
  rosc: { all: 'Check rhythm and pulse' },
  cuff: { all: 'Check cuff pressure' },
  epi: { all: 'Give epinephrine' },
  shock: { all: 'Defibrillate' },
  // monitor drill
  cprShock: { all: 'CPR and defibrillate', nursing: 'Call code, CPR, defibrillate', respiratory: 'Call code, CPR, defibrillate', periop: 'Call code, CPR, defibrillate' },
  cprEpi: { all: 'CPR and epinephrine', nursing: 'Call code, CPR, epinephrine', respiratory: 'Call code, CPR, epinephrine', periop: 'Call code, CPR, epinephrine' },
  atropine: { all: 'Give atropine' },
  cause: { all: 'Treat the cause' },
  rate: { all: 'Rate-control drug' },
  vagal: { all: 'Vagal maneuvers' },
  cardiovert: { all: 'Synchronized shock' },
  oxygen: { all: 'Open airway, give oxygen', anesthesia: '100% oxygen, check airway', nursing: 'Give oxygen, get help', periop: 'Give oxygen, get help' },
  pressure: { all: 'Lay flat, get help', anesthesia: 'Vasopressor, find the cause', emergency: 'Fluid bolus, find cause' },
  probe: { all: 'Check patient, then probe' },
  reseat: { all: 'Reposition the probe' },
  adenosine: { all: 'Give adenosine' },
};
export const actionText = (id, track) => (ACTIONS[id] && (ACTIONS[id][track] || ACTIONS[id].all)) || id;
// The scene caption for one pattern (capnography `ctx`, monitor `state`), in the wording for the track.
export const sceneText = (def, track) => { const f = def.sceneFor || {}; return f[track] || (track !== 'anesthesia' && f.other) || def.ctx || def.state || ''; };

// seq: the trace as a list of breaths. `et` peak mmHg, `rr` breaths/min, `n` how many, `ets` a peak for each breath in turn.
// start: where in the loop the screen opens, so the telling part is already on screen.
// near / actNear: the wrong options offered. Rule: nothing offered as wrong may be true of what is on the screen.
// So a steady trace reading over 45 never offers "Hypoventilation", and one reading under 35 never offers "Hyperventilation".
// ctx: the scene caption. sceneFor: other wording by track where ctx only fits the operating room ('other' = every track but anesthesia).
export const CAPNO = [
  { id: 'normal', name: 'Normal trace', ctx: 'On the ventilator, mid-case', sceneFor: { other: 'On the ventilator, an hour in' }, cue: 'Square top, back to zero each breath.',
    why: 'Flat baseline at zero, sharp upstroke, level plateau, EtCO2 35 to 45.', act: 'watch', actWhy: 'Nothing to fix. Keep scanning.',
    near: ['hypo', 'hyper', 'rebreathe', 'leak', 'cleft'], actNear: ['more', 'less', 'cuff', 'flow', 'circuit'],
    seq: [{ n: 8, et: 38, rr: 12 }] },
  { id: 'eso', name: 'Tube in the esophagus', ctx: 'Just intubated', cue: 'Bumps shrink to nothing: not in the trachea.', alarm: 'high',
    why: 'A few small waves from swallowed gas, then flat. No CO2 means no trachea.', act: 'pull', actWhy: 'Take it out and ventilate by mask. Do not wait for the saturation to fall.',
    near: ['lost', 'fall', 'leak', 'hyper'], actNear: ['cuff', 'dilate', 'epi', 'watch', 'less'],
    seq: [{ rr: 15, ets: [17, 10, 5, 2] }, { n: 5, et: 0, rr: 15 }], start: 19 },
  { id: 'spasm', name: 'Bronchospasm', ctx: 'On the ventilator, wheezing', cue: 'No flat top. Slanted like a shark fin.',
    why: 'Slow, curved upstroke with no plateau: air is struggling to get out.', act: 'dilate', actWhy: 'Open the small airways. Check the tube is not kinked.',
    near: ['leak', 'cleft', 'rebreathe', 'normal'], actNear: ['cuff', 'flow', 'pull', 'perfusion', 'watch'],
    seq: [{ n: 8, et: 46, rr: 12, kind: 'shark' }] },
  { id: 'rebreathe', name: 'Rebreathing CO2', ctx: 'On the ventilator, mid-case', sceneFor: { other: 'On the ventilator, an hour in' }, cue: 'The baseline never gets back to zero.',
    why: 'Baseline sits above zero: exhaled CO2 is being breathed back in.', act: 'flow', actWhy: 'Stop the rebreathing first, then find the cause.',
    near: ['cleft', 'spasm', 'normal', 'leak'], actNear: ['less', 'dilate', 'cuff', 'pull', 'watch'],
    seq: [{ n: 8, et: 49, rr: 12, base: 11, slur: true }] },
  { id: 'hypo', name: 'Hypoventilation', ctx: 'Breathing alone, after an opioid', cue: 'Tall and slow.',
    why: 'Normal shape, but tall and slow: CO2 is building up.', act: 'more', actWhy: 'Support the breathing: more rate or more volume.',
    near: ['normal', 'rebreathe', 'spasm', 'rosc'], actNear: ['less', 'dilate', 'cuff', 'flow', 'watch'],
    seq: [{ n: 6, et: 63, rr: 7 }] },
  { id: 'hyper', name: 'Hyperventilation', ctx: 'Being bagged by hand', cue: 'Short and fast.',
    why: 'Normal shape, but short and fast: CO2 is being blown off.', act: 'less', actWhy: 'Slow down. Smaller, slower breaths.',
    near: ['normal', 'fall', 'leak', 'eso'], actNear: ['more', 'cuff', 'pull', 'dilate', 'flow'],
    seq: [{ n: 13, et: 23, rr: 26 }] },
  { id: 'cleft', name: 'Breathing against the ventilator', ctx: 'On the ventilator, paralytic wearing off', sceneFor: { other: 'On the ventilator, sedation wearing off' }, cue: 'A notch in the flat top.',
    why: 'A dip in the plateau: the patient is pulling a breath mid-exhale.', act: 'sync', actWhy: 'The patient is waking or the relaxant is wearing off.',
    near: ['spasm', 'leak', 'normal', 'rebreathe'], actNear: ['cuff', 'pull', 'flow', 'less'],
    seq: [{ n: 8, et: 40, rr: 12, kind: 'cleft' }] },
  { id: 'lost', name: 'Disconnect or blocked tube', ctx: 'On the ventilator, was normal', cue: 'Normal, then suddenly nothing.', alarm: 'high',
    why: 'Good breaths, then flat at once: the gas path is broken or blocked.', act: 'circuit', actWhy: 'Hand on the tube, then follow the circuit back to the machine.',
    near: ['eso', 'fall', 'leak', 'hyper'], actNear: ['epi', 'dilate', 'less', 'watch', 'shock'],
    seq: [{ n: 3, et: 38, rr: 12 }, { n: 4, et: 0, rr: 12 }], start: 23 },
  { id: 'fall', name: 'Falling cardiac output', ctx: 'On the ventilator, settings unchanged', cue: 'Same rate, CO2 suddenly much lower.', alarm: 'med',
    why: 'Shape and rate unchanged, height drops fast: less blood is reaching the lungs.', act: 'perfusion', actWhy: 'Think low output or an embolus. Check the circulation now.',
    near: ['hyper', 'leak', 'lost', 'eso'], actNear: ['less', 'dilate', 'flow', 'pull', 'watch'],
    seq: [{ rr: 12, ets: [38, 38, 30, 20, 14, 13, 13] }], start: 24.5 },
  { id: 'rosc', name: 'Circulation has returned', ctx: 'CPR in progress', cue: 'Low during CPR, then a sudden jump.',
    why: 'CO2 leaps up during CPR: blood is flowing to the lungs again.', act: 'rosc', actWhy: 'Confirm it at the monitor and the pulse.',
    near: ['hypo', 'rebreathe', 'normal', 'fall'], actNear: ['epi', 'shock', 'pull', 'dilate', 'cuff'],
    seq: [{ rr: 10, ets: [12, 11, 12, 38, 44, 46, 45] }], start: 29.5 },
  { id: 'leak', name: 'Cuff leak', ctx: 'On the ventilator, soft gurgle at the mouth', cue: 'The top slopes away early.',
    why: 'The plateau sags before the breath ends: exhaled gas is escaping past the cuff.', act: 'cuff', actWhy: 'Check the cuff and the tube depth.',
    near: ['spasm', 'cleft', 'fall', 'normal'], actNear: ['dilate', 'less', 'flow', 'pull', 'watch'],
    seq: [{ n: 8, et: 31, rr: 12, kind: 'leak' }] },
];

const ss = u => u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u);
// One breath, starting at the beginning of exhalation. x seconds into a breath that lasts dur seconds.
export function breathY(x, dur, b) {
  const base = b.base || 0, et = b.et; if (!(et > base + 0.05)) return base;
  const tE = dur * 0.6, d1 = Math.min(0.2, dur * 0.05), up = Math.min(0.34, dur * 0.1), down = Math.min(b.slur ? 0.7 : 0.28, dur * (b.slur ? 0.2 : 0.12)), T = tE - d1;
  const at = xx => {
    const u = (xx - d1) / T;
    if (b.kind === 'shark') return (1 - Math.exp(-2.1 * u)) / (1 - Math.exp(-2.1));
    const v = clamp((xx - d1 - up) / (T - up), 0, 1); let y = ss((xx - d1) / up) * (0.955 + 0.045 * v);
    if (b.kind === 'cleft') y *= 1 - 0.36 * Math.exp(-Math.pow((v - 0.62) * (T - up) / 0.13, 2));
    if (b.kind === 'leak') y = ss((xx - d1) / up) * (1 - 0.74 * Math.pow(clamp((v - 0.16) / 0.84, 0, 1), 1.15));   // a short true plateau, then it sags as gas escapes
    return y;
  };
  let y = 0;
  if (x < d1) y = 0; else if (x < tE) y = at(x); else if (x < tE + down) y = at(tE) * (1 - ss((x - tE) / down));
  return base + (et - base) * y;
}
function breathList(seq, r) {
  const out = []; let t = 0;
  for (const s of seq) { const n = s.ets ? s.ets.length : s.n; for (let i = 0; i < n; i++) { const dur = 60 / s.rr, et0 = s.ets ? s.ets[i] : s.et, et = et0 > 3 ? et0 + (r() - 0.5) * 1.2 : et0; out.push({ t0: t, dur, et, rr: s.rr, kind: s.kind, base: s.base, slur: s.slur }); t += dur; } }
  return { list: out, loop: t };
}
function breathTrace(seq, r) {
  const { list, loop } = breathList(seq, r);
  const find = t => { t = mod(t, loop); let i = 0; while (i < list.length - 1 && list[i + 1].t0 <= t) i++; return i; };
  const sample = t => { const b = list[find(t)]; return breathY(mod(t, loop) - b.t0, b.dur, b); };
  // What the number box shows: the peak and rate of the last finished breath.
  const nums = (t, story) => { const i = find(t); if (story && i === 0) return { et: null, rr: null }; const p = list[(i + list.length - 1) % list.length]; return p.et > 1.5 ? { et: Math.round(p.et), rr: Math.round(p.rr) } : { et: 0, rr: 0 }; };
  return { list, loop, sample, nums };
}
export function capnoModel(id, seed = 1) {
  const p = CAPNO.find(x => x.id === id); if (!p) return null;
  const tr = breathTrace(p.seq, rng(seed));
  const story = p.start != null;   // a story has a beginning (the event), so the screen replays it from the left instead of looping seamlessly
  return { id, def: p, kind: 'capno', story, loop: tr.loop, window: 18, start: story ? p.start : tr.loop, breaths: tr.list, sample: tr.sample, nums: t => tr.nums(t, story), max: 70 };
}

// ================================================================ 3. PATIENT MONITOR
// hr, spo2, bp [sys, dia], rr, et: what the number boxes show. null prints dashes.
// rhythm: how the ECG is drawn. pleth: normal | small | flat | noise. state: the one-line look at the patient.
// sceneFor.periop: the same look at the patient, set where an operating room nurse meets it (awake on the table,
// a case under local anesthetic or sedation).
// near: the wrong names offered. None may be true of the numbers shown: no "Hypotension" beside a low pressure,
// no "Sinus tachycardia" beside a sinus rhythm over 100, no "Normal sinus rhythm" beside a normal one.
export const MONITOR = [
  { id: 'sinus', name: 'Normal sinus rhythm', rhythm: 'sinus', hr: 72, spo2: 98, bp: [122, 76], rr: 14, et: 37, pleth: 'normal', state: 'Awake, comfortable', sceneFor: { periop: 'On the table, awake and calm' },
    cue: 'Regular, narrow, a P before every beat.', why: 'Regular, 60 to 100, a P wave before each narrow beat.', act: 'watch', actWhy: 'Nothing to fix. Keep scanning.',
    near: ['tachy', 'brady', 'afib', 'pea', 'artefact'], actNear: ['oxygen', 'atropine', 'vagal', 'rate', 'cardiovert'] },
  { id: 'brady', name: 'Sinus bradycardia', rhythm: 'sinus', hr: 38, spo2: 96, bp: [76, 42], rr: 16, et: 33, pleth: 'small', state: 'Dizzy, pale, sweating', sceneFor: { periop: 'Under local: dizzy, pale, sweating' }, alarm: 'med',
    cue: 'Normal beats, far too slow. Pressure is low.', why: 'Normal-looking beats under 50 with a low pressure: slow and unstable.', act: 'atropine', actWhy: 'Slow with poor perfusion: atropine first, pacing if it fails.',
    near: ['sinus', 'pea', 'asystole', 'afib'], actNear: ['watch', 'cprEpi', 'vagal', 'cardiovert', 'adenosine'] },
  { id: 'tachy', name: 'Sinus tachycardia', rhythm: 'sinus', hr: 128, spo2: 97, bp: [138, 84], rr: 20, et: 34, pleth: 'normal', state: 'Awake, in pain after surgery', sceneFor: { emergency: 'Awake, in pain, broken ankle', periop: 'Under local: awake, says it hurts' },
    cue: 'Fast but regular, P waves still there.', why: 'Regular, narrow, P waves present, 100 to 150: the heart is answering something.', act: 'cause', actWhy: 'Pain, bleeding, fever, fear. Fix that, not the rate.',
    near: ['svt', 'afib', 'sinus', 'vt'], actNear: ['cardiovert', 'adenosine', 'vagal', 'atropine', 'cprShock'] },
  { id: 'afib', name: 'Atrial fibrillation', rhythm: 'af', hr: 124, spo2: 96, bp: [118, 72], rr: 18, et: 35, pleth: 'normal', state: 'Alert, feels palpitations', sceneFor: { periop: 'On the table: alert, feels palpitations' },
    cue: 'Irregular beats, no P waves.', why: 'Irregularly irregular, narrow, a wavy baseline with no P waves.', act: 'rate', actWhy: 'Stable with a good pressure: slow the rate with a drug.',
    near: ['svt', 'tachy', 'vf', 'sinus', 'artefact'], actNear: ['cprShock', 'atropine', 'adenosine', 'vagal', 'cprEpi'] },
  { id: 'svt', name: 'Supraventricular tachycardia', rhythm: 'svt', hr: 192, spo2: 97, bp: [112, 70], rr: 20, et: 34, pleth: 'small', state: 'Alert, heart racing', sceneFor: { periop: 'On the table: alert, heart racing' }, alarm: 'med',
    cue: 'Narrow, very fast, perfectly regular.', why: 'Narrow and regular above 150 with no clear P waves.', act: 'vagal', actWhy: 'Stable: vagal maneuvers first, adenosine next.',
    near: ['tachy', 'afib', 'vt', 'vf'], actNear: ['cprShock', 'atropine', 'cause', 'cprEpi', 'watch'] },
  { id: 'vtp', name: 'Ventricular tachycardia', rhythm: 'vt', hr: 178, spo2: 92, bp: [78, 44], rr: 24, et: 27, pleth: 'small', state: 'Chest pain, confused. Pulse present.', sceneFor: { periop: 'Under local: chest pain. Pulse present.' }, alarm: 'high',
    cue: 'Wide and fast. Pulse present, pressure low.', why: 'Wide, fast, regular. There is a pulse but the pressure is failing.', act: 'cardiovert', actWhy: 'Unstable with a pulse: synchronized shock.',
    near: ['svt', 'vf', 'tachy', 'afib'], actNear: ['cprShock', 'vagal', 'atropine', 'cause', 'watch'] },
  { id: 'vt', name: 'Ventricular tachycardia', rhythm: 'vt', hr: 184, spo2: null, bp: null, rr: 0, et: 0, pleth: 'flat', state: 'Unresponsive. No pulse.', sceneFor: { periop: 'On the table. Unresponsive. No pulse.' }, alarm: 'high',
    cue: 'Wide and fast, no pulse: shockable.', why: 'Wide, fast, regular, and no pulse: a shockable arrest.', act: 'cprShock', actWhy: 'No pulse and shockable: compressions, then shock as soon as the pads are on.',
    near: ['svt', 'vf', 'pea', 'tachy'], actNear: ['cprEpi', 'cardiovert', 'vagal', 'atropine', 'adenosine'] },
  { id: 'vf', name: 'Ventricular fibrillation', rhythm: 'vf', hr: null, spo2: null, bp: null, rr: 0, et: 0, pleth: 'flat', state: 'Unresponsive. No pulse.', sceneFor: { periop: 'On the table. Unresponsive. No pulse.' }, alarm: 'high',
    cue: 'Chaos with no real beats: shockable.', why: 'Chaotic, no beats to count, no pulse: a shockable arrest.', act: 'cprShock', actWhy: 'Compressions, then shock as soon as the pads are on.',
    near: ['vt', 'asystole', 'afib', 'artefact'], actNear: ['cprEpi', 'cardiovert', 'atropine', 'vagal', 'adenosine'] },
  { id: 'asystole', name: 'Asystole', rhythm: 'flat', hr: 0, spo2: null, bp: null, rr: 0, et: 0, pleth: 'flat', state: 'Unresponsive. No pulse.', sceneFor: { periop: 'On the table. Unresponsive. No pulse.' }, alarm: 'high',
    cue: 'Flat line, no pulse: not shockable.', why: 'A flat line and no pulse. There is nothing to shock.', act: 'cprEpi', actWhy: 'Not shockable: compressions and epinephrine, look for a cause.',
    near: ['vf', 'pea', 'brady', 'artefact'], actNear: ['cprShock', 'cardiovert', 'atropine', 'rate', 'vagal'] },
  { id: 'pea', name: 'Pulseless electrical activity', rhythm: 'pea', hr: 64, spo2: null, bp: null, rr: 0, et: 0, pleth: 'flat', state: 'Unresponsive. No pulse.', sceneFor: { periop: 'On the table. Unresponsive. No pulse.' }, alarm: 'high',
    cue: 'Looks organised, but there is no pulse.', why: 'An organised rhythm on the screen, flat pleth, no pulse.', act: 'cprEpi', actWhy: 'Not shockable: compressions and epinephrine, look for a cause.',
    near: ['sinus', 'brady', 'artefact', 'asystole'], actNear: ['cprShock', 'cardiovert', 'atropine', 'watch', 'rate'] },
  { id: 'hypox', name: 'Hypoxia', rhythm: 'sinus', hr: 114, spo2: 84, bp: [134, 82], rr: 28, et: 31, pleth: 'normal', state: 'Drowsy, blue lips, breathing fast', sceneFor: { periop: 'Sedation case: drowsy, blue lips' }, alarm: 'high',
    cue: 'Clean pleth, low number: it is real.', why: 'Saturation in the 80s with a strong, clean pleth wave: believe it.', act: 'oxygen', actWhy: 'Oxygen and an open airway come before the reason.',
    near: ['artefact', 'hypot', 'sinus', 'afib'], actNear: ['reseat', 'watch', 'atropine', 'vagal', 'rate'] },
  { id: 'hypot', name: 'Hypotension', rhythm: 'sinus', hr: 116, spo2: 95, bp: [74, 38], rr: 22, et: 28, pleth: 'small', state: 'Pale, clammy, slow to answer', sceneFor: { periop: 'Under local: pale, clammy, slow to answer' }, alarm: 'high',
    cue: 'Pressure is low. Heart is fast to compensate.', why: 'Low pressure, fast heart, small pleth wave: perfusion is failing.', act: 'pressure', actWhy: 'Restore the pressure while you look for the reason.',
    near: ['sinus', 'hypox', 'pea', 'brady'], actNear: ['atropine', 'vagal', 'cprShock', 'reseat', 'watch'] },
  { id: 'artefact', name: 'Loose probe', rhythm: 'sinus', hr: 76, spo2: 83, bp: [124, 78], rr: 14, et: 37, pleth: 'noise', state: 'Chatting, pink, shivering', sceneFor: { periop: 'On the table: chatting, pink, shivering' }, alarm: 'med',
    cue: 'Messy pleth, patient looks fine.', why: 'A ragged pleth with everything else normal: the number cannot be trusted.', act: 'probe', actWhy: 'Look at the patient first, then reseat the probe.',
    near: ['hypox', 'afib', 'vf', 'hypot'], actNear: ['oxygen', 'cprShock', 'vagal', 'atropine', 'pressure'] },
];

const gs = (x, m, s) => Math.exp(-Math.pow((x - m) / s, 2));
// One beat. tau: seconds from the R peak. rr: this beat's interval.
function beatWave(kind, tau, rr) {
  if (kind === 'vt') return 1.0 * gs(tau, 0, 0.046) - 0.62 * gs(tau, 0.15, 0.06);
  const qt = clamp(0.3 * Math.sqrt(rr), 0.15, 0.34), w = kind === 'pea' ? 1.45 : 1;
  let y = -0.09 * gs(tau, -0.024 * w, 0.008 * w) + 1.0 * gs(tau, 0, 0.0115 * w) - 0.2 * gs(tau, 0.026 * w, 0.0095 * w);
  if (kind === 'svt') return y + 0.16 * gs(tau, 0.15, 0.034);
  if (kind === 'af') return y + 0.2 * gs(tau, Math.min(qt, rr * 0.55), 0.048);
  y += 0.26 * gs(tau, qt, 0.052) * (kind === 'pea' ? 0.7 : 1);
  y += (kind === 'pea' ? 0.07 : 0.12) * gs(tau, -(rr > 0.62 ? 0.165 : 0.135), 0.024);
  return y;
}
const pulseWave = x => x <= 0 ? 0 : (x / 0.1) * Math.exp(1 - x / 0.1) + 0.2 * gs(x, 0.37, 0.055);

export function monitorModel(id, seed = 1) {
  const p = MONITOR.find(x => x.id === id); if (!p) return null;
  const r = rng(seed), fs = 250, kind = p.rhythm;
  // beat times
  const beats = []; let loop;
  if (kind === 'af') { let t = 0; while (t < 21) { const rr = 0.3 + 0.56 * Math.pow(r(), 1.5); beats.push({ t, rr }); t += rr; } loop = t; }
  else if (kind === 'vf' || kind === 'flat') loop = 20;
  else { const rr = 60 / p.hr, n = Math.max(4, Math.round(21 / rr)); for (let i = 0; i < n; i++) beats.push({ t: (i + 0.5) * rr, rr }); loop = n * rr; }
  const N = Math.round(loop * fs), ecg = new Float32Array(N), pl = new Float32Array(N), per = k => 2 * Math.PI * k / loop;   // per(k): a sine that closes exactly over the loop
  const add = (arr, t0, from, to, f) => { for (let i = Math.floor((t0 + from) * fs); i <= Math.ceil((t0 + to) * fs); i++) arr[mod(i, N)] += f(i / fs - t0); };
  beats.forEach(b => add(ecg, b.t, -0.32, 0.62, tau => beatWave(kind, tau, b.rr)));   // b.rr: time to the next beat
  if (kind === 'af') { const a = r() * 6, b = r() * 6, c = r() * 6; for (let i = 0; i < N; i++) { const t = i / fs; ecg[i] += 0.04 * Math.sin(per(Math.round(6.4 * loop)) * t + a) + 0.03 * Math.sin(per(Math.round(8.3 * loop)) * t + b) + 0.022 * Math.sin(per(Math.round(4.9 * loop)) * t + c); } }
  if (kind === 'vf') { const parts = []; for (let k = 0; k < 8; k++) parts.push({ w: per(Math.round((3.2 + r() * 3.6) * loop)), a: 0.14 + r() * 0.24, ph: r() * 6.283 }); for (let i = 0; i < N; i++) { const t = i / fs; let y = 0; for (const q of parts) y += q.a * Math.sin(q.w * t + q.ph); ecg[i] = y * (0.75 + 0.25 * Math.sin(per(3) * t)); } let m = 0; for (let i = 0; i < N; i++) m = Math.max(m, Math.abs(ecg[i])); for (let i = 0; i < N; i++) ecg[i] *= 0.95 / m; }
  if (kind === 'flat') for (let i = 0; i < N; i++) { const t = i / fs; ecg[i] = 0.018 * Math.sin(per(4) * t) + 0.008 * Math.sin(per(11) * t + 1); }
  { let n = 0; for (let i = 0; i < N; i++) { n += ((r() - 0.5) * 0.012 - n) * 0.5; ecg[i] += n; } }   // a little electrical noise
  // pleth
  const amp = p.pleth === 'normal' ? 1 : p.pleth === 'small' ? 0.36 : 0;
  if (amp) beats.forEach((b, i) => { const before = beats[(i + beats.length - 1) % beats.length].rr, a = amp * (kind === 'af' ? clamp(before / 0.62, 0.35, 1.15) : 1); add(pl, b.t + 0.2, 0, 1.3, x => a * pulseWave(x)); });   // a short gap fills the heart less, so the next pulse is smaller
  if (p.pleth === 'noise') {
    const parts = []; for (let k = 0; k < 7; k++) parts.push({ w: per(Math.round((0.4 + r() * 4.5) * loop)), a: 0.1 + r() * 0.2, ph: r() * 6.283 });
    for (let i = 0; i < N; i++) { const t = i / fs; let y = 0.5; for (const q of parts) y += q.a * Math.sin(q.w * t + q.ph); pl[i] = y; }
    for (let k = 0; k < 14; k++) { const t0 = r() * loop, a = (r() - 0.4) * 1.1, w = 0.03 + r() * 0.09; add(pl, t0, -0.3, 0.3, x => a * gs(x, 0, w)); }
    beats.forEach(b => add(pl, b.t + 0.2, 0, 1.0, x => 0.12 * pulseWave(x)));
    for (let i = 0; i < N; i++) pl[i] = clamp(pl[i], -0.15, 1.5);
  }
  const tab = (arr, t) => { const x = mod(t, loop) * fs, i = Math.floor(x), f = x - i; return arr[i % N] * (1 - f) + arr[(i + 1) % N] * f; };
  const co2 = p.et > 0 ? breathTrace([{ n: 6, et: p.et, rr: p.rr }], r) : null;
  const jit = []; for (let i = 0; i < 16; i++) jit.push(r() - 0.5);
  const map = p.bp ? Math.round(p.bp[1] + (p.bp[0] - p.bp[1]) / 3) : null;
  // The numbers wander a little, as they do on a real screen. Atrial fibrillation wanders a lot.
  const nums = t => { const j = jit[Math.floor(mod(t, 24) / 1.5)]; return { hr: p.hr == null ? null : p.hr === 0 ? 0 : Math.round(p.hr + j * (kind === 'af' ? 26 : 2.4)), spo2: p.spo2 == null ? null : Math.min(100, Math.round(p.spo2 + (p.pleth === 'noise' ? j * 9 : j * 1.2))), sys: p.bp ? p.bp[0] : null, dia: p.bp ? p.bp[1] : null, map, rr: p.rr, et: p.et }; };
  return { id, def: p, kind: 'monitor', loop, start: 6 + r() * 10, beats, fs, ecg: t => tab(ecg, t), pleth: t => tab(pl, t), co2: t => co2 ? co2.sample(t) : 0, nums, hasPulse: amp > 0 || p.pleth === 'noise' };
}
// Alarm limits used to colour the number boxes.
export const LIMITS = { hr: [50, 120], spo2: [92, 101], sys: [90, 180], rr: [8, 26], et: [30, 50] };
export const outOfRange = (k, v) => v == null ? false : v < LIMITS[k][0] || v > LIMITS[k][1];

// ================================================================ 4. SURGICAL TIME-OUT (operating room nurse track)
// Each item is the set of things the team reads out before the incision, as 4 to 6 cards. Either every card matches,
// or exactly one card does not, and the learner taps it (or "All correct: proceed"). All wording here is this module's own.
// The drill asks which card DOES NOT MATCH. It never says which document is the true one: a wristband that differs from the
// paperwork may mean the paperwork belongs to someone else. The line after the answer says which card differs and to stop.
//
// How the card is decided, so no item has two fair answers:
// - A fact printed on several cards (name, birth date, side, body part) differs on ONE card and is the same on at least
//   THREE others. The name is on the wristband, the consent, the list, the allergy band and the imaging; the birth date on
//   the wristband, the consent, the list and the imaging; side and body part on the consent, the list, the site mark, the
//   imaging and the implant. Such a fault is only built when four cards that carry the fact are on show. A different
//   procedure always means a different body part, so the other cards settle which of consent and list is the odd one.
// - A fault that lives on one card belongs to that card: consent not signed, site not marked, implant not in the room,
//   antibiotic not given, antibiotic given more than ABX_WINDOW minutes before the incision.
// - The allergy is printed on the allergy band and on the list, and those two always agree. When it names the antibiotic
//   that was given, the antibiotic card is the one that does not match (only built with the allergy band on show).
// - An allergy is only ever a clash when it names the same drug. A patient with a penicillin allergy always has
//   clindamycin, never a cephalosporin, so nothing turns on cross-reaction between drug families.
//
// No tells: the cards on show are chosen first and do not depend on the fault. Then the card that differs is drawn from
// the cards on show, each as likely as the next, and only then a fault that card can carry. So no kind of card and no
// position on the board is a better blind guess than any other (the tests measure this).
export const ABX_WINDOW = 60;   // minutes before the incision; 60 itself is on time
export const ABX_ON_TIME = [15, 55], ABX_EARLY = [65, 120];   // the gaps that are dealt keep clear of the line, so no item turns on a minute
export const clockMin = s => { const m = /^(\d\d):(\d\d)$/.exec(s || ''); return m ? +m[1] * 60 + +m[2] : null; };
// Minutes from the dose to the incision, both as "HH:MM" on the same day. null when either is missing.
export const abxGap = (given, incision) => { const g = clockMin(given), i = clockMin(incision); return g == null || i == null ? null : i - g; };
export const abxOnTime = (given, incision) => { const gap = abxGap(given, incision); return gap != null && gap >= 0 && gap <= ABX_WINDOW; };
const two = n => String(n).padStart(2, '0');
const hhmm = m => two(Math.floor(m / 60)) + ':' + two(m % 60);

// Invented people. Each entry is a pair of names that are easy to mix up; a name fault swaps one half for the other.
// The *_FROM lists give each pair a rough language group. A first name is only ever joined to a surname from a DIFFERENT
// group, which makes a chance match with a well-known person unlikely, and TO_NAME_BLOCK lists the pairs that are never dealt.
export const TO_FIRST = [['Amara', 'Amaka'], ['Daniel', 'David'], ['Maria', 'Marie'], ['Omar', 'Omari'], ['Mei', 'Mai'], ['Sara', 'Zara'], ['Jon', 'Joan'], ['Luis', 'Luisa'],
  ['Priya', 'Riya'], ['Kofi', 'Kojo'], ['Elena', 'Helena'], ['Marek', 'Marko'], ['Aisha', 'Aliya'], ['Tomas', 'Tobias'], ['Yuki', 'Yuko'], ['Hana', 'Hanna'],
  ['Noor', 'Nora'], ['Ivan', 'Ian'], ['Leila', 'Leona'], ['Carlos', 'Carlo'], ['Grace', 'Gracie'], ['Samir', 'Samira'], ['Ruth', 'Rita'], ['Nia', 'Mia']];
export const TO_FIRST_FROM = 'af en es ar as en en es as af es eu ar eu as as ar eu ar es en ar en en'.split(' ');
export const TO_LAST = [['Okafor', 'Okoro'], ['Johnson', 'Johnston'], ['Hansen', 'Hanson'], ['Reyes', 'Rojas'], ['Khan', 'Kahn'], ['Garcia', 'Garza'], ['Morris', 'Morrison'], ['Tanaka', 'Tanabe'],
  ['Haddad', 'Hamdan'], ['Kowalski', 'Kowalczyk'], ['Tran', 'Trang'], ['Petrov', 'Popov'], ['Mensah', 'Menon'], ['Clarke', 'Clark'], ['Ahmed', 'Ahmadi'], ['Lindqvist', 'Lindgren'],
  ['Romero', 'Romano'], ['Bianchi', 'Bianco'], ['Sato', 'Saito'], ['Mwangi', 'Mwale'], ['Fraser', 'Frazier'], ['Costa', 'Acosta'], ['Novak', 'Nowak'], ['Singh', 'Sinha']];
export const TO_LAST_FROM = 'af en eu es as es en as ar eu as eu af en ar eu es es as af en es eu as'.split(' ');
export const TO_NAME_BLOCK = ['Samira Ahmed', 'Carlos Acosta', 'David Johnston', 'Luis Garcia', 'Sara Ahmed', 'Sara Khan', 'Noor Khan', 'Joan Garcia', 'Mia Hansen',
  'David Hanson', 'David Kahn', 'David Novak', 'Ivan Garcia', 'Ivan Romero', 'Luis Kahn', 'Omari Johnson'];
const TO_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Allergies that never clash with anything on the cards. No antibiotics here, on purpose (see the rules above).
export const TO_ALLERGENS = ['Latex', 'Codeine', 'Morphine', 'Aspirin', 'Ibuprofen', 'Adhesive tape'];
// Antibiotics taught with the 60-minute window. (Ones with a longer window, such as vancomycin, are left out.)
// Clindamycin is what a patient with a penicillin allergy gets, and it is dealt to nobody else.
export const TO_ABX = [{ drug: 'Cefazolin', dose: '2 g' }, { drug: 'Cefazolin', dose: '2 g' }, { drug: 'Cefazolin', dose: '2 g' }, { drug: 'Cefuroxime', dose: '1.5 g' }];
export const TO_PEN = 'Penicillin', TO_ABX_PEN = { drug: 'Clindamycin', dose: '900 mg' };
// Every procedure has a side and a body part that can be seen and marked.
// image: what is on the screen, where one is usual. implant: what must be in the room. abx: an antibiotic before incision is usual.
// born: the birth years dealt for it, so nobody of twenty has a joint replaced or a cataract out.
export const TO_PROCS = [
  { op: 'knee replacement', part: 'knee', image: 'X-ray', implant: 'Knee implant set', abx: true, born: [1940, 1972] },
  { op: 'hip replacement', part: 'hip', image: 'X-ray', implant: 'Hip implant set', abx: true, born: [1938, 1970] },
  { op: 'shoulder replacement', part: 'shoulder', image: 'X-ray', implant: 'Shoulder implant set', abx: true, born: [1940, 1970] },
  { op: 'knee arthroscopy', part: 'knee', image: 'MRI scan', born: [1962, 2004] },
  { op: 'ankle fracture repair', part: 'ankle', image: 'X-ray', implant: 'Plate and screws', abx: true, born: [1945, 2004] },
  { op: 'wrist fracture repair', part: 'wrist', image: 'X-ray', implant: 'Plate and screws', abx: true, born: [1942, 2004] },
  { op: 'carpal tunnel release', part: 'wrist', born: [1950, 1992] },
  { op: 'eye cataract removal', part: 'eye', implant: 'Lens implant', born: [1938, 1964] },
  { op: 'groin hernia repair', part: 'groin', implant: 'Hernia mesh', abx: true, born: [1945, 2000] },
  { op: 'breast lump removal', part: 'breast', image: 'Scan', born: [1950, 2000] },
  { op: 'bunion removal', part: 'foot', image: 'X-ray', born: [1955, 1995] },
];
export const TO_CARDS = { band: 'Wristband', consent: 'Consent form', list: 'Operating list', site: 'Site mark', allergy: 'Allergy band', abx: 'Antibiotic', imaging: 'Imaging', implant: 'Implant' };
export const TO_PROCEED = 'All correct: proceed';
export const TO_ASK = 'Tap the card that does not match.';
// Shown once in practice, the first time the card is on the board.
export const TO_GLOSS = { list: 'Operating list: the plan of today’s cases.' };
const TO_ORDER = Object.keys(TO_CARDS), TO_CORE = ['band', 'consent', 'list'];
const NAME_ON = ['band', 'consent', 'list', 'allergy', 'imaging'], DOB_ON = ['band', 'consent', 'list', 'imaging'], SIDE_ON = ['consent', 'list', 'site', 'imaging', 'implant'];
// name: the debrief heading. cue: the practice hint (ten words or fewer). todo: the one line on what to do.
// on: the cards the fault can sit on. carriers: the cards that print the fact; four of them must be on show (three that match, one that does not).
// beside: a card that must also be on show. w: how often it is chosen for a card it fits.
// need: the cards put on show when this fault is asked for by name ('pair' = two more cards that carry the side).
export const TIMEOUT = [
  { id: 'to-side', name: 'Side does not match', on: SIDE_ON, carriers: SIDE_ON, w: 7, need: 'pair', cue: 'Read the side on every card.', todo: 'Stop. No incision until the team has settled the side.' },
  { id: 'to-proc', name: 'Procedure does not match', on: ['consent', 'list'], carriers: SIDE_ON, w: 2, need: 'pair', cue: 'Read the procedure on the consent and the list.', todo: 'Stop. No incision until the team has settled the procedure.' },
  { id: 'to-name', name: 'Name does not match', on: NAME_ON, carriers: NAME_ON, w: 1, need: [], cue: 'Read the name on every card.', todo: 'Stop: check who this patient is.' },
  { id: 'to-dob', name: 'Birth date does not match', on: DOB_ON, carriers: DOB_ON, w: 1, need: ['imaging'], cue: 'Read the birth date on every card.', todo: 'Stop: check who this patient is.' },
  { id: 'to-mark', name: 'Site not marked', on: ['site'], w: 2, need: ['site'], cue: 'Look for the mark on the patient.', todo: 'Stop. It should be marked before the patient comes in. The surgeon marks it now.' },
  { id: 'to-consent', name: 'Consent not signed', on: ['consent'], w: 2, need: [], cue: 'Look for the signature.', todo: 'Stop. No incision without a signed consent.' },
  { id: 'to-allergy', name: 'Allergy to the antibiotic', on: ['abx'], beside: 'allergy', w: 4, need: ['allergy', 'abx'], cue: 'Read the allergy. Then read the antibiotic.', todo: 'Stop. Tell the team now and watch for a reaction.' },
  { id: 'to-nogiven', name: 'Antibiotic not given', on: ['abx'], w: 1, need: ['abx'], cue: 'Check the antibiotic has gone in.', todo: 'Stop. Say it now: the antibiotic goes in before the incision.' },
  { id: 'to-early', name: 'Antibiotic too early', on: ['abx'], w: 1, need: ['abx'], cue: 'Antibiotic: within 60 minutes before the incision.', todo: 'Stop. Say it now. The team decides on another dose.' },
  { id: 'to-implant', name: 'Implant not in the room', on: ['implant'], w: 5, need: ['implant'], cue: 'Check the implant is in the room.', todo: 'Stop. No incision until the implant is in the room.' },
];
export const TIMEOUT_OK = { id: 'to-ok', name: 'All correct', cue: 'Read each card against the others.', todo: 'Proceed.' };
const TO_PAIRS = [['site', 'imaging'], ['site', 'imaging'], ['site', 'implant'], ['imaging', 'implant']];
const TO_SPARE = [...Array(9).fill('site'), ...Array(7).fill('abx'), ...Array(6).fill('implant'), 'imaging', 'imaging', 'allergy', 'allergy'];
// How likely each card on show is to be the one that differs, against the others. Close to even; the antibiotic and the
// implant a little more, so those faults come up about once a round, and never enough to make either a good blind guess.
const TO_ODDS = { band: 3, consent: 6, list: 5, site: 7, allergy: 3, abx: 8, imaging: 4, implant: 7 };
export const TIMEOUT_SHARE = 1 / 4;   // about one item in four is all correct
// Can this fault sit on this card, with these cards on show, and leave one fair answer?
export const faultFits = (fault, card, ids) => { const f = TIMEOUT.find(t => t.id === fault);
  return !!f && f.on.includes(card) && ids.includes(card) && (!f.carriers || ids.filter(k => f.carriers.includes(k)).length >= 4) && (!f.beside || ids.includes(f.beside)); };

const dobText = (d, m, y) => two(d) + ' ' + TO_MONTHS[m] + ' ' + y;
// A birth date that is easy to misread for the real one: day digits swapped, a look-alike month, or year digits swapped.
function nearDob(r, d, m, y) {
  const how = int(r, 0, 2);
  if (how === 0) { const sw = (d % 10) * 10 + Math.floor(d / 10); return dobText(sw !== d && sw >= 1 && sw <= 28 ? sw : d <= 18 ? d + 10 : d - 10, m, y); }
  if (how === 1) { const look = { 0: 5, 5: 6, 6: 5, 2: 4, 4: 2 }; return dobText(d, look[m] != null ? look[m] : (m + 1) % 12, y); }
  const sw = Math.floor(y / 100) * 100 + (y % 10) * 10 + Math.floor(y % 100 / 10);
  return dobText(d, m, sw !== y && sw >= 1930 && sw <= 2008 ? sw : y >= 1970 ? y - 10 : y + 10);
}
// years: [first, last] birth year for the procedure.
function person(r, years) {
  let name, nearName;
  for (let tries = 0; tries < 60; tries++) {
    const fk = int(r, 0, TO_FIRST.length - 1), from = TO_LAST.map((_, k) => k).filter(k => TO_LAST_FROM[k] !== TO_FIRST_FROM[fk]), lk = pick(r, from);
    const f = TO_FIRST[fk], l = TO_LAST[lk], fi = int(r, 0, 1), li = int(r, 0, 1);
    name = f[fi] + ' ' + l[li]; nearName = r() < 0.5 ? f[1 - fi] + ' ' + l[li] : f[fi] + ' ' + l[1 - li];
    if (!TO_NAME_BLOCK.includes(name) && !TO_NAME_BLOCK.includes(nearName)) break;
  }
  const d = int(r, 1, 28), m = int(r, 0, 11), y = int(r, years[0], years[1]);
  return { name, nearName, dob: dobText(d, m, y), nearDob: nearDob(r, d, m, y), mrn: String(int(r, 100000, 999999)) };
}
const cardFits = (p, k) => k === 'imaging' ? !!p.image : k === 'implant' ? !!p.implant : k === 'abx' ? !!p.abx : true;
// type: a TIMEOUT id, 'to-ok', or 'to-any' (some fault). Left out, one item in four is all correct.
// avoid: fault ids to pass over when the chosen card can carry another one (a round uses it so that it does not repeat itself).
export function genTimeout(r, type, avoid) {
  const pinned = TIMEOUT.find(t => t.id === type) || null, faulty = pinned || type === 'to-any' ? true : type === 'to-ok' ? false : r() >= TIMEOUT_SHARE;
  // The cards on show: the three that are always there, a fourth that carries the name, then others up to 4 to 6 in all.
  // Only a fault asked for by name has a say in this.
  const need = !pinned ? [] : pinned.need === 'pair' ? pick(r, TO_PAIRS) : pinned.need;
  const proc = pick(r, TO_PROCS.flatMap(p => need.every(k => cardFits(p, k)) ? Array(p.image && p.implant ? 3 : p.abx ? 2 : 1).fill(p) : []));
  const extras = need.slice();
  if (!extras.includes('imaging') && !extras.includes('allergy')) extras.push(proc.image ? 'imaging' : 'allergy');
  const want = Math.max(extras.length, pick(r, [1, 2, 2, 3, 3, 3, 3]));
  for (const k of shuffle(r, TO_SPARE)) { if (extras.length >= want) break; if (cardFits(proc, k) && !extras.includes(k)) extras.push(k); }
  if (extras.includes('abx') && !extras.includes('allergy') && extras.length < 3 && r() < 0.7) extras.push('allergy');   // the allergy band is often beside the antibiotic
  const ids = shuffle(r, TO_ORDER.filter(k => TO_CORE.includes(k) || extras.includes(k)));   // no fixed places, so no place on the board is a better guess
  // The card that differs: any card on show, each as likely as the next. Then a fault that card can carry.
  let bad = null, id = 'to-ok';
  if (pinned) { id = pinned.id; bad = pick(r, ids.filter(k => faultFits(id, k, ids))); }
  else if (faulty) {
    let pool = [];
    for (let tries = 0; tries < 4 && !pool.length; tries++) {   // a card whose only faults have all been used up in this round is drawn again, a few times at most
      bad = pick(r, ids.flatMap(k => Array(TO_ODDS[k]).fill(k)));
      const fits = TIMEOUT.filter(t => faultFits(t.id, bad, ids)), fresh = fits.filter(t => !(avoid && avoid.has(t.id)));
      pool = fresh.length || tries === 3 ? (fresh.length ? fresh : fits) : [];
    }
    id = pick(r, pool.flatMap(t => Array(t.w).fill(t.id)));
  }
  const def = id === 'to-ok' ? TIMEOUT_OK : TIMEOUT.find(t => t.id === id);
  const who = person(r, proc.born), side = r() < 0.5 ? 'LEFT' : 'RIGHT', other = side === 'LEFT' ? 'RIGHT' : 'LEFT';
  const plain = r() < 0.5 ? null : r() < 0.28 ? TO_PEN : pick(r, TO_ALLERGENS), cef = pick(r, TO_ABX), incision = 5 * int(r, 90, 198);
  const rx = id === 'to-allergy' ? cef : plain === TO_PEN ? TO_ABX_PEN : cef, allergy = id === 'to-allergy' ? rx.drug : plain;
  const gap = id === 'to-early' ? int(r, ABX_EARLY[0], ABX_EARLY[1]) : int(r, ABX_ON_TIME[0], ABX_ON_TIME[1]);
  const C = {
    band: { name: who.name, dob: who.dob, mrn: who.mrn },
    consent: { name: who.name, dob: who.dob, side, op: proc.op, part: proc.part, signed: true },
    list: { name: who.name, dob: who.dob, side, op: proc.op, part: proc.part, allergy },
    site: { marked: true, side, part: proc.part },
    allergy: { name: who.name, allergy },
    abx: { drug: rx.drug, dose: rx.dose, given: hhmm(incision - gap), incision: hhmm(incision) },
    imaging: { what: proc.image, name: who.name, dob: who.dob, side, part: proc.part },
    implant: { what: proc.implant, side, part: proc.part, inRoom: true },
  };
  // The reason names the card that differs and what it says. It does not say which card is right.
  const say = k => k === 'imaging' ? 'The ' + (proc.image === 'Scan' ? 'scan' : proc.image) : { band: 'The wristband', consent: 'The consent form', list: 'The operating list', site: 'The site mark', allergy: 'The allergy band', abx: 'The antibiotic', implant: 'The implant' }[k];
  const odd = bad ? say(bad) + ' does not match the other cards: ' : '';
  let why = 'Every card matches.';
  if (id === 'to-side') { C[bad].side = other; why = `${odd}it says ${other}, they say ${side}.`; }
  if (id === 'to-proc') { const o = pick(r, TO_PROCS.filter(p => p.part !== proc.part)); C[bad].op = o.op; C[bad].part = o.part; why = `${odd}it says ${o.op}.`; }
  if (id === 'to-name') { C[bad].name = who.nearName; why = `${odd}it says ${who.nearName}.`; }
  if (id === 'to-dob') { C[bad].dob = who.nearDob; why = `${odd}born ${who.nearDob}.`; }
  if (id === 'to-mark') { C.site.marked = false; why = 'The site mark is missing: no mark on the patient.'; }
  if (id === 'to-consent') { C.consent.signed = false; why = 'The consent form is not signed.'; }
  if (id === 'to-allergy') why = `The antibiotic does not match the allergy band and the list: ${rx.drug} allergy.`;
  if (id === 'to-nogiven') { C.abx.given = null; why = 'The antibiotic has not been given.'; }
  if (id === 'to-early') why = `The antibiotic was given ${gap} minutes before the incision. The limit is ${ABX_WINDOW}.`;
  if (id === 'to-implant') { C.implant.inRoom = false; why = 'The implant is not in the room.'; }
  const cards = ids.map(k => Object.assign({ id: k, title: k === 'imaging' ? proc.image : TO_CARDS[k] }, C[k]));
  return { kind: 'timeout', id, name: def.name, title: def.name, cards, answer: bad ? ids.indexOf(bad) : -1, right: bad ? cards[ids.indexOf(bad)].title : TO_PROCEED, why, todo: def.todo, cue: def.cue, pts: 1 };
}
// k: the card tapped, or -1 for "All correct: proceed".
export const checkTimeout = (item, k) => Number.isInteger(k) && k === item.answer;

// ================================================================ 5. THE COUNT (operating room nurse track)
// One kind of item per count sheet: what was opened, what was added, and where each one is at closing.
// The learner types how many are unaccounted for (0 when the count is correct). When something is missing a second
// question asks for one step. The order taught here: say it and stop the closure, count again, search, and if it is still
// missing take an X-ray before the patient leaves the room. Each question states what has already been done.
// Its three wrong options always include at least one REAL step at the wrong time (a later step, or the X-ray put off
// until recovery), so the right one cannot be picked out as the only sensible line; the rest are things that are never
// right. A step that some teams would defend at that point is never offered as wrong: nothing already done, "Recount" and
// "Search" never against each other, and no "Recount" against telling the surgeon first.
// Numbers stay small enough for mental arithmetic: at most 40 to find, 2 or 3 numbers to add at closing.
// places: [label, 'few' | 'rest'] for kinds counted in two places. bag: sponges are also bagged off the field in this many.
// xray: false where an X-ray is not the sure next step (small needles may not show), so that question is not asked.
const CT_LOOSE = 'Loose on the field', CT_BUCKET = 'In the kick bucket', CT_BAGS = 'In counter bags', CT_BOX = 'In the needle box', CT_ON = 'On the field', CT_OFF = 'Off the field, in the room';
export const COUNT_KITS = [
  { id: 'lap', cls: 'Sponges', name: 'Lap sponges', unit: 'lap sponges', open: [10, 15, 20], add: [0, 5, 5, 10], bag: 5 },
  { id: 'gauze', cls: 'Sponges', name: 'Gauze sponges', unit: 'gauze sponges', open: [10, 20, 30], add: [0, 10, 10], bag: 10 },
  { id: 'needle', cls: 'Sharps', name: 'Suture needles', unit: 'needles', open: [4, 5, 6, 8, 10], add: [0, 1, 2, 3, 4], places: [[CT_LOOSE, 'few'], [CT_BOX, 'rest']], xray: false },
  { id: 'blade', cls: 'Sharps', name: 'Blades', unit: 'blades', open: [2, 3, 4], add: [0, 1, 2], places: [[CT_LOOSE, 'few'], [CT_BOX, 'rest']] },
  { id: 'clamp', cls: 'Instruments', name: 'Clamps', unit: 'clamps', open: [12, 16, 20, 24], add: [0, 2, 4], places: [[CT_ON, 'rest'], [CT_OFF, 'few']] },
  { id: 'retractor', cls: 'Instruments', name: 'Retractors', unit: 'retractors', open: [4, 6, 8], add: [0, 1, 2], places: [[CT_ON, 'rest'], [CT_OFF, 'few']] },
];
// A few words on each place a sheet can name. Practice shows each one the first time it comes up in a round.
export const COUNT_GLOSS = {
  [CT_LOOSE]: 'Field: the sterile area at the wound.', [CT_ON]: 'Field: the sterile area at the wound.',
  [CT_BUCKET]: 'Kick bucket: bin for used sponges.', [CT_BAGS]: 'Counter bags: pockets for used sponges.',
  [CT_BOX]: 'Needle box: for used needles and blades.', [CT_OFF]: 'Off the field: dropped or passed off.',
};
export const COUNT_ACTS = {
  tell: 'Tell the surgeon, stop closing', recount: 'Recount', search: 'Search field and floor', xray: 'X-ray before leaving the room',
  // real steps, but not next: the X-ray put off, and the paperwork
  xlater: 'X-ray later, in recovery', report: 'Write the incident report',
  // never right
  carry: 'Keep closing, look later', later: 'Report it after the case', fix: 'Change the sheet to match', sign: 'Record the count as correct',
};
export const COUNT_NEVER = ['carry', 'later', 'fix', 'sign'];
export const COUNT_ORDER = 'Tell the surgeon and stop closing. Recount. Search. X-ray if still missing.';
// now: what has already happened. q: the question. act: the one right step.
// real: real steps that are wrong at this point (one is always offered). never: never-right options that may fill the rest.
export const COUNT_STAGES = [
  { id: 'ct-tell', act: 'tell', now: 'The count is short.', q: 'FIRST thing you do?', real: ['search', 'xray'], never: ['carry', 'later', 'fix'], why: 'Say it out loud at once. Closing stops while the team looks.' },
  { id: 'ct-recount', act: 'recount', now: 'Surgeon told. Closing has stopped.', q: 'What next?', real: ['xray', 'report'], never: ['carry', 'fix', 'sign'], why: 'Count again, together and out loud, before anything else.' },
  { id: 'ct-search', act: 'search', now: 'Surgeon told. The recount is still short.', q: 'What next?', real: ['xray', 'report'], never: ['carry', 'fix', 'sign'], why: 'Look in the wound, on the field, on the floor and in the bins.' },
  { id: 'ct-xray', act: 'xray', now: 'Surgeon told. Recount and search done. Still missing.', q: 'What next?', real: ['xlater', 'report'], never: ['carry', 'fix', 'sign'], why: 'The X-ray comes before the patient leaves the room, not after.' },
];
const CT_DECK = ['ct-tell', 'ct-tell', 'ct-tell', 'ct-search', 'ct-xray', 'ct-recount'];
export const COUNT_SHARE = 1 / 3;   // about one item in three has a correct count
export const COUNT_CUE = 'Opening plus added. Take away all you can find.';
function makeCount(r, kit, id) {
  if (id === 'ct-xray' && kit.xray === false) id = 'ct-tell';
  const stage = COUNT_STAGES.find(s => s.id === id) || null;
  const open = pick(r, kit.open), added = pick(r, kit.add), total = open + added, missing = stage ? Math.min(total - 1, pick(r, [1, 1, 1, 2])) : 0, found = total - missing;
  let rows;
  if (kit.bag) {   // sponges: full bags off the field, the rest split between the field and the kick bucket
    const bags = kit.bag * Math.max(0, Math.floor(found / kit.bag) - int(r, 0, 1)), rest = found - bags, field = int(r, 0, Math.min(rest, 4));
    rows = [[CT_LOOSE, field], [CT_BUCKET, rest - field]]; if (bags) rows.push([CT_BAGS, bags]);
  } else { const few = int(r, 0, Math.min(found, 3)); rows = kit.places.map(([label, how]) => [label, how === 'few' ? few : found - few]); }
  const work = [added ? `${open} + ${added} = ${total} to find` : `${open} to find`, `${rows.map(x => x[1]).join(' + ')} = ${found} found`, missing ? `${total} − ${found} = ${missing} unaccounted for` : `${total} − ${found} = 0. The count is correct.`];
  const it = { kind: 'count', id: stage ? stage.id : 'ct-ok', name: kit.name + ', ' + (missing ? missing + ' missing' : 'count correct'), title: kit.name, kit: kit.id, cls: kit.cls, open, added, rows, total, found, missing,
    asks: [ask('missing', 'Unaccounted for', kit.unit, missing)], work, cue: COUNT_CUE, pts: stage ? 2 : 1, actions: null };
  if (stage) {   // one real step at the wrong time for certain, then two more from everything else that is wrong here
    const real = pick(r, stage.real), wrong = [real].concat(shuffle(r, stage.real.filter(k => k !== real).concat(stage.never)).slice(0, 2));
    Object.assign(it, { now: stage.now, q: stage.q, act: stage.act, actWhy: stage.why, actions: options(r, stage.act, wrong, k => COUNT_ACTS[k]) });
  }
  return it;
}
// pin: a COUNT_STAGES id or 'ct-ok'. Left out, one item in three is a correct count.
export function genCount(r, pin) {
  const id = pin === 'ct-ok' || COUNT_STAGES.some(s => s.id === pin) ? pin : r() < COUNT_SHARE ? 'ct-ok' : pick(r, CT_DECK);
  return makeCount(r, pick(r, COUNT_KITS), id);
}
// The typed number is right only when it is exactly the number unaccounted for. 0 is an answer here.
export const checkCount = (item, v) => Number.isInteger(v) && v === item.missing;
// A round of either drill: the share of all-correct items is fixed (2 or 3 in 10 for the time-out, 3 or 4 in 10 for the count).
// Count questions and kits are dealt from shuffled decks, and a time-out fault that has come up twice is passed over
// where the card allows, so a round does not repeat itself.
function dealRound(drill, r, n, pin) {
  const share = drill === 'timeout' ? TIMEOUT_SHARE : COUNT_SHARE, nOk = Math.floor(n * share) + (r() < (n * share) % 1 ? 1 : 0);
  const clean = shuffle(r, Array.from({ length: n }, (_, i) => i < nOk)); let deck = [], kits = []; const used = {};
  const deal = () => { if (!deck.length) deck = shuffle(r, CT_DECK); return deck.pop(); };
  return clean.map(ok => {
    if (drill === 'timeout') { const it = genTimeout(r, pin || (ok ? 'to-ok' : 'to-any'), new Set(Object.keys(used).filter(k => used[k] >= 2))); used[it.id] = (used[it.id] || 0) + 1; return it; }
    const id = pin || (ok ? 'ct-ok' : deal()); if (!kits.length) kits = shuffle(r, COUNT_KITS); return makeCount(r, kits.pop(), id); });
}

// ================================================================ 6. BLOOD GAS
// Each item is an arterial blood gas slip, one line about the patient, and one question. Teaching content, not clinically
// reviewed. The rule taught is the standard three-step reading:
//   1. pH below its range is an acidosis, above it an alkalosis.
//   2. The value that moved the same way names it: PaCO2 (high = acid, low = alkaline) is respiratory,
//      HCO3 (low = acid, high = alkaline) is metabolic.
//   3. The other value shows compensation. Still in range: uncompensated. Moved the opposite way with the pH still out:
//      partly compensated. pH back in range, on the side of the first disorder: fully compensated.
// No mixed disorder is ever dealt, and no value sits on or near the end of a range, so every slip has one reading.
//
// GAS holds every number and threshold the drill uses. The stories, options and wording are in the tables after it.
export const GAS = {
  // Normal ranges, printed on the slip beside each value. Below the first number is flagged L, above the second H.
  range: { ph: [7.35, 7.45], pco2: [35, 45], hco3: [22, 26], po2: [80, 100] },
  // No value is dealt closer than this to either end of its range (PaO2: nor to the `low` line), so nothing turns on a boundary.
  clear: { ph: 0.02, pco2: 3, hco3: 2, po2: 3 },
  // Nothing outside these is ever printed.
  limit: { ph: [6.9, 7.7], pco2: [15, 100], hco3: [8, 48], po2: [35, 500] },
  // A fully compensated pH is in range, on its own side of this line and at least `clear.ph` away from it.
  mid: 7.40,
  // pH is worked out from the other two, as an analyser does, so the three always agree:
  // pH = pk + log10(HCO3 / (sol × PaCO2)), rounded to two places.
  hh: { pk: 6.1, sol: 0.03 },
  // Where PaCO2 and HCO3 are drawn from (whole numbers, both ends included) and where the pH must land, for each disorder
  // and each state of compensation. none: only the value that causes the disorder is out of range.
  // full: kept mild, because a large disorder with a pH back in range would in life suggest a second disorder.
  // fit: the usual size of a partial compensation, so the slip looks like a real one. The value that compensates is
  // mul × (the value that causes the disorder) + add, give or take `tol`.
  // safe: [PaCO2, HCO3] used if 400 draws all miss (they do not; the tests draw 2,000 rounds a track).
  draw: {
    normal: { pco2: [38, 42], hco3: [24, 24], ph: [7.37, 7.43], safe: [40, 24] },
    racid: {   // respiratory acidosis: PaCO2 high
      none: { pco2: [48, 72], hco3: [24, 24], ph: [7.13, 7.33], safe: [58, 24] },
      part: { pco2: [55, 80], hco3: [28, 38], ph: [7.25, 7.33], fit: { mul: 0.3, add: 12, tol: 2 }, safe: [64, 31] },
      full: { pco2: [48, 62], hco3: [28, 36], ph: [7.37, 7.38], safe: [57, 32] },
    },
    ralk: {    // respiratory alkalosis: PaCO2 low
      none: { pco2: [24, 32], hco3: [24, 24], ph: [7.47, 7.63], safe: [27, 24] },
      part: { pco2: [22, 30], hco3: [14, 20], ph: [7.47, 7.55], fit: { mul: 0.4, add: 8, tol: 2 }, safe: [26, 19] },
      full: { pco2: [26, 32], hco3: [16, 20], ph: [7.42, 7.43], safe: [29, 18] },
    },
    macid: {   // metabolic acidosis: HCO3 low. No "none": breathing answers within minutes, so a metabolic slip is never dealt uncompensated.
      part: { pco2: [18, 32], hco3: [9, 16], ph: [7.00, 7.33], fit: { mul: 1.5, add: 8, tol: 2 }, safe: [26, 12] },
      full: { pco2: [27, 32], hco3: [15, 20], ph: [7.37, 7.38], safe: [28, 16] },
    },
    malk: {    // metabolic alkalosis: HCO3 high. No "none" (as above) and no "full": breathing can only hold back so far.
      part: { pco2: [48, 58], hco3: [34, 44], ph: [7.47, 7.60], fit: { mul: 0.7, add: 23, tol: 2 }, safe: [49, 37] },
    },
  },
  // PaO2 in mmHg. Under `low` is too little on any oxygen. An oxygenation question only uses three plain cases:
  // lowBand (too low, on room air or on oxygen), okBand (normal, on room air), and far more than needed on high oxygen:
  // highMul times the oxygen percent (60%: 210 to 288, 100%: 350 to 480), never above the ceiling below.
  // Every other slip prints an unremarkable PaO2 from okBand, so the oxygen never competes with the question asked, but:
  // calmBand: an anxious over-breather on room air has healthy lungs and a low PaCO2, so the PaO2 is at the top of normal.
  // copdBand: long-term lung disease on nasal oxygen: under the normal range, and clear of the `low` line.
  low: 60, lowBand: [40, 57], okBand: [83, 97], highMul: [3.5, 4.8], calmBand: [95, 97], copdBand: [63, 75],
  highOxygen: 0.6,   // "high oxygen" means 60% or more
  // What the patient is breathing, as printed, with the fraction of oxygen. The two nasal figures are the usual rule of
  // thumb (about 4% more for each L/min); they are only used for the ceiling below, never asked about.
  oxygen: {
    air: { text: 'Room air (21%)', fio2: 0.21 },
    nc2: { text: 'Nasal, 2 L/min', fio2: 0.28 },
    nc4: { text: 'Nasal, 4 L/min', fio2: 0.36 },
    m60: { text: 'Oxygen mask, 60%', fio2: 0.60 },
    v40: { text: 'Ventilator, 40%', fio2: 0.40 },
    v60: { text: 'Ventilator, 60%', fio2: 0.60 },
    v80: { text: 'Ventilator, 80%', fio2: 0.80 },
    v100: { text: 'Ventilator, 100%', fio2: 1.00 },
  },
  // A PaO2 can never be higher than the oxygen in the air sacs: fio2 × (pb − water) − PaCO2 ÷ rq. The slip stays `gap`
  // under that, so a slow breather on room air is never printed with an oxygen level the lungs could not reach.
  alveolar: { pb: 760, water: 47, rq: 0.8, gap: 5 },
};
// What is printed down the left of the slip, and the units.
export const GAS_ROWS = [['ph', 'pH', ''], ['pco2', 'PaCO2', 'mmHg'], ['hco3', 'HCO3', 'mEq/L'], ['po2', 'PaO2', 'mmHg']];
// The answers a slip can have.
export const GAS_NAMES = { racid: 'Respiratory acidosis', ralk: 'Respiratory alkalosis', macid: 'Metabolic acidosis', malk: 'Metabolic alkalosis', normal: 'Normal gas' };
export const GAS_COMPS = { none: 'Uncompensated', part: 'Partly compensated', full: 'Fully compensated', normal: 'Normal gas' };
// An oxygenation question offers three: on oxygen, too low / normal / too high; on room air there is no oxygen to turn
// down, so the third is `unknown` (never right: the slip always says enough).
export const GAS_OXY = { low: 'Too low: needs more oxygen', ok: 'Normal: no change', high: 'Too high: give less oxygen', unknown: 'Cannot tell from this slip' };
// The answers a compensation question is dealt from: a normal gas (nothing to compensate) is one card in seven.
const G_COMP_DECK = ['none', 'part', 'full', 'none', 'part', 'full', 'normal'];
// First steps, ventilator changes and causes. `makes`: the disorder a cause produces; a cause is only ever offered as a
// wrong option beside a slip that shows a different disorder, so two true causes never sit side by side.
export const GAS_ACTS = {
  // at the bedside
  support: { text: 'Support the breathing' }, calm: { text: 'Rule out cause, slow breaths' }, o2more: { text: 'Give more oxygen' },
  // at the ventilator
  mvUp: { text: 'Raise the rate' }, mvDown: { text: 'Lower the rate' }, keep: { text: 'No change needed' },
  // causes
  stomach: { text: 'Loss of stomach acid', makes: 'malk' }, ketones: { text: 'Acid build-up from diabetes', makes: 'macid' }, stool: { text: 'Bicarbonate lost in stool', makes: 'macid' },
  kidney: { text: 'Kidneys not clearing acid', makes: 'macid' }, overbreathe: { text: 'Anxious over-breathing', makes: 'ralk' }, slowbreath: { text: 'Breathing too slowly', makes: 'racid' },
};
// The question kinds. id: what &show= pins and what drillOfPattern knows. cue: the practice hint (ten words or fewer).
export const GAS_KINDS = [
  { id: 'gas-name', kind: 'name', title: 'Name the disorder', tag: 'Name it', ask: 'What does this gas show?', cue: 'pH first. Then find the value that moved with it.' },
  { id: 'gas-comp', kind: 'comp', title: 'Compensated or not', tag: 'Compensation', ask: 'Compensated or not?', cue: 'Is the other value still normal? Is the pH?' },
  { id: 'gas-oxy', kind: 'oxy', title: 'Oxygenation', tag: 'Oxygen', ask: 'Is this PaO2 too low, fine, or more than needed?', cue: 'Read the PaO2 against the oxygen they are on.' },
  { id: 'gas-step', kind: 'step', title: 'First thing to do', tag: 'First step', ask: 'First thing to do?', cue: 'Name the disorder first. Then read the patient line.' },
  { id: 'gas-vent', kind: 'vent', title: 'Ventilator change', tag: 'Ventilator', ask: 'First ventilator change?', cue: 'Name the disorder first. Then read the patient line.' },
  { id: 'gas-cause', kind: 'cause', title: 'Likely cause', tag: 'Cause', ask: 'Most likely cause?', cue: 'Name the disorder first. Then read the patient line.' },
];
// The question kinds in a round of ten, by track. Respiratory and anesthesia get the ventilator changes; nursing and
// emergency lean on naming the disorder and the first step at the bedside, and are never asked to change a ventilator.
export const GAS_MIX = {
  anesthesia: ['name', 'name', 'comp', 'comp', 'oxy', 'oxy', 'vent', 'vent', 'step', 'cause'],
  respiratory: ['name', 'name', 'comp', 'comp', 'oxy', 'oxy', 'vent', 'vent', 'vent', 'step'],
  nursing: ['name', 'name', 'name', 'name', 'step', 'step', 'step', 'comp', 'oxy', 'cause'],
  emergency: ['name', 'name', 'name', 'name', 'step', 'step', 'step', 'oxy', 'oxy', 'comp'],
};
// The patients. line: the one line about the patient. dis: what the slip shows. comp: the states of compensation the story fits
// (a story about days or years never gets an uncompensated slip, and a sudden one never a compensated slip).
// o2: what they can be breathing, first choice first: the first one that can give the PaO2 to be printed is used (an oxygenation
// question picks any of them). use: the question kinds the story can carry. oxy: the PaO2 case, for an oxygenation question.
// band: where the PaO2 comes from when the question is not about oxygen (okBand if left out). tracks: the only tracks that meet this patient.
// line may be a list: the ventilator patients share their lines, so the line never gives the answer away.
// act / wrong / why: the right option, the wrong ones on offer, and the line shown after the answer in Guided.
// A first step and a ventilator change offer three options, and each of the three is the right answer for some patient,
// so no option can be ruled out, or picked, without reading the slip.
// Rule for `wrong`: nothing offered may be defensible for that patient. So a slow breather is never offered an opioid
// reversal drug or "coach them to breathe" as wrong, an anxious one is never offered a sedative as wrong, a ventilator item
// never offers a change of breath size (some schools change that first), and a cause is never offered beside another
// cause of the same disorder.
const G_VENT = ['On a ventilator after surgery, sedated', 'On a ventilator overnight, sedated'];
const G_BREATHING = ['anesthesia', 'respiratory'], G_BEDSIDE = ['nursing', 'emergency'];
export const GAS_CASES = [
  // respiratory acidosis
  { id: 'opioid', dis: 'racid', comp: ['none'], o2: ['nc2'], use: ['name', 'comp', 'step'], line: 'After an opioid: sleepy, slow shallow breaths',
    act: 'support', wrong: ['calm', 'o2more'], why: 'CO2 is high because the breathing is too slow.' },
  { id: 'sedated', dis: 'racid', comp: ['none'], o2: ['nc2'], use: ['name', 'comp', 'step'], line: 'After sedation: hard to wake, shallow breaths',
    act: 'support', wrong: ['calm', 'o2more'], why: 'CO2 is high because the breathing is too shallow.' },
  { id: 'copd', dis: 'racid', comp: ['full'], o2: ['nc2'], band: 'copdBand', use: ['comp'], line: 'Long-term lung disease (COPD), feels as usual' },
  { id: 'copdflare', dis: 'racid', comp: ['part'], o2: ['nc2'], band: 'copdBand', use: ['name', 'comp'], line: 'COPD, more breathless for two days' },
  { id: 'ventlow', dis: 'racid', comp: ['none'], o2: ['v40'], use: ['name', 'comp', 'vent'], line: G_VENT,
    act: 'mvUp', wrong: ['mvDown', 'keep'], why: 'CO2 is high: more breaths a minute will clear it.' },
  // respiratory alkalosis
  { id: 'anxious', dis: 'ralk', comp: ['none'], o2: ['air'], band: 'calmBand', use: ['name', 'comp', 'step', 'oxy'], oxy: 'ok', line: 'Anxious, breathing fast, fingers tingling',
    act: 'calm', wrong: ['support', 'o2more'], why: 'Fast breathing blows off CO2. Rule out a physical cause, then coach slower breaths.' },
  { id: 'panic', dis: 'ralk', comp: ['none'], o2: ['air'], band: 'calmBand', use: ['name', 'comp', 'step'], line: 'Frightened, breathing very fast, feels dizzy',
    act: 'calm', wrong: ['support', 'o2more'], why: 'Fast breathing blows off CO2. Rule out a physical cause, then coach slower breaths.' },
  { id: 'fever', dis: 'ralk', comp: ['part'], o2: ['air'], use: ['name', 'comp'], line: 'Fever, breathing fast for three days' },
  { id: 'pregnant', dis: 'ralk', comp: ['full'], o2: ['air'], use: ['comp'], line: 'Late pregnancy, feels well' },
  { id: 'venthigh', dis: 'ralk', comp: ['none'], o2: ['v40'], use: ['name', 'comp', 'vent'], line: G_VENT,
    act: 'mvDown', wrong: ['mvUp', 'keep'], why: 'CO2 is low: fewer breaths a minute will let it rise.' },
  // metabolic acidosis
  { id: 'dka', dis: 'macid', comp: ['part'], o2: ['air'], use: ['name', 'comp', 'cause'], line: 'Diabetic, very high sugar, deep fast breaths',
    act: 'ketones', wrong: ['stomach', 'overbreathe', 'slowbreath'], why: 'Without insulin the body makes acids. The fast breathing is compensation.' },
  { id: 'diarrhea', dis: 'macid', comp: ['part'], o2: ['air'], use: ['name', 'comp', 'cause'], line: 'Severe diarrhea for four days',
    act: 'stool', wrong: ['stomach', 'overbreathe', 'slowbreath'], why: 'Diarrhea carries bicarbonate out, so acid is left behind.' },
  { id: 'dialysis', dis: 'macid', comp: ['part'], o2: ['air'], use: ['name', 'comp', 'cause'], line: 'Kidney failure, missed dialysis twice',
    act: 'kidney', wrong: ['stomach', 'overbreathe', 'slowbreath'], why: 'Failing kidneys cannot clear the acid the body makes each day.' },
  { id: 'ckd', dis: 'macid', comp: ['full'], o2: ['air'], tracks: G_BEDSIDE, use: ['comp'], line: 'Long-term kidney disease, feels as usual' },
  // metabolic alkalosis
  { id: 'vomit', dis: 'malk', comp: ['part'], o2: ['air', 'nc2'], use: ['name', 'comp', 'cause'], line: 'Vomiting for three days',
    act: 'stomach', wrong: ['ketones', 'stool', 'kidney', 'overbreathe', 'slowbreath'], why: 'Stomach acid is lost, so the blood turns alkaline.' },
  { id: 'suction', dis: 'malk', comp: ['part'], o2: ['air', 'nc2'], use: ['name', 'comp', 'cause'], line: 'Stomach tube on suction for four days',
    act: 'stomach', wrong: ['ketones', 'stool', 'kidney', 'overbreathe', 'slowbreath'], why: 'Stomach acid is lost, so the blood turns alkaline.' },
  // normal
  { id: 'well', dis: 'normal', o2: ['air'], use: ['name', 'comp', 'oxy'], oxy: 'ok', line: 'Before planned surgery, feels well' },
  { id: 'rest', dis: 'normal', o2: ['air'], use: ['name', 'comp', 'oxy'], oxy: 'ok', line: 'Routine check, comfortable at rest' },
  { id: 'ventok', dis: 'normal', o2: ['v40'], use: ['name', 'comp', 'vent'], line: G_VENT,
    act: 'keep', wrong: ['mvUp', 'mvDown'], why: 'Every value is in range: leave the settings alone.' },
  // oxygenation (the first also carries a first step: with a PaO2 this low, oxygen comes before anything else)
  { id: 'chest', dis: 'ralk', comp: ['none'], o2: ['air'], band: 'lowBand', use: ['oxy', 'step'], oxy: 'low', line: 'Chest infection, breathless, lips look blue',
    act: 'o2more', wrong: ['support', 'calm'], why: 'PaO2 is under 60. Oxygen comes first; the fast breathing follows from it.' },
  { id: 'chesto2', dis: 'ralk', comp: ['none'], o2: ['nc2', 'nc4'], use: ['oxy'], oxy: 'low', line: 'Chest infection, on oxygen, still breathless' },
  { id: 'ventwet', dis: 'normal', o2: ['v60'], tracks: G_BREATHING, use: ['oxy'], oxy: 'low', line: 'On a ventilator, infection in both lungs' },
  { id: 'ventrich', dis: 'normal', o2: ['v60', 'v80', 'v100'], tracks: G_BREATHING, use: ['oxy'], oxy: 'high', line: 'On a ventilator, just back from surgery' },
  { id: 'maskrich', dis: 'normal', o2: ['m60'], tracks: G_BEDSIDE, use: ['oxy'], oxy: 'high', line: 'On a 60% oxygen mask after surgery' },
];
// The line shown after the answer in Guided: the rule, in one sentence of about 14 words at most.
export const GAS_WHY = {
  name: { racid: 'pH low, CO2 high: the breathing is the cause.', ralk: 'pH high, CO2 low: the breathing is the cause.', macid: 'pH low, HCO3 low: the cause is metabolic, not the breathing.', malk: 'pH high, HCO3 high: the cause is metabolic, not the breathing.', normal: 'pH, CO2 and HCO3 all sit inside their ranges.' },
  // a name question on a partly compensated slip: both values have moved, and only one moved the way the pH did
  both: { racid: 'pH low, CO2 high: the breathing. HCO3 rose only to compensate.', ralk: 'pH high, CO2 low: the breathing. HCO3 fell only to compensate.', macid: 'pH low, HCO3 low: metabolic. CO2 fell only to compensate.', malk: 'pH high, HCO3 high: metabolic. CO2 rose only to compensate.' },
  comp: { none: 'One value explains the pH. The other is still normal.', part: 'The other value has moved to help, but the pH is still off.', full: 'Both values are off, yet the pH is back in range.', normal: 'All three values are in range: nothing to compensate.' },
  oxy: { low: `PaO2 under ${GAS.low} is too low, whatever oxygen is running.`, ok: `PaO2 of ${GAS.range.po2[0]} to ${GAS.range.po2[1]} on room air is normal.`, high: `PaO2 far above ${GAS.range.po2[1]} on high oxygen: more than needed.` },
};
// A few words on each value, shown once a round in Guided the first time a question turns on it.
export const GAS_GLOSS = { pco2: 'PaCO2: carbon dioxide. Breathing sets it.', hco3: 'HCO3: bicarbonate. The kidneys set it.', po2: 'PaO2: oxygen in the blood.' };
const G_OXY_TAG = { low: 'too low', ok: 'normal on room air', high: 'more than needed' };   // for the saved label

export const gasPh = (pco2, hco3) => Math.round((GAS.hh.pk + Math.log10(hco3 / (GAS.hh.sol * pco2))) * 100) / 100;
export const gasFlag = (key, v) => v < GAS.range[key][0] ? 'L' : v > GAS.range[key][1] ? 'H' : '';
// The highest PaO2 the slip may print for someone breathing this oxygen with this PaCO2.
export const gasCeiling = (o2, pco2) => { const a = GAS.alveolar; return Math.floor(GAS.oxygen[o2].fio2 * (a.pb - a.water) - pco2 / a.rq - a.gap); };
// Inside the limits, and clear of both ends of the normal range (and, for PaO2, of the `low` line).
export const gasClear = (key, v) => v >= GAS.limit[key][0] && v <= GAS.limit[key][1] && GAS.range[key].concat(key === 'po2' ? [GAS.low] : []).every(b => Math.abs(v - b) >= GAS.clear[key] - 1e-9);
function gasAcidBase(r, dis, comp) {
  const w = dis === 'normal' ? GAS.draw.normal : GAS.draw[dis][comp], resp = dis === 'racid' || dis === 'ralk', inside = (v, b) => v >= b[0] - 1e-9 && v <= b[1] + 1e-9;
  for (let i = 0; i < 400; i++) {
    let pco2 = int(r, w.pco2[0], w.pco2[1]), hco3 = int(r, w.hco3[0], w.hco3[1]);
    if (w.fit) { const other = Math.round(w.fit.mul * (resp ? pco2 : hco3) + w.fit.add) + int(r, -w.fit.tol, w.fit.tol); if (resp) hco3 = other; else pco2 = other; }
    const ph = gasPh(pco2, hco3);
    if (inside(pco2, w.pco2) && inside(hco3, w.hco3) && inside(ph, w.ph) && gasClear('pco2', pco2) && gasClear('hco3', hco3) && gasClear('ph', ph) && (comp !== 'full' || Math.abs(ph - GAS.mid) >= GAS.clear.ph - 1e-9)) return { pco2, hco3, ph };
  }
  return { pco2: w.safe[0], hco3: w.safe[1], ph: gasPh(w.safe[0], w.safe[1]) };
}
function gasOxygen(r, c, pco2, kind) {
  const ask = kind === 'oxy', high = ask && c.oxy === 'high', list = (ask ? shuffle(r, c.o2) : c.o2).filter(k => !high || GAS.oxygen[k].fio2 >= GAS.highOxygen), pct = GAS.range.po2[1];
  // the band the PaO2 is drawn from; "more than needed" scales with the oxygen percent
  const bandFor = o2 => high ? GAS.highMul.map(m => Math.round(m * GAS.oxygen[o2].fio2 * pct)) : ask && c.oxy === 'low' ? GAS.lowBand : GAS[c.band] || GAS.okBand;
  for (const o2 of list) { const band = bandFor(o2), hi = Math.min(band[1], gasCeiling(o2, pco2)); if (hi >= band[0] && gasClear('po2', band[0]) && gasClear('po2', hi)) return { o2, po2: int(r, band[0], hi) }; }
  const o2 = list[list.length - 1]; return { o2, po2: bandFor(o2)[0] };
}
const gasKind = k => GAS_KINDS.find(x => x.kind === k || x.id === k);
const gasCases = (kind, track) => GAS_CASES.filter(c => c.use.includes(kind) && (!c.tracks || c.tracks.includes(track)));
const gasLines = c => [].concat(c.line);
const lower = s => s.charAt(0).toLowerCase() + s.slice(1);
// One item. kind: a GAS_KINDS kind. c: the patient. comp: the state of compensation (one the patient's story fits).
function gasItem(r, track, kind, c, comp, line) {
  const K = gasKind(kind), ab = gasAcidBase(r, c.dis, comp), ox = gasOxygen(r, c, ab.pco2, kind), v = { ph: ab.ph, pco2: ab.pco2, hco3: ab.hco3, po2: ox.po2 };
  const rows = GAS_ROWS.map(([key, label, unit]) => { const b = GAS.range[key], two = key === 'ph';
    return { key, label, unit, value: two ? v[key].toFixed(2) : String(v[key]), flag: gasFlag(key, v[key]), range: two ? b[0].toFixed(2) + '–' + b[1].toFixed(2) : b[0] + '–' + b[1] }; });
  const state = c.dis === 'normal' ? 'normal' : comp;
  let opts, why, tag, gloss = ['pco2', 'hco3'];
  if (kind === 'name') { opts = options(r, c.dis, Object.keys(GAS_NAMES), k => GAS_NAMES[k]); why = (comp === 'part' ? GAS_WHY.both : GAS_WHY.name)[c.dis]; tag = lower(GAS_NAMES[c.dis]); }
  else if (kind === 'comp') { opts = options(r, state, Object.keys(GAS_COMPS), k => GAS_COMPS[k]); why = GAS_WHY.comp[state]; tag = lower(GAS_COMPS[state]); }
  else if (kind === 'oxy') { opts = options(r, c.oxy, ['low', 'ok', ox.o2 === 'air' ? 'unknown' : 'high'], k => GAS_OXY[k], 3); why = GAS_WHY.oxy[c.oxy]; tag = G_OXY_TAG[c.oxy]; gloss = ['po2']; }
  else { opts = options(r, c.act, c.wrong, k => GAS_ACTS[k].text, c.wrong.length < 3 ? 3 : undefined); why = c.why; tag = lower(GAS_ACTS[c.act].text); }
  const right = opts.find(o => o.correct).text, on = GAS.oxygen[ox.o2].text;
  return { kind: 'gas', id: K.id, q: kind, track, case: c.id, dis: c.dis, comp: state, oxy: kind === 'oxy' ? c.oxy : null, ph: v.ph, pco2: v.pco2, hco3: v.hco3, po2: v.po2, o2: ox.o2,
    slip: { no: String(int(r, 10000, 99999)), time: two(int(r, 0, 23)) + ':' + two(int(r, 0, 59)), rows, on },
    story: line || gasLines(c)[0], ask: K.ask, options: opts, right, why, cue: K.cue, gloss, title: K.title, name: K.tag + ': ' + tag,
    read: `pH ${rows[0].value} · PaCO2 ${v.pco2} · HCO3 ${v.hco3} · PaO2 ${v.po2} · ${on}`, pts: 1 };
}
const G_STORY_MOST = [GAS_OXY.low, GAS_OXY.ok].length;   // a round shows one patient line at most twice
// The states a name question may show: never a fully compensated slip, where the pH itself is in range.
const G_NAME_COMPS = ['none', 'none', 'part'];
// One item on its own (a round deals from decks instead, so it does not repeat itself). kind: a GAS_KINDS kind or id;
// left out, one the track's mix holds. A ventilator change asked of a track that has none becomes a first step.
// used: lines a round has already shown twice (a Set), which are not dealt again while another patient fits.
export function genGas(track, r, kind, want, used) {
  const tr = GAS_MIX[track] ? track : 'anesthesia', mix = GAS_MIX[tr], K = gasKind(kind); let k = K ? K.kind : pick(r, mix), comp = null;
  if (k === 'vent' && !mix.includes('vent')) k = 'step';
  const free = c => gasLines(c).filter(l => !used || !used.has(l));
  let pool = gasCases(k, tr);
  // where ventilator changes are asked, the ventilator patients are kept for those questions
  if (k !== 'vent' && mix.includes('vent') && pool.some(c => !c.use.includes('vent'))) pool = pool.filter(c => !c.use.includes('vent'));
  if (k === 'name') { const dis = GAS_NAMES[want] ? want : pick(r, Object.keys(GAS_NAMES)); pool = pool.filter(c => c.dis === dis && (dis === 'normal' || c.comp.some(x => x !== 'full'))); }
  else if (k === 'comp') { comp = GAS_COMPS[want] ? want : pick(r, G_COMP_DECK); pool = pool.filter(c => comp === 'normal' ? c.dis === 'normal' : c.dis !== 'normal' && c.comp.includes(comp)); }
  else if (k === 'oxy') { const ox = G_OXY_TAG[want] ? want : pick(r, Object.keys(G_OXY_TAG)); pool = pool.filter(c => c.oxy === ox); }
  else if (pool.some(c => c.id === want && free(c).length)) pool = pool.filter(c => c.id === want);
  if (pool.some(c => free(c).length)) pool = pool.filter(c => free(c).length);
  const c = pick(r, pool), line = pick(r, free(c).length ? free(c) : gasLines(c));
  if (c.dis === 'normal') comp = null; else if (k !== 'comp') comp = pick(r, k === 'name' ? G_NAME_COMPS.filter(x => c.comp.includes(x)) : c.comp);
  return gasItem(r, track, k, c, comp, line);
}
// A round: the track's mix, shuffled. Answers and patients are dealt from shuffled decks, so the names asked for in a
// round are all different, and so are the first steps, until a deck runs out. pin: a GAS_KINDS id, to fill the round with it.
function dealGas(track, r, n, pin) {
  const tr = GAS_MIX[track] ? track : 'anesthesia', mix = GAS_MIX[tr], decks = {}, out = [], shown = {}, used = new Set(); let kinds = [];
  const deal = (key, cards) => { if (!decks[key] || !decks[key].length) decks[key] = shuffle(r, cards); return decks[key].pop(); };
  for (let i = 0; i < n; i++) {
    if (!kinds.length) kinds = shuffle(r, mix);
    let k = pin ? gasKind(pin).kind : kinds.pop(); if (k === 'vent' && !mix.includes('vent')) k = 'step';
    const want = k === 'name' ? deal(k, Object.keys(GAS_NAMES)) : k === 'comp' ? deal(k, G_COMP_DECK) : k === 'oxy' ? deal(k, Object.keys(G_OXY_TAG)) : deal(k, gasCases(k, tr).map(c => c.id));
    const it = genGas(track, r, k, want, used); out.push(it);
    shown[it.story] = (shown[it.story] || 0) + 1; if (shown[it.story] >= G_STORY_MOST) used.add(it.story);
  }
  return out;
}
// One of the options is right. k: the place of the option tapped.
export const checkGas = (item, k) => Number.isInteger(k) && !!item.options[k] && item.options[k].correct === true;

// ================================================================ rounds and questions
function options(r, right, near, text, n = 4) {
  const seen = new Set([text(right)]), opts = [{ id: right, text: text(right), correct: true }];
  for (const id of shuffle(r, near)) { if (opts.length >= n) break; const t = text(id); if (id === right || seen.has(t)) continue; seen.add(t); opts.push({ id, text: t, correct: false }); }
  return shuffle(r, opts);
}
// A pattern question: what it is (4 choices), then the first thing to do (4 choices).
export function buildQuestion(drill, id, track, r) {
  const set = drill === 'capno' ? CAPNO : MONITOR, p = set.find(x => x.id === id), nameOf = k => set.find(x => x.id === k).name;
  return { kind: drill, id, track, name: p.name, title: p.name, def: p, seed: Math.floor(r() * 1e9) + 1,
    labels: options(r, id, p.near, nameOf), actions: options(r, p.act, p.actNear, k => actionText(k, track)) };
}
export function genRound(drill, track, seed, opts = {}) {
  const r = rng(seed), n = opts.n || ROUND;
  if (!TRACKS.some(t => t.id === track)) track = 'anesthesia';
  track = trackForDrill(drill, track);   // a drill asked for on a track that does not list it is played on one that does
  if (drill === 'timeout' || drill === 'count') { const ids = drill === 'timeout' ? TIMEOUT.map(t => t.id).concat('to-ok') : COUNT_STAGES.map(t => t.id).concat('ct-ok'); return dealRound(drill, r, n, ids.includes(opts.pin) ? opts.pin : null).map(it => Object.assign(it, { track })); }
  if (drill === 'gas') return dealGas(track, r, n, GAS_KINDS.some(k => k.id === opts.pin) ? opts.pin : null).map(it => Object.assign(it, { track }));
  if (drill === 'dose') {
    const out = []; let fams = [];
    for (let i = 0; i < n; i++) { if (!fams.length) fams = shuffle(r, DOSE_FAMILIES[track]); out.push(genDose(track, r, opts.pin && GEN[opts.pin] ? opts.pin : fams.pop())); }
    return out;
  }
  const set = drill === 'capno' ? CAPNO : MONITOR, pin = opts.pin && set.some(x => x.id === opts.pin) ? opts.pin : null;
  let ids = shuffle(r, set.map(x => x.id)); while (ids.length < n) ids = ids.concat(shuffle(r, set.map(x => x.id)));
  return ids.slice(0, n).map(id => buildQuestion(drill, pin || id, track, r));
}
export const drillOfPattern = id => CAPNO.some(x => x.id === id) ? 'capno' : MONITOR.some(x => x.id === id) ? 'monitor' : GEN[id] ? 'dose' : id === 'to-ok' || TIMEOUT.some(x => x.id === id) ? 'timeout' : id === 'ct-ok' || COUNT_STAGES.some(x => x.id === id) ? 'count' : GAS_KINDS.some(x => x.id === id) ? 'gas' : null;
export const trackOfFamily = fam => Object.keys(DOSE_FAMILIES).find(t => DOSE_FAMILIES[t].includes(fam)) || null;
