// A KiCad schematic you can move around in, with parts and nets that light up
import { h, icon, put, clear } from './dom.js';
import { engine } from './engine.js';
import { pretty } from './panels.js';

const DARK = {
  wire: '#7cba8e',
  bus: '#5a93c9',
  sym: '#d07c52',
  body: '#1c2123',
  pin: '#b26c4a',
  name: '#a9c1cc',
  num: '#94806f',
  ref: '#eceae3',
  val: '#cfab5b',
  field: '#8f9694',
  lab: '#dfe6dc',
  glob: '#e39a71',
  hier: '#cfb164',
  text: '#8fb0d0',
  sheet: '#a3afdf',
  nc: '#5a93c9',
  draw: '#66727b',
  power: '#dd8f6b',
  dnp: '#b5483a',
  desk: '#0f1011',
  page: '#131516',
  edge: '#2b3033',
  frame: '#24292b',
  lit: '#fff1a8',
  soft: '#fff1a866',
  over: '#e8f1fb66',
};
const PAPER = {
  wire: '#2d7a47',
  bus: '#2a63a0',
  sym: '#9b4320',
  body: '#f6f1e4',
  pin: '#8d4a2b',
  name: '#2b5666',
  num: '#8a7361',
  ref: '#1c1e1f',
  val: '#7d5c0e',
  field: '#6a7172',
  lab: '#1f2a22',
  glob: '#a4501f',
  hier: '#7a5b10',
  text: '#2d5480',
  sheet: '#4a55a0',
  nc: '#2a63a0',
  draw: '#87919a',
  power: '#a4482a',
  dnp: '#c03a2a',
  desk: '#d6d7d3',
  page: '#fbfaf6',
  edge: '#b9bcb8',
  frame: '#d9dad5',
  lit: '#d9480f',
  soft: '#d9480f66',
  over: '#1b4f8a66',
};
const DASH = [[], [2.4, 1.5], [0.05, 1.1], [2.4, 1.1, 0.05, 1.1]];
const PICK = '#4f9bef',
  MARK = /([~_^])\{([^}]*)\}/g;
const bare = (t) => t.replace(MARK, '$2');
const near = (b, m) => [b[0] - m, b[1] - m, b[2] + m, b[3] + m];
const natural = (a, b) => a.localeCompare(b, 'en', { numeric: true });
export const byRef = natural;

