import type { Sound } from "./gameRef";

let context: AudioContext | undefined;
let enabled = true;

export function unlockAudio() {
  if (!enabled || !window.AudioContext) return;
  context ??= new AudioContext();
  if (context.state === "suspended") void context.resume().catch(() => {});
}

export function setSound(value: boolean) {
  enabled = value;
  if (value) unlockAudio();
}

export function playImpact(kind: Sound, speed: number) {
  if (kind === "paddle" && navigator.vibrate && navigator.userActivation?.hasBeenActive) {
    navigator.vibrate(30);
  }
  if (!enabled || context?.state !== "running") return;
  const now = context.currentTime;
  const osc = context.createOscillator();
  const gain = context.createGain();
  const pitch = { paddle: 540, bounce: 850, net: 145 }[kind] + speed * 19;
  osc.type = kind === "net" ? "sawtooth" : "triangle";
  osc.frequency.setValueAtTime(pitch, now);
  osc.frequency.exponentialRampToValueAtTime(pitch * 0.42, now + 0.055);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(Math.min(0.24, speed * 0.035), now + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
  osc.connect(gain).connect(context.destination);
  osc.start(now);
  osc.stop(now + 0.09);
}
