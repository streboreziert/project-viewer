// Where each part goes when the assembly opens up.
// B = [{ min:[x,y,z], max:[x,y,z], area }], returns { off:[[x,y,z]], order:[n] }
const mid = (b, a) => (b.min[a] + b.max[a]) / 2;
const whole = (B) => {
  const o = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (const b of B)
    for (let k = 0; k < 3; k++) {
      o.min[k] = Math.min(o.min[k], b.min[k]);
      o.max[k] = Math.max(o.max[k], b.max[k]);
    }
  return o;
};

// push parts apart along one axis, in the order they sit on it
function stack(B, idx, a, gap, start = null) {
  const u = (a + 1) % 3,
    v = (a + 2) % 3,
    plan = (b) => (b.max[u] - b.min[u]) * (b.max[v] - b.min[v]),
    tol = 1e-3;
  const ord = idx.slice().sort((p, q) => mid(B[p], a) - mid(B[q], a) || plan(B[q]) - plan(B[p])),
    off = new Map(),
    done = [];
  let last = 0;
  if (start) done.push(start);
  for (const i of ord) {
    const b = B[i];
    let need = last;
    for (const d of done) {
      const s = 0.02 * Math.min(b.max[u] - b.min[u], d.max[u] - d.min[u]) + tol,
        r = 0.02 * Math.min(b.max[v] - b.min[v], d.max[v] - d.min[v]) + tol;
      if (b.min[u] < d.max[u] - s && b.max[u] > d.min[u] + s && b.min[v] < d.max[v] - r && b.max[v] > d.min[v] + r)
        need = Math.max(need, d.hi + gap - b.min[a]);
    }
    last = need;
    off.set(i, need);
    done.push({ min: b.min, max: b.max, hi: b.max[a] + need });
  }
  return { off, ord };
}
const gapOf = (B, W) => {
  const s = Math.max(...[0, 1, 2].map((k) => W.max[k] - W.min[k]));
  return Math.max(s * 0.045, 0.5) * (B.length > 40 ? 0.8 : 1);
};

export function stackExplode(B, a) {
  const W = whole(B),
    r = stack(
      B,
      B.map((_, i) => i),
      a,
      gapOf(B, W),
    ),
    off = B.map(() => [0, 0, 0]),
    order = B.map(() => 0),
    all = [...r.off.values()],
    c = a === 2 ? Math.min(...all) : (Math.min(...all) + Math.max(...all)) / 2;
  r.ord.forEach((i, k) => {
    off[i][a] = r.off.get(i) - c;
    order[i] = k;
  });
  return { off, order };
}

export function outward(B) {
  const W = whole(B),
    C = [0, 1, 2].map((k) => (W.min[k] + W.max[k]) / 2),
    off = B.map((b) => [0, 1, 2].map((k) => (mid(b, k) - C[k]) * 1.15)),
    lo = Math.min(...off.map((o, i) => B[i].min[2] + o[2]));
  for (const o of off) o[2] += W.min[2] - lo;
  const r = stackExplode(B, 2);
  return { off, order: r.order };
}

