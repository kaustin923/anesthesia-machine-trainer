// Shared building kit for the operating room: materials, shape helpers, labels, and static-mesh merging.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { canvasTex } from './ortex.js';

// Box-projected UVs in metres, so every surface gets the same texel density whatever its size.
export function worldUV(geo, s = 1) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i)); let u, v;
    if (ay >= ax && ay >= az) { u = p.getX(i); v = p.getZ(i); } else if (ax >= az) { u = p.getZ(i); v = p.getY(i); } else { u = p.getX(i); v = p.getY(i); } uv[i * 2] = u * s; uv[i * 2 + 1] = v * s; }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return geo;
}

export function makeKit(T) {
  const V2 = (a, b = a) => new THREE.Vector2(a, b);
  const rep = (t, x, y = x) => { const c = t.clone(); c.repeat.set(x, y); c.needsUpdate = true; return c; };
  const M = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0, ...o });
  const cloth = (color, normal, n = 10, k = 0.6, o = {}) => M(color, { roughness: 0.92, normalMap: rep(normal, n), normalScale: V2(k), ...o });
  const plastic = (color, o = {}) => M(color, { roughness: 1, roughnessMap: rep(T.grainRough, 16), normalMap: rep(T.grainNormal, 16), normalScale: V2(0.22), ...o });
  const paint = (color, r = 0.42) => M(color, { roughness: r });
  const clearM = (color, opacity, o = {}) => new THREE.MeshPhysicalMaterial({ color, transparent: true, opacity, roughness: 0.06, metalness: 0, envMapIntensity: 1.6, depthWrite: false, side: THREE.DoubleSide, ...o });
  const glow = (color, k = 1) => new THREE.MeshStandardMaterial({ color: 0x000000, emissive: color, emissiveIntensity: k, roughness: 0.4 });
  const mats = {
    steel: M(0xd6dadd, { metalness: 1, roughness: 1, roughnessMap: rep(T.brushRough, 3), normalMap: rep(T.brushNormal, 3), normalScale: V2(0.3) }),
    chrome: M(0xe8ecef, { metalness: 1, roughness: 0.09 }), alu: M(0xb9bec3, { metalness: 0.9, roughness: 0.42 }),
    shell: plastic(0xdcdfdb), shell2: plastic(0x8f979d), dark: plastic(0x2b2f34), black: plastic(0x141618), white: plastic(0xf1f2ef), cream: plastic(0xe7e3d6),
    rubber: M(0x17181a, { roughness: 0.88 }), pad: M(0x1b1d20, { roughness: 0.5, normalMap: rep(T.wrinkleNormal, 2.5), normalScale: V2(0.12) }),
    drape: cloth(0x2f73b4, T.wrinkleNormal, 2.2, 0.55), towel: cloth(0x2a7fa6, T.weaveNormal, 14, 0.8), blanket: cloth(0xcfcbbd, T.waffleNormal, 9, 0.9), sheet: cloth(0xe9edf0, T.wrinkleNormal, 3, 0.35),
    gown: cloth(0xa7c3d8, T.weaveNormal, 22, 0.5), scrubA: cloth(0x4f7fae, T.weaveNormal, 20, 0.45), scrubB: cloth(0x2f8581, T.weaveNormal, 20, 0.45), scrubC: cloth(0x34507f, T.weaveNormal, 20, 0.45),
    capB: cloth(0x8ebbe0, T.wrinkleNormal, 9, 0.9), maskB: cloth(0xa9d3ea, T.weaveNormal, 40, 0.5), navy: cloth(0x1c2f55, T.weaveNormal, 30, 0.6), foam: cloth(0x6f7f95, T.grainNormal, 20, 0.8),
    skin: M(0xc9997c, { roughness: 0.58, normalMap: rep(T.skinNormal, 18), normalScale: V2(0.18) }), skinB: M(0x8a5a40, { roughness: 0.55 }), skinC: M(0xd9b08f, { roughness: 0.58 }),
    glove: M(0xe6dcc6, { roughness: 0.45 }), gloveBlue: M(0x4f6fc0, { roughness: 0.4 }), shoe: M(0x2d3138, { roughness: 0.7 }),
    o2: paint(0x1f9a4c), n2o: paint(0x2360c8), air: paint(0xe9c21d), vac: paint(0xf2f2ee), wagd: paint(0x7a3fa8), red: paint(0xc23028), sevo: paint(0xf0cc1e), iso: paint(0x7a4ab8), sharps: M(0xcc2f25, { roughness: 0.35 }),
    cartBlue: paint(0x2b5c9c, 0.36), cartBlue2: paint(0x3470b8, 0.34), wall: M(0xd3ded8, { roughness: 0.5 }), door: paint(0xb9c6ce, 0.4), laminate: paint(0xd9dcd6, 0.35),
    glass: clearM(0xe9f4ff, 0.16), clear: clearM(0xeef6ff, 0.3), vinylClear: clearM(0xf4f8ff, 0.42, { roughness: 0.25 }), cushion: clearM(0xbfe3ee, 0.72, { roughness: 0.3 }), fluid: clearM(0xdfefff, 0.5, { roughness: 0.02 }),
    darkGlass: M(0x0b0f12, { roughness: 0.06, metalness: 0.2 }), lime: M(0xf1eee4, { roughness: 1, normalMap: rep(T.granNormal, 40), normalScale: V2(1) }),
  };
  const mesh = (geo, mat, x = 0, y = 0, z = 0, parent, o = {}) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = o.shadow !== false && !mat.transparent; m.receiveShadow = true; if (o.dyn) m.userData.dyn = true; if (parent) parent.add(m); return m; };
  const box = (w, h, d, mat, x, y, z, p, r = 0.004, o) => { const rr = Math.min(r, Math.min(w, h, d) / 2 - 0.0004); return mesh(worldUV(rr > 0.0007 ? new RoundedBoxGeometry(w, h, d, 2, rr) : new THREE.BoxGeometry(w, h, d)), mat, x, y, z, p, o); };
  const cyl = (r1, r2, h, mat, x, y, z, p, seg = 28, o) => mesh(new THREE.CylinderGeometry(r1, r2, h, seg), mat, x, y, z, p, o);
  const cylX = (r, len, mat, x, y, z, p, seg, o) => { const m = cyl(r, r, len, mat, x, y, z, p, seg, o); m.rotation.z = Math.PI / 2; return m; };
  const cylZ = (r, len, mat, x, y, z, p, seg, o) => { const m = cyl(r, r, len, mat, x, y, z, p, seg, o); m.rotation.x = Math.PI / 2; return m; };
  const sph = (r, mat, x, y, z, p, o) => mesh(new THREE.SphereGeometry(r, 24, 16), mat, x, y, z, p, o);
  const torus = (R, r, mat, x, y, z, p, arc = Math.PI * 2, o) => mesh(new THREE.TorusGeometry(R, r, 12, 40, arc), mat, x, y, z, p, o);
  const lathe = (pts, mat, x, y, z, p, seg = 36, o) => mesh(new THREE.LatheGeometry(pts.map(q => new THREE.Vector2(q[0], q[1])), seg), mat, x, y, z, p, o);
  const curve = pts => new THREE.CatmullRomCurve3(pts.map(q => q.isVector3 ? q : new THREE.Vector3(...q)), false, 'centripetal');
  const tube = (pts, radius, mat, p, o = {}) => { const c = curve(pts); return mesh(new THREE.TubeGeometry(c, o.seg || Math.max(16, Math.ceil(c.getLength() * 90)), radius, o.radial || 10, false), mat, 0, 0, 0, p, o); };
  // corrugated breathing hose: ribbed relief repeated along its length
  const hose = (pts, radius, p, o = {}) => { const c = curve(pts), len = c.getLength(); const m = new THREE.MeshPhysicalMaterial({ color: o.color || 0xf3f6f8, roughness: 0.42, transparent: true, opacity: 0.93, normalMap: rep(T.ribNormal, len / 0.028, 1), normalScale: V2(1.6) });
    const t = mesh(new THREE.TubeGeometry(c, Math.ceil(len * 120), radius, 12, false), m, 0, 0, 0, p, o); t.castShadow = true; return t; };
  const limb = (a, b, ra, rb, mat, p, o) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), len = d.length(), g = new THREE.Group(); g.position.copy(A).addScaledVector(d, 0.5); g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    mesh(new THREE.CylinderGeometry(rb, ra, len, 20, 1, true), mat, 0, 0, 0, g, o); mesh(new THREE.SphereGeometry(ra, 20, 12), mat, 0, -len / 2, 0, g, o); mesh(new THREE.SphereGeometry(rb, 20, 12), mat, 0, len / 2, 0, g, o); if (p) p.add(g); return g; };
  // printed label / decal on a thin plane facing +z
  const decal = (w, h, draw, x, y, z, p, o = {}) => { const px = o.px || 256, t = canvasTex(px, Math.max(8, Math.round(px * h / w)), draw); const m = o.emissive ? new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: o.emissive, roughness: 0.25 }) : new THREE.MeshStandardMaterial({ map: t, roughness: o.rough ?? 0.55, transparent: !!o.alpha, polygonOffset: true, polygonOffsetFactor: -2 });
    const q = mesh(new THREE.PlaneGeometry(w, h), m, x, y, z, p, { shadow: false, dyn: o.dyn }); if (o.rx) q.rotation.x = o.rx; if (o.ry) q.rotation.y = o.ry; if (o.rz) q.rotation.z = o.rz; q.userData.tex = t; return q; };
  const text = (str, o = {}) => (g, w, h) => { g.fillStyle = o.bg || '#f4f4f0'; g.fillRect(0, 0, w, h); if (o.band) { g.fillStyle = o.band; g.fillRect(0, 0, w, h * 0.28); } g.fillStyle = o.fg || '#1b1f24'; g.textAlign = 'center'; g.textBaseline = 'middle'; const lines = String(str).split('\n'); const fs = Math.min(h / (lines.length + 0.4), w / (Math.max(...lines.map(l => l.length)) * 0.78)); g.font = `700 ${fs}px Arial, sans-serif`; lines.forEach((l, i) => g.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * fs * 1.05 + (o.band ? h * 0.1 : 0))); };
  const caster = (p, x, z, r = 0.045, y0 = 0) => { const g = new THREE.Group(); g.position.set(x, y0, z); p.add(g); cyl(0.012, 0.012, 0.03, mats.chrome, 0, r * 2 + 0.02, 0, g, 12); box(0.05, 0.035, 0.03, mats.shell2, 0, r * 1.75, 0.012, g, 0.008);
    for (const s of [1, -1]) { cylX(r, 0.018, mats.rubber, s * 0.017, r, 0.02, g, 20); cylX(r * 0.55, 0.02, mats.shell2, s * 0.017, r, 0.02, g, 14); } return g; };
  // Merge every static mesh under a root that shares a material into one draw call.
  function bake(root) {
    root.updateMatrixWorld(true); const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), buckets = new Map(), kill = [];
    const skip = o => { if (o.children.length || o.userData.keep) return true; for (let q = o; q && q !== root; q = q.parent) if (q.userData.dyn || !q.visible) return true; return false; };
    root.traverse(o => { if (!o.isMesh || skip(o)) return; const key = o.material.uuid + (o.castShadow ? 's' : 'n'); const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)); if (!buckets.has(key)) buckets.set(key, { mat: o.material, cast: o.castShadow, geos: [], station: o.userData.station }); buckets.get(key).geos.push(g); kill.push(o); });
    kill.forEach(o => { o.parent.remove(o); o.geometry.dispose(); });
    buckets.forEach(b => { const m = new THREE.Mesh(mergeGeometries(b.geos, false), b.mat); m.castShadow = b.cast; m.receiveShadow = true; if (b.station) m.userData.station = b.station; root.add(m); b.geos.forEach(g => g.dispose()); });
    return root;
  }
  return { T, M, mats, rep, V2, cloth, plastic, paint, clearM, glow, mesh, box, cyl, cylX, cylZ, sph, torus, lathe, curve, tube, hose, limb, decal, text, caster, bake, canvasTex };
}
