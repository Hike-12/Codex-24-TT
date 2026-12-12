import { useCallback, useEffect, useRef, useState } from "react";
import { Euler, MathUtils, Quaternion, Vector3 } from "three";
import { armSmash, clamp, gameStateRef } from "@/lib/gameRef";

type PermissionAPI = { requestPermission?: () => Promise<PermissionState> };
type Mode = "pointer" | "calibrating" | "gyro" | "unavailable";

// Suppress sensor noise without a jump at the edge of the neutral zone.
function deadzone(value: number, radius: number) {
  return Math.sign(value) * Math.max(0, Math.abs(value) - radius);
}

export function useGyroPaddle(onSwing?: (reverse?: boolean) => void) {
  const [mode, setMode] = useState<Mode>("pointer");
  const active = useRef(false);
  const neutral = useRef<Quaternion | null>(null);
  const motionOnly = useRef(false);
  const facingCamera = useRef(false);
  const turningPhone = useRef(false);
  const request = useRef(0);

  const disable = useCallback(() => {
    request.current++;
    active.current = false;
    neutral.current = null;
    motionOnly.current = false;
    facingCamera.current = turningPhone.current = false;
    Object.assign(gameStateRef.current.playerPaddle, {
      target: 0, tilt: 0, turn: 0, lean: 0, height: 0, depth: 0, swingSpeed: 0,
    });
    setMode("pointer");
  }, []);

  function faceCamera(action: "show" | "hide" | "lock") {
    turningPhone.current = action === "show";
    facingCamera.current = action !== "hide";
    neutral.current = null;
  }

  async function calibrate() {
    disable();
    const id = request.current;
    setMode("calibrating");
    try {
      const orientation = window.DeviceOrientationEvent as PermissionAPI | undefined;
      const motion = window.DeviceMotionEvent as PermissionAPI | undefined;
      // Both calls must start in the original tap's activation window on iOS.
      const [orientationAccess, motionAccess] = await Promise.all([
        orientation?.requestPermission?.().catch(() => "denied"),
        motion?.requestPermission?.().catch(() => "denied"),
      ]);
      if (id !== request.current) return;
      const hasOrientation = orientation && orientationAccess !== "denied";
      if (!hasOrientation && (!motion || motionAccess === "denied")) throw new Error("Sensors unavailable");
      active.current = true;
      // Some browsers expose orientation but only deliver accelerometer data.
      window.setTimeout(() => {
        if (request.current === id && !neutral.current) motionOnly.current = true;
      }, hasOrientation ? 500 : 0);
      window.setTimeout(() => {
        if (request.current === id && !neutral.current) {
          active.current = false;
          setMode("unavailable");
        }
      }, 2200);
    } catch {
      if (id === request.current) setMode("unavailable");
    }
  }

  useEffect(() => {
    const pose = new Quaternion();
    const euler = new Euler();
    const acceleration = new Vector3();
    const velocity = new Vector3();
    const offset = new Vector3();
    const up = new Vector3();
    const initialUp = new Vector3();
    const right = new Vector3();
    const toward = new Vector3();
    let lastFlick = -Infinity;
    let lastReverse = -Infinity;
    let lastMotion = 0;
    let still = 0;
    let leanGesture = false;
    let turn = 0, lean = 0, vertical = 0;
    let angle = 0, cos = 1, sin = 0;
    function updatePaddle() {
      const paddle = gameStateRef.current.playerPaddle;
      // Opposing components of a diagonal turn used to cancel completely.
      // Keep the same steering axis until the wrist returns near center.
      if (Math.abs(leanGesture ? lean : turn) < 0.025 || turn * lean > 0) {
        leanGesture = Math.abs(lean) > Math.abs(turn);
      }
      const lateral = leanGesture ? lean : turn;
      // About 15 degrees from the calibrated grip reaches either sideline.
      const direction = facingCamera.current ? -1 : 1;
      paddle.target = clamp(direction * lateral * (onSwing ? 3.2 : 2.4) + offset.x + velocity.x * 0.045, -0.82, 0.82);
      paddle.tilt = clamp(vertical / 0.46, -1, 1);
      if (!onSwing) return;
      paddle.turn = clamp(turn, -1, 1);
      paddle.lean = clamp(direction * lean, -1, 1);
      paddle.height = clamp(vertical * 0.38 + offset.y, -0.11, 0.24);
      paddle.depth = clamp(vertical * 0.24 + offset.z + velocity.z * 0.025, -0.23, 0.16);
      paddle.swingSpeed = clamp(-velocity.z, -3, 3);
    }
    function trackPose() {
      const rotation = window.screen.orientation?.angle ?? window.orientation ?? 0;
      const rad = MathUtils.DEG2RAD;
      if (!neutral.current || angle !== rotation) {
        if (motionOnly.current) {
          initialUp.copy(up);
          pose.identity();
        }
        neutral.current = pose.clone().invert();
        velocity.set(0, 0, 0);
        offset.set(0, 0, 0);
        lastMotion = 0;
        still = 0;
        leanGesture = false;
        angle = rotation;
        cos = Math.cos(angle * rad);
        sin = Math.sin(angle * rad);
        // Build table axes in the neutral phone frame. Forward is along the
        // top edge when flat, and through the back when held upright.
        if (!motionOnly.current) initialUp.set(0, 0, 1).applyQuaternion(neutral.current);
        right.set(cos, -sin, 0);
        toward.crossVectors(right, initialUp);
        if (toward.lengthSq() < 0.01) toward.set(0, 0, 1);
        toward.normalize();
        if (facingCamera.current) toward.negate();
        right.crossVectors(initialUp, toward).normalize();
        setMode("gyro");
      }
      pose.premultiply(neutral.current);
      // Shortest relative rotation, expressed in screen axes. The screen normal
      // alone cannot see the top edge leaning left or right in an upright grip.
      const { x, y, z, w } = pose;
      const length = Math.hypot(x, y, z);
      const scale = length < 1e-6 ? 0 : 2 * Math.atan2(length, Math.abs(w)) / length * Math.sign(w);
      const threshold = 0.35 * rad;
      turn = deadzone((x * sin + y * cos) * scale, threshold);
      lean = deadzone(-z * scale, threshold);
      vertical = deadzone((x * cos - y * sin) * scale, threshold);
      updatePaddle();
    }
    function orient({ alpha, beta, gamma }: DeviceOrientationEvent) {
      if (!active.current || beta == null || gamma == null || !Number.isFinite(beta + gamma + (alpha ?? 0))) return;
      if (motionOnly.current && neutral.current) return;
      motionOnly.current = false;
      const rad = MathUtils.DEG2RAD;
      pose.setFromEuler(euler.set(beta * rad, gamma * rad, (alpha ?? 0) * rad, "ZXY"));
      trackPose();
    }
    function move(event: DeviceMotionEvent) {
      if (!active.current) return;
      const a = event.acceleration;
      const total = event.accelerationIncludingGravity;
      if (motionOnly.current && total?.x != null && total.y != null && total.z != null) {
        up.set(total.x - (a?.x ?? 0), total.y - (a?.y ?? 0), total.z - (a?.z ?? 0));
        if (up.lengthSq() > 1) {
          up.normalize();
          if (neutral.current) pose.setFromUnitVectors(up, initialUp);
          trackPose();
        }
      }
      if (!neutral.current || !a || (a.x == null && a.y == null && a.z == null)) return;
      // Stop integration across sensor gaps. At rest zero the velocity, not
      // the position, so finishing a stroke doesn't spring the racket back.
      const gap = (event.timeStamp - lastMotion) / 1000;
      if (gap > 0.15) {
        velocity.set(0, 0, 0);
        offset.set(0, 0, 0);
      }
      const dt = lastMotion && gap <= 0.15 ? clamp(gap, 0, 0.05) : 1 / 60;
      lastMotion = event.timeStamp;
      acceleration.set(a.x ?? 0, a.y ?? 0, a.z ?? 0).applyQuaternion(pose);
      if (!Number.isFinite(acceleration.lengthSq())) return;
      acceleration.set(
        deadzone(acceleration.dot(right), 0.14),
        deadzone(acceleration.dot(initialUp), 0.14),
        deadzone(acceleration.dot(toward), 0.14),
      );
      if (onSwing) {
        still = acceleration.lengthSq() < 0.05 ? still + dt : 0;
        if (still >= 0.08) velocity.set(0, 0, 0);
        else velocity.multiplyScalar(Math.exp(-0.7 * dt)).addScaledVector(acceleration, dt).clampLength(0, 3);
        offset.x = clamp(offset.x + velocity.x * dt * 3, -0.82, 0.82);
        offset.y = clamp(offset.y + velocity.y * dt * 1.6, -0.11, 0.24);
        offset.z = clamp(offset.z + velocity.z * dt * 1.6, -0.23, 0.16);
        updatePaddle();
      }
      const forward = acceleration.z <= (onSwing ? -4 : -6) && velocity.z <= 0;
      const reverse = velocity.z > 0.65 || Math.abs(velocity.x) > 0.95;
      if (turningPhone.current || event.timeStamp - lastFlick < 240) return;
      if (forward) {
        lastFlick = event.timeStamp;
        (onSwing ?? armSmash)();
      } else if (reverse && event.timeStamp - lastReverse > 240) {
        // A backswing must not suppress the forward stroke that follows it.
        lastReverse = event.timeStamp;
        onSwing?.(true);
      }
    }
    window.addEventListener("deviceorientation", orient);
    window.addEventListener("devicemotion", move);
    return () => {
      request.current++;
      window.removeEventListener("deviceorientation", orient);
      window.removeEventListener("devicemotion", move);
    };
  }, [onSwing]);

  return { mode, calibrate, disable, active, faceCamera };
}
