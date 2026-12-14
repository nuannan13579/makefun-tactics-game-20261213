// Synthesized sound: a slow plucked-string war ballad plus battle effects.
// Everything is WebAudio oscillators and filtered noise; no audio files.
let ctx = null;
let master = null;
let muted = false;
let musicTimer = null;
let step = 0;

export function ensureAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);
  } catch { ctx = null; }
}
export function setMuted(m) {
  muted = m;
  if (master) master.gain.value = m ? 0 : 0.5;
}
export function isMuted() { return muted; }

function tone(freq, dur, { type = 'sine', gain = 0.2, slide = 0, delay = 0 } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(master);
  osc.start(t); osc.stop(t + dur + 0.05);
}

function noise(dur, { gain = 0.2, freq = 1200, q = 0.8, delay = 0, slideTo = 0 } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass'; filter.frequency.setValueAtTime(freq, t); filter.Q.value = q;
  if (slideTo) filter.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(filter).connect(g).connect(master);
  src.start(t);
}

export const sfx = {
  select() { tone(660, 0.07, { type: 'triangle', gain: 0.08 }); },
  move() { noise(0.12, { gain: 0.05, freq: 500, slideTo: 900 }); },
  confirm() { tone(523, 0.1, { type: 'triangle', gain: 0.1 }); tone(784, 0.14, { type: 'triangle', gain: 0.1, delay: 0.07 }); },
  cancel() { tone(392, 0.1, { type: 'triangle', gain: 0.08, slide: -120 }); },
  swing() { noise(0.16, { gain: 0.16, freq: 2400, q: 2, slideTo: 600 }); },
  hit() { noise(0.14, { gain: 0.25, freq: 300, q: 0.6 }); tone(120, 0.16, { gain: 0.22, slide: -60 }); },
  crit() { noise(0.25, { gain: 0.3, freq: 1800, q: 1.2, slideTo: 300 }); tone(880, 0.3, { type: 'sawtooth', gain: 0.06, slide: -500 }); },
  miss() { noise(0.18, { gain: 0.1, freq: 3000, q: 3, slideTo: 1200 }); },
  bow() { tone(180, 0.12, { type: 'triangle', gain: 0.12, slide: 300 }); noise(0.2, { gain: 0.07, freq: 4000, q: 2, slideTo: 1500 }); },
  magic() { tone(320, 0.45, { type: 'sawtooth', gain: 0.05, slide: 700 }); noise(0.5, { gain: 0.14, freq: 700, slideTo: 2400 }); },
  explosion() { noise(0.7, { gain: 0.4, freq: 160, q: 0.4 }); tone(64, 0.7, { gain: 0.35, slide: -30 }); },
  heal() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.35, { type: 'sine', gain: 0.09, delay: i * 0.09 })); },
  death() { tone(220, 0.6, { type: 'triangle', gain: 0.16, slide: -160 }); noise(0.4, { gain: 0.12, freq: 400, slideTo: 100 }); },
  levelup() { [392, 523, 659, 784].forEach((f, i) => tone(f, 0.4, { type: 'triangle', gain: 0.13, delay: i * 0.11 })); },
  horn() { tone(196, 0.7, { type: 'sawtooth', gain: 0.07 }); tone(294, 0.7, { type: 'sawtooth', gain: 0.05, delay: 0.02 }); },
  victory() { [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, 0.7, { type: 'triangle', gain: 0.14, delay: i * 0.16 })); },
  defeat() { [392, 370, 349, 311].forEach((f, i) => tone(f, 0.8, { type: 'triangle', gain: 0.13, delay: i * 0.28 })); },
  coin() { tone(988, 0.1, { type: 'square', gain: 0.05 }); tone(1319, 0.25, { type: 'square', gain: 0.05, delay: 0.08 }); },
};

// A minor-pentatonic pluck pattern over a slow drone: the Vale's war ballad.
const MELODY = [220, 0, 262, 0, 330, 0, 262, 0, 196, 0, 262, 0, 294, 0, 0, 0,
                220, 0, 262, 0, 330, 392, 330, 0, 294, 262, 0, 0, 220, 0, 0, 0];
export function startMusic() {
  if (!ctx || musicTimer) return;
  const tick = () => {
    if (!muted) {
      const note = MELODY[step % MELODY.length];
      if (note) {
        tone(note, 0.9, { type: 'triangle', gain: 0.055 });
        tone(note * 2, 0.5, { type: 'sine', gain: 0.018 });
      }
      if (step % 16 === 0) tone(110, 3.4, { type: 'sine', gain: 0.05 });
      if (step % 16 === 8) tone(98, 3.4, { type: 'sine', gain: 0.045 });
    }
    step++;
    musicTimer = setTimeout(tick, 340);
  };
  tick();
}
export function stopMusic() {
  if (musicTimer) clearTimeout(musicTimer);
  musicTimer = null;
}
