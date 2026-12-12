import { clamp, halfLength, halfWidth, type Difficulty, type Game, type Stroke } from "./gameRef";

const levels = {
  rookie: { delay: 0.28, miss: 0.22, power: 0.36, reach: 1.8, speed: 7.5 },
  club: { delay: 0.16, miss: 0.105, power: 0.56, reach: 2.9, speed: 9 },
  pro: { delay: 0.07, miss: 0.035, power: 0.76, reach: 3.6, speed: 10.5 },
};

export function botRunSpeed(difficulty: Difficulty): number {
  return levels[difficulty].speed;
}

export function botServe(g: Game): Stroke {
  const level = levels[g.difficulty];
  const crosscourt = (g.localScore + g.awayScore) % 2 ? 1 : -1;
  const power = level.power + Math.random() * 0.32 - 0.08;
  const roll = crosscourt * (0.2 + 0.8 * Math.random()) * level.reach / halfWidth;
  return {
    hand: 1, tilt: 0,
    power: g.secondServe ? Math.max(0.22, power * 0.65) : power,
    roll: g.secondServe ? roll * 0.55 : roll,
  };
}

export function planReturn(g: Game) {
  const level = levels[g.difficulty];
  const run = Math.abs(g.opponentPaddle.target - g.opponentPaddle.x);
  const pressure = (g.ball.hot ? 0.13 : 0) + Math.max(0, run - 3) * 0.055;
  g.botMiss = Math.random() < level.miss + pressure;
  g.botDelay = level.delay;
  // Attack short balls when set, block back shots that demand a full sprint.
  const stretch = clamp(run / (level.speed * Math.max(0.1, g.eta - level.delay)), 0, 1);
  const attack = clamp((halfLength - g.opponentPaddle.depth) / 4, 0, 1) * (1 - stretch);
  const power = level.power + (Math.random() - 0.5) * 0.4;
  g.botPower = clamp(power + 0.24 * attack - 0.26 * stretch - pressure, 0.22, 1);
  const open = g.playerPaddle.x > 0 ? -1 : 1;
  g.botAim = g.difficulty === "pro" ? open * (2 + Math.random() * 1.6)
    : (Math.random() * 2 - 1) * level.reach;
}
