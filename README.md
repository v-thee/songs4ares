# SONG4ARES

Personal music collection and persona archive dedicated to Ares. Users can create multiple music personas, connect Spotify via OAuth to import supported track/playlist metadata, organize songs and playlists manually or from Spotify, browse album artwork through an interactive Cover Flow and modernized iPod-inspired Click Wheel, and save personal captions, favorite quotes, and user-provided or licensed lyrics.

SONG4ARES is a music collection and curation archive — it does not stream or play audio.

## Project Structure

- `public/` — Static HTML, CSS, ES modules, PWA manifest, and monochrome icons
  - `index.html` — Minimalist landing page
  - `login.html` & `register.html` — Supabase email/password authentication with username uniqueness checks
  - `app.html` — Authenticated workspace (`HOME`, `PERSONA`, `LIBRARY`, `PLAYLISTS`, `SETTINGS`)
  - `persona.html` — Shareable public persona route (`/u/:username`)
  - `js/ipod.js` — Interactive iPod-inspired Click Wheel browser
  - `js/coverflow.js` — Interactive 3D Cover Flow browser
- `api/` — Vercel Serverless Functions (`config`, `lyrics`, and `spotify/*`)
- `supabase/schema.sql` — Complete PostgreSQL schema, triggers, storage bucket, and Row Level Security policies
- `dev-server.mjs` — Local Node.js dev server supporting static routes and `/api/*` handlers

## Setup Instructions

### 1. Supabase Setup

1. Create a new project in [Supabase](https://supabase.com/).
2. Open **SQL Editor** and run the full contents of `supabase/schema.sql`.
3. In **Authentication -> URL Configuration**, add your local (`http://localhost:3000/app`) and production Vercel (`https://your-domain.vercel.app/app`) redirect URLs.
4. Copy your **Project URL** and **anon public key** from **Project Settings -> API**.

### 2. Spotify Developer App Setup (Optional)

1. Create an app in the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard).
2. Add Redirect URIs:
   - Local: `http://localhost:3000/api/spotify/callback`
   - Production: `https://your-domain.vercel.app/api/spotify/callback`
3. Copy your **Client ID** and **Client Secret**.

> If Spotify credentials are not configured, manual song creation, library search, playlists, Cover Flow, captions, quotes, and iPod browsing remain fully functional.

### 3. Local Development

```bash
npm install
npm run build
cp .env.example .env
# Fill in SUPABASE_URL, SUPABASE_ANON_KEY, APP_SESSION_SECRET, and optional Spotify keys
npm run dev
```

Open `http://localhost:3000`.

### 4. Vercel Deployment

1. Push this repository to GitHub/GitLab/Bitbucket and import it into [Vercel](https://vercel.com/).
2. Configure Environment Variables in Vercel Project Settings:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (optional, server-side only)
   - `SPOTIFY_CLIENT_ID` (optional)
   - `SPOTIFY_CLIENT_SECRET` (optional)
   - `SPOTIFY_REDIRECT_URI` (set to `https://your-domain.vercel.app/api/spotify/callback`)
   - `APP_SESSION_SECRET` (random 32+ character string)
3. Deploy. Vercel uses `vercel.json` (`npm run build`, `outputDirectory: "public"`, `/api/*` serverless functions, and `/u/:username` rewrites).

### iPhone Full-Screen Experience

Open the deployed site in iPhone Safari, tap **Share**, and select **Add to Home Screen**. Launching from the Home Screen opens SONG4ARES in standalone full-screen mode extending beneath the top status/battery bar without the bottom browser URL bar.
