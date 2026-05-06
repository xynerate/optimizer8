import React from 'react';
import { NestingPart, PlacedPart, getPartColorByDimensions } from '@/lib/nesting-types';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Lock,
  CheckCircle2,
  XCircle,
  Square,
  Circle,
  CornerUpLeft,
  Plus,
  FileSpreadsheet,
  FileDown,
  ImagePlus,
  Pencil,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatPartMaterialSummary } from '@/lib/part-materials';

interface PartsListProps {
  title?: string;
  parts: NestingPart[];
  placements: PlacedPart[];
  selectedPartId: string | null;
  onSelectPart: (partId: string | null) => void;
  selectedPartIds?: Set<string>;
  onTogglePartSelection?: (partId: string, checked: boolean) => void;
  onSelectAll?: () => void;
  onClearSelection?: () => void;
  actionLabel?: string;
  onAction?: () => void;
  actionDisabled?: boolean;
  showPlacedBadge?: boolean;
  showPlacementStatus?: boolean;
  emptyMessage?: string;
  interactiveRows?: boolean;
  scrollAreaClassName?: string;
  onAddPart?: () => void;
  onImportCsv?: () => void;
  onImportFromPlan?: () => void;
  onExportTemplate?: () => void;
  onEditPart?: (partId: string) => void;
  variant?: 'default' | 'overflow';
}

export function PartsList({
  title = 'Parts',
  parts,
  placements,
  selectedPartId,
  onSelectPart,
  selectedPartIds,
  onTogglePartSelection,
  onSelectAll,
  onClearSelection,
  actionLabel,
  onAction,
  actionDisabled,
  showPlacedBadge = true,
  showPlacementStatus = true,
  emptyMessage = 'No parts added yet',
  interactiveRows = true,
  scrollAreaClassName = 'h-[500px]',
  onAddPart,
  onImportCsv,
  onImportFromPlan,
  onExportTemplate,
  onEditPart,
  variant = 'default',
}: PartsListProps) {
  const getShapeIcon = (shapeType: string) => {
    switch (shapeType) {
      case 'circle':
        return Circle;
      case 'l_shape':
        return CornerUpLeft;
      default:
        return Square;
    }
  };

  const isPlaced = (partId: string) => placements.some((p) => p.partId === partId);

  const selectedCount = selectedPartIds?.size ?? 0;
  const showSelectActions = onTogglePartSelection && parts.length > 0 && (onSelectAll || onClearSelection);

  return (
    <Card className={cn(variant === 'overflow' && 'border-amber-500/40 bg-amber-500/5')}>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="shrink-0 text-sm">
            {title} ({parts.length})
          </CardTitle>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            {showSelectActions && (
              <div className="flex items-center gap-1 text-xs">
                {onSelectAll && (
                  <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={onSelectAll}>
                    All
                  </Button>
                )}
                {onClearSelection && selectedCount > 0 && (
                  <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={onClearSelection}>
                    None
                  </Button>
                )}
              </div>
            )}
            {showPlacedBadge && <Badge variant="secondary">{placements.length} placed</Badge>}
            {actionLabel && onAction && (
              <Button size="sm" variant="outline" onClick={onAction} disabled={actionDisabled} className="h-7">
                {actionLabel}
              </Button>
            )}
            {onAddPart && (
              <Button size="sm" variant="outline" onClick={onAddPart} className="h-7">
                <Plus className="mr-1 h-3 w-3" />
                Add
              </Button>
            )}
            {onImportCsv && (
              <Button size="sm" variant="outline" onClick={onImportCsv} className="h-7">
                <FileSpreadsheet className="mr-1 h-3 w-3" />
                Import CSV
              </Button>
            )}
            {onImportFromPlan && (
              <Button size="sm" variant="outline" onClick={onImportFromPlan} className="h-7">
                <ImagePlus className="mr-1 h-3 w-3" />
                From plan image
              </Button>
            )}
            {onExportTemplate && (
              <Button size="sm" variant="outline" onClick={onExportTemplate} className="h-7">
                <FileDown className="mr-1 h-3 w-3" />
                Export Template
              </Button>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        <ScrollArea className={scrollAreaClassName}>
          <div className="space-y-1 p-4 pt-0">
            {parts.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">{emptyMessage}</p>
            ) : (
              parts.map((part) => {
                const ShapeIcon = getShapeIcon(part.shapeType);
                const placed = isPlaced(part.id);
                const placement = placements.find((p) => p.partId === part.id);
                const selectedForTransfer = selectedPartIds?.has(part.id) ?? false;

                return (
                  <div
                    key={part.id}
                    className={cn(
                      'flex items-center gap-3 rounded-lg p-3 transition-colors',
                      interactiveRows && 'cursor-pointer hover:bg-muted/50',
                      interactiveRows && selectedPartId === part.id && 'bg-muted ring-1 ring-primary'
                    )}
                    onClick={() => {
                      if (!interactiveRows) return;
                      onSelectPart(part.id === selectedPartId ? null : part.id);
                    }}
                  >
                    <Checkbox
                      checked={selectedForTransfer}
                      onCheckedChange={(checked) => onTogglePartSelection?.(part.id, checked === true)}
                      onClick={(event) => event.stopPropagation()}
                      aria-label={`Select ${part.name}`}
                    />

                    <div
                      className="h-3 w-3 flex-shrink-0 rounded-full"
                      style={{ backgroundColor: getPartColorByDimensions(part.width, part.height) }}
                    />

                    <ShapeIcon className="h-4 w-4 flex-shrink-0 text-muted-foreground" />

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{part.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {part.width} x {part.height} mm
                        {placement && placement.rotation !== 0 && (
                          <span className="ml-1 text-primary">({placement.rotation}deg)</span>
                        )}
                      </p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {formatPartMaterialSummary(part)}
                      </p>
                    </div>

                    {(showPlacementStatus || onEditPart) && (
                      <div className="flex flex-shrink-0 items-center gap-1">
                        {onEditPart && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={(event) => {
                              event.stopPropagation();
                              onEditPart(part.id);
                            }}
                            aria-label={`Edit ${part.name}`}
                          >
                            <Pencil className="h-3 w-3" />
                          </Button>
                        )}
                        {part.isLocked && <Lock className="h-3 w-3 text-amber-500" />}
                        {showPlacementStatus &&
                          (placed ? (
                            <CheckCircle2 className="h-4 w-4 text-green-500" />
                          ) : (
                            <XCircle className="h-4 w-4 text-muted-foreground/50" />
                          ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </ScrollArea>
      </CardContent>
    </Card>
  );
}
