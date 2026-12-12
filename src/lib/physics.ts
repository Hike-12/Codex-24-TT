import { moveBot, planReturn } from "./aiBot";
import {
  clamp, gripAngle, halfLength, halfWidth, paddleScale, paddleZ, racketPitch, radius, tableSurface,
  type Game, type Paddle, type Side, type Sound,
} from "./gameRef";

const step = 1 / 240;
const gravity = 9.81;
const opposite = (side: Side): Side => side === 1 ? -1 : 1;

export function impact(g: Game, sound: Sound, speed: number, x: number, z: number) {
  const effect = g.effect;
  effect.id++;
  effect.sound = sound;
  effect.speed = speed;
  effect.x = x;
  effect.z = z;
  if (sound === "paddle" && (g.role === "solo" || g.role === "host")) g.onHit?.(g.lastHit, speed);
  if (sound === "bounce") {
    const ring = g.rings[g.ringIndex]!;
    ring.x = x;
    ring.z = z;
    ring.age = 0;
    g.ringIndex = (g.ringIndex + 1) % g.rings.length;
  }
}

export function awardPoint(g: Game, side: Side) {
  if (side === 1) g.localScore++;
  else g.awayScore++;
  g.winner = side;
  const total = g.localScore + g.awayScore;
  const deuce = g.localScore >= 10 && g.awayScore >= 10;
  g.server = (deuce ? total : Math.floor(total / 2)) % 2 === 0 ? 1 : -1;
  const won = Math.max(g.localScore, g.awayScore) >= 11 && Math.abs(g.localScore - g.awayScore) >= 2;
  g.phase = won ? "over" : "point";
  g.delay = 1.15;
  g.ball.hot = false;
}

export function serve(g: Game) {
  if (g.phase !== "ready" || g.role === "guest") return;
  const side = g.server;
  const paddle = side === 1 ? g.playerPaddle : g.opponentPaddle;
  const x = clamp(paddle.x, -0.55, 0.55);
  const aim = side < 0 && g.role === "solo" ? (Math.random() - 0.5) * 0.68 : -x * 0.62;
  Object.assign(g.ball, {
    x, y: 0.3, z: side * 1.29, vx: (aim - x) / 0.64, vy: -1.55,
    vz: -side * 3.55, spin: 0, curve: 0, hot: false,
  });
  g.phase = "rally";
  g.lastHit = side;
  g.serveBounce = true;
  g.netCord = false;
  g.landed = false;
  g.rally = 0;
  setSwing(paddle, side, 1);
  paddle.smash = 0;
  impact(g, "paddle", 3.55, x, g.ball.z);
  if (side === 1 && g.role === "solo") planReturn(g);
}

// Project the blade and grip onto world Y using the same XYZ rotation as the
// mesh. Use the larger blade on both ends so host and guest agree on contact.
export function racketFloor(p: Paddle, side: Side) {
  const pitch = racketPitch(p, side);
  const a = Math.cos(pitch), b = Math.sin(pitch) * Math.sin(p.yaw);
  const c = Math.cos(p.roll), s = Math.sin(p.roll);
  const x = b * c - a * s, y = a * c + b * s, z = -Math.sin(pitch) * Math.cos(p.yaw);
  const blade = 0.12 * Math.hypot(x, y) + 0.026 * Math.abs(z);
  const grip = 0.028 * Math.abs(x) + Math.max(0.282 * y, 0.099 * y) + Math.max(0.013 * z, -0.039 * z);
  return tableSurface + 0.004 + paddleScale * Math.max(blade, grip);
}

// A hit or network snapshot can change the angle after the last fixed step.
export function setSwing(p: Paddle, side: Side, swing: number) {
  p.swing = swing;
  if (!p.phone) p.y = Math.max(p.y, racketFloor(p, side));
}

