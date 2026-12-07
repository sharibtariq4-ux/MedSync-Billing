import { randomBytes } from "node:crypto";
import { ServiceUnavailableException } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";

export type CallMode = "AUDIO" | "VIDEO";
export type VideoRoom = { provider: "jitsi" | "daily"; roomName: string; joinUrl: string };

/**
 * Where audio and video calls happen. VIDEO_PROVIDER switches the service; nothing else in
 * MedSync depends on which one is used.
 *
 *   jitsi (default)  Rooms on a Jitsi server, no key needed. VIDEO_BASE_URL (or the hospital's
 *                    "Video visit server" setting) picks the server. Without one it's the public
 *                    meet.jit.si, which is meant for testing and may ask the first person to sign in.
 *   daily            Rooms made with the Daily API (DAILY_API_KEY): free monthly minutes, then paid.
 */
export function videoProviderName(config: Pick<ConfigService, "get">): "jitsi" | "daily" {
  return (config.get<string>("VIDEO_PROVIDER") ?? "jitsi").trim().toLowerCase() === "daily" ? "daily" : "jitsi";
}

export async function createVideoRoom(
  config: Pick<ConfigService, "get">,
  options: { mode: CallMode; endsAt: Date; hospitalServer?: string | null },
): Promise<VideoRoom> {
  // Hard to guess: on servers without sign-in, the room name is what keeps strangers out.
  const roomName = `MedSync${randomBytes(12).toString("hex")}`;

  if (videoProviderName(config) === "daily") {
    const key = config.get<string>("DAILY_API_KEY")?.trim();
    if (!key) throw new ServiceUnavailableException("Video calls are set to use Daily, but DAILY_API_KEY isn't set. Add it, or set VIDEO_PROVIDER=jitsi.");
    const response = await fetch("https://api.daily.co/v1/rooms", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        name: roomName,
        privacy: "public",
        properties: { exp: Math.floor(options.endsAt.getTime() / 1000) + 3600, start_video_off: options.mode === "AUDIO", enable_prejoin_ui: true },
      }),
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    const body = response?.ok ? ((await response.json()) as { url?: string; name?: string }) : null;
    if (!body?.url) throw new ServiceUnavailableException("The video service didn't create the room. Check DAILY_API_KEY and try again.");
    return { provider: "daily", roomName: body.name ?? roomName, joinUrl: body.url };
  }

  const server = (options.hospitalServer?.trim() || config.get<string>("VIDEO_BASE_URL")?.trim() || "https://meet.jit.si").replace(/\/$/, "");
  // Jitsi reads these settings from the link: an audio call starts with the camera off.
  const settings = options.mode === "AUDIO" ? "#config.startWithVideoMuted=true&config.startAudioOnly=true" : "";
  return { provider: "jitsi", roomName, joinUrl: `${server}/${roomName}${settings}` };
}
