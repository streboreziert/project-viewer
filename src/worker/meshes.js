// STL, OBJ, PLY, VRML and 3MF
import { DocBuilder, splitBodies, boundsOf, mulMat, applyMat, IDENT } from './geom.js';

const baseName = (s) =>
  s
    .split('/')
    .pop()
    .replace(/\.[^.]+$/, '');
const text = (b) => new TextDecoder('utf-8').decode(b);
export const hex = (h) => {
  h = h.replace('#', '');
  if (h.length === 3) h = h.replace(/./g, '$&$&');
  const n = parseInt(h.slice(0, 6), 16);
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : null;
};

// Files without units. A model under two units across is almost surely metres.
function guessUnits(D, raws) {
  let m = 0;
  for (const r of raws) {
    const b = boundsOf(r.pos);
    m = Math.max(m, b[3] - b[0], b[4] - b[1], b[5] - b[2]);
  }
  if (m > 0 && m < 1.2) {
    for (const r of raws) for (let i = 0; i < r.pos.length; i++) r.pos[i] *= 1000;
    D.doc.notes.push('The file has no units and is very small, so it is shown as metres.');
  }
}
function addMaybeSplit(D, raw, name, color) {
  const tri = (raw.idx ? raw.idx.length : raw.pos.length / 3) / 3;
  const parts = tri < 900000 ? splitBodies(raw, 80) : null;
  if (parts) parts.forEach((p, i) => D.addRaw(p, { name: `${name} ${i + 1}`, path: [], color }));
  else D.addRaw(raw, { name, path: [], color });
}

export function readStl(bytes, name) {
  const D = new DocBuilder(name, 'stl'),
    dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = bytes.length >= 84 ? dv.getUint32(80, true) : 0;
  const head = String.fromCharCode(...bytes.subarray(0, 5)).toLowerCase();
  const binary = n > 0 && 84 + n * 50 <= bytes.length + 2 && (84 + n * 50 === bytes.length || head !== 'solid');
  const raws = [];
  if (binary) {
    const pos = new Float32Array(n * 9);
    for (let t = 0, o = 84, k = 0; t < n; t++, o += 50)
      for (let j = 12; j < 48; j += 4) pos[k++] = dv.getFloat32(o + j, true);
    raws.push({ name: baseName(name), pos });
  } else {
    const s = text(bytes);
    let cur = null;
    const re = /(?:^|\n)\s*solid[ \t]*([^\r\n]*)|vertex\s+(\S+)\s+(\S+)\s+(\S+)/g;
    for (let m; (m = re.exec(s));) {
      if (m[2] === undefined) {
        if (!cur || cur.v.length) {
          cur = { name: m[1].trim(), v: [] };
          raws.push(cur);
        } else cur.name = m[1].trim();
      } else {
        if (!cur) {
          cur = { name: '', v: [] };
          raws.push(cur);
        }
        cur.v.push(+m[2], +m[3], +m[4]);
      }
    }
    for (const r of raws) {
      r.pos = new Float32Array(r.v);
      delete r.v;
    }
  }
  const good = raws.filter((r) => r.pos.length >= 9);
  if (!good.length) throw new Error('UNREADABLE');
  guessUnits(D, good);
  if (good.length === 1) addMaybeSplit(D, good[0], baseName(name), null);
  else good.forEach((r, i) => D.addRaw(r, { name: r.name || `${baseName(name)} ${i + 1}`, path: [] }));
  return D.doc;
}

