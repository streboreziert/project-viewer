// Pictures, PDFs, notes and tables that sit next to the CAD
import { h, icon, put, clear, toast } from './dom.js';
import { SheetView, readSheet, pageOf } from './sheet.js';
import { desk, start } from './desk.js';
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function inline(s) {
  return esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
}
export function markdown(src) {
  const L = src.replace(/\r/g, '').split('\n'),
    o = [];
  let i = 0;
  const cell = (r) =>
    r
      .trim()
      .replace(/^\||\|$/g, '')
      .split('|')
      .map((c) => c.trim());
  while (i < L.length) {
    const l = L[i];
    if (/^```/.test(l)) {
      const b = [];
      i++;
      while (i < L.length && !/^```/.test(L[i])) b.push(L[i++]);
      i++;
      o.push(`<pre><code>${esc(b.join('\n'))}</code></pre>`);
      continue;
    }
    const hd = l.match(/^(#{1,6})\s+(.*)/);
    if (hd) {
      const n = Math.min(4, hd[1].length);
      o.push(`<h${n}>${inline(hd[2])}</h${n}>`);
      i++;
      continue;
    }
    if (/^\s*\|.*\|/.test(l) && /^\s*\|?[\s:|-]+\|?\s*$/.test(L[i + 1] || '')) {
      const hh = cell(l);
      i += 2;
      const rows = [];
      while (i < L.length && /\|/.test(L[i]) && L[i].trim()) rows.push(cell(L[i++]));
      o.push(
        `<table><tr>${hh.map((c) => `<th>${inline(c)}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</table>`,
      );
      continue;
    }
    const li = l.match(/^\s*([-*+]|\d+[.)])\s+(.*)/);
    if (li) {
      const ol = /\d/.test(li[1]),
        it = [];
      while (i < L.length) {
        const m = L[i].match(/^\s*([-*+]|\d+[.)])\s+(.*)/);
        if (m) it.push(m[2]);
        else if (/^\s{2,}\S/.test(L[i]) && it.length) it[it.length - 1] += ' ' + L[i].trim();
        else break;
        i++;
      }
      o.push(`<${ol ? 'ol' : 'ul'}>${it.map((x) => `<li>${inline(x)}</li>`).join('')}</${ol ? 'ol' : 'ul'}>`);
      continue;
    }
    if (/^\s*(---|\*\*\*)\s*$/.test(l) || !l.trim()) {
      i++;
      continue;
    }
    const p = [l];
    i++;
    while (i < L.length && L[i].trim() && !/^(#|```|\s*[-*+]\s|\s*\d+[.)]\s|\s*\|)/.test(L[i])) p.push(L[i++]);
    o.push(`<p>${inline(p.join(' '))}</p>`);
  }
  return o.join('\n');
}
function table(s, sep) {
  const rows = [];
  let r = [''],
    q = false;
  for (let i = 0; i < s.length && rows.length < 3000; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          r[r.length - 1] += '"';
          i++;
        } else q = false;
      } else r[r.length - 1] += c;
    } else if (c === '"') q = true;
    else if (c === sep) r.push('');
    else if (c === '\n') {
      rows.push(r);
      r = [''];
    } else if (c !== '\r') r[r.length - 1] += c;
  }
  if (r.length > 1 || r[0]) rows.push(r);
  return h(
    'table.grid',
    null,
    rows.map((x, i) =>
      h(
        'tr',
        null,
        x.map((c) => h(i ? 'td' : 'th', null, c)),
      ),
    ),
  );
}
export class Preview {
  constructor(app) {
    this.app = app;
    this.on = null;
    this.trail = [];
  }
  // the only thing in this project, so there is nothing behind it to close to
  get only() {
    return !this.app.model && this.app.cur?.files.length === 1;
  }
  get sch() {
    return !!this.on && this.f?.kind === 'sch';
  }
  close(keep) {
    if (!this.on) return;
    const was = this.sch;
    this.on.remove();
    this.on = null;
    this.view?.free();
    this.view = null;
    this.f = null;
    if (!keep) {
      this.trail = [];
      this.app.pillMarks();
      if (was && this.app.sideOpen) this.app.panel.draw();
    }
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
  }
  // go down into a sheet, or back up
  below(file, from) {
    const dir = from.path.includes('/') ? from.path.slice(0, from.path.lastIndexOf('/') + 1) : '',
      L = this.app.cur.files,
      want = (dir + file)
        .split('/')
        .reduce((o, q) => (q === '..' ? o.slice(0, -1) : q === '.' || !q ? o : [...o, q]), [])
        .join('/'),
      f = L.find((q) => q.path === want) || L.find((q) => q.name === file.split('/').pop());
    return f;
  }
  sheet(s) {
    const from = this.f,
      f = this.below(s.file, from);
    if (!f) {
      toast(`${s.file} is not here. Drop the whole project folder to open its sheets.`);
      return;
    }
    const here = this.path || `/${this.view.d.uuid}`;
    this.open(f, {
      trail: [...this.trail, { f: from, path: this.path, as: this.as }],
      path: `${here}/${s.uuid}`,
      as: s.name,
    });
  }
  // what was open, so a tab looks the same when you come back to it
  state() {
    const v = this.view;
    return this.on
      ? {
          f: this.f,
          trail: this.trail,
          path: this.path,
          as: this.as,
          at: v && { k: v.k, x: v.x, y: v.y, fresh: v.fresh },
        }
      : null;
  }
  async watch() {
    const f = this.f;
    if (!this.sch || !f?.live || this.busy || document.hidden) return;
    this.busy = true;
    try {
      const n = await f.stat();
      if (f.seen && n.lastModified !== f.seen && n.size > 0) {
        f._sch = null;
        const v = this.view,
          at = v && { k: v.k, x: v.x, y: v.y, fresh: v.fresh };
        await this.open(f, { trail: this.trail, path: this.path, as: this.as, at });
        toast(`${f.name} was updated.`);
      }
      f.seen = n.lastModified;
    } catch {
      f.seen = 0;
    }
    this.busy = false;
  }
  async schematic(f, el, bd, o) {
    const d = pageOf(await readSheet(f, this.app.cur?.id), o.path);
    if (this.on !== el) return;
    f.stat?.()
      .then((q) => {
        f.seen = q.lastModified;
      })
      .catch(() => {});
    const hd = el.querySelector('header'),
      n = h('span.cnt'),
      inp = h('input', {
        type: 'search',
        placeholder: 'Find a part or net',
        spellcheck: false,
        oninput: () => {
          const k = this.view.find(inp.value);
          n.textContent = inp.value.trim() ? (k ? `${this.view.hit + 1} of ${k}` : 'Not here') : '';
        },
        onkeydown: (e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            const k = this.view.find(inp.value, e.shiftKey ? -1 : 1);
            if (k) n.textContent = `${this.view.hit + 1} of ${k}`;
          }
          if (e.key === 'Escape') {
            if (inp.value) {
              inp.value = '';
              this.view.find('');
              n.textContent = '';
            }
            this.view.cv.focus({ preventScroll: true });
          }
        },
      });
    this.inp = inp;
    if (this.trail.length)
      hd.prepend(
        h(
          'button.small',
          {
            type: 'button',
            onclick: () => {
              const b = this.trail.at(-1);
              this.open(b.f, { trail: this.trail.slice(0, -1), path: b.path, as: b.as });
            },
          },
          icon('left', 16),
          this.trail.at(-1).as || this.trail.at(-1).f.name.replace(/\.kicad_sch$/i, ''),
        ),
      );
    if (o.as && o.as !== f.name.replace(/\.kicad_sch$/i, '')) hd.querySelector('b').textContent = `${o.as}, ${f.name}`;
    hd.insertBefore(
      h('label.find', { style: { margin: 0, width: '210px' } }, icon('search', 17), inp, n),
      hd.lastChild,
    );
    hd.insertBefore(
      h('button.small', { type: 'button', title: 'Fit the sheet', onclick: () => this.view.fit() }, 'Fit'),
      hd.lastChild,
    );
    bd.classList.add('flat');
    this.view = new SheetView(this.app, bd, d, f);
    if (this.app.sideOpen) this.app.panel.draw();
    if (o.pick) this.view.aim(o.pick);
    if (o.at) {
      Object.assign(this.view, o.at);
      this.view.draw();
    }
    document.fonts?.ready.then(() => this.view?.draw());
  }
  async open(f, o = {}) {
    this.close(true);
    this.trail = o.trail || [];
    this.path = o.path;
    this.as = o.as;
    this.f = f;
    const bd = h('div.bd'),
      el = h(
        'div.sheet',
        null,
        h(
          'header',
          null,
          h('b', { title: f.path }, f.name),
          desk
            ? f.abs && f.kind !== 'sch'
              ? h('button.small', { type: 'button', onclick: () => start(f.abs) }, 'Open in its own program')
              : null
            : f.kind === 'pdf' || f.kind === 'image'
              ? h(
                  'button.small',
                  { type: 'button', onclick: () => this.url && window.open(this.url, '_blank') },
                  'Open in a new tab',
                )
              : null,
          h(
            'button.ib',
            {
              type: 'button',
              'aria-label': 'Close preview',
              title: 'Close preview',
              hidden: this.only,
              onclick: () => this.close(),
            },
            icon('close'),
          ),
        ),
        bd,
      );
    this.app.stage.append(el);
    this.on = el;
    this.app.pillMarks();
    try {
      if (f.kind === 'sch') {
        await this.schematic(f, el, bd, o);
        return;
      }
      const file = await f.file();
      if (this.on !== el) return;
      if (f.kind === 'image') {
        this.url = URL.createObjectURL(
          f.ext === 'svg' ? new Blob([await file.arrayBuffer()], { type: 'image/svg+xml' }) : file,
        );
        put(bd, [h('img', { src: this.url, alt: f.name })]);
      } else if (f.kind === 'pdf') {
        this.url = URL.createObjectURL(new Blob([await file.arrayBuffer()], { type: 'application/pdf' }));
        put(bd, [h('iframe', { src: this.url, title: f.name })]);
      } else {
        const t = new TextDecoder().decode(await file.slice(0, 1500000).arrayBuffer());
        clear(bd);
        if (f.ext === 'md') put(bd, [h('div.md', { html: markdown(t) })]);
        else if (f.ext === 'csv' || f.ext === 'tsv')
          put(bd, [
            table(
              t,
              f.ext === 'tsv'
                ? '\t'
                : t.split('\n')[0].split(';').length > t.split('\n')[0].split(',').length
                  ? ';'
                  : ',',
            ),
          ]);
        else put(bd, [h('pre', null, t)]);
      }
    } catch (e) {
      console.warn(e);
      if (this.on === el) this.close();
      const alone = this.app.cur?.files.length === 1 && !this.app.model;
      if (alone) this.app.close(this.app.cur);
      toast(
        e.message === 'CUT_SHORT'
          ? `${f.name} stops halfway, so it was not saved or copied in full. Save it again in KiCad and drop the new one.`
          : e.message === 'OLD_SCH'
            ? 'This schematic is from KiCad 5 or older. Open it in a newer KiCad, save it, and it shows here.'
            : `${f.name} could not be opened.`,
        { bad: true },
      );
    }
  }
}
