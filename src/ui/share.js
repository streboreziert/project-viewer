// Everything that leaves the viewer: pictures, STL, 3MF, DXF, GLB, parts lists and the one file anyone can open
import * as THREE from 'three';
import { gzipSync, zipSync, strToU8 } from 'fflate';
import { layFlat, faces, faceChains, edgeAt } from './analyse.js';
import { gunzip, unb64 } from './engine.js';
import { toast } from './dom.js';
import { desk, FILES } from './desk.js';
const { Vector3, Matrix4 } = THREE;

export const safe = (s) =>
  s
    .replace(/[^\p{L}\p{N}._ -]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90) || 'part';
// A browser puts the file in Downloads. The desktop app asks where it should go.
export async function save(name, data, type = 'application/octet-stream', said = `Saved ${name}.`) {
  const b = data instanceof Blob ? data : new Blob([data], { type });
  if (desk) {
    let at = null;
    try {
      at = await desk.save(name, await b.arrayBuffer());
    } catch (e) {
      console.warn(e);
      toast('That could not be saved there. The disk may be full or the folder locked.', { bad: true });
      return;
    }
    if (at) toast(said, { ms: 8000, action: [`Show in ${FILES}`, () => desk.reveal(at)] });
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(b);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  toast(said);
}

// ---- meshes ----
function eachTri(p, M, f) {
  const { pos, idx } = p.geo,
    a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    flip = M.determinant() < 0;
  for (let i = 0; i < idx.length; i += 3) {
    a.fromArray(pos, idx[i] * 3).applyMatrix4(M);
    b.fromArray(pos, idx[i + (flip ? 2 : 1)] * 3).applyMatrix4(M);
    c.fromArray(pos, idx[i + (flip ? 1 : 2)] * 3).applyMatrix4(M);
    f(a, b, c);
  }
}
export function stl(list) {
  // [{ part, m }]
  let n = 0;
  for (const { part } of list) n += part.geo.idx.length / 3;
  const buf = new ArrayBuffer(84 + n * 50),
    dv = new DataView(buf);
  new Uint8Array(buf).set(strToU8('Made with Project Viewer, millimetres'));
  dv.setUint32(80, n, true);
  let o = 84;
  const u = new Vector3(),
    v = new Vector3();
  for (const { part, m } of list)
    eachTri(part, m, (a, b, c) => {
      u.subVectors(b, a);
      v.subVectors(c, a);
      u.cross(v).normalize();
      for (const q of [u, a, b, c]) {
        dv.setFloat32(o, q.x, true);
        dv.setFloat32(o + 4, q.y, true);
        dv.setFloat32(o + 8, q.z, true);
        o += 12;
      }
      o += 2;
    });
  return new Uint8Array(buf);
}
export const inPlace = (p) => ({ part: p, m: p.base });
export const flat = (p) => ({ part: p, m: layFlat(p.geo).m });

export function threeMf(plate, name) {
  // [{ part, m }] with m on the bed
  const objs = new Map(),
    items = [],
    esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  let x = '';
  const f = (v) => +v.toFixed(5);
  for (const { part, m } of plate) {
    const g = part.geo;
    if (!objs.has(g)) {
      const id = objs.size + 1;
      objs.set(g, id);
      const seen = new Map(),
        re = new Uint32Array(g.pos.length / 3);
      let vs = '',
        n = 0;
      for (let i = 0; i < re.length; i++) {
        const k = `${f(g.pos[3 * i])} ${f(g.pos[3 * i + 1])} ${f(g.pos[3 * i + 2])}`;
        let j = seen.get(k);
        if (j === undefined) {
          j = n++;
          seen.set(k, j);
          const [a, b, c] = k.split(' ');
          vs += `<vertex x="${a}" y="${b}" z="${c}"/>`;
        }
        re[i] = j;
      }
      let ts = '';
      for (let i = 0; i < g.idx.length; i += 3) {
        const a = re[g.idx[i]],
          b = re[g.idx[i + 1]],
          c = re[g.idx[i + 2]];
        if (a !== b && b !== c && a !== c) ts += `<triangle v1="${a}" v2="${b}" v3="${c}"/>`;
      }
      x += `<object id="${id}" type="model" name="${esc(part.name)}"><mesh><vertices>${vs}</vertices><triangles>${ts}</triangles></mesh></object>`;
    }
    const e = m.elements;
    items.push(
      `<item objectid="${objs.get(g)}" transform="${[e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10], e[12], e[13], e[14]].map(f).join(' ')}"/>`,
    );
  }
  const model = `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Title">${esc(name)}</metadata><metadata name="Application">Project Viewer</metadata><resources>${x}</resources><build>${items.join('')}</build></model>`;
  return zipSync(
    {
      '[Content_Types].xml': strToU8(
        '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>',
      ),
      '_rels/.rels': strToU8(
        '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>',
      ),
      '3D/3dmodel.model': strToU8(model),
    },
    { level: 6 },
  );
}
// fill beds: best short side fit, quarter turns allowed
export function plates(parts, bed, gap = 5) {
  const items = parts.map((p) => ({ p, L: layFlat(p.geo) })).sort((a, b) => b.L.w * b.L.d - a.L.w * a.L.d),
    out = [],
    big = [],
    M = 3,
    W = bed.w - 2 * M,
    D = bed.d - 2 * M;
  const fresh = () => {
    const pl = { free: [[0, 0, W + gap, D + gap]], put: [] };
    if (bed.keep) cut(pl, [0, 0, bed.keep[0] - M + gap, bed.keep[1] - M + gap]);
    out.push(pl);
    return pl;
  };
  const cut = (pl, r) => {
    const n = [];
    for (const f of pl.free) {
      if (r[0] >= f[0] + f[2] || r[0] + r[2] <= f[0] || r[1] >= f[1] + f[3] || r[1] + r[3] <= f[1]) {
        n.push(f);
        continue;
      }
      if (r[0] > f[0]) n.push([f[0], f[1], r[0] - f[0], f[3]]);
      if (r[0] + r[2] < f[0] + f[2]) n.push([r[0] + r[2], f[1], f[0] + f[2] - r[0] - r[2], f[3]]);
      if (r[1] > f[1]) n.push([f[0], f[1], f[2], r[1] - f[1]]);
      if (r[1] + r[3] < f[1] + f[3]) n.push([f[0], r[1] + r[3], f[2], f[1] + f[3] - r[1] - r[3]]);
    }
    pl.free = n.filter(
      (a, i) =>
        !n.some(
          (b, j) =>
            i !== j &&
            a[0] >= b[0] &&
            a[1] >= b[1] &&
            a[0] + a[2] <= b[0] + b[2] &&
            a[1] + a[3] <= b[1] + b[3] &&
            (i > j || a.some((v, k) => v !== b[k])),
        ),
    );
  };
  for (const { p, L } of items) {
    const fits = (w, d) => w <= W && d <= D && L.h <= bed.h;
    if (!fits(L.w, L.d) && !fits(L.d, L.w)) {
      big.push(p);
      continue;
    }
    let best = null;
    const look = (pl) => {
      for (const f of pl.free)
        for (const t of [0, 1]) {
          const w = (t ? L.d : L.w) + gap,
            d = (t ? L.w : L.d) + gap;
          if (w <= f[2] + 1e-6 && d <= f[3] + 1e-6) {
            const s = Math.min(f[2] - w, f[3] - d) + (f[0] + f[1]) * 1e-4;
            if (!best || s < best.s) best = { s, pl, x: f[0], y: f[1], w, d, t };
          }
        }
    };
    for (const pl of out) {
      look(pl);
      if (best) break;
    }
    if (!best) look(fresh());
    if (!best) {
      big.push(p);
      continue;
    }
    cut(best.pl, [best.x, best.y, best.w, best.d]);
    const m = L.m.clone();
    if (best.t) m.premultiply(new Matrix4().makeRotationZ(Math.PI / 2));
    m.premultiply(new Matrix4().makeTranslation(M + best.x + (best.w - gap) / 2, M + best.y + (best.d - gap) / 2, 0));
    best.pl.put.push({ part: p, m });
  }
  return { plates: out.filter((o) => o.put.length).map((o) => o.put), big };
}

export function glb(parts) {
  // metres, Y up
  const bin = [],
    J = {
      asset: { version: '2.0', generator: 'Project Viewer' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ name: 'Model', matrix: [0.001, 0, 0, 0, 0, 0, -0.001, 0, 0, 0.001, 0, 0, 0, 0, 0, 1], children: [] }],
      meshes: [],
      materials: [],
      accessors: [],
      bufferViews: [],
      buffers: [{ byteLength: 0 }],
    };
  let off = 0;
  const add = (a, target, type, ct, mm) => {
    const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
    J.bufferViews.push({ buffer: 0, byteOffset: off, byteLength: u.length, target });
    bin.push(u);
    off += u.length;
    const pad = (4 - (off % 4)) % 4;
    if (pad) {
      bin.push(new Uint8Array(pad));
      off += pad;
    }
    J.accessors.push({
      bufferView: J.bufferViews.length - 1,
      componentType: ct,
      count: a.length / { VEC3: 3, SCALAR: 1 }[type],
      type,
      ...(mm || {}),
    });
    return J.accessors.length - 1;
  };
  const acc = new Map(),
    mesh = new Map();
  for (const p of parts) {
    const g = p.geo;
    if (!acc.has(g)) {
      const a = {
        POSITION: add(g.pos, 34962, 'VEC3', 5126, { min: g.box.slice(0, 3), max: g.box.slice(3) }),
        NORMAL: add(g.nor, 34962, 'VEC3', 5126),
      };
      if (g.col) {
        const c = new Float32Array(g.col.length);
        for (let i = 0; i < c.length; i++) {
          const v = g.col[i] / 255;
          c[i] = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        }
        a.COLOR_0 = add(c, 34962, 'VEC3', 5126);
      }
      acc.set(g, { a, i: add(g.idx, 34963, 'SCALAR', 5125) });
    }
    const c = g.col ? [1, 1, 1] : p.color.toArray(),
      k = acc.get(g).i + '|' + c.map((v) => v.toFixed(4));
    if (!mesh.has(k)) {
      J.materials.push({
        pbrMetallicRoughness: { baseColorFactor: [...c, 1], metallicFactor: p.metal ? 0.5 : 0, roughnessFactor: 0.7 },
      });
      J.meshes.push({
        name: p.name,
        primitives: [{ attributes: acc.get(g).a, indices: acc.get(g).i, material: J.materials.length - 1 }],
      });
      mesh.set(k, J.meshes.length - 1);
    }
    J.nodes.push({ name: p.name, mesh: mesh.get(k), matrix: p.base.elements.map((v) => +v.toFixed(8)) });
    J.nodes[0].children.push(J.nodes.length - 1);
  }
  J.buffers[0].byteLength = off;
  let js = strToU8(JSON.stringify(J));
  const jp = (4 - (js.length % 4)) % 4;
  if (jp) {
    const q = new Uint8Array(js.length + jp).fill(32);
    q.set(js);
    js = q;
  }
  const tot = 12 + 8 + js.length + 8 + off,
    o = new Uint8Array(tot),
    dv = new DataView(o.buffer);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, tot, true);
  dv.setUint32(12, js.length, true);
  dv.setUint32(16, 0x4e4f534a, true);
  o.set(js, 20);
  let q = 20 + js.length;
  dv.setUint32(q, off, true);
  dv.setUint32(q + 4, 0x004e4942, true);
  q += 8;
  for (const b of bin) {
    o.set(b, q);
    q += b.length;
  }
  return o;
}

