// KiCad boards: footprints, tracks, zones, text and the 3D models they ask for
import { Flat, circle, arcPts, arc3, bezier, drawText, textWidth, chainLoops, nest, extrude } from './flat.js';
import { DocBuilder, finishMesh, mulMat, boundsOf } from './geom.js';
import { bodyFor } from './packages.js';
import { decompress } from 'fzstd';

// ---- reading the file ----
const T = (d) => (d * Math.PI) / 180;
export function lists(s) {
  let i = 0,
    cut = false;
  const n = s.length; // cut turns true when the text ends inside a bracket
  const skip = () => {
    while (i < n && s.charCodeAt(i) <= 32) i++;
  };
  function atom() {
    if (s.charCodeAt(i) === 34) {
      let e = i + 1,
        esc = false;
      for (; e < n; e++) {
        const c = s.charCodeAt(e);
        if (c === 92) {
          esc = true;
          e++;
        } else if (c === 34) break;
      }
      const v = s.slice(i + 1, e);
      i = e + 1;
      return esc ? v.replace(/\\n/g, '\n').replace(/\\(.)/g, '$1') : v;
    }
    const a = i;
    while (i < n) {
      const c = s.charCodeAt(i);
      if (c <= 32 || c === 40 || c === 41) break;
      i++;
    }
    return s.slice(a, i);
  }
  function pts() {
    // straight to numbers, y up
    const o = [];
    const num = () => {
      skip();
      const a = i;
      while (i < n) {
        const c = s.charCodeAt(i);
        if (c <= 32 || c === 41 || c === 40) break;
        i++;
      }
      return +s.slice(a, i);
    };
    for (;;) {
      skip();
      const c = s.charCodeAt(i);
      if (c === 41 || i >= n) {
        if (i >= n) cut = true;
        i++;
        return o;
      }
      if (c !== 40) {
        i++;
        continue;
      }
      if (s.charCodeAt(i + 1) === 120) {
        i += 3;
        const x = num(),
          y = num();
        o.push(x, -y);
        skip();
        i++;
      } else {
        const l = list();
        if (l[0] === 'arc') {
          const g = (k) => {
            const q = get(l, k);
            return [+q[1], -q[2]];
          };
          const a = arc3(g('start'), g('mid'), g('end'));
          for (const v of a) o.push(v);
        }
      }
    }
  }
  function list() {
    i++;
    skip();
    const h = atom();
    if (h === 'pts') {
      return ['pts', pts()];
    }
    const o = [h];
    for (;;) {
      skip();
      if (i >= n) {
        cut = true;
        return o;
      }
      const c = s.charCodeAt(i);
      if (c === 41) {
        i++;
        return o;
      }
      o.push(c === 40 ? list() : atom());
    }
  }
  return {
    get cut() {
      return cut;
    },
    *top() {
      skip();
      if (s.charCodeAt(i) !== 40) throw new Error('UNREADABLE');
      i++;
      skip();
      yield atom();
      for (;;) {
        skip();
        if (i >= n) {
          cut = true;
          return;
        }
        const c = s.charCodeAt(i);
        if (c === 41) return;
        if (c === 40) yield list();
        else atom();
      }
    },
  };
}
export const get = (l, k) => {
  for (let i = 1; i < l.length; i++) if (l[i][0] === k && Array.isArray(l[i])) return l[i];
  return null;
};
export const val = (l, k) => {
  const g = get(l, k);
  return g ? g[1] : undefined;
};
export const all = (l, k) => l.filter((x) => Array.isArray(x) && x[0] === k);
export const yes = (l, k) => {
  const g = get(l, k);
  return g ? g[1] !== 'no' : l.includes(k);
};
const xy = (l, k) => {
  const g = get(l, k);
  return g ? [+g[1], -g[2]] : [0, 0];
};
const width = (l) => {
  const st = get(l, 'stroke');
  const w = st ? val(st, 'width') : val(l, 'width');
  return w === undefined ? 0.12 : +w;
};
const filled = (l) => {
  const f = get(l, 'fill');
  if (!f) return false;
  const t = Array.isArray(f[1]) ? val(f, 'type') : f[1];
  return t === 'solid' || t === 'yes' || t === 'outline';
};

