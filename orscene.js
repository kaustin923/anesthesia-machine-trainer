// Room shell, operating table, carts, lights, surgical-side furniture and staff.
import * as THREE from 'three';

export function buildShell(K, scene, { W, D, H }) {
  const { mats, M, mesh, box, cyl, cylZ, decal, text, glow, T, rep, V2, canvasTex } = K; const g = new THREE.Group(); scene.add(g);
  const floorM = M(0xffffff, { map: rep(T.floorMap, W / 1.3, D / 1.3), roughnessMap: rep(T.floorRough, W / 3.1, D / 3.1), roughness: 1, normalMap: rep(T.floorNormal, W / 1.3, D / 1.3), normalScale: V2(0.12), envMapIntensity: 1.25 });
  const floor = mesh(new THREE.PlaneGeometry(W, D), floorM, 0, 0, 0, g, { shadow: false }); floor.rotation.x = -Math.PI / 2;
  const ceilM = M(0xffffff, { map: rep(T.tileMap, W / 0.6, D / 0.6), normalMap: rep(T.tileNormal, W / 0.6, D / 0.6), normalScale: V2(0.5), roughness: 0.95 });
  const ceil = mesh(new THREE.PlaneGeometry(W, D), ceilM, 0, H, 0, g, { shadow: false }); ceil.rotation.x = Math.PI / 2;
  const lightM = glow(0xf3f7ff, 5.5), frameM = mats.alu;
  const troffer = (x, z, w = 1.2, d = 0.6) => { box(w + 0.04, 0.02, d + 0.04, frameM, x, H - 0.008, z, g, 0.004, { shadow: false }); const p = mesh(new THREE.PlaneGeometry(w, d), lightM, x, H - 0.0195, z, g, { shadow: false }); p.rotation.x = Math.PI / 2; };
  [[-3.1, -2.6], [0, -3.0], [3.1, -2.6], [-3.1, 2.6], [0, 3.0], [3.1, 2.6], [-3.5, 0], [3.5, 0]].forEach(([x, z]) => troffer(x, z));
  troffer(0, -1.42, 2.4, 0.3); troffer(0, 1.42, 2.4, 0.3); troffer(-1.72, 0, 0.3, 2.4); troffer(1.72, 0, 0.3, 2.4);
  const perf = mesh(new THREE.PlaneGeometry(3.0, 2.4), M(0xffffff, { map: rep(T.perfMap, 60, 48), normalMap: rep(T.perfNormal, 60, 48), roughness: 0.5, metalness: 0.4 }), 0, H - 0.012, 0, g, { shadow: false }); perf.rotation.x = Math.PI / 2;
  for (let i = -2; i <= 2; i++) { box(0.012, 0.014, 2.4, frameM, i * 0.6, H - 0.012, 0, g, 0.002, { shadow: false }); if (Math.abs(i) < 2) box(3.0, 0.014, 0.012, frameM, 0, H - 0.012, i * 0.6 + 0.0, g, 0.002, { shadow: false }); }
  const wall = (w, x, z, ry) => { const q = new THREE.Group(); q.position.set(x, 0, z); q.rotation.y = ry; g.add(q);
    mesh(new THREE.PlaneGeometry(w, H), mats.wall, 0, H / 2, 0, q, { shadow: false }); box(w, 0.11, 0.014, M(0x71878a, { roughness: 0.35 }), 0, 0.055, 0.006, q, 0.005, { shadow: false }); box(w, 0.14, 0.02, mats.steel, 0, 0.92, 0.01, q, 0.006, { shadow: false });
    for (let sx = -w / 2 + 1.2; sx < w / 2 - 0.1; sx += 1.2) box(0.005, H, 0.004, M(0xaab3b3, { roughness: 0.5 }), sx, H / 2, 0.001, q, 0, { shadow: false });
    return q; };
  const far = wall(W, 0, D / 2, Math.PI), right = wall(D, W / 2, 0, -Math.PI / 2), left = wall(D, -W / 2, 0, Math.PI / 2), near = wall(W, 0, -D / 2, 0);
  const outlet = (q, x, y, red) => { box(0.075, 0.115, 0.008, mats.white, x, y, 0.005, q, 0.003, { shadow: false }); box(0.034, 0.07, 0.004, red ? mats.red : mats.cream, x, y, 0.0105, q, 0.002, { shadow: false }); };

  // ---- far wall: supply cabinets, image displays, clock and case timer
  const cabinet = (q, x, w = 1.0, h = 2.1, d = 0.42) => { const c = new THREE.Group(); c.position.set(x, 0, 0); q.add(c);
    box(w, h, 0.02, mats.steel, 0, h / 2 + 0.1, 0.012, c, 0.003); for (const s of [1, -1]) box(0.02, h, d, mats.steel, s * (w / 2 - 0.01), h / 2 + 0.1, d / 2, c, 0.003); box(w, 0.02, d, mats.steel, 0, h + 0.09, d / 2, c, 0.003); box(w, 0.1, d - 0.03, mats.steel, 0, 0.05, d / 2, c, 0.003);
    const cols = [0x2f73b4, 0xf1f1ec, 0x3a9a6a, 0xd9dcd6, 0xe0a23a, 0x8a5fc0, 0xf1f1ec, 0x2a7fa6, 0xc8ccd0];
    for (let r = 0; r < 5; r++) { const y = 0.12 + r * (h / 5); box(w - 0.04, 0.014, d - 0.04, mats.steel, 0, y, d / 2, c, 0.002); let cx = -w / 2 + 0.05, k = r * 3 + Math.round(x * 7);
      while (cx < w / 2 - 0.12) { const bw = 0.09 + ((k * 37) % 9) * 0.014, bh = 0.1 + ((k * 53) % 7) * 0.03, col = cols[Math.abs(k) % cols.length]; if ((k * 7) % 11 !== 0) box(bw, bh, 0.22, M(col, { roughness: 0.6 }), cx + bw / 2, y + 0.008 + bh / 2, d / 2 - 0.02, c, 0.004); cx += bw + 0.012; k++; } }
    for (const s of [1, -1]) { box(w / 2 - 0.012, h - 0.04, 0.008, mats.glass, s * w / 4, h / 2 + 0.1, d + 0.004, c, 0.002); box(0.014, h - 0.02, 0.014, mats.steel, s * 0.008, h / 2 + 0.1, d + 0.006, c, 0.002); cyl(0.006, 0.006, 0.22, mats.chrome, s * 0.045, 1.15, d + 0.022, c, 8); } };
  cabinet(far, 3.85); cabinet(far, 2.83); cabinet(far, 1.81);
  const ct = (c, w, h, seed) => { c.fillStyle = '#05080b'; c.fillRect(0, 0, w, h); for (let k = 0; k < 2; k++) { const cx = w * (0.28 + k * 0.44), cy = h * 0.52, gr = c.createRadialGradient(cx, cy, 4, cx, cy, h * 0.4); gr.addColorStop(0, '#59626a'); gr.addColorStop(0.55, '#8d979f'); gr.addColorStop(0.8, '#c9d2d8'); gr.addColorStop(0.86, '#2a3036'); gr.addColorStop(1, '#05080b'); c.fillStyle = gr; c.beginPath(); c.ellipse(cx, cy, h * 0.4, h * 0.33, 0, 0, 7); c.fill();
      c.fillStyle = '#e8eef2'; c.beginPath(); c.ellipse(cx, cy + h * 0.2, h * 0.05, h * 0.045, 0, 0, 7); c.fill(); c.fillStyle = '#394148'; c.beginPath(); c.ellipse(cx - h * 0.14 + seed * 6, cy - h * 0.04, h * 0.12, h * 0.1, 0.3, 0, 7); c.fill(); c.fillStyle = '#4c555d'; c.beginPath(); c.ellipse(cx + h * 0.16, cy, h * 0.07, h * 0.1, -0.4, 0, 7); c.fill(); }
    c.fillStyle = '#9fb0ba'; c.font = '13px Arial'; c.fillText('ABD/PELVIS  AX  5.0 mm', 10, 18); c.fillText('IM ' + (41 + seed) + ' / 96', 10, h - 10); };
  [-0.33, 0.33].forEach((dx, i) => { box(0.62, 0.38, 0.035, mats.black, 0.2 + dx, 1.78, 0.04, far, 0.01); decal(0.58, 0.34, (c, w, h) => ct(c, w, h, i * 3), 0.2 + dx, 1.78, 0.0585, far, { emissive: 0.85, px: 512 }); });
  box(0.1, 0.08, 0.05, mats.dark, 0.2, 1.78, 0.02, far, 0.01);
  const clockT = canvasTex(256, 256, c => { c.fillStyle = '#fbfbf8'; c.beginPath(); c.arc(128, 128, 122, 0, 7); c.fill(); c.strokeStyle = '#1c1f22'; c.lineWidth = 5; for (let i = 0; i < 60; i++) { const a = i * Math.PI / 30, r0 = i % 5 ? 108 : 96; c.lineWidth = i % 5 ? 2 : 6; c.beginPath(); c.moveTo(128 + Math.cos(a) * r0, 128 + Math.sin(a) * r0); c.lineTo(128 + Math.cos(a) * 116, 128 + Math.sin(a) * 116); c.stroke(); }
    c.lineWidth = 8; c.beginPath(); c.moveTo(128, 128); c.lineTo(128 - 40, 128 - 46); c.stroke(); c.lineWidth = 5; c.beginPath(); c.moveTo(128, 128); c.lineTo(128 + 62, 128 - 66); c.stroke(); c.strokeStyle = '#c22'; c.lineWidth = 2; c.beginPath(); c.moveTo(128, 128); c.lineTo(128 + 10, 128 + 96); c.stroke(); });
  cylZ(0.2, 0.03, mats.black, -1.15, 2.5, 0.016, far, 40); mesh(new THREE.CircleGeometry(0.185, 48), new THREE.MeshStandardMaterial({ map: clockT, roughness: 0.4 }), -1.15, 2.5, 0.032, far, { shadow: false });
  box(0.5, 0.16, 0.04, mats.black, -1.75, 2.5, 0.02, far, 0.008); decal(0.46, 0.12, (c, w, h) => { c.fillStyle = '#120404'; c.fillRect(0, 0, w, h); c.fillStyle = '#ff3b2a'; c.font = '700 ' + h * 0.78 + 'px "Courier New", monospace'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('00:12:47', w / 2, h / 2 + 2); }, -1.75, 2.5, 0.041, far, { emissive: 1.6 });
  box(0.9, 1.2, 0.02, mats.alu, -3.2, 1.65, 0.01, far, 0.004); decal(0.86, 1.16, (c, w, h) => { c.fillStyle = '#f8f9f7'; c.fillRect(0, 0, w, h); c.fillStyle = '#1f4f8f'; c.font = '700 22px Arial'; c.fillText('OR 4', 12, 28); c.strokeStyle = '#9aa5ad'; c.lineWidth = 1.5; for (let i = 1; i < 9; i++) { c.beginPath(); c.moveTo(8, 34 + i * 34); c.lineTo(w - 8, 34 + i * 34); c.stroke(); } c.beginPath(); c.moveTo(w * 0.45, 40); c.lineTo(w * 0.45, h - 10); c.stroke();
    c.font = '15px Arial'; c.fillStyle = '#26303a'; ['Procedure', 'Surgeon', 'Anesthesia', 'Circulator', 'Scrub', 'Sponges', 'Sharps', 'Instruments'].forEach((s, i) => c.fillText(s, 12, 58 + i * 34)); c.fillStyle = '#1d5fb0'; c.font = 'italic 16px Arial'; ['Lap chole', '', '', '', '', '10', '4', '42'].forEach((s, i) => c.fillText(s, w * 0.45 + 10, 58 + i * 34)); }, -3.2, 1.65, 0.0215, far, { px: 256 });
  [[-0.7, 0.45, 1], [-0.55, 0.45, 0], [1.2, 1.25, 1], [-2.3, 0.45, 0]].forEach(([x, y, r]) => outlet(far, x, y, r));
  // ---- right wall: double doors, window to the scrub room, hand-gel dispenser
  { const dx = -1.3; box(1.86, 2.2, 0.05, mats.steel, dx, 1.1, 0.012, right, 0.008); for (const s of [1, -1]) { const lx = dx + s * 0.445; box(0.87, 2.12, 0.045, mats.door, lx, 1.07, 0.03, right, 0.008); box(0.24, 0.62, 0.05, mats.darkGlass, lx - s * 0.08, 1.52, 0.031, right, 0.006); box(0.27, 0.65, 0.008, mats.steel, lx - s * 0.08, 1.52, 0.052, right, 0.004); box(0.24, 0.62, 0.012, mats.darkGlass, lx - s * 0.08, 1.52, 0.053, right, 0.003);
      box(0.87, 0.3, 0.004, mats.steel, lx, 0.17, 0.055, right, 0.002); box(0.1, 0.36, 0.004, mats.steel, lx - s * 0.36, 1.1, 0.055, right, 0.002); cyl(0.009, 0.009, 0.3, mats.chrome, lx - s * 0.36, 1.1, 0.085, right, 10); }
    box(0.12, 0.12, 0.02, mats.steel, dx + 1.15, 1.1, 0.012, right, 0.004); decal(0.09, 0.09, text('PUSH\nTO OPEN', { bg: '#2a62b0', fg: '#fff' }), dx + 1.15, 1.1, 0.0225, right);
    decal(0.5, 0.12, text('OPERATING ROOM 4', { bg: '#1f2a33', fg: '#f2f4f5' }), dx, 2.36, 0.012, right); }
  box(1.7, 0.95, 0.04, mats.steel, 1.9, 1.55, 0.014, right, 0.006); box(1.6, 0.85, 0.02, mats.darkGlass, 1.9, 1.55, 0.03, right, 0.004); box(0.012, 0.85, 0.025, mats.steel, 1.9, 1.55, 0.032, right, 0.002);
  box(0.11, 0.24, 0.09, mats.white, 0.35, 1.25, 0.05, right, 0.02); box(0.07, 0.03, 0.05, mats.shell2, 0.35, 1.12, 0.07, right, 0.008); outlet(right, 0.7, 0.45, 1); outlet(right, 3.1, 0.45, 0);
  // ---- left wall: warming cabinet, medical gas and alarm panels;  near wall: second door
  box(0.75, 1.8, 0.6, mats.steel, 2.6, 0.95, 0.31, left, 0.01); box(0.62, 0.74, 0.012, mats.glass, 2.6, 1.38, 0.618, left, 0.004); box(0.62, 0.74, 0.012, mats.glass, 2.6, 0.55, 0.618, left, 0.004); for (const y of [0.55, 1.38]) { cyl(0.008, 0.008, 0.3, mats.chrome, 2.86, y, 0.64, left, 10); for (let i = 0; i < 4; i++) box(0.5, 0.06, 0.4, mats.blanket, 2.6, y - 0.28 + i * 0.075, 0.33, left, 0.02); }
  decal(0.18, 0.05, (c, w, h) => { c.fillStyle = '#111'; c.fillRect(0, 0, w, h); c.fillStyle = '#ffa23a'; c.font = '700 ' + h * 0.7 + 'px monospace'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('54 °C', w / 2, h / 2); }, 2.6, 1.8, 0.612, left, { emissive: 1.2 });
  box(0.5, 0.3, 0.05, mats.shell, -0.4, 1.6, 0.026, left, 0.008); decal(0.46, 0.26, (c, w, h) => { c.fillStyle = '#e8ebe7'; c.fillRect(0, 0, w, h); c.font = '700 15px Arial'; [['OXYGEN', '#1f9a4c'], ['MED AIR', '#c9a50f'], ['N2O', '#2360c8'], ['VACUUM', '#70777d']].forEach(([s, col], i) => { const x = 8 + i * (w - 16) / 4; c.fillStyle = col; c.fillRect(x, 10, (w - 16) / 4 - 6, 24); c.fillStyle = '#fff'; c.fillText(s, x + 4, 28); c.fillStyle = '#0c1a10'; c.fillRect(x, 44, (w - 16) / 4 - 6, 40); c.fillStyle = '#45e07a'; c.font = '700 26px monospace'; c.fillText(['52', '54', '51', '19'][i], x + 8, 74); c.font = '700 15px Arial'; c.fillStyle = '#2bd05f'; c.beginPath(); c.arc(x + 18, 104, 7, 0, 7); c.fill(); }); c.fillStyle = '#333'; c.fillText('MEDICAL GAS AREA ALARM', 8, h - 10); }, -0.4, 1.6, 0.052, left, { px: 320 });
  outlet(left, 0.6, 0.45, 1); outlet(left, -1.6, 0.45, 0);
  box(1.0, 2.15, 0.05, mats.steel, 2.9, 1.08, 0.012, near, 0.008); box(0.92, 2.08, 0.045, mats.door, 2.9, 1.06, 0.03, near, 0.008); box(0.24, 0.62, 0.05, mats.darkGlass, 3.1, 1.52, 0.032, near, 0.006);
  K.bake(g); return { group: g, far, right, left, near };
}

