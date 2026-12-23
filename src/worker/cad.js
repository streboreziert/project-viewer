// STEP, IGES, BREP and FreeCAD through the Open CASCADE kernel
import { DocBuilder, finishMesh } from './geom.js';
import { rawFromVrml } from './meshes.js';
import { stepTree, listBodies, pickName } from './steptree.js';

let occtP = null;
export function setOcct(js, wasm) {
  occtP = null;
  setOcct.src = { js, wasm };
}
export function occt() {
  if (!occtP) {
    const s = setOcct.src;
    if (!s) throw new Error('NO_STEP');
    const factory = new Function(
      'var module={exports:{}},exports=module.exports;' +
        s.js +
        ';return typeof occtimportjs!=="undefined"?occtimportjs:module.exports;',
    )();
    occtP = factory({ wasmBinary: s.wasm });
  }
  return occtP;
}

const lin8 = (c) => {
  c = Math.max(0, Math.min(1, c));
  const s = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Math.round(s * 255);
};
const rgb = (c) => (c ? [lin8(c[0]), lin8(c[1]), lin8(c[2])] : null);
const same = (a, b) => (!a && !b) || (a && b && a[0] === b[0] && a[1] === b[1] && a[2] === b[2]);

// Join the solids of one product into one raw mesh, keeping each face apart.
function joinMeshes(meshes) {
  let nv = 0,
    ni = 0;
  for (const m of meshes) {
    nv += m.attributes.position.array.length;
    ni += m.index.array.length;
  }
  const pos = new Float32Array(nv),
    nor = new Float32Array(nv),
    idx = new Uint32Array(ni),
    faceOf = new Uint32Array(ni / 3);
  let vo = 0,
    io = 0,
    fo = 0;
  const spans = [];
  let hasNor = true;
  for (const m of meshes) {
    const p = m.attributes.position.array,
      n = m.attributes.normal?.array,
      ix = m.index.array,
      base = vo / 3;
    pos.set(p, vo);
    if (n) nor.set(n, vo);
    else hasNor = false;
    for (let i = 0; i < ix.length; i++) idx[io + i] = ix[i] + base;
    const mc = rgb(m.color);
    let c0 = 0;
    for (const f of m.brep_faces) {
      for (let t = f.first; t <= f.last; t++) faceOf[io / 3 + t] = fo;
      spans.push([io / 3 + f.first, io / 3 + f.last, rgb(f.color) || mc]);
      fo++;
      c0++;
    }
    if (!c0) {
      for (let t = 0; t < ix.length / 3; t++) faceOf[io / 3 + t] = fo;
      spans.push([io / 3, io / 3 + ix.length / 3 - 1, mc]);
      fo++;
    }
    vo += p.length;
    io += ix.length;
  }
  const first = spans[0]?.[2] ?? null,
    uniform = spans.every((s) => same(s[2], first));
  let col = null;
  if (!uniform) {
    col = new Uint8Array(nv).fill(190);
    for (const [a, b, c] of spans)
      if (c)
        for (let t = a; t <= b; t++)
          for (let k = 0; k < 3; k++) {
            const v = idx[3 * t + k] * 3;
            col[v] = c[0];
            col[v + 1] = c[1];
            col[v + 2] = c[2];
          }
  }
  return { raw: { pos, nor: hasNor ? nor : null, idx, faceOf, col }, color: uniform ? first : null };
}

