// Small files made on the spot, so that every test knows exactly what is inside them.
import { strToU8, zipSync } from 'fflate';

/** The twelve triangles of a box, wound outwards. */
export function box([x0, y0, z0], [x1, y1, z1]) {
  const v = [x0, x1].flatMap((x) => [y0, y1].flatMap((y) => [z0, z1].map((z) => [x, y, z])));
  const sides = [
    [0, 1, 3, 2],
    [4, 6, 7, 5],
    [0, 4, 5, 1],
    [2, 3, 7, 6],
    [0, 2, 6, 4],
    [1, 5, 7, 3],
  ];
  return {
    v,
    t: sides.flatMap(([a, b, c, d]) => [
      [a, b, c],
      [a, c, d],
    ]),
  };
}

export function stl({ v, t }) {
  const out = Buffer.alloc(84 + 50 * t.length);
  out.writeUInt32LE(t.length, 80);
  t.forEach((tri, i) =>
    tri.forEach((n, k) => v[n].forEach((c, a) => out.writeFloatLE(c, 84 + 50 * i + 12 + 12 * k + 4 * a))),
  );
  return new Uint8Array(out);
}

export const stlText = ({ v, t }) =>
  strToU8(
    `solid box\n${t.map((tri) => `facet normal 0 0 0\nouter loop\n${tri.map((n) => `vertex ${v[n].join(' ')}`).join('\n')}\nendloop\nendfacet`).join('\n')}\nendsolid box\n`,
  );

export function obj(parts) {
  let n = 1;
  const out = [];
  for (const [name, { v, t }] of Object.entries(parts)) {
    out.push(`o ${name}`, ...v.map((p) => `v ${p.join(' ')}`), ...t.map((f) => `f ${f.map((i) => i + n).join(' ')}`));
    n += v.length;
  }
  return strToU8(out.join('\n'));
}

export const ply = ({ v, t }) =>
  strToU8(
    [
      'ply',
      'format ascii 1.0',
      `element vertex ${v.length}`,
      'property float x',
      'property float y',
      'property float z',
      `element face ${t.length}`,
      'property list uchar int vertex_indices',
      'end_header',
      ...v.map((p) => p.join(' ')),
      ...t.map((f) => `3 ${f.join(' ')}`),
    ].join('\n'),
  );

/** One box placed twice, the second time 30 mm to the right. */
export function threeMf({ v, t }) {
  const mesh = `<mesh><vertices>${v.map((p) => `<vertex x="${p[0]}" y="${p[1]}" z="${p[2]}"/>`).join('')}</vertices><triangles>${t.map((f) => `<triangle v1="${f[0]}" v2="${f[1]}" v3="${f[2]}"/>`).join('')}</triangles></mesh>`;
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types/>'),
    '3D/3dmodel.model': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><object id="1" name="block" type="model">${mesh}</object></resources><build><item objectid="1"/><item objectid="1" transform="1 0 0 0 1 0 0 0 1 30 0 0"/></build></model>`,
    ),
  });
}

/** A plate of 60 by 40 with a round hole of 10 in the middle. */
export const dxf = () =>
  strToU8(
    [
      ...['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC'],
      ...['0', 'SECTION', '2', 'ENTITIES'],
      ...['0', 'LWPOLYLINE', '8', '0', '90', '4', '70', '1'],
      ...[
        [0, 0],
        [60, 0],
        [60, 40],
        [0, 40],
      ].flatMap(([x, y]) => ['10', `${x}`, '20', `${y}`]),
      ...['0', 'CIRCLE', '8', '0', '10', '30', '20', '20', '40', '5'],
      ...['0', 'ENDSEC', '0', 'EOF'],
    ].join('\n'),
  );

/** A pocket with one rounded corner of 10, cut 1 mm deep. */
export const gcode = () =>
  strToU8(
    [
      'G21 G90',
      'G0 Z5',
      'G0 X10 Y10',
      'G1 Z-1 F200',
      'G1 X50 Y10 F600',
      'G1 X50 Y40',
      'G3 X40 Y50 I-10 J0',
      'G1 X10 Y50',
      'G1 X10 Y10',
      'G0 Z5',
      'M30',
    ].join('\n'),
  );

/** A resistor body the way KiCad keeps its models: VRML in tenths of an inch. */
export function wrl({ v, t }) {
  const n = (c) => (c / 2.54).toFixed(5);
  return strToU8(
    `#VRML V2.0 utf8\nShape { appearance Appearance { material Material { diffuseColor 0.1 0.1 0.12 } } geometry IndexedFaceSet { coord Coordinate { point [ ${v.map((p) => p.map(n).join(' ')).join(', ')} ] } coordIndex [ ${t.map((f) => `${f.join(',')},-1`).join(', ')} ] } }\n`,
  );
}

/** What KiCad itself says is connected in the night light, from its netlist export. */
export const NETS = {
  '+3V0': 'C1.1 C2.1 J1.2 R5.2 SW1.1 U1.8',
  MISO: 'J1.1 R2.1 U1.6',
  MOSI: 'J1.4 R1.1 U1.5',
  RESET: 'J1.5 R5.1 U1.1',
  SCK: 'J1.3 SW2.1 U1.7',
  GND: 'BT1.2 C1.2 C2.2 D1.1 D2.1 D3.1 D4.1 J1.6 SW2.2 U1.4',
  battery: 'BT1.1 SW1.2',
  light1: 'D1.2 R1.2',
  light2: 'D2.2 R2.2',
  light3: 'D3.2 R3.2',
  light4: 'D4.2 R4.2',
  pb3: 'R3.1 U1.2',
  pb4: 'R4.1 U1.3',
};
