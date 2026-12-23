# Project Viewer

Drop in any hardware project and look at it. CAD models, circuit boards, schematics, drawings and toolpaths open in one
window, without the programs that made them.

<p align="center">
  <img src="docs/images/coil-winder.webp" alt="A coil winder pulled apart into its 24 parts, with the parts list next to it" width="860">
</p>

## Get it

Download the file for your computer from the [latest release](https://github.com/streboreziert/project-viewer/releases/latest).

| Computer                        | File                  |
| ------------------------------- | --------------------- |
| Mac with an Apple chip          | `mac-arm64.dmg`       |
| Mac with an Intel chip          | `mac-x64.dmg`         |
| Windows                         | `win-setup.exe`       |
| Linux                           | `.AppImage`           |
| Any browser, nothing to install | `Project-Viewer.html` |

The apps are not registered with Apple or Microsoft, so the first start takes one extra step. On a Mac, open it once, then
go to System Settings, Privacy & Security, and click Open Anyway. On Windows, click More info, then Run anyway.

## What it opens

| Kind                   | Formats                                                                |
| ---------------------- | ---------------------------------------------------------------------- |
| Models                 | STEP, IGES, BREP, FreeCAD, STL, 3MF, OBJ, PLY, VRML, GLB, FBX, Collada |
| Boards                 | KiCad boards and schematics, Gerber and drill files                    |
| Drawings and toolpaths | DXF, G code                                                            |
| Next to them           | folders, zips, PDFs, pictures, text and code                           |

Fusion and SolidWorks keep their files closed. Export a STEP from them and drop that in.

## What you can do

- **View.** Turn it, pull it apart, cut through it, measure faces, edges and holes, and leave notes on it.
- **Try it.** Drag parts along their axis or turn them to see how they move.
- **Build it.** Every part laid out flat with its size and count, an order to put them together in, and STL files for the
  ones to print.
- **Layers.** Lift the copper off a board and follow a net from pad to pad.
- **Schematic.** Read the sheets, light up a net, and jump between a part on the sheet and the same part on the board.
- **Share.** Save the whole thing as one HTML file that anyone can open.

A file that changes on disk updates in the window, and the earlier version stays there to compare.

<table>
  <tr>
    <td><img src="docs/images/board.webp" alt="A round circuit board with its parts"></td>
    <td><img src="docs/images/layers.webp" alt="The copper layers of the board spread apart with one net lit up"></td>
  </tr>
  <tr>
    <td><img src="docs/images/schematic.webp" alt="The schematic of the board"></td>
    <td><img src="docs/images/build.webp" alt="All parts of the coil winder laid out flat and numbered"></td>
  </tr>
</table>

Everything stays on your computer. The app never goes online.

## From source

You need [Node](https://nodejs.org) 22 or newer.

```sh
git clone https://github.com/streboreziert/project-viewer && cd project-viewer
npm install
npm start
```

`npm run build` writes the page to `dist/viewer.html`, and `npm run dist` packs the app into `release`.

## More

- [How it works, how it was tested and where it guesses](docs/how-it-works.md)
- [Contributing](CONTRIBUTING.md)
- [What is inside](THIRD_PARTY.md)

MIT license. The CAD kernel, Open CASCADE, is LGPL.
