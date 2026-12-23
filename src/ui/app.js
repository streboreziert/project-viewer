// The app itself: tabs, modes, tools, menus and everything that ties them together
import * as THREE from 'three';
import { Viewport, INK } from './view.js';
import { Model, Part } from './model.js';
import { Section } from './section.js';
import { Measure } from './measure.js';
import { TryIt, Build, Layers, common, LAID } from './modes.js';
import { Side, pretty, loose, spot, diskMenu } from './panels.js';
import { engine, unb64 } from './engine.js';
import { store } from './store.js';
import {
  fromDrop,
  fromList,
  fromFolder,
  fromDesk,
  openZip,
  groups,
  rank,
  Ref,
  SOLID,
  LOCKED,
  advice,
  extOf,
} from './files.js';
import { desk, Desk, fromDisk } from './desk.js';
import {
  h,
  icon,
  put,
  clear,
  menu,
  pop,
  closePop,
  popOpen,
  toast,
  units,
  mm,
  uname,
  dims,
  plural,
  bytes,
} from './dom.js';
import { stl, inPlace, glb, save, safe, standalone, embedded } from './share.js';
import { meshesFrom } from './scenes.js';
import { Preview } from './preview.js';
import { SheetView, readSheet, pageOf } from './sheet.js';
const { Vector3, Matrix4, Box3 } = THREE;
let uid = 0;

class App {
  constructor(root) {
    this.tabs = [];
    this.cur = null;
    this.mode = 'view';
    this.tool = 'select';
    this.said = '';
    units.inch = store.load('inch', false);
    this.once = new Set();
    this.sideOpen = false;
    this.shell(root);
    try {
      this.vp = new Viewport(this.stage);
    } catch (e) {
      console.error(e);
      this.nav.style.visibility = 'hidden';
      this.top.replaceChildren();
      clear(this.stage).append(
        h(
          'div.start',
          null,
          h(
            'div',
            null,
            h('h1', null, desk ? 'No 3D graphics' : '3D graphics are turned off'),
            h(
              'p',
              null,
              desk
                ? 'The app could not reach the graphics of this computer. Quit it and open it again.'
                : 'Turn on hardware acceleration in your browser settings, then open this page again.',
            ),
          ),
        ),
      );
      return;
    }
    this.vp.onresize = () => {
      this.shift(true);
      if (!this.cur && this.padG) this.padView();
    };
    this.section = new Section(this);
    this.measure = new Measure(this);
    this.tryit = new TryIt(this);
    this.build = new Build(this);
    this.layers = new Layers(this);
    this.preview = new Preview(this);
    this.vp.hooks.push((cam) => {
      this.cur?.model?.lod(cam);
      this.cube(cam);
    });
    this.pad();
    this.input();
    this.keys();
    this.drops();
    this.vp.setTheme(store.load('theme', 'dark'));
    this.ui = { sync: () => this.sync() };
    this.boot().then(() => {
      if (desk) this.desk = new Desk(this);
    });
    setInterval(() => this.watch(), 1600);
  }
  get model() {
    return this.cur?.model || null;
  }

