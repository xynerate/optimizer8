/**
 * CSV import for parts (nesting). Template, parse, validate.
 * Supports comma or tab delimiter.
 */

export type ShapeType = "rectangle" | "l_shape" | "circle" | "arc";

export type LShapeCutoutPosition = "top-left" | "top-right" | "bottom-left" | "bottom-right";

export interface LShapeCsvData {
  mainWidth: number;
  mainHeight: number;
  cutoutWidth: number;
  cutoutHeight: number;
  cutoutPosition: LShapeCutoutPosition;
}

export interface CsvPartRow {
  name: string;
  width_mm: number;
  length_mm: number;
  quantity: number;
  shape_type: ShapeType;
  allow_rotation: boolean;
  notes: string | null;
  /** Set when shape_type is l_shape; width_mm/length_mm are then the bounding box. */
  shapeData?: LShapeCsvData;
}

export interface CsvPartRowResult {
  rowIndex: number;
  raw: Record<string, string>;
  valid: boolean;
  error?: string;
  part?: CsvPartRow;
}

export const PARTS_CSV_HEADERS =
  "name,width_mm,length_mm,quantity,shape_type,allow_rotation,notes,l_shape_main_width_mm,l_shape_main_height_mm,l_shape_cutout_width_mm,l_shape_cutout_height_mm,l_shape_cutout_position";
export const PARTS_CSV_EXAMPLE_RECTANGLE =
  "Worktop A,600,1200,2,rectangle,true,Kitchen island,,,,,";
export const PARTS_CSV_EXAMPLE_L_SHAPE =
  "L Worktop,800,600,1,l_shape,true,,800,600,400,300,bottom-right";
export const PARTS_CSV_TEMPLATE = `${PARTS_CSV_HEADERS}\n${PARTS_CSV_EXAMPLE_RECTANGLE}\n${PARTS_CSV_EXAMPLE_L_SHAPE}`;

function detectDelimiter(firstLine: string): string {
  const tabCount = (firstLine.match(/\t/g) ?? []).length;
  const commaCount = (firstLine.match(/,/g) ?? []).length;
  return tabCount >= commaCount && tabCount > 0 ? "\t" : ",";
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

export function parsePartsCsv(text: string): Record<string, string>[] {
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

const VALID_SHAPES: ShapeType[] = ["rectangle", "l_shape", "circle", "arc"];
const VALID_L_SHAPE_POSITIONS: LShapeCutoutPosition[] = [
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
];

export function validatePartsCsvRow(
  raw: Record<string, string>
): { valid: true; part: CsvPartRow } | { valid: false; error: string } {
  const get = (key: string) => raw[key] ?? raw[key.toLowerCase()] ?? "";
  const name = get("name").trim();
  const widthRaw = get("width_mm").trim();
  const lengthRaw = get("length_mm").trim();
  const quantityRaw = get("quantity").trim();
  const shapeRaw = get("shape_type").trim().toLowerCase() || "rectangle";
  const allowRaw = get("allow_rotation").trim().toLowerCase();
  const notes = get("notes").trim() || null;

  if (!name) return { valid: false, error: "name is required" };

  let width_mm = widthRaw ? Number(widthRaw) : NaN;
  let length_mm = lengthRaw ? Number(lengthRaw) : NaN;

  const shape_type = VALID_SHAPES.includes(shapeRaw as ShapeType)
    ? (shapeRaw as ShapeType)
    : "rectangle";

  let shapeData: LShapeCsvData | undefined;

  if (shape_type === "l_shape") {
    const mainW = get("l_shape_main_width_mm").trim();
    const mainH = get("l_shape_main_height_mm").trim();
    const cutW = get("l_shape_cutout_width_mm").trim();
    const cutH = get("l_shape_cutout_height_mm").trim();
    const posRaw = get("l_shape_cutout_position").trim().toLowerCase().replace("_", "-");
    if (!mainW || !mainH || !cutW || !cutH || !posRaw)
      return {
        valid: false,
        error:
          "l_shape requires l_shape_main_width_mm, l_shape_main_height_mm, l_shape_cutout_width_mm, l_shape_cutout_height_mm, l_shape_cutout_position",
      };
    const mainWidth = Number(mainW);
    const mainHeight = Number(mainH);
    const cutoutWidth = Number(cutW);
    const cutoutHeight = Number(cutH);
    if (
      Number.isNaN(mainWidth) ||
      mainWidth <= 0 ||
      Number.isNaN(mainHeight) ||
      mainHeight <= 0 ||
      Number.isNaN(cutoutWidth) ||
      cutoutWidth <= 0 ||
      Number.isNaN(cutoutHeight) ||
      cutoutHeight <= 0
    )
      return { valid: false, error: "L-shape dimensions must be positive numbers" };
    const cutoutPosition = VALID_L_SHAPE_POSITIONS.includes(posRaw as LShapeCutoutPosition)
      ? (posRaw as LShapeCutoutPosition)
      : null;
    if (!cutoutPosition)
      return {
        valid: false,
        error: "l_shape_cutout_position must be one of: top-left, top-right, bottom-left, bottom-right",
      };
    shapeData = {
      mainWidth,
      mainHeight,
      cutoutWidth,
      cutoutHeight,
      cutoutPosition,
    };
    width_mm = Math.max(mainWidth, cutoutWidth);
    length_mm = Math.max(mainHeight, cutoutHeight);
  } else {
    if (Number.isNaN(width_mm) || width_mm <= 0)
      return { valid: false, error: "width_mm must be a positive number" };
    if (Number.isNaN(length_mm) || length_mm <= 0)
      return { valid: false, error: "length_mm must be a positive number" };
  }

  let quantity = 1;
  if (quantityRaw !== "") {
    const q = Number(quantityRaw);
    if (Number.isNaN(q) || q < 1)
      return { valid: false, error: "quantity must be at least 1" };
    quantity = Math.floor(q);
  }

  const allow_rotation =
    allowRaw === "" || allowRaw === "true" || allowRaw === "1" || allowRaw === "yes";

  return {
    valid: true,
    part: {
      name,
      width_mm,
      length_mm,
      quantity,
      shape_type,
      allow_rotation,
      notes,
      ...(shapeData && { shapeData }),
    },
  };
}

export function parseAndValidatePartsCsv(text: string): CsvPartRowResult[] {
  const rows = parsePartsCsv(text);
  return rows.map((raw, i) => {
    const validated = validatePartsCsvRow(raw);
    if (validated.valid)
      return { rowIndex: i + 2, raw, valid: true, part: validated.part };
    return { rowIndex: i + 2, raw, valid: false, error: validated.error };
  });
}

export function downloadPartsCsvTemplate() {
  const blob = new Blob([PARTS_CSV_TEMPLATE], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "parts-import-template.csv";
  a.click();
  URL.revokeObjectURL(url);
}
