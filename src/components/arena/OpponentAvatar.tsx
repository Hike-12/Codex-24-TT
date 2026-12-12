import { RoundedBox } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { CanvasTexture, Color, Group, Mesh, SRGBColorSpace, Vector3 } from "three";
import { gameStateRef } from "@/lib/gameRef";

const ice = new Color(0.045, 2.1, 3);
const shell = "#d4e5f1";
const joint = "#101827";
const up = new Vector3(0, 1, 0);
const shoulder = new Vector3(), wrist = new Vector3(), elbow = new Vector3();
const grip = new Vector3(0, -0.167, 0);
const axis = new Vector3();

function rubberSurface() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const context = canvas.getContext("2d")!;
  const light = context.createRadialGradient(115, 95, 12, 150, 100, 424);
  light.addColorStop(0, "#ff5250");
  light.addColorStop(0.48, "#fa1e33");
  light.addColorStop(1, "#b00829");
  context.fillStyle = light;
  context.fillRect(0, 0, 512, 512);
  context.fillStyle = "#65071d55";
  for (let row = 0; row < 86; row++) {
    for (let col = 0; col < 86; col++) {
      context.fillRect(col * 6 + (row % 2) * 3, row * 6, 2.6, 2.6);
    }
  }
  context.fillStyle = "#770b27aa";
  context.textAlign = "center";
  context.font = "italic 900 34px Arial";
  context.translate(256, 256);
  context.rotate(-Math.PI / 2);
  context.fillText("SPIN", 0, 171);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function Paddle({ near = false }: { near?: boolean }) {
  const surface = useMemo(rubberSurface, []);
  useEffect(() => () => surface.dispose(), [surface]);
  return (
    <group scale={near ? 1.07 : 1}>
      <group scale={[1, 1.1, 1]} rotation-x={Math.PI / 2}>
        <mesh>
          <cylinderGeometry args={[0.119, 0.119, 0.022, 48]} />
          <meshStandardMaterial color="#efbc89" />
        </mesh>
        <mesh position-y={0.011}>
          <cylinderGeometry args={[0.1195, 0.1195, 0.012, 48]} />
          <meshStandardMaterial color="#211825" />
        </mesh>
        <mesh position-y={0.019}>
          <cylinderGeometry args={[0.116, 0.116, 0.009, 48]} />
          <meshStandardMaterial map={surface} roughness={0.61} />
        </mesh>
      </group>
      <RoundedBox args={[0.056, 0.182, 0.043]} radius={0.012} smoothness={2} position={[0, -0.19, 0.009]}>
        <meshStandardMaterial color="#ba8251" />
      </RoundedBox>
      <RoundedBox args={[0.049, 0.171, 0.042]} radius={0.008} smoothness={2} position={[0, -0.196, 0.016]}>
        <meshStandardMaterial color="#161926" />
      </RoundedBox>
      <mesh position={[0, -0.196, 0.038]}>
        <boxGeometry args={[0.008, 0.158, 0.001]} />
        <meshStandardMaterial color="#966e56" />
      </mesh>
      <mesh position={[0, -0.261, 0.016]}>
        <boxGeometry args={[0.052, 0.009, 0.045]} />
        <meshStandardMaterial color="#cad4d6" metalness={0.6} />
      </mesh>
    </group>
  );
}

function setSegment(mesh: Mesh, from: Vector3, to: Vector3) {
  mesh.position.lerpVectors(from, to, 0.5);
  axis.subVectors(to, from);
  mesh.scale.y = axis.length();
  mesh.quaternion.setFromUnitVectors(up, axis.normalize());
}

export function PlayerPaddle() {
  const ref = useRef<Group>(null!);
  useFrame(() => {
    const p = gameStateRef.current.playerPaddle;
    ref.current.position.set(p.x, p.y, p.z);
    ref.current.rotation.set(p.phone ? p.pitch : p.pitch - p.swing * 0.4, p.yaw, -p.roll);
  });
  return <group ref={ref}><Paddle near /></group>;
}

export function OpponentAvatar() {
  const body = useRef<Group>(null!);
  const head = useRef<Group>(null!);
  const upper = useRef<Mesh>(null!);
  const lower = useRef<Mesh>(null!);
  const hand = useRef<Mesh>(null!);
  const jointMesh = useRef<Mesh>(null!);
  const racket = useRef<Group>(null!);
  useFrame(() => {
    const { opponentPaddle: p, ball, time } = gameStateRef.current;
    body.current.position.set(p.x * 0.52 + 0.16, 0.055 + Math.sin(time * 2) * 0.008, -1.61);
    body.current.rotation.set(0.17, -p.x * 0.22, -p.x * 0.27);
    body.current.updateMatrixWorld();
    head.current.lookAt(ball.x, Math.max(0.12, ball.y), ball.z);
    racket.current.position.set(p.x, p.phone ? p.y : p.y + 0.042, p.z);
    racket.current.rotation.set(p.phone ? p.pitch : -p.pitch + p.swing * 0.48, p.yaw, -p.roll);
    shoulder.set(-0.195, 0.112, 0).applyMatrix4(body.current.matrixWorld);
    wrist.copy(grip).applyQuaternion(racket.current.quaternion).add(racket.current.position);
    elbow.lerpVectors(shoulder, wrist, 0.51);
    elbow.y -= 0.097;
    elbow.x -= 0.105;
    setSegment(upper.current, shoulder, elbow);
    setSegment(lower.current, elbow, wrist);
    jointMesh.current.position.copy(elbow);
    hand.current.position.copy(wrist);
  });
  return (
    <group>
      <group ref={body}>
        <mesh scale={[1.13, 1.1, 0.71]}>
          <capsuleGeometry args={[0.151, 0.148, 8, 24]} />
          <meshStandardMaterial color={joint} />
        </mesh>
        <mesh position-y={0.073} scale={[1.32, 1.08, 0.83]}>
          <capsuleGeometry args={[0.145, 0.065, 12, 32]} />
          <meshStandardMaterial color={shell} roughness={0.34} metalness={0.18} />
        </mesh>
        <mesh position={[0, 0.255, 0.013]}>
          <cylinderGeometry args={[0.071, 0.078, 0.088, 18]} />
          <meshStandardMaterial color={joint} />
        </mesh>
        {[0, 1, 2].map(i => (
          <mesh key={i} position={[0.052 + i * 0.018, 0.116, 0.117 - i * 0.005]} rotation-z={-0.38}>
            <boxGeometry args={[0.012, 0.033, 0.008]} />
            <meshStandardMaterial color="#116389" />
          </mesh>
        ))}
        {[-1, 1].map(side => (
          <mesh key={side} position={[side * 0.199, 0.11, 0]}>
            <sphereGeometry args={[0.074, 20, 16]} />
            <meshStandardMaterial color={joint} metalness={0.48} />
          </mesh>
        ))}
        <mesh position={[0.228, -0.006, 0.036]} rotation-z={0.31} rotation-x={-0.58}>
          <capsuleGeometry args={[0.06, 0.125, 6, 18]} />
          <meshStandardMaterial color={shell} />
        </mesh>
        <mesh position={[0.17, -0.073, 0.169]} rotation-z={-0.98} rotation-x={0.9}>
          <capsuleGeometry args={[0.049, 0.13, 6, 18]} />
          <meshStandardMaterial color={joint} />
        </mesh>
        <group ref={head} position={[0, 0.419, 0.048]}>
          <RoundedBox args={[0.306, 0.253, 0.27]} radius={0.11} smoothness={5}>
            <meshStandardMaterial color={shell} metalness={0.22} roughness={0.24} />
          </RoundedBox>
          <RoundedBox position={[0, -0.006, 0.081]} args={[0.296, 0.151, 0.143]} radius={0.07} smoothness={5}>
            <meshStandardMaterial color="#02091a" roughness={0.21} metalness={0.42} />
          </RoundedBox>
          <RoundedBox position={[0, -0.003, 0.154]} args={[0.186, 0.021, 0.01]} radius={0.005} smoothness={2}>
            <meshBasicMaterial color={ice} toneMapped={false} />
          </RoundedBox>
          {[-1, 1].map(side => (
            <mesh key={side} position={[side * 0.15, -0.002, -0.005]} rotation-z={Math.PI / 2}>
              <cylinderGeometry args={[0.048, 0.048, 0.021, 20]} />
              <meshStandardMaterial color="#283c52" metalness={0.6} />
            </mesh>
          ))}
        </group>
      </group>
      <mesh ref={upper}>
        <cylinderGeometry args={[0.051, 0.061, 1, 18]} />
        <meshStandardMaterial color={shell} />
      </mesh>
      <mesh ref={jointMesh}>
        <sphereGeometry args={[0.057, 20, 16]} />
        <meshStandardMaterial color={joint} />
      </mesh>
      <mesh ref={lower}>
        <cylinderGeometry args={[0.038, 0.052, 1, 18]} />
        <meshStandardMaterial color={shell} />
      </mesh>
      <mesh ref={hand}>
        <sphereGeometry args={[0.054, 18, 16]} />
        <meshStandardMaterial color={joint} />
      </mesh>
      <group ref={racket}><Paddle /></group>
    </group>
  );
}
