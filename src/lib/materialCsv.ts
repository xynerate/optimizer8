import type { StoneType } from "@/lib/material-inventory-types";
import { STONE_TYPES, GRAIN_DIRECTIONS, LAYOUT_MODES, UNIT_TYPES } from "@/lib/material-inventory-types";

const STONE_SET = new Set<string>(STONE_TYPES);
const GRAIN_SET = new Set<string>(GRAIN_DIRECTIONS);
const LAYOUT_SET = new Set<string>(LAYOUT_MODES);
const UNIT_SET = new Set<string>(UNIT_TYPES);

const STONE_TYPE_ALIASES: Record<string, StoneType> = {
  natural: "Natural",
  "natural stone": "Natural",
  engineered: "Engineered",
  "engineered stone": "Engineered",
  "engineered quartz": "Engineered",
  quartz: "Quartz",
  "quartz stone": "Quartz",
};

function normalizeStoneType(raw: string): StoneType | null {
  if (STONE_SET.has(raw)) return raw as StoneType;
  return STONE_TYPE_ALIASES[raw.toLowerCase()] ?? null;
}

export interface MaterialCsvRow {
  stone_type: StoneType;
  brand_name: string;
  material_name: string;
  has_grain: boolean | null;
  grain_direction: string | null;
  force_part_rotation: boolean | null;
  preferred_layout_mode: string | null;
  thickness_mm: number | null;
  width_mm: number | null;
  length_mm: number | null;
  part_padding_mm: number | null;
  unit_cost: number | null;
  unit_type: string | null;
  inventory_count: number | null;
  can_buy_more: boolean | null;
  vendor_name: string | null;
  markup_percentage: number | null;
  tax_rate_1: number | null;
  tax_rate_2: number | null;
  trim_left_right_mm: number | null;
  trim_top_bottom_mm: number | null;
  reorder_threshold: number | null;
}

export interface MaterialCsvRowResult {
  rowIndex: number;
  raw: Record<string, string>;
  valid: boolean;
  error?: string;
  row?: MaterialCsvRow;
}

function parseCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQuotes = !inQuotes;
    else if (c === delimiter && !inQuotes) {
      out.push(current.trim());
      current = "";
    } else current += c;
  }
  out.push(current.trim());
  return out;
}

function detectDelimiter(firstLine: string): string {
  const tabCount = (firstLine.match(/\t/g) ?? []).length;
  const commaCount = (firstLine.match(/,/g) ?? []).length;
  return tabCount >= commaCount && tabCount > 0 ? "\t" : ",";
}

