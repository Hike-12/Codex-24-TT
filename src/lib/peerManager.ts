import type { DataConnection, Peer } from "peerjs";
import { calls, clamp, fullStamina, gameStateRef, maxDrivePower, resetMatch, shotNames, type Phase, type ShotInput, type Side, type Sound, type Stroke } from "./gameRef";
import { impact, motionWindow, startCountdown, strike } from "./physics";
import { peakWindowMs } from "./swing";

const interval = 1000 / 45;
const phases: Phase[] = ["ready", "rally", "point", "over", "paused", "waiting", "countdown"];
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
  sendContact?: () => void;
  ready: boolean;
  localReady?: boolean;
  supportsTiming?: boolean;
  supportsStamina?: boolean;
  motion?: boolean;
  listening?: boolean;
  rtt?: number;
};

const sessions: Record<Mode, Session> = { match: { ready: false }, racket: { ready: false } };

function send(mode: Mode, message: string | number | ShotInput | { stamina: number }) {
  const { control } = sessions[mode];
  if (control?.open) control.send(message);
}

function startWhenReady() {
  const g = gameStateRef.current;
  const match = sessions.match;
  if (g.phase !== "waiting" && !(g.phase === "paused" && g.resume === "waiting")) return;
  if (g.role === "solo" || (g.role === "host" && match.localReady && match.ready)) startCountdown(g);
}

export function markReady(mode: Mode = "match", motion = false) {
  if (mode === "racket") send("racket", motion ? "motion" : "touch");
  send(mode, "ready");
  if (mode === "match") {
    sessions.match.localReady = true;
    startWhenReady();
  }
}

// Leave enough time for a swing started on the cue to reach the simulation.
// The guest's separate match round trip is already reflected in g.eta.
export function inputDelay(localMotion: boolean) {
  const g = gameStateRef.current;
  // Leave a sensor/render frame of margin at the closing edge of the cue.
  const captureMs = peakWindowMs + 30;
  if (!g.racket || g.phoneStandby) return localMotion ? captureMs / 1000 : 0;
  const phone = sessions.racket;
  return ((phone.motion ? captureMs : 0) + Math.min(80, (phone.rtt ?? 0) / 2)) / 1000;
}

// Only send transitions. The controller keeps tracking grip while the
// player is preparing, without starting a swing or its cooldown.
export function syncRacketWindow() {
  const phone = sessions.racket;
  if (!phone.ready || !phone.motion) return;
  const g = gameStateRef.current;
  const lead = peakWindowMs / 1000 + Math.min(0.08, (phone.rtt ?? 0) / 2000);
  const listening = !g.phoneStandby && motionWindow(g, lead);
  if (phone.listening === listening) return;
  phone.listening = listening;
  send("racket", listening ? "listen" : "rest");
}

export function racketListening() {
  return sessions.racket.listening !== false;
}

const keyboardSmash: Stroke = { hand: 1, power: 0.9, roll: 0, tilt: 0 };

export function swingRacket(shot: ShotInput) {
  send("racket", shot);
}

export function pauseFromRacket() {
  send("racket", "pause");
}

export function updateRacketStamina(stamina: number) {
  send("racket", { stamina });
}

export function playStroke(shot: ShotInput = keyboardSmash) {
  const g = gameStateRef.current;
  if (g.role === "demo") return g.onPractice?.(shot);
  if (shot === "tap" && (g.phase !== "ready" || g.server !== 1)) return;
  if ((g.phase !== "ready" && g.phase !== "rally") ||
      (g.role !== "solo" && !sessions.match.ready)) return;
  if (g.role === "guest") send("match", shot);
  else strike(g, 1, shot);
}

export function playMotion(input: ShotInput) {
  // Reject a movement captured during setup without locking in a miss.
  // Taps must still be able to upgrade a drive already queued for contact.
  if (input !== "tap" && !("boost" in input) && !motionWindow(gameStateRef.current)) return;
  playStroke(input);
}

function validId(id: unknown): id is number {
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0;
}

