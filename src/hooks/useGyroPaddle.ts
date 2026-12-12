import { useCallback, useEffect, useRef, useState } from "react";
import { clamp, type Stroke } from "@/lib/gameRef";
import { readMotion, strokeFromPeak, type MotionSample } from "@/lib/swing";
import { playStroke } from "@/lib/peerManager";

type PermissionAPI = { requestPermission?: () => Promise<PermissionState> };
type Mode = "pointer" | "calibrating" | "gyro" | "unavailable";
const angle = (delta: number) => clamp(((delta + 540) % 360 - 180) / 38, -1, 1);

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
      let roll = 0, tilt = 0, peak = 0, timer = 0;
      let armed = true, lastSwing = -Infinity;
      let fastest: MotionSample, push: MotionSample;
      let pitch = Math.PI / 2, bank = 0;
      let recent: MotionSample | null = null;
      let recentAt = -Infinity;
      function orient(e: DeviceOrientationEvent) {
        if (e.beta === null || e.gamma === null) return;
        if (!Number.isFinite(e.beta) || !Number.isFinite(e.gamma)) return;
        pitch = e.beta * Math.PI / 180;
        bank = e.gamma * Math.PI / 180;
        neutral ??= { beta: e.beta, gamma: e.gamma };
        roll = angle(e.gamma - neutral.gamma);
        tilt = angle(neutral.beta - e.beta);
      }
      function fire() {
        window.clearTimeout(timer);
        peak = 0;
        armed = false;
        lastSwing = performance.now();
        onSwing(strokeFromPeak(fastest, push));
        recent = null;
      }
      function sample(e: DeviceMotionEvent) {
        const motion = readMotion(e, pitch, bank, tilt, roll);
        if (!motion) return;
        if (!active.current) {
          active.current = true;
          setMode("gyro");
        }
        const speed = Math.hypot(motion.alpha, motion.beta, motion.gamma);
        const now = performance.now();
        if (!peak && speed < 65) armed = true;
        if (!armed || now - lastSwing < 300) return;
        if (!peak) {
          if (speed < 145) {
            recent = motion;
            recentAt = now;
            return;
          }
          // Include the leading acceleration immediately before the wrist flick.
          push = recent && now - recentAt < 45 && recent.force > motion.force ? recent : motion;
          // Capture the peak across a short burst, even on a sparse sensor.
          timer = window.setTimeout(fire, 58);
        } else if (speed < peak * 0.8) return fire();
        if (motion.force > push.force) push = motion;
        if (speed > peak) {
          peak = speed;
          fastest = motion;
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
