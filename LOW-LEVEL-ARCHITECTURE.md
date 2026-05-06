# Slab Optimizer Pro — Low-Level Architecture
﻿# Slab Optimizer Pro â€” Low-Level Architecture

This document describes how the app is wired together, which layers touch what, what guardrails exist, and how data flows from the browser to the database. It is intended for developers who need to work inside the codebase or extend it.


```
QueryClientProvider (TanStack React Query)
  → ThemeProvider (next-themes, defaultTheme="dark")
    → TooltipProvider (Radix)
      → Toaster + Sonner (toast UI)
      → BrowserRouter (basename="/optim8", React Router v6)
        → AuthProvider (auth state + roles + supervisor unlock)
          → SupervisorUnlock (global keyboard shortcut for unlock)
          → AppRoutes (all routes)
  â†’ ThemeProvider (next-themes, defaultTheme="dark")
    â†’ TooltipProvider (Radix)
      â†’ Toaster + Sonner (toast UI)
      â†’ BrowserRouter (basename="/optim8", React Router v6)
        â†’ AuthProvider (auth state + roles + supervisor unlock)
          â†’ SupervisorUnlock (global keyboard shortcut for unlock)
          â†’ AppRoutes (all routes)
```

- **Basename:** The app is served under `/optim8/`. All routes are relative to that (e.g. `/optim8/`, `/optim8/optimizer`). The `index.html` script redirects `/` or empty path to `/optim8/` so users hitting the domain root land in the app.
**ProtectedRoute** (`src/components/ProtectedRoute.tsx`):

1. Uses `useAuth()` from `@/contexts/AuthContext` (which re-exports from `@/state`).
2. While `isLoading` → shows a full-screen loading spinner.
3. If `!user` → `<Navigate to="/auth" state={{ from: location }} replace />`.
2. While `isLoading` â†’ shows a full-screen loading spinner.
3. If `!user` â†’ `<Navigate to="/auth" state={{ from: location }} replace />`.
4. If `requiredRoles` is set (e.g. `['admin','manager']` on Settings):
   - User must have at least one of those roles **or** `supervisorOverride`.
   - Otherwise → “Access Denied” screen (no redirect).
5. Otherwise → renders `children`.
   - Otherwise â†’ â€œAccess Deniedâ€ screen (no redirect).
5. Otherwise â†’ renders `children`.

So: **only the state layer and auth context know about Supabase auth**; the UI only calls `useAuth()` and `<ProtectedRoute>`.


**Rule:** The **state layer** is the single place that talks to the outside world (Supabase). The UI must not import `@/integrations` or `@/modules`; it only imports `@/state`, `@/hooks`, `@/contexts`, `@/components`, `@/lib`, `@/types`, and allowed libraries. This is enforced by **architecture tests** (see below).

**State barrel:** `src/state/index.ts` only re-exports; it does **not** instantiate classes or create singletons (enforced by test “no singletons in barrels”).
**State barrel:** `src/state/index.ts` only re-exports; it does **not** instantiate classes or create singletons (enforced by test â€œno singletons in barrelsâ€).

Exports from state:

- **auth** — `AuthProvider`, `useAuth`, types (`AuthContextType`, `AppRole`).
- **slabs** — `useSlabs` (CRUD, bulk create, reserve/release, layout reservations, delete with supervisor, repair reservation drift).
- **parts** — `useParts`, `useProjectParts`, `useProjectSettings`, `BulkPartRow`.
- **nesting** — `useNestingOptimization` (optimize, placements, lock/unlock, clear; calls Edge Function with local fallback).
- **offCuts** — off-cuts state.
- **settings** — app settings.
- **dashboard** — dashboard data.
- **auth** â€” `AuthProvider`, `useAuth`, types (`AuthContextType`, `AppRole`).
- **slabs** â€” `useSlabs` (CRUD, bulk create, reserve/release, layout reservations, delete with supervisor, repair reservation drift).
- **parts** â€” `useParts`, `useProjectParts`, `useProjectSettings`, `BulkPartRow`.
- **nesting** â€” `useNestingOptimization` (optimize, placements, lock/unlock, clear; calls Edge Function with local fallback).
- **offCuts** â€” off-cuts state.
- **settings** â€” app settings.
- **dashboard** â€” dashboard data.

