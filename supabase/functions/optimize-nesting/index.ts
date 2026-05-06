import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// Types for the nesting algorithm
interface Part {
  id: string;
  name: string;
  width: number;
  height: number;
  shapeType: 'rectangle' | 'l_shape' | 'circle' | 'arc';
  shapeData?: LShapeData | CircleData | ArcData;
  allowRotation: boolean;
  isLocked: boolean;
  materialDefinitionId?: string;
  stoneType?: string;
  materialName?: string;
  thicknessMm?: number;
  lockedPosition?: { x: number; y: number; rotation: number; slabId?: string };
}

interface LShapeData {
  mainWidth: number;
  mainHeight: number;
  cutoutWidth: number;
  cutoutHeight: number;
  cutoutPosition: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
}

interface CircleData {
  radius: number;
}

interface ArcData {
  radius: number;
  startAngle: number;
  endAngle: number;
}

interface Slab {
  id: string;
  width: number;
  height: number;
  name: string;
  stoneType?: string;
  stoneName?: string;
  thicknessMm?: number;
}

interface PlacedPart {
  partId: string;
  slabId: string;
  x: number;
  y: number;
  rotation: number;
  width: number;
  height: number;
}

type NestingAlgorithm = 'bottom-left' | 'skyline' | 'maximal-rectangles';

interface NestingRequest {
  parts: Part[];
  slabs: Slab[];
  kerfWidth: number;
  algorithm?: NestingAlgorithm;
}

interface NestingResult {
  placements: PlacedPart[];
  unplacedParts: string[];
  slabUsage: { slabId: string; usedArea: number; totalArea: number; wastePercentage: number }[];
}

function normalizeMaterialText(value?: string | null): string {
  return (value ?? '').trim().toLowerCase();
}

function getPartMaterialSignature(part: Part): string | null {
  const stoneType = normalizeMaterialText(part.stoneType);
  const materialName = normalizeMaterialText(part.materialName);
  const thickness = part.thicknessMm == null ? null : Number(part.thicknessMm);
  if (!stoneType || !materialName || thickness == null || !Number.isFinite(thickness)) return null;
  return `${stoneType}|${materialName}|${thickness}`;
}

function getSlabMaterialSignature(slab: Slab): string | null {
  const stoneType = normalizeMaterialText(slab.stoneType);
  const stoneName = normalizeMaterialText(slab.stoneName);
  const thickness = slab.thicknessMm == null ? null : Number(slab.thicknessMm);
  if (!stoneType || !stoneName || thickness == null || !Number.isFinite(thickness)) return null;
  return `${stoneType}|${stoneName}|${thickness}`;
}

function isPartCompatibleWithSlab(part: Part, slab: Slab): boolean {
  const partSignature = getPartMaterialSignature(part);
  if (!partSignature) return false;
  return partSignature === getSlabMaterialSignature(slab);
}

// Shelf-based bin packing algorithm with support for locked parts
class ShelfPacker {
  private shelves: { y: number; height: number; usedWidth: number }[] = [];
  private placements: { x: number; y: number; width: number; height: number; partId: string }[] = [];
  
  constructor(
    private slabWidth: number,
    private slabHeight: number,
    private kerfWidth: number
  ) {}

  // Get bounding box for different shape types
  private getBoundingBox(part: Part, rotated: boolean): { width: number; height: number } {
    let width = part.width;
    let height = part.height;

    if (part.shapeType === 'circle' && part.shapeData) {
      const circleData = part.shapeData as CircleData;
      width = height = circleData.radius * 2;
    } else if (part.shapeType === 'arc' && part.shapeData) {
      const arcData = part.shapeData as ArcData;
      width = height = arcData.radius * 2;
    }

    if (rotated && part.allowRotation) {
      return { width: height, height: width };
    }
    return { width, height };
  }

  // Check if a position collides with existing placements
  private checkCollision(x: number, y: number, width: number, height: number, excludeId?: string): boolean {
    for (const placement of this.placements) {
      if (excludeId && placement.partId === excludeId) continue;
      
      const aLeft = x;
      const aRight = x + width + this.kerfWidth;
      const aTop = y;
      const aBottom = y + height + this.kerfWidth;
      
      const bLeft = placement.x;
      const bRight = placement.x + placement.width + this.kerfWidth;
      const bTop = placement.y;
      const bBottom = placement.y + placement.height + this.kerfWidth;
      
      if (aLeft < bRight && aRight > bLeft && aTop < bBottom && aBottom > bTop) {
        return true;
      }
    }
    return false;
  }

