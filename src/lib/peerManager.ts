import type { DataConnection, Peer } from "peerjs";
import { armSmash, clamp, gameStateRef, resetMatch, type Paddle, type Phase, type Side, type Sound } from "./gameRef";
import { impact, serve, setSwing } from "./physics";
import { applyMarker, resetMarker } from "./phoneMarker";

const interval = 1000 / 45;
const phases: Phase[] = ["ready", "rally", "point", "over", "paused"];
const sounds: Sound[] = ["paddle", "bounce", "net"];
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
type Command = "serve" | "pause" | "resume" | "restart";
type Status = (status: "waiting" | "connected" | "failed" | "closed", code?: string) => void;

function createCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return Array.from(bytes, byte => alphabet[byte % alphabet.length]).join("");
}

type Mode = "match" | "racket";
type Session = {
  peer?: Peer;
  control?: DataConnection;
  stopStream?: () => void;
  ready: boolean;
};

const sessions: Record<Mode, Session> = { match: { ready: false }, racket: { ready: false } };

function send(mode: Mode, message: string | number) {
  const { control } = sessions[mode];
  if (control?.open) control.send(message);
}

export function markReady(mode: Mode = "match") {
  send(mode, "ready");
}

export function swingRacket(reverse = false) {
  send("racket", reverse ? "reverse" : "swing");
}

export type MarkerCommand = "show" | "hide" | "lock";
export function markerCommand(action: MarkerCommand | "center") {
  send("racket", action);
}

// Send contact immediately on the reliable channel, independently of snapshots.
function notifyHit(side: Side, speed: number) {
  if (side === 1) send("racket", speed);
  else if (gameStateRef.current.role === "host") send("match", speed);
}

export function command(action: Command) {
  const g = gameStateRef.current;
  if (g.role === "guest") {
    send("match", action);
    return;
  }
  if (action === "serve" && (g.role === "solo" || sessions.match.ready)) serve(g);
  if (action === "restart") resetMatch();
  if (action === "pause" && g.phase !== "paused" && g.phase !== "over") {
    g.resume = g.phase;
    g.phase = "paused";
  }
  if (action === "resume" && g.phase === "paused") g.phase = g.resume;
}

// Every snapshot starts with the same self-contained paddle input in millimetres.
// Sequence, X, tilt, smash timer, Y, Z, velocity, phone flag, turn and lean.
const inputWords = 10;
const snapshotWords = inputWords + 14;

function encode(packet: Int16Array, sequence: number) {
  const g = gameStateRef.current;
  const { playerPaddle: p, ball: b, effect: e } = g;
  packet[0] = sequence;
  packet[1] = Math.round(p.target * 1000);
  packet[2] = Math.round(p.tilt * 1000);
  packet[3] = Math.round(p.smash * 1000);
  packet[4] = Math.round(p.height * 1000);
  packet[5] = Math.round(p.depth * 1000);
  packet[6] = Math.round(p.swingSpeed * 1000);
  packet[7] = Number(p.phone);
  packet[8] = Math.round(p.turn * 1000);
  packet[9] = Math.round(p.lean * 1000);
  if (packet.length === inputWords) return;
  packet[10] = phases.indexOf(g.phase) | (g.server > 0 ? 8 : 0) |
    (g.winner > 0 ? 16 : 0) | (b.hot ? 32 : 0) | (sounds.indexOf(e.sound) << 6);
  packet[11] = g.awayScore;
  packet[12] = g.localScore;
  packet[13] = Math.round(b.x * 1000);
  packet[14] = Math.round(b.y * 1000);
  packet[15] = Math.round(b.z * 1000);
  packet[16] = Math.round(p.x * 1000);
  packet[17] = Math.round(p.swing * 1000);
  packet[18] = Math.round(g.opponentPaddle.swing * 1000);
  packet[19] = e.id;
  packet[20] = Math.round(e.speed * 1000);
  packet[21] = Math.round(e.x * 1000);
  packet[22] = Math.round(e.z * 1000);
  packet[23] = g.rally;
}

function applyInput(p: Paddle, packet: Int16Array, local: boolean) {
  p.target = clamp((local ? 1 : -1) * packet[1]! / 1000, -0.83, 0.83);
  p.tilt = clamp(packet[2]! / 1000, -1, 1);
  // Depth is relative to each player's baseline. movePaddle mirrors it.
  p.height = clamp(packet[4]! / 1000, -0.11, 0.24);
  p.depth = clamp(packet[5]! / 1000, -0.23, 0.16);
  p.swingSpeed = clamp(packet[6]! / 1000, -3, 3);
  p.phone = local || packet[7] === 1;
  p.turn = clamp(packet[8]! / 1000, -1, 1);
  p.lean = clamp(packet[9]! / 1000, -1, 1);
  if (!local) p.smash = clamp(packet[3]! / 1000, 0, 0.32);
}