**Hooks used by UI:** `src/hooks/` re-exports from state so that pages/components import from `@/hooks/useSlabs`, `@/hooks/useParts`, `@/hooks/useNestingOptimization`, etc. So the dependency is: **UI → hooks → state → integrations**.
**Hooks used by UI:** `src/hooks/` re-exports from state so that pages/components import from `@/hooks/useSlabs`, `@/hooks/useParts`, `@/hooks/useNestingOptimization`, etc. So the dependency is: **UI â†’ hooks â†’ state â†’ integrations**.

**Supabase client:** `src/integrations/supabase/client.ts` creates the client with:


**Slab list (Slabs page):**

- Page uses `useSlabs()` from `@/hooks/useSlabs` (→ state).
- Page uses `useSlabs()` from `@/hooks/useSlabs` (â†’ state).
- State uses React Query `queryKey: ["stock-slabs"]` and `supabase.from("stock_slabs").select(...)`.
- Create/update/delete/bulk/reserve/release invalidate `["stock-slabs"]` and show toasts. Delete of a reserved slab is blocked in state (and optionally by RLS).


- Page uses `useParts(projectId)`, `useSlabs()`, `useProjectParts(projectId)`, `useProjectSettings(projectId)`, and `useNestingOptimization({ kerfWidth, algorithm })`.
- Parts and slabs come from Supabase (project parts and stock slabs); layout slab reservations come from layout tables when `projectId` is set.
- When user runs “Optimize”, state calls `supabase.functions.invoke("optimize-nesting", { body: { parts, slabs, kerfWidth, algorithm } })`. If the Edge Function fails or returns invalid data, state falls back to **local optimizer** (`nesting-local-optimizer.ts`) and shows a toast. Result is stored in state (`placements`, `result`); UI reads them via the same hook.
- When user runs â€œOptimizeâ€, state calls `supabase.functions.invoke("optimize-nesting", { body: { parts, slabs, kerfWidth, algorithm } })`. If the Edge Function fails or returns invalid data, state falls back to **local optimizer** (`nesting-local-optimizer.ts`) and shows a toast. Result is stored in state (`placements`, `result`); UI reads them via the same hook.

**Auth:**

- AuthProvider subscribes to `supabase.auth.onAuthStateChange` and loads `user_roles` for the current user. ProtectedRoute and any component use `useAuth()` to read user/roles and show UI or redirect.


## 6A. Project to layout slab relationship

This is the key relationship chain behind the optimizer and the project-aware chatbot.

### Core schema links

- `clients.id -> projects.client_id`
- `projects.id -> parts.project_id`
- `projects.id -> layout_slab_reservations.project_id`
- `stock_slabs.id -> layout_slab_reservations.slab_id`
- `projects.id -> layout_slab_units.project_id`
- `stock_slabs.id -> layout_slab_units.slab_id`
- `parts.assigned_slab_id -> stock_slabs.id`
- `parts.assigned_offcut_id -> off_cuts.id`
- `off_cuts.parent_slab_id -> stock_slabs.id`

### What each relationship means

**`projects -> parts`**

- A project owns many parts through `parts.project_id`.
- This is the cut-list side of the job.

**`projects -> layout_slab_reservations -> stock_slabs`**

- This is the aggregate reservation summary.
- One row means a project has reserved some quantity of a given stock slab.
- `(project_id, slab_id)` is unique.
- `reserved_qty` is the project-scoped count for that slab.

**`projects -> layout_slab_units -> stock_slabs`**

- This is the actual layout-instance relationship.
- Each row in `layout_slab_units` represents one physical slab unit placed into the project layout.
- If a stock slab has quantity `5` and the project reserves `2`, there will be `2` unit rows.
- Each unit row has its own `id`, which becomes the slab instance ID used by the nesting UI.

