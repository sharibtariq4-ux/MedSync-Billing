// Shared by several portals › Account › Settings › Appearance · route /dashboard/settings/appearance
// Page: The Appearance settings page. Visual theme, light or dark mode and accent color.
"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Eye, Monitor, Moon, RotateCcw, Sun, type LucideIcon } from "lucide-react";
import Companion from "@/app/components/companions/Companion";
import MedBotOrb from "@/app/components/MedBotOrb";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { fieldControlClass } from "@/app/components/ui/TextField";
import Toggle from "@/app/components/ui/Toggle";
import type { Density, Skin, Theme } from "@/app/lib/api-client";
import { usePreferences } from "@/app/lib/hooks/usePreferences";
import { useSaveState } from "@/app/lib/hooks/useSaveState";
import { applyAppearance, DEFAULT_APPEARANCE, type Appearance } from "@/app/lib/theme";
import { ACCENTS, MOTIONS, SKINS, skinDefinition, type SkinDefinition } from "@/app/lib/themes";

const MODES: Array<{ value: Theme; label: string; description: string; icon: LucideIcon }> = [
  { value: "light", label: "Light", description: "Bright surfaces for well-lit rooms.", icon: Sun },
  { value: "dark", label: "Dark", description: "Low-glare navy for long shifts.", icon: Moon },
  { value: "system", label: "System", description: "Follows your device setting.", icon: Monitor },
];

const DENSITIES: Array<{ value: Density; label: string; description: string }> = [
  { value: "compact", label: "Compact", description: "Fits more rows on screen, for busy queues." },
  { value: "comfortable", label: "Comfortable", description: "The default balance of space and content." },
  { value: "spacious", label: "Spacious", description: "Larger text and more room to read." },
];

