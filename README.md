# CampusFix AI

CampusFix AI is a mobile-first, full-stack hostel and campus maintenance triage platform. Students submit maintenance issues with an optional photo from their phone, and the backend automatically triages each complaint using Gemini AI to classify category, score urgency, detect duplicate reports within the same hostel block, and compute deterministic SLA deadlines. Hostel wardens get a real-time, priority-sorted triage queue with live SLA countdowns, overdue alerts, KPI metrics, and controlled status updates backed by Supabase Row Level Security.

> **Live Demo URL:** `[Add Vercel deployment URL here]`  
> **Screenshots:** `[Add mobile & desktop screenshots here]`  
> **Demo Video:** `[Add Loom / YouTube walkthrough link here]`

---

## Architecture Flow

```text
React + Vite + Tailwind v4 (Student / Warden UI)
        │  Authorization: Bearer <Supabase JWT>
        ▼
Express 5 API + Auth Middleware (requireAuth / requireAdmin)
        │
        ▼
Gemini 3.5 Flash-Lite (@google/genai Interactions API) + Zod v4 Structured Output
        │
        ▼
Deterministic JS Guardrails (urgency clamp 1–5, verified duplicate ID, priority & SLA math)
        │
        ▼
Supabase PostgreSQL + RLS (server-only writes via secret key; scoped reads via RLS)
```

---

## Project Structure

```text
campusfix-ai/
├── .gitignore
├── README.md
├── supabase/
│   └── schema.sql
├── server/
│   ├── .env.example
│   ├── package.json
│   └── src/
│       ├── index.js
│       ├── lib/
│       │   └── supabase.js
│       ├── middleware/
│       │   └── auth.js
│       ├── services/
│       │   └── triage.js
│       └── routes/
│           └── tickets.js
└── client/
    ├── .env.example
    ├── vercel.json
    ├── vite.config.ts
    ├── package.json
    ├── index.html
    └── src/
        ├── index.css
        ├── main.tsx
        ├── types.ts
        ├── lib/
        │   ├── supabase.ts
        │   └── api.ts
        ├── components/
        │   ├── Navbar.tsx
        │   ├── StatusBadge.tsx
        │   └── PriorityBadge.tsx
        ├── pages/
        │   ├── Login.tsx
        │   ├── StudentDashboard.tsx
        │   └── AdminQueue.tsx
        └── App.tsx
```

---

## Environment Variables

> **Secret Isolation:** Server-only secrets (`SUPABASE_SECRET_KEY`, `GEMINI_API_KEY`) must stay strictly in `server/.env` (or Render environment variables). Never place them in `client/` or prefix them with `VITE_`.

### Server (`server/.env`)

| Variable | Description | Example |
| --- | --- | --- |
| `PORT` | HTTP port for Express server | `5000` |
| `FRONTEND_URL` | Allowed CORS origin(s), comma-separated | `http://localhost:5173` |
| `SUPABASE_URL` | Supabase project URL | `https://your-project.supabase.co` |
| `SUPABASE_SECRET_KEY` | **Server-only** Supabase secret / service key | `sb_secret_...` |
| `GEMINI_API_KEY` | **Server-only** Google AI Studio API key | `AIza...` |

### Client (`client/.env`)

| Variable | Description | Example |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Supabase project URL | `https://your-project.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Public Supabase publishable / anon key | `sb_publishable_...` |
| `VITE_API_URL` | Base URL of the Express API | `http://localhost:5000` |

---

## Local Setup

1. **Create a Supabase project & apply schema**
   - Open the **Supabase SQL Editor**.
   - Paste and run the entire contents of `supabase/schema.sql`.
   - This creates `public.profiles`, `public.tickets`, indexes, the `handle_new_user()` trigger, `is_admin()` helper, and strict RLS policies.

2. **Configure environment files**
   - Copy `server/.env.example` to `server/.env` and fill in your Supabase URL, **server-only secret key**, and Gemini API key.
   - Copy `client/.env.example` to `client/.env` and fill in your Supabase URL, **publishable key**, and `VITE_API_URL=http://localhost:5000`.

3. **Install dependencies & run both apps** (in separate terminals)

   ```bash
   # Terminal 1: Backend API
   cd campusfix-ai/server
   npm install
   npm run dev
   ```

   ```bash
   # Terminal 2: Frontend App
   cd campusfix-ai/client
   npm install
   npm run dev
   ```

4. **Promote a Warden Admin account**
   - Sign up a test account in the web UI (it defaults to `role = 'student'`).
   - Run this in the Supabase SQL Editor:

   ```sql
   update public.profiles
   set role = 'admin'
   where email = 'warden@campus.edu';
   ```

   - Sign out and sign back in to open the Warden Triage Queue.

---

## Deployment

### Backend on Render
- **Root Directory:** `server`
- **Build Command:** `npm install`
- **Start Command:** `node src/index.js`
- **Environment Variables:** Set `FRONTEND_URL` (your Vercel URL), `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `GEMINI_API_KEY`, and `NODE_ENV=production`.
- **Health Check Path:** `/health`

### Frontend on Vercel
- **Root Directory:** `client`
- **Framework Preset:** `Vite`
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **Environment Variables:** Set `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and `VITE_API_URL` (your Render API URL).
- SPA rewrites are preconfigured in `client/vercel.json`.

---

## SLA Rules (Deterministically Enforced Server-Side)

| Urgency Score | Priority Label | SLA Deadline |
| --- | --- | --- |
| `5` | `critical` | `+2 hours` |
| `4` | `high` | `+6 hours` |
| `3` | `medium` | `+24 hours` |
| `1–2` | `low` | `+72 hours` |