export function buildTable(K, P) {
  const { mats, box, cyl, cylX, tube, decal, text } = K; const g = new THREE.Group();
  box(1.02, 0.1, 0.54, mats.shell2, 0.05, 0.075, 0, g, 0.04); box(0.92, 0.02, 0.46, mats.steel, 0.05, 0.132, 0, g, 0.01); box(0.32, 0.46, 0.3, mats.shell, 0.05, 0.37, 0, g, 0.05); box(0.26, 0.2, 0.24, mats.steel, 0.05, 0.68, 0, g, 0.03); box(0.4, 0.05, 0.36, mats.shell2, 0.05, P - 0.14, 0, g, 0.02);
  for (const s of [1, -1]) { box(0.08, 0.02, 0.05, mats.o2, 0.5, 0.13, s * 0.24, g, 0.006); }
  const sect = [[-1.005, 0.31, 0.27], [-0.5, 0.66, 0.52], [0.07, 0.44, 0.52], [0.605, 0.59, 0.52]];
  sect.forEach(([cx, len, w], i) => { box(len - 0.01, 0.04, w - 0.02, mats.steel, cx, P - 0.092, 0, g, 0.01); box(len, 0.075, w, mats.pad, cx, P - 0.0375, 0, g, 0.028);
    if (i) for (const s of [1, -1]) { box(len - 0.08, 0.028, 0.009, mats.steel, cx, P - 0.1, s * (w / 2 + 0.022), g, 0.003); for (const e of [-1, 1]) box(0.018, 0.018, 0.024, mats.steel, cx + e * (len / 2 - 0.09), P - 0.1, s * (w / 2 + 0.01), g, 0.003); } });
  box(0.1, 0.03, 0.1, mats.steel, -0.85, P - 0.09, 0, g, 0.01);
  for (const s of [1, -1]) { box(0.15, 0.045, 0.68, mats.pad, -0.7, P - 0.0275, s * 0.63, g, 0.02); box(0.13, 0.012, 0.66, mats.steel, -0.7, P - 0.056, s * 0.63, g, 0.004); box(0.07, 0.06, 0.05, mats.steel, -0.7, P - 0.095, s * 0.3, g, 0.008); cyl(0.012, 0.012, 0.03, mats.black, -0.7, P - 0.135, s * 0.3, g, 12);
    box(0.045, 0.003, 0.17, mats.navy, -0.7, P + 0.068, s * 0.62, g, 0.001).visible = false; }
  box(0.06, 0.15, 0.028, mats.dark, 0.42, P - 0.24, -0.31, g, 0.008); decal(0.045, 0.11, (c, w, h) => { c.fillStyle = '#2b2f34'; c.fillRect(0, 0, w, h); c.fillStyle = '#d7dde2'; for (let i = 0; i < 8; i++) { c.beginPath(); c.arc(w * (0.3 + (i % 2) * 0.4), h * (0.14 + (i >> 1) * 0.22), w * 0.13, 0, 7); c.fill(); } }, 0.42, P - 0.24, -0.325, g, { ry: Math.PI });
  tube([[0.42, P - 0.17, -0.31], [0.4, P - 0.12, -0.3], [0.3, P - 0.13, -0.27], [0.2, P - 0.11, -0.2]], 0.004, mats.black, g);
  return g;
}

