// The side panel: the parts tree, facts about what is picked, files, layers and nets
import * as THREE from 'three';
import { h, icon, put, clear, menu, toast, dims, volTxt, areaTxt, plural } from './dom.js';
import { layFlat } from './analyse.js';
import { common } from './modes.js';
import { LAYER_INK } from './model.js';
import { SOLID, advice } from './files.js';
import { byRef } from './sheet.js';
import { stl, flat, partDxf, save, safe, csv, zip, plates, threeMf } from './share.js';
import { store } from './store.js';
import { desk, start, FILES } from './desk.js';

export const MACHINES = [
  { k: 'x1c', name: 'Bambu X1 Carbon', w: 256, d: 256, h: 256, keep: [18, 28] },
  { k: 'p1s', name: 'Bambu P1', w: 256, d: 256, h: 256, keep: [18, 28] },
  { k: 'ttc', name: 'TTC450 router', w: 460, d: 460, h: 80 },
  { k: 'any', name: 'Any size', w: 1e5, d: 1e5, h: 1e5 },
];
const MATS = [
  ['PLA', 1.24],
  ['PETG', 1.27],
  ['ABS', 1.04],
  ['ASA', 1.07],
  ['TPU', 1.21],
  ['Nylon', 1.14],
  ['Resin', 1.15],
  ['Aluminium', 2.7],
  ['Steel', 7.85],
  ['Brass', 8.5],
  ['Copper', 8.96],
  ['Acrylic', 1.19],
  ['FR4', 1.85],
  ['Birch plywood', 0.68],
];
const CAT = [
  ['U', 'Chips'],
  ['IC', 'Chips'],
  ['Q', 'Transistors'],
  ['R', 'Resistors'],
  ['RN', 'Resistors'],
  ['C', 'Capacitors'],
  ['L', 'Inductors'],
  ['FB', 'Inductors'],
  ['D', 'Diodes'],
  ['LED', 'LEDs'],
  ['J', 'Connectors'],
  ['P', 'Connectors'],
  ['CN', 'Connectors'],
  ['CON', 'Connectors'],
  ['SW', 'Switches'],
  ['S', 'Switches'],
  ['RV', 'Pots'],
  ['Y', 'Crystals'],
  ['X', 'Crystals'],
  ['K', 'Relays'],
  ['F', 'Fuses'],
  ['T', 'Transformers'],
  ['BT', 'Batteries'],
  ['BAT', 'Batteries'],
  ['BZ', 'Sound'],
  ['LS', 'Sound'],
  ['MK', 'Sound'],
  ['MIC', 'Sound'],
  ['ANT', 'Antennas'],
  ['AE', 'Antennas'],
  ['SH', 'Shields'],
  ['TP', 'Test points'],
];
export const catOf = (p) => {
  if (p.d.board) return '';
  const i = p.info;
  if (!i) return null;
  if (/LED/i.test(i.fp)) return 'LEDs';
  const r = (i.ref.match(/^[A-Za-z]+/) || [''])[0].toUpperCase();
  return (CAT.find((c) => c[0] === r) || [0, 'Other parts'])[1];
};
const swatch = (p) => {
  const c = p.geo?.col ? avg(p.geo) : '#' + (p.color || new THREE.Color('#999')).getHexString();
  return c;
};
const avg = (g) => {
  if (g._css) return g._css;
  const c = [0, 0, 0];
  let n = 0;
  const s = Math.max(1, Math.floor(g.col.length / 900)) * 3;
  for (let i = 0; i < g.col.length; i += s) {
    c[0] += g.col[i];
    c[1] += g.col[i + 1];
    c[2] += g.col[i + 2];
    n++;
  }
  return (g._css = `rgb(${c.map((v) => Math.round(v / n)).join()})`);
};

export class Side {
  constructor(app) {
    this.app = app;
    this.tab = 'parts';
    this.q = '';
    this.open = new Set();
    this.shut = new Set();
    this.el = h('aside.side', { 'aria-label': 'Project contents' });
    this.rows = new Map();
  }
  get list() {
    return this.el.querySelector('.list');
  }
  draw() {
    const a = this.app,
      P = a.cur,
      keep = this.list?.scrollTop || 0;
    clear(this.el);
    this.rows.clear();
    if (!P) return;
    const sch = a.preview.sch,
      m = sch ? 'sch' : a.mode,
      first =
        m === 'build'
          ? ['parts', a.build.way === 'steps' ? 'Steps' : 'What to make']
          : m === 'layers'
            ? ['parts', 'Layers']
            : [
                'parts',
                !sch && a.model && !a.model.parts.length && a.model.docs.some((d) => d.path) ? 'Moves' : 'Parts',
              ];
    const T = (k, n) =>
      h(
        'button',
        {
          type: 'button',
          role: 'tab',
          'aria-selected': String(this.tab === k),
          onclick: () => {
            this.tab = k;
            this.q = '';
            this.draw();
          },
        },
        n,
      );
    put(this.el, [
      h(
        'div.sidetabs',
        { role: 'tablist' },
        T(...first),
        P.files.length > 1 && !P.shared ? T('files', `Files ${P.files.length > 999 ? '' : P.files.length}`) : null,
        h('span.sp'),
        h(
          'button.ib',
          { type: 'button', 'aria-label': 'Close this panel', title: 'Close this panel', onclick: () => a.side(false) },
          icon('right'),
        ),
      ),
    ]);
    if (this.tab === 'files' && P.files.length > 1 && !P.shared) this.files(P);
    else if (sch) this.sheet();
    else if (m === 'build') a.build.way === 'steps' ? this.steps() : this.making();
    else if (m === 'layers') this.layers();
    else this.parts();
    if (this.list) this.list.scrollTop = keep;
  }
  finder(ph, f) {
    return h(
      'label.find',
      null,
      icon('search', 18),
      h('input', {
        type: 'search',
        placeholder: ph,
        value: this.q,
        spellcheck: false,
        oninput: (e) => {
          this.q = e.target.value;
          f();
        },
      }),
    );
  }

