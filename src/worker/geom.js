// Mesh topology shared by every reader. Turns raw triangles into a part the
// viewer can shade, outline, measure and count.

export const nextPow2 = (n) => {
  let p = 16;
  while (p < n) p *= 2;
  return p;
};

export function boundsOf(pos) {
  const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i],
      y = pos[i + 1],
      z = pos[i + 2];
    if (x < b[0]) b[0] = x;
    if (y < b[1]) b[1] = y;
    if (z < b[2]) b[2] = z;
    if (x > b[3]) b[3] = x;
    if (y > b[4]) b[4] = y;
    if (z > b[5]) b[5] = z;
  }
  return b;
}

const mix = (h) => {
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return (h ^ (h >>> 15)) >>> 0;
};

export function weld(pos, eps) {
  const n = pos.length / 3,
    inv = 1 / eps;
  const size = nextPow2(n * 2),
    mask = size - 1;
  const table = new Int32Array(size).fill(-1);
  const vid = new Uint32Array(n);
  const qx = new Float64Array(n),
    qy = new Float64Array(n),
    qz = new Float64Array(n);
  let count = 0;
  for (let i = 0; i < n; i++) {
    const x = Math.round(pos[3 * i] * inv),
      y = Math.round(pos[3 * i + 1] * inv),
      z = Math.round(pos[3 * i + 2] * inv);
    let h = mix(Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663) ^ Math.imul(z | 0, 83492791)) & mask;
    for (;;) {
      const t = table[h];
      if (t < 0) {
        table[h] = count;
        qx[count] = x;
        qy[count] = y;
        qz[count] = z;
        vid[i] = count++;
        break;
      }
      if (qx[t] === x && qy[t] === y && qz[t] === z) {
        vid[i] = t;
        break;
      }
      h = (h + 1) & mask;
    }
  }
  return { vid, count };
}

function edgeTable(vid, idx, nTri) {
  const cap = nTri * 3,
    size = nextPow2(cap * 2),
    mask = size - 1;
  const table = new Int32Array(size).fill(-1);
  const ea = new Uint32Array(cap),
    eb = new Uint32Array(cap);
  const t0 = new Int32Array(cap),
    t1 = new Int32Array(cap).fill(-1);
  const cnt = new Uint8Array(cap);
  let n = 0;
  for (let t = 0; t < nTri; t++) {
    for (let k = 0; k < 3; k++) {
      let a = vid[idx[3 * t + k]],
        b = vid[idx[3 * t + (k === 2 ? 0 : k + 1)]];
      if (a === b) continue;
      if (a > b) {
        const s = a;
        a = b;
        b = s;
      }
      let h = mix(Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca6b)) & mask;
      for (;;) {
        const e = table[h];
        if (e < 0) {
          table[h] = n;
          ea[n] = a;
          eb[n] = b;
          t0[n] = t;
          cnt[n] = 1;
          n++;
          break;
        }
        if (ea[e] === a && eb[e] === b) {
          if (cnt[e] === 1) t1[e] = t;
          if (cnt[e] < 255) cnt[e]++;
          break;
        }
        h = (h + 1) & mask;
      }
    }
  }
  return { n, ea, eb, t0, t1, cnt };
}

