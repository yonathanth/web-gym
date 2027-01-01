"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DATE_FORMATS,
  guessColumns,
  IMPORT_FIELDS,
  MAX_IMPORT_ROWS,
  serviceKey,
  type DateFormat,
  type ImportField,
  type ImportNote,
  type ImportPreview,
  type ImportRow,
  type MemberImportEntry,
  type MemberImportInput,
  type PlanSummary,
} from "@gym/shared";
import { ArrowLeft, FileSpreadsheet } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Alert, Badge, Button, Card, CardHeader, PageHeader, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field, Input, Select, Toggle } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, type ApiError } from "@/lib/api";
import { formatDate, formatDateTime } from "@/lib/format";
import { money } from "@/lib/money";
import { readSpreadsheet, type SheetData } from "@/lib/spreadsheet";

const FIELDS = Object.entries(IMPORT_FIELDS) as [ImportField, string][];
type Columns = Partial<Record<ImportField, number>>;

const headingRow = (s: SheetData) => {
  const scores = s.rows.slice(0, 15).map((r) => Object.keys(guessColumns(r.cells)).length);
  return Math.max(0, scores.indexOf(Math.max(...scores)));
};

const countRows = (n: number) => `${n} ${n === 1 ? "row" : "rows"}`;

function Notes({ title, tone, notes }: { title: string; tone: "danger" | "warning"; notes: ImportNote[] }) {
  if (!notes.length) return null;
  return (
    <Alert tone={tone} title={title}>
      <ul className="mt-1 flex max-h-56 flex-col gap-1 overflow-auto">
        {notes.map((n) => (
          <li key={n.row}>
            <span className="font-medium">Row {n.row}{n.name && `, ${n.name}`}:</span> {n.message}
          </li>
        ))}
      </ul>
    </Alert>
  );
}

