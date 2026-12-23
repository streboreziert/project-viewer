// Flat shapes: outlines, holes, strokes and text turned into triangles
import earcut from 'earcut';
import HERSHEY from './hershey.js';

// Flat artwork for one board layer: triangles in the board plane, each with a net.
export class Flat {
  constructor() {
    this.p = new Float32Array(8192);
    this.np = 0;
    this.i = new Uint32Array(8192);
    this.ni = 0;
    this.t = new Uint16Array(4096);
    this.nv = 0;
  }
  need(v, ix) {
    if (this.np + v * 2 > this.p.length) {
      const q = new Float32Array(Math.max(this.p.length * 2, this.np + v * 2));
      q.set(this.p);
      this.p = q;
    }
    if (this.nv + v > this.t.length) {
      const q = new Uint16Array(Math.max(this.t.length * 2, this.nv + v));
      q.set(this.t);
      this.t = q;
    }
    if (this.ni + ix > this.i.length) {
      const q = new Uint32Array(Math.max(this.i.length * 2, this.ni + ix));
      q.set(this.i);
      this.i = q;
    }
  }
  v(x, y, net) {
    this.p[this.np++] = x;
    this.p[this.np++] = y;
    this.t[this.nv] = net;
    return this.nv++;
  }
  tri(a, b, c) {
    this.i[this.ni++] = a;
    this.i[this.ni++] = b;
    this.i[this.ni++] = c;
  }
  convex(pts, net = 0) {
    const n = pts.length / 2;
    if (n < 3) return;
    this.need(n, (n - 2) * 3);
    const b = this.nv;
    for (let k = 0; k < n; k++) this.v(pts[2 * k], pts[2 * k + 1], net);
    for (let k = 2; k < n; k++) this.tri(b, b + k - 1, b + k);
  }
  poly(pts, net = 0, holes = null) {
    if (pts.length < 6) return;
    let data = pts,
      hi;
    if (holes?.length) {
      hi = [];
      data = Array.from(pts);
      for (const h of holes) {
        hi.push(data.length / 2);
        for (const q of h) data.push(q);
      }
    }
    const t = earcut(data, hi, 2);
    if (!t.length) return;
    const n = data.length / 2;
    this.need(n, t.length);
    const b = this.nv;
    for (let k = 0; k < n; k++) this.v(data[2 * k], data[2 * k + 1], net);
    for (let k = 0; k < t.length; k++) this.i[this.ni++] = b + t[k];
  }
  disc(x, y, r, net = 0) {
    this.convex(circle(x, y, r), net);
  }
  ring(x, y, ri, ro, net = 0) {
    const n = segs(ro);
    this.need(n * 2, n * 6);
    const b = this.nv;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2,
        c = Math.cos(a),
        s = Math.sin(a);
      this.v(x + c * ro, y + s * ro, net);
      this.v(x + c * ri, y + s * ri, net);
    }
    for (let k = 0; k < n; k++) {
      const a = b + 2 * k,
        d = b + 2 * ((k + 1) % n);
      this.tri(a, d, a + 1);
      this.tri(d, d + 1, a + 1);
    }
  }
  line(x1, y1, x2, y2, w, net = 0) {
    const r = w / 2,
      dx = x2 - x1,
      dy = y2 - y1,
      l = Math.hypot(dx, dy);
    if (l < 1e-6) return this.disc(x1, y1, r, net);
    const h = Math.max(3, segs(r) >> 1),
      a = Math.atan2(dy, dx),
      pts = [];
    for (let k = 0; k <= h; k++) {
      const t = a + Math.PI / 2 + (k / h) * Math.PI;
      pts.push(x1 + Math.cos(t) * r, y1 + Math.sin(t) * r);
    }
    for (let k = 0; k <= h; k++) {
      const t = a - Math.PI / 2 + (k / h) * Math.PI;
      pts.push(x2 + Math.cos(t) * r, y2 + Math.sin(t) * r);
    }
    this.convex(pts, net);
  }
  // one ribbon for gentle bends, round joints only at real corners and ends
  path(pts, w, net = 0, closed = false) {
    const q = [];
    for (let k = 0; k < pts.length; k += 2)
      if (!q.length || Math.abs(pts[k] - q[q.length - 2]) > 1e-5 || Math.abs(pts[k + 1] - q[q.length - 1]) > 1e-5)
        q.push(pts[k], pts[k + 1]);
    if (closed && q.length > 4 && (Math.abs(q[0] - q[q.length - 2]) > 1e-5 || Math.abs(q[1] - q[q.length - 1]) > 1e-5))
      q.push(q[0], q[1]);
    const n = q.length / 2,
      r = w / 2;
    if (n < 2) {
      if (n) this.disc(q[0], q[1], r, net);
      return;
    }
    const loop = closed || (n > 3 && Math.abs(q[0] - q[2 * n - 2]) < 1e-5 && Math.abs(q[1] - q[2 * n - 1]) < 1e-5);
    const dx = [],
      dy = [];
    for (let k = 0; k < n - 1; k++) {
      const x = q[2 * k + 2] - q[2 * k],
        y = q[2 * k + 3] - q[2 * k + 1],
        l = Math.hypot(x, y) || 1;
      dx.push(x / l);
      dy.push(y / l);
    }
    const cap = (k, i, s) => {
      const h = Math.max(2, segs(r) >> 1),
        a = Math.atan2(dy[i] * s, dx[i] * s),
        o = [];
      for (let j = 0; j <= h; j++) {
        const t = a + Math.PI / 2 + (j / h) * Math.PI;
        o.push(q[2 * k] + Math.cos(t) * r, q[2 * k + 1] + Math.sin(t) * r);
      }
      this.convex(o, net);
    };
    this.need(4 * n, 6 * n);
    const pair = (k, i, j) => {
      let nx = -(dy[i] + dy[j]),
        ny = dx[i] + dx[j];
      const l = Math.hypot(nx, ny) || 1;
      nx /= l;
      ny /= l;
      const c = Math.max(0.5, nx * -dy[i] + ny * dx[i]),
        m = r / c;
      const a = this.v(q[2 * k] + nx * m, q[2 * k + 1] + ny * m, net);
      this.v(q[2 * k] - nx * m, q[2 * k + 1] - ny * m, net);
      return a;
    };
    const soft = (i, j) => dx[i] * dx[j] + dy[i] * dy[j] > 0.8;
    const wrap = loop && soft(n - 2, 0);
    let prev = wrap ? pair(0, n - 2, 0) : (cap(0, 0, 1), this.need(4 * n, 6 * n), pair(0, 0, 0));
    for (let k = 0; k < n - 1; k++) {
      const last = k === n - 2;
      this.need(8, 12);
      let cur;
      if (last) cur = wrap ? pair(n - 1, n - 2, 0) : pair(n - 1, k, k);
      else if (soft(k, k + 1)) cur = pair(k + 1, k, k + 1);
      else cur = pair(k + 1, k, k);
      this.tri(prev, prev + 1, cur + 1);
      this.tri(prev, cur + 1, cur);
      if (last) {
        if (!wrap) cap(n - 1, k, -1);
      } else if (!soft(k, k + 1)) {
        cap(k + 1, k, -1);
        this.need(8, 12);
        prev = pair(k + 1, k + 1, k + 1);
        continue;
      }
      prev = cur;
    }
  }
  done() {
    for (let k = 0; k < this.ni; k += 3) {
      const a = 2 * this.i[k],
        b = 2 * this.i[k + 1],
        c = 2 * this.i[k + 2],
        p = this.p;
      if ((p[b] - p[a]) * (p[c + 1] - p[a + 1]) - (p[b + 1] - p[a + 1]) * (p[c] - p[a]) < 0) {
        const q = this.i[k + 1];
        this.i[k + 1] = this.i[k + 2];
        this.i[k + 2] = q;
      }
    }
    return { pos: this.p.slice(0, this.np), idx: this.i.slice(0, this.ni), net: this.t.slice(0, this.nv) };
  }
  get empty() {
    return !this.ni;
  }
}

