// DXF outlines and G code paths
import { chainLoops, nest, extrude, arcPts, areaOf, Flat, drawText } from './flat.js';
import { DocBuilder } from './geom.js';
const T = Math.PI / 180;

// ---- DXF ----
export function readDxf(bytes, name, opts = {}) {
  const s = new TextDecoder('utf-8').decode(bytes);
  if (/^AutoCAD Binary DXF/.test(s)) throw new Error('BINARY_DXF');
  const ln = s.split(/\r?\n/),
    pairs = [];
  for (let i = 0; i + 1 < ln.length; i += 2) pairs.push([+ln[i], ln[i + 1].trim()]);
  let units = 0,
    metric = 1;
  const blocks = new Map(),
    ents = [];
  let i = 0;
  const entity = () => {
    const e = { t: pairs[i][1], c: [], layer: '0' };
    i++;
    while (i < pairs.length && pairs[i][0] !== 0) {
      const [c, v] = pairs[i];
      if (c === 8) e.layer = v;
      e.c.push([c, v]);
      i++;
    }
    return e;
  };
  const g = (e, c, d = 0) => {
      const q = e.c.find((p) => p[0] === c);
      return q ? +q[1] : d;
    },
    gs = (e, c) => e.c.find((p) => p[0] === c)?.[1] ?? '';
  let sec = '',
    blk = null;
  while (i < pairs.length) {
    const [c, v] = pairs[i];
    if (c === 0 && v === 'SECTION') {
      sec = pairs[i + 1]?.[1];
      i += 2;
      continue;
    }
    if (c === 0 && v === 'ENDSEC') {
      sec = '';
      i++;
      continue;
    }
    if (sec === 'HEADER' && c === 9 && v === '$INSUNITS') {
      units = +pairs[i + 1][1];
      i += 2;
      continue;
    }
    if (sec === 'HEADER' && c === 9 && v === '$MEASUREMENT') {
      metric = +pairs[i + 1][1];
      i += 2;
      continue;
    }
    if (c === 0 && (sec === 'ENTITIES' || sec === 'BLOCKS')) {
      if (v === 'BLOCK') {
        const e = entity();
        blk = { x: g(e, 10), y: g(e, 20), e: [] };
        blocks.set(gs(e, 2), blk);
        continue;
      }
      if (v === 'ENDBLK') {
        entity();
        blk = null;
        continue;
      }
      (blk && sec === 'BLOCKS' ? blk.e : ents).push(entity());
      continue;
    }
    i++;
  }
  const k = opts.scale || { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000 }[units] || (metric === 0 ? 25.4 : 1);
  const paths = [],
    texts = [];
  const bulge = (x1, y1, x2, y2, b) => {
    const a = 4 * Math.atan(b),
      d = Math.hypot(x2 - x1, y2 - y1),
      r = d / 2 / Math.sin(a / 2),
      mx = (x1 + x2) / 2,
      my = (y1 + y2) / 2,
      h = r * Math.cos(a / 2),
      nx = -(y2 - y1) / d,
      ny = (x2 - x1) / d,
      cx = mx + nx * h,
      cy = my + ny * h;
    return arcPts(cx, cy, Math.abs(r), Math.atan2(y1 - cy, x1 - cx), a).slice(2);
  };
  const spline = (e) => {
    const deg = g(e, 71, 3),
      kn = e.c.filter((p) => p[0] === 40).map((p) => +p[1]),
      cx = e.c.filter((p) => p[0] === 10).map((p) => +p[1]),
      cy = e.c.filter((p) => p[0] === 20).map((p) => +p[1]),
      wt = e.c.filter((p) => p[0] === 41).map((p) => +p[1]),
      n = cx.length;
    if (n < 2) {
      const fx = e.c.filter((p) => p[0] === 11).map((p) => +p[1]),
        fy = e.c.filter((p) => p[0] === 21).map((p) => +p[1]);
      return fx.flatMap((x, j) => [x, fy[j]]);
    }
    if (kn.length < n + deg + 1) return cx.flatMap((x, j) => [x, cy[j]]);
    const o = [],
      a = kn[deg],
      b = kn[n],
      N = Math.max(16, n * 8);
    for (let q = 0; q <= N; q++) {
      let u = a + ((b - a) * q) / N;
      let m = deg;
      while (m < n - 1 && u >= kn[m + 1]) m++;
      const d = [];
      for (let j = 0; j <= deg; j++) {
        const w = wt[j + m - deg] || 1;
        d.push([cx[j + m - deg] * w, cy[j + m - deg] * w, w]);
      }
      for (let r = 1; r <= deg; r++)
        for (let j = deg; j >= r; j--) {
          const den = kn[j + 1 + m - r] - kn[j + m - deg],
            al = den ? (u - kn[j + m - deg]) / den : 0;
          for (let z = 0; z < 3; z++) d[j][z] = (1 - al) * d[j - 1][z] + al * d[j][z];
        }
      o.push(d[deg][0] / d[deg][2], d[deg][1] / d[deg][2]);
    }
    return o;
  };
  const walk = (list, M, depth) => {
    const P = (p) => {
      const o = [];
      for (let q = 0; q < p.length; q += 2)
        o.push((M[0] * p[q] + M[2] * p[q + 1] + M[4]) * k, (M[1] * p[q] + M[3] * p[q + 1] + M[5]) * k);
      return o;
    };
    for (let j = 0; j < list.length; j++) {
      const e = list[j];
      let p = null,
        closed = false;
      const flip = g(e, 230, 1) < 0;
      if (e.t === 'LINE') p = [g(e, 10), g(e, 20), g(e, 11), g(e, 21)];
      else if (e.t === 'CIRCLE') {
        p = arcPts(g(e, 10), g(e, 20), g(e, 40), 0, 2 * Math.PI);
        closed = true;
      } else if (e.t === 'ARC') {
        let a = g(e, 50),
          b = g(e, 51);
        if (b <= a) b += 360;
        p = arcPts(g(e, 10), g(e, 20), g(e, 40), a * T, (b - a) * T);
      } else if (e.t === 'ELLIPSE') {
        const cx = g(e, 10),
          cy = g(e, 20),
          ax = g(e, 11),
          ay = g(e, 21),
          r = g(e, 40, 1);
        let a = g(e, 41),
          b = g(e, 42, 6.283185);
        if (b <= a) b += 2 * Math.PI;
        p = [];
        for (let q = 0; q <= 64; q++) {
          const t = a + ((b - a) * q) / 64;
          p.push(cx + ax * Math.cos(t) - ay * r * Math.sin(t), cy + ay * Math.cos(t) + ax * r * Math.sin(t));
        }
      } else if (e.t === 'SPLINE') p = spline(e);
      else if (e.t === 'LWPOLYLINE') {
        const v = [];
        for (const [c, w] of e.c) {
          if (c === 10) v.push([+w, 0, 0]);
          else if (c === 20 && v.length) v.at(-1)[1] = +w;
          else if (c === 42 && v.length) v.at(-1)[2] = +w;
        }
        closed = !!(g(e, 70) & 1);
        p = join(v, closed);
      } else if (e.t === 'POLYLINE') {
        const v = [];
        while (list[j + 1]?.t === 'VERTEX') {
          j++;
          v.push([g(list[j], 10), g(list[j], 20), g(list[j], 42)]);
        }
        if (list[j + 1]?.t === 'SEQEND') j++;
        closed = !!(g(e, 70) & 1);
        p = join(v, closed);
      } else if (e.t === 'SOLID') {
        p = [g(e, 10), g(e, 20), g(e, 11), g(e, 21), g(e, 13), g(e, 23), g(e, 12), g(e, 22), g(e, 10), g(e, 20)];
      } else if (e.t === 'INSERT' || e.t === 'DIMENSION') {
        const b = blocks.get(gs(e, 2));
        if (!b || depth > 8) continue;
        const sx = e.t === 'INSERT' ? g(e, 41, 1) : 1,
          sy = e.t === 'INSERT' ? g(e, 42, 1) : 1,
          a = e.t === 'INSERT' ? g(e, 50) * T : 0,
          c = Math.cos(a),
          q = Math.sin(a),
          ix = e.t === 'INSERT' ? g(e, 10) : 0,
          iy = e.t === 'INSERT' ? g(e, 20) : 0,
          m = [c * sx, q * sx, -q * sy, c * sy];
        const tx = ix - (m[0] * b.x + m[2] * b.y),
          ty = iy - (m[1] * b.x + m[3] * b.y);
        walk(
          b.e,
          [
            M[0] * m[0] + M[2] * m[1],
            M[1] * m[0] + M[3] * m[1],
            M[0] * m[2] + M[2] * m[3],
            M[1] * m[2] + M[3] * m[3],
            M[0] * tx + M[2] * ty + M[4],
            M[1] * tx + M[3] * ty + M[5],
          ],
          depth + 1,
        );
        continue;
      } else if (e.t === 'TEXT' || e.t === 'MTEXT') {
        const st = (
          e.c
            .filter((q) => q[0] === 3)
            .map((q) => q[1])
            .join('') + gs(e, 1)
        )
          .replace(/\\P/g, '\n')
          .replace(/\\[A-Za-z][^;\\{}]*;/g, '')
          .replace(/[{}]/g, '')
          .replace(/%%[cC]/g, 'Ø')
          .replace(/%%[dD]/g, '°')
          .replace(/%%[pP]/g, '±');
        const at = P([g(e, 10), g(e, 20)]);
        texts.push({
          s: st,
          x: at[0],
          y: at[1],
          h: g(e, 40, 2.5) * k * Math.hypot(M[0], M[1]),
          r: g(e, 50) * T + Math.atan2(M[1], M[0]),
          m: e.t === 'MTEXT' ? g(e, 71, 1) : 0,
          layer: e.layer,
        });
        continue;
      }
      if (!p || p.length < 4) continue;
      if (flip) for (let q = 0; q < p.length; q += 2) p[q] = -p[q];
      const o = P(p);
      if (closed && (Math.abs(o[0] - o.at(-2)) > 1e-6 || Math.abs(o[1] - o.at(-1)) > 1e-6)) o.push(o[0], o[1]);
      paths.push({ p: o, layer: e.layer });
    }
  };
  const join = (v, closed) => {
    if (!v.length) return [];
    const o = [v[0][0], v[0][1]],
      n = v.length;
    for (let q = 0; q < (closed ? n : n - 1); q++) {
      const a = v[q],
        b = v[(q + 1) % n];
      if (a[2]) o.push(...bulge(a[0], a[1], b[0], b[1], a[2]));
      else o.push(b[0], b[1]);
    }
    return o;
  };
  walk(ents, [1, 0, 0, 1, 0, 0], 0);
  if (!paths.length) throw new Error('EMPTY_DRAWING');
  const bb = [1e9, 1e9, -1e9, -1e9];
  for (const { p } of paths)
    for (let q = 0; q < p.length; q += 2) {
      bb[0] = Math.min(bb[0], p[q]);
      bb[1] = Math.min(bb[1], p[q + 1]);
      bb[2] = Math.max(bb[2], p[q]);
      bb[3] = Math.max(bb[3], p[q + 1]);
    }
  const ox = (bb[0] + bb[2]) / 2,
    oy = (bb[1] + bb[3]) / 2,
    W = bb[2] - bb[0],
    H = bb[3] - bb[1];
  for (const { p } of paths)
    for (let q = 0; q < p.length; q += 2) {
      p[q] -= ox;
      p[q + 1] -= oy;
    }
  const len = (p) => {
    let l = 0;
    for (let q = 2; q < p.length; q += 2) l += Math.hypot(p[q] - p[q - 2], p[q + 1] - p[q - 1]);
    return l;
  };
  const D = new DocBuilder(name, 'dxf'),
    base = name
      .split('/')
      .pop()
      .replace(/\.[^.]+$/, '');
  const { loops, open } =
    paths.length < 6000
      ? chainLoops(
          paths.map((p) => p.p),
          Math.max(0.01, Math.hypot(W, H) * 1e-5),
        )
      : { loops: [], open: paths.map((p) => p.p) };
  const total = paths.reduce((a, p) => a + len(p.p), 0),
    openL = open.reduce((a, p) => a + len(p), 0),
    plates = nest(loops),
    big = plates.length
      ? plates.map((p) => {
          let a = [1e9, 1e9, -1e9, -1e9];
          for (let q = 0; q < p.outer.length; q += 2) {
            a[0] = Math.min(a[0], p.outer[q]);
            a[1] = Math.min(a[1], p.outer[q + 1]);
            a[2] = Math.max(a[2], p.outer[q]);
            a[3] = Math.max(a[3], p.outer[q + 1]);
          }
          return [(a[2] - a[0]) / (W || 1), (a[3] - a[1]) / (H || 1)];
        })
      : [];
  const plate =
    plates.length &&
    openL < total * 0.3 &&
    plates.length < 60 &&
    (big[0][0] > 0.4 || big[0][1] > 0.4 || plates.length < 12);
  const seg = (list) => {
    let n = 0;
    for (const p of list) n += p.length / 2 - 1;
    const o = new Float32Array(n * 6);
    let a = 0;
    for (const p of list)
      for (let q = 2; q < p.length; q += 2) {
        o[a++] = p[q - 2];
        o[a++] = p[q - 1];
        o[a++] = 0;
        o[a++] = p[q];
        o[a++] = p[q + 1];
        o[a++] = 0;
      }
    return o;
  };
  if (plate) {
    const th =
        opts.thickness ||
        +(
          base.match(/(\d+(?:\.\d+)?)\s?mm(?![a-z])/i)?.[1] && [...base.matchAll(/(\d+(?:\.\d+)?)\s?mm/gi)].at(-1)[1]
        ) ||
        2,
      t = th > 0 && th <= 60 ? th : 2;
    plates
      .sort((a, b) => Math.abs(areaOf(b.outer)) - Math.abs(areaOf(a.outer)))
      .forEach((p, q) =>
        D.addRaw(extrude([p], 0, t).raw, {
          name: plates.length > 1 ? `${base} ${q + 1}` : base,
          path: [],
          color: null,
        }),
      );
    D.doc.plate = { t };
    if (open.length) D.doc.lines = [{ name: 'Open lines', seg: seg(open) }];
  } else {
    const by = new Map();
    for (const p of paths) (by.get(p.layer) || by.set(p.layer, []).get(p.layer)).push(p.p);
    D.doc.lines = [...by].map(([n, l]) => ({ name: n, seg: seg(l) }));
  }
  if (texts.length) {
    const F = new Flat();
    for (const t of texts.slice(0, 4000))
      drawText(F, t.s, {
        x: t.x - ox,
        y: t.y - oy,
        rot: t.r,
        size: t.h * 0.72,
        thick: t.h * 0.07,
        ha: t.m ? (t.m % 3 === 1 ? -1 : t.m % 3 === 0 ? 1 : 0) : -1,
        va: t.m ? (t.m <= 3 ? -1 : t.m >= 7 ? 1 : 0) : 1,
        mirror: false,
      });
    const o = F.done();
    D.doc.ink = { pos: o.pos, idx: o.idx };
  }
  D.doc.flat = [W, H];
  return D.doc;
}

