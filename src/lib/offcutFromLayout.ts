/**
 * Compute leftover (free) regions from slab and placements, then derive
 * off-cut dimensions as a single rectangle or L-shape (one whole shape).
 * Uses guillotine-style subtraction: slab minus each placement.
 */

import type { PlacedPart, NestingSlab } from "./nesting-types";
import type { LShapeData } from "./nesting-types";

export interface FreeRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type OffCutShapeType = "rectangle" | "l_shape";

export interface OffCutDimensions {
  shape_type: OffCutShapeType;
  width_mm: number;
  length_mm: number;
  shape_data?: LShapeData;
}

/**
 * Subtract a rectangle from a list of free rects using guillotine split.
 * Returns the remaining free rects (0–4 new rects can appear).
 */
function subtractRect(
  freeRects: FreeRect[],
  px: number,
  py: number,
  pw: number,
  ph: number
): FreeRect[] {
  const result: FreeRect[] = [];
  for (const r of freeRects) {
    const overlapLeft = Math.max(r.x, px);
    const overlapRight = Math.min(r.x + r.width, px + pw);
    const overlapTop = Math.max(r.y, py);
    const overlapBottom = Math.min(r.y + r.height, py + ph);
    if (overlapLeft >= overlapRight || overlapTop >= overlapBottom) {
      result.push({ ...r });
      continue;
    }
    if (r.x < overlapLeft) {
      result.push({
        x: r.x,
        y: r.y,
        width: overlapLeft - r.x,
        height: r.height,
      });
    }
    if (overlapRight < r.x + r.width) {
      result.push({
        x: overlapRight,
        y: r.y,
        width: r.x + r.width - overlapRight,
        height: r.height,
      });
    }
    if (r.y < overlapTop) {
      const bx = Math.max(r.x, px);
      const bw = Math.min(r.x + r.width, px + pw) - bx;
      if (bw > 0) {
        result.push({ x: bx, y: r.y, width: bw, height: overlapTop - r.y });
      }
    }
    if (overlapBottom < r.y + r.height) {
      const tx = Math.max(r.x, px);
      const tw = Math.min(r.x + r.width, px + pw) - tx;
      if (tw > 0) {
        result.push({
          x: tx,
          y: overlapBottom,
          width: tw,
          height: r.y + r.height - overlapBottom,
        });
      }
    }
  }
  return result.filter((r) => r.width > 0 && r.height > 0);
}

/**
 * Compute free rectangles on a slab after subtracting all placements.
 */
export function computeFreeRects(
  slabWidth: number,
  slabHeight: number,
  placements: PlacedPart[],
  kerfWidth: number = 0
): FreeRect[] {
  let free: FreeRect[] = [{ x: 0, y: 0, width: slabWidth, height: slabHeight }];
  for (const p of placements) {
    const pw = p.width + kerfWidth;
    const ph = p.height + kerfWidth;
    free = subtractRect(free, p.x, p.y, pw, ph);
  }
  return free;
}

/** Two rects share an edge if they are adjacent (no gap, no overlap). */
function rectsShareEdge(a: FreeRect, b: FreeRect): boolean {
  const aRight = a.x + a.width;
  const aBottom = a.y + a.height;
  const bRight = b.x + b.width;
  const bBottom = b.y + b.height;
  if (aRight === b.x || bRight === a.x) {
    const top = Math.max(a.y, b.y);
    const bottom = Math.min(aBottom, bBottom);
    return top < bottom;
  }
  if (aBottom === b.y || bBottom === a.y) {
    const left = Math.max(a.x, b.x);
    const right = Math.min(aRight, bRight);
    return left < right;
  }
  return false;
}

/**
 * Check if two adjacent rects form an L-shape. The L = bounding box minus one cutout.
 * Returns L-shape representation or null.
 */
function tryFormLShape(a: FreeRect, b: FreeRect): OffCutDimensions | null {
  if (!rectsShareEdge(a, b)) return null;
  const minX = Math.min(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxX = Math.max(a.x + a.width, b.x + b.width);
  const maxY = Math.max(a.y + a.height, b.y + b.height);
  const boundW = maxX - minX;
  const boundH = maxY - minY;
  const areaSum = a.width * a.height + b.width * b.height;
  if (Math.abs(boundW * boundH - areaSum) > 1) return null;

  let cutoutW = 0;
  let cutoutH = 0;
  let cutoutPos: LShapeData["cutoutPosition"] = "bottom-right";

  const aR = a.x + a.width;
  const aB = a.y + a.height;
  const bR = b.x + b.width;
  const bB = b.y + b.height;

  if (a.x === minX && a.y === minY && b.x === minX && bB === maxY) {
    cutoutW = boundW - a.width;
    cutoutH = boundH - b.height;
    cutoutPos = "top-right";
  } else if (b.x === minX && b.y === minY && a.x === minX && aB === maxY) {
    cutoutW = boundW - b.width;
    cutoutH = boundH - a.height;
    cutoutPos = "top-right";
  } else if (aR === maxX && a.y === minY) {
    cutoutW = boundW - a.width;
    cutoutH = a.height;
    cutoutPos = "top-left";
  } else if (bR === maxX && b.y === minY) {
    cutoutW = boundW - b.width;
    cutoutH = b.height;
    cutoutPos = "top-left";
  } else if (aR === maxX && aB === maxY) {
    cutoutW = a.width;
    cutoutH = boundH - a.height;
    cutoutPos = "bottom-right";
  } else if (bR === maxX && bB === maxY) {
    cutoutW = b.width;
    cutoutH = boundH - b.height;
    cutoutPos = "bottom-right";
  } else if (aB === maxY && a.x === minX) {
    cutoutW = a.width;
    cutoutH = boundH - a.height;
    cutoutPos = "bottom-left";
  } else if (bB === maxY && b.x === minX) {
    cutoutW = b.width;
    cutoutH = boundH - b.height;
    cutoutPos = "bottom-left";
  } else {
    return null;
  }
  if (cutoutW <= 0 || cutoutH <= 0) return null;
  return {
    shape_type: "l_shape",
    width_mm: boundW,
    length_mm: boundH,
    shape_data: {
      mainWidth: boundW,
      mainHeight: boundH,
      cutoutWidth: cutoutW,
      cutoutHeight: cutoutH,
      cutoutPosition: cutoutPos,
    },
  };
}

/**
 * From free rects, pick the best off-cut: either the largest rectangle,
 * or an L-shape if two adjacent rects form one.
 */
export function pickOffCutDimensions(freeRects: FreeRect[]): OffCutDimensions | null {
  if (freeRects.length === 0) return null;
  const byArea = [...freeRects].sort((a, b) => b.width * b.height - a.width * a.height);
  const largest = byArea[0];
  if (freeRects.length === 1) {
    return {
      shape_type: "rectangle",
      width_mm: largest.width,
      length_mm: largest.height,
    };
  }
  for (let i = 0; i < byArea.length - 1; i++) {
    for (let j = i + 1; j < byArea.length; j++) {
      const l = tryFormLShape(byArea[i], byArea[j]);
      if (l) return l;
    }
  }
  return {
    shape_type: "rectangle",
    width_mm: largest.width,
    length_mm: largest.height,
  };
}

/**
 * Compute off-cut dimensions for a slab from its placements.
 */
export function computeOffCutFromLayout(
  slab: NestingSlab,
  placements: PlacedPart[],
  kerfWidth: number
): OffCutDimensions | null {
  const free = computeFreeRects(slab.width, slab.height, placements, kerfWidth);
  return pickOffCutDimensions(free);
}
