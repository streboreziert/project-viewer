// What the shapes are: planes, holes, edges, resting faces
import * as THREE from 'three';
const { Vector3 } = THREE;

export function eigen3(a) {
  // symmetric [xx,xy,xz,yy,yz,zz] -> sorted [value, vector]
  const m = [
      [a[0], a[1], a[2]],
      [a[1], a[3], a[4]],
      [a[2], a[4], a[5]],
    ],
    v = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
  for (let s = 0; s < 24; s++) {
    let p = 0,
      q = 1;
    if (Math.abs(m[0][2]) > Math.abs(m[p][q])) {
      p = 0;
      q = 2;
    }
    if (Math.abs(m[1][2]) > Math.abs(m[p][q])) {
      p = 1;
      q = 2;
    }
    if (Math.abs(m[p][q]) < 1e-12) break;
    const t0 = (m[q][q] - m[p][p]) / (2 * m[p][q]),
      t = Math.sign(t0 || 1) / (Math.abs(t0) + Math.sqrt(t0 * t0 + 1)),
      c = 1 / Math.sqrt(t * t + 1),
      k = t * c;
    for (let i = 0; i < 3; i++) {
      const x = m[i][p],
        y = m[i][q];
      m[i][p] = c * x - k * y;
      m[i][q] = k * x + c * y;
    }
    for (let i = 0; i < 3; i++) {
      const x = m[p][i],
        y = m[q][i];
      m[p][i] = c * x - k * y;
      m[q][i] = k * x + c * y;
    }
    for (let i = 0; i < 3; i++) {
      const x = v[i][p],
        y = v[i][q];
      v[i][p] = c * x - k * y;
      v[i][q] = k * x + c * y;
    }
  }
  return [0, 1, 2].map((i) => [m[i][i], [v[0][i], v[1][i], v[2][i]]]).sort((x, y) => x[0] - y[0]);
}
const triN = (geo, t, o) => {
  const { pos: p, idx } = geo,
    a = idx[3 * t] * 3,
    b = idx[3 * t + 1] * 3,
    c = idx[3 * t + 2] * 3,
    ux = p[b] - p[a],
    uy = p[b + 1] - p[a + 1],
    uz = p[b + 2] - p[a + 2],
    vx = p[c] - p[a],
    vy = p[c + 1] - p[a + 1],
    vz = p[c + 2] - p[a + 2];
  o[0] = uy * vz - uz * vy;
  o[1] = uz * vx - ux * vz;
  o[2] = ux * vy - uy * vx;
  const l = Math.hypot(o[0], o[1], o[2]);
  if (l > 0) {
    o[0] /= l;
    o[1] /= l;
    o[2] /= l;
  }
  return l / 2;
};