// outline of the face a part rests on, with real circles and arcs
export function partDxf(p) {
  const g = p.geo,
    L = layFlat(g),
    F = faces(g),
    z = new Vector3(L.m.elements[2], L.m.elements[6], L.m.elements[10]),
    rest = new Set();
  let area = 0;
  F.forEach((f, i) => {
    if (f.type === 'plane' && f.n[0] * z.x + f.n[1] * z.y + f.n[2] * z.z < -0.9995) {
      const h = new Vector3(...f.mid).applyMatrix4(L.m).z;
      if (h < L.h * 0.02 + 0.02) {
        rest.add(i);
        area += f.area;
      }
    }
  });
  if (!rest.size || area < L.w * L.d * 0.08) return null;
  const o = [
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
    v = new Vector3(),
    T = (q) => {
      v.fromArray(q).applyMatrix4(L.m);
      return [v.x + L.w / 2, v.y + L.d / 2];
    },
    n = (x) => x.toFixed(5),
    done = new Set(),
    FC = faceChains(g);
  for (const f of rest)
    for (const c of FC.get(f) || []) {
      if (rest.has(g.chainFaces[2 * c]) && rest.has(g.chainFaces[2 * c + 1])) continue;
      for (let i = g.chainStart[c]; i < g.chainStart[c + 1]; i++) {
        const k = c + '.' + i;
        if (done.has(k)) continue;
        const e = edgeAt(g, c, i);
        for (const s of e.segs) done.add(c + '.' + s);
        if (e.type === 'circle') {
          const q = T(e.c);
          if (e.full) {
            o.push('0', 'CIRCLE', '8', 'CUT', '10', n(q[0]), '20', n(q[1]), '40', n(e.r));
            continue;
          }
          const m = e.segs[Math.floor(e.segs.length / 2)] * 6,
            a = T(e.ends[0]),
            b = T(e.ends[1]),
            h = T([g.seg[m], g.seg[m + 1], g.seg[m + 2]]),
            A = (r) => ((Math.atan2(r[1] - q[1], r[0] - q[0]) * 180) / Math.PI + 360) % 360;
          let a0 = A(a),
            a1 = A(b);
          const am = A(h),
            inside = (x, y, w) => (w - x + 360) % 360 <= (y - x + 360) % 360;
          if (!inside(a0, a1, am)) [a0, a1] = [a1, a0];
          o.push('0', 'ARC', '8', 'CUT', '10', n(q[0]), '20', n(q[1]), '40', n(e.r), '50', n(a0), '51', n(a1));
        } else if (e.type === 'line') {
          const a = T(e.ends[0]),
            b = T(e.ends[1]);
          o.push('0', 'LINE', '8', 'CUT', '10', n(a[0]), '20', n(a[1]), '11', n(b[0]), '21', n(b[1]));
        } else
          for (const s of e.segs) {
            const a = T([g.seg[6 * s], g.seg[6 * s + 1], g.seg[6 * s + 2]]),
              b = T([g.seg[6 * s + 3], g.seg[6 * s + 4], g.seg[6 * s + 5]]);
            o.push('0', 'LINE', '8', 'CUT', '10', n(a[0]), '20', n(a[1]), '11', n(b[0]), '21', n(b[1]));
          }
      }
    }
  o.push('0', 'ENDSEC', '0', 'EOF');
  return o.join('\n') + '\n';
}

export function csv(rows, pcb) {
  const q = (s) => (/[",;\n]/.test(String(s)) ? `"${String(s).replace(/"/g, '""')}"` : String(s));
  const L = pcb
    ? [['Item', 'Quantity', 'Value', 'Footprint', 'Designators', 'Part number', 'Fitted']]
    : [['Item', 'Quantity', 'Name', 'Length mm', 'Width mm', 'Height mm', 'Volume cm3']];
  for (const r of rows) {
    if (pcb) {
      if (r.board) continue;
      L.push([
        L.length,
        r.qty,
        r.name,
        r.sub || '',
        (r.refs || []).join(' '),
        r.p.info?.mpn || '',
        r.p.info?.dnp ? 'no' : 'yes',
      ]);
    } else {
      const f = layFlat(r.p.geo);
      L.push([r.n, r.qty, r.name, f.w.toFixed(2), f.d.toFixed(2), f.h.toFixed(2), (r.p.geo.vol / 1000).toFixed(3)]);
    }
  }
  return '\ufeff' + L.map((l) => l.map(q).join(',')).join('\r\n') + '\r\n';
}
export const zip = (o) => zipSync(o, { level: 6 });

// ---- a project folded into one file ----
export function pack(o) {
  const bufs = [];
  let off = 0;
  const walk = (v) => {
    if (ArrayBuffer.isView(v)) {
      const r = { $: v.constructor.name, o: off, n: v.length },
        u = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
      bufs.push([off, u]);
      off += Math.ceil(u.length / 4) * 4;
      return r;
    }
    if (Array.isArray(v)) return v.length && typeof v[0] !== 'object' ? v : v.map(walk);
    if (v && typeof v === 'object') {
      const r = {};
      for (const k in v) if (k[0] !== '_' && typeof v[k] !== 'function') r[k] = walk(v[k]);
      return r;
    }
    return v;
  };
  const j = strToU8(JSON.stringify(walk(o))),
    h = Math.ceil((8 + j.length) / 4) * 4,
    out = new Uint8Array(h + off);
  new DataView(out.buffer).setUint32(0, j.length, true);
  out.set(j, 8);
  for (const [a, u] of bufs) out.set(u, h + a);
  return out;
}
export function unpack(u) {
  const b = u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength),
    n = new DataView(b).getUint32(0, true),
    j = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 8, n))),
    h = Math.ceil((8 + n) / 4) * 4,
    A = { Float32Array, Uint32Array, Uint16Array, Uint8Array, Int32Array, Float64Array, Int8Array };
  const walk = (v) => {
    if (Array.isArray(v)) return v.length && typeof v[0] !== 'object' ? v : v.map(walk);
    if (v && typeof v === 'object') {
      if (v.$ && A[v.$]) return new A[v.$](b.slice(h + v.o, h + v.o + v.n * A[v.$].BYTES_PER_ELEMENT));
      for (const k in v) v[k] = walk(v[k]);
    }
    return v;
  };
  return walk(j);
}
const b64 = (u) => {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
};
export async function gz(u) {
  if (typeof CompressionStream === 'function')
    return new Uint8Array(
      await new Response(new Blob([u]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer(),
    );
  return gzipSync(u);
}
export async function standalone(title, data) {
  const t = (id) => document.getElementById(id)?.textContent || '',
    esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;'),
    S = (id, type, body) => `<script id="${id}"${type ? ` type="${type}"` : ''}>${body}</scr` + 'ipt>\n';
  const body = b64(await gz(pack(data)));
  return `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${esc(title)}</title>\n<style id="pv-css">${t('pv-css')}</style>\n</head>\n<body>\n<div id="app"></div>\n${S('pv-credits', 'text/plain', t('pv-credits'))}${S('pv-worker', 'text/plain', t('pv-worker'))}${S('pv-project', 'text/plain', body)}${S('pv-main', '', t('pv-main'))}</body>\n</html>\n`;
}
export async function embedded() {
  const e = document.getElementById('pv-project'),
    s = e?.textContent.trim();
  if (!s) return null;
  const o = unpack(await gunzip(unb64(s)));
  e.textContent = '';
  return o;
}
