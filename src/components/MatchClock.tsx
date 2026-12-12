import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { gameStateRef } from "@/lib/gameRef";
import { inputDelay } from "@/lib/peerManager";
import { swingGuide } from "@/lib/physics";

type Props = {
  clockTick: RefObject<(() => void) | null>;
  phase: "countdown" | "rally";
  localMotion: boolean;
};

export function MatchClock({ clockTick, phase, localMotion }: Props) {
  const [count, setCount] = useState(3);
  const panel = useRef<HTMLElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  const hint = useRef<HTMLSpanElement>(null);

  // Run immediately after physics and guest interpolation. During rallies
  // only the changing digits and the open/closed cue need a DOM update.
  useLayoutEffect(() => {
    const g = gameStateRef.current;
    let lastCount = 0;
    function tick() {
      if (phase === "countdown") {
        const seconds = Math.max(1, Math.ceil(g.startIn - 1e-6));
        if (lastCount !== seconds) setCount(seconds);
        lastCount = seconds;
        return;
      }
      const el = panel.current;
      if (!el || !label.current || !time.current || !hint.current) return;
      const guide = swingGuide(g, inputDelay(localMotion));
      if (!guide) {
        if (!el.hidden) {
          el.hidden = true;
          delete el.dataset.open;
        }
        return;
      }
      if (el.hidden) el.hidden = false;
      if (el.dataset.open !== String(guide.open)) {
        el.dataset.open = String(guide.open);
        label.current.textContent = guide.open ? "Swing" : "Swing in";
      }
      const seconds = (Math.ceil(guide.seconds * 100) / 100).toFixed(2);
      const detail = guide.open ? "left to hit" : guide.windowMs + " ms window";
      if (time.current.textContent !== seconds) time.current.textContent = seconds;
      if (hint.current.textContent !== detail) hint.current.textContent = detail;
    }
    tick();
    clockTick.current = tick;
    return () => { clockTick.current = null; };
  }, [clockTick, phase, localMotion]);

  if (phase === "countdown") return (
    <div className="start-clock card" role="timer" aria-label="Match starts in">
      Get ready<b key={count}>{count}</b>
      <div aria-hidden="true">{[1, 2, 3].map(n => <i key={n} data-lit={n <= count} />)}</div>
    </div>
  );
  return (
    <aside ref={panel} className="swing-guide card" role="timer" aria-label="Return timing" hidden>
      <span ref={label} />
      <b><span ref={time} /><small> s</small></b>
      <span ref={hint} />
    </aside>
  );
}
