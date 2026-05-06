import {
  type NestingAlgorithm,
  type NestingPart,
  type NestingResult,
  type NestingSlab,
  type PlacedPart,
  isPartCompatibleWithSlab,
} from "@/lib/nesting-types";

interface PlacementBox {
  x: number;
  y: number;
  width: number;
  height: number;
  partId: string;
}

interface SkylineSeg {
  x: number;
  width: number;
  y: number;
}

interface FreeRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function getPartDimensions(part: NestingPart, rotated: boolean): { width: number; height: number } {
  const width = Number(part.width);
  const height = Number(part.height);
  if (rotated && part.allowRotation) {
    return { width: height, height: width };
  }
  return { width, height };
}

function collides(
  candidate: { x: number; y: number; width: number; height: number },
  placed: PlacementBox[],
  kerfWidth: number,
  excludePartId?: string
) {
  return placed.some((p) => {
    if (excludePartId && p.partId === excludePartId) return false;

    const aLeft = candidate.x;
    const aRight = candidate.x + candidate.width + kerfWidth;
    const aTop = candidate.y;
    const aBottom = candidate.y + candidate.height + kerfWidth;

    const bLeft = p.x;
    const bRight = p.x + p.width + kerfWidth;
    const bTop = p.y;
    const bBottom = p.y + p.height + kerfWidth;

    return aLeft < bRight && aRight > bLeft && aTop < bBottom && aBottom > bTop;
  });
}

function findBottomLeftPosition(
  slab: NestingSlab,
  box: { width: number; height: number },
  placed: PlacementBox[],
  kerfWidth: number
): { x: number; y: number } | null {
  const maxX = Math.max(0, slab.width - box.width);
  const maxY = Math.max(0, slab.height - box.height);
  const step = 5;

  for (let y = 0; y <= maxY; y += step) {
    for (let x = 0; x <= maxX; x += step) {
      if (!collides({ x, y, width: box.width, height: box.height }, placed, kerfWidth)) {
        return { x, y };
      }
    }
  }
  return null;
}

function mergeRectIntoSkyline(
  skyline: SkylineSeg[],
  px: number,
  py: number,
  w: number,
  h: number,
  kerfWidth: number
): void {
  const occupiedWidth = w + kerfWidth;
  const occupiedHeight = h + kerfWidth;
  const newTop = py + occupiedHeight;
  const newSegments: SkylineSeg[] = [];
  for (const seg of skyline) {
    const segEnd = seg.x + seg.width;
    const overlapLeft = Math.max(seg.x, px);
    const overlapRight = Math.min(segEnd, px + occupiedWidth);
    if (overlapLeft >= overlapRight) {
      newSegments.push(seg);
      continue;
    }
    const newY = Math.max(seg.y, newTop);
    if (seg.x < overlapLeft) {
      newSegments.push({ x: seg.x, width: overlapLeft - seg.x, y: seg.y });
    }
    newSegments.push({ x: overlapLeft, width: overlapRight - overlapLeft, y: newY });
    if (overlapRight < segEnd) {
      newSegments.push({ x: overlapRight, width: segEnd - overlapRight, y: seg.y });
    }
  }
  const merged: SkylineSeg[] = [];
  for (const seg of newSegments) {
    if (seg.width <= 0) continue;
    const last = merged[merged.length - 1];
    if (last && last.y === seg.y && last.x + last.width === seg.x) {
      last.width += seg.width;
    } else {
      merged.push({ ...seg });
    }
  }
  skyline.length = 0;
  skyline.push(...merged);
}

function findSkylinePosition(
  slab: NestingSlab,
  box: { width: number; height: number },
  skyline: SkylineSeg[],
  placed: PlacementBox[],
  kerfWidth: number
): { x: number; y: number } | null {
  let bestPos: { x: number; y: number } | null = null;
  let bestY = slab.height + 1;
  for (const seg of skyline) {
    if (seg.width < box.width || seg.y + box.height > slab.height) continue;

    const candidate = { x: seg.x, y: seg.y, width: box.width, height: box.height };
    if (collides(candidate, placed, kerfWidth)) continue;

    if (seg.y < bestY) {
      bestY = seg.y;
      bestPos = { x: seg.x, y: seg.y };
    }
  }

  return bestPos;
}

