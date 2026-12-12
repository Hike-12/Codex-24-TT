import { clamp, type Stroke } from "./gameRef";

export type MotionSample = {
  alpha: number; beta: number; gamma: number;
  lateral: number; vertical: number; force: number;
  tilt: number; roll: number;
};

export function readMotion(event: DeviceMotionEvent, pitch: number, bank: number, tilt: number, roll: number): MotionSample | null {
  const rate = event.rotationRate;
  if (!rate || ![rate.alpha, rate.beta, rate.gamma].some(Number.isFinite)) return null;
  const finite = (n?: number | null) => n != null && Number.isFinite(n) ? n : 0;
  const a = event.acceleration;
  const x = finite(a?.x), y = finite(a?.y), z = finite(a?.z);
  // Project gravity-free acceleration onto the grip's right and up axes.
  // No position integration: a stationary phone never accumulates drift.
  const c = Math.cos(bank), s = Math.sin(bank);
  return {
    alpha: finite(rate.alpha), beta: finite(rate.beta), gamma: finite(rate.gamma),
    lateral: c * x + s * z,
    vertical: Math.sin(pitch) * y + Math.cos(pitch) * (c * z - s * x),
    force: Math.hypot(x, y, z), roll, tilt,
  };
}

export function strokeFromPeak(peak: MotionSample, push: MotionSample): Stroke {
  const speed = Math.hypot(peak.alpha, peak.beta, peak.gamma);
  const flick = clamp((speed - 110) / 455, 0.1, 1);
  // Angular speed alone remains usable on devices without linear acceleration.
  const drive = clamp((push.force - 1) / 17, 0, 1);
  const power = clamp(flick + drive * (0.37 - flick * 0.22), 0.1, 1);
  return {
    hand: peak.alpha < 0 ? -1 : 1, power, roll: peak.roll, tilt: peak.tilt,
    across: clamp(push.lateral / 16 - peak.gamma / 680, -1, 1),
    lift: clamp(push.vertical / 16 + peak.beta / 720, -1, 1),
  };
}
