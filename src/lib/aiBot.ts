import type { Game } from "./gameRef";

const levels = {
  rookie: { delay: 0.28, miss: 0.22, power: 0.14, reach: 1.8 },
  club: { delay: 0.16, miss: 0.105, power: 0.4, reach: 2.9 },
  pro: { delay: 0.07, miss: 0.035, power: 0.69, reach: 3.6 },
};

export function planReturn(g: Game) {
  const level = levels[g.difficulty];
  const run = Math.abs(g.opponentPaddle.target - g.opponentPaddle.x);
  const pressure = (g.ball.hot ? 0.13 : 0) + Math.max(0, run - 3) * 0.055;
  g.botMiss = Math.random() < level.miss + pressure;
  g.botDelay = level.delay;
  g.botPower = level.power + Math.random() * 0.3;
  const open = g.playerPaddle.x > 0 ? -1 : 1;
  g.botAim = g.difficulty === "pro" ? open * (2 + Math.random() * 1.6)
    : (Math.random() * 2 - 1) * level.reach;
}
