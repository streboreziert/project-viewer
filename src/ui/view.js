// The 3D view: light, floor, lines, picking and drawing only when something changed
import * as THREE from 'three';
import { MeshBVH, acceleratedRaycast } from 'three-mesh-bvh';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { Rig, VIEWS } from './rig.js';
import { h } from './dom.js';
const { Vector2, Vector3, Color } = THREE;

export const INK = { bg: '#0f1011', axis: '#d4613a', pick: '#4f9bef', grid: '#6f777b' };
export const THEMES = {
  dark: { bg: '#0f1011', minor: 0.075, major: 0.17, grid: '#8b9499' },
  slate: { bg: '#2a2f33', minor: 0.09, major: 0.2, grid: '#b4bec4' },
  paper: { bg: '#eceae4', minor: 0.12, major: 0.26, grid: '#5a6166' },
};

const GRID_V =
  'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }';
const GRID_F = `varying vec3 vW; uniform float uS, uF, uR, uMin, uMaj; uniform vec3 uC, uG, uA; uniform float uUnder, uHole;
float ln(vec2 p, float s){ vec2 c = p / s, w = fwidth(c); vec2 g = abs(fract(c - .5) - .5) / w; vec2 a = 1. - min(g, 1.); a *= 1. - smoothstep(.25, .6, w); return max(a.x, a.y); }
float tick(vec2 p, vec2 w, float S, float len){ vec2 q = abs(fract(p / S - .5) - .5) * S; return max(step(abs(p.y), len) * (1. - min(q.x / (w.x * 1.15), 1.)), step(abs(p.x), len) * (1. - min(q.y / (w.y * 1.15), 1.))); }
void main(){ vec2 p = vW.xy; float r = length(p - uC.xy), fade = 1. - smoothstep(uR * .22, uR, r), far = 1. - smoothstep(uR * .4, uR, r); if (fade <= 0.) discard;
 float a = max(ln(p, uS) * uMin * (1. - uF), max(ln(p, uS * 10.) * mix(uMaj, uMin, uF), ln(p, uS * 100.) * uMaj));
 vec2 w = fwidth(p); float ax = 1. - min(abs(p.y) / (w.y * 1.3), 1.), ay = 1. - min(abs(p.x) / (w.x * 1.3), 1.);
 float t = max(tick(p, w, uS, uS * .22) * (1. - uF), max(tick(p, w, uS * 10., uS * mix(.5, 2.2, uF)), tick(p, w, uS * 100., uS * mix(.5, 5., uF))));
 float k = clamp(max(max(ax, ay), t), 0., 1.); vec3 c = mix(uG, uA, k); a = max(a * fade, k * far) * uUnder; if (uHole > 0.) a *= smoothstep(uHole * .98, uHole * 1.25, max(abs(p.x), abs(p.y))); if (a < .004) discard; gl_FragColor = vec4(c, a);
#include <colorspace_fragment>
}`;

