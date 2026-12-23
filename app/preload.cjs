// The only door between the page and the computer. Everything the page can ask for is listed here.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const ask = (name, ...args) => ipcRenderer.invoke(name, ...args);

contextBridge.exposeInMainWorld('desk', {
  platform: process.platform,
  // opening
  drop: (files) => {
    const paths = files.map((f) => webUtils.getPathForFile(f)).filter(Boolean);
    return paths.length === files.length && paths.length ? ask('look', paths) : null;
  },
  open: (kind) => ask('open', kind),
  again: (root) => ask('again', root),
  // reading, inside what was opened
  url: (abs) => `viewer://app/disk?p=${encodeURIComponent(abs)}`,
  stat: (abs) => ask('stat', abs),
  // boards
  library: () => ask('library'),
  setLibrary: (abs) => ask('set-library', abs),
  model: (ref, board) => ask('model', ref, board),
  // recent projects
  recents: () => ask('recents'),
  remember: (entry) => ask('remember', entry),
  forget: (root) => ask('forget', root),
  // the rest of the computer
  save: (name, bytes) => ask('save', name, bytes),
  reveal: (abs) => ask('reveal', abs),
  start: (abs) => ask('start', abs),
  full: () => ask('full'),
  menu: () => ask('menu'),
  tell: (state) => ipcRenderer.send('tell', state),
  ready: () => ipcRenderer.send('ready'),
  // news from the app: a project to open, a menu command, a change of the window
  on: (name, f) => {
    if (['open', 'do', 'window', 'walk'].includes(name)) ipcRenderer.on(name, (_, v) => f(v));
  },
});
