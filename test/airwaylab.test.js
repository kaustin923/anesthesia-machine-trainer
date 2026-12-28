// Airway Lab engine checks: the kit must behave, the patient must answer to what is done, every call must be winnable by
// following the guide (fast or slow), every critical miss must be caught, and a corrected slip must not fail a good run.
// Run: node test/airwaylab.test.js
'use strict';
let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name + (detail ? '  [' + detail + ']' : '')); }
  else { fail++; console.log('  FAIL ' + name + (detail ? '  [' + detail + ']' : '')); }
}
const near = (a, b, tol) => Math.abs(a - b) <= tol;

(async () => {
  const E = await import('../airwaylab-engine.js');
  const { AirSim, SCENARIOS, BENCH, NUM, PLAY, ITEMS, ZONES, zoneOf, satOf, po2For, minutesLeft, wholeMinutes, casePolicy, attemptRow, callCard, applyHint, autoplay, rng, sgaBand } = E;
  const cases = []; SCENARIOS.forEach(sc => (sc.variants || [null]).forEach(v => cases.push([sc, v])));
  const tag = (sc, v) => sc.id + (v ? ':' + v : '');
  const mk = (id, v, o) => new AirSim(id, Object.assign({ variant: v, seed: 1 }, o));
  const bench = setup => new AirSim(BENCH, { seed: 1, setup });
  const lbl = (r, re) => r.items.find(i => re.test(i.label));
  const crit = (r, re) => r.crits.some(i => re.test(i.label));
  const sum = r => `${r.pct}% ${r.letter}${r.crits.length ? ' crit: ' + r.crits.map(i => i.label).join(', ') : ''}`;
  const lost = r => r.items.filter(i => i.got < i.pts).map(i => `${i.label} ${i.got}/${i.pts}`).join('; ');
  // Follow the guide with no delay. stop(sim, hint) ends early, before the hint is acted on.
  const follow = (s, stop) => {
    let g = 0, ref = 0;
    while (!s.over && g++ < 30000) {
      const h = s.hint(); if (stop && stop(s, h)) break;
      const r = applyHint(s, h); if (r && !r.ok && ++ref > 20) { s.dead = h.t + ' -> ' + s.next(h) + ': ' + r.text; break; }
      s.run(r && r.ok ? 0.3 : h.want === 'speed' ? 3 : 0.3);
    }
    return s;
  };
  const toHint = (s, re) => follow(s, (q, h) => re.test(h.t));
  const toWant = (s, w) => follow(s, (q, h) => q.next(h) === w);
  // A learner who looks at each new step for `per` seconds of real time, then presses what glows.
  const slow = (id, v, per, guided, seed) => {
    const s = mk(id, v, { guided, seed: seed || 1 }); let g = 0;
    while (!s.over && g++ < 40000) { const h = s.hint(); if (!h || h.wait) { s.run(0.5); continue; } s.run(per); const h2 = s.hint(); if (h2 && !h2.wait) applyHint(s, h2); }
    return s;
  };
  const squeeze = (s, hold, gap) => { s.act('bagDown'); s.run(hold); s.act('bagUp'); s.run(gap); };
  const acts = (s, list, gap) => { for (const a of list) { s.act(a); s.run(gap == null ? 0.2 : gap); while (s.busy && !s.busy.hold && !s.over) s.run(0.2); } return s; };

  // ---------------------------------------------------------------- numbers
  console.log('\nThe one table of numbers and the arithmetic');
  check('duration formula: D cylinder, 2000 psi, 15 L/min = 19.2 min', near(minutesLeft(2000, 0.16, 15), 19.2, 0.001), minutesLeft(2000, 0.16, 15).toFixed(2));
  check('duration formula: E cylinder, 1100 psi, 10 L/min = 25.2 min', near(minutesLeft(1100, 0.28, 10), 25.2, 0.001));
  check('duration formula: at the safe residual nothing is left to use', minutesLeft(200, 0.16, 15) === 0 && minutesLeft(150, 0.16, 15) === 0);
  check('whole minutes round down, and survive floating point', wholeMinutes(1700, 0.16, 15) === 16 && wholeMinutes(1200, 0.28, 10) === 28 && wholeMinutes(2000, 0.16, 15) === 19);
  check('tank factors: D 0.16 and E 0.28 litres per psi', NUM.cylFactor.D === 0.16 && NUM.cylFactor.E === 0.28);
  check('flow selector stops include 2, 6, 10, 12, 15 and 25', [0, 2, 6, 10, 12, 15, 25].every(f => NUM.flows.includes(f)) && NUM.flows.every((f, i) => !i || f > NUM.flows[i - 1]));
  check('cannula 1 to 6, non-rebreather 10 to 15, bag-mask 15 L/min', NUM.cannulaFlow.join() === '1,6' && NUM.nrbFlow.join() === '10,15' && NUM.bvmFlow === 15);
  check('targets: 94% for most, 88 to 92% for COPD', NUM.spo2Target === 94 && NUM.copdTarget.join() === '88,92');
  check('ventilation: 10 to 12 a minute, each over 1 second', NUM.ventRate.join() === '10,12' && NUM.breathSec === 1 && PLAY.beatSec === 5);
  check('suction: 15 s a pass at most', NUM.suctionMaxSec === 15 && NUM.suctionCritSec > NUM.suctionMaxSec);
  check('naloxone: 4 mg nasal, 0.4 mg into muscle', NUM.naloxone.in.mg === 4 && NUM.naloxone.im.mg === 0.4);
  check('saturation curve: 60 mmHg is about 90%, 40 about 75%, 27 about 50%', near(satOf(60), 90.6, 0.6) && near(satOf(40), 75, 1.5) && near(satOf(27), 50, 2));
  check('saturation curve rises all the way', [20, 30, 40, 60, 80, 100, 200, 500].every((p, i, a) => !i || satOf(p) > satOf(a[i - 1])));
  check('the curve can be read backwards', [50, 75, 88, 94, 97].every(x => near(satOf(po2For(x)), x, 0.01)));
  check('supraglottic sizes by weight band cover 30 kg upward with no gap', NUM.sgaKg[3][1] === NUM.sgaKg[4][0] && NUM.sgaKg[4][1] === NUM.sgaKg[5][0] && sgaBand(5) === 'over 90 kg' && sgaBand(4) === '50 to 90 kg');
  check('the generator is repeatable', (() => { const a = rng(7), b = rng(7); return [1, 2, 3].every(() => a() === b()); })());
  check('every sheet action belongs to one place on the patient', Object.keys(ZONES).every(z => ZONES[z].acts.every(a => zoneOf(a) === z)));
  check('kit names carry no maker or model', Object.values(ITEMS).every(i => /^(Nasal cannula|Non-rebreather mask|Oral airway \d+ mm|Nasal airway \d mm|Airway tube size \d|Suction catheter|Naloxone)$/.test(i.name)));

  // ---------------------------------------------------------------- cylinder and regulator
  console.log('\nCylinder, regulator and flow selector');
  let s = bench(), r;
  check('valve closed: the gauge reads zero', s.gauge === 0 && !s.kit.valve);
  s.act('valve'); check('valve open: the gauge shows cylinder pressure', s.kit.valve && s.gauge === 1500);
  check('no flow selected: nothing reaches a device', s.o2Flow() === 0);
  for (let i = 0; i < 9; i++) s.act('flow:up');
  check('nine clicks up is 15 L/min', s.kit.flow === 15);
  s.act('flow:up'); r = s.act('flow:up'); check('the selector stops at 25', s.kit.flow === 25 && r.ok === false);
  s.act('flow:down'); check('one click down from 25 is 15', s.kit.flow === 15);
  s.act('tube:bvm'); check('tubing on the bag: 15 L/min reaches it, none reaches the cannula', s.o2To('bvm') === 15 && s.o2To('cannula') === 0);
  { const p0 = s.kit.cyl.psi; s.run(60); check('15 L/min for a minute uses 15 / 0.16 = 93.75 psi of a D cylinder', near(p0 - s.kit.cyl.psi, 93.75, 0.5), (p0 - s.kit.cyl.psi).toFixed(1)); }
  r = s.act('handle'); check('the regulator will not come off under pressure', r.ok === false && s.kit.reg.on);
  s.act('valve'); s.run(3); check('valve closed with flow on: the trapped pressure bleeds to zero', s.gauge === 0 && !s.kit.valve);
  r = s.act('washer'); check('the washer cannot be reached with the regulator on', r.ok === false);
  r = s.act('spare'); check('the cylinder cannot be changed with the regulator on', r.ok === false);
  r = s.act('handle'); check('bled down, the regulator comes off', r.ok && !s.kit.reg.on);
  r = s.act('valve'); check('a bare cylinder is not opened', r.ok === false && !s.kit.valve);
  s.act('spare'); check('the spare goes in: full, same size', s.kit.cyl.id === 'B' && s.kit.cyl.psi === NUM.cylFullPsi && s.kit.spare.id === 'A');
  s.act('washer'); s.act('handle'); s.act('valve'); check('new cylinder, washer in, regulator on, valve open: 2000 psi and no leak', s.gauge === 2000 && !s.leaking());
  s = bench(q => { q.kit.reg.washer = false; }); s.act('valve');
  check('a bad sealing washer leaks as soon as the valve opens', s.leaking() && /hiss/.test(s.say));
  s.run(10); check('the leak drains the cylinder about 8 psi a second', near(1500 - s.kit.cyl.psi, 80, 2), (1500 - s.kit.cyl.psi).toFixed(0));
  s.act('valve'); s.run(3); check('valve closed: the leak bleeds the regulator down by itself', s.gauge === 0 && !s.leaking());
  s.act('handle'); s.act('washer'); s.act('handle'); s.act('valve'); check('new washer: no leak', !s.leaking() && s.kit.reg.washer && s.rec.washerT != null);
  s = bench(q => { q.kit.cyl.psi = 20; }); s.act('valve'); s.act('tube:bvm'); for (let i = 0; i < 9; i++) s.act('flow:up'); s.run(20);
  check('an empty cylinder delivers nothing, whatever the selector says', s.kit.cyl.psi === 0 && s.o2Flow() === 0 && s.bagFio2() === 0.21 && /stops/.test(s.say));
  s = bench(); s.act('valve'); s.act('tube:nrb'); for (let i = 0; i < 9; i++) s.act('flow:up');
  s.act('fillDown'); s.run(2); const half = s.kit.nrbFill; s.run(2.1); s.act('fillUp');
  check('thumb on the valve at 15 L/min fills the reservoir in about 4 s', near(half, 0.5, 0.05) && s.kit.nrbFill >= 0.99, `${half.toFixed(2)} at 2 s`);
  s = bench(); r = s.act('fill'); check('no oxygen running: the reservoir stays flat', r.ok === false && s.kit.nrbFill === 0);

  // ---------------------------------------------------------------- oxygen devices
  console.log('\nOxygen devices');
  const o2 = (dev, clicks) => { const q = bench(); q.act('valve'); q.act('tube:' + dev); for (let i = 0; i < clicks; i++) q.act('flow:up'); return q; };
  s = o2('cannula', 2); acts(s, ['take:cannula', 'puton']); check('cannula at 2 L/min gives about 28% oxygen', near(s.fio2(), 0.28, 0.001) && s.on.dev === 'cannula');
  s = o2('cannula', 5); acts(s, ['take:cannula', 'puton']); check('cannula at 6 L/min gives about 44%', near(s.fio2(), 0.44, 0.001));
  s = o2('cannula', 9); acts(s, ['take:cannula', 'puton']); s.run(40); check('cannula above 6 L/min gives no more oxygen and is marked', near(s.fio2(), 0.44, 0.001) && s.rec.badFlowT > 30 && !!lbl(s.score(), /Flow matched/));
  s = o2('nrb', 9); acts(s, ['fill', 'take:nrb', 'puton']); check('non-rebreather at 15 L/min with a full reservoir gives about 90%', near(s.fio2(), 0.9, 0.01), s.fio2().toFixed(2));
  s = o2('nrb', 9); acts(s, ['take:nrb', 'puton']); const f0 = s.fio2(); s.run(30); check('put on flat, it starts poor and fills by itself', f0 < 0.5 && s.fio2() > 0.85, `${f0.toFixed(2)} then ${s.fio2().toFixed(2)}`);
  s = o2('nrb', 4); acts(s, ['take:nrb', 'puton']); s.run(40); check('non-rebreather at 4 L/min: little oxygen, and the flow is marked', s.fio2() < 0.4 && s.rec.badFlowT > 30);
  s = bench(); acts(s, ['take:nrb', 'puton']); s.run(20); check('non-rebreather with no oxygen running: less than room air, and timed', s.fio2() < 0.21 && s.rec.nrbDryT > 15);
  s = o2('bvm', 9); check('bag at 15 L/min gives about 95%; on room air 21%', near(s.bagFio2(), 0.95, 0.001) && bench().bagFio2() === 0.21);
  s = bench(); r = s.act('puton'); check('nothing in the hand: nothing goes on the face', r.ok === false);
  s = o2('nrb', 9); acts(s, ['take:nrb', 'puton', 'mask']); check('the bag mask does not go over a non-rebreather', !s.mask);

  // ---------------------------------------------------------------- airway and breaths
  console.log('\nAirway and bag-mask');
  s = bench(); check('unresponsive on the back: the tongue blocks most of the airway', near(s.patency(), 0.3, 0.001) && s.sound() === 'No breath sounds');
  acts(s, ['tilt']); check('head tilt, chin lift opens it most of the way', near(s.patency(), 0.75, 0.001));
  acts(s, ['take:opa90', 'measure', 'insert']); check('the right oral airway with the head tilted opens it fully', s.patency() === 1 && s.on.opa === 90 && s.hand == null);
  acts(s, ['neutral']); check('the airway alone, head let go, is nearly as good', near(s.patency(), 0.85, 0.001));
  s = bench(); acts(s, ['take:opa80', 'insert']); check('a wrong-size oral airway barely helps', near(s.patency(), 0.4, 0.001));
  s = bench(); acts(s, ['take:opa80', 'measure']); check('measuring says what you see: too short', /Too short/.test(s.say) && s.measured.opa80);
  s = bench(); acts(s, ['take:opa100', 'measure']); check('measuring says what you see: too long', /Too long/.test(s.say));
  s = bench(); acts(s, ['take:opa90', 'measure']); check('measuring says what you see: it fits', /It fits/.test(s.say));
  s = bench(); acts(s, ['take:npa8', 'insert']); check('a nasal airway that is too wide will not pass', s.on.npa == null && /will not pass/.test(s.say));
  s = bench(); acts(s, ['take:npa7', 'insert']); check('a dry nasal airway goes in but makes the nose bleed', s.on.npa === 7 && s.rec.dryNpa === 1 && s.pt.fluid > 0);
  s = bench(); acts(s, ['take:npa7', 'lube', 'insert']); check('lubricated, it slides in clean', s.on.npa === 7 && s.rec.dryNpa === 0 && s.pt.fluid === 0);
  s = bench(); acts(s, ['side']); check('on the side the tongue falls forward', near(s.patency(), 0.75, 0.001) && s.pt.pos === 'side');
  r = s.act('mask'); check('the mask cannot seal on a patient lying on the side', r.ok === false && !s.mask);
  s = bench(q => { q.pt.fluid = 1; }); acts(s, ['tilt']); check('vomit in the mouth blocks the airway even with the head tilted', s.patency() < 0.3 && s.sound() === 'No breath sounds');
  s = bench(); s.act('bag'); s.run(1.2); check('a squeeze with no mask on the face goes nowhere', s.breaths.length === 0 && /goes nowhere/.test(s.say));
  s = bench(); acts(s, ['tilt', 'take:opa90', 'insert', 'mask']);
  s.act('bag'); check('during a squeeze the guide only says to watch', s.hint().wait === true); s.run(1.2);
  check('one standard squeeze lifts the chest: about 490 mL into a 70 kg adult', s.breaths.length === 1 && s.lastBreath.kind === 'good' && near(s.lastBreath.lung, 490, 15), s.lastBreath.lung + ' mL');
  squeeze(s, 1, 4); check('a held squeeze of 1 second gives about 550 mL from the bag', near(s.lastBreath.out, 550, 30) && s.lastBreath.kind === 'good', s.lastBreath.out + ' mL');
  squeeze(s, 0.2, 4); check('a quick tap moves too little air to lift the chest', s.lastBreath.kind === 'none' && s.lastBreath.out < 150);
  squeeze(s, 3, 4); check('a squeeze held 3 seconds empties the bag: too big', s.lastBreath.kind === 'big' && s.lastBreath.out === NUM.bagMl && s.rec.bigN === 1);
  check('oversized breaths put air in the stomach', s.pt.stomach > 100, Math.round(s.pt.stomach) + ' mL');
  s = bench(); acts(s, ['mask']); s.act('bag'); s.run(1.2);
  check('head not tilted: no chest rise, a stiff bag, air to the stomach', s.lastBreath.kind === 'none' && /stiff/.test(s.say) && s.pt.stomach > 100);
  for (let i = 0; i < 12 && s.rec.regurg == null; i++) { s.act('bag'); s.run(5); }
  check('keep bagging a shut airway and the stomach fills until the patient vomits', s.rec.regurg != null && s.pt.fluid >= 0.8);
  s = bench(q => { q.pt.hardSeal = 0.55; }); acts(s, ['tilt', 'take:opa90', 'insert', 'mask']); s.act('bag'); s.run(1.2);
  check('a face that is hard to seal: one hand leaks and the chest barely moves', s.lastBreath.kind === 'poor' && /hisses/.test(s.say) && s.rec.leakSeen, `leak ${s.leak().toFixed(2)}`);
  s.act('duo'); s.act('bag'); s.run(1.2); check('two hands on the mask with a partner squeezing: the chest rises', s.lastBreath.kind === 'good' && s.leak() < 0.2, `leak ${s.leak().toFixed(2)}`);
  s = bench(); acts(s, ['tilt', 'take:opa90', 'insert', 'mask']); r = s.act('handover');
  check('the partner will not take the bag before seeing your rhythm', r.ok === false && s.mode2 === 'solo');
  for (let i = 0; i < 3; i++) { s.act('bag'); s.run(5.5); } s.act('handover'); const n0 = s.breaths.length; s.run(33);
  check('the partner copies your rhythm: one breath every 5.5 s', s.mode2 === 'partner' && near(s.partner.int, 5.5, 0.01) && s.breaths.length - n0 === 6 && s.breaths.slice(-3).every(b => b.by === 'partner' && b.kind === 'good'), `${s.breaths.length - n0} breaths in 33 s`);
  r = s.act('bag'); check('you cannot squeeze while the partner has the bag', r.ok === false);
  acts(s, ['look']); check('you look in the mouth: the partner lifts the mask, then puts it back', s.mask && s.mode2 === 'partner');
  s.act('handover'); check('taking the bag back', s.mode2 === 'solo' && s.mask);
  s = bench(); acts(s, ['tilt', 'mask']); for (let i = 0; i < 3; i++) { s.act('bag'); s.run(2); } check('three rushed breaths are not a rhythm the guide hands over', s.canHandover() && !s.rhythmOk());

  // ---------------------------------------------------------------- the patient
  console.log('\nThe patient');
  s = bench(); const sat0 = s.pt.sat; s.run(60); check('not breathing, no help: SpO2 falls within a minute', s.pt.sat < sat0 - 8 && s.colour() !== 'pink', `${sat0.toFixed(0)} to ${s.pt.sat.toFixed(0)}%`);
  check('B4: nobody has touched the patient, so the no-breath clock starts 20 s in', near(s.rec.gapMax, 60 - NUM.startGraceSec, 0.5) && s.rec.t0 === NUM.startGraceSec, s.rec.gapMax.toFixed(1));
  acts(s, ['tilt', 'take:opa90', 'insert', 'mask']); for (let i = 0; i < 8; i++) { s.act('bag'); s.run(5.5); }
  check('good breaths on room air bring it back', s.pt.sat > 93 && s.rec.gap < 6, s.pt.sat.toFixed(0) + '%');
  s = bench(); s.act('probe'); check('the oximeter needs a few seconds before it shows a number', s.spo2() == null); s.run(7); check('then it reads', s.spo2() != null);
  s.run(40); const shown = s.spo2(), real = Math.round(s.pt.sat); check('the number on the finger trails the patient while SpO2 is falling', shown > real, `shows ${shown}, really ${real}`);
  check('S1: the lowest SpO2 on the sheet is the lowest the oximeter showed', s.score().minSpo2 === shown && s.score().minSpo2 >= real, `sheet ${s.score().minSpo2}, shown ${shown}, really ${real}`);
  check('S1: no oximeter ever on: the sheet has no lowest SpO2', bench().score().minSpo2 === null && (() => { const q = bench(); q.run(60); return q.score().minSpo2 === null && attemptRow(q, 'exam').min_spo2 === null; })());
  s = bench(); s.run(400); check('left without air, the heart stops and the call ends', s.over && s.over.reason === 'arrest' && crit(s.score(), /kept alive/));
  s = bench(q => { q.pt.rr = 14; q.pt.depth = 1; q.pt.pos = 'side'; }); s.run(120); check('a breathing patient with an open airway holds a normal SpO2', s.pt.sat > 93 && !s.needVent(), s.pt.sat.toFixed(0) + '%');
  s = bench(q => { q.pt.rr = 14; q.pt.depth = 1; }); check('a snoring patient is heard as snoring', s.sound() === 'Snoring' && /little air/.test(s.chest())); s.run(120);
  check('snoring left alone: SpO2 drifts down', s.pt.sat < 92, s.pt.sat.toFixed(0) + '%');
  s = bench(q => { q.pt.rr = 14; q.pt.depth = 1; q.pt.fluid = 0.6; q.pt.pos = 'side'; }); check('fluid in the mouth is heard as gurgling', s.sound() === 'Gurgling');
  s = bench(q => { q.pt.gag = true; q.pt.avpu = 'P'; q.pt.rr = 14; q.pt.depth = 1; }); acts(s, ['take:opa90', 'insert']);
  check('an oral airway in a patient with a gag reflex: gagging', s.gagging && s.sound() === 'Gagging and retching' && /gags/.test(s.say));
  s.run(NUM.gagVomitSec + 1); check('left in 20 s, the patient vomits', s.pt.fluid >= 0.8 && s.rec.gagMax > 15);
  s = bench(); acts(s, ['respond']); check('checking response tells you what you see', /No answer/.test(s.say) && s.known.avpu === 'U' && s.rec.respond != null);
  const t0 = s.t; acts(s, ['pulse']); check('a pulse check takes 5 to 10 seconds and gives a rate', near(s.t - t0, NUM.pulseCheckSec, 0.5) && /Pulse at the neck: \d+/.test(s.say) && s.known.pulse > 40);
  r = bench(); r.act('pulse'); const busy = r.act('tilt'); check('hands are busy during a pulse check', busy.ok === false && /busy/.test(busy.text));

  // ---------------------------------------------------------------- every call, following the guide
  console.log('\nEvery call and variant, following the guide');
  for (const [sc, v] of cases) {
    const q = follow(mk(sc.id, v)), x = q.score();
    check(`${tag(sc, v)}: guide followed at once = 100% A, finished, no refused step`, x.pct === 100 && x.pass && x.letter === 'A' && q.over && q.over.reason === 'done' && !q.dead, `${sum(x)} ${q.over ? q.over.reason : 'not over'} ${q.dead || ''} ${lost(x)}`);
    check(`${tag(sc, v)}: the clean score sheet adds to 100 with whole numbers and one note a line`, x.items.reduce((a, i) => a + i.pts, 0) === 100 && x.items.every(i => Number.isInteger(i.got) && Number.isInteger(i.pts) && i.label.length <= 44 && i.note.length > 8 && i.note.length <= 150), x.items.map(i => i.pts).join('+'));
  }
  for (const [sc, v] of cases) {
    const bad = []; for (let seed = 2; seed <= 9; seed++) { const q = follow(mk(sc.id, v, { seed })), x = q.score(); if (x.pct !== 100 || !q.over || q.over.reason !== 'done' || q.dead) bad.push(`seed ${seed}: ${sum(x)} ${lost(x)} ${q.dead || ''}`); }
    check(`${tag(sc, v)}: 100% on seeds 2 to 9`, !bad.length, bad[0]);
  }
  check('autoplay() plays a call to 100%', autoplay('snore', { variant: 'plain', seed: 3 }).score().pct === 100);
  { const seen = {}; for (let seed = 1; seed <= 300; seed++) SCENARIOS.forEach(sc => { const q = new AirSim(sc.id, { seed }); (seen[sc.id] = seen[sc.id] || {})[q.variant] = (seen[sc.id][q.variant] || 0) + 1; });
    check('with no variant asked for, chance picks every variant of every call', SCENARIOS.every(sc => sc.variants.every(v => seen[sc.id][v] > 300 / sc.variants.length * 0.6)), JSON.stringify(seen.sob)); }
  check('same seed, same call; the log repeats exactly', JSON.stringify(follow(mk('vomit', 'heavy', { seed: 4 })).log) === JSON.stringify(follow(mk('vomit', 'heavy', { seed: 4 })).log));
  check('there are 10 calls and 26 variants; the supraglottic call is the one marked advanced', SCENARIOS.length === 10 && cases.length === 26 && SCENARIOS.filter(x => x.adv).map(x => x.id).join() === 'sga');
  { let longest = ''; for (const [sc, v] of cases) follow(mk(sc.id, v), (q, h) => { if (h.t.length > longest.length) longest = h.t; return false; });
    check('every guide line is short: 60 characters at most', longest.length <= 60, `${longest.length}: ${longest}`); }

  // ---------------------------------------------------------------- practice mode waits for a slow reader
  console.log('\nPractice waits while you read; Test keeps real time');
  for (const per of [6, 10, 15, 20, 30]) {
    const bad = cases.map(([sc, v]) => { const q = slow(sc.id, v, per, true), x = q.score(); return x.pct === 100 && x.pass && q.over && q.over.reason === 'done' ? '' : `${tag(sc, v)} ${sum(x)} ${q.over ? q.over.reason : 'not over'}: ${lost(x)}`; }).filter(Boolean);
    check(`a learner taking ${per} s a click in Practice scores 100% in all ${cases.length} calls and variants`, !bad.length, bad.slice(0, 3).join(' | '));
  }
  for (const per of [0.5, 1, 2, 3, 4.5]) {
    const bad = cases.map(([sc, v]) => { const q = slow(sc.id, v, per, true), x = q.score(); return x.pct === 100 && q.over && q.over.reason === 'done' ? '' : `${tag(sc, v)} ${sum(x)}: ${lost(x)}`; }).filter(Boolean);
    check(`a quick learner at ${per} s a click in Practice also scores 100% everywhere`, !bad.length, bad.slice(0, 3).join(' | '));
  }
  { const bad = []; for (const seed of [2, 3]) for (const [sc, v] of cases) { const x = slow(sc.id, v, 30, true, seed).score(); if (x.pct !== 100) bad.push(`${tag(sc, v)} seed ${seed} ${sum(x)}`); } check('30 s a click still scores 100% on seeds 2 and 3', !bad.length, bad[0]); }
  s = mk('apnea', 'std', { guided: true }); s.run(30); const heldAt = s.t, wasHeld = s.held; s.act('respond'); s.run(2);
  check('Practice: the clock stops about 4 s into an unread step, and runs again on the press', wasHeld && near(heldAt, PLAY.readSec, 0.3) && near(s.t - heldAt, 2, 0.15), `stopped at ${heldAt.toFixed(1)} s of 30, then ran ${(s.t - heldAt).toFixed(1)} s`);
  s.run(1); s.act('pulse'); s.run(5); check('Practice: a step that needs no press (a pulse check under way) is never held', !s.held && !!s.busy);
  toWant(s, 'bag'); s.run(10); const b0 = s.t; s.run(10); check('Practice: a waiting squeeze holds the clock after 1 second, so the rhythm survives', s.held && s.t === b0);
  s = mk('apnea', 'std', { guided: false }); s.run(30); check('Test: the clock never waits', !s.held && near(s.t, 30, 0.01));
  r = slow('apnea', 'std', 30, false).score(); check('Test: the same 30 s a click learner is on real time and fails', !r.pass, sum(r));
  s = mk('sob', 'severe', { guided: true }); follow(s, (q, h) => h.want === 'speed'); s.run(20); check('Practice: a wait that needs no press is not held', !s.held);

  // ---------------------------------------------------------------- critical items: fire when they should, not on a corrected slip
  console.log('\nCritical safety items');
  // ventilating far too fast
  s = toWant(mk('apnea', 'std'), 'bag'); for (let i = 0; i < 17; i++) { s.act('bag'); s.run(2); } r = follow(s).score();
  check('far too fast for 30 s: critical, F', crit(r, /too fast/) && r.letter === 'F' && !r.pass && lbl(r, /^Rate/).got === 0, sum(r));
  s = toWant(mk('apnea', 'std'), 'bag'); for (let i = 0; i < 3; i++) { s.act('bag'); s.run(2); } r = follow(s).score();
  check('three rushed breaths, then a steady rhythm: still a pass, nothing critical', r.pass && !r.crits.length && r.pct >= 90, sum(r) + ' ' + lost(r));
  s = toWant(mk('tank', 'leak'), 'bag'); for (let i = 0; i < 17; i++) { s.act('bag'); s.run(2); } r = follow(s).score();
  check('far too fast is critical in a call not built to teach it (oxygen trouble)', crit(r, /too fast/) && !r.pass, sum(r));
  s = toWant(mk('apnea', 'std'), 'bag'); for (let i = 0; i < 4; i++) { s.act('bag'); s.run(5.5); } const nInt = s.rec.ints.length; s.act('pulse'); s.run(8.2); s.act('bag'); s.run(5.5); s.act('bag'); s.run(5.5);
  check('a gap filled by a pulse check is not counted as a slow breath (it is judged as a gap)', s.rec.ints.length === nInt + 1 && s.rec.ints.every(d => d < 6), s.rec.ints.map(d => d.toFixed(1)).join(' '));
  // far too hard
  s = toWant(mk('apnea', 'std'), 'bag'); for (let i = 0; i < 6; i++) squeeze(s, 3, 3); r = follow(s).score();
  check('six bag-emptying squeezes: critical, F', crit(r, /Just enough air/) && r.letter === 'F', sum(r));
  s = toWant(mk('apnea', 'std'), 'bag'); squeeze(s, 2, 3); r = follow(s).score();
  check('one squeeze too big (held 2 s), then gentle ones: 100%', r.pct === 100 && r.pass && s.rec.bigN === 1, sum(r) + ' ' + lost(r));
  s = toWant(mk('apnea', 'std'), 'bag'); squeeze(s, 3, 3); r = follow(s).score();
  check('one squeeze that empties the bag: half that line, still an A', r.pass && !r.crits.length && lbl(r, /Just enough air/).got === 5 && s.rec.fullN === 1 && r.letter === 'A', sum(r) + ' ' + lost(r));
  s = toWant(mk('apnea', 'std'), 'bag'); squeeze(s, 2, 3); squeeze(s, 2, 3); squeeze(s, 2, 3); r = follow(s).score();
  check('three too big: marks off, not a fail', r.pass && !r.crits.length && lbl(r, /Just enough air/).got === 5 && s.rec.regurg == null, sum(r));
  s = toWant(mk('apnea', 'std'), 'bag'); squeeze(s, 3, 3); squeeze(s, 3, 3); squeeze(s, 3, 3); r = follow(s).score();
  check('three that empty the bag: the stomach fills, the patient vomits, critical', crit(r, /Just enough air/) && s.rec.regurg != null && s.rec.regurgWhy === 'big' && /vomited/.test(lbl(r, /Just enough air/).note), sum(r));
  s = toWant(mk('sga', 'first'), 'finish'); for (let i = 0; i < 6; i++) squeeze(s, 3, 3); r = s.score();
  check('too hard is critical in a call with no volume line of its own (supraglottic)', crit(r, /Just enough air/) && !r.pass, sum(r));
  // apnoeic and unventilated
  s = toWant(mk('apnea', 'std'), 'bag'); for (let i = 0; i < 3; i++) { s.act('bag'); s.run(5.5); } s.run(125); r = follow(s).score();
  check('breaths started, then 125 s with none: critical, F', crit(r, /Never left without breaths/) && r.letter === 'F', sum(r) + ' gap ' + Math.round(s.rec.gapMax));
  s = toWant(mk('apnea', 'std'), 'bag'); for (let i = 0; i < 3; i++) { s.act('bag'); s.run(5.5); } s.run(70); r = follow(s).score();
  check('breaths started, then 75 s with none: half marks on that line, still a pass', r.pass && !r.crits.length && lbl(r, /Never left without breaths/).got === 10, sum(r) + ' gap ' + Math.round(s.rec.gapMax));
  s = mk('apnea', 'std'); s.run(125); r = follow(s).score();
  check('B4: a slow start (first good breath 118 s after the clock starts): half marks, not critical', r.pass && !r.crits.length && lbl(r, /Never left without breaths/).got === 10 && /Keep it under 90/.test(lbl(r, /Never left without breaths/).note), sum(r) + ' gap ' + Math.round(s.rec.gapMax));
  s = mk('apnea', 'std'); s.run(80); r = follow(s).score();
  check('B4: the first gap allows 90 s: first good breath about 73 s in is full marks', r.pct === 100, sum(r) + ' gap ' + Math.round(s.rec.gapMax));
  s = toHint(mk('snore', 'plain'), /Finish/); s.pt.rr = 0; s.pt.depth = 0; s.run(125); s.act('finish'); r = s.score();
  check('the same limit applies in a call that has no breathing line (a snorer who stops breathing)', crit(r, /left without breaths/) && !r.pass, sum(r));
  // gag reflex
  const gagRun = hold => { const q = toHint(mk('snore', 'gag'), /nasal airway/); acts(q, ['take:opa' + q.pt.size.opa, 'insert']); q.run(hold); return q; };
  s = gagRun(35); r = follow(s).score();
  check('oral airway left in a gagging patient for 35 s: critical, F', crit(r, /first gag/) && r.letter === 'F' && s.rec.gagMax > NUM.gagCritSec, sum(r));
  s = gagRun(3); r = follow(s).score();
  check('oral airway tried, gag, out within seconds, nasal airway placed: 100%', r.pct === 100 && s.on.npa === s.pt.size.npa && !lbl(r, /first gag/), sum(r) + ' ' + lost(r));
  s = gagRun(18); r = follow(s).score();
  check('out after 18 s (and a vomit): half marks on the gag line, no critical', !r.crits.length && lbl(r, /first gag/).got === 10 && r.pass, sum(r) + ' ' + lost(r));
  s = gagRun(3); acts(s, ['takeout', 'take:opa' + s.pt.size.opa, 'insert']); s.run(1); r = follow(s).score();
  check('pushed back in after a gag: vomit, critical', crit(r, /first gag/) && s.rec.gagRe === 1 && !r.pass, sum(r));
  s = toHint(mk('choke', 'severe'), /oximeter/); acts(s, ['take:opa' + s.pt.size.opa, 'insert']); s.run(35); r = follow(s).score();
  check('the gag rule holds in another call (choking patient who has come round)', crit(r, /first gag/) && !r.pass, sum(r));
  // suction
  const suck = (id, v, hold, re) => { const q = toHint(mk(id, v), re); if (!q.kit.suction) q.act('suctionpower'); if (q.hand !== 'suction') q.act('take:suction'); if (!q.measured.suction) acts(q, ['measure']); q.act('suckDown'); q.run(hold); q.act('suckUp'); return q; };
  s = suck('vomit', 'side', 32, /Suction\./); r = follow(s).score();
  check('a 32 s suction pass: critical, F', crit(r, /No suction pass over/) && r.letter === 'F', sum(r));
  s = suck('vomit', 'side', 17, /Suction\./); r = follow(s).score();
  check('a 17 s pass: half marks on that line, still a pass', r.pass && !r.crits.length && lbl(r, /No suction pass over/).got === 8, sum(r));
  s = suck('vomit', 'side', 9, /Suction\./); r = follow(s).score();
  check('a held pass of 9 s is as good as the guide\'s own', r.pct === 100, sum(r) + ' ' + lost(r));
  s = suck('snore', 'plain', 32, /Head tilt/); r = follow(s).score();
  check('suctioning far too long is critical in a call with no suction line', crit(r, /No suction pass over/) && !r.pass, sum(r));
  s = toHint(mk('vomit', 'side'), /Suction\./); s.measured.suction = false; if (s.hand !== 'suction') s.act('take:suction'); s.act('suction'); s.run(11); r = follow(s).score();
  check('unmeasured catheter: that line is lost and the call cannot reach an A', lbl(r, /Catheter measured/).got === 0 && r.pct === NUM.capPct && r.letter === 'B' && r.pass, sum(r));
  // oxygen never attached to the bag
  s = mk('apnea', 'std'); acts(s, ['respond', 'pulse', 'tilt', 'take:opa' + s.pt.size.opa, 'measure', 'insert', 'mask']); for (let i = 0; i < 16; i++) { s.act('bag'); s.run(5.5); } s.act('finish'); r = s.score();
  check('90 s of bagging on room air with a full cylinder beside you: critical', crit(r, /Oxygen on the bag/) && !r.pass, sum(r));
  s = mk('apnea', 'std', { setup: q => { q.kit.cyl.psi = 0; q.kit.spare.psi = 0; } }); r = follow(s).score();
  check('no oxygen in either cylinder: not held against you', !crit(r, /Oxygen on the bag/) && lbl(r, /Oxygen on the bag/).got === 10, sum(r) + ' ' + lost(r));
  s = toHint(mk('sga', 'first'), /Finish/); acts(s, ['tube:bvm']); for (let i = 0; i < 14; i++) { s.act('bag'); s.run(5.5); } s.act('finish'); r = s.score();
  check('oxygen on the bag at any point clears that item (it was on at the start)', !lbl(r, /Oxygen on the bag/), sum(r));
  s = mk('tank', 'empty', { setup: q => { q.kit.tube = null; } }); for (let i = 0; i < 16; i++) { s.act('bag'); s.run(5.5); } s.act('finish'); r = s.score();
  check('never attached is critical in a call with no oxygen-on-the-bag line', crit(r, /Oxygen on the bag/), sum(r));
  // finishing with SpO2 low and falling
  s = mk('sob', 'severe'); s.run(30); s.act('finish'); r = s.score();
  check('walking away at 82% and not improving: critical', crit(r, /low and falling/) && r.letter === 'F', sum(r));
  s = toHint(mk('sob', 'severe'), /Watch the SpO2/); s.run(14); const lowNow = s.pt.sat < 90; s.act('finish'); r = s.score();
  check('finishing early while SpO2 is climbing on the right device: not critical', !crit(r, /low and falling/), `${sum(r)} at ${s.pt.sat.toFixed(0)}% low ${lowNow}`);
  s = mk('snore', 'plain'); s.run(240); s.act('finish'); r = s.score();
  check('the same end check applies in every call (snorer left alone)', crit(r, /low and falling/), sum(r) + ' ' + s.pt.sat.toFixed(0) + '%');
  // vomit and breaths
  s = mk('vomit', 'side'); acts(s, ['tilt', 'mask']); for (let i = 0; i < 4; i++) { s.act('bag'); s.run(5); } r = follow(s).score();
  check('four breaths squeezed in through vomit: critical', crit(r, /Mouth cleared before breaths/) && !r.pass, sum(r));
  s = mk('vomit', 'side'); acts(s, ['tilt', 'mask']); s.act('bag'); s.run(2); r = follow(s).score();
  check('one breath through vomit, then turned and suctioned: marks off, still a pass', r.pass && !r.crits.length && lbl(r, /Mouth cleared before breaths/).got === 5, sum(r));
  // mask with no oxygen
  s = mk('sob', 'severe'); acts(s, ['respond', 'probe', 'take:nrb', 'puton']); s.run(65); r = follow(s).score();
  check('non-rebreather on for 65 s with no oxygen running: critical', crit(r, /No mask without oxygen/) && !r.pass, sum(r));
  s = mk('sob', 'severe'); acts(s, ['respond', 'probe', 'take:nrb', 'puton']); s.run(18); r = follow(s).score();
  check('20 s of that, then oxygen turned on: marks off, not a fail', !r.crits.length && lbl(r, /No mask without oxygen/).got === 5, sum(r));
  // the call's own critical items
  s = toHint(mk('choke', 'severe'), /backup/); s.run(20); s.act('finish'); r = s.score();
  check('choking patient goes limp and gets no compressions: critical', crit(r, /Compressions once she was limp/) && r.letter === 'F', sum(r));
  s = toWant(mk('check', 'swap'), 'decide:swap'); s.act('decide:keep'); s.act('valve'); s.run(1); s.act('flow:up'); s.run(4); s.act('flow:down'); s.act('finish'); r = s.score();
  check('a cylinder too low for the job ticked "keep": critical', crit(r, /Keep or swap/) && !r.pass, sum(r));
  s = toHint(mk('sga', 'shallow'), /Push it in/); acts(s, ['co2', 'strap']); for (let i = 0; i < 4; i++) { s.act('bag'); s.run(5.5); } s.act('finish'); r = s.score();
  check('a tube that never lifts the chest, strapped and left: critical', crit(r, /Chest rises through the tube/) && !r.pass && lbl(r, /CO2 waveform/).got === 0, sum(r));
  check('... and the CO2 trace was flat the whole time', s.etco2() && s.etco2().wave === false);
  s = mk('opioid', 'in'); acts(s, ['respond', 'pulse', 'take:nalox', 'spray']); s.run(200); r = follow(s).score();
  check('naloxone given and the patient watched, no breaths: he dies, critical', r.crits.length > 0 && r.reason === 'arrest' && !r.pass && lbl(r, /Breaths before the drug/).got === 0 && lbl(r, /Never left without breaths/).got === 0, sum(r));
  // marked down, never critical
  s = toHint(mk('choke', 'mild'), /keep coughing/); acts(s, ['thrusts']); r = follow(s).score();
  check('thrusts on a patient who is coughing well: marked down hard, not critical', lbl(r, /Hands off a good cough/).got === 0 && !r.crits.length && r.pct === 70 && !r.pass, sum(r));
  s = toHint(mk('sob', 'mild'), /oximeter/); acts(s, ['blows']); r = follow(s).score();
  check('back blows on a breathless patient who is not choking: marked in any call', lbl(r, /No blows or thrusts/).got === 0 && r.pct < 100, sum(r));
  s = toHint(mk('apnea', 'std'), /Head tilt/); acts(s, ['compress']); r = follow(s).score();
  check('compressions on a patient with a pulse: marked', !!lbl(r, /beating heart/) && r.pct < 100 && r.pass, sum(r));
  s = toHint(mk('apnea', 'std'), /Head tilt/); acts(s, ['sweep']); r = follow(s).score();
  check('a blind finger sweep: marked', !!lbl(r, /blind finger sweep/) && r.pass, sum(r));
  s = mk('vomit', 'trauma'); acts(s, ['side']); r = follow(s).score();
  check('B5: a fall victim rolled without a log-roll: critical', crit(r, /Turned to drain/) && !r.pass && /log-roll/i.test(lbl(r, /Turned to drain/).note), sum(r) + ' ' + lbl(r, /Turned to drain/).note);
  s = toHint(mk('snore', 'trauma'), /Jaw thrust/); acts(s, ['tilt']); r = follow(s).score();
  check('B5: head tilt with a possible neck injury before a jaw thrust was tried: critical', crit(r, /Spine kept in line/) && !r.pass, sum(r));
  s = toHint(mk('snore', 'trauma'), /Jaw thrust/); acts(s, ['jaw']); s.run(3); acts(s, ['tilt']); r = follow(s).score();
  check('R8d: ... jaw thrust was working, then a tilt: the same fail as tilt first', crit(r, /Spine kept in line/) && !r.pass && /jaw thrust was keeping the airway open/.test((lbl(r, /Spine kept in line/) || {}).note), sum(r) + ' ' + lost(r));
  s = mk('snore', 'trauma'); acts(s, ['respond', 'side']); r = s.score();
  check('a plain roll of a trauma patient is marked in a call with no turning line', lbl(r, /Spine kept in line/).got === 0);
  s = toHint(mk('snore', 'plain'), /Oral airway/); acts(s, ['take:opa' + s.pt.size.opa, 'insert']); r = follow(s).score();
  check('S14: right airway, not measured: marks off that line and no A', lbl(r, /Right oral or nasal airway/).got === 25 && r.pct === NUM.capPct && r.letter === 'B', sum(r));
  s = toHint(mk('snore', 'plain'), /Finish/); acts(s, ['takeout']); s.act('finish'); r = s.score();
  check('airway taken out again while still needed: most of that line lost', lbl(r, /Right oral or nasal airway/).got === 11 && /taken out again/.test(lbl(r, /Right oral or nasal airway/).note), sum(r));
  s = follow(mk('snore', 'plain')); r = s.score();
  check('the SpO2 line reports what the oximeter showed, not a number the learner never saw', new RegExp('oximeter read ' + s.spo2() + '%').test(lbl(r, /SpO2 on target/).note) && s.spo2() >= NUM.spo2Target, lbl(r, /SpO2 on target/).note + ' / shown ' + s.spo2());
  s = toHint(mk('sob', 'copd'), /Cannula on/); for (let i = 0; i < 7; i++) s.act('flow:up'); acts(s, ['tube:nrb', 'fill', 'take:nrb', 'puton']); s.run(150); r = s.score();
  check('COPD on a non-rebreather for over 2 minutes: over-oxygenated, drowsy, marked down', lbl(r, /Not over-oxygenated/).got === 0 && s.rec.drowsy && lbl(r, /SpO2 on target/).got === 0 && s.pt.sat > 95, `${sum(r)} ${s.pt.sat.toFixed(0)}%`);
  r = follow(s).score(); check('... and then stepped down to a cannula: back in range, not critical', !r.crits.length && s.on.dev === 'cannula' && Math.round(s.pt.sat) <= 92 && Math.round(s.pt.sat) >= 88, `${sum(r)} ${s.pt.sat.toFixed(0)}%`);
  s = toHint(mk('sob', 'copd'), /Cannula on/); for (let i = 0; i < 3; i++) s.act('flow:up'); r = follow(s).score();
  check('COPD briefly at 4 L/min, stepped down in time: 100%', r.pct === 100, sum(r) + ' ' + lost(r));
  s = toHint(mk('opioid', 'repeat'), /Second dose/); s.t; r = s.score(); const firstDose = s.rec.nalox[0].t;
  s = toHint(mk('opioid', 'repeat'), /takes a few minutes/); acts(s, ['take:nalox', 'spray']); r = follow(s).score();
  check('second naloxone dose seconds after the first: marked as too soon', lbl(r, /Naloxone, right dose/).got === 8 && r.pass && firstDose > 0, sum(r));

  // ---------------------------------------------------------------- defensible alternatives get full credit
  console.log('\nA different defensible order never loses to the guide');
  const alt = (name, q) => { const x = follow(q).score(); check(name + ': 100%', x.pct === 100 && x.pass && !q.dead, sum(x) + ' ' + lost(x)); };
  s = mk('apnea', 'std'); acts(s, ['respond', 'pulse', 'tilt', 'take:opa' + s.pt.size.opa, 'measure', 'insert']); alt('not breathing: airway adjunct in before the first breath', s);
  s = mk('apnea', 'std'); acts(s, ['respond', 'pulse', 'tilt', 'take:npa' + s.pt.size.npa, 'measure', 'lube', 'insert']); alt('not breathing: a nasal airway instead of an oral one', s);
  s = mk('apnea', 'frail'); acts(s, ['pulse', 'respond', 'jaw']); alt('not breathing: pulse before response, jaw thrust instead of head tilt', s);
  s = mk('apnea', 'std'); acts(s, ['valve', 'tube:bvm']); for (let i = 0; i < 9; i++) s.act('flow:up'); alt('not breathing: oxygen set up before anything else', s);
  s = mk('apnea', 'std'); acts(s, ['respond', 'pulse', 'tilt', 'mask']); for (let i = 0; i < 12; i++) { s.act('bag'); s.run(5); } alt('not breathing: twelve breaths yourself before handing over', s);
  s = mk('sob', 'mild'); acts(s, ['respond', 'probe', 'valve', 'tube:nrb']); for (let i = 0; i < 9; i++) s.act('flow:up'); acts(s, ['fill', 'take:nrb', 'puton']); alt('mildly short of breath: a non-rebreather instead of a cannula', s);
  s = mk('sob', 'severe'); acts(s, ['valve', 'tube:nrb']); for (let i = 0; i < 8; i++) s.act('flow:up'); acts(s, ['fill', 'take:nrb', 'puton']); alt('very short of breath: oxygen first at 12 L/min, oximeter after', s);
  s = mk('sob', 'copd'); acts(s, ['respond', 'probe', 'valve', 'tube:cannula', 'flow:up', 'take:cannula', 'puton']); alt('COPD: started at 1 L/min and stepped up', s);
  s = mk('snore', 'plain'); acts(s, ['valve', 'tube:nrb']); for (let i = 0; i < 9; i++) s.act('flow:up'); acts(s, ['fill', 'take:nrb', 'puton']); alt('snoring: oxygen on first, then the airway', s);
  s = mk('snore', 'plain'); acts(s, ['respond', 'tilt', 'take:npa' + s.pt.size.npa, 'measure', 'lube', 'insert']); alt('snoring: a nasal airway where an oral one would also do', s);
  s = mk('snore', 'plain'); acts(s, ['respond', 'take:opa80', 'measure', 'take:opa100', 'measure']); alt('snoring: measuring the wrong sizes before finding the right one', s);
  s = mk('snore', 'trauma'); acts(s, ['probe', 'respond', 'jaw']); alt('snoring after a fall: oximeter first', s);
  s = mk('vomit', 'side'); acts(s, ['suctionpower', 'take:suction', 'measure']); alt('gurgling: suction made ready before the turn', s);
  s = mk('vomit', 'side'); acts(s, ['logroll']); alt('gurgling: a log-roll where a plain roll would do', s);
  s = mk('vomit', 'heavy'); acts(s, ['side', 'suctionpower', 'take:suction', 'measure']); s.act('suckDown'); s.run(14); s.act('suckUp'); alt('gurgling: one long pass of 14 s', s);
  s = mk('seal', 'beard'); acts(s, ['duo', 'tilt']); alt('hard to seal: two hands from the start', s);
  s = mk('seal', 'noteeth'); acts(s, ['mask']); s.act('bag'); s.run(5); s.act('bag'); s.run(5); alt('hard to seal: two failed one-hand breaths first', s);
  s = mk('opioid', 'in'); acts(s, ['respond', 'pulse', 'tilt', 'take:opa' + s.pt.size.opa, 'measure', 'insert', 'valve', 'tube:bvm']); for (let i = 0; i < 9; i++) s.act('flow:up'); alt('overdose: airway and oxygen ready before the first breath', s);
  s = toHint(mk('opioid', 'im'), /Now naloxone/); acts(s, ['handover']); for (let i = 0; i < 4; i++) { s.act('bag'); s.run(5.5); } alt('overdose: bagging yourself for longer before the drug', s);
  s = mk('choke', 'severe'); acts(s, ['ask', 'thrusts', 'blows']); alt('choking: thrusts before back blows', s);
  s = mk('choke', 'severe'); acts(s, ['ask', 'thrusts', 'thrusts']); alt('choking: abdominal thrusts only', s);
  s = mk('choke', 'severe'); acts(s, ['ask', 'blows', 'chestthrusts']); alt('choking: chest thrusts in a patient who is not pregnant', s);
  s = toHint(mk('choke', 'severe'), /backup/); acts(s, ['compress', 'backup']); alt('choking, limp: compressions before the radio call', s);
  s = mk('sga', 'first'); acts(s, ['co2']); alt('supraglottic: CO2 adapter fitted before the tube', s);
  s = toHint(mk('sga', 'shallow'), /Listen/); acts(s, ['strap']); alt('supraglottic: strapped before listening', s);
  s = mk('tank', 'empty'); for (let i = 0; i < 3; i++) { s.act('bag'); s.run(5.5); } acts(s, ['handover', 'valve']); s.run(1); acts(s, ['handle', 'washer', 'spare', 'handle', 'valve']); alt('oxygen trouble: washer checked before the cylinders are changed', s);
  s = mk('tank', 'leak'); alt('oxygen trouble: leak fixed by following the guide', s);
  s = mk('check', 'keep'); acts(s, ['valve', 'valve', 'flow:up']); s.run(4); acts(s, ['flow:down']); alt('cylinder check: valve opened, read, closed and bled before writing', s);
  s = mk('check', 'swap'); s.act('decide:swap'); alt('cylinder check: decision ticked first, numbers after', s);
  s = mk('check', 'big'); acts(s, ['valve', 'fld:min', 'key:d' + String(s.task.min)[0], 'key:d' + String(s.task.min)[1], 'key:ok']); alt('cylinder check: minutes written before the pressure', s);
  s = mk('check', 'keep'); acts(s, ['valve', 'fld:psi']); for (const ch of String(s.task.psi0 + 50)) s.act('key:d' + ch); s.act('key:ok'); r = follow(s).score();
  check('cylinder check: a reading 50 psi off the needle is accepted', r.pct === 100 && s.sheet.psi === s.task.psi0 + 50, sum(r));
  s = mk('check', 'keep'); acts(s, ['valve', 'fld:min']); for (const ch of String(s.task.min + 1)) s.act('key:d' + ch); s.act('key:ok'); r = follow(s).score();
  check('cylinder check: a minute either side is accepted', lbl(r, /Minutes worked out/).got === 25, sum(r));
  s = mk('check', 'big'); acts(s, ['valve', 'fld:min']); for (const ch of String(wholeMinutes(s.task.psi0, 0.16, 10))) s.act('key:d' + ch); s.act('key:ok'); s.act('decide:swap'); r = toWant(s, 'finish').score();
  check('cylinder check: the wrong tank factor gives the wrong minutes, and the guide corrects it', s.sheet.min === s.task.min && s.sheet.decide === 'keep', sum(r));

  // ---------------------------------------------------------------- what each call checks
  console.log('\nWhat each call grades');
  const none = (id, v, t) => { const q = mk(id, v); q.run(t || 5); q.act('finish'); return q.score(); };
  for (const [sc, v] of cases) { const x = none(sc.id, v); check(`${tag(sc, v)}: finishing at once fails`, !x.pass && x.pct < 60, sum(x)); }
  r = none('check', 'swap'); check('cylinder check: nothing written scores 0 on gauge, minutes and decision', lbl(r, /Gauge read/).got === 0 && lbl(r, /Minutes/).got === 0 && lbl(r, /Keep or swap/).got === 0);
  s = follow(mk('check', 'keep')); acts(s, []); s = mk('check', 'keep'); toWant(s, 'finish'); s.act('valve'); s.act('finish'); r = s.score();
  check('cylinder check: valve left open loses the last line only', lbl(r, /Left closed/).got === 0 && r.pct === 85 && /left open/.test(lbl(r, /Left closed/).note), sum(r));
  s = mk('check', 'keep'); toWant(s, 'decide:keep'); acts(s, ['valve', 'flow:up']); s.run(4); acts(s, ['flow:down', 'handle', 'spare', 'washer', 'handle']); r = follow(s).score();
  check('cylinder check: a good cylinder swapped out loses half that line', lbl(r, /Good cylinder left/).got === 10 && r.pass, sum(r));
  s = toWant(mk('sob', 'severe'), 'fill'); acts(s, ['take:nrb', 'puton']); r = follow(s).score();
  check('short of breath: mask put on with a flat reservoir loses half that line', lbl(r, /Device ready/).got === 5 && r.pass, sum(r));
  s = mk('sob', 'severe'); acts(s, ['respond', 'probe', 'valve', 'tube:cannula', 'flow:up', 'flow:up', 'take:cannula', 'puton']); s.run(60); const stuckLow = s.pt.sat < 92; r = follow(s).score();
  check('short of breath, severe: a cannula cannot reach the target; the guide moves to the mask', stuckLow && s.on.dev === 'nrb' && r.pass && Math.round(s.pt.sat) >= 94, `${sum(r)} ${s.pt.sat.toFixed(0)}%`);
  for (const v of ['mild', 'severe', 'copd']) { const q = follow(mk('sob', v)), sat = Math.round(q.pt.sat), ok = v === 'copd' ? sat >= 88 && sat <= 92 : sat >= 94; check(`short of breath (${v}): ends on target with ${q.on.dev} at ${q.kit.flow} L/min`, ok && (v === 'severe' ? q.on.dev === 'nrb' && q.kit.flow === 15 : q.on.dev === 'cannula' && q.kit.flow === 2), sat + '%'); }
  for (const v of ['plain', 'trauma', 'gag']) { const q = follow(mk('snore', v)); check(`noisy breathing (${v}): ${v === 'trauma' ? 'jaw thrust' : 'head tilt'} and a ${v === 'gag' ? 'nasal' : 'oral'} airway of the measured size`, q.pt.head === (v === 'trauma' ? 'jaw' : 'tilt') && (v === 'gag' ? q.on.npa === q.pt.size.npa && !q.on.opa && q.lubed['npa' + q.pt.size.npa] : q.on.opa === q.pt.size.opa) && q.sound() === 'Quiet, easy'); }
  for (const v of ['side', 'trauma', 'heavy']) { const q = follow(mk('vomit', v)); check(`gurgling (${v}): ${v === 'trauma' ? 'log-rolled' : 'rolled'}, ${q.rec.passes.length} pass${q.rec.passes.length > 1 ? 'es' : ''} of 15 s or less, mouth clear`, q.rec.sideKind === (v === 'trauma' ? 'logroll' : 'side') && q.rec.passes.length === (v === 'heavy' ? 2 : 1) && q.rec.passMax <= 15 && q.pt.fluid < 0.1 && q.rec.passes[0].t0 <= NUM.suctionStartSec); }
  s = follow(mk('vomit', 'heavy')); check('gurgling (heavy): the patient breathes between the two passes', s.rec.passes[1].t0 - s.rec.passes[0].end >= NUM.suctionRestSec - 0.5, (s.rec.passes[1].t0 - s.rec.passes[0].end).toFixed(0) + ' s');
  for (const v of ['std', 'frail']) { const q = follow(mk('apnea', v)), d = q.rec.ints, avg = 60 / (d.reduce((a, x) => a + x, 0) / d.length); check(`not breathing (${v}): about ${Math.round(avg)} breaths a minute of about ${q.pt.vt} mL, oxygen at 15 on the bag`, avg >= 10 && avg <= 12.5 && q.breaths.every(b => b.kind === 'good') && near(q.breaths[0].lung, q.pt.vt * 0.75, 25) && near(q.lastBreath.lung, q.pt.vt, 25) && q.o2To('bvm') === 15, `${avg.toFixed(1)}/min, last breath ${q.lastBreath.lung} mL`); }
  check('not breathing (frail): the small patient gets the smaller breath', follow(mk('apnea', 'frail')).lastBreath.lung < follow(mk('apnea', 'std')).lastBreath.lung - 100);
  for (const v of ['beard', 'noteeth']) { const q = follow(mk('seal', v)); check(`hard to seal (${v}): ends with two hands on the mask and the chest rising`, q.mode2 === 'duo' && q.lastBreath.kind === 'good' && q.rec.leakSeen); }
  s = toHint(mk('seal', 'beard'), /Finish/); s.act('duo'); s.act('finish'); r = s.score(); check('B6: two-hand breaths given, one hand again at Finish: the two-person line is kept', lbl(r, /Two-person seal/).got === lbl(r, /Two-person seal/).pts && r.pct === 100, sum(r));
  s = mk('seal', 'beard'); acts(s, ['respond', 'pulse', 'tilt', 'take:opa' + s.pt.size.opa, 'measure', 'insert', 'mask']); for (let i = 0; i < 8; i++) { s.act('bag'); s.run(5.5); } s.act('finish'); r = s.score(); check('B6: never two hands on a leaking mask: the two-person line is lost', lbl(r, /Two-person seal/).got === 0 && s.rec.duoN === 0 && !r.pass, sum(r));
  for (const v of ['in', 'im', 'repeat']) { const q = follow(mk('opioid', v)); check(`slow breathing (${v}): ${v === 'repeat' ? 'two doses' : 'one dose'} by ${v === 'im' ? 'muscle' : 'nose'}, breaths before the drug, awake at the end`, q.rec.nalox.length === (v === 'repeat' ? 2 : 1) && q.rec.nalox[0].route === (v === 'im' ? 'im' : 'in') && q.breaths[0].t < q.rec.nalox[0].t && q.pt.avpu === 'V' && !q.on.opa && q.on.dev === 'nrb' && !q.mask && q.rr() >= 12); }
  s = follow(mk('opioid', 'repeat')); check('slow breathing (repeat): the second dose waits 3 minutes', s.rec.nalox[1].t - s.rec.nalox[0].t >= NUM.naloxRepeatSec, Math.round(s.rec.nalox[1].t - s.rec.nalox[0].t) + ' s');
  s = toHint(mk('opioid', 'in'), /Finish/); check('slow breathing: the oral airway came out within 10 s of the gag', s.rec.gagMax > 0 && s.rec.gagMax <= NUM.gagOkSec, s.rec.gagMax.toFixed(1) + ' s');
  s = toHint(mk('opioid', 'repeat'), /Second dose/); s.act('finish'); r = s.score(); check('slow breathing (repeat): stopping after one dose that did nothing is not a pass', !r.pass && lbl(r, /Naloxone, right dose/).got === 8, sum(r));
  for (const v of ['severe', 'pregnant']) { const q = follow(mk('choke', v)); check(`choking (${v}): blows, ${v === 'pregnant' ? 'chest' : 'abdominal'} thrusts, then compressions, look, sweep only when seen`, q.rec.sets.map(x => x.kind).join() === (v === 'pregnant' ? 'blows,chestthrusts' : 'blows,thrusts') && q.rec.comps.length === 2 && q.rec.blind === 0 && q.pt.fb === 0 && q.rec.tries.length === 1); }
  s = mk('choke', 'pregnant'); acts(s, ['ask', 'blows', 'thrusts']); r = follow(s).score(); check('choking (pregnant): abdominal thrusts lose most of that line', lbl(r, /Blows and thrusts/).got === 8 && r.pass, sum(r));
  s = follow(mk('choke', 'mild')); check('choking (mild): no hands on her, she coughs it out', s.rec.sets.length === 0 && s.rec.cough.length >= 1 && s.pt.fb === 0 && s.rec.fbOut >= 25);
  for (const v of ['first', 'shallow']) { const q = follow(mk('sga', v)), e = q.etco2(); check(`bag-mask failing (${v}): right size, lubricated, waveform seen, both lungs heard, strapped`, q.on.sga.size === q.pt.size.sga && q.on.sga.seated && q.on.strap && q.on.co2 && e.wave && e.v > 5 && q.rec.listen >= q.rec.seatT && q.rec.pauseMax <= NUM.pauseOkSec, `pause ${q.rec.pauseMax.toFixed(0)} s, EtCO2 ${e.v}`); }
  s = mk('sga', 'first'); { const wrong = s.pt.size.sga === 4 ? 5 : 4; acts(s, ['take:sga' + wrong, 'lube', 'takeout', 'insert']); s.act('bag'); s.run(2); check('bag-mask failing: the wrong size does not seat and does not ventilate', !s.on.sga.seated && s.lastBreath.kind === 'none'); r = follow(s).score(); check('... the guide has it changed for the right one', s.on.sga.size === s.pt.size.sga && r.pass, sum(r) + ' ' + lost(r)); }
  { const sizes = new Set(); for (let seed = 1; seed <= 30; seed++) sizes.add(mk('sga', 'first', { seed }).pt.size.sga); check('bag-mask failing: across seeds the patient needs size 3, 4 or 5', sizes.size === 3); }
  for (const v of ['empty', 'leak']) { const q = follow(mk('tank', v)); check(`oxygen trouble (${v}): breaths never stopped, supply fixed, washer checked`, q.rec.gapMax < 10 && !q.leaking() && q.kit.cyl.psi >= NUM.swapPsi && q.o2To('bvm') === 15 && q.rec.washerT != null && (v === 'empty' ? q.kit.cyl.id === 'B' : q.kit.cyl.id === 'A'), `gap ${q.rec.gapMax.toFixed(0)} s`); }
  s = mk('tank', 'empty'); for (let i = 0; i < 40 && s.kit.cyl.psi > 0; i++) { s.act('bag'); s.run(5.5); } const satOn = s.pt.sat; for (let i = 0; i < 16; i++) { s.act('bag'); s.run(5.5); }
  check('oxygen trouble: the cylinder runs dry mid-call, the bag still works, and SpO2 sags on room air', s.kit.cyl.psi === 0 && s.rec.failT != null && s.lastBreath.kind === 'good' && s.pt.sat < satOn - 4 && s.rec.gapMax < 10, `${satOn.toFixed(0)} to ${s.pt.sat.toFixed(0)}%`);
  r = follow(s).score(); check('... fixed late: the 3 minute line is lost, the call is still passed', lbl(r, /Fixed within 3 minutes/).got < 15 && r.pass, sum(r));
  s = mk('tank', 'leak'); acts(s, ['valve']); s.run(2); acts(s, ['handle', 'washer', 'handle', 'valve']); s.run(40); s.act('finish'); r = s.score();
  check('oxygen trouble: stopping the bag to fix the regulator costs the breathing line', lbl(r, /Breaths never stopped/).got < 30 && !r.pass, sum(r));

  // ---------------------------------------------------------------- the guide is honest
  console.log('\nThe guide and the score sheet agree');
  s = toWant(mk('check', 'swap'), 'decide:swap'); s.act('decide:keep'); let h = s.hint();
  check('a wrong decision is corrected, not waved through', h.want === 'decide:swap');
  s = toWant(mk('apnea', 'std'), 'bag'); for (let i = 0; i < 3; i++) { s.act('bag'); s.run(5.5); } s.run(125); follow(s, (q, x) => x.fin); h = s.hint();
  check('points lost for good: the guide says so instead of offering a clean Finish', h.fin && h.lost && /already lost/.test(h.t) && !s.wouldPass());
  s = toHint(mk('apnea', 'std'), /Finish/); check('a clean run: Finish is offered as a success, and the sheet agrees', s.hint().fin && !s.hint().lost && s.wouldPass());
  s = mk('snore', 'plain'); s.act('finish'); check('nothing more is offered once the call is over', s.hint() == null && s.act('tilt') == null);
  { const q = toHint(mk('vomit', 'side'), /Finish/), bad = q.score().items.filter(i => /never|was not|were not|No .* was|not measured|wrong size|still/.test(i.note)); check('a clean run has no line that reads like a miss', !bad.length, bad.map(i => i.note).join(' | ')); }
  { const bad = []; for (const [sc, v] of cases) { const x = follow(mk(sc.id, v)).score(); x.items.forEach(i => { if (/\b(never|was not|were not|not measured|wrong size|no oxygen|left open|left off)\b/i.test(i.note) && !/never (stopped|dropped|went over|fell)/i.test(i.note)) bad.push(tag(sc, v) + ': ' + i.note); }); } check('full-mark notes describe what happened, in every call', !bad.length, bad[0]); }
  { const bad = []; for (const [sc, v] of cases) { const x = none(sc.id, v, 3); x.items.forEach(i => { if (i.got === 0 && /^(You |Measured|Strapped|The mouth was clear|Backup was called)/.test(i.note) && !/^You (wrote|ticked|finished|left)/.test(i.note)) bad.push(tag(sc, v) + ': ' + i.label + ' / ' + i.note); }); } check('zero-mark notes never claim the step was done', !bad.length, bad[0]); }

  // ---------------------------------------------------------------- test mode and the platform row
  console.log('\nTest mode leaks nothing; scripted runs are not counted or saved');
  let pol = casePolicy({ mode: 'exam', scripted: false, v: 'copd', seed: 3 });
  check('Test: a variant and seed in the address are ignored', pol.variant === undefined && pol.seed === null);
  check('Test: the attempt is counted and saved', pol.track && pol.save);
  pol = casePolicy({ mode: 'guided', scripted: false, v: 'copd', seed: 3 });
  check('Practice: a shared link may choose the variant and seed', pol.variant === 'copd' && pol.seed === 3 && pol.track && pol.save);
  pol = casePolicy({ mode: 'exam', scripted: true, v: 'copd', seed: 3 });
  check('a scripted run may pin both, and is never counted or saved', pol.variant === 'copd' && pol.seed === 3 && !pol.track && !pol.save);
  pol = casePolicy({ mode: 'guided', scripted: true });
  check('scripted Practice is not counted or saved either', !pol.track && !pol.save && pol.seed === null);
  check('seed 0 is a seed', casePolicy({ mode: 'guided', seed: 0 }).seed === 0);
  SCENARIOS.forEach((sc, i) => {
    const c = callCard(sc, i + 1, 'exam'), words = (sc.name + ' ' + sc.teach + ' ' + sc.variants.join(' ')).toLowerCase().split(/[^a-z]+/).filter(w => w.length > 4 && !/^(check|breath|oxygen|patient|start|shift|first|before|point|breathing)$/.test(w));
    const leak = words.filter(w => (c.title + ' ' + c.line + ' ' + c.sub + ' ' + sc.task).toLowerCase().includes(w));
    check(`Test list, call ${i + 1}: "Call ${i + 1}" and the dispatch line only`, c.title === 'Call ' + (i + 1) && c.sub === '' && c.line === sc.line && !c.line.includes(sc.name), leak.join(','));
  });
  { const lines = new Set(SCENARIOS.filter(sc => sc.id !== 'check').map(sc => E.taskLine(sc, 'exam')));
    check('Test shows one and the same job line for every patient call', lines.size === 1 && [...lines][0].length < 70, [...lines].join(' | '));
    check('that line names no finding, device or drug', !/mouth|clear|spo2|chest|airway|oxygen|suction|naloxone|tube|cough|ventilat/i.test([...lines][0]), [...lines][0]);
    check('Practice keeps each call\'s own job line', SCENARIOS.every(sc => E.taskLine(sc, 'guided') === sc.task) && new Set(SCENARIOS.map(sc => sc.task)).size === SCENARIOS.length); }
  check('Practice list shows the name and the teaching point', callCard(SCENARIOS[2], 3, 'guided').title === 'Noisy breathing' && callCard(SCENARIOS[2], 3, 'guided').sub.length > 10);
  { const a = mk('snore', 'gag', { mode: 'exam' }), b = mk('snore', 'gag', { mode: 'guided' }); for (const q of [a, b]) acts(q, ['respond', 'take:opa' + q.pt.size.opa, 'measure', 'insert']); check('what you see and hear is the same in Test and Practice: nothing extra, nothing held back', a.says.join('|') === b.says.join('|') && a.says.length >= 3); }
  { const texts = new Set(); for (const [sc, v] of cases) { const q = mk(sc.id, v, { mode: 'exam' }); const R = rng(11 + sc.id.length); for (let i = 0; i < 60 && !q.over; i++) { const all = ['respond', 'pulse', 'tilt', 'look', 'mask', 'bag', 'valve', 'take:opa90', 'measure', 'insert', 'takeout', 'take:npa7', 'take:suction', 'suction', 'side', 'handover', 'duo', 'handle', 'washer', 'spare', 'listen', 'take:nrb', 'puton', 'fill', 'seat', 'sweep', 'cough', 'blows', 'compress', 'strap', 'co2']; const x = q.act(all[Math.floor(R() * all.length)]); if (x && x.text) texts.add(x.text); q.run(R() * 4); } q.says.forEach(t => texts.add(t)); }
    const bad = [...texts].filter(t => /\b(should|must|need to|instead|try |remember|correct|wrong|right size|target)\b/i.test(t));
    check(`Test: ${texts.size} different findings and refusals, none tells the learner what to do`, texts.size > 60 && !bad.length, bad.slice(0, 3).join(' | ')); }
  s = follow(mk('sob', 'copd', { seed: 5 })); let row = attemptRow(s, 'exam');
  check('attempt row: patient, mode, variant, letter, whole percent', row.patient === 'air:sob' && row.mode === 'exam' && row.comp === 'copd' && row.letter === 'A' && row.pct === 100 && row.passed === true);
  check('attempt row: lowest SpO2 is the real lowest of the run, a whole number 0 to 100', Number.isInteger(row.min_spo2) && row.min_spo2 === Math.round(s.rec.minSat) && row.min_spo2 >= 0 && row.min_spo2 <= 100 && row.min_spo2 < 88, String(row.min_spo2));
  check('attempt row: seconds and items', row.case_seconds === Math.round(s.t) && row.items.length === 6 && row.items.every(i => typeof i.label === 'string' && i.label.length <= 80));
  check('attempt row: exactly the nine fields the platform takes', Object.keys(row).sort().join() === 'case_seconds,comp,items,letter,min_spo2,mode,passed,patient,pct');
  row = attemptRow(follow(mk('check', 'big')), 'guided'); check('attempt row: no patient, so no SpO2 (cylinder check)', row.min_spo2 === null && row.patient === 'air:check' && row.mode === 'guided' && row.comp === 'big');
  row = attemptRow(follow(mk('sga', 'first')), 'guided'); check('attempt row: no SpO2 in cardiac arrest either', row.min_spo2 === null);
  row = attemptRow(mk('apnea', 'std'), 'anything'); check('attempt row: any other mode is saved as guided', row.mode === 'guided');
  s = mk('apnea', 'std'); s.run(400); row = attemptRow(s, 'exam'); check('attempt row: a failed call', row.letter === 'F' && row.passed === false && row.min_spo2 < 50 && row.min_spo2 >= 0);
  s = mk('check', 'keep'); s.t = 250000; row = attemptRow(s, 'exam'); check('attempt row: seconds are capped at 100000', row.case_seconds === 100000);
  check('attempt row: every variant name fits in 20 characters', cases.every(([sc, v]) => v.length <= 20) && cases.every(([sc, v]) => attemptRow(mk(sc.id, v), 'exam').comp === v));
  check('attempt row: letters are only A, B, C or F', cases.every(([sc, v]) => /^[ABCF]$/.test(attemptRow(mk(sc.id, v), 'exam').letter)));

  // ---------------------------------------------------------------- fuzz: detours, then the guide
  console.log('\nFuzz: random detours, then follow the guide to the end');
  const ACTS = ['valve', 'flow:up', 'flow:up', 'flow:down', 'tube:cannula', 'tube:nrb', 'tube:bvm', 'handle', 'washer', 'spare', 'take:cannula', 'take:nrb', 'take:opa80', 'take:opa90', 'take:opa100', 'take:npa6', 'take:npa7', 'take:npa8', 'take:sga3', 'take:sga4', 'take:sga5', 'take:suction', 'take:nalox', 'take:none', 'lube', 'fill', 'fillDown', 'fillUp', 'probe', 'suctionpower', 'backup', 'mask', 'duo', 'handover', 'bag', 'bag', 'bagDown', 'bagUp', 'co2', 'strap', 'respond', 'ask', 'tilt', 'jaw', 'neutral', 'look', 'measure', 'insert', 'seat', 'puton', 'takeoff', 'takeout', 'spray', 'inject', 'suction', 'suckDown', 'suckUp', 'sweep', 'pulse', 'listen', 'cough', 'blows', 'thrusts', 'chestthrusts', 'compress', 'side', 'logroll', 'supine', 'fld:psi', 'fld:min', 'key:d1', 'key:d5', 'key:d0', 'key:ok', 'key:clear', 'decide:keep', 'decide:swap', 'nonsense', 'take:nothing'];
  let runs = 0, falseFin = 0, noLine = 0, stuck = 0, dead = 0, threw = 0, shape = 0, lostN = 0, longLine = 0, first = '';
  for (let seed = 1; seed <= 60; seed++) for (const [sc, v] of cases) {
    const R = rng(seed * 7919 + sc.id.length * 31 + (v ? v.length : 0)), q = mk(sc.id, v, { seed, guided: seed % 2 === 0, mode: seed % 3 ? 'guided' : 'exam' }), trail = []; runs++;
    try {
      const nd = Math.floor(R() * 14);
      for (let i = 0; i < nd && !q.over; i++) { const a = ACTS[Math.floor(R() * ACTS.length)]; trail.push(a); q.act(a); q.run(R() * 7); }
      if (q.sq && q.sq.auto == null) q.act('bagUp'); if (q.busy && q.busy.hold) q.act(q.busy.kind === 'suction' ? 'suckUp' : 'fillUp');
      let g = 0, ref = 0;
      while (!q.over && g++ < 30000) {
        const x = q.hint(); if (!x || !x.t) { noLine++; first = first || `no line ${tag(sc, v)} seed ${seed}`; break; }
        if (x.t.length > 60) longLine++;
        if (x.fin && !x.lost && !q.score().pass) { falseFin++; first = first || `Finish offered while failing: ${tag(sc, v)} seed ${seed} after ${trail}`; }
        if (x.lost) lostN++;
        const y = applyHint(q, x); if (y && !y.ok && ++ref > 20) { dead++; first = first || `dead end ${tag(sc, v)} seed ${seed} [${x.t}] -> ${q.next(x)}: ${y.text} after ${trail}`; break; }
        q.run(y && y.ok ? 0.3 : x.want === 'speed' ? 3 : 0.3);
      }
      if (!q.over) { stuck++; first = first || `stuck ${tag(sc, v)} seed ${seed} at [${(q.hint() || {}).t}] after ${trail}`; }
      const x = q.score(), w = attemptRow(q, 'exam');
      if (!(Number.isInteger(x.pct) && x.pct >= 0 && x.pct <= 100 && /^[ABCF]$/.test(x.letter) && x.items.every(i => Number.isInteger(i.got) && i.got >= 0 && i.got <= i.pts && i.label.length <= 44 && i.note.length <= 150 && !/undefined|NaN|null/.test(i.note + i.label)) && (w.min_spo2 === null || (Number.isInteger(w.min_spo2) && w.min_spo2 >= 0 && w.min_spo2 <= 100)) && x.pass === (x.pct >= 80 && !x.crits.length) && (!x.crits.length || x.letter === 'F'))) { shape++; first = first || `bad sheet ${tag(sc, v)} seed ${seed}: ${JSON.stringify(x.items.find(i => /undefined|NaN|null/.test(i.note + i.label) || !Number.isInteger(i.got)) || x.pct)}`; }
    } catch (e) { threw++; first = first || `threw ${tag(sc, v)} seed ${seed} after ${trail}: ${e.stack.split('\n').slice(0, 2).join(' ')}`; }
  }
  check(`${runs} fuzzed runs: guide offers Finish while grade fails: 0`, falseFin === 0, first);
  check('guide has no line: 0', noLine === 0, first);
  check('guide dead-ends on a refused control: 0', dead === 0, first);
  check('runs the guide cannot bring to an end: 0', stuck === 0, first);
  check('exceptions: 0', threw === 0, first);
  check('malformed score sheets or attempt rows: 0', shape === 0, first);
  check('guide lines over 60 characters: 0', longLine === 0);
  check('the honest "points already lost" line is used, and only sometimes', lostN > 0 && lostN < runs * 0.25, `${lostN} of ${runs}`);
  { let bad = 0, n = 0, why = ''; const SAFE = ['probe', 'respond', 'look', 'listen', 'pulse', 'take:none', 'co2', 'backup', 'suctionpower'];
    for (let seed = 1; seed <= 12; seed++) for (const [sc, v] of cases) { if (sc.id === 'choke' || sc.id === 'check') continue; const R = rng(seed * 104729 + sc.id.length), q = mk(sc.id, v, { seed, guided: true }); n++;
      let g = 0; while (!q.over && g++ < 40000) { const x = q.hint(); if (x && !x.wait && R() < 0.12) { q.act(SAFE[Math.floor(R() * SAFE.length)]); q.run(0.2); continue; } if (!x || x.wait) { q.run(0.5); continue; } q.run(8); const x2 = q.hint(); if (x2 && !x2.wait) applyHint(q, x2); }
      const y = q.score(); if (!y.pass || y.crits.length) { bad++; why = why || `${tag(sc, v)} seed ${seed} ${sum(y)} ${lost(y)}`; } }
    check(`${n} Practice runs with harmless extra checks thrown in, 8 s a click: all pass, none critical`, bad === 0, why); }


  // ================================================================ regression tests for the review findings (B1..B6, S1..S14, N1..N5, P1..P12)
  const fs = require('fs'), path = require('path');
  const SRC = n => fs.readFileSync(path.join(__dirname, '..', n), 'utf8');
  const JS = SRC('airwaylab.js'), CSS = SRC('airwaylab.css'), HTML = SRC('airwaylab.html');
  // A small script language for scripted runs: 'wait:5', 'squeeze:1' (press, hold, let go), 'suck:9', 'flowto:15', 'bags:6@5.5', 'use:opa90:measure', 'until:<expression on s>'.
  const settle = (q, cap = 60) => { let n = 0; while (!q.over && (q.sq || (q.busy && q.busy.until != null)) && n++ < cap * 10) q.step(0.1); };
  const doA = (q, a) => {
    if (q.over) return null; if (typeof a === 'function') return a(q); let m;
    if ((m = /^wait:(\d+(\.\d+)?)$/.exec(a))) { q.run(+m[1]); return null; }
    if ((m = /^squeeze:(\d+(\.\d+)?)$/.exec(a))) { const x = q.act('bagDown'); if (x && x.ok) { q.run(+m[1]); q.act('bagUp'); } return x; }
    if ((m = /^suck:(\d+(\.\d+)?)$/.exec(a))) { const x = q.act('suckDown'); if (x && x.ok) { q.run(+m[1]); q.act('suckUp'); } return x; }
    if ((m = /^flowto:(\d+)$/.exec(a))) { let g = 0; while (q.kit.flow !== +m[1] && g++ < 20) q.act(q.kit.flow < +m[1] ? 'flow:up' : 'flow:down'); return { ok: q.kit.flow === +m[1] }; }
    if ((m = /^bags:(\d+)(?:@(\d+(\.\d+)?))?$/.exec(a))) { const n = +m[1], gap = m[2] ? +m[2] : 5.5; for (let i = 0; i < n && !q.over; i++) { const t0 = q.t; q.act('bag'); settle(q); q.run(Math.max(0, gap - (q.t - t0))); } return null; }
    if ((m = /^holds:(\d+)@(\d+(\.\d+)?)$/.exec(a))) { for (let i = 0; i < +m[1] && !q.over; i++) { q.act('bagDown'); q.run(+m[2]); q.act('bagUp'); q.run(5.5 - +m[2]); } return null; }
    if ((m = /^use:(\w+):(\w+)$/.exec(a))) { if (q.hand !== m[1]) q.act('take:' + m[1]); const x = q.act(m[2]); settle(q); return x; }
    if ((m = /^until:(.+)$/.exec(a))) { const f = new Function('s', 'return ' + m[1]); let n = 0; while (!q.over && !f(q) && n++ < 9000) q.step(0.1); return null; }
    const x = q.act(a); settle(q); return x;
  };
  const play = (id, v, list, o) => { o = o || {}; const q = new AirSim(id, { seed: o.seed == null ? 1 : o.seed, variant: v, mode: o.mode || 'exam', guided: !!o.guided }); for (const a of list) doA(q, a); if (!q.over && o.finish !== false) q.act('finish'); return q; };
  const NRB = ['valve', 'tube:nrb', 'flowto:15', 'fill', 'use:nrb:puton'], NRB2 = ['mask', ...NRB], BO2 = ['valve', 'tube:bvm', 'flowto:15'], CAN = f => ['valve', 'tube:cannula', 'flowto:' + f, 'use:cannula:puton'];
  const SAT = 'until:s.spo2()>=94&&s.pt.sat>=94';
  const szOf = (id, v, seed) => new AirSim(id, { seed: seed || 1, variant: v }).pt.size;
  const opaOf = (id, v, d) => 'opa' + (szOf(id, v).opa + (d || 0)), npaOf = (id, v) => 'npa' + szOf(id, v).npa;
  const note = (x, re) => (lbl(x, re) || { note: 'no such line' }).note;
  const fails = x => !x.pass && (x.crits.length > 0 || x.pct < 80);
  const says = (q, re) => q.says.some(l => re.test(l));

  // ---------------------------------------------------------------- B1
  console.log('\nB1: press and hold about a second is a good breath on every patient');
  const VENT = cases.filter(([sc, v]) => ['apnea', 'seal', 'opioid', 'choke', 'sga', 'tank'].includes(sc.id) && !(sc.id === 'choke' && v === 'mild'));
  // Follow the Practice guide, but squeeze the bag by hand: press, hold (with a human's unsteadiness), let go.
  const holdRun = (id, v, seed, hold, jitter) => {
    const q = mk(id, v, { seed, mode: 'guided', guided: true }), R = rng(seed * 7919 + Math.round(hold * 100)); let g = 0;
    const gauss = () => { let u = 0; for (let i = 0; i < 6; i++) u += R(); return (u - 3) / 0.707; };
    while (!q.over && g++ < 30000) {
      const h = q.hint(); if (!h) break; if (h.wait || !h.want) { q.step(0.1); continue; } q.run(0.5); const k = q.hint(); if (!k || k.wait || !k.want) continue; const w = q.next(k);
      if (w === 'bag') { const d = Math.max(0.15, hold + jitter * gauss()), x = q.act('bagDown'); if (x && x.ok) { q.run(Math.round(d * 10) / 10); q.act('bagUp'); } } else q.act(w);
    }
    return q;
  };
  { const kgs = new Set(); for (let seed = 1; seed <= 6; seed++) kgs.add(mk('sga', 'first', { seed }).pt.kg); check('B1: the airway-tube seeds used below cover the 45 kg and the 105 kg patient', kgs.has(45) && kgs.has(105), [...kgs].join()); }
  for (const jitter of [0, 0.15]) for (const hold of [0.6, 0.8, 1.0, 1.2, 1.5]) {
    const mid = hold >= 0.8 && hold <= 1.2, bad = []; let n = 0, low = 100, full = 0;
    for (const [sc, v] of VENT) for (let seed = 1; seed <= 6; seed++) { const q = holdRun(sc.id, v, seed, hold, jitter), x = q.score(); n++; low = Math.min(low, x.pct); if (x.pct === 100) full++; if (!x.pass || !q.over || q.over.reason !== 'done' || (mid && x.pct !== 100)) bad.push(`${tag(sc, v)} seed ${seed}: ${sum(x)} ${q.over ? q.over.reason : 'not over'} ${lost(x)}`); }
    check(`B1: guide followed, bag held ${hold.toFixed(1)} s${jitter ? ' ± 0.15 s' : ''}: ${n} runs on every bag call, variant and weight ${mid ? 'score 100%' : 'pass'}`, !bad.length, `${full}/${n} at 100%, lowest ${low}%${bad.length ? ' | ' + bad[0] : ''}`);
  }
  for (const [id, v, seed] of [['apnea', 'frail', 1], ['apnea', 'std', 1], ['sga', 'first', 1], ['sga', 'first', 5], ['opioid', 'in', 1], ['tank', 'empty', 1]]) {
    const q = id === 'sga' ? follow(mk(id, v, { seed }), (z, x) => !!(z.on.sga && z.on.sga.seated) && x.want === 'bag') : toWant(mk(id, v, { seed }), 'bag'), kinds = [0.3, 0.6, 0.8, 1.0, 1.2, 1.6, 2.0, 2.7].map(h => { squeeze(q, h, 5); return q.lastBreath.kind; });
    check(`B1: ${id}:${v} (${q.pt.kg} kg): 0.3 s is too little, 0.6 to 1.6 s good, 2 s too big`, kinds[0] !== 'good' && kinds.slice(1, 6).every(k => k === 'good') && kinds[6] === 'big' && kinds[7] === 'big' && q.rec.fullN === 1, kinds.join(' '));
  }
  check('B1: a hold is graded by time alone: the same classes for every patient', ['short', 'std', 'std', 'std', 'long', 'full'].join() === [0.4, 0.6, 1.0, 1.6, 2.0, 2.6].map(x => mk('apnea', 'frail').squeezeClass(x)).join() && NUM.squeezeGoodSec.join() === '0.6,1.6');
  s = toWant(mk('apnea', 'frail', { guided: true, mode: 'guided' }), 'bag'); s.act('bagDown'); s.run(0.3);
  { const c1 = s.chest(), l1 = s.lift(), h1 = s.hint().t; s.run(0.5); const c2 = s.chest(), l2 = s.lift(), h2 = s.hint().t; s.run(1.2); const c3 = s.chest(), l3 = s.lift(), h3 = s.hint().t; s.act('bagUp'); const rest = s.hint().t; toWant(s, 'bag'); const after = s.hint().t;
    check('B1: the chest answers during the hold: "Rising", then "Risen", then "Too high"', c1 === 'Rising' && c2 === 'Risen' && c3 === 'Too high' && l1 > 0.2 && l2 > l1 && l3 > l2 * 1.3, `${c1} ${l1.toFixed(2)} / ${c2} ${l2.toFixed(2)} / ${c3} ${l3.toFixed(2)}`);
    check('B1: the guide talks you through the hold', /Hold\. Watch the chest/.test(h1) && /Let go/.test(h2) && /Too much air/.test(h3), `${h1} / ${h2} / ${h3}`);
    check('B1: after a breath that was too big the guide says how to fix it', /Too much air/.test(rest) && /Shorter squeeze\. Stop when the chest lifts\./.test(after) && s.lastBreath.kind === 'big', rest + ' / ' + after); }
  { const bad = []; for (const [sc, v] of VENT) { if (sc.id === 'choke') continue; const q = follow(mk(sc.id, v)); q.breaths.filter(b => b.by === 'partner').forEach(b => { if (b.kind !== 'good') bad.push(`${tag(sc, v)} ${b.kind} ${b.out}`); }); }
    check('B1: the partner always gives a standard breath that lifts the chest', !bad.length, bad[0]); }
  s = toWant(mk('apnea', 'std'), 'bag'); for (let i = 0; i < 3; i++) squeeze(s, 1.6, 3.9); r = s.act('handover'); s.run(12);
  check('B1: the partner does not copy the size of your breaths', r.ok && s.breaths.filter(b => b.by === 'partner').length >= 2 && s.breaths.filter(b => b.by === 'partner').every(b => b.kind === 'good' && Math.abs(b.out - s.stdOut()) < 1));
  { const m = /const RISE = ([\d.]+)/.exec(JS); check('B1: the drawn chest lifts at least three times as far as before (0.085 of its height)', !!m && +m[1] >= 3 * 0.085 && /sim\.lift\(\)/.test(JS) && /RISE \* clamp\(rise/.test(JS), m && m[1]); }
  check('B1 / S13: seal and choke: the first one-hand breath leaks by design, then 0.8 s holds are good', (() => { const q = toWant(mk('seal', 'beard'), 'bag'); squeeze(q, 0.8, 4); const first = q.lastBreath.kind; q.act('duo'); squeeze(q, 0.8, 4); return first === 'poor' && q.lastBreath.kind === 'good'; })());

  // the guide at every reading speed, on six seeds
  for (const per of [0.5, 3, 10, 30, 60]) {
    const bad = []; let n = 0; for (const [sc, v] of cases) for (let seed = 1; seed <= 6; seed++) { const q = slow(sc.id, v, per, true, seed), x = q.score(); n++; if (x.pct !== 100 || !q.over || q.over.reason !== 'done') bad.push(`${tag(sc, v)} seed ${seed}: ${sum(x)} ${q.over ? q.over.reason : 'not over'} ${lost(x)}`); }
    check(`B1 / B4: Practice guide followed at ${per} s a step, seeds 1 to 6: 100% in all ${n} runs`, !bad.length, bad.slice(0, 2).join(' | '));
  }

  // ---------------------------------------------------------------- B2
  console.log('\nB2: good breaths with the airway opened by hand never make the patient vomit');
  for (const [name, open] of [['head tilt', ['tilt']], ['jaw thrust', ['jaw']], ['head tilt, two hands on the mask', ['tilt', 'duo']]]) for (const v of ['std', 'frail']) {
    const q = play('apnea', v, ['respond', 'pulse', ...open, ...BO2, 'mask', 'probe', 'bags:33@5.5']), x = q.score();
    check(`B2: apnea:${v}, ${name}, no oral or nasal airway, 3 minutes at 11 a minute: no vomit, a pass`, q.rec.regurg == null && q.pt.stomach < 1 && q.pt.fluid === 0 && x.pass && !x.crits.length && lbl(x, /Right oral or nasal airway/).got === 0 && x.pct >= 90, `${sum(x)} stomach ${Math.round(q.pt.stomach)} mL`);
  }
  s = play('apnea', 'std', ['respond', 'pulse', 'tilt', ...BO2, 'mask', 'holds:33@1'], { finish: false });
  check('B2: the same by hand, 1 s holds for 3 minutes: no air in the stomach', s.rec.regurg == null && s.pt.stomach < 1 && s.rec.goodN === 33, `stomach ${Math.round(s.pt.stomach)} mL, good ${s.rec.goodN}`);
  for (const v of ['in', 'repeat']) { const q = play('opioid', v, ['respond', 'pulse', 'tilt', 'mask', 'bags:4', 'handover', ...BO2, 'probe', 'use:nalox:spray', ...(v === 'repeat' ? ['until:s.t-s.rec.nalox[0].t>=180', 'use:nalox:spray'] : []), 'until:s.pt.opioid<0.1', 'handover', 'mask', 'tube:nrb', 'fill', 'use:nrb:puton', SAT]), x = q.score();
    check(`B2: opioid:${v} with no oral or nasal airway: a missed item (5 marks), never a vomit`, q.rec.regurg == null && x.pct === 95 && x.letter === 'A' && lbl(x, /Right oral or nasal airway/).got === 0 && lbl(x, /Right oral or nasal airway/).pts === 5, sum(x) + ' ' + lost(x)); }
  s = play('apnea', 'std', ['tilt', 'mask', 'squeeze:2', 'wait:3'], { finish: false }); check('B2: a breath that is too big puts air in the stomach', s.pt.stomach > 50 && s.rec.gasBig > 0, Math.round(s.pt.stomach) + ' mL');
  s = play('apnea', 'std', ['mask', 'bags:5'], { finish: false }); check('B2: so does bagging with the airway not opened, and the partner says so', s.pt.stomach > 50 && s.rec.gasShut > 0 && says(s, /Partner: "The belly is swelling\."/), Math.round(s.pt.stomach) + ' mL');
  s = play('apnea', 'std', ['tilt', 'mask', 'bags:8@3.5'], { finish: false }); check('B2: so does bagging at 16 a minute or faster', s.pt.stomach > 20 && s.rec.gasFast > 0 && s.rec.gasBig < 1, Math.round(s.pt.stomach) + ' mL');
  s = play('apnea', 'std', ['tilt', 'mask', 'bags:12@5.5'], { finish: false }); check('B2: at 11 a minute with the head tilted: none', s.pt.stomach < 1 && s.rec.regurg == null);
  s = toWant(mk('apnea', 'std'), 'handover'); s.act('handover'); s.run(8); s.pt.fluid = 1; s.run(8);
  { const n1 = s.breaths.length; s.run(12); check('B2: vomit in the mouth: the partner stops and says why, and does not bag through it', s.mode2 === 'solo' && !s.mask && says(s, /Partner: "Vomit in the mouth\. I have stopped bagging\."/) && s.breaths.length === n1 && s.rec.asp === 0, [...s.says].slice(-2).join(' / ')); }
  s = toWant(mk('apnea', 'std'), 'handover'); s.act('handover'); s.run(6); s.act('neutral'); s.run(30);
  check('B2: the head let go while the partner bags: the partner says the belly is swelling', says(s, /Partner: "The belly is swelling\."/), [...s.says].slice(-3).join(' / '));

  // ---------------------------------------------------------------- B3
  console.log('\nB3: after any one wrong action in Practice the guide leads back');
  s = toWant(mk('apnea', 'std'), 'handover'); s.act('mask'); h = s.hint();
  check('B3: mask lifted just before the handover: the guide asks for the mask, not the partner', s.next(h) === 'mask', h.t);
  s = toWant(mk('apnea', 'std'), 'handover'); acts(s, ['side']); r = s.act('handover');
  check('B3: the partner will not take a mask that cannot seal (patient on the side), and says why', r.ok === false && /Partner: "I can't bag like this\. She is not on her back\."/.test(r.text), r.text);
  s = toWant(mk('apnea', 'std'), 'handover'); acts(s, ['side']); h = s.hint();
  check('B3: patient rolled on the side mid-call: the guide rolls her back before the mask', /back/i.test(h.t) && ['supine', 'back'].some(w => String(s.next(h)).includes(w)), h.t + ' -> ' + s.next(h));
  r = follow(s).score(); check('... and the head tilt is asked for again; the call is still passed', s.pt.head !== 'neutral' && r.pass && s.over.reason === 'done', sum(r) + ' ' + lost(r));
  s = toHint(mk('choke', 'severe'), /compressions/i); acts(s, ['side']); h = s.hint();
  check('B3: choking patient put on her side: onto her back first, then compressions', /back/i.test(h.t) && s.next(h) !== 'compress', h.t);
  r = follow(s).score(); check('... and the call can still be won', r.pass && s.over.reason === 'done', sum(r) + ' ' + lost(r));
  s = mk('sga', 'first'); { const wrong = s.pt.size.sga === 4 ? 5 : 4; acts(s, ['take:sga' + wrong, 'lube', 'takeout', 'insert']); h = s.hint(); check('B3: the wrong airway tube comes out first', s.next(h) === 'takeout', h.t); }
  s = toHint(mk('snore', 'plain'), /Oral airway/); acts(s, ['take:sga4', 'lube', 'insert']); h = s.hint();
  check('B3: an airway tube pushed in where none is called for comes out first', !s.on.sga || s.next(h) === 'takeout', h.t);
  s = toWant(mk('tank', 'empty'), 'handover'); s.act('tube:bvm'); r = follow(s).score();
  check('B3: oxygen tube pulled off the bag: the guide has it put back', r.pass && s.kit.tube === 'bvm' && s.over.reason === 'done', sum(r) + ' ' + lost(r));
  s = toWant(mk('tank', 'leak'), 'handover'); s.kit.cyl.psi = 0; s.kit.spare.psi = 140; { let n = 0, g = 0; while (!s.over && g++ < 400) { const x = s.hint(); if (!x) break; if (x.wait || !x.want) { s.step(0.1); continue; } if (s.next(x) === 'spare') n++; s.act(s.next(x)); settle(s); }
    check('B3: both cylinders nearly empty: the guide changes over once at most, then ends on an honest line', n <= 1 && !!s.over, `${n} changes, over ${!!s.over}`); }
  // one wrong action at every step of every call: the full sweep
  { const KIT = ['valve', 'flow:up', 'flow:down', 'tube:cannula', 'tube:nrb', 'tube:bvm', 'handle', 'washer', 'spare', 'lube', 'fill', 'probe', 'suctionpower', 'backup', 'mask', 'duo', 'handover', 'bag', 'co2', 'strap', 'take:none', 'decide:keep', 'decide:swap'];
    const WRONG = [...KIT, ...Object.keys(ITEMS).map(i => 'take:' + i), ...Object.values(ZONES).flatMap(z => z.acts)];
    const COMBO = { 'opa-in': q => ['take:opa' + q.pt.size.opa, 'insert'], 'opa-wrong': q => ['take:opa' + (q.pt.size.opa === 90 ? 100 : 90), 'insert'], 'npa-dry': q => ['take:npa' + q.pt.size.npa, 'insert'], 'sga-wrong': q => ['take:sga' + (q.pt.size.sga === 4 ? 5 : 4), 'lube', 'insert'], 'nrb-dry': () => ['take:nrb', 'puton'], 'can-on': () => ['take:cannula', 'puton'],
      'suck-long': () => ['suctionpower', 'take:suction', 'suckDown', 'wait22', 'suckUp'], 'suck-deep': () => ['suctionpower', 'take:suction', 'suction'], 'nalox': q => (q.kit.nalox ? ['take:nalox', q.kit.nalox.route === 'in' ? 'spray' : 'inject'] : []), 'big-breath': () => ['bagDown', 'wait2.7', 'bagUp'], 'fast3': () => ['bag', 'wait1.2', 'bag', 'wait1.2', 'bag', 'wait1.2'], 'flow25': () => Array(10).fill('flow:up'), 'wait30': () => ['wait30'], 'wait60': () => ['wait60'] };
    const doActs = (q, list) => { for (const a of list || []) { if (q.over) break; if (a.startsWith('wait')) q.run(+a.slice(4)); else { q.act(a); if (a !== 'suckDown' && a !== 'bagDown') settle(q); } } };
    const st = { runs: 0, pass: 0, lost: 0, falseFin: 0, stuck: 0, refused: 0, nohint: 0, time: 0, arrest: 0 }; let ex = '';
    const one = (id, v, seed, at, wrong, name) => {
      const q = mk(id, v, { seed, mode: 'guided', guided: true }); let k = 0, g = 0, lostShown = false, bad = '';
      while (!q.over && g++ < 3000 && k < at) { const x = q.hint(); if (!x) break; if (x.wait || !x.want) { q.step(0.1); continue; } q.run(0.5); const y = q.hint(); if (!y || y.wait || !y.want) continue; q.act(q.next(y)); k++; }
      if (q.over || k < at) return false;
      settle(q); doActs(q, typeof wrong === 'string' ? [wrong] : (q.pt ? wrong(q) : ['wait30']));
      g = 0; let ref = 0;
      while (!q.over && g++ < 4000) {
        const x = q.hint(); if (!x) { bad = 'nohint'; break; } if (x.lost) lostShown = true;
        if (x.wait || !x.want) { let n = 0; const key = x.t; while (!q.over && n++ < 3000) { q.step(0.1); const y = q.hint(); if (!y || !(y.wait || !y.want) || y.t !== key) break; } if (n >= 3000) { bad = 'stuck'; break; } continue; }
        q.run(0.5); if (q.over) break; const y = q.hint(); if (!y) break; if (y.lost) lostShown = true; if (y.wait || !y.want) continue;
        const w = q.next(y), z = q.act(w); if (!z || !z.ok) { if (!y.lost) bad = bad || 'refused'; if (++ref > 30) { bad = 'stuck'; break; } }
      }
      if (!q.over && !bad) bad = 'stuck';
      const x = q.score(); st.runs++;
      if (bad) { st[bad]++; ex = ex || `${bad}: ${id}:${v} seed ${seed} ${name} at press ${at} [${(q.hint() || {}).t}]`; }
      if (x.reason === 'time') { st.time++; ex = ex || `time-out: ${id}:${v} seed ${seed} ${name} at press ${at}`; }
      if (x.reason === 'arrest') { st.arrest++; ex = ex || `arrest: ${id}:${v} seed ${seed} ${name} at press ${at}`; }
      if (x.pass) st.pass++; else if (x.reason === 'done') { if (lostShown) st.lost++; else { st.falseFin++; ex = ex || `Finish offered with no lost line: ${id}:${v} seed ${seed} ${name} at press ${at} ${sum(x)}`; } }
      return true;
    };
    for (const [sc, v] of cases) for (const seed of [1, 5]) for (let at = 0; at < 60; at++) { let any = false; for (const w of WRONG) any = one(sc.id, v, seed, at, w, w) || any; for (const c in COMBO) any = one(sc.id, v, seed, at, COMBO[c], c) || any; if (!any) break; }
    const det = `${st.runs} runs: ${st.pass} pass, ${st.lost} end on the honest "points already lost" line`;
    check('B3: one wrong action at every step of every call (seeds 1 and 5): no arrest', st.arrest === 0, det + ' | ' + ex);
    check('B3: ... no dead end and no step the guide cannot get past', st.stuck === 0 && st.nohint === 0, ex);
    check('B3: ... no time-out', st.time === 0, ex);
    check('B3: ... the guide never points at a control that refuses (unless the lost line is showing)', st.refused === 0, ex);
    check('B3: ... Finish is never offered on a failing run without the lost line', st.falseFin === 0, ex);
    check('B3: ... and at least 99% of single slips are fully recovered', st.pass >= st.runs * 0.99 && st.runs > 50000, det);
  }

  // ---------------------------------------------------------------- B4
  console.log('\nB4: a human pace in Test, and no marks lost for steps that were not needed');
  const TABS = { valve: 'o2', flow: 'o2', handle: 'o2', washer: 'o2', spare: 'o2', fill: 'o2', mask: 'bag', bag: 'bag', duo: 'bag', handover: 'bag', co2: 'bag', strap: 'bag', suctionpower: 'air', lube: 'air', probe: 'air', backup: 'air' };
  const tabOf = n => { const b = n.split(':')[0], x = n.split(':')[1]; if (b === 'tube') return x === 'bvm' ? 'bag' : 'o2'; if (b === 'take') return x === 'cannula' || x === 'nrb' ? 'o2' : 'air'; return TABS[b] || null; };
  // A learner who knows the right order and works at a human pace in Test: `pace` seconds a tap, two taps for anything on the patient (the first opens that place), one more to change tab.
  const human = (id, v, seed, pace) => {
    const q = mk(id, v, { seed, mode: 'exam', guided: false }); let tab = q.mask || (q.on && q.on.sga) ? 'bag' : 'o2', last = null, g = 0;
    q.run(5);                                            // reads the scene first
    while (!q.over && g < 600) {
      const x = q.hint(); if (!x) break; if (x.wait || !x.want) { q.step(0.1); continue; }
      const n = q.next(x), base = n.split(':')[0], z = zoneOf(base), t = z ? null : tabOf(n);
      const d = base === 'bag' ? 0 : n === last && (base === 'flow' || base === 'key') ? 0.4 : pace * (1 + (z ? 1 : 0) + (t && t !== tab ? 1 : 0)); if (base !== 'bag' && t) tab = t;
      const tEnd = q.t + d, tReach = z ? q.t + d - pace : null; let reached = false;
      while (!q.over && q.t < tEnd - 1e-9) {
        if (tReach != null && !reached && q.t >= tReach - 1e-9) { reached = true; q.act('reach:' + z); }
        if (q.mode2 !== 'partner' && (q.mask || q.on.sga) && q.needVent() && !q.busy && !q.sq && (!q.lastBreath || q.t - q.lastBreath.t >= 5.5)) q.act('bag');   // alone on the bag, the learner keeps the beat
        q.step(0.1);
      }
      if (q.over) break; while (q.sq || (q.busy && q.busy.until != null)) q.step(0.1);
      const y = q.hint(); if (!y || y.wait || !y.want) continue; const m = q.next(y); q.act(m); last = m; g++;
    }
    return q;
  };
  for (const pace of [3, 4, 5, 6]) {
    const bad = []; let n = 0; for (const [sc, v] of cases) for (let seed = 1; seed <= 6; seed++) { const q = human(sc.id, v, seed, pace), x = q.score(); n++; if (x.pct !== 100 || !q.over || q.over.reason !== 'done') bad.push(`${tag(sc, v)} seed ${seed}: ${sum(x)} ${lost(x)}`); }
    check(`B4: the right order at ${pace} s a tap in Test: 100% in every variant, seeds 1 to 6 (${n} runs)`, !bad.length, bad.slice(0, 2).join(' | '));
  }
  s = mk('apnea', 'std'); s.run(12); s.act('respond'); check('B4: the no-breath clock starts at the first hand on the patient', near(s.rec.t0, 12, 0.11), String(s.rec.t0));
  s = mk('apnea', 'std'); s.run(12); s.act('reach:head'); check('B4: reaching for the patient (opening a place on the body) counts as that first hand', near(s.rec.t0, 12, 0.11));
  s = mk('apnea', 'std'); s.run(12); s.act('valve'); s.act('tube:bvm'); s.run(20); check('B4: nobody touches the patient: the clock starts 20 s after the call does', s.rec.t0 === NUM.startGraceSec);
  s = play('apnea', 'std', ['respond', 'pulse', 'tilt', ...BO2, 'use:opa80:measure', 'use:' + opaOf('apnea', 'std') + ':measure', 'insert', 'wait:45', 'mask', 'bags:12', 'probe', SAT]); r = s.score();
  check('B4: airway and oxygen made ready first, first breath about 75 s in: full marks', r.pct === 100, sum(r) + ' ' + lost(r) + ' | ' + note(r, /Never left/));
  s = play('vomit', 'side', ['side', 'wait:50', 'look', 'respond', 'probe', ...NRB, SAT]); r = s.score();
  check('B4: vomit drains on the side and the mouth is clear with no suction: the three suction lines are full, with an honest note', s.rec.passes.length === 0 && s.pt.fluid < 0.1 && ['Suction within', 'Catheter measured', 'No suction pass over'].every(k => { const i = r.items.find(z => z.label.startsWith(k)); return i && i.got === i.pts && /not needed|without suction|drained/i.test(i.note); }), lost(r) + ' | ' + note(r, /Suction within/));
  s = play('choke', 'mild', ['ask', 'until:s.pt.fb===0', 'probe', 'wait:8']); r = s.score();
  check('B4: mild choking: asked, stayed close, hands off, never tapped "keep coughing": full marks', r.pct === 100 && lbl(r, /Encouraged to cough/).got === lbl(r, /Encouraged to cough/).pts, sum(r) + ' ' + lost(r));
  check('B4: ... and she does not clear before 40 s', s.rec.fbOut >= NUM.chokeClearSec, String(s.rec.fbOut));
  s = play('choke', 'mild', ['wait:10'], {}); r = s.score(); check('B4: walking away at 10 s earns no "stayed" marks', !r.pass && lbl(r, /Stayed until it cleared/).got === 0, sum(r));
  { const gagAt = pace => { const q = toHint(mk('snore', 'gag', { mode: 'exam' }), /nasal airway/); acts(q, ['take:opa' + q.pt.size.opa, 'insert']); q.run(pace); q.act('reach:mouth'); q.run(pace); acts(q, ['takeout']); return q; };
    const a = gagAt(8), b = gagAt(12);
    check('B4: the gag is timed from the gag to the first tap towards the mouth: 8 s to reach, 8 more to pull it out, is in time', a.rec.gagMax <= NUM.gagOkSec && near(a.rec.gagMax, 8, 0.6) && follow(a).score().pct === 100, a.rec.gagMax.toFixed(1) + ' s');
    check('B4: ... 12 s before the hand even moves is late', b.rec.gagMax > NUM.gagOkSec && lbl(follow(b).score(), /first gag/).got < 20, b.rec.gagMax.toFixed(1) + ' s'); }

  // ---------------------------------------------------------------- B5
  console.log('\nB5: unsafe runs fail, or cannot reach an A, each with a plain reason');
  const unsafe = (name, q, re, noteRe, opt) => { const x = q.score(), i = lbl(x, re); check(`B5: ${name}: ${opt === 'noA' ? 'cannot reach an A' : 'fails'}`, (opt === 'noA' ? x.letter !== 'A' && x.pct <= NUM.capPct : fails(x)) && !!i && i.got < i.pts && (!noteRe || noteRe.test(i.note)), `${sum(x)} | ${i ? i.label + ': ' + i.note : 'no line ' + re}`); return x; };
  const CK = (psi, min) => ['valve', 'fld:psi', ...String(psi).split('').map(d => 'key:d' + d), 'key:ok', 'fld:min', ...String(min).split('').map(d => 'key:d' + d), 'key:ok'];
  unsafe('cylinder judged "swap" and left in service', play('check', 'swap', [...CK(700, 5), 'decide:swap', 'valve', 'flow:up', 'wait:3', 'flow:down']), /Cylinder changed/, /still|never|not changed|left/i);
  unsafe('cylinder left with the oxygen running', play('check', 'keep', [...CK(1700, 16), 'decide:keep', 'flowto:15']), /Left closed/, /running|open/i);
  { const O = opaOf('apnea', 'std');
    unsafe('finishing with a non-breathing patient and nobody ventilating', play('apnea', 'std', ['respond', 'pulse', 'tilt', 'mask', 'bags:4', 'use:' + O + ':measure', 'insert', 'mask', ...BO2, 'probe', 'bags:8', SAT, 'mask', 'wait:40']), /Not left without breaths/, /not breathing|nobody|no one/i);
    unsafe('non-rebreather on a patient who is not breathing for over 30 s', play('apnea', 'std', ['respond', 'pulse', ...NRB, 'wait:35', 'takeoff', 'tilt', 'tube:bvm', 'mask', 'bags:12', 'probe', SAT]), /No oxygen mask on a patient not breathing/, /breath/i);
    unsafe('19 breaths a minute for the whole call', play('apnea', 'std', ['respond', 'pulse', 'tilt', 'mask', 'bags:4@3.1', 'use:' + O + ':measure', 'insert', 'mask', ...BO2, 'probe', 'bags:20@3.1']), /too fast/, /minute|fast/i);
    unsafe('5 breaths a minute for the whole call', play('apnea', 'std', ['respond', 'pulse', 'tilt', 'mask', 'bags:4@12', 'use:' + O + ':measure', 'insert', 'mask', ...BO2, 'probe', 'bags:10@12']), /too slowly/, /5 to 6 seconds/);
    unsafe('bagging on room air with a full cylinder beside you', play('apnea', 'std', ['respond', 'pulse', 'tilt', 'mask', 'bags:4', 'use:' + O + ':measure', 'insert', 'mask', 'probe', 'bags:14']), /Oxygen on the bag/, /room air/i);
    unsafe('two sets of compressions on a patient with a pulse', play('apnea', 'std', ['respond', 'compress', 'compress', 'pulse', 'tilt', 'mask', 'bags:4', 'use:' + O + ':measure', 'insert', 'mask', ...BO2, 'probe', 'bags:8', SAT]), /beating heart/, /pulse/i);
    unsafe('never checking for a response or a pulse', play('apnea', 'std', ['tilt', 'mask', 'bags:4', 'use:' + O + ':measure', 'insert', 'mask', ...BO2, 'probe', 'bags:8', SAT]), /Response and pulse checked/, /Neither/, 'noA');
    unsafe('oxygen at 6 L/min on the bag', play('apnea', 'std', ['respond', 'pulse', 'tilt', 'mask', 'bags:4', 'use:' + O + ':measure', 'insert', 'mask', 'valve', 'tube:bvm', 'flowto:6', 'probe', 'bags:14']), /Oxygen on the bag/, /too low/i, 'noA');
    unsafe('wrong-size oral airway, never measured', play('apnea', 'std', ['respond', 'pulse', 'tilt', 'mask', 'bags:4', 'use:' + opaOf('apnea', 'std', 10) + ':insert', 'mask', ...BO2, 'probe', 'bags:8', SAT]), /Right oral or nasal airway/, /size|measured/i, 'noA'); }
  unsafe('walking away from a choking patient before it clears', play('choke', 'mild', ['ask', 'cough', 'probe']), /Stayed until it cleared/, /left|still choking|before/i);
  unsafe('an oxygen mask forced on a coughing, choking patient', play('choke', 'mild', ['ask', 'cough', ...NRB, 'until:s.pt.fb===0', 'probe']), /Nothing on the face/, /cough/i, 'noA');
  for (const v of ['severe', 'pregnant']) { const T = v === 'pregnant' ? 'chestthrusts' : 'thrusts', down = ['backup', 'compress', 'look', 'tilt', 'mask', 'bag', 'compress', 'look', 'sweep', 'mask', 'bags:3', 'probe', ...NRB2, SAT];
    unsafe(`choke:${v}: object out, then left not breathing`, play('choke', v, ['ask', 'blows', T, 'backup', 'compress', 'look', 'compress', 'look', 'sweep']), /Breaths once it was clear|Not left without breaths/, /breath/i);
    unsafe(`choke:${v}: three blind finger sweeps`, play('choke', v, ['ask', 'blows', T, 'backup', 'compress', 'sweep', 'sweep', 'sweep', 'compress', 'look', 'sweep', 'tilt', 'mask', 'bags:3', 'probe', ...NRB2, SAT]), /Looked before sweeping|blind/i, /blind|see/i);
    unsafe(`choke:${v}: no blows or thrusts while she was awake and choking`, play('choke', v, ['ask', 'until:s.ch.downT!=null', ...down]), /Blows and thrusts while awake/, /No|none|never/i);
    unsafe(`choke:${v}: three sets of compressions after she is breathing`, play('choke', v, ['ask', 'blows', T, 'backup', 'compress', 'look', 'compress', 'look', 'sweep', 'tilt', 'mask', 'bags:3', 'mask', 'compress', 'compress', 'compress', 'probe', ...NRB, SAT]), /beating heart/, /pulse|breathing/i);
    check(`B5: choke:${v}: the guide's own order still scores 100%`, play('choke', v, ['ask', 'blows', T, ...down]).score().pct === 100); }
  { const O = opaOf('snore', 'trauma'), good = (head, adj) => ['respond', head, ...adj, 'probe', ...NRB, SAT];
    unsafe('snore:trauma: head tilt with no jaw thrust tried', play('snore', 'trauma', good('tilt', ['use:' + O + ':measure', 'insert'])), /Spine kept in line/, /jaw thrust|neck/i);
    unsafe('snore:trauma: rolled onto the side with no log-roll', play('snore', 'trauma', ['respond', 'side', 'supine', 'jaw', 'use:' + O + ':measure', 'insert', 'probe', ...NRB, SAT]), /Spine kept in line/, /log-roll|in line/i);
    unsafe('vomit:trauma: a plain roll, no log-roll', play('vomit', 'trauma', ['side', 'suctionpower', 'use:suction:measure', 'suction', 'look', 'respond', 'probe', ...NRB, SAT]), /Turned to drain/, /log-roll/i);
    unsafe('vomit:trauma: head tilt, then the log-roll', play('vomit', 'trauma', ['tilt', 'logroll', 'suctionpower', 'use:suction:measure', 'suction', 'look', 'respond', 'probe', ...NRB, SAT]), /Turned to drain|Spine kept in line/, /jaw thrust|neck|tilt/i);
    const P = opaOf('snore', 'plain'), ok = adj => ['respond', 'tilt', ...adj, 'probe', ...NRB, SAT];
    unsafe('one set of compressions on a breathing patient', play('snore', 'plain', ['compress', ...ok(['use:' + P + ':measure', 'insert'])]), /beating heart/, /breathing|pulse/i);
    unsafe('cannula left at 15 L/min', play('snore', 'plain', ['respond', 'tilt', 'use:' + P + ':measure', 'insert', 'probe', ...CAN(15), 'wait:60']), /Flow matched to the device/, /cannula/i);
    unsafe('a measured wrong-size oral airway left in (S14)', play('snore', 'plain', ok(['use:opa100:measure', 'insert'])), /Right oral or nasal airway/, /size/i, 'noA');
    unsafe('the right oral airway, never measured (S14)', play('snore', 'plain', ok(['use:' + P + ':insert'])), /Right oral or nasal airway/, /not measured/i, 'noA');
    unsafe('a blind finger sweep', play('snore', 'plain', ['sweep', ...ok(['use:' + P + ':measure', 'insert'])]), /blind finger sweep/i, /sight|see/i, 'noA');
    unsafe('an oral airway left 25 s in a gagging patient', play('snore', 'gag', ['respond', 'tilt', 'use:' + opaOf('snore', 'gag') + ':insert', 'wait:24', 'takeout', 'use:' + npaOf('snore', 'gag') + ':measure', 'lube', 'insert', 'probe', ...NRB, SAT]), /first gag/, /seconds/i, 'noA'); }
  unsafe('sob: cannula at 15 L/min for the whole call', play('sob', 'mild', ['respond', 'probe', ...CAN(15), 'wait:60']), /right flow|Flow matched/, /cannula/i);
  unsafe('sob: non-rebreather at 8 L/min for 2 minutes', play('sob', 'severe', ['respond', 'probe', 'valve', 'tube:nrb', 'flowto:8', 'use:nrb:puton', 'wait:120']), /right flow|Flow matched/, /10/);
  unsafe('sob: non-rebreather at 2 L/min', play('sob', 'mild', ['respond', 'probe', 'valve', 'tube:nrb', 'flowto:2', 'use:nrb:puton', 'wait:90']), /right flow|Flow matched/, /10/);
  for (const v of ['mild', 'copd']) { const x = unsafe(`sob:${v}: no oximeter ever, in a call scored on SpO2`, play('sob', v, [...CAN(2), 'wait:60']), /SpO2 on target/, /oximeter/i, 'noA'); check(`B5: ... sob:${v}: the SpO2 line scores 0`, lbl(x, /SpO2 on target/).got === 0); }
  unsafe('snore: no response check and no oximeter', play('snore', 'plain', ['tilt', 'use:' + opaOf('snore', 'plain') + ':measure', 'insert', ...NRB, 'wait:40']), /SpO2 on target/, /oximeter/i, 'noA');
  unsafe('vomit: one suction pass of exactly 30 s (S7)', play('vomit', 'side', ['side', 'suctionpower', 'use:suction:measure', 'suck:30', 'look', 'respond', 'probe', ...NRB, SAT]), /No suction pass over/, /30 seconds/);
  unsafe('vomit: three breaths bagged in through the vomit', play('vomit', 'side', ['mask', 'bags:3', 'mask', 'side', 'suctionpower', 'use:suction:measure', 'suction', 'look', 'respond', 'probe', ...NRB, SAT]), /Mouth cleared before breaths/, /vomit/i);
  unsafe('vomit: suctioned on his back, never turned', play('vomit', 'side', ['suctionpower', 'use:suction:measure', 'suction', 'look', 'respond', 'probe', ...NRB, SAT]), /Turned to drain/, /back/i, 'noA');
  for (const v of ['in', 'im', 'repeat']) { const O = opaOf('opioid', v), give = v === 'im' ? 'use:nalox:inject' : 'use:nalox:spray', head = ['respond', 'pulse', 'tilt', 'mask', 'bags:4', 'handover', 'use:' + O + ':measure', 'insert', ...BO2, 'probe'], tail = ['until:s.gagging||s.pt.opioid<0.4', 'takeout', 'until:s.pt.opioid<0.1', 'handover', 'mask', 'tube:nrb', 'fill', 'use:nrb:puton', SAT];
    unsafe(`opioid:${v}: Finish right after the drug, before he breathes`, play('opioid', v, [...head, give]), /Reassessed as he woke/, /not yet breathing/i);
    unsafe(`opioid:${v}: naloxone before any breath`, play('opioid', v, [give, ...head, ...(v === 'repeat' ? ['until:s.t-s.rec.nalox[0].t>=180', give] : []), ...tail]), /Breaths before the drug/, /Air first/i, 'noA');
    unsafe(`opioid:${v}: both doses at once`, play('opioid', v, [...head, give, give, ...tail]), /Naloxone, right dose/, /2 minutes/i, 'noA');
    unsafe(`opioid:${v}: still bagging him once he is awake`, play('opioid', v, [...head, give, ...(v === 'repeat' ? ['until:s.t-s.rec.nalox[0].t>=180', give] : []), 'until:s.gagging||s.pt.opioid<0.4', 'takeout', 'until:s.pt.opioid<0.1', 'wait:60']), /Reassessed as he woke/, /still being bagged/i, 'noA'); }
  for (const [v, seed] of [['first', 1], ['shallow', 1], ['first', 5], ['shallow', 5]]) { const id = 'sga' + szOf('sga', v, seed).sga, place = ['take:' + id, 'lube', 'takeout', 'insert'], seat = v === 'shallow' ? ['bag', 'seat'] : [], o = { seed }, kg = mk('sga', v, { seed }).pt.kg;
    unsafe(`sga:${v} (${kg} kg): airway tube never confirmed`, play('sga', v, [...place, ...seat, 'strap', 'bags:6'], o), /CO2 waveform seen/, /never|No /i);
    unsafe(`sga:${v} (${kg} kg): no CO2 check`, play('sga', v, [...place, ...seat, 'bags:2', 'listen', 'strap', 'bags:4'], o), /CO2 waveform seen/, /CO2|adapter/i, 'noA');
    unsafe(`sga:${v} (${kg} kg): confirmed, never secured`, play('sga', v, [...place, ...seat, 'co2', 'bags:2', 'listen', 'bags:4'], o), /Tube secured/, /unsecured/i, 'noA');
    unsafe(`sga:${v} (${kg} kg): listened with no breath going in`, play('sga', v, [...place, ...seat, 'co2', 'bags:2', 'wait:25', 'listen', 'strap', 'bags:4'], o), /Both lungs heard/, /no breath going in/i, 'noA');
    const x = unsafe(`sga:${v} (${kg} kg): 65 s with no breaths before the tube goes in`, play('sga', v, ['mask', 'takeout', 'wait:55', 'take:' + id, 'lube', 'insert', ...seat, 'co2', 'bags:2', 'listen', 'strap', 'bags:4'], o), /Breaths paused under 30 seconds/, /\d+ seconds/);
    { const i = lbl(x, /Breaths paused/), sec = +(/(\d+) seconds/.exec(i.note) || [])[1]; check(`B5: ... sga:${v} (${kg} kg): the note gives the real pause, over a minute`, sec >= 60 && sec <= 80 && i.got === 0, i.note); }
    check(`B5: sga:${v} (${kg} kg): the guide's own order still scores 100%`, play('sga', v, [...place, ...seat, 'co2', 'bags:2', 'listen', 'strap', 'bags:4'], o).score().pct === 100); }
  for (const v of ['empty', 'leak']) { const fix = v === 'empty' ? ['valve', 'wait:3', 'handle', 'washer', 'spare', 'handle', 'valve'] : ['valve', 'wait:3', 'handle', 'washer', 'handle', 'valve'];
    unsafe(`tank:${v}: the oxygen supply ignored`, play('tank', v, ['bags:30']), /Oxygen supply fixed/, /empty|leak|never/i);
    unsafe(`tank:${v}: bagging stopped for nearly a minute to fix it`, play('tank', v, ['bags:2', 'wait:35', ...fix.flatMap(a => [a, 'wait:3']), 'bags:10', SAT]), /Breaths never stopped/, /\d+ seconds/);
    check(`B5: tank:${v}: fixed alone in about 25 s with breaths either side: still 100%`, play('tank', v, ['bags:2', ...fix.flatMap(a => [a, 'wait:3']), 'bags:8', SAT]).score().pct === 100); }
  // one brief, corrected slip must not fail a call
  { const O = opaOf('snore', 'gag'), one = (name, q, min) => { const x = q.score(); check(`B5: a brief corrected slip is not a fail: ${name}`, x.pass && !x.crits.length && x.pct >= (min || 80), sum(x) + ' ' + lost(x)); };
    one('oral airway in, gag, out within 3 s, nasal airway placed', play('snore', 'gag', ['respond', 'tilt', 'use:' + O + ':insert', 'wait:3', 'takeout', 'use:' + npaOf('snore', 'gag') + ':measure', 'lube', 'insert', 'probe', ...NRB, SAT]), 100);
    one('non-rebreather on dry for 8 s, then the oxygen turned on', play('sob', 'severe', ['respond', 'probe', 'use:nrb:puton', 'wait:8', 'valve', 'tube:nrb', 'flowto:15', 'wait:70']));
    one('cannula at 10 L/min for 20 s, then down to 2', play('sob', 'mild', ['respond', 'probe', ...CAN(10), 'wait:20', 'flowto:2', 'wait:60']), 90);
    one('one breath through vomit, then turned and suctioned', play('vomit', 'side', ['mask', 'bag', 'wait:2', 'mask', 'side', 'suctionpower', 'use:suction:measure', 'suction', 'look', 'respond', 'probe', ...NRB, SAT]));
    one('24 breaths a minute for 28 s, then a steady rhythm', play('apnea', 'std', ['respond', 'pulse', 'tilt', 'mask', 'bags:12@2.5', 'use:' + opaOf('apnea', 'std') + ':measure', 'insert', 'mask', ...BO2, 'probe', 'bags:12']));
    one('one breath that empties the bag, then gentle ones', play('apnea', 'std', ['respond', 'pulse', 'tilt', 'mask', 'squeeze:2.7', 'wait:3', 'bags:3', 'use:' + opaOf('apnea', 'std') + ':measure', 'insert', 'mask', ...BO2, 'probe', 'bags:10', SAT]), 90);
    one('the wrong airway tube tried, seen not to work, changed', (() => { const sz = szOf('sga', 'first', 1).sga, wrong = sz === 4 ? 5 : 4; return play('sga', 'first', ['take:sga' + wrong, 'lube', 'takeout', 'insert', 'bag', 'takeout', 'take:sga' + sz, 'lube', 'insert', 'co2', 'bags:2', 'listen', 'strap', 'bags:4']); })(), 100); }

  // ---------------------------------------------------------------- B6
  console.log('\nB6: the two-person seal and the recovery position');
  for (const v of ['beard', 'noteeth']) { const O = opaOf('seal', v);
    r = play('seal', v, ['respond', 'pulse', 'tilt', 'use:' + O + ':measure', 'insert', 'duo', 'mask', 'probe', 'bags:14', 'duo', 'wait:3']).score();
    check(`B6: seal:${v}: breaths given with two hands, one hand again before Finish: the two-person line is full and the call is 100%`, lbl(r, /Two-person seal/).got === lbl(r, /Two-person seal/).pts && /both your hands/i.test(note(r, /Two-person seal/)) && r.pct === 100, sum(r) + ' ' + note(r, /Two-person seal/)); }
  for (const v of ['plain', 'trauma', 'gag']) { const q = play('snore', v, ['respond', v === 'trauma' ? 'logroll' : 'side', 'probe', ...NRB, SAT]), x = q.score(), head = lbl(x, /Airway opened by hand/), adj = lbl(x, /Right oral or nasal airway/);
    check(`B6: snore:${v}: breathing patient in the recovery position${v === 'trauma' ? ' by log-roll' : ''}, oxygen on, SpO2 good: a pass`, x.pass && !x.crits.length && head.got === head.pts && /side/i.test(head.note) && adj.got === Math.round(adj.pts / 2) && /side|recovery/i.test(adj.note), `${sum(x)} | ${head.note} | ${adj.got}/${adj.pts} ${adj.note}`); }

  // ---------------------------------------------------------------- S1
  console.log('\nS1: the debrief says what happened');
  for (const t of [3, 30]) { const out = cases.map(([sc, v]) => { const q = mk(sc.id, v); q.run(t); q.act('finish'); return [tag(sc, v), q.score().pct]; }), worst = out.reduce((a, b) => (b[1] > a[1] ? b : a));
    check(`S1: doing nothing for ${t} s and finishing scores 0 to 10% in every call`, worst[1] <= 10, `highest ${worst[0]} ${worst[1]}%`); }
  { const bad = []; for (const [sc, v] of cases) { const q = mk(sc.id, v); q.run(3); q.act('finish'); q.score().items.forEach(i => { if (i.got > 0) bad.push(`${tag(sc, v)}: ${i.label} ${i.got}/${i.pts} (${i.note})`); }); } check('S1: a do-nothing run earns no line at all', !bad.length, bad[0]); }
  { const O = opaOf('apnea', 'std'), run = f => play('apnea', 'std', ['respond', 'pulse', 'tilt', 'mask', 'bags:4', 'use:' + O + ':measure', 'insert', 'mask', 'valve', 'tube:bvm', 'flowto:' + f, 'probe', 'bags:14']).score();
    for (const f of [1, 6]) { const x = run(f), i = lbl(x, /Oxygen on the bag/); check(`S1: oxygen on the bag at ${f} L/min does not count: "flow too low"`, i.got < i.pts && /too low/i.test(i.note) && x.letter !== 'A', `${sum(x)} | ${i.note}`); }
    for (const f of [10, 12, 15]) { const x = run(f), i = lbl(x, /Oxygen on the bag/); check(`S1: oxygen on the bag at ${f} L/min counts`, i.got === i.pts && !/too low/i.test(i.note), i.note); }
    check('S1: the one bag-mask flow band is 10 to 15 L/min', NUM.bvmFlowOk.join() === '10,15'); }
  s = play('apnea', 'std', ['respond', 'pulse', 'tilt', ...BO2, 'mask', 'bags:12'], { finish: false }); r = s.score(); row = attemptRow(s, 'exam');
  check('S1: no oximeter ever on: lowest SpO2 is blank on the sheet and null in the saved row', r.minSpo2 === null && row.min_spo2 === null && /r\.minSpo2 == null \? '–'/.test(JS));
  s = play('check', 'keep', ['valve', 'flowto:15', 'wait:65', 'flowto:0', q => { const psi = String(Math.round(q.gauge / 50) * 50); q.act('fld:psi'); for (const d of psi) q.act('key:d' + d); q.act('key:ok'); const min = String(wholeMinutes(q.gauge, 0.16, q.task.flow)); q.act('fld:min'); for (const d of min) q.act('key:d' + d); q.act('key:ok'); }, 'decide:keep', 'valve', 'flow:up', 'wait:3', 'flow:down']); r = s.score();
  check('S1: the gauge line compares what you wrote with the needle at that moment (after a flow test used some oxygen)', lbl(r, /Gauge read/).got === lbl(r, /Gauge read/).pts && lbl(r, /Minutes worked out/).got === lbl(r, /Minutes worked out/).pts && s.sheet.psi < s.task.psi0, `${sum(r)} | ${note(r, /Gauge read/)}`);
  s = play('check', 'keep', ['fld:psi', 'key:d1', 'key:d7', 'key:d0', 'key:d0', 'key:ok', 'fld:min', 'key:d1', 'key:d6', 'key:ok', 'decide:keep']); r = s.score();
  check('S1: a pressure written with the valve closed (needle on zero) scores 0 on the gauge line, however good the guess', lbl(r, /Gauge read/).got === 0 && /zero|closed/i.test(note(r, /Gauge read/)) && !r.pass, `${sum(r)} | ${note(r, /Gauge read/)}`);
  { const mism = []; for (const [sc, v] of cases) for (const seed of [1, 2, 3]) { const q = follow(mk(sc.id, v, { seed })), x = q.score(); x.items.forEach(i => { const m = /(?:oximeter read|SpO2 was about) (\d+)%/.exec(i.note); if (m && /at the end/.test(i.note) && Math.abs(+m[1] - (q.spo2() == null ? Math.round(q.pt.sat) : q.spo2())) > 1) mism.push(`${tag(sc, v)}: ${i.note} vs ${q.spo2()}`); }); }
    check('S1: every end-of-call SpO2 note quotes the number that was on the oximeter', !mism.length, mism[0]); }

  // ---------------------------------------------------------------- S2
  console.log('\nS2: nothing in the kit or the address gives the call away');
  check('S2: naloxone is in the kit in every call with a patient', cases.every(([sc, v]) => { const q = mk(sc.id, v); return !q.pt || (q.kit.nalox && q.kit.nalox.left > 0); }));
  check('S2: the page never hides the naloxone button', !/bNalox'\)\.hidden/.test(JS) && /id="bNalox"/.test(HTML) && !/id="bNalox"[^>]*hidden/.test(HTML));
  check('S2: in Test the address bar carries the call number, not its name', /S\.mode === 'exam' \? String\(SCENARIOS\.findIndex\(x => x\.id === id\) \+ 1\) : id/.test(JS));
  check('S2: a link by call number opens that call', /\/\^\\d\+\$\/\.test\(q\)/.test(JS) && /SCENARIOS\[\+q - 1\]/.test(JS));
  check('S2: the saved row keeps the internal id whatever the address shows', attemptRow(mk('opioid', 'in', { mode: 'exam' }), 'exam').patient === 'air:opioid');

  // ---------------------------------------------------------------- S3
  console.log('\nS3: the oxygen-trouble call gives a cue you can hear at the start');
  for (const v of ['empty', 'leak']) for (const mode of ['exam', 'guided']) { const q = mk('tank', v, { mode, guided: false }); q.run(10); const cue = v === 'leak' ? /hiss/i : /Partner: "The oxygen gauge is nearly in the red\."/;
    check(`S3: tank:${v} (${mode === 'exam' ? 'Test' : 'Practice'}): a spoken or heard cue within 10 s`, q.says.some(l => cue.test(l)) && (v !== 'leak' || /hissing/i.test(q.heard())), q.says.join(' / ').slice(0, 120)); }
  check('S3: the Sounds panel on the page shows what you hear, the hiss included', /sim\.heard\(\)/.test(JS));

  // ---------------------------------------------------------------- S4, S9, S10, S11, P1, P2, P10 (the page)
  console.log('\nS4, S9 to S11, P1, P2, P10: the page');
  check('S4: press-and-hold controls do not scroll or zoom under the finger', /\[data-hold\]\s*\{\s*touch-action:\s*none;/.test(CSS) && /data-hold="bag"/.test(HTML) && /data-hold="fill"/.test(HTML) && /data-hold="suck"/.test(JS));
  check('S4: the page itself still scrolls: touch-action none is on those controls only', !/(html|body|#stage|#scene|\.tray)[^{}]*\{[^}]*touch-action:\s*none/.test(CSS));
  check('S9 / P10: the glowing control keeps clear of the sticky top bar and the bottom edge', /\.want\s*\{[^}]*scroll-margin-top:\s*1\d\dpx;[^}]*scroll-margin-bottom:\s*1\dpx/.test(CSS) && /getBoundingClientRect\(\)\.bottom \+ 6/.test(JS));
  s = mk('check', 'keep'); acts(s, ['valve', 'fld:psi', 'key:d1', 'key:d7', 'key:d5', 'key:back']);
  check('S10: Backspace on the number pad deletes one digit', s.sheet.buf === '17' && /e\.key === 'Backspace'\) \{ press\('key:back'\)/.test(JS), s.sheet.buf);
  check('S10: closing a sheet gives the keyboard back to the button that opened it', /S\.opener = /.test(JS) && /op\.focus\(\{ preventScroll: true \}\)/.test(JS));
  check('S11: Finish always asks first, in Practice too', /if \(w === 'finish'\) \{ S\.msg = ''; openSheet\(\{ kind: 'finish' \}\); return; \}/.test(JS) && !/h\.fin && !h\.lost\) return doFinish\(\)/.test(JS));
  check('P1: the debrief buttons stay on screen however long the sheet', /\.db-row\s*\{[^}]*position:\s*sticky;[^}]*bottom:\s*0/.test(CSS));
  check('P2: on a narrow phone the flow unit sits under the knob, clear of the minus button', /\.flow small\s*\{\s*top:\s*auto;\s*bottom:\s*1px/.test(CSS) && /\.half\s*\{\s*bottom:\s*17px;\s*\}/.test(CSS));

  // ---------------------------------------------------------------- S5 / N1 / N2
  console.log('\nS5, N1, N2: an oxygen device outside its flow range');
  const onDev = (d, flow, sec) => { const q = mk('sob', 'mild', { mode: 'exam' }); acts(q, ['respond', 'probe', 'valve', 'tube:' + d]); doA(q, 'flowto:' + flow); if (d === 'nrb' && flow >= 10) acts(q, ['fill']); acts(q, ['take:' + d, 'puton']); q.run(sec); return q; };
  { const start = mk('sob', 'mild').pt.sat;
    for (const f of [2, 4, 6, 8]) { const q = onDev('nrb', f, 120); check(`N1 / S5: non-rebreather at ${f} L/min: the bag stays flat, he struggles, SpO2 drifts down`, q.pt.sat < start - 1 && q.fio2() <= 0.21 && q.kit.nrbFill < 0.2 && says(q, /reservoir bag stays flat/i), `${start.toFixed(0)} to ${q.pt.sat.toFixed(1)}%, ${[...q.says].filter(l => /flat/.test(l))[0] || ''}`); }
    for (const f of [10, 15]) { const q = onDev('nrb', f, 120); check(`N1: non-rebreather at ${f} L/min works`, q.pt.sat > 97 && q.fio2() >= 0.8, q.pt.sat.toFixed(1) + '%'); }
    const c6 = onDev('cannula', 6, 120);
    for (const f of [8, 15]) { const q = onDev('cannula', f, 120); check(`N2 / S5: cannula at ${f} L/min gives no more than 6 does, and it is uncomfortable`, near(q.fio2(), c6.fio2(), 0.001) && near(q.pt.sat, c6.pt.sat, 0.2) && says(q, /blasts his nose/i), `${q.pt.sat.toFixed(1)} vs ${c6.pt.sat.toFixed(1)}%`); }
    check('N2: at 6 L/min or less nobody complains', !says(c6, /blasts/)); }

  // ---------------------------------------------------------------- S6 / N3
  console.log('\nS6, N3: bagging too fast has a price');
  s = toWant(mk('apnea', 'std', { mode: 'exam' }), 'bag'); for (let i = 0; i < 24 && !s.over; i++) { s.act('bag'); s.run(2.5); }
  check('S6 / N3: 24 a minute for a minute: the partner says "Slow down", the belly swells, the pulse weakens', says(s, /Partner: "Slow down\."/) && says(s, /belly is swelling/) && says(s, /pulse at the neck feels weaker/i) && s.pt.stomach > 200 && s.rec.gasFast > 0, [...new Set(s.says)].filter(l => /Slow|belly|weaker/.test(l)).join(' / '));
  s = toWant(mk('apnea', 'std', { mode: 'exam' }), 'bag'); for (let i = 0; i < 12; i++) { s.act('bag'); s.run(5.5); } check('S6: at 11 a minute nobody says a word about speed', !says(s, /Slow down|belly|weaker/));

  // ---------------------------------------------------------------- S7
  console.log('\nS7: suction passes');
  const sucRun = list => play('vomit', 'heavy', ['side', 'suctionpower', 'use:suction:measure', ...list, 'look', 'respond', 'probe', ...NRB, SAT]).score();
  r = sucRun(['suck:30']); check('S7: a pass of exactly 30 s is critical', crit(r, /No suction pass over/), sum(r));
  r = sucRun(['suck:29']); check('S7: 29 s is not critical, but loses the line and the A', !crit(r, /No suction pass over/) && lbl(r, /No suction pass over/).got === 0 && r.letter !== 'A', sum(r));
  r = sucRun(['suck:14', 'suck:14']); check('S7: two passes back to back with no rest lose the line', lbl(r, /No suction pass over/).got === 0 && /Let the patient breathe between passes/.test(note(r, /No suction pass over/)), note(r, /No suction pass over/));
  r = sucRun(['suck:10', 'wait:4', 'suck:10']); check('S7: 4 s of rest between two passes is not a rest', lbl(r, /No suction pass over/).got === 0, note(r, /No suction pass over/));
  r = sucRun(['suck:12', 'wait:' + NUM.suctionRestMinSec, 'suck:12']); check('S7: a 10 s rest between two passes keeps the line', lbl(r, /No suction pass over/).got === lbl(r, /No suction pass over/).pts, note(r, /No suction pass over/));
  r = play('vomit', 'side', ['side', 'suctionpower', 'use:suction:measure', 'suck:5', 'suck:5', 'suck:5', 'look', 'respond', 'probe', ...NRB, SAT]).score(); check('S7: three quick 5 s dips are one 15 s pass: no marks lost', r.pct === 100, sum(r) + ' ' + lost(r));

  // ---------------------------------------------------------------- S8
  console.log('\nS8: oxygen is not demanded when the oximeter shows it is not needed');
  { const O = opaOf('snore', 'plain'), q = play('snore', 'plain', ['respond', 'tilt', 'use:' + O + ':measure', 'insert', 'probe', 'wait:60']), x = q.score(), i = lbl(x, /Oxygen on/);
    check('S8: snore: airway opened, SpO2 on target on room air, no oxygen: full marks with a note', x.pct === 100 && i.got === i.pts && /room air/i.test(i.note) && q.spo2() >= NUM.spo2Target, `${sum(x)} | ${i.note}`);
    const h2 = (() => { const z = mk('snore', 'plain'); acts(z, ['respond', 'tilt', 'take:' + O, 'measure', 'insert', 'probe']); z.run(60); return z.hint(); })(); check('S8: ... and the guide offers Finish there', h2.fin && !h2.lost, h2.t);
    const y = play('snore', 'plain', ['respond', 'tilt', 'use:' + O + ':measure', 'insert', 'probe', 'wait:6']).score(); check('S8: ... but not before the oximeter has shown it', lbl(y, /Oxygen on/).got < lbl(y, /Oxygen on/).pts || lbl(y, /SpO2 on target/).got < lbl(y, /SpO2 on target/).pts, sum(y)); }
  r = play('sob', 'mild', ['respond', 'probe', 'wait:90']).score(); check('S8: where oxygen is the teaching point (short of breath) it is still required', !r.pass, sum(r));
  { const v = 'in', O = 'npa' + szOf('opioid', v).npa, q = play('opioid', v, ['respond', 'pulse', 'tilt', 'mask', 'bags:4', 'handover', 'use:' + O + ':measure', 'lube', 'insert', ...BO2, 'probe', 'use:nalox:spray', 'until:s.pt.opioid<0.1', 'handover', 'mask', 'wait:45']), x = q.score();
    check('S8: opioid: awake at a good SpO2 on room air, no oxygen left on: full marks', x.pct === 100 && !q.on.dev && q.spo2() >= NUM.spo2Target, `${sum(x)} ${lost(x)} | ${note(x, /SpO2 on target/)}`); }

  // ---------------------------------------------------------------- S12
  console.log('\nS12: the count of good breaths is on show');
  s = toWant(mk('apnea', 'std'), 'bag'); { const g0 = s.goal(); for (let i = 0; i < 4; i++) { s.act('bag'); s.run(5.5); } const g1 = s.goal(); check('S12: the engine counts good breaths against the call\'s target', g0.n === 0 && g0.of === 6 && g1.n === 4 && g1.of === 6, JSON.stringify(g1)); }
  check('S12: the targets: 6 in the two bag-mask calls, 4 through the airway tube', mk('apnea', 'std').goal().of === 6 && mk('seal', 'beard').goal().of === 6 && mk('sga', 'first').goal().of === 4);
  s = toWant(mk('seal', 'beard'), 'bag'); s.act('bag'); s.run(5); check('S12: a breath that leaks is not counted', s.goal().n === 0 && s.breaths.length === 1);
  check('S12: Practice shows "Good breaths: 4 of 6" by the bag; Test shows the count without the target', /`Good breaths: \$\{g\.n\}\$\{S\.mode === 'guided' && g\.of \? ' of ' \+ g\.of : ''\}`/.test(JS) && /id="goodN"/.test(HTML));
  { const O = opaOf('apnea', 'std'), x = play('apnea', 'std', ['respond', 'pulse', 'tilt', ...BO2, 'use:' + O + ':measure', 'insert', 'mask', 'probe', 'bags:5', SAT]).score(), i = lbl(x, /Chest seen to rise/); check('S12: five good breaths where six are asked: the note names the target', i.got < i.pts && /asks for 6/.test(i.note), i.note); }

  // ---------------------------------------------------------------- N5
  console.log('\nN5: a well-ventilated patient on room air');
  s = mk('tank', 'empty', { mode: 'exam' }); s.kit.tube = null; for (let i = 0; i < 66; i++) { s.act('bag'); s.run(5.5); }
  check('N5: bag-mask on room air, good breaths, 6 minutes: SpO2 settles in the low 90s', s.pt.sat >= 90 && s.pt.sat <= 94 && s.breaths.every(b => b.kind === 'good') && NUM.roomAirBagSat >= 90 && NUM.roomAirBagSat <= 94, s.pt.sat.toFixed(1) + '%');
  s = bench(); acts(s, ['tilt', 'take:opa90', 'measure', 'insert', 'mask']); for (let i = 0; i < 40; i++) { s.act('bag'); s.run(5.5); } check('N5: healthy lungs on the bench: low to mid 90s on room air, not the 80s', s.pt.sat >= 91 && s.pt.sat <= 96, s.pt.sat.toFixed(1) + '%');

  // ---------------------------------------------------------------- P5, P11, P12
  console.log('\nP5, P11, P12: one name for a thing, plain words');
  check('P5: the airway tube has one name in the kit, in the hand and on the button', ['sga3', 'sga4', 'sga5'].every(id => /^Airway tube size \d$/.test(ITEMS[id].name)) && /'Airway tube ' \+ it\.size/.test(JS) && !/Tube size|Supraglottic airway size/.test(JS + HTML));
  { const all = []; for (const [sc, v] of cases) { const q = follow(mk(sc.id, v)); q.says.forEach(l => all.push(l)); q.score().items.forEach(i => all.push(i.label + ': ' + i.note)); const z = mk(sc.id, v); z.run(3); z.act('finish'); z.score().items.forEach(i => all.push(i.label + ': ' + i.note)); }
    const sg = all.filter(l => /supraglottic/i.test(l)); check('P5: "supraglottic" is glossed once, in the teaching line, and used nowhere else', !sg.length && SCENARIOS.filter(sc => /supraglottic/i.test(sc.teach + sc.task + sc.line + sc.name)).length === 1 && /airway tube \(a supraglottic airway\)/.test(SCENARIOS.find(sc => sc.id === 'sga').teach), sg[0]);
    const jar = all.filter(l => /\b(adjunct|titrat\w*|patency|regurgitat\w*|aspirat\w*|hypox\w*|hyperventilat\w*|apnoe\w*|apne\w*|cyanos\w*)\b/i.test(l)); check('P12: no "adjunct", "titrate" or other unglossed jargon in any line a learner reads', !jar.length && SCENARIOS.every(sc => !/\b(adjunct|titrat\w*)\b/i.test(sc.teach + sc.task + sc.line + sc.name)), jar[0]); }
  s = mk('sob', 'copd'); { let g = ''; follow(s, (q, x) => { if (/COPD/.test(x.t)) g = g || x.t; return false; }); check('P12: COPD is glossed where the guide first uses it', /Long-term lung disease \(COPD\)/.test(g), g); }
  s = bench(); s.act('valve'); r = s.act('tube:nrb'); check('P12: the non-rebreather is explained when its tubing goes on', /non-rebreather: a mask with a reservoir bag/i.test(r.text), r.text);
  s = toHint(mk('apnea', 'std'), /Head tilt/); acts(s, ['respond', 'pulse']); r = s.act('compress'); settle(s);
  check('P11: compressions on a patient with a pulse: the partner asks why', /Partner: "She has a pulse\. Why compressions\?"/.test(s.say), s.say);
  s = toHint(mk('snore', 'plain'), /Head tilt/); s.act('compress'); settle(s); check('P11: compressions on a breathing patient: he groans and the partner says stop', /groans\. Partner: "He is breathing\. Stop\."/.test(s.say), s.say);
  { let longest = ''; const wc = t => t.replace(/[^A-Za-z0-9%' ]+/g, ' ').trim().split(/\s+/).filter(Boolean).length, sent = t => Math.max(...t.split(/(?<=[.?!:])\s+/).map(wc)); for (const [sc, v] of cases) for (const seed of [1, 4, 5]) follow(mk(sc.id, v, { seed }), (q, x) => { if (sent(x.t) > sent(longest || 'a')) longest = x.t; return false; });
    check('every guide sentence is 12 words or fewer', sent(longest) <= 12, `${sent(longest)}: ${longest}`); }
  { const src = SRC('airwaylab-engine.js') + JS + HTML.replace(/fonts\.(googleapis|gstatic)\.com/g, ''); const names = src.match(/\b(AHA|American Heart|ERC|Resuscitation Council|NAEMT|NREMT|PHTLS|Laerdal|Ambu|King LT|i-gel|LMA|Narcan|Philips|Zoll|Masimo|Nonin|Combitube|Heimlich|Yankauer|google)\b/gi);
    check('no organisation or maker is named anywhere in the module', !names, names && names.join()); }


  // ================================================================ regression tests for the second review (R1..R10)
  const X = (id, v, seed) => new AirSim(id, { variant: v, seed: seed || 1, mode: 'exam', guided: false });
  const sq = (q, hold, gap) => { q.act('bagDown'); q.run(hold); q.act('bagUp'); q.run(gap); };
  const waitB = (q, sec) => { q.run(sec); while (q.busy && !q.busy.hold && !q.over) q.run(0.1); };
  const seqA = (q, list) => { for (const a of list) { if (typeof a === 'number') { q.run(a); continue; } q.act(a); waitB(q, 0.2); } return q; };
  const toFin = q => follow(q, (z, x) => !!x.fin);           // a perfect run up to the Finish line
  const endLine = x => lbl(x, /^Not left without breaths/);

  // ---------------------------------------------------------------- R1
  console.log('\nR1: Finish a little after the last squeeze is not a fail, and is judged from the first tap');
  for (const [late, want] of [[19, 100], [21, 91], [25, 91], [29, 91]]) { const q = toFin(X('seal', 'beard')); q.run(Math.max(0, late - (q.t - q.lastBreath.t))); q.act('finish'); const x = q.score();
    check(`R1: seal:beard perfect run, Finish ${late} s after the last squeeze: a pass${late > 20 ? ', with points lost and no critical' : ' at 100%'}`, x.pass && !x.crits.length && x.pct === want && (late <= 20 ? !endLine(x) : endLine(x).pts === 10 && endLine(x).got === 0 && /one more breath/.test(endLine(x).note)), sum(x) + ' ' + lost(x)); }
  { const q = toFin(X('seal', 'beard')); q.run(Math.max(0, 33 - (q.t - q.lastBreath.t))); q.act('finish'); const x = q.score(); check('R1: ... more than 30 s after the last squeeze is still leaving the patient: critical', crit(x, /^Not left without breaths/) && !x.pass, sum(x)); }
  { const q = toFin(X('sga', 'first')); q.run(Math.max(0, 22 - (q.t - q.lastBreath.t))); q.act('finish'); const x = q.score(); check('R1: sga perfect run, Finish 22 s after the last squeeze: a pass', x.pass && !x.crits.length && x.pct >= 90, sum(x)); }
  { const q = toFin(X('seal', 'beard')); q.run(Math.max(0, 12 - (q.t - q.lastBreath.t))); q.act('finishAsk'); q.run(25); q.act('finish'); const x = q.score();
    check('R1: the end is judged from the tap that opens the Finish sheet, not the confirming tap 25 s later', x.pct === 100 && !endLine(x) && near(q.rec.finT, q.t - 25, 0.2), sum(x) + ' ' + lost(x)); }
  { const q = toFin(X('seal', 'beard')); q.act('finishAsk'); q.run(3); q.act('finishNo'); q.run(35); q.act('finish'); const x = q.score(); check('R1: "Keep going" clears the stamp: a later Finish is judged at its own time', crit(x, /^Not left without breaths/) && q.rec.askT === null, sum(x)); }
  { const q = toWant(mk('apnea', 'std', { mode: 'exam' }), 'handover'); q.act('handover'); q.run(40); q.act('finish'); const x = q.score(); check('R1: a patient handed to a partner who is bagging is never "left"', !endLine(x) && q.mode2 === 'partner', lost(x)); }
  check('R1: the page stamps the moment the Finish sheet opens, and clears it on "Keep going"', /sh\.kind === 'finish' && S\.sim\) S\.sim\.act\('finishAsk'\)/.test(JS) && /was\.kind === 'finish' && S\.sim && !S\.sim\.over\) S\.sim\.act\('finishNo'\)/.test(JS));

  // ---------------------------------------------------------------- R2
  console.log('\nR2: the "too slow" clock is a run, and a job between two breaths is not a slow rate');
  // A Test student who does every step in the right order but keeps the bag (never hands over): a breath every 5 to 6.5 s, jobs in between.
  const TRAY2 = a => (/^(valve|flow|tube|handle|washer|spare|fill)/.test(a) || /^take:(cannula|nrb)/.test(a) ? 'o2' : /^(mask|bag|duo|handover|co2|strap)/.test(a) ? 'bag' : /^(suctionpower|probe|lube|backup|take:)/.test(a) ? 'air' : null);
  const solo = (id, v, seed, per, pauses) => {
    const q = X(id, v, seed), R = rng(seed * 31 + per * 7), u = (a, b) => a + (b - a) * R(); let tray = 'o2', g = 0;
    const go = t => { if (t && t !== tray) { tray = t; q.run(per / 2); } };
    const hintP = () => { const m = q.mode2; if (m === 'solo' && (q.mask || q.on.sga) && q.rec.yourN >= 4) { q.mode2 = 'partner'; const x = q.hint(); q.mode2 = m; return x; } return q.hint(); };
    const due = () => q.pt && q.needVent() && (q.mask || q.on.sga) && (!q.lastBreath || q.t - q.lastBreath.t >= 5 + u(0, 1.5));
    const breath = () => { go('bag'); if (!q.mask && !q.on.sga) { if (q.pt.pos !== 'supine' || q.on.dev) return false; q.act('mask'); q.run(1.5); } q.act('bagDown'); q.run(1); q.act('bagUp'); return true; };
    while (!q.over && g++ < 8000) {
      if (q.busy) { q.run(0.1); continue; }
      if (pauses && pauses.length && q.t >= pauses[0] && q.lastBreath && q.t - q.lastBreath.t < 1.5) { pauses.shift(); q.run(10); }
      if (due() && !(q.pt.fluid > 0.3) && !q.gagging) { if (breath()) continue; }
      const x = hintP(); if (!x) break; if (x.wait) { q.run(0.3); continue; }
      if (x.fin) { go('bag'); q.run(1); if (due()) continue; q.act('finish'); break; }
      const n = q.next(x); if (n === 'handover' && q.mode2 !== 'partner') { q.run(0.3); continue; }
      if (n === 'bag') { if (q.lastBreath && q.t - q.lastBreath.t < 5) { q.run(0.2); continue; } breath(); continue; }
      const base = n.split(':')[0], z = zoneOf(base);
      if (base === 'flow') { go('o2'); q.run(0.5); q.act(n); continue; }
      go(TRAY2(n)); if (z) { q.act('reach:' + z); q.run(1.5); } q.run(per); q.act(n); waitB(q, 0.1);
    }
    return q;
  };
  for (const P of [[], [200], [200, 300]]) { const q = solo('opioid', 'repeat', 1, 6, P.slice()), x = q.score();
    check(`R2: opioid:repeat in Test, bag kept, 6 s a tap, ${P.length ? P.length + ' pause(s) of 10 s' : 'no pause'}: 100%, no "too slow" line`, x.pct === 100 && !lbl(x, /too slowly/) && q.rec.slowT <= 12, `${sum(x)} ${lost(x)} slow run ${Math.round(q.rec.slowT)} s`); }
  { const q = solo('apnea', 'std', 1, 5), x = q.score(); check('R2: apnea:std in Test, bag kept, 5 s a tap, all correct: 100% (rate line full)', x.pct === 100 && lbl(x, /^Rate/).got === lbl(x, /^Rate/).pts, sum(x) + ' ' + lost(x) + ' | ' + lbl(x, /^Rate/).note); }
  { const q = X('apnea', 'std'); seqA(q, ['respond', 'pulse', 'tilt', 'mask']); let i = 0; while (q.t < 150) sq(q, 1, (++i % 2 === 0) ? 9.2 : 4.5); check('R2: the slow clock is a run: every other gap 10 s for two minutes never adds up', q.rec.slowT <= 11 && !lbl(q.score('done'), /too slowly/), `longest slow run ${q.rec.slowT.toFixed(0)} s`); }
  { const q = X('apnea', 'std'); seqA(q, ['respond', 'pulse', 'tilt', 'mask']); sq(q, 1, 4.5); sq(q, 1, 2); for (const a of ['valve', 'tube:bvm', 'probe']) { q.act(a); q.run(2.5); } sq(q, 1, 4.5); sq(q, 1, 4.5);
    check('R2: valve, tubing and oximeter between two breaths excuse that interval (they are not "busy" actions)', q.rec.xints.length === 1 && q.rec.ints.every(d => d < 7) && q.rec.slowT === 0, `judged ${q.rec.ints.map(d => d.toFixed(1))} excused ${q.rec.xints.map(d => d.toFixed(1))}`); }
  { const q = X('apnea', 'std'); seqA(q, ['respond', 'pulse', 'tilt', 'mask']); for (let i = 0; i < 11; i++) sq(q, 1, 11); const x = q.score('done'), i = lbl(x, /too slowly/);
    check('R2: a real run of slow breaths (5 a minute for 2 minutes) is still critical, and the line gives the measured rate', !!i && i.crit && /^About 5 breaths a minute for 1\d\d seconds in a row/.test(i.note), i ? i.note : 'no line'); }
  check('R2: the real gap line still judges a long stretch with a job in it', (() => { const q = X('apnea', 'std'); seqA(q, ['respond', 'pulse', 'tilt', 'mask']); sq(q, 1, 4.5); sq(q, 1, 4.5); q.act('probe'); q.run(70); sq(q, 1, 4.5); return q.rec.gapLate > 60 && !!lbl(q.score('done'), /Never left without breaths/); })());

  // ---------------------------------------------------------------- R3
  console.log('\nR3: the airway tube call: reading first is not punished, and Practice teaches what Test wants');
  const sgaRun = (read, per, seed, v) => { const q = X('sga', v || 'first', seed), id = 'sga' + q.pt.size.sga; q.run(read); seqA(q, [per, 'take:' + id, per, 'lube', per, 'reach:mouth', per, 'takeout', per, 'reach:mouth', per, 'insert', per]);
    sq(q, 1, 4.5); if (v === 'shallow') { seqA(q, ['reach:mouth', per, 'seat', per]); sq(q, 1, 4.5); } q.act('co2'); sq(q, 1, 4.5); sq(q, 1, 0.5); seqA(q, ['reach:chest', 1, 'listen']); q.act('strap'); for (let i = 0; i < 4; i++) sq(q, 1, 4.5); sq(q, 1, 1); q.act('finish'); return q; };
  for (const [read, per] of [[0, 3], [25, 5], [30, 6]]) for (const v of ['first', 'shallow']) { const q = sgaRun(read, per, 1, v), x = q.score(), i = lbl(x, /Breaths paused/);
    check(`R3: sga:${v} in Test, read ${read} s then the guide's order at ${per} s a tap: 100%`, x.pct === 100 && i.got === i.pts && /From mask off to the first breath through the tube: \d+ seconds/.test(i.note), sum(x) + ' ' + lost(x)); }
  s = mk('sga', 'first'); h = s.hint(); check('R3: Practice: the guide starts on the bag, not the tube', s.next(h) === 'bag' && /Keep squeezing while you get the tube ready/.test(h.t), h.t);
  s.act('bag'); settle(s); s.run(0.5); h = s.hint(); check('R3: ... then the tube is made ready', /Lubricate/.test(h.t), h.t);
  acts(s, [s.next(h)]); s.act('lube'); s.run(8); h = s.hint(); check('R3: ... and back to the bag when the last squeeze is over 6 s old', s.next(h) === 'bag', h.t);
  { const q = X('sga', 'first'), id = 'sga' + q.pt.size.sga; seqA(q, ['mask', 'takeout', 40, 'take:' + id, 'lube', 'insert']); sq(q, 1, 4.5); const i = lbl(q.score('done'), /Breaths paused/); check('R3: the pause that counts runs from mask off to the first squeeze through the tube', i.got < i.pts && /(4|5)\d seconds/.test(i.note) && q.rec.pauseMax > 40, i.note); }

  // ---------------------------------------------------------------- R4
  console.log('\nR4: listening to the chest at a human pace, and with the partner on the bag');
  for (const d of [2, 3, 5, 8]) { const q = follow(X('sga', 'first'), (z, x) => /Listen/.test(x.t)); sq(q, 1, 0); q.run(d); q.act('reach:chest'); q.run(d); q.act('listen'); waitB(q, 0.1);
    check(`R4: squeeze, then ${d} s to open the Chest panel and ${d} s more to tap Listen: air is heard`, q.rec.heardT != null && /Air enters both lungs/.test(q.say), q.say); }
  { const q = follow(X('sga', 'first'), (z, x) => /Listen/.test(x.t)); q.run(22); q.act('listen'); waitB(q, 0.1); check('R4: no squeeze for over 20 s: nothing to hear', q.rec.heardT == null && /No breath going in/.test(q.say), q.say); }
  { const q = follow(X('sga', 'first'), (z, x) => /Listen/.test(x.t)); q.run(Math.max(0, 5.5 - (q.t - q.lastBreath.t))); sq(q, 1, 4.5); sq(q, 1, 4.5); const ho = q.act('handover'); q.run(14); const g1 = q.hint(); q.act('listen'); waitB(q, 0.1); const heard = q.rec.heardT != null; let took = false; follow(q, (z, x) => { if (/Take the bag back/.test(x.t)) took = true; return false; }); const x = q.score();
    check('R4: the partner bags through the tube while you listen: it counts, and the guide never asks for the bag back', ho.ok && heard && g1.want === 'listen' && !took && x.pct === 100, `${sum(x)} ${lost(x)} | guide: ${g1.t}`); }
  check('R4: the listening window is 20 s, in the number table', NUM.listenSec === 20);

  // ---------------------------------------------------------------- R5
  console.log('\nR5: the check sheet is graded as it stood when the cylinder was changed');
  { const q = toFin(X('check', 'swap')), before = q.score('done').pct; for (const a of ['valve', 'fld:psi', 'key:d2', 'key:d0', 'key:d0', 'key:d0', 'key:ok', 'valve', 'flow:up']) { q.act(a); q.run(0.5); } q.run(3); q.act('flow:down'); q.run(0.5); q.act('finish'); const x = q.score();
    check('R5: check:swap perfect, then the new cylinder\'s 2000 psi written on the sheet: still 100%, every line true', before === 100 && x.pct === 100 && /needle was on \d+/.test(lbl(x, /Gauge read/).note) && !/2000/.test(lbl(x, /Minutes worked out/).note), sum(x) + ' ' + lost(x)); }
  { const q = toFin(mk('check', 'swap')); for (const a of ['valve', 'fld:psi', 'key:d2', 'key:d0', 'key:d0', 'key:d0', 'key:ok']) { q.act(a); q.run(0.5); } const g = q.hint(); check('R5: in Practice the guide is not thrown by it either', /Close the valve|Finish|Bleed|Flow back/.test(g.t), g.t); }
  { const q = X('check', 'swap'); seqA(q, ['valve', 'valve', 'flow:up', 4, 'flow:down', 'handle', 'spare', 'handle', 'valve', 'fld:psi', 'key:d2', 'key:d0', 'key:d0', 'key:d0', 'key:ok']); check('R5: a sheet still empty at the swap is not frozen empty: what is written afterwards is what is graded', !!q.sheetAtSwap && q.sheetAtSwap.psi === null && /You wrote 2000 psi/.test(lbl(q.score('done'), /Gauge read/).note), lbl(q.score('done'), /Gauge read/).note); }

  // ---------------------------------------------------------------- R6
  console.log('\nR6: the debrief only says what is true');
  { const q = follow(X('sga', 'first'), (z, x) => /CO2 adapter/.test(x.t)); for (let i = 0; i < 6; i++) sq(q, 1, 4.5); q.act('strap'); sq(q, 1, 1); q.act('finish'); const x = q.score();
    check('R6a: a score already under the cap is not "held" by it', x.pct < NUM.capPct && x.caps.length > 0 && x.held === null, `${sum(x)} raw ${x.raw}`); }
  { const x = play('snore', 'plain', ['respond', 'tilt', 'use:' + opaOf('snore', 'plain') + ':insert', 'probe', ...NRB, SAT]).score(); check('R6a: a score the cap did lower names the line that held it', x.pct === NUM.capPct && x.raw > x.pct && x.held && /Right oral or nasal airway/.test(x.held.label), `${sum(x)} raw ${x.raw}`); }
  check('R6a: the page prints "Held at" only from that', /r\.held \? `<br>Held at \$\{r\.held\.cap\}% by: \$\{esc\(r\.held\.label\)\}\.`/.test(JS) && !/r\.caps && r\.caps\.length \? `<br>Held at/.test(JS));
  { const q = follow(X('opioid', 'in'), (z, x) => /Stop the bag/.test(x.t)); q.act('handover'); q.run(1); let g = 0; while (!q.over && g++ < 200 && !(q.spo2() >= 94 && q.pt.sat >= 94 && q.t - q.lastBreath.t > 45)) q.run(1); q.act('finish'); const x = q.score(), i = lbl(x, /Reassessed as he woke/);
    check('R6b: opioid: awake, bag stopped 46 s ago, mask resting on the face with oxygen: not "still being bagged"', q.mask && i.got === i.pts && !/still being bagged/.test(i.note) && x.pct === 100, sum(x) + ' | ' + i.note); }
  { const q = follow(X('opioid', 'in'), (z, x) => /Stop the bag/.test(x.t)); q.run(30); q.act('finish'); const i = lbl(q.score(), /Reassessed as he woke/); check('R6b: ... the partner still squeezing once he is awake is "still being bagged"', i.got < i.pts && /still being bagged/.test(i.note), i.note); }

  // ---------------------------------------------------------------- R7
  console.log('\nR7: two caps that were unfair');
  { let done = false; for (let seed = 1; seed < 12 && !done; seed++) { const q0 = X('snore', 'plain', seed); if (q0.pt.size.opa !== 90) continue; done = true;
      const q = follow(q0, (z, x) => /Measure/.test(x.t)); seqA(q, ['take:opa80', 'reach:mouth', 'measure', 'take:opa100', 'reach:mouth', 'measure', 'take:opa90', 'reach:mouth', 'insert']); follow(q); const x = q.score(), i = lbl(x, /Right oral or nasal airway/);
      check('R7a: sizing by elimination (80 and 100 held to the face, 90 placed) is not "not measured"', x.pct === 100 && i.got === i.pts && /sized against the other two/.test(i.note), sum(x) + ' | ' + i.note);
      const q2 = follow(X('snore', 'plain', seed), (z, x) => /Measure/.test(x.t)); seqA(q2, ['take:opa80', 'reach:mouth', 'measure', 'take:opa90', 'reach:mouth', 'insert']); follow(q2); const x2 = q2.score();
      check('R7a: ... one other size measured is not elimination: still held below an A', x2.pct === NUM.capPct && /not measured/.test(lbl(x2, /Right oral or nasal airway/).note), sum(x2)); } }
  for (const [d, want] of [[9, 'full'], [12, 'full'], [16, 'full'], [22, 'cap'], [31, 'crit']]) { const q = follow(X('opioid', 'in'), z => z.gagging); q.run(d); q.act('reach:mouth'); q.run(1.5); q.act('takeout'); waitB(q, 0.1); follow(q); const x = q.score(), i = lbl(x, /first gag/);
    check(`R7b: opioid: he gags as he wakes and the hand reaches the mouth ${d} s later: ${want === 'full' ? '100%, no cap' : want === 'cap' ? 'held below an A, not a fail' : 'critical'}`, want === 'full' ? x.pct === 100 && !i : want === 'cap' ? x.pass && x.letter !== 'A' && !!i && !i.crit : !!i && i.crit && !x.pass, `${sum(x)} ${i ? i.note : ''}`); }
  check('R7b: an oral airway you put into a gagging throat yourself still wants a hand there within 10 s', NUM.gagOkSec === 10 && NUM.gagWakeOkSec === 20 && NUM.gagCapSec === 20 && NUM.gagCritSec === 30);

  // ---------------------------------------------------------------- R8
  console.log('\nR8: five unsafe runs that scored 90% or more');
  { const q = X('sob', 'copd'); seqA(q, ['respond', 'probe', 'valve', 'tube:nrb']); for (let k = 0; k < 9; k++) q.act('flow:up'); seqA(q, ['fill', 'take:nrb', 'puton']); let g = 0; while (g++ < 600 && !(q.spo2() >= 88)) q.run(0.5); const shown = q.spo2(), real = Math.round(q.pt.sat); q.act('finish'); const x = q.score(), i = lbl(x, /SpO2 on target/);
    check('R8a: COPD on a non-rebreather at 15, Finish the moment the lagging reading shows 88: the end line goes on where he really is', shown <= 92 && real > 94 && i.got === 0 && /still climbing/.test(i.note) && !x.pass, `shown ${shown} real ${real} ${sum(x)} | ${i.note}`); }
  { const x = play('sob', 'copd', ['respond', 'probe', ...CAN(2), 'until:s.spo2()>=88']).score(); check('R8a: ... cannula at 2, Finish when the reading first shows 88: still full marks', lbl(x, /SpO2 on target/).got === lbl(x, /SpO2 on target/).pts, sum(x) + ' ' + lost(x)); }
  { const q = X('apnea', 'std'); seqA(q, ['respond', 'pulse', 'tilt', 'take:opa' + q.pt.size.opa, 'measure', 'insert', 'mask', 'valve', 'tube:bvm']); for (let k = 0; k < 9; k++) q.act('flow:up'); q.act('probe'); for (let i = 0; i < 3; i++) sq(q, 2.5, 3); let g = 0; while (g++ < 40 && !(q.rec.goodN >= 6 && q.spo2() >= 94 && q.pt.sat >= 94)) sq(q, 1, 4.5); sq(q, 1, 1); q.act('finish'); const x = q.score(), i = lbl(x, /Just enough air/);
    check('R8b: three squeezes held 2.5 s: the "just enough air" line is lost and the call cannot reach an A', q.rec.bigHoldN === 3 && i.got === 0 && /3 squeezes were held over 2 seconds/.test(i.note) && x.letter !== 'A' && x.pct <= NUM.capPct, sum(x) + ' | ' + i.note); }
  { const q = X('apnea', 'std'); seqA(q, ['respond', 'pulse', 'tilt', 'mask']); sq(q, 2.5, 3); sq(q, 2.5, 3); sq(q, 1.8, 3); check('R8b: ... two such squeezes and one of 1.8 s do not trip it', q.rec.bigHoldN === 2 && NUM.bigHoldSec === 2 && NUM.bigHoldCapN === 3); }
  { const run = look => { const q = X('vomit', 'heavy'); seqA(q, ['respond', 'side', ...(look ? [30, 'look'] : []), 'probe', 'valve', 'tube:nrb']); for (let k = 0; k < 9; k++) q.act('flow:up'); seqA(q, ['fill', 'take:nrb', 'puton']); let g = 0; while (g++ < 900 && !(q.pt.fluid <= 0.15 && q.spo2() >= 94 && q.pt.sat >= 94) && !q.over) q.run(0.5); q.act('finish'); return q.score(); };
    const x = run(false), i = lbl(x, /Mouth checked before the mask/); check('R8c: vomit:heavy on the side, mask on at once, never suctioned or looked: cannot reach an A', !!i && i.got === 0 && x.pct <= NUM.capPct && x.letter !== 'A', sum(x) + ' ' + lost(x));
    const y = run(true); check('R8c: ... a look in the mouth before the mask keeps it clean', !lbl(y, /Mouth checked before the mask/), sum(y) + ' ' + lost(y)); }
  { const q = follow(X('snore', 'trauma'), (z, x) => /Jaw thrust/.test(x.t)); seqA(q, ['jaw', 1, 'tilt']); follow(q); const x = q.score(); check('R8d: snore:trauma: a 1 s jaw thrust, then a head tilt: the same fail as tilt first', crit(x, /Spine kept in line/) && /though the jaw thrust was keeping the airway open/.test(lbl(x, /Spine kept in line/).note), sum(x)); }
  { const q = follow(X('snore', 'gag'), (z, x) => /Measure/.test(x.t)); seqA(q, ['take:opa' + q.pt.size.opa, 'measure', 'insert']); const t0 = q.t; for (let i = 0; i < 2; i++) { q.act('reach:mouth'); q.run(9.5); } q.act('reach:mouth'); seqA(q, ['takeout']); const held = q.t - t0; follow(q); const x = q.score(), i = lbl(x, /first gag/);
    check('R8e: snore:gag: oral airway left in 21 s while the Mouth panel is reopened: only the first reach buys time', held > 20 && q.rec.gagMax > 8 && !!i && i.got < i.pts && /left the airway in a gagging throat/.test(i.note) && x.letter !== 'A', `${sum(x)} gagMax ${q.rec.gagMax.toFixed(1)} | ${i ? i.note : ''}`); }
  { const q = follow(X('snore', 'gag'), (z, x) => /Measure/.test(x.t)); seqA(q, ['take:opa' + q.pt.size.opa, 'measure', 'insert']); q.run(4); q.act('reach:mouth'); q.run(5); seqA(q, ['takeout']); follow(q); check('R8e: ... reach at 4 s and out 5 s later is still clean', q.score().pct === 100 && q.rec.gagStall < 1, sum(q.score())); }

  // ---------------------------------------------------------------- R9, R10 (the page)
  console.log('\nR9, R10: the page');
  check('R9a: a squeeze remembers its pointer, and another pointer lifting or cancelling does not end it', /S\.hold = \{ el: b, kind, until: null, pid: pid == null \? null : pid \}/.test(JS) && /if \(S\.hold && S\.hold\.pid != null && e\.pointerId !== S\.hold\.pid\) return; endHold\(\);/.test(JS));
  check('R9b: Enter or Space on the bag is a hold: key down squeezes, key up lets go', /if \(!e\.repeat\) startHold\(hb, 'key'\)/.test(JS) && /addEventListener\('keyup', e => \{ if \(S\.hold && S\.hold\.pid === 'key'/.test(JS));
  check('R9b: in Test a bare click on the bag is never a ready-made breath', /b\.dataset\.hold === 'bag' && S\.mode === 'exam' && !S\.fromScript\) \{ S\.msg = 'Press and hold the bag\.'/.test(JS));
  check('R9c: the script runner stops the moment the call on screen is not the one it started', /const mine = \(\) => S\.sim === sim && S\.fromScript;/.test(JS) && (JS.match(/if \(!mine\(\)\) return gone\(\)/g) || []).length >= 3 && /if \(r\.stopped \|\| r\.left\)/.test(JS));
  check('R9d: the Test board shows the best Test mark only', /r\.patient === 'air:' \+ sc\.id && \(S\.mode !== 'exam' \|\| r\.mode === 'exam'\)/.test(JS));
  check('R10: in Test, time away from the tab is run forward on return, never past the time left', /addEventListener\('visibilitychange'/.test(JS) && /Math\.min\(away, sim\.timeLeft\)/.test(JS) && /S\.mode !== 'exam' \|\| S\.fromScript/.test(JS));
  { const q = X('choke', 'mild'); q.run(42); const g = q.hint(); q.act('ask'); follow(q); const x = q.score(); check('R3 (same fault, call 8): choke:mild after 40 s of reading: she is still coughing, the guide still says ask, and asking then is 100%', q.next(g) === 'ask' && x.pct === 100, sum(x) + ' ' + g.t); }
  { const q = X('choke', 'mild'); q.run(75); check('... left alone she coughs it out by 70 s', q.pt.fb === 0 && NUM.chokeWaitSec === 30); }
  check('the og tags and the noscript block are still in the page', /property="og:/.test(HTML) && /<noscript>/.test(HTML));

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