// Round parts threaded on one level shaft, plus whatever hangs only on that shaft.
// R[i] = { a, u, z } for a round part whose axis runs along x or y, else null
export function spindles(B, R) {
  const W = whole(B),
    S = [0, 1, 2].map((k) => W.max[k] - W.min[k] || 1),
    diag = Math.hypot(...S),
    tol = Math.max(0.3, diag * 0.004),
    t = Math.max(0.12, diag * 0.0015),
    lines = [],
    out = [];
  R.forEach((r, i) => {
    if (!r) return;
    let e = lines.find((q) => q.a === r.a && Math.abs(q.u - r.u) < tol && Math.abs(q.z - r.z) < tol);
    if (!e) lines.push((e = { ...r, parts: [] }));
    e.parts.push(i);
  });
  for (const e of lines) {
    const a = e.a,
      l = e.parts.sort((p, q) => B[p].min[a] - B[q].min[a]);
    let run = [],
      end = -Infinity;
    const flush = () => {
      if (run.length < 4) return;
      const lo = Math.min(...run.map((i) => B[i].min[a])),
        hi = Math.max(...run.map((i) => B[i].max[a])),
        dia = Math.max(...run.map((i) => B[i].max[2] - B[i].min[2]));
      if (hi - lo < S[a] * 0.3 && dia < S[2] * 0.3) return;
      out.push({ a, z: e.z, lo, hi, dia, parts: run });
    };
    for (const i of l) {
      if (run.length && B[i].min[a] > end + diag * 0.06) {
        flush();
        run = [];
        end = -Infinity;
      }
      run.push(i);
      end = Math.max(end, B[i].max[a]);
    }
    flush();
  }
  if (!out.length) return out;
  const on = new Set(out.flatMap((o) => o.parts)),
    rest = B.map((_, i) => i).filter((i) => !on.has(i));
  if (!rest.length) return [];
  const near = (p, q) => [0, 1, 2].every((k) => p.min[k] - t < q.max[k] && p.max[k] + t > q.min[k]),
    foot = (b) => (b.max[0] - b.min[0]) * (b.max[1] - b.min[1]) * (1.15 - (mid(b, 2) - W.min[2]) / S[2]),
    base = rest.reduce((x, i) => (foot(B[i]) > foot(B[x]) ? i : x), rest[0]);
  const comp = new Map();
  let c = 0;
  for (const s of [base, ...rest]) {
    if (comp.has(s)) continue;
    const q = [s];
    comp.set(s, c);
    while (q.length) {
      const i = q.pop();
      for (const j of rest)
        if (!comp.has(j) && near(B[i], B[j])) {
          comp.set(j, c);
          q.push(j);
        }
    }
    c++;
  }
  for (let k = 1; k < c; k++) {
    const l = rest.filter((i) => comp.get(i) === k),
      h = out.find((o) => l.some((i) => o.parts.some((j) => near(B[i], B[j]))));
    if (h) (h.with = h.with || []).push(...l);
  }
  return out;
}
// the usual lift, with each shaft opened along its own length
function lift(B, core, gap, sp) {
  const inS = new Set(sp.flatMap((s) => [...s.parts, ...(s.with || [])])),
    tol = 1e-3,
    off = new Map(),
    done = [],
    ord = [];
  let last = 0;
  const plan = (b) => (b.max[0] - b.min[0]) * (b.max[1] - b.min[1]);
  const need = (b, from) => {
      let n = from;
      for (const d of done) {
        const s = 0.02 * Math.min(b.max[0] - b.min[0], d.max[0] - d.min[0]) + tol,
          r = 0.02 * Math.min(b.max[1] - b.min[1], d.max[1] - d.min[1]) + tol;
        if (b.min[0] < d.max[0] - s && b.max[0] > d.min[0] + s && b.min[1] < d.max[1] - r && b.max[1] > d.min[1] + r)
          n = Math.max(n, d.hi + gap - b.min[2]);
      }
      return n;
    },
    put = (i, b, z) => {
      done.push({ min: b.min, max: b.max, hi: b.max[2] + z });
      ord.push(i);
    };
  const items = [
    ...core.filter((i) => !inS.has(i)).map((i) => ({ z: mid(B[i], 2), p: plan(B[i]), i })),
    ...sp.map((s) => ({ z: s.z, p: 0, s })),
  ].sort((x, y) => x.z - y.z || y.p - x.p);
  for (const it of items) {
    if (!it.s) {
      const z = (last = need(B[it.i], last));
      off.set(it.i, [0, 0, z]);
      put(it.i, B[it.i], z);
      continue;
    }
    const { a, parts, lo, hi, dia } = it.s,
      len = (i) => B[i].max[a] - B[i].min[a],
      bar = parts
        .filter((i) => len(i) > (hi - lo) * 0.55 && B[i].max[2] - B[i].min[2] < dia * 0.5)
        .sort((x, y) => len(y) - len(x))[0],
      line = [...parts.filter((i) => i !== bar), ...(it.s.with || [])],
      r = stack(B, line, a, gap * 0.75);
    if (bar !== undefined) {
      const z = (last = need(B[bar], last));
      off.set(bar, [0, 0, z]);
      put(bar, B[bar], z);
    }
    const ends = line.map((i) => [B[i].min[a] + r.off.get(i), B[i].max[a] + r.off.get(i)]),
      shift = (lo + hi) / 2 - (Math.min(...ends.map((e) => e[0])) + Math.max(...ends.map((e) => e[1]))) / 2;
    const at = new Map(
      line.map((i) => {
        const b = { min: B[i].min.slice(), max: B[i].max.slice() },
          d = r.off.get(i) + shift;
        b.min[a] += d;
        b.max[a] += d;
        return [i, { b, d }];
      }),
    );
    let z = last;
    for (const i of parts) if (i !== bar) z = Math.max(z, need(at.get(i).b, last));
    last = z;
    if (bar !== undefined) {
      // whatever hangs off the end clears the end of the bar
      const zb = off.get(bar)[2],
        q = B[bar],
        u = 1 - a,
        c0 = (lo + hi) / 2;
      for (const s of [1, -1]) {
        let push = 0;
        for (const i of s > 0 ? r.ord : r.ord.slice().reverse()) {
          const e = at.get(i);
          if (((e.b.min[a] + e.b.max[a]) / 2 - c0) * s <= 0) continue;
          e.b.min[a] += push * s;
          e.b.max[a] += push * s;
          e.d += push * s;
          if (
            e.b.min[u] < q.max[u] &&
            e.b.max[u] > q.min[u] &&
            e.b.min[2] + z < q.max[2] + zb &&
            e.b.max[2] + z > q.min[2] + zb
          ) {
            const more = s > 0 ? q.max[a] + gap - e.b.min[a] : e.b.max[a] - (q.min[a] - gap);
            if (more > 0) {
              push += more;
              e.b.min[a] += more * s;
              e.b.max[a] += more * s;
              e.d += more * s;
            }
          }
        }
      }
    }
    for (const i of r.ord) {
      const { b, d } = at.get(i),
        v = [0, 0, z];
      v[a] = d;
      off.set(i, v);
      put(i, b, z);
    }
  }
  return { off, ord };
}