export async function readCad(bytes, kind, name, opts = {}) {
  const O = await occt();
  const params = {
    linearUnit: 'millimeter',
    linearDeflectionType: 'bounding_box_ratio',
    linearDeflection: opts.lin || 0.001,
    angularDeflection: opts.ang || (bytes.length > 12e6 ? 0.5 : 0.32),
  };
  const r =
    kind === 'iges'
      ? O.ReadIgesFile(bytes, params)
      : kind === 'brep'
        ? O.ReadBrepFile(bytes, params)
        : O.ReadStepFile(bytes, params);
  if (!r || !r.success || !r.meshes?.length) throw new Error('UNREADABLE');
  opts.onStage?.('edges');
  const D = new DocBuilder(name, kind);
  const generic = (s) =>
    !s ||
    /^(open cascade|solid|compound|shape|unnamed|none|part)?[\s_\d.]*$/i.test(s) ||
    /^Open CASCADE STEP translator/i.test(s) ||
    /^=>\[/.test(s);
  let tree = null;
  if (kind === 'step') {
    try {
      tree = stepTree(new TextDecoder('latin1').decode(bytes));
    } catch {
      tree = null;
    }
  }
  const leaves = [];
  // walk the reader's tree next to the file's own tree for as long as they agree
  (function walk(n, t, path, inst) {
    if (n.meshes.length) leaves.push({ n, t, path, inst });
    const ok = t && t.kids.length === n.children.length && n.children.every((c, i) => c.name === t.kids[i].name);
    const label = t ? pickName(inst, t.name).name : n.name;
    n.children.forEach((c, i) =>
      walk(c, ok ? t.kids[i] : null, label ? [...path, label] : path, ok ? t.kids[i].inst : ''),
    );
  })(
    r.root.children.length === 1 && !r.root.name ? r.root.children[0] : r.root,
    tree?.length === 1 ? tree[0] : null,
    [],
    '',
  );
  const oneProduct = leaves.length === 1;
  const fileName = name.replace(/\.[^.]+$/, '');
  for (const { n, t, path, inst } of leaves) {
    const ms = n.meshes.map((i) => r.meshes[i]);
    const bodies = t && ms.length > 1 ? listBodies(t) : null;
    const own = pickName(inst, generic(n.name) ? '' : n.name);
    if (bodies && bodies.length === ms.length && new Set(bodies.map((b) => b.node)).size > 1 && !own.kind) {
      // a nested assembly: one part per product inside it
      const groups = new Map();
      bodies.forEach((b, i) => {
        if (!groups.has(b.node)) groups.set(b.node, { b, ms: [] });
        groups.get(b.node).ms.push(ms[i]);
      });
      for (const { b, ms: gm } of groups.values()) {
        const j = joinMeshes(gm),
          nm = pickName(b.inst, b.name);
        D.addRaw(j.raw, {
          name: generic(nm.name) ? own.name || `Body ${D.doc.parts.length + 1}` : nm.name,
          kind: nm.kind || undefined,
          path: [...path, ...b.path],
          color: j.color,
        });
      }
    } else if (oneProduct && ms.length > 1 && ms.length <= 2000) {
      ms.forEach((m, i) => {
        const j = joinMeshes([m]);
        D.addRaw(j.raw, { name: generic(m.name) ? `Body ${i + 1}` : m.name, path: [], color: j.color });
      });
    } else {
      const j = joinMeshes(ms);
      let nm = own.name;
      if (generic(nm))
        nm = !generic(ms[0].name) ? ms[0].name : oneProduct ? fileName : `Body ${D.doc.parts.length + 1}`;
      D.addRaw(j.raw, { name: nm, kind: own.kind || undefined, path, color: j.color, bodies: ms.length });
    }
  }
  if (r.root.children.length === 1 && !generic(r.root.children[0].name)) D.doc.title = r.root.children[0].name;
  // drop path levels that every part shares
  const P = D.doc.parts;
  while (P.length && P[0].path.length && P.every((p) => p.path[0] === P[0].path[0])) {
    if (!D.doc.title) D.doc.title = P[0].path[0];
    for (const p of P) p.path = p.path.slice(1);
  }
  return D.doc;
}

// ---- FreeCAD project: a zip with one shape file per object, put together by parts, groups, assemblies and links ----
const I4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const mul4 = (a, b) => {
  const o = new Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      o[4 * c + r] = a[r] * b[4 * c] + a[4 + r] * b[4 * c + 1] + a[8 + r] * b[4 * c + 2] + a[12 + r] * b[4 * c + 3];
  return o;
};
const undo = (m) => {
  const o = [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, 0, 0, 0, 1];
  for (let r = 0; r < 3; r++) o[12 + r] = -(o[r] * m[12] + o[4 + r] * m[13] + o[8 + r] * m[14]);
  return o;
};
const pose = ([x, y, z, a, b, c, w]) => {
  const l = Math.hypot(a, b, c, w) || 1;
  a /= l;
  b /= l;
  c /= l;
  w /= l;
  return [
    1 - 2 * (b * b + c * c),
    2 * (a * b + c * w),
    2 * (a * c - b * w),
    0,
    2 * (a * b - c * w),
    1 - 2 * (a * a + c * c),
    2 * (b * c + a * w),
    0,
    2 * (a * c + b * w),
    2 * (b * c - a * w),
    1 - 2 * (a * a + b * b),
    0,
    x,
    y,
    z,
    1,
  ];
};
export async function readFcstd(files, name) {
  const O = await occt(),
    T = (k) => (files[k] ? new TextDecoder().decode(files[k]) : ''),
    doc = T('Document.xml'),
    gui = T('GuiDocument.xml');
  if (!doc) throw new Error('UNREADABLE');
  const types = new Map([...doc.matchAll(/<Object\s+type="([^"]+)"\s+name="([^"]+)"/g)].map((m) => [m[2], m[1]])),
    data = doc.slice(doc.indexOf('<ObjectData')),
    by = new Map(),
    away = new Set();
  const where = (x) => {
    const q = ['Px', 'Py', 'Pz', 'Q0', 'Q1', 'Q2', 'Q3'].map((k) =>
      parseFloat(x.match(new RegExp(`\\b${k}="([^"]+)"`))?.[1]),
    );
    return q.some((v) => !Number.isFinite(v)) ? null : pose(q);
  };
  const list = (f) => {
    const b = files[f];
    if (!b || b.length < 5) return [];
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength),
      n = v.getUint32(0, true),
      dbl = b.length >= 4 + n * 56,
      out = [];
    for (let i = 0; i < n && 4 + (i + 1) * (dbl ? 56 : 28) <= b.length; i++)
      out.push(
        pose(
          [0, 1, 2, 3, 4, 5, 6].map((k) =>
            dbl ? v.getFloat64(4 + i * 56 + k * 8, true) : v.getFloat32(4 + i * 28 + k * 4, true),
          ),
        ),
      );
    return out;
  };
  for (const m of data.matchAll(/<Object\s+name="([^"]+)"[^>]*>([\s\S]*?)<\/Object>/g)) {
    const body = m[2],
      prop = (p) => {
        const i = body.search(new RegExp(`<Property\\s+name="${p}"`));
        return i < 0 ? '' : body.slice(i, body.indexOf('</Property>', i));
      },
      x = prop('LinkedObject'),
      xl = x.match(/<XLink\b[^>]*>/)?.[0] || '';
    const o = {
      id: m[1],
      type: types.get(m[1]) || '',
      label: prop('Label').match(/<String\s+value="([^"]*)"/)?.[1] || m[1],
      file: prop('Shape').match(/file="([^"]+)"/)?.[1],
      at: where(prop('Placement')),
      group: [...prop('Group').matchAll(/<Link\s+value="([^"]+)"/g)].map((q) => q[1]),
    };
    if (/^App::Link/.test(o.type)) {
      o.link = xl.match(/\bname="([^"]+)"/)?.[1] || x.match(/<Link\s+value="([^"]+)"/)?.[1];
      const f = xl.match(/\bfile="([^"]+)"/)?.[1];
      if (f) {
        away.add(f.split('/').pop());
        o.link = null;
      }
      o.at = where(prop('LinkPlacement')) || o.at;
      o.both = /<Bool\s+value="true"/.test(prop('LinkTransform'));
      o.items = [...prop('ElementList').matchAll(/<Link\s+value="([^"]+)"/g)].map((q) => q[1]);
      if (+prop('ElementCount').match(/<Integer\s+value="(\d+)"/)?.[1] > 0)
        o.many = list(prop('PlacementList').match(/file="([^"]+)"/)?.[1]);
    }
    by.set(o.id, o);
  }
  const look = new Map(),
    css = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255],
    grey = (c) => (c && Math.min(...c) >= 203 && Math.max(...c) <= 205 ? null : c);
  for (const m of gui.matchAll(/<ViewProvider\s+name="([^"]+)"[^>]*>([\s\S]*?)<\/ViewProvider>/g)) {
    const v = m[2].match(/<Property\s+name="Visibility"[\s\S]*?<Bool\s+value="(\w+)"/)?.[1],
      c = m[2].match(/<Property\s+name="ShapeColor"[\s\S]*?<PropertyColor\s+value="(\d+)"/)?.[1],
      a = files[m[2].match(/<Property\s+name="ShapeAppearance"[\s\S]*?<MaterialList\s+file="([^"]+)"/)?.[1]];
    let col = c ? css(+c) : null;
    if (!col && a?.length >= 16) {
      const d = new DataView(a.buffer, a.byteOffset, a.byteLength),
        k = d.getInt32(0, true) < 0 ? 8 : 4;
      if (d.getUint32(k - 4, true) > 0) col = css(d.getUint32(k + 4, true));
    }
    look.set(m[1], { show: v !== 'false', color: grey(col) });
  }
  const D = new DocBuilder(name, 'fcstd'),
    box = (o) => /^App::(Part|LinkGroup)$|AssemblyObject|^App::DocumentObjectGroup/.test(o.type),
    skip = /Sketch|Datum|Origin|Line$|Plane$|Point$|Joint|LocalCoordinateSystem/,
    inside = new Set();
  for (const o of by.values()) {
    if (box(o) || /PartDesign::Body/.test(o.type)) o.group.forEach((g) => inside.add(g));
    o.items?.forEach((g) => inside.add(g));
  }
  const shapes = new Map(),
    shape = (o) => {
      if (!shapes.has(o.id)) {
        let gi = -1;
        const r = O.ReadBrepFile(files[o.file], {
          linearDeflectionType: 'bounding_box_ratio',
          linearDeflection: 0.001,
          angularDeflection: 0.32,
        });
        if (r?.success && r.meshes?.length) gi = D.addGeo(joinMeshes(r.meshes).raw);
        if (gi >= 0) {
          const b = D.doc.geos[gi].box;
          if (Math.min(b[3] - b[0], b[4] - b[1], b[5] - b[2]) < 1e-5) gi = -2 - gi;
        }
        shapes.set(o.id, gi);
      }
      return shapes.get(o.id);
    },
    thin = [];
  // over replaces the object's own position, which is how a link moves what it points at
  const walk = (id, M, path, all, o2 = {}) => {
    const o = by.get(id);
    if (!o || skip.test(o.type) || path.length > 24) return;
    const seen = all || o2.over || look.get(id)?.show !== false || /^App::DocumentObjectGroup/.test(o.type);
    if (!seen) return;
    const at = o2.over || o.at || I4;
    if (/^App::Link(Element)?(Python)?$/.test(o.type)) {
      const t = by.get(o.link);
      if (!t) return;
      const base = o.both ? t.at || I4 : I4,
        nm = o.label.replace(/\d+$/, '') === t.label.replace(/\d+$/, '') ? t.label : o.label,
        go = (m) => walk(o.link, M, path, all, { over: mul4(m, base), name: o2.name || nm });
      const el = o.items.map((i) => by.get(i)).filter((e) => e?.at);
      if (el.length) el.forEach((e) => go(mul4(at, e.at)));
      else if (o.many?.length) o.many.forEach((m) => go(mul4(at, m)));
      else go(at);
      return;
    }
    if (box(o)) {
      const N = mul4(M, at),
        p = o.group.length > 1 || path.length ? [...path, o2.name || o.label] : path;
      for (const g of o.group) walk(g, N, p, all);
      return;
    }
    if (!o.file || !files[o.file]?.length) return;
    const gi = shape(o),
      part = {
        name: o2.name || o.label,
        path,
        color: look.get(id)?.color || null,
        m: o2.over ? mul4(M, mul4(o2.over, undo(o.at || I4))) : M,
      };
    if (gi >= 0) D.addPart(gi, part);
    else if (gi < -1) thin.push([-2 - gi, part]);
  };
  const roots = [...by.keys()].filter((k) => !inside.has(k));
  for (const all of [false, true]) {
    for (const k of roots) walk(k, I4, [], all);
    if (D.doc.parts.length || thin.length) break;
  }
  if (!D.doc.parts.length) for (const [g, p] of thin) D.addPart(g, p);
  if (away.size) D.doc.notes.push(`Some parts live in other files, ${[...away].slice(0, 3).join(', ')}.`);
  if (!D.doc.parts.length) throw new Error('UNREADABLE');
  const P = D.doc.parts;
  while (P[0].path.length && P.every((p) => p.path[0] === P[0].path[0])) for (const p of P) p.path = p.path.slice(1);
  return D.doc;
}

// one component model for a board, every body joined
export async function modelGeo(bytes, ext) {
  if (ext === 'wrl' || ext === 'vrml') {
    const raw = rawFromVrml(bytes);
    return raw && finishMesh(raw);
  }
  const O = await occt(),
    p = {
      linearUnit: 'millimeter',
      linearDeflectionType: 'bounding_box_ratio',
      linearDeflection: 0.002,
      angularDeflection: 0.55,
    };
  const r = /^ig/.test(ext)
    ? O.ReadIgesFile(bytes, p)
    : /^br/.test(ext)
      ? O.ReadBrepFile(bytes, p)
      : O.ReadStepFile(bytes, p);
  if (!r?.success || !r.meshes?.length) return null;
  const j = joinMeshes(r.meshes);
  if (!j.raw.col && j.color) {
    j.raw.col = new Uint8Array(j.raw.pos.length);
    for (let i = 0; i < j.raw.col.length; i++) j.raw.col[i] = j.color[i % 3];
  }
  return finishMesh(j.raw);
}