export const segs = (r) =>
  Math.max(8, Math.min(72, Math.ceil(Math.PI / Math.acos(Math.max(0.5, 1 - 0.006 / Math.max(r, 0.012)))) & ~1));
export function circle(x, y, r, n = segs(r)) {
  const o = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    o.push(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  return o;
}
export function arcPts(cx, cy, r, a0, sweep) {
  const n = Math.max(2, Math.ceil((Math.abs(sweep) / (Math.PI * 2)) * segs(r) * 1.4)),
    o = [];
  for (let k = 0; k <= n; k++) {
    const a = a0 + (sweep * k) / n;
    o.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  return o;
}
export function arc3(s, m, e) {
  // through three points
  const [ax, ay] = s,
    [bx, by] = m,
    [cx, cy] = e,
    d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-9) return [ax, ay, cx, cy];
  const A = ax * ax + ay * ay,
    B = bx * bx + by * by,
    C = cx * cx + cy * cy,
    ux = (A * (by - cy) + B * (cy - ay) + C * (ay - by)) / d,
    uy = (A * (cx - bx) + B * (ax - cx) + C * (bx - ax)) / d;
  const r = Math.hypot(ax - ux, ay - uy),
    a0 = Math.atan2(ay - uy, ax - ux),
    a1 = Math.atan2(cy - uy, cx - ux),
    T = Math.PI * 2,
    cr = (bx - ax) * (cy - by) - (by - ay) * (cx - bx);
  let sw = a1 - a0;
  if (cr > 0) {
    while (sw <= 0) sw += T;
  } else {
    while (sw >= 0) sw -= T;
  }
  const p = arcPts(ux, uy, r, a0, sw);
  p[0] = ax;
  p[1] = ay;
  p[p.length - 2] = cx;
  p[p.length - 1] = cy;
  return p;
}
export function bezier(p, n = 24) {
  const o = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n,
      u = 1 - t,
      a = u * u * u,
      b = 3 * u * u * t,
      c = 3 * u * t * t,
      d = t * t * t;
    o.push(
      a * p[0][0] + b * p[1][0] + c * p[2][0] + d * p[3][0],
      a * p[0][1] + b * p[1][1] + c * p[2][1] + d * p[3][1],
    );
  }
  return o;
}

