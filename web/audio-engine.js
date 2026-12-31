// Audio engine: the light on the detector, scanned as a waveform.
//
//   light (scan.js) -> 8 voices + drone + wavefront (audio-worklet.js) -> filter -> reverb -> volume -> limiter -> out
//
// A note is the speed at which the light is read, so it is in tune at any window size. The optics are the timbre.

const PENTATONIC = [0, 2, 4, 7, 9]; // C D E G A, the notes of the computer keyboard
export function snapToScale(note) {
  let best = note, far = 99;
  for (let n = Math.floor(note) - 6; n <= note + 6; n++) if (PENTATONIC.includes(((n % 12) + 12) % 12) && Math.abs(n - note) < far) { far = Math.abs(n - note); best = n; }
  return best;
}

export class AudioEngine {
  constructor() {
    this.ctx = null; this.running = false;
    this.volume = 0.3; this.filterCutoff = 7000; this.dryWet = 0.4; this.release = 0.5;
    this.scaleMode = false; this.droneMode = false;
    this.lastNote = 48;
    this.recording = false;
  }

  async start() {
    if (this.ctx) return;
    const ctx = this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    await ctx.audioWorklet.addModule(new URL('./audio-worklet.js', import.meta.url).href);
    const stereo = { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' };
    this.voices = new AudioWorkletNode(ctx, 'fringe-voices', { ...stereo, numberOfInputs: 0 });
    this.lpFilter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: this.filterCutoff, Q: 0.5 });
    this.dry = new GainNode(ctx); this.wet = new GainNode(ctx);
    this.reverb = new ConvolverNode(ctx, { buffer: this._cathedral(), disableNormalization: true });
    this.gainNode = new GainNode(ctx, { gain: this.volume });
    this.output = new AudioWorkletNode(ctx, 'fringe-limiter', stereo);
    this.voices.connect(this.lpFilter);
    this.lpFilter.connect(this.dry); this.lpFilter.connect(this.reverb); this.reverb.connect(this.wet);
    this.dry.connect(this.gainNode); this.wet.connect(this.gainNode);
    this.gainNode.connect(this.output); this.output.connect(ctx.destination);
    [this.dry.gain.value, this.wet.gain.value] = this._mix(this.dryWet);
    this._send({ type: 'release', value: this.release });
    this.running = true;
  }

  // A long stone room: dense from the start, losing its highs as it fades. Same room every time.
  _cathedral() {
    const sr = this.ctx.sampleRate, n = Math.round(sr * 4.5), buf = this.ctx.createBuffer(2, n, sr), pre = Math.round(sr * 0.018); let seed = 30;
    const noise = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2147483648 - 1; };
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c); let y = 0, z = 0, e = 0;
      for (let i = pre; i < n; i++) { const t = (i - pre) / sr, k = 1 - Math.exp(-2 * Math.PI * (900 + 7000 * Math.exp(-t * 1.6)) / sr); y += (noise() - y) * k; z += (y - z) * 0.004; d[i] = (y - z) * Math.exp(-6.9 * t / 4.2) * Math.min(1, t / 0.012); e += d[i] ** 2; }
      const g = 1 / Math.sqrt(e); for (let i = 0; i < n; i++) d[i] *= g;
    }
    return buf;
  }

  _send(m, transfer) { this.voices?.port.postMessage(m, transfer ?? []); }
  _glide(param, v, t = 0.02) { if (this.ctx) param.setTargetAtTime(v, this.ctx.currentTime, t); }

  // Notes. `id` is whatever is holding the note down; `note` is a MIDI number.
  noteOn(id, note, velocity = 100) {
    const n = this.scaleMode ? snapToScale(note) : note; this.lastNote = n;
    this._send({ type: 'on', id, note: n, amp: (Math.max(1, Math.min(127, velocity)) / 127) ** 2 });
  }
  noteOff(id) { this._send({ type: 'off', id }); }
  allOff() { this._send({ type: 'allOff' }); }

  // The light: new waveforms, and how much of it there is (0 to 1).
  setTables(data) { this._send({ type: 'tables', data }, [data.buffer]); }
  setLight(level) { this._send({ type: 'light', value: level }); }
  // The travelling wavefront: the note it carries, and how brightly it lands on the detector.
  setWaveNote(note) { this._send({ type: 'waveNote', note }); }
  setWave(level) { this._send({ type: 'waveTo', value: level }); }
  setPaused(on) { this._send({ type: 'mute', value: on ? 1 : 0 }); }

  setRelease(s) { this.release = s; this._send({ type: 'release', value: Math.max(0.01, s) }); }
  setScaleMode(on) { this.scaleMode = on; this._send({ type: 'scale', value: on ? 1 : 0 }); }
  setDroneMode(on) { this.droneMode = on; this._send({ type: 'drone', value: on ? 1 : 0 }); }
  setVolume(v) { this.volume = v; if (this.gainNode) this._glide(this.gainNode.gain, v); }
  setFilterCutoff(f) { this.filterCutoff = f; if (this.lpFilter) this._glide(this.lpFilter.frequency, f); }
  _mix(m) { return [1 - 0.6 * m, 0.8 * m]; }
  setDryWet(m) { this.dryWet = m; if (this.dry) { const [d, w] = this._mix(m); this._glide(this.dry.gain, d); this._glide(this.wet.gain, w); } }

  stop() {
    if (this.ctx) { this.stopRecording(); this.ctx.close(); }
    this.ctx = this.voices = this.output = this.gainNode = this.lpFilter = this.dry = this.wet = this.reverb = null; this.running = false;
  }

  // --- Recording (Video + Audio) ---
  // Captures the wave canvas visuals + audio output as a WebM video
  startRecording(waveCanvas) {
    if (!this.ctx || this.recording) return;
    
    try {
      // Video stream from canvas at 30fps
      const videoStream = waveCanvas.captureStream(30);
      
      // Audio stream from output
      const audioDest = this.ctx.createMediaStreamDestination();
      this.output.connect(audioDest);
      this._recAudioDest = audioDest;
      
      // Combine video + audio into one stream
      const combined = new MediaStream([
        ...videoStream.getTracks(),
        ...audioDest.stream.getTracks()
      ]);
      
      this._recChunks = [];
      // Try VP9+Opus, fallback to VP8+Opus, fallback to default
      let mimeType = 'video/webm;codecs=vp9,opus';
      if (!MediaRecorder.isTypeSupported(mimeType)) {
        mimeType = 'video/webm;codecs=vp8,opus';
      }
      if (!MediaRecorder.isTypeSupported(mimeType)) {
        mimeType = 'video/webm';
      }
      
      this._mediaRecorder = new MediaRecorder(combined, { mimeType });
      this._mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) this._recChunks.push(e.data);
      };
      this._mediaRecorder.onstop = () => {
        const blob = new Blob(this._recChunks, { type: 'video/webm' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `fringe-${Date.now()}.webm`;
        a.click();
        URL.revokeObjectURL(url);
        // Disconnect audio tap
        try { this.output.disconnect(this._recAudioDest); } catch(e) {}
        this._recAudioDest = null;
      };
      this._mediaRecorder.start(100);
      this.recording = true;
    } catch (err) {
      console.warn('Video recording not supported:', err);
      this.recording = false;
    }
  }

  stopRecording() {
    if (!this.recording || !this._mediaRecorder) return;
    this._mediaRecorder.stop();
    this.recording = false;
  }
}
