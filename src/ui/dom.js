// Tiny DOM helpers, icons, menus and messages
export function h(tag, props, ...kids) {
  const [t, ...cls] = tag.split('.');
  const e = document.createElement(t || 'div');
  if (cls.length) e.className = cls.join(' ');
  for (const k in props || {}) {
    const v = props[k];
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k === 'data') Object.assign(e.dataset, v);
    else if (k in e && typeof v !== 'string') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  put(e, kids);
  return e;
}
export function put(e, kids) {
  for (const k of kids.flat(9))
    if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
}
export const clear = (e) => {
  e.replaceChildren();
  return e;
};
export const $ = (s, r = document) => r.querySelector(s);

const P = {
  plus: 'M10 4v12M4 10h12',
  menu: 'M4 6h12M4 10h12M4 14h12',
  close: 'M5.5 5.5l9 9M14.5 5.5l-9 9',
  down: 'M6 8l4 4 4-4',
  right: 'M8 6l4 4-4 4',
  left: 'M12 6l-4 4 4 4',
  check: 'M4.5 10.5l3.5 3.5 7.5-8',
  full: 'M12 4h4v4M16 4l-5 5M8 16H4v-4M4 16l5-5',
  panel:
    'M3.5 5.5a1.5 1.5 0 0 1 1.5-1.5h10a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5zM12.5 4v12',
  cube: 'M10 2.8l6.2 3.5v7.4L10 17.2l-6.2-3.5V6.3zM3.8 6.3L10 9.8l6.2-3.5M10 9.8v7.4',
  explode: 'M10 2.6l5.6 2.8L10 8.2 4.4 5.4zM4.4 10l5.6 2.8 5.6-2.8M4.4 14.4l5.6 2.8 5.6-2.8',
  section: 'M10 2.8l6.2 3.5v7.4L10 17.2l-6.2-3.5V6.3zM4.5 3.2l11 13.6',
  shade: 'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM12.2 5.6a6.2 6.2 0 0 1-6.6 8.6',
  hand: 'M7 10.5V5.2a1.2 1.2 0 0 1 2.4 0V9M9.4 9V4.2a1.2 1.2 0 0 1 2.4 0V9M11.8 9.2V5.4a1.2 1.2 0 0 1 2.4 0v6.4c0 3-1.8 5.2-4.6 5.2-2.2 0-3.4-1-4.5-2.9L3.6 11.6c-.6-1.2.9-2.1 1.8-1.1L7 12.2',
  wrench:
    'M12.6 3.4a4 4 0 0 0-4.5 5.3L3.4 13.4a1.7 1.7 0 0 0 0 2.4l.8.8a1.7 1.7 0 0 0 2.4 0l4.7-4.7a4 4 0 0 0 5.3-4.5l-2.5 2.5-2.4-.6-.6-2.4z',
  stack: 'M10 3l6.5 3.4L10 9.8 3.5 6.4zM3.5 10l6.5 3.4 6.5-3.4M3.5 13.6L10 17l6.5-3.4',
  pointer: 'M5 3.5l10.4 6.2-4.7 1.1-2.3 4.3z',
  ruler: 'M12.6 3.2l4.2 4.2-9.4 9.4-4.2-4.2zM10.6 5.2l1.7 1.7M8.4 7.4l2.4 2.4M6.2 9.6l1.7 1.7',
  box: 'M5 5h10v10H5zM3.6 3.6h2.8v2.8H3.6zM13.6 3.6h2.8v2.8h-2.8zM3.6 13.6h2.8v2.8H3.6zM13.6 13.6h2.8v2.8h-2.8z',
  note: 'M10 3.5c-3.9 0-7 2.6-7 5.9 0 1.9 1 3.5 2.6 4.6L5 16.8l3-1.6c.6.1 1.3.2 2 .2 3.9 0 7-2.6 7-6s-3.1-5.9-7-5.9z',
  share: 'M10 12.5V3.5M6.8 6.4L10 3.2l3.2 3.2M4 11.5v3A1.5 1.5 0 0 0 5.5 16h9a1.5 1.5 0 0 0 1.5-1.5v-3',
  save: 'M10 3.5v9M6.8 9.4L10 12.6l3.2-3.2M4 14.5v.5A1.5 1.5 0 0 0 5.5 16.5h9A1.5 1.5 0 0 0 16 15v-.5',
  eye: 'M2.5 10S5.2 5 10 5s7.5 5 7.5 5-2.7 5-7.5 5-7.5-5-7.5-5zM10 7.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4z',
  eyeoff:
    'M4 4l12 12M8.2 5.2A8 8 0 0 1 10 5c4.8 0 7.5 5 7.5 5a13 13 0 0 1-2.3 2.8M5.3 6.6A12.6 12.6 0 0 0 2.5 10s2.7 5 7.5 5a7.6 7.6 0 0 0 3.2-.7M8.4 8.5a2.2 2.2 0 0 0 3.1 3.1',
  folder:
    'M3 6a1.5 1.5 0 0 1 1.5-1.5h3.3L9.5 6.3h6A1.5 1.5 0 0 1 17 7.8v6.7a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 14.5z',
  file: 'M5.5 3h5.8L15 6.7v8.8A1.5 1.5 0 0 1 13.5 17h-8A1.5 1.5 0 0 1 4 15.5v-11A1.5 1.5 0 0 1 5.5 3zM11 3v4h4',
  image:
    'M4.5 4h11A1.5 1.5 0 0 1 17 5.5v9a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 14.5v-9A1.5 1.5 0 0 1 4.5 4zM3.5 14l4-4 3 3 2-2 4 4M13 7.2v.1',
  board:
    'M5 5h10v10H5zM8 8h4v4H8zM7.5 5V2.8M12.5 5V2.8M7.5 17.2V15M12.5 17.2V15M5 7.5H2.8M5 12.5H2.8M17.2 7.5H15M17.2 12.5H15',
  bolt: 'M6.3 3.5h7.4v3.7H6.3zM8 7.2h4v9.3H8zM8 9.8l4-1M8 12.3l4-1M8 14.8l4-1',
  sch: 'M7 4.6v10.8L15 10zM2.5 7.4H7M2.5 12.6H7M15 10h2.5',
  drawing: 'M3.5 15.5l5-10 8 10zM8.5 5.5v0M6 12.5h7.6',
  path: 'M4 15.5c0-3 3-3 6-3s6 0 6-3-3-3-6-3H5M7 4L4.5 6.5 7 9',
  text: 'M5 5h10M5 8.5h10M5 12h10M5 15.5h6',
  zip: 'M5.5 3h9A1.5 1.5 0 0 1 16 4.5v11a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 4 15.5v-11A1.5 1.5 0 0 1 5.5 3zM9 3v1.5h2V6H9v1.5h2V9H9v3h2.5',
  play: 'M7 4.5l8 5.5-8 5.5z',
  pause: 'M7 5v10M13 5v10',
  back: 'M4 8h8a4 4 0 0 1 0 8H7M7 4.8L3.8 8 7 11.2',
  flip: 'M10 3v14M7.5 6L3.5 14h4zM12.5 6l4 8h-4z',
  search: 'M9 4a5 5 0 1 0 0 10A5 5 0 0 0 9 4zM12.7 12.7L16.5 16.5',
  camera:
    'M4.5 6h2.3l1.2-1.8h4L13.2 6h2.3A1.5 1.5 0 0 1 17 7.5v6.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 14V7.5A1.5 1.5 0 0 1 4.5 6zM10 8a2.7 2.7 0 1 0 0 5.4A2.7 2.7 0 0 0 10 8z',
  copy: 'M7.5 7.5h8v8h-8zM12.5 7.5v-3h-8v8h3',
  trash: 'M4.5 6h11M8 6V4h4v2M6 6l.6 10h6.8L14 6',
  refresh: 'M15.8 8.5A6 6 0 0 0 4.8 7.3M4.5 4v3.5H8M4.2 11.5a6 6 0 0 0 11 1.2M15.5 16v-3.5H12',
  only: 'M10 6.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2',
  spin: 'M10 5c3.9 0 7 1.3 7 3s-3.1 3-7 3-7-1.3-7-3 3.1-3 7-3zM3 8v3c0 1.6 2.6 2.8 6 3M12.5 12.2l-3 1.8 3 1.8',
  help: 'M7.6 7.7A2.4 2.4 0 0 1 10 5.5c1.4 0 2.4.9 2.4 2.1 0 1.9-2.4 1.9-2.4 3.9M10 14.3v.1',
  move: 'M10 3v14M3 10h14M10 3L8 5M10 3l2 2M10 17l-2-2M10 17l2-2M3 10l2-2M3 10l2 2M17 10l-2-2M17 10l-2 2',
  minus: 'M4 10h12',
  warn: 'M10 3.5l7 12.5H3zM10 8v4M10 14v.1',
  link: 'M8.5 11.5l3-3M7 9.5l-1.8 1.8a2.5 2.5 0 0 0 3.5 3.5L10.5 13M13 10.5l1.8-1.8a2.5 2.5 0 0 0-3.5-3.5L9.5 7',
};
export const icon = (n, s = 20) => {
  const e = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  e.setAttribute('viewBox', '0 0 20 20');
  e.setAttribute('width', s);
  e.setAttribute('height', s);
  e.setAttribute('aria-hidden', 'true');
  e.classList.add('i');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', P[n] || P.file);
  e.append(p);
  return e;
};

