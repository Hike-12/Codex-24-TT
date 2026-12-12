import { useCallback, useEffect, useRef, useState } from "react";
import { gameStateRef, type ShotInput } from "@/lib/gameRef";
import { racketControls } from "@/lib/racket";
import { calibrateGrip, peakWindowMs, readMotion, sensitivityRange, swingDetector, wristHistory } from "@/lib/swing";
import { playMotion } from "@/lib/peerManager";
import { motionWindow } from "@/lib/physics";

type PermissionAPI = { requestPermission?: () => Promise<PermissionState> };
type Mode = "pointer" | "calibrating" | "gyro" | "unavailable";
const sensitivityKey = "spin-sensitivity";

const listenLocally = () => motionWindow(gameStateRef.current, peakWindowMs / 1000);

export function useGyroPaddle(onSwing: (input: ShotInput) => void = playMotion, listening = listenLocally) {
  const [controls] = useState(() => racketControls(onSwing));
  const [mode, setMode] = useState<Mode>("pointer");
  const [sensitivity, setSensitivity] = useState(100);
  // The calibrated listener stays mounted while the player adjusts the slider.
  const gain = useRef(1);
  const active = useRef(false);
  const cleanup = useRef(() => {});
  const recenter = useRef(() => {});
  const request = useRef(0);

  const applySensitivity = useCallback((value: number) => {
    gain.current = value / 100;
    setSensitivity(value);
  }, []);

  useEffect(() => {
    function restore() {
      try {
        const value = Number(localStorage.getItem(sensitivityKey));
        const { min, max, step } = sensitivityRange;
        applySensitivity(value >= min && value <= max && value % step === 0 ? value : 100);
      } catch { /* Private browsing can disable storage. */ }
    }
    function sync(event: StorageEvent) {
      if (event.key === sensitivityKey || event.key === null) restore();
    }
    restore();
    window.addEventListener("storage", sync);
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener("pageshow", restore);
    };
  }, [applySensitivity]);

  function changeSensitivity(value: number) {
    applySensitivity(value);
    try { localStorage.setItem(sensitivityKey, String(value)); } catch { /* Keep the session setting. */ }
  }

  const disable = useCallback(() => {
    request.current++;
    controls.reset();
    cleanup.current();
    active.current = false;
    setMode("pointer");
  }, [controls]);

  useEffect(() => () => {
    request.current++;
    cleanup.current();
  }, []);

  async function calibrate() {
    if (active.current) {
      recenter.current();
      return;
    }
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

      let grip: ReturnType<typeof calibrateGrip> | undefined;
      let detector = swingDetector(controls.motion);
      let wrist = wristHistory();
      let timer = 0;
      let lastPose: DeviceOrientationEvent | undefined;
      let settleUntil = 0;
      let pitch = Math.PI / 2, bank = 0, turn = 0;
      function orient(e: DeviceOrientationEvent) {
        if (e.beta === null || e.gamma === null) return;
        if (!Number.isFinite(e.beta) || !Number.isFinite(e.gamma)) return;
        lastPose = e;
        const now = performance.now();
        pitch = e.beta * Math.PI / 180;
        bank = e.gamma * Math.PI / 180;
        const yaw = Number.isFinite(e.alpha) ? e.alpha! : 0;
        if (!grip || now < settleUntil) grip = calibrateGrip(yaw, e.beta, e.gamma);
        const pose = grip(yaw, e.beta, e.gamma);
        turn = pose.turn;
        wrist.record(now, pose.roll, pose.tilt);
      }
      recenter.current = () => {
        // A stationary phone may report its final angle just before the tap.
        // Reuse it and accept the next few sensor frames as the grip settles.
        window.clearTimeout(timer);
        controls.reset();
        detector = swingDetector(controls.motion);
        wrist = wristHistory();
        settleUntil = performance.now() + 50;
        if (lastPose) orient(lastPose);
      };
      function sample(e: DeviceMotionEvent) {
        const now = performance.now();
        if (now < settleUntil) return;
        const { tilt, roll } = wrist.before(now);
        const motion = readMotion(e, pitch, bank, tilt, roll, gain.current, turn);
        if (!motion) return;
        if (!active.current) {
          active.current = true;
          setMode("gyro");
        }
        if (detector.sample(motion, now, listening(), gain.current)) {
          window.clearTimeout(timer);
          timer = window.setTimeout(detector.flush, peakWindowMs);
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
        recenter.current = () => {};
        window.clearTimeout(timeout);
        window.clearTimeout(timer);
        window.removeEventListener("deviceorientation", orient);
        window.removeEventListener("devicemotion", sample);
      };
    } catch {
      if (id === request.current) setMode("unavailable");
    }
  }
  return { mode, active, calibrate, disable, sensitivity, changeSensitivity, controls };
}
