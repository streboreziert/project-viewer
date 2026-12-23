// Try it, Build it and Layers: moving parts by hand, laying them out flat, and lifting the copper off a board
import * as THREE from 'three';
import { fatLines, INK } from './view.js';
import { layFlat, mainAxis } from './analyse.js';
import { flatGeo, LAYER_INK } from './model.js';
import { h, icon, len } from './dom.js';
const { Vector3, Matrix4, Quaternion, Color, Box3 } = THREE;

// ---- Try it: take hold of a part and slide or turn it on its own axis ----
export class TryIt {
  constructor(app) {
    this.app = app;
    this.g = new THREE.Group();
    app.vp.over.add(this.g);
  }
  axisOf(p) {
    const a = mainAxis(p.geo),
      M = p.group.matrixWorld;
    return { dir: new Vector3(...a.dir).transformDirection(M), o: new Vector3(...a.o).applyMatrix4(M), round: a.round };
  }
  show(p) {
    if (this.cur === p) return;
    this.wipe();
    this.cur = p;
    if (!p || p.d.board) return;
    const a = this.axisOf(p),
      s = p.wbox.getSize(new Vector3()),
      L = Math.abs(a.dir.x) * s.x + Math.abs(a.dir.y) * s.y + Math.abs(a.dir.z) * s.z,
      R = Math.max(1e-3, Math.sqrt(Math.max(0, s.lengthSq() - L * L)) * 0.42),
      e = L * 0.5 + p.size * 0.35,
      seg = [];
    const A = a.o.clone().addScaledVector(a.dir, -e),
      B = a.o.clone().addScaledVector(a.dir, e);
    seg.push(...A.toArray(), ...B.toArray());
    const h2 = Math.abs(a.dir.z) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 0, 1),
      u = new Vector3().crossVectors(a.dir, h2).normalize(),
      v = new Vector3().crossVectors(a.dir, u),
      c = B.clone().addScaledVector(a.dir, -p.size * 0.12),
      r = Math.max(R * 0.55, p.size * 0.12);
    const pt = (t) =>
        c
          .clone()
          .addScaledVector(u, Math.cos(t) * r)
          .addScaledVector(v, Math.sin(t) * r),
      n = 44,
      sweep = 5.2;
    for (let i = 0; i < n; i++) seg.push(...pt((i / n) * sweep).toArray(), ...pt(((i + 1) / n) * sweep).toArray());
    const tip = pt(sweep),
      tan = pt(sweep + 0.02)
        .sub(tip)
        .normalize(),
      out = tip.clone().sub(c).normalize(),
      k = r * 0.24;
    for (const s2 of [1, -1])
      seg.push(
        ...tip.toArray(),
        ...tip
          .clone()
          .addScaledVector(tan, -k)
          .addScaledVector(out, s2 * k * 0.7)
          .toArray(),
      );
    for (const [q, d] of [
      [A, 1],
      [B, -1],
    ])
      for (const s2 of [1, -1])
        seg.push(
          ...q.toArray(),
          ...q
            .clone()
            .addScaledVector(a.dir, d * k)
            .addScaledVector(u, s2 * k * 0.6)
            .toArray(),
        );
    this.art = fatLines(seg, INK.axis, 2.2, { depth: false, order: 2600, opacity: 0.95 });
    this.g.add(this.art);
    this.app.vp.invalidate();
  }
  wipe() {
    this.art?.free();
    this.art = null;
    this.cur = null;
    this.app.vp.invalidate();
  }
  start(e, p) {
    if (p.d.board && this.app.model.parts.length > 1) {
      this.app.toastOnce('board', 'The board stays put. Take hold of a part on it.');
    }
    const vp = this.app.vp,
      a = this.axisOf(p),
      set = p.sel ? this.app.model.parts.filter((q) => q.sel && q.shown) : [p],
      o = vp.project(a.o),
      b = vp.project(a.o.clone().addScaledVector(a.dir, p.size * 0.3)),
      sx = b.x - o.x,
      sy = b.y - o.y,
      L = Math.hypot(sx, sy),
      face = L < ((p.size * 0.3) / vp.rig.perPixel(vp.h, vp.rig.cur.d)) * 0.25;
    this.d = {
      p,
      a,
      set,
      x: e.clientX,
      y: e.clientY,
      s: [sx / (L || 1), sy / (L || 1)],
      per: (p.size * 0.3) / (L || 1),
      o,
      face,
      was: set.map((q) => q.tryM?.clone() || new Matrix4()),
      kind: null,
      v: 0,
    };
    this.show(null);
    this.show(p);
    this.lab = vp.label(() => p.wbox.getCenter(new Vector3()), h('div.mtag', { style: { display: 'none' } }, h('b')), {
      ay: 2,
    });
  }
  move(e) {
    const d = this.d;
    if (!d) return;
    const x = e.clientX - d.x,
      y = e.clientY - d.y;
    if (!d.kind) {
      if (Math.hypot(x, y) < 5) return;
      const al = Math.abs(x * d.s[0] + y * d.s[1]),
        ac = Math.abs(-x * d.s[1] + y * d.s[0]);
      d.kind = d.face ? 'turn' : al >= ac * 0.8 ? 'slide' : 'turn';
      d.a0 = Math.atan2(e.clientY - this.top() - d.o.y, e.clientX - this.left() - d.o.x);
    }
    const M = new Matrix4(),
      T = this.app.model.root.position;
    let txt;
    if (d.kind === 'slide') {
      let v = (x * d.s[0] + y * d.s[1]) * d.per;
      if (e.shiftKey) v = Math.round(v);
      if (Math.abs(v) < d.per * 4) v = 0;
      d.v = v;
      M.makeTranslation(d.a.dir.x * v, d.a.dir.y * v, d.a.dir.z * v);
      txt = len(Math.abs(v));
    } else {
      let w;
      if (d.face) {
        w = -(Math.atan2(e.clientY - this.top() - d.o.y, e.clientX - this.left() - d.o.x) - d.a0);
        const cam = new Vector3(0, 0, 1).applyQuaternion(this.app.vp.rig.camera.quaternion);
        if (cam.dot(d.a.dir) < 0) w = -w;
      } else w = (-x * d.s[1] + y * d.s[0]) * 0.012;
      const st = Math.PI / 12;
      if (e.shiftKey) w = Math.round(w / st) * st;
      d.v = w;
      const o = d.a.o.clone().sub(T);
      M.makeTranslation(o.x, o.y, o.z)
        .multiply(new Matrix4().makeRotationAxis(d.a.dir, w))
        .multiply(new Matrix4().makeTranslation(-o.x, -o.y, -o.z));
      txt = `${Math.abs(Math.round((w * 180) / Math.PI))}°`;
    }
    d.set.forEach((q, i) => {
      q.tryM = M.clone().multiply(d.was[i]);
      q.pose();
    });
    this.app.model.root.updateMatrixWorld(true);
    this.app.moved();
    const lb = this.lab;
    lb.el.style.display = '';
    lb.el.firstChild.textContent = txt;
    lb.w = 0;
    this.app.vp.invalidate();
  }
  left() {
    return this.app.vp.canvas.getBoundingClientRect().left;
  }
  top() {
    return this.app.vp.canvas.getBoundingClientRect().top;
  }
  end() {
    const d = this.d;
    this.d = null;
    this.app.vp.unlabel(this.lab);
    if (d) {
      const p = this.cur;
      this.wipe();
      if (p) this.show(p);
    }
    const did = !!d?.kind;
    if (did) this.app.ui.sync();
    return did;
  }
  any() {
    return this.app.model?.parts.some((p) => p.tryM);
  }
  back() {
    const L = this.app.model.parts
        .filter((p) => p.tryM)
        .map((p) => {
          const a = new Vector3(),
            q = new Quaternion(),
            s = new Vector3();
          p.tryM.decompose(a, q, s);
          return { p, a, q };
        }),
      I = new Quaternion(),
      O = new Vector3(1, 1, 1);
    this.wipe();
    this.app.vp.tween(
      420,
      (e) => {
        for (const l of L)
          l.p.tryM = new Matrix4().compose(l.a.clone().multiplyScalar(1 - e), l.q.clone().slerp(I, e), O);
        for (const l of L) l.p.pose();
        this.app.model.root.updateMatrixWorld(true);
        this.app.moved();
      },
      () => {
        for (const l of L) l.p.tryM = null;
        this.app.model.apply();
        this.app.moved();
        this.app.ui.sync();
      },
    );
  }
}

