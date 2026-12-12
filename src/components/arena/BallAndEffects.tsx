import { Trail } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type ComponentRef } from "react";
import { CanvasTexture, Color, Mesh, MeshBasicMaterial, MeshStandardMaterial } from "three";
import { gameStateRef, halfLength, halfWidth, radius, tableSurface } from "@/lib/gameRef";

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

const taper = (t: number) => t * t;
const normal = new Color(1.3, 0.55, 0.08);
const smash = new Color(2.8, 0.065, 0.02);

export function BallAndEffects() {
  const ball = useRef<Mesh>(null!);
  const shadow = useRef<Mesh>(null!);
  const trail = useRef<ComponentRef<typeof Trail>>(null!);
  const rings = useRef<Mesh[]>([]);
  const texture = useMemo(contactMap, []);
  useEffect(() => () => texture.dispose(), [texture]);
  useFrame(() => {
    const g = gameStateRef.current;
    const b = g.ball;
    ball.current.position.set(b.x, b.y, b.z);
    ball.current.visible = g.phase !== "point" && g.phase !== "over";
    (ball.current.material as MeshStandardMaterial).emissiveIntensity = b.hot ? 1.35 : 0.4;
    shadow.current.position.set(b.x, tableSurface + 0.002, b.z);
    shadow.current.visible = ball.current.visible && Math.abs(b.x) < halfWidth && Math.abs(b.z) < halfLength;
    shadow.current.scale.setScalar(0.082 + b.y * 0.35);
    (shadow.current.material as MeshBasicMaterial).opacity = 0.94 - b.y * 0.9;
    if (trail.current) {
      trail.current.visible = g.phase === "rally";
      const material = trail.current.material as MeshBasicMaterial;
      material.color.copy(b.hot ? smash : normal);
      material.transparent = true;
      material.opacity = 0.58;
    }
    for (const [i, ring] of g.rings.entries()) {
      const mesh = rings.current[i]!;
      mesh.visible = ring.age < 0.34;
      if (!mesh.visible) continue;
      mesh.position.set(ring.x, tableSurface + 0.003, ring.z);
      mesh.scale.setScalar(0.032 + ring.age * 0.54);
      (mesh.material as MeshBasicMaterial).opacity = 0.88 * (1 - ring.age / 0.34);
    }
  });
  return (
    <>
      <Trail ref={trail} width={0.43} length={1.1} color={normal} attenuation={taper}>
        <mesh ref={ball}>
          <sphereGeometry args={[radius, 32, 20]} />
          <meshStandardMaterial color="#ff9a18" emissive="#ff6b00" roughness={0.23} />
        </mesh>
      </Trail>
      <mesh ref={shadow} rotation-x={-Math.PI / 2}>
        <planeGeometry />
        <meshBasicMaterial map={texture} transparent depthWrite={false} />
      </mesh>
      {gameStateRef.current.rings.map((_, i) => (
        <mesh key={i} ref={node => { if (node) rings.current[i] = node; }} rotation-x={-Math.PI / 2}>
          <ringGeometry args={[0.925, 1, 48]} />
          <meshBasicMaterial color="#8cecff" transparent depthWrite={false} />
        </mesh>
      ))}
    </>
  );
}
