import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry,
  DodecahedronGeometry, Matrix4, SRGBColorSpace, Vector3,
} from "three";
import { halfLength, halfWidth } from "@/lib/gameRef";

const benchOffset = 8.8;
const benchRows = [-3.4, 3.4];

function paint(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d")!);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

export function sky() {
  return paint(4, 256, c => {
    const light = c.createLinearGradient(0, 0, 0, 90);
    light.addColorStop(0, "#a7dbff");
    light.addColorStop(0.75, "#F4F8FB");
    c.fillStyle = light;
    c.fillRect(0, 0, 4, 256);
  });
}

export function surface() {
  return paint(2048, 3072, c => {
    c.scale(2048 / 26, 3072 / 40);
    c.translate(13, 20);
    const surround = c.createLinearGradient(0, -19, 0, 20);
    surround.addColorStop(0, "#76ae94");
    surround.addColorStop(0.4, "#90c5a8");
    surround.addColorStop(1, "#83bba1");
    c.fillStyle = surround;
    c.fillRect(-13, -20, 26, 40);
    const court = c.createLinearGradient(0, -12, 0, 12);
    court.addColorStop(0, "#3266d6");
    court.addColorStop(0.7, "#1D4ED8");
    court.addColorStop(1, "#204ac3");
    c.fillStyle = court;
    c.fillRect(-5.485, -halfLength, 10.97, 2 * halfLength);
    // Keep the playable singles court legible even from the high camera.
    c.fillStyle = "#0a276630";
    for (const x of [-5.485, halfWidth]) c.fillRect(x, -halfLength, 5.485 - halfWidth, 2 * halfLength);
    function line(x: number, z: number, width: number, length: number) {
      c.fillStyle = "#fff";
      c.fillRect(x - width / 2, z - length / 2, width, length);
    }
    for (const s of [-1, 1]) {
      line(s * 5.46, 0, 0.06, 23.77);
      line(s * halfWidth, 0, 0.06, 23.77);
      line(0, s * 11.84, 10.97, 0.09);
      line(0, s * 6.4, 8.23, 0.06);
      line(0, s * 11.74, 0.055, 0.13);
    }
    line(0, 0, 0.055, 12.8);
    // Bake the static shadows using the sun direction from TableArena.
    c.save();
    c.transform(1, 0, 11 / 7, 1, 0, 0);
    c.beginPath();
    c.moveTo(-6.4, 0.535);
    c.quadraticCurveTo(0, 0.38, 6.4, 0.535);
    c.strokeStyle = "#14296166";
    c.lineWidth = 0.035;
    c.stroke();
    c.lineTo(6.4, 0);
    c.lineTo(-6.4, 0);
    c.fillStyle = "#132f6536";
    c.fill();
    c.fillStyle = "#14296170";
    c.fillRect(-0.025, 0, 0.05, 0.46);
    for (const x of [-6.4, 6.4]) c.fillRect(x - 0.06, 0, 0.12, 0.56);
    c.restore();
    for (const side of [-1, 1]) {
      for (const z of benchRows) {
        c.save();
        c.translate(side * benchOffset, z);
        c.fillStyle = "#0c285c4d";
        c.fillRect(-0.3, -1.26, 0.99, 2.8);
        c.fillRect(-0.25, 1.42, 0.87, 0.81);
        const canopy = side * 0.5 + 2.1 * 11 / 14;
        c.beginPath();
        c.moveTo(side * 0.5, 0);
        c.lineTo(canopy, 1.05);
        c.strokeStyle = "#0c285c4d";
        c.lineWidth = 0.055;
        c.stroke();
        c.beginPath();
        c.arc(canopy, 1.05, 1.56, 0, Math.PI * 2);
        c.fill();
        c.restore();
      }
      const x = side * 11.5;
      const fade = c.createLinearGradient(x, 0, side * 8.5, 0);
      fade.addColorStop(0, "#0d36496b");
      fade.addColorStop(1, "#19374f00");
      c.fillStyle = fade;
      c.fillRect(Math.min(x, side * 8.5), -20, 3, 40);
    }
    c.fillStyle = "#213d5640";
    c.fillRect(-13, -19.1, 26, 1.7);
    // Fine hardcourt aggregate, baked once.
    for (let i = 0; i < 125000; i++) {
      c.fillStyle = i % 2 ? "#ffffff13" : "#091e4814";
      c.fillRect(Math.random() * 26 - 13, Math.random() * 40 - 20, 0.021, 0.021);
    }
  });
}

export function netting() {
  return paint(2048, 192, c => {
    c.beginPath();
    c.moveTo(0, 0);
    c.quadraticCurveTo(1024, 50, 2048, 0);
    c.lineTo(2048, 192);
    c.lineTo(0, 192);
    c.closePath();
    c.clip();
    c.fillStyle = "#132e4628";
    c.fillRect(0, 0, 2048, 192);
    c.fillStyle = "#11273c";
    for (let x = 0; x < 2048; x += 9) c.fillRect(x, 0, 1.65, 192);
    for (let y = 0; y < 192; y += 9) c.fillRect(0, y, 2048, 1.65);
    c.strokeStyle = "white";
    c.lineWidth = 23;
    c.beginPath();
    c.moveTo(0, 0);
    c.quadraticCurveTo(1024, 50, 2048, 0);
    c.stroke();
    c.fillStyle = "#fff";
    c.fillRect(1019, 0, 10, 192);
  });
}

export function boards() {
  return paint(4096, 256, c => {
    const panel = c.createLinearGradient(0, 0, 0, 256);
    panel.addColorStop(0, "#12433e");
    panel.addColorStop(0.16, "#1b6053");
    panel.addColorStop(0.85, "#155047");
    panel.addColorStop(1, "#103e38");
    c.fillStyle = panel;
    c.fillRect(0, 0, 4096, 256);
    c.fillStyle = "#0e363476";
    for (let i = 1; i < 5; i++) c.fillRect(i * 819.2, 0, 3, 256);
    c.fillStyle = "#ffffffef";
    c.textAlign = "center";
    for (let i = 0; i < 5; i++) {
      const x = (i + 0.5) * 819.2;
      if (i % 2 === 0) {
        c.font = "italic 900 122px Arial";
        c.fillText("SPIN", x + 50, 170);
        for (let j = 0; j < 3; j++) c.fillRect(x - 198 + j * 5, 86 + j * 31, 83 - j * 15, 20);
      } else {
        c.font = "bold 56px Arial";
        c.fillText("C E N T R E   C O U R T", x, 151);
      }
    }
  });
}

// Batch static, vertex-coloured architecture and foliage in one draw.
export function stadium() {
  const positions: number[] = [], colors: number[] = [], normals: number[] = [];
  const cube = new BoxGeometry().toNonIndexed();
  const tree = new DodecahedronGeometry(1);
  const umbrella = new CylinderGeometry(0.05, 1, 1, 10).toNonIndexed();
  const trim = new CylinderGeometry(1, 1, 1, 10, 1, true).toNonIndexed();
  const v = new Vector3(), m = new Matrix4(), color = new Color();
  let seed = 127;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  function add(x: number, y: number, z: number, w: number, h: number, d: number, hex: string, shape = cube, ry = 0) {
    m.makeRotationY(ry).scale(v.set(w, h, d)).setPosition(x, y, z);
    color.set(hex);
    const pos = shape.getAttribute("position"), norm = shape.getAttribute("normal");
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m);
      positions.push(v.x, v.y, v.z);
      v.fromBufferAttribute(norm, i).transformDirection(m);
      normals.push(v.x, v.y, v.z);
      colors.push(color.r, color.g, color.b);
    }
  }
  const white = "#fffef2", green = "#17584f", metal = "#25425a";
  for (const side of [-1, 1]) {
    add(6.4 * side, 0.545, 0, 0.12, 1.09, 0.12, metal);
    add(6.4 * side, 1.1, 0, 0.135, 0.05, 0.135, white);
    for (const z of benchRows) {
      const x = side * benchOffset;
      for (const dz of [-0.96, 0.96]) add(x, 0.23, z + dz, 0.6, 0.46, 0.08, metal);
      for (let j = 0; j < 3; j++) add(x + side * 0.26, 0.62 + j * 0.16, z, 0.08, 0.12, 2.6, white);
      add(x, 0.49, z, 0.6, 0.09, 2.6, white);
      add(x + side * 0.5, 1.2, z, 0.055, 2.4, 0.055, metal);
      add(x + side * 0.5, 2.36, z, 1.56, 0.5, 1.56, white, umbrella);
      add(x + side * 0.5, 2.05, z, 1.56, 0.12, 1.56, green, trim);
      add(x, 0.21, z + 1.7, 0.48, 0.42, 0.55, "#284dbe");
      add(x, 0.45, z + 1.7, 0.5, 0.09, 0.57, white);
    }
  }
  const shirts = ["#f6fcff", "#a7d1e5", "#fe9469", "#3c7493", "#fff5cc", "#4bb6af"];
  for (const wall of [-1, 0, 1]) {
    const span = wall ? 39 : 24;
    function block(x: number, y: number, depth: number, width: number, h: number, thick: number, tint: string) {
      if (wall) add(wall * (11.55 + depth), y, x, thick, h, width, tint);
      else add(x, y, -19 - depth, width, h, thick, tint);
    }
    block(0, 1, 0.12, span, 2, 0.24, green);
    block(0, 2, 0, span, 0.1, 0.32, white);
    for (let row = 0; row < 8; row++) {
      const y = 2.1 + row * 0.41, d = 0.55 + row * 0.76;
      block(0, y, d, span, 0.43, 0.77, "#d4dedb");
      for (let i = 0; i < span * 1.6; i++) {
        const x = i * 0.62 - span / 2 + 0.3;
        if (i % 12 >= 10) continue;
        block(x, y + 0.44, d, 0.54, 0.44, 0.36, i % 3 ? "#488a85" : "#337773");
        if (random() < 0.53) continue;
        const height = 0.32 + random() * 0.21;
        const head = y + 0.48 + height;
        const seat = d - 0.1 - random() * 0.14;
        block(x, y + 0.37 + height / 2, seat, 0.41, height, 0.32, shirts[Math.floor(random() * shirts.length)]!);
        block(x, head, seat, 0.22, 0.24, 0.23, random() < 0.6 ? "#c88457" : "#8f5841");
        block(x, head + 0.13, seat - 0.02, 0.25, 0.09, 0.28, random() < 0.45 ? white : "#493734");
      }
    }
    block(0, 5.66, 6.4, span, 0.9, 0.25, white);
    for (let j = -1; j <= 1; j++) {
      const x = j * span / 3;
      block(x, 6.64, 5.9, 0.1, 2.2, 0.12, metal);
      block(x, 7.74, 4.6, span / 3 - 0.24, 0.16, 4.5, white);
      block(x, 7.6, 2.44, span / 3 - 0.24, 0.13, 0.12, green);
      block(x, 8.67, 5.5, 0.055, 1.9, 0.055, white);
      block(x + 0.53, 9.27, 5.5, 1.06, 0.59, 0.055, j === 0 ? "#ef855a" : "#2e78d3");
    }
  }
  for (let i = 0; i < 96; i++) {
    const a = i * Math.PI * 2 / 96;
    if (Math.cos(a) > 0.56) continue;
    const h = 2.7 + random() * 3.8;
    add(23 * Math.sin(a), 4.3, 30 * Math.cos(a), 3.2, h, 3, i % 3 ? "#53946d" : "#82ae69", tree, a);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute("color", new BufferAttribute(new Float32Array(colors), 3));
  geometry.setAttribute("normal", new BufferAttribute(new Float32Array(normals), 3));
  return geometry;
}