export function readObj(bytes, name, side = {}) {
  const s = text(bytes.subarray(0, Math.min(bytes.length, 400)));
  if (/\u0000/.test(s) || !/(^|\n)\s*(v|#|o|g|mtllib|s|usemtl)\s/.test(s)) throw new Error('NOT_A_MODEL');
  const mats = new Map();
  for (const f of side.mtl || []) {
    let c = null;
    for (const ln of text(f).split('\n')) {
      const w = ln.trim().split(/\s+/);
      if (w[0] === 'newmtl') mats.set(w.slice(1).join(' '), (c = {}));
      else if (c && w[0] === 'Kd')
        c.kd = [+w[1], +w[2], +w[3]].map((v) => Math.round(255 * Math.pow(Math.min(1, Math.max(0, v)), 1 / 1)));
    }
  }
  const V = [],
    groups = [];
  let g = null,
    obj = '',
    grp = '',
    mat = '',
    vc = null;
  const open = () => {
    g = { name: obj || grp, mat, i: [] };
    groups.push(g);
  };
  const src = text(bytes);
  let p = 0;
  const n = src.length;
  while (p < n) {
    let e = src.indexOf('\n', p);
    if (e < 0) e = n;
    const c = src.charCodeAt(p);
    if (c === 118 && src.charCodeAt(p + 1) <= 32) {
      const w = src
        .slice(p + 2, e)
        .trim()
        .split(/\s+/);
      V.push(+w[0], +w[1], +w[2]);
      if (w.length >= 6) {
        vc = vc || [];
        const q = V.length - 3;
        vc[q] = Math.round(+w[3] * 255);
        vc[q + 1] = Math.round(+w[4] * 255);
        vc[q + 2] = Math.round(+w[5] * 255);
      }
    } else if (c === 102) {
      if (!g || g.mat !== mat) open();
      const w = src
          .slice(p + 2, e)
          .trim()
          .split(/\s+/),
        id = w.map((x) => {
          const k = parseInt(x, 10);
          return k < 0 ? V.length / 3 + k : k - 1;
        });
      for (let k = 2; k < id.length; k++) g.i.push(id[0], id[k - 1], id[k]);
    } else if (c === 111 && src.charCodeAt(p + 1) === 32) {
      obj = src.slice(p + 2, e).trim();
      g = null;
    } else if (c === 103 && src.charCodeAt(p + 1) === 32) {
      grp = src.slice(p + 2, e).trim();
      if (!obj) g = null;
    } else if (c === 117 && src.startsWith('usemtl', p)) mat = src.slice(p + 7, e).trim();
    p = e + 1;
  }
  const D = new DocBuilder(name, 'obj'),
    raws = [];
  for (const q of groups) {
    if (!q.i.length) continue;
    const map = new Map(),
      P = [],
      C = vc ? [] : null,
      I = new Uint32Array(q.i.length);
    q.i.forEach((v, k) => {
      let m = map.get(v);
      if (m === undefined) {
        m = P.length / 3;
        map.set(v, m);
        P.push(V[3 * v], V[3 * v + 1], V[3 * v + 2]);
        if (C) C.push(vc[3 * v] ?? 200, vc[3 * v + 1] ?? 200, vc[3 * v + 2] ?? 200);
      }
      I[k] = m;
    });
    raws.push({
      name: q.name,
      color: mats.get(q.mat)?.kd || null,
      mat: q.mat,
      pos: new Float32Array(P),
      idx: I,
      col: C && new Uint8Array(C),
    });
  }
  if (!raws.length) throw new Error('UNREADABLE');
  guessUnits(D, raws);
  if (raws.length === 1)
    addMaybeSplit(
      D,
      raws[0],
      raws[0].name && raws[0].name !== 'default' ? raws[0].name : baseName(name),
      raws[0].color,
    );
  else
    raws.forEach((r, i) =>
      D.addRaw(r, { name: r.name ? r.name : r.mat || `${baseName(name)} ${i + 1}`, path: [], color: r.color }),
    );
  return D.doc;
}

export function readPly(bytes, name) {
  let e = -1;
  for (let i = 0; i < Math.min(bytes.length, 20000); i++)
    if (bytes[i] === 101 && String.fromCharCode(...bytes.subarray(i, i + 10)) === 'end_header') {
      e = i + 10;
      break;
    }
  if (e < 0) throw new Error('UNREADABLE');
  while (bytes[e] !== 10) e++;
  e++;
  const H = text(bytes.subarray(0, e)).split(/\r?\n/),
    els = [];
  let fmt = 'ascii';
  for (const l of H) {
    const w = l.trim().split(/\s+/);
    if (w[0] === 'format') fmt = w[1];
    else if (w[0] === 'element') els.push({ name: w[1], n: +w[2], p: [] });
    else if (w[0] === 'property')
      els.at(-1).p.push(w[1] === 'list' ? { list: 1, ct: w[2], t: w[3], name: w[4] } : { t: w[1], name: w[2] });
  }
  const S = {
    char: 1,
    uchar: 1,
    int8: 1,
    uint8: 1,
    short: 2,
    ushort: 2,
    int16: 2,
    uint16: 2,
    int: 4,
    uint: 4,
    int32: 4,
    uint32: 4,
    float: 4,
    float32: 4,
    double: 8,
    float64: 8,
  };
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    le = fmt !== 'binary_big_endian';
  let o = e;
  const R = {
    char: (a) => dv.getInt8(a),
    int8: (a) => dv.getInt8(a),
    uchar: (a) => dv.getUint8(a),
    uint8: (a) => dv.getUint8(a),
    short: (a) => dv.getInt16(a, le),
    int16: (a) => dv.getInt16(a, le),
    ushort: (a) => dv.getUint16(a, le),
    uint16: (a) => dv.getUint16(a, le),
    int: (a) => dv.getInt32(a, le),
    int32: (a) => dv.getInt32(a, le),
    uint: (a) => dv.getUint32(a, le),
    uint32: (a) => dv.getUint32(a, le),
    float: (a) => dv.getFloat32(a, le),
    float32: (a) => dv.getFloat32(a, le),
    double: (a) => dv.getFloat64(a, le),
    float64: (a) => dv.getFloat64(a, le),
  };
  let tok = null,
    ti = 0;
  if (fmt === 'ascii') tok = text(bytes.subarray(e)).split(/\s+/).filter(Boolean);
  const rd = (t) => {
    if (tok) return +tok[ti++];
    const v = R[t](o);
    o += S[t];
    return v;
  };
  let pos = null,
    col = null;
  const I = [];
  for (const el of els) {
    const cx = el.p.findIndex((q) => /^(red|r|diffuse_red)$/.test(q.name)),
      px = el.p.findIndex((q) => q.name === 'x');
    if (el.name === 'vertex') {
      pos = new Float32Array(el.n * 3);
      if (cx >= 0) col = new Uint8Array(el.n * 3);
    }
    for (let i = 0; i < el.n; i++)
      el.p.forEach((q, k) => {
        if (q.list) {
          const c = rd(q.ct),
            a = [];
          for (let j = 0; j < c; j++) a.push(rd(q.t));
          if (/vert/.test(q.name)) for (let j = 2; j < c; j++) I.push(a[0], a[j - 1], a[j]);
          return;
        }
        const v = rd(q.t);
        if (el.name !== 'vertex') return;
        if (k >= px && k < px + 3) pos[3 * i + k - px] = v;
        else if (cx >= 0 && k >= cx && k < cx + 3) col[3 * i + k - cx] = S[q.t] > 1 ? v * 255 : v;
      });
  }
  if (!I.length) throw new Error(pos?.length ? 'POINTS_ONLY' : 'UNREADABLE');
  const D = new DocBuilder(name, 'ply'),
    raw = { pos, idx: new Uint32Array(I), col };
  guessUnits(D, [raw]);
  addMaybeSplit(D, raw, baseName(name), null);
  return D.doc;
}

// ---- VRML ----
function parseVrml(s) {
  let i = 0;
  const n = s.length,
    defs = new Map();
  const ws = () => {
    for (;;) {
      const c = s.charCodeAt(i);
      if (c === 35) {
        while (i < n && s.charCodeAt(i) !== 10) i++;
      } else if (c <= 32 || c === 44) i++;
      else return;
    }
  };
  const word = () => {
    ws();
    const a = i;
    while (i < n) {
      const c = s.charCodeAt(i);
      if (c <= 32 || c === 44 || c === 123 || c === 125 || c === 91 || c === 93 || c === 35) break;
      i++;
    }
    return s.slice(a, i);
  };
  const isNum = () => {
    const c = s.charCodeAt(i);
    return (c >= 48 && c <= 57) || c === 45 || c === 46 || c === 43;
  };
  const nums = (end) => {
    const a = [];
    for (;;) {
      ws();
      if (i >= n || (end && s[i] === end)) break;
      if (!isNum()) break;
      const w = word();
      a.push(+w);
    }
    return a;
  };
  function value() {
    ws();
    const c = s[i];
    if (c === '[') {
      i++;
      ws();
      if (isNum()) {
        const a = nums(']');
        ws();
        if (s[i] === ']') i++;
        return a;
      }
      const a = [];
      while (i < n) {
        ws();
        if (s[i] === ']') {
          i++;
          break;
        }
        const v = value();
        if (v === undefined) break;
        a.push(v);
      }
      return a;
    }
    if (c === '"') {
      let e = ++i;
      while (e < n && s[e] !== '"') {
        if (s[e] === '\\') e++;
        e++;
      }
      const v = s.slice(i, e);
      i = e + 1;
      return v;
    }
    if (isNum()) return nums();
    const w = word();
    if (!w) {
      i++;
      return undefined;
    }
    if (w === 'TRUE') return true;
    if (w === 'FALSE') return false;
    if (w === 'NULL') return null;
    if (w === 'USE') return defs.get(word());
    if (w === 'DEF') {
      const nm = word();
      const v = value();
      defs.set(nm, v);
      return v;
    }
    ws();
    if (s[i] === '{') {
      i++;
      return node(w);
    }
    return w;
  }
  function node(type) {
    const o = { type };
    for (;;) {
      ws();
      if (i >= n) return o;
      if (s[i] === '}') {
        i++;
        return o;
      }
      const f = word();
      if (!f) {
        i++;
        continue;
      }
      if (f === 'DEF' || f === 'USE' || f === 'ROUTE') {
        if (f === 'ROUTE') {
          while (i < n && s[i] !== '\n') i++;
        } else ((i -= f.length), value());
        continue;
      }
      o[f] = value();
    }
  }
  const out = [];
  while (i < n) {
    ws();
    if (i >= n) break;
    const v = value();
    if (v && typeof v === 'object') out.push(v);
  }
  return out;
}
export function rawFromVrml(bytes, scale = 2.54) {
  const roots = parseVrml(text(bytes)),
    pos = [],
    col = [],
    faceOf = [],
    idx = [];
  let f = 0;
  const rot = (a) => {
    const [x, y, z, t] = a,
      c = Math.cos(t),
      s = Math.sin(t),
      l = Math.hypot(x, y, z) || 1,
      u = x / l,
      v = y / l,
      w = z / l,
      k = 1 - c;
    return [
      c + u * u * k,
      v * u * k + w * s,
      w * u * k - v * s,
      0,
      u * v * k - w * s,
      c + v * v * k,
      w * v * k + u * s,
      0,
      u * w * k + v * s,
      v * w * k - u * s,
      c + w * w * k,
      0,
      0,
      0,
      0,
      1,
    ];
  };
  const T = (t) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, t[0], t[1], t[2], 1],
    S = (t) => [t[0], 0, 0, 0, 0, t[1], 0, 0, 0, 0, t[2], 0, 0, 0, 0, 1];
  const list = (v) => (Array.isArray(v) ? v : v ? [v] : []);
  (function walk(ns, m) {
    for (const nd of ns) {
      if (!nd || typeof nd !== 'object') continue;
      if (nd.type === 'Transform' || nd.type === 'Group' || nd.type === 'Switch' || nd.type === 'Anchor') {
        let k = m;
        if (nd.translation) k = mulMat(k, T(nd.translation));
        if (nd.rotation) k = mulMat(k, rot(nd.rotation));
        if (nd.scale) k = mulMat(k, S(nd.scale));
        walk(list(nd.children || nd.choice), k);
      } else if (nd.type === 'Shape') {
        const g = nd.geometry,
          mt = nd.appearance?.material,
          c = (mt?.diffuseColor || [0.8, 0.8, 0.8]).map((v) => Math.round(v * 255));
        if (!g || g.type !== 'IndexedFaceSet' || !g.coord?.point || !g.coordIndex) continue;
        const P = applyMat(m, g.coord.point),
          base = pos.length / 3;
        for (let i = 0; i < P.length; i++) pos.push(P[i] * scale);
        for (let i = 0; i < P.length / 3; i++) col.push(c[0], c[1], c[2]);
        const flip = g.ccw === false;
        let poly = [];
        for (const k of [...g.coordIndex, -1]) {
          if (k >= 0) {
            poly.push(k + base);
            continue;
          }
          for (let j = 2; j < poly.length; j++) {
            flip ? idx.push(poly[0], poly[j], poly[j - 1]) : idx.push(poly[0], poly[j - 1], poly[j]);
            faceOf.push(f);
          }
          if (poly.length > 2) f++;
          poly = [];
        }
      }
    }
  })(roots, IDENT);
  if (!idx.length) return null;
  return { pos: new Float32Array(pos), idx: new Uint32Array(idx), col: new Uint8Array(col) };
}
export function readWrl(bytes, name) {
  const raw = rawFromVrml(bytes);
  if (!raw) throw new Error('UNREADABLE');
  const D = new DocBuilder(name, 'wrl');
  D.addRaw(raw, { name: baseName(name) });
  return D.doc;
}

// ---- 3MF ----
function xmlTags(s, cb) {
  let i = 0;
  while ((i = s.indexOf('<', i)) >= 0) {
    const c = s.charCodeAt(i + 1);
    if (c === 63) {
      i = s.indexOf('?>', i);
      if (i < 0) return;
      continue;
    }
    if (c === 33) {
      i = s.startsWith('<!--', i) ? s.indexOf('-->', i) : s.indexOf('>', i);
      if (i < 0) return;
      continue;
    }
    const e = s.indexOf('>', i);
    if (e < 0) return;
    if (c === 47) cb(s.slice(i + 2, e).trim(), null, true);
    else cb(null, i + 1, false, e);
    i = e;
  }
}
const tagName = (s, a) => {
  let i = a;
  for (;;) {
    const c = s.charCodeAt(i);
    if (c <= 32 || c === 47 || c === 62) break;
    i++;
  }
  return s.slice(a, i);
};
const attrs = (s, a, e) => {
  const o = {};
  const re = /([\w:.-]+)\s*=\s*"([^"]*)"|([\w:.-]+)\s*=\s*'([^']*)'/g;
  const q = s.slice(a, e);
  for (let m; (m = re.exec(q));) {
    const k = m[1] || m[3];
    o[k.includes(':') && k !== 'p:path' ? k.split(':').pop() : k] = (m[2] ?? m[4])
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');
  }
  return o;
};
function numAttrs(s, a, e, out, keys) {
  // fast path for vertex and triangle tags
  for (let i = a; i < e; i++) {
    if (s.charCodeAt(i) !== 61) continue;
    const q = i + 2;
    let z = q;
    while (s.charCodeAt(z) !== 34 && s.charCodeAt(z) !== 39) z++;
    let k = i - 1;
    while (s.charCodeAt(k) <= 32) k--;
    let b = k;
    while (s.charCodeAt(b) > 32) b--;
    const j = keys[s.slice(b + 1, k + 1)];
    if (j !== undefined) out[j] = +s.slice(q, z);
    i = z;
  }
}
const mat3mf = (t) => {
  if (!t) return IDENT;
  const m = t.trim().split(/\s+/).map(Number);
  return m.length === 12
    ? [m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, m[9], m[10], m[11], 1]
    : IDENT;
};
const VK = { x: 0, y: 1, z: 2 },
  TK = { v1: 0, v2: 1, v3: 2, pid: 3, p1: 4 };

