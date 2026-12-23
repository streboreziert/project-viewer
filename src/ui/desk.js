// The desktop app gives the page a small bridge to the computer. In a browser there is none and all of this stays off.
import { toast } from './dom.js';

export const desk = globalThis.desk || null;
if (desk) document.documentElement.dataset.desk = desk.platform; // room for the window's own buttons
export const FILES = !desk
  ? ''
  : desk.platform === 'darwin'
    ? 'Finder'
    : desk.platform === 'win32'
      ? 'Explorer'
      : 'Files';

/** Read a file from disk as a web File, with its real date. */
export async function fromDisk(abs, name) {
  const r = await fetch(desk.url(abs));
  if (!r.ok) throw Object.assign(new Error('GONE'), { name: 'NotFoundError' });
  return new File([await r.blob()], name, { lastModified: +r.headers.get('x-time') || 0 });
}

/** Menu commands, projects opened from outside the window, and what the menus need to know. */
export class Desk {
  constructor(app) {
    this.app = app;
    const root = document.documentElement;
    desk.on('open', (pkg) => app.fromDesk(pkg, pkg.add));
    desk.on('walk', (n) => n > 60 && app.busyStage(`${n} files so far`));
    desk.on('window', (w) => root.toggleAttribute('data-full', w.full));
    desk.on('do', (id) => this.run(id));
    addEventListener('focus', () => app.refresh());
    desk.ready();
  }
  get file() {
    const { app } = this,
      P = app.cur;
    if (!P) return null;
    return app.preview.f?.abs || P.items.find((f) => f.path === P.shown[0])?.abs || P.root || null;
  }
  run(id) {
    const { app } = this,
      M = app.model,
      V = app.preview.view,
      share = app.shares?.();
    const on = {
      new: () => app.go(null),
      close: () => (app.cur ? app.close(app.cur) : app.step(-1)),
      reveal: () => this.file && desk.reveal(this.file),
      start: () => this.file && start(this.file),
      find: () => (V ? app.findInSheet() : app.findPart()),
      help: () => app.help(app.helpB),
      fit: () => (V ? V.fit() : M && app.reset()),
      all: () => app.showAll(),
      back: () => app.resetAll(),
      ortho: () => app.parallel(),
      pull: () => app.explode(),
      cut: () => app.cut(),
      side: () => app.side(!app.sideOpen),
      inch: () => app.swapUnits(),
      prev: () => app.step(-1),
      next: () => app.step(1),
      recents: () => !app.cur && app.sync(),
      library: () => app.findLib(true),
      html: share?.html,
      picture: share?.picture,
      copy: share?.copy,
      glb: share?.glb,
      stl: share?.stl,
    }[id];
    if (on) on();
    else if (id.startsWith('mode ')) app.setMode(id.slice(5));
    else if (id.startsWith('from ')) app.lookFrom(+id.slice(5));
    this.tell();
  }
  tell() {
    const { app } = this,
      M = app.model,
      parts = M?.parts.length || 0,
      now = {
        tab: !!app.cur,
        tabs: app.tabs.length,
        model: !!M,
        parts: parts > 0,
        board: !!M?.docs.some((d) => d.board),
        sch: !!app.schOf(),
        sheet: !!app.preview?.sch,
        try: parts > 0 || !!M?.pathObj,
        file: !!this.file,
        pull: !!M && !app.bExp.disabled,
        cut: !!M && !app.bCut.disabled,
        mode: app.preview?.sch ? 'sch' : M ? app.mode : '',
        isOrtho: !!app.vp?.rig.ortho,
        isPulled: !!app.cur?.exOn,
        isCut: !!app.section?.on,
        isSide: app.sideOpen,
        isInch: app.inches,
      },
      key = JSON.stringify(now);
    if (key === this.last) return;
    this.last = key;
    desk.tell(now);
  }
}

export async function start(abs) {
  const wrong = await desk.start(abs);
  if (wrong) toast('No other program opens this file.', { bad: true });
}
