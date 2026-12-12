import { clamp, paddleZ, type Game } from "./gameRef";

const levels = {
  rookie: { delay: 0.32, error: 0.29, speed: 1.24, smashChance: 0 },
  club: { delay: 0.19, error: 0.15, speed: 2.1, smashChance: 0.16 },
  pro: { delay: 0.075, error: 0.055, speed: 3.7, smashChance: 0.52 },
};

export function planReturn(g: Game) {
  const level = levels[g.difficulty];
  g.botDelay = level.delay;
  g.botError = (Math.random() * 2 - 1) * level.error;
  g.botSmash = Math.random() < level.smashChance;
  const corner = g.playerPaddle.x > 0 ? -1 : 1;
  g.botAim = g.difficulty === "pro" ? corner * (0.42 + Math.random() * 0.16)
    : (Math.random() - 0.5) * (g.difficulty === "club" ? 0.9 : 0.55);
}

export function moveBot(g: Game, dt: number) {
  const { ball, opponentPaddle: paddle } = g;
  g.botDelay -= dt;
  if (ball.vz < 0 && g.botDelay <= 0) {
    const time = Math.max(0, (-paddleZ - ball.z) / ball.vz);
    const lead = g.difficulty === "rookie" ? 0.48 : 1;
    const predicted = ball.x + lead * (ball.vx * time + ball.curve * time * time / 2);
    paddle.target = clamp(predicted + g.botError, -0.76, 0.76);
    if (time < 0.16 && g.botSmash) paddle.smash = 0.2;
    paddle.tilt = g.botSmash ? 0.7 : 0.12;
  } else if (ball.vz > 0) {
    paddle.target = -0.18;
  }
  return levels[g.difficulty].speed;
}
