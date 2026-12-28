'use strict';
/*
 * Patient layer for the operating-room simulator: drug effects, breathing drive, blood pressure,
 * heart rate, neuromuscular block. It sits on top of the breathing-system engine (engine.js) and
 * feeds it respiratory drive and airway resistance.
 *
 * Teaching model. Time courses and effect sizes are simplified approximations of textbook behaviour
 * for a bolus induction; they have not been clinically reviewed.
 */
(function (root) {
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  // unit: what the learner types. conc: per mL. on/off: effect-site time constants (s). perKg: effect scales with dose per kg.
  const DRUGS = {
    midazolam:      { name: 'Midazolam', cls: 'Benzodiazepine', unit: 'mg', conc: 1, label: '#f08a24', on: 120, off: 1800 },
    fentanyl:       { name: 'Fentanyl', cls: 'Opioid', unit: 'mcg', conc: 50, label: '#58b5e8', on: 100, off: 1500, perKg: true },
    lidocaine:      { name: 'Lidocaine 2%', cls: 'Local anesthetic', unit: 'mg', conc: 20, label: '#9aa4ad', on: 45, off: 600, perKg: true },
    propofol:       { name: 'Propofol', cls: 'Induction agent', unit: 'mg', conc: 10, label: '#f5e04a', on: 20, off: 420, perKg: true },
    rocuronium:     { name: 'Rocuronium', cls: 'Neuromuscular blocker', unit: 'mg', conc: 10, label: '#ef5350', on: 45, off: 2400, perKg: true },
    succinylcholine:{ name: 'Succinylcholine', cls: 'Neuromuscular blocker', unit: 'mg', conc: 20, label: '#ef5350', on: 60, off: 300, perKg: true },
    phenylephrine:  { name: 'Phenylephrine', cls: 'Vasopressor', unit: 'mcg', conc: 100, label: '#b08adf', on: 30, off: 240 },
    ephedrine:      { name: 'Ephedrine', cls: 'Vasopressor', unit: 'mg', conc: 5, label: '#b08adf', on: 60, off: 600 },
    glycopyrrolate: { name: 'Glycopyrrolate', cls: 'Anticholinergic', unit: 'mg', conc: 0.2, label: '#6fbf73', on: 90, off: 1800 },
    atropine:       { name: 'Atropine', cls: 'Anticholinergic', unit: 'mg', conc: 0.4, label: '#6fbf73', on: 45, off: 1200 },
    cefazolin:      { name: 'Cefazolin', cls: 'Antibiotic', unit: 'mg', conc: 100, label: '#e8e8e8', on: 60, off: 7200 },
    ondansetron:    { name: 'Ondansetron', cls: 'Antiemetic', unit: 'mg', conc: 2, label: '#e8c9a0', on: 60, off: 7200 },
    dexamethasone:  { name: 'Dexamethasone', cls: 'Antiemetic / steroid', unit: 'mg', conc: 4, label: '#e8c9a0', on: 60, off: 7200 },
    sugammadex:     { name: 'Sugammadex', cls: 'Reversal agent', unit: 'mg', conc: 100, label: '#f2a3b8', on: 30, off: 7200, perKg: true },
    neostigmine:    { name: 'Neostigmine', cls: 'Reversal agent', unit: 'mg', conc: 1, label: '#f2a3b8', on: 150, off: 3000, perKg: true },
  };

  function weights(p) {
    const inches = p.ht / 2.54, male = p.sex === 'M';
    const ibw = Math.max(40, (male ? 50 : 45.5) + 2.3 * (inches - 60));
    const bmi = p.wt / Math.pow(p.ht / 100, 2);
    const lbw = male ? 9270 * p.wt / (6680 + 216 * bmi) : 9270 * p.wt / (8780 + 244 * bmi);
    return { ibw, bmi, lbw, obese: bmi >= 35 };
  }

  class Patient {
    constructor(p) {
      this.p = p;
      Object.assign(this, weights(p));
      this.sens = p.sens || 1;          // sensitivity to hypnotics (older and frail patients need less)
      this.hemoSens = p.hemoSens || 1;  // how far blood pressure falls for a given drug effect
      this.t = 0;
      this.A = {}; this.Ce = {}; this.pending = [];
      for (const k in DRUGS) { this.A[k] = 0; this.Ce[k] = 0; }
      this.given = [];                  // {t, drug, amount}
      this.stim = 0;                    // laryngoscopy / surgical stimulation, 0..1
      this.surg = 0;                    // steady surgical stimulation after incision
      this.anxiety = 1;
      this.map = p.map; this.hr = p.hr; this.mapTarget = p.map;
      this.block = 0; this.hyp = 0; this.drive = 1; this.macFrac = 0;
      this.sugCap = 0;                  // rocuronium the sugammadex on board can still bind (same units as A.rocuronium)
      this.awareT = 0; this.lowMapT = 0; this.minMap = p.map; this.fascT = -1;
      this.nibp = { on: false, interval: 150, last: -999, measuring: -1, sys: null, dia: null, map: null, at: null };
    }
    // Weight the model (and the debrief) uses for a per-kg drug.
    doseWt(drug) {
      if (!this.obese) return this.p.wt;
      if (drug === 'succinylcholine' || drug === 'sugammadex' || drug === 'neostigmine') return this.p.wt;
      if (drug === 'rocuronium') return this.ibw;
      return this.lbw;
    }
    give(drug, amount) {
      const d = DRUGS[drug]; if (!d || !(amount > 0)) return;
      this.given.push({ t: this.t, drug, amount });
      this.pending.push({ t: this.t + 15, drug, amount });   // arm-to-brain circulation time
    }
    // once roused at the end of a case, a patient does not drift straight back to sleep at the threshold
    get conscious() { return this.hyp < (this.roused ? 1.3 : 1); }
    // Depth the hypnotic already pushed will reach within the next half minute (propofol peaks near 0.85 of the central level).
    get hypAhead() { let a = this.A.propofol; for (const b of this.pending) if (b.drug === 'propofol') a += b.amount / this.doseWt('propofol'); return Math.max(this.hyp, 0.85 * a * this.sens + this.macFrac / 0.35 + this.Ce.midazolam * this.sens * 0.12 + this.Ce.fentanyl * 0.08); }
    get tof() { const b = this.block; return b < 0.75 ? 4 : b < 0.8 ? 3 : b < 0.85 ? 2 : b < 0.9 ? 1 : 0; }
    // quantitative train-of-four ratio (fourth twitch over first); 0.9 or more is the usual bar for extubation
    get tofRatio() { return this.tof < 4 ? 0 : clamp(1 - this.block / 0.75, 0, 1); }
    get sys() { return this.map + 0.667 * this.pp; }
    get dia() { return this.map - 0.333 * this.pp; }
    get pp() { return clamp(20 + this.map * 0.32, 18, 70); }

    step(dt, sim) {
      this.t += dt;
      for (let i = this.pending.length - 1; i >= 0; i--) {
        const b = this.pending[i];
        if (this.t >= b.t) {
          const d = DRUGS[b.drug];
          this.A[b.drug] += d.perKg ? b.amount / this.doseWt(b.drug) : b.amount;
          if (b.drug === 'succinylcholine') this.fascT = this.t;
          if (b.drug === 'sugammadex') this.sugCap += 0.2 * b.amount / this.p.wt;   // 2 mg/kg clears a moderate block, 4 mg/kg a deep one
          this.pending.splice(i, 1);
        }
      }
      for (const k in DRUGS) {
        const d = DRUGS[k];
        this.Ce[k] += (this.A[k] - this.Ce[k]) * dt / d.on;
        this.A[k] -= this.A[k] * dt / d.off;
      }
      // sugammadex binds rocuronium one for one until its capacity is used up; anything left over can let the block return
      if (this.sugCap > 0) { const r = Math.min(this.sugCap, Math.max(this.A.rocuronium, this.Ce.rocuronium)) * Math.min(1, dt / 25);
        this.A.rocuronium = Math.max(0, this.A.rocuronium - r); this.Ce.rocuronium = Math.max(0, this.Ce.rocuronium - r); this.sugCap -= r; }
      const C = this.Ce;
      // volatile agent: end-tidal fraction of age-adjusted MAC, taken from the lung compartment of the engine
      const ageMac = 2.0 * Math.pow(10, -0.00269 * (this.p.age - 40));
      this.macFrac = sim ? (sim.lung.agent * 100) / ageMac + sim.lung.n2o * 100 / 104 : 0;

      const propE = C.propofol * this.sens;
      const fentE = C.fentanyl, midE = C.midazolam * this.sens, lidoE = C.lidocaine;
      this.hyp = propE / 1.0 + this.macFrac / 0.35 + midE * 0.12 + fentE * 0.08;
      if (midE > 0.5) this.anxiety = Math.max(0, this.anxiety - dt / 60);

      // neuromuscular block
      const hill = (c, ec, g) => { const x = Math.pow(Math.max(0, c), g); return x / (x + Math.pow(ec, g)); };
      // neostigmine raises the rocuronium level needed for a given block, with a ceiling: it cannot reverse a deep block
      const neoE = Math.min(1, C.neostigmine / 0.05) * clamp((0.55 - C.rocuronium) / 0.1, 0, 1);
      this.block = clamp(Math.max(hill(C.rocuronium, 0.304 * (1 + 0.9 * neoE), 4), hill(C.succinylcholine, 0.25, 8)), 0, 1);

      // breathing drive
      const dep = propE * 0.9 + fentE * 0.18 + midE * 0.08 + this.macFrac * 0.45;
      let drive = dep > 0.85 ? 0 : clamp(1 - dep, 0, 1);
      drive *= clamp(1 - this.block * 1.15, 0, 1);
      this.drive = drive;

      // stimulation and its blunting
      this.stim -= this.stim * dt / 120;
      const blunt = clamp(1 - 0.3 * fentE - 0.25 * propE - 0.5 * this.macFrac - 0.1 * lidoE, 0.1, 1);
      const stimNow = (this.stim + this.surg) * blunt;

      // circulation
      const vd = Math.min(0.55, (0.11 * propE / this.sens * this.hemoSens * (this.sens > 1 ? 1.25 : 1)) + 0.10 * this.macFrac * this.hemoSens + 0.03 * fentE + 0.02 * midE);
      const press = 0.18 * C.phenylephrine / 100 + 0.12 * C.ephedrine / 10;
      const anx = this.conscious ? 0.07 * this.anxiety : 0;
      this.mapTarget = this.p.map * (1 - vd) * (1 + press) * (1 + 0.3 * stimNow + anx);
      this.map += (this.mapTarget - this.map) * dt / 20;
      let hrT = this.p.hr * (1 - 0.05 * fentE - 0.03 * propE) + 26 * stimNow + (this.conscious ? 9 * this.anxiety : 0)
        - 8 * C.phenylephrine / 100 + 8 * C.ephedrine / 10 + Math.max(-35, 15 * C.glycopyrrolate / 0.2 - 15 * C.neostigmine * this.p.wt) + 25 * C.atropine / 0.5;   // 0.2 mg of glycopyrrolate covers 1 mg of neostigmine
      if (this.map < 60) hrT += (60 - this.map) * 0.5;
      this.hr += (clamp(hrT, 30, 170) - this.hr) * dt / 12;
      this.minMap = Math.min(this.minMap, this.map);
      if (this.map < 65) this.lowMapT += dt;
      if (this.block > 0.8 && this.hyp < 0.8) this.awareT += dt;

      // non-invasive blood pressure cycles like a real cuff: a reading takes about 25 s and then stands until the next one
      const n = this.nibp;
      if (n.on) {
        if (n.measuring < 0 && this.t - n.last >= n.interval) n.measuring = this.t;
        if (n.measuring >= 0 && this.t - n.measuring >= 25) { n.sys = this.sys; n.dia = this.dia; n.map = this.map; n.at = this.t; n.last = n.measuring; n.measuring = -1; }
      }

      // couple to the breathing-system engine
      if (sim) {
        sim.pt.drive = drive * clamp(1 + 30 * (sim.body.co2 - 0.058), 1, 2);   // a rising CO2 makes a breathing patient breathe harder
        sim.pt.spRR = clamp(14 * (1 - 0.22 * fentE) + 4 * this.anxiety * (this.conscious ? 1 : 0), 6, 24);
        sim.hrBase = this.hr;
      }
    }
    cycleNibp() { if (this.nibp.on && this.nibp.measuring < 0) this.nibp.measuring = this.t; }
  }

  const api = { Patient, DRUGS, weights };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PatientModel = api;
})(typeof window !== 'undefined' ? window : globalThis);
