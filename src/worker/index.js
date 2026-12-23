// What a worker can be asked to do, and which reader does it
import { gunzipSync, unzipSync } from 'fflate';
import { transferables, splitBodies, DocBuilder, applyMat } from './geom.js';
import { setOcct, readCad, readFcstd, modelGeo } from './cad.js';
import { readStl, readObj, readPly, readWrl, read3mf, readPlain } from './meshes.js';
import { readKicad, embeddedFile, buildBoard } from './kicad.js';
import { parseGerbers } from './gerber.js';
import { readDxf, readGcode } from './drawings.js';
import { readSchematic } from './schematic.js';

const boards = new Map(); // boards kept for their embedded models
const junk = (n) => /(^|\/)(__MACOSX|\.DS_Store|\._)/.test(n) || n.endsWith('/');

async function parse(m, stage) {
  const { format: f, name, opts = {} } = m,
    b = m.bytes;
  opts.onStage = stage;
  if (f === 'step' || f === 'iges' || f === 'brep') return readCad(b, f, name, opts);
  if (f === 'stl') return readStl(b, name);
  if (f === 'obj') return readObj(b, name, { mtl: m.mtl });
  if (f === 'ply') return readPly(b, name);
  if (f === 'wrl') return readWrl(b, name);
  if (f === '3mf') return read3mf(unzipSync(b), name);
  if (f === 'fcstd') return readFcstd(unzipSync(b), name);
  if (f === 'plain') return readPlain(m.list, name, m.from);
  if (f === 'dxf') return readDxf(b, name, opts);
  if (f === 'gcode') return readGcode(b, name);
  if (f === 'kicad') {
    const { B, doc } = readKicad(b, name);
    if (B.embedded.size) {
      boards.set(m.key, B);
      doc.boardKey = m.key;
    }
    return doc;
  }
  if (f === 'gerber') {
    const B = parseGerbers(m.files),
      doc = buildBoard(B, name);
    doc.format = 'gerber';
    doc.used = B.used;
    return doc;
  }
  throw new Error('UNKNOWN_FORMAT');
}

// KiCad and others also keep STEP files gzipped
const plain = (b) => (b[0] === 0x1f && b[1] === 0x8b ? gunzipSync(b) : b);

const ops = {
  init(m) {
    setOcct(m.js, m.wasm);
    return true;
  },
  parse: (m, stage) => parse(m.bytes ? { ...m, bytes: plain(m.bytes) } : m, stage),
  schematic: (m) => readSchematic(m.bytes, m.name),
  async model(m) {
    return modelGeo(plain(m.bytes), /^(stpz|gz)$/.test(m.ext) ? 'step' : m.ext);
  },
  embedded(m) {
    const B = boards.get(m.key);
    const u = B && embeddedFile(B, m.name);
    return u ? { bytes: u } : null;
  },
  unzip(m) {
    const o = unzipSync(m.bytes, { filter: (f) => !junk(f.name) && f.originalSize < 600e6 });
    return Object.entries(o).map(([name, bytes]) => ({ name, bytes: bytes.slice() }));
  },
  split(m) {
    // one part into its loose bodies
    const list = splitBodies({ pos: m.pos, idx: m.idx, col: m.col }, 2000);
    if (!list) return null;
    const D = new DocBuilder(m.name, 'split');
    list.forEach((r, i) =>
      D.addRaw(
        { ...r, pos: m.m ? applyMat(m.m, r.pos) : r.pos },
        { name: `${m.name} ${i + 1}`, path: m.path || [], color: m.color },
      ),
    );
    return D.doc;
  },
};

export async function handle(m, post) {
  try {
    const r = await ops[m.op](m, (s) => post({ id: m.id, stage: s }));
    post({ id: m.id, ok: r }, [...transferables(r)]);
  } catch (e) {
    post({ id: m.id, error: String(e?.message || e).slice(0, 300) });
  }
}
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope)
  self.onmessage = (e) => handle(e.data, (r, t) => self.postMessage(r, t || []));
else globalThis.__pvHandle = handle; // no worker allowed here, run on the page
