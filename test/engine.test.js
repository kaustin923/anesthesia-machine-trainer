// Headless behaviour checks: each fault must produce the textbook signature. Run: node test/engine.test.js
'use strict';
const { Sim } = require('../engine.js');
let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name + (detail ? '  [' + detail + ']' : '')); }
  else { fail++; console.log('  FAIL ' + name + (detail ? '  [' + detail + ']' : '')); }
}
const ids = s => s.alarms.map(a => a.id);
const has = (s, id) => ids(s).includes(id);
const snap = s => `Ppk ${s.m.ppeak.toFixed(1)} TVe ${(s.m.tve * 1000).toFixed(0)} EtCO2 ${s.m.etco2 === null ? '--' : s.m.etco2.toFixed(1)} FiCO2 ${s.m.fico2.toFixed(1)} FiO2 ${s.m.fio2.toFixed(0)} EtAg ${s.m.etAgent.toFixed(2)} SpO2 ${s.spo2.toFixed(0)} res ${s.res.toFixed(2)} alarms ${ids(s).join(',') || 'none'}`;
const base = () => new Sim().run(300);

console.log('Baseline (VCV 500 x 12, PEEP 5, FGF 2 L/min, sevo 2%)');
let s = base();
check('no alarms', s.alarms.length === 0, snap(s));
check('Ppeak 15-22', s.m.ppeak > 15 && s.m.ppeak < 22);
check('TVexp within 5% of set', Math.abs(s.m.tve - 0.5) < 0.025);
check('EtCO2 32-42', s.m.etco2 > 32 && s.m.etco2 < 42);
check('FiCO2 < 1', s.m.fico2 < 1);
check('SpO2 >= 98', s.spo2 >= 98);
check('RR measured 12', Math.abs(s.m.rr - 12) < 0.3);
check('bellows refills', s.res > 1.0);

console.log('Disconnect');
s = base(); s.f.disconnect = true; s.run(40);
check('apnea + low airway pressure alarms', has(s, 'apnea') && has(s, 'pawlo'), snap(s));
check('bellows collapses', s.res < 0.05);
check('capnogram flat', s.co2Y * 713 < 1);
s.run(420); check('desaturates within ~8 min on FiO2 ~0.6', s.spo2 < 92, snap(s));
s.f.disconnect = false; s.run(120);
check('recovers after reconnection', s.spo2 > 95 && !has(s, 'apnea'), snap(s));

console.log('Circuit leak (small) at low flow');
s = base(); s.f.leak = 0.006; s.run(180);
check('low volume alarm (TV not achieved / low MV / apnea)', has(s, 'tve') || has(s, 'mv') || has(s, 'apnea'), snap(s));
check('bellows fails to refill', s.res < 0.5);
const tvLeak = s.m.tve;
s.o2Flow = 6; s.airFlow = 4; s.run(60);
check('raising fresh gas flow compensates', s.m.tve > tvLeak + 0.05, snap(s));

console.log('Exhausted CO2 absorbent');
s = base(); s.f.absorbent = 0; s.run(240);
check('FiCO2 rises and alarms', s.m.fico2 > 5 && has(s, 'fico2'), snap(s));
check('EtCO2 rises', s.m.etco2 > 42);
s.o2Flow = 5; s.airFlow = 5; s.run(180);
check('high fresh gas flow (> MV) clears rebreathing', s.m.fico2 < 2, snap(s));

console.log('Incompetent expiratory valve');
s = base(); s.f.expValve = 0.4; s.run(240);
check('FiCO2 elevated', s.m.fico2 > 5, snap(s));
s.o2Flow = 5; s.airFlow = 5; s.run(180);
check('NOT corrected by high fresh gas flow', s.m.fico2 > 4, snap(s));

console.log('Incompetent inspiratory valve');
s = base(); s.f.inspValve = 0.5; s.run(240);
check('FiCO2 elevated', s.m.fico2 > 3, snap(s));

console.log('O2 pipeline failure');
s = base(); s.pipe.o2 = 0; s.run(30);
check('O2 supply alarm and ventilator stops', has(s, 'o2supply') && has(s, 'drive'), snap(s));
s.cyl.open = true; s.run(60);
check('opening cylinder restores ventilation', !has(s, 'o2supply') && !has(s, 'apnea'), snap(s));
const p0 = s.cyl.psi; s.run(60); const ventUse = p0 - s.cyl.psi;
s.mode = 'bag'; const p1 = s.cyl.psi; s.run(60); const bagUse = p1 - s.cyl.psi;
check('ventilator drive gas drains cylinder faster than manual', ventUse > 3 * bagUse, `${ventUse.toFixed(1)} vs ${bagUse.toFixed(1)} psi/min`);