// Many exporters leave one long edge against several short ones. Cut the long
// one at the points that sit on it so both sides line up again.
function joinSplitEdges(et, wp, nW, box, eps) {
  const { n, ea, eb, t0, t1, cnt } = et;
  const open = [];
  for (let e = 0; e < n; e++) if (cnt[e] === 1) open.push(e);
  if (!open.length || open.length > 120000) return et;
  const span = [box[3] - box[0], box[4] - box[1], box[5] - box[2]],
    ax = span.indexOf(Math.max(...span));
  const on = new Uint8Array(nW);
  for (const e of open) {
    on[ea[e]] = 1;
    on[eb[e]] = 1;
  }
  const vs = [];
  for (let v = 0; v < nW; v++) if (on[v]) vs.push(v);
  vs.sort((a, b) => wp[3 * a + ax] - wp[3 * b + ax]);
  const key = Float64Array.from(vs, (v) => wp[3 * v + ax]);
  const lower = (x) => {
    let l = 0,
      h = key.length;
    while (l < h) {
      const m = (l + h) >> 1;
      if (key[m] < x) l = m + 1;
      else h = m;
    }
    return l;
  };
  const map = new Map(),
    out = { ea: [], eb: [], t0: [], t1: [], cnt: [] };
  const add = (a, b, t) => {
    if (a > b) {
      const q = a;
      a = b;
      b = q;
    }
    const k = a * 67108864 + b,
      i = map.get(k);
    if (i === undefined) {
      map.set(k, out.ea.length);
      out.ea.push(a);
      out.eb.push(b);
      out.t0.push(t);
      out.t1.push(-1);
      out.cnt.push(1);
    } else {
      if (out.cnt[i] === 1) out.t1[i] = t;
      out.cnt[i]++;
    }
  };
  const eps2 = eps * eps * 4;
  let work = 0;
  for (const e of open) {
    const a = ea[e],
      b = eb[e],
      A = 3 * a,
      B = 3 * b;
    const dx = wp[B] - wp[A],
      dy = wp[B + 1] - wp[A + 1],
      dz = wp[B + 2] - wp[A + 2],
      L2 = dx * dx + dy * dy + dz * dz;
    const lo = Math.min(wp[A + ax], wp[B + ax]) - eps,
      hi = Math.max(wp[A + ax], wp[B + ax]) + eps,
      cuts = [];
    if (work < 4e8)
      for (let i = lower(lo); i < key.length && key[i] <= hi; i++) {
        work++;
        const v = vs[i];
        if (v === a || v === b) continue;
        const px = wp[3 * v] - wp[A],
          py = wp[3 * v + 1] - wp[A + 1],
          pz = wp[3 * v + 2] - wp[A + 2],
          s = (px * dx + py * dy + pz * dz) / L2;
        if (s <= 0 || s >= 1) continue;
        const qx = px - s * dx,
          qy = py - s * dy,
          qz = pz - s * dz;
        if (qx * qx + qy * qy + qz * qz < eps2) cuts.push([s, v]);
      }
    if (!cuts.length) {
      add(a, b, t0[e]);
      continue;
    }
    cuts.sort((p, q) => p[0] - q[0]);
    let u = a;
    for (const [, v] of cuts) {
      add(u, v, t0[e]);
      u = v;
    }
    add(u, b, t0[e]);
  }
  const keep = n - open.length,
    m = keep + out.ea.length;
  const r = {
    n: m,
    ea: new Uint32Array(m),
    eb: new Uint32Array(m),
    t0: new Int32Array(m),
    t1: new Int32Array(m),
    cnt: new Uint8Array(m),
  };
  let o = 0;
  for (let e = 0; e < n; e++)
    if (cnt[e] !== 1) {
      r.ea[o] = ea[e];
      r.eb[o] = eb[e];
      r.t0[o] = t0[e];
      r.t1[o] = t1[e];
      r.cnt[o++] = cnt[e];
    }
  for (let i = 0; i < out.ea.length; i++) {
    r.ea[o] = out.ea[i];
    r.eb[o] = out.eb[i];
    r.t0[o] = out.t0[i];
    r.t1[o] = out.t1[i];
    r.cnt[o++] = Math.min(255, out.cnt[i]);
  }
  return r;
}

function find(p, i) {
  while (p[i] !== i) {
    p[i] = p[p[i]];
    i = p[i];
  }
  return i;
}

const CREASE = Math.cos((27 * Math.PI) / 180);