export function buildIV(K, site) {
  const { mats, M, box, cyl, cylX, sph, tube, decal, text, lathe, mesh, caster, clearM } = K; const g = new THREE.Group(); const x = -0.25, z = 1.12;
  for (let i = 0; i < 5; i++) { const a = i * Math.PI * 2 / 5, l = box(0.3, 0.03, 0.04, mats.alu, x + Math.cos(a) * 0.15, 0.1, z + Math.sin(a) * 0.15, g, 0.01); l.rotation.y = -a; caster(g, x + Math.cos(a) * 0.29, z + Math.sin(a) * 0.29, 0.03); }
  cyl(0.03, 0.04, 0.06, mats.alu, x, 0.12, z, g, 16); cyl(0.013, 0.013, 1.1, mats.chrome, x, 0.68, z, g, 14); cyl(0.009, 0.009, 0.95, mats.chrome, x, 1.6, z, g, 12); cyl(0.018, 0.018, 0.05, mats.black, x, 1.23, z, g, 12);
  for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) tube([[x, 2.07, z], [x + Math.cos(a) * 0.09, 2.1, z + Math.sin(a) * 0.09], [x + Math.cos(a) * 0.12, 2.06, z + Math.sin(a) * 0.12], [x + Math.cos(a) * 0.1, 2.03, z + Math.sin(a) * 0.1]], 0.004, mats.chrome, g, { radial: 6 });
  const bag = (bx, bz, lab, lvl) => { const q = new THREE.Group(); q.position.set(bx, 1.86, bz); g.add(q); const b = box(0.13, 0.24, 0.045, mats.vinylClear, 0, 0, 0, q, 0.02); box(0.118, 0.24 * lvl, 0.034, mats.fluid, 0, -0.12 + 0.12 * lvl, 0, q, 0.014); box(0.05, 0.04, 0.004, mats.vinylClear, 0, 0.135, 0, q, 0.001);
    decal(0.09, 0.1, (c, w, h) => { c.clearRect(0, 0, w, h); c.fillStyle = '#1b3f8a'; c.font = '700 28px Arial'; c.textAlign = 'center'; lab.split('\n').forEach((s, i) => c.fillText(s, w / 2, 40 + i * 34)); c.font = '18px Arial'; for (let i = 1; i < 10; i++) c.fillRect(w - 30, 20 + i * 24, 14, 2); }, 0, 0.0, 0.0235, q, { alpha: true });
    cyl(0.006, 0.006, 0.04, mats.white, -0.02, -0.14, 0, q, 8); cyl(0.006, 0.006, 0.03, M(0x3a78d0), 0.025, -0.135, 0, q, 8); cyl(0.011, 0.011, 0.055, mats.clear, -0.02, -0.19, 0, q, 12); cyl(0.0095, 0.0095, 0.02, mats.fluid, -0.02, -0.205, 0, q, 12); return new THREE.Vector3(bx - 0.02, 1.64, bz); };
  const d1 = bag(x + 0.115, z + 0.03, 'LACTATED\nRINGER\'S\n1000 mL', 0.8); bag(x - 0.115, z - 0.02, '0.9% NaCl\n500 mL', 0.95);
  const pump = new THREE.Group(); pump.position.set(x, 1.32, z - 0.07); pump.rotation.y = Math.PI; g.add(pump); box(0.17, 0.22, 0.11, mats.shell, 0, 0, 0, pump, 0.014); box(0.05, 0.06, 0.05, mats.shell2, 0, 0, -0.07, pump, 0.01);
  decal(0.1, 0.06, (c, w, h) => { c.fillStyle = '#0a1a12'; c.fillRect(0, 0, w, h); c.fillStyle = '#6ff09a'; c.font = '700 44px monospace'; c.fillText('125', 14, 60); c.font = '22px Arial'; c.fillText('mL/h', 130, 60); c.fillText('VTBI 850', 14, 110); }, -0.02, 0.055, 0.056, pump, { emissive: 1.1 });
  decal(0.12, 0.08, (c, w, h) => { c.fillStyle = '#dcdfdb'; c.fillRect(0, 0, w, h); for (let i = 0; i < 12; i++) { c.fillStyle = i === 11 ? '#2fa35a' : i === 10 ? '#c23028' : '#f4f5f2'; c.fillRect(10 + (i % 4) * 60, 8 + (i / 4 | 0) * 52, 50, 42); } }, -0.01, -0.05, 0.056, pump);
  tube([d1, [d1.x - 0.02, 1.45, d1.z - 0.02], [x - 0.09, 1.34, z - 0.14], [x - 0.12, 1.15, z - 0.2], [site.x + 0.1, site.y + 0.14, site.z + 0.2], [site.x + 0.02, site.y + 0.02, site.z + 0.07], [site.x, site.y + 0.004, site.z + 0.03]], 0.0022, mats.vinylClear, g, { radial: 6, seg: 90 });
  box(0.018, 0.035, 0.014, M(0x2f6fd0, { roughness: 0.4 }), x - 0.105, 1.24, z - 0.17, g, 0.003);
  return g;
}

