import { clamp, halfLength, halfWidth, maxDrivePower, minBoostPower, radius, serviceLine, type Call, type Game, type ShotName, type Side, type Stroke } from "./gameRef";

type Ball = Game["ball"];
export const step = 1 / 240;
const radians = Math.PI / 180;
// F/m = rho A C v² / (2m). Cross & Lindsey, Tennis Ball Trajectories.
// The spin ratio curve and hardcourt response are gameplay approximations.
const air = 1.21 * Math.PI * radius ** 2 / (2 * 0.057);
const drag = 0.507;
const spinLift = air * 0.62 * radius;
const gravity = 9.81;

// A closed face turns an upward brush into topspin. Opening it or lifting
// more steeply trades forward pace for height. A cut produces backspin.
export function shotShape({ power, tilt, lift = 0 }: Stroke) {
  const rise = Math.max(0, lift);
  const cut = clamp((-lift - 0.08) * 2.5, 0, 1);
  const lob = clamp(Math.max(0, -tilt) + Math.max(0, rise - 0.22) * 1.35 - Math.max(0, tilt) * 0.85, 0, 1) * (1 - cut);
  const brush = Math.min(1, rise * 3) * (1 - lob);
  const name: ShotName = lob >= 0.42 ? "Lob" : cut >= 0.8 ? "Slice" : brush >= 0.4 ? "Topspin" :
    power >= 0.8 ? "Smash" : "Drive";
  return { lob, cut, brush, name };
}

// Only boost the drive already in flight towards contact. Never replace its
// direction, spin, or timing with values from the follow-up tap.
export function boostDrive(shot: Stroke, id: number): Stroke {
  if (shot.motionId !== id || shot.power < minBoostPower || shotShape(shot).name !== "Drive") return shot;
  const effort = clamp((shot.power - minBoostPower) / (maxDrivePower - minBoostPower), 0, 1);
  return { ...shot, power: 0.8 + 0.15 * effort ** 1.6, motionId: undefined };
}

export function hitBall(b: Ball, side: Side, shot: Stroke, timing: number, serving: boolean, speedFactor = 1, pitchError = 0) {
  const { power, hand, tilt, roll, across = 0, lift = 0 } = shot;
  const lane = b.x * side;
  const line = Math.abs(lane) < 0.4 ? hand : Math.sign(lane);
  const early = clamp((timing - 0.075) / 0.2, -1, 1);
  // Blend timing with the intended direction in metres on the far court.
  const direction = roll * 3.2 + across * 3.1;
  // An early or late contact shifts placement within the chosen lane. It
  // must never steer a deliberate left swing right, or vice versa.
  const timingShift = direction === 0 ? 0.42 : Math.min(0.62, Math.abs(direction) * 0.36);
  const target = serving ? direction * 0.9 : direction - line * early * timingShift;
  // Open the face or swing upward to trade forward speed for height.
  // Scale the launch angle with power and distance from the net, leaving
  // the actual landing point entirely to gravity, spin and drag.
  const { lob, cut, brush, name } = shotShape(shot);
  const approach = clamp(11.5 - side * b.z, -1.7, 6);
  const soft = 1 - power;
  const driveSpeed = 14 + (28 - 16 * cut) * power - 0.7 * approach;
  const lobSpeed = 15.2 + 3 * power - 0.48 * approach;
  const arc = lob * (1 + 0.65 * power * (1 - lob));
  const baseSpeed = serving ? 22 + 22 * power : 1 / ((1 - arc) / driveSpeed + arc / lobSpeed);
  const factor = serving ? speedFactor : 1 + (speedFactor - 1) * (1 - arc) ** 2 * (1 - 0.75 * cut);
  const pace = baseSpeed * factor;
  // These launch curves are fitted to the same drag model below. Soft
  // strokes open the face, while a full flat drive can clear the baseline.
  const drivePitch = 6.5 + 22 * soft ** 3 + 1.7 * soft + 0.55 * power ** 16;
  const cutPitch = 7.05 + 14 * soft ** 2 + 1.7 * Math.max(0, -tilt) + 0.38 * Math.max(0, -approach);
  const face = serving ? -4.33 + 2.2 * soft + 2.2 * soft ** 2 + 2.7 * soft ** 3 - 1.55 * tilt + 1.8 * lift :
    drivePitch + (34 - drivePitch) * lob + (cutPitch - drivePitch) * cut + 1.75 * brush
    - 2.6 * Math.max(0, tilt) - 3 * Math.max(0, tilt) ** 4
    - 0.4 * approach + (3 - 0.6 * (power - 0.45)) * (1 - b.y);
  // Faster shots spend less time falling. Split the compensation between
  // a flatter face and extra topspin to preserve clearance over the net.
  const distance = b.z * side + (serving ? 5 : 6 + 5 * power);
  const extraDrop = gravity * (factor ** 2 - 1);
  const spinShare = serving ? 0 : 0.4 * (1 - cut);
  const drop = 0.5 * extraDrop * distance * (1 + 2 * air * drag * distance / 3);
  const pitch = (face + pitchError) * radians - (1 - spinShare) * drop / pace ** 2;
  const flat = pace * Math.cos(pitch);
  b.tape = false;
  b.vy = pace * Math.sin(pitch);
  // Angular velocities in rad/s. A rising brush adds topspin while a
  // sideways cut curves the flight toward the hitter's left or right.
  b.hot = serving ? power >= 0.8 : name === "Smash";
  b.spin = serving ? 120 + 52 * tilt + 45 * lift :
    (75 + 165 * power + 62 * tilt + 68 * brush) * (1 - lob - cut) + 35 * lob - 90 * cut;
  b.spin = b.spin * factor + spinShare * extraDrop * (1 + air * drag * distance / 3) / (spinLift * pace);
  b.slice = side * (across * 95 + roll * 35) * factor;

  // Account for the ball's sideways curve when aiming at the landing spot.
  const receiver = side === 1 ? -1 : 1;
  const carry = forwardCarry(b, receiver, flat);
  const lateral = clamp((target - lane - side * carry.drift) / Math.max(1, carry.distance), -0.75, 0.75);
  b.vx = side * flat * lateral;
  b.vz = -side * flat * Math.sqrt(1 - lateral * lateral);
  return serving ? "Serve" : name;
}