function Radio({ selected }: { selected: boolean }) {
  return (
    <span aria-hidden="true" className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border ${selected ? "border-brand-blue" : "border-line"}`}>
      {selected && <span className="size-2 rounded-full bg-brand-blue" />}
    </span>
  );
}

/** A miniature of the workspace (sidebar, header, cards, table, button) in the theme's colors. */
function ThemeThumbnail({ skin }: { skin: SkinDefinition }) {
  const [canvas, surface, accent, glow] = skin.value === "none" ? ["#f4f7fb", "#ffffff", "#438bff", "#16c7b7"] : skin.swatch;
  const navy = skin.value === "none" ? "#14283f" : canvas;
  const line = skin.value === "none" ? "#e2e8f0" : `${accent}33`;
  return (
    <span aria-hidden="true" className="flex h-24 gap-1.5 p-2" style={{ background: canvas }}>
      <span className="flex w-7 flex-col gap-1 rounded-md p-1" style={{ background: navy, boxShadow: `inset -1px 0 0 ${line}` }}>
        <span className="h-1.5 rounded-sm" style={{ background: glow }} />
        <span className="h-1.5 rounded-sm opacity-40" style={{ background: "#ffffff" }} />
        <span className="h-1.5 rounded-sm opacity-40" style={{ background: "#ffffff" }} />
      </span>
      <span className="flex flex-1 flex-col gap-1.5">
        <span className="h-3 rounded" style={{ background: surface, boxShadow: `0 0 0 1px ${line}` }} />
        <span className="grid flex-1 grid-cols-2 gap-1.5">
          <span className="rounded" style={{ background: surface, boxShadow: skin.value === "none" ? `0 0 0 1px ${line}` : `0 0 0 1px ${accent}55, 0 0 10px -2px ${accent}88` }} />
          <span className="flex flex-col gap-1 rounded p-1" style={{ background: surface, boxShadow: `0 0 0 1px ${line}` }}>
            <span className="h-1 rounded-sm opacity-50" style={{ background: accent }} />
            <span className="h-1 rounded-sm opacity-30" style={{ background: glow }} />
            <span className="mt-auto h-2 w-2/3 rounded-sm" style={{ background: `linear-gradient(90deg, ${accent}, ${glow})` }} />
          </span>
        </span>
      </span>
    </span>
  );
}

export default function AppearanceSettingsPage() {
  const { preferences, update } = usePreferences();
  const save = useSaveState("Appearance saved.");
  const saved = preferences.appearance;
  const savedAppearance: Appearance = { theme: saved.theme, density: saved.density, skin: saved.skin, motion: saved.motion, accent: saved.accent, companion: saved.companion };
  const [preview, setPreview] = useState<Skin | null>(null);
  const savedRef = useRef(savedAppearance);

  useEffect(() => {
    savedRef.current = savedAppearance;
  });

  // Previewing paints the whole app without saving; leaving the page restores the saved look.
  useEffect(() => {
    if (preview) applyAppearance({ ...savedRef.current, skin: preview }, { cache: false });
    else applyAppearance(savedRef.current, { cache: false });
  }, [preview]);
  useEffect(() => () => applyAppearance(savedRef.current, { cache: false }), []);

  const apply = (patch: Parameters<typeof update>[0]["appearance"]) => void save.run(() => update({ appearance: patch }));
  const activeSkin = skinDefinition(preview ?? saved.skin);
  const classic = activeSkin.value === "none";
  const available = SKINS.filter((skin) => skin.available);
  const isDefault = JSON.stringify(savedAppearance) === JSON.stringify(DEFAULT_APPEARANCE);

  return (
    <>
      {preview && (
        <div className="sticky top-20 z-20 mb-2">
          <Alert
            tone="info"
            title={`Previewing ${skinDefinition(preview).label}`}
            action={
              <span className="flex gap-2">
                <Button size="sm" variant="ghost" onClick={() => setPreview(null)}>Cancel</Button>
                <Button
                  size="sm"
                  loading={save.saving}
                  onClick={() => {
                    const skin = preview;
                    void save.run(() => update({ appearance: { skin } })).then(() => setPreview(null));
                  }}
                >
                  Apply theme
                </Button>
              </span>
            }
          >
            The whole app shows this theme until you apply or cancel. Nothing is saved yet.
          </Alert>
        </div>
      )}

      <Card title="Visual theme" description="Changes the whole app's look: sidebar, cards, buttons, tables, forms, dialogs and the AI assistant. Every feature works the same in every theme.">
        <div role="radiogroup" aria-label="Visual theme" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {available.map((skin) => {
            const selected = (preview ?? saved.skin) === skin.value;
            const current = saved.skin === skin.value;
            return (
              <div key={skin.value} className={`overflow-hidden rounded-2xl border transition ${selected ? "border-brand-blue ring-2 ring-brand-blue/30" : "border-line"}`}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setPreview(skin.value === saved.skin ? null : skin.value)}
                  className="block w-full text-left"
                >
                  <ThemeThumbnail skin={skin} />
                  <span className="flex items-start gap-3 p-4">
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 text-sm font-semibold text-ink">
                        {skin.label}
                        {current && <StatusBadge tone="success">Current</StatusBadge>}
                      </span>
                      <span className="mt-0.5 block text-xs leading-5 text-ink-muted">{skin.tagline}</span>
                    </span>
                    {selected && <Check aria-hidden="true" className="size-4 shrink-0 text-brand-blue" />}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
        <p className="mt-4 flex items-center gap-2 text-xs text-ink-muted">
          <Eye aria-hidden="true" className="size-3.5" /> Choosing a theme previews it across the app first.
        </p>
      </Card>

      <Card title="Preview" description="Common elements in the current theme.">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_220px]">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm">Primary action</Button>
              <Button size="sm" variant="secondary">Secondary</Button>
              <StatusBadge tone="success">Paid</StatusBadge>
              <StatusBadge tone="warning">Due</StatusBadge>
              <StatusBadge tone="danger">Denied</StatusBadge>
              <StatusBadge tone="info">Submitted</StatusBadge>
            </div>
            <input aria-label="Sample field" className={fieldControlClass} placeholder="A form field" readOnly />
            <div className="overflow-hidden rounded-xl border border-line">
              <table className="w-full text-left text-sm">
                <thead className="bg-surface-muted text-xs uppercase tracking-wide text-ink-muted">
                  <tr><th className="px-3 py-2 font-semibold">Claim</th><th className="px-3 py-2 font-semibold">Payer</th><th className="px-3 py-2 text-right font-semibold">Balance</th></tr>
                </thead>
                <tbody className="divide-y divide-line text-ink">
                  <tr><td className="px-3 py-2 font-mono">MSC-000101</td><td className="px-3 py-2">Sample Health</td><td className="px-3 py-2 text-right">$120.00</td></tr>
                  <tr><td className="px-3 py-2 font-mono">MSC-000102</td><td className="px-3 py-2">Example Care</td><td className="px-3 py-2 text-right">$45.50</td></tr>
                </tbody>
              </table>
            </div>
            <Alert tone="info" title="Notification">Sample text in this theme.</Alert>
          </div>
          <div className="medsync-atmosphere flex flex-col items-center justify-center gap-3 rounded-2xl p-6 text-center text-white">
            <span className="flex items-end gap-1">
              <MedBotOrb size={72} label="MedBot" />
              <Companion size={64} />
            </span>
            <p className="text-sm font-semibold">MedBot</p>
            <p className="text-xs text-white/70">The AI assistant takes on each theme&apos;s colors.</p>
          </div>
        </div>
      </Card>

      <Card
        title="Light or dark"
        description={classic ? "Used by the Classic MedSync theme." : `${activeSkin.label} has its own dark palette, so this applies when you return to Classic MedSync.`}
      >
        <div role="radiogroup" aria-label="Light or dark" className={`grid gap-3 sm:grid-cols-3 ${classic ? "" : "opacity-60"}`}>
          {MODES.map((option) => {
            const selected = saved.theme === option.value;
            const Icon = option.icon;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => apply({ theme: option.value })}
                className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition ${selected ? "border-brand-blue ring-2 ring-brand-blue/30" : "border-line hover:border-brand-blue/40"}`}
              >
                <Icon aria-hidden="true" className="mt-0.5 size-4 text-brand-blue" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-ink">{option.label}</span>
                  <span className="block text-xs text-ink-muted">{option.description}</span>
                </span>
                {selected && <Check aria-hidden="true" className="size-4 text-brand-blue" />}
              </button>
            );
          })}
        </div>
      </Card>

      <Card title="Accent color" description={classic ? "Used for buttons, links and highlights. Status colors (paid, denied, overdue) never change." : `${activeSkin.label} uses its own accent colors.`}>
        <div role="radiogroup" aria-label="Accent color" className={`flex flex-wrap gap-3 ${classic ? "" : "pointer-events-none opacity-50"}`}>
          {ACCENTS.map((option) => {
            const selected = saved.accent === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-disabled={!classic}
                tabIndex={classic ? undefined : -1}
                onClick={() => apply({ accent: option.value })}
                className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-sm transition ${selected ? "border-brand-blue ring-2 ring-brand-blue/30" : "border-line hover:border-brand-blue/40"}`}
              >
                <span aria-hidden="true" className="size-5 rounded-full ring-1 ring-black/10" style={{ background: option.color }} />
                <span className="font-medium text-ink">{option.label}</span>
              </button>
            );
          })}
        </div>
      </Card>

      <Card title="Motion" description="How much the interface animates. If your device asks for reduced motion, MedSync never goes beyond Reduced.">
        <div role="radiogroup" aria-label="Motion" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {MOTIONS.map((option) => {
            const selected = saved.motion === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => apply({ motion: option.value })}
                className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition ${selected ? "border-brand-blue ring-2 ring-brand-blue/30" : "border-line hover:border-brand-blue/40"}`}
              >
                <Radio selected={selected} />
                <span>
                  <span className="block text-sm font-semibold text-ink">{option.label}</span>
                  <span className="block text-xs text-ink-muted">{option.description}</span>
                </span>
              </button>
            );
          })}
        </div>
      </Card>

      <Card title="Density" description="Adjusts spacing and text size across the workspace.">
        <div role="radiogroup" aria-label="Density" className="grid gap-3 sm:grid-cols-3">
          {DENSITIES.map((option) => {
            const selected = saved.density === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => apply({ density: option.value })}
                className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition ${selected ? "border-brand-blue ring-2 ring-brand-blue/30" : "border-line hover:border-brand-blue/40"}`}
              >
                <Radio selected={selected} />
                <span>
                  <span className="block text-sm font-semibold text-ink">{option.label}</span>
                  <span className="block text-xs text-ink-muted">{option.description}</span>
                </span>
              </button>
            );
          })}
        </div>
      </Card>

      <Card title="Companion" description="Robotic Intelligence and Gaming Interface have Unit-7, a robot; Anime Universe has Mira. They appear in the welcome banner, AI Chat and empty lists, never over your work.">
        <Toggle
          label="Show the theme's companion"
          description={activeSkin.companion ? `${activeSkin.companion === "robot" ? "Unit-7" : "Mira"} reacts when you complete an action. Hidden at No motion.` : `${activeSkin.label} has no companion.`}
          checked={saved.companion}
          onChange={(checked) => apply({ companion: checked })}
        />
      </Card>

      <Card title="Layout">
        <Toggle
          label="Collapse the sidebar"
          description="Show navigation as icons only on larger screens. You can also use the Collapse button at the bottom of the sidebar."
          checked={saved.sidebarCollapsed}
          onChange={(checked) => apply({ sidebarCollapsed: checked })}
        />
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role={save.status === "error" ? "alert" : "status"} className="text-sm font-medium">
          {save.status === "saved" && <span className="text-emerald-600 dark:text-emerald-400">{save.message}</span>}
          {save.status === "error" && <span className="text-red-600">{save.message} Your previous setting was restored.</span>}
        </p>
        <Button
          variant="secondary"
          icon={<RotateCcw className="size-4" />}
          disabled={isDefault || save.saving}
          onClick={() => {
            setPreview(null);
            apply({ ...DEFAULT_APPEARANCE, sidebarCollapsed: false });
          }}
        >
          Reset to default
        </Button>
      </div>
    </>
  );
}
