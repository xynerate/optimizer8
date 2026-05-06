import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { type NestingAlgorithm, type NestingResult, NestingPart, NestingSlab, PlacedPart } from '@/lib/nesting-types';
import { SlabCanvas } from './SlabCanvas';
import { PartsList } from './PartsList';
import { SlabsList } from './SlabsList';
import { useNestingOptimization } from '@/hooks/useNestingOptimization';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Play, RotateCcw, Settings2, Layers, PackagePlus, ChevronDown, ChevronRight, Inbox, Lock, FileText } from 'lucide-react';
import { Slider } from '@/components/ui/slider';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

interface NestingWorkspaceProps {
  parts: NestingPart[];
  slabs: NestingSlab[];
  kerfWidth: number;
  /** When true the project is locked -- optimization, reset, and slab changes are disabled. */
  isLocked?: boolean;
  onPartsChange: (parts: NestingPart[]) => void;
  onKerfWidthChange: (width: number) => void;
  onAddPart?: () => void;
  onImportPartsCsv?: () => void;
  onAddSlabs?: () => void;
  onSendBackToStock?: (stockSlabId: string, unitId?: string) => void;
  /** When set, Optimize button increments this and optimization runs in an effect. */
  optimizeTrigger?: number;
  onOptimizeTriggerChange?: (updater: (prev: number) => number) => void;
  /**
   * Optional hook to add slabs when unplaced parts remain.
   * If it returns true, overflow transfer is skipped because optimization will re-run.
   */
  onRequestAddSlabsForUnplaced?: (result: NestingResult) => Promise<boolean>;
}

function getPlacedDimensions(placement: PlacedPart) {
  return {
    width: placement.width,
    height: placement.height,
  };
}

function checkCollision(candidate: PlacedPart, placed: PlacedPart[], kerfWidth: number) {
  const candidateSize = getPlacedDimensions(candidate);

  return placed.some((existing) => {
    if (existing.partId === candidate.partId) return false;

    const existingSize = getPlacedDimensions(existing);

    const aLeft = candidate.x;
    const aRight = candidate.x + candidateSize.width + kerfWidth;
    const aTop = candidate.y;
    const aBottom = candidate.y + candidateSize.height + kerfWidth;

    const bLeft = existing.x;
    const bRight = existing.x + existingSize.width + kerfWidth;
    const bTop = existing.y;
    const bBottom = existing.y + existingSize.height + kerfWidth;

    return aLeft < bRight && aRight > bLeft && aTop < bBottom && aBottom > bTop;
  });
}

function findBottomLeftPosition(
  partPlacement: PlacedPart,
  slab: NestingSlab,
  occupied: PlacedPart[],
  kerfWidth: number
) {
  const size = getPlacedDimensions(partPlacement);
  const maxX = Math.max(0, slab.width - size.width);
  const maxY = Math.max(0, slab.height - size.height);
  const stepSize = 10;

  for (let y = 0; y <= maxY; y += stepSize) {
    for (let x = 0; x <= maxX; x += stepSize) {
      const candidate: PlacedPart = {
        ...partPlacement,
        x,
        y,
      };

      if (!checkCollision(candidate, occupied, kerfWidth)) {
        return { x, y };
      }
    }
  }

  return null;
}

