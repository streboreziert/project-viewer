// Draws the app icon: a project pulled apart into its layers, on the viewer's own floor.
// Writes assets/icon.svg. The PNG next to it is that drawing at 1024 pixels.
import fs from 'node:fs';
import path from 'node:path';

const C = Math.cos(Math.PI / 6);
const n = (v) => +v.toFixed(1);
// seen from a corner: x runs down to the right, y down to the left
const iso = (cx, cy) => `matrix(${C.toFixed(4)} .5 ${(-C).toFixed(4)} .5 ${n(cx)} ${n(cy)})`;
const CX = 512;

function slab(cy, { side = 322, r = 46, h = 46, top, left, right, edge }, inside = '') {
  const face = (y, more) =>
    `<rect x="${-side / 2}" y="${-side / 2}" width="${side}" height="${side}" rx="${r}" transform="${iso(CX, y)}" ${more}/>`;
  // the walls run between the outermost points of the rounded outline
  const reach = (side / 2 - r) * 2 * C + r * Math.SQRT2 * C;
  const id = `w${cy}`;
  return `
  <linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${n(CX - reach)}" x2="${n(CX + reach)}" y1="0" y2="0">
    <stop offset="0" stop-color="${left}"/><stop offset=".46" stop-color="${left}"/><stop offset=".54" stop-color="${right}"/><stop offset="1" stop-color="${right}"/>
  </linearGradient>
  <clipPath id="c${cy}">${face(cy + h, '')}<rect x="${n(CX - reach)}" y="${n(cy)}" width="${n(2 * reach)}" height="${h}"/></clipPath>
  <rect x="${n(CX - reach)}" y="${n(cy - side / 2)}" width="${n(2 * reach)}" height="${side + h}" fill="url(#${id})" clip-path="url(#c${cy})"/>
  ${face(cy, `fill="${top}" stroke="${edge}" stroke-width="5"`)}
  <g transform="${iso(CX, cy)}">${inside}</g>`;
}

const grid = [];
for (let i = -9; i <= 9; i++) {
  if (!i) continue;
  grid.push(`M${i * 74} -760V760M-760 ${i * 74}H760`);
}
const guides = [-1, 1].map((s) => `M${n(CX + s * 247)} 352V716`).join('');

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="back" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#2b2f31"/><stop offset="1" stop-color="#121415"/></linearGradient>
    <clipPath id="tile"><rect x="100" y="100" width="824" height="824" rx="186"/></clipPath>
  </defs>
  <g clip-path="url(#tile)">
    <rect x="100" y="100" width="824" height="824" fill="url(#back)"/>
    <g transform="${iso(CX, 700)}" fill="none">
      <path d="${grid.join('')}" stroke="#fff" stroke-opacity=".075" stroke-width="4"/>
      <path d="M0 -760V760M-760 0H760" stroke="#d4613a" stroke-width="9"/>
    </g>
  </g>
  <path d="${guides}" stroke="#e9e5da" stroke-opacity=".5" stroke-width="5" stroke-dasharray="3 15" stroke-linecap="round" fill="none"/>
${slab(668, { top: '#d96a40', left: '#a8472a', right: '#8a3820', edge: '#f0a283' })}
${slab(
  510,
  { h: 26, top: '#2f7a58', left: '#1f5a40', right: '#184833', edge: '#8fd0b0' },
  `<g fill="none" stroke="#e3bd6a" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"><path d="M54 76H-30L-54 52H-122M54 112H-88M76 54V-30L52 -54V-122M112 54V-88"/></g>
    <g fill="#e3bd6a"><circle cx="-122" cy="52" r="11"/><circle cx="-88" cy="112" r="11"/><circle cx="52" cy="-122" r="11"/><circle cx="112" cy="-88" r="11"/></g>
    <rect x="50" y="50" width="88" height="88" rx="9" fill="#15181a"/>`,
)}
${slab(
  330,
  { top: '#efece2', left: '#c4c0b2', right: '#a5a193', edge: '#ffffff' },
  `<circle r="74" fill="#c9c5b8"/><circle r="74" fill="none" stroke="#a5a193" stroke-width="8"/>
    ${[
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]
      .map(([x, y]) => `<circle cx="${x * 108}" cy="${y * 108}" r="17" fill="#8c887b"/>`)
      .join('')}`,
)}
</svg>
`;
fs.writeFileSync(path.join(import.meta.dirname, '../assets/icon.svg'), svg);
