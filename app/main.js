// Project Viewer for the desktop. This side opens the window, owns the menus and hands files to the page.
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, protocol, session, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { look, Rooms, stat } from './disk.js';
import { findLibrary, findModel } from './kicad.js';
import { applyState, buildMenu, showRecents } from './menu.js';
import { State } from './state.js';

const mac = process.platform === 'darwin';
const here = path.dirname(fileURLToPath(import.meta.url));
const PAGE = 'viewer://app/';
const RUNS =
  /\.(app|command|tool|terminal|workflow|scpt|pkg|dmg|sh|bash|zsh|py|pl|rb|js|mjs|jar|exe|com|scr|pif|msi|msix|bat|cmd|ps1|vbs|wsf|hta|reg|lnk|url|desktop|appimage|run|deb|rpm)$/i;
const ICON = path.join(here, '../assets/icon.png');

// the page is the only thing that ever runs in here, so drawing on the processor is fine when there is no graphics chip
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
nativeTheme.themeSource = 'dark';
protocol.registerSchemesAsPrivileged([
  { scheme: 'viewer', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

const rooms = new Rooms();
let state = null;
let win = null;
let menu = null;
let library = null; // KiCad's 3D models
let page = {}; // what the page last said is open
let awake = false; // the page listens
let quitting = false;

// ---- opening files from Finder, the Dock, the command line and the menus ----
let waiting = [];
let timer = null;
function queue(paths) {
  waiting.push(...paths);
  if (!awake) return;
  clearTimeout(timer);
  timer = setTimeout(flush, 120); // a few files opened together arrive one by one and belong together
}
async function flush() {
  if (!waiting.length || !win) return;
  const list = waiting;
  waiting = [];
  await hand(list);
}
async function hand(paths, add) {
  show();
  const pkg = await look(paths, rooms, walked);
  win?.webContents.send('open', { ...pkg, add: !!add });
}
const walked = (n) => win?.webContents.send('walk', n);
const fromArgs = (argv, cwd) =>
  argv
    .slice(1)
    .filter((a) => !a.startsWith('-'))
    .map((a) => path.resolve(cwd, a))
    .filter((p) => p !== app.getAppPath() && fs.existsSync(p));

function show() {
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

async function pick(kind) {
  const files = 'openFile';
  const folder = 'openDirectory';
  const r = await dialog.showOpenDialog(win, {
    properties: [
      ...(kind === 'any' ? [files, folder] : [kind === 'folder' ? folder : files]),
      ...(kind === 'folder' ? [] : ['multiSelections']),
    ],
    message: kind === 'folder' ? 'Choose a project folder' : 'Choose a project',
  });
  return r.canceled ? [] : r.filePaths;
}

const act = {
  open: async (kind, add) => {
    show();
    const paths = await pick(kind);
    if (paths.length) await hand(paths, add);
  },
  again: (root) => (fs.existsSync(root) ? hand([root]) : gone(root)),
  forget: () => {
    state.forget();
    app.clearRecentDocuments();
    menus();
    win?.webContents.send('do', 'recents');
  },
  full: () => win?.setFullScreen(!win.isFullScreen()),
  close: () => (page.tabs ? win?.webContents.send('do', 'close') : win?.close()),
  library: async () => {
    show();
    const r = await dialog.showOpenDialog(win, {
      properties: ['openDirectory'],
      message: 'Choose the folder with KiCad’s 3D models',
    });
    if (r.canceled) return;
    state.set('library', r.filePaths[0]);
    win.webContents.send('do', 'library');
  },
};
function gone(root) {
  state.forget(root);
  menus();
  win?.webContents.send('do', 'recents');
  dialog.showMessageBox(win, { type: 'info', message: `${path.basename(root)} is not there any more.`, detail: root });
}

function menus() {
  if (menu && mac) return showRecents(menu, state.data.recents.slice(0, 10), act.again);
  const send = (id) => {
    win?.webContents.send('do', id);
    setImmediate(() => applyState(menu, page)); // a click flips a tick by itself, the page decides what is true
  };
  menu = buildMenu({ send, act });
  showRecents(menu, state.data.recents.slice(0, 10), act.again);
  Menu.setApplicationMenu(menu);
  applyState(menu, page);
}

// ---- the window ----
function createWindow() {
  const last = state.data.window || {};
  awake = false;
  win = new BrowserWindow({
    width: last.width || 1360,
    height: last.height || 860,
    x: last.x,
    y: last.y,
    minWidth: 480,
    minHeight: 420,
    show: false,
    title: 'Project Viewer',
    icon: mac ? undefined : ICON,
    backgroundColor: '#0f1011',
    titleBarStyle: mac ? 'hiddenInset' : process.platform === 'win32' ? 'hidden' : 'default',
    trafficLightPosition: { x: 14, y: 13 },
    titleBarOverlay: process.platform === 'win32' ? { color: '#18191a', symbolColor: '#a9aca8', height: 40 } : false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      plugins: true, // the PDF preview
    },
  });
  if (last.big) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.on('close', (e) => {
    state.set('window', { ...win.getNormalBounds(), big: win.isMaximized() });
    if (!mac || quitting) return;
    // on a Mac the red button puts the window away and keeps the projects open
    e.preventDefault();
    if (!win.isFullScreen()) win.hide();
    else {
      win.once('leave-full-screen', () => win.hide());
      win.setFullScreen(false);
    }
  });
  win.on('closed', () => {
    win = null;
    awake = false;
  });
  const size = () => win.webContents.send('window', { full: win.isFullScreen() });
  win.on('enter-full-screen', size);
  win.on('leave-full-screen', size);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== PAGE) e.preventDefault();
  });
  win.webContents.on('render-process-gone', async (_, why) => {
    if (quitting || why.reason === 'clean-exit') return;
    awake = false;
    page = {};
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      message: 'The viewer stopped.',
      detail: why.reason === 'oom' ? 'The project needed more memory than there is.' : 'Open it again to carry on.',
      buttons: ['Open again', 'Quit'],
    });
    if (response === 0) win?.reload();
    else app.quit();
  });
  win.loadURL(PAGE);
}

