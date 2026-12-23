// Point at a face, an edge or a corner to read it, pick two for the distance between them
import * as THREE from 'three';
import { fatLines, INK } from './view.js';
import { patch, faceChains, edgeAt, sub } from './analyse.js';
import { h, icon, len, mm, areaTxt } from './dom.js';
const { Vector3 } = THREE;
const deg = (r) => `${((r * 180) / Math.PI).toFixed(1).replace(/\.0$/, '')}°`;

// Point at a face, an edge or a corner to read it. Pick two to get the distance.
export class Measure {
  constructor(app) {
    this.app = app;
    this.hover = null;
    this.first = null;
    this.done = [];
    this.g = new THREE.Group();
    app.vp.over.add(this.g);
  }
  find(x, y) {
    const { vp, model } = this.app,
      hit = vp.pick(x, y, model.meshes());
    if (!hit) return null;
    const part = hit.object.userData.part,
      geo = part.geo,
      f = geo.faceOf[hit.faceIndex],
      inv = part.group.matrixWorld.clone().invert(),
      L = hit.point.clone().applyMatrix4(inv),
      l = [L.x, L.y, L.z],
      depth = hit.distance,
      tol = vp.rig.perPixel(vp.h, depth) * 9;
    let best = null;
    for (const c of faceChains(geo).get(f) || [])
      for (let i = geo.chainStart[c]; i < geo.chainStart[c + 1]; i++) {
        const s = geo.seg,
          o = 6 * i,
          ax = s[o],
          ay = s[o + 1],
          az = s[o + 2],
          ux = s[o + 3] - ax,
          uy = s[o + 4] - ay,
          uz = s[o + 5] - az,
          t = Math.max(
            0,
            Math.min(1, ((l[0] - ax) * ux + (l[1] - ay) * uy + (l[2] - az) * uz) / (ux * ux + uy * uy + uz * uz || 1)),
          ),
          d = Math.hypot(l[0] - ax - t * ux, l[1] - ay - t * uy, l[2] - az - t * uz);
        if (d < tol && (!best || d < best.d)) best = { d, c, i, p: [ax + t * ux, ay + t * uy, az + t * uz] };
      }
    const W = (p) => part.world(p),
      N = (n) => new Vector3(...n).transformDirection(part.group.matrixWorld);
    if (best) {
      const e = edgeAt(geo, best.c, best.i),
        corner = e.type !== 'circle' || !e.full ? e.ends.find((p) => Math.hypot(...sub(p, l)) < tol * 0.85) : null;
      if (corner) return { t: 'point', part, p: W(corner), key: 'v' + corner.join() + part.id };
      const seg = [];
      for (const i of e.segs)
        for (let k = 0; k < 6; k += 3)
          seg.push(...W([geo.seg[6 * i + k], geo.seg[6 * i + k + 1], geo.seg[6 * i + k + 2]]).toArray());
      return e.type === 'circle'
        ? {
            t: 'circle',
            part,
            p: W(best.p),
            c: W(e.c),
            n: N(e.axis),
            r: e.r,
            full: e.full,
            sweep: e.sweep,
            length: e.length,
            seg,
            key: `c${best.c}.${e.segs[0]}.${part.id}`,
          }
        : {
            t: e.type,
            part,
            p: W(best.p),
            a: W(e.ends[0]),
            b: W(e.ends[1]),
            dir: e.dir && N(e.dir),
            length: e.length,
            seg,
            key: `e${best.c}.${e.segs[0]}.${part.id}`,
          };
    }
    const { rec, tris } = patch(geo, hit.faceIndex),
      pos = tris.length < 40000 ? tris : null;
    const o = { part, p: hit.point.clone(), tris: pos, area: rec.area, key: `f${f}.${tris[0]}.${part.id}` };
    if (rec.type === 'plane') return { ...o, t: 'plane', n: N(rec.n), mid: W(rec.mid) };
    if (rec.type === 'cyl')
      return { ...o, t: 'cyl', c: W(rec.o), n: N(rec.axis), r: rec.r, len: rec.len, hole: rec.hole };
    return { ...o, t: 'face' };
  }
  move(x, y) {
    const f = this.find(x, y);
    if (f?.key === this.hover?.key) {
      if (f) this.hover.p = f.p;
      return !!f;
    }
    this.clearHover();
    this.hover = f;
    if (f) {
      this.hoverArt = this.art(f, 0.9);
      this.app.say(this.describe(f));
    } else this.app.say('');
    this.app.vp.invalidate();
    return !!f;
  }
  clearHover() {
    this.hoverArt?.forEach((o) => this.app.kill(o));
    this.hoverArt = null;
    this.hover = null;
  }
  art(f, op = 1) {
    const o = [],
      vp = this.app.vp;
    if (f.seg) o.push(fatLines(f.seg, INK.pick, 3.4, { depth: false, opacity: op, order: 2600 }));
    if (f.tris) {
      const g = f.part.geo,
        p = new Float32Array(f.tris.length * 9);
      f.tris.forEach((t, i) => {
        for (let k = 0; k < 3; k++) {
          const q = g.idx[3 * t + k] * 3;
          p.set([g.pos[q], g.pos[q + 1], g.pos[q + 2]], 9 * i + 3 * k);
        }
      });
      const b = new THREE.BufferGeometry();
      b.setAttribute('position', new THREE.BufferAttribute(p, 3));
      const m = new THREE.Mesh(
        b,
        new THREE.MeshBasicMaterial({
          color: INK.pick,
          transparent: true,
          opacity: 0.42 * op,
          side: THREE.DoubleSide,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -4,
          clippingPlanes: vp.clip ? [vp.clip] : null,
        }),
      );
      m.matrixAutoUpdate = false;
      m.matrix.copy(f.part.group.matrixWorld);
      m.renderOrder = 2500;
      m.raycast = () => {};
      o.push(m);
    }
    if (f.t === 'point') o.push(dotAt(vp, f.p));
    if (f.t === 'circle' || f.t === 'cyl') o.push(dotAt(vp, f.c, true));
    o.forEach((q) => q.isObject3D && this.g.add(q));
    return o;
  }
  describe(f) {
    return {
      point: () => 'Corner',
      line: () => `Length ${len(f.length)}`,
      curve: () => `Curve ${len(f.length)} long`,
      circle: () => (f.full ? `Diameter ${len(2 * f.r)}` : `Radius ${len(f.r)}, arc ${deg(f.sweep)}`),
      plane: () => `Flat face, ${areaTxt(f.area)}`,
      cyl: () => `${f.hole ? 'Hole' : 'Round face'}, diameter ${len(2 * f.r)}, ${len(f.len)} long`,
      face: () => `Curved face, ${areaTxt(f.area)}`,
    }[f.t]();
  }
  short(f) {
    return {
      point: () => 'Corner',
      line: () => len(f.length),
      curve: () => len(f.length),
      circle: () => (f.full ? `Ø ${len(2 * f.r)}` : `R ${len(f.r)}`),
      plane: () => areaTxt(f.area),
      cyl: () => `Ø ${len(2 * f.r)}`,
      face: () => areaTxt(f.area),
    }[f.t]();
  }
  at(f) {
    return f.t === 'line' ? f.a.clone().lerp(f.b, 0.5) : f.t === 'circle' ? f.c : f.p;
  }
  click(x, y) {
    const f = this.find(x, y);
    if (!f) {
      this.first = this.drop(this.first);
      return;
    }
    if (!this.first) {
      this.first = this.show(f);
      return;
    }
    const a = this.first.f;
    if (a.key === f.key) {
      this.keep(this.first);
      this.first = null;
      return;
    }
    const r = this.between(a, f);
    this.drop(this.first);
    this.first = null;
    if (r) this.pair(a, f, r);
  }
  show(f) {
    const arts = this.art(f),
      lab = this.tag(this.at(f), this.short(f));
    return { f, arts, lab };
  }
  drop(m) {
    if (m) {
      m.arts.forEach((o) => this.app.kill(o));
      this.app.vp.unlabel(m.lab);
      this.done = this.done.filter((q) => q !== m);
      this.app.vp.invalidate();
    }
    return null;
  }
  keep(m) {
    const el = m.lab.el;
    el.append(h('button', { type: 'button', 'aria-label': 'Remove', onclick: () => this.drop(m) }, icon('close', 14)));
    m.lab.w = 0;
    this.done.push(m);
  }
  tag(p, s, sub2) {
    return this.app.vp.label(p, h('div.mtag', null, h('b', null, s), sub2 && h('span', null, sub2)), { ay: 1.25 });
  }
  between(a, b) {
    const flat = (f) => f.t === 'plane',
      axis = (f) => f.t === 'cyl' || f.t === 'circle',
      pt = (f) => (axis(f) ? f.c : f.t === 'line' ? f.p : f.p),
      par = (u, v) => Math.abs(u.dot(v)) > 0.99996,
      ang = (u, v) => Math.acos(Math.min(1, Math.abs(u.dot(v))));
    if (flat(a) && flat(b)) {
      if (par(a.n, b.n)) {
        const d = b.p.clone().sub(a.p).dot(a.n);
        return { s: len(Math.abs(d)), p: a.p.clone(), q: a.p.clone().addScaledVector(a.n, d), note: 'Between faces' };
      }
      return {
        s: deg(Math.PI - Math.acos(Math.max(-1, Math.min(1, a.n.dot(b.n))))),
        p: a.p,
        q: b.p,
        note: 'Angle between faces',
        bare: true,
      };
    }
    if (flat(a) !== flat(b) && (flat(a) || flat(b))) {
      const f = flat(a) ? a : b,
        o = f === a ? b : a,
        along = axis(o) && Math.abs(o.n.dot(f.n)) > 0.05 && o.t === 'cyl',
        q = along ? o.p : pt(o);
      if (o.t === 'line' && !(Math.abs(o.dir.dot(f.n)) < 0.005))
        return { s: deg(Math.PI / 2 - ang(o.dir, f.n)), p: f.p, q: o.p, note: 'Angle to face', bare: true };
      const d = q.clone().sub(f.p).dot(f.n);
      return {
        s: len(Math.abs(d)),
        p: q.clone(),
        q: q.clone().addScaledVector(f.n, -d),
        note: along ? 'Point to face' : axis(o) ? 'Centre to face' : 'To face',
      };
    }
    if (axis(a) && axis(b) && par(a.n, b.n)) {
      const v = b.c.clone().sub(a.c),
        along = v.dot(a.n),
        w = v.clone().addScaledVector(a.n, -along);
      if (w.length() < 1e-3) return { s: len(Math.abs(along)), p: a.c, q: b.c, note: 'Same axis' };
      return { s: len(w.length()), p: a.c.clone(), q: a.c.clone().add(w), note: 'Centre to centre', d: v };
    }
    if (a.t === 'line' && b.t === 'line') {
      if (par(a.dir, b.dir)) {
        const v = b.a.clone().sub(a.p),
          w = v.addScaledVector(a.dir, -v.dot(a.dir));
        return { s: len(w.length()), p: a.p.clone(), q: a.p.clone().add(w), note: 'Between edges' };
      }
      return { s: deg(ang(a.dir, b.dir)), p: a.p, q: b.p, note: 'Angle between edges', bare: true };
    }
    const ln = a.t === 'line' ? a : b.t === 'line' ? b : null;
    if (ln) {
      const q = pt(ln === a ? b : a),
        v = q.clone().sub(ln.a),
        w = ln.a.clone().addScaledVector(ln.dir, v.dot(ln.dir));
      return { s: len(q.distanceTo(w)), p: q.clone(), q: w, note: 'To edge' };
    }
    const p = pt(a),
      q = pt(b);
    return { s: len(p.distanceTo(q)), p, q, note: axis(a) && axis(b) ? 'Centre to centre' : '', d: q.clone().sub(p) };
  }
  pair(a, b, r) {
    const arts = [...this.art(a, 0.7), ...this.art(b, 0.7)],
      vp = this.app.vp;
    const l = fatLines([...r.p.toArray(), ...r.q.toArray()], '#e8f1fb', 2, { depth: false, order: 2700 });
    this.g.add(l);
    arts.push(l, dotAt(vp, r.p), dotAt(vp, r.q));
    const d = r.d,
      sub2 =
        d && [d.x, d.y, d.z].filter((v) => Math.abs(v) > 5e-4).length > 1
          ? `X ${mm(Math.abs(d.x))}  Y ${mm(Math.abs(d.y))}  Z ${mm(Math.abs(d.z))}`
          : r.note;
    const m = { arts, lab: this.tag(r.p.clone().lerp(r.q, 0.5), r.s, sub2), f: a };
    this.keep(m);
    this.app.say(`${r.note ? r.note + ' ' : ''}${r.s}`);
    vp.invalidate();
    this.last = r;
  }
  clear() {
    this.clearHover();
    this.first = this.drop(this.first);
    for (const m of [...this.done]) this.drop(m);
    this.app.say('');
  }
  stop() {
    this.clearHover();
    this.first = this.drop(this.first);
    this.app.say('');
  }
}
function dotAt(vp, p, ring) {
  const l = vp.label(p, h('i.pt' + (ring ? '.ring' : '')), { fixed: true });
  return l;
}
