import type { DataConnection, Peer } from "peerjs";
import { clamp, gameStateRef, resetMatch, type Phase, type Sound } from "./gameRef";
import { impact, serve } from "./physics";

const phases: Phase[] = ["ready", "rally", "point", "over", "paused"];
const sounds: Sound[] = ["paddle", "bounce", "net"];
type Command = "serve" | "pause" | "resume" | "restart";
type Status = (status: "waiting" | "connected" | "failed" | "closed", link?: string) => void;

let session: Peer | undefined;
let control: DataConnection | undefined;
let channel: RTCDataChannel | undefined;
let sequence = 0;
let received = -1;
let lastEffect = -1;
let lastSent = 0;
let generation = 0;
let watchdog: number | undefined;
let lastPacket = 0;

export function command(action: Command) {
  const g = gameStateRef.current;
  if (g.role === "guest") {
    if (control?.open) control.send(action);
    return;
  }
  if (action === "serve") serve(g);
  if (action === "restart") resetMatch();
  if (action === "pause" && g.phase !== "paused") {
    g.resume = g.phase;
    g.phase = "paused";
  }
  if (action === "resume" && g.phase === "paused") g.phase = g.resume;
}

function receive(data: unknown) {
  if (!(data instanceof ArrayBuffer)) return;
  const g = gameStateRef.current;
  if (data.byteLength !== (g.role === "host" ? 4 : 22) * 4) return;
  const v = new Float32Array(data);
  if (!v.every(Number.isFinite) || v[0]! <= received) return;
  received = v[0]!;
  lastPacket = performance.now();
  const opponent = g.opponentPaddle;
  opponent.target = clamp(-v[1]!, -0.83, 0.83);
  opponent.tilt = clamp(v[2]!, -1, 1);
  opponent.smash = clamp(v[3]!, 0, 0.32);
  if (g.role === "host") return;
  const phase = phases[v[4]!];
  const sound = sounds[v[17]!];
  if (!phase || !sound) return;
  g.phase = phase;
  g.localScore = v[5]!;
  g.awayScore = v[6]!;
  g.server = v[7] === 1 ? -1 : 1;
  g.winner = v[8] === 1 ? -1 : 1;
  g.rally = v[9]!;
  const b = g.ball;
  b.x = -v[10]!;
  b.y = v[11]!;
  b.z = -v[12]!;
  b.hot = !!v[13];
  opponent.swing = v[14]!;
  g.playerPaddle.swing = v[15]!;
  if (lastEffect >= 0 && v[16] !== lastEffect) {
    impact(g, sound, v[18]!, -v[19]!, -v[20]!);
  }
  lastEffect = v[16]!;
  opponent.x = -v[21]!;
}

export function sendFrame() {
  if (channel?.readyState !== "open" || channel.bufferedAmount > 1024) return;
  const now = performance.now();
  if (now - lastSent < 1000 / 120 - 0.5) return;
  lastSent = now;
  const g = gameStateRef.current;
  const { playerPaddle: p, ball: b, effect: e } = g;
  const input = [sequence++, p.target, p.tilt, p.smash];
  if (g.role === "host") {
    input.push(phases.indexOf(g.phase), g.awayScore, g.localScore, g.server, g.winner,
      g.rally, b.x, b.y, b.z, +b.hot, p.swing, g.opponentPaddle.swing,
      e.id, sounds.indexOf(e.sound), e.speed, e.x, e.z, p.x);
  }
  channel.send(new Float32Array(input));
}

export function leaveRoom() {
  generation++;
  const previous = session;
  session = undefined;
  window.clearInterval(watchdog);
  if (control?.open) control.send("leave");
  channel?.close();
  channel = undefined;
  control = undefined;
  previous?.destroy();
  gameStateRef.current.role = "solo";
  resetMatch();
}

export async function openRoom(room: string | null, status: Status) {
  leaveRoom();
  const id = generation;
  const failed = () => {
    if (id !== generation) return;
    leaveRoom();
    status("failed");
  };
  try {
    const { Peer } = await import("peerjs");
    if (id !== generation) return;
    // PeerJS supplies STUN and TURN defaults for direct and relayed paths.
    const peer = session = new Peer();
    peer.on("error", failed);
    peer.on("open", peerId => {
      if (room) connect(peer.connect(room, { reliable: true }));
      else status("waiting", location.origin + "/?join=" + encodeURIComponent(peerId));
    });
    peer.on("connection", connection => {
      if (!room && !control) connect(connection);
      else connection.close();
    });
    function connect(connection: DataConnection) {
      control = connection;
      connection.on("error", failed);
      function disconnected() {
        if (generation !== id) return;
        leaveRoom();
        status("closed");
      }
      connection.on("close", disconnected);
      connection.on("data", action => {
        if (action === "leave") return disconnected();
        if (room || id !== generation) return;
        const g = gameStateRef.current;
        if (action === "serve" && g.server === -1) command("serve");
        if (action === "restart" && g.phase === "over") command("restart");
        if (action === "pause" || action === "resume") command(action);
      });
      connection.on("open", () => {
        // PeerJS's reliable flag only controls ordering. Negotiate a dedicated
        // state stream on both ends of the established SCTP connection.
        const state = connection.peerConnection.createDataChannel("spin-state", {
          ordered: false, maxRetransmits: 0, negotiated: true, id: 10,
        });
        if (state.ordered || state.maxRetransmits !== 0) return failed();
        state.onmessage = event => { if (id === generation) receive(event.data); };
        state.onopen = () => {
          if (id !== generation) return;
          channel = state;
          received = lastEffect = -1;
          sequence = 0;
          gameStateRef.current.role = room ? "guest" : "host";
          resetMatch();
          lastPacket = performance.now();
          watchdog = window.setInterval(() => {
            if (performance.now() - lastPacket > 12000) disconnected();
          }, 2000);
          status("connected");
        };
        state.onerror = failed;
        state.onclose = disconnected;
      });
    }
  } catch {
    failed();
  }
}
