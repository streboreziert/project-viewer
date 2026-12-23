// A project as it stands on the floor: parts, their looks, their places and what is hidden
import * as THREE from 'three';
import { fatLines, INK } from './view.js';
import { autoExplode, stackExplode, outward } from './explode.js';
import { mainAxis } from './analyse.js';
const { Vector3, Matrix4, Color, Box3, Quaternion } = THREE;

// ---- colour for parts that come without any ----
const PAL = {
  bone: '#d8d4c7',
  slate: '#4a5a64',
  mist: '#a9c1cc',
  clay: '#cc6735',
  steel: '#c3c8cc',
  brass: '#c8a251',
  moss: '#6f9778',
  sky: '#5e8aac',
  sand: '#c0b192',
  rust: '#a2523a',
  ink: '#33383c',
  copper: '#c27a4d',
  board: '#1f6a4b',
  glass: '#9fc3cf',
  white: '#e9e7e0',
  red: '#b8473a',
  yellow: '#d6ab45',
};
const RULES = [
  [/glass|window|lens|clear|acryl|stikl/i, 'glass'],
  [/copper|coil|winding|\bwire|wound|varš/i, 'copper'],
  [/brass|insert|terminal|gold/i, 'brass'],
  [
    /screw|bolt|\bnut\b|nut[_\s-]|washer|standoff|spacer|shaft|\brod\b|rod[_\s-]|\bpin\b|pin[_\s-]|steel|bearing|spring|rail|fastener|skrūv|\bm\d+\b/i,
    'steel',
  ],
  [/pcb|board|circuit/i, 'board'],
  [/rubber|gasket|o.?ring|\bfoot|feet|bumper|tyre|tire|seal|cable|grip/i, 'ink'],
  [/knob|button|key|switch|dial|lever|handle|crank/i, 'clay'],
  [/tube|pipe|sleeve|barrel/i, 'mist'],
  [/heatsink|alu|bracket|shield|psu/i, 'steel'],
  [/motor|servo|housing|gear|hub|carrier|clamp/i, 'slate'],
  [/panel|case|plate|base|lid|cover|shell|box|frame|enclos|body|front|rear|top|bottom/i, 'bone'],
  [/red\b/i, 'red'],
  [/yellow/i, 'yellow'],
];
const RING = ['bone', 'slate', 'mist', 'clay', 'sand', 'sky', 'moss', 'brass', 'steel', 'rust'];
const METAL = new Set(['steel', 'brass', 'copper']);

const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
const PICK = new Color(INK.pick);

