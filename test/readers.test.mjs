// The file readers, without a window: what comes out has to have the size, volume and connections that went in.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { before, describe, test } from 'node:test';
import { gzipSync } from 'fflate';
import { handle } from '../src/worker/index.js';
import * as made from './made.mjs';

const root = path.join(import.meta.dirname, '..');
const file = (...p) => new Uint8Array(fs.readFileSync(path.join(root, ...p)));
const ask = (m) =>
  new Promise((done, fail) =>
    handle({ id: 1, ...m }, (r) => ('ok' in r ? done(r.ok) : 'error' in r ? fail(new Error(r.error)) : null)),
  );
const read = (format, bytes, more) => ask({ op: 'parse', format, name: `test.${format}`, bytes, opts: {}, ...more });

const near = (a, b, off = 0.01) => assert.ok(Math.abs(a - b) <= off, `${a} should be close to ${b}`);
const volume = (doc) => doc.parts.reduce((s, p) => s + doc.geos[p.geo].vol, 0);
/** The box around a whole model, each part where it is placed. */
function around(doc) {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const { m, geo } of doc.parts) {
    const { pos } = doc.geos[geo];
    for (let i = 0; i < pos.length; i += 3)
      for (let a = 0; a < 3; a++) {
        const v = m[a] * pos[i] + m[4 + a] * pos[i + 1] + m[8 + a] * pos[i + 2] + m[12 + a];
        lo[a] = Math.min(lo[a], v);
        hi[a] = Math.max(hi[a], v);
      }
  }
  return hi.map((v, a) => v - lo[a]);
}
const sized = (doc, want, off) => around(doc).forEach((v, a) => near(v, want[a], off));

const block = made.box([0, 0, 0], [20, 12, 5]);

before(async () => {
  // the CAD kernel looks for these when there is no browser around it
  Object.assign(globalThis, { require: createRequire(import.meta.url), __dirname: root, __filename: root });
  const kernel = 'node_modules/occt-import-js/dist/occt-import-js';
  await ask({ op: 'init', js: fs.readFileSync(path.join(root, `${kernel}.js`), 'utf8'), wasm: file(`${kernel}.wasm`) });
});

describe('meshes', () => {
  for (const [name, bytes] of [
    ['binary STL', made.stl(block)],
    ['text STL', made.stlText(block)],
    ['PLY', made.ply(block)],
  ])
    test(name, async () => {
      const doc = await read(name.split(' ').at(-1).toLowerCase(), bytes);
      assert.equal(doc.parts.length, 1);
      sized(doc, [20, 12, 5]);
      near(volume(doc), 1200);
      assert.equal(doc.geos[0].closed, true);
    });
  test('OBJ keeps its objects apart', async () => {
    const doc = await read('obj', made.obj({ lid: block, base: made.box([0, 0, -9], [20, 12, -1]) }));
    assert.deepEqual(doc.parts.map((p) => p.name).sort(), ['base', 'lid']);
    near(volume(doc), 1200 + 1920);
  });
  test('3MF places one shape twice', async () => {
    const doc = await read('3mf', made.threeMf(block));
    assert.equal(doc.parts.length, 2);
    assert.equal(doc.geos.length, 1);
    sized(doc, [50, 12, 5]);
  });
  test('VRML in KiCad units', async () => {
    const geo = await ask({ op: 'model', bytes: made.wrl(made.box([-0.8, -0.4, 0], [0.8, 0.4, 0.45])), ext: 'wrl' });
    const [x0, y0, z0, x1, y1, z1] = geo.box;
    near(x1 - x0, 1.6);
    near(y1 - y0, 0.8);
    near(z1 - z0, 0.45);
  });
});