export function buildSurgLight(K, scene, H, mount, headPos, aim) {
  const { mats, M, box, cyl, sph, torus, tube, mesh, canvasTex } = K; const g = new THREE.Group(); scene.add(g);
  const ledT = canvasTex(512, 512, c => { c.fillStyle = '#0c0d0e'; c.fillRect(0, 0, 512, 512); for (let r = 0; r < 4; r++) { const n = r ? r * 8 : 0; for (let i = 0; i < Math.max(1, n); i++) { const a = i / Math.max(1, n) * Math.PI * 2 + r * 0.2, x = 256 + Math.cos(a) * r * 62, y = 256 + Math.sin(a) * r * 62, gr = c.createRadialGradient(x, y, 2, x, y, 24); gr.addColorStop(0, '#fffdf2'); gr.addColorStop(0.5, '#ffeec4'); gr.addColorStop(1, '#3a3528'); c.fillStyle = gr; c.beginPath(); c.arc(x, y, 24, 0, 7); c.fill(); } } });
  cyl(0.11, 0.11, 0.05, mats.white, mount[0], H - 0.025, mount[1], g, 28); cyl(0.035, 0.035, 0.42, mats.white, mount[0], H - 0.25, mount[1], g, 18); cyl(0.05, 0.05, 0.09, mats.shell2, mount[0], H - 0.47, mount[1], g, 18);
  const elbow = [(mount[0] + headPos.x) / 2 + (headPos.z - mount[1]) * 0.25, H - 0.5, (mount[1] + headPos.z) / 2 - (headPos.x - mount[0]) * 0.25];
  K.limb([mount[0], H - 0.47, mount[1]], elbow, 0.03, 0.03, mats.white, g); cyl(0.045, 0.045, 0.09, mats.shell2, elbow[0], elbow[1], elbow[2], g, 18); K.limb(elbow, [headPos.x, headPos.y + 0.38, headPos.z], 0.026, 0.026, mats.white, g); K.limb([headPos.x, headPos.y + 0.38, headPos.z], [headPos.x, headPos.y + 0.3, headPos.z], 0.026, 0.026, mats.white, g);
  const head = new THREE.Group(); head.position.copy(headPos); g.add(head); head.lookAt(aim); head.rotateX(-Math.PI / 2);   // local -y now points at the aim
  const yoke = torus(0.36, 0.018, mats.white, 0, 0, 0, head, Math.PI); yoke.rotation.set(0, 0, 0); for (const s of [1, -1]) cyl(0.03, 0.03, 0.05, mats.shell2, s * 0.36, 0, 0, head, 14).rotation.z = Math.PI / 2;
  K.lathe([[0.001, 0.07], [0.12, 0.065], [0.3, 0.035], [0.335, 0.0], [0.33, -0.03], [0.3, -0.04], [0.001, -0.04]], mats.white, 0, 0, 0, head, 48);
  const face = mesh(new THREE.CircleGeometry(0.3, 48), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffffff, emissiveMap: ledT, emissiveIntensity: 2.4, roughness: 0.2 }), 0, -0.0412, 0, head, { shadow: false }); face.rotation.x = Math.PI / 2;
  cyl(0.02, 0.016, 0.12, mats.shell2, 0, -0.1, 0, head, 16);
  K.bake(g); return g;
}

export function buildBoom(K, scene, H, x, z) {
  const { mats, box, cyl, cylZ, decal, text } = K; const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
  cyl(0.16, 0.16, 0.04, mats.white, 0, H - 0.02, 0, g, 28); cyl(0.07, 0.07, 0.75, mats.white, 0, H - 0.4, 0, g, 20); box(0.3, 0.42, 0.26, mats.shell, 0, H - 0.97, 0, g, 0.02); box(0.34, 0.02, 0.3, mats.shell2, 0, H - 1.19, 0, g, 0.008);
  const outs = []; [['O2', mats.o2, '#1f9a4c'], ['AIR', mats.air, '#c9a50f'], ['N2O', mats.n2o, '#2360c8'], ['VAC', mats.vac, '#70777d']].forEach(([n, m, hex], i) => { const ox = -0.105 + i * 0.07; box(0.058, 0.058, 0.012, mats.white, ox, H - 0.9, 0.134, g, 0.006); cylZ(0.019, 0.03, m, ox, H - 0.9, 0.15, g, 16); decal(0.05, 0.016, text(n, { bg: hex, fg: '#fff' }), ox, H - 0.855, 0.1315, g); outs.push(new THREE.Vector3(x + ox, H - 0.9, z + 0.17)); });
  for (let i = 0; i < 4; i++) { box(0.05, 0.075, 0.008, mats.white, -0.09 + i * 0.06, H - 1.06, 0.134, g, 0.003); box(0.028, 0.045, 0.004, mats.red, -0.09 + i * 0.06, H - 1.06, 0.139, g, 0.002); }
  K.bake(g); return { group: g, outs };
}

