import { clamp, type Stroke } from "./gameRef";

export type MotionSample = {
  alpha: number; beta: number; gamma: number;
  lateral: number; vertical: number; force: number;
  tilt: number; roll: number;
};

export function readMotion(event: DeviceMotionEvent, pitch: number, bank: number, tilt: number, roll: number): MotionSample | null {
  const rate = event.rotationRate;
  const a = event.acceleration;
  if (![rate?.alpha, rate?.beta, rate?.gamma, a?.x, a?.y, a?.z].some(Number.isFinite)) return null;
  const finite = (n?: number | null) => n != null && Number.isFinite(n) ? n : 0;
  const x = finite(a?.x), y = finite(a?.y), z = finite(a?.z);
  // Project gravity-free acceleration onto the grip's right and up axes.
  // No position integration: a stationary phone never accumulates drift.
  const c = Math.cos(bank), s = Math.sin(bank);
  return {
    alpha: finite(rate?.alpha), beta: finite(rate?.beta), gamma: finite(rate?.gamma),
    lateral: c * x + s * z,
    vertical: Math.sin(pitch) * y + Math.cos(pitch) * (c * z - s * x),
    force: Math.hypot(x, y, z), roll, tilt,
  };
}

export function wristAngle(delta: number) {
  const degrees = (delta + 540) % 360 - 180;
  return Math.sign(degrees) * clamp((Math.abs(degrees) - 3) / 52, 0, 1);
}

export function strokeFromPeak(peak: MotionSample, push: MotionSample): Stroke {
  const speed = Math.hypot(peak.alpha, peak.beta, peak.gamma);
  const flick = clamp((speed - 95) / 585, 0, 1);
  // Angular speed alone remains usable on devices without linear acceleration.
  const drive = clamp((push.force - 2) / 24, 0, 1);
  // A straight arm drive and a wrist flick can each make a full stroke.
  // When combined, weight the stronger signal to avoid doubling the force.
  const power = clamp(Math.max(flick, drive) + 0.27 * Math.min(flick, drive), 0.14, 1);
  // A sideways push is the most direct cue. With a wrist-only flick,
  // positive gamma rolls right and positive alpha swings the phone tip left.
  const wrist = Math.abs(peak.gamma) >= Math.abs(peak.alpha) ? peak.gamma : -peak.alpha;
  const wristWeight = clamp(1 - Math.abs(peak.roll) / 0.2, 0, 1);
  const across = Math.abs(push.lateral) >= 2 ? push.lateral / 22 :
    Math.abs(wrist) >= 65 ? wristWeight * wrist / 850 : 0;
  // A tilted grip during a strong arm swing shouldn't send it backwards.
  const rollWeight = push.lateral * peak.roll < 0 ? clamp((9 - Math.abs(push.lateral)) / 6, 0, 1) : 1;
  return {
    hand: (Math.abs(peak.alpha) > 65 ? peak.alpha : push.lateral) < 0 ? -1 : 1,
    power, roll: peak.roll * rollWeight, tilt: peak.tilt,
    across: clamp(across, -1, 1),
    lift: clamp(push.vertical / 24 + peak.beta / 990, -1, 1),
  };
}

// Strong strokes fire on the triggering sample. For softer strokes, keep at
// most one more sensor sample so power can rise without a long peak search.
export function swingDetector(emit: (shot: Stroke) => void) {
  let armed = true, lastSwing = -Infinity;
  let previous: MotionSample | undefined, previousAt = -Infinity;
  let pending: { fastest: MotionSample; push: MotionSample; speed: number; start: number } | undefined;

  function flush() {
    if (!pending) return;
    const { fastest, push, start } = pending;
    pending = previous = undefined;
    armed = false;
    lastSwing = start;
    emit(strokeFromPeak(fastest, push));
  }

  function sample(motion: MotionSample, now: number) {
    const speed = Math.hypot(motion.alpha, motion.beta, motion.gamma);
    const { force } = motion;
    if (pending) {
      // A fast reversal is braking, not a new direction for this stroke.
      const first = pending.fastest;
      if (speed > pending.speed &&
          first.alpha * motion.alpha + first.beta * motion.beta + first.gamma * motion.gamma >= 0) {
        pending.fastest = motion;
      }
      if (force > pending.push.force && (Math.abs(pending.push.lateral) < 2 ||
          pending.push.lateral * motion.lateral > 0)) pending.push = motion;
      flush();
    }
    if (speed < 75 && force < 3) armed = true;
    if (!armed || now - lastSwing < 300) return false;

    const recent = now - previousAt < 48 ? previous : undefined;
    previous = motion;
    previousAt = now;
    const arm = force >= 12 || (force >= 7.5 && recent && recent.force >= 5.5);
    const flick = speed >= 170 || (speed >= 135 && force >= 4);
    if (!arm && !flick) return false;
    const push = recent && recent.force > force ? recent : motion;
    pending = { fastest: motion, push, speed, start: now };
    if (speed >= 450 || force >= 16) flush();
    return !!pending;
  }

  return { sample, flush };
}
