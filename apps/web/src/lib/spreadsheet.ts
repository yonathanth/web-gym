const decoder = new TextDecoder();
const MAX_PART = 30_000_000;

async function inflate(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (let r = await reader.read(); !r.done; r = await reader.read()) {
    size += r.value.length;
    if (size > MAX_PART) throw new Error("That file is too large.");
    chunks.push(r.value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

async function unzip(buffer: ArrayBuffer): Promise<(name: string) => Promise<string | null>> {
  const view = new DataView(buffer);
  let end = buffer.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("This isn't an .xlsx file. In Excel, use Save As and pick Excel Workbook or CSV.");
  const parts = new Map<string, { method: number; size: number; offset: number }>();
  let at = view.getUint32(end + 16, true);
  for (let i = view.getUint16(end + 10, true); i > 0; i--) {
    const nameLength = view.getUint16(at + 28, true);
    parts.set(decoder.decode(new Uint8Array(buffer, at + 46, nameLength)), { method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), offset: view.getUint32(at + 42, true) });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return async (name) => {
    const part = parts.get(name);
    if (!part) return null;
    const start = part.offset + 30 + view.getUint16(part.offset + 26, true) + view.getUint16(part.offset + 28, true);
    const data = new Uint8Array(buffer, start, part.size);
    return decoder.decode(part.method === 0 ? data : await inflate(data));
  };
}

const xml = (text: string) => new DOMParser().parseFromString(text, "application/xml");
const all = (node: Document | Element, tag: string) => Array.from(node.getElementsByTagNameNS("*", tag));
const richText = (node: Element) => all(node, "t").filter((t) => t.parentElement?.localName !== "rPh").map((t) => t.textContent ?? "").join("");

function columnIndex(ref: string): number {
  let n = 0;
  for (const c of ref.replace(/\d/g, "")) n = n * 26 + c.charCodeAt(0) - 64;
  return n - 1;
}

function dateStyles(styles: Document | null): Set<number> {
  const result = new Set<number>();
  if (!styles) return result;
  const custom = new Set(all(styles, "numFmt").filter((f) => /[dy]/i.test((f.getAttribute("formatCode") ?? "").replace(/"[^"]*"|\[[^\]]*\]|\\./g, ""))).map((f) => Number(f.getAttribute("numFmtId"))));
  all(styles, "cellXfs")
    .flatMap((x) => all(x, "xf"))
    .forEach((xf, i) => {
      const id = Number(xf.getAttribute("numFmtId"));
      if ((id >= 14 && id <= 17) || id === 22 || (id >= 27 && id <= 36) || (id >= 50 && id <= 58) || custom.has(id)) result.add(i);
    });
  return result;
}

export type SheetRow = { row: number; cells: string[] };
export type SheetData = { name: string; rows: SheetRow[] };

async function readXlsx(buffer: ArrayBuffer): Promise<SheetData[]> {
  const part = await unzip(buffer);
  const doc = async (name: string) => {
    const text = await part(name);
    return text === null ? null : xml(text);
  };
  const [book, rels, strings, styles] = await Promise.all([doc("xl/workbook.xml"), doc("xl/_rels/workbook.xml.rels"), doc("xl/sharedStrings.xml"), doc("xl/styles.xml")]);
  if (!book || !rels) throw new Error("This Excel file can't be read. Save it again as Excel Workbook or CSV.");
  const shared = strings ? all(strings, "si").map(richText) : [];
  const dates = dateStyles(styles);
  const epoch = Date.UTC(1899, 11, 30) + (/^(1|true)$/.test(all(book, "workbookPr")[0]?.getAttribute("date1904") ?? "") ? 1462 * 86_400_000 : 0);
  const targets = new Map(all(rels, "Relationship").map((r) => [r.getAttribute("Id"), r.getAttribute("Target") ?? ""]));

  const value = (c: Element): string => {
    const type = c.getAttribute("t");
    if (type === "inlineStr") return richText(c);
    const v = all(c, "v")[0]?.textContent ?? "";
    if (type === "s") return shared[Number(v)] ?? "";
    if (type === "e") return "";
    if (!type || type === "n") {
      if (v && dates.has(Number(c.getAttribute("s") ?? -1))) return new Date(epoch + Math.floor(Number(v)) * 86_400_000).toISOString().slice(0, 10);
      return v && /e/i.test(v) ? String(Number(v)) : v;
    }
    return v;
  };

  const sheets: SheetData[] = [];
  for (const s of all(book, "sheet")) {
    const id = Array.from(s.attributes).find((a) => a.localName === "id" && a.name !== "id")?.value ?? "";
    const target = targets.get(id);
    const sheet = target ? await doc(target.startsWith("/") ? target.slice(1) : `xl/${target}`) : null;
    if (!sheet) continue;
    const rows = all(sheet, "row").map((r, i): SheetRow => {
      const cells: string[] = [];
      all(r, "c").forEach((c, n) => {
        const ref = c.getAttribute("r");
        cells[ref ? columnIndex(ref) : n] = value(c).trim();
      });
      return { row: Number(r.getAttribute("r") ?? i + 1), cells: Array.from(cells, (x) => x ?? "") };
    });
    sheets.push({ name: s.getAttribute("name") ?? "Sheet", rows: rows.filter((r) => r.cells.some(Boolean)) });
  }
  return sheets.filter((s) => s.rows.length);
}

function readCsv(text: string): SheetData[] {
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  const separator = [",", ";", "\t"].sort((a, b) => first.split(b).length - first.split(a).length)[0]!;
  const rows: string[][] = [[]];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === separator || c === "\n") {
      rows.at(-1)!.push(cell.trim());
      cell = "";
      if (c === "\n") rows.push([]);
    } else cell += c;
  }
  rows.at(-1)!.push(cell.trim());
  const data = rows.map((cells, i) => ({ row: i + 1, cells })).filter((r) => r.cells.some(Boolean));
  return data.length ? [{ name: "CSV", rows: data }] : [];
}

export async function readSpreadsheet(file: File): Promise<SheetData[]> {
  if (file.size > 10_000_000) throw new Error("That file is too large.");
  const sheets = /\.(csv|txt)$/i.test(file.name) ? readCsv((await file.text()).replace(/^\uFEFF/, "")) : await readXlsx(await file.arrayBuffer());
  if (!sheets.length) throw new Error("That file is empty.");
  return sheets;
}