  // Add a locked part first
  addLockedPart(part: Part): boolean {
    if (!part.isLocked || !part.lockedPosition) return false;
    
    const { x, y, rotation } = part.lockedPosition;
    const rotated = rotation === 90 || rotation === 270;
    const { width, height } = this.getBoundingBox(part, rotated);
    
    // Check bounds
    if (x + width > this.slabWidth || y + height > this.slabHeight || x < 0 || y < 0) {
      return false;
    }
    
    // Check collision with other locked parts
    if (this.checkCollision(x, y, width, height)) {
      return false;
    }
    
    this.placements.push({ x, y, width, height, partId: part.id });
    return true;
  }

  // Try to place a part using shelf algorithm
  tryPlace(part: Part): { x: number; y: number; rotation: number } | null {
    // Try both orientations if rotation is allowed
    const orientations = part.allowRotation ? [false, true] : [false];
    
    for (const rotated of orientations) {
      const { width, height } = this.getBoundingBox(part, rotated);
      
      // Skip if part doesn't fit slab at all
      if (width > this.slabWidth || height > this.slabHeight) continue;
      
      // First, try to find space using bottom-left placement
      const position = this.findBottomLeftPosition(width, height);
      if (position) {
        this.placements.push({ 
          x: position.x, 
          y: position.y, 
          width, 
          height, 
          partId: part.id 
        });
        return { 
          x: position.x, 
          y: position.y, 
          rotation: rotated ? 90 : 0 
        };
      }
    }
    
    return null;
  }

  // Bottom-left placement algorithm
  private findBottomLeftPosition(width: number, height: number): { x: number; y: number } | null {
    // Try positions in a grid pattern, preferring bottom-left
    const stepSize = Math.max(1, Math.floor(this.kerfWidth / 2)) || 10;
    
    for (let y = 0; y <= this.slabHeight - height; y += stepSize) {
      for (let x = 0; x <= this.slabWidth - width; x += stepSize) {
        if (!this.checkCollision(x, y, width, height)) {
          // Found a valid position, try to optimize it (move as far left and down as possible)
          let finalX = x;
          let finalY = y;
          
          // Move left
          while (finalX > 0 && !this.checkCollision(finalX - 1, finalY, width, height)) {
            finalX--;
          }
          
          // Move down
          while (finalY > 0 && !this.checkCollision(finalX, finalY - 1, width, height)) {
            finalY--;
          }
          
          return { x: finalX, y: finalY };
        }
      }
    }
    
    return null;
  }

  getUsedArea(): number {
    return this.placements.reduce((sum, p) => sum + p.width * p.height, 0);
  }
}

// Skyline bin packing: maintain skyline segments, place on lowest segment that fits
interface SkylineSeg {
  x: number;
  width: number;
  y: number;
}

class SkylinePacker {
  private skyline: SkylineSeg[] = [];
  private placements: { x: number; y: number; width: number; height: number; partId: string }[] = [];

  constructor(
    private slabWidth: number,
    private slabHeight: number,
    private kerfWidth: number
  ) {
    this.skyline = [{ x: 0, width: slabWidth, y: 0 }];
  }

  private getBoundingBox(part: Part, rotated: boolean): { width: number; height: number } {
    let width = part.width;
    let height = part.height;
    if (part.shapeType === 'circle' && part.shapeData) {
      const r = (part.shapeData as CircleData).radius * 2;
      width = height = r;
    } else if (part.shapeType === 'arc' && part.shapeData) {
      const r = (part.shapeData as ArcData).radius * 2;
      width = height = r;
    }
    if (rotated && part.allowRotation) return { width: height, height: width };
    return { width, height };
  }

  private checkCollision(x: number, y: number, width: number, height: number, excludeId?: string): boolean {
    for (const placement of this.placements) {
      if (excludeId && placement.partId === excludeId) continue;

      const aLeft = x;
      const aRight = x + width + this.kerfWidth;
      const aTop = y;
      const aBottom = y + height + this.kerfWidth;

      const bLeft = placement.x;
      const bRight = placement.x + placement.width + this.kerfWidth;
      const bTop = placement.y;
      const bBottom = placement.y + placement.height + this.kerfWidth;

      if (aLeft < bRight && aRight > bLeft && aTop < bBottom && aBottom > bTop) {
        return true;
      }
    }
    return false;
  }