  // ---- parts ----
  parts() {
    const a = this.app,
      M = a.model,
      box = h('div.list');
    if (M && !M.parts.length && M.docs.some((d) => d.path))
      return this.path(
        M.docs.find((d) => d.path),
        box,
      );
    if (!M || !M.parts.length) {
      put(this.el, [
        h(
          'p.empty',
          null,
          M?.docs.length
            ? 'This file is a drawing, so there are no parts to list.'
            : a.cur.files.length > 1
              ? 'Nothing is open yet. Pick a file from the list.'
              : 'The parts show up here once the file is read.',
        ),
      ]);
      return;
    }
    if (M.parts.length > 9) put(this.el, [this.finder('Find a part', () => this.fill(box))]);
    put(this.el, [box, (this.info = h('div.facts'))]);
    this.fill(box);
    this.facts();
  }
  // ---- the parts of the schematic that is open ----
  sheet() {
    const v = this.app.preview.view,
      box = h('div.list');
    this.srows = [];
    if (!v) {
      put(this.el, [h('p.empty', null, 'Reading the schematic.')]);
      return;
    }
    if (v.d.syms.length > 9) put(this.el, [this.finder('Find a part', () => this.sheetFill(box))]);
    put(this.el, [box, (this.info = h('div.facts'))]);
    this.sheetFill(box);
    this.sheetMark();
  }
  sheetFill(box) {
    const v = this.app.preview.view,
      d = v.d,
      q = this.q.trim().toLowerCase(),
      G = new Map();
    clear(box);
    this.srows = [];
    const line = (o) => {
      const r = h(
        'div.pr',
        {
          style: { paddingLeft: 8 + (o.d || 0) * 15 + 'px' },
          onpointerenter: () => {
            if (o.s) {
              v.over = o.s;
              v.draw();
            }
          },
          onpointerleave: () => {
            if (o.s) {
              v.over = null;
              v.draw();
            }
          },
        },
        o.key
          ? h(
              'button.tw' + (o.op ? '.op' : ''),
              {
                type: 'button',
                'aria-label': o.op ? 'Close group' : 'Open group',
                'aria-expanded': String(!!o.op),
                onclick: () => this.fold(o, box),
              },
              icon('right', 16),
            )
          : o.pad
            ? h('i.tw')
            : null,
        h(
          'button.go',
          { type: 'button', onclick: o.go || (() => this.fold(o, box)) },
          o.i ? icon(o.i, 17) : null,
          h('span.nm', { title: o.name }, o.name),
          o.q ? h('span.q', { title: o.q }, o.q) : null,
        ),
      );
      if (o.dnp) r.classList.add('off');
      if (o.s && !o.s.file) this.srows.push([r, o.s]);
      return r;
    };
    if (d.sheets.length && !q) {
      put(box, [h('div.gh', null, h('span', null, 'Sheets'), h('span', null, String(d.sheets.length)))]);
      put(
        box,
        [...d.sheets]
          .sort((x, y) => byRef(x.name, y.name))
          .map((s) => line({ name: s.name, i: 'sch', s, go: () => this.app.preview.sheet(s) })),
      );
      if (d.syms.length)
        put(box, [h('div.gh', null, h('span', null, 'Parts on this sheet'), h('span', null, String(d.syms.length)))]);
    }
    const seen = new Map();
    for (const s of d.syms) {
      const w = `${s.ref} ${s.value}`.toLowerCase();
      if (q && !w.includes(q)) continue;
      const o = seen.get(s.ref);
      if (o && !/\?$/.test(s.ref)) continue;
      seen.set(s.ref, s);
      const c = catOf({ d: {}, info: { fp: s.fp, ref: s.ref } }) || 'Other parts';
      (G.get(c) || G.set(c, []).get(c)).push(s);
    }
    const n = seen.size;
    if (!n) {
      put(box, [
        h(
          'p.empty',
          null,
          q ? `No part is called ${this.q}.` : d.sheets.length ? '' : 'This sheet has no parts on it.',
        ),
      ]);
      return;
    }
    for (const [c, L] of [...G].sort((x, y) => y[1].length - x[1].length)) {
      const key = `sch/${c}`,
        op = !!q || this.open.has(key) || (n <= 60 && !this.shut.has(key));
      put(box, [line({ name: c, q: String(L.length), i: 'stack', key, op })]);
      if (op)
        put(
          box,
          L.sort((x, y) => byRef(x.ref, y.ref)).map((s) =>
            line({
              name: s.ref,
              q: clean2(s.value),
              d: 1,
              pad: true,
              s,
              dnp: s.dnp,
              go: () => {
                if (innerWidth < 700) this.app.side(false);
                v.choose(s, true);
              },
            }),
          ),
        );
    }
  }
  fold(o, box) {
    if (!o.key) return;
    if (o.op) {
      this.open.delete(o.key);
      this.shut.add(o.key);
    } else {
      this.open.add(o.key);
      this.shut.delete(o.key);
    }
    this.sheetFill(box);
    this.sheetMark();
  }
  sheetMark() {
    const v = this.app.preview.view,
      box = this.info;
    if (!v || !box?.isConnected || !this.app.preview.sch) return;
    for (const [r, s] of this.srows || []) {
      const on = v.sel === s;
      if (on && !r.classList.contains('sel')) r.scrollIntoView({ block: 'nearest' });
      r.classList.toggle('sel', on);
    }
    const F = (k, t) => t && h('div', null, k, h('b', null, t)),
      s = v.sel,
      d = v.d;
    clear(box);
    if (s)
      put(box, [
        h('h4', null, s.ref),
        F('Value', clean2(s.value)),
        F('Footprint', s.fp),
        F('Fitted', s.dnp ? 'No' : null),
      ]);
    else
      put(box, [
        h('h4', null, clean2(d.title)),
        F('Parts', d.syms.length ? String(new Set(d.syms.map((q) => q.ref)).size) : null),
        F('Sheets below', d.sheets.length ? String(d.sheets.length) : null),
        F('Revision', d.info.rev),
        F('Date', d.info.date),
        F('Company', d.info.company),
        F('File', v.file.name),
      ]);
  }
  path(d, box) {
    // a print or a router job
    const P = d.path,
      m = (v) =>
        v > 1e5 ? `${(v / 1000).toFixed(0)} m` : v > 1000 ? `${(v / 1000).toFixed(1)} m` : `${Math.round(v)} mm`,
      F = (k, v) => v && h('div', null, k, h('b', null, v)),
      s = Math.round(P.sec || 0),
      time = s
        ? [
            Math.floor(s / 3600) ? `${Math.floor(s / 3600)} h` : '',
            s < 60 ? `${s} s` : `${Math.round((s % 3600) / 60)} min`,
          ]
            .filter(Boolean)
            .join(' ')
        : '',
      b = this.app.model.raw.getSize(new THREE.Vector3());
    put(
      box,
      P.kinds.map((n, i) =>
        P.run?.[i]
          ? h(
              'div.pr',
              null,
              h('i.sw', { style: { background: `rgb(${P.cols[i].join()})` } }),
              h('span.nm', null, n),
              h('span.q', null, m(P.run[i])),
            )
          : null,
      ),
    );
    put(this.el, [
      box,
      h(
        'div.facts',
        null,
        h('h4', null, this.app.cur.title),
        F('Size', dims([b.x, b.y, b.z])),
        P.printer ? F('Layers', String(P.layers.length - 1)) : null,
        F(P.printer ? 'Print time' : 'Cutting time', time && (P.real ? time : `${time}, from the feed rates`)),
        P.gram ? F('Filament', weight(P.gram)) : null,
        F('File', this.app.cur.source),
        this.app.mode === 'try'
          ? null
          : h('p', { style: { color: 'var(--dim)', marginTop: '6px' } }, 'Open Try it to play the path.'),
      ),
    ]);
  }
  fill(box) {
    const M = this.app.model;
    clear(box);
    this.rows.clear();
    const q = this.q.trim().toLowerCase(),
      root = { name: '', kids: new Map(), parts: [] };
    let L = M.parts;
    if (q) {
      L = L.filter((p) => `${p.name} ${p.kind} ${p.info?.value || ''}`.toLowerCase().includes(q));
      if (!L.length) {
        put(box, [h('p.empty', null, `No part is called ${this.q}.`)]);
        return;
      }
    }
    for (const p of L) {
      const c = catOf(p),
        path = c === null ? p.path : c ? [c] : [];
      let n = root;
      for (const s of path) {
        if (!n.kids.has(s)) n.kids.set(s, { name: s, kids: new Map(), parts: [] });
        n = n.kids.get(s);
      }
      n.parts.push(p);
    }
    const all = (n) => [...n.parts, ...[...n.kids.values()].flatMap(all)],
      roomy = L.length <= 60 || !!q;
    const node = (n, key, d) => {
      const list = all(n),
        op = this.open.has(key) || (roomy && !this.shut.has(key));
      put(box, [this.row(list, { name: n.name, q: String(list.length), d, key, op, group: true })]);
      if (op) inner(n, key, d + 1);
    };
    const inner = (n, key, d) => {
      for (const k of [...n.kids.values()].sort((x, y) =>
        n === root && M.docs.some((o) => o.board) ? all(y).length - all(x).length : 0,
      ))
        node(k, `${key}/${k.name}`, d);
      const same = new Map();
      for (const p of n.parts) {
        const k = p.info ? `${p.info.value}|${p.info.fp}` : M.geomId(p.geo) + '|' + common([p.name, p.name + '1']);
        (same.get(k) || same.set(k, []).get(k)).push(p);
      }
      const pad = n.kids.size > 0 || [...same.values()].some((l) => l.length > 1);
      for (const [k, ps] of same) {
        if (ps.length === 1) {
          const p = ps[0];
          put(box, [this.row(ps, { name: p.name, q: p.info ? p.info.value : p.kind, d, pad, sw: swatch(p) })]);
          continue;
        }
        const kk = `${key}#${k}`,
          op = this.open.has(kk) || !!q,
          i = ps[0].info;
        put(box, [
          this.row(ps, {
            name: i ? i.value || i.fp : common(ps.map((p) => p.name)),
            q: `×${ps.length}`,
            d,
            key: kk,
            op,
            sw: swatch(ps[0]),
          }),
        ]);
        if (op)
          for (const p of ps) put(box, [this.row([p], { name: p.name, q: '', d: d + 1, pad: true, sw: swatch(p) })]);
      }
    };
    inner(root, '', 0);
  }
  row(ps, o) {
    const a = this.app,
      off = ps.every((p) => p.hidden),
      r = h(
        'div.pr',
        {
          style: { paddingLeft: 8 + o.d * 15 + 'px' },
          onpointerenter: () => a.hoverParts(ps, true),
          onpointerleave: () => a.hoverParts([], true),
        },
        o.key
          ? h(
              'button.tw' + (o.op ? '.op' : ''),
              {
                type: 'button',
                'aria-label': o.op ? 'Close group' : 'Open group',
                'aria-expanded': String(!!o.op),
                onclick: () => {
                  if (o.op) {
                    this.open.delete(o.key);
                    this.shut.add(o.key);
                  } else {
                    this.open.add(o.key);
                    this.shut.delete(o.key);
                  }
                  this.fill(this.list);
                },
              },
              icon('right', 16),
            )
          : o.pad
            ? h('i.tw')
            : null,
        h(
          'button.go',
          {
            type: 'button',
            onclick: (e) => a.select(ps, false, e.shiftKey || e.metaKey || e.ctrlKey),
            ondblclick: () => a.zoomTo(ps),
            oncontextmenu: (e) => {
              e.preventDefault();
              if (!ps.some((p) => p.sel)) a.select(ps);
              a.partMenu([e.clientX, e.clientY]);
            },
          },
          o.sw ? h('i.sw', { style: { background: o.sw } }) : o.group ? icon('stack', 17) : null,
          h('span.nm', { title: o.name }, o.name),
          o.q ? h('span.q', null, o.q) : null,
        ),
        h(
          'button.ey',
          {
            type: 'button',
            'aria-label': off ? 'Show' : 'Hide',
            title: off ? 'Show' : 'Hide',
            onclick: () => a.hide(ps, !off),
          },
          icon(off ? 'eyeoff' : 'eye', 18),
        ),
      );
    if (off) r.classList.add('off');
    if (ps.every((p) => p.sel)) r.classList.add('sel');
    for (const p of ps) (this.rows.get(p) || this.rows.set(p, []).get(p)).push([r, ps]);
    return r;
  }
  mark() {
    for (const l of this.rows.values())
      for (const [r, ps] of l) {
        r.classList.toggle(
          'sel',
          ps.every((p) => p.sel),
        );
        r.classList.toggle(
          'hov',
          ps.some((p) => p.hov),
        );
        const off = ps.every((p) => p.hidden);
        if (r.classList.contains('off') !== off) {
          r.classList.toggle('off', off);
          const e = r.querySelector('.ey');
          if (e) {
            clear(e).append(icon(off ? 'eyeoff' : 'eye', 18));
            e.setAttribute('aria-label', off ? 'Show' : 'Hide');
          }
        }
      }
    if (this.info?.isConnected) this.facts();
  }
  reveal(p) {
    if (!this.app.sideOpen || this.tab !== 'parts') return;
    const r = this.rows.get(p)?.[0]?.[0];
    r?.scrollIntoView({ block: 'nearest' });
  }
  facts() {
    const a = this.app,
      M = a.model,
      S = M.parts.filter((p) => p.sel),
      box = clear(this.info),
      F = (k, v) => v && h('div', null, k, h('b', null, v));
    const mat = store.load('mat', 'PLA'),
      den = MATS.find((m) => m[0] === mat)?.[1] || 1.24;
    if (S.length === 1) {
      const p = S[0],
        g = p.geo,
        i = p.info,
        bd = p.d.board && p.doc.board;
      put(box, [h('h4', null, p.name)]);
      if (i)
        put(box, [
          F('Value', i.value),
          F('Footprint', i.fp),
          F('Side', i.side === 'B' ? 'Bottom' : 'Top'),
          F('Part number', i.mpn),
          F('Fitted', i.dnp ? 'No' : null),
          F('Body', p.guess || p.d.guess ? 'Stand in, sized from the footprint' : 'Real model'),
        ]);
      else if (p.kind) put(box, [F('Product', p.kind)]);
      put(box, [
        F('Size', dims(bd ? [bd.w, bd.h, bd.t] : p.dims())),
        g.closed && !i ? F('Volume', volTxt(g.vol)) : null,
        !i ? F('Surface', areaTxt(g.area)) : null,
        bd ? F('Copper layers', String(bd.layers.filter((l) => /Cu$/.test(l.id)).length)) : null,
        bd ? F('Holes', String(bd.holes)) : null,
        bd && bd.nets.length > 2 ? F('Nets', String(bd.nets.filter((n) => n && !loose(n)).length)) : null,
      ]);
      if (g.closed && !i && !bd)
        put(box, [
          h(
            'div',
            null,
            h(
              'select',
              {
                'aria-label': 'Material',
                onchange: (e) => {
                  store.set('mat', e.target.value);
                  this.facts();
                },
              },
              MATS.map((m) => h('option', { value: m[0], selected: m[0] === mat }, m[0])),
            ),
            h('b', null, weight((g.vol / 1000) * den) + ' solid'),
          ),
        ]);
      if (p.doc.plate)
        put(box, [
          h(
            'div',
            null,
            'Thickness',
            h('input', {
              type: 'number',
              min: 0.1,
              max: 200,
              step: 0.5,
              value: p.doc.plate.t,
              style: { width: '74px', background: 'var(--raise2)', border: 0, borderRadius: '6px', padding: '3px 7px' },
              onchange: (e) => a.rethick(+e.target.value),
            }),
          ),
        ]);
    } else {
      const L = S.length ? S : M.visible(),
        v = L.reduce((t, p) => t + (p.geo.closed && !p.info ? p.geo.vol : 0), 0),
        pcb = M.docs.find((d) => d.board),
        t = L.reduce((s, p) => s + p.geo.tris, 0);
      const b = (S.length ? M.bounds(S) : M.raw).getSize(new THREE.Vector3());
      put(box, [
        h('h4', null, S.length ? `${plural(S.length, 'part')} selected` : a.cur.title),
        pcb && !S.length ? F('Board', dims([pcb.board.w, pcb.board.h, pcb.board.t])) : F('Size', dims([b.x, b.y, b.z])),
        !S.length ? F('Parts', String(M.parts.length)) : null,
        v ? F('Volume', volTxt(v)) : null,
        F('Triangles', t.toLocaleString('en-US').replace(/,/g, ' ')),
        !S.length && a.cur.source ? F('File', a.cur.source) : null,
      ]);
      for (const n of new Set(M.docs.flatMap((d) => d.notes || [])))
        put(box, [h('p', { style: { color: 'var(--dim)', marginTop: '6px' } }, n)]);
    }
  }

