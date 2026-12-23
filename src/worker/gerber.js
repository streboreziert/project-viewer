// Gerber and drill files, put back together into a board
import { Flat, circle, arcPts } from './flat.js';

const text = (b) => new TextDecoder('latin1').decode(b);
const EXT = {
  gtl: 'F.Cu',
  gbl: 'B.Cu',
  gts: 'F.Mask',
  gbs: 'B.Mask',
  gto: 'F.SilkS',
  gbo: 'B.SilkS',
  gtp: 'F.Paste',
  gbp: 'B.Paste',
  gko: 'Edge.Cuts',
  gm1: 'Edge.Cuts',
  gml: 'Edge.Cuts',
  gm: 'Edge.Cuts',
  gko1: 'Edge.Cuts',
};
export function gerberLayer(name, head) {
  const n = name.split('/').pop().toLowerCase(),
    x = n.split('.').pop();
  const f = head.match(/TF\.FileFunction,([^*]+)\*/)?.[1];
  if (f) {
    const w = f.split(',');
    const side = /top/i.test(f) ? 'F' : /bot/i.test(f) ? 'B' : '';
    if (/^Copper/i.test(f)) return side ? `${side}.Cu` : `In${+w[1].slice(1) - 1}.Cu`;
    if (/^Soldermask/i.test(f)) return `${side}.Mask`;
    if (/^Legend/i.test(f)) return `${side}.SilkS`;
    if (/^Paste/i.test(f)) return `${side}.Paste`;
    if (/^Profile/i.test(f)) return 'Edge.Cuts';
    if (/plated/i.test(f)) return 'drill';
    return null;
  }
  if (/edge.?cuts|outline|profile|boardoutline/.test(n)) return 'Edge.Cuts';
  const inner = n.match(/in(\d+)_?cu|inner.?layer.?(\d+)|\.g(\d+)$|\.gl?(\d+)$/);
  if (inner) return `In${inner[1] || inner[2] || inner[3] || inner[4]}.Cu`;
  if (EXT[x]) return EXT[x];
  const s = /(^|[^a-z])(f|top|front)([^a-z]|_|$)|toplayer|topsilk|topsolder|toppaste/.test(n)
    ? 'F'
    : /(^|[^a-z])(b|bot|bottom|back)([^a-z]|_|$)|bottomlayer|bottomsilk|bottomsolder/.test(n)
      ? 'B'
      : '';
  if (!s) return null;
  if (/silk|legend/.test(n)) return `${s}.SilkS`;
  if (/mask/.test(n)) return `${s}.Mask`;
  if (/paste/.test(n)) return `${s}.Paste`;
  if (/cu|copper|layer/.test(n)) return `${s}.Cu`;
  return null;
}
export const isGerber = (s) => /%FS[LTD]?A?X\d\dY\d\d\*%/.test(s) || /%MO(MM|IN)\*%/.test(s);
export const isDrill = (s) => /^\s*M48/m.test(s) && /T\d+/.test(s);

