import React, { useState } from 'react';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { Tables } from '@/types/supabase';
import { Loader2 } from 'lucide-react';

type StockSlab = Tables<'stock_slabs'>;

interface DeleteSlabDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  slab: StockSlab | null;
  onConfirm: (supervisorPassword?: string) => Promise<void>;
  isDeleting: boolean;
  /** When true, show supervisor password field so delete can be done via Edge Function if normal delete fails. */
  showSupervisorPassword?: boolean;
  onRestoreFocus?: () => void;
}

export function DeleteSlabDialog({
  open,
  onOpenChange,
  slab,
  onConfirm,
  isDeleting,
  showSupervisorPassword = false,
  onRestoreFocus,
}: DeleteSlabDialogProps) {
  const [supervisorPassword, setSupervisorPassword] = useState('');

  const handleConfirm = () => {
    const pwd = showSupervisorPassword ? supervisorPassword.trim() || undefined : undefined;
    onConfirm(pwd).then(() => {
      setSupervisorPassword('');
    }).catch(() => {});
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent
        onCloseAutoFocus={(event) => {
          if (!onRestoreFocus) return;
          event.preventDefault();
          onRestoreFocus();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Delete Slab</AlertDialogTitle>
          <AlertDialogDescription>
            Are you sure you want to delete <strong>{slab?.stone_name}</strong>?
            {(() => {
              const reserved = (slab as any)?.reserved_quantity || 0;
              if (reserved > 0) {
                return `\n\n⚠️ Warning: This slab has ${reserved} unit(s) in a layout. Return them to stock before deleting.`;
              }
              return '';
            })()}
            <br /><br />
            This action cannot be undone. The slab will be permanently removed from inventory.
            Any off-cuts linked to this slab will lose their parent reference.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {showSupervisorPassword && (
          <div className="grid gap-2 py-2">
            <Label htmlFor="delete-supervisor-password">Supervisor password (required if you don’t have delete permission)</Label>
            <Input
              id="delete-supervisor-password"
              type="password"
              placeholder="Enter supervisor password"
              value={supervisorPassword}
              onChange={(e) => setSupervisorPassword(e.target.value)}
              disabled={isDeleting}
            />
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={handleConfirm}
            disabled={isDeleting}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {isDeleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
