// Doctor portal › Encounters
// Part of this tab: AI scribe: dictate or paste what happened in the visit, get a structured draft note back, review it, then insert it into the draft.
"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Sparkles, Square } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Dialog from "@/app/components/ui/Dialog";
import { fieldControlClass } from "@/app/components/ui/TextField";
import { getAiStatus } from "@/app/lib/api-client";
import { draftNoteWithScribe, type ScribeDraft } from "@/app/lib/practice-client";

type NoteKey = "chiefComplaint" | "clinicalNote" | "assessment" | "plan";
const SECTIONS: Array<{ key: NoteKey; label: string }> = [
  { key: "chiefComplaint", label: "Chief complaint" },
  { key: "clinicalNote", label: "History & examination" },
  { key: "assessment", label: "Assessment" },
  { key: "plan", label: "Plan" },
];

/* Minimal typing for the browser speech API (not in the TS DOM lib everywhere). */
type Recognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type RecognitionCtor = new () => Recognition;
function speechRecognition(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const scope = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

/**
 * AI scribe: dictate or paste what happened in the visit, get a structured
 * draft note back, review it, then insert it into the draft. Nothing is saved
 * until the clinician saves the draft themselves.
 */
export default function ScribeButton({ encounterId, onInsert }: { encounterId: string; onInsert: (draft: Partial<Record<NoteKey, string>>) => void }) {
  const [available, setAvailable] = useState(false);
  const [open, setOpen] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [interim, setInterim] = useState("");
  const [listening, setListening] = useState(false);
  const [draft, setDraft] = useState<ScribeDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [canDictate, setCanDictate] = useState(false);
  const recognition = useRef<Recognition | null>(null);

  useEffect(() => {
    let cancelled = false;
    getAiStatus()
      .then((status) => !cancelled && setAvailable(status.scribeAvailable))
      .catch(() => undefined);
    const timer = window.setTimeout(() => !cancelled && setCanDictate(Boolean(speechRecognition())), 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      recognition.current?.stop();
    };
  }, []);

  if (!available) return null;

  function startDictation() {
    const Ctor = speechRecognition();
    if (!Ctor) return;
    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = navigator.language || "en-US";
    rec.onresult = (event) => {
      let finalText = "";
      let pending = "";
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (result.isFinal) finalText += result[0].transcript;
        else pending += result[0].transcript;
      }
      if (finalText) setTranscript((current) => `${current}${current && !current.endsWith(" ") ? " " : ""}${finalText.trim()}`);
      setInterim(pending);
    };
    rec.onerror = (event) => {
      if (event.error !== "no-speech" && event.error !== "aborted") setError(event.error === "not-allowed" ? "Microphone access was blocked. Allow it in your browser, or type instead." : `Dictation stopped (${event.error}).`);
    };
    rec.onend = () => {
      setListening(false);
      setInterim("");
    };
    recognition.current = rec;
    setError("");
    rec.start();
    setListening(true);
  }

  function stopDictation() {
    recognition.current?.stop();
    setListening(false);
  }

  async function generate() {
    stopDictation();
    setBusy(true);
    setError("");
    try {
      setDraft(await draftNoteWithScribe(encounterId, transcript.trim()));
    } catch (generateError) {
      setError(generateError instanceof Error ? generateError.message : "The scribe couldn't draft a note.");
    } finally {
      setBusy(false);
    }
  }

  function close() {
    stopDictation();
    setOpen(false);
  }

  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        <Sparkles className="size-4" aria-hidden="true" /> AI scribe
      </Button>
      <Dialog
        open={open}
        onClose={close}
        size="lg"
        title="AI scribe"
        description="Dictate or paste what happened in the visit. The scribe drafts the note; you review it before anything goes into the chart."
        footer={
          draft ? (
            <>
              <Button variant="secondary" onClick={() => setDraft(null)}>Back to transcript</Button>
              <Button
                onClick={() => {
                  onInsert({ chiefComplaint: draft.chiefComplaint, clinicalNote: draft.clinicalNote, assessment: draft.assessment, plan: draft.plan });
                  setDraft(null);
                  setTranscript("");
                  close();
                }}
              >
                Insert into draft
              </Button>
            </>
          ) : (
            <>
              <Button variant="secondary" onClick={close}>Cancel</Button>
              <Button loading={busy} disabled={transcript.trim().length < 20} onClick={() => void generate()}>Draft note</Button>
            </>
          )
        }
      >
        {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
        {draft ? (
          <div className="space-y-4">
            {draft.reviewNotes.length > 0 && (
              <Alert tone="warning">
                <p className="font-semibold">Check before inserting</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  {draft.reviewNotes.map((note) => <li key={note}>{note}</li>)}
                </ul>
              </Alert>
            )}
            {SECTIONS.map(({ key, label }) => (
              <div key={key}>
                <label htmlFor={`scribe-${key}`} className="mb-1 block text-sm font-semibold text-ink">{label}</label>
                <textarea
                  id={`scribe-${key}`}
                  rows={key === "chiefComplaint" ? 1 : key === "clinicalNote" ? 6 : 3}
                  className={fieldControlClass}
                  value={draft[key]}
                  onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
                />
              </div>
            ))}
            <p className="text-xs text-ink-muted">Drafted by {draft.model}. Inserted text is added to your draft; empty sections are filled, existing text is kept.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {canDictate ? (
              <div className="flex flex-wrap items-center gap-3">
                {listening ? (
                  <Button variant="danger" size="sm" onClick={stopDictation}><Square className="size-4" aria-hidden="true" /> Stop dictation</Button>
                ) : (
                  <Button variant="secondary" size="sm" onClick={startDictation}><Mic className="size-4" aria-hidden="true" /> Start dictation</Button>
                )}
                {listening && <span className="text-sm font-medium text-red-600" role="status">Listening…</span>}
              </div>
            ) : (
              <p className="text-xs text-ink-muted">Dictation isn&apos;t supported in this browser. Type or paste the visit summary instead.</p>
            )}
            {canDictate && (
              <p className="text-xs text-ink-muted">
                Dictation uses your browser&apos;s built-in speech service, which may process audio on the browser maker&apos;s servers. Check your practice&apos;s policy before dictating patient details.
              </p>
            )}
            <label htmlFor="scribe-transcript" className="block text-sm font-semibold text-ink">Visit transcript or notes</label>
            <textarea
              id="scribe-transcript"
              rows={10}
              maxLength={30_000}
              className={fieldControlClass}
              placeholder="e.g. Follow-up for low back pain, 3 weeks, improving with PT…"
              value={listening && interim ? `${transcript} ${interim}` : transcript}
              readOnly={listening}
              onChange={(event) => setTranscript(event.target.value)}
            />
            <p className="text-xs text-ink-muted">The transcript isn&apos;t stored. Only the note you insert and save becomes part of the record.</p>
          </div>
        )}
      </Dialog>
    </>
  );
}
