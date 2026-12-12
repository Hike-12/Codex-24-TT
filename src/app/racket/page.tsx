"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Crosshair, Smartphone } from "lucide-react";
import { useGyroPaddle } from "@/hooks/useGyroPaddle";
import { leaveRoom, markReady, openRoom, swingRacket } from "@/lib/peerManager";

export default function Racket() {
  const [code, setCode] = useState("");
  const [status, setStatus] = useState<"idle" | "joining" | "connected" | "failed" | "closed">("idle");
  const { mode, calibrate, disable } = useGyroPaddle(swingRacket);

  useEffect(() => {
    const code = new URLSearchParams(location.search).get("code")?.toUpperCase();
    if (code && /^[A-Z0-9]{4}$/.test(code)) setCode(code);
    return () => leaveRoom();
  }, []);

  useEffect(() => {
    if (status === "connected" && mode === "gyro") markReady();
  }, [status, mode]);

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
    setStatus("joining");
    void openRoom(code, (status) => {
      if (status === "waiting") return;
      if (status !== "connected") disable();
      setStatus(status);
    }, () => {}, () => {}, "racket");
  }

  return (
    <main className="overlay">
      <section className="card prompt">
        <Smartphone className="reticle" />
        <h2>SPIN Racket</h2>
        {status === "connected" ? <>
          <p role="status">{mode === "gyro" ? "Watch the laptop. Tilt to aim and flick forward to serve or return the ball." :
            mode === "unavailable" ? "Motion access is unavailable. Allow motion access in your browser, then try again." :
            "Hold your phone comfortably and tap Calibrate."}</p>
          <button className="primary" disabled={mode === "calibrating"} onClick={calibrate}>
            <Crosshair />{mode === "gyro" ? "Recenter" : mode === "calibrating" ? "Hold still" : "Calibrate"}
          </button>
          <button className="text-button" onClick={() => {
            disable();
            leaveRoom();
            setStatus("idle");
          }}>Disconnect</button>
        </> : <>
          {status === "failed" && <p role="alert">Couldn’t pair. Check the code on your laptop and try again.</p>}
          {status === "closed" && <p role="status">Laptop disconnected. Get a new code from your laptop.</p>}
          <form className="racket-form" onSubmit={join}>
            <label htmlFor="pair-code">Laptop pairing code</label>
            <input id="pair-code" autoComplete="off" autoCapitalize="characters" spellCheck={false}
              placeholder="XXXX" value={code} disabled={status === "joining"}
              onChange={event => setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4))} />
            <button className="primary" disabled={code.length !== 4 || status === "joining"}>
              {status === "joining" ? "Pairing" : "Pair with laptop"}
            </button>
          </form>
          {status === "joining" && <button className="text-button" onClick={() => {
            leaveRoom();
            setStatus("idle");
          }}>Cancel</button>}
        </>}
      </section>
    </main>
  );
}