// raw = { pos, idx?, nor?, faceOf?, col?, uv? }
export function finishMesh(raw) {
  let { pos, idx, nor, faceOf, col, uv } = raw;
  if (!(pos instanceof Float32Array)) pos = new Float32Array(pos);
  if (!idx) {
    idx = new Uint32Array(pos.length / 3);
    for (let i = 0; i < idx.length; i++) idx[i] = i;
  } else if (!(idx instanceof Uint32Array)) idx = new Uint32Array(idx);
  let nTri = (idx.length / 3) | 0;
  if (!nTri || !pos.length) return null;
  const box = boundsOf(pos);
  const diag = Math.hypot(box[3] - box[0], box[4] - box[1], box[5] - box[2]) || 1;
  const { vid, count: nW } = weld(pos, Math.max(diag * (faceOf ? 2e-6 : 1.2e-5), 1e-6));

  // face normals, area, volume
  const fn = new Float32Array(nTri * 3);
  let area = 0,
    vol = 0;
  const cx = (box[0] + box[3]) / 2,
    cy = (box[1] + box[4]) / 2,
    cz = (box[2] + box[5]) / 2;
  const triArea = new Float32Array(nTri);
  for (let t = 0; t < nTri; t++) {
    const a = idx[3 * t] * 3,
      b = idx[3 * t + 1] * 3,
      c = idx[3 * t + 2] * 3;
    const ax = pos[a] - cx,
      ay = pos[a + 1] - cy,
      az = pos[a + 2] - cz;
    const bx = pos[b] - cx,
      by = pos[b + 1] - cy,
      bz = pos[b + 2] - cz;
    const dx = pos[c] - cx,
      dy = pos[c + 1] - cy,
      dz = pos[c + 2] - cz;
    const ux = bx - ax,
      uy = by - ay,
      uz = bz - az,
      vx = dx - ax,
      vy = dy - ay,
      vz = dz - az;
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    triArea[t] = l / 2;
    area += l / 2;
    vol += (ax * (by * dz - bz * dy) + ay * (bz * dx - bx * dz) + az * (bx * dy - by * dx)) / 6;
    if (l > 0) {
      fn[3 * t] = nx / l;
      fn[3 * t + 1] = ny / l;
      fn[3 * t + 2] = nz / l;
    }
  }
  const isBrep = !!faceOf;
  const wp = new Float32Array(nW * 3);
  for (let i = vid.length - 1; i >= 0; i--) {
    const w = vid[i] * 3;
    wp[w] = pos[3 * i];
    wp[w + 1] = pos[3 * i + 1];
    wp[w + 2] = pos[3 * i + 2];
  }
  let et = edgeTable(vid, idx, nTri);
  if (!isBrep) et = joinSplitEdges(et, wp, nW, box, diag * 1.2e-5);
  const { n: nE, ea, eb, t0, t1, cnt } = et;
  const dotT = (a, b) => fn[3 * a] * fn[3 * b] + fn[3 * a + 1] * fn[3 * b + 1] + fn[3 * a + 2] * fn[3 * b + 2];
  let border = 0;

  if (!isBrep) {
    const p = new Uint32Array(nTri);
    for (let i = 0; i < nTri; i++) p[i] = i;
    for (let e = 0; e < nE; e++) {
      if (cnt[e] !== 2) continue;
      const a = t0[e],
        b = t1[e];
      if (triArea[a] === 0 || triArea[b] === 0 || dotT(a, b) > CREASE) {
        const ra = find(p, a),
          rb = find(p, b);
        if (ra !== rb) p[ra] = rb;
      }
    }
    faceOf = new Uint32Array(nTri);
    const map = new Int32Array(nTri).fill(-1);
    let nf = 0;
    for (let t = 0; t < nTri; t++) {
      const r = find(p, t);
      if (map[r] < 0) map[r] = nf++;
      faceOf[t] = map[r];
    }
  }

  // feature edges
  const feat = [];
  for (let e = 0; e < nE; e++) {
    if (cnt[e] === 1) border++;
    if (cnt[e] !== 2) {
      feat.push(e);
      continue;
    }
    const a = t0[e],
      b = t1[e];
    if (isBrep) {
      if (faceOf[a] !== faceOf[b]) feat.push(e);
    } else if (triArea[a] > 0 && triArea[b] > 0 && dotT(a, b) <= CREASE) feat.push(e);
  }
  const chains = chainEdges(feat, ea, eb, t0, t1, cnt, faceOf, nW, wp);

  if (!nor) {
    const r = creaseNormals(pos, idx, vid, nW, nTri, fn, triArea, faceOf, col, uv);
    pos = r.pos;
    idx = r.idx;
    nor = r.nor;
    col = r.col;
    uv = r.uv;
  }
  return {
    pos,
    nor,
    idx,
    faceOf,
    col: col || null,
    uv: uv || null,
    seg: chains.seg,
    chainStart: chains.start,
    chainFaces: chains.faces,
    box,
    area,
    vol: Math.abs(vol),
    closed: border < nE * 0.01,
    tris: nTri,
  };
}

