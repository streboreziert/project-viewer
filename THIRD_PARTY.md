# What is inside

Project Viewer is built on the work of others. The full license texts are in [licenses](licenses).

| Part                                                                                         | What it does here                             | License                                                               |
| -------------------------------------------------------------------------------------------- | --------------------------------------------- | --------------------------------------------------------------------- |
| [three.js](https://github.com/mrdoob/three.js)                                               | draws the 3D view, reads GLB, FBX and Collada | [MIT](licenses/three.txt)                                             |
| [three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh)                                | finds what is under the pointer               | [MIT](licenses/three-mesh-bvh.txt)                                    |
| [meshoptimizer](https://github.com/zeux/meshoptimizer), its decoder as shipped with three.js | unpacks compressed GLB files                  | MIT, © Arseny Kapoulkine                                              |
| [occt-import-js](https://github.com/kovacsv/occt-import-js)                                  | reads STEP, IGES and BREP                     | [LGPL 2.1](licenses/occt-import-js.txt)                               |
| [Open CASCADE Technology](https://dev.opencascade.org)                                       | the CAD kernel inside occt-import-js          | [LGPL 2.1](licenses/open-cascade.txt) with the Open CASCADE exception |
| [fflate](https://github.com/101arrowz/fflate)                                                | unpacks and packs zip files                   | [MIT](licenses/fflate.txt)                                            |
| [fzstd](https://github.com/101arrowz/fzstd)                                                  | unpacks models that KiCad keeps inside boards | [MIT](licenses/fzstd.txt)                                             |
| [earcut](https://github.com/mapbox/earcut)                                                   | fills outlines with triangles                 | [ISC](licenses/earcut.txt)                                            |
| [Barlow](https://github.com/jpt/barlow)                                                      | the typeface                                  | [SIL Open Font License 1.1](licenses/barlow.txt)                      |
| Hershey fonts                                                                                | text on boards                                | created by Dr. A. V. Hershey at the U.S. National Bureau of Standards |
| [Electron](https://github.com/electron/electron)                                             | the desktop app around the page               | MIT, its notices ship with every download                             |

occt-import-js is used exactly as published on npm. To use a changed version of it, replace the package in
`node_modules` and run `npm run build`. The build puts its two files into the page as they are.

The night light sample is drawn with symbols and footprints from the [KiCad libraries](https://www.kicad.org/libraries/license/),
whose license allows any use of a design made with them.

STEP, KiCad, Fusion, SolidWorks and the other names belong to their owners. This project is not connected to any of them.
