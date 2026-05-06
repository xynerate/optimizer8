# Slab Optimizer Plugin — Full Setup Guide (for AI Assistants)

**Purpose**: When a user installs `slab-optimizer-plugin` and wants the full optimizer UI with drag-and-drop, collision detection, and re-packing, follow this guide **exactly** to replicate the reference implementation.

---

## Critical: Do Not Use the Simple Hook API Alone

The plugin's `useNestingOptimization` returns `updatePlacement`, which updates a single part in place. **Do NOT wire `updatePlacement` directly to the canvas.** The reference app uses a **custom `handleUpdatePlacement`** that:

1. **Collision detection** — Blocks overlaps with locked parts
2. **Re-packing** — When a part is dragged, other unlocked parts are automatically repositioned around it (bottom-left)
3. **Slab switching** — Supports moving parts between slabs via `updates.slabId`
4. **Lock sync** — Updates `lockedPosition` in the parent parts state when a locked part is moved

---

## Step 1: Copy Reference Components

Copy these files from the **main app** (`slab-optimizer-pro/src/`) into your consuming app:

| Source path | Purpose |
|-------------|---------|
| `components/nesting/NestingWorkspace.tsx` | Main orchestrator: parts, slabs, overflow, optimization trigger |
| `components/nesting/SlabCanvas.tsx` | Drag-and-drop canvas, pan, zoom, rotate, lock |
| `components/nesting/PartsList.tsx` | Parts list with selection |
| `components/nesting/SlabsList.tsx` | Slabs list (can simplify if no stock integration) |
| `lib/nesting-types.ts` | Types + `getPartColorByDimensions`, `PART_COLORS` |

---

## Step 2: Required Dependencies

```bash
npm install slab-optimizer-plugin framer-motion lucide-react sonner
```

If using shadcn/ui (recommended):

```bash
npx shadcn@latest add button card tabs badge progress slider label select collapsible scroll-area checkbox
```

---

## Step 3: Wire the Hook to NestingWorkspace

**Option A — Use plugin hook (local optimizer only):**

```tsx
import { useNestingOptimization } from "slab-optimizer-plugin";

// In your page/component:
const { placements, optimize, isOptimizing, setPlacements } = useNestingOptimization({
  kerfWidth: 3,
  algorithm: "bottom-left",
  // No optimizeFn = uses local optimizer
});
```

**Option B — Use plugin hook with custom backend (e.g. Supabase Edge):**

```tsx
const { placements, optimize, isOptimizing, setPlacements } = useNestingOptimization({
  kerfWidth: 3,
  algorithm: "bottom-left",
  optimizeFn: async (request) => {
    const { data } = await supabase.functions.invoke("optimize-nesting", { body: request });
    return data;
  },
});
```

**Pass to NestingWorkspace:**

```tsx
<NestingWorkspace
  parts={parts}
  slabs={slabs}
  kerfWidth={kerfWidth}
  onPartsChange={setParts}
  onKerfWidthChange={setKerfWidth}
  onAddPart={...}
  onAddSlabs={...}
/>
```

**Important**: NestingWorkspace expects `setPlacements` from the hook. It uses `setPlacements` with custom logic in `handleUpdatePlacement`, not the simple `updatePlacement` from the hook.

---

## Step 4: NestingWorkspace Internal Wiring

Inside `NestingWorkspace`:

- `handleUpdatePlacement` calls `setPlacements(prev => ...)` with the full collision/re-pack logic
- `handleLockPart` calls `onPartsChange` to update `part.isLocked` and `part.lockedPosition`
- `SlabCanvas` receives `onUpdatePlacement={handleUpdatePlacement}` (not `updatePlacement` from the hook)
- `SlabCanvas` receives `onLockPart={handleLockPart}`

**Do not** replace `handleUpdatePlacement` with the hook's `updatePlacement`. That would break drag-and-drop re-packing and collision handling.

---

## Step 5: Helper Functions (Must Be Present)

`NestingWorkspace` depends on these helpers defined in the same file:

- `getPlacedDimensions(placement)` — returns `{ width, height }`
- `checkCollision(candidate, placed, kerfWidth)` — returns true if candidate overlaps any placed part
- `findBottomLeftPosition(partPlacement, slab, occupied, kerfWidth)` — finds first non-overlapping position in 10mm grid

These are already in the reference `NestingWorkspace.tsx`. Copy them with the component.

---

## Step 6: Import Path Adjustments

After copying, adjust imports:

- `@/lib/nesting-types` → keep if you copied `nesting-types.ts`, or use `slab-optimizer-plugin` types + add `getPartColorByDimensions` locally
- `@/components/ui/*` → your shadcn paths
- `@/lib/utils` → your `cn()` utility (e.g. from `tailwind-merge` + `clsx`)
- `@/hooks/useNestingOptimization` → **replace with** `slab-optimizer-plugin`'s `useNestingOptimization`

---

## Step 7: Optional NestingWorkspace Props

- `optimizeTrigger` / `onOptimizeTriggerChange` — for parent-controlled optimization (e.g. from a toolbar)
- `onRequestAddSlabsForUnplaced` — callback when unplaced parts remain; can add slabs and re-run
- `onSendBackToStock` — if you have stock/inventory integration

---

## Checklist for AI

When setting up the slab optimizer in a consuming app:

- [ ] Install `slab-optimizer-plugin` and required UI deps (framer-motion, shadcn, etc.)
- [ ] Copy NestingWorkspace, SlabCanvas, PartsList, SlabsList, nesting-types
- [ ] Use `useNestingOptimization` from the plugin (not a local reimplementation)
- [ ] Wire `setPlacements` into NestingWorkspace; do **not** use `updatePlacement` for canvas updates
- [ ] Ensure `handleUpdatePlacement` (with collision + re-pack logic) is passed to SlabCanvas as `onUpdatePlacement`
- [ ] Ensure `handleLockPart` updates parent parts state and is passed to SlabCanvas as `onLockPart`
- [ ] Fix import paths for the consuming app's structure

---

## Reference Location

The canonical reference implementation lives in:

```
slab-optimizer-pro/
  src/
    components/nesting/
      NestingWorkspace.tsx   # Main workspace + handleUpdatePlacement logic
      SlabCanvas.tsx        # Drag, pan, zoom, rotate, lock
      PartsList.tsx
      SlabsList.tsx
    lib/
      nesting-types.ts      # Types + getPartColorByDimensions
```

When in doubt, copy from this reference and adapt imports.
