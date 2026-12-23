// GLB, FBX and DAE go through three.js, then become plain parts like the rest
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { ColladaLoader } from 'three/addons/loaders/ColladaLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export async function meshesFrom(kind, f, files) {
  const byName = new Map(files.map((q) => [q.name.toLowerCase(), q])),
    urls = [];
  const near = new Map();
  for (const q of files)
    if (/^(bin|png|jpg|jpeg|webp|ktx2|tga|bmp)$/.test(q.ext) && kind !== 'x') near.set(q.name.toLowerCase(), q);
  const mgr = new THREE.LoadingManager(),
    ready = new Map();
  if (f.ext !== 'glb')
    for (const [n, q] of near) {
      if (ready.size > 200) break;
      const u = URL.createObjectURL(new Blob([await q.bytes()]));
      urls.push(u);
      ready.set(n, u);
    }
  mgr.setURLModifier((u) => {
    if (/^(blob|data):/.test(u)) return u;
    const n = decodeURIComponent(u).replace(/\\/g, '/').split('/').pop().toLowerCase();
    return ready.get(n) || u;
  });
  const b = await f.bytes();
  let root, k;
  if (kind === 'glb') {
    const L = new GLTFLoader(mgr);
    L.setMeshoptDecoder(MeshoptDecoder);
    const g = await new Promise((r, j) =>
      L.parse(b.buffer, '', r, (e) => j(new Error(/draco/i.test(String(e)) ? 'DRACO' : 'UNREADABLE'))),
    );
    root = g.scene || g.scenes[0];
    k = 1000;
  } else if (kind === 'fbx') {
    root = new FBXLoader(mgr).parse(b.buffer, '');
    k = 10;
  } else {
    const c = new ColladaLoader(mgr).parse(new TextDecoder().decode(b), '');
    root = c.scene;
    k = 1000;
  }
  root.updateMatrixWorld(true);
  const R = new THREE.Matrix4().makeRotationX(Math.PI / 2),
    parts = [],
    tex = [],
    tix = new Map(),
    v = new THREE.Vector3();
  const generic = (s) => !s || /^(mesh|object|node|geometry|group|scene|root|untitled)?[_\s\d.]*$/i.test(s);
  const box = new THREE.Box3().setFromObject(root),
    sz = box.getSize(v).length();
  let note;
  if (kind !== 'fbx' && sz > 6) {
    k = 1;
    note = `This file gives its size as ${sz.toFixed(0)} metres, so it is read as millimetres.`;
  } // some tools write millimetres
  const list = [];
  root.traverse((o) => {
    if (o.isMesh && o.geometry?.attributes.position) list.push(o);
  });
  for (const o of list) {
    const g = o.geometry,
      P = g.attributes.position,
      N = g.attributes.normal,
      U = g.attributes.uv,
      C = g.attributes.color,
      M = R.clone().multiply(o.matrixWorld),
      nm = new THREE.Matrix3().getNormalMatrix(M),
      n = P.count,
      pos = new Float32Array(n * 3),
      nor = N ? new Float32Array(n * 3) : null,
      q = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      if (o.isSkinnedMesh) {
        o.getVertexPosition(i, q);
        q.applyMatrix4(M);
      } else q.fromBufferAttribute(P, i).applyMatrix4(M);
      q.multiplyScalar(k).toArray(pos, 3 * i);
      if (nor)
        q.fromBufferAttribute(N, i)
          .applyMatrix3(nm)
          .normalize()
          .toArray(nor, 3 * i);
    }
    let idx = g.index ? new Uint32Array(g.index.array) : Uint32Array.from({ length: n }, (_, i) => i);
    if (M.determinant() < 0)
      for (let i = 0; i < idx.length; i += 3) {
        const t = idx[i];
        idx[i] = idx[i + 1];
        idx[i + 1] = t;
      }
    const path = [];
    for (let p = o.parent; p && p !== root; p = p.parent) if (!generic(p.name)) path.unshift(p.name);
    const mats = Array.isArray(o.material) ? o.material : [o.material],
      groups = mats.length > 1 && g.groups.length ? g.groups : [{ start: 0, count: idx.length, materialIndex: 0 }];
    for (const gr of groups) {
      const m = mats[gr.materialIndex] || mats[0],
        c = m?.color ? m.color.clone().convertLinearToSRGB() : null;
      let t = null,
        uv = null;
      const im = m?.map?.image;
      if (im && U) {
        if (!tix.has(im)) {
          try {
            const cv = new OffscreenCanvas(im.width, im.height);
            cv.getContext('2d').drawImage(im, 0, 0);
            const bl = await cv.convertToBlob({ type: 'image/png' });
            tix.set(im, tex.length);
            tex.push({ type: 'image/png', bytes: new Uint8Array(await bl.arrayBuffer()) });
          } catch {
            tix.set(im, null);
          }
        }
        t = tix.get(im);
        if (t != null) {
          uv = new Float32Array(n * 2);
          for (let i = 0; i < n; i++) {
            uv[2 * i] = U.getX(i);
            uv[2 * i + 1] = U.getY(i);
          }
        }
      }
      let col = null;
      if (C && t == null) {
        col = new Uint8Array(n * 3);
        const cc = new THREE.Color();
        for (let i = 0; i < n; i++) {
          cc.setRGB(C.getX(i), C.getY(i), C.getZ(i)).convertLinearToSRGB();
          col[3 * i] = cc.r * 255;
          col[3 * i + 1] = cc.g * 255;
          col[3 * i + 2] = cc.b * 255;
        }
      }
      const ix = groups.length > 1 ? idx.slice(gr.start, gr.start + gr.count) : idx,
        use = trimTo(pos, nor && !bent(pos, nor, ix) ? nor : null, uv, col, ix);
      parts.push({
        name: !generic(o.name) ? o.name : path.at(-1) || (generic(m?.name) ? '' : m.name),
        path: !generic(o.name) ? path : path.slice(0, -1),
        color: c && !col ? [Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)] : null,
        tex: t ?? undefined,
        alpha: m?.transparent && m.opacity < 0.98 ? Math.max(0.15, m.opacity) : undefined,
        metal: m?.metalness > 0.4 ? Math.min(0.7, m.metalness) : undefined,
        raw: use,
      });
    }
  }
  urls.forEach((u) => URL.revokeObjectURL(u));
  void byName;
  if (!parts.length) throw new Error('UNREADABLE');
  return { parts, note, tex: tex.length ? tex : undefined };
}
// normals smeared over sharp corners look wrong, so those get worked out again
function bent(P, N, idx) {
  const st = Math.max(3, Math.ceil(idx.length / 12000) * 3);
  let bad = 0,
    all = 0;
  for (let t = 0; t < idx.length; t += st) {
    const a = 3 * idx[t],
      b = 3 * idx[t + 1],
      c = 3 * idx[t + 2],
      x1 = P[b] - P[a],
      y1 = P[b + 1] - P[a + 1],
      z1 = P[b + 2] - P[a + 2],
      x2 = P[c] - P[a],
      y2 = P[c + 1] - P[a + 1],
      z2 = P[c + 2] - P[a + 2],
      x = y1 * z2 - z1 * y2,
      y = z1 * x2 - x1 * z2,
      z = x1 * y2 - y1 * x2,
      l = Math.hypot(x, y, z);
    if (!(l > 0)) continue;
    for (const v of [a, b, c]) {
      all++;
      if ((x * N[v] + y * N[v + 1] + z * N[v + 2]) / l < 0.72) bad++;
    }
  }
  return all > 0 && bad > all * 0.2;
}
function trimTo(pos, nor, uv, col, idx) {
  const map = new Int32Array(pos.length / 3).fill(-1);
  let n = 0;
  const I = new Uint32Array(idx.length);
  for (let i = 0; i < idx.length; i++) {
    const v = idx[i];
    if (map[v] < 0) map[v] = n++;
    I[i] = map[v];
  }
  const P = new Float32Array(n * 3),
    N = nor && new Float32Array(n * 3),
    U = uv && new Float32Array(n * 2),
    C = col && new Uint8Array(n * 3);
  map.forEach((m, v) => {
    if (m < 0) return;
    for (let k = 0; k < 3; k++) {
      P[3 * m + k] = pos[3 * v + k];
      if (N) N[3 * m + k] = nor[3 * v + k];
      if (C) C[3 * m + k] = col[3 * v + k];
    }
    if (U) {
      U[2 * m] = uv[2 * v];
      U[2 * m + 1] = uv[2 * v + 1];
    }
  });
  return { pos: P, nor: N, uv: U, col: C, idx: I };
}
