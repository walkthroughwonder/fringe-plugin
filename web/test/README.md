# Playing tests

`npm install && npm run test:audio` (from `web/`, also needs `npm install` in `web/gpu`) plays the real page and measures what comes out.

- `player.js` sends real key, MIDI, mouse and button events to the page on a virtual clock, while the real `AudioEngine` renders offline.
- `light.js` is the wave shader on the CPU. The suite checks it against the shipped one.
- `measure.js` measures pitch, level and spectrum. It knows nothing about how the sound is made.
- Knobs are judged against a twin performance without the change, because the light itself drifts.

`ONLY=play,space` runs some takes. `ONLY=also` runs only the live page checks (WebGL, WebGPU, layout, recovery). `npm run listen` renders five clips to `test/out/listen`. Chrome is needed (`CHROME=/path` to choose one).
