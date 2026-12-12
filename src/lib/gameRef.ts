export type Side = 1 | -1;
export type Difficulty = "rookie" | "club" | "pro" | "elite";
export type Phase = "waiting" | "countdown" | "ready" | "rally" | "point" | "over" | "paused";
export type Role = "solo" | "host" | "guest" | "demo";
export type Sound = "paddle" | "bounce" | "net";
export type Stroke = {
  hand: Side; power: number; roll: number; tilt: number; across?: number; lift?: number;
  motionId?: number;
};
export type ShotInput = Stroke | { boost: number } | "tap";
export const shotNames = ["", "Serve", "Drive", "Topspin", "Slice", "Lob", "Smash"] as const;
export type ShotName = Exclude<typeof shotNames[number], "" | "Serve">;
export const calls = ["", "Net", "Wide", "Long", "Short", "Missed", "Let"] as const;
export type Call = typeof calls[number];
export const views = ["Baseline", "High court", "First person"] as const;
export type View = typeof views[number];

export const halfWidth = 4.115;
export const halfLength = 11.885;
export const serviceLine = 6.4;
export const radius = 0.034;
// Two regular returns earn one smash. Each player can bank two smashes.
export const smashCost = 2;
export const fullStamina = smashCost * 2;
export const minBoostPower = 0.35;
export const maxDrivePower = 0.76;
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

function player(side: Side) {
  return { x: 0, z: side * 12, target: 0, depth: 12, vx: 0, swing: 0, stamina: fullStamina, contactY: 1.2, hand: 1 as Side };
}
export type Player = ReturnType<typeof player>;

function match() {
  return {
    phase: "ready" as Phase, resume: "ready" as Phase,
    role: "solo" as Role, difficulty: "club" as Difficulty, racket: false, phoneStandby: false,
    onHit: undefined as ((side: Side, speed: number) => void) | undefined,
    onPractice: undefined as ((input: ShotInput) => void) | undefined,
    time: 0, accumulator: 0, delay: 0, startIn: 0, localScore: 0, awayScore: 0,
    server: 1 as Side, winner: 1 as Side, lastHit: 1 as Side,
    landed: false, rally: 0, eta: 0, reachLimit: Infinity, secondServe: false, call: "" as Call,
    lastReach: { x: 0, y: 0, z: 0, eta: Infinity },
    shotKmh: 0, myKmh: 0, shotName: "" as typeof shotNames[number], myShot: "" as typeof shotNames[number],
    pending: null as (Stroke & { timing: number }) | "miss" | null,
    ball: { x: 0.7, y: 1.2, z: 11.8, vx: 0, vy: 0, vz: 0, hot: false, spin: 0, slice: 0, tape: false },
    playerPaddle: player(1), opponentPaddle: player(-1),
    rings: Array.from({ length: 2 }, () => ({ x: 0, z: 0, age: 1 })),
    ringIndex: 0, botMiss: false, botDelay: 0, botAim: 0, botPower: 0, botPitch: 0,
    effect: { id: 0, sound: "bounce" as Sound, speed: 0, x: 0, z: 0 },
  };
}

export type Game = ReturnType<typeof match>;
export const gameStateRef = { current: match() };

export function resetMatch() {
  const g = gameStateRef.current;
  const { role, difficulty, effect, racket, phoneStandby, onHit } = g;
  Object.assign(g, match(), { role, difficulty, effect, racket, phoneStandby, onHit });
  if (role === "guest") g.server = -1;
}
