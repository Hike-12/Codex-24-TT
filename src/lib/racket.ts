import { shotShape } from "./flight";
import { clamp, maxDrivePower, minBoostPower, type ShotInput, type Stroke } from "./gameRef";

const boostWindowMs = 420;

// Send the return immediately. A later tap can upgrade that same drive
// until contact, but cannot take a second swing or aim on the player's behalf.
export function racketControls(send: (input: ShotInput) => void) {
  let sequence = 0;
  let moveAt = -Infinity, pressedAt = -Infinity, tappedAt = -Infinity;
  let available = 0;

  function reset() {
    available = 0;
    moveAt = pressedAt = tappedAt = -Infinity;
  }

  function press(at: number) {
    pressedAt = at;
  }

  function boost(at: number) {
    if (!available || pressedAt <= moveAt || at - moveAt > boostWindowMs) return false;
    send({ boost: available });
    available = 0;
    return true;
  }

  function tap(at: number) {
    tappedAt = at;
    if (!boost(at)) send("tap");
  }

  function move(raw: Stroke, at: number, deliberate: boolean) {
    // Keep the full range of softer strokes, with headroom for a smash.
    const power = raw.power <= 0.6 ? raw.power : 0.6 + (raw.power - 0.6) * (maxDrivePower - 0.6) / 0.4;
    const shot = { ...raw, power };
    moveAt = at;
    available = 0;
    if (deliberate && power >= minBoostPower && shotShape(shot).name === "Drive") {
      available = ++sequence;
      shot.motionId = available;
    }
    send(shot);
    // The finger can land and lift inside the 35 ms sensor capture window.
    if (tappedAt >= pressedAt) boost(tappedAt);
  }

  function motion(raw: Stroke, at: number, deliberate: boolean, turning = false) {
    // A tap can knock the accelerometer. Independent, sustained rotation
    // still earns a normal return, never a simultaneous tap-to-smash.
    if (at >= pressedAt - 10 && at < pressedAt + 95) {
      if (turning) move(raw, at, false);
      return;
    }
    move(raw, at, deliberate);
  }

  function swipe(x: number, y: number, duration: number, gain: number, at: number) {
    const distance = Math.hypot(x, y);
    if (distance < 10) return tap(at);
    move({
      hand: x < 0 ? -1 : 1,
      power: clamp(distance * gain / Math.max(90, duration * 1.3), 0.15, 1),
      roll: clamp(x * gain / 200, -1, 1), tilt: 0,
      across: clamp(x / distance * 0.42 * gain, -1, 1), lift: clamp(y * gain / 180, -1, 1),
    }, at, distance >= 40);
  }

  return { motion, press, tap, swipe, reset };
}
