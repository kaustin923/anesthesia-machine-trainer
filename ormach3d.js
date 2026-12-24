// Generic anesthesia workstation for the 3D room. Local axes: +z is the front, the breathing system is on the user's left (-x).
import * as THREE from 'three';

export function buildMachine(K) {
  const { mats, M, box, cyl, cylX, cylZ, sph, torus, lathe, tube, decal, text, caster, mesh, canvasTex, T, rep, V2, cloth } = K;
  const g = new THREE.Group();
  const gauge = (x, y, z, r, p, unit, rx = 0) => { const q = new THREE.Group(); q.position.set(x, y, z); q.rotation.x = rx; p.add(q); cylZ(r * 1.12, 0.018, mats.chrome, 0, 0, -0.006, q, 28);
    const t = canvasTex(128, 128, (c) => { c.fillStyle = '#f6f6f1'; c.beginPath(); c.arc(64, 64, 62, 0, 7); c.fill(); c.strokeStyle = '#222'; c.lineWidth = 3; for (let i = 0; i <= 10; i++) { const a = Math.PI * (0.8 + i * 0.14); c.beginPath(); c.moveTo(64 + Math.cos(a) * 46, 64 + Math.sin(a) * 46); c.lineTo(64 + Math.cos(a) * 57, 64 + Math.sin(a) * 57); c.stroke(); }
      c.fillStyle = '#222'; c.font = '700 15px Arial'; c.textAlign = 'center'; c.fillText(unit, 64, 98); c.strokeStyle = '#c22'; c.lineWidth = 4; c.beginPath(); c.moveTo(64, 64); c.lineTo(36, 40); c.stroke(); c.fillStyle = '#222'; c.beginPath(); c.arc(64, 64, 6, 0, 7); c.fill(); });
    mesh(new THREE.CircleGeometry(r, 28), new THREE.MeshStandardMaterial({ map: t, roughness: 0.3 }), 0, 0, 0.0035, q, { shadow: false }); return q; };

  // ---- trolley
  box(0.7, 0.07, 0.62, mats.shell2, 0, 0.145, 0, g, 0.02); for (const [x, z] of [[-0.3, -0.26], [0.3, -0.26], [-0.3, 0.26], [0.3, 0.26]]) caster(g, x, z, 0.05);
  cylX(0.013, 0.56, mats.chrome, 0, 0.115, 0.335, g, 14); box(0.05, 0.02, 0.07, mats.o2, -0.31, 0.2, 0.3, g, 0.006); box(0.05, 0.02, 0.07, mats.o2, 0.31, 0.2, 0.3, g, 0.006);
  // ---- drawer cabinet
  box(0.54, 0.5, 0.5, mats.shell, 0.07, 0.435, -0.02, g, 0.012);
  ['CIRCUITS · MASKS', 'IV · LINES', 'AIRWAY'].forEach((s, i) => { const y = 0.275 + i * 0.16; box(0.5, 0.146, 0.018, mats.white, 0.07, y, 0.238, g, 0.007); box(0.24, 0.026, 0.012, mats.dark, 0.07, y + 0.038, 0.246, g, 0.004); cylX(0.0055, 0.2, mats.chrome, 0.07, y + 0.03, 0.258, g, 10);
    decal(0.11, 0.02, text(s, { bg: '#fbfbf7' }), -0.1, y - 0.045, 0.2475, g); cyl(0.008, 0.008, 0.004, mats.chrome, 0.28, y + 0.04, 0.248, g, 12).rotation.x = Math.PI / 2; });
  // ---- work surface, pull-out tray, column, top shelf
  box(0.76, 0.026, 0.58, mats.steel, 0, 0.705, 0.02, g, 0.008); box(0.76, 0.012, 0.012, mats.steel, 0, 0.722, 0.304, g, 0.004); box(0.5, 0.012, 0.3, mats.shell2, 0.07, 0.682, 0.1, g, 0.004);
  box(0.58, 0.86, 0.18, mats.shell, 0.06, 1.15, -0.21, g, 0.022); box(0.76, 0.024, 0.42, mats.shell, 0.04, 1.585, -0.1, g, 0.01);
  for (const x of [-0.33, 0.41]) { cyl(0.011, 0.011, 0.86, mats.chrome, x, 1.15, 0.0, g, 12); box(0.03, 0.03, 0.05, mats.shell2, x, 0.74, -0.01, g, 0.006); box(0.03, 0.03, 0.05, mats.shell2, x, 1.56, -0.01, g, 0.006); }
  cylX(0.008, 0.76, mats.chrome, 0.04, 1.63, 0.1, g, 10); for (const x of [-0.33, 0.41]) cyl(0.008, 0.008, 0.04, mats.chrome, x, 1.61, 0.1, g, 8);
  // ---- control fascia: flow tubes, knobs, pipeline gauges
  box(0.52, 0.22, 0.022, mats.dark, 0.06, 0.905, -0.112, g, 0.008);
  decal(0.2, 0.15, (c, w, h) => { c.fillStyle = '#e9efe6'; c.fillRect(0, 0, w, h); c.strokeStyle = '#3a4046'; c.lineWidth = 1; c.fillStyle = '#3a4046'; c.font = '700 11px Arial'; for (let k = 0; k < 3; k++) for (let i = 0; i <= 10; i++) { const y = h - 10 - i * (h - 20) / 10, x = (k + 0.5) * w / 3; c.beginPath(); c.moveTo(x + 9, y); c.lineTo(x + (i % 5 ? 15 : 22), y); c.stroke(); if (i % 5 === 0) c.fillText(String(i), x + 24, y + 4); } }, -0.06, 0.93, -0.1, g, { emissive: 0.35 });
  [[mats.o2, -0.126, 0.33, 'O2'], [mats.n2o, -0.06, 0.12, 'N2O'], [mats.air, 0.006, 0.2, 'AIR']].forEach(([m, x, lvl, name]) => { cyl(0.0075, 0.0075, 0.15, mats.clear, x, 0.93, -0.094, g, 12); sph(0.0058, mats.chrome, x, 0.862 + lvl * 0.13, -0.094, g);
    const k = cylZ(0.021, 0.034, m, x, 0.822, -0.08, g, 14); cylZ(0.024, 0.006, mats.dark, x, 0.822, -0.098, g, 20); decal(0.03, 0.012, text(name, { bg: '#2b2f34', fg: '#fff' }), x, 0.85, -0.1005, g); });
  [['O2', 0.13], ['N2O', 0.2], ['AIR', 0.27]].forEach(([n, x]) => { gauge(x, 0.955, -0.098, 0.026, g, n); gauge(x, 0.875, -0.098, 0.02, g, 'CYL'); });
  // O2 flush, power switch
  cyl(0.026, 0.028, 0.012, mats.shell2, -0.22, 0.724, 0.26, g, 24); cyl(0.019, 0.019, 0.012, mats.o2, -0.22, 0.732, 0.26, g, 24); decal(0.05, 0.014, text('O2 +', { bg: '#d6dadd' }), -0.22, 0.7195, 0.3, g, { rx: -Math.PI / 2 });
  box(0.03, 0.02, 0.012, mats.o2, 0.3, 0.82, -0.1, g, 0.004);
  // ---- ventilator / machine display on a short arm
  const dsp = new THREE.Group(); dsp.position.set(-0.07, 1.335, -0.07); dsp.rotation.x = -0.13; g.add(dsp);
  box(0.06, 0.06, 0.07, mats.shell2, 0, -0.03, -0.05, dsp, 0.01); box(0.41, 0.3, 0.036, mats.black, 0, 0, 0, dsp, 0.012);
  const scr = decal(0.36, 0.225, (c, w, h) => { c.fillStyle = '#02060a'; c.fillRect(0, 0, w, h); }, 0, 0.022, 0.0186, dsp, { emissive: 1.25, px: 512, dyn: true });
  for (let i = 0; i < 5; i++) box(0.04, 0.016, 0.006, mats.shell2, -0.16 + i * 0.05, -0.118, 0.018, dsp, 0.003); cylZ(0.022, 0.02, mats.alu, 0.165, -0.115, 0.024, dsp, 24); box(0.02, 0.012, 0.006, mats.red, 0.105, -0.118, 0.018, dsp, 0.003);
  // ---- vaporizers on the back bar
  box(0.32, 0.03, 0.05, mats.alu, 0.27, 1.175, -0.1, g, 0.006);
  const vap = (x, colM, name, hex) => { box(0.118, 0.2, 0.135, mats.shell2, x, 1.075, -0.035, g, 0.02); cyl(0.052, 0.055, 0.03, mats.black, x, 1.19, -0.035, g, 40); cyl(0.044, 0.052, 0.024, mats.dark, x, 1.216, -0.035, g, 18);
    decal(0.085, 0.085, (c, w, h) => { c.fillStyle = '#17191c'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.font = '700 26px Arial'; c.textAlign = 'center'; ['0', '1', '2', '3', '4', '5', '6', '8'].forEach((s, i) => { const a = -Math.PI / 2 + i * 0.7; c.fillText(s, w / 2 + Math.cos(a) * w * 0.36, h / 2 + Math.sin(a) * h * 0.36 + 9); }); }, x, 1.2285, -0.035, g, { rx: -Math.PI / 2 });
    box(0.1, 0.034, 0.004, colM, x, 1.125, 0.0335, g, 0.001); decal(0.096, 0.03, text(name, { bg: hex, fg: '#15171a' }), x, 1.125, 0.0362, g); box(0.034, 0.06, 0.03, mats.black, x - 0.028, 1.03, 0.035, g, 0.005); cylZ(0.012, 0.02, colM, x - 0.028, 1.045, 0.058, g, 14);
    box(0.014, 0.05, 0.008, mats.fluid, x + 0.03, 1.03, 0.034, g, 0.002); box(0.02, 0.058, 0.004, mats.dark, x + 0.03, 1.03, 0.0325, g, 0.002); };
  vap(0.2, mats.sevo, 'SEVOFLURANE', '#f0cc1e'); vap(0.335, mats.iso, 'ISOFLURANE', '#9d75d6');
  // ---- patient monitor with a module rack on the top shelf
  const pm = new THREE.Group(); pm.position.set(0.1, 1.6, -0.1); pm.rotation.x = -0.08; g.add(pm);
  cyl(0.022, 0.03, 0.07, mats.dark, 0, 0.035, 0, pm, 16); box(0.16, 0.012, 0.14, mats.dark, 0, 0.006, 0, pm, 0.004); box(0.47, 0.32, 0.055, mats.black, 0, 0.225, 0, pm, 0.014);
  const monScr = decal(0.416, 0.26, (c, w, h) => { c.fillStyle = '#02060a'; c.fillRect(0, 0, w, h); }, 0, 0.232, 0.0282, pm, { emissive: 1.25, px: 512, dyn: true });
  box(0.09, 0.3, 0.14, mats.shell, -0.285, 0.215, -0.02, pm, 0.01); [[0x2fa35a, 'ECG'], [0x2a7fd0, 'SpO2'], [0x8b949c, 'NIBP'], [0xe0b21c, 'CO2'], [0xc23028, 'P1']].forEach(([c, n], i) => { cylZ(0.011, 0.012, M(c, { roughness: 0.4 }), -0.3, 0.32 - i * 0.052, 0.053, pm, 14); decal(0.032, 0.012, text(n, { bg: '#dcdfdb' }), -0.268, 0.32 - i * 0.052, 0.0512, pm); });
  box(0.012, 0.012, 0.004, K.glow(0x35e06a, 2), 0.2, 0.082, 0.029, pm, 0.001);
  // ---- breathing system (left side)
  const bs = new THREE.Group(); bs.position.set(-0.44, 0, 0.06); g.add(bs);
  box(0.26, 0.085, 0.38, mats.shell2, 0, 0.79, 0, bs, 0.022); box(0.1, 0.06, 0.2, mats.shell2, 0.16, 0.78, -0.06, bs, 0.015);
  cyl(0.082, 0.082, 0.02, mats.dark, 0, 0.74, 0.07, bs, 32); cyl(0.078, 0.078, 0.2, mats.clear, 0, 0.635, 0.07, bs, 32); cyl(0.08, 0.07, 0.03, mats.dark, 0, 0.525, 0.07, bs, 32); box(0.02, 0.05, 0.02, mats.shell, 0, 0.72, 0.155, bs, 0.005);
  const limeM = mats.lime.clone(); const absorb = cyl(0.071, 0.071, 0.17, limeM, 0, 0.632, 0.07, bs, 28, { dyn: true });
  cyl(0.092, 0.092, 0.022, mats.dark, 0, 0.845, -0.1, bs, 36); cyl(0.083, 0.083, 0.27, mats.glass, 0, 0.99, -0.1, bs, 36); cyl(0.088, 0.088, 0.018, mats.shell, 0, 1.132, -0.1, bs, 36);
  decal(0.05, 0.2, (c, w, h) => { c.clearRect(0, 0, w, h); c.fillStyle = '#20262b'; c.font = '700 22px Arial'; for (let i = 0; i <= 7; i++) { const y = h - 14 - i * (h - 28) / 7; c.fillRect(0, y, i % 2 ? 14 : 24, 3); if (i % 2 === 0) c.fillText(String(i * 200), 28, y + 8); } }, 0.0, 0.985, -0.0165, bs, { alpha: true });
  const bellowsM = M(0x23262b, { roughness: 0.6, normalMap: rep(T.pleatNormal, 1, 5), normalScale: V2(2.2) }); const bellows = cyl(0.068, 0.068, 0.2, bellowsM, 0, 0.955, -0.1, bs, 28, { dyn: true }); const bTop = cyl(0.07, 0.07, 0.012, mats.shell2, 0, 1.06, -0.1, bs, 28, { dyn: true });
  const ports = [];
  for (const [x, name] of [[-0.075, 'INSP'], [0.075, 'EXP']]) { cyl(0.031, 0.031, 0.014, mats.dark, x, 0.84, 0.11, bs, 24); const d = sph(0.028, mats.clear, x, 0.846, 0.11, bs); d.scale.y = 0.62; cyl(0.017, 0.017, 0.002, mats.white, x, 0.849, 0.11, bs, 18);
    cylZ(0.0125, 0.05, mats.white, x, 0.785, 0.21, bs, 18); cylZ(0.016, 0.012, mats.shell2, x, 0.785, 0.19, bs, 18); decal(0.04, 0.012, text(name, { bg: '#8f979d', fg: '#111' }), x, 0.812, 0.1905, bs); ports.push(new THREE.Vector3(x, 0.785, 0.235)); }
  cyl(0.033, 0.035, 0.016, mats.shell, 0, 0.84, 0.01, bs, 28); const apl = cyl(0.027, 0.03, 0.04, mats.black, 0, 0.868, 0.01, bs, 14); box(0.004, 0.002, 0.024, mats.white, 0, 0.889, 0.02, bs, 0.0005);
  decal(0.09, 0.09, (c, w, h) => { c.clearRect(0, 0, w, h); c.fillStyle = '#111'; c.font = '700 24px Arial'; c.textAlign = 'center'; ['SP', '10', '20', '30', '50', '70'].forEach((s, i) => { const a = Math.PI * 0.75 + i * 0.62; c.fillText(s, w / 2 + Math.cos(a) * w * 0.4, h / 2 + Math.sin(a) * h * 0.4 + 8); }); }, 0, 0.8335, 0.01, bs, { rx: -Math.PI / 2, alpha: true });
  box(0.05, 0.014, 0.02, mats.dark, 0.1, 0.84, 0.0, bs, 0.004); cyl(0.006, 0.006, 0.035, mats.chrome, 0.1, 0.86, 0.0, bs, 8).rotation.z = 0.5; decal(0.06, 0.012, text('BAG  ·  VENT', { bg: '#8f979d', fg: '#111' }), 0.1, 0.8335, 0.03, bs, { rx: -Math.PI / 2 });
  cyl(0.008, 0.008, 0.09, mats.chrome, 0.1, 0.875, -0.12, bs, 10); gauge(0.1, 0.945, -0.115, 0.036, bs, 'cmH2O', -0.25);
  tube([[-0.11, 0.8, 0.1], [-0.19, 0.84, 0.14], [-0.235, 0.82, 0.18], [-0.24, 0.72, 0.2]], 0.009, mats.chrome, bs); cyl(0.014, 0.014, 0.03, mats.shell2, -0.24, 0.705, 0.2, bs, 14);
  const bagM = M(0x2f8f5f, { roughness: 0.5 }); const rbag = lathe([[0.001, -0.15], [0.045, -0.135], [0.082, -0.075], [0.094, 0], [0.084, 0.07], [0.05, 0.125], [0.022, 0.155], [0.015, 0.19]], bagM, -0.24, 0.5, 0.2, bs, 28, { dyn: true });
  box(0.05, 0.075, 0.05, mats.vinylClear, -0.1, 0.71, 0.2, bs, 0.01); cyl(0.012, 0.012, 0.02, mats.shell, -0.1, 0.755, 0.2, bs, 12);
  // ---- right side: rail, suction, auxiliary O2, self-inflating bag
  cyl(0.055, 0.047, 0.19, mats.clear, 0.47, 1.0, 0.08, g, 28); cyl(0.058, 0.058, 0.016, mats.white, 0.47, 1.1, 0.08, g, 28); cyl(0.05, 0.045, 0.04, mats.fluid, 0.47, 0.93, 0.08, g, 24); box(0.03, 0.05, 0.06, mats.shell2, 0.42, 1.0, 0.04, g, 0.006);
  decal(0.03, 0.12, (c, w, h) => { c.clearRect(0, 0, w, h); c.fillStyle = '#1e5aa8'; c.font = '700 20px Arial'; for (let i = 0; i < 6; i++) { c.fillRect(0, h - 10 - i * (h - 20) / 5, 16, 3); c.fillText(String(i * 300), 20, h - 3 - i * (h - 20) / 5); } }, 0.47, 1.0, 0.136, g, { alpha: true });
  box(0.075, 0.1, 0.05, mats.shell, 0.45, 1.3, 0.05, g, 0.01); gauge(0.45, 1.315, 0.078, 0.028, g, 'mmHg'); cylZ(0.016, 0.02, mats.dark, 0.45, 1.262, 0.082, g, 14);
  tube([[0.47, 1.11, 0.08], [0.5, 1.2, 0.1], [0.47, 1.26, 0.07]], 0.005, mats.vinylClear, g); tube([[0.455, 1.11, 0.1], [0.5, 0.95, 0.2], [0.44, 0.78, 0.24], [0.36, 0.735, 0.2]], 0.005, mats.vinylClear, g);
  cyl(0.011, 0.011, 0.11, mats.clear, 0.45, 1.48, 0.05, g, 14); box(0.04, 0.03, 0.04, mats.o2, 0.45, 1.415, 0.05, g, 0.006); cyl(0.004, 0.008, 0.03, mats.o2, 0.45, 1.39, 0.05, g, 10); sph(0.005, mats.chrome, 0.45, 1.46, 0.05, g);
  const amb = new THREE.Group(); amb.position.set(0.47, 0.5, -0.12); g.add(amb); const ab = sph(0.062, K.clearM(0x8fc7e8, 0.6, { roughness: 0.35 }), 0, 0, 0, amb); ab.scale.set(0.9, 1.5, 0.9); cyl(0.014, 0.014, 0.05, mats.white, 0, 0.11, 0, amb, 12); cyl(0.02, 0.012, 0.03, mats.white, 0, -0.105, 0, amb, 12);
  const am = sph(0.045, mats.clear, 0, 0.17, 0.0, amb); am.scale.set(1, 0.7, 1.2); torus(0.04, 0.01, mats.cushion, 0, 0.185, 0, amb).rotation.x = Math.PI / 2; cyl(0.004, 0.004, 0.12, mats.chrome, 0, 0.21, -0.06, amb, 6).rotation.x = 0.8;
  // ---- rear: reserve cylinders in yokes
  const cylr = (x, m, lab) => { cyl(0.052, 0.052, 0.56, m, x, 0.5, -0.36, g, 28); const s = sph(0.052, m, x, 0.78, -0.36, g); s.scale.y = 0.8; cyl(0.018, 0.022, 0.06, mats.chrome, x, 0.84, -0.36, g, 14); box(0.07, 0.07, 0.05, mats.alu, x, 0.9, -0.35, g, 0.008); cylX(0.006, 0.09, mats.chrome, x, 0.9, -0.39, g, 8);
    decal(0.07, 0.1, text(lab, { bg: '#f4f4f0' }), x, 0.5, -0.4125, g, { ry: Math.PI }); };
  cylr(0.2, mats.o2, 'OXYGEN\nUSP'); cylr(-0.02, mats.n2o, 'NITROUS\nOXIDE');
  // ---- loose items on the shelf and work surface
  box(0.23, 0.075, 0.12, mats.white, -0.2, 1.636, -0.2, g, 0.006); decal(0.2, 0.06, text('EXAM GLOVES\nNITRILE  ·  M', { bg: '#5a4ea0', fg: '#fff' }), -0.2, 1.636, -0.1395, g);
  cyl(0.024, 0.026, 0.1, mats.vinylClear, 0.4, 1.648, 0.02, g, 16); cyl(0.01, 0.01, 0.035, mats.white, 0.4, 1.715, 0.02, g, 10); box(0.03, 0.008, 0.012, mats.white, 0.4, 1.735, 0.03, g, 0.003);
  torus(0.028, 0.011, M(0xf3efe2, { roughness: 0.8 }), 0.3, 0.73, 0.2, g).rotation.x = Math.PI / 2;

  const local = v => v.clone().add(bs.position);
  function update(st) {
    const s = 0.55 + 0.45 * st.bag; rbag.scale.set(s, 1, s * (0.7 + 0.3 * st.bag));
    const k = 0.14 + 0.86 * st.bellows; bellows.scale.y = k; bellows.position.y = 0.856 + 0.1 * k; bTop.position.y = 0.862 + 0.2 * k;
    limeM.color.setHex(st.absorbent < 0.5 ? 0x8f6fc7 : 0xf1eee4);
  }
  return { group: g, update, scr: scr.userData.tex, monScr: monScr.userData.tex, ports: ports.map(local), sample: new THREE.Vector3(-0.54, 0.75, 0.26), rear: [new THREE.Vector3(0.3, 1.1, -0.31), new THREE.Vector3(0.22, 1.1, -0.31), new THREE.Vector3(0.14, 1.1, -0.31), new THREE.Vector3(0.0, 1.0, -0.31)], monitorIn: new THREE.Vector3(-0.2, 1.85, -0.04) };
}
