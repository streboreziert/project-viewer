// Folds the whole viewer into one HTML file that works without a network.
// dist/viewer.html is what the desktop app opens, and it runs just as well in a browser.
import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { zipSync } from 'fflate';

const root = path.join(import.meta.dirname, '..');
const at = (...p) => path.join(root, ...p);
const text = (...p) => fs.readFileSync(at(...p), 'utf8');
const packed = (...p) => zlib.gzipSync(fs.readFileSync(at(...p)), { level: 9 }).toString('base64');

/** A folder as a zip, with fixed dates so that the same source always gives the same page. */
function zipped(dir) {
  const files = {};
  for (const e of fs.readdirSync(at(dir), { recursive: true, withFileTypes: true })) {
    const full = path.join(e.parentPath, e.name);
    if (e.isFile()) files[path.relative(at(dir), full).split(path.sep).join('/')] = fs.readFileSync(full);
  }
  const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)));
  return Buffer.from(zipSync(sorted, { level: 9, mtime: new Date(2026, 0, 1) })).toString('base64');
}

// script text that sits inside a page must not end that page's script tag
const guard = (js) => js.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');

async function bundle(entry) {
  const r = await esbuild.build({
    entryPoints: [at(entry)],
    bundle: true,
    minify: !process.argv.includes('--dev'),
    format: 'iife',
    target: 'es2022',
    write: false,
    legalComments: 'none',
  });
  return r.outputFiles[0].text;
}

function fontFaces() {
  const latin =
    'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
  const more =
    'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';
  const face = (weight, set, range) => {
    const file = at('node_modules/@fontsource/barlow/files', `barlow-${set}-${weight}-normal.woff2`);
    return `@font-face{font-family:Barlow;font-style:normal;font-weight:${weight};font-display:block;src:url(data:font/woff2;base64,${fs.readFileSync(file).toString('base64')}) format('woff2');unicode-range:${range}}`;
  };
  return [400, 500, 600].map((w) => face(w, 'latin', latin) + face(w, 'latin-ext', more)).join('');
}

const CREDITS =
  'Built with three.js, three-mesh-bvh, fflate, fzstd and earcut (MIT and ISC licenses), Open CASCADE through occt-import-js (LGPL 2.1), the Barlow typeface (SIL Open Font License) and the Hershey fonts, created by Dr. A. V. Hershey at the U.S. National Bureau of Standards.';
const MARK = encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#18191a"/><path d="M16 5.5l9 5v11l-9 5-9-5v-11zM7 10.5l9 5 9-5M16 15.5v11" fill="none" stroke="#d4613a" stroke-width="2.2" stroke-linejoin="round"/></svg>',
);

const SAMPLES = ['Coil winder', 'Night light'];

const worker = await bundle('src/worker/index.js');
const main = await bundle('src/ui/app.js');
const css = (await esbuild.transform(text('src/ui/style.css'), { loader: 'css', minify: true })).code;
const occt = 'node_modules/occt-import-js/dist/occt-import-js';

// data sits in plain text blocks and is unpacked only when it is needed
const block = (id, body, attr = 'type="text/plain"') => `<script${id && ` id="${id}"`} ${attr}>${body}</script>\n`;
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Project Viewer</title>
<link rel="icon" href="data:image/svg+xml,${MARK}">
<style id="pv-css">${fontFaces()}${css}</style>
</head>
<body>
<div id="app"></div>
${[
  block('pv-credits', CREDITS),
  block('pv-occt', guard(text(`${occt}.js`))),
  block('pv-wasm', packed(`${occt}.wasm`)),
  block('pv-worker', guard(worker)),
  ...SAMPLES.map((name) => block('', zipped(`samples/${name}`), `type="text/plain" data-sample="${name}"`)),
  block('pv-main', guard(main), ''),
].join('')}</body>
</html>
`;
fs.mkdirSync(at('dist'), { recursive: true });
fs.writeFileSync(at('dist/viewer.html'), html);
console.log(`dist/viewer.html ${(html.length / 1e6).toFixed(2)} MB`);
