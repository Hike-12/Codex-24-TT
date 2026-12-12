import { clamp, type Paddle } from "./gameRef";

type Dot = { x: number; y: number; diameter: number };

// The two colored disks must be adjacent, similarly sized and in the same
// plane. Reuse the component search buffers across frames.
export function markerDetector(width: number, height: number) {
  const mask = new Uint8Array(width * height);
  const queue = new Int32Array(mask.length);
  return (pixels: Uint8ClampedArray): Dot | undefined => {
    const dots: Dot[][] = [[], []];
    for (let i = 0; i < mask.length; i++) {
      const r = pixels[i * 4]!, g = pixels[i * 4 + 1]!, b = pixels[i * 4 + 2]!;
      mask[i] = b > 90 && Math.min(g, b) - r > 58 ? 1
        : r > 100 && Math.min(r, b) - g > 58 ? 2 : 0;
    }
    for (let i = 0; i < mask.length; i++) {
      const color = mask[i];
      if (!color) continue;
      let n = 1, sx = 0, sy = 0, xx = 0, yy = 0, xy = 0;
      queue[0] = i;
      mask[i] = 0;
      for (let j = 0; j < n; j++) {
        const index = queue[j]!, x = index % width, y = Math.floor(index / width);
        sx += x;
        sy += y;
        xx += x * x;
        yy += y * y;
        xy += x * y;
        for (let k = 0; k < 4; k++) {
          if ((k === 0 && !x) || (k === 1 && x === width - 1)) continue;
          const neighbor = index + (k === 0 ? -1 : k === 1 ? 1 : k === 2 ? -width : width);
          if (mask[neighbor] !== color) continue;
          queue[n++] = neighbor;
          mask[neighbor] = 0;
        }
      }
      if (n < 16) continue;
      const x = sx / n, y = sy / n;
      xx = xx / n - x * x;
      yy = yy / n - y * y;
      xy = xy / n - x * y;
      // A tilted disk projects to an ellipse. Its long axis changes much
      // less with wrist rotation than its area does.
      const spread = Math.hypot(xx - yy, 2 * xy);
      if (spread > 0.72 * (xx + yy)) continue;
      const diameter = Math.sqrt(8 * (xx + yy + spread));
      if (diameter > height / 3 || n < diameter * diameter * 0.28) continue;
      dots[color - 1]!.push({ x, y, diameter });
    }
    let best: Dot | undefined;
    for (const a of dots[0]!) for (const b of dots[1]!) {
      const diameter = (a.diameter + b.diameter) / 2;
      if (Math.abs(a.diameter - b.diameter) > 0.4 * diameter) continue;
      const separation = Math.hypot(a.x - b.x, a.y - b.y) / diameter;
      if (separation < 0.68 || separation > 1.65 || (best && diameter <= best.diameter)) continue;
      best = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, diameter };
    }
    return best;
  };
}

let center: Dot | undefined;
let lastSeen = 0;
let x = 0, y = 0, z = 0, vx = 0, vy = 0;

export function resetMarker() {
  center = undefined;
  lastSeen = 0;
  x = y = z = vx = vy = 0;
}

export function trackMarker(dot: Dot, now: number) {
  const first = !center;
  center ??= dot;
  const dt = clamp((now - lastSeen) / 1000, 0.008, 0.1);
  if (now - lastSeen > 150) vx = vy = 0;
  lastSeen = now;
  // Mirror the webcam. Measure travel in disk diameters relative to the
  // initial grip, so taking a step away from the laptop changes the scale.
  const dx = clamp((center.x - dot.x) / center.diameter * 0.16, -0.82, 0.82) - x;
  const dy = clamp((center.y - dot.y) / center.diameter * 0.055, -0.11, 0.24) - y;
  const alpha = 1 - Math.exp(-dt * (12 + Math.min(65, Math.hypot(dx, dy) * 360)));
  x += dx * alpha;
  y += dy * alpha;
  vx += (dx * alpha / dt - vx) * 0.55;
  vy += (dy * alpha / dt - vy) * 0.55;
  const depth = clamp((center.diameter / dot.diameter - 1) * 0.85, -0.23, 0.16);
  z += (depth - z) * (1 - Math.exp(-dt * 13));
  return first;
}

// Only pose data reaches the match. Hold through a short occlusion, then
// crossfade to the independent sensor input if the marker leaves the frame.
export function applyMarker(p: Paddle, now: number) {
  if (!center) return;
  const age = now - lastSeen;
  const weight = clamp((400 - age) / 250, 0, 1);
  const lead = clamp(0.022 - age / 1000, 0, 0.022);
  p.target += (clamp(x + clamp(vx * lead, -0.065, 0.065), -0.82, 0.82) - p.target) * weight;
  p.height += (clamp(y + clamp(vy * lead, -0.03, 0.03), -0.11, 0.24) - p.height) * weight;
  p.depth += (clamp(z - p.swingSpeed * 0.035, -0.23, 0.16) - p.depth) * weight;
}
