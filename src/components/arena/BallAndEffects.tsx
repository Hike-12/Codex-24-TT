import { Trail } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type ComponentRef } from "react";
import { CanvasTexture, Color, Mesh, MeshBasicMaterial, MeshStandardMaterial } from "three";
import { gameStateRef } from "@/lib/gameRef";

function contactMap() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const c = canvas.getContext("2d")!;
  const gradient = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, "#000000");
  gradient.addColorStop(0.45, "#000000ab");
  gradient.addColorStop(1, "#00000000");
  c.fillStyle = gradient;
  c.fillRect(0, 0, 64, 64);
  return new CanvasTexture(canvas);
}

const taper = (t: number) => t;
const normal = new Color(0.86, 1, 0.05);
const smash = new Color(1, 0.87, 0.02);
const outMark = new Color("#ff6126");
const bounceMark = new Color("#ffffff");

export function BallAndEffects({ firstPerson }: { firstPerson: boolean }) {
  const ball = useRef<Mesh>(null!);
  const shadow = useRef<Mesh>(null!);
  const trail = useRef<ComponentRef<typeof Trail>>(null!);
  const rings = useRef<Mesh[]>([]);
  const texture = useMemo(contactMap, []);
  useEffect(() => () => texture.dispose(), [texture]);
  useFrame(() => {
    const g = gameStateRef.current;
    const b = g.ball;
    const scale = firstPerson ? Math.min(1, 0.36 + Math.abs(g.playerPaddle.z - b.z) * 0.06) : 1;
    ball.current.scale.setScalar(scale);
    const ready = firstPerson && g.server === 1 &&
      (g.phase === "ready" || g.phase === "countdown" || g.phase === "waiting");
    if (ready) ball.current.position.set(g.playerPaddle.x - 0.23 * g.playerPaddle.hand, b.y, g.playerPaddle.z - 0.78);
    else ball.current.position.set(b.x, Math.max(b.y, 0.125 * scale), b.z);
    ball.current.visible = g.phase !== "point" && g.phase !== "over";
    (ball.current.material as MeshStandardMaterial).emissiveIntensity = b.hot ? 0.58 : 0.42;
    shadow.current.position.set(ball.current.position.x, 0.002, ball.current.position.z);
    shadow.current.visible = ball.current.visible;
    shadow.current.scale.setScalar(0.38 + b.y * 0.17);
    (shadow.current.material as MeshBasicMaterial).opacity = 0.78 - b.y * 0.13;
    if (trail.current) {
      trail.current.visible = g.phase === "rally";
      const material = trail.current.material as MeshBasicMaterial;
      material.color.copy(b.hot ? smash : normal);
      material.transparent = true;
      material.opacity = 0.72;
    }
    for (const [i, ring] of g.rings.entries()) {
      const mesh = rings.current[i]!;
      // Leave a small ring at the actual landing spot for a close line call.
      const out = i === g.ringIndex && (g.call === "Long" || g.call === "Wide" || g.call === "Short");
      const duration = out ? 0.64 : 0.34;
      mesh.visible = ring.age < duration;
      if (!mesh.visible) continue;
      mesh.position.set(ring.x, 0.003, ring.z);
      mesh.scale.setScalar(0.08 + (out ? Math.min(0.22, ring.age) : ring.age * 1.52));
      const material = mesh.material as MeshBasicMaterial;
      material.color.copy(out ? outMark : bounceMark);
      material.opacity = out ? Math.min(1, (duration - ring.age) * 5) : 0.88 * (1 - ring.age / duration);
    }
  });
  return (
    <>
      <Trail ref={trail} width={firstPerson ? 0.88 : 2.1} length={1.1} color="#ddff26" attenuation={taper}>
        <mesh ref={ball}>
          <sphereGeometry args={[0.125, 20, 14]} />
          <meshStandardMaterial color="#dcfc0a" emissive="#d9ff00" roughness={0.23} />
        </mesh>
      </Trail>
      <mesh ref={shadow} rotation-x={-Math.PI / 2}>
        <planeGeometry />
        <meshBasicMaterial map={texture} transparent depthWrite={false} />
      </mesh>
      {gameStateRef.current.rings.map((_, i) => (
        <mesh key={i} ref={node => { if (node) rings.current[i] = node; }} rotation-x={-Math.PI / 2}>
          <ringGeometry args={[0.925, 1, 48]} />
          <meshBasicMaterial color="#ffffff" transparent depthWrite={false} />
        </mesh>
      ))}
    </>
  );
}
