"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bot, Check, ChevronUp, Copy, Crosshair, Gamepad2, Maximize, Minimize,
  MousePointer2, Mouse, Pause, Play, RotateCcw, Smartphone, Users, Volume2, VolumeX, X,
} from "lucide-react";
import { useGyroPaddle } from "@/hooks/useGyroPaddle";
import { armSmash, clamp, gameStateRef, resetMatch, type Difficulty, type Phase } from "@/lib/gameRef";
import { setSound, unlockAudio } from "@/lib/audio";
import { command, leaveRoom, openRoom } from "@/lib/multiplayer";

const Arena = dynamic(() => import("@/components/arena/Arena"), { ssr: false });
const bots = { rookie: "Rookie", club: "Club", pro: "Pro" };
type Panel = "opponent" | "controls" | "room";
type Connection = "connecting" | "waiting" | "connected" | "closed" | "failed";

export default function Game() {
  const [phase, setPhase] = useState<Phase>("ready");
  const [loaded, setLoaded] = useState(false);
  const [difficulty, setDifficulty] = useState<Difficulty>("club");
  const [panel, setPanel] = useState<Panel | null>(null);
  const [sound, setAudio] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [connection, setConnection] = useState<Connection>("connecting");
  const [invite, setInvite] = useState("");
  const [copied, setCopied] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const gyro = useGyroPaddle();
  const g = gameStateRef.current;
  const online = connection === "connected";
  const title = online ? "Player 2" : bots[difficulty] + " Bot";
  const pausedForMenu = useRef(false);
  const syncPhase = useCallback(() => {
    setLoaded(true);
    setPhase(gameStateRef.current.phase);
  }, []);

  function openPanel(next: Panel) {
    pausedForMenu.current = g.phase === "rally" || g.phase === "point" ||
      (g.phase === "ready" && g.server === -1);
    if (pausedForMenu.current) command("pause");
    setPanel(next);
  }
  function closePanel() {
    if (panel === "room" && !online) {
      leaveRoom();
      window.history.replaceState(null, "", "/");
    }
    if (pausedForMenu.current) command("resume");
    setPanel(null);
  }
  const join = useCallback((id: string | null) => {
    setConnection("connecting");
    setInvite("");
    setCopied(false);
    setPanel("room");
    void openRoom(id, (status, url) => {
      setConnection(status);
      if (url) setInvite(url);
      if (status === "connected") {
        setPanel(null);
        window.history.replaceState(null, "", "/");
      } else if (status !== "waiting") setPanel("room");
    });
  }, []);

  useEffect(() => {
    const room = new URLSearchParams(location.search).get("join");
    if (room) join(room);
    const resized = () => setFullscreen(!!document.fullscreenElement);
    const visibility = () => {
      if (document.hidden && gameStateRef.current.phase === "rally") command("pause");
    };
    document.addEventListener("visibilitychange", visibility);
    document.addEventListener("fullscreenchange", resized);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      document.removeEventListener("fullscreenchange", resized);
      leaveRoom();
    };
  }, [join]);

  useEffect(() => {
    if (panel) dialog.current?.showModal();
    else dialog.current?.close();
  }, [panel]);

  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (panel || event.repeat || !loaded) return;
      if (event.code === "Escape" || event.code === "KeyP") {
        command(g.phase === "paused" ? "resume" : "pause");
      }
      if (event.code === "Space" && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault();
        unlockAudio();
        if (g.phase === "ready" && g.server === 1) command("serve");
        else if (g.phase === "rally") armSmash();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [panel, loaded, g]);

  function aim(event: React.PointerEvent) {
    if (gyro.active.current || g.phase === "paused" || panel) return;
    const { width, height } = event.currentTarget.getBoundingClientRect();
    const reach = Math.min(width * 0.47, height * 0.55);
    g.playerPaddle.target = clamp((event.clientX - width / 2) / reach * 0.8, -0.83, 0.83);
    g.playerPaddle.tilt = clamp((0.61 - event.clientY / height) * 3, -1, 1);
  }
  function selectBot(level: Difficulty) {
    leaveRoom();
    g.difficulty = level;
    resetMatch();
    setDifficulty(level);
    setConnection("connecting");
    setPanel(null);
  }

  return (
    <main className="court" data-phase={phase}>
      <div className="playfield" aria-label="Table tennis arena"
        onPointerMove={aim} onPointerDown={event => {
          unlockAudio();
          if (event.pointerType !== "mouse") event.currentTarget.setPointerCapture(event.pointerId);
          if (g.phase === "rally") armSmash();
        }}>
        <Arena onPhase={syncPhase} />
      </div>
      <header>
        <h1><span aria-hidden="true" className="streaks"><i /><i /><i /></span>SPIN</h1>
        <div className="score-wrap" role="status" aria-label="Score">
          <div className="score">
            <span className="player-name">{g.server === 1 && <i />}You</span>
            <b>{g.localScore}</b><span className="colon">:</span><b>{g.awayScore}</b>
            <span className="bot-name">{online ? "P2" : "Bot"}{g.server === -1 && <i />}</span>
          </div>
          <div className="goal">{g.localScore >= 10 && g.awayScore >= 10 ? "Win by 2" : "First to 11"}</div>
        </div>
        <nav aria-label="Match controls">
          <button aria-label={sound ? "Mute" : "Unmute"} onClick={() => { setSound(!sound); setAudio(!sound); }}>
            {sound ? <Volume2 /> : <VolumeX />}
          </button>
          <button className="expand" aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen"} onClick={() => {
            if (fullscreen) void document.exitFullscreen();
            else void document.documentElement.requestFullscreen?.().catch(() => {});
          }}>{fullscreen ? <Minimize /> : <Maximize />}</button>
          <button aria-label={phase === "paused" ? "Resume match" : "Pause match"}
            onClick={() => command(phase === "paused" ? "resume" : "pause")}>
            {phase === "paused" ? <Play fill="currentColor" /> : <Pause fill="currentColor" />}
          </button>
        </nav>
      </header>
      <footer>
        <button className="utility opponent" onClick={() => openPanel("opponent")}>
          {online ? <Users /> : <Bot />} {title} <ChevronUp size={15} />
        </button>
        <div className="action" aria-live="polite">
          {!loaded && <div className="loading">Loading arena…</div>}
          {loaded && phase === "ready" && (g.server === 1 ?
            <button className="primary serve" onClick={event => {
              unlockAudio();
              event.currentTarget.blur();
              command("serve");
            }}><Play size={19} fill="currentColor" />Serve <kbd>Space</kbd></button>
            : <div className="status">{title} to serve</div>)}
          {phase === "point" && <div className="status">{g.winner === 1 ? "Your point" : title + " scores"}</div>}
          {loaded && (phase === "ready" || phase === "rally") && (
            <div className="hints">
              {gyro.mode === "gyro" ? <><Smartphone />Tilt to aim</> :
                <><MousePointer2 /><span className="desktop">Move to aim</span><span className="touch">Drag to aim</span></>}
              <i /><Mouse /><span className="desktop">Click to smash</span><span className="touch">Tap to smash</span>
            </div>
          )}
        </div>
        <button className="utility controls" onClick={() => openPanel("controls")}><Gamepad2 /> Controls</button>
      </footer>
      {(phase === "paused" || phase === "over") && !panel && (
        <div className="overlay">
          <section>
            <h2>{phase === "paused" ? "Paused" : g.winner === 1 ? "You win!" : title + " wins"}</h2>
            {phase === "over" && <p>{g.localScore} – {g.awayScore}</p>}
            <button className="primary" onClick={() => { unlockAudio(); command(phase === "over" ? "restart" : "resume"); }}>
              <Play fill="currentColor" />{phase === "over" ? "Play again" : "Resume"}
            </button>
            {phase === "paused" && !online &&
              <button className="option" onClick={() => command("restart")}><RotateCcw />Restart match</button>}
            <button className="option" onClick={() => openPanel("controls")}><Gamepad2 />Controls</button>
            {online && <button className="option" onClick={() => selectBot(difficulty)}>Leave match</button>}
          </section>
        </div>
      )}
      <dialog ref={dialog} aria-labelledby="panel-title" onCancel={event => { event.preventDefault(); closePanel(); }}
        onClick={event => { if (event.target === dialog.current) closePanel(); }}>
        <section>
          <button className="close" aria-label="Close" onClick={closePanel}><X /></button>
          <h2 id="panel-title">{panel === "opponent" ? "Opponent" : panel === "controls" ? "Controls" : "Play a friend"}</h2>
          {panel === "opponent" && <>
            {(Object.keys(bots) as Difficulty[]).map(level => (
              <button key={level} className="option" onClick={() => selectBot(level)}>
                <Bot />{bots[level]} Bot{!online && difficulty === level && <Check className="check" />}
              </button>
            ))}
            <button className="option" onClick={() => online ? selectBot(difficulty) : join(null)}>
              <Users />{online ? "Leave match" : "Play a friend"}
            </button>
            <p>Changing opponents starts a new match.</p>
          </>}
          {panel === "controls" && <>
            <p>Move left or right to aim. Move up for topspin and down for backspin. Click or tap just before contact to smash.</p>
            <p>For motion play, hold your phone at a comfortable angle. Tilt to aim and flick forward to smash.</p>
            <button className="primary" disabled={gyro.mode === "calibrating"} onClick={gyro.calibrate}>
              <Crosshair />{gyro.mode === "gyro" ? "Recalibrate" : gyro.mode === "calibrating" ? "Hold still…" : "Enable motion"}
            </button>
            {gyro.mode === "unavailable" && <p role="status">Motion unavailable. Allow sensor access and retry, or drag to play.</p>}
            {gyro.mode === "gyro" && <button className="option" onClick={gyro.disable}><MousePointer2 />Use touch or mouse</button>}
          </>}
          {panel === "room" && <>
            {connection === "connecting" && <p>Connecting…</p>}
            {connection === "waiting" && <>
              <p>Send this link to your opponent. Keep this window open until they join.</p>
              <input readOnly aria-label="Match link" value={invite} onFocus={event => event.target.select()} />
              <button className="primary" onClick={async () => {
                try { await navigator.clipboard.writeText(invite); setCopied(true); }
                catch { dialog.current?.querySelector("input")?.select(); }
              }}>{copied ? <Check /> : <Copy />}{copied ? "Copied" : "Copy link"}</button>
            </>}
            {(connection === "failed" || connection === "closed") && <>
              <p>{connection === "closed" ? "Your opponent left." : "Couldn’t connect. Check your connection or try a new invite."}</p>
              <button className="primary" onClick={() => join(new URLSearchParams(location.search).get("join"))}>Try again</button>
            </>}
          </>}
        </section>
      </dialog>
    </main>
  );
}