// Things built up on a standing plate come apart across that plate, everything else goes up.
export function autoExplode(B, R) {
  const W = whole(B),
    S = [0, 1, 2].map((k) => W.max[k] - W.min[k] || 1);
  let big = null;
  if (B.length > 2)
    B.forEach((b, i) => {
      const s = [0, 1, 2].map((k) => b.max[k] - b.min[k]),
        a = s.indexOf(Math.min(...s)),
        u = (a + 1) % 3,
        v = (a + 2) % 3;
      if (s[a] < 0.35 * Math.min(s[u], s[v]) && s[u] > 0.55 * S[u] && s[v] > 0.55 * S[v]) {
        const w = s[u] * s[v] * (a === 2 ? 1.25 : 1);
        if (!big || w > big.w) big = { w, a, i };
      }
    });
  if (!big || big.a === 2) return upright(B, R);
  const P = big.a === 1 ? [2, 0, 1] : [1, 2, 0],
    r = upright(
      B.map((b) => ({ min: P.map((k) => b.min[k]), max: P.map((k) => b.max[k]), area: b.area })),
      null,
    ),
    z0 = r.off[big.i][2],
    off = r.off.map((o) => {
      const q = [0, 0, 0];
      P.forEach((k, i) => {
        q[k] = o[i] - (i === 2 ? z0 : 0);
      });
      return q;
    });
  const low = Math.min(...off.map((o, i) => B[i].min[2] + o[2])) - W.min[2];
  if (low < 0) for (const o of off) o[2] -= low;
  return { off, order: r.order };
}
// Side walls go sideways with whatever is fixed to them, the rest lifts off the base.
function upright(B, R) {
  const n = B.length,
    W = whole(B),
    S = [0, 1, 2].map((k) => W.max[k] - W.min[k] || 1),
    C = [0, 1, 2].map((k) => (W.min[k] + W.max[k]) / 2),
    gap = gapOf(B, W),
    side = new Array(n).fill(null);
  if (n > 5)
    for (const a of [0, 1])
      for (const s of [-1, 1]) {
        const u = (a + 1) % 3,
          v = (a + 2) % 3;
        let wall = null;
        B.forEach((b, i) => {
          if (
            (b.max[u] - b.min[u]) / S[u] > 0.55 &&
            (b.max[v] - b.min[v]) / S[v] > 0.55 &&
            (b.max[a] - b.min[a]) / S[a] < 0.14 &&
            ((mid(b, a) - C[a]) * s) / (S[a] / 2) > 0.55
          ) {
            side[i] = [a, s];
            const inner = s > 0 ? b.min[a] : b.max[a];
            if (wall === null || inner * s < wall * s) wall = inner;
          }
        });
        if (wall !== null)
          B.forEach((b, i) => {
            if (!side[i] && mid(b, a) * s > wall * s - 1e-3) side[i] = [a, s];
          });
      }
  const off = B.map(() => [0, 0, 0]),
    order = B.map(() => 0),
    core = [],
    groups = new Map();
  side.forEach((q, i) => {
    if (!q) core.push(i);
    else {
      const k = q.join();
      (groups.get(k) || groups.set(k, []).get(k)).push(i);
    }
  });
  let seq = 0;
  const lidAt = [];
  if (core.length) {
    const sp = R ? spindles(B, R).filter((s) => [...s.parts, ...(s.with || [])].every((i) => !side[i])) : [],
      r = lift(B, core, gap, sp),
      lo = Math.min(...[...r.off.values()].map((v) => v[2]));
    for (const i of r.ord) {
      const v = r.off.get(i);
      off[i] = [v[0], v[1], v[2] - lo];
      const b = B[i];
      if (groups.size && (b.max[0] - b.min[0]) / S[0] > 0.6 && (b.max[1] - b.min[1]) / S[1] > 0.6 && mid(b, 2) > C[2])
        lidAt.push(i);
      else order[i] = seq++;
    }
  }
  for (const [k, list] of groups) {
    const [a, s] = k.split(',').map(Number),
      F = B.map((b) => {
        const q = { min: b.min.slice(), max: b.max.slice(), area: b.area };
        if (s < 0) {
          q.min[a] = -b.max[a];
          q.max[a] = -b.min[a];
        }
        return q;
      }),
      cb = core.length ? whole(core.map((i) => F[i])) : { min: C.slice(), max: C.slice() };
    const r = stack(F, list, a, gap * 1.2, {
      min: cb.min,
      max: cb.max,
      hi: Math.min(cb.max[a], Math.max(...list.map((i) => F[i].min[a]))),
    });
    for (const i of r.ord) {
      off[i][a] = s * r.off.get(i);
      order[i] = seq++;
    }
  }
  for (const i of lidAt) order[i] = seq++;
  return { off, order };
}
