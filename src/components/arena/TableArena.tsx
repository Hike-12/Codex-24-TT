import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo } from "react";
import { DoubleSide, PerspectiveCamera } from "three";
import { clamp, gameStateRef, type View } from "@/lib/gameRef";
import { boards, netting, sky, stadium, surface } from "./stadium";

export default function TableArena({ demo, view }: { demo: boolean; view: View }) {
  const { camera, size } = useThree();
  const resources = useMemo(() => ({ sky: sky(), court: surface(), net: netting(), stands: stadium(), banner: boards() }), []);
  useEffect(() => () => Object.values(resources).forEach(r => r.dispose()), [resources]);
  useLayoutEffect(() => {
    if (!(camera instanceof PerspectiveCamera)) return;
    const { width, height } = size;
    const aspect = width / height;
    const menu = demo && aspect > 1.15;
    camera.clearViewOffset();
    camera.fov = menu ? 42 : 41;
    if (menu) {
      camera.position.set(4.8, 5.35, 20.3);
      camera.lookAt(0, 1.65, 2.8);
      camera.setViewOffset(width, height, -width * 0.20, 0, width, height);
    } else if (!demo && view === "First person") {
      camera.fov = aspect > 1 ? 70 : 93;
      camera.rotation.set(-0.12, 0, 0);
    } else if (!demo && view === "High court") {
      const extra = Math.max(0, 1 / aspect - 0.94);
      camera.fov = 44;
      camera.position.set(0, 16 + extra * 5, 25.5 + extra * 7);
      camera.lookAt(0, 0, 4.35);
    } else {
      const extra = Math.max(0, 1 / aspect - 0.94);
      camera.position.set(0, 7.55 + extra * 7, 23.1 + extra * 10.5);
      camera.lookAt(0, 0.7, 5.2);
    }
    camera.updateProjectionMatrix();
  }, [camera, demo, size, view]);

  useFrame((_, dt) => {
    if (demo || view !== "First person") return;
    const { playerPaddle: p, ball, phase } = gameStateRef.current;
    // Stay at eye level without inheriting the avatar's running bob. Turn
    // toward play gently so a ball passing the shoulder cannot whip the view.
    camera.position.set(p.x, 1.72, p.z + 0.26);
    const x = phase === "rally" ? ball.x : 0;
    const yaw = clamp(Math.atan2(p.x - x, Math.max(3.4, p.z - ball.z)), -0.42, 0.42);
    camera.rotation.order = "YXZ";
    camera.rotation.y += (yaw - camera.rotation.y) * (1 - Math.exp(-8 * dt));
  });
  return <>
    <primitive attach="background" object={resources.sky} />
    <fog attach="fog" args={["#F4F8FB", 37, 79]} />
    <hemisphereLight args={["#f4f8ff", "#c8decf", 2.04]} />
    <directionalLight position={[-11, 14, -7]} intensity={2.24} color="#fff1d3" castShadow
      shadow-mapSize={[2048, 2048]} shadow-camera-left={-15} shadow-camera-right={15}
      shadow-camera-bottom={-15} shadow-camera-top={15} shadow-bias={-0.0005} />
    <mesh geometry={resources.stands}><meshStandardMaterial flatShading vertexColors roughness={0.82} /></mesh>
    <mesh rotation-x={-Math.PI / 2} position-y={-0.01}>
      <planeGeometry args={[52, 80]} />
      <meshBasicMaterial color="#83bba1" />
    </mesh>
    <mesh rotation-x={-Math.PI / 2}>
      <planeGeometry args={[26, 40]} />
      <meshBasicMaterial map={resources.court} />
    </mesh>
    <mesh rotation-x={-Math.PI / 2} position-y={0.003} receiveShadow>
      <planeGeometry args={[26, 40]} />
      <shadowMaterial transparent color="#102457" opacity={0.46} depthWrite={false} />
    </mesh>
    <mesh position-y={0.535}>
      <planeGeometry args={[12.8, 1.07]} />
      <meshBasicMaterial transparent map={resources.net} side={DoubleSide} depthWrite={false} forceSinglePass />
    </mesh>
    {[-1, 0, 1].map(wall => <mesh key={wall} position={[wall * 11.54, 1, wall ? 0 : -18.99]} rotation-y={-wall * Math.PI / 2}>
      <planeGeometry args={[wall ? 38 : 23, 1.82]} />
      <meshBasicMaterial map={resources.banner} />
    </mesh>)}
  </>;
}