// shape outlines in local coordinates
function shape(l, legacyArc) {
  const k = l[0].replace(/^(gr|fp)_/, '');
  if (k === 'line') return { path: [...xy(l, 'start'), ...xy(l, 'end')] };
  if (k === 'rect') {
    const [a, b] = xy(l, 'start'),
      [c, d] = xy(l, 'end');
    return { path: [a, b, c, b, c, d, a, d], closed: true, area: true };
  }
  if (k === 'circle') {
    const [a, b] = xy(l, 'center'),
      [c, d] = xy(l, 'end');
    return {
      path: circle(a, b, Math.hypot(c - a, d - b)),
      closed: true,
      area: true,
      circle: [a, b, Math.hypot(c - a, d - b)],
    };
  }
  if (k === 'arc') {
    if (get(l, 'mid')) return { path: arc3(xy(l, 'start'), xy(l, 'mid'), xy(l, 'end')) };
    if (legacyArc || get(l, 'angle')) {
      const [cx, cy] = xy(l, 'start'),
        [ex, ey] = xy(l, 'end');
      return {
        path: arcPts(cx, cy, Math.hypot(ex - cx, ey - cy), Math.atan2(ey - cy, ex - cx), -T(+val(l, 'angle') || 90)),
      };
    }
    return null;
  }
  if (k === 'curve') {
    const p = get(l, 'pts')?.[1];
    return p?.length >= 8
      ? {
          path: bezier([
            [p[0], p[1]],
            [p[2], p[3]],
            [p[4], p[5]],
            [p[6], p[7]],
          ]),
        }
      : null;
  }
  if (k === 'poly') {
    const p = get(l, 'pts')?.[1];
    return p?.length >= 6 ? { path: p, closed: true, area: true, poly: true } : null;
  }
  return null;
}
const place = (p, x, y, a) => {
  if (!a) {
    const o = new Array(p.length);
    for (let i = 0; i < p.length; i += 2) {
      o[i] = p[i] + x;
      o[i + 1] = p[i + 1] + y;
    }
    return o;
  }
  const c = Math.cos(a),
    s = Math.sin(a),
    o = new Array(p.length);
  for (let i = 0; i < p.length; i += 2) {
    o[i] = x + p[i] * c - p[i + 1] * s;
    o[i + 1] = y + p[i] * s + p[i + 1] * c;
  }
  return o;
};

function padShape(l, w, h, m) {
  const k = l[3];
  w += 2 * m;
  h += 2 * m;
  if (k === 'circle') return circle(0, 0, w / 2);
  if (k === 'oval') {
    const r = Math.min(w, h) / 2;
    return round(w, h, r);
  }
  if (k === 'roundrect') {
    const rr = +(val(l, 'roundrect_rratio') ?? 0.25),
      r = Math.min(w, h) * rr;
    const ch = get(l, 'chamfer');
    if (ch) {
      const c = Math.min(w, h) * +(val(l, 'chamfer_ratio') || 0),
        a = w / 2,
        b = h / 2,
        o = [];
      const cor = [
        ['top_right', a, b, 0],
        ['top_left', -a, b, 1],
        ['bottom_left', -a, -b, 2],
        ['bottom_right', a, -b, 3],
      ];
      for (const [nm, x, y, q] of cor) {
        if (ch.includes(nm)) {
          const p = [
            [x, y - c, x - c, y],
            [x + c, y, x, y - c],
            [x, y + c, x + c, y],
            [x - c, y, x, y + c],
          ][q];
          o.push(...p);
        } else if (r > 0)
          o.push(...arcPts(x - Math.sign(x) * r, y - Math.sign(y) * r, r, (q * Math.PI) / 2, Math.PI / 2));
        else o.push(x, y);
      }
      return o;
    }
    return round(w, h, r);
  }
  if (k === 'trapezoid') {
    const d = get(l, 'rect_delta'),
      dy = d ? +d[1] / 2 : 0,
      dx = d ? +d[2] / 2 : 0,
      a = w / 2,
      b = h / 2;
    return [-a - dx, -b - dy, a + dx, -b + dy, a - dx, b - dy, -a + dx, b + dy];
  }
  const a = w / 2,
    b = h / 2;
  return [-a, -b, a, -b, a, b, -a, b];
}
const round = (w, h, r) => {
  const a = w / 2 - r,
    b = h / 2 - r;
  if (r <= 0.0005) return [-w / 2, -h / 2, w / 2, -h / 2, w / 2, h / 2, -w / 2, h / 2];
  return [
    ...arcPts(a, b, r, 0, Math.PI / 2),
    ...arcPts(-a, b, r, Math.PI / 2, Math.PI / 2),
    ...arcPts(-a, -b, r, Math.PI, Math.PI / 2),
    ...arcPts(a, -b, r, 1.5 * Math.PI, Math.PI / 2),
  ];
};