export function NestingWorkspace({
  parts,
  slabs,
  kerfWidth,
  isLocked = false,
  onPartsChange,
  onKerfWidthChange,
  onAddPart,
  onImportPartsCsv,
  onAddSlabs,
  onSendBackToStock,
  optimizeTrigger,
  onOptimizeTriggerChange,
  onRequestAddSlabsForUnplaced,
}: NestingWorkspaceProps) {
  const lastCollisionToastAtRef = useRef(0);
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [selectedSlabId, setSelectedSlabId] = useState<string | null>(null);
  const [activeSlabIndex, setActiveSlabIndex] = useState(0);
  const [algorithm, setAlgorithm] = useState<NestingAlgorithm>('bottom-left');
  const [overflowPartIds, setOverflowPartIds] = useState<Set<string>>(new Set());
  const [overflowPanelOpen, setOverflowPanelOpen] = useState(false);
  const [selectedMainPartIds, setSelectedMainPartIds] = useState<Set<string>>(new Set());
  const [selectedOverflowPartIds, setSelectedOverflowPartIds] = useState<Set<string>>(new Set());

  const {
    isOptimizing,
    result,
    placements,
    optimize,
    clearPlacements,
    setPlacements,
  } = useNestingOptimization({ kerfWidth, algorithm });

  const activeParts = useMemo(
    () => parts.filter((part) => !overflowPartIds.has(part.id)),
    [parts, overflowPartIds]
  );
  const overflowParts = useMemo(
    () => parts.filter((part) => overflowPartIds.has(part.id)),
    [parts, overflowPartIds]
  );
  const activePartIdSet = useMemo(
    () => new Set(activeParts.map((part) => part.id)),
    [activeParts]
  );
  const visiblePlacements = useMemo(
    () => placements.filter((placement) => activePartIdSet.has(placement.partId)),
    [placements, activePartIdSet]
  );

  // Keep overflow IDs in sync if source parts are replaced/refetched.
  useEffect(() => {
    const currentPartIds = new Set(parts.map((part) => part.id));
    setOverflowPartIds((prev) => {
      let removed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (currentPartIds.has(id)) next.add(id);
        else removed = true;
      });
      return removed ? next : prev;
    });
  }, [parts]);

  // Keep transfer selections scoped to each panel.
  useEffect(() => {
    const mainIds = new Set(activeParts.map((part) => part.id));
    setSelectedMainPartIds((prev) => {
      const next = new Set(Array.from(prev).filter((id) => mainIds.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [activeParts]);

  useEffect(() => {
    const overflowIds = new Set(overflowParts.map((part) => part.id));
    setSelectedOverflowPartIds((prev) => {
      const next = new Set(Array.from(prev).filter((id) => overflowIds.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [overflowParts]);

  useEffect(() => {
    if (!selectedPartId) return;
    if (!activePartIdSet.has(selectedPartId)) {
      setSelectedPartId(null);
    }
  }, [selectedPartId, activePartIdSet]);

  // Auto-open overflow panel when parts are moved there
  useEffect(() => {
    if (overflowParts.length > 0) {
      setOverflowPanelOpen(true);
    }
  }, [overflowParts.length]);

  const movePartIdsToOverflow = useCallback((partIds: string[]) => {
    if (partIds.length === 0) return;
    const movedIds = new Set(partIds);

    setOverflowPartIds((prev) => {
      const next = new Set(prev);
      partIds.forEach((id) => next.add(id));
      return next;
    });

    setPlacements((prevPlacements) =>
      prevPlacements.filter((placement) => !movedIds.has(placement.partId))
    );

    setSelectedMainPartIds((prev) => {
      const next = new Set(prev);
      partIds.forEach((id) => next.delete(id));
      return next.size === prev.size ? prev : next;
    });

    if (selectedPartId && movedIds.has(selectedPartId)) {
      setSelectedPartId(null);
    }
  }, [selectedPartId, setPlacements]);

  const movePartIdsToMain = useCallback((partIds: string[]) => {
    if (partIds.length === 0) return;

    setOverflowPartIds((prev) => {
      const next = new Set(prev);
      partIds.forEach((id) => next.delete(id));
      return next;
    });

    setSelectedOverflowPartIds((prev) => {
      const next = new Set(prev);
      partIds.forEach((id) => next.delete(id));
      return next.size === prev.size ? prev : next;
    });
  }, []);

  const toggleMainPartSelection = useCallback((partId: string, checked: boolean) => {
    setSelectedMainPartIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(partId);
      else next.delete(partId);
      return next;
    });
  }, []);

  const toggleOverflowPartSelection = useCallback((partId: string, checked: boolean) => {
    setSelectedOverflowPartIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(partId);
      else next.delete(partId);
      return next;
    });
  }, []);

  const selectAllMainParts = useCallback(() => {
    setSelectedMainPartIds(new Set(activeParts.map((p) => p.id)));
  }, [activeParts]);

  const clearMainSelection = useCallback(() => {
    setSelectedMainPartIds(new Set());
  }, []);

  const selectAllOverflowParts = useCallback(() => {
    setSelectedOverflowPartIds(new Set(overflowParts.map((p) => p.id)));
  }, [overflowParts]);

  const clearOverflowSelection = useCallback(() => {
    setSelectedOverflowPartIds(new Set());
  }, []);

  const moveUnplacedFromResult = useCallback(async (runResult: NestingResult | null) => {
    if (!runResult?.unplacedParts?.length) return;

    const unplacedActivePartIds = runResult.unplacedParts.filter((partId) => activePartIdSet.has(partId));
    if (unplacedActivePartIds.length === 0) return;

    if (onRequestAddSlabsForUnplaced) {
      const addedSlab = await onRequestAddSlabsForUnplaced({
        ...runResult,
        unplacedParts: unplacedActivePartIds,
      });
      if (addedSlab) return;
    }

    movePartIdsToOverflow(unplacedActivePartIds);
    toast.info(`${unplacedActivePartIds.length} part(s) could not be placed and were moved to unplaced.`);
  }, [activePartIdSet, movePartIdsToOverflow, onRequestAddSlabsForUnplaced]);

  // Trigger-driven optimization flow from parent.
  useEffect(() => {
    if (optimizeTrigger == null || optimizeTrigger <= 0) return;
    let cancelled = false;
    (async () => {
      const runResult = await optimize(activeParts, slabs);
      if (cancelled) return;
      await moveUnplacedFromResult(runResult);
    })();
    return () => {
      cancelled = true;
    };
  }, [optimizeTrigger]); // eslint-disable-line react-hooks/exhaustive-deps -- only re-run when trigger changes; use latest active parts/slabs from closure

  // Run optimization: either parent trigger flow or immediate run.
  const handleOptimize = useCallback(async () => {
    if (onOptimizeTriggerChange) {
      onOptimizeTriggerChange((t) => t + 1);
      return;
    }
    const runResult = await optimize(activeParts, slabs);
    await moveUnplacedFromResult(runResult);
  }, [onOptimizeTriggerChange, optimize, activeParts, slabs, moveUnplacedFromResult]);

  const handleMoveSelectedToOverflow = useCallback(() => {
    const partIds = Array.from(selectedMainPartIds);
    if (partIds.length === 0) return;
    movePartIdsToOverflow(partIds);
    toast.info(`${partIds.length} part(s) moved to unplaced.`);
  }, [selectedMainPartIds, movePartIdsToOverflow]);

  const handleMoveSelectedToMain = useCallback(() => {
    const partIds = Array.from(selectedOverflowPartIds);
    if (partIds.length === 0) return;
    movePartIdsToMain(partIds);
    toast.success(`${partIds.length} part(s) moved to parts.`);
  }, [selectedOverflowPartIds, movePartIdsToMain]);

  // Reset optimization
  const handleReset = useCallback(() => {
    clearPlacements();
    setSelectedPartId(null);
  }, [clearPlacements]);

  const showCollisionToast = useCallback((message: string) => {
    const now = Date.now();
    if (now - lastCollisionToastAtRef.current < 1200) return;
    lastCollisionToastAtRef.current = now;
    toast.warning(message);
  }, []);

  // Handle lock/unlock part
  const handleLockPart = useCallback((partId: string, locked: boolean) => {
    const placement = visiblePlacements.find((pl) => pl.partId === partId);
    onPartsChange(
      parts.map((p) => p.id === partId ? {
        ...p,
        isLocked: locked,
        lockedPosition: locked ? {
          slabId: placement?.slabId || slabs[0]?.id || '',
          x: placement?.x || 0,
          y: placement?.y || 0,
          rotation: placement?.rotation || 0,
        } : undefined,
      } : p)
    );
  }, [parts, visiblePlacements, slabs, onPartsChange]);

  // Handle placement update
  const handleUpdatePlacement = useCallback((partId: string, updates: Partial<PlacedPart>) => {
    setPlacements((prevPlacements) => {
      const targetPlacement = prevPlacements.find((p) => p.partId === partId);
      if (!targetPlacement) return prevPlacements;

      const slab = slabs.find((s) => s.id === (updates.slabId ?? targetPlacement.slabId));
      if (!slab) {
        return prevPlacements.map((p) => (p.partId === partId ? { ...p, ...updates } : p));
      }

      const movedPlacement: PlacedPart = { ...targetPlacement, ...updates, slabId: slab.id };

      const unchanged = prevPlacements.filter(
        (p) => p.slabId !== slab.id || p.partId === partId
      );

      const slabPlacements = prevPlacements.filter(
        (p) => p.slabId === slab.id && p.partId !== partId
      );

      const lockedPartIds = new Set(activeParts.filter((p) => p.isLocked).map((p) => p.id));

      const lockedPlacements = slabPlacements.filter((p) => lockedPartIds.has(p.partId));
      const movablePlacements = slabPlacements
        .filter((p) => !lockedPartIds.has(p.partId))
        .sort((a, b) => b.width * b.height - a.width * a.height);

      // Allow overlaps with movable parts and re-pack them around the moved part.
      // Still block overlaps against locked parts so fixed anchors remain protected.
      if (checkCollision(movedPlacement, lockedPlacements, kerfWidth)) {
        showCollisionToast('Cannot place part here: it overlaps a locked part.');
        return prevPlacements;
      }

      const anchoredPlacements = [{ ...movedPlacement }, ...lockedPlacements];
      const rearrangedMovable: PlacedPart[] = [];
      for (const placement of movablePlacements) {
        const nextPosition = findBottomLeftPosition(
          placement,
          slab,
          [...anchoredPlacements],
          kerfWidth
        );

        if (!nextPosition) {
          // If any non-locked placement cannot be re-positioned without overlap,
          // reject the move instead of leaving a colliding layout state.
          showCollisionToast('Cannot place part here: not enough collision-free space.');
          return prevPlacements;
        }

        const updatedPlacement = {
          ...placement,
          ...nextPosition,
        };

        anchoredPlacements.push(updatedPlacement);
        rearrangedMovable.push(updatedPlacement);
      }

      const finalSlabPlacements = [{ ...movedPlacement }, ...lockedPlacements, ...rearrangedMovable];

      return [...unchanged.filter((p) => p.partId !== partId), ...finalSlabPlacements];
    });

    // If part is locked, also update its locked position
    const part = activeParts.find((p) => p.id === partId);
    if (part?.isLocked) {
      onPartsChange(
        parts.map((p) => p.id === partId ? {
          ...p,
          lockedPosition: {
            ...p.lockedPosition!,
            ...updates,
          },
        } : p)
      );
    }
  }, [setPlacements, slabs, activeParts, kerfWidth, onPartsChange, parts, showCollisionToast]);

  // Calculate statistics for active (non-overflow) parts only.
  const slabUsage = useMemo(() => {
    return slabs.map((slab) => {
      const usedArea = visiblePlacements
        .filter((placement) => placement.slabId === slab.id)
        .reduce((sum, placement) => sum + placement.width * placement.height, 0);
      const totalArea = slab.width * slab.height;
      const wastePercentage = totalArea > 0 ? 100 - (usedArea / totalArea) * 100 : 100;
      return {
        slabId: slab.id,
        usedArea,
        totalArea,
        wastePercentage: Math.max(0, wastePercentage),
      };
    });
  }, [slabs, visiblePlacements]);

  const placedPartsCount = visiblePlacements.length;
  const unplacedPartsCount = Math.max(0, activeParts.length - placedPartsCount);
  const totalWaste = slabUsage.reduce((sum, s) => sum + s.wastePercentage, 0);
  const avgWaste = slabUsage.length ? totalWaste / slabUsage.length : 0;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
      {/* Left sidebar - Parts and overflow panels */}
      <div className="lg:col-span-1 space-y-4">
        <PartsList
          title="Parts"
          parts={activeParts}
          placements={visiblePlacements}
          selectedPartId={selectedPartId}
          onSelectPart={setSelectedPartId}
          selectedPartIds={selectedMainPartIds}
          onTogglePartSelection={toggleMainPartSelection}
          onSelectAll={selectAllMainParts}
          onClearSelection={clearMainSelection}
          actionLabel="To Unplaced"
          onAction={handleMoveSelectedToOverflow}
          actionDisabled={selectedMainPartIds.size === 0}
          scrollAreaClassName="h-[280px]"
          onAddPart={onAddPart}
          onImportCsv={onImportPartsCsv}
        />

        <Collapsible open={overflowPanelOpen} onOpenChange={setOverflowPanelOpen}>
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className={cn(
                'w-full flex items-center justify-between rounded-lg border p-3 text-left transition-colors',
                'hover:bg-muted/50',
                overflowParts.length > 0
                  ? 'border-amber-500/40 bg-amber-500/5'
                  : 'border-border bg-muted/30'
              )}
            >
              <div className="flex items-center gap-2">
                {overflowPanelOpen ? (
                  <ChevronDown className="h-4 w-4 text-amber-600" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                )}
                <Inbox className="h-4 w-4 text-amber-600" />
                <span className="font-medium text-sm">Unplaced Parts</span>
                <Badge variant={overflowParts.length > 0 ? 'default' : 'secondary'} className={overflowParts.length > 0 ? 'bg-amber-500/20 text-amber-700 border-amber-500/40' : ''}>
                  {overflowParts.length}
                </Badge>
              </div>
              {overflowParts.length > 0 && (
                <span className="text-xs text-muted-foreground">Skipped / won&apos;t fit</span>
              )}
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="mt-2">
              <PartsList
                title="Unplaced Parts"
                parts={overflowParts}
                placements={[]}
                selectedPartId={null}
                onSelectPart={() => undefined}
                selectedPartIds={selectedOverflowPartIds}
                onTogglePartSelection={toggleOverflowPartSelection}
                onSelectAll={selectAllOverflowParts}
                onClearSelection={clearOverflowSelection}
                actionLabel="To Parts"
                onAction={handleMoveSelectedToMain}
                actionDisabled={selectedOverflowPartIds.size === 0}
                showPlacedBadge={false}
                showPlacementStatus={false}
                emptyMessage="No unplaced parts. Select parts above and use 'To Unplaced', or run Optimize to move skipped parts here."
                interactiveRows={false}
                scrollAreaClassName="h-[220px]"
                variant="overflow"
              />
            </div>
          </CollapsibleContent>
        </Collapsible>
      </div>

      {/* Main canvas area */}
      <div className="lg:col-span-3">
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2">
                <Layers className="w-5 h-5" />
                Slab Layout
              </CardTitle>
              <div className="flex items-center gap-2">
                {isLocked && (
                  <Badge variant="outline" className="border-amber-500/50 text-amber-600 gap-1">
                    <Lock className="w-3 h-3" />
                    Locked
                  </Badge>
                )}
                {onAddSlabs && (
                  <Button
                    variant="outline"
                    onClick={onAddSlabs}
                    disabled={isLocked}
                    className="gap-2"
                  >
                    <PackagePlus className="w-4 h-4" />
                    Add Slabs
                  </Button>
                )}
                <Button
                  onClick={handleOptimize}
                  disabled={isLocked || isOptimizing || activeParts.length === 0 || slabs.length === 0}
                  className="gap-2"
                >
                  <Play className="w-4 h-4" />
                  {isOptimizing ? 'Optimizing...' : 'Optimize'}
                </Button>
                <Button
                  variant="outline"
                  onClick={handleReset}
                  disabled={isLocked || visiblePlacements.length === 0}
                >
                  <RotateCcw className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {slabs.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-64 text-muted-foreground">
                <Layers className="w-12 h-12 mb-2 opacity-50" />
                <p>No slabs available</p>
                <p className="text-sm">Add slabs to your inventory first</p>
              </div>
            ) : (
              <Tabs
                value={selectedSlabId ? String(slabs.findIndex((s) => s.id === selectedSlabId)) : String(activeSlabIndex)}
                onValueChange={(v) => {
                  const index = Number(v);
                  setActiveSlabIndex(index);
                  setSelectedSlabId(slabs[index]?.id || null);
                }}
              >
                <TabsList className="mb-4 flex-wrap">
                  {slabs.map((slab, index) => {
                    const partsCount = visiblePlacements.filter((p) => p.slabId === slab.id).length;
                    const hasParts = partsCount > 0;

                    return (
                      <TabsTrigger
                        key={slab.id}
                        value={String(index)}
                        className={cn(
                          hasParts && 'border-green-500/50'
                        )}
                      >
                        {slab.name || `Slab ${index + 1}`}
                        {hasParts && (
                          <Badge variant="default" className="ml-2 bg-green-500/20 text-green-600 border-green-500/50">
                            {partsCount}
                          </Badge>
                        )}
                        {!hasParts && (
                          <Badge variant="outline" className="ml-2">
                            0
                          </Badge>
                        )}
                      </TabsTrigger>
                    );
                  })}
                </TabsList>
                {slabs.map((slab, index) => (
                  <TabsContent key={slab.id} value={String(index)}>
                    <SlabCanvas
                      slab={slab}
                      parts={activeParts}
                      placements={visiblePlacements}
                      kerfWidth={kerfWidth}
                      selectedPartId={selectedPartId}
                      onSelectPart={setSelectedPartId}
                      onUpdatePlacement={handleUpdatePlacement}
                      onLockPart={handleLockPart}
                    />
                  </TabsContent>
                ))}
              </Tabs>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Right sidebar - Slabs list, Settings & Stats */}
      <div className="lg:col-span-1 space-y-4">
        {/* Slabs in Layout */}
        <SlabsList
          slabs={slabs}
          placements={visiblePlacements}
          selectedSlabId={selectedSlabId}
          onSelectSlab={(id) => {
            setSelectedSlabId(id);
            if (id) {
              const index = slabs.findIndex((s) => s.id === id);
              if (index !== -1) {
                setActiveSlabIndex(index);
              }
            }
          }}
          onSendBackToStock={onSendBackToStock}
        />
        {/* Settings */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center gap-2">
              <Settings2 className="w-4 h-4" />
              Settings
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label className="text-xs">Optimization algorithm</Label>
              <Select value={algorithm} onValueChange={(v) => setAlgorithm(v as NestingAlgorithm)}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="bottom-left">Bottom-Left (Fast) - Best for few parts and quick runs.</SelectItem>
                  <SelectItem value="skyline">Skyline (Balanced) - Good for mixed sizes and medium part counts.</SelectItem>
                  <SelectItem value="maximal-rectangles">Maximal Rectangles (Quality) - Best density for many parts; may take longer.</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label className="text-xs">Blade Kerf Width: {kerfWidth}mm</Label>
              <Slider
                value={[kerfWidth]}
                onValueChange={([v]) => onKerfWidthChange(v)}
                min={0}
                max={10}
                step={0.5}
              />
            </div>
          </CardContent>
        </Card>

        {/* Statistics */}
        {result && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">Optimization Results</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-muted-foreground">Placed</p>
                  <p className="text-2xl font-bold text-green-500">{placedPartsCount}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Unplaced</p>
                  <p className="text-2xl font-bold text-destructive">{unplacedPartsCount}</p>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Average Waste</span>
                  <span className="font-medium">{avgWaste.toFixed(1)}%</span>
                </div>
                <Progress value={100 - avgWaste} className="h-2" />
              </div>

              <div className="space-y-2">
                <p className="text-xs text-muted-foreground font-medium">Per Slab Usage</p>
                {slabUsage.map((usage, index) => {
                  const slab = slabs.find((s) => s.id === usage.slabId);
                  return (
                    <div key={usage.slabId} className="text-xs">
                      <div className="flex items-center justify-between">
                        <span>{slab?.name || `Slab ${index + 1}`}</span>
                        <span className="text-muted-foreground">
                          {(100 - usage.wastePercentage).toFixed(1)}% used
                        </span>
                      </div>
                      <Progress value={100 - usage.wastePercentage} className="h-1 mt-1" />
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        )}

        {/* BOM Summary */}
        {result && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center gap-2">
                <FileText className="w-4 h-4" />
                Bill of Materials
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div>
                <p className="text-xs text-muted-foreground font-medium mb-1">Slabs Used</p>
                {slabs
                  .filter((slab) => visiblePlacements.some((p) => p.slabId === slab.id))
                  .map((slab) => {
                    const count = visiblePlacements.filter((p) => p.slabId === slab.id).length;
                    return (
                      <div key={slab.id} className="flex items-center justify-between text-xs py-1 border-b border-border/50 last:border-0">
                        <span className="truncate mr-2">{slab.name || slab.id}</span>
                        <span className="text-muted-foreground whitespace-nowrap">
                          {slab.width}&times;{slab.height}mm &middot; {count} part{count !== 1 ? 's' : ''}
                        </span>
                      </div>
                    );
                  })}
                {slabs.filter((slab) => !visiblePlacements.some((p) => p.slabId === slab.id)).length > 0 && (
                  <p className="text-xs text-muted-foreground mt-1">
                    + {slabs.filter((slab) => !visiblePlacements.some((p) => p.slabId === slab.id)).length} unused slab(s)
                  </p>
                )}
              </div>

              {overflowParts.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-amber-600 mb-1">
                    Skipped / Unplaced ({overflowParts.length})
                  </p>
                  {overflowParts.map((part) => (
                    <div key={part.id} className="text-xs py-0.5 text-muted-foreground">
                      {part.name} — {part.width}&times;{part.height}mm
                    </div>
                  ))}
                </div>
              )}

              {overflowParts.length === 0 && unplacedPartsCount === 0 && (
                <p className="text-xs text-green-600">All parts placed.</p>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