export const btn = (label, ic, onclick, o = {}) =>
  h(
    'button.' + (o.cls || 'btn'),
    {
      type: 'button',
      onclick,
      title: o.title || (o.bare ? label : undefined),
      'aria-label': label,
      disabled: o.disabled,
      'aria-pressed': o.on == null ? undefined : String(!!o.on),
    },
    ic && icon(ic, o.size || 20),
    !o.bare && h('span', null, label),
  );

// ---- floating menus ----
let openPop = null;
export function closePop() {
  if (openPop) {
    const p = openPop;
    openPop = null;
    p.el.remove();
    p.anchor?.setAttribute?.('aria-expanded', 'false');
    p.onclose?.();
  }
}
export const popOpen = () => openPop;
export function pop(anchor, build, o = {}) {
  if (openPop && openPop.anchor === anchor) {
    closePop();
    return null;
  }
  closePop();
  const el = h('div.pop' + (o.cls ? '.' + o.cls : ''), { role: o.role || 'dialog' });
  put(el, [build(closePop)]);
  document.getElementById('app').append(el);
  const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : anchor,
    w = el.offsetWidth,
    ht = el.offsetHeight,
    W = innerWidth,
    H = innerHeight;
  let x = o.align === 'left' ? r.left : o.align === 'center' ? r.left + r.width / 2 - w / 2 : r.right - w,
    y = r.bottom + 8;
  if (o.up || y + ht > H - 8) y = Math.max(8, r.top - ht - 8);
  if (o.at) {
    x = o.at[0];
    y = Math.min(o.at[1], H - ht - 8);
  }
  el.style.left = Math.max(8, Math.min(W - w - 8, x)) + 'px';
  el.style.top = Math.max(8, y) + 'px';
  openPop = { el, anchor, onclose: o.onclose, keep: o.keep };
  if (anchor.setAttribute) anchor.setAttribute('aria-expanded', 'true');
  if (!o.quiet) (el.querySelector('[autofocus]') || el.querySelector('input,button'))?.focus({ preventScroll: true });
  return el;
}
export function menu(anchor, items, o) {
  return pop(
    anchor,
    (close) =>
      h(
        'div.menu',
        { role: 'menu' },
        items.filter(Boolean).map((i) =>
          i === '-'
            ? h('hr')
            : i.head
              ? h('div.menuhead', null, i.head)
              : h(
                  'button',
                  {
                    type: 'button',
                    role: 'menuitem',
                    disabled: i.disabled,
                    class: i.on ? 'on' : undefined,
                    onclick: () => {
                      close();
                      i.do();
                    },
                  },
                  i.icon ? icon(i.icon) : i.swatch ? h('i.sw', { style: { background: i.swatch } }) : null,
                  h('span', null, i.label),
                  i.on ? icon('check', 16) : i.key ? h('kbd', null, i.key) : null,
                ),
        ),
      ),
    { cls: 'tight', role: 'menu', ...o },
  );
}
addEventListener(
  'pointerdown',
  (e) => {
    if (openPop && !openPop.el.contains(e.target) && !openPop.anchor?.contains?.(e.target) && !openPop.keep) closePop();
  },
  true,
);