function readGerber(src, F0, netId, edge, cut) {
  let F = F0;
  let fx = 1e-6,
    k = 1,
    x = 0,
    y = 0,
    cur = null,
    mode = 1,
    region = null,
    clear = false,
    net = 0,
    clears = 0;
  const ap = new Map(),
    mac = new Map();
  const num = (s) => (s.includes('.') ? +s : +s * fx) * k;
  const strokes = [];
  let run = null;
  const flush = () => {
    if (!run) return;
    if (edge) edge.push(run.p);
    else if (run.w > 0) F.path(run.p, run.w, run.net);
    run = null;
  };
  const flash = (a, X, Y) => {
    if (!a || clear) return;
    const pl = (p) => {
      const o = p.slice();
      for (let i = 0; i < o.length; i += 2) {
        o[i] += X;
        o[i + 1] += Y;
      }
      return o;
    };
    if (a.t === 'C') F.disc(X, Y, a.p[0] / 2, net);
    else if (a.t === 'R') {
      const [w, h] = a.p;
      F.convex(pl([-w / 2, -h / 2, w / 2, -h / 2, w / 2, h / 2, -w / 2, h / 2]), net);
    } else if (a.t === 'O') {
      const [w, h] = a.p,
        r = Math.min(w, h) / 2;
      w > h ? F.line(X - w / 2 + r, Y, X + w / 2 - r, Y, h, net) : F.line(X, Y - h / 2 + r, X, Y + h / 2 - r, w, net);
    } else if (a.t === 'P') F.convex(pl(circle(0, 0, a.p[0] / 2, Math.max(3, a.p[1] | 0))), net);
    else if (mac.has(a.t)) macro(mac.get(a.t), a.raw, X, Y);
  };
  const macro = (body, par, X, Y) => {
    const v = {};
    par.forEach((q, i) => {
      v[i + 1] = q;
    });
    const ev = (e) => {
      e = e.replace(/\$(\d+)/g, (_, n) => `(${v[n] ?? 0})`).replace(/x/gi, '*');
      if (!/^[\d.+\-*/()\s e]*$/i.test(e)) return 0;
      try {
        return Function(`return (${e || 0})`)();
      } catch {
        return 0;
      }
    };
    const rot = (p, d) => {
      const a = (d * Math.PI) / 180,
        c = Math.cos(a),
        s = Math.sin(a),
        o = [];
      for (let i = 0; i < p.length; i += 2) o.push(X + p[i] * c - p[i + 1] * s, Y + p[i] * s + p[i + 1] * c);
      return o;
    };
    for (const ln of body) {
      if (ln[0] === '0') continue;
      const eq = ln.match(/^\$(\d+)=(.*)$/);
      if (eq) {
        v[eq[1]] = ev(eq[2]);
        continue;
      }
      const q = ln.split(',').map(ev),
        t = q[0];
      if (t !== 0 && q[1] === 0 && t !== 6 && t !== 7) continue;
      if (t === 1) {
        const c = rot([q[3] * k, q[4] * k], q[5] || 0);
        F.disc(c[0], c[1], (q[2] * k) / 2, net);
      } else if (t === 20 || t === 2) {
        const a = [q[3] * k, q[4] * k],
          b = [q[5] * k, q[6] * k],
          w = (q[2] * k) / 2,
          l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
          nx = (-(b[1] - a[1]) / l) * w,
          ny = ((b[0] - a[0]) / l) * w;
        F.convex(
          rot([a[0] + nx, a[1] + ny, a[0] - nx, a[1] - ny, b[0] - nx, b[1] - ny, b[0] + nx, b[1] + ny], q[7] || 0),
          net,
        );
      } else if (t === 21) {
        const w = (q[2] * k) / 2,
          h = (q[3] * k) / 2,
          cx = q[4] * k,
          cy = q[5] * k;
        F.convex(rot([cx - w, cy - h, cx + w, cy - h, cx + w, cy + h, cx - w, cy + h], q[6] || 0), net);
      } else if (t === 4) {
        const n = q[2],
          p = [];
        for (let i = 0; i < n; i++) p.push(q[3 + 2 * i] * k, q[4 + 2 * i] * k);
        F.poly(rot(p, q[5 + 2 * n] || 0), net);
      } else if (t === 5) F.convex(rot(circle(q[3] * k, q[4] * k, (q[5] * k) / 2, q[2]), q[6] || 0), net);
      else if (t === 7) F.ring(X + q[1] * k, Y + q[2] * k, (q[4] * k) / 2, (q[3] * k) / 2, net);
    }
  };
  // extended commands sit between percent signs, the rest ends at a star
  const re = /%([^%]*)%|([^*%]+)\*/g;
  for (let m; (m = re.exec(src));) {
    if (m[1] !== undefined) {
      const parts = m[1]
        .replace(/[\r\n]/g, '')
        .split('*')
        .filter(Boolean);
      const c = parts[0] || '';
      if (c.startsWith('FS')) {
        const d = c.match(/X(\d)(\d)/);
        if (d) fx = 10 ** -d[2];
      } else if (c.startsWith('MO')) k = c.includes('IN') ? 25.4 : 1;
      else if (c.startsWith('AM')) mac.set(c.slice(2), parts.slice(1));
      else if (c.startsWith('AD')) {
        const d = c.match(/^ADD(\d+)([^,]+),?(.*)$/);
        if (d) {
          const p = d[3] ? d[3].split('X').map(Number) : [];
          ap.set(+d[1], {
            t: d[2],
            raw: p,
            p: 'CRO'.includes(d[2]) && d[2].length === 1 ? p.map((q) => q * k) : d[2] === 'P' ? [p[0] * k, p[1]] : p,
          });
        }
      } else if (c.startsWith('LP')) {
        flush();
        clear = c[2] === 'C' && !cut;
        F = c[2] === 'C' && cut ? cut : F0;
        if (c[2] === 'C') clears++;
      } else if (c.startsWith('TO.N')) {
        flush();
        net = netId(c.slice(5).split(',')[0]);
      } else if (c === 'TD' || c.startsWith('TD.N')) {
        flush();
        net = 0;
      }
      continue;
    }
    const c = m[2].replace(/[\r\n\s]/g, '');
    if (!c || c.startsWith('G04')) continue;
    const g = [...c.matchAll(/G(\d+)/g)].map((q) => +q[1]);
    for (const q of g) {
      if (q === 1 || q === 2 || q === 3) mode = q;
      else if (q === 36) {
        flush();
        region = [];
      } else if (q === 37) {
        if (region && !clear)
          for (const p of region)
            if (edge) edge.push(p);
            else F.poly(p, net);
        region = null;
      } else if (q === 70) k = 25.4;
      else if (q === 71) k = 1;
    }
    const X = c.match(/X([+-]?[\d.]+)/),
      Y = c.match(/Y([+-]?[\d.]+)/),
      D = c.match(/D0*(\d+)$/),
      nx = X ? num(X[1]) : x,
      ny = Y ? num(Y[1]) : y;
    if (D && +D[1] >= 10) {
      flush();
      cur = ap.get(+D[1]);
      continue;
    }
    if (!X && !Y && !D) continue;
    const d = D ? +D[1] : 1;
    if (d === 2) {
      flush();
      if (region) region.push([nx, ny]);
    } else if (d === 3) {
      flush();
      flash(cur, nx, ny);
    } else if (!clear) {
      let p = [nx, ny];
      if (mode !== 1) {
        const I = c.match(/I([+-]?[\d.]+)/),
          J = c.match(/J([+-]?[\d.]+)/),
          cx = x + (I ? num(I[1]) : 0),
          cy = y + (J ? num(J[1]) : 0),
          a0 = Math.atan2(y - cy, x - cx);
        let sw = Math.atan2(ny - cy, nx - cx) - a0;
        const T = Math.PI * 2;
        if (mode === 3) {
          while (sw <= 1e-9) sw += T;
        } else while (sw >= -1e-9) sw -= T;
        p = arcPts(cx, cy, Math.hypot(x - cx, y - cy), a0, sw).slice(2);
      }
      if (region) {
        if (!region.length) region.push([x, y]);
        region.at(-1).push(...p);
      } else {
        const w = cur ? (cur.t === 'C' ? cur.p[0] : cur.t === 'R' || cur.t === 'O' ? Math.min(...cur.p) : 0.1) : 0;
        if (!run) run = { p: [x, y], w, net };
        run.p.push(...p);
      }
    }
    x = nx;
    y = ny;
  }
  flush();
  void strokes;
  return clears;
}

