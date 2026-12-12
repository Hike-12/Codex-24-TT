import { clamp, halfLength, halfWidth, type Difficulty, type Game, type Stroke } from "./gameRef";

export const botLevels = {
  rookie: { delay: 0.28, miss: 0.13, mishit: 0.23, power: 0.36, reach: 1.8, speed: 7.5 },
  club: { delay: 0.16, miss: 0.06, mishit: 0.15, power: 0.56, reach: 2.9, speed: 9 },
  pro: { delay: 0.07, miss: 0.02, mishit: 0.075, power: 0.76, reach: 3.6, speed: 10.5 },
  elite: { delay: 0.045, miss: 0.008, mishit: 0.04, power: 0.86, reach: 3.75, speed: 11.5 },
};

export function botRunSpeed(difficulty: Difficulty): number {
  return botLevels[difficulty].speed;
}

// Risky angles scatter to both sides of the line. Only the simulated
// landing decides whether a ball is in, including balls touching the line.
function nearLine() {
  return halfWidth - 0.45 + Math.random() * 1.35;
}

export function botServe(g: Game): Stroke {
  const level = botLevels[g.difficulty];
  const crosscourt = (g.localScore + g.awayScore) % 2 ? 1 : -1;
  const power = g.difficulty === "elite" ? 0.8 + Math.random() * 0.18
    : level.power + Math.random() * 0.32 - 0.08;
  const roll = crosscourt * (0.2 + 0.8 * Math.random()) * level.reach / halfWidth;
  const shot: Stroke = {
    hand: 1, tilt: 0,
    power: g.secondServe ? Math.max(0.22, power * 0.65) : power,
    roll: g.secondServe ? roll * 0.55 : roll,
  };
  // Take pace and risk off the second serve.
  if (Math.random() < level.mishit * (g.secondServe ? 0.18 : 1.25)) {
    if (Math.random() < 0.5) shot.roll = crosscourt * nearLine() / (3.2 * 0.9);
    else shot.tilt = -0.35 - Math.random() * 0.65;
  }
  return shot;
}

export function planReturn(g: Game) {
  const level = botLevels[g.difficulty];
  const elite = g.difficulty === "elite";
  const run = Math.abs(g.opponentPaddle.target - g.opponentPaddle.x);
  const pressure = ((g.ball.hot ? 0.13 : 0) + Math.max(0, run - 3) * 0.055) * (elite ? 0.45 : 1);
  g.botMiss = Math.random() < level.miss + pressure * 0.5;
  g.botDelay = level.delay;
  // Attack short balls when set, block back shots that demand a full sprint.
  const stretch = clamp(run / (level.speed * Math.max(0.1, g.eta - level.delay)), 0, 1);
  const attack = clamp((halfLength - g.opponentPaddle.depth) / 4, 0, 1) * (1 - stretch);
  // Draw a deep opponent forward with an occasional softer, angled reply.
  const deep = g.playerPaddle.z > halfLength + 0.75;
  const changeUp = stretch < 0.6 && attack < 0.4 && Math.random() < (elite && deep ? 0.35 : 0.1);
  const power = changeUp ? 0.25 + Math.random() * 0.15 : level.power + (Math.random() - 0.5) * 0.4;
  g.botPower = clamp(power + 0.24 * attack - 0.26 * stretch - pressure, 0.22, 0.94);

  const { x } = g.playerPaddle;
  const open = x > 0 ? -1 : 1;
  if (elite) {
    // Occasionally hit behind a player recovering from the sideline.
    let side = open;
    if (Math.abs(x) < 0.6) side = Math.random() < 0.5 ? -1 : 1;
    else if (Math.abs(x) > 1.5 && Math.random() < 0.22) side = -open;
    g.botAim = side * (level.reach - Math.random() * 0.75 - stretch * 0.6);
  } else {
    g.botAim = g.difficulty === "pro" ? open * (2 + Math.random() * 1.6)
      : (Math.random() * 2 - 1) * level.reach;
  }

  // A rushed return can leak sideways, float long off an open face, or
  // dive into the net. Sample once per stroke so frame rate has no effect.
  g.botPitch = (Math.random() - 0.5) * 0.5;
  if (Math.random() < level.mishit + pressure * 0.55 + stretch * 0.08) {
    if (Math.random() < 0.5) g.botAim = Math.sign(g.botAim || open) * nearLine();
    else {
      const degrees = 1.8 + (1 - g.botPower) * 4 + Math.random() * 2.2;
      g.botPitch += Math.random() < 0.68 ? degrees : -degrees;
    }
  }
}
