import { strict as assert } from "node:assert";
import { test } from "node:test";
import { planReturn } from "../src/lib/aiBot";
import { fly, hitBall, intercept, step } from "../src/lib/flight";
import { gameStateRef, resetMatch, type Side, type Stroke } from "../src/lib/gameRef";
import { advance, strike } from "../src/lib/physics";
import { readMotion, strokeFromPeak, swingDetector, wristAngle, wristHistory } from "../src/lib/swing";

const motion = { alpha: 0, beta: 0, gamma: 0, force: 0, vertical: 0, roll: 0, tilt: 0 };
const neutral: Stroke = { hand: 1, power: 0.55, tilt: 0, roll: 0 };
function shot(input: Partial<Stroke>, side: Side = 1, timing = 0.075, lane = 0) {
  const b = { x: lane * side, y: 1, z: side * 11.5, vx: 0, vy: 0, vz: 0, hot: false, spin: 0, slice: 0 };
  hitBall(b, side, { ...neutral, ...input }, timing, false);
  const start = { ...b };
  const predicted = intercept(b, side === 1 ? -1 : 1);
  assert.deepEqual(b, start);
  for (let i = 0; i < 960; i++) {
    const result = fly(b, step, side === 1 ? -1 : 1);
    if (result) return { ...b, result, predicted, start };
  }
  throw Error("Shot never landed");
}

