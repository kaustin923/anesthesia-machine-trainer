// Skill Checks: dose generators, answer marking, question building, waveform shapes, the two operating room drills
// (surgical time-out, the count) and the blood gas drill. Run: node test/skills.test.js
'use strict';
const fs = require('fs'), path = require('path');
let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name + (detail ? '  [' + detail + ']' : '')); }
  else { fail++; console.log('  FAIL ' + name + (detail ? '  [' + detail + ']' : '')); }
}
const words = s => s.trim().split(/\s+/).length;
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const sd = a => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) * (x - m)))); };

(async () => {
  const D = await import('../skills-data.js');
  const trackIds = D.TRACKS.map(t => t.id);
  // The four tracks the trainer shipped with. Dose math belongs to these; the operating room nurse track does not list it.
  const oldTracks = ['anesthesia', 'emergency', 'nursing', 'respiratory'], doseTracks = trackIds.filter(t => D.drillsFor(t).some(d => d.id === 'dose'));

  // ------------------------------------------------------------------ dose math
  // Marking rule under test: within 5% of the answer is right; for an accepted range, 5% under the low end to
  // 5% over the high end is right; a tenfold slip is always wrong.
  console.log('Dose math: 2000 seeded items per track');
  check('dose math is listed for the four original tracks only', doseTracks.join() === oldTracks.join(), doseTracks.join());
  for (const track of doseTracks) {
    const r = D.rng(1000 + trackIds.indexOf(track)), seen = {}, bad = { num: 0, clean: 0, accept: 0, ten: 0, range: 0, work: 0, band: 0, fam: 0, words: 0 };
    let first = '';
    for (let i = 0; i < 2000; i++) {
      const it = D.genDose(track, r), ans = it.asks.map(a => a.answer), note = () => { if (!first) first = it.family + ' ' + JSON.stringify(it.asks) + ' ' + it.order; };
      seen[it.family] = (seen[it.family] || 0) + 1;
      if (!D.DOSE_FAMILIES[track].includes(it.family)) { bad.fam++; note(); }
      if (!it.asks.length || it.asks.length > 2 || ans.some(v => !Number.isFinite(v) || v <= 0)) { bad.num++; note(); }
      if (ans.some(v => !D.clean(v))) { bad.clean++; note(); }
      if (!D.checkDose(it, ans).every(Boolean)) { bad.accept++; note(); }
      it.asks.forEach((a, k) => {
        for (const f of [10, 0.1]) { const v = ans.slice(); v[k] = a.answer * f; if (D.checkDose(it, v)[k]) { bad.ten++; note(); } }
        if (a.lo != null) {
          const at = x => { const v = ans.slice(); v[k] = x; if (a.from) v[it.asks.findIndex(q => q.key === a.from.key)] = -1; return D.checkDose(it, v)[k]; };   // a wrong dose makes the volume stand alone
          if (!(a.lo <= a.answer && a.answer <= a.hi) || !at(a.lo) || !at(a.hi) || at(a.lo * 0.93) || at(a.hi * 1.07)) { bad.range++; note(); }
        }
      });
      if (!it.work || it.work.length < 1 || it.work.length > 2 || it.work.some(w => w.length > 78)) { bad.work++; note(); }
      if (!it.band || !/\d (kg|lb)$/.test(it.band.wt) || !it.art || !it.art.kind) { bad.band++; note(); }
      if (words(it.order) > 8 || it.order.length > 34) { bad.words++; note(); }
    }
    check(track + ': answers finite and positive', bad.num === 0, first);
    check(track + ': answers sensibly rounded (2 decimals under 1, 1 decimal above)', bad.clean === 0, first);
    check(track + ': marker accepts the stated answer', bad.accept === 0, first);
    check(track + ': marker rejects a tenfold error either way', bad.ten === 0, first);
    check(track + ': accepted ranges hold at both ends and fail 7% outside', bad.range === 0, first);
    check(track + ': worked solution is one or two short lines', bad.work === 0, first);
    check(track + ': wristband weight and label art present', bad.band === 0, first);
    check(track + ': order line is short', bad.words === 0, first);
    check(track + ': only its own families', bad.fam === 0);
    check(track + ': every family appears', new Set(D.DOSE_FAMILIES[track]).size === Object.keys(seen).length, JSON.stringify(seen));
  }

  console.log('Marking rule and unit conversions');
  check('220 lb is 100 kg', Math.abs(D.lbToKg(220) - 100) < 1e-9);
  check('ideal weight, male 70 in = 73 kg', Math.abs(D.ibwKg('M', 70) - 73) < 1e-9);
  check('ideal weight, female 64 in = 54.7 kg', Math.abs(D.ibwKg('F', 64) - 54.7) < 1e-9);
  check('ideal weight never below 40 kg', D.ibwKg('F', 55) === 40);
  { const item = { asks: [{ key: 'dose', answer: 100 }, { key: 'vol', answer: 10, from: { key: 'dose', mul: 0.1 } }] };
    check('5% under is right, 6% under is wrong', D.checkDose(item, [95, 10])[0] && !D.checkDose(item, [94, 10])[0]);
    check('5% over is right, 6% over is wrong', D.checkDose(item, [105, 10])[0] && !D.checkDose(item, [106, 10])[0]);
    check('volume within 5% of the true volume is right whatever dose sits beside it', D.checkDose(item, [104, 10.4])[1] && D.checkDose(item, [96, 10.4])[1] && D.checkDose(item, [105, 9.6])[1]);
    check('wrong dose: volume still marked on its own', D.checkDose(item, [300, 10]).join() === 'false,true');
    check('blank, zero and negative are wrong', !D.checkDose(item, [NaN, 0])[0] && !D.checkDose(item, [NaN, 0])[1] && !D.checkDose(item, [-100, 10])[0]); }
  { const r = D.rng(7); let ok = true, n = 0, lbSeen = 0;
    for (let i = 0; i < 600; i++) { const it = D.genDose('emergency', r); if (/lb$/.test(it.band.wt)) lbSeen++; if (it.family !== 'em-lb') continue; n++; const lb = parseFloat(it.band.wt); if (Math.abs(it.asks[0].answer - lb / 2.2) > 0.051) ok = false; }
    check('pounds-to-kilograms items divide by 2.2', ok && n > 50, n + ' items');
    check('some wristbands show pounds only', lbSeen > 100, lbSeen + ' of 600'); }
  { const r = D.rng(8); let ok = true, n = 0;
    for (let i = 0; i < 600; i++) { const it = D.genDose('emergency', r, 'em-drip'); n++; const v = parseFloat(it.art.strength.replace(/,/g, '')), s = parseFloat(it.art.tag), m = /hr/.test(it.order) ? parseFloat(it.order.replace(/[^\d.]/g, '')) * 60 : parseFloat(it.order.replace(/[^\d.]/g, '')); if (Math.abs(it.asks[0].answer - v * s / m) > 1e-6 || !Number.isInteger(it.asks[0].answer)) ok = false; }
    check('drip rate = volume × drop factor ÷ minutes, whole drops', ok, n + ' items'); }
  { const r = D.rng(9); let ok = true;
    for (let i = 0; i < 400; i++) { const it = D.genDose('respiratory', r, 'rt-cyl'), a = it.art, res = /reserve/.test(it.order) ? D.CYL_RESERVE : 0, f = parseFloat(a.size.replace('Factor ', '')); if (it.asks[0].answer !== Math.floor((a.psi - res) * f / a.flow + 1e-6)) ok = false; }
    check('cylinder minutes = (gauge − reserve) × factor ÷ flow, rounded down', ok); }
  { const r = D.rng(10); let ok = true;
    for (let i = 0; i < 400; i++) { const it = D.genDose('nursing', r, 'rn-mcg'), d = D.RN_MCG.find(x => x.name === it.art.name), wt = parseFloat(it.band.wt), dose = parseFloat(it.order.replace('Ordered: ', '')); if (Math.abs(it.asks[0].answer - dose * wt * 60 / (d.mg * 1000 / d.ml)) > 1e-6) ok = false; }
    check('mcg/kg/min to mL/hr = dose × kg × 60 ÷ mcg per mL', ok); }

  // ------------------------------------------------------------------ regression tests for the second review
  console.log('Review findings: dose math');
  // Finding 8. D cylinder, 900 − 200 psi, 6 L/min = 18.67 min. Typing 18 was marked wrong.
  { const r = D.rng(81); let hit = null, n = 0, frac = 0, bad = 0, first = '';
    for (let i = 0; i < 6000; i++) { const it = D.genDose('respiratory', r, 'rt-cyl'), a = it.art, res = /reserve/.test(it.order) ? D.CYL_RESERVE : 0, f = parseFloat(a.size.replace('Factor ', '')), min = (a.psi - res) * f / a.flow, whole = Math.abs(min - Math.round(min)) < 1e-6;
      n++; if (!whole) frac++;
      const ok = v => D.checkDose(it, [v])[0], q = it.asks[0], line = it.work[it.work.length - 1];
      const down = whole ? Math.round(min) : Math.floor(min), near = Math.round(min);
      if (q.answer !== down || !ok(down) || !ok(near) || !ok(Math.round(min * 10) / 10) || ok(down * 0.93) || ok(near * 1.07) || ok(min * 10) || ok(min / 10)
        || (whole ? /call it/.test(line) : !line.endsWith(`= ${D.fmt(min)} min, call it ${down}`)) || D.askText(q) !== down + ' min') { bad++; if (!first) first = JSON.stringify([it.order, a.strength, a.psi, a.flow, q, line]); }
      if (a.strength === 'D cylinder' && a.psi === 900 && res === 200 && a.flow === 6) hit = it; }
    check('finding 8: cylinder time rounded down or to the nearest minute is right on every item', bad === 0 && frac > 500, first || `${frac} of ${n} items end on a part minute`);
    check('finding 8: D cylinder, 900 − 200 psi at 6 L/min: 18 and 19 are right, 17 and 20 are wrong', !!hit && hit.asks[0].answer === 18 && D.checkDose(hit, [18])[0] && D.checkDose(hit, [19])[0] && D.checkDose(hit, [18.7])[0] && !D.checkDose(hit, [17])[0] && !D.checkDose(hit, [20])[0], hit ? hit.work.join(' | ') : 'case not generated');
    check('finding 8: the work line shows the unrounded time', !!hit && hit.work[1] === '112 L ÷ 6 L/min = 18.67 min, call it 18', hit && hit.work[1]); }
  // Finding 11. A range wide enough for the drug must not swallow the classic slip.
  for (const fam of ['an-vt', 'rt-vt']) { const r = D.rng(110 + fam.length + fam.charCodeAt(0)); let bad = 0, n = 0, first = '';
    for (let i = 0; i < 4000; i++) { const it = D.genDose(fam === 'an-vt' ? 'anesthesia' : 'respiratory', r, fam), wt = parseFloat(it.band.wt); n++;
      if (!/kg$/.test(it.band.wt) || [6, 7, 8].some(k => D.checkDose(it, [wt * k])[0]) || !D.checkDose(it, [it.asks[0].lo])[0] || !D.checkDose(it, [it.asks[0].hi])[0]) { bad++; if (!first) first = it.band.wt + ' ' + it.band.ht + ' ' + D.askText(it.asks[0]); } }
    check(`finding 11: ${fam}: tidal volume worked from the wristband weight (× 6, 7 or 8) is wrong on every item`, bad === 0, first || n + ' items'); }
  { const r = D.rng(113); let bad = 0, first = '';
    for (let i = 0; i < 4000; i++) { const it = D.genDose('respiratory', r, 'rt-ibw'), wt = parseFloat(it.band.wt), k = parseFloat(it.order.replace(/^.*then /, ''));
      const res = D.checkDose(it, [wt, wt * k]); if (res[0] || res[1] || !D.checkDose(it, [it.asks[0].answer, it.asks[1].answer]).every(Boolean)) { bad++; if (!first) first = it.band.wt + ' ' + it.band.ht + ' ' + it.order; } }
    check('finding 11: rt-ibw: the wristband weight never passes as the ideal weight, nor a volume worked from it', bad === 0, first); }
  { const r = D.rng(114); let recall = 0, lbRecall = 0, lb = 0, slip = 0, first = '';
    for (let i = 0; i < 6000; i++) for (const fam of ['an-induction', 'an-opioid', 'an-paralytic', 'em-drug']) { const it = D.genDose(fam === 'em-drug' ? 'emergency' : 'anesthesia', r, fam), pounds = /lb$/.test(it.band.wt), n = parseFloat(it.band.wt.replace(/,/g, ''));
      if (it.recall) { recall++; if (pounds) { lbRecall++; if (!first) first = it.art.name + ' ' + it.order + ' ' + it.band.wt; } }
      if (pounds) { lb++; const perKg = it.asks[0].answer / (n / 2.2), wrong = perKg * n;   // the order worked on the pounds figure
        if (D.checkDose(it, [wrong, wrong * it.asks[1].from.mul]).some(Boolean)) { slip++; if (!first) first = it.art.name + ' ' + it.order + ' ' + it.band.wt + ' typed ' + wrong; } } }
    check('finding 11: recall (range) items never carry a pounds wristband', lbRecall === 0 && recall > 2000, first || recall + ' recall items');
    check('finding 11: a dose worked on unconverted pounds is wrong on every pounds item', slip === 0 && lb > 2000, first || lb + ' pounds items'); }
  // Finding 13. The pictured container holds what is asked for; drip rates can be counted.
  { const holdsMax = {}; let bad = 0, n = 0, first = '', big = 0;
    for (const track of doseTracks) for (let seed = 1; seed <= 3000; seed++) for (const it of D.genRound('dose', track, seed)) {
      const vol = it.asks.find(a => a.key === 'vol'), ml = D.sizeMl(it.art.size); if (!vol || ml == null) continue; n++;
      const need = it.recall ? vol.hi : vol.answer; holdsMax[it.art.name] = Math.max(holdsMax[it.art.name] || 0, need / ml); if (it.art.size === '100 mg in 10 mL' || it.art.size === '500 mg in 50 mL') big++;
      if (need > ml + 1e-9) { bad++; if (!first) first = `${track} ${it.art.name} ${it.order} ${it.band.wt}: ${need} mL from "${it.art.size}"`; } }
    check('finding 13: the volume asked for (top of the range on recall items) never exceeds the pictured container', bad === 0 && n > 20000 && big > 500, first || `${n} items, fullest: ` + Object.entries(holdsMax).sort((a, b) => b[1] - a[1]).slice(0, 3).map(e => e[0] + ' ' + Math.round(e[1] * 100) + '%').join(', '));
    check('finding 13: container labels state the same strength as the drug', ['propofol', 'fentanyl', 'rocuronium', 'succinylcholine'].every(k => D.SIM_DRUGS[k].sizes.every(s => Math.abs(s[0] / s[1] - D.SIM_DRUGS[k].conc) < 1e-9)) && D.EM_DRUGS.every(d => { const m = /^([\d.]+) \S+ in ([\d.]+) mL$/.exec(d.size); return m && Math.abs(m[1] / m[2] - d.conc) < 1e-9; })); }
  { const r = D.rng(131); let bad = 0, micro = 0, first = ''; const combos = new Set();
    for (let i = 0; i < 4000; i++) { const it = D.genDose('emergency', r, 'em-drip'), set = parseFloat(it.art.tag), g = it.asks[0].answer; combos.add(it.art.strength + it.order + it.art.tag); if (set === 60) micro++;
      if (g > D.dripCap(set) || g < 10) { bad++; if (!first) first = `${it.art.strength} ${it.order} ${it.art.tag} = ${g}`; } }
    check('finding 13: drip rates stay countable: 60 drops/mL to 100 a minute, other sets to 125', bad === 0 && D.dripCap(60) === 100 && D.dripCap(10) === 125 && D.dripCap(20) === 125 && micro > 100 && combos.size >= 16, first || `${combos.size} different problems, ${micro} microdrip`); }
  // Finding 14. Tolerance must not stack across dose and volume.
  { const item = { asks: [{ key: 'dose', answer: 100 }, { key: 'vol', answer: 10, from: { key: 'dose', mul: 0.1 } }] };
    check('finding 14: dose 5% high with volume 10% high: the volume is wrong', D.checkDose(item, [105, 11]).join() === 'true,false');
    check('finding 14: dose 5% high with volume 4% low of the true answer: both right', D.checkDose(item, [105, 9.6]).join() === 'true,true');
    check('finding 14: volume more than 5% from the true answer is wrong even when it matches the typed dose', D.checkDose(item, [95, 9.4]).join() === 'true,false' && D.checkDose(item, [105, 10.6]).join() === 'true,false' && D.checkDose(item, [105, 10.5]).join() === 'true,true');
    const range = { asks: [{ key: 'dose', answer: 140, lo: 70, hi: 175 }, { key: 'vol', answer: 14, lo: 7, hi: 17.5, from: { key: 'dose', mul: 0.1 } }] };
    check('finding 14: range item: the volume must be the volume of the dose typed', D.checkDose(range, [100, 10]).join() === 'true,true' && D.checkDose(range, [100, 15]).join() === 'true,false' && D.checkDose(range, [100, 10.4]).join() === 'true,true');
    check('finding 14: range item: volume never accepted more than 5% outside the true range', D.checkDose(range, [183, 18.3]).join() === 'true,true' && D.checkDose(range, [183, 19.2]).join() === 'true,false' && D.checkDose(range, [67, 6.4]).join() === 'true,false');
    let stack = 0, punished = 0, n = 0;
    for (const track of doseTracks) { const r = D.rng(140 + trackIds.indexOf(track)); for (let i = 0; i < 2000; i++) { const it = D.genDose(track, r); if (it.asks.length !== 2 || !it.asks[1].from || it.recall) continue; n++; const a0 = it.asks[0].answer, a1 = it.asks[1].answer;
      if (D.checkDose(it, [a0 * 1.05, a1 * 1.1])[1] || D.checkDose(it, [a0 * 0.95, a1 * 0.9])[1]) stack++; if (!D.checkDose(it, [a0 * 1.05, a1 * 0.96])[1] || !D.checkDose(it, [a0 * 0.95, a1 * 1.04])[1]) punished++; } }
    check('finding 14: on every generated two-field item, 5% + 10% is wrong and 5% high + 4% low is right', stack === 0 && punished === 0 && n > 1500, `${n} items, stacked ${stack}, punished ${punished}`); }
  // Finding 12. Enter with an earlier field still empty must go to that field, not mark the item.
  { const A = D.afterEnter, src = fs.readFileSync(path.join(__dirname, '..', 'skills.js'), 'utf8');
    check('finding 12: Volume typed first, then Enter: goes to the empty Dose field instead of marking', A(['', '8.6'], 1) === 0 && A(['.', '8.6'], 1) === 0);
    check('finding 12: Enter still steps forward, marks only when every field is filled, and stays put on an empty field', A(['86', ''], 0) === 1 && A(['86', '8.6'], 0) === 1 && A(['86', '8.6'], 1) === -1 && A(['450'], 0) === -1 && A([''], 0) === 0 && A(['86', ''], 1) === 1);
    check('finding 12: the keypad asks afterEnter before it marks', /const go = D\.afterEnter\(S\.vals, S\.field\);/.test(src) && (src.match(/submitDose\(\)/g) || []).length === 2); }
  // Finding 15, smaller items.
  { const src = fs.readFileSync(path.join(__dirname, '..', 'skills.js'), 'utf8'), Q = s => new URLSearchParams(s);
    check('finding 15: a round left open for two days records at most an hour', D.roundSeconds(2 * 86400e3) === D.MAX_SECONDS && D.MAX_SECONDS === 3600 && D.MAX_SECONDS <= 100000);
    check('finding 15: time with the page hidden is not counted; never negative, never not-a-number', D.roundSeconds(90e3, 30e3) === 60 && D.roundSeconds(10e3, 50e3) === 0 && D.roundSeconds(NaN) === 0 && D.roundSeconds(125400) === 125);
    check('finding 15: the saved attempt uses the clamped seconds', /sec = D\.roundSeconds\(now - S\.t0, S\.away/.test(src) && /case_seconds: sec,/.test(src) && /visibilitychange/.test(src));
    check('finding 15: scripted runs (auto, show) are recognised; a normal or seeded run is not', D.scriptedRun(Q('auto=1&d=dose')) && D.scriptedRun(Q('show=spasm')) && !D.scriptedRun(Q('d=dose&mode=exam')) && !D.scriptedRun(Q('notrack=1&seed=5')) && !D.scriptedRun(Q('')));
    check('finding 15: skills.js only counts usage through the guard that skips scripted runs', (src.match(/PF\.track\(/g) || []).length === 1 && /const count = \(name, props\) => \{ if \(!SCRIPTED\) PF\.track\(name, props\); \};/.test(src) && /const SCRIPTED = D\.scriptedRun\(qs\);/.test(src) && ['skills_open', 'skill_start', 'skill_finish'].every(n => src.includes(`count('${n}'`)));
    check('finding 15: the answer-reading test hook is only installed on a check run', /\nif \(SCRIPTED \|\| SEED \|\| qs\.has\('notrack'\)\) window\.__skills = /.test(src) && (src.match(/window\.__skills/g) || []).length === 1); }

  console.log('Same numbers as the simulator');
  { const PM = require('../patient.js'), src = fs.readFileSync(path.join(__dirname, '..', 'orapp.js'), 'utf8'), m = src.match(/const RANGE = (\{[\s\S]*?\n\});/);
    let same = true, detail = '';
    for (const k in D.SIM_DRUGS) { const a = PM.DRUGS[k]; if (!a || a.conc !== D.SIM_DRUGS[k].conc || a.unit !== D.SIM_DRUGS[k].unit) { same = false; detail += k + ' '; } }
    check('concentrations and units match patient.js', same, detail);
    let sameIbw = true; for (const sex of ['M', 'F']) for (let inch = 58; inch <= 76; inch++) if (Math.abs(PM.weights({ sex, ht: inch * 2.54, wt: 70 }).ibw - D.ibwKg(sex, inch)) > 1e-6) sameIbw = false;
    check('ideal weight formula matches patient.js', sameIbw);
    check('found the dose ranges in orapp.js', !!m);
    if (m) { const RANGE = new Function('elderly', 'return ' + m[1])(p => p.age >= 65); let ok = true; detail = '';
      for (const k in D.SIM_RANGE) for (const age of [40, 70]) { const a = RANGE[k]({ age, wt: 80 }), b = D.SIM_RANGE[k](age >= 65); if (a[0] !== b[0] || a[1] !== b[1]) { ok = false; detail += k + '@' + age + ' '; } }
      check('induction, opioid and paralytic ranges match orapp.js', ok, detail); }
    check('tidal volume target matches the simulator (6 to 8 mL/kg)', D.VT_PER_KG.join() === '6,8' && /aim for 6–8/.test(src)); }

  // ------------------------------------------------------------------ questions
  console.log('Pattern questions');
  const need = { capno: ['normal', 'eso', 'spasm', 'rebreathe', 'hypo', 'hyper', 'cleft', 'lost', 'fall', 'rosc', 'leak'], monitor: ['sinus', 'brady', 'tachy', 'afib', 'svt', 'vt', 'vf', 'asystole', 'pea', 'hypox', 'hypot', 'artefact'] };
  for (const drill of ['capno', 'monitor']) {
    const set = drill === 'capno' ? D.CAPNO : D.MONITOR;
    check(drill + ': every required pattern is defined', need[drill].every(id => set.some(p => p.id === id)), set.length + ' patterns');
    check(drill + ': pattern ids are unique', new Set(set.map(p => p.id)).size === set.length);
    let one = true, uniq = true, short = true, text = true, detail = '';
    for (const p of set) for (const track of trackIds) for (let seed = 1; seed <= 25; seed++) {
      const q = D.buildQuestion(drill, p.id, track, D.rng(seed * 77 + 3));
      for (const list of [q.labels, q.actions]) {
        if (list.length !== 4 || list.filter(o => o.correct).length !== 1) { one = false; detail = p.id + ' ' + track; }
        if (new Set(list.map(o => o.text)).size !== 4) { uniq = false; detail = p.id + ' ' + track; }
        for (const o of list) if (words(o.text) > 4 || o.text.length > 32) { short = false; detail = o.text; }
      }
      if (q.labels.find(o => o.correct).text !== p.name || q.actions.find(o => o.correct).text !== D.actionText(p.act, track)) { one = false; detail = p.id; }
    }
    check(drill + ': exactly one correct label and one correct first action in four', one, detail);
    check(drill + ': no two options read the same', uniq, detail);
    check(drill + ': every option is four words or fewer', short, detail);
    for (const p of set) if (words(p.cue) > 10 || p.why.length > 100 || p.actWhy.length > 100 || !p.ctx && !p.state) { text = false; detail = p.id; }
    check(drill + ': coach line is ten words or fewer, reasons are one line', text, detail);
    check(drill + ': wrong options never include the right action', set.every(p => !p.actNear.includes(p.act) && !p.near.includes(p.id) && p.near.every(n => set.some(x => x.id === n)) && p.actNear.every(a => D.ACTIONS[a])));
  }
  // Finding 7: nothing offered as a wrong name may be true of the numbers and trace on the screen.
  { const alsoTrue = p => { const t = []; if (!p.bp || p.bp[0] < 90) t.push('hypot'); if (p.rhythm === 'sinus' && p.hr > 100) t.push('tachy'); if (p.rhythm === 'sinus' && p.hr < 60) t.push('brady'); if (p.rhythm === 'sinus' && p.hr >= 60 && p.hr <= 100) t.push('sinus'); if (p.spo2 != null && p.spo2 < 92 && p.pleth !== 'noise') t.push('hypox'); return t.filter(id => id !== p.id); };
    const clash = D.MONITOR.flatMap(p => alsoTrue(p).filter(id => p.near.includes(id)).map(id => p.id + ' offers ' + id));
    check('finding 7: monitor: no wrong name is also true of the numbers shown', clash.length === 0 && D.MONITOR.every(p => p.near.length >= 4), clash.join(', '));
    const pairs = [['brady', 'Hypotension'], ['hypot', 'Sinus tachycardia'], ['hypox', 'Sinus tachycardia'], ['artefact', 'Normal sinus rhythm'], ['pea', 'Hypotension']], seen = {}; let n = 0;
    for (const track of trackIds) for (let seed = 1; seed <= 400; seed++) for (const q of D.genRound('monitor', track, seed)) { n++; for (const [id, text] of pairs) if (q.id === id && q.labels.some(o => o.text === text)) seen[id + ' / ' + text] = (seen[id + ' / ' + text] || 0) + 1; }
    check('finding 7: bradycardia never offers Hypotension; hypotension and hypoxia never offer Sinus tachycardia', Object.keys(seen).length === 0, JSON.stringify(seen) + ' in ' + n + ' questions');
    const steady = D.CAPNO.filter(p => p.seq.length === 1 && p.seq[0].et != null), cap = steady.flatMap(p => [p.seq[0].et > 45 && p.id !== 'hypo' && p.near.includes('hypo') ? p.id + ' offers hypo' : '', p.seq[0].et < 35 && p.id !== 'hyper' && p.near.includes('hyper') ? p.id + ' offers hyper' : '']).filter(Boolean);
    check('finding 7: capnography: a steady trace over 45 never offers Hypoventilation, under 35 never Hyperventilation', cap.length === 0 && steady.length >= 6 && D.CAPNO.every(p => p.near.length >= 4), cap.join(', ')); }
  // Finding 15: anesthesia "Deepen or re-paralyze" sat beside "Deepen, give bronchodilator".
  { let twice = 0, n = 0; for (const track of trackIds) for (let seed = 1; seed <= 300; seed++) { const q = D.buildQuestion('capno', 'cleft', track, D.rng(seed)); n++; if (q.actions.filter(o => /Deepen|bronchodilator/.test(o.text)).length > (track === 'anesthesia' ? 1 : 0)) twice++; }
    check('finding 15: breathing against the ventilator never offers a second "Deepen" option or a bronchodilator', twice === 0 && !D.CAPNO.find(p => p.id === 'cleft').actNear.includes('dilate'), twice + ' of ' + n); }
  // Finding 15: scene captions worded for the operating room showed in every track.
  { const others = oldTracks.filter(t => t !== 'anesthesia'), all = [...D.CAPNO, ...D.MONITOR]; let bad = '';   // the operating room nurse track has its own captions, checked further down
    for (const p of all) { if (D.sceneText(p, 'anesthesia') !== (p.ctx || p.state)) bad += p.id + ' anesthesia changed; ';
      for (const k of Object.keys(p.sceneFor || {})) if (k !== 'other' && !trackIds.includes(k)) bad += p.id + ' bad key ' + k + '; ';
      for (const t of others) { const s = D.sceneText(p, t); if (!s || s.length > 44 || /mid-case|paralytic|relaxant|in theatre|operating/i.test(s) || (t === 'emergency' && /surgery/i.test(s))) bad += `${p.id}/${t}: ${s}; `; } }
    check('finding 15: outside the anesthesia track no scene caption is worded for the operating room', bad === '', bad);
    check('finding 15: breathing against the ventilator reads "sedation wearing off" for the other three tracks', others.every(t => D.sceneText(D.CAPNO.find(p => p.id === 'cleft'), t) === 'On the ventilator, sedation wearing off') && D.sceneText(D.CAPNO.find(p => p.id === 'cleft'), 'anesthesia') === 'On the ventilator, paralytic wearing off');
    check('finding 15: skills.js prints the caption for the track in play', /D\.sceneText\(d, it\.track\)/.test(fs.readFileSync(path.join(__dirname, '..', 'skills.js'), 'utf8'))); }
  for (const drill of ['dose', 'capno', 'monitor']) for (const track of trackIds.filter(t => D.drillsFor(t).some(d => d.id === drill))) {
    const a = D.genRound(drill, track, 42), b = D.genRound(drill, track, 42), c = D.genRound(drill, track, 43);
    const key = x => JSON.stringify(x.map(i => i.kind === 'dose' ? i.asks : [i.id, i.labels, i.actions]));
    let ok = a.length === D.ROUND && key(a) === key(b) && key(a) !== key(c);
    if (drill !== 'dose') ok = ok && new Set(a.map(i => i.id)).size === D.ROUND;
    else ok = ok && new Set(D.DOSE_FAMILIES[track]).size === new Set(a.map(i => i.family)).size;
    check(`round: ${drill} / ${track} has ${D.ROUND} items, repeats with the seed, covers the set`, ok);
  }
  check('pinning a pattern fills the round with it', D.genRound('capno', 'nursing', 5, { pin: 'spasm' }).every(i => i.id === 'spasm') && D.genRound('dose', 'nursing', 5, { pin: 'rn-tab' }).every(i => i.family === 'rn-tab'));
  check('letters: 90 A, 80 B, 70 C, below F', [95, 90, 85, 80, 75, 70, 69].map(D.letterFor).join('') === 'AABBCCF');

  // ------------------------------------------------------------------ operating room nurse track: what each track lists
  // Checks named "OR review N" are the regression tests for finding N of the independent review of this track.
  console.log('Tracks and the drills each one lists');
  const srcJs = fs.readFileSync(path.join(__dirname, '..', 'skills.js'), 'utf8'), srcData = fs.readFileSync(path.join(__dirname, '..', 'skills-data.js'), 'utf8'), srcHtml = fs.readFileSync(path.join(__dirname, '..', 'skills.html'), 'utf8'), srcCss = fs.readFileSync(path.join(__dirname, '..', 'skills.css'), 'utf8');
  const fnBody = (name, next) => srcJs.slice(srcJs.indexOf('function ' + name + '('), srcJs.indexOf('function ' + next + '('));
  const h16 = s => require('crypto').createHash('sha256').update(s).digest('hex').slice(0, 16);
  const strip = it => { const c = Object.assign({}, it); delete c.def; return c; };   // the pattern table itself is compared by its captions below
  check('five tracks: the four old ones first and untouched, then the operating room nurse', trackIds.join() === oldTracks.concat('periop').join() && h16(JSON.stringify([D.TRACKS.slice(0, 4), D.DRILLS.slice(0, 3)])) === '828b48b9dfe0e8a2', trackIds.join());
  check('the four old tracks list the same three drills as before, then the blood gas', oldTracks.every(t => D.drillsFor(t).map(d => d.id).join() === 'dose,capno,monitor,gas'));
  check('operating room nurse lists the time-out, the count and the monitor, and nothing else', D.drillsFor('periop').map(d => d.id).join() === 'timeout,count,monitor' && D.DOSE_FAMILIES.periop === undefined);
  check('every listed drill deals a full round of items for its track', trackIds.every(t => D.drillsFor(t).every(d => { const a = D.genRound(d.id, t, 11); return a.length === D.ROUND && a.every(i => i.track === t && (i.kind === d.id)); })));
  check('a drill asked for on a track that does not list it is played on one that does', D.trackForDrill('dose', 'periop') === 'anesthesia' && D.trackForDrill('capno', 'periop') === 'anesthesia' && D.trackForDrill('timeout', 'nursing') === 'periop' && D.trackForDrill('monitor', 'periop') === 'periop' && D.trackForDrill('dose', 'nursing') === 'nursing' && D.genRound('dose', 'periop', 3).every(i => i.track === 'anesthesia') && D.genRound('count', 'nursing', 3).every(i => i.track === 'periop' && i.kind === 'count'));
  check('OR review 11: a linked drill is played on the saved track when that one lists it, and only then', D.trackForDrill('dose', 'periop', 'nursing') === 'nursing' && D.trackForDrill('capno', 'periop', 'respiratory') === 'respiratory' && D.trackForDrill('dose', 'periop', 'periop') === 'anesthesia' && D.trackForDrill('dose', 'periop', 'bogus') === 'anesthesia' && D.trackForDrill('dose', 'periop', null) === 'anesthesia'
    && D.trackForDrill('timeout', 'nursing', 'emergency') === 'periop' && D.trackForDrill('dose', 'emergency', 'nursing') === 'emergency' && D.trackForDrill('monitor', 'periop', 'nursing') === 'periop');
  check('OR review 11: skills.js starts a linked drill on that track without changing the track shown on the start screen', /const drills = D\.drillsFor\(pick\.track\);/.test(srcJs) && !/D\.DRILLS\.map/.test(srcJs) && /track = D\.trackForDrill\(drill, track \|\| pick\.track, savedTrack\(\)\);/.test(srcJs) && !/pick\.track = D\.trackForDrill/.test(srcJs) && /start\(drillId, [^;]*, track\); \$\('others'\)/.test(srcJs));
  check('track ids fit the comp column (20) and drill ids the patient column (40)', trackIds.every(t => t.length <= 20) && D.DRILLS.every(d => ('skill:' + d.id).length <= 40) && D.DRILLS.map(d => d.id).join() === 'dose,capno,monitor,timeout,count,gas');
  // The same seed must deal the old tracks the same items as before this track was added. The values below were
  // captured from the shipped file before any edit: the first item of round 20261227, and rounds 1 to 200 together.
  { const FIRST = { 'dose/anesthesia': '79abedcbc502a254', 'dose/emergency': '86b8ab56bba56026', 'dose/nursing': '0c7c3d8d98ff0ca9', 'dose/respiratory': 'ac99030fdeba88c2', 'capno/anesthesia': 'b3141fce6b5ef8c6', 'capno/emergency': '3f8c2ab85c83d5e5', 'capno/nursing': 'd7f49ea40054cf73', 'capno/respiratory': 'ec764e12e9245860', 'monitor/anesthesia': 'c641db17a54396e3', 'monitor/emergency': '81700cafc42c5eae', 'monitor/nursing': 'c71f7eda27b36194', 'monitor/respiratory': '7cad943dccf8b2fd' };
    const MANY = { 'dose/anesthesia': '1901b927014ccd89', 'dose/emergency': '109635ebbef46f68', 'dose/nursing': '6cd495cc0bbf8ad1', 'dose/respiratory': 'ec5caca3e1081e5c', 'capno/anesthesia': '30a3cf4c1aea2263', 'capno/emergency': '8c02788c644a1d7f', 'capno/nursing': 'e68ff42dfac9b90e', 'capno/respiratory': 'db5e6019f6e8aab9', 'monitor/anesthesia': 'af5f7bd1e0f61f69', 'monitor/emergency': '556a52d1f51091c1', 'monitor/nursing': 'b81fae20ea92e325', 'monitor/respiratory': 'bde87ff61317acb3' };
    const off1 = [], offN = [];
    for (const drill of ['dose', 'capno', 'monitor']) for (const track of oldTracks) { const k = drill + '/' + track;
      if (h16(JSON.stringify(strip(D.genRound(drill, track, 20261227)[0]))) !== FIRST[k]) off1.push(k);
      let big = ''; for (let s = 1; s <= 200; s++) big += JSON.stringify(D.genRound(drill, track, s).map(strip)); if (h16(big) !== MANY[k]) offN.push(k); }
    check('old tracks: seed 20261227 still deals the same first item in all 12 drill and track pairs', off1.length === 0 && Object.keys(FIRST).length === 12, off1.join(', '));
    check('old tracks: seeds 1 to 200 still deal the same 2,000 items in all 12 pairs', offN.length === 0, offN.join(', '));
    const a = D.genRound('dose', 'anesthesia', 20261227)[0], m = D.genRound('monitor', 'nursing', 20261227)[0];
    check('spot check in words: anesthesia dose math still opens on fentanyl 0.5 mcg/kg for 187 lb (42.5 mcg, 0.85 mL); nursing monitor on the loose probe', a.order === 'Give 0.5 mcg/kg IV' && a.band.wt === '187 lb' && a.asks.map(q => q.answer).join() === '42.5,0.85' && m.id === 'artefact' && m.actions.map(o => o.text).join('|') === 'Give atropine|Check patient, then probe|Vagal maneuvers|Call code, CPR, defibrillate', a.order + ' ' + a.band.wt);
    check('old tracks: every scene caption and every first-action wording reads as before', h16(JSON.stringify([[...D.CAPNO, ...D.MONITOR].map(p => oldTracks.map(t => D.sceneText(p, t))), Object.keys(D.ACTIONS).map(k => oldTracks.map(t => D.actionText(k, t)))])) === '99b832da26f6313b'); }
  { let bad = '';
    for (const p of D.MONITOR) { const s = D.sceneText(p, 'periop'); if (!p.sceneFor || !p.sceneFor.periop || s !== p.sceneFor.periop || s === p.state || s.length > 44 || !/On the table|Under local|Sedation case/.test(s) || /No pulse/.test(p.state) !== /No pulse/.test(s) || /Pulse present/.test(p.state) !== /Pulse present/.test(s)) bad += p.id + ': ' + s + '; '; }
    check('monitor drill: every pattern has an operating-room caption for this track, and it keeps the pulse wording', bad === '', bad);
    check('monitor drill: arrest options for this track start with the call for help', ['cprShock', 'cprEpi'].every(k => /^Call code, CPR/.test(D.actionText(k, 'periop'))) && D.actionText('oxygen', 'periop') === 'Give oxygen, get help'); }

  // ------------------------------------------------------------------ surgical time-out
  // An independent reading of the cards: which cards do not match, worked out here from what is printed, not from item.answer.
  console.log('Surgical time-out: 6,000 items dealt in rounds and 3,200 made one at a time');
  const mins = t => { const m = /^(\d\d):(\d\d)$/.exec(t); return +m[1] * 60 + +m[2]; };
  function readCards(it) {
    const at = {}, out = { faults: new Set(), unfair: '', thin: '' }; it.cards.forEach((c, i) => { at[c.id] = i; });
    for (const key of ['name', 'dob', 'side', 'part']) {   // facts printed on several cards: the odd one out against the majority
      const have = it.cards.map((c, i) => [i, c[key]]).filter(x => x[1] !== undefined), n = {}; have.forEach(x => { n[x[1]] = (n[x[1]] || 0) + 1; });
      const top = Object.entries(n).sort((a, b) => b[1] - a[1]);
      if (top.length > 2 || (top.length === 2 && top[1][1] !== 1)) out.unfair += key + ' split ' + top.map(x => x[1]).join(':') + '; ';
      if (top.length === 2) { have.filter(x => x[1] !== top[0][0]).forEach(x => out.faults.add(x[0])); if (top[0][1] < 3) out.thin += key + ' agrees on only ' + top[0][1] + '; '; }
    }
    const c = id => it.cards[at[id]];
    if (c('consent').op !== c('list').op && c('consent').part === c('list').part) out.unfair += 'procedure differs with nothing to settle it; ';
    if (c('consent').signed !== true) out.faults.add(at.consent);
    if (c('site') && c('site').marked !== true) out.faults.add(at.site);
    if (c('implant') && c('implant').inRoom !== true) out.faults.add(at.implant);
    if (c('allergy') && c('allergy').allergy !== c('list').allergy) out.unfair += 'allergy band and list differ; ';
    const allergy = c('list').allergy, clash = !!(c('abx') && allergy === c('abx').drug);
    if (allergy !== null && allergy !== D.TO_PEN && !D.TO_ALLERGENS.includes(allergy) && !(clash && c('allergy'))) out.unfair += 'allergy ' + allergy + ' could be argued either way; ';
    if (c('abx')) { const x = c('abx'), gap = x.given === null ? null : mins(x.incision) - mins(x.given);
      if (gap === null || gap < 0 || gap > 60) out.faults.add(at.abx);
      if (clash) out.faults.add(at.abx);
      out.gap = gap; }
    return out;
  }
  { const items = []; for (let seed = 1; seed <= 600; seed++) items.push(...D.genRound('timeout', 'periop', seed));
    const dealt = items.length, r = D.rng(4100); for (let i = 0; i < 3200; i++) items.push(D.genTimeout(r));
    const bad = { one: 0, read: 0, unfair: 0, thin: 0, shape: 0, card: 0, words: 0, match: 0, abx: 0, name: 0, real: 0 }, seen = {}, names = new Set(), sets = { ok: new Set(), fault: new Set() }, n = { ok: 0, okLoose: 0, cards: {}, late: 0 };
    const expect = { 'to-mark': 'site', 'to-consent': 'consent', 'to-allergy': 'abx', 'to-nogiven': 'abx', 'to-early': 'abx', 'to-implant': 'implant' }; let first = '';
    const firsts = D.TO_FIRST.flat(), lasts = D.TO_LAST.flat(), from = (list, groups, w) => groups[list.findIndex(p => p.includes(w))];
    const say = c => ({ band: 'The wristband', consent: 'The consent form', list: 'The operating list', site: 'The site mark', allergy: 'The allergy band', abx: 'The antibiotic', implant: 'The implant' })[c.id] || 'The ' + (c.title === 'Scan' ? 'scan' : c.title);
    // tallies for the blind guesses (dealt rounds only, as a learner meets them)
    const T = { shown: {}, odd: {}, pos: {}, last: 0, first: 0, proceed: 0, chain: 0, typeOrProceed: {} };
    items.forEach((it, idx) => { const note = why => { if (!first) first = why + ' ' + it.id + ' ' + JSON.stringify(it.cards); }, ids = it.cards.map(c => c.id), rd = readCards(it), odd = it.answer < 0 ? null : it.cards[it.answer];
      seen[it.id] = (seen[it.id] || 0) + 1; n.cards[ids.length] = (n.cards[ids.length] || 0) + 1; if (it.id === 'to-ok') { n.ok++; if (idx >= dealt) n.okLoose++; }
      it.cards.forEach(c => { if (c.name) names.add(c.name); }); (it.id === 'to-ok' ? sets.ok : sets.fault).add(ids.slice().sort().join());
      if (idx < dealt) { const nc = ids.length; ids.forEach((k, p) => { T.shown[k] = (T.shown[k] || 0) + 1; if (p === it.answer) T.odd[k] = (T.odd[k] || 0) + 1; });
        if (it.answer >= 0) { const key = nc + ':' + it.answer; T.pos[key] = (T.pos[key] || 0) + 1; T.pos[nc] = (T.pos[nc] || 0) + 1; } else T.proceed++;
        if (it.answer === nc - 1) T.last++; if (it.answer === 0) T.first++;
        if (it.answer === (ids.includes('abx') ? ids.indexOf('abx') : ids.includes('implant') ? ids.indexOf('implant') : ids.indexOf('consent'))) T.chain++;
        for (const k of Object.keys(D.TO_CARDS)) if (it.answer === ids.indexOf(k)) T.typeOrProceed[k] = (T.typeOrProceed[k] || 0) + 1; }   // "tap this kind of card when it is there, else proceed": indexOf is -1 when it is not
      // exactly one of "a card" or "All correct: proceed" is right
      const right = []; for (let k = -1; k < it.cards.length; k++) if (D.checkTimeout(it, k)) right.push(k);
      if (right.length !== 1 || right[0] !== it.answer || D.checkTimeout(it, it.cards.length) || D.checkTimeout(it, NaN) || (it.id === 'to-ok') !== (it.answer === -1) || it.pts !== 1) { bad.one++; note('one'); }
      // the cards themselves say the same thing as the marked answer
      if (rd.faults.size !== (it.answer < 0 ? 0 : 1) || (it.answer >= 0 && !rd.faults.has(it.answer))) { bad.read++; note('read ' + [...rd.faults]); }
      if (rd.unfair) { bad.unfair++; note(rd.unfair); }
      if (rd.thin) { bad.thin++; note(rd.thin); }
      if (ids.length < 4 || ids.length > 6 || new Set(ids).size !== ids.length || !['band', 'consent', 'list'].every(k => ids.includes(k)) || !ids.every(k => D.TO_CARDS[k]) || it.cards.filter(c => c.name).length < 4 || it.kind !== 'timeout') { bad.shape++; note('shape'); }
      if ((expect[it.id] && odd.id !== expect[it.id]) || (it.id === 'to-proc' && !['consent', 'list'].includes(odd.id)) || (it.id === 'to-name' && !['band', 'consent', 'list', 'imaging', 'allergy'].includes(odd.id)) || (it.id === 'to-dob' && !['band', 'consent', 'list', 'imaging'].includes(odd.id)) || (it.id === 'to-side' && !['consent', 'list', 'site', 'imaging', 'implant'].includes(odd.id))
        || (odd && !D.faultFits(it.id, odd.id, ids)) || (it.id === 'to-allergy' && !(ids.includes('allergy') && it.cards[ids.indexOf('list')].allergy === odd.drug)) || it.right !== (odd ? odd.title : D.TO_PROCEED)) { bad.card++; note('card'); }
      if (!it.why || it.why.length > 84 || !it.todo || it.todo.length > 84 || words(it.cue) > 10 || (it.answer >= 0) !== /^Stop[.:] /.test(it.todo) || it.cards.some(c => !c.title || c.title.length > 14 || (c.name && c.name.length > 19) || (c.op && (c.side + ' ' + c.op).length > 27))) { bad.words++; note('words'); }
      // OR review 3: the reason names the card that differs and says what it reads, never which card is right
      if (odd ? (!it.why.startsWith(say(odd) + ' ') || (['to-side', 'to-proc', 'to-name', 'to-dob'].includes(it.id) && !it.why.startsWith(say(odd) + ' does not match the other cards: ')) || /\b(wrong|right|correct|true|Every other|every other)\b/.test(it.why + it.name)
          || (it.id === 'to-proc' && !it.why.includes('it says ' + odd.op + '.')) || (it.id === 'to-name' && !it.why.endsWith('it says ' + odd.name + '.')) || (it.id === 'to-dob' && !it.why.endsWith('born ' + odd.dob + '.')) || (it.id === 'to-side' && !it.why.includes('it says ' + odd.side + ',')))
        : it.why !== 'Every card matches.') { bad.match++; note('match'); }
      // OR review 10: timing keeps clear of the 60-minute line, clindamycin only with a penicillin allergy, age fits the procedure
      if (ids.includes('abx')) { const x = it.cards[ids.indexOf('abx')], late = it.id === 'to-early', allergy = it.cards[ids.indexOf('list')].allergy; if (late) n.late++;
        if ((x.drug === 'Clindamycin') !== (allergy === D.TO_PEN) || (it.id === 'to-nogiven' ? x.given !== null : (x.given === null || D.abxGap(x.given, x.incision) !== rd.gap || D.abxOnTime(x.given, x.incision) === late || (late ? rd.gap < 65 || rd.gap > 120 || !it.why.includes('given ' + rd.gap + ' minutes') : rd.gap < 15 || rd.gap > 55)))) { bad.abx++; note('abx ' + rd.gap); } }
      { const src = it.cards.find((c, k) => c.op && k !== it.answer), proc = D.TO_PROCS.find(p => p.op === src.op), year = +it.cards.find((c, k) => c.dob && k !== it.answer).dob.slice(-4);
        if (!proc || year < proc.born[0] || year > proc.born[1] || (/replacement|cataract/.test(proc.op) && year > 1972)) { bad.real++; note('born ' + year + ' for ' + src.op); } }
      // OR review 11: names
      { const [f, l] = it.cards.find((c, k) => c.name && k !== it.answer).name.split(' '), swap = it.id === 'to-name' ? odd.name.split(' ') : null;
        if (!firsts.includes(f) || !lasts.includes(l) || from(D.TO_FIRST, D.TO_FIRST_FROM, f) === from(D.TO_LAST, D.TO_LAST_FROM, l) || it.cards.some(c => c.name && D.TO_NAME_BLOCK.includes(c.name))
          || (swap && ((swap[0] !== f) === (swap[1] !== l) || !firsts.includes(swap[0]) || !lasts.includes(swap[1]) || from(D.TO_FIRST, D.TO_FIRST_FROM, swap[0]) === from(D.TO_LAST, D.TO_LAST_FROM, swap[1])))) { bad.name++; note('name'); } }
    });
    check('exactly one right answer on every item: one card, or "All correct: proceed"', bad.one === 0, first || items.length + ' items');
    check('the cards, read independently, show exactly the marked card not matching and no other; none when all correct', bad.read === 0, first);
    check('every faulty item has exactly one card that differs from the rest, and no fact splits two ways', bad.unfair === 0, first);
    check('a name, birth date, side or body part that differs stands against at least three cards that match', bad.thin === 0, first);
    check('4 to 6 cards, wristband, consent and list always there, four cards carry the name, no card twice', bad.shape === 0 && [4, 5, 6].every(k => n.cards[k] > 600) && Object.keys(n.cards).length === 3, first || JSON.stringify(n.cards));
    check('each fault sits on a card that can carry it (an allergy clash is the antibiotic card, with band and list agreeing)', bad.card === 0, first);
    check('reason and what-to-do are one short line each; every fault line starts with "Stop"', bad.words === 0, first);
    check('OR review 3: every reason names the card that differs and what it reads, and never says which card is right', bad.match === 0 && D.TIMEOUT.every(t => !/wrong/i.test(t.name + t.cue + t.todo)), first);
    check('OR review 11: a procedure that does not match is quoted as the card prints it ("it says bunion removal"), never as a body part', items.filter(i => i.id === 'to-proc').length > 300 && items.filter(i => i.id === 'to-proc').every(i => i.why.endsWith('it says ' + i.cards[i.answer].op + '.') && !new RegExp('says ' + i.cards[i.answer].part + '\\.').test(i.why)));
    check('OR review 3: the question is "Tap the card that does not match."', D.TO_ASK === 'Tap the card that does not match.' && /\$\('ask'\)\.innerHTML = `<b>\$\{esc\(D\.TO_ASK\)\}<\/b>`/.test(srcJs) && !/card that is wrong/.test(srcJs + srcData));
    check('OR review 10: on-time antibiotics are 15 to 55 minutes before the incision, too early is 65 to 120; clindamycin only with a penicillin allergy', bad.abx === 0 && n.late > 100 && D.ABX_ON_TIME.join() === '15,55' && D.ABX_EARLY.join() === '65,120', first || n.late + ' too-early items');
    check('OR review 10: the birth year fits the procedure (nobody born after 1972 has a joint replaced or a cataract out)', bad.real === 0 && D.TO_PROCS.every(p => p.born[0] >= 1938 && p.born[1] <= 2004 && p.born[0] < p.born[1]), first);
    check('OR review 11: first name and surname always come from different groups, and no blocked pair is ever dealt', bad.name === 0 && names.size > 1500 && ['Samira Ahmed', 'Carlos Acosta', 'David Johnston', 'Luis Garcia'].every(x => D.TO_NAME_BLOCK.includes(x) && !names.has(x)), first || names.size + ' different names');
    check('all-correct share: 2 or 3 in every round of 10, one in four overall', Array.from({ length: dealt / 10 }, (_, k) => items.slice(k * 10, k * 10 + 10).filter(i => i.id === 'to-ok').length).every(c => c === 2 || c === 3) && Math.abs((n.ok - n.okLoose) / dealt - 0.25) < 0.02 && Math.abs(n.okLoose / 3200 - 0.25) < 0.03, `rounds ${(100 * (n.ok - n.okLoose) / dealt).toFixed(1)}%, single items ${(100 * n.okLoose / 3200).toFixed(1)}%`);
    check('every fault is dealt, and a side that does not match is the most common one', D.TIMEOUT.every(t => seen[t.id] > 80) && D.TIMEOUT.every(t => t.id === 'to-side' || seen['to-side'] > seen[t.id]) && Object.keys(seen).length === D.TIMEOUT.length + 1, JSON.stringify(seen));
    check('no fault comes up more than three times in a round', Array.from({ length: dealt / 10 }, (_, k) => { const c = {}; items.slice(k * 10, k * 10 + 10).forEach(i => { if (i.id !== 'to-ok') c[i.id] = (c[i.id] || 0) + 1; }); return Math.max(...Object.values(c)); }).every(m => m <= 3));
    check('an all-correct item shows the same sets of cards as the faults do, so the cards on show give nothing away', [...sets.ok].every(s => sets.fault.has(s)) && sets.ok.size >= 12, sets.ok.size + ' card sets when all correct, ' + sets.fault.size + ' with a fault');
    // OR review 4: nothing about a card's kind or its place makes it a good blind guess
    { const pct = x => (100 * x).toFixed(1) + '%', rate = k => (T.odd[k] || 0) / T.shown[k], kinds = Object.keys(D.TO_CARDS), faulty = dealt - T.proceed;
      let worst = 0; for (const nc of [4, 5, 6]) for (let p = 0; p < nc; p++) worst = Math.max(worst, Math.abs((T.pos[nc + ':' + p] || 0) / T.pos[nc] - 1 / nc));
      check('OR review 4: the card that differs is spread evenly over the places on the board (within 4 points of even for 4, 5 and 6 cards)', worst < 0.04 && [4, 5, 6].every(nc => T.pos[nc] > 500), 'furthest from even: ' + pct(worst) + '; ' + [4, 5, 6].map(nc => nc + ' cards: ' + Array.from({ length: nc }, (_, p) => pct((T.pos[nc + ':' + p] || 0) / T.pos[nc])).join(' ')).join(' | '));
      check('OR review 4: the antibiotic and the implant are the odd card in under 25% of their appearances, and so is every other kind', kinds.every(k => T.shown[k] > 1200 && rate(k) < 0.25) && rate('abx') < 0.25 && rate('implant') < 0.25, kinds.map(k => k + ' ' + pct(rate(k))).join(', '));
      check('OR review 4: the allergy band is sometimes the card that differs, and so is the wristband', rate('allergy') > 0.03 && rate('band') > 0.03 && T.odd.allergy > 80, 'allergy band ' + T.odd.allergy + ' times, ' + pct(rate('allergy')) + ' of its appearances');
      const bestKind = kinds.map(k => [k, (T.typeOrProceed[k] || 0) / dealt]).sort((a, b) => b[1] - a[1])[0];
      check('OR review 4: blind guessing stays under 30%: always "All correct", always the last card, and "antibiotic, else implant, else consent"', T.proceed / dealt < 0.30 && T.last / dealt < 0.30 && T.chain / dealt < 0.30, `all correct ${pct(T.proceed / dealt)}, last card ${pct(T.last / dealt)}, antibiotic-implant-consent ${pct(T.chain / dealt)}`);
      check('OR review 4: no other blind guess does better: the first card, or one kind of card when it is there and "All correct" when not', T.first / dealt < 0.30 && bestKind[1] < 0.30, `first card ${pct(T.first / dealt)}, best kind "${bestKind[0]}" ${pct(bestKind[1])}`);
      check('OR review 4: the cards on show do not depend on the fault: all-correct share is the same for 4, 5 and 6 cards', [4, 5, 6].every(nc => { const all = items.slice(0, dealt).filter(i => i.cards.length === nc); return Math.abs(all.filter(i => i.answer < 0).length / all.length - 0.25) < 0.04; })); }
  }
  check('antibiotic timing at the boundary: 59 and 60 minutes are on time, 61 is not', D.ABX_WINDOW === 60 && D.abxOnTime('08:11', '09:10') && D.abxOnTime('08:10', '09:10') && !D.abxOnTime('08:09', '09:10') && D.abxGap('08:10', '09:10') === 60 && D.abxGap('08:09', '09:10') === 61 && D.abxGap('07:55', '09:10') === 75);
  check('antibiotic timing: across the hour and at the edges', D.abxOnTime('11:59', '12:59') && !D.abxOnTime('11:58', '12:59') && D.abxOnTime('09:10', '09:10') && !D.abxOnTime('09:11', '09:10') && !D.abxOnTime(null, '09:10') && D.abxGap(null, '09:10') === null && D.clockMin('23:59') === 1439 && D.clockMin('7:5') === null);
  { const pairsOk = l => l.every(p => p.length === 2 && p[0] !== p[1]) && new Set(l.flat()).size === l.length * 2, groups = ['af', 'ar', 'as', 'en', 'es', 'eu'];
    check('name lists: 48 first names and 48 surnames, no repeats, every pair two different names', pairsOk(D.TO_FIRST) && pairsOk(D.TO_LAST) && D.TO_FIRST.length === 24 && D.TO_LAST.length === 24);
    check('OR review 11: every name pair has a group, and each first name has surnames from at least four other groups to draw on', D.TO_FIRST_FROM.length === 24 && D.TO_LAST_FROM.length === 24 && [...D.TO_FIRST_FROM, ...D.TO_LAST_FROM].every(g => groups.includes(g)) && groups.every(g => D.TO_FIRST_FROM.includes(g) && D.TO_LAST_FROM.includes(g)) && D.TO_FIRST_FROM.every(g => D.TO_LAST_FROM.filter(x => x !== g).length >= 19) && D.TO_NAME_BLOCK.length >= 4 && new Set(D.TO_NAME_BLOCK).size === D.TO_NAME_BLOCK.length);
    check('no allergy on the plain list is an antibiotic, and every antibiotic uses the 60-minute window', D.TO_ALLERGENS.every(a => !D.TO_ABX.some(x => x.drug === a) && !/cillin|mycin|cef|sulfa/i.test(a)) && D.TO_ABX.concat(D.TO_ABX_PEN).every(x => !/vanco|floxacin/i.test(x.drug)) && D.TO_ABX.every(x => /^Cef/.test(x.drug)) && D.TO_ABX_PEN.drug === 'Clindamycin');
    check('every procedure has a side-able body part the site-mark picture can show', D.TO_PROCS.every(p => p.op && new RegExp("SPOT = \\{[^}]*\\b" + p.part + ": \\[").test(srcJs)), D.TO_PROCS.map(p => p.part).join(' ')); }
  { const a = D.genRound('timeout', 'periop', 42), b = D.genRound('timeout', 'periop', 42), c = D.genRound('timeout', 'periop', 43);
    check('time-out round: 10 items, repeats with the seed, changes with it', a.length === 10 && JSON.stringify(a) === JSON.stringify(b) && JSON.stringify(a) !== JSON.stringify(c));
    check('pinning a fault fills the round with it', D.TIMEOUT.every(t => D.genRound('timeout', 'periop', 5, { pin: t.id }).every(i => i.id === t.id && i.answer >= 0)) && D.genRound('timeout', 'periop', 5, { pin: 'to-ok' }).every(i => i.answer === -1) && D.drillOfPattern('to-early') === 'timeout' && D.drillOfPattern('to-ok') === 'timeout'); }
  // what the page draws
  check('OR review 2: the consent line is labelled "Signature", an empty one prints "Not signed", a signed one is read out as "Signed"', /<small>Signature<\/small>/.test(srcJs) && /'<em>Not signed<\/em>'/.test(srcJs) && /role="img" aria-label="Signed"/.test(srcJs) && !/<small>Signed<\/small>/.test(srcJs) && !/aria-label="Signature"/.test(srcJs) && /\.sig em \{[^}]*display: block/.test(srcCss));
  check('OR review 6: a label and its value never break across lines (birth date, record, allergy, times), and the barcode strip is only on wide cards', /\.pp \.ln \{ white-space: nowrap; \}/.test(srcCss) && /const born = d => `<span class="ln">/.test(srcJs) && (srcJs.match(/class="(tm )?ln"/g) || []).length >= 5 && !/\.pp\.wb \.bars \{ display: block; \}\s*\.pp\.al b/.test(srcCss) && /\.docs\.n4 \.pp\.wb \.bars, \.docs\.n5 \.doc:nth-child\(n\+4\) \.pp\.wb \.bars \{ display: block; \}/.test(srcCss) && /@media \(min-width: 900px\) and \(max-width: 1199px\)/.test(srcCss));
  { // OR review 5 and 7 read the stylesheet rule by rule
    const rules = [...srcCss.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}@]+)\{([^{}]*)\}/g)].map(m => [m[1].trim(), m[2]]);
    const sized = rules.filter(([sel, body]) => /:hover/.test(sel) && /(^|[;\s])(min-|max-)?(height|width|padding|margin|font|font-size|gap|line-height|display|grid[\w-]*|border-width|border)\s*:/.test(body));
    check('OR review 5: no rule that applies on hover sets a size, so nothing changes size under the pointer (old drills included)', sized.length === 0 && rules.filter(([sel]) => /:hover/.test(sel)).every(([, body]) => /^\s*border-color: #[0-9a-f]+;\s*$/.test(body)) && rules.length > 300, sized.map(x => x[0]).join(' | '));
    const ours = /\.(pp|dt|sv|sh|cl|sr|rl|sig|figw|fig|minidoc|minisheet|miniq|board|docs|doc|gl)\b/, small = [];
    for (const [sel, body] of rules) { if (!ours.test(sel)) continue; for (const m of body.matchAll(/font(?:-size)?:[^;]*?(\d+(?:\.\d+)?)px/g)) if (+m[1] < 11) small.push(sel + ' ' + m[1]); }
    check('OR review 7: no text on the time-out board or the count sheet is set under 11 px', small.length === 0 && rules.filter(([sel]) => ours.test(sel)).length > 60, small.join(' | '));
    check('OR review 7: R and L are page text beside the figure, the marked side is lit, and a line runs from the mark out to that side', /<i class="rl\$\{p && !left \? ' on' : ''\}">R<\/i>/.test(srcJs) && /<i class="rl\$\{p && left \? ' on' : ''\}">L<\/i>/.test(srcJs) && !/<text/.test(fnBody('figure', 'mountTimeout')) && /class="ld" d="M\$\{x \+ \(left \? r : -r\)\} \$\{p\[1\]\}H\$\{left \? 58 : 2\}"/.test(srcJs) && /\.pp \.rl\.on \{/.test(srcCss)); }
  check('OR review 8: a newly drawn time-out or count screen ignores input for 400 ms (not in autoplay)', /const HOLD_MS = AUTO \? 0 : 400;/.test(srcJs) && /hold\(\);\n\}/.test(fnBody('mountTimeout', 'glossOnce')) && /paintFields\(\); hold\(\);/.test(fnBody('mountCount', 'submitCount')) && /S\.locked = false; hold\(\);/.test(fnBody('renderCountStep', 'fit'))
    && /S\.done \|\| held\(\)\) return;/.test(fnBody('pickCard', 'mountCount')) && /\(it\.kind === 'count' && held\(\)\)\) return;/.test(fnBody('answer', 'figure')) && /if \(S\.locked \|\| \(whole && held\(\)\)\) return;/.test(fnBody('press', 'submitDose')));
  check('OR review 9: practice explains "Operating list" the first time it is on the board', words(D.TO_GLOSS.list) <= 8 && /^Operating list: /.test(D.TO_GLOSS.list) && /glossOnce\(it\.cards\.map\(c => D\.TO_GLOSS\[c\.id\]\)\)/.test(srcJs));

  // ------------------------------------------------------------------ the count
  console.log('The count: 6,000 items dealt in rounds and 3,200 made one at a time');
  { const items = []; for (let seed = 1; seed <= 600; seed++) items.push(...D.genRound('count', 'periop', seed));
    const dealt = items.length, r = D.rng(5200); for (let i = 0; i < 3200; i++) items.push(D.genCount(r));
    const bad = { sum: 0, mark: 0, small: 0, opts: 0, two: 0, work: 0, needle: 0, first: 0, real: 0, label: 0 }, seen = {}, kits = {}, labels = {}, n = { ok: 0, okLoose: 0, miss: {}, asked: 0, onlySane: 0 }; let first = '';
    // Steps that could also be argued at each question, so must never sit beside the right one: anything already done,
    // "Recount" against "Search" (many teams do those together), and "Recount" against telling the surgeon first.
    const alsoFair = { 'ct-tell': ['recount'], 'ct-recount': ['tell', 'search'], 'ct-search': ['tell', 'recount'], 'ct-xray': ['tell', 'recount', 'search'] }, never = D.COUNT_NEVER;
    const oldLabels = ['Counter bags', 'Kick bucket', 'Needle counter', 'Off the field', 'On the field'];
    items.forEach((it, idx) => { const note = why => { if (!first) first = why + ' ' + it.id + ' ' + it.name + ' ' + JSON.stringify([it.open, it.added, it.rows, it.actions]); }, found = it.rows.reduce((a, x) => a + x[1], 0), want = it.open + it.added - found, kit = D.COUNT_KITS.find(k => k.id === it.kit), stage = D.COUNT_STAGES.find(s => s.id === it.id);
      seen[it.id] = (seen[it.id] || 0) + 1; kits[it.kit] = (kits[it.kit] || 0) + 1; n.miss[want] = (n.miss[want] || 0) + 1; if (it.id === 'ct-ok') { n.ok++; if (idx >= dealt) n.okLoose++; }
      if (want !== it.missing || it.asks.length !== 1 || it.asks[0].answer !== want || want < 0 || !Number.isInteger(want) || it.total !== it.open + it.added || it.found !== found || (it.id === 'ct-ok') !== (want === 0) || it.pts !== (want ? 2 : 1) || it.kind !== 'count') { bad.sum++; note('sum'); }
      if (!D.checkCount(it, want) || D.checkCount(it, want + 1) || D.checkCount(it, want - 1) || D.checkCount(it, it.total) || (found !== want && D.checkCount(it, found)) || D.checkCount(it, want + 0.5) || D.checkCount(it, NaN) || D.checkCount(it, String(want))) { bad.mark++; note('mark'); }
      if (it.total > 40 || want > 2 || it.rows.length < 2 || it.rows.length > 3 || it.rows.some(x => !Number.isInteger(x[1]) || x[1] < 0 || !x[0]) || !kit.open.includes(it.open) || !kit.add.includes(it.added)) { bad.small++; note('small'); }
      if (want === 0 ? it.actions !== null : (!it.actions || it.actions.length !== 4 || it.actions.filter(o => o.correct).length !== 1 || new Set(it.actions.map(o => o.text)).size !== 4 || new Set(it.actions.map(o => o.id)).size !== 4
        || it.actions.find(o => o.correct).id !== it.act || it.actions.find(o => o.correct).text !== D.COUNT_ACTS[it.act] || it.act !== stage.act || never.includes(it.act) || it.actions.some(o => !D.COUNT_ACTS[o.id] || words(o.text) > 5 || o.text.length > 32) || !it.q || !it.now || !it.actWhy || it.actWhy.length > 70)) { bad.opts++; note('opts'); }
      if (it.actions && it.actions.some(o => !o.correct && alsoFair[it.id].includes(o.id))) { bad.two++; note('two'); }
      if (it.id === 'ct-tell' && it.actions.some(o => o.id === 'recount')) { bad.first++; note('recount offered against telling the surgeon'); }   // OR review 1
      if (it.actions) { n.asked++; const wrong = it.actions.filter(o => !o.correct), real = wrong.filter(o => !never.includes(o.id));   // OR review 4
        if (!real.length || real.some(o => !stage.real.includes(o.id)) || wrong.some(o => never.includes(o.id) && !stage.never.includes(o.id))) { bad.real++; note('real'); } if (!real.length) n.onlySane++; }
      for (const row of it.rows) { labels[row[0]] = (labels[row[0]] || 0) + 1; if (!D.COUNT_GLOSS[row[0]] || (oldLabels.includes(row[0]) && row[0] !== 'On the field') || (kit.cls === 'Sponges' && row[0] === 'On the field')) { bad.label++; note('label ' + row[0]); } }   // OR review 9
      if (it.work.length !== 3 || it.work.some(w => w.length > 44) || !it.work[0].endsWith(it.total + ' to find') || !it.work[1].endsWith('= ' + found + ' found') || !it.work[2].startsWith(`${it.total} − ${found} = ${want}`) || words(it.cue) > 10) { bad.work++; note('work'); }
      if (it.kit === 'needle' && it.id === 'ct-xray') { bad.needle++; note('needle'); }
    });
    check('unaccounted for = opening + added − everything found at closing, on every item, and never below zero', bad.sum === 0, first || items.length + ' items');
    check('marking: only the exact number is right; 0 is right when the count is correct; one either side is wrong', bad.mark === 0, first);
    check('sums stay small: 40 or fewer to find, two or three numbers at closing, at most 2 missing', bad.small === 0 && n.miss[1] > n.miss[2] && n.miss[2] > 300, first || JSON.stringify(n.miss));
    check('a short count asks one question with four different options and exactly one right; a correct count asks none', bad.opts === 0, first);
    check('no option list holds two true statements: nothing already done, and never "Recount" against "Search"', bad.two === 0 && D.COUNT_STAGES.every(s => !s.real.concat(s.never).includes(s.act) && !s.real.concat(s.never).some(k => alsoFair[s.id].includes(k))), first);
    check('OR review 1: "Recount" is never offered as a wrong FIRST step', bad.first === 0 && seen['ct-tell'] > 2000 && !D.COUNT_STAGES.find(s => s.id === 'ct-tell').real.includes('recount') && !D.COUNT_STAGES.find(s => s.id === 'ct-tell').never.includes('recount'), first || seen['ct-tell'] + ' first-step questions');
    check('OR review 4: every second question offers at least one real step at the wrong time, so the right one is never the only sensible option', bad.real === 0 && n.onlySane === 0 && n.asked > 5500 && D.COUNT_STAGES.every(s => s.real.length >= 2 && s.real.every(k => D.COUNT_ACTS[k] && !never.includes(k)) && s.never.every(k => never.includes(k)) && s.never.length >= 3)
      && D.COUNT_STAGES.find(s => s.id === 'ct-xray').real.join() === 'xlater,report', first || n.asked + ' questions, ' + n.onlySane + ' with the right step as the only real one');
    check('OR review 9: every place on a sheet says where the items are ("In counter bags", "In the kick bucket", "Loose on the field") and has a gloss', bad.label === 0 && ['Loose on the field', 'In the kick bucket', 'In counter bags', 'In the needle box', 'On the field', 'Off the field, in the room'].every(l => labels[l] > 300) && Object.keys(labels).length === 6, first || JSON.stringify(labels));
    check('OR review 9: each gloss is a few words, and practice shows it the first time the place is named', Object.values(D.COUNT_GLOSS).every(g => words(g) <= 8 && g.length <= 42 && /^[A-Z][a-z ]+: /.test(g)) && /S\.gloss = S\.mode === 'guided' \? glossOnce\(it\.rows\.map\(r => D\.COUNT_GLOSS\[r\[0\]\]\)\) : '';/.test(srcJs) && /fresh\.forEach\(g => S\.glossed\.add\(g\)\)/.test(srcJs), Object.values(D.COUNT_GLOSS).join(' | '));
    check('the worked sum is three short lines that end on the answer', bad.work === 0, first);
    check('suture needles never get the X-ray question', bad.needle === 0 && kits.needle > 500, first);
    check('correct-count share: 3 or 4 in every round of 10, one in three overall', Array.from({ length: dealt / 10 }, (_, k) => items.slice(k * 10, k * 10 + 10).filter(i => i.id === 'ct-ok').length).every(c => c === 3 || c === 4) && Math.abs((n.ok - n.okLoose) / dealt - 1 / 3) < 0.02 && Math.abs(n.okLoose / 3200 - 1 / 3) < 0.03, `rounds ${(100 * (n.ok - n.okLoose) / dealt).toFixed(1)}%, single items ${(100 * n.okLoose / 3200).toFixed(1)}%`);
    check('sponges, sharps and instruments all come up, and so does every question, "FIRST thing" most often', D.COUNT_KITS.every(k => kits[k.id] > 500) && new Set(D.COUNT_KITS.map(k => k.cls)).size === 3 && D.COUNT_STAGES.every(s => seen[s.id] > 300 && (s.id === 'ct-tell' || seen['ct-tell'] > seen[s.id])), JSON.stringify(seen)); }
  { const q = id => D.COUNT_STAGES.find(s => s.id === id);
    check('the order taught: tell the surgeon and stop closing, recount, search, X-ray; each question says what is already done', q('ct-tell').act === 'tell' && /FIRST/.test(q('ct-tell').q) && q('ct-recount').act === 'recount' && /Surgeon told/.test(q('ct-recount').now) && q('ct-search').act === 'search' && /recount/i.test(q('ct-search').now) && q('ct-xray').act === 'xray' && /Recount and search done/.test(q('ct-xray').now) && D.COUNT_STAGES.length === 4);
    const a = D.genRound('count', 'periop', 42), b = D.genRound('count', 'periop', 42), c = D.genRound('count', 'periop', 43);
    check('count round: 10 items, repeats with the seed, changes with it', a.length === 10 && JSON.stringify(a) === JSON.stringify(b) && JSON.stringify(a) !== JSON.stringify(c));
    check('pinning a question fills the round with it', D.genRound('count', 'periop', 5, { pin: 'ct-search' }).every(i => i.id === 'ct-search') && D.genRound('count', 'periop', 5, { pin: 'ct-ok' }).every(i => i.missing === 0) && D.drillOfPattern('ct-xray') === 'count' && D.drillOfPattern('ct-ok') === 'count');
    check('OR review 11: wording: the site is marked before the patient comes in; closing stops while the team looks, not "until the count is right"', /before the patient comes in/.test(D.TIMEOUT.find(t => t.id === 'to-mark').todo) && !/until the count is right/.test(JSON.stringify(D.COUNT_STAGES)) && /Closing stops while the team looks/.test(q('ct-tell').why));
    const mc = fnBody('mountCount', 'submitCount');
    check('OR review 11: nothing about the second question is in the page before the number is typed', !/it\.now|it\.q\b|it\.act|actions/.test(mc) && /<div class="state" id="now" hidden><\/div>/.test(mc) && /\$\('now'\)\.innerHTML = `<span>Now<\/span><b>\$\{esc\(it\.now\)\}<\/b>`/.test(fnBody('renderCountStep', 'fit')));
    check('OR review 11: the count field has no label that hides its number from a screen reader', !/aria-label/.test(mc.slice(0, mc.indexOf("$('ask')"))) && /<button type="button" class="field" data-f="0"><span>\$\{esc\(a\.label\)\}<\/span><b id="f0"><\/b>/.test(mc)); }

  // ------------------------------------------------------------------ saving, counting, wording
  console.log('Operating room nurse track: saving and wording');
  { const labels = []; for (let seed = 1; seed <= 60; seed++) { for (const it of D.genRound('timeout', 'periop', seed)) labels.push('Time-out: ' + it.name); for (const it of D.genRound('count', 'periop', seed)) labels.push('Count: ' + it.name); }
    check('saved item labels fit in 80 characters', labels.every(l => l.length <= 80) && /timeout: 'Time-out', count: 'Count'/.test(srcJs), 'longest ' + Math.max(...labels.map(l => l.length)));
    check('attempts are still built in one place: patient skill:<drill>, track in comp, clamped seconds, points per item', (srcJs.match(/PF\.saveAttempt\(/g) || []).length === 1 && /PF\.saveAttempt\(\{ patient: 'skill:' \+ drillId, mode, comp: track, pct, letter, passed, case_seconds: sec, min_spo2: 100, items: S\.items\.map\(it => \(\{ label: itemLabel\(it\), pts: ptsOf\(it\), got: it\.got, crit: false \}\)\) \}\)/.test(srcJs));
    check('only the three existing usage events are counted', [...srcJs.matchAll(/\bcount\('([^']+)'/g)].map(m => m[1]).sort().join() === 'skill_finish,skill_start,skills_open');
    check('no new network call in the page script or the data file', ![srcJs, srcData].some(s => /fetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|import\(/.test(s)) && (srcJs.match(/^import /gm) || []).length === 2 && !/^import /m.test(srcData));
    check('no organisation is named anywhere in the page, the script or the data', ![srcJs, srcData, srcHtml].some(s => /\bWHO\b|World Health|AORN|Joint Commission|JCAHO|Universal Protocol|\bNHS\b|\bCDC\b|hospital|clinic\b/.test(s)));
    check('the footer line is unchanged', srcHtml.includes('<footer class="fine"><div class="wrap">Training aid only. Not clinically reviewed. Not for patient care.</div></footer>')); }

  // ------------------------------------------------------------------ blood gas
  // An independent reading of each slip. Nothing in this block is taken from the drill's own table: the normal ranges, the
  // standard rule, the oxygen cases, the limits and the wording of every right answer are written out again here, and the
  // slip is read from what it prints (value, flag, range, oxygen), not from the item's answer fields.
  console.log('Blood gas: 2,000 seeded rounds per track (80,000 items) and 8,000 items made one at a time');
  const gasTracks = trackIds.filter(t => D.drillsFor(t).some(d => d.id === 'gas'));
  { const NORMAL = { ph: [735, 745], pco2: [35, 45], hco3: [22, 26], po2: [80, 100] };   // pH in hundredths, so 7.35 is exactly 735
    const SANE = { ph: [690, 770], pco2: [15, 100], hco3: [8, 48], po2: [35, 500] }, KEEP = { ph: 2, pco2: 3, hco3: 2, po2: 3 };
    const PRINTED = { ph: ['pH', '7.35–7.45', ''], pco2: ['PaCO2', '35–45', 'mmHg'], hco3: ['HCO3', '22–26', 'mEq/L'], po2: ['PaO2', '80–100', 'mmHg'] };
    const side = (v, b) => v < b[0] ? -1 : v > b[1] ? 1 : 0;
    // The standard rule. Returns { dis, comp }, or a dis of 'mixed' or 'unclear' for a slip that has no single reading.
    function readGas(ph100, pco2, hco3) {
      const p = side(ph100, NORMAL.ph), c = side(pco2, NORMAL.pco2), h = side(hco3, NORMAL.hco3);
      if (!p && !c && !h) return { dis: 'normal', comp: 'normal' };
      if (p) {   // 1. the pH names acid or alkaline. 2. the value that moved the same way names the system.
        const lungs = c === -p, metabolic = h === p;   // acid: PaCO2 high, or HCO3 low. alkaline: PaCO2 low, or HCO3 high.
        if (lungs === metabolic) return { dis: lungs ? 'mixed' : 'unclear' };
        const dis = lungs ? (p < 0 ? 'racid' : 'ralk') : (p < 0 ? 'macid' : 'malk'), other = lungs ? h : c;
        return { dis, comp: other === 0 ? 'none' : 'part' };   // 3. the other value: still in range, or moved to push the pH back
      }
      if (!c || !h) return { dis: 'unclear' };          // pH in range with one value out: no reading
      if (c !== h) return { dis: 'mixed' };             // PaCO2 and HCO3 pulling the pH the same way cannot leave it in range by compensation
      if (ph100 === 740) return { dis: 'unclear' };     // dead centre: no side to name the first disorder
      const acid = ph100 < 740;                         // both high: lungs if the pH leans acid, metabolic if alkaline. both low: the reverse.
      return { dis: c > 0 ? (acid ? 'racid' : 'malk') : (acid ? 'macid' : 'ralk'), comp: 'full' };
    }
    const fio2Of = on => { let m; return /^Room air \(21%\)$/.test(on) ? 0.21 : (m = /^Nasal, (\d) L\/min$/.exec(on)) ? 0.20 + 0.04 * +m[1] : (m = /^(?:Ventilator|Oxygen mask), (\d+)%$/.exec(on)) ? +m[1] / 100 : NaN; };
    // Only three cases are plain enough to ask about. Anything else is 'unclear'.
    const readOxy = (po2, fio2) => po2 < 60 ? 'low' : fio2 === 0.21 && po2 >= 80 && po2 <= 100 ? 'ok' : fio2 >= 0.6 && po2 >= 200 ? 'high' : 'unclear';
    const NAME = { racid: 'Respiratory acidosis', ralk: 'Respiratory alkalosis', macid: 'Metabolic acidosis', malk: 'Metabolic alkalosis', normal: 'Normal gas' };
    const COMP = { none: 'Uncompensated', part: 'Partly compensated', full: 'Fully compensated', normal: 'Normal gas' };
    const OXY = { low: 'Too low: needs more oxygen', ok: 'Normal: no change', high: 'Too high: give less oxygen' };
    // What each option means. Two options with the same meaning may never be offered together, and an option not listed here fails.
    const MEANS = { 'Respiratory acidosis': 'racid', 'Respiratory alkalosis': 'ralk', 'Metabolic acidosis': 'macid', 'Metabolic alkalosis': 'malk', 'Normal gas': 'normal',
      'Uncompensated': 'none', 'Partly compensated': 'part', 'Fully compensated': 'full',
      'Too low: needs more oxygen': 'more oxygen', 'Give more oxygen': 'more oxygen', 'Too high: give less oxygen': 'less oxygen', 'Cannot tell from this slip': 'cannot tell', 'Normal: no change': 'leave it', 'No change needed': 'leave it',
      'Support the breathing': 'more breathing', 'Raise the rate': 'more breathing', 'Rule out cause, slow breaths': 'less breathing', 'Lower the rate': 'less breathing',
      'Loss of stomach acid': 'cause: stomach', 'Acid build-up from diabetes': 'cause: diabetes', 'Bicarbonate lost in stool': 'cause: stool', 'Kidneys not clearing acid': 'cause: kidney', 'Anxious over-breathing': 'cause: fast breathing', 'Breathing too slowly': 'cause: slow breathing' };
    const CAUSES = { 'Loss of stomach acid': 'malk', 'Acid build-up from diabetes': 'macid', 'Bicarbonate lost in stool': 'macid', 'Kidneys not clearing acid': 'macid', 'Anxious over-breathing': 'ralk', 'Breathing too slowly': 'racid' };
    // Every patient line: what the slip beside it must show, how compensated it may be, and the one right answer when the
    // question is about that patient (first step, ventilator change or cause).
    const VENT_LINES = ['On a ventilator after surgery, sedated', 'On a ventilator overnight, sedated'], COPD_LINES = ['Long-term lung disease (COPD), feels as usual', 'COPD, more breathless for two days'], ANXIOUS_LINES = ['Anxious, breathing fast, fingers tingling', 'Frightened, breathing very fast, feels dizzy'], CALM = 'Rule out cause, slow breaths';
    const STORY = {
      'After an opioid: sleepy, slow shallow breaths': ['racid', 'none', 'Support the breathing'], 'After sedation: hard to wake, shallow breaths': ['racid', 'none', 'Support the breathing'],
      'Long-term lung disease (COPD), feels as usual': ['racid', 'full'], 'COPD, more breathless for two days': ['racid', 'part'], 'Anxious, breathing fast, fingers tingling': ['ralk', 'none', CALM],
      'Frightened, breathing very fast, feels dizzy': ['ralk', 'none', CALM], 'Fever, breathing fast for three days': ['ralk', 'part'], 'Late pregnancy, feels well': ['ralk', 'full'],
      'Diabetic, very high sugar, deep fast breaths': ['macid', 'part', 'Acid build-up from diabetes'], 'Severe diarrhea for four days': ['macid', 'part', 'Bicarbonate lost in stool'],
      'Kidney failure, missed dialysis twice': ['macid', 'part', 'Kidneys not clearing acid'], 'Long-term kidney disease, feels as usual': ['macid', 'full'],
      'Vomiting for three days': ['malk', 'part', 'Loss of stomach acid'], 'Stomach tube on suction for four days': ['malk', 'part', 'Loss of stomach acid'],
      'Before planned surgery, feels well': ['normal', 'normal'], 'Routine check, comfortable at rest': ['normal', 'normal'],
      'Chest infection, breathless, lips look blue': ['ralk', 'none', 'Give more oxygen'], 'Chest infection, on oxygen, still breathless': ['ralk', 'none'],
      'On a ventilator, infection in both lungs': ['normal', 'normal'], 'On a ventilator, just back from surgery': ['normal', 'normal'], 'On a 60% oxygen mask after surgery': ['normal', 'normal'],
    };
    const VENT = { racid: 'Raise the rate', ralk: 'Lower the rate', normal: 'No change needed' }, STEP = { racid: 'Support the breathing', ralk: CALM };
    const ASK = { name: 'What does this gas show?', comp: 'Compensated or not?', oxy: 'Is this PaO2 too low, fine, or more than needed?', step: 'First thing to do?', vent: 'First ventilator change?', cause: 'Most likely cause?' };
    const bad = { shape: 0, print: 0, flag: 0, sane: 0, edge: 0, agree: 0, air: 0, mixed: 0, answer: 0, one: 0, same: 0, fair: 0, story: 0, quiet: 0, words: 0, track: 0, g1: 0, g2: 0, g3: 0, g5: 0, g6: 0, g8a: 0, g8c: 0 }, firstOf = {}, shownWrong = {}, shownIn = {}, rightIn = {}, seen = { q: {}, name: {}, comp: {}, oxy: {}, right: {}, story: {}, slips: new Set(), nameComp: {} };
    const perTrack = {};
    function readItem(it, track) {
      const note = (k, why) => { bad[k]++; if (!firstOf[k]) firstOf[k] = `${why}: ${it.q} "${it.story}" ${it.read} -> ${it.right}`; };
      // what the slip prints
      const rows = {}; for (const row of it.slip.rows) rows[row.key] = row;
      if (it.kind !== 'gas' || it.pts !== 1 || it.track !== track || it.slip.rows.map(x => x.key).join() !== 'ph,pco2,hco3,po2' || !/^\d{5}$/.test(it.slip.no) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(it.slip.time) || it.id !== 'gas-' + it.q || !ASK[it.q] || it.ask !== ASK[it.q]) note('shape', 'shape');
      const v = { ph: Math.round(parseFloat(rows.ph.value) * 100), pco2: +rows.pco2.value, hco3: +rows.hco3.value, po2: +rows.po2.value }, fio2 = fio2Of(it.slip.on);
      for (const k of Object.keys(PRINTED)) {
        if (rows[k].label !== PRINTED[k][0] || rows[k].range !== PRINTED[k][1] || rows[k].unit !== PRINTED[k][2] || !(k === 'ph' ? /^\d\.\d\d$/ : /^\d{1,3}$/).test(rows[k].value) || (k === 'ph' ? Math.round(it.ph * 100) : it[k]) !== v[k]) note('print', 'printed ' + k);
        if (rows[k].flag !== ['L', '', 'H'][side(v[k], NORMAL[k]) + 1]) note('flag', 'flag on ' + k);
        if (v[k] < SANE[k][0] || v[k] > SANE[k][1]) note('sane', 'absurd ' + k);
        if (NORMAL[k].concat(k === 'po2' ? [60] : []).some(b => Math.abs(v[k] - b) < KEEP[k])) note('edge', k + ' on a boundary');
      }
      if (!(fio2 > 0)) note('print', 'oxygen line "' + it.slip.on + '"');
      // the three acid-base values agree with each other, and the PaO2 is one the lungs could reach on that oxygen
      if (Math.abs(v.ph / 100 - (6.1 + Math.log10(v.hco3 / (0.03 * v.pco2)))) > 0.0051) note('agree', 'pH does not follow from PaCO2 and HCO3');
      if (v.po2 > fio2 * (760 - 47) - v.pco2 / 0.8) note('air', 'PaO2 above what the lungs could hold');
      // the standard rule, applied here
      const rd = readGas(v.ph, v.pco2, v.hco3), ox = readOxy(v.po2, fio2), right = it.options.filter(o => o.correct), texts = it.options.map(o => o.text);
      if (!NAME[rd.dis]) { note('mixed', rd.dis); return; }
      if (rd.comp === 'full' && Math.abs(v.ph - 740) < KEEP.ph) note('edge', 'fully compensated pH too near 7.40');
      if (rd.dis !== it.dis || rd.comp !== it.comp) note('answer', `item says ${it.dis}/${it.comp}, the rule says ${rd.dis}/${rd.comp}`);
      const want = it.q === 'name' ? NAME[rd.dis] : it.q === 'comp' ? COMP[rd.comp] : it.q === 'oxy' ? OXY[ox] : it.q === 'vent' ? VENT[rd.dis] : it.q === 'step' ? (v.po2 < 60 ? 'Give more oxygen' : STEP[rd.dis]) : (STORY[it.story] || [])[2];
      if (right.length !== 1 || right[0].text !== want || it.right !== want) note('answer', 'the rule gives "' + want + '"');
      if (it.q === 'name' && rd.comp === 'full') note('answer', 'a name question on a slip whose pH is in range');
      const copd = COPD_LINES.includes(it.story), anxious = ANXIOUS_LINES.includes(it.story), onAir0 = fio2 === 0.21;
      if (it.q === 'oxy' ? ox === 'unclear' || it.oxy !== ox : (!copd && !(it.q === 'step' && want === 'Give more oxygen' && ox === 'low' && onAir0) && side(v.po2, NORMAL.po2) !== 0) || it.oxy !== null) note('quiet', it.q === 'oxy' ? 'not one of the three plain oxygen cases' : 'PaO2 out of range on a slip that is not about oxygen');
      if (it.q === 'cause' && (CAUSES[want] !== rd.dis || texts.some(t => t !== want && (!CAUSES[t] || CAUSES[t] === rd.dis)))) note('fair', 'a second cause of the same disorder is on offer');
      // exactly one option is right, and the marker agrees
      const k1 = it.options.findIndex(o => o.correct);
      if (it.options.length !== (it.q === 'oxy' || it.q === 'step' || it.q === 'vent' ? 3 : 4) || !it.options.every((o, k) => D.checkGas(it, k) === (k === k1)) || D.checkGas(it, -1) || D.checkGas(it, it.options.length) || D.checkGas(it, NaN) || D.checkGas(it, '0')) note('one', 'not exactly one right option');
      // no two options mean the same thing
      if (new Set(texts).size !== texts.length || new Set(it.options.map(o => o.id)).size !== texts.length || texts.some(t => !MEANS[t]) || new Set(texts.map(t => MEANS[t])).size !== texts.length) note('same', 'two options mean the same: ' + texts.join(' / '));
      // nothing offered as wrong could be defended for this patient
      const wrong = texts.filter(t => t !== want);
      if (/reverse|naloxone|antidote|volume|breath size|paper bag/i.test(texts.join(' ')) || (it.q === 'step' && rd.dis === 'ralk' && wrong.includes('Give a sedative'))
        || (wrong.includes('No change needed') && rd.dis === 'normal') || (wrong.includes('Give more oxygen') && (v.po2 < 80 || /^Chest infection/.test(it.story))) || (it.q === 'step' && /^Give (sodium|insulin|a sedative)/.test(texts.join('|')))) note('fair', 'a defensible option is marked wrong: ' + wrong.join(' / '));
      // the story fits the slip
      const st = STORY[it.story] || (VENT_LINES.includes(it.story) ? [rd.dis, rd.dis === 'normal' ? 'normal' : 'none'] : null);
      if (!st || st[0] !== rd.dis || !st[1].split(' ').includes(rd.comp) || (VENT_LINES.includes(it.story) && !VENT[rd.dis]) || /ventilator/i.test(it.story) !== /^Ventilator/.test(it.slip.on) || (it.q === 'vent' && !VENT_LINES.includes(it.story))) note('story', 'story and slip disagree');
      // ---- the review fixes, restated here
      const metabolic = rd.dis === 'macid' || rd.dis === 'malk', onAir = fio2 === 0.21, pct = Math.round(fio2 * 100);
      // G1: breathing answers a metabolic disorder within hours, so no metabolic slip has a PaCO2 still in range
      if (metabolic && (rd.comp === 'none' || (v.pco2 >= 35 && v.pco2 <= 45))) note('g1', 'G1 metabolic slip with PaCO2 in range');
      if (it.q === 'comp' && want === 'Uncompensated' && !(rd.dis === 'racid' || rd.dis === 'ralk')) note('g1', 'G1 uncompensated from a story that is not acute respiratory');
      // G2: stable COPD is fully compensated; a two-day flare is partly compensated with pH 7.25 to 7.33; on nasal oxygen the PaO2 is 55 to 75; never an oxygen question
      if (copd && (rd.comp !== (it.story === COPD_LINES[0] ? 'full' : 'part') || (rd.comp === 'part' && (v.ph < 725 || v.ph > 733)) || !/^Nasal/.test(it.slip.on) || v.po2 < 55 || v.po2 > 75 || it.q === 'oxy')) note('g2', 'G2 COPD');
      // G3: "more than needed" is 3.5 to 4.8 times the oxygen percent; room air never offers "give less"; nursing and emergency meet no ventilator patient in an oxygen question
      if (it.q === 'oxy' && ((ox === 'high' && (v.po2 < Math.floor(3.5 * pct) || v.po2 > Math.ceil(4.8 * pct))) || (onAir ? texts.slice().sort().join('|') !== 'Cannot tell from this slip|Normal: no change|Too low: needs more oxygen' || want === 'Cannot tell from this slip' : texts.slice().sort().join('|') !== 'Normal: no change|Too high: give less oxygen|Too low: needs more oxygen')
        || ((track === 'nursing' || track === 'emergency') && /ventilator/i.test(it.story + it.slip.on)) || /right for the oxygen/.test(it.ask))) note('g3', 'G3 oxygen question');
      // G5: an anxious over-breather on room air has healthy lungs: PaO2 95 to 100
      if (anxious && (!onAir || v.pco2 >= 35 || v.po2 < 95 || v.po2 > 100 || (it.q === 'step' && it.why !== 'Fast breathing blows off CO2. Rule out a physical cause, then coach slower breaths.'))) note('g5', 'G5 anxious PaO2 or why line');
      // G6: after an opioid, sedation, anxiety or a ventilator setting the lungs are not the cause
      if (/lungs are the cause|: the lungs\./.test(it.why) || (it.q === 'name' && rd.comp === 'none' && !/the breathing is the cause\.$/.test(it.why))) note('g6', 'G6 why line blames the lungs');
      // G8a: each first step is always offered as the wrong answer beside the other; G8c: the long-term kidney patient is kept off two tracks
      if ((it.q === 'step' && texts.slice().sort().join('|') !== 'Give more oxygen|Rule out cause, slow breaths|Support the breathing') || (it.q === 'vent' && texts.slice().sort().join('|') !== 'Lower the rate|No change needed|Raise the rate')) note('g8a', 'G8a an option that is never right is on offer');
      if (it.q === 'step' || it.q === 'vent') { for (const t of texts) shownIn[t] = (shownIn[t] || 0) + 1; rightIn[want] = (rightIn[want] || 0) + 1; }
      if (it.story === 'Long-term kidney disease, feels as usual' && (track === 'anesthesia' || track === 'respiratory')) note('g8c', 'G8c long-term kidney disease on ' + track);
      for (const t of wrong) shownWrong[t] = (shownWrong[t] || 0) + 1;
      if ((rd.dis === 'racid' || v.pco2 > 45) && fio2 === 0.21 && v.po2 > 0.21 * 713 - v.pco2 / 0.8) note('air', 'a slow breather on room air with a normal PaO2');
      // wording
      if (words(it.why) > 14 || it.why.length > 84 || words(it.cue) > 10 || it.ask.length > 48 || it.story.length > 46 || texts.some(t => words(t) > 5 || t.length > 28) || ('Blood gas: ' + it.name).length > 80 || !it.title || !it.read.includes('pH ' + rows.ph.value)
        || /\b(hypox|hypercap|hypocap|acidemia|alkalemia|minute ventilation|FiO2|Kussmaul|tachypn)/i.test([it.why, it.cue, it.ask, it.story, it.slip.on].concat(texts).join(' '))) note('words', 'wording');
      if (!D.GAS_MIX[track].includes(it.q) || ((track === 'nursing' || track === 'emergency') && it.q === 'vent')) note('track', it.q + ' on ' + track);
      const tally = (o, k) => { o[k] = (o[k] || 0) + 1; };
      tally(seen.q, it.q); tally(seen.right, it.q + ': ' + want); tally(seen.story, it.story); seen.slips.add(it.read.replace(/ · PaO2.*/, ''));
      if (it.q === 'name') { tally(seen.name, rd.dis); tally(seen.nameComp, rd.comp); } if (it.q === 'comp') tally(seen.comp, rd.comp); if (it.q === 'oxy') tally(seen.oxy, ox);
    }
    let rounds = 0, mixBad = 0, nameTwice = 0, total = 0, storyMost = 0, normalMost = 0, storyWorst = ''; const mixFirst = [];
    for (const track of gasTracks) { perTrack[track] = { vent: 0, name: 0, step: 0, n: 0 };
      for (let seed = 1; seed <= 2000; seed++) { const round = D.genRound('gas', track, seed); rounds++;
        for (const it of round) { readItem(it, track); total++; perTrack[track].n++; if (perTrack[track][it.q] != null) perTrack[track][it.q]++; }
        const n = k => round.filter(i => i.q === k).length, names = round.filter(i => i.q === 'name').map(i => i.right);
        // the mix of a round, restated: ventilator changes for respiratory (3) and anesthesia (2) only; nursing and emergency
        // get four names and three bedside first steps; every round asks at least four kinds of question
        const okMix = round.length === 10 && new Set(round.map(i => i.q)).size >= 4 && n('name') >= 2 && n('comp') >= 1 && n('oxy') >= 1
          && (track === 'respiratory' ? n('vent') === 3 : track === 'anesthesia' ? n('vent') === 2 : n('vent') === 0 && n('name') === 4 && n('step') === 3);
        if (!okMix) { mixBad++; if (mixFirst.length < 2) mixFirst.push(track + ' seed ' + seed + ': ' + round.map(i => i.q).join(' ')); }
        if (new Set(names).size !== names.length) nameTwice++;
        const lines = {}; for (const i of round) lines[i.story] = (lines[i.story] || 0) + 1;
        const most = Math.max(...Object.values(lines)); if (most > storyMost) { storyMost = most; storyWorst = track + ' seed ' + seed + ': "' + Object.keys(lines).find(k => lines[k] === most) + '" ' + most + ' times'; }
        normalMost = Math.max(normalMost, round.filter(i => i.right === 'Normal gas').length); } }
    const dealt = total; { for (const track of gasTracks) { const r = D.rng(6100 + trackIds.indexOf(track)); for (let i = 0; i < 2000; i++) { readItem(D.genGas(track, r), track); total++; } } }
    const why = k => firstOf[k] || '';
    check('blood gas is listed for the four original tracks, after their three drills, and not for the operating room nurse', gasTracks.join() === oldTracks.join() && oldTracks.every(t => D.drillsFor(t).map(d => d.id).join() === 'dose,capno,monitor,gas') && !D.drillsFor('periop').some(d => d.id === 'gas') && D.GAS_MIX.periop === undefined && D.trackForDrill('gas', 'periop') === 'anesthesia' && D.trackForDrill('gas', 'periop', 'nursing') === 'nursing', gasTracks.join());
    for (const track of gasTracks) check(`${track}: 2,000 rounds dealt and read`, perTrack[track].n === 20000, `${perTrack[track].n} items: ${perTrack[track].name} name, ${perTrack[track].step} first step, ${perTrack[track].vent} ventilator`);
    check('every item is a slip of four rows, one patient line, one question, one point', bad.shape === 0 && dealt === 80000 && total === 88000, why('shape') || total + ' items');
    check('the slip prints the values the item holds, with the normal range and unit beside each', bad.print === 0, why('print'));
    check('the flags on the slip match the values: L below the range, H above it, nothing inside it', bad.flag === 0, why('flag'));
    check('no value is absurd: pH 6.9 to 7.7, PaCO2 15 to 100, HCO3 8 to 48, PaO2 35 to 500', bad.sane === 0, why('sane'));
    check('no value sits near a boundary: 0.02 pH, 3 mmHg and 2 mEq/L clear of every range end, of PaO2 60, and of pH 7.40 when fully compensated', bad.edge === 0, why('edge'));
    check('pH, PaCO2 and HCO3 agree with each other on every slip (pH = 6.1 + log of HCO3 over 0.03 × PaCO2)', bad.agree === 0, why('agree'));
    check('no PaO2 is higher than the lungs could hold on that oxygen with that PaCO2', bad.air === 0, why('air'));
    check('no slip is mixed or unreadable: the standard rule gives every one a single disorder', bad.mixed === 0, why('mixed'));
    check('the stated answer equals what the standard rule gives, on every item of every type', bad.answer === 0, why('answer'));
    check('exactly one option is right (three options for oxygen, four otherwise), and the marker takes only that one', bad.one === 0, why('one'));
    check('no two options on an item mean the same thing', bad.same === 0, why('same'));
    check('nothing offered as wrong could be defended: no second cause of the same disorder, no breath-size change, no reversal drug', bad.fair === 0, why('fair'));
    check('the patient line fits the slip: sudden stories uncompensated, long ones compensated, ventilator stories on a ventilator', bad.story === 0 && Object.keys(STORY).concat(VENT_LINES).every(s => seen.story[s] > 100) && Object.keys(seen.story).length === Object.keys(STORY).length + VENT_LINES.length, why('story') || Object.keys(seen.story).length + ' patient lines');
    check('oxygen questions use only the three plain cases; on every other slip the PaO2 is in range', bad.quiet === 0 && ['low', 'ok', 'high'].every(k => seen.oxy[k] > 3000), why('quiet') || JSON.stringify(seen.oxy));
    check('the why line is 14 words or fewer, the hint 10, options 5 words and 28 characters, and no jargon is left unexplained', bad.words === 0, why('words'));
    check('ventilator changes are asked on respiratory and anesthesia only; every kind asked is in the track\'s mix', bad.track === 0 && perTrack.respiratory.vent === 6000 && perTrack.nursing.vent === 0 && perTrack.emergency.vent === 0 && perTrack.anesthesia.vent === 4000, why('track') || JSON.stringify(perTrack));
    check('each round mixes at least four kinds; nursing and emergency get four names and three bedside first steps', mixBad === 0 && rounds === 8000, mixFirst.join(' | ') || rounds + ' rounds');
    check('the names asked for in one round are all different', nameTwice === 0);
    // the review fixes: each fails on the drill as first shipped
    check('G1: no metabolic slip is uncompensated or has a PaCO2 inside 35 to 45; "Uncompensated" comes only from acute respiratory stories', bad.g1 === 0 && D.GAS.draw.macid.none === undefined && D.GAS.draw.malk.none === undefined && D.GAS_CASES.every(c => !/^m/.test(c.dis) || !c.comp.includes('none')), why('g1'));
    check('G2: stable COPD is dealt fully compensated, the two-day flare partly (pH 7.25 to 7.33), both on nasal oxygen with PaO2 55 to 75 and never as an oxygen question', bad.g2 === 0 && COPD_LINES.every(s => seen.story[s] > 500), why('g2') || COPD_LINES.map(s => seen.story[s]).join(' '));
    check('G3: the oxygen question asks "too low, fine, or more than needed"; "more than needed" is 3.5 to 4.8 times the percent; room air never offers "give less"; no ventilator patient for nursing or emergency', bad.g3 === 0 && seen.story['On a 60% oxygen mask after surgery'] > 1000 && D.GAS_OXY.high === 'Too high: give less oxygen', why('g3'));
    check('G4: a held number key (a repeating keydown) is ignored, in every drill', /if \(e\.repeat && \/\^\\d\$\/\.test\(e\.key\)\) \{ e\.preventDefault\(\); return; \}/.test(srcJs) && srcJs.indexOf('if (e.repeat && ') < srcJs.indexOf('const it = S.items[S.i];\n  if (e.key === \'Escape\')') && srcJs.indexOf('if (e.repeat && ') > srcJs.indexOf("document.addEventListener('keydown'"));
    check('G5: an anxious over-breather on room air prints a PaO2 of 95 to 100, and is told to rule out a cause before coaching slower breaths', bad.g5 === 0 && ANXIOUS_LINES.every(s => seen.story[s] > 1000) && D.GAS_ACTS.calm.text === CALM, why('g5'));
    check('G6: no why line says the lungs are the cause of a respiratory disorder; it is the breathing', bad.g6 === 0 && !/lungs/.test(JSON.stringify(D.GAS_WHY)), why('g6'));
    check('G7: in a round no patient line appears more than twice, and "Normal gas" is the right answer at most twice', storyMost <= 2 && normalMost <= 2 && D.GAS.normalShare === undefined, storyWorst + '; Normal gas right at most ' + normalMost + ' times');
    check('G8a: a first step and a ventilator change offer the same three options every time, and each of the three is right for some patient; the options that were never right are gone', bad.g8a === 0 && Object.keys(shownIn).length === 6 && Object.keys(shownIn).every(t => rightIn[t] > 2500 && shownIn[t] - rightIn[t] > 5000) && ['faster', 'diuretic', 'bicarb', 'insulin', 'sedate', 'o2up'].every(k => !D.GAS_ACTS[k]), why('g8a') || Object.keys(shownIn).map(t => t + ': right ' + rightIn[t] + ' of ' + shownIn[t]).join('; '));
    check('G8b: the Missed row on the end screen starts with the patient line', /<small>\$\{esc\(it\.story\)\}\. \$\{esc\(it\.read\)\}\. You said: /.test(srcJs));
    check('G8c: the long-term kidney disease patient is never dealt to anesthesia or respiratory', bad.g8c === 0 && seen.story['Long-term kidney disease, feels as usual'] > 300, why('g8c'));
    check('every answer comes up: five names, four states of compensation, three oxygen cases, every first step, change and cause', Object.keys(NAME).every(k => seen.name[k] > 3000) && Object.keys(COMP).every(k => seen.comp[k] > 700) && Object.values(VENT).every(t => seen.right['vent: ' + t] > 2000) && Object.values(STEP).concat('Give more oxygen').every(t => seen.right['step: ' + t] > 2500) && Object.keys(CAUSES).filter(t => !/breathing|Breathing/.test(t)).every(t => seen.right['cause: ' + t] > 600), JSON.stringify(seen.comp) + ' ' + JSON.stringify(seen.name));
    check('name questions show uncompensated and partly compensated slips, never a fully compensated one', seen.nameComp.none > 5000 && seen.nameComp.part > 5000 && !seen.nameComp.full, JSON.stringify(seen.nameComp));
    check('slips vary: over 250 different sets of pH, PaCO2 and HCO3', seen.slips.size > 250, seen.slips.size + ' different');
    // the rule itself, on slips written out by hand
    const rg = (ph, c, h) => { const x = readGas(Math.round(ph * 100), c, h); return x.dis + (x.comp ? '/' + x.comp : ''); };
    check('the reading rule on hand-written slips: the four disorders, three states of compensation, normal, and two mixed slips', rg(7.28, 58, 24) === 'racid/none' && rg(7.31, 62, 31) === 'racid/part' && rg(7.37, 57, 32) === 'racid/full' && rg(7.52, 28, 24) === 'ralk/none' && rg(7.43, 29, 19) === 'ralk/full'
      && rg(7.25, 40, 17) === 'macid/none' && rg(7.26, 24, 10) === 'macid/part' && rg(7.38, 28, 16) === 'macid/full' && rg(7.53, 40, 34) === 'malk/none' && rg(7.50, 49, 37) === 'malk/part' && rg(7.43, 50, 32) === 'malk/full' && rg(7.40, 40, 24) === 'normal/normal'
      && rg(7.10, 60, 18) === 'mixed' && rg(7.60, 28, 30) === 'mixed' && rg(7.40, 60, 36) === 'unclear' && rg(7.40, 50, 24) === 'unclear');
    check('the oxygen rule on hand-written slips: under 60 is low on anything, 80 to 100 on room air is normal, far over 100 on 60% or more is high', readOxy(52, 0.21) === 'low' && readOxy(55, 0.6) === 'low' && readOxy(90, 0.21) === 'ok' && readOxy(300, 1) === 'high' && readOxy(250, 0.6) === 'high' && readOxy(70, 0.21) === 'unclear' && readOxy(90, 0.4) === 'unclear' && readOxy(150, 0.4) === 'unclear');
  }
  { const a = D.genRound('gas', 'nursing', 42), b = D.genRound('gas', 'nursing', 42), c = D.genRound('gas', 'nursing', 43);
    check('blood gas round: 10 items, repeats with the seed, changes with it', a.length === 10 && JSON.stringify(a) === JSON.stringify(b) && JSON.stringify(a) !== JSON.stringify(c));
    check('pinning a question kind fills the round with it; a ventilator change asked of nursing becomes a first step', D.GAS_KINDS.every(k => D.genRound('gas', 'respiratory', 5, { pin: k.id }).every(i => i.id === k.id) && D.drillOfPattern(k.id) === 'gas') && D.genRound('gas', 'nursing', 5, { pin: 'gas-vent' }).every(i => i.id === 'gas-step') && D.GAS_KINDS.map(k => k.id).join() === 'gas-name,gas-comp,gas-oxy,gas-step,gas-vent,gas-cause' && D.drillOfPattern('gas') === null);
    // every number in one table
    const sec = srcData.slice(srcData.indexOf('// ================================================================ 6. BLOOD GAS'), srcData.indexOf('// ================================================================ rounds and questions')), cut = sec.indexOf('export const GAS_ROWS');
    const code = sec.slice(cut).replace(/\/\/.*$/gm, '').replace(/'(?:[^'\\\n]|\\.)*'/g, "''").replace(/`(?:[^`\\]|\\.)*`/g, m => m.replace(/[^$]*?(\$\{[^}]*\})|[^$]+$/g, '$1'));
    const loose = (code.match(/\b\d+(\.\d+)?\b/g) || []).filter(x => !['0', '1', '2', '3', '100', '400', '1e', '9', '23', '59', '10000', '99999'].includes(x));
    check('every number and threshold of the drill is in the GAS table: the code after it holds none', cut > 0 && loose.length === 0 && /^export const GAS = \{$/m.test(sec) && ['range', 'clear', 'limit', 'mid', 'hh', 'draw', 'low', 'lowBand', 'okBand', 'highMul', 'calmBand', 'copdBand', 'highOxygen', 'oxygen', 'alveolar'].every(k => new RegExp('^  ' + k + ': ', 'm').test(sec.slice(0, cut)) || new RegExp('[ ,]' + k + ': ').test(sec.slice(0, cut))), loose.join(' '));
    check('the table states the ranges and clearances asked for', JSON.stringify(D.GAS.range) === '{"ph":[7.35,7.45],"pco2":[35,45],"hco3":[22,26],"po2":[80,100]}' && JSON.stringify(D.GAS.clear) === '{"ph":0.02,"pco2":3,"hco3":2,"po2":3}' && JSON.stringify(D.GAS.limit) === '{"ph":[6.9,7.7],"pco2":[15,100],"hco3":[8,48],"po2":[35,500]}' && D.GAS.low === 60 && D.GAS.mid === 7.4 && D.GAS.draw.malk.full === undefined);
    check('every patient has a line, a disorder and a use; every ask, cue and gloss is short; no option is offered beside itself', D.GAS_CASES.every(c => c.line && D.GAS_NAMES[c.dis] && c.use.length && c.o2.every(k => D.GAS.oxygen[k]) && (!c.act || (D.GAS_ACTS[c.act] && c.wrong.length >= 2 && !c.wrong.includes(c.act) && c.wrong.every(k => D.GAS_ACTS[k]) && words(c.why) <= 14))) && new Set(D.GAS_CASES.map(c => c.id)).size === D.GAS_CASES.length
      && D.GAS_KINDS.every(k => words(k.cue) <= 10 && k.ask.length <= 48) && Object.values(D.GAS_GLOSS).every(g => words(g) <= 8 && g.length <= 42) && Object.values(D.GAS_WHY).every(o => Object.values(o).every(w => words(w) <= 14)));
    // what the page draws and saves
    const mg = srcJs.slice(srcJs.indexOf('function mountGas('), srcJs.indexOf('// ---------------------------------------------------------------- keyboard'));
    check('skills.js draws the slip from the item: rows with value, flag and range, the oxygen given, and the patient line', /function slipHTML\(s\)/.test(srcJs) && /esc\(x\.label\)[\s\S]*esc\(x\.value\)[\s\S]*esc\(x\.flag\)[\s\S]*esc\(x\.range\)/.test(srcJs) && /<span>Oxygen given<\/span><b>\$\{esc\(s\.on\)\}<\/b>/.test(srcJs) && /<span>Patient<\/span><b>\$\{esc\(it\.story\)\}<\/b>/.test(mg) && /else if \(it\.kind === 'gas'\) mountGas\(it\);/.test(srcJs));
    check('the start screen pictures the drill, the round takes one tap per item, and a new slip ignores input for a moment', /gas: miniGas \}/.test(srcJs) && /function miniGas\(\)/.test(srcJs) && /it\.kind === 'gas' \? it\.options :/.test(srcJs) && /if \(it\.kind === 'gas' && held\(\)\) return;/.test(fnBody('answer', 'figure')) && /hold\(\);\n\}/.test(mg) && /it\.kind !== 'count' && it\.kind !== 'gas' && S\.step === 0/.test(srcJs));
    check('Guided shows the answer with the why line and explains each value once; Test shows neither', /esc\(it\.kind === 'gas' \? it\.why : /.test(srcJs) && /const gl = S\.mode === 'guided' \? glossOnce\(it\.gloss\.map\(k => D\.GAS_GLOSS\[k\]\)\) : '';/.test(mg) && /if \(glow \|\| gl\)/.test(mg));
    check('the debrief lists a missed slip with its values, the right answer and the why line; the attempt is saved as skill:gas with its track', /it\.kind === 'gas' \? `<li><b>\$\{esc\(it\.title\)\}<\/b><span>\$\{esc\(it\.right\)\}<\/span><small>\$\{esc\(it\.story\)\}\. \$\{esc\(it\.read\)\}\. You said: /.test(srcJs) && /gas: 'Blood gas' \}/.test(srcJs) && D.DRILLS.find(d => d.id === 'gas').name === 'Blood gas' && ('skill:gas').length <= 40);
    const rules = [...srcCss.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}@]+)\{([^{}]*)\}/g)].map(m => [m[1].trim(), m[2]]), ours = /\.(slip|slipbay|minislip|gasb|sl-[a-z])\b/, small = [];
    for (const [sel, body] of rules) { if (!ours.test(sel)) continue; for (const m of body.matchAll(/font(?:-size)?:[^;]*?(\d+(?:\.\d+)?)px/g)) if (+m[1] < 11) small.push(sel + ' ' + m[1]); }
    check('no text on the blood gas slip or its start-screen picture is set under 11 px', small.length === 0 && rules.filter(([sel]) => ours.test(sel)).length > 25, small.join(' | '));
    check('no organisation or maker is named on the slip, and the page fetches nothing new for it', !/\b(Radiometer|Siemens|Roche|Abbott|i-STAT|GEM|Nova|Werfen|Instrumentation)\b/.test(srcJs + srcData + srcCss) && !/https?:/.test(srcCss.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '')) && (srcCss.match(/url\(/g) || []).length === 1 && /url\("data:image\/svg\+xml,/.test(srcCss)); }

  // ------------------------------------------------------------------ capnography shapes
  console.log('Capnography traces');
  const cap = id => D.capnoModel(id, 11);
  const scan = (f, t0, t1, hz = 100) => { const a = []; for (let i = 0; i <= Math.round((t1 - t0) * hz); i++) a.push(f(t0 + i / hz)); return a; };
  { let ok = true, wrap = true, detail = '';
    for (const p of D.CAPNO) { const m = cap(p.id), a = scan(m.sample, -m.loop, 2 * m.loop); if (a.some(v => !Number.isFinite(v) || v < 0 || v > m.max)) { ok = false; detail += p.id + ' '; } if (Math.abs(m.sample(m.loop - 0.002) - m.sample(0.002)) > 1) { wrap = false; detail += p.id + ' '; } const n = m.nums(m.start); if (!Number.isFinite(n.et) || !Number.isFinite(n.rr)) ok = false; }
    check('samples are finite and on the 0 to 70 scale', ok, detail);
    check('no jump where the loop restarts', wrap, detail); }
  const breath = (m, i) => { const b = m.breaths[i]; return scan(t => m.sample(b.t0 + t), 0, b.dur - 0.01, 200); };
  const peakOf = a => Math.max(...a);
  const rise = a => { const pk = peakOf(a), lo = Math.min(...a), i10 = a.findIndex(v => v >= lo + 0.1 * (pk - lo)), i90 = a.findIndex(v => v >= lo + 0.9 * (pk - lo)); return (i90 - i10) / 200; };
  const tops = a => { const pk = peakOf(a); let n = 0; for (let i = 2; i < a.length - 2; i++) if (a[i] > 0.6 * pk && a[i] > a[i - 1] + 1e-9 && a[i] >= a[i + 1] && a[i] - Math.min(...a.slice(i, Math.min(a.length, i + 80))) > 0.15 * pk) n++; return n; };
  const lateTop = (m, i) => { const b = m.breaths[i]; return m.sample(b.t0 + b.dur * 0.6 * 0.95) / peakOf(breath(m, i)); };   // height just before the downstroke, as a share of the peak
  const N = cap('normal'), nb = breath(N, 1);
  check('normal: returns to zero, peak 35 to 45, one flat top', Math.min(...nb) < 0.5 && peakOf(nb) > 35 && peakOf(nb) < 45 && tops(nb) === 1 && lateTop(N, 1) > 0.95, `peak ${peakOf(nb).toFixed(1)} rise ${rise(nb).toFixed(2)} s`);
  { const m = cap('rebreathe'), a = scan(m.sample, 0, m.loop); check('rebreathing: baseline stays above zero', Math.min(...a) > 5, 'lowest ' + Math.min(...a).toFixed(1)); }
  { const m = cap('spasm'), a = breath(m, 1); check('bronchospasm: upslope at least 4 times slower than normal', rise(a) > 4 * rise(nb), `${rise(a).toFixed(2)} s vs ${rise(nb).toFixed(2)} s`); }
  { const m = cap('hypo'), a = breath(m, 1); check('hypoventilation: taller and slower than normal', peakOf(a) > 55 && m.breaths[1].dur > 1.5 * N.breaths[1].dur && m.nums(m.start).rr < 10, `peak ${peakOf(a).toFixed(0)} rate ${m.nums(m.start).rr}`); }
  { const m = cap('hyper'), a = breath(m, 1); check('hyperventilation: shorter and faster than normal', peakOf(a) < 30 && m.breaths[1].dur < 0.6 * N.breaths[1].dur && m.nums(m.start).rr > 20, `peak ${peakOf(a).toFixed(0)} rate ${m.nums(m.start).rr}`); }
  { const m = cap('cleft'), a = breath(m, 1); check('breathing against the ventilator: two tops with a notch between', tops(a) === 2, tops(a) + ' tops'); }
  { const m = cap('leak'); check('cuff leak: the top has sagged below 60% before the breath ends', lateTop(m, 1) < 0.6 && lateTop(N, 1) > 0.95, `${lateTop(m, 1).toFixed(2)} vs normal ${lateTop(N, 1).toFixed(2)}`); }
  { const m = cap('eso'), pk = m.breaths.map((b, i) => peakOf(breath(m, i))); check('esophageal: each bump smaller than the last, then flat', pk[0] < 25 && pk[1] < pk[0] && pk[2] < pk[1] && pk[3] < pk[2] && pk.slice(4).every(v => v === 0) && m.nums(m.loop - 1).et === 0, pk.map(v => v.toFixed(0)).join(' ')); }
  { const m = cap('lost'), pk = m.breaths.map((b, i) => peakOf(breath(m, i))); check('sudden loss: full-height breaths, then flat at once', pk.slice(0, 3).every(v => v > 30) && pk.slice(3).every(v => v === 0) && m.nums(m.start).rr === 0, pk.map(v => v.toFixed(0)).join(' ')); }
  { const m = cap('fall'), pk = m.breaths.map((b, i) => peakOf(breath(m, i))), last = pk[pk.length - 1]; check('falling output: height drops by more than half but the trace stays', last < 0.5 * pk[0] && pk.every(v => v > 5) && new Set(m.breaths.map(b => b.dur)).size === 1, pk.map(v => v.toFixed(0)).join(' ')); }
  { const m = cap('rosc'), pk = m.breaths.map((b, i) => peakOf(breath(m, i))); check('return of circulation: low, then more than 2.5 times higher', pk[0] < 15 && pk[pk.length - 1] > 2.5 * pk[0] && pk[3] - pk[2] > 20, pk.map(v => v.toFixed(0)).join(' ')); }
  { const sig = id => { const m = cap(id), b = m.breaths[1]; return scan(t => m.sample(b.t0 + t), 0, b.dur - 0.01, 40).map(v => v / 70); }; const steady = ['normal', 'spasm', 'rebreathe', 'cleft', 'leak']; let minD = 9, pair = '';
    for (let i = 0; i < steady.length; i++) for (let j = i + 1; j < steady.length; j++) { const a = sig(steady[i]), b = sig(steady[j]), d = Math.max(...a.map((v, k) => Math.abs(v - b[k]))); if (d < minD) { minD = d; pair = steady[i] + '/' + steady[j]; } }
    check('same-rate shapes differ from each other by eye (somewhere at least 15% of the scale apart)', minD > 0.15, pair + ' ' + minD.toFixed(3)); }

  // ------------------------------------------------------------------ monitor rhythms
  console.log('Monitor rhythms');
  const mon = id => D.monitorModel(id, 21), HZ = 500;
  const rPeaks = m => { const a = scan(m.ecg, 0, m.loop - 1 / HZ, HZ), out = []; for (let i = 1; i < a.length - 1; i++) if (a[i] > 0.5 && a[i] >= a[i - 1] && a[i] > a[i + 1] && (!out.length || i - out[out.length - 1] > 0.15 * HZ)) out.push(i); return { a, idx: out, rr: out.slice(1).map((v, k) => (v - out[k]) / HZ) }; };
  const rate = p => 60 / mean(p.rr), cv = p => sd(p.rr) / mean(p.rr);
  const qrsWidth = p => mean(p.idx.map(i => { let l = i, r = i; while (l > 0 && p.a[l] > 0.5 * p.a[i]) l--; while (r < p.a.length - 1 && p.a[r] > 0.5 * p.a[i]) r++; return (r - l) / HZ; }));
  // Averaged over many beats, so random ripple cancels. Beats that follow a short gap are left out: the T wave of the beat before would sit in the window.
  const pWave = p => { const use = p.idx.filter((i, k) => k > 0 && i - p.idx[k - 1] > 0.55 * HZ), beats = use.length >= 8 ? use : p.idx.slice(1), w = []; for (let k = -0.21 * HZ; k <= -0.09 * HZ; k++) w.push(mean(beats.map(i => p.a[i + k]))); return Math.max(...w) - Math.min(...w); };
  { let ok = true, wrap = true, detail = '';
    for (const p of D.MONITOR) { const m = mon(p.id), e = scan(m.ecg, -1, m.loop + 1, 250), pl = scan(m.pleth, -1, m.loop + 1, 250), c = scan(m.co2, 0, 30, 50);
      if (e.some(v => !Number.isFinite(v) || Math.abs(v) > 1.5) || pl.some(v => !Number.isFinite(v) || v < -0.3 || v > 1.7) || c.some(v => !Number.isFinite(v) || v < 0 || v > 70)) { ok = false; detail += p.id + ' '; }
      if (Math.abs(m.ecg(m.loop - 0.001) - m.ecg(0.001)) > 0.08 || Math.abs(m.pleth(m.loop - 0.001) - m.pleth(0.001)) > 0.08) { wrap = false; detail += p.id + ' '; } }
    check('ECG, pleth and CO2 samples are finite and in range', ok, detail);
    check('no jump where the loop restarts', wrap, detail); }
  const S = rPeaks(mon('sinus')), B = rPeaks(mon('brady')), T = rPeaks(mon('tachy')), AF = rPeaks(mon('afib')), SV = rPeaks(mon('svt')), VT = rPeaks(mon('vt')), VTP = rPeaks(mon('vtp')), PEA = rPeaks(mon('pea'));
  check('sinus: 60 to 100, regular, P wave present', rate(S) > 60 && rate(S) < 100 && cv(S) < 0.02 && pWave(S) > 0.08, `rate ${rate(S).toFixed(0)} cv ${cv(S).toFixed(3)} P ${pWave(S).toFixed(2)}`);
  check('sinus bradycardia: under 50, regular, P wave present', rate(B) < 50 && cv(B) < 0.02 && pWave(B) > 0.08, 'rate ' + rate(B).toFixed(0));
  check('sinus tachycardia: 100 to 150, regular, P wave present', rate(T) > 100 && rate(T) < 150 && cv(T) < 0.02 && pWave(T) > 0.08, `rate ${rate(T).toFixed(0)} P ${pWave(T).toFixed(2)}`);
  check('atrial fibrillation: R-R intervals irregular (spread over 20%)', cv(AF) > 0.2 && Math.max(...AF.rr) > 1.8 * Math.min(...AF.rr), `cv ${cv(AF).toFixed(2)} from ${Math.min(...AF.rr).toFixed(2)} to ${Math.max(...AF.rr).toFixed(2)} s`);
  check('atrial fibrillation: no P wave', pWave(AF) < 0.4 * pWave(S), `${pWave(AF).toFixed(3)} vs sinus ${pWave(S).toFixed(3)}`);
  check('atrial fibrillation: narrow complexes', qrsWidth(AF) < 1.2 * qrsWidth(S));
  check('SVT: over 150, regular, narrow', rate(SV) > 150 && cv(SV) < 0.02 && qrsWidth(SV) < 1.2 * qrsWidth(S), 'rate ' + rate(SV).toFixed(0));
  check('ventricular tachycardia: over 150, regular, QRS at least 3 times wider than sinus', rate(VT) > 150 && cv(VT) < 0.02 && qrsWidth(VT) > 3 * qrsWidth(S) && qrsWidth(VTP) > 3 * qrsWidth(S), `${(qrsWidth(VT) * 1000).toFixed(0)} ms vs ${(qrsWidth(S) * 1000).toFixed(0)} ms`);
  { const m = mon('vf'), a = scan(m.ecg, 0, m.loop, 250), rms = Math.sqrt(mean(a.map(v => v * v))); const ext = []; for (let i = 1; i < a.length - 1; i++) if (a[i] > a[i - 1] && a[i] >= a[i + 1] && a[i] > 0) ext.push(a[i]);
    check('ventricular fibrillation: large, chaotic, no two waves alike', rms > 0.2 && sd(ext) / mean(ext) > 0.3 && m.beats.length === 0, `rms ${rms.toFixed(2)} height spread ${(sd(ext) / mean(ext)).toFixed(2)}`); }
  { const m = mon('asystole'), a = scan(m.ecg, 0, m.loop, 250); check('asystole: flat line', Math.max(...a.map(Math.abs)) < 0.08, 'max ' + Math.max(...a.map(Math.abs)).toFixed(3)); }
  const plAmp = id => { const m = mon(id), a = scan(m.pleth, 0, m.loop, 100); return Math.max(...a) - Math.min(...a); };
  check('PEA: organised beats on the ECG, flat pleth, no pressure', rate(PEA) > 40 && rate(PEA) < 100 && cv(PEA) < 0.02 && plAmp('pea') < 0.01 && mon('pea').nums(3).sys === null, 'rate ' + rate(PEA).toFixed(0));
  check('pulseless rhythms: flat pleth, no saturation, no pressure', ['vt', 'vf', 'asystole', 'pea'].every(id => plAmp(id) < 0.01 && mon(id).nums(2).spo2 === null && mon(id).nums(2).sys === null && /No pulse/.test(mon(id).def.state)));
  check('VT with a pulse: pleth present, pressure shown and low', plAmp('vtp') > 0.2 && mon('vtp').nums(2).sys < 90 && /Pulse present/.test(mon('vtp').def.state));
  check('hypoxia: full-size pleth with a saturation under 90', plAmp('hypox') > 0.85 * plAmp('sinus') && mon('hypox').nums(2).spo2 < 90, `pleth ${plAmp('hypox').toFixed(2)} vs ${plAmp('sinus').toFixed(2)}`);
  check('hypotension: small pleth, systolic under 90', plAmp('hypot') < 0.5 * plAmp('sinus') && mon('hypot').nums(2).sys < 90);
  { const beatMatch = id => { const m = mon(id), per = 60 / m.def.hr, a = scan(m.pleth, 0, m.loop - 0.01, 100), lag = Math.round(per * 100), mu = mean(a); let num = 0, den = 0; for (let i = 0; i < a.length; i++) { num += (a[i] - mu) * (a[(i + lag) % a.length] - mu); den += (a[i] - mu) * (a[i] - mu); } return num / den; };
    const art = rPeaks(mon('artefact'));
    check('loose probe: pleth no longer repeats with the heartbeat, ECG still sinus', beatMatch('artefact') < 0.5 && beatMatch('sinus') > 0.95 && cv(art) < 0.02 && pWave(art) > 0.08, `${beatMatch('artefact').toFixed(2)} vs ${beatMatch('sinus').toFixed(2)}`); }
  check('alarm colouring: the abnormal number is the one out of range', D.outOfRange('spo2', mon('hypox').nums(1).spo2) && D.outOfRange('sys', mon('hypot').nums(1).sys) && D.outOfRange('hr', mon('brady').nums(1).hr) && D.outOfRange('hr', mon('svt').nums(1).hr) && !['hr', 'spo2', 'sys', 'rr', 'et'].some(k => D.outOfRange(k, mon('sinus').nums(1)[k])));

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
