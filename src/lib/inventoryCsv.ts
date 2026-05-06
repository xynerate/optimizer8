import type { TablesInsert } from "@/types/supabase";

type SlabInsert = TablesInsert<"stock_slabs">;

export type CsvSlabInsert = Omit<SlabInsert, "id" | "created_at" | "updated_at">;

export interface CsvRowResult {
  rowIndex: number;
  raw: Record<string, string>;
  valid: boolean;
  error?: string;
  slab?: CsvSlabInsert;
}

/** All fields from the Add New Slab modal, in display order. */
export const SLAB_CSV_HEADERS = [
  "stone_type",
  "stone_name",
  "width_mm",
  "length_mm",
  "thickness_mm",
  "quantity",
  "primary_color",
  "secondary_color",
  "cost_per_unit",
  "charge_per_unit",
  "location",
  "notes",
] as const;

export const CSV_TEMPLATE_HEADERS = SLAB_CSV_HEADERS.join(",");

/** Sample rows for the download template - matches Add New Slab form fields. */
export const CSV_TEMPLATE_EXAMPLE_1 =
  "Granite,Black Galaxy,3000,1400,20,1,#1a1a1a,#333333,150.00,250.00,Rack A,Premium quality granite";
export const CSV_TEMPLATE_EXAMPLE_2 =
  "Marble,Calacatta White,2800,1600,18,2,#f5f5f5,#e0e0e0,200.00,350.00,Rack B-2,Classic white marble with grey veining";
export const CSV_TEMPLATE_EXAMPLE_3 =
  "Quartz,Snow White,3050,1440,20,3,#ffffff,,120.00,220.00,Warehouse,Engineered quartz";

export const CSV_TEMPLATE = `${CSV_TEMPLATE_HEADERS}\n${CSV_TEMPLATE_EXAMPLE_1}\n${CSV_TEMPLATE_EXAMPLE_2}\n${CSV_TEMPLATE_EXAMPLE_3}`;

/** Detect tab or comma as delimiter from first line (TSV vs CSV). */
function detectDelimiter(firstLine: string): string {
  const tabCount = (firstLine.match(/\t/g) ?? []).length;
  const commaCount = (firstLine.match(/,/g) ?? []).length;
  return tabCount >= commaCount && tabCount > 0 ? "\t" : ",";
}

function parseCsvLine(line: string, delimiter: string = ","): string[] {
  const out: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      inQuotes = !inQuotes;
    } else if (c === delimiter && !inQuotes) {
      out.push(current.trim());
      current = "";
    } else {
      current += c;
    }
  }
  out.push(current.trim());
  return out;
}

export function parseInventoryCsv(text: string): Record<string, string>[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];
  const delimiter = detectDelimiter(lines[0]);
  const headers = parseCsvLine(lines[0], delimiter).map((h) =>
    h
      .replace(/^"|"$/g, "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, "_")
  );
  const rows: Record<string, string>[] = [];
  for (let i = 1; i < lines.length; i++) {
    const values = parseCsvLine(lines[i], delimiter).map((v) =>
      v.replace(/^"|"$/g, "").trim()
    );
    const row: Record<string, string> = {};
    headers.forEach((h, j) => {
      row[h] = values[j] ?? "";
    });
    rows.push(row);
  }
  return rows;
}

