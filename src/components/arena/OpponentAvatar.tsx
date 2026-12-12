import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { Color, InstancedMesh, Object3D, Vector3 } from "three";
import { clamp, gameStateRef, type Side } from "@/lib/gameRef";

// A shared low-poly ellipsoid mesh for articulated body parts and racket tubing.
export function PlayerAvatar({ side, firstPerson = false }: { side: Side; firstPerson?: boolean }) {
  const mesh = useRef<InstancedMesh>(null!);
  const rig = useMemo(() => {
    const obj = new Object3D(), axis = new Vector3(0, 1, 0), dir = new Vector3();
    const color = new Color();
    let count = 0;
    function put(tint: string) {
      obj.updateMatrix();
      mesh.current.setMatrixAt(count, obj.matrix);
      mesh.current.setColorAt(count++, color.set(tint));
    }
    function oval(x: number, y: number, z: number, w: number, h: number, d: number, tint: string, lean = 0) {
      obj.position.set(x, y, z);
      obj.scale.set(w, h, d);
      obj.rotation.set(0, 0, lean);
      put(tint);
    }
    function link(x: number, y: number, z: number, a: number, b: number, c: number, width: number, tint: string) {
      dir.set(a - x, b - y, c - z);
      obj.position.set((x + a) / 2, (y + b) / 2, (z + c) / 2);
      obj.scale.set(width, dir.length() / 2 + width * 0.55, width);
      obj.quaternion.setFromUnitVectors(axis, dir.normalize());
      put(tint);
    }
    const near = side === 1;
    const shirt = near ? "#fafcff" : "#ff5830", shorts = near ? "#1544ba" : "#202d50";
    const skin = near ? "#cc7e4c" : "#995034", hair = "#302239", white = "#ffffff";
    const frame = near ? "#ddfc30" : "#132642";
    let stride = 0;
    return (dt: number, aspect: number) => {
      count = 0;
      const g = gameStateRef.current;
      const p = near ? g.playerPaddle : g.opponentPaddle;
      mesh.current.position.set(p.x, 0, p.z);
      const speed = clamp(p.vx * side / 6, -1, 1);
      if (g.phase !== "paused") stride += dt * speed * 18;
      const leg = Math.sin(stride) * Math.abs(speed);
      const stroke = g.lastHit === side ? g.shotName : "";
      const serve = stroke === "Serve";
      const swing = Math.sin((stroke === "Smash" ? p.swing ** 1.4 : p.swing) * Math.PI);
      const contact = stroke ? p.swing ** 5 : 0;
      const lean = firstPerson ? 0 : 0.16 * speed + p.hand * 0.11 * p.swing;
      const hip = 0.91 + Math.abs(leg) * 0.08 - 0.1 * swing + Math.sin(g.time * 4) * 0.013 + (serve ? 0.1 * contact : 0);
      if (!firstPerson) {
        for (const s of [-1, 1]) {
          const x = s * (0.24 + 0.15 * swing) - leg * 0.19;
          const y = Math.max(0, s * leg) * 0.22;
          const z = s * (0.15 + 0.17 * leg);
          const knee = x * 0.74 + lean * 0.3;
          link(s * 0.12, hip, 0, knee, 0.51 + y, z - 0.16, 0.113, skin);
          link(knee, 0.51 + y, z - 0.16, x, 0.13 + y, z, 0.084, skin);
          link(x, 0.14 + y, z, x, 0.32 + y, z - 0.055, 0.088, white);
          oval(x, y + 0.105, z - 0.065, 0.112, 0.09, 0.192, white);
          oval(x, y + 0.054, z - 0.065, 0.115, 0.04, 0.2, shorts);
          link(s * 0.118, hip + 0.075, 0, knee, hip - 0.175, z * 0.5 - 0.06, 0.155, shorts);
        }
        oval(0, hip + 0.02, 0, 0.263, 0.19, 0.182, shorts);
        oval(lean * 0.58, hip + 0.35, -0.055, 0.295, 0.4, 0.207, shirt, -lean);
        oval(lean, hip + 0.51, -0.07, 0.325, 0.187, 0.206, shirt);
        oval(lean, hip + 0.68, -0.09, 0.11, 0.156, 0.11, skin);
        const head = hip + 0.91;
        oval(lean, head, -0.09, 0.217, 0.25, 0.212, skin);
        oval(lean, head + 0.066, -0.035, 0.229, 0.226, 0.215, hair);
        oval(lean, head + 0.15, -0.08, 0.245, 0.16, 0.243, near ? shorts : white);
        oval(lean, head + 0.085, -0.29, 0.233, 0.042, 0.177, near ? shorts : white);
        for (const s of [-1, 1]) oval(lean + s * 0.082, head, -0.284, 0.024, 0.037, 0.019, hair);
      }
      // Start the strings at contact height, then brush up, cut down or
      // drive across the body. Reuse the same joints for either baseline.
      const hand = p.hand;
      const narrow = firstPerson ? clamp((1.45 - aspect) / 0.99, 0, 1) : 0;
      const across = stroke === "Lob" ? 0.27 : stroke === "Slice" ? 0.52 : 0.78;
      const follow = stroke === "Slice" ? -0.24 : stroke === "Lob" ? 0.76 :
        stroke === "Topspin" ? 0.58 : stroke === "Smash" || serve ? 0.08 : 0.31;
      const reach = hand * (0.52 - narrow * 0.29 - swing * across * (1 - 0.45 * narrow));
      const forward = firstPerson ? 0.64 : 0;
      const angle = hand * (1.1 - narrow * 0.83 - swing * (across * 2.72 - narrow * 0.95) -
        p.swing * 0.25 - (serve && !firstPerson ? 0.6 * contact : 0));
      const dx = Math.sin(angle), dy = Math.cos(angle);
      const height = (firstPerson ? 0.99 : hip + 0.19) + follow * swing;
      const target = clamp(p.contactY - 0.55 * dy, 0.54, firstPerson ? 1.38 : hip + 1.24);
      const gripY = height + (target - height) * contact;
      for (const s of [-1, 1]) {
        const racket = s === hand;
        if (firstPerson && !racket) continue;
        const hx = lean + (racket ? reach : s * 0.51);
        const hy = racket ? gripY : hip + 0.26 - 0.08 * leg;
        const hz = racket ? -0.37 - forward - swing * 0.28 : -0.36;
        const elbow = lean + s * 0.446;
        if (firstPerson) {
          link(s * 0.49, 0.74, -0.16, hx, hy, hz, 0.096, skin);
        } else {
          const elbowY = hip + 0.25 + Math.max(0, hy - hip - 0.36) * 0.75;
          link(lean + s * 0.25, hip + 0.55, -0.06, elbow, elbowY, -0.15, 0.089, skin);
          link(lean + s * 0.23, hip + 0.56, -0.06, lean + s * 0.39, (elbowY + hip + 0.56) / 2, -0.11, 0.132, shirt);
          link(elbow, elbowY, -0.15, hx, hy, hz, 0.075, skin);
        }
        oval(hx, hy, hz, 0.087, 0.085, 0.086, skin);
        oval(hx, hy, hz + 0.068, 0.087, 0.072, 0.068, white);
      }
      const x = lean + reach, y = gripY, z = -0.37 - forward - swing * 0.28;
      const cx = x + dx * 0.55, cy = y + dy * 0.55;
      link(x, y, z, x + dx * 0.27, y + dy * 0.27, z, 0.038, "#202a40");
      for (const s of [-1, 1]) {
        link(x + dx * 0.19, y + dy * 0.19, z, cx - dx * 0.171 + s * dy * 0.094,
          cy - dy * 0.171 - s * dx * 0.094, z, 0.019, frame);
      }
      let lastX = cx + dx * 0.212, lastY = cy + dy * 0.212;
      for (let i = 1; i <= 22; i++) {
        const theta = i * Math.PI / 11;
        const u = Math.sin(theta) * 0.172, v = Math.cos(theta) * 0.212;
        const nextX = cx + dy * u + dx * v, nextY = cy - dx * u + dy * v;
        link(lastX, lastY, z, nextX, nextY, z, 0.018, frame);
        lastX = nextX;
        lastY = nextY;
      }
      for (let i = -4; i <= 4; i++) {
        const t = i / 5, r = Math.sqrt(1 - t * t);
        oval(cx + dy * t * 0.172, cy - dx * t * 0.172, z, 0.005, r * 0.212, 0.005, white, -angle);
        oval(cx + dx * t * 0.212, cy + dy * t * 0.212, z, r * 0.172, 0.005, 0.005, white, -angle);
      }
      mesh.current.count = count;
      mesh.current.instanceMatrix.needsUpdate = true;
      mesh.current.instanceColor!.needsUpdate = true;
    };
  }, [side, firstPerson]);
  useFrame(({ size }, dt) => rig(dt, size.width / size.height));
  return <instancedMesh ref={mesh} args={[undefined, undefined, 96]} rotation-y={side === 1 ? 0 : Math.PI}
    frustumCulled={false} castShadow>
    <sphereGeometry args={[1, 10, 7]} />
    <meshStandardMaterial flatShading roughness={0.64} />
  </instancedMesh>;
}
