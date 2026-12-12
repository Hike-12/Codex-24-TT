"use client";

import dynamic from "next/dynamic";
import { QRCodeSVG } from "qrcode.react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft, Copy, Crosshair, Gauge, Maximize, Minimize, MousePointer2, Pause, Play, RotateCcw, Smartphone, Volume2, VolumeX, Wifi,
} from "lucide-react";
import { CameraSelect } from "@/components/CameraSelect";
import { Lobby, type LobbyState } from "@/components/Lobby";
import { MatchClock } from "@/components/MatchClock";
import { SensitivityControl } from "@/components/SensitivityControl";
import { StaminaBar } from "@/components/StaminaBar";
import { useGyroPaddle } from "@/hooks/useGyroPaddle";
import { clamp, fullStamina, gameStateRef, resetMatch, views, type View, type Difficulty, type Phase } from "@/lib/gameRef";
import { setSound, unlockAudio } from "@/lib/audio";
import { command, leaveRoom, markReady, openRoom, playStroke, updateRacketStamina } from "@/lib/peerManager";

const Arena = dynamic(() => import("@/components/arena/Arena"), { ssr: false });
type Screen = "menu" | "calibrate" | "match" | "recenter" | "pair";

export default function Game() {
  const [view, setView] = useState<View>("Baseline");
  useEffect(() => {
    try {
      const stored = localStorage.getItem("spin-view");
      const saved = views.find(value => value === stored);
      if (saved) setView(saved);
    } catch { /* Private browsing can disable storage. */ }
  }, []);
  const [screen, setScreen] = useState<Screen>("menu");
  const [lobby, setLobby] = useState<LobbyState>("ai");
  const [phase, setPhase] = useState<Phase>("ready");
  const [difficulty, setDifficulty] = useState<Difficulty>("club");
  const [roomCode, setRoomCode] = useState("");
  const [remoteReady, setRemoteReady] = useState(false);
  const [paired, setPaired] = useState(false);
  const [phoneCode, setPhoneCode] = useState("");
  const [pairError, setPairError] = useState("");
  const [copied, setCopied] = useState(false);
  const [sound, setAudio] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const gyro = useGyroPaddle();
  const disableGyro = gyro.disable;
  const g = gameStateRef.current;
  const racket = paired && !g.phoneStandby;
  const menu = screen === "menu";
  const online = g.role === "host" || g.role === "guest";
  const ping = useRef<HTMLSpanElement>(null);
  const clockTick = useRef<(() => void) | null>(null);
  const rtt = useRef<number | null>(null);
  const [{ kmh, shot, stamina }, setShotHud] = useState({ kmh: 0, shot: "", stamina: fullStamina });
  const syncPhase = useCallback(() => {
    const g = gameStateRef.current;
    setPhase(g.phase);
    setShotHud({ kmh: g.myKmh, shot: g.myShot, stamina: g.playerPaddle.stamina });
  }, []);
  useEffect(() => {
    if (paired) updateRacketStamina(menu || !racket ? fullStamina : stamina);
  }, [paired, menu, racket, stamina]);

  function back(tab: "ai" | "online" | "motion") {
    disableGyro();
    setPairError("");
    leaveRoom();
    g.role = "demo";
    g.phoneStandby = false;
    setRemoteReady(false);
    setRoomCode("");
    setLobby(tab);
    setScreen("menu");
    window.history.replaceState(null, "", "/");
  }

  function startSolo(withPhone: boolean) {
    g.role = "solo";
    g.difficulty = difficulty;
    g.phoneStandby = !withPhone && g.racket;
    resetMatch();
    g.phase = "waiting";
    if (withPhone) markReady();
    syncPhase();
    setScreen(withPhone ? "match" : "calibrate");
  }

  function pair() {
    unlockAudio();
    disableGyro();
    setPairError("");
    if (paired) {
      if (g.role === "demo") startSolo(true);
      else {
        g.phoneStandby = false;
        command("resume");
      }
      return;
    }
    setCopied(false);
    setPhoneCode("");
    setScreen("pair");
    let connected = false;
    void openRoom(null, (status, code) => {
      if (status === "waiting") setPhoneCode(code ?? "");
      if (status === "connected") setPhoneCode("");
      if (status === "failed" || status === "closed") {
        setPaired(false);
        setPhoneCode("");
        if (!connected) {
          setPairError("Couldn’t connect the phone.");
        } else if (g.role !== "demo" && !g.phoneStandby) {
          command("pause");
          setPairError("Phone disconnected.");
        }
        g.phoneStandby = false;
      }
    }, () => {}, () => {
      connected = true;
      setPaired(true);
      if (g.role !== "demo") {
        if (online) markReady();
        setScreen("match");
      } else if (lobby !== "ai") {
        setScreen("menu");
      } else startSolo(true);
    }, "racket");
  }

  const connect = useCallback((room: string | null) => {
    setLobby(room ? "joining" : "creating");
    setRemoteReady(false);
    rtt.current = null;
    void openRoom(room, (status, code) => {
      if (status === "connected") {
        setPhase("waiting");
        setShotHud({ kmh: 0, shot: "", stamina: fullStamina });
        if (gameStateRef.current.racket) {
          markReady();
          setScreen("match");
        } else setScreen("calibrate");
        window.history.replaceState(null, "", "/");
      } else {
        disableGyro();
        gameStateRef.current.role = "demo";
        setScreen("menu");
        setLobby(status);
        setRoomCode(code ?? "");
      }
    }, ms => {
      rtt.current = ms;
      if (ping.current) ping.current.textContent = ms + " ms";
    }, () => setRemoteReady(true));
    gameStateRef.current.role = "demo";
  }, [disableGyro]);

  useEffect(() => {
    const room = new URLSearchParams(location.search).get("room")?.toUpperCase();
    g.role = "demo";
    if (room && /^[A-Z0-9]{4}$/.test(room)) connect(room);
    else if (room) setLobby("failed");
    const resized = () => setFullscreen(!!document.fullscreenElement);
    const visibility = () => {
      if (document.hidden && g.role !== "demo" && (g.phase === "rally" || g.phase === "countdown")) command("pause");
    };
    document.addEventListener("visibilitychange", visibility);
    document.addEventListener("fullscreenchange", resized);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      document.removeEventListener("fullscreenchange", resized);
      leaveRoom("racket");
      leaveRoom();
    };
  }, [connect, g]);

  const finishSetup = useCallback(() => {
    if (screen === "recenter") command("resume");
    else markReady();
    setScreen("match");
  }, [screen]);

  const calibrating = useRef(false);
  useEffect(() => {
    if (!calibrating.current || gyro.mode === "calibrating") return;
    calibrating.current = false;
    if (gyro.mode === "gyro") finishSetup();
  }, [gyro.mode, finishSetup]);

  useEffect(() => {
    if (screen !== "match") return;
    function key(event: KeyboardEvent) {
      if (event.repeat) return;
      if (event.code === "Escape" || event.code === "KeyP") {
        command(g.phase === "paused" ? "resume" : "pause");
      }
      if (event.code === "Space" && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault();
        if (g.phase === "ready" && g.server === 1 && (!online || remoteReady)) command("serve");
        else if (g.phase === "rally" && !racket) playStroke();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [screen, g, online, racket, remoteReady]);

  const camera = <CameraSelect view={view} onChange={next => {
    setView(next);
    try { localStorage.setItem("spin-view", next); } catch { /* Keep the view for this match. */ }
  }} />;
  const opponent = online ? "Opponent" : difficulty + " bot";
  const doubleFault = g.rally === 1 && !g.secondServe && (g.call === "Wide" || g.call === "Long" || g.call === "Net" || g.call === "Short");
  const callLabel = doubleFault ? "Double fault" : g.call;
  const exit = () => back(online || lobby !== "ai" ? "online" : "ai");
  const ready = !online || remoteReady;
  const controllerPath = "/racket";
  const controllerUrl = phoneCode ? location.origin + controllerPath + "?code=" + phoneCode : "";
  return (
    <main data-screen={screen} data-phase={menu ? "demo" : phase}>
      <div className="playfield" aria-label="Tennis court"
        onPointerDown={event => {
          if (screen !== "match" || racket || !event.isPrimary || event.button !== 0 || !ready) return;
          unlockAudio();
          if (gyro.mode === "gyro") {
            const now = performance.now();
            gyro.controls.press(now);
            gyro.controls.tap(now);
            return;
          }
          const gain = gyro.sensitivity / 100;
          const roll = clamp((event.clientX / window.innerWidth * 2 - 1) * gain, -1, 1);
          const tilt = clamp((1 - 2 * event.clientY / window.innerHeight) * gain, -1, 1);
          playStroke({ hand: roll < 0 ? -1 : 1, power: 0.68, roll, tilt });
        }}>
        <Arena view={view} onPhase={syncPhase} clockTick={clockTick} demo={menu || screen === "pair"} />
      </div>
      {menu ? <>
        <div className="tools">
          {camera}
          <button className="icon" aria-label={sound ? "Mute" : "Unmute"} onClick={() => {
            setSound(!sound);
            setAudio(!sound);
          }}>{sound ? <Volume2 /> : <VolumeX />}</button>
          <button className="icon expand" aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen"} onClick={() => {
            if (fullscreen) void document.exitFullscreen();
            else void document.documentElement.requestFullscreen?.().catch(() => {});
          }}>{fullscreen ? <Minimize /> : <Maximize />}</button>
        </div>
        <Lobby state={lobby} difficulty={difficulty} roomCode={roomCode} setDifficulty={level => {
          g.difficulty = level;
          setDifficulty(level);
        }}
          connect={connect} pair={pair} racket={paired} switchMode={back} start={() => {
            unlockAudio();
            startSolo(false);
          }} />
      </> : screen === "match" ? <>
        <div className="hud">
          <div className="score" role="status" aria-label="Score">
            <b aria-label="You">{g.localScore}</b><span>:</span><b aria-label={opponent}>{g.awayScore}</b>
          </div>
          <div className="telemetry">{online ? <><Wifi />1V1 <span ref={ping}>{rtt.current === null ? "..." : rtt.current + " ms"}</span></>
            : racket ? <><Smartphone />Phone ready / {difficulty}</>
              : <>VS AI / {difficulty}</>}</div>
        </div>
        {phase !== "over" && phase !== "paused" &&
          <div className="match-tools">
            <button className="icon" aria-label="Pause" onClick={() => command("pause")}><Pause /></button>
            {camera}
          </div>}
        {(phase === "countdown" || phase === "rally") &&
          <MatchClock clockTick={clockTick} phase={phase} localMotion={gyro.mode === "gyro"} />}
        {phase !== "over" && phase !== "paused" && phase !== "waiting" &&
          <div className="shot-hud">
            {kmh > 0 && <output className="shot-meter" aria-label="Your last shot speed">
              <Gauge aria-hidden="true" /><b>{kmh}</b> km/h
              {shot && <strong>{shot}</strong>}
            </output>}
            <StaminaBar value={stamina} />
          </div>}
        {phase === "point" && <p className="point" role="status">
          {callLabel && <strong>{callLabel} · </strong>}
          {g.call === "Let" ? "Replay serve" : g.secondServe ? "Second serve" : g.winner === 1 ? "Your point" : "Opponent scores"}
        </p>}
        {!racket && phase !== "over" && phase !== "paused" &&
          <button className="recenter" onClick={() => { command("pause"); setScreen("recenter"); }}><Crosshair />Recenter</button>}
        {(phase === "waiting" || phase === "ready") && <div className="serve-area">
          {phase === "waiting" || !ready ? <p>Waiting for opponent</p> : g.server === 1 ?
            <button className="primary" onClick={() => { unlockAudio(); command("serve"); }}><Play fill="currentColor" />{g.secondServe ? "Second serve" : "Serve"}</button> :
            <p>{g.secondServe ? "Opponent second serve" : "Opponent to serve"}</p>}
        </div>}
        {(phase === "over" || phase === "paused") && <div className="overlay">
          <section className="card prompt">
            <h2>{phase === "paused" ? "Match paused" : g.winner === 1 ? "You win" : "Opponent wins"}</h2>
            {phase === "over" && callLabel && <p>{callLabel}</p>}
            {phase === "paused" && pairError && <p role="status">{pairError} Resume with mouse or touch, or pair again.</p>}
            {phase === "paused" && !racket && <button className="secondary" onClick={pair}>
              <Smartphone />{paired ? "Use paired phone" : "Use phone as racket"}
            </button>}
            <button className="primary" onClick={() => { setPairError(""); command(phase === "over" ? "restart" : "resume"); }}>
              {phase === "over" ? <><RotateCcw />Play again</> : <><Play />Resume</>}
            </button>
            <button className="text-button" onClick={exit}><ArrowLeft />Main menu</button>
          </section>
        </div>}
      </> : screen === "pair" ? <div className="overlay">
        <section className="card prompt">
          {!controllerUrl && <Smartphone className="reticle" />}
          <h2>Pair your phone</h2>
          {pairError ? <>
            <p role="alert">{pairError}</p>
            <button className="primary" onClick={pair}>Pair again</button>
          </> : controllerUrl ? <>
            <QRCodeSVG className="pair-qr" value={controllerUrl} level="M" marginSize={4}
              role="img" aria-label="Scan to connect your phone" />
            <p>Scan with your phone or open <strong>{location.host + controllerPath}</strong> and enter this code.</p>
            <output className="racket-code" aria-label="Pairing code">{phoneCode}</output>
            <button className="secondary" onClick={async () => {
              try {
                await navigator.clipboard.writeText(controllerUrl);
                setCopied(true);
              } catch {
                setCopied(false);
              }
            }}><Copy />{copied ? "Link copied" : "Copy phone link"}</button>
            <p role="status">Waiting for your phone</p>
          </> : <p role="status">{g.racket ? "Calibrating your phone" : "Creating pairing code"}</p>}
          <button className="text-button" onClick={() => {
            leaveRoom("racket");
            setPairError("");
            setScreen(g.role === "demo" ? "menu" : g.phase === "paused" ? "match" : "calibrate");
          }}><ArrowLeft />Back</button>
        </section>
      </div> : <div className="overlay">
        <section className="card prompt">
          <Crosshair className="reticle" strokeWidth={1.15} />
          <h2>{screen === "calibrate" ? "Set your neutral position" : "Recenter your racket"}</h2>
          <p role="status">{gyro.mode === "unavailable" ? "Motion unavailable. Allow sensor access or use the pointer controls." :
            "Your player runs to the ball. Swing, click or press Space as it approaches. Play to 7 and win by 2."}</p>
          <SensitivityControl value={gyro.sensitivity} onChange={gyro.changeSensitivity} />
          <button className="secondary" disabled={gyro.mode === "calibrating"} onClick={() => {
            unlockAudio();
            calibrating.current = gyro.mode !== "gyro";
            void gyro.calibrate();
            if (gyro.mode === "gyro") finishSetup();
          }}>{gyro.mode === "calibrating" ? "Hold still" : screen === "calibrate" ? "Calibrate" : "Recenter"}</button>
          {online && screen === "calibrate" &&
            <button className="secondary" onClick={pair}><Smartphone />Use phone as racket</button>}
          <button className="primary" onClick={() => {
            unlockAudio();
            disableGyro();
            finishSetup();
          }}><MousePointer2 />Use mouse or touch</button>
          <button className="text-button" onClick={exit}><ArrowLeft />Main menu</button>
        </section>
      </div>}
    </main>
  );
}
