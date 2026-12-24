// Operating-room scene. Everything is built from primitives in code (no downloaded models).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const M = (color, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.6, metalness: 0 }, o));
const mats = {
  steel: M(0xc9ced3, { roughness: 0.28, metalness: 0.85 }), dark: M(0x23282d, { roughness: 0.5 }), pad: M(0x15181b, { roughness: 0.85 }),
  cream: M(0xe9e6dc, { roughness: 0.45 }), grey: M(0x9aa3aa, { roughness: 0.5 }), white: M(0xf4f5f3, { roughness: 0.4 }),
  blue: M(0x3f7fb5, { roughness: 0.8 }), drape: M(0x4b8fc4, { roughness: 0.9 }), gown: M(0xbcd3e3, { roughness: 0.9 }), scrub: M(0x2f8f8a, { roughness: 0.9 }),
  skin: M(0xd9a27e, { roughness: 0.65 }), skin2: M(0x8d5b3f, { roughness: 0.65 }), hair: M(0x7fb3d6, { roughness: 0.9 }),
  red: M(0xc0392b, { roughness: 0.5 }), green: M(0x2f9d57, { roughness: 0.45 }), yellow: M(0xe6b422, { roughness: 0.45 }), n2o: M(0x2c6fd1, { roughness: 0.45 }),
  purple: M(0x8a5fc0, { roughness: 0.45 }), rubber: M(0x1b1d1f, { roughness: 0.9 }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0xdfefff, roughness: 0.05, transmission: 0.92, transparent: true, opacity: 0.35, thickness: 0.01 }),
  clear: new THREE.MeshPhysicalMaterial({ color: 0xe8f4ff, roughness: 0.15, transparent: true, opacity: 0.45 }),
};

