# Contributing

Thanks for helping. A file that does not open, or opens wrong, is the most useful thing you can send.

## Reporting a file

[Open an issue](https://github.com/streboreziert/project-viewer/issues/new/choose) with the program and version that
made the file, what you see, and what you expected. Attach the file if you may share it. A small one that shows the same
problem is even better.

## Development

You need Node 22 or newer.

```sh
npm install
npm start        # build the page and open the app
npm test         # the readers, then the whole app in a real window
npm run check    # formatting
```

On Linux without a screen, run the tests with `xvfb-run -a npm test`.

- `src/worker` reads files. It runs in a worker and knows nothing about the screen.
- `src/ui` is the page: the 3D view, the panels and the five modes.
- `app` is the desktop side: windows, menus and reading from disk.
- `scripts/build.mjs` folds the page into `dist/viewer.html`.

There is more in [docs/how-it-works.md](docs/how-it-works.md).

Guidelines:

- The page has to stay one file that works without a network, in the app and in a browser.
- A new reader gets a test in `test/readers.test.mjs` that checks sizes, volumes or connections, not only that it ran.
- When a file cannot be read, say what to do next in plain words.
- When the viewer guesses, it says so.

## Releasing

Set the version in `package.json`, describe it in `CHANGELOG.md`, and run the CI workflow by hand with "Publish a release"
ticked. It packs and tests the apps on macOS, Windows and Linux, then publishes them.