function subtractRectFromFreeRects(
  freeRects: FreeRect[],
  px: number,
  py: number,
  w: number,
  h: number,
  kerfWidth: number
): void {
  const occupiedWidth = w + kerfWidth;
  const occupiedHeight = h + kerfWidth;
  const toRemove: FreeRect[] = [];
  const toAdd: FreeRect[] = [];
  for (const rect of freeRects) {
    const overlapLeft = Math.max(rect.x, px);
    const overlapRight = Math.min(rect.x + rect.width, px + occupiedWidth);
    const overlapTop = Math.max(rect.y, py);
    const overlapBottom = Math.min(rect.y + rect.height, py + occupiedHeight);
    if (overlapLeft < overlapRight && overlapTop < overlapBottom) {
      toRemove.push(rect);
      if (rect.x < overlapLeft) {
        toAdd.push({ x: rect.x, y: py, width: overlapLeft - rect.x, height: rect.y + rect.height - py });
      }
      if (overlapRight < rect.x + rect.width) {
        toAdd.push({ x: overlapRight, y: py, width: rect.x + rect.width - overlapRight, height: rect.y + rect.height - py });
      }
      if (rect.y < overlapTop) {
        const bx = Math.max(rect.x, px);
        const bw = Math.min(rect.x + rect.width, px + occupiedWidth) - bx;
        if (bw > 0) toAdd.push({ x: bx, y: rect.y, width: bw, height: overlapTop - rect.y });
      }
      if (overlapBottom < rect.y + rect.height) {
        const tx = Math.max(rect.x, px);
        const tw = Math.min(rect.x + rect.width, px + occupiedWidth) - tx;
        if (tw > 0) toAdd.push({ x: tx, y: overlapBottom, width: tw, height: rect.y + rect.height - overlapBottom });
      }
    }
  }
  for (const r of toRemove) {
    const i = freeRects.indexOf(r);
    if (i !== -1) freeRects.splice(i, 1);
  }
  for (const r of toAdd) {
    if (r.width > 0 && r.height > 0) freeRects.push(r);
  }
}

function splitFreeRect(
  rect: FreeRect,
  px: number,
  py: number,
  w: number,
  h: number,
  freeRects: FreeRect[],
  kerfWidth: number
): void {
  const right = px + w + kerfWidth;
  const top = py + h + kerfWidth;
  if (rect.x < px && px < rect.x + rect.width) {
    freeRects.push({ x: rect.x, y: rect.y, width: px - rect.x, height: rect.height });
  }
  if (right < rect.x + rect.width) {
    freeRects.push({ x: right, y: rect.y, width: rect.x + rect.width - right, height: rect.height });
  }
  if (rect.y < py && py < rect.y + rect.height) {
    freeRects.push({ x: rect.x, y: rect.y, width: rect.width, height: py - rect.y });
  }
  if (top < rect.y + rect.height) {
    freeRects.push({ x: rect.x, y: top, width: rect.width, height: rect.y + rect.height - top });
  }
}

function findMaxRectPosition(
  box: { width: number; height: number },
  freeRects: FreeRect[],
  placed: PlacementBox[],
  kerfWidth: number
): { x: number; y: number; rect: FreeRect } | null {
  let best: { rect: FreeRect; x: number; y: number; waste: number } | null = null;
  for (const rect of freeRects) {
    if (rect.width < box.width || rect.height < box.height) continue;

    const candidate = { x: rect.x, y: rect.y, width: box.width, height: box.height };
    if (collides(candidate, placed, kerfWidth)) continue;

    const waste = rect.width * rect.height - box.width * box.height;
    if (best === null || waste < best.waste) {
      best = { rect, x: rect.x, y: rect.y, waste };
    }
  }
  return best ? { x: best.x, y: best.y, rect: best.rect } : null;
}

