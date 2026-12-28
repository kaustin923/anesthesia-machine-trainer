// Vent Lab engine checks: the lung model must give the textbook signatures and every scenario must be winnable. Run: node test/ventlab.test.js
'use strict';
let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name + (detail ? '  [' + detail + ']' : '')); }
  else { fail++; console.log('  FAIL ' + name + (detail ? '  [' + detail + ']' : '')); }
}
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const f1 = x => (x == null ? '--' : x.toFixed(1));

(async () => {
  const E = await import('../ventlab-engine.js');
  const { VentSim, SCENARIOS, BENCH, ibw, sat, stepSetting, snapSetting, casePolicy, rng, autoplay, applyHint, CALLS } = E;
  const fs = require('fs'), path = require('path'), src = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const bench = (setup, seed) => new VentSim(BENCH, { seed: seed || 1, setup });
  const hold = (s, kind) => { s.act(kind); s.run(12); return kind === 'insphold' ? s.meas.pplat : s.meas.tpeep; };
  const cases = []; SCENARIOS.forEach(sc => (sc.variants || [null]).forEach(v => cases.push([sc, v])));
  const tag = (sc, v) => sc.id + (v ? ':' + v : '');

  console.log('Ideal body weight and helpers');
  check('man 178 cm is 73.2 kg', near(ibw(178, 'M'), 73.18, 0.1), f1(ibw(178, 'M')));
  check('woman 160 cm is 52.4 kg', near(ibw(160, 'F'), 52.38, 0.1), f1(ibw(160, 'F')));
  check('woman is 4.5 kg under a man of the same height', near(ibw(170, 'M') - ibw(170, 'F'), 4.5, 0.01));
  check('saturation curve: 27 mmHg is half, 60 is about 90%, 100 is about 97%', near(sat(26.8), 0.5, 0.02) && near(sat(60), 0.9, 0.02) && near(sat(100), 0.975, 0.01), [26.8, 60, 100].map(p => (sat(p) * 100).toFixed(1)).join(' '));
  check('acid blood gives up oxygen sooner (Bohr shift)', sat(50, 7.2) < sat(50, 7.4) && sat(50, 7.6) > sat(50, 7.4));
  check('oxygen dial steps 21, 25, 30 and back', stepSetting('fio2', 21, 1) === 25 && stepSetting('fio2', 25, 1) === 30 && stepSetting('fio2', 25, -1) === 21 && stepSetting('fio2', 100, 1) === 100);
  check('settings stay inside their limits', stepSetting('vt', 900, 1) === 900 && stepSetting('ti', 0.5, -1) === 0.5 && stepSetting('ti', 0.9, 1) === 1 && stepSetting('peep', 0, -1) === 0);

  console.log('Equation of motion, volume control (500 mL, 14/min, PEEP 5, Ti 1.0, C 50, R 10)');
  const vc = s => Object.assign(s.set, { vt: 500, rate: 14, peep: 5, ti: 1 });
  let s = bench(vc);
  check('peak = V/C + R x flow + PEEP = 20', near(s.m.ppeak, 20, 0.6), f1(s.m.ppeak));
  check('exhaled volume matches set volume', near(s.m.vte, 0.5, 0.01), (s.m.vte * 1000).toFixed(0));
  check('flow is back to zero before the next breath', Math.abs(s.m.eef) < 1 && s.autoPeep < 0.3, 'end-exp flow ' + f1(s.m.eef) + ' L/min');
  check('no plateau shown until a hold is done', s.meas.pplat === null);
  let pl = hold(s, 'insphold');
  check('inspiratory hold: plateau = V/C + PEEP = 15', near(pl, 15, 0.4), f1(pl));
  check('static compliance read back as 50', near(s.meas.cstat, 50, 2.5), f1(s.meas.cstat));
  check('airway resistance read back as 10', near(s.meas.raw, 10, 1), f1(s.meas.raw));
  check('driving pressure = plateau - PEEP = 10', near(s.meas.dp, 10, 0.4), f1(s.meas.dp));
  check('I:E about 1:3.3', near(s.m.te / s.m.ti, 3.29, 0.15), f1(s.m.te / s.m.ti));
  check('minute volume = rate x tidal volume = 7 L', near(s.m.mve, 7, 0.15) && near(s.m.rate, 14, 0.2), f1(s.m.mve));
  const base = { pk: s.m.ppeak, pl };

  console.log('Resistance up: peak rises, plateau does not');
  s = bench(x => { vc(x); x.P.R = 25; x.P.Rexp = 10; });
  pl = hold(s, 'insphold');
  check('peak up by R x flow', near(s.log.find(e => e.a === 'pplat').ppeak - base.pk, 7.5, 0.8), f1(s.m.ppeak) + ' vs ' + f1(base.pk));
  check('plateau unchanged', near(pl, base.pl, 0.5), f1(pl) + ' vs ' + f1(base.pl));

  console.log('Compliance down: peak and plateau both rise');
  s = bench(x => { vc(x); x.P.C = 25; });
  pl = hold(s, 'insphold');
  check('plateau up to 25', near(pl, 25, 0.5), f1(pl));
  check('peak up by the same amount', near(s.log.find(e => e.a === 'pplat').ppeak - base.pk, 10, 0.8));
  check('peak minus plateau unchanged', near(s.log.find(e => e.a === 'pplat').ppeak - pl, base.pk - base.pl, 0.6));

  console.log('Decelerating flow and pressure modes');
  s = bench(x => { vc(x); x.set.ramp = true; });
  check('ramp flow delivers the same volume', near(s.m.vte, 0.5, 0.012), (s.m.vte * 1000).toFixed(0));
  let pkF = 0, endF = 0; for (let i = 0; i < 600; i++) { s.step(0.01); if (s.phase === 'insp') { pkF = Math.max(pkF, s.w.f); endF = s.w.f; } }
  check('ramp starts at 1.5x and ends at 0.5x the mean flow', near(pkF, 45, 1.5) && near(endF, 15, 1.5), f1(pkF) + ' -> ' + f1(endF) + ' L/min');
  s = bench(x => Object.assign(x.set, { mode: 'PC', pinsp: 15, rate: 14, peep: 5, ti: 1 }));
  const expect = 15 * 0.05 * (1 - Math.exp(-1 / 0.5));
  check('pressure control: volume = P x C x (1 - e^-Ti/RC)', near(s.m.vte, expect, 0.03), (s.m.vte * 1000).toFixed(0) + ' vs ' + (expect * 1000).toFixed(0));
  check('pressure control: peak = PEEP + set pressure', near(s.m.ppeak, 20, 0.3), f1(s.m.ppeak));
  pkF = 0; endF = 0; for (let i = 0; i < 600; i++) { s.step(0.01); if (s.phase === 'insp') { pkF = Math.max(pkF, s.w.f); endF = s.w.f; } }
  check('pressure control: flow decelerates', endF < 0.3 * pkF, f1(pkF) + ' -> ' + f1(endF) + ' L/min');
  const v1 = s.m.vte; s.P.C = 25; s.run(30);
  check('pressure control: stiffer lung gets a smaller breath at the same pressure', s.m.vte < 0.65 * v1 && near(s.m.ppeak, 20, 0.3), (s.m.vte * 1000).toFixed(0));
  s = bench(x => { x.set.mode = 'PS'; x.set.ps = 8; x.P.drive = { rate: 18, pmus: 6, dur: 1 }; });
  check('pressure support: every breath is patient triggered at the patient rate', near(s.m.rate, 18, 1.2) && s.m.vte > 0.25, 'rate ' + f1(s.m.rate) + ' VT ' + (s.m.vte * 1000).toFixed(0));
  const vps = s.m.vte; s.change('ps', 16); s.run(30);
  check('more support gives a bigger breath', s.m.vte > vps + 0.08, (vps * 1000).toFixed(0) + ' -> ' + (s.m.vte * 1000).toFixed(0));
  s = bench(x => { x.set.mode = 'PS'; }); s.run(40);
  check('pressure support with no effort: apnea alarm', s.alarms.some(a => a.id === 'apnea'));
  check('holds are refused in a spontaneous mode', s.act('insphold').ok === false);
  s = bench(x => { vc(x); x.P.drive = { rate: 22, pmus: 5, dur: 0.9 }; });
  check('assist-control: patient triggers above the set rate', near(s.m.rate, 22, 1.5) && near(s.m.vte, 0.5, 0.03), 'rate ' + f1(s.m.rate));

  console.log('Gas trapping (expiratory resistance 30, C 60: time constant 1.8 s)');
  const obs = x => { Object.assign(x.P, { C: 60, R: 14, Rexp: 30 }); Object.assign(x.set, { vt: 500, rate: 24, peep: 5, ti: 1.2 }); };
  s = bench(obs);
  check('short expiration: flow has not reached zero', s.m.eef < -6, f1(s.m.eef) + ' L/min');
  let tp = hold(s, 'exphold');
  check('expiratory hold shows total PEEP well above set PEEP', tp > 5 + 4, 'total ' + f1(tp));
  check('true auto-PEEP matches the hold', near(s.autoPeep, tp - 5, 0.8), f1(s.autoPeep));
  check('trapping raises the plateau', s.m.palvEI > 500 / 60 + 5 + 4, f1(s.m.palvEI));
  const mapTrapped = s.map;
  s.change('rate', 10); s.change('ti', 0.8); s.run(60); tp = hold(s, 'exphold');
  check('lower rate, shorter inspiration: auto-PEEP gone', tp - 5 < 1 && Math.abs(s.m.eef) < 2, 'total ' + f1(tp));
  check('blood pressure recovers when the trapping goes', s.map > mapTrapped + 8, f1(mapTrapped) + ' -> ' + f1(s.map));
  s = bench(obs); const m0 = s.map; s.act('disconnect'); s.run(20);
  check('brief disconnect empties the chest and lifts the pressure', s.V < 0.05 && s.map > m0 + 5, f1(m0) + ' -> ' + f1(s.map));
  s.act('disconnect'); s.run(40);
  check('reconnecting on the same settings traps again', s.autoPeep > 4, f1(s.autoPeep));
  s = bench(x => { vc(x); x.set.peep = 5; }); const mLow = s.map; s.change('peep', 18); s.run(90);
  check('high PEEP lowers blood pressure', s.map < mLow - 5, f1(mLow) + ' -> ' + f1(s.map));

  console.log('Carbon dioxide and pH');
  s = bench(vc);
  check('normal ventilation: PaCO2 35-45, pH 7.35-7.45', s.PaCO2 > 35 && s.PaCO2 < 45 && s.pH > 7.35 && s.pH < 7.45, f1(s.PaCO2) + ' / ' + s.pH.toFixed(2));
  check('end-tidal a few mmHg under arterial', s.PaCO2 - s.m.etco2 > 2 && s.PaCO2 - s.m.etco2 < 8, f1(s.m.etco2));
  const c0 = s.PaCO2; s.change('rate', 8); s.run(45); const c45 = s.PaCO2; s.run(435);
  check('halving ventilation raises CO2', s.PaCO2 > c0 + 20, f1(c0) + ' -> ' + f1(s.PaCO2));
  check('with a lag of minutes, not seconds', c45 - c0 < 0.45 * (s.PaCO2 - c0), 'after 45 s only ' + f1(c45));
  check('pH follows Henderson-Hasselbalch', near(s.pH, 6.1 + Math.log10(24 / (0.03 * s.PaCO2)), 0.001) && s.pH < 7.3, s.pH.toFixed(2));
  s.change('rate', 24); s.run(480);
  check('raising ventilation lowers CO2 and lifts pH', s.PaCO2 < 30 && s.pH > 7.5, f1(s.PaCO2) + ' / ' + s.pH.toFixed(2));
  s = bench(x => { vc(x); x.set.vt = 200; }); s.run(120);
  check('breaths smaller than dead space clear almost no CO2', s.vaRate < 0.8 && s.PaCO2 > 48, 'VA ' + f1(s.vaRate));
  s = bench(vc); const g = s.act('abg'); s.run(10);
  check('blood gas takes 30 s and reports the values at the draw', g.ok && s.abgs[0].ready - s.abgs[0].t === 30 && near(s.abgs[0].paco2, c0, 1) && s.abgs[0].hco3 === 24);

  console.log('Oxygen');
  const shunty = x => { vc(x); Object.assign(x.P, { shunt0: 0.3, recruit: 0.06, vqFrac: 0.2 }); x.set.fio2 = 40; };
  s = bench(shunty); const o40 = s.spo2;
  check('a 30% shunt on 40% oxygen is hypoxic', o40 < 92, f1(o40));
  s.change('fio2', 80); s.run(120); const o80 = s.spo2;
  check('more oxygen helps', o80 > o40 + 1.5, f1(o40) + ' -> ' + f1(o80));
  s.change('peep', 14); s.run(120);
  check('PEEP recruits and helps more', s.spo2 > o80 + 2, f1(o80) + ' -> ' + f1(s.spo2));
  s = bench(vc); s.change('fio2', 21); s.run(180);
  check('healthy lung on room air stays above 94', s.spo2 > 94 && s.PaO2 > 70 && s.PaO2 < 110, f1(s.spo2) + ' PaO2 ' + f1(s.PaO2));
  s.act('o2'); s.run(90);
  check('100% oxygen key lifts PaO2 above 400, then times out', s.PaO2 > 400 && s.fio2Now === 100, f1(s.PaO2)); s.run(60);
  check('and returns to the set oxygen after 2 minutes', s.fio2Now === 21);
  s = bench(vc); s.act('disconnect'); s.run(60); const d60 = s.spo2; s.run(150);
  check('disconnection: slow fall at first, then a cliff', d60 > 93 && s.spo2 < 80, f1(d60) + ' at 1 min, ' + f1(s.spo2) + ' at 3.5 min');

  console.log('Tube, cuff and alarms');
  s = bench(vc); s.F.leak = 0.5; s.tube.cuff = 6; s.run(30);
  check('cuff leak: exhaled volume and peak fall, alarms sound', s.m.vte < 0.2 && s.m.ppeak < base.pk - 5 && s.alarms.some(a => a.id === 'vtlow'), (s.m.vte * 1000).toFixed(0) + ' mL, peak ' + f1(s.m.ppeak));
  s.act('fix', 'cuff'); s.run(30);
  check('inflating the cuff restores the breath', near(s.m.vte, 0.5, 0.02));
  s = bench(vc); s.act('fix', 'depth', 27); s.run(60);
  check('tube too deep: plateau up, left side silent, SpO2 down', s.m.palvEI > base.pl + 7 && s.sounds().L === 'absent' && s.sounds().R === 'clear' && s.spo2 < 96, 'plateau ' + f1(s.m.palvEI) + ' SpO2 ' + f1(s.spo2));
  s.act('fix', 'depth', 23); s.run(60);
  check('pulled back to 23 cm: both sides ventilate again', near(s.m.palvEI, base.pl, 0.6) && s.sounds().L === 'clear');
  s.act('fix', 'depth', 16); s.run(2);
  check('pulled back too far: the tube is out and the case ends', s.over && s.over.reason === 'tubeout');
  s = bench(x => { vc(x); x.P.R = 60; }); s.run(10);
  check('pressure limit cuts the breath short and raises the alarm', s.m.ppeak <= 40.01 && s.m.vte < 0.45 && s.alarms[0].id === 'phigh', 'peak ' + f1(s.m.ppeak) + ' VT ' + (s.m.vte * 1000).toFixed(0));
  s = bench(vc); s.act('disconnect'); s.run(15);
  check('disconnect: low pressure is the top alarm', s.alarms[0].id === 'plow' && s.alarms[0].pri === 'high' && s.m.etco2 === 0);

  console.log('Determinism');
  const sig = x => [x.t, x.V, x.PaCO2, x.spo2, x.map, x.m.vte, x.variant].join('|');
  check('same seed, same run', sig(new VentSim('wean', { seed: 7 }).run(90)) === sig(new VentSim('wean', { seed: 7 }).run(90)));
  const seen = new Set(); for (let i = 1; i <= 12; i++) seen.add(new VentSim('peak', { seed: i }).variant);
  check('seed chooses the variant; both turn up', seen.size === 2, [...seen].join(', '));
  check('a variant can be forced', new VentSim('plat', { seed: 1, variant: 'tension' }).variant === 'tension' && new VentSim('plat', { seed: 1, variant: 'mainstem' }).variant === 'mainstem');

  console.log('Scenarios: following the guide wins, doing nothing fails');
  const words = new Set(), wants = new Set();
  for (const [sc, v] of cases) for (const seed of [1, 2, 3]) {
    const sim = new VentSim(sc.id, { variant: v, seed }); let guard = 0;
    while (!sim.over && guard++ < 4000) { const h = sim.hint(); if (h) { words.add(h.t); if (h.sub) words.add(h.sub); if (h.want) wants.add(h.want.split(':')[0]); } sim.run(applyHint(sim, h) ? 2 : 1); }
    const r = sim.score();
    check(`${tag(sc, v)} seed ${seed}: guide finishes and passes`, sim.over.reason === 'done' && r.pass && r.pct >= 90, `${r.pct}% ${r.letter} in ${r.seconds}s, low SpO2 ${r.minSpo2}` + (r.pct < 100 ? ' lost: ' + r.items.filter(i => i.got < i.pts).map(i => i.label).join('; ') : ''));
  }
  for (const [sc, v] of cases) {
    const sim = new VentSim(sc.id, { variant: v, seed: 2 }).run(sc.minutes * 60 + 5), r = sim.score();
    check(`${tag(sc, v)}: doing nothing fails`, sim.over && !r.pass && r.letter === 'F' && r.pct < 50, `${r.pct}% (${sim.over.reason})`);
  }
  const long = [...words].filter(t => t.split(/\s+/).length > 10);
  check('every guide line is 10 words or fewer', long.length === 0, long.join(' / ') || words.size + ' lines');
  check('every guide target is a known kind of control', [...wants].every(w => ['set', 'key', 'act', 'fix', 'call', 'speed'].includes(w)), [...wants].join(', '));
  check('scenario lines are short', SCENARIOS.every(sc => sc.line.split(' ').length <= 9 && sc.task.split(' ').length <= 10 && sc.minutes >= 3 && sc.minutes <= 8));

  console.log('Scenarios: hand-written ideal runs (not using the guide)');
  s = new VentSim('first', { seed: 5 }); s.change('vt', 370); s.change('rate', 16); s.change('peep', 5); s.change('fio2', 40); s.run(120); s.act('insphold'); s.run(10); s.act('finish');
  let r = s.score(); check('first settings: 7 mL/kg, rate 16, PEEP 5, oxygen 40%', r.pass && r.pct >= 90, r.pct + '% SpO2 ' + f1(s.spo2));
  s = new VentSim('ards', { seed: 5 }); s.change('vt', 440); s.change('rate', 28); s.change('peep', 12); s.run(30); s.act('insphold'); s.run(10); s.change('vt', 370); s.change('rate', 32); s.run(30); s.act('insphold'); s.run(90); s.act('abg'); s.run(40); s.act('finish');
  r = s.score(); check('ARDS: 6 then 5 mL/kg, PEEP 12, plateau checked, gas drawn', r.pass && r.pct >= 90, r.pct + '% plateau ' + f1(s.m.palvEI) + ' pH ' + s.pH.toFixed(2));
  s = new VentSim('trap', { seed: 5 }); s.act('exphold'); s.run(8); s.change('rate', 10); s.change('ti', 0.7); s.act('neb'); s.run(60); s.act('exphold'); s.run(10); s.act('finish');
  r = s.score(); check('gas trapping fixed without a disconnect also passes', r.pass, r.pct + '% auto-PEEP ' + f1(s.autoPeep) + ' MAP ' + f1(s.map));
  s = new VentSim('peak', { seed: 5, variant: 'secretions' }); s.run(25); s.act('insphold'); s.run(8); s.act('listenL'); s.act('listenR'); s.act('suction'); s.run(30); s.act('finish');
  r = s.score(); check('secretions: hold, listen, suction', r.pass && r.pct >= 90, r.pct + '%');
  s = new VentSim('low', { seed: 5, variant: 'disconnect' }); s.run(20); s.act('o2'); s.act('chest'); s.act('circuit'); s.act('fix', 'reconnect'); s.run(40); s.act('finish');
  r = s.score(); check('disconnect: oxygen, look, reconnect', r.pass && r.pct >= 90, r.pct + '%');
  s = new VentSim('gas', { seed: 5, variant: 'alkalosis' }); s.act('abg'); s.run(35); s.change('rate', 11); s.run(200); s.act('abg'); s.run(35); s.act('finish');
  r = s.score(); check('alkalosis: gas, rate down, repeat gas', r.pct >= 80, r.pct + '% lost: ' + r.items.filter(i => i.got < i.pts).map(i => i.label).join('; '));

  console.log('Grading ranges and consequences');
  const firstWith = (vt, rate, peep, fio2) => { const x = new VentSim('first', { seed: 1 }); x.change('vt', vt); x.change('rate', rate); x.change('peep', peep); x.change('fio2', fio2); x.run(150); x.act('insphold'); x.run(10); x.act('finish'); return x.score(); };
  const vtItem = q => firstWith(Math.round(q * 52.4 / 10) * 10, 16, 5, 40).items[0];
  check('6, 7 and 8 mL/kg all earn full marks for breath size', [6.1, 7, 7.9].every(q => vtItem(q).got === vtItem(q).pts));
  check('10 mL/kg is a critical miss', vtItem(10).got === 0 && !firstWith(520, 16, 5, 40).pass);
  check('rates 14 to 20 are all accepted', [14, 16, 20].every(n => firstWith(370, n, 5, 40).items[1].got === 15));
  check('rate 12 with a small breath under-ventilates: part marks; rate 6: none', firstWith(370, 12, 5, 40).items[1].got === 8 && firstWith(370, 6, 5, 40).items[1].got === 0);
  check('PEEP 5 to 8 accepted, PEEP 0 is not', firstWith(370, 16, 8, 40).items[2].got === 15 && firstWith(370, 16, 0, 40).items[2].got === 0);
  check('leaving oxygen at 100% loses marks but a small breath still passes the critical step', firstWith(370, 16, 5, 100).items[3].got === 0);
  s = new VentSim('ards', { seed: 1 }); s.change('vt', 700); s.run(60);
  check('ARDS with a huge breath: plateau over 30, pressure limit cuts in and alarms', s.maxPplat > 30 && s.alarms.some(a => a.id === 'phigh') && s.m.vte < 0.65, 'plateau ' + f1(s.maxPplat) + ', delivered ' + (s.m.vte * 1000).toFixed(0));
  s.act('finish'); r = s.score(); check('and it is graded F on the critical items', r.letter === 'F' && r.crits.length >= 1, r.pct + '%');
  s = new VentSim('ards', { seed: 1 }); s.change('vt', 440); s.change('peep', 12); s.run(40); s.act('insphold'); s.run(10);
  check('ARDS at 6 mL/kg and PEEP 12: plateau under 30 but driving pressure over 15', s.meas.pplat < 30.5 && s.meas.dp > 15, f1(s.meas.pplat) + ' / ' + f1(s.meas.dp));
  s = new VentSim('plat', { seed: 1, variant: 'mainstem' }); s.run(20); s.act('call', 'decomp'); s.act('fix', 'depth', 23); s.run(30); s.act('finish');
  r = s.score(); check('needle for a deep tube is a critical error', !r.pass && r.letter === 'F');
  s = new VentSim('plat', { seed: 1, variant: 'tension' }); s.run(20); s.act('circuit'); s.act('fix', 'depth', 20); s.run(200);
  check('tension pneumothorax treated as a tube problem ends in arrest', s.over && s.over.reason === 'arrest', s.over ? s.over.reason + ' at ' + Math.round(s.over.t) + ' s' : 'still running');
  s = new VentSim('plat', { seed: 1, variant: 'tension' }); s.run(60); const mapBefore = s.map; s.act('call', 'decomp'); s.run(60);
  check('decompression arrives and the pressure recovers', s.map > mapBefore + 5 && s.F.tension.done, f1(mapBefore) + ' -> ' + f1(s.map));
  s = new VentSim('low', { seed: 1, variant: 'disconnect' }).run(300);
  check('ignored disconnect: the case ends in arrest', s.over.reason === 'arrest' && s.minSpo2 < 60, 'at ' + Math.round(s.over.t) + ' s');
  s = new VentSim('wean', { seed: 1, variant: 'fail' }); s.change('mode', 'PS'); s.change('ps', 5); s.run(110);
  check('failing trial: rate over volume climbs past 105', s.rsbi > 105 && s.m.rate > 28, Math.round(s.rsbi) + '');
  s.act('call', 'sbtpass'); r = s.score(); check('calling that a pass is a critical error', s.over.reason === 'done' && !r.pass && r.letter === 'F');
  s = new VentSim('wean', { seed: 1, variant: 'pass' }); s.change('mode', 'PS'); s.change('ps', 6); s.run(110);
  check('passing trial: rate over volume stays under 105', s.rsbi < 80, Math.round(s.rsbi) + '');
  s = new VentSim('gas', { seed: 1, variant: 'acidosis' }); s.act('abg'); s.run(35); s.change('rate', 8); s.run(200); s.act('abg'); s.run(35); s.act('finish');
  r = s.score(); check('acidosis answered by lowering the rate fails', !r.pass && r.letter === 'F', r.pct + '% pH ' + s.pH.toFixed(2));
  s = new VentSim('trap', { seed: 1 }); s.act('disconnect'); s.run(240);
  check('leaving the circuit off is punished', (s.over && s.over.reason === 'arrest') || s.score().items.find(i => /safe/.test(i.label)).got === 0);

  s = new VentSim('wean', { seed: 1, variant: 'pass' }); s.change('mode', 'PS'); s.run(10); r = s.act('insphold');
  check('a hold is refused in pressure support', !r.ok && !s.holdReq.insp);
  s = new VentSim('wean', { seed: 1, variant: 'pass' }); s.holdReq.exp = true; s.holdAt = s.t; s.change('mode', 'PS'); s.run(3);
  check('a hold left pending when the mode changes is dropped', !s.holdReq.exp && s.did('nohold'));
  s = new VentSim('first', { seed: 1 }); s.change('mode', 'PS'); s.run(20); let h = s.hint();
  check('guide pulls a paralysed patient back out of pressure support', h && h.want === 'set:mode' && h.val === 'VC', h && h.t);
  s = new VentSim('first', { seed: 1 }); s.act('disconnect'); s.run(3); h = s.hint();
  check('guide asks for the circuit back when it is left off', h && h.want === 'act:disconnect', h && h.t);


  // ------------------------------------------------------------------ regression checks from the independent review
  const lostOf = q => q.items.filter(i => i.got < i.pts).map(i => `${i.label} ${i.got}/${i.pts}`).join('; ');
  const say = q => `${q.pct}% ${q.letter}${q.pct < 100 ? ' lost: ' + lostOf(q) : ''}`;
  const itemOf = (q, re) => q.items.find(i => re.test(i.label));
  // Can the control a hint names be reached on the page, and can the dial land on the value it asks for?
  const uiCheck = (sim, h) => {
    if (!h || !h.want) return null;
    const [kind, k] = h.want.split(':'), v = sim.set;
    if (kind === 'set') {
      const first = v.mode === 'VC' ? 'vt' : v.mode === 'PC' ? 'pinsp' : 'ps';
      if (!['mode', first, 'rate', 'peep', 'fio2', 'ti'].includes(k)) return 'key not shown: ' + k + ' in ' + v.mode;
      if (v.mode === 'PS' && (k === 'rate' || k === 'ti')) return 'key disabled: ' + k;
      if (k === 'mode') return h.val === v.mode ? 'mode same' : null;
      let x = v[k], n = 0;
      while (Math.abs(x - h.val) > 1e-6 && n++ < 400) { const nx = stepSetting(k, x, x < h.val ? 1 : -1); if (nx === x) break; if ((x < h.val) !== (nx < h.val) && Math.abs(nx - h.val) > 1e-6) return `unreachable ${k} ${v[k]} -> ${h.val}`; x = nx; }
      if (Math.abs(x - h.val) > 1e-6) return `unreachable ${k} ${v[k]} -> ${h.val}`;
      return h.val === v[k] ? 'hint value equals current ' + k : null;
    }
    if (kind === 'key') return ['insphold', 'exphold', 'o2', 'silence'].includes(k) ? null : 'no key ' + k;
    if (kind === 'act') return ['chest', 'circuit', 'listenR', 'listenL', 'suction', 'neb', 'abg', 'disconnect', 'call', 'finish'].includes(k) ? null : 'no tile ' + k;
    if (kind === 'call') return CALLS.some(c => c.id === k) ? null : 'no call ' + k;
    if (kind === 'fix') return k === 'reconnect' && !sim.open ? 'reconnect disabled' : k === 'cuff' && !(sim.tube.cuff < 20) ? 'cuff disabled' : k === 'depth' && h.val === sim.tube.depth ? 'depth same' : null;
    return kind === 'speed' ? null : 'unknown want ' + h.want;
  };
  // Does only what the guide says, at a given number of seconds per step, and checks the guide's promises on the way:
  // every target reachable, and Finish never offered as a success while the score sheet would fail.
  const follow = (sim, pace, pick) => {
    const out = { seen: [], bad: [], lostFin: false, last: null }; let guard = 0;
    while (!sim.over && guard++ < 20000) {
      const h = sim.hint(); out.last = h;
      if (!h) { out.bad.push('no hint at ' + Math.round(sim.t)); sim.run(1); continue; }
      if (out.seen[out.seen.length - 1] !== h.t) out.seen.push(h.t);
      words.add(h.t); if (h.sub) words.add(h.sub);
      const u = uiCheck(sim, h); if (u) out.bad.push(u + ' :: ' + h.t);
      if (h.fin && h.lost) out.lostFin = true; else if (h.fin && !sim.wouldPass()) out.bad.push('Finish offered while failing: ' + h.t);
      const hh = pick && h.want && h[pick] != null && h.lo !== h.hi ? Object.assign({}, h, { val: h[pick] }) : h;
      const did = applyHint(sim, hh); if (!did && h.want && !h.wait) out.bad.push('guide step did nothing: ' + h.t);
      sim.run(did ? pace || 2 : 1);
    }
    out.r = sim.score(); out.why = sim.over ? sim.over.reason : 'guard';
    return out;
  };
  const fine = f => f.why === 'done' && f.r.pass && !f.bad.length;
  const tell = f => `${f.why} ${say(f.r)}${f.bad.length ? ' | ' + f.bad.slice(0, 2).join(' | ') : ''}`;

  console.log('Guide at a human pace: 4, 12 and 20 s per step, five seeds, must be 100% every time');
  for (const pace of [4, 12, 20]) for (const [sc, v] of cases) {
    const off = [];
    for (let seed = 1; seed <= 5; seed++) { const f = follow(new VentSim(sc.id, { variant: v, seed }), pace); if (!(fine(f) && f.r.pct === 100)) off.push(`seed ${seed}: ${tell(f)}`); }
    check(`${tag(sc, v)} at ${pace} s per step: 100%`, off.length === 0, off.join(' / '));
  }
  s = new VentSim('plat', { seed: 3, variant: 'tension' }); let f = follow(s, 20); let call = s.log.find(e => e.a === 'call' && e.k === 'decomp');
  check('tension at 20 s per step: the call still lands inside 2 minutes with the pressure above 50', call.t - s.onset <= 120 && s.minMap >= 50 && f.r.pct === 100, `called ${Math.round(call.t - s.onset)} s after onset, lowest mean pressure ${Math.round(s.minMap)}`);
  for (const pick of ['lo', 'hi']) {
    const off = [];
    for (const [sc, v] of cases) for (const pace of [3, 10]) { const g = follow(new VentSim(sc.id, { variant: v, seed: 3 }), pace, pick); if (!(fine(g) && g.r.pct === 100)) off.push(`${tag(sc, v)} pace ${pace}: ${tell(g)}`); }
    check(`taking the ${pick === 'lo' ? 'lowest' : 'highest'} value each guide step accepts still scores 100% everywhere`, off.length === 0, off.join(' / '));
  }
  s = new VentSim('first', { seed: 1 }); s.change('vt', 320); h = s.hint();
  check('first settings: a 6 mL/kg breath gets a rate that clears CO2, not a flat 14 to 18', h.want === 'set:rate' && h.lo >= 18 && h.hi === 20 && s.co2Steady(h.lo) < 50 && s.co2Steady(h.lo) > 32, `${h.t} [${h.lo} to ${h.hi}]`);

  console.log('Review 1: the right treatment, given promptly on bedside signs, passes without the full work-up');
  s = new VentSim('plat', { seed: 1, variant: 'tension' }); s.run(25); s.act('chest'); s.act('listenL'); s.act('listenR'); s.act('call', 'decomp'); s.run(1); f = follow(s, 3);
  check('tension: prompt clinical decompression passes', fine(f) && f.r.pct === 100, tell(f));
  check('tension: after a prompt call the guide goes to recovery and Finish, with no failing Finish', f.seen.join('|') === 'Air is out. Watch him recover.|Both lungs working. Finish.', f.seen.join(' > '));
  s = new VentSim('plat', { seed: 1, variant: 'tension' }); s.run(25); s.act('call', 'decomp'); s.run(60); r = s.score();
  check('tension: a needle called with no look and no listen earns the fix but not the work-up', itemOf(r, /decompression/).got === 35 && itemOf(r, /Peak compared/).got === 0 && itemOf(r, /Listened/).got === 0 && !s.wouldPass(), say(r));
  f = follow(s, 3);
  check('tension: and the guide then asks for the checks instead of a failing Finish', fine(f) && /Insp hold/.test(f.seen[0]) && f.seen.some(t => /Listen right to confirm/.test(t)), f.seen.join(' > ') + ' => ' + tell(f));
  s = new VentSim('plat', { seed: 1, variant: 'mainstem' }); s.run(22); s.act('circuit'); s.act('fix', 'depth', 23); s.run(1); f = follow(s, 3);
  check('mainstem: tube checked and pulled back 12 s after it slipped passes', fine(f) && f.r.pct === 100, tell(f));
  s = new VentSim('plat', { seed: 1, variant: 'mainstem' }); s.run(100); s.act('circuit'); s.act('fix', 'depth', 23); s.run(1);
  check('mainstem: the same fix made late is not waved through', !s.wouldPass() && s.hint().want !== 'act:finish', s.hint().t);
  f = follow(s, 3); check('mainstem: late fix, then the guide has the learner confirm it and ends in a pass', fine(f) && f.seen.some(t => /confirm/.test(t)), f.seen.join(' > ') + ' => ' + tell(f));
  s = new VentSim('peak', { seed: 1, variant: 'secretions' }); s.run(20); const rattle = s.act('chest').text; s.act('suction'); s.run(1); f = follow(s, 3);
  check('secretions: suction at 20 s on a rattling chest passes', /Rattle/.test(rattle) && fine(f) && f.r.pct === 100, tell(f));
  s = new VentSim('peak', { seed: 1, variant: 'spasm' }); s.run(20); s.act('listenL'); s.act('neb'); s.run(1); f = follow(s, 3);
  check('spasm: bronchodilator at 20 s on a wheeze passes', fine(f) && f.r.pct === 100, tell(f));
  s = new VentSim('peak', { seed: 1, variant: 'secretions' }); s.run(20); s.act('suction'); s.run(1); h = s.hint();
  check('secretions: suction with nothing looked at first: the guide asks for the hold, not Finish', h.want === 'key:insphold' && !s.wouldPass(), h.t);
  f = follow(s, 3); check('secretions: and following it from there passes', fine(f), tell(f));

  console.log('Review 2: blood gas guide and grade use the same rule for the repeat gas');
  for (const v of ['acidosis', 'alkalosis']) {
    s = new VentSim('gas', { seed: 1, variant: v }); let guard = 0;
    while (s.tSet('rate', 'vt') < 0 && guard++ < 200) s.run(applyHint(s, s.hint()) ? 2 : 1);
    const tCh = s.tSet('rate', 'vt'); s.run(35); s.act('abg'); s.run(31); h = s.hint();
    check(`gas ${v}: a repeat gas drawn 37 s after the change does not earn a Finish`, h.want !== 'act:finish' && !s.wouldPass(), `changed at ${Math.round(tCh)} s, gas at ${Math.round(s.abgs[1].t)} s, guide: ${h.t}`);
    f = follow(s, 3);
    check(`gas ${v}: guide never says Finish while grade would fail, and ends at 100%`, fine(f) && f.r.pct === 100 && f.seen.includes('Draw another gas.'), f.seen.join(' > ') + ' => ' + tell(f));
  }

  console.log('Review 3: wrong, extra or premature treatments cost points');
  for (const v of ['secretions', 'spasm']) {
    s = new VentSim('peak', { seed: 1, variant: v }); s.run(17); s.act('insphold'); s.run(6); s.act('listenL'); s.act('listenR'); s.act('suction'); s.act('neb'); s.run(40); s.act('finish'); r = s.score();
    check(`peak ${v}: suction plus neb shotgun loses points`, r.pct === 90 && itemOf(r, /wrong turns/).got === 0, say(r) + ' :: ' + itemOf(r, /wrong turns/).note);
  }
  s = new VentSim('peak', { seed: 1, variant: 'spasm' }); s.run(2); s.act('neb'); s.run(30);
  check('spasm: a neb given before anything is wrong does not head the fault off', s.m.ppeak > 30 && s.alarms.some(a => a.id === 'phigh'), 'peak ' + f1(s.m.ppeak));
  s.act('insphold'); s.run(6); s.act('listenL'); s.act('listenR'); s.act('finish'); r = s.score();
  check('spasm: and hold plus listen afterwards is no longer a free 100%', !r.pass && itemOf(r, /bronchodilator/).got === 0 && itemOf(r, /wrong turns/).got === 0, say(r));
  s = new VentSim('peak', { seed: 1, variant: 'spasm' }); s.run(2); s.act('neb'); s.run(1); f = follow(s, 3);
  check('spasm: early neb, then the guide: treated properly, passes, premature dose still costs 10', fine(f) && f.r.pct === 90 && /before anything was wrong/.test(itemOf(f.r, /wrong turns/).note), tell(f));
  s = new VentSim('peak', { seed: 1, variant: 'secretions' }); s.run(2); s.act('suction'); s.run(1); f = follow(s, 3);
  check('secretions: suction before onset is penalised the same way', fine(f) && f.r.pct === 90, tell(f));
  s = new VentSim('plat', { seed: 1, variant: 'tension' }); s.run(2); const early = s.act('call', 'decomp'); s.run(60);
  check('tension: a needle called before onset finds no air and the tension still develops', /No air/.test(early.text) && s.harm.decomp && s.F.tension.k > 0.3 && !s.F.tension.done && s.fx.decompAt == null, `k ${s.F.tension.k.toFixed(2)}`);
  s = new VentSim('plat', { seed: 1, variant: 'tension' }); s.run(2); s.act('call', 'decomp'); s.run(12); s.act('o2'); s.act('insphold'); s.run(6); s.act('listenL'); s.act('listenR'); s.act('circuit'); s.run(20); s.act('finish'); r = s.score();
  check('tension: early needle plus the checklist is a critical fail, not 100%', !r.pass && r.letter === 'F' && itemOf(r, /decompression/).got === 0, say(r));
  s = new VentSim('plat', { seed: 1, variant: 'mainstem' }); s.run(18); s.act('suction'); s.act('neb'); f = follow(s, 3);
  check('both pressures up: suction and a neb are not free', f.r.pct === 95 && itemOf(f.r, /harmful/).got === 0 && fine(f), tell(f));

  s = new VentSim('low', { seed: 1, variant: 'cuff' }); s.run(3); s.act('suction'); s.run(13); s.act('chest'); s.act('circuit'); s.act('fix', 'cuff'); s.run(30); s.act('finish'); r = s.score();
  check('low pressure: suction before the alarm is a wrong turn too', r.pct === 90 && itemOf(r, /wrong turns/).got === 0, say(r));
  s = new VentSim('plat', { seed: 1, variant: 'mainstem' }); s.act('circuit'); s.act('fix', 'depth', 22); s.run(17); h = s.hint();
  check('mainstem: a tube the learner nudged earlier does not make the guide give the slip away', s.tube.depth === 27 && h.want === 'key:o2', h.t);

  console.log('Review 4: the guide never parks on a wait while the learner\'s own change keeps the problem going');
  const stray = (name, id, v, when, mess, wantRe) => {
    const x = new VentSim(id, { seed: 1, variant: v }); x.run(when); mess(x); x.run(1);
    let first = null; const g = follow(x, 3), back = g.seen.find(t => wantRe.test(t));
    check(name, fine(g) && !!back, (back || 'no put-back hint: ' + g.seen.slice(-2).join(' > ')) + ' => ' + tell(g));
    return g;
  };
  stray('trap with PEEP raised to 14: sent back to 5, passes', 'trap', null, 5, x => x.change('peep', 14), /PEEP 14 is far off\. Back to 5/);
  stray('peak with tidal volume 660: sent back, passes', 'peak', 'spasm', 30, x => x.change('vt', 660), /Tidal volume 660 is far off/);
  stray('peak with PEEP 14: sent back, passes', 'peak', 'spasm', 30, x => x.change('peep', 14), /PEEP 14 is far off/);
  stray('peak with the tube pushed to 28 cm: sent back to 21, passes', 'peak', 'secretions', 30, x => { x.act('circuit'); x.act('fix', 'depth', 28); }, /Tube is at 28 cm\. Set it to 21/);
  stray('both pressures up with PEEP 16: sent back, passes', 'plat', 'mainstem', 30, x => x.change('peep', 16), /PEEP 16 is far off/);
  stray('both pressures up with tidal volume 900: sent back, passes', 'plat', 'tension', 30, x => x.change('vt', 900), /Tidal volume 900 is far off/);
  stray('low pressure with rate 6: sent back, passes', 'low', 'cuff', 30, x => x.change('rate', 6), /Rate 6 is far off/);
  stray('low pressure with the tube pulled to 17 cm: sent back, passes', 'low', 'disconnect', 30, x => { x.act('circuit'); x.act('fix', 'depth', 17); }, /Tube is at 17 cm/);
  stray('blood gas with the tube pulled to 17 cm: sent back before anything else, no arrest', 'gas', 'acidosis', 20, x => { x.act('circuit'); x.act('fix', 'depth', 17); }, /Tube is at 17 cm/);
  stray('first settings with the tube pushed to 28 cm: sent back, oxygen hints do not cycle', 'first', null, 20, x => { x.act('circuit'); x.act('fix', 'depth', 28); }, /Tube is at 28 cm/);
  stray('ARDS with breath-in time 2.0: fixed first, plateau ends under 30', 'ards', null, 40, x => x.change('ti', 2), /Breath-in time 2\.0 is far off\. Back to 0\.9/);
  s = new VentSim('ards', { seed: 1 }); s.change('ti', 2); h = s.hint();
  check('ARDS: the breath-in time is the first thing the guide fixes', h.want === 'set:ti' && h.val === 0.9, h.t);
  s = new VentSim('peak', { seed: 1, variant: 'spasm' }); s.run(20); s.change('peep', 7); s.act('insphold'); s.run(6); s.act('listenL'); s.act('listenR'); s.act('neb'); s.run(3); h = s.hint();
  check('a mild stray setting is put back once the guide is only waiting for recovery', h.want === 'set:peep' && h.val === 5, h.t);
  s = new VentSim('plat', { seed: 1, variant: 'mainstem' }); s.run(20); s.change('fio2', 100); s.act('circuit'); s.act('fix', 'depth', 23); s.run(2); h = s.hint();
  check('but extra oxygen is never sent back down while the patient recovers', !/Oxygen/.test(h.t), h.t);
  check('every scenario starts inside its own sane band, so the put-back target is always safe', cases.every(([sc, v]) => { const x = new VentSim(sc.id, { seed: 1, variant: v }); return (sc.keep || []).every(k => { const b = x.sane(k); return x.set0[k] >= b[0] && x.set0[k] <= b[1]; }); }));

  console.log('Review 5: breathing trial abandoned after a few seconds');
  for (const v of ['pass', 'fail']) {
    s = new VentSim('wean', { seed: 1, variant: v }); s.change('mode', 'PS'); s.change('ps', 5); s.run(3); s.change('mode', 'VC'); h = s.hint();
    check(`wean ${v}: 3 s of pressure support then back to VC: guide sends the learner back, not to a report`, h.want === 'set:mode' && h.val === 'PS', h.t);
    f = follow(s, 3); check(`wean ${v}: and following it from there scores 100%`, fine(f) && f.r.pct === 100, tell(f));
  }
  s = new VentSim('wean', { seed: 1, variant: 'pass' }); s.change('mode', 'PS'); s.change('ps', 5); s.run(50); s.change('mode', 'PC'); f = follow(s, 3);
  check('wean: knocked into pressure control mid-trial, the guide restarts the trial and passes', fine(f) && f.r.pct === 100, tell(f));

  console.log('Review 6: low pressure: patient and circuit first, the 100% key is optional with the circuit off');
  for (const v of ['disconnect', 'cuff']) { s = new VentSim('low', { seed: 1, variant: v }); s.run(17); h = s.hint(); check(`low ${v}: the first step is to look at the chest`, h.want === 'act:chest', h.t); }
  f = follow(new VentSim('low', { seed: 1, variant: 'disconnect' }), 3);
  check('disconnect: the guide never asks for the 100% key and still scores 100%', !f.seen.some(t => /oxygen/i.test(t)) && f.r.pct === 100, f.seen.join(' > '));
  const sp = [false, true].map(o2 => { const x = new VentSim('low', { seed: 1, variant: 'disconnect' }); x.run(16); if (o2) x.act('o2'); x.run(40); return x.spo2; });
  check('disconnect: the 100% key changes nothing while the circuit is off (why it earns no points)', sp[0] === sp[1], sp.map(f1).join(' vs '));
  s = new VentSim('low', { seed: 1, variant: 'disconnect' }); s.run(16); s.act('circuit'); s.act('fix', 'reconnect'); s.run(30); s.act('finish'); r = s.score();
  check('disconnect: reconnected 6 s after it came off, no oxygen key: 100%', r.pct === 100 && /does nothing while the circuit is off/.test(r.items[0].note), say(r));
  s = new VentSim('low', { seed: 1, variant: 'cuff' }); s.run(16); s.act('chest'); s.act('circuit'); s.act('fix', 'cuff'); s.run(30); s.act('finish'); r = s.score();
  check('cuff leak: found and fixed inside 30 s without the key also scores 100%', r.pct === 100, say(r));
  s = new VentSim('low', { seed: 1, variant: 'cuff' }); s.run(60); s.act('chest'); s.act('circuit'); s.act('fix', 'cuff'); s.run(40); s.act('finish'); r = s.score();
  check('cuff leak: a slow fix with no oxygen still loses the oxygen item', r.items[0].got === 0 && /oxygen/.test(r.items[0].label), say(r));
  s = new VentSim('low', { seed: 1, variant: 'disconnect' }); s.run(14); s.change('vt', 460); s.change('rate', 20); s.run(4); s.act('circuit'); s.act('fix', 'reconnect'); s.run(30); s.act('finish'); r = s.score();
  check('disconnect: turning dials before looking at the patient loses the patient-first item', r.items[0].got === 0 && /before the machine/.test(r.items[0].label), say(r));

  console.log('Review 9: guide targets sit on the dial grid');
  check('snap: 31% oxygen is 30 on the dial, 22 is 21, 24 is 25; other dials round to their step', snapSetting('fio2', 31) === 30 && snapSetting('fio2', 22) === 21 && snapSetting('fio2', 24) === 25 && snapSetting('fio2', 104) === 100 && snapSetting('vt', 367) === 370 && snapSetting('ti', 0.84) === 0.8);
  // every oxygen hint the ARDS guide gives on the way up from 21%, each checked against the dial
  s = new VentSim('ards', { seed: 1 }); s.change('fio2', 21); s.run(20); let guard9 = 0; const o2hints = [], o2bad = [];
  while (!s.over && guard9++ < 4000) { h = s.hint(); if (h.want === 'set:fio2') { o2hints.push(`${s.set.fio2} -> ${h.val}`); const u = uiCheck(s, h); if (u || !h.t.includes(h.val + '%')) o2bad.push(u || h.t); } s.run(applyHint(s, h) ? 3 : 1); }
  r = s.score();
  check('ARDS: oxygen hints from 21% name values the + key can land on, hypoxia is dealt with first, and it ends in a pass', o2hints.length >= 1 && o2hints[0].startsWith('21 ->') && o2bad.length === 0 && s.over.reason === 'done' && r.pass, `${o2hints.join(', ')} => ${say(r)}`);
  s = new VentSim('ards', { seed: 1 }); s.change('fio2', 70); s.P.shunt0 = 0.5; s.run(60); h = s.hint(); let g9 = 0; while (h.want !== 'set:fio2' && g9++ < 400) { s.run(applyHint(s, h) ? 3 : 1); h = s.hint(); }
  check('ARDS: "oxygen up 10" from 70% asks for 80, and the wording names it', h.want === 'set:fio2' && h.val === 80 && /up to 80%/.test(h.t) && uiCheck(s, h) === null, h.t);
  s = new VentSim('ards', { seed: 1 }); s.set.fio2 = 21; h = { t: '', want: 'set:fio2', val: Math.min(100, 21 + 10) };
  check('the old target (21 + 10 = 31) really is unreachable on the dial; the engine now snaps any such target', /unreachable/.test(uiCheck(s, h) || '') && snapSetting('fio2', 31) === 30);
  s = new VentSim('first', { seed: 1 }); s.change('vt', 370); s.change('rate', 16); s.change('peep', 5); s.change('fio2', 21); s.P.shunt0 = 0.3; s.run(60); h = s.hint();
  check('first settings: oxygen-up from 21% is also on the grid', h.want === 'set:fio2' && h.val === 30 && uiCheck(s, h) === null, h.t);

  console.log('Review 10: compressed time is labelled');
  const subs = {};
  for (const [id, v] of [['gas', 'acidosis'], ['ards', null], ['wean', 'pass']]) { const x = new VentSim(id, { seed: 1, variant: v }); let g = 0; while (!x.over && g++ < 4000) { const hh = x.hint(); if (hh.sub) subs[id] = subs[id] || `${hh.t} / ${hh.sub}`; x.run(applyHint(x, hh) ? 2 : 1); } }
  check('gas: the CO2 wait says it is sim time and gives the bedside interval', /Wait 3 minutes\. \/ Sim time\. At the bedside allow 20 to 30 minutes\./.test(subs.gas || ''), subs.gas);
  check('ARDS: the CO2 wait says the same', /two minutes\. \/ Sim time\. At the bedside allow 20 to 30 minutes\./.test(subs.ards || ''), subs.ards);
  check('wean: the trial wait says a real trial runs 30 to 120 minutes', /2 minutes\. \/ Sim time\. A real trial runs 30 to 120 minutes\./.test(subs.wean || ''), subs.wean);
  r = autoplay('gas', { seed: 1, variant: 'acidosis' }).score(); const rw = autoplay('wean', { seed: 1, variant: 'pass' }).score();
  check('the debrief repeats it: gas 20 to 30 minutes, trial 30 to 120 minutes', /bedside wait 20 to 30 minutes/.test(itemOf(r, /Gas repeated/).note) && /30 to 120 minutes at the bedside/.test(itemOf(rw, /Watched long enough/).note), itemOf(r, /Gas repeated/).note + ' | ' + itemOf(rw, /Watched/).note);
  check('the page shows the second line and the start screen says the clock is compressed', /id="guideSub"/.test(src('ventlab.html')) && /clock is compressed/.test(src('ventlab.html')) && /h\.sub/.test(src('ventlab.js')));

  console.log('Review 15: smaller findings');
  s = new VentSim('low', { seed: 1, variant: 'disconnect' }); s.run(14);
  check('test mode leak: before the learner looks, the circuit tile gives nothing away', s.F.disc && s.openSeen === false);
  let rt = s.act('disconnect');
  check('pressing Disconnect on a circuit that is already off finds it off: a look, not a fix', /already off/.test(rt.text) && s.F.disc && s.openSeen === true && s.score().items[2].got === 0, rt.text);
  rt = s.act('disconnect'); s.run(30); s.act('finish'); r = s.score();
  check('the tile now reads Reconnect; pressing it reconnects and scores as found-then-fixed', /reconnected/.test(rt.text) && !s.F.disc && r.pct === 100, say(r));
  s = new VentSim('low', { seed: 1, variant: 'cuff' }); s.run(14); s.act('chest');
  check('cuff variant: looking never turns the tile into Reconnect', s.openSeen === false);
  s = new VentSim('trap', { seed: 1 }); s.act('disconnect');
  check('a circuit the learner took off themselves reads Reconnect straight away', s.openSeen === true);
  check('the page takes the tile label from the engine, not from the fault itself', /seen = sim\.openSeen/.test(src('ventlab.js')) && !/sim\.F\.open \? 'Reconnect'/.test(src('ventlab.js')));
  for (const vt of [210, 250, 280]) {
    s = new VentSim('gas', { seed: 1, variant: 'acidosis' }); s.act('abg'); s.run(31); s.change('vt', vt); s.run(1); h = s.hint();
    const first = h; f = follow(s, 3);
    check(`gas: tidal volume dropped to ${vt}: the guide restores the breath first, and it ends in a pass`, first.want === 'set:vt' && /too small/.test(first.t) && fine(f) && itemOf(f.r, /Tidal volume/).got === 15, first.t + ' => ' + tell(f));
  }
  s = new VentSim('ards', { seed: 1 }); s.change('vt', 200); h = s.hint();
  check('ARDS: a breath under 4 mL/kg is sent back up, not waved through to a critical miss', h.want === 'set:vt' && h.val === 440, h.t);
  s = new VentSim('wean', { seed: 1, variant: 'fail' }); s.change('mode', 'PS'); s.change('ps', 5); s.run(20);
  check('failing trial: 20 s in, the signs are not yet clear', s.fx.failAt == null && /Watch rate and volume/.test(s.hint().t), 'rate over volume ' + Math.round(s.rsbi));
  let g15 = 0; while (s.fx.failAt == null && g15++ < 60) s.run(1);
  const stopAt = s.sbtT; h = s.hint();
  check('failing trial: once rate over volume is past 120 with visible distress the guide stops it early', stopAt < 45 && s.rsbi > 120 && h.want === 'set:mode' && h.val === 'VC', `at ${Math.round(stopAt)} s, rate over volume ${Math.round(s.rsbi)}: ${h.t}`);
  s.change('mode', 'VC'); s.act('call', 'sbtfail'); r = s.score();
  check('wean fail: stopping a clearly failing trial before 45 s scores full', r.pct === 100 && /clear signs of failure/.test(itemOf(r, /Watched/).note), say(r) + ' :: ' + itemOf(r, /Watched/).note);
  s = new VentSim('wean', { seed: 1, variant: 'fail' }); s.change('mode', 'PS'); s.change('ps', 5); s.run(15); s.change('mode', 'VC'); s.act('call', 'sbtfail'); r = s.score();
  check('wean fail: stopping at 15 s, before the signs are clear, still loses the watching item', itemOf(r, /Watched/).got === 0, say(r));
  s = new VentSim('wean', { seed: 1, variant: 'fail' }); s.change('mode', 'PS'); s.change('ps', 5); s.run(50); s.change('ps', 12); h = s.hint(); s.act('call', 'sbtfail'); r = s.score();
  check('wean fail: rested on more support instead of VC: the guide goes straight to the report, full marks', h.want === 'call:sbtfail' && r.pct === 100, h.t + ' => ' + say(r));
  s = new VentSim('wean', { seed: 1, variant: 'pass' }); s.change('mode', 'PS'); s.change('ps', 5); s.run(40); s.act('call', 'sbtpass'); r = s.score();
  check('wean pass: the early-stop credit does not apply to a trial that is going well', s.fx.failAt == null && itemOf(r, /Watched/).got === 0, say(r));
  s = bench(vc); s.act('abg'); s.run(10); const again = s.act('abg');
  check('a refused blood gas press is not counted as a gas drawn', again.ok === false && s.abgs.length === 1 && s.last('abg').t === 0 && !s.did('abg', 5));
  // gas drawn, settings changed while it runs, tile pressed again (refused): the guide must still ask for a gas on the new settings
  s = new VentSim('ards', { seed: 1 }); s.run(1); s.act('abg'); s.run(2); s.change('vt', 370); s.change('rate', 30); s.change('peep', 12); s.run(5); const refused = s.act('abg'); f = follow(s, 3);
  const lastGas = s.abgs[s.abgs.length - 1];
  check('ARDS: a refused press cannot pass an old gas off as the one after the change', refused.ok === false && s.abgs.length === 2 && lastGas.t >= s.tSet('vt', 'rate') && fine(f) && f.r.pct === 100, `${s.abgs.length} gases, last at ${Math.round(lastGas.t)} s, last change at ${Math.round(s.tSet('vt', 'rate'))} s => ${tell(f)}`);
  let pol = casePolicy({ mode: 'guided', scripted: true, v: 'tension', seed: 4 });
  check('scripted runs: not tracked, not saved, variant and seed honoured', pol.track === false && pol.save === false && pol.variant === 'tension' && pol.seed === 4);
  pol = casePolicy({ mode: 'guided', scripted: false, v: 'tension', seed: 4 });
  check('a learner\'s guided run: tracked and saved; a shared link may choose the variant', pol.track === true && pol.save === true && pol.variant === 'tension' && pol.seed === 4);
  pol = casePolicy({ mode: 'exam', scripted: false, v: 'tension', seed: 4 });
  check('exam integrity: a test attempt ignores a variant or seed pinned in the address', pol.variant === undefined && pol.seed === null && pol.save === true && pol.track === true);
  pol = casePolicy({ mode: 'exam', scripted: true, v: 'tension', seed: 4 });
  check('a scripted run in test mode may still pin them, and is not saved', pol.variant === 'tension' && pol.seed === 4 && pol.save === false);
  const js = src('ventlab.js'), tracks = js.split('\n').filter(l => /PF\.track\('vent_/.test(l));
  check('the page asks the policy before every vent_ tracking call and before saving', tracks.length === 3 && tracks.every(l => /\.track\) PF\.track\(/.test(l)) && /if \(!pol\.save\) return;/.test(js) && /new VentSim\(id, \{ seed: pol\.seed != null \? pol\.seed : [^,]+, variant: pol\.variant \}\)/.test(js), tracks.length + ' tracking calls');

  console.log('Fuzz: one or two random off-path actions, then only the guide (the reviewer\'s fuzz, seed 12345)');
  const fuzz = (seed, per, maxP, hard) => {
    const R = rng(seed), ri = (a, b) => a + Math.floor(R() * (b - a + 1));
    const PERT = [
      x => x.change('mode', 'PC'), x => x.change('mode', 'PS'), x => x.change('vt', ri(20, 90) * 10), x => x.change('rate', ri(4, 40)), x => x.change('peep', ri(0, 24)),
      x => x.change('fio2', [21, 25, 30, 50, 100][ri(0, 4)]), x => x.change('ti', ri(5, 20) / 10), x => x.change('ramp', true),
      x => { const v = ri(17, 30); x.act('circuit'); x.act('fix', 'depth', v); },
      x => x.act('disconnect'), x => x.act('o2'), x => x.act('call', 'sedate'), x => x.act('call', 'pressor'), x => x.act('suction'), x => x.act('neb'), x => x.act('insphold'), x => x.act('exphold'), x => x.act('abg'),
    ];
    if (hard) PERT.push(x => x.act('call', 'decomp'), x => x.act('call', 'xray'), x => x.change('pinsp', ri(5, 40)), x => x.change('ps', ri(0, 25)), x => x.act('chest'), x => x.act('listenL'), x => x.act('fix', 'cuff'), x => x.act('fix', 'reconnect'), x => x.act('silence'));
    const T = { runs: 0, done: 0, time: 0, arrest: 0, tubeout: 0, pass: 0, falseFinish: 0, honestFinish: 0, bad: [], fails: {} };
    for (const [sc, v] of cases) for (let n = 0; n < per; n++) {
      const x = new VentSim(sc.id, { seed: n + 1, variant: v }), np = ri(1, maxP), when = Array.from({ length: np }, () => ri(0, hard ? 150 : 90)).sort((a, b) => a - b);
      let guard = 0, pi = 0, last = null;
      while (!x.over && guard++ < 20000) {
        while (pi < np && x.t >= when[pi]) { PERT[ri(0, PERT.length - 1)](x); pi++; }
        if (x.over) break;
        const hh = x.hint(); last = hh;
        if (!hh) { T.bad.push(tag(sc, v) + ' no hint'); x.run(1); continue; }
        words.add(hh.t); if (hh.sub) words.add(hh.sub);
        const u = uiCheck(x, hh); if (u) T.bad.push(tag(sc, v) + ' ' + u + ' :: ' + hh.t);
        if (hh.fin && !hh.lost && !x.wouldPass()) T.falseFinish++;
        const ok = applyHint(x, hh); if (!ok && hh.want && !hh.wait) T.bad.push(tag(sc, v) + ' step did nothing: ' + hh.t);
        x.run(ok ? 3 : 1);
      }
      const q = x.score(); T.runs++; T[x.over.reason === 'done' ? 'done' : x.over.reason]++; if (q.pass) T.pass++;
      else { if (last && last.lost) T.honestFinish++; const why = q.items.filter(i => i.crit && i.got < i.pts * 0.5).map(i => i.label).join('; ') || 'under 80%'; T.fails[why] = (T.fails[why] || 0) + 1; }
    }
    return T;
  };
  const per = +process.env.VENT_FUZZ || 250;
  let Z = fuzz(12345, per, 2, false);
  const zs = z => `${z.runs} runs: ${z.done} finished, ${z.time} timed out, ${z.arrest} arrests, ${z.tubeout} tube out, ${z.pass} passed (${(100 * z.pass / z.runs).toFixed(1)}%)`;
  check('fuzz: after 1 or 2 random off-path actions the guide-follower never times out, arrests or loses the tube', Z.time === 0 && Z.arrest === 0 && Z.tubeout === 0 && Z.done === Z.runs, zs(Z));
  check('fuzz: and passes every time (before the fixes: 36 time-outs, 4 arrests, 50 failing Finishes in 3250)', Z.pass === Z.runs, zs(Z) + (Z.pass < Z.runs ? ' fails: ' + JSON.stringify(Z.fails) : ''));
  check('fuzz: Finish is never offered as a success while the score sheet would fail', Z.falseFinish === 0 && Z.honestFinish === 0, `${Z.falseFinish} false, ${Z.honestFinish} honest`);
  check('fuzz: every guide step names a control that is on screen, reachable and does something', Z.bad.length === 0, Z.bad.slice(0, 3).join(' / ') || 'none');
  Z = fuzz(99, Math.max(10, Math.round(per / 5)), 3, true);
  const harmOnly = Object.keys(Z.fails).every(kx => /No needle without a pneumothorax/.test(kx) || kx === 'under 80%');
  check('harder fuzz (up to 3 actions, including needless needles): still no time-out, arrest or dead guide step', Z.time === 0 && Z.arrest === 0 && Z.tubeout === 0 && Z.bad.length === 0, zs(Z) + (Z.bad.length ? ' ' + Z.bad[0] : ''));
  check('harder fuzz: no success Finish on a failing sheet; what cannot be won back gets an honest Finish', Z.falseFinish === 0 && harmOnly, `${Z.honestFinish} honest finishes; fails: ${JSON.stringify(Z.fails)}`);
  s = new VentSim('first', { seed: 1 }); s.act('call', 'decomp'); f = follow(s, 3);
  check('a needless needle cannot be undone: the guide says so instead of promising a pass', f.lostFin && f.why === 'done' && !f.r.pass && !f.bad.length && /already lost/.test(f.seen[f.seen.length - 1]), f.seen[f.seen.length - 1] + ' => ' + say(f.r));
  const longAll = [...words].filter(t => t.split(/\s+/).length > 10);
  check('every guide line met off the path is also 10 words or fewer', longAll.length === 0, longAll.join(' / ') || words.size + ' lines');

  console.log('Score sheet shape (what gets saved)');
  let shapeOk = true, why = '';
  for (const [sc, v] of cases) {
    const sim = autoplay(sc.id, { variant: v, seed: 4 }), q = sim.score(), sum = q.items.reduce((a, i) => a + i.pts, 0);
    if (!(q.pct >= 0 && q.pct <= 100 && 'ABCF'.includes(q.letter) && q.minSpo2 >= 0 && q.minSpo2 <= 100 && sum === 100 && ('vent:' + sc.id).length <= 40 && (v || '').length <= 20)) { shapeOk = false; why = tag(sc, v) + ' sum ' + sum; }
    if (!q.items.every(i => typeof i.label === 'string' && i.label.length <= 80 && i.got >= 0 && i.got <= i.pts && typeof i.note === 'string' && i.note.length > 0 && i.note.length < 140)) { shapeOk = false; why = tag(sc, v) + ' item'; }
  }
  check('every score sheet adds to 100 with short labels and one-line reasons', shapeOk, why);
  check('call reasons have unique ids', new Set(CALLS.map(c => c.id)).size === CALLS.length);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