// ---- toolpaths ----
const KIND = [
  [/outer.?wall|external.?perim|WALL-OUTER/i, [224, 118, 62], 'Outer wall'],
  [/inner.?wall|perimeter|WALL-INNER/i, [214, 176, 92], 'Inner wall'],
  [/overhang|bridge/i, [92, 150, 220], 'Bridge'],
  [/top.?surface|solid|skin|bottom/i, [122, 170, 128], 'Solid fill'],
  [/infill|fill/i, [148, 98, 86], 'Infill'],
  [/support/i, [110, 118, 126], 'Support'],
  [/skirt|brim|prime|purge|wipe/i, [90, 140, 140], 'Brim and purge'],
];
// what the slicer wrote about time and filament, else the time from the feed rates
function told(s, sec) {
  const t = s.match(
      /;\s*(?:total estimated time|estimated printing time(?:\s*\([^)]*\))?|model printing time)\s*[:=]\s*((?:\d+\s*[dhms]\s*)+)/i,
    ),
    q = s.match(/^;\s*(?:TIME|PRINT\.TIME)\s*:\s*(\d+)/im),
    all = [...s.matchAll(/;\s*(?:total estimated time)\s*[:=]\s*((?:\d+\s*[dhms]\s*)+)/gi)].pop() || t,
    g = s.match(/;\s*(?:total )?filament (?:used|weight)\s*\[g\]\s*[:=]\s*([\d.]+(?:\s*,\s*[\d.]+)*)/i),
    u = { d: 86400, h: 3600, m: 60, s: 1 };
  let out = sec,
    real = false;
  if (all) {
    out = [...all[1].matchAll(/(\d+)\s*([dhms])/gi)].reduce((a, m) => a + m[1] * u[m[2].toLowerCase()], 0);
    real = true;
  } else if (q) {
    out = +q[1];
    real = true;
  }
  return { sec: out, real, gram: g ? g[1].split(',').reduce((a, v) => a + +v, 0) : 0 };
}
export function readGcode(bytes, name) {
  const s = new TextDecoder().decode(bytes);
  let x = 0,
    y = 0,
    z = 0,
    e = 0,
    abs = true,
    eabs = true,
    k = 1,
    mode = 0,
    kind = 0,
    lastZ = null;
  const seg = [],
    cls = [],
    layers = [0],
    kinds = ['Cutting move', 'Rapid move'],
    cols = [
      [224, 118, 62],
      [74, 92, 110],
    ],
    ix = new Map();
  let printer = /;\s*(TYPE|FEATURE|LAYER)/i.test(s) || /\bE-?\d/.test(s.slice(0, 200000)),
    layerZ = [];
  if (printer) {
    kinds[0] = 'Extrusion';
  }
  const kindOf = (t) => {
    if (ix.has(t)) return ix.get(t);
    const h = KIND.find((q) => q[0].test(t));
    let i = 0;
    if (h) {
      i = kinds.indexOf(h[2]);
      if (i < 0) {
        i = kinds.length;
        kinds.push(h[2]);
        cols.push(h[1]);
      }
    }
    ix.set(t, i);
    return i;
  };
  const run = [0, 0];
  let F = 0,
    sec = 0;
  const add = (X, Y, Z, c) => {
    seg.push(x, y, z, X, Y, Z);
    cls.push(c);
    const d = Math.hypot(X - x, Y - y, Z - z);
    run[c] = (run[c] || 0) + d;
    if (F > 0 && (printer || mode !== 0)) sec += (d / F) * 60;
  };
  for (const raw of s.split('\n')) {
    const ci = raw.indexOf(';');
    if (ci >= 0) {
      const m = raw.slice(ci).match(/;\s*(?:TYPE|FEATURE):\s*(.+?)\s*$/i);
      if (m) kind = kindOf(m[1]);
    }
    const l = (ci >= 0 ? raw.slice(0, ci) : raw)
      .replace(/\([^)]*\)/g, '')
      .trim()
      .toUpperCase();
    if (!l) continue;
    const w = {};
    let gs = [];
    for (const q of l.matchAll(/([A-Z])\s*([+-]?\d*\.?\d+)/g)) {
      if (q[1] === 'G') gs.push(+q[2]);
      else w[q[1]] = +q[2];
    }
    if (w.F > 0) F = w.F * k;
    for (const q of gs) {
      if (q <= 3) mode = q;
      else if (q === 20) k = 25.4;
      else if (q === 21) k = 1;
      else if (q === 90) {
        abs = true;
      } else if (q === 91) {
        abs = false;
      }
    }
    if (gs.includes(92)) {
      if (w.E !== undefined) e = w.E;
      if (w.X !== undefined) x = w.X * k;
      if (w.Y !== undefined) y = w.Y * k;
      if (w.Z !== undefined) z = w.Z * k;
      continue;
    }
    if (w.M === 82) eabs = true;
    if (w.M === 83) eabs = false;
    if (gs.some((q) => q > 3 && q !== 90 && q !== 91 && q !== 20 && q !== 21 && q !== 17 && q !== 54)) continue;
    if (w.X === undefined && w.Y === undefined && w.Z === undefined && w.I === undefined) {
      if (w.E !== undefined) e = eabs ? w.E : e + w.E;
      continue;
    }
    const X = w.X === undefined ? x : abs ? w.X * k : x + w.X * k,
      Y = w.Y === undefined ? y : abs ? w.Y * k : y + w.Y * k,
      Z = w.Z === undefined ? z : abs ? w.Z * k : z + w.Z * k;
    let work = mode !== 0;
    if (printer) {
      const E = w.E === undefined ? 0 : eabs ? w.E - e : w.E;
      work = E > 1e-9 && (X !== x || Y !== y);
      if (w.E !== undefined) e = eabs ? w.E : e + w.E;
    }
    const c = work ? kind : 1;
    if (work && printer && z !== lastZ) {
      if (lastZ !== null) layers.push(cls.length);
      layerZ.push(z);
      lastZ = z;
    }
    if (mode >= 2) {
      const cx = x + (w.I || 0) * k,
        cy = y + (w.J || 0) * k,
        r = Math.hypot(x - cx, y - cy),
        a0 = Math.atan2(y - cy, x - cx);
      let sw = Math.atan2(Y - cy, X - cx) - a0;
      const TT = 2 * Math.PI;
      if (mode === 3) {
        while (sw <= 1e-9) sw += TT;
      } else while (sw >= -1e-9) sw -= TT;
      const p = arcPts(cx, cy, r, a0, sw),
        n = p.length / 2,
        z0 = z;
      for (let q = 1; q < n; q++) {
        const nz = z0 + ((Z - z0) * q) / (n - 1);
        add(p[2 * q], p[2 * q + 1], nz, c);
        x = p[2 * q];
        y = p[2 * q + 1];
        z = nz;
      }
    } else if (X !== x || Y !== y || Z !== z) add(X, Y, Z, c);
    x = X;
    y = Y;
    z = Z;
  }
  if (!cls.length) throw new Error('UNREADABLE');
  layers.push(cls.length);
  const D = new DocBuilder(name, 'gcode');
  D.doc.path = {
    seg: new Float32Array(seg),
    cls: new Uint8Array(cls),
    kinds,
    cols,
    layers: new Uint32Array(layers),
    printer,
    run: kinds.map((_, i) => run[i] || 0),
    ...told(s, sec),
  };
  return D.doc;
}
