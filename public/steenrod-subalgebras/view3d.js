// 3D view of A(n): the Milnor basis as the corners of a cube.
//
// Write each Milnor exponent r_t in binary. Bit s of r_t is a bit P^s_t (dual to xi_t^{2^s}) of degree
// 2^s (2^t - 1), so the basis of A(n) is the set of 0/1 vectors on the (n+1)(n+2)/2 bits P^s_t with
// s + t <= n + 1, and degree is linear in them. Each bit P^s_t gets a vector whose height is its degree; a
// cell sits at the sum of the vectors of its bits. Layer l = s + t - 1 holds the generators of
// A(l)//A(l-1), and its vectors get longer as l grows, so A(2) shows as eight small A(1)-cubes at the
// corners of a large one.
//
// Sq^{2^j} Sq(R) always contains Sq(R + 2^j e_1) when bit P^j_1 of R is 0: these "cube edges" are
// translations by the vector of P^j_1, so each Sq^{2^j} is a family of parallel segments. The other terms of
// Milnor's product formula (dashed) come from brackets in the associated graded algebra.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const SUPS = '⁰¹²³⁴⁵⁶⁷⁸⁹', SUBS = '₀₁₂₃₄₅₆₇₈₉';
const sub = s => String(s).split('').map(c => SUBS[c]).join('');
const ANG = {1: [0, 90], 2: [15, 135, 255], 3: [60, 150, 240, 330]};     // degrees, per layer
const PT = {1: 0.3, 2: 0.42, 3: 0.2};
const DASH = {1: [0.3, 0.2], 2: [0.7, 0.4], 3: [1.4, 0.9]};            // bracket edges, in degree units                                  // cell size, in degree units

let api, canvas, overlay, renderer, scene, camera, controls, D = null, n = 0, cache = {};
let pos = [], cellPts, cellCol, edgeObjs = [], labels = [], spread = 1, selected = -1, hovered = -1;
let theme = {}, lastRead = '';

export function init(a) {
  api = a;
  canvas = document.getElementById('c3d');
  overlay = document.getElementById('lab3d');
  renderer = new THREE.WebGLRenderer({canvas, antialias: true});
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(32, 1, 0.1, 5000);
  controls = new OrbitControls(camera, canvas);
  controls.addEventListener('change', render);
  readTheme();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { readTheme(); recolor(); });
  addEventListener('resize', () => { if (D) { size(); fit(); } });
  let down = null;
  canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
  canvas.addEventListener('pointerup', e => {
    if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) { selected = nearest(e.clientX, e.clientY); recolor(); }
    down = null;
  });
  canvas.addEventListener('pointermove', e => { if (!e.buttons) hover(e.clientX, e.clientY); });
  canvas.addEventListener('pointerleave', () => { hovered = -1; if (selected < 0) api.read(lastRead); });
  document.getElementById('spread').addEventListener('input', e => { spread = +e.target.value; place(); });
}

function readTheme() {
  const cs = getComputedStyle(document.documentElement), c = k => new THREE.Color(cs.getPropertyValue(k).trim());
  theme = {paper: c('--paper'), ink: c('--ink'), muted: c('--muted'), accent: c('--accent'),
    k: [c('--ink'), c('--c1'), c('--c0'), c('--c3')], cat: [0, 1, 2, 3, 4, 5, 6, 7].map(i => c('--c' + i))};
  if (renderer) renderer.setClearColor(theme.paper);
}

export async function setN(k) {
  n = k; selected = -1; hovered = -1;
  if (!cache[k]) cache[k] = await (await fetch(`A${k}-milnor.json`)).json();
  D = cache[k];
  build(); size(); fit(); recolor();
}

