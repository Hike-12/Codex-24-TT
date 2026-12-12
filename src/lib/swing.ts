import { clamp, type Stroke } from "./gameRef";

export type MotionSample = {
  alpha: number; beta: number; gamma: number;
  vertical: number; force: number;
  tilt: number; roll: number;
};

export function readMotion(event: DeviceMotionEvent, pitch: number, bank: number, tilt: number, roll: number): MotionSample | null {
  const rate = event.rotationRate;
  const a = event.acceleration;
  if (![rate?.alpha, rate?.beta, rate?.gamma, a?.x, a?.y, a?.z].some(Number.isFinite)) return null;
  const finite = (n?: number | null) => n != null && Number.isFinite(n) ? n : 0;
  const x = finite(a?.x), y = finite(a?.y), z = finite(a?.z);
  // Linear acceleration contributes power and lift, never left/right aim.
  const c = Math.cos(bank), s = Math.sin(bank);
  return {
    alpha: finite(rate?.alpha), beta: finite(rate?.beta), gamma: finite(rate?.gamma),
    vertical: Math.sin(pitch) * y + Math.cos(pitch) * (c * z - s * x),
    force: Math.hypot(x, y, z), roll, tilt,
  };
}

export function wristAngle(delta: number) {
  const degrees = (delta + 540) % 360 - 180;
  if (Math.abs(degrees) <= 10) return 0;
  return Math.sign(degrees) * Math.min(1, (Math.abs(degrees) - 10) / 45);
}

export function wristHistory() {
  const poses: { at: number; roll: number; tilt: number }[] = [];
  function record(at: number, roll: number, tilt: number) {
    poses.push({ at, roll, tilt });
    // Keep one prior pose for phones that report orientation only on change.
    while (poses.length > 1 && poses[1]!.at <= at - 120) poses.shift();
  }
  function before(now: number) {
    let roll = 0, tilt = 0, count = 0;
    let held;
    for (const pose of poses) {
      // Exclude the start of the flick, even if orientation arrives first.
      if (pose.at > now - 30) break;
      if (pose.at < now - 120) {
        held = pose;
        continue;
      }
      roll += pose.roll;
      tilt += pose.tilt;
      count++;
    }
    if (!count) return { roll: held?.roll ?? 0, tilt: held?.tilt ?? 0 };
    return { roll: roll / count, tilt: tilt / count };
  }
  return { record, before };
}

export function strokeFromPeak(peak: MotionSample, push: MotionSample): Stroke {
  const speed = Math.hypot(peak.alpha, peak.beta, peak.gamma);
  const flick = clamp((speed - 110) / 320, 0, 1);
  const drive = clamp((push.force - 4) / 12, 0, 1);
  // A flick or a drive can reach full power alone. Add a smaller boost
  // from the other sensor, leaving room for faster combined swings.
  const strong = Math.max(flick, drive);
  const combined = strong + 0.27 * Math.min(flick, drive) * (1 - strong);
  const power = clamp(combined ** 0.8, 0.22, 1);
  const wrist = Math.abs(peak.gamma) >= Math.abs(peak.alpha) ? peak.gamma : -peak.alpha;
  const across = Math.abs(wrist) >= 65 ? wrist / 850 * (1 - Math.abs(peak.roll)) : 0;
  return {
    hand: peak.alpha < 0 ? -1 : 1,
    power, roll: peak.roll, tilt: peak.tilt,
    across: clamp(across, -1, 1),
    lift: clamp(push.vertical / 24 + peak.beta / 990, -1, 1),
  };
}

export const peakWindowMs = 35;

export function swingDetector(emit: (shot: Stroke) => void) {
  let armed = true, lastSwing = -Infinity;
  let previousAt = -Infinity, minimum = Infinity;
  let pending: { first: MotionSample; fastest: MotionSample; push: MotionSample; speed: number } | undefined;

  function flush() {
    if (!pending) return;
    const { first, fastest, push } = pending;
    pending = undefined;
    emit(strokeFromPeak({ ...fastest, roll: first.roll, tilt: first.tilt }, push));
  }

  function sample(motion: MotionSample, now: number) {
    const speed = Math.hypot(motion.alpha, motion.beta, motion.gamma);
    const { force } = motion;
    const elapsed = now - lastSwing;
    if (pending && elapsed > peakWindowMs) flush();
    if (pending) {
      // A fast reversal is braking, not a new direction for this stroke.
      const { first } = pending;
      if (speed > pending.speed &&
          first.alpha * motion.alpha + first.beta * motion.beta + first.gamma * motion.gamma >= 0) {
        pending.fastest = motion;
        pending.speed = speed;
      }
      if (force > pending.push.force) pending.push = motion;
      return false;
    }
    if (speed < 50 && force < 2.5) armed = true;
    // Recover even without a quiet sample. For sustained readings require
    // a fresh rise so a single long follow-through doesn't auto-repeat.
    const strength = Math.max(speed / 120, force / 8.5);
    const sparse = now - previousAt > 80;
    previousAt = now;
    minimum = elapsed < 300 ? strength : Math.min(minimum, strength);
    if (elapsed >= 320 && (sparse || minimum < 1 || strength >= minimum + 0.35)) armed = true;
    if (!armed || elapsed < 300 || strength < 1) return false;
    pending = { first: motion, fastest: motion, push: motion, speed };
    armed = false;
    minimum = strength;
    lastSwing = now;
    return true;
  }

  return { sample, flush };
}