describe('the coil winder, a STEP assembly', () => {
  const step = file('samples/Coil winder/Coil winder.step');
  let doc;
  before(async () => {
    doc = await read('step', step.slice(), { name: 'Coil winder.step' });
  });
  test('has every part under its name', () => {
    assert.equal(doc.parts.length, 24);
    assert.equal(doc.title, 'Coil winder');
    for (const n of ['base', 'copper winding', 'crank handle', 'rubber foot 4'])
      assert.ok(
        doc.parts.some((p) => p.name === n),
        n,
      );
  });
  test('shares the shape of parts that repeat', () => {
    const feet = doc.parts.filter((p) => p.name.startsWith('rubber foot'));
    assert.equal(new Set(feet.map((p) => p.geo)).size, 1);
  });
  test('keeps colours and closed solids', () => {
    assert.deepEqual(doc.parts.find((p) => p.name === 'copper winding').color, [194, 122, 77]);
    assert.ok(doc.geos.every((g) => g.closed));
  });
  test('reads the same when it is packed with gzip', async () => {
    const again = await read('step', gzipSync(step), { name: 'Coil winder.stpz' });
    assert.equal(again.parts.length, 24);
    near(volume(again), volume(doc));
  });
});

describe('the night light, a KiCad project', () => {
  const pcb = file('samples/Night light/Night light.kicad_pcb');
  let doc;
  before(async () => {
    doc = await read('kicad', pcb.slice(), { name: 'Night light.kicad_pcb' });
  });
  test('board size, thickness and parts', () => {
    near(doc.board.w, 52);
    near(doc.board.h, 52);
    near(doc.board.t, 1.6);
    assert.equal(doc.parts.filter((p) => p.info).length, 16);
  });
  test('every pad is on the net that KiCad says', () => {
    const { pins, nets } = doc.board;
    for (const [name, list] of Object.entries(made.NETS)) {
      const on = new Set(list.split(' ').map((q) => pins[q.split('.')[0]][q.split('.')[1]]));
      assert.equal(on.size, 1, `${name} is one net`);
      const others = Object.entries(pins).flatMap(([r, p]) =>
        Object.entries(p).flatMap(([n, i]) =>
          on.has(i) && !list.split(' ').includes(`${r}.${n}`) ? [`${r}.${n}`] : [],
        ),
      );
      assert.deepEqual(others, [], `nothing else is on ${name}`);
      if (/^[A-Z+]/.test(name)) assert.equal(nets[[...on][0]].replace(/^\//, ''), name);
    }
  });
  test('the Gerber set gives the same board', async () => {
    const files = await ask({ op: 'unzip', bytes: file('test/files/Night light gerbers.zip') });
    const { board } = await ask({
      op: 'parse',
      format: 'gerber',
      name: 'Night light',
      files: files.map((f) => [f.name, f.bytes]),
    });
    near(board.w, doc.board.w, 0.05);
    near(board.h, doc.board.h, 0.05);
    assert.equal(board.holes, doc.board.holes);
    assert.deepEqual(
      board.layers.map((l) => l.id),
      doc.board.layers.map((l) => l.id),
    );
  });
  test('schematic has every part and pin', async () => {
    const d = await ask({ op: 'schematic', name: 'x', bytes: file('samples/Night light/Night light.kicad_sch') });
    assert.equal(d.syms.length, 17);
    const have = new Set(d.pins.map((p) => `${p[4]}.${p[2]}`));
    for (const q of Object.values(made.NETS).flatMap((l) => l.split(' '))) assert.ok(have.has(q), q);
  });
  test('a file that was cut short is still shown, and it says so', async () => {
    const half = await read('kicad', pcb.slice(0, pcb.length * 0.7));
    assert.ok(half.parts.length > 1);
    assert.ok(half.notes.length > 0);
  });
});

describe('drawings and toolpaths', () => {
  test('DXF outline with a hole', async () => {
    const doc = await read('dxf', made.dxf());
    const [x, y, z] = around(doc);
    near(x, 60);
    near(y, 40);
    near(volume(doc), (2400 - Math.PI * 25) * z, 2);
  });
  test('G code path', async () => {
    const doc = await read('gcode', made.gcode());
    const [cut, rapid] = doc.path.run;
    near(cut, 6 + 40 + 30 + 5 * Math.PI + 30 + 40, 0.05);
    near(rapid, 5 + Math.hypot(10, 10) + 6);
  });
});

describe('files that are not what they say', () => {
  for (const f of ['step', 'stl', 'obj', 'ply', '3mf', 'kicad', 'dxf', 'fcstd', 'iges'])
    test(`${f} filled with nonsense`, async () => {
      await assert.rejects(
        read(
          f,
          new Uint8Array(400).map((_, i) => (i * 73) % 251),
        ),
      );
    });
});
