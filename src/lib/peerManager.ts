import type { DataConnection, Peer } from "peerjs";
import { armSmash, clamp, gameStateRef, resetMatch, type Phase, type Sound } from "./gameRef";
import { impact, serve } from "./physics";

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

let peer: Peer | undefined;
let control: DataConnection | undefined;
let generation = 0;
let stopStream: (() => void) | undefined;
let otherReady = false;

export function markReady() {
  if (control?.open) control.send("ready");
}

export function swingRacket() {
  if (control?.open) control.send("swing");
}

export function command(action: Command) {
  const g = gameStateRef.current;
  if (g.role === "guest") {
    if (control?.open) control.send(action);
    return;
  }
  if (action === "serve" && (g.role === "solo" || otherReady)) serve(g);
  if (action === "restart") resetMatch();
  if (action === "pause" && g.phase !== "paused" && g.phase !== "over") {
    g.resume = g.phase;
    g.phase = "paused";
  }
  if (action === "resume" && g.phase === "paused") g.phase = g.resume;
}

// Fixed-point millimetres and milliseconds. The guest sends 8 bytes of input,
// the host sends a self-contained 36-byte snapshot that survives packet loss.
function encode(packet: Int16Array, sequence: number) {
  const g = gameStateRef.current;
  const { playerPaddle: p, ball: b, effect: e } = g;
  packet[0] = sequence;
  packet[1] = Math.round(p.target * 1000);
  packet[2] = Math.round(p.tilt * 1000);
  packet[3] = Math.round(p.smash * 1000);
  if (g.role !== "host") return;
  packet[4] = phases.indexOf(g.phase) | (g.server > 0 ? 8 : 0) |
    (g.winner > 0 ? 16 : 0) | (b.hot ? 32 : 0) | (sounds.indexOf(e.sound) << 6);
  packet[5] = g.awayScore;
  packet[6] = g.localScore;
  packet[7] = Math.round(b.x * 1000);
  packet[8] = Math.round(b.y * 1000);
  packet[9] = Math.round(b.z * 1000);
  packet[10] = Math.round(p.x * 1000);
  packet[11] = Math.round(p.swing * 1000);
  packet[12] = Math.round(g.opponentPaddle.swing * 1000);
  packet[13] = e.id;
  packet[14] = Math.round(e.speed * 1000);
  packet[15] = Math.round(e.x * 1000);
  packet[16] = Math.round(e.z * 1000);
  packet[17] = g.rally;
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
  const flags = packet[4]!;
  const phase = phases[flags & 7], sound = sounds[flags >> 6];
  if (!phase || !sound || packet[5]! < 0 || packet[6]! < 0) return lastEffect;
  const now = performance.now();
  interpolateGuest(now);
  const snap = !sampleTime || g.phase !== phase;
  sampleTime = now;
  to.x = -packet[7]! / 1000;
  to.y = packet[8]! / 1000;
  to.z = -packet[9]! / 1000;
  to.paddle = -packet[10]! / 1000;
  from.x = snap ? to.x : g.ball.x;
  from.y = snap ? to.y : g.ball.y;
  from.z = snap ? to.z : g.ball.z;
  from.paddle = snap ? to.paddle : g.opponentPaddle.x;
  g.phase = phase;
  g.localScore = packet[5]!;
  g.awayScore = packet[6]!;
  g.server = flags & 8 ? -1 : 1;
  g.winner = flags & 16 ? -1 : 1;
  g.ball.hot = !!(flags & 32);
  g.opponentPaddle.swing = packet[11]! / 1000;
  // Local input runs through the same fixed-step paddle model without waiting
  // for a round trip. Only the host confirms contact and awards points.
  g.playerPaddle.swing = packet[12]! / 1000;
  g.rally = packet[17]!;
  if (lastEffect !== undefined && lastEffect !== packet[13]) {
    impact(g, sound, packet[14]! / 1000, -packet[15]! / 1000, -packet[16]! / 1000);
  }
  return packet[13];
}

