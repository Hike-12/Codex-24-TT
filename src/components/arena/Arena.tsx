import { Canvas, useFrame } from "@react-three/fiber";
import { Bloom, EffectComposer } from "@react-three/postprocessing";
import { memo, useRef } from "react";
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
  const previous = useRef("");
  const effect = useRef(0);
  useFrame(({ gl }, dt) => {
    const g = gameStateRef.current;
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
    if (gl.info.render.frame === 1) gl.domElement.dataset.ready = "true";
  }, -1);
  return null;
}

export default memo(function Arena({ onPhase }: Props) {
  return (
    <Canvas dpr={[1, 2]} gl={{ antialias: false, powerPreference: "high-performance", toneMapping: NoToneMapping }}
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
