import { clamp, halfLength, halfWidth, radius, type Game, type Player, type Side, type Sound, type Stroke } from "./gameRef";
import { planReturn } from "./aiBot";

const step = 1 / 240;
const opposite = (s: Side): Side => s === 1 ? -1 : 1;
const player = (g: Game, s: Side) => s === 1 ? g.playerPaddle : g.opponentPaddle;

export function impact(g: Game, sound: Sound, speed: number, x: number, z: number) {
  Object.assign(g.effect, { id: g.effect.id + 1, sound, speed, x, z });
  if (sound === "bounce") {
    g.ringIndex = (g.ringIndex + 1) % g.rings.length;
    Object.assign(g.rings[g.ringIndex]!, { x, z, age: 0 });
  }
}

function point(g: Game, winner: Side) {
  g.winner = winner;
  if (winner === 1) g.localScore++;
  else g.awayScore++;
  g.phase = Math.max(g.localScore, g.awayScore) >= 7 ? "over" : "point";
  if ((g.localScore + g.awayScore) % 2) g.server = opposite(g.server);
  g.delay = 1.15;
  g.pending = null;
  for (const p of [g.playerPaddle, g.opponentPaddle]) {
    p.target = 0;
    p.depth = 12;
  }
}

export function strike(g: Game, side: Side, shot: Stroke) {
  if (g.phase === "ready" && g.server === side) {
    launch(g, side, shot, 0);
  } else if (g.phase === "rally" && g.lastHit !== side && !g.pending && g.eta <= 0.36) {
    g.pending = { ...shot, timing: g.eta };
  }
}

function launch(g: Game, side: Side, shot: Stroke, timing: number) {
  const serving = g.phase === "ready";
  const p = player(g, side), receiver = player(g, opposite(side));
  const b = g.ball;
  const bot = g.role === "solo" && side === -1;
  const demo = g.role === "demo";
  const { power, tilt, hand, roll } = shot;
  if (serving) {
    g.rally = 0;
    b.x = side * 0.7;
    b.z = side * halfLength;
    b.y = 2.15;
  }
  // Aim in the hitter's own court coordinates. Early cuts across the court,
  // late follows the nearest sideline. A neutral stroke holds its lane.
  const lane = b.x * side;
  const line = (Math.abs(lane) < 0.4 ? hand : Math.sign(lane)) * 3.55;
  const bias = clamp((timing - 0.035) / 0.17, -1, 1);
  const aim = lane + ((bias > 0 ? -line : line) - lane) * Math.abs(bias) + roll * 1.65;
  let targetX = side * clamp(aim, -3.73, 3.73);
  if (bot) targetX = g.botAim;
  if (demo) targetX = Math.sin(g.rally * 2.27 + 0.8) * 2.4;
  if (serving) targetX = -side * clamp(Math.abs(targetX), 0.9, 3.2);

  const lob = Math.max(0, -tilt);
  const duration = 1.13 - power * 0.19 + lob * 0.06;
  const depth = serving ? 10.5 : 11.75 - lob * 1.2 - power * 0.45;
  const bounceZ = serving ? 5.95 : depth - 3.8 - lob - Math.max(0, tilt) * 0.85;
  const distance = b.z * side + depth;
  const travel = b.z * side + bounceZ;
  // Solve for a first bounce in bounds and a predictable strike time after
  // the hardcourt has taken some pace off the ball.
  g.rebound = 0.84 + 0.08 * tilt;
  const speed = (travel + (depth - bounceZ) / g.rebound) / duration;
  const flight = travel / speed;
  const netTime = Math.abs(b.z) / speed;
  const clearance = 1.22 - b.y * (1 - netTime / flight);
  // A lob has a higher arc and a shorter landing depth. Topspin dips
  // earlier and kicks forward off the court.
  g.gravity = Math.max(15.8 + 10 * lob + 1.7 * tilt, 2 * clearance / (netTime * (flight - netTime)));
  b.vy = (radius - b.y) / flight + g.gravity * flight / 2;
  b.vz = -side * speed;
  b.vx = (targetX - b.x) * speed / distance;
  b.hot = power >= 0.8 && lob < 0.45;
  g.eta = duration;
  g.landed = false;
  g.lastHit = side;
  g.phase = "rally";
  g.pending = null;
  g.rally++;
  p.hand = hand;
  p.swing = 1;
  p.target = p.x * 0.28;
  p.depth = 12;
  receiver.hand = targetX * side > 0 ? -1 : 1;
  receiver.target = targetX + side * receiver.hand * 0.78;
  receiver.depth = depth + 0.33;
  if (g.role === "solo" && side === 1) planReturn(g);
  impact(g, "paddle", b.hot ? 2 : 1, b.x, b.z);
  if (!demo) g.onHit?.(side, b.hot ? 2 : 1);
}