test("the same wrist speed produces more pace with a stronger push", () => {
  const sample = { ...motion, alpha: -310 };
  const flick = strokeFromPeak(sample, sample);
  const drive = strokeFromPeak(sample, { ...sample, force: 15 });
  assert.equal(drive.hand, -1);
  assert.ok(drive.power > flick.power);
  assert.ok(Math.abs(shot(drive).start.vz) > Math.abs(shot(flick).start.vz));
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
          for (const input of [{ roll: sign * 0.8 }, { across: sign * 0.85 }]) {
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
  const idle = { ...arm, force: 0 };
  detector.sample(arm, 0);
  detector.flush();
  assert.equal(shots[0]?.across, 0);
  detector.sample(flick, 30);
  detector.sample(idle, 150);
  detector.sample(flick, 210);
  assert.equal(shots.length, 1);
  detector.sample(flick, 400);
  detector.flush();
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

test("arm and wrist power scale independently, including the smash threshold", () => {
  for (const fraction of [0, 0.25, 0.5, 0.75, 0.85, 1, 1.5]) {
    const expected = Math.max(0.22, Math.min(1, fraction ** 0.8));
    const flick = strokeFromPeak({ ...motion, alpha: 110 + 320 * fraction }, motion);
    const arm = strokeFromPeak(motion, { ...motion, force: 4 + 12 * fraction });
    for (const stroke of [flick, arm]) {
      assert.ok(Math.abs(stroke.power - expected) < 1e-6);
      assert.equal(shot(stroke).hot, expected >= 0.8);
    }
  }
});

test("a fixed 35 ms window captures the strongest aligned sample and freezes initial grip", () => {
  const shots: Stroke[] = [];
  const detector = swingDetector(s => shots.push(s));
  assert.ok(detector.sample({ ...motion, alpha: -120, roll: 0.2, tilt: 0.1 }, 0));
  for (const [time, alpha] of [[9, -375], [18, -230], [27, 500]] as const) {
    detector.sample({ ...motion, alpha, roll: -1, tilt: 1 }, time);
  }
  assert.equal(shots.length, 0);
  detector.sample({ ...motion, alpha: -600 }, 36);
  detector.flush();
  assert.equal(shots.length, 1);
  const hit = shots[0]!;
  assert.equal(hit.hand, -1);
  assert.equal(hit.roll, 0.2);
  assert.equal(hit.tilt, 0.1);
  assert.ok(hit.across! > 0);
  assert.ok(Math.abs(hit.power - ((375 - 110) / 320) ** 0.8) < 1e-6);
});

test("trigger thresholds, quiet re-arm, cooldown and forced recovery through follow-through", () => {
  const shots: Stroke[] = [];
  const detector = swingDetector(s => shots.push(s));
  const input = (time: number, gamma: number, force: number) => {
    detector.sample({ ...motion, gamma, force }, time);
    detector.flush();
  };
  input(0, 119, 8.49);
  assert.equal(shots.length, 0);
  input(10, 120, 0);
  input(100, 90, 3);
  input(310, 120, 0);
  assert.equal(shots.length, 1);
  input(320, 90, 3);
  input(330, 0, 8.5);
  assert.equal(shots.length, 2);
  input(420, 49, 2.49);
  input(629, 130, 0);
  assert.equal(shots.length, 2);
  input(630, 0, 8.5);
  assert.equal(shots.length, 3);
});

test("a held follow-through never auto-repeats", () => {
  const shots: Stroke[] = [];
  const detector = swingDetector(s => shots.push(s));
  for (let time = 0; time < 900; time += 10) detector.sample({ ...motion, alpha: 176 }, time);
  assert.equal(shots.length, 1);
  detector.sample({ ...motion, alpha: 325 }, 900);
  detector.flush();
  assert.equal(shots.length, 2);
});

test("wrist deadzone and roll saturate symmetrically, lateral acceleration cannot steer", () => {
  for (const sign of [1, -1]) {
    assert.ok(wristAngle(sign * 10) === 0);
    assert.equal(wristAngle(sign * 32.5), sign * 0.5);
    assert.equal(wristAngle(sign * 55), sign);
    assert.equal(wristAngle(sign * 80), sign);
  }
  for (const roll of [0, 0.3, -0.7]) {
    const peak = { ...motion, roll };
    const push = (x: number) => readMotion({ acceleration: { x, y: 0, z: 0 } } as DeviceMotionEvent, 0, 0, 0, roll)!;
    const left = strokeFromPeak(peak, push(-14));
    const right = strokeFromPeak(peak, push(14));
    assert.deepEqual(left, right);
    assert.equal(left.across, 0);
  }
});

test("the 120 ms grip history excludes pronation and holds a stationary pose", () => {
  const grip = wristHistory();
  assert.deepEqual(grip.before(0), { roll: 0, tilt: 0 });
  grip.record(0, -1, 1);
  grip.record(85, 0.25, -0.5);
  grip.record(155, 0.75, 0);
  grip.record(185, -1, 1);
  assert.deepEqual(grip.before(200), { roll: 0.5, tilt: -0.25 });
  grip.record(700, 0, 0);
  assert.deepEqual(grip.before(705), { roll: -1, tilt: 1 });
});

test("timing still shapes a rolled shot from either side of the court", () => {
  for (const side of [-1, 1] as const) {
    for (const sign of [-1, 1]) {
      const aimed = (t: number) => shot({ roll: 0.4 * sign }, side, t, 2 * sign).x * side * sign;
      const center = aimed(0.075);
      assert.ok(center > 1);
      assert.ok(aimed(0.275) < center - 1);
      assert.ok(aimed(-0.125) > center + 1);
    }
  }
});

test("the first stroke up to 480 ms early is buffered and played exactly once", () => {
  const g = gameStateRef.current;
  g.role = "host";
  resetMatch();
  strike(g, 1, neutral);
  while (g.eta > 0.485) advance(g, step);
  strike(g, -1, neutral);
  assert.equal(g.pending, null);
  while (g.eta > 0.48) advance(g, step);
  strike(g, -1, { ...neutral, power: 1 });
  strike(g, -1, neutral);
  for (let i = 0; i < 125; i++) advance(g, step);
  assert.equal(g.rally, 2);
  assert.ok(g.ball.hot);
});

test("a faster swing delivers a faster playable ball after carry limiting", () => {
  const powers = [0.22, 0.45, 0.65, 0.8, 1];
  const shots = powers.map(power => shot({ power }));
  for (const [i, ball] of shots.entries()) {
    assert.equal(ball.result, "bounce");
    assert.ok(ball.predicted);
    const pace = Math.hypot(ball.start.vy, ball.start.vz);
    assert.ok(Math.abs(pace - (20.5 + 16.5 * powers[i]!)) < 0.01);
    if (i > 0) {
      const previous = shots[i - 1]!;
      assert.ok(Math.abs(ball.start.vz) > Math.abs(previous.start.vz));
      assert.ok(ball.predicted.time < previous.predicted!.time);
    }
  }
  assert.ok(shots[0]!.predicted!.time - shots[4]!.predicted!.time > 0.2);
});

test("the bot attacks short balls and takes pace off stretched returns and smashes", t => {
  t.mock.method(Math, "random", () => 0.5);
  const g = gameStateRef.current;
  g.role = "solo";
  g.difficulty = "club";
  resetMatch();
  g.eta = 1;
  function response(depth: number, target: number, hot = false) {
    Object.assign(g.opponentPaddle, { depth, target });
    g.ball.hot = hot;
    planReturn(g);
    return g.botPower;
  }
  const baseline = response(12, 0);
  assert.ok(response(8, 0) > baseline);
  assert.ok(response(12, 6) < baseline);
  assert.ok(response(12, 0, true) < baseline);
});

test("bot serves vary within a level and slow down on the second attempt", t => {
  let roll = 0.9;
  t.mock.method(Math, "random", () => roll);
  const g = gameStateRef.current;
  g.role = "solo";
  function serve(second: boolean) {
    resetMatch();
    g.server = -1;
    g.secondServe = second;
    advance(g, step);
    assert.ok(g.eta > 0 && g.eta < 2);
    return Math.hypot(g.ball.vx, g.ball.vy, g.ball.vz);
  }
  for (const level of ["rookie", "club", "pro"] as const) {
    g.difficulty = level;
    roll = 0.9;
    const fast = serve(false);
    assert.ok(serve(true) < fast);
    roll = 0.1;
    assert.ok(serve(false) < fast);
  }
});

test("running speed varies by bot level while both human baselines stay equal", () => {
  const g = gameStateRef.current;
  for (const [difficulty, cap] of [["rookie", 7.5], ["club", 9], ["pro", 10.5]] as const) {
    for (const role of ["solo", "host"] as const) {
      g.role = role;
      g.difficulty = difficulty;
      resetMatch();
      g.playerPaddle.target = g.opponentPaddle.target = 5;
      for (let i = 0; i < 3; i++) advance(g, 0.1);
      assert.ok(Math.abs(g.playerPaddle.vx - 9) < 0.05);
      assert.ok(Math.abs(g.opponentPaddle.vx - (role === "solo" ? cap : 9)) < 0.05);
    }
  }
});
