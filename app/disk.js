// Reading the disk for the page. The page may only read inside what the person opened.
import fs from 'node:fs/promises';
import path from 'node:path';

const SKIP = /^(node_modules|__pycache__|__MACOSX|venv|site-packages|\..*|.*-backups)$/i;
const BUNDLE = /\.(app|framework|bundle|xcodeproj|photoslibrary|kext)$/i;
const HIDDEN = /^(\.|~)/;
const LIMIT = 9000;
const DEEP = 12;

/** The folders and files that were opened in this run. Nothing else is readable. */
export class Rooms {
  constructor() {
    this.list = new Set();
  }
  add(p) {
    this.list.add(path.resolve(p));
  }
  holds(p) {
    if (typeof p !== 'string' || !path.isAbsolute(p)) return false;
    const full = path.resolve(p);
    for (const room of this.list)
      if (full === room || full.startsWith(room.endsWith(path.sep) ? room : room + path.sep)) return true;
    return false;
  }
}

export async function stat(p) {
  try {
    const s = await fs.stat(p);
    return { size: s.size, time: Math.round(s.mtimeMs), dir: s.isDirectory() };
  } catch {
    return null;
  }
}

async function walk(root, base, out, seen, note, depth = 0) {
  if (depth > DEEP || out.length >= LIMIT) return;
  let list;
  try {
    list = await fs.readdir(root, { withFileTypes: true });
  } catch {
    return; // a folder without permission is left out, the rest still opens
  }
  const files = [];
  const folders = [];
  for (const e of list) {
    if (HIDDEN.test(e.name)) continue;
    const abs = path.join(root, e.name);
    let dir = e.isDirectory();
    if (e.isSymbolicLink()) {
      const s = await stat(abs);
      if (!s) continue;
      dir = s.dir;
    }
    if (!dir) files.push([e.name, abs]);
    else if (!SKIP.test(e.name) && !BUNDLE.test(e.name)) folders.push([e.name, abs]);
  }
  const room = Math.max(0, LIMIT - out.length);
  const infos = await Promise.all(files.slice(0, room).map(([, abs]) => stat(abs)));
  infos.forEach((s, i) => {
    if (s) out.push({ path: base + files[i][0], abs: files[i][1], size: s.size, time: s.time });
  });
  note?.(out.length);
  for (const [name, abs] of folders) {
    const real = await fs.realpath(abs).catch(() => abs);
    if (seen.has(real)) continue; // a link that leads back up
    seen.add(real);
    await walk(abs, `${base}${name}/`, out, seen, note, depth + 1);
  }
}

/** KiCad's own model library is not a project, it feeds the boards. */
async function isLibrary(dir) {
  if (/\.3dshapes$/i.test(dir)) return false;
  const list = await fs.readdir(dir).catch(() => []);
  const n = list.filter((q) => /\.3dshapes$/i.test(q)).length;
  return n > 8 && n > list.length * 0.5;
}

/** Turns paths into one project: what it is called, what is inside and where it lives. */
export async function look(paths, rooms, note) {
  const files = [];
  const tops = [];
  let lib = null;
  let root = null;
  for (const given of paths) {
    const p = path.resolve(given);
    const s = await stat(p);
    if (!s) continue;
    rooms.add(p);
    const name = path.basename(p);
    if (!s.dir) {
      tops.push(name);
      files.push({ path: name, abs: p, size: s.size, time: s.time });
    } else if (await isLibrary(p)) {
      lib = p;
      continue;
    } else {
      const inside = [];
      const real = await fs.realpath(p).catch(() => p);
      await walk(p, paths.length > 1 ? `${name}/` : '', inside, new Set([real]), note);
      tops.push(name);
      files.push(...inside);
    }
    root = root === null ? p : '';
  }
  const folder = tops.length === 1 && files.length !== 1 ? true : files.some((f) => f.path.includes('/'));
  return { tops, files, lib, folder, root: root || null };
}
