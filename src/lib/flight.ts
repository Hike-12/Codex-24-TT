import { clamp, halfLength, halfWidth, radius, type Call, type Game, type Side, type Stroke } from "./gameRef";

type Ball = Game["ball"];
export const step = 1 / 240;
const radians = Math.PI / 180;
// F/m = rho A C v² / (2m). Cross & Lindsey, Tennis Ball Trajectories.
// The spin ratio curve and hardcourt response are gameplay approximations.
const air = 1.21 * Math.PI * radius ** 2 / (2 * 0.057);
const drag = 0.507;

export function hitBall(b: Ball, side: Side, shot: Stroke, timing: number, serving: boolean) {
  const { power, hand, tilt, roll, across = 0, lift = 0 } = shot;
  const lane = b.x * side;
  const line = Math.abs(lane) < 0.4 ? hand : Math.sign(lane);
  const early = clamp((timing - 0.075) / 0.2, -1, 1);
  // Blend timing with the intended direction in metres on the far court.
  const direction = roll * 3.2 + across * 2.75;
  const timingWeight = 1 - 0.5 * clamp(Math.abs(direction) / 3.2, 0, 1);
  // Timing alone can steer up to a sideline. An over-angled stroke can
  // still go wide, even when the timing is perfect.
  const limit = Math.max(halfWidth - 0.2, Math.abs(direction));
  const target = serving ? direction * 0.9 :
    clamp(direction - line * early * 2.6 * timingWeight, -limit, limit);
  const lob = Math.max(0, -tilt);
  // Meet a low ball with a more open face. Inside the baseline the player
  // takes some pace off the same stroke.
  const approach = clamp(11.5 - side * b.z, -1.7, 6);
  const pace = serving ? 26 + 11 * power :
    (20.5 + 16.5 * power - 0.71 * approach) * (1 - 0.32 * lob);
  const pitch = serving ? 0.6 - 3.8 * power - 1.55 * tilt + 1.45 * lift :
    13.6 - 5 * power - 3.95 * tilt + 12 * lob * lob + 4.5 * lift + 3 * (1 - b.y);
  let flat = pace * Math.cos(pitch * radians);
  b.vy = pace * Math.sin(pitch * radians);
  // Angular velocities in rad/s. A rising brush adds topspin while a
  // sideways cut curves the flight toward the hitter's left or right.
  b.hot = power >= 0.8 && lob < 0.45;
  // Ramp up before the smash threshold so a harder swing keeps its pace
  // instead of losing it to the baseline carry limit.
  const extraSpin = Math.max(0, power - 0.5) * 165 * (1 - lob);
  b.spin = serving ? 110 + 52 * tilt + 45 * lift : 90 + power * 80 + 120 * tilt + 102 * lift + extraSpin;
  b.slice = side * (across * 95 + roll * 35);

  // Account for the ball's sideways curve when aiming at the landing spot.
  const receiver = side === 1 ? -1 : 1;
  const maxCarry = b.z * side + halfLength;
  let carry = forwardCarry(b, receiver, flat);
  for (let i = 0; i < 3 && carry.distance > maxCarry + 0.05; i++) {
    flat *= maxCarry / carry.distance;
    carry = forwardCarry(b, receiver, flat);
  }
  const lateral = clamp((target - lane - side * carry.drift) / Math.max(1, carry.distance), -0.75, 0.75);
  b.vx = side * flat * lateral;
  b.vz = -side * flat * Math.sqrt(1 - lateral * lateral);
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
  const restitution = clamp(0.84 + b.vy * 0.011, 0.67, 0.82);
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
export function fly(b: Ball, dt: number, receiver: Side): Call | "bounce" {
  const { vx, vy, vz } = b;
  const speed = Math.hypot(vx, vy, vz);
  const resistance = air * drag * speed;
  const magnus = air * Math.min(0.62 * radius, 0.3 * speed / Math.max(1, Math.hypot(b.spin, b.slice)));
  // Lift perpendicular to velocity, including the vertical component on a lob.
  const dx = -resistance * vx + magnus * b.slice * vz * receiver;
  const dy = -9.81 - resistance * vy - magnus * b.spin * vz * receiver;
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
    if (Math.abs(cross) <= 6.4 + radius && y + (b.y - y) * t <= net + radius) {
      b.z = 0;
      return "Net";
    }
  }
  if (b.y > radius || b.vy >= 0) return "";
  const fraction = (y - radius) / (y - b.y);
  b.x = x + (b.x - x) * fraction;
  b.z = z + (b.z - z) * fraction;
  b.y = radius;
  if (b.z * receiver < 0) return "Short";
  if (Math.abs(b.x) > halfWidth + radius) return "Wide";
  bounce(b);
  return "bounce";
}

export function intercept(ball: Ball, receiver: Side) {
  const b = { ...ball };
  let bounceTime = 0;
  for (let i = 1; i <= 4 / step; i++) {
    const event = fly(b, step, receiver);
    const time = i * step;
    if (event === "bounce" && !bounceTime) bounceTime = time;
    else if (event) return null;
    // Take the ball on the rise, stepping forward for short balls and
    // retreating on deep drives. Never change the actual trajectory.
    if (bounceTime && time - bounceTime >= 0.145 &&
        (b.z * receiver >= 11.6 || time - bounceTime >= 0.32 || b.y > 1.3)) {
      return { time, x: b.x, depth: b.z * receiver };
    }
  }
  return null;
}