function readStroke(action: unknown, racket: boolean): ShotInput | null {
  if (action === "tap") return action;
  if (!action || typeof action !== "object") return null;
  if ("boost" in action) return validId(action.boost) ? { boost: action.boost } : null;
  const { hand, power, roll, tilt, across = 0, lift = 0, motionId } = action as Stroke;
  if ((hand !== 1 && hand !== -1) || ![power, roll, tilt, across, lift].every(Number.isFinite)) return null;
  // A cached phone client used to send the same 90% power stroke for every tap.
  if (racket && power === 0.9 && !roll && !tilt && !across && !lift) return "tap";
  return { hand, power: clamp(power, 0, racket || validId(motionId) ? maxDrivePower : 1),
    ...(validId(motionId) && { motionId }), roll: clamp(roll, -1, 1), tilt: clamp(tilt, -1, 1),
    across: clamp(across, -1, 1), lift: clamp(lift, -1, 1) };
}

// Send contact immediately on the reliable channel, independently of snapshots.
function notifyHit(side: Side, speed: number) {
  sessions.match.sendContact?.();
  const g = gameStateRef.current;
  if (side === 1 && !g.phoneStandby) send("racket", speed);
  if (side === -1 && g.role === "host") send("match", speed);
}

export function command(action: Command) {
  const g = gameStateRef.current;
  if (action === "serve") return playStroke("tap");
  if (g.role === "guest") {
    send("match", action);
    return;
  }
  if (action === "restart" && g.phase === "over") {
    resetMatch();
    startCountdown(g);
  }
  if (action === "pause" && g.phase !== "paused" && g.phase !== "over") {
    g.resume = g.phase;
    g.phase = "paused";
  }
  if (action === "resume" && g.phase === "paused") g.phase = g.resume;
}

// The host owns both runners. Gestures go immediately over the reliable
// connection. Only visual state is expendable on the 45 Hz channel.
const snapshotWords = 22;
const noContact = 32767;
function encode(packet: Int16Array, sequence: number) {
  const g = gameStateRef.current;
  const { playerPaddle: p, opponentPaddle: q, ball: b, effect: e } = g;
  // Reserve zero for the default window. A negative limit means no reach.
  // Older tabs interpret the entire high byte as part of the sound index.
  const limit = !sessions.match.supportsTiming ? 0 : g.reachLimit < 0 ? 255 :
    Number.isFinite(g.reachLimit) ? 1 + Math.floor(g.reachLimit * 1000) : 0;
  const flags = phases.indexOf(g.phase) | (g.server > 0 ? 8 : 0) |
    (g.winner > 0 ? 16 : 0) | (b.hot ? 32 : 0) | (sounds.indexOf(e.sound) << 6) | (limit << 8);
  const clock = g.phase === "countdown" ? g.startIn : g.eta;
  // The animation uses 0..1000. Pack spent stamina above those ten bits
  // only for updated peers. An older host always decodes as full stamina.
  const spent = sessions.match.supportsStamina ? fullStamina - q.stamina : 0;
  packet.set([sequence, flags, g.awayScore, g.localScore, b.x * 1000, b.y * 1000, b.z * 1000,
    p.x * 1000, p.z * 1000, q.x * 1000, q.z * 1000, p.hand, q.hand,
    p.swing * 1000, (spent << 10) | (q.swing * 1000), e.id, e.speed * 1000, e.x * 1000, e.z * 1000,
    // Bits 0–3 hold the call and serve attempt, 4–11 speed, 12 a miss, 13–15 shot type.
    g.rally, Number.isFinite(clock) && !g.pending ? Math.round(clock * 1000) : noContact,
    calls.indexOf(g.call) | (g.secondServe ? 8 : 0) |
    (g.shotKmh << 4) | (g.pending === "miss" ? 4096 : 0) | (shotNames.indexOf(g.shotName) << 13)]);
}

const from = new Float32Array(7), to = new Float32Array(7);
let sampleTime = 0, guestContactAt = 0;

