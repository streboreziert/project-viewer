// Works out what a file is, gathers folders and picks the one to show first
import { engine } from './engine.js';
import { desk, fromDisk } from './desk.js';
// ---- what a file is ----
const EX = {
  step: ['step', 'stp', 'p21', 'stpz'],
  iges: ['iges', 'igs'],
  brep: ['brep', 'brp'],
  fcstd: ['fcstd'],
  stl: ['stl'],
  '3mf': ['3mf'],
  obj: ['obj'],
  ply: ['ply'],
  wrl: ['wrl', 'vrml'],
  glb: ['glb', 'gltf'],
  fbx: ['fbx'],
  dae: ['dae'],
  kicad: ['kicad_pcb'],
  sch: ['kicad_sch'],
  dxf: ['dxf'],
  gcode: ['gcode', 'gco', 'nc', 'ngc', 'tap', 'cnc'],
  zip: ['zip'],
  image: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'avif', 'bmp'],
  pdf: ['pdf'],
  text: [
    'md',
    'txt',
    'csv',
    'tsv',
    'json',
    'c',
    'h',
    'cpp',
    'hpp',
    'ino',
    'py',
    'js',
    'ts',
    'css',
    'yaml',
    'yml',
    'toml',
    'ini',
    'cfg',
    'xml',
    'log',
    'rst',
    'net',
    'scad',
    'pio',
    'sh',
    'cmake',
    'kicad_dru',
    'pos',
    'bom',
    'rpt',
    'rs',
    'zen',
    'v',
    'sv',
    'vhd',
  ],
};
const KIND = new Map(Object.entries(EX).flatMap(([k, v]) => v.map((e) => [e, k])));
const GERB = /^(gbr|ger|gtl|gbl|gts|gbs|gto|gbo|gtp|gbp|gko|gm\d*|gml|g\d{1,2}|gl\d|drl|xln|exc|gbrjob)$/;
export const LOCKED = {
  f3d: 'Fusion',
  f3z: 'Fusion',
  sldprt: 'SolidWorks',
  sldasm: 'SolidWorks',
  slddrw: 'SolidWorks',
  ipt: 'Inventor',
  iam: 'Inventor',
  prt: 'NX or Creo',
  asm: 'Creo',
  catpart: 'CATIA',
  catproduct: 'CATIA',
  skp: 'SketchUp',
  blend: 'Blender',
  '3dm': 'Rhino',
  x_t: 'Parasolid',
  x_b: 'Parasolid',
  shapr: 'Shapr3D',
  dwg: 'AutoCAD',
  usdz: 'Apple',
  c4d: 'Cinema 4D',
  max: '3ds Max',
  sch: 'an older KiCad',
};
export const extOf = (n) => {
  const m = /\.([a-z0-9_]+)$/i.exec(n);
  return m ? m[1].toLowerCase() : '';
};
export const kindOf = (n) => {
  const x = extOf(n);
  return KIND.get(x) || (GERB.test(x) ? 'gerb' : LOCKED[x] ? 'locked' : 'other');
};
export const SOLID = new Set([
  'step',
  'iges',
  'brep',
  'fcstd',
  'stl',
  '3mf',
  'obj',
  'ply',
  'wrl',
  'glb',
  'fbx',
  'dae',
  'kicad',
  'dxf',
  'gcode',
  'gerber',
  'set',
]);
const MESH = new Set(['stl', 'ply', 'obj']);
const SKIP = /^(node_modules|__pycache__|__MACOSX|venv|site-packages|\..*|.*-backups)$/i;

export class Ref {
  constructor(path, src) {
    this.path = path;
    this.name = path.split('/').pop();
    this.ext = extOf(this.name);
    this.kind = kindOf(this.name);
    Object.assign(this, src);
  }
  async file() {
    if (this.abs) return fromDisk(this.abs, this.name);
    if (this.data) return new File([this.data], this.name, { lastModified: this.time || 0 });
    if (this.handle) return this.handle.getFile();
    if (this.entry) return new Promise((r, j) => this.entry.file(r, j));
    return this.blob;
  }
  async bytes() {
    if (this.data) return this.data.slice();
    return new Uint8Array(await (await this.file()).arrayBuffer());
  }
  async text() {
    return new TextDecoder().decode(await this.bytes());
  }
  // size and date without reading the file
  async stat() {
    if (this.abs) {
      const s = await desk.stat(this.abs);
      if (!s) throw new Error('GONE');
      return { size: s.size, lastModified: s.time };
    }
    return this.file();
  }
  get live() {
    return !!(this.abs || this.handle || this.entry);
  }
}

