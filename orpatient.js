// The patient on the table: scanned head, body under a gown and blanket, arms on boards, monitoring and airway devices.
// Head scan: "Infinite, 3D Head Scan" by Lee Perry-Smith (Infinite-Realities), CC BY 3.0, loaded from the three.js examples.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const HEAD = 'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r160/examples/models/gltf/LeePerrySmith/';

export function buildPatient(K, P, hooks = {}) {
  const { mats, M, mesh, box, cyl, cylX, cylZ, sph, torus, tube, limb, decal, text, glow, T, rep, V2 } = K;
  const g = new THREE.Group(), NOSE = new THREE.Vector3(-0.915, P + 0.25, 0), CONN = NOSE.clone().add(new THREE.Vector3(0.025, 0.064, 0));
  const B = { belly: 1, wide: 1 }; let scan = null;                                   // height map of the head-and-shoulders scan, filled in when it loads
  const scanH = (x, z) => { if (!scan) return 0; const i = Math.round((x - scan.x0) / scan.c), j = Math.round((z - scan.z0) / scan.c); return i < 0 || j < 0 || i >= scan.nx || j >= scan.nz ? 0 : scan.h[j * scan.nx + i]; };
  const bump = (x, z, cx, cz, rx, rz, h) => { const d = ((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2; return d < 1 ? h * Math.sqrt(1 - d) : 0; };
  const seg = (x, z, ax, az, bx, bz, r, h) => { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))), d = Math.hypot(x - ax - dx * t, z - az - dz * t) / r; return d < 1 ? h * Math.sqrt(1 - d * d) : 0; };
  function body(x, z) { const w = B.wide, b = B.belly;
    let h = Math.max(bump(x, z, -0.6, 0, 0.2, 0.185 * w, 0.205 * w), bump(x, z, -0.36, 0, 0.25, 0.18 * w, 0.19 * b), bump(x, z, -0.13, 0, 0.2, 0.185 * w, 0.175 * w), bump(x, z, -0.73, 0.15 * w, 0.09, 0.085, 0.125), bump(x, z, -0.73, -0.15 * w, 0.09, 0.085, 0.125), seg(x, z, -0.86, 0, -0.74, 0, 0.07, 0.11));
    for (const s of [1, -1]) h = Math.max(h, seg(x, z, -0.08, s * 0.095 * w, 0.25, s * 0.09, 0.088 * w, 0.155 * w), seg(x, z, 0.25, s * 0.09, 0.62, s * 0.08, 0.06, 0.115), bump(x, z, 0.25, s * 0.09, 0.075, 0.07, 0.14), bump(x, z, 0.68, s * 0.085, 0.075, 0.055, 0.2));
    return h; }
  // A cloth sheet laid over a height function: tents across hollows, hangs off the table edge.
  function clothField(x0, x1, z0, z1, nx, nz, hFn, mat, sag = 0.003, iters = 10, warp) {
    const geo = new THREE.PlaneGeometry(x1 - x0, z1 - z0, nx, nz); geo.rotateX(-Math.PI / 2); geo.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
    if (warp) { const q = geo.attributes.position; for (let i = 0; i < q.count; i++) q.setX(i, q.getX(i) + warp(q.getZ(i)) * (1 - (q.getX(i) - x0) / (x1 - x0)) ** 2); }
    const pos = geo.attributes.position, W = nx + 1, H = new Float32Array(pos.count); for (let i = 0; i < pos.count; i++) H[i] = hFn(pos.getX(i), pos.getZ(i));
    for (let it = 0; it < iters; it++) for (let j = 1; j < nz; j++) for (let i = 1; i < nx; i++) { const k = j * W + i, a = (H[k - 1] + H[k + 1] + H[k - W] + H[k + W]) / 4 - sag; if (a > H[k]) H[k] = a; }
    const uv = geo.attributes.uv, base = new Float32Array(pos.count), wt = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), z = pos.getZ(i), n = Math.sin(x * 61 + z * 37) * Math.sin(z * 83 - x * 29) * 0.0018; base[i] = P + H[i] + n; pos.setY(i, base[i]); uv.setXY(i, x, z);
      wt[i] = (Math.exp(-(((x + 0.55) / 0.17) ** 2)) + 0.8 * Math.exp(-(((x + 0.33) / 0.16) ** 2))) * Math.max(0, 1 - (z / (0.21 * B.wide)) ** 2); }
    geo.computeVertexNormals(); const m = mesh(geo, mat, 0, 0, 0, g, { dyn: true }); m.userData.base = base; m.userData.wt = wt; m.userData.H = H; m.userData.grid = { x0, x1, z0, z1, nx, nz };
    return m; }
  const breathe = (m, b) => { const p = m.geometry.attributes.position, base = m.userData.base, wt = m.userData.wt; for (let i = 0; i < p.count; i++) if (wt[i] > 0.02) p.setY(i, base[i] + wt[i] * b * 0.017); p.needsUpdate = true; };

  // ---- cloth: gown on the upper chest, blanket from the chest down, safety strap, surgical drape (hidden until incision)
  const gownM = mats.gown.clone(); gownM.side = THREE.DoubleSide; const blanketM = mats.blanket.clone(); blanketM.side = THREE.DoubleSide; const drapeM = mats.drape.clone(); drapeM.side = THREE.DoubleSide;
  let gown, blanket, strap, drape, screen;
  function buildCloth() {
    for (const m of [gown, blanket, strap, drape, screen]) if (m) { g.remove(m); m.geometry.dispose(); }
    gown = clothField(NOSE.x + 0.15, -0.48, -0.3, 0.3, 40, 60, (x, z) => { const h = Math.max(body(x, z), scanH(x, z)); return h > 0.004 ? h + 0.009 : 0.003; }, gownM, 0.0025, 14, z => 0.055 * Math.max(0, 1 - (z / 0.12) ** 2));
    const edge = z => { const a = Math.abs(z); return a < 0.262 ? 0.007 : 0.007 - Math.min(0.33, (a - 0.262) * 4.4); };
    blanket = clothField(-0.565, 0.82, -0.36, 0.36, 100, 52, (x, z) => { const b = body(x, z); return Math.max(b > 0.002 ? b + 0.009 + (x < -0.5 ? 0.006 : 0) : -9, edge(z)); }, blanketM);
    const G = blanket.userData.grid, H = blanket.userData.H, hAt = (x, z) => { const i = Math.round((x - G.x0) / (G.x1 - G.x0) * G.nx), j = Math.round((z - G.z0) / (G.z1 - G.z0) * G.nz); return H[j * (G.nx + 1) + i]; };
    const n = 40, sg = new THREE.PlaneGeometry(0.05, 0.6, 1, n), sp = sg.attributes.position; for (let i = 0; i < sp.count; i++) { const z = sp.getY(i), x = 0.06 + sp.getX(i); sp.setXYZ(i, x, P + Math.max(hAt(x - 0.02, z), hAt(x, z), hAt(x + 0.02, z), -0.06) + 0.013, z); }
    sg.computeVertexNormals(); strap = mesh(sg, M(0x1a1c1f, { roughness: 0.7, side: THREE.DoubleSide }), 0, 0, 0, g, { dyn: true });
    const edge2 = z => { const a = Math.abs(z); return a < 0.27 ? 0.01 : 0.01 - Math.min(0.5, (a - 0.27) * 3.4); };
    drape = clothField(-0.6, 0.98, -0.46, 0.46, 96, 56, (x, z) => { const b = body(x, z); return Math.min(Math.max(b > 0.002 ? b + 0.016 : -9, edge2(z)), x > 0.84 ? 0.02 - (x - 0.84) * 3.2 : 9); }, drapeM, 0.002, 14); drape.visible = false;
    const sc = new THREE.PlaneGeometry(1.3, 0.62, 30, 8); const q = sc.attributes.position; for (let i = 0; i < q.count; i++) { const x = q.getX(i), y = q.getY(i); q.setZ(i, Math.sin(x * 9) * 0.012 + Math.sin(y * 11 + x * 4) * 0.01 - (0.31 - y) * 0.08); }
    sc.computeVertexNormals(); screen = mesh(sc, drapeM, -0.62, P + 0.5, 0, g, { dyn: true }); screen.rotation.y = Math.PI / 2; screen.visible = false;
  }
  buildCloth();
  const drapeKit = new THREE.Group(); drapeKit.userData.dyn = true; drapeKit.visible = false; g.add(drapeKit);
  for (const s of [1, -1]) { cyl(0.008, 0.008, 0.95, mats.chrome, -0.62, P + 0.36, s * 0.6, drapeKit, 10); box(0.03, 0.04, 0.03, mats.alu, -0.62, P - 0.08, s * 0.6, drapeKit, 0.004); }
  box(0.24, 0.004, 0.2, M(0xb9783f, { roughness: 0.45 }), -0.33, P + 0.212, 0, drapeKit, 0.001);

  // ---- head support and scanned head
  const ring = torus(0.062, 0.03, mats.foam, NOSE.x - 0.035, P + 0.022, 0, g); ring.rotation.x = Math.PI / 2; ring.userData.dyn = true;
  const skinM = mats.skin.clone(), headG = new THREE.Group(); headG.userData.dyn = true; g.add(headG);
  const capM = mats.capB.clone(); capM.side = THREE.DoubleSide;
  const fallbackHead = () => { const h = sph(0.098, skinM, NOSE.x - 0.02, P + 0.135, 0, headG); h.scale.set(1.12, 1.0, 0.86); const n = mesh(new THREE.ConeGeometry(0.016, 0.04, 12), skinM, NOSE.x, NOSE.y - 0.02, 0, headG); cylX(0.05, 0.12, skinM, NOSE.x + 0.13, P + 0.085, 0, headG, 18); addCap(NOSE.x - 0.155, P + 0.04); };
  function addCap(crownX, occY) {
    const geo = new THREE.SphereGeometry(0.109, 40, 24, 0, Math.PI * 2, 0, Math.PI * 0.5), p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.035 * Math.sin(x * 140 + y * 60) * Math.sin(z * 150 - y * 90) + 0.02 * Math.sin(y * 210 + z * 40); p.setXYZ(i, x * k, y * k, z * k * 0.98); }
    geo.computeVertexNormals(); const c = mesh(geo, capM, crownX + 0.1, occY + 0.1, 0, headG); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, -0.5, 0).normalize());
    const rim = torus(0.109, 0.004, capM, 0, 0, 0, null); rim.rotation.x = Math.PI / 2; rim.position.set(0, 0, 0); rim.scale.set(1.0, 0.98, 1); c.add(rim); c.userData.keep = true;
  }
  new GLTFLoader().load(HEAD + 'LeePerrySmith.glb', gltf => {
    let src = null; gltf.scene.traverse(o => { if (o.isMesh && !src) src = o; }); if (!src) return fallbackHead();
    src.updateWorldMatrix(true, false); const geo = src.geometry.clone(); geo.applyMatrix4(src.matrixWorld); geo.computeBoundingBox();
    const p = geo.attributes.position, bb = geo.boundingBox; let ni = 0; for (let i = 1; i < p.count; i++) if (p.getZ(i) > p.getZ(ni)) ni = i;
    const ny = p.getY(ni), band = (bb.max.y - bb.min.y) * 0.06; let zMin = Infinity; for (let i = 0; i < p.count; i++) if (Math.abs(p.getY(i) - ny) < band && p.getZ(i) < zMin) zMin = p.getZ(i);
    const s = 0.212 / (p.getZ(ni) - zMin), tl = new THREE.TextureLoader();
    const map = tl.load(HEAD + 'Map-COL.jpg', t => { try { const c = document.createElement('canvas'); c.width = c.height = 8; const x = c.getContext('2d'); x.drawImage(t.image, t.image.width * 0.42, t.image.height * 0.42, t.image.width * 0.16, t.image.height * 0.16, 0, 0, 8, 8); const d = x.getImageData(0, 0, 8, 8).data; let r = 0, gg = 0, b = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; } const nn = d.length / 4; skinM.color.setRGB(r / nn / 255, gg / nn / 255, b / nn / 255, THREE.SRGBColorSpace); } catch (e) { /* keep default tone */ } hooks.changed && hooks.changed(); });
    map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; const nrm = tl.load(HEAD + 'Infinite-Level_02_Tangent_SmoothUV.jpg', () => hooks.changed && hooks.changed());
    const hm = mesh(geo, new THREE.MeshStandardMaterial({ map, normalMap: nrm, normalScale: V2(0.9), roughness: 0.52 }), 0, 0, 0, headG); hm.userData.keep = true;
    hm.scale.setScalar(s); hm.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0)));
    const nose = new THREE.Vector3(p.getX(ni), p.getY(ni), p.getZ(ni)).multiplyScalar(s).applyQuaternion(hm.quaternion); hm.position.copy(NOSE).sub(nose);
    const crownX = hm.position.x - s * bb.max.y, occY = hm.position.y + s * zMin;
    // Open-mouth shape for the intubated patient: the lower lip and chin drop away from the lip line so the tube passes between the lips.
    { if (!geo.attributes.normal) geo.computeVertexNormals(); const nr = geo.attributes.normal, base = p.array.slice(), open = p.array.slice(), sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
      for (let i = 0; i < p.count; i++) { const dx = (hm.position.x - s * p.getY(i) - NOSE.x) * 1000, dy = (hm.position.y + s * p.getZ(i) - NOSE.y) * 1000, z = (hm.position.z - s * p.getX(i)) * 1000;
        if (Math.abs(z) > 22 || dx < 21 || dx > 54 || dy < -42) continue; const f = Math.pow(1 - (z / 22) ** 2, 2), line = 31 + 1.6 * (z / 18) ** 2;
        let lower = dx > line; if (Math.abs(dx - line) < 1.3) lower = nr.getY(i) > 0;
        const sx = lower ? 7.5 * f * (1 - sm(line, 52, dx)) : -1.6 * f * sm(21, line, dx), sy = lower ? -2.6 * f * (1 - sm(line, 52, dx)) : 0;
        open[i * 3 + 1] -= sx / 1000 / s; open[i * 3 + 2] += sy / 1000 / s; }
      mouth = { attr: p, base, open, isOpen: false }; headMesh = hm; g.updateMatrixWorld(true); }
    { const c = 0.006, x0 = -1.15, z0 = -0.4, nx = 130, nz = 134, h = new Float32Array(nx * nz); for (let i = 0; i < p.count; i++) { const wx = hm.position.x - s * p.getY(i), wy = hm.position.y + s * p.getZ(i) - P, wz = hm.position.z - s * p.getX(i), a = Math.round((wx - x0) / c), b = Math.round((wz - z0) / c); if (a >= 0 && b >= 0 && a < nx && b < nz && wy > h[b * nx + a]) h[b * nx + a] = wy; }
      const d = new Float32Array(h); for (let b = 1; b < nz - 1; b++) for (let a = 1; a < nx - 1; a++) { let m = 0; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) m = Math.max(m, h[(b + v) * nx + a + u]); d[b * nx + a] = m; } scan = { c, x0, z0, nx, nz, h: d }; buildCloth(); buildTapes(); buildMask(); placeOnBody(); stethAt = null; drape.visible = screen.visible = drapeKit.visible; } ring.position.y = occY - 0.012; addCap(crownX, occY);
    api.headInfo = { s, crownX, occY, chestX: hm.position.x - s * bb.min.y, bb: { min: bb.min.toArray(), max: bb.max.toArray() }, nose: [p.getX(ni), p.getY(ni), p.getZ(ni)] }; hooks.changed && hooks.changed();
  }, undefined, () => { fallbackHead(); hooks.changed && hooks.changed(); });
  const tapeM = M(0xe9e4d6, { roughness: 0.92, side: THREE.DoubleSide }), eyeTape = new THREE.Group(), tubeTape = new THREE.Group(); eyeTape.userData.dyn = tubeTape.userData.dyn = true; eyeTape.visible = false; g.add(eyeTape);
  // Tape is laid on the real face surface (found by casting straight down onto the head), so it hugs the skin and stops where the face falls away.
  let mouth = null, headMesh = null; const rc = new THREE.Raycaster(), dn = new THREE.Vector3(0, -1, 0), ro = new THREE.Vector3(); rc.far = 0.25;
  const faceY = (x, z) => { if (headMesh) { rc.set(ro.set(x, NOSE.y + 0.09, z), dn); const hit = rc.intersectObject(headMesh, false)[0]; return hit ? hit.point.y : -1; } const h = scanH(x, z); return h > 0.02 ? P + h : -1; };
  const strip = (parent, x, z0, z1, w, lift = 0.0009) => { const n = 18, pos = [], idx = []; let prev = null, k = 0;
    for (let i = 0; i <= n; i++) { const z = z0 + (z1 - z0) * i / n, yc = faceY(x, z); if (yc < NOSE.y - 0.062 || (prev != null && prev - yc > 0.011)) break; prev = yc; let ya = faceY(x - w / 2, z), yb = faceY(x + w / 2, z); if (ya < yc - 0.012) ya = yc; if (yb < yc - 0.012) yb = yc;
      pos.push(x - w / 2, ya + lift, z, x + w / 2, yb + lift, z); if (k) idx.push(k * 2 - 2, k * 2 - 1, k * 2, k * 2 - 1, k * 2 + 1, k * 2); k++; }
    if (k < 2) return null; const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals(); return mesh(geo, tapeM, 0, 0, 0, parent, { shadow: false }); };
  const setMouth = on => { if (!mouth || mouth.isOpen === on) return; mouth.attr.array.set(on ? mouth.open : mouth.base); mouth.attr.needsUpdate = true; mouth.isOpen = on; };
  const buildTapes = () => { eyeTape.clear(); tubeTape.clear(); if (headMesh) headMesh.updateMatrixWorld(true);
    for (const s of [1, -1]) strip(eyeTape, NOSE.x - 0.05, s * 0.018, s * 0.044, 0.015, 0.0006);
    const was = mouth && mouth.isOpen; setMouth(true);
    for (const s of [1, -1]) { strip(tubeTape, NOSE.x + 0.0225, s * 0.001, s * 0.05, 0.0105); strip(tubeTape, NOSE.x + 0.0475, s * 0.001, s * 0.042, 0.0105); }
    setMouth(!!was); };
  // ---- arms out on the boards, palms up
  const hand = (s) => { const h = new THREE.Group(); box(0.082, 0.026, 0.095, skinM, 0, 0, s * 0.05, h, 0.012);
    for (let i = 0; i < 4; i++) { const x = (i - 1.5) * 0.0205, L = [0.044, 0.048, 0.045, 0.036][i], z1 = 0.097 + L; limb([x, 0.002, s * 0.095], [x, 0.012, s * z1], 0.0098, 0.0088, skinM, h); limb([x, 0.012, s * z1], [x, 0.032, s * (z1 + 0.042)], 0.0088, 0.0072, skinM, h); }
    const th = new THREE.Group(); th.position.set(-0.034, 0, s * 0.03); th.userData.dyn = true; h.add(th); h.userData.thumb = th;
    limb([0, 0, 0], [-0.028, 0.008, s * 0.036], 0.0125, 0.0098, skinM, th); limb([-0.028, 0.008, s * 0.036], [-0.036, 0.018, s * 0.07], 0.0098, 0.008, skinM, th); return h; };
  const arms = {};
  for (const s of [1, -1]) { const S = [-0.72, P + 0.08, s * 0.2], E = [-0.705, P + 0.046, s * 0.48], Wr = [-0.695, P + 0.03, s * 0.715], mid = S.map((v, i) => v + (E[i] - v) * 0.52);
    limb(S, E, 0.054, 0.043, skinM, g); limb(E, Wr, 0.043, 0.029, skinM, g); limb(S, mid, 0.059, 0.052, gownM, g); const h = hand(s); h.position.set(...Wr); g.add(h); arms[s] = { S, E, Wr, thumb: h.userData.thumb }; }
  // ---- monitoring: each sensor is its own piece and is placed separately
  const dev = (x, y, z) => { const q = new THREE.Group(); q.userData.dyn = true; q.visible = false; q.position.set(x, y, z); q.userData.home = q.position.clone(); g.add(q); return q; };
  const R = arms[1], L = arms[-1];                                                     // R: the arm with the IV (far side), L: the arm nearest the airway cart
  const tipZ = R.Wr[2] + 0.097 + 0.044 + 0.03, probeG = dev(R.Wr[0] - 0.031, R.Wr[1] + 0.022, tipZ);
  box(0.024, 0.022, 0.05, mats.white, 0, 0, 0, probeG, 0.007); box(0.01, 0.004, 0.02, mats.shell2, 0, 0.012, 0, probeG, 0.001); const led = sph(0.006, glow(0xff2a18, 4), 0, -0.01, -0.006, probeG);
  const c0 = L.S.map((v, i) => v + (L.E[i] - v) * 0.56), c1 = L.S.map((v, i) => v + (L.E[i] - v) * 0.97), cm = c0.map((v, i) => (v + c1[i]) / 2), cuffG = dev(...cm);
  limb(c0.map((v, i) => v - cm[i]), c1.map((v, i) => v - cm[i]), 0.054, 0.05, mats.navy, cuffG); box(0.03, 0.004, 0.05, mats.white, 0, 0.052, 0, cuffG, 0.001);
  const ecgG = dev(0, 0, 0), snapM = [M(0xf4f4f0, { roughness: 0.4 }), M(0x1b1d20, { roughness: 0.4 }), M(0xc23028, { roughness: 0.4 })], wireM = M(0x8f979d, { roughness: 0.6 });
  const stethG = dev(0, 0, 0), nerveG = dev(L.Wr[0] + 0.012, L.Wr[1] + 0.03, L.Wr[2] + 0.07);
  { const n = nerveG; for (const dz of [0, 0.045]) { box(0.018, 0.003, 0.018, mats.white, 0, 0.004, dz, n, 0.001); cyl(0.004, 0.004, 0.004, dz ? snapM[1] : snapM[2], 0, 0.007, dz, n, 8); }
    box(0.03, 0.02, 0.085, mats.dark, 0.045, -0.025, 0.11, n, 0.005); box(0.02, 0.002, 0.03, glow(0x7fe0a0, 0.8), 0.045, -0.0145, 0.125, n, 0.0005);
    tube([[0, 0.008, 0], [0.02, 0.02, 0.03], [0.04, 0.0, 0.07], [0.045, -0.02, 0.075]], 0.0011, snapM[2], n, { radial: 5 }); tube([[0, 0.008, 0.045], [0.02, 0.018, 0.06], [0.045, -0.018, 0.075]], 0.0011, snapM[1], n, { radial: 5 }); }
  // patient ID band on the wrist of the IV arm
  cylZ(0.0318, 0.021, M(0xf7f7f2, { roughness: 0.5 }), R.Wr[0] - 0.001, R.Wr[1] + 0.0015, R.Wr[2] - 0.028, g, 20); box(0.022, 0.002, 0.016, M(0x2c64a8, { roughness: 0.5 }), R.Wr[0] - 0.001, R.Wr[1] + 0.0335, R.Wr[2] - 0.028, g, 0.0005);
  // Height of the cloth (gown or blanket) at a point, found by casting straight down onto it.
  const clothY = (x, z) => { rc.set(ro.set(x, P + 0.4, z), dn); const far = rc.far; rc.far = 0.6; const hit = rc.intersectObjects([gown, blanket].filter(m => m && m.visible), false)[0]; rc.far = far; return hit ? hit.point.y : P + body(x, z) + 0.01; };
  const spots = {};
  function placeOnBody() {
    g.updateMatrixWorld(true); const w = B.wide, at = (x, z, lift = 0) => new THREE.Vector3(x, clothY(x, z) + lift, z);
    Object.assign(spots, { chestL: at(-0.5, -0.1 * w, 0.012), chestR: at(-0.5, 0.1 * w, 0.012), stomach: at(-0.3, 0.02, 0.012), ecg: at(-0.66, 0, 0.03) });
    while (ecgG.children.length) { const c = ecgG.children[0]; ecgG.remove(c); c.traverse(o => o.geometry && o.geometry.dispose()); }
    const yoke = new THREE.Vector3(-0.72, P + 0.135, 0.17); box(0.022, 0.012, 0.03, mats.shell2, yoke.x, yoke.y, yoke.z, ecgG, 0.003);
    [[-0.685, 0.115 * w], [-0.685, -0.115 * w], [-0.6, -0.07 * w]].forEach(([x, z], i) => { const e = at(x, z, 0.002); cyl(0.013, 0.013, 0.003, mats.white, e.x, e.y, e.z, ecgG, 16); cyl(0.0055, 0.0055, 0.006, snapM[i], e.x, e.y + 0.004, e.z, ecgG, 10);
      const pts = [[e.x, e.y + 0.008, e.z]], n = 4; for (let k = 1; k < n; k++) { const t = k / n, x2 = e.x + (yoke.x - e.x) * t, z2 = e.z + (yoke.z - e.z) * t; pts.push([x2, Math.max(clothY(x2, z2), P + 0.1) + 0.012 + 0.01 * Math.sin(t * Math.PI), z2]); } pts.push([yoke.x, yoke.y, yoke.z - 0.012]);
      tube(pts, 0.0012, i === 2 ? snapM[2] : wireM, ecgG, { radial: 5, seg: 28 }); });
  }
  // stethoscope: a chest piece that sits on the spot being listened to, tubing running off toward the provider
  let stethAt = null;
  function placeSteth(key) { stethAt = key; while (stethG.children.length) { const c = stethG.children[0]; stethG.remove(c); c.traverse(o => o.geometry && o.geometry.dispose()); } const q = spots[key]; if (!q) return;
    stethG.position.copy(q); stethG.userData.home = q.clone(); cyl(0.023, 0.023, 0.007, mats.chrome, 0, 0, 0, stethG, 28); cyl(0.019, 0.021, 0.006, mats.alu, 0, 0.006, 0, stethG, 24); cyl(0.005, 0.005, 0.02, mats.chrome, -0.012, 0.014, 0, stethG, 10).rotation.z = 0.9;
    tube([[-0.02, 0.02, 0], [-0.1, 0.07, -q.z * 0.2], [-0.32, 0.2, -q.z * 0.5], [-0.62, 0.42, -q.z * 0.8], [-0.95, 0.75, -q.z]], 0.0042, mats.rubber, stethG, { radial: 8, seg: 40 }); }
  // ---- IV site on the forearm
  const ivSite = new THREE.Vector3(-0.7, P + 0.068, 0.62); box(0.045, 0.003, 0.055, mats.vinylClear, ivSite.x, ivSite.y - 0.002, ivSite.z, g, 0.001); cylZ(0.004, 0.03, M(0xe58fb0, { roughness: 0.4 }), ivSite.x, ivSite.y + 0.003, ivSite.z + 0.02, g, 8);
  // ---- face mask
  const maskG = new THREE.Group(); maskG.userData.dyn = true; maskG.visible = false; maskG.position.copy(NOSE); maskG.userData.home = NOSE.clone(); g.add(maskG);
  const maskFlat = new THREE.Group(); maskG.add(maskFlat);
  { const cu = new THREE.Group(); cu.position.set(0.024, -0.024, 0); cu.scale.set(1.3, 1, 0.98); maskFlat.add(cu); torus(0.039, 0.0135, mats.cushion, 0, 0, 0, cu).rotation.x = Math.PI / 2;
    const d = mesh(new THREE.SphereGeometry(0.044, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.5), mats.clear, 0.024, -0.016, 0, maskFlat); d.scale.set(1.24, 1.0, 0.94);
    cyl(0.0125, 0.014, 0.036, mats.vinylClear, 0.025, 0.046, 0, maskG, 20); const hk = torus(0.021, 0.0022, mats.shell2, 0.025, 0.036, 0, maskG); hk.rotation.x = Math.PI / 2; for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.78; sph(0.0035, mats.shell2, 0.025 + Math.cos(a) * 0.024, 0.036, Math.sin(a) * 0.024, maskG); } }
  // Once the scanned head is in, the mask is rebuilt to fit it: a cushion that follows the face from the bridge of the nose to the chin crease, and a clear shell up to the collar.
  const buildMask = () => { maskG.remove(maskFlat); const n = 44, ring = [], cx = NOSE.x + 0.011;
    for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, c = Math.cos(a), x = cx + 0.042 * c, z = 0.036 * Math.sin(a) * (1 + 0.2 * c); let y = faceY(x, z); if (y < NOSE.y - 0.07) y = NOSE.y - 0.045; ring.push(new THREE.Vector3(x, y, z)); }
    for (let k = 0; k < 3; k++) { const ys = ring.map((q, i) => (ring[(i + n - 1) % n].y + q.y * 2 + ring[(i + 1) % n].y) / 4); ring.forEach((q, i) => { q.y = Math.max(q.y, ys[i]); }); }
    ring.forEach(q => { q.y += 0.0072; q.sub(NOSE); });
    mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ring, true), 88, 0.0105, 12, true), mats.cushion, 0, 0, 0, maskG);
    const rows = 8, pos = [], idx = [], top = [0.025, 0.031];
    for (let r = 0; r <= rows; r++) { const t = r / rows, up = Math.sin(t * Math.PI / 2), inw = 1 - Math.cos(t * Math.PI / 2); for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, q = ring[i], tx = top[0] + 0.0135 * Math.cos(a), tz = 0.0135 * Math.sin(a), y0 = q.y + 0.005; pos.push(q.x + (tx - q.x) * inw, y0 + (top[1] - y0) * up, q.z + (tz - q.z) * inw); } }
    for (let r = 0; r < rows; r++) for (let i = 0; i < n; i++) { const a = r * n + i, b = r * n + (i + 1) % n; idx.push(a, a + n, b, b, a + n, b + n); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals(); mesh(geo, mats.clear, 0, 0, 0, maskG, { shadow: false }); };
  // ---- endotracheal tube. The tube, the tape that secures it, the open mouth, an oral airway and a supraglottic airway are separate pieces.
  const ettG = new THREE.Group(); ettG.userData.dyn = true; ettG.visible = false; ettG.position.copy(NOSE); g.add(ettG);
  const secureG = new THREE.Group(); secureG.userData.dyn = true; secureG.visible = false; secureG.position.copy(NOSE); g.add(secureG);
  const mouthG = new THREE.Group(); mouthG.userData.dyn = true; mouthG.visible = false; mouthG.position.copy(NOSE); g.add(mouthG);
  const opaG = new THREE.Group(); opaG.userData.dyn = true; opaG.visible = false; opaG.position.copy(NOSE); g.add(opaG);
  const lmaG = new THREE.Group(); lmaG.userData.dyn = true; lmaG.visible = false; lmaG.position.copy(NOSE); g.add(lmaG);
  const path = [[0.0348, -0.04, 0], [0.0348, -0.02, 0], [0.0342, -0.004, 0], [0.032, 0.02, 0], [0.028, 0.04, 0], [0.0255, 0.052, 0]];
  let pilot = null;
  { tube(path, 0.0051, mats.vinylClear, ettG, { radial: 14 }); tube(path.map(q => [q[0] + 0.0046, q[1], q[2]]), 0.0009, M(0x2a5fb0), ettG, { radial: 5 });
    cyl(0.0078, 0.0062, 0.022, M(0x7fb7e6, { roughness: 0.3 }), 0.025, 0.057, 0, ettG, 16);
    for (const [y, t] of [[-0.012, 0.0012], [0.004, 0.0006], [0.018, 0.0006]]) cyl(0.0053, 0.0053, t, M(0x16181b), 0.0344 - (y + 0.012) * 0.07, y, 0, ettG, 14);          // depth marks
    // pilot line and balloon lying on the cheek side
    tube([[0.0375, -0.004, 0.005], [0.037, -0.004, 0.02], [0.033, -0.016, 0.032], [0.03, -0.0225, 0.037]], 0.0011, mats.vinylClear, ettG, { radial: 5 }); pilot = sph(0.0075, M(0x7fb7e6, { roughness: 0.3 }), 0.029, -0.0235, 0.042, ettG); pilot.scale.set(1, 0.3, 1.5); pilot.rotation.x = 0.5;
    // tape wrapped round the tube at the lips, with strips onto both cheeks
    cyl(0.0057, 0.0057, 0.011, tapeM, 0.0345, -0.0095, 0, secureG, 14); tubeTape.position.copy(NOSE).negate(); secureG.add(tubeTape);
    const cav = sph(1, M(0x180809, { roughness: 0.9 }), 0.0348, -0.0235, 0, mouthG, { shadow: false }); cav.scale.set(0.0075, 0.0042, 0.0185);
    const fl = box(0.014, 0.004, 0.03, M(0x2fa35a, { roughness: 0.45 }), 0.0348, -0.0185, 0, opaG, 0.0018); void fl; cyl(0.0052, 0.0052, 0.004, M(0xf1f1ec, { roughness: 0.5 }), 0.0348, -0.016, 0, opaG, 12);
    tube(path, 0.0086, mats.vinylClear, lmaG, { radial: 14 }); cyl(0.0098, 0.0082, 0.024, M(0xf1f1ec, { roughness: 0.4 }), 0.025, 0.058, 0, lmaG, 16); cyl(0.0092, 0.0092, 0.007, M(0x9fd4c6, { roughness: 0.4 }), 0.0338, 0.006, 0, lmaG, 14);
    tube([[0.041, -0.004, 0.004], [0.041, -0.004, 0.02], [0.036, -0.016, 0.033]], 0.0011, mats.vinylClear, lmaG, { radial: 5 }); const lp = sph(0.0075, M(0x9fd4c6, { roughness: 0.3 }), 0.034, -0.02, 0.04, lmaG); lp.scale.set(1, 0.55, 1.5); }
  placeOnBody();

  // ---- animation helpers: sensors and airway devices ease into place instead of appearing
  const K1 = {}, back = k => { const c = 1.4, q = k - 1; return 1 + (c + 1) * q * q * q + c * q * q; };
  const ease = (key, on, dt, dur = 0.42) => { let k = K1[key] == null ? (on ? 1 : 0) : K1[key]; k = Math.max(0, Math.min(1, k + (on ? dt : -dt * 1.6) / dur)); K1[key] = k; return k; };
  const drop = (grp, key, on, dt, lift = 0.09, dur) => { const k = ease(key, on, dt, dur), e = back(k), h = grp.userData.home; const was = grp.visible; grp.visible = k > 0.01; if (grp.visible) { grp.position.set(h.x, h.y + (1 - e) * lift, h.z); grp.scale.setScalar(0.55 + 0.45 * Math.min(1.06, e)); } return was !== grp.visible || (k > 0 && k < 1); };
  const tw = { t: -9, n: 0, s: 1 };
  const api = { group: g, NOSE, CONN, ivSite, arms, P, headInfo: null, spots,
    // Named points in the room that the interface can pin markers to.
    point(name) { const R = arms[1], L = arms[-1], q = new THREE.Vector3(); switch (name) {
      case 'face': return q.copy(NOSE).add(new THREE.Vector3(0.012, 0.02, 0)); case 'mouth': return q.copy(NOSE).add(new THREE.Vector3(0.036, -0.012, 0)); case 'eyes': return q.copy(NOSE).add(new THREE.Vector3(-0.05, -0.012, 0.03));
      case 'jaw': return q.copy(NOSE).add(new THREE.Vector3(0.06, -0.05, -0.05)); case 'crown': return q.set(NOSE.x - 0.2, P + 0.07, 0); case 'pilot': return q.copy(NOSE).add(new THREE.Vector3(0.03, -0.02, 0.045)); case 'tube': return q.copy(NOSE).add(new THREE.Vector3(0.028, 0.05, 0));
      case 'finger': return q.set(R.Wr[0] - 0.031, R.Wr[1] + 0.04, R.Wr[2] + 0.17); case 'band': return q.set(R.Wr[0], R.Wr[1] + 0.04, R.Wr[2] - 0.028); case 'iv': return q.copy(ivSite).add(new THREE.Vector3(0, 0.03, -0.13));
      case 'arm': return q.set((L.S[0] + L.E[0]) / 2, L.E[1] + 0.07, L.S[2] + (L.E[2] - L.S[2]) * 0.76); case 'nerve': return q.set(L.Wr[0] + 0.012, L.Wr[1] + 0.045, L.Wr[2] + 0.09);
      case 'shoulders': return q.set(-0.74, P + 0.19, 0.0); case 'chin': return q.copy(NOSE).add(new THREE.Vector3(0.085, -0.03, 0.02));
      default: return spots[name] ? q.copy(spots[name]) : q.copy(NOSE); } },
    twitch(n) { tw.t = 0; tw.n = n; },
    setBuild(def) { const bmi = def.wt / ((def.ht / 100) ** 2); B.belly = THREE.MathUtils.clamp(0.72 + (bmi - 18) * 0.036, 0.85, 1.75); B.wide = THREE.MathUtils.clamp(0.9 + (bmi - 20) * 0.012, 0.94, 1.18); buildCloth(); placeOnBody(); stethAt = null; drape.visible = screen.visible = drapeKit.visible; hooks.changed && hooks.changed(); },
    // st: breath, probe, ecg, cuff, nerve, mask, ett, tubeK (0..1 how far the tube is in), lma, opa, mouthOpen, secured, cuffUp, taped, steth ('chestL' | 'chestR' | 'stomach' | null), draped
    update(st, t, dt = 0.016) { let moved = false;
      breathe(gown, st.breath); if (blanket.visible) breathe(blanket, st.breath);
      const all = !!st.monitors; moved = drop(probeG, 'probe', all || !!st.probe, dt) || moved; moved = drop(cuffG, 'cuff', all || !!st.cuff, dt, 0.07) || moved; moved = drop(ecgG, 'ecg', all || !!st.ecg, dt, 0.06) || moved; moved = drop(nerveG, 'nerve', !!st.nerve, dt, 0.06) || moved;
      led.visible = Math.sin(t * 9) > -0.3;
      const mk = ease('mask', !!st.mask && !st.ett && !st.lma, dt, 0.38), me = mk * mk * (3 - 2 * mk), mv = mk > 0.01; if (mv !== maskG.visible || (mk > 0 && mk < 1)) moved = true; maskG.visible = mv; if (mv) { maskG.position.set(NOSE.x - (1 - me) * 0.05, NOSE.y + (1 - me) * 0.13, NOSE.z); maskG.rotation.z = -(1 - me) * 0.5; }
      const tk = st.tubeK == null ? (st.ett ? 1 : 0) : st.tubeK, tv = tk > 0.005; if (tv !== ettG.visible || (tk > 0 && tk < 1)) moved = true; ettG.visible = tv; if (tv) ettG.position.set(NOSE.x - (1 - tk) * 0.012, NOSE.y + (1 - tk) * 0.15, NOSE.z);
      if (pilot) pilot.scale.y = st.cuffUp ? 0.62 : 0.3;
      const sec = !!st.secured && tk >= 1; if (sec !== secureG.visible) { secureG.visible = sec; moved = true; }
      const lm = !!st.lma; if (lm !== lmaG.visible) { lmaG.visible = lm; moved = true; } const op = !!st.opa && !st.ett && !st.lma && tk <= 0; if (op !== opaG.visible) { opaG.visible = op; moved = true; }
      const open = !!(st.mouthOpen || st.ett || st.lma || tk > 0); mouthG.visible = open; if (mouth && mouth.isOpen !== open) { setMouth(open); moved = true; }
      if (eyeTape.visible !== !!st.taped) { eyeTape.visible = !!st.taped; moved = true; }
      if ((st.steth || null) !== stethAt && st.steth) placeSteth(st.steth); moved = drop(stethG, 'steth', !!st.steth, dt, 0.12, 0.3) || moved; if (!st.steth && !stethG.visible) stethAt = null;
      // train-of-four: four stimuli half a second apart; the thumb jerks on each one that still gets through
      const th = arms[-1].thumb; if (tw.t >= 0 && tw.t < 2.4) { tw.t += dt; const i = Math.floor(tw.t / 0.5), ph = tw.t - i * 0.5, amp = i < tw.n ? Math.max(0.25, 1 - i * 0.22) : 0, a = ph < 0.07 ? ph / 0.07 : Math.max(0, 1 - (ph - 0.07) / 0.2); th.rotation.y = -0.6 * amp * a; th.rotation.x = 0.25 * amp * a; moved = true; } else if (th.rotation.y) { th.rotation.set(0, 0, 0); moved = true; }
      const d = !!st.draped; if (drape.visible !== d) { drape.visible = screen.visible = drapeKit.visible = d; blanket.visible = strap.visible = !d; moved = true; }
      if (moved) hooks.changed && hooks.changed(); },
  };
  return api;
}