// ---- what the page is made of, and the files it may read ----
const RULES = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' blob:", // everything is inside the one page, nothing comes from outside
  'worker-src blob:',
  "style-src 'unsafe-inline'",
  'img-src blob: data:',
  'font-src data:',
  "connect-src 'self' blob: data:",
  'frame-src blob:',
  'object-src blob:',
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

async function serve(req) {
  const u = new URL(req.url);
  if (u.host !== 'app') return new Response(null, { status: 404 });
  if (u.pathname === '/') {
    const html = await fs.promises.readFile(path.join(here, '../dist/viewer.html'));
    return new Response(html, {
      headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': RULES },
    });
  }
  if (u.pathname === '/disk') {
    const p = u.searchParams.get('p');
    const s = rooms.holds(p) ? await stat(p) : null;
    if (!s || s.dir) return new Response(null, { status: 404 });
    if (!s.size) return new Response(new Uint8Array(0), { headers: { 'x-time': String(s.time) } });
    return new Response(Readable.toWeb(fs.createReadStream(p, { highWaterMark: 1 << 20 })), {
      headers: {
        'content-type': 'application/octet-stream',
        'content-length': String(s.size),
        'x-time': String(s.time),
      },
    });
  }
  return new Response(null, { status: 404 });
}

// ---- questions from the page ----
const answer = (name, f) =>
  ipcMain.handle(name, (e, ...args) => {
    if (e.senderFrame?.url !== PAGE) throw new Error('Not the viewer');
    return f(...args);
  });

