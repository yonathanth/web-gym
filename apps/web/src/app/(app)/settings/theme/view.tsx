"use client";

import { buildThemePalette, contrastRatio, DEFAULT_THEME_COLOR, hexColorSchema, INK, paletteToCssVars, type ThemePalette } from "@gym/shared";
import { Check, RotateCcw, ShoppingCart } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Alert, Badge, Button, Card, CardHeader, Chip, Skeleton } from "@/components/ui";
import { Input } from "@/components/ui/field";
import type { ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useSaveSettings, useSettings } from "../use-settings";

const PRESETS = ["#22c93a", "#16a34a", "#0d9488", "#0284c7", "#2563eb", "#7c3aed", "#db2777", "#dc2626", "#ea580c", "#ca8a04"];

function apply(palette: ThemePalette) {
  for (const [k, v] of Object.entries(paletteToCssVars(palette))) document.documentElement.style.setProperty(k, v);
}

function Ratio({ label, ratio, need, what }: { label: string; ratio: number; need: number; what: string }) {
  const ok = ratio >= need;
  return (
    <li className="flex items-start justify-between gap-3 text-sm">
      <span>
        {label}
        <span className="block text-xs text-hint">
          {what}, needs {need}:1
        </span>
      </span>
      <Badge tone={ok ? "success" : "warning"}>
        {ratio.toFixed(2)}:1 {ok ? "Pass" : "Low"}
      </Badge>
    </li>
  );
}

export function ThemeSettingsView() {
  const settings = useSettings();
  if (!settings.data) return <Skeleton className="h-96 rounded-2xl" />;
  return <ThemeForm saved={settings.data.theme.color} />;
}

function ThemeForm({ saved }: { saved: string }) {
  const [hex, setHex] = useState(saved);
  const save = useSaveSettings("theme", { refresh: true });
  const [committed, setCommitted] = useState(saved);
  const committedRef = useRef(saved);
  const parsed = hexColorSchema.safeParse(hex);
  const palette = parsed.success ? buildThemePalette(parsed.data) : null;
  const dirty = parsed.success && parsed.data !== committed;

  const brand = palette?.brand;
  useEffect(() => {
    if (brand) apply(buildThemePalette(brand));
  }, [brand]);

  useEffect(() => {
    committedRef.current = committed;
  }, [committed]);
  useEffect(() => () => apply(buildThemePalette(committedRef.current)), []);

  return (
    <div className="grid gap-6 xl:grid-cols-5">
      <Card className="xl:col-span-3">
        <CardHeader title="Brand color" description="Used for highlights, active menu items, badges and charts. The whole app updates as you pick." />
        {save.error && (
          <div className="mb-4">
            <Alert tone="danger">{(save.error as ApiError).message}</Alert>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <label className="relative size-11 shrink-0 cursor-pointer overflow-hidden rounded-xl border border-separator" style={{ background: palette?.brand ?? "#fff" }}>
            <span className="sr-only">Pick a color</span>
            <input type="color" value={palette?.brand ?? DEFAULT_THEME_COLOR} onChange={(e) => setHex(e.target.value)} className="absolute inset-0 size-full cursor-pointer opacity-0" />
          </label>
          <Input value={hex} onChange={(e) => setHex(e.target.value)} aria-label="Hex color" aria-invalid={!parsed.success || undefined} className="w-36 font-mono" maxLength={7} />
          <Button
            onClick={() =>
              parsed.success &&
              save.mutate(
                { color: parsed.data },
                {
                  onSuccess: () => {
                    setCommitted(parsed.data);
                  },
                },
              )
            }
            disabled={!dirty}
            loading={save.isPending}
          >
            <Check /> Save color
          </Button>
          {dirty && (
            <Button variant="ghost" onClick={() => setHex(committed)}>
              <RotateCcw /> Undo
            </Button>
          )}
        </div>
        {!parsed.success && <p className="mt-2 text-[13px] text-danger">Use a 6-digit hex color like #22c93a.</p>}
        <div className="mt-5 flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setHex(p)}
              aria-label={`Use ${p}`}
              className={cn("size-9 rounded-full ring-offset-2 transition", palette?.brand === p ? "ring-2 ring-ink" : "hover:scale-110")}
              style={{ background: p }}
            />
          ))}
        </div>

        {palette && (
          <div className="mt-6 border-t border-separator pt-5">
            <p className="mb-3 text-sm font-medium">Preview</p>
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="brand">
                <ShoppingCart /> Brand button
              </Button>
              <Button>Primary button</Button>
              <Badge tone="brand" dot>
                Active
              </Badge>
              <Chip selected>Selected chip</Chip>
              <span className="rounded-xl bg-brand-soft px-3 py-2 text-sm font-medium text-brand-ink">Active menu item</span>
              <span className="flex h-10 items-end gap-1">
                {[40, 70, 55, 90, 65].map((h) => (
                  <span key={h} className="w-3 rounded-t-[4px] bg-brand" style={{ height: `${h}%` }} />
                ))}
              </span>
            </div>
          </div>
        )}
      </Card>

      {palette && (
        <Card className="xl:col-span-2">
          <CardHeader title="Contrast check" description="Text colors are adjusted automatically so they stay readable." />
          <div className="mb-4 flex overflow-hidden rounded-xl border border-separator">
            {(["brand", "brandStrong", "brandInk", "brandBorder", "brandSoft"] as const).map((k) => (
              <span key={k} title={`${k} ${palette[k]}`} className="h-10 flex-1" style={{ background: palette[k] }} />
            ))}
          </div>
          <ul className="flex flex-col gap-3">
            <Ratio label="Brand text on white" ratio={contrastRatio(palette.brandInk, "#ffffff")} need={4.5} what="Links and highlighted text" />
            <Ratio label="Text on brand buttons" ratio={contrastRatio(palette.brandText, palette.brand)} need={4.5} what={`Uses ${palette.brandText === INK ? "dark" : "white"} text`} />
            <Ratio label="Brand on white" ratio={contrastRatio(palette.brand, "#ffffff")} need={3} what="Chart bars, switches, active markers" />
          </ul>
          {contrastRatio(palette.brand, "#ffffff") < 3 && (
            <p className="mt-4 text-[13px] text-warning">This color is light on white. Bars and switches may be hard to see; a deeper shade works better.</p>
          )}
        </Card>
      )}
    </div>
  );
}