export function buildCarts(K) {
  const { mats, M, box, cyl, cylX, cylZ, sph, torus, tube, lathe, decal, text, caster, mesh, canvasTex, clearM } = K;
  // ---- anesthesia drug cart
  const dc = new THREE.Group(); box(0.64, 0.78, 0.5, mats.cartBlue, 0, 0.52, 0, dc, 0.018); for (const [x, z] of [[-0.27, -0.2], [0.27, -0.2], [-0.27, 0.2], [0.27, 0.2]]) caster(dc, x, z, 0.045);
  const names = ['INDUCTION  ·  EMERGENCY', 'OPIOIDS  ·  SEDATION', 'RELAXANTS  ·  REVERSAL', 'IV START  ·  FLUIDS', 'AIRWAY', 'MISC'], hs = [0.085, 0.085, 0.1, 0.12, 0.15, 0.17]; let y = 0.89;
  hs.forEach((h, i) => { y -= h + 0.008; box(0.6, h, 0.02, mats.cartBlue2, 0, y + h / 2, 0.252, dc, 0.006); box(0.34, 0.014, 0.018, mats.alu, 0, y + h - 0.022, 0.268, dc, 0.004); decal(0.2, 0.02, text(names[i], { bg: '#f7f7f2' }), -0.17, y + h * 0.36, 0.2625, dc); });
  cyl(0.012, 0.012, 0.008, mats.chrome, 0.26, 0.85, 0.262, dc, 12).rotation.x = Math.PI / 2;
  box(0.68, 0.028, 0.54, mats.shell, 0, 0.925, 0, dc, 0.01); for (const s of [1, -1]) box(0.012, 0.035, 0.52, mats.shell, s * 0.334, 0.955, 0, dc, 0.004); box(0.68, 0.035, 0.012, mats.shell, 0, 0.955, -0.264, dc, 0.004);
  cylX(0.012, 0.5, mats.chrome, 0, 0.98, -0.32, dc, 12); for (const s of [1, -1]) box(0.02, 0.03, 0.07, mats.alu, s * 0.25, 0.97, -0.29, dc, 0.005);
  box(0.46, 0.006, 0.3, mats.towel, -0.07, 0.943, 0.03, dc, 0.002);
  const syr = (x, z, col, name, len = 0.11, r = 0.0085) => { cylZ(r, len, mats.clear, x, 0.957, z, dc, 12); cylZ(r * 0.9, len * 0.6, mats.fluid, x, 0.957, z - len * 0.18, dc, 10); cylZ(r * 0.35, 0.06, mats.white, x, 0.957, z + len / 2 + 0.03, dc, 8); box(r * 3.2, 0.003, 0.004, mats.white, x, 0.957, z + len / 2, dc, 0.001); cyl(r * 1.4, r * 1.4, 0.003, mats.white, x, 0.957, z + len / 2 + 0.06, dc, 10).rotation.x = Math.PI / 2; cylZ(0.003, 0.02, M(col), x, 0.957, z - len / 2 - 0.01, dc, 8);
    decal(r * 2.6, len * 0.5, text(name, { bg: col, fg: '#111' }), x, 0.957 + r + 0.0006, z, dc, { rx: -Math.PI / 2, rz: Math.PI / 2, px: 128 }); };
  [['#f5e04a', 'PROPOFOL', 0.13, 0.011], ['#58b5e8', 'FENTANYL', 0.09, 0.007], ['#f08a24', 'MIDAZOLAM', 0.08, 0.0065], ['#ef5350', 'ROCURONIUM', 0.1, 0.008], ['#ef5350', 'SUCCINYLCHOLINE', 0.11, 0.0095], ['#b9a0e6', 'PHENYLEPHRINE', 0.11, 0.0095], ['#b9a0e6', 'EPHEDRINE', 0.1, 0.008], ['#9aa4ad', 'LIDOCAINE', 0.09, 0.007], ['#8fd08f', 'GLYCOPYRROLATE', 0.08, 0.0065]].forEach(([c, n, l, r], i) => syr(-0.25 + i * 0.045, 0.03, c, n, l, r));
  for (let i = 0; i < 6; i++) { const vx = 0.22 + (i % 2) * 0.04, vz = -0.14 + (i >> 1) * 0.045; cyl(0.011, 0.011, 0.038, mats.glass, vx, 0.96, vz, dc, 12); cyl(0.008, 0.008, 0.012, M([0xf5e04a, 0xef5350, 0x58b5e8, 0xf08a24, 0x8fd08f, 0xb9a0e6][i], { metalness: 0.3, roughness: 0.3 }), vx, 0.985, vz, dc, 10); }
  box(0.16, 0.24, 0.13, mats.sharps, 0.415, 0.78, 0.05, dc, 0.02); box(0.15, 0.05, 0.12, clearM(0xffd9d2, 0.55), 0.415, 0.925, 0.05, dc, 0.02); decal(0.1, 0.09, (c, w, h) => { c.fillStyle = '#cc2f25'; c.fillRect(0, 0, w, h); c.fillStyle = '#111'; c.font = '700 30px Arial'; c.textAlign = 'center'; c.fillText('SHARPS', w / 2, h * 0.75); c.lineWidth = 8; c.strokeStyle = '#111'; for (let i = 0; i < 3; i++) { c.beginPath(); c.arc(w / 2 + Math.cos(i * 2.094 - 1.57) * 26, h * 0.34 + Math.sin(i * 2.094 - 1.57) * 26, 26, 0, 7); c.stroke(); } }, 0.415, 0.78, 0.1155, dc);
  box(0.2, 0.34, 0.2, mats.shell2, -0.43, 0.6, 0, dc, 0.02); box(0.19, 0.02, 0.19, mats.dark, -0.43, 0.78, 0, dc, 0.01);
  // ---- airway table
  const ac = new THREE.Group(); box(0.6, 0.02, 0.42, mats.steel, 0, 0.9, 0, ac, 0.006); box(0.56, 0.016, 0.38, mats.steel, 0, 0.3, 0, ac, 0.006); for (const [x, z] of [[-0.27, -0.18], [0.27, -0.18], [-0.27, 0.18], [0.27, 0.18]]) { cyl(0.012, 0.012, 0.8, mats.steel, x, 0.5, z, ac, 12); caster(ac, x, z, 0.035); }
  for (const s of [1, -1]) box(0.012, 0.02, 0.42, mats.steel, s * 0.3, 0.92, 0, ac, 0.003); box(0.6, 0.02, 0.012, mats.steel, 0, 0.92, -0.21, ac, 0.003);
  box(0.5, 0.005, 0.34, mats.towel, 0, 0.9125, 0, ac, 0.002);
  { const y = 0.925; const lh = cylX(0.0135, 0.12, mats.chrome, -0.16, y + 0.005, 0.07, ac, 20); cylX(0.0142, 0.07, M(0x9aa0a6, { metalness: 0.9, roughness: 0.55 }), -0.17, y + 0.005, 0.07, ac, 12);
    tube([[-0.1, y + 0.005, 0.07], [-0.09, y + 0.006, 0.03], [-0.1, y + 0.01, -0.03], [-0.125, y + 0.018, -0.075]], 0.004, mats.chrome, ac, { radial: 6 }).scale.set(1, 1, 1); const bl = tube([[-0.1, y + 0.002, 0.06], [-0.088, y + 0.003, 0.02], [-0.098, y + 0.006, -0.035], [-0.122, y + 0.012, -0.078]], 0.011, mats.chrome, ac, { radial: 8 }); bl.scale.y = 0.25; bl.position.y = (y + 0.004) * 0.75;
    const ett = (z0, sz) => { tube([[0.0, y, z0], [0.1, y, z0 + 0.012], [0.19, y, z0 - 0.02], [0.245, y, z0 - 0.075]], sz, mats.vinylClear, ac, { radial: 10 }); cylX(sz * 1.5, 0.02, M(0x7fb7e6, { roughness: 0.3 }), -0.01, y, z0, ac, 12); const cu = sph(sz * 1.8, mats.vinylClear, 0.215, y, z0 - 0.047, ac); cu.scale.set(1.8, 1, 1); tube([[0.03, y, z0], [0.05, y, z0 + 0.03], [0.02, y, z0 + 0.05]], 0.001, mats.vinylClear, ac, { radial: 5 }); sph(0.006, M(0x7fb7e6), 0.02, y, z0 + 0.052, ac); };
    ett(0.11, 0.0052); ett(0.045, 0.0047); tube([[0.0, y - 0.002, -0.02], [0.12, y - 0.002, -0.015], [0.22, y - 0.002, -0.03], [0.26, y, -0.07]], 0.0018, mats.alu, ac, { radial: 6 });
    for (const [i, c] of [[0, 0x2fa35a], [1, 0xe9a31d], [2, 0xc23028]]) { const o = tube([[-0.22 + i * 0.035, y + 0.002, -0.07], [-0.22 + i * 0.035, y + 0.02, -0.1], [-0.22 + i * 0.035, y + 0.014, -0.135]], 0.007, M(0xf1f1ec, { roughness: 0.5 }), ac, { radial: 8 }); cylZ(0.011, 0.006, M(c), -0.22 + i * 0.035, y + 0.003, -0.066, ac, 12); }
    cylZ(0.0085, 0.09, mats.clear, -0.02, y + 0.004, -0.12, ac, 12); cylZ(0.0035, 0.05, mats.white, -0.02, y + 0.004, -0.06, ac, 8);
    torus(0.026, 0.012, M(0xf3efe2, { roughness: 0.85 }), 0.09, y + 0.008, -0.12, ac).rotation.x = Math.PI / 2;
    tube([[0.16, y + 0.004, -0.14], [0.2, y + 0.004, -0.11], [0.24, y + 0.012, -0.13], [0.265, y + 0.03, -0.15]], 0.006, mats.vinylClear, ac, { radial: 8 }); tube([[0.16, y + 0.004, -0.14], [0.1, y, -0.17], [0.0, y - 0.3, -0.2], [0.0, 0.33, -0.1]], 0.0045, mats.vinylClear, ac, { radial: 6 });
    const lm = lathe([[0.001, 0], [0.02, 0.003], [0.027, 0.012], [0.02, 0.02], [0.001, 0.022]], mats.cushion, 0.2, y, 0.145, ac, 20); lm.scale.set(1, 1, 1.5); tube([[0.2, y + 0.01, 0.125], [0.13, y + 0.012, 0.15], [0.06, y + 0.01, 0.16]], 0.006, mats.vinylClear, ac, { radial: 8 }); }
  cyl(0.011, 0.011, 0.5, mats.chrome, 0.27, 1.17, -0.18, ac, 12); const vl = new THREE.Group(); vl.position.set(0.2, 1.42, -0.16); vl.rotation.y = 0.35; vl.rotation.x = -0.15; ac.add(vl); box(0.2, 0.14, 0.03, mats.black, 0, 0, 0, vl, 0.008); decal(0.17, 0.11, (c, w, h) => { c.fillStyle = '#050607'; c.fillRect(0, 0, w, h); c.fillStyle = '#8fa0aa'; c.font = '20px Arial'; c.textAlign = 'center'; c.fillText('VIDEO LARYNGOSCOPE', w / 2, h / 2 - 6); c.fillText('standby', w / 2, h / 2 + 22); }, 0, 0, 0.0158, vl, { emissive: 0.7 });
  box(0.32, 0.17, 0.26, mats.cream, -0.08, 0.4, 0, ac, 0.02); decal(0.2, 0.06, text('DIFFICULT AIRWAY', { bg: '#c23028', fg: '#fff' }), -0.08, 0.4, 0.1315, ac); cyl(0.055, 0.045, 0.19, mats.clear, 0.17, 0.41, 0.05, ac, 20); cyl(0.058, 0.058, 0.014, mats.white, 0.17, 0.51, 0.05, ac, 20);
  // ---- charting workstation
  const ch = new THREE.Group(); for (let i = 0; i < 5; i++) { const a = i * Math.PI * 2 / 5, l = box(0.3, 0.03, 0.045, mats.dark, Math.cos(a) * 0.15, 0.085, Math.sin(a) * 0.15, ch, 0.012); l.rotation.y = -a; caster(ch, Math.cos(a) * 0.29, Math.sin(a) * 0.29, 0.028); }
  cyl(0.03, 0.03, 0.9, mats.alu, 0, 0.55, 0, ch, 18); cyl(0.022, 0.022, 0.5, mats.chrome, 0, 1.15, -0.02, ch, 14); box(0.56, 0.028, 0.36, mats.white, 0, 1.02, 0.06, ch, 0.012); box(0.5, 0.02, 0.2, mats.shell2, 0, 0.965, 0.14, ch, 0.006);
  decal(0.42, 0.14, (c, w, h) => { c.fillStyle = '#1c1f23'; c.fillRect(0, 0, w, h); c.fillStyle = '#34393f'; for (let r = 0; r < 5; r++) for (let k = 0; k < 15; k++) c.fillRect(6 + k * (w - 12) / 15, 5 + r * (h - 10) / 5, (w - 12) / 15 - 3, (h - 10) / 5 - 3); }, -0.03, 0.9765, 0.14, ch, { rx: -Math.PI / 2, px: 512 });
  box(0.06, 0.03, 0.1, mats.dark, 0.22, 1.045, 0.12, ch, 0.014); box(0.52, 0.33, 0.03, mats.black, 0, 1.42, -0.04, ch, 0.01); box(0.1, 0.1, 0.05, mats.dark, 0, 1.36, -0.045, ch, 0.01);
  decal(0.48, 0.29, (c, w, h) => { c.fillStyle = '#f2f6f9'; c.fillRect(0, 0, w, h); c.fillStyle = '#2c64a8'; c.fillRect(0, 0, w, 38); c.fillStyle = '#fff'; c.font = '700 20px Arial'; c.fillText('ANESTHESIA RECORD  ·  PRE-OP', 12, 26); c.fillStyle = '#dfe7ee'; c.fillRect(0, 38, 120, h); c.fillStyle = '#7d8b97'; c.font = '13px Arial'; ['Summary', 'History', 'Airway', 'Labs', 'Meds', 'Allergies', 'Consent', 'Plan'].forEach((s, i) => c.fillText(s, 10, 62 + i * 28)); c.fillStyle = '#aab6c0'; for (let i = 0; i < 9; i++) { c.fillRect(136, 56 + i * 27, 90, 9); c.fillStyle = '#c9d3db'; c.fillRect(236, 56 + i * 27, 120 + ((i * 97) % 130), 9); c.fillStyle = '#aab6c0'; } }, 0, 1.42, -0.0245, ch, { emissive: 0.9, px: 512 });
  box(0.2, 0.26, 0.09, mats.dark, 0, 0.72, -0.07, ch, 0.01);
  // ---- provider stool
  const stool = new THREE.Group(); for (let i = 0; i < 5; i++) { const a = i * Math.PI * 2 / 5, l = box(0.26, 0.025, 0.04, mats.alu, Math.cos(a) * 0.13, 0.075, Math.sin(a) * 0.13, stool, 0.01); l.rotation.y = -a; caster(stool, Math.cos(a) * 0.25, Math.sin(a) * 0.25, 0.026); }
  cyl(0.018, 0.018, 0.42, mats.chrome, 0, 0.3, 0, stool, 12); cyl(0.03, 0.03, 0.14, mats.black, 0, 0.2, 0, stool, 14); cyl(0.19, 0.19, 0.02, mats.dark, 0, 0.52, 0, stool, 32); lathe([[0.001, 0.07], [0.12, 0.068], [0.18, 0.05], [0.195, 0.02], [0.19, 0], [0.001, 0]], mats.pad, 0, 0.53, 0, stool, 36); torus(0.15, 0.008, mats.chrome, 0, 0.25, 0, stool).rotation.x = Math.PI / 2;
  return { dc, ac, ch, stool };
}

