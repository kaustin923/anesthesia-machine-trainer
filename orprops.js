// Hands-on equipment: the laryngoscope, suction and tracheal tubes are real objects that are picked up, tested and put where they will be needed.
import * as THREE from 'three';

export function buildProps(K, scene, { cart, patient, P, camera, changed }) {
  const { mats, M, mesh, box, cyl, cylX, sph, tube, decal, text, glow, clearM } = K;
  const V = (x, y, z) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion();
  const basis = (x, y, z) => Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(...x).normalize(), V(...y).normalize(), V(...z).normalize()));
  const props = {}, all = [];
  cart.updateMatrixWorld(true);
  const cw = (x, y, z) => V(x, y, z).applyMatrix4(cart.matrixWorld), cq = cart.getWorldQuaternion(Q()), TOP = 0.9155;
  const onCart = (x, z, ry = 0, lift = 0) => ({ p: cw(x, TOP + lift, z), q: cq.clone().multiply(Q().setFromAxisAngle(V(0, 1, 0), ry)) });

  function make(id, len, heldQ, build) {
    const g = new THREE.Group(); g.userData.dyn = true; scene.add(g); const pr = { id, g, len, heldQ, poses: {}, at: 'home', mv: null, k: {}, tg: {}, on: {} };
    build(g, pr); g.traverse(o => { o.userData.prop = id; o.userData.station = 'airway'; }); props[id] = pr; all.push(pr); return pr;
  }
  const place = (pr, pose) => { pr.g.position.copy(pose.p); pr.g.quaternion.copy(pose.q); };

  // ---------------- laryngoscope: handle hangs below the hinge (-y), the blade points along +x when it is snapped open
  const metalD = mats.chrome.clone(); metalD.side = THREE.DoubleSide;
  const scope = make('scope', 0.2, Q().setFromEuler(new THREE.Euler(0.12, -0.45, 0.1)), (g, pr) => {
    cyl(0.0135, 0.0135, 0.105, M(0x8d949a, { metalness: 0.9, roughness: 0.55, normalMap: K.rep(K.T.grainNormal, 5), normalScale: K.V2(0.7) }), 0, -0.073, 0, g, 22);
    cyl(0.0142, 0.0142, 0.012, mats.chrome, 0, -0.131, 0, g, 22); cyl(0.0143, 0.0143, 0.007, M(0x2fa35a, { roughness: 0.4 }), 0, -0.017, 0, g, 22); cyl(0.0138, 0.0128, 0.008, mats.chrome, 0, -0.0095, 0, g, 22);
    box(0.034, 0.012, 0.017, mats.chrome, 0.009, 0.0, 0, g, 0.003);
    const bl = new THREE.Group(); bl.position.set(0.019, 0.007, 0); g.add(bl); pr.blade = bl;
    const L = 0.125, n = 26, cy = x => -1.25 * x * x, w = x => 0.024 * (1 - 0.45 * (x / L) ** 2) * Math.min(1, (L - x) / 0.012 + 0.45), fh = x => 0.0165 * Math.max(0, 1 - (x / L) ** 1.6);
    const strip = (pt) => { const pos = [], idx = []; for (let i = 0; i <= n; i++) { const x = L * i / n; pos.push(...pt(x, 0), ...pt(x, 1)); if (i) idx.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2); } const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals(); return mesh(geo, metalD, 0, 0, 0, bl); };
    strip((x, s) => [x, cy(x), (s - 0.5) * w(x)]); strip((x, s) => [x, cy(x) + s * fh(x), -w(x) / 2]); strip((x, s) => [x, cy(x) + fh(x), -w(x) / 2 + s * 0.006 * Math.max(0, 1 - x / L)]);
    box(0.022, 0.012, 0.018, mats.chrome, 0.004, 0.004, 0, bl, 0.003);
    tube([[0.006, 0.006, -0.008], [0.04, cy(0.04) + 0.006, -0.0085], [0.078, cy(0.078) + 0.005, -0.0075]], 0.0017, mats.alu, bl, { radial: 6 });
    const bulbM = glow(0xfff3d6, 0); pr.bulb = bulbM; sph(0.0032, bulbM, 0.081, cy(0.081) + 0.0052, -0.0072, bl, { shadow: false });
    const lamp = new THREE.PointLight(0xfff1d8, 0, 0.7, 2); lamp.position.set(0.09, cy(0.09) + 0.012, -0.004); bl.add(lamp); pr.lamp = lamp;
    pr.k = { open: 0, light: 0, lift: 0 }; pr.tg = { open: 0, light: 0, lift: 0 }; pr.bright = 1;
    pr.apply = () => { bl.rotation.z = -1.5 * (1 - pr.k.open); const lv = pr.k.light * pr.bright; bulbM.emissiveIntensity = 9 * lv; lamp.intensity = 0.5 * lv; };
  });
  // ---------------- suction: rigid Yankauer tip on tubing, regulator with a gauge on the cart pole
  const tintM = clearM(0xa9dcee, 0.78, { roughness: 0.18 });
  const yank = make('yank', 0.28, Q().setFromEuler(new THREE.Euler(0.5, -0.25, 0.12)), (g, pr) => {
    for (let i = 0; i < 6; i++) cylX(0.0068, 0.011, tintM, 0.012 + i * 0.014, 0, 0, g, 12); cylX(0.0058, 0.095, tintM, 0.047, 0, 0, g, 12); cylX(0.0046, 0.012, M(0xf1f1ec, { roughness: 0.5 }), -0.004, 0, 0, g, 10);
    cyl(0.0035, 0.0035, 0.006, M(0x7fb7e6, { roughness: 0.4 }), 0.07, 0.0068, 0, g, 10);                                                   // thumb port
    tube([[0.094, 0, 0], [0.17, 0, 0], [0.225, 0.012, 0], [0.258, 0.032, 0]], 0.0043, tintM, g, { radial: 10 }); const tip = sph(0.0066, tintM, 0.261, 0.034, 0, g); tip.scale.set(1.25, 1, 1);
    pr.k = { suck: 0 }; pr.tg = { suck: 0 }; pr.apply = () => {};
  });
  const port = cw(0.17, 0.522, 0.05), hoseM = clearM(0xe9f1f4, 0.55, { roughness: 0.3 }); let hose = null;
  const drawHose = () => { const a = V(-0.012, 0, 0).applyQuaternion(yank.g.quaternion).add(yank.g.position), back = V(-1, 0, 0).applyQuaternion(yank.g.quaternion), d = a.distanceTo(port), sag = Math.max(0.05, 1.75 - d) * 0.42;
    const pts = [a, a.clone().addScaledVector(back, 0.07).add(V(0, -0.015, 0)), a.clone().lerp(port, 0.45).add(V(0, -sag, 0)), port.clone().add(V(0, 0.09, 0)), port];
    const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), 44, 0.0042, 7, false); if (hose) { hose.geometry.dispose(); hose.geometry = geo; } else { hose = mesh(geo, hoseM, 0, 0, 0, scene, { shadow: false }); hose.userData.dyn = true; } };
  // regulator
  const reg = new THREE.Group(); reg.position.copy(cw(0.262, 1.1, -0.148)); reg.quaternion.copy(cq); reg.userData.dyn = true; scene.add(reg);
  box(0.078, 0.1, 0.04, mats.shell, 0, 0, 0, reg, 0.008); cyl(0.012, 0.012, 0.03, mats.chrome, 0.008, 0, -0.03, reg, 10).rotation.x = Math.PI / 2;
  decal(0.058, 0.058, (c, w, h) => { c.fillStyle = '#dcdfdb'; c.fillRect(0, 0, w, h); c.fillStyle = '#f8f8f3'; c.beginPath(); c.arc(w / 2, h / 2, w * 0.47, 0, 7); c.fill(); c.lineWidth = 10; c.strokeStyle = '#2fa35a'; c.beginPath(); c.arc(w / 2, h / 2, w * 0.4, Math.PI * 0.75, Math.PI * 1.35); c.stroke(); c.strokeStyle = '#e0b21c'; c.beginPath(); c.arc(w / 2, h / 2, w * 0.4, Math.PI * 1.35, Math.PI * 1.85); c.stroke(); c.strokeStyle = '#c23028'; c.beginPath(); c.arc(w / 2, h / 2, w * 0.4, Math.PI * 1.85, Math.PI * 2.25); c.stroke();
    c.strokeStyle = '#20262b'; c.lineWidth = 3; c.fillStyle = '#20262b'; c.font = '700 20px Arial'; c.textAlign = 'center'; for (let i = 0; i <= 6; i++) { const a = Math.PI * (0.75 + i * 0.25); c.beginPath(); c.moveTo(w / 2 + Math.cos(a) * w * 0.3, h / 2 + Math.sin(a) * h * 0.3); c.lineTo(w / 2 + Math.cos(a) * w * 0.36, h / 2 + Math.sin(a) * h * 0.36); c.stroke(); } c.fillText('mmHg', w / 2, h * 0.72); c.font = '700 17px Arial'; c.fillText('0', w * 0.27, h * 0.68); c.fillText('300', w * 0.72, h * 0.68); }, 0, 0.014, 0.0205, reg, { px: 256 });
  const needle = new THREE.Group(); needle.position.set(0, 0.014, 0.0222); reg.add(needle); box(0.0022, 0.022, 0.001, mats.red, 0, 0.009, 0, needle, 0); cyl(0.0035, 0.0035, 0.002, mats.dark, 0, 0, 0, needle, 12).rotation.x = Math.PI / 2;
  const knob = cyl(0.014, 0.014, 0.014, mats.dark, 0, -0.033, 0.026, reg, 16); knob.rotation.x = Math.PI / 2; const kmark = box(0.003, 0.012, 0.002, mats.white, 0, -0.027, 0.034, reg, 0); void kmark;
  decal(0.05, 0.011, text('SUCTION', { bg: '#dcdfdb' }), 0, 0.045, 0.0205, reg); reg.traverse(o => { o.userData.prop = 'yank'; o.userData.station = 'airway'; });
  const gauge = { k: 0, tg: 0 };

  // ---------------- tracheal tubes: connector at the origin, tip at +x, natural curve toward +z, printed side up (+y)
  const SIZES = ['6.5', '7.0', '7.5', '8.0'], cuffM = clearM(0xe6f4ff, 0.34, { roughness: 0.12 }), blueM = M(0x7fb7e6, { roughness: 0.3 }), lineM = M(0x2a5fb0);
  const syr = new THREE.Group(); syr.userData.dyn = true; syr.visible = false; cylX(0.0062, 0.05, mats.clear, -0.03, 0, 0, syr, 12); cylX(0.0022, 0.008, mats.white, -0.002, 0, 0, syr, 8); const plunger = new THREE.Group(); syr.add(plunger); cylX(0.0052, 0.004, mats.dark, -0.012, 0, 0, plunger, 10); cylX(0.002, 0.05, mats.white, -0.038, 0, 0, plunger, 6); cylX(0.0075, 0.002, mats.white, -0.063, 0, 0, plunger, 12);
  const tubes = SIZES.map((sz, i) => make('tube' + sz, 0.32, Q().setFromEuler(new THREE.Euler(1.15, 0, 0.0)), (g, pr) => {
    const r = 0.0044 + i * 0.0004, pts = [[0, 0, 0], [0.1, 0, 0.006], [0.2, 0, 0.026], [0.295, 0, 0.06]];
    tube(pts, r, mats.vinylClear, g, { radial: 12 }); tube(pts.map(q => [q[0], q[1] + r * 0.85, q[2]]), 0.0008, lineM, g, { radial: 4 });
    cylX(0.0078, 0.018, blueM, -0.011, 0, 0, g, 16); cylX(0.0056, 0.012, blueM, 0.004, 0, 0, g, 12);
    const cu = sph(1, cuffM, 0.243, 0, 0.0405, g, { shadow: false }); cu.rotation.y = -0.36; pr.cuff = cu; pr.r = r;
    for (const x of [0.2, 0.213]) { const b = cyl(r * 1.04, r * 1.04, 0.0012, M(0x16181b), x, 0, 0.026 + (x - 0.2) * 0.33, g, 12); b.rotation.z = Math.PI / 2; b.rotation.y = -0.3; }
    tube([[0.13, 0, 0.011], [0.1, 0.001, -0.02], [0.062, 0, -0.033]], 0.0009, mats.vinylClear, g, { radial: 4 }); const pb = sph(0.0062, blueM, 0.053, 0, -0.035, g); pb.scale.set(1.5, 0.5, 1); pr.pilot = pb; cylX(0.0032, 0.01, mats.white, 0.039, 0, -0.035, g, 8);
    decal(0.034, 0.017, text(sz, { bg: '#fbfbf7' }), 0.052, r + 0.0012, 0.001, g, { rx: -Math.PI / 2, px: 128 });
    const st = new THREE.Group(); st.userData.dyn = true; tube([[0, 0, 0], [0.1, 0, 0.006], [0.2, 0, 0.026], [0.272, 0, 0.05]], 0.0014, mats.alu, st, { radial: 5 }); tube([[0, 0, 0], [-0.028, 0, 0], [-0.04, 0, -0.012], [-0.03, 0, -0.022]], 0.0014, mats.alu, st, { radial: 5 }); g.add(st); pr.stylet = st; pr.size = sz;
    pr.k = { cuff: 0, stylet: 0 }; pr.tg = { cuff: 0, stylet: 0 };
    pr.apply = () => { const c = pr.k.cuff, rr = r * (1.22 + 1.9 * c); cu.scale.set(0.021, rr, rr); pb.scale.y = 0.5 + 0.6 * c; st.visible = pr.k.stylet > 0.01; st.position.x = -(1 - pr.k.stylet) * 0.26; };
  }));

  // ---------------- where things live
  scope.poses.home = onCart(-0.17, 0.11, 0.0, 0.016); scope.poses.home.q.multiply(basis([0, 1, 0], [-1, 0, 0], [0, 0, 1])).multiply(Q().setFromAxisAngle(V(0, 1, 0), -Math.PI / 2));
  yank.poses.home = onCart(-0.07, -0.15, 0, 0.008);
  tubes.forEach((t, i) => { t.poses.home = onCart(-0.03 + i * 0.088, 0.165, Math.PI / 2, t.r + 0.001); });
  const N = patient.NOSE;
  function readyPoses(crownX) { const x0 = Math.min(crownX, N.x - 0.15) - 0.028;
    scope.poses.ready = { p: V(x0, P + 0.0162, 0.085), q: basis([0, 1, 0], [0, 0, 1], [1, 0, 0]) };
    tubes.forEach(t => { t.poses.ready = { p: V(x0 - 0.038, P + t.r + 0.002, 0.125), q: basis([0, 0, -1], [0, 1, 0], [1, 0, 0]) }; });
    yank.poses.ready = { p: V(N.x - 0.16, P + 0.009, -0.118), q: Q() }; }
  readyPoses(N.x - 0.16);
  // in the mouth: blade runs down and toward the feet, handle points up and toward the feet; lifting moves the whole scope along the handle
  const bX = V(0.5, -0.866, 0), bY = V(-0.866, -0.5, 0), mouthQ = basis(bX.toArray(), bY.toArray(), [0, 0, -1]);
  const mouthPose = () => { const hinge = N.clone().add(V(0.0225, 0.001, 0)).addScaledVector(bY, -scope.k.lift * 0.014).addScaledVector(bX, scope.k.lift * 0.004); return { p: hinge.addScaledVector(bX, -0.019).addScaledVector(bY, -0.007), q: mouthQ }; };
  const overMouth = { get p() { return N.clone().add(V(0.031, 0.34, 0)); }, q: basis([0, -1, 0], [-1, 0, 0], [0, 0, -1]) };
  all.forEach(pr => { place(pr, pr.poses.home); pr.apply(); }); drawHose();

  const hf = () => 2 * Math.atan(Math.tan(camera.fov * Math.PI / 360) * Math.min(camera.aspect, 1.5));
  function pose(pr, name) {
    if (name === 'held') { const f = V(0, 0, -1).applyQuaternion(camera.quaternion), up = V(0, 1, 0).applyQuaternion(camera.quaternion), tv = 2 * Math.tan(camera.fov * Math.PI / 360), th = 2 * Math.tan(hf() / 2);
      // on an upright phone a long item is held on the diagonal so it can come close
      const tilt = pr !== scope && camera.aspect < 0.8 ? 1.12 : 0, hq = Q().setFromAxisAngle(V(0, 0, 1), tilt).multiply(pr.heldQ), q = camera.quaternion.clone().multiply(hq);
      const d = THREE.MathUtils.clamp(Math.max(pr.len * Math.cos(tilt) / (0.7 * th), pr.len * Math.sin(tilt) / (0.4 * tv), (pr === scope ? 0.24 : 0.12) / (0.5 * tv), pr === scope ? 0.185 / (0.8 * th) : 0), 0.3, 0.8), c = V(-pr.len * 0.42, 0, 0).applyQuaternion(q);
      return { p: camera.position.clone().addScaledVector(f, d).addScaledVector(up, 0.01).add(pr === scope ? V(camera.aspect < 0.8 ? -0.05 : 0, 0.05, 0).applyQuaternion(camera.quaternion) : c), q }; }
    if (name === 'mouth') return pr === scope ? mouthPose() : { p: overMouth.p, q: overMouth.q };
    return pr.poses[name] || pr.poses.home;
  }
  function go(id, name, o = {}) { const pr = props[id]; if (!pr) return; if (o.instant) { pr.mv = null; pr.at = name; place(pr, pose(pr, name)); pr.g.visible = !o.hide; if (pr === yank) drawHose(); changed && changed(); if (o.then) o.then(); return; }
    pr.g.visible = true; pr.mv = { name, t: 0, dur: o.dur || 0.6, p0: pr.g.position.clone(), q0: pr.g.quaternion.clone(), arc: o.arc == null ? 0.07 : o.arc, then: o.then, hide: o.hide }; pr.at = 'moving'; }
  const set = (id, key, v) => { const pr = props[id]; if (pr) pr.tg[key] = v; };

  function update(dt) { let moved = false;
    for (const pr of all) {
      for (const key in pr.tg) { const d = pr.tg[key] - pr.k[key]; if (Math.abs(d) > 0.0005) { pr.k[key] += d * Math.min(1, dt * (key === 'open' ? 14 : key === 'lift' ? 9 : 7)); moved = true; } else pr.k[key] = pr.tg[key]; }
      pr.apply();
      if (pr.mv) { const m = pr.mv, tgt = pose(pr, m.name); m.t = Math.min(1, m.t + dt / m.dur); const k = m.t * m.t * (3 - 2 * m.t); pr.g.position.lerpVectors(m.p0, tgt.p, k); pr.g.position.y += Math.sin(k * Math.PI) * m.arc; pr.g.quaternion.slerpQuaternions(m.q0, tgt.q, k); moved = true;
        if (m.t >= 1) { pr.mv = null; pr.at = m.name; if (m.hide) pr.g.visible = false; if (m.then) m.then(); } }
      else if (pr.at === 'held' || (pr.at === 'mouth' && pr === scope)) { place(pr, pose(pr, pr.at)); moved = true; }
    }
    const gd = gauge.tg - gauge.k; if (Math.abs(gd) > 0.001) { gauge.k += gd * Math.min(1, dt * 5); moved = true; } needle.rotation.z = Math.PI * 0.75 - gauge.k * Math.PI * 1.5 + (gauge.k > 0.05 ? Math.sin(performance.now() / 40) * 0.012 : 0); knob.rotation.y = gauge.tg > 0 ? 1.2 : 0;
    if (yank.mv || yank.at === 'held') drawHose();
    if (moved && changed) changed();
  }
  function reset() { all.forEach(pr => { pr.mv = null; pr.at = 'home'; pr.g.visible = true; for (const key in pr.tg) { pr.tg[key] = 0; pr.k[key] = 0; } place(pr, pr.poses.home); pr.apply(); }); scope.bright = 1; gauge.tg = gauge.k = 0; syr.visible = false; drawHose(); changed && changed(); }
  // The cuff test: a syringe goes on the pilot valve, the cuff fills, holds and empties.
  function syringeOn(id, on) { const pr = props[id]; if (!pr) return; if (on) { pr.g.add(syr); syr.position.set(0.034, 0, -0.035); syr.visible = true; } else syr.visible = false; }
  function anchor(id) { const pr = props[id]; if (!pr || !pr.g.visible) return null; const o = id === 'scope' ? V(0, -0.07, 0) : id === 'yank' ? V(0.1, 0, 0) : V(0.02, 0, 0); return o.applyQuaternion(pr.g.quaternion).add(pr.g.position).add(V(0, 0.03, 0)); }
  const groups = all.map(p => p.g).concat([reg]);
  return { props, tubes: SIZES, go, set, update, reset, anchor, syringeOn, readyPoses, groups, regAnchor: () => reg.position.clone().add(V(0, 0.07, 0)),
    plunger: v => { plunger.position.x = 0.02 * v; }, gauge: v => { gauge.tg = v; }, bright: v => { scope.bright = v; }, at: id => props[id] ? props[id].at : null, moving: () => all.some(p => p.mv) };
}