function forwardCarry(ball: Ball, receiver: Side, flat: number) {
  const b = { ...ball, x: 0, vx: 0, vz: receiver * flat };
  for (let i = 0; i < 4 / step; i++) {
    if (fly(b, step, receiver)) break;
  }
  return { distance: Math.abs(b.z - ball.z), drift: b.x };
}

function bounce(b: Ball) {
  // Tangential slip at the contact patch. Friction can only oppose slip,
  // capped by the normal impulse. Some lost translation becomes forward spin.
  const speed = Math.hypot(b.vx, b.vz);
  const restitution = clamp(0.84 + b.vy * 0.011 + 0.001 * Math.min(0, b.spin), 0.64, 0.82);
  const limit = -0.58 * (1 + restitution) * b.vy;
  const impulse = clamp((speed - b.spin * radius) * 0.4, -limit, limit);
  const ratio = 1 - impulse / Math.max(speed, 0.01);
  b.vx *= ratio;
  b.vz *= ratio;
  b.spin += 1.5 * impulse / radius;
  b.slice *= 0.8;
  b.vy *= -restitution;
}

// The prediction and the live ball use identical integration and line calls.
export function fly(b: Ball, dt: number, receiver: Side, serving = false): Call | "bounce" {
  const { vx, vy, vz } = b;
  const speed = Math.hypot(vx, vy, vz);
  const resistance = air * drag * speed;
  const magnus = Math.min(spinLift, air * 0.3 * speed / Math.max(1, Math.hypot(b.spin, b.slice)));
  // Lift perpendicular to velocity, including the vertical component on a lob.
  const dx = -resistance * vx + magnus * b.slice * vz * receiver;
  const dy = -gravity - resistance * vy - magnus * b.spin * vz * receiver;
  const dz = -resistance * vz + magnus * (b.spin * vy - b.slice * vx) * receiver;
  const x = b.x, y = b.y, z = b.z;
  b.vx += dx * dt;
  b.vy += dy * dt;
  b.vz += dz * dt;
  b.x += (vx + b.vx) * 0.5 * dt;
  b.y += (vy + b.vy) * 0.5 * dt;
  b.z += (vz + b.vz) * 0.5 * dt;
  b.spin *= 1 - 0.045 * dt;
  b.slice *= 1 - 0.045 * dt;

  if (z * receiver < 0 && b.z * receiver >= 0) {
    const t = z / (z - b.z);
    const cross = x + (b.x - x) * t;
    const net = 0.914 + 0.156 * (cross / 6.4) ** 2;
    const clearance = y + (b.y - y) * t - net;
    if (Math.abs(cross) <= 6.4 + radius && clearance <= radius) {
      if (clearance <= 0) {
        b.z = 0;
        return "Net";
      }
      // A glancing tape clip can still drop over the net.
      b.tape = true;
      b.vz *= 0.72;
      b.vy *= 0.35;
    }
  }
  if (b.y > radius || b.vy >= 0) return "";
  const fraction = (y - radius) / (y - b.y);
  b.x = x + (b.x - x) * fraction;
  b.z = z + (b.z - z) * fraction;
  b.y = radius;
  if (b.z * receiver < 0) return "Short";
  if (Math.abs(b.x) > halfWidth + radius) return "Wide";
  if (b.z * receiver > (serving ? serviceLine : halfLength) + radius) return "Long";
  if (serving && b.tape) return "Let";
  bounce(b);
  return "bounce";
}

export function intercept(ball: Ball, receiver: Side, serving = false, speedFactor = 1) {
  const b = { ...ball };
  let bounceTime = 0;
  for (let i = 1; i <= 4 / step; i++) {
    const event = fly(b, step, receiver, serving && !bounceTime);
    const time = i * step;
    if (event === "bounce" && !bounceTime) bounceTime = time;
    else if (event) return null;
    // Take the ball on the rise, stepping forward for short balls and
    // retreating on deep drives. Never change the actual trajectory.
    const rise = (time - bounceTime) * speedFactor;
    if (bounceTime && rise >= 0.145 &&
        (b.z * receiver >= 11.6 || rise >= 0.32 || b.y > 1.3)) {
      return { time, x: b.x, depth: b.z * receiver, ball: b };
    }
  }
  return null;
}
