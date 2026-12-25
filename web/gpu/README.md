# Fringe on WebGPU

- `*.wgsl`: shaders. `wave`, `flat` and `composite` reproduce `../wave-engine.js`; `surface`, `cinema`, `lens` and `finish` are the Cinema view.
- `core.js`: the engine, free of page code so it also runs in Node.
- `dist/`: generated and committed, because the site is served without a build step.

After changing a shader: `npm install && npm run build && npm test`.
The test compares this engine with the WebGL one, and checks stereo, timing and every effect. It needs Chrome and `npm install --no-save playwright` for the WebGL comparison. On Linux without a GPU, first run `npx vgpu install-software-renderer`.
