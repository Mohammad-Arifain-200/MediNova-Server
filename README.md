# CareSync / MediNova — Telehealth & Specialist Care Booking Platform

**Live Site Link:** https://caresync-health.vercel.app  
**GitHub Repository (Client):** Public GitHub Link  
**GitHub Repository (Server-side):** Public GitHub Link  
**Assignment ID:** `Assignment-10_CAT_0001`

## Overview
A full-stack, role-based telehealth and specialist booking platform connecting patients across Bangladesh (**Dhaka, Chattogram, Sylhet, Rajshahi, Khulna**) with BMDC-verified doctors across **12 clinical departments** and **18 verified specialists**. Features real-time cross-portal synchronization, compound search & pagination, slot collision / double-booking prevention, **Stripe** checkout (with sandbox fallback) and downloadable receipts, and a server-side Gemini AI Health Assistant supporting **English, বাংলা, and Banglish**.

## Key Features
- **Strictly Isolated Role-Based Portals**
  - **Patient Portal** (`/login` → `/patient`): Search specialists, inspect guaranteed Online Video / In-Person slots, pay via **Stripe**, download consultation invoices, view digital prescriptions & lab reports, save favorite specialists, cancel pending bookings, upload profile avatar via ImgBB proxy, and edit profile details.
  - **Doctor Portal** (`/doctor/login` → `/doctor`): Manage schedule slots (create/edit/delete with server-side overlap prevention), run consultation queue workflow (`Upcoming → In Consultation → Completed`), issue digital prescriptions, download consultation summaries, and inspect revenue analytics (`$match → $group → $project`).
  - **Admin Portal** (`/admin/login` → `/admin`): Review doctor credential applications & inspect licenses, publish new verified specialists & clinical departments, suspend/verify doctors, manage user roles, audit **Stripe** transactions, and resolve support tickets.
- **Real-Time Cross-Portal Sync**: Server-Sent Events (`GET /api/events`) keep Patient, Doctor, and Admin views updated immediately.
- **AI Health Assistant** (`/assistant`): Server-side Gemini integration (`@google/genai`) responding in **English, বাংলা, or Banglish**, recommending departments, urgency levels, likely causes, safe care steps, red flags, and verified specialists.
- **Compound Doctor Search API**: Keyword, department, city, consultation mode, min/max fee (`minFee`/`maxFee`), sort (`rating`, `fee-low`, `experience`), and server-side pagination (`page`, `limit`).
- **Clean Auth UI**: Split Sign In & Create Account screens with live **Password Requirements** checklist (min. 6 characters, uppercase, lowercase, match confirmation), password visibility toggle, and Google Sign-In (`GOOGLE_CLIENT_ID`).
- **Dark / Light Theme & Zero Browser Alerts**: Persistent theme toggle and in-app toast notifications everywhere.

## Test Accounts & Admin Setup
- **Patient:** Register any account on `/login` (password: min 6 chars, 1 uppercase & 1 lowercase) or sign in with Google when `GOOGLE_CLIENT_ID` is configured.
- **Doctor / Operator:** Register on `/doctor/login` with a BMDC registration number and clinic affiliation.
- **Admin:** Visit `/admin/login` on first launch to claim the Admin password (locks immediately once claimed), or set `ADMIN_PASSCODE` in your server environment / `.env`.

## Environment Variables (`.env`)
Copy `.env.example` to `.env` and set only what you need:
```env
GEMINI_API_KEY="YOUR_BILLED_GEMINI_API_KEY"
MONGODB_URI="OPTIONAL_MONGODB_ATLAS_URI"
STRIPE_SECRET_KEY="OPTIONAL_STRIPE_SECRET_KEY"
GOOGLE_CLIENT_ID="OPTIONAL_GOOGLE_OAUTH_CLIENT_ID"
VITE_GOOGLE_CLIENT_ID="OPTIONAL_GOOGLE_OAUTH_CLIENT_ID"
IMGBB_API_KEY="OPTIONAL_IMGBB_API_KEY"
ADMIN_PASSCODE="OPTIONAL_ADMIN_SETUP_PASSCODE"
```

## Local Setup
```bash
npm install
npm run dev      # Express API + Vite on http://localhost:3000
npm run build    # Production bundle (dist/ + server.js)
npm start        # Run production server
```

## Vercel Deployment Notes
- `vercel.json` is preconfigured with SPA fallback rewrites so direct refreshes on `/login`, `/patient`, `/doctor`, `/admin`, `/specialists`, `/departments`, and `/assistant` never return 404.
- All images live in `public/images/` so Vite serves them reliably on Vercel and production builds.
- Configure your environment variables in the Vercel / Render project dashboard before deploying live.

## Core API Endpoints
- `GET /api/health` — Service health check & integration readiness flags
- `GET /api/events` — Real-time SSE live sync stream
- `GET /api/departments` — List all clinical departments with live doctor counts
- `GET /api/doctors` — Compound search (`q`, `department`, `city`, `mode`, `minFee`, `maxFee`, `sort`, `page`, `limit`)
- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/google`, `POST /api/auth/logout`, `GET /api/auth/me`
- `GET /api/auth/admin/status`, `POST /api/auth/admin/setup`
- `POST /api/appointments`, `PATCH /api/appointments/:id/status`, `POST /api/appointments/:id/cancel`
- `POST /api/payments/init`, `POST /api/payments/stripe/session`, `POST /api/payments/stripe/verify`, `POST /api/payments/complete`
- `GET /api/analytics/operator`, `GET /api/analytics/admin`
- `POST /api/admin/doctors`, `POST /api/admin/departments`, `PATCH /api/admin/applications/:id`, `PATCH /api/admin/users/:id/role`
- `POST /api/upload/avatar` — Authenticated ImgBB upload proxy
- `POST /api/ai/triage` — Server-side Gemini AI Health Assistant
