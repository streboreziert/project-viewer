// KiCad schematic sheets (version 6 on) as plain strokes and text, y down, millimetres
import { arc3, arcPts, bezier } from './flat.js';
import { lists, get, val, all, yes } from './kicad.js';

const PAPER = {
  A5: [210, 148],
  A4: [297, 210],
  A3: [420, 297],
  A2: [594, 420],
  A1: [841, 594],
  A0: [1189, 841],
  A: [279.4, 215.9],
  B: [431.8, 279.4],
  C: [558.8, 431.8],
  D: [863.6, 558.8],
  E: [1117.6, 863.6],
  USLetter: [279.4, 215.9],
  USLegal: [355.6, 215.9],
  USLedger: [431.8, 279.4],
};
const fx = (l) => {
  const e = get(l, 'effects') || [],
    f = get(e, 'font') || [],
    s = get(f, 'size'),
    j = get(e, 'justify') || [];
  return {
    s: s ? +s[1] : 1.27,
    h: j.includes('left') ? -1 : j.includes('right') ? 1 : 0,
    v: j.includes('top') ? -1 : j.includes('bottom') ? 1 : 0,
    b: yes(f, 'bold'),
  };
};
const hidden = (l) => {
  const e = get(l, 'effects');
  return yes(l, 'hide') || (!!e && yes(e, 'hide'));
};
const strokeOf = (l, d = 0.1524) => {
  const s = get(l, 'stroke'),
    w = s ? +val(s, 'width') : +val(l, 'width');
  return w > 0 ? w : d;
};
const DASH = { dash: 1, dot: 2, dash_dot: 3, dash_dot_dot: 3 },
  dashOf = (l) => DASH[val(get(l, 'stroke') || [], 'type')] || 0;
const fillOf = (l) => {
  const f = get(l, 'fill');
  if (!f) return 'none';
  return Array.isArray(f[1]) ? val(f, 'type') || 'none' : f[1];
};
export const clean = (s) =>
  String(s ?? '')
    .replace(/\{slash\}/g, '/')
    .replace(/\{backslash\}/g, '\\')
    .replace(/\{space\}/g, ' ')
    .replace(/\{brace\}/g, '{');
const wide = (t, s) => {
  let w = 0;
  for (const c of clean(t).replace(/[~_^]\{([^}]*)\}/g, '$1'))
    w += /[iIl1.,:;|'!()[\]]/.test(c) ? 0.34 : /[mwMW@%]/.test(c) ? 0.88 : /[A-Z0-9_+\-=]/.test(c) ? 0.63 : 0.55;
  return w * s * 1.43;
};

