"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Crosshair, Pause, Smartphone } from "lucide-react";
import { SensitivityControl } from "@/components/SensitivityControl";
import { StaminaBar } from "@/components/StaminaBar";
import { useGyroPaddle } from "@/hooks/useGyroPaddle";
import { fullStamina, smashCost } from "@/lib/gameRef";
import { leaveRoom, markReady, openRoom, pauseFromRacket, racketListening, swingRacket } from "@/lib/peerManager";

export default function Racket() {
  const [code, setCode] = useState("");
  const [stamina, setStamina] = useState(fullStamina);
  const [status, setStatus] = useState<"idle" | "joining" | "connected" | "failed" | "closed">("idle");
  const { mode, calibrate, disable, sensitivity, changeSensitivity, controls } = useGyroPaddle(swingRacket, racketListening);
  const drag = useRef<{ x: number; y: number; time: number } | null>(null);
  const touch = mode === "unavailable";
  const ready = status === "connected" && (mode === "gyro" || touch);

  useEffect(() => {
    const code = new URLSearchParams(location.search).get("code")?.toUpperCase();
    if (code && /^[A-Z0-9]{4}$/.test(code)) setCode(code);
    return () => leaveRoom("racket");
  }, []);

  useEffect(() => {
    if (status === "connected" && (mode === "gyro" || touch)) markReady("racket", mode === "gyro");
  }, [status, mode, touch]);

  useEffect(() => {
    if (status !== "connected" || !navigator.wakeLock) return;
    let lock: WakeLockSentinel | undefined;
    let active = true;
    async function keepAwake() {
      if (document.hidden || (lock && !lock.released)) return;
      try {
        const next = await navigator.wakeLock.request("screen");
        if (active) lock = next;
        else await next.release();
      } catch {
        // Some browsers or battery settings prevent a screen wake lock.
      }
    }
    void keepAwake();
    document.addEventListener("visibilitychange", keepAwake);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", keepAwake);
      void lock?.release();
    };
  }, [status]);

  function join(event: FormEvent) {
    event.preventDefault();
    if (code.length !== 4) return;
    void calibrate();
    setStamina(fullStamina);
    setStatus("joining");
    void openRoom(code, (status) => {
      if (status === "waiting") return;
      if (status !== "connected") disable();
      setStatus(status);
    }, () => {}, () => {}, "racket", setStamina);
  }

  return (
    <main className="overlay controller" onPointerDown={event => {
      if (!ready || !event.isPrimary || event.button !== 0) return;
      if ((event.target as Element).closest("button:not(.swing), .sensitivity")) return;
      const time = performance.now();
      controls.press(time);
      // A motion player can commit on finger-down. Only the swipe fallback
      // needs to wait for finger-up to distinguish movement from a tap.
      if (!touch) return controls.tap(time);
      drag.current = { x: event.clientX, y: event.clientY, time };
      event.currentTarget.setPointerCapture(event.pointerId);
    }} onPointerCancel={() => { drag.current = null; }} onPointerUp={event => {
      const start = drag.current;
      if (!start || !ready || !event.isPrimary) return;
      drag.current = null;
      const x = event.clientX - start.x, y = start.y - event.clientY;
      const now = performance.now();
      controls.swipe(x, y, now - start.time, sensitivity / 100, now);
    }}>
      <section className="card prompt">
        <Smartphone className="reticle" />
        <h2>SPIN Racket</h2>
        {status === "connected" ? <>
          <p role="status">{mode === "gyro" ? "Keep the screen facing you. Reset your grip between shots. Swing when the timer turns lime." :
            touch ? "Swipe left or right to aim, up for a lob or down for a low shot." :
            "Hold your phone still in your starting position."}</p>
          {ready && <button className="secondary swing touch-pad"
            onClick={event => {
              if (event.detail) return;
              const now = performance.now();
              controls.press(now);
              controls.tap(now);
            }}>
            <span>{touch ? "Swipe to swing" : "Racket ready"}</span>
            {stamina < smashCost ? (stamina ? "One more return to recharge" : "Two returns to recharge") :
              touch ? "Swipe sideways, then tap to smash" : "Swing level, then tap to smash"}
            <small>Tap to serve</small>
          </button>}
          {ready && <StaminaBar value={stamina} />}
          <SensitivityControl value={sensitivity} onChange={changeSensitivity} />
          <button className="primary" disabled={mode === "calibrating"} onClick={calibrate}>
            <Crosshair />{mode === "gyro" ? "Recenter" : mode === "calibrating" ? "Hold still" : "Calibrate"}
          </button>
          <div className="racket-actions">
            <button type="button" className="text-button" disabled={!ready} onClick={() => {
              controls.reset();
              pauseFromRacket();
            }}>
              <Pause aria-hidden="true" />Pause
            </button>
            <button type="button" className="text-button" onClick={() => {
              disable();
              leaveRoom("racket");
              setStatus("idle");
            }}>Disconnect</button>
          </div>
        </> : <>
          {status === "failed" && <p role="alert">Couldn’t pair. Check the code on your laptop and try again.</p>}
          {status === "closed" && <p role="status">Laptop disconnected. Get a new code from your laptop.</p>}
          <form className="racket-form" onSubmit={join}>
            <p>Hold your phone in your starting position and allow motion access when prompted.</p>
            <label htmlFor="pair-code">Laptop pairing code</label>
            <input id="pair-code" autoComplete="off" autoCapitalize="characters" spellCheck={false}
              placeholder="XXXX" value={code} disabled={status === "joining"}
              onChange={event => setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4))} />
            <button className="primary" disabled={code.length !== 4 || status === "joining"}>
              {status === "joining" ? "Pairing" : "Pair with laptop"}
            </button>
          </form>
          <SensitivityControl value={sensitivity} onChange={changeSensitivity} />
          {status === "joining" && <button className="text-button" onClick={() => {
            disable();
            leaveRoom("racket");
            setStatus("idle");
          }}>Cancel</button>}
        </>}
      </section>
    </main>
  );
}