console.log('O2 pipeline crossover (N2O in the O2 line)');
s = base(); s.f.crossover = true; s.o2Flow = 4; s.airFlow = 0; s.run(180);
check('FiO2 falls with "100% O2" selected, alarm fires', s.m.fio2 < 20 && has(s, 'fio2'), snap(s));
check('patient desaturates', s.spo2 < 92);
s.cyl.open = true; s.run(60);
check('opening cylinder alone does NOT fix it', s.m.fio2 < 20, snap(s));
s.pipeO2Connected = false; s.run(180);
check('disconnecting pipeline + cylinder fixes it', s.m.fio2 > 80 && s.spo2 > 95, snap(s));

console.log('Empty vaporizer');
s = base(); s.f.vapLevel = 0; s.run(300);
check('inspired agent falls below expired with dial still at 2%', s.m.fiAgent < s.m.etAgent && s.m.fiAgent < 1 && s.vapDial === 2, snap(s) + ' FiAg ' + s.m.fiAgent.toFixed(2));
check('expired agent decays', s.m.etAgent < 1.2);

console.log('Scavenging obstruction');
s = base(); s.f.scavBlock = true; s.run(90);
check('sustained pressure / high Ppeak alarm', has(s, 'sust') || has(s, 'pawhi'), snap(s));
check('end-expiratory pressure climbs above set PEEP', s.m.peepM > 12);

console.log('Kinked tracheal tube');
s = base(); s.f.ettR = 80; s.run(60);
check('Ppeak high alarm', has(s, 'pawhi'), snap(s));
check('delivered volume falls', s.m.tve < 0.45);

console.log('O2 sensor drift');
s = base(); s.f.o2SensorGain = 0.3; s.run(60);
check('FiO2 low alarm with normal SpO2', has(s, 'fio2') && s.spo2 >= 98, snap(s));

console.log('Manual ventilation and leak test');
s = base(); s.mode = 'bag'; s.apl = 20;
for (let i = 0; i < 12; i++) { s.squeeze = true; s.run(1.2); s.squeeze = false; s.run(3.8); }
check('bagging ventilates (no apnea, TV > 300 mL)', !has(s, 'apnea') && s.m.tve > 0.3, snap(s));
s = base(); s.mode = 'bag'; s.apl = 0; s.squeeze = true; s.run(1.2);
check('APL fully open: squeezing gives little pressure', s.Pc < 4, 'Pc ' + s.Pc.toFixed(1));
const lt = (leak) => { const c = new Sim({ hasPatient: false }); c.f.leak = leak; c.yOccluded = true; c.apl = 70; c.flush = true; let n = 0; while (c.Pc < 30 && n++ < 2000) c.step(0.02); c.flush = false; const p = c.Pc; c.run(10); return [p, c.Pc]; };
let [a, b] = lt(0); check('leak test holds pressure when tight', a >= 30 && b > 28, `${a.toFixed(0)} -> ${b.toFixed(0)}`);
[a, b] = lt(0.004); check('leak test decays with a small leak', b < 20, `${a.toFixed(0)} -> ${b.toFixed(0)}`);

console.log('Piston ventilator variant');
s = new Sim({ ventDrive: 'piston' }).run(300);
check('piston baseline: no alarms, EtCO2 32-42', s.alarms.length === 0 && s.m.etco2 > 32 && s.m.etco2 < 42, snap(s));
s.pipe.o2 = 0; s.run(60);
check('O2 pipeline failure: piston keeps ventilating (no drive gas needed)', has(s, 'o2supply') && !has(s, 'drive') && !has(s, 'apnea'), snap(s));
s = new Sim({ ventDrive: 'piston' }).run(300); s.f.leak = 0.006; s.run(180);
check('leak: volume maintained by entraining room air, fresh-gas-low alarm', has(s, 'fglow') && s.m.tve > 0.3, snap(s));

console.log('Rescue with self-inflating bag');
s = base(); s.f.crossover = true; s.o2Flow = 4; s.airFlow = 0; s.run(150); s.ambu = true; s.run(180);
check('patient recovers on backup O2 despite machine fault', s.spo2 > 95, snap(s));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