function movePaddle(p: Paddle, side: Side, dt: number, speed: number) {
  const center = p.phone ? 0.225 : 0.18;
  // Settle hand tremor gently, but catch up within a few frames on a stroke.
  const change = Math.max(Math.abs(p.target - p.x), Math.abs(center + p.height - p.y),
    Math.abs(paddleZ + p.depth - side * p.z));
  const follow = p.phone ? 1 - Math.exp(-(38 + Math.min(65, change * 950)) * dt) : 38 * dt;
  if (p.phone) {
    p.vx = (p.target - p.x) * follow / dt;
  } else {
    const dx = clamp((p.target - p.x) * 24, -speed, speed);
    p.vx += (dx - p.vx) * (1 - Math.exp(-42 * dt));
  }
  p.x = clamp(p.x + p.vx * dt, -0.83, 0.83);
  p.swing = Math.max(0, p.swing - dt * 5);
  p.smash = Math.max(0, p.smash - dt);
  if (p.phone) {
    const pitch = p.tilt * 0.46 - 0.15 + p.swingSpeed * 0.08;
    p.pitch += (side * pitch - p.pitch) * follow;
    p.yaw += (p.turn - side * 0.22 - p.yaw) * follow;
    p.roll += (side * (p.lean - gripAngle) - p.roll) * follow;
  } else {
    p.pitch += (side * (p.tilt * 0.45 - 0.15) - p.pitch) * dt * 20;
    p.yaw = side * (-0.22 - p.vx * 0.06);
    p.roll = -side * gripAngle + p.vx * 0.048;
  }
  const lift = p.phone ? p.height : 0.065 * p.swing + (p.smash > 0 ? 0.045 : 0);
  const reach = p.phone ? p.depth : -p.swing * 0.115;
  p.y = Math.max(racketFloor(p, side), p.y + (center + lift - p.y) * follow);
  p.z += (side * (paddleZ + reach) - p.z) * follow;
}

function returnShot(g: Game, side: Side, paddle: Paddle) {
  const b = g.ball;
  const smash = paddle.smash > 0;
  const offset = (b.x - paddle.x) / 0.22;
  const aim = g.role === "demo" ? Math.sin(g.rally * 2.25 + 0.75) * 0.41
    : side < 0 && g.role === "solo" ? g.botAim
    : clamp(offset * 0.49 + clamp(paddle.vx, -6, 6) * 0.1 - paddle.x * 0.32, -0.59, 0.59);
  const baseSpeed = smash ? 5.5 : 3.15 + Math.min(g.rally * 0.075, 0.67);
  const speed = baseSpeed + Math.abs(paddle.swingSpeed) * 0.32;
  const flight = (Math.abs(b.z) + (smash ? 1.02 : 0.84)) / speed;
  b.spin = paddle.tilt * 2.25 + (smash ? 1.6 : 0);
  b.curve = clamp(paddle.vx * 0.52, -1.7, 1.7);
  b.vx = (aim - b.x) / flight - b.curve * flight / 2;
  b.vz = -side * speed;
  b.vy = (radius - b.y) / flight + (gravity + b.spin) * flight / 2;
  b.hot = smash;
  setSwing(paddle, side, 1);
  paddle.smash = 0;
  g.lastHit = side;
  g.landed = false;
  g.rally++;
  impact(g, "paddle", speed, b.x, b.z);
  if (side === 1 && g.role === "solo") planReturn(g);
}

function bounce(g: Game) {
  const b = g.ball;
  const side = b.z > 0 ? 1 : -1;
  if (g.landed) return awardPoint(g, g.lastHit);
  if (g.serveBounce !== (side === g.lastHit)) return awardPoint(g, opposite(g.lastHit));
  if (g.netCord) {
    g.phase = "ready";
    g.delay = 1;
    return;
  }
  g.landed = !g.serveBounce;
  g.serveBounce = false;
  b.y = 2 * radius - b.y;
  impact(g, "bounce", Math.abs(b.vy), b.x, b.z);
  b.vy = -b.vy * 0.86;
  b.vz *= 0.97 + b.spin * 0.022;
  b.spin *= 0.62;
}

