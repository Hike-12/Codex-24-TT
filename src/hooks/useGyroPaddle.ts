import { useCallback, useEffect, useRef, useState } from "react";
import { Euler, MathUtils, Quaternion, Vector3 } from "three";
import { armSmash, clamp, gameStateRef } from "@/lib/gameRef";

type PermissionAPI = { requestPermission?: () => Promise<PermissionState> };
type Mode = "pointer" | "calibrating" | "gyro" | "unavailable";

export function useGyroPaddle(onSwing?: () => void) {
  const [mode, setMode] = useState<Mode>("pointer");
  const active = useRef(false);
  const neutral = useRef<Quaternion | null>(null);
  const request = useRef(0);

  const disable = useCallback(() => {
    request.current++;
    active.current = false;
    neutral.current = null;
    Object.assign(gameStateRef.current.playerPaddle, { tilt: 0, height: 0, depth: 0, swingSpeed: 0 });
    setMode("pointer");
  }, []);

  async function calibrate() {
    disable();
    const id = request.current;
    setMode("calibrating");
    try {
      if (!window.DeviceOrientationEvent) throw new Error("Orientation unavailable");
      const orientation: PermissionAPI = window.DeviceOrientationEvent as PermissionAPI;
      const motion = window.DeviceMotionEvent as PermissionAPI | undefined;
      // Both calls must start in the original tap's activation window on iOS.
      const permissions = await Promise.all([
        orientation.requestPermission?.(), motion?.requestPermission?.(),
      ]);
      if (id !== request.current) return;
      if (permissions.includes("denied")) throw new Error("Permission denied");
      active.current = true;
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
    const normal = new Vector3();
    const acceleration = new Vector3();
    const velocity = new Vector3();
    const offset = new Vector3();
    let lastFlick = -Infinity;
    let lastMotion = 0;
    let lateral = 0, vertical = 0;
    let angle = 0;
    function updatePaddle() {
      const paddle = gameStateRef.current.playerPaddle;
      paddle.target = clamp(lateral * 2.4 + (onSwing ? offset.x : 0), -0.82, 0.82);
      paddle.tilt = clamp(vertical / 0.46, -1, 1);
      if (!onSwing) return;
      paddle.height = clamp(vertical * 0.38 + offset.y, -0.11, 0.24);
      paddle.depth = clamp(offset.z, -0.23, 0.16);
      paddle.swingSpeed = clamp(-velocity.z, -3, 3);
    }
    function orient({ alpha, beta, gamma }: DeviceOrientationEvent) {
      if (!active.current || beta == null || gamma == null) return;
      const rotation = window.screen.orientation?.angle ?? window.orientation ?? 0;
      const rad = MathUtils.DEG2RAD;
      pose.setFromEuler(euler.set(beta * rad, gamma * rad, (alpha ?? 0) * rad, "ZXY"));
      if (!neutral.current || angle !== rotation) {
        neutral.current = pose.clone().invert();
        velocity.set(0, 0, 0);
        offset.set(0, 0, 0);
        lastMotion = 0;
        angle = rotation;
        setMode("gyro");
      }
      pose.premultiply(neutral.current);
      normal.set(0, 0, 1).applyQuaternion(pose);
      const cos = Math.cos(angle * rad), sin = Math.sin(angle * rad);
      lateral = Math.atan2(normal.x * cos - normal.y * sin, normal.z);
      vertical = Math.atan2(-normal.y * cos - normal.x * sin, normal.z);
      updatePaddle();
    }
    function flick(event: DeviceMotionEvent) {
      const a = event.acceleration;
      if (!active.current || !neutral.current || a?.z == null) return;
      // Integrate only short, gravity-free strokes in the calibrated frame.
      // Damping returns the estimate to neutral instead of accumulating drift.
      const dt = lastMotion ? clamp((event.timeStamp - lastMotion) / 1000, 0, 0.05) : 1 / 60;
      lastMotion = event.timeStamp;
      acceleration.set(a.x ?? 0, a.y ?? 0, a.z).applyQuaternion(pose);
      const cos = Math.cos(angle * MathUtils.DEG2RAD), sin = Math.sin(angle * MathUtils.DEG2RAD);
      const { x, y } = acceleration;
      acceleration.x = x * cos - y * sin;
      acceleration.y = y * cos + x * sin;
      velocity.multiplyScalar(Math.exp(-5 * dt)).addScaledVector(acceleration, dt).clampLength(0, 3);
      offset.multiplyScalar(Math.exp(-3 * dt)).addScaledVector(velocity, dt * 2).clampLength(0, 0.4);
      updatePaddle();
      if (acceleration.z > -6 || event.timeStamp - lastFlick < 350) return;
      lastFlick = event.timeStamp;
      (onSwing ?? armSmash)();
    }
    window.addEventListener("deviceorientation", orient);
    window.addEventListener("devicemotion", flick);
    return () => {
      request.current++;
      window.removeEventListener("deviceorientation", orient);
      window.removeEventListener("devicemotion", flick);
    };
  }, [onSwing]);

  return { mode, calibrate, disable, active };
}
