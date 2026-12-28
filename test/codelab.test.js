// Code Lab engine checks: the device must behave like a defibrillator, every scenario must be winnable by following the guide,
// and every dangerous mistake must be caught. The "finding N" checks are the regression tests for the independent review.
// Run: node test/codelab.test.js
'use strict';
let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name + (detail ? '  [' + detail + ']' : '')); }
  else { fail++; console.log('  FAIL ' + name + (detail ? '  [' + detail + ']' : '')); }
}
const near = (a, b, tol) => Math.abs(a - b) <= tol;

(async () => {
  const E = await import('../codelab-engine.js');
  const { CodeSim, SCENARIOS, BENCH, NUM, ENERGIES, LEADS, DRUGS, TREATS, rng, autoplay, applyHint, casePolicy } = E;
  const fs = require('fs'), path = require('path'), src = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const cases = []; SCENARIOS.forEach(sc => (sc.variants || [null]).forEach(v => cases.push([sc, v])));
  const tag = (sc, v) => sc.id + (v ? ':' + v : '');
  const bench = (rhythm, o) => { const s = new CodeSim(BENCH, { seed: 1 }); if (rhythm) s._rhythm(rhythm, o); return s; };
  const armed = (s, sec) => { s.act('mode', 'defib'); s.act('pads'); s.act('charge'); s.run(sec || 6); return s; };
  const lbl = (r, re) => r.items.find(i => re.test(i.label));
  const QUICK = /^(dev:energy|dev:lead|pace:ma|pace:rate)$/;
  // Follows the guide like a learner who only presses what glows. `instead(h, sim)` may do something else for one hint and return true.
  const play = (sim, instead, onHint) => {
    let guard = 0;
    while (!sim.over && guard++ < 8000) {
      const h = sim.hint(); if (onHint) onHint(h, sim);
      if (instead && instead(h, sim)) { sim.run(1.5); continue; }
      sim.run(applyHint(sim, h) ? (QUICK.test(h.want) ? 0.4 : 1.5) : 1);
    }
    return sim;
  };
  // samples the ECG for `sec` seconds; returns peaks above `th`, the largest swing and how many sync markers and beat flags were raised
  const trace = (s, sec, th) => {
    let peaks = 0, up = false, mx = 0, sq = 0, n = 0, marks = 0, wasMark = false, big = 0;
    for (let i = 0; i < sec / 0.005; i++) {
      s.step(0.005); const v = s.w.ecg; mx = Math.max(mx, Math.abs(v)); sq += v * v; n++;
      if (v > (th || 0.55) && !up) { peaks++; up = true; } else if (v < (th || 0.55) * 0.5) up = false;
      if (s.w.mark && !wasMark) marks++; wasMark = !!s.w.mark; if (v > 2) big++;
    }
    return { peaks, mx, rms: Math.sqrt(sq / n), marks, big };
  };

  console.log('The table of numbers');
  check('defibrillation 120 to 200 J, default inside the range', NUM.defibJ[0] === 120 && NUM.defibJ[1] === 200 && NUM.defibDefaultJ >= 120 && NUM.defibDefaultJ <= 200, NUM.defibDefaultJ + ' J');
  check('epinephrine 1 mg every 3 to 5 minutes', NUM.epiMg === 1 && NUM.epiRepeatSec[0] === 180 && NUM.epiRepeatSec[1] === 300);
  check('amiodarone 300 then 150 mg', NUM.amioMg[0] === 300 && NUM.amioMg[1] === 150);
  check('atropine 1 mg, 3 mg ceiling; adenosine 6 then 12 mg', NUM.atropineMg === 1 && NUM.atropineMaxMg === 3 && NUM.adenosineMg[0] === 6 && NUM.adenosineMg[1] === 12);
  check('compressions 100 to 120 a minute in 2-minute cycles', NUM.compPerMin[0] === 100 && NUM.compPerMin[1] === 120 && NUM.metronome >= 100 && NUM.metronome <= 120 && NUM.cycleSec === 120);
  check('cardioversion guide energies sit inside their ranges', NUM.cvGuideJ.svt >= NUM.cvNarrowJ[0] && NUM.cvGuideJ.svt <= NUM.cvNarrowJ[1] && NUM.cvGuideJ.vt >= NUM.cvWideJ[0] && NUM.cvGuideJ.vt <= NUM.cvWideJ[1], `${NUM.cvGuideJ.svt} and ${NUM.cvGuideJ.vt} J`);
  check('every guide energy is a step on the energy key', ENERGIES.includes(NUM.defibDefaultJ) && ENERGIES.includes(NUM.cvGuideJ.svt) && ENERGIES.includes(NUM.cvGuideJ.vt) && ENERGIES[ENERGIES.length - 1] === 200);
  check('the engine says its numbers are not clinically reviewed', /not clinically reviewed/i.test(src('codelab-engine.js')));

  console.log('\nDevice: power, charge, disarm');
  {
    let s = bench();
    check('off: charge does nothing', !s.act('charge').ok && !s.dev.charging);
    s.act('mode', 'monitor'); check('monitor mode: charge refused', !s.act('charge').ok);
    s.act('mode', 'defib'); check('defib mode, no pads: charge refused', !s.act('charge').ok && /pads/i.test(s.act('charge').text));
    s.act('pads'); const r = s.act('charge'); check('pads on: charging starts', r.ok && s.dev.charging && !s.dev.charged);
    check('shock while still charging does nothing', !s.act('shock').ok && !s.shocks.length);
    s.run(3.8); const early = s.dev.charged; s.run(0.4);
    check('150 J takes about 4 seconds to charge', !early && s.dev.charged, 'ready at ' + s.dev.chargedAt.toFixed(1) + ' s');
    check('charged state raises the top alarm', s.alarm && s.alarm.pri === 'charged', s.alarm && s.alarm.text);
    s.act('disarm'); check('disarm dumps the charge without a shock', !s.dev.charged && !s.shocks.length);
    s.act('charge'); s.run(5); s.act('energy', 1); check('changing energy dumps the charge', !s.dev.charged && s.dev.energy === 170);
    s.act('charge'); s.run(5); s.act('mode', 'monitor'); check('leaving defib mode dumps the charge', !s.dev.charged && !s.dev.charging);
    s = armed(bench()); s.run(NUM.holdChargeSec + 1); check('a held charge dumps itself after 60 seconds', !s.dev.charged);
    s = armed(bench()); s.act('pads'); check('peeling the pads off dumps the charge', !s.dev.charged && !s.padsOn);
    s = bench(); s.act('mode', 'defib'); for (let i = 0; i < 20; i++) s.act('energy', -1); const lo = s.dev.energy; for (let i = 0; i < 20; i++) s.act('energy', 1);
    check('energy key runs 2 to 200 J and stops at the ends', lo === 2 && s.dev.energy === 200, lo + ' to ' + s.dev.energy);
    s = bench(); s.act('mode', 'monitor'); const seq = [0, 1, 2, 3].map(() => { s.act('lead'); return s.dev.lead; });
    check('lead key steps pads, I, II, III and round', s.dev.lead === 'pads' && seq.join() === 'I,II,III,pads', seq.join());
    s.act('lead', 'II'); s.run(1); const off = s.w.off; s.act('leads'); s.run(1);
    check('no electrodes: no trace; electrodes on: a trace', off && !s.w.off && s.srcOk);
  }

  console.log('\nDevice: shock, SYNC');
  {
    let s = armed(bench('vf')); s.act('clear'); const r = s.act('shock');
    check('unsynchronized shock fires at once', r.ok && s.shocks.length === 1 && !s.shocks[0].sync && s.shocks[0].safe && s.shocks[0].E === 150);
    check('shock uses up the charge and the clear call', !s.dev.charged && !s.clear);
    s = armed(bench('vf')); s.act('shock'); check('shock without calling clear is recorded as unsafe', s.shocks.length === 1 && !s.shocks[0].safe && s.crit.unsafe);
    s = armed(bench('vf')); s.act('clear'); s.act('cpr'); s.act('shock'); check('hands back on the chest cancel the clear', s.shocks.length === 1 && !s.shocks[0].safe);
    s = bench('svt'); s.act('mode', 'defib'); s.act('pads'); s.act('sync'); const tr = trace(s, 6);
    check('SYNC on: a marker on every R wave', near(tr.marks, s.rhy.rate / 10, 2), tr.marks + ' markers in 6 s at ' + s.rhy.rate + '/min');
    s.act('sync'); check('SYNC off: no markers', trace(s, 4).marks === 0);
    s.act('sync'); s.act('charge'); s.run(5); s.act('clear'); const t1 = s.t; const rr = s.act('shock'); const held = s.shocks.length === 0 && s.dev.pending > 0; s.run(1.2);
    check('synchronized shock waits, then fires on an R wave', rr.ok && held && s.shocks.length === 1 && s.shocks[0].sync && s.shocks[0].t - t1 <= 60 / 150 + 0.1, 'fired ' + (s.shocks[0] ? (s.shocks[0].t - t1).toFixed(2) : '--') + ' s after the press');
    check('SYNC switches itself off after the shock', !s.dev.sync);
    s = bench('vf'); s.act('mode', 'defib'); s.act('pads'); s.act('sync'); s.act('charge'); s.run(5); s.act('clear'); const nf = s.act('shock'); s.run(3);
    check('SYNC on in VF: nothing fires', !nf.ok && s.shocks.length === 0 && s.dev.charged, nf.text);
    check('SYNC off outside defib mode', (() => { const x = bench(); x.act('mode', 'defib'); x.act('sync'); x.act('mode', 'pacer'); return !x.dev.sync; })());
    s = armed(bench('vf')); s.act('energy', -1); s.act('energy', -1); s.act('charge'); s.run(5); s.act('clear'); s.act('shock'); s.run(3);
    check('a shock below 120 J does not defibrillate', s.dev.energy === 100 && s.shocks.length === 1 && s.eff === 0 && s.rhy.id === 'vf');
  }

  console.log('\nDevice: pacer');
  {
    let s = bench('chb'); s.act('pads');
    check('pacing only starts in pacer mode', !s.act('pace').ok && !s.pacer.on);
    s.act('mode', 'pacer'); check('pacer starts at 70 a minute and 0 mA', s.pacer.rate === 70 && s.pacer.ma === 0);
    for (let i = 0; i < 40; i++) s.act('prate', 1); const hi = s.pacer.rate; for (let i = 0; i < 40; i++) s.act('prate', -1); const lo = s.pacer.rate; for (let i = 0; i < 8; i++) s.act('prate', 1);
    check('rate key steps by 5 between 30 and 180', lo === 30 && hi === 180 && s.pacer.rate === 70);
    s.act('pace'); s.run(8); const before = s.capture, hr0 = s.hrTrue;
    check('0 mA: spikes with no capture, heart rate unchanged', s.pacing && !before && near(hr0, 32, 3), 'HR ' + Math.round(hr0));
    let n = 0; while (!s.capture && n++ < 40) { s.act('pma', 1); s.run(1); }
    check('capture arrives at the threshold current', s.capture && s.pacer.ma === s.thr && s.thr >= 60 && s.thr <= 70, s.pacer.ma + ' mA');
    s.run(12); check('with capture the pulse follows the pacer and pressure recovers', near(s.hrTrue, 70, 1) && s.sbp > 95, `HR ${Math.round(s.hrTrue)}, BP ${Math.round(s.sbp)}`);
    const tr = trace(s, 6, 0.5); check('a spike and then a wide beat for every paced cycle', near(tr.peaks, 14, 2), tr.peaks + ' deflections in 6 s at 70/min');
    s.act('pma', -1); s.act('pma', -1); s.run(6); check('dropping the current loses capture', !s.capture && near(s.hrTrue, 32, 3));
    s.act('mode', 'monitor'); check('leaving pacer mode stops pacing', !s.pacer.on && !s.pacing);
    s = bench(); s.act('pads'); s.act('mode', 'pacer'); s.act('pace'); for (let i = 0; i < 20; i++) s.act('pma', 1); s.run(6);
    check('demand pacing: a faster heart of its own is left alone', !s.capture && s.rhy.rate >= s.pacer.rate, 'own rate ' + s.rhy.rate);
    s = bench('chb'); s.act('mode', 'pacer'); check('no pads: pacing refused', !s.act('pace').ok);
  }

  console.log('\nRhythms on the trace');
  {
    const view = (rhythm, o, sec) => { const s = bench(rhythm, o); s.act('mode', 'defib'); s.act('pads'); s.run(2); return [s, trace(s, sec || 12)]; };
    let [s, tr] = view(null); check('sinus rhythm: one R wave per beat', near(tr.peaks, s.rhy.rate / 5, 2), `${tr.peaks} in 12 s at ${s.rhy.rate}/min`);
    [s, tr] = view('svt'); check('SVT: fast and regular, 150 or more', s.rhy.rate >= 150 && near(tr.peaks, s.rhy.rate / 5, 3), `${tr.peaks} in 12 s at ${s.rhy.rate}/min`);
    [s, tr] = view('chb'); check('complete block: a slow escape rhythm under 40', s.rhy.rate < 40 && near(tr.peaks, s.rhy.rate / 5, 2), `${tr.peaks} in 12 s`);
    check('monitor shows the counted rate', near(s.hrShown, s.rhy.rate, 4), String(s.hrShown));
    [s, tr] = view('asys'); check('asystole: a flat line', tr.mx < 0.12 && s.hrShown === 0 || tr.mx < 0.12, 'largest swing ' + tr.mx.toFixed(2));
    check('asystole raises a high alarm', s.alarm && s.alarm.pri === 'high', s.alarm && s.alarm.text);
    const [sc, coarse] = view('vf'); sc.V = 0.9; const c2 = trace(sc, 8); const [sf] = view('vf'); sf.V = 0.25; sf.run(3); const fine = trace(sf, 8);
    check('VF: chaotic, no countable rate, high alarm', sc.hrShown == null && sc.alarm && sc.alarm.pri === 'high' && coarse.rms > 0.15, 'rms ' + coarse.rms.toFixed(2));
    check('fine VF is smaller than coarse VF', fine.rms < c2.rms * 0.6 && fine.rms > 0.02, `coarse ${c2.rms.toFixed(2)}, fine ${fine.rms.toFixed(2)}`);
    [s, tr] = view('pvt'); check('pulseless VT: fast, wide, and no pulse', s.pulseless && s.cls === 'shock' && s.rhy.rate >= 150);
    [s] = view('pea'); check('PEA: an organised trace with no pulse', s.pulseless && s.cls === 'org' && s.rhy.rate > 0);
    [s] = view('vf'); s.act('cpr'); tr = trace(s, 6, 0.3); check('compressions swamp the trace at about 110 a minute', near(tr.peaks, 11, 3), tr.peaks + ' swings in 6 s');
    check('no rate is shown during compressions', s.hrShown == null);
    s = armed(bench('vf')); s.act('clear'); s.act('shock'); tr = trace(s, 1); check('a shock leaves a large artefact on the trace', tr.big > 0);
    s = bench(); s.leadsOn = true; s.art = 'shiver'; s.act('mode', 'monitor'); s.act('lead', 'II'); s.run(2); const sh = trace(s, 8);
    check('shivering: a noisy trace on a patient with a pulse', !!s.artNow && !s.pulseless && sh.rms > 0.08, 'rms ' + sh.rms.toFixed(2));
    s.act('leads'); s.run(2); check('re-siting the electrodes clears it', !s.art && !s.artNow);
    s = bench(); s.leadsOn = true; s.art = 'loose'; s.act('mode', 'monitor'); s.act('lead', 'II'); s.run(1); const inII = !!s.artNow; s.act('lead', 'I'); s.run(1);
    check('a loose electrode spoils some leads and spares another', inII && !s.artNow);
  }

  console.log('\nThe patient answers to time and treatment');
  {
    let s = bench('vf'); s.V = 0.9; s.run(60); const v1 = s.V; check('no compressions: the heart muscle runs down', v1 < 0.9 - 0.25, 'reserve ' + v1.toFixed(2));
    s.act('cpr'); s.act('vent'); s.run(60); check('compressions stop the slide', s.V >= v1, 'reserve ' + s.V.toFixed(2));
    s = bench('vf'); s.V = 0.9; s.run(170); check('untreated VF fades to a flat line', s.rhy.id === 'asys', 'at ' + Math.round(s.fx.faded || 0) + ' s');
    s = new CodeSim('vf', { seed: 1 }); s.run(NUM.noFlowDeathSec + 2); check('five minutes with no blood flow ends the case', s.over && s.over.reason === 'died');
    s = new CodeSim('vf', { seed: 1 }); s.act('cpr'); s.run(130); check('two minutes of compressions raises the rhythm-check prompt', s.chime >= 1 && s.cyc.t >= 120);
    s = bench(); s.act('cpr'); s.run(2); check('an awake patient pushes compressions away', !s.cpr && s.harm.cprAwake);
    s = bench(); const r = s.act('pulse'); s.run(NUM.pulseCheckSec + 0.5); check('a pulse check takes a few seconds and reports the rate', r.ok && s.known.pulse === true && /Pulse \d+/.test(s.says[s.says.length - 1].text), s.says[s.says.length - 1].text);
    s = bench('pea'); s.act('pulse'); s.run(7); check('PEA: rhythm on screen, no pulse at the neck', s.known.pulse === false);
  }

  console.log('\nFollowing only the guide wins every scenario');
  const VOC = /^(mode:(off|monitor|defib|pacer)|dev:(lead|energy|charge|shock|sync|disarm)|pace:(rate|ma|start)|pt:(respond|pulse|pads|leads)|team:(cpr|vent|clear|help|vagal)|drug:[a-z0-9]+|treat:[a-z]+|act:(causes|finish)|speed)$/;
  let hintBad = '', longest = '', widest = '', wants = new Set();
  const watch = (h, sim) => {
    if (!h || !h.t || !h.t.trim()) { hintBad = hintBad || `${tag(sim.scn, sim.variant)} empty hint at ${Math.round(sim.t)} s`; return; }
    if (!h.want && !h.wait) hintBad = hintBad || `${tag(sim.scn, sim.variant)} "${h.t}" has nothing to press and is not a wait`;
    if (h.want && !VOC.test(h.want)) hintBad = hintBad || `${tag(sim.scn, sim.variant)} unknown control ${h.want}`;
    if (h.want) wants.add(h.want);
    if (h.t.split(/\s+/).length > longest.split(/\s+/).length) longest = h.t;
    if (h.t.length > widest.length) widest = h.t;
  };
  for (const [sc, v] of cases) {
    const out = [1, 2, 3, 4, 5, 6].map(seed => {
      let waited = 0, last = 0, lastFast = false;   // the page runs the clock at 4x while the guide says wait
      const s = play(new CodeSim(sc.id, { seed, variant: v || undefined }), null, (h, sim) => { watch(h, sim); if (lastFast) waited += sim.t - last; last = sim.t; lastFast = !!h && h.want === 'speed'; }), r = s.score();
      return { r, s, real: Math.round(r.seconds - waited * 0.75) };
    });
    const ok = out.every(o => o.r.pct === 100 && o.r.pass && o.r.letter === 'A' && o.s.over.reason === 'done' && !o.r.crits.length);
    const worst = out.reduce((a, o) => (o.r.pct < a.r.pct ? o : a), out[0]);
    check(`${tag(sc, v)}: 100% on seeds 1 to 6`, ok, ok ? `${out[0].r.seconds} s, ${out[0].r.shocks} shocks` + (out[0].r.ccf != null ? `, hands on ${out[0].r.ccf}%` : '') : `${worst.r.pct}% ${worst.s.over.reason}: ` + worst.r.items.filter(i => i.got < i.pts).map(i => `${i.label} ${i.got}/${i.pts}`).join('; '));
    check(`${tag(sc, v)}: takes 4 minutes or less with waits at 4x`, out.every(o => o.real <= 240), `${out[0].r.seconds} s on the case clock, about ${out[0].real} s for the learner`);
  }
  for (const [sc, v] of cases) { const a = autoplay(sc.id, { seed: 9, variant: v || undefined }).score(); if (a.pct !== 100) hintBad = hintBad || `autoplay ${tag(sc, v)} ${a.pct}%`; }
  check('exported autoplay agrees', !hintBad, hintBad);
  check('every guide line is short', longest.split(/\s+/).length <= 10, `longest: "${longest}"`);
  check('the guide uses every kind of control', ['mode:defib', 'mode:pacer', 'dev:charge', 'dev:shock', 'dev:sync', 'dev:energy', 'dev:lead', 'pace:ma', 'pace:start', 'pt:pulse', 'team:cpr', 'team:clear', 'team:vagal', 'drug:epi1', 'drug:amio300', 'drug:atro1', 'drug:aden6', 'drug:aden12', 'drug:sed', 'treat:fluid', 'treat:decomp', 'act:causes', 'act:finish', 'speed'].every(w => wants.has(w)), [...wants].sort().join(' '));

  console.log('\nDoing nothing, or the wrong thing');
  for (const [sc, v] of cases) {
    const s = new CodeSim(sc.id, { seed: 2, variant: v || undefined }); s.run(sc.minutes * 60 + 2); const r = s.score();
    check(`${tag(sc, v)}: doing nothing fails`, s.over && !r.pass && r.pct < 50 && r.letter === 'F', `${r.pct}% ${s.over.reason}`);
  }
  {
    const fin = cases.map(([sc, v]) => { const s = new CodeSim(sc.id, { seed: 3, variant: v || undefined }); s.run(1); s.act('finish'); return s.score(); });
    check('pressing Finish straight away fails every scenario', fin.every(r => !r.pass), fin.map(r => r.pct).join(' '));
  }

  console.log('\nCritical misses');
  {
    const crit = (r, re) => r.crits.some(i => re.test(i.label));
    // shock with hands on: follow the guide but skip the clear call
    let s = play(new CodeSim('vf', { seed: 1 }), (h, sim) => { if (h.want === 'team:clear') { sim.act('shock'); return true; } }), r = s.score();
    check('VF: shock without calling clear is a critical miss', s.crit.unsafe && crit(r, /clear before every shock/i) && !r.pass && r.letter === 'F', `${r.pct}% ${r.letter}`);
    s = new CodeSim('asys', { seed: 1 }); armed(s); s.act('clear'); s.act('shock'); play(s); r = s.score();
    check('asystole: a shock is a critical miss, even with the rest done well', s.crit.nonshock && crit(r, /No shock for a flat line/) && !r.pass && r.letter === 'F' && r.pct >= 70, `${r.pct}% ${r.letter}`);
    s = new CodeSim('pea', { seed: 1, variant: 'bleed' }); armed(s); s.act('clear'); s.act('shock'); play(s); r = s.score();
    check('PEA: a shock is a critical miss', s.crit.nonshock && crit(r, /No shock for an organised rhythm/) && !r.pass, `${r.pct}% ${r.letter}`);
    s = play(new CodeSim('pea', { seed: 1, variant: 'bleed' }), h => /^treat:/.test(h.want || '')); r = s.score();
    check('PEA: cause never treated is a critical miss and there is no pulse back', crit(r, /Fluid given/) && s.roscAt == null && !r.pass, `${r.pct}% ${s.over.reason}`);
    s = new CodeSim('pea', { seed: 1, variant: 'bleed' }); s.act('causes'); s.act('treat', 'decomp'); play(s); r = s.score();
    check('PEA: needling a chest with no trapped air is a critical miss', s.harm.decomp && crit(r, /No needle/) && !r.pass, `${r.pct}%`);
    for (const v of ['svt', 'vt']) {
      s = new CodeSim('tachy', { seed: 1, variant: v }); s.act('respond'); s.act('pulse'); s.run(7); armed(s); s.act('clear'); s.act('shock'); s.run(2);
      const becameVf = s.rhy.id === 'vf' && s.pulseless; play(s); r = s.score();
      check(`fast heart ${v}: an unsynchronized shock causes VF and is a critical miss`, s.crit.unsync && becameVf && crit(r, /SYNC on for the shock/) && !r.pass && r.letter === 'F' && !!s.over, `${r.pct}%, ended ${s.over.reason}`);
    }
    s = new CodeSim('tachy', { seed: 1, variant: 'stable' }); armed(s); s.act('clear'); s.act('shock'); play(s); r = s.score();
    check('stable SVT: shocking instead of adenosine is a critical miss', crit(r, /No shock for a stable patient/) && !r.pass, `${r.pct}%`);
    s = play(new CodeSim('tachy', { seed: 1, variant: 'svt' }));
    check('fast heart: the guided path sedates before the shock', s.sedated && !s.harm.awake);
    for (const v of ['shiver', 'loose']) {
      s = new CodeSim('monitor', { seed: 1, variant: v }); s.act('lead', 'II'); s.act('leads'); armed(s); s.act('clear'); s.act('shock'); play(s); r = s.score();
      check(`monitor ${v}: shocking an awake patient for artefact is a critical miss`, s.harm.awake && crit(r, /No charge and no shock/) && crit(r, /checked before the defibrillator/) && !r.pass, `${r.pct}%`);
    }
    s = play(new CodeSim('brady', { seed: 1, variant: 'block' }), h => /^pace:/.test(h.want || '') || h.want === 'mode:pacer'); r = s.score();
    check('heart block: never pacing fails', !r.pass && lbl(r, /raised to capture/).got === 0, `${r.pct}% ${s.over.reason}`);
    s = new CodeSim('brady', { seed: 1, variant: 'sinus' }); s.act('drug', 'epi1'); play(s); r = s.score();
    check('slow heart: an arrest dose of epinephrine with a pulse is a critical miss', s.harm.epiPulse && crit(r, /arrest-dose epinephrine/) && !r.pass, `${r.pct}%`);
    s = new CodeSim('vf', { seed: 1 }); s.run(400); r = s.score();
    check('VF: nobody on the chest for 5 minutes is a critical miss', s.over.reason === 'died' && crit(r, /Blood flow/) && r.letter === 'F');
    s = play(new CodeSim('pvt', { seed: 1 }), h => h.want === 'dev:sync'); r = s.score();
    check('pulseless VT: leaving SYNC on loses marks', lbl(r, /SYNC off/).got === 0 && r.pct < 100, `${r.pct}%`);
    let peeked = false;
    s = play(new CodeSim('after', { seed: 1 }), (h, sim) => { if (!peeked && sim.shocks.length === 1 && sim.cpr && sim.cyc.t > 30) { peeked = true; sim.act('pulse'); sim.run(7); return true; } }); r = s.score();
    check('after the shock: stopping early to feel for a pulse loses marks', peeked && r.pct < 100 && lbl(r, /Full 2 minutes/).got === 0 && lbl(r, /at the 2-minute rhythm check/).got < 10, `${r.pct}%`);
    peeked = false;
    s = play(new CodeSim('vf', { seed: 1 }), (h, sim) => { if (!peeked && sim.shocks.length === 1 && sim.cpr && sim.cyc.t > 40) { peeked = true; sim.act('cpr'); sim.run(4); return true; } }); r = s.score();
    check('VF: pausing compressions mid-cycle to look loses marks', peeked && lbl(r, /Rhythm checked every 2 minutes/).got < lbl(r, /Rhythm checked every 2 minutes/).pts && r.pct < 100, `${r.pct}%`);
  }

  console.log('\nPartial credit and ranges');
  {
    let s = play(new CodeSim('brady', { seed: 1, variant: 'sinus' }), (h, sim) => { if (h.want === 'drug:atro1') { sim.act('drug', 'atro05'); return true; } }), r = s.score();
    check('atropine 0.5 mg: accepted with part marks', r.pass && lbl(r, /Atropine 1 mg/).got === 25, `${r.pct}%`);
    s = new CodeSim('brady', { seed: 1, variant: 'sinus' }); for (let i = 0; i < 4; i++) { s.act('drug', 'atro1'); s.run(2); } play(s); r = s.score();
    check('atropine past 3 mg loses the ceiling marks', lbl(r, /No more than 3 mg/).got === 0 && s.atroMg === 4);
    s = play(new CodeSim('tachy', { seed: 1, variant: 'stable' }), (h, sim) => { if (h.want === 'drug:aden6') { sim.act('drug', 'aden12'); return true; } }); r = s.score();
    check('adenosine 12 mg first: part marks', lbl(r, /Adenosine 6 mg/).got === 20, `${r.pct}%`);
    for (const [v, E, full] of [['svt', 50, true], ['svt', 100, true], ['vt', 100, true], ['vt', 120, true]]) {
      s = new CodeSim('tachy', { seed: 1, variant: v }); s.act('respond'); s.act('pulse'); s.run(7); s.act('mode', 'defib'); s.act('pads'); s.act('sync'); while (s.dev.energy !== E) s.act('energy', s.dev.energy < E ? 1 : -1);
      s.act('drug', 'sed'); s.act('charge'); s.run(5); s.act('clear'); s.act('shock'); s.run(3);   // shocked by hand at E: the guide would dial its own value
      play(s); r = s.score();
      check(`${v} cardioverted at ${E} J: full energy marks`, s.shocks.length === 1 && s.shocks[0].E === E && (lbl(r, /^Energy/).got === lbl(r, /^Energy/).pts) === full && r.pct === 100, `${r.pct}%`);
    }
    s = new CodeSim('tachy', { seed: 1, variant: 'svt' }); s.act('respond'); s.act('pulse'); s.run(7); s.act('drug', 'sed'); s.act('mode', 'defib'); s.act('pads'); s.act('sync'); while (s.dev.energy !== 200) s.act('energy', 1); s.act('charge'); s.run(6); s.act('clear'); s.act('shock'); s.run(3); play(s); r = s.score();
    check('SVT cardioverted at 200 J: converts, energy marks lost', s.convertedAt != null && lbl(r, /^Energy/).got < lbl(r, /^Energy/).pts, `${lbl(r, /^Energy/).got}/${lbl(r, /^Energy/).pts}`);
    s = new CodeSim('tachy', { seed: 1, variant: 'svt' }); s.act('respond'); s.act('pulse'); s.run(7); s.act('drug', 'sed'); s.act('mode', 'defib'); s.act('pads'); s.act('sync'); while (s.dev.energy !== 20) s.act('energy', -1); s.act('charge'); s.run(4); s.act('clear'); s.act('shock'); s.run(3);
    check('SVT at 20 J: too little, still fast', s.shocks.length === 1 && s.rhy.id === 'svt' && s.convertedAt == null);
    play(s); check('and the guide still gets the learner home', s.over.reason === 'done' && s.convertedAt != null);
    s = play(new CodeSim('brady', { seed: 1, variant: 'block' })); const thr = s.thr; s = new CodeSim('brady', { seed: 1, variant: 'block' });
    play(s, (h, sim) => { if (h.want === 'act:finish') { for (let i = 0; i < 8; i++) sim.act('pma', 1); sim.act('finish'); return true; } }); r = s.score();
    check('pacing far above threshold: margin marks halved', lbl(r, /margin/).got === 7 && s.pacer.ma >= thr + 40, `${s.pacer.ma} mA over a ${thr} mA threshold`);
    s = new CodeSim('vf', { seed: 1 }); s.run(100); play(s); r = s.score();
    check('VF: a late start costs the first-shock marks', lbl(r, /First shock/).got < lbl(r, /First shock/).pts && r.pct < 100, `${r.pct}%`);
    s = play(new CodeSim('vf', { seed: 1 }), (h, sim) => { if (sim.awaitResume != null && sim.t - sim.awaitResume < 14) return true; }); r = s.score();
    check('VF: slow back onto the chest after a shock costs marks', lbl(r, /back on within 10 s/).got < lbl(r, /back on within 10 s/).pts, lbl(r, /back on within 10 s/).note);
    s = play(new CodeSim('vf', { seed: 1 }), h => /^drug:/.test(h.want || '')); r = s.score();
    check('VF: no drugs given loses the drug marks only', lbl(r, /Epinephrine/).got === 0 && lbl(r, /Amiodarone/).got === 0 && r.pct === 80, `${r.pct}%`);
    s = play(new CodeSim('vf', { seed: 1 }), h => h.want === 'team:vent'); r = s.score();
    check('VF: no breaths loses the breath marks', lbl(r, /Breaths/).got === 0, `${r.pct}%`);
    s = new CodeSim('vf', { seed: 1 }); s.act('mode', 'defib'); s.act('energy', 1); s.act('energy', 1); play(s); r = s.score();
    check('VF at 200 J: accepted', s.shocks.every(x => x.E === 200) && r.pct === 100);
  }

  console.log('\nOff the path, the guide always has a next step');
  {
    const ACTS = [['mode', 'off'], ['mode', 'monitor'], ['mode', 'defib'], ['mode', 'pacer'], ['lead'], ['energy', 1], ['energy', -1], ['charge'], ['disarm'], ['sync'], ['shock'], ['metro'], ['prate', 1], ['prate', -1], ['pma', 1], ['pma', 1], ['pma', -1], ['pace'],
      ['respond'], ['breath'], ['pulse'], ['pads'], ['leads'], ['cpr'], ['vent'], ['clear'], ['help'], ['vagal'], ['causes'], ['drug', 'epi1'], ['drug', 'amio300'], ['drug', 'amio150'], ['drug', 'atro1'], ['drug', 'atro05'], ['drug', 'aden6'], ['drug', 'aden12'], ['drug', 'sed'], ['drug', 'epiinf'], ['treat', 'fluid'], ['treat', 'decomp'], ['treat', 'calcium']];
    let runs = 0, ended = 0, bad = '', reasons = {}, emptied = hintBad, finFail = '', finOk = 0, lostN = 0, noLine = '', dead = '';
    // Finish may glow only while the sheet would pass; the one exception is the honest "points are already lost" line, and that only when it would fail
    const fin = (h, s2) => {
      if (!h || !h.t || !String(h.t).trim()) { noLine = noLine || `${tag(s2.scn, s2.variant)} at ${Math.round(s2.t)} s`; return; }
      if (h.want !== 'act:finish') return;
      const ok = s2.score('done').pass;
      if (h.lost) { lostN++; if (ok) finFail = finFail || `${tag(s2.scn, s2.variant)}: "lost" line shown while the sheet passes`; }
      else if (ok) finOk++; else finFail = finFail || `${tag(s2.scn, s2.variant)} seed ${s2.seed}: "${h.t}" at ${s2.score('done').pct}%`;
    };
    hintBad = '';
    for (const [sc, v] of cases) for (let seed = 1; seed <= 25; seed++) {
      const R = rng(seed * 7919 + sc.id.length), s = new CodeSim(sc.id, { seed, variant: v || undefined }), n = 3 + Math.floor(R() * 30);
      for (let i = 0; i < n && !s.over; i++) { const a = ACTS[Math.floor(R() * ACTS.length)]; s.act(a[0], a[1]); if (!s.over) { fin(s.hint(), s); watch(s.hint() || { t: 'x', wait: true }, s); } s.run(0.2 + R() * 6); }
      let guard = 0, same = 0, lastKey = '';
      while (!s.over && guard++ < 4000) {
        const h = s.hint(); watch(h, s); fin(h, s); const did = applyHint(s, h), key = h ? h.t + '|' + h.want : '';
        same = h && h.want && h.want !== 'speed' && !did && key === lastKey ? same + 1 : 0; lastKey = key;   // a step whose press does nothing, over and over
        if (same > 12) { dead = dead || `${tag(sc, v)} seed ${seed}: "${h.t}" with the device ${s.dev.mode}`; break; }
        s.run(did ? (QUICK.test(h.want) ? 0.4 : 1.5) : 1);
      }
      runs++; if (s.over) { ended++; reasons[s.over.reason] = (reasons[s.over.reason] || 0) + 1; } else bad = bad || `${tag(sc, v)} seed ${seed} stuck at "${(s.hint() || {}).t}"`;
      const r = s.score(); if (!(r.pct >= 0 && r.pct <= 100) || !/^[ABCF]$/.test(r.letter)) bad = bad || `${tag(sc, v)} seed ${seed} score ${r.pct} ${r.letter}`;
    }
    check(`${runs} runs of random presses then the guide: every one reaches a debrief`, ended === runs && !bad, bad || Object.keys(reasons).map(k => `${k} ${reasons[k]}`).join(', '));
    check('most of them still finish by the guide, not the clock', (reasons.done || 0) >= runs * 0.85, `${reasons.done || 0} of ${runs}`);
    check('the guide line was never empty and always named a real control', !hintBad, hintBad);
    check('fuzz: the guide has no line: zero times', !noLine, noLine);
    check('finding 19: every guide line fits one line of a 390 px phone (45 characters)', widest.length <= 45, `widest: "${widest}" (${widest.length})`);
    check('fuzz: the guide offers Finish while the grade fails: zero times', !finFail && finOk > 100, finFail || `Finish offered ${finOk} times with a passing sheet; the lost-points line ${lostN} times, each with a failing one`);
    check('fuzz: no step whose press does nothing (finding 14)', !dead, dead);
    hintBad = emptied;
  }

  console.log('\nSeeds, variants and the score sheet');
  {
    const a = play(new CodeSim('vf', { seed: 5 })), b = play(new CodeSim('vf', { seed: 5 }));
    check('same seed, same run', a.t === b.t && a.score().pct === b.score().pct && a.w.ecg === b.w.ecg && a.log.length === b.log.length);
    const vs = new Set(); for (let seed = 1; seed <= 40; seed++) vs.add(new CodeSim('tachy', { seed }).variant);
    check('seeds reach every variant', vs.size === 3, [...vs].join(' '));
    check('a variant can be forced', new CodeSim('tachy', { seed: 1, variant: 'stable' }).variant === 'stable' && new CodeSim('pea', { seed: 1, variant: 'tension' }).variant === 'tension');
    check('an unknown variant falls back to a real one', ['bleed', 'tension'].includes(new CodeSim('pea', { seed: 1, variant: 'nope' }).variant));
    let threw = false; try { new CodeSim('nope'); } catch (e) { threw = true; } check('an unknown scenario throws', threw);
    check('eight scenarios, unique ids, short names', SCENARIOS.length === 8 && new Set(SCENARIOS.map(s => s.id)).size === 8 && SCENARIOS.every(s => s.name.length <= 24 && s.line.length <= 44 && s.task.length <= 44 && s.minutes >= 4 && s.minutes <= 10));
    let ok = true, why = '';
    for (const [sc, v] of cases) for (const kind of ['guide', 'nothing', 'finish']) {
      const s = new CodeSim(sc.id, { seed: 4, variant: v || undefined });
      if (kind === 'guide') play(s); else if (kind === 'nothing') s.run(sc.minutes * 60 + 2); else { s.run(20); s.act('finish'); }
      // the scenario's own lines come first (q.base of them) and add to 100; "After the shock" drops its 20-point re-arrest line when VF never returned (finding 3)
      const q = s.score(), sum = q.items.slice(0, q.base).reduce((n, i) => n + i.pts, 0), want = sc.id === 'after' && !q.items.some(i => /^VF spotted again/.test(i.label)) ? 80 : 100;
      const bad = sum !== want ? 'adds to ' + sum : !Number.isInteger(q.pct) || q.pct < 0 || q.pct > 100 ? 'pct ' + q.pct : !/^[ABCF]$/.test(q.letter) ? 'letter' : !(q.minSpo2 >= 0 && q.minSpo2 <= 100) ? 'minSpo2 ' + q.minSpo2 : !Number.isInteger(q.seconds) ? 'seconds' : typeof q.pass !== 'boolean' ? 'pass'
        : ('code:' + sc.id).length > 40 ? 'patient id too long' : s.variant && s.variant.length > 20 ? 'variant too long' : (q.items.find(i => !(typeof i.label === 'string' && i.label.length > 0 && i.label.length <= 80 && Number.isInteger(i.got) && i.got >= 0 && i.got <= i.pts && typeof i.note === 'string' && i.note.length > 0 && i.note.length < 140 && typeof i.crit === 'boolean')) || {}).label;
      if (bad) { ok = false; why = why || `${tag(sc, v)} ${kind}: ${bad}`; }
      if (q.pass !== (q.pct >= 80 && !q.crits.length)) { ok = false; why = why || `${tag(sc, v)} ${kind}: pass rule`; }
      if (!Array.isArray(q.notes) || q.notes.some(n => typeof n !== 'string' || !n.trim() || n.length > 220)) { ok = false; why = why || `${tag(sc, v)} ${kind}: notes`; }
    }
    check('every score sheet adds to 100 with short labels and one-line reasons', ok, why);
    check('pass means 80% or more with no critical miss', ok);
    check('every scenario has at least one critical item', cases.every(([sc, v]) => play(new CodeSim(sc.id, { seed: 1, variant: v || undefined })).score().items.some(i => i.crit)));
    check('drug and treatment lists have unique ids and plain doses', new Set(DRUGS.map(d => d.id)).size === DRUGS.length && DRUGS.every(d => d.name && d.dose) && new Set(TREATS.map(t => t.id)).size === TREATS.length && LEADS[0] === 'pads');
  }

  // ------------------------------------------------------------------------------------------------------------------
  // The independent review's 20 findings, one or more regression checks each. The runs are the reviewer's own reproductions.
  console.log('\nReview findings 1 to 20');
  {
    const mk = (id, v, o) => new CodeSim(id, Object.assign({ seed: 1, variant: v || undefined }, o || {}));
    const drive = (sim, seq) => { for (const x of seq) { if (typeof x === 'number') sim.run(x); else if (typeof x === 'function') x(sim); else sim.act(x[0], x[1]); } return sim; };
    // follows the guide until `until(h, sim)` is true (returns that hint) or the case ends; `instead` as in play()
    const follow = (sim, until, instead) => { let g = 0; while (!sim.over && g++ < 8000) { const h = sim.hint(); if (until && until(h, sim)) return h; if (instead && instead(h, sim)) { sim.run(1.5); continue; } sim.run(applyHint(sim, h) ? (QUICK.test(h.want) ? 0.4 : 1.5) : 1); } return null; };
    const crit = (r, re) => r.crits.some(i => re.test(i.label)), got = (r, re) => { const i = lbl(r, re); return i ? i.got : null; }, full = (r, re) => { const i = lbl(r, re); return !!i && i.got === i.pts; };
    const sum = r => `${r.pct}% ${r.letter}${r.pass ? ' pass' : ' fail'}` + (r.crits.length ? ' crit: ' + r.crits.map(i => i.label).join(' + ') : '');
    const notes = r => (r.notes || []).join(' | ');
    // the reviewer's slow learner: looks at each new step for `per` seconds, then presses whatever glows; a held +/- key repeats quickly
    const slow = (id, v, per, guided) => {
      const sim = mk(id, v, { guided }); let guard = 0, last = null;
      while (!sim.over && guard++ < 20000) {
        const h = sim.hint();
        if (!h || !h.want || h.want === 'speed' || h.wait) { sim.run(0.5); continue; }
        sim.run(QUICK.test(h.want) && h.want === last ? 0.5 : per); if (sim.over) break;
        const h2 = sim.hint();
        if (!h2 || !h2.want || h2.want === 'speed') { last = null; continue; }
        applyHint(sim, h2); last = h2.want;
        if (/^(drug|treat):/.test(h2.want)) sim.run(Math.min(per, 6));
      }
      return sim;
    };
    let s, r;

    // ---- 1: dangerous actions are scored in every scenario
    s = drive(mk('brady', 'sinus'), [['respond'], ['pulse'], 7, ['mode', 'defib'], ['pads'], ['charge'], 6, ['shock'], 2, ['cpr'], ['charge'], 6, ['clear'], ['shock'], 1, ['cpr'], 10, ['pulse'], 7, ['drug', 'atro1'], 30, ['finish']]); r = s.score();
    check('finding 1: an unsynchronized, hands-on shock on an awake slow heart is critical', !r.pass && r.letter === 'F' && crit(r, /Nobody touching/) && crit(r, /unsynchronized shock/i) && !!lbl(r, /Not awake for a shock/), sum(r));
    s = mk('vf'); follow(s, (h, sim) => sim.roscAt != null && h && h.want === 'pt:pulse'); drive(s, [['charge'], 6, ['clear'], ['shock'], 1]); const reVf = s.rhy.id === 'vf'; follow(s); r = s.score();
    check('finding 1: shocking the restarted rhythm instead of feeling for a pulse is critical', reVf && s.crit.unsync && !r.pass && r.letter === 'F' && crit(r, /unsynchronized shock/i), sum(r));
    s = mk('after'); follow(s, (h, sim) => sim.shocks.length === 1 && sim.cpr); drive(s, [10, ['charge'], 6, ['clear'], ['shock']]); follow(s); r = s.score();
    check('finding 1: a second shock stacked onto the restarted rhythm is critical', s.crit.unsync && !r.pass && r.letter === 'F' && crit(r, /unsynchronized shock/i), sum(r));
    s = drive(mk('vf'), [['respond'], ['help'], ['pulse'], 7, ['mode', 'defib'], ['pads'], 170, ['charge'], 6, ['clear'], ['shock'], ['finish']]); r = s.score();
    check('finding 1: shocking a flat line is critical in a case with no flat-line item of its own', s.crit.nonshock && crit(r, /nothing to shock/) && r.letter === 'F', sum(r));
    s = drive(mk('brady', 'sinus'), [['drug', 'amio300'], ['drug', 'amio300'], ['drug', 'aden12'], ['cpr'], 2]); follow(s); r = s.score();
    check('finding 1: drugs with no reason and compressions on an awake patient cost the A', r.pct < 90 && r.letter !== 'A' && got(r, /Right drug/) === 0 && got(r, /No compressions on an awake patient/) === 0 && !r.crits.length, sum(r));
    s = drive(mk('tachy', 'stable'), [['drug', 'atro1'], ['drug', 'epiinf'], ['cpr'], 2, ['drug', 'amio300']]); follow(s); r = s.score();
    check('finding 1: atropine, a drip and amiodarone for a stable fast heart cost the A', r.pct < 90 && got(r, /Right drug/) === 0, sum(r));
    s = mk('brady', 'sinus'); follow(s, h => h.want === 'drug:atro1'); drive(s, [['cpr'], 2]); follow(s); r = s.score();
    check('finding 1: one brief slip that is corrected is a B, not an F', s.harm.cprAwake && r.pass && r.letter === 'B' && !r.crits.length, sum(r));

    // ---- 2: no pass for an arrest with no compressions
    s = drive(mk('monitor', 'real'), [['lead', 'II'], ['respond'], ['pulse'], 7, ['mode', 'defib'], ['pads'], ['charge'], 5, ['clear'], ['shock'], 1, ['finish']]); r = s.score();
    check('finding 2: one shock, no compressions ever, then Finish fails', !r.pass && r.letter === 'F' && crit(r, /Compressions started in the arrest/) && got(r, /back on within 10 s/) === 0, sum(r) + ' | ' + lbl(r, /back on within 10 s/).note);
    s = mk('vf'); follow(s, (h, sim) => sim.shocks.length === 3); s.run(1); s.act('finish'); r = s.score();
    check('finding 2: Finish straight after the last shock loses the resume marks and is critical', s.shocks.length === 3 && got(r, /back on within 10 s/) === 0 && crit(r, /Not left without a pulse/) && !r.pass, sum(r));
    s = mk('asys'); follow(s, (h, sim) => sim.t > 60 && sim.cpr); s.act('finish'); r = s.score();
    check('finding 2: walking away from a running code is never an A', r.letter !== 'A' && !!lbl(r, /Code run until a pulse was found|Not left without a pulse/), sum(r));
    check('finding 2: a guided arrest never lets Finish glow before the pulse is confirmed', cases.every(([sc, v]) => { let bad = false; play(mk(sc.id, v), null, (h, sim) => { if (h && h.want === 'act:finish' && sim.code) bad = true; }); return !bad; }));

    // ---- 3: "After the shock" does not fail a learner who confirmed the pulse and finished before VF returned
    s = mk('after'); follow(s, (h, sim) => sim.roscKnownAt != null); const stay = s.hint(), task3 = s.task ? s.task() : ''; s.act('finish'); r = s.score();
    check('finding 3: pulse confirmed, then Finish before VF returns: the re-arrest item is dropped and the run passes', r.pass && r.pct === 100 && !lbl(r, /VF spotted again/) && r.items.slice(0, r.base).reduce((n, i) => n + i.pts, 0) === 80, sum(r));
    check('finding 3: the guide and the Test task line both say to stay with the patient', /^Stay with him\. Watch the monitor\.$/.test(stay.t) && stay.wait && stay.want !== 'act:finish' && task3 === 'Stay with him. Watch the monitor.', `${stay.t} / ${task3}`);
    s = mk('after'); follow(s, (h, sim) => sim.shocks.length === 1 && sim.cpr); s.run(20); s.act('finish'); r = s.score();
    check('finding 3: finishing with no pulse confirmed still fails, and the note says what happened', !r.pass && /ended before a pulse was confirmed/.test(lbl(r, /VF spotted again/).note), lbl(r, /VF spotted again/).note);
    s = play(mk('after')); r = s.score();
    check('finding 3: staying for the second arrest still scores the full sheet', r.pct === 100 && full(r, /VF spotted again/) && s.fx.refib != null);

    // ---- 4: Practice mode waits for a slow reader; Test mode keeps real time
    for (const per of [6, 10, 15, 20, 30]) {
      const bad = cases.map(([sc, v]) => { const q = slow(sc.id, v, per, true), x = q.score(); return x.pct === 100 && x.pass && q.over.reason === 'done' ? '' : `${tag(sc, v)} ${x.pct}% ${q.over.reason}: ${x.items.filter(i => i.got < i.pts).map(i => i.label).join('; ')}`; }).filter(Boolean);
      check(`finding 4: follow-the-glow at ${per} s per click scores 100% in all ${cases.length} scenario/variants (Practice)`, !bad.length, bad.slice(0, 3).join(' | '));
    }
    s = mk('vf', null, { guided: true }); s.run(30); const heldAt = s.t, wasHeld = s.held; s.act('respond'); s.run(2); const ran = s.t - heldAt; s.act('help'); s.act('pulse'); s.run(5.5);
    check('finding 4: the patient clock stops about 4 s into an unread step and runs again on the press', wasHeld === true && near(heldAt, NUM.readSec, 0.3) && near(ran, 2, 0.1), `stopped at ${heldAt.toFixed(1)} s of 30, then ran ${ran.toFixed(1)} s`);
    check('finding 4: a step that needs no press (a pulse check under way) is never held', s.held === false && s.busy != null && s.t > heldAt + 7);
    s = mk('tachy', 'vt', { guided: true }); s.run(400); const noCrash = !s.fx.crash; s = mk('tachy', 'vt'); s.run(400);
    check('finding 4: scheduled crashes wait in Practice and still come in Test', noCrash && !!s.fx.crash);
    s = armed(mk('vf', null, { guided: true }), 3); s.act('metro'); s.run(3); const chg4 = s.dev.charged; s.run(120); const keeps = chg4 && s.dev.charged; s = armed(mk('vf'), 6); s.run(120);
    check('finding 4: a charge is not dumped while the Practice clock waits; in Test it is', keeps && !s.dev.charged);
    r = slow('vf', null, 20, false).score();
    check('finding 4: the same slow learner in Test mode is on real time and loses marks', r.pct < 100, sum(r));

    // ---- 5 and 12: defensible alternatives get full credit
    s = drive(mk('tachy', 'svt'), [['respond'], ['pulse'], 7, ['mode', 'monitor'], ['pads'], ['drug', 'aden6'], 10, ['drug', 'aden12'], 12, ['pulse'], 7, ['finish']]); r = s.score();
    check('finding 5: unstable narrow regular tachycardia converted by adenosine with no shock is a full pass', r.pass && r.pct === 100 && !lbl(r, /SYNC on for the shock|Team clear/) && !r.crits.length, sum(r));
    s = mk('tachy', 'svt'); follow(s, h => h.want === 'mode:defib'); drive(s, [['drug', 'aden6'], 9]); follow(s); r = s.score();
    check('finding 5: adenosine tried, then a prompt synchronized shock, keeps 100%', s.shocks.length === 1 && r.pct === 100, sum(r));
    s = drive(mk('tachy', 'svt'), [['respond'], ['pulse'], 7, ['drug', 'aden6'], 10, ['finish']]); r = s.score();
    check('finding 5: no shock and still fast is still a fail', !r.pass, sum(r));
    s = drive(mk('brady', 'block'), [['respond'], ['pulse'], 7, ['mode', 'pacer'], ['pads'], ['pace']]); while (!s.capture) { s.act('pma', 1); s.run(0.5); } drive(s, [5, ['pulse'], 7, ['pma', 1], ['drug', 'sed'], 40, ['finish']]); r = s.score();
    check('finding 12: complete block paced straight away, no atropine: 100%', r.pct === 100 && r.pass && /Paced without waiting/.test(lbl(r, /Atropine/).note), sum(r) + ' | ' + lbl(r, /Atropine/).note);
    s = drive(mk('brady', 'block'), [['respond'], ['pulse'], 7, ['mode', 'pacer'], ['pads']]); const hb = s.hint(); let askedAtro = false; follow(s, h => { if (/^drug:atro/.test(h.want || '')) askedAtro = true; return false; }); r = s.score();
    check('finding 12: the guide does not send a learner who chose the pacer back to atropine', !!hb && /^pace:/.test(hb.want || '') && !askedAtro && r.pct === 100, (hb && hb.t) + ' | ' + sum(r));
    s = drive(mk('brady', 'sinus'), [['respond'], ['pulse'], 7, ['mode', 'pacer'], ['pads'], ['pace']]); while (!s.capture) { s.act('pma', 1); s.run(0.5); } drive(s, [['pma', 1], 5, ['pulse'], 7, ['drug', 'sed'], 40, ['finish']]); r = s.score();
    check('finding 12: slow sinus rhythm paced safely with no atropine is not a critical fail', !r.crits.length && lbl(r, /Atropine 1 mg given/).crit === false && r.letter === 'C', sum(r) + ' | ' + lbl(r, /Atropine 1 mg given/).note);
    s = drive(mk('brady', 'sinus'), [['respond'], ['pulse'], 7, 5, ['finish']]); r = s.score();
    check('finding 12: no atropine and still slow stays critical', crit(r, /Atropine 1 mg given/) && !r.pass, sum(r));

    // ---- 6: hands-off time and rhythm checks
    s = mk('vf'); follow(s, null, (h, sim) => { if (h.want === 'team:cpr' && /while (it )?charg/i.test(h.t)) { sim.act('charge'); sim.run(38); return true; } }); r = s.score();
    check('finding 6: about 45 s hands off before every shock is critical', !r.pass && r.letter === 'F' && crit(r, /Longest pause in compressions/), sum(r));
    let did = 0; s = mk('vf'); follow(s, null, (h, sim) => { if (!did && sim.cyc.n === 2 && sim.cyc.t > 30 && sim.cpr) { did = 1; sim.act('cpr'); sim.run(60); sim.act('cpr'); return true; } }); r = s.score();
    check('finding 6: one unexplained 60 s pause is critical', did === 1 && !r.pass && crit(r, /Longest pause in compressions/), sum(r));
    const pauseRun = secs => { let d = 0; const q = mk('vf'); follow(q, null, (h, sim) => { if (!d && sim.cyc.n === 2 && sim.cyc.t > 30 && sim.cpr) { d = 1; sim.act('cpr'); sim.run(secs); sim.act('cpr'); return true; } }); return q.score(); };
    const p8 = pauseRun(8), p15 = pauseRun(15), p25 = pauseRun(25);
    check('finding 6: longest pause: full marks to 10 s, half to 20 s, none to 30 s, and only beyond that critical', !lbl(p8, /Longest pause/) && got(p15, /Longest pause/) === 10 && got(p25, /Longest pause/) === 0 && !crit(p25, /Longest pause/) && p25.pass && p25.letter === 'B', `8 s ${sum(p8)}; 15 s ${sum(p15)}; 25 s ${sum(p25)}`);
    s = mk('asys'); follow(s, null, (h, sim) => sim.cyc.n >= 1 && sim.cpr && h.want === 'team:cpr'); r = s.score();
    check('finding 6: an arrest run with no rhythm check after the first loses more than 5 points and the A', r.letter !== 'A' && got(r, /Rhythm looked at every 2 minutes/) === 0 && lbl(r, /Rhythm looked at every 2 minutes/).pts > 5 && s.missed >= 1, sum(r));
    check('finding 6: the guided path never trips the pause or the missed-check lines', cases.every(([sc, v]) => { const q = play(mk(sc.id, v)).score(); return !lbl(q, /Longest pause|Rhythm looked at/); }));

    // ---- 7: drug dose and timing
    let lastE = 0; s = mk('asys'); follow(s, null, (h, sim) => { if (sim.epi.length && sim.t - lastE > 45 && sim.cpr) { lastE = sim.t; sim.act('drug', 'epi1'); sim.act('drug', 'amio300'); sim.act('drug', 'aden12'); sim.act('drug', 'atro1'); sim.act('drug', 'epiinf'); } return false; }); r = s.score();
    check('finding 7: epinephrine every 45 s with a mix of wrong drugs is a critical overdose', !r.pass && r.letter === 'F' && crit(r, /Right drug, right dose/), sum(r) + ' | ' + (lbl(r, /Right drug/) || {}).note);
    s = mk('vf'); follow(s, null, (h, sim) => { if (h.want === 'drug:epi1') { for (let i = 0; i < 3; i++) sim.act('drug', 'epi1'); for (let i = 0; i < 3; i++) sim.act('drug', 'amio300'); return true; } }); r = s.score();
    check('finding 7: epinephrine 3 mg at once and amiodarone 900 mg is critical', !r.pass && crit(r, /Right drug, right dose/), sum(r));
    s = mk('brady', 'sinus'); for (let i = 0; i < 5; i++) s.act('drug', 'atro1'); follow(s); r = s.score();
    check('finding 7: atropine 5 mg is critical', s.atroMg === 5 && !r.pass && crit(r, /Right drug, right dose/), sum(r));
    s = mk('vf'); let twice = 0; follow(s, null, (h, sim) => { if (h.want === 'drug:epi1' && !twice) { twice = 1; sim.act('drug', 'epi1'); sim.run(60); sim.act('drug', 'epi1'); return true; } }); r = s.score();
    check('finding 7: one dose repeated a minute early loses marks but is not critical', s.epi.length >= 2 && r.pass && !r.crits.length && got(r, /Epinephrine 1 mg/) === 5, sum(r));
    s = drive(mk('asys'), [['drug', 'epi1'], 5, ['finish']]); r = s.score();
    check('finding 7: epinephrine with no compressions scores nothing and says why', got(r, /Epinephrine 1 mg early/) === 0 && /nobody compressing/.test(lbl(r, /Epinephrine 1 mg early/).note), lbl(r, /Epinephrine 1 mg early/).note);

    // ---- 8: two safety steps are no longer optional
    s = mk('brady', 'block'); follow(s, null, (h, sim) => { if (h.want === 'pt:pulse' && sim.capture) { if (sim.pacer.ma < sim.thr + 5) sim.act('pma', 1); else if (!sim.sedated) sim.act('drug', 'sed'); else if (sim.sbp >= 90) sim.act('finish'); return true; } }); r = s.score();
    check('finding 8: capture never confirmed with a pulse caps the grade at C', s.over.reason === 'done' && !r.pass && r.letter === 'C' && r.pct <= 79 && !!r.capped && got(r, /Capture confirmed/) === 0, sum(r) + ' | ' + r.capped);
    s = mk('tachy', 'vt'); follow(s, null, (h, sim) => { if (h.want === 'drug:sed') { if (!sim.dev.charged && !sim.dev.charging) sim.act('charge'); else if (!sim.clear) sim.act('clear'); else sim.act('shock'); return true; } }); r = s.score();
    check('finding 8: cardioversion of a wide-awake patient drops below an A', s.harm.awake && r.pass && r.letter === 'B' && got(r, /Sedation before the shock/) === 0, sum(r));

    // ---- 9: nothing in Test mode gives the answer away
    const js = src('codelab.js'), css = src('codelab.css'), html = src('codelab.html'), eng = src('codelab-engine.js');
    check('finding 9: the Test board shows "Case n" and the presenting line, never the scenario name or teaching line', /test \? caseNo\(sc\) : sc\.name/.test(js) && /test \? sc\.patient\.why : sc\.line/.test(js) && /if \(was !== S\.mode[^\n]*drawCases\(\)/.test(js));
    check('finding 9: the title bar and the tab title use the same rule', /caseName'\)\.innerHTML = `<span>\$\{esc\(shownName\(scn\)\)\}/.test(js) && /document\.title = `\$\{shownName\(scn\)\}/.test(js) && /shownName = scn => \(S\.mode === 'exam' \? caseNo\(scn\) : scn\.name\)/.test(js) && !/S\.scn\.task/.test(js));
    check('finding 9: no presenting line names the rhythm the learner must find', SCENARIOS.every(sc => !/asystole|\bPEA\b|\bblock\b|sinus|artefact|shiver|loose|pulseless/i.test(sc.patient.why)), SCENARIOS.map(sc => sc.patient.why).join(' / '));
    s = mk('vf'); follow(s, (h, sim) => sim.roscAt != null); const grey0 = s.skin, code0 = s.code; follow(s, (h, sim) => !sim.code); const pink = s.skin;
    check('finding 9: skin stays grey when the heart restarts and turns only when the pulse is confirmed', code0 && grey0 === 'grey' && pink === 'back' && /arrest: sim\.skin === 'grey'/.test(js) && !/back: perf && sim\.roscAt/.test(js), `${grey0} then ${pink}`);
    s = mk('vf'); follow(s, (h, sim) => sim.roscAt != null); s.run(NUM.skinSec + 1);
    check('finding 9: unconfirmed, the colour comes back 30 s after the heart restarts', s.code && s.skin === 'back');

    // ---- 10: patient before device
    for (const v of ['shiver', 'loose', 'real']) {
      const wants = []; play(mk('monitor', v), null, h => { if (h && h.want && wants[wants.length - 1] !== h.want) wants.push(h.want); });
      const iR = wants.indexOf('pt:respond'), iL = wants.indexOf('dev:lead'), iM = wants.findIndex(w => /^(dev|mode):/.test(w));
      check(`finding 10: alarm on the monitor (${v}): the patient is looked at before any key on the device`, iR === 0 && (iM < 0 || iM > iR) && (v === 'real' || iL > iR), wants.slice(0, 5).join(' > '));
    }

    // ---- 11: the energy line and the charge line agree
    {
      let bad = '', seen = 0;
      for (const [sc, v] of cases) { let E = null; play(mk(sc.id, v), null, (h, sim) => { if (!h) return; if (h.want === 'dev:energy') { E = h.val; seen++; } if (h.want === 'dev:charge' && E != null && (sim.dev.energy !== E || h.t !== `Charge to ${E} J.`)) bad = bad || `${tag(sc, v)}: asked for ${E} J, then "${h.t}"`; }); }
      check('finding 11: the guide never names one energy and then charges another', !bad && seen >= 3, bad || `${seen} energy steps followed`);
      s = mk('tachy', 'vt'); follow(s, h => h.want === 'dev:energy'); const steps = []; while (s.hint().want === 'dev:energy') { steps.push(s.dev.energy); applyHint(s, s.hint()); }
      check('finding 11: the energy line stays until the dial reads the taught value', s.dev.energy === NUM.cvGuideJ.vt && steps.join() === '150,120', steps.join(' > ') + ' > ' + s.dev.energy);
      s = mk('tachy', 'svt'); drive(s, [['respond'], ['pulse'], 7, ['mode', 'defib'], ['pads'], ['sync'], ['energy', -1], ['energy', -1], ['drug', 'sed'], ['charge'], 5]); const hh = s.hint();
      check('finding 11: a charge already made inside the accepted range is left alone', s.dev.energy === 100 && s.dev.charged && hh.want === 'team:clear', hh.t);
    }

    // ---- 13: one constant for the two-minute check; a check from 1:40 counts
    s = mk('asys'); follow(s, (h, sim) => sim.cyc.n === 1 && sim.cyc.t >= 105 && sim.cpr); const n0 = s.reads.length; drive(s, [['cpr'], 8]); const h13 = s.hint(), readNow = s.reads.length === n0 + 1; follow(s, (h, sim) => sim.cpr); s.run(3);
    check('finding 13: a rhythm check at 1:45 is recognised and starts a new two-minute cycle', readNow && !/back on/i.test(h13.t) && s.cyc.n === 2 && s.cyc.t < 10 && !s.stops.length, `${h13.t} | cycle ${s.cyc.n} at ${s.cyc.t.toFixed(0)} s`);
    {
      let early = '', chimeAt = null; const q = mk('vf'); play(q, null, (h, sim) => { if (h && /^Two minutes/.test(h.t) && sim.cyc.t < NUM.cycleSec) early = `said at ${sim.cyc.t.toFixed(0)} s`; });
      const c = mk('asys'); c.act('cpr'); while (!c.chime) c.run(0.5); chimeAt = c.cyc.t;
      check('finding 13: the guide says "Two minutes" when the device chimes, at 2:00', !early && near(chimeAt, NUM.cycleSec, 0.6) && NUM.readFromSec === 100 && !/\b115\b/.test(eng), early || `chime at ${chimeAt.toFixed(1)} s`);
    }

    // ---- 14: no dead end with the device switched off
    s = mk('asys'); follow(s, h => /Confirm in another lead/.test(h.t)); s.act('mode', 'off'); const h14 = s.hint(); let same = 0, lastT = ''; follow(s, (h) => { same = h.t === lastT && !h.wait ? same + 1 : 0; lastT = h.t; return same > 12; });
    check('finding 14: flat line read, then the device goes off: the guide moves on to compressions', h14.want === 'team:cpr' && !!s.over && s.over.reason === 'done', `${h14.t} -> ${s.over ? s.over.reason : 'stuck at ' + lastT}`);

    // ---- 15: "All clear" means nobody touching, the bag-mask included
    s = armed(bench('vf')); s.act('vent'); const ventOn = s.vent; s.act('clear'); const lifted = !s.vent && s.clear; s.act('shock'); const safe1 = s.shocks[0].safe; s.act('cpr');
    check('finding 15: calling clear lifts the bag-mask, and it goes back on with the compressions', ventOn && lifted && safe1 && s.vent);
    s = armed(bench('vf')); s.act('clear'); s.act('vent'); s.act('shock');
    check('finding 15: a shock with the bag-mask back on the face is unsafe', !s.shocks[0].safe && s.crit.unsafe);
    s = bench('vf'); s.act('clear'); s.act('drug', 'epi1'); const afterDrug = s.clear; s.act('clear'); s.act('causes'); s.act('treat', 'decomp'); const afterTreat = s.clear; s.act('clear'); s.act('pulse');
    check('finding 15: any hands-on action cancels the clear: a drug, a needle, a pulse check', afterDrug === false && afterTreat === false && s.clear === false);
    { let bagOn = 0, n = 0; s = play(mk('vf'), null, (h, sim) => { if (h && h.want === 'dev:shock') { n++; if (sim.vent) bagOn++; } }); r = s.score();
      check('finding 15: no guided shock goes off with the bag-mask on, and the breath marks are kept', n >= 3 && bagOn === 0 && s.shocks.every(x => x.safe) && full(r, /Breaths given/) && /handsOff/.test(js), `${n} shocks`); }

    // ---- 16: the debrief names what the alarm said
    r = play(mk('monitor', 'shiver')).score(); const nS = notes(r); r = play(mk('monitor', 'loose')).score(); const nL = notes(r); r = play(mk('monitor', 'real')).score(); const nR = notes(r);
    check('finding 16: artefact debrief names the alarm and why it was wrong, per variant', /The alarm said "VF \/ VT"\..*shivering/.test(nS) && /The alarm said "Asystole"\..*loose wire/.test(nL) && /The alarm said "VF \/ VT"\..*no pulse/.test(nR), nL);
    r = play(mk('pvt')).score(); const nP = notes(r); r = play(mk('tachy', 'vt')).score();
    check('finding 16: pulseless VT and VT with a pulse get the same alarm, and the debrief says what told them apart', /The alarm said "VF \/ VT"\..*pulse/.test(nP) && /The alarm said "VF \/ VT"\..*awake with a pulse/.test(notes(r)), notes(r));
    { let said = ''; s = mk('monitor', 'loose'); drive(s, [['respond'], ['lead', 'II'], ['pulse'], 7, ['mode', 'defib'], ['pads'], ['charge'], 5]); said = s.hint().t; r = play(mk('monitor', 'loose')).score();
      check('finding 16: with an Asystole alarm the guide and the notes never say "not VF"', !/VF/.test(said) && /Disarm/.test(said) && !/not VF/.test(lbl(r, /checked before the defibrillator/).note), said + ' | ' + lbl(r, /checked before the defibrillator/).note); }

    // ---- 17: notes describe what happened
    s = drive(mk('monitor', 'loose'), [['lead', 'I'], 3, ['respond'], ['pulse'], 7, ['finish']]); r = s.score(); const a0 = lbl(play(mk('monitor', 'shiver')).score(), /A lead that shows/), a1 = lbl(drive(mk('monitor', 'shiver'), [['respond'], ['pulse'], 7, ['leads'], ['finish']]).score(), /A lead that shows/);
    check('finding 17: a loose electrode side-stepped in lead I is described as that, with half marks', got(r, /Trace cleaned up/) === 10 && /Lead I gave a clean trace, but the loose electrode was left/.test(lbl(r, /Trace cleaned up/).note), lbl(r, /Trace cleaned up/).note);
    check('finding 17: "A lead that shows the rhythm" says different things at full marks and at none', a0.got === a0.pts && a1.got === 0 && a0.note !== a1.note, `${a0.note} / ${a1.note}`);
    s = drive(mk('tachy', 'stable'), [['respond'], ['pulse'], 7, ['mode', 'monitor'], ['leads'], ['lead', 'II'], ['vagal'], ['drug', 'aden6'], 10, ['drug', 'aden6'], 10, ['pulse'], 7, ['finish']]); r = s.score();
    check('finding 17: two 6 mg doses that worked are not described as a failed single dose', s.convertedAt != null && /Two 6 mg doses broke it/.test(lbl(r, /Adenosine/).note) && full(r, /Vagal manoeuvre/), lbl(r, /Adenosine/).note);
    s = mk('brady', 'sinus'); s.act('drug', 'atro1'); follow(s); r = s.score();
    check('finding 17: "Patient checked first" looks at the order', got(r, /Patient checked first/) < lbl(r, /Patient checked first/).pts && /after treatment had begun/.test(lbl(r, /Patient checked first/).note), lbl(r, /Patient checked first/).note);
    s = drive(mk('tachy', 'vt'), [['respond'], ['pulse'], 7, 250]); const crashed = !!s.fx.crash; let finOk = true; follow(s, (h, sim) => sim.shocks.length === 1 && sim.cpr); drive(s, [12, ['pulse'], 7]); follow(s, (h, sim) => { if (h.want === 'act:finish' && !h.lost && !full(sim.score('done'), /Rhythm back to normal/)) finOk = false; return false; }); r = s.score();
    check('finding 17: after the VT crash and rescue the steady rhythm is scored as back to normal', crashed && s.roscKnownAt != null && s.over.reason === 'done' && full(r, /Rhythm back to normal/) && finOk && !/rode an R wave|awake for the shock/.test(r.items.map(i => i.note).join(' ')), sum(r) + ' | ' + lbl(r, /SYNC on/).note);
    r = play(mk('brady', 'block')).score();
    check('finding 17: atropine then pacing is described in that order', /did nothing for this block, so pacing came next/.test(lbl(r, /Atropine/).note));

    // ---- 18: content notes
    r = play(mk('vf')).score(); const post = notes(r); r = play(mk('brady', 'block')).score(); const pace = notes(r); const bleed = lbl(play(mk('pea', 'bleed')).score(), /Fluid given/).note, pump = lbl(play(mk('asys')).score(), /cause to reverse/).note;
    check('finding 18: the debrief says what comes after the pulse returns', /airway/.test(post) && /oxygen/.test(post) && /blood pressure/.test(post) && /12-lead/.test(post) && /cause/.test(post) && /temperature/.test(post), post);
    check('finding 18: no post-arrest line when there was no arrest', !/12-lead/.test(notes(play(mk('brady', 'sinus')).score())));
    check('finding 18: pacing debrief says where to feel the pulse', /groin/.test(pace) && /pulse wave/.test(pace), pace);
    check('finding 18: bleeding debrief says blood and stopping the bleed; the flat-line debrief says stop the pump', /blood/.test(bleed) && /bleeding stopped/.test(bleed) && /Stop the pump/.test(pump), bleed + ' | ' + pump);

    // ---- 19: the page
    check('finding 19: a dark screen says how to switch the device on', /\.screen\.off::after \{ content: 'OFF[^']*press MONITOR or DEFIB'/.test(css));
    check('finding 19: the code log stays open beside the patient at 1100 px and wider', /@media \(min-width: 1100px\) \{[\s\S]*#logPane \{ display: flex/.test(css) && /id="logPaneList"/.test(html) && /logPaneList'\)\.innerHTML = logRows\(sim\)/.test(js));
    const { GLOSS, glossFor } = E, seenG = {}, g1 = glossFor && glossFor('No pulse: turn SYNC off.', seenG);
    check('finding 19: SYNC, Vagal, Disarm, Lead, capture, mA, PEA and EtCO2 each have a few plain words', !!GLOSS && ['SYNC', 'Vagal', 'Disarm', 'Lead', 'capture', 'mA', 'PEA', 'EtCO2'].every(k => GLOSS.some(e => e.k === k && e.t.split(/\s+/).length <= 9)), GLOSS && GLOSS.map(e => e.t).join(' | '));
    check('finding 19: the gloss shows the first time the guide uses a term and not again', !!g1 && g1.k === 'SYNC' && !!(seenG.SYNC = 1) && glossFor('Low pressure: cardiovert. Turn SYNC on.', seenG) === null && glossFor('Capture at 60 mA. Check the pulse.', { capture: 1 }).k === 'mA' && /glossFor\(txt, S\.seen\)/.test(js));
    { const used = new Set(); for (const [sc, v] of cases) play(mk(sc.id, v), null, h => { if (h) (GLOSS || []).forEach(e => { if (e.re.test(h.t)) used.add(e.k); }); });
      check('finding 19: the guided paths meet SYNC, Vagal, Lead, capture and mA, and each is glossed', ['SYNC', 'Vagal', 'Lead', 'capture', 'mA'].every(k => used.has(k)), [...used].join(' ')); }
    check('finding 19: those keys carry a tooltip and a long-press tip', ['dev:sync', 'dev:disarm', 'dev:lead', 'team:vagal'].every(w => new RegExp(`data-w="${w}"[^>]*title="[^"]+"[^>]*data-tip="[^"]+"`).test(html)) && /class="nv co" title="EtCO2/.test(html) && /title="mA: pacer current/.test(html) && /closest\('\[data-tip\]'\)/.test(js));
    check('finding 19: Finish asks for a second tap when the case cannot end well yet', /if \(!sim\.finishable\(\) && !\(S\.finArm/.test(js) && /Tap Finish again/.test(js));
    check('finding 19: no case is finishable at the start, and every guided case is at its end', cases.every(([sc, v]) => { const q = mk(sc.id, v); if (!q.finishable) return false; q.run(1); const a = q.finishable(); follow(q, h => h.want === 'act:finish'); return !a && q.finishable(); }));
    check('finding 19: the mode tag is never squeezed out by a long case name', /#caseName \{[^}]*display: flex/.test(css) && /#caseName small \{ flex: none/.test(css));

    // ---- 20: a scripted run sends no code_start
    check('finding 20: with ?auto the page does not start the ?s= case itself', /if \(!Q\.get\('auto'\) && Q\.get\('s'\)/.test(js) && !/\nif \(Q\.get\('s'\) && SCENARIOS/.test(js));
    check('finding 20: only code_open, code_start and code_finish are sent, each through the policy', [...js.matchAll(/PF\.track\('([a-z_]+)'/g)].map(m => m[1]).sort().join() === 'code_finish,code_open,code_start' && (js.match(/\.track\) PF\.track\(/g) || []).length === 3);

    // ---- principles
    check('principle: the lost-points line is the only Finish the guide offers when the sheet would fail', /Points are already lost\. Finish and review\./.test(eng) && typeof mk('vf').wouldPass === 'function');
    s = drive(mk('brady', 'sinus'), [['respond'], ['pulse'], 7, ['mode', 'monitor'], ['pads'], ['drug', 'epi1'], 20]); follow(s, h => h.want === 'act:finish'); const hl = s.hint();
    check('principle: after an unrecoverable miss the guide says so honestly', !!hl && hl.lost === true && hl.t === 'Points are already lost. Finish and review.' && !s.score('done').pass, hl && hl.t);
    check('principle: generic device, invented patients: no maker, organisation or guideline names', !/zoll|lifepak|physio.?control|philips|heartstart|stryker|medtronic|mindray|corpuls|schiller|welch|nihon|laerdal|\bAHA\b|\bERC\b|\bACLS\b|\bILCOR\b|american heart|resuscitation council/i.test(html + js + css + eng));
  }

  console.log('\nThe page');
  {
    const html = src('codelab.html'), js = src('codelab.js'), css = src('codelab.css'), eng = src('codelab-engine.js'), all = html + js + css + eng;
    const inPage = w => html.includes(`data-w="${w}"`);
    const mapped = [...wants].every(w => { const [k, id] = w.split(':'); return w === 'dev:energy' ? inPage('dev:eup') && inPage('dev:edn') : w === 'pace:rate' ? inPage('pace:rup') && inPage('pace:rdn') : w === 'pace:ma' ? inPage('pace:mup') && inPage('pace:mdn') : k === 'drug' ? DRUGS.some(d => d.id === id) && inPage('act:drugs') : k === 'treat' ? TREATS.some(t => t.id === id) && inPage('act:causes') : inPage(w); });
    check('every control the guide names exists on the page', mapped);
    check('the page carries the disclaimer', html.includes('Training aid only. Not clinically reviewed. Not for patient care.'));
    const tracked = [...js.matchAll(/PF\.track\('([a-z_]+)'/g)].map(m => m[1]);
    check('only the three allowed analytics events are sent', tracked.length === 3 && tracked.sort().join() === 'code_finish,code_open,code_start', tracked.join());
    check('attempts are saved as code:<scenario> and never from a scripted run', /patient: 'code:' \+ scn\.id/.test(js) && /if \(!pol\.save\) return;[\s\S]{0,700}PF\.saveAttempt/.test(js));
    const g = casePolicy({ mode: 'guided', scripted: false, v: 'svt', seed: 7 }), x = casePolicy({ mode: 'exam', scripted: false, v: 'svt', seed: 7 }), sc = casePolicy({ mode: 'exam', scripted: true, v: 'svt', seed: 7 });
    check('a guided link can pin the variant and seed; a Test link cannot', g.variant === 'svt' && g.seed === 7 && x.variant === undefined && x.seed === null);
    check('learner runs save and count; scripted runs do neither', g.save && g.track && x.save && x.track && !sc.save && !sc.track && sc.variant === 'svt' && sc.seed === 7);
    check('every usage event goes through that rule', (js.match(/\.track\) PF\.track\(/g) || []).length === 3);
    check('saved mode is guided or exam', /mode: S\.mode/.test(js) && /S\.mode = m === 'exam' \? 'exam' : 'guided'/.test(js));
    check('no maker or product names anywhere', !/zoll|lifepak|physio.?control|philips|heartstart|stryker|medtronic|mindray|corpuls|schiller|welch|nihon|laerdal|\bAHA\b|american heart|resuscitation council/i.test(all));
    check('sound waits for a real tap and can be muted for good', /e\.isTrusted\) unlockAudio\(\)/.test(js) && /codelab-sound/.test(js));
    check('motion is reduced when the reader asks', /prefers-reduced-motion: reduce/.test(css) && /prefers-reduced-motion/.test(js));
    check('no framework and no outside script', !/<script[^>]+src="http/i.test(html) && !/from 'http/.test(js) && !/\brequire\(/.test(js));
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