function chainEdges(feat, ea, eb, t0, t1, cnt, faceOf, nW, wp) {
  const m = feat.length;
  const key = new Float64Array(m);
  const deg = new Uint32Array(nW + 1);
  for (let i = 0; i < m; i++) {
    const e = feat[i];
    const fa = faceOf[t0[e]],
      fb = cnt[e] > 1 && t1[e] >= 0 ? faceOf[t1[e]] : 0x1fffff;
    key[i] = Math.min(fa, fb) * 2097152 + Math.max(fa, fb);
    deg[ea[e] + 1]++;
    deg[eb[e] + 1]++;
  }
  for (let i = 0; i < nW; i++) deg[i + 1] += deg[i];
  const fill = deg.slice(0, nW),
    inc = new Uint32Array(m * 2);
  for (let i = 0; i < m; i++) {
    const e = feat[i];
    inc[fill[ea[e]]++] = i;
    inc[fill[eb[e]]++] = i;
  }
  const seen = new Uint8Array(m);
  const next = (v, i) => {
    // the one other edge at v with the same faces
    let n = -1,
      c = 0;
    for (let q = deg[v]; q < deg[v + 1]; q++) {
      const j = inc[q];
      if (key[j] === key[i]) {
        c++;
        if (j !== i) n = j;
      }
    }
    return c === 2 && n >= 0 && !seen[n] ? n : -1;
  };
  const seg = new Float32Array(m * 6),
    start = [0],
    faces = [];
  let o = 0;
  const put = (a, b) => {
    seg[o++] = wp[3 * a];
    seg[o++] = wp[3 * a + 1];
    seg[o++] = wp[3 * a + 2];
    seg[o++] = wp[3 * b];
    seg[o++] = wp[3 * b + 1];
    seg[o++] = wp[3 * b + 2];
  };
  for (let i = 0; i < m; i++) {
    if (seen[i]) continue;
    seen[i] = 1;
    const e = feat[i];
    const back = [],
      fwd = [];
    let v = eb[e],
      j = i;
    for (let k; (k = next(v, j)) >= 0;) {
      seen[k] = 1;
      const f = feat[k];
      const w = ea[f] === v ? eb[f] : ea[f];
      fwd.push(v, w);
      v = w;
      j = k;
    }
    v = ea[e];
    j = i;
    for (let k; (k = next(v, j)) >= 0;) {
      seen[k] = 1;
      const f = feat[k];
      const w = ea[f] === v ? eb[f] : ea[f];
      back.push(w, v);
      v = w;
      j = k;
    }
    for (let q = back.length - 2; q >= 0; q -= 2) put(back[q], back[q + 1]);
    put(ea[e], eb[e]);
    for (let q = 0; q < fwd.length; q += 2) put(fwd[q], fwd[q + 1]);
    start.push(o / 6);
    const hi = key[i] % 2097152;
    faces.push((key[i] - hi) / 2097152, hi);
  }
  return { seg, start: new Uint32Array(start), faces: new Uint32Array(faces) };
}

