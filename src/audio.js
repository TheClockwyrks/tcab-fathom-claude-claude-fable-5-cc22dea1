// Synthesized Web Audio cues (specs/flow.md): no audio files, nothing
// required for the game to run, and nothing starts until the player has
// interacted. 'M' toggles mute.

let ctx = null;
let master = null;
let muted = false;

export function unlockAudio() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume();
    return;
  }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.22;
    master.connect(ctx.destination);
  } catch {
    ctx = null;
  }
}

export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.22;
  return muted;
}

export const isMuted = () => muted;

function tone({ freq = 440, end = freq, dur = 0.1, type = 'sine', gain = 0.5, when = 0 }) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + when;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  osc.frequency.exponentialRampToValueAtTime(Math.max(30, end), t0 + dur);
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  osc.connect(g).connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

function noise({ dur = 0.2, gain = 0.3, freq = 800, when = 0 }) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + when;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const filt = ctx.createBiquadFilter();
  filt.type = 'lowpass';
  filt.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  src.connect(filt).connect(g).connect(master);
  src.start(t0);
}

export const sfx = {
  eat(glow) {
    tone({ freq: 520 + glow * 320, end: 720 + glow * 320, dur: 0.06, type: 'square', gain: 0.16 });
  },
  sonar() {
    tone({ freq: 980, end: 320, dur: 0.32, type: 'sine', gain: 0.3 });
  },
  listenerPing() {
    tone({ freq: 460, end: 190, dur: 0.3, type: 'sine', gain: 0.14 });
  },
  ink() {
    noise({ dur: 0.28, gain: 0.3, freq: 420 });
  },
  flareCharge() {
    tone({ freq: 180, end: 560, dur: 0.45, type: 'triangle', gain: 0.12 });
  },
  flareBloom() {
    noise({ dur: 0.4, gain: 0.22, freq: 1400 });
    tone({ freq: 120, end: 70, dur: 0.4, type: 'sine', gain: 0.2 });
  },
  drifter() {
    tone({ freq: 700, end: 1050, dur: 0.18, type: 'sine', gain: 0.22 });
    tone({ freq: 1050, end: 1400, dur: 0.18, type: 'sine', gain: 0.16, when: 0.12 });
  },
  caught() {
    tone({ freq: 420, end: 60, dur: 0.7, type: 'sawtooth', gain: 0.25 });
    noise({ dur: 0.5, gain: 0.16, freq: 300 });
  },
  descend() {
    tone({ freq: 330, end: 330, dur: 0.16, type: 'triangle', gain: 0.2 });
    tone({ freq: 415, end: 415, dur: 0.16, type: 'triangle', gain: 0.2, when: 0.14 });
    tone({ freq: 495, end: 495, dur: 0.3, type: 'triangle', gain: 0.2, when: 0.28 });
  },
  countTick() {
    tone({ freq: 640, end: 640, dur: 0.06, type: 'square', gain: 0.1 });
  },
  dive() {
    tone({ freq: 520, end: 780, dur: 0.2, type: 'square', gain: 0.14 });
  },
  menuMove() {
    tone({ freq: 500, end: 560, dur: 0.05, type: 'square', gain: 0.08 });
  },
  menuSelect() {
    tone({ freq: 660, end: 880, dur: 0.12, type: 'square', gain: 0.12 });
  },
  gameOver() {
    tone({ freq: 300, end: 60, dur: 1.1, type: 'sine', gain: 0.3 });
  },
};
