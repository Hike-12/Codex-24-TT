import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { memo, useEffect, useRef } from "react";
import { NoToneMapping } from "three";
import { gameStateRef, type View } from "@/lib/gameRef";
import { advance, canSwing } from "@/lib/physics";
import { playImpact, playPoint } from "@/lib/audio";
import { interpolateGuest } from "@/lib/peerManager";
import { BallAndEffects } from "./BallAndEffects";
import { PlayerAvatar } from "./OpponentAvatar";
import TableArena from "./TableArena";

type Props = { onPhase: (swing: boolean) => void; demo: boolean; view: View };

function Simulation({ onPhase }: Pick<Props, "onPhase">) {
  const render = useThree(state => state.advance);
  useEffect(() => {
    const start = performance.now();
    let next = start;
    let frame: number;
    function tick(now: number) {
      frame = requestAnimationFrame(tick);
      if (now < next - 0.5) return;
      render((now - start) / 1000);
      next = Math.max(next + 1000 / 120, now);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [render]);
  const previous = useRef({ phase: "", incoming: false, kmh: 0 });
  const effect = useRef(0);
  const points = useRef(0);
  const samples = useRef({ seconds: 0, frames: 0 });
  useFrame(({ viewport, setDpr }, dt) => {
    const g = gameStateRef.current;
    // Adjust resolution between rallies so a resize never interrupts a shot.
    const timing = samples.current;
    if ((g.phase === "ready" || g.role === "demo") && viewport.dpr > 1 && dt < 0.5) {
      timing.seconds += dt;
      timing.frames++;
      if (timing.seconds >= 1.2) {
        if (timing.frames / timing.seconds < 55) setDpr(Math.max(1, viewport.dpr - 0.5));
        timing.seconds = timing.frames = 0;
      }
    }
    advance(g, dt);
    if (g.role === "guest") interpolateGuest(performance.now());
    if (effect.current !== g.effect.id) {
      effect.current = g.effect.id;
      if (g.role !== "demo") playImpact(g.effect.sound, g.effect.speed, g.shotKmh);
    }
    const score = g.localScore + g.awayScore;
    if (score > points.current && g.role !== "demo") playPoint(g.winner === 1, g.phase === "over", g.rally);
    points.current = score;
    const incoming = g.phase === "rally" && g.lastHit === -1 && canSwing(g);
    // With latency compensation the cue can close before the hit arrives.
    const last = previous.current;
    if (g.role !== "demo" && (last.phase !== g.phase || last.incoming !== incoming || last.kmh !== g.myKmh)) {
      previous.current = { phase: g.phase, incoming, kmh: g.myKmh };
      onPhase(incoming);
    }
  }, -1);
  return null;
}

export default memo(function Arena({ onPhase, demo, view }: Props) {
  return (
    <Canvas shadows="basic" frameloop="never" dpr={[1, 2]} gl={{ antialias: false, powerPreference: "high-performance", toneMapping: NoToneMapping }}
      camera={{ near: 0.05, far: 110 }} fallback={<p>This arena needs WebGL 2. Enable hardware acceleration to play.</p>}>
      <Simulation onPhase={onPhase} />
      <TableArena demo={demo} view={view} />
      <PlayerAvatar side={1} firstPerson={!demo && view === "First person"} />
      <PlayerAvatar side={-1} />
      <BallAndEffects firstPerson={!demo && view === "First person"} />
    </Canvas>
  );
});