export const MASKS = {
  green: [
    [16, 74, 52],
    [27, 104, 73],
  ],
  black: [
    [22, 24, 26],
    [38, 41, 44],
  ],
  blue: [
    [18, 52, 104],
    [28, 78, 142],
  ],
  red: [
    [116, 26, 30],
    [152, 42, 44],
  ],
  white: [
    [226, 226, 220],
    [206, 206, 198],
  ],
  yellow: [
    [182, 142, 24],
    [206, 168, 52],
  ],
  purple: [
    [60, 30, 92],
    [86, 48, 124],
  ],
};
export function maskOf(c) {
  if (!c) return MASKS.green;
  const h = /^#([0-9a-f]{6})/i.exec(c);
  if (h) {
    const n = parseInt(h[1], 16),
      r = [(n >> 16) & 255, (n >> 8) & 255, n & 255],
      l = (r[0] + r[1] + r[2]) / 3;
    return [r, r.map((v) => Math.round(l > 150 ? v * 0.9 : v * 1.25 + 14))];
  }
  const k = Object.keys(MASKS).find((q) => c.toLowerCase().includes(q));
  return MASKS[k || 'green'];
}

export function parseBoard(str, name) {
  const src = lists(str),
    P = src.top();
  const root = P.next().value;
  if (root !== 'kicad_pcb') throw new Error('UNREADABLE');
  const L = new Map(),
    lay = (id) => L.get(id) || L.set(id, new Flat()).get(id);
  const copper = [],
    names = new Map(),
    nets = [''],
    netIx = new Map([['', 0]]);
  let numbered = false;
  const edge = [],
    holes = [],
    comps = [],
    embedded = new Map(),
    vias = [];
  const info = { thickness: 1.6, mask: [null, null], silk: [null, null], finish: '', ver: 0, title: '' };
  const netId = (l) => {
    const g = get(l, 'net');
    if (!g) return 0;
    if (numbered) return +g[1] || 0;
    const k = g[2] ?? g[1];
    let i = netIx.get(k);
    if (i === undefined) {
      i = nets.length;
      nets.push(k);
      netIx.set(k, i);
    }
    return i;
  };
  const layersOf = (l) => {
    const g = get(l, 'layers') || get(l, 'layer');
    const o = [];
    if (g)
      for (const q of g.slice(1)) {
        if (typeof q !== 'string') continue;
        if (q === '*.Cu') o.push(...copper);
        else if (q === 'F&B.Cu') o.push('F.Cu', 'B.Cu');
        else if (q.startsWith('*.')) o.push('F' + q.slice(1), 'B' + q.slice(1));
        else o.push(names.get(q) || q);
      }
    return o;
  };
  const want = (id) => /\.(Cu|SilkS|Mask|Paste)$/.test(id) || id === 'Edge.Cuts';
  const draw = (id, sh, l, x, y, a, net) => {
    if (!sh) return;
    const p = x || y || a ? place(sh.path, x, y, a) : sh.path,
      w = width(l);
    if (id === 'Edge.Cuts') {
      edge.push(sh.closed ? [...p, p[0], p[1]] : p);
      return;
    }
    const F = lay(id);
    if (sh.area && (sh.poly ? get(l, 'fill') === null || filled(l) : filled(l))) F.poly(p, net);
    if (w > 0.0001) F.path(p, w, net, sh.closed);
    else if (sh.poly && filled(l)) F.poly(p, net);
  };
  const label = (id, str, l, x, y, rot, net) => {
    const rc = get(l, 'render_cache');
    if (rc) {
      for (const pg of all(rc, 'polygon')) {
        const g = all(pg, 'pts').map((q) => q[1]);
        if (g.length) lay(id).poly(g[0], net, g.slice(1));
      }
      return;
    }
    const ef = get(l, 'effects'),
      f = ef && get(ef, 'font'),
      sz = f && get(f, 'size'),
      j = ef && get(ef, 'justify'),
      size = sz ? +sz[1] : 1,
      wd = sz ? +sz[2] : size,
      th = f && val(f, 'thickness') !== undefined ? +val(f, 'thickness') : size * 0.15;
    const ko = get(l, 'layer')?.includes('knockout') || yes(l, 'knockout');
    if (ko) {
      const m = Math.max(th / 2, size / 9),
        ln = str.split('\n'),
        tw = Math.max(...ln.map((q) => textWidth(q, wd))),
        h2 = (size + (ln.length - 1) * size * 1.62) / 2 + m * 1.6,
        w2 = tw / 2 + m,
        ha = j?.includes('left') ? 1 : j?.includes('right') ? -1 : 0,
        va = j?.includes('top') ? -1 : j?.includes('bottom') ? 1 : 0,
        sx = j?.includes('mirror') ? -1 : 1,
        cx = ((ha * tw) / 2) * sx,
        cy = va * (h2 - m);
      lay(id).convex(place([cx - w2, cy - h2, cx + w2, cy - h2, cx + w2, cy + h2, cx - w2, cy + h2], x, y, rot), net);
    }
    drawText(
      lay(ko ? id + '~cut' : id),
      str,
      {
        x,
        y,
        rot,
        size,
        width: wd,
        thick: Math.max(0.05, Math.min(th, size * 0.25)),
        ha: j?.includes('left') ? -1 : j?.includes('right') ? 1 : 0,
        va: j?.includes('top') ? -1 : j?.includes('bottom') ? 1 : 0,
        mirror: !!j?.includes('mirror'),
      },
      net,
    );
  };
  const hidden = (l) => yes(l, 'hide') || (get(l, 'effects') && yes(get(l, 'effects'), 'hide'));

  for (const l of P) {
    const k = l[0];
    if (k === 'version') info.ver = +l[1];
    else if (k === 'general') info.thickness = +(val(l, 'thickness') || 1.6);
    else if (k === 'title_block') info.title = val(l, 'title') || '';
    else if (k === 'layers') {
      for (const q of l.slice(1)) {
        const id = q[1];
        if (/\.Cu$/.test(id)) copper.push(id);
        if (typeof q[3] === 'string') names.set(q[3], id);
        names.set(id, id);
      }
      const ord = (s) => (s === 'F.Cu' ? 0 : s === 'B.Cu' ? 999 : +(s.match(/\d+/)?.[0] || 500));
      copper.sort((a, b) => ord(a) - ord(b));
    } else if (k === 'setup') {
      const st = get(l, 'stackup');
      if (st) {
        for (const q of all(st, 'layer')) {
          const c = val(q, 'color');
          if (q[1] === 'F.Mask') info.mask[0] = c;
          if (q[1] === 'B.Mask') info.mask[1] = c;
          if (q[1] === 'F.SilkS') info.silk[0] = c;
          if (q[1] === 'B.SilkS') info.silk[1] = c;
        }
        info.finish = val(st, 'copper_finish') || '';
      }
      info.clr = +(val(l, 'pad_to_mask_clearance') || 0);
      const tn = get(l, 'tenting');
      info.tent = tn ? !tn.includes('none') && val(tn, 'front') !== 'no' : true;
    } else if (k === 'net') {
      numbered = true;
      nets[+l[1]] = l[2] || '';
    } else if (k === 'segment') {
      const a = xy(l, 'start'),
        b = xy(l, 'end');
      lay(names.get(val(l, 'layer')) || val(l, 'layer')).line(a[0], a[1], b[0], b[1], +val(l, 'width'), netId(l));
    } else if (k === 'arc')
      lay(names.get(val(l, 'layer')) || val(l, 'layer')).path(
        arc3(xy(l, 'start'), xy(l, 'mid'), xy(l, 'end')),
        +val(l, 'width'),
        netId(l),
      );
    else if (k === 'via') {
      const [x, y] = xy(l, 'at'),
        r = +val(l, 'size') / 2,
        d = +(val(l, 'drill') || 0.3) / 2,
        n = netId(l),
        lr = layersOf(l),
        i0 = copper.indexOf(lr[0]),
        i1 = copper.indexOf(lr[1] ?? lr[0]);
      for (let i = Math.min(i0, i1); i <= Math.max(i0, i1); i++) if (i >= 0) lay(copper[i]).ring(x, y, d, r, n);
      vias.push(x, y, d, r);
      const tn = get(l, 'tenting');
      if (!info.tent || (tn && (tn.includes('none') || val(tn, 'front') === 'no'))) {
        lay('F.Mask').disc(x, y, r);
        lay('B.Mask').disc(x, y, r);
      }
    } else if (k === 'zone') {
      const n = netId(l);
      for (const f of all(l, 'filled_polygon')) {
        const id = names.get(val(f, 'layer')) || val(f, 'layer') || layersOf(l)[0],
          p = get(f, 'pts')?.[1];
        if (p && id) lay(id).poly(p, n);
      }
    } else if (k === 'footprint' || k === 'module') footprint(l);
    else if (k === 'gr_text') {
      const at = get(l, 'at'),
        id = names.get(val(l, 'layer')) || val(l, 'layer');
      if (want(id) && id !== 'Edge.Cuts' && !hidden(l))
        label(
          id,
          l[1].replace(/\$\{TITLE\}/g, info.title).replace(/\{slash\}/g, '/'),
          l,
          +at[1],
          -at[2],
          T(+at[3] || 0),
          0,
        );
    } else if (k.startsWith('gr_')) {
      for (const id of layersOf(l))
        if (want(id)) draw(id, shape(l, info.ver < 20211014), l, 0, 0, 0, get(l, 'net') ? netId(l) : 0);
    } else if (k === 'embedded_files')
      for (const f of all(l, 'file')) {
        const d = get(f, 'data');
        if (d) embedded.set(val(f, 'name'), d.slice(1).join('').replace(/^\|/, '').replace(/\|$/, ''));
      }
  }

  function footprint(l) {
    const [fx, fy] = xy(l, 'at'),
      fa = T(+(get(l, 'at')?.[3] || 0)),
      back = val(l, 'layer') === 'B.Cu',
      c = { fp: l[1], ref: '', value: '', side: back ? 'B' : 'F', x: fx, y: fy, a: fa, pads: [], models: [] };
    const attr = get(l, 'attr') || [];
    c.dnp = attr.includes('dnp');
    c.skipBom = attr.includes('exclude_from_bom');
    for (const q of all(l, 'property')) {
      if (q[1] === 'Reference') c.ref = q[2];
      else if (q[1] === 'Value') c.value = q[2];
      else if (/^(MPN|LCSC|LCSC Part|Part Number|Manufacturer Part)/i.test(q[1]) && q[2]) c.mpn = c.mpn || q[2];
    }
    for (const q of all(l, 'fp_text')) {
      if (q[1] === 'reference') c.ref = q[2];
      else if (q[1] === 'value') c.value = q[2];
    }
    const box = [1e9, 1e9, -1e9, -1e9],
      crt = [1e9, 1e9, -1e9, -1e9],
      grow = (b, p) => {
        for (let i = 0; i < p.length; i += 2) {
          const x = p[i],
            y = back ? -p[i + 1] : p[i + 1];
          if (x < b[0]) b[0] = x;
          if (y < b[1]) b[1] = y;
          if (x > b[2]) b[2] = x;
          if (y > b[3]) b[3] = y;
        }
      };
    const txt = (s) =>
      s
        .replace(/\$\{REFERENCE\}|%R/g, c.ref)
        .replace(/\$\{VALUE\}|%V/g, c.value)
        .replace(/\{slash\}/g, '/');
    for (const q of l) {
      if (!Array.isArray(q)) continue;
      const k = q[0];
      if (k === 'property' || k === 'fp_text' || k === 'fp_text_box') {
        const id = names.get(val(q, 'layer')) || val(q, 'layer');
        if (!id || !want(id) || id === 'Edge.Cuts' || hidden(q) || !get(q, 'at')) continue;
        const at = get(q, 'at'),
          p = place([+at[1], -at[2]], fx, fy, fa);
        let r = +at[3] || 0;
        if (!at.includes('unlocked') && val(q, 'unlocked') !== 'yes') {
          while (r > 90) r -= 180;
          while (r <= -90) r += 180;
        }
        label(id, txt(k === 'fp_text_box' ? q[1] : q[2] || ''), q, p[0], p[1], T(r), 0);
      } else if (k.startsWith('fp_')) {
        const sh = shape(q, info.ver < 20211014);
        if (!sh) continue;
        for (const id of layersOf(q)) {
          if (/\.Fab$/.test(id)) grow(box, sh.path);
          else if (/\.CrtYd$/.test(id)) grow(crt, sh.path);
          else if (want(id)) draw(id, sh, q, fx, fy, fa, 0);
        }
      } else if (k === 'pad') pad(q, c, fx, fy, fa, back);
      else if (k === 'model') {
        if (yes(q, 'hide')) continue;
        const v = (g, d) => {
          const e = get(q, g),
            z = e && get(e, 'xyz');
          return z ? [+z[1], +z[2], +z[3]] : d;
        };
        const off = v('offset', null) || v('at', [0, 0, 0]).map((e) => e * 25.4);
        c.models.push({ path: q[1], off, scl: v('scale', [1, 1, 1]), rot: v('rotate', [0, 0, 0]) });
      } else if (k === 'zone') {
        const n = netId(q);
        for (const f of all(q, 'filled_polygon')) {
          const id = names.get(val(f, 'layer')) || val(f, 'layer'),
            p = get(f, 'pts')?.[1];
          if (p && id) lay(id).poly(p, n);
        }
      } else if (k === 'embedded_files')
        for (const f of all(q, 'file')) {
          const d = get(f, 'data');
          if (d) embedded.set(val(f, 'name'), d.slice(1).join('').replace(/^\|/, '').replace(/\|$/, ''));
        }
    }
    let b =
      box[2] > box[0] ? box : crt[2] > crt[0] ? [crt[0] + 0.25, crt[1] + 0.25, crt[2] - 0.25, crt[3] - 0.25] : null;
    if (!b && c.pads.length) {
      b = [1e9, 1e9, -1e9, -1e9];
      for (const p of c.pads) {
        b[0] = Math.min(b[0], p.x - p.w / 2);
        b[1] = Math.min(b[1], p.y - p.h / 2);
        b[2] = Math.max(b[2], p.x + p.w / 2);
        b[3] = Math.max(b[3], p.y + p.h / 2);
      }
    }
    c.body = b;
    comps.push(c);
  }
  function pad(q, c, fx, fy, fa, back) {
    const at = get(q, 'at'),
      kind = q[2],
      lx = +at[1],
      ly = -at[2],
      [px, py] = place([lx, ly], fx, fy, fa),
      pa = T(+at[3] || 0),
      sz = get(q, 'size'),
      w = +sz[1],
      h = +sz[2],
      n = netId(q),
      lr = layersOf(q),
      dr = get(q, 'drill');
    let ox = px,
      oy = py;
    const off = dr && get(dr, 'offset');
    if (off) [ox, oy] = place([+off[1], -off[2]], px, py, pa);
    let hole = null,
      hd = 0;
    if (dr) {
      const nums = dr
        .slice(1)
        .filter((v) => typeof v === 'string' && v !== 'oval')
        .map(Number);
      if (nums.length) {
        const dw = nums[0],
          dh = nums[1] ?? nums[0];
        hd = Math.min(dw, dh);
        hole = dw === dh ? circle(px, py, dw / 2) : place(round(dw, dh, hd / 2), px, py, pa);
        holes.push({ p: hole, d: hd, x: px, y: py, plated: kind !== 'np_thru_hole' });
      }
    }
    const npth = kind === 'np_thru_hole' && hd >= Math.min(w, h) - 0.01;
    if (!npth) {
      const put = (id, m) => {
        const F = lay(id);
        if (q[3] === 'custom') {
          const op = get(q, 'options'),
            an = op && val(op, 'anchor');
          F.convex(
            place(
              an === 'rect'
                ? [-w / 2 - m, -h / 2 - m, w / 2 + m, -h / 2 - m, w / 2 + m, h / 2 + m, -w / 2 - m, h / 2 + m]
                : circle(0, 0, w / 2 + m),
              ox,
              oy,
              pa,
            ),
            n,
          );
          for (const g of (get(q, 'primitives') || []).slice(1)) {
            if (!Array.isArray(g)) continue;
            const s = shape(g, false);
            if (!s) continue;
            const p = place(s.path, ox, oy, pa),
              lw = width(g);
            if (s.area && (s.poly || filled(g))) F.poly(p, n);
            if (lw + 2 * m > 0.001 && (get(g, 'width') || get(g, 'stroke'))) F.path(p, lw + 2 * m, n, s.closed);
          }
        } else {
          const p = place(padShape(q, w, h, m), ox, oy, pa);
          if (hole && /Cu$/.test(id) && hd > 0) F.poly(p, n, [hole]);
          else F.convex(p, n);
        }
      };
      const mm = val(q, 'solder_mask_margin'),
        m = mm !== undefined ? +mm : info.clr || 0;
      for (const id of new Set(lr)) {
        if (/\.Cu$/.test(id)) put(id, 0);
        else if (/\.Mask$/.test(id)) put(id, m);
        else if (/\.Paste$/.test(id) && !hd) put(id, 0);
      }
    }
    const turned = Math.abs(Math.sin(pa - fa)) > 0.7;
    c.pads.push({
      n: q[1],
      i: n,
      k: hd ? (npth ? 'npth' : 'tht') : 'smd',
      x: lx,
      y: back ? -ly : ly,
      w: turned ? h : w,
      h: turned ? w : h,
      d: hd,
    });
  }
  return { cut: src.cut, L, copper, nets: nets.map((s) => s || ''), edge, holes, vias, comps, embedded, info, name };
}