let toastT = 0;
export function toast(msg, o = {}) {
  const box = document.getElementById('toasts');
  if (!box) return;
  clear(box);
  clearTimeout(toastT);
  const t = h(
    'div.toast' + (o.bad ? '.bad' : ''),
    { role: 'status' },
    o.bad ? icon('warn') : null,
    h('span', null, msg),
    o.action
      ? h(
          'button',
          {
            type: 'button',
            onclick: () => {
              t.remove();
              o.action[1]();
            },
          },
          o.action[0],
        )
      : null,
    h('button.x', { type: 'button', 'aria-label': 'Close', onclick: () => t.remove() }, icon('close', 16)),
  );
  box.append(t);
  if (!o.stay) toastT = setTimeout(() => t.remove(), o.ms || (o.bad ? 9000 : 4200));
  return t;
}

// ---- numbers ----
export const units = { inch: false };
export function mm(v, d) {
  if (units.inch) {
    const i = v / 25.4;
    return trim(i, d ?? (Math.abs(i) < 10 ? 3 : 2));
  }
  return trim(v, d ?? (Math.abs(v) < 1 ? 3 : Math.abs(v) < 1000 ? 2 : 1));
}
const trim = (v, d) => {
  const s = v.toFixed(d);
  return s.includes('.') ? s.replace(/\.?0+$/, '') || '0' : s;
};
export const uname = () => (units.inch ? 'in' : 'mm');
export const len = (v, d) => `${mm(v, d)} ${uname()}`;
export const dims = (a) => `${a.map((v) => mm(v, Math.abs(v) < 10 ? 2 : 1)).join(' × ')} ${uname()}`;
export const bytes = (n) =>
  n < 1024
    ? `${n} B`
    : n < 1048576
      ? `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`
      : `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB`;
export const plural = (n, one, many) =>
  `${n.toLocaleString('en-US').replace(/,/g, ' ')} ${n === 1 ? one : many || one + 's'}`;
export function areaTxt(v) {
  return units.inch ? `${trim(v / 645.16, 3)} in²` : v > 100000 ? `${trim(v / 100, 1)} cm²` : `${trim(v, 1)} mm²`;
}
export function volTxt(v) {
  return units.inch ? `${trim(v / 16387.064, 3)} in³` : `${trim(v / 1000, v < 1000 ? 3 : v < 100000 ? 2 : 1)} cm³`;
}
