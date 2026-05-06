import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { type NestingAlgorithm, type NestingResult, NestingPart, NestingSlab, PlacedPart } from '@/lib/nesting-types';
import { SlabCanvas, type DiagramLabelStyle } from './SlabCanvas';
import { DiagramThumbnail } from './DiagramThumbnail';
import { PartsList } from './PartsList';
import { SlabsList } from './SlabsList';
import { useNestingOptimization } from '@/hooks/useNestingOptimization';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Play, RotateCcw, Settings2, Layers, PackagePlus, ChevronDown, ChevronRight, Inbox, Lock, FileText, Scissors } from 'lucide-react';
import { Slider } from '@/components/ui/slider';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { downloadPartsCsvTemplate } from '@/lib/partsCsv';
import { useOffCuts } from '@/hooks/useOffCuts';
import { computeOffCutFromLayout } from '@/lib/offcutFromLayout';

interface NestingWorkspaceProps {
  parts: NestingPart[];
  slabs: NestingSlab[];
  kerfWidth: number;
  reportingContext?: {
    projectId?: string | null;
    clientId?: string | null;
    projectName?: string | null;
    clientName?: string | null;
    triggerType?: string;
  };
  /** When true the project is locked -- optimization, reset, and slab changes are disabled. */
  isLocked?: boolean;
  onPartsChange: (parts: NestingPart[]) => void;
  onKerfWidthChange: (width: number) => void;
  onAddPart?: () => void;
  onImportPartsCsv?: () => void;
  onImportFromPlan?: () => void;
  onAddSlabs?: () => void;
  onAddOffCut?: () => void;
  onSelectedSlabChange?: (slabId: string | null) => void;
  onSendBackToStock?: (stockSlabId: string, unitId?: string) => void;
  onRemoveOffCutFromLayout?: (slabId: string) => void;
  onEditPart?: (partId: string) => void;
  /** When set, Optimize button increments this and optimization runs in an effect. */
  optimizeTrigger?: number;
  onOptimizeTriggerChange?: (updater: (prev: number) => number) => void;
  /**
   * Optional hook to add slabs when unplaced parts remain.
   * If it returns true, overflow transfer is skipped because optimization will re-run.
   */
  onRequestAddSlabsForUnplaced?: (result: NestingResult) => Promise<boolean>;
  getSuggestedOffCutsForPartIds?: (partIds: string[]) => SuggestedOffCutOption[];
  onUseSuggestedOffCut?: (offCutId: string) => Promise<void> | void;
}

