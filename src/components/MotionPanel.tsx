import { useEffect, useMemo, useState } from "react";
import { ArrowUp, ArrowUpLeft, ArrowUpRight, Radio, Smartphone } from "lucide-react";
import { boostDrive } from "@/lib/flight";
import { gameStateRef, halfLength, halfWidth, serviceLine, type ShotName, type Stroke } from "@/lib/gameRef";
import { examples, traceStroke } from "@/lib/practice";

const guides = {
  Drive: { start: 18, end: 0, tip: "Swing forward at waist height. Keep your wrist level for a flat, deep drive." },
  Topspin: { start: 42, end: -24, tip: "Brush up and forward with the top of the phone tipped away. The ball dips sooner." },
  Slice: { start: -44, end: 18, tip: "Start high and cut down gently. Backspin slows the ball and keeps the bounce low." },
  Lob: { start: 48, end: -46, tip: "Lift steeply and tip the top of the phone toward you for a high, deep arc." },
  Smash: { start: -24, end: 2, tip: "Swing level, then tap before contact. Each smash uses one full bar." },
};
const lanes = [
  { name: "Left", side: -1, Icon: ArrowUpLeft },
  { name: "Straight", side: 0, Icon: ArrowUp },
  { name: "Right", side: 1, Icon: ArrowUpRight },
];
type Trace = ReturnType<typeof traceStroke>;

// Offset the near baseline so even a straight shot shows a visible arc
// above its ground track. The net, ball and landing mark share this view.
function project({ x, y, z }: Trace["path"][number]) {
  const t = (z + halfLength) / (2 * halfLength);
  const depth = t / (1.65 - 0.65 * t);
  const left = 270 - 55 * depth + x * (10 + 4 * depth);
  const top = 36 + 104 * depth + x * (1.35 + 0.7 * depth) - y * (10 + 5 * depth);
  return left.toFixed(1) + " " + top.toFixed(1);
}

const point = (x: number, z: number, y = 0) => project({ x, y, z });
const netTop = "M" + point(-6, 0, 1.07) + "Q" + point(0, 0, 0.76) + " " + point(6, 0, 1.07);

function MotionIllustration({ trace }: { trace: Trace }) {
  const { name, path, lane, result, time } = trace;
  const { start, end } = guides[name];
  const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const line = (w: number, l: number) => [point(-w, -l), point(w, -l), point(w, l), point(-w, l)].join(" ");
  const arc = path.map(project);
  const ground = path.map(p => point(p.x, p.z));
  const landing = arc[arc.length - 1]!;
  const marker = result === "bounce" ? "#dcfc38" : "#ff7948";
  const direction = lane < 0 ? "left" : lane > 0 ? "right" : "straight";
  return (
    <svg className="motion-art" viewBox="0 0 360 156" role="img"
      aria-label={name + " arm movement and " + direction + " ball flight"}>
      <rect width="360" height="156" fill="#eaf2ff" />
      <path d="M155 0H360V156H122Z" fill="#a3cabe" />
      <path d="M155 0H360V17H151Z" fill="#8cbbaf" />
      <g stroke="white" strokeWidth="1.25" strokeLinejoin="round">
        <polygon points={line(5.485, halfLength)} fill="#2255ca" />
        <polygon points={line(halfWidth, halfLength)} fill="#284cb0" />
        <polygon points={line(halfWidth, serviceLine)} fill="#2961cf" />
        <path d={"M" + point(0, -serviceLine) + "L" + point(0, serviceLine)} />
        <path d={netTop + "L" + point(6, 0) + "L" + point(-6, 0) + "Z"} fill="#082653" fillOpacity=".68" stroke="none" />
        <path d={netTop} fill="none" strokeWidth="2.3" />
        {[-6, 6].map(x => <path key={x} d={"M" + point(x, 0, 1.16) + "L" + point(x, 0)} stroke="#102d6b" strokeWidth="3.5" />)}
      </g>
      <polyline points={ground.join(" ")} fill="none" stroke="#112c66" strokeDasharray="3 4" />
      <polyline points={arc.join(" ")} fill="none" stroke="#102d6b" strokeWidth="4" strokeOpacity=".4" />
      <polyline points={arc.join(" ")} fill="none" stroke={marker} strokeWidth="2" />
      <g transform={"translate(" + landing + ")"}>
        <ellipse rx="10" ry="5" fill="none" stroke="white" strokeWidth="1.5" />
        <circle r="4" fill={marker} stroke="#122e5f" strokeWidth="1.2" />
      </g>
      {!reduced && <g opacity="0">
        <set attributeName="opacity" to="1" begin="0.52s" dur={time + "s"} />
        <ellipse rx="5" ry="2.5" fill="#061940" opacity=".6">
          <animateTransform attributeName="transform" type="translate" values={ground.join(";")} begin="0.52s" dur={time + "s"} />
        </ellipse>
        <circle r="5" fill={marker} stroke="#102d6b" strokeWidth="1.4">
          <animateTransform attributeName="transform" type="translate" values={arc.join(";")} begin="0.52s" dur={time + "s"} />
        </circle>
      </g>}
      <g transform={lane < 0 ? "translate(145 0) scale(-1 1)" : undefined}>
        <ellipse cx="64" cy="144" rx="49" ry="4" fill="#ccdff8" />
        <g fill="none" strokeLinecap="round">
          <path d="M55 100L38 118L26 139M67 100L82 116L91 139" stroke="#a3502d" strokeWidth="12" />
          <path d="M31 131L26 139M88 130L91 139" stroke="white" strokeWidth="12" />
          <path d="M23 141H36M90 141H103" stroke="#17366d" strokeWidth="8" />
          <path d="M47 61L34 82L45 92" stroke="#be6942" strokeWidth="11" />
        </g>
        <path d="M46 91H75L86 111L69 119L60 106L49 119L34 110Z" fill="#122c63" />
        <path d="M55 38H70V55H55Z" fill="#a65031" />
        <path d="M48 26Q50 11 67 16Q81 18 78 31L81 36L77 37Q77 49 66 46L53 40Z" fill="#d88253" />
        <path d="M49 20Q43 32 55 41L61 39L67 29L75 26L71 17Z" fill="#182e57" />
        <path d="M47 27Q46 10 63 10Q75 10 78 22L88 25L88 28L73 26L47 30Z" fill="#1d4ed8" />
        <path d="M47 26L78 22" stroke="#d6fa39" strokeWidth="3" />
        <path d="M55 49Q61 54 69 49L81 54L75 95L44 92L46 70L35 65L41 55Z" fill="#285bd8" />
        <path d="M45 66L52 79L68 87L74 95L44 92Z" fill="#1844b7" />
        <path d="M46 58L74 62M42 62L72 66" stroke="white" strokeWidth="2.6" />
        <g transform={"rotate(" + end + " 71 61)"}>
          {!reduced && <animateTransform attributeName="transform" type="rotate" dur="0.68s"
            values={[start, start, end, end].map(n => n + " 71 61").join(";")}
            keyTimes="0;0.18;0.76;1" fill="freeze" />}
          <path d="M72 61L95 72L119 61" stroke="#d88253" strokeWidth="11" strokeLinejoin="round" fill="none" />
          <path d="M73 61L88 68" stroke="#285bd8" strokeWidth="17" strokeLinecap="round" />
          <path d="M107 67L114 64" stroke="#fff" strokeWidth="12" />
          <rect x="116" y="40" width="14" height="27" rx="3" fill="#112b5c" transform="rotate(12 123 55)" />
          <rect x="118" y="43" width="10" height="19" rx="1" fill="#d6fa39" transform="rotate(12 123 55)" />
          <path d="M119 62L125 60" stroke="#df905f" strokeWidth="8" strokeLinecap="round" />
        </g>
        <g fill="none" stroke="#1d4ed8" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
          {name === "Drive" ? <path d="M98 33H136L129 27M136 33L129 39" /> :
            name === "Smash" ? <path d="M102 19L141 33L136 24M141 33L132 36M100 25L117 31M104 33L110 35" /> :
            name === "Slice" ? <path d="M131 32Q145 50 137 79L132 69M137 79L145 73" /> :
            name === "Lob" ? <path d="M136 64Q144 32 116 12L120 22M116 12L127 13" /> :
            <path d="M119 72Q138 61 139 32L132 42M139 32L144 43" />}
        </g>
      </g>
    </svg>
  );
}

