// Small local memory: recent projects, component models, settings
const NAME = 'project-viewer';
let dbp = null;
const db = () =>
  (dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => {
      for (const s of ['docs', 'recent', 'models', 'handles'])
        if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s);
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error('blocked'));
  }).catch(() => null));
const tx = async (s, mode, f) => {
  const d = await db();
  if (!d) return undefined;
  return new Promise((res) => {
    try {
      const t = d.transaction(s, mode),
        q = f(t.objectStore(s));
      t.oncomplete = () => res(q?.result);
      t.onerror = t.onabort = () => res(undefined);
    } catch {
      res(undefined);
    }
  });
};
export const store = {
  get: (s, k) => tx(s, 'readonly', (o) => o.get(k)),
  put: (s, k, v) => tx(s, 'readwrite', (o) => o.put(v, k)),
  del: (s, k) => tx(s, 'readwrite', (o) => o.delete(k)),
  keys: (s) => tx(s, 'readonly', (o) => o.getAllKeys()),
  all: (s) => tx(s, 'readonly', (o) => o.getAll()),
  wipe: (s) => tx(s, 'readwrite', (o) => o.clear()),
  set(k, v) {
    try {
      localStorage.setItem('pv.' + k, JSON.stringify(v));
    } catch {
      /* private window */
    }
  },
  load(k, d) {
    try {
      const v = localStorage.getItem('pv.' + k);
      return v == null ? d : JSON.parse(v);
    } catch {
      return d;
    }
  },
};
