"use client";

import { Banknote, Boxes, Plus, Search, Trash2, Users } from "lucide-react";
import { useState } from "react";
import { buildThemePalette, DEFAULT_THEME_COLOR, formatSantim, hexColorSchema, paletteToCssVars, type ThemePalette } from "@gym/shared";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea, Toggle } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  Chip,
  EmptyState,
  IconButton,
  PageHeader,
  Skeleton,
  Spinner,
  StatCard,
  Table,
  TBody,
  Td,
  Th,
  THead,
  Tr,
} from "@/components/ui";

function applyTheme(palette: ThemePalette) {
  const root = document.documentElement;
  for (const [name, value] of Object.entries(paletteToCssVars(palette))) root.style.setProperty(name, value);
}

const PRESETS = [DEFAULT_THEME_COLOR, "#2563eb", "#7c3aed", "#ff5e1f", "#0f766e", "#e11d48"];

function ThemePreview() {
  const [value, setValue] = useState(DEFAULT_THEME_COLOR);
  const parsed = hexColorSchema.safeParse(value);
  const palette = parsed.success ? buildThemePalette(parsed.data) : null;

  const pick = (hex: string) => {
    setValue(hex);
    const result = hexColorSchema.safeParse(hex);
    if (result.success) applyTheme(buildThemePalette(result.data));
  };

  return (
    <Card>
      <CardHeader title="Theme color" description="Preview only. Saving it is part of Settings (step 9)." />
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-44">
          <Field label="Hex" error={parsed.success ? undefined : "Use a 6-digit hex like #22c93a"}>
            {(props) => <Input {...props} value={value} onChange={(e) => pick(e.target.value)} className="font-mono" />}
          </Field>
        </div>
        <input
          type="color"
          aria-label="Pick a color"
          value={palette?.brand ?? DEFAULT_THEME_COLOR}
          onChange={(e) => pick(e.target.value)}
          className="h-11 w-14 cursor-pointer rounded-xl border border-separator bg-surface p-1"
        />
        <div className="flex gap-2">
          {PRESETS.map((hex) => (
            <button
              key={hex}
              type="button"
              aria-label={`Use ${hex}`}
              onClick={() => pick(hex)}
              className="size-8 rounded-full border-2 border-white shadow ring-1 ring-separator"
              style={{ background: hex }}
            />
          ))}
        </div>
      </div>
      {palette && (
        <div className="mt-5 grid grid-cols-3 gap-2 sm:grid-cols-6">
          {Object.entries(palette).map(([name, hex]) => (
            <div key={name} className="overflow-hidden rounded-xl border border-separator">
              <div className="h-12" style={{ background: hex }} />
              <div className="px-2 py-1.5">
                <p className="text-[11px] font-semibold">{name}</p>
                <p className="font-mono text-[11px] text-hint">{hex}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export function UiKit() {
  const toast = useToast();
  const [dialog, setDialog] = useState(false);
  const [toggle, setToggle] = useState(true);
  const [chip, setChip] = useState("All");

  return (
    <>
      <PageHeader
        eyebrow="Development"
        title="UI kit"
        subtitle="Building blocks every page uses. Hidden in production."
        actions={
          <>
            <Button variant="secondary">
              <Search /> Search
            </Button>
            <Button variant="brand">
              <Plus /> New sale
            </Button>
          </>
        }
      />

      <div className="flex flex-col gap-6">
        <ThemePreview />

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Today's revenue" value={formatSantim(4_825_050)} hint="Sample value" icon={<Banknote />} />
          <StatCard label="Active members" value="312" hint="Sample value" icon={<Users />} />
          <StatCard label="Low stock items" value="4" hint="Sample value" icon={<Boxes />} />
          <Card>
            <p className="text-sm text-hint">Loading</p>
            <Skeleton className="mt-2 h-7 w-32" />
            <Skeleton className="mt-2 h-4 w-20" />
          </Card>
        </div>

        <Card>
          <CardHeader title="Buttons" />
          <div className="flex flex-wrap items-center gap-2">
            <Button>Primary</Button>
            <Button variant="brand">Brand</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="danger">
              <Trash2 /> Void sale
            </Button>
            <Button loading>Saving</Button>
            <Button size="sm" variant="secondary">
              Small
            </Button>
            <IconButton label="Delete">
              <Trash2 />
            </IconButton>
          </div>
        </Card>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader title="Form controls" />
            <div className="flex flex-col gap-4">
              <Field label="Product name" required hint="Shown on receipts">
                {(props) => <Input {...props} placeholder="Water bottle 500ml" />}
              </Field>
              <Field label="Price (ETB)" error="Price must be greater than zero">
                {(props) => <Input {...props} inputMode="decimal" defaultValue="0" className="tabular" />}
              </Field>
              <Field label="Category">
                {(props) => (
                  <Select {...props} defaultValue="drinks">
                    <option value="drinks">Drinks</option>
                    <option value="toiletries">Toiletries</option>
                    <option value="supplements">Supplements</option>
                  </Select>
                )}
              </Field>
              <Field label="Notes">{(props) => <Textarea {...props} placeholder="Optional" />}</Field>
              <Toggle checked={toggle} onChange={setToggle} label="Track stock" description="Count units in and out" />
            </div>
          </Card>

          <Card>
            <CardHeader title="Badges, chips and alerts" />
            <div className="flex flex-wrap gap-2">
              <Badge>Draft</Badge>
              <Badge tone="brand">Brand</Badge>
              <Badge tone="success" dot>
                Active
              </Badge>
              <Badge tone="warning" dot>
                Expiring
              </Badge>
              <Badge tone="danger" dot>
                Expired
              </Badge>
              <Badge tone="info">Day pass</Badge>
              <Badge tone="ink">Owner</Badge>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {["All", "Single", "Group", "Frozen"].map((c) => (
                <Chip key={c} selected={chip === c} onClick={() => setChip(c)}>
                  {c}
                </Chip>
              ))}
            </div>
            <div className="mt-4 flex flex-col gap-2">
              <Alert tone="info" title="Fiscal receipts pending">
                Receipts are internal until the fiscal provider is connected.
              </Alert>
              <Alert tone="warning">Cash drawer variance of ETB 20.00</Alert>
              <Alert tone="danger" title="Day is closed">
                Sales can't be posted to a closed day.
              </Alert>
            </div>
            <div className="mt-4 flex items-center gap-3">
              <Button variant="secondary" size="sm" onClick={() => setDialog(true)}>
                Open dialog
              </Button>
              <Button variant="secondary" size="sm" onClick={() => toast("Product saved")}>
                Toast
              </Button>
              <Button variant="secondary" size="sm" onClick={() => toast("Could not save", "error")}>
                Error toast
              </Button>
              <Spinner className="size-5" />
            </div>
          </Card>
        </div>

        <Table>
          <THead>
            <tr>
              <Th>Item</Th>
              <Th>Type</Th>
              <Th className="text-right">Price</Th>
              <Th>Status</Th>
            </tr>
          </THead>
          <TBody>
            {[
              { name: "Monthly membership", type: "Membership", price: 250_000, status: <Badge tone="success" dot>Active</Badge> },
              { name: "Spa day pass", type: "Day pass", price: 80_000, status: <Badge tone="info">Single use</Badge> },
              { name: "Soap bar", type: "Product", price: 4_500, status: <Badge tone="warning" dot>Low stock</Badge> },
            ].map((row) => (
              <Tr key={row.name}>
                <Td className="font-medium">{row.name}</Td>
                <Td className="text-hint">{row.type}</Td>
                <Td className="tabular text-right">{formatSantim(row.price)}</Td>
                <Td>{row.status}</Td>
              </Tr>
            ))}
          </TBody>
        </Table>

        <EmptyState icon={<Boxes />} title="No products yet" body="Add your first product to start selling." action={<Button variant="brand"><Plus /> Add product</Button>} />
      </div>

      <Dialog
        open={dialog}
        onClose={() => setDialog(false)}
        title="Void this sale?"
        description="The sale stays on record and a reversing entry is created."
        footer={
          <>
            <Button variant="secondary" onClick={() => setDialog(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => setDialog(false)}>
              Void sale
            </Button>
          </>
        }
      >
        <Field label="Reason" required>
          {(props) => <Textarea {...props} placeholder="Why is this sale being voided?" />}
        </Field>
      </Dialog>
    </>
  );
}
