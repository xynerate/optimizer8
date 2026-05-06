# Bug Fixes

This document records bug fixes applied to the Slab Optimizer Pro application.

---

## Radix UI Dialog – Pointer Events & Focus Issues

**Root cause:** Radix UI Dialog has a known bug where `pointer-events: none` can persist on `document.body` after the dialog closes. This blocks all page interactions until the user refreshes.

**Affected areas:** Slab edit form, Part edit form, and any dialog that opens from a dropdown (e.g. Edit slab from card menu).

### Fix 1: Slab Edit – Cannot select Edit on any slab after confirming

**Symptom:** After editing a slab and clicking Update, the Edit option on slab cards stops responding. Clicks do not register.

**Solution:**
- Added `onCloseAutoFocus={(e) => e.preventDefault()}` to `SlabFormDialog` to avoid Radix’s default focus restoration.
- Added `key={formOpen ? (editingSlab?.id ?? "new") : "closed"}` so the form remounts cleanly when reopened.
- Added `useEffect` in `SlabFormDialog` to clear `document.body.style.pointerEvents` when the dialog closes (250ms delay).
- Updated `onOpenChange` in `Slabs.tsx` to reset `editingSlab` and run pointer-events cleanup when the dialog closes.

**Files:** `src/components/inventory/SlabFormDialog.tsx`, `src/pages/Slabs.tsx`

### Fix 2: Form fields uneditable after dialog close (stone type, etc.)

**Symptom:** After editing a slab and confirming, some form fields (e.g. stone type) cannot be edited again without a page refresh.

**Solution:**
- Same `onCloseAutoFocus` and pointer-events cleanup as above.
- Applied the same pattern to `PartFormDialog` for consistency.
- Added `key` and `onOpenChange` reset for `editingPart` in the Nesting page.

**Files:** `src/components/inventory/SlabFormDialog.tsx`, `src/components/nesting/PartFormDialog.tsx`, `src/pages/Nesting.tsx`

### Fix 3: Stock slabs screen inactive for mouse after closing/updating slab panel

**Symptom:** When the Edit Slab dialog is open and the user either closes it (X or click outside) or updates the slab, the stock slabs screen becomes unclickable.

**Solution:**
- Added `cleanupDialogPointerEvents()` in `Slabs.tsx` that clears `document.body.style.pointerEvents` immediately and again after 400ms.
- Called in `handleFormSubmit` after a successful update/create.
- Called in `onOpenChange` when the dialog closes.

**Files:** `src/pages/Slabs.tsx`

---

## Stone Type Dropdown – Full list not shown when editing

**Symptom:** When editing a slab, if the stone type is already populated, clicking the dropdown arrow did not show the full list of options.

**Root cause:** The stone type field used an HTML `<input>` with `<datalist>`. Datalists work as suggestion lists while typing; they do not behave like a proper dropdown that always shows the full list when clicked.

**Solution:** Replaced the input + datalist with a Radix `Select` component. The Select:
- Shows a chevron and opens the full list on click.
- Works the same when editing (with a pre-filled value) and when creating.
- Ensures the current slab’s stone type is included in the options when editing (for custom types).

**Files:** `src/components/inventory/SlabFormDialog.tsx`

---

## Stone Type Options – Include inventory types

**Enhancement:** The stone type dropdown now includes both common types and any stone types already in the user’s inventory.

**Implementation:**
- Added `existingStoneTypes` prop to `SlabFormDialog`.
- Passed `stoneTypes` from `Slabs.tsx` (derived from inventory slabs).
- Combined `COMMON_STONE_TYPES` with `existingStoneTypes` for the options list.

**Files:** `src/components/inventory/SlabFormDialog.tsx`, `src/pages/Slabs.tsx`

---

## References

- [Radix Dialog – pointer-events remains on body after closing](https://github.com/radix-ui/primitives/issues/3645)
- [Radix Dialog – pointer-events none not cleaned up](https://lightrun.com/answers/radix-ui-primitives-dialog-body-pointer-events-none-remains-after-closing)
