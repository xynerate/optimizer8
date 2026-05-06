# Deploy Edge Functions (supervisor delete / unlock)

You don’t deploy “JWT” separately. The app sends your session JWT when you’re signed in. You only need to:

1. **Deploy the functions** to your Supabase project  
2. **Set the supervisor password** as a secret in the dashboard  

## 1. Install Supabase CLI (if needed)

- **Windows:** `scoop install supabase` or download from https://github.com/supabase/cli/releases  
- **Mac:** `brew install supabase/tap/supabase`  
- Then run: `supabase login`  

## 2. Link this project (once)

From the project root:

```bash
supabase link --project-ref mcpkyxmstdyxecdgftgw
```

(Use the ref from your `.env`: `VITE_SUPABASE_URL` = `https://<project-ref>.supabase.co`.)

## 3. Deploy the supervisor functions

```bash
npm run supabase:deploy-functions
```

Or deploy each manually:

```bash
supabase functions deploy supervisor-grant-admin
supabase functions deploy supervisor-delete-slab
```

## 4. Set the supervisor password in Supabase

1. Open **Supabase Dashboard** → your project  
2. Go to **Project Settings** → **Edge Functions** (or **Functions** → **Secrets**)  
3. Add a secret:  
   - **Name:** `SUPERVISOR_PASSWORD`  
   - **Value:** the same password you type in the app (e.g. the one in `.env` as `VITE_SUPERVISOR_PASSWORD`)  

Save. The functions use this to allow delete and temporary admin.

## 5. Try again in the app

- **Delete:** Open Delete on a slab, enter the supervisor password, confirm.  
- **Unlock (Ctrl+Shift+A then U):** Enter the same password to get full access for the session.  

If you still get a toast error, the message should now say whether it’s “Not authenticated”, “Incorrect supervisor password”, or something else — that tells you what to fix next.