// ---- Build it ----
export const LAID = [-Math.PI / 2 + 0.34, 0.74];
const BUY =
  /screw|bolt|\bnut\b|nut[_\s-]|washer|standoff|bearing|motor|servo|magnet|spring|battery|\bcell|pcb|board|circuit|connector|switch|relay|\bfan\b|psu|power.?supply|display|\btft|insert|fastener|\bm\d+x\d+/i;
export class Build {
  constructor(app) {
    this.app = app;
    this.way = 'layout';
    this.step = 0;
    this.tags = [];
  }
  rows() {
    // identical parts on one line
    const M = this.app.model;
    if (this._rows && this._for === M && this._n === M.parts.length && this._v === M.version) return this._rows;
    const m = new Map();
    const pcb = M.docs.some((d) => d.board);
    for (const p of M.parts) {
      if (!p.geo) continue;
      const i = p.info,
        k = pcb && i ? `${i.value}|${i.fp}|${i.dnp ? 1 : 0}` : `${M.geomId(p.geo)}|${p.tex ?? ''}`;
      if (!m.has(k)) m.set(k, { key: k, parts: [], p });
      m.get(k).parts.push(p);
    }
    const rows = [...m.values()].map((r) => {
      const p = r.p,
        i = p.info;
      r.qty = r.parts.length;
      r.name = i ? i.value || i.fp || i.ref : common(r.parts.map((q) => q.name));
      r.sub = i ? i.fp : p.kind;
      r.refs = i
        ? r.parts
            .map((q) => q.info.ref)
            .filter(Boolean)
            .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
        : null;
      r.board = p.d.board;
      r.buy = i ? true : !r.board && !/^(stl|3mf|obj|ply)$/.test(p.doc.format) && BUY.test(`${r.name} ${r.sub || ''}`);
      if (r.board) r.buy = true;
      return r;
    });
    rows.sort((a, b) => (b.board ? 1 : 0) - (a.board ? 1 : 0) || (pcb ? b.qty - a.qty : b.p.size - a.p.size));
    rows.forEach((r, i) => {
      r.n = i + 1;
    });
    this._rows = rows;
    this._for = M;
    this._n = M.parts.length;
    this._v = M.version;
    return rows;
  }
  layout() {
    // pack every part flat on one board
    const M = this.app.model,
      rows = this.rows(),
      many = M.parts.length > 700,
      items = rows
        .map((r) => ({ r, n: many ? 1 : r.parts.filter((p) => !p.hidden).length, L: layFlat(r.p.geo) }))
        .filter((i) => i.n);
    if (!items.length) return null;
    items.sort((a, b) => b.L.d - a.L.d || b.L.w - a.L.w);
    const area = items.reduce((a, i) => a + i.n * i.L.w * i.L.d, 0),
      gap = Math.max(1.2, Math.sqrt(area) * 0.02),
      pad = gap * 2.4;
    let best = null;
    const tot = items.reduce((a, i) => a + i.n * (i.L.w + gap) * (i.L.d + gap), 0),
      widest = Math.max(...items.map((i) => i.L.w));
    for (let f = 1; f <= 2.3; f += 0.1) {
      const W = Math.max(widest, Math.sqrt(tot) * f),
        put = [];
      let x = 0,
        y = 0,
        D = items[0].L.d,
        maxX = 0;
      for (const it of items) {
        let left = it.n,
          k = 0;
        const { w, d } = it.L;
        while (left > 0) {
          if (x > 0 && x + w > W + 1e-6) {
            y -= D + gap;
            x = 0;
            D = d;
          }
          const rowsN = Math.max(1, Math.floor((D + gap) / (d + gap))),
            cols = Math.max(1, Math.min(Math.ceil(left / rowsN), Math.floor((W - x + gap) / (w + gap)))),
            c = Math.min(left, rowsN * cols);
          for (let j = 0; j < c; j++)
            put.push({
              it,
              i: k++,
              x: x + Math.floor(j / rowsN) * (w + gap) + w / 2,
              y: y - (j % rowsN) * (d + gap) - d / 2,
            });
          left -= c;
          x += Math.ceil(c / rowsN) * (w + gap);
          maxX = Math.max(maxX, x - gap);
        }
      }
      const H = -y + D,
        asp = maxX / H,
        score = maxX * H * (1 + Math.abs(Math.log(asp / 1.65)) * 0.55);
      if (!best || score < best.score) best = { score, put, W: maxX, H };
    }
    const th = Math.max(0.8, Math.max(best.W, best.H) * 0.006);
    return { ...best, gap, pad, th };
  }
  spots(L) {
    // where each part goes on the board, and the box around it all
    const M = this.app.model,
      T = M.root.position,
      ox = -L.W / 2,
      oy = L.H / 2,
      n = L.put.length,
      tagAt = new Map(),
      kept = new Map(L.put.map((q) => [q.it.r, 0]));
    for (const r of kept.keys())
      kept.set(
        r,
        r.parts.filter((z) => !z.hidden),
      );
    for (const p of M.parts) p.lay = null;
    L.put.forEach((q, i) => {
      const p = kept.get(q.it.r)[q.i];
      if (!p) return;
      p.lay = {
        m: new Matrix4().makeTranslation(ox + q.x - T.x, oy + q.y - T.y, L.th - T.z).multiply(q.it.L.m),
        late: n > 1 ? i / (n - 1) : 0,
      };
      if (!tagAt.has(q.it.r)) tagAt.set(q.it.r, new Vector3(ox + q.x - q.it.L.w / 2, oy + q.y + q.it.L.d / 2, L.th));
    });
    M.parts.forEach((p) => {
      p.over = !p.lay;
      if (!p.lay) {
        p.future = true;
        p.look();
      }
    });
    M.layLift = M.diag * 0.12;
    return {
      tagAt,
      box: new Box3(
        new Vector3(ox - L.pad, -oy - L.pad, 0),
        new Vector3(ox + L.W + L.pad, oy + L.pad, Math.max(...L.put.map((q) => q.it.L.h)) + L.th),
      ),
    };
  }
  toLayout(ms = 900) {
    const M = this.app.model,
      vp = this.app.vp,
      L = this.layout();
    if (!L) return;
    this.L = L;
    const { tagAt, box } = this.spots(L);
    this.bench(L);
    this.tagAt = tagAt;
    vp.noGrid = true;
    const from = M.layT,
      ex = M.exT;
    this.stopT?.();
    this.stopT = vp.tween(
      ms,
      (e, s) => {
        M.layT = from + (1 - from) * s;
        M.exT = ex * (1 - e);
        this.slab.material.opacity = Math.min(1, s * 2.4);
        M.apply();
      },
      () => {
        M.layT = 1;
        M.exT = 0;
        M.apply();
        this.showTags();
      },
    );
    this.box = box;
    vp.fit(box, ...LAID, ms, 1.12);
  }
  bench(L) {
    this.unbench();
    const w = L.W + L.pad * 2,
      d = L.H + L.pad * 2,
      r = Math.min(w, d) * 0.028,
      s = new THREE.Shape(),
      x = -w / 2,
      y = -d / 2;
    s.moveTo(x + r, y);
    s.lineTo(x + w - r, y);
    s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0);
    s.lineTo(x + w, y + d - r);
    s.absarc(x + w - r, y + d - r, r, 0, Math.PI / 2);
    s.lineTo(x + r, y + d);
    s.absarc(x + r, y + d - r, r, Math.PI / 2, Math.PI);
    s.lineTo(x, y + r);
    s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
    const g = new THREE.ExtrudeGeometry(s, { depth: L.th, bevelEnabled: false, curveSegments: 10 });
    this.slab = new THREE.Mesh(
      g,
      new THREE.MeshStandardMaterial({
        color: '#c9ced2',
        roughness: 0.95,
        transparent: true,
        opacity: 0,
        polygonOffset: true,
        polygonOffsetFactor: 2,
        polygonOffsetUnits: 4,
      }),
    );
    this.slab.raycast = () => {};
    this.slab.renderOrder = -2;
    this.app.vp.over.add(this.slab);
  }
  unbench() {
    if (this.slab) {
      this.slab.geometry.dispose();
      this.slab.material.dispose();
      this.slab.removeFromParent();
      this.slab = null;
    }
  }
  showTags() {
    this.noTags();
    const M = this.app.model;
    if (this.app.mode !== 'build' || this.way !== 'layout' || !this.tagAt) return;
    if (this.tagAt.size > 70) return;
    for (const [r, p] of this.tagAt) {
      const l = this.app.vp.label(
        p,
        h(
          'button.num',
          {
            type: 'button',
            title: r.name,
            onclick: () =>
              this.app.select(
                r.parts.filter((q) => q.lay),
                true,
              ),
            onpointerenter: () => this.app.hoverParts(r.parts),
            onpointerleave: () => this.app.hoverParts([]),
          },
          String(r.n),
        ),
        { ax: 0.9, ay: 0.9 },
      );
      l.hidden = !M;
      this.tags.push(l);
    }
  }
  noTags() {
    for (const l of this.tags) this.app.vp.unlabel(l);
    this.tags = [];
  }
  // the order it goes together, found from how the parts sit on each other
  steps() {
    const M = this.app.model,
      L = M.parts.filter((p) => p.geo && !p.hidden).sort((a, b) => a.seq - b.seq),
      out = [],
      pcb = M.docs.some((d) => d.board);
    if (pcb) {
      const g = new Map(),
        H = (p) => p.geo.box[5] - p.geo.box[2];
      for (const p of L) {
        const k = p.d.board ? 'board' : `${p.info?.side}|${p.info?.value}|${p.info?.fp}`;
        (g.get(k) || g.set(k, []).get(k)).push(p);
      }
      return [...g.values()]
        .sort(
          (a, b) =>
            (b[0].d.board ? 1 : 0) - (a[0].d.board ? 1 : 0) ||
            (a[0].info?.side === 'B' ? 1 : 0) - (b[0].info?.side === 'B' ? 1 : 0) ||
            H(a[0]) - H(b[0]),
        )
        .map((parts) => ({ parts, dir: parts[0].d.board ? 'z1' : parts[0].info?.side === 'B' ? 'z-1' : 'z1' }));
    }
    for (const g of assembleOrder(L, M.diag)) out.push(g);
    return out;
  }
  goStep(i, anim = true) {
    const M = this.app.model,
      S = (this.S = this.S || this.steps());
    this.step = Math.max(0, Math.min(S.length - 1, i));
    const at = new Map();
    S.forEach((s, k) => s.parts.forEach((p) => at.set(p, k)));
    for (const p of M.parts) {
      const k = at.get(p);
      p.future = k === undefined || k > this.step;
      p.tint = k === this.step ? new Color(INK.pick).lerp(new Color('#ffffff'), 0.32) : null;
      p.drop = 0;
      p.look();
      p.pose();
    }
    const cur = S[this.step];
    cur.parts.forEach((p, k) => {
      const d = cur.dirs?.[k] || cur.dir,
        v = new Vector3();
      v[d[0]] = +d.slice(1) * M.diag * 0.3;
      p.dropV = v;
    });
    this.stopT?.();
    if (anim)
      this.stopT = this.app.vp.tween(560, (e) => {
        for (const p of cur.parts) {
          p.drop = 1 - e;
          p.pose();
        }
        M.root.updateMatrixWorld(true);
        this.app.moved();
      });
    else M.apply();
    this.app.vp.invalidate();
    this.app.ui.sync();
  }
  play() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = 0;
      this.app.ui.sync();
      return;
    }
    if (this.step >= this.S.length - 1) this.goStep(0);
    this.timer = setInterval(() => {
      if (this.step >= this.S.length - 1) {
        this.play();
        return;
      }
      this.goStep(this.step + 1);
    }, 1150);
    this.app.ui.sync();
  }
  enter(way = this.way) {
    this.leave(true);
    this.way = way;
    const M = this.app.model;
    if (!M?.parts.length) return;
    if (way === 'layout') this.toLayout();
    else {
      M.exT = 0;
      M.layT = 0;
      this.S = null;
      M.apply();
      this.S = this.steps();
      this.app.vp.fit(M.box, -0.92, 1.0, 500);
      this.goStep(0);
    }
    this.app.ui.sync();
  }
  leave(soft) {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = 0;
    }
    this.stopT?.();
    this.noTags();
    const M = this.app.model,
      vp = this.app.vp;
    vp.noGrid = false;
    if (!M) {
      this.unbench();
      return;
    }
    for (const p of M.parts) {
      p.future = false;
      p.tint = null;
      p.drop = 0;
      p.look();
    }
    if (M.layT > 0) {
      const t = M.layT;
      if (soft) {
        M.layT = 0;
        this.unbench();
        M.apply();
      } else
        this.stopT = vp.tween(
          620,
          (e, s) => {
            M.layT = t * (1 - s);
            if (this.slab) this.slab.material.opacity = Math.max(0, 1 - s * 2);
            M.apply();
          },
          () => {
            M.layT = 0;
            this.unbench();
            M.apply();
          },
        );
    } else {
      this.unbench();
      M.apply();
    }
  }
}
// Start from the base and add whatever touches what is already there, walls and lid last.
function assembleOrder(L, diag) {
  const n = L.length,
    B = L.map((p) => p.baseBox()),
    all = new Box3();
  B.forEach((b) => all.union(b));
  const S = all.getSize(new Vector3()),
    t = Math.max(diag * 0.004, 0.25),
    C = B.map((b) => b.getCenter(new Vector3())),
    sz = B.map((b) => b.getSize(new Vector3()));
  const near = (a, b) =>
      a.min.x - t < b.max.x &&
      a.max.x + t > b.min.x &&
      a.min.y - t < b.max.y &&
      a.max.y + t > b.min.y &&
      a.min.z - t < b.max.z &&
      a.max.z + t > b.min.z,
    H = S.z || 1;
  const late = L.map((_, i) => {
    const x = sz[i].x / S.x,
      y = sz[i].y / S.y,
      z = sz[i].z / S.z;
    if (x > 0.6 && y > 0.6 && z < 0.2 && C[i].z > all.min.z + H * 0.6) return 3;
    if (n > 6 && z > 0.55 && ((x < 0.12 && y > 0.55) || (y < 0.12 && x > 0.55))) return 1.5;
    if (x > 0.85 && y > 0.85 && z > 0.6 && n > 3) return 2.4;
    return 0;
  });
  let base = 0,
    bs = -1;
  for (let i = 0; i < n; i++) {
    const s = sz[i].x * sz[i].y * (1.15 - (C[i].z - all.min.z) / H) * (late[i] ? 0.1 : 1);
    if (s > bs) {
      bs = s;
      base = i;
    }
  }
  const placed = new Uint8Array(n),
    touch = new Float64Array(n).fill(0),
    mid = Array.from({ length: n }, () => new Vector3()),
    out = [];
  const put = (i) => {
    placed[i] = 1;
    for (let j = 0; j < n; j++)
      if (!placed[j] && near(B[i], B[j])) {
        touch[j]++;
        mid[j].add(C[i]);
      }
  };
  const way = (i) => {
    if (!touch[i]) return 'z1';
    const v = C[i].clone().sub(mid[i].clone().divideScalar(touch[i]));
    v.x /= sz[i].x + 1e-3;
    v.y /= sz[i].y + 1e-3;
    v.z = v.z / (sz[i].z + 1e-3) + 0.05;
    const a =
      Math.abs(v.z) >= Math.max(Math.abs(v.x), Math.abs(v.y)) * 0.7 ? 'z' : Math.abs(v.x) > Math.abs(v.y) ? 'x' : 'y';
    return a + (v[a] < 0 ? -1 : 1);
  };
  out.push({ parts: [L[base]], dir: 'z1' });
  put(base);
  let left = n - 1;
  while (left > 0) {
    let best = -1,
      bc = Infinity;
    for (let i = 0; i < n; i++)
      if (!placed[i]) {
        const c =
          (touch[i] ? 0 : 6) +
          late[i] * 2 +
          ((B[i].min.z - all.min.z) / H) * 0.9 +
          ((C[i].z - all.min.z) / H) * 0.4 -
          Math.min(0.25, (sz[i].x * sz[i].y) / (S.x * S.y)) * 0.6;
        if (c < bc) {
          bc = c;
          best = i;
        }
      }
    const d = way(best),
      same = [];
    for (let j = 0; j < n; j++)
      if (!placed[j] && L[j].geo === L[best].geo && (j === best || touch[j] > 0 === touch[best] > 0)) same.push(j);
    out.push({ parts: same.map((j) => L[j]), dir: d, dirs: same.map(way) });
    for (const j of same) {
      put(j);
      left--;
    }
  }
  return out;
}

