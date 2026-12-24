// Procedural surface textures: colour, relief (normal) and roughness maps generated in the browser.
import * as THREE from 'three';

function rng(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function lattice(seed, period) {
  const r = rng(seed), g = new Float32Array(period * period); for (let i = 0; i < g.length; i++) g[i] = r();
  return (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, x0 = ((xi % period) + period) % period, x1 = (x0 + 1) % period, y0 = ((yi % period) + period) % period, y1 = (y0 + 1) % period;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), a = g[y0 * period + x0], b = g[y0 * period + x1], c = g[y1 * period + x0], d = g[y1 * period + x1]; return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
}
// tileable fractal noise over u,v in 0..1
export function fbm(seed, base, oct = 4) { const ns = []; for (let o = 0; o < oct; o++) ns.push(lattice(seed + o * 31, base << o)); return (u, v) => { let a = 0, amp = 0.5, tot = 0; for (let o = 0; o < oct; o++) { a += ns[o](u * (base << o), v * (base << o)) * amp; tot += amp; amp *= 0.5; } return a / tot; }; }

function tex(size, fill, srgb) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'), img = g.createImageData(size, size); fill(img.data); g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
}
const field = (size, fn) => { const h = new Float32Array(size * size); for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = fn(x / size, y / size, x, y); return h; };
function normalMap(h, size, k) {
  return tex(size, d => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const xl = h[y * size + (x + size - 1) % size], xr = h[y * size + (x + 1) % size], yu = h[((y + size - 1) % size) * size + x], yd = h[((y + 1) % size) * size + x];
    let nx = (xl - xr) * k, ny = (yd - yu) * k, nz = 1; const l = Math.hypot(nx, ny, nz); const i = (y * size + x) * 4; d[i] = (nx / l * 0.5 + 0.5) * 255; d[i + 1] = (ny / l * 0.5 + 0.5) * 255; d[i + 2] = (nz / l * 0.5 + 0.5) * 255; d[i + 3] = 255; } });
}
const grey = (h, size, lo, hi) => tex(size, d => { for (let i = 0; i < size * size; i++) { const v = (lo + (hi - lo) * h[i]) * 255; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; } });
const colour = (size, fn) => tex(size, d => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const c = fn(x / size, y / size, x, y), i = (y * size + x) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255; } }, true);

export function makeTextures() {
  const T = {};
  { // sheet-vinyl floor: fine chips, mop streaks and scuffs in the gloss
    const S = 512, chips = fbm(11, 64, 3), big = fbm(12, 4, 4), streak = fbm(13, 3, 3), r = rng(5), spk = new Float32Array(S * S);
    for (let i = 0; i < 9000; i++) { const x = r() * S | 0, y = r() * S | 0, v = r() < 0.5 ? -1 : 1, n = 1 + (r() * 3 | 0); for (let k = 0; k < n; k++) spk[((y + (k >> 1)) % S) * S + (x + (k & 1)) % S] = v * (0.4 + r() * 0.6); }
    T.floorMap = colour(S, (u, v, x, y) => { const s = spk[y * S + x], c = chips(u, v) - 0.5, b = big(u, v) - 0.5, k = 1 + c * 0.16 + b * 0.10 + s * 0.13; return [112 * k, 132 * k + s * 3, 138 * k + s * 5]; });
    T.floorRough = grey(field(S, (u, v) => Math.min(1, Math.max(0, 0.35 + (big(u, v) - 0.5) * 0.9 + (streak(u * 0.4, v * 3) - 0.5) * 0.7))), S, 0.16, 0.46);
    T.floorNormal = normalMap(field(S, (u, v) => chips(u, v) * 0.5 + big(u, v) * 2), S, 1.1);
  }
  { // brushed stainless: long streaks along u
    const S = 256, a = fbm(21, 2, 2), ln = lattice(22, 256), h = field(S, (u, v) => ln(u * 6, v * 256) * 0.7 + ln(u * 23 + 9, v * 256 + 40) * 0.3 + a(u, v) * 0.3);
    T.brushNormal = normalMap(h, S, 0.55); T.brushRough = grey(h, S, 0.22, 0.48);
  }
  { // moulded plastic: fine pebble grain
    const S = 256, n = fbm(31, 48, 2), h = field(S, (u, v) => n(u, v)); T.grainNormal = normalMap(h, S, 0.9); T.grainRough = grey(h, S, 0.38, 0.62);
  }
  { // woven cloth and non-woven drape
    const S = 256, n = fbm(41, 32, 3), h = field(S, (u, v) => { const a = Math.sin(u * Math.PI * 2 * 48), b = Math.sin(v * Math.PI * 2 * 48); return (a * b > 0 ? Math.abs(a) : Math.abs(b)) * 0.6 + n(u, v) * 0.5; });
    T.weaveNormal = normalMap(h, S, 1.6);
    const w = fbm(42, 3, 5), hw = field(S, (u, v) => w(u, v) * 3 + n(u, v) * 0.25); T.wrinkleNormal = normalMap(hw, S, 2.4);
    const hf = field(S, (u, v) => { const a = (u * 16) % 1, b = (v * 16) % 1; return Math.min(1, Math.min(a, 1 - a, b, 1 - b) * 6) * 0.8 + n(u, v) * 0.3; }); T.waffleNormal = normalMap(hf, S, 2.2);
  }
  { // ribbed hose (ridges along u), pleated bellows (ridges along v)
    const S = 64; T.ribNormal = normalMap(field(S, u => 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 4)), S, 5); T.pleatNormal = normalMap(field(S, (u, v) => Math.abs(((v * 4) % 1) - 0.5) * 2), S, 9);
  }
  { // mineral-fibre ceiling tile
    const S = 256, n = fbm(51, 40, 3), r = rng(7), pit = new Float32Array(S * S); for (let i = 0; i < 1500; i++) { const x = r() * S | 0, y = r() * S | 0; pit[y * S + x] = 1; pit[y * S + (x + 1) % S] = 0.6; }
    const edge = (u) => { const a = Math.min(u, 1 - u); return a < 0.012 ? 1 : 0; };
    T.tileMap = colour(S, (u, v, x, y) => { const e = Math.max(edge(u), edge(v)), k = (0.93 + (n(u, v) - 0.5) * 0.08 - pit[y * S + x] * 0.22) * (e ? 0.8 : 1); return [236 * k, 238 * k, 234 * k]; });
    T.tileNormal = normalMap(field(S, (u, v, x, y) => n(u, v) * 0.4 - pit[y * S + x] - Math.max(edge(u), edge(v)) * 1.5), S, 1.4);
  }
  { // soda-lime granules, skin
    const S = 128, n = fbm(61, 24, 2); T.granNormal = normalMap(field(S, (u, v) => n(u, v) > 0.5 ? 1 : 0.2), S, 3);
    const s = fbm(71, 24, 3); T.skinNormal = normalMap(field(S, (u, v) => s(u, v)), S, 0.7);
  }
  { // perforated metal for the airflow ceiling
    const S = 128, h = field(S, (u, v) => { const a = (u * 16) % 1 - 0.5, b = (v * 16) % 1 - 0.5; return a * a + b * b < 0.06 ? 0 : 1; });
    T.perfMap = colour(S, (u, v, x, y) => { const k = h[y * S + x] ? 226 : 70; return [k, k + 2, k + 3]; }); T.perfNormal = normalMap(h, S, 1.2);
  }
  return T;
}

// A flat label or printed panel drawn with the 2D canvas API.
export function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
}
