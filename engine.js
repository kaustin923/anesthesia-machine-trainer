/* Generic circle-system anesthesia machine simulation engine.
 * Educational model only. Not derived from, or a replica of, any manufacturer's device.
 * Units: volumes L, flows L/s internally (controls in L/min), pressures cmH2O (airway) / psi (supply).
 */
'use strict';
(function (root) {
  const G = ['o2', 'n2o', 'n2', 'co2', 'agent'];
  const PB = 713; // barometric minus water vapour, mmHg
  const mix = (o2, n2o, n2, co2, agent) => ({ o2, n2o, n2, co2: co2 || 0, agent: agent || 0 });
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  function blend(dst, V, src, q) {
    if (q <= 0) return;
    const t = V + q;
    for (const g of G) dst[g] = (dst[g] * V + src[g] * q) / t;
  }
  function norm(m) {
    let s = 0;
    for (const g of G) { if (m[g] < 0) m[g] = 0; s += m[g]; }
    for (const g of G) m[g] /= s;
  }
  function satFromPO2(p) { // Severinghaus
    if (p <= 0) return 0;
    return 1 / (1 + 23400 / (p * p * p + 150 * p));
  }

  const BELLOWS_CAP = 1.5, BAG_NOM = 3, BAG_C = 0.05;
  const VI = 1.5, VE = 2.0, FRC = 2.2, VD = 0.15;

  const ROOM = { o2: 0.21, n2o: 0, n2: 0.79, co2: 0, agent: 0 };
  class Sim {
    constructor(opts) {
      opts = opts || {};
      this.t = 0;
      this.power = true;
      this.hasPatient = opts.hasPatient !== false;
      this.testLung = false;
      // supplies
      this.pipe = { o2: 52, air: 52, n2o: 52 };
      this.pipeO2Connected = true;
      this.cyl = { psi: 1900, open: false };
      // fresh gas
      this.o2Flow = 1; this.airFlow = 1; this.n2oFlow = 0;
      this.ventDrive = opts.ventDrive || 'bellows'; // 'bellows' (O2-driven) or 'piston' (electric, bag is the reservoir)
      this.act = { o2: 0, n2o: 0, air: 0 }; this.fgLowT = 0;
      this.vapDial = 2;
      this.flush = false;
      // breathing system
      this.mode = 'vent'; this.ventMode = 'VCV';
      this.tv = 0.5; this.rr = 12; this.ie = 2; this.peep = 5; this.pinsp = 12; this.pmax = 40;
      this.apl = 20; this.squeeze = false; this.yOccluded = false;
      this.ambu = false;
      this.airway = 'ett';      // 'ett' | 'mask' | 'none' (patient off the circuit) | 'eso' (tube in the esophagus)
      this.airLeak = 0; this.upperR = 0; this.hrBase = 72; this.standby = false; this.agentSeen = false; this.spT = 0; this._inV2 = 0;
      this.sensorInRoomAir = false;
      // faults
      this.f = {
        leak: 0,            // conductance L/s per cmH2O
        disconnect: false,
        absorbent: 1,       // CO2 removal efficiency 0..1
        expValve: 0,        // fraction of inspired gas drawn retrograde from expiratory limb
        inspValve: 0,       // fraction of exhaled gas entering inspiratory limb
        crossover: false,   // O2 pipeline delivers N2O
        vapLevel: 1,
        scavBlock: false,
        ettR: 0,            // added airway resistance
        o2SensorGain: 1,
      };
      // patient
      this.pt = { C: 0.05, R: 10, V: 0, vco2: 0.2, vo2: 0.25, drive: 0, spRR: 14 };
      this.lung = mix(0.45, 0, 0.482, 0.05, 0.018);
      this.body = { co2: 0.057, agent: 0.016 };
      this.insp = mix(0.59, 0, 0.39, 0, 0.02);
      this.exp = mix(0.5, 0, 0.45, 0.03, 0.02);
      if (!this.hasPatient) {
        this.lung = mix(0.21, 0, 0.79, 0, 0); this.insp = mix(0.21, 0, 0.79, 0, 0); this.exp = mix(0.21, 0, 0.79, 0, 0);
        this.vapDial = 0; this.o2Flow = 0; this.airFlow = 0; this.mode = 'bag'; this.apl = 0;
      }
      this.spo2 = 99; this.hr = 72;
      // internal mechanics
      this.tc = 0; this.res = this.hasPatient ? 1.5 : 1.0; this.over = 0;
      this.Pc = 0; this.flowY = 0; this.co2Y = 0;
      this.o2Src = 'pipe'; this.o2Psi = 52; this.driveOK = true; this.fgTotal = 0;
      this.ambuT = 0; this.fgStore = 0; this._inV = 0;
      // measurement
      this.br = { ph: 'N', vi: 0, ve: 0, co2s: 0, ags: 0, et: 0, etA: 0, pk: 0, exh: 0, lastInCo2: 0, last: -100, intervals: [] };
      this.m = { ppeak: 0, peepM: 0, tve: 0, rr: 0, mv: 0, etco2: null, fico2: 0, fio2: 21, fiAgent: 0, etAgent: 0, cyclePeak: 99, mac: 0 };
      this._cycPk = 0; this._sustT = 0;
      this.alarms = [];
      this.hypoxicT = 0; this.arrested = false;
    }

    get R() { return this.pt.R + this.f.ettR + this.upperR; }

    step(dt) {
      const s = this, f = s.f, pt = s.pt;
      s.t += dt;

      // ---------- gas supply ----------
      const pipeOK = s.pipeO2Connected && s.pipe.o2 >= 40;
      const cylOK = s.cyl.open && s.cyl.psi > 20;
      const src = pipeOK ? 'pipe' : (cylOK ? 'cyl' : 'none');
      s.o2Src = src;
      s.o2Psi = src === 'pipe' ? s.pipe.o2 : src === 'cyl' ? 45 : (s.pipeO2Connected ? s.pipe.o2 : 0);
      const o2Avail = src !== 'none';
      const piston = s.ventDrive === 'piston';
      s.driveOK = piston ? s.power : (o2Avail && s.power);
      const o2Gas = (src === 'pipe' && f.crossover) ? mix(0, 1, 0) : mix(1, 0, 0);
      const o2F = o2Avail ? s.o2Flow : 0;
      let n2o = s.n2oFlow, air = s.airFlow;
      if (!o2Avail || s.pipe.n2o < 20) n2o = 0;        // fail-safe valve
      n2o = Math.min(n2o, 3 * s.o2Flow);                // hypoxic guard (min 25% O2 by flow setting)
      if (s.pipe.air < 20) air = 0;
      s.act.o2 = o2F; s.act.n2o = n2o; s.act.air = air;
      const AIRM = mix(0.21, 0, 0.79), N2OM = mix(0, 1, 0);
      const flush = (s.flush && o2Avail) ? 45 : 0;
      const carrier = o2F + n2o + air;
      const a = (s.vapDial > 0 && f.vapLevel > 0.02) ? s.vapDial / 100 : 0;
      const fgTot = carrier + flush;
      s.fgTotal = fgTot;
      const fg = mix(0, 0, 0);
      if (fgTot > 0) {
        for (const g of G) fg[g] = ((o2Gas[g] * o2F + N2OM[g] * n2o + AIRM[g] * air) * (1 - a) + o2Gas[g] * flush) / fgTot;
        fg.agent = a * carrier / fgTot;
      }
      const qfg = fgTot / 60;
      if (a > 0) f.vapLevel = Math.max(0, f.vapLevel - (a * carrier / 60 * dt) / 45);
      if (src === 'cyl') {
        const drive = (s.mode === 'vent' && !piston) ? s.tv * s.rr : 0;
        s.cyl.psi = Math.max(0, s.cyl.psi - (o2F + flush + drive) / 60 * dt * (1900 / 660));
      }

      // ---------- mechanics ----------
      const onCircuit = s.airway === 'ett' || s.airway === 'mask';
      const lungAttached = !f.disconnect && !s.yOccluded && ((s.hasPatient && !s.ambu && onCircuit) || s.testLung);
      const open = f.disconnect || (!lungAttached && !s.yOccluded && s.airway !== 'eso');
      const R = s.R, gl = f.leak + s.airLeak;
      // spontaneous effort: half-sine muscle pressure scaled by respiratory drive
      let pmus = 0;
      if (s.hasPatient && pt.drive > 0.02) {
        const per = 60 / pt.spRR, ti = 0.36 * per;
        s.spT = (s.spT + dt) % per;
        if (s.spT < ti) pmus = pt.drive * 10 * Math.sin(Math.PI * s.spT / ti);
      }
      const Palv = pt.V / pt.C - pmus;
      let Pc = 0, qpt = 0, inspPhase = false, entrain = 0;
      const capV = piston ? 2.0 : BELLOWS_CAP;

      if (s.mode === 'vent') {
        const period = 60 / s.rr, Ti = period / (1 + s.ie);
        s.tc += dt;
        if (s.tc >= period) { s.tc -= period; s.m.cyclePeak = s._cycPk; s._cycPk = 0; }
        inspPhase = s.tc < Ti && s.driveOK;
        const base = s.peep + s.over;
        if (open) {
          Pc = 0; s.res = Math.max(0, s.res - 0.5 * dt);
        } else if (inspPhase) {
          if (lungAttached) {
            if (s.ventMode === 'VCV') {
              let qd = s.tv / Ti;
              if (s.res <= 0 && !piston) qd = Math.min(qd, qfg);
              Pc = (Palv + R * qd) / (1 + R * gl);
              if (Pc > s.pmax) Pc = s.pmax;
            } else {
              Pc = base + s.pinsp;
              if (s.res <= 0 && !piston) Pc = Math.min(Pc, (Palv / R + qfg) / (1 / R + gl));
              if (Pc > s.pmax) Pc = s.pmax;
            }
            qpt = (Pc - Palv) / R;
          } else {
            Pc = s.res > 0 ? s.pmax : 0;
          }
          s.res += (qfg - qpt - Pc * gl) * dt;
          if (piston && s.res < 0) { entrain = -s.res; s.res = 0; }   // piston draws room air through the auxiliary air valve
        } else {
          Pc = base;
          if (s.res <= 0 && gl > 0) Pc = Math.min(base, lungAttached ? (qfg + Palv / R) / (1 / R + gl) : qfg / gl);
          if (lungAttached) qpt = (Pc - Palv) / R;
          s.res += (qfg - qpt - Pc * gl) * dt;
        }
        if (s.res > capV) {
          const ex = s.res - capV; s.res = capV;
          if (f.scavBlock) s.over = Math.min(60, s.over + ex / (pt.C + 0.02));
        }
        if (!f.scavBlock) s.over = Math.max(0, s.over - 20 * dt);
        s.res = Math.max(0, s.res);
      } else {
        s.over = 0;
        const aplEff = f.scavBlock ? 75 : s.apl;
        if (open) {
          Pc = 0; s.res = Math.max(0, s.res - 1.0 * dt);
        } else {
          const sq = s.squeeze && s.res > 0.15;
          if (sq) {
            const qsq = 0.5;
            if (lungAttached) {
              const Pu = (Palv + R * (qsq + qfg)) / (1 + R * gl);
              Pc = Math.min(Pu, Math.max(aplEff, 2), 45);
              qpt = (Pc - Palv) / R;
            } else {
              Pc = Math.min(45, Math.max(aplEff, 2), (qsq + qfg) / Math.max(gl, 1e-4));
            }
            s.res -= qsq * dt;
          } else {
            let Pel = s.res > BAG_NOM ? (s.res - BAG_NOM) / BAG_C : 0;
            if (Pel > aplEff) { s.res = BAG_NOM + aplEff * BAG_C; Pel = aplEff; }
            Pc = Pel;
            if (lungAttached) qpt = (Pc - Palv) / R;
            s.res += (qfg - qpt - Pc * gl) * dt;
          }
          s.res = clamp(s.res, 0, BAG_NOM + 75 * BAG_C);
        }
      }

      // patient not on the circuit
      let ambuIn = 0;
      if (s.hasPatient && !lungAttached) {
        if (s.ambu) {
          s.ambuT = (s.ambuT + dt) % 5;
          if (s.ambuT < 1.5) { ambuIn = 0.5 / 1.5; pt.V += ambuIn * dt; }
          else pt.V += (-Palv / R) * dt;
        } else if (pt.drive > 0.02) {
          // breathing room air
          const q = -Palv / R; pt.V += q * dt;
          if (q > 0) { const b4 = s._inV2; s._inV2 += q * dt; const fr = Math.max(0, s._inV2 - Math.max(b4, VD)); blend(s.lung, FRC + pt.V, mix(0.21, 0, 0.79), fr); } else s._inV2 = 0;
        } else {
          pt.V += Math.min(0, -Palv / R) * dt;
        }
      }
      if (lungAttached) pt.V += qpt * dt;
      pt.V = clamp(pt.V, -0.5, 4);
      s.Pc = Pc;

      // ---------- gas transport ----------
      const Va = FRC + pt.V;
      blend(s.insp, VI, fg, qfg * dt);
      if (entrain > 0) { blend(s.insp, VI, AIRM, entrain); s.fgLowT = 6; } else s.fgLowT = Math.max(0, s.fgLowT - dt);
      let yIn = s.insp;
      if (lungAttached && qpt > 0) {
        const ev = f.expValve;
        if (ev > 0) { yIn = mix(0, 0, 0); for (const g of G) yIn[g] = (1 - ev) * s.insp[g] + ev * s.exp[g]; }
        // anatomical dead space: the first VD of each breath is re-inhaled alveolar gas
        const before = s._inV; s._inV += qpt * dt;
        const fresh = Math.max(0, s._inV - Math.max(before, VD));
        blend(s.lung, Va, yIn, fresh);
        let short = Math.max(0, qpt * (1 - ev) - qfg) * dt;
        const use = Math.min(short, s.fgStore); s.fgStore -= use; short -= use;
        if (short > 0) {
          const sc = Object.assign({}, s.exp);
          sc.co2 *= (1 - f.absorbent); norm(sc);
          blend(s.insp, VI, sc, short);
        }
      } else if (lungAttached && qpt < 0) {
        s._inV = 0;
        const out = -qpt * dt, iv = f.inspValve;
        blend(s.exp, VE, s.lung, out * (1 - iv));
        if (iv > 0) blend(s.insp, VI, s.lung, out * iv);
      }
      if (!(lungAttached && qpt > 0)) s.fgStore = Math.min(0.8, s.fgStore + qfg * dt);
      if (ambuIn > 0) blend(s.lung, Va, mix(0.9, 0, 0.1), ambuIn * dt * 0.7);

      // ---------- gas exchange ----------
      if (s.hasPatient) {
        const fluxC = 0.5 * (s.body.co2 - s.lung.co2);
        s.lung.co2 += fluxC * dt / Va;
        s.body.co2 += (pt.vco2 / 60 - fluxC) * dt / 12;
        const o2use = (pt.vo2 / 60) * dt / Va * Math.max(0.1, Math.min(1, Math.pow(s.lung.o2 / 0.10, 2)));   // extraction slows as alveolar O2 falls (blood reserve)
        if (!s.arrested) {
          // the volume of O2 taken up is replaced by mass inflow: circuit gas if the airway is open to the circuit, otherwise room air
          const src = (lungAttached && s.upperR < 30) ? s.insp : ROOM;
          s.lung.o2 -= o2use; for (const g in s.lung) s.lung[g] += o2use * (src[g] || 0);
        }
        // uptake is slow; a body loaded with agent gives it back to the lungs faster, so wake-up waits on ventilation and fresh gas flow
        const fluxA = (s.lung.agent < s.body.agent ? 0.08 : 0.012) * (s.lung.agent - s.body.agent);
        s.lung.agent -= fluxA * dt / Va;
        s.body.agent += fluxA * dt / (fluxA < 0 ? 14 : 30);
        norm(s.lung);
        const pao2 = Math.max(0, s.lung.o2 * PB * 0.9 - 5);
        const sat = satFromPO2(pao2) * 100;
        s.spo2 += (sat - s.spo2) * dt / 15;
        const hrT = s.spo2 < 60 ? 38 : s.spo2 < 88 ? Math.max(105, s.hrBase) : s.hrBase;
        s.hr += (hrT - s.hr) * dt / 10;
        if (s.spo2 < 50) { s.hypoxicT += dt; if (s.hypoxicT > 60) s.arrested = true; } else s.hypoxicT = 0;
      }

      // ---------- measurement at the Y-piece / machine sensors ----------
      const flowY = (lungAttached && !open) ? qpt : 0;
      s.flowY = flowY;
      const br = s.br, m = s.m;
      if (Pc > s._cycPk) s._cycPk = Pc;
      if (flowY > 0.03) {
        if (br.ph !== 'I') {
          if (br.ph === 'E') s._finalize();
          br.ph = 'I'; br.vi = 0; br.co2s = 0; br.ags = 0; br.pk = 0;
        }
        br.vi += flowY * dt; br.co2s += yIn.co2 * flowY * dt; br.ags += yIn.agent * flowY * dt;
        br.lastInCo2 = yIn.co2; br.exh = 0;
        s.co2Y += (yIn.co2 - s.co2Y) * Math.min(1, dt / 0.1);
      } else if (flowY < -0.03) {
        if (br.ph === 'I') { br.ph = 'E'; br.ve = 0; br.et = 0; }
        if (br.ph === 'E') {
          br.ve += -flowY * dt; br.exh += -flowY * dt;
          const target = br.exh < VD ? br.lastInCo2 : s.lung.co2;
          s.co2Y += (target - s.co2Y) * Math.min(1, dt / 0.15);
          if (s.co2Y > br.et) br.et = s.co2Y;
          br.etA = s.lung.agent; br.etO = s.lung.o2;
          br.pe = Pc;
        }
      }
      if (open || !lungAttached) s.co2Y += (0 - s.co2Y) * Math.min(1, dt / 0.3);
      if (Pc > br.pk) br.pk = Pc;

      const apnea = s.t - br.last > 20;
      if (apnea) { m.rr = 0; m.mv = 0; m.etco2 = null; m.tve = 0; }
      const sensed = s.sensorInRoomAir ? 0.21 : s.insp.o2;
      m.fio2 += (sensed * 100 * f.o2SensorGain - m.fio2) * Math.min(1, dt / 2);
      m.mac = (m.etAgent / 2.0) + (s.lung.n2o * 100 / 104);

      s._alarms(dt, apnea);
    }

    _finalize() {
      const s = this, br = s.br, m = s.m;
      if (br.ve < 0.03 || br.vi < 0.03) return;
      m.tve = br.ve; m.ppeak = br.pk; m.peepM = br.pe || 0;
      m.etco2 = br.et * PB; m.fico2 = (br.co2s / br.vi) * PB;
      m.fiAgent = br.ags / br.vi * 100; m.etAgent = br.etA * 100; m.eto2 = (br.etO || 0) * 100;
      if (br.last > 0) {
        br.intervals.push(s.t - br.last); if (br.intervals.length > 3) br.intervals.shift();
        const avg = br.intervals.reduce((x, y) => x + y, 0) / br.intervals.length;
        m.rr = 60 / avg;
      }
      m.mv = m.tve * m.rr;
      br.last = s.t;
    }

    _alarms(dt, apnea) {
      const s = this, m = s.m, out = [];
      const add = (id, pri, text) => out.push({ id, pri, text });
      if (m.etAgent > 0.3) s.agentSeen = true;
      if (s.standby) { s.activeAt = s.t; s.alarms = out; return; }
      const onPt = s.hasPatient;
      if (s.o2Psi < 30) add('o2supply', 'high', 'O2 SUPPLY PRESSURE LOW');
      else if (s.pipeO2Connected && s.pipe.o2 < 40) add('pipe', 'med', 'O2 pipeline pressure low - on cylinder');
      if (s.mode === 'vent' && !s.driveOK) add('drive', 'high', 'VENTILATOR: NO DRIVE GAS');
      if (s.fgLowT > 0 && s.mode === 'vent') add('fglow', 'med', 'Fresh gas low or leak - room air entrained');
      if (onPt) {
        if (s.spo2 < 92) add('spo2', 'high', 'SpO2 LOW');
        if (m.fio2 < 20) add('fio2', 'high', 'FiO2 LOW');
        if (apnea && s.t - (s.activeAt || 0) > 20) add('apnea', 'high', 'APNEA');
        else {
          if (m.mv > 0 && m.mv < 3) add('mv', 'med', 'Minute volume low');
          if (m.etco2 !== null && m.etco2 > 50) add('etco2hi', 'med', 'EtCO2 high');
          if (m.etco2 !== null && m.etco2 < 25) add('etco2lo', 'med', 'EtCO2 low');
          if (m.fico2 >= 5) add('fico2', 'med', 'FiCO2 high - rebreathing');
          if (s.mode === 'vent' && s.ventMode === 'VCV' && m.tve < 0.75 * s.tv) add('tve', 'med', 'TV not achieved - leak?');
        }
        if (s.mode === 'vent' && s.driveOK && m.cyclePeak < s.peep + 4) add('pawlo', 'high', 'AIRWAY PRESSURE LOW - DISCONNECT?');
        if (m.ppeak >= s.pmax - 0.01 && !apnea) add('pawhi', 'high', 'PPEAK HIGH');
        if (s.Pc >= 15) s._sustT += dt; else s._sustT = 0;
        if (s._sustT > 15) add('sust', 'high', 'SUSTAINED AIRWAY PRESSURE');
        if (m.mac < 0.5 && !apnea && s.t > 30 && s.agentSeen) add('mac', 'low', 'MAC low');
      }
      s.alarms = out;
    }

    run(seconds, dt) { dt = dt || 0.02; const n = Math.round(seconds / dt); for (let i = 0; i < n; i++) this.step(dt); return this; }
  }

  const api = { Sim, PB, BELLOWS_CAP, BAG_NOM, mix };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.AnesEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
