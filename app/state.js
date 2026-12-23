// What the app remembers between runs: the window, the recent projects and the KiCad folder.
import fs from 'node:fs';
import path from 'node:path';

const KEEP = 12;

export class State {
  constructor(dir) {
    this.file = path.join(dir, 'state.json');
    this.data = { window: null, recents: [], library: null };
    try {
      Object.assign(this.data, JSON.parse(fs.readFileSync(this.file, 'utf8')));
    } catch {
      /* first run */
    }
    if (!Array.isArray(this.data.recents)) this.data.recents = [];
  }
  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 400);
  }
  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    const temp = `${this.file}.new`;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(temp, JSON.stringify(this.data));
      fs.renameSync(temp, this.file); // never leaves half a file behind
    } catch (e) {
      console.warn('The app state could not be saved.', e.message);
    }
  }
  remember({ root, title, pic }) {
    const all = this.data.recents;
    const last = all.find((r) => r.root === root);
    const now = { root, title, pic: pic || last?.pic || null, at: Date.now() };
    this.data.recents = [now, ...all.filter((r) => r !== last)].slice(0, KEEP);
    this.save();
  }
  forget(root) {
    this.data.recents = root ? this.data.recents.filter((r) => r.root !== root) : [];
    this.save();
  }
  set(k, v) {
    this.data[k] = v;
    this.save();
  }
}
