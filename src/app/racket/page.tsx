"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Crosshair, Smartphone } from "lucide-react";
import { useGyroPaddle } from "@/hooks/useGyroPaddle";
import { clamp, gameStateRef } from "@/lib/gameRef";
import { leaveRoom, markReady, openRoom, swingRacket } from "@/lib/peerManager";

export default function Racket() {
  const [code, setCode] = useState("");
  const [status, setStatus] = useState<"idle" | "joining" | "connected" | "failed" | "closed">("idle");
  const { mode, calibrate, disable } = useGyroPaddle(swingRacket);
  const drag = useRef({ x: 0, y: 0, moved: false });
  const touch = mode === "unavailable";

  useEffect(() => {
    const code = new URLSearchParams(location.search).get("code")?.toUpperCase();
    if (code && /^[A-Z0-9]{4}$/.test(code)) setCode(code);
    return () => leaveRoom("racket");
  }, []);

  useEffect(() => {
    if (status === "connected" && (mode === "gyro" || touch)) markReady("racket");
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
    setStatus("joining");
    void openRoom(code, (status) => {
      if (status === "waiting") return;
      if (status !== "connected") disable();
      setStatus(status);
    }, () => {}, () => {}, "racket");
  }

  return (
    <main className="overlay" onPointerDown={event => {
      if (status !== "connected" || !event.isPrimary || event.button !== 0) return;
      if ((event.target as Element).closest("button:not(.swing)")) return;
      if (mode === "gyro" || (touch && !(event.target as Element).closest(".touch-pad"))) swingRacket();
    }}>
      <section className="card prompt">
        <Smartphone className="reticle" />
        <h2>SPIN Racket</h2>
        {status === "connected" ? <>
          <p role="status">{mode === "gyro" ? "Tilt the top of your phone left or right to aim. Swing forward or tap anywhere to hit." :
            touch ? "Motion unavailable. Drag to aim and tap anywhere to hit." :
            "Hold your phone still in a comfortable position."}</p>
          {(touch || mode === "gyro") && <button className={touch ? "secondary swing touch-pad" : "secondary swing"}
            onPointerDown={event => {
              drag.current = { x: event.clientX, y: event.clientY, moved: false };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={event => {
              if (!touch || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
              const start = drag.current;
              if (!start.moved && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 6) return;
              start.moved = true;
              const rect = event.currentTarget.getBoundingClientRect();
              const paddle = gameStateRef.current.playerPaddle;
              paddle.target = clamp(((event.clientX - rect.left) / rect.width - 0.5) * 1.8, -0.82, 0.82);
              paddle.tilt = clamp(1 - (event.clientY - rect.top) * 2 / rect.height, -1, 1);
              paddle.height = paddle.tilt * 0.11;
            }}
            onClick={event => {
              if (!event.detail || (touch && !drag.current.moved)) swingRacket();
            }}>Tap to serve or smash</button>}
          <button className="primary" disabled={mode === "calibrating"} onClick={calibrate}>
            <Crosshair />{mode === "gyro" ? "Recenter" : mode === "calibrating" ? "Hold still" : "Calibrate"}
          </button>
          <button className="text-button" onClick={() => {
            disable();
            leaveRoom("racket");
            setStatus("idle");
          }}>Disconnect</button>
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