**`parts.assigned_slab_id`**

- This is different from reservation.
- `layout_slab_units` answers "which slab units are in this project layout?"
- `parts.assigned_slab_id` answers "which stock slab is this part locked against?"
- In `src/pages/Nesting.tsx`, locked parts rebuild `lockedPosition` from `assigned_slab_id`, `position_x`, `position_y`, and `rotation_degrees`.

### How the UI turns rows into runtime slab objects

When `projectId` is present on `/optimizer`, the page calls:

- `useProjectLayoutSlabUnits(projectId)` from `src/state/slabs.ts`

That query reads:

- `layout_slab_units.id`
- `layout_slab_units.slab_id`
- joined `stock_slabs(*)`

Then `src/pages/Nesting.tsx` converts each row into one `NestingSlab` object:

- `NestingSlab.id = layout_slab_units.id`
- `NestingSlab.stockSlabId = layout_slab_units.slab_id`

So there are always two slab IDs in play:

- `unit id` = unique layout instance
- `stock slab id` = parent stock record

### How slabs enter and leave a project layout

**Add to layout**

- `src/pages/Nesting.tsx` computes the delta between current and requested quantities.
- `useSlabs().reserveSlabsForLayout` calls RPC `reserve_slabs_for_layout`.
- The SQL function:
  - locks the stock slab row
  - checks `quantity - reserved_quantity`
  - upserts `layout_slab_reservations`
  - inserts one row per reserved unit into `layout_slab_units`
  - increments `stock_slabs.reserved_quantity`

**Remove from layout**

There are two release paths:

- `release_slabs_from_layout(projectId, items)`
  - removes a quantity from a reservation
  - deletes matching unit rows
  - decrements reservation summary rows
  - decrements `stock_slabs.reserved_quantity`

- `release_layout_slab_units(projectId, unitIds)`
  - removes specific unit IDs
  - used when returning one empty slab unit from the layout UI

### Why this matters for chat

The chat assistant does not read transient React state from the nesting page.
Instead, it infers the project's currently selected material from database state keyed by `projectId`, especially:

- `layout_slab_units`
- joined `stock_slabs(stone_name, stone_type)`

That is the bridge between "slab chosen for the layout" and "chat can answer project-specific slab questions".

### ER-style sketch

```text
clients
  id
   |
   | 1 -> many
   v
projects
  id
  client_id
   |
   | 1 -> many
   +-------------------------------> parts
   |                                  id
   |                                  project_id
   |                                  assigned_slab_id -----------+
   |                                  assigned_offcut_id ----+    |
   |                                                         |    |
   | 1 -> many                                               |    |
   +-------------------------------> layout_slab_units       |    |
   |                                  id                     |    |
   |                                  project_id             |    |
   |                                  slab_id ---------------+    |
   |                                                              |
   | 1 -> many                                                    |
   +-------------------------------> layout_slab_reservations     |
                                      id                          |
                                      project_id                  |
                                      slab_id --------------------+
                                      reserved_qty

stock_slabs
  id
  quantity
  reserved_quantity
   |
   | 1 -> many
   v
off_cuts
  id
  parent_slab_id
```

---

## 7. Guardrails

### 7.1 Route and role guardrails

### 7.2 Business logic guardrails (state)

- **Reserved slabs:** Cannot delete a slab that has `reserved_quantity > 0`; state throws a clear error and toasts. “Repair reservation drift” can reconcile reservation rows with layout data.
- **Reserved slabs:** Cannot delete a slab that has `reserved_quantity > 0`; state throws a clear error and toasts. â€œRepair reservation driftâ€ can reconcile reservation rows with layout data.
- **Layout reservations:** Reserve/release flows update both layout tables and `stock_slabs.reserved_quantity` (or equivalent) so that inventory and layout stay in sync.
- **Supervisor delete:** Deleting a slab when the user is not admin/manager requires the **supervisor-delete-slab** Edge Function (and optional supervisor password). State may call this before the actual delete so RLS allows it.

