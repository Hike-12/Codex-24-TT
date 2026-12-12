import { fly, hitBall, shotShape, step } from "./flight";
import type { ShotName, Stroke } from "./gameRef";

export const examples: Record<ShotName, Stroke> = {
  Drive: { hand: 1, power: 0.56, roll: 0, tilt: 0 },
  Topspin: { hand: 1, power: 0.62, roll: 0, tilt: 0.24, lift: 0.32 },
  Slice: { hand: 1, power: 0.48, roll: 0, tilt: 0, lift: -0.62 },
  Lob: { hand: 1, power: 0.55, roll: 0, tilt: -0.2, lift: 0.85 },
  Smash: { hand: 1, power: 0.9, roll: 0, tilt: 0.12 },
};

// Replay a rally stroke from a consistent baseline contact. Never mutate
// the ball in the background match or synthesize a contact on the phone.
export function traceStroke(stroke: Stroke, speed: number) {
  const ball = { x: 0, y: 1, z: 11.5, vx: 0, vy: 0, vz: 0, spin: 0, slice: 0, hot: false, tape: false };
  hitBall(ball, 1, stroke, 0.075, false, speed);
  const kmh = Math.round(Math.hypot(ball.vx, ball.vy, ball.vz) * 3.6);
  const position = () => ({ x: ball.x, y: ball.y, z: ball.z });
  const path = [position()];
  let result = "";
  let time = 0;
  for (let i = 1; i <= 4 / step; i++) {
    result = fly(ball, step, -1);
    if (i % 8 === 0 || result) path.push(position());
    time = i * step;
    if (result) break;
  }
  const lane = Math.abs(ball.x) < 0.38 ? 0 : Math.sign(ball.x);
  return { name: shotShape(stroke).name, kmh, path, time, result, lane };
}