  // ---- files ----
  files(P) {
    const box = h('div.list');
    if (P.files.length > 14) put(this.el, [this.finder('Find a file', () => this.fillFiles(P, box))]);
    put(this.el, [box]);
    this.fillFiles(P, box);
  }
  fillFiles(P, box) {
    clear(box);
    const q = this.q.trim().toLowerCase(),
      G = [
        ['Models and boards', []],
        ['Sets', []],
        ['Drawings and toolpaths', []],
        ['Pictures', []],
        ['Documents', []],
        ['Zips', []],
        ['Needs its own program', []],
        ['Everything else', []],
        ['Schematics', []],
      ],
      put2 = (f) => {
        const k = f.kind;
        (k === 'sch'
          ? G[8]
          : k === 'gerber' || k === 'set'
            ? G[1]
            : k === 'dxf' || k === 'gcode'
              ? G[2]
              : SOLID.has(k)
                ? G[0]
                : k === 'image'
                  ? G[3]
                  : k === 'pdf' || k === 'text'
                    ? G[4]
                    : k === 'zip'
                      ? G[5]
                      : k === 'locked'
                        ? G[6]
                        : G[7])[1].push(f);
      };
    for (const f of P.items) if (!q || f.path.toLowerCase().includes(q) || f.name.toLowerCase().includes(q)) put2(f);
    const ranks = new Map((P.ranked || []).map((r, i) => [r.f, i]));
    G[0][1].sort((x, y) => (ranks.get(x) ?? 999) - (ranks.get(y) ?? 999));
    let any = false;
    G.splice(1, 0, G.pop());
    for (const [n, l] of G) {
      if (!l.length) continue;
      any = true;
      const cap = this.open.has('files ' + n) ? 1e9 : n === 'Everything else' && !q ? 0 : 60;
      put(box, [h('div.gh', null, h('span', null, n), h('span', null, String(l.length)))]);
      for (const f of l.slice(0, cap)) put(box, [this.fileRow(P, f)]);
      if (l.length > cap)
        put(box, [
          h(
            'button.pr',
            {
              type: 'button',
              onclick: () => {
                this.open.add('files ' + n);
                this.fillFiles(P, box);
              },
            },
            h('span.nm', { style: { color: 'var(--dim)' } }, cap ? `Show all ${l.length}` : 'Show them'),
          ),
        ]);
    }
    if (!any) put(box, [h('p.empty', null, `No file is called ${this.q}.`)]);
  }
  fileRow(P, f) {
    const a = this.app,
      dir = f.members ? f.dir : f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '',
      on = P.shown.includes(f.path),
      can = SOLID.has(f.kind),
      look = f.kind === 'image' || f.kind === 'pdf' || f.kind === 'text' || f.kind === 'sch';
    const ic =
      {
        kicad: 'board',
        sch: 'sch',
        gerber: 'board',
        dxf: 'drawing',
        gcode: 'path',
        image: 'image',
        pdf: 'text',
        text: 'text',
        zip: 'zip',
        set: 'stack',
        step: 'bolt',
        other: 'file',
        locked: 'file',
      }[f.kind] || 'cube';
    return h(
      'div.pr.two' + (on ? '.cur' : '') + (can || look || f.kind === 'zip' || f.kind === 'locked' ? '' : '.off'),
      {
        oncontextmenu: (e) => {
          const at = f.abs || f.members?.[0].abs;
          if (!at) return;
          e.preventDefault();
          menu(spot(e), diskMenu(at, f.members ? null : f));
        },
      },
      h(
        'button.go',
        {
          type: 'button',
          onclick: () =>
            f.kind === 'locked'
              ? toast(advice(f.ext), { ms: 7000 })
              : can
                ? a.open(f)
                : look
                  ? a.preview.open(f)
                  : f.kind === 'zip'
                    ? a.unzipInto(f)
                    : toast(`There is no preview for ${f.ext ? f.ext.toUpperCase() : 'this kind of'} files.`),
        },
        icon(ic, 19),
        h('span.nm', null, h('span', { title: f.path }, f.name), dir ? h('small', { title: dir }, dir) : null),
      ),
      can && P.shown.length && !on
        ? h(
            'button.ey',
            {
              type: 'button',
              title: 'Add next to what is open',
              'aria-label': 'Add next to what is open',
              onclick: () => a.open(f, { add: true }),
            },
            icon('plus', 18),
          )
        : null,
    );
  }

