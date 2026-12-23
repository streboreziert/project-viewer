// The real app in a real window: open a project, look at it, save from it, and check that it stays inside its bounds.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { _electron } from 'playwright-core';
import * as made from './made.mjs';

const root = path.join(import.meta.dirname, '..');
const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'viewer-')));
const at = (...p) => path.join(temp, ...p);
const project = at('Night light');
const packed = process.env.PACKED; // test a finished app instead of the source
const block = made.box([0, 0, 0], [20, 12, 5]);

let app;
let page;
let flat; // a machine without 3D graphics, as GitHub's Intel Macs are
const wrong = [];
const run = (f, a) => page.evaluate(f, a);
const until = (f, a) => page.waitForFunction(f, a, { timeout: 90000 });
const settled = (title) =>
  until((t) => globalThis.viewer?.cur?.title === t && viewer.model && !viewer.loadEl && !viewer.vp.ticks.size, title);
/** How big the open model is, in millimetres. */
const size = () => run(() => viewer.model.box.max.clone().sub(viewer.model.box.min).toArray());
const menu = (id) => app.evaluate(({ Menu }, i) => Menu.getApplicationMenu().getMenuItemById(i).click(), id);
const item = (id) =>
  app.evaluate(({ Menu }, i) => {
    const m = Menu.getApplicationMenu().getMenuItemById(i);
    return { enabled: m.enabled, checked: m.checked };
  }, id);
/** The next open or save panel answers with this path instead of showing. */
const answer = (kind, file) =>
  app.evaluate(
    ({ dialog }, [k, p]) => {
      if (k === 'open') dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] });
      else dialog.showSaveDialog = async () => ({ canceled: false, filePath: p });
    },
    [kind, file],
  );

/** A test that needs the 3D view. */
const solid = (name, f) => test(name, (t) => (flat ? t.skip('no 3D graphics on this machine') : f()));

before(async () => {
  fs.cpSync(path.join(root, 'samples/Night light'), project, { recursive: true });
  // a library with one part in it, the way KiCad lays them out
  const parts = at('kicad', '3dmodels', 'Resistor_SMD.3dshapes');
  fs.mkdirSync(parts, { recursive: true });
  fs.writeFileSync(path.join(parts, 'R_0603_1608Metric.wrl'), made.wrl(made.box([-0.8, -0.4, 0], [0.8, 0.4, 0.45])));
  app = await _electron.launch({
    executablePath: packed || createRequire(import.meta.url)('electron'),
    args: [
      ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
      `--user-data-dir=${at('user')}`,
      ...(packed ? [] : [root]),
      project,
    ],
    env: { ...process.env, KICAD9_3DMODEL_DIR: at('kicad', '3dmodels') },
    timeout: 90000,
  });
  page = await app.firstWindow();
  page.on('pageerror', (e) => wrong.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && wrong.push(m.text()));
  await until(() => globalThis.viewer);
  flat = await run(() => !viewer.vp);
  assert.ok(!flat || process.platform === 'darwin', 'there are no 3D graphics here');
});
after(async () => {
  await app?.close();
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
});

solid('opens the folder it was started with', async () => {
  await settled('Night light');
  const now = await run(() => ({
    parts: viewer.model.parts.length,
    files: viewer.cur.files.map((f) => f.path).sort(),
    root: viewer.cur.root,
  }));
  assert.equal(now.parts, 17);
  assert.equal(now.root, project);
  assert.deepEqual(now.files, [
    'Night light.kicad_pcb',
    'Night light.kicad_pro',
    'Night light.kicad_sch',
    'firmware/main.c',
  ]);
});

solid('takes real parts from the KiCad library by itself', async () => {
  await until(() => viewer.model.parts.filter((p) => /^R\d/.test(p.name)).every((p) => !p.d.guess));
  assert.equal(await run(() => viewer.model.parts.find((p) => p.name === 'U1').d.guess), true);
});

solid('menus follow what is open', async () => {
  assert.deepEqual(await item('mode sch'), { enabled: true, checked: false });
  assert.deepEqual(await item('mode view'), { enabled: true, checked: true });
  assert.equal((await item('prev')).enabled, false);
  await menu('new');
  await until(() => !viewer.cur);
  assert.equal((await item('prev')).enabled, true);
  await menu('close');
  await settled('Night light');
});

test('the menu leaves plain letters to the page', async () => {
  const loose = await app.evaluate(({ Menu }) => {
    const all = (m) => m.items.flatMap((i) => (i.submenu ? all(i.submenu) : [i]));
    return all(Menu.getApplicationMenu())
      .filter((i) => i.accelerator && !/Cmd|Command|Ctrl|Control|Alt|^F\d+$/.test(i.accelerator))
      .map((i) => [i.label, i.registerAccelerator]);
  });
  if (process.platform === 'darwin') assert.deepEqual(loose, []);
  else assert.ok(loose.length > 5 && loose.every(([, taken]) => !taken));
});

