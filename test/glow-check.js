// Browser check: a player that only ever touches what glows, the way a first-time learner on a phone would.
// It never sets a control directly and never speeds the case up except through a glowing speed button.
// If it finishes a guided case with a full score, the guide has no gaps.
// Load sim.html?notrack=1, then in the console:  const { follow } = await import('./glow-check.js'); console.log(await follow('reed'));
// The result lists: the score, whether the antibiotic was in before incision, every step where the guide named a target and nothing glowed (noGlow),
// every step where two unrelated things glowed (twoGlows), and every wait that ended with the speed still above 1× (speedLeftOn).
const zz = ms => new Promise(r => setTimeout(r, ms));
const vis = n => { if (!n || n.closest('[hidden]')) return false; const r = n.getBoundingClientRect(), cs = n.ownerDocument.defaultView.getComputedStyle(n); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
const ev = (n, type) => n.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1 }));
const label = n => (n.innerText || n.getAttribute('aria-label') || n.id || n.tagName).trim().replace(/\n/g, ' ');
const press = n => { if (n.classList.contains('knob')) n.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); else if (n.click) n.click(); else n.dispatchEvent(new MouseEvent('click', { bubbles: true })); };
export async function follow(pid = 'reed', comp = 'none', maxSec = 900, drill = null) {
  const app = window.__orapp, def = app.PATIENTS.find(p => p.id === pid);
  [...document.querySelectorAll('#ptPick button')].find(b => b.textContent.includes(def.name)).click(); document.getElementById('compPick').value = comp;
  if (drill) app.startDrill(drill); else app.begin('guided'); const sim = window.__or.sim, S = app.S, pt = S.pt, r5 = n => Math.round(n / 5) * 5, old = def.age >= 65, steps = [], noGlow = [], twoGlows = [], speedLeftOn = [];
  const dose = (k, t) => k === 'fentanyl' ? Math.min(150, Math.round(1.5 * pt.doseWt(k) / 25) * 25) : k === 'propofol' ? (/Getting light|Waking up/.test(t) ? +(/Propofol (\d+) mg/.exec(t) || [0, 20])[1] : r5((/Not breaking|Still awake/.test(t) ? 0.5 : old ? 1.2 : 2) * pt.doseWt(k))) : k === 'rocuronium' ? r5(0.7 * pt.doseWt(k)) : k === 'phenylephrine' ? 100 : k === 'cefazolin' ? (def.wt >= 120 ? 3000 : 2000) : k === 'succinylcholine' ? r5(1 * def.wt) : k === 'ondansetron' ? 4 : k === 'sugammadex' ? +(/: (\d+) mg/.exec(t) || [0, 0])[1] : 0;
  let last = '', same = 0, wasWait = false, lastLine = '', two = 0; const t0 = performance.now(), frame = document.getElementById('machineFrame');
  while (!S.over && performance.now() - t0 < maxSec * 1000) {
    await zz(300); const atM = document.body.classList.contains('at-machine'), L = S.laryng;
    if (S.endReady) { const b = document.getElementById('endGo'); if (!vis(b) || !b.classList.contains('glow')) return { pid, comp, stuck: 'the case ended without a glowing "See your grade" button', steps }; if (S.speed > 1) speedLeftOn.push('end of case'); steps.push('See your grade'); b.click(); break; }
    if (L) { if (!L.auto && L.phase === 'view') { L.lift = Math.min(1, L.lift + 0.15); const p = document.querySelector('#lscope .glow'); if (p) { steps.push(p.innerText); p.click(); } } continue; }
    if (S.steth || S.busy || document.getElementById('spots').classList.contains('moving')) continue;   // touch points are hidden while the picture moves
    const h = app.hint(); if (!h) { steps.push('NO HINT'); break; }
    if (h.t !== lastLine) { if (wasWait && !h.fast) { await zz(400); if (S.speed > 1) speedLeftOn.push(h.t + ' (' + S.speed + '×)'); } wasWait = !!h.fast; lastLine = h.t; two = 0; }
    const all = [...document.querySelectorAll('.glow, .spot.next')].filter(vis); if (atM) try { all.push(...[...frame.contentDocument.querySelectorAll('.want')].filter(vis)); } catch (e) { /* frame not ready */ }
    const main = all.filter(n => !n.closest('#speed') && !n.classList.contains('lab')), n = main[0] || all[0];
    if (main.length > 1 && !document.getElementById('spots').classList.contains('moving') && ++two === 3) twoGlows.push(h.t + ' -> ' + main.map(label).join(' + '));
    const key = h.t.replace(/[\d.–]+/g, '#') + '|' + (n ? label(n) : 'none'); same = key === last ? same + 1 : 0; last = key;
    const wait = h.fast || h.p != null || h.idle || !h.st;
    if (!n) { if (wait) { if (same > 900) return { pid, comp, stuck: 'wait never ended: ' + h.t, steps }; continue; } if (same === 12) noGlow.push(h.t); if (same > 30) return { pid, comp, stuck: 'nothing glows for: ' + h.t, station: S.station, noGlow, steps }; continue; }
    if (same > (wait || n.classList.contains('hold') ? 300 : 40)) return { pid, comp, stuck: h.t, target: label(n), steps };
    if (same === 0) steps.push(label(n) + '  <-  ' + h.t);
    if (n.tagName === 'INPUT') { const k = n.closest('.drug').dataset.d; n.value = dose(k, h.t); n.dispatchEvent(new Event('input', { bubbles: true })); continue; }
    if (n.classList.contains('hold')) { ev(n, 'pointerdown'); await zz(/Squeeze/.test(n.innerText) ? 1100 : 900); ev(n, 'pointerup'); await zz(/Squeeze/.test(n.innerText) ? 1500 : 300); continue; }
    press(n); await zz(n.closest('#speed') || atM ? 600 : 200);
  }
  if (!S.over) return { pid, comp, stuck: 'timeout at: ' + ((app.hint() || {}).t), steps };
  const sc = app.score(); return { pid, comp, pct: sc.pct, pass: sc.pass, abxInTime: S.snap.abxBeforeIncision === true, minSpo2: Math.round(S.minSpo2), simTime: Math.round(sim.t), realSec: Math.round((performance.now() - t0) / 1000), noGlow, twoGlows, speedLeftOn, lost: sc.items.filter(i => i.got < i.pts).map(i => i.label + ' ' + i.got + '/' + i.pts).join(' | '), steps };
}
