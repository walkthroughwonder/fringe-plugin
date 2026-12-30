# Changelog

## Unreleased

### Web instrument
- **WebGPU engine** (vgpu), used automatically where available; WebGL 2 stays as the fallback (`?engine=webgl` forces it)
- **Cinema** view: the wave field as a lit 3D scene with 17 effects, each switchable. The flat view stays the default; Draw always uses it
- Stereo: left and right voices now hear the light (they were reading positions where the detector records nothing)
- **It plays in tune.** A note is the speed at which the light is scanned, so pitch no longer follows the window size. Eight voices, note-off, sustain pedal, velocity
- **Keys sound at once.** The lamp stays on and keys open the sound of the light on the detector. Space (and PULSE) sends a brighter wavefront that is heard when it lands, on the last note played
- Release, Reverb, Filter, Sens, Aperture, Path Δ and Brush do what they show, from launch and after every preset change. Width is dimmed where it has no effect. An LFO switched off returns to the knob
- Scale snaps every note to C pentatonic; Drone holds a low C and G
- A dense reverb replaces the four echoes, and a limiter keeps the output below -1 dBFS
- Removed the "sub" oscillator that followed loudness. The scanned light is the only sound source
- Voices run in an AudioWorklet
- Knobs no longer disappear when the window changes size behind the title screen, and the buttons take two rows when one does not fit
- The simulation runs at the same speed on 60 Hz and 120 Hz displays
- On WebGPU, reading the detector no longer stalls the picture
- If the GPU drops out while playing, the instrument carries on with WebGL 2; if sound cannot start, the picture still runs and says so
- A freehand drawing survives a change of window size
- Notes and taps that arrive at the same instant all sound, also when all eight voices are busy
- Chooser / `?play=1` now initializes after a late `import('./main.js')` (DOMContentLoaded had already fired, so the field stayed blank)
- “Play in browser” is a real `?play=1` link if click JS never binds
- Instrument column fits a 1280×800 viewport so knob labels stay on-screen

### Packaging
- CI imports Developer ID **.p12** via `APPLE_CERTIFICATE_BASE64` + password (required for real codesign on runners)
- `resources/Fringe.entitlements` for hardened runtime notarization
- `NOTARIZED.txt` marker inside signed packages
- Host smoke checklist: `docs/HOST_SMOKE.md`
- Product site: “Try in browser first”, clearer Gatekeeper / instrument install notes

## 1.1.0 — multi-platform

### Packaging & platforms
- **macOS universal** (`arm64` + `x86_64`) via CI / `FRINGE_UNIVERSAL=1`
- **AU** included when built with full Xcode (`FRINGE_FORCE_AU` on CI)
- **CLAP** via [clap-juce-extensions](https://github.com/free-audio/clap-juce-extensions)
- **Windows** VST3 + Standalone + CLAP (GitHub Actions)
- **Linux** VST3 + Standalone + CLAP (GitHub Actions)
- Developer ID **sign + notarize** scripts (secrets-driven; optional)

See `docs/SIGNING_AND_NOTARIZATION.md` and `scripts/package_release.sh`.

---

## 1.0.0 — 2026-07-28

First public release of **Fringe** as a native audio plugin.

### Instrument
- CPU FDTD wave-optics synthesizer (port of the web Fringe)
- Optical presets: Single Slit, Double Slit, Convex Lens, Diffraction, Mach–Zehnder, Draw, Open Field
- 3-detector stereo sonification + compressor, resonant peaks, scale/drone modes, FDN reverb, filter, sub
- Mid/bass musical factory defaults (warm filter, pentatonic scale on)
- MIDI (pulse / hold modes), CC1 → freq, CC74 → filter
- QWERTY pentatonic when editor focused
- **Spacebar** fires a wavefront pulse
- 3 routable LFOs (rate/depth; targets via host automation)

### Editor
- Cinematic **20:9** UI
- Live supersampled wave field (CINE / SCI views)
- Drag **SRC** and **DET** probes on the field
- Draw mode (paint/erase walls)
- Detector scope + energy meter
- LFO activity glow on knobs

### Formats (1.0.0 zip)
- macOS VST3 + Standalone (x86_64 Intel)
- Ad-hoc signature

### License
- GPL-3.0 (open source; JUCE under GPL)
