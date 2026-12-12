import { clamp, fullStamina, halfLength, smashCost, type Call, type Game, type Player, type ShotInput, type Side, type Sound, type Stroke } from "./gameRef";
import { botLevels, botRunSpeed, botServe, planReturn } from "./aiBot";
import { boostDrive, fly, hitBall, intercept, shotShape, step } from "./flight";

const serviceSide = (g: Game): Side => (g.localScore + g.awayScore) % 2 ? -1 : 1;
const opposite = (s: Side): Side => s === 1 ? -1 : 1;
const player = (g: Game, s: Side) => s === 1 ? g.playerPaddle : g.opponentPaddle;
// The swing animation decays at 2.8 per second. Allow 300 ms for recovery.
const recovering = (p: Player) => p.swing > 0.16;

// Timing is in seconds on either side of predicted contact. Recovery is
// the fraction of lateral displacement retained after hitting on the run.
export const tempo = {
  rookie: { speed: 1, early: 0.56, late: 0.17, sprint: 9, recovery: 0.28 },
  club: { speed: 1.08, early: 0.48, late: 0.14, sprint: 9, recovery: 0.28 },
  pro: { speed: 1.22, early: 0.395, late: 0.125, sprint: 7.2, recovery: 0.5 },
  elite: { speed: 1.33, early: 0.34, late: 0.115, sprint: 7.2, recovery: 0.5 },
  online: { speed: 1.27, early: 0.38, late: 0.125, sprint: 7.2, recovery: 0.5 },
};

// A player anticipating green can commit a little early. On the other end,
// allow for peak capture and transit after the last actual racket contact.
const swingBuffer = 0.1;
const contactGrace = 0.07;

function matchTempo(g: Game) {
  if (g.role === "host" || g.role === "guest") return tempo.online;
  return tempo[g.difficulty];
}

export function startCountdown(g: Game) {
  g.startIn = 3;
  if (g.phase === "paused") g.resume = "countdown";
  else g.phase = "countdown";
}

function earlyWindow(g: Game) {
  return matchTempo(g).early * (g.ball.hot ? 0.96 : 1);
}

function lateWindow(g: Game) {
  return Math.min(matchTempo(g).late, g.reachLimit + contactGrace);
}

function opensIn(g: Game) {
  const recovery = (player(g, opposite(g.lastHit)).swing - 0.16) / 2.8;
  return Math.max(g.eta - earlyWindow(g), recovery);
}

export function canSwing(g: Game, lead = 0) {
  return g.phase === "rally" && !g.pending && g.reachLimit >= 0 &&
    opensIn(g) <= lead && g.eta >= -lateWindow(g);
}

// Listening can start just ahead of contact eligibility to cover transport
// and peak capture. The simulation still judges the finished swing normally.
export function motionWindow(g: Game, lead = 0) {
  if (g.role === "demo") return !!g.onPractice;
  if (g.phase === "ready") return g.server === 1;
  return g.lastHit === -1 && canSwing(g, swingBuffer + lead);
}

// The helper and contact adjudication share all timing rules, including
// recovery, the shorter smash window and the guest's corrected ETA.
export function swingGuide(g: Game, inputDelay = 0) {
  if (g.phase !== "rally" || g.lastHit !== -1 || g.pending || !Number.isFinite(g.eta)) return null;
  if (g.reachLimit < 0) return null;
  const late = lateWindow(g);
  // A tap can be sent immediately. A motion swing needs time to capture
  // its peak. Show only the interval that is safe for both methods.
  const remaining = g.eta + late - inputDelay;
  const until = opensIn(g);
  if (remaining <= 0 || remaining <= until) return null;
  const open = until <= 0;
  const window = earlyWindow(g) + late - inputDelay;
  return {
    open,
    seconds: open ? remaining : until,
    // A 240 Hz tick can land exactly on a half millisecond. Keep the
    // displayed window stable through floating-point ETA subtraction.
    windowMs: Math.round((open ? window : remaining - until) * 1000 + 1e-7),
  };
}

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
  g.phase = won && g.role !== "demo" ? "over" : "point";
  g.delay = retry ? 0.55 : 0.8;
  g.pending = null;
  for (const p of [g.playerPaddle, g.opponentPaddle]) {
    p.target = 0;
    p.depth = 12;
  }
}