export function interpolateGuest(now: number) {
  if (!sampleTime) return;
  const g = gameStateRef.current;
  if (g.phase === "countdown") g.startIn = Math.max(0, (guestContactAt - now) / 1000);
  if (g.phase === "rally") g.eta = (guestContactAt - now) / 1000;
  const t = clamp((now - sampleTime) / interval, 0, 1);
  const at = (i: number) => from[i]! + (to[i]! - from[i]!) * t;
  g.ball.x = at(0);
  g.ball.y = at(1);
  g.ball.z = at(2);
  g.opponentPaddle.x = at(3);
  g.opponentPaddle.z = at(4);
  g.playerPaddle.x = at(5);
  g.playerPaddle.z = at(6);
}

function applySnapshot(packet: Int16Array, lastEffect: number | undefined, rtt: number) {
  const g = gameStateRef.current;
  const flags = packet[1]!;
  const phase = phases[flags & 7], sound = sounds[(flags >>> 6) & 3];
  if (!phase || !sound || packet[2]! < 0 || packet[3]! < 0) return lastEffect;
  const now = performance.now();
  interpolateGuest(now);
  const contact = phase === "rally" && g.rally !== packet[19];
  const snap = !sampleTime || g.phase !== phase;
  const p = g.playerPaddle, q = g.opponentPaddle;
  from.set([g.ball.x, g.ball.y, g.ball.z, q.x, q.z, p.x, p.z]);
  for (let i = 0; i < to.length; i++) to[i] = packet[4 + i]! / (i === 1 ? 1000 : -1000);
  if (snap) from.set(to);
  const dt = Math.max(12, now - sampleTime) / 1000;
  sampleTime = now;
  p.vx = (to[5]! - from[5]!) / dt;
  q.vx = (to[3]! - from[3]!) / dt;
  q.hand = packet[11] === 1 ? 1 : -1;
  p.hand = packet[12] === 1 ? 1 : -1;
  q.swing = packet[13]! / 1000;
  p.swing = (packet[14]! & 1023) / 1000;
  p.stamina = Math.max(0, fullStamina - (packet[14]! >>> 10));
  g.call = calls[packet[21]! & 7] ?? "";
  g.secondServe = !!(packet[21]! & 8);
  g.phase = phase;
  g.localScore = packet[2]!;
  g.awayScore = packet[3]!;
  g.server = flags & 8 ? -1 : 1;
  g.winner = flags & 16 ? -1 : 1;
  g.ball.hot = !!(flags & 32);
  const limit = (flags >>> 8) & 255;
  g.reachLimit = limit === 255 ? -1 : limit > 0 ? (limit - 1) / 1000 : Infinity;
  g.rally = packet[19]!;
  g.lastHit = g.rally % 2 ? g.server : g.server === 1 ? -1 : 1;
  if (contact) (g.lastHit === 1 ? p : q).contactY = to[1]!;
  g.shotKmh = (packet[21]! >>> 4) & 255;
  g.shotName = shotNames[(packet[21]! >>> 13) & 7] ?? "";
  g.pending = packet[21]! & 4096 ? "miss" : null;
  if (!g.rally || (phase === "rally" && g.lastHit === 1)) {
    g.myKmh = g.shotKmh;
    g.myShot = g.shotName;
  }
  // Allow for the snapshot travelling out and the stroke travelling back.
  // This only advances the guest's cue. The host still judges both swings.
  // The opening countdown travels one way. Only a rally needs the
  // extra return-trip allowance for sending a gesture back to the host.
  const transit = Math.min(160, rtt) * (phase === "countdown" ? 0.5 : 1);
  guestContactAt = packet[20]! > 4000 ? Infinity : now + packet[20]! - transit;
  if (lastEffect !== undefined && lastEffect !== packet[15]) {
    impact(g, sound, packet[16]! / 1000, -packet[17]! / 1000, -packet[18]! / 1000);
  }
  return packet[15];
}