const from = { x: 0, y: 0, z: 0, paddle: 0 };
const to = { ...from };
let sampleTime = 0;

export function interpolateGuest(now: number) {
  if (!sampleTime) return;
  const g = gameStateRef.current;
  const t = clamp((now - sampleTime) / interval, 0, 1);
  g.ball.x = from.x + (to.x - from.x) * t;
  g.ball.y = from.y + (to.y - from.y) * t;
  g.ball.z = from.z + (to.z - from.z) * t;
  g.opponentPaddle.x = from.paddle + (to.paddle - from.paddle) * t;
}

function applySnapshot(packet: Int16Array, lastEffect: number | undefined) {
  const g = gameStateRef.current;
  const flags = packet[10]!;
  const phase = phases[flags & 7], sound = sounds[flags >> 6];
  if (!phase || !sound || packet[11]! < 0 || packet[12]! < 0) return lastEffect;
  const now = performance.now();
  interpolateGuest(now);
  const snap = !sampleTime || g.phase !== phase;
  sampleTime = now;
  to.x = -packet[13]! / 1000;
  to.y = packet[14]! / 1000;
  to.z = -packet[15]! / 1000;
  to.paddle = -packet[16]! / 1000;
  from.x = snap ? to.x : g.ball.x;
  from.y = snap ? to.y : g.ball.y;
  from.z = snap ? to.z : g.ball.z;
  from.paddle = snap ? to.paddle : g.opponentPaddle.x;
  g.phase = phase;
  g.localScore = packet[11]!;
  g.awayScore = packet[12]!;
  g.server = flags & 8 ? -1 : 1;
  g.winner = flags & 16 ? -1 : 1;
  g.ball.hot = !!(flags & 32);
  setSwing(g.opponentPaddle, -1, packet[17]! / 1000);
  // Local input runs through the same fixed-step paddle model without waiting
  // for a round trip. Only the host confirms contact and awards points.
  setSwing(g.playerPaddle, 1, packet[18]! / 1000);
  g.rally = packet[23]!;
  if (lastEffect !== undefined && lastEffect !== packet[19]) {
    impact(g, sound, packet[20]! / 1000, -packet[21]! / 1000, -packet[22]! / 1000);
  }
  return packet[19];
}

function startStream(state: RTCDataChannel, disconnected: () => void, ping: (ms: number) => void, racket: boolean, joining: boolean) {
  const g = gameStateRef.current;
  const host = !racket && !joining;
  const outgoing = new Int16Array(host ? snapshotWords : inputWords);
  let sequence = 0;
  let received: number | undefined;
  let lastEffect: number | undefined;
  let lastPacket = performance.now();
  let next = lastPacket;
  let timer: number;
  let pingAt = -Infinity;
  let nonce = 0;
  state.onmessage = ({ data }) => {
    if (!(data instanceof ArrayBuffer)) return;
    if (data.byteLength === 2) {
      const message = new Uint8Array(data);
      if (racket && joining) lastPacket = performance.now();
      if (message[0] === 1 && state.readyState === "open") {
        message[0] = 2;
        state.send(message);
      } else if (message[0] === 2 && message[1] === nonce) {
        ping(Math.round(performance.now() - pingAt));
      }
      return;
    }
    if (data.byteLength !== (host || racket ? inputWords : snapshotWords) * 2) return;
    const packet = new Int16Array(data);
    const seq = packet[0]!;
    if (received !== undefined) {
      const distance = (seq - received) & 0xffff;
      if (distance === 0 || distance >= 0x8000) return;
    }
    received = seq;
    lastPacket = performance.now();
    if (racket) {
      if (!joining && g.role !== "demo") {
        applyInput(g.playerPaddle, packet, true);
        applyMarker(g.playerPaddle, lastPacket);
      }
      return;
    }
    applyInput(g.opponentPaddle, packet, false);
    if (!host) lastEffect = applySnapshot(packet, lastEffect);
  };
  function tick() {
    const now = performance.now();
    if (now - lastPacket > 12000) return disconnected();
    if (state.readyState === "open" && state.bufferedAmount < 512) {
      if (!racket || joining) {
        encode(outgoing, sequence++);
        state.send(outgoing);
      }
      if (now - pingAt >= 1000) {
        pingAt = now;
        nonce = (nonce + 1) & 255;
        state.send(Uint8Array.of(1, nonce));
      }
    }
    // Keep the original cadence across occasional long render frames. Drop
    // accumulated time after a stall instead of queueing old snapshots.
    next += interval;
    if (now - next > 100) next = now + interval;
    timer = window.setTimeout(tick, Math.max(0, next - performance.now()));
  }
  tick();
  return () => {
    window.clearTimeout(timer);
    state.onmessage = null;
    state.close();
  };
}