export class Part {
  constructor(model, d, doc) {
    this.model = model;
    this.d = d;
    this.doc = doc;
    this.name = d.name;
    this.kind = d.kind || d.info?.fp || '';
    this.path = d.path || [];
    this.info = d.info;
    this.geo = doc.geos[d.geo];
    this.gi = d.geo;
    this.hidden = false;
    this.ghost = false;
    this.sel = false;
    this.hov = false;
    this.base = new Matrix4().fromArray(d.m);
    this.ex = new Vector3();
    this.tryM = null;
    this.lay = null;
    this.drop = 0;
    this.group = new THREE.Group();
    this.group.matrixAutoUpdate = false;
    this.group.userData.part = this;
    this.wbox = new Box3();
    this.id = ++Part.n;
    this.build();
  }
  build() {
    this.group.clear();
    const g = this.geo;
    this.mesh = null;
    this.edges = null;
    if (!g) return;
    const { mesh, line } = this.model.geom(this.doc, this.gi),
      vc = !!g.col;
    this.color =
      this.color || new Color(...(this.d.color || [190, 190, 185]).map((v) => v / 255)).convertSRGBToLinear();
    const metal = this.d.metal ?? (this.metal ? 0.55 : 0);
    this.mat = new THREE.MeshStandardMaterial({
      color: vc ? '#ffffff' : this.color,
      vertexColors: vc,
      roughness: this.metal ? 0.42 : 0.74,
      metalness: metal,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
      side: g.closed ? THREE.FrontSide : THREE.DoubleSide,
    });
    if (metal > 0.3) {
      this.mat.envMap = this.model.vp.scene.environment;
      this.mat.envMapIntensity = 0.85;
    }
    if (this.d.tex != null && this.doc.tex?.[this.d.tex]) {
      this.mat.map = this.model.texture(this.doc, this.d.tex);
    }
    this.mesh = new THREE.Mesh(mesh, this.mat);
    this.mesh.userData.part = this;
    this.mesh.frustumCulled = true;
    this.group.add(this.mesh);
    if (line) {
      this.emat = new THREE.LineBasicMaterial({
        color: '#15181a',
        transparent: true,
        opacity: 0.86,
        depthWrite: false,
      });
      this.edges = new THREE.LineSegments(line, this.emat);
      this.edges.renderOrder = 2;
      this.group.add(this.edges);
    }
    if (this.d.board && this.doc.board) this.model.buildArt(this);
    this.size = Math.hypot(g.box[3] - g.box[0], g.box[4] - g.box[1], g.box[5] - g.box[2]);
    this.look();
  }
  // colours for the current state
  look() {
    if (!this.mesh) return;
    const v = this.model.style,
      m = this.mat,
      vc = !!this.geo.col,
      c = this.color,
      faded = this.ghost || (this.model.focus && !this.model.focus.has(this) && !this.sel),
      see = v === 'xray' || faded,
      on = this.sel || this.hov;
    m.color.copy(vc || m.map ? new Color('#ffffff') : c);
    m.emissive.set(0, 0, 0);
    m.wireframe = v === 'mesh';
    m.vertexColors = vc && !this.tint;
    if (this.tint) m.color.copy(this.tint);
    if (v === 'lines') {
      m.color.set(this.model.paper ? '#eceae4' : '#0f1011');
      m.vertexColors = false;
      m.envMapIntensity = 0;
    }
    if (this.sel) {
      m.color.lerp(PICK, 0.78);
      m.emissive.copy(PICK).multiplyScalar(0.14);
    } else if (this.hov) m.emissive.setRGB(0.045, 0.05, 0.055);
    const alpha = this.d.alpha ?? (this.glass ? 0.42 : 1),
      tr = see || alpha < 1;
    if (m.transparent !== tr || m.vertexColors !== this._vc) {
      m.needsUpdate = true;
      this._vc = m.vertexColors;
    }
    m.transparent = tr;
    m.opacity = see ? (this.sel ? 0.5 : faded ? 0.07 : 0.16) : alpha;
    m.depthWrite = !tr;
    m.side = this.model.cut || !this.geo.closed ? THREE.DoubleSide : THREE.FrontSide;
    this.mesh.renderOrder = tr ? 3 : 0;
    if (this.edges) {
      const dark = (vc ? 0.16 : lum(c)) < 0.045 && !this.sel,
        e = this.emat;
      e.color.set(
        on
          ? this.sel
            ? '#bfdcff'
            : '#e8f1fb'
          : v === 'lines' || see
            ? this.model.paper
              ? '#31373b'
              : '#b6bec2'
            : this.model.paper
              ? '#1b1f21'
              : dark
                ? '#6d757a'
                : '#14171a',
      );
      e.opacity = faded ? 0.2 : see ? 0.55 : v === 'lines' ? 0.95 : dark ? 0.7 : 0.86;
      this.edges.userData.on = v !== 'plain' && v !== 'mesh' ? true : !!this.sel;
    }
    if (this.art) this.model.lookArt(this, see);
    const vis = !this.hidden && !this.future;
    this.group.visible = vis;
  }
  get shown() {
    return !this.hidden && !this.future && !!this.mesh;
  }
  localBox(o = new Box3()) {
    const b = this.geo.box;
    return o.set(new Vector3(b[0], b[1], b[2]), new Vector3(b[3], b[4], b[5]));
  }
  baseBox() {
    // the true box of a turned part, not the box around its box
    if (!this.geo) return new Box3();
    const e = this.base.elements,
      k = e.join();
    if (this._bk === k && this._bg === this.geo) return this._bb.clone();
    const b = new Box3();
    let sq = true;
    for (let c = 0; c < 3; c++) {
      let n = 0;
      for (let r = 0; r < 3; r++) if (Math.abs(e[4 * c + r]) > 1e-6) n++;
      if (n > 1) sq = false;
    }
    if (sq) this.localBox(b).applyMatrix4(this.base);
    else {
      const P = this.geo.pos,
        o = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
      for (let i = 0; i < P.length; i += 3)
        for (let r = 0; r < 3; r++) {
          const v = e[r] * P[i] + e[4 + r] * P[i + 1] + e[8 + r] * P[i + 2];
          if (v < o[r]) o[r] = v;
          if (v > o[3 + r]) o[3 + r] = v;
        }
      b.min.set(o[0] + e[12], o[1] + e[13], o[2] + e[14]);
      b.max.set(o[3] + e[12], o[4] + e[13], o[5] + e[14]);
    }
    this._bk = k;
    this._bg = this.geo;
    this._bb = b;
    return b.clone();
  }
  // world matrix from every effect that is on
  pose() {
    const M = this.model,
      m = this.group.matrix.copy(this.base);
    if (this.tryM) m.premultiply(this.tryM);
    if (M.exT) m.premultiply(T1.makeTranslation(this.ex.x * M.exT, this.ex.y * M.exT, this.ex.z * M.exT));
    if (this.drop)
      m.premultiply(T1.makeTranslation(this.dropV.x * this.drop, this.dropV.y * this.drop, this.dropV.z * this.drop));
    if (M.layT > 0 && this.lay) {
      const t = Math.min(1, Math.max(0, M.layT * 1.5 - this.lay.late * 0.5)),
        e = t * t * (3 - 2 * t);
      m.decompose(pA, qA, sA);
      this.lay.m.decompose(pB, qB, sB);
      pA.lerp(pB, e);
      pA.z += Math.sin(Math.PI * e) * M.layLift;
      qA.slerp(qB, e);
      m.compose(pA, qA, sA);
    }
    this.group.matrixWorldNeedsUpdate = true;
    if (!this.geo) return;
    if (this.tryM || (M.layT > 0 && this.lay)) this.localBox(this.wbox).applyMatrix4(m);
    else {
      const w = this.wbox.copy(this.baseBox());
      if (M.exT) w.translate(pA.copy(this.ex).multiplyScalar(M.exT));
      if (this.drop) w.translate(pA.copy(this.dropV).multiplyScalar(this.drop));
    }
    this.wbox.translate(M.root.position);
  }
  world(p, o = new Vector3()) {
    return o.set(p[0], p[1], p[2]).applyMatrix4(this.group.matrixWorld);
  }
  dims() {
    const b = this.geo.box,
      s = [b[3] - b[0], b[4] - b[1], b[5] - b[2]],
      q = new Vector3().setFromMatrixScale(this.base);
    return [s[0] * q.x, s[1] * q.y, s[2] * q.z];
  }
  dispose() {
    this.mat?.dispose();
    this.emat?.dispose();
    this.group.removeFromParent();
  }
}
Part.n = 0;
const T1 = new Matrix4(),
  pA = new Vector3(),
  pB = new Vector3(),
  sA = new Vector3(),
  sB = new Vector3(),
  qA = new Quaternion(),
  qB = new Quaternion();

