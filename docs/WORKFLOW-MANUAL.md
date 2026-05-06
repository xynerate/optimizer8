# Workflow Alignment: CutList Plus fx Manual → Slab Optimizer Pro

This document maps the **CutList Plus fx User's Manual** workflow to Slab Optimizer Pro (StoneNest) and lists changes needed to replicate the manual's workflow. The manual describes a **project → parts → raw materials → layouts → BOM** flow.

---

## 1. Manual Workflow Summary

| Step | CutList Plus | Description |
|------|--------------|-------------|
| 1 | **Projects** | One project at a time (e.g. cabinet, kitchen). Saved as .cxp. |
| 2 | **Parts tab** | Enter milled parts: Description, Copies, Thickness, Width, Length, Material Type (Sheet Good / Dimensioned Lumber / **Primary Material** / **Secondary Material**), Material Name from Raw Materials. |
| 3 | **Primary/Secondary** | Parts can use "Primary" or "Secondary" material; actual material chosen once in **Settings → Project** (e.g. Cherry plywood = Primary, Cherry solid = Secondary). Easy what‑if on species. |
| 4 | **Other Items tab** | Non-milled: hardware, supplies. Category + Item from Raw Materials. |
| 5 | **Labor tab** | Labor types and hours. |
| 6 | **Raw Materials tab** | **Separate** from projects: Rough Lumber, Dimensioned Lumber, Sheet Goods, Edge Banding, Other Items, Labor. Sizes, Unit Cost, Inventory, Can Buy More, Vendor, Markup, Tax, Part padding, Stock trim (LR/TB), First cut direction, Has grain. |
| 7 | **Layouts tab** | Four panes: (1) **Materials-sizes tree** (by thickness), (2) **Parts grid** (for selected material/thickness, or "Selected Diagram", or **Unplaced Parts**), (3) **Main diagram**, (4) **Thumbnails** of each layout. Drag parts within diagram, to/from Unplaced, or to another diagram. **Snap-to-Kerf**, Ctrl=rotate, Shift=constrain. **Layout styles**: Prefer Rip-Cuts, Prefer Cross-Cuts, Max Side/Bottom Off-Cut, Standard, **Manual Edit**. **Pin** diagram (freeze one); **Lock** project (freeze all). |
| 8 | **Optimization settings** | Per project: Primary objective (minimize cost / minimize waste), Packing strategy (pack tightly / align parts), Use off-cuts first, **Use inventory before new purchases**. Can set different strategies for Primary vs Secondary vs Other materials. |
| 9 | **BOM tab** | Sheet Goods list, Dimensioned Lumber list, Cost Summary, **Skipped parts** (unplaced). |
| 10 | **Lock / Pin** | Lock project = no reoptimization, layouts and BOM frozen. Pin diagram = that diagram fixed, others can reoptimize. |
| 11 | **Adjust Inventory** | Tools → Adjust Inventory: decrease (use project from stock) or increase (undo / after purchase). Project is locked when adjusting. |
| 12 | **Sub-assemblies** | Optional: Case, Face frame, Doors. Assign parts to sub-assembly; show on diagrams and reports. |

---

## 2. Current Slab Optimizer Pro Mapping

