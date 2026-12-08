// Shared by several portals › Account › Profile
// Part of this tab: Upload, change or remove the profile picture.
"use client";

import { useRef, useState } from "react";
import { Camera, Trash2 } from "lucide-react";
import Avatar from "@/app/components/ui/Avatar";
import Button from "@/app/components/ui/Button";
import { removeAvatar, uploadAvatar } from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";

const MAX_BYTES = 2 * 1024 * 1024;
const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];

/**
 * Upload, change or remove the profile picture. Client checks are for fast
 * feedback only; the server decodes, validates and re-encodes every upload.
 */
export default function AvatarUploader({ name }: { name: string }) {
  const { user, updateUser } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);

  async function onFile(file: File | undefined) {
    if (inputRef.current) inputRef.current.value = "";
    if (!file) return;
    setMessage(null);
    if (!ACCEPTED.includes(file.type)) {
      setMessage({ tone: "error", text: "Choose a JPEG, PNG or WebP picture." });
      return;
    }
    if (file.size > MAX_BYTES) {
      setMessage({ tone: "error", text: "Pictures must be 2 MB or smaller." });
      return;
    }

    setBusy("upload");
    try {
      const { avatarUrl } = await uploadAvatar(file);
      updateUser((current) => ({ ...current, avatarUrl }));
      setMessage({ tone: "success", text: "Profile picture updated." });
    } catch (error) {
      setMessage({ tone: "error", text: error instanceof Error ? error.message : "Upload failed." });
    } finally {
      setBusy(null);
    }
  }

  async function onRemove() {
    setBusy("remove");
    setMessage(null);
    try {
      await removeAvatar();
      updateUser((current) => ({ ...current, avatarUrl: null }));
      setConfirmRemove(false);
      setMessage({ tone: "success", text: "Profile picture removed." });
    } catch (error) {
      setMessage({ tone: "error", text: error instanceof Error ? error.message : "Could not remove the picture." });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
      <div className="relative">
        <Avatar name={name} src={user.avatarUrl} size={96} />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy !== null}
          aria-label={user.avatarUrl ? "Change profile picture" : "Upload profile picture"}
          className="absolute -bottom-1 -right-1 flex size-9 items-center justify-center rounded-full border-2 border-surface bg-navy text-white shadow-md transition hover:bg-brand-blue disabled:opacity-60"
        >
          <Camera className="size-4" aria-hidden="true" />
        </button>
      </div>

      <div className="text-center sm:text-left">
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED.join(",")}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => void onFile(event.target.files?.[0])}
        />
        <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
          <Button
            size="sm"
            variant="secondary"
            loading={busy === "upload"}
            loadingLabel="Uploading…"
            disabled={busy !== null}
            onClick={() => inputRef.current?.click()}
          >
            {user.avatarUrl ? "Change photo" : "Upload photo"}
          </Button>
          {user.avatarUrl && !confirmRemove && (
            <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => setConfirmRemove(true)} icon={<Trash2 className="size-4" aria-hidden="true" />}>
              Remove
            </Button>
          )}
          {confirmRemove && (
            <span className="inline-flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-2 py-1 text-sm">
              <span className="text-ink">Remove your photo?</span>
              <Button size="sm" variant="danger" loading={busy === "remove"} onClick={() => void onRemove()}>
                Remove
              </Button>
              <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => setConfirmRemove(false)}>
                Cancel
              </Button>
            </span>
          )}
        </div>
        <p className="mt-2 text-xs text-ink-muted">JPEG, PNG or WebP, up to 2 MB. Location data in photos is removed.</p>
        {message && (
          <p role={message.tone === "error" ? "alert" : "status"} className={`mt-2 text-sm font-medium ${message.tone === "error" ? "text-red-600" : "text-emerald-600"}`}>
            {message.text}
          </p>
        )}
      </div>
    </div>
  );
}
