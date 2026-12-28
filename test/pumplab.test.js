// Pump Lab engine checks: the arithmetic must be exact, the pump must behave, every scenario must be winnable and every critical miss caught. Run: node test/pumplab.test.js
'use strict';
let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name + (detail ? '  [' + detail + ']' : '')); }
  else { fail++; console.log('  FAIL ' + name + (detail ? '  [' + detail + ']' : '')); }
}
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const f2 = x => (x == null ? '--' : (+x).toFixed(2));

(async () => {
  const E = await import('../pumplab-engine.js');
  const { PumpSim, SCENARIOS, BENCH, RX, PUMP, SPOTS, DIRECT, CALLS, rateFor, doseRate, okRate, secondsLeft, dropsPerMin, fmt, autoplay, applyHint, rng } = E;
  const cases = []; SCENARIOS.forEach(sc => (sc.variants || [null]).forEach(v => cases.push([sc, v])));
  const tag = (sc, v) => sc.id + (v ? ':' + v : '');
  const bench = (setup, seed) => new PumpSim(BENCH, { seed: seed || 1, setup });
  const type = (s, str) => { for (const ch of String(str)) s.key(ch === '.' ? 'dot' : 'd' + ch); };
  const enter = (s, field, val) => { s.key(field.length > 4 || field === 'rate' || field === 'vtbi' ? field : 'fld:' + field); type(s, val); return s.key('enter'); };
  // A bench pump with the line built, connected and programmed, ready for START.
  const ready = (rate, vtbi, o) => {
    o = o || {}; const s = bench(o.setup, o.seed);
    for (const a of ['spike', 'squeeze', 'prime', 'door', 'load', 'door', 'connect']) s.act(a);
    s.key('power'); s.key('pri'); s.pick(o.lib || 'ns'); enter(s, 'rate', rate); enter(s, 'vtbi', vtbi);
    if (!o.closed) { s.act('roller'); s.act('slide'); }
    return s;
  };
  // Follow the guide, optionally refusing some controls (to play a learner who skips a step) or stopping early.
  const follow = (s, o) => {
    o = o || {}; let guard = 0;
    while (!s.over && guard++ < 6000) {
      const h = s.hint(), n = s.next(h);
      if (o.until && o.until(s, h, n)) break;
      if (o.skip && n && o.skip(n, h, s)) { if (o.instead) o.instead(s, n, h); s.run(1); if (o.giveUp && guard > o.giveUp) break; continue; }
      const did = applyHint(s, h); s.run(did ? 1 : h && h.want === 'speed' ? 30 : 2);
    }
    return s;
  };
  const lost = r => r.items.filter(i => i.got < i.pts).map(i => `${i.label} ${i.got}/${i.pts}`).join('; ');
  const critOf = (r, re) => r.crits.some(i => re.test(i.label));

  console.log('Arithmetic');
  check('1000 mL over 8 hours is 125 mL/hr', rateFor(1000, 8) === 125);
  check('1000 mL over 12 hours is 83.33 mL/hr', near(rateFor(1000, 12), 83.333, 0.001), f2(rateFor(1000, 12)));
  check('100 mL over 30 minutes is 200 mL/hr; 50 mL over 30 minutes is 100', rateFor(100, 0.5) === 200 && rateFor(50, 0.5) === 100);
  check('norepinephrine 0.05 mcg/kg/min, 80 kg, 4 mg in 250 mL is 15 mL/hr', near(doseRate('norepi', { w: 80, amt: 4, vol: 250, dose: 0.05 }), 15, 1e-9), f2(doseRate('norepi', { w: 80, amt: 4, vol: 250, dose: 0.05 })));
  check('heparin 18 units/kg/hr, 80 kg, 25,000 units in 250 mL is 14.4 mL/hr', near(doseRate('heparin', { w: 80, amt: 25000, vol: 250, dose: 18 }), 14.4, 1e-9));
  check('doubling the concentration halves the rate', near(doseRate('norepi', { w: 80, amt: 8, vol: 250, dose: 0.05 }), 7.5, 1e-9));
  check('every exercise weight gives the hand-worked rate', RX.weights.every(w => near(doseRate('norepi', { w, amt: 4, vol: 250, dose: 0.05 }), w * 0.05 * 60 / 16, 1e-9) && near(doseRate('heparin', { w, amt: 25000, vol: 250, dose: 18 }), w * 18 / 100, 1e-9)), RX.weights.map(w => fmt(Math.round(w * 0.1875 * 10) / 10) + '/' + fmt(Math.round(w * 1.8) / 10)).join(' '));
  check('no dose arithmetic without a weight, or for a plain fluid', doseRate('norepi', { w: null, amt: 4, vol: 250, dose: 0.05 }) === null && doseRate('ns', { w: 80, amt: 4, vol: 250, dose: 1 }) === null);
  check('heparin 1,350 units/hr at 100 units/mL is 13.5 mL/hr; insulin 6.5 units/hr at 1 unit/mL is 6.5', (() => { const h = RX.orders.titrate.heparin, i = RX.orders.titrate.insulin; return near(h.to / (h.amt / h.vol), 13.5, 1e-9) && near(i.to / (i.amt / i.vol), 6.5, 1e-9); })());
  check('fluid rates accept sensible rounding: 83 and 83.3 for 83.33, not 84', okRate(83, 250 / 3) && okRate(83.3, 250 / 3) && !okRate(84, 250 / 3) && !okRate(82, 250 / 3));
  check('125 is right, 126 and 12.5 and 1250 are not', okRate(125, 125) && !okRate(126, 125) && !okRate(12.5, 125) && !okRate(1250, 125));
  check('high-alert rates must match to 0.1 mL/hr', okRate(13.5, 13.5, true) && !okRate(13.6, 13.5, true) && !okRate(14, 13.5, true) && !okRate(135, 13.5, true) && !okRate(null, 13.5, true));
  check('time left: 1000 mL at 125 mL/hr is 8 hours', secondsLeft(1000, 125) === 28800 && secondsLeft(0, 125) === 0 && secondsLeft(100, 0) === 0);
  check('125 mL/hr through a 20 drop/mL set is about 42 drops a minute', near(dropsPerMin(125), 41.67, 0.01), f2(dropsPerMin(125)));
  check('numbers print the way they are keyed', fmt(125) === '125' && fmt(250 / 3) === '83.3' && fmt(0.05) === '0.05' && fmt(13.5) === '13.5' && fmt(25000) === '25000');

  console.log('The table of clinical numbers');
  const libs = Object.keys(RX.lib);
  const usedLibs = new Set(); JSON.stringify(RX.orders, (k, v) => { if (k === 'lib') usedLibs.add(v); return v; });
  check('every order uses a drug that is in the pump library', [...usedLibs].every(l => libs.includes(l)), [...usedLibs].join(', '));
  check('every library entry has a name, a short tag and a soft limit under the pump maximum', libs.every(l => RX.lib[l].name && RX.lib[l].tag && RX.lib[l].softMax > 0 && RX.lib[l].softMax < PUMP.rateMax));
  check('heparin, norepinephrine, insulin and potassium are flagged high-alert; plain fluids are not', ['heparin', 'norepi', 'insulin', 'kcl'].every(l => RX.lib[l].high) && !RX.lib.ns.high && !RX.lib.lr.high);
  const tit = Object.values(RX.orders.titrate).map(o => ({ o, r: o.to / (o.amt / o.vol), max: RX.lib[o.lib].softMax }));
  check('titration orders sit under the soft limit and their tenfold slip sits over it', tit.every(x => x.r <= x.max && x.r * 10 > x.max && x.r * 10 <= PUMP.rateMax), tit.map(x => `${fmt(x.r)} < ${x.max} < ${fmt(x.r * 10)}`).join(', '));
  const dz = ['norepi', 'heparin'].map(k => RX.orders.dose[k]);
  check('weight-based orders sit under the dose soft limit and their tenfold slip sits over it', dz.every(o => o.dose <= RX.lib[o.lib].dose.softMax && o.dose * 10 > RX.lib[o.lib].dose.softMax));
  check('every ordered fluid and piggyback rate is at or under its soft limit', cases.every(([sc, v]) => { const s = new PumpSim(sc.id, { variant: v, seed: 1 }); return ['pri', 'sec'].every(c => !s.truth[c] || s.truth[c].rate <= RX.lib[s.truth[c].lib].softMax); }));
  check('the mismatch bag is double the ordered concentration', RX.orders.dose.mismatch.labelAmt === 2 * RX.orders.dose.mismatch.amt);
  check('the allergy scenario pairs a penicillin-class drug with a penicillin allergy', RX.lib[RX.orders.stop.allergy.lib].cls === 'penicillin' && new PumpSim('stop', { variant: 'allergy' }).pt.allergyCls === 'penicillin');

  console.log('Keypad');
  let s = bench();
  check('a pump that is off ignores its keys', s.key('rate').ok === false && !s.pump.on);
  s.key('power'); s.key('pri');
  check('PRIMARY with nothing programmed opens the drug library', s.pump.on && s.pump.libOpen);
  s.pick('ns'); s.key('rate'); type(s, '125');
  check('digits build the number on the selected field', s.pump.field === 'rate' && s.pump.buf === '125' && s.pump.prog.pri.rate === null);
  s.key('enter');
  check('ENTER accepts the rate and moves on to VTBI', s.pump.prog.pri.rate === 125 && s.pump.field === 'vtbi' && s.pump.buf === '');
  type(s, '1000'); s.key('enter');
  check('rate 125 and VTBI 1000 are programmed', s.pump.prog.pri.vtbi === 1000 && s.pump.field === null);
  s.key('rate'); type(s, '83.33');
  check('one decimal place on a rate: a second is refused', s.pump.buf === '83.3');
  s.key('dot'); check('a second decimal point is refused', s.pump.buf === '83.3');
  s.key('clear'); check('CLEAR empties the entry and keeps the old value', s.pump.buf === '' && s.pump.field === 'rate' && s.pump.prog.pri.rate === 125);
  s.key('clear'); check('CLEAR again leaves the field', s.pump.field === null);
  s.key('d5'); check('a digit with no field selected does nothing', s.pump.buf === '' && /RATE OR VTBI/.test(s.pump.msg), s.pump.msg);
  s.key('rate'); s.key('dot'); s.key('d5'); check('a leading decimal point becomes 0.5', s.pump.buf === '0.5');
  s.key('clear'); s.key('d0'); s.key('enter'); check('a rate of 0 is out of range', s.pump.prog.pri.rate === 125 && /OUT OF RANGE/.test(s.pump.msg), s.pump.msg);
  type(s, '99999'); s.key('enter'); check('a rate over 999 is out of range', s.pump.prog.pri.rate === 125 && /OUT OF RANGE/.test(s.pump.msg));
  type(s, '600'); s.key('enter');
  check('a rate over the soft limit stops for a warning', s.pump.pend && s.pump.pend.kind === 'soft' && s.pump.prog.pri.rate === 125 && s.rec.soft === 1);
  check('START will not run past an unanswered warning', s.key('start').ok === false && s.pump.state === 'idle');
  s.key('clear'); check('CLEAR backs out of the warning', !s.pump.pend && s.pump.prog.pri.rate === 125 && s.rec.override === 0);
  type(s, '600'); s.key('enter'); s.key('enter'); check('ENTER on the warning overrides it, and that is recorded', s.pump.prog.pri.rate === 600 && s.rec.override === 1 && s.pump.prog.pri.ovr);
  s.key('lock'); const r0 = s.pump.prog.pri.rate; s.key('rate');
  check('a locked keypad refuses programming keys', s.pump.lock && s.pump.field === null && /LOCKED/.test(s.pump.msg) && s.pump.prog.pri.rate === r0);
  s.key('lock'); check('LOCK again unlocks', !s.pump.lock);
  s = bench(); s.key('power'); s.key('pri'); s.pick('ns'); enter(s, 'rate', 125); enter(s, 'vtbi', 1000);
  check('START is refused with no tubing in the pump', s.key('start').ok === false && /TUBING/.test(s.pump.msg));
  s.act('door'); s.act('load'); check('START is refused with the door open', s.key('start').ok === false && /DOOR/.test(s.pump.msg));
  s = ready(125, 1000); s.key('rate'); type(s, '100');
  check('START is refused while a keyed number has not been entered', s.key('start').ok === false && /ENTER/.test(s.pump.msg) && s.pump.state === 'idle');
  s = bench(); s.key('power'); s.key('pri'); s.pick('ns'); enter(s, 'rate', 125);
  for (const a of ['spike', 'squeeze', 'prime', 'door', 'load', 'door']) s.act(a);
  check('START is refused with no VTBI', s.key('start').ok === false && /VTBI/.test(s.pump.msg));
  s.key('dose'); check('a plain fluid has no dose mode', s.pump.prog.pri.dose === null && /NO DOSE MODE/.test(s.pump.msg));
  s = bench(); s.key('power'); s.key('pri'); s.pick('heparin'); s.key('dose');
  check('DOSE opens dose mode on the weight', s.pump.prog.pri.dose && s.pump.field === 'w');
  type(s, '80'); s.key('enter'); type(s, '25000'); s.key('enter'); type(s, '250'); s.key('enter');
  check('weight, drug amount and volume step through in order', s.pump.field === 'dose' && s.pump.prog.pri.rate === null);
  type(s, '18'); s.key('enter');
  check('the pump works out 14.4 mL/hr and asks for the VTBI', s.pump.prog.pri.rate === 14.4 && s.pump.field === 'vtbi', String(s.pump.prog.pri.rate));
  s.key('fld:dose'); type(s, '180'); s.key('enter');
  check('a tenfold dose stops at the soft limit', s.pump.pend && s.pump.pend.kind === 'soft' && s.pump.prog.pri.rate === 14.4);
  s.key('clear'); s.key('fld:w'); type(s, '8'); s.key('enter');
  check('a weight of 8 for 80 gives a tenth of the rate: no limit catches it', near(s.pump.prog.pri.rate, 1.4, 0.05) && !s.pump.pend, String(s.pump.prog.pri.rate));
  s.key('rate'); type(s, '14.4'); s.key('enter'); check('keying a rate directly leaves dose mode', s.pump.prog.pri.dose === null && s.pump.prog.pri.rate === 14.4);
  s = bench(); s.key('power'); s.key('pri'); s.pick('norepi'); s.key('dose'); type(s, '80'); s.key('enter'); type(s, '4'); s.key('enter'); type(s, '250'); s.key('enter'); type(s, '0.05'); s.key('enter');
  check('norepinephrine in dose mode shows 15 mL/hr', s.pump.prog.pri.rate === 15, String(s.pump.prog.pri.rate));
  s.key('pri'); s.pick('lr'); check('choosing another drug clears the old program', s.pump.prog.pri.lib === 'lr' && s.pump.prog.pri.rate === null && s.pump.prog.pri.dose === null);

  console.log('Flow, volume and time');
  s = ready(125, 1000); const bag0 = s.pri.bag.ml; s.key('start');
  check('START runs the primary', s.pump.state === 'running' && s.pump.run === 'pri' && s.flow.pt === 125 && s.flow.pri === 125);
  check('the chamber drips at the pump rate', /42 drops a minute/.test(s.act('drip').text), s.act('drip').text);
  s.run(3600);
  check('one hour at 125 mL/hr: 125 mL infused, VTBI 875, 7 hours left', near(s.pump.prog.pri.inf, 125, 0.01) && near(s.pump.prog.pri.vtbi, 875, 0.01) && near(secondsLeft(s.pump.prog.pri.vtbi, 125), 7 * 3600, 2), f2(s.pump.prog.pri.inf));
  check('the bag is down by the same 125 mL and it all reached the patient', near(bag0 - s.pri.bag.ml, 125, 0.01) && near(s.tot.pt, 125, 0.01) && s.tot.free === 0);
  check('priming used fluid from the bag before that', near(bag0, 1000 + 30 - PUMP.primeMl, 0.001));
  s.key('rate'); type(s, '100'); s.key('enter');
  check('a new rate on a running pump waits for START', s.pump.pend && s.pump.pend.kind === 'confirm' && s.pump.prog.pri.rate === 125 && s.flow.pt === 125);
  s.run(10); s.key('start'); check('START confirms it', s.pump.prog.pri.rate === 100 && !s.pump.pend && s.flow.pt === 100);
  s.key('rate'); type(s, '50'); s.key('enter'); s.key('clear'); check('CLEAR cancels a waiting change', !s.pump.pend && s.pump.prog.pri.rate === 100);
  s.key('pause'); s.run(60); const inf1 = s.pump.prog.pri.inf; s.run(60);
  check('PAUSE stops the flow', s.pump.state === 'paused' && s.flow.pt === 0 && s.pump.prog.pri.inf === inf1);
  s.key('start'); s.key('power'); s.run(30); check('switching the pump off stops the infusion', !s.pump.on && s.flow.pt === 0);
  s = ready(125, 1); s.key('start'); s.run(27);
  check('VTBI 1 mL at 125 mL/hr is still running at 27 s', s.pump.run === 'pri' && !s.pump.alarm); s.run(3);
  check('and complete just after 28.8 s: alarm, then KVO at 1 mL/hr', s.pump.alarm && s.pump.alarm.id === 'complete' && s.pump.alarm.pri === 'med' && s.pump.run === 'kvo' && s.flow.pt === RX.kvo && near(s.rec.alarms[0].t, 28.8, 0.2), f2(s.rec.alarms[0].t));
  s.run(3600); check('KVO gives 1 mL in the next hour', near(s.pump.prog.pri.inf, 2, 0.02), f2(s.pump.prog.pri.inf));
  check('START with VTBI 0 is refused', s.key('start').ok === false && /VTBI/.test(s.pump.msg) && s.pump.run === 'kvo');
  s.key('pause'); check('PAUSE ends KVO and clears the alarm', s.pump.state === 'paused' && !s.pump.alarm && s.flow.pt === 0);

  console.log('Alarms');
  s = ready(125, 1000, { closed: true }); s.act('slide'); s.key('start'); s.run(3.5);
  check('roller clamp left closed: no alarm for the first seconds', !s.pump.alarm && s.flow.pt === 0); s.run(1);
  check('then UPSTREAM OCCLUSION and the pump stops', s.pump.alarm && s.pump.alarm.id === 'up' && s.pump.state === 'alarm' && near(s.rec.alarms[0].t, PUMP.upDelay, 0.3), f2(s.rec.alarms[0].t));
  s.key('silence'); check('SILENCE quiets the alarm but does not clear it', s.pump.alarm && s.pump.silenceUntil > s.t && s.pump.state === 'alarm' && s.rec.alarms[0].resp != null);
  s.key('start'); check('START with the clamp still shut is counted as silence-and-restart', s.rec.badRestart === 1 && s.pump.state === 'running'); s.run(6);
  check('and the alarm comes straight back', s.pump.alarm && s.pump.alarm.id === 'up' && s.rec.alarms.length === 2);
  s.key('pause'); s.act('roller'); s.key('start'); s.run(20); check('clamp opened: it runs', !s.pump.alarm && s.flow.pt === 125 && s.rec.badRestart === 1);
  const occAt = rate => { const x = ready(rate, 500, { closed: true }); x.act('roller'); x.key('start'); x.run(600); return x.rec.alarms[0] && x.rec.alarms[0].id === 'down' ? x.rec.alarms[0].t : null; };
  const o125 = occAt(125), o15 = occAt(15);
  check('patient clamp left closed at 125 mL/hr: DOWNSTREAM OCCLUSION in about 10 s', near(o125, PUMP.occMl / 125 * 3600, 0.5), f2(o125));
  check('at 15 mL/hr the same alarm takes over a minute (pressure builds slowly)', near(o15, PUMP.occMl / 15 * 3600, 1) && o15 > 60, f2(o15));
  s = ready(125, 1000); s.key('start'); s.run(5); s.line.kink = true; s.run(15);
  check('a kink also alarms downstream', s.pump.alarm && s.pump.alarm.id === 'down');
  check('tracing the line finds the kink; the site does not show it', /kinked/.test(s.act('trace').text) && /not swollen/.test(s.act('site').text));
  s.key('pause'); s.act('unkink'); s.key('start'); s.run(20); check('straightened and restarted: no alarm, no bad restart', !s.pump.alarm && s.rec.badRestart === 0 && s.flow.pt === 125);
  s = ready(125, 1000); s.key('start'); s.run(5); s.act('roller'); s.act('door'); s.run(2);
  check('door opened on a running pump with the roller clamp closed: DOOR OPEN, no free flow', s.pump.alarm && s.pump.alarm.id === 'door' && s.tot.free === 0 && s.flow.free === 0);
  s = ready(125, 1000); s.key('start'); s.run(5); const b1 = s.pri.bag.ml, d = s.act('door'); s.run(10);
  check('door opened with the roller clamp open: free flow', /FREE FLOW/.test(d.text) && s.flow.free === PUMP.freeRate && near(s.tot.free, PUMP.freeRate / 360, 0.3) && near(b1 - s.pri.bag.ml, 2.5, 0.3), f2(s.tot.free) + ' mL in 10 s');
  check('the guide says close the clamp at once', s.hint().want === 'act:roller' && /Free flow/.test(s.hint().t));
  let r = s.score(); check('free flow is a critical miss whatever else was done', critOf(r, /free flow/i) && !r.pass && r.letter === 'F');
  s.run(400); check('left alone it ends the case', s.over && s.over.reason === 'freeflow', s.over && `${s.over.reason} at ${Math.round(s.over.t)} s`);
  s = ready(125, 1000); s.act('door'); s.act('load');
  check('tubing lifted out with clamps open and the patient connected is free flow too', s.flow.free > 0); s.act('slide'); check('closing either clamp stops it', s.flow.free === 0);
  s = bench(); s.act('spike'); const pr = s.act('prime'); check('priming with an empty chamber puts bubbles in the line', s.line.air && /bubbles/.test(pr.text), pr.text);
  s = bench(); s.act('spike'); s.act('squeeze'); s.act('prime'); s.act('connect');
  check('priming into a connected patient is refused', s.act('prime').ok === false);
  s = bench(); for (const a of ['spike', 'squeeze', 'door', 'load', 'door', 'connect', 'roller', 'slide']) s.act(a); s.key('power'); s.key('pri'); s.pick('ns'); enter(s, 'rate', 125); enter(s, 'vtbi', 1000); s.key('start'); s.run(3);
  check('an unprimed line started: AIR IN LINE within 2 s and nothing reaches the patient', s.pump.alarm && s.pump.alarm.id === 'air' && s.tot.pt === 0);
  s = ready(125, 1000); s.key('start'); s.run(5); s.pri.chamber = 0.1; s.run(4); const noAir = !s.line.air; s.run(4);
  check('a chamber left nearly empty lets air in after a few seconds', noAir && s.pump.alarm && s.pump.alarm.id === 'air' && s.rec.airT != null, f2(s.rec.airT));
  check('air cannot be drawn out while the pump runs or with none there', ready(125, 1000).act('aspirate').ok === false);
  s.key('pause'); s.act('slide'); s.act('aspirate'); s.act('slide'); s.key('start'); s.run(8);
  check('air out but chamber still low: it happens again', s.pump.alarm && s.pump.alarm.id === 'air' && s.rec.alarms.length === 2);
  s.key('pause'); s.act('slide'); s.act('aspirate'); s.act('squeeze'); s.act('slide'); s.key('start'); s.run(30);
  check('air out and chamber refilled: it stays clear', !s.pump.alarm && s.flow.pt === 125);

  console.log('Secondary (piggyback)');
  const pig = v => new PumpSim('piggy', { variant: v || 'cefazolin', seed: 1 });
  const setSec = (x, rate, vtbi) => { x.key('sec'); x.pick(x.truth.sec.lib); enter(x, 'rate', rate); enter(x, 'vtbi', vtbi); };
  s = pig(); check('the scenario opens with the primary running at its ordered rate', s.flow.pt === 100 && s.pump.run === 'pri' && s.sec && !s.sec.hung);
  s.act('hang2'); s.act('lower'); setSec(s, 200, 100); s.act('clamp2'); s.key('start'); s.run(60);
  check('secondary runs from the piggyback bag at its own rate', s.pump.run === 'sec' && s.flow.sec === 200 && s.flow.pri === 0 && near(100 - s.sec.bag.ml, 200 / 60, 0.2), f2(100 - s.sec.bag.ml) + ' mL in 1 min');
  const p0 = s.pri.bag.ml; s.run(29 * 60 - 10);
  check('not complete just before 30 minutes', s.pump.run === 'sec'); s.run(20);
  check('at 30 minutes the pump returns to the primary rate by itself', s.pump.run === 'pri' && s.flow.pri === 100 && s.flow.sec === 0 && s.sec.bag.ml < 0.1 && s.did('secdone') && !s.pump.alarm, 'secondary done at ' + Math.round(s.last('secdone').t - s.rec.starts[0].t) + ' s after its start');
  check('the primary bag hardly moved while the secondary ran', p0 - s.pri.bag.ml < 1, f2(p0 - s.pri.bag.ml));
  s = pig(); s.act('hang2'); s.act('lower'); setSec(s, 200, 100); s.key('start'); s.run(120);
  check('clamp forgotten: the pump says SECONDARY but primary fluid runs at 200 and the dose stays in its bag', s.pump.run === 'sec' && s.flow.pri === 200 && s.flow.sec === 0 && s.sec.bag.ml === 100 && !s.pump.alarm);
  check('only a look at the piggyback chamber shows it', /not dripping.*clamp is closed/i.test(s.act('drip2').text), s.act('drip2').text);
  s = pig(); s.act('hang2'); setSec(s, 200, 100); s.act('clamp2'); s.key('start'); s.run(120);
  check('piggyback hung no higher than the primary: it does not run either', s.flow.sec === 0 && s.sec.bag.ml === 100 && /no higher/.test(s.act('drip2').text));
  s = new PumpSim('stop', { variant: 'allergy' }); s.key('sec'); s.pick('piptazo'); enter(s, 'rate', 100); enter(s, 'vtbi', 50); s.pump.prog.pri.rate = null;
  check('a secondary will not start with no primary program to return to', s.key('start').ok === false && /PRIMARY/.test(s.pump.msg));

  console.log('Second nurse');
  s = new PumpSim('titrate', { variant: 'heparin', seed: 1 });
  check('the scenario opens locked and running at the old rate', s.pump.lock && s.flow.pt === 12 && s.truth.pri.rate === 13.5);
  s.key('lock'); enter(s, 'rate', '135'); check('135 for 13.5 trips the soft limit', s.pump.pend && s.pump.pend.kind === 'soft');
  check('the second nurse will not sign past a warning', /warning/.test(s.act('verify').text) && !s.did('verified'));
  s.key('enter'); const v1 = s.act('verify');
  check('after an override the second nurse still catches the tenfold rate', /13\.5 mL\/hr.*135/.test(v1.text) && s.verSig !== s.sig(), v1.text);
  s.key('clear'); enter(s, 'rate', '13.5'); const v2 = s.act('verify');
  check('with 13.5 waiting the second nurse agrees', /agree/.test(v2.text) && s.verSig === s.sig());
  s.key('start'); check('START then records a verified change', s.rec.starts.length === 1 && s.rec.starts[0].ver && s.rec.starts[0].how === 'confirm' && s.flow.pt === 13.5);
  s = new PumpSim('dose', { variant: 'mismatch', seed: 1 }); check('the second nurse refuses a bag that does not match the order', /label does not match/.test(s.act('verify').text));
  s = new PumpSim('stop', { variant: 'wrongpt', seed: 1 }); check('and a wristband that is not the patient on the order', /wristband/.test(s.act('verify').text));

  console.log('Determinism');
  const sig = x => [x.t, x.pump.prog.pri.inf, x.pri.bag.ml, x.variant, x.kg, x.pump.state, x.rec.alarms.length].join('|');
  check('same seed, same run', sig(new PumpSim('occl', { seed: 7 }).run(90)) === sig(new PumpSim('occl', { seed: 7 }).run(90)));
  const seenV = new Set(), seenW = new Set(); for (let i = 1; i <= 40; i++) { const x = new PumpSim('occl', { seed: i }); seenV.add(x.variant); seenW.add(x.kg); }
  check('the seed chooses the variant and the weight; all of them turn up', seenV.size === 4 && seenW.size === RX.weights.length, [...seenV].join(', ') + ' / ' + [...seenW].join(', '));
  check('a variant can be forced', new PumpSim('dose', { seed: 1, variant: 'mismatch' }).variant === 'mismatch' && new PumpSim('dose', { seed: 1, variant: 'heparin' }).variant === 'heparin');

  console.log('Scenarios: following the guide wins, doing nothing fails');
  const words = new Set(), wants = new Set(), controls = new Set();
  for (const [sc, v] of cases) for (const seed of [1, 2, 3]) {
    const sim = new PumpSim(sc.id, { variant: v, seed }); let guard = 0;
    while (!sim.over && guard++ < 6000) { const h = sim.hint(); if (h) { words.add(h.t); if (h.want) wants.add(h.want.split(':')[0]); const n = sim.next(h); if (n) controls.add(n); } const did = applyHint(sim, h); sim.run(did ? 1 : h && h.want === 'speed' ? 30 : 2); }
    const q = sim.score();
    check(`${tag(sc, v)} seed ${seed}: guide finishes at 100%`, sim.over.reason === 'done' && q.pass && q.pct === 100 && q.letter === 'A', `${q.pct}% ${q.letter} in ${q.seconds}s, ${q.infused} mL given` + (q.pct < 100 ? ' lost: ' + lost(q) : ''));
  }
  for (const [sc, v] of cases) {
    const sim = new PumpSim(sc.id, { variant: v, seed: 2 }).run(sc.minutes * 60 + 5), q = sim.score();
    check(`${tag(sc, v)}: doing nothing fails`, sim.over && !q.pass && q.letter === 'F' && q.pct < 50, `${q.pct}% (${sim.over.reason})`);
  }
  const long = [...words].filter(t => t.split(/\s+/).length > 9);
  check('every guide line is 9 words or fewer', long.length === 0, long.join(' / ') || words.size + ' lines');
  check('every guide target is a known kind of control', [...wants].every(w => ['key', 'num', 'lib', 'act', 'call', 'speed'].includes(w)), [...wants].join(', '));
  const known = new Set(['speed', 'libclose'].concat(DIRECT.map(a => 'act:' + a), ...Object.values(SPOTS).map(x => x.acts.map(a => 'act:' + a)), CALLS.map(c => 'call:' + c.id), libs.map(l => 'lib:' + l),
    ['power', 'pri', 'sec', 'rate', 'vtbi', 'dose', 'lock', 'silence', 'clear', 'enter', 'start', 'pause', 'dot', 'd0', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7', 'd8', 'd9'].map(k => 'key:' + k), ['w', 'amt', 'vol', 'dose'].map(f => 'fld:' + f)));
  check('every control the guide lights exists on the page', [...controls].every(c => known.has(c)), [...controls].filter(c => !known.has(c)).join(', ') || controls.size + ' controls');
  check('there are 8 scenarios with short titles and lines', SCENARIOS.length === 8 && SCENARIOS.every(sc => sc.line.split(' ').length <= 9 && sc.task.split(' ').length <= 10 && sc.name.length <= 24));
  check('call reasons and bedside actions have unique ids', new Set(CALLS.map(c => c.id)).size === CALLS.length && new Set(DIRECT.concat(...Object.values(SPOTS).map(x => x.acts))).size === DIRECT.length + Object.values(SPOTS).reduce((a, x) => a + x.acts.length, 0));

  console.log('Scenarios: hand-written ideal runs (not using the guide)');
  s = new PumpSim('first', { seed: 5, variant: 'ns8' });
  for (const a of ['order', 'label', 'band', 'spike', 'squeeze', 'prime', 'door', 'load', 'door', 'connect']) { s.act(a); s.run(2); }
  s.key('power'); s.key('pri'); s.pick('ns'); enter(s, 'rate', 125); enter(s, 'vtbi', 1000); s.act('roller'); s.act('slide'); s.key('start'); s.run(5); s.act('drip'); s.run(3); s.act('finish');
  r = s.score(); check('first infusion: checks, prime, load, 125 and 1000, clamps, START, look', r.pct === 100 && r.pass, r.pct + '% ' + lost(r));
  s = new PumpSim('first', { seed: 5, variant: 'lr12' });
  for (const a of ['order', 'label', 'band', 'spike', 'squeeze', 'prime', 'door', 'load', 'door', 'connect']) s.act(a);
  s.key('power'); s.key('pri'); s.pick('lr'); enter(s, 'rate', 83); enter(s, 'vtbi', 950); s.act('roller'); s.act('slide'); s.key('start'); s.run(5); s.act('drip'); s.act('finish');
  r = s.score(); check('1000 mL over 12 hours keyed as 83, VTBI a little under the bag: full marks', r.pct === 100, r.pct + '% ' + lost(r));
  s = new PumpSim('occl', { seed: 5, variant: 'kink' }); s.run(30); s.key('pause'); s.act('site'); s.act('trace'); s.act('unkink'); s.key('start'); s.run(10); s.act('drip'); s.act('finish');
  r = s.score(); check('kinked line: pause, site, trace, straighten, restart', r.pct === 100, r.pct + '% ' + lost(r));
  s = new PumpSim('occl', { seed: 5, variant: 'position' }); s.run(30); s.key('silence'); s.run(5); s.key('pause'); s.act('site'); s.act('arm'); s.key('start'); s.run(10); s.act('drip'); s.act('finish');
  r = s.score(); check('positional IV: silence then pause, site, straighten the arm, restart', r.pct === 100, r.pct + '% ' + lost(r));
  s = new PumpSim('air', { seed: 5 }); s.run(30); s.key('pause'); s.act('slide'); s.act('aspirate'); s.act('squeeze'); s.act('slide'); s.key('start'); s.run(10); s.act('drip'); s.act('finish');
  r = s.score(); check('air in line: pause, clamp, draw out, refill chamber, unclamp, restart', r.pct === 100, r.pct + '% ' + lost(r));
  s = new PumpSim('titrate', { seed: 5, variant: 'insulin' }); s.act('order'); s.act('label'); s.act('band'); s.key('lock'); enter(s, 'rate', '6.5'); s.act('verify'); s.key('start'); s.key('lock'); s.run(5); s.act('finish');
  r = s.score(); check('insulin to 6.5 units/hr: checks, unlock, 6.5, second nurse, START, lock', r.pct === 100, r.pct + '% ' + lost(r));
  s = new PumpSim('bag', { seed: 5, variant: 'stop' }); s.run(40); s.key('pause'); s.act('order'); s.act('roller'); s.act('slide'); s.act('connect'); s.act('flush'); s.act('finish');
  r = s.score(); check('one bag only: pause, read the order, clamp, disconnect, flush', r.pct === 100, r.pct + '% ' + lost(r));

  console.log('Critical misses and consequences');
  s = follow(new PumpSim('first', { seed: 1, variant: 'ns8' }), { until: (x, h, n) => n === 'key:rate' }); enter(s, 'rate', '12.5'); follow(s, { until: (x, h, n) => h.want === 'num' && h.field === 'rate' });
  // the guide would now correct it; a learner who does not look carries on
  enter(s, 'vtbi', 1000); s.act('roller'); s.act('slide'); s.key('start'); s.run(5); s.act('drip'); s.act('finish');
  r = s.score(); check('first infusion at a tenth of the rate: critical, F', !r.pass && r.letter === 'F' && critOf(r, /Rate 125/), r.pct + '% ' + lost(r));
  s = follow(new PumpSim('first', { seed: 1, variant: 'ns8' }), { until: (x, h, n) => n === 'key:rate' }); enter(s, 'rate', '999'); s.key('enter'); enter(s, 'vtbi', 1000); s.act('roller'); s.act('slide'); s.key('start'); s.run(5); s.act('drip'); s.act('finish');
  r = s.score(); check('first infusion at 999 mL/hr through an overridden warning: critical, F', !r.pass && r.letter === 'F' && s.rec.override === 1, r.pct + '%');
  s = follow(new PumpSim('first', { seed: 1, variant: 'ns8' }), { skip: n => /^act:(order|label|band)$/.test(n), giveUp: 200 });
  check('a learner who refuses the checks gets nowhere with the guide, which never skips them', !s.over && s.hint().want === 'act:order');
  s = new PumpSim('first', { seed: 1, variant: 'ns8' }); for (const a of ['spike', 'squeeze', 'prime', 'door', 'load', 'door', 'connect']) s.act(a);
  s.key('power'); s.key('pri'); s.pick('ns'); enter(s, 'rate', 125); enter(s, 'vtbi', 1000); s.act('roller'); s.act('slide'); s.key('start'); s.run(5); s.act('finish');
  r = s.score(); check('everything right but no checks and no look at the chamber: 70%, and the unchecked wristband is critical', r.pct === 70 && !r.pass && r.letter === 'F' && critOf(r, /wristband/), r.pct + '% ' + r.letter);
  s = follow(pig('cefazolin'), { skip: n => n === 'act:clamp2', giveUp: 60 }); s.key('start'); s.run(5); s.act('drip2'); s.run(31 * 60); s.act('drip'); s.act('finish');
  r = s.score(); check('piggyback clamp never opened: the dose was missed, critical', !r.pass && r.letter === 'F' && critOf(r, /whole dose ran in/) && s.sec.bag.ml === 100, r.pct + '% ' + lost(r));
  s = pig('piptazo'); for (const a of ['order', 'label2', 'band', 'hang2']) s.act(a); setSec(s, 100, 50); s.act('clamp2'); s.key('start'); s.run(5); s.act('drip2'); s.run(31 * 60); s.act('finish');
  r = s.score(); check('piggyback not hung higher: nothing ran from it, critical', !r.pass && critOf(r, /clamp opened|dose ran/) && r.items.find(i => /higher/.test(i.label)).got === 0, r.pct + '%');
  s = pig('cefazolin'); for (const a of ['order', 'label2', 'band', 'hang2', 'lower']) s.act(a); setSec(s, 20, 100); s.act('clamp2'); s.key('start'); s.act('drip2'); s.run(60 * 60); s.act('finish');
  r = s.score(); check('piggyback keyed at 20 instead of 200: wrong rate is critical', !r.pass && critOf(r, /Secondary rate/), r.pct + '% ' + lost(r));
  s = follow(new PumpSim('piggy', { variant: 'kcl', seed: 1 }), { skip: n => n === 'act:verify', giveUp: 60 }); s.act('clamp2'); s.key('start'); s.act('drip2'); s.run(61 * 60); s.act('drip'); s.act('finish');
  r = s.score(); check('potassium rider with no second nurse: that line alone is lost, and it is critical', r.pct === 90 && !r.pass && r.letter === 'F' && critOf(r, /double check/) && r.items.filter(i => i.got < i.pts).length === 1, r.pct + '% ' + lost(r));
  s = new PumpSim('dose', { variant: 'mismatch', seed: 1 }); const want = s.truth.pri.dose;
  s.act('order'); s.act('label'); s.act('band'); s.act('connect'); s.key('pri'); s.pick('norepi'); s.key('dose'); for (const f of ['w', 'amt', 'vol', 'dose']) { type(s, fmt(want[f])); s.key('enter'); } type(s, '250'); s.key('enter'); s.act('roller'); s.act('slide'); s.key('start'); s.run(5);
  r = s.score(); check('mismatched bag started anyway: critical at once', !r.pass && r.letter === 'F' && critOf(r, /matches the order/) && critOf(r, /against the checks/), lost(r));
  s.run(30); check('and the case is stopped', s.over && s.over.reason === 'wrong', s.over && s.over.reason);
  s = follow(new PumpSim('dose', { variant: 'mismatch', seed: 1 })); r = s.score();
  check('mismatch caught: pharmacy replaces the bag and the label is checked again', s.rec.pharmT != null && s.pri.bag.ok && s.chk.label >= s.rec.pharmT && r.pct === 100);
  s = follow(new PumpSim('dose', { variant: 'norepi', seed: 3 }), { until: (x, h) => h.want === 'num' && h.field === 'dose' }); enter(s, 'dose', '0.5');
  check('norepinephrine dose keyed tenfold: the pump warns', s.pump.pend && s.pump.pend.kind === 'soft' && /Clear/.test(s.hint().t));
  s.key('enter'); enter(s, 'vtbi', 250); const vv = s.act('verify'); s.act('roller'); s.act('slide'); s.key('start'); s.run(5);
  r = s.score(); check('overridden and started at ten times the dose: critical', !r.pass && critOf(r, /overdose/) && critOf(r, /Dose 0.05/) && /dose on the pump is 0.5/.test(vv.text), vv.text);
  s.run(30); check('and the case is stopped as an overdose', s.over && s.over.reason === 'overdose');
  s = follow(new PumpSim('dose', { variant: 'heparin', seed: 2 }), { skip: n => n === 'act:verify', giveUp: 80 }); s.act('roller'); s.act('slide'); s.key('start'); s.key('lock'); s.run(5); s.act('finish');
  r = s.score(); check('heparin right but no independent double check: 85%, critical, F', r.pct === 85 && !r.pass && r.letter === 'F' && critOf(r, /double check/), r.pct + '% ' + lost(r));
  for (const v of ['kink', 'clamp', 'position']) {
    s = new PumpSim('occl', { seed: 1, variant: v }); s.run(40); s.key('silence'); s.key('start'); s.run(10); s.key('silence'); s.key('start'); s.run(10);
    r = follow(s).score(); check(`${v}: silence-and-restart twice, then the guide: restarts are marked down`, s.rec.badRestart === 2 && r.items[1].got === 0 && r.pct === 85, r.pct + '% ' + lost(r));
  }
  s = new PumpSim('occl', { seed: 1, variant: 'infil' }); s.run(40); s.key('pause'); s.act('flush'); r = follow(s).score();
  check('infiltrated site flushed: critical even if the rest is done', !r.pass && r.letter === 'F' && critOf(r, /bad site/), r.pct + '% ' + lost(r));
  s = new PumpSim('occl', { seed: 1, variant: 'infil' }); s.run(40); s.key('start'); s.run(10); s.key('start'); s.run(10); r = follow(s).score();
  check('infiltrated site restarted: critical', !r.pass && critOf(r, /Catheter removed/), r.pct + '% ' + lost(r));
  s = new PumpSim('occl', { seed: 1, variant: 'infil' }); s.run(60); const slow = follow(s).score();
  check('alarm left for a minute: the response marks are gone', slow.items[0].got < 15 && slow.pct < 100, 'answered in ' + Math.round(s.rec.alarms[0].resp) + ' s, ' + slow.pct + '%');
  s = new PumpSim('air', { seed: 1 }); s.run(30); s.key('start'); s.run(5); s.key('pause'); s.act('aspirate'); r = follow(s).score();
  check('air: restarted with air in, then drawn out with the patient clamp open', s.rec.badRestart === 1 && s.rec.aspOpen && r.items[1].got === 0 && r.items[2].got === 0 && r.pct === 70 && !r.pass, r.pct + '% ' + lost(r));
  s = new PumpSim('bag', { seed: 1, variant: 'stop' }); s.run(60); s.act('order'); s.act('finish'); r = s.score();
  check('one bag only, left on KVO: critical', !r.pass && critOf(r, /stopped/), r.pct + '%');
  s = new PumpSim('bag', { seed: 1, variant: 'stop' }); s.run(40); s.key('vtbi'); type(s, '500'); s.key('enter'); s.key('start'); s.run(10); r = follow(s).score();
  check('one bag only, VTBI reset and restarted: more than the order, critical', !r.pass && critOf(r, /beyond the order/), r.pct + '% ' + lost(r));
  s = new PumpSim('bag', { seed: 1, variant: 'nextbag' }); s.run(40); s.act('swap'); r = follow(s).score();
  check('next bag changed with the pump on KVO and the clamp open: part marks', r.items[2].got === 12 && r.pct < 100 && r.pass, r.pct + '% ' + lost(r));
  s = new PumpSim('bag', { seed: 1, variant: 'upstream' }); s.run(40); s.key('silence'); s.key('start'); s.run(8); r = follow(s).score();
  check('upstream: silence-and-restart is marked down', s.rec.badRestart === 1 && r.items[1].got === 0 && r.pct === 85, r.pct + '%');
  for (const v of ['heparin', 'insulin']) {
    s = new PumpSim('titrate', { seed: 1, variant: v }); const ten = fmt(s.truth.pri.rate * 10);
    s.act('order'); s.act('label'); s.act('band'); s.key('lock'); enter(s, 'rate', ten);
    check(`${v}: ${ten} mL/hr for ${fmt(s.truth.pri.rate)} brings up the limit warning`, s.pump.pend && s.pump.pend.kind === 'soft' && s.flow.pt === s.pump.prog.pri.rate);
    s.key('enter'); s.key('start'); s.run(5); r = s.score();
    check(`${v}: warning overridden and the tenfold rate started: critical`, !r.pass && r.letter === 'F' && critOf(r, /New rate/) && critOf(r, /overdose/) && r.items[2].got === 0 && s.flow.pt === +ten, lost(r));
    s.run(30); check(`${v}: and the case is stopped as an overdose`, s.over && s.over.reason === 'overdose');
    s = new PumpSim('titrate', { seed: 1, variant: v }); s.act('order'); s.act('label'); s.act('band'); s.key('lock'); enter(s, 'rate', ten); s.key('clear'); r = follow(s).score();
    check(`${v}: warning read and cleared, then keyed right: full marks`, r.pct === 100 && s.rec.soft === 1 && s.rec.override === 0, r.pct + '%');
  }
  s = new PumpSim('titrate', { seed: 1, variant: 'heparin' }); s.run(8 * 60 + 5); check('rate never changed: critical on the rate line', critOf(s.score(), /New rate/));
  s = new PumpSim('stop', { seed: 1, variant: 'wrongpt' }); s.act('connect'); s.act('roller'); s.act('slide'); s.key('start'); s.run(5); r = s.score();
  check('wrong patient started: critical', !r.pass && r.letter === 'F' && critOf(r, /not started/) && critOf(r, /against the checks/)); s.run(30); check('and the case is stopped', s.over && s.over.reason === 'wrong');
  s = new PumpSim('stop', { seed: 1, variant: 'wrongpt' }); s.act('order'); s.act('label'); s.act('band'); s.act('finish'); r = s.score();
  check('wrong patient spotted and not started, but never reported: 70%, not a pass', r.pct === 70 && !r.pass, r.pct + '%');
  s = new PumpSim('stop', { seed: 1, variant: 'allergy' }); s.act('hang2'); s.act('lower'); s.key('sec'); s.pick('piptazo'); enter(s, 'rate', 100); enter(s, 'vtbi', 50); s.act('clamp2'); s.key('start'); s.run(5); r = s.score();
  check('penicillin-class drug run into a penicillin allergy: critical', !r.pass && critOf(r, /not given/) && critOf(r, /against the checks/)); s.run(30); check('and the case is stopped', s.over && s.over.reason === 'wrong');
  check('calls that do not fit get a plain answer and change nothing', (() => { const x = new PumpSim('first', { seed: 1 }); return CALLS.every(c => x.act('call', c.id).ok) && x.rec.reported == null && x.rec.pharmT == null; })());
  s = new PumpSim('stop', { seed: 1, variant: 'infil' }); s.run(8 * 60 + 5); r = s.score();
  check('infiltration with no alarm, left running: critical, and fluid went into the tissue', !r.pass && critOf(r, /stopped/) && s.tot.tissue > 5 && s.rec.alarms.length === 0, f2(s.tot.tissue) + ' mL');
  s = new PumpSim('stop', { seed: 1, variant: 'infil' }); s.run(20); s.act('site'); s.key('pause'); s.act('flush'); r = follow(s).score();
  check('infiltration flushed: critical', !r.pass && critOf(r, /bad site/));
  s = new PumpSim('first', { seed: 1 }); s.site.state = 'ok'; s.act('removeIV'); r = follow(s).score();
  check('a good IV pulled: the guide re-sites and carries on, 10 marks gone', s.rec.pulled && s.over.reason === 'done' && r.pct === 91 && r.pass, r.pct + '%');

  console.log('Review findings 1 to 25');
  // Each of these was a reviewer finding against the first build. A check that throws counts as a failure.
  const fnd = (name, fn) => { let out; try { out = fn(); } catch (e) { out = [false, 'threw: ' + e.message]; } if (!Array.isArray(out)) out = [out]; check(name, !!out[0], out[1]); };
  const fs = require('fs'), path = require('path'), src = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const JS = src('pumplab.js'), CSS = src('pumplab.css'), HTML = src('pumplab.html');
  const pctOf = x => { const q = x.score(); return `${q.pct}% ${q.letter}` + (lost(q) ? ' ' + lost(q) : ''); };
  const it = (q, re) => q.items.find(i => re.test(i.label));
  const call = (x, id) => x.act('call', id);
  const hl = x => (x.hint() || {}).t;

  fnd('finding 1: stop, remove, raise, report, new IV, restart after an infiltration is a full pass (stop:infil)', () => {
    const x = new PumpSim('stop', { seed: 1, variant: 'infil' }); x.run(20); x.act('site'); x.key('pause'); x.act('removeIV'); x.act('elevate'); call(x, 'infil'); x.act('resite'); x.act('connect'); x.act('slide'); x.key('start'); x.run(5); const flowing = x.running('pri') && x.flow.pt > 0 && x.site.state === 'ok'; x.act('finish');
    const q = x.score(); return [flowing && q.pct === 100 && q.pass && it(q, /Infusion stopped/).got === 30 && it(q, /site assessed/).got === 20, pctOf(x)];
  });
  fnd('finding 1: the same on an occlusion that turns out to be an infiltration (occl:infil), and the site check survives the new IV', () => {
    const x = new PumpSim('occl', { seed: 1, variant: 'infil' }); x.run(40); x.key('pause'); x.act('site'); x.act('removeIV'); x.act('elevate'); call(x, 'infil'); x.act('resite'); const after = hl(x);
    x.act('connect'); x.act('slide'); x.key('start'); x.run(5); const flowing = x.running('pri') && x.flow.pt > 0; x.act('finish'); const q = x.score();
    return [flowing && q.pct === 100 && q.pass && x.chk.site >= x.ev.t && !/Finish/.test(after), pctOf(x) + ' / after the new IV the guide says: ' + after];
  });
  fnd('finding 1: after the new IV the guide carries on to a restart, and stopping there is also a pass', () => {
    const x = new PumpSim('stop', { seed: 2, variant: 'infil' }); x.run(20); x.act('site'); x.key('pause'); x.act('removeIV'); x.act('elevate'); call(x, 'infil'); const stopHere = x.score().pass && /Finish/.test(hl(x));
    x.act('resite'); const q = follow(x).score(); return [stopHere && q.pct === 100 && x.running('pri'), pctOf(x)];
  });

  for (const [id, v] of [['dose', 'norepi'], ['dose', 'heparin'], ['titrate', 'heparin'], ['titrate', 'insulin'], ['piggy', 'kcl']]) fnd(`finding 2: ${id}:${v} started with no second nurse is a critical miss, never a pass`, () => {
    const x = follow(new PumpSim(id, { seed: 2, variant: v }), { skip: n => n === 'act:verify', giveUp: 90 });
    if (id === 'piggy') { x.act('clamp2'); x.key('start'); x.act('drip2'); x.run(61 * 60); x.act('drip'); } else { if (id === 'dose') { x.act('roller'); x.act('slide'); } x.key('start'); x.run(5); }
    x.act('finish'); const q = x.score(), dc = it(q, /double check/);
    return [!q.pass && q.letter === 'F' && dc.crit && dc.got === 0 && q.items.filter(i => i.got < i.pts).length === 1, pctOf(x)];
  });
  fnd('finding 2: once a high-alert drip is running unchecked the guide does not offer a clean Finish', () => {
    const x = follow(new PumpSim('dose', { seed: 2, variant: 'heparin' }), { skip: n => n === 'act:verify', giveUp: 90 }); x.act('roller'); x.act('slide'); x.key('start'); x.run(5);
    let h = x.hint(), g = 0; while (h && !h.fin && g++ < 40) { applyHint(x, h); x.run(1); h = x.hint(); }
    return [h && h.fin && h.lost && h.t === 'Points are already lost. Finish and review.' && !x.wouldPass(), h && h.t];
  });

  const firstAt = (wrong, secs, ovr) => { const x = follow(new PumpSim('first', { seed: 1, variant: 'ns8' }), { until: (y, h, n) => n === 'key:rate' }); enter(x, 'rate', wrong); if (ovr) x.key('enter'); enter(x, 'vtbi', 1000); x.act('roller'); x.act('slide'); x.key('start'); x.run(secs); enter(x, 'rate', 125); x.key('start'); x.run(5); x.act('drip'); x.act('finish'); return x; };
  fnd('finding 3: saline at 120 for 10 seconds, caught and corrected, is a small deduction and a pass', () => { const x = firstAt(120, 10), q = x.score(), ri = it(q, /^Rate/); return [q.pass && q.pct >= 90 && ri.got >= 20 && ri.got < 25 && x.rec.wrong.pri.t >= 9, pctOf(x)]; });
  fnd('finding 3: saline at 999 through an overridden warning for 5 minutes is critical', () => { const x = firstAt(999, 300, true), q = x.score(); return [!q.pass && q.letter === 'F' && critOf(q, /^Rate/) && x.rec.wrong.pri.ml > 50, pctOf(x)]; });
  fnd('finding 3: the brief slip scores above the long overdose (it used to be the same 87% F)', () => firstAt(120, 10).score().pct > firstAt(999, 300, true).score().pct);
  fnd('finding 3: insulin at 18.8 mL/hr for 5 minutes, then corrected and checked, is critical', () => {
    const x = new PumpSim('titrate', { seed: 1, variant: 'insulin' }); x.act('order'); x.act('label'); x.act('band'); x.key('lock'); enter(x, 'rate', '18.8'); x.key('start'); x.run(300); enter(x, 'rate', '6.5'); x.act('verify'); x.key('start'); x.run(5); x.act('finish');
    const q = x.score(); return [!q.pass && q.letter === 'F' && critOf(q, /New rate/) && it(q, /New rate/).got === 0, pctOf(x)];
  });
  fnd('finding 3: norepinephrine at 1.45 times the dose for 4 minutes, then corrected, is critical', () => {
    const x = follow(new PumpSim('dose', { seed: 3, variant: 'norepi' }), { until: (y, h) => h.want === 'num' && h.field === 'dose' }); enter(x, 'dose', '0.0725'); const pend = !!x.pump.pend; if (pend) x.key('enter');
    enter(x, 'vtbi', 250); x.act('roller'); x.act('slide'); x.key('start'); x.run(240); follow(x); const q = x.score();
    return [!q.pass && q.letter === 'F' && critOf(q, /^Dose/) && x.rec.wrong.pri.t >= 230, pctOf(x) + (pend ? ' (limit overridden)' : '')];
  });
  fnd('finding 3: a high-alert rate that ran wrong for 3 seconds and was corrected costs half the item, not the case', () => {
    const x = new PumpSim('titrate', { seed: 1, variant: 'insulin' }); x.act('order'); x.act('label'); x.act('band'); x.key('lock'); enter(x, 'rate', '7.5'); x.act('verify'); x.key('start'); x.run(3); enter(x, 'rate', '6.5'); x.act('verify'); x.key('start'); x.run(5); x.act('finish');
    const q = x.score(), ri = it(q, /New rate/); return [ri.got === 15 && !critOf(q, /New rate/), pctOf(x)];
  });

  fnd('finding 4: a piggyback started with its clamp shut: the top-up volume holds steady and no more primary runs at the piggyback rate', () => {
    const x = pig('cefazolin'); for (const a of ['order', 'label2', 'band', 'hang2', 'lower']) x.act(a); setSec(x, 200, 100); x.key('start'); x.run(600);
    const drawn = x.rec.secFromPri; let g = 0, keyed = null, flip = '', top = null;
    while (!x.over && g++ < 4000) {
      const h = x.hint(); if (h.want === 'num' && h.chan === 'sec' && h.field === 'vtbi') { if (keyed != null && h.val !== keyed) flip = `${keyed} then ${h.val}`; keyed = h.val; top = +h.val; }
      const did = applyHint(x, h); x.run(did ? 1 : h.want === 'speed' ? 30 : 2);
    }
    const q = x.score(), dose = it(q, /whole dose/);
    return [drawn > 30 && !flip && top > 25 && top < 40 && x.sec.bag.ml < 1 && x.rec.secFromPri - drawn < 1 && dose.got === 12 && q.pct < 100 && /primary fluid ran at the piggyback rate/.test(dose.note), `${Math.round(drawn)} mL of primary at 200 before the guide; top-up VTBI ${top}${flip ? ' FLIPPED ' + flip : ''}; ${pctOf(x)}`];
  });
  fnd('finding 5: piperacillin-tazobactam is piggybacked into sodium chloride, not lactated Ringer\'s', () => [RX.orders.piggy.piptazo.pri.lib === 'ns' && /Sodium chloride/.test(pig('piptazo').order.lines.join(' ')), RX.orders.piggy.piptazo.pri.lib]);

  fnd('finding 6: air cleared by clamping, disconnecting and priming through is a full pass', () => {
    const x = new PumpSim('air', { seed: 5 }); x.run(30); x.key('pause'); x.act('slide'); x.act('connect'); x.act('squeeze'); x.act('prime'); x.act('connect'); x.act('roller'); x.act('slide'); x.key('start'); x.run(10); x.act('drip'); x.act('finish');
    const q = x.score(); return [q.pct === 100 && q.pass && x.rec.airHow === 'prime' && it(q, /Air removed/).got === 25 && it(q, /kept safe from the air/).got === 15, pctOf(x)];
  });
  fnd('finding 6: START into a clamp left shut after the re-prime is not written up as a restart with air in the line', () => {
    const x = new PumpSim('air', { seed: 5 }); x.run(30); x.key('pause'); x.act('slide'); x.act('connect'); x.act('squeeze'); x.act('prime'); x.act('connect'); x.act('slide'); x.key('start'); x.run(8);
    const q = follow(x).score(); return [x.rec.badRestart === 1 && x.rec.badAir === 0 && it(q, /No restart with air/).got === 15 && q.pass, pctOf(x)];
  });
  fnd('finding 6: the guide never says Finish on the air case while the score sheet would fail', () => {
    const x = new PumpSim('air', { seed: 5 }); x.run(30); x.key('start'); x.run(3); x.key('pause'); x.act('aspirate'); x.act('squeeze'); x.key('start'); x.run(10); x.act('drip');
    const h = x.hint(); return [!(h.fin && !h.lost && !x.wouldPass()), h.t + ' / ' + pctOf(x)];
  });

  fnd('finding 7: a test attempt ignores the variant and seed in the address; practice and scripted runs may pin them', () => {
    const ex = E.casePolicy({ mode: 'exam', scripted: false, v: 'kink', seed: 3 }), gd = E.casePolicy({ mode: 'guided', scripted: false, v: 'kink', seed: 3 }), sc = E.casePolicy({ mode: 'exam', scripted: true, v: 'kink', seed: 3 });
    return [ex.variant === undefined && ex.seed == null && ex.track && ex.save && gd.variant === 'kink' && gd.seed === 3 && gd.track && gd.save && sc.variant === 'kink' && sc.seed === 3 && !sc.track && !sc.save, JSON.stringify([ex, gd, sc])];
  });
  fnd('finding 7: the page builds every case through that policy', () => [/const pol = casePolicy\(\{ mode: S\.mode, scripted: S\.fromScript, v: opts\.variant \|\| DEEP\.v, seed:/.test(JS) && /new PumpSim\(id, \{ seed: pol\.seed != null \? pol\.seed : Math\.floor\(Math\.random\(\)/.test(JS) && /variant: pol\.variant/.test(JS) && !/new PumpSim\([^)]*DEEP\./.test(JS) && /begin\(Q\.get\('s'\), S\.mode, \{ fromScript: SCRIPTED \}\)/.test(JS)]);
  fnd('finding 7: usage events are only pump_open, pump_start and pump_finish, each behind the policy, and saving is too', () => {
    const lines = JS.split('\n').filter(l => /PF\.track\(/.test(l)), names = (JS.match(/PF\.track\('([a-z_]+)'/g) || []).map(m => m.slice(10, -1)).sort();
    const gated = lines.every(l => /if \((pol|casePolicy\([^)]*\))\.track\) PF\.track\(/.test(l));
    const save = JS.indexOf('PF.saveAttempt('), gate = JS.lastIndexOf('if (!pol.save) return;', save);
    return [names.join() === 'pump_finish,pump_open,pump_start' && lines.length === 3 && gated && save > 0 && gate > 0 && gate < save && (JS.match(/PF\.saveAttempt\(/g) || []).length === 1, names.join() + ' / gated ' + gated];
  });
  fnd('finding 7: forty unpinned test cases of one scenario do not all come out the same', () => { const seen = new Set(); for (let i = 0; i < 40; i++) { const pol = E.casePolicy({ mode: 'exam', scripted: false, v: 'kink', seed: 3 }); seen.add(new PumpSim('occl', { seed: pol.seed != null ? pol.seed : 1000 + i * 7919, variant: pol.variant, mode: 'exam' }).variant); } return [seen.size === 4, [...seen].join(', ')]; });

  const exam = (id, v, seed) => new PumpSim(id, { seed: seed || 1, variant: v, mode: 'exam' });
  fnd('finding 8: in a test the second nurse gives no number and no conclusion for a wrong rate', () => {
    const mk = mode => { const x = new PumpSim('first', { seed: 1, variant: 'lr12', mode }); for (const a of ['spike', 'squeeze', 'prime', 'door', 'load', 'door', 'connect']) x.act(a); x.key('power'); x.key('pri'); x.pick('lr'); enter(x, 'rate', 50); enter(x, 'vtbi', 1000); return x.act('verify').text; };
    const t = mk('exam'), g = mk('guided'); return [!/\d/.test(t) && /check it all again/i.test(t) && /83\.3 mL\/hr.*50/.test(g), t + ' / practice: ' + g];
  });
  fnd('finding 8: nor for the wrong patient, the wrong bag or a wrong weight', () => {
    const same = 'Second nurse: I do not get the same. Check it all again.', keyDose = (y, w) => { y.act('connect'); y.key('pri'); y.pick(y.truth.pri.lib); y.key('dose'); for (const f of ['w', 'amt', 'vol', 'dose']) { type(y, fmt(w[f])); y.key('enter'); } };
    const a = exam('stop', 'wrongpt').act('verify').text;
    const m = exam('dose', 'mismatch'); keyDose(m, m.truth.pri.dose); const b = m.act('verify').text;
    const h = exam('dose', 'heparin'); keyDose(h, Object.assign({}, h.truth.pri.dose, { w: h.kg + 10 })); const c = h.act('verify').text;
    const hp = new PumpSim('dose', { seed: 1, variant: 'heparin' }); keyDose(hp, Object.assign({}, hp.truth.pri.dose, { w: hp.kg + 10 })); const cp = hp.act('verify').text;
    return [a === same && b === same && c === same && /weight on the pump is/.test(cp) && h.rec.verFail === 1 && hp.rec.verFail === 1, [a, b, c].join(' / ') + ' / practice: ' + cp];
  });
  fnd('finding 8: in a test a call that does not fit tells you nothing', () => {
    const x = exam('stop', 'wrongpt'), out = ['pharm', 'allergy', 'infil'].map(id => call(x, id).text);
    return [out.every(t => /noted\. Nothing to change at this end\.$/.test(t) && !/match|right patient|no allergy|sounds fine/.test(t)) && x.rec.wrongCalls === 3 && x.rec.reported == null, out.join(' / ')];
  });
  fnd('finding 8: wrong patient solved by asking everyone in a test is no longer 100%: guesses cost 5, then 10 each', () => {
    const x = exam('stop', 'wrongpt'); x.act('verify'); for (const c of CALLS) call(x, c.id); x.act('order'); x.act('label'); x.act('band'); x.act('finish');
    const q = x.score(), v = it(q, /second nurse checked/), c = it(q, /Right person called/);
    const one = exam('stop', 'wrongpt'); call(one, 'pharm'); one.act('order'); one.act('label'); one.act('band'); call(one, 'wrongpt'); one.act('finish'); const q1 = one.score();
    return [q.pct < 80 && !q.pass && v.pts === 5 && v.got === 0 && c.pts === 25 && c.got === 0 && q1.pct === 95 && q1.pass && it(q1, /Right person called/).pts === 5, `${q.pct}% after one failed check and three wrong calls; ${q1.pct}% after one wrong call`];
  });
  fnd('finding 8: in practice the same calls and checks still explain themselves and cost nothing', () => { const x = new PumpSim('stop', { seed: 1, variant: 'wrongpt' }); const t = x.act('verify').text, c = call(x, 'pharm').text; x.act('order'); x.act('label'); x.act('band'); call(x, 'wrongpt'); x.act('finish'); return [/wristband is not the patient/.test(t) && /label matches/.test(c) && x.score().pct === 100, t]; });

  fnd('finding 9: potassium chloride programmed as plain saline is a critical miss', () => {
    const x = new PumpSim('piggy', { seed: 1, variant: 'kcl' }); for (const a of ['order', 'label2', 'band', 'hang2', 'lower']) x.act(a); x.key('sec'); x.pick('ns'); enter(x, 'rate', 100); enter(x, 'vtbi', 100); x.act('verify'); x.act('clamp2'); x.key('start'); x.act('drip2'); x.run(61 * 60); x.act('drip'); const h = x.hint(); x.act('finish');
    const q = x.score(), d = it(q, /Right drug/); return [!q.pass && q.letter === 'F' && d.crit && d.got === 0 && /Sodium chloride/.test(d.note) && h.lost, pctOf(x) + ' / guide: ' + h.t];
  });
  fnd('finding 9: an antibiotic programmed as saline loses the right-drug line, and the right entry keeps it', () => {
    const run = lib => { const x = pig('cefazolin'); for (const a of ['order', 'label2', 'band', 'hang2', 'lower']) x.act(a); x.key('sec'); x.pick(lib); enter(x, 'rate', 200); enter(x, 'vtbi', 100); x.act('clamp2'); x.key('start'); x.act('drip2'); x.run(31 * 60); x.act('drip'); x.act('finish'); return x.score(); };
    const bad = run('ns'), good = run('cefazolin'); return [bad.pct === 95 && it(bad, /Right drug/).got === 0 && good.pct === 100, `${bad.pct}% as saline, ${good.pct}% as cefazolin`];
  });

  fnd('finding 10: everything right with no order, label or wristband check: the unchecked wristband is critical', () => {
    const x = new PumpSim('first', { seed: 1, variant: 'ns8' }); for (const a of ['spike', 'squeeze', 'prime', 'door', 'load', 'door', 'connect']) x.act(a);
    x.key('power'); x.key('pri'); x.pick('ns'); enter(x, 'rate', 125); enter(x, 'vtbi', 1000); x.act('roller'); x.act('slide'); x.key('start'); x.run(5); x.act('drip'); x.act('finish');
    const q = x.score(), c = q.items[0]; return [q.pct === 80 && !q.pass && q.letter === 'F' && c.crit && c.got === 0 && /wristband unchecked/.test(c.note), pctOf(x)];
  });
  fnd('finding 10: order and label read but the wristband skipped is still critical; all three checked is full marks', () => {
    const x = new PumpSim('dose', { seed: 1, variant: 'norepi' }); x.act('order'); x.act('label'); x.act('connect'); x.key('pri'); x.pick('norepi'); x.key('dose'); const w = x.truth.pri.dose; for (const f of ['w', 'amt', 'vol', 'dose']) { type(x, fmt(w[f])); x.key('enter'); } type(x, '250'); x.key('enter'); x.act('verify'); x.act('roller'); x.act('slide'); x.key('start'); x.run(5); x.act('finish');
    const q = x.score(), c = q.items[0], all = follow(new PumpSim('dose', { seed: 1, variant: 'norepi' })).score().items[0];
    return [!q.pass && q.letter === 'F' && c.crit && c.got === 6 && c.pts === 15 && all.got === 15, pctOf(x)];
  });
  fnd('finding 10: a test learner is told once, at the start, that a tap is the check; practice is not told twice', () => [/Tap the order, a label or the wristband to check it\./.test(exam('first', 'ns8').brief()) && new PumpSim('first', { seed: 1 }).brief() === SCENARIOS[0].task && /finding\(sim\.brief\(\), true\)/.test(JS), exam('first', 'ns8').brief()]);

  fnd('finding 11: one bag only, paused 5 seconds early (about 1 mL short): that is the end of the bag, and the guide leads to 100%', () => {
    const x = new PumpSim('bag', { seed: 1, variant: 'stop' }); x.run(5); x.key('pause'); const short = x.pump.prog.pri.vtbi, h = x.hint();
    const q = follow(x).score(); return [short > 1 && h.want === 'act:order' && q.pct === 100 && q.pass && /stopped by hand/.test(q.items[0].note) && !x.rec.alarms.length, `${short.toFixed(1)} mL short; ${h.t} / ${pctOf(x)}`];
  });
  fnd('finding 11: paused with a tenth of the bag still to give, the guide says press START, not Finish', () => {
    const x = new PumpSim('bag', { seed: 1, variant: 'stop' }); Object.assign(x.pump.prog.pri, { vtbi: 50, inf: 450 }); x.pri.bag.ml = 80; x.run(5); x.key('pause'); const h = x.hint(), early = x.score();
    const q = follow(x).score(); return [h.t === 'Not finished. Press START.' && h.want === 'key:start' && !early.pass && q.pct === 100 && q.pass && x.rec.alarms.some(a => a.id === 'complete'), h.t + ' / ' + pctOf(x)];
  });
  fnd('finding 11: stopping by hand as the last of the bag goes in counts as the end of the bag', () => {
    const x = new PumpSim('bag', { seed: 1, variant: 'stop' }); while (x.pump.prog.pri.vtbi > 0.3 && x.t < 300) x.run(0.5); x.key('pause'); const left = x.pump.prog.pri.vtbi; x.act('order'); x.act('roller'); x.act('slide'); x.act('connect'); x.act('flush'); x.act('finish');
    const q = x.score(); return [left > 0 && q.pct === 100 && q.pass, `${left.toFixed(2)} mL short, ${pctOf(x)}`];
  });

  fnd('finding 12: the piggyback task line says to let it run in at 10x or 100x', () => [/Let it run in \(10x or 100x\)/.test(SCENARIOS[1].task) && SCENARIOS[1].task.split(' ').length <= 10, SCENARIOS[1].task]);
  fnd('finding 12: Finish straight after a correct piggyback start names the real problem, not a closed clamp', () => {
    const x = exam('piggy', 'cefazolin'); for (const a of ['order', 'label2', 'band', 'hang2', 'lower']) x.act(a); setSec(x, 200, 100); x.act('clamp2'); x.key('start'); x.run(5); x.act('drip2'); x.act('finish');
    const d = it(x.score(), /whole dose/); const y = follow(pig('cefazolin'), { skip: n => n === 'act:clamp2', giveUp: 60 }); y.key('start'); y.run(5); y.act('finish'); const d2 = it(y.score(), /whole dose/);
    return [d.got === 0 && /Let the whole dose run in before you finish: use 10x or 100x/.test(d.note) && !/Open its clamp/.test(d.note) && /Open its clamp/.test(d2.note), d.note];
  });

  fnd('finding 13: first infusion and weight-based drip allow 25 minutes, and the sim reports time left', () => {
    const x = new PumpSim('first', { seed: 1 }); const t0 = x.timeLeft; x.run(60);
    return [SCENARIOS.find(q => q.id === 'first').minutes === 25 && SCENARIOS.find(q => q.id === 'dose').minutes === 25 && t0 === 1500 && Math.round(x.timeLeft) === 1440 && new PumpSim('first', { seed: 1 }).run(1600).timeLeft === 0, `${t0} s, then ${Math.round(x.timeLeft)} s`];
  });
  for (const [id, v] of [['dose', 'heparin'], ['dose', 'mismatch'], ['first', 'lr12']]) fnd(`finding 13: ${id}:${v} at 30 seconds a tap still finishes inside the limit`, () => {
    const x = new PumpSim(id, { seed: 1, variant: v }); let g = 0; while (!x.over && g++ < 400) { applyHint(x, x.hint()); x.run(30); }
    const q = x.score(); return [x.over.reason === 'done' && q.pass && x.timeLeft > 60, `${q.pct}% with ${Math.round(x.timeLeft)} s left (${x.over.reason})`];
  });
  fnd('finding 13: the page shows time left and a test tap drops the clock back to 1x', () => [/sim\.timeLeft/.test(JS) && /if \(S\.mode === 'exam' && S\.speed > 1\) setSpeed\(1\);/.test(JS) && /id="clock"[^>]*aria-label="Time left"/.test(HTML) && /<small>left<\/small>/.test(HTML)]);

  fnd('finding 14: closed patient clamp: pause, open it, START, look at the drip is a pass with the cause credited', () => {
    const x = new PumpSim('occl', { seed: 1, variant: 'clamp' }); x.run(40); x.key('pause'); x.act('slide'); x.key('start'); x.run(10); x.act('drip'); x.act('finish');
    const q = x.score(); return [q.pass && q.pct === 85 && it(q, /Cause found/).got === 15 && it(q, /Cause fixed/).got === 20, pctOf(x)];
  });
  for (const v of ['kink', 'clamp', 'position']) fnd(`finding 14: ${v}: silence, assess, fix, START without pressing Pause loses nothing`, () => {
    const x = new PumpSim('occl', { seed: 1, variant: v }); x.run(30); x.key('silence'); x.act('site'); x.act('trace'); x.act(v === 'kink' ? 'unkink' : v === 'clamp' ? 'slide' : 'arm'); x.key('start'); x.run(10); x.act('drip'); x.act('finish');
    const q = x.score(); return [q.pct === 100 && x.rec.badRestart === 0 && q.items[1].got === 15, pctOf(x)];
  });
  fnd('finding 14: START pressed into the blockage is still marked down', () => { const x = new PumpSim('occl', { seed: 1, variant: 'kink' }); x.run(30); x.key('silence'); x.key('start'); x.run(10); const q = follow(x).score(); return [x.rec.badRestart === 1 && q.items[1].got === 0 && q.pct === 85, pctOf(x)]; });

  fnd('finding 15: the next bag label can be read before it is hung, the guide asks for it first, and that order is graded', () => {
    const x = new PumpSim('bag', { seed: 1, variant: 'nextbag' }), seq = []; let g = 0;
    while (!x.over && g++ < 3000) { const h = x.hint(), n = x.next(h); if (n && seq[seq.length - 1] !== n) seq.push(n); const did = applyHint(x, h); x.run(did ? 1 : 2); }
    const q = x.score(), a = seq.indexOf('act:labelNext'), b = seq.indexOf('act:swap');
    return [a >= 0 && b > a && x.rec.swapChecked && it(q, /label checked before it was hung/).got === 15 && q.pct === 100 && SPOTS.bag.acts.includes('labelNext'), seq.filter(n => /^act:/.test(n)).join(' > ')];
  });
  fnd('finding 15: a label read only after the bag is up earns part marks', () => {
    const x = new PumpSim('bag', { seed: 1, variant: 'nextbag' }); x.run(40); x.key('pause'); x.act('order'); x.act('roller'); x.act('swap'); const q = follow(x).score(), l = it(q, /label checked before/);
    return [l.got === 10 && l.pts === 15 && q.pct === 95 && q.pass, pctOf(x)];
  });

  fnd('finding 16: the infiltration notes say the rule is for a non-irritant fluid', () => {
    const notes = ['occl', 'stop'].map(id => { const x = new PumpSim(id, { seed: 1, variant: 'infil' }); x.run(40); return x.score().items.find(i => /Catheter removed/.test(i.label)).note; });
    return [notes.every(n => /non-irritant fluid like this one/.test(n)), notes.join(' / ')];
  });
  fnd('finding 16: on the central line the site sheet does not offer to take the catheter out or start a new IV', () => {
    const x = new PumpSim('dose', { seed: 1, variant: 'norepi' }), y = new PumpSim('dose', { seed: 1, variant: 'heparin' }), r1 = x.act('removeIV'), r2 = x.act('resite');
    return [x.site.central && !x.shows('removeIV') && !x.shows('resite') && x.shows('site') && y.shows('removeIV') && r1.ok === false && r2.ok === false && x.site.state === 'ok' && !x.rec.pulled && /acts\.filter\(a => sim\.shows\(a\)\)/.test(JS), r1.text];
  });

  fnd('finding 17: a VTBI of 90 to 100% of the bag is right everywhere', () => [E.vtbiOk(240, 250) && E.vtbiOk(225, 250) && E.vtbiOk(250, 250) && !E.vtbiOk(224, 250) && !E.vtbiOk(251, 250) && !E.vtbiOk(null, 250) && E.vtbiOk(900, 1000) && !E.vtbiOk(899, 1000)]);
  fnd('finding 17: norepinephrine with VTBI 240 on a 250 mL bag keeps the points and the guide moves on', () => {
    const x = follow(new PumpSim('dose', { seed: 1, variant: 'norepi' }), { until: (y, h) => h.want === 'num' && h.field === 'vtbi' }); enter(x, 'vtbi', 240); const h = x.hint();
    const q = follow(x).score(); return [!(h.want === 'num' && h.field === 'vtbi') && q.pct === 100 && x.pump.prog.pri.vtbi0 === 240, h.t + ' / ' + pctOf(x)];
  });
  fnd('finding 17: first infusion with 950 keyed for a litre: the guide does not ask for 1000', () => {
    const x = follow(new PumpSim('first', { seed: 1, variant: 'ns8' }), { until: (y, h) => h.want === 'num' && h.field === 'vtbi' }); enter(x, 'vtbi', 950); const h = x.hint();
    const q = follow(x).score(); return [!(h.want === 'num' && h.field === 'vtbi') && q.pct === 100, h.t];
  });
  fnd('finding 17: a VTBI under 90% of the bag is still asked for again and marked', () => { const x = follow(new PumpSim('first', { seed: 1, variant: 'ns8' }), { until: (y, h) => h.want === 'num' && h.field === 'vtbi' }); enter(x, 'vtbi', 500); const h = x.hint(); return [h.want === 'num' && h.field === 'vtbi' && h.val === '1000', h.t]; });

  for (const v of ['kink', 'clamp', 'position']) fnd(`finding 18: ${v}: disconnecting at the start does not dodge the occlusion`, () => {
    const x = new PumpSim('occl', { seed: 1, variant: v }); x.key('pause'); x.act('slide'); x.act('connect'); x.run(60); const dodged = x.ev.done, early = x.score();
    x.act('connect'); x.act('slide'); x.key('start'); x.run(40); const fired = x.ev.done && x.rec.alarms.some(a => a.id === 'down');
    return [!dodged && !early.pass && fired && x.ev.t > 60, `event at ${Math.round(x.ev.t)} s after reconnecting; finishing while disconnected scored ${early.pct}%`];
  });

  fnd('finding 19: after the penicillin-class drug has run, the guide does not end on "Nothing given"', () => {
    const x = new PumpSim('stop', { seed: 1, variant: 'allergy' }); x.act('hang2'); x.act('lower'); x.key('sec'); x.pick('piptazo'); enter(x, 'rate', 100); enter(x, 'vtbi', 50); x.act('clamp2'); x.key('start'); x.run(5);
    const seen = []; let g = 0; while (!x.over && g++ < 200) { const h = x.hint(); seen.push(h.t); applyHint(x, h); x.run(1); }
    return [!seen.some(t => /Nothing given/.test(t)) && seen[seen.length - 1] === 'Points are already lost. Finish and review.' && !x.score().pass, seen[seen.length - 1]];
  });
  fnd('finding 19: the same on the wrong patient, and a clean catch still ends "Nothing given. Finish."', () => {
    const x = new PumpSim('stop', { seed: 1, variant: 'wrongpt' }); x.act('connect'); x.act('roller'); x.act('slide'); x.key('start'); x.run(3);
    const seen = []; let g = 0; while (!x.over && g++ < 200) { const h = x.hint(); seen.push(h.t); applyHint(x, h); x.run(1); }
    const y = new PumpSim('stop', { seed: 1, variant: 'wrongpt' }), ok = []; g = 0; while (!y.over && g++ < 200) { const h = y.hint(); ok.push(h.t); applyHint(y, h); y.run(1); }
    return [!seen.some(t => /Nothing given/.test(t)) && ok[ok.length - 1] === 'Nothing given. Finish.' && y.score().pct === 100, seen[seen.length - 1] + ' / ' + ok[ok.length - 1]];
  });

  fnd('finding 20: catheter pulled with the pump still running is not graded as "the pump was paused"', () => {
    const x = new PumpSim('stop', { seed: 1, variant: 'infil' }); x.run(20); x.act('site'); x.act('removeIV'); x.act('elevate'); call(x, 'infil'); x.run(20); x.act('finish');
    const q = x.score(), st = it(q, /Infusion stopped/); return [x.rec.infilLive && st.got === 15 && /still running\. Pause the pump first/.test(st.note) && q.pct === 85, st.note + ' ' + pctOf(x)];
  });

  fnd('finding 21: the guide names each drug exactly as the library list does', () => {
    const picks = []; for (const [sc, v] of cases) { const x = new PumpSim(sc.id, { seed: 1, variant: v }); let g = 0; while (!x.over && g++ < 6000) { const h = x.hint(); if (h.want === 'lib') picks.push([h.t, h.id]); const did = applyHint(x, h); x.run(did ? 1 : h.want === 'speed' ? 30 : 2); } }
    const bad = picks.filter(([t, id]) => t !== `Pick ${RX.lib[id].name} in the library.`);
    return [picks.length >= 10 && bad.length === 0 && ![...words].some(t => /KCl rider|Pip-tazo|NS 0\.9%|Pick LR /.test(t)), bad.length ? bad[0][0] : [...new Set(picks.map(p => p[0]))].join(' ')];
  });
  fnd('finding 21: VTBI, scrub the hub, KVO, saline lock and back-prime each get a few words the first time', () => {
    const x = follow(new PumpSim('first', { seed: 1, variant: 'ns8' }), { until: (y, h) => h.want === 'num' && h.field === 'vtbi' }), first = x.hint().t; enter(x, 'vtbi', 500); const again = x.hint().t;
    const w = [...words], hang = pig().act('hang2').text;
    return [first === 'VTBI is the volume to give: 1000.' && again === 'VTBI 1000.' && w.includes('Scrub the hub (wipe the connector). Connect.') && w.includes('Bag is in. KVO keeps the vein open. Pause.') && w.includes('Saline lock: flush the capped catheter.') && /Back-primed: its line filled from the primary/.test(hang) && /'Scrub the hub \(wipe the connector\) and connect'/.test(src('pumplab-engine.js')), first + ' / ' + again];
  });

  fnd('finding 22: potassium chloride at 105 mL/hr for an order of 100 is a critical miss', () => {
    const x = new PumpSim('piggy', { seed: 1, variant: 'kcl' }); for (const a of ['order', 'label2', 'band', 'hang2', 'lower']) x.act(a); x.key('sec'); x.pick('kcl'); enter(x, 'rate', 105); x.key('enter'); enter(x, 'vtbi', 100); x.act('clamp2'); x.key('start'); const ran = x.pump.run === 'sec' && x.flow.pt === 105; x.act('drip2'); x.run(61 * 60); x.act('drip'); x.act('finish');
    const q = x.score(), ri = it(q, /Secondary rate/); return [ran && x.sec.bag.ml < 1 && ri.got === 0 && critOf(q, /Secondary rate/) && !q.pass && q.letter === 'F', pctOf(x)];
  });

  fnd('finding 23: a soft-limit override that the pump then rejects is not counted as an override', () => {
    const x = new PumpSim('dose', { seed: 1, variant: 'norepi' }); x.key('pri'); x.pick('norepi'); x.key('dose'); for (const val of ['300', '0.01', '9999', '0.3']) { type(x, val); x.key('enter'); }
    type(x, '0.5'); x.key('enter'); const warned = !!x.pump.pend && x.pump.pend.kind === 'soft'; x.key('enter');
    const y = new PumpSim('first', { seed: 1, variant: 'ns8' }); follow(y, { until: (z, h, n) => n === 'key:rate' }); enter(y, 'rate', 999); y.key('enter');
    return [warned && /OUT OF RANGE/.test(x.pump.msg) && x.pump.prog.pri.rate == null && x.rec.override === 0 && y.rec.override === 1 && y.pump.prog.pri.rate === 999, `rejected: "${x.pump.msg}", overrides ${x.rec.override}; accepted 999: overrides ${y.rec.override}`];
  });
  fnd('finding 23: the keypad lock is not on any score sheet, and leaving it unlocked costs nothing', () => {
    const labels = cases.flatMap(([sc, v]) => new PumpSim(sc.id, { seed: 1, variant: v }).score().items.map(i => i.label));
    const x = new PumpSim('titrate', { seed: 5, variant: 'insulin' }); x.act('order'); x.act('label'); x.act('band'); x.key('lock'); enter(x, 'rate', '6.5'); x.act('verify'); x.key('start'); x.run(5); x.act('finish');
    return [labels.length > 100 && !labels.some(l => /keypad|locked/i.test(l)) && !x.pump.lock && x.score().pct === 100, pctOf(x)];
  });

  fnd('finding 24: the saved row has no SpO2, and fits the platform contract for every case', () => {
    let bad = '';
    for (const [sc, v] of cases) for (const mode of ['guided', 'exam']) {
      const row = E.attemptRow(autoplay(sc.id, { variant: v, seed: 4 }), mode);
      if (!(row.min_spo2 === null && row.patient === 'pump:' + sc.id && (row.comp === null || (typeof row.comp === 'string' && row.comp.length <= 20)) && row.comp === (v || null) && row.mode === mode && 'ABCF'.includes(row.letter) && row.letter.length === 1 && Number.isInteger(row.pct) && Number.isInteger(row.case_seconds) && row.case_seconds <= 100000 && typeof row.passed === 'boolean' && Array.isArray(row.items))) bad = tag(sc, v);
    }
    const long = new PumpSim(BENCH, { seed: 1 }); long.t = 250000; const capped = E.attemptRow(long, 'weird');
    return [!bad && capped.case_seconds === 100000 && capped.mode === 'guided', bad];
  });
  fnd('finding 24: the page saves that row and nothing else', () => [/PF\.saveAttempt\(attemptRow\(sim, S\.mode\)\)/.test(JS) && !/min_spo2/.test(JS)]);

  fnd('finding 25: at 1000 px and wider the bedside is three columns with nothing pinned', () => {
    const m = CSS.match(/@media \(min-width: 1000px\) \{([\s\S]*?)\n\}/), b = m ? m[1] : '';
    return [/#stage \{ grid-template-columns: minmax\(\d+(px)?, [\d.]+fr\) minmax\(\d+(px)?, [\d.]+fr\) minmax\(\d+(px)?, [\d.]+fr\);/.test(b) && /#pump \{ grid-column: 2;/.test(b) && /#order \{ grid-column: 3;[^}]*position: static/.test(b) && /#side \{ grid-column: 3;[^}]*position: static/.test(b) && /#pnode \{ display: block; grid-column: 1;/.test(b) && /id="pnode" aria-hidden="true"/.test(HTML) && /#pnode \{ display: none; \}/.test(CSS)];
  });
  fnd('finding 25: no text on the page is set smaller than 11 px, and the dose-field labels are 11 px', () => {
    const small = (CSS.match(/font-size:\s*[\d.]+px/g) || []).map(q => parseFloat(q.split(':')[1])).filter(n => n < 11);
    return [small.length === 0 && /\.df span \{ font-size: 11px;/.test(CSS) && /\.df small \{ font-size: 11px;/.test(CSS), small.length ? 'under 11 px: ' + small.join(', ') : ''];
  });
  fnd('finding 25: keys and tiles keep their tap size on phones', () => [/\.hk \{ position: relative; min-height: 46px;/.test(CSS) && /#speed button \{[^}]*width: 46px; height: 44px;/.test(CSS)]);

  console.log('Detours: random wrong actions, then the guide');
  const ACTS = [...new Set(DIRECT.filter(a => a !== 'finish').concat(...Object.values(SPOTS).map(x => x.acts)))];
  const KEYS = ['power', 'pri', 'sec', 'rate', 'vtbi', 'dose', 'lock', 'silence', 'clear', 'enter', 'start', 'pause', 'dot', 'd0', 'd1', 'd2', 'd3', 'd5', 'd9', 'fld:w', 'fld:amt', 'fld:vol', 'fld:dose', 'start', 'enter', 'enter'];
  let runs = 0, bad = 0, empty = 0, firstBad = '', falseFin = 0, firstFalse = '', lostEnds = 0, failNotLost = 0, firstFail = '', lostButPass = 0, badNote = ''; const ends = {};
  const FUZZ = +process.env.PUMP_FUZZ || 30;
  for (const mode of ['guided', 'exam']) for (const [sc, v] of cases) for (let seed = 1; seed <= (mode === 'exam' ? Math.ceil(FUZZ / 3) : FUZZ); seed++) {
    const sim = new PumpSim(sc.id, { seed, variant: v, mode }), R = rng(seed * 977 + 5), moves = 2 + Math.floor(R() * (seed % 3 === 0 ? 40 : 10)); runs++;
    for (let i = 0; i < moves && !sim.over; i++) {
      const q = R();
      if (q < 0.5) sim.key(KEYS[Math.floor(R() * KEYS.length)]); else if (q < 0.56) sim.pick(libs[Math.floor(R() * libs.length)]); else if (q < 0.6) sim.act('call', CALLS[Math.floor(R() * CALLS.length)].id); else sim.act(ACTS[Math.floor(R() * ACTS.length)]);
      const h = sim.hint(); if (!sim.over && !(h && h.t && (h.want || h.wait))) empty++;
      sim.run(R() * 5);
    }
    let guard = 0, last = null;
    while (!sim.over && guard++ < 3000) {
      const h = sim.hint(); last = h; if (!(h && h.t && (h.want || h.wait))) empty++;
      if (h && h.fin && !h.lost && !sim.wouldPass()) { falseFin++; if (!firstFalse) firstFalse = `${tag(sc, v)} ${mode} seed ${seed}: "${h.t}" at ${sim.score().pct}%`; }
      const did = applyHint(sim, h); sim.run(did ? 1 : h && h.want === 'speed' ? 30 : 2);
    }
    const why = sim.over ? sim.over.reason : 'STUCK'; ends[why] = (ends[why] || 0) + 1;
    if (why !== 'done') { bad++; if (!firstBad) firstBad = `${tag(sc, v)} ${mode} seed ${seed}: ${why}`; }
    const q = sim.score();
    if (last && last.lost) { lostEnds++; if (q.pass) lostButPass++; } else if (!q.pass) { failNotLost++; if (!firstFail) firstFail = `${tag(sc, v)} ${mode} seed ${seed}: ${q.pct}% ${lost(q)}`; }
    const bn = q.items.find(i => !(typeof i.note === 'string' && i.note.length > 0 && i.note.length < 140 && i.label.length <= 80 && Number.isInteger(i.got) && i.got >= 0 && i.got <= i.pts)); if (bn && !badNote) badNote = `${tag(sc, v)}: ${bn.label} (${bn.note.length})`;
  }
  check(`${runs} detours (practice and test) all end in a debrief through the guide's own Finish`, bad === 0, firstBad || JSON.stringify(ends));
  check('the guide always had a next step', empty === 0, empty + ' empty hints');
  check('the guide offered Finish while the grade would fail: 0 times', falseFin === 0, firstFalse || `0 in ${runs} runs`);
  check('every detour that ended on the guide\'s plain Finish passed', failNotLost === 0, firstFail || `${runs - lostEnds} plain finishes, all passed`);
  check('"Points are already lost" is only said when they are', lostButPass === 0 && lostEnds > 0 && lostEnds < runs * 0.15, `${lostEnds} of ${runs} detours could not be won back`);
  check('every score line in every detour keeps its shape', !badNote, badNote);

  console.log('Score sheet shape (what gets saved)');
  let shapeOk = true, why = '';
  for (const [sc, v] of cases) {
    for (const sim of [autoplay(sc.id, { variant: v, seed: 4 }), new PumpSim(sc.id, { variant: v, seed: 4 }).run(30)]) {
      const q = sim.score(), sum = q.items.reduce((a, i) => a + i.pts, 0), base = sim.scn.grade(sim).reduce((a, i) => a + i.pts, 0);
      if (!(Number.isInteger(q.pct) && q.pct >= 0 && q.pct <= 100 && 'ABCF'.includes(q.letter) && q.letter.length === 1 && base === 100 && sum >= 100 && ('pump:' + sc.id).length <= 40 && (v || '').length <= 20 && q.seconds >= 0 && q.infused >= 0)) { shapeOk = false; why = tag(sc, v) + ' sum ' + base; }
      if (!q.items.every(i => typeof i.label === 'string' && i.label.length <= 80 && Number.isInteger(i.got) && i.got >= 0 && i.got <= i.pts && typeof i.note === 'string' && i.note.length > 0 && i.note.length < 140 && typeof i.crit === 'boolean')) { shapeOk = false; const b = q.items.find(i => !(i.label.length <= 80 && i.note.length > 0 && i.note.length < 140)); why = tag(sc, v) + ' item ' + (b ? b.label + ' / ' + b.note.length : ''); }
      if (q.pass !== (q.pct >= 80 && q.crits.length === 0)) { shapeOk = false; why = tag(sc, v) + ' pass rule'; }
    }
  }
  check('every score sheet adds to 100 with short labels and one-line reasons; pass is 80% with no critical miss', shapeOk, why);
  const pen = (() => { const x = ready(125, 1000); x.key('start'); x.act('door'); x.run(5); x.site.state = 'infil'; x.act('flush'); return x.score(); })();
  check('penalty lines keep the same shape', pen.items.length === 2 && pen.items.every(i => i.pts === 25 && i.got === 0 && i.crit && i.note.length < 140) && pen.pct === 0 && pen.letter === 'F');

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