const STENCIL = 0x80,
  CUT = 0x40;
export const LAYER_INK = (id) =>
  ({
    'F.Cu': '#c8453b',
    'B.Cu': '#4d7fc4',
    'F.SilkS': '#e6dfae',
    'B.SilkS': '#d8b0a4',
    'F.Mask': '#b46ad0',
    'B.Mask': '#2f9c95',
    'F.Paste': '#b0a0a4',
    'B.Paste': '#7fb0b4',
  })[id] || ['#86bd7a', '#cf8a45', '#58b7bd', '#cf6d95', '#b7b04e', '#8f86d2'][(parseInt(id.slice(2), 10) - 1) % 6];

export class Model {
  constructor(vp) {
    this.vp = vp;
    this.root = new THREE.Group();
    this.parts = [];
    this.docs = [];
    this.style = 'edges';
    this.exT = 0;
    this.layT = 0;
    this.layLift = 0;
    this.focus = null;
    this.cut = null;
    this.geoms = new Map();
    this.tex = new Map();
    this.sprites = [];
    this.exMode = 'auto';
    this.kit = false;
  }
  geom(doc, gi) {
    const g = doc.geos[gi];
    let e = this.geoms.get(g);
    if (e) return e;
    const b = new THREE.BufferGeometry();
    b.setAttribute('position', new THREE.BufferAttribute(g.pos, 3));
    b.setAttribute('normal', new THREE.BufferAttribute(g.nor, 3));
    b.setIndex(new THREE.BufferAttribute(g.idx, 1));
    if (g.col) {
      const c = new Float32Array(g.col.length);
      for (let i = 0; i < c.length; i++) c[i] = SRGB[g.col[i]];
      b.setAttribute('color', new THREE.BufferAttribute(c, 3));
    }
    if (g.uv) b.setAttribute('uv', new THREE.BufferAttribute(g.uv, 2));
    const x = g.box;
    b.boundingBox = new Box3(new Vector3(x[0], x[1], x[2]), new Vector3(x[3], x[4], x[5]));
    b.boundingSphere = b.boundingBox.getBoundingSphere(new THREE.Sphere());
    b.userData.geo = g;
    let line = null;
    if (g.seg.length) {
      line = new THREE.BufferGeometry();
      line.setAttribute('position', new THREE.BufferAttribute(g.seg, 3));
      line.boundingSphere = b.boundingSphere;
      line.boundingBox = b.boundingBox;
    }
    e = { mesh: b, line };
    this.geoms.set(g, e);
    return e;
  }
  texture(doc, i) {
    const k = doc.tex[i];
    if (!this.tex.has(k)) {
      const t = new THREE.Texture();
      t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.flipY = false;
      createImageBitmap(new Blob([k.bytes], { type: k.type }))
        .then((im) => {
          t.image = im;
          t.needsUpdate = true;
          this.vp.invalidate();
        })
        .catch(() => {});
      this.tex.set(k, t);
    }
    return this.tex.get(k);
  }
  add(doc, o = {}) {
    const from = this.parts.length;
    this.docs.push(doc);
    const list = doc.parts.map((d) => new Part(this, d, doc));
    this.paint(list);
    for (const p of list) {
      this.parts.push(p);
      this.root.add(p.group);
    }
    if (doc.lines || doc.ink || doc.path) this.addLines(doc);
    if (o.kit) this.sideBySide(list);
    if (from && o.beside) this.standBeside(list, from);
    this.refresh();
    return list;
  }
  // choose colours: the file's own, then the name, then size order
  paint(list) {
    const own = list.filter((p) => p.d.color || p.geo?.col || p.d.tex != null).length,
      real = own && new Set(list.map((p) => String(p.d.color))).size > 1,
      bySize = [...new Set(list.map((p) => p.geo))].filter(Boolean).sort((a, b) => b.area - a.area),
      named = new Map();
    for (const p of list) {
      if (!p.geo || p.d.board || p.d.guess) continue;
      const file = p.d.color;
      const black = file && file[0] + file[1] + file[2] < 6;
      if ((file && !black) || p.geo.col || p.d.tex != null) {
        if (file) p.color = new Color(file[0] / 255, file[1] / 255, file[2] / 255).convertSRGBToLinear();
        p.build();
        continue;
      }
      if (black && real) {
        p.color = new Color('#25292c');
        p.build();
        continue;
      }
      const nm = `${p.name} ${p.kind}`,
        r = RULES.find((q) => q[0].test(nm));
      let k = r?.[1];
      if (!k || list.length === 1) {
        const i = bySize.indexOf(p.geo);
        k = named.get(p.geo) || RING[i % RING.length];
        if (list.length === 1) k = 'bone';
      }
      named.set(p.geo, k);
      p.color = new Color(PAL[k]);
      p.metal = METAL.has(k);
      p.glass = k === 'glass';
      p.build();
    }
  }
  sideBySide(list) {
    const it = list
      .filter((p) => p.geo)
      .map((p) => {
        const b = p.baseBox(),
          s = b.getSize(new Vector3());
        return { p, b, w: s.x, d: s.y };
      })
      .sort((a, b) => b.d - a.d);
    const gap = Math.max(2, Math.sqrt(it.reduce((a, i) => a + i.w * i.d, 0) / it.length) * 0.16),
      W = Math.sqrt(it.reduce((a, i) => a + (i.w + gap) * (i.d + gap), 0)) * 1.35;
    let x = 0,
      y = 0,
      row = 0;
    for (const i of it) {
      if (x && x + i.w > W) {
        x = 0;
        y -= row + gap;
        row = 0;
      }
      i.p.base.premultiply(T1.makeTranslation(x - i.b.min.x, y - i.b.max.y, -i.b.min.z));
      x += i.w + gap;
      row = Math.max(row, i.d);
    }
    this.kit = true;
  }
  standBeside(list, from) {
    const a = new Box3(),
      b = new Box3();
    this.parts.slice(0, from).forEach((p) => p.geo && a.union(p.baseBox()));
    list.forEach((p) => p.geo && b.union(p.baseBox()));
    if (a.isEmpty() || b.isEmpty()) return;
    const g = a.getSize(new Vector3()).length() * 0.08;
    const m = new Matrix4().makeTranslation(
      a.max.x - b.min.x + g,
      (a.min.y + a.max.y - b.min.y - b.max.y) / 2,
      a.min.z - b.min.z,
    );
    for (const p of list) p.base.premultiply(m);
  }
  replaceGeo(p, doc, gi, m) {
    p.doc = doc;
    p.gi = gi;
    p.geo = doc.geos[gi];
    if (m) p.base.fromArray(m);
    p.guess = false;
    p.d.guess = false;
    p.art = null;
    p.build();
  }
  refresh() {
    this.place();
    this.explodeVectors();
    this.apply();
  }
  place() {
    // rest on the grid, centred
    const b = new Box3(),
      pts = [];
    for (const p of this.parts)
      if (p.geo) {
        const q = p.baseBox();
        pts.push(q);
        b.union(q);
      }
    for (const l of this.sprites) if (l.userData.box) b.union(l.userData.box);
    if (b.isEmpty()) b.set(new Vector3(-50, -50, 0), new Vector3(50, 50, 1));
    this.raw = b;
    const c = b.getCenter(new Vector3());
    this.root.position.set(-c.x, -c.y, -b.min.z);
    this.root.updateMatrix();
    this.box = b.clone().translate(this.root.position);
    this.box.pts = pts.length && !this.sprites.length ? pts.map((q) => q.translate(this.root.position)) : null;
    this.diag = b.getSize(new Vector3()).length() || 1;
  }
  explodeVectors(deep = this.deep) {
    this.deep = deep;
    const L = this.parts.filter((p) => p.geo),
      B = L.map((p) => {
        const b = p.baseBox();
        return { min: b.min.toArray(), max: b.max.toArray(), area: p.geo.area };
      });
    if (!L.length) return;
    const m = this.exMode,
      r =
        m === 'auto'
          ? autoExplode(
              B,
              deep && !this.docs.some((d) => d.board) && L.length > 5 && L.length < 700
                ? L.map((p, i) => level(p, B[i]))
                : null,
            )
          : m === 'out'
            ? outward(B)
            : stackExplode(B, { x: 0, y: 1, z: 2 }[m]);
    L.forEach((p, i) => {
      p.ex.fromArray(r.off[i]);
      p.seq = r.order[i];
    });
  }
  apply() {
    for (const p of this.parts) p.pose();
    this.root.updateMatrixWorld(true);
    this.onpose?.();
    this.vp.invalidate();
  }
  visible() {
    return this.parts.filter((p) => p.shown);
  }
  bounds(list) {
    const b = new Box3(),
      pts = [];
    for (const p of list || this.visible())
      if (p.geo) {
        b.union(p.wbox);
        pts.push(p.wbox.clone());
      }
    if (list || !this.sprites.length) b.pts = pts;
    if (!list)
      for (const l of this.sprites)
        if (l.visible && l.userData.box) b.union(l.userData.box.clone().translate(this.root.position));
    return b.isEmpty() ? Object.assign(this.box.clone(), { pts: this.box.pts }) : b;
  }
  restyle() {
    for (const p of this.parts) p.look();
    for (const l of this.sprites) l.userData.look?.(this);
    this.vp.invalidate();
  }
  setCut(pl) {
    const on = !!pl !== !!this.cut;
    this.cut = pl;
    const c = pl ? [pl] : null;
    for (const p of this.parts) {
      if (!p.mat) continue;
      for (const m of [p.mat, p.emat, ...(p.art?.mats || [])])
        if (m) {
          if (!!m.clippingPlanes !== !!c) m.needsUpdate = true;
          m.clippingPlanes = c;
        }
    }
    for (const l of this.sprites)
      if (l.material) {
        l.material.clippingPlanes = c;
        l.material.needsUpdate = true;
      }
    if (on) this.restyle();
  }
  meshes() {
    const o = [];
    for (const p of this.parts) if (p.shown && !p.ghost && (!this.focus || this.focus.has(p) || p.sel)) o.push(p.mesh);
    return o;
  }
  lod(cam) {
    // hide outlines and specks that are only a few pixels wide
    const h = this.vp.h,
      o = this.vp.rig.ortho,
      k = h / (2 * Math.tan(Math.PI / 12)),
      dist = this.vp.rig.cur.d;
    for (const p of this.parts) {
      if (!p.edges) continue;
      const d = o ? dist : Math.max(1e-3, p.wbox.distanceToPoint(cam.position)),
        px = (p.size * k) / d;
      p.edges.visible = p.edges.userData.on && px > 15;
      p.mesh.visible = px > 0.9;
      if (p.art) p.art.group.visible = !this.spread;
    }
  }
  addLines(doc) {
    const put = (o) => {
      this.root.add(o);
      this.sprites.push(o);
    };
    for (const l of doc.lines || []) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(l.seg, 3));
      g.computeBoundingBox();
      const m = new THREE.LineBasicMaterial({ color: '#c9d2d6' }),
        o = new THREE.LineSegments(g, m);
      o.userData = {
        box: g.boundingBox.clone(),
        name: l.name,
        look: (M) => m.color.set(M.paper ? '#23282b' : '#c9d2d6'),
      };
      put(o);
    }
    if (doc.ink) {
      const g = flatGeo(doc.ink),
        m = new THREE.MeshBasicMaterial({ color: '#8f9a9f', side: THREE.DoubleSide }),
        o = new THREE.Mesh(g, m);
      g.computeBoundingBox();
      o.position.z = (doc.plate?.t || 0) + 0.02;
      o.updateMatrix();
      o.raycast = () => {};
      o.userData = {
        box: doc.plate ? null : g.boundingBox.clone(),
        name: 'Lettering',
        look: (M) => m.color.set(M.paper ? '#4d5559' : '#8f9a9f'),
      };
      put(o);
    }
    if (doc.path) {
      const P = doc.path,
        g = new THREE.BufferGeometry(),
        c = new Float32Array(P.seg.length);
      for (let i = 0; i < P.cls.length; i++) {
        const q = P.cols[P.cls[i]],
          a = P.cls[i] === 1 ? 0.55 : 1;
        for (let k = 0; k < 2; k++) for (let j = 0; j < 3; j++) c[6 * i + 3 * k + j] = SRGB[q[j]] * a;
      }
      g.setAttribute('position', new THREE.BufferAttribute(P.seg, 3));
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      g.computeBoundingBox();
      const o = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true }));
      const b = new Box3();
      const v = new Vector3();
      for (let i = 0; i < P.cls.length; i++)
        if (P.cls[i] !== 1) for (let k = 0; k < 2; k++) b.expandByPoint(v.fromArray(P.seg, 6 * i + 3 * k));
      o.userData = { box: b.isEmpty() ? g.boundingBox.clone() : b, name: 'Toolpath', path: P };
      put(o);
      this.pathObj = o;
    }
  }
  // ---- printed circuit artwork ----
  buildArt(p) {
    const B = p.doc.board,
      G = new THREE.Group(),
      mats = [],
      z = B.t;
    p.group.add(G);
    const face = flatGeo(B.face),
      layer = (id) => B.layers.find((l) => l.id === id);
    const std = (c, o = {}) => {
      const m = new THREE.MeshStandardMaterial({
        color: new Color(...c.map((v) => v / 255)).convertSRGBToLinear(),
        roughness: o.rough ?? 0.5,
        metalness: o.metal ?? 0,
        side: THREE.DoubleSide,
        flatShading: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -(o.up || 1) * 2,
      });
      mats.push(m);
      return m;
    };
    const only = (m, ref, mask, fn) => {
        m.stencilWrite = true;
        m.stencilRef = ref;
        m.stencilFuncMask = mask;
        m.stencilWriteMask = 0;
        m.stencilFunc = fn;
        return m;
      },
      mark = (bit) => {
        const m = new THREE.MeshBasicMaterial({
          colorWrite: false,
          depthWrite: false,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -12,
        });
        m.stencilWrite = true;
        m.stencilRef = bit;
        m.stencilWriteMask = bit;
        m.stencilFunc = THREE.AlwaysStencilFunc;
        m.stencilZPass = THREE.ReplaceStencilOp;
        mats.push(m);
        return m;
      };
    const put = (g, m, zz, order) => {
      const o = new THREE.Mesh(g, m);
      o.position.z = zz;
      o.renderOrder = order;
      o.raycast = () => {};
      G.add(o);
      return o;
    };
    const HOLES = STENCIL | CUT;
    ['F', 'B'].forEach((s, i) => {
      const zz = i ? 0 : z,
        cu = layer(`${s}.Cu`),
        mk = layer(`${s}.Mask`),
        sk = layer(`${s}.SilkS`),
        [a, b] = B.colors.mask[i],
        q = 4 + i * 10;
      if (B.bores?.idx.length) put(flatGeo(B.bores), mark(CUT), zz, q);
      if (mk) put(flatGeo(mk), mark(STENCIL), zz, q); // holes and mask openings first
      put(face, only(std(a, { rough: 0.38 }), 0, HOLES, THREE.EqualStencilFunc), zz, q + 1);
      if (cu?.idx.length) {
        const g = flatGeo(cu);
        put(g, only(std(b, { rough: 0.36, up: 2 }), 0, HOLES, THREE.EqualStencilFunc), zz, q + 2);
        put(
          g,
          only(std(B.colors.finish, { metal: 0.72, rough: 0.34, up: 2 }), STENCIL, HOLES, THREE.EqualStencilFunc),
          zz,
          q + 3,
        );
      }
      if (B.dots.idx.length)
        put(flatGeo(B.dots), only(std([18, 20, 21], { up: 3, rough: 0.9 }), 0, CUT, THREE.EqualStencilFunc), zz, q + 4);
      if (sk?.cut) put(flatGeo(sk.cut), mark(CUT), zz, q + 5);
      if (sk)
        put(
          flatGeo(sk),
          only(std(B.colors.silk[i], { up: 4, rough: 0.7 }), 0, HOLES, THREE.EqualStencilFunc),
          zz,
          q + 6,
        );
    });
    if (B.barrels?.idx.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(B.barrels.pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(B.barrels.nor, 3));
      g.setIndex(new THREE.BufferAttribute(B.barrels.idx, 1));
      const m = new THREE.MeshStandardMaterial({
        color: new Color(...B.colors.finish.map((v) => v / 255)).convertSRGBToLinear(),
        metalness: 0.7,
        roughness: 0.4,
        side: THREE.DoubleSide,
      });
      mats.push(m);
      put(g, m, 0, 1);
    }
    p.art = { group: G, mats };
    if (this.cut) for (const m of mats) m.clippingPlanes = [this.cut];
  }
  lookArt(p, see) {
    const on = (this.style === 'edges' || this.style === 'plain') && !see;
    p.art.group.visible = on;
    p.art.on = on;
    for (const c of p.art.group.children) c.visible = on;
    if (p.sel) p.art.group.children.forEach((c) => c.material.emissive?.copy(PICK).multiplyScalar(0.12));
    else p.art.group.children.forEach((c) => c.material.emissive?.set(0, 0, 0));
  }
  dispose() {
    for (const p of this.parts) p.dispose();
    for (const e of this.geoms.values()) {
      e.mesh.boundsTree = null;
      e.mesh.dispose();
      e.line?.dispose();
    }
    for (const s of this.sprites) {
      s.geometry?.dispose();
      s.material?.dispose();
    }
    this.root.removeFromParent();
    this.parts = [];
    this.geoms.clear();
  }
}
// a round part whose axis lies level along x or y
function level(p, b) {
  const s = [0, 1, 2].map((k) => b.max[k] - b.min[k]),
    can = [0, 1].filter((a) => Math.abs(s[1 - a] - s[2]) < 0.18 * Math.max(s[1 - a], s[2]));
  if (!can.length) return null;
  const x = mainAxis(p.geo);
  if (!x.round) return null;
  const d = pA.fromArray(x.dir).transformDirection(p.base),
    o = pB.fromArray(x.o).applyMatrix4(p.base),
    a = Math.abs(d.x) > 0.995 ? 0 : Math.abs(d.y) > 0.995 ? 1 : -1;
  if (!can.includes(a)) return null;
  const u = (b.min[1 - a] + b.max[1 - a]) / 2,
    z = (b.min[2] + b.max[2]) / 2;
  return Math.hypot(u - o.getComponent(1 - a), z - o.z) > 0.06 * s[2] + 0.15 ? null : { a, u, z };
}
const flatCache = new WeakMap();
export function flatGeo(l) {
  let g = flatCache.get(l);
  if (g) return g;
  g = new THREE.BufferGeometry();
  const n = l.pos.length / 2,
    p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    p[3 * i] = l.pos[2 * i];
    p[3 * i + 1] = l.pos[2 * i + 1];
  }
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  if (l.net) g.setAttribute('net', new THREE.BufferAttribute(new Float32Array(l.net), 1));
  g.setIndex(new THREE.BufferAttribute(l.idx, 1));
  flatCache.set(l, g);
  return g;
}
export const SRGB = Float32Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
void fatLines;