function mesh(geo, mat, x = 0, y = 0, z = 0, parent, shadow = true) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = true; if (parent) parent.add(m); return m;
}
const box = (w, h, d, mat, x, y, z, p, r = 0) => mesh(r ? new RoundedBoxGeometry(w, h, d, 3, r) : new THREE.BoxGeometry(w, h, d), mat, x, y, z, p);
const cyl = (r1, r2, h, mat, x, y, z, p, seg = 24) => mesh(new THREE.CylinderGeometry(r1, r2, h, seg), mat, x, y, z, p);
const sph = (r, mat, x, y, z, p) => mesh(new THREE.SphereGeometry(r, 24, 18), mat, x, y, z, p);
const cap = (r, len, mat, x, y, z, p) => mesh(new THREE.CapsuleGeometry(r, len, 8, 16), mat, x, y, z, p);
function tube(points, radius, mat, parent, stripes) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
  let m = mat;
  if (stripes) { m = mat.clone(); m.map = stripeTex(); m.map.repeat.set(curve.getLength() * 45, 1); }
  return mesh(new THREE.TubeGeometry(curve, 48, radius, 10, false), m, 0, 0, 0, parent);
}
let _stripe;
function stripeTex() {
  if (!_stripe) { const c = document.createElement('canvas'); c.width = 8; c.height = 2; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 8, 2); g.fillStyle = '#9fb2c2'; g.fillRect(0, 0, 3, 2); _stripe = new THREE.CanvasTexture(c); _stripe.colorSpace = THREE.SRGBColorSpace; }
  const t = _stripe.clone(); t.wrapS = THREE.RepeatWrapping; t.needsUpdate = true; return t;
}
function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); draw(g, w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
function caster(parent, x, z) { cyl(0.04, 0.04, 0.03, mats.rubber, x, 0.04, z, parent, 16).rotation.x = Math.PI / 2; }

export function createRoom(canvas, hooks = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05; renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x0e1418);
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.55;
  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 40);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.dampingFactor = 0.08; controls.minDistance = 1.0; controls.maxDistance = 5.2; controls.maxPolarAngle = Math.PI * 0.49; controls.minPolarAngle = 0.35;
  controls.enablePan = false; controls.rotateSpeed = 0.6; controls.zoomSpeed = 0.7;

  const stations = {};
  const station = (id, group, anchor, cam, target) => { group.traverse(o => { o.userData.station = id; }); stations[id] = { group, anchor: new THREE.Vector3(...anchor), cam: new THREE.Vector3(...cam), target: new THREE.Vector3(...target) }; scene.add(group); };

  // ---------------- room shell ----------------
  const W = 9, D = 8, H = 3.1;
  const floorTex = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#6f8f8b'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '20,40,40'},${Math.random() * 0.05})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    g.strokeStyle = 'rgba(30,50,50,.35)'; g.lineWidth = 2; g.strokeRect(0, 0, w, h);
  });
  floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping; floorTex.repeat.set(W / 1.2, D / 1.2);
  const floor = mesh(new THREE.PlaneGeometry(W, D), M(0xffffff, { map: floorTex, roughness: 0.32, metalness: 0.05 }), 0, 0, 0, scene, false); floor.rotation.x = -Math.PI / 2;
  const wallM = M(0xdfe8e6, { roughness: 0.9 }), bandM = M(0x7fa7a3, { roughness: 0.8 }), ceilM = M(0xf1f3f2, { roughness: 0.95 });
  const wall = (w, x, z, ry) => {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; scene.add(g);
    mesh(new THREE.PlaneGeometry(w, H), wallM, 0, H / 2, 0, g, false); mesh(new THREE.PlaneGeometry(w, 1.1), bandM, 0, 0.55, 0.004, g, false);
    mesh(new THREE.PlaneGeometry(w, 0.1), mats.grey, 0, 1.13, 0.006, g, false); return g;
  };
  const back = wall(W, 0, -D / 2, 0), left = wall(D, -W / 2, 0, Math.PI / 2), right = wall(D, W / 2, 0, -Math.PI / 2); wall(W, 0, D / 2, Math.PI);
  const ceil = mesh(new THREE.PlaneGeometry(W, D), ceilM, 0, H, 0, scene, false); ceil.rotation.x = Math.PI / 2;
  const panelM = new THREE.MeshBasicMaterial({ color: 0xf6fbff });
  for (const [x, z] of [[-2.6, -2], [0, -2.4], [2.6, -2], [-2.6, 2], [0, 2.4], [2.6, 2], [-3.4, 0], [3.4, 0]]) { const p = mesh(new THREE.PlaneGeometry(1.2, 0.6), panelM, x, H - 0.005, z, scene, false); p.rotation.x = Math.PI / 2; }
  // door, window to scrub area, wall clock, x-ray viewer, cabinets
  box(1.5, 2.15, 0.05, M(0xb9c4c8, { roughness: 0.5 }), 2.6, 1.075, 0.03, back); box(0.5, 0.7, 0.06, mats.glass, 2.25, 1.55, 0.035, back); box(0.5, 0.7, 0.06, mats.glass, 2.95, 1.55, 0.035, back);
  box(0.02, 2.15, 0.07, mats.dark, 2.6, 1.075, 0.035, back); box(0.03, 0.3, 0.05, mats.steel, 2.5, 1.05, 0.07, back);
  const clockTex = canvasTex(256, 256, (g) => { g.fillStyle = '#fff'; g.beginPath(); g.arc(128, 128, 120, 0, 7); g.fill(); g.strokeStyle = '#222'; g.lineWidth = 8; g.stroke(); g.lineWidth = 6; for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; g.beginPath(); g.moveTo(128 + Math.cos(a) * 96, 128 + Math.sin(a) * 96); g.lineTo(128 + Math.cos(a) * 110, 128 + Math.sin(a) * 110); g.stroke(); } g.lineWidth = 7; g.beginPath(); g.moveTo(128, 128); g.lineTo(128, 50); g.moveTo(128, 128); g.lineTo(80, 150); g.stroke(); });
  mesh(new THREE.CircleGeometry(0.19, 40), new THREE.MeshBasicMaterial({ map: clockTex }), -0.2, 2.45, 0.02, back, false);
  box(1.3, 0.8, 0.06, mats.dark, -2.7, 1.85, 0.03, back); mesh(new THREE.PlaneGeometry(1.2, 0.7), new THREE.MeshBasicMaterial({ color: 0xcfe6f5 }), -2.7, 1.85, 0.065, back, false);
  for (let i = 0; i < 3; i++) { box(0.95, 1.9, 0.45, mats.cream, -1.2 + i * 1.0, 0.95, 0.24, right); box(0.8, 0.75, 0.02, mats.glass, -1.2 + i * 1.0, 1.4, 0.475, right); box(0.03, 0.2, 0.03, mats.steel, -0.85 + i * 1.0, 0.75, 0.48, right); }
  // gas outlets on the wall behind the machine
  const outlet = (mat, x) => { box(0.16, 0.16, 0.04, mats.white, x, 1.5, 0.02, left); cyl(0.045, 0.045, 0.05, mat, x, 1.5, 0.05, left).rotation.x = Math.PI / 2; };
  outlet(mats.green, 1.1); outlet(mats.n2o, 0.85); outlet(mats.yellow, 0.6); outlet(mats.white, 0.35);

  // ---------------- lights ----------------
  scene.add(new THREE.HemisphereLight(0xf2f8ff, 0x55605c, 0.9));
  const key = new THREE.DirectionalLight(0xffffff, 1.1); key.position.set(1.5, 3, 2.5); key.castShadow = true; key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 0.5, far: 12 }); key.shadow.bias = -0.0004; key.shadow.radius = 4; scene.add(key);
  const surgLight = (x, z, tx) => {
    const g = new THREE.Group(); scene.add(g);
    cyl(0.03, 0.03, 0.5, mats.white, x, H - 0.25, z, g); const arm = box(0.9, 0.05, 0.05, mats.white, x - 0.35, H - 0.5, z, g); arm.rotation.y = 0.3;
    const head = new THREE.Group(); head.position.set(x - 0.75, H - 0.78, z + 0.12); g.add(head);
    cyl(0.34, 0.3, 0.1, mats.white, 0, 0, 0, head, 36); const led = mesh(new THREE.CircleGeometry(0.29, 36), new THREE.MeshBasicMaterial({ color: 0xfffbe8 }), 0, -0.051, 0, head, false); led.rotation.x = Math.PI / 2;
    head.lookAt(tx, 1.0, 0); head.rotateX(Math.PI / 2);
    const s = new THREE.SpotLight(0xfff6e0, 26, 5, 0.42, 0.6, 1.4); s.position.copy(head.position); s.target.position.set(tx, 1, 0); s.castShadow = true; s.shadow.mapSize.set(1024, 1024); s.shadow.bias = -0.0005; scene.add(s, s.target);
  };
  surgLight(1.2, -0.5, 0.1); surgLight(0.6, 0.7, -0.1);

  // ---------------- operating table + patient ----------------
  const tableG = new THREE.Group();
  box(0.9, 0.08, 0.55, mats.steel, 0.1, 0.04, 0, tableG, 0.02); box(0.3, 0.62, 0.3, mats.cream, 0.1, 0.39, 0, tableG, 0.03); box(0.36, 0.1, 0.36, mats.steel, 0.1, 0.72, 0, tableG, 0.02);
  box(2.0, 0.06, 0.54, mats.steel, 0, 0.8, 0, tableG, 0.02); box(0.62, 0.07, 0.5, mats.pad, -0.66, 0.865, 0, tableG, 0.025); box(0.62, 0.07, 0.5, mats.pad, -0.02, 0.865, 0, tableG, 0.025); box(0.64, 0.07, 0.5, mats.pad, 0.63, 0.865, 0, tableG, 0.025);
  const armboard = z => { const a = box(0.16, 0.05, 0.62, mats.pad, -0.5, 0.855, z, tableG, 0.02); return a; };
  armboard(0.56); armboard(-0.56); box(0.03, 0.03, 0.5, mats.steel, 0.1, 0.78, 0.29, tableG); box(0.03, 0.03, 0.5, mats.steel, 0.1, 0.78, -0.29, tableG);
  scene.add(tableG);

  const pt = new THREE.Group(); const skin = mats.skin.clone();
  const P = { y: 0.9 };
  box(0.3, 0.07, 0.34, mats.white, -0.93, P.y + 0.03, 0, pt, 0.03);                                         // pillow
  const head = sph(0.098, skin, -0.93, P.y + 0.15, 0, pt); head.scale.set(1.08, 1.0, 0.9);
  const cap1 = mesh(new THREE.SphereGeometry(0.104, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.42), mats.hair, -0.945, P.y + 0.15, 0, pt); cap1.rotation.z = Math.PI / 1.75; cap1.scale.set(1.0, 1.08, 0.92);
  for (const z of [0.088, -0.088]) { const ear = sph(0.022, skin, -0.935, P.y + 0.15, z, pt); ear.scale.set(1, 1.3, 0.5); }
  for (const z of [0.036, -0.036]) box(0.006, 0.004, 0.03, M(0x3a2a20), -0.962, P.y + 0.243, z, pt);
  const nose = mesh(new THREE.ConeGeometry(0.014, 0.035, 10), skin, -0.915, P.y + 0.257, 0, pt);
  const eyeM = M(0x2a1c14, { roughness: 0.3 }), lidM = M(0xc48f6c);
  const eyes = [0.036, -0.036].map(z => { const e = sph(0.011, eyeM, -0.948, P.y + 0.238, z, pt); e.scale.set(1.2, 0.5, 1.5); return e; });
  const tapes = [0.036, -0.036].map(z => { const t = box(0.03, 0.004, 0.045, mats.white, -0.948, P.y + 0.246, z, pt); t.visible = false; return t; });
  box(0.012, 0.004, 0.04, M(0x9c5a4c), -0.885, P.y + 0.236, 0, pt);                                          // mouth
  cyl(0.045, 0.05, 0.09, skin, -0.82, P.y + 0.1, 0, pt).rotation.z = Math.PI / 2;                             // neck
  const chest = new THREE.Group(); chest.position.set(-0.5, P.y, 0); pt.add(chest);
  const gownM = M(0x9fc4d6, { roughness: 0.92 }); const torso = mesh(new THREE.CapsuleGeometry(0.13, 0.3, 8, 20), gownM, 0, 0.125, 0, chest); torso.rotation.z = Math.PI / 2; torso.scale.set(0.74, 1, 1.32);
  for (const z of [0.17, -0.17]) sph(0.062, gownM, -0.2, 0.1, z, chest); box(0.02, 0.012, 0.36, mats.white, 0.24, 0.215, 0, chest, 0.005);
  const belly = mesh(new THREE.SphereGeometry(0.17, 24, 16), mats.drape, 0.02, P.y + 0.12, 0, pt); belly.scale.set(1.5, 0.78, 1.15);
  const legs = box(0.95, 0.2, 0.44, mats.drape, 0.52, P.y + 0.09, 0, pt, 0.09); const feet = box(0.14, 0.24, 0.36, mats.drape, 0.98, P.y + 0.12, 0, pt, 0.06);
  const drapeTop = box(0.5, 0.012, 0.5, mats.drape, -0.18, P.y + 0.245, 0, pt, 0.005); drapeTop.visible = false;
  const arm = (zs) => { const g = new THREE.Group(); pt.add(g);
    const up = cap(0.042, 0.2, M(0x9fc4d6, { roughness: 0.92 }), -0.52, P.y + 0.03, zs * 0.33, g); up.rotation.x = Math.PI / 2;
    const fore = cap(0.034, 0.22, skin, -0.5, P.y + 0.02, zs * 0.6, g); fore.rotation.x = Math.PI / 2;
    const hand = sph(0.04, skin, -0.5, P.y + 0.02, zs * 0.78, g); hand.scale.set(1, 0.5, 1.3); return g; };
  arm(1); arm(-1);
  // monitoring on the patient
  const mon = new THREE.Group(); pt.add(mon); mon.visible = false;
  const cuff = cyl(0.05, 0.05, 0.11, M(0x1f3d6b, { roughness: 0.9 }), -0.52, P.y + 0.03, -0.36, mon, 16); cuff.rotation.x = Math.PI / 2;
  const probe = box(0.03, 0.022, 0.035, mats.white, -0.5, P.y + 0.03, 0.83, mon, 0.005);
  const probeLed = mesh(new THREE.SphereGeometry(0.008, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff3020 }), -0.5, P.y + 0.045, 0.83, mon, false);
  for (const [x, z] of [[-0.66, 0.1], [-0.66, -0.1], [-0.4, 0.12], [-0.4, -0.12], [-0.52, 0.05]]) cyl(0.014, 0.014, 0.006, mats.white, x, P.y + 0.275, z, mon, 12);
  tube([[-0.66, P.y + 0.278, 0.1], [-0.6, P.y + 0.29, 0.28], [-0.9, P.y + 0.05, 0.4], [-1.5, 0.9, 0.2]], 0.004, mats.grey, mon);
  tube([[-0.5, P.y + 0.04, 0.84], [-0.7, P.y - 0.05, 0.9], [-1.3, 0.8, 0.5], [-1.6, 1.0, 0.1]], 0.003, mats.grey, mon);
  // IV in the left hand
  const iv = new THREE.Group(); scene.add(iv);
  cyl(0.014, 0.014, 1.9, mats.steel, -0.15, 0.95, 1.15, iv, 12); for (let i = 0; i < 5; i++) { const l = box(0.32, 0.025, 0.04, mats.steel, -0.15, 0.03, 1.15, iv); l.rotation.y = i * Math.PI * 2 / 5; }
  box(0.3, 0.012, 0.012, mats.steel, -0.15, 1.9, 1.15, iv); const bag = box(0.12, 0.2, 0.04, mats.clear, -0.27, 1.76, 1.15, iv, 0.02);
  cyl(0.012, 0.016, 0.06, mats.clear, -0.27, 1.62, 1.15, iv, 10); tube([[-0.27, 1.6, 1.15], [-0.3, 1.2, 1.1], [-0.42, 0.98, 0.95], [-0.5, P.y + 0.04, 0.76]], 0.004, mats.clear, iv);
  box(0.16, 0.2, 0.12, mats.cream, -0.15, 1.25, 1.22, iv, 0.01); mesh(new THREE.PlaneGeometry(0.1, 0.06), new THREE.MeshBasicMaterial({ color: 0x8fe3a0 }), -0.15, 1.29, 1.281, iv, false);
  // airway devices
  const maskG = new THREE.Group(); pt.add(maskG); maskG.visible = false;
  const mk = mesh(new THREE.SphereGeometry(0.06, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), mats.clear, -0.9, P.y + 0.235, 0, maskG, false); mk.scale.set(1.25, 0.8, 1);
  cyl(0.013, 0.013, 0.06, mats.white, -0.9, P.y + 0.305, 0, maskG, 12);
  const ettG = new THREE.Group(); pt.add(ettG); ettG.visible = false;
  tube([[-0.885, P.y + 0.235, 0], [-0.89, P.y + 0.27, 0.005], [-0.9, P.y + 0.3, 0.01]], 0.006, mats.clear, ettG); cyl(0.009, 0.009, 0.03, mats.n2o, -0.9, P.y + 0.31, 0.01, ettG, 10);
  box(0.02, 0.004, 0.13, mats.white, -0.885, P.y + 0.24, 0, ettG);
  station('patient', pt, [-0.75, 1.42, 0], [-1.55, 2.25, 1.25], [-0.62, 1.0, 0]);

  // ---------------- anesthesia workstation ----------------
  const mc = new THREE.Group(); mc.position.set(-2.0, 0, -0.85); mc.rotation.y = 0.5;
  box(0.78, 0.1, 0.62, mats.grey, 0, 0.11, 0, mc, 0.02); for (const [x, z] of [[-0.33, -0.25], [0.33, -0.25], [-0.33, 0.25], [0.33, 0.25]]) caster(mc, x, z);
  box(0.62, 0.52, 0.52, mats.cream, 0.02, 0.42, -0.02, mc, 0.015); for (let i = 0; i < 3; i++) { box(0.54, 0.14, 0.02, mats.white, 0.02, 0.26 + i * 0.16, 0.245, mc, 0.008); box(0.2, 0.014, 0.02, mats.steel, 0.02, 0.3 + i * 0.16, 0.262, mc); }
  box(0.8, 0.035, 0.6, mats.steel, 0, 0.71, 0.02, mc, 0.012);                                              // work surface
  box(0.66, 0.78, 0.2, mats.cream, 0.04, 1.12, -0.2, mc, 0.02);                                             // upright body
  box(0.78, 0.03, 0.4, mats.cream, 0.02, 1.54, -0.12, mc, 0.012);                                            // top shelf
  // main display on an arm
  const scrTex = canvasTex(512, 320, g => { g.fillStyle = '#000'; g.fillRect(0, 0, 512, 320); });
  box(0.44, 0.3, 0.04, mats.dark, -0.06, 1.34, -0.06, mc, 0.012); const scr = mesh(new THREE.PlaneGeometry(0.4, 0.25), new THREE.MeshBasicMaterial({ map: scrTex }), -0.06, 1.345, -0.038, mc, false);
  // patient monitor on the top shelf
  const monTex = canvasTex(512, 320, g => { g.fillStyle = '#000'; g.fillRect(0, 0, 512, 320); });
  box(0.42, 0.3, 0.05, mats.dark, 0.08, 1.74, -0.12, mc, 0.012); const monScr = mesh(new THREE.PlaneGeometry(0.38, 0.25), new THREE.MeshBasicMaterial({ map: monTex }), 0.08, 1.745, -0.093, mc, false);
  cyl(0.02, 0.02, 0.08, mats.dark, 0.08, 1.58, -0.12, mc, 10);
  // vaporizers on the back bar
  const vap = (x, colM) => { box(0.11, 0.2, 0.12, mats.grey, x, 1.02, -0.05, mc, 0.012); cyl(0.045, 0.05, 0.04, mats.dark, x, 1.14, -0.05, mc, 20); box(0.085, 0.05, 0.004, colM, x, 1.0, 0.012, mc); };
  vap(0.2, mats.yellow); vap(0.33, mats.purple);
  // flow tubes and knobs
  box(0.2, 0.24, 0.03, mats.dark, -0.2, 0.98, -0.085, mc, 0.008);
  [[mats.green, -0.26], [mats.n2o, -0.2], [mats.yellow, -0.14]].forEach(([m, x]) => { cyl(0.008, 0.008, 0.18, mats.clear, x, 0.99, -0.065, mc, 8); cyl(0.02, 0.02, 0.025, m, x, 0.8, -0.03, mc, 14).rotation.x = Math.PI / 2; });
  const flush = cyl(0.022, 0.022, 0.02, mats.green, 0.3, 0.77, 0.3, mc, 16);
  // breathing system on the left side: absorber, bellows, valves, APL, bag
  const bs = new THREE.Group(); bs.position.set(-0.5, 0, 0.1); mc.add(bs);
  box(0.24, 0.1, 0.34, mats.grey, 0, 0.78, 0, bs, 0.015);
  cyl(0.085, 0.085, 0.24, mats.clear, 0, 0.6, 0.05, bs, 24); const absorb = cyl(0.078, 0.078, 0.22, M(0xf3f0e6, { roughness: 1 }), 0, 0.6, 0.05, bs, 20);
  cyl(0.085, 0.085, 0.28, mats.glass, 0, 0.99, -0.07, bs, 28); const bellows = cyl(0.07, 0.07, 0.2, mats.rubber, 0, 0.93, -0.07, bs, 20); cyl(0.09, 0.09, 0.02, mats.dark, 0, 1.14, -0.07, bs, 24);
  for (const z of [0.1, 0.02]) { cyl(0.03, 0.03, 0.02, mats.dark, -0.06, 0.84, z, bs, 16); const d = sph(0.03, mats.clear, -0.06, 0.85, z, bs); d.scale.y = 0.7; }
  const apl = cyl(0.028, 0.032, 0.04, mats.dark, 0.07, 0.85, 0.12, bs, 16);
  cyl(0.012, 0.012, 0.28, mats.steel, 0.02, 0.72, 0.24, bs, 8).rotation.x = Math.PI / 2.6;
  const bagM = M(0x2f78b8, { roughness: 0.55 }); const rbag = sph(0.085, bagM, 0.02, 0.5, 0.36, bs); rbag.scale.set(0.85, 1.25, 0.85); cyl(0.014, 0.02, 0.07, bagM, 0.02, 0.63, 0.34, bs, 10);
  // gas hoses to the wall, cylinder on the back
  const wp = p => mc.worldToLocal(new THREE.Vector3(...p)).toArray();
  [[mats.green, 1.1, 0.05], [mats.n2o, 0.85, 0], [mats.yellow, 0.6, -0.05]].forEach(([m, zw, o]) => tube([[0.25 + o, 0.9, -0.31], [0.3 + o, 0.5, -0.5], wp([-4.2, 0.6, zw]), wp([-4.44, 1.5, zw])], 0.012, m, mc));
  cyl(0.055, 0.055, 0.6, mats.green, 0.3, 0.5, -0.36, mc, 18); cyl(0.02, 0.02, 0.08, mats.steel, 0.3, 0.84, -0.36, mc, 10);
  // suction canister
  cyl(0.06, 0.05, 0.18, mats.clear, 0.46, 0.95, 0.1, mc, 18); cyl(0.062, 0.062, 0.015, mats.white, 0.46, 1.045, 0.1, mc, 18);
  station('machine', mc, [-2.0, 1.98, -0.85], [-1.15, 1.55, 0.55], [-2.05, 1.05, -0.8]);

  // breathing hoses: connected to the patient, or parked on the machine
  const hoseM = M(0xffffff, { roughness: 0.6 });
  mc.updateMatrixWorld(true); bs.updateMatrixWorld(true);
  const portI = bs.localToWorld(new THREE.Vector3(-0.06, 0.85, 0.1)).toArray(), portE = bs.localToWorld(new THREE.Vector3(-0.06, 0.85, 0.02)).toArray();
  const hosesOn = new THREE.Group(), hosesOff = new THREE.Group(); scene.add(hosesOn, hosesOff);
  const yP = [-0.93, P.y + 0.36, 0.02];
  tube([portI, [-1.75, 0.75, -0.15], [-1.3, 0.85, 0.12], [-1.02, 1.2, 0.07], yP], 0.013, hoseM, hosesOn, true); tube([portE, [-1.8, 0.7, -0.3], [-1.35, 0.8, -0.05], [-1.05, 1.18, -0.02], yP], 0.013, hoseM, hosesOn, true);
  cyl(0.014, 0.014, 0.07, mats.white, yP[0] + 0.012, yP[1] - 0.035, yP[2] - 0.012, hosesOn, 10);
  const park = [-1.55, 1.05, -0.35];
  tube([portI, [-1.9, 0.6, -0.1], [-1.6, 0.62, -0.2], park], 0.013, hoseM, hosesOff, true); tube([portE, [-1.95, 0.58, -0.25], [-1.68, 0.6, -0.38], park], 0.013, hoseM, hosesOff, true);
  hosesOn.visible = false;

  // ---------------- drug cart ----------------
  const dc = new THREE.Group(); dc.position.set(-2.2, 0, 0.95); dc.rotation.y = 1.25;
  box(0.6, 0.8, 0.45, M(0x2c64a8, { roughness: 0.45 }), 0, 0.5, 0, dc, 0.015); for (const [x, z] of [[-0.25, -0.18], [0.25, -0.18], [-0.25, 0.18], [0.25, 0.18]]) caster(dc, x, z);
  for (let i = 0; i < 5; i++) { box(0.54, 0.12, 0.02, M(0x3b78c2, { roughness: 0.4 }), 0, 0.2 + i * 0.145, 0.226, dc, 0.006); box(0.22, 0.014, 0.02, mats.steel, 0, 0.235 + i * 0.145, 0.24, dc); }
  box(0.64, 0.03, 0.49, mats.steel, 0, 0.915, 0, dc, 0.01); box(0.5, 0.012, 0.3, mats.drape, 0, 0.936, 0, dc);
  ['#f5e04a', '#58b5e8', '#ef5350', '#f08a24', '#9aa4ad', '#b08adf', '#6fbf73'].forEach((c, i) => { const s = cyl(0.011, 0.011, 0.11, mats.clear, -0.2 + i * 0.065, 0.955, 0.02, dc, 10); s.rotation.x = Math.PI / 2; box(0.024, 0.002, 0.04, M(c), -0.2 + i * 0.065, 0.967, 0.02, dc); cyl(0.004, 0.004, 0.05, mats.white, -0.2 + i * 0.065, 0.955, 0.1, dc, 6).rotation.x = Math.PI / 2; });
  box(0.14, 0.2, 0.12, mats.red, 0.36, 0.72, 0, dc, 0.02);
  station('drugs', dc, [-2.2, 1.28, 0.95], [-1.25, 1.75, 1.75], [-2.15, 0.9, 0.95]);

  // ---------------- airway cart ----------------
  const ac = new THREE.Group(); ac.position.set(-1.25, 0, -1.55); ac.rotation.y = 0.1;
  box(0.55, 0.03, 0.4, mats.steel, 0, 0.9, 0, ac, 0.01); box(0.55, 0.03, 0.4, mats.steel, 0, 0.35, 0, ac, 0.01);
  for (const [x, z] of [[-0.25, -0.17], [0.25, -0.17], [-0.25, 0.17], [0.25, 0.17]]) { cyl(0.012, 0.012, 0.86, mats.steel, x, 0.47, z, ac, 8); caster(ac, x, z); }
  box(0.46, 0.008, 0.3, mats.drape, 0, 0.92, 0, ac);
  const lh = cyl(0.014, 0.014, 0.12, mats.steel, -0.14, 0.94, 0.02, ac, 12); lh.rotation.z = Math.PI / 2; const blade = box(0.11, 0.012, 0.022, mats.steel, -0.14, 0.94, -0.05, ac); blade.rotation.y = Math.PI / 2;
  for (const z of [0.04, -0.03]) tube([[0.0, 0.935, z], [0.08, 0.935, z + 0.01], [0.17, 0.935, z - 0.03], [0.2, 0.935, z - 0.07]], 0.006, mats.clear, ac);
  cyl(0.012, 0.012, 0.09, mats.clear, -0.02, 0.94, 0.12, ac, 10).rotation.z = Math.PI / 2; box(0.1, 0.02, 0.05, mats.green, 0.14, 0.94, 0.12, ac, 0.008);
  box(0.3, 0.16, 0.24, mats.cream, 0, 0.45, 0, ac, 0.02);
  station('airway', ac, [-1.25, 1.2, -1.55], [-0.75, 1.7, -0.35], [-1.25, 0.9, -1.55]);

  // ---------------- chart workstation ----------------
  const ch = new THREE.Group(); ch.position.set(-0.9, 0, 1.75); ch.rotation.y = Math.PI + 0.35;
  cyl(0.02, 0.02, 1.05, mats.steel, 0, 0.55, 0, ch, 10); for (let i = 0; i < 5; i++) { const l = box(0.3, 0.025, 0.04, mats.dark, 0, 0.03, 0, ch); l.rotation.y = i * Math.PI * 2 / 5; }
  box(0.46, 0.025, 0.3, mats.white, 0, 1.05, 0.02, ch, 0.01);
  const chartTex = canvasTex(512, 320, (g) => { g.fillStyle = '#f4f8fb'; g.fillRect(0, 0, 512, 320); g.fillStyle = '#2c64a8'; g.fillRect(0, 0, 512, 46); g.fillStyle = '#fff'; g.font = 'bold 24px sans-serif'; g.fillText('PRE-OP RECORD', 16, 32); g.fillStyle = '#aab6c0'; for (let i = 0; i < 9; i++) g.fillRect(18, 66 + i * 27, 180 + ((i * 97) % 260), 10); });
  box(0.46, 0.3, 0.025, mats.dark, 0, 1.36, -0.08, ch, 0.01); mesh(new THREE.PlaneGeometry(0.43, 0.27), new THREE.MeshBasicMaterial({ map: chartTex }), 0, 1.36, -0.066, ch, false);
  cyl(0.015, 0.015, 0.2, mats.dark, 0, 1.16, -0.09, ch, 8); box(0.3, 0.012, 0.1, mats.dark, 0, 1.068, 0.08, ch);
  station('chart', ch, [-0.9, 1.68, 1.75], [-1.5, 1.6, 0.75], [-0.9, 1.3, 1.75]);

  // ---------------- surgical side: back table, mayo stand, team ----------------
  const bt = new THREE.Group(); bt.position.set(2.2, 0, -1.6); scene.add(bt);
  box(1.5, 0.04, 0.7, mats.steel, 0, 0.9, 0, bt); box(1.56, 0.5, 0.76, mats.drape, 0, 0.67, 0, bt, 0.02); for (const [x, z] of [[-0.7, -0.3], [0.7, -0.3], [-0.7, 0.3], [0.7, 0.3]]) cyl(0.015, 0.015, 0.9, mats.steel, x, 0.45, z, bt, 8);
  for (let i = 0; i < 9; i++) box(0.02, 0.01, 0.16, mats.steel, -0.55 + i * 0.07, 0.93, 0.05, bt); cyl(0.09, 0.07, 0.07, mats.steel, 0.4, 0.955, -0.1, bt, 20); box(0.3, 0.05, 0.22, mats.steel, 0.1, 0.945, -0.15, bt, 0.01);
  const mayo = new THREE.Group(); mayo.position.set(0.75, 0, 0.75); scene.add(mayo);
  cyl(0.018, 0.018, 1.1, mats.steel, 0.25, 0.55, 0, mayo, 8); box(0.5, 0.025, 0.35, mats.steel, 0, 1.12, 0, mayo, 0.01); box(0.52, 0.01, 0.37, mats.drape, 0, 1.136, 0, mayo); box(0.5, 0.03, 0.05, mats.steel, 0, 0.03, 0, mayo);
  for (let i = 0; i < 6; i++) box(0.015, 0.008, 0.14, mats.steel, -0.16 + i * 0.06, 1.146, 0, mayo);
  const person = (x, z, ry, bodyM, skinM) => { const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; scene.add(g);
    cap(0.17, 0.62, bodyM, 0, 1.05, 0, g).scale.set(1, 1, 0.72); for (const s of [1, -1]) { cap(0.075, 0.62, bodyM, s * 0.09, 0.42, 0, g); const a = cap(0.05, 0.46, bodyM, s * 0.24, 1.18, 0.1, g); a.rotation.x = -0.9; a.rotation.z = s * 0.25; sph(0.045, mats.white, s * 0.2, 1.05, 0.33, g); box(0.1, 0.05, 0.2, mats.dark, s * 0.09, 0.03, 0.04, g, 0.02); }
    sph(0.1, skinM, 0, 1.68, 0, g); const c = mesh(new THREE.SphereGeometry(0.107, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), mats.hair, 0, 1.69, -0.01, g); box(0.13, 0.07, 0.03, mats.hair, 0, 1.645, 0.085, g, 0.012); return g; };
  person(0.25, -0.72, 0, mats.blue, mats.skin2); person(1.45, -1.05, -0.6, mats.blue, mats.skin); person(2.7, 1.6, -2.3, mats.scrub, mats.skin);
  // stool, bins
  cyl(0.17, 0.17, 0.05, mats.pad, -1.55, 0.55, 0.15, scene, 20); cyl(0.02, 0.02, 0.5, mats.steel, -1.55, 0.28, 0.15, scene, 8); cyl(0.2, 0.2, 0.03, mats.steel, -1.55, 0.03, 0.15, scene, 5);
  cyl(0.2, 0.17, 0.5, mats.red, 3.4, 0.25, 2.6, scene, 20); cyl(0.2, 0.17, 0.5, mats.steel, 2.9, 0.25, 2.9, scene, 20);

  // ---------------- camera ----------------
  const home = { cam: new THREE.Vector3(-2.9, 2.35, 3.3), target: new THREE.Vector3(-0.95, 0.95, -0.1) };
  camera.position.copy(home.cam); controls.target.copy(home.target);
  let fly = null;
  function flyTo(id) { const s = id && stations[id] ? stations[id] : home; fly = { t: 0, c0: camera.position.clone(), t0: controls.target.clone(), c1: s.cam.clone(), t1: s.target.clone() }; }

  // ---------------- picking ----------------
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(); let down = null, hoverId = null;
  const pickAt = e => { const r = canvas.getBoundingClientRect(); ndc.set((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera); const hit = ray.intersectObjects(Object.values(stations).map(s => s.group), true)[0]; return hit ? hit.object.userData.station : null; };
  canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; fly = null; });
  canvas.addEventListener('pointerup', e => { if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 7) { const id = pickAt(e); if (id && hooks.onPick) hooks.onPick(id); } down = null; });
  canvas.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse' || down) return; const id = pickAt(e); if (id !== hoverId) { hoverId = id; canvas.style.cursor = id ? 'pointer' : 'grab'; if (hooks.onHover) hooks.onHover(id); } });

  function resize() { const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return; renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w / h < 1 ? 62 : 48; camera.updateProjectionMatrix(); }
  window.addEventListener('resize', resize); resize();

  const v = new THREE.Vector3();
  function project(id) { const s = stations[id]; v.copy(s.anchor).project(camera); return { x: (v.x + 1) / 2 * canvas.clientWidth, y: (1 - v.y) / 2 * canvas.clientHeight, visible: v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05 }; }

  // st: { breath 0..1, monitors, mask, ett, eyesOpen, taped, bag 0..1, bellows 0..1, absorbent 0..1, draped, drawScreens(gMachine, gMonitor, w, h) }
  let tAcc = 0, scrT = 0;
  function update(dt, st) {
    tAcc += dt;
    if (fly) { fly.t = Math.min(1, fly.t + dt / 0.9); const k = fly.t * fly.t * (3 - 2 * fly.t); camera.position.lerpVectors(fly.c0, fly.c1, k); controls.target.lerpVectors(fly.t0, fly.t1, k); if (fly.t >= 1) fly = null; }
    controls.update();
    if (st) {
      chest.scale.set(1, 1 + 0.16 * st.breath, 1 + 0.05 * st.breath); belly.scale.y = 0.78 + 0.07 * st.breath;
      mon.visible = !!st.monitors; probeLed.visible = Math.sin(tAcc * 9) > 0;
      maskG.visible = !!st.mask; ettG.visible = !!st.ett; hosesOn.visible = !!(st.mask || st.ett); hosesOff.visible = !hosesOn.visible;
      eyes.forEach(e => { e.scale.y = st.eyesOpen ? 0.5 : 0.08; e.material = st.eyesOpen ? eyeM : lidM; }); tapes.forEach(t => { t.visible = !!st.taped; });
      rbag.scale.set(0.5 + 0.4 * st.bag, 1.25, 0.5 + 0.4 * st.bag);
      bellows.scale.y = 0.12 + 0.88 * st.bellows; bellows.position.y = 0.85 + 0.1 * (0.12 + 0.88 * st.bellows) + 0.0;
      absorb.material.color.setHex(st.absorbent < 0.5 ? 0x8f6fc7 : 0xf3f0e6);
      drapeTop.visible = !!st.draped;
      scrT += dt; if (scrT > 0.25 && st.drawScreens) { scrT = 0; st.drawScreens(scrTex.image.getContext('2d'), monTex.image.getContext('2d'), 512, 320); scrTex.needsUpdate = true; monTex.needsUpdate = true; }
    }
    renderer.render(scene, camera);
  }
  return { update, flyTo, project, resize, stations, camera, controls };
}