  private mergeRect(px: number, py: number, w: number, h: number): void {
    const occupiedWidth = w + this.kerfWidth;
    const occupiedHeight = h + this.kerfWidth;
    const newTop = py + occupiedHeight;
    const newSegments: SkylineSeg[] = [];
    for (const seg of this.skyline) {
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
    // Merge adjacent segments with same y
    const merged: SkylineSeg[] = [];
    for (const seg of newSegments) {
      if (seg.width <= 0) continue;
      if (merged.length > 0 && merged[merged.length - 1].y === seg.y && merged[merged.length - 1].x + merged[merged.length - 1].width === seg.x) {
        merged[merged.length - 1].width += seg.width;
      } else {
        merged.push({ ...seg });
      }
    }
    this.skyline = merged;
  }

  addLockedPart(part: Part): boolean {
    if (!part.isLocked || !part.lockedPosition) return false;
    const { x, y, rotation } = part.lockedPosition;
    const rotated = rotation === 90 || rotation === 270;
    const { width, height } = this.getBoundingBox(part, rotated);
    if (x + width > this.slabWidth || y + height > this.slabHeight || x < 0 || y < 0) return false;
    if (this.checkCollision(x, y, width, height)) return false;
    this.placements.push({ x, y, width, height, partId: part.id });
    this.mergeRect(x, y, width, height);
    return true;
  }

  tryPlace(part: Part): { x: number; y: number; rotation: number } | null {
    const orientations = part.allowRotation ? [false, true] : [false];
    for (const rotated of orientations) {
      const { width, height } = this.getBoundingBox(part, rotated);
      if (width > this.slabWidth || height > this.slabHeight) continue;
      let bestPos: { x: number; y: number } | null = null;
      let bestY = this.slabHeight + 1;
      for (const seg of this.skyline) {
        if (seg.width < width || seg.y + height > this.slabHeight) continue;
        if (this.checkCollision(seg.x, seg.y, width, height)) continue;
        if (seg.y < bestY) {
          bestY = seg.y;
          bestPos = { x: seg.x, y: seg.y };
        }
      }
      if (bestPos) {
        const px = bestPos.x;
        const py = bestPos.y;
        this.placements.push({ x: px, y: py, width, height, partId: part.id });
        this.mergeRect(px, py, width, height);
        return { x: px, y: py, rotation: rotated ? 90 : 0 };
      }
    }
    return null;
  }

  getUsedArea(): number {
    return this.placements.reduce((sum, p) => sum + p.width * p.height, 0);
  }
}

// Maximal rectangles: maintain free rects, place using best area-fit, guillotine split
interface FreeRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

class MaxRectanglesPacker {
  private freeRects: FreeRect[] = [];
  private placements: { x: number; y: number; width: number; height: number; partId: string }[] = [];

  constructor(
    private slabWidth: number,
    private slabHeight: number,
    private kerfWidth: number
  ) {
    this.freeRects = [{ x: 0, y: 0, width: slabWidth, height: slabHeight }];
  }

  private getBoundingBox(part: Part, rotated: boolean): { width: number; height: number } {
    let width = part.width;
    let height = part.height;
    if (part.shapeType === 'circle' && part.shapeData) {
      const r = (part.shapeData as CircleData).radius * 2;
      width = height = r;
    } else if (part.shapeType === 'arc' && part.shapeData) {
      const r = (part.shapeData as ArcData).radius * 2;
      width = height = r;
    }
    if (rotated && part.allowRotation) return { width: height, height: width };
    return { width, height };
  }

  private checkCollision(x: number, y: number, width: number, height: number, excludeId?: string): boolean {
    for (const placement of this.placements) {
      if (excludeId && placement.partId === excludeId) continue;

      const aLeft = x;
      const aRight = x + width + this.kerfWidth;
      const aTop = y;
      const aBottom = y + height + this.kerfWidth;

      const bLeft = placement.x;
      const bRight = placement.x + placement.width + this.kerfWidth;
      const bTop = placement.y;
      const bBottom = placement.y + placement.height + this.kerfWidth;

      if (aLeft < bRight && aRight > bLeft && aTop < bBottom && aBottom > bTop) {
        return true;
      }
    }
    return false;
  }

  private placeInFreeRect(rect: FreeRect, w: number, h: number): { x: number; y: number } | null {
    if (rect.width < w || rect.height < h) return null;
    return { x: rect.x, y: rect.y };
  }

  private scoreBestAreaFit(w: number, h: number): { rect: FreeRect; x: number; y: number; waste: number } | null {
    let best: { rect: FreeRect; x: number; y: number; waste: number } | null = null;
    for (const rect of this.freeRects) {
      if (rect.width < w || rect.height < h) continue;
      if (this.checkCollision(rect.x, rect.y, w, h)) continue;
      const waste = rect.width * rect.height - w * h;
      if (best === null || waste < best.waste) {
        best = { rect, x: rect.x, y: rect.y, waste };
      }
    }
    return best;
  }