export function readSchematic(bytes, name) {
  const str = new TextDecoder().decode(bytes);
  if (!/^\s*\(kicad_sch\b/.test(str))
    throw new Error(/EESchema Schematic File/.test(str.slice(0, 200)) ? 'OLD_SCH' : 'UNREADABLE');
  const polys = [],
    texts = [],
    syms = [],
    sheets = [],
    libs = new Map(),
    wires = [],
    names = [],
    pins = [],
    tags = [];
  let W = 297,
    H = 210,
    tb = null,
    uuid = '';
  const items = [];
  const poly = (c, w, p, z = false, f = null) => {
      if (p.length >= 4) polys.push({ c, w, p, z, f });
    },
    text = (c, x, y, t, e, r = 0) => {
      t = clean(t);
      if (t && t !== '~') texts.push({ c, x, y, t, s: e.s, h: e.h || 0, v: e.v || 0, r, b: e.b || undefined });
    };
  const room = (t) => {
      const w = wide(t.t, t.s),
        a = t.h < 0 ? 0 : t.h > 0 ? -w : -w / 2,
        b = t.v > 0 ? -t.s : t.v < 0 ? 0 : -t.s / 2;
      return t.r ? [t.x + b, t.y - a - w, t.x + b + t.s, t.y - a] : [t.x + a, t.y + b, t.x + a + w, t.y + b + t.s];
    },
    grow = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])],
    none = [Infinity, Infinity, -Infinity, -Infinity];
  const tag = (n, p0, t0) => {
    let b = none;
    for (let i = p0; i < polys.length; i++)
      for (let k = 0; k < polys[i].p.length; k += 2)
        b = grow(b, [polys[i].p[k], polys[i].p[k + 1], polys[i].p[k], polys[i].p[k + 1]]);
    for (let i = t0; i < texts.length; i++) b = grow(b, room(texts[i]));
    if (b[0] < b[2] && n) tags.push([clean(n), ...b]);
  };
  const src = lists(str),
    top = src.top();
  top.next();
  for (const l of top) {
    if (l[0] === 'paper') {
      const p = PAPER[l[1]];
      if (l[1] === 'User') {
        W = +l[2];
        H = +l[3];
      } else if (p) [W, H] = p;
      if (l.includes('portrait')) [W, H] = [H, W];
    } else if (l[0] === 'lib_symbols') {
      for (const s of all(l, 'symbol')) libs.set(s[1], s);
    } else if (l[0] === 'title_block') tb = l;
    else if (l[0] === 'uuid') uuid = String(l[1]);
    else items.push(l);
  }
  if (src.cut) throw new Error('CUT_SHORT');

  // one library shape, moved by at()
  function body(lib, unit, style, at, box, cls) {
    const back = [],
      front = [],
      put = (c, w, p, z, f) => {
        for (let i = 0; i < p.length; i += 2) {
          box[0] = Math.min(box[0], p[i]);
          box[1] = Math.min(box[1], p[i + 1]);
          box[2] = Math.max(box[2], p[i]);
          box[3] = Math.max(box[3], p[i + 1]);
        }
        (f === 'body' ? back : front).push([c, w, p, z, f]);
      },
      map = (p) => {
        const o = [];
        for (let i = 0; i < p.length; i += 2) o.push(...at(p[i], p[i + 1]));
        return o;
      },
      pt = (l, k) => {
        const g = get(l, k);
        return g ? [+g[1], -g[2]] : [0, 0];
      };
    const pn = get(lib, 'pin_names'),
      off = pn ? +(val(pn, 'offset') ?? 0.508) : 0.508,
      noName = pn ? yes(pn, 'hide') : false,
      pu = get(lib, 'pin_numbers'),
      noNum = pu ? yes(pu, 'hide') : false,
      dir = (x, y) => {
        const a = at(0, 0),
          b = at(x, y);
        return [b[0] - a[0], b[1] - a[1]];
      },
      words = [];
    for (const sub of all(lib, 'symbol')) {
      const q = sub[1].match(/_(\d+)_(\d+)$/),
        u = q ? +q[1] : 0,
        st = q ? +q[2] : 0;
      if ((u && u !== unit) || (st && st !== style)) continue;
      for (const l of sub) {
        if (!Array.isArray(l)) continue;
        const k = l[0],
          w = strokeOf(l),
          ft = fillOf(l),
          f = ft === 'background' ? 'body' : ft === 'outline' ? cls : ft === 'color' ? 'body' : null;
        if (k === 'rectangle') {
          const a = pt(l, 'start'),
            b = pt(l, 'end');
          put(cls, w, map([a[0], a[1], b[0], a[1], b[0], b[1], a[0], b[1]]), true, f);
        } else if (k === 'polyline') {
          const p = get(l, 'pts')?.[1] || [];
          put(cls, w, map(p), !!f, f);
        } else if (k === 'circle') {
          const c = pt(l, 'center');
          put(cls, w, map(arcPts(c[0], c[1], +val(l, 'radius'), 0, Math.PI * 2)), true, f);
        } else if (k === 'arc') {
          const p = arc3(pt(l, 'start'), pt(l, 'mid'), pt(l, 'end'));
          put(cls, w, map(p), false, f);
        } else if (k === 'bezier') {
          const p = get(l, 'pts')?.[1] || [];
          if (p.length >= 8)
            put(
              cls,
              w,
              map(
                bezier([
                  [p[0], p[1]],
                  [p[2], p[3]],
                  [p[4], p[5]],
                  [p[6], p[7]],
                ]),
              ),
              false,
              f,
            );
        } else if (k === 'text') {
          const g = get(l, 'at') || [0, 0, 0, 0],
            e = fx(l);
          let a = +g[3] || 0;
          if (Math.abs(a) > 360) a /= 10;
          const d = a % 180 ? dir(0, -1) : dir(1, 0),
            o = at(+g[1], -g[2]);
          words.push([cls, ...o, l[1], e, Math.abs(d[0]) > 0.5 ? 0 : 90]);
        } else if (k === 'pin') {
          const g = get(l, 'at') || [0, 0, 0, 0];
          pins.push([...at(+g[1], -g[2]), get(l, 'number')?.[1] || '', get(l, 'name')?.[1] || '', '', l[1]]);
          if (yes(l, 'hide')) continue;
          const a = ((+g[3] || 0) * Math.PI) / 180,
            L = +val(l, 'length') || 0,
            dx = Math.round(Math.cos(a)),
            dy = -Math.round(Math.sin(a)),
            x = +g[1],
            y = -g[2],
            D = dir(dx, dy),
            hz = Math.abs(D[0]) > 0.5,
            p0 = at(x, y),
            p1 = at(x + dx * L, y + dy * L),
            inv = /inverted/.test(l[2]);
          if (L > 0) {
            const cut = inv ? Math.min(L, 0.8) : 0;
            put('pin', 0.1524, [...p0, p1[0] - D[0] * cut, p1[1] - D[1] * cut], false, null);
            if (inv)
              put('pin', 0.1524, arcPts(p1[0] - D[0] * 0.4, p1[1] - D[1] * 0.4, 0.4, 0, Math.PI * 2), true, null);
          }
          if (/clock/.test(l[2]))
            put(
              'pin',
              0.1524,
              hz
                ? [p1[0], p1[1] - 0.6, p1[0] + D[0] * 0.9, p1[1], p1[0], p1[1] + 0.6]
                : [p1[0] - 0.6, p1[1], p1[0], p1[1] + D[1] * 0.9, p1[0] + 0.6, p1[1]],
              false,
              null,
            );
          const nm = get(l, 'name'),
            no = get(l, 'number'),
            mx = (p0[0] + p1[0]) / 2,
            my = (p0[1] + p1[1]) / 2,
            fwd = hz ? D[0] > 0 : D[1] < 0;
          const en = nm ? fx(nm) : null,
            eu = no ? fx(no) : null;
          if (nm && !noName && nm[1] !== '~' && nm[1] && en.s > 0.05) {
            if (off > 0)
              words.push([
                'name',
                p1[0] + D[0] * (off + 0.1),
                p1[1] + D[1] * (off + 0.1),
                nm[1],
                { s: en.s, h: fwd ? -1 : 1, v: 0 },
                hz ? 0 : 90,
              ]);
            else if (L > 0)
              words.push(['name', hz ? mx : mx - 0.4, hz ? my - 0.4 : my, nm[1], { s: en.s, h: 0, v: 1 }, hz ? 0 : 90]);
          }
          if (no && !noNum && no[1] && no[1] !== '~' && eu.s > 0.05 && L > 0) {
            const under = off === 0 && !noName;
            words.push([
              'num',
              hz ? mx : under ? mx + 0.4 : mx - 0.3,
              hz ? (under ? my + 0.4 : my - 0.3) : my,
              no[1],
              { s: Math.min(eu.s, 1.27), h: 0, v: under ? -1 : 1 },
              hz ? 0 : 90,
            ]);
          }
        }
      }
    }
    for (const p of [...back, ...front]) poly(...p);
    for (const w of words) text(...w);
  }
  const spin = (x, y, r) =>
      r === 180
        ? (u, v) => [x - u, y + v]
        : r === 90
          ? (u, v) => [x + v, y - u]
          : r === 270
            ? (u, v) => [x + v, y + u]
            : (u, v) => [x + u, y + v],
    ang = (g) => (((Math.round(+(g?.[3] || 0) / 90) * 90) % 360) + 360) % 360;
  const flag = (c, l, at0, r, word, e) => {
    const P = spin(+at0[1], +at0[2], r),
      k = e.s,
      a = k * 0.5,
      sh = val(l, 'shape') || l[2] || 'passive',
      o = /output/.test(sh)
        ? [
            [0, -a],
            [k * 0.6, -a],
            [k * 1.1, 0],
            [k * 0.6, a],
            [0, a],
          ]
        : /input/.test(sh)
          ? [
              [0, 0],
              [k * 0.5, -a],
              [k * 1.1, -a],
              [k * 1.1, a],
              [k * 0.5, a],
            ]
          : /bidir|tri/.test(sh)
            ? [
                [0, 0],
                [k * 0.55, -a],
                [k * 1.1, 0],
                [k * 0.55, a],
              ]
            : [
                [0, -a],
                [k * 1.1, -a],
                [k * 1.1, a],
                [0, a],
              ];
    poly(
      c,
      0.1524,
      o.flatMap((q) => P(...q)),
      true,
    );
    const t = P(k * 1.1 + 0.45, 0);
    text(
      c,
      t[0],
      t[1],
      word,
      { s: e.s, h: r === 180 || r === 270 ? 1 : -1, v: 0, b: e.b },
      r === 90 || r === 270 ? 90 : 0,
    );
  };

  for (const l of items) {
    const k = l[0],
      g = get(l, 'at'),
      at0 = polys.length;
    if (k === 'wire' || k === 'bus') {
      const p = (get(l, 'pts')?.[1] || []).map((v, i) => (i % 2 ? -v : v));
      poly(k, strokeOf(l, k === 'bus' ? 0.3 : 0.1524), p);
      if (k === 'wire') wires.push(p);
    } else if (k === 'junction') {
      const r = (+val(l, 'diameter') || 0.914) / 2;
      poly('wire', 0, arcPts(+g[1], +g[2], r, 0, Math.PI * 2), true, 'wire');
      names.push([+g[1], +g[2], 'J']);
    } else if (k === 'no_connect') {
      const x = +g[1],
        y = +g[2],
        a = 0.6;
      poly('nc', 0.1524, [x - a, y - a, x + a, y + a]);
      poly('nc', 0.1524, [x - a, y + a, x + a, y - a]);
    } else if (k === 'bus_entry') {
      const s = get(l, 'size');
      poly('wire', 0.1524, [+g[1], +g[2], +g[1] + +s[1], +g[2] + +s[2]]);
    } else if (k === 'polyline') {
      const p = (get(l, 'pts')?.[1] || []).map((v, i) => (i % 2 ? -v : v));
      poly('draw', strokeOf(l), p);
    } else if (k === 'rectangle') {
      const a = get(l, 'start'),
        b = get(l, 'end');
      poly('draw', strokeOf(l), [+a[1], +a[2], +b[1], +a[2], +b[1], +b[2], +a[1], +b[2]], true);
    } else if (k === 'circle') {
      const c = get(l, 'center');
      poly('draw', strokeOf(l), arcPts(+c[1], +c[2], +val(l, 'radius'), 0, Math.PI * 2), true);
    } else if (k === 'arc') {
      const q = (n) => {
        const v = get(l, n);
        return [+v[1], +v[2]];
      };
      poly('draw', strokeOf(l), arc3(q('start'), q('mid'), q('end')));
    } else if (k === 'text') {
      const e = fx(l),
        r = ang(g);
      lines(l[1], +g[1], +g[2], e, r % 180 ? 90 : 0, r === 180 || r === 270);
    } else if (k === 'text_box' || k === 'table') {
      const cells = k === 'table' ? all(get(l, 'cells') || [], 'table_cell') : [l];
      for (const c of cells) {
        const q = get(c, 'at'),
          s = get(c, 'size'),
          a = get(c, 'start'),
          b = get(c, 'end'),
          x = q ? +q[1] : +a[1],
          y = q ? +q[2] : +a[2],
          w = s ? +s[1] : +b[1] - x,
          h = s ? +s[2] : +b[2] - y,
          e = fx(c);
        poly('draw', strokeOf(c), [x, y, x + w, y, x + w, y + h, x, y + h], true);
        const m = 0.9;
        lines(
          c[1],
          e.h < 0 ? x + m : e.h > 0 ? x + w - m : x + w / 2,
          e.v < 0 ? y + m : e.v > 0 ? y + h - m : y + h / 2,
          e,
          0,
          false,
          w - 2 * m,
        );
      }
    } else if (k === 'label') {
      const e = fx(l),
        r = ang(g),
        v = r === 90 || r === 270;
      const t0 = texts.length;
      text(
        'lab',
        +g[1] - (v ? 0.45 : 0),
        +g[2] - (v ? 0 : 0.45),
        l[1],
        { s: e.s, h: r === 180 || r === 270 ? 1 : -1, v: 1, b: e.b },
        v ? 90 : 0,
      );
      names.push([+g[1], +g[2], clean(l[1])]);
      tag(l[1], polys.length, t0);
    } else if (k === 'global_label') {
      const p0 = polys.length,
        t0 = texts.length;
      const e = fx(l),
        r = ang(g),
        P = spin(+g[1], +g[2], r),
        a = e.s * 0.5 + 0.5,
        sh = val(l, 'shape') || 'passive',
        L = /input|bidir|tri/.test(sh) ? a : 0,
        R = /output|bidir|tri/.test(sh) ? a : 0,
        w = wide(l[1], e.s) + 1.1 + L + R,
        o = [...(L ? [[0, 0]] : []), [L, -a], [w - R, -a], ...(R ? [[w, 0]] : []), [w - R, a], [L, a]];
      poly(
        'glob',
        0.1524,
        o.flatMap((q) => P(...q)),
        true,
        'body',
      );
      const t = P(L + 0.55, 0);
      text('glob', t[0], t[1], l[1], { s: e.s, h: r === 180 || r === 270 ? 1 : -1, v: 0, b: e.b }, r % 180 ? 90 : 0);
      names.push([+g[1], +g[2], clean(l[1])]);
      tag(l[1], p0, t0);
    } else if (k === 'hierarchical_label') {
      const p0 = polys.length,
        t0 = texts.length;
      flag('hier', l, g, ang(g), l[1], fx(l));
      names.push([+g[1], +g[2], clean(l[1])]);
      tag(l[1], p0, t0);
    } else if (k === 'sheet') {
      const s = get(l, 'size'),
        x = +g[1],
        y = +g[2],
        w = +s[1],
        h = +s[2];
      poly('sheet', 0.2, [x, y, x + w, y, x + w, y + h, x, y + h], true, 'body');
      let nm = '',
        file = '';
      for (const p of all(l, 'property')) {
        if (/^Sheet ?name$/i.test(p[1])) nm = p[2];
        if (/^Sheet ?file$/i.test(p[1])) file = p[2];
        if (!hidden(p)) {
          const q = get(p, 'at'),
            e = fx(p);
          text('sheet', +q[1], +q[2], /file/i.test(p[1]) ? p[2] : p[2], e, ang(q) % 180 ? 90 : 0);
        }
      }
      for (const p of all(l, 'pin')) {
        const q = get(p, 'at');
        flag('sheet', p, q, (ang(q) + 180) % 360, p[1], fx(p));
        names.push([+q[1], +q[2], '']);
      }
      sheets.push({ name: clean(nm), file, uuid: String(val(l, 'uuid') || ''), x, y, w, h });
    } else if (k === 'image') {
      const d = (get(l, 'data') || []).slice(1).join('');
      if (d.startsWith('iVBOR')) {
        const b = atob(d.slice(0, 44).replace(/\s+/g, '')),
          n = (i) =>
            ((b.charCodeAt(i) << 24) |
              (b.charCodeAt(i + 1) << 16) |
              (b.charCodeAt(i + 2) << 8) |
              b.charCodeAt(i + 3)) >>>
            0,
          sc = (+val(l, 'scale') || 1) * (25.4 / 300),
          w = n(16) * sc,
          h = n(20) * sc;
        (polys.pics = polys.pics || []).push({ x: +g[1] - w / 2, y: +g[2] - h / 2, w, h, d });
      }
    } else if (k === 'symbol') {
      const lib = libs.get(val(l, 'lib_name')) || libs.get(val(l, 'lib_id')),
        x = +g[1],
        y = +g[2],
        a = ((+g[3] || 0) * Math.PI) / 180,
        c = Math.round(Math.cos(a)),
        s = Math.round(Math.sin(a)),
        m = val(l, 'mirror'),
        turn = (u, v) => {
          let p = u * c + v * s,
            q = -u * s + v * c;
          if (m === 'x') q = -q;
          if (m === 'y') p = -p;
          return [p, q];
        },
        at = (u, v) => {
          const q = turn(u, v);
          return [x + q[0], y + q[1]];
        },
        unit = +val(l, 'unit') || 1,
        style = +(val(l, 'convert') ?? val(l, 'body_style') ?? 1) || 1,
        box = [Infinity, Infinity, -Infinity, -Infinity],
        mark = all(l, 'property').find((p) => p[1] === 'Reference')?.[2] || '',
        sign = !!lib && yes(lib, 'power'),
        power = sign || mark[0] === '#',
        dnp = !!get(l, 'dnp') && val(l, 'dnp') === 'yes',
        n0 = polys.length,
        t0 = texts.length,
        i0 = pins.length;
      if (lib) body(lib, unit, style, at, box, power ? 'power' : 'sym');
      const units = new Set(
        lib
          ? all(lib, 'symbol')
              .map((q) => +(q[1].match(/_(\d+)_\d+$/)?.[1] || 0))
              .filter(Boolean)
          : [],
      );
      let ref = '',
        value = '',
        fp = '';
      for (const p of all(l, 'property')) {
        const nm = p[1];
        if (nm === 'Reference') ref = p[2];
        if (nm === 'Value') value = p[2];
        if (nm === 'Footprint') fp = p[2];
        if (hidden(p) || !p[2]) continue;
        const q = get(p, 'at'),
          e = fx(p),
          up = ang(q) % 180 !== 0,
          d = up ? turn(0, -1) : turn(1, 0),
          hz = Math.abs(d[0]) > 0.5,
          fl = hz ? d[0] < 0 : d[1] > 0,
          d2 = up ? turn(1, 0) : turn(0, 1),
          fv = hz ? d2[1] < 0 : d2[0] < 0;
        text(
          power ? 'power' : nm === 'Reference' ? 'ref' : nm === 'Value' ? 'val' : 'field',
          +q[1],
          +q[2],
          nm === 'Reference' && units.size > 1 ? p[2] + String.fromCharCode(64 + unit) : p[2],
          { s: e.s, h: fl ? -e.h : e.h, v: fv ? -e.v : e.v, b: e.b },
          hz ? 0 : 90,
        );
      }
      if (dnp) {
        for (let i = n0; i < polys.length; i++) polys[i].o = 1;
        for (let i = t0; i < texts.length; i++) texts[i].o = 1;
        if (box[0] < box[2]) {
          poly('dnp', 0.25, [box[0], box[1], box[2], box[3]]);
          poly('dnp', 0.25, [box[0], box[3], box[2], box[1]]);
        }
      }
      if (power) {
        const q = pins[i0];
        pins.length = i0;
        if (!q || q[5] === 'power_in' || (!sign && q[5] !== 'power_out')) {
          names.push([...(q ? [q[0], q[1]] : at(0, 0)), clean(value), 'P']);
          tag(value, n0, t0);
        }
      } else {
        for (let i = i0; i < pins.length; i++) {
          pins[i][4] = ref;
          pins[i].length = 5;
        }
      }
      if (power || box[0] > box[2]) continue;
      const me = syms.length,
        part = { ref, value: clean(value), fp: fp.split(':').pop(), dnp, box: [box[0], box[1], box[2], box[3]] };
      syms.push(part);
      // a page used more than once has its own part names on every use
      const inst = {};
      for (const q of all(get(l, 'instances') || [], 'project'))
        for (const w of all(q, 'path')) {
          const r = val(w, 'reference');
          if (r) inst[w[1]] = r;
        }
      if (Object.keys(inst).length > 1) {
        part.inst = inst;
        for (let i = t0; i < texts.length; i++)
          if (texts[i].c === 'ref') {
            texts[i].k = me;
            texts[i].u = texts[i].t.slice(clean(ref).length);
          }
        for (let i = i0; i < pins.length; i++) pins[i][5] = me;
      }
    }
    if (/^(wire|bus|polyline|rectangle|circle|arc|text_box)$/.test(k)) dashed(l, at0);
  }
  function dashed(l, i) {
    const d = dashOf(l);
    if (d) for (; i < polys.length; i++) polys[i].d = d;
  }
  function lines(t, x, y, e, r, flip, wrap) {
    // KiCad keeps line breaks inside one string
    let L = clean(t).split('\n');
    if (wrap)
      L = L.flatMap((q) => {
        const o = [];
        let w = '';
        for (const z of q.split(' ')) {
          if (w && wide(`${w} ${z}`, e.s) > wrap) {
            o.push(w);
            w = z;
          } else w = w ? `${w} ${z}` : z;
        }
        o.push(w);
        return o;
      });
    const st = e.s * 1.62,
      n = L.length,
      h = flip ? -e.h : e.h,
      v = flip ? -e.v : e.v,
      a = v < 0 ? 0 : v > 0 ? -(n - 1) * st : (-(n - 1) * st) / 2;
    L.forEach((q, i) =>
      text('text', r ? x + a + i * st - 0.25 : x, r ? y : y + a + i * st - 0.25, q, { ...e, h, v }, r),
    );
  }
  const T = (k) => clean(tb ? val(tb, k) || '' : ''),
    pics = polys.pics;
  let b = none;
  for (const p of polys) for (let i = 0; i < p.p.length; i += 2) b = grow(b, [p.p[i], p.p[i + 1], p.p[i], p.p[i + 1]]);
  for (const t of texts) b = grow(b, room(t));
  for (const q of pics || []) b = grow(b, [q.x, q.y, q.x + q.w, q.y + q.h]);
  b = b[0] < b[2] ? [b[0] - 4, b[1] - 4, b[2] + 4, b[3] + 4] : [0, 0, W, H];
  return {
    kind: 'sheet',
    uuid,
    name,
    title: T('title') || name.replace(/\.kicad_sch$/i, ''),
    w: W,
    h: H,
    box: b,
    polys: Array.from(polys),
    texts,
    syms,
    sheets,
    pics,
    wires,
    names,
    pins,
    tags,
    info: { rev: T('rev'), date: T('date'), company: T('company') },
  };
}
