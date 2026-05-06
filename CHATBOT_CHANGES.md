# Chatbot Implementation Guide

This document explains how the in-app chatbot is implemented, configured, and debugged.

## 1) File Map

- `src/components/chat/ChatbotWidget.tsx`
- `src/state/chatbot.ts`
- `supabase/functions/chat-assistant/index.ts`
- `supabase/functions/optimize-nesting/index.ts`
- `supabase/config.toml`
- `supabase/DEPLOY-FUNCTIONS.md`

## 2) Runtime Architecture

### Frontend flow

1. User opens the floating chatbot widget.
2. User submits a message.
3. `useChatbot()` builds message history and runtime context.
4. Frontend calls `POST {VITE_SUPABASE_URL}/functions/v1/chat-assistant` with bearer token.
5. Chat response is rendered in the widget.

### Backend flow (`chat-assistant`)

1. Validates auth using `auth.getUser(token)`.
2. Validates/normalizes messages.
3. Builds system prompts from:
   - optional static prompt (`OPENROUTER_SYSTEM_PROMPT`)
   - live app context JSON
   - optional inventory optimization analysis JSON
4. Calls OpenRouter chat completions.
5. Returns structured response to frontend.

## 3) Frontend Implementation Details

### `ChatbotWidget`

- Floating launcher button at bottom-right.
- Panel UI with:
  - message history
  - user/assistant bubbles
  - loading state
  - clear conversation
  - Enter-to-send, Shift+Enter newline

### `useChatbot`

- Maintains local conversation state.
- Preserves and resends `reasoning_details` from assistant turns.
- Collects runtime context each send:
  - route info (`pathname`, `search`, `pageTitle`, `projectId`)
  - user access flags (`roles`, `isAdmin`, `isManager`, `supervisorOverride`)
  - snapshot metrics from Supabase:
    - active project count
    - total clients
    - total off-cuts
    - slab totals (stock/reserved/available)
    - current project summary when `projectId` is present
- Surfaces backend error text directly in chat (not generic `non-2xx`).

## 4) Backend Implementation Details

### `chat-assistant` Edge Function capabilities

- CORS support + `OPTIONS` preflight.
- Auth validation per request.
- Input safeguards:
  - max 20 messages
  - max content length per message
  - strict roles (`system`, `user`, `assistant`)

### OpenRouter policy

- Only free models are allowed.
- Accepted model forms:
  - `openrouter/free`
  - any model ending in `:free`
- `reasoning: { enabled: true }` is sent on requests.

## 5) Inventory Optimization Analysis (Chat Tooling)

When user text indicates stock/offcut optimization intent and `projectId` exists:

1. Fetches project parts and project kerf.
2. Fetches stock slabs and off-cuts.
3. Uses project-selected stone hints from `layout_slab_units` when available.
4. Builds candidate pools by stone.
5. Runs true nesting evaluation per stone using `optimize-nesting`.
6. Injects the computed result into chat context as:
   - `INVENTORY_OPTIMIZATION_ANALYSIS_JSON`

### True nesting mode

- Algorithm used: `maximal-rectangles`.
- Evaluates multiple ordering strategies per stone:
  - `offcuts-first-small`
  - `offcuts-first-large`
  - `slabs-first-small`
  - `slabs-first-large`
  - `area-desc`
- Keeps the best strategy result per stone.
- Ranking priority:
  1. all parts feasible
  2. fewer unplaced parts
  3. lower waste area
  4. lower material used

## 6) Request/Response Contracts

### Request to `chat-assistant`

```json
{
  "messages": [
    { "role": "user", "content": "..." },
    { "role": "assistant", "content": "...", "reasoning_details": {} }
  ],
  "context": {
    "route": { "pathname": "/optimizer", "projectId": "..." },
    "user": { "roles": ["admin"] },
    "snapshot": {}
  }
}
```

### Success response

```json
{
  "reply": "assistant text",
  "reasoningDetails": {},
  "model": "openrouter/free",
  "usage": {}
}
```

### Error response

```json
{
  "error": "message"
}
```

## 7) Required Secrets

- `OPENROUTER_API_KEY` (required)
- `OPENROUTER_MODEL` (optional, must be free model if set)

Optional:

- `OPENROUTER_SYSTEM_PROMPT`
- `OPENROUTER_APP_TITLE`
- `OPENROUTER_HTTP_REFERER`

## 8) Deployment

```bash
supabase functions deploy chat-assistant
```

or:

```bash
npm run supabase:deploy-functions
```

## 9) Troubleshooting

### `Not authenticated`

- User session missing/expired. Sign in again.

### `Only free OpenRouter models are allowed`

- Set `OPENROUTER_MODEL=openrouter/free` or another `:free` model.

### `OPENROUTER_API_KEY is not configured`

- Secret is missing in Supabase project where function is deployed.

### Empty or weak app-aware answers

- Ensure request route has `projectId` when asking project-specific optimization questions.
- Ensure project has parts and there is available slab/offcut inventory.

## 10) Scope and Limitations

- Chatbot is advisory and context-driven; it does not directly mutate inventory/projects.
- Optimization summary in chat is computed server-side and then explained by the model.
- Final execution decisions remain user-driven in the app UI.