function answers() {
  answer('look', (paths) =>
    look(
      paths.filter((p) => typeof p === 'string' && path.isAbsolute(p)),
      rooms,
      walked,
    ),
  );
  answer('open', async (kind) => {
    const paths = await pick(kind === 'folder' ? 'folder' : mac ? 'any' : 'files');
    return paths.length ? look(paths, rooms, walked) : null;
  });
  answer('again', (root) =>
    state.data.recents.some((r) => r.root === root) || rooms.holds(root) ? look([root], rooms) : null,
  );
  answer('stat', (p) => (rooms.holds(p) ? stat(p) : null));
  answer('library', async () => {
    library = await findLibrary(state.data.library);
    return library;
  });
  answer('set-library', async (p) => {
    if (!rooms.holds(p)) return;
    library = p;
    state.set('library', p);
  });
  answer('model', async (ref, board) => {
    const p = await findModel(ref, rooms.holds(board) ? board : null, library);
    if (p) rooms.add(p);
    return p;
  });
  answer('recents', () => state.data.recents.map((r) => ({ ...r, there: fs.existsSync(r.root) })));
  answer('remember', ({ root, title, pic }) => {
    if (!rooms.holds(root)) return;
    state.remember({
      root,
      title: String(title).slice(0, 120),
      pic: /^data:image\/jpeg;base64,/.test(pic) ? pic : null,
    });
    app.addRecentDocument(root);
    menus();
  });
  answer('forget', (root) => {
    state.forget(root);
    menus();
  });
  answer('save', async (name, bytes) => {
    const file = path.basename(String(name)) || 'file';
    const start = mac ? file : path.join(state.data.folder || app.getPath('downloads'), file);
    const r = await dialog.showSaveDialog(win, { defaultPath: start, showsTagField: false });
    if (r.canceled || !r.filePath) return null;
    await fs.promises.writeFile(r.filePath, new Uint8Array(bytes));
    rooms.add(r.filePath);
    state.set('folder', path.dirname(r.filePath));
    return r.filePath;
  });
  answer('reveal', (p) => {
    if (rooms.holds(p)) shell.showItemInFolder(p);
  });
  answer('start', async (p) => {
    const s = rooms.holds(p) ? await stat(p) : null;
    if (!s) return 'Not open here';
    if (!RUNS.test(p) && (s.dir || path.extname(p))) return shell.openPath(p);
    shell.showItemInFolder(p); // a program inside a project is shown, never started
    return '';
  });
  answer('full', () => act.full());
  answer('menu', () => menu.popup({ window: win, x: 8, y: 40 })); // right under its button
  ipcMain.on('tell', (e, s) => {
    if (e.senderFrame?.url !== PAGE) return;
    page = s;
    applyState(menu, page);
  });
  ipcMain.on('ready', () => {
    awake = true;
    flush();
  });
}

// ---- starting and stopping ----
app.on('open-file', (e, p) => {
  e.preventDefault();
  queue([p]);
});
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_, argv, cwd) => {
    show();
    queue(fromArgs(argv, cwd));
  });
  app.whenReady().then(() => {
    state = new State(app.getPath('userData'));
    app.setAboutPanelOptions({
      applicationName: 'Project Viewer',
      applicationVersion: app.getVersion(),
      version: '',
      copyright: 'Made by Roberts Treize. MIT license.',
      website: 'https://github.com/streboreziert/project-viewer',
      iconPath: ICON,
    });
    protocol.handle('viewer', serve);
    // nothing in here talks to the network, not even for spelling dictionaries
    session.defaultSession.setSpellCheckerLanguages([]);
    session.defaultSession.setSpellCheckerEnabled(false);
    session.defaultSession.webRequest.onBeforeRequest((d, go) =>
      go({ cancel: !/^(viewer|blob|data|devtools|chrome|chrome-extension):/.test(d.url) }),
    );
    session.defaultSession.setPermissionRequestHandler((_, what, go) =>
      go(what === 'clipboard-sanitized-write' || what === 'fullscreen'),
    );
    answers();
    menus();
    waiting.push(...fromArgs(process.argv, process.cwd()));
    createWindow();
    app.on('activate', show);
  });
  app.on('before-quit', () => {
    quitting = true;
  });
  app.on('will-quit', () => state?.flush());
  app.on('window-all-closed', () => app.quit());
}
