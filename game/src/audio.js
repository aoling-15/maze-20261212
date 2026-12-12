// Synthesized sound for Lanternfall: no audio files, just oscillators.
// A low ambient pad hums under everything; pickups chime, the gate groans,
// sentries hiss when they spot you, and clearing a level rings a little bell
// arpeggio. Everything is created lazily on the first user gesture.

let ctx = null;
let master = null;
let muted = false;
let padNodes = null;

export function ensureAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
  } catch { return; }
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.55;
  master.connect(ctx.destination);
  startPad();
}

export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.55;
  return muted;
}
export const isMuted = () => muted;

function startPad() {
  // Two detuned triangles through a slow-breathing lowpass: drowned-cavern air.
  const gain = ctx.createGain();
  gain.gain.value = 0.045;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 320;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.07;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 140;
  lfo.connect(lfoGain).connect(filter.frequency);
  for (const freq of [110, 164.8, 220.5]) {
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    osc.connect(filter);
    osc.start();
  }
  filter.connect(gain).connect(master);
  lfo.start();
  padNodes = { gain };
}

function tone(freq, dur, { type = 'sine', vol = 0.2, slide = 0, delay = 0 } = {}) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
  gain.gain.setValueAtTime(0, t0);
  gain.gain.linearRampToValueAtTime(vol, t0 + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

function noiseBurst(dur, { vol = 0.15, freq = 900, delay = 0 } = {}) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const len = Math.max(1, (ctx.sampleRate * dur) | 0);
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  const gain = ctx.createGain();
  gain.gain.value = vol;
  src.connect(filter).connect(gain).connect(master);
  src.start(t0);
}

export const sfx = {
  step() { noiseBurst(0.05, { vol: 0.035, freq: 420 + Math.random() * 160 }); },
  dash() { noiseBurst(0.22, { vol: 0.1, freq: 1400 }); tone(300, 0.18, { type: 'sine', vol: 0.05, slide: 260 }); },
  shard(combo = 0) {
    const base = 880 * Math.pow(1.0595, Math.min(combo, 8));
    tone(base, 0.16, { type: 'sine', vol: 0.16 });
    tone(base * 1.5, 0.22, { type: 'sine', vol: 0.1, delay: 0.05 });
  },
  key() { [659, 880, 1318].forEach((f, i) => tone(f, 0.24, { type: 'triangle', vol: 0.18, delay: i * 0.09 })); },
  gate() {
    tone(82, 0.7, { type: 'sawtooth', vol: 0.12, slide: 40 });
    noiseBurst(0.6, { vol: 0.08, freq: 240 });
    tone(523, 0.4, { type: 'triangle', vol: 0.12, delay: 0.35 });
  },
  locked() { tone(140, 0.14, { type: 'square', vol: 0.07 }); tone(120, 0.18, { type: 'square', vol: 0.07, delay: 0.1 }); },
  hurt() { tone(220, 0.32, { type: 'sawtooth', vol: 0.2, slide: -150 }); noiseBurst(0.25, { vol: 0.14, freq: 700 }); },
  spot() { tone(1174, 0.12, { type: 'square', vol: 0.05 }); tone(1174, 0.12, { type: 'square', vol: 0.05, delay: 0.16 }); },
  heart() { tone(523, 0.2, { type: 'triangle', vol: 0.16 }); tone(784, 0.3, { type: 'triangle', vol: 0.16, delay: 0.12 }); },
  win() { [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.5, { type: 'triangle', vol: 0.18, delay: i * 0.13 })); },
  lose() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.55, { type: 'triangle', vol: 0.16, delay: i * 0.2 })); },
  click() { tone(740, 0.07, { type: 'triangle', vol: 0.1 }); },
};
