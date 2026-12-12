import { clamp, halfLength, type Call, type Game, type Player, type Side, type Sound, type Stroke } from "./gameRef";
import { botRunSpeed, botServe, planReturn } from "./aiBot";
import { fly, hitBall, intercept, step } from "./flight";

const serviceSide = (g: Game): Side => (g.localScore + g.awayScore) % 2 ? -1 : 1;
const opposite = (s: Side): Side => s === 1 ? -1 : 1;
const player = (g: Game, s: Side) => s === 1 ? g.playerPaddle : g.opponentPaddle;

export function impact(g: Game, sound: Sound, speed: number, x: number, z: number) {
  Object.assign(g.effect, { id: g.effect.id + 1, sound, speed, x, z });
  if (sound === "bounce") {
    g.ringIndex = (g.ringIndex + 1) % g.rings.length;
    Object.assign(g.rings[g.ringIndex]!, { x, z, age: 0 });
  }
}

function point(g: Game, winner: Side, call: Call = "") {
  g.call = call;
  const retry = call === "Let" || (!!call && g.rally === 1 && !g.landed && !g.secondServe);
  if (call !== "Let") g.secondServe = retry;
  g.winner = winner;
  if (!retry) {
    if (winner === 1) g.localScore++;
    else g.awayScore++;
    if ((g.localScore + g.awayScore) % 2) g.server = opposite(g.server);
  }
  const won = Math.max(g.localScore, g.awayScore) >= 7 && Math.abs(g.localScore - g.awayScore) >= 2;
  g.phase = won ? "over" : "point";
  g.delay = retry ? 0.55 : 0.8;
  g.pending = null;
  for (const p of [g.playerPaddle, g.opponentPaddle]) {
    p.target = 0;
    p.depth = 12;
  }
}

export function strike(g: Game, side: Side, shot: Stroke) {
  if (g.phase === "ready" && g.server === side) {
    launch(g, side, shot, 0);
  } else if (g.phase === "rally" && g.lastHit !== side && !g.pending) {
    if (g.eta <= 0.48) g.pending = { ...shot, timing: g.eta };
    else player(g, side).swing = 1;
  }
}

function launch(g: Game, side: Side, shot: Stroke, timing: number) {
  const serving = g.phase === "ready";
  const p = player(g, side), receiver = player(g, opposite(side));
  const b = g.ball;
  const bot = g.role === "solo" && side === -1;
  const demo = g.role === "demo";
  if (serving) {
    g.rally = 0;
    b.x = side * serviceSide(g) * 0.7;
    b.z = side * halfLength;
    b.y = 2.85;
  }
  if (!serving && (bot || demo)) {
    const aim = bot ? g.botAim : Math.sin(g.rally * 2.27 + 0.8) * 2.4;
    shot = { ...shot, roll: aim * side / 3.2, tilt: (shot.power - 0.45) * 0.55 };
    timing = 0.075;
  }
  hitBall(b, side, shot, timing, serving);
  g.shotKmh = Math.round(Math.hypot(b.vx, b.vy, b.vz) * 3.6);
  if (side === 1) g.myKmh = g.shotKmh;
  const incoming = intercept(b, opposite(side), serving);
  g.eta = incoming?.time ?? 5;
  g.call = "";
  g.landed = false;
  g.lastHit = side;
  g.phase = "rally";
  g.pending = null;
  g.rally++;
  // Keep the racket on the ball side after the automatic approach.
  p.hand = serving ? shot.hand : (b.x - p.x) * side < 0 ? -1 : 1;
  p.swing = 1;
  p.target = p.x * 0.28;
  p.depth = 12;
  if (incoming) {
    receiver.hand = incoming.x * side > 0 ? -1 : 1;
    receiver.target = incoming.x + side * receiver.hand * 0.79;
    receiver.depth = incoming.depth + 0.43;
    if (g.role === "solo" && side === 1) planReturn(g);
  }
  impact(g, "paddle", b.hot ? 2 : 1, b.x, b.z);
  if (!demo) g.onHit?.(side, b.hot ? 2 : 1);
}

function footwork(p: Player, side: Side, dt: number, wait: boolean, maxSpeed = 9) {
  p.swing = Math.max(0, p.swing - dt * 2.8);
  const dx = p.target - p.x;
  const speed = wait ? 0 : clamp(dx * 9, -maxSpeed, maxSpeed);
  p.vx += (speed - p.vx) * (1 - Math.exp(-20 * dt));
  p.x += p.vx * dt;
  if (!wait) p.z += (side * p.depth - p.z) * (1 - Math.exp(-7 * dt));
}

function rally(g: Game) {
  const side = opposite(g.lastHit), b = g.ball;
  const p = player(g, side);
  const automatic = g.role === "demo" || (g.role === "solo" && side === -1);
  // Test reach at the real contact frame. A fast return leaves less time
  // to start the stroke and can pass the racket during a late swing.
  if (g.landed && g.eta <= 0 && g.role !== "demo" && (g.pending || (automatic && !g.botMiss))) {
    const reach = Math.hypot(b.x - p.x, b.z - p.z + side * 0.43);
    const early = g.pending && g.pending.timing > (b.hot ? 0.41 : 0.48);
    if (early || reach > 1.56 || b.y > 2.35) {
      p.swing = 1;
      return point(g, g.lastHit, "Missed");
    }
  }
  if (g.landed && g.eta <= 0 && automatic && (g.role === "demo" || !g.botMiss)) {
    const power = g.role === "demo" ? (g.rally % 6 === 0 ? 0.9 : 0.25) : g.botPower;
    return launch(g, side, { hand: p.hand, power, tilt: 0, roll: 0 }, 0);
  }
  if (g.landed && g.eta <= 0 && g.pending) return launch(g, side, g.pending, g.pending.timing);
  if (g.eta < -0.17) return point(g, g.lastHit);
  // Preserve a little timing forgiveness around the contact frame.
  const dt = g.eta <= 0 ? step * 0.65 : step;
  g.eta -= step;
  const clipped = b.tape;
  const event = fly(b, dt, side, g.rally === 1 && !g.landed);
  if (!clipped && b.tape) impact(g, "net", 1, b.x, 0);
  if (!event) return;
  if (g.landed) return point(g, g.lastHit);
  if (event === "Net") impact(g, "net", 1, b.x, 0);
  else impact(g, "bounce", Math.abs(b.vy), b.x, b.z);
  if (event !== "bounce") return point(g, side, event);
  g.landed = true;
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
    const solo = g.role === "solo";
    footwork(g.opponentPaddle, -1, step, solo && g.botDelay > 0, solo ? botRunSpeed(g.difficulty) : 9);
    if (g.phase === "ready") {
      g.ball.x = g.server * serviceSide(g) * 0.7;
      g.ball.y = 1.25 + Math.sin(g.time * 3) * 0.06;
      g.ball.z = g.server * halfLength;
      if (g.role === "demo") {
        strike(g, g.server, { hand: 1, power: 0.45, roll: 0, tilt: 0 });
      } else if (solo && g.server === -1 && (g.delay -= step) <= 0) {
        strike(g, g.server, botServe(g));
      }
    } else if (g.phase === "rally") rally(g);
    else if (g.phase === "point" && (g.delay -= step) <= 0) {
      g.phase = "ready";
      g.call = "";
      g.delay = 0.68;
    }
  }
}