| Manual concept | Our app | Status |
|-----------------|---------|--------|
| Projects | Projects (Supabase), projectId in URL/settings | ✅ Exists |
| Parts list | Parts (project_parts); Nesting page loads by project | ✅ Exists |
| Material type/name per part | Parts have dimensions, shape; slab chosen when placed | ⚠️ No "material" per part; slab selection is at layout level |
| Primary/Secondary material | Not implemented | ❌ Missing |
| Raw Materials (sizes, cost, inventory) | Material Catalog (brands/materials) + Stock Slabs | ✅ Material Catalog + Slabs |
| Layouts tab: materials tree | Nesting: slab list by type/name, not by thickness tree | ⚠️ Different structure |
| Layouts: Parts grid (selected material vs diagram vs unplaced) | PartsList + overflow/unplaced | ⚠️ No "by material/thickness" filter; unplaced exists |
| Main diagram + thumbnails | SlabCanvas + slab tabs/thumbnails in NestingWorkspace | ✅ Exists |
| Drag and drop | Move parts on canvas, overflow list | ✅ Exists |
| Snap-to-Kerf | Not implemented | ❌ Missing |
| Layout styles (rip-first, etc.) | Algorithm: bottom-left, skyline, maximal-rectangles | ⚠️ Different (algorithm vs visual style) |
| Pin diagram | Not implemented | ❌ Missing |
| Lock project | Not implemented | ❌ Missing |
| BOM / Cost Summary / Skipped | Slab usage stats, no formal BOM tab | ⚠️ Partial |
| Use inventory before new purchases | Slabs have quantity; no "prefer inventory" option | ❌ Missing |
| Adjust Inventory (decrease after cut) | No "deduct from stock" flow | ❌ Missing |
| Sub-assemblies | Not implemented | ❌ Missing |
| Other Items / Labor | Not implemented | ❌ Out of scope for stone (optional) |

---

## 3. Recommended Changes (Priority Order)

### High priority (core workflow)

1. **Lock project**  
   - Add `project.locked` (or `status = 'locked'`). When locked: do not re-run optimization when opening or when parts/slabs change; persist layouts and BOM as-is.  
   - UI: Lock/Unlock in project or Nesting toolbar.

2. **Pin diagram (slab)**  
   - Allow "pinning" one or more slab layouts so they are excluded from reoptimization. Other slabs can still reoptimize.  
   - Store pinned slab (or layout) IDs in project settings or a new table.

3. **Unplaced parts list**  
   - Already have overflow/unplaced; ensure it’s clearly labeled as "Unplaced Parts" and that dragging from diagram to this list and back matches the manual (including when project has multiple slabs).

4. **Optimization: “Use inventory before new purchases”**  
   - Add option in Nesting (or project settings): prefer slabs that have stock on hand over suggesting new purchases. May require optimizer to consider `quantity - reserved_quantity` and a flag to prefer in-stock slabs.

5. **BOM view**  
   - Add a **BOM** (or Materials) section/tab: list slabs used in current layout with qty, dimensions, cost (from Material Catalog or stock_slabs), and a **Skipped / Unplaced** list with part names and counts.

### Medium priority (match manual feel)

6. **Snap-to-Kerf**  
   - When dragging a part, show kerf lines and snap part edges to kerf alignment with other parts. Optional toggle (Layouts → Snap to Kerf).

7. **Layout style**  
   - Manual has "Prefer Rip-Cuts", "Prefer Cross-Cuts", etc. We have algorithm choice. Either expose algorithm as "layout style" or add a post-step/display option that rotates or reorders placements for rip-first/cross-first display (without changing area).

8. **Parts by material / thickness**  
   - On Nesting, group parts by slab type or thickness (if we store thickness on part or slab) and show "Parts for selected slab" vs "Parts on selected diagram" vs "Unplaced", similar to manual’s three-part grid.

### Lower priority

9. **Primary/Secondary material**  
   - Allow assigning a "primary" and "secondary" slab type (or material) at project level; parts could reference "primary" or "secondary" so changing project materials updates all such parts. Requires parts to reference material role instead of concrete slab only after placement.

10. **Adjust Inventory**  
    - After locking (or marking layout as cut), Tools → Adjust Inventory: decrease slab quantities by what was used in the layout. Requires tracking which slabs and how many units were used.

11. **Sub-assemblies**  
    - Optional part grouping (e.g. "Case", "Doors"); show on reports and optionally on layout labels.

---

## 4. Implementation Notes

- **Lock/Pin** and **BOM** give the biggest workflow alignment with the manual with relatively clear scope.
- **Snap-to-Kerf** and **Layout style** improve layout editing and match manual behavior.
- **Primary/Secondary** and **Adjust Inventory** need schema/UX decisions (e.g. part → material role, inventory deduction rules).

Use this document to prioritize features so the app workflow replicates the manual step-by-step where applicable to stone fabrication.
