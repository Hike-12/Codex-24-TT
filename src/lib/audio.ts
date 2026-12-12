import type { Sound } from "./gameRef";

let context: AudioContext | undefined;
let enabled = true;
let noise: AudioBuffer;

export function unlockAudio() {
  if (!enabled || !window.AudioContext) return;
  if (!context) {
    context = new AudioContext();
    noise = context.createBuffer(1, Math.round(context.sampleRate * 0.12), context.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  }
  if (context.state === "suspended") void context.resume().catch(() => {});
}

export function setSound(value: boolean) {
  enabled = value;
  if (value) unlockAudio();
}

export function playImpact(kind: Sound, speed: number) {
  const ctx = context;
  if (!enabled || ctx?.state !== "running") return;
  const now = ctx.currentTime;
  const hit = kind === "paddle";
  function envelope(volume: number, decay: number) {
    const gain = ctx!.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + decay);
    gain.connect(ctx!.destination);
    return gain;
  }
  const snap = ctx.createBufferSource();
  snap.buffer = noise;
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = hit ? 2100 + speed * 450 : 950;
  snap.connect(filter).connect(envelope(hit ? 0.8 : 0.26, hit ? 0.082 : 0.045));
  snap.start(now);
  const body = ctx.createOscillator();
  body.frequency.setValueAtTime(hit ? 330 + speed * 38 : 192, now);
  body.frequency.exponentialRampToValueAtTime(hit ? 152 : 76, now + 0.085);
  body.connect(envelope(hit ? 0.34 : 0.19, 0.16));
  body.start(now);
  body.stop(now + 0.17);
}