export class SheetView {
  constructor(app, host, d, file) {
    this.app = app;
    this.d = d;
    this.file = file;
    this.host = host;
    this.cv = h('canvas.sch', { tabindex: 0, 'aria-label': `Schematic ${d.title}` });
    this.cx = this.cv.getContext('2d');
    this.chip = h('div.schip', { hidden: true });
    this.say = h('div.ssay');
    host.append(this.cv, this.chip, this.say);
    this.group();
    this.hits = [];
    this.hit = -1;
    this.ro = new ResizeObserver(() => this.size());
    this.ro.observe(host);
    this.input();
    this.size();
    this.fit();
  }
  free() {
    this.ro.disconnect();
    this.dead = true;
  }
  // a small still for hover cards and the recent list
  static picture(d, w, hh, theme, pad = 5) {
    const v = Object.create(SheetView.prototype),
      cv = document.createElement('canvas');
    cv.width = w * 2;
    cv.height = hh * 2;
    Object.assign(v, { d, cv, cx: cv.getContext('2d'), hits: [], hit: -1, w, hh, r: 2, theme, draw() {} });
    v.group();
    v.fit(undefined, pad);
    if (v.k < 2) v.hair = 0.42;
    v.paint();
    return cv;
  }
  // the drawing at reading size, for a picture to send
  whole() {
    const b = this.d.box,
      w = b[2] - b[0],
      hh = b[3] - b[1],
      k = Math.min(5.5, Math.sqrt(9e6 / (w * hh)), 7000 / Math.max(w, hh));
    return SheetView.picture(this.d, Math.round(w * k), Math.round(hh * k), this.app.vp.theme, 0);
  }
  get ink() {
    return (this.theme || this.app?.vp?.theme) === 'paper' ? PAPER : DARK;
  }
  group() {
    // strokes of one kind drawn together
    const m = new Map(),
      put2 = (k, o) => m.get(k) || m.set(k, { ...o, path: new Path2D() }).get(k),
      trace = (g, p, z) => {
        g.moveTo(p[0], p[1]);
        for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
        if (z) g.closePath();
      };
    for (const p of this.d.polys) {
      if (p.f)
        trace(put2(`0|${p.f}|${p.o || 0}`, { c: p.f, fill: true, o: p.o, z: p.f === 'body' ? 0 : 2 }).path, p.p, true);
      if (p.w > 0)
        trace(
          put2(`1|${p.c}|${p.w.toFixed(3)}|${p.o || 0}|${p.d || 0}`, { c: p.c, w: p.w, o: p.o, d: p.d, z: 1 }).path,
          p.p,
          p.z,
        );
    }
    this.groups = [...m.values()].sort((a, b) => a.z - b.z);
    this.d.texts.sort((a, b) => a.s - b.s || (a.c < b.c ? -1 : a.c > b.c ? 1 : 0));
    this.pics = (this.d.pics || []).map((q) => {
      const i = new Image();
      i.onload = () => this.draw();
      i.src = `data:image/png;base64,${q.d}`;
      return { ...q, i };
    });
  }
  size() {
    const w = this.host.clientWidth,
      H = this.host.clientHeight,
      r = Math.min(2, devicePixelRatio || 1);
    if (!w || !H) return;
    const old = this.w;
    this.w = w;
    this.hh = H;
    this.r = r;
    this.cv.width = w * r;
    this.cv.height = H * r;
    if (!old || this.fresh) this.fit();
    else this.draw();
  }
  fit(b = this.d.box, pad = 18) {
    if (!this.w) return;
    this.run = null;
    this.fresh = b === this.d.box;
    const w = b[2] - b[0] || 1,
      H = b[3] - b[1] || 1;
    this.k = Math.min((this.w - pad * 2) / w, (this.hh - pad * 2) / H, 60);
    this.x = this.w / 2 - ((b[0] + b[2]) / 2) * this.k;
    this.y = this.hh / 2 - ((b[1] + b[3]) / 2) * this.k;
    this.draw();
  }
  // glide to a box, close enough to read it and never closer
  look(box, most = 15) {
    const cx = (box[0] + box[2]) / 2,
      cy = (box[1] + box[3]) / 2,
      a = { k: this.k, x: this.x, y: this.y },
      k = Math.min(most, (this.w * 0.6) / Math.max(1, box[2] - box[0]), (this.hh * 0.6) / Math.max(1, box[3] - box[1])),
      t0 = performance.now(),
      run = (this.run = {}),
      still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const go = () => {
      if (this.dead || this.run !== run) return;
      const e = still ? 1 : Math.min(1, (performance.now() - t0) / 280),
        q = 1 - (1 - e) ** 3,
        k0 = a.k * (k / a.k) ** q,
        m = k === a.k ? q : (k0 - a.k) / (k - a.k),
        X0 = (this.w / 2 - a.x) / a.k,
        Y0 = (this.hh / 2 - a.y) / a.k,
        mx = X0 + ((cx - X0) * (m * k)) / (k0 || 1),
        my = Y0 + ((cy - Y0) * (m * k)) / (k0 || 1);
      this.k = k0;
      this.x = this.w / 2 - mx * k0;
      this.y = this.hh / 2 - my * k0;
      this.fresh = false;
      this.paint();
      if (e < 1) requestAnimationFrame(go);
    };
    go();
  }
  draw() {
    if (!this.rq && !this.dead)
      this.rq = requestAnimationFrame(() => {
        this.rq = 0;
        if (!this.dead) this.paint();
      });
  }
  paint() {
    const { cx: c, d, k, x, y, r } = this,
      I = this.ink;
    if (!this.w) return;
    c.setTransform(r, 0, 0, r, 0, 0);
    c.fillStyle = I.desk;
    c.fillRect(0, 0, this.w, this.hh);
    c.setTransform(r * k, 0, 0, r * k, r * x, r * y);
    c.lineJoin = c.lineCap = 'round';
    const thin = (this.hair || 0.95) / k;
    c.fillStyle = I.page;
    c.fillRect(0, 0, d.w, d.h);
    c.strokeStyle = I.edge;
    c.lineWidth = Math.max(0.15, thin);
    c.strokeRect(0, 0, d.w, d.h);
    c.strokeStyle = I.frame;
    c.strokeRect(8, 8, d.w - 16, d.h - 16);
    for (const p of this.pics) if (p.i.complete && p.i.naturalWidth) c.drawImage(p.i, p.x, p.y, p.w, p.h);
    const dim = this.net ? 0.4 : 1;
    for (const g of this.groups) {
      c.globalAlpha = (g.o ? 0.38 : 1) * (g.c === 'body' ? 1 : dim);
      if (g.fill) {
        c.fillStyle = I[g.c];
        c.fill(g.path);
      } else {
        c.strokeStyle = I[g.c];
        c.lineWidth = Math.max(g.w, thin);
        c.setLineDash(DASH[g.d || 0]);
        c.stroke(g.path);
      }
    }
    c.globalAlpha = 1;
    c.setLineDash([]);
    if (this.net) {
      c.strokeStyle = c.fillStyle = I.lit;
      c.lineWidth = Math.max(0.36, thin * 2);
      c.beginPath();
      for (const w of this.net.wires) {
        const p = d.wires[w];
        c.moveTo(p[0], p[1]);
        for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
      }
      c.stroke();
      const m = Math.max(0.42, 2.2 / k);
      c.beginPath();
      for (const i of this.net.pins) {
        const p = d.pins[i];
        c.moveTo(p[0] + m, p[1]);
        c.arc(p[0], p[1], m, 0, 7);
      }
      c.fill();
    }
    const ring = (b, col, w) => {
      const m = 0.9;
      c.strokeStyle = col;
      c.lineWidth = w / k;
      c.beginPath();
      const a = [b[0] - m, b[1] - m, b[2] - b[0] + 2 * m, b[3] - b[1] + 2 * m];
      if (c.roundRect) c.roundRect(...a, 1);
      else c.rect(...a);
      c.stroke();
    };
    c.setTransform(r, 0, 0, r, 0, 0);
    let font = '';
    const X0 = -40,
      X1 = this.w + 40,
      Y0 = -40,
      Y1 = this.hh + 40;
    for (const t of d.texts) {
      const px = t.s * 1.43 * k;
      if (px < 1.3) continue;
      const X = t.x * k + x,
        Y = t.y * k + y,
        L = t.t.length * px * 0.62;
      if (X < X0 - L || X > X1 + L || Y < Y0 - L || Y > Y1 + L) continue;
      const lit = this.net && this.net.names.has(t.t) && /lab|glob|hier|power/.test(t.c),
        f = lit ? I.lit : I[t.c] || I.text,
        cap = t.s * k,
        dy = t.v > 0 ? 0 : t.v < 0 ? cap : cap / 2;
      c.fillStyle = f;
      c.globalAlpha = (t.o ? 0.38 : 1) * (lit ? 1 : dim);
      if (px < 4) {
        const w = L * 0.82,
          a = t.h < 0 ? 0 : t.h > 0 ? -w : -w / 2;
        c.globalAlpha *= 0.42;
        if (t.r) c.fillRect(X + dy - cap * 0.75, Y - a - w, cap * 0.6, w);
        else c.fillRect(X + a, Y + dy - cap * 0.75, w, cap * 0.6);
        continue;
      }
      const F = `${t.b ? 600 : 500} ${px.toFixed(2)}px Barlow, sans-serif`;
      if (F !== font) c.font = font = F;
      c.textAlign = t.h < 0 ? 'left' : t.h > 0 ? 'right' : 'center';
      if (t.r) {
        c.save();
        c.translate(X, Y);
        c.rotate(-Math.PI / 2);
        this.word(c, t, 0, dy, px, F);
        c.restore();
      } else this.word(c, t, X, Y + dy, px, F);
    }
    c.globalAlpha = 1;
    c.setTransform(r * k, 0, 0, r * k, r * x, r * y);
    if (this.over) ring(boxOf(this.over), I.over, 1.2);
    if (this.sel) ring(this.sel.box, PICK, 2);
    if (this.hits.length)
      for (const [i, q] of this.hits.entries())
        ring(q.box, i === this.hit ? I.lit : I.soft, i === this.hit ? 2.2 : 1.3);
  }
  // KiCad writes a bar as ~{RST}, low letters as V_{CC} and high ones as m^{2}
  word(c, t, x, y, px, F) {
    if (!t.t.includes('{')) {
      c.fillText(t.t, x, y);
      return;
    }
    const parts = [];
    let last = 0;
    for (const m of t.t.matchAll(MARK)) {
      if (m.index > last) parts.push([t.t.slice(last, m.index), '']);
      parts.push([m[2], m[1]]);
      last = m.index + m[0].length;
    }
    if (last < t.t.length) parts.push([t.t.slice(last), '']);
    const small = F.replace(/[\d.]+px/, `${(px * 0.68).toFixed(2)}px`),
      w = parts.map((p) => {
        c.font = /[_^]/.test(p[1]) ? small : F;
        return c.measureText(p[0]).width;
      }),
      W = w.reduce((a, b) => a + b, 0);
    let X = x - (t.h < 0 ? 0 : t.h > 0 ? W : W / 2);
    const al = c.textAlign;
    c.textAlign = 'left';
    parts.forEach((p, i) => {
      c.font = /[_^]/.test(p[1]) ? small : F;
      c.fillText(p[0], X, p[1] === '_' ? y + px * 0.13 : p[1] === '^' ? y - px * 0.27 : y);
      if (p[1] === '~') c.fillRect(X, y - px * 0.86, w[i], Math.max(1, px * 0.065));
      X += w[i];
    });
    c.textAlign = al;
    c.font = F;
  }