// ---- collecting ----
const LIMIT = 9000;
async function walkHandle(dir, base, out, note, d = 0) {
  if (d > 12) return;
  const subs = [];
  for await (const [n, h] of dir.entries()) {
    if (out.length > LIMIT) return;
    if (h.kind === 'directory') {
      if (!SKIP.test(n)) subs.push([h, n]);
    } else if (n !== '.DS_Store' && !n.startsWith('._') && !n.startsWith('~'))
      out.push(new Ref(base + n, { handle: h }));
  }
  note?.(out.length);
  for (const [h, n] of subs) await walkHandle(h, `${base}${n}/`, out, note, d + 1);
}
async function walkEntry(dir, base, out, note, d = 0) {
  if (d > 12) return;
  const rd = dir.createReader(),
    subs = [];
  for (;;) {
    const list = await new Promise((r, j) => rd.readEntries(r, j));
    if (!list.length) break;
    for (const e of list) {
      if (out.length > LIMIT) return;
      if (e.isDirectory) {
        if (!SKIP.test(e.name)) subs.push(e);
      } else if (e.name !== '.DS_Store' && !e.name.startsWith('._') && !e.name.startsWith('~'))
        out.push(new Ref(base + e.name, { entry: e }));
    }
  }
  note?.(out.length);
  for (const e of subs) await walkEntry(e, `${base}${e.name}/`, out, note, d + 1);
}

// a folder that is KiCad's own model library, not a project
async function isLibrary(dir, viaHandle) {
  if (/\.3dshapes$/i.test(dir.name)) return false;
  let n = 0,
    k = 0;
  if (viaHandle) {
    for await (const [q] of dir.entries()) {
      n++;
      if (/\.3dshapes$/i.test(q)) k++;
      if (n > 60) break;
    }
  } else {
    const l = await new Promise((r, j) => dir.createReader().readEntries(r, j));
    n = l.length;
    k = l.filter((e) => /\.3dshapes$/i.test(e.name)).length;
  }
  return k > 8 && k > n * 0.5;
}

export async function fromDrop(dt, note) {
  const grabbed = [...dt.items]
      .filter((i) => i.kind === 'file')
      .map((i) => ({
        hp: typeof i.getAsFileSystemHandle === 'function' ? i.getAsFileSystemHandle().catch(() => null) : null,
        en: i.webkitGetAsEntry?.(),
        f: i.getAsFile?.(),
      })),
    out = [],
    tops = [];
  let lib = null;
  for (const g of grabbed) {
    let h = null;
    if (g.hp) h = await g.hp;
    const dir = h ? h.kind === 'directory' : g.en?.isDirectory;
    const src = h || g.en;
    if (dir) {
      if (await isLibrary(src, !!h).catch(() => false)) {
        lib = h ? { handle: h } : { entry: g.en };
        continue;
      }
      const l = [];
      await (h ? walkHandle(h, '', l, note) : walkEntry(g.en, '', l, note));
      tops.push(src.name);
      for (const r of l) {
        if (grabbed.length > 1) r.path = `${src.name}/${r.path}`;
        r.dir = h || null;
        out.push(r);
      }
    } else if (h) {
      out.push(new Ref(h.name, { handle: h }));
      tops.push(h.name);
    } else if (g.en) {
      out.push(new Ref(g.en.name, { entry: g.en }));
      tops.push(g.en.name);
    } else if (g.f) {
      out.push(new Ref(g.f.name, { blob: g.f }));
      tops.push(g.f.name);
    }
  }
  return pack(out, tops, lib);
}
// a project the desktop app read from disk
export function fromDesk({ tops, files, lib, folder, root }) {
  const p = pack(
    files.map((f) => new Ref(f.path, { abs: f.abs, size: f.size, time: f.time })),
    tops,
    lib && { abs: lib },
    folder,
  );
  p.folder = folder;
  p.root = root;
  return p;
}
export function fromList(list) {
  const fs = [...list],
    rel = fs[0]?.webkitRelativePath,
    out = fs
      .filter(
        (f) =>
          !(f.webkitRelativePath || f.name)
            .split('/')
            .some((p, i, a) => (i < a.length - 1 && i > 0 && SKIP.test(p)) || p === '.DS_Store'),
      )
      .slice(0, LIMIT)
      .map(
        (f) => new Ref(rel ? f.webkitRelativePath.split('/').slice(1).join('/') : f.name, { blob: f, size: f.size }),
      );
  return pack(out, rel ? [rel.split('/')[0]] : fs.map((f) => f.name), null);
}
export async function fromFolder(handle, note) {
  const l = [];
  if (await isLibrary(handle, true).catch(() => false)) return pack([], [], { handle });
  await walkHandle(handle, '', l, note);
  for (const r of l) r.dir = handle;
  return pack(l, [handle.name], null, true);
}
function pack(files, tops, lib, folder) {
  const one =
    tops.length === 1 ? tops[0] : tops.length ? `${tops[0].replace(/\.[^.]+$/, '')} and ${tops.length - 1} more` : '';
  return {
    name: one,
    files,
    lib,
    folder: folder || (tops.length === 1 && files.length !== 1) || files.some((f) => f.path.includes('/')),
    tops,
  };
}

