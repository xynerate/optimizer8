import React, { useRef, useState, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import { NestingSlab, NestingPart, PlacedPart, getPartColorByDimensions, getLShapePath, L_SHAPE_BOUNDARY_DRAWN } from '@/lib/nesting-types';
import { Lock, Unlock, Move, ZoomIn, ZoomOut, RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type DiagramLabelStyle = 'bold' | 'plain';

interface SlabCanvasProps {
  slab: NestingSlab;
  parts: NestingPart[];
  placements: PlacedPart[];
  kerfWidth: number;
  snapToKerfEnabled?: boolean;
  labelStyle?: DiagramLabelStyle;
  selectedPartId: string | null;
  onSelectPart: (partId: string | null) => void;
  onUpdatePlacement: (partId: string, updates: Partial<PlacedPart>) => void;
  onLockPart: (partId: string, locked: boolean) => void;
  scale?: number;
}

const CANVAS_PADDING = 40;
const MIN_SCALE = 0.1;
const MAX_SCALE = 3;
const SNAP_THRESHOLD_MM = 17;
const LARGE_VIEWPORT_BREAKPOINT = 1280;

interface KerfSnapResult {
  value: number;
  guide: number | null;
}

interface DragPreviewPosition {
  x: number;
  y: number;
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function rectanglesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number }
) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function getKerfSnap(
  value: number,
  movingSize: number,
  maxValue: number,
  others: PlacedPart[],
  kerfWidth: number,
  axis: 'x' | 'y'
): KerfSnapResult {
  let nearestDistance = SNAP_THRESHOLD_MM + 1;
  let snappedValue = value;
  let guide: number | null = null;
  const axisLimit = maxValue + movingSize;

  for (const other of others) {
    const otherStart = axis === 'x' ? other.x : other.y;
    const otherSize = axis === 'x' ? other.width : other.height;

    const afterOther = clamp(otherStart + otherSize + kerfWidth, 0, maxValue);
    const beforeOther = clamp(otherStart - movingSize - kerfWidth, 0, maxValue);

    const distanceAfter = Math.abs(value - afterOther);
    if (distanceAfter < nearestDistance) {
      nearestDistance = distanceAfter;
      snappedValue = afterOther;
      guide = clamp(otherStart + otherSize + kerfWidth / 2, 0, axisLimit);
    }

    const distanceBefore = Math.abs(value - beforeOther);
    if (distanceBefore < nearestDistance) {
      nearestDistance = distanceBefore;
      snappedValue = beforeOther;
      guide = clamp(otherStart - kerfWidth / 2, 0, axisLimit);
    }
  }

  if (nearestDistance > SNAP_THRESHOLD_MM) {
    return { value, guide: null };
  }

  return { value: snappedValue, guide };
}

export function SlabCanvas({
  slab,
  parts,
  placements,
  kerfWidth,
  snapToKerfEnabled = true,
  labelStyle = 'bold',
  selectedPartId,
  onSelectPart,
  onUpdatePlacement,
  onLockPart,
  scale: externalScale,
}: SlabCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [internalScale, setInternalScale] = useState(0.3);
  const [fitScale, setFitScale] = useState<number | null>(null);
  const [isLargeViewport, setIsLargeViewport] = useState(false);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [activePointerId, setActivePointerId] = useState<number | null>(null);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [dragPartStart, setDragPartStart] = useState({ x: 0, y: 0 });
  const [dragPreview, setDragPreview] = useState<DragPreviewPosition | null>(null);
  const [isDropValid, setIsDropValid] = useState(true);
  const [snapGuideX, setSnapGuideX] = useState<number | null>(null);
  const [snapGuideY, setSnapGuideY] = useState<number | null>(null);

  const isScaleLocked = externalScale == null && isLargeViewport;
  const scale = externalScale ?? (isScaleLocked ? fitScale ?? internalScale : internalScale);

  // Filter placements for this slab
  const slabPlacements = placements.filter(p => p.slabId === slab.id);

  // Get part by ID
  const getPartById = useCallback((partId: string) => {
    return parts.find(p => p.id === partId);
  }, [parts]);

  // Calculate canvas dimensions
  const canvasWidth = slab.width * scale + CANVAS_PADDING * 2;
  const canvasHeight = slab.height * scale + CANVAS_PADDING * 2;

  useEffect(() => {
    const media = window.matchMedia(`(min-width: ${LARGE_VIEWPORT_BREAKPOINT}px)`);
    const onChange = () => setIsLargeViewport(media.matches);
    onChange();
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (!isScaleLocked) {
      setFitScale(null);
      return;
    }

    const container = containerRef.current;
    if (!container) return;

    const updateFitScale = () => {
      const availableWidth = Math.max(1, container.clientWidth - CANVAS_PADDING * 2 - 2);
      const availableHeight = Math.max(1, container.clientHeight - CANVAS_PADDING * 2 - 2);
      const fitted = clamp(
        Math.min(availableWidth / slab.width, availableHeight / slab.height),
        MIN_SCALE,
        MAX_SCALE
      );
      setFitScale(fitted);
    };

    updateFitScale();
    const observer = new ResizeObserver(updateFitScale);
    observer.observe(container);
    return () => observer.disconnect();
  }, [isScaleLocked, slab.width, slab.height]);

  useEffect(() => {
    if (isScaleLocked) {
      setOffset({ x: 0, y: 0 });
    }
  }, [isScaleLocked]);

  // Handle zoom
  const handleZoom = useCallback((delta: number) => {
    if (isScaleLocked) return;
    setInternalScale(prev => Math.max(MIN_SCALE, Math.min(MAX_SCALE, prev + delta)));
  }, [isScaleLocked]);

  const capturePointer = useCallback((pointerId: number) => {
    const container = containerRef.current;
    if (!container) return;
    try {
      container.setPointerCapture(pointerId);
    } catch {
      // Pointer capture may fail on some platforms; dragging still works without it.
    }
  }, []);

  const releasePointer = useCallback((pointerId: number | null) => {
    if (pointerId == null) return;
    const container = containerRef.current;
    if (!container) return;
    try {
      if (container.hasPointerCapture(pointerId)) {
        container.releasePointerCapture(pointerId);
      }
    } catch {
      // Ignore release errors.
    }
  }, []);

  // Handle wheel zoom
  const handleWheel = useCallback((e: React.WheelEvent) => {
    if (isScaleLocked) return;
    e.preventDefault();
    const delta = e.deltaY > 0 ? -0.05 : 0.05;
    handleZoom(delta);
  }, [handleZoom, isScaleLocked]);

  // Handle mouse down on a part
  const handlePartPointerDown = useCallback((e: React.PointerEvent, placement: PlacedPart) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const part = getPartById(placement.partId);
    
    if (part?.isLocked) {
      onSelectPart(placement.partId);
      return;
    }

    setIsDragging(true);
    setDragStart({ x: e.clientX, y: e.clientY });
    setDragPartStart({ x: placement.x, y: placement.y });
    setDragPreview({ x: placement.x, y: placement.y });
    setIsDropValid(true);
    setActivePointerId(e.pointerId);
    capturePointer(e.pointerId);
    setSnapGuideX(null);
    setSnapGuideY(null);
    onSelectPart(placement.partId);
  }, [getPartById, onSelectPart, capturePointer]);

  // Handle pointer move for dragging
  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    if (activePointerId !== null && e.pointerId !== activePointerId) return;
    if (isDragging && selectedPartId) {
      e.preventDefault();
      const part = getPartById(selectedPartId);
      const placement = placements.find((p) => p.partId === selectedPartId);
      if (part?.isLocked) return;
      if (!placement) return;

      const dx = (e.clientX - dragStart.x) / scale;
      const dy = (e.clientY - dragStart.y) / scale;
      
      let newX = dragPartStart.x + dx;
      let newY = dragPartStart.y + dy;

      let nextSnapGuideX: number | null = null;
      let nextSnapGuideY: number | null = null;

      if (snapToKerfEnabled && kerfWidth >= 0) {
        const otherPlacements = slabPlacements.filter((p) => p.partId !== placement.partId);
        if (otherPlacements.length > 0) {
          const snapX = getKerfSnap(
            newX,
            placement.width,
            slab.width - placement.width,
            otherPlacements,
            kerfWidth,
            'x'
          );
          const snapY = getKerfSnap(
            newY,
            placement.height,
            slab.height - placement.height,
            otherPlacements,
            kerfWidth,
            'y'
          );
          newX = snapX.value;
          newY = snapY.value;
          nextSnapGuideX = snapX.guide;
          nextSnapGuideY = snapY.guide;
        }
      }

      const outOfBounds =
        newX < 0 ||
        newY < 0 ||
        newX + placement.width > slab.width ||
        newY + placement.height > slab.height;

      const overlapping = slabPlacements
        .filter((p) => p.partId !== placement.partId)
        .some((p) =>
          rectanglesOverlap(
            { x: newX, y: newY, width: placement.width, height: placement.height },
            { x: p.x, y: p.y, width: p.width, height: p.height }
          )
        );

      const nextDropValid = !outOfBounds && !overlapping;
      setIsDropValid(nextDropValid);
      setDragPreview({ x: newX, y: newY });
      setSnapGuideX(nextSnapGuideX);
      setSnapGuideY(nextSnapGuideY);

      if (nextDropValid) {
        onUpdatePlacement(selectedPartId, { x: newX, y: newY });
      }
    } else if (isPanning) {
      e.preventDefault();
      const dx = e.clientX - dragStart.x;
      const dy = e.clientY - dragStart.y;
      setOffset(prev => ({ x: prev.x + dx, y: prev.y + dy }));
      setDragStart({ x: e.clientX, y: e.clientY });
    }
  }, [activePointerId, isDragging, isPanning, selectedPartId, dragStart, dragPartStart, scale, slab, getPartById, placements, onUpdatePlacement, snapToKerfEnabled, kerfWidth, slabPlacements]);

  // Handle pointer up/cancel
  const handlePointerUp = useCallback((e?: React.PointerEvent) => {
    if (e && activePointerId !== null && e.pointerId !== activePointerId) return;

    if (isDragging && selectedPartId && !isDropValid) {
      onUpdatePlacement(selectedPartId, { x: dragPartStart.x, y: dragPartStart.y });
    }

    releasePointer(activePointerId);
    setIsDragging(false);
    setIsPanning(false);
    setActivePointerId(null);
    setDragPreview(null);
    setIsDropValid(true);
    setSnapGuideX(null);
    setSnapGuideY(null);
  }, [activePointerId, releasePointer, isDragging, selectedPartId, isDropValid, onUpdatePlacement, dragPartStart.x, dragPartStart.y]);

  // Handle canvas pointer down for panning
  const handleCanvasPointerDown = useCallback((e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (isScaleLocked) return;
    if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains('slab-background')) {
      e.preventDefault();
      setIsPanning(true);
      setDragStart({ x: e.clientX, y: e.clientY });
      setActivePointerId(e.pointerId);
      capturePointer(e.pointerId);
      setDragPreview(null);
      setIsDropValid(true);
      setSnapGuideX(null);
      setSnapGuideY(null);
      onSelectPart(null);
    }
  }, [onSelectPart, isScaleLocked, capturePointer]);

  // Rotate selected part
  const handleRotatePart = useCallback(() => {
    if (!selectedPartId) return;
    const placement = placements.find(p => p.partId === selectedPartId);
    if (!placement) return;
    
    const newRotation = ((placement.rotation || 0) + 90) % 360;
    const currentIsVertical = placement.rotation === 90 || placement.rotation === 270;
    const nextIsVertical = newRotation === 90 || newRotation === 270;
    const shouldSwapDimensions = currentIsVertical !== nextIsVertical;
    const nextWidth = shouldSwapDimensions ? placement.height : placement.width;
    const nextHeight = shouldSwapDimensions ? placement.width : placement.height;
    const nextX = Math.max(0, Math.min(placement.x, slab.width - nextWidth));
    const nextY = Math.max(0, Math.min(placement.y, slab.height - nextHeight));

    onUpdatePlacement(selectedPartId, {
      rotation: newRotation,
      width: nextWidth,
      height: nextHeight,
      x: nextX,
      y: nextY,
    });
  }, [selectedPartId, placements, slab, onUpdatePlacement]);

  // Toggle lock on selected part
  const handleToggleLock = useCallback(() => {
    if (!selectedPartId) return;
    const part = getPartById(selectedPartId);
    if (!part) return;
    onLockPart(selectedPartId, !part.isLocked);
  }, [selectedPartId, getPartById, onLockPart]);

  // Render a placed part (placement width/height are footprint dimensions)
  const renderPart = (placement: PlacedPart, index: number) => {
    const part = getPartById(placement.partId);
    if (!part) return null;

    const isSelected = selectedPartId === placement.partId;
    const isDraggingThis = isDragging && selectedPartId === placement.partId;
    const partColor = getPartColorByDimensions(placement.width, placement.height);
    const dragFeedbackColor = isDropValid ? 'hsl(142 71% 45%)' : 'hsl(0 72% 51%)';
    const rotation = placement.rotation || 0;
    const isBoldLabels = labelStyle === 'bold';
    const visualX = isDraggingThis && dragPreview ? dragPreview.x : placement.x;
    const visualY = isDraggingThis && dragPreview ? dragPreview.y : placement.y;

    const leftPx = CANVAS_PADDING + visualX * scale;
    const topPx = CANVAS_PADDING + visualY * scale;
    const widthPx = placement.width * scale;
    const heightPx = placement.height * scale;

    return (
      <motion.div
        key={placement.partId}
        className={cn(
          'absolute cursor-pointer transition-shadow flex items-center justify-center',
          isSelected && 'ring-2 ring-primary ring-offset-1',
          part.isLocked ? 'cursor-not-allowed' : 'cursor-move'
        )}
        initial={false}
        animate={
          isDraggingThis
            ? undefined
            : {
                left: leftPx,
                top: topPx,
                width: widthPx,
                height: heightPx,
              }
        }
        style={
          isDraggingThis
            ? {
                left: leftPx,
                top: topPx,
                width: widthPx,
                height: heightPx,
                backgroundColor: dragFeedbackColor,
                opacity: 0.95,
                transform: 'scale(1.02)',
                boxShadow: '0 4px 12px rgba(0,0,0,0.2)',
              }
            : {
                backgroundColor: partColor,
                opacity: 0.85,
              }
        }
        transition={{ type: 'spring', stiffness: 300, damping: 30 }}
        onPointerDown={(e) => handlePartPointerDown(e, placement)}
      >
        <div className={cn(
          "text-center p-1 truncate max-w-full",
          isBoldLabels
            ? "text-xs font-bold text-white drop-shadow-md"
            : "text-[11px] font-medium text-white/95"
        )}>
          {part.name}
          <div className={cn(
            isBoldLabels ? "text-[10px] opacity-80" : "text-[9px] opacity-70"
          )}>
            {Math.round(placement.width)} x {Math.round(placement.height)}
          </div>
        </div>
        {part.isLocked && (
          <Lock className="absolute top-1 right-1 w-3 h-3 text-white drop-shadow-md" />
        )}
        {rotation !== 0 && (
          <div className="absolute bottom-1 right-1 text-[10px] font-semibold text-white/90">
            {rotation}deg
          </div>
        )}
      </motion.div>
    );
  };

  // Calculate waste area
  const totalPartArea = slabPlacements.reduce((sum, p) => sum + p.width * p.height, 0);
  const slabArea = slab.width * slab.height;
  const wastePercentage = ((slabArea - totalPartArea) / slabArea * 100).toFixed(1);

  return (
    <div className="flex flex-col gap-4">
      {/* Toolbar */}
      <div className="flex items-center gap-2 px-2">
        <Button variant="outline" size="sm" onClick={() => handleZoom(0.1)} disabled={isScaleLocked}>
          <ZoomIn className="w-4 h-4" />
        </Button>
        <Button variant="outline" size="sm" onClick={() => handleZoom(-0.1)} disabled={isScaleLocked}>
          <ZoomOut className="w-4 h-4" />
        </Button>
        <span className="text-sm text-muted-foreground px-2">
          {Math.round(scale * 100)}%
        </span>
        {isScaleLocked && (
          <span className="text-xs text-muted-foreground">Auto-fit</span>
        )}
        <div className="flex-1" />
        {selectedPartId && (
          <>
            <Button variant="outline" size="sm" onClick={handleRotatePart}>
              <RotateCw className="w-4 h-4 mr-1" />
              Rotate
            </Button>
            <Button variant="outline" size="sm" onClick={handleToggleLock}>
              {getPartById(selectedPartId)?.isLocked ? (
                <>
                  <Unlock className="w-4 h-4 mr-1" />
                  Unlock
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4 mr-1" />
                  Lock
                </>
              )}
            </Button>
          </>
        )}
      </div>

      {/* Stats bar */}
      <div className="flex items-center gap-4 px-2 text-sm">
        <span className="text-muted-foreground">
          Slab: <span className="text-foreground font-medium">{slab.width} × {slab.height} mm</span>
        </span>
        <span className="text-muted-foreground">
          Parts: <span className="text-foreground font-medium">{slabPlacements.length}</span>
        </span>
        <span className="text-muted-foreground">
          Waste: <span className={cn(
            "font-medium",
            parseFloat(wastePercentage) > 30 ? "text-destructive" : "text-green-500"
          )}>{wastePercentage}%</span>
        </span>
      </div>

      {/* Canvas */}
      <div
        ref={containerRef}
        className={cn(
          'relative border border-border rounded-lg bg-muted/30',
          isScaleLocked ? 'overflow-hidden' : 'overflow-auto'
        )}
        style={{ maxHeight: '600px', height: isScaleLocked ? '600px' : undefined, touchAction: 'none' }}
        onWheel={isScaleLocked ? undefined : handleWheel}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <div
          className="relative"
          style={{
            width: canvasWidth + offset.x,
            height: canvasHeight + offset.y,
            minWidth: '100%',
            minHeight: '400px',
          }}
        >
          {/* Slab background */}
          <div
            className="slab-background absolute"
            style={{
              left: CANVAS_PADDING + offset.x,
              top: CANVAS_PADDING + offset.y,
              width: slab.width * scale,
              height: slab.height * scale,
              backgroundColor: slab.primaryColor || 'hsl(var(--muted))',
              border: '2px solid hsl(var(--border))',
              boxShadow: 'inset 0 0 20px rgba(0,0,0,0.1)',
            }}
          >
            {/* Grid lines */}
            <svg
              className="absolute inset-0 w-full h-full pointer-events-none opacity-20"
              xmlns="http://www.w3.org/2000/svg"
            >
              <defs>
                <pattern
                  id={`grid-${slab.id}`}
                  width={100 * scale}
                  height={100 * scale}
                  patternUnits="userSpaceOnUse"
                >
                  <path
                    d={`M ${100 * scale} 0 L 0 0 0 ${100 * scale}`}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1"
                  />
                </pattern>
              </defs>
              <rect width="100%" height="100%" fill={`url(#grid-${slab.id})`} />
            </svg>
            {L_SHAPE_BOUNDARY_DRAWN && slab.shapeData && (
              <svg
                className="absolute inset-0 w-full h-full pointer-events-none"
                xmlns="http://www.w3.org/2000/svg"
                viewBox={`0 0 ${slab.width} ${slab.height}`}
                preserveAspectRatio="none"
              >
                <path
                  d={getLShapePath(slab.shapeData)}
                  fill="none"
                  stroke="hsl(var(--primary))"
                  strokeWidth={Math.max(2, 4 / scale)}
                  strokeLinejoin="miter"
                />
              </svg>
            )}
          </div>

          {isDragging && (snapGuideX !== null || snapGuideY !== null) && (
            <svg
              className="absolute pointer-events-none"
              style={{
                left: CANVAS_PADDING + offset.x,
                top: CANVAS_PADDING + offset.y,
                width: slab.width * scale,
                height: slab.height * scale,
              }}
              xmlns="http://www.w3.org/2000/svg"
            >
              {snapGuideX !== null && (
                <line
                  x1={snapGuideX * scale}
                  x2={snapGuideX * scale}
                  y1={0}
                  y2={slab.height * scale}
                  stroke="hsl(24 95% 53%)"
                  strokeWidth={2}
                  strokeDasharray="6 6"
                />
              )}
              {snapGuideY !== null && (
                <line
                  x1={0}
                  x2={slab.width * scale}
                  y1={snapGuideY * scale}
                  y2={snapGuideY * scale}
                  stroke="hsl(24 95% 53%)"
                  strokeWidth={2}
                  strokeDasharray="6 6"
                />
              )}
            </svg>
          )}

          {/* Kerf indicator (visual only) */}
          {kerfWidth > 0 && (
            <div
              className="absolute text-xs text-muted-foreground bg-background/80 px-1 rounded"
              style={{
                left: CANVAS_PADDING + offset.x,
                top: CANVAS_PADDING + offset.y + slab.height * scale + 4,
              }}
            >
              Kerf: {kerfWidth}mm
            </div>
          )}

          {/* Render placed parts */}
          <div
            style={{
              transform: `translate(${offset.x}px, ${offset.y}px)`,
            }}
          >
            {slabPlacements.map((placement, index) => renderPart(placement, index))}
          </div>
        </div>
      </div>
    </div>
  );
}
