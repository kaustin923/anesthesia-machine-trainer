// Skill Checks: dose generators, answer marking, question building and waveform shapes. Run: node test/skills.test.js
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

  // ------------------------------------------------------------------ dose math
  // Marking rule under test: within 5% of the answer is right; for an accepted range, 5% under the low end to
  // 5% over the high end is right; a tenfold slip is always wrong.
  console.log('Dose math: 2000 seeded items per track');
  for (const track of trackIds) {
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
    for (const track of trackIds) for (let seed = 1; seed <= 3000; seed++) for (const it of D.genRound('dose', track, seed)) {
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
    for (const track of trackIds) { const r = D.rng(140 + trackIds.indexOf(track)); for (let i = 0; i < 2000; i++) { const it = D.genDose(track, r); if (it.asks.length !== 2 || !it.asks[1].from || it.recall) continue; n++; const a0 = it.asks[0].answer, a1 = it.asks[1].answer;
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
  { const others = trackIds.filter(t => t !== 'anesthesia'), all = [...D.CAPNO, ...D.MONITOR]; let bad = '';
    for (const p of all) { if (D.sceneText(p, 'anesthesia') !== (p.ctx || p.state)) bad += p.id + ' anesthesia changed; ';
      for (const k of Object.keys(p.sceneFor || {})) if (k !== 'other' && !others.includes(k)) bad += p.id + ' bad key ' + k + '; ';
      for (const t of others) { const s = D.sceneText(p, t); if (!s || s.length > 44 || /mid-case|paralytic|relaxant|in theatre|operating/i.test(s) || (t === 'emergency' && /surgery/i.test(s))) bad += `${p.id}/${t}: ${s}; `; } }
    check('finding 15: outside the anesthesia track no scene caption is worded for the operating room', bad === '', bad);
    check('finding 15: breathing against the ventilator reads "sedation wearing off" for the other three tracks', others.every(t => D.sceneText(D.CAPNO.find(p => p.id === 'cleft'), t) === 'On the ventilator, sedation wearing off') && D.sceneText(D.CAPNO.find(p => p.id === 'cleft'), 'anesthesia') === 'On the ventilator, paralytic wearing off');
    check('finding 15: skills.js prints the caption for the track in play', /D\.sceneText\(d, it\.track\)/.test(fs.readFileSync(path.join(__dirname, '..', 'skills.js'), 'utf8'))); }
  for (const drill of ['dose', 'capno', 'monitor']) for (const track of trackIds) {
    const a = D.genRound(drill, track, 42), b = D.genRound(drill, track, 42), c = D.genRound(drill, track, 43);
    const key = x => JSON.stringify(x.map(i => i.kind === 'dose' ? i.asks : [i.id, i.labels, i.actions]));
    let ok = a.length === D.ROUND && key(a) === key(b) && key(a) !== key(c);
    if (drill !== 'dose') ok = ok && new Set(a.map(i => i.id)).size === D.ROUND;
    else ok = ok && new Set(D.DOSE_FAMILIES[track]).size === new Set(a.map(i => i.family)).size;
    check(`round: ${drill} / ${track} has ${D.ROUND} items, repeats with the seed, covers the set`, ok);
  }
  check('pinning a pattern fills the round with it', D.genRound('capno', 'nursing', 5, { pin: 'spasm' }).every(i => i.id === 'spasm') && D.genRound('dose', 'nursing', 5, { pin: 'rn-tab' }).every(i => i.family === 'rn-tab'));
  check('letters: 90 A, 80 B, 70 C, below F', [95, 90, 85, 80, 75, 70, 69].map(D.letterFor).join('') === 'AABBCCF');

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