export function strike(g: Game, side: Side, shot: ShotInput) {
  if (shot === "tap") {
    if (g.phase === "ready" && g.server === side) launch(g, side, { hand: 1, power: 0.5, roll: 0, tilt: 0 }, 0);
    return;
  }
  if ("boost" in shot) {
    const pending = g.pending;
    if (g.phase === "rally" && g.lastHit !== side && pending && pending !== "miss" &&
        player(g, side).stamina >= smashCost) {
      g.pending = { ...boostDrive(pending, shot.boost), timing: pending.timing };
    }
    return;
  }
  if (g.phase === "ready" && g.server === side) {
    launch(g, side, shot, 0);
  } else if (g.phase === "rally" && g.lastHit !== side && !g.pending) {
    const p = player(g, side);
    if (canSwing(g, swingBuffer) && !recovering(p)) {
      g.pending = { ...shot, timing: g.eta };
    } else if (!recovering(p)) {
      p.swing = 1;
      // Once the ball is on its final approach there is no second attempt.
      if (g.eta <= 0.48) g.pending = "miss";
    }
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
    const aim = bot ? g.botAim : Math.sin(g.rally * 2.27 + 0.8) * botLevels[g.difficulty].reach;
    shot = { ...shot, roll: aim * side / 3.2, tilt: (shot.power - 0.45) * 0.55 };
    timing = 0.075;
  }
  const { speed, recovery, late, sprint } = matchTempo(g);
  // Resolve fatigue only at actual contact, for both humans and bots.
  // A tired player still makes a controlled return along the chosen path.
  if (!serving && p.stamina < smashCost && shotShape(shot).name === "Smash") {
    shot = { ...shot, power: 0.68 };
  }
  g.shotName = hitBall(b, side, shot, timing, serving, speed, bot && !serving ? g.botPitch : 0);
  if (!serving) {
    p.stamina = g.shotName === "Smash" ? p.stamina - smashCost : Math.min(fullStamina, p.stamina + 1);
  }
  g.shotKmh = Math.round(Math.hypot(b.vx, b.vy, b.vz) * 3.6);
  if (side === 1) {
    g.myKmh = g.shotKmh;
    g.myShot = g.shotName;
  }
  const incoming = intercept(b, opposite(side), serving, speed);
  // A fault or let has no upcoming racket contact.
  g.eta = incoming?.time ?? Infinity;
  g.reachLimit = Infinity;
  g.lastReach.eta = Infinity;
  g.call = "";
  g.landed = false;
  g.lastHit = side;
  g.phase = "rally";
  g.pending = null;
  g.rally++;
  // Keep the racket on the ball side after the automatic approach.
  p.hand = serving ? shot.hand : (b.x - p.x) * side < 0 ? -1 : 1;
  p.contactY = b.y;
  p.swing = 1;
  p.target = p.x * recovery;
  p.depth = 12;
  if (incoming) {
    receiver.hand = incoming.x * side > 0 ? -1 : 1;
    receiver.target = incoming.x + side * receiver.hand * 0.79;
    receiver.depth = incoming.depth + 0.43;
    if (g.role === "solo" && side === 1) planReturn(g);
    else if (!demo) g.reachLimit = returnDeadline(incoming, receiver, opposite(side), late, sprint);
  }
  impact(g, "paddle", b.hot ? 2 : 1, b.x, b.z);
  if (!demo) g.onHit?.(side, b.hot ? 2 : 1);
}