## 8. Build and environment

- **Vite** (`vite.config.ts`):
  - `base: "/optim8/"` — all asset and route URLs are under `/optim8/`.
  - `resolve.alias`: `"@"` → `src`.
  - `base: "/optim8/"` â€” all asset and route URLs are under `/optim8/`.
  - `resolve.alias`: `"@"` â†’ `src`.
  - **Manual chunks** (for code-splitting): `radix`, `query`, `supabase`, `recharts`, `lucide`, `forms`, and a single `vendor` chunk for React/react-dom/router and the rest of node_modules.
- **Env:** The app expects at least:
  - `VITE_SUPABASE_URL` — Supabase project URL.
  - `VITE_SUPABASE_PUBLISHABLE_KEY` — Publishable (or anon) key.
  - `VITE_SUPABASE_URL` â€” Supabase project URL.
  - `VITE_SUPABASE_PUBLISHABLE_KEY` â€” Publishable (or anon) key.
  - Optional: `VITE_SUPERVISOR_PASSWORD` for client-side fallback when the supervisor-grant-admin Edge Function is not deployed.
- **HTML:** `index.html` has a small inline script that redirects `/` or empty path to `/optim8/` before the React app boots.

**Auth:** Supabase Auth (email/password); session is stored in localStorage and refreshed automatically.

**Edge Functions:**  
- `optimize-nesting` — bin-packing; input: parts, slabs, kerf, algorithm; output: placements and usage.  
- `supervisor-grant-admin` — validates supervisor password (via secret), then grants temporary admin (e.g. by inserting/updating `user_roles` or setting a token).  
- `supervisor-delete-slab` — validates supervisor password and then deletes the slab (so RLS allows it).  
- `chat-assistant` — in-app chatbot; validates auth, accepts messages + app context, calls OpenRouter (free models only), can run inventory/nesting analysis and inject results into system prompt; returns reply + optional reasoning. See **CHATBOT_CHANGES.md** for full details.
- `optimize-nesting` â€” bin-packing; input: parts, slabs, kerf, algorithm; output: placements and usage.  
- `supervisor-grant-admin` â€” validates supervisor password (via secret), then grants temporary admin (e.g. by inserting/updating `user_roles` or setting a token).  
- `supervisor-delete-slab` â€” validates supervisor password and then deletes the slab (so RLS allows it).  
- `chat-assistant` â€” in-app chatbot; validates auth, accepts messages + app context, calls OpenRouter (free models only), can run inventory/nesting analysis and inject results into system prompt; returns reply + optional reasoning. See **CHATBOT_CHANGES.md** for full details.

The app invokes these with `supabase.functions.invoke(...)` or a direct `POST` to the function URL (chat sends bearer token). Only the **state layer** (and chatbot state) talks to Supabase/Edge Functions; the UI never does.


When the chatbot feature is present in the build, it is implemented as follows:

