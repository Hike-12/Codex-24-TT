import { useCallback, useEffect, useRef, useState } from "react";
import type { Stroke } from "@/lib/gameRef";
import { readMotion, swingDetector, wristAngle } from "@/lib/swing";
import { playStroke } from "@/lib/peerManager";

type PermissionAPI = { requestPermission?: () => Promise<PermissionState> };
type Mode = "pointer" | "calibrating" | "gyro" | "unavailable";

export function useGyroPaddle(onSwing: (shot: Stroke) => void = playStroke) {
  const [mode, setMode] = useState<Mode>("pointer");
  const active = useRef(false);
  const cleanup = useRef(() => {});
  const request = useRef(0);

  const disable = useCallback(() => {
    request.current++;
    cleanup.current();
    active.current = false;
    setMode("pointer");
  }, []);

  useEffect(() => () => {
    request.current++;
    cleanup.current();
  }, []);

  async function calibrate() {
    disable();
    const id = request.current;
    setMode("calibrating");
    try {
      const orientation = window.DeviceOrientationEvent as PermissionAPI | undefined;
      const motion = window.DeviceMotionEvent as PermissionAPI | undefined;
      // iOS requires both calls to start inside the original tap.
      const [pose, rate] = await Promise.all([
        orientation?.requestPermission?.().catch(() => "denied"),
        motion?.requestPermission?.().catch(() => "denied"),
      ]);
      if (id !== request.current) return;
      if (!motion || rate === "denied") return setMode("unavailable");

      let neutral: { beta: number; gamma: number } | undefined;
      const detector = swingDetector(onSwing);
      let roll = 0, tilt = 0, timer = 0;
      let pitch = Math.PI / 2, bank = 0;
      function orient(e: DeviceOrientationEvent) {
        if (e.beta === null || e.gamma === null) return;
        if (!Number.isFinite(e.beta) || !Number.isFinite(e.gamma)) return;
        pitch = e.beta * Math.PI / 180;
        bank = e.gamma * Math.PI / 180;
        neutral ??= { beta: e.beta, gamma: e.gamma };
        roll = wristAngle(e.gamma - neutral.gamma);
        tilt = wristAngle(neutral.beta - e.beta);
      }
      function sample(e: DeviceMotionEvent) {
        const motion = readMotion(e, pitch, bank, tilt, roll);
        if (!motion) return;
        if (!active.current) {
          active.current = true;
          setMode("gyro");
        }
        window.clearTimeout(timer);
        if (detector.sample(motion, performance.now())) {
          timer = window.setTimeout(detector.flush, 20);
        }
      }
      if (pose !== "denied") window.addEventListener("deviceorientation", orient);
      window.addEventListener("devicemotion", sample);
      const timeout = window.setTimeout(() => {
        if (!active.current) {
          cleanup.current();
          setMode("unavailable");
        }
      }, 1500);
      cleanup.current = () => {
        window.clearTimeout(timeout);
        window.clearTimeout(timer);
        window.removeEventListener("deviceorientation", orient);
        window.removeEventListener("devicemotion", sample);
      };
    } catch {
      if (id === request.current) setMode("unavailable");
    }
  }
  return { mode, active, calibrate, disable };
}