export function ImportView() {
  const client = useQueryClient();
  const toast = useToast();
  const [fileName, setFileName] = useState("");
  const [sheets, setSheets] = useState<SheetData[]>([]);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [heading, setHeading] = useState(0);
  const [columns, setColumns] = useState<Columns>({});
  const [dateFormat, setDateFormat] = useState<DateFormat>("dmy");
  const [chosenPlans, setChosenPlans] = useState<Record<string, string>>({});
  const [skipInvalid, setSkipInvalid] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [undoing, setUndoing] = useState<MemberImportEntry | null>(null);
  const plans = useQuery({ queryKey: ["catalog", "plans", "import"], queryFn: () => api<PlanSummary[]>("/catalog/plans") });
  const history = useQuery({ queryKey: ["imports"], queryFn: () => api<MemberImportEntry[]>("/imports/members") });

  const preview = useMutation({ mutationFn: (body: MemberImportInput) => api<ImportPreview>("/imports/members/preview", { method: "POST", body }) });
  const refresh = () => {
    for (const key of ["imports", "members", "memberships", "past-invoices", "dashboard", "analytics"]) void client.invalidateQueries({ queryKey: [key] });
  };
  const run = useMutation({
    mutationFn: (body: MemberImportInput) => api<MemberImportEntry>("/imports/members", { method: "POST", body }),
    onSuccess: (r) => {
      refresh();
      setSheets([]);
      preview.reset();
      toast(`${r.summary.newMembers} members and ${r.summary.invoices} payments imported`);
    },
  });
  const undo = useMutation({
    mutationFn: (id: string) => api<MemberImportEntry>(`/imports/members/${id}/undo`, { method: "POST" }),
    onSuccess: () => {
      refresh();
      setUndoing(null);
      toast("Import removed");
    },
  });

  const changed = () => {
    preview.reset();
    run.reset();
    setSkipInvalid(false);
  };
  const pickSheet = (list: SheetData[], index: number) => {
    const row = headingRow(list[index]!);
    setSheetIndex(index);
    setHeading(row);
    setColumns(guessColumns(list[index]!.rows[row]!.cells));
    changed();
  };
  const choose = async (file: File | undefined) => {
    if (!file) return;
    setFileError(null);
    try {
      const list = await readSpreadsheet(file);
      setSheets(list);
      setFileName(file.name);
      setChosenPlans({});
      pickSheet(list, 0);
    } catch (e) {
      setSheets([]);
      setFileError(e instanceof Error ? e.message : "This file can't be read.");
    }
  };

  const sheet = sheets[sheetIndex];
  const headings = sheet?.rows[heading]?.cells ?? [];
  const body = sheet?.rows.slice(heading + 1) ?? [];
  const rows = body.map((r) => {
    const values = Object.fromEntries(FIELDS.map(([f]) => [f, (columns[f] === undefined ? "" : (r.cells[columns[f]] ?? "")).slice(0, 200)])) as ImportRow;
    return { row: r.row, ...values };
  });
  const services = [...new Map(rows.filter((r) => r.service).map((r) => [serviceKey(r.service), r.service])).entries()];
  const planOf = (key: string) => chosenPlans[key] ?? plans.data?.find((p) => serviceKey(p.name) === key)?.id ?? "";
  const undecided = services.filter(([key]) => !planOf(key)).length;
  const hasDate = columns.registeredOn !== undefined || columns.startDate !== undefined || columns.invoiceDate !== undefined;
  const ready = columns.fullName !== undefined && hasDate && rows.length > 0 && rows.length <= MAX_IMPORT_ROWS && !undecided;
  const input = (): MemberImportInput => ({
    fileName,
    dateFormat,
    skipInvalid,
    plans: Object.fromEntries(services.map(([key]) => [key, planOf(key) === "none" ? null : planOf(key)])),
    rows,
  });
  const p = preview.data;

  return (
    <>
      <Link href="/members" className="mb-3 inline-flex items-center gap-1 text-sm text-hint hover:text-text">
        <ArrowLeft className="size-4" /> Members
      </Link>
      <PageHeader title="Import past members" subtitle="Bring in the old Excel list with its real dates and payments. The payments count as income on the day they were paid, apart from VAT and cash drawers." />
      <div className="flex flex-col gap-6">
        <Card>
          <CardHeader title="1. Choose the file" description="Excel (.xlsx) or CSV, one row per membership or invoice." />
          <Field label="File">{(f) => <Input {...f} type="file" accept=".xlsx,.csv" className="py-2" onChange={(e) => void choose(e.target.files?.[0])} />}</Field>
          {fileError && <Alert tone="danger">{fileError}</Alert>}
          {sheet && (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {sheets.length > 1 && (
                <Field label="Sheet">
                  {(f) => (
                    <Select {...f} value={sheetIndex} onChange={(e) => pickSheet(sheets, Number(e.target.value))}>
                      {sheets.map((s, i) => (
                        <option key={s.name} value={i}>{s.name}</option>
                      ))}
                    </Select>
                  )}
                </Field>
              )}
              <Field label="Row with the headings">
                {(f) => (
                  <Select
                    {...f}
                    value={heading}
                    onChange={(e) => {
                      const row = Number(e.target.value);
                      setHeading(row);
                      setColumns(guessColumns(sheet.rows[row]!.cells));
                      changed();
                    }}
                  >
                    {sheet.rows.slice(0, 15).map((r, i) => (
                      <option key={r.row} value={i}>{`Row ${r.row}: ${r.cells.filter(Boolean).slice(0, 4).join(", ")}`}</option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
          )}
        </Card>

        {sheet && (
          <Card>
            <CardHeader title="2. Match the columns" description={`${countRows(rows.length)} found. A name and at least one date are needed.`} />
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {FIELDS.map(([field, label]) => (
                <Field key={field} label={label} required={field === "fullName"}>
                  {(f) => (
                    <Select
                      {...f}
                      value={columns[field] ?? ""}
                      onChange={(e) => {
                        setColumns({ ...columns, [field]: e.target.value === "" ? undefined : Number(e.target.value) });
                        changed();
                      }}
                    >
                      <option value="">Not in the file</option>
                      {headings.map((h, i) => (
                        <option key={i} value={i}>{h || `Column ${i + 1}`}</option>
                      ))}
                    </Select>
                  )}
                </Field>
              ))}
              <Field label="How dates are written" hint="Cells that Excel knows are dates are read as they are">
                {(f) => (
                  <Select
                    {...f}
                    value={dateFormat}
                    onChange={(e) => {
                      setDateFormat(e.target.value as DateFormat);
                      changed();
                    }}
                  >
                    {Object.entries(DATE_FORMATS).map(([k, label]) => (
                      <option key={k} value={k}>{label}</option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
            {rows.length > MAX_IMPORT_ROWS && <Alert tone="danger">{`Split the file: at most ${MAX_IMPORT_ROWS} rows at a time.`}</Alert>}
          </Card>
        )}

        {services.length > 0 && (
          <Card>
            <CardHeader title="3. Match the plans" description="If the file has no end date, it is worked out from the plan's length." />
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {services.map(([key, label]) => (
                <Field key={key} label={label}>
                  {(f) => (
                    <Select
                      {...f}
                      value={planOf(key)}
                      onChange={(e) => {
                        setChosenPlans({ ...chosenPlans, [key]: e.target.value });
                        changed();
                      }}
                    >
                      <option value="">Choose a plan</option>
                      <option value="none">No membership, keep the person and payment only</option>
                      {plans.data?.map((x) => (
                        <option key={x.id} value={x.id}>{x.name}</option>
                      ))}
                    </Select>
                  )}
                </Field>
              ))}
            </div>
          </Card>
        )}

        {sheet && (
          <Card>
            <CardHeader title={`${services.length ? 4 : 3}. Check and import`} description="Checking saves nothing." />
            <div className="flex flex-col gap-4">
              {undecided > 0 && <p className="text-sm text-hint">Choose a plan for {undecided} more {undecided === 1 ? "service" : "services"}.</p>}
              {(preview.error || run.error) && <Alert tone="danger">{((run.error ?? preview.error) as ApiError).message}</Alert>}
              {!p && (
                <div>
                  <Button onClick={() => preview.mutate(input())} disabled={!ready} loading={preview.isPending}>
                    Check the file
                  </Button>
                </div>
              )}
              {p && (
                <>
                  <p className="text-sm">
                    <strong>{p.summary.newMembers}</strong> new members, <strong>{p.summary.existingMembers}</strong> already here, <strong>{p.summary.memberships}</strong> memberships ({p.summary.activeMemberships} still active), <strong>{p.summary.invoices}</strong> payments worth <strong>{money(p.summary.invoiceTotal)}</strong>
                    {p.summary.firstDate && `, from ${formatDate(p.summary.firstDate)} to ${formatDate(p.summary.lastDate)}`}.
                  </p>
                  <Notes title={`${countRows(p.errors.length)} can't be imported`} tone="danger" notes={p.errors} />
                  <Notes title={`${countRows(p.warnings.length)} to look at`} tone="warning" notes={p.warnings} />
                  {p.sample.length > 0 && (
                    <Table>
                      <THead>
                        <tr>
                          <Th>Name</Th>
                          <Th>Registered</Th>
                          <Th>Plan</Th>
                          <Th>From and to</Th>
                          <Th>Invoice</Th>
                          <Th className="text-right">Amount</Th>
                        </tr>
                      </THead>
                      <TBody>
                        {p.sample.map((r) => (
                          <Tr key={r.row}>
                            <Td>
                              {r.fullName}
                              <p className="text-xs text-hint">{r.phone}</p>
                            </Td>
                            <Td>{formatDate(r.joined)}</Td>
                            <Td>{r.plan ?? "—"}</Td>
                            <Td>{r.startDate ? `${formatDate(r.startDate)} to ${formatDate(r.endDate)}` : "—"}</Td>
                            <Td className="font-mono">{r.invoiceNumber ?? "—"}</Td>
                            <Td className="tabular text-right">{r.amount === null ? "—" : money(r.amount)}</Td>
                          </Tr>
                        ))}
                      </TBody>
                    </Table>
                  )}
                  {p.errors.length > 0 && <Toggle checked={skipInvalid} onChange={setSkipInvalid} label={`Skip ${countRows(p.errors.length)} with problems`} description="Or fix them in the file and choose it again." />}
                  <div>
                    <Button variant="brand" onClick={() => run.mutate(input())} loading={run.isPending} disabled={(p.errors.length > 0 && !skipInvalid) || p.summary.newMembers + p.summary.existingMembers === 0}>
                      Import
                    </Button>
                  </div>
                </>
              )}
            </div>
          </Card>
        )}

        {!!history.data?.length && (
          <Card>
            <CardHeader title="Earlier imports" description="Wrong dates? Remove the import, fix the file and import it again. That works until one of its members has a new sale, membership or visit." />
            <ul className="flex flex-col gap-3">
              {history.data.map((h) => (
                <li key={h.id} className="flex flex-wrap items-center gap-3 text-sm">
                  <FileSpreadsheet className="size-4 text-hint" />
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{h.fileName}</span>
                    <span className="block text-hint">{`${formatDateTime(h.createdAt)} · ${h.by} · ${h.summary.newMembers} members, ${h.summary.invoices} payments`}</span>
                  </span>
                  {h.undoneAt ? (
                    <Badge>Removed</Badge>
                  ) : (
                    <Button size="sm" variant="secondary" onClick={() => setUndoing(h)}>
                      Remove
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
      {undoing && (
        <ConfirmDialog
          open
          onClose={() => {
            undo.reset();
            setUndoing(null);
          }}
          onConfirm={() => undo.mutate(undoing.id)}
          title={`Remove ${undoing.fileName}?`}
          description={`This deletes the ${undoing.summary.newMembers} members, ${undoing.summary.memberships} memberships and ${undoing.summary.invoices} payments it added. The payments also leave the reports.`}
          confirmLabel="Remove import"
          tone="danger"
          loading={undo.isPending}
          error={(undo.error as ApiError | null)?.message}
        />
      )}
    </>
  );
}
