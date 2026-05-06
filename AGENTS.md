# AGENTS.md

## Cursor Cloud specific instructions

### Project Overview

StoneNest (Slab Optimizer Pro) is a React SPA for stone fabrication workshops. The frontend uses Vite + React + TypeScript + Tailwind + shadcn/ui. The backend is entirely Supabase (hosted PostgreSQL + Auth + Edge Functions) — there is no custom backend server to run.

### Environment Setup

- **Node.js**: Installed via nvm at `/home/ubuntu/.nvm`. Load with:
  ```
  export NVM_DIR="/home/ubuntu/.nvm" && [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
  ```
- **Required env vars** (in `/workspace/.env`, gitignored): `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Without valid Supabase credentials, the app will load the UI but API/auth calls will fail with "Failed to fetch".

### Key Commands

All commands are in `package.json` scripts:

| Task | Command |
|------|---------|
| Dev server | `npm run dev` (port 8080) |
| Lint | `npx eslint .` |
| Type-check | `npm run type-check` |
| Tests | `npm run test` |
| Architecture tests | `npm run arch:validate` |
| Full validation | `npm run validate` |
| Build | `npm run build` |

### Notes & Gotchas

- The lint has pre-existing errors (mainly `@typescript-eslint/no-explicit-any`); these are not regressions.
- Architecture test `1. UI layer` has a pre-existing failure (UI files importing from `@/integrations`); this is a known violation in the repo.
- The dev server listens on `::` (all interfaces), port 8080, with HMR overlay disabled.
- There is both a `package-lock.json` and a `bun.lockb` in the repo; use **npm** (matches lockfile used for CI).
- Supabase Edge Functions are deployed remotely; they are not needed for local frontend development.
- The `.env` file is gitignored and must be created manually with Supabase credentials.
