import { useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo } from "react";
import { DoubleSide, PerspectiveCamera } from "three";
import { boards, netting, sky, stadium, surface } from "./stadium";

export default function TableArena({ demo }: { demo: boolean }) {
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
    } else {
      const extra = Math.max(0, 1 / aspect - 0.94);
      camera.position.set(0, 7.1 + extra * 7, 21.6 + extra * 10.5);
      camera.lookAt(0, 0.7, 4.7);
    }
    camera.updateProjectionMatrix();
  }, [camera, demo, size]);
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
