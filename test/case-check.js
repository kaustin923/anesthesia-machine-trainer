// Browser check: plays whole cases through the app's own actions and reports the score sheet.
// Load sim.html?notrack=1, then in the console:  const { runAll } = await import('./case-check.js'); console.table(await runAll());
const A = () => window.__orapp, sim = () => window.__or.sim;
const adv = (fn, max = 600, step = 1) => { for (let t = 0; t < max && !fn() && !A().S.over; t += step) A().advance(step); return fn(); };
export function run(pid, comp = 'none', mistakes = {}) {
  const app = A(), def = app.PATIENTS.find(p => p.id === pid);
  [...document.querySelectorAll('#ptPick button')].find(b => b.textContent.includes(def.name)).click(); document.getElementById('compPick').value = comp;
  const fo = document.getElementById('fullOpt'); fo.checked = !!mistakes.full; app.begin('guided'); fo.checked = false; const S = app.S, pt = S.pt, has = k => S.ev[k] != null, act = app.act, r5 = n => Math.round(n / 5) * 5, old = def.age >= 65; S.fromScript = true; S.dim = false;
  act('chart'); act('suction'); act('scope'); act('tube', def.sex === 'M' ? '7.5' : '7.0'); act('id'); act('allergy'); act('airwayExam'); act('iv'); if (def.ramp) act('position');
  act('probe'); act('ecg'); act('cuffOn'); adv(() => pt.nibp.sys != null, 90);
  sim().o2Flow = 10; sim().apl = 0; act('mask'); if (!mistakes.noPreox) adv(() => has('preox'), 500);
  act('give', 'fentanyl', Math.min(150, Math.round(1.5 * pt.doseWt('fentanyl') / 25) * 25)); app.advance(20);
  act('give', 'propofol', r5((old ? 1.2 : 2) * pt.doseWt('propofol')));
  if (def.rsi && !mistakes.bagRsi) { act('give', 'succinylcholine', r5(1.2 * def.wt)); act('cricoid'); adv(() => !pt.conscious, 120); act('loc'); act('tape'); adv(() => pt.tof === 0, 200, 1); act('tof'); sim().apl = 20; }
  else { adv(() => !pt.conscious, 120); act('loc'); act('tape');
  sim().apl = 20; act('jaw'); S.autoBag = true;
  if (comp === 'spasm') { adv(() => S.comp.active, 60); act('help'); act('larson'); app.advance(8); act('give', 'propofol', r5(0.5 * def.wt)); adv(() => !S.comp.active, 120); }
  if (comp === 'cantvent') { adv(() => S.comp.toldAt != null, 60); act('help'); act('opa'); app.advance(3); }
  adv(() => has('mv'), 90);
  act('give', 'rocuronium', r5((def.rsi ? 1.1 : 0.7) * pt.doseWt('rocuronium'))); adv(() => pt.tof === 0, 400, 2); act('tof'); S.autoBag = false; sim().squeeze = false; }
  const tube = () => { act('intubate'); adv(() => S.intubated && !S.laryng, 40, 0.5); act('cuff'); for (const k of ['chestL', 'chestR', 'stomach']) { act('listen', k); adv(() => !S.steth, 10, 0.5); } };
  tube();
  if (comp === 'eso') { if (!has('esoSeen')) return { pid, comp, error: 'esophageal tube not recognised by listening' }; act('extubate'); S.autoBag = true; adv(() => S.comp.reox, 60); S.autoBag = false; sim().squeeze = false; tube(); }
  if (!has('confirm')) { S.autoBag = true; adv(() => S.tubeBreaths >= 2, 30); S.autoBag = false; sim().squeeze = false; act('confirm'); }
  act('secure'); Object.assign(sim(), { mode: 'vent', tv: Math.round(7 * pt.ibw / 10) / 100, rr: 12, peep: 5, vapDial: 3, o2Flow: 1, airFlow: 1 });
  act('give', 'cefazolin', def.wt >= 120 ? 3000 : 2000);
  for (let t = 0; t < 600 && !S.over && !S.wake; t += 2) { app.advance(2); if (pt.nibp.map != null && pt.nibp.map < 65 && pt.Ce.phenylephrine < 30) act('give', 'phenylephrine', 100); if (pt.macFrac > 1.05) sim().vapDial = 2; if (!S.over && S.pt.nibp.measuring < 0 && t % 60 === 0) act('nibp'); }
  if (S.wake && !S.over) { const w = S.wake, s = sim();   // the long case: reverse, wash out, wake, extubate
    act('give', 'ondansetron', 4); act('tof'); act('give', 'sugammadex', Math.round((pt.tof >= 2 ? 2 : 4) * def.wt / 10) * 10); adv(() => pt.block < 0.5, 300);
    Object.assign(s, { vapDial: 0, o2Flow: 10, airFlow: 0 }); act('suctionMouth'); app.advance(6); adv(() => pt.tofRatio >= 0.9, 300); act('tof'); adv(() => pt.macFrac <= 0.4, 600); s.apl = 0; s.mode = 'bag';
    adv(() => pt.conscious && (w.spN || 0) >= 3, 900); act('commands'); act('deflate'); act('extubate'); app.advance(3); if (!S.maskOn) act('mask'); adv(() => false, 200); }
  if (!S.over) app.finish(); const sc = app.score();
  return { pid, comp, pct: sc.pct, pass: sc.pass, minSpo2: Math.round(S.minSpo2), failed: S.failed, lost: sc.items.filter(i => i.got < i.pts).map(i => i.label + ' ' + i.got + '/' + i.pts).join(' | ') };
}
export function drills() {
  const app = A(); return app.DRILLS.map(d => { app.startDrill(d.id); const S = app.S; S.fromScript = true; return { drill: d.id, t: Math.round(sim().t), over: S.over, asleep: !S.pt.conscious, tube: S.intubated, hint: (app.hint() || {}).t, spo2: Math.round(sim().spo2) }; });
}
export async function runAll() { const out = []; for (const p of A().PATIENTS) out.push(run(p.id)); for (const c of ['spasm', 'cantvent', 'eso']) out.push(run('reed', c)); for (const p of ['whitfield', 'carter']) out.push({ ...run(p, 'none', { full: true }), comp: 'long case' }); return out; }