const ident = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const rotZ = (a) => {
  const c = Math.cos(a),
    s = Math.sin(a);
  return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
};
const rotY = (a) => {
  const c = Math.cos(a),
    s = Math.sin(a);
  return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1];
};
const rotX = (a) => {
  const c = Math.cos(a),
    s = Math.sin(a);
  return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1];
};
const move = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const scl = (x, y, z) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
export const modelMatrix = (m) =>
  [move(...m.off), rotZ(-T(m.rot[2])), rotY(-T(m.rot[1])), rotX(-T(m.rot[0])), scl(...m.scl)].reduce(mulMat, ident);

// Turn parsed artwork (KiCad or Gerber) into one document
export function buildBoard(B, name) {
  const D = new DocBuilder(name, B.format || 'kicad'),
    t = B.info.thickness || 1.6;
  let { loops } = chainLoops(B.edge);
  if (!loops.length) {
    const b = [1e9, 1e9, -1e9, -1e9];
    for (const f of B.L.values())
      for (let i = 0; i < f.np; i += 2) {
        b[0] = Math.min(b[0], f.p[i]);
        b[1] = Math.min(b[1], f.p[i + 1]);
        b[2] = Math.max(b[2], f.p[i]);
        b[3] = Math.max(b[3], f.p[i + 1]);
      }
    if (b[2] < b[0]) throw new Error('EMPTY_BOARD');
    loops = [[b[0] - 1, b[1] - 1, b[2] + 1, b[1] - 1, b[2] + 1, b[3] + 1, b[0] - 1, b[3] + 1]];
    D.doc.notes.push('This board has no closed outline, so its edge is a guess.');
  }
  const plates = nest(loops);
  const ob = [1e9, 1e9, -1e9, -1e9];
  for (const p of plates)
    for (let i = 0; i < p.outer.length; i += 2) {
      ob[0] = Math.min(ob[0], p.outer[i]);
      ob[1] = Math.min(ob[1], p.outer[i + 1]);
      ob[2] = Math.max(ob[2], p.outer[i]);
      ob[3] = Math.max(ob[3], p.outer[i + 1]);
    }
  const ox = (ob[0] + ob[2]) / 2,
    oy = (ob[1] + ob[3]) / 2;
  // real holes for anything you could see through, dark dots for tiny vias
  const real = B.holes.filter((h) => h.d >= 0.45),
    small = B.holes.filter((h) => h.d < 0.45).map((h) => [h.x, h.y, h.d / 2]);
  const seen = new Set(),
    key = (x, y) => `${Math.round(x * 50)},${Math.round(y * 50)}`;
  const cut = [];
  for (const h of real) {
    const k = key(h.x, h.y);
    if (seen.has(k)) continue;
    seen.add(k);
    cut.push(h);
  }
  for (let i = 0; i < B.vias.length; i += 4) {
    const [x, y, r] = [B.vias[i], B.vias[i + 1], B.vias[i + 2]];
    if (r * 2 >= 0.6 && cut.length < 1500 && !seen.has(key(x, y))) {
      seen.add(key(x, y));
      cut.push({ p: circle(x, y, r), x, y, d: r * 2, plated: true });
    } else small.push([x, y, r]);
  }
  const box = (p) => {
    let a = 1e9,
      b = 1e9,
      c = -1e9,
      d = -1e9;
    for (let i = 0; i < p.length; i += 2) {
      a = Math.min(a, p[i]);
      b = Math.min(b, p[i + 1]);
      c = Math.max(c, p[i]);
      d = Math.max(d, p[i + 1]);
    }
    return [a, b, c, d];
  };
  const pb = plates.map((p) => box(p.outer));
  for (const h of cut) {
    const q = box(h.p);
    let i = plates.findIndex((_, k) => q[0] > pb[k][0] && q[1] > pb[k][1] && q[2] < pb[k][2] && q[3] < pb[k][3]);
    if (i < 0) continue;
    if (plates[i].holes.length && plates[i].holes.some((o) => !o.drill && inBox(q, box(o)))) continue;
    const r = h.p.slice();
    r.drill = true;
    plates[i].holes.push(r);
  }
  function inBox(a, b) {
    return a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  }
  for (const p of plates) {
    p.outer = shift(p.outer);
    p.holes = p.holes.map(shift);
  }
  function shift(p) {
    const o = new Array(p.length);
    for (let i = 0; i < p.length; i += 2) {
      o[i] = p[i] - ox;
      o[i + 1] = p[i + 1] - oy;
    }
    return o;
  }
  const ex = extrude(plates, 0, t),
    g = finishMesh(ex.raw);
  const order = ['F.SilkS', 'F.Mask', 'F.Paste', ...B.copper, 'B.Paste', 'B.Mask', 'B.SilkS'],
    layers = [];
  for (const id of order) {
    const f = B.L.get(id);
    if (!f || f.empty) {
      if (/\.Cu$/.test(id))
        layers.push({ id, pos: new Float32Array(0), idx: new Uint32Array(0), net: new Uint16Array(0) });
      continue;
    }
    const o = f.done();
    for (let i = 0; i < o.pos.length; i += 2) {
      o.pos[i] -= ox;
      o.pos[i + 1] -= oy;
    }
    const c = B.L.get(id + '~cut');
    if (c && !c.empty) {
      const q = c.done();
      for (let i = 0; i < q.pos.length; i += 2) {
        q.pos[i] -= ox;
        q.pos[i + 1] -= oy;
      }
      o.cut = { pos: q.pos, idx: q.idx };
    }
    layers.push({ id, ...o });
  }
  const bore = new Flat(),
    bar = { pos: [], nor: [], idx: [] };
  for (const h of cut) {
    const q = shift(h.p);
    bore.poly(q);
    if (!h.plated) continue;
    const n = q.length / 2,
      b = bar.pos.length / 3,
      cx = h.x - ox,
      cy = h.y - oy;
    for (let i = 0; i < n; i++) {
      const x = q[2 * i] - cx,
        y = q[2 * i + 1] - cy,
        l = Math.hypot(x, y) || 1,
        k = 1 - Math.min(0.02 / l, 0.2);
      for (const z of [0, t]) {
        bar.pos.push(cx + x * k, cy + y * k, z);
        bar.nor.push(-x / l, -y / l, 0);
      }
    }
    for (let i = 0; i < n; i++) {
      const a = b + 2 * i,
        c = b + 2 * ((i + 1) % n);
      bar.idx.push(a, a + 1, c, c, a + 1, c + 1);
    }
  }
  const bd = bore.done();
  const dots = new Flat();
  for (const [x, y, r] of small) dots.disc(x - ox, y - oy, r);
  const dd = dots.done();
  let fn = 0,
    fi = 0;
  for (const f of ex.faces) {
    fn += f.data.length;
    fi += f.idx.length;
  }
  const face = { pos: new Float32Array(fn), idx: new Uint32Array(fi) };
  {
    let a = 0,
      b = 0;
    for (const f of ex.faces) {
      face.pos.set(f.data, a);
      for (let i = 0; i < f.idx.length; i++) face.idx[b + i] = f.idx[i] + a / 2;
      a += f.data.length;
      b += f.idx.length;
    }
  }
  D.doc.geos.push(g);
  D.addPart(0, { name: 'Bare board', path: [], color: [181, 160, 112], board: true });
  const finish = /hal|hasl|tin|silver/i.test(B.info.finish) ? [200, 202, 204] : [214, 176, 92];
  const pins = {};
  for (const c of B.comps || []) {
    if (!c.ref) continue;
    const o = (pins[c.ref] = pins[c.ref] || {});
    for (const q of c.pads) if (q.n && q.i > 0) o[q.n] = q.i;
  }
  D.doc.board = {
    pins,
    t,
    w: ob[2] - ob[0],
    h: ob[3] - ob[1],
    off: [ox, oy],
    layers,
    face,
    dots: { pos: dd.pos, idx: dd.idx },
    bores: { pos: bd.pos, idx: bd.idx },
    barrels: { pos: new Float32Array(bar.pos), nor: new Float32Array(bar.nor), idx: new Uint32Array(bar.idx) },
    nets: B.nets,
    colors: {
      mask: [maskOf(B.info.mask[0]), maskOf(B.info.mask[1] ?? B.info.mask[0])],
      silk: [silkOf(B.info.silk[0], B.info.mask[0]), silkOf(B.info.silk[1], B.info.mask[1])],
      finish,
    },
    holes: cut.length + small.length,
  };
  if (B.cut) D.doc.notes.push('This file stops halfway, so part of the board is missing.');
  // parts
  const bodies = new Map();
  D.doc.models = [];
  const want = new Map();
  for (const c of B.comps || []) {
    const base = mulMat(
      mulMat(move(c.x - ox, c.y - oy, c.side === 'B' ? 0 : t), rotZ(c.a)),
      c.side === 'B' ? rotX(Math.PI) : ident,
    );
    const led = /LED/i.test(c.fp) ? (c.value.match(/red|green|blue|white|yellow|amber/i) || [''])[0].toLowerCase() : '';
    const k = `${c.fp}|${c.body?.map((v) => v.toFixed(2)).join()}|${led}|${c.pads.length}|${c.ref.replace(/\d.*/, '')}`;
    if (!bodies.has(k)) {
      const raw = bodyFor({ ...c, t });
      bodies.set(k, raw ? D.addGeo(raw) : -1);
    }
    const gi = bodies.get(k);
    if (gi < 0 && !c.models.length) continue;
    const p = D.addPart(gi, {
      name: c.ref || c.value || c.fp.split(':').pop(),
      path: [],
      color: null,
      m: base,
      guess: true,
      info: {
        ref: c.ref,
        value: c.value,
        fp: c.fp.split(':').pop(),
        side: c.side,
        dnp: c.dnp || undefined,
        mpn: c.mpn,
        skipBom: c.skipBom || undefined,
      },
    });
    if (c.models.length) {
      p.models = c.models.map((m) => {
        if (!want.has(m.path)) want.set(m.path, want.size);
        return { i: want.get(m.path), m: modelMatrix(m) };
      });
    }
  }
  D.doc.models = [...want.keys()];
  if (B.embedded?.size) D.doc.embedded = [...B.embedded.keys()];
  D.doc.title = name.replace(/\.[^.]+$/, '');
  return D.doc;
}
const silkOf = (c, mask) => {
  if (c && /^#/.test(c)) {
    const n = parseInt(c.slice(1, 7), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  if (/black/i.test(c || '')) return [24, 26, 28];
  if (/yellow/i.test(c || '')) return [226, 190, 60];
  if (!c && /white/i.test(mask || '')) return [30, 32, 34];
  return [236, 235, 228];
};

export function embeddedFile(B, name) {
  const s = B.embedded?.get(name);
  if (!s) return null;
  const bin = atob(s.replace(/\s+/g, '')),
    u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u[0] === 0x28 && u[1] === 0xb5 ? decompress(u) : u;
}
export function readKicad(bytes, name) {
  const B = parseBoard(new TextDecoder().decode(bytes), name);
  return { B, doc: buildBoard(B, name) };
}
void boundsOf;
