// The menu bar. Every item either talks to the page through send(id) or to the app through act.
import { app, Menu, MenuItem, shell } from 'electron';

const mac = process.platform === 'darwin';
const FILES = mac ? 'Finder' : process.platform === 'win32' ? 'Explorer' : 'Files';
const HOME = 'https://github.com/streboreziert/project-viewer';

/** When an item can be used, by what the page says is open. */
const WHEN = {
  add: (s) => s.tab && s.model,
  html: (s) => s.model || s.sheet,
  picture: (s) => s.model || s.sheet,
  copy: (s) => s.model || s.sheet,
  glb: (s) => s.parts,
  stl: (s) => s.parts,
  reveal: (s) => s.file,
  start: (s) => s.file,
  fit: (s) => s.model || s.sheet,
  views: (s) => s.model && !s.sheet,
  ortho: (s) => s.model && !s.sheet,
  pull: (s) => s.pull && !s.sheet,
  cut: (s) => s.cut && !s.sheet,
  all: (s) => s.parts && !s.sheet,
  back: (s) => s.model && !s.sheet,
  side: (s) => s.tab,
  'mode view': (s) => s.model,
  'mode try': (s) => s.try,
  'mode build': (s) => s.parts,
  'mode layers': (s) => s.board,
  'mode sch': (s) => s.sch,
  prev: (s) => s.tabs > (s.tab ? 1 : 0),
  next: (s) => s.tabs > (s.tab ? 1 : 0),
};
const TICK = {
  ortho: (s) => s.isOrtho,
  pull: (s) => s.isPulled,
  cut: (s) => s.isCut,
  side: (s) => s.isSide,
  inch: (s) => s.isInch,
  'mode view': (s) => s.mode === 'view',
  'mode try': (s) => s.mode === 'try',
  'mode build': (s) => s.mode === 'build',
  'mode layers': (s) => s.mode === 'layers',
  'mode sch': (s) => s.mode === 'sch',
};

