// Heavy reading happens in background workers, so the view never freezes. Where a browser allows none, the page does it itself.
import { gunzipSync } from 'fflate';

const tag = (id) => document.getElementById(id)?.textContent?.trim() || '';
export const unb64 = (s) => {
  const b = atob(s),
    u = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  return u;
};
export async function gunzip(u) {
  if (typeof DecompressionStream === 'function') {
    try {
      return new Uint8Array(
        await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(),
      );
    } catch {
      /* use the plain way */
    }
  }
  return gunzipSync(u);
}

const CAD = new Set(['step', 'iges', 'brep', 'fcstd']);
class Engine {
  constructor() {
    this.pool = [];
    this.queue = [];
    this.id = 0;
    this.max = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));
    this.url = null;
    this.main = false;
  }
  get hasCad() {
    return !!document.getElementById('pv-wasm');
  }
  cad() {
    if (!this._cad)
      this._cad = (async () => {
        const b = tag('pv-wasm');
        if (!b) return null;
        const wasm = await gunzip(unb64(b));
        return { js: tag('pv-occt'), wasm };
      })();
    return this._cad;
  }
  spawn() {
    if (!this.url) this.url = URL.createObjectURL(new Blob([tag('pv-worker')], { type: 'text/javascript' }));
    const w = new Worker(this.url),
      s = { w, job: null, cad: false, ok: false };
    w.onmessage = (e) => this.got(s, e.data);
    w.onerror = (e) => {
      e.preventDefault?.();
      if (!s.ok) {
        this.toMain(s);
        return;
      }
      this.fail(s, e.message || 'The reader stopped');
    };
    this.pool.push(s);
    return s;
  }
  toMain(s) {
    this.main = true;
    const j = s.job;
    this.kill(s);
    if (j) {
      this.queue.unshift(j);
    }
    this.pump();
  }
  async onPage() {
    if (!globalThis.__pvHandle) {
      const e = document.createElement('script');
      e.textContent = tag('pv-worker');
      document.head.append(e);
    }
    return globalThis.__pvHandle;
  }
  run(op, m = {}, o = {}) {
    return new Promise((res, rej) => {
      this.queue.push({ m: { ...m, op }, o, res, rej });
      this.pump();
    });
  }
  async pump() {
    if (!this.queue.length) return;
    if (this.main) {
      if (this.busy) return;
      this.busy = true;
      const j = this.queue.shift();
      try {
        const H = await this.onPage();
        if (this.needs(j) && !this.mainCad) {
          const c = await this.cad();
          if (!c) throw new Error('NO_STEP');
          this.mainCad = true;
          await H({ op: 'init', ...c }, () => {});
        }
        await new Promise((r) => setTimeout(r, 30));
        await H({ ...j.m, id: 1 }, (r) => {
          if (r.stage) j.o.stage?.(r.stage);
          else if (r.error) j.rej(new Error(r.error));
          else j.res(r.ok);
        });
      } catch (e) {
        j.rej(e);
      }
      this.busy = false;
      this.pump();
      return;
    }
    let s = this.pool.find((p) => !p.job && (!this.needs(this.queue[0]) || p.cad)) || this.pool.find((p) => !p.job);
    if (!s) {
      if (this.pool.length >= this.max) return;
      try {
        s = this.spawn();
      } catch {
        this.main = true;
        this.pump();
        return;
      }
    }
    const j = this.queue.shift();
    s.job = j;
    j.s = s;
    j.m.id = ++this.id;
    try {
      if (this.needs(j) && !s.cad) {
        const c = await this.cad();
        if (!c) throw new Error('NO_STEP');
        if (s.job !== j) return;
        s.w.postMessage({ op: 'init', id: 0, js: c.js, wasm: c.wasm.slice() });
        s.cad = true;
      }
      s.w.postMessage(j.m, j.o.transfer || []);
    } catch (e) {
      s.job = null;
      j.rej(e);
    }
    this.pump();
  }
  needs(j) {
    return (j.m.op === 'parse' && CAD.has(j.m.format)) || (j.m.op === 'model' && !/^(wrl|vrml)$/.test(j.m.ext));
  }
  got(s, r) {
    s.ok = true;
    const j = s.job;
    if (!r.id || !j || r.id !== j.m.id) return;
    if (r.stage) {
      j.o.stage?.(r.stage);
      return;
    }
    s.job = null;
    if (r.error) j.rej(new Error(r.error));
    else j.res(r.ok);
    if (j.o.big || /memory|abort|unreachable/i.test(r.error || '')) this.kill(s);
    this.pump();
  }
  fail(s, msg) {
    const j = s.job;
    this.kill(s);
    j?.rej(new Error(msg));
    this.pump();
  }
  kill(s) {
    s.w.terminate();
    this.pool = this.pool.filter((p) => p !== s);
  }
  cancel(match) {
    for (const s of [...this.pool]) if (s.job && match(s.job.m)) this.fail(s, 'CANCELLED');
    for (const j of this.queue.filter((q) => match(q.m))) {
      this.queue.splice(this.queue.indexOf(j), 1);
      j.rej(new Error('CANCELLED'));
    }
  }
}
export const engine = new Engine();
