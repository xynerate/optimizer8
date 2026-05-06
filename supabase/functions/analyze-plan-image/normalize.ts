/**
 * Normalize extracted entities to WorktopMeasurement format.
 * - Convert all values to mm
 * - Split compound values (width x height) into structured fields
 */

import type { RawEntity } from "./entityExtractor.ts";

export interface WorktopMeasurement {
  entity: string;
  value?: number;
  unit: string;
  width_mm?: number;
  height_mm?: number;
  extra?: Record<string, unknown>;
}

const MM_PER_CM = 10;
const MM_PER_IN = 25.4;

function toMm(value: number, unit: string | undefined): number {
  if (!unit) return value;
  const u = unit.toLowerCase().trim();
  if (u === "mm") return value;
  if (u === "cm") return value * MM_PER_CM;
  if (u === "in" || u === '"') return value * MM_PER_IN;
  return value;
}

/** CsvPartRow for parts table (matches parser.ts) */
export interface CsvPartRow {
  name: string;
  width_mm: number;
  length_mm: number;
  quantity: number;
  shape_type: "rectangle" | "l_shape" | "circle" | "arc";
  allow_rotation: boolean;
  notes: string | null;
}

/**
 * Normalize raw entities to WorktopMeasurement[].
 * All values converted to mm; compound values (width x height) into width_mm, height_mm.
 */
export function normalizeToWorktopMeasurements(rawEntities: RawEntity[]): WorktopMeasurement[] {
  return rawEntities.map((e) => {
    const unit = e.unit ?? "mm";
    const result: WorktopMeasurement = {
      entity: e.entity,
      unit,
      extra: e.extra,
    };

    if (e.width != null && e.height != null) {
      result.width_mm = Math.round(toMm(e.width, e.unit) * 100) / 100;
      result.height_mm = Math.round(toMm(e.height, e.unit) * 100) / 100;
      result.extra = { ...(result.extra ?? {}), type: e.type ?? "custom" };
    } else if (e.value != null) {
      result.value = Math.round(toMm(e.value, e.unit) * 100) / 100;
    }

    if (e.type) {
      result.extra = { ...(result.extra ?? {}), type: e.type };
    }

    return result;
  });
}

/**
 * Map WorktopMeasurement[] to CsvPartRow[] for fabrication.
 * Worktop_length + depth → main slab part. Thickness and cutouts stored in worktop_measurements for quoting.
 */
export function worktopMeasurementsToParts(measurements: WorktopMeasurement[]): CsvPartRow[] {
  const parts: CsvPartRow[] = [];
  const length = measurements.find((m) => m.entity === "worktop_length");
  const depth = measurements.find((m) => m.entity === "depth");
  const width = measurements.find((m) => m.entity === "width");
  const thickness = measurements.find((m) => m.entity === "thickness");

  if (length?.value != null && (depth?.value != null || width?.value != null)) {
    const lenMm = length.value;
    const depMm = depth?.value ?? width?.value ?? 0;
    if (depMm > 0) {
      const thicknessNote = thickness?.value != null ? `Thickness: ${thickness.value}mm` : null;
      parts.push({
        name: "Worktop",
        width_mm: Math.round(depMm * 100) / 100,
        length_mm: Math.round(lenMm * 100) / 100,
        quantity: 1,
        shape_type: "rectangle",
        allow_rotation: true,
        notes: thicknessNote,
      });
    }
  } else if (width?.value != null && length?.value != null) {
    parts.push({
      name: "Worktop",
      width_mm: Math.round(width.value * 100) / 100,
      length_mm: Math.round(length.value * 100) / 100,
      quantity: 1,
      shape_type: "rectangle",
      allow_rotation: true,
      notes: thickness?.value != null ? `Thickness: ${thickness.value}mm` : null,
    });
  }

  return parts;
}
