import { useRef, useState } from "react";
import {
  ArrowRight, Bot, Check, CircleHelp, Copy, Gamepad2, Link2, LoaderCircle, MousePointer2,
  Plus, Signal, SignalHigh, SignalLow, SignalMedium, Smartphone, MonitorPlay, Users, X,
} from "lucide-react";
import type { Difficulty } from "@/lib/gameRef";

export type LobbyState = "ai" | "online" | "creating" | "joining" | "waiting" | "failed" | "closed";

type Props = {
  state: LobbyState;
  difficulty: Difficulty;
  setDifficulty: (level: Difficulty) => void;
  start: () => void;
  pair: () => void;
  racket: boolean;
  connect: (room: string | null) => void;
  switchMode: (tab: "ai" | "online") => void;
  roomCode: string;
};

const levels = [
  { value: "rookie", label: "Rookie", Icon: SignalLow },
  { value: "club", label: "Club", Icon: SignalMedium },
  { value: "pro", label: "Pro", Icon: SignalHigh },
  { value: "elite", label: "Elite", Icon: Signal },
] as const;

export function Lobby({ state, difficulty, setDifficulty, start, pair, racket, connect, switchMode, roomCode }: Props) {
  const [code, setCode] = useState("");
  const [copy, setCopy] = useState<"copied" | "manual" | null>(null);
  const help = useRef<HTMLDialogElement>(null);
  const link = roomCode ? location.origin + "/?room=" + roomCode : "";
  const busy = state === "creating" || state === "joining";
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
          <button aria-pressed={state !== "ai"} onClick={() => {
            if (state === "ai") switchMode("online");
          }}><Users />1V1 ONLINE / LAN</button>
        </nav>
        {state === "ai" ? (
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
            </fieldset>
            <div className="start-options">
              <button className="primary" onClick={pair}><Smartphone />Use phone as racket</button>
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
      <button className="help text-button" onClick={() => help.current?.showModal()}><CircleHelp />How to play</button>
      <dialog ref={help} className="card" aria-labelledby="help-heading">
        <button className="icon close" aria-label="Close" onClick={() => help.current?.close()}><X /></button>
        <h2 id="help-heading">How to play</h2>
        <p><Smartphone />Swing or roll your wrist to aim. Swing up to lift the ball. Tilt forward a little to keep a hard drive in.</p>
        <p><MousePointer2 />Click or tap either side of the court to aim. Press Space for a power shot. On the phone, swipe to aim or tap to smash.</p>
        <p><Gamepad2 />Your player runs automatically. Swing as the ball arrives. Early shots go crosscourt and late shots go down the line.</p>
        <p>Serve into either service box. Two faults lose the point. Lines count as in. Reach 7 points and lead by 2 to win.</p>
        <button className="primary" onClick={() => help.current?.close()}>Got it</button>
      </dialog>
    </div>
  );
}
