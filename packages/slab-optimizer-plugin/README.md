# Slab Optimizer Plugin

Embeddable slab nesting optimizer for any React app. Provides **types**, a **local optimizer** (pure TypeScript), and a **React hook** with an optional custom backend (e.g. Supabase Edge, your API).

Use this package in future projects: add it as a dependency and build your own UI, or plug in your backend for optimization.

> **Full UI with drag-and-drop?** See **[INSTALL.md](./INSTALL.md)** for step-by-step instructions (for AI assistants and developers) to replicate the reference optimizer exactly—including drag-and-drop, collision detection, and re-packing. For Cursor: copy `cursor-rules-template/slab-optimizer-setup.mdc` to your app's `.cursor/rules/` so the AI follows the setup guide when working on nesting components.

## Install

From this repo (monorepo):

```bash
# In your app
npm install ../path/to/slab-optimizer-pro/packages/slab-optimizer-plugin
# or with npm link
cd slab-optimizer-pro/packages/slab-optimizer-plugin && npm run build && npm link
cd your-app && npm link slab-optimizer-plugin
```

If you publish the package:

```bash
npm install slab-optimizer-plugin
```

## Build the plugin

```bash
cd packages/slab-optimizer-plugin
npm install
npm run build
```

## Usage

### 1. Types only (any framework)

```ts
import type { NestingPart, NestingSlab, NestingResult, PlacedPart } from "slab-optimizer-plugin";
```

### 2. Local optimizer (no React)

```ts
import { optimizeLocally } from "slab-optimizer-plugin";

const result = optimizeLocally(parts, slabs, kerfWidth, "bottom-left");
// result.placements, result.unplacedParts, result.slabUsage
```

### 3. React hook (local or custom backend)

**Local only (no backend):**

```tsx
import { useNestingOptimization } from "slab-optimizer-plugin";

function MyOptimizer() {
  const { placements, optimize, isOptimizing, setPlacements } = useNestingOptimization({
    kerfWidth: 3,
    algorithm: "bottom-left",
  });

  const handleOptimize = () => {
    optimize(myParts, mySlabs);
  };

  // Build your own UI: show placements, canvas, etc.
  return (
    <div>
      <button onClick={handleOptimize} disabled={isOptimizing}>Optimize</button>
      {/* render placements in your UI */}
    </div>
  );
}
```

**With your own backend (e.g. Supabase Edge):**

```tsx
import { useNestingOptimization } from "slab-optimizer-plugin";
import { supabase } from "./supabase";

function MyOptimizer() {
  const { placements, optimize, isOptimizing } = useNestingOptimization({
    kerfWidth: 3,
    algorithm: "skyline",
    optimizeFn: async (request) => {
      const { data, error } = await supabase.functions.invoke("optimize-nesting", {
        body: request,
      });
      if (error) throw error;
      return data;
    },
  });

  // Same as above: use optimize(parts, slabs) and your UI
}
```

### 4. Full UI in this repo

The full Nesting Optimizer UI (canvas, parts list, slabs list, dialogs) lives in the main app (`src/components/nesting/`, `src/pages/Nesting.tsx`). You can:

- **Copy** those components into your app and wire them to the plugin hook, or
- **Keep** using this repo as the main app and only use the plugin in other, lighter apps (e.g. headless or minimal UI).

## API

- **`optimizeLocally(parts, slabs, kerfWidth, algorithm?)`**  
  Returns `NestingResult` (placements, unplacedParts, slabUsage). Algorithms: `"bottom-left"` | `"skyline"` | `"maximal-rectangles"`.

- **`useNestingOptimization({ kerfWidth, algorithm?, optimizeFn? })`**  
  Returns `{ placements, result, isOptimizing, optimize, updatePlacement, setPlacement, clearPlacements, setPlacements }`.  
  If `optimizeFn` is provided, it is called instead of the local optimizer.

## Types

- `NestingPart` – id, name, width, height, shapeType, allowRotation, isLocked, lockedPosition, etc.
- `NestingSlab` – id, name, width, height (optional: stoneType, stoneName, colors).
- `PlacedPart` – partId, slabId, x, y, rotation, width, height.
- `NestingResult` – placements, unplacedParts, slabUsage.
- `NestingRequest` – parts, slabs, kerfWidth, algorithm (for `optimizeFn`).

## Peer dependencies

- `react` >= 18
- `react-dom` >= 18

No Supabase or other backend is required unless you pass a custom `optimizeFn`.