  private splitFreeRect(rect: FreeRect, px: number, py: number, w: number, h: number): void {
    const newRects: FreeRect[] = [];
    const right = px + w + this.kerfWidth;
    const top = py + h + this.kerfWidth;
    if (rect.x < px && px < rect.x + rect.width) {
      newRects.push({
        x: rect.x,
        y: rect.y,
        width: px - rect.x,
        height: rect.height,
      });
    }
    if (right < rect.x + rect.width) {
      newRects.push({
        x: right,
        y: rect.y,
        width: rect.x + rect.width - right,
        height: rect.height,
      });
    }
    if (rect.y < py && py < rect.y + rect.height) {
      newRects.push({
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: py - rect.y,
      });
    }
    if (top < rect.y + rect.height) {
      newRects.push({
        x: rect.x,
        y: top,
        width: rect.width,
        height: rect.y + rect.height - top,
      });
    }
    for (const nr of newRects) {
      if (nr.width > 0 && nr.height > 0) this.freeRects.push(nr);
    }
  }

  private removeRect(rect: FreeRect): void {
    this.freeRects = this.freeRects.filter((r) => r !== rect);
  }

  addLockedPart(part: Part): boolean {
    if (!part.isLocked || !part.lockedPosition) return false;
    const px = part.lockedPosition.x;
    const py = part.lockedPosition.y;
    const rotated = part.lockedPosition.rotation === 90 || part.lockedPosition.rotation === 270;
    const { width: w, height: h } = this.getBoundingBox(part, rotated);
    if (px + w > this.slabWidth || py + h > this.slabHeight || px < 0 || py < 0) return false;
    if (this.checkCollision(px, py, w, h)) return false;
    this.placements.push({ x: px, y: py, width: w, height: h, partId: part.id });
    const toRemove: FreeRect[] = [];
    const toAdd: FreeRect[] = [];
    for (const rect of this.freeRects) {
      const overlapLeft = Math.max(rect.x, px);
      const overlapRight = Math.min(rect.x + rect.width, px + w + this.kerfWidth);
      const overlapTop = Math.max(rect.y, py);
      const overlapBottom = Math.min(rect.y + rect.height, py + h + this.kerfWidth);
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
          const bw = Math.min(rect.x + rect.width, px + w + this.kerfWidth) - bx;
          if (bw > 0) toAdd.push({ x: bx, y: rect.y, width: bw, height: overlapTop - rect.y });
        }
        if (overlapBottom < rect.y + rect.height) {
          const tx = Math.max(rect.x, px);
          const tw = Math.min(rect.x + rect.width, px + w + this.kerfWidth) - tx;
          if (tw > 0) toAdd.push({ x: tx, y: overlapBottom, width: tw, height: rect.y + rect.height - overlapBottom });
        }
      }
    }
    for (const r of toRemove) this.removeRect(r);
    for (const r of toAdd) {
      if (r.width > 0 && r.height > 0) this.freeRects.push(r);
    }
    return true;
  }

  tryPlace(part: Part): { x: number; y: number; rotation: number } | null {
    const orientations = part.allowRotation ? [false, true] : [false];
    for (const rotated of orientations) {
      const { width, height } = this.getBoundingBox(part, rotated);
      if (width > this.slabWidth || height > this.slabHeight) continue;
      const best = this.scoreBestAreaFit(width, height);
      if (best) {
        const { rect, x: px, y: py } = best;
        this.removeRect(rect);
        this.splitFreeRect(rect, px, py, width, height);
        this.placements.push({ x: px, y: py, width, height, partId: part.id });
        return { x: px, y: py, rotation: rotated ? 90 : 0 };
      }
    }
    return null;
  }

  getUsedArea(): number {
    return this.placements.reduce((sum, p) => sum + p.width * p.height, 0);
  }
}

type PackerInstance = ShelfPacker | SkylinePacker | MaxRectanglesPacker;

function createPacker(algorithm: NestingAlgorithm | undefined, slabWidth: number, slabHeight: number, kerfWidth: number): PackerInstance {
  const algo = algorithm === 'skyline' || algorithm === 'maximal-rectangles' ? algorithm : 'bottom-left';
  if (algo === 'skyline') return new SkylinePacker(slabWidth, slabHeight, kerfWidth);
  if (algo === 'maximal-rectangles') return new MaxRectanglesPacker(slabWidth, slabHeight, kerfWidth);
  return new ShelfPacker(slabWidth, slabHeight, kerfWidth);
}