// ---- geometry
function genVectors() {
  return D.gens.map(([s, t, d]) => {
    const l = s + t - 1, i = t - 1;
    if (l === 0) return new THREE.Vector3(0, d, 0);
    const layerMean = D.gens.filter(g => g[0] + g[1] - 1 === l).reduce((a, g) => a + g[2], 0) / (l + 1);
    const r = spread * 1.25 * layerMean, a = ANG[Math.min(l, 3)][i] * Math.PI / 180;
    return new THREE.Vector3(r * Math.cos(a), d, r * Math.sin(a));
  });
}
function place() {
  const W = genVectors(), c = new THREE.Vector3();
  pos = D.cells.map(([deg, bits]) => {
    const p = new THREE.Vector3();
    W.forEach((w, g) => { if (bits >> g & 1) p.add(w); });
    return p;
  });
  pos.forEach(p => c.add(p)); c.divideScalar(pos.length);
  pos.forEach(p => p.sub(c));
  const P = cellPts.geometry.attributes.position;
  pos.forEach((p, i) => P.setXYZ(i, p.x, p.y, p.z)); P.needsUpdate = true;
  cellPts.geometry.computeBoundingSphere();
  for (const o of edgeObjs) {
    const A = o.geometry.attributes.position;
    o.userData.list.forEach((e, j) => { const a = pos[D.edges[e][0]], b = pos[D.edges[e][1]]; A.setXYZ(2 * j, a.x, a.y, a.z); A.setXYZ(2 * j + 1, b.x, b.y, b.z); });
    A.needsUpdate = true; o.geometry.computeBoundingSphere();
    if (o.material.isLineDashedMaterial) o.computeLineDistances();
  }
  render();
}
function dotTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'); g.beginPath(); g.arc(32, 32, 28, 0, 7); g.fillStyle = '#fff'; g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
let tex;
function build() {
  scene.clear(); edgeObjs = [];
  overlay.replaceChildren(); labels = [];
  tex ||= dotTexture();
  const N = D.cells.length;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * N), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(3 * N), 3));
  cellPts = new THREE.Points(g, new THREE.PointsMaterial({size: PT[n], sizeAttenuation: true, map: tex, alphaTest: 0.5, vertexColors: true}));
  cellPts.renderOrder = 2;
  scene.add(cellPts);
  for (let k = 0; k <= n; k++) for (const cube of [1, 0]) {
    const list = [];
    D.edges.forEach((e, i) => { if (e[2] === k && e[3] === cube) list.push(i); });
    if (!list.length) continue;
    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6 * list.length), 3));
    eg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(6 * list.length), 3));
    const mat = cube ? new THREE.LineBasicMaterial({vertexColors: true})
                     : new THREE.LineDashedMaterial({vertexColors: true, dashSize: DASH[n][0], gapSize: DASH[n][1]});
    const o = new THREE.LineSegments(eg, mat);
    o.userData = {k, cube, list};
    edgeObjs.push(o); scene.add(o);
  }
  place();
}

