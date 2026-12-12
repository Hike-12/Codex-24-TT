export type Side = 1 | -1;
export type Difficulty = "rookie" | "club" | "pro";
export type Phase = "ready" | "rally" | "point" | "over" | "paused";
export type Role = "solo" | "host" | "guest" | "demo";
export type Sound = "paddle" | "bounce" | "net";

export const halfWidth = 0.7625;
export const halfLength = 1.37;
export const tableSurface = 0;
export const radius = 0.028;
export const paddleZ = 1.32;
export const paddleScale = 1.07;
export const gripAngle = 1.1;
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

function paddle(side: Side) {
  return {
    x: side * 0.28, y: 0.21, z: side * paddleZ,
    target: side * 0.28, vx: 0, pitch: 0, yaw: 0, roll: -side * gripAngle,
    tilt: 0, turn: 0, lean: 0, smash: 0, swing: 0,
    height: 0, depth: 0, swingSpeed: 0, phone: false,
  };
}

export type Paddle = ReturnType<typeof paddle>;

export function racketPitch(p: Paddle, side: Side) {
  if (p.phone) return p.pitch;
  return side === 1 ? p.pitch - p.swing * 0.4 : -p.pitch + p.swing * 0.48;
}

function match() {
  return {
    phase: "ready" as Phase, resume: "ready" as Phase,
    role: "solo" as Role, difficulty: "club" as Difficulty, racket: false,
    onHit: undefined as ((side: Side, speed: number) => void) | undefined,
    time: 0, accumulator: 0, delay: 0, localScore: 0, awayScore: 0,
    server: 1 as Side, winner: 1 as Side, lastHit: 1 as Side,
    serveBounce: false, netCord: false, landed: false, rally: 0,
    ball: { x: -0.16, y: 0.22, z: 0.82, vx: 0, vy: 0, vz: 0, spin: 0, curve: 0, hot: false },
    playerPaddle: paddle(1), opponentPaddle: paddle(-1),
    rings: Array.from({ length: 5 }, () => ({ x: 0, z: 0, age: 1 })),
    ringIndex: 0, botDelay: 0, botAim: 0, botError: 0, botSmash: false,
    effect: { id: 0, sound: "bounce" as Sound, speed: 0, x: 0, z: 0 },
  };
}

export type Game = ReturnType<typeof match>;
export const gameStateRef = { current: match() };

export function resetMatch() {
  const g = gameStateRef.current;
  const { role, difficulty, effect, racket, onHit } = g;
  Object.assign(g, match(), { role, difficulty, effect, racket, onHit });
  if (role === "guest") g.server = -1;
}

export function armSmash() {
  gameStateRef.current.playerPaddle.smash = 0.32;
}