// ---- lettering ----
const MARKS = {
  '\u0304': [[-4, -5, 4, -5]],
  '\u030c': [[-3, -7, 0, -4, 3, -7]],
  '\u0327': [[0, 24, 0, 27, -2, 29]],
  '\u0326': [[0, 25, -1, 29]],
  '\u0301': [[-1, -3, 2, -7]],
  '\u0300': [[1, -3, -2, -7]],
  '\u0308': [
    [-3, -5, -3, -4],
    [3, -5, 3, -4],
  ],
  '\u0307': [[0, -5, 0, -4]],
  '\u0303': [[-4, -4, -1, -6, 1, -4, 4, -6]],
  '\u0302': [[-3, -4, 0, -7, 3, -4]],
  '\u030a': [[-2, -5, 0, -7, 2, -5, 0, -3, -2, -5]],
};
const EXTRA = {
  '°': [10, [[3, 3, 5, 1, 7, 3, 5, 5, 3, 3]]],
  µ: [
    20,
    [
      [4, 8, 4, 29],
      [4, 18, 5, 21, 7, 22, 10, 22, 12, 21, 15, 18],
      [15, 8, 15, 22],
    ],
  ],
  μ: [
    20,
    [
      [4, 8, 4, 29],
      [4, 18, 5, 21, 7, 22, 10, 22, 12, 21, 15, 18],
      [15, 8, 15, 22],
    ],
  ],
  Ω: [22, [[3, 22, 8, 22, 5, 16, 4, 10, 6, 4, 11, 1, 16, 4, 18, 10, 17, 16, 14, 22, 19, 22]]],
  '±': [
    26,
    [
      [13, 4, 13, 17],
      [5, 11, 21, 11],
      [5, 22, 21, 22],
    ],
  ],
  '×': [
    22,
    [
      [4, 6, 18, 20],
      [18, 6, 4, 20],
    ],
  ],
  '·': [10, [[5, 12, 5, 13]]],
  '•': [10, [[4, 12, 6, 12, 6, 14, 4, 14, 4, 12]]],
  '–': [22, [[3, 13, 19, 13]]],
  '—': [30, [[3, 13, 27, 13]]],
  '’': [8, [[5, 1, 3, 6]]],
  '©': [
    22,
    [
      [11, 1, 5, 3, 2, 8, 2, 14, 5, 19, 11, 22, 17, 19, 20, 14, 20, 8, 17, 3, 11, 1],
      [15, 8, 11, 6, 8, 8, 7, 11, 8, 15, 11, 17, 15, 15],
    ],
  ],
};
function glyph(ch) {
  if (EXTRA[ch]) return EXTRA[ch];
  const c = ch.charCodeAt(0);
  if (c > 32 && c < 127) return HERSHEY[c - 33];
  const d = ch.normalize('NFD');
  if (d.length > 1) {
    const b = glyph(d[0]);
    if (!b) return null;
    const st = [...b[1]];
    const low = /[a-z]/.test(d[0]) && !/[bdfhklt]/.test(d[0]);
    for (const m of d.slice(1))
      for (const s of MARKS[m] || []) st.push(s.map((v, k) => (k & 1 ? v + (low && v < 8 ? 7 : 0) : v + b[0] / 2)));
    return [b[0], st];
  }
  return null;
}
export function textWidth(s, w) {
  let x = 0;
  for (const ch of s) x += ch === ' ' ? 13 : (glyph(ch) || HERSHEY[30])[0];
  return (x / 21) * w;
}

