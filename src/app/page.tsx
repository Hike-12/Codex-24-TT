"use client";

import dynamic from "next/dynamic";
import { QRCodeSVG } from "qrcode.react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft, Copy, Crosshair, Maximize, Minimize, MousePointer2, Play, RotateCcw, Smartphone, Volume2, VolumeX, Wifi,
} from "lucide-react";
import { Lobby, type LobbyState } from "@/components/Lobby";
import { RacketCamera } from "@/components/RacketCamera";
import { useGyroPaddle } from "@/hooks/useGyroPaddle";
import { armSmash, clamp, gameStateRef, resetMatch, type Difficulty, type Phase } from "@/lib/gameRef";
import { setSound, unlockAudio } from "@/lib/audio";
import { command, leaveRoom, markReady, openRoom } from "@/lib/peerManager";

const Arena = dynamic(() => import("@/components/arena/Arena"), { ssr: false });
type Screen = "menu" | "calibrate" | "match" | "recenter" | "pair";

export default function Game() {
  const [screen, setScreen] = useState<Screen>("menu");
  const [lobby, setLobby] = useState<LobbyState>("ai");
  const [phase, setPhase] = useState<Phase>("ready");
  const [difficulty, setDifficulty] = useState<Difficulty>("club");
  const [roomCode, setRoomCode] = useState("");
  const [remoteReady, setRemoteReady] = useState(false);
  const [racket, setRacket] = useState(false);
  const [phoneCode, setPhoneCode] = useState("");
  const [pairError, setPairError] = useState("");
  const [copied, setCopied] = useState(false);
  const [sound, setAudio] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const gyro = useGyroPaddle();
  const disableGyro = gyro.disable;
  const g = gameStateRef.current;
  const menu = screen === "menu";
  const online = g.role === "host" || g.role === "guest";
  const ping = useRef<HTMLSpanElement>(null);
  const rtt = useRef<number | null>(null);
  const syncPhase = useCallback(() => setPhase(gameStateRef.current.phase), []);

  function back(tab: "ai" | "online") {
    disableGyro();
    setPairError("");
    leaveRoom("racket");
    leaveRoom();
    g.role = "demo";
    setRemoteReady(false);
    setRacket(false);
    setRoomCode("");
    setLobby(tab);
    setScreen("menu");
    window.history.replaceState(null, "", "/");
  }

  function pair() {
    unlockAudio();
    disableGyro();
    setPairError("");
    setCopied(false);
    setPhoneCode("");
    setScreen("pair");
    let paired = false;
    void openRoom(null, (status, code) => {
      if (status === "waiting") setPhoneCode(code ?? "");
      if (status === "connected") setPhoneCode("");
      if (status === "failed" || status === "closed") {
        setRacket(false);
        setPhoneCode("");
        if (!paired) {
          setPairError("Couldn’t connect the phone.");
        } else if (g.role !== "demo") {
          command("pause");
          setPairError("Phone disconnected.");
        }
      }
    }, () => {}, () => {
      paired = true;
      setRacket(true);
      if (g.role !== "demo") {
        if (online) markReady();
        setScreen("match");
      } else if (lobby !== "ai") {
        setScreen("menu");
      } else {
        g.role = "solo";
        g.difficulty = difficulty;
        resetMatch();
        setPhase("ready");
        setScreen("match");
      }
    }, "racket");
  }

  const connect = useCallback((room: string | null) => {
    setLobby(room ? "joining" : "creating");
    setRemoteReady(false);
    rtt.current = null;
    void openRoom(room, (status, code) => {
      if (status === "connected") {
        setPhase("ready");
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
      if (document.hidden && g.role !== "demo" && g.phase === "rally") command("pause");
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
        else if (g.phase === "rally" && !racket) armSmash();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [screen, g, online, racket, remoteReady]);

  function aim(event: React.PointerEvent) {
    if (racket || gyro.active.current || g.phase === "paused" || screen !== "match") return;
    const { width, height } = event.currentTarget.getBoundingClientRect();
    const reach = Math.min(width * 0.47, height * 0.55);
    g.playerPaddle.target = clamp((event.clientX - width / 2) / reach * 0.8, -0.83, 0.83);
    g.playerPaddle.tilt = clamp((0.61 - event.clientY / height) * 3, -1, 1);
  }

  const opponent = online ? "Opponent" : difficulty + " bot";
  const exit = () => back(online || lobby !== "ai" ? "online" : "ai");
  const ready = !online || remoteReady;
  const controllerPath = "/racket";
  const controllerUrl = phoneCode ? location.origin + controllerPath + "?code=" + phoneCode : "";
  return (
    <main data-screen={screen} data-phase={menu ? "demo" : phase}>
      <div className="playfield" aria-label="Table tennis arena" onPointerMove={aim}
        onPointerDown={event => {
          if (screen !== "match" || racket) return;
          unlockAudio();
          if (event.pointerType !== "mouse") event.currentTarget.setPointerCapture(event.pointerId);
          if (g.phase === "rally") armSmash();
        }}>
        <Arena onPhase={syncPhase} demo={menu || screen === "pair"} racket={racket} />
      </div>
      {menu ? <>
        <div className="tools">
          <button className="icon" aria-label={sound ? "Mute" : "Unmute"} onClick={() => {
            setSound(!sound);
            setAudio(!sound);
          }}>{sound ? <Volume2 /> : <VolumeX />}</button>
          <button className="icon expand" aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen"} onClick={() => {
            if (fullscreen) void document.exitFullscreen();
            else void document.documentElement.requestFullscreen?.().catch(() => {});
          }}>{fullscreen ? <Minimize /> : <Maximize />}</button>
        </div>
        <Lobby state={lobby} difficulty={difficulty} setDifficulty={setDifficulty} roomCode={roomCode}
          connect={connect} pair={pair} racket={racket} switchMode={back} start={() => {
            unlockAudio();
            g.role = "solo";
            g.difficulty = difficulty;
            resetMatch();
            setPhase("ready");
            setScreen("calibrate");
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
        {racket && phase !== "over" && <RacketCamera />}
        {!racket && phase !== "over" && phase !== "paused" &&
          <button className="recenter" onClick={() => { command("pause"); setScreen("recenter"); }}><Crosshair />Recenter</button>}
        {phase === "ready" && <div className="serve-area">
          {!ready ? <p>Waiting for opponent</p> : g.server === 1 ?
            <button className="primary" onClick={() => { unlockAudio(); command("serve"); }}><Play fill="currentColor" />Serve</button> :
            <p>Opponent to serve</p>}
        </div>}
        {(phase === "over" || phase === "paused") && <div className="overlay">
          <section className="card prompt">
            <h2>{phase === "paused" ? "Match paused" : g.winner === 1 ? "You win" : "Opponent wins"}</h2>
            {phase === "paused" && pairError && <p role="status">{pairError} Resume with mouse or touch, or pair again.</p>}
            {phase === "paused" && !racket && <button className="secondary" onClick={pair}><Smartphone />Use phone as racket</button>}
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
          <h2>{screen === "calibrate" ? "Set your neutral position" : "Recenter your paddle"}</h2>
          <p role="status">{gyro.mode === "unavailable" ? "Motion unavailable. Allow sensor access or use the pointer controls." :
            "Hold your phone at a comfortable angle, then tap the button below."}</p>
          <button className="primary" disabled={gyro.mode === "calibrating"} onClick={() => {
            unlockAudio();
            calibrating.current = true;
            void gyro.calibrate();
          }}>{gyro.mode === "calibrating" ? "Hold still" : screen === "calibrate" ? "Calibrate" : "Recenter"}</button>
          {online && screen === "calibrate" &&
            <button className="secondary" onClick={pair}><Smartphone />Use phone as racket</button>}
          <button className="secondary" onClick={() => {
            unlockAudio();
            disableGyro();
            g.playerPaddle.target = 0;
            finishSetup();
          }}><MousePointer2 />Use mouse or touch</button>
          <button className="text-button" onClick={exit}><ArrowLeft />Main menu</button>
        </section>
      </div>}
    </main>
  );
}
