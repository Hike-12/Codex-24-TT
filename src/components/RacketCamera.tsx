import { useEffect, useState } from "react";
import { Camera, CameraOff, Crosshair } from "lucide-react";
import { markerCommand } from "@/lib/peerManager";
import { markerDetector, resetMarker, trackMarker } from "@/lib/phoneMarker";

type Status = "off" | "starting" | "searching" | "tracking" | "lost" | "unavailable";

export function RacketCamera() {
  const [status, setStatus] = useState<Status>("off");
  const enabled = status !== "off" && status !== "unavailable";

  useEffect(() => {
    if (!enabled) return;
    let closed = false;
    const video = document.createElement("video");
    video.muted = video.playsInline = true;
    let stream: MediaStream | undefined;
    let frame = 0;

    function stop() {
      closed = true;
      video.cancelVideoFrameCallback?.(frame);
      stream?.getTracks().forEach(track => track.stop());
      video.srcObject = null;
      markerCommand("hide");
      resetMarker();
    }

    async function start() {
      const media = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: "user", width: { ideal: 640 }, frameRate: { ideal: 30 } },
      });
      if (closed) {
        media.getTracks().forEach(track => track.stop());
        return;
      }
      stream = media;
      media.getVideoTracks()[0]!.onended = () => setStatus("unavailable");
      video.srcObject = media;
      await video.play();
      if (closed) return;
      const canvas = document.createElement("canvas");
      canvas.width = Math.min(480, video.videoWidth);
      canvas.height = Math.round(canvas.width * video.videoHeight / video.videoWidth);
      const context = canvas.getContext("2d", { willReadFrequently: true })!;
      const detect = markerDetector(canvas.width, canvas.height);
      let lastSeen = 0, matches = 0;
      let candidate: ReturnType<typeof detect>;
      markerCommand("show");
      setStatus("searching");
      function read(now: number) {
        if (closed) return;
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dot = detect(context.getImageData(0, 0, canvas.width, canvas.height).data);
        if (dot) {
          if (!lastSeen && candidate &&
            Math.hypot(dot.x - candidate.x, dot.y - candidate.y) > dot.diameter * 0.35) matches = 0;
          candidate = dot;
          if (++matches >= 3) {
            if (trackMarker(dot, now)) markerCommand("lock");
            if (!lastSeen) setStatus("tracking");
            lastSeen = now;
          }
        } else if (!lastSeen || now - lastSeen > 300) {
          if (lastSeen) setStatus("lost");
          lastSeen = matches = 0;
        }
        frame = video.requestVideoFrameCallback(read);
      }
      frame = video.requestVideoFrameCallback(read);
    }
    void start().catch(() => { if (!closed) setStatus("unavailable"); });
    return stop;
  }, [enabled]);

  return <div className="camera-controls">
    <div>
      {status === "tracking" && <button aria-label="Center racket" onClick={resetMarker}><Crosshair /></button>}
      <button aria-pressed={enabled} onClick={() => setStatus(enabled ? "off" : "starting")}>
        {enabled ? <><CameraOff />Stop camera</> : <><Camera />Track with camera</>}
      </button>
    </div>
    <p role="status">
      {status === "starting" && "Allow the laptop camera"}
      {status === "searching" && "Hold the phone still with both dots facing the webcam"}
      {status === "tracking" && "Tracking phone"}
      {status === "lost" && "Using sensors. Show both dots to resume tracking"}
      {status === "unavailable" && "Camera unavailable. Phone controls still work"}
    </p>
  </div>;
}