solid('the schematic agrees with the netlist from KiCad', async () => {
  await menu('mode sch');
  await until(() => viewer.preview.view);
  const nets = await run(() => {
    const v = viewer.preview.view;
    const all = v.nets();
    const ids = new Map();
    const out = {};
    v.d.pins.forEach((p, i) => {
      const n = all.pin(i);
      if (!ids.has(n)) ids.set(n, ids.size);
      out[`${p[4]}.${p[2]}`] = ids.get(n);
    });
    return out;
  });
  const groups = Object.values(made.NETS).map((l) => l.split(' ').map((q) => nets[q]));
  for (const g of groups) assert.equal(new Set(g).size, 1);
  assert.equal(new Set(groups.map((g) => g[0])).size, groups.length);
  assert.equal((await item('mode sch')).checked, true);
  await menu('mode view');
  await until(() => !viewer.preview.view);
});

test('reads only what was opened and never the network', async () => {
  const secret = at('secret.txt');
  fs.writeFileSync(secret, 'private');
  const got = await run(
    async ([p, inside]) => [
      (await fetch(desk.url(p))).status,
      (await fetch(desk.url(`${inside}/../secret.txt`))).status,
      await desk.stat(p),
      (await fetch(desk.url(`${inside}/firmware/main.c`))).status,
      await fetch('https://example.com').then(
        () => 'reached',
        () => 'blocked',
      ),
      typeof require,
    ],
    [secret, project],
  );
  // without 3D graphics the project was never opened, so nothing in it can be read either
  assert.deepEqual(got, [404, 404, null, flat ? 404 : 200, 'blocked', 'undefined']);
});

solid('sees files that come and go in the folder', async () => {
  fs.writeFileSync(path.join(project, 'knob.stl'), made.stl(block));
  fs.rmSync(path.join(project, 'firmware'), { recursive: true });
  await run(() => dispatchEvent(new Event('focus')));
  await until(
    () => viewer.cur.files.some((f) => f.name === 'knob.stl') && !viewer.cur.files.some((f) => f.name === 'main.c'),
  );
});

solid('saves the board as STL and opens it again', async () => {
  const out = at('board.stl');
  await answer('save', out);
  await menu('stl');
  await assert.doesNotReject(async () => {
    for (let i = 0; !fs.existsSync(out) || !fs.statSync(out).size; i++) {
      if (i > 100) throw new Error('nothing was saved');
      await page.waitForTimeout(100);
    }
  });
  await answer('open', out);
  await run(() => viewer.go(null));
  await page.getByRole('button', { name: 'Choose files' }).click();
  await settled('board');
  const [w, d] = await size();
  assert.ok(Math.abs(w - 52) < 1.5 && Math.abs(d - 52) < 1.5, `${w} by ${d}`);
});

solid('a changed file shows as a new version', async () => {
  const part = at('part.stl');
  fs.writeFileSync(part, made.stl(block));
  await app.evaluate(({ app: a }, p) => a.emit('open-file', { preventDefault() {} }, p), part);
  await settled('part');
  await page.waitForTimeout(1200);
  fs.writeFileSync(part, made.stl(made.box([0, 0, 0], [40, 12, 5])));
  await until(() => viewer.cur.versions.length === 2);
  assert.ok(Math.abs((await size())[0] - 40) < 0.01);
});

solid('a second start hands its project to this window', async () => {
  await app.evaluate(
    ({ app: a }, [bin, p]) => a.emit('second-instance', {}, [bin, '--flag', p], '/'),
    [process.execPath, path.join(root, 'test/files/Night light gerbers.zip')],
  );
  await settled('Night light gerbers');
  assert.equal(await run(() => viewer.model.docs[0].board.layers.length), 8);
  assert.equal(await run(() => viewer.tabs.length), 4);
});

solid('both samples open from the start page', async () => {
  for (const [button, title, parts] of [
    ['the night light', 'Night light', 17],
    ['the coil winder', 'Coil winder', 24],
  ]) {
    await run(() => viewer.go(null));
    await page.getByRole('button', { name: button }).click();
    await settled(title);
    assert.equal(await run(() => viewer.model.parts.length), parts);
  }
});

solid('remembers projects and nothing went wrong on the way', async () => {
  const recent = await run(() => desk.recents());
  assert.ok(recent.some((r) => r.root === project && r.there));
  assert.ok(recent.some((r) => r.root === at('part.stl')));
  assert.deepEqual(
    wrong.filter((w) => !/status of 404|ERR_BLOCKED|Content Security Policy/.test(w)),
    [],
  );
});