  // ---- what to make ----
  making() {
    const a = this.app,
      M = a.model,
      rows = a.build.rows(),
      box = h('div.list'),
      pcb = M.docs.some((d) => d.board),
      bed = MACHINES.find((m) => m.k === store.load('bed', 'x1c')) || MACHINES[0];
    if (!rows.length) {
      put(this.el, [h('p.empty', null, 'This file has no solid parts to make.')]);
      return;
    }
    if (rows.length > 12) put(this.el, [this.finder('Find a part', () => fill())]);
    put(this.el, [box]);
    const fill = () => {
      clear(box);
      const q = this.q.trim().toLowerCase();
      for (const r of rows) {
        if (q && !`${r.name} ${r.sub || ''} ${(r.refs || []).join(' ')}`.toLowerCase().includes(q)) continue;
        put(box, [this.makeRow(r, bed, pcb)]);
      }
    };
    fill();
    this.thumbs(box);
    const mine = rows.filter((r) => !r.buy),
      n = mine.reduce((t, r) => t + r.qty, 0);
    put(this.el, [
      h(
        'div.foot',
        null,
        pcb
          ? null
          : h(
              'label',
              null,
              h(
                'select',
                {
                  'aria-label': 'Machine to check against',
                  style: { width: '100%', maxWidth: 'none', height: '32px' },
                  onchange: (e) => {
                    store.set('bed', e.target.value);
                    this.draw();
                  },
                },
                MACHINES.map((m) =>
                  h(
                    'option',
                    { value: m.k, selected: m.k === bed.k },
                    m.w > 9e4 ? 'Do not check sizes' : `Fits ${m.name}, ${m.w} × ${m.d} × ${m.h} mm`,
                  ),
                ),
              ),
            ),
        pcb
          ? h(
              'button.small.pri',
              { type: 'button', onclick: () => this.saveCsv() },
              icon('save', 18),
              'Save the parts list',
            )
          : h(
              'button.small.pri',
              { type: 'button', disabled: !n, onclick: () => this.saveAll(mine) },
              icon('save', 18),
              n ? `Save ${plural(mine.length, 'part')} as STL` : 'Nothing marked to make',
            ),
        pcb
          ? null
          : h(
              'div.two2',
              null,
              h(
                'button.small',
                {
                  type: 'button',
                  disabled: !n || bed.w > 9e4,
                  onclick: () => this.savePlates(mine, bed),
                  title: 'Pack every part to make onto print plates',
                },
                'Print plates',
              ),
              h('button.small', { type: 'button', onclick: () => this.saveCsv() }, 'Parts list'),
            ),
      ),
    ]);
  }
  makeRow(r, bed, pcb) {
    const a = this.app,
      L = layFlat(r.p.geo),
      B = r.p.doc.board,
      big = !r.buy && !fitsBed(L, bed),
      s = r.board
        ? `Bare board, ${dims([B.w, B.h, B.t])}`
        : pcb
          ? [r.sub, r.refs?.slice(0, 7).join(' ') + (r.refs?.length > 7 ? ` and ${r.refs.length - 7} more` : '')]
              .filter(Boolean)
              .join(', ')
          : big
            ? `${dims([L.w, L.d, L.h])}, too big for ${bed.name}`
            : dims([L.w, L.d, L.h]);
    const el = h(
      'div.br' + (r.buy && !r.board && !pcb ? '.buy' : '') + (r.parts.every((p) => p.sel) ? '.sel' : ''),
      { onpointerenter: () => a.hoverParts(r.parts, true), onpointerleave: () => a.hoverParts([], true) },
      h('span.n', null, r.n),
      h('div.ph', { data: { n: r.n } }),
      h(
        'button.go',
        {
          type: 'button',
          onclick: () =>
            a.select(
              r.parts.filter((p) => !p.hidden),
              true,
            ),
          ondblclick: () => a.zoomTo(r.parts.filter((p) => p.shown)),
        },
        h('b', { title: r.name }, r.name),
        h('small' + (big ? '.bad' : ''), { title: s }, r.buy && !pcb ? `To buy, ${s}` : s),
      ),
      h(
        'span.rt',
        null,
        r.qty > 1 ? h('em', null, `×${r.qty}`) : null,
        h(
          'button.ib',
          {
            type: 'button',
            'aria-label': `Save or change ${r.name}`,
            title: 'Save or change',
            onclick: (e) =>
              menu(e.currentTarget, [
                { label: 'Save as STL, lying flat', icon: 'save', do: () => this.saveOne(r) },
                !r.board && {
                  label: 'Save outline as DXF',
                  icon: 'drawing',
                  do: () => {
                    const d = partDxf(r.p);
                    if (!d) return toast('This part has no flat side big enough for an outline.', { bad: true });
                    save(safe(r.name) + '.dxf', d, 'application/dxf', 'Outline saved.');
                  },
                },
                !r.board && !pcb && '-',
                !r.board &&
                  !pcb && {
                    label: r.buy ? 'I make this one' : 'I buy this one',
                    icon: 'refresh',
                    do: () => {
                      r.buy = !r.buy;
                      this.draw();
                    },
                  },
              ]),
          },
          icon('save', 18),
        ),
      ),
    );
    for (const p of r.parts) (this.rows.get(p) || this.rows.set(p, []).get(p)).push([el, r.parts]);
    return el;
  }
  thumbs(box) {
    const a = this.app,
      rows = a.build.rows(),
      io = new IntersectionObserver(
        (es) => {
          for (const e of es)
            if (e.isIntersecting) {
              io.unobserve(e.target);
              const r = rows[+e.target.dataset.n - 1];
              if (r) e.target.replaceWith(a.thumb(r.p));
            }
        },
        { root: box, rootMargin: '120px' },
      );
    box.querySelectorAll('.ph').forEach((x) => io.observe(x));
    new MutationObserver(() => box.querySelectorAll('.ph').forEach((x) => io.observe(x))).observe(box, {
      childList: true,
    });
  }
  saveOne(r) {
    save(
      `${safe(r.name)}${r.qty > 1 ? ` x${r.qty}` : ''}.stl`,
      stl([flat(r.p)]),
      'model/stl',
      r.qty > 1 ? `Saved one STL. You need ${r.qty} of them.` : 'STL saved.',
    );
  }
  saveAll(rows) {
    if (rows.length === 1) {
      this.saveOne(rows[0]);
      return;
    }
    const o = {},
      used = new Set();
    for (const r of rows) {
      let n = `${safe(r.name)}${r.qty > 1 ? ` x${r.qty}` : ''}`;
      while (used.has(n)) n += ' b';
      used.add(n);
      o[`${n}.stl`] = stl([flat(r.p)]);
    }
    o['parts list.csv'] = new TextEncoder().encode(csv(this.app.build.rows(), false));
    save(
      `${safe(this.app.cur.title)} parts.zip`,
      zip(o),
      'application/zip',
      `Saved ${plural(rows.length, 'STL file')} and a parts list in one zip. Each part lies flat.`,
    );
  }
  saveCsv() {
    const pcb = this.app.model.docs.some((d) => d.board);
    save(
      `${safe(this.app.cur.title)} parts list.csv`,
      csv(this.app.build.rows(), pcb),
      'text/csv',
      'Parts list saved.',
    );
  }
  savePlates(rows, bed) {
    const { plates: P, big } = plates(
      rows.flatMap((r) => r.parts.filter((p) => !p.hidden)),
      bed,
    );
    if (!P.length) {
      toast(`None of these parts fit the ${bed.name}.`, { bad: true });
      return;
    }
    const t = safe(this.app.cur.title),
      said = `Packed ${plural(
        P.reduce((s, p) => s + p.length, 0),
        'part',
      )} onto ${plural(P.length, 'plate')} for the ${bed.name}.${big.length ? ` ${plural(big.length, 'part')} did not fit.` : ''}`;
    if (P.length === 1) save(`${t} plate.3mf`, threeMf(P[0], t), 'model/3mf', said);
    else {
      const o = {};
      P.forEach((p, i) => {
        o[`${t} plate ${i + 1}.3mf`] = threeMf(p, `${t} plate ${i + 1}`);
      });
      save(`${t} plates.zip`, zip(o), 'application/zip', said);
    }
  }
  steps() {
    const a = this.app,
      S = a.build.S || [],
      box = h('div.list');
    put(this.el, [box]);
    S.forEach((s, i) => {
      const p = s.parts[0],
        nm = p.info ? p.info.value || p.info.fp : common(s.parts.map((q) => q.name));
      const el = h(
        'button.pr' + (i === a.build.step ? '.sel' : i > a.build.step ? '.off' : ''),
        { type: 'button', onclick: () => a.build.goStep(i) },
        h('span', { style: { width: '26px', textAlign: 'right', color: 'var(--dim)', flex: 'none' } }, String(i + 1)),
        h('i.sw', { style: { background: swatch(p) } }),
        h('span.nm', null, nm),
        s.parts.length > 1 ? h('span.q', null, `×${s.parts.length}`) : null,
      );
      put(box, [el]);
      if (i === a.build.step) queueMicrotask(() => el.scrollIntoView({ block: 'nearest' }));
    });
  }