function creaseNormals(pos, idx, vid, nW, nTri, fn, triArea, faceOf, col, uv) {
  const off = new Uint32Array(nW + 1);
  for (let i = 0; i < idx.length; i++) off[vid[idx[i]] + 1]++;
  for (let i = 0; i < nW; i++) off[i + 1] += off[i];
  const fill = off.slice(0, nW),
    inc = new Uint32Array(idx.length);
  for (let i = 0; i < idx.length; i++) inc[fill[vid[idx[i]]]++] = i;
  const outP = new Float32Array(idx.length * 3),
    outN = new Float32Array(idx.length * 3),
    outI = new Uint32Array(idx.length);
  const outC = col ? new Uint8Array(idx.length * 3) : null,
    outUV = uv ? new Float32Array(idx.length * 2) : null;
  let n = 0;
  for (let w = 0; w < nW; w++) {
    const s = off[w],
      e = off[w + 1],
      first = n,
      many = e - s > 96;
    for (let q = s; q < e; q++) {
      const c = inc[q],
        t = (c / 3) | 0,
        tx = fn[3 * t],
        ty = fn[3 * t + 1],
        tz = fn[3 * t + 2];
      let x = 0,
        y = 0,
        z = 0;
      for (let r = s; r < e; r++) {
        const u = (inc[r] / 3) | 0,
          ux = fn[3 * u],
          uy = fn[3 * u + 1],
          uz = fn[3 * u + 2];
        if (many ? faceOf[u] === faceOf[t] : tx * ux + ty * uy + tz * uz > CREASE) {
          const a = triArea[u] + 1e-12;
          x += ux * a;
          y += uy * a;
          z += uz * a;
        }
      }
      const l = Math.hypot(x, y, z);
      if (l > 0) {
        x /= l;
        y /= l;
        z /= l;
      } else {
        x = tx;
        y = ty;
        z = tz;
        if (!x && !y && !z) z = 1;
      }
      const v = idx[c];
      let hit = -1;
      for (let k = Math.max(first, n - 24); k < n; k++) {
        if (outN[3 * k] * x + outN[3 * k + 1] * y + outN[3 * k + 2] * z < 0.9998) continue;
        if (
          outC &&
          (outC[3 * k] !== col[3 * v] || outC[3 * k + 1] !== col[3 * v + 1] || outC[3 * k + 2] !== col[3 * v + 2])
        )
          continue;
        if (outUV && (Math.abs(outUV[2 * k] - uv[2 * v]) > 1e-5 || Math.abs(outUV[2 * k + 1] - uv[2 * v + 1]) > 1e-5))
          continue;
        hit = k;
        break;
      }
      if (hit < 0) {
        hit = n++;
        outP[3 * hit] = pos[3 * v];
        outP[3 * hit + 1] = pos[3 * v + 1];
        outP[3 * hit + 2] = pos[3 * v + 2];
        outN[3 * hit] = x;
        outN[3 * hit + 1] = y;
        outN[3 * hit + 2] = z;
        if (outC) {
          outC[3 * hit] = col[3 * v];
          outC[3 * hit + 1] = col[3 * v + 1];
          outC[3 * hit + 2] = col[3 * v + 2];
        }
        if (outUV) {
          outUV[2 * hit] = uv[2 * v];
          outUV[2 * hit + 1] = uv[2 * v + 1];
        }
      }
      outI[c] = hit;
    }
  }
  return {
    pos: outP.slice(0, n * 3),
    nor: outN.slice(0, n * 3),
    idx: outI,
    col: outC && outC.slice(0, n * 3),
    uv: outUV && outUV.slice(0, n * 2),
  };
}