  // ================= shell =================
  shell(root) {
    clear(root);
    this.tablist = h('div.tablist', { role: 'tablist', 'aria-label': 'Open projects' });
    const ib = (l, i, f) => h('button.ib', { type: 'button', 'aria-label': l, title: l, onclick: f }, icon(i));
    this.top = h(
      'header.top',
      null,
      desk && desk.platform !== 'darwin' ? ib('Menu', 'menu', () => desk.menu()) : null,
      this.tablist,
      ib('Open another project', 'plus', () => this.go(null)),
      h('span.sp'),
      (this.unitB = h('button.tb', {
        type: 'button',
        title: 'Switch between millimetres and inches',
        onclick: () => this.swapUnits(),
      })),
      (this.helpB = ib('Shortcuts and formats', 'help', () => this.help(this.helpB))),
      ib('Full screen', 'full', () =>
        desk
          ? desk.full()
          : document.fullscreenElement
            ? document.exitFullscreen()
            : document.documentElement.requestFullscreen?.(),
      ),
      (this.sideB = ib('Side panel', 'panel', () => this.side(!this.sideOpen))),
    );
    const pill = (k, n, i) =>
      h(
        'button.pill',
        {
          type: 'button',
          data: { k },
          onclick: () => {
            this.unpeek();
            this.setMode(k);
          },
          onpointerenter: (e) => e.pointerType === 'mouse' && this.peek(e.currentTarget, k),
          onpointerleave: () => {
            clearTimeout(this.pt);
            this.pt = setTimeout(() => this.unpeek(), 110);
          },
        },
        icon(i, 19),
        h('span.t', null, n),
      );
    this.pills = [
      pill('view', 'View', 'cube'),
      pill('try', 'Try it', 'hand'),
      pill('build', 'Build it', 'wrench'),
      pill('layers', 'Layers', 'stack'),
      pill('sch', 'Schematic', 'sch'),
    ];
    this.verB = h('button.chip', {
      type: 'button',
      title: 'Versions seen since you opened this',
      onclick: (e) => this.verMenu(e.currentTarget),
    });
    this.noteB = h(
      'button.pill',
      { type: 'button', onclick: (e) => this.noteList(e.currentTarget) },
      icon('note', 19),
      h('span', null, 'Notes'),
    );
    this.shareB = h(
      'button.pill',
      { type: 'button', onclick: (e) => this.shareCard(e.currentTarget) },
      icon('share', 19),
      h('span', null, 'Share'),
    );
    this.nav = h(
      'nav.modes',
      { 'aria-label': 'Modes' },
      this.pills,
      h('span.sp'),
      this.verB,
      (this.vr = h('i.vr')),
      this.noteB,
      this.shareB,
    );
    this.stage = h('main.stage.blank');
    root.append(this.top, this.nav, this.stage, h('div#toasts'));
    document.getElementById('toasts') || root.append(h('div', { id: 'toasts' }));
    const T = (l, i, f, o = {}) =>
      h(
        'button.tool' + (o.cls || ''),
        { type: 'button', 'aria-label': l, title: o.t || l, onclick: f },
        icon(i),
        o.text ? h('span', null, o.text) : null,
      );
    this.bExp = T('Pull apart', 'explode', () => this.explode(), { t: 'Pull apart (E)', cls: '.hot' });
    this.bCut = T('Cut through', 'section', () => this.cut(), { t: 'Cut through (X)', cls: '.hot' });
    this.bParts = h(
      'button.tool',
      {
        type: 'button',
        onclick: () => {
          if (this.sideOpen && this.panel.tab === 'parts') this.side(false);
          else {
            this.panel.tab = 'parts';
            this.side(true);
          }
        },
      },
      'Parts',
    );
    this.barTR = h(
      'div.bar.tr',
      { role: 'toolbar', 'aria-label': 'View' },
      h('button.tool', { type: 'button', title: 'Fit everything in view (F)', onclick: () => this.reset() }, 'Reset'),
      T('More ways to reset', 'down', (e) =>
        menu(
          e.currentTarget,
          [
            { label: 'Fit in view', icon: 'full', key: 'F', do: () => this.reset() },
            { label: 'Show every part', icon: 'eye', key: '⇧H', do: () => this.showAll() },
            { label: 'Put everything back', icon: 'back', do: () => this.resetAll() },
          ],
          { align: 'left' },
        ),
      ),
      T('Views', 'cube', (e) => this.viewCard(e.currentTarget)),
      this.bExp,
      this.bCut,
      T('Look', 'shade', (e) => this.styleCard(e.currentTarget)),
      h('i.vr'),
      this.bParts,
    );
    const tool = (k, l, i, t) => {
      const b = T(l, i, () => this.setTool(k), { t, cls: '.pickable' });
      b.dataset.k = k;
      return b;
    };
    this.tools = [
      tool('select', 'Select', 'pointer', 'Select (V)'),
      tool('measure', 'Measure', 'ruler', 'Measure (M)'),
      tool('box', 'Select an area', 'box', 'Select an area (B)'),
      tool('note', 'Add a note', 'note', 'Add a note (N)'),
    ];
    this.ctx = h('div.ctxs');
    this.barBC = h('div.bar.bc', { role: 'toolbar', 'aria-label': 'Tools' }, this.tools, this.ctx);
    this.trays = h('div.trays');
    this.dro = h('div.dro', { 'aria-live': 'off' });
    this.panel = new Side(this);
    this.cubeEl = this.makeCube();
    this.selEl = h('div.selbar', { hidden: true });
    this.startEl = h('div.start');
    this.veil = h('div.veil');
    this.stage.append(
      this.barTR,
      this.trays,
      this.barBC,
      this.dro,
      h('div.cubebox', null, this.cubeEl),
      this.selEl,
      this.panel.el,
      this.startEl,
      this.veil,
    );
  }
  sync() {
    const P = this.cur,
      M = this.model,
      on = !!M && (M.parts.length > 0 || M.sprites.length > 0);
    this.stage.classList.toggle('blank', !P);
    this.stage.parentNode.classList.toggle('blank', !P);
    if (this.vp) this.vp.gridMat.uniforms.uHole.value = P ? 0 : 100;
    this.unitB.textContent = uname();
    clear(this.tablist);
    for (const t of this.tabs)
      this.tablist.append(
        h(
          'div.tab',
          {
            role: 'tab',
            tabindex: 0,
            'aria-selected': String(t === P),
            title: t.title,
            onclick: () => t !== P && this.go(t),
            onkeydown: (e) => {
              if (e.key === 'Enter') this.go(t);
            },
            onauxclick: (e) => e.button === 1 && this.close(t),
            oncontextmenu: (e) => {
              e.preventDefault();
              menu(spot(e), [
                ...(t.root ? [...diskMenu(t.root), '-'] : []),
                { label: 'Close', icon: 'close', do: () => this.close(t) },
                this.tabs.length > 1 && {
                  label: 'Close the others',
                  do: () => this.tabs.filter((q) => q !== t).forEach((q) => this.close(q)),
                },
              ]);
            },
          },
          icon(t.icon || 'cube', 18),
          h('span', null, t.title),
          h('span.dots', { 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
          h(
            'button.x',
            {
              type: 'button',
              'aria-label': `Close ${t.title}`,
              onclick: (e) => {
                e.stopPropagation();
                this.close(t);
              },
            },
            icon('close', 15),
          ),
        ),
      );
    document.title = P ? P.title : 'Project Viewer';
    this.loadShow();
    this.pillMarks();
    const pcb = !!M?.docs.some((d) => d.board),
      solid = !!M?.parts.length;
    this.nav.style.visibility = P ? '' : 'hidden';
    for (const b of this.pills) {
      const k = b.dataset.k;
      b.hidden = (k === 'layers' && !pcb) || (k === 'sch' && !this.schOf());
      b.disabled =
        k === 'sch' ? false : k === 'view' ? !M && !!this.schOf() : k === 'try' ? !solid && !M?.pathObj : !solid;
    }
    this.verB.hidden = this.vr.hidden = !P?.versions.length;
    if (P?.versions.length) {
      this.verB.textContent = `v${P.versions[P.vi].n}`;
      this.verB.classList.toggle('new', P.vi < P.versions.length - 1);
    }
    const nn = P?.notes.length || 0;
    this.noteB.lastChild.textContent = nn ? `Notes ${nn}` : 'Notes';
    this.shareB.disabled = !on && !this.preview?.sch;
    this.noteB.disabled = !on;
    for (const e of [this.barTR, this.barBC, this.cubeEl.parentNode, this.dro])
      ((e.hidden = !on), (e.style.display = on ? '' : 'none'));
    for (const b of this.tools) b.setAttribute('aria-pressed', String(this.tool === b.dataset.k));
    this.bParts.setAttribute('aria-pressed', String(this.sideOpen));
    this.bExp.setAttribute('aria-pressed', String(!!P?.exOn));
    this.bCut.setAttribute('aria-pressed', String(!!this.section?.on));
    this.bExp.disabled = this.mode === 'build' || this.mode === 'layers' || !M || M.parts.length < 2;
    this.bCut.disabled = !solid || this.mode === 'layers';
    this.sideB.hidden = !P;
    this.sideB.setAttribute('aria-pressed', String(this.sideOpen));
    this.stage.toggleAttribute('data-side', !!P && this.sideOpen);
    this.context();
    this.trayDraw();
    this.selDraw();
    if (P && this.sideOpen) this.panel.draw();
    this.startEl.style.display = P ? 'none' : '';
    if (!P) this.startDraw();
    this.shift();
    this.droDraw();
    this.vp?.invalidate();
    this.desk?.tell();
  }
  // ---- small steps shared by the keys, the buttons and the menu bar ----
  get inches() {
    return units.inch;
  }
  swapUnits() {
    units.inch = !units.inch;
    store.set('inch', units.inch);
    this.sync();
    this.section.on && this.section.sync();
  }
  parallel() {
    this.vp.rig.ortho = !this.vp.rig.ortho;
    this.vp.rig.apply();
    this.vp.invalidate();
    this.desk?.tell();
  }
  lookFrom(i) {
    const v = ['iso', 'front', 'top', 'right', 'back', 'bottom', 'left'][i];
    if (v && this.model) this.vp.goView(v, this.model.bounds());
  }
  step(d) {
    // the start page counts as standing after the last tab
    const n = this.tabs.length,
      i = this.cur ? this.tabs.indexOf(this.cur) : d > 0 ? -1 : n;
    if (n) this.go(this.tabs[(i + d + n) % n]);
  }
  findInSheet() {
    this.preview.inp?.select();
    this.preview.inp?.focus();
  }
  findPart() {
    if (!this.cur) return;
    if (!this.sideOpen) this.side(true);
    this.panel.el.querySelector('input[type=search]')?.focus();
  }
  // the schematic that belongs to the open board, or the first one in the project
  schOf() {
    const P = this.cur;
    if (!P) return null;
    const L = P.files.filter((f) => f.kind === 'sch');
    if (!L.length) return null;
    const b = P.shown[0]?.replace(/\.kicad_pcb$/i, ''),
      d = b?.includes('/') ? b.slice(0, b.lastIndexOf('/') + 1) : '',
      pro = new Set(P.files.filter((f) => f.ext === 'kicad_pro').map((f) => f.path.replace(/\.kicad_pro$/i, '')));
    return (
      L.find((f) => f.path.replace(/\.kicad_sch$/i, '') === b) ||
      L.find((f) => pro.has(f.path.replace(/\.kicad_sch$/i, '')) && f.path.startsWith(d)) ||
      (P.topSheet?.path.startsWith(d) ? P.topSheet : null) ||
      L.filter((f) => f.path.startsWith(d)).sort((x, y) => x.path.length - y.path.length)[0] ||
      (b && /kicad_pcb$/i.test(P.shown[0]) ? null : L[0])
    );
  }
  // without a KiCad project file, the first sheet is the one that lists the pages
  async findTop(P) {
    const L = P.files.filter((f) => f.kind === 'sch');
    if (L.length < 2 || P.files.some((f) => f.ext === 'kicad_pro')) return;
    let best = null,
      n = -1;
    for (const f of L.slice(0, 80)) {
      try {
        const t = await (await f.file()).text();
        if (!/\(sheet_instances\b/.test(t)) continue;
        const k = (t.match(/^\s*\(sheet\s*$|\(sheet \(at/gm) || []).length;
        if (k > n) {
          n = k;
          best = f;
        }
      } catch {
        /* a sheet that is gone is not the first one */
      }
    }
    P.topSheet = best;
  }
  // from the board into the schematic, whichever sheet the part or the net is on
  netAsk(i) {
    const B = this.layers.B || this.model.docs.find((d) => d.board).board,
      pads = new Set();
    for (const r in B.pins || {}) for (const q in B.pins[r]) if (B.pins[r][q] === i) pads.add(`${r}|${q}`);
    return { pads, name: pretty(B.nets[i] || '') };
  }
  async probe(q, soft) {
    const P = this.cur,
      top = this.schOf();
    if (!top) return;
    const L = [{ f: top, trail: [] }];
    for (let i = 0; i < L.length && i < 200; i++) {
      const at = L[i];
      let d;
      try {
        d = await readSheet(at.f, P.id);
      } catch {
        continue;
      }
      if (this.cur !== P) return;
      const here = at.path || `/${d.uuid}`,
        v = pageOf(d, at.path);
      if (
        q.ref
          ? v.syms.some((s) => s.ref === q.ref)
          : v.pins.some((p) => q.pads.has(`${p[4]}|${p[2]}`)) || v.tags.some((t) => t[0] === q.name)
      ) {
        this.panel.tab = 'parts';
        await this.preview.open(at.f, { ...at, pick: q });
        return;
      }
      for (const s of d.sheets) {
        const f = this.preview.below(s.file, at.f);
        if (f && at.trail.length < 9)
          L.push({
            f,
            path: `${here}/${s.uuid}`,
            as: s.name,
            trail: [...at.trail, { f: at.f, path: at.path, as: at.as }],
          });
      }
    }
    if (soft) await this.preview.open(top);
    toast(`${q.ref || q.name || 'That net'} is not in this schematic.`);
  }
  pillMarks() {
    const on = this.preview?.sch;
    if (this.shareB && this.cur) this.shareB.disabled = !this.model && !on;
    for (const b of this.pills || [])
      b.setAttribute('aria-pressed', String(b.dataset.k === 'sch' ? !!on : !on && this.mode === b.dataset.k));
    this.desk?.tell();
  }
  shift(now) {
    if (!this.vp) return;
    const w = this.stage.clientWidth || 1,
      sw =
        this.sideOpen && this.cur
          ? parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--side'))
          : 0,
      to = sw / 2 / w,
      r = this.vp.rig,
      from = r.shiftX;
    r.room = 1 - 2 * to;
    if (Math.abs(to - from) < 1e-4) return;
    if (now) {
      r.shiftX = to;
      r.apply();
      return;
    }
    this.stopShift?.();
    this.stopShift = this.vp.tween(220, (e) => {
      r.shiftX = from + (to - from) * e;
      r.apply();
    });
  }
  side(v) {
    this.sideOpen = v;
    store.set('side', v);
    this.sync();
  }

  // ---- a small live picture of a mode while you point at its button ----
  peek(b, k) {
    clearTimeout(this.pt);
    if (!this.model || b.disabled || k === this.mode || this.loadEl) {
      this.unpeek();
      return;
    }
    const say = {
      view: 'Look around, measure and cut',
      try: this.model.parts.length ? 'Slide and turn the parts' : 'Play the toolpath',
      build: this.model.docs.some((d) => d.board) ? 'Get the parts list to order' : 'Get the files to make it',
      layers: 'See the copper layer by layer',
      sch: 'Follow the wires, find a part',
    }[k];
    if (k === 'sch' && this.preview.sch) {
      this.unpeek();
      return;
    }
    if (k === 'sch') {
      const f = this.schOf(),
        me = (this.pkFor = {});
      if (f && !f._pic) {
        this.pt = setTimeout(async () => {
          try {
            f._pic = SheetView.picture(await readSheet(f, this.cur?.id), 230, 154);
            if (this.pkFor === me && b.matches(':hover')) this.peek(b, k);
          } catch (e) {
            console.warn(e);
          }
        }, 200);
        return;
      }
    }
    const go = () => {
      if (!this.model || k === this.mode || b.disabled) return;
      let pic = null;
      try {
        pic = k === 'sch' ? this.schOf()?._pic : this.modePic(k);
      } catch (e) {
        console.warn(e);
      }
      this.unpeek();
      const el = h('div.peek', { role: 'tooltip' }, h('i'), pic, h('p', null, say));
      document.getElementById('app').append(el);
      const r = b.getBoundingClientRect(),
        x = Math.max(8, Math.min(innerWidth - 248, r.left + r.width / 2 - 120));
      el.style.left = x + 'px';
      el.style.top = r.bottom + 11 + 'px';
      el.firstChild.style.left = r.left + r.width / 2 - x - 6 + 'px';
      this.pkEl = el;
    };
    if (this.pkEl) go();
    else this.pt = setTimeout(go, 330);
  }
  unpeek() {
    clearTimeout(this.pt);
    this.pkEl?.remove();
    this.pkEl = null;
  }
  modePic(k) {
    const M = this.model,
      vp = this.vp,
      at = (M.pics = M.pics || {}),
      key = [M.version, M.style, vp.theme, M.parts.filter((p) => p.hidden).length, M.parts.length].join();
    if (at[k]?.key === key) return at[k].c;
    if (!/view|try/.test(this.mode) || this.section.on || M.parts.length > 1500) return at[k]?.c || null;
    const pcb = M.docs.some((d) => d.board),
      iso = pcb ? [-1.12, 0.86] : [-0.92, 1.06],
      ex = M.exT,
      was = M.parts.map((p) => [p, p.lay, p.future, p.over, p.tryM, p.hov, p.sel]),
      W = 230,
      H = 154,
      bg = '#313537';
    let c = null;
    for (const p of M.parts) {
      p.tryM = null;
      if (p.hov || p.sel) {
        p.hov = p.sel = false;
        p.look();
      }
    }
    M.exT = 0;
    M.layT = 0;
    const art = this.tryit.g.visible,
      pins = (this.pinL || []).length;
    void pins;
    this.tryit.g.visible = false;
    const o = M.pathObj;
    try {
      if (k === 'view') {
        M.apply();
        c = vp.snap(W, H, M.box, ...iso, bg, 1.16);
      }
      if (k === 'try') {
        if (!M.parts.length && o) {
          const n = o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count,
            d = { ...o.geometry.drawRange };
          o.geometry.setDrawRange(0, Math.round(n * 0.29) * 2);
          M.apply();
          c = vp.snap(W, H, M.box, ...iso, bg, 1.16);
          o.geometry.setDrawRange(d.start, d.count);
        } else {
          const L = M.parts.filter((p) => p.shown && !p.d.board && p.geo);
          M.apply();
          const B = M.box,
            side = (b, d) =>
              Math.max(b.min.x * d.x, b.max.x * d.x) +
              Math.max(b.min.y * d.y, b.max.y * d.y) +
              Math.max(b.min.z * d.z, b.max.z * d.z);
          let best = null; // the part that comes off most freely
          for (const p of L.length > 400
            ? L.slice()
                .sort((a, b) => b.size - a.size)
                .slice(0, 400)
            : L) {
            if (L.length > 1 && (p.size < M.diag * 0.07 || p.size > M.diag * 0.97)) continue;
            const d0 = this.tryit.axisOf(p).dir;
            for (const sg of [1, -1]) {
              const d = d0.clone().multiplyScalar(sg);
              if (d.z < -0.4) continue;
              const s = Math.min(0.6, p.size / M.diag) - ((side(B, d) - side(p.wbox, d)) / M.diag) * 3;
              if (!best || s > best.s) best = { s, p, d };
            }
          }
          if (best) {
            const { p, d } = best,
              z = p.wbox.getSize(new Vector3()),
              run = Math.abs(d.x) * z.x + Math.abs(d.y) * z.y + Math.abs(d.z) * z.z;
            if (L.length > 1)
              p.tryM = new Matrix4().makeTranslation(
                ...d.multiplyScalar(Math.max(run * 0.85, M.diag * 0.17)).toArray(),
              );
            M.apply();
            this.tryit.g.visible = true;
            this.tryit.show(p);
            c = vp.snap(W, H, M.bounds(), ...iso, bg, 1.2);
            this.tryit.wipe();
            p.tryM = null;
          }
        }
      }
      if (k === 'build') {
        const L = this.build.layout();
        if (L) {
          const { box } = this.build.spots(L);
          this.build.bench(L);
          this.build.slab.material.opacity = 1;
          M.layT = 1;
          M.apply();
          c = vp.snap(W, H, box, ...LAID, bg, 1.14);
          this.build.unbench();
        }
      }
      if (k === 'layers') {
        M.apply();
        this.layers.enter(true);
        c = vp.snap(W, H, this.layers.box, -1.12, 1.02, bg, 1.14);
        this.layers.leave();
      }
    } finally {
      this.build.unbench();
      M.layT = 0;
      M.exT = ex;
      for (const [p, lay, fu, ov, tr, hov, sel] of was) {
        Object.assign(p, { lay, future: fu, over: ov, tryM: tr, hov, sel });
        p.look();
      }
      M.apply();
      this.tryit.g.visible = art;
      vp.invalidate();
    }
    if (c) at[k] = { key, c };
    return c;
  }

  // ---- bottom bar, second half depends on the mode ----
  context() {
    const c = clear(this.ctx),
      M = this.model;
    if (!M) return;
    const vr = () => h('i.vr'),
      T = (l, i, f, o = {}) =>
        h(
          'button.tool' + (o.cls || ''),
          {
            type: 'button',
            disabled: o.off,
            'aria-pressed': o.on == null ? undefined : String(o.on),
            'aria-label': l,
            title: o.t || l,
            onclick: f,
          },
          i && icon(i),
          o.text === false ? null : h('span', null, l),
        );
    if (this.mode === 'view' && this.measure?.done.length)
      put(c, [
        vr(),
        T('Clear measurements', 'close', () => {
          this.measure.clear();
          this.sync();
        }),
      ]);
    if (this.mode === 'try') {
      if (M.pathObj && !M.parts.length) put(c, [vr(), this.pathBar()]);
      else
        put(c, [
          vr(),
          T('Put back', 'back', () => this.tryit.back(), { off: !this.tryit.any() }),
          T('Turntable', 'spin', () => this.turn(), { on: !!this.spinning }),
        ]);
    }
    if (this.mode === 'build') {
      const B = this.build,
        S = B.S || [];
      put(c, [
        vr(),
        h(
          'div.seg',
          null,
          h(
            'button',
            { type: 'button', 'aria-pressed': String(B.way === 'layout'), onclick: () => B.enter('layout') },
            'Laid out',
          ),
          h(
            'button',
            { type: 'button', 'aria-pressed': String(B.way === 'steps'), onclick: () => B.enter('steps') },
            'Step by step',
          ),
        ),
      ]);
      if (B.way === 'steps' && S.length) {
        const s = S[B.step],
          p = s?.parts[0],
          n = p ? (p.info ? p.info.value || p.info.fp : common(s.parts.map((q) => q.name))) : '';
        put(c, [
          vr(),
          T('Step back', 'left', () => B.goStep(B.step - 1, false), { off: B.step === 0, text: false }),
          T(B.timer ? 'Pause' : 'Play the steps', B.timer ? 'pause' : 'play', () => B.play(), { text: false }),
          T('Next step', 'right', () => B.goStep(B.step + 1), { off: B.step >= S.length - 1, text: false }),
          h(
            'span.stepname',
            { title: n },
            h('small', null, `${B.step + 1} of ${S.length}`),
            s?.parts.length > 1 ? `${n} ×${s.parts.length}` : n,
          ),
        ]);
      }
    }
    if (this.mode === 'layers') {
      const L = this.layers,
        r = this.range(L.gap, (v) => L.place(v), 'Spread the layers');
      put(c, [
        vr(),
        h('span.tool.faint', { style: { pointerEvents: 'none' } }, 'Spread'),
        h('span.rng', null, r),
        T(
          'Show parts',
          null,
          () => {
            L.showParts(!L.parts);
            this.context();
          },
          { on: L.parts, t: 'Show the parts on top of the board' },
        ),
      ]);
    }
  }
  range(v, f, label, o = {}) {
    const r = h('input', {
      type: 'range',
      min: 0,
      max: 1,
      step: o.step || 0.001,
      value: v,
      'aria-label': label,
      oninput: (e) => {
        e.target.style.setProperty('--p', e.target.value * 100 + '%');
        f(+e.target.value);
      },
      onchange: () => o.done?.(),
    });
    r.style.setProperty('--p', v * 100 + '%');
    return r;
  }
  pathBar() {
    const o = this.model.pathObj,
      P = o.userData.path,
      n = P.cls.length,
      out = h('span.stepname'),
      set = (t) => {
        const k = Math.max(1, Math.round(n * t));
        o.geometry.setDrawRange(0, k * 2);
        const z = P.seg[6 * (k - 1) + 5];
        out.textContent = `${Math.round(t * 100)}%, Z ${mm(z)}`;
        this.vp.invalidate();
        this.pathT = t;
      };
    const r = this.range(this.pathT ?? 1, set, 'Follow the toolpath');
    set(this.pathT ?? 1);
    return [
      h(
        'button.tool',
        {
          type: 'button',
          'aria-label': 'Play the toolpath',
          title: 'Play the toolpath',
          onclick: () => {
            if (this.stopPath) {
              this.stopPath();
              this.stopPath = null;
              return;
            }
            let t = this.pathT >= 1 ? 0 : this.pathT || 0;
            this.stopPath = this.vp.animate((dt) => {
              t = Math.min(1, t + dt / 14);
              r.value = t;
              r.style.setProperty('--p', t * 100 + '%');
              set(t);
              if (t >= 1) {
                this.stopPath = null;
                return false;
              }
              return true;
            });
          },
        },
        icon('play'),
      ),
      h('span.rng', { style: { width: '210px' } }, r),
      out,
    ];
  }

  // ---- trays for the cut and the pull apart slider ----
  trayDraw() {
    const P = this.cur,
      M = this.model,
      t = clear(this.trays);
    if (!P || !M) return;
    const seg = (list, cur, f) =>
      h(
        'div.seg',
        null,
        list.map(([k, n, tt]) =>
          h('button', { type: 'button', title: tt, 'aria-pressed': String(cur === k), onclick: () => f(k) }, n),
        ),
      );
    if (P.exOn && this.mode !== 'build' && this.mode !== 'layers') {
      const out = h('output', null, Math.round((P.exT ?? 1) * 100) + '%');
      put(t, [
        h(
          'div.tray',
          null,
          h('h3', null, 'Pull apart', out),
          this.range(
            (P.exT ?? 1) / 1.5,
            (v) => {
              P.exT = v * 1.5;
              M.exT = P.exT;
              M.apply();
              out.textContent = Math.round(P.exT * 100) + '%';
              this.moved();
            },
            'How far apart',
          ),
          seg(
            [
              ['auto', 'Smart', 'Walls go sideways, the rest lifts off'],
              ['z', 'Up', 'Along Z'],
              ['x', 'X', 'Along X'],
              ['y', 'Y', 'Along Y'],
              ['out', 'Out', 'Away from the centre'],
            ],
            M.exMode,
            (k) => {
              M.exMode = k;
              M.explodeVectors();
              M.apply();
              this.moved();
              this.reset(400);
              this.trayDraw();
            },
          ),
        ),
      ]);
    }
    const S = this.section;
    if (S?.on && this.mode !== 'layers') {
      const val = () => `${mm(S.native())} ${uname()}`,
        out = h('output', null, val()),
        r = this.range(
          S.t,
          (v) => {
            S.t = v;
            S.sync(true);
            out.textContent = val();
          },
          'Where to cut',
          { done: () => S.sync() },
        );
      S.onchange = () => {
        out.textContent = val();
        r.value = S.t;
        r.style.setProperty('--p', S.t * 100 + '%');
      };
      put(t, [
        h(
          'div.tray',
          null,
          h('h3', null, 'Cut through', out),
          r,
          seg(
            [
              [0, 'X'],
              [1, 'Y'],
              [2, 'Z'],
              ['f', 'Face', 'Click a flat face to cut along it'],
            ],
            S.custom ? 'f' : S.axis,
            (k) => {
              if (k === 'f') {
                this.pickFace = true;
                this.say('Click a flat face');
                toast('Click a flat face. The cut will run along it.');
                return;
              }
              S.custom = null;
              S.axis = k;
              S.t = 0.5;
              S.sync();
              this.trayDraw();
            },
          ),
          h(
            'div.row',
            null,
            h(
              'button.small.wide',
              {
                type: 'button',
                onclick: () => {
                  S.flip = !S.flip;
                  S.sync();
                },
              },
              icon('flip', 17),
              'Other side',
            ),
            h(
              'button.small.wide',
              {
                type: 'button',
                title: 'Save the cut as a DXF drawing',
                onclick: () => {
                  save(`${safe(this.cur.title)} cut.dxf`, S.dxf(), 'application/dxf');
                },
              },
              icon('save', 17),
              'Outline',
            ),
          ),
        ),
      ]);
    }
  }
  explode() {
    const P = this.cur,
      M = this.model;
    if (!P || this.bExp.disabled) return;
    P.exOn = !P.exOn;
    if (P.exOn && !M.deep) M.explodeVectors(true);
    const a = M.exT,
      b = P.exOn ? (P.exT = P.exT > 0.02 ? P.exT : 1) : 0;
    this.sync();
    this.stopEx?.();
    this.stopEx = this.vp.tween(720, (e) => {
      M.exT = a + (b - a) * e;
      M.apply();
      this.moved();
    });
    this.vp.fit(this.atRest(), undefined, undefined, 720);
  }
  // the space the model will take once its parts have stopped moving
  atRest() {
    const P = this.cur,
      M = this.model;
    if (!P.exOn) return M.box;
    const { exT, layT } = M;
    M.exT = P.exT;
    M.layT = 0;
    for (const p of M.parts) p.pose();
    const box = M.bounds();
    M.exT = exT;
    M.layT = layT;
    for (const p of M.parts) p.pose();
    return box;
  }
  cut() {
    if (this.bCut.disabled) return;
    const S = this.section;
    if (!S.on) {
      S.custom = null;
      const s = this.model.bounds().getSize(new Vector3());
      S.t = 0.5;
      S.axis = this.mode === 'build' ? 2 : s.x > s.y * 1.15 ? 1 : s.y > s.x * 1.15 ? 0 : 1;
      const c = this.vp.rig.goal,
        f = [Math.cos(c.th), Math.sin(c.th)][S.axis] ?? 1;
      S.flip = f < 0;
    }
    S.toggle();
    this.sync();
  }
  moved() {
    if (this.section.on) this.section.sync(true);
    if (this.cur) this.pins();
  }

  // ================= projects =================
  async boot() {
    const p = await embedded().catch((e) => (console.error(e), null));
    if (p) {
      this.restore(p);
      return;
    }
    this.sideOpen = innerWidth >= 700 && store.load('side', true);
    this.sync();
    if (desk) {
      await this.findLib();
      return;
    }
    const hd = await store.get('handles', 'kicad');
    if (hd) this.lib = { handle: hd, ask: true };
  }
  // KiCad's own 3D models, which the desktop app finds by itself
  async findLib(again) {
    const abs = await desk.library();
    this.lib = abs ? { abs } : null;
    if (again && abs) this.useLib();
  }
  async fromDesk(pkg, add) {
    this.busy();
    if (pkg) await this.intake(fromDesk(pkg), add);
  }
  // the folder may have changed while another program was in front
  async refresh() {
    const P = this.cur;
    if (!desk || !P?.root || !P.folder || P.looking) return;
    P.looking = true;
    try {
      const pkg = await desk.again(P.root);
      if (pkg?.files.length) {
        const now = new Map(pkg.files.map((f) => [f.path, f])),
          mine = new Set(P.files.filter((f) => f.abs).map((f) => f.path)),
          fresh = pkg.files.filter((f) => !mine.has(f.path)),
          gone = P.files.filter((f) => f.abs && !now.has(f.path));
        if (fresh.length || gone.length) {
          P.files = P.files.filter((f) => !gone.includes(f)).concat(fromDesk({ ...pkg, files: fresh }).files);
          P.items = [...P.files, ...groups(P.files)];
          P.ranked = rank(P.items, P.title);
          if (P === this.cur) this.sync();
        }
      }
    } catch (e) {
      console.warn(e);
    }
    P.looking = false;
  }
  restore(o) {
    this.sideOpen = innerWidth >= 700 && store.load('side', true);
    const P = this.make(o.title, []);
    P.files = P.items = [
      { path: 'x', name: o.title, kind: 'step' },
      ...(o.sheets || []).map((s) => ({
        name: s.name,
        path: s.path,
        kind: 'sch',
        ext: 'kicad_sch',
        _sch: s.d,
        file: () => Promise.reject(new Error('GONE')),
      })),
    ];
    P.topSheet = P.files[1] || null;
    P.icon = o.icon;
    P.shared = true;
    P.notes = o.notes || [];
    P.source = o.source;
    this.cur = P;
    if (!o.docs.length) {
      P.files = P.items = P.files.slice(1);
      this.padG.visible = false;
      this.sync();
      this.preview.open(P.topSheet);
      return;
    }
    this.show(P, o.docs, { first: true, look: o });
  }
  async sheetsOf() {
    const P = this.cur,
      out = [],
      seen = new Set(),
      add = async (f) => {
        if (!f || seen.has(f) || out.length >= 60) return;
        seen.add(f);
        let d;
        try {
          d = await readSheet(f, P.id);
        } catch {
          return;
        }
        out.push({ name: f.name, path: f.path, d });
        for (const s of d.sheets) await add(this.preview.below(s.file, f));
      };
    await add(this.schOf());
    return out;
  }
  make(title, files) {
    const P = {
      id: ++uid,
      title,
      files,
      items: files,
      shown: [],
      docs: new Map(),
      versions: [],
      vi: 0,
      notes: [],
      exT: 1,
      exOn: false,
      model: null,
    };
    this.tabs.push(P);
    return P;
  }
  async intake(pkg, add) {
    if (!pkg) return;
    if (pkg.lib) await this.linkLib(pkg.lib);
    if (!pkg.files.length) {
      if (!pkg.lib) toast('There is nothing in that folder to open.', { bad: true });
      return;
    }
    if (!pkg.folder && pkg.files.length === 1) {
      const f = pkg.files[0];
      if (f.kind === 'locked') {
        toast(advice(f.ext), { bad: true });
        return;
      }
      if (f.kind === 'gerb') {
        toast('One Gerber layer is not a board on its own. Drop the whole set or its zip.', { bad: true });
        return;
      }
      if (f.kind === 'other') {
        toast(
          f.ext
            ? `${f.ext.toUpperCase()} files cannot be shown here. Press ? to see what opens.`
            : `${f.name} has no file type, so it cannot be opened.`,
          { bad: true },
        );
        return;
      }
      if (f.kind === 'zip') {
        this.busy(f.name, 'Unpacking');
        let fs;
        try {
          fs = await openZip(f);
        } catch {
          this.busy();
          toast('That zip could not be unpacked. It may be damaged or locked with a password.', { bad: true });
          return;
        }
        this.busy();
        if (!fs.length) {
          toast('That zip is empty.', { bad: true });
          return;
        }
        return this.intake(
          { name: f.name.replace(/\.zip$/i, ''), files: fs, folder: true, zip: true, root: f.abs },
          add,
        );
      }
      const same = this.tabs.find(
        (t) =>
          t.shown.length === 1 && t.items.find((i) => i.path === t.shown[0])?.name === f.name && t.files.length === 1,
      );
      if (same && !add) {
        same.files = same.items = [f];
        same.docs.delete(f.path);
        this.go(same);
        return this.open(f, { newer: true });
      }
    }
    const files = pkg.files,
      items = [...files, ...groups(files)];
    let P = add ? this.cur : null;
    if (P) {
      const have = new Set(P.files.map((f) => f.path));
      for (const f of files) while (have.has(f.path)) f.path = `more/${f.path}`;
      P.files = [...P.files, ...files];
      P.items = [...P.items, ...items];
      const solid = items.filter((f) => SOLID.has(f.kind));
      const loose = pkg.folder
        ? rank(items, pkg.name)
            .slice(0, 1)
            .map((r) => r.f)
        : solid.filter((f) => f.kind !== 'set').slice(0, 40);
      if (!loose.length) {
        this.sync();
        toast(`Added ${plural(files.length, 'file')} to the list.`);
        return;
      }
      for (const f of loose) await this.open(f, { add: true });
      return;
    }
    P = this.make(pkg.folder ? pkg.name : pkg.name.replace(/\.[^.]+$/, ''), files);
    P.items = items;
    P.folder = pkg.folder;
    P.root = pkg.root || null;
    P.ranked = rank(items, pkg.name);
    const best = P.ranked[0]?.f;
    if (
      best &&
      pkg.folder &&
      /^(kicad|pcbs?|hardware|hw|cad|3d|models?|files?|projects?|exports?|outputs?|out|fab|gerbers?|steps?|stls?|src|parts?|enclosure|case|mechanical|electronics|new folder|untitled folder|design|final|v?\d+)$/i.test(
        pkg.name.trim(),
      ) &&
      !best.members
    )
      P.title = best.name.replace(/\.[^.]+$/, '');
    await this.findTop(P);
    this.go(P);
    if (!best) {
      this.sideOpen = true;
      this.panel.tab = 'files';
      this.sync();
      const first =
          this.schOf() ||
          items.find((f) => f.kind === 'image') ||
          items.find((f) => f.kind === 'pdf') ||
          items.find((f) => /readme/i.test(f.name)) ||
          items.find((f) => f.kind === 'text'),
        lk = items.find((f) => f.kind === 'locked');
      if (lk) toast(advice(lk.ext), { ms: 8000 });
      else if (first?.kind !== 'sch')
        toast('There is no 3D file in here. Everything else is in the list on the right.', { ms: 6000 });
      if (first?.kind === 'sch') {
        P.icon = 'sch';
        this.sync();
      }
      if (first) await this.preview.open(first);
      if (first?.kind === 'sch' && first._sch)
        this.keep(P, first, SheetView.picture(first._sch, 142, 88, 'dark').toDataURL('image/jpeg', 0.86));
      return;
    }
    if (!pkg.folder && files.filter((f) => SOLID.has(f.kind)).length > 1) {
      const set = items.find((f) => f.kind === 'set' || f.kind === 'gerber');
      if (set && set.members.length === files.length) return this.open(set);
      let k = 0;
      for (const f of files.filter((q) => SOLID.has(q.kind)).slice(0, 40)) await this.open(f, { add: k++ > 0 });
      return;
    }
    if (P.ranked.filter((r) => r.f.kind !== 'set').length > 1) this.panel.tab = 'files';
    else this.panel.tab = 'parts';
    return this.open(best);
  }
  go(P) {
    if (P === this.cur) {
      if (!P) this.sync();
      return;
    }
    this.leaveMode();
    this.measure.clear();
    this.section.toggle(false);
    const old = this.cur;
    if (old) old.prev = this.preview.state();
    this.preview.close();
    closePop();
    if (old) {
      old.cam = { ...this.vp.rig.goal, t: this.vp.rig.goal.t.clone() };
      old.model && this.vp.world.remove(old.model.root);
    }
    this.cur = P;
    this.mode = 'view';
    this.tool = 'select';
    if (P?.model) {
      this.vp.world.add(P.model.root);
      this.vp.rig.center.copy(P.model.box.getCenter(new Vector3()));
      this.vp.rig.radius = P.model.diag / 2;
      if (P.cam) {
        this.vp.rig.flyTo(P.cam, 0);
      }
    }
    this.padG.visible = !P;
    if (!P) clear(document.getElementById('toasts'));
    if (P && !P.model && P.versions.length) this.show(P, P.versions[P.vi].docs, { first: true });
    if (!P) this.padView();
    this.sync();
    this.pins();
    this.vp.invalidate();
    if (P?.prev) {
      this.preview.open(P.prev.f, P.prev);
      P.prev = null;
    }
  }
  close(P) {
    const i = this.tabs.indexOf(P);
    this.tabs.splice(i, 1);
    if (this.cur === P) {
      this.go(this.tabs[Math.min(i, this.tabs.length - 1)] || null);
    }
    P.model?.dispose();
    P.versions = [];
    P.docs.clear();
    P.token = null;
    engine.cancel((m) => m.tab === P.id);
    this.busy('', '', null, 0, P);
    this.sync();
  }

  // read one file into plain data, from memory, the local cache or the file itself
  async read(P, f, o = {}) {
    const hit = !o.fresh && P.docs.get(f.path);
    if (hit) return hit;
    const kind = f.kind;
    const t0 = performance.now();
    let doc;
    if (f.members) {
      if (kind === 'gerber') {
        const fs = [];
        for (const m of f.members) fs.push([m.name, await m.bytes()]);
        doc = await engine.run('parse', { format: 'gerber', name: f.name, files: fs, tab: P.id }, { stage: o.stage });
      } else {
        const ds = [];
        let k = 0;
        for (const m of f.members) {
          o.stage?.(`Reading ${++k} of ${f.members.length}`);
          ds.push(await this.read(P, m));
        }
        doc = join(ds, f.name);
      }
    } else {
      const file = await f.file();
      f.size = file.size;
      f.seen = file.lastModified;
      const heavy = /^(step|iges|brep|fcstd)$/.test(kind);
      const key = `${f.name}|${file.size}|${file.lastModified}|3`;
      if (heavy && !o.fresh && f.seen) {
        const c = await store.get('docs', key);
        if (c?.doc) {
          P.docs.set(f.path, c.doc);
          return c.doc;
        }
      }
      if (kind === 'glb' || kind === 'fbx' || kind === 'dae') {
        const list = await meshesFrom(kind, f, P.files);
        doc = await engine.run(
          'parse',
          { format: 'plain', from: kind, name: f.name, list: list.parts, tab: P.id },
          { stage: o.stage },
        );
        doc.tex = list.tex;
        if (list.note) (doc.notes = doc.notes || []).push(list.note);
      } else {
        const b = await f.bytes(),
          m = { format: kind, name: f.name, bytes: b, opts: o.opts || {}, tab: P.id, key };
        if (kind === 'obj') {
          m.mtl = [];
          for (const q of P.files) if (q.ext === 'mtl') m.mtl.push(await q.bytes());
        }
        doc = await engine.run('parse', m, { transfer: [b.buffer], stage: o.stage, big: heavy && file.size > 9e6 });
      }
      const ms = performance.now() - t0;
      if (heavy && ms > 900) store.put('docs', key, { doc: strip(doc), at: Date.now() }).then(() => this.trim());
    }
    doc.file = f.name;
    P.docs.set(f.path, doc);
    return doc;
  }
  async trim() {
    const k = await store.keys('docs');
    if (!k || k.length <= 14) return;
    const all = [];
    for (const q of k) all.push([q, (await store.get('docs', q))?.at || 0]);
    all.sort((a, b) => a[1] - b[1]);
    for (const [q] of all.slice(0, k.length - 14)) await store.del('docs', q);
  }
  async open(f, o = {}) {
    const P = this.cur;
    if (!P) return;
    if (f.kind === 'locked') {
      toast(advice(f.ext), { bad: true });
      return;
    }
    this.preview.close();
    const token = (P.token = {});
    this.busy(
      f.name,
      'Reading',
      () => {
        engine.cancel((m) => m.tab === P.id);
        P.token = null;
        if (!P.model && !P.versions.length && P.files.length === 1) this.close(P);
      },
      f.size,
      P,
    );
    let doc;
    try {
      doc = await this.read(P, f, {
        fresh: o.newer || o.fresh,
        opts: o.opts,
        stage: (s) => this.busyStage(s === 'edges' ? 'Drawing outlines' : s, P),
      });
    } catch (e) {
      if (P.token === token) this.busy('', '', null, 0, P);
      if (e.message !== 'CANCELLED') {
        console.error(e);
        this.failed(f, e.name === 'NotFoundError' || e.name === 'NotReadableError' ? 'GONE' : e.message);
        if (!P.model && P.files.length > 1) {
          this.sideOpen = true;
          this.panel.tab = 'files';
          this.sync();
        }
        if (!P.model && P.files.length === 1) this.close(P);
      }
      return;
    }
    if (P.token !== token || !this.tabs.includes(P)) return;
    this.busy('', '', null, 0, P);
    if (o.add && P.model) {
      P.shown.push(f.path);
      const solo = !!doc.kit;
      P.model.add(doc, { beside: true, kit: solo });
      if (P === this.cur) {
        this.leaveMode();
        this.mode = 'view';
        this.sync();
        this.vp.fit(P.model.box);
      }
      this.boardModels(P, doc, f);
      return;
    }
    P.shown = [f.path];
    P.source = f.name;
    if (o.newer && P.versions.length) {
      const n = P.versions.at(-1).n + 1;
      P.versions.push({ n, docs: [doc], at: Date.now() });
      if (P.versions.length > 6) P.versions.shift();
      P.vi = P.versions.length - 1;
      if (P === this.cur) {
        this.show(P, [doc], { keep: true });
        toast(`Updated to version ${n}.`, { action: ['Compare', () => this.compare()] });
      }
    } else {
      P.versions = [{ n: 1, docs: [doc], at: Date.now() }];
      P.vi = 0;
      P.exOn = false;
      P.exT = 1;
      P.notes = store.load('notes.' + f.name, []);
      if (P === this.cur) this.show(P, [doc], { first: true });
    }
    this.boardModels(P, doc, f);
    if (!P.shared) {
      this.keep(P, f, null);
      setTimeout(() => this.remember(P, f), 1500);
    }
  }
  show(P, docs, o = {}) {
    if (P === this.cur) this.shift();
    this.leaveMode(true);
    this.measure.clear();
    this.section.toggle(false);
    const old = P.model,
      look = old && {
        style: old.style,
        exMode: old.exMode,
        hid: new Set(old.parts.filter((p) => p.hidden).map((p) => p.name)),
      };
    const M = new Model(this.vp);
    M.paper = this.vp.theme === 'paper';
    M.geomId = geomId;
    M.version = 0;
    M.onpose = null;
    if (o.look?.style) M.style = o.look.style;
    if (look && o.keep) {
      M.style = look.style;
      M.exMode = look.exMode;
    }
    docs.forEach((d, i) => M.add(d, { kit: d.kit, beside: i > 0 && !d.placed }));
    if (o.keep && look)
      for (const p of M.parts)
        if (look.hid.has(p.name)) {
          p.hidden = true;
          p.look();
        }
    if (old) {
      this.vp.world.remove(old.root);
      old.dispose();
    }
    P.model = M;
    const pcb = docs.some((d) => d.board);
    P.icon = pcb
      ? 'board'
      : docs.some((d) => d.path)
        ? 'path'
        : M.parts.length
          ? M.parts.length > 1
            ? 'bolt'
            : 'cube'
          : 'drawing';
    this.mode = 'view';
    this.tool = 'select';
    if (P === this.cur) {
      this.vp.world.add(M.root);
      this.padG.visible = false;
    }
    if (P.exOn) {
      M.exT = P.exT;
      M.apply();
    }
    if (o.first) {
      const deep = docs.some((d) => d.path) && M.raw.max.z - M.raw.min.z > 2,
        v = (!M.parts.length && !deep) || (docs[0].plate && M.parts.length < 3) ? 'top' : 'iso';
      this.vp.fit(
        M.box,
        ...(v === 'top' ? [-Math.PI / 2, docs[0].plate ? 0.5 : 0] : pcb ? [-1.12, 0.86] : [-0.92, 1.06]),
        0,
      );
      this.arrive(M);
      if (o.look?.cam) {
        const c = o.look.cam;
        this.vp.rig.flyTo({ t: new Vector3(...c.t), th: c.th, ph: c.ph, d: c.d }, 0);
      }
      if (o.look?.hidden)
        for (const i of o.look.hidden)
          if (M.parts[i]) {
            M.parts[i].hidden = true;
            M.parts[i].look();
          }
    }
    this.sync();
    this.pins();
  }
  arrive(M) {
    // parts settle into place, once, when a project lands
    if (M.parts.length < 2 || M.parts.length > 900) {
      M.apply();
      return;
    }
    const n = 0.42;
    M.exT = n;
    M.apply();
    this.stopEx = this.vp.tween(
      760,
      (e) => {
        M.exT = n * (1 - e);
        M.apply();
      },
      () => {
        M.exT = this.cur?.exOn ? this.cur.exT : 0;
        M.apply();
      },
    );
  }
  failed(f, m) {
    const x = f.ext?.toUpperCase() || 'This';
    const t =
      {
        GONE: `${f.name} is not where it was. Drop it again from where it is now.`,
        UNREADABLE: `${f.name} could not be read. It may be cut short, so export it again and drop the new one.`,
        NO_STEP: 'This shared copy does not read CAD files. Open them in the full viewer.',
        NOT_A_MODEL: `${f.name} is not a 3D model. Compilers also use the name OBJ for their own files.`,
        POINTS_ONLY: `${f.name} only has loose points, no surfaces to show.`,
        EMPTY_BOARD: `${f.name} is an empty board. There is nothing drawn on it yet.`,
        EMPTY_DRAWING: `${f.name} has no lines in it.`,
        BINARY_DXF: 'This is a binary DXF. Save it again as a text DXF.',
      }[m] ||
      `${x} file ${f.name} could not be opened. ${/memory|alloc/i.test(m) ? 'It needs more memory than the browser allows.' : 'Export it again or try another format.'}`;
    toast(t, { bad: true });
  }
  // one card per project, so a long read in one tab leaves the others alone
  busy(name, stage, cancel, size, P = null) {
    const key = P || 'app',
      L = (this.loads = this.loads || new Map()),
      old = L.get(key);
    if (old) {
      clearInterval(old.tick);
      old.el.remove();
      L.delete(key);
    }
    if (!name) {
      this.loadShow();
      return;
    }
    const t0 = performance.now(),
      sec = h('span'),
      st = h('span', null, stage),
      el = h(
        'div.load',
        { role: 'status' },
        h('b', { title: name }, name),
        h('div.bar2', null, h('i')),
        h('div.st', null, st, sec),
        cancel
          ? h(
              'button.small',
              {
                type: 'button',
                onclick: () => {
                  this.busy('', '', null, 0, P);
                  cancel();
                },
              },
              'Stop',
            )
          : null,
      );
    el.style.visibility = 'hidden';
    this.stage.append(el);
    const up = () => {
      const s = (performance.now() - t0) / 1000;
      if (s > 0.25) el.style.visibility = '';
      sec.textContent = s >= 1 ? `${Math.floor(s)} s` : '';
      if (s > 6 && size > 2e6 && !el.dataset.big) {
        el.dataset.big = 1;
        el.append(h('div.st', null, `${bytes(size)} of CAD takes a while the first time. Next time it opens at once.`));
      }
    };
    L.set(key, { el, st, tick: setInterval(up, 200) });
    this.loadShow();
  }
  loadShow() {
    let on = null;
    for (const [k, l] of this.loads || []) {
      const v = k === 'app' || k === this.cur;
      l.el.style.display = v ? '' : 'none';
      if (v) on = l.el;
    }
    this.loadEl = on;
    this.tablist
      ?.querySelectorAll('.tab')
      .forEach((t, i) => t.classList.toggle('work', !!this.loads?.has(this.tabs[i])));
  }
  busyStage(s, P) {
    const l = this.loads?.get(P || 'app');
    if (l) l.st.textContent = s;
  }

  // ---- newer versions from disk ----
  async watch() {
    if (this.preview.sch) this.preview.watch();
    const P = this.cur;
    if (!P || P.checking || P.shown.length !== 1 || this.loadEl || document.hidden) return;
    const f = P.items.find((i) => i.path === P.shown[0]);
    if (!f?.live || !f.seen) return;
    P.checking = true;
    try {
      const n = await f.stat();
      if (n.lastModified !== f.seen && n.size > 0) {
        await new Promise((r) => setTimeout(r, 350));
        const m = await f.stat();
        if (m.lastModified === n.lastModified && m.size === n.size) {
          P.docs.delete(f.path);
          await this.open(f, { newer: true });
        }
      }
    } catch {
      f.seen = 0;
    }
    P.checking = false;
  }
  verMenu(a) {
    const P = this.cur;
    menu(a, [
      { head: 'Versions seen since you opened this' },
      ...P.versions
        .map((v, i) => ({
          label: `v${v.n}, ${new Date(v.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
          on: i === P.vi,
          do: () => {
            P.vi = i;
            this.show(P, v.docs, { keep: true });
          },
        }))
        .reverse(),
      P.versions.length > 1 && '-',
      P.versions.length > 1 && { label: 'Colour what changed', icon: 'refresh', do: () => this.compare() },
    ]);
  }
  compare() {
    const P = this.cur,
      M = this.model,
      prev = P.versions[P.vi - 1] || P.versions[P.vi + 1];
    if (!prev) return;
    const sig = (g) => `${g.tris}|${g.vol.toPrecision(5)}|${g.area.toPrecision(5)}`,
      old = new Map();
    for (const d of prev.docs)
      for (const p of d.parts)
        (old.get(p.name) || old.set(p.name, []).get(p.name)).push({
          s: d.geos[p.geo] ? sig(d.geos[p.geo]) : '',
          m: p.m,
        });
    let nw = 0,
      ch = 0,
      mv = 0;
    const C = {
      n: new THREE.Color('#5fae6d'),
      c: new THREE.Color('#e0a13c'),
      m: new THREE.Color('#5a93c9'),
      s: new THREE.Color('#8b9092'),
    };
    for (const p of M.parts) {
      if (!p.geo) continue;
      const l = old.get(p.name);
      if (!l?.length) {
        p.tint = C.n;
        nw++;
      } else {
        const s = sig(p.geo),
          i = l.findIndex((q) => q.s === s),
          q = l.splice(i < 0 ? 0 : i, 1)[0];
        if (i < 0) {
          p.tint = C.c;
          ch++;
        } else if (q.m.some((v, k) => Math.abs(v - p.d.m[k]) > 0.002)) {
          p.tint = C.m;
          mv++;
        } else p.tint = C.s;
      }
      p.look();
    }
    const gone = [...old.values()].reduce((a, l) => a + l.length, 0);
    const t =
      [ch && `${ch} changed`, mv && `${mv} moved`, nw && `${nw} new`, gone && `${gone} removed`]
        .filter(Boolean)
        .join(', ') || 'Nothing changed';
    toast(`${t}. Changed is amber, moved is blue, new is green.`, {
      stay: true,
      action: [
        'Normal colours',
        () => {
          for (const p of M.parts) {
            p.tint = null;
            p.look();
          }
          this.vp.invalidate();
        },
      ],
    });
    this.vp.invalidate();
  }

  // ---- recent projects ----
  async remember(P, f, n = 0) {
    if (!P.model || !this.tabs.includes(P)) return;
    // the picture waits until the project stands still in plain view
    if (P !== this.cur || this.mode !== 'view' || this.preview.on || this.vp.ticks.size) {
      if (n < 60) setTimeout(() => this.remember(P, f, n + 1), 1000);
      return;
    }
    const c = this.vp.shot(1, {}),
      s = document.createElement('canvas');
    s.width = 284;
    s.height = 176;
    const k = Math.max(284 / c.width, 176 / c.height) * 1.3,
      sx = (this.vp.rig.shiftX || 0) * c.width * k;
    s.getContext('2d').drawImage(
      c,
      Math.min(0, (284 - c.width * k) / 2 + sx),
      (176 - c.height * k) / 2,
      c.width * k,
      c.height * k,
    );
    await this.keep(P, f, s.toDataURL('image/jpeg', 0.8));
  }
  async keep(P, f, pic) {
    if (desk) {
      if (P.root) await desk.remember({ root: P.root, title: P.title, pic });
      return;
    }
    const root = f.dir || f.handle || null;
    const k2 = P.title;
    const e = { title: P.title, at: Date.now(), pic, handle: root, path: f.path, name: f.name };
    if (!pic) e.pic = (await store.get('recent', k2))?.pic || null;
    try {
      await store.put('recent', k2, e);
    } catch {
      /* handles cannot be kept here */
    }
    const all = (await store.all('recent')) || [];
    if (all.length > 8) {
      all.sort((a, b) => a.at - b.at);
      for (const x of all.slice(0, all.length - 8)) await store.del('recent', x.title);
    }
  }
  async reopen(e) {
    if (desk) {
      const pkg = e.there && (await desk.again(e.root));
      if (pkg?.files.length) return this.fromDesk(pkg);
      toast(`${e.title} has moved or been deleted. Drop it again from where it is now.`, { bad: true });
      await desk.forget(e.root);
      this.sync();
      return;
    }
    try {
      if (!e.handle) {
        toast(`Drop ${e.name} again to open it. This browser does not let a page keep the link.`);
        return;
      }
      if (
        (await e.handle.queryPermission({ mode: 'read' })) !== 'granted' &&
        (await e.handle.requestPermission({ mode: 'read' })) !== 'granted'
      )
        return;
      if (e.handle.kind === 'directory') {
        this.busy(e.title, 'Looking through the folder');
        const pkg = await fromFolder(e.handle, (n) => this.busyStage(`${n} files so far`));
        this.busy();
        await this.intake(pkg);
      } else await this.intake({ name: e.name, files: [new Ref(e.name, { handle: e.handle })], folder: false });
    } catch (x) {
      this.busy();
      console.warn(x);
      toast(`${e.title} has moved or been deleted. Drop it again from where it is now.`, { bad: true });
      store.del('recent', e.title);
      this.sync();
    }
  }

  // ================= real models on boards =================
  async linkLib(lib) {
    this.lib = { ...lib };
    if (lib.handle) store.put('handles', 'kicad', lib.handle);
    if (lib.abs) desk.setLibrary(lib.abs);
    this.useLib();
  }
  useLib() {
    toast('KiCad model library linked. Boards now use the real parts.');
    for (const P of this.tabs)
      for (const [path, d] of P.docs)
        if (d.board)
          this.boardModels(
            P,
            d,
            P.items.find((i) => i.path === path),
          );
  }
  async libFile(rel) {
    const L = this.lib;
    if (!L) return null;
    try {
      if (L.handle) {
        if (L.ask) {
          if ((await L.handle.queryPermission({ mode: 'read' })) !== 'granted') return null;
          L.ask = false;
        }
        let d = L.handle;
        const s = rel.split('/');
        for (const q of s.slice(0, -1)) d = await d.getDirectoryHandle(q);
        return await (await d.getFileHandle(s.at(-1))).getFile();
      }
      if (L.entry) return await new Promise((r, j) => L.entry.getFile(rel, {}, (e) => e.file(r, j), j));
    } catch {
      return null;
    }
    return null;
  }
  async boardModels(P, doc, f) {
    if (!doc.board || !doc.models?.length || doc.fetching) return;
    const todo = doc.models.map((path, i) => ({ path, i })).filter((m) => !doc.got?.has(m.i));
    doc.got = doc.got || new Set();
    if (!todo.length) return;
    doc.fetching = true;
    const dir = f?.path?.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '',
      by = new Map();
    for (const q of P.files) {
      const k = q.name.toLowerCase();
      (by.get(k) || by.set(k, []).get(k)).push(q);
    }
    const miss = [];
    let done = 0;
    const alt = (n) => {
        const b = n.replace(/\.[^.]+$/, '');
        return [`${b}.wrl`, `${b}.step`, `${b}.stp`];
      },
      norm = (s) => {
        const o = [];
        for (const q of s.split('/')) {
          if (q === '..') o.pop();
          else if (q && q !== '.') o.push(q);
        }
        return o.join('/');
      };
    const locate = async (path) => {
      const p = path.replace(/\\/g, '/'),
        base = p.split('/').pop();
      if (/^kicad-embed:/.test(p)) {
        if (!doc.boardKey) return null;
        const r = await engine.run('embedded', {
          key: doc.boardKey,
          name: p.replace(/^kicad-embed:\/+/, ''),
          tab: P.id,
        });
        return r && { bytes: r.bytes, ext: extOf(base) };
      }
      const local = alt(base)
        .flatMap((n) => by.get(n.toLowerCase()) || [])
        .concat(by.get(base.toLowerCase()) || []);
      if (local.length) {
        const want = norm(`${dir}/${p.replace(/^\$\{KIPRJMOD\}\/?/, '')}`).replace(/\.[^.]+$/, '');
        local.sort((a, b) => (b.path.startsWith(want) ? 1 : 0) - (a.path.startsWith(want) ? 1 : 0));
        const best = local[0];
        return { bytes: await best.bytes(), ext: best.ext };
      }
      const lib =
        p.match(/([^/]+\.3dshapes)\/([^/]+)$/i) ||
        (/^\$\{?KICAD|^\$\{?KISYS3DMOD/i.test(p) && p.match(/([^/}]+)\/([^/]+)$/));
      if (desk) {
        const at = await desk.model(p, f?.abs);
        return at && { bytes: new Uint8Array(await (await fromDisk(at, base)).arrayBuffer()), ext: extOf(at) };
      }
      if (lib && this.lib)
        for (const n of [lib[2], ...alt(lib[2])])
          for (const d of /\.3dshapes$/i.test(lib[1]) ? [lib[1]] : [`${lib[1]}.3dshapes`]) {
            const q = await this.libFile(`${d}/${n}`);
            if (q) return { bytes: new Uint8Array(await q.arrayBuffer()), ext: extOf(n) };
          }
      return null;
    };
    const users = new Map();
    for (const p of doc.parts) for (const m of p.models || []) (users.get(m.i) || users.set(m.i, []).get(m.i)).push(p);
    const geos = new Map();
    let next = 0;
    const worker = async () => {
      while (next < todo.length) {
        const t = todo[next++];
        let g = null;
        try {
          const src = await locate(t.path);
          if (src) {
            const key = `${t.path}|${src.bytes.length}|2`;
            g = await store.get('models', key);
            if (!g) {
              g = await engine.run(
                'model',
                { bytes: src.bytes, ext: src.ext, tab: P.id },
                { transfer: [src.bytes.buffer] },
              );
              if (g) store.put('models', key, g);
            }
          }
        } catch (e) {
          if (e.message === 'CANCELLED') return;
        }
        done++;
        if (g) {
          doc.got.add(t.i);
          geos.set(t.i, g);
          apply(t.i, g);
        } else miss.push(t);
        if (P === this.cur)
          this.dro.dataset.wait = done < todo.length ? `Fetching part models, ${done} of ${todo.length}` : '';
        this.droDraw();
      }
    };
    const apply = (i, g) => {
      doc.geos.push(g);
      const gi = doc.geos.length - 1;
      for (const p of users.get(i) || []) {
        if (p.models[0].i !== i) continue;
        p.geo = gi;
        p.guess = false;
        p.fm = p.fm || p.m;
        p.m = mul(p.fm, p.models[0].m);
        for (const T of this.tabs)
          for (const q of T.model?.parts || [])
            if (q.d === p) {
              T.model.replaceGeo(q, doc, gi, p.m);
              q.pose();
            }
      }
      if (P.model) {
        P.model.version++;
        this.queueRefresh(P);
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, engine.max) }, worker));
    doc.fetching = false;
    this.dro.dataset.wait = '';
    if (!P.model) return;
    this.queueRefresh(P, true);
    const lack = miss.filter((m) => /KICAD|KISYS3DMOD/i.test(m.path)),
      n = lack.reduce((a, m) => a + (users.get(m.i)?.length || 0), 0);
    if (n && P === this.cur && !doc.told) {
      doc.told = true;
      if (this.lib?.ask)
        toast(`${plural(n, 'part')} can use your KiCad library.`, {
          ms: 12000,
          action: [
            'Allow it',
            async () => {
              if ((await this.lib.handle.requestPermission({ mode: 'read' })) === 'granted') {
                this.lib.ask = false;
                this.boardModels(P, doc, f);
              }
            },
          ],
        });
      else if (!this.lib)
        toast(
          `${plural(n, 'part')} ${n === 1 ? 'is a stand in' : 'are stand ins'}. KiCad keeps the real models in its own folder.`,
          { ms: 12000, action: desk ? ['Choose it', () => this.pickLib()] : ['Show me how', () => this.libHelp()] },
        );
    }
  }
  queueRefresh(P, last) {
    clearTimeout(P.rt);
    P.rt = setTimeout(
      () => {
        if (!P.model) return;
        P.model.place();
        P.model.explodeVectors();
        P.model.apply();
        if (P === this.cur) {
          if (this.sideOpen && last) this.panel.draw();
          this.vp.invalidate();
        }
      },
      last ? 30 : 250,
    );
  }
  async pickLib() {
    const pkg = await desk.open('folder');
    if (!pkg) return;
    if (pkg.lib) this.linkLib({ abs: pkg.lib });
    else toast('That folder does not hold KiCad models. Look for the one called 3dmodels.', { bad: true });
  }
  libHelp() {
    pop(this.bParts, () =>
      h(
        'div',
        { style: { width: '330px', display: 'grid', gap: '9px' } },
        h('b', null, 'Use the real KiCad parts'),
        h('p', null, 'KiCad keeps its 3D models inside the app. Do this once and every board picks them up.'),
        h(
          'ol',
          { style: { paddingLeft: '19px', display: 'grid', gap: '5px', color: 'var(--dim)' } },
          h('li', null, 'In Finder open Applications, then KiCad'),
          h('li', null, 'Right click KiCad and pick Show Package Contents'),
          h('li', null, 'Open Contents, then SharedSupport'),
          h('li', null, 'Drag the 3dmodels folder onto this window'),
        ),
      ),
    );
  }

  // ================= pointing, selecting, moving =================
  input() {
    const c = this.vp.canvas,
      st = { mode: null };
    const hit = (e) => (this.model ? this.vp.pick(e.clientX, e.clientY, this.model.meshes()) : null);
    const fingers = new Map();
    let pinch = 0,
      pmid = null;
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => {
      closePop();
      c.focus({ preventScroll: true });
      c.setPointerCapture(e.pointerId);
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (fingers.size === 2) {
        st.mode = 'pinch';
        const [a, b] = [...fingers.values()];
        pinch = Math.hypot(a[0] - b[0], a[1] - b[1]);
        pmid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        return;
      }
      this.stopTurn();
      Object.assign(st, {
        x: e.clientX,
        y: e.clientY,
        lx: e.clientX,
        ly: e.clientY,
        far: false,
        btn: e.button,
        hit: hit(e),
      });
      const part = st.hit?.object.userData.part;
      const pan =
        e.button === 1 ||
        e.button === 2 ||
        this.space ||
        (e.button === 0 && e.shiftKey && !part && this.tool === 'select');
      if (pan) st.mode = 'pan';
      else if (this.tool === 'box' && this.model) {
        st.mode = 'box';
        st.el = h('div.box');
        this.stage.append(st.el);
      } else if (this.mode === 'try' && this.tool === 'select' && part && !part.d.board) {
        st.mode = 'try';
        this.tryit.start(e, part);
      } else st.mode = 'orbit';
      st.pivot = st.hit ? st.hit.point.clone() : null;
      st.depth = st.hit?.distance;
    });
    c.addEventListener('pointermove', (e) => {
      if (fingers.has(e.pointerId)) fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (st.mode === 'pinch' && fingers.size === 2) {
        const [a, b] = [...fingers.values()],
          d = Math.hypot(a[0] - b[0], a[1] - b[1]),
          m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        this.vp.rig.zoom(pinch / Math.max(1, d));
        this.vp.rig.pan(m[0] - pmid[0], m[1] - pmid[1], this.vp.h);
        pinch = d;
        pmid = m;
        this.vp.invalidate();
        return;
      }
      if (!st.mode) {
        this.point = [e.clientX, e.clientY];
        if (!this.hq) {
          this.hq = true;
          requestAnimationFrame(() => {
            this.hq = false;
            if (!st.mode && this.point) this.hoverAt(...this.point);
          });
        }
        return;
      }
      const dx = e.clientX - st.lx,
        dy = e.clientY - st.ly;
      st.lx = e.clientX;
      st.ly = e.clientY;
      if (!st.far) {
        if (Math.hypot(e.clientX - st.x, e.clientY - st.y) < 4) return;
        st.far = true;
        if (st.mode !== 'box') this.stage.dataset.cur = 'grabbing';
        this.hoverParts([]);
      }
      if (st.mode === 'orbit') {
        this.vp.rig.rotate(dx, dy, st.pivot);
        this.vp.invalidate();
      } else if (st.mode === 'pan') {
        this.vp.rig.pan(dx, dy, this.vp.h, st.depth);
        this.vp.invalidate();
      } else if (st.mode === 'try') this.tryit.move(e);
      else if (st.mode === 'box') {
        const r = this.stage.getBoundingClientRect();
        Object.assign(st.el.style, {
          left: Math.min(st.x, e.clientX) - r.left + 'px',
          top: Math.min(st.y, e.clientY) - r.top + 'px',
          width: Math.abs(e.clientX - st.x) + 'px',
          height: Math.abs(e.clientY - st.y) + 'px',
        });
      }
    });
    const up = (e) => {
      fingers.delete(e.pointerId);
      const m = st.mode;
      if (!m || (m === 'pinch' && fingers.size)) return;
      st.mode = null;
      this.cursor();
      st.el?.remove();
      st.el = null;
      if (m === 'pinch') return;
      let did = false;
      if (m === 'try') did = this.tryit.end();
      if (e.type === 'pointercancel') return;
      if (m === 'box' && st.far) {
        this.boxPick(st.x, st.y, e.clientX, e.clientY, e.shiftKey);
        return;
      }
      if (!st.far && !did) {
        if (st.btn === 2) {
          const p = st.hit?.object.userData.part;
          if (p) {
            if (!p.sel) this.select([p]);
            this.partMenu([e.clientX, e.clientY]);
          }
        } else if (st.btn === 0) this.click(e, st.hit);
      }
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('pointerleave', () => {
      if (st.mode) return;
      this.point = null;
      this.hoverParts([]);
      this.measure.clearHover();
      this.xyz = null;
      this.droDraw();
      if (this.mode === 'try') this.tryit.show(null);
    });
    c.addEventListener('dblclick', (e) => {
      if (this.tool !== 'select') return;
      const p = hit(e)?.object.userData.part;
      if (p) this.zoomTo([p]);
      else if (this.model) this.reset();
    });
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.stopTurn();
        const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 200 : 1;
        if (e.shiftKey && !e.ctrlKey) {
          this.vp.rig.pan(-(e.deltaX || e.deltaY) * k, e.deltaX ? -e.deltaY * k : 0, this.vp.h);
          this.vp.invalidate();
          return;
        }
        const now = performance.now();
        if (!this.zp || now - this.zt > 220 || Math.hypot(e.clientX - this.zp.x, e.clientY - this.zp.y) > 6) {
          const q = hit(e),
            g = q ? q.point.clone() : this.vp.groundPoint(e.clientX, e.clientY);
          this.zp = { x: e.clientX, y: e.clientY, p: g };
        }
        this.zt = now;
        const d = Math.max(-240, Math.min(240, e.deltaY * k));
        this.vp.rig.zoom(Math.exp(d * (e.ctrlKey ? 0.011 : 0.0017)), this.zp.p);
        this.vp.invalidate();
      },
      { passive: false },
    );
  }
  cursor() {
    const d = this.stage.dataset;
    d.cur = this.tool === 'measure' || this.tool === 'note' || this.tool === 'box' || this.pickFace ? 'cross' : '';
  }
  hoverAt(x, y) {
    const M = this.model;
    if (!M) return;
    if (this.mode === 'layers' && this.tool === 'select') {
      const n = this.layers.hit(x, y);
      this.xyz = null;
      if (!this.layers.pinned && n !== this.layers.net) {
        this.layers.setNet(n);
      }
      const nm = this.layers.B?.nets[n];
      this.say(!n || !nm ? '' : loose(nm) ? 'Not connected' : `Net ${pretty(nm)}`);
      this.stage.dataset.cur = n ? 'cross' : '';
      return;
    }
    const q = this.vp.pick(x, y, M.meshes()),
      p = q?.object.userData.part || null;
    if (q) {
      this.xyz = q.point.clone().sub(M.root.position);
      this.over = p;
    } else {
      this.xyz = null;
      this.over = null;
    }
    if (this.tool === 'measure' || this.pickFace) {
      this.measure.move(x, y);
      this.droDraw();
      return;
    }
    this.hoverParts(p ? [p] : []);
    if (this.mode === 'try') {
      this.tryit.show(p);
      this.stage.dataset.cur = p && !p.d.board ? 'grab' : '';
    }
    this.droDraw();
  }
  hoverParts(ps, quiet) {
    const M = this.model;
    if (!M) return;
    const s = new Set(ps);
    let ch = false;
    for (const p of M.parts) {
      const v = s.has(p);
      if (p.hov !== v) {
        p.hov = v;
        p.look();
        ch = true;
      }
    }
    if (ch) {
      if (!quiet || !ps.length) this.panel.mark();
      this.vp.invalidate();
    }
  }
  click(e, q) {
    const M = this.model;
    if (!M) return;
    if (this.pickFace) {
      const f = this.measure.find(e.clientX, e.clientY);
      this.pickFace = false;
      this.measure.clearHover();
      this.cursor();
      if (f?.t === 'plane') {
        const S = this.section;
        S.custom = { n: f.n.clone() };
        S.offset = f.n.dot(f.p) - M.diag * 1e-4;
        S.flip = false;
        S.sync();
        this.trayDraw();
      } else toast('That spot is not flat. Try again with a flat face.', { bad: true });
      return;
    }
    if (this.mode === 'layers') {
      const n = this.layers.hit(e.clientX, e.clientY);
      this.layers.pinned = n || 0;
      this.layers.setNet(n);
      this.panel.netFill?.();
      return;
    }
    if (this.tool === 'measure') {
      this.measure.click(e.clientX, e.clientY);
      this.context();
      return;
    }
    const p = q?.object.userData.part;
    if (this.tool === 'note') {
      if (p) this.noteForm(q, p, [e.clientX, e.clientY]);
      else toast('Click on a part to pin a note there.');
      return;
    }
    if (!p) {
      if (!e.shiftKey) this.select([]);
      return;
    }
    this.select([p], false, e.shiftKey || e.metaKey || e.ctrlKey);
    this.panel.reveal(p);
  }
  select(ps, zoom, more) {
    const M = this.model;
    if (!M) return;
    const s = new Set(ps),
      on = more && ps.every((p) => p.sel);
    for (const p of M.parts) {
      const v = more ? (s.has(p) ? !on : p.sel) : s.has(p);
      if (p.sel !== v) {
        p.sel = v;
        p.look();
      }
    }
    if (this.section.on) this.section.capsFor();
    this.selDraw();
    this.panel.mark();
    if (zoom && ps.length) this.vp.fit(this.grown(M.bounds(ps), this.mode === 'build' ? 2.4 : 1.6));
    this.vp.invalidate();
  }
  grown(b, k) {
    const c = b.getCenter(new Vector3()),
      s = b.getSize(new Vector3()).multiplyScalar(k / 2);
    s.max(new Vector3(1, 1, 1).multiplyScalar(this.model.diag * 0.03));
    return new Box3(c.clone().sub(s), c.clone().add(s));
  }
  get picked() {
    return this.model?.parts.filter((p) => p.sel) || [];
  }
  zoomTo(ps) {
    const l = ps.filter((p) => p.shown);
    if (l.length) this.vp.fit(this.grown(this.model.bounds(l), 1.25));
  }
  boxPick(x0, y0, x1, y1, more) {
    const r = this.vp.canvas.getBoundingClientRect(),
      a = [Math.min(x0, x1) - r.left, Math.min(y0, y1) - r.top],
      b = [Math.max(x0, x1) - r.left, Math.max(y0, y1) - r.top],
      v = new Vector3(),
      L = this.model.visible().filter((p) => {
        const w = p.wbox;
        for (let i = 0; i < 8; i++) {
          v.set(i & 1 ? w.max.x : w.min.x, i & 2 ? w.max.y : w.min.y, i & 4 ? w.max.z : w.min.z);
          const q = this.vp.project(v);
          if (q.x < a[0] || q.x > b[0] || q.y < a[1] || q.y > b[1]) return false;
        }
        return true;
      });
    this.select(more ? [...this.picked, ...L] : L);
    if (!L.length) toast('Nothing sits fully inside that area. Drag a bigger one.');
  }
  hide(ps, v) {
    for (const p of ps) {
      p.hidden = v;
      if (v) p.sel = false;
      p.look();
    }
    this.after();
  }
  only(ps) {
    const s = new Set(ps);
    for (const p of this.model.parts) {
      p.hidden = !s.has(p);
      p.look();
    }
    this.after();
    this.zoomTo(ps);
  }
  ghost(ps) {
    const v = !ps.every((p) => p.ghost);
    for (const p of ps) {
      p.ghost = v;
      p.look();
    }
    this.after();
  }
  showAll() {
    for (const p of this.model?.parts || []) {
      p.hidden = p.ghost = false;
      p.look();
    }
    this.after();
  }
  after() {
    if (this.mode === 'build') {
      this.build.enter();
      return;
    }
    this.section.on && this.section.sync();
    this.selDraw();
    this.panel.mark();
    this.pins();
    this.vp.invalidate();
  }
  selDraw() {
    const L = this.picked,
      e = clear(this.selEl);
    e.hidden = !L.length;
    e.style.display = L.length ? '' : 'none';
    if (!L.length) return;
    const b = this.model.bounds(L).getSize(new Vector3()),
      B = (l, i, f) => h('button.tool', { type: 'button', onclick: f, title: l }, icon(i, 18), h('span', null, l)),
      one = L[0];
    put(e, [
      h(
        'span.nm',
        null,
        L.length > 1 ? `${L.length} parts` : one.info?.value ? `${one.name}, ${one.info.value}` : one.name,
      ),
      h('span.dm', null, L.length === 1 ? dims(one.dims()) : dims([b.x, b.y, b.z])),
      h(
        'span.acts',
        null,
        B('Hide', 'eyeoff', () => this.hide(L, true)),
        B('Only this', 'only', () => this.only(L)),
        B('Fade', 'shade', () => this.ghost(L)),
        B('STL', 'save', () => this.saveStl(L)),
      ),
    ]);
  }
  saveStl(L) {
    const n = `${safe(L.length === 1 ? L[0].name : `${this.cur.title} ${L.length} parts`)}.stl`;
    save(n, stl(L.map(inPlace)), 'model/stl');
  }
  partMenu(at) {
    const L = this.picked,
      one = L.length === 1 && L[0];
    menu(
      { getBoundingClientRect: () => ({ left: at[0], right: at[0], top: at[1], bottom: at[1], width: 0 }) },
      [
        { label: 'Zoom to it', icon: 'search', do: () => this.zoomTo(L) },
        { label: 'Hide', icon: 'eyeoff', key: 'H', do: () => this.hide(L, true) },
        { label: 'Show only this', icon: 'only', key: 'I', do: () => this.only(L) },
        one?.info &&
          this.schOf() && {
            label: 'Find it in the schematic',
            icon: 'sch',
            do: () => this.probe({ ref: one.info.ref }),
          },
        { label: L.every((p) => p.ghost) ? 'Stop fading' : 'Fade', icon: 'shade', do: () => this.ghost(L) },
        '-',
        { label: 'Change colour', icon: 'shade', do: () => this.recolour(L, at) },
        one &&
          !one.info &&
          !one.d.board &&
          one.geo.tris < 9e5 && { label: 'Split into loose bodies', icon: 'explode', do: () => this.split(one) },
        { label: 'Save as STL', icon: 'save', do: () => this.saveStl(L) },
        this.model.parts.some((p) => p.hidden || p.ghost) && '-',
        this.model.parts.some((p) => p.hidden || p.ghost) && {
          label: 'Show every part',
          icon: 'eye',
          key: '⇧H',
          do: () => this.showAll(),
        },
      ],
      { at },
    );
  }
  recolour(L, at) {
    const C = [
      '#d8d4c7',
      '#4a5a64',
      '#a9c1cc',
      '#cc6735',
      '#c3c8cc',
      '#c8a251',
      '#6f9778',
      '#5e8aac',
      '#c27a4d',
      '#a2523a',
      '#33383c',
      '#e9e7e0',
    ];
    const set = (c) => {
      for (const p of L) {
        p.color = new THREE.Color(c);
        p.metal = p.glass = false;
        if (p.geo.col) p.tint = p.color;
        p.look();
      }
      this.section.on && this.section.capsFor();
      this.panel.draw();
      this.vp.invalidate();
    };
    pop(
      { getBoundingClientRect: () => ({ left: at[0], right: at[0], top: at[1], bottom: at[1], width: 0 }) },
      (cl) =>
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: 'repeat(6,30px)', gap: '7px' } },
          C.map((c) =>
            h('button', {
              type: 'button',
              'aria-label': `Colour ${c}`,
              style: { background: c, height: '30px', borderRadius: '7px' },
              onclick: () => {
                set(c);
                cl();
              },
            }),
          ),
          h(
            'label',
            { style: { gridColumn: '1/-1', display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--dim)' } },
            h('input', {
              type: 'color',
              value: '#cc6735',
              style: { width: '42px', height: '28px', border: 0, background: 'none' },
              oninput: (e) => set(e.target.value),
            }),
            'Any other colour',
          ),
        ),
      { at },
    );
  }
  async split(p) {
    const g = p.geo,
      d = await engine.run('split', {
        name: p.name,
        path: [...p.path, p.name],
        pos: g.pos.slice(),
        idx: g.idx.slice(),
        col: g.col ? g.col.slice() : null,
        m: p.base.elements.slice(),
        color: p.d.color,
      });
    if (!d) {
      toast(`${p.name} is one solid body, so there is nothing to split.`);
      return;
    }
    const M = this.model,
      i = M.parts.indexOf(p);
    const list = d.parts.map((q) => {
      const n = new Part(M, q, d);
      if (!g.col) {
        n.color = p.color.clone();
        n.metal = p.metal;
        n.build();
      }
      M.root.add(n.group);
      return n;
    });
    p.dispose();
    M.parts.splice(i, 1, ...list);
    M.docs.push(Object.assign(d, { split: true }));
    M.version++;
    M.refresh();
    this.sync();
    toast(`Split into ${list.length} bodies.`);
  }

  // ================= modes and tools =================
  setMode(k) {
    if (k === 'sch') {
      const f = this.schOf(),
        one = this.picked.length === 1 && this.picked[0].info,
        n = this.mode === 'layers' && this.layers.pinned;
      if (this.preview.sch) {
        if (!this.preview.only && this.model) this.preview.close();
      } else if (one) this.probe({ ref: one.ref }, true);
      else if (n) this.probe(this.netAsk(n), true);
      else if (f) {
        this.panel.tab = 'parts';
        this.preview.open(f);
      }
      return;
    }
    if (this.preview.on) this.preview.close();
    if (k === this.mode) {
      this.pillMarks();
      return;
    }
    const b = this.pills.find((p) => p.dataset.k === k);
    if (b.disabled || b.hidden) return;
    const was = this.mode;
    // parts that are still moving go straight to where they were heading
    this.stopEx?.();
    this.stopEx = null;
    this.model.exT = this.cur.exOn ? this.cur.exT : 0;
    this.leaveMode();
    if (k !== 'view' && this.tool !== 'select') this.setTool('select', true);
    this.mode = k;
    if (k === 'build' || k === 'layers') {
      this.section.on && this.section.toggle(false);
      if (k === 'build' || k === 'layers') {
        if (innerWidth >= 700) this.sideOpen = true;
        this.panel.tab = 'parts';
      }
    }
    if (k === 'build') this.build.enter(this.build.way);
    if (k === 'layers') {
      if (this.cur.exOn) {
        this.cur.exOn = false;
        this.model.exT = 0;
        this.model.apply();
      }
      this.layers.enter();
      this.toastOnce('net', 'Point at a track to light up its net. Click to keep it lit.');
    }
    if (k === 'try') {
      if (this.model.parts.length)
        this.toastOnce(
          'try',
          'Drag any part along its axis to slide it, or across to turn it. Hold Shift for whole steps.',
        );
    }
    if ((k === 'view' || k === 'try') && (was === 'build' || was === 'layers'))
      this.vp.fit(this.atRest(), ...(this.model.docs.some((d) => d.board) ? [-1.12, 0.86] : [-0.92, 1.06]));
    this.sync();
  }
  leaveMode(now) {
    this.stopTurn();
    if (this.mode === 'build') this.build.leave(now);
    if (this.mode === 'layers') this.layers.leave();
    if (this.mode === 'try') this.tryit.wipe();
    if (this.stopPath) {
      this.stopPath();
      this.stopPath = null;
    }
    if (this.cur?.exOn && this.mode === 'build' && this.model) {
      this.model.exT = this.cur.exT;
      this.model.apply();
    }
  }
  setTool(k, quiet) {
    if (this.tool === 'measure' && k !== 'measure') this.measure.stop();
    this.tool = k;
    this.cursor();
    this.hoverParts([]);
    if (!quiet) this.sync();
    if (k === 'measure')
      this.toastOnce('measure', 'Point at a face, edge or corner to read it. Click two to get the distance.');
    if (k === 'box') this.toastOnce('box', 'Drag a box around the parts you want.');
  }
  toastOnce(k, t) {
    if (this.once.has(k)) return;
    this.once.add(k);
    toast(t, { ms: 5200 });
  }
  turn() {
    if (this.spinning) {
      this.stopTurn();
      this.context();
      return;
    }
    this.spinning = this.vp.animate((dt) => {
      this.vp.rig.goal.th += dt * 0.42;
      this.vp.rig.cur.th += dt * 0.42;
      return true;
    });
    this.context();
  }
  stopTurn() {
    if (this.spinning) {
      this.spinning();
      this.spinning = null;
      if (this.mode === 'try') this.context();
    }
  }
  reset(ms) {
    if (this.mode === 'build' && this.build.way === 'layout' && this.build.box) {
      this.vp.fit(this.build.box, -Math.PI / 2 + 0.34, 0.74, ms ?? 520, 1.08);
      return;
    }
    this.model && this.vp.fit(this.model.bounds(), undefined, undefined, ms ?? 520);
  }
  resetAll() {
    const P = this.cur,
      M = this.model;
    if (!M) return;
    this.section.toggle(false);
    this.measure.clear();
    P.exOn = false;
    for (const p of M.parts) {
      p.tryM = null;
      p.hidden = p.ghost = p.sel = false;
      p.tint = null;
      p.look();
    }
    M.exT = 0;
    if (this.mode !== 'view') {
      this.leaveMode(true);
      this.mode = 'view';
    }
    M.apply();
    this.pins();
    this.vp.goView('iso', M.box);
    this.sync();
  }

  viewCard(a) {
    const b = (n, l) =>
        h(
          'button',
          {
            type: 'button',
            onclick: () => {
              this.vp.goView(n, this.model.bounds());
            },
          },
          l,
        ),
      r = this.vp.rig,
      seg = (o) =>
        h(
          'button',
          {
            type: 'button',
            'aria-pressed': String(r.ortho === o),
            onclick: (e) => {
              r.ortho = o;
              r.apply();
              this.vp.invalidate();
              [...e.currentTarget.parentNode.children].forEach((c, i) =>
                c.setAttribute('aria-pressed', String(!!i === o)),
              );
            },
          },
          o ? 'Parallel' : 'Perspective',
        );
    pop(a, () =>
      h(
        'div',
        null,
        h(
          'div.views',
          null,
          h('button.big', { type: 'button', onclick: () => this.vp.goView('iso', this.model.bounds()) }, 'Corner'),
          b('front', 'Front'),
          b('top', 'Top'),
          b('right', 'Right'),
          b('back', 'Back'),
          b('bottom', 'Bottom'),
          b('left', 'Left'),
        ),
        h('div.seg', { style: { marginTop: '10px' } }, seg(false), seg(true)),
        h(
          'div.row',
          null,
          h(
            'button.small.wide',
            { type: 'button', title: 'Turn the model a quarter around X', onclick: () => this.stand('x') },
            'Tip over X',
          ),
          h(
            'button.small.wide',
            { type: 'button', title: 'Turn the model a quarter around Y', onclick: () => this.stand('y') },
            'Tip over Y',
          ),
        ),
      ),
    );
    a.nextSibling;
    this.stylePop();
  }
  stylePop() {
    popOpen()
      ?.el.querySelectorAll('.seg button')
      .forEach((b) => {
        b.style.flex = 1;
      });
  }
  stand(ax) {
    const M = this.model;
    if (!M) return;
    const r = ax === 'x' ? new Matrix4().makeRotationX(Math.PI / 2) : new Matrix4().makeRotationY(Math.PI / 2);
    for (const p of M.parts) {
      p.base.premultiply(r);
      p.tryM = null;
    }
    for (const s of M.sprites) {
      s.applyMatrix4(r);
      s.updateMatrix();
      s.userData.box?.applyMatrix4(r);
    }
    M.refresh();
    this.vp.fit(M.box);
    this.section.on && this.section.sync();
  }
  styleCard(a) {
    const M = this.model,
      S = [
        ['edges', 'Solid, outlined'],
        ['plain', 'Solid'],
        ['xray', 'See through'],
        ['lines', 'Line drawing'],
        ['mesh', 'Triangles'],
      ],
      box = h('div');
    const draw = () => {
      clear(box);
      put(box, [
        h(
          'div.styles',
          null,
          S.map(([k, n]) =>
            h(
              'button',
              {
                type: 'button',
                'aria-pressed': String(M.style === k),
                onclick: () => {
                  M.style = k;
                  M.restyle();
                  this.section.on && this.section.sync();
                  draw();
                },
              },
              n,
            ),
          ),
          h(
            'button',
            {
              type: 'button',
              'aria-pressed': String(this.vp.gridOn),
              onclick: () => {
                this.vp.gridOn = !this.vp.gridOn;
                this.vp.invalidate();
                draw();
              },
            },
            'Grid',
          ),
        ),
        h('div.lbl', null, 'Background'),
        h(
          'div.seg',
          null,
          [
            ['dark', 'Dark'],
            ['slate', 'Slate'],
            ['paper', 'Paper'],
          ].map(([k, n]) =>
            h(
              'button',
              {
                type: 'button',
                style: { flex: 1 },
                'aria-pressed': String(this.vp.theme === k),
                onclick: () => {
                  this.vp.setTheme(k);
                  store.set('theme', k);
                  for (const t of this.tabs)
                    if (t.model) {
                      t.model.paper = k === 'paper';
                      t.model.restyle();
                    }
                  draw();
                },
              },
              n,
            ),
          ),
        ),
      ]);
    };
    draw();
    pop(a, () => box);
  }

  // ================= notes =================
  noteForm(q, p, at, old) {
    const inv = p.group.matrixWorld.clone().invert(),
      l = old ? old.l : q.point.clone().applyMatrix4(inv).toArray(),
      t = h('textarea', { placeholder: 'What should be remembered here', 'aria-label': 'Note', autofocus: true });
    if (old) t.value = old.text;
    const save = (c) => {
      const v = t.value.trim();
      if (!v) {
        c();
        return;
      }
      if (old) old.text = v;
      else this.cur.notes.push({ text: v, part: this.model.parts.indexOf(p), name: p.name, l, at: Date.now() });
      this.saveNotes();
      c();
      this.setTool('select', true);
      this.sync();
      this.pins();
    };
    pop(
      { getBoundingClientRect: () => ({ left: at[0], right: at[0], top: at[1], bottom: at[1], width: 0 }) },
      (c) =>
        h(
          'div.noteform',
          null,
          h('b', null, p.name),
          t,
          h(
            'div.row',
            { style: { marginTop: 0 } },
            h('button.small.wide', { type: 'button', onclick: () => c() }, 'Cancel'),
            h(
              'button.small.wide',
              { type: 'button', style: { background: 'var(--axis)', color: '#1b0b04' }, onclick: () => save(c) },
              'Save note',
            ),
          ),
        ),
      { at },
    );
    t.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        save(closePop);
      }
      e.stopPropagation();
      if (e.key === 'Escape') closePop();
    });
    setTimeout(() => t.focus(), 20);
  }
  saveNotes() {
    const P = this.cur,
      f = P.items.find((i) => i.path === P.shown[0]);
    if (f && !P.shared) store.set('notes.' + f.name, P.notes);
  }
  pins() {
    for (const l of this.pinL || []) this.vp.unlabel(l);
    this.pinL = [];
    const M = this.model;
    if (!M || this.mode === 'build') return;
    this.cur.notes.forEach((n, i) => {
      const p = M.parts[n.part]?.name === n.name ? M.parts[n.part] : M.parts.find((q) => q.name === n.name);
      if (!p || !p.shown) return;
      const l = this.vp.label(
        () => p.world(n.l),
        h(
          'button.pin',
          {
            type: 'button',
            title: n.text,
            'aria-label': `Note ${i + 1}, ${n.text}`,
            onclick: (e) => this.noteForm(null, p, [e.clientX, e.clientY], n),
          },
          String(i + 1),
        ),
        { ax: 0, ay: 1, fixed: true },
      );
      this.pinL.push(l);
    });
  }
  noteList(a) {
    const P = this.cur;
    if (!P.notes.length) {
      pop(a, (c) =>
        h(
          'div',
          { style: { width: '250px', display: 'grid', gap: '10px' } },
          h(
            'span',
            { style: { color: 'var(--dim)' } },
            'No notes yet. Pin one to any spot on the model and it stays there.',
          ),
          h(
            'button.small',
            {
              type: 'button',
              onclick: () => {
                c();
                this.setTool('note');
                toast('Click the spot where the note belongs.');
              },
            },
            'Add a note',
          ),
        ),
      );
      return;
    }
    const list = h('div.notes'),
      draw = () => {
        clear(list);
        P.notes.forEach((n, i) =>
          put(list, [
            h(
              'div.nt',
              null,
              h('span.pin', null, i + 1),
              h(
                'button',
                {
                  type: 'button',
                  style: { textAlign: 'left' },
                  onclick: () => {
                    const p = this.model.parts.find((q) => q.name === n.name);
                    if (p) this.zoomTo([p]);
                  },
                },
                h('p', null, n.text),
              ),
              h(
                'button.ib',
                {
                  type: 'button',
                  style: { width: '26px', height: '26px' },
                  'aria-label': 'Delete this note',
                  onclick: () => {
                    P.notes.splice(i, 1);
                    this.saveNotes();
                    this.pins();
                    this.sync();
                    if (P.notes.length) draw();
                    else closePop();
                  },
                },
                icon('trash', 17),
              ),
            ),
          ]),
        );
      };
    draw();
    pop(a, () => list);
  }

  // ================= share =================
  // everything that can leave this window, used by the share card and the menu bar
  shares() {
    const M = this.model,
      V = this.preview.sch && this.preview.view;
    if (!this.cur || (!M && !V)) return {};
    const t = safe(this.cur.title),
      solid = M?.parts.length > 0 && !V;
    return {
      html: () => this.shareHtml(),
      picture: () => {
        const [c, n] = V ? [V.whole(), safe(V.d.title)] : [this.vp.shot(2), t];
        c.toBlob((b) => save(`${n}.png`, b, 'image/png', 'Picture saved.'));
      },
      copy: async () => {
        try {
          const c = V ? V.whole() : this.vp.shot(2, { clear: true });
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Promise((r) => c.toBlob(r)) })]);
          toast('Picture copied.');
        } catch {
          toast('This browser did not allow copying. Save the picture instead.', { bad: true });
        }
      },
      glb: solid && (() => save(`${t}.glb`, glb(M.visible()), 'model/gltf-binary', 'GLB saved.')),
      stl: solid && (() => save(`${t}.stl`, stl(M.visible().map(inPlace)), 'model/stl', 'STL saved.')),
    };
  }
  shareCard(a) {
    const S = this.shares(),
      V = this.preview.sch,
      O = (i, b, s, f) =>
        f &&
        h(
          'button.opt',
          {
            type: 'button',
            onclick: () => {
              closePop();
              f();
            },
          },
          icon(i),
          h('b', null, b),
          h('small', null, s),
        );
    pop(a, () =>
      h(
        'div.card',
        null,
        O(
          'link',
          'One file anyone can open',
          'Saves this project as a web page. It opens in any browser, no app needed.',
          S.html,
        ),
        V
          ? O('camera', 'Picture of the sheet', 'Saves the whole sheet as a sharp PNG.', S.picture)
          : O('camera', 'Picture', 'Saves what you see now as a sharp PNG.', S.picture),
        O(
          'copy',
          'Copy picture',
          V ? 'Puts the whole sheet on the clipboard.' : 'Puts it on the clipboard, without the grid.',
          S.copy,
        ),
        O('cube', 'GLB model', 'For slides, web pages and Blender. Keeps names and colours.', S.glb),
        O('save', 'STL model', 'Every visible part in one mesh, in place.', S.stl),
      ),
    );
  }
  async shareHtml() {
    const P = this.cur,
      M = this.model;
    this.busy(P.title, 'Packing the project');
    await new Promise((r) => setTimeout(r, 40));
    try {
      const g = this.vp.rig.goal,
        docs = M ? M.docs.filter((d) => !d.split).map(strip) : [],
        sheets = await this.sheetsOf();
      const html = await standalone(P.title, {
        title: P.title,
        icon: P.icon,
        source: P.source,
        notes: P.notes,
        docs,
        sheets,
        style: M?.style,
        hidden: M ? M.parts.map((p, i) => (p.hidden ? i : -1)).filter((i) => i >= 0) : [],
        cam: { t: g.t.toArray(), th: g.th, ph: g.ph, d: g.d },
      });
      const n = `${safe(P.title)} viewer.html`,
        b = new Blob([html], { type: 'text/html' });
      this.busy();
      save(n, b, 'text/html', `Saved ${n}, ${bytes(b.size)}.`);
    } catch (e) {
      console.error(e);
      this.busy();
      toast('The project is too big to fold into one file. Hide some parts or save a GLB.', { bad: true });
    }
  }

  // ================= small pieces =================
  kill(o) {
    if (!o) return;
    if (o.free) o.free();
    else if (o.isObject3D) {
      o.removeFromParent();
      o.geometry?.dispose();
      o.material?.dispose();
    } else this.vp.unlabel(o);
  }
  say(t) {
    this.said = t;
    this.droDraw();
  }
  droDraw() {
    const M = this.model,
      e = this.dro;
    if (!M) {
      clear(e);
      return;
    }
    const w = e.dataset.wait;
    clear(e);
    if (this.mode === 'layers' || this.tool === 'measure') {
      put(e, [
        this.xyz &&
          h(
            'div.xyz',
            null,
            ['x', 'y', 'z'].map((k) =>
              h('span', null, h('i', null, k.toUpperCase()), mm(this.xyz[k], units.inch ? 3 : 2)),
            ),
          ),
        h('div', null, h('b', null, this.said || (this.mode === 'layers' ? 'Point at a track' : 'Point at the model'))),
      ]);
      return;
    }
    if (this.xyz && this.over) {
      put(e, [
        h(
          'div.xyz',
          null,
          ['x', 'y', 'z'].map((k) =>
            h('span', null, h('i', null, k.toUpperCase()), mm(this.xyz[k], units.inch ? 3 : 2)),
          ),
        ),
        h('div', null, h('b', null, this.over.name), this.over.info?.value ? ` ${this.over.info.value}` : ''),
      ]);
      return;
    }
    const s = M.raw.getSize(new Vector3()),
      hid = M.parts.filter((p) => p.hidden).length,
      b = M.docs.find((d) => d.board)?.board;
    put(e, [
      w ? h('div', null, w) : null,
      h(
        'div',
        null,
        h('b', null, M.parts.length ? plural(M.parts.length, 'part') : M.pathObj ? 'Toolpath' : 'Drawing'),
        hid ? `, ${hid} hidden` : '',
      ),
      h('div', null, dims(b && M.docs.length === 1 ? [b.w, b.h, b.t] : s.z < 1e-3 ? [s.x, s.y] : [s.x, s.y, s.z])),
    ]);
  }
  makeCube() {
    const F = {
      front: ['Front', 'rotateX(-90deg)', [0, -1, 0], [1, 0, 0], [0, 0, 1]],
      back: ['Back', 'rotateX(-90deg) rotateY(180deg)', [0, 1, 0], [-1, 0, 0], [0, 0, 1]],
      right: ['Right', 'rotateX(-90deg) rotateY(90deg)', [1, 0, 0], [0, 1, 0], [0, 0, 1]],
      left: ['Left', 'rotateX(-90deg) rotateY(-90deg)', [-1, 0, 0], [0, -1, 0], [0, 0, 1]],
      top: ['Top', '', [0, 0, 1], [1, 0, 0], [0, 1, 0]],
      bottom: ['Under', 'rotateX(180deg)', [0, 0, -1], [1, 0, 0], [0, -1, 0]],
    };
    return h(
      'div.cb',
      { 'aria-label': 'Turn the view' },
      Object.values(F).map(([n, tr, N, X, Y]) =>
        h(
          'div',
          { style: { transform: `${tr} translateZ(26px)` } },
          [1, 0, -1].flatMap((y) =>
            [-1, 0, 1].map((x) => {
              const d = [0, 1, 2].map((k) => N[k] + X[k] * x + Y[k] * y);
              return h(
                'button',
                {
                  type: 'button',
                  tabindex: x || y ? -1 : 0,
                  'aria-label': x || y ? 'Corner view' : `${n} view`,
                  onclick: () => {
                    if (!this.model) return;
                    const L = Math.hypot(...d),
                      ph = Math.acos(d[2] / L),
                      th =
                        Math.abs(d[0]) + Math.abs(d[1]) < 1e-6
                          ? d[2] > 0
                            ? -Math.PI / 2
                            : -Math.PI / 2
                          : Math.atan2(d[1], d[0]);
                    this.vp.fit(this.model.bounds(), th, ph);
                  },
                },
                x || y ? '' : n,
              );
            }),
          ),
        ),
      ),
    );
  }
  cube(cam) {
    const q = cam.quaternion,
      m = new Matrix4().makeRotationFromQuaternion(q.clone().invert()),
      e = m.elements;
    this.cubeEl.style.transform = `matrix3d(${[e[0], -e[1], e[2], 0, -e[4], e[5], -e[6], 0, e[8], -e[9], e[10], 0, 0, 0, 0, 1].map((v) => v.toFixed(5)).join()})`;
  }
  // the landing pad on the empty bench
  pad() {
    const s = 100,
      c = 24,
      L = [];
    for (const [x, y] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ])
      L.push(x * s, y * s, 0, x * (s - c), y * s, 0, x * s, y * s, 0, x * s, y * (s - c), 0);
    this.padG = new THREE.Group();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(L), 3));
    import('./view.js').then(({ fatLines }) => {
      this.padL = fatLines(new Float32Array(L), INK.axis, 3, { order: 1 });
      this.padG.add(this.padL);
      this.vp.invalidate();
    });
    this.padF = new THREE.Mesh(
      new THREE.PlaneGeometry(s * 2, s * 2),
      new THREE.MeshBasicMaterial({ color: INK.axis, transparent: true, opacity: 0, depthWrite: false }),
    );
    this.padG.add(this.padF);
    this.vp.over.add(this.padG);
    this.padView();
  }
  padView() {
    // the pad is drawn around the words, whatever the window size
    const r = this.vp.rig,
      th = -Math.PI / 4,
      ph = 0.98,
      S = this.stage.getBoundingClientRect(),
      q = this.startEl.querySelector('.mid')?.getBoundingClientRect(),
      cy = q?.height ? (q.top + q.bottom) / 2 - S.top + 4 : S.height * 0.46,
      H = Math.min(S.height * 0.9, (q?.height || 190) + 176);
    r.center.set(0, 0, 0);
    r.radius = 110;
    let d = 640,
      k = 0;
    for (let i = 0; i < 12; i++) {
      r.flyTo({ t: new Vector3(Math.cos(th) * k, Math.sin(th) * k, 0), th, ph, d }, 0);
      r.apply();
      const a = this.vp.project(new Vector3(-100, 100, 0)),
        b = this.vp.project(new Vector3(100, -100, 0));
      if (!(b.y > a.y)) break;
      k += ((((a.y + b.y) / 2 - cy) * r.perPixel(this.vp.h, d)) / Math.cos(ph)) * 0.9;
      d *= (b.y - a.y) / H;
    }
    this.vp.invalidate();
  }
  padHot(v) {
    if (this.padWas === v || !this.padG.visible) return;
    this.padWas = v;
    const a = this.padG.scale.x,
      b = v ? 1.16 : 1,
      o = this.padF.material.opacity,
      p = v ? 0.13 : 0;
    this.vp.tween(200, (e) => {
      this.padG.scale.setScalar(a + (b - a) * e);
      this.padF.material.opacity = o + (p - o) * e;
    });
    const t = this.startEl.querySelector('h1');
    if (t) t.textContent = v ? 'Let go to open it' : 'Drop a project here';
  }
  async startDraw() {
    const e = clear(this.startEl),
      pick = (dir) => {
        const i = h('input', { type: 'file', multiple: true, style: { display: 'none' } });
        if (dir) i.webkitdirectory = true;
        i.onchange = () => {
          if (i.files.length) this.intake(fromList(i.files));
          i.remove();
        };
        document.body.append(i);
        i.click();
      },
      native = async (kind) => {
        const pkg = await desk.open(kind);
        if (pkg) this.fromDesk(pkg);
      },
      folder = async () => {
        if (desk) return native('folder');
        if (window.showDirectoryPicker) {
          try {
            const d = await showDirectoryPicker({ mode: 'read' });
            this.busy(d.name, 'Looking through the folder');
            const pkg = await fromFolder(d, (n) => this.busyStage(`${n} files so far`));
            this.busy();
            this.intake(pkg);
          } catch (x) {
            this.busy();
            if (x.name !== 'AbortError') pick(true);
          }
        } else pick(true);
      };
    const rec = h('div.recents'),
      samples = [...document.querySelectorAll('script[data-sample]')];
    put(e, [
      h(
        'div.mid',
        null,
        h('h1', null, 'Drop a project here'),
        h('p', null, 'A folder, a zip or a single file'),
        h(
          'div.go3',
          null,
          h('button.bt.pri', { type: 'button', onclick: folder }, icon('folder'), 'Choose a folder'),
          h(
            'button.bt',
            { type: 'button', onclick: () => (desk ? native('files') : pick(false)) },
            icon('file'),
            'Choose files',
          ),
        ),
        samples.length
          ? h(
              'p.try',
              null,
              'or look at a sample, ',
              ...samples.flatMap((s, i) => [
                i ? ' or ' : '',
                h(
                  'button.link',
                  { type: 'button', onclick: () => this.sample(s) },
                  `the ${s.dataset.sample.toLowerCase()}`,
                ),
              ]),
            )
          : null,
        h(
          'p.fine',
          null,
          'Reads STEP, IGES, FreeCAD, STL, 3MF, OBJ, PLY, GLB, FBX, KiCad boards and schematics, Gerber sets, DXF and G code. Files stay on this computer.',
        ),
      ),
      rec,
    ]);
    this.padView();
    const all = desk
      ? (await desk.recents()).filter((r) => r.there).slice(0, 6)
      : ((await store.all('recent')) || []).sort((a, b) => b.at - a.at).slice(0, 4);
    if (this.cur) return;
    clear(rec);
    put(
      rec,
      all.map((r) =>
        h(
          'button.rc',
          { type: 'button', title: r.title, onclick: () => this.reopen(r) },
          r.pic ? h('img', { src: r.pic, alt: '' }) : h('i'),
          h('b', null, r.title),
          h('small', null, ago(r.at)),
        ),
      ),
    );
    if (all.length && !this.cur) this.padView();
  }
  async sample(e) {
    const name = e.dataset.sample,
      files = await openZip(new Ref(`${name}.zip`, { data: unb64(e.textContent.trim()) })),
      one = files.length === 1;
    this.panel.tab = 'parts';
    this.intake({ name: one ? files[0].name : name, files, folder: !one });
  }
  async unzipInto(f) {
    const P = this.cur;
    this.busy(f.name, 'Unpacking');
    let l;
    try {
      l = await openZip(f);
    } catch {
      this.busy();
      toast('That zip could not be unpacked. It may be damaged or locked with a password.', { bad: true });
      return;
    }
    this.busy();
    const pre = f.path.replace(/\.zip$/i, '');
    l.forEach((q) => {
      q.path = `${pre}/${q.path}`;
    });
    const g = groups(l);
    P.files = P.files.filter((q) => q !== f).concat(l);
    P.items = P.items.filter((q) => q !== f).concat(l, g);
    const best = rank([...l, ...g], f.name.replace(/\.zip$/i, ''))[0]?.f;
    P.ranked = rank(P.items, P.title);
    this.sync();
    if (best) this.open(best);
    else toast(`Added ${plural(l.length, 'file')} from the zip.`);
  }
  rethick(t) {
    const f = this.cur.items.find((i) => i.path === this.cur.shown[0]);
    if (!f || !(t > 0)) return;
    this.open(f, { fresh: true, opts: { thickness: t } });
  }
  thumb(p) {
    // small picture of one part
    const key = p.geo._th?.k === (p.color?.getHexString() || '') ? p.geo._th.c : null;
    const c = h('canvas', { width: 104, height: 80 });
    const cx = c.getContext('2d');
    if (key) {
      cx.drawImage(key, 0, 0);
      return c;
    }
    const vp = this.vp,
      r = vp.renderer;
    if (!this.tScene) {
      this.tScene = new THREE.Scene();
      this.tScene.environment = vp.scene.environment;
      this.tScene.environmentIntensity = 0.25;
      const k = new THREE.DirectionalLight('#fff', 1.9);
      k.position.set(-0.5, -0.9, 1.4);
      this.tScene.add(k, new THREE.HemisphereLight('#fff', '#80858a', 0.85));
      this.tCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 100);
      this.tRT = new THREE.WebGLRenderTarget(208, 160, { samples: 4, colorSpace: THREE.SRGBColorSpace });
    }
    const S = this.tScene,
      g = this.model.geom(p.doc, p.gi),
      m = new THREE.MeshStandardMaterial({
        color: p.geo.col ? '#fff' : p.color,
        vertexColors: !!p.geo.col,
        roughness: 0.7,
        metalness: p.metal ? 0.5 : 0,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      }),
      o = new THREE.Mesh(g.mesh, m),
      b = p.geo.box,
      ctr = new Vector3((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2),
      R = p.size / 2 || 1;
    S.add(o);
    let ln = null;
    if (g.line && p.geo.seg.length < 90000) {
      ln = new THREE.LineSegments(
        g.line,
        new THREE.LineBasicMaterial({ color: '#15181a', transparent: true, opacity: 0.7 }),
      );
      S.add(ln);
    }
    const C = this.tCam,
      dir = new Vector3(0.62, -0.92, 0.78).normalize();
    C.up.set(0, 0, 1);
    C.position.copy(ctr).addScaledVector(dir, R * 4);
    C.lookAt(ctr);
    C.updateMatrixWorld();
    const inv = C.matrixWorldInverse,
      v = new Vector3();
    let mx = 1e-6,
      my = 1e-6;
    for (let i = 0; i < 8; i++) {
      v.set(b[i & 1 ? 3 : 0], b[i & 2 ? 4 : 1], b[i & 4 ? 5 : 2]).applyMatrix4(inv);
      mx = Math.max(mx, Math.abs(v.x));
      my = Math.max(my, Math.abs(v.y));
    }
    const f = Math.max(mx / 1.3, my) * 1.1;
    C.top = f;
    C.bottom = -f;
    C.left = -f * 1.3;
    C.right = f * 1.3;
    C.near = 0.01;
    C.far = R * 9;
    C.updateProjectionMatrix();
    const clip = r.localClippingEnabled;
    r.setRenderTarget(this.tRT);
    r.setClearColor(0x23272a, 1);
    r.clear();
    r.render(S, C);
    const px = new Uint8Array(208 * 160 * 4);
    r.readRenderTargetPixels(this.tRT, 0, 0, 208, 160, px);
    r.setRenderTarget(null);
    r.localClippingEnabled = clip;
    S.remove(o);
    if (ln) {
      S.remove(ln);
      ln.material.dispose();
    }
    m.dispose();
    const t = document.createElement('canvas');
    t.width = 208;
    t.height = 160;
    const im = t.getContext('2d').createImageData(208, 160);
    for (let y = 0; y < 160; y++) im.data.set(px.subarray((159 - y) * 832, (160 - y) * 832), y * 832);
    t.getContext('2d').putImageData(im, 0, 0);
    cx.imageSmoothingQuality = 'high';
    cx.drawImage(t, 0, 0, 104, 80);
    p.geo._th = { k: p.color?.getHexString() || '', c };
    return c;
  }
  help(a) {
    const K = [
      ['F', 'Fit in view'],
      ['1 to 7', 'Corner, front, top, right, back, under, left'],
      ['E', 'Pull apart'],
      ['X', 'Cut through'],
      ['V, M, B, N', 'Select, measure, area, note'],
      ['H, I', 'Hide, show only this'],
      ['⇧H', 'Show every part'],
      ['O', 'Perspective or parallel'],
      ['P', 'Side panel'],
      ['← →', 'Build steps'],
      ['Drag', 'Turn around what you grabbed'],
      ['Right drag', 'Slide the view'],
      ['Scroll or pinch', 'Zoom to the pointer'],
      ['Double click', 'Zoom to a part'],
    ];
    const cr = document.getElementById('pv-credits')?.textContent.trim();
    pop(a, () =>
      h(
        'div.help',
        null,
        h('h3', null, 'Keys and mouse'),
        K.map(([k, t]) => h('div', null, h('span', null, t), h('kbd', null, k))),
        h('h3', { style: { marginTop: '12px' } }, 'What it opens'),
        h(
          'p',
          null,
          'STEP, IGES, BREP, FreeCAD, STL, 3MF, OBJ, PLY, GLB, FBX, DAE, WRL, KiCad boards from version 5 on, KiCad schematics from version 6 on, Gerber sets, DXF, G code, zips and whole folders. Pictures, PDFs and text show up as previews.',
        ),
        h(
          'p',
          null,
          `${desk ? 'A' : 'In Chrome, a'} file you edit elsewhere updates here on its own and you can step back to the version before.`,
        ),
        cr ? h('p', { style: { fontSize: '12.5px', color: 'var(--faint)' } }, cr) : null,
      ),
    );
  }
  keys() {
    addEventListener('keydown', (e) => {
      const t = e.target;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && t.type !== 'range') return;
      if (e.key === 'Escape') {
        const v = this.preview.view;
        if (popOpen()) closePop();
        else if (v && (v.sel || v.pin)) v.choose(null);
        else if (this.preview.on) {
          if (!this.preview.only) this.preview.close();
        } else if (this.pickFace) {
          this.pickFace = false;
          this.measure.clearHover();
          this.cursor();
        } else if (this.tool === 'measure' && (this.measure.first || this.measure.done.length)) {
          this.measure.clear();
          this.sync();
        } else if (this.tool !== 'select') this.setTool('select');
        else this.select([]);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'o') {
        if (desk) return; // the menu bar opens files there
        e.preventDefault();
        this.startEl.querySelector('.bt:nth-child(2)')?.click();
        return;
      }
      if (
        this.preview.view &&
        ((e.key === '/' && !e.metaKey) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f'))
      ) {
        e.preventDefault();
        this.findInSheet();
        return;
      }
      if (this.preview.on) {
        if (this.preview.view && e.key.toLowerCase() === 'f' && !e.altKey) this.preview.view.fit();
        if (!/^[pP?]$/.test(e.key)) return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || !this.model) return;
      const k = e.key.toLowerCase();
      if (e.key === ' ') {
        if (t.tagName === 'BUTTON') return;
        e.preventDefault();
        if (this.mode === 'build' && this.build.way === 'steps') this.build.play();
        else this.space = true;
        return;
      }
      if (
        this.mode === 'build' &&
        this.build.way === 'steps' &&
        (e.key === 'ArrowRight' || e.key === 'ArrowLeft') &&
        t.type !== 'range'
      ) {
        this.build.goStep(this.build.step + (e.key === 'ArrowRight' ? 1 : -1), e.key === 'ArrowRight');
        e.preventDefault();
        return;
      }
      if (/^[1-7]$/.test(k)) this.lookFrom(+k - 1);
      else if (k === 'f') this.picked.length ? this.zoomTo(this.picked) : this.reset();
      else if (k === 'e') this.explode();
      else if (k === 'x') this.cut();
      else if (k === 'v') this.setTool('select');
      else if (k === 'm') this.setTool('measure');
      else if (k === 'b') this.setTool('box');
      else if (k === 'n') this.setTool('note');
      else if (k === 'h') e.shiftKey ? this.showAll() : this.picked.length && this.hide(this.picked, true);
      else if (k === 'i') this.picked.length && this.only(this.picked);
      else if (k === 'p') this.side(!this.sideOpen);
      else if (k === 'o') this.parallel();
      else return;
      e.preventDefault();
    });
    addEventListener('keyup', (e) => {
      if (e.key === ' ') this.space = false;
    });
  }
  drops() {
    let depth = 0;
    const S = this.stage,
      files = (e) => [...(e.dataTransfer?.types || [])].includes('Files'),
      zone = (e) => e.target.closest?.('.veil > div');
    let seen = 0,
      beat = 0;
    const off = () => {
        depth = 0;
        clearInterval(beat);
        beat = 0;
        S.classList.remove('over');
        this.padHot(false);
      },
      alive = () => {
        seen = performance.now();
        if (!beat)
          beat = setInterval(() => {
            if (performance.now() - seen > 1100) off();
          }, 250);
      };
    addEventListener('dragenter', (e) => {
      if (!files(e)) return;
      e.preventDefault();
      if (!depth++) {
        clear(this.veil);
        put(
          this.veil,
          this.model
            ? [
                h('div', { data: { z: 'new' } }, 'Open as a new project', h('small', null, 'In its own tab')),
                h('div', { data: { z: 'add' } }, `Add to ${this.cur.title}`, h('small', null, 'Next to what is open')),
              ]
            : [h('div', { data: { z: 'new' } }, 'Drop it')],
        );
        S.classList.add('over');
        this.padHot(true);
      }
    });
    addEventListener('dragover', (e) => {
      if (!files(e)) return;
      e.preventDefault();
      alive();
      e.dataTransfer.dropEffect = 'copy';
      const z = zone(e);
      this.veil.querySelectorAll('div').forEach((d) => d.classList.toggle('hit', d === z));
    });
    addEventListener('dragleave', (e) => {
      if (files(e) && --depth <= 0) off();
    });
    addEventListener('dragend', off);
    // a PDF preview keeps drops to itself, so it lets go while the person is in another window picking files
    const away = () => document.documentElement.toggleAttribute('data-away', !document.hasFocus());
    addEventListener('blur', () => setTimeout(away));
    addEventListener('focus', away);
    addEventListener('drop', async (e) => {
      if (!files(e)) return;
      e.preventDefault();
      const add = zone(e)?.dataset.z === 'add',
        dt = e.dataTransfer;
      off();
      const list =
        desk?.drop([...dt.files])?.then(fromDesk) ||
        fromDrop(dt, (n) => {
          if (n > 40) this.busy('Looking through the folder', `${n} files so far`);
        });
      try {
        const pkg = await list;
        this.busy();
        await this.intake(pkg, add);
      } catch (x) {
        this.busy();
        console.error(x);
        toast('That could not be opened. Try dropping it again.', { bad: true });
      }
    });
  }
}
const ids = new WeakMap();
let gid = 0;
const geomId = (g) => {
  let i = ids.get(g);
  if (!i) ids.set(g, (i = ++gid));
  return i;
};
const mul = (a, b) => new Matrix4().fromArray(a).multiply(new Matrix4().fromArray(b)).toArray();
const strip = (d) => {
  const o = {};
  for (const k in d) if (!['fetching', 'got', 'told', 'boardKey'].includes(k)) o[k] = d[k];
  o.geos = d.geos.map((g) => {
    const q = {};
    for (const k in g) if (k[0] !== '_') q[k] = g[k];
    return q;
  });
  if (d.board)
    o.board = {
      ...d.board,
      layers: d.board.layers.map((l) => {
        const { _g, ...q } = l;
        void _g;
        return q;
      }),
    };
  return o;
};
// many mesh files shown as one kit; parts drawn around their own origin get spread out
function join(docs, name) {
  const o = { name, title: name.replace(/^All \d+ parts (in )?/, ''), format: 'set', geos: [], parts: [], notes: [] };
  for (const d of docs) {
    const b = o.geos.length;
    o.geos.push(...d.geos);
    for (const p of d.parts) o.parts.push({ ...p, geo: p.geo + b, m: p.m.slice() });
    for (const n of d.notes || []) if (!o.notes.includes(n)) o.notes.push(n);
  }
  const own = o.parts.filter((p) => {
    const g = o.geos[p.geo].box,
      s = [g[3] - g[0], g[4] - g[1]],
      c = [p.m[12] + (g[0] + g[3]) / 2, p.m[13] + (g[1] + g[4]) / 2],
      lo = [p.m[12] + g[0], p.m[13] + g[1]];
    return (
      (Math.abs(c[0]) < s[0] * 0.08 + 0.05 && Math.abs(c[1]) < s[1] * 0.08 + 0.05) ||
      (Math.abs(lo[0]) < 0.05 && Math.abs(lo[1]) < 0.05)
    );
  }).length;
  o.kit = own > o.parts.length * 0.55;
  return o;
}
const ago = (t) => {
  const m = (Date.now() - t) / 60000;
  return m < 2
    ? 'Just now'
    : m < 60
      ? `${Math.round(m)} minutes ago`
      : m < 1440
        ? `${plural(Math.round(m / 60), 'hour')} ago`
        : m < 2880
          ? 'Yesterday'
          : `${Math.round(m / 1440)} days ago`;
};
void LOCKED;
globalThis.viewer = new App(document.getElementById('app'));