  // ---- layers ----
  layers() {
    const a = this.app,
      L = a.layers,
      B = L.B;
    if (!B) return;
    const nm = (id) => {
        const s = id[0] === 'F' ? 'Top' : id[0] === 'B' ? 'Bottom' : '';
        return /Cu$/.test(id)
          ? s
            ? `${s} copper`
            : `Inner copper ${id.match(/\d+/)}`
          : `${s} ${{ SilkS: 'silkscreen', Mask: 'mask openings', Paste: 'paste' }[id.split('.')[1]] || id}`;
      },
      box = h('div.list');
    put(this.el, [box]);
    put(
      box,
      B.layers.map((l) =>
        h(
          'button.lay' + (L.off.has(l.id) ? '.off' : ''),
          {
            type: 'button',
            'aria-pressed': String(!L.off.has(l.id)),
            onclick: () => {
              L.toggle(l.id);
              this.draw();
            },
          },
          h('i.sw', { style: { background: LAYER_INK(l.id), opacity: L.off.has(l.id) ? 0.25 : 1 } }),
          h('span', null, nm(l.id)),
          icon(L.off.has(l.id) ? 'eyeoff' : 'eye', 18),
        ),
      ),
    );
    const nets = B.nets.map((n, i) => [n, i]).filter((n) => n[0] && !loose(n[0]));
    if (nets.length > 1) {
      const nb = h('div'),
        key = new Map(nets.map((n) => [n, pretty(n[0])]));
      nets.sort(
        (x, y) =>
          (/^Net-\(/.test(x[0]) ? 1 : 0) - (/^Net-\(/.test(y[0]) ? 1 : 0) ||
          key.get(x).localeCompare(key.get(y), 'en', { numeric: true }),
      );
      const fill = (reveal) => {
        clear(nb);
        const q = this.q.trim().toLowerCase(),
          l = nets.filter((n) => pretty(n[0]).toLowerCase().includes(q));
        put(
          nb,
          l.slice(0, 400).map(([n, i]) =>
            h(
              'button.pr' + (L.net === i ? '.sel' : ''),
              {
                type: 'button',
                onclick: () => {
                  L.pinned = L.pinned === i ? 0 : i;
                  L.setNet(L.pinned);
                  fill();
                  a.say(L.net ? `Net ${pretty(n)}` : '');
                },
              },
              h('span.nm', null, pretty(n)),
            ),
          ),
        );
        if (reveal) nb.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
        if (!l.length) put(nb, [h('p.empty', null, 'No net has that name.')]);
      };
      put(box, [h('div.gh', null, h('span', null, 'Nets'), h('span', null, String(nets.length)))]);
      const fd = this.finder('Find a net', () => fill());
      fd.style.margin = '2px 4px 8px';
      put(box, [fd, nb]);
      fill();
      this.netFill = () => fill(true);
    }
  }
}
// a menu that opens where the pointer is
export const spot = (e) => ({
  getBoundingClientRect: () => ({
    left: e.clientX,
    right: e.clientX,
    top: e.clientY,
    bottom: e.clientY,
    width: 0,
  }),
});
export const diskMenu = (abs, f) => [
  { label: `Show in ${FILES}`, icon: 'folder', do: () => desk.reveal(abs) },
  f && { label: 'Open in its own program', icon: 'share', do: () => start(abs) },
  { label: 'Copy the path', icon: 'copy', do: () => navigator.clipboard.writeText(abs) },
];
const clean2 = (t) => t.replace(/[~_^]\{([^}]*)\}/g, '$1');
// KiCad gives a pin that goes nowhere a net of its own
export const loose = (n) => /^unconnected-\(/.test(n);
export const pretty = (n) =>
  n
    .replace(/\{slash\}/g, '/')
    .replace(/~\{([^}]*)\}/g, 'not $1')
    .replace(/^\//, '')
    .replace(/^(?:Net|unconnected)-\((.*)\)$/, '$1');
export const fitsBed = (L, b) => L.h <= b.h && ((L.w <= b.w && L.d <= b.d) || (L.d <= b.w && L.w <= b.d));
export const weight = (g) => (g < 1000 ? `${g < 10 ? g.toFixed(1) : Math.round(g)} g` : `${(g / 1000).toFixed(2)} kg`);