function readDrill(src, holes, plated) {
  const inch = /INCH|M72/.test(src),
    k = inch ? 25.4 : 1,
    tool = new Map();
  let d = 0.3,
    x = 0,
    y = 0,
    down = false,
    path = null;
  const fmt = src.match(/FILE_FORMAT=(\d):(\d)/),
    tz = /[,\s]TZ/.test(src),
    dec = fmt ? +fmt[2] : inch ? 4 : 3,
    int = fmt ? +fmt[1] : inch ? 2 : 3;
  const num = (s) => {
    if (s.includes('.')) return +s * k;
    const neg = s[0] === '-',
      q = s.replace(/[+-]/, '');
    const v = tz ? +q / 10 ** dec : +q.padEnd(int + dec, '0') / 10 ** dec;
    return (neg ? -v : v) * k;
  };
  const slot = (p) => {
    const l = Math.hypot(p[2] - p[0], p[3] - p[1]),
      a = Math.atan2(p[3] - p[1], p[2] - p[0]),
      r = d / 2,
      o = [...arcPts(p[0], p[1], r, a + Math.PI / 2, Math.PI), ...arcPts(p[2], p[3], r, a - Math.PI / 2, Math.PI)];
    holes.push({ p: l < 1e-6 ? circle(p[0], p[1], r) : o, d, x: (p[0] + p[2]) / 2, y: (p[1] + p[3]) / 2, plated });
  };
  let head = true;
  for (const raw of src.split(/\r?\n/)) {
    const l = raw.trim();
    if (!l || l[0] === ';') continue;
    const t = l.match(/^T0*(\d+)(?:.*?C([\d.]+))?/);
    if (t) {
      if (t[2]) tool.set(t[1], +t[2] * k);
      if (!head) d = tool.get(t[1]) ?? d;
      continue;
    }
    if (l === '%' || l === 'M95') {
      head = false;
      continue;
    }
    if (/^M30|^M00/.test(l)) break;
    if (/^M15/.test(l)) {
      down = true;
      path = [x, y];
      continue;
    }
    if (/^M1[67]/.test(l)) {
      if (path?.length >= 4)
        for (let i = 2; i < path.length; i += 2) slot([path[i - 2], path[i - 1], path[i], path[i + 1]]);
      down = false;
      path = null;
      continue;
    }
    const s = l.match(
      /^(?:G0*[01])?(?:X([+-]?[\d.]+))?(?:Y([+-]?[\d.]+))?(?:G85(?:X([+-]?[\d.]+))?(?:Y([+-]?[\d.]+))?)?$/,
    );
    if (!s || (!s[1] && !s[2])) continue;
    if (s[1]) x = num(s[1]);
    if (s[2]) y = num(s[2]);
    if (s[3] || s[4]) {
      const x2 = s[3] ? num(s[3]) : x,
        y2 = s[4] ? num(s[4]) : y;
      slot([x, y, x2, y2]);
      x = x2;
      y = y2;
    } else if (down) path.push(x, y);
    else if (!/^G0*0/.test(l)) holes.push({ p: circle(x, y, d / 2), d, x, y, plated });
  }
}