export function leaveRoom(mode: Mode = "match") {
  const session = sessions[mode];
  send(mode, "leave");
  sessions[mode] = { ready: false };
  session.stopStream?.();
  session.peer?.destroy();
  const g = gameStateRef.current;
  if (mode === "racket") {
    resetMarker();
    g.racket = false;
    Object.assign(g.playerPaddle, { phone: false, turn: 0, lean: 0, height: 0, depth: 0, swingSpeed: 0, tilt: 0 });
  } else {
    sampleTime = 0;
    g.role = "solo";
    resetMatch();
  }
}

export async function openRoom(
  room: string | null, status: Status,
  ping: (ms: number) => void, ready: () => void,
  mode: Mode = "match",
  onMarker?: (action: MarkerCommand) => void,
) {
  leaveRoom(mode);
  const session = sessions[mode];
  const current = () => sessions[mode] === session;
  const finish = (reason: "failed" | "closed") => {
    if (!current()) return;
    leaveRoom(mode);
    status(reason);
  };
  const failed = () => finish("failed");
  const disconnected = () => finish("closed");
  const racket = mode === "racket";
  const prefix = racket ? "SPIN-RACKET-" : "SPIN-";
  let registered = false;
  window.setTimeout(() => {
    if (current() && !registered) failed();
  }, 15000);
  try {
    const { Peer, util } = await import("peerjs");
    if (!current()) return;
    const config = {
      iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        ...util.defaultConfig.iceServers.filter(server => server.username),
      ],
    };
    function register(attempt: number) {
      const code = room ?? createCode();
      const client = session.peer = room ? new Peer({ config }) : new Peer(prefix + code, { config });
      client.on("error", error => {
        if (!current() || session.peer !== client) return;
        if (!room && error.type === "unavailable-id" && attempt < 4) {
          client.destroy();
          register(attempt + 1);
        } else if (!session.stopStream) failed();
      });
      client.on("open", () => {
        if (!current() || session.control) return;
        registered = true;
        if (room) connect(client.connect(prefix + room, { reliable: true }), code);
        else status("waiting", code);
      });
      client.on("connection", connection => {
        if (!room && !session.control && current()) connect(connection, code);
        else connection.close();
      });
    }
    function connect(connection: DataConnection, code: string) {
      session.control = connection;
      connection.on("error", failed);
      connection.on("close", disconnected);
      connection.on("data", action => {
        if (!current()) return;
        if (action === "leave") return disconnected();
        const g = gameStateRef.current;
        if (typeof action === "number" && room && action > 0 && action <= 8) {
          if (racket) navigator.vibrate?.(Math.round(35 + (action - 3.55) * 3));
          else send("racket", action);
          return;
        }
        if (racket && room) {
          if (action === "show" || action === "hide" || action === "lock") onMarker?.(action);
          return;
        }
        if (action === "ready" && !session.ready) {
          session.ready = true;
          if (session.stopStream) ready();
        }
        if (racket) {
          if (action === "center") resetMarker();
          if ((action === "swing" || action === "reverse") && session.ready && session.stopStream && g.role !== "demo") {
            if (action === "swing" && g.phase === "ready" && g.server === 1) command("serve");
            else if (g.phase === "rally") armSmash();
          }
          return;
        }
        if (room) return;
        if (action === "serve" && g.server === -1) command("serve");
        if (action === "restart" && g.phase === "over") command("restart");
        if (action === "pause" || action === "resume") command(action);
      });
      connection.on("open", () => {
        if (!current()) return;
        // PeerJS's reliable flag only controls ordering. Both endpoints reserve
        // the same independent stream on the existing SCTP association.
        const state = connection.peerConnection.createDataChannel("spin-state", {
          ordered: false, maxRetransmits: 0, negotiated: true, id: 10,
        });
        if (state.ordered || state.maxRetransmits !== 0) return failed();
        state.onopen = () => {
          if (!current()) return;
          const g = gameStateRef.current;
          g.onHit = notifyHit;
          if (!racket) {
            g.role = room ? "guest" : "host";
            resetMatch();
          } else if (!room) g.racket = true;
          session.stopStream = startStream(state, disconnected, ping, racket, !!room);
          status("connected", code);
          if (session.ready) ready();
        };
        state.onerror = failed;
        state.onclose = disconnected;
      });
      window.setTimeout(() => {
        if (current() && !session.stopStream) failed();
      }, 20000);
    }
    register(0);
  } catch {
    failed();
  }
}