function footwork(p: Player, side: Side, dt: number, wait: boolean, maxSpeed: number) {
  p.swing = Math.max(0, p.swing - dt * 2.8);
  // Split the available sprint speed between lateral movement and depth.
  const vx = (p.target - p.x) * 9;
  const vz = (side * p.depth - p.z) * 7;
  const scale = wait ? 0 : maxSpeed / Math.max(maxSpeed, Math.hypot(vx, vz));
  p.vx += (vx * scale - p.vx) * (1 - Math.exp(-20 * dt));
  p.x += p.vx * dt;
  p.z += vz * scale * dt;
}

function inReach(b: Game["ball"], p: Player, side: Side) {
  return b.y <= 2.35 && Math.hypot(b.x - p.x, b.z - p.z + side * 0.43) <= 1.56;
}

// The nominal late allowance can outlast the racket's physical reach.
// Predict the runner once per return, then follow the incoming ball for
// just the extra frames where a late swing could still make contact.
function returnDeadline(incoming: NonNullable<ReturnType<typeof intercept>>, receiver: Player, side: Side, late: number, sprint: number) {
  const runner = { ...receiver };
  const ticks = Math.round(incoming.time / step);
  for (let i = 0; i < ticks; i++) footwork(runner, side, step, false, sprint);
  const b = incoming.ball;
  for (let i = 0; i * step <= late; i++) {
    footwork(runner, side, step, false, sprint);
    if (!inReach(b, runner, side)) return i ? (i - 1) * step : -1;
    if (fly(b, step, side)) return i * step;
  }
  return late;
}

function rally(g: Game) {
  const side = opposite(g.lastHit), b = g.ball;
  const p = player(g, side);
  const automatic = g.role === "demo" || (g.role === "solo" && side === -1);
  if (g.landed && g.eta <= 0) {
    if (g.pending === "miss") return point(g, g.lastHit, "Missed");
    const botReturns = automatic && (g.role === "demo" || !g.botMiss);
    const reachable = inReach(b, p, side);
    if (!automatic && reachable && !g.pending) {
      // Remember only positions the racket really reached on this bounce.
      // The live ball keeps moving while the input is in transit.
      const last = g.lastReach;
      last.x = b.x;
      last.y = b.y;
      last.z = b.z;
      last.eta = g.eta;
    }
    if (g.role !== "demo" && (g.pending || botReturns) && !reachable) {
      const last = g.lastReach;
      if (automatic || last.eta - g.eta > contactGrace) {
        p.swing = 1;
        return point(g, g.lastHit, "Missed");
      }
      b.x = last.x;
      b.y = last.y;
      b.z = last.z;
    }
    if (botReturns) {
      const power = g.role === "demo"
        ? botLevels[g.difficulty].power + (g.rally % 4 === 0 ? 0.06 : -0.05)
        : g.botPower;
      return launch(g, side, { hand: p.hand, power, tilt: 0, roll: 0 }, 0);
    }
    if (g.pending) return launch(g, side, g.pending, g.pending.timing);
  }
  if (g.eta < -matchTempo(g).late) return point(g, g.lastHit);
  g.eta -= step;
  if (Math.abs(g.eta) < 1e-8) g.eta = 0;
  const clipped = b.tape;
  const event = fly(b, step, side, g.rally === 1 && !g.landed);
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
    const { sprint } = matchTempo(g);
    footwork(g.playerPaddle, 1, step, false, sprint);
    const solo = g.role === "solo";
    footwork(g.opponentPaddle, -1, step, solo && g.botDelay > 0, solo ? botRunSpeed(g.difficulty) : sprint);
    if (g.phase === "countdown") {
      g.startIn = Math.max(0, g.startIn - step);
      if (g.startIn < 1e-6) {
        g.startIn = 0;
        g.phase = "ready";
      }
    } else if (g.phase === "ready") {
      g.ball.x = g.server * serviceSide(g) * 0.7;
      g.ball.y = 1.25 + Math.sin(g.time * 3) * 0.06;
      g.ball.z = g.server * halfLength;
      if (g.role === "demo") {
        strike(g, g.server, { hand: 1, power: botLevels[g.difficulty].power, roll: 0, tilt: 0 });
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