export function parseMaterialCsv(text: string): Record<string, string>[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return [];
  const delimiter = detectDelimiter(lines[0]);
  const headers = parseCsvLine(lines[0], delimiter).map((h) =>
    h.replace(/^"|"$/g, "").trim().toLowerCase().replace(/\s+/g, "_")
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

function numOrNull(val: string, min?: number): number | null {
  if (val === "") return null;
  const n = Number(val);
  if (Number.isNaN(n)) return null;
  if (min != null && n < min) return min;
  return n;
}

function boolOrNull(val: string): boolean | null {
  const v = val.trim().toLowerCase();
  if (v === "") return null;
  return v === "1" || v === "true" || v === "yes" || v === "y";
}

export function validateMaterialCsvRow(raw: Record<string, string>): { valid: true; row: MaterialCsvRow } | { valid: false; error: string } {
  const get = (key: string) => raw[key] ?? raw[key.toLowerCase()] ?? "";
  const stone_typeRaw = get("stone_type").trim();
  const brand_name = get("brand_name").trim();
  const material_name = get("material_name").trim();

  if (!stone_typeRaw) return { valid: false, error: "stone_type is required" };
  const stone_type = normalizeStoneType(stone_typeRaw);
  if (!stone_type) {
    return { valid: false, error: `stone_type must be one of: ${STONE_TYPES.join(", ")} (got "${stone_typeRaw}")` };
  }
  if (!brand_name) return { valid: false, error: "brand_name is required" };
  if (!material_name) return { valid: false, error: "material_name is required" };

  const width_mm = numOrNull(get("width_mm"), 1);
  const length_mm = numOrNull(get("length_mm"), 1);
  const thickness_mm = numOrNull(get("thickness_mm"), 0.1);

  if (width_mm !== null && width_mm <= 0) return { valid: false, error: "width_mm must be positive" };
  if (length_mm !== null && length_mm <= 0) return { valid: false, error: "length_mm must be positive" };

  const grain_dirRaw = get("grain_direction").trim();
  const grain_dir = grain_dirRaw || null;
  if (grain_dir && !GRAIN_SET.has(grain_dir)) {
    return { valid: false, error: `grain_direction must be one of: ${GRAIN_DIRECTIONS.join(", ")}` };
  }

  const layout_modeRaw = get("preferred_layout_mode").trim();
  const layout_mode = layout_modeRaw || null;
  if (layout_mode && !LAYOUT_SET.has(layout_mode)) {
    return { valid: false, error: `preferred_layout_mode must be one of: ${LAYOUT_MODES.join(", ")}` };
  }

  const unit_typeRaw = get("unit_type").trim();
  const unit_type = unit_typeRaw || null;
  if (unit_type && !UNIT_SET.has(unit_type)) {
    return { valid: false, error: `unit_type must be one of: ${UNIT_TYPES.join(", ")}` };
  }

  const inventoryRaw = numOrNull(get("inventory_count"), 0);

  return {
    valid: true,
    row: {
      stone_type,
      brand_name,
      material_name,
      has_grain: boolOrNull(get("has_grain")),
      grain_direction: grain_dir,
      force_part_rotation: boolOrNull(get("force_part_rotation")),
      preferred_layout_mode: layout_mode,
      thickness_mm,
      width_mm,
      length_mm,
      part_padding_mm: numOrNull(get("part_padding_mm"), 0),
      unit_cost: numOrNull(get("unit_cost"), 0),
      unit_type,
      inventory_count: inventoryRaw !== null ? Math.floor(inventoryRaw) : null,
      can_buy_more: boolOrNull(get("can_buy_more")),
      vendor_name: get("vendor_name").trim() || null,
      markup_percentage: numOrNull(get("markup_percentage"), 0),
      tax_rate_1: numOrNull(get("tax_rate_1"), 0),
      tax_rate_2: numOrNull(get("tax_rate_2"), 0),
      trim_left_right_mm: numOrNull(get("trim_left_right_mm"), 0),
      trim_top_bottom_mm: numOrNull(get("trim_top_bottom_mm"), 0),
      reorder_threshold: inventoryRaw !== null ? Math.floor(numOrNull(get("reorder_threshold"), 0) ?? 0) : null,
    },
  };
}

export function parseAndValidateMaterialCsv(text: string): MaterialCsvRowResult[] {
  const rows = parseMaterialCsv(text);
  return rows.map((raw, i) => {
    const validated = validateMaterialCsvRow(raw);
    if (validated.valid) {
      return { rowIndex: i + 2, raw, valid: true, row: validated.row };
    }
    return { rowIndex: i + 2, raw, valid: false, error: validated.error };
  });
}

const MATERIAL_CSV_HEADERS =
  "stone_type,brand_name,material_name,has_grain,grain_direction,force_part_rotation,preferred_layout_mode,thickness_mm,width_mm,length_mm,part_padding_mm,unit_cost,unit_type,inventory_count,can_buy_more,vendor_name,markup_percentage,tax_rate_1,tax_rate_2,trim_left_right_mm,trim_top_bottom_mm,reorder_threshold";
const MATERIAL_CSV_EXAMPLE =
  "Natural,Brand A,Calacatta White 20mm,false,Doesn't matter,false,Standard,20,3000,1400,0,100,slab,0,true,Vendor Inc,10,0,0,0,0,1";

export const MATERIAL_CSV_TEMPLATE = `${MATERIAL_CSV_HEADERS}\n${MATERIAL_CSV_EXAMPLE}`;

export function downloadMaterialCsvTemplate() {
  const blob = new Blob([MATERIAL_CSV_TEMPLATE], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "materials-import-template.csv";
  a.click();
  URL.revokeObjectURL(url);
}