export interface SuggestedOffCutOption {
  offCutId: string;
  stoneName: string;
  stoneType: string;
  width: number;
  height: number;
  thicknessMm?: number;
  primaryColor?: string;
  secondaryColor?: string;
  availableQuantity: number;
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

function buildLayoutSignature(placements: PlacedPart[]) {
  if (placements.length === 0) return 'empty';
  return placements
    .map((p) => `${p.x.toFixed(1)}:${p.y.toFixed(1)}:${p.width.toFixed(1)}:${p.height.toFixed(1)}:${p.rotation}`)
    .sort()
    .join('|');
}

export function NestingWorkspace({
  parts,
  slabs,
  kerfWidth,
  reportingContext,
  isLocked = false,
  onPartsChange,
  onKerfWidthChange,
  onAddPart,
  onImportPartsCsv,
  onImportFromPlan,
  onAddSlabs,
  onAddOffCut,
  onSelectedSlabChange,
  onSendBackToStock,
  onRemoveOffCutFromLayout,
  onEditPart,
  optimizeTrigger,
  onOptimizeTriggerChange,
  onRequestAddSlabsForUnplaced,
  getSuggestedOffCutsForPartIds,
  onUseSuggestedOffCut,
}: NestingWorkspaceProps) {
  const lastCollisionToastAtRef = useRef(0);
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [selectedSlabId, setSelectedSlabId] = useState<string | null>(null);
  const [activeSlabIndex, setActiveSlabIndex] = useState(0);
  const [selectedThickness, setSelectedThickness] = useState<'all' | number>('all');
  const [algorithm, setAlgorithm] = useState<NestingAlgorithm>('bottom-left');
  const [snapToKerfEnabled, setSnapToKerfEnabled] = useState(true);
  const [labelStyle, setLabelStyle] = useState<DiagramLabelStyle>('bold');
  const [overflowPartIds, setOverflowPartIds] = useState<Set<string>>(new Set());
  const [overflowPanelOpen, setOverflowPanelOpen] = useState(false);
  const [selectedMainPartIds, setSelectedMainPartIds] = useState<Set<string>>(new Set());
  const [selectedOverflowPartIds, setSelectedOverflowPartIds] = useState<Set<string>>(new Set());
  const [offCutSuggestionPrompt, setOffCutSuggestionPrompt] = useState<{
    partIds: string[];
    options: SuggestedOffCutOption[];
  } | null>(null);
  const [applyingSuggestedOffCutId, setApplyingSuggestedOffCutId] = useState<string | null>(null);
  const seenPartIdsRef = useRef<Set<string>>(new Set(parts.map((part) => part.id)));

  const {
    isOptimizing,
    result,
    placements,
    optimize,
    clearPlacements,
    setPlacements,
  } = useNestingOptimization({ kerfWidth, algorithm, reportingContext });
  const { createOffCut } = useOffCuts();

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
  const slabById = useMemo(() => {
    const map = new Map<string, NestingSlab>();
    slabs.forEach((slab) => {
      map.set(slab.id, slab);
    });
    return map;
  }, [slabs]);

  useEffect(() => {
    onSelectedSlabChange?.(selectedSlabId);
  }, [onSelectedSlabChange, selectedSlabId]);
  const thicknessBuckets = useMemo(() => {
    type Bucket = { slabIds: Set<string>; partIds: Set<string> };
    const byThickness = new Map<number, Bucket>();
    const ensureBucket = (thickness: number): Bucket => {
      let bucket = byThickness.get(thickness);
      if (!bucket) {
        bucket = { slabIds: new Set<string>(), partIds: new Set<string>() };
        byThickness.set(thickness, bucket);
      }
      return bucket;
    };
    // Initialize buckets with slabs.
    slabs.forEach((slab) => {
      if (slab.thicknessMm == null) return;
      const bucket = ensureBucket(slab.thicknessMm);
      bucket.slabIds.add(slab.id);
    });
    // Assign parts based on visible placements.
    const assignedPartIds = new Set<string>();
    visiblePlacements.forEach((placement) => {
      const slab = slabById.get(placement.slabId);
      if (!slab || slab.thicknessMm == null) return;
      const bucket = ensureBucket(slab.thicknessMm);
      bucket.partIds.add(placement.partId);
      assignedPartIds.add(placement.partId);
    });
    // Fallback: assign remaining active parts based on lockedPosition slab.
    activeParts.forEach((part) => {
      if (assignedPartIds.has(part.id)) return;
      const lockedSlabId = part.lockedPosition?.slabId;
      if (lockedSlabId) {
        const slab = slabById.get(lockedSlabId);
        if (slab && slab.thicknessMm != null) {
          const bucket = ensureBucket(slab.thicknessMm);
          bucket.partIds.add(part.id);
          assignedPartIds.add(part.id);
          return;
        }
      }
      if (part.thicknessMm == null) return;
      const bucket = ensureBucket(part.thicknessMm);
      bucket.partIds.add(part.id);
      assignedPartIds.add(part.id);
    });
    return { byThickness, assignedPartIds };
  }, [slabs, visiblePlacements, activeParts, slabById]);
  const unassignedParts = useMemo(() => {
    return activeParts.filter((part) => !thicknessBuckets.assignedPartIds.has(part.id));
  }, [activeParts, thicknessBuckets]);
  const thicknessOptions = useMemo(() => {
    return Array.from(thicknessBuckets.byThickness.keys()).sort((a, b) => a - b);
  }, [thicknessBuckets]);
  const activePartsForList = useMemo(() => {
    if (selectedThickness === 'all') return activeParts;
    const bucket = thicknessBuckets.byThickness.get(selectedThickness);
    if (!bucket) return [];
    const allowed = bucket.partIds;
    return activeParts.filter((part) => allowed.has(part.id));
  }, [activeParts, selectedThickness, thicknessBuckets]);
  const filteredSlabs = useMemo(() => {
    if (selectedThickness === 'all') return slabs;
    return slabs.filter((slab) => slab.thicknessMm === selectedThickness);
  }, [slabs, selectedThickness]);
  const slabPlacementsBySlabId = useMemo(() => {
    const map = new Map<string, PlacedPart[]>();
    slabs.forEach((slab) => map.set(slab.id, []));
    visiblePlacements.forEach((placement) => {
      const list = map.get(placement.slabId);
      if (list) list.push(placement);
    });
    return map;
  }, [slabs, visiblePlacements]);
  const duplicateLayoutCountBySlabId = useMemo(() => {
    const signatureCount = new Map<string, number>();
    const signatureBySlabId = new Map<string, string>();

    slabs.forEach((slab) => {
      const slabPlacements = slabPlacementsBySlabId.get(slab.id) || [];
      const signature = buildLayoutSignature(slabPlacements);
      signatureBySlabId.set(slab.id, signature);
      signatureCount.set(signature, (signatureCount.get(signature) || 0) + 1);
    });

    const counts = new Map<string, number>();
    slabs.forEach((slab) => {
      const signature = signatureBySlabId.get(slab.id);
      counts.set(slab.id, signature ? signatureCount.get(signature) || 1 : 1);
    });
    return counts;
  }, [slabs, slabPlacementsBySlabId]);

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

  // When selected thickness no longer exists (e.g. slabs removed), fall back to All
  useEffect(() => {
    if (selectedThickness === 'all') return;
    if (!thicknessOptions.includes(selectedThickness)) {
      setSelectedThickness('all');
    }
  }, [selectedThickness, thicknessOptions]);

  // If a newly created part is hidden by a thickness filter, switch to "All" so it is visible immediately.
  useEffect(() => {
    const previous = seenPartIdsRef.current;
    const current = new Set(parts.map((part) => part.id));
    const addedPartIds: string[] = [];

    current.forEach((id) => {
      if (!previous.has(id)) {
        addedPartIds.push(id);
      }
    });

    if (addedPartIds.length > 0 && selectedThickness !== 'all') {
      const visibleIds = new Set<string>([
        ...activePartsForList.map((part) => part.id),
        ...unassignedParts.map((part) => part.id),
        ...overflowParts.map((part) => part.id),
      ]);
      const hasHiddenNewPart = addedPartIds.some((id) => !visibleIds.has(id));

      if (hasHiddenNewPart) {
        setSelectedThickness('all');
        toast.info('Showing all thicknesses so newly added parts are visible.');
      }
    }

    seenPartIdsRef.current = current;
  }, [parts, selectedThickness, activePartsForList, unassignedParts, overflowParts]);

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
    const suggestedOffCuts = getSuggestedOffCutsForPartIds?.(unplacedActivePartIds) ?? [];
    if (suggestedOffCuts.length > 0) {
      setOffCutSuggestionPrompt({
        partIds: unplacedActivePartIds,
        options: suggestedOffCuts,
      });
    }
  }, [activePartIdSet, getSuggestedOffCutsForPartIds, movePartIdsToOverflow, onRequestAddSlabsForUnplaced]);

  const handleUseSuggestedOffCut = useCallback(async (offCutId: string) => {
    if (!offCutSuggestionPrompt || !onUseSuggestedOffCut) return;

    const restoredPartIds = offCutSuggestionPrompt.partIds;
    const restoredPartIdSet = new Set(restoredPartIds);
    const nextActiveParts = parts.filter((part) => !overflowPartIds.has(part.id) || restoredPartIdSet.has(part.id));

    setApplyingSuggestedOffCutId(offCutId);
    try {
      await onUseSuggestedOffCut(offCutId);
      movePartIdsToMain(restoredPartIds);
      setOffCutSuggestionPrompt(null);
      if (onOptimizeTriggerChange) {
        onOptimizeTriggerChange((t) => t + 1);
      } else {
        const runResult = await optimize(nextActiveParts, slabs);
        await moveUnplacedFromResult(runResult);
      }
    } finally {
      setApplyingSuggestedOffCutId(null);
    }
  }, [
    movePartIdsToMain,
    moveUnplacedFromResult,
    offCutSuggestionPrompt,
    onOptimizeTriggerChange,
    onUseSuggestedOffCut,
    optimize,
    overflowPartIds,
    parts,
    slabs,
  ]);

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

  // Create off-cuts from leftover regions on each slab after optimization
  const handleCreateOffCutsFromLayout = useCallback(async () => {
    let created = 0;
    for (const slab of slabs) {
      const slabPlacements = slabPlacementsBySlabId.get(slab.id) || [];
      if (slabPlacements.length === 0) continue;
      const dims = computeOffCutFromLayout(slab, slabPlacements, kerfWidth);
      if (!dims) continue;
      const thickness = slab.thicknessMm ?? 20;
      const stoneName = slab.stoneName || slab.name || 'Unknown';
      const stoneType = slab.stoneType || '';
      await createOffCut.mutateAsync({
        stone_name: `${stoneName} (off-cut)`,
        stone_type: stoneType,
        width_mm: dims.width_mm,
        length_mm: dims.length_mm,
        thickness_mm: thickness,
        quantity: 1,
        primary_color: slab.primaryColor ?? null,
        secondary_color: slab.secondaryColor ?? null,
        parent_slab_id: slab.stockSlabId ?? null,
        shape_type: dims.shape_type,
        shape_data: dims.shape_data ?? null,
      });
      created++;
    }
    if (created > 0) {
      toast.success(`${created} off-cut(s) created from layout.`);
    } else {
      toast.info('No leftover regions to create off-cuts from.');
    }
  }, [slabs, slabPlacementsBySlabId, kerfWidth, createOffCut]);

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

  const displaySlabs = filteredSlabs;
  const computedTabIndex = (() => {
    if (displaySlabs.length === 0) return 0;
    if (selectedSlabId) {
      const idx = displaySlabs.findIndex((s) => s.id === selectedSlabId);
      if (idx >= 0) return idx;
    }
    return Math.min(activeSlabIndex, Math.max(0, displaySlabs.length - 1));
  })();

  return (
    <>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
      {/* Left sidebar - Parts and overflow panels */}
      <div className="min-w-0 space-y-4 lg:col-span-1">
        {thicknessOptions.length > 0 && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">Material thickness</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={selectedThickness === 'all' ? 'default' : 'outline'}
                  onClick={() => setSelectedThickness('all')}
                  className="h-7 text-xs"
                >
                  All thicknesses
                </Button>
                {thicknessOptions.map((thickness) => {
                  const bucket = thicknessBuckets.byThickness.get(thickness);
                  const slabCount = bucket ? bucket.slabIds.size : 0;
                  const partCount = bucket ? bucket.partIds.size : 0;
                  return (
                    <Button
                      key={thickness}
                      type="button"
                      size="sm"
                      variant={selectedThickness === thickness ? 'default' : 'outline'}
                      onClick={() => setSelectedThickness(thickness)}
                      className="h-7 text-xs"
                    >
                      {thickness} mm
                      <span className="ml-1 text-[10px] text-muted-foreground">
                        · {slabCount} slab{slabCount === 1 ? '' : 's'}
                        {partCount > 0 && `, ${partCount} part${partCount === 1 ? '' : 's'}`}
                      </span>
                    </Button>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        )}

        <PartsList
          title={selectedThickness === 'all' ? 'Parts' : `Parts (${selectedThickness} mm)`}
          parts={activePartsForList}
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
          onImportFromPlan={onImportFromPlan}
          onExportTemplate={downloadPartsCsvTemplate}
          onEditPart={onEditPart}
        />

        {selectedThickness !== 'all' && unassignedParts.length > 0 && (
          <PartsList
            title="Unassigned"
            parts={unassignedParts}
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
            showPlacedBadge={false}
            scrollAreaClassName="h-[180px]"
            emptyMessage="No unassigned parts"
            interactiveRows={true}
            onEditPart={onEditPart}
          />
        )}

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
                onEditPart={onEditPart}
              />
            </div>
          </CollapsibleContent>
        </Collapsible>
      </div>

      {/* Main canvas area */}
      <div className="min-w-0 lg:col-span-3">
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2">
                <Layers className="w-5 h-5" />
                Slab Layout
              </CardTitle>
              <div className="flex flex-wrap items-center justify-end gap-2">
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
                {onAddOffCut && (
                  <Button
                    variant="outline"
                    onClick={onAddOffCut}
                    disabled={isLocked}
                    className="gap-2"
                    title="Add an off-cut from inventory to the layout"
                  >
                    <Scissors className="w-4 h-4" />
                    Add Off-Cut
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
                <Button
                  variant="outline"
                  onClick={handleCreateOffCutsFromLayout}
                  disabled={isLocked || visiblePlacements.length === 0 || createOffCut.isPending}
                  title="Create off-cut entries from leftover regions on each slab"
                >
                  <Scissors className="w-4 h-4 mr-1" />
                  Create Off-Cut{createOffCut.isPending ? '...' : ''}
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {displaySlabs.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-64 text-muted-foreground">
                <Layers className="w-12 h-12 mb-2 opacity-50" />
                <p>No slabs available</p>
                <p className="text-sm">
                  {selectedThickness === 'all'
                    ? 'Add slabs to your inventory first'
                    : 'No slabs match the selected thickness.'}
                </p>
              </div>
            ) : (
              <Tabs
                value={String(computedTabIndex)}
                onValueChange={(v) => {
                  const index = Number(v);
                  setActiveSlabIndex(index);
                  setSelectedSlabId(displaySlabs[index]?.id || null);
                }}
              >
                <TabsList className="mb-4 h-auto w-full justify-start gap-2 overflow-x-auto bg-transparent p-0">
                  {displaySlabs.map((slab, index) => {
                    const slabPlacements = slabPlacementsBySlabId.get(slab.id) || [];
                    const partsCount = slabPlacements.length;
                    const hasParts = partsCount > 0;
                    const duplicateCount = duplicateLayoutCountBySlabId.get(slab.id) || 1;

                    return (
                      <TabsTrigger
                        key={slab.id}
                        value={String(index)}
                        className={cn(
                          'relative h-auto min-w-[170px] rounded-lg border bg-background p-2 data-[state=active]:ring-2 data-[state=active]:ring-primary',
                          hasParts ? 'border-green-500/50' : 'border-border'
                        )}
                      >
                        <div className="w-full space-y-2">
                          <div className="rounded border border-border/70 bg-muted/30 p-1">
                            <DiagramThumbnail
                              slab={slab}
                              placements={slabPlacements}
                              labelStyle={labelStyle}
                              selectedPartId={selectedPartId}
                              className="h-16"
                            />
                          </div>
                          <div className="text-left leading-tight">
                            <p className="truncate text-xs font-semibold">{slab.name || `Slab ${index + 1}`}</p>
                            <p className="text-[11px] text-muted-foreground">
                              {slab.width} x {slab.height} mm
                            </p>
                          </div>
                        </div>
                        {duplicateCount > 1 && hasParts && (
                          <Badge
                            variant="secondary"
                            className="absolute right-2 top-2 border border-amber-400/60 bg-amber-100 text-amber-800"
                          >
                            x{duplicateCount}
                          </Badge>
                        )}
                        <Badge
                          variant={hasParts ? 'default' : 'outline'}
                          className={cn(
                            'absolute bottom-2 right-2',
                            hasParts && 'bg-green-500/20 text-green-600 border-green-500/50'
                          )}
                        >
                          {partsCount}
                        </Badge>
                      </TabsTrigger>
                    );
                  })}
                </TabsList>
                {displaySlabs.map((slab, index) => (
                  <TabsContent key={slab.id} value={String(index)}>
                    <SlabCanvas
                      slab={slab}
                      parts={activeParts}
                      placements={visiblePlacements}
                      kerfWidth={kerfWidth}
                      snapToKerfEnabled={snapToKerfEnabled}
                      labelStyle={labelStyle}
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
      <div className="min-w-0 space-y-4 lg:col-span-1">
        {/* Slabs in Layout */}
        <SlabsList
          slabs={slabs}
          placements={visiblePlacements}
          selectedSlabId={selectedSlabId}
          selectedPartId={selectedPartId}
          onSelectSlab={(id) => {
            setSelectedSlabId(id);
            if (id) {
              const slab = slabs.find((s) => s.id === id);
              if (slab?.thicknessMm != null) {
                setSelectedThickness(slab.thicknessMm);
                setActiveSlabIndex(0);
              }
              const idx = displaySlabs.findIndex((s) => s.id === id);
              if (idx !== -1) setActiveSlabIndex(idx);
            }
          }}
          onSendBackToStock={onSendBackToStock}
          onRemoveOffCutFromLayout={onRemoveOffCutFromLayout}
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
            <div className="flex items-center justify-between rounded-md border border-border px-3 py-2">
              <div>
                <Label htmlFor="snap-to-kerf" className="text-xs font-medium">Snap to Kerf</Label>
                <p className="text-[11px] text-muted-foreground">
                  Show kerf guide lines and auto-snap while dragging.
                </p>
              </div>
              <Switch
                id="snap-to-kerf"
                checked={snapToKerfEnabled}
                onCheckedChange={setSnapToKerfEnabled}
              />
            </div>
            <div className="space-y-2">
              <Label className="text-xs">Part Label Style</Label>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={labelStyle === 'bold' ? 'default' : 'outline'}
                  className="h-8 text-xs"
                  onClick={() => setLabelStyle('bold')}
                >
                  Bold
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={labelStyle === 'plain' ? 'default' : 'outline'}
                  className="h-8 text-xs"
                  onClick={() => setLabelStyle('plain')}
                >
                  Plain
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Matches the manual's bold/plain labeling style toggle per layout.
              </p>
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

      <Dialog
        open={offCutSuggestionPrompt != null}
        onOpenChange={(open) => {
          if (!open) setOffCutSuggestionPrompt(null);
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Use matching off-cut?</DialogTitle>
            <DialogDescription>
              Some parts were moved to unplaced. Matching off-cuts are available for the slab types already in this layout.
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[50vh] space-y-3 overflow-y-auto pr-1">
            {(offCutSuggestionPrompt?.options || []).map((option) => (
              <div key={option.offCutId} className="flex items-center gap-4 rounded-lg border p-3">
                <div
                  className="h-12 w-12 shrink-0 rounded-md border"
                  style={{
                    background: option.primaryColor
                      ? option.secondaryColor
                        ? `linear-gradient(135deg, ${option.primaryColor} 0%, ${option.secondaryColor} 100%)`
                        : option.primaryColor
                      : 'hsl(var(--muted))',
                  }}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{option.stoneName}</p>
                  <p className="text-sm text-muted-foreground">
                    {option.width} x {option.height} mm
                    {option.thicknessMm != null ? ` | ${option.thicknessMm} mm` : ''}
                  </p>
                  <p className="text-sm text-muted-foreground">{option.stoneType || 'No stone type'}</p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <Badge variant="secondary">Available x{option.availableQuantity}</Badge>
                  <Button
                    onClick={() => void handleUseSuggestedOffCut(option.offCutId)}
                    disabled={applyingSuggestedOffCutId != null}
                  >
                    {applyingSuggestedOffCutId === option.offCutId ? 'Adding...' : 'Use Off-Cut'}
                  </Button>
                </div>
              </div>
            ))}
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setOffCutSuggestionPrompt(null)}
              disabled={applyingSuggestedOffCutId != null}
            >
              Not now
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
