# Deploy Edge Functions

This app now uses three Supabase Edge Functions:

1. `supervisor-grant-admin`
2. `supervisor-delete-slab`
3. `chat-assistant` (OpenRouter proxy for in-app chatbot)

JWT is not deployed separately. The frontend sends the signed-in user session token.

## 1. Install Supabase CLI

- Windows: `scoop install supabase` or install from https://github.com/supabase/cli/releases
- macOS: `brew install supabase/tap/supabase`

Then run:

```bash
supabase login
```

## 2. Link this project (once)

From the project root:

```bash
supabase link --project-ref mcpkyxmstdyxecdgftgw
```

Use your own project ref from `VITE_SUPABASE_URL` if different.

## 3. Deploy functions

Deploy all with the package script:

```bash
npm run supabase:deploy-functions
```

Or deploy manually:

```bash
supabase functions deploy supervisor-grant-admin
supabase functions deploy supervisor-delete-slab
supabase functions deploy chat-assistant
```

## 4. Configure required secrets

In Supabase Dashboard:

Project Settings -> Edge Functions (or Functions -> Secrets)

Add these secrets:

- `SUPERVISOR_PASSWORD`: the password used by supervisor unlock and supervisor delete
- `OPENROUTER_API_KEY`: your OpenRouter API key
- `OPENROUTER_MODEL`: optional override, but it must be a free model (`openrouter/free` or `*:free`)

Optional secrets:

- `OPENROUTER_SYSTEM_PROMPT`: default system instruction for the assistant
- `OPENROUTER_APP_TITLE`: app name sent to OpenRouter (defaults to `Slab Optimizer Pro`)
- `OPENROUTER_HTTP_REFERER`: referer sent to OpenRouter (defaults to request origin)

## 5. Verify in app

- Open the chatbot button in the bottom-right of the app.
- Send a message while signed in.
- If model is not configured yet, set `OPENROUTER_MODEL` first and redeploy if needed.

## 6. Implementation reference

For full chatbot architecture, context flow, optimization analysis, and troubleshooting:

- `CHATBOT_CHANGES.md`
