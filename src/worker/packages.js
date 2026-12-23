// Plain stand-in bodies for footprints whose 3D model is not at hand. Sizes come
// from the footprint's own outline and pads, heights from the package name.

export class Solid {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.idx = [];
    this.faceOf = [];
    this.col = [];
    this.f = 0;
  }
  quad(a, b, c, d, n, col) {
    const v = this.pos.length / 3;
    for (const p of [a, b, c, d]) {
      this.pos.push(...p);
      this.nor.push(...n);
      this.col.push(...col);
    }
    this.idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
    this.faceOf.push(this.f, this.f);
    this.f++;
  }
  box(x0, y0, z0, x1, y1, z1, c) {
    if (x0 > x1) [x0, x1] = [x1, x0];
    if (y0 > y1) [y0, y1] = [y1, y0];
    if (z0 > z1) [z0, z1] = [z1, z0];
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], c);
    this.quad([x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0], [0, 0, -1], c);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], c);
    this.quad([x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [0, 1, 0], c);
    this.quad([x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [-1, 0, 0], c);
    this.quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], [1, 0, 0], c);
    return this;
  }
  // profile of [radius, z] pairs turned about a vertical axis
  turn(cx, cy, prof, c, n = 28) {
    for (let k = 1; k < prof.length; k++) {
      const [r0, z0] = prof[k - 1],
        [r1, z1] = prof[k],
        dr = r1 - r0,
        dz = z1 - z0,
        l = Math.hypot(dr, dz);
      if (l < 1e-9) continue;
      const nr = dz / l,
        nz = -dr / l,
        v = this.pos.length / 3;
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2,
          x = Math.cos(a),
          y = Math.sin(a);
        this.pos.push(cx + x * r0, cy + y * r0, z0, cx + x * r1, cy + y * r1, z1);
        this.nor.push(x * nr, y * nr, nz, x * nr, y * nr, nz);
        this.col.push(...c, ...c);
      }
      for (let i = 0; i < n; i++) {
        const p = v + 2 * i;
        if (r0 > 1e-9) {
          this.idx.push(p, p + 2, p + 3);
          this.faceOf.push(this.f);
        }
        if (r1 > 1e-9) {
          this.idx.push(p, p + 3, p + 1);
          this.faceOf.push(this.f);
        }
      }
      this.f++;
    }
    return this;
  }
  cyl(cx, cy, r, z0, z1, c, n) {
    return this.turn(
      cx,
      cy,
      [
        [0, z0],
        [r, z0],
        [r, z1],
        [0, z1],
      ],
      c,
      n,
    );
  }
  rod(alongX, lo, hi, u, z, r, c, n = 28) {
    // a round bar lying along x or y
    const at = (t, g) =>
        alongX ? [t, u + Math.cos(g) * r, z + Math.sin(g) * r] : [u + Math.cos(g) * r, t, z + Math.sin(g) * r],
      v = this.pos.length / 3,
      st = (Math.PI * 2) / n;
    for (let i = 0; i <= n; i++) {
      const g = i * st;
      for (const t of [lo, hi]) {
        this.pos.push(...at(t, g));
        this.nor.push(...(alongX ? [0, Math.cos(g), Math.sin(g)] : [Math.cos(g), 0, Math.sin(g)]));
        this.col.push(...c);
      }
    }
    for (let i = 0; i < n; i++) {
      const p = v + 2 * i,
        q = p + 2;
      this.idx.push(...(alongX ? [p, q, q + 1, p, q + 1, p + 1] : [p, p + 1, q + 1, p, q + 1, q]));
      this.faceOf.push(this.f, this.f);
    }
    this.f++;
    for (const [t, s] of [
      [lo, -1],
      [hi, 1],
    ]) {
      const m = this.pos.length / 3;
      for (let i = 0; i < n; i++) {
        this.pos.push(...at(t, i * st));
        this.nor.push(...(alongX ? [s, 0, 0] : [0, s, 0]));
        this.col.push(...c);
      }
      const flip = s > 0 !== alongX;
      for (let i = 1; i < n - 1; i++) {
        this.idx.push(m, m + (flip ? i + 1 : i), m + (flip ? i : i + 1));
        this.faceOf.push(this.f);
      }
      this.f++;
    }
    return this;
  }
  raw() {
    return {
      pos: new Float32Array(this.pos),
      nor: new Float32Array(this.nor),
      idx: new Uint32Array(this.idx),
      faceOf: new Uint32Array(this.faceOf),
      col: new Uint8Array(this.col),
    };
  }
  get empty() {
    return !this.idx.length;
  }
}