function simulateBall(g: Game, dt: number, previousZ: number, previousY: number) {
  const b = g.ball;
  const x = b.x, y = b.y, z = b.z;
  const drag = 1 - dt * 0.085;
  b.vx = b.vx * drag + b.curve * dt;
  b.vy = b.vy * drag - (gravity + b.spin) * dt;
  b.vz *= drag;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  b.z += b.vz * dt;

  if (z * b.z <= 0 && z !== b.z && Math.abs(b.x) <= halfWidth + 0.09 && b.y < 0.1525 + radius) {
    impact(g, "net", Math.abs(b.vz), b.x, 0);
    if (b.y < 0.1525) return awardPoint(g, opposite(g.lastHit));
    b.vz *= 0.72;
    b.vy = Math.max(0.45, b.vy);
    g.netCord = g.rally === 0;
  }

  if (b.y <= radius && b.vy < 0 && Math.abs(b.z) <= halfLength && Math.abs(b.x) <= halfWidth) {
    bounce(g);
    if (g.phase !== "rally") return;
  }

  // Sweep both the ball and the paddle so a forward stroke cannot skip contact.
  const side = opposite(g.lastHit);
  const p = side > 0 ? g.playerPaddle : g.opponentPaddle;
  const before = (previousZ - z) * side;
  const after = (p.z - b.z) * side;
  if (g.landed && before > 0 && after <= 0) {
    const t = before / (before - after);
    const hitX = x + (b.x - x) * t;
    const hitY = y + (b.y - y) * t;
    const paddleX = p.x - p.vx * dt * (1 - t);
    const paddleY = previousY + (p.y - previousY) * t;
    const phone = side === 1 ? g.racket : p.phone;
    const swung = !phone || p.smash > 0 || p.swingSpeed > 0.18 || p.swingSpeed < -0.55;
    if (swung && Math.abs(hitX - paddleX) <= 0.215 && Math.abs(hitY - paddleY) <= 0.255) {
      b.x = hitX;
      b.y = hitY;
      b.z = z + (b.z - z) * t;
      return returnShot(g, side, p);
    }
  }
  if (Math.abs(b.z) > halfLength + 0.19 || b.y < -0.1 || Math.abs(b.x) > 1.1) {
    awardPoint(g, g.landed ? g.lastHit : side);
  }
}

export function advance(g: Game, delta: number) {
  if (g.phase === "paused") return;
  g.accumulator += Math.min(delta, 0.05);
  while (g.accumulator >= step) {
    g.accumulator -= step;
    g.time += step;
    for (const ring of g.rings) ring.age += step;
    if (g.role === "demo") {
      if (g.phase !== "rally") {
        g.phase = "ready";
        g.localScore = g.awayScore = 0;
        serve(g);
      }
      const b = g.ball;
      const incoming = b.vz > 0 ? g.playerPaddle : g.opponentPaddle;
      const timeToHit = (Math.sign(b.vz) * paddleZ - b.z) / b.vz;
      incoming.target = clamp(b.x + b.vx * timeToHit, -0.72, 0.72);
      if (g.rally > 0 && g.rally % 7 === 0 && timeToHit < 0.14) incoming.smash = 0.2;
    }
    const receiver = g.lastHit === 1 ? g.opponentPaddle : g.playerPaddle;
    const previousZ = receiver.z, previousY = receiver.y;
    movePaddle(g.playerPaddle, 1, step, 6);
    const bot = g.role === "solo";
    const speed = bot && g.phase === "rally" ? moveBot(g, step) : 6;
    movePaddle(g.opponentPaddle, -1, step, speed);
    if (g.phase === "ready") {
      const b = g.ball;
      b.x = g.server * (-0.15 + Math.sin(g.time * 1.3) * 0.018);
      b.z = g.server * 0.82;
      b.y = 0.225 + Math.sin(g.time * 2.6) * 0.018;
      if (bot && g.server < 0 && (g.delay -= step) <= 0) serve(g);
    } else if (g.phase === "rally" && g.role !== "guest") {
      simulateBall(g, step, previousZ, previousY);
    } else if (g.phase === "point" && g.role !== "guest" && (g.delay -= step) <= 0) {
      g.phase = "ready";
      g.delay = 1.15;
    }
  }
}
