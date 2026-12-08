// Website › shared component (components)
// What it does: Reads a QR code from the camera or from a photo (used for sign-up and joining a hospital).
"use client";

import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import { Camera, ImageUp } from "lucide-react";
import jsQR from "jsqr";
import Alert from "./ui/Alert";
import Button from "./ui/Button";
import { useT } from "../lib/language";

const MAX_SIDE = 1600;
const MAX_FILE_BYTES = 15 * 1024 * 1024;

/** Looks for a QR code in a picture or video frame. The picture never leaves this device. */
function decode(source: CanvasImageSource, width: number, height: number, canvas: HTMLCanvasElement): string | null {
  if (!width || !height) return null;
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  // See-through pictures would turn black and hide a black code.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  return jsQR(image.data, image.width, image.height)?.data ?? null;
}

/** [Scan QR Code] uses the camera; [Scan from Gallery] reads a saved picture. */
export default function QrScanner({ onScan, disabled }: { onScan: (value: string) => void; disabled?: boolean }) {
  const t = useT();
  const fileId = useId();
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  async function readPicture(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    if (file.size > MAX_FILE_BYTES) {
      setError(t("Choose a picture smaller than 15 MB."));
      return;
    }
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      const value = decode(image, image.naturalWidth, image.naturalHeight, document.createElement("canvas"));
      if (value) onScan(value);
      else setError(t("No QR code was found in that picture. Try a clearer one."));
    } catch {
      setError(t("That picture couldn't be opened. Try another one."));
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <Button variant="secondary" disabled={disabled} icon={<Camera className="size-4" aria-hidden="true" />} onClick={() => { setError(""); setScanning((value) => !value); }}>
          {scanning ? t("Stop camera") : t("Scan QR Code")}
        </Button>
        <Button variant="secondary" disabled={disabled} icon={<ImageUp className="size-4" aria-hidden="true" />} onClick={() => fileRef.current?.click()}>
          {t("Scan from Gallery")}
        </Button>
        <label htmlFor={fileId} className="sr-only">{t("Scan from Gallery")}</label>
        <input id={fileId} ref={fileRef} type="file" accept="image/*" className="sr-only" tabIndex={-1} onChange={(event) => void readPicture(event)} />
      </div>
      {scanning && (
        <CameraView
          onScan={(value) => { setScanning(false); onScan(value); }}
          onError={(message) => { setScanning(false); setError(t(message)); }}
        />
      )}
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}

function CameraView({ onScan, onError }: { onScan: (value: string) => void; onError: (message: string) => void }) {
  const t = useT();
  const videoRef = useRef<HTMLVideoElement>(null);
  const handlers = useRef({ onScan, onError });
  useEffect(() => {
    handlers.current = { onScan, onError };
  });

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer: number | undefined;
    const canvas = document.createElement("canvas");

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        // Browsers allow the camera only on https:// and on localhost.
        handlers.current.onError("The camera works only on a secure (https) page. Use Scan from Gallery instead.");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      } catch {
        if (!stopped) handlers.current.onError("The camera couldn't be opened. Allow camera access, or use Scan from Gallery.");
        return;
      }
      const video = videoRef.current;
      if (stopped || !video) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      video.srcObject = stream;
      await video.play().catch(() => undefined);
      const look = () => {
        if (stopped) return;
        const value = decode(video, video.videoWidth, video.videoHeight, canvas);
        if (value) handlers.current.onScan(value);
        else timer = window.setTimeout(look, 200);
      };
      look();
    }
    void start();

    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-black">
      <video ref={videoRef} muted playsInline aria-label={t("Camera view for scanning a QR code")} className="aspect-square w-full object-cover" />
      <p className="bg-surface px-4 py-2 text-center text-xs text-ink-muted">{t("Hold the QR code inside the picture.")}</p>
    </div>
  );
}