export function parseGerbers(files) {
  const L = new Map(),
    nets = [''],
    ix = new Map([
      ['', 0],
      ['N/C', 0],
    ]),
    edge = [],
    holes = [],
    used = [],
    info = { thickness: 1.6, mask: [null, null], silk: [null, null], finish: '' };
  let clears = 0;
  const netId = (n) => {
    let i = ix.get(n);
    if (i === undefined) {
      i = nets.length;
      nets.push(n);
      ix.set(n, i);
    }
    return i;
  };
  for (const [name, bytes] of files) {
    const s = text(bytes);
    if (/\.gbrjob$/i.test(name)) {
      try {
        const j = JSON.parse(new TextDecoder().decode(bytes));
        info.thickness = j.GeneralSpecs?.BoardThickness || 1.6;
        info.finish = j.GeneralSpecs?.Finish || '';
        for (const m of j.MaterialStackup || []) {
          if (/mask/i.test(m.Type) && m.Color) {
            const i = /top|F\.Mask/i.test(m.Name || '') ? 0 : 1;
            info.mask[i] = m.Color;
          }
          if (/legend/i.test(m.Type) && m.Color) info.silk[/top|F\./i.test(m.Name || '') ? 0 : 1] = m.Color;
        }
      } catch {
        /* ignore */
      }
      continue;
    }
    if (isDrill(s)) {
      readDrill(s, holes, !/npth|non.?plated/i.test(name + s.slice(0, 600)));
      used.push(name);
      continue;
    }
    if (!isGerber(s)) continue;
    const id = gerberLayer(name, s.slice(0, 4000));
    if (!id || id === 'drill') continue;
    if (id === 'Edge.Cuts') {
      readGerber(s, new Flat(), netId, edge);
      used.push(name);
      continue;
    }
    if (!L.has(id)) L.set(id, new Flat());
    const cut = new Flat();
    clears += readGerber(s, L.get(id), netId, null, /SilkS/.test(id) ? cut : null);
    if (!cut.empty) L.set(id + '~cut', cut);
    used.push(name);
  }
  if (!used.length) throw new Error('UNREADABLE');
  const n = (s) => (s === 'F.Cu' ? 0 : s === 'B.Cu' ? 999 : +(s.match(/\d+/)?.[0] || 500));
  const copper = [...L.keys()].filter((k) => /\.Cu$/.test(k)).sort((a, b) => n(a) - n(b));
  return {
    L,
    copper: copper.length ? copper : ['F.Cu', 'B.Cu'],
    nets,
    edge,
    holes,
    vias: [],
    comps: [],
    info,
    format: 'gerber',
    used,
    clears,
  };
}