function startStream(state: RTCDataChannel, disconnected: () => void, ping: (ms: number) => void, racket: boolean, joining: boolean) {
  const g = gameStateRef.current;
  const host = g.role === "host";
  const outgoing = new Int16Array(host ? 18 : 4);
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
      if (message[0] === 1 && state.readyState === "open") {
        message[0] = 2;
        state.send(message);
      } else if (message[0] === 2 && message[1] === nonce) {
        ping(Math.round(performance.now() - pingAt));
      }
      return;
    }
    if (data.byteLength !== (host || racket ? 8 : 36)) return;
    const packet = new Int16Array(data);
    const seq = packet[0]!;
    if (received !== undefined) {
      const distance = (seq - received) & 0xffff;
      if (distance === 0 || distance >= 0x8000) return;
    }
    received = seq;
    lastPacket = performance.now();
    if (racket) {
      if (!joining) {
        g.playerPaddle.target = clamp(packet[1]! / 1000, -0.83, 0.83);
        g.playerPaddle.tilt = clamp(packet[2]! / 1000, -1, 1);
      }
      return;
    }
    const opponent = g.opponentPaddle;
    opponent.target = clamp(-packet[1]! / 1000, -0.83, 0.83);
    opponent.tilt = clamp(packet[2]! / 1000, -1, 1);
    opponent.smash = clamp(packet[3]! / 1000, 0, 0.32);
    if (!host) lastEffect = applySnapshot(packet, lastEffect);
  };
  function tick() {
    const now = performance.now();
    if (now - lastPacket > 12000) return disconnected();
    if (state.readyState === "open" && state.bufferedAmount < 512) {
      encode(outgoing, sequence++);
      state.send(outgoing);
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

export function leaveRoom() {
  generation++;
  if (control?.open) control.send("leave");
  stopStream?.();
  stopStream = undefined;
  sampleTime = 0;
  otherReady = false;
  control = undefined;
  peer?.destroy();
  peer = undefined;
  gameStateRef.current.role = "solo";
  gameStateRef.current.racket = false;
  resetMatch();
}

export async function openRoom(
  room: string | null, status: Status,
  ping: (ms: number) => void, ready: () => void,
  mode: "match" | "racket" = "match",
) {
  leaveRoom();
  const id = generation;
  const finish = (reason: "failed" | "closed") => {
    if (id !== generation) return;
    leaveRoom();
    status(reason);
  };
  const failed = () => finish("failed");
  const disconnected = () => finish("closed");
  const racket = mode === "racket";
  const prefix = racket ? "SPIN-RACKET-" : "SPIN-";
  let registered = false;
  window.setTimeout(() => {
    if (id === generation && !registered) failed();
  }, 15000);
  try {
    const { Peer, util } = await import("peerjs");
    if (id !== generation) return;
    const config = {
      iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        ...util.defaultConfig.iceServers.filter(server => server.username),
      ],
    };
    function register(attempt: number) {
      const code = room ?? createCode();
      const client = peer = room ? new Peer({ config }) : new Peer(prefix + code, { config });
      client.on("error", error => {
        if (peer !== client) return;
        if (!room && error.type === "unavailable-id" && attempt < 4) {
          client.destroy();
          register(attempt + 1);
        } else if (!stopStream) failed();
      });
      client.on("open", () => {
        if (id !== generation || control) return;
        registered = true;
        if (room) connect(client.connect(prefix + room, { reliable: true }), code);
        else status("waiting", code);
      });
      client.on("connection", connection => {
        if (!room && !control && id === generation) connect(connection, code);
        else connection.close();
      });
    }
    function connect(connection: DataConnection, code: string) {
      control = connection;
      connection.on("error", failed);
      connection.on("close", disconnected);
      connection.on("data", action => {
        if (id !== generation) return;
        if (action === "leave") return disconnected();
        const g = gameStateRef.current;
        if (racket) {
          if (room) return;
          if (action === "ready") {
            otherReady = true;
            ready();
          }
          if (action === "swing" && otherReady && stopStream) {
            if (g.phase === "ready" && g.server === 1) command("serve");
            else if (g.phase === "rally") armSmash();
          }
          return;
        }
        if (action === "ready") {
          otherReady = true;
          ready();
        }
        if (room) return;
        if (action === "serve" && g.server === -1) command("serve");
        if (action === "restart" && g.phase === "over") command("restart");
        if (action === "pause" || action === "resume") command(action);
      });
      connection.on("open", () => {
        if (id !== generation) return;
        // PeerJS's reliable flag only controls ordering. Both endpoints reserve
        // the same independent stream on the existing SCTP association.
        const state = connection.peerConnection.createDataChannel("spin-state", {
          ordered: false, maxRetransmits: 0, negotiated: true, id: 10,
        });
        if (state.ordered || state.maxRetransmits !== 0) return failed();
        state.onopen = () => {
          if (id !== generation) return;
          gameStateRef.current.role = racket ? "solo" : room ? "guest" : "host";
          gameStateRef.current.racket = racket && !room;
          resetMatch();
          stopStream = startStream(state, disconnected, ping, racket, !!room);
          status("connected", code);
        };
        state.onerror = failed;
        state.onclose = disconnected;
      });
      window.setTimeout(() => {
        if (id === generation && !stopStream) failed();
      }, 20000);
    }
    register(0);
  } catch {
    failed();
  }
}
