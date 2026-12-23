// Cutting through a model, with the cut faces filled in
import * as THREE from 'three';
import { fatLines, INK } from './view.js';
import { h, icon, len } from './dom.js';
const { Vector3, Plane, Color, Matrix4 } = THREE;
const LOW = 0x3f;

// A cut through the model: solid, hatched faces and a crisp outline
export class Section {
  constructor(app) {
    this.app = app;
    this.on = false;
    this.axis = 1;
    this.flip = false;
    this.t = 0.5;
    this.normal = new Vector3(0, 1, 0);
    this.plane = new Plane();
    this.group = new THREE.Group();
    app.vp.over.add(this.group);
    this.caps = [];
    this.handle = null;
    this.outline = null;
    this.hatch = true;
    const st = (side, op) => {
      const m = new THREE.MeshBasicMaterial({ side, colorWrite: false, depthWrite: false, depthTest: false });
      m.stencilWrite = true;
      m.stencilFunc = THREE.AlwaysStencilFunc;
      m.stencilFuncMask = LOW;
      m.stencilWriteMask = LOW;
      m.stencilFail = m.stencilZFail = m.stencilZPass = op;
      m.clippingPlanes = [this.plane];
      return m;
    };
    this.mBack = st(THREE.BackSide, THREE.IncrementWrapStencilOp);
    this.mFront = st(THREE.FrontSide, THREE.DecrementWrapStencilOp);
    this.quad = new THREE.PlaneGeometry(1, 1);
    app.vp.hooks.push(() => this.on && this.scaleHatch());
  }
  toggle(v = !this.on) {
    this.on = v;
    this.sync();
  }
  dirs() {
    return this.custom ? this.custom.n : new Vector3().setComponent(this.axis, 1);
  }
  span() {
    const b = this.app.model.bounds(),
      n = this.dirs(),
      c = [b.min, b.max];
    let lo = Infinity,
      hi = -Infinity;
    for (let i = 0; i < 8; i++) {
      const d = n.x * c[i & 1].x + n.y * c[(i >> 1) & 1].y + n.z * c[(i >> 2) & 1].z;
      lo = Math.min(lo, d);
      hi = Math.max(hi, d);
    }
    const e = (hi - lo) * 0.0004;
    return [lo + e, hi - e];
  }
  get offset() {
    const [a, b] = this.span();
    return a + (b - a) * this.t;
  }
  set offset(v) {
    const [a, b] = this.span();
    this.t = Math.min(1, Math.max(0, (v - a) / (b - a || 1)));
  }
  native() {
    const n = this.dirs();
    return this.offset - n.dot(this.app.model.root.position);
  } // position in the file's own coordinates
  sync(quick) {
    const M = this.app.model,
      vp = this.app.vp;
    if (!M) return;
    if (!this.on) {
      vp.clip = null;
      M.setCut(null);
      this.wipe();
      this.drawHandle(false);
      vp.invalidate();
      return;
    }
    const n = this.dirs().clone(),
      o = this.offset;
    this.plane.normal.copy(n).multiplyScalar(this.flip ? 1 : -1);
    this.plane.constant = this.flip ? -o : o;
    vp.clip = this.plane;
    M.setCut(this.plane);
    this.capsFor();
    this.lines(quick);
    this.drawHandle(true);
    vp.invalidate();
    this.onchange?.();
  }
  wipe() {
    for (const c of this.caps) {
      c.b.removeFromParent();
      c.f.removeFromParent();
      c.q.removeFromParent();
      c.q.material.dispose();
    }
    this.caps = [];
    this.outline?.free();
    this.outline = null;
  }
  hits() {
    const p = this.plane;
    return this.app.model.visible().filter((q) => q.wbox.intersectsPlane(p));
  }
  capsFor() {
    const M = this.app.model,
      list = this.hits().filter((p) => p.geo.closed && !p.ghost),
      have = new Map(this.caps.map((c) => [c.p, c])),
      keep = [],
      n = this.plane.normal,
      see = M.style === 'xray' || M.style === 'mesh';
    const w = Math.abs(n.z) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 0, 1),
      u = new Vector3().crossVectors(w, n).normalize(),
      v = new Vector3().crossVectors(n, u),
      R = new Matrix4().makeBasis(u, v, n);
    this.u = u;
    this.v = v;
    list.slice(0, 900).forEach((p, i) => {
      let c = have.get(p);
      if (c && c.geo !== p.geo) {
        this.drop(c);
        c = null;
      }
      if (!c) {
        const b = new THREE.Mesh(p.mesh.geometry, this.mBack),
          f = new THREE.Mesh(p.mesh.geometry, this.mFront);
        b.raycast = f.raycast = () => {};
        b.frustumCulled = f.frustumCulled = false;
        p.group.add(b, f);
        const q = new THREE.Mesh(this.quad, this.capMat(p));
        q.raycast = () => {};
        q.frustumCulled = false;
        q.matrixAutoUpdate = false;
        this.group.add(q);
        c = { p, geo: p.geo, b, f, q };
      }
      have.delete(p);
      keep.push(c);
      c.b.renderOrder = c.f.renderOrder = 100 + 2 * i;
      c.q.renderOrder = 101 + 2 * i;
      const col = p.sel ? new Color(INK.pick) : p.tint || (p.geo.col ? mean(p.geo) : p.color);
      c.q.material.color.copy(col);
      c.q.visible = !see;
      const bx = p.wbox,
        ctr = this.plane.projectPoint(bx.getCenter(new Vector3()), new Vector3()),
        r = bx.getSize(new Vector3()).length() * 1.02;
      c.q.matrix
        .copy(R)
        .setPosition(ctr)
        .scale(new Vector3(r, r, 1));
      c.q.matrixWorldNeedsUpdate = true;
      const U = c.q.material.userData.u;
      U.uA.value.copy(i % 2 ? u.clone().add(v) : u.clone().sub(v)).normalize();
      U.uK.value = [1, 1.35, 0.8][i % 3];
      U.uOn.value = this.hatch ? 1 : 0;
    });
    for (const c of have.values()) this.drop(c);
    this.caps = keep;
  }
  drop(c) {
    c.b.removeFromParent();
    c.f.removeFromParent();
    c.q.removeFromParent();
    c.q.material.dispose();
  }
  capMat() {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide }),
      u = { uA: { value: new Vector3(1, 0, 0) }, uS: { value: 1 }, uK: { value: 1 }, uOn: { value: 1 } };
    m.userData.u = u;
    m.stencilWrite = true;
    m.stencilRef = 0;
    m.stencilFuncMask = LOW;
    m.stencilWriteMask = LOW;
    m.stencilFunc = THREE.NotEqualStencilFunc;
    m.stencilFail = m.stencilZFail = m.stencilZPass = THREE.ReplaceStencilOp;
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, u);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vHW;')
        .replace(
          '#include <project_vertex>',
          '#include <project_vertex>\nvHW = (modelMatrix * vec4(transformed, 1.)).xyz;',
        );
      s.fragmentShader = s.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying vec3 vHW; uniform vec3 uA; uniform float uS, uK, uOn;',
        )
        .replace(
          '#include <color_fragment>',
          '#include <color_fragment>\nfloat hq = dot(vHW, uA) / (uS * uK), hw = fwidth(hq), hl = 1. - smoothstep(0., hw * 1.3, abs(fract(hq) - .5) - .035); float lm = dot(diffuseColor.rgb, vec3(.3,.6,.1)); diffuseColor.rgb = mix(diffuseColor.rgb, lm > .09 ? diffuseColor.rgb * .42 : diffuseColor.rgb + .16, hl * uOn);',
        );
    };
    return m;
  }
  scaleHatch() {
    const vp = this.app.vp,
      s = vp.rig.perPixel(vp.h, vp.rig.cur.d) * 9,
      k = 2 ** Math.round(Math.log2(s));
    for (const c of this.caps) c.q.material.userData.u.uS.value = k;
  }
  lines(quick) {
    clearTimeout(this.later);
    if (quick && this.cost > 26) {
      this.outline?.free();
      this.outline = null;
      this.later = setTimeout(() => {
        this.lines();
        this.app.vp.invalidate();
      }, 110);
      return;
    }
    const t0 = performance.now(),
      out = this.segments();
    this.cost = performance.now() - t0;
    this.outline?.free();
    this.outline = null;
    if (!out.length) return;
    this.outline = fatLines(out, INK.axis, 1.7, { order: 2400 });
    this.outline.material.polygonOffset = true;
    this.outline.material.polygonOffsetFactor = -2;
    this.outline.material.polygonOffsetUnits = -6;
    this.group.add(this.outline);
  }
  segments(list = this.hits()) {
    // where the plane meets every triangle, world space
    const out = [],
      inv = new Matrix4(),
      pl = new Plane(),
      P = [new Vector3(), new Vector3()];
    for (const p of list) {
      const g = p.mesh.geometry;
      if (!g.boundsTree) p.mesh.raycast(new THREE.Raycaster(new Vector3(1e9, 1e9, 1e9), new Vector3(1, 0, 0)), []);
      const M = p.group.matrixWorld;
      pl.copy(this.plane).applyMatrix4(inv.copy(M).invert());
      g.boundsTree?.shapecast({
        intersectsBounds: (b) => b.intersectsPlane(pl),
        intersectsTriangle: (t) => {
          const d = [pl.distanceToPoint(t.a), pl.distanceToPoint(t.b), pl.distanceToPoint(t.c)],
            v = [t.a, t.b, t.c];
          let k = 0;
          for (let i = 0; i < 3 && k < 2; i++) {
            const j = (i + 1) % 3;
            if (d[i] >= 0 !== d[j] >= 0) P[k++].lerpVectors(v[i], v[j], d[i] / (d[i] - d[j]));
          }
          if (k === 2) {
            const a = P[0].applyMatrix4(M),
              b = P[1].applyMatrix4(M);
            out.push(a.x, a.y, a.z, b.x, b.y, b.z);
          }
          return false;
        },
      });
    }
    return out;
  }
  drawHandle(show) {
    const vp = this.app.vp;
    if (!show) {
      if (this.handle) {
        vp.unlabel(this.handle);
        this.handle = null;
      }
      return;
    }
    const n = this.dirs(),
      b = this.app.model.bounds(),
      c = b.getCenter(new Vector3());
    c.addScaledVector(n, this.offset - n.dot(c));
    const side = Math.abs(n.z) > 0.7 ? new Vector3(1, 0, 0) : new Vector3(0, 0, 1);
    const s = b.getSize(new Vector3());
    c.addScaledVector(side, side.dot(s) / 2 + this.app.model.diag * 0.02);
    if (!this.handle) {
      const el = h(
        'button.cuth',
        {
          type: 'button',
          'aria-label': 'Move the cut',
          title: 'Drag to move the cut',
          onkeydown: (e) => {
            const k = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
            if (k) {
              this.t = Math.min(1, Math.max(0, this.t + k * (e.shiftKey ? 0.05 : 0.01)));
              this.sync();
              e.preventDefault();
              e.stopPropagation();
            }
          },
        },
        icon('section', 18),
        h('b'),
      );
      el.addEventListener('pointerdown', (e) => this.drag(e));
      this.handle = vp.label(c, el, { ay: 1 });
    }
    this.handle.pos.copy(c);
    this.handle.el.lastChild.textContent = len(this.native());
    this.handle.w = 0;
  }
  drag(e) {
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget,
      vp = this.app.vp,
      n = this.dirs(),
      p0 = this.handle.pos.clone(),
      a = vp.project(p0),
      b0 = vp.project(p0.clone().addScaledVector(n, this.app.model.diag * 0.05)),
      dx = b0.x - a.x,
      dy = b0.y - a.y,
      L = Math.hypot(dx, dy) || 1,
      per = (this.app.model.diag * 0.05) / Math.max(L, 2),
      o0 = this.offset;
    el.setPointerCapture(e.pointerId);
    const mv = (q) => {
        const d = ((q.clientX - e.clientX) * dx + (q.clientY - e.clientY) * dy) / L;
        this.offset = o0 + d * per;
        this.sync(true);
      },
      up = () => {
        el.removeEventListener('pointermove', mv);
        this.sync();
      };
    el.addEventListener('pointermove', mv);
    el.addEventListener('pointerup', up, { once: true });
    el.addEventListener('pointercancel', up, { once: true });
  }
  dxf() {
    // outline of the cut as a drawing
    const s = this.segments(),
      u = this.u,
      v = this.v,
      o = [
        '0',
        'SECTION',
        '2',
        'HEADER',
        '9',
        '$INSUNITS',
        '70',
        '4',
        '9',
        '$MEASUREMENT',
        '70',
        '1',
        '0',
        'ENDSEC',
        '0',
        'SECTION',
        '2',
        'ENTITIES',
      ],
      f = (x) => x.toFixed(5),
      p = new Vector3();
    const at = (i) => {
      p.set(s[i], s[i + 1], s[i + 2]).sub(this.app.model.root.position);
      return [p.dot(u), p.dot(v)];
    };
    for (let i = 0; i < s.length; i += 6) {
      const a = at(i),
        b = at(i + 3);
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6) continue;
      o.push('0', 'LINE', '8', 'CUT', '10', f(a[0]), '20', f(a[1]), '11', f(b[0]), '21', f(b[1]));
    }
    o.push('0', 'ENDSEC', '0', 'EOF');
    return o.join('\n') + '\n';
  }
}
const mean = (g) => {
  if (g._mean) return g._mean;
  let r = 0,
    a = 0,
    b = 0,
    n = 0;
  const s = Math.max(3, Math.floor(g.col.length / 3 / 400) * 3);
  for (let i = 0; i < g.col.length; i += s) {
    r += g.col[i];
    a += g.col[i + 1];
    b += g.col[i + 2];
    n++;
  }
  return (g._mean = new Color(r / n / 255, a / n / 255, b / n / 255).convertSRGBToLinear());
};
