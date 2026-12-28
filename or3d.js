// Operating-room view: renderer, lighting, post-processing, stations, camera and per-frame updates.
// Geometry is generated in code (orscene / ormach3d / orpatient); surfaces use generated relief and roughness maps (ortex).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { makeTextures } from './ortex.js';
import { makeKit } from './orkit.js';
import { buildShell, buildTable, buildIV, buildSurgLight, buildBoom, buildCarts, buildSurgSide } from './orscene.js';
import { buildMachine } from './ormach3d.js';
import { buildPatient } from './orpatient.js';
import { buildProps } from './orprops.js';

export function createRoom(canvas, hooks = {}) {
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches; let quality = coarse ? 1 : 2;      // 2 = full post-processing, 1 = direct, 0 = direct at reduced resolution
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  const basePR = Math.min(coarse ? 1.5 : 2, window.devicePixelRatio || 1); renderer.setPixelRatio(basePR);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.86; renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x0b0f12);
  const camera = new THREE.PerspectiveCamera(46, 1, 0.08, 40);
  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { enableDamping: true, dampingFactor: 0.08, minDistance: 0.7, maxDistance: 5.4, maxPolarAngle: Math.PI * 0.495, minPolarAngle: 0.3, enablePan: false, rotateSpeed: 0.55, zoomSpeed: 0.7 });
  let shadowsDirty = true; const dirty = () => { shadowsDirty = true; };

  const K = makeKit(makeTextures()), { mats, M } = K;
  const W = 9, D = 8, H = 3.0, P = 0.9;
  const stations = {};
  const station = (id, group, anchor, cam, target) => { group.traverse(o => { o.userData.station = id; }); K.bake(group); group.traverse(o => { o.userData.station = id; }); stations[id] = { group, anchor: new THREE.Vector3(...anchor), cam: new THREE.Vector3(...cam), target: new THREE.Vector3(...target) }; scene.add(group); };

  // ---------------- room, table, patient ----------------
  buildShell(K, scene, { W, D, H });
  const table = buildTable(K, P); K.bake(table); scene.add(table);
  const patient = buildPatient(K, P, { changed: dirty });
  station('patient', patient.group, [-0.6, P + 0.3, 0], [-1.08, 1.72, -0.6], [-0.78, 1.08, 0.06]);
  scene.add(K.bake(buildIV(K, patient.ivSite)));

  // ---------------- anesthesia workstation and its connections ----------------
  const machine = buildMachine(K), mc = machine.group; mc.position.set(-1.95, 0, 0.92); mc.rotation.y = 2.7;
  station('machine', mc, [-1.95, 1.22, 0.92], [-1.3, 1.55, -0.5], [-1.97, 1.15, 0.9]);
  mc.updateMatrixWorld(true); const mw = v => v.clone().applyMatrix4(mc.matrixWorld), front = new THREE.Vector3(Math.sin(2.7), 0, Math.cos(2.7));
  const boom = buildBoom(K, scene, H, -2.5, 1.85);
  { const g = new THREE.Group(); scene.add(g); [mats.o2, mats.air, mats.n2o, mats.vac].forEach((m, i) => { const a = mw(machine.rear[i]), b = boom.outs[i]; K.tube([a, a.clone().addScaledVector(front, -0.14).add(new THREE.Vector3(0, -0.22, 0)), new THREE.Vector3((a.x + b.x) / 2 - 0.1, 1.15 + i * 0.05, (a.z + b.z) / 2 + 0.25), new THREE.Vector3(b.x, b.y - 0.35, b.z + 0.12), b], 0.009, m, g, { seg: 60 }); }); K.bake(g); }
  const C = patient.CONN, v3 = (x, y, z) => new THREE.Vector3(x, y, z), off = (x, y, z) => C.clone().add(v3(x, y, z));
  const circuit = new THREE.Group(), parked = new THREE.Group(), cabE = new THREE.Group(), cabS = new THREE.Group(), cabN = new THREE.Group(); scene.add(circuit, parked, cabE, cabS, cabN); circuit.visible = false; cabE.visible = cabS.visible = cabN.visible = false;
  { const Yc = off(-0.1, 0.037, 0), Yi = off(-0.14, 0.037, 0.024), Ye = off(-0.14, 0.037, -0.024), pI = mw(machine.ports[0]), pE = mw(machine.ports[1]);
    K.tube([C, off(0, 0.018, 0), off(-0.014, 0.034, 0), off(-0.04, 0.037, 0)], 0.0105, mats.vinylClear, circuit, { radial: 14 }); K.cylX(0.027, 0.034, K.clearM(0xf2f6f8, 0.8, { roughness: 0.4 }), C.x - 0.062, C.y + 0.037, 0, circuit, 24); K.cylX(0.028, 0.006, M(0x4f9fd8, { roughness: 0.4 }), C.x - 0.062, C.y + 0.037, 0, circuit, 24); K.cylX(0.0115, 0.03, mats.vinylClear, C.x - 0.088, C.y + 0.037, 0, circuit, 16);
    K.limb(Yc.toArray(), Yi.toArray(), 0.0115, 0.0115, mats.vinylClear, circuit); K.limb(Yc.toArray(), Ye.toArray(), 0.0115, 0.0115, mats.vinylClear, circuit);
    const run = (from, port, dz) => K.hose([from, from.clone().add(v3(-0.08, -0.01, dz * 3)), v3(-1.24, P + 0.2, 0.2 + dz * 4), v3(-1.42, 0.74, 0.52 + dz * 3), port.clone().addScaledVector(front, 0.13).add(v3(0, -0.06, 0)), port], 0.011, circuit);
    run(Yi, pI, 0.024); run(Ye, pE, -0.024);
    K.tube([off(-0.03, 0.05, 0.004), off(-0.1, 0.075, 0.03), off(-0.22, 0.04, 0.09), v3(-1.27, P + 0.2, 0.28), v3(-1.45, 0.86, 0.62), mw(machine.sample)], 0.0016, mats.vinylClear, circuit, { radial: 5, seg: 70 });
    const hook = mw(v3(-0.36, 1.2, 0.06)); const pk = (port, dz) => K.hose([port, port.clone().addScaledVector(front, 0.16).add(v3(0, -0.16, 0)), port.clone().addScaledVector(front, 0.26).add(v3(0.03, -0.42, dz)), hook.clone().addScaledVector(front, 0.24).add(v3(0, -0.5, dz)), hook.clone().addScaledVector(front, 0.1).add(v3(0, -0.12, dz)), hook.clone().add(v3(0, 0, dz))], 0.011, parked);
    pk(pI, 0.02); pk(pE, -0.02); K.sph(0.016, mats.vinylClear, hook.x, hook.y + 0.012, hook.z, parked); K.cyl(0.012, 0.012, 0.03, M(0xc23028, { roughness: 0.4 }), hook.x, hook.y + 0.035, hook.z, parked, 12);
    const mIn = mw(machine.monitorIn), aL = patient.arms[1], aR = patient.arms[-1];
    const side = v3(0.904, 0, 0.427);
    K.tube([mIn, mIn.clone().addScaledVector(side, 0.2).add(v3(0, -0.3, 0)), v3(-1.3, P + 0.2, 0.62), v3(-0.9, P + 0.03, 0.36), v3(-0.78, P + 0.07, 0.27), v3(-0.72, P + 0.13, 0.17)], 0.0035, M(0x9aa3aa, { roughness: 0.6 }), cabE, { radial: 6, seg: 60 });
    K.tube([mIn.clone().add(v3(0, -0.05, 0)), mIn.clone().addScaledVector(side, 0.22).add(v3(0, -0.4, 0)), v3(-1.22, P + 0.1, 0.7), v3(aL.Wr[0] - 0.03, P + 0.04, aL.Wr[2] + 0.02), v3(aL.Wr[0] - 0.031, aL.Wr[1] + 0.03, aL.Wr[2] + 0.15)], 0.0022, M(0x3b78c2, { roughness: 0.5 }), cabS, { radial: 6, seg: 60 });
    K.tube([mIn.clone().add(v3(0, -0.1, 0)), mIn.clone().addScaledVector(side, 0.24).add(v3(0, -0.55, 0)), v3(-1.3, 0.66, 0.5), v3(-1.12, 0.62, -0.2), v3(aR.E[0] - 0.06, P - 0.02, aR.E[2] + 0.02), v3(aR.S[0] + 0.01, P + 0.1, -0.4)], 0.0045, M(0x2a2e33, { roughness: 0.5 }), cabN, { radial: 6, seg: 70 }); }

  // ---------------- carts and stations around the head of the table ----------------
  const carts = buildCarts(K);
  carts.dc.position.set(-2.32, 0, -0.9); carts.dc.rotation.y = 0.7; station('drugs', carts.dc, [-2.32, 1.02, -0.9], [-1.55, 1.78, 0.02], [-2.3, 0.93, -0.88]);
  carts.ac.position.set(-1.3, 0, -1.5); carts.ac.rotation.y = 0.12; station('airway', carts.ac, [-1.3, 1.0, -1.5], [-1.22, 1.72, -0.5], [-1.28, 0.93, -1.5]);
  carts.ch.position.set(-2.78, 0, 0.0); carts.ch.rotation.y = 1.36; station('chart', carts.ch, [-2.78, 1.45, 0.0], [-1.82, 1.5, 0.18], [-2.78, 1.3, 0.0]);
  carts.stool.position.set(-1.6, 0, 0.05); scene.add(K.bake(carts.stool));
  buildSurgSide(K, scene);
  const props = buildProps(K, scene, { cart: carts.ac, patient, P, camera, changed: dirty }); let readySet = false;

  // ---------------- lights ----------------
  scene.add(new THREE.HemisphereLight(0xf4f8ff, 0x8b9591, 0.3));
  const key = new THREE.DirectionalLight(0xfdfeff, 2.1); key.position.set(0.9, 7, -1.4); key.target.position.set(0, 0, 0.2); key.castShadow = true; key.shadow.mapSize.setScalar(coarse ? 2048 : 4096);
  Object.assign(key.shadow.camera, { left: -5, right: 5, top: 4.6, bottom: -4.6, near: 1, far: 12 }); key.shadow.bias = -0.00025; key.shadow.normalBias = 0.025; key.shadow.radius = 5; scene.add(key, key.target);
  const fill = new THREE.DirectionalLight(0xeef4ff, 0.55); fill.position.set(-4, 3.2, -5); scene.add(fill);
  const surg = (mount, hp, aim, k) => { buildSurgLight(K, scene, H, mount, hp, aim); const s = new THREE.SpotLight(0xfff5e2, k, 4.2, 0.36, 0.7, 1.6); s.position.copy(hp); s.target.position.copy(aim); s.castShadow = true; s.shadow.mapSize.setScalar(1024); s.shadow.bias = -0.0004; s.shadow.radius = 4; scene.add(s, s.target); };
  surg([0.55, 0.15], v3(0.25, 2.12, 0.62), v3(-0.25, P + 0.15, 0), 6); surg([0.55, -0.15], v3(1.05, 2.2, -0.55), v3(0.2, P + 0.1, 0), 4.5);

  // Environment lighting is captured from the room itself, so reflections show the real ceiling lights.
  const pm = new THREE.PMREMGenerator(renderer), cubeRT = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType }), cubeCam = new THREE.CubeCamera(0.1, 30, cubeRT); cubeCam.position.set(-0.7, 1.72, -0.95);
  let envRT = null; const captureEnv = () => { renderer.shadowMap.needsUpdate = true; cubeCam.update(renderer, scene); const next = pm.fromCubemap(cubeRT.texture); scene.environment = next.texture; if (envRT) envRT.dispose(); envRT = next; };
  scene.environmentIntensity = 0.9;

  // ---------------- post-processing ----------------
  let composer = null, gtao = null;
  const buildComposer = () => { try {
    composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 })); composer.addPass(new RenderPass(scene, camera));
    gtao = new GTAOPass(scene, camera, 4, 4); gtao.blendIntensity = 1; if (gtao.normalMaterial) gtao.normalMaterial.side = THREE.DoubleSide; gtao.updateGtaoMaterial({ radius: 0.42, distanceExponent: 1.2, thickness: 1.2, scale: 1.45, samples: 8, screenSpaceRadius: false }); gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 8 }); composer.addPass(gtao);
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.2, 0.6, 1.7)); composer.addPass(new OutputPass());
  } catch (e) { console.warn('Post-processing unavailable', e); composer = null; quality = 1; } };
  if (quality === 2) buildComposer();

  // ---------------- camera ----------------
  const home = { cam: v3(-3.95, 2.85, -3.0), target: v3(-1.25, 0.8, 0.0) };
  // Extra framings. Each can have a second version for an upright phone, where the picture is tall and narrow.
  const views = {
    home: { wide: [home.cam, home.target], tall: [v3(-4.1, 2.4, -3.8), v3(-1.55, 0.8, -0.4)] },
    patient: { wide: [v3(-1.85, 2.3, -1.0), v3(-0.66, 0.96, 0.0)], tall: [v3(-0.64, 2.72, -1.1), v3(-0.64, 0.95, 0.06)] },
    head: { wide: [v3(-1.52, 1.62, -0.3), v3(-0.9, 1.1, 0.0)], tall: [v3(-1.62, 1.78, -0.26), v3(-0.9, 1.09, 0.0)] },
    airway: { wide: [v3(-1.22, 1.72, -0.5), v3(-1.28, 0.93, -1.5)], tall: [v3(-1.2, 1.95, -0.55), v3(-1.28, 0.92, -1.47)] },
    drugs: { wide: [stations.drugs.cam, stations.drugs.target], tall: [v3(-1.42, 2.05, 0.2), v3(-2.3, 0.93, -0.88)] },
    chart: { wide: [stations.chart.cam, stations.chart.target], tall: [v3(-0.75, 1.72, 0.38), v3(-2.78, 1.36, 0)] }, machine: { wide: [stations.machine.cam, stations.machine.target] },
  };
  const tall = () => camera.aspect < 0.8, viewOf = id => { const v = views[id] || views.home, a = (tall() && v.tall) || v.wide; return { cam: a[0], target: a[1] }; };
  { const h = viewOf('home'); camera.position.copy(h.cam); controls.target.copy(h.target); }
  let fly = null, viewId = 'home';
  function flyTo(id, dur = 0.9) { viewId = id && views[id] ? id : 'home'; const s = viewOf(viewId); fly = { t: 0, dur, c0: camera.position.clone(), t0: controls.target.clone(), c1: s.cam.clone(), t1: s.target.clone() }; }

  // ---------------- picking ----------------
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(); let down = null, hoverId = null; const pickRoots = Object.values(stations).map(s => s.group);
  const hitAt = e => { const r = canvas.getBoundingClientRect(); ndc.set((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera); const hit = ray.intersectObjects(pickRoots.concat(props.groups), true).find(h => { for (let o = h.object; o; o = o.parent) if (!o.visible) return false; return true; }); if (!hit) return null;
    let prop = null, st = null; for (let o = hit.object; o; o = o.parent) { if (!prop && o.userData.prop) prop = o.userData.prop; if (!st && o.userData.station) st = o.userData.station; } return { prop, station: st }; };
  const pickAt = e => { const h = hitAt(e); return h ? h.station : null; };
  canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; fly = null; });
  canvas.addEventListener('pointerup', e => { if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 7) { const h = hitAt(e); if (h && h.prop && hooks.onProp && hooks.onProp(h.prop)) { /* handled as a hands-on object */ } else if (h && h.station && hooks.onPick) hooks.onPick(h.station); } down = null; });
  canvas.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse' || down) return; const id = pickAt(e); if (id !== hoverId) { hoverId = id; canvas.style.cursor = id ? 'pointer' : 'grab'; if (hooks.onHover) hooks.onHover(id); } });

  function resize() { const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return; const pr = quality === 2 ? Math.min(1.5, basePR) : quality === 0 ? Math.min(1, basePR) : basePR; renderer.setPixelRatio(pr); renderer.setSize(w, h, false); if (composer) { composer.setPixelRatio(pr); composer.setSize(w, h); }
    const was = camera.aspect < 0.8; camera.aspect = w / h; camera.fov = w / h < 1 ? 62 : 46; applyView(true); if (was !== (camera.aspect < 0.8) && !fly) { const s = viewOf(viewId); camera.position.copy(s.cam); controls.target.copy(s.target); } }
  // Part of the view can be covered by a panel. The picture is shifted so the thing you are working on sits in the middle of what is still visible.
  const inset = { x: 0, y: 0, gx: 0, gy: 0 };
  function applyView(force) { const w = canvas.clientWidth, h = canvas.clientHeight, dx = inset.gx - inset.x, dy = inset.gy - inset.y; if (!force && Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return false; inset.x += dx * (force ? 1 : 0.18); inset.y += dy * (force ? 1 : 0.18);
    if (Math.abs(inset.x) < 0.5 && Math.abs(inset.y) < 0.5 && Math.abs(inset.gx) < 0.5 && Math.abs(inset.gy) < 0.5) camera.clearViewOffset(); else camera.setViewOffset(w, h, -inset.x, inset.y, w, h); camera.updateProjectionMatrix(); return true; }
  function setInset(l, t, r, b) { inset.gx = (l - r) / 2; inset.gy = (b - t) / 2; }
  window.addEventListener('resize', resize); resize();

  const v = new THREE.Vector3();
  function project(id) { const s = stations[id]; v.copy(s.anchor).project(camera); return { x: (v.x + 1) / 2 * canvas.clientWidth, y: (1 - v.y) / 2 * canvas.clientHeight, visible: v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05 }; }

  // Where a named point is on screen: a place on the patient ('finger', 'mouth' ...), a hands-on object ('scope', 'tube7.5' ...) or the suction gauge.
  function pointOf(name) { return name === 'gauge' ? props.regAnchor() : props.props[name] ? props.anchor(name) : patient.point(name); }
  function projectPoint(name) { const q = pointOf(name); if (!q) return { x: 0, y: 0, visible: false }; v.copy(q).project(camera); return { x: (v.x + 1) / 2 * canvas.clientWidth, y: (1 - v.y) / 2 * canvas.clientHeight, visible: v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1 }; }

  // Screen-space rectangle that encloses a station's visible parts (used by the tour spotlight).
  const boxes = {}, tb = new THREE.Box3();
  function screenBox(id) { const s = stations[id]; if (!s) return null;
    if (!boxes[id]) { const b = new THREE.Box3(); s.group.updateWorldMatrix(true, true); const walk = o => { if (!o.visible) return; if (o.isMesh && o.geometry) { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); b.union(tb.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld)); } o.children.forEach(walk); }; walk(s.group); boxes[id] = b; }
    const b = boxes[id], w = canvas.clientWidth, h = canvas.clientHeight; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let i = 0; i < 8; i++) { v.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).project(camera); if (v.z > 1) return null; const x = (v.x + 1) / 2 * w, y = (1 - v.y) / 2 * h; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return { left: x0, top: y0, right: x1, bottom: y1 }; }

  // st: { breath 0..1, monitors, mask, ett, eyesOpen, taped, bag 0..1, bellows 0..1, absorbent 0..1, draped, drawScreens(gMachine, gMonitor, w, h) }
  let tAcc = 0, scrT = 9, frames = 0, slow = 0, envPasses = 0, last = '';
  const idle = { breath: 0, bag: 1, bellows: 1, absorbent: 1 };
  function update(dt, st) {
    tAcc += dt; frames++;
    if (fly) { fly.t = Math.min(1, fly.t + dt / fly.dur); const k = fly.t * fly.t * (3 - 2 * fly.t); camera.position.lerpVectors(fly.c0, fly.c1, k); controls.target.lerpVectors(fly.t0, fly.t1, k); if (fly.t >= 1) fly = null; }
    applyView(false); controls.update();
    const s = st || idle; patient.update(s, tAcc, dt); machine.update(s); props.update(dt);
    if (!readySet && patient.headInfo) { readySet = true; props.readyPoses(patient.headInfo.crownX); for (const id in props.props) if (props.props[id].at === 'ready') props.go(id, 'ready', { instant: true }); }
    const on = s.circuit == null ? !!(s.mask || s.ett) : !!s.circuit; circuit.visible = on; parked.visible = !on; cabE.visible = !!(s.monitors || s.ecg); cabS.visible = !!(s.monitors || s.probe); cabN.visible = !!(s.monitors || s.cuff);
    const sig = `${on}|${!!s.ett}|${!!s.monitors}|${!!s.ecg}|${!!s.probe}|${!!s.cuff}|${!!s.draped}|${!!s.taped}`; if (sig !== last) { last = sig; shadowsDirty = true; }
    scrT += dt; if (scrT > 0.25 && s.drawScreens) { scrT = 0; s.drawScreens(machine.scr.image.getContext('2d'), machine.monScr.image.getContext('2d'), 512, 320); machine.scr.needsUpdate = true; machine.monScr.needsUpdate = true; }
    if (envPasses < 2 && frames > 1) { captureEnv(); envPasses++; }                 // second pass picks up the first bounce
    if (shadowsDirty) { renderer.shadowMap.needsUpdate = true; shadowsDirty = false; }
    if (composer && quality === 2) composer.render(dt); else renderer.render(scene, camera);
    // drop to a cheaper pipeline if this device cannot keep up
    if (frames > 40 && dt < 0.5) { slow = slow * 0.96 + (dt > 0.04 ? 1 : 0) * 0.04; if (slow > 0.7 && quality > 0) { quality--; slow = 0; frames = 0; resize(); } }
  }
  return { update, flyTo, project, projectPoint, pointOf, screenBox, setInset, resize, stations, views, camera, controls, props, twitch: n => patient.twitch(n), get view() { return viewId; }, get tall() { return tall(); }, setPatient: def => patient.setBuild(def), get quality() { return quality; }, debug: { renderer, scene, patient, machine } };
}