// o = { x, y, rot (rad), w, h, thick, h: -1|0|1, v: -1|0|1, mirror, bold }
export function drawText(out, str, o, net = 0) {
  const lines = String(str).split('\n'),
    k = o.size / 21,
    kx = (o.width || o.size) / 21,
    pitch = o.size * 1.62,
    total = (lines.length - 1) * pitch;
  let y0 = o.va < 0 ? o.size : o.va > 0 ? -total : o.size / 2 - total / 2; // baseline of the first line, y down
  const c = Math.cos(o.rot),
    s = Math.sin(o.rot),
    m = o.mirror ? -1 : 1;
  const put = (x, y) => {
    const px = m * x,
      py = -y;
    return [o.x + px * c - py * s, o.y + px * s + py * c];
  };
  for (let ln of lines) {
    const bars = [];
    let clean = '';
    for (let i = 0; i < ln.length; i++) {
      if (/[~_^]/.test(ln[i]) && ln[i + 1] === '{') {
        const e = ln.indexOf('}', i);
        if (e > 0) {
          if (ln[i] === '~') bars.push([clean.length, clean.length + e - i - 2]);
          clean += ln.slice(i + 2, e);
          i = e;
          continue;
        }
      }
      clean += ln[i];
    }
    const W = textWidth(clean, 21) * kx,
      at = [];
    let x = o.ha < 0 ? 0 : o.ha > 0 ? -W : -W / 2;
    for (const ch of clean) {
      at.push(x);
      if (ch === ' ') {
        x += 13 * kx;
        continue;
      }
      const g = glyph(ch) || HERSHEY[30];
      for (const st of g[1]) {
        const pl = [];
        for (let q = 0; q < st.length; q += 2) pl.push(...put(x + st[q] * kx, y0 + (st[q + 1] - 22) * k));
        out.path(pl, o.thick, net);
      }
      x += g[0] * kx;
    }
    at.push(x);
    for (const [a, b] of bars) {
      const p = put(at[a] + kx, y0 - 26 * k),
        z = put(at[b] - kx, y0 - 26 * k);
      out.line(p[0], p[1], z[0], z[1], o.thick, net);
    }
    y0 += pitch;
  }
}

// ---- outlines ----
export function chainLoops(paths, tol = 0.02) {
  const left = paths.filter((p) => p.length >= 4).map((p) => Array.from(p)),
    loops = [],
    open = [];
  const near = (ax, ay, bx, by, t) => Math.abs(ax - bx) < t && Math.abs(ay - by) < t;
  while (left.length) {
    let cur = left.pop();
    for (let grew = true; grew && !(cur.length > 4 && near(cur[0], cur[1], cur.at(-2), cur.at(-1), tol));) {
      grew = false;
      let best = -1,
        rev = false,
        bd = tol * 8;
      const ex = cur.at(-2),
        ey = cur.at(-1);
      for (let i = 0; i < left.length; i++) {
        const p = left[i],
          a = Math.hypot(p[0] - ex, p[1] - ey),
          b = Math.hypot(p.at(-2) - ex, p.at(-1) - ey);
        if (a < bd) {
          bd = a;
          best = i;
          rev = false;
        }
        if (b < bd) {
          bd = b;
          best = i;
          rev = true;
        }
      }
      if (best >= 0) {
        const p = left.splice(best, 1)[0];
        if (rev) for (let k = p.length - 4; k >= 0; k -= 2) cur.push(p[k], p[k + 1]);
        else for (let k = 2; k < p.length; k++) cur.push(p[k]);
        grew = true;
      }
    }
    if (cur.length > 6 && near(cur[0], cur[1], cur.at(-2), cur.at(-1), tol * 8)) {
      cur.length -= 2;
      loops.push(cur);
    } else open.push(cur);
  }
  return { loops, open };
}
export const areaOf = (p) => {
  let a = 0;
  for (let i = 0, n = p.length; i < n; i += 2) {
    const j = (i + 2) % n;
    a += p[i] * p[j + 1] - p[j] * p[i + 1];
  }
  return a / 2;
};
export const inside = (p, x, y) => {
  let c = false;
  for (let i = 0, n = p.length, j = n - 2; i < n; j = i, i += 2)
    if (p[i + 1] > y !== p[j + 1] > y && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) c = !c;
  return c;
};
// sort loops into plates with cutouts
export function nest(loops) {
  const L = loops
      .map((p) => ({ p, a: Math.abs(areaOf(p)) }))
      .filter((l) => l.a > 1e-6)
      .sort((a, b) => b.a - a.a),
    out = [];
  L.forEach((l, i) => {
    let d = 0,
      host = null;
    for (let j = i - 1; j >= 0; j--)
      if (inside(L[j].p, l.p[0], l.p[1])) {
        d++;
        if (!host) host = L[j];
      }
    l.d = d;
    l.host = host;
    if (d % 2 === 0) {
      l.plate = { outer: l.p, holes: [] };
      out.push(l.plate);
    } else host?.plate?.holes.push(l.p);
  });
  return out;
}