  // ---- which wires, labels and pins belong together ----
  nets() {
    if (this._n) return this._n;
    const { wires: W, pins: Q, names: N } = this.d,
      a = W.length,
      b = a + Q.length,
      up = Int32Array.from({ length: b + N.length }, (_, i) => i),
      root = (i) => {
        while (up[i] !== i) i = up[i] = up[up[i]];
        return i;
      },
      join = (i, j) => {
        up[root(i)] = root(j);
      },
      key = (x, y) => `${Math.round(x * 100)},${Math.round(y * 100)}`,
      at = new Map(),
      tie = (x, y, i) => {
        const q = key(x, y),
          j = at.get(q);
        if (j === undefined) at.set(q, i);
        else join(i, j);
      };
    const on = (p, x, y) => {
      for (let i = 2; i < p.length; i += 2) {
        const x0 = Math.min(p[i - 2], p[i]) - 0.01,
          x1 = Math.max(p[i - 2], p[i]) + 0.01,
          y0 = Math.min(p[i - 1], p[i + 1]) - 0.01,
          y1 = Math.max(p[i - 1], p[i + 1]) + 0.01;
        if (x < x0 || x > x1 || y < y0 || y > y1) continue;
        const dx = p[i] - p[i - 2],
          dy = p[i + 1] - p[i - 1],
          l = Math.hypot(dx, dy) || 1;
        if (Math.abs((x - p[i - 2]) * dy - (y - p[i - 1]) * dx) / l < 0.02) return true;
      }
      return false;
    };
    W.forEach((p, i) => {
      tie(p[0], p[1], i);
      tie(p.at(-2), p.at(-1), i);
    });
    const touch = (x, y, i) => {
      tie(x, y, i);
      for (let w = 0; w < W.length; w++) if (on(W[w], x, y)) join(w, i);
    };
    Q.forEach((p, i) => touch(p[0], p[1], a + i));
    const first = new Map();
    N.forEach(([x, y, n], i) => {
      touch(x, y, b + i);
      if (n && n !== 'J') {
        if (first.has(n)) join(b + i, first.get(n));
        else first.set(n, b + i);
      }
    });
    const sets = new Map(),
      of = (i) => {
        const r = root(i);
        return sets.get(r) || sets.set(r, { wires: [], pins: [], names: new Set() }).get(r);
      };
    W.forEach((_, i) => of(i).wires.push(i));
    Q.forEach((_, i) => of(a + i).pins.push(i));
    N.forEach(([, , n], i) => {
      if (n && n !== 'J') of(b + i).names.add(n);
    });
    return (this._n = { of, pin: (i) => of(a + i), byName: (n) => (first.has(n) ? of(first.get(n)) : null) });
  }
  wireAt(X, Y) {
    const t = Math.max(0.5, 5 / this.k);
    let best = -1,
      bd = t;
    this.d.wires.forEach((p, i) => {
      for (let q = 2; q < p.length; q += 2) {
        const ax = p[q - 2],
          ay = p[q - 1],
          dx = p[q] - ax,
          dy = p[q + 1] - ay,
          l = dx * dx + dy * dy || 1,
          u = Math.max(0, Math.min(1, ((X - ax) * dx + (Y - ay) * dy) / l)),
          D = Math.hypot(X - ax - u * dx, Y - ay - u * dy);
        if (D < bd) {
          bd = D;
          best = i;
        }
      }
    });
    return best;
  }
  at(e) {
    const r = this.cv.getBoundingClientRect();
    return [(e.clientX - r.left - this.x) / this.k, (e.clientY - r.top - this.y) / this.k];
  }
  // what sits under the pointer, a label or a ground sign counts as its net
  under(X, Y) {
    let g = null,
      a = Infinity;
    for (const t of this.d.tags)
      if (X > t[1] - 0.2 && X < t[3] + 0.2 && Y > t[2] - 0.2 && Y < t[4] + 0.2) {
        const q = (t[3] - t[1]) * (t[4] - t[2]);
        if (q < a) {
          a = q;
          g = t;
        }
      }
    if (g) {
      const n = this.nets().byName(g[0]);
      if (n) return { net: n };
    }
    const w = this.wireAt(X, Y);
    if (w >= 0) return { net: this.nets().of(w) };
    let best = null;
    a = Infinity;
    for (const s of this.d.syms) {
      const b = s.box,
        q = (b[2] - b[0]) * (b[3] - b[1]);
      if (X > b[0] - 0.4 && X < b[2] + 0.4 && Y > b[1] - 0.4 && Y < b[3] + 0.4 && q < a) {
        a = q;
        best = s;
      }
    }
    if (best) return { part: best };
    const s = this.d.sheets.find((q) => X > q.x && X < q.x + q.w && Y > q.y && Y < q.y + q.h);
    return s ? { part: s } : {};
  }
  tell(t) {
    this.say.textContent = t || '';
  }
  netName(n) {
    if (!n) return '';
    const L = [...n.names].sort((a, b) => a.length - b.length)[0];
    if (L) return L;
    const i = this.boardNet(n),
      b = i && this.board().nets[i];
    return b ? pretty(b) : '';
  }
  label(n) {
    const t = this.netName(n);
    return t ? `Net ${bare(t)}` : 'A wire with no name';
  }
  hint(q) {
    return q.net
      ? this.label(q.net)
      : q.part
        ? q.part.file
          ? `Open ${bare(q.part.name)}`
          : [q.part.ref, bare(q.part.value)].filter(Boolean).join(', ')
        : this.pin
          ? this.label(this.pin)
          : '';
  }
  input() {
    const c = this.cv,
      fingers = new Map();
    let dn = null,
      gap = 0,
      mid = null;
    const zoom = (px, py, f) => {
      const k = Math.max(0.35, Math.min(90, this.k * f)),
        g = k / this.k;
      this.x = px - (px - this.x) * g;
      this.y = py - (py - this.y) * g;
      this.k = k;
      this.fresh = false;
      this.run = null;
      this.draw();
    };
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      c.focus({ preventScroll: true });
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (fingers.size === 2) {
        const [a, b] = [...fingers.values()];
        gap = Math.hypot(a[0] - b[0], a[1] - b[1]);
        mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        dn = null;
        return;
      }
      dn = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, far: false };
    });
    c.addEventListener('pointermove', (e) => {
      if (fingers.has(e.pointerId)) fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (fingers.size === 2 && gap) {
        const [a, b] = [...fingers.values()],
          d = Math.hypot(a[0] - b[0], a[1] - b[1]),
          m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
          r = c.getBoundingClientRect();
        this.x += m[0] - mid[0];
        this.y += m[1] - mid[1];
        zoom(m[0] - r.left, m[1] - r.top, d / gap);
        gap = d;
        mid = m;
        return;
      }
      if (dn) {
        if (!dn.far && Math.hypot(e.clientX - dn.x, e.clientY - dn.y) < 4) return;
        dn.far = true;
        this.run = null;
        this.x += e.clientX - dn.lx;
        this.y += e.clientY - dn.ly;
        dn.lx = e.clientX;
        dn.ly = e.clientY;
        this.fresh = false;
        c.style.cursor = 'grabbing';
        this.draw();
        return;
      }
      if (fingers.size) return;
      const q = this.under(...this.at(e)),
        n = this.pin || q.net || null,
        t = q.part || null;
      c.style.cursor = t || q.net ? 'pointer' : 'grab';
      if (t !== this.over || n !== this.net) {
        this.over = t;
        this.net = n;
        this.draw();
      }
      this.tell(this.hint(q));
    });
    const up = (e) => {
      fingers.delete(e.pointerId);
      if (fingers.size < 2) gap = 0;
      const s = dn;
      dn = null;
      c.style.cursor = 'grab';
      if (!s || s.far || e.type !== 'pointerup' || e.button) return;
      const q = this.under(...this.at(e));
      if (q.net) {
        this.light(this.pin === q.net ? null : q.net);
        return;
      }
      if (q.part?.file) {
        this.app.preview.sheet(q.part);
        return;
      }
      this.choose(q.part || null);
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('pointerleave', () => {
      if (dn) return;
      this.over = null;
      this.net = this.pin || null;
      this.tell('');
      this.draw();
    });
    c.addEventListener('dblclick', (e) => {
      const q = this.under(...this.at(e));
      if (q.part?.box) this.look(q.part.box);
      else if (!q.net) this.fit();
    });
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const r = c.getBoundingClientRect(),
          u = e.deltaMode === 1 ? 16 : 1;
        if (e.shiftKey && !e.ctrlKey) {
          this.run = null;
          this.x -= (e.deltaX || e.deltaY) * u;
          this.y -= e.deltaX ? e.deltaY * u : 0;
          this.fresh = false;
          this.draw();
        } else
          zoom(
            e.clientX - r.left,
            e.clientY - r.top,
            Math.exp(-Math.max(-240, Math.min(240, e.deltaY * u)) * (e.ctrlKey ? 0.011 : 0.0019)),
          );
      },
      { passive: false },
    );
  }
  choose(s, go) {
    this.sel = s;
    this.pin = this.net = null;
    this.card();
    this.draw();
    this.app.panel?.sheetMark?.();
    if (s && go) this.look(s.box);
  }
  light(n, go) {
    this.pin = this.net = n;
    this.sel = null;
    this.card();
    this.draw();
    this.app.panel?.sheetMark?.();
    if (n && go) {
      let b = [Infinity, Infinity, -Infinity, -Infinity];
      const add = (x, y) => {
        b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)];
      };
      for (const w of n.wires) {
        const p = this.d.wires[w];
        for (let i = 0; i < p.length; i += 2) add(p[i], p[i + 1]);
      }
      for (const i of n.pins) add(this.d.pins[i][0], this.d.pins[i][1]);
      if (b[0] <= b[2]) this.look(near(b, 3));
    }
  }
  // from the board, a part by its name or a net by the pads it touches
  aim(q) {
    if (q.ref) {
      const s = this.d.syms.find((p) => p.ref === q.ref);
      if (s) this.choose(s, true);
      return !!s;
    }
    if (q.pads) {
      const i = this.d.pins.findIndex((p) => q.pads.has(`${p[4]}|${p[2]}`)),
        n = i >= 0 ? this.nets().pin(i) : q.name ? this.nets().byName(q.name) : null;
      if (n) this.light(n, true);
      return !!n;
    }
    return false;
  }

  // ---- the board that goes with it ----
  board() {
    return this.app.model?.docs.find((d) => d.board)?.board;
  }
  boardPart(ref) {
    return this.board() ? this.app.model.parts.find((p) => p.info?.ref === ref) : null;
  }
  boardNet(n) {
    const B = this.board();
    if (!B || !n) return 0;
    for (const i of n.pins) {
      const p = this.d.pins[i],
        q = B.pins?.[p[4]]?.[p[2]];
      if (q) return q;
    }
    for (const t of n.names) {
      const i = B.nets.findIndex((s) => s === t || s === `/${t}` || s.endsWith(`/${t}`));
      if (i > 0) return i;
    }
    return 0;
  }
  pinText(n) {
    const m = new Map();
    for (const i of n.pins) {
      const p = this.d.pins[i];
      if (!p[4]) continue;
      const l = m.get(p[4]) || m.set(p[4], []).get(p[4]);
      if (!l.includes(p[2])) l.push(p[2]);
    }
    const L = [...m].sort((a, b) => natural(a[0], b[0])),
      t = L.slice(0, 4).map(
        ([r, l]) =>
          `${r} pin${l.length > 1 ? 's' : ''} ${l.length > 3 ? `${l.slice(0, 2).join(', ')} and ${l.length - 2} more` : l.join(', ')}`,
      );
    return L.length > 4 ? `${t.slice(0, 3).join(', ')} and ${L.length - 3} more parts` : t.join(', ');
  }
  card() {
    const e = clear(this.chip),
      s = this.sel,
      n = this.pin,
      a = this.app;
    e.hidden = !s && !n;
    if (s) {
      const p = this.boardPart(s.ref);
      put(e, [
        h('b', null, s.ref),
        h('span', { title: s.fp }, [bare(s.value), s.fp].filter((v) => v && v !== s.ref).join(', ')),
        s.dnp ? h('span.not', null, 'Not fitted') : null,
        p
          ? h(
              'button.tool',
              {
                type: 'button',
                onclick: () => {
                  a.preview.close();
                  if (a.mode !== 'view') a.setMode('view');
                  a.select([p]);
                  a.zoomTo([p]);
                  a.panel.reveal(p);
                },
              },
              icon('board', 18),
              h('span', null, 'Show on the board'),
            )
          : null,
      ]);
    } else if (n) {
      const i = this.boardNet(n),
        t = this.pinText(n);
      put(e, [
        h('b', null, this.label(n)),
        t ? h('span', { title: t }, t) : null,
        i
          ? h(
              'button.tool',
              {
                type: 'button',
                onclick: () => {
                  a.preview.close();
                  a.setMode('layers');
                  a.layers.pinned = i;
                  a.layers.setNet(i);
                  a.panel.draw();
                  a.panel.netFill?.();
                },
              },
              icon('stack', 18),
              h('span', null, 'Show in the copper'),
            )
          : null,
      ]);
    }
  }
  find(q, step = 0) {
    q = q.trim().toLowerCase();
    if (!q) {
      this.hits = [];
      this.hit = -1;
      this.q = '';
      this.draw();
      return 0;
    }
    if (q !== this.q) {
      this.q = q;
      const S = this.d.syms
          .filter((s) => s.ref.toLowerCase() === q)
          .concat(
            this.d.syms.filter(
              (s) => s.ref.toLowerCase() !== q && `${s.ref} ${bare(s.value)}`.toLowerCase().includes(q),
            ),
          ),
        T = this.d.tags
          .filter((t) => bare(t[0]).toLowerCase().includes(q))
          .sort((x, y) => (bare(y[0]).toLowerCase() === q) - (bare(x[0]).toLowerCase() === q))
          .map((t) => ({ box: t.slice(1) }));
      this.hits = [
        ...S,
        ...T,
        ...this.d.sheets.filter((s) => bare(s.name).toLowerCase().includes(q)).map((s) => ({ box: boxOf(s) })),
      ];
      this.hit = this.hits.length ? 0 : -1;
    } else if (this.hits.length) this.hit = (this.hit + step + this.hits.length) % this.hits.length;
    if (this.hit >= 0) this.look(this.hits[this.hit].box);
    else this.draw();
    return this.hits.length;
  }
}
// the same page seen through one of its uses, with the part names it has there
export function pageOf(d, path) {
  if (!path || !d.syms.some((s) => s.inst?.[path] && s.inst[path] !== s.ref)) return d;
  const syms = d.syms.map((s) => (s.inst?.[path] ? { ...s, ref: s.inst[path] } : s));
  return {
    ...d,
    syms,
    texts: d.texts.map((t) => (t.k === undefined ? t : { ...t, t: syms[t.k].ref + (t.u || '') })),
    pins: d.pins.map((p) => (p[5] === undefined ? p : [p[0], p[1], p[2], p[3], syms[p[5]].ref, p[5]])),
  };
}
const boxOf = (s) => s.box || [s.x, s.y, s.x + s.w, s.y + s.h];
export async function readSheet(f, tab) {
  if (f._sch) return f._sch;
  const b = await f.bytes();
  return (f._sch = await engine.run('schematic', { bytes: b, name: f.name, tab }, { transfer: [b.buffer] }));
}