const lineTo = new Vector3();
export class Viewport {
  constructor(host) {
    this.host = host;
    this.canvas = h('canvas.gl', { tabindex: 0, 'aria-label': 'Model view' });
    this.labels = h('div.labels');
    host.append(this.canvas, this.labels);
    const r = (this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      stencil: true,
      alpha: true,
      powerPreference: 'high-performance',
    }));
    r.localClippingEnabled = true;
    r.autoClear = false;
    r.info.autoReset = true;
    r.sortObjects = true;
    this.scene = new THREE.Scene();
    this.rig = new Rig();
    this.ray = new THREE.Raycaster();
    this.ray.firstHitOnly = true;
    this.hooks = [];
    this.ticks = new Set();
    this.labelSet = new Set();
    this.raf = 0;
    this.last = 0;
    this.theme = 'dark';
    this.key = new THREE.DirectionalLight('#ffffff', 1.95);
    this.fill = new THREE.DirectionalLight('#dfe8f2', 0.5);
    this.hemi = new THREE.HemisphereLight('#ffffff', '#80858a', 0.82);
    this.scene.add(this.key, this.key.target, this.fill, this.fill.target, this.hemi);
    this.makeEnv();
    this.makeGrid();
    this.setTheme('dark');
    this.world = new THREE.Group();
    this.over = new THREE.Group();
    this.scene.add(this.world, this.over);
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.lost = false;
      this.invalidate();
    });
  }
  makeEnv() {
    // three soft panels, enough for metal to read as metal
    const s = new THREE.Scene();
    s.background = new Color('#5d6063');
    const panel = (x, y, z, w, hh, c, i) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, hh),
        new THREE.MeshBasicMaterial({ color: new Color(c).multiplyScalar(i), side: THREE.DoubleSide }),
      );
      m.position.set(x, y, z);
      m.lookAt(0, 0, 0);
      s.add(m);
    };
    panel(0, 0, 9, 12, 12, '#ffffff', 2.4);
    panel(-9, -4, 3, 7, 9, '#fff6ea', 2.2);
    panel(8, -7, 2, 5, 8, '#e6eefc', 1.1);
    panel(0, 0, -9, 14, 14, '#35383b', 1);
    const g = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = g.fromScene(s, 0.05).texture;
    this.scene.environmentIntensity = 0.22;
    g.dispose();
  }
  makeGrid() {
    this.gridMat = new THREE.ShaderMaterial({
      vertexShader: GRID_V,
      fragmentShader: GRID_F,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uS: { value: 1 },
        uF: { value: 0 },
        uR: { value: 1000 },
        uC: { value: new Vector3() },
        uG: { value: new Color('#8b9499') },
        uA: { value: new Color(INK.axis) },
        uMin: { value: 0.08 },
        uMaj: { value: 0.18 },
        uUnder: { value: 1 },
        uHole: { value: 0 },
      },
    });
    this.grid = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.gridMat);
    this.grid.frustumCulled = false;
    this.grid.renderOrder = -5;
    this.scene.add(this.grid);
    this.gridOn = true;
  }
  setTheme(n) {
    this.theme = n;
    const t = THEMES[n],
      u = this.gridMat.uniforms;
    u.uG.value.set(t.grid);
    u.uMin.value = t.minor;
    u.uMaj.value = t.major;
    this.host.style.background = t.bg;
    this.host.dataset.theme = n;
    this.invalidate();
  }
  resize() {
    const w = this.host.clientWidth,
      hh = this.host.clientHeight;
    if (!w || !hh) return;
    this.w = w;
    this.h = hh;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    this.renderer.setSize(w, hh, false);
    this.rig.aspect = w / hh;
    fat.forEach((m) => m.resolution.set(w, hh));
    this.rig.apply();
    this.invalidate();
    this.onresize?.();
  }
  invalidate() {
    if (!this.raf && !this.hold) this.raf = requestAnimationFrame((t) => this.loop(t));
  }
  loop(t) {
    this.raf = 0;
    const dt = Math.min(0.05, this.last ? (t - this.last) / 1000 : 0.016);
    let more = this.rig.step(dt);
    for (const f of [...this.ticks])
      if (f(dt, t) === false) this.ticks.delete(f);
      else more = true;
    this.render();
    if (more) {
      this.last = t;
      this.invalidate();
    } else this.last = 0;
  }
  animate(f) {
    this.ticks.add(f);
    this.invalidate();
    return () => this.ticks.delete(f);
  }
  // run e from 0 to 1, honours reduced motion
  tween(ms, f, done) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) ms = 1;
    let s = 0;
    return this.animate((dt) => {
      s = Math.min(1, s + (dt * 1000) / ms);
      f(s < 0.5 ? 4 * s ** 3 : 1 - (-2 * s + 2) ** 3 / 2, s);
      if (s >= 1) {
        done?.();
        return false;
      }
      return true;
    });
  }
  frame(cam = this.rig.camera) {
    const c = this.rig.cur,
      q = cam.quaternion,
      R = new Vector3(1, 0, 0).applyQuaternion(q),
      U = new Vector3(0, 1, 0).applyQuaternion(q),
      B = new Vector3(0, 0, 1).applyQuaternion(q);
    this.key.target.position.copy(c.t);
    this.key.position
      .copy(c.t)
      .addScaledVector(R, -0.72)
      .addScaledVector(U, 0.72)
      .addScaledVector(B, 0.78)
      .add(lineTo.set(0, 0, 0.35));
    this.fill.target.position.copy(c.t);
    this.fill.position.copy(c.t).addScaledVector(R, 0.9).addScaledVector(U, -0.05).addScaledVector(B, 0.6);
    const u = this.gridMat.uniforms,
      span = c.d * 0.0104,
      lg = Math.log10(span),
      f = Math.floor(lg);
    u.uS.value = 10 ** f;
    u.uF.value = Math.min(1, Math.max(0, (lg - f - 0.25) / 0.75));
    u.uR.value = c.d * 2.6 + this.rig.radius * 1.4;
    u.uC.value.set(c.t.x, c.t.y, 0);
    this.grid.scale.setScalar(u.uR.value);
    this.grid.position.set(c.t.x, c.t.y, this.gridZ || 0);
    u.uUnder.value = cam.position.z < (this.gridZ || 0) ? 0.45 : 1;
    this.grid.visible = this.gridOn && !this.noGrid;
    for (const g of this.hooks) g(cam);
  }
  render() {
    if (this.lost || !this.w) return;
    const cam = this.rig.camera;
    this.frame(cam);
    this.renderer.setClearColor(THEMES[this.theme].bg, 1);
    this.renderer.clear(true, true, true);
    this.renderer.render(this.scene, cam);
    this.placeLabels(cam);
    this.onrender?.(cam);
  }
  ndc(x, y) {
    const r = this.canvas.getBoundingClientRect();
    return new Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2);
  }
  setRay(x, y) {
    const cam = this.rig.camera;
    cam.updateMatrixWorld();
    this.ray.setFromCamera(this.ndc(x, y), cam);
    this.ray.near = 0;
    this.ray.far = Infinity;
    const pl = this.clip;
    if (pl) {
      const o = this.ray.ray,
        d0 = pl.distanceToPoint(o.origin),
        k = pl.normal.dot(o.direction);
      if (Math.abs(k) > 1e-9) {
        const t = -d0 / k;
        if (d0 < 0) {
          if (t > 0) this.ray.near = t;
          else this.ray.far = -1;
        } else if (t > 0) this.ray.far = t;
      } else if (d0 < 0) this.ray.far = -1;
    }
    return this.ray;
  }
  pick(x, y, meshes) {
    const r = this.setRay(x, y);
    if (r.far < 0) return null;
    let best = null;
    const box = new THREE.Box3(),
      at = new Vector3();
    for (const m of meshes) {
      const s = m.userData.part;
      if (s && s.wbox) {
        box.copy(s.wbox);
        if (!r.ray.intersectBox(box, at) && !box.containsPoint(r.ray.origin)) continue;
        if (best && at.distanceTo(r.ray.origin) > best.distance + 1e-6 && !box.containsPoint(r.ray.origin)) continue;
      }
      const hit = r.intersectObject(m, false);
      if (hit[0] && (!best || hit[0].distance < best.distance)) best = hit[0];
    }
    return best;
  }
  groundPoint(x, y, z = 0) {
    const r = this.setRay(x, y).ray,
      t = (z - r.origin.z) / r.direction.z;
    return t > 0 && t < this.rig.goal.d * 8 ? r.at(t, new Vector3()) : null;
  }
  project(p, cam = this.rig.camera) {
    const v = lineTo.copy(p).project(cam);
    return { x: ((v.x + 1) / 2) * this.w, y: ((1 - v.y) / 2) * this.h, z: v.z };
  }
  // ---- labels that keep clear of one another ----
  label(pos, el, o = {}) {
    const l = { pos: typeof pos === 'function' || pos.isVector3 ? pos : new Vector3(...pos), el, ...o };
    el.classList.add('lab');
    this.labels.append(el);
    this.labelSet.add(l);
    this.invalidate();
    return l;
  }
  unlabel(l) {
    if (l) {
      this.labelSet.delete(l);
      l.el.remove();
    }
  }
  placeLabels(cam) {
    const done = [],
      dir = new Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    void dir;
    for (const l of this.labelSet) {
      const p = this.project(typeof l.pos === 'function' ? l.pos() : l.pos, cam),
        off = p.z > 1 || p.z < -1 || l.hidden;
      l.el.style.display = off ? 'none' : '';
      if (off) continue;
      const w = l.w || (l.w = l.el.offsetWidth),
        hh = l.h || (l.h = l.el.offsetHeight);
      let x = p.x - w * (l.ax ?? 0.5) + (l.dx || 0),
        y = p.y - hh * (l.ay ?? 0.5) + (l.dy || 0);
      if (l.fixed) {
        l.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
        continue;
      }
      for (let k = 0; k < 14; k++) {
        const c = done.find((d) => x < d[2] + 3 && x + w > d[0] - 3 && y < d[3] + 3 && y + hh > d[1] - 3);
        if (!c) break;
        const up = y + hh / 2 < (c[1] + c[3]) / 2;
        y = up ? c[1] - hh - 4 : c[3] + 4;
        if (k > 7) x = c[2] + 4;
      }
      done.push([x, y, x + w, y + hh]);
      l.el.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
    }
  }
  goView(name, box, ms) {
    const [th, ph] = VIEWS[name];
    this.fit(box, th, ph, ms);
  }
  fit(box, th = this.rig.goal.th, ph = this.rig.goal.ph, ms = 520, m) {
    if (!box || box.isEmpty()) return;
    this.rig.center.copy(box.getCenter(new Vector3()));
    this.rig.radius = Math.max(0.5, box.getSize(new Vector3()).length() / 2);
    this.rig.flyTo({ ...this.rig.frame(box, th, ph, m), th, ph }, ms);
    this.invalidate();
  }
  snap(w, h2, box, th, ph, bg, margin) {
    // a small picture from another angle, the view itself stays as it is
    const r = this.rig,
      R = this.renderer,
      k = {
        cur: { ...r.cur, t: r.cur.t.clone() },
        goal: { ...r.goal, t: r.goal.t.clone() },
        fly: r.fly,
        c: r.center.clone(),
        rad: r.radius,
        sh: r.shiftX,
        room: r.room,
        as: r.aspect,
        ng: this.noGrid,
        o: r.ortho,
      },
      W = w * 2,
      H = h2 * 2,
      T = new THREE.WebGLRenderTarget(W, H, { samples: 4, stencilBuffer: true, colorSpace: THREE.SRGBColorSpace }),
      px = new Uint8Array(W * H * 4),
      out = document.createElement('canvas');
    out.width = W;
    out.height = H;
    try {
      r.aspect = w / h2;
      r.room = 1;
      r.shiftX = 0;
      r.ortho = false;
      r.fly = null;
      box.getCenter(r.center);
      r.radius = Math.max(0.5, box.getSize(new Vector3()).length() / 2);
      const f = r.frame(box, th, ph, margin);
      r.goal.t.copy(f.t);
      Object.assign(r.goal, { th, ph, d: f.d });
      r.snap();
      r.apply();
      this.noGrid = true;
      fat.forEach((m) => m.resolution.set(w, h2));
      this.frame(r.camera);
      R.setRenderTarget(T);
      R.setClearColor(bg, 1);
      R.clear(true, true, true);
      R.render(this.scene, r.camera);
      R.readRenderTargetPixels(T, 0, 0, W, H, px);
    } finally {
      R.setRenderTarget(null);
      T.dispose();
      Object.assign(r, { fly: k.fly, radius: k.rad, shiftX: k.sh, room: k.room, aspect: k.as, ortho: k.o });
      r.center.copy(k.c);
      for (const n of ['cur', 'goal']) {
        r[n].t.copy(k[n].t);
        Object.assign(r[n], { th: k[n].th, ph: k[n].ph, d: k[n].d });
      }
      this.noGrid = k.ng;
      r.apply();
      fat.forEach((m) => m.resolution.set(this.w, this.h));
      this.invalidate();
    }
    const im = out.getContext('2d').createImageData(W, H);
    for (let y = 0; y < H; y++) im.data.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
    out.getContext('2d').putImageData(im, 0, 0);
    return out;
  }
  shot(scale = 2, o = {}) {
    // picture of the current view
    const r = this.renderer,
      pr = r.getPixelRatio(),
      cam = this.rig.camera,
      keep = this.gridOn;
    this.frame(cam);
    if (o.clear) this.grid.visible = false;
    r.setPixelRatio(scale * 1);
    r.setSize(this.w, this.h, false);
    if (o.clear) {
      r.setClearColor(0, 0);
    } else r.setClearColor(THEMES[this.theme].bg, 1);
    r.clear(true, true, true);
    r.render(this.scene, cam);
    const c = document.createElement('canvas');
    c.width = this.canvas.width;
    c.height = this.canvas.height;
    c.getContext('2d').drawImage(this.canvas, 0, 0);
    r.setPixelRatio(pr);
    r.setSize(this.w, this.h, false);
    this.gridOn = keep;
    this.render();
    return c;
  }
}