// a solid plate with cutouts, as triangles with one id per face
export function extrude(plates, z0, z1) {
  const pos = [],
    nor = [],
    idx = [],
    faceOf = [];
  let f = 0;
  const topFaces = [];
  for (const { outer, holes } of plates) {
    const data = Array.from(outer),
      hi = [];
    for (const h of holes) {
      hi.push(data.length / 2);
      for (const q of h) data.push(q);
    }
    const t = earcut(data, hi, 2),
      n = data.length / 2;
    for (const [z, s] of [
      [z1, 1],
      [z0, -1],
    ]) {
      const b = pos.length / 3;
      for (let i = 0; i < n; i++) {
        pos.push(data[2 * i], data[2 * i + 1], z);
        nor.push(0, 0, s);
      }
      for (let i = 0; i < t.length; i += 3) {
        const [p, q, r] = [t[i], t[i + 1], t[i + 2]],
          cr =
            (data[2 * q] - data[2 * p]) * (data[2 * r + 1] - data[2 * p + 1]) -
            (data[2 * q + 1] - data[2 * p + 1]) * (data[2 * r] - data[2 * p]);
        if (cr * s > 0) idx.push(b + p, b + q, b + r);
        else idx.push(b + p, b + r, b + q);
        faceOf.push(f);
      }
      f++;
    }
    topFaces.push({ data: new Float32Array(data), idx: new Uint32Array(t) });
    for (const [ring, sign] of [
      [outer, areaOf(outer) > 0 ? 1 : -1],
      ...holes.map((h) => [h, areaOf(h) > 0 ? -1 : 1]),
    ]) {
      const m = ring.length / 2,
        dir = [];
      for (let i = 0; i < m; i++) {
        const j = (i + 1) % m,
          dx = ring[2 * j] - ring[2 * i],
          dy = ring[2 * j + 1] - ring[2 * i + 1],
          l = Math.hypot(dx, dy) || 1;
        dir.push([(dy / l) * sign, (-dx / l) * sign]);
      }
      let start = 0;
      for (let i = 0; i < m; i++) {
        const a = dir[(i + m - 1) % m],
          b = dir[i];
        if (a[0] * b[0] + a[1] * b[1] < 0.9) {
          start = i;
          break;
        }
      }
      for (let q = 0; q < m; q++) {
        const i = (start + q) % m,
          j = (i + 1) % m,
          a = dir[(i + m - 1) % m],
          b = dir[i],
          c = dir[j];
        const smooth0 = a[0] * b[0] + a[1] * b[1] > 0.9,
          smooth1 = c[0] * b[0] + c[1] * b[1] > 0.9;
        if (q && !smooth0) f++;
        const n0 = smooth0 ? [a[0] + b[0], a[1] + b[1]] : b,
          n1 = smooth1 ? [c[0] + b[0], c[1] + b[1]] : b,
          l0 = Math.hypot(...n0) || 1,
          l1 = Math.hypot(...n1) || 1,
          v = pos.length / 3;
        pos.push(
          ring[2 * i],
          ring[2 * i + 1],
          z0,
          ring[2 * j],
          ring[2 * j + 1],
          z0,
          ring[2 * j],
          ring[2 * j + 1],
          z1,
          ring[2 * i],
          ring[2 * i + 1],
          z1,
        );
        nor.push(
          n0[0] / l0,
          n0[1] / l0,
          0,
          n1[0] / l1,
          n1[1] / l1,
          0,
          n1[0] / l1,
          n1[1] / l1,
          0,
          n0[0] / l0,
          n0[1] / l0,
          0,
        );
        if (sign > 0) idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
        else idx.push(v, v + 2, v + 1, v, v + 3, v + 2);
        faceOf.push(f, f);
      }
      f++;
    }
  }
  return {
    raw: {
      pos: new Float32Array(pos),
      nor: new Float32Array(nor),
      idx: new Uint32Array(idx),
      faceOf: new Uint32Array(faceOf),
    },
    faces: topFaces,
  };
}
