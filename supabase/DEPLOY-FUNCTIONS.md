# Deploy Edge Functions

The app uses Supabase Edge Functions for supervisor actions, plan-image extraction, and assistant chat.

## 1. Install and log in to Supabase CLI

- Windows: `scoop install supabase` or download from <https://github.com/supabase/cli/releases>
- macOS: `brew install supabase/tap/supabase`
- Log in: `supabase login`

## 2. Link this project (once)

From project root:

```bash
supabase link --project-ref mcpkyxmstdyxecdgftgw
```

Use your own project ref if different.

## 3. Deploy functions

Deploy all configured functions:

```bash
npm run supabase:deploy-functions
```

Or deploy manually:

```bash
supabase functions deploy supervisor-grant-admin
supabase functions deploy supervisor-delete-slab
supabase functions deploy optimize-nesting
supabase functions deploy analyze-plan-image
supabase functions deploy assistant-chat
```

## 4. Configure required secrets

In Supabase Dashboard -> Project Settings -> Edge Functions -> Secrets:

- `SUPERVISOR_PASSWORD` for supervisor unlock/delete flows.
- `OPENROUTER_API_KEY` or `OPENAI_API_KEY` for `assistant-chat`.

Optional secrets:

- `OPENAI_MODEL` (default: `gpt-4o-mini`; only used for direct OpenAI mode)
- `OPENAI_BASE_URL` (default: `https://api.openai.com/v1`; only for direct OpenAI mode)
- `OPENROUTER_SITE_URL` and `OPENROUTER_APP_NAME` (recommended when using OpenRouter)
- `GOOGLE_VISION_API_KEY` for `analyze-plan-image`.

When `OPENROUTER_API_KEY` is set, `assistant-chat` enforces `model: openrouter/free` and calls `https://openrouter.ai/api/v1`.

## 5. Validate in app

- Supervisor unlock: `Ctrl+Shift+A`, then `U`, enter supervisor password.
- Slab delete with supervisor password.
- Chat widget: open bubble in the bottom-right and send a message.
