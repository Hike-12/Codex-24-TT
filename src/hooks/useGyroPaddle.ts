import { useCallback, useEffect, useRef, useState } from "react";
import { Euler, MathUtils, Quaternion, Vector3 } from "three";
import { armSmash, clamp, gameStateRef } from "@/lib/gameRef";

type PermissionAPI = { requestPermission?: () => Promise<PermissionState> };
type Mode = "pointer" | "calibrating" | "gyro" | "unavailable";

export function useGyroPaddle(onSwing = armSmash) {
  const [mode, setMode] = useState<Mode>("pointer");
  const active = useRef(false);
  const neutral = useRef<Quaternion | null>(null);
  const request = useRef(0);

  const disable = useCallback(() => {
    request.current++;
    active.current = false;
    neutral.current = null;
    gameStateRef.current.playerPaddle.tilt = 0;
    setMode("pointer");
  }, []);

  async function calibrate() {
    const id = ++request.current;
    active.current = false;
    neutral.current = null;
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
    let lastFlick = 0;
    let angle = 0;
    function orient({ alpha, beta, gamma }: DeviceOrientationEvent) {
      if (!active.current || beta == null || gamma == null) return;
      const rotation = window.screen.orientation?.angle ?? window.orientation ?? 0;
      const rad = MathUtils.DEG2RAD;
      pose.setFromEuler(euler.set(beta * rad, gamma * rad, (alpha ?? 0) * rad, "ZXY"));
      if (!neutral.current || angle !== rotation) {
        neutral.current = pose.clone().invert();
        angle = rotation;
        setMode("gyro");
      }
      pose.premultiply(neutral.current);
      normal.set(0, 0, 1).applyQuaternion(pose);
      const cos = Math.cos(angle * rad), sin = Math.sin(angle * rad);
      const lateral = normal.x * cos - normal.y * sin;
      const forward = -normal.y * cos - normal.x * sin;
      const paddle = gameStateRef.current.playerPaddle;
      paddle.target = clamp(Math.atan2(lateral, normal.z) * 2.4, -0.82, 0.82);
      paddle.tilt = clamp(Math.atan2(forward, normal.z) / 0.46, -1, 1);
    }
    function flick(event: DeviceMotionEvent) {
      const z = event.acceleration?.z;
      if (!active.current || !neutral.current || z == null || z > -6 || event.timeStamp - lastFlick < 350) return;
      lastFlick = event.timeStamp;
      onSwing();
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