// Split a triangle soup into connected bodies. Inside-out shells (cavities) go
// back to the body that contains them.
export function splitBodies(raw, limit = 400) {
  let { pos, idx, col } = raw;
  if (!idx) {
    idx = new Uint32Array(pos.length / 3);
    for (let i = 0; i < idx.length; i++) idx[i] = i;
  }
  const box = boundsOf(pos),
    diag = Math.hypot(box[3] - box[0], box[4] - box[1], box[5] - box[2]) || 1;
  const { vid, count } = weld(pos, Math.max(diag * 1.2e-5, 1e-6));
  const p = new Uint32Array(count);
  for (let i = 0; i < count; i++) p[i] = i;
  for (let i = 0; i < idx.length; i += 3) {
    const a = find(p, vid[idx[i]]),
      b = find(p, vid[idx[i + 1]]);
    if (a !== b) p[a] = b;
    const c = find(p, vid[idx[i + 2]]),
      d = find(p, b);
    if (c !== d) p[c] = d;
  }
  const comp = new Int32Array(count).fill(-1);
  let n = 0;
  const nTri = idx.length / 3,
    of = new Uint32Array(nTri);
  for (let t = 0; t < nTri; t++) {
    const r = find(p, vid[idx[3 * t]]);
    if (comp[r] < 0) {
      comp[r] = n++;
      if (n > limit) return null;
    }
    of[t] = comp[r];
  }
  if (n < 2) return null;
  const info = Array.from({ length: n }, () => ({ b: [1e30, 1e30, 1e30, -1e30, -1e30, -1e30], v: 0, t: 0 }));
  for (let t = 0; t < nTri; t++) {
    const o = info[of[t]];
    o.t++;
    const P = [0, 1, 2].map((k) => {
      const q = idx[3 * t + k] * 3;
      return [pos[q], pos[q + 1], pos[q + 2]];
    });
    for (const q of P)
      for (let k = 0; k < 3; k++) {
        if (q[k] < o.b[k]) o.b[k] = q[k];
        if (q[k] > o.b[k + 3]) o.b[k + 3] = q[k];
      }
    const [a, b, c] = P;
    o.v +=
      (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) /
      6;
  }
  const owner = info.map((_, i) => i);
  info.forEach((o, i) => {
    if (o.v >= 0) return;
    let best = -1,
      bv = Infinity;
    info.forEach((q, j) => {
      if (j === i || q.v <= 0) return;
      for (let k = 0; k < 3; k++) if (q.b[k] > o.b[k] + 1e-6 || q.b[k + 3] < o.b[k + 3] - 1e-6) return;
      if (q.v < bv) {
        bv = q.v;
        best = j;
      }
    });
    if (best >= 0) owner[i] = best;
  });
  const lists = new Map();
  for (let t = 0; t < nTri; t++) {
    const o = owner[of[t]];
    if (!lists.has(o)) lists.set(o, []);
    lists.get(o).push(t);
  }
  if (lists.size < 2) return null;
  const out = [];
  for (const tris of lists.values()) {
    const map = new Map(),
      P = [],
      C = col ? [] : null,
      I = new Uint32Array(tris.length * 3);
    tris.forEach((t, q) => {
      for (let k = 0; k < 3; k++) {
        const v = idx[3 * t + k];
        let m = map.get(v);
        if (m === undefined) {
          m = P.length / 3;
          map.set(v, m);
          P.push(pos[3 * v], pos[3 * v + 1], pos[3 * v + 2]);
          if (C) C.push(col[3 * v], col[3 * v + 1], col[3 * v + 2]);
        }
        I[3 * q + k] = m;
      }
    });
    out.push({ pos: new Float32Array(P), idx: I, col: C && new Uint8Array(C) });
  }
  return out.sort((a, b) => b.idx.length - a.idx.length);
}

// ---- same shape, different place ----
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const at = (p, i) => [p[3 * i], p[3 * i + 1], p[3 * i + 2]];