function startStream(state: RTCDataChannel, disconnected: () => void, ping: (ms: number) => void, racket: boolean, joining: boolean) {
  const host = !racket && !joining;
  const outgoing = new Int16Array(snapshotWords);
  let sequence = 0;
  let received: number | undefined;
  let lastEffect: number | undefined;
  let lastPacket = performance.now();
  let next = lastPacket;
  let timer: number;
  let pingAt = -Infinity;
  let rtt = 0;
  let nonce = 0;
  state.onmessage = ({ data }) => {
    if (!(data instanceof ArrayBuffer)) return;
    if (data.byteLength === 2) {
      const message = new Uint8Array(data);
      lastPacket = performance.now();
      if (message[0] === 1 && state.readyState === "open") {
        message[0] = 2;
        state.send(message);
      } else if (message[0] === 2 && message[1] === nonce) {
        const ms = Math.round(performance.now() - pingAt);
        rtt = rtt ? 0.75 * rtt + 0.25 * ms : ms;
        if (racket) sessions.racket.rtt = rtt;
        ping(ms);
      }
      return;
    }
    if (host || racket || data.byteLength !== snapshotWords * 2) return;
    const packet = new Int16Array(data);
    const seq = packet[0]!;
    if (received !== undefined) {
      const distance = (seq - received) & 0xffff;
      if (distance === 0 || distance >= 0x8000) return;
    }
    received = seq;
    lastPacket = performance.now();
    lastEffect = applySnapshot(packet, lastEffect, rtt);
  };
  function snapshot() {
    encode(outgoing, sequence++);
    state.send(outgoing);
  }
  // A serve or return should be visible straight away. Skip the next
  // scheduled snapshot if it would repeat this contact within half a tick.
  let contactAt = -Infinity;
  if (host) sessions.match.sendContact = () => {
    if (state.readyState !== "open" || state.bufferedAmount >= 512) return;
    contactAt = performance.now();
    snapshot();
  };
  function tick() {
    const now = performance.now();
    // Background tabs can suspend pings. Let WebRTC close the phone session
    // on a real transport failure, independently of the match timeout.
    if (!racket && now - lastPacket > 12000) return disconnected();
    if (state.readyState === "open" && state.bufferedAmount < 512) {
      if (host && now - contactAt > interval / 2) snapshot();
      if (now - pingAt >= 1000) {
        pingAt = now;
        nonce = (nonce + 1) & 255;
        state.send(Uint8Array.of(1, nonce));
      }
    }
    // Keep the original cadence across occasional long render frames. Drop
    // accumulated time after a stall instead of queueing old snapshots.
    next += host ? interval : 1000;
    if (now - next > 100) next = now + (host ? interval : 1000);
    timer = window.setTimeout(tick, Math.max(0, next - performance.now()));
  }
  function endPairing(event: PageTransitionEvent) {
    if (!event.persisted) leaveRoom("racket");
  }
  if (racket) window.addEventListener("pagehide", endPairing);
  tick();
  return () => {
    if (racket) window.removeEventListener("pagehide", endPairing);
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
    g.racket = false;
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
  onStamina?: (stamina: number) => void,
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
        if (room && (action === 1 || action === 2)) {
          if (racket) navigator.vibrate?.(action === 2 ? 65 : 40);
          else send("racket", action);
          return;
        }
        if (racket && room) {
          if (action === "listen" || action === "rest") session.listening = action === "listen";
          if (action && typeof action === "object" && "stamina" in action) {
            const value = action.stamina;
            if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= fullStamina) onStamina?.(value);
          }
          return;
        }
        if (!racket && !room && action === "stamina") {
          session.supportsStamina = true;
          return;
        }
        if (!racket && !room && action === "timing") {
          session.supportsTiming = true;
          return;
        }
        if (racket && (action === "motion" || action === "touch")) {
          session.motion = action === "motion";
          return;
        }
        if (action === "ready" && !session.ready) {
          session.ready = true;
          if (!racket) startWhenReady();
          if (session.stopStream) ready();
        }
        if (room) return;
        if (racket && action === "pause") {
          if (session.ready && session.stopStream && !g.phoneStandby && g.role !== "demo") command("pause");
          return;
        }
        const shot = readStroke(action, racket);
        if (shot && session.ready && session.stopStream) {
          if (!racket) strike(g, -1, shot);
          else if (!g.phoneStandby) playMotion(shot);
        }
        if (racket) return;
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
            g.phase = "waiting";
          } else if (!room) g.racket = true;
          session.stopStream = startStream(state, disconnected, ping, racket, !!room);
          if (!racket && room) {
            send("match", "timing");
            send("match", "stamina");
          }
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