// ---- thick lines ----
const fat = new Set();
export function fatLines(seg, color, width = 2.4, o = {}) {
  const g = new LineSegmentsGeometry();
  g.setPositions(seg instanceof Float32Array ? seg : new Float32Array(seg));
  const m = new LineMaterial({
    color,
    linewidth: width,
    worldUnits: false,
    transparent: true,
    opacity: o.opacity ?? 1,
    depthTest: o.depth ?? true,
    depthWrite: false,
    dashed: !!o.dash,
    dashSize: o.dash || 1,
    gapSize: o.gap || o.dash || 1,
  });
  if (o.offset) {
    m.polygonOffset = true;
    m.polygonOffsetFactor = -2;
    m.polygonOffsetUnits = -4;
  }
  if (o.clip) m.clippingPlanes = o.clip;
  const host = document.querySelector('.stage');
  m.resolution.set(host?.clientWidth || 800, host?.clientHeight || 600);
  fat.add(m);
  const l = new LineSegments2(g, m);
  if (o.dash) l.computeLineDistances();
  l.renderOrder = o.order ?? 50;
  l.raycast = () => {};
  l.frustumCulled = false;
  l.free = () => {
    fat.delete(m);
    g.dispose();
    m.dispose();
    l.removeFromParent();
  };
  return l;
}

// ---- quick picking on big meshes ----
const baseRay = THREE.Mesh.prototype.raycast;
THREE.Mesh.prototype.raycast = function (r, out) {
  const g = this.geometry;
  if (g.userData.geo && !g.boundsTree) g.boundsTree = new MeshBVH(g, { indirect: true });
  return g.boundsTree ? acceleratedRaycast.call(this, r, out) : baseRay.call(this, r, out);
};