function person(K, { x, z, ry, scrub, skin, h = 1.7, arms = 'work', gown = false, glove }) {
  const { mats, box, cyl, sph, limb, lathe, mesh, torus } = K; const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; g.scale.setScalar(h / 1.72); const body = gown ? mats.drape : scrub, gl = glove || mats.gloveBlue;
  for (const s of [1, -1]) { const sh = box(0.1, 0.075, 0.26, mats.shoe, s * 0.1, 0.04, 0.045, g, 0.034); limb([s * 0.1, 0.09, 0], [s * 0.098, 0.5, 0.012], 0.06, 0.068, scrub, g); limb([s * 0.098, 0.5, 0.012], [s * 0.092, 0.93, 0], 0.07, 0.088, scrub, g); }
  const torso = lathe(gown ? [[0.001, 0.5], [0.2, 0.5], [0.195, 0.9], [0.17, 1.05], [0.175, 1.25], [0.195, 1.38], [0.175, 1.46], [0.09, 1.505], [0.05, 1.52]] : [[0.001, 0.84], [0.16, 0.86], [0.172, 0.97], [0.158, 1.1], [0.168, 1.25], [0.19, 1.38], [0.172, 1.46], [0.09, 1.505], [0.05, 1.52]], body, 0, 0, 0, g, 32); torso.scale.z = 0.64;
  const pose = { work: [[0.06, -0.26, 0.12], [0.02, -0.22, 0.34]], type: [[0.03, -0.27, 0.1], [-0.02, -0.25, 0.33]], rest: [[0.05, -0.29, 0.0], [0.03, -0.55, 0.06]] }[arms];
  for (const s of [1, -1]) { const S = [s * 0.2, 1.42, 0], E = [s * (0.2 + pose[0][0]), 1.42 + pose[0][1], pose[0][2]], Wr = [s * (0.2 + pose[1][0]), 1.42 + pose[1][1], pose[1][2]]; limb(S, E, 0.058, 0.048, body, g); limb(E, Wr, 0.047, 0.036, body, g);
    const hd = sph(0.045, gl, Wr[0], Wr[1] - 0.01, Wr[2] + 0.05, g); hd.scale.set(0.8, 0.45, 1.25); limb(Wr, [Wr[0], Wr[1] - 0.005, Wr[2] + 0.03], 0.034, 0.036, gl, g); }
  cyl(0.05, 0.055, 0.09, skin, 0, 1.55, 0, g, 18); const head = sph(0.098, skin, 0, 1.67, 0.005, g); head.scale.set(0.9, 1.14, 1.0);
  for (const s of [1, -1]) { const e = sph(0.02, skin, s * 0.089, 1.665, 0, g); e.scale.set(0.5, 1.2, 0.9); const eye = sph(0.009, K.M(0x1d1410, { roughness: 0.2 }), s * 0.034, 1.69, 0.088, g); eye.scale.set(1.3, 0.7, 0.5); box(0.03, 0.005, 0.008, K.M(0x2a1c14), s * 0.034, 1.709, 0.089, g, 0.002); }
  const cg = new THREE.SphereGeometry(0.107, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.55), cp = cg.attributes.position; for (let i = 0; i < cp.count; i++) { const a = cp.getX(i), b = cp.getY(i), c = cp.getZ(i), k = 1 + 0.03 * Math.sin(a * 150 + b * 70) * Math.sin(c * 160 - b * 80); cp.setXYZ(i, a * k * 0.95, b * k, c * k * 1.02); } cg.computeVertexNormals();
  const capM = mats.capB.clone(); capM.side = THREE.DoubleSide; const cap = mesh(cg, capM, 0, 1.69, -0.012, g); cap.rotation.x = -0.32;
  const mg = new THREE.SphereGeometry(0.094, 20, 12, Math.PI * 0.18, Math.PI * 0.64, Math.PI * 0.47, Math.PI * 0.3), mk = mesh(mg, (() => { const m = mats.maskB.clone(); m.side = THREE.DoubleSide; return m; })(), 0, 1.667, 0.012, g); mk.scale.set(0.92, 1.12, 1.06);
  return g;
}

