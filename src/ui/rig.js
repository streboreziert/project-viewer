// The camera: turning, sliding, zooming to the pointer, and flying to a view
import * as THREE from 'three';
const { Vector3, Quaternion, Matrix4 } = THREE;
const HALF = (30 * Math.PI) / 360,
  TAN = Math.tan(HALF);
export const VIEWS = {
  iso: [-0.92, 1.06],
  front: [-Math.PI / 2, Math.PI / 2],
  back: [Math.PI / 2, Math.PI / 2],
  right: [0, Math.PI / 2],
  left: [Math.PI, Math.PI / 2],
  top: [-Math.PI / 2, 0],
  bottom: [-Math.PI / 2, Math.PI],
};

// Orbit, pan and zoom around whatever is under the pointer. Z is up.
export class Rig {
  constructor() {
    this.persp = new THREE.PerspectiveCamera(30, 1, 0.1, 1e5);
    this.orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1e5);
    this.ortho = false;
    this.cur = { t: new Vector3(), th: VIEWS.iso[0], ph: VIEWS.iso[1], d: 400 };
    this.goal = { t: new Vector3(), th: VIEWS.iso[0], ph: VIEWS.iso[1], d: 400 };
    this.fly = null;
    this.radius = 200;
    this.center = new Vector3();
    this.aspect = 1;
    this.shiftX = 0;
  }
  get camera() {
    return this.ortho ? this.orthoCam : this.persp;
  }
  basis(s, q = new Quaternion()) {
    const st = Math.sin(s.th),
      ct = Math.cos(s.th),
      sp = Math.sin(s.ph),
      cp = Math.cos(s.ph);
    const back = new Vector3(sp * ct, sp * st, cp),
      right = new Vector3(-st, ct, 0),
      up = new Vector3().crossVectors(back, right);
    return q.setFromRotationMatrix(new Matrix4().makeBasis(right, up, back));
  }
  rotate(dx, dy, pivot) {
    this.fly = null;
    const g = this.goal,
      q0 = this.basis(g);
    g.th -= dx * 0.0055;
    g.ph = Math.min(Math.PI, Math.max(0, g.ph - dy * 0.0055));
    if (pivot) {
      const q = this.basis(g).multiply(q0.invert());
      g.t.sub(pivot).applyQuaternion(q).add(pivot);
    }
  }
  perPixel(h, depth = this.goal.d) {
    return (2 * (this.ortho ? this.goal.d : depth) * TAN) / h;
  }
  pan(dx, dy, h, depth) {
    this.fly = null;
    const g = this.goal,
      q = this.basis(g),
      k = this.perPixel(h, depth);
    g.t
      .addScaledVector(new Vector3(1, 0, 0).applyQuaternion(q), -dx * k)
      .addScaledVector(new Vector3(0, 1, 0).applyQuaternion(q), dy * k);
  }
  zoom(f, at) {
    this.fly = null;
    const g = this.goal,
      d = Math.min(Math.max(g.d * f, this.radius * 0.004, 0.02), this.radius * 60),
      k = d / g.d;
    if (at) g.t.sub(at).multiplyScalar(k).add(at);
    g.d = d;
  }
  flyTo(o, ms = 520) {
    const g = this.goal;
    g.t.copy(o.t || g.t);
    if (o.th != null) {
      let a = (o.th - this.cur.th) % (2 * Math.PI);
      if (a > Math.PI) a -= 2 * Math.PI;
      if (a < -Math.PI) a += 2 * Math.PI;
      g.th = this.cur.th + a;
    }
    if (o.ph != null) g.ph = o.ph;
    if (o.d != null) g.d = o.d;
    if (!ms) {
      this.snap();
      return;
    }
    this.fly = { a: { t: this.cur.t.clone(), th: this.cur.th, ph: this.cur.ph, d: this.cur.d }, s: 0, ms };
  }
  snap() {
    const { cur: c, goal: g } = this;
    c.t.copy(g.t);
    c.th = g.th;
    c.ph = g.ph;
    c.d = g.d;
    this.fly = null;
  }
  // the closest view that shows every part, centred on what is really there
  frame(box, th, ph, margin = 1.27) {
    const B = this.basis({ th, ph }),
      q = B.clone().invert(),
      C = box.getCenter(new Vector3()),
      L = box.pts?.length && box.pts.length < 2500 ? box.pts : [box],
      P = new Float64Array(L.length * 24),
      v = new Vector3(),
      a = TAN * this.aspect * (this.room || 1);
    let n = 0,
      cx = 0,
      cy = 0,
      d = 1e-3;
    for (const b of L)
      for (let i = 0; i < 8; i++) {
        v.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z)
          .sub(C)
          .applyQuaternion(q);
        P[n++] = v.x;
        P[n++] = v.y;
        P[n++] = this.ortho ? 0 : v.z;
      }
    for (let k = 0; k < 6; k++) {
      d = 1e-3;
      for (let i = 0; i < n; i += 3)
        d = Math.max(d, Math.abs(P[i] - cx) / a + P[i + 2], Math.abs(P[i + 1] - cy) / TAN + P[i + 2]);
      let x0 = Infinity,
        x1 = -Infinity,
        y0 = Infinity,
        y1 = -Infinity;
      for (let i = 0; i < n; i += 3) {
        const w = d - P[i + 2] || 1e-6,
          X = (P[i] - cx) / w,
          Y = (P[i + 1] - cy) / w;
        x0 = Math.min(x0, X);
        x1 = Math.max(x1, X);
        y0 = Math.min(y0, Y);
        y1 = Math.max(y1, Y);
      }
      cx += ((x0 + x1) / 2) * d;
      cy += ((y0 + y1) / 2) * d;
    }
    return {
      t: C.add(new Vector3(1, 0, 0).applyQuaternion(B).multiplyScalar(cx)).add(
        new Vector3(0, 1, 0).applyQuaternion(B).multiplyScalar(cy),
      ),
      d: d * margin,
    };
  }
  step(dt) {
    const { cur: c, goal: g } = this;
    let more = false;
    if (this.fly) {
      const f = this.fly;
      f.s = Math.min(1, f.s + (dt * 1000) / f.ms);
      const e = f.s < 0.5 ? 4 * f.s ** 3 : 1 - (-2 * f.s + 2) ** 3 / 2;
      c.t.lerpVectors(f.a.t, g.t, e);
      c.th = f.a.th + (g.th - f.a.th) * e;
      c.ph = f.a.ph + (g.ph - f.a.ph) * e;
      c.d = f.a.d * (g.d / f.a.d) ** e;
      if (f.s >= 1) this.snap();
      else more = true;
    } else {
      const k = 1 - Math.exp(-dt * 26);
      c.t.lerp(g.t, k);
      c.th += (g.th - c.th) * k;
      c.ph += (g.ph - c.ph) * k;
      c.d += (g.d - c.d) * k;
      more =
        c.t.distanceTo(g.t) > c.d * 2e-4 ||
        Math.abs(c.th - g.th) + Math.abs(c.ph - g.ph) > 3e-4 ||
        Math.abs(c.d - g.d) > c.d * 5e-4;
      if (!more) this.snap();
    }
    this.apply();
    return more;
  }
  apply() {
    const c = this.cur,
      q = this.basis(c),
      back = new Vector3(0, 0, 1).applyQuaternion(q);
    for (const cam of [this.persp, this.orthoCam]) {
      const d = cam === this.orthoCam ? Math.max(c.d, this.radius * 6) : c.d;
      cam.quaternion.copy(q);
      cam.position.copy(c.t).addScaledVector(back, d);
      const far = cam.position.distanceTo(this.center) + this.radius * 1.5;
      cam.near = cam === this.orthoCam ? 0.1 : Math.max(c.d / 60, 0.005);
      cam.far = Math.max(far, d * 24);
    }
    this.persp.aspect = this.aspect;
    const hh = c.d * TAN,
      o = this.orthoCam;
    o.top = hh;
    o.bottom = -hh;
    o.left = -hh * this.aspect;
    o.right = hh * this.aspect;
    if (this.shiftX) {
      const f = 1000;
      for (const cam of [this.persp, o])
        cam.setViewOffset(f * this.aspect, f, this.shiftX * f * this.aspect, 0, f * this.aspect, f);
    } else {
      this.persp.clearViewOffset();
      o.clearViewOffset();
    }
    this.persp.updateProjectionMatrix();
    o.updateProjectionMatrix();
    this.persp.updateMatrixWorld();
    o.updateMatrixWorld();
  }
}
