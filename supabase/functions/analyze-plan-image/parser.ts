/**
 * Parse raw OCR text into part dimensions (width_mm, length_mm, name, quantity).
 * Used by the analyze-plan-image Edge Function after OCR returns text.
 */

export interface CsvPartRow {
  name: string;
  width_mm: number;
  length_mm: number;
  quantity: number;
  shape_type: "rectangle" | "l_shape" | "circle" | "arc";
  allow_rotation: boolean;
  notes: string | null;
}

export interface ParserOptions {
  /** When set, treat parsed numbers as "plan units" and multiply by this to get mm */
  scaleMmPerUnit?: number;
}

// Dimension pattern: number x number, with optional × and optional units (mm, cm, in, ")
// Captures: (label?), (w), (h), (unit?), (qty?)
const DIMENSION_REGEX =
  /(?:^|[\n\r])(?:([^:\n\r]*?)\s*[:\-]\s*)?(\d+(?:\.\d+)?)\s*[x×X]\s*(\d+(?:\.\d+)?)\s*(mm|cm|in|"|'')?(?:\s*(?:x|qty|quantity)\s*(\d+))?/gim;

const MM_PER_IN = 25.4;
const MM_PER_CM = 10;

function toMm(value: number, unit: string | undefined): number {
  if (!unit) return value; // assume mm
  const u = unit.toLowerCase().replace(/''/g, '"');
  if (u === "mm") return value;
  if (u === "cm") return value * MM_PER_CM;
  if (u === "in" || u === '"') return value * MM_PER_IN;
  return value;
}

/**
 * Parse OCR text into CsvPartRow[]. Looks for dimension patterns like
 * "600 x 400", "600×400 mm", "Part 1: 24 x 48 in", "Worktop A - 1200 x 600 mm x2".
 */
export function parseDimensionsToParts(
  text: string,
  options?: ParserOptions
): CsvPartRow[] {
  const scale = options?.scaleMmPerUnit ?? 1;
  const parts: CsvPartRow[] = [];
  let index = 0;
  let match: RegExpExecArray | null;
  const re = new RegExp(DIMENSION_REGEX.source, "gim");
  while ((match = re.exec(text)) !== null) {
    const label = match[1]?.trim() || "";
    const w = parseFloat(match[2]);
    const h = parseFloat(match[3]);
    const unit = match[4];
    const qtyRaw = match[5];
    const quantity = qtyRaw ? Math.max(1, parseInt(qtyRaw, 10)) : 1;
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) continue;
    let widthMm = toMm(w, unit);
    let heightMm = toMm(h, unit);
    // Apply scale only when no unit was given (plan units, e.g. grid squares)
    if (!unit && scale !== 1) {
      widthMm *= scale;
      heightMm *= scale;
    }
    const name = label || `Part ${index + 1}`;
    parts.push({
      name,
      width_mm: Math.round(widthMm * 100) / 100,
      length_mm: Math.round(heightMm * 100) / 100,
      quantity: Math.max(1, quantity),
      shape_type: "rectangle",
      allow_rotation: true,
      notes: null,
    });
    index += 1;
  }
  return parts;
}