// returns a column-major 4x4 that maps shape A onto shape B, or null
export function rigidMatch(A, B, tol) {
  const n = A.pos.length / 3;
  if (n !== B.pos.length / 3 || A.idx.length !== B.idx.length) return null;
  const a0 = at(A.pos, 0);
  let i1 = 0,
    best = 0;
  for (let i = 1; i < n; i++) {
    const d = len(sub(at(A.pos, i), a0));
    if (d > best) {
      best = d;
      i1 = i;
    }
  }
  if (!best) return null;
  const u = norm(sub(at(A.pos, i1), a0));
  let i2 = 0;
  let b2 = 0;
  for (let i = 1; i < n; i++) {
    const d = len(cross(u, sub(at(A.pos, i), a0)));
    if (d > b2) {
      b2 = d;
      i2 = i;
    }
  }
  if (!b2) return null;
  const frame = (p) => {
    const o = at(p, 0),
      x = norm(sub(at(p, i1), o)),
      z = norm(cross(x, sub(at(p, i2), o))),
      y = cross(z, x);
    return { o, x, y, z };
  };
  const F = frame(A.pos),
    G = frame(B.pos);
  const R = [0, 1, 2].map((r) => [0, 1, 2].map((c) => G.x[r] * F.x[c] + G.y[r] * F.y[c] + G.z[r] * F.z[c]));
  const T = [0, 1, 2].map((r) => G.o[r] - (R[r][0] * F.o[0] + R[r][1] * F.o[1] + R[r][2] * F.o[2]));
  const t = tol ?? Math.max(best * 2e-4, 2e-4),
    step = Math.max(1, (n / 1500) | 0);
  for (let i = 0; i < n; i += step) {
    const p = at(A.pos, i),
      q = at(B.pos, i);
    for (let r = 0; r < 3; r++)
      if (Math.abs(R[r][0] * p[0] + R[r][1] * p[1] + R[r][2] * p[2] + T[r] - q[r]) > t) return null;
  }
  return [
    R[0][0],
    R[1][0],
    R[2][0],
    0,
    R[0][1],
    R[1][1],
    R[2][1],
    0,
    R[0][2],
    R[1][2],
    R[2][2],
    0,
    T[0],
    T[1],
    T[2],
    1,
  ];
}

export const IDENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
export function mulMat(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
}
export function applyMat(m, pos) {
  const o = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i],
      y = pos[i + 1],
      z = pos[i + 2];
    o[i] = m[0] * x + m[4] * y + m[8] * z + m[12];
    o[i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    o[i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
  }
  return o;
}

// Collects parts, sharing the geometry of repeated shapes.
export class DocBuilder {
  constructor(name, format) {
    this.doc = { name, format, geos: [], parts: [], notes: [] };
    this.buckets = new Map();
  }
  addGeo(raw) {
    const g = finishMesh(raw);
    if (!g) return -1;
    this.doc.geos.push(g);
    return this.doc.geos.length - 1;
  }
  addRaw(raw, part) {
    const g = finishMesh(raw);
    if (!g) return null;
    const r3 = (v) => (v ? Number(v.toPrecision(4)) : 0);
    const k = `${g.pos.length}|${g.idx.length}|${r3(g.area)}|${r3(g.vol)}`;
    const list = this.buckets.get(k) || [];
    this.buckets.set(k, list);
    for (const gi of list) {
      const have = this.doc.geos[gi];
      if (!!have.col !== !!g.col) continue;
      if (g.col) {
        let same = true;
        for (let i = 0; i < g.col.length; i += 3)
          if (g.col[i] !== have.col[i] || g.col[i + 1] !== have.col[i + 1] || g.col[i + 2] !== have.col[i + 2]) {
            same = false;
            break;
          }
        if (!same) continue;
      }
      const m = rigidMatch(have, g);
      if (m) return this.addPart(gi, { ...part, m });
    }
    this.doc.geos.push(g);
    const gi = this.doc.geos.length - 1;
    list.push(gi);
    return this.addPart(gi, part);
  }
  addPart(geo, { name, path = [], color = null, m = IDENT, ...rest }) {
    const p = { name: name || 'Part', path, color, m: Array.from(m), geo, ...rest };
    this.doc.parts.push(p);
    return p;
  }
}

// every buffer in a result, for a zero-copy post back to the page
export function transferables(o, out = new Set()) {
  if (!o || typeof o !== 'object') return out;
  if (ArrayBuffer.isView(o)) {
    if (o.buffer instanceof ArrayBuffer && o.buffer.byteLength) out.add(o.buffer);
    return out;
  }
  if (o instanceof ArrayBuffer) {
    out.add(o);
    return out;
  }
  if (Array.isArray(o)) {
    if (o.length && typeof o[0] !== 'object') return out;
    for (const v of o) transferables(v, out);
    return out;
  }
  for (const k in o) transferables(o[k], out);
  return out;
}