export function buildSurgSide(K, scene) {
  const { mats, M, box, cyl, cylX, cylZ, sph, torus, tube, lathe, decal, text, caster, mesh } = K; const g = new THREE.Group(); scene.add(g);
  // back table with drape and instrument sets
  const bt = new THREE.Group(); bt.position.set(2.35, 0, 2.2); bt.rotation.y = -0.12; g.add(bt);
  box(1.6, 0.03, 0.75, mats.steel, 0, 0.9, 0, bt, 0.006); for (const [x, z] of [[-0.74, -0.32], [0.74, -0.32], [-0.74, 0.32], [0.74, 0.32]]) { cyl(0.016, 0.016, 0.82, mats.steel, x, 0.49, z, bt, 12); caster(bt, x, z, 0.04); } box(1.5, 0.02, 0.68, mats.steel, 0, 0.3, 0, bt, 0.006);
  box(1.66, 0.012, 0.81, mats.drape, 0, 0.922, 0, bt, 0.004); for (const s of [1, -1]) { box(1.66, 0.36, 0.008, mats.drape, 0, 0.745, s * 0.405, bt, 0.003); box(0.008, 0.36, 0.81, mats.drape, s * 0.83, 0.745, 0, bt, 0.003); }
  const tray = (x, z, w, d) => { box(w, 0.012, d, mats.steel, x, 0.936, z, bt, 0.004); for (const s of [1, -1]) { box(w, 0.045, 0.006, mats.steel, x, 0.955, z + s * d / 2, bt, 0.002); box(0.006, 0.045, d, mats.steel, x + s * w / 2, 0.955, z, bt, 0.002); } const n = Math.floor(w / 0.028); for (let i = 0; i < n; i++) { const ix = x - w / 2 + 0.02 + i * 0.027; box(0.006, 0.005, d * 0.62, mats.chrome, ix, 0.946, z + 0.02, bt, 0.002); torus(0.008, 0.002, mats.chrome, ix - 0.005, 0.946, z - d * 0.34, bt).rotation.x = Math.PI / 2; torus(0.008, 0.002, mats.chrome, ix + 0.008, 0.946, z - d * 0.34, bt).rotation.x = Math.PI / 2; } };
  tray(-0.45, -0.08, 0.5, 0.3); tray(0.12, -0.1, 0.42, 0.26);
  for (let i = 0; i < 3; i++) lathe([[0.001, 0], [0.07 + i * 0.022, 0], [0.11 + i * 0.022, 0.07 - i * 0.008], [0.105 + i * 0.022, 0.07 - i * 0.008], [0.066 + i * 0.022, 0.006], [0.001, 0.006]], mats.steel, 0.58, 0.93, 0.14, bt, 32);
  for (let i = 0; i < 5; i++) box(0.24, 0.016, 0.16, mats.towel, -0.5, 0.938 + i * 0.017, 0.24, bt, 0.006); for (let i = 0; i < 2; i++) box(0.3, 0.09, 0.22, mats.drape, -0.1 + i * 0.34, 0.975, 0.24, bt, 0.03); box(0.14, 0.06, 0.1, mats.white, 0.62, 0.96, -0.22, bt, 0.008);
  // mayo stand
  const my = new THREE.Group(); my.position.set(1.25, 0, 1.05); my.rotation.y = 0.5; g.add(my); box(0.5, 0.03, 0.06, mats.steel, 0.1, 0.06, 0, my, 0.008); box(0.06, 0.03, 0.5, mats.steel, 0.32, 0.06, 0, my, 0.008); for (const [x, z] of [[-0.12, 0], [0.32, 0.22], [0.32, -0.22]]) caster(my, x, z, 0.03);
  cyl(0.02, 0.02, 1.0, mats.steel, 0.32, 0.57, 0, my, 14); cyl(0.014, 0.014, 0.25, mats.chrome, 0.32, 1.1, 0, my, 12); box(0.56, 0.014, 0.4, mats.steel, 0, 1.2, 0, my, 0.005); box(0.6, 0.012, 0.44, mats.drape, 0, 1.213, 0, my, 0.004); for (const s of [1, -1]) box(0.6, 0.12, 0.006, mats.drape, 0, 1.155, s * 0.22, my, 0.002);
  for (let i = 0; i < 9; i++) { box(0.006, 0.005, 0.16, mats.chrome, -0.2 + i * 0.03, 1.223, 0.03, my, 0.002); torus(0.008, 0.002, mats.chrome, -0.2 + i * 0.03, 1.223, -0.06, my).rotation.x = Math.PI / 2; } box(0.12, 0.012, 0.03, mats.chrome, 0.16, 1.224, 0.05, my, 0.003);
  // kick bucket, linen hamper, waste, suction stand, electrosurgery cart, step stool
  const kb = new THREE.Group(); kb.position.set(1.0, 0, -1.0); g.add(kb); torus(0.19, 0.012, mats.steel, 0, 0.1, 0, kb).rotation.x = Math.PI / 2; for (let i = 0; i < 4; i++) caster(kb, Math.cos(i * 1.571 + 0.4) * 0.19, Math.sin(i * 1.571 + 0.4) * 0.19, 0.028); lathe([[0.001, 0.1], [0.15, 0.1], [0.185, 0.36], [0.19, 0.36], [0.156, 0.095], [0.001, 0.095]], mats.steel, 0, 0, 0, kb, 32);
  const hamper = (x, z, m) => { const q = new THREE.Group(); q.position.set(x, 0, z); g.add(q); for (let i = 0; i < 4; i++) { const a = i * 1.571 + 0.785; cyl(0.01, 0.01, 0.8, mats.chrome, Math.cos(a) * 0.26, 0.46, Math.sin(a) * 0.26, q, 10); caster(q, Math.cos(a) * 0.26, Math.sin(a) * 0.26, 0.028); } torus(0.26, 0.01, mats.chrome, 0, 0.86, 0, q).rotation.x = Math.PI / 2; lathe([[0.001, 0.14], [0.2, 0.16], [0.25, 0.5], [0.262, 0.86], [0.27, 0.87]], m, 0, 0, 0, q, 24); };
  hamper(3.5, -3.0, K.cloth(0x3d79b8, K.T.wrinkleNormal, 3, 0.9, { side: THREE.DoubleSide })); hamper(2.8, -3.2, K.M(0xc23028, { roughness: 0.5, side: THREE.DoubleSide }));
  const sc = new THREE.Group(); sc.position.set(0.3, 0, -1.9); g.add(sc); for (let i = 0; i < 5; i++) { const a = i * 1.2566, l = box(0.28, 0.03, 0.04, mats.alu, Math.cos(a) * 0.14, 0.09, Math.sin(a) * 0.14, sc, 0.01); l.rotation.y = -a; caster(sc, Math.cos(a) * 0.27, Math.sin(a) * 0.27, 0.028); } cyl(0.016, 0.016, 0.9, mats.chrome, 0, 0.55, 0, sc, 12);
  for (let i = 0; i < 4; i++) { const a = i * 1.571, cx = Math.cos(a) * 0.12, cz = Math.sin(a) * 0.12; cyl(0.075, 0.062, 0.24, mats.clear, cx, 0.82, cz, sc, 24); cyl(0.078, 0.078, 0.016, M(0x2f6fb5, { roughness: 0.4 }), cx, 0.946, cz, sc, 24); torus(0.08, 0.006, mats.alu, cx, 0.74, cz, sc).rotation.x = Math.PI / 2; }
  const esu = new THREE.Group(); esu.position.set(2.0, 0, -1.7); esu.rotation.y = 2.5; g.add(esu); box(0.5, 0.02, 0.45, mats.shell2, 0, 0.14, 0, esu, 0.008); for (const [x, z] of [[-0.21, -0.18], [0.21, -0.18], [-0.21, 0.18], [0.21, 0.18]]) { caster(esu, x, z, 0.035); cyl(0.012, 0.012, 0.72, mats.alu, x, 0.5, z, esu, 10); } box(0.5, 0.02, 0.45, mats.shell2, 0, 0.5, 0, esu, 0.008); box(0.5, 0.02, 0.45, mats.shell2, 0, 0.86, 0, esu, 0.008);
  box(0.42, 0.17, 0.38, mats.shell, 0, 0.955, 0, esu, 0.012); decal(0.38, 0.13, (c, w, h) => { c.fillStyle = '#dcdfdb'; c.fillRect(0, 0, w, h); [['#e3b41a', 'CUT', '35'], ['#2a6fd0', 'COAG', '35'], ['#2a6fd0', 'BIPOLAR', '25']].forEach(([col, s, v], i) => { const x = 10 + i * (w - 20) / 3; c.fillStyle = col; c.fillRect(x, 8, (w - 20) / 3 - 8, 18); c.fillStyle = '#111'; c.font = '700 13px Arial'; c.fillText(s, x + 6, 22); c.fillStyle = '#0c0f12'; c.fillRect(x, 32, (w - 20) / 3 - 8, 42); c.fillStyle = '#ff5a3a'; c.font = '700 34px monospace'; c.fillText(v, x + 20, 66); }); }, 0, 0.955, 0.1915, esu, { emissive: 0.5, px: 384 }); box(0.4, 0.14, 0.34, mats.shell2, 0, 0.58, 0, esu, 0.012);
  box(0.42, 0.03, 0.3, mats.black, -1.1, 0.2, -0.75, g, 0.01); for (const [x, z] of [[-1.29, -0.88], [-0.91, -0.88], [-1.29, -0.62], [-0.91, -0.62]]) cyl(0.012, 0.014, 0.19, mats.steel, x, 0.095, z, g, 10);
  // staff: scrub person at the back table, circulating nurse at a wall desk
  box(1.1, 0.03, 0.55, mats.laminate, 3.95, 0.92, 3.1, g, 0.01); box(1.06, 0.88, 0.04, mats.laminate, 3.95, 0.46, 3.35, g, 0.008); box(0.52, 0.33, 0.03, mats.black, 3.95, 1.3, 3.28, g, 0.01); box(0.08, 0.2, 0.05, mats.dark, 3.95, 1.05, 3.3, g, 0.01); box(0.4, 0.015, 0.14, mats.dark, 3.95, 0.945, 3.0, g, 0.004);
  decal(0.48, 0.29, (c, w, h) => { c.fillStyle = '#eef3f7'; c.fillRect(0, 0, w, h); c.fillStyle = '#1e7a6d'; c.fillRect(0, 0, w, 34); c.fillStyle = '#b5c1ca'; for (let i = 0; i < 10; i++) c.fillRect(14, 50 + i * 24, 200 + ((i * 71) % 240), 9); }, 3.95, 1.3, 3.2635, g, { emissive: 0.8, ry: Math.PI, px: 512 });
  g.add(person(K, { x: 2.3, z: 1.55, ry: 0.05, scrub: mats.scrubA, skin: mats.skinB, arms: 'work', gown: true, glove: mats.glove, h: 1.68 }));
  g.add(person(K, { x: 3.95, z: 2.55, ry: 0, scrub: mats.scrubB, skin: mats.skinC, arms: 'type', h: 1.64 }));
  K.bake(g); return g;
}
