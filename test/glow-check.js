// Browser check: a player that only ever touches what glows. If it finishes a guided case, the guide has no gaps.
// Load sim.html?notrack=1, then in the console:  const { follow } = await import('./glow-check.js'); console.log(await follow('reed'));
const zz = ms => new Promise(r => setTimeout(r, ms)), vis = n => n && !n.hidden && n.getBoundingClientRect().width > 0;
const ev = (n, type) => n.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1 }));
export async function follow(pid = 'reed', comp = 'none', maxSec = 240, drill = null) {
  const app = window.__orapp, def = app.PATIENTS.find(p => p.id === pid);
  [...document.querySelectorAll('#ptPick button')].find(b => b.textContent.includes(def.name)).click(); document.getElementById('compPick').value = comp;
  if (drill) app.startDrill(drill); else app.begin('guided'); const sim = window.__or.sim, S = app.S, pt = S.pt, r5 = n => Math.round(n / 5) * 5, old = def.age >= 65, steps = []; S.fromScript = true;
  const dose = (k, t) => k === 'fentanyl' ? Math.min(150, Math.round(1.5 * pt.doseWt(k) / 25) * 25) : k === 'propofol' ? r5((/Not breaking|Still awake/.test(t) ? 0.5 : old ? 1.2 : 2) * pt.doseWt(k)) : k === 'rocuronium' ? r5(0.7 * pt.doseWt(k)) : k === 'phenylephrine' ? 100 : k === 'cefazolin' ? (def.wt >= 120 ? 3000 : 2000) : k === 'succinylcholine' ? r5(1 * def.wt) : k === 'ondansetron' ? 4 : k === 'sugammadex' ? +(/: (\d+) mg/.exec(t) || [0, 0])[1] : 0;
  const machine = t => { const ibw = pt.ibw;
    if (/Bag → Vent/.test(t)) Object.assign(sim, { mode: 'vent', tv: Math.round(7 * ibw / 10) / 100, peep: 5 }); else if (/^Ventilator/.test(t)) Object.assign(sim, { tv: Math.round(7 * ibw / 10) / 100, peep: 5 });
    else if (/Sevoflurane off/.test(t)) sim.vapDial = 0; else if (/Air off/.test(t)) sim.airFlow = 0; else if (/APL valve open/.test(t)) sim.apl = 0; else if (/Vent → Bag/.test(t)) sim.mode = 'bag';
    else if (/APL/.test(t)) { sim.apl = 20; if (/oxygen 10/.test(t)) sim.o2Flow = 10; } else if (/Sevoflurane/.test(t)) sim.vapDial = 2.5; else if (/Raise the rate/.test(t)) sim.rr += 2;
    else if (/Fresh gas/.test(t)) { sim.o2Flow = 1; sim.n2oFlow = 0; } else if (/Add air/.test(t)) sim.airFlow = 1; else if (/xygen/.test(t)) sim.o2Flow = 10; else return false; return true; };
  let last = '', same = 0; const t0 = performance.now();
  while (!S.over && performance.now() - t0 < maxSec * 1000) {
    await zz(300); const h = app.hint(), atM = document.body.classList.contains('at-machine'), L = S.laryng;
    if (L) { if (!L.auto && L.phase === 'view') { L.lift = Math.min(1, L.lift + 0.15); const p = document.querySelector('#lscope .glow'); if (p) { steps.push(p.innerText); p.click(); } } continue; }
    if (S.steth) continue;
    if (!h) { steps.push('NO HINT'); break; }
    if (/^Stable\./.test(h.t)) { if (S.speed < 4) document.querySelector('#speed button[data-s="4"]').click(); if (/Watch the monitor/.test(h.t) && !(S.opts && S.opts.full)) { app.finish(); break; } continue; }
    if (atM && h.st === 'machine') { if (!machine(h.t)) return { pid, comp, stuck: 'machine: ' + h.t, steps }; steps.push('[machine] ' + h.t); await zz(400); continue; }
    const all = [...document.querySelectorAll('.glow, .spot.next')].filter(vis), main = all.filter(n => !n.closest('#speed') && !n.classList.contains('lab')), n = main[0] || all[0];
    const key = h.t.replace(/\d+/g, '#') + '|' + (n ? n.innerText.trim() : 'none'); same = key === last ? same + 1 : 0; last = key;
    if (!n && (document.querySelector('.n.look') || /Hold the seal|Wait for|Watch for|Keep bagging|takes a minute|needs a few seconds|Watch the chest/.test(h.t))) { if (same > 400) return { pid, comp, stuck: 'wait never ended: ' + h.t, steps }; continue; }
    if (!n) { if (same > 25) return { pid, comp, stuck: 'nothing glows for: ' + h.t, station: S.station, steps }; continue; }
    const waiting = n.closest('#speed') || /Hold the seal|Keep bagging|Hands off the bag|Wait for|Mask ventilate until/.test(h.t);
    if (same > (waiting ? 200 : 40)) return { pid, comp, stuck: h.t, target: n.innerText.trim() || n.tagName, steps };
    if (same === 0) steps.push((n.innerText.trim().replace(/\n/g, ' ') || n.tagName) + '  <-  ' + h.t);
    if (n.tagName === 'INPUT') { const k = n.closest('.drug').dataset.d; n.value = dose(k, h.t); n.dispatchEvent(new Event('input', { bubbles: true })); continue; }
    if (n.classList.contains('hold')) { ev(n, 'pointerdown'); await zz(/Squeeze/.test(n.innerText) ? 1100 : 900); ev(n, 'pointerup'); await zz(/Squeeze/.test(n.innerText) ? 1500 : 300); continue; }
    n.click(); if (n.closest('#speed')) await zz(600);
  }
  if (!S.over) return { pid, comp, stuck: 'timeout at: ' + ((app.hint() || {}).t), steps };
  const sc = app.score(); return { pid, comp, pct: sc.pct, pass: sc.pass, minSpo2: Math.round(S.minSpo2), simTime: Math.round(sim.t), realSec: Math.round((performance.now() - t0) / 1000), lost: sc.items.filter(i => i.got < i.pts).map(i => i.label + ' ' + i.got + '/' + i.pts).join(' | '), steps };
}
