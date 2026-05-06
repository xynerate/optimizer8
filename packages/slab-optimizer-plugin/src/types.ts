/**
 * Core types for the slab nesting/optimization plugin.
 * Use these in any host app when passing data to the optimizer.
 */

export interface LShapeData {
  mainWidth: number;
  mainHeight: number;
  cutoutWidth: number;
  cutoutHeight: number;
  cutoutPosition: "top-left" | "top-right" | "bottom-left" | "bottom-right";
}

export interface CircleData {
  radius: number;
}

export interface ArcData {
  radius: number;
  startAngle: number;
  endAngle: number;
}

export interface CutoutData {
  x: number;
  y: number;
  width: number;
  height: number;
  type: "sink" | "hob" | "custom";
}

export interface EdgeProfile {
  edge: "top" | "right" | "bottom" | "left";
  profile: "raw" | "polished" | "bullnose" | "bevel" | "eased" | "ogee" | "waterfall";
}

export interface NestingPart {
  id: string;
  name: string;
  width: number;
  height: number;
  shapeType: "rectangle" | "l_shape" | "circle" | "arc";
  shapeData?: LShapeData | CircleData | ArcData;
  cutouts?: CutoutData[];
  edgeProfiles?: EdgeProfile[];
  allowRotation: boolean;
  isLocked: boolean;
  lockedPosition?: {
    slabId: string;
    x: number;
    y: number;
    rotation: number;
  };
}

export interface NestingSlab {
  id: string;
  name: string;
  width: number;
  height: number;
  stoneType?: string;
  stoneName?: string;
  primaryColor?: string;
  secondaryColor?: string;
  stockSlabId?: string;
  stockInstanceNumber?: number;
}

export interface PlacedPart {
  partId: string;
  slabId: string;
  x: number;
  y: number;
  rotation: number;
  width: number;
  height: number;
}

export interface SlabUsage {
  slabId: string;
  usedArea: number;
  totalArea: number;
  wastePercentage: number;
}

export interface NestingResult {
  placements: PlacedPart[];
  unplacedParts: string[];
  slabUsage: SlabUsage[];
}

export type NestingAlgorithm = "bottom-left" | "skyline" | "maximal-rectangles";

export interface NestingRequest {
  parts: NestingPart[];
  slabs: NestingSlab[];
  kerfWidth: number;
  algorithm?: NestingAlgorithm;
}
