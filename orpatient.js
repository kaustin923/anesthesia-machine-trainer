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
      const d = new Float32Array(h); for (let b = 1; b < nz - 1; b++) for (let a = 1; a < nx - 1; a++) { let m = 0; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) m = Math.max(m, h[(b + v) * nx + a + u]); d[b * nx + a] = m; } scan = { c, x0, z0, nx, nz, h: d }; buildCloth(); buildTapes(); buildMask(); drape.visible = screen.visible = drapeKit.visible; } ring.position.y = occY - 0.012; addCap(crownX, occY);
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
    limb([-0.034, 0, s * 0.03], [-0.062, 0.008, s * 0.066], 0.0125, 0.0098, skinM, h); limb([-0.062, 0.008, s * 0.066], [-0.07, 0.018, s * 0.1], 0.0098, 0.008, skinM, h); return h; };
  const arms = {};
  for (const s of [1, -1]) { const S = [-0.72, P + 0.08, s * 0.2], E = [-0.705, P + 0.046, s * 0.48], Wr = [-0.695, P + 0.03, s * 0.715], mid = S.map((v, i) => v + (E[i] - v) * 0.52);
    limb(S, E, 0.054, 0.043, skinM, g); limb(E, Wr, 0.043, 0.029, skinM, g); limb(S, mid, 0.059, 0.052, gownM, g); const h = hand(s); h.position.set(...Wr); g.add(h); arms[s] = { S, E, Wr }; }
  // ---- monitoring (hidden until applied)
  const mon = new THREE.Group(); mon.userData.dyn = true; mon.visible = false; g.add(mon);
  { const a = arms[-1], c0 = a.S.map((v, i) => v + (a.E[i] - v) * 0.56), c1 = a.S.map((v, i) => v + (a.E[i] - v) * 0.97); limb(c0, c1, 0.054, 0.05, mats.navy, mon);
    const l = arms[1], tipZ = l.Wr[2] + 0.097 + 0.044 + 0.03; box(0.024, 0.022, 0.05, mats.white, l.Wr[0] - 0.031, l.Wr[1] + 0.022, tipZ, mon, 0.007); box(0.01, 0.004, 0.02, mats.shell2, l.Wr[0] - 0.031, l.Wr[1] + 0.034, tipZ, mon, 0.001); }
  const led = sph(0.006, glow(0xff2a18, 4), arms[1].Wr[0] - 0.031, arms[1].Wr[1] + 0.012, arms[1].Wr[2] + 0.165, mon, { dyn: true });
  // ---- IV site on the left forearm
  const ivSite = new THREE.Vector3(-0.7, P + 0.068, 0.62); box(0.045, 0.003, 0.055, mats.vinylClear, ivSite.x, ivSite.y - 0.002, ivSite.z, g, 0.001); cylZ(0.004, 0.03, M(0xe58fb0, { roughness: 0.4 }), ivSite.x, ivSite.y + 0.003, ivSite.z + 0.02, g, 8);
  // ---- face mask
  const maskG = new THREE.Group(); maskG.userData.dyn = true; maskG.visible = false; maskG.position.copy(NOSE); g.add(maskG);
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
  // ---- endotracheal tube, taped
  const ettG = new THREE.Group(); ettG.userData.dyn = true; ettG.visible = false; ettG.position.copy(NOSE); g.add(ettG);
  { const path = [[0.0348, -0.04, 0], [0.0348, -0.02, 0], [0.0342, -0.004, 0], [0.032, 0.02, 0], [0.028, 0.04, 0], [0.0255, 0.052, 0]];
    tube(path, 0.0051, mats.vinylClear, ettG, { radial: 14 }); tube(path.map(q => [q[0] + 0.0046, q[1], q[2]]), 0.0009, M(0x2a5fb0), ettG, { radial: 5 });
    cyl(0.0078, 0.0062, 0.022, M(0x7fb7e6, { roughness: 0.3 }), 0.025, 0.057, 0, ettG, 16); tubeTape.position.copy(NOSE).negate(); ettG.add(tubeTape);
    // dark mouth behind the parted lips, tape wrapped round the tube at the lips, pilot line and balloon lying on the cheek side
    const cav = sph(1, M(0x180809, { roughness: 0.9 }), 0.0348, -0.0235, 0, ettG, { shadow: false }); cav.scale.set(0.0075, 0.0042, 0.0185);
    cyl(0.0057, 0.0057, 0.011, tapeM, 0.0345, -0.0095, 0, ettG, 14);
    tube([[0.0375, -0.004, 0.005], [0.037, -0.004, 0.02], [0.033, -0.016, 0.032], [0.03, -0.0225, 0.037]], 0.0011, mats.vinylClear, ettG, { radial: 5 }); const pb = sph(0.0075, M(0x7fb7e6, { roughness: 0.3 }), 0.029, -0.0235, 0.042, ettG); pb.scale.set(1, 0.55, 1.5); pb.rotation.x = 0.5; }

  const api = { group: g, NOSE, CONN, ivSite, arms, P, headInfo: null,
    setBuild(def) { const bmi = def.wt / ((def.ht / 100) ** 2); B.belly = THREE.MathUtils.clamp(0.72 + (bmi - 18) * 0.036, 0.85, 1.75); B.wide = THREE.MathUtils.clamp(0.9 + (bmi - 20) * 0.012, 0.94, 1.18); buildCloth(); drape.visible = screen.visible = drapeKit.visible; hooks.changed && hooks.changed(); },
    update(st, t) { breathe(gown, st.breath); if (blanket.visible) breathe(blanket, st.breath); mon.visible = !!st.monitors; led.visible = Math.sin(t * 9) > -0.3; maskG.visible = !!st.mask && !st.ett; ettG.visible = !!st.ett; eyeTape.visible = !!st.taped; if (mouth && mouth.isOpen !== !!st.ett) { setMouth(!!st.ett); hooks.changed && hooks.changed(); }
      const d = !!st.draped; if (drape.visible !== d) { drape.visible = screen.visible = drapeKit.visible = d; blanket.visible = strap.visible = !d; hooks.changed && hooks.changed(); } },
  };
  return api;
}
