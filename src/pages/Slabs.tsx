import React, { useState, useMemo, useRef, useCallback } from 'react';
import { useSlabs } from '@/hooks/useSlabs';
import { SlabCard } from '@/components/inventory/SlabCard';
import { SlabFormDialog } from '@/components/inventory/SlabFormDialog';
import { DeleteSlabDialog } from '@/components/inventory/DeleteSlabDialog';
import { ImportCsvDialog } from '@/components/inventory/ImportCsvDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { 
  Select, 
  SelectContent, 
  SelectItem, 
  SelectTrigger, 
  SelectValue 
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Plus, Search, Package, Grid3X3, List, AlertTriangle, Trash2, PackageOpen, FileUp, Download, ArrowUpDown, Wrench, RotateCcw, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import type { Tables } from '@/types/supabase';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { useAuth } from '@/contexts/AuthContext';
import { cn } from '@/lib/utils';
import { downloadInventoryCsvTemplate, downloadInventoryCsv } from '@/lib/inventoryCsv';

type StockSlab = Tables<'stock_slabs'>;

export default function Slabs() {
  const navigate = useNavigate();
  const { user, isAdmin, isManager, supervisorOverride } = useAuth();
  const { slabs, isLoading, error, createSlab, bulkCreateSlabs, updateSlab, deleteSlab, deleteSlabWithSupervisor, releaseAllReservationsForSlab, repairReservationDrift } = useSlabs();
  
  const [searchQuery, setSearchQuery] = useState('');
  const [stoneTypeFilter, setStoneTypeFilter] = useState<string>('all');
  const [stockFilter, setStockFilter] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [sortBy, setSortBy] = useState<string>('name-asc');
  const [selectedSlabs, setSelectedSlabs] = useState<Set<string>>(new Set());
  
  const [formOpen, setFormOpen] = useState(false);
  const [editingSlab, setEditingSlab] = useState<StockSlab | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletingSlab, setDeletingSlab] = useState<StockSlab | null>(null);
  const [importCsvOpen, setImportCsvOpen] = useState(false);
  const addSlabButtonRef = useRef<HTMLButtonElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const restoreFocusAfterDeleteDialog = useCallback(() => {
    requestAnimationFrame(() => {
      if (addSlabButtonRef.current) {
        addSlabButtonRef.current.focus();
        return;
      }
      searchInputRef.current?.focus();
    });
  }, []);

  // All authenticated users can add slabs, but only admins/managers can edit/delete
  const canAddSlabs = !!user;
  const canManageSlabs = isAdmin || isManager;

  // Get unique stone types for filter
  const stoneTypes = useMemo(() => {
    const types = new Set(slabs.map(s => s.stone_type));
    return Array.from(types).sort();
  }, [slabs]);

  // Calculate available quantity (total - reserved)
  const getAvailableQuantity = (slab: StockSlab) => {
    const reserved = (slab as any).reserved_quantity || 0;
    return Math.max(0, slab.quantity - reserved);
  };

  // Filter slabs
  const filteredSlabs = useMemo(() => {
    const filtered = slabs.filter(slab => {
      // Search filter
      if (searchQuery) {
        const query = searchQuery.toLowerCase();
        const matchesSearch = 
          slab.stone_name.toLowerCase().includes(query) ||
          slab.stone_type.toLowerCase().includes(query) ||
          slab.location?.toLowerCase().includes(query);
        if (!matchesSearch) return false;
      }

      // Stone type filter
      if (stoneTypeFilter !== 'all' && slab.stone_type !== stoneTypeFilter) {
        return false;
      }

      // Stock filter - use available quantity
      const available = getAvailableQuantity(slab);
      if (stockFilter === 'in-stock' && available === 0) return false;
      if (stockFilter === 'low-stock' && available > 2) return false;
      if (stockFilter === 'out-of-stock' && available > 0) return false;

      return true;
    });

    // Sort
    const [field, dir] = sortBy.split('-');
    const mult = dir === 'asc' ? 1 : -1;
    filtered.sort((a, b) => {
      switch (field) {
        case 'name':
          return mult * a.stone_name.localeCompare(b.stone_name);
        case 'type':
          return mult * a.stone_type.localeCompare(b.stone_type);
        case 'quantity':
          return mult * (a.quantity - b.quantity);
        case 'date':
          return mult * (new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
        default:
          return 0;
      }
    });

    return filtered;
  }, [slabs, searchQuery, stoneTypeFilter, stockFilter, sortBy]);

  // Stats
  const totalSlabs = slabs.reduce((sum, s) => sum + s.quantity, 0);
  const availableSlabs = slabs.reduce((sum, s) => sum + getAvailableQuantity(s), 0);
  const reservedSlabs = slabs.reduce((sum, s) => sum + ((s as any).reserved_quantity || 0), 0);
  const lowStockCount = slabs.filter(s => getAvailableQuantity(s) > 0 && getAvailableQuantity(s) <= 2).length;
  const outOfStockCount = slabs.filter(s => getAvailableQuantity(s) === 0).length;
  const hasActiveFilters = Boolean(searchQuery) || stoneTypeFilter !== 'all' || stockFilter !== 'all';

  const resetFilters = () => {
    setSearchQuery('');
    setStoneTypeFilter('all');
    setStockFilter('all');
    setSortBy('name-asc');
  };

  // Handlers
  const handleAdd = () => {
    setEditingSlab(null);
    setFormOpen(true);
  };

  const handleEdit = (slab: StockSlab) => {
    setEditingSlab(slab);
    setFormOpen(true);
  };

  const handleDuplicate = async (slab: StockSlab) => {
    try {
      // Increase the original slab's quantity by 1
      const newQuantity = slab.quantity + 1;
      await updateSlab.mutateAsync({ 
        id: slab.id, 
        quantity: newQuantity 
      });
      
      toast.success(`Slab "${slab.stone_name}" quantity increased to ${newQuantity}`);
    } catch (error) {
      console.error('Failed to update slab quantity:', error);
      toast.error('Failed to increase slab quantity. You may not have permission to update slabs.');
    }
  };

  const handleDelete = (slab: StockSlab) => {
    setDeletingSlab(slab);
    setDeleteDialogOpen(true);
  };

  const handleReturnToStock = async (slab: StockSlab) => {
    const reserved = (slab as any).reserved_quantity || 0;
    if (reserved <= 0) return;
    try {
      const result = await releaseAllReservationsForSlab.mutateAsync(slab.id);
      if (result.released > 0) {
        const suffix = result.usedFallback ? " (reconciled reservation records)." : ".";
        toast.success(`"${slab.stone_name}" returned to stock (${result.released} unit(s) released)${suffix}`);
      } else {
        toast.info(`No units in layout to return for "${slab.stone_name}".`);
      }
    } catch {
      // Toast is already handled by mutation onError.
    }
  };

  const handleFormSubmit = async (data: any) => {
    try {
      // Clean up the data: convert empty strings to null for optional fields
      const cleanedData = {
        ...data,
        primary_color: data.primary_color || null,
        secondary_color: data.secondary_color || null,
        cost_per_unit: data.cost_per_unit || null,
        charge_per_unit: data.charge_per_unit || null,
        location: data.location || null,
        notes: data.notes || null,
      };

      // Remove system fields before submission
      const { id, created_at, updated_at, reserved_quantity, ...dataToSubmit } = cleanedData as any;
      
      if (editingSlab?.id) {
        await updateSlab.mutateAsync({ id: editingSlab.id, ...dataToSubmit });
      } else {
        await createSlab.mutateAsync(dataToSubmit);
      }
      setFormOpen(false);
      setEditingSlab(null);
    } catch (error) {
      // Error is already handled by the mutation's onError
      console.error('Form submission error:', error);
    }
  };

  const handleDeleteConfirm = async (supervisorPassword?: string) => {
    if (!deletingSlab) return;
    const id = deletingSlab.id;
    try {
      await deleteSlab.mutateAsync(id);
      setDeleteDialogOpen(false);
      setDeletingSlab(null);
    } catch (baseDeleteError) {
      if (supervisorPassword) {
        try {
          await deleteSlabWithSupervisor.mutateAsync({ slabId: id, password: supervisorPassword });
          setDeleteDialogOpen(false);
          setDeletingSlab(null);
        } catch (supervisorDeleteError) {
          // Error already shown by mutation onError. Re-throw so dialog keeps password for retry.
          throw supervisorDeleteError;
        }
      } else {
        toast.error(
          "Delete failed (permissions). Enter the supervisor password in the field above and try again, or ensure the supervisor-delete-slab Edge Function is deployed with SUPERVISOR_PASSWORD set in Supabase."
        );
        // Re-throw so dialog keeps password for retry.
        throw baseDeleteError;
      }
    }
  };

  // Handle slab selection
  const handleSlabSelect = (slab: StockSlab) => {
    setSelectedSlabs(prev => {
      const newSet = new Set(prev);
      if (newSet.has(slab.id)) {
        newSet.delete(slab.id);
      } else {
        newSet.add(slab.id);
      }
      return newSet;
    });
  };

  // Open optimizer; slab reservation is handled in Slab Cart inside optimizer.
  const handleSendToCutting = async () => {
    if (selectedSlabs.size === 0) return;
    navigate('/optimizer');
    setSelectedSlabs(new Set());
    toast.success('Open the optimizer and add slabs to a project layout.');
  };

  const handleRepairReservationDrift = async () => {
    if (!isAdmin) return;
    const confirmed = window.confirm(
      "Repair reservation drift now? This will rebuild reservation summary rows from layout unit data and sync slab reserved counts."
    );
    if (!confirmed) return;

    try {
      const result = await repairReservationDrift.mutateAsync();
      toast.success(
        `Reservation drift repaired: ${result.correctedSlabs} slab(s) corrected, ${result.rebuiltReservationRows} reservation row(s) rebuilt from ${result.unitCount} unit(s).`
      );
    } catch {
      // Toast is already handled by mutation onError.
    }
  };

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertTriangle className="h-4 w-4" />
        <AlertTitle>Error</AlertTitle>
        <AlertDescription>Failed to load slabs. Please try again.</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Stock Slabs</h1>
          <p className="text-muted-foreground">
            Manage your slab inventory
          </p>
        </div>
        <div className="flex items-center gap-2">
          {selectedSlabs.size > 0 && (
            <Button onClick={handleSendToCutting} className="gap-2 bg-green-600 hover:bg-green-700">
              <Package className="h-4 w-4" />
              Open Optimizer ({selectedSlabs.size})
            </Button>
          )}
          {canAddSlabs && (
            <>
              {isAdmin && (
                <Button
                  onClick={handleRepairReservationDrift}
                  variant="outline"
                  className="gap-2"
                  disabled={repairReservationDrift.isPending}
                >
                  <Wrench className="h-4 w-4" />
                  {repairReservationDrift.isPending ? 'Repairing...' : 'Repair Drift'}
                </Button>
              )}
              <Button ref={addSlabButtonRef} onClick={handleAdd} className="gap-2">
                <Plus className="h-4 w-4" />
                Add Slab
              </Button>
              <Button onClick={downloadInventoryCsvTemplate} variant="outline" className="gap-2">
                <Download className="h-4 w-4" />
                CSV Template
              </Button>
              <Button
                onClick={() => downloadInventoryCsv(filteredSlabs)}
                variant="outline"
                className="gap-2"
                disabled={filteredSlabs.length === 0}
              >
                <Download className="h-4 w-4" />
                Export CSV
              </Button>
              <Button onClick={() => setImportCsvOpen(true)} variant="outline" className="gap-2">
                <FileUp className="h-4 w-4" />
                Import CSV
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <div className="bg-card rounded-lg p-4 border border-border">
          <p className="text-sm text-muted-foreground">Total Slabs</p>
          <p className="text-2xl font-bold">{totalSlabs}</p>
        </div>
        <div className="bg-card rounded-lg p-4 border border-border">
          <p className="text-sm text-muted-foreground">Available</p>
          <p className="text-2xl font-bold text-green-600">{availableSlabs}</p>
        </div>
        <div className="bg-card rounded-lg p-4 border border-border">
          <p className="text-sm text-muted-foreground">In Layout</p>
          <p className="text-2xl font-bold text-blue-600">{reservedSlabs}</p>
        </div>
        <div className="bg-card rounded-lg p-4 border border-border">
          <p className="text-sm text-muted-foreground">Unique Types</p>
          <p className="text-2xl font-bold">{stoneTypes.length}</p>
        </div>
        <div className="bg-card rounded-lg p-4 border border-border">
          <p className="text-sm text-muted-foreground">Low Stock</p>
          <p className="text-2xl font-bold text-amber-500">{lowStockCount}</p>
        </div>
        <div className="bg-card rounded-lg p-4 border border-border">
          <p className="text-sm text-muted-foreground">Out of Stock</p>
          <p className="text-2xl font-bold text-destructive">{outOfStockCount}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-4">
        <div className="relative flex-1 min-w-[200px] max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            ref={searchInputRef}
            placeholder="Search slabs..."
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
            {stoneTypes.map(type => (
              <SelectItem key={type} value={type}>{type}</SelectItem>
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
            <SelectItem value="quantity-asc">Qty: Low → High</SelectItem>
            <SelectItem value="quantity-desc">Qty: High → Low</SelectItem>
            <SelectItem value="date-desc">Newest First</SelectItem>
            <SelectItem value="date-asc">Oldest First</SelectItem>
          </SelectContent>
        </Select>

        <Select value={stockFilter} onValueChange={setStockFilter}>
          <SelectTrigger className="w-[160px]">
            <SelectValue placeholder="Stock Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="in-stock">In Stock</SelectItem>
            <SelectItem value="low-stock">Low Stock</SelectItem>
            <SelectItem value="out-of-stock">Out of Stock</SelectItem>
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

        {hasActiveFilters && (
          <Button variant="outline" size="sm" onClick={resetFilters} className="gap-2">
            <RotateCcw className="h-4 w-4" />
            Reset Filters
          </Button>
        )}

        {hasActiveFilters && (
          <Badge variant="secondary">
            {filteredSlabs.length} of {slabs.length}
          </Badge>
        )}
      </div>

      {hasActiveFilters && (
        <div className="flex flex-wrap items-center gap-2">
          {searchQuery && (
            <Badge variant="outline" className="gap-1 px-2 py-1">
              Search: "{searchQuery}"
              <button
                type="button"
                className="inline-flex items-center justify-center"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search filter"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          )}

          {stoneTypeFilter !== 'all' && (
            <Badge variant="outline" className="gap-1 px-2 py-1">
              Stone Type: {stoneTypeFilter}
              <button
                type="button"
                className="inline-flex items-center justify-center"
                onClick={() => setStoneTypeFilter('all')}
                aria-label="Clear stone type filter"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          )}

          {stockFilter !== 'all' && (
            <Badge variant="outline" className="gap-1 px-2 py-1">
              Stock: {stockFilter}
              <button
                type="button"
                className="inline-flex items-center justify-center"
                onClick={() => setStockFilter('all')}
                aria-label="Clear stock filter"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          )}
        </div>
      )}

      {/* Content */}
      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-[200px]" />
          ))}
        </div>
      ) : filteredSlabs.length === 0 ? (
        <div className="flex flex-col items-center justify-center min-h-[300px] text-center">
          <Package className="h-16 w-16 text-muted-foreground/50 mb-4" />
          {slabs.length === 0 ? (
            <>
              <h2 className="text-xl font-semibold mb-2">No Slabs Yet</h2>
              <p className="text-muted-foreground mb-4">
                Add your first slab to get started with inventory management.
              </p>
              {canAddSlabs && (
                <Button onClick={handleAdd}>
                  <Plus className="h-4 w-4 mr-2" />
                  Add First Slab
                </Button>
              )}
            </>
          ) : (
            <>
              <h2 className="text-xl font-semibold mb-2">No Results</h2>
              <p className="text-muted-foreground">
                No slabs match your current filters.
              </p>
            </>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filteredSlabs.map(slab => (
            <SlabCard
              key={slab.id}
              slab={slab}
              isSelected={selectedSlabs.has(slab.id)}
              onSelect={handleSlabSelect}
              onEdit={canManageSlabs ? handleEdit : () => toast.error('Only admins and managers can edit slabs.')}
              onDelete={handleDelete}
              onDuplicate={canManageSlabs ? handleDuplicate : () => toast.error('Only admins and managers can duplicate slabs.')}
              onReturnToStock={((slab as any).reserved_quantity || 0) > 0 ? handleReturnToStock : undefined}
              isReturningToStock={releaseAllReservationsForSlab.isPending}
            />
          ))}
        </div>
      ) : (
        <div className="border border-border rounded-lg overflow-hidden">
          <table className="w-full">
            <thead className="bg-muted/50">
              <tr>
                <th className="text-left p-3 text-sm font-medium">Color</th>
                <th className="text-left p-3 text-sm font-medium">Name</th>
                <th className="text-left p-3 text-sm font-medium">Type</th>
                <th className="text-left p-3 text-sm font-medium">Dimensions</th>
                <th className="text-left p-3 text-sm font-medium">Qty</th>
                <th className="text-left p-3 text-sm font-medium">Location</th>
                <th className="text-left p-3 text-sm font-medium">Cost</th>
                <th className="text-left p-3 text-sm font-medium">Charge</th>
                <th className="text-left p-3 text-sm font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredSlabs.map(slab => (
                <tr 
                  key={slab.id} 
                  className={cn(
                    "border-t border-border hover:bg-muted/30 cursor-pointer",
                    canManageSlabs && "hover:bg-muted/50"
                  )}
                  onClick={() => canManageSlabs && handleEdit(slab)}
                >
                  <td className="p-3">
                    {slab.image_url ? (
                      <img 
                        src={slab.image_url} 
                        alt={slab.stone_name}
                        className="w-8 h-8 rounded-md object-cover"
                      />
                    ) : (
                      <div 
                        className="w-8 h-8 rounded-md"
                        style={{
                          background: slab.primary_color 
                            ? slab.secondary_color
                              ? `linear-gradient(135deg, ${slab.primary_color} 0%, ${slab.secondary_color} 100%)`
                              : slab.primary_color
                            : 'hsl(var(--muted))',
                        }}
                      />
                    )}
                  </td>
                  <td className="p-3 font-medium">{slab.stone_name}</td>
                  <td className="p-3 text-muted-foreground">{slab.stone_type}</td>
                  <td className="p-3 text-sm text-muted-foreground">
                    {slab.width_mm} × {slab.length_mm} × {slab.thickness_mm}mm
                  </td>
                  <td className="p-3">
                    <div className="flex flex-col gap-1">
                      <Badge variant={getAvailableQuantity(slab) === 0 ? 'destructive' : getAvailableQuantity(slab) <= 2 ? 'secondary' : 'default'}>
                        Available {getAvailableQuantity(slab)}
                      </Badge>
                      <span className="text-xs text-muted-foreground">
                        In Layout {((slab as any).reserved_quantity || 0)} | Total {slab.quantity}
                      </span>
                    </div>
                  </td>
                  <td className="p-3 text-sm text-muted-foreground">{slab.location || '-'}</td>
                  <td className="p-3 text-sm text-muted-foreground">
                    {slab.cost_per_unit ? `$${slab.cost_per_unit}` : '-'}
                  </td>
                  <td className="p-3 text-sm text-primary font-medium">
                    {slab.charge_per_unit ? `$${slab.charge_per_unit}` : '-'}
                  </td>
                  <td className="p-3 flex items-center gap-1">
                      {((slab as any).reserved_quantity || 0) > 0 && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleReturnToStock(slab);
                          }}
                          disabled={releaseAllReservationsForSlab.isPending}
                          title="Return all units to stock"
                        >
                          <PackageOpen className="h-4 w-4" />
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 w-8 p-0 text-destructive hover:text-destructive hover:bg-destructive/10"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDelete(slab);
                        }}
                        title="Delete slab"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Dialogs */}
      <SlabFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        slab={editingSlab}
        onSubmit={handleFormSubmit}
        isSubmitting={createSlab.isPending || updateSlab.isPending}
      />

      <DeleteSlabDialog
        open={deleteDialogOpen}
        onOpenChange={(open) => {
          setDeleteDialogOpen(open);
          if (!open) {
            setDeletingSlab(null);
          }
        }}
        slab={deletingSlab}
        onConfirm={handleDeleteConfirm}
        isDeleting={deleteSlab.isPending || deleteSlabWithSupervisor.isPending}
        showSupervisorPassword
        onRestoreFocus={restoreFocusAfterDeleteDialog}
      />

      <ImportCsvDialog
        open={importCsvOpen}
        onOpenChange={setImportCsvOpen}
        onImport={async (slabs) => {
          await bulkCreateSlabs.mutateAsync(slabs);
        }}
        isImporting={bulkCreateSlabs.isPending}
      />

    </div>
  );
}
