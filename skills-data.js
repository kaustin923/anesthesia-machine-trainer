/*
 * Skill Checks: data, item generators, waveform generators and answer checking.
 * No DOM in this file, so it runs in the browser and in Node (see test/skills.test.js).
 *
 * Teaching content. Nothing here has been clinically reviewed. Every dose, concentration and first action
 * is listed in plain tables below so a clinician can read and correct them in one place.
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
  { id: 'anesthesia', name: 'Anesthesia', who: 'Nurse anesthesia, anesthesia assistant' },
  { id: 'emergency', name: 'Emergency', who: 'Paramedic, EMT' },
  { id: 'nursing', name: 'Nursing', who: 'Nursing student' },
  { id: 'respiratory', name: 'Respiratory', who: 'Respiratory therapy' },
];
export const DRILLS = [
  { id: 'dose', name: 'Dose math', line: 'Label, wristband, keypad.' },
  { id: 'capno', name: 'Read the CO2 trace', line: 'Name it. Then act.' },
  { id: 'monitor', name: 'Read the monitor', line: 'What is wrong? First move?' },
];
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
  cprShock: { all: 'CPR and defibrillate', nursing: 'Call code, CPR, defibrillate', respiratory: 'Call code, CPR, defibrillate' },
  cprEpi: { all: 'CPR and epinephrine', nursing: 'Call code, CPR, epinephrine', respiratory: 'Call code, CPR, epinephrine' },
  atropine: { all: 'Give atropine' },
  cause: { all: 'Treat the cause' },
  rate: { all: 'Rate-control drug' },
  vagal: { all: 'Vagal maneuvers' },
  cardiovert: { all: 'Synchronized shock' },
  oxygen: { all: 'Open airway, give oxygen', anesthesia: '100% oxygen, check airway', nursing: 'Give oxygen, get help' },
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
// near: the wrong names offered. None may be true of the numbers shown: no "Hypotension" beside a low pressure,
// no "Sinus tachycardia" beside a sinus rhythm over 100, no "Normal sinus rhythm" beside a normal one.
export const MONITOR = [
  { id: 'sinus', name: 'Normal sinus rhythm', rhythm: 'sinus', hr: 72, spo2: 98, bp: [122, 76], rr: 14, et: 37, pleth: 'normal', state: 'Awake, comfortable',
    cue: 'Regular, narrow, a P before every beat.', why: 'Regular, 60 to 100, a P wave before each narrow beat.', act: 'watch', actWhy: 'Nothing to fix. Keep scanning.',
    near: ['tachy', 'brady', 'afib', 'pea', 'artefact'], actNear: ['oxygen', 'atropine', 'vagal', 'rate', 'cardiovert'] },
  { id: 'brady', name: 'Sinus bradycardia', rhythm: 'sinus', hr: 38, spo2: 96, bp: [76, 42], rr: 16, et: 33, pleth: 'small', state: 'Dizzy, pale, sweating', alarm: 'med',
    cue: 'Normal beats, far too slow. Pressure is low.', why: 'Normal-looking beats under 50 with a low pressure: slow and unstable.', act: 'atropine', actWhy: 'Slow with poor perfusion: atropine first, pacing if it fails.',
    near: ['sinus', 'pea', 'asystole', 'afib'], actNear: ['watch', 'cprEpi', 'vagal', 'cardiovert', 'adenosine'] },
  { id: 'tachy', name: 'Sinus tachycardia', rhythm: 'sinus', hr: 128, spo2: 97, bp: [138, 84], rr: 20, et: 34, pleth: 'normal', state: 'Awake, in pain after surgery', sceneFor: { emergency: 'Awake, in pain, broken ankle' },
    cue: 'Fast but regular, P waves still there.', why: 'Regular, narrow, P waves present, 100 to 150: the heart is answering something.', act: 'cause', actWhy: 'Pain, bleeding, fever, fear. Fix that, not the rate.',
    near: ['svt', 'afib', 'sinus', 'vt'], actNear: ['cardiovert', 'adenosine', 'vagal', 'atropine', 'cprShock'] },
  { id: 'afib', name: 'Atrial fibrillation', rhythm: 'af', hr: 124, spo2: 96, bp: [118, 72], rr: 18, et: 35, pleth: 'normal', state: 'Alert, feels palpitations',
    cue: 'Irregular beats, no P waves.', why: 'Irregularly irregular, narrow, a wavy baseline with no P waves.', act: 'rate', actWhy: 'Stable with a good pressure: slow the rate with a drug.',
    near: ['svt', 'tachy', 'vf', 'sinus', 'artefact'], actNear: ['cprShock', 'atropine', 'adenosine', 'vagal', 'cprEpi'] },
  { id: 'svt', name: 'Supraventricular tachycardia', rhythm: 'svt', hr: 192, spo2: 97, bp: [112, 70], rr: 20, et: 34, pleth: 'small', state: 'Alert, heart racing', alarm: 'med',
    cue: 'Narrow, very fast, perfectly regular.', why: 'Narrow and regular above 150 with no clear P waves.', act: 'vagal', actWhy: 'Stable: vagal maneuvers first, adenosine next.',
    near: ['tachy', 'afib', 'vt', 'vf'], actNear: ['cprShock', 'atropine', 'cause', 'cprEpi', 'watch'] },
  { id: 'vtp', name: 'Ventricular tachycardia', rhythm: 'vt', hr: 178, spo2: 92, bp: [78, 44], rr: 24, et: 27, pleth: 'small', state: 'Chest pain, confused. Pulse present.', alarm: 'high',
    cue: 'Wide and fast. Pulse present, pressure low.', why: 'Wide, fast, regular. There is a pulse but the pressure is failing.', act: 'cardiovert', actWhy: 'Unstable with a pulse: synchronized shock.',
    near: ['svt', 'vf', 'tachy', 'afib'], actNear: ['cprShock', 'vagal', 'atropine', 'cause', 'watch'] },
  { id: 'vt', name: 'Ventricular tachycardia', rhythm: 'vt', hr: 184, spo2: null, bp: null, rr: 0, et: 0, pleth: 'flat', state: 'Unresponsive. No pulse.', alarm: 'high',
    cue: 'Wide and fast, no pulse: shockable.', why: 'Wide, fast, regular, and no pulse: a shockable arrest.', act: 'cprShock', actWhy: 'No pulse and shockable: compressions, then shock as soon as the pads are on.',
    near: ['svt', 'vf', 'pea', 'tachy'], actNear: ['cprEpi', 'cardiovert', 'vagal', 'atropine', 'adenosine'] },
  { id: 'vf', name: 'Ventricular fibrillation', rhythm: 'vf', hr: null, spo2: null, bp: null, rr: 0, et: 0, pleth: 'flat', state: 'Unresponsive. No pulse.', alarm: 'high',
    cue: 'Chaos with no real beats: shockable.', why: 'Chaotic, no beats to count, no pulse: a shockable arrest.', act: 'cprShock', actWhy: 'Compressions, then shock as soon as the pads are on.',
    near: ['vt', 'asystole', 'afib', 'artefact'], actNear: ['cprEpi', 'cardiovert', 'atropine', 'vagal', 'adenosine'] },
  { id: 'asystole', name: 'Asystole', rhythm: 'flat', hr: 0, spo2: null, bp: null, rr: 0, et: 0, pleth: 'flat', state: 'Unresponsive. No pulse.', alarm: 'high',
    cue: 'Flat line, no pulse: not shockable.', why: 'A flat line and no pulse. There is nothing to shock.', act: 'cprEpi', actWhy: 'Not shockable: compressions and epinephrine, look for a cause.',
    near: ['vf', 'pea', 'brady', 'artefact'], actNear: ['cprShock', 'cardiovert', 'atropine', 'rate', 'vagal'] },
  { id: 'pea', name: 'Pulseless electrical activity', rhythm: 'pea', hr: 64, spo2: null, bp: null, rr: 0, et: 0, pleth: 'flat', state: 'Unresponsive. No pulse.', alarm: 'high',
    cue: 'Looks organised, but there is no pulse.', why: 'An organised rhythm on the screen, flat pleth, no pulse.', act: 'cprEpi', actWhy: 'Not shockable: compressions and epinephrine, look for a cause.',
    near: ['sinus', 'brady', 'artefact', 'asystole'], actNear: ['cprShock', 'cardiovert', 'atropine', 'watch', 'rate'] },
  { id: 'hypox', name: 'Hypoxia', rhythm: 'sinus', hr: 114, spo2: 84, bp: [134, 82], rr: 28, et: 31, pleth: 'normal', state: 'Drowsy, blue lips, breathing fast', alarm: 'high',
    cue: 'Clean pleth, low number: it is real.', why: 'Saturation in the 80s with a strong, clean pleth wave: believe it.', act: 'oxygen', actWhy: 'Oxygen and an open airway come before the reason.',
    near: ['artefact', 'hypot', 'sinus', 'afib'], actNear: ['reseat', 'watch', 'atropine', 'vagal', 'rate'] },
  { id: 'hypot', name: 'Hypotension', rhythm: 'sinus', hr: 116, spo2: 95, bp: [74, 38], rr: 22, et: 28, pleth: 'small', state: 'Pale, clammy, slow to answer', alarm: 'high',
    cue: 'Pressure is low. Heart is fast to compensate.', why: 'Low pressure, fast heart, small pleth wave: perfusion is failing.', act: 'pressure', actWhy: 'Restore the pressure while you look for the reason.',
    near: ['sinus', 'hypox', 'pea', 'brady'], actNear: ['atropine', 'vagal', 'cprShock', 'reseat', 'watch'] },
  { id: 'artefact', name: 'Loose probe', rhythm: 'sinus', hr: 76, spo2: 83, bp: [124, 78], rr: 14, et: 37, pleth: 'noise', state: 'Chatting, pink, shivering', alarm: 'med',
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
  if (drill === 'dose') {
    const out = []; let fams = [];
    for (let i = 0; i < n; i++) { if (!fams.length) fams = shuffle(r, DOSE_FAMILIES[track]); out.push(genDose(track, r, opts.pin && GEN[opts.pin] ? opts.pin : fams.pop())); }
    return out;
  }
  const set = drill === 'capno' ? CAPNO : MONITOR, pin = opts.pin && set.some(x => x.id === opts.pin) ? opts.pin : null;
  let ids = shuffle(r, set.map(x => x.id)); while (ids.length < n) ids = ids.concat(shuffle(r, set.map(x => x.id)));
  return ids.slice(0, n).map(id => buildQuestion(drill, pin || id, track, r));
}
export const drillOfPattern = id => CAPNO.some(x => x.id === id) ? 'capno' : MONITOR.some(x => x.id === id) ? 'monitor' : GEN[id] ? 'dose' : null;
export const trackOfFamily = fam => Object.keys(DOSE_FAMILIES).find(t => DOSE_FAMILIES[t].includes(fam)) || null;
