'use strict';
(function () {
  const { Sim } = window.AnesEngine;
  const { FAULTS, ACTIONS, CHECK, DEFECT_NOTES } = window.Content;
  const $ = id => document.getElementById(id);
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const sv = (tag, attrs, parent, text) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; if (parent) parent.appendChild(e); return e; };
  const fmtT = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const polar = (cx, cy, r, deg) => { const a = (deg - 90) * Math.PI / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };

  const PROFILES = [
    { id: 'bellows', name: 'Type A · gas-driven bellows ventilator', drive: 'bellows',
      // Generic alarm wording, written for this trainer. Type A uses sentence case with a prompt.
      alarms: { apnea: ['No breath detected', 'med'], pawhi: ['Airway pressure high', 'high'], pawlo: ['Airway pressure low. Leak?', 'med'], sust: ['Pressure staying high. Blockage?', 'high'], tve: ['Tidal volume not reached', 'low'], mv: ['Minute volume low', 'med'], fio2: ['Inspired O2 low', 'high'], etco2hi: ['End-tidal CO2 high', 'high'], etco2lo: ['End-tidal CO2 low', 'med'], fico2: ['Inspired CO2 high. Absorbent?', 'high'], o2supply: ['O2 supply pressure low', 'high'], drive: ['No drive gas to ventilator', 'high'], bellows: ['Bellows not filling', 'low'] } },
    { id: 'piston', name: 'Type B · electric piston ventilator', drive: 'piston',
      // Generic alarm wording, written for this trainer. Type B uses capitals.
      alarms: { apnea: ['NO BREATH', 'high'], pawhi: ['AIRWAY PRESSURE HIGH', 'high'], pawlo: ['AIRWAY PRESSURE LOW', 'med'], sust: ['PRESSURE NOT RELEASING', 'high'], tve: ['TIDAL VOLUME LOW', 'med'], mv: ['MINUTE VOLUME LOW', 'med'], fio2: ['INSPIRED O2 LOW', 'high'], etco2hi: ['ETCO2 HIGH', 'med'], etco2lo: ['ETCO2 LOW', 'med'], fico2: ['INSPIRED CO2 HIGH', 'med'], o2supply: ['O2 SUPPLY LOST', 'high'], pipe: ['O2 PIPELINE LOST', 'med'], fglow: ['FRESH GAS LOW OR LEAK', 'med'], mac: ['AGENT LEVEL LOW?', 'low'], spo2: ['SPO2 LOW', 'high'] } },
  ];
  let profile = PROFILES[0];
  PROFILES.forEach(p => $('profile').appendChild(new Option(p.name, p.id)));

  // Embedded in the operating-room app: the parent page owns the simulation and steps it; this page only draws and takes input.
  const EMBED = /[?&]embed=1/.test(location.search) && window.parent !== window && !!window.parent.__or;
  if (EMBED) document.body.classList.add('embed');
  let sim, mode = 'free', scen = null, ck = null;
  let silenceUntil = 0;
  const newSim = opts => new Sim(Object.assign({ ventDrive: profile.drive }, opts || {}));

  // ================= display: waveforms =================
  const COLS = 600, SWEEP = 12;
  const wave = { paw: new Float32Array(COLS), flow: new Float32Array(COLS), co2: new Float32Array(COLS), col: 0 };
  // A slow frame or a faster clock can jump several columns at once: fill the ones in between so no stale stripe is left behind.
  let recT = -1; const recV = [0, 0, 0];
  function record() {
    const c = Math.floor((sim.t % SWEEP) / SWEEP * COLS), v = [sim.Pc, sim.flowY * 60, sim.co2Y * 713], dt = sim.t - recT;
    let n = recT < 0 || dt <= 0 || dt > 3 ? 1 : (c - wave.col + COLS) % COLS;
    for (let k = 1; k <= n; k++) { const i = (c - n + k + COLS) % COLS, f = k / n; wave.paw[i] = recV[0] + (v[0] - recV[0]) * f; wave.flow[i] = recV[1] + (v[1] - recV[1]) * f; wave.co2[i] = recV[2] + (v[2] - recV[2]) * f; }
    if (!n) { wave.paw[c] = v[0]; wave.flow[c] = v[1]; wave.co2[c] = v[2]; }
    wave.col = c; recT = sim.t; recV[0] = v[0]; recV[1] = v[1]; recV[2] = v[2];
  }
  const cv = $('waves'), cx = cv.getContext('2d');
  function sizeCanvas() { const d = window.devicePixelRatio || 1, w = Math.round(cv.clientWidth * d), h = Math.round(cv.clientHeight * d); if (w && h && (cv.width !== w || cv.height !== h)) { cv.width = w; cv.height = h; } }
  window.addEventListener('resize', sizeCanvas);
  function drawWaves() {
    sizeCanvas();
    const d = window.devicePixelRatio || 1, W = cv.width, H = cv.height, h = H / 3, L = 30 * d;
    cx.clearRect(0, 0, W, H);
    const tr = [
      { d: wave.paw, lo: -3, hi: 45, c: '#f3f3f3', n: 'Paw', u: 'cmH2O', ticks: [0, 20, 40], fill: false },
      { d: wave.flow, lo: -70, hi: 70, c: '#69e58a', n: 'Flow', u: 'L/min', ticks: [-50, 0, 50], fill: false },
      { d: wave.co2, lo: -4, hi: 62, c: '#ffe14d', n: 'CO2', u: 'mmHg', ticks: [0, 40], fill: true },
    ];
    tr.forEach((t, i) => {
      const y0 = i * h, pad = 9 * d, y = v => y0 + h - pad - (clamp(v, t.lo, t.hi) - t.lo) / (t.hi - t.lo) * (h - 2 * pad);
      cx.strokeStyle = '#18222a'; cx.lineWidth = 1; cx.fillStyle = '#62717d'; cx.font = (10 * d) + 'px "Barlow Semi Condensed",sans-serif';
      t.ticks.forEach(k => { cx.beginPath(); cx.moveTo(L, y(k)); cx.lineTo(W, y(k)); cx.stroke(); cx.fillText(k, 4 * d, y(k) + 3 * d); });
      if (i) { cx.strokeStyle = '#1b2228'; cx.beginPath(); cx.moveTo(0, y0); cx.lineTo(W, y0); cx.stroke(); }
      cx.fillStyle = t.c; cx.font = '600 ' + (12 * d) + 'px "Barlow Semi Condensed",sans-serif'; cx.fillText(t.n, L + 6 * d, y0 + 14 * d);
      cx.fillStyle = '#62717d'; cx.font = (10 * d) + 'px "Barlow Semi Condensed",sans-serif'; cx.fillText(t.u, L + 6 * d + cx.measureText(t.n).width + 12 * d, y0 + 14 * d);
      const seg = [];
      let cur = null;
      for (let c = 0; c < COLS; c++) {
        const gap = (c - wave.col + COLS) % COLS;
        if (gap > 0 && gap < 14) { cur = null; continue; }
        if (!cur) { cur = []; seg.push(cur); }
        cur.push([L + c / COLS * (W - L), y(t.d[c])]);
      }
      seg.forEach(p => {
        if (p.length < 2) return;
        if (t.fill) { cx.beginPath(); cx.moveTo(p[0][0], y(0)); p.forEach(q => cx.lineTo(q[0], q[1])); cx.lineTo(p[p.length - 1][0], y(0)); cx.closePath(); cx.fillStyle = 'rgba(255,225,77,.16)'; cx.fill(); }
        cx.strokeStyle = t.c; cx.lineWidth = 1.8 * d; cx.lineJoin = 'round'; cx.beginPath(); cx.moveTo(p[0][0], p[0][1]); p.forEach(q => cx.lineTo(q[0], q[1])); cx.stroke();
      });
    });
  }

  // ================= display: numerics =================
  const dash = v => v === null ? '--' : v;
  const NG = [
    { c: 'co2', t: 'CO2', u: 'mmHg', it: [['Et', () => sim.m.etco2 === null ? '--' : sim.m.etco2.toFixed(0)], ['Fi', () => sim.m.etco2 === null ? '--' : sim.m.fico2.toFixed(0), 1]] },
    { c: 'o2', t: 'O2', u: '%', it: [['Fi', () => sim.m.fio2.toFixed(0)], ['Et', () => sim.m.eto2 == null || sim.m.etco2 === null ? '--' : sim.m.eto2.toFixed(0)]] },
    { c: 'ag', t: 'SEVO', u: '%', it: [['Et', () => sim.m.etAgent.toFixed(1)], ['Fi', () => sim.m.fiAgent.toFixed(1), 1], ['MAC', () => sim.hasPatient ? sim.m.mac.toFixed(1) : '--', 1]] },
    { c: 'pr', t: 'Paw', u: 'cmH2O', it: [['Peak', () => sim.m.ppeak.toFixed(0)], ['PEEP', () => sim.m.peepM.toFixed(0), 1]] },
    { c: 'vol', t: 'Volume', u: '', it: [['TVexp', () => (sim.m.tve * 1000).toFixed(0)], ['RR', () => sim.m.rr.toFixed(0), 1], ['MV', () => sim.m.mv.toFixed(1), 1]] },
    { c: 'pt', t: 'Patient', u: '', it: [['SpO2', () => sim.hasPatient ? Math.min(100, sim.spo2).toFixed(0) : '--'], ['HR', () => sim.hasPatient ? (sim.arrested ? '0' : sim.hr.toFixed(0)) : '--', 1]] },
  ];
  const ngEls = [];
  NG.forEach(g => {
    const d = el('div', 'ng ' + g.c, `<div class="nl">${g.t}<small>${g.u}</small></div><div class="nrow"></div>`);
    g.it.forEach(i => { const c = el('div', '', `<small>${i[0]}</small><b class="${i[2] ? 's' : ''}"></b>`); d.querySelector('.nrow').appendChild(c); ngEls.push([c.querySelector('b'), i[1]]); });
    $('numerics').appendChild(d);
  });

  // ================= display: quick keys + control wheel (select, turn, confirm) =================
  const QK = [
    { l: 'Mode', get: () => sim.ventMode === 'VCV' ? 0 : 1, set: v => { sim.ventMode = v ? 'PCV' : 'VCV'; }, min: 0, max: 1, step: 1, fmt: v => v ? 'PCV' : 'VCV', on: () => true },
    { l: 'TV mL', get: () => Math.round(sim.tv * 1000), set: v => { sim.tv = v / 1000; }, min: 100, max: 1200, step: 25, fmt: v => v, on: () => sim.ventMode === 'VCV' },
    { l: 'Pinsp', get: () => sim.pinsp, set: v => { sim.pinsp = v; }, min: 5, max: 40, step: 1, fmt: v => v, on: () => sim.ventMode === 'PCV' },
    { l: 'RR', get: () => sim.rr, set: v => { sim.rr = v; }, min: 4, max: 35, step: 1, fmt: v => v, on: () => true },
    { l: 'I:E', get: () => sim.ie, set: v => { sim.ie = v; }, min: 1, max: 4, step: 0.5, fmt: v => '1:' + v, on: () => true },
    { l: 'PEEP', get: () => sim.peep, set: v => { sim.peep = v; }, min: 0, max: 20, step: 1, fmt: v => v === 0 ? 'Off' : v, on: () => true },
    { l: 'Pmax', get: () => sim.pmax, set: v => { sim.pmax = v; }, min: 20, max: 70, step: 5, fmt: v => v, on: () => true },
  ];
  let sel = null; // { k, val, until }
  const qkEls = QK.map((k, i) => {
    const b = el('button', 'qk', `<span class="l">${k.l}</span><span class="v"></span>`);
    b.onclick = () => { if (!k.on()) return; if (sel && sel.k === k) return confirmSel(); sel = { k, val: k.get(), until: performance.now() + 12000 };
      if (EMBED || matchMedia('(pointer: coarse), (max-width: 900px)').matches) dial.open({ presets: qkPresets(k), name: k.l.replace('TV mL', 'Tidal volume').replace('RR', 'Respiratory rate').replace('Pmax', 'Pressure limit').replace('Pinsp', 'Inspiratory pressure'), unit: { 'TV mL': 'mL', RR: '/min', PEEP: 'cmH2O', Pmax: 'cmH2O', Pinsp: 'cmH2O' }[k.l] || '', fmt: v => String(k.fmt(v)), min: k.min, max: k.max, step: k.step, get: () => sel && sel.k === k ? sel.val : k.get(), set: v => { if (sel && sel.k === k) { sel.val = v; sel.until = performance.now() + 60000; } }, done: () => { if (sel && sel.k === k) confirmSel(); } }); };
    $('quick').appendChild(b); return b;
  });
  // Common settings for the keys that otherwise need many taps of +. Embedded, the setting the guide is asking for is always among them.
  const QW = { tv: 'TV mL', rr: 'RR', peep: 'PEEP' };
  function qkPresets(k) {
    const vs = ({ 'TV mL': [400, 450, 500, 550], RR: [10, 12, 14, 16], PEEP: [0, 5, 8, 10] }[k.l] || []).slice(); let wv = null;
    try { if (EMBED && QW[window.parent.__or.want] === k.l) wv = window.parent.__or.wantVal; } catch (e) { /* not embedded */ }
    if (wv != null && !vs.includes(wv)) vs.push(wv);
    return vs.sort((a, b) => a - b).map(v => [v, String(k.fmt(v))]);
  }
  function turn(d) { if (!sel) return; sel.val = clamp(+(sel.val + d * sel.k.step).toFixed(3), sel.k.min, sel.k.max); sel.until = performance.now() + 12000; }
  function confirmSel() { if (!sel) return; sel.k.set(sel.val); note('Set ' + sel.k.l + ' to ' + sel.k.fmt(sel.val)); sel = null; }
  $('whUp').onclick = () => turn(1); $('whDown').onclick = () => turn(-1); $('whOk').onclick = confirmSel;
  $('display').addEventListener('wheel', e => { if (sel) { e.preventDefault(); turn(e.deltaY < 0 ? 1 : -1); } }, { passive: false });

  // ================= hardware: helpers =================
  // Every knob works three ways: drag it (mouse), scroll over it, or tap it to open a large control with − / +, a slider and common settings.
  // On a touch screen a tap or drag always opens the large control: the drawn knobs are too small to turn with a thumb.
  const hwSvg = $('hw'), svgY = e => { const p = hwSvg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(hwSvg.getScreenCTM().inverse()).y; };
  const dial = (() => {
    const box = el('div', ''); box.id = 'dial'; box.hidden = true;
    box.innerHTML = '<div class="dh"><b id="dialName"></b><output id="dialVal"></output><button id="dialDone" class="on">Done</button></div><div class="dr"><button id="dialDn" aria-label="Less">−</button><input id="dialRange" type="range" aria-label="Setting"><button id="dialUp" aria-label="More">+</button></div><div class="dp" id="dialPre"></div>';
    document.body.appendChild(box); let cur = null, rep = 0;
    const show = () => { if (!cur) return; const v = cur.get(); $('dialVal').textContent = (cur.fmt ? cur.fmt(v) : v) + (cur.unit && !(cur.fmt && cur.fmt(v) !== String(v) && isNaN(parseFloat(cur.fmt(v)))) ? ' ' + cur.unit : ''); $('dialRange').value = v; [...$('dialPre').children].forEach(b => b.classList.toggle('on', Math.abs(+b.dataset.v - v) < cur.step / 2)); };
    const setV = v => { if (!cur) return; v = clamp(Math.round(v / cur.step) * cur.step, cur.min, cur.max); cur.set(+v.toFixed(3)); show(); };
    const stepBtn = (b, d) => { const stop = () => { clearTimeout(rep); clearInterval(rep); }; b.addEventListener('pointerdown', e => { e.preventDefault(); if (!cur) return; setV(cur.get() + d * cur.step); stop(); rep = setTimeout(() => { rep = setInterval(() => setV(cur.get() + d * cur.step * (cur.max - cur.min > 30 ? 2 : 1)), (cur.max - cur.min) / cur.step <= 40 ? 150 : 70); }, 400); }); ['pointerup', 'pointerleave', 'pointercancel'].forEach(k => b.addEventListener(k, stop)); b.style.touchAction = 'none'; };
    $('dialDone').style.minHeight = '40px'; stepBtn($('dialDn'), -1); stepBtn($('dialUp'), 1); $('dialRange').addEventListener('input', e => setV(+e.target.value)); $('dialDone').onclick = () => close();
    // Tapping the setting the guide asked for (it glows) also closes the control.
    function open(o) { if (cur && cur !== o && cur.done) cur.done(); cur = o; $('dialName').textContent = o.name || 'Setting'; const r = $('dialRange'); r.min = o.min; r.max = o.max; r.step = o.step; const p = $('dialPre'); p.innerHTML = ''; (o.presets || []).forEach(([v, l]) => { const b = el('button', '', l); b.dataset.v = v; b.onclick = () => { const asked = b.classList.contains('want'); setV(v); if (asked) close(); }; p.appendChild(b); }); $('dialDone').textContent = 'Done'; box.hidden = false; document.body.classList.add('dial-open'); show(); }
    function close() { const c = cur; cur = null; box.hidden = true; document.body.classList.remove('dial-open'); if (c && c.done) c.done(); }
    document.addEventListener('pointerdown', e => { if (cur && !box.contains(e.target) && !e.target.closest('.knob')) close(); });
    return { open, close, show, get cur() { return cur; } };
  })();
  document.addEventListener('gesturestart', e => e.preventDefault()); document.addEventListener('dblclick', e => e.preventDefault());
  const CTL = {};
  function knob(node, o) {
    o.node = node; node.classList.add('knob'); node.setAttribute('tabindex', '0'); node.setAttribute('role', 'slider');
    let sx, sy, v0, drag = false, moved = false;
    const apply = v => { v = clamp(Math.round(v / o.step) * o.step, o.min, o.max); o.set(+v.toFixed(3)); if (dial.cur === o) dial.show(); };
    const sens = (o.max - o.min) / (o.travel || 260);
    node.addEventListener('pointerdown', e => { e.preventDefault(); if (e.pointerType !== 'mouse') return dial.open(o); drag = true; moved = false; sx = e.clientX; sy = e.clientY; v0 = o.get(); node.setPointerCapture(e.pointerId); });
    node.addEventListener('pointermove', e => { if (!drag) return; const d = (e.clientX - sx) - (e.clientY - sy); if (Math.abs(d) > 3) moved = true; if (moved) apply(v0 + d * sens); });
    node.addEventListener('pointerup', () => { if (drag && !moved) dial.open(o); drag = false; }); node.addEventListener('pointercancel', () => { drag = false; });
    node.addEventListener('wheel', e => { e.preventDefault(); apply(o.get() + (e.deltaY < 0 ? o.step : -o.step)); }, { passive: false });
    node.addEventListener('keydown', e => { const m = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (m) { e.preventDefault(); apply(o.get() + m * o.step); } else if (e.key === 'Enter') dial.open(o); });
    return o;
  }
  // Drag the float in a flow tube straight to the flow you want.
  function slide(node, o, y0, y1) {
    node.classList.add('knob'); let on = false; const put = e => { const v = clamp((y0 - svgY(e)) / (y0 - y1) * (o.max - o.min) + o.min, o.min, o.max); o.set(+(Math.round(v / o.step) * o.step).toFixed(3)); if (dial.cur === o) dial.show(); };
    node.addEventListener('pointerdown', e => { e.preventDefault(); on = true; node.setPointerCapture(e.pointerId); put(e); if (e.pointerType !== 'mouse') dial.open(o); });
    node.addEventListener('pointermove', e => { if (on) put(e); }); ['pointerup', 'pointercancel'].forEach(k => node.addEventListener(k, () => { on = false; }));
  }
  function press(node, fn) { node.addEventListener('click', fn); node.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } }); }
  function hold(node, on, off) {
    node.style.touchAction = 'none';
    const d = e => { e.preventDefault(); on(); }, u = () => off();
    node.addEventListener('pointerdown', d); node.addEventListener('pointerup', u); node.addEventListener('pointerleave', u); node.addEventListener('pointercancel', u);
    node.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) d(e); });
    node.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') u(); });
  }

  // gauges
  const GA = [
    { x: 392, c: '#2e9e4f', l: 'O2 PIPELINE', max: 100, get: () => sim.pipeO2Connected ? sim.pipe.o2 : 0, marks: [0, 25, 50, 75, 100] },
    { x: 472, c: '#2b6fd6', l: 'N2O PIPELINE', max: 100, get: () => sim.pipe.n2o, marks: [0, 25, 50, 75, 100] },
    { x: 552, c: '#d9b800', l: 'AIR PIPELINE', max: 100, get: () => sim.pipe.air, marks: [0, 25, 50, 75, 100] },
    { x: 632, c: '#2e9e4f', l: 'O2 CYLINDER', max: 2200, get: () => sim.cyl.open ? sim.cyl.psi : 0, marks: [0, 500, 1000, 1500, 2000] },
  ];
  GA.forEach(g => {
    const G = sv('g', {}, $('gauges')), cy = 82;
    sv('circle', { cx: g.x, cy, r: 35, fill: 'url(#gMetal)' }, G); sv('circle', { cx: g.x, cy, r: 31, fill: 'url(#gDial)', stroke: g.c, 'stroke-width': 3 }, G);
    const T = sv('g', { class: 'tick' }, G);
    g.marks.forEach(m => { const a = -125 + m / g.max * 250, [x1, y1] = polar(g.x, cy, 27, a), [x2, y2] = polar(g.x, cy, 22, a), [tx, ty] = polar(g.x, cy, 15, a); sv('line', { x1, y1, x2, y2 }, T); sv('text', { x: tx, y: ty + 3, 'text-anchor': 'middle', style: 'font-size:6.5px' }, T, m >= 1000 ? m / 1000 + 'k' : m); });
    sv('text', { x: g.x, cy, y: cy + 22, 'text-anchor': 'middle', class: 'lbl', style: 'font-size:6.5px' }, G, 'psi');
    g.needle = sv('g', {}, G); sv('rect', { x: g.x - 1, y: cy - 26, width: 2, height: 30, fill: '#c0202c' }, g.needle);
    sv('circle', { cx: g.x, cy, r: 3.5, fill: '#2f363c' }, G);
    sv('text', { x: g.x, y: 132, 'text-anchor': 'middle', class: 'lbl', style: 'font-size:8.5px' }, G, g.l);
    g.cy = cy;
  });

  // flow tubes
  const TB = [
    { x: 392, c: '#2e9e4f', l: 'O2', key: 'o2Flow', act: 'o2', light: true },
    { x: 442, c: '#2b6fd6', l: 'N2O', key: 'n2oFlow', act: 'n2o' },
    { x: 492, c: '#d9b800', l: 'AIR', key: 'airFlow', act: 'air' },
  ];
  const TT = 166, TBm = 396, TH = TBm - TT;
  TB.forEach(t => {
    const G = sv('g', {}, $('tubes'));
    sv('rect', { x: t.x - 17, y: 146, width: 34, height: 16, rx: 3, fill: t.c }, G);
    sv('text', { x: t.x, y: 158, 'text-anchor': 'middle', style: 'font:700 10px "Barlow Semi Condensed",sans-serif;fill:' + (t.l === 'AIR' ? '#2a2300' : '#fff') }, G, t.l);
    sv('rect', { x: t.x - 11, y: TT - 4, width: 22, height: TH + 12, rx: 5, fill: '#10161b', stroke: '#6f7b85' }, G);
    sv('rect', { x: t.x - 11, y: TT - 4, width: 22, height: TH + 12, rx: 5, fill: 'url(#gGlass)', opacity: .35 }, G);
    const T = sv('g', { class: 'tick light' }, G);
    for (let v = 0; v <= 10; v++) { const y = TBm - v / 10 * TH; sv('line', { x1: t.x - 11, y1: y, x2: t.x - (v % 2 ? 6 : 3), y2: y }, T); if (v % 2 === 0) sv('text', { x: t.x + 13, y: y + 3, style: 'fill:#3e464d;font-size:7.5px' }, T, v); }
    t.float = sv('circle', { cx: t.x + 1, cy: TBm, r: 6.5, fill: '#f4f6f7', stroke: '#8a959e' }, G);
    sv('rect', { x: t.x - 19, y: 408, width: 38, height: 16, rx: 3, fill: '#0e1113', stroke: '#77818a' }, G);
    t.read = sv('text', { x: t.x, y: 420, 'text-anchor': 'middle', class: 'lcd', style: 'font-size:12px' }, G, '0.0');
    const K = sv('g', { 'aria-label': t.l + ' flow control' }, G);
    sv('circle', { cx: t.x, cy: 456, r: 21, fill: t.light ? 'url(#gKnobL)' : 'url(#gKnob)', stroke: t.c, 'stroke-width': 3.5, filter: 'url(#fSh)' }, K);
    if (t.light) for (let a = 0; a < 360; a += 30) { const [x, y] = polar(t.x, 456, 21, a); sv('circle', { cx: x, cy: y, r: 2.6, fill: '#aab3bb' }, K); }
    t.ptr = sv('g', {}, K); sv('rect', { x: t.x - 1.5, y: 438, width: 3, height: 11, rx: 1.5, fill: t.light ? '#2e9e4f' : '#fff' }, t.ptr);
    const fo = CTL[t.key] = knob(K, { name: { O2: 'Oxygen flow', AIR: 'Air flow', N2O: 'Nitrous oxide flow' }[t.l] || t.l + ' flow', unit: 'L/min', fmt: v => v.toFixed(1), presets: [[0, 'Off'], [1, '1'], [2, '2'], [6, '6'], [10, '10']], get: () => sim[t.key], set: v => { sim[t.key] = v; }, min: 0, max: 10, step: 0.1, travel: 300 });
    slide(sv('rect', { x: t.x - 17, y: TT - 10, width: 34, height: TH + 24, fill: 'transparent', 'aria-label': t.l + ' flow tube' }, G), fo, TBm, TBm - TH);
  });

  // static tick sets
  [0, 10, 20, 30, 40, 50, 70].forEach(v => { const a = -135 + v / 70 * 270, [x, y] = polar(97, 328, 41, a); sv('text', { x, y: y + 3, 'text-anchor': 'middle' }, $('aplTicks'), v === 0 ? 'MIN' : v); });
  [300, 600, 900, 1200, 1500].forEach(v => { const y = 250 - (10 + v / 1500 * 180); sv('line', { x1: 204, y1: y, x2: 213, y2: y }, $('belTicks')); sv('text', { x: 200, y: y + 3, 'text-anchor': 'end' }, $('belTicks'), v); });
  [0, 20, 40, 60, 80].forEach(v => { const a = -130 + v / 80 * 260, [x1, y1] = polar(258, 322, 35, a), [x2, y2] = polar(258, 322, 30, a), [tx, ty] = polar(258, 322, 23, a); sv('line', { x1, y1, x2, y2 }, $('pawTicks')); sv('text', { x: tx, y: ty + 3, 'text-anchor': 'middle' }, $('pawTicks'), v); });
  [0, 1, 2, 3, 4, 5, 6, 7, 8].forEach(v => { const a = -150 + v / 8 * 300, [x, y] = polar(606, 232, 29, a); sv('text', { x, y: y + 3, 'text-anchor': 'middle', style: 'font-size:8px;fill:#23282d' }, $('vapTicks'), v); });

  CTL.apl = knob($('aplKnob'), { name: 'APL valve', unit: 'cmH2O', fmt: v => v === 0 ? 'Open (MIN)' : String(v), presets: [[0, 'Open'], [20, '20'], [30, '30']], get: () => sim.apl, set: v => { sim.apl = v; }, min: 0, max: 70, step: 1, travel: 420 });
  CTL.vapDial = knob($('vapKnob'), { name: 'Sevoflurane vaporizer', unit: '%', fmt: v => v === 0 ? 'Off' : v.toFixed(1), presets: [[0, 'Off'], [1, '1'], [2, '2'], [3, '3']], get: () => sim.vapDial, set: v => { sim.vapDial = v; }, min: 0, max: 8, step: 0.2, travel: 320 });
  const toggleBV = () => { sim.mode = sim.mode === 'vent' ? 'bag' : 'vent'; sim.res = Math.min(sim.res, sim.mode === 'vent' ? 1.5 : 4); note('Bag/Vent switch to ' + (sim.mode === 'vent' ? 'VENT' : 'BAG')); };
  press($('bvSwitch'), toggleBV);
  // Shortcut chips: every control the case needs, one tap away on a small screen. Tapping one also brings the real knob into view.
  { const qc = $('qc'), chips = [['o2Flow', 'O2', v => v.toFixed(1)], ['airFlow', 'Air', v => v.toFixed(1)], ['n2oFlow', 'N2O', v => v.toFixed(1)], ['apl', 'APL', v => v === 0 ? 'Open' : String(v)], ['mode', 'Switch', () => sim.mode === 'vent' ? 'Vent' : 'Bag'], ['vapDial', 'Sevo', v => v === 0 ? 'Off' : v.toFixed(1)]];
    const reveal = n => { const sc = $('hwscroll'), r = n.getBoundingClientRect(), b = sc.getBoundingClientRect(); sc.scrollTo({ left: Math.max(0, sc.scrollLeft + r.left - b.left - b.width / 2 + r.width / 2), behavior: 'smooth' }); n.classList.remove('flash'); void n.getBoundingClientRect(); n.classList.add('flash'); };
    const els = chips.map(([key, label, fmt]) => { const b = el('button', 'chip', `<small>${label}</small><b></b>`); b.dataset.k = key; b.onclick = () => { if (key === 'mode') { toggleBV(); reveal($('bvSwitch')); } else { dial.open(CTL[key]); reveal(CTL[key].node); } }; qc.appendChild(b); return [b, key, fmt]; });
    let autoKey = null, shownKey = null, shownN = 0;
    { const st = el('style'); st.textContent = '.qk.want{position:relative;z-index:2;box-shadow:inset 0 0 0 2px #ffc94a,0 0 10px 1px rgba(255,201,74,.6)}.knob.want,#bvSwitch.want{filter:drop-shadow(0 0 5px #ffc94a) drop-shadow(0 0 2px #ffc94a);animation:knobwant 1.3s ease-in-out infinite}@keyframes knobwant{50%{filter:drop-shadow(0 0 13px #ffc94a) drop-shadow(0 0 4px #ffc94a)}}@media(prefers-reduced-motion:reduce){.knob.want,#bvSwitch.want{animation:none}}'; document.head.appendChild(st); }
    setInterval(() => { let want = null, wv = null, shown = false; try { if (EMBED) { want = window.parent.__or.want; wv = window.parent.__or.wantVal; shown = window.parent.document.body.classList.contains('at-machine'); } } catch (e) { /* not embedded */ }
      const small = matchMedia('(pointer: coarse), (max-width: 900px)').matches, qi = QK.findIndex(k => k.l === QW[want]);
      // arriving from the guide on a small screen: the control it asked for opens by itself
      if (!shown) autoKey = null; else if (want && want !== autoKey && small) {
        if (CTL[want]) { autoKey = want; dial.open(CTL[want]); reveal(CTL[want].node); } else if (qi >= 0 && !sel && !dial.cur && QK[qi].on()) { autoKey = want; qkEls[qi].click(); } }
      const c = dial.cur;
      const mine = !!c && !!want && (CTL[want] === c || qi >= 0 && !!sel && sel.k === QK[qi] && !!c.done);   // the open control is the one the guide wants
      // Exactly one thing glows. With the wanted control open: the setting inside it. Otherwise: its shortcut (small screens) or the real control (wide screens).
      let pre = null; [...$('dialPre').children].forEach(b => { const on = mine && wv != null && +b.dataset.v === wv; b.classList.toggle('want', on); if (on) pre = b; });
      { const v = mine && !pre && wv != null ? c.get() : null; $('dialUp').classList.toggle('want', v != null && v < wv - c.step / 2); $('dialDn').classList.toggle('want', v != null && v > wv + c.step / 2); }
      const outer = !!want && !mine;
      els.forEach(([b, key, fmt]) => { const t = fmt(key === 'mode' ? 0 : sim[key]); if (b.lastChild.textContent !== t) b.lastChild.textContent = t; b.classList.toggle('want', outer && small && want === key); });
      qkEls.forEach((b, i) => b.classList.toggle('want', outer && QW[want] === QK[i].l));
      for (const k in CTL) CTL[k].node.classList.toggle('want', outer && !small && want === k); $('bvSwitch').classList.toggle('want', outer && !small && want === 'mode');
      // wide screens: the real control is brought fully into view, once per step
      const tgt = outer && !small && shown ? (want === 'mode' ? $('bvSwitch') : CTL[want] ? CTL[want].node : qi >= 0 ? qkEls[qi] : null) : null;
      if (!tgt) shownKey = null; else if (shownKey !== want) { shownKey = want; shownN = 0; try { tgt.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' }); } catch (e) { /* old browser */ } }
      // a slow device may still be mid-scroll a second later: land it
      else if (++shownN === 6) { try { tgt.scrollIntoView({ block: 'center', inline: 'center' }); } catch (e) { /* old browser */ } }
    }, 200); }
  press($('cylValve'), () => { sim.cyl.open = !sim.cyl.open; note(sim.cyl.open ? 'Opened O2 cylinder' : 'Closed O2 cylinder'); });
  press($('o2hose'), () => { sim.pipeO2Connected = !sim.pipeO2Connected; note(sim.pipeO2Connected ? 'Reconnected O2 pipeline hose' : 'Disconnected O2 pipeline hose'); });
  hold($('flushBtn'), () => { sim.flush = true; }, () => { sim.flush = false; });
  hold($('bag'), () => { sim.squeeze = true; }, () => { sim.squeeze = false; });
  document.addEventListener('keydown', e => { if (e.key === ' ' && document.activeElement === document.body) { e.preventDefault(); sim.squeeze = true; } });
  document.addEventListener('keyup', e => { if (e.key === ' ' && document.activeElement === document.body) sim.squeeze = false; });
  press($('yBtn'), () => { sim.yOccluded = !sim.yOccluded; if (sim.yOccluded) sim.testLung = false; });
  press($('tlBtn'), () => { sim.testLung = !sim.testLung; if (sim.testLung) sim.yOccluded = false; });

  // ================= sound (synthesised; starts only from a tap) =================
  let ac = null, soundOn = false, lastBeat = 0, lastAlarm = 0;
  function tone(freq, dur, vol, at) {
    const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = freq; o.type = 'sine';
    const t = ac.currentTime + (at || 0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  $('sound').onclick = () => { soundOn = !soundOn; try { if (soundOn && !ac) ac = new (window.AudioContext || window.webkitAudioContext)(); if (ac) ac.resume(); } catch (e) { soundOn = false; } $('sound').textContent = soundOn ? 'Sound on' : 'Sound off'; $('sound').classList.toggle('on', soundOn); };
  const PRI = { high: 3, med: 2, low: 1 };
  const sorted = () => {
    const list = sim.alarms.slice(), map = profile.alarms || {};
    if (map.bellows && sim.hasPatient && sim.mode === 'vent' && sim.driveOK && sim.res < 0.05) list.push({ id: 'bellows', pri: 'low', text: '' });
    return list.map(a => map[a.id] ? { id: a.id, text: map[a.id][0], pri: map[a.id][1] } : a).sort((a, b) => PRI[b.pri] - PRI[a.pri]);
  };
  function sounds(now) {
    if (!soundOn || !ac) return;
    if (sim.hasPatient && !sim.arrested && now - lastBeat > 60 / sim.hr) { lastBeat = now; tone(330 + Math.max(0, sim.spo2 - 70) * 18, 0.07, 0.08); }
    const top = sorted()[0]; if (!top || now < silenceUntil) return;
    if (top.pri === 'high' && now - lastAlarm > 4) { lastAlarm = now; [0, .18, .36, .7, .88].forEach(t => tone(960, 0.12, 0.16, t)); }
    else if (top.pri === 'med' && now - lastAlarm > 9) { lastAlarm = now; [0, .25, .5].forEach(t => tone(620, 0.16, 0.12, t)); }
    else if (top.pri === 'low' && now - lastAlarm > 20) { lastAlarm = now; tone(480, 0.25, 0.09); }
  }
  $('silence').onclick = () => { silenceUntil = performance.now() / 1000 + 120; };

  // ================= trainer panel =================
  const tr = $('trainer');
  let logEl = null;
  function note(text, cls) {
    if (!logEl) return;
    const d = el('div', cls || '', `${fmtT(scen && scen.t0 != null ? sim.t - scen.t0 : sim.t)}  ${text}`);
    logEl.appendChild(d); logEl.scrollTop = logEl.scrollHeight;
  }
  function ambuBtn() {
    const b = el('button', 'toggle');
    const sync = () => { b.textContent = sim.ambu ? 'Self-inflating bag + backup O2: IN USE (tap to return to circuit)' : 'Rescue: ventilate with self-inflating bag + backup O2'; b.classList.toggle('warnstate', sim.ambu); };
    b.onclick = () => { sim.ambu = !sim.ambu; sync(); note(sim.ambu ? 'Patient moved to self-inflating bag and backup O2' : 'Patient returned to the breathing circuit'); if (scen && scen.state === 'active' && sim.ambu && scen.tRescue == null) scen.tRescue = sim.t - scen.t0; };
    sync(); return b;
  }
  function actionButtons(onRun) {
    const w = el('div', 'acts');
    ACTIONS.forEach(a => { const b = el('button', '', a.label); b.onclick = () => { const hit = a.run(sim); onRun(a, hit); }; w.appendChild(b); });
    return w;
  }
  function startFree() {
    scen = null; ck = null; sel = null; sim = newSim(); sim.run(60);
    tr.innerHTML = '';
    tr.appendChild(el('h3', '', 'Free practice'));
    tr.appendChild(el('p', '', 'A stable, paralysed adult on volume control. Drag the knobs on the machine, or select a key on the display, turn the wheel and press ● to confirm. Inject a fault to study what it looks like.'));
    const s2 = el('select'); FAULTS.forEach(f => s2.appendChild(new Option(f.name, f.id)));
    const inj = el('button', '', 'Inject fault');
    inj.onclick = () => { const f = FAULTS.find(x => x.id === s2.value); f.apply(sim); note('Injected: ' + f.name, 'warnc'); };
    const r = el('div', 'row'); r.appendChild(s2); r.appendChild(inj); tr.appendChild(r);
    tr.appendChild(el('h2', '', 'Actions'));
    tr.appendChild(ambuBtn());
    tr.appendChild(actionButtons((a, hit) => note(a.label + (hit ? ' — fault found and corrected' : ' — nothing wrong found'), hit ? 'okc' : '')));
    const rs = el('button', '', 'Reset patient and machine'); rs.onclick = startFree; tr.appendChild(rs);
    logEl = el('div', 'log'); tr.appendChild(logEl);
  }
  function startScenario(pick) {
    ck = null; sel = null; sim = newSim(); sim.run(90);
    const fault = pick || FAULTS[Math.floor(Math.random() * FAULTS.length)];
    scen = { fault, at: sim.t + 12 + Math.random() * 25, state: 'armed', t0: sim.t, min: 100, wrong: 0, dx: null, tRescue: null };
    tr.innerHTML = '';
    tr.appendChild(el('h3', '', 'Fault scenario'));
    const status = el('p', '', 'Case in progress: adult, general anesthesia, sevoflurane, volume control. Something will go wrong. Keep the patient safe, find the cause, and fix it.'); status.id = 'scstatus';
    tr.appendChild(status);
    tr.appendChild(ambuBtn());
    tr.appendChild(el('h2', '', 'Diagnosis'));
    const s2 = el('select'); s2.appendChild(new Option('Choose what you think is wrong…', ''));
    FAULTS.slice().sort((a, b) => a.name.localeCompare(b.name)).forEach(f => s2.appendChild(new Option(f.name, f.id)));
    const sub = el('button', '', 'Commit diagnosis');
    sub.onclick = () => { if (!s2.value || scen.dx) return; scen.dx = s2.value; s2.disabled = true; sub.disabled = true; note('Diagnosis committed: ' + s2.options[s2.selectedIndex].text); };
    const r = el('div', 'row'); r.appendChild(s2); r.appendChild(sub); tr.appendChild(r);
    tr.appendChild(el('h2', '', 'Corrective actions'));
    tr.appendChild(el('p', '', 'The O2 cylinder valve and the O2 wall hose are on the machine itself.'));
    tr.appendChild(actionButtons((a, hit) => { if (!hit) scen.wrong++; note(a.label + (hit ? '' : ' — nothing wrong found'), hit ? '' : 'warnc'); }));
    logEl = el('div', 'log'); tr.appendChild(logEl);
    const db = el('div'); db.id = 'debrief'; tr.appendChild(db);
  }
  function scenTick() {
    if (!scen) return;
    if (scen.state === 'armed' && sim.t >= scen.at) { scen.fault.apply(sim); scen.state = 'active'; scen.t0 = sim.t; }
    if (scen.state === 'active') {
      scen.min = Math.min(scen.min, sim.spo2);
      if (sim.arrested) return endScenario(false);
      if (scen.fault.fixed(sim)) return endScenario(true);
    }
  }
  function endScenario(ok) {
    scen.state = ok ? 'fixed' : 'failed';
    const f = scen.fault, t = sim.t - scen.t0, dxOK = scen.dx === f.id;
    const dxText = scen.dx ? (dxOK ? '<span class="okc">correct</span>' : '<span class="badc">incorrect</span> (you chose: ' + FAULTS.find(x => x.id === scen.dx).name + ')') : '<span class="warnc">none committed before the fix</span>';
    $('scstatus').innerHTML = ok ? '<b class="okc">Fault corrected.</b>' : '<b class="badc">The patient arrested from prolonged hypoxia.</b>';
    const lessons = [];
    if (!ok) lessons.push('The patient was hypoxic for too long. When oxygenation is failing and the cause is not obvious within seconds, move to the self-inflating bag and backup O2 first, then troubleshoot.');
    if (ok && scen.min < 90) lessons.push('SpO2 fell to ' + scen.min.toFixed(0) + '%. Rescue ventilation earlier would have protected the patient while you worked out the cause.');
    if (scen.dx && !dxOK) lessons.push('Your diagnosis did not match. Compare the signs below with what you saw on the display.');
    if (!scen.dx) lessons.push('You fixed it without committing a diagnosis. Naming the fault before acting is what makes the fix repeatable.');
    if (scen.wrong > 0) lessons.push(scen.wrong + ' action' + (scen.wrong > 1 ? 's were' : ' was') + ' taken on components that were fine. Each one costs time during a real event.');
    if (ok && t > 120) lessons.push('It took ' + fmtT(t) + ' to correct. Aim to recognise the pattern from the first two alarms.');
    if (!lessons.length) lessons.push('Clean run: correct diagnosis, no wasted actions, patient never compromised.');
    const d = el('div', 'debrief');
    d.innerHTML = `<h3>${f.name}</h3>
      <table><tr><td>Time from fault to fix</td><td>${ok ? fmtT(t) : 'not fixed'}</td></tr>
      <tr><td>Lowest SpO2</td><td>${Math.min(100, scen.min).toFixed(0)}%</td></tr>
      <tr><td>Diagnosis</td><td>${dxText}</td></tr>
      <tr><td>Actions on components that were fine</td><td>${scen.wrong}</td></tr>
      <tr><td>Rescue ventilation started</td><td>${scen.tRescue == null ? 'not used' : 'at ' + fmtT(scen.tRescue)}</td></tr></table>
      <p><b>What to do differently</b></p><ul>${lessons.map(s => '<li>' + s + '</li>').join('')}</ul>
      <p><b>What this fault looks like</b></p><ul>${f.signs.map(s => '<li>' + s + '</li>').join('')}</ul>
      <p>${f.teach}</p>`;
    const again = el('button', 'on', 'Next scenario'); again.onclick = () => startScenario(); d.appendChild(again);
    $('debrief').appendChild(d); d.scrollIntoView({ block: 'nearest' });
  }
  function startCheckout() {
    scen = null; sel = null; sim = newSim({ hasPatient: false });
    const withDefect = CHECK.filter(c => c.defect);
    const n = 1 + Math.floor(Math.random() * 3), chosen = new Set();
    while (chosen.size < n) chosen.add(withDefect[Math.floor(Math.random() * withDefect.length)].defect.id);
    withDefect.forEach(c => { if (chosen.has(c.defect.id)) c.defect.apply(sim); });
    ck = { defects: chosen, marks: {}, calibrated: false };
    tr.innerHTML = '';
    tr.appendChild(el('h3', '', 'Pre-use checkout'));
    tr.appendChild(el('p', '', 'First case of the day. Work through all 15 items. Some things are wrong with this machine: inspect each item, then mark it Pass or Fail. Items marked “on the machine” are tested with the real controls and gauges.'));
    const tools = el('div', 'row');
    const ra = el('button', 'toggle'); const rasync = () => { ra.textContent = sim.sensorInRoomAir ? 'O2 sensor: in room air' : 'Expose O2 sensor to room air'; ra.classList.toggle('active', sim.sensorInRoomAir); };
    ra.onclick = () => { sim.sensorInRoomAir = !sim.sensorInRoomAir; rasync(); }; rasync();
    const cal = el('button', '', 'Calibrate O2 sensor to 21%');
    cal.onclick = () => { if (!sim.sensorInRoomAir) { cal.textContent = 'Expose the sensor to room air first'; setTimeout(() => { cal.textContent = 'Calibrate O2 sensor to 21%'; }, 1800); return; } sim.f.o2SensorGain = 1; ck.calibrated = true; cal.textContent = 'Calibrated'; };
    tools.appendChild(ra); tools.appendChild(cal); tr.appendChild(tools);
    CHECK.forEach(c => {
      const d = el('div', 'ck'); d.appendChild(el('div', 't', `${c.n}. ${c.t}${c.daily ? '' : ' <span class="muted">· every case</span>'}`));
      const o = el('div', 'o', c.live ? 'On the machine: ' + c.live : ''); d.appendChild(o);
      const b = el('div', 'b');
      if (c.obs && !c.doc) { const i = el('button', '', 'Inspect'); i.onclick = () => { o.textContent = c.obs(sim, ck.defects); }; b.appendChild(i); }
      const p = el('button', '', c.doc ? 'Documented' : 'Pass'), f = el('button', '', 'Fail — needs correcting');
      p.onclick = () => { ck.marks[c.n] = 'pass'; p.classList.add('sel'); f.classList.remove('self'); d.className = 'ck pass'; };
      f.onclick = () => { ck.marks[c.n] = 'fail'; f.classList.add('self'); p.classList.remove('sel'); d.className = 'ck failm'; };
      b.appendChild(p); if (!c.doc) b.appendChild(f); d.appendChild(b); tr.appendChild(d);
    });
    const fin = el('button', 'on', 'Finish checkout and see results'); fin.onclick = finishCheckout; tr.appendChild(fin);
    const out = el('div'); out.id = 'ckout'; tr.appendChild(out);
    logEl = null;
  }
  function finishCheckout() {
    let rows = '', caught = 0, missed = 0, falseFail = 0, skipped = 0;
    CHECK.forEach(c => {
      const mark = ck.marks[c.n], bad = c.defect && ck.defects.has(c.defect.id);
      const calFixed = c.n === 10 && bad && ck.calibrated;
      let verdict;
      if (!mark) { skipped++; verdict = '<span class="warnc">not checked</span>' + (bad ? ' — <span class="badc">defect missed</span>' : ''); if (bad) missed++; }
      else if (bad && (mark === 'fail' || calFixed)) { caught++; verdict = '<span class="okc">defect caught</span>'; }
      else if (bad) { missed++; verdict = '<span class="badc">defect missed</span>'; }
      else if (mark === 'fail') { falseFail++; verdict = '<span class="warnc">marked Fail but was fine</span>'; }
      else verdict = '<span class="okc">correct</span>';
      rows += `<tr><td>${c.n}</td><td>${c.t}${bad ? '<br><span class="muted">' + DEFECT_NOTES[c.defect.id] + '</span>' : ''}</td><td>${verdict}</td></tr>`;
    });
    const extra = sim.cyl.open ? '<p class="warnc">You left the O2 cylinder valve open. If pipeline pressure later fell, the cylinder would empty silently and no backup would remain.</p>' : '';
    $('ckout').innerHTML = `<div class="debrief"><h3>${caught} of ${ck.defects.size} defects caught${missed ? ', ' + missed + ' missed' : ''}</h3>
      <p>${falseFail} items failed unnecessarily · ${skipped} items not checked</p>${extra}<table><tr><th>#</th><th>Item</th><th>Result</th></tr>${rows}</table></div>`;
    const again = el('button', 'on', 'New machine'); again.onclick = startCheckout; $('ckout').appendChild(again);
    $('ckout').scrollIntoView({ block: 'nearest' });
  }
  function modeNote() { let n = $('modenote'); if (!n) { n = el('button', '', ''); n.id = 'modenote'; n.type = 'button'; n.onclick = () => tr.scrollIntoView({ behavior: 'smooth', block: 'start' }); const rig = $('rig'); rig.insertBefore(n, rig.firstChild); }
    n.hidden = mode === 'free'; n.innerHTML = mode === 'scenario' ? '<b>Fault scenario.</b> The patient is asleep on the ventilator and something is about to go wrong. Keep them safe, find the cause, fix it. <u>Answer below</u>' : '<b>Pre-use checkout.</b> No patient yet. Work down the list. <u>Steps below</u>'; }
  function start() { modeNote(); silenceUntil = 0; wave.paw.fill(0); wave.flow.fill(0); wave.co2.fill(0); if (mode === 'free') startFree(); else if (mode === 'scenario') startScenario(); else startCheckout(); }
  document.querySelectorAll('#modes button').forEach(b => b.onclick = () => { document.querySelectorAll('#modes button').forEach(x => x.classList.toggle('on', x === b)); mode = b.dataset.mode; start(); });
  $('profile').onchange = e => { profile = PROFILES.find(p => p.id === e.target.value); start(); };
  document.querySelectorAll('#hwtabs button').forEach(b => b.onclick = () => { document.querySelectorAll('#hwtabs button').forEach(x => x.classList.toggle('on', x === b)); document.body.classList.toggle('pane-trainer', b.dataset.pane === 'trainer'); });

  // ================= render =================
  const rot = (node, deg, cx, cy) => node.setAttribute('transform', `rotate(${deg} ${cx} ${cy})`);
  function render(now) {
    ngEls.forEach(([e, fn]) => { e.textContent = fn(); });
    if (sel && performance.now() > sel.until && !(dial.cur && dial.cur.done)) sel = null;
    QK.forEach((k, i) => { const on = k.on(), s = sel && sel.k === k; qkEls[i].querySelector('.v').textContent = k.fmt(s ? sel.val : k.get()); qkEls[i].classList.toggle('off', !on); qkEls[i].classList.toggle('sel', !!s); });
    const al = sorted(), bar = $('alarmmsg');
    bar.className = al[0] ? al[0].pri : '';
    $('alarmtext').textContent = al.length ? al[0].text + (al.length > 1 ? '   +' + (al.length - 1) + ': ' + al.slice(1).map(a => a.text).join(' · ') : '') : (sim.arrested ? 'CARDIAC ARREST' : '');
    const left = silenceUntil - now; $('silence').innerHTML = left > 0 ? 'Paused<br>' + fmtT(left) : 'Audio<br>pause'; $('silence').classList.toggle('silenced', left > 0);
    $('st-mode').textContent = sim.mode === 'vent' ? sim.ventMode : 'Manual';
    $('st-pt').textContent = sim.hasPatient ? 'Adult' : 'No patient'; $('st-clock').textContent = fmtT(sim.t);
    drawWaves();

    // hardware
    const piston = sim.ventDrive === 'piston';
    $('bellowsUnit').style.display = piston ? 'none' : ''; $('pistonUnit').style.display = piston ? '' : 'none';
    if (!piston) { const h = 10 + clamp(sim.mode === 'vent' ? sim.res / 1.5 : 1, 0, 1) * 180; $('bellowsBody').setAttribute('y', 250 - h); $('bellowsBody').setAttribute('height', h); $('bellowsTop').setAttribute('y', 244 - h); }
    else { const fr = sim.mode === 'vent' ? clamp(sim.pt.V / Math.max(0.2, sim.tv), 0, 1) : 0; $('pistonHead').setAttribute('y', 200 - fr * 70); $('pistonRod').setAttribute('y', 212 - fr * 70); $('pistonRod').setAttribute('height', 30 + fr * 70); }
    const tilt = (node, cx, stuck, open) => { if (stuck) { node.setAttribute('y', 82); rot(node, -16, cx, 84); } else { node.setAttribute('y', open ? 74 : 86); node.removeAttribute('transform'); } };
    tilt($('inspDisc'), 62, sim.f.inspValve > 0, sim.flowY > 0.02); tilt($('expDisc'), 132, sim.f.expValve > 0, sim.flowY < -0.02);
    rot($('bvLever'), sim.mode === 'vent' ? 38 : -38, 97, 244);
    rot($('aplPtr'), -135 + sim.apl / 70 * 270, 97, 328); $('aplVal').textContent = sim.apl === 0 ? 'MIN (open)' : sim.apl >= 70 ? '70 (closed)' : sim.apl + ' cmH2O';
    const bagFrac = (sim.mode === 'bag' || piston) ? clamp(sim.res / (piston && sim.mode === 'vent' ? 2 : 3), 0.15, 1.45) : 0.55;
    $('bagBody').setAttribute('rx', 14 + bagFrac * 20 - (sim.squeeze ? 6 : 0)); $('bagBody').setAttribute('ry', 30 + bagFrac * 16 - (sim.squeeze ? 4 : 0));
    rot($('pawNeedle'), -130 + clamp(sim.Pc, -5, 85) / 80 * 260, 258, 322);
    const used = (1 - sim.f.absorbent) * 108; $('absUsed').setAttribute('y', 496 - used); $('absUsed').setAttribute('height', used);
    GA.forEach(g => rot(g.needle, -125 + clamp(g.get() / g.max, 0, 1.03) * 250, g.x, g.cy));
    TB.forEach(t => { const a = sim.act[t.act]; t.float.setAttribute('cy', TBm - clamp(a, 0, 10) / 10 * TH - 6); t.read.textContent = sim[t.key].toFixed(1); rot(t.ptr, sim[t.key] / 10 * 300, t.x, 456); });
    $('fgTotal').textContent = 'TOTAL FRESH GAS ' + (sim.act.o2 + sim.act.n2o + sim.act.air).toFixed(1) + ' L/min';
    rot($('vapPtr'), -150 + sim.vapDial / 8 * 300, 606, 232); $('vapVal').textContent = sim.vapDial === 0 ? 'OFF' : sim.vapDial.toFixed(1);
    const lv = clamp(sim.f.vapLevel, 0, 1) * 76; $('vapLiquid').setAttribute('y', 420 - lv); $('vapLiquid').setAttribute('height', lv);
    $('flushCap').setAttribute('r', sim.flush ? 17.5 : 20);
    const hc = sim.pipeO2Connected;
    $('o2hosePath').setAttribute('d', hc ? 'M768 93 C768 120 768 130 768 150' : 'M768 150 C768 128 742 132 738 118'); $('o2hoseEnd').setAttribute('x', hc ? 760 : 730); $('o2hoseEnd').setAttribute('y', hc ? 88 : 108);
    $('hoseTxt').textContent = hc ? '' : 'O2 hose DISCONNECTED from wall'; $('hoseTxt').style.fill = '#c0202c';
    rot($('cylWheel'), sim.cyl.open ? 45 : 0, 920, 214); $('cylTxt').textContent = sim.cyl.open ? 'OPEN' : 'closed'; $('cylTxt').style.fill = sim.cyl.open ? '#187a43' : '#3e464d';
    $('scavFloat').setAttribute('cy', sim.f.scavBlock ? 340 : 282); $('scavBag').setAttribute('rx', sim.f.scavBlock ? 30 : 20);
    $('ytools').style.display = sim.hasPatient ? 'none' : ''; $('ptlabel').style.display = sim.hasPatient ? '' : 'none';
    $('yBtn').classList.toggle('active', sim.yOccluded); $('yBtn').querySelector('text').textContent = sim.yOccluded ? 'Y: occluded' : 'Y: open';
    $('tlBtn').classList.toggle('active', sim.testLung);
    $('bagTxt').textContent = sim.mode === 'bag' ? 'SQUEEZE' : 'BAG';
  }

  let last = performance.now(), acc = 0, lastRender = 0;
  function frame(ts) {
    const dtReal = Math.min(0.25, (ts - last) / 1000); last = ts; acc += dtReal;
    if (EMBED) {
      sim = window.parent.__or.sim; profile = PROFILES.find(p => p.drive === sim.ventDrive) || profile;
      const n = Math.min(40, Math.floor(acc / 0.02) * (window.parent.__or.speed || 1)); acc = acc % 0.02;
      for (let i = 0; i < n; i++) record();
    } else while (acc >= 0.02) { sim.step(0.02); record(); acc -= 0.02; scenTick(); }
    if (ts - lastRender > 50) { lastRender = ts; render(ts / 1000); }
    if (!EMBED) sounds(ts / 1000);
    requestAnimationFrame(frame);
  }
  if (EMBED) sim = window.parent.__or.sim; else startFree();
  window.__trainer = { get sim() { return sim; }, get scen() { return scen; }, get ck() { return ck; }, startScenario, FAULTS };
  requestAnimationFrame(frame);
})();
