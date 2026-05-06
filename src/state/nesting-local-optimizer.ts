import type { NestingPart, NestingResult, NestingSlab, PlacedPart } from "@/lib/nesting-types";

interface PlacementBox {
  x: number;
  y: number;
  width: number;
  height: number;
  partId: string;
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
) {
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

export function optimizeLocally(parts: NestingPart[], slabs: NestingSlab[], kerfWidth: number): NestingResult {
  const placements: PlacedPart[] = [];
  const unplacedParts: string[] = [];
  const slabBoxes = new Map<string, PlacementBox[]>();

  slabs.forEach((s) => slabBoxes.set(s.id, []));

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
      const placed = slabBoxes.get(slab.id) || [];
      const orientations = part.allowRotation ? [false, true] : [false];

      for (const rotated of orientations) {
        const size = getPartDimensions(part, rotated);
        if (size.width > slab.width || size.height > slab.height) continue;

        const pos = findBottomLeftPosition(slab, size, placed, kerfWidth);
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
