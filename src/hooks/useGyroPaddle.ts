import { useCallback, useEffect, useRef, useState } from "react";
import { Euler, MathUtils, Quaternion, Vector3 } from "three";
import { armSmash, clamp, gameStateRef } from "@/lib/gameRef";

type PermissionAPI = { requestPermission?: () => Promise<PermissionState> };
type Mode = "pointer" | "calibrating" | "gyro" | "unavailable";

export function useGyroPaddle(onSwing?: () => void) {
  const [mode, setMode] = useState<Mode>("pointer");
  const active = useRef(false);
  const neutral = useRef<Quaternion | null>(null);
  const motionOnly = useRef(false);
  const request = useRef(0);

  const disable = useCallback(() => {
    request.current++;
    active.current = false;
    neutral.current = null;
    motionOnly.current = false;
    Object.assign(gameStateRef.current.playerPaddle, { target: 0, tilt: 0, height: 0, depth: 0, swingSpeed: 0 });
    setMode("pointer");
  }, []);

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
    let useLean = false;
    let lastFlick = -Infinity;
    let lastMotion = 0;
    let lateral = 0, vertical = 0;
    let angle = 0, cos = 1, sin = 0;
    function updatePaddle() {
      const paddle = gameStateRef.current.playerPaddle;
      // About 15 degrees from the calibrated grip reaches either sideline.
      paddle.target = clamp(lateral * (onSwing ? 3.1 : 2.4) + offset.x, -0.82, 0.82);
      paddle.tilt = clamp(vertical / 0.46, -1, 1);
      if (!onSwing) return;
      paddle.height = clamp(vertical * 0.38 + offset.y, -0.11, 0.24);
      paddle.depth = clamp(offset.z, -0.23, 0.16);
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
        useLean = false;
        angle = rotation;
        cos = Math.cos(angle * rad);
        sin = Math.sin(angle * rad);
        setMode("gyro");
      }
      pose.premultiply(neutral.current);
      // Shortest relative rotation, expressed in screen axes. The screen normal
      // alone cannot see the top edge leaning left or right in an upright grip.
      const { x, y, z, w } = pose;
      const length = Math.hypot(x, y, z);
      const scale = length < 1e-6 ? 0 : 2 * Math.atan2(length, Math.abs(w)) / length * Math.sign(w);
      const turn = (x * sin + y * cos) * scale;
      const lean = -z * scale;
      // A diagonal grip can straddle both axes. Keep the dominant gesture
      // until the other is clearly stronger, so noise cannot flip aim.
      if (Math.abs(lean) > Math.abs(turn) * 1.3) useLean = true;
      if (Math.abs(turn) > Math.abs(lean) * 1.3) useLean = false;
      lateral = useLean ? lean : turn;
      vertical = (x * cos - y * sin) * scale;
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
      if (!neutral.current || a?.z == null) return;
      // Integrate only short, gravity-free strokes in the calibrated frame.
      // Damping returns the estimate to neutral instead of accumulating drift.
      const dt = lastMotion ? clamp((event.timeStamp - lastMotion) / 1000, 0, 0.05) : 1 / 60;
      lastMotion = event.timeStamp;
      acceleration.set(a.x ?? 0, a.y ?? 0, a.z).applyQuaternion(pose);
      const { x, y } = acceleration;
      acceleration.x = x * cos - y * sin;
      acceleration.y = y * cos + x * sin;
      if (onSwing) {
        velocity.multiplyScalar(Math.exp(-5 * dt)).addScaledVector(acceleration, dt).clampLength(0, 3);
        offset.multiplyScalar(Math.exp(-4 * dt)).addScaledVector(velocity, dt * 2);
        offset.x += velocity.x * dt * 2;
        offset.clampLength(0, 0.4);
        updatePaddle();
      }
      if (acceleration.z > (onSwing ? -4 : -6) || event.timeStamp - lastFlick < 260) return;
      lastFlick = event.timeStamp;
      (onSwing ?? armSmash)();
    }
    window.addEventListener("deviceorientation", orient);
    window.addEventListener("devicemotion", move);
    return () => {
      request.current++;
      window.removeEventListener("deviceorientation", orient);
      window.removeEventListener("devicemotion", move);
    };
  }, [onSwing]);

  return { mode, calibrate, disable, active };
}
