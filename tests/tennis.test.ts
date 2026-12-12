import { strict as assert } from "node:assert";
import { test } from "node:test";
import { fly, hitBall, intercept, step } from "../src/lib/flight";
import { gameStateRef, resetMatch, type Side, type Stroke } from "../src/lib/gameRef";
import { advance, strike } from "../src/lib/physics";
import { readMotion, strokeFromPeak, swingDetector, wristAngle } from "../src/lib/swing";

const neutral: Stroke = { hand: 1, power: 0.55, tilt: 0, roll: 0 };
function shot(input: Partial<Stroke>, side: Side = 1, timing = 0.075, lane = 0) {
  const b = { x: lane * side, y: 1, z: side * 11.5, vx: 0, vy: 0, vz: 0, hot: false, spin: 0, slice: 0 };
  hitBall(b, side, { ...neutral, ...input }, timing, false);
  const start = { ...b };
  const predicted = intercept(b, side === 1 ? -1 : 1);
  assert.deepEqual(b, start);
  for (let i = 0; i < 960; i++) {
    const result = fly(b, step, side === 1 ? -1 : 1);
    if (result) return { ...b, result, predicted };
  }
  throw Error("Shot never landed");
}

test("the same wrist speed produces more pace with a stronger push", () => {
  const sample = { alpha: -310, beta: 0, gamma: 0, lateral: 0, vertical: 0, force: 0, tilt: 0, roll: 0 };
  const flick = strokeFromPeak(sample, sample);
  const drive = strokeFromPeak(sample, { ...sample, force: 15 });
  assert.equal(drive.hand, -1);
  assert.ok(drive.power > flick.power);
  assert.ok(shot(drive).z < shot(flick).z);
});

test("swing path, timing and face angle steer shots on both sides", () => {
  for (const side of [-1, 1] as const) {
    assert.ok(shot({ across: 0.6 }, side).x * side > 1);
    assert.ok(shot({ across: -0.6 }, side).x * side < -1);
    assert.ok(shot({}, side, 0.23).x * side < shot({}, side, -0.08).x * side);
    assert.ok(shot({ tilt: 0.5 }, side).z * side > shot({}, side).z * side);
    assert.ok(shot({ lift: 0.55 }, side).spin > shot({ lift: -0.55 }, side).spin);
  }
});

test("deliberate left and right aim beats timing from either sideline and baseline", () => {
  for (const side of [-1, 1] as const) {
    for (const sign of [-1, 1]) {
      for (const lane of [-4, 4]) {
        for (const timing of [-0.14, 0.35]) {
          for (const input of [{ roll: sign * 0.25 }, { across: sign * 0.35 }]) {
            const ball = shot(input, side, timing, lane);
            assert.equal(ball.result, "bounce");
            assert.ok(ball.x * side * sign > 0.5);
          }
        }
      }
    }
  }
});

test("deep drives and lobs stay playable without chasing the ball into the stands", () => {
  for (const input of [{ power: 1, lift: 0.9 }, { power: 1, lift: 1, tilt: -1 }]) {
    const ball = shot(input);
    assert.equal(ball.result, "bounce");
    assert.ok(ball.predicted && ball.predicted.depth < 16);
  }
});

test("footwork cannot rescue a ball going wide or into the net", () => {
  for (const [name, ball] of [
    ["Wide", shot({ across: 0.8, roll: 0.9 })],
    ["Net", shot({ tilt: 1, power: 0.3 })],
  ] as const) {
    assert.equal(ball.result, name);
    assert.equal(ball.predicted, null);
  }
});

test("an in-bounds stroke reaches its predicted contact after bouncing", () => {
  const g = gameStateRef.current;
  g.role = "host";
  resetMatch();
  strike(g, 1, neutral);
  const target = g.opponentPaddle;
  for (let i = 0; i < 720 && g.eta > 0; i++) advance(g, step);
  assert.equal(g.landed, true);
  assert.ok(Math.abs(g.ball.x - target.x + target.hand * 0.79) < 0.1);
  assert.ok(Math.abs(g.ball.z - target.z - 0.43) < 0.12);
  strike(g, -1, neutral);
  advance(g, step);
  assert.equal(g.rally, 2);
  assert.equal(g.lastHit, -1);
});