const K = {
  black: [32, 34, 37],
  ic: [40, 42, 45],
  tin: [196, 198, 200],
  gold: [212, 175, 96],
  cap: [184, 154, 112],
  res: [30, 31, 34],
  cer: [226, 224, 216],
  white: [232, 230, 222],
  alu: [188, 192, 197],
  steel: [170, 175, 181],
  blue: [47, 92, 158],
  green: [58, 128, 82],
  yellow: [214, 170, 60],
  grey: [92, 97, 102],
  brown: [122, 82, 52],
  pcb: [24, 74, 54],
  ivory: [222, 214, 192],
  red: [192, 62, 48],
  orange: [207, 106, 53],
  clear: [205, 214, 214],
};
const CAP_H = { '0201': 0.3, '0402': 0.5, '0603': 0.8, '0805': 1.2, 1206: 1.6, 1210: 2.2, 1812: 2.4, 2220: 2.6 };
const RES_H = { '0201': 0.23, '0402': 0.35, '0603': 0.45, '0805': 0.5, 1206: 0.55, 1210: 0.55, 2010: 0.6, 2512: 0.6 };

export function bodyFor(o) {
  const nm = o.fp.split(':').pop(),
    lib = o.fp.includes(':') ? o.fp.split(':')[0] : '',
    all = `${lib} ${nm}`,
    ref = (o.ref || '').replace(/[^A-Za-z].*$/, '').toUpperCase();
  if (
    /MountingHole|Fiducial|TestPoint|NetTie|SolderJumper|Logo|Symbol|Tooling|mouse.?bite|kibuzzard|WirePad|BATTAB|REFPOINT|BADMARK|Tag-Connect|Antenna_?PCB|SW_Touch|TouchPad/i.test(
      all,
    ) ||
    /^(TP|HOLE|NPTH|PAD)([-_\d]|$)|^ANT_(?!SMD)/i.test(nm) ||
    /^(H|MH|FID|TP|LOGO|KIBUZZARD|REF)$/.test(ref)
  )
    return null;
  const b = o.body;
  if (!b) return null;
  const [x0, y0, x1, y1] = b,
    w = x1 - x0,
    h = y1 - y0,
    cx = (x0 + x1) / 2,
    cy = (y0 + y1) / 2,
    S = new Solid(),
    t = o.t;
  if (w < 0.1 || h < 0.1 || w > 400 || h > 400) return null;
  const inName = nm.match(/[_-]H(\d+(?:\.\d+)?)(?:mm)?(?=[_.-]|$)/i),
    H = inName ? +inName[1] : 0;
  const smd = o.pads.filter((p) => p.k === 'smd'),
    tht = o.pads.filter((p) => p.k === 'tht');
  const size = (nm.match(/_(\d{4})_/) ||
    nm.match(/(?:^|[^\d])(0201|0402|0603|0805|1206|1210|1812|2010|2512|2220)(?:[^\d]|$)/) ||
    [])[1];
  const long = w >= h;
  const pins = (top, c = K.gold, sq = true) => {
    for (const p of tht) {
      const r = Math.max(0.15, Math.min(0.6, p.d * 0.36));
      if (sq) S.box(p.x - r, p.y - r, -t - 1.4, p.x + r, p.y + r, top, c);
      else S.cyl(p.x, p.y, r, -t - 1.4, top, c, 12);
    }
  };
  const chip = (z, c, ends = K.tin) => {
    const e = Math.min(long ? w : h, 99) * 0.2;
    if (long) {
      S.box(x0 + e, y0, 0.02, x1 - e, y1, z, c);
      S.box(x0, y0, 0, x0 + e, y1, z + 0.01, ends);
      S.box(x1 - e, y0, 0, x1, y1, z + 0.01, ends);
    } else {
      S.box(x0, y0 + e, 0.02, x1, y1 - e, z, c);
      S.box(x0, y0, 0, x1, y0 + e, z + 0.01, ends);
      S.box(x0, y1 - e, 0, x1, y1, z + 0.01, ends);
    }
  };
  const leads = (mid, c = K.tin) => {
    for (const p of smd) {
      const dx = Math.max(x0 - p.x, p.x - x1),
        dy = Math.max(y0 - p.y, p.y - y1);
      if (Math.max(dx, dy) < 0.02) continue;
      const horiz = dx > dy,
        half = (horiz ? p.h : p.w) * 0.36,
        foot = (horiz ? p.w : p.h) * 0.34;
      if (horiz) {
        const s = p.x > cx ? 1 : -1,
          e = s > 0 ? x1 : x0,
          m = e + s * Math.max(0.08, Math.min(Math.abs(p.x - e) * 0.45, 0.6));
        S.box(e, p.y - half, mid - 0.06, m, p.y + half, mid + 0.06, c);
        S.box(m - s * 0.12, p.y - half, 0, m, p.y + half, mid + 0.06, c);
        S.box(m, p.y - half, 0, p.x + s * foot, p.y + half, 0.13, c);
      } else {
        const s = p.y > cy ? 1 : -1,
          e = s > 0 ? y1 : y0,
          m = e + s * Math.max(0.08, Math.min(Math.abs(p.y - e) * 0.45, 0.6));
        S.box(p.x - half, e, mid - 0.06, p.x + half, m, mid + 0.06, c);
        S.box(p.x - half, m - s * 0.12, 0, p.x + half, m, mid + 0.06, c);
        S.box(p.x - half, m, 0, p.x + half, p.y + s * foot, 0.13, c);
      }
    }
  };
  const ic = (z, off = 0.08, c = K.ic) => {
    S.box(x0, y0, off, x1, y1, z, c);
    const p1 = o.pads.find((p) => p.n === '1');
    if (p1 && w > 1.4 && h > 1.4) {
      const r = Math.min(w, h) * 0.07,
        ix = Math.max(x0 + r * 2.6, Math.min(x1 - r * 2.6, p1.x)),
        iy = Math.max(y0 + r * 2.6, Math.min(y1 - r * 2.6, p1.y));
      S.cyl(ix, iy, r, z - 0.01, z + 0.012, K.grey, 20);
    }
  };
  const pitch = () => {
    let d = 2.54;
    for (const p of tht)
      for (const q of tht)
        if (p !== q) {
          const e = Math.hypot(p.x - q.x, p.y - q.y);
          if (e < d && e > 0.4) d = e;
        }
    return d;
  };

  const shield = /Shield|SMS-20\d/i.test(all) || ref === 'SH',
    modul =
      /Pi_?Pico|Raspberry|Arduino|_Nano|DevKit|NodeMCU|Teensy|Module/i.test(all) &&
      !/ESP32-(WROOM|WROVER|S3|C3|MINI)|ESP8266|RM2/i.test(nm) &&
      w > 14;
  const coin = nm.match(/(?:^|\D)(10|12|16|20|23|24|30)(12|16|20|25|30|32|50|54|77)(?!\d)/),
    tube =
      nm.match(/(?:^|\D)(10|14|16|18|21|26)(250|280|340|430|440|500|650|700)(?!\d)/) ||
      (/AAA/.test(nm) ? [0, 10.5, 445] : /(^|[^A-Z])AA([^A-Z]|$)/.test(nm) ? [0, 14.5, 505] : null),
    batt = /Batter|Coin|18650|21700|^BAT|^BT/i.test(all) || /^(BT|BAT)$/.test(ref);
  if (batt && coin) {
    // coin cell under a spring strap
    const big = smd.filter((p) => p.w * p.h > 40).sort((p, q) => q.w * q.h - p.w * p.h)[0],
      ox = big ? big.x : cx,
      oy = big ? big.y : cy,
      r = +coin[1] / 2,
      z = 0.7,
      top = z + coin[2] / 10,
      ends = o.pads.filter((p) => p !== big && p.k !== 'np');
    S.turn(
      ox,
      oy,
      [
        [0, z - 0.6],
        [r - 0.7, z - 0.6],
        [r, z],
        [r, top - 0.25],
        [r - 0.25, top],
        [0, top],
      ],
      K.steel,
      56,
    );
    if (ends.length === 2) {
      const [p, q] = ends,
        hz = Math.abs(p.x - q.x) > Math.abs(p.y - q.y),
        k = Math.min(3.2, r * 0.36);
      if (hz) {
        const a = Math.min(p.x, q.x),
          b2 = Math.max(p.x, q.x);
        S.box(a, oy - k, top, b2, oy + k, top + 0.4, K.alu);
        for (const v of [a, b2]) S.box(v - 0.4, oy - k, 0, v + 0.4, oy + k, top + 0.4, K.alu);
      } else {
        const a = Math.min(p.y, q.y),
          b2 = Math.max(p.y, q.y);
        S.box(ox - k, a, top, ox + k, b2, top + 0.4, K.alu);
        for (const v of [a, b2]) S.box(ox - k, v - 0.4, 0, ox + k, v + 0.4, top + 0.4, K.alu);
      }
    }
  } else if (batt && tube) {
    // round cells in a tray
    const d = +tube[1],
      L = Math.min(tube[2] / 10, (long ? w : h) - 3),
      n = Math.max(1, Math.round((long ? h : w) / (d + 3))),
      m = long ? cx : cy,
      z = d / 2 + 1.4,
      across = long ? h : w;
    S.box(x0, y0, 0.05, x1, y1, 1.2, K.black);
    for (const s of [0, 1]) {
      if (long) S.box(s ? x1 - 1.3 : x0, y0, 1.2, s ? x1 : x0 + 1.3, y1, d * 0.72, K.black);
      else S.box(x0, s ? y1 - 1.3 : y0, 1.2, x1, s ? y1 : y0 + 1.3, d * 0.72, K.black);
    }
    for (let i = 0; i < n; i++) {
      const u = (long ? y0 : x0) + (across * (i + 0.5)) / n,
        s = i % 2 ? -1 : 1;
      S.rod(long, m - L / 2, m + L / 2, u, z, d / 2 - 0.15, d > 15 ? K.blue : K.green, 36);
      const e = m + (s * L) / 2;
      S.rod(long, Math.min(e, e + s * 1), Math.max(e, e + s * 1), u, z, d * 0.17, K.tin, 20);
    }
    pins(0.4, K.tin, false);
  } else if (/microSD|_SD_|SD_Card|Card_?Reader|TF-?\d|SIM_|_SIM|nanoSIM|Memory_?Card/i.test(all)) {
    S.box(x0, y0, 0.02, x1, y1, H || (w > 22 && h > 22 ? 2.9 : 1.8), K.steel);
    leads(0.3, K.gold);
  } else if (shield) {
    S.box(x0, y0, 0, x1, y1, H || Math.min(5, Math.max(1.6, Math.min(w, h) * 0.12)), K.alu);
  } else if (/LCD|OLED|TFT|Display|E-?Paper|E-?Ink|7.?Seg|KCPSA/i.test(all)) {
    const z = H || Math.min(9, Math.max(2.6, Math.min(w, h) * 0.12));
    S.box(x0, y0, 0.3, x1, y1, z, K.black);
    S.box(x0 + w * 0.07, y0 + h * 0.12, z - 0.01, x1 - w * 0.07, y1 - h * 0.12, z + 0.06, [52, 66, 74]);
    pins(0.4, K.gold);
  } else if (modul) {
    const z = /Socket/i.test(nm) ? 9 : tht.length ? 2.6 : 0.1;
    if (z > 0.2) {
      const P = new Map();
      for (const p of tht) {
        const k = Math.round((long ? p.y : p.x) * 2);
        (P.get(k) || P.set(k, []).get(k)).push(p);
      }
      for (const l of P.values())
        if (l.length > 2) {
          const X = l.map((p) => p.x),
            Y = l.map((p) => p.y);
          S.box(
            Math.min(...X) - 1.27,
            Math.min(...Y) - 1.27,
            0,
            Math.max(...X) + 1.27,
            Math.max(...Y) + 1.27,
            z,
            K.black,
          );
        }
    }
    S.box(x0, y0, z, x1, y1, z + 1.1, K.pcb);
    const a = Math.min(w, h) * 0.17;
    S.box(cx - a, cy - a, z + 1.1, cx + a, cy + a, z + 2, K.ic);
    if (long) S.box(x0 - 0.8, cy - 4, z + 1.1, x0 + 5, cy + 4, z + 3.7, K.steel);
    else S.box(cx - 4, y1 - 5, z + 1.1, cx + 4, y1 + 0.8, z + 3.7, K.steel);
    pins(0.4, K.gold);
  } else if (/Toroid/i.test(nm)) {
    const r = Math.min(w, h) / 2,
      z = H || Math.max(4, r * 0.55);
    S.turn(
      cx,
      cy,
      [
        [r * 0.52, 0.4],
        [r * 0.9, 0.4],
        [r, z * 0.2 + 0.4],
        [r, z * 0.8 + 0.4],
        [r * 0.9, z + 0.4],
        [r * 0.52, z + 0.4],
        [r * 0.46, z * 0.5 + 0.4],
        [r * 0.52, 0.4],
      ],
      K.yellow,
      44,
    );
    pins(0.5, K.tin, false);
  } else if (tht.length === 2 && !smd.length && /Axial|DO-?(15|34|35|41|201)|Resistor_THT.*Horizontal/i.test(all)) {
    // a body on two bent wires
    const r = Math.min(w, h) / 2,
      z = r + 0.3,
      D = /^D|Diode|DO-/i.test(nm),
      c = D ? (/DO-?3[45]/i.test(nm) ? K.orange : K.black) : /^L|Inductor/i.test(all) ? K.green : K.cer,
      u = long ? cy : cx,
      a = long ? x0 : y0,
      e = long ? x1 : y1;
    S.rod(long, a, e, u, z, r, c, 24);
    for (const q of tht) {
      const v = long ? q.x : q.y;
      if (v < a) S.rod(long, v, a, u, z, 0.3, K.tin, 12);
      else if (v > e) S.rod(long, e, v, u, z, 0.3, K.tin, 12);
    }
    if (D) {
      const k = o.pads.find((q) => q.n === '1' || q.n === 'K'),
        v = k ? (long ? k.x : k.y) : a - 1,
        L = e - a,
        f = v < (a + e) / 2 ? a + L * 0.12 : e - L * 0.26;
      S.rod(long, f, f + L * 0.14, u, z, r + 0.02, K.tin, 24);
    }
    pins(z, K.tin, false);
  } else if (
    (/^(R|RES|R_Array)[_\d]|Resistor_SMD|^R\d{4}/i.test(nm) && !tht.length) ||
    (ref === 'R' && smd.length === 2 && !tht.length)
  )
    chip(RES_H[size] || 0.5, K.res);
  else if (/CP_Elec|CAP-SMD_BD|^CE_|^MVE|^MVY/i.test(nm)) {
    const z = H || +(nm.match(/x(\d+(?:\.\d+)?)/)?.[1] || 5.5),
      r = Math.min(w, h) / 2;
    S.box(x0, y0, 0, x1, y1, 0.9, K.black);
    S.turn(
      cx,
      cy,
      [
        [0, 0.9],
        [r * 0.95, 0.9],
        [r * 0.95, z - 0.3],
        [r * 0.88, z],
        [0, z],
      ],
      K.alu,
      40,
    );
  } else if (/^CP?_Radial|CP_/i.test(nm) && tht.length) {
    const r = Math.min(w, h) / 2,
      z = H || Math.max(7, r * 2 * 1.35 + 2);
    S.turn(
      cx,
      cy,
      [
        [0, 0.3],
        [r, 0.3],
        [r, z - 0.4],
        [r * 0.9, z],
        [0, z],
      ],
      K.black,
      44,
    );
    S.cyl(cx, cy, r * 0.8, z - 0.05, z + 0.02, K.alu, 40);
    pins(0.4, K.tin, false);
  } else if (/^C_Rect|FKS|MKS|MKT|C_Disc|Film/i.test(nm) || (ref === 'C' && tht.length)) {
    S.box(
      x0,
      y0,
      0.3,
      x1,
      y1,
      H || Math.max(6, Math.min(w, h) * 1.45),
      /Disc/i.test(nm) ? K.orange : /Film|FKP|MKP/i.test(nm) ? K.blue : K.yellow,
    );
    pins(0.4, K.tin, false);
  } else if (/LED/i.test(all) && tht.length) {
    const v = `${o.value} ${nm}`.toLowerCase(),
      c = /green/.test(v)
        ? K.green
        : /yellow|amber/.test(v)
          ? K.yellow
          : /blue/.test(v)
            ? K.blue
            : /white|clear/.test(v)
              ? K.clear
              : K.red,
      r = (Math.min(w, h) / 2) * 0.92,
      z = H || r * 2 * 1.75;
    S.turn(
      cx,
      cy,
      [
        [0, 0.4],
        [r * 1.12, 0.4],
        [r * 1.12, 1.4],
        [r, 1.4],
        [r, z - r],
        [r * 0.92, z - r * 0.6],
        [r * 0.7, z - r * 0.28],
        [r * 0.38, z - r * 0.07],
        [0, z],
      ],
      c,
      28,
    );
    pins(0.5, K.tin);
  } else if (/LED/i.test(all) || /^(LED)$/.test(ref)) {
    const z = CAP_H[size] ? CAP_H[size] * 0.85 : Math.max(0.6, Math.min(1.6, Math.min(w, h) * 0.4));
    if (smd.length <= 2) chip(z, K.white, K.gold);
    else {
      S.box(x0, y0, 0, x1, y1, z, K.white);
      S.cyl(cx, cy, Math.min(w, h) * 0.38, z - 0.01, z + 0.02, K.clear, 28);
      leads(z * 0.35);
    }
  } else if (
    (/^(D|SMA|SMB|SMC|SOD|DO-214\w*|VD)([_-]|\d|$)|SOD-|Diode_SMD|MELF/i.test(nm) ||
      (ref === 'D' && !/SOT|SC-|DFN|QFN/i.test(nm))) &&
    smd.length === 2
  ) {
    const z = /SMC/.test(nm) ? 2.4 : /SM[AB]/.test(nm) ? 2.2 : /SOD-323|SOD-523|0402|0603/.test(nm) ? 0.7 : 1.15;
    S.box(x0, y0, 0.1, x1, y1, z, K.black);
    const k = smd.find((p) => p.n === '1' || p.n === 'K') || smd[0];
    if (long) {
      const e = k.x < cx ? x0 + w * 0.12 : x1 - w * 0.24;
      S.box(e, y0 - 0.005, z - 0.02, e + w * 0.12, y1 + 0.005, z + 0.01, K.tin);
    } else {
      const e = k.y < cy ? y0 + h * 0.12 : y1 - h * 0.24;
      S.box(x0 - 0.005, e, z - 0.02, x1 + 0.005, e + h * 0.12, z + 0.01, K.tin);
    }
    leads(z * 0.35);
  } else if (/^C[_\d]|Capacitor_SMD|^C\d{4}/i.test(nm) || (ref === 'C' && smd.length === 2))
    chip(CAP_H[size] || Math.min(w, h) * 0.8, K.cap);
  else if (/^(L|FB|FERRITE|IND)[_\d-]|Inductor/i.test(all) || /^(L|FB)$/.test(ref)) {
    const z = H || CAP_H[size] || Math.min(9, Math.max(1, Math.min(w, h) * 0.45));
    if (smd.length === 2 && CAP_H[size]) chip(z, K.grey);
    else {
      S.box(x0, y0, 0.05, x1, y1, z, K.grey);
      pins(0.4, K.tin, false);
    }
  } else if (/Crystal|XTAL|Oscillator|OSC/i.test(all) || /^(Y|X)$/.test(ref)) {
    S.box(x0, y0, 0.02, x1, y1, H || (tht.length ? 3.6 : 0.8), K.alu);
    pins(0.3, K.tin, false);
  } else if (/IDC|Box_?Header|Shroud/i.test(nm) && !/Horizontal/i.test(nm)) {
    const z = 9,
      g = 1;
    S.box(x0, y0, 0.1, x1, y1, 2.4, K.black);
    S.box(x0, y0, 2.4, x1, y0 + g, z, K.black);
    S.box(x0, y1 - g, 2.4, x1, y1, z, K.black);
    S.box(x0, y0 + g, 2.4, x0 + g, y1 - g, z, K.black);
    S.box(x1 - g, y0 + g, 2.4, x1, y1 - g, z, K.black);
    if (tht.length) pins(7.6, K.gold);
    else
      for (const p of smd) {
        const px = Math.max(x0 + w * 0.32, Math.min(x1 - w * 0.32, p.x)),
          py = Math.max(y0 + 2, Math.min(y1 - 2, p.y));
        S.box(px - 0.3, py - 0.3, 2.4, px + 0.3, py + 0.3, 7.6, K.gold);
      }
    leads(0.4, K.gold);
  } else if (/PinHeader|Pin_Header|Header_\d|HDR|^PL[SD]-/i.test(nm)) {
    const p = pitch(),
      hz = /Horizontal|RightAngle/i.test(nm);
    if (!tht.length) S.box(x0, y0, 0.2, x1, y1, 3, K.black);
    else {
      const X = tht.map((q) => q.x),
        Y = tht.map((q) => q.y),
        a = p / 2;
      S.box(Math.min(...X) - a, Math.min(...Y) - a, 0, Math.max(...X) + a, Math.max(...Y) + a, p, K.black);
      pins(hz ? p * 0.6 : H || p + 6, K.gold);
      if (hz)
        for (const q of tht) {
          const ex = cx - q.x,
            out = Math.abs(x1 - q.x) > Math.abs(x0 - q.x) ? x1 : x0;
          S.box(q.x, q.y - 0.32, p * 0.5 - 0.32, out, q.y + 0.32, p * 0.5 + 0.32, K.gold);
          void ex;
        }
    }
  } else if (/PinSocket|Socket_Strip|FemaleHeader|^PB[SD]-/i.test(nm)) {
    S.box(x0, y0, 0, x1, y1, H || 8.5, K.black);
    for (const q of tht)
      S.box(q.x - 0.4, q.y - 0.4, (H || 8.5) - 0.02, q.x + 0.4, q.y + 0.4, (H || 8.5) + 0.015, K.grey);
    pins(0.1, K.gold);
  } else if (/USB/i.test(all)) {
    S.box(x0, y0, 0.05, x1, y1, H || (/_A_|Type-?A\b/i.test(nm) && !/-C/i.test(nm) ? 7 : 3.2), K.steel);
    pins(0.3, K.tin);
  } else if (/JST|Molex|Conn|XH|PH-|FPC|FFC|_WTB|Terminal|Phoenix|Header/i.test(all) || /^(J|CN|CON|P)$/.test(ref)) {
    if (/Jack|Audio|PJ[-_]?\d|3\.5mm|6\.35/i.test(all)) jack();
    else if (/UFL|U\.FL|IPEX|MHF/i.test(all)) {
      S.box(x0, y0, 0, x1, y1, 0.35, K.white);
      S.cyl(cx, cy, 0.95, 0.3, 1.25, K.gold, 24);
    } else if (/SMA_|Coaxial|BNC/i.test(all)) {
      const up = /Vertical/i.test(nm);
      S.box(x0, y0, 0, x1, y1, up ? 1.8 : Math.min(6.4, Math.min(w, h)), K.gold);
      if (up) S.cyl(cx, cy, 3.1, 1.8, 9.4, K.gold, 28);
      pins(0.3, K.gold, false);
    } else {
      const z =
        H ||
        (/FPC|FFC|FH\d/i.test(nm)
          ? 2
          : /_SH_|SH_SM|_GH_|_ZH_|1\.0/i.test(nm)
            ? 2.95
            : /Phoenix|Terminal/i.test(all)
              ? 11
              : /_PH_/.test(nm)
                ? 6
                : /_XH_/.test(nm)
                  ? 7
                  : Math.min(9, Math.max(2, Math.min(w, h) * 0.8)));
      S.box(x0, y0, 0.05, x1, y1, z, /Phoenix|Terminal/i.test(all) ? K.green : K.ivory);
      leads(0.5);
      pins(0.4, K.tin);
    }
  } else if (/Jack|Audio|WQP|PJ[-_]?\d|Thonk/i.test(all)) jack();
  else if (
    /RotaryEncoder|EC11|EC09|Potentiometer|Alps_RK|RK09|Alpha_RD|_pot\b|^R[DAEKV]\d{3,}|^RV09|NSJ12|^CA6V/i.test(
      all.replace(/^\S+ /, ''),
    ) ||
    /Potentiometer|Rotary/i.test(all) ||
    ref === 'RV'
  ) {
    const z = 6.6,
      top = H || 20,
      sl = /slide|RS\d|Slider/i.test(all);
    if (/^CA6V|TRIM/i.test(nm)) {
      S.box(x0, y0, 0.1, x1, y1, 4.8, K.blue);
      S.cyl(cx, cy, Math.min(w, h) * 0.3, 4.8, 5.2, K.white, 24);
    } else if (sl) {
      S.box(x0, y0, 0, x1, y1, 7, K.steel);
      if (long) S.box(cx - 2, cy - 0.6, 7, cx + 2, cy + 0.6, 15, K.black);
      else S.box(cx - 0.6, cy - 2, 7, cx + 0.6, cy + 2, 15, K.black);
    } else {
      const s = Math.min(w, h),
        bx = cx,
        by = cy;
      S.box(x0, y0, 0, x1, y1, z, K.grey);
      S.cyl(bx, by, Math.min(3.5, s * 0.3), z, z + 5, K.steel, 28);
      S.cyl(bx, by, Math.min(3, s * 0.26), z + 5, Math.max(top, z + 7), K.alu, 28);
    }
    pins(0.4, K.tin);
  } else if (/Cherry|_MX|Kailh|Gateron|Choc/i.test(nm)) {
    S.box(cx - 7, cy - 7, 0, cx + 7, cy + 7, 11.4, K.black);
    S.box(cx - 2, cy - 0.6, 11.4, cx + 2, cy + 0.6, 15, K.red);
    S.box(cx - 0.6, cy - 2, 11.4, cx + 0.6, cy + 2, 15, K.red);
    pins(0.3, K.tin, false);
  } else if (/MSx|MDx|\dSP\dT|Toggle/i.test(nm)) {
    const z = H || 9.5;
    S.box(x0, y0, 0, x1, y1, z, K.steel);
    S.cyl(cx, cy, 2.9, z, z + 8.5, K.alu, 28);
    S.turn(
      cx,
      cy,
      [
        [1.1, z + 8.5],
        [1.5, z + 17],
        [1.1, z + 18.4],
        [0, z + 18.6],
      ],
      K.alu,
      20,
    );
    pins(0.3, K.tin);
  } else if (/SPDT|DPDT|SP3T|Slide|PCM12|MSK12/i.test(nm)) {
    const z = H || Math.min(4, Math.max(1.4, Math.min(w, h) * 0.32));
    S.box(x0, y0, 0, x1, y1, z, K.steel);
    const a = Math.min(w, h) * 0.22;
    S.box(cx - a, cy - a, z, cx + a, cy + a, z + 0.9, K.black);
    leads(0.3);
    pins(0.3, K.tin);
  } else if (/^SW|Button|Switch|Tact|SPFSC|^B3F|^B3U|^TL\d{4}|EVQ/i.test(all) || /^(SW|S|BTN)$/.test(ref)) {
    const s = Math.min(w, h),
      z = Math.min(H ? H * 0.75 : 99, s < 3 ? 1.2 : s < 5 ? 2 : 3.5);
    S.box(x0, y0, 0, x1, y1, z, K.steel);
    S.cyl(cx, cy, s * 0.27, z, H || z + (s < 5 ? 0.6 : 1.5), K.black, 28);
    leads(0.3);
    pins(0.3, K.tin);
  } else if (/ESP32|ESP8266|WROOM|WROVER|nRF|Module|RFM|RN\d{2}/i.test(all) && w > 9) {
    S.box(x0, y0, 0, x1, y1, 0.8, K.black);
    S.box(x0 + w * 0.06, y0 + h * 0.05, 0.8, x1 - w * 0.06, y1 - h * (h > w ? 0.28 : 0.06), 3.1, K.alu);
  } else if (/TO-?220|TO-?247|TO-?3P|TO-?126/i.test(nm)) {
    const z = /247|3P/i.test(nm) ? 24 : 18;
    if (/Horizontal/i.test(nm)) S.box(x0, y0, 0.1, x1, y1, 4.6, K.black);
    else {
      S.box(x0, y0, 3, x1, y1, z * 0.62, K.black);
      if (long) S.box(x0, y1 - h * 0.3, z * 0.55, x1, y1, z, K.alu);
      else S.box(x1 - w * 0.3, y0, z * 0.55, x1, y1, z, K.alu);
    }
    pins(3.2, K.tin);
  } else if (/TO-?252|TO-?263|DPAK|D2PAK/i.test(nm)) {
    S.box(x0, y0, 0.05, x1, y1, /263|D2PAK/i.test(nm) ? 4.4 : 2.3, K.ic);
    leads(0.8);
  } else if (/TO-?92/i.test(nm)) {
    S.cyl(cx, cy, Math.min(w, h) / 2, 3, 7.8, K.black, 28);
    pins(3.1, K.tin);
  } else if (/DIP|DIL/i.test(nm) && tht.length) {
    S.box(x0, y0, 0.5, x1, y1, /Socket/i.test(nm) ? 4.4 : 3.9, K.ic);
    pins(1.8, K.tin);
  } else if (/QFN|DFN|SON|LGA|MLF|LFCSP|UQFN|BGA|CSP|WLP|XSON|USON/i.test(nm))
    ic(H || (/BGA/i.test(nm) ? 1.1 : /CSP|WLP/i.test(nm) ? 0.5 : 0.8), 0.02);
  else if (/SOT-?223/i.test(nm)) {
    ic(1.65);
    leads(0.6);
  } else if (/SOT|SC-?70|TSOT|SOIC|SOP|SO-|TSSOP|MSOP|SSOP|QFP|QFJ|PLCC|Package_SO|TI_SO/i.test(all)) {
    const z =
      H ||
      (/SOT-?[3589]\d\d|SC-?70/i.test(nm)
        ? 0.95
        : /SOT|TSOT/i.test(nm)
          ? 1.1
          : /TSSOP|MSOP|SSOP|VSSOP/i.test(nm)
            ? 1.1
            : /QFP/i.test(nm)
              ? 1.5
              : 1.65);
    ic(z);
    leads(z * 0.48);
  } else if (/Buzzer|Speaker/i.test(all) || ref === 'BZ' || ref === 'LS') {
    const z = H || Math.min(9, Math.max(2.4, Math.min(w, h) * 0.45));
    if (Math.abs(w - h) < 0.6) S.cyl(cx, cy, Math.min(w, h) / 2, 0.1, z, K.black, 40);
    else S.box(x0, y0, 0.1, x1, y1, z, K.black);
    pins(0.4, K.tin, false);
  } else if (/Relay/i.test(all) || ref === 'K') {
    S.box(x0, y0, 0.2, x1, y1, H || 15, K.blue);
    pins(0.4, K.tin);
  } else if (/Heatsink/i.test(all) || ref === 'HS') {
    S.box(x0, y0, 0, x1, y1, H || 20, K.alu);
  } else if (/Fuse/i.test(all) || ref === 'F') {
    if (smd.length === 2 && size) chip(0.6, K.white);
    else {
      S.box(x0, y0, 0.2, x1, y1, H || Math.min(12, Math.max(2, Math.min(w, h))), K.black);
      pins(0.4, K.tin);
    }
  } else if (/Varistor|RV_Disc/i.test(all)) {
    S.box(x0, y0, 1, x1, y1, H || Math.max(w, h) + 1, K.blue);
    pins(1.2, K.tin);
  } else if (/Transformer/i.test(all) || ref === 'T') {
    S.box(x0, y0, 0.2, x1, y1, H || Math.min(30, Math.min(w, h) * 0.8), K.brown);
    pins(0.4, K.tin);
  } else if (ref === 'R' && tht.length === 2) {
    const r = Math.min(w, h) / 2;
    if (long) turnX(x0, x1, cy, r);
    else S.box(x0, y0, 0.2, x1, y1, r * 2, K.cer);
    pins(r, K.tin, false);
  } else {
    ic(H || Math.min(12, Math.max(0.8, Math.min(w, h) * (tht.length ? 0.6 : 0.32))));
    leads(0.4);
    pins(0.4, K.tin);
  }

  function jack() {
    const up = /Vertical|QingPu|WQP|PJ3[016]|PJ398|Thonk/i.test(nm) && !/Horizontal|PJ-?3[23]\d/i.test(nm),
      z = H || (up ? 10 : 5),
      r = Math.min(3.9, Math.min(w, h) * 0.38);
    S.box(x0, y0, 0, x1, y1, z, K.black);
    if (up) {
      S.cyl(cx, cy, r, z, z + 4.5, K.steel, 32);
      S.cyl(cx, cy, r * 0.46, z + 4.45, z + 4.52, K.black, 24);
    }
    leads(0.4);
    pins(0.3, K.tin);
  }
  function turnX(a, bx, y, r) {
    S.rod(true, a, bx, y, r + 0.2, r, K.cer, 20);
  }
  return S.empty ? null : S.raw();
}
