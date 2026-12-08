// Website › shared logic (lib › hooks)
// What it does: Loads and saves the user's own preferences.
"use client";

import { useCallback } from "react";
import { updatePreferences as savePreferences, type Preferences, type PreferencesPatch } from "../api-client";
import { useAuth } from "../auth/AuthProvider";

function applyPatch(current: Preferences, patch: PreferencesPatch): Preferences {
  const notifications = { ...current.notifications };
  for (const [category, change] of Object.entries(patch.notifications ?? {})) {
    const key = category as keyof Preferences["notifications"];
    notifications[key] = { ...notifications[key], ...change };
  }
  return {
    appearance: { ...current.appearance, ...patch.appearance },
    general: { ...current.general, ...patch.general },
    notifications,
  };
}

/**
 * Account preferences, saved to the server. Changes apply instantly and roll
 * back if the save fails, so the UI never shows a setting that wasn't kept.
 */
export function usePreferences() {
  const { user, updateUser } = useAuth();

  const update = useCallback(async (patch: PreferencesPatch) => {
    const previous = user.preferences;
    updateUser((current) => ({ ...current, preferences: applyPatch(current.preferences, patch) }));
    try {
      const saved = await savePreferences(patch);
      updateUser((current) => ({ ...current, preferences: saved }));
      return saved;
    } catch (error) {
      updateUser((current) => ({ ...current, preferences: previous }));
      throw error;
    }
  }, [user.preferences, updateUser]);

  return { preferences: user.preferences, update };
}