test("a first fault leaves the score alone, a second loses the point", () => {
  const g = gameStateRef.current;
  g.role = "host";
  resetMatch();
  for (let fault = 0; fault < 2; fault++) {
    assert.equal(g.server, 1);
    strike(g, 1, { ...neutral, roll: -1, across: -1 });
    for (let i = 0; i < 720 && g.phase === "rally"; i++) advance(g, step);
    assert.equal(g.call, "Wide");
    assert.equal(g.awayScore, fault);
    assert.equal(g.secondServe, fault === 0);
    for (let i = 0; i < 300; i++) advance(g, step);
  }
  assert.equal(g.server, -1);
});

test("serving into either box is legal from both baselines", () => {
  for (const side of [-1, 1] as const) {
    for (const roll of [-0.8, 0.8]) {
      const g = gameStateRef.current;
      resetMatch();
      g.server = side;
      strike(g, side, { ...neutral, roll });
      assert.ok(g.eta < 2, "auto-footwork predicts a valid serve");
      for (let i = 0; i < 480 && !g.landed; i++) advance(g, step);
      assert.ok(g.landed);
      assert.ok(g.ball.x * side * roll > 0);
      assert.equal(g.call, "");
      assert.equal(g.secondServe, false);
    }
  }
});

test("a straight arm swing or a wrist-only flick can independently trigger a shot", () => {
  const shots: Stroke[] = [];
  const detector = swingDetector(shot => shots.push(shot));
  const arm = readMotion({ acceleration: { x: -17, y: 0, z: 0 } } as DeviceMotionEvent, 0, 0, 0, 0)!;
  const flick = readMotion({ rotationRate: { alpha: 510, beta: 0, gamma: 0 } } as DeviceMotionEvent, 0, 0, 0, 0)!;
  const idle = { ...arm, lateral: 0, force: 0 };
  detector.sample(arm, 0);
  assert.equal(shots[0]?.hand, -1);
  detector.sample(flick, 30);
  detector.sample(idle, 150);
  detector.sample(flick, 210);
  assert.equal(shots.length, 1);
  detector.sample(flick, 400);
  assert.equal(shots[1]?.hand, 1);
  assert.equal(shots.length, 2);
});

test("serves beyond the service line are live for both receivers", () => {
  const g = gameStateRef.current;
  g.role = "host";
  for (const side of [-1, 1] as const) {
    resetMatch();
    g.server = side;
    strike(g, side, { ...neutral, tilt: -1 });
    for (let i = 0; i < 480 && !g.landed; i++) advance(g, step);
    assert.ok(g.landed && g.ball.z * side < -6.4);
    assert.equal(g.phase, "rally");
    assert.equal(g.call, "");
    assert.ok(g.eta < 1);
  }
});

test("gentler arm swings and flicks keep their initial direction through braking", () => {
  for (const sign of [-1, 1]) {
    for (const [x, gamma, alpha] of [[12, 0, 0], [0, 175, 0], [0, 0, -175]] as const) {
      const shots: Stroke[] = [];
      const detector = swingDetector(shot => shots.push(shot));
      const motion = (scale: number) => readMotion({
        acceleration: { x: x * sign * scale },
        rotationRate: { gamma: gamma * sign * scale, alpha: alpha * sign * scale },
      } as DeviceMotionEvent, 0, 0, 0, x ? -0.6 * sign : 0)!;
      assert.ok(detector.sample(motion(1), 0));
      detector.sample(motion(-2), 16);
      assert.equal(shots.length, 1);
      assert.ok(shot(shots[0]!, 1, 0.35).x * sign > 0);
    }
  }
});

test("ignore small motion and keep one extra sample for a softer stroke", () => {
  assert.equal(wristAngle(3), 0);
  assert.ok(wristAngle(20) > 0.3 && wristAngle(20) < 0.35);
  const shots: Stroke[] = [];
  const detector = swingDetector(shot => shots.push(shot));
  const sample = { alpha: 148, beta: 0, gamma: 0, lateral: 0, vertical: 0, force: 2, tilt: 0, roll: 0 };
  for (let i = 0; i < 20; i++) detector.sample(sample, i * 16);
  assert.equal(shots.length, 0);
  assert.equal(detector.sample({ ...sample, alpha: 215 }, 350), true);
  detector.sample({ ...sample, alpha: 300 }, 366);
  detector.flush();
  assert.equal(shots.length, 1);
  assert.ok(shots[0]!.power > 0.3);
});
