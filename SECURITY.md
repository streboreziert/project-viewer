# Security

If you find a security problem, please report it privately to the maintainer
([streboreziert](https://github.com/streboreziert) on GitHub) instead of opening a public issue.

What the app can and cannot do:

- It reads only what you open: the folder or file you picked or dropped, and KiCad's 3D library.
- It writes only where you say so in a save panel. Its own notes, recent projects and window size are kept in the app's
  data folder.
- It never uses the network. Every request that leaves the page is blocked, and links open in your browser.
- The page runs in Chromium's sandbox without access to Node. Everything it may ask the app for is listed in
  [`app/preload.cjs`](app/preload.cjs).
- Programs and scripts found inside a project are shown in their folder, never started.
