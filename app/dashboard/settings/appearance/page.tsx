"use client";

import { Check, Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import Card from "../../../components/ui/Card";
import Toggle from "../../../components/ui/Toggle";
import type { Density, Theme } from "../../../lib/api-client";
import { usePreferences } from "../../../lib/hooks/usePreferences";
import { useSaveState } from "../../../lib/hooks/useSaveState";

const THEMES: Array<{ value: Theme; label: string; description: string; icon: LucideIcon; preview: string }> = [
  { value: "light", label: "Light", description: "Bright surfaces for well-lit rooms.", icon: Sun, preview: "bg-[#f4f7fb]" },
  { value: "dark", label: "Dark", description: "Low-glare navy for long shifts.", icon: Moon, preview: "bg-[#0c1929]" },
  { value: "system", label: "System", description: "Follows your device setting.", icon: Monitor, preview: "bg-linear-to-r from-[#f4f7fb] from-50% to-[#0c1929] to-50%" },
];

const DENSITIES: Array<{ value: Density; label: string; description: string }> = [
  { value: "comfortable", label: "Comfortable", description: "Roomier spacing and larger text." },
  { value: "compact", label: "Compact", description: "Fits more rows on screen — good for busy queues." },
];

const PALETTE: Array<[string, string]> = [
  ["Navy", "#14283F"],
  ["Deep navy", "#0C1929"],
  ["Teal", "#16C7B7"],
  ["Blue", "#438BFF"],
];

export default function AppearanceSettingsPage() {
  const { preferences, update } = usePreferences();
  const save = useSaveState("Appearance saved.");
  const { theme, density, sidebarCollapsed } = preferences.appearance;

  return (
    <>
      <Card title="Theme" description="Applies to your workspace, sign-in pages and settings on every device.">
        <div role="radiogroup" aria-label="Theme" className="grid gap-3 sm:grid-cols-3">
          {THEMES.map((option) => {
            const selected = theme === option.value;
            const Icon = option.icon;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => void save.run(() => update({ appearance: { theme: option.value } }))}
                className={`group relative overflow-hidden rounded-2xl border text-left transition ${
                  selected ? "border-brand-blue ring-2 ring-brand-blue/30" : "border-line hover:border-brand-blue/40"
                }`}
              >
                <span aria-hidden="true" className={`block h-20 ${option.preview}`}>
                  <span className="flex h-full gap-2 p-3">
                    <span className="w-6 rounded-md bg-[#14283F]" />
                    <span className="flex flex-1 flex-col gap-1.5">
                      <span className="h-2.5 w-2/3 rounded bg-[#438BFF]/70" />
                      <span className="h-2.5 w-1/2 rounded bg-[#16C7B7]/70" />
                      <span className="mt-auto h-5 rounded-md bg-white/70 ring-1 ring-black/5" />
                    </span>
                  </span>
                </span>
                <span className="flex items-start gap-3 p-4">
                  <Icon aria-hidden="true" className="mt-0.5 size-4 text-brand-blue" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-ink">{option.label}</span>
                    <span className="block text-xs text-ink-muted">{option.description}</span>
                  </span>
                  {selected && <Check aria-hidden="true" className="size-4 text-brand-blue" />}
                </span>
              </button>
            );
          })}
        </div>
      </Card>

      <Card title="Density" description="Adjusts spacing and text size across the workspace.">
        <div role="radiogroup" aria-label="Density" className="grid gap-3 sm:grid-cols-2">
          {DENSITIES.map((option) => {
            const selected = density === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => void save.run(() => update({ appearance: { density: option.value } }))}
                className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition ${
                  selected ? "border-brand-blue ring-2 ring-brand-blue/30" : "border-line hover:border-brand-blue/40"
                }`}
              >
                <span aria-hidden="true" className={`mt-0.5 flex size-4 items-center justify-center rounded-full border ${selected ? "border-brand-blue" : "border-line"}`}>
                  {selected && <span className="size-2 rounded-full bg-brand-blue" />}
                </span>
                <span>
                  <span className="block text-sm font-semibold text-ink">{option.label}</span>
                  <span className="block text-xs text-ink-muted">{option.description}</span>
                </span>
              </button>
            );
          })}
        </div>
      </Card>

      <Card title="Layout">
        <Toggle
          label="Collapse the sidebar"
          description="Show navigation as icons only on larger screens. You can also use the Collapse button at the bottom of the sidebar."
          checked={sidebarCollapsed}
          onChange={(checked) => void save.run(() => update({ appearance: { sidebarCollapsed: checked } }))}
        />
      </Card>

      <Card title="Brand palette" description="MedSync's accent colors are consistent across every theme so status colors stay recognizable.">
        <ul className="flex flex-wrap gap-4">
          {PALETTE.map(([name, hex]) => (
            <li key={hex} className="flex items-center gap-2.5">
              <span aria-hidden="true" className="size-8 rounded-lg ring-1 ring-black/10" style={{ background: hex }} />
              <span className="text-sm">
                <span className="block font-medium text-ink">{name}</span>
                <span className="block font-mono text-xs text-ink-muted">{hex}</span>
              </span>
            </li>
          ))}
        </ul>
      </Card>

      <p role={save.status === "error" ? "alert" : "status"} className="text-sm font-medium">
        {save.status === "saved" && <span className="text-emerald-600">{save.message}</span>}
        {save.status === "error" && <span className="text-red-600">{save.message} Your previous setting was restored.</span>}
      </p>
    </>
  );
}
