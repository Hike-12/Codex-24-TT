import { clamp, type Sound } from "./gameRef";

let context: AudioContext | undefined;
let enabled = true;
let output: GainNode;
let noise: AudioBuffer;
let applause: AudioBuffer;

// Bake the scattered claps once so even a match win only needs a few sources.
function createApplause(ctx: AudioContext, hiss: AudioBuffer) {
  const buffer = ctx.createBuffer(2, hiss.length, hiss.sampleRate);
  const source = hiss.getChannelData(0);
  const length = Math.round(hiss.sampleRate * 0.025);
  for (let channel = 0; channel < 2; channel++) {
    const samples = buffer.getChannelData(channel);
    for (let i = 0; i < 180; i++) {
      const start = Math.floor(Math.random() * (samples.length - length));
      const offset = Math.floor(Math.random() * (source.length - length));
      let level = 0.1 + Math.random() * 0.45;
      for (let j = 0; j < length; j++) {
        samples[start + j] = samples[start + j]! + level * source[offset + j]!;
        level *= 0.994;
      }
    }
  }
  return buffer;
}

export function unlockAudio() {
  if (!enabled || !window.AudioContext) return;
  if (!context) {
    context = new AudioContext();
    output = context.createGain();
    output.connect(context.destination);
    noise = context.createBuffer(1, 22050 * 3, 22050);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    applause = createApplause(context, noise);
  }
  if (context.state === "suspended") void context.resume().catch(() => {});
}

export function setSound(value: boolean) {
  enabled = value;
  if (value) unlockAudio();
  if (context) output.gain.setTargetAtTime(value ? 1 : 0, context.currentTime, 0.004);
}

function band(ctx: AudioContext, buffer: AudioBuffer, hz: number, endHz: number, q: number,
              destination: GainNode, time: number, duration: number) {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.Q.value = q;
  filter.frequency.setValueAtTime(hz, time);
  filter.frequency.linearRampToValueAtTime(endHz, time + duration * 0.4);
  source.connect(filter).connect(destination);
  source.start(time, Math.random() * (buffer.duration - duration), duration);
}

export function playImpact(kind: Sound, speed: number, kmh?: number) {
  const ctx = context;
  if (!enabled || ctx?.state !== "running") return;
  const now = ctx.currentTime;
  const hit = kind === "paddle";
  const strength = hit ? clamp(((kmh || (speed === 2 ? 145 : 95)) - 50) / 110, 0, 1)
    : clamp(speed / 8, 0, 1);
  function envelope(volume: number, decay: number) {
    const gain = ctx!.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + decay);
    gain.connect(output);
    return gain;
  }
  if (kind === "net") {
    band(ctx, noise, 3500, 850, 1, envelope(0.38, 0.18), now, 0.18);
    band(ctx, noise, 450, 260, 5, envelope(0.55, 0.26), now, 0.26);
    return;
  }
  const snap = hit ? 1900 + 1600 * strength : 800 + 420 * strength;
  const volume = hit ? 0.44 + 0.45 * strength : 0.13 + 0.21 * strength;
  band(ctx, noise, snap, snap * 0.8, 1, envelope(volume, hit ? 0.09 : 0.055), now, 0.09);
  const body = ctx.createOscillator();
  const pitch = hit ? 315 + strength * 114 : 156 + strength * 58;
  body.frequency.setValueAtTime(pitch + Math.random() * 12, now);
  body.frequency.exponentialRampToValueAtTime(hit ? 152 : 76, now + 0.085);
  body.connect(envelope(hit ? 0.21 + 0.17 * strength : 0.09 + 0.12 * strength, 0.16));
  body.start(now);
  body.stop(now + 0.17);
}

export function playPoint(won: boolean, matchOver: boolean, rally: number) {
  const ctx = context;
  if (!enabled || ctx?.state !== "running") return;
  const start = ctx.currentTime + 0.06;
  const excitement = matchOver ? 1 : clamp(rally / 12, 0, 1);
  const duration = matchOver ? 2.2 : 0.68 + 0.38 * excitement;
  const level = (won ? 0.095 : 0.07) + 0.075 * excitement;
  const crowd = ctx.createGain();
  crowd.gain.setValueAtTime(0, start);
  crowd.gain.linearRampToValueAtTime(level, start + 0.12);
  crowd.gain.linearRampToValueAtTime(level * 0.85, start + duration * 0.44);
  crowd.gain.linearRampToValueAtTime(0, start + duration);
  crowd.connect(output);
  // Two rising vocal bands over wide stereo claps, with a brighter home cheer.
  const pitch = (won ? 1.06 : 0.92) + 0.06 * Math.random();
  band(ctx, noise, 480, 690 * pitch, 4, crowd, start, duration);
  band(ctx, noise, 960, 1310 * pitch, 5, crowd, start, duration);
  band(ctx, applause, 1650, 1800, 0.7, crowd, start, duration);
}