- **UI:** `src/components/chat/ChatbotWidget.tsx` — floating launcher (bottom-right), message history, user/assistant bubbles, loading state, clear conversation. Rendered globally (e.g. inside AppLayout or App) so it is available on all authenticated pages.
- **State:** `src/state/chatbot.ts` — `useChatbot()` keeps local conversation state, preserves `reasoning_details` from assistant turns, and **collects runtime context** on each send: route (pathname, projectId, pageTitle), user flags (roles, isAdmin, supervisorOverride), and a **snapshot** from Supabase (project count, clients, off-cuts, slab totals, current project summary when `projectId` is set). The frontend calls `POST {VITE_SUPABASE_URL}/functions/v1/chat-assistant` with the session bearer token; it does not use `supabase.functions.invoke` so the request can send a large JSON body and receive streaming-style response if needed.
- **Backend:** `supabase/functions/chat-assistant/index.ts` — validates auth via `auth.getUser(token)`, normalizes messages (max 20, max length, strict roles), builds system prompt from optional `OPENROUTER_SYSTEM_PROMPT`, live app context JSON, and optional **inventory optimization analysis**. For optimization intent when `projectId` is present, the function can fetch parts, kerf, slabs, off-cuts, call `optimize-nesting` (e.g. maximal-rectangles, multiple ordering strategies per stone), and inject `INVENTORY_OPTIMIZATION_ANALYSIS_JSON` into context. It then calls OpenRouter chat completions (free models only; `reasoning: { enabled: true }`) and returns `{ reply, reasoningDetails, model, usage }` or `{ error }`.
- **UI:** `src/components/chat/ChatbotWidget.tsx` â€” floating launcher (bottom-right), message history, user/assistant bubbles, loading state, clear conversation. Rendered globally (e.g. inside AppLayout or App) so it is available on all authenticated pages.
- **State:** `src/state/chatbot.ts` â€” `useChatbot()` keeps local conversation state, preserves `reasoning_details` from assistant turns, and **collects runtime context** on each send: route (pathname, projectId, pageTitle), user flags (roles, isAdmin, supervisorOverride), and a **snapshot** from Supabase (project count, clients, off-cuts, slab totals, current project summary when `projectId` is set). The frontend calls `POST {VITE_SUPABASE_URL}/functions/v1/chat-assistant` with the session bearer token; it does not use `supabase.functions.invoke` so the request can send a large JSON body and receive streaming-style response if needed.
- **Backend:** `supabase/functions/chat-assistant/index.ts` â€” validates auth via `auth.getUser(token)`, normalizes messages (max 20, max length, strict roles), builds system prompt from optional `OPENROUTER_SYSTEM_PROMPT`, live app context JSON, and optional **inventory optimization analysis**. For optimization intent when `projectId` is present, the function can fetch parts, kerf, slabs, off-cuts, call `optimize-nesting` (e.g. maximal-rectangles, multiple ordering strategies per stone), and inject `INVENTORY_OPTIMIZATION_ANALYSIS_JSON` into context. It then calls OpenRouter chat completions (free models only; `reasoning: { enabled: true }`) and returns `{ reply, reasoningDetails, model, usage }` or `{ error }`.
- **Secrets:** `OPENROUTER_API_KEY` (required), optional `OPENROUTER_MODEL` (must be free), optional `OPENROUTER_SYSTEM_PROMPT`, `OPENROUTER_APP_TITLE`, `OPENROUTER_HTTP_REFERER`.
- **Deploy:** `supabase functions deploy chat-assistant` (or include in `npm run supabase:deploy-functions`).


Full implementation guide, request/response contracts, troubleshooting, and limitations: **CHATBOT_CHANGES.md**.


## 10A. Chat and layout runtime flow

The project-aware chat path depends on route state plus database state. The nesting page and the chatbot do not share local in-memory slab selection directly.

```text
Browser route
  /optimizer?projectId=<project-id>
        |
        v
src/pages/Nesting.tsx
  - reads projectId from URL
  - calls useProjectParts(projectId)
  - calls useProjectLayoutSlabUnits(projectId)
        |
        v
src/state/slabs.ts :: useProjectLayoutSlabUnits(projectId)
  SELECT layout_slab_units.id, layout_slab_units.slab_id, stock_slabs(*)
  WHERE layout_slab_units.project_id = <project-id>
        |
        v
Nesting.tsx builds runtime nesting slabs
  NestingSlab.id = layout_slab_units.id
  NestingSlab.stockSlabId = stock_slabs.id
        |
        v
User opens chat and sends message
        |
        v
src/components/chat/ChatbotWidget.tsx
  - reads route pathname/search
  - reads projectId from URL
  - reads auth role flags
  - calls sendMessage(message, contextInput)
        |
        v
src/state/chatbot.ts :: buildRuntimeContext()
  - counts projects / clients / off_cuts
  - reads stock_slabs quantity + reserved_quantity
  - reads current project summary
        |
        v
POST /functions/v1/chat-assistant
  body = {
    messages,
    context: {
      route: { pathname, search, pageTitle, projectId },
      user: { roles, isAdmin, isManager, supervisorOverride },
      snapshot: ...
    }
  }
        |
        v
supabase/functions/chat-assistant/index.ts
  - validates bearer token with auth.getUser(token)
  - normalizes messages
  - builds context system prompt
  - checks latest user message for optimization triggers
        |
        +------------------------------+
        | if projectId exists          |
        | and message matches trigger  |
        v                              |
buildInventoryOptimizationAnalysis()   |
  - reads project parts                |
  - reads stock_slabs                  |
  - reads off_cuts                     |
  - reads layout_slab_units            |
    joined to stock_slabs(stone_name, stone_type)
  - infers project-selected stone hints
  - calls /functions/v1/optimize-nesting
  - injects analysis JSON as system prompt
        |                              |
        +------------------------------+
        |
        v
POST OpenRouter /chat/completions
        |
        v
chat-assistant returns
  { reply, reasoningDetails, model, usage }
        |
        v
src/state/chatbot.ts
  - appends assistant message to in-memory chat state
        |
        v
ChatbotWidget renders reply
```

