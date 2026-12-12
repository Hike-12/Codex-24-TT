import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, EffectComposer } from "@react-three/postprocessing";
import { memo, useEffect, useRef } from "react";
import { NoToneMapping } from "three";
import { gameStateRef } from "@/lib/gameRef";
import { advance } from "@/lib/physics";
import { playImpact } from "@/lib/audio";
import { sendFrame } from "@/lib/multiplayer";
import { BallAndEffects } from "./BallAndEffects";
import { OpponentAvatar, PlayerPaddle } from "./OpponentAvatar";
import TableArena from "./TableArena";

type Props = { onPhase: () => void };

function Simulation({ onPhase }: Props) {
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
  const previous = useRef("");
  const effect = useRef(0);
  const samples = useRef({ seconds: 0, frames: 0 });
  useFrame(({ viewport, setDpr }, dt) => {
    const g = gameStateRef.current;
    // Adjust resolution between rallies so a resize never interrupts a shot.
    const timing = samples.current;
    if (g.phase === "ready" && viewport.dpr > 1 && dt < 0.5) {
      timing.seconds += dt;
      timing.frames++;
      if (timing.seconds >= 1.2) {
        if (timing.frames / timing.seconds < 55) setDpr(Math.max(1, viewport.dpr - 0.5));
        timing.seconds = timing.frames = 0;
      }
    }
    advance(g, dt);
    sendFrame();
    if (effect.current !== g.effect.id) {
      effect.current = g.effect.id;
      playImpact(g.effect.sound, g.effect.speed);
    }
    if (previous.current !== g.phase) {
      previous.current = g.phase;
      onPhase();
    }
  }, -1);
  return null;
}

export default memo(function Arena({ onPhase }: Props) {
  return (
    <Canvas frameloop="never" dpr={[1, 2]} gl={{ antialias: false, powerPreference: "high-performance", toneMapping: NoToneMapping }}
      camera={{ near: 0.05, far: 18 }} fallback={<p>This arena needs WebGL 2. Enable hardware acceleration to play.</p>}>
      <Simulation onPhase={onPhase} />
      <TableArena />
      <OpponentAvatar />
      <PlayerPaddle />
      <BallAndEffects />
      <EffectComposer multisampling={0}>
        <Bloom intensity={0.5} luminanceThreshold={1} mipmapBlur />
      </EffectComposer>
    </Canvas>
  );
});
