// The STEP reader flattens nested assemblies. The file itself still says which
// product sits inside which, so read that part of the text directly.

const decodeStep = (s) =>
  s
    .replace(/\\X2\\([0-9A-F]+)\\X0\\/gi, (_, h) => h.replace(/.{4}/g, (x) => String.fromCharCode(parseInt(x, 16))))
    .replace(/\\X\\([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\S\\(.)/g, (_, c) => String.fromCharCode(c.charCodeAt(0) + 128))
    .replace(/''/g, "'");

function args(text, i) {
  // i just after '('
  const out = [];
  let depth = 0,
    start = i,
    q = false;
  for (; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (q) {
      if (c === 39) {
        if (text.charCodeAt(i + 1) === 39) i++;
        else q = false;
      }
      continue;
    }
    if (c === 39) q = true;
    else if (c === 40) depth++;
    else if (c === 41) {
      if (!depth) {
        out.push(text.slice(start, i).trim());
        return out;
      }
      depth--;
    } else if (c === 44 && !depth) {
      out.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  return out;
}
const str = (s) => (s && s[0] === "'" ? decodeStep(s.slice(1, -1).replace(/\r?\n/g, '')) : '');
const ref = (s) => (s && s[0] === '#' ? +s.slice(1) : 0);
const refs = (s) => (s?.match(/#\d+/g) || []).map((x) => +x.slice(1));

const RE =
  /#(\d+)\s*=\s*(PRODUCT|PRODUCT_DEFINITION_FORMATION(?:_WITH_SPECIFIED_SOURCE)?|PRODUCT_DEFINITION(?:_WITH_ASSOCIATED_DOCUMENTS)?|PRODUCT_DEFINITION_SHAPE|SHAPE_DEFINITION_REPRESENTATION|NEXT_ASSEMBLY_USAGE_OCCURRENCE|SHAPE_REPRESENTATION_RELATIONSHIP|(?:ADVANCED_BREP_|FACETED_BREP_|MANIFOLD_SURFACE_)?SHAPE_REPRESENTATION|MANIFOLD_SOLID_BREP|BREP_WITH_VOIDS|FACETED_BREP|SHELL_BASED_SURFACE_MODEL)\s*\(/g;

export function stepTree(text) {
  if (!text.includes('NEXT_ASSEMBLY_USAGE_OCCURRENCE')) return null;
  const product = new Map(),
    form = new Map(),
    pd = new Map(),
    pds = new Map(),
    rep = new Map(),
    bodies = new Map(),
    rel = new Map(),
    nauo = [],
    sdr = [];
  RE.lastIndex = 0;
  for (let m; (m = RE.exec(text));) {
    const id = +m[1],
      t = m[2];
    if (t === 'MANIFOLD_SOLID_BREP' || t === 'BREP_WITH_VOIDS' || t === 'FACETED_BREP') {
      bodies.set(id, 1);
      continue;
    }
    const a = args(text, RE.lastIndex);
    if (t === 'PRODUCT') product.set(id, str(a[1]) || str(a[0]));
    else if (t.startsWith('PRODUCT_DEFINITION_FORMATION')) form.set(id, ref(a[2]));
    else if (t === 'PRODUCT_DEFINITION_SHAPE') pds.set(id, ref(a[2]));
    else if (t.startsWith('PRODUCT_DEFINITION')) pd.set(id, ref(a[2]));
    else if (t === 'SHAPE_DEFINITION_REPRESENTATION') sdr.push([ref(a[0]), ref(a[1])]);
    else if (t === 'NEXT_ASSEMBLY_USAGE_OCCURRENCE')
      nauo.push({ inst: str(a[1]) || str(a[0]), parent: ref(a[3]), child: ref(a[4]) });
    else if (t === 'SHAPE_REPRESENTATION_RELATIONSHIP') {
      const p = ref(a[2]),
        q = ref(a[3]);
      (rel.get(p) || rel.set(p, []).get(p)).push(q);
      (rel.get(q) || rel.set(q, []).get(q)).push(p);
    } else if (t === 'SHELL_BASED_SURFACE_MODEL') bodies.set(id, refs(a[1]).length);
    else rep.set(id, refs(a[1]));
  }
  const repOf = new Map();
  for (const [s, r] of sdr) {
    const target = pds.get(s);
    if (pd.has(target)) (repOf.get(target) || repOf.set(target, []).get(target)).push(r);
  }
  const kids = new Map(),
    isChild = new Set();
  for (const n of nauo) {
    (kids.get(n.parent) || kids.set(n.parent, []).get(n.parent)).push(n);
    isChild.add(n.child);
  }
  const nameOf = (id) => product.get(form.get(pd.get(id))) || '';
  const count = new Map();
  const solids = (id) => {
    if (count.has(id)) return count.get(id);
    const seen = new Set(),
      todo = [...(repOf.get(id) || [])];
    let c = 0;
    while (todo.length) {
      const r = todo.pop();
      if (seen.has(r)) continue;
      seen.add(r);
      for (const i of rep.get(r) || []) c += bodies.get(i) || 0;
      for (const o of rel.get(r) || []) if (!seen.has(o)) todo.push(o);
    }
    count.set(id, c);
    return c;
  };
  const build = (id, inst, depth) => ({
    name: nameOf(id),
    inst,
    solids: solids(id),
    kids: depth > 40 ? [] : (kids.get(id) || []).map((n) => build(n.child, n.inst, depth + 1)),
  });
  return [...pd.keys()].filter((id) => !isChild.has(id) && kids.has(id)).map((id) => build(id, '', 0));
}

const junk = (s) =>
  !s || /^=>\[|^NONE$|^NAUO\d*$|^next assembly|^\d+$|^(solid|compound|shape|body|part)?[\s_\d.]*$/i.test(s);
// The name a person would use: the designator for boards, the product otherwise.
export function pickName(inst, prod) {
  const p = (prod || '').replace(/_asm$/i, '');
  if (junk(inst)) return { name: p, kind: '' };
  const base = (s) =>
    s
      .toLowerCase()
      .replace(/[\s_\-.:<>#]*\d*>?$/, '')
      .replace(/[^a-z0-9]/g, '');
  if (p && base(inst) === base(p) && /\d$/.test(p) && /\d$/.test(inst)) return { name: inst, kind: '' };
  if (!p || base(inst) === base(p) || inst.toLowerCase().startsWith(p.toLowerCase()))
    return { name: p || inst, kind: '' };
  return { name: inst, kind: p };
}

// list the bodies below a product in file order
export function listBodies(t, path = []) {
  const out = [];
  for (let i = 0; i < t.solids; i++) out.push({ node: t, path, inst: t.inst, name: t.name });
  for (const k of t.kids) out.push(...listBodies(k, [...path, pickName(t.inst, t.name).name]));
  return out;
}