export async function openZip(ref) {
  const list = await engine.run('unzip', { bytes: await ref.bytes() });
  let files = list.map((e) => new Ref(e.name, { data: e.bytes, size: e.bytes.length }));
  const top = files[0]?.path.split('/')[0];
  if (files.length && files.every((f) => f.path.startsWith(top + '/')))
    files.forEach((f) => {
      f.path = f.path.slice(top.length + 1);
    });
  return files.filter((f) => !f.path.split('/').some((p) => SKIP.test(p)));
}

// ---- grouping and choosing ----
export function groups(files) {
  // Gerber sets and folders full of meshes open as one thing
  const by = new Map();
  for (const f of files) {
    const d = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '';
    (by.get(d) || by.set(d, []).get(d)).push(f);
  }
  const out = [];
  for (const [d, l] of by) {
    const nm = d.split('/').pop(),
      g = l.filter((f) => f.kind === 'gerb'),
      m = l.filter((f) => MESH.has(f.kind));
    if (g.length >= 2)
      out.push({
        path: (d ? d + '/' : '') + '*gerber',
        name: nm ? `${nm} Gerber set` : 'Gerber set',
        kind: 'gerber',
        members: g,
        dir: d,
      });
    if (m.length >= 2 && m.length <= 200)
      out.push({
        path: (d ? d + '/' : '') + '*parts',
        name: nm ? `All ${m.length} parts in ${nm}` : `All ${m.length} parts together`,
        kind: 'set',
        members: m,
        dir: d,
      });
  }
  return out;
}
const BASE = {
  fcstd: 62,
  step: 60,
  kicad: 64,
  iges: 50,
  '3mf': 48,
  glb: 52,
  gerber: 44,
  set: 46,
  fbx: 40,
  dae: 40,
  brep: 38,
  stl: 34,
  obj: 34,
  ply: 28,
  dxf: 26,
  gcode: 24,
  wrl: 20,
};
export function rank(items, project) {
  const pn = project.toLowerCase().replace(/[^a-z0-9]/g, ''),
    pro = new Set(items.filter((f) => f.ext === 'kicad_pro').map((f) => f.path.replace(/\.kicad_pro$/i, '')));
  return items
    .filter((f) => SOLID.has(f.kind))
    .map((f) => {
      const p = f.path.toLowerCase(),
        n = f.name.toLowerCase().replace(/\.[^.]+$/, ''),
        nn = n.replace(/[^a-z0-9]/g, '');
      let s = BASE[f.kind] - (p.split('/').length - 1) * 5;
      if (pro.has(f.path.replace(/\.kicad_pcb$/i, ''))) s += 10;
      if (/assembl|assy|full|complete|_asm|\bbox\b|whole/.test(n)) s += 16;
      if (/final/.test(p)) s += 4;
      if (pn && nn && (pn.includes(nn) || nn.includes(pn))) s += 14;
      if (/(^|\/)(_?to_?delete|archive|old|backup|history|versions?|superseded|draft)|backup|_old|_wip/.test(p))
        s -= 34;
      if (/3dshapes|3dmodels|packages3d|\/lib\/|(^|\/)lib_|footprints|vendor|standins?/.test(p)) s -= 46;
      if (f.kind === 'step' && f.size) s += Math.min(8, Math.log10(f.size / 1e5 + 1) * 5);
      if (/panel|cutout|jig|test|coupon/.test(n)) s -= 5;
      return { f, s };
    })
    .sort((a, b) => b.s - a.s || a.f.path.length - b.f.path.length);
}
export const advice = (x) =>
  x === 'sch'
    ? 'This schematic is from KiCad 5 or older, or from Eagle. Open it in a newer KiCad, save it, and it shows here.'
    : `${LOCKED[x]} files only open in ${LOCKED[x]}. Export a STEP file from there and drop that.`;
