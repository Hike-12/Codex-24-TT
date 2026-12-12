import { clamp, halfLength, halfWidth, type Difficulty, type Game, type Stroke } from "./gameRef";

export const botLevels = {
  rookie: { delay: 0.28, miss: 0.22, power: 0.36, reach: 1.8, speed: 7.5 },
  club: { delay: 0.16, miss: 0.105, power: 0.56, reach: 2.9, speed: 9 },
  pro: { delay: 0.07, miss: 0.035, power: 0.76, reach: 3.6, speed: 10.5 },
  elite: { delay: 0.045, miss: 0.012, power: 0.86, reach: 3.75, speed: 11.5 },
};

export function botRunSpeed(difficulty: Difficulty): number {
  return botLevels[difficulty].speed;
}

export function botServe(g: Game): Stroke {
  const level = botLevels[g.difficulty];
  const crosscourt = (g.localScore + g.awayScore) % 2 ? 1 : -1;
  const power = g.difficulty === "elite" ? 0.8 + Math.random() * 0.18
    : level.power + Math.random() * 0.32 - 0.08;
  const roll = crosscourt * (0.2 + 0.8 * Math.random()) * level.reach / halfWidth;
  return {
    hand: 1, tilt: 0,
    power: g.secondServe ? Math.max(0.22, power * 0.65) : power,
    roll: g.secondServe ? roll * 0.55 : roll,
  };
}

export function planReturn(g: Game) {
  const level = botLevels[g.difficulty];
  const elite = g.difficulty === "elite";
  const run = Math.abs(g.opponentPaddle.target - g.opponentPaddle.x);
  const pressure = ((g.ball.hot ? 0.13 : 0) + Math.max(0, run - 3) * 0.055) * (elite ? 0.45 : 1);
  g.botMiss = Math.random() < level.miss + pressure;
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
}