export function common(names) {
  const c = names.map((n) => n.replace(/[\s_\-.:#(]*\d+\)?$/, '') || n);
  return new Set(c).size === 1 && names.length > 1
    ? c[0]
    : names.length === 1
      ? names[0]
      : [...new Set(c)].slice(0, 2).join(', ');
}

// ---- Layers: a circuit board pulled apart, copper by copper ----
export class Layers {
  constructor(app) {
    this.app = app;
    this.gap = 0.5;
    this.off = new Set();
    this.net = 0;
    this.pinned = 0;
    this.parts = false;
  }
  get part() {
    return this.app.model?.parts.find((p) => p.d.board);
  }
  enter(still) {
    const p = this.part;
    if (!p) return;
    const M = this.app.model,
      B = p.doc.board;
    if (this.B !== B) {
      this.off = new Set(B.layers.filter((l) => /Mask|Paste/.test(l.id)).map((l) => l.id));
      if (this.off.size === B.layers.length) this.off.clear();
    }
    this.B = B;
    this.G = new THREE.Group();
    p.group.add(this.G);
    this.L = [];
    M.spread = true;
    this.u = { uNet: { value: 0 }, uDim: { value: 0 } };
    const mat = (c, sheet) =>
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: !sheet,
        uniforms: { ...this.u, uC: { value: new Color(c) }, uA: { value: sheet ? 0.55 : 1 } },
        polygonOffset: !sheet,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -3,
        vertexShader: sheet
          ? 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }'
          : 'attribute float net; varying float vN; void main(){ vN = net; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
        fragmentShader: sheet
          ? 'uniform vec3 uC; uniform float uA; void main(){ gl_FragColor = vec4(uC, uA);\n#include <colorspace_fragment>\n}'
          : 'uniform vec3 uC; uniform float uA, uNet, uDim; varying float vN; void main(){ float on = step(abs(vN - uNet), .5) * uDim; vec3 c = mix(uC, vec3(1., .93, .62), on * .82); c *= mix(1., .3, uDim * (1. - on)); gl_FragColor = vec4(c, uA);\n#include <colorspace_fragment>\n}',
      });
    const cu = B.layers.filter((l) => /Cu$/.test(l.id));
    B.layers.forEach((l) => {
      if (!l.net) l.net = new Uint16Array(l.pos.length / 2);
      const o = new THREE.Group(),
        m = new THREE.Mesh(flatGeo(l), mat(LAYER_INK(l.id)));
      m.raycast = () => {};
      m.frustumCulled = false;
      o.add(m);
      if (cu.includes(l)) {
        const s = new THREE.Mesh(flatGeo(B.face), mat('#1c2a24', true));
        s.position.z = -0.01;
        s.renderOrder = -1;
        s.raycast = () => {};
        o.add(s);
      }
      this.G.add(o);
      this.L.push({ l, o, m });
    });
    this.place();
    this.sync();
    for (const q of M.parts) {
      q.wasH = q.hidden;
      if (q !== p) {
        q.future = !this.parts;
        q.look();
      }
    }
    p.mesh.visible = false;
    p.mesh.material.visible = false;
    if (p.edges) p.edges.material.visible = false;
    if (p.art) p.art.group.visible = false;
    this.box = new Box3(
      new Vector3(-B.w / 2, -B.h / 2, 0),
      new Vector3(B.w / 2, B.h / 2, Math.max(...this.L.map((q) => q.z))),
    );
    if (!still) this.app.vp.fit(this.box, -1.12, 1.02, 600);
  }
  // copper gets the room, print and mask stay close to the copper they belong to
  place(t = this.gap) {
    this.gap = t;
    const w = Math.max(this.B.w, this.B.h),
      cu = this.L.filter((q) => /Cu$/.test(q.l.id)),
      n = this.L.length,
      step = (w * 0.86 * t) / Math.max(2.4, cu.length - 1),
      small = step * 0.16,
      first = this.L.indexOf(cu[0]),
      last = this.L.indexOf(cu[cu.length - 1]);
    let z = 0;
    const at = new Array(n).fill(0);
    if (cu.length) {
      cu.forEach((q, i) => {
        at[this.L.indexOf(q)] = (cu.length - 1 - i) * step;
      });
      for (let i = first - 1; i >= 0; i--) at[i] = at[i + 1] + small;
      for (let i = last + 1; i < n; i++) at[i] = at[i - 1] - small;
      z = Math.min(0, ...at);
    } else
      this.L.forEach((q, i) => {
        at[i] = (n - 1 - i) * step * 0.4;
      });
    this.L.forEach((q, i) => {
      q.z = at[i] - z + 0.01 * (n - i);
      q.o.position.z = q.z;
      q.o.children.forEach((c) => {
        if (c.material.uniforms.uA && c !== q.m) c.visible = t > 0.03;
      });
      q.o.renderOrder = n - i;
    });
    this.app.vp.invalidate();
  }
  sync() {
    this.L.forEach((q) => {
      q.o.visible = !this.off.has(q.l.id);
    });
    this.u.uNet.value = this.net;
    this.u.uDim.value = this.net ? 1 : 0;
    this.app.vp.invalidate();
  }
  toggle(id) {
    this.off.has(id) ? this.off.delete(id) : this.off.add(id);
    this.sync();
  }
  showParts(v) {
    this.parts = v;
    for (const q of this.app.model.parts)
      if (q !== this.part) {
        q.future = !v;
        q.look();
      }
    this.app.vp.invalidate();
  }
  hit(x, y) {
    // which net is under the pointer
    if (!this.L) return 0;
    const r = this.app.vp.setRay(x, y).ray,
      inv = this.part.group.matrixWorld.clone().invert(),
      o = r.origin.clone().applyMatrix4(inv),
      d = r.direction.clone().transformDirection(inv),
      list = this.L.filter((q) => q.o.visible && /Cu$/.test(q.l.id))
        .map((q) => ({ q, t: (q.z - o.z) / d.z }))
        .filter((e) => e.t > 0)
        .sort((a, b) => a.t - b.t);
    for (const { q, t } of list) {
      const n = netAt(q.l, o.x + d.x * t, o.y + d.y * t);
      if (n > 0) return n;
    }
    return 0;
  }
  setNet(n) {
    this.net = n;
    this.sync();
  }
  leave() {
    const M = this.app.model,
      p = this.part;
    this.net = 0;
    this.pinned = 0;
    if (this.G) {
      this.G.traverse((o) => o.material?.dispose());
      this.G.removeFromParent();
      this.G = null;
      this.L = null;
    }
    if (!M) return;
    M.spread = false;
    for (const q of M.parts) {
      q.future = false;
      q.look();
    }
    if (p) {
      p.mesh.material.visible = true;
      p.mesh.visible = true;
      if (p.edges) p.edges.material.visible = true;
    }
    this.app.vp.invalidate();
  }
}
function netAt(l, x, y) {
  // point in triangle through a coarse grid
  if (!l._g) {
    const b = [1e9, 1e9, -1e9, -1e9],
      { pos: p, idx } = l;
    for (let i = 0; i < p.length; i += 2) {
      b[0] = Math.min(b[0], p[i]);
      b[1] = Math.min(b[1], p[i + 1]);
      b[2] = Math.max(b[2], p[i]);
      b[3] = Math.max(b[3], p[i + 1]);
    }
    const c = Math.max(0.4, Math.max(b[2] - b[0], b[3] - b[1]) / 160),
      w = Math.ceil((b[2] - b[0]) / c) + 1,
      m = new Map();
    for (let t = 0; t < idx.length; t += 3) {
      const X = [p[2 * idx[t]], p[2 * idx[t + 1]], p[2 * idx[t + 2]]],
        Y = [p[2 * idx[t] + 1], p[2 * idx[t + 1] + 1], p[2 * idx[t + 2] + 1]],
        x0 = Math.floor((Math.min(...X) - b[0]) / c),
        x1 = Math.floor((Math.max(...X) - b[0]) / c),
        y0 = Math.floor((Math.min(...Y) - b[1]) / c),
        y1 = Math.floor((Math.max(...Y) - b[1]) / c);
      for (let v = y0; v <= y1; v++)
        for (let u = x0; u <= x1; u++) {
          const k = v * w + u;
          (m.get(k) || m.set(k, []).get(k)).push(t);
        }
    }
    l._g = { b, c, w, m };
  }
  const { b, c, w, m } = l._g,
    k = Math.floor((y - b[1]) / c) * w + Math.floor((x - b[0]) / c);
  let near = 0;
  for (const t of m.get(k) || []) {
    const p = l.pos,
      A = 2 * l.idx[t],
      B = 2 * l.idx[t + 1],
      C = 2 * l.idx[t + 2],
      s = (q, r) => (p[r] - p[q]) * (y - p[q + 1]) - (p[r + 1] - p[q + 1]) * (x - p[q]),
      a = s(A, B),
      e = s(B, C),
      f = s(C, A);
    if ((a >= 0 && e >= 0 && f >= 0) || (a <= 0 && e <= 0 && f <= 0)) {
      near = l.net[l.idx[t]] || near;
      if (near) return near;
    }
  }
  return near;
}
void icon;
