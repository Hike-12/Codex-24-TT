import { useRef, useState } from "react";
import {
  Activity, ArrowRight, Bot, Check, CircleHelp, Copy, Link2, LoaderCircle,
  Plus, Signal, SignalHigh, SignalLow, SignalMedium, Smartphone, MonitorPlay, Users, X,
} from "lucide-react";
import { botLevels } from "@/lib/aiBot";
import type { Difficulty } from "@/lib/gameRef";
import { tempo } from "@/lib/physics";
import { MotionPanel } from "./MotionPanel";

export type LobbyState = "ai" | "online" | "motion" | "creating" | "joining" | "waiting" | "failed" | "closed";

type Props = {
  state: LobbyState;
  difficulty: Difficulty;
  setDifficulty: (level: Difficulty) => void;
  start: () => void;
  pair: () => void;
  racket: boolean;
  connect: (room: string | null) => void;
  switchMode: (tab: "ai" | "online" | "motion") => void;
  roomCode: string;
};

const levels = [
  { value: "rookie", label: "Rookie", Icon: SignalLow },
  { value: "club", label: "Club", Icon: SignalMedium },
  { value: "pro", label: "Pro", Icon: SignalHigh },
  { value: "elite", label: "Elite", Icon: Signal },
] as const;

const tactics = {
  rookie: "Gentle returns near the middle.",
  club: "Wider angles and changes of pace.",
  pro: "Fast drives into open space.",
  elite: "Attacks corners and hits behind you.",
};

