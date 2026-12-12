import { clamp, type Stroke } from "./gameRef";

export type MotionSample = {
  alpha: number; beta: number; gamma: number;
  vertical: number; force: number;
  tilt: number; roll: number;
};

export const sensitivityRange = { min: 50, max: 150, step: 5 };

export function readMotion(event: DeviceMotionEvent, pitch: number, bank: number, tilt: number, roll: number, gain = 1): MotionSample | null {
  const rate = event.rotationRate;
  const a = event.acceleration;
  if (![rate?.alpha, rate?.beta, rate?.gamma, a?.x, a?.y, a?.z].some(Number.isFinite)) return null;
  const scale = (n?: number | null) => n != null && Number.isFinite(n) ? n * gain : 0;
  const x = scale(a?.x), y = scale(a?.y), z = scale(a?.z);
  // Linear acceleration contributes power and lift, never left/right aim.
  const c = Math.cos(bank), s = Math.sin(bank);
  return {
    alpha: scale(rate?.alpha), beta: scale(rate?.beta), gamma: scale(rate?.gamma),
    vertical: Math.sin(pitch) * y + Math.cos(pitch) * (c * z - s * x),
    force: Math.hypot(x, y, z),
    // Scale intentional aim after the neutral grip deadzone.
    roll: clamp(roll * gain, -1, 1), tilt: clamp(tilt * gain, -1, 1),
  };
}

export function wristAngle(delta: number) {
  const degrees = (delta + 540) % 360 - 180;
  if (Math.abs(degrees) <= 10) return 0;
  return Math.sign(degrees) * Math.min(1, (Math.abs(degrees) - 10) / 45);
}

// Transform the calibrated screen normal into the current phone frame
// using the device Z-X-Y rotation order. This also works across a yaw wrap.
export function calibrateGrip(alpha: number, beta: number, gamma: number) {
  const rad = Math.PI / 180;
  const nx = Math.sin(gamma * rad);
  const ny = -Math.sin(beta * rad) * Math.cos(gamma * rad);
  const nz = Math.cos(beta * rad) * Math.cos(gamma * rad);
  return (yaw: number, pitch: number, bank: number) => {
    const turn = (alpha - yaw) * rad;
    const x = nx * Math.cos(turn) - ny * Math.sin(turn);
    const y = nx * Math.sin(turn) + ny * Math.cos(turn);
    const up = y * Math.cos(pitch * rad) + nz * Math.sin(pitch * rad);
    const normal = nz * Math.cos(pitch * rad) - y * Math.sin(pitch * rad);
    return {
      roll: wristAngle(bank - Math.atan2(x, normal) / rad),
      tilt: wristAngle(-Math.asin(clamp(up, -1, 1)) / rad),
    };
  };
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
  const flick = Math.max(0, (speed - 110) / 320);
  const drive = Math.max(0, (push.force - 4) / 12);
  // A flick or a drive can reach full power alone. Add a smaller boost
  // from the other sensor, leaving room for faster combined swings.
  const peakForce = Math.max(flick, drive);
  // Leave headroom above a normal smash for a full, overhit swing.
  const strong = Math.min(1, peakForce - 0.75 * Math.max(0, peakForce - 0.85));
  const combined = strong + 0.27 * Math.min(flick, drive, 1) * (1 - strong);
  const power = clamp(combined ** 0.8, 0.22, 1);
  // Blend the two axes continuously so a diagonal swing cannot flip from
  // left to right when the strongest rotation axis changes by a degree.
  const { gamma, alpha, beta } = peak;
  const wrist = (gamma * Math.abs(gamma) - alpha * Math.abs(alpha)) / Math.max(1, Math.hypot(gamma, alpha));
  const across = Math.abs(wrist) <= 55 ? 0 : (wrist - Math.sign(wrist) * 55) / 435;
  const vertical = Math.sign(push.vertical) * Math.max(0, Math.abs(push.vertical) - 2);
  const brush = Math.sign(beta) * Math.max(0, Math.abs(beta) - 65);
  return {
    hand: alpha < -55 ? -1 : 1,
    power, roll: peak.roll, tilt: peak.tilt,
    across: clamp(across, -1, 1) * (1 - 0.55 * Math.abs(peak.roll)),
    lift: clamp(vertical / 14 + brush / 480, -1, 1),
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