// ---- colour and highlight
const mixed = (c, f) => c.clone().lerp(theme.paper, f);
function quotientKey(bits, fromLayer) {      // the bits in layers >= fromLayer
  let m = 0;
  D.gens.forEach(([s, t], g) => { if (s + t - 1 >= fromLayer && bits >> g & 1) m |= 1 << g; });
  return m;
}
function layerIndex(bits, l) {                // the bits of one layer, as a small integer
  let m = 0, j = 0;
  D.gens.forEach(([s, t], g) => { if (s + t - 1 === l) { if (bits >> g & 1) m |= 1 << j; j++; } });
  return m;
}
function layerDeg(bits, l) { let d = 0; D.gens.forEach(([s, t, dg], g) => { if (s + t - 1 === l && bits >> g & 1) d += dg; }); return d; }
function copies(l) {                          // bit patterns of layer l, by degree, as in the 2D page
  const seen = new Map();
  D.cells.forEach(([deg, bits]) => { const m = layerIndex(bits, l); if (!seen.has(m)) seen.set(m, layerDeg(bits, l)); });
  return [...seen.entries()].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

export function recolor() {
  if (!D) return;
  const st = api.state(), N = D.cells.length;
  const cellC = new Array(N).fill(theme.ink);
  let edgeC = e => e[3] || n < 3 ? theme.k[e[2]] : mixed(theme.k[e[2]], 0.6), dimAll = false, marks = [], read = null;
  if (selected >= 0) {
    const S = submodule(selected);
    dimAll = true;
    for (let i = 0; i < N; i++) cellC[i] = S.has(i) ? theme.accent : mixed(theme.ink, 0.8);
    edgeC = e => S.has(e[0]) && S.has(e[1]) ? theme.accent : null;
    const c = D.cells[selected];
    read = `<div><span class="nm">${pname(c[1])}</span> = ${c[2]} &nbsp;<span class="hint">degree ${c[0]}</span></div>` +
      `<div>generates a submodule of dimension <b>${S.dim}</b>, supported on ${S.size} cell${S.size === 1 ? '' : 's'}. <span class="hint">Click empty space to clear.</span></div>`;
  } else if (st.hl === 'a1' && n >= 2) {
    const col = b => theme.cat[layerIndex(b, 2) % 8];
    for (let i = 0; i < N; i++) cellC[i] = col(D.cells[i][1]);
    edgeC = e => { const A = D.cells[e[0]][1], B = D.cells[e[1]][1]; return quotientKey(A, 2) === quotientKey(B, 2) ? col(A) : null; };
    dimAll = true;
    read = `<div>The cells with the same bits in layers ≥ 2 form a 3-cube, a copy of A(1) in the associated graded algebra; coloured by their bits P<sup>2</sup><sub>1</sub>, P<sup>1</sup><sub>2</sub>, P<sup>0</sup><sub>3</sub> (A(2)//A(1)). Edges inside a cube are lit.</div>`;
  } else if (st.hl === 'a2' && n === 3) {
    const cp = copies(3), [m, dg] = cp[st.copy % cp.length];
    const inC = b => layerIndex(b, 3) === m;
    for (let i = 0; i < N; i++) cellC[i] = inC(D.cells[i][1]) ? theme.accent : mixed(theme.ink, 0.8);
    edgeC = e => e[2] <= 2 && inC(D.cells[e[0]][1]) && inC(D.cells[e[1]][1]) ? theme.accent : null;
    dimAll = true;
    api.step(dg ? `layer-3 bits of degree ${dg}` : 'A(2) itself');
    read = `<div>The 64 cells with these layer-3 bits (P<sup>3</sup><sub>1</sub>, P<sup>2</sup><sub>2</sub>, P<sup>1</sup><sub>3</sub>, P<sup>0</sup><sub>4</sub>) are a translated copy of the A(2) cube. Step through all 16 with ◀ ▶.</div>`;
  } else if (st.hl === 'ext') {
    dimAll = true;
    for (let i = 0; i < N; i++) cellC[i] = mixed(theme.ink, 0.8);
    edgeC = () => null;
    for (const [lab, cs] of D.ext) { cs.forEach(i => cellC[i] = theme.accent); marks.push([lab, cs[0]]); }
    read = `<div>E(${n}) = Λ(${Array.from({length: n + 1}, (_, j) => 'Q' + sub(j)).join(', ')}): each Q<sub>I</sub>, a sum of the lit cells.</div>`;
  } else if (st.hl === 'brk') {
    edgeC = e => e[3] ? mixed(theme.k[e[2]], 0.88) : theme.k[e[2]];
    read = `<div>Bracket edges: the terms of Sq<sup>2<sup>j</sup></sup>·x other than the cube edge. In the associated graded algebra they come from the Lie bracket, e.g. Sq²Sq¹ = Sq³ + Q₁.</div>`;
  }
  const dim = c => mixed(c, 0.86);
  const cc = cellPts.geometry.attributes.color;
  cellC.forEach((c, i) => cc.setXYZ(i, c.r, c.g, c.b)); cc.needsUpdate = true;
  for (const o of edgeObjs) {
    o.visible = st.show[o.userData.k];
    const C = o.geometry.attributes.color;
    o.userData.list.forEach((e, j) => {
      let c = edgeC(D.edges[e]);
      if (!c) c = dim(theme.k[o.userData.k]);
      C.setXYZ(2 * j, c.r, c.g, c.b); C.setXYZ(2 * j + 1, c.r, c.g, c.b);
    });
    C.needsUpdate = true;
  }
  // labels: Sq^i always (if on), plus the marks of the current mode
  overlay.replaceChildren(); labels = [];
  if (st.labels && !marks.length) for (const [i, c] of D.sq) if (n < 3 || (i & (i - 1)) === 0) labels.push([c, i === 0 ? '1' : `<i>Sq</i><sup>${i}</sup>`, 'sq']);
  for (const [lab, c] of marks) labels.push([c, lab, 'mk']);
  for (const L of labels) { const d = document.createElement('div'); d.className = 'l3 ' + L[2]; d.innerHTML = L[1]; overlay.appendChild(d); L.push(d); }
  lastRead = read || baseRead();
  api.read(lastRead);
  render();
}
function baseRead() {
  const cube = D.edges.filter(e => e[3]).length, brk = D.edges.length - cube, dimc = D.gens.length;
  return `<div><span class="nm">A(${n})</span> in the Milnor basis: ${D.cells.length} cells at the corners of a ${dimc}-cube, one axis for each bit P<sup><i>s</i></sup><sub><i>t</i></sub>, height = degree. ` +
    `${cube} cube edges (solid), ${brk} bracket edges (dashed).</div><div class="hint">Drag to turn, scroll to zoom; hover a cell for its name, click it for the submodule it generates.</div>`;
}
export function clear() { selected = -1; recolor(); }
function pname(bits) {
  const parts = [];
  D.gens.forEach(([s, t], g) => { if (bits >> g & 1) parts.push(`P<sup>${s}</sup><sub>${t}</sub>`); });
  return parts.join('') || '1';
}

// the submodule A(n)·x over F_2, by the edges (the action of Sq^{2^k} in the Milnor basis)
function submodule(x) {
  const N = D.cells.length, W = Math.ceil(N / 32), out = D.cells.map(() => []);
  D.edges.forEach(([a, b, k]) => out[a].push([b, k]));
  const unit = i => { const v = new Uint32Array(W); v[i >> 5] |= 1 << (i & 31); return v; };
  const act = (v, k) => {
    const w = new Uint32Array(W);
    for (let i = 0; i < N; i++) if (v[i >> 5] >>> (i & 31) & 1) for (const [j, kk] of out[i]) if (kk === k) w[j >> 5] ^= 1 << (j & 31);
    return w;
  };
  const piv = new Map(), supp = new Uint32Array(W); let dim = 0;
  const queue = [unit(x)];
  while (queue.length) {
    const v = queue.pop(), r = v.slice();
    let top;
    for (;;) {
      top = -1;
      for (let w = W - 1; w >= 0 && top < 0; w--) if (r[w]) top = w * 32 + 31 - Math.clz32(r[w]);
      if (top < 0 || !piv.has(top)) break;
      const p = piv.get(top); for (let w = 0; w < W; w++) r[w] ^= p[w];
    }
    if (top < 0) continue;
    piv.set(top, r); dim++;
    for (let w = 0; w < W; w++) supp[w] |= v[w];
    for (let k = 0; k <= n; k++) { const y = act(v, k); if (y.some(z => z)) queue.push(y); }
  }
  const S = new Set();
  for (let i = 0; i < N; i++) if (supp[i >> 5] >>> (i & 31) & 1) S.add(i);
  S.dim = dim;
  return S;
}

// ---- view
function size() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  const P = document.getElementById('panel').getBoundingClientRect();
  const shift = w > 760 ? Math.min(P.right, w * 0.45) / 2 : 0;
  camera.setViewOffset(w, h, -shift, 0, w, h);
  camera.updateProjectionMatrix();
}
export function fit() {
  if (!D) return;
  let R = 0; for (const p of pos) R = Math.max(R, p.length());
  const d = R / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * (innerWidth > 760 ? 1.05 : 1.2);
  const az = THREE.MathUtils.degToRad(35), el = THREE.MathUtils.degToRad(14);
  camera.position.set(d * Math.cos(el) * Math.sin(az), d * Math.sin(el), d * Math.cos(el) * Math.cos(az));
  camera.near = d / 50; camera.far = d * 4; camera.updateProjectionMatrix();
  controls.target.set(0, 0, 0); controls.update();
  cellPts.material.size = PT[n] * (n === 3 ? 1 : 1);
  render();
}
export function resize() { size(); render(); }
function render() {
  if (!D) return;
  renderer.render(scene, camera);
  const w = innerWidth, h = innerHeight, v = new THREE.Vector3();
  for (const L of labels) {
    v.copy(pos[L[0]]).project(camera);
    L[3].style.transform = `translate(${((v.x + 1) / 2 * w + 6).toFixed(1)}px, ${((1 - v.y) / 2 * h - 18).toFixed(1)}px)`;
    L[3].style.display = v.z < 1 ? '' : 'none';
  }
}
function nearest(cx, cy) {
  const w = innerWidth, h = innerHeight, v = new THREE.Vector3();
  let best = -1, bd = 14;
  pos.forEach((p, i) => {
    v.copy(p).project(camera);
    const d = Math.hypot((v.x + 1) / 2 * w - cx, (1 - v.y) / 2 * h - cy);
    if (d < bd) { bd = d; best = i; }
  });
  return best;
}
function hover(cx, cy) {
  if (selected >= 0 || !D) return;
  const i = nearest(cx, cy);
  if (i === hovered) return;
  hovered = i;
  if (i < 0) { api.read(lastRead); return; }
  const c = D.cells[i];
  api.read(`<div><span class="nm">${pname(c[1])}</span> = ${c[2]} &nbsp;<span class="hint">degree ${c[0]}</span></div>` +
    `<div class="hint">${D.edges.filter(e => e[0] === i).length} edges out, ${D.edges.filter(e => e[1] === i).length} in</div>`);
}
export function show(on) {
  canvas.style.display = on ? 'block' : 'none';
  overlay.style.display = on ? 'block' : 'none';
  if (on && D) { size(); render(); }
}
