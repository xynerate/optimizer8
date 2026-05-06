import React, { useState, useMemo, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useOffCuts } from '@/hooks/useOffCuts';
import { OffCutCard } from '@/components/inventory/OffCutCard';
import { OffCutFormDialog } from '@/components/inventory/OffCutFormDialog';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Plus,
  Search,
  Scissors,
  Grid3X3,
  List,
  AlertTriangle,
  ArrowUpDown,
  Layers,
} from 'lucide-react';
import type { Tables } from "@/types/supabase";
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { useAuth } from '@/contexts/AuthContext';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';

type OffCut = Tables<'off_cuts'>;

export default function OffCuts() {
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const { offCuts, isLoading, error, createOffCut, updateOffCut, deleteOffCut } = useOffCuts();
  const [searchQuery, setSearchQuery] = useState('');
  const [stoneTypeFilter, setStoneTypeFilter] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [sortBy, setSortBy] = useState<string>('name-asc');
  const [selectedOffCutIds, setSelectedOffCutIds] = useState<Set<string>>(new Set());
  const [formOpen, setFormOpen] = useState(false);
  const [editingOffCut, setEditingOffCut] = useState<OffCut | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletingOffCut, setDeletingOffCut] = useState<OffCut | null>(null);
  const addOffCutButtonRef = useRef<HTMLButtonElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const restoreFocusAfterDeleteDialog = useCallback(() => {
    requestAnimationFrame(() => {
      if (addOffCutButtonRef.current) {
        addOffCutButtonRef.current.focus();
        return;
      }
      searchInputRef.current?.focus();
    });
  }, []);

  const canManage = isAdmin;

  const stoneTypes = useMemo(() => {
    const types = new Set(offCuts.map((o) => o.stone_type));
    return Array.from(types).sort();
  }, [offCuts]);

  const filteredOffCuts = useMemo(() => {
    const filtered = offCuts.filter((oc) => {
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const matches =
          oc.stone_name.toLowerCase().includes(q) ||
          oc.stone_type.toLowerCase().includes(q) ||
          oc.location?.toLowerCase().includes(q);
        if (!matches) return false;
      }
      if (stoneTypeFilter !== 'all' && oc.stone_type !== stoneTypeFilter) return false;
      return true;
    });
    const [field, dir] = sortBy.split('-');
    const mult = dir === 'asc' ? 1 : -1;
    filtered.sort((a, b) => {
      switch (field) {
        case 'name':
          return mult * a.stone_name.localeCompare(b.stone_name);
        case 'type':
          return mult * a.stone_type.localeCompare(b.stone_type);
        case 'size':
          return mult * (a.width_mm * a.length_mm - b.width_mm * b.length_mm);
        case 'date':
          return mult * (new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
        default:
          return 0;
      }
    });
    return filtered;
  }, [offCuts, searchQuery, stoneTypeFilter, sortBy]);

  const totalPieces = offCuts.reduce((sum, o) => sum + o.quantity, 0);

  const handleAdd = () => {
    setEditingOffCut(null);
    setFormOpen(true);
  };

  const handleEdit = (oc: OffCut) => {
    setEditingOffCut(oc);
    setFormOpen(true);
  };

  const handleDelete = (oc: OffCut) => {
    setDeletingOffCut(oc);
    setDeleteDialogOpen(true);
  };

  const handleFormSubmit = async (data: {
    stone_type: string;
    stone_name: string;
    width_mm: number;
    length_mm: number;
    thickness_mm: number;
    quantity: number;
    primary_color: string | null;
    secondary_color: string | null;
    location: string | null;
    notes: string | null;
    parent_slab_id: string | null;
  }) => {
    if (editingOffCut?.id) {
      await updateOffCut.mutateAsync({ id: editingOffCut.id, ...data });
    } else {
      await createOffCut.mutateAsync(data);
    }
    setFormOpen(false);
    setEditingOffCut(null);
  };

  const handleDeleteConfirm = async () => {
    if (deletingOffCut) {
      const offCutId = deletingOffCut.id;
      setDeleteDialogOpen(false);
      setDeletingOffCut(null);
      setSelectedOffCutIds((prev) => {
        const next = new Set(prev);
        next.delete(offCutId);
        return next;
      });
      await deleteOffCut.mutateAsync(offCutId);
    }
  };

  const handleToggleSelect = useCallback((oc: OffCut, checked: boolean) => {
    setSelectedOffCutIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(oc.id);
      else next.delete(oc.id);
      return next;
    });
  }, []);

  const handleAddSelectedToLayout = useCallback(() => {
    const ids = Array.from(selectedOffCutIds);
    if (ids.length === 0) return;
    navigate(`/optimizer?addOffCuts=${ids.join(',')}`);
    setSelectedOffCutIds(new Set());
  }, [navigate, selectedOffCutIds]);

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertTriangle className="h-4 w-4" />
        <AlertTitle>Error</AlertTitle>
        <AlertDescription>Failed to load off-cuts. Please try again.</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Off-Cuts</h1>
          <p className="text-muted-foreground">Track leftover stone pieces from cuts</p>
        </div>
        <div className="flex items-center gap-2">
          {selectedOffCutIds.size > 0 && (
            <Button
              variant="default"
              onClick={handleAddSelectedToLayout}
              className="gap-2"
            >
              <Layers className="h-4 w-4" />
              Add {selectedOffCutIds.size} to Layout
            </Button>
          )}
          {canManage && (
            <Button ref={addOffCutButtonRef} onClick={handleAdd} className="gap-2">
              <Plus className="h-4 w-4" />
              Add Off-Cut
            </Button>
          )}
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
        <div className="bg-card rounded-lg p-4 border border-border">
          <p className="text-sm text-muted-foreground">Total Pieces</p>
          <p className="text-2xl font-bold">{totalPieces}</p>
        </div>
        <div className="bg-card rounded-lg p-4 border border-border">
          <p className="text-sm text-muted-foreground">Unique Entries</p>
          <p className="text-2xl font-bold">{offCuts.length}</p>
        </div>
        <div className="bg-card rounded-lg p-4 border border-border">
          <p className="text-sm text-muted-foreground">Stone Types</p>
          <p className="text-2xl font-bold">{stoneTypes.length}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-4">
        <div className="relative flex-1 min-w-[200px] max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            ref={searchInputRef}
            placeholder="Search off-cuts..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-10"
          />
        </div>
        <Select value={stoneTypeFilter} onValueChange={setStoneTypeFilter}>
          <SelectTrigger className="w-[160px]">
            <SelectValue placeholder="Stone Type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Types</SelectItem>
            {stoneTypes.map((type) => (
              <SelectItem key={type} value={type}>
                {type}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={sortBy} onValueChange={setSortBy}>
          <SelectTrigger className="w-[180px]">
            <ArrowUpDown className="h-4 w-4 mr-2" />
            <SelectValue placeholder="Sort By" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="name-asc">Name A–Z</SelectItem>
            <SelectItem value="name-desc">Name Z–A</SelectItem>
            <SelectItem value="type-asc">Type A–Z</SelectItem>
            <SelectItem value="type-desc">Type Z–A</SelectItem>
            <SelectItem value="size-desc">Largest First</SelectItem>
            <SelectItem value="size-asc">Smallest First</SelectItem>
            <SelectItem value="date-desc">Newest First</SelectItem>
            <SelectItem value="date-asc">Oldest First</SelectItem>
          </SelectContent>
        </Select>
        <div className="flex items-center gap-1 border border-border rounded-lg p-1">
          <Button
            variant={viewMode === 'grid' ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setViewMode('grid')}
          >
            <Grid3X3 className="h-4 w-4" />
          </Button>
          <Button
            variant={viewMode === 'list' ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setViewMode('list')}
          >
            <List className="h-4 w-4" />
          </Button>
        </div>
        {(searchQuery || stoneTypeFilter !== 'all') && (
          <Badge variant="secondary">
            {filteredOffCuts.length} of {offCuts.length}
          </Badge>
        )}
      </div>

      {/* Content */}
      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-[180px]" />
          ))}
        </div>
      ) : filteredOffCuts.length === 0 ? (
        <div className="flex flex-col items-center justify-center min-h-[300px] text-center">
          <Scissors className="h-16 w-16 text-muted-foreground/50 mb-4" />
          {offCuts.length === 0 ? (
            <>
              <h2 className="text-xl font-semibold mb-2">No Off-Cuts Yet</h2>
              <p className="text-muted-foreground mb-4">
                Add your first off-cut to start tracking leftover pieces.
              </p>
              {canManage && (
                <Button onClick={handleAdd}>
                  <Plus className="h-4 w-4 mr-2" />
                  Add First Off-Cut
                </Button>
              )}
            </>
          ) : (
            <>
              <h2 className="text-xl font-semibold mb-2">No Results</h2>
              <p className="text-muted-foreground">No off-cuts match your current filters.</p>
            </>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filteredOffCuts.map((oc) => (
            <OffCutCard
              key={oc.id}
              offCut={oc}
              onEdit={canManage ? handleEdit : () => {}}
              onDelete={canManage ? handleDelete : () => {}}
              selected={selectedOffCutIds.has(oc.id)}
              onToggleSelect={handleToggleSelect}
            />
          ))}
        </div>
      ) : (
        <div className="border border-border rounded-lg overflow-hidden">
          <table className="w-full">
            <thead className="bg-muted/50">
              <tr>
                <th className="w-12 p-3">
                  <span className="sr-only">Select</span>
                </th>
                <th className="text-left p-3 text-sm font-medium">Color</th>
                <th className="text-left p-3 text-sm font-medium">Name</th>
                <th className="text-left p-3 text-sm font-medium">Type</th>
                <th className="text-left p-3 text-sm font-medium">Dimensions</th>
                <th className="text-left p-3 text-sm font-medium">Qty</th>
                <th className="text-left p-3 text-sm font-medium">Location</th>
              </tr>
            </thead>
            <tbody>
              {filteredOffCuts.map((oc) => (
                <tr
                  key={oc.id}
                  className={cn(
                    'border-t border-border hover:bg-muted/30 cursor-pointer transition-colors',
                    canManage && 'hover:bg-muted/50',
                    selectedOffCutIds.has(oc.id) && 'bg-primary/5 ring-1 ring-inset ring-primary/30'
                  )}
                  onClick={() => handleToggleSelect(oc, !selectedOffCutIds.has(oc.id))}
                >
                  <td className="p-3" onClick={(e) => e.stopPropagation()}>
                    <Checkbox
                      checked={selectedOffCutIds.has(oc.id)}
                      onCheckedChange={(checked) => handleToggleSelect(oc, checked === true)}
                      aria-label={`Select ${oc.stone_name}`}
                    />
                  </td>
                  <td className="p-3">
                    <div
                      className="w-8 h-8 rounded-md"
                      style={{
                        background: oc.primary_color
                          ? oc.secondary_color
                            ? `linear-gradient(135deg, ${oc.primary_color} 0%, ${oc.secondary_color} 100%)`
                            : oc.primary_color
                          : 'hsl(var(--muted))',
                      }}
                    />
                  </td>
                  <td className="p-3 font-medium">{oc.stone_name}</td>
                  <td className="p-3 text-muted-foreground">{oc.stone_type}</td>
                  <td className="p-3 text-sm text-muted-foreground">
                    {oc.width_mm} × {oc.length_mm} × {oc.thickness_mm}mm
                  </td>
                  <td className="p-3">
                    <Badge variant="default">{oc.quantity}</Badge>
                  </td>
                  <td className="p-3 text-sm text-muted-foreground">{oc.location || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Dialogs */}
      <OffCutFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        offCut={editingOffCut}
        onSubmit={handleFormSubmit}
        isSubmitting={createOffCut.isPending || updateOffCut.isPending}
      />
      <AlertDialog
        open={deleteDialogOpen}
        onOpenChange={(open) => {
          setDeleteDialogOpen(open);
          if (!open) {
            setDeletingOffCut(null);
          }
        }}
      >
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            restoreFocusAfterDeleteDialog();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Off-Cut</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete &quot;{deletingOffCut?.stone_name}&quot;? This action
              cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteConfirm}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteOffCut.isPending ? 'Deleting...' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