Key point:

- The optimizer page and the chatbot converge through `projectId` and the reservation tables in Supabase.
- The critical table for "what slabs are currently selected for this project layout?" is `layout_slab_units`.
- That is why the assistant can answer about the chosen stone/slab without reading any transient component state.

---

## 11. Summary diagram

```
Browser
  → index.html (redirect / → /optim8/)
  → main.tsx → App.tsx
      → QueryClientProvider, ThemeProvider, TooltipProvider, Toaster, Sonner
      → BrowserRouter (basename /optim8)
        → AuthProvider (state/auth.tsx; Supabase auth + user_roles)
        → SupervisorUnlock, AppRoutes
          → ProtectedRoute (useAuth; redirect or role check)
          → AppLayout (sidebar + breadcrumbs + main)
            → Page (Dashboard | Slabs | Nesting | ...)
  â†’ index.html (redirect / â†’ /optim8/)
  â†’ main.tsx â†’ App.tsx
      â†’ QueryClientProvider, ThemeProvider, TooltipProvider, Toaster, Sonner
      â†’ BrowserRouter (basename /optim8)
        â†’ AuthProvider (state/auth.tsx; Supabase auth + user_roles)
        â†’ SupervisorUnlock, AppRoutes
          â†’ ProtectedRoute (useAuth; redirect or role check)
          â†’ AppLayout (sidebar + breadcrumbs + main)
            â†’ Page (Dashboard | Slabs | Nesting | ...)

Page
  → useSlabs | useParts | useNestingOptimization | useAuth | useChatbot (from @/hooks or @/contexts)
    → state (slabs.ts | parts.ts | nesting.ts | auth.tsx | chatbot.ts)
      → supabase (integrations/supabase/client) or POST /functions/v1/chat-assistant
        → Supabase (PostgreSQL, Auth, Edge Functions: optimize-nesting | supervisor-* | chat-assistant)
  â†’ useSlabs | useParts | useNestingOptimization | useAuth | useChatbot (from @/hooks or @/contexts)
    â†’ state (slabs.ts | parts.ts | nesting.ts | auth.tsx | chatbot.ts)
      â†’ supabase (integrations/supabase/client) or POST /functions/v1/chat-assistant
        â†’ Supabase (PostgreSQL, Auth, Edge Functions: optimize-nesting | supervisor-* | chat-assistant)

Guardrails:
  - Runtime: ProtectedRoute, role checks, reserved slab delete block, supervisor flows.
  - Structural: arch:validate (UI only imports state/types/hooks/lib/…; no @/integrations in UI; no cycles; no singletons in barrels).
  - Structural: arch:validate (UI only imports state/types/hooks/lib/â€¦; no @/integrations in UI; no cycles; no singletons in barrels).
```

This file is the low-level explanation of how the app is wired, where the guardrails are, and how the architecture is enforced.