export function read3mf(files, name) {
  const get = (p) => files[p.replace(/^\//, '')];
  const models = Object.keys(files).filter((k) => /\.model$/i.test(k));
  if (!models.length) throw new Error('UNREADABLE');
  const objs = new Map(),
    colors = new Map();
  let root = models.find((k) => /3dmodel\.model$/i.test(k)) || models[0],
    unit = 1;
  const build = [];
  for (const mf of models) {
    const s = text(files[mf]),
      key = (id) => mf + '#' + id;
    let cur = null,
      mesh = null,
      cg = null;
    const nb = [0, 0, 0, -1, 0];
    xmlTags(s, (close, a, isClose, e) => {
      if (isClose) {
        const t = close.split(':').pop();
        if (t === 'object') cur = null;
        if (t === 'basematerials' || t === 'colorgroup') cg = null;
        return;
      }
      const c0 = s.charCodeAt(a),
        c1 = s.charCodeAt(a + 1);
      if (mesh && c0 === 118 && c1 === 101 && s.charCodeAt(a + 6) <= 32) {
        numAttrs(s, a + 6, e, nb, VK);
        mesh.v.push(nb[0], nb[1], nb[2]);
        return;
      }
      if (mesh && c0 === 116 && s.startsWith('triangle', a) && s.charCodeAt(a + 8) <= 32) {
        nb[3] = -1;
        nb[4] = 0;
        numAttrs(s, a + 8, e, nb, TK);
        mesh.t.push(nb[0], nb[1], nb[2]);
        if (nb[3] >= 0) {
          mesh.p = mesh.p || [];
          mesh.p[mesh.t.length / 3 - 1] = [nb[3], nb[4]];
        }
        return;
      }
      const t = tagName(s, a).split(':').pop(),
        o = attrs(s, a, e);
      if (t === 'model') {
        if (mf === root)
          unit = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 }[o.unit] || 1;
      } else if (t === 'object') {
        cur = { id: o.id, name: o.name, type: o.type || 'model', pid: o.pid, pindex: +(o.pindex || 0), comps: [], mf };
        objs.set(key(o.id), cur);
      } else if (t === 'mesh' && cur) mesh = cur.mesh = { v: [], t: [], p: null };
      else if (t === 'component' && cur)
        cur.comps.push({
          to: (o['p:path'] ? o['p:path'].replace(/^\//, '') : mf) + '#' + o.objectid,
          m: mat3mf(o.transform),
        });
      else if (t === 'item' && mf === root)
        build.push({
          to: (o['p:path'] ? o['p:path'].replace(/^\//, '') : mf) + '#' + o.objectid,
          id: o.objectid,
          m: mat3mf(o.transform),
        });
      else if (t === 'basematerials' || t === 'colorgroup') {
        cg = [];
        colors.set(key(o.id), cg);
      } else if (cg && t === 'base') cg.push(hex(o.displaycolor || '#cccccc'));
      else if (cg && t === 'color') cg.push(hex(o.color || '#cccccc'));
    });
  }
  // names and filament colours written by Bambu Studio and Orca
  const meta = new Map();
  let fil = [];
  const ms = get('Metadata/model_settings.config');
  if (ms) {
    const s = text(ms);
    let ob = null,
      pt = null;
    xmlTags(s, (close, a, isClose, e) => {
      if (isClose) {
        if (close === 'part') pt = null;
        if (close === 'object') ob = null;
        return;
      }
      const t = tagName(s, a),
        o = attrs(s, a, e);
      if (t === 'object') {
        ob = { parts: new Map() };
        meta.set(o.id, ob);
      } else if (t === 'part' && ob) {
        pt = { subtype: o.subtype };
        ob.parts.set(o.id, pt);
      } else if (t === 'metadata' && ob) {
        const w = pt || ob;
        if (o.key) w[o.key] = o.value;
      }
    });
  }
  const ps = get('Metadata/project_settings.config');
  if (ps) {
    try {
      const j = JSON.parse(text(ps));
      fil = (j.filament_colour || j.filament_color || []).map(hex);
    } catch {
      /* not JSON */
    }
  }
  const D = new DocBuilder(name, '3mf');
  let k = 0;
  const colorOf = (o) => {
    const c = colors.get(o.mf + '#' + o.pid);
    return c ? c[o.pindex] || null : null;
  };
  const emit = (to, m, path, nm, info, depth) => {
    const o = objs.get(to);
    if (!o || depth > 12 || o.type === 'support' || o.type === 'other') return;
    const label = nm || o.name;
    if (o.mesh?.t.length) {
      let pos = applyMat(m, new Float32Array(o.mesh.v));
      if (unit !== 1) for (let i = 0; i < pos.length; i++) pos[i] *= unit;
      let idx = new Uint32Array(o.mesh.t),
        color = info?.extruder && fil[info.extruder - 1] ? fil[info.extruder - 1] : colorOf(o),
        col = null;
      const det =
        m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]);
      if (det < 0)
        for (let i = 0; i < idx.length; i += 3) {
          const q = idx[i];
          idx[i] = idx[i + 1];
          idx[i + 1] = q;
        }
      if (o.mesh.p) {
        // painted triangles need their own corners
        const P = new Float32Array(idx.length * 3);
        col = new Uint8Array(idx.length * 3);
        const base = color || [200, 200, 200];
        for (let i = 0; i < idx.length; i++) {
          const p = o.mesh.p[(i / 3) | 0],
            c = (p && colors.get(o.mf + '#' + p[0])?.[p[1]]) || base;
          for (let j = 0; j < 3; j++) {
            P[3 * i + j] = pos[3 * idx[i] + j];
            col[3 * i + j] = c[j];
          }
        }
        pos = P;
        idx = null;
      }
      k++;
      D.addRaw(
        { pos, idx, col },
        { name: (label || `Object ${k}`).replace(/\.(stl|step|stp|obj|3mf)$/i, ''), path, color },
      );
    }
    const only = o.comps.length === 1;
    for (const c of o.comps) {
      const cid = c.to.split('#').pop(),
        inf = info?.parts?.get(cid);
      if (inf && /modifier|negative|support/.test(inf.subtype || '')) continue;
      emit(
        c.to,
        mulMat(m, c.m),
        only || !label ? path : [...path, label],
        inf?.name || (only ? label : ''),
        { extruder: +(inf?.extruder || info?.extruder || 0) },
        depth + 1,
      );
    }
  };
  const items = build.length ? build : [...objs.keys()].map((to) => ({ to, id: to.split('#').pop(), m: IDENT }));
  for (const it of items) {
    const mt = meta.get(it.id);
    emit(it.to, it.m, [], mt?.name, mt ? { extruder: +(mt.extruder || 0), parts: mt.parts } : null, 0);
  }
  if (!D.doc.parts.length) throw new Error('UNREADABLE');
  return D.doc;
}

// Meshes that the page already unpacked (GLB, FBX, DAE)
export function readPlain(list, name, format) {
  const D = new DocBuilder(name, format);
  list.forEach((r, i) =>
    D.addRaw(r.raw, {
      name: r.name || `Part ${i + 1}`,
      path: r.path || [],
      color: r.color,
      tex: r.tex,
      alpha: r.alpha,
      metal: r.metal,
    }),
  );
  return D.doc;
}