export function Lobby({ state, difficulty, setDifficulty, start, pair, racket, connect, switchMode, roomCode }: Props) {
  const [code, setCode] = useState("");
  const [copy, setCopy] = useState<"copied" | "manual" | null>(null);
  const help = useRef<HTMLDialogElement>(null);
  const link = roomCode ? location.origin + "/?room=" + roomCode : "";
  const busy = state === "creating" || state === "joining";
  const canPair = !racket && !busy && state !== "waiting";
  const { speed, early, late } = tempo[difficulty];
  return (
    <div className="lobby">
      <div className="brand">
        <h1><svg aria-hidden="true" viewBox="0 0 80 64" fill="none">
          <path d="M3 21H35M12 32H28M5 43H34" stroke="currentColor" strokeWidth="5" />
          <circle cx="47" cy="32" r="28" fill="#d6fa39" stroke="currentColor" strokeWidth="4" />
          <path d="M25 15Q54 20 41 59M54 5Q44 35 73 42" stroke="currentColor" strokeWidth="4" />
        </svg>SPIN</h1>
        <span className="sport">Tennis</span>
      </div>
      <section className="card modes" aria-label="Match setup">
        <nav aria-label="Match mode">
          <button aria-pressed={state === "ai"} onClick={() => switchMode("ai")}><Bot />VS AI</button>
          <button aria-pressed={state !== "ai" && state !== "motion"} onClick={() => {
            if (state === "ai" || state === "motion") switchMode("online");
          }}><Users />1V1 ONLINE / LAN</button>
          <button aria-pressed={state === "motion"} onClick={() => {
            if (state !== "motion") switchMode("motion");
          }}><Activity />Motion</button>
        </nav>
        {state === "motion" ? (
          <MotionPanel pair={pair} paired={racket} speed={speed} />
        ) : state === "ai" ? (
          <div className="settings">
            <fieldset>
              <legend>Difficulty</legend>
              <div className="levels">
                {levels.map(({ value, label, Icon }) => (
                  <button key={value} aria-pressed={difficulty === value} onClick={() => setDifficulty(value)}>
                    <Icon aria-hidden="true" />{label}
                  </button>
                ))}
              </div>
              <div className="level-preview" aria-live="polite" aria-atomic="true">
                <p>{tactics[difficulty]}</p>
                <dl>
                  <div><dt>Ball pace</dt><dd>{speed.toFixed(2)}×</dd></div>
                  <div><dt>AI reaction</dt><dd>{Math.round(botLevels[difficulty].delay * 1000)} ms</dd></div>
                  <div><dt>Swing time</dt><dd>{Math.round((early + late) * 1000)} ms</dd></div>
                </dl>
              </div>
            </fieldset>
            <div className="start-options">
              <button className="primary" onClick={pair}>
                <Smartphone />{racket ? "Play with paired phone" : "Use phone as racket"}
              </button>
              <button className="secondary" onClick={start}><MonitorPlay />Start match with this device</button>
            </div>
          </div>
        ) : state === "waiting" ? (
          <div className="settings waiting">
            <p className="eyebrow">Room code</p>
            <output>SPIN-{roomCode}</output>
            <p role="status"><LoaderCircle className="spin" />Waiting for opponent</p>
            <button className="primary" onClick={async () => {
              try {
                await navigator.clipboard.writeText(link);
                setCopy("copied");
              } catch { setCopy("manual"); }
            }}>{copy === "copied" ? <><Check />Link copied</> : <><Copy />Copy invite link</>}</button>
            {copy === "manual" && <input readOnly aria-label="Invite link" value={link} onFocus={e => e.target.select()} />}
            <button className="text-button" onClick={() => switchMode("online")}>Cancel room</button>
          </div>
        ) : busy ? (
          <div className="settings waiting">
            <p role="status"><LoaderCircle className="spin" />{state === "joining" ? "Joining room" : "Creating room"}</p>
            <button className="secondary" onClick={() => switchMode("online")}>Cancel</button>
          </div>
        ) : (
          <div className="settings online">
            {state === "failed" && <p role="alert">Couldn’t connect. Check the room code or create a new room.</p>}
            {state === "closed" && <p role="status">Your opponent disconnected.</p>}
            <button className="primary" onClick={() => { setCopy(null); connect(null); }}><Plus />Create room</button>
            <form onSubmit={event => { event.preventDefault(); if (code.length === 4) connect(code); }}>
              <label htmlFor="code">Room code</label>
              <div className="code-row">
                <div className="code-field"><Link2 /><input id="code" autoComplete="off" autoCapitalize="characters"
                  spellCheck={false} placeholder="XXXX" value={code}
                  onChange={event => setCode(event.target.value.toUpperCase().replace(/^.*(?:ROOM=|SPIN-)/, "").replace(/[^A-Z0-9]/g, "").slice(0, 4))} />
                </div>
                <button className="secondary" disabled={code.length !== 4}>Join room<ArrowRight /></button>
              </div>
            </form>
            {racket ? <p role="status">Phone paired</p> :
              <button className="secondary" onClick={pair}><Smartphone />Use phone as racket</button>}
          </div>
        )}
      </section>
      <button className="help" aria-haspopup="dialog" onClick={() => help.current?.showModal()}>
        <CircleHelp aria-hidden="true" />How to play<ArrowRight aria-hidden="true" />
      </button>
      <dialog ref={help} className="card play-guide" aria-labelledby="help-heading">
        <button className="icon close" aria-label="Close guide" onClick={() => help.current?.close()}><X aria-hidden="true" /></button>
        <h2 id="help-heading">How to play</h2>
        <section className="guide-phone" aria-labelledby="guide-phone-heading">
          <div className="guide-heading">
            <Smartphone aria-hidden="true" />
            <div>
              <span className="guide-recommended">Recommended</span>
              <h3 id="guide-phone-heading">Use your phone as the racket</h3>
            </div>
          </div>
          <ol>
            <li>Keep the court open on your laptop or desktop. Scan its pairing QR code with your phone.</li>
            <li>Hold your phone in your ready position, tap <strong>Pair with laptop</strong>, and allow motion access if prompted.</li>
            <li>Wait for the three-second countdown. Tap or swing to serve. Your player runs to the ball.</li>
          </ol>
          {canPair && <button className="primary" onClick={() => { help.current?.close(); pair(); }}>
            Pair my phone<ArrowRight aria-hidden="true" />
          </button>}
        </section>
        <p><strong>Shape your shot.</strong> Sweep left or right to aim. Try the Motion tab to see your swing before a match. Raise Sensitivity for smaller flicks. Tap Recenter if your grip shifts.</p>
        <p><strong>Swing time.</strong> Reset your grip after each shot. Your phone ignores that movement while the ball travels away. Swing when the timer turns lime. Smashes give you less time.</p>
        <p><strong>Smash.</strong> Swing level, then tap before contact. With touch controls on a paired phone, swipe sideways first. You start with two smashes. Two regular returns restore one.</p>
        <p><strong>Mouse and touch.</strong> Click or tap either side of the court to aim. Press Space to spend a smash.</p>
        <p><strong>Scoring.</strong> Either service box counts. Two faults lose the point. Reach 7 and lead by 2 to win.</p>
      </dialog>
    </div>
  );
}
