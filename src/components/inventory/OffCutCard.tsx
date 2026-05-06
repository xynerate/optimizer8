import React from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { MoreVertical, Edit, Trash2 } from 'lucide-react';
import type { Tables } from "@/types/supabase";
import { cn } from '@/lib/utils';

type OffCut = Tables<'off_cuts'>;

interface OffCutCardProps {
  offCut: OffCut;
  onEdit: (offCut: OffCut) => void;
  onDelete: (offCut: OffCut) => void;
  /** When provided, show checkbox for selection and call on selection change */
  selected?: boolean;
  onToggleSelect?: (offCut: OffCut, checked: boolean) => void;
}

export function OffCutCard({ offCut, onEdit, onDelete, selected, onToggleSelect }: OffCutCardProps) {
  return (
    <Card
      className={cn(
        "group transition-all relative",
        onToggleSelect && "cursor-pointer hover:ring-1 hover:ring-primary/50",
        selected && "ring-2 ring-primary"
      )}
      onClick={onToggleSelect ? () => onToggleSelect(offCut, !selected) : undefined}
    >
      <CardContent className="p-4">
        {/* Selection checkbox */}
        {onToggleSelect && (
          <div className="absolute top-2 left-2 z-10" onClick={(e) => e.stopPropagation()}>
            <Checkbox
              checked={selected}
              onCheckedChange={(checked) => onToggleSelect(offCut, checked === true)}
              onClick={(e) => e.stopPropagation()}
              aria-label={`Select ${offCut.stone_name}`}
            />
          </div>
        )}
        {/* Color swatch header */}
        <div
          className="h-20 rounded-lg mb-3 relative overflow-hidden"
          style={{
            background: offCut.primary_color
              ? offCut.secondary_color
                ? `linear-gradient(135deg, ${offCut.primary_color} 0%, ${offCut.secondary_color} 100%)`
                : offCut.primary_color
              : 'hsl(var(--muted))',
          }}
        >
          {/* Dropdown menu */}
          <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary" size="icon" className="h-7 w-7">
                  <MoreVertical className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => onEdit(offCut)}>
                  <Edit className="h-4 w-4 mr-2" />
                  Edit
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => onDelete(offCut)}
                  className="text-destructive focus:text-destructive"
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          {/* Quantity badge */}
          <Badge variant="default" className="absolute bottom-2 right-2">
            {offCut.quantity} pc{offCut.quantity !== 1 ? 's' : ''}
          </Badge>
        </div>
        {/* Info */}
        <div className="space-y-2">
          <div>
            <h3 className="font-semibold text-sm truncate">{offCut.stone_name}</h3>
            <p className="text-xs text-muted-foreground">{offCut.stone_type}</p>
          </div>
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>{offCut.width_mm} × {offCut.length_mm} mm</span>
            <span>{offCut.thickness_mm}mm thick</span>
          </div>
          {offCut.location && (
            <p className="text-xs text-muted-foreground truncate">
              📍 {offCut.location}
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
