// Website › shared logic (lib › hooks)
// What it does: Tracks saving, saved and error states for a form.
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../api-client";
import { celebrate } from "../effects";

type SaveState =
  | { status: "idle" | "saving"; message: "" }
  | { status: "saved"; message: string }
  | { status: "error"; message: string; details: string[] };

/** Consistent save/success/error feedback for forms. "Saved" means the server confirmed it. */
export function useSaveState(successMessage = "Changes saved.") {
  const [state, setState] = useState<SaveState>({ status: "idle", message: "" });
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const run = useCallback(async <T,>(action: () => Promise<T>, message = successMessage): Promise<T | undefined> => {
    window.clearTimeout(timer.current);
    setState({ status: "saving", message: "" });
    try {
      const result = await action();
      setState({ status: "saved", message });
      celebrate();
      timer.current = window.setTimeout(() => setState({ status: "idle", message: "" }), 4000);
      return result;
    } catch (error) {
      setState({
        status: "error",
        message: error instanceof Error ? error.message : "Something went wrong. Please try again.",
        details: error instanceof ApiError ? error.details : [],
      });
      return undefined;
    }
  }, [successMessage]);

  const reset = useCallback(() => setState({ status: "idle", message: "" }), []);

  return { ...state, saving: state.status === "saving", run, reset };
}
