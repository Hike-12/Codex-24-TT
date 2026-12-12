import { CanvasTexture, SRGBColorSpace } from "three";

// Paint the fixed-view stands once. The court, net, players and effects use real depth.
export function stadium(aspect: number) {
  const canvas = document.createElement("canvas");
  const h = canvas.height = 1440;
  const w = canvas.width = Math.min(3600, Math.round(h * aspect));
  const c = canvas.getContext("2d")!;
  let seed = 6029;
  function random() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  function glow(x: number, y: number, rx: number, ry: number, color: string) {
    c.save();
    c.translate(x, y);
    c.scale(rx, ry);
    const gradient = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, "transparent");
    c.fillStyle = gradient;
    c.fillRect(-1, -1, 2, 2);
    c.restore();
  }
  const bg = c.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, "#030713");
  bg.addColorStop(0.38, "#112748");
  bg.addColorStop(0.47, "#07162e");
  bg.addColorStop(0.52, "#102744");
  bg.addColorStop(1, "#040915");
  c.fillStyle = bg;
  c.fillRect(0, 0, w, h);
  const mid = w / 2;
  const bend = (x: number) => ((x - mid) / mid) ** 2;
  function arc(y: number, rise: number, color: string, thickness: number) {
    c.beginPath();
    c.moveTo(0, y - rise);
    c.quadraticCurveTo(mid, y + rise, w, y - rise);
    c.lineWidth = thickness;
    c.strokeStyle = color;
    c.stroke();
  }
  glow(mid, 468, w * 0.49, 405, "#2066b095");
  for (let i = 0; i < 10; i++) {
    arc(220 + i * 8, 128, "#14223d", 1.6);
  }
  // Staggered pools of light in the seating tiers.
  for (let i = 0; i < w * 5; i++) {
    const x = random() * w;
    const row = Math.floor(random() * 26);
    const y = 344 + row * 10 + random() * 7 - (114 - row * 2.6) * bend(x);
    const size = 0.8 + random() ** 3 * 3;
    c.globalAlpha = 0.06 + random() ** 5 * 0.54;
    c.fillStyle = random() < 0.92 ? "#76b5ec" : "#e9c6ae";
    c.fillRect(x, y, size, size * 0.84);
  }
  c.globalAlpha = 1;
  for (const y of [340, 467, 617]) {
    const curve = (650 - y) * 0.28 + 21;
    arc(y, curve, "#070f23", 24);
    arc(y - 8, curve, "#21446c", 3);
    arc(y - 6, curve, "#307bcc", 2);
    c.setLineDash([22, 9, 6, 9]);
    arc(y, curve, "#5991c68a", 3);
    c.setLineDash([]);
  }
  arc(659, 32, "#0a1428", 72);
  arc(627, 32, "#568faa", 2);
  arc(694, 32, "#33c3ff", 3);
  arc(700, 32, "#2676af80", 5);
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const x = mid + sign * (i + 0.52) * 310;
      c.save();
      c.translate(x, 663 - 32 * bend(x));
      c.rotate(-sign * 0.035);
      c.transform(1, 0, -0.19, 1, 0, 0);
      c.fillStyle = "#7894b7";
      c.font = "italic 1000 33px Arial";
      c.fillText("SPIN", -38, 10);
      for (let j = 0; j < 3; j++) c.fillRect(-68 - j * 5, -12 + j * 8, 24 + j * 5, 4);
      c.restore();
    }
    for (let i = 0; i < 11; i++) {
      const x = mid + sign * (i + 0.65) * w * 0.075;
      c.strokeStyle = "#4478a533";
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(x, 700 - 32 * bend(x));
      c.lineTo(mid + (x - mid) * 3.4, h);
      c.stroke();
    }
    // Reflections on the polished floor and haze under the floodlights.
    glow(mid + sign * w * 0.39, 716, w * 0.24, 320, "#176ab65c");
    glow(mid + sign * w * 0.42, 705, w * 0.23, 30, "#368edc75");
    for (const offset of [0.32, 0.515]) {
      const x = mid + sign * w * offset;
      const y = offset > 0.4 ? 122 : 235;
      c.save();
      c.translate(x, y);
      c.rotate(sign * 0.35);
      const beam = c.createLinearGradient(0, 4, 0, 550);
      beam.addColorStop(0, "#96d9ff2b");
      beam.addColorStop(1, "#367bd400");
      c.fillStyle = beam;
      c.filter = "blur(14px)";
      for (let k = 0; k < 5; k++) {
        c.beginPath();
        c.moveTo(-76 + k * 30, 0);
        c.lineTo(-235 + k * 68, 545);
        c.lineTo(-82 + k * 75, 545);
        c.lineTo(-56 + k * 30, 0);
        c.fill();
      }
      c.restore();
      c.save();
      c.translate(x, y);
      c.rotate(-sign * 0.19);
      glow(0, 0, 450, 195, "#256bd991");
      glow(0, 0, 240, 80, "#339efeac");
      glow(0, 0, 175, 30, "#b0deffcb");
      c.shadowColor = "#77d9ff";
      c.shadowBlur = 13;
      c.fillStyle = "#edfcff";
      for (let i = -5; i <= 5; i++) {
        for (let j = -1; j <= 1; j++) {
          c.fillRect(i * 17.5 - 6, j * 10.2 - 3, 12, 6);
        }
      }
      c.restore();
    }
  }
  glow(mid, 950, w * 0.44, 250, "#01050ddb");
  for (let i = 0; i < 18000; i++) {
    c.fillStyle = "rgba(144,200,255," + random() * 0.065 + ")";
    c.fillRect(random() * w, 704 + random() * 735, 2 + random() * 9, 1);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}
