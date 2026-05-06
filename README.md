                                                                                                                                                                                                                                                                                                                                                                                                # Slab Optimizer Pro

## Project info

Web application for planning and optimizing slab cuts.

## How can I edit this code?

There are several ways of editing your application.

**Use your preferred IDE**

If you want to work locally using your own IDE, you can clone this repo and push changes.

The only requirement is having Node.js & npm installed - [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating)

Follow these steps:

```sh
# Step 1: Clone the repository using the project's Git URL.
git clone <YOUR_GIT_URL>

# Step 2: Navigate to the project directory.
cd <YOUR_PROJECT_NAME>

# Step 3: Install the necessary dependencies.
npm i

# Step 4: Create your local environment file.
# macOS/Linux:
cp .env.example .env
# Windows PowerShell:
Copy-Item .env.example .env

# Step 5: Start the development server with auto-reloading and an instant preview.
npm run dev
```

**Edit a file directly in GitHub**

- Navigate to the desired file(s).
- Click the "Edit" button (pencil icon) at the top right of the file view.
- Make your changes and commit the changes.

**Use GitHub Codespaces**

- Navigate to the main page of your repository.
- Click on the "Code" button (green button) near the top right.
- Select the "Codespaces" tab.
- Click on "New codespace" to launch a new Codespace environment.
- Edit files directly within the Codespace and commit and push your changes once you're done.

## What technologies are used for this project?

This project is built with:

- Vite
- TypeScript
- React
- shadcn-ui
- Tailwind CSS

## How can I deploy this project?

Deploy to your preferred hosting platform (for example: Vercel, Netlify, or a static hosting provider) after running a production build.

## In-app assistant chat

The app includes a built-in chat widget that calls the Supabase Edge Function `assistant-chat`.

Frontend environment variables (optional):

- `VITE_CHAT_ENABLED=true` (default true)
- `VITE_CHAT_TITLE=Cutlist Assistant`
- `VITE_CHAT_WELCOME=Ask me about parts, slabs, optimization, and workflow steps.`
- `VITE_CHAT_INPUT_PLACEHOLDER=Ask a question...`

Backend secrets required in Supabase Edge Functions:

- Either `OPENROUTER_API_KEY=<your key>` or `OPENAI_API_KEY=<your key>`
- Optional: `OPENAI_MODEL=gpt-4o-mini` (used only when `OPENAI_API_KEY` is used)
- Optional: `OPENAI_BASE_URL=https://api.openai.com/v1` (used only for direct OpenAI mode)
- Optional (OpenRouter): `OPENROUTER_SITE_URL=https://your-app-url` and `OPENROUTER_APP_NAME=Slab Optimizer Pro`

OpenRouter mode is hard-pinned to free tier with `model: openrouter/free` and always uses `https://openrouter.ai/api/v1`.

After changing any `VITE_*` vars, restart dev or rebuild for production.