export function validateInventoryCsvRow(
  raw: Record<string, string>
): { valid: true; slab: CsvSlabInsert } | { valid: false; error: string } {
  const get = (key: string) => raw[key] ?? raw[key.toLowerCase()] ?? "";
  const stone_name = get("stone_name").trim();
  const stone_type = get("stone_type").trim();
  const width_mmRaw = get("width_mm").trim();
  const length_mmRaw = get("length_mm").trim();
  const thickness_mmRaw = get("thickness_mm").trim();
  const quantityRaw = get("quantity").trim();
  const primary_color = get("primary_color").trim() || null;
  const secondary_color = get("secondary_color").trim() || null;
  const location = get("location").trim() || null;
  const notes = get("notes").trim() || null;
  const costRaw = get("cost_per_unit").trim();
  const chargeRaw = get("charge_per_unit").trim();

  if (!stone_name) return { valid: false, error: "stone_name is required" };
  if (!stone_type) return { valid: false, error: "stone_type is required" };

  const width_mm = width_mmRaw ? Number(width_mmRaw) : NaN;
  const length_mm = length_mmRaw ? Number(length_mmRaw) : NaN;
  if (Number.isNaN(width_mm) || width_mm <= 0) {
    return { valid: false, error: "width_mm must be a positive number" };
  }
  if (Number.isNaN(length_mm) || length_mm <= 0) {
    return { valid: false, error: "length_mm must be a positive number" };
  }

  let thickness_mm = 20;
  if (thickness_mmRaw) {
    const t = Number(thickness_mmRaw);
    if (!Number.isNaN(t) && t > 0) thickness_mm = t;
    else return { valid: false, error: "thickness_mm must be a positive number" };
  }

  let quantity = 1;
  if (quantityRaw !== "") {
    const q = Number(quantityRaw);
    if (Number.isNaN(q) || q < 0) {
      return { valid: false, error: "quantity must be a non-negative integer" };
    }
    quantity = Math.floor(q);
  }

  let cost_per_unit: number | null = null;
  if (costRaw !== "") {
    const c = Number(costRaw);
    if (Number.isNaN(c) || c < 0) {
      return { valid: false, error: "cost_per_unit must be a non-negative number" };
    }
    cost_per_unit = c;
  }

  let charge_per_unit: number | null = null;
  if (chargeRaw !== "") {
    const ch = Number(chargeRaw);
    if (Number.isNaN(ch) || ch < 0) {
      return { valid: false, error: "charge_per_unit must be a non-negative number" };
    }
    charge_per_unit = ch;
  }

  return {
    valid: true,
    slab: {
      stone_name,
      stone_type: stone_type || "",
      width_mm,
      length_mm,
      thickness_mm,
      quantity,
      primary_color,
      secondary_color,
      location,
      notes,
      cost_per_unit,
      charge_per_unit,
    },
  };
}

export function parseAndValidateInventoryCsv(text: string): CsvRowResult[] {
  const rows = parseInventoryCsv(text);
  return rows.map((raw, i) => {
    const validated = validateInventoryCsvRow(raw);
    if (validated.valid) {
      return { rowIndex: i + 2, raw, valid: true, slab: validated.slab };
    }
    return { rowIndex: i + 2, raw, valid: false, error: validated.error };
  });
}

export function downloadInventoryCsvTemplate() {
  const blob = new Blob([CSV_TEMPLATE], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "slab-import-template.csv";
  a.click();
  URL.revokeObjectURL(url);
}

/** Escape a CSV cell value (quote if contains comma, newline, or quote). */
function escapeCsvCell(value: string | number | null | undefined): string {
  if (value == null || value === "") return "";
  const s = String(value);
  if (s.includes(",") || s.includes('"') || s.includes("\n") || s.includes("\r")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export type SlabForExport = Pick<
  CsvSlabInsert,
  | "stone_type"
  | "stone_name"
  | "width_mm"
  | "length_mm"
  | "thickness_mm"
  | "quantity"
  | "primary_color"
  | "secondary_color"
  | "cost_per_unit"
  | "charge_per_unit"
  | "location"
  | "notes"
>;

/** Export slabs to CSV with all Add New Slab form fields. */
export function exportSlabsToCsv(slabs: SlabForExport[]): string {
  const header = SLAB_CSV_HEADERS.join(",");
  const rows = slabs.map((s) =>
    SLAB_CSV_HEADERS.map((h) => escapeCsvCell((s as Record<string, unknown>)[h])).join(",")
  );
  return [header, ...rows].join("\n");
}

/** Trigger download of exported slabs CSV. */
export function downloadSlabsCsv(slabs: SlabForExport[], filename = "slab-inventory-export.csv") {
  const csv = exportSlabsToCsv(slabs);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