type Props = { paired: boolean; pair: () => void; speed: number };

export function MotionPanel({ paired, pair, speed }: Props) {
  const [attempt, setAttempt] = useState({ stroke: examples.Drive, live: false, id: 0 });
  const trace = useMemo(() => traceStroke(attempt.stroke, speed), [attempt, speed]);
  const { name, kmh, result, lane } = trace;
  useEffect(() => {
    if (!paired) return;
    const g = gameStateRef.current;
    g.onPractice = input => {
      if (input === "tap") return;
      setAttempt(prev => {
        const stroke = "boost" in input ? boostDrive(prev.stroke, input.boost) : input;
        return stroke === prev.stroke ? prev : { stroke, live: true, id: prev.id + 1 };
      });
    };
    return () => { g.onPractice = undefined; };
  }, [paired]);

  function demo(type: ShotName, side: number) {
    const stroke: Stroke = { ...examples[type], hand: side < 0 ? -1 : 1, roll: side * 0.8 };
    setAttempt(prev => ({ stroke, live: false, id: prev.id + 1 }));
  }
  return (
    <div className="motion-panel">
      <div className="motion-types" role="group" aria-label="Shot type">
        {(Object.keys(guides) as ShotName[]).map(type => (
          <button key={type} aria-pressed={name === type} onClick={() => demo(type, lane)}>{type}</button>
        ))}
      </div>
      <MotionIllustration trace={trace} key={attempt.id} />
      <div className="motion-aim" role="group" aria-label="Aim">
        {lanes.map(({ name: label, side, Icon }) => (
          <button key={side} aria-pressed={lane === side} onClick={() => demo(name, side)}>
            <Icon aria-hidden="true" />{label}
          </button>
        ))}
      </div>
      <div className="motion-note" aria-live="polite" aria-atomic="true">
        <h3>{attempt.live ? "Your " + name.toLowerCase() : name}
          <span>{result === "bounce" ? (attempt.live ? "In · " : "") : result + " · "}{kmh} km/h</span>
        </h3>
        <p>{guides[name].tip} {lane ? "Sweep " + (lane < 0 ? "left" : "right") + " to aim." : "Sweep sideways to aim."}</p>
      </div>
      {paired ? <p className="motion-connected"><Radio aria-hidden="true" />Swing to test from the baseline</p> :
        <button className="primary" onClick={pair}><Smartphone />Try with my phone</button>}
    </div>
  );
}