// Main nesting optimization function
export function optimizeNesting(request: NestingRequest): NestingResult {
  const { parts, slabs, kerfWidth, algorithm } = request;
  const algo: NestingAlgorithm = algorithm === 'skyline' || algorithm === 'maximal-rectangles' ? algorithm : 'bottom-left';

  // Separate locked and unlocked parts
  const lockedParts = parts.filter(p => p.isLocked && p.lockedPosition);
  const unlockedParts = parts.filter(p => !p.isLocked || !p.lockedPosition);

  // Sort unlocked parts by area (largest first) for better packing
  const sortedParts = [...unlockedParts].sort((a, b) => {
    const areaA = a.width * a.height;
    const areaB = b.width * b.height;
    return areaB - areaA;
  });

  const placements: PlacedPart[] = [];
  const unplacedParts: string[] = [];
  const slabPackers: Map<string, PackerInstance> = new Map();

  // Initialize packers for each slab
  for (const slab of slabs) {
    slabPackers.set(slab.id, createPacker(algo, slab.width, slab.height, kerfWidth));
  }

  // First, place all locked parts on their assigned slabs
  for (const part of lockedParts) {
    const slabId = part.lockedPosition?.slabId || slabs[0]?.id;
    if (!slabId) continue;

    const slab = slabs.find((candidate) => candidate.id === slabId);
    if (!slab || !isPartCompatibleWithSlab(part, slab)) {
      unplacedParts.push(part.id);
      continue;
    }

    const packer = slabPackers.get(slabId);
    if (packer && packer.addLockedPart(part)) {
      const rotated = part.lockedPosition!.rotation === 90 || part.lockedPosition!.rotation === 270;
      const { width, height } = getPartDimensions(part, rotated);

      placements.push({
        partId: part.id,
        slabId,
        x: part.lockedPosition!.x,
        y: part.lockedPosition!.y,
        rotation: part.lockedPosition!.rotation,
        width,
        height,
      });
    } else {
      unplacedParts.push(part.id);
    }
  }

  // Then, place unlocked parts using the selected algorithm
  for (const part of sortedParts) {
    let placed = false;

    for (const slab of slabs) {
      if (!isPartCompatibleWithSlab(part, slab)) continue;

      const packer = slabPackers.get(slab.id)!;
      const result = packer.tryPlace(part);

      if (result) {
        const rotated = result.rotation === 90 || result.rotation === 270;
        const { width, height } = getPartDimensions(part, rotated);

        placements.push({
          partId: part.id,
          slabId: slab.id,
          x: result.x,
          y: result.y,
          rotation: result.rotation,
          width,
          height,
        });
        placed = true;
        break;
      }
    }

    if (!placed) {
      unplacedParts.push(part.id);
    }
  }

  // Calculate slab usage statistics
  const slabUsage = slabs.map(slab => {
    const packer = slabPackers.get(slab.id)!;
    const usedArea = packer.getUsedArea();
    const totalArea = slab.width * slab.height;
    const wastePercentage = ((totalArea - usedArea) / totalArea) * 100;

    return {
      slabId: slab.id,
      usedArea,
      totalArea,
      wastePercentage,
    };
  });

  return { placements, unplacedParts, slabUsage };
}

function getPartDimensions(part: Part, rotated: boolean): { width: number; height: number } {
  let width = part.width;
  let height = part.height;
  
  if (part.shapeType === 'circle' && part.shapeData) {
    const circleData = part.shapeData as CircleData;
    width = height = circleData.radius * 2;
  } else if (part.shapeType === 'arc' && part.shapeData) {
    const arcData = part.shapeData as ArcData;
    width = height = arcData.radius * 2;
  }
  
  if (rotated) {
    return { width: height, height: width };
  }
  return { width, height };
}

if (import.meta.main) {
  serve(async (req) => {
    if (req.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders });
    }

    try {
      const request: NestingRequest = await req.json();
      
      // Validate request
      if (!request.parts || !request.slabs || request.kerfWidth === undefined) {
        return new Response(
          JSON.stringify({ error: 'Missing required fields: parts, slabs, kerfWidth' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      
      if (request.slabs.length === 0) {
        return new Response(
          JSON.stringify({ error: 'At least one slab is required' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      if (request.algorithm !== undefined && !['bottom-left', 'skyline', 'maximal-rectangles'].includes(request.algorithm)) {
        return new Response(
          JSON.stringify({ error: 'Invalid algorithm. Use bottom-left, skyline, or maximal-rectangles' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const result = optimizeNesting(request);
      
      return new Response(
        JSON.stringify(result),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    } catch (error) {
      console.error('Nesting optimization error:', error);
      return new Response(
        JSON.stringify({ error: 'Optimization failed', details: (error as Error).message }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
  });
}
