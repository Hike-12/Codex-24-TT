import { strict as assert } from "node:assert";
import { test } from "node:test";
import { planReturn } from "../src/lib/aiBot";
import { fly, hitBall, intercept, shotShape, step } from "../src/lib/flight";
import { gameStateRef, halfLength, halfWidth, radius, resetMatch, serviceLine, type ShotInput, type Side, type Stroke } from "../src/lib/gameRef";
import { advance, canSwing, motionWindow, startCountdown, strike, swingGuide, tempo } from "../src/lib/physics";
import { examples, traceStroke } from "../src/lib/practice";
import { racketControls } from "../src/lib/racket";
import { calibrateGrip, readMotion, strokeFromPeak, swingDetector, wristAngle, wristHistory } from "../src/lib/swing";

const motion = { pitchRate: 0, turnRate: 0, bankRate: 0, force: 0, vertical: 0, lateral: 0, forward: 0, roll: 0, tilt: 0 };
const neutral: Stroke = { hand: 1, power: 0.55, tilt: 0, roll: 0 };
function shot(input: Partial<Stroke>, side: Side = 1, timing = 0.075, lane = 0) {
  const b = { x: lane * side, y: 1, z: side * 11.5, vx: 0, vy: 0, vz: 0, hot: false, spin: 0, slice: 0, tape: false };
  hitBall(b, side, { ...neutral, ...input }, timing, false);
  const start = { ...b };
  let apex = b.y;
  const predicted = intercept(b, side === 1 ? -1 : 1);
  assert.deepEqual(b, start);
  for (let i = 0; i < 960; i++) {
    const result = fly(b, step, side === 1 ? -1 : 1);
    apex = Math.max(apex, b.y);
    if (result) return { ...b, result, predicted, start, apex };
  }
  throw Error("Shot never landed");
}