export function optimizeLocally(
  parts: NestingPart[],
  slabs: NestingSlab[],
  kerfWidth: number,
  algorithm: NestingAlgorithm = "bottom-left"
): NestingResult {
  const placements: PlacedPart[] = [];
  const unplacedParts: string[] = [];
  const slabBoxes = new Map<string, PlacementBox[]>();
  const slabSkylines = new Map<string, SkylineSeg[]>();
  const slabFreeRects = new Map<string, FreeRect[]>();

  slabs.forEach((s) => {
    slabBoxes.set(s.id, []);
    if (algorithm === "skyline") slabSkylines.set(s.id, [{ x: 0, width: s.width, y: 0 }]);
    if (algorithm === "maximal-rectangles") slabFreeRects.set(s.id, [{ x: 0, y: 0, width: s.width, height: s.height }]);
  });

  const lockedParts = parts.filter((p) => p.isLocked && p.lockedPosition);
  const unlockedParts = parts
    .filter((p) => !p.isLocked || !p.lockedPosition)
    .sort((a, b) => b.width * b.height - a.width * a.height);

  for (const part of lockedParts) {
    const lock = part.lockedPosition!;
    const slab = slabs.find((s) => s.id === lock.slabId);
    if (!slab) {
      unplacedParts.push(part.id);
      continue;
    }
    if (!isPartCompatibleWithSlab(part, slab)) {
      unplacedParts.push(part.id);
      continue;
    }

    const rotated = lock.rotation === 90 || lock.rotation === 270;
    const size = getPartDimensions(part, rotated);

    if (
      lock.x < 0 ||
      lock.y < 0 ||
      lock.x + size.width > slab.width ||
      lock.y + size.height > slab.height
    ) {
      unplacedParts.push(part.id);
      continue;
    }

    const placed = slabBoxes.get(slab.id) || [];
    if (collides({ x: lock.x, y: lock.y, width: size.width, height: size.height }, placed, kerfWidth)) {
      unplacedParts.push(part.id);
      continue;
    }

    placed.push({ x: lock.x, y: lock.y, width: size.width, height: size.height, partId: part.id });
    slabBoxes.set(slab.id, placed);
    if (algorithm === "skyline") {
      const sky = slabSkylines.get(slab.id)!;
      mergeRectIntoSkyline(sky, lock.x, lock.y, size.width, size.height, kerfWidth);
    }
    if (algorithm === "maximal-rectangles") {
      const rects = slabFreeRects.get(slab.id)!;
      subtractRectFromFreeRects(rects, lock.x, lock.y, size.width, size.height, kerfWidth);
    }
    placements.push({
      partId: part.id,
      slabId: slab.id,
      x: lock.x,
      y: lock.y,
      rotation: lock.rotation,
      width: size.width,
      height: size.height,
    });
  }

  for (const part of unlockedParts) {
    let done = false;

    for (const slab of slabs) {
      if (!isPartCompatibleWithSlab(part, slab)) continue;

      const placed = slabBoxes.get(slab.id) || [];
      const orientations = part.allowRotation ? [false, true] : [false];

      for (const rotated of orientations) {
        const size = getPartDimensions(part, rotated);
        if (size.width > slab.width || size.height > slab.height) continue;

        let pos: { x: number; y: number } | null = null;

        if (algorithm === "skyline") {
          const sky = slabSkylines.get(slab.id)!;
          pos = findSkylinePosition(slab, size, sky, placed, kerfWidth);
          if (pos) mergeRectIntoSkyline(sky, pos.x, pos.y, size.width, size.height, kerfWidth);
        } else if (algorithm === "maximal-rectangles") {
          const rects = slabFreeRects.get(slab.id)!;
          const best = findMaxRectPosition(size, rects, placed, kerfWidth);
          if (best) {
            pos = { x: best.x, y: best.y };
            const idx = rects.indexOf(best.rect);
            if (idx !== -1) rects.splice(idx, 1);
            splitFreeRect(best.rect, best.x, best.y, size.width, size.height, rects, kerfWidth);
          }
        } else {
          pos = findBottomLeftPosition(slab, size, placed, kerfWidth);
        }

        if (!pos) continue;

        placed.push({ x: pos.x, y: pos.y, width: size.width, height: size.height, partId: part.id });
        slabBoxes.set(slab.id, placed);
        placements.push({
          partId: part.id,
          slabId: slab.id,
          x: pos.x,
          y: pos.y,
          rotation: rotated ? 90 : 0,
          width: size.width,
          height: size.height,
        });
        done = true;
        break;
      }

      if (done) break;
    }

    if (!done) unplacedParts.push(part.id);
  }

  const slabUsage = slabs.map((slab) => {
    const usedArea = (slabBoxes.get(slab.id) || []).reduce((sum, p) => sum + p.width * p.height, 0);
    const totalArea = slab.width * slab.height;
    const wastePercentage = totalArea > 0 ? ((totalArea - usedArea) / totalArea) * 100 : 100;
    return {
      slabId: slab.id,
      usedArea,
      totalArea,
      wastePercentage,
    };
  });

  return { placements, unplacedParts, slabUsage };
}
