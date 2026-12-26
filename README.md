# MediNova — Telehealth & Specialist Booking (Server API)

Backend REST API and real-time sync engine for **MediNova**, built with Node.js, Express, TypeScript, and MongoDB Atlas, deployed serverlessly on Vercel.

## Live Endpoints
- **Production API:** https://medi-nova-server-mgo2.vercel.app
- **Health & Collection Status:** https://medi-nova-server-mgo2.vercel.app/api/health
- **Frontend Repository:** https://github.com/Mohammad-Arifain-200/MediNova-Client-

## Core Capabilities
- **Strict Role-Based Access Control (RBAC):** JWT authentication with HTTP-only cookies and Bearer token support, scoped by `(email, role)` so Patient, Doctor, and Admin sessions remain strictly isolated.
- **Google OAuth & Secure Passwords:** Supports repeat Google sign-in per role, bcrypt password hashing, and first-time admin setup protection.
- **Normalized MongoDB Atlas Architecture:** Automatically maintains **14 dedicated collections** inside the `medinova` database alongside a lightweight sync state anchor for cross-instance consistency on Vercel:
  - `users`, `doctors`, `departments`, `appointments`, `payments`, `prescriptions`, `lab_reports`, `applications`, `tickets`, `testimonials`, `vitals`, `whatsapp_logs`, `reminders`, `settings`
- **AI Triage & Voice/Chat Booking Engine:** Powered by Gemini (`@google/genai`) with automatic Bangla/Banglish ↔ English detection, 18-department clinical fallback, slot reservation, and automatic 2-hour unpaid booking expiration (`sweepExpiredAppointments`) that releases slots automatically.
- **Real-Time Events:** Server-Sent Events (`/api/events`) broadcast live updates for doctors, departments, slots, appointments, payments, tickets, and users.
- **Integrations:** MongoDB Atlas, Google OAuth, Gemini AI, Stripe payments, and ImgBB uploads.

## Tech Stack
- **Runtime:** Node.js (ESM) + Express 4 + TypeScript
- **Database:** MongoDB Atlas via Mongoose 8
- **Auth & Security:** `jsonwebtoken`, `bcryptjs`, `cors`
- **AI & Payments:** `@google/genai`, `stripe`
- **Bundler / Deploy:** `esbuild` → pre-bundled `api/index.js` on Vercel

## Environment Variables
Create a `.env` file (or configure in **Vercel → Project Settings → Environment Variables**):
```env
MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/medinova
JWT_SECRET=your_strong_jwt_secret
GEMINI_API_KEY=your_gemini_api_key
GOOGLE_CLIENT_ID=your_google_oauth_client_id
STRIPE_SECRET_KEY=your_stripe_secret_key
IMGBB_API_KEY=your_imgbb_api_key
ALLOWED_ORIGINS=https://medi-nova-client-1x5n.vercel.app
```

## Local Setup & Commands
```bash
git clone https://github.com/Mohammad-Arifain-200/MediNova-Server.git
cd MediNova-Server
npm install
```

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start dev server with watch mode (`tsx watch server.ts`) |
| `npm start` | Run server directly (`tsx server.ts`) |
| `npm run build` | Type-check server (`tsc --noEmit`) |
| `npx esbuild server.ts --bundle --platform=node --format=esm --packages=external --outfile=api/index.js` | Rebuild pure JS serverless bundle for Vercel |

## Key API Groups
- `GET /api/health` — Database, collection counts, and integration readiness flags
- `GET /api/events` — Real-time SSE stream
- `POST /api/auth/register`, `/api/auth/login`, `/api/auth/google`, `/api/auth/logout`, `GET /api/auth/me`
- `GET /api/doctors`, `GET /api/departments`
- `GET/POST/PATCH /api/appointments` & status/payment/refund routes
- `GET/POST/PATCH/DELETE /api/admin/*` — Admin verification, departments, users, analytics, tickets
- `POST /api/ai/guide`, `POST /api/ai/triage` — Bilingual health guidance & automated booking

## License
© 2026 MediNova. All rights reserved.
