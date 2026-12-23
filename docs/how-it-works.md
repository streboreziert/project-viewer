# How it works

The viewer is one HTML page. The desktop app is a small [Electron](https://www.electronjs.org) shell around that same
page, so both open the same files and look the same.

```text
your files
   |
   v
src/worker    reads each format into plain numbers: triangles, edges, outlines, nets
   |
   v
src/ui        draws them with three.js, and holds the panels and the five modes
   |
   v
scripts/build.mjs    folds code, styles, fonts, the CAD kernel and two samples into dist/viewer.html
   |
   v
app           windows, menus, reading from disk, KiCad's library
```

## Reading files

| Format                                | How                                                                                           |
| ------------------------------------- | --------------------------------------------------------------------------------------------- |
| STEP, IGES, BREP                      | Open CASCADE, compiled to WebAssembly. Part names and the tree come from the STEP text itself |
| FreeCAD                               | the shapes and the placements saved inside the file                                           |
| STL, OBJ, PLY, VRML, 3MF, DXF, G code | own readers in `src/worker`                                                                   |
| GLB, FBX, Collada                     | the loaders that come with three.js                                                           |
| KiCad boards, schematics              | own readers, including zones, custom pads, stroke text and models kept inside the board       |
| Gerber, drill                         | own reader. The files of a set are recognised one by one and put together into a board        |

Parts with the same shape share their geometry, which is what makes boards with hundreds of resistors quick.

On a board, each part takes its model from the project, from inside the board file, or from KiCad's 3D library. The
desktop app looks for that library where KiCad installs it. In a browser, drop the `3dmodels` folder in. A part without
a model gets a stand in, sized from its footprint, and the panel says so.

## The desktop side

`app/main.js` opens the window and serves two things to it: the page, and bytes of files inside the folders you opened.
Anything else is refused. The page runs in Chromium's sandbox, has no access to Node, and every request to the network is
blocked. The questions it may ask are listed in `app/preload.cjs`.

Open files are checked every second or two for a new date and size. A change is read again and becomes the next version.

## Where it guesses

- **Build order.** Worked out from which parts touch and what blocks what. It is a suggestion.
- **Which part to print and which to buy.** From names and shapes, such as screws and bearings.
- **Stand ins on boards.** Right in footprint, only plausible in height.
- **Units.** STL and OBJ carry none, so they are taken as millimetres.

## How it was tested

`npm test` runs two sets. The first reads small files whose size, volume and connections are known, among them a KiCad
board whose nets are compared pin by pin with KiCad's own netlist. The second starts the real app in a real window,
opens projects, saves from them and changes files under them. It also tries to read a file outside the opened folder and
to reach the network, and passes when both fail. GitHub runs both on Windows and Linux for every change. It runs
them on an Intel Mac too, but that machine has no 3D graphics, so there the second set only checks that the app starts,
keeps to its bounds and has the right menus. The packed app for a release is also tried on an Apple chip, whenever
GitHub has one free.

Safari and Firefox are not part of that. The HTML file is tested in Chromium.

## The samples

Both are in `samples` and are free to use under the same license as the code.

- **Coil winder**, a small machine with 24 parts, modelled by `scripts/coil-winder.py`.
- **Night light**, a coin cell board with an ATtiny85, four lights and a button. It passes KiCad's design rule check and
  its firmware compiles, but nobody has built one yet.
