import React, { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tables } from '@/integrations/supabase/types';

type OffCut = Tables<'off_cuts'>;

interface OffCutFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  offCut: OffCut | null;
  onSubmit: (data: {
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
  }) => Promise<void>;
  isSubmitting: boolean;
}

export function OffCutFormDialog({
  open,
  onOpenChange,
  offCut,
  onSubmit,
  isSubmitting,
}: OffCutFormDialogProps) {
  const [formData, setFormData] = useState({
    stone_type: '',
    stone_name: '',
    width_mm: '',
    length_mm: '',
    thickness_mm: '20',
    quantity: '1',
    primary_color: '',
    secondary_color: '',
    location: '',
    notes: '',
    parent_slab_id: '',
  });

  useEffect(() => {
    if (offCut) {
      setFormData({
        stone_type: offCut.stone_type,
        stone_name: offCut.stone_name,
        width_mm: String(offCut.width_mm),
        length_mm: String(offCut.length_mm),
        thickness_mm: String(offCut.thickness_mm),
        quantity: String(offCut.quantity),
        primary_color: offCut.primary_color || '',
        secondary_color: offCut.secondary_color || '',
        location: offCut.location || '',
        notes: offCut.notes || '',
        parent_slab_id: offCut.parent_slab_id || '',
      });
    } else {
      setFormData({
        stone_type: '',
        stone_name: '',
        width_mm: '',
        length_mm: '',
        thickness_mm: '20',
        quantity: '1',
        primary_color: '',
        secondary_color: '',
        location: '',
        notes: '',
        parent_slab_id: '',
      });
    }
  }, [offCut, open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSubmit({
      stone_type: formData.stone_type,
      stone_name: formData.stone_name,
      width_mm: Number(formData.width_mm),
      length_mm: Number(formData.length_mm),
      thickness_mm: Number(formData.thickness_mm),
      quantity: Number(formData.quantity),
      primary_color: formData.primary_color || null,
      secondary_color: formData.secondary_color || null,
      location: formData.location || null,
      notes: formData.notes || null,
      parent_slab_id: formData.parent_slab_id || null,
    });
  };

  const update = (field: string, value: string) =>
    setFormData((prev) => ({ ...prev, [field]: value }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px] max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{offCut?.id ? 'Edit Off-Cut' : 'Add Off-Cut'}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="stone_type">Stone Type *</Label>
              <Input
                id="stone_type"
                value={formData.stone_type}
                onChange={(e) => update('stone_type', e.target.value)}
                placeholder="e.g. Granite"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="stone_name">Stone Name *</Label>
              <Input
                id="stone_name"
                value={formData.stone_name}
                onChange={(e) => update('stone_name', e.target.value)}
                placeholder="e.g. Absolute Black"
                required
              />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label htmlFor="width_mm">Width (mm) *</Label>
              <Input
                id="width_mm"
                type="number"
                value={formData.width_mm}
                onChange={(e) => update('width_mm', e.target.value)}
                required
                min={1}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="length_mm">Length (mm) *</Label>
              <Input
                id="length_mm"
                type="number"
                value={formData.length_mm}
                onChange={(e) => update('length_mm', e.target.value)}
                required
                min={1}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="thickness_mm">Thickness (mm)</Label>
              <Input
                id="thickness_mm"
                type="number"
                value={formData.thickness_mm}
                onChange={(e) => update('thickness_mm', e.target.value)}
                min={1}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="quantity">Quantity</Label>
              <Input
                id="quantity"
                type="number"
                value={formData.quantity}
                onChange={(e) => update('quantity', e.target.value)}
                min={0}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="location">Location</Label>
              <Input
                id="location"
                value={formData.location}
                onChange={(e) => update('location', e.target.value)}
                placeholder="e.g. Rack B3"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="primary_color">Primary Color</Label>
              <div className="flex gap-2">
                <Input
                  id="primary_color"
                  type="color"
                  value={formData.primary_color || '#888888'}
                  onChange={(e) => update('primary_color', e.target.value)}
                  className="w-12 h-10 p-1 cursor-pointer"
                />
                <Input
                  value={formData.primary_color}
                  onChange={(e) => update('primary_color', e.target.value)}
                  placeholder="#hex"
                  className="flex-1"
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="secondary_color">Secondary Color</Label>
              <div className="flex gap-2">
                <Input
                  id="secondary_color"
                  type="color"
                  value={formData.secondary_color || '#888888'}
                  onChange={(e) => update('secondary_color', e.target.value)}
                  className="w-12 h-10 p-1 cursor-pointer"
                />
                <Input
                  value={formData.secondary_color}
                  onChange={(e) => update('secondary_color', e.target.value)}
                  placeholder="#hex"
                  className="flex-1"
                />
              </div>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="notes">Notes</Label>
            <Textarea
              id="notes"
              value={formData.notes}
              onChange={(e) => update('notes', e.target.value)}
              placeholder="Additional notes about this off-cut..."
              rows={3}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving...' : offCut?.id ? 'Update' : 'Add Off-Cut'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