function footwork(p: Player, side: Side, dt: number, wait: boolean) {
  p.swing = Math.max(0, p.swing - dt * 2.8);
  const dx = p.target - p.x;
  const speed = wait ? 0 : clamp(dx * 9, -9, 9);
  p.vx += (speed - p.vx) * (1 - Math.exp(-20 * dt));
  p.x += p.vx * dt;
  if (!wait) p.z += (side * p.depth - p.z) * (1 - Math.exp(-7 * dt));
}

function rally(g: Game) {
  const side = opposite(g.lastHit), b = g.ball;
  const p = player(g, side);
  const automatic = g.role === "demo" || (g.role === "solo" && side === -1);
  if (g.eta <= 0 && automatic && (g.role === "demo" || !g.botMiss)) {
    const power = g.role === "demo" ? (g.rally % 6 === 0 ? 0.9 : 0.25) : g.botPower;
    return launch(g, side, { hand: p.hand, power, tilt: 0, roll: 0 }, 0);
  }
  if (g.eta <= 0 && g.pending) return launch(g, side, g.pending, g.pending.timing);
  if (g.eta < -0.17) return point(g, g.lastHit);
  // A short slow-motion follow-through accepts late swings without letting
  // the ball travel several metres behind the player.
  const dt = g.eta <= 0 ? step * 0.16 : step;
  g.eta -= step;
  const z = b.z;
  b.x += b.vx * dt;
  b.z += b.vz * dt;
  b.y += b.vy * dt - g.gravity * dt * dt / 2;
  b.vy -= g.gravity * dt;
  if (z * b.z <= 0 && b.y < 0.914 + radius) {
    impact(g, "net", 1, b.x, 0);
    return point(g, side);
  }
  if (b.y <= radius && b.vy < 0) {
    if (g.landed) return point(g, g.lastHit);
    if (Math.abs(b.x) > halfWidth || Math.abs(b.z) > halfLength || b.z * side < 0) return point(g, side);
    g.landed = true;
    b.y = 2 * radius - b.y;
    b.vy *= -0.74;
    b.vz *= g.rebound;
    b.vx *= g.rebound;
    impact(g, "bounce", b.vy, b.x, b.z);
  }
}

export function advance(g: Game, delta: number) {
  if (g.phase === "paused") return;
  g.accumulator += clamp(delta, 0, 0.1);
  while (g.accumulator >= step) {
    g.accumulator -= step;
    g.time += step;
    for (const ring of g.rings) ring.age += step;
    if (g.role === "guest") continue;
    g.botDelay -= step;
    footwork(g.playerPaddle, 1, step, false);
    footwork(g.opponentPaddle, -1, step, g.role === "solo" && g.botDelay > 0);
    if (g.phase === "ready") {
      g.ball.x = g.server * 0.7;
      g.ball.y = 1.25 + Math.sin(g.time * 3) * 0.06;
      g.ball.z = g.server * halfLength;
      if (g.role === "demo" || (g.role === "solo" && g.server === -1 && (g.delay -= step) <= 0)) {
        strike(g, g.server, { hand: 1, power: 0.45, roll: 0, tilt: 0 });
      }
    } else if (g.phase === "rally") rally(g);
    else if (g.phase === "point" && (g.delay -= step) <= 0) {
      g.phase = "ready";
      g.delay = 1.2;
    }
  }
}
