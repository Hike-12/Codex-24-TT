import { clamp, type Stroke } from "./gameRef";

export type MotionSample = {
  pitchRate: number; turnRate: number; bankRate: number;
  lateral: number; vertical: number; forward: number; force: number;
  tilt: number; roll: number;
};

export const sensitivityRange = { min: 50, max: 150, step: 5 };

export function readMotion(event: DeviceMotionEvent, pitch: number, bank: number, tilt: number, roll: number, gain = 1, turn = 0): MotionSample | null {
  const rate = event.rotationRate;
  const a = event.acceleration;
  if (![rate?.alpha, rate?.beta, rate?.gamma, a?.x, a?.y, a?.z].some(Number.isFinite)) return null;
  const value = (n?: number | null) => n != null && Number.isFinite(n) ? n : 0;
  const x = value(a?.x), y = value(a?.y), z = value(a?.z);
  // Orientation angles are Z-X-Y. In contrast, rotationRate.alpha/beta/gamma
  // are angular velocities about X/Y/Z. Rotate both sensors into the same
  // right, forward, up frame relative to the player's starting heading.
  const c = Math.cos(bank), s = Math.sin(bank);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const ct = Math.cos(turn), st = Math.sin(turn);
  const wx = value(rate?.alpha), wy = value(rate?.beta), wz = value(rate?.gamma);
  const across = c * wx + s * wz;
  const forward = cp * wy - sp * (c * wz - s * wx);
  const up = (i: number, j: number, k: number) => sp * j + cp * (c * k - s * i);
  // Some devices reverse both acceleration vectors. Compare their
  // difference (gravity only) with the phone's known vertical.
  const g = event.accelerationIncludingGravity;
  const gravity = g && g.x != null && g.y != null && g.z != null ? up(g.x - x, g.y - y, g.z - z) : 0;
  const sign = gravity < -5 ? -1 : 1;
  return {
    pitchRate: (ct * across - st * forward) * gain,
    turnRate: -up(wx, wy, wz) * gain,
    bankRate: (st * across + ct * forward) * gain,
    lateral: (ct * (c * x + s * z) - st * (cp * y - sp * (c * z - s * x))) * sign * gain,
    forward: (st * (c * x + s * z) + ct * (cp * y - sp * (c * z - s * x))) * sign * gain,
    vertical: up(x, y, z) * sign * gain,
    force: Math.hypot(x, y, z) * gain,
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
  const rx = Math.cos(gamma * rad);
  const ry = Math.sin(beta * rad) * nx;
  const rz = -Math.cos(beta * rad) * nx;
  // A sideways lean near upright can change reported yaw by 90 degrees.
  // Use the horizontal direction of the phone's right edge at calibration.
  const headingOffset = Math.hypot(rx, ry) < 0.01 ? 0 : Math.atan2(ry, rx);
  return (yaw: number, pitch: number, bank: number) => {
    const turn = (alpha - yaw) * rad;
    const x = nx * Math.cos(turn) - ny * Math.sin(turn);
    const y = nx * Math.sin(turn) + ny * Math.cos(turn);
    const up = y * Math.cos(pitch * rad) + nz * Math.sin(pitch * rad);
    const normal = nz * Math.cos(pitch * rad) - y * Math.sin(pitch * rad);
    // Also recognize leaning the tip left/right with the screen facing
    // the player. That rotates around the screen normal, leaving it fixed.
    const tip = (rx * Math.sin(turn) + ry * Math.cos(turn)) * Math.cos(pitch * rad) + rz * Math.sin(pitch * rad);
    const lean = wristAngle(Math.asin(clamp(tip, -1, 1)) / rad);
    const face = wristAngle(bank - Math.atan2(x, normal) / rad);
    return {
      turn: -turn - headingOffset,
      roll: Math.abs(lean) > Math.abs(face) ? lean : face,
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

const angularSpeed = (m: MotionSample) => Math.hypot(m.pitchRate, m.turnRate, m.bankRate);

export function strokeFromPeak(peak: MotionSample, push: MotionSample, sweep = 0): Stroke {
  const speed = angularSpeed(peak);
  const flick = Math.max(0, (speed - 110) / 320);
  const drive = Math.max(0, (push.force - 4) / 12);
  // A flick or a drive can reach full power alone. Add a smaller boost
  // from the other sensor, leaving room for faster combined swings.
  const peakForce = Math.max(flick, drive);
  // Leave headroom above a normal smash for a full, overhit swing.
  const strong = Math.min(1, peakForce - 0.75 * Math.max(0, peakForce - 0.85));
  const combined = strong + 0.27 * Math.min(flick, drive, 1) * (1 - strong);
  const power = clamp(combined ** 0.8, 0.22, 1);
  // Swinging around the body and tipping the phone sideways can both aim.
  // A deliberate pre-swing face angle takes priority over wrist pronation.
  const wrist = peak.turnRate + 0.78 * peak.bankRate;
  const flickAim = Math.sign(wrist) * Math.max(0, Math.abs(wrist) - 55) / 340;
  const path = sweep || flickAim;
  const opposing = path * peak.roll < 0;
  const influence = 1 - clamp(Math.abs(peak.roll) * (opposing ? 3.5 : 0.62), 0, 1);
  const vertical = Math.sign(push.vertical) * Math.max(0, Math.abs(push.vertical) - 2.5);
  const brush = Math.sign(peak.pitchRate) * Math.max(0, Math.abs(peak.pitchRate) - 65);
  const lift = vertical / 13 + brush / 420;
  return {
    hand: (peak.roll || path) < 0 ? -1 : 1,
    power, roll: peak.roll, tilt: peak.tilt,
    across: clamp(path, -1, 1) * influence,
    lift: clamp(lift, -1, 1),
  };
}

export const peakWindowMs = 35;

function alignedPush(a: MotionSample, b: MotionSample) {
  return a.force >= 4 && b.force >= 4 &&
    a.forward * b.forward + a.lateral * b.lateral + a.vertical * b.vertical > 0.5 * a.force * b.force;
}

function alignedTurn(a: MotionSample, b: MotionSample, threshold = 65) {
  const u = angularSpeed(a), v = angularSpeed(b);
  return u >= threshold && v >= threshold &&
    a.pitchRate * b.pitchRate + a.turnRate * b.turnRate + a.bankRate * b.bankRate > 0.5 * u * v;
}

export function swingDetector(emit: (shot: Stroke, at: number, deliberate: boolean, turning: boolean) => void) {
  let armed = true, lastSwing = -Infinity;
  let previousAt = -Infinity, previousLateral = 0, minimum = Infinity;
  let previous: MotionSample | undefined;
  let preparation: MotionSample | undefined;
  let prepLow = 0;
  let pending: {
    first: MotionSample; fastest: MotionSample; push: MotionSample; speed: number;
    lateral: number; samples: number; deliberate: boolean; turning: boolean;
    vertical: number; forceSum: number;
  } | undefined;

  function flush() {
    if (!pending) return;
    const { first, fastest, push, lateral, samples, deliberate, turning, vertical, forceSum } = pending;
    pending = undefined;
    // One isolated accelerometer spike is not evidence of a sideways sweep.
    const sweep = samples >= 2 ? lateral / samples / 17 : 0;
    // Peak force determines pace. Use the path through the capture window
    // for lift so one noisy frame at peak force can't turn a drive into a lob.
    const path = forceSum ? { ...push, vertical: vertical / forceSum * push.force } : push;
    emit(strokeFromPeak({ ...fastest, roll: first.roll, tilt: first.tilt }, path, sweep), lastSwing, deliberate, turning);
  }

  function sample(motion: MotionSample, now: number, listening = true, gain = 1) {
    const speed = angularSpeed(motion);
    const { force } = motion;
    const gap = now - previousAt;
    // Low sensitivity should soften pace and aim without requiring twice
    // the physical effort just to register a stroke.
    const arm = force / 8.5, wrist = speed / 120;
    const effort = Math.max(arm, wrist) * Math.max(1, 0.8 / gain);
    // A steady backswing is still preparation. A fresh acceleration or
    // change in the dominant motion axis can start a stroke across the cue.
    const continuing = preparation && gap <= 80 &&
      (arm > wrist ? alignedPush(preparation, motion) : alignedTurn(preparation, motion));
    if (!listening || (continuing && effort < prepLow + 0.3)) {
      prepLow = listening ? Math.min(prepLow, effort) : effort;
      preparation = continuing || effort >= 0.64 ? motion : undefined;
      pending = undefined;
      previous = undefined;
      previousAt = now;
      previousLateral = 0;
      armed = true;
      lastSwing = -Infinity;
      minimum = Infinity;
      return false;
    }
    preparation = undefined;
    const lateral = Math.abs(motion.lateral) > Math.max(4, force * 0.42) ? motion.lateral : 0;
    const elapsed = now - lastSwing;
    if (pending && elapsed > peakWindowMs) flush();
    if (pending) {
      // A fast reversal is braking, not a new direction for this stroke.
      const { first } = pending;
      if (elapsed >= 5) {
        if (alignedPush(first, motion) || alignedTurn(first, motion)) pending.deliberate = true;
        if (alignedTurn(first, motion, 110)) pending.turning = true;
      }
      if (speed > pending.speed &&
          first.pitchRate * motion.pitchRate + first.turnRate * motion.turnRate + first.bankRate * motion.bankRate >= 0) {
        pending.fastest = motion;
        pending.speed = speed;
      }
      if (lateral && lateral * pending.lateral >= 0) {
        pending.lateral += lateral;
        pending.samples++;
      }
      if (force >= 4 && (pending.push.force < 4 || alignedPush(pending.push, motion))) {
        pending.vertical += motion.vertical;
        pending.forceSum += force;
        if (force > pending.push.force) pending.push = motion;
      }
      return false;
    }
    if (speed < 50 && force < 2.5) armed = true;
    // Recover even without a quiet sample. For sustained readings require
    // a fresh rise so a single long follow-through doesn't auto-repeat.
    const sparse = gap > 80;
    // A 30 Hz device may only deliver one sample after the trigger.
    // Count a consistent lead-in without extending the capture window.
    const lead = gap <= 40 && previousLateral * lateral > 0 ? previousLateral : 0;
    const recent = gap >= 5 && gap <= 40 ? previous : undefined;
    const push = !!recent && alignedPush(recent, motion);
    const turn = !!recent && alignedTurn(recent, motion);
    // Two aligned frames can confirm a gentle stroke. With only one sensor
    // require a rising signal, or two strong frames straddling a 30 Hz peak.
    const lightPush = push && force >= 6.8 &&
      (force > recent.force + 0.02 * gap || (gap >= 25 && recent.force >= 6.8));
    const lightTurn = turn && speed >= 88 &&
      (speed > angularSpeed(recent) + 0.25 * gap || (gap >= 25 && angularSpeed(recent) >= 88));
    const combined = push && turn && force >= 5.5 && speed >= 80;
    const strength = lightPush || lightTurn || combined ? Math.max(1, effort) : effort;
    previous = motion;
    previousLateral = lateral;
    previousAt = now;
    minimum = elapsed < 300 ? strength : Math.min(minimum, strength);
    if (elapsed >= 320 && (sparse || minimum < 1 || strength >= minimum + 0.35)) armed = true;
    if (!armed || elapsed < 300 || strength < 1) return false;
    pending = { first: motion, fastest: motion, push: motion, speed, deliberate: push || turn,
      turning: !!recent && alignedTurn(recent, motion, 110),
      vertical: force >= 4 ? motion.vertical : 0, forceSum: force >= 4 ? force : 0,
      lateral: lateral + lead, samples: lead ? 2 : lateral ? 1 : 0 };
    armed = false;
    minimum = strength;
    lastSwing = now;
    return true;
  }

  return { sample, flush };
}
