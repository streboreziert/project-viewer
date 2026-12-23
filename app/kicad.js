// Finds the 3D models that come with KiCad, so boards show their real parts.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const here = async (p) =>
  fs.stat(p).then(
    (s) => s.isDirectory(),
    () => false,
  );
const inside = async (dir, match) => {
  const list = await fs.readdir(dir).catch(() => []);
  // the newest version first
  return list
    .filter((n) => match.test(n))
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
    .map((n) => path.join(dir, n));
};

async function places() {
  const home = os.homedir();
  if (process.platform === 'darwin') {
    const out = [];
    for (const apps of ['/Applications', path.join(home, 'Applications')]) {
      for (const p of await inside(apps, /^kicad/i)) {
        const bundle = p.endsWith('.app') ? p : path.join(p, 'KiCad.app');
        out.push(path.join(bundle, 'Contents/SharedSupport/3dmodels'));
      }
    }
    return out;
  }
  if (process.platform === 'win32') {
    const out = [];
    for (const base of [
      process.env.ProgramFiles,
      process.env['ProgramFiles(x86)'],
      path.join(process.env.LOCALAPPDATA || '', 'Programs'),
    ]) {
      if (!base) continue;
      for (const p of await inside(path.join(base, 'KiCad'), /^\d/)) out.push(path.join(p, 'share/kicad/3dmodels'));
    }
    return out;
  }
  return [
    '/usr/share/kicad/3dmodels',
    '/usr/local/share/kicad/3dmodels',
    '/var/lib/flatpak/runtime/org.kicad.KiCad.Library.Packages3D/x86_64/stable/active/files/3dmodels',
    '/app/share/kicad/3dmodels',
  ];
}

/** The folder that holds Package_SO.3dshapes and the others, or null. */
export async function findLibrary(chosen) {
  for (const p of [
    chosen,
    process.env.KICAD10_3DMODEL_DIR,
    process.env.KICAD9_3DMODEL_DIR,
    process.env.KICAD8_3DMODEL_DIR,
    ...(await places()),
  ])
    if (p && (await here(p))) return p;
  return null;
}

let known = null;
/** Path names the person set up inside KiCad, such as ${MY_3D}. */
async function names() {
  if (known) return known;
  const home = os.homedir();
  const base =
    process.platform === 'darwin'
      ? path.join(home, 'Library/Preferences/kicad')
      : process.platform === 'win32'
        ? path.join(process.env.APPDATA || home, 'kicad')
        : path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'kicad');
  const out = {};
  for (const dir of (await inside(base, /^\d/)).reverse()) {
    try {
      const c = JSON.parse(await fs.readFile(path.join(dir, 'kicad_common.json'), 'utf8'));
      Object.assign(out, c.environment?.vars || {});
    } catch {
      /* no settings for this version */
    }
  }
  return (known = out);
}

const MODEL = /\.(step|stp|stpz|step\.gz|wrl|iges|igs)$/i;
const OWN = /^(KICAD\d*_3DMODEL_DIR|KISYS3DMOD)$/; // KiCad's names for its own library

/** Finds the file behind a model that a board names, wherever it is on this computer. */
export async function findModel(ref, board, library) {
  if (typeof ref !== 'string' || !MODEL.test(ref)) return null;
  const vars = { ...(await names()), KIPRJMOD: board ? path.dirname(board) : null };
  const full = ref
    .replace(/\\/g, '/')
    .replace(/\$[{(]([^)}]+)[)}]/g, (all, k) => vars[k] ?? (OWN.test(k) ? library : process.env[k]) ?? all)
    .replace(/^~(?=\/)/, os.homedir());
  const tries = [];
  if (path.isAbsolute(full) && !full.includes('$')) tries.push(full);
  // boards made on another computer still name the same folder and file inside the library
  const kept = ref.match(/([^/\\]+\.3dshapes)[/\\]([^/\\]+)$/i);
  if (kept && library) tries.push(path.join(library, kept[1], kept[2]));
  for (const p of tries) {
    const stem = p.replace(MODEL, '');
    for (const q of [p, `${stem}.step`, `${stem}.stp`, `${stem}.stpz`, `${stem}.wrl`]) {
      const s = await fs.stat(q).catch(() => null);
      if (s?.isFile()) return q;
    }
  }
  return null;
}