export function buildMenu({ send, act }) {
  const item = (id, label, accelerator, more = {}) => ({ id, label, accelerator, click: () => send(id), ...more });
  // Single letters belong to the page, the menu only shows them. A Mac would take them away even from
  // somebody typing in a search field, so there they are left out and show when the pointer rests on the item.
  const key = (id, label, letter, more = {}) =>
    mac
      ? item(id, label, undefined, { toolTip: `Press ${letter.replace('+', ' and ')}`, ...more })
      : item(id, label, letter, { registerAccelerator: false, ...more });
  const line = { type: 'separator' };

  return Menu.buildFromTemplate([
    ...(mac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { label: 'Look for a New Version', click: () => shell.openExternal(`${HOME}/releases`) },
              line,
              { role: 'services' },
              line,
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              line,
              { role: 'quit' },
            ],
          },
        ]
      : []),
    {
      label: '&File',
      submenu: [
        item('new', 'New Tab', 'CmdOrCtrl+T'),
        {
          label: mac ? 'Open…' : 'Open Files…',
          accelerator: 'CmdOrCtrl+O',
          click: () => act.open(mac ? 'any' : 'files'),
        },
        ...(mac ? [] : [{ label: 'Open Folder…', accelerator: 'CmdOrCtrl+Shift+O', click: () => act.open('folder') }]),
        {
          id: 'recent',
          label: 'Open Recent',
          submenu: [{ id: 'clear', label: 'Clear Menu', click: () => act.forget() }],
        },
        {
          id: 'add',
          label: 'Add to This Project…',
          accelerator: 'Alt+CmdOrCtrl+O',
          click: () => act.open(mac ? 'any' : 'files', true),
        },
        line,
        item('close', 'Close Tab', 'CmdOrCtrl+W', { click: () => act.close() }),
        line,
        {
          label: 'Export',
          submenu: [
            item('html', 'One File Anyone Can Open…'),
            item('picture', 'Picture…', 'CmdOrCtrl+Shift+S'),
            item('glb', 'GLB Model…'),
            item('stl', 'STL Model…'),
          ],
        },
        line,
        item('reveal', `Show in ${FILES}`, 'Alt+CmdOrCtrl+R'),
        item('start', 'Open in Its Own Program'),
        ...(mac ? [] : [line, { role: 'quit' }]),
      ],
    },
    {
      label: '&Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        line,
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
        line,
        item('copy', 'Copy Picture', 'CmdOrCtrl+Shift+C'),
        item('find', 'Find', 'CmdOrCtrl+F'),
      ],
    },
    {
      label: '&View',
      submenu: [
        key('fit', 'Fit in View', 'F'),
        {
          id: 'views',
          label: 'Look From',
          submenu: ['Corner', 'Front', 'Top', 'Right', 'Back', 'Under', 'Left'].map((n, i) =>
            key(`from ${i}`, n, String(i + 1)),
          ),
        },
        key('ortho', 'Parallel View', 'O', { type: 'checkbox' }),
        line,
        key('pull', 'Pull Apart', 'E', { type: 'checkbox' }),
        key('cut', 'Cut Through', 'X', { type: 'checkbox' }),
        key('all', 'Show Every Part', 'Shift+H'),
        item('back', 'Put Everything Back'),
        line,
        key('side', 'Side Panel', 'P', { type: 'checkbox' }),
        item('inch', 'Inches', undefined, { type: 'checkbox' }),
        line,
        { role: 'togglefullscreen' },
        ...(app.isPackaged ? [] : [line, { role: 'reload' }, { role: 'toggleDevTools' }]),
      ],
    },
    {
      label: '&Mode',
      submenu: [
        ['view', 'View'],
        ['try', 'Try It'],
        ['build', 'Build It'],
        ['layers', 'Layers'],
        ['sch', 'Schematic'],
      ].map(([k, n], i) => item(`mode ${k}`, n, `CmdOrCtrl+${i + 1}`, { type: 'checkbox' })),
    },
    {
      label: '&Window',
      role: 'window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        line,
        item('prev', 'Show Previous Tab', 'Ctrl+Shift+Tab'),
        item('next', 'Show Next Tab', 'Ctrl+Tab'),
        ...(mac ? [line, { role: 'front' }] : []),
      ],
    },
    {
      role: 'help',
      submenu: [
        item('help', 'Keys and Formats'),
        { label: 'Choose KiCad’s 3D Models…', click: () => act.library() },
        line,
        { label: 'Project Page', click: () => shell.openExternal(HOME) },
        { label: 'Report a Problem', click: () => shell.openExternal(`${HOME}/issues`) },
        ...(mac
          ? []
          : [
              line,
              { label: 'Look for a New Version', click: () => shell.openExternal(`${HOME}/releases`) },
              { role: 'about' },
            ]),
      ],
    },
  ]);
}

/**
 * Lists the recent projects in the menu that is already there. A Mac adds a second full screen item
 * whenever an app sets a new menu, so this one is set once and only changed from then on.
 */
export function showRecents(menu, recents, again) {
  const list = menu.getMenuItemById('recent').submenu;
  const key = JSON.stringify(recents.map((r) => [r.root, r.title]));
  if (list.shown === key) return;
  list.shown = key;
  const clear = menu.getMenuItemById('clear');
  for (const i of list.items) if (i !== clear) i.visible = false; // items cannot be taken out again
  clear.enabled = recents.length > 0;
  if (!recents.length) return;
  const items = recents.map((r) => ({ label: r.title, toolTip: r.root, click: () => again(r.root) }));
  [...items, { type: 'separator' }].forEach((i, n) => list.insert(n, new MenuItem(i)));
}

export function applyState(menu, s) {
  for (const id in WHEN) {
    const m = menu.getMenuItemById(id);
    if (m) m.enabled = !!WHEN[id](s);
  }
  for (const id in TICK) {
    const m = menu.getMenuItemById(id);
    if (m) m.checked = !!TICK[id](s);
  }
}
