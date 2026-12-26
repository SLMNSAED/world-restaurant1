// Synthesized sound (WebAudio): effects and a small looping background tune, no audio files to download.
// Browsers start audio only after the first tap, click or key press, so unlock() is called from those.
let ctx = null, master = null, sfxBus = null, musicBus = null, noiseBuf = null;

function setup() {
  master = ctx.createGain(); master.gain.value = Sound.platformMuted ? 0 : 0.9; master.connect(ctx.destination);
  sfxBus = ctx.createGain(); sfxBus.gain.value = 1; sfxBus.connect(master);
  musicBus = ctx.createGain(); musicBus.gain.value = 0; musicBus.connect(master);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // quiet while the tab is hidden
  document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) ctx.suspend(); else if (Sound.enabled || Sound.musicOn) ctx.resume(); });
}

function tone(f, t, d, { type = 'sine', vol = 0.12, bus = sfxBus, attack = 0.01, glide = 0 } = {}) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); if (glide) o.frequency.exponentialRampToValueAtTime(f * glide, t + d);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  o.connect(g).connect(bus); o.start(t); o.stop(t + d + 0.03);
}
function noise(t, d, { vol = 0.1, freq = 2000, q = 1, type = 'bandpass', bus = sfxBus } = {}) {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf; f.type = type; f.frequency.value = freq; f.Q.value = q;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  s.connect(f).connect(g).connect(bus); s.start(t, Math.random() * 0.5); s.stop(t + d + 0.02);
}

// ---------------------------------------------------------------- background music: a light, cheerful kitchen loop
// C major at 104 bpm, chords C - Am - F - G, soft pad, plucked melody from the pentatonic scale, bass, a little shaker.
const BPM = 104, BEAT = 60 / BPM;
const CHORDS = [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]];
const PENTA = [72, 74, 76, 79, 81, 84];
const hz = m => 440 * Math.pow(2, (m - 69) / 12);
let musicTimer = null, nextBar = 0, bar = 0, melody = null;

function newMelody() {   // 8 eighth notes per bar, some rests, stays the same for a few bars so it sounds like a tune
  const m = []; let i = 2 + Math.floor(Math.random() * 3);
  for (let k = 0; k < 8; k++) { if (Math.random() < 0.35) { m.push(null); continue; } i = Math.max(0, Math.min(PENTA.length - 1, i + Math.floor(Math.random() * 3) - 1)); m.push(PENTA[i]); }
  return m;
}
function scheduleBar(t) {
  const ch = CHORDS[bar % 4];
  if (bar % 8 === 0) melody = [newMelody(), newMelody()];
  for (const n of ch) tone(hz(n), t, BEAT * 3.9, { type: 'triangle', vol: 0.035, bus: musicBus, attack: 0.25 });   // pad
  for (let b = 0; b < 4; b++) {
    tone(hz(ch[0] - 24), t + b * BEAT, BEAT * 0.8, { type: 'sine', vol: b % 2 ? 0.06 : 0.09, bus: musicBus, attack: 0.01 });   // bass
    noise(t + b * BEAT + BEAT / 2, 0.05, { vol: 0.025, freq: 7000, q: 0.7, type: 'highpass', bus: musicBus });                 // shaker
    if (b === 0 || b === 2) tone(70, t + b * BEAT, 0.16, { type: 'sine', vol: 0.12, bus: musicBus, attack: 0.005, glide: 0.5 }); // soft kick
  }
  const mel = melody[Math.floor(bar / 4) % 2];
  mel.forEach((n, k) => { if (n && (ch.some(c => (n - c) % 12 === 0) || Math.random() < 0.7)) tone(hz(n), t + k * BEAT / 2, BEAT * 0.45, { type: 'square', vol: 0.018, bus: musicBus, attack: 0.005 }); });
  bar++;
}
function musicTick() {
  if (!ctx) return;
  while (nextBar < ctx.currentTime + 0.6) { scheduleBar(nextBar); nextBar += BEAT * 4; }
}

