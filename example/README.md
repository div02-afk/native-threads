# threaded example

This folder is a small consumer project for the native addon built in the repository root.

## Features

- Loads the addon from `../build/Release/threaded.node`.
- Shows a small runtime demo in `index.js`.
- Runs the integration checks from `test.js`.

## Setup

1. Build the addon from the repository root.
2. Run the example from the repository root with `node example/index.js` or `node example/test.js`.

## Current limitations

- This sample is intended for WSL/Linux with a working Node installation in that environment.
- It depends on the native binary produced by the root build step.
- The tests cover the current addon surface; there is no separate `spawnTest` helper anymore.