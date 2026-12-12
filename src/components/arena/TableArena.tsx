import { Environment, Lightformer, Sparkles } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo } from "react";
import { CanvasTexture, Color, PerspectiveCamera, RepeatWrapping, SRGBColorSpace } from "three";
import { halfLength, halfWidth, paddleZ } from "@/lib/gameRef";
import { stadium } from "./stadium";

const white = new Color(1.12, 1.24, 1.3);
const cyan = new Color(0.03, 1.7, 2.5);

type ViewProps = { demo: boolean; racket: boolean };

function CourtView({ demo, racket }: ViewProps) {
  const camera = useThree(state => state.camera) as PerspectiveCamera;
  const aspect = useThree(state => state.size.width / state.size.height);
  const background = useMemo(() => stadium(aspect), [aspect]);
  useEffect(() => () => background.dispose(), [background]);
  useLayoutEffect(() => {
    camera.clearViewOffset();
    const portrait = aspect < 1;
    const distance = portrait ? 3.75 : 2.95;
    const height = portrait ? 1.92 : 1.02;
    const pitch = Math.atan2(height, distance - 0.15);
    camera.position.set(0, height, distance);
    camera.rotation.set(-pitch, 0, 0);
    const nearDepth = (distance - halfLength) * Math.cos(pitch) + height * Math.sin(pitch);
    // Keep the blade visible at full sideways reach, raised and pulled back.
    const closest = (distance - paddleZ - 0.16) * Math.cos(pitch) + (height - 0.465) * Math.sin(pitch);
    const field = Math.max(0.385, halfWidth / (nearDepth * aspect * 0.93),
      racket && !demo ? (0.82 + 0.14) / (closest * aspect) : 0);
    camera.fov = 2 * Math.atan(field) * 180 / Math.PI;
    if (demo) {
      if (portrait) {
        camera.setViewOffset(aspect, 1, 0, 0.205, aspect, 1);
      } else {
        camera.position.set(1.08, 1.14, 2.83);
        camera.lookAt(0, 0.015, 0);
        camera.fov = Math.max(42, 55 / aspect);
        camera.setViewOffset(aspect, 1, -aspect * 0.189, 0, aspect, 1);
      }
    }
    camera.updateProjectionMatrix();
  }, [camera, aspect, demo, racket]);
  return <primitive object={background} attach="background" />;
}

function makeNet() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 32;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#08122999";
  c.fillRect(0, 0, 32, 32);
  c.fillStyle = "#92c6decc";
  c.fillRect(0, 0, 3, 32);
  c.fillRect(0, 0, 32, 3);
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(102, 10);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function slateSurface() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 1024;
  const c = canvas.getContext("2d")!;
  const wash = c.createRadialGradient(256, 380, 64, 256, 390, 665);
  wash.addColorStop(0, "#204264");
  wash.addColorStop(1, "#0b2037");
  c.fillStyle = wash;
  c.fillRect(0, 0, 512, 1024);
  const shade = c.createLinearGradient(0, 496, 0, 577);
  shade.addColorStop(0, "transparent");
  shade.addColorStop(0.21, "#01061875");
  shade.addColorStop(1, "transparent");
  c.fillStyle = shade;
  c.fillRect(0, 496, 512, 81);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function Court() {
  const slate = useMemo(slateSurface, []);
  const net = useMemo(makeNet, []);
  useEffect(() => () => {
    slate.dispose();
    net.dispose();
  }, [net, slate]);
  return (
    <group>
      <mesh position-y={-0.034}>
        <boxGeometry args={[1.525, 0.064, 2.74]} />
        <meshStandardMaterial color="#0c2038" metalness={0.42} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2}>
        <planeGeometry args={[1.525, 2.74]} />
        <meshStandardMaterial map={slate} roughness={0.78} metalness={0.16} />
      </mesh>
      <mesh position-y={-0.056}>
        <boxGeometry args={[1.528, 0.005, 2.744]} />
        <meshBasicMaterial color={cyan} toneMapped={false} />
      </mesh>
      <mesh position-y={0.0006}>
        <boxGeometry args={[0.011, 0.001, 2.74]} />
        <meshBasicMaterial color={white} toneMapped={false} />
      </mesh>
      {[-1, 1].map(sign => (
        <group key={sign}>
          <mesh position={[sign * (halfWidth - 0.008), 0.0007, 0]}>
            <boxGeometry args={[0.015, 0.001, 2.74]} />
            <meshBasicMaterial color={white} toneMapped={false} />
          </mesh>
          <mesh position={[0, 0.0007, sign * (halfLength - 0.011)]}>
            <boxGeometry args={[1.525, 0.001, 0.022]} />
            <meshBasicMaterial color={white} toneMapped={false} />
          </mesh>
          {[-1, 1].map(end => (
            <group key={end} position={[sign * 0.62, -0.413, end * 1.1]}>
              <mesh>
                <boxGeometry args={[0.058, 0.7, 0.075]} />
                <meshStandardMaterial color="#101827" metalness={0.6} />
              </mesh>
              <mesh position-z={0.039}>
                <boxGeometry args={[0.008, 0.65, 0.002]} />
                <meshBasicMaterial color="#224765" />
              </mesh>
            </group>
          ))}
          <group position-x={sign * 0.83}>
            <mesh position-y={0.055}>
              <cylinderGeometry args={[0.016, 0.018, 0.222, 16]} />
              <meshStandardMaterial metalness={0.78} roughness={0.27} color="#8ca2b4" />
            </mesh>
            <mesh position-y={0.149}>
              <cylinderGeometry args={[0.017, 0.017, 0.009, 16]} />
              <meshBasicMaterial color={cyan} />
            </mesh>
            <mesh position={[-sign * 0.047, -0.024, 0]}>
              <boxGeometry args={[0.118, 0.045, 0.064]} />
              <meshStandardMaterial color="#162535" metalness={0.68} />
            </mesh>
          </group>
        </group>
      ))}
      <mesh position-y={0.076}>
        <planeGeometry args={[1.66, 0.152]} />
        <meshBasicMaterial map={net} transparent depthWrite={false} />
      </mesh>
      <mesh position-y={0.1525}>
        <boxGeometry args={[1.655, 0.009, 0.009]} />
        <meshBasicMaterial color={white} toneMapped={false} />
      </mesh>
    </group>
  );
}

export default function TableArena({ demo, racket }: ViewProps) {
  return (
    <>
      <CourtView demo={demo} racket={racket} />
      <hemisphereLight args={["#dbefff", "#506693", 1.1]} />
      <directionalLight position={[-2.5, 4, 2]} intensity={2.15} />
      <directionalLight position={[3, 2, -4]} color="#7edcff" intensity={2.4} />
      <Environment frames={1} resolution={64} environmentIntensity={0.72}>
        <Lightformer position={[0, 4, 0]} rotation-x={Math.PI / 2} scale={[5, 3, 1]} intensity={3} />
        <Lightformer position={[-3, 1, 0]} rotation-y={Math.PI / 2} scale={[3, 2, 1]} intensity={4} color="#7abaff" />
        <Lightformer position={[3, 1, 0]} rotation-y={-Math.PI / 2} scale={[2, 3, 1]} intensity={3} color="#d0faff" />
      </Environment>
      <Sparkles count={48} scale={[5, 2, 3]} position={[0, 0.62, -1]} size={1.25} speed={0.17} opacity={0.36} color="#a0ddff" />
      <Court />
    </>
  );
}