export const Sound = {
  enabled: true,      // sound effects
  musicOn: true,      // background music
  platformMuted: false, // the site (CrazyGames menu) asked for silence; overrides both settings above without changing them
  setPlatformMute(m) { this.platformMuted = !!m; this.applyMute(); },
  applyMute() {
    if (!ctx || !master) return;
    const t = ctx.currentTime, off = this.platformMuted;
    master.gain.cancelScheduledValues(t); master.gain.setValueAtTime(master.gain.value, t);
    master.gain.linearRampToValueAtTime(off ? 0 : 0.9, t + 0.15);
  },
  unlock() {
    if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); setup(); } catch (e) { ctx = null; } }
    if (ctx && ctx.state === 'suspended' && !document.hidden) ctx.resume();
    this.updateMusic();
  },
  // start or stop the background tune to match the setting (fades, never cuts off)
  updateMusic() {
    if (!ctx || !musicBus) return;
    const on = this.musicOn, t = ctx.currentTime;
    musicBus.gain.cancelScheduledValues(t); musicBus.gain.setValueAtTime(musicBus.gain.value, t);
    musicBus.gain.linearRampToValueAtTime(on ? 0.8 : 0, t + 0.8);
    if (on && !musicTimer) { nextBar = ctx.currentTime + 0.1; musicTimer = setInterval(musicTick, 150); musicTick(); }
    if (!on && musicTimer) { const id = musicTimer; musicTimer = null; setTimeout(() => { if (!musicTimer) clearInterval(id); }, 900); }
  },
  play(name) {
    if (!this.enabled || !ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    switch (name) {
      case 'cash': tone(1318, t, 0.08, { vol: 0.1 }); tone(1760, t + 0.07, 0.22, { vol: 0.1 }); noise(t, 0.05, { vol: 0.05, freq: 6000 }); return;
      case 'ding': tone(1568, t, 0.5, { vol: 0.1 }); tone(3136, t, 0.25, { vol: 0.03 }); return;
      case 'bell': tone(1975, t, 0.7, { vol: 0.09 }); tone(2637, t, 0.5, { vol: 0.04 }); return;
      case 'rush': for (let i = 0; i < 3; i++) { tone(1760, t + i * 0.24, 0.3, { vol: 0.09 }); tone(2349, t + i * 0.24 + 0.1, 0.3, { vol: 0.07 }); } return;
      case 'pop': tone(500, t, 0.08, { vol: 0.12, glide: 1.8 }); return;
      case 'door': tone(1046, t, 0.3, { vol: 0.07 }); tone(784, t + 0.15, 0.45, { vol: 0.07 }); return;
      case 'plate': noise(t, 0.09, { vol: 0.12, freq: 3200, q: 4 }); tone(2400, t, 0.12, { vol: 0.03 }); return;
      case 'pick': tone(420, t, 0.07, { vol: 0.08, glide: 1.6 }); return;
      case 'party': [[392, 0], [392, 0.22], [440, 0.4], [392, 0.75], [523, 1.1], [494, 1.45], [392, 2.1], [392, 2.32], [440, 2.5], [392, 2.85], [587, 3.2], [523, 3.55]].forEach(([f, d]) => tone(f, t + d, 0.32, { type: 'triangle', vol: 0.09 })); return;   // Happy Birthday
      case 'click': noise(t, 0.025, { vol: 0.08, freq: 3000, q: 2 }); return;
      case 'error': tone(220, t, 0.14, { type: 'triangle', vol: 0.12 }); tone(165, t + 0.12, 0.2, { type: 'triangle', vol: 0.12 }); return;
      case 'level': [523, 659, 784, 1046].forEach((f, i) => tone(f, t + i * 0.09, 0.25, { type: 'triangle', vol: 0.1 })); return;
      case 'sizzle': noise(t, 0.35, { vol: 0.05, freq: 5000, q: 0.5, type: 'highpass' }); return;
      case 'chop': noise(t, 0.05, { vol: 0.16, freq: 900, q: 1.5 }); tone(180, t, 0.05, { vol: 0.08 }); return;
      case 'step': noise(t, 0.04, { vol: 0.03, freq: 400, q: 1 }); return;
    }
  },
};