test("the same wrist speed produces more pace with a stronger push", () => {
  const sample = { ...motion, turnRate: -310 };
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
    assert.ok(shot({ lift: 0.55 }, side).apex > shot({ lift: -0.55 }, side).apex + 1);
    assert.ok(shot({ tilt: 0.5 }, side).start.spin > shot({}, side).start.spin);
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

test("sensitivity changes how much wrist or arm motion triggers a swing", () => {
  for (const event of [
    { rotationRate: { alpha: 100, beta: 0, gamma: 0 } } as DeviceMotionEvent,
    { acceleration: { x: 6, y: 0, z: 0 } } as DeviceMotionEvent,
  ]) {
    const triggers = (gain: number) => {
      const sample = readMotion(event, 0, 0, 0, 0, gain)!;
      return swingDetector(() => {}).sample(sample, 0);
    };
    assert.equal(triggers(0.5), false);
    assert.equal(triggers(1), false);
    assert.equal(triggers(1.5), true);
  }
});

test("sensitivity scales power, aim and lift without moving the neutral grip", () => {
  const input = {
    rotationRate: { alpha: 0, beta: -100, gamma: -210 },
    acceleration: { x: 0, y: 6, z: 0 },
  } as DeviceMotionEvent;
  const sample = (gain?: number) => readMotion(input, Math.PI / 2, 0, -0.3, 0.4, gain)!;
  assert.deepEqual(sample(1), sample());
  const swings = [0.5, 1, 1.5].map(gain => strokeFromPeak(sample(gain), sample(gain)));
  for (const axis of ["power", "roll", "across", "lift"] as const) {
    assert.ok(swings[0]![axis]! < swings[1]![axis]! && swings[1]![axis]! < swings[2]![axis]!, axis);
  }
  const neutral = readMotion(input, 0, 0, wristAngle(9), wristAngle(-9), 1.5)!;
  assert.equal(neutral.tilt, 0);
  assert.equal(neutral.roll, 0);
  const limit = readMotion(input, 0, 0, -1, 1, 1.5)!;
  assert.equal(limit.tilt, -1);
  assert.equal(limit.roll, 1);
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

test("serves beyond either service line are faults, with one retry", () => {
  const g = gameStateRef.current;
  g.role = "host";
  for (const side of [-1, 1] as const) {
    resetMatch();
    g.server = side;
    strike(g, side, { ...neutral, tilt: -1 });
    for (let i = 0; i < 480 && g.phase === "rally"; i++) advance(g, step);
    assert.equal(g.phase, "point");
    assert.equal(g.call, "Long");
    assert.ok(g.secondServe);
    assert.equal(g.server, side);
    assert.equal(g.localScore + g.awayScore, 0);
  }
});

test("arm and wrist power scale independently, including the smash threshold", () => {
  for (const fraction of [0, 0.25, 0.5, 0.75, 0.85, 1.5]) {
    const expected = Math.max(0.22, Math.min(1, fraction ** 0.8));
    const flick = strokeFromPeak({ ...motion, turnRate: 110 + 320 * fraction }, motion);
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
  assert.ok(detector.sample({ ...motion, turnRate: -120, roll: -0.2, tilt: 0.1 }, 0));
  for (const [time, turnRate] of [[9, -375], [18, -230], [27, 500]] as const) {
    detector.sample({ ...motion, turnRate, roll: 1, tilt: 1 }, time);
  }
  assert.equal(shots.length, 0);
  detector.sample({ ...motion, turnRate: -600 }, 36);
  detector.flush();
  assert.equal(shots.length, 1);
  const hit = shots[0]!;
  assert.equal(hit.hand, -1);
  assert.equal(hit.roll, -0.2);
  assert.equal(hit.tilt, 0.1);
  assert.ok(hit.across! < 0);
  assert.ok(Math.abs(hit.power - ((375 - 110) / 320) ** 0.8) < 1e-6);
});

test("trigger thresholds, quiet re-arm, cooldown and forced recovery through follow-through", () => {
  const shots: Stroke[] = [];
  const detector = swingDetector(s => shots.push(s));
  const input = (time: number, bankRate: number, force: number) => {
    detector.sample({ ...motion, bankRate, force }, time);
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

test("repositioning does not take a swing, set its aim, or consume the next cooldown", () => {
  for (const hz of [30, 60, 120]) {
    const shots: Stroke[] = [];
    const detector = swingDetector(shot => shots.push(shot));
    const interval = 1000 / hz;
    const adjustment = { ...motion, lateral: -14, force: 14, turnRate: -175, roll: -0.8 };
    const drive = { ...motion, forward: 12, force: 12, roll: 0.25 };
    for (let i = 0; i < 20; i++) {
      assert.equal(detector.sample(adjustment, interval * i, false), false);
    }
    // The same backswing crosses into the new return window.
    assert.equal(detector.sample(adjustment, interval * 20, true), false);
    assert.equal(detector.sample(adjustment, interval * 21, true), false);
    detector.flush();
    assert.equal(shots.length, 0);
    // A reversal should work immediately without a 300 ms wait.
    assert.equal(detector.sample(drive, interval * 22, true), true);
    detector.sample(drive, interval * 23, true);
    detector.flush();
    assert.equal(shots.length, 1);
    assert.equal(shots[0]!.roll, 0.25);
    assert.equal(shots[0]!.across, 0);
  }
});

test("a rising swing across the listening edge and a reversal with residual wrist motion both register", () => {
  for (const hz of [30, 60, 120]) {
    const dt = 1000 / hz;
    const shots: Stroke[] = [];
    const detector = swingDetector(shot => shots.push(shot));
    detector.sample({ ...motion, turnRate: 130 }, 0, false);
    for (const [i, turnRate] of [165, 210, 275].entries()) {
      detector.sample({ ...motion, turnRate }, (i + 1) * dt);
    }
    detector.flush();
    assert.equal(shots.length, 1);
    detector.sample({ ...motion, forward: -12, force: 12, turnRate: 95 }, 4 * dt, false);
    detector.sample({ ...motion, forward: 12, force: 12, turnRate: 95 }, 5 * dt);
    detector.flush();
    assert.equal(shots.length, 2);
  }
});

test("gentle arm, wrist and combined swings register once across sensor rates and sample offsets", () => {
  const strokes = [[105, 0, 1], [0, 8.2, 1], [105, 8.2, 1], [230, 11, 0.5]] as const;
  for (const hz of [30, 60, 120]) for (const [speed, force, gain] of strokes) for (const offset of [0, 0.25, 0.5, 0.75]) {
    const shots: Stroke[] = [];
    const detector = swingDetector(shot => shots.push(shot));
    for (let t = offset * 1000 / hz; t < 150; t += 1000 / hz) {
      const wave = Math.sin(Math.PI * t / 150);
      const sample = readMotion({
        rotationRate: { alpha: 0, beta: 0, gamma: speed * wave },
        acceleration: { x: 0, y: force * wave, z: 0 },
      } as DeviceMotionEvent, 0, 0, 0, 0, gain)!;
      detector.sample(sample, t, true, gain);
    }
    detector.flush();
    assert.equal(shots.length, 1, JSON.stringify({ hz, speed, force, gain, offset }));
    assert.ok(shots[0]!.power < 0.6);
  }
  const detector = swingDetector(() => assert.fail("an isolated light sample must not trigger"));
  detector.sample({ ...motion, forward: 8, force: 8, turnRate: 108 }, 0);
  detector.sample(motion, 16);
  detector.flush();
});

test("steady light preparation through the cue cannot auto-return a ball", () => {
  for (const hz of [30, 60, 120]) {
    const detector = swingDetector(() => assert.fail("held motion counted as a shot"));
    for (let i = 0; i < 30; i++) {
      detector.sample({ ...motion, forward: 7, force: 7, turnRate: 99 }, i * 1000 / hz, i >= 10);
    }
    detector.flush();
  }
});

test("a tap overlapping a real wrist swing preserves the return without boosting it", () => {
  for (const offset of [-60, 5]) {
    const inputs: ShotInput[] = [];
    const pad = racketControls(input => inputs.push(input));
    const detector = swingDetector(pad.motion);
    pad.press(100 + offset);
    pad.tap(100 + offset);
    detector.sample({ ...motion, turnRate: 150 }, 100);
    detector.sample({ ...motion, turnRate: 365 }, 116);
    detector.sample({ ...motion, turnRate: 270 }, 132);
    detector.flush();
    assert.equal(inputs.length, 2);
    assert.equal(inputs[0], "tap");
    const shot = inputs[1] as Stroke;
    assert.equal(shotShape(shot).name, "Drive");
    assert.equal(shot.motionId, undefined);
  }
});

test("closing the motion window cancels unfinished capture but preserves a queued smash tap", () => {
  const inputs: ShotInput[] = [];
  const controls = racketControls(input => inputs.push(input));
  const detector = swingDetector(controls.motion);
  const drive = { ...motion, forward: 12, force: 12 };
  detector.sample(drive, 0);
  detector.sample(motion, 15, false);
  detector.flush();
  assert.equal(inputs.length, 0);
  detector.sample(drive, 60);
  detector.sample(drive, 76);
  detector.flush();
  detector.sample({ ...motion, turnRate: 240 }, 100, false);
  controls.press(135);
  controls.tap(135);
  assert.deepEqual(inputs[1], { boost: 1 });
  assert.equal(inputs.length, 2);
});

test("a held follow-through never auto-repeats", () => {
  const shots: Stroke[] = [];
  const detector = swingDetector(s => shots.push(s));
  for (let time = 0; time < 900; time += 10) detector.sample({ ...motion, turnRate: 176 }, time);
  assert.equal(shots.length, 1);
  detector.sample({ ...motion, turnRate: 325 }, 900);
  detector.flush();
  assert.equal(shots.length, 2);
});

test("wrist deadzone and roll saturate symmetrically, one acceleration spike cannot steer", () => {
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
      assert.ok(aimed(0.275) < center - 0.3 && aimed(0.275) > 0.65);
      assert.ok(aimed(-0.125) > center + 0.3);
    }
  }
});

test("Rookie buffers the first swing without replacing it with a later attempt", () => {
  const g = gameStateRef.current;
  g.role = "solo";
  g.difficulty = "rookie";
  resetMatch();
  g.server = -1;
  strike(g, -1, neutral);
  for (let i = 0; i < 480 && g.eta > 0.48; i++) advance(g, step);
  assert.ok(g.eta > 0.47 && canSwing(g));
  strike(g, 1, { ...neutral, power: 1 });
  strike(g, 1, neutral);
  for (let i = 0; i < 125; i++) advance(g, step);
  assert.equal(g.rally, 2);
  assert.ok(g.ball.hot);
});

test("a rematch keeps the phone paired and respects the selected controller", () => {
  const g = gameStateRef.current;
  const previous = { racket: g.racket, phoneStandby: g.phoneStandby, onHit: g.onHit };
  const onHit = () => {};
  try {
    for (const phoneStandby of [false, true]) {
      Object.assign(g, { racket: true, phoneStandby, onHit, localScore: 7 });
      resetMatch();
      assert.equal(g.localScore, 0);
      assert.equal(g.racket, true);
      assert.equal(g.phoneStandby, phoneStandby);
      assert.equal(g.onHit, onHit);
    }
  } finally {
    Object.assign(g, previous);
  }
});

test("the lobby previews progressively faster serves and returns for each level", () => {
  const g = gameStateRef.current;
  let serve = 0, drive = 0, arrival = Infinity;
  for (const level of ["rookie", "club", "pro", "elite"] as const) {
    g.role = "demo";
    g.difficulty = level;
    resetMatch();
    advance(g, step);
    assert.ok(g.shotKmh > serve, level);
    serve = g.shotKmh;
    for (let i = 0; i < 120 && g.rally === 1; i++) advance(g, 1 / 60);
    assert.equal(g.rally, 2);
    assert.ok(g.shotKmh > drive && g.eta < arrival, level);
    drive = g.shotKmh;
    arrival = g.eta;
  }
  g.role = "solo";
  g.difficulty = "club";
  resetMatch();
});

test("competitive serves and drives arrive sooner while a full lob retains its arc", () => {
  const g = gameStateRef.current;
  function measure(level: "club" | "pro" | "elite" | "online", tilt = 0) {
    g.role = level === "online" ? "host" : "solo";
    g.difficulty = level === "online" ? "rookie" : level;
    resetMatch();
    g.server = -1;
    strike(g, -1, { ...neutral, power: 0.9 });
    const serve = g.eta;
    for (let i = 0; i < 480 && g.eta > 0.08; i++) advance(g, step);
    strike(g, 1, { ...neutral, power: 0.68, tilt });
    for (let i = 0; i < 30 && g.rally === 1; i++) advance(g, step);
    assert.equal(g.rally, 2);
    assert.ok(g.eta > 0 && g.eta < 3);
    return { serve, drive: g.eta, speed: g.myKmh };
  }
  const club = measure("club"), pro = measure("pro"), online = measure("online"), elite = measure("elite");
  for (const key of ["serve", "drive"] as const) {
    assert.ok(club[key] > pro[key] && pro[key] > online[key] && online[key] > elite[key]);
  }
  assert.ok(elite.speed > online.speed && online.speed > pro.speed && pro.speed > club.speed);
  assert.ok(measure("elite", -1).drive > 1.5);
});

test("both online baselines reject premature swings and retries but reward a timed return", () => {
  const g = gameStateRef.current;
  for (const side of [-1, 1] as const) {
    const receiver = side === 1 ? -1 : 1;
    g.role = "host";
    g.difficulty = side === 1 ? "rookie" : "elite";
    for (const premature of [true, false]) {
      resetMatch();
      g.server = side;
      strike(g, side, { ...neutral, power: 0.9 });
      assert.ok(g.eta < 0.7);
      for (let i = 0; i < 240 && g.eta > 0.475; i++) advance(g, step);
      assert.equal(canSwing(g), false);
      if (premature) strike(g, receiver, neutral);
      for (let i = 0; i < 100 && g.eta > 0.1; i++) advance(g, step);
      assert.equal(canSwing(g), !premature);
      strike(g, receiver, neutral);
      for (let i = 0; i < 30; i++) advance(g, step);
      assert.equal(g.rally, premature ? 1 : 2);
      assert.equal(g.call, premature ? "Missed" : "");
    }
  }
});

test("Elite closes the window earlier than Pro and the ball keeps moving at full speed past contact", () => {
  const g = gameStateRef.current;
  g.role = "solo";
  g.difficulty = "elite";
  resetMatch();
  g.server = -1;
  strike(g, -1, neutral);
  for (let i = 0; i < 480 && g.eta > 0.36; i++) advance(g, step);
  assert.equal(canSwing(g), false);
  g.difficulty = "pro";
  assert.equal(canSwing(g), true);
  g.difficulty = "elite";
  for (let i = 0; i < 100 && g.eta > 0; i++) advance(g, step);
  const expected = { ...g.ball };
  fly(expected, step, 1);
  advance(g, step);
  assert.deepEqual(g.ball, expected);
  for (let i = 0; i < 30; i++) advance(g, step);
  strike(g, 1, neutral);
  assert.equal(g.rally, 1);
  assert.equal(g.awayScore, 1);
});

test("baseline drives gain speed and shorten reaction time, with headroom to overhit", () => {
  const powers = [0.22, 0.45, 0.65, 0.8, 0.9];
  const shots = powers.map(power => shot({ power }));
  for (const [i, ball] of shots.entries()) {
    assert.equal(ball.result, "bounce");
    assert.ok(ball.predicted);
    const pace = Math.hypot(ball.start.vy, ball.start.vz);
    assert.ok(Math.abs(pace - (14 + 28 * powers[i]!)) < 0.01);
    if (i > 0) {
      const previous = shots[i - 1]!;
      assert.ok(Math.abs(ball.start.vz) > Math.abs(previous.start.vz));
      assert.ok(ball.predicted.time < previous.predicted!.time);
    }
  }
  assert.ok(shots[0]!.predicted!.time - shots[4]!.predicted!.time > 0.5);
  for (const side of [1, -1] as const) {
    const overhit = shot({ power: 1 }, side);
    assert.equal(overhit.result, "Long");
    assert.equal(overhit.predicted, null);
    assert.equal(shot({ power: 1, tilt: 0.35 }, side).result, "bounce");
  }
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
  for (const level of ["rookie", "club", "pro", "elite"] as const) {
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
  for (const [difficulty, cap] of [["rookie", 7.5], ["club", 9], ["pro", 10.5], ["elite", 11.5]] as const) {
    for (const role of ["solo", "host"] as const) {
      g.role = role;
      g.difficulty = difficulty;
      resetMatch();
      g.playerPaddle.target = g.opponentPaddle.target = 5;
      for (let i = 0; i < 3; i++) advance(g, 0.1);
      const speed = role === "host" || difficulty === "pro" || difficulty === "elite" ? 7.2 : 9;
      assert.ok(Math.abs(g.playerPaddle.vx - speed) < 0.05);
      assert.ok(Math.abs(g.opponentPaddle.vx - (role === "solo" ? cap : speed)) < 0.05);
    }
  }
});

test("grip uses the calibrated phone frame even through a yaw wrap", () => {
  const neutralGrip = calibrateGrip(359, 85, -15);
  const { roll, tilt } = neutralGrip(1, 85, -15);
  assert.deepEqual({ roll, tilt }, { roll: 0, tilt: 0 });
  const right = neutralGrip(359, 85, 17.5);
  assert.ok(Math.abs(right.roll - 0.5) < 1e-6);
  assert.equal(right.tilt, 0);
  assert.ok(calibrateGrip(0, 60, 0)(0, 30, 0).tilt > 0.4);
  for (const rate of [249, 251]) {
    const shot = strokeFromPeak({ ...motion, turnRate: 195, bankRate: -rate }, motion);
    assert.ok(shot.across === 0);
  }
});

test("recentering with a sideways lean keeps forward pushes straight and arm sweeps on the chosen side", () => {
  // A portrait phone tilted about the player's forward axis can report
  // yaw and gamma changes of 90 degrees even for a tiny sideways lean.
  for (const lean of [-35, -15, -2, 2, 15, 35]) {
    const rad = Math.PI / 180;
    const c = Math.cos(lean * rad), s = Math.sin(lean * rad);
    const bank = 90 * Math.sign(lean), yaw = 180 - bank, pitch = 90 - Math.abs(lean);
    const grip = calibrateGrip(yaw, pitch, bank);
    const { tilt, roll, turn } = grip(yaw, pitch, bank);
    for (const side of [-1, 0, 1]) {
      const m = readMotion({
        acceleration: { x: 10 * c * side, y: 10 * s * side, z: -10 },
        rotationRate: { alpha: 210 * c, beta: 210 * s, gamma: 0 },
      } as DeviceMotionEvent, pitch * rad, bank * rad, tilt, roll, 1, turn)!;
      assert.ok(Math.abs(m.lateral - 10 * side) < 1e-6);
      assert.ok(Math.abs(m.pitchRate - 210) < 1e-6);
      assert.ok(Math.abs(m.vertical) + Math.abs(m.turnRate) + Math.abs(m.bankRate) < 1e-6);
    }
  }
});

test("an upward arm drive lifts the ball and a flat drive transfers more forward speed", () => {
  const arm = (y: number, z: number) => {
    const push = readMotion({ acceleration: { x: 0, y, z } } as DeviceMotionEvent, Math.PI / 2, 0, 0, 0)!;
    return shot(strokeFromPeak(push, push));
  };
  const lofted = arm(15, 0), flat = arm(0, -15);
  assert.equal(lofted.result, "bounce");
  assert.ok(lofted.apex > flat.apex + 2);
  assert.ok(Math.abs(lofted.start.vz) < Math.abs(flat.start.vz));
  assert.ok(strokeFromPeak({ ...motion, pitchRate: 370 }, motion).lift! > 0.5);
  const flick = (turnRate: number) => strokeFromPeak({ ...motion, turnRate }, motion).power;
  assert.ok(flick(430) > 0.8 && flick(550) > flick(430));
});

test("singles lines are in and a taped serve must land inside the service line for a let", () => {
  for (const side of [-1, 1] as const) {
    function land(x: number, depth: number, serving = false, tape = false) {
      const ball = { ...gameStateRef.current.ball, x, y: radius + 0.001, z: side * depth,
        vx: 0, vy: -1, vz: 0, spin: 0, slice: 0, tape };
      return fly(ball, step, side, serving);
    }
    assert.equal(land(halfWidth, halfLength), "bounce");
    assert.equal(land(-halfWidth - 0.05, 5), "Wide");
    assert.equal(land(0, halfLength + 0.05), "Long");
    assert.equal(land(0, serviceLine, true, true), "Let");
    assert.equal(land(0, serviceLine + 0.05, true, true), "Long");
    assert.equal(land(0, 7, false, true), "bounce");
  }
});

test("a missed swing never earns contact speed, a return, or an impact pulse", () => {
  const g = gameStateRef.current;
  g.role = "host";
  for (const reach of [true, false]) {
    resetMatch();
    let hits = 0;
    g.onHit = () => hits++;
    strike(g, 1, { ...neutral, power: 0.9 });
    const speed = Math.round(3.6 * Math.hypot(g.ball.vx, g.ball.vy, g.ball.vz));
    assert.equal(g.myKmh, speed);
    while (g.eta > (reach ? 0.475 : 0.08)) advance(g, step);
    strike(g, -1, neutral);
    if (!reach) g.opponentPaddle.x = 6;
    for (let i = 0; i < 160 && g.phase === "rally"; i++) advance(g, step);
    assert.equal(g.call, "Missed");
    assert.equal(g.localScore, 1);
    assert.equal(g.shotKmh, speed);
    assert.equal(hits, 1);
    g.onHit = undefined;
  }
});

// Put a playable, already bounced ball in front of the racket.
function atContact(side: Side) {
  const g = gameStateRef.current;
  g.phase = "rally";
  g.lastHit = side === 1 ? -1 : 1;
  g.landed = true;
  g.pending = null;
  g.reachLimit = Infinity;
  g.eta = 0;
  Object.assign(side === 1 ? g.playerPaddle : g.opponentPaddle, { swing: 0, x: 0, z: 12 * side });
  Object.assign(g.ball, { x: 0, y: 1, z: 11.57 * side });
  return g;
}

test("bots can miss long, wide or into the net through normal ball flight at every level", t => {
  let seed = 821;
  t.mock.method(Math, "random", () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const g = gameStateRef.current;
  g.role = "solo";
  for (const level of ["rookie", "club", "pro", "elite"] as const) {
    g.difficulty = level;
    const calls = new Set<string>();
    const errors = [0, 0], contacts = [0, 0];
    for (let i = 0; i < 1200; i++) {
      resetMatch();
      atContact(-1);
      g.rally = 1;
      g.eta = 0.8;
      const pressure = i % 2;
      g.ball.hot = !!pressure;
      g.opponentPaddle.target = pressure * 4;
      planReturn(g);
      if (g.botMiss) continue;
      contacts[pressure]!++;
      g.eta = 0;
      advance(g, step);
      assert.equal(g.lastHit, -1);
      assert.equal(g.localScore, 0);
      if (Number.isFinite(g.eta)) continue;
      assert.equal(swingGuide(g), null);
      for (let tick = 0; tick < 960 && g.phase === "rally"; tick++) advance(g, step);
      assert.equal(g.localScore, 1);
      assert.equal(g.awayScore, 0);
      if (g.call === "Long") assert.ok(g.ball.z > halfLength + radius);
      if (g.call === "Wide") assert.ok(Math.abs(g.ball.x) > halfWidth + radius);
      if (g.call === "Net") assert.equal(g.ball.z, 0);
      calls.add(g.call);
      errors[pressure]!++;
    }
    for (const call of ["Long", "Wide", "Net"]) assert.ok(calls.has(call), level + " " + call);
    const calm = errors[0]! / contacts[0]!, rushed = errors[1]! / contacts[1]!;
    assert.ok(calm < rushed && rushed < 0.35, level + " " + calm + " vs " + rushed);
  }
});

test("a bot can fault, take a safer second serve and lose a point on a double fault", t => {
  const g = gameStateRef.current;
  g.role = "solo";
  g.difficulty = "club";
  let seed = 91;
  t.mock.method(Math, "random", () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const faults = [0, 0];
  for (const attempt of [0, 1] as const) {
    for (let i = 0; i < 500; i++) {
      resetMatch();
      g.server = -1;
      g.secondServe = attempt === 1;
      advance(g, step);
      if (Number.isFinite(g.eta)) continue;
      for (let tick = 0; tick < 500 && g.phase === "rally"; tick++) advance(g, step);
      if (g.call === "Let") continue;
      assert.equal(g.localScore, attempt);
      assert.equal(g.secondServe, attempt === 0);
      faults[attempt]!++;
    }
  }
  assert.ok(faults[0]! > faults[1]! && faults[1]! > 0);
});

test("each player can smash twice, then needs two real returns to recover one smash", () => {
  const g = gameStateRef.current;
  g.role = "host";
  for (const side of [1, -1] as const) {
    resetMatch();
    const player = side === 1 ? g.playerPaddle : g.opponentPaddle;
    const other = side === 1 ? g.opponentPaddle : g.playerPaddle;
    const hits: number[] = [];
    g.onHit = (_, speed) => hits.push(speed);
    for (const [expected, energy] of [["Smash", 2], ["Smash", 0], ["Drive", 1], ["Drive", 2], ["Smash", 0]] as const) {
      atContact(side);
      const before = player.stamina;
      strike(g, side, examples.Smash);
      strike(g, side, examples.Smash);
      assert.equal(player.stamina, before);
      advance(g, step);
      assert.equal(g.shotName, expected);
      assert.equal(g.ball.hot, expected === "Smash");
      assert.equal(player.stamina, energy);
      assert.equal(other.stamina, 4);
    }
    assert.deepEqual(hits, [2, 2, 1, 1, 2]);
    g.onHit = undefined;
    resetMatch();
    assert.equal(g.playerPaddle.stamina, 4);
    assert.equal(g.opponentPaddle.stamina, 4);
  }
});

test("waiting, serving, missing and point breaks cannot spend or farm stamina", () => {
  const g = gameStateRef.current;
  g.role = "host";
  resetMatch();
  g.playerPaddle.stamina = 1;
  advance(g, 0.1);
  strike(g, 1, neutral);
  assert.equal(g.playerPaddle.stamina, 1);
  atContact(-1);
  strike(g, -1, examples.Smash);
  g.opponentPaddle.x = 7;
  advance(g, step);
  assert.equal(g.call, "Missed");
  assert.equal(g.opponentPaddle.stamina, 4);
  for (let i = 0; i < 12; i++) advance(g, 0.1);
  assert.equal(g.playerPaddle.stamina, 1);
});

test("the Elite bot spends its own charges and ordinary spin shots replenish them", () => {
  const g = gameStateRef.current;
  g.role = "solo";
  g.difficulty = "elite";
  resetMatch();
  for (const energy of [2, 0, 1]) {
    atContact(-1);
    g.botPower = 0.92;
    advance(g, step);
    assert.equal(g.opponentPaddle.stamina, energy);
    assert.equal(g.shotName, energy === 1 ? "Drive" : "Smash");
  }
  g.playerPaddle.stamina = 0;
  for (const name of ["Topspin", "Lob", "Slice", "Drive", "Drive"] as const) {
    atContact(1);
    strike(g, 1, examples[name]);
    advance(g, step);
    assert.equal(g.shotName, name);
    assert.equal(g.ball.hot, false);
  }
  assert.equal(g.playerPaddle.stamina, 4);
});

test("taps serve once, never return the ball, and a hard phone swing alone stays a drive", () => {
  const g = gameStateRef.current;
  g.role = "host";
  resetMatch();
  const pad = racketControls(input => strike(g, 1, input));
  pad.press(1);
  pad.tap(1);
  assert.equal(g.shotName, "Serve");
  assert.equal(g.ball.hot, false);
  atContact(1);
  for (let t = 100; t < 1000; t += 50) {
    pad.press(t);
    pad.tap(t);
    pad.motion(examples.Smash, t + 8, true);
  }
  assert.equal(g.pending, null);
  assert.equal(g.playerPaddle.stamina, 4);
  pad.motion({ ...neutral, power: 1 }, 1200, true);
  advance(g, step);
  assert.equal(g.shotName, "Drive");
  assert.equal(g.ball.hot, false);
  assert.equal(g.playerPaddle.stamina, 4);
  pad.press(1250);
  pad.tap(1250);
  assert.equal(g.shotName, "Drive");
  atContact(1);
  pad.press(1290);
  pad.tap(1290);
  assert.equal(g.pending, null);
});

test("a single tap upgrades the matching pending drive without overwriting timing or aim", () => {
  const g = gameStateRef.current;
  g.role = "host";
  for (const side of [1, -1] as const) {
    resetMatch();
    atContact(side);
    const pad = racketControls(input => strike(g, side, input));
    const input: Stroke = { ...neutral, hand: -1, roll: -0.24, across: -0.3, tilt: 0.07, lift: 0.02 };
    g.eta = 0.14;
    pad.motion(input, 1000, true);
    const pending = g.pending;
    assert.ok(pending && pending !== "miss" && pending.motionId);
    strike(g, side, { boost: pending.motionId + 1 });
    strike(g, side === 1 ? -1 : 1, { boost: pending.motionId });
    assert.deepEqual(g.pending, pending);
    g.eta = 0;
    pad.press(1090);
    pad.tap(1090);
    pad.press(1100);
    pad.tap(1100);
    const current = g.pending;
    assert.ok(current.power >= 0.8);
    assert.deepEqual(current, { ...input, power: current.power, timing: 0.14, motionId: undefined });
    advance(g, step);
    assert.equal(g.shotName, "Smash");
    assert.equal(g.ball.hot, true);
    assert.ok(g.ball.vx * side < 0);
    assert.equal((side === 1 ? g.playerPaddle : g.opponentPaddle).stamina, 2);
  }
});

test("an exhausted phone player keeps the exact pace and spin of their unboosted shot", () => {
  const g = gameStateRef.current;
  g.role = "host";
  for (const power of [0.43, 0.74]) {
    const hit = (tap: boolean) => {
      resetMatch();
      atContact(1);
      g.playerPaddle.stamina = 0;
      const pad = racketControls(input => strike(g, 1, input));
      pad.motion({ ...neutral, power, roll: 0.4, tilt: 0.12 }, 0, true);
      if (tap) { pad.press(65); pad.tap(65); }
      advance(g, step);
      assert.equal(g.playerPaddle.stamina, 1);
      return { ...g.ball };
    };
    assert.deepEqual(hit(true), hit(false));
  }
});

test("a tap during peak capture works, but expired, reversed, weak and reset combos cannot smash", () => {
  const inputs: ShotInput[] = [];
  const pad = racketControls(input => inputs.push(input));
  const tap = (t: number) => { pad.press(t); pad.tap(t); };
  const boosts = () => inputs.filter(input => input !== "tap" && "boost" in input);
  tap(25);
  pad.motion(neutral, 0, true);
  tap(32);
  assert.deepEqual(boosts(), [{ boost: 1 }]);
  tap(400);
  pad.motion(neutral, 550, true);
  tap(980);
  pad.motion(neutral, 1100, false);
  tap(1140);
  pad.motion({ ...neutral, power: 0.22 }, 1550, true);
  tap(1600);
  pad.motion(neutral, 1980, true);
  pad.reset();
  tap(2050);
  assert.equal(boosts().length, 1);
  for (const [i, shot] of [examples.Lob, examples.Topspin, examples.Slice].entries()) {
    pad.motion(shot, 2500 + 500 * i, true);
    tap(2600 + 500 * i);
  }
  assert.equal(boosts().length, 1);
});

test("touch fallback needs a real swipe and a separate tap, even with high sensitivity", () => {
  const inputs: ShotInput[] = [];
  const pad = racketControls(input => inputs.push(input));
  for (const [start, x] of [[0, 2], [100, 35], [500, -85]] as const) {
    pad.press(start);
    pad.swipe(x, 0, 65, 1.5, start + 65);
    pad.press(start + 80);
    pad.tap(start + 90);
  }
  assert.deepEqual(inputs.filter(input => input !== "tap" && "boost" in input), [{ boost: 1 }]);
  const swipe = inputs[4]!;
  assert.ok(swipe !== "tap" && "power" in swipe && swipe.power < 0.8 && swipe.roll < 0);
});

test("a coherent arm movement or wrist flick can charge a smash, a single spike or reversal cannot", () => {
  for (const axis of ["forward", "turnRate"] as const) for (const [time, factor] of [[16, 1], [33, 0.75], [16, -1], [35, 0]] as const) {
    const g = gameStateRef.current;
    g.role = "host";
    resetMatch();
    atContact(1);
    const pad = racketControls(input => strike(g, 1, input));
    const detector = swingDetector(pad.motion);
    const peak = axis === "forward" ? { ...motion, forward: 13, force: 13 } : { ...motion, turnRate: -310 };
    detector.sample(peak, 0);
    detector.sample({ ...peak, [axis]: peak[axis] * factor, force: peak.force * Math.abs(factor) }, time);
    detector.flush();
    pad.press(75);
    pad.tap(75);
    advance(g, step);
    assert.equal(g.shotName, factor > 0 ? "Smash" : "Drive");
  }
});

test("sparse phones can straddle the peak of a drive without admitting taps or a second swing", () => {
  for (const [gap, sign, expected] of [[33, 1, 1], [16, 1, 0], [33, -1, 0], [70, 1, 0]] as const) {
    const shots: Stroke[] = [];
    const detector = swingDetector(shot => shots.push(shot));
    for (let i = 0; i < 25; i++) {
      detector.sample({ ...motion, force: 8.2, forward: 8.2 * (i % 2 ? sign : 1) }, gap * i);
    }
    detector.flush();
    assert.equal(shots.length, expected);
  }
});

test("noisy versions of the same motion keep their shot shape and direction at 30, 60 and 120 Hz", () => {
  const paths = [
    ["Drive", 0, 0, -10], ["Drive", -10, 0, -5], ["Drive", 10, 0, -5],
    ["Topspin", 0, 6, -9], ["Slice", 0, -10, -6], ["Lob", 0, 13, -4], ["Smash", 0, 0, -13],
  ] as const;
  const g = gameStateRef.current;
  g.role = "host";
  for (const hz of [30, 60, 120]) for (const [name, x, y, z] of paths) {
    for (let offset = 0; offset < 12; offset++) {
      resetMatch();
      atContact(1);
      g.eta = 0.075;
      const pad = racketControls(input => strike(g, 1, input));
      const detector = swingDetector(pad.motion);
      const dt = 1000 / hz;
      for (let t = dt * offset / 12; t < 150; t += dt) {
        const f = Math.exp(-0.5 * ((t - 68) / 30) ** 2);
        const acceleration = { x: x * f + 0.7 * Math.sin(t), y: y * f + 0.7 * Math.cos(t), z: z * f + 0.7 * Math.sin(2 * t) };
        detector.sample(readMotion({ acceleration } as DeviceMotionEvent, Math.PI / 2, 0, 0, 0)!, t);
      }
      detector.flush();
      if (name === "Smash") { pad.press(152); pad.tap(152); }
      g.eta = 0;
      advance(g, step);
      assert.equal(g.shotName, name, name + " at " + hz + " Hz, offset " + offset);
      assert.ok(x ? g.ball.vx * x > 0 : Math.abs(g.ball.vx) < 0.01);
    }
  }
});

test("a tiebreak continues at 7 to 6 until the lead reaches two", () => {
  const g = gameStateRef.current;
  g.role = "host";
  resetMatch();
  g.localScore = g.awayScore = 6;
  for (let i = 0; i < 2; i++) {
    g.phase = "rally";
    g.lastHit = 1;
    g.eta = -0.2;
    advance(g, step);
    assert.equal(g.phase, i ? "over" : "point");
  }
  assert.equal(g.localScore, 8);
});

test("Elite pressures the open corner and can wrong-foot a recovering player", t => {
  const g = gameStateRef.current;
  g.role = "solo";
  resetMatch();
  let choice = 0.5;
  t.mock.method(Math, "random", () => choice);
  g.eta = 1;
  g.playerPaddle.x = 2;
  g.difficulty = "pro";
  planReturn(g);
  const { botPower, botDelay } = g;
  g.difficulty = "elite";
  planReturn(g);
  assert.ok(g.botAim < -3 && g.botPower > botPower && g.botDelay < botDelay);
  choice = 0.1;
  planReturn(g);
  assert.ok(g.botAim > 3);
  g.playerPaddle.z = 14;
  planReturn(g);
  assert.ok(g.botPower < 0.4);
});

test("real browser X/Y/Z rotation rates distinguish vertical flicks from aiming at different grip angles", () => {
  for (const pitch of [0, 0.45, 1.1, Math.PI / 2]) {
    for (const sign of [-1, 1]) {
      const flick = (alpha: number, beta: number, gamma: number) => {
        const sample = readMotion({ rotationRate: { alpha, beta, gamma } } as DeviceMotionEvent, pitch, 0, 0, 0)!;
        return strokeFromPeak(sample, sample);
      };
      const vertical = flick(360 * sign, 0, 0);
      assert.ok(vertical.across === 0 && vertical.lift! * sign > 0.6);
      const sweep = flick(0, -260 * sign * Math.sin(pitch), -260 * sign * Math.cos(pitch));
      assert.ok(sweep.across! * sign > 0.5 && sweep.lift === 0);
      const lean = flick(0, 0, -285 * sign);
      assert.ok(lean.across! * sign > 0.45);
      // A diagonal rotation in the player's frame keeps its direction
      // when the user turns the grip 30 degrees about the vertical axis.
      const turn = Math.PI / 6;
      const sample = readMotion({ rotationRate: {
        alpha: 160 * Math.cos(turn),
        beta: -260 * sign * Math.sin(pitch) - 160 * Math.sin(turn) * Math.cos(pitch),
        gamma: -260 * sign * Math.cos(pitch) + 160 * Math.sin(turn) * Math.sin(pitch),
      }} as DeviceMotionEvent, pitch, 0, 0, 0, 1, turn)!;
      assert.ok(Math.abs(sample.pitchRate - 160) < 1e-5);
      assert.ok(Math.abs(sample.turnRate - 260 * sign) < 1e-5);
    }
  }
});

test("a coherent arm sweep steers and braking cannot flip it, with either accelerometer convention", () => {
  for (const polarity of [-1, 1]) {
    for (const sign of [-1, 1]) {
      const shots: Stroke[] = [];
      const detector = swingDetector(s => shots.push(s));
      for (const [at, x, y] of [[0, 9, 4], [16, 12, 7], [33, -17, -9]] as const) {
        const input = readMotion({
          acceleration: { x: x * sign * polarity, y: y * polarity, z: 0 },
          accelerationIncludingGravity: { x: x * sign * polarity, y: (y + 9.81) * polarity, z: 0 },
        } as DeviceMotionEvent, Math.PI / 2, 0, 0, 0)!;
        detector.sample(input, at);
      }
      detector.flush();
      assert.equal(shots.length, 1);
      assert.ok(shots[0]!.across! * sign > 0.5 && shots[0]!.lift! > 0.25);
    }
  }
});

test("a lateral lead-in supports a sparse 30 Hz phone, without stale or opposite evidence", () => {
  for (const [age, first, right] of [[33, 6, true], [85, 6, false], [33, -6, false]] as const) {
    const recorded: Stroke[] = [];
    const detector = swingDetector(s => recorded.push(s));
    detector.sample({ ...motion, force: 6, lateral: first }, 0);
    detector.sample({ ...motion, force: 11, lateral: 11 }, age);
    detector.flush();
    assert.equal(recorded.length, 1);
    assert.equal(recorded[0]!.across! > 0.4, right);
  }
});

test("a small intentional lean and a sideways sweep cannot be redirected by timing", () => {
  for (const sign of [-1, 1]) {
    const grip = calibrateGrip(0, 90, 0);
    const pose = grip(-90 * sign, 78, 90 * sign);
    assert.ok(pose.roll * sign > 0 && Math.abs(pose.tilt) < 0.01);
    for (const side of [-1, 1] as const) {
      const hit = shot({ roll: pose.roll }, side, 0.4, sign * 3);
      assert.ok(hit.x * sign * side > 0);
    }
  }
});

test("subtle aim survives an early or late return from either side", () => {
  for (const side of [-1, 1] as const) for (const sign of [-1, 1]) {
    for (const timing of [-0.16, 0.47]) for (const lane of [-3, 3]) {
      for (const input of [{ roll: sign * 0.2 }, { across: sign * 0.2 }]) {
        const result = shot(input, side, timing, lane);
        assert.ok(result.x * side * sign > 0.3);
      }
    }
  }
});

test("five phone strokes fly differently and are playable at every AI and online pace from both ends", () => {
  const cases = [
    ["Drive", 0, -10, 0], ["Topspin", 0, -10, 6.5],
    ["Slice", 0, -6, -10], ["Lob", 0, -3, 13], ["Smash", 0, -15, 0],
  ] as const;
  for (const { speed } of Object.values(tempo)) for (const side of [-1, 1] as const) {
    const stats = new Map<string, { apex: number; pace: number; spin: number; rebound: number; depth: number }>();
    for (const [name, x, z, y] of cases) {
      const m = readMotion({ acceleration: { x, y, z } } as DeviceMotionEvent, Math.PI / 2, 0, name === "Smash" ? 0.14 : 0, 0)!;
      const s = strokeFromPeak(m, m);
      assert.equal(shotShape(s).name, name);
      const b = { ...gameStateRef.current.ball, x: 0, y: 1, z: side * 11.5 };
      const receiver = side === 1 ? -1 : 1;
      hitBall(b, side, s, 0.075, false, speed);
      assert.ok(intercept(b, receiver, false, speed), name + " at " + speed);
      const { spin } = b;
      const pace = Math.hypot(b.vx, b.vy, b.vz);
      let apex = 0;
      for (let i = 0; i < 960; i++) {
        const event = fly(b, step, receiver);
        apex = Math.max(apex, b.y);
        if (!event) continue;
        assert.equal(event, "bounce");
        stats.set(name, { apex, pace, spin, rebound: b.vy, depth: -side * b.z });
        break;
      }
    }
    const drive = stats.get("Drive")!, slice = stats.get("Slice")!;
    assert.ok(stats.get("Topspin")!.spin > drive.spin);
    assert.ok(stats.get("Lob")!.apex > drive.apex + 1.5);
    assert.ok(slice.spin < 0 && slice.depth < drive.depth && slice.rebound < drive.rebound);
    assert.ok(stats.get("Smash")!.pace > drive.pace + 5);
  }
});

test("start gives three full seconds, ignores early strokes and freezes on pause", () => {
  const g = gameStateRef.current;
  for (const role of ["solo", "host"] as const) {
    g.role = role;
    resetMatch();
    g.phase = "waiting";
    startCountdown(g);
    for (let i = 0; i < 720; i++) {
      strike(g, 1, neutral);
      assert.equal(g.phase, "countdown");
      assert.equal(g.rally, 0);
      assert.equal(swingGuide(g), null);
      if (i === 275) {
        g.phase = "paused";
        const held = g.startIn;
        for (let n = 0; n < 150; n++) advance(g, 1 / 60);
        assert.equal(g.startIn, held);
        g.phase = "countdown";
      }
      advance(g, step);
    }
    assert.equal(g.phase, "ready");
    assert.equal(g.startIn, 0);
    strike(g, 1, neutral);
    assert.equal(g.rally, 1);
    assert.equal(swingGuide(g), null);
  }
});

test("phone motion is live only for practice, our serve or our next playable return", () => {
  const g = gameStateRef.current;
  for (const role of ["solo", "host", "guest"] as const) {
    g.role = role;
    g.difficulty = "club";
    resetMatch();
    g.server = 1;
    assert.ok(motionWindow(g));
    for (const phase of ["waiting", "countdown", "paused", "point", "over"] as const) {
      g.phase = phase;
      assert.ok(!motionWindow(g));
    }
    g.phase = "ready";
    g.server = -1;
    assert.ok(!motionWindow(g));
    g.phase = "rally";
    g.eta = 0.1;
    g.lastHit = 1;
    assert.ok(!motionWindow(g));
    g.lastHit = -1;
    g.eta = Infinity;
    assert.ok(!motionWindow(g));
    const early = (role === "solo" ? tempo.club : tempo.online).early;
    g.eta = early + 0.15;
    assert.ok(!motionWindow(g, 0.02));
    g.eta = early + 0.11;
    assert.ok(motionWindow(g, 0.02) && !motionWindow(g));
    g.eta = early + 0.01;
    assert.ok(motionWindow(g) && !canSwing(g));
    g.eta = 0.1;
    assert.ok(motionWindow(g));
    strike(g, 1, neutral);
    assert.ok(!motionWindow(g));
    g.pending = null;
    g.eta = -0.18;
    assert.ok(!motionWindow(g));
  }
  g.role = "demo";
  assert.ok(!motionWindow(g));
  g.onPractice = () => {};
  assert.ok(motionWindow(g));
  g.onPractice = undefined;
});

test("the right-side timer opens on the same frame as contact and disappears on input and faults", () => {
  const g = gameStateRef.current;
  for (const difficulty of ["rookie", "club", "pro", "elite", "online"] as const) {
    g.role = difficulty === "online" ? "host" : "solo";
    g.difficulty = difficulty === "online" ? "club" : difficulty;
    for (const power of [0.55, 0.9]) {
      resetMatch();
      g.server = -1;
      strike(g, -1, { ...neutral, power });
      const window = tempo[difficulty];
      const early = window.early * (power >= 0.8 ? 0.96 : 1);
      const guide = swingGuide(g)!;
      assert.ok(!guide.open && Math.abs(guide.seconds - (g.eta - early)) < 0.001);
      assert.equal(guide.windowMs, Math.round((early + Math.min(window.late, g.reachLimit + 0.07)) * 1000));
      assert.ok(g.reachLimit <= window.late);
      for (let i = 0; i < 500 && !canSwing(g); i++) {
        assert.equal(swingGuide(g)?.open, false);
        advance(g, step);
      }
      assert.ok(swingGuide(g)?.open && canSwing(g));
      strike(g, 1, neutral);
      assert.equal(swingGuide(g), null);
      assert.equal(canSwing(g), false);
      for (let i = 0; i < 150 && g.lastHit === -1; i++) advance(g, step);
      assert.equal(g.rally, 2);
    }
    resetMatch();
    g.server = -1;
    strike(g, -1, { ...neutral, roll: 1, across: 1 });
    assert.equal(swingGuide(g), null);
  }
});

test("Motion previews use the actual flight and leave the match untouched", () => {
  const g = gameStateRef.current;
  const before = { ...g.ball };
  for (const { speed } of Object.values(tempo)) {
    for (const [name, example] of Object.entries(examples)) {
      for (const lane of [-1, 0, 1]) {
        const input = { ...example, roll: lane * 0.8 };
        const trace = traceStroke(input, speed);
        assert.equal(trace.name, name);
        assert.equal(trace.lane, lane);
        assert.equal(trace.result, "bounce", name + " at " + speed);
        const ball = { ...g.ball, x: 0, y: 1, z: 11.5 };
        hitBall(ball, 1, input, 0.075, false, speed);
        assert.equal(trace.kmh, Math.round(Math.hypot(ball.vx, ball.vy, ball.vz) * 3.6));
        for (let i = 0; i < 960 && !fly(ball, step, -1); i++) {}
        const { x, y, z } = ball;
        assert.deepEqual(trace.path[trace.path.length - 1], { x, y, z });
      }
    }
  }
  assert.equal(traceStroke({ ...neutral, power: 1 }, 1).result, "Long");
  assert.equal(traceStroke({ ...neutral, roll: -1, across: -1 }, 1).result, "Wide");
  assert.deepEqual(g.ball, before);
});

test("an anticipated swing just before green queues exactly one return at every pace", () => {
  const g = gameStateRef.current;
  for (const level of ["rookie", "club", "pro", "elite", "online"] as const) {
    g.role = level === "online" ? "host" : "solo";
    g.difficulty = level === "online" ? "club" : level;
    resetMatch();
    g.server = -1;
    strike(g, -1, { ...neutral, power: 0.9 });
    const detector = swingDetector(racketControls(input => {
      if (motionWindow(g)) strike(g, 1, input);
    }).motion);
    const opening = swingGuide(g)!.seconds;
    const start = opening - 0.125;
    assert.ok(start > 0);
    const began = g.time;
    for (const [i, force] of [9, 11, 12].entries()) {
      while (g.time - began < start + i * 0.016) advance(g, step);
      detector.sample({ ...motion, forward: force, force }, g.time * 1000, motionWindow(g, 0.035));
    }
    advance(g, 0.01);
    assert.equal(swingGuide(g)?.open, false);
    detector.flush();
    assert.ok(g.pending && g.pending !== "miss", level);
    assert.equal(swingGuide(g), null);
    strike(g, 1, examples.Lob);
    for (let i = 0; i < 200 && g.lastHit === -1; i++) advance(g, step);
    assert.equal(g.rally, 2);
    assert.equal(g.myShot, "Drive");
  }
});

test("late input uses the last reachable position, never a different ball or an impossible contact", () => {
  const g = gameStateRef.current;
  g.role = "host";
  for (const side of [-1, 1] as const) {
    resetMatch();
    g.server = side;
    strike(g, side, { ...neutral, power: 0.9 });
    const receiver = side === 1 ? -1 : 1;
    while (g.eta > -0.09) advance(g, step);
    const { x, y, z } = g.lastReach;
    assert.ok(Math.abs(g.ball.z - z) > 0.1);
    assert.ok(canSwing(g));
    strike(g, receiver, neutral);
    advance(g, step);
    assert.equal(g.rally, 2);
    assert.deepEqual([g.ball.x, g.ball.y, g.ball.z], [x, y, z]);
    assert.equal(g.lastReach.eta, Infinity);
    g.reachLimit = -1;
    assert.equal(canSwing(g), false);
    assert.equal(swingGuide(g), null);
    assert.equal(motionWindow(g), false);
  }
});

test("late green-cue phone swings can still reach the ball after capture and transmission", () => {
  const g = gameStateRef.current;
  const delay = 0.055;
  let reachLimited = 0;
  for (const difficulty of ["rookie", "club", "pro", "elite", "online"] as const) {
    g.role = difficulty === "online" ? "host" : "solo";
    g.difficulty = difficulty === "online" ? "club" : difficulty;
    for (const [name, shot] of Object.entries(examples)) for (const roll of [-0.7, 0, 0.7]) {
      for (const power of [0.28, 0.65, 0.94]) {
        resetMatch();
        g.server = -1;
        strike(g, -1, { ...neutral, power, roll });
        const guide = swingGuide(g, delay)!;
        if (g.reachLimit < tempo[difficulty].late) reachLimited++;
        assert.equal(guide.windowMs, swingGuide(g)!.windowMs - 55);
        const cueTime = guide.seconds + 0.9 * guide.windowMs / 1000;
        for (let time = 0; time < cueTime; time += step) advance(g, step);
        assert.equal(swingGuide(g, delay)?.open, true);
        for (let time = 0; time < delay; time += step) advance(g, step);
        assert.ok(canSwing(g), difficulty + " / " + name);
        strike(g, 1, shot);
        for (let n = 0; n < 120 && g.rally === 1; n++) advance(g, step);
        assert.equal(g.rally, 2, difficulty + " / " + name);
        assert.equal(g.myShot, name);
      }
    }
  }
  assert.ok(reachLimited > 0);
});
