import { useEffect, useState } from "react";
import { gameStateRef } from "@/lib/gameRef";
import { inputDelay } from "@/lib/peerManager";
import { swingGuide } from "@/lib/physics";

// Keep clock updates local to the readout. The simulation owns the time,
// so a paused match or a late network update can't leave a timer running.
function readClock(localMotion: boolean) {
  const g = gameStateRef.current;
  if (g.phase === "countdown") return Math.max(1, Math.ceil(g.startIn - 1e-6));
  const guide = swingGuide(g, inputDelay(localMotion));
  if (!guide) return null;
  return { ...guide, seconds: Math.ceil(guide.seconds * 50) / 50 };
}

export function MatchClock({ localMotion }: { localMotion: boolean }) {
  const [clock, setClock] = useState(() => readClock(localMotion));
  useEffect(() => {
    let frame: number;
    let last = readClock(localMotion);
    setClock(last);
    function tick() {
      const next = readClock(localMotion);
      if (last !== next && (!last || !next || typeof last === "number" || typeof next === "number" ||
        last.open !== next.open || last.seconds !== next.seconds || last.windowMs !== next.windowMs)) {
        setClock(next);
        last = next;
      }
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [localMotion]);

  if (clock === null) return null;
  if (typeof clock === "number") return (
    <div className="start-clock card" role="timer" aria-label="Match starts in">
      Get ready<b key={clock}>{clock}</b>
      <div aria-hidden="true">{[1, 2, 3].map(n => <i key={n} data-lit={n <= clock} />)}</div>
    </div>
  );
  return (
    <aside className="swing-guide card" role="timer" aria-label="Return timing" data-open={clock.open}>
      <span>{clock.open ? "Swing" : "Swing in"}</span>
      <b>{clock.seconds.toFixed(2)}<small> s</small></b>
      <span>{clock.open ? "left to hit" : clock.windowMs + " ms window"}</span>
    </aside>
  );
}
