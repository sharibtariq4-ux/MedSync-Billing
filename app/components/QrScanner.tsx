// Website › shared component (components)
// What it does: Reads a QR code from the camera or from a photo (used for sign-up and joining a hospital).
"use client";

import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import { Camera, ImageUp } from "lucide-react";
import jsQR from "jsqr";
import Alert from "./ui/Alert";
import Button from "./ui/Button";
import { useT } from "../lib/language";

const MAX_FILE_BYTES = 15 * 1024 * 1024;

type Area = { x: number; y: number; width: number; height: number };

/**
 * Looks for a QR code in one area of a picture or video frame, shrunk so its longer side is at
 * most maxSide. The picture never leaves this device.
 */
function decodeArea(source: CanvasImageSource, area: Area, maxSide: number, canvas: HTMLCanvasElement): string | null {
  if (!area.width || !area.height) return null;
  const scale = Math.min(1, maxSide / Math.max(area.width, area.height));
  canvas.width = Math.max(1, Math.round(area.width * scale));
  canvas.height = Math.max(1, Math.round(area.height * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  // See-through pictures would turn black and hide a black code.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, area.x, area.y, area.width, area.height, 0, 0, canvas.width, canvas.height);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  return jsQR(image.data, image.width, image.height)?.data ?? null;
}

/** The middle part of a picture, where people usually aim the code. */
function middle(width: number, height: number, part: number): Area {
  return { x: (width * (1 - part)) / 2, y: (height * (1 - part)) / 2, width: width * part, height: height * part };
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)));

/**
 * A saved picture: tries the whole picture at a few sizes, then its middle. A code that is small
 * in a large phone photo is often found only in a closer crop (tested with 4032x3024 photos).
 */
async function decodePicture(image: HTMLImageElement): Promise<string | null> {
  const canvas = document.createElement("canvas");
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  const whole = { x: 0, y: 0, width, height };
  for (const side of [1600, 900, 2600]) {
    const value = decodeArea(image, whole, side, canvas);
    if (value) return value;
    if (side >= Math.max(width, height)) break;
    await nextFrame(); // let the "Reading picture" message update between attempts
  }
  for (const part of [0.6, 0.4]) {
    for (const side of [1200, 700]) {
      const value = decodeArea(image, middle(width, height, part), side, canvas);
      if (value) return value;
      await nextFrame();
    }
  }
  return null;
}

/** The browser's own QR reader (Chrome on Android and macOS, for example), when it has one. */
type NativeDetector = { detect: (source: CanvasImageSource) => Promise<Array<{ rawValue: string }>> };
async function nativeDetector(): Promise<NativeDetector | null> {
  const Detector = (globalThis as { BarcodeDetector?: { new (options: { formats: string[] }): NativeDetector; getSupportedFormats?: () => Promise<string[]> } }).BarcodeDetector;
  if (!Detector) return null;
  try {
    const formats = (await Detector.getSupportedFormats?.()) ?? [];
    return formats.includes("qr_code") ? new Detector({ formats: ["qr_code"] }) : null;
  } catch {
    return null;
  }
}

/** A plain message for why the camera didn't open. */
function cameraProblem(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "Camera access is blocked. Allow the camera for this site in your browser settings, or use Scan from Gallery.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No camera was found on this device. Use Scan from Gallery instead.";
  if (name === "NotReadableError" || name === "AbortError") return "The camera is being used by another app. Close it and try again, or use Scan from Gallery.";
  return "The camera couldn't be opened. Allow camera access, or use Scan from Gallery.";
}

/** [Scan QR Code] uses the camera; [Scan from Gallery] reads a saved picture. */
export default function QrScanner({ onScan, disabled }: { onScan: (value: string) => void; disabled?: boolean }) {
  const t = useT();
  const fileId = useId();
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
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
    setReading(true);
    try {
      const image = new Image();
      image.src = url;
      try {
        await image.decode();
      } catch {
        // HEIC photos from iPhones open only in Safari; other browsers can't read them.
        setError(t(/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name)
          ? "This browser can't open HEIC photos. Take a screenshot of the code, or save the photo as JPEG, and try again."
          : "That picture couldn't be opened. Try another one."));
        return;
      }
      const value = await decodePicture(image);
      if (value) onScan(value);
      else setError(t("No QR code was found in that picture. Make sure the whole code is visible and in focus, then try again."));
    } finally {
      URL.revokeObjectURL(url);
      setReading(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <Button variant="secondary" disabled={disabled} icon={<Camera className="size-4" aria-hidden="true" />} onClick={() => { setError(""); setScanning((value) => !value); }}>
          {scanning ? t("Stop camera") : t("Scan QR Code")}
        </Button>
        <Button variant="secondary" disabled={disabled || reading} loading={reading} icon={<ImageUp className="size-4" aria-hidden="true" />} onClick={() => fileRef.current?.click()}>
          {reading ? t("Reading picture…") : t("Scan from Gallery")}
        </Button>
        <label htmlFor={fileId} className="sr-only">{t("Scan from Gallery")}</label>
        <input id={fileId} ref={fileRef} type="file" accept="image/*" className="sr-only" tabIndex={-1} onChange={(event) => void readPicture(event)} />
      </div>
      {scanning && (
        <CameraView
          onScan={(value) => { setScanning(false); onScan(value); }}
          onError={(message) => { setScanning(false); setError(t(message)); }}
          onCancel={() => setScanning(false)}
        />
      )}
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}

function CameraView({ onScan, onError, onCancel }: { onScan: (value: string) => void; onError: (message: string) => void; onCancel: () => void }) {
  const t = useT();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [live, setLive] = useState(false);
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
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        // Browsers allow the camera only on https:// and on localhost.
        handlers.current.onError("The camera works only on a secure (https) page. Use Scan from Gallery instead.");
        return;
      }
      try {
        // The back camera on phones; any camera on laptops ("ideal" never fails for lack of one).
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      } catch (cameraError) {
        if (!stopped) handlers.current.onError(cameraProblem(cameraError));
        return;
      }
      const video = videoRef.current;
      if (stopped || !video) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      video.srcObject = stream;
      await video.play().catch(() => undefined);
      setLive(true);
      const detector = await nativeDetector();
      let frame = 0;
      const look = async () => {
        if (stopped) return;
        let value: string | null = null;
        const width = video.videoWidth;
        const height = video.videoHeight;
        if (width && height) {
          if (detector) value = (await detector.detect(video).catch(() => []))[0]?.rawValue ?? null;
          // Every other frame looks closer at the middle, which finds codes held far away.
          if (!value) value = decodeArea(video, frame % 2 ? middle(width, height, 0.55) : { x: 0, y: 0, width, height }, 1280, canvas);
          frame += 1;
        }
        if (stopped) return;
        if (value) handlers.current.onScan(value);
        else timer = window.setTimeout(() => void look(), 150);
      };
      void look();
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
      <div className="relative">
        <video ref={videoRef} muted playsInline aria-label={t("Camera view for scanning a QR code")} className="aspect-square w-full object-cover" />
        {/* A frame to aim with. */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-[18%] rounded-2xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.25)]" />
        {!live && <p className="absolute inset-0 flex items-center justify-center text-sm text-white/80">{t("Opening the camera…")}</p>}
      </div>
      <div className="flex items-center justify-between gap-3 bg-surface px-4 py-2">
        <p className="text-xs text-ink-muted" aria-live="polite">{t("Hold the QR code inside the frame. It scans by itself.")}</p>
        <button type="button" onClick={onCancel} className="shrink-0 text-xs font-semibold text-brand-blue hover:text-teal">{t("Cancel")}</button>
      </div>
    </div>
  );
}