// one record per face
export function faces(geo) {
  if (geo._faces) return geo._faces;
  const { faceOf, idx, pos } = geo,
    nT = faceOf.length;
  let nF = 0;
  for (let t = 0; t < nT; t++) if (faceOf[t] >= nF) nF = faceOf[t] + 1;
  const A = new Float64Array(nF),
    S = new Float64Array(nF * 3),
    C = new Float64Array(nF * 6),
    M = new Float64Array(nF * 3),
    n = [0, 0, 0];
  for (let t = 0; t < nT; t++) {
    const f = faceOf[t],
      a = triN(geo, t, n);
    A[f] += a;
    S[3 * f] += n[0] * a;
    S[3 * f + 1] += n[1] * a;
    S[3 * f + 2] += n[2] * a;
    const c = 6 * f;
    C[c] += a * n[0] * n[0];
    C[c + 1] += a * n[0] * n[1];
    C[c + 2] += a * n[0] * n[2];
    C[c + 3] += a * n[1] * n[1];
    C[c + 4] += a * n[1] * n[2];
    C[c + 5] += a * n[2] * n[2];
    for (let k = 0; k < 3; k++)
      M[3 * f + k] += (a * (pos[idx[3 * t] * 3 + k] + pos[idx[3 * t + 1] * 3 + k] + pos[idx[3 * t + 2] * 3 + k])) / 3;
  }
  const out = new Array(nF),
    cyl = [];
  for (let f = 0; f < nF; f++) {
    const a = A[f];
    if (!a) {
      out[f] = { type: 'none', area: 0 };
      continue;
    }
    const s = [S[3 * f] / a, S[3 * f + 1] / a, S[3 * f + 2] / a],
      l = Math.hypot(...s),
      mid = [M[3 * f] / a, M[3 * f + 1] / a, M[3 * f + 2] / a];
    if (l > 0.99995) {
      out[f] = { type: 'plane', area: a, n: s.map((v) => v / l), mid };
      continue;
    }
    const e = eigen3(Array.from(C.subarray(6 * f, 6 * f + 6), (v) => v / a));
    out[f] = { type: 'other', area: a, mid };
    if (e[0][0] < 0.0015 && e[1][0] > 0.004) {
      const r = out[f];
      r.type = 'cyl';
      r.axis = e[0][1];
      cyl.push(f);
    }
  }
  if (cyl.length) {
    // fit a circle across each axis
    const want = new Map(
      cyl.map((f) => {
        const ax = out[f].axis,
          h = Math.abs(ax[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0],
          u = norm(cross(ax, h)),
          v = cross(ax, u);
        return [f, { u, v, s: new Float64Array(9), lo: Infinity, hi: -Infinity }];
      }),
    );
    for (let t = 0; t < nT; t++) {
      const w = want.get(faceOf[t]);
      if (!w) continue;
      const ax = out[faceOf[t]].axis;
      for (let k = 0; k < 3; k++) {
        const q = idx[3 * t + k] * 3,
          x = pos[q] * w.u[0] + pos[q + 1] * w.u[1] + pos[q + 2] * w.u[2],
          y = pos[q] * w.v[0] + pos[q + 1] * w.v[1] + pos[q + 2] * w.v[2],
          z = pos[q] * ax[0] + pos[q + 1] * ax[1] + pos[q + 2] * ax[2],
          s = w.s,
          r = x * x + y * y;
        s[0]++;
        s[1] += x;
        s[2] += y;
        s[3] += x * x;
        s[4] += y * y;
        s[5] += x * y;
        s[6] += x * r;
        s[7] += y * r;
        s[8] += r;
        if (z < w.lo) w.lo = z;
        if (z > w.hi) w.hi = z;
      }
    }
    for (const [f, w] of want) {
      const c = circ(w.s),
        r = out[f];
      if (!c) {
        r.type = 'other';
        continue;
      }
      r.r = c[2];
      r.o = [0, 1, 2].map((k) => w.u[k] * c[0] + w.v[k] * c[1] + (r.axis[k] * (w.lo + w.hi)) / 2);
      r.len = w.hi - w.lo;
      r.u = w.u;
      r.v = w.v;
      r.err = 0;
    }
    for (let t = 0; t < nT; t++) {
      const r = out[faceOf[t]];
      if (r.type !== 'cyl') continue;
      const q = idx[3 * t] * 3,
        d = [pos[q] - r.o[0], pos[q + 1] - r.o[1], pos[q + 2] - r.o[2]],
        e = Math.abs(Math.hypot(dot(d, r.u), dot(d, r.v)) - r.r);
      if (e > r.err) r.err = e;
      triN(geo, t, n);
      r.side = (r.side || 0) + Math.sign(dot(d, n));
    }
    for (const f of cyl) {
      const r = out[f];
      if (r.type === 'cyl' && (r.err > Math.max(0.012, r.r * 0.012) || r.r > 5e4)) r.type = 'other';
      r.hole = r.side < 0;
    }
  }
  return (geo._faces = out);
}
function circ(s) {
  const [n, sx, sy, sxx, syy, sxy, sxr, syr, sr] = s,
    a = sxx - (sx * sx) / n,
    b = sxy - (sx * sy) / n,
    c = syy - (sy * sy) / n,
    d = (sxr - (sx * sr) / n) / 2,
    e = (syr - (sy * sr) / n) / 2,
    D = a * c - b * b;
  if (Math.abs(D) < 1e-14) return null;
  const x = (d * c - b * e) / D,
    y = (a * e - b * d) / D;
  return [x, y, Math.sqrt(Math.max(0, sr / n - (2 * (x * sx + y * sy)) / n + x * x + y * y))];
}
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  norm = (a) => {
    const l = Math.hypot(...a) || 1;
    return a.map((v) => v / l);
  },
  sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

// flat patch around one triangle, for meshes without real faces
export function patch(geo, tri) {
  const { faceOf } = geo,
    f = faceOf[tri],
    rec = faces(geo)[f],
    list = [];
  for (let t = 0; t < faceOf.length; t++) if (faceOf[t] === f) list.push(t);
  if (rec.type !== 'other') return { rec, tris: list };
  const n0 = [0, 0, 0],
    n = [0, 0, 0];
  triN(geo, tri, n0);
  const { idx, pos } = geo,
    q = idx[3 * tri] * 3,
    d0 = pos[q] * n0[0] + pos[q + 1] * n0[1] + pos[q + 2] * n0[2],
    tol = Math.max(1e-3, rec.area ** 0.5 * 2e-4),
    flat = [];
  let area = 0;
  for (const t of list) {
    const a = triN(geo, t, n);
    if (dot(n, n0) < 0.99995) continue;
    const p = idx[3 * t] * 3;
    if (Math.abs(pos[p] * n0[0] + pos[p + 1] * n0[1] + pos[p + 2] * n0[2] - d0) > tol) continue;
    flat.push(t);
    area += a;
  }
  return flat.length > 1 || list.length === 1
    ? { rec: { type: 'plane', area, n: n0, mid: [pos[q], pos[q + 1], pos[q + 2]] }, tris: flat }
    : { rec, tris: list };
}

export function faceChains(geo) {
  if (geo._fc) return geo._fc;
  const m = new Map(),
    c = geo.chainFaces;
  for (let i = 0; i < c.length; i += 2) for (const f of [c[i], c[i + 1]]) (m.get(f) || m.set(f, []).get(f)).push(i / 2);
  return (geo._fc = m);
}

// what kind of edge a picked segment belongs to
export function edgeAt(geo, chain, seg) {
  const a = geo.chainStart[chain],
    b = geo.chainStart[chain + 1],
    s = geo.seg,
    P = (i) => [s[6 * i], s[6 * i + 1], s[6 * i + 2]],
    E = (i) => [s[6 * i + 3], s[6 * i + 4], s[6 * i + 5]],
    n = b - a,
    closed = n > 2 && Math.hypot(...sub(P(a), E(b - 1))) < 1e-4 * (1 + Math.hypot(...P(a)));
  const dir = [],
    L = [];
  for (let i = a; i < b; i++) {
    const d = sub(E(i), P(i));
    L.push(Math.hypot(...d));
    dir.push(norm(d));
  }
  const turn = (i, j) => Math.acos(Math.max(-1, Math.min(1, dot(dir[i], dir[j])))),
    k0 = seg - a,
    nx = (i) => (i + 1 < n ? i + 1 : closed ? 0 : -1),
    pv = (i) => (i > 0 ? i - 1 : closed ? n - 1 : -1);
  const grow = (ok) => {
    const list = [k0];
    for (let i = k0, j; (j = nx(i)) >= 0 && j !== k0 && ok(i, j);) {
      list.push(j);
      i = j;
    }
    if (list.length < n)
      for (let i = k0, j; (j = pv(i)) >= 0 && !list.includes(j) && ok(j, i);) {
        list.unshift(j);
        i = j;
      }
    return list;
  };
  let run = grow((i, j) => turn(i, j) < 0.006);
  const ends = (r) => [P(a + r[0]), E(a + r.at(-1))],
    length = (r) => r.reduce((x, i) => x + L[i], 0);
  const around = [nx(run.at(-1)), pv(run[0])].filter((i) => i >= 0),
    t0 = around.length ? Math.min(...around.map((j) => turn(j === nx(run.at(-1)) ? run.at(-1) : run[0], j))) : 9;
  if (run.length === 1 && t0 < 0.7 && n > 2) {
    // bends steadily, so try a circle
    const arc = grow((i, j) => {
      const t = turn(i, j);
      return t < 0.75 && t > 0.0015 && Math.abs(t / (L[i] + L[j]) - t0 / (L[k0] * 2)) < (t0 / (L[k0] * 2)) * 0.6;
    });
    if (arc.length > 2) {
      const c = fitCircle([...arc.map((i) => P(a + i)), E(a + arc.at(-1))]);
      if (c) {
        const full = closed && arc.length === n;
        const sweep = full ? 2 * Math.PI : arc.reduce((x, i) => x + 2 * Math.asin(Math.min(1, L[i] / (2 * c.r))), 0);
        return { type: 'circle', full, ...c, length: sweep * c.r, segs: arc.map((i) => a + i), sweep, ends: ends(arc) };
      }
    }
    if (n > 3) {
      run = Array.from({ length: n }, (_, i) => i);
      return { type: 'curve', length: length(run), segs: run.map((i) => a + i), ends: ends(run) };
    }
  }
  const [p, q] = ends(run);
  return { type: 'line', length: length(run), segs: run.map((i) => a + i), ends: [p, q], dir: norm(sub(q, p)) };
}
export function fitCircle(p) {
  const n = p.length,
    m = [0, 1, 2].map((k) => p.reduce((a, q) => a + q[k], 0) / n);
  let ax = [0, 0, 0];
  for (let i = 1; i + 1 < n; i++) {
    const c = cross(sub(p[i], p[0]), sub(p[i + 1], p[0]));
    if (dot(c, ax) < 0)
      c.forEach((v, k) => {
        ax[k] -= v;
      });
    else
      c.forEach((v, k) => {
        ax[k] += v;
      });
  }
  if (Math.hypot(...ax) < 1e-12) return null;
  ax = norm(ax);
  const h = Math.abs(ax[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0],
    u = norm(cross(ax, h)),
    v = cross(ax, u),
    s = new Float64Array(9);
  for (const q of p) {
    const d = sub(q, m),
      x = dot(d, u),
      y = dot(d, v),
      r = x * x + y * y;
    s[0]++;
    s[1] += x;
    s[2] += y;
    s[3] += x * x;
    s[4] += y * y;
    s[5] += x * y;
    s[6] += x * r;
    s[7] += y * r;
    s[8] += r;
  }
  const c = circ(s);
  if (!c) return null;
  const o = [0, 1, 2].map((k) => m[k] + u[k] * c[0] + v[k] * c[1]);
  for (const q of p) {
    const d = sub(q, o);
    if (
      Math.abs(dot(d, ax)) > c[2] * 0.01 + 0.01 ||
      Math.abs(Math.hypot(dot(d, u), dot(d, v)) - c[2]) > c[2] * 0.008 + 0.004
    )
      return null;
  }
  return { c: o, r: c[2], axis: ax };
}

// the line a part would naturally turn about or slide along
export function mainAxis(geo) {
  if (geo._axis) return geo._axis;
  const F = geo.faceOf.length < 400000 ? faces(geo) : [],
    g = new Map();
  for (const f of F)
    if (f.type === 'cyl') {
      let a = f.axis;
      const k0 = a.findIndex((v) => Math.abs(v) > 0.5);
      if (a[k0] < 0) a = a.map((v) => -v);
      const d = dot(f.o, a),
        o = [0, 1, 2].map((k) => f.o[k] - a[k] * d),
        k = [...a.map((v) => Math.round(v * 40)), ...o.map((v) => Math.round(v * 5))].join();
      const e = g.get(k) || g.set(k, { w: 0, a, o }).get(k);
      e.w += f.area;
    }
  let best = null;
  for (const e of g.values()) if (!best || e.w > best.w) best = e;
  const b = geo.box,
    c = [0, 1, 2].map((k) => (b[k] + b[k + 3]) / 2),
    s = [0, 1, 2].map((k) => b[k + 3] - b[k]);
  if (best && best.w > geo.area * 0.035) {
    const d = dot(sub(c, best.o), best.a);
    return (geo._axis = { dir: best.a, o: [0, 1, 2].map((k) => best.o[k] + best.a[k] * d), round: true });
  }
  const thin = s.indexOf(Math.min(...s)),
    long = s.indexOf(Math.max(...s)),
    mid = s.slice().sort((x, y) => x - y)[1],
    k = s[long] > mid * 2.4 ? long : thin;
  const dir = [0, 0, 0];
  dir[k] = 1;
  return (geo._axis = { dir, o: c, round: false });
}

// how a part lies flattest: turn matrix and footprint
export function layFlat(geo) {
  if (geo._lay) return geo._lay;
  const F = geo.faceOf.length < 600000 ? faces(geo) : [],
    cand = [],
    seen = new Set();
  const add = (n, w) => {
    const k = n.map((v) => Math.round(v * 60)).join();
    if (seen.has(k)) return;
    seen.add(k);
    cand.push([n, w]);
  };
  const pl = new Map();
  for (const f of F)
    if (f.type === 'plane') {
      const k = f.n.map((v) => Math.round(v * 60)).join(),
        e = pl.get(k) || pl.set(k, { n: f.n, a: 0 }).get(k);
      e.a += f.area;
    }
  for (const e of [...pl.values()].sort((a, b) => b.a - a.a).slice(0, 7)) add(e.n, e.a);
  for (const n of [
    [0, 0, -1],
    [0, 0, 1],
    [0, -1, 0],
    [1, 0, 0],
  ])
    add(n, 0);
  const { pos } = geo,
    nV = pos.length / 3,
    step = Math.max(1, Math.floor(nV / 4000)),
    pts = [];
  for (let i = 0; i < nV; i += step) pts.push([pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]]);
  if (step > 1) {
    const b = geo.box;
    for (let i = 0; i < nV; i++)
      for (let k = 0; k < 3; k++)
        if (pos[3 * i + k] === b[k] || pos[3 * i + k] === b[k + 3]) {
          pts.push([pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]]);
          break;
        }
  }
  let best = null;
  for (const [dn, w] of cand) {
    // dn points down
    const z = dn.map((v) => -v),
      hv = Math.abs(z[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1],
      x = norm(cross(hv, z)),
      y = cross(z, x);
    let lo = Infinity,
      hi = -Infinity;
    const p2 = [];
    for (const p of pts) {
      const d = dot(p, z);
      if (d < lo) lo = d;
      if (d > hi) hi = d;
      p2.push([dot(p, x), dot(p, y)]);
    }
    const r = minRect(p2);
    if (!r) continue;
    const hgt = hi - lo,
      score = hgt - Math.min(0.35 * hgt, 0.25 * Math.sqrt(w)) + (dn[2] < -0.99 ? -hgt * 0.02 : 0);
    if (!best || score < best.score - 1e-6) best = { score, z, x, y, r, lo, hgt };
  }
  const { z, x, y, r, lo, hgt } = best,
    c = Math.cos(r.a),
    s = Math.sin(r.a),
    X = [0, 1, 2].map((k) => x[k] * c + y[k] * s),
    Y = [0, 1, 2].map((k) => -x[k] * s + y[k] * c),
    m = new THREE.Matrix4().set(X[0], X[1], X[2], -r.cx, Y[0], Y[1], Y[2], -r.cy, z[0], z[1], z[2], -lo, 0, 0, 0, 1);
  let w = r.w,
    d = r.h;
  if (d > w) {
    m.premultiply(new THREE.Matrix4().makeRotationZ(-Math.PI / 2));
    [w, d] = [d, w];
  }
  return (geo._lay = { m, w, d, h: hgt });
}
function minRect(p) {
  // smallest box around flat points
  const q = p.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]),
    cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]),
    half = (l) => {
      const h = [];
      for (const v of l) {
        while (h.length > 1 && cr(h.at(-2), h.at(-1), v) <= 1e-9) h.pop();
        h.push(v);
      }
      h.pop();
      return h;
    },
    H = [...half(q), ...half(q.slice().reverse())];
  if (H.length < 2) return null;
  let best = null;
  const tryA = (a) => {
    const c = Math.cos(a),
      s = Math.sin(a);
    let x0 = Infinity,
      x1 = -Infinity,
      y0 = Infinity,
      y1 = -Infinity;
    for (const v of H) {
      const x = v[0] * c + v[1] * s,
        y = -v[0] * s + v[1] * c;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    const A = (x1 - x0) * (y1 - y0);
    if (!best || A < best.A * (best.a === 0 ? 0.97 : 0.998))
      best = { A, a, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
  };
  tryA(0);
  if (H.length < 400)
    for (let i = 0; i < H.length; i++) {
      const a = H[i],
        b = H[(i + 1) % H.length];
      tryA(Math.atan2(b[1] - a[1], b[0] - a[0]));
    }
  return best;
}
void Vector3;
