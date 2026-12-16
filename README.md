<p align="center">
  <img
    src="./public/assets/aistudio/Lime_Signal_Envelope_Mascot__1__0abdcf5f.png"
    alt="SeenPing Mascot Logo"
    width="140"
  />
</p>

<h1 align="center">SeenPing</h1>

<p align="center">
  <strong>100% Free &amp; Open-Source Recruiter Read-Receipt &amp; Resume Link Tracker</strong><br />
  Know the exact moment a recruiter opens your application email or clicks your resume link—with zero paywalls and private per-user isolation.
</p>

---

## Features

- **Invisible 1x1 Email Pixel (`/p/[id].png`):** Copies as rich-text HTML (`text/html` `ClipboardItem` with an off-screen `contentEditable` fallback) so `Ctrl+V` / `Cmd+V` embeds a real `1x1` image node directly in Gmail compose—no raw HTML text leaks. Also supports a 1-click **Copy Raw Pixel URL** option for Gmail's *Insert Photo → Web Address (URL)* flow.
- **Tracked Resume & Portfolio Redirect (`/r/[id]`):** Issues an instant `302` redirect after validating strict `http://` / `https://` URLs while logging clicks asynchronously in the background.
- **Smart False-Open & Bot Filtering:** Ignores email security scanners and social link-preview crawlers, enforces a 30-second sender grace window, and filters Gmail compose self-loads (`mail.google.com` `Referer` within 3 minutes of tracker creation).
- **Real-Time Alerts (Email + Zero-Key Push):**
  - **Brevo Transactional API v3:** Free tier (300 emails/day) using a verified sender address—no custom domain or DNS setup required.
  - **Zero-Key Mobile & Desktop Push (`ntfy.sh`):** Optional private channel notifications without account signup or API keys.
  - **Browser Desktop Notifications:** Optional live alerts directly from the `/dashboard` tab.
- **Private Workspace Dashboard (`/dashboard`):** Batched single-query loading, search, filter, sort, pagination, visibility-aware 15-second live polling (pauses automatically in background tabs), Excel-safe CSV export, and tailored **Email Bump** & **LinkedIn DM** follow-up nudges.
- **Security & Privacy First:** `owner_token` workspace isolation, masked `user_email` and stripped `user_agent` in client payloads, locked-down PostgreSQL RLS (`supabase/schema.sql`), and 5 links/day + IP sliding-window rate limits.

---

## Tech Stack

- **Framework:** Next.js 15 (App Router) + React 19 + TypeScript
- **Styling & Motion:** Tailwind CSS v4 + `motion`
- **Database:** Supabase (PostgreSQL + Row Level Security)
- **Email & Push Alerts:** Brevo Transactional API v3 (`BREVO_API_KEY`) + `ntfy.sh`
- **Icons:** `lucide-react` + `react-icons`

---

## Self-Hosting & Local Setup

### 1. Install dependencies

```bash
npm install
# or
bun install
```

### 2. Configure environment variables

Copy `.env.example` to `.env.local` and fill in your credentials (never commit `.env.local` or real API keys):

```bash
cp .env.example .env.local
```

| Variable | Required | Description |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | For cloud DB | Your Supabase project URL (`Project Settings -> API`) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | For cloud DB | Supabase public anon key (used only for the private feedback inbox) |
| `SUPABASE_SERVICE_ROLE_KEY` | For cloud DB | Server-only service role key (never expose to client or prefix with `NEXT_PUBLIC_`) |
| `BREVO_API_KEY` | For email alerts | Brevo v3 API key (`SMTP & API -> API Keys`) |
| `BREVO_SENDER_EMAIL` | For email alerts | Verified sender email address configured in Brevo |
| `BREVO_SENDER_NAME` | Optional | Display name for outgoing alerts (defaults to `SeenPing`) |
| `TELEGRAM_BOT_TOKEN` | Optional | Optional bot token for custom Telegram alert setups |

> Running without Supabase keys automatically falls back to private browser `localStorage` mode for local testing.

### 3. Initialize the Supabase schema

Open your Supabase project's **SQL Editor** and run the full contents of [`supabase/schema.sql`](./supabase/schema.sql). This creates the `trackers`, `events`, and `feedback` tables, performance indexes, and strict RLS policies.

### 4. Start the development server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### 5. Build for production

```bash
npm run build
npm run start
```

---

## Project Structure

```text
├── app/
│   ├── api/
│   │   ├── alerts/test/   # Rate-limited alert test endpoint
│   │   ├── p/[id]/        # Non-blocking 1x1 tracking pixel webhook
│   │   ├── r/[id]/        # Non-blocking 302 tracked resume redirect
│   │   └── trackers/      # Server-side owner_token scoped CRUD API
│   ├── dashboard/         # Private live tracker workspace
│   └── page.tsx           # Landing page & 1-click tracker generator
├── components/            # UI components (generator, dashboard, nudges, feedback)
├── lib/                   # Clipboard HTML copy, telemetry filters, alerts, Supabase helpers
├── public/assets/         # Mascot logo and static assets
├── supabase/schema.sql    # Database schema, indexes, and RLS lockdown
└── types/                 # Shared TypeScript interfaces & single-pass telemetry builder
```

---

## Author

Built by **Hardik Kawale**

- [LinkedIn](https://www.linkedin.com/in/hardikkawale/)
- [X (@hardik_kawale)](https://x.com/hardik_kawale)
- [Instagram (@technohardik)](https://www.instagram.com/technohardik/)
