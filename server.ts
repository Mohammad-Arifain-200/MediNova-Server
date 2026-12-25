import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { emitDataChange, subscribeEvents } from './server/events.ts';
import { detectMessageLanguage, runHealthTriage } from './server/gemini.ts';
import {
  type AuthedRequest,
  clearSessionCookie,
  getOptionalUser,
  hashPassword,
  isValidSafeUrl,
  requireAuth,
  requireRole,
  sanitizeString,
  type ServerUserRole,
  setSessionCookie,
  signJwt,
  validatePasswordStrength,
  verifyPassword,
} from './server/security.ts';
import {
  connectMongoIfConfigured,
  getDatabaseStatus,
  syncMongoSnapshotIfStale,
} from './server/mongo.ts';
import {
  aggregateAdminAnalytics,
  aggregateOperatorAnalytics,
  createId,
  flushDbToMongo,
  getDb,
  hasSlotCollision,
  hydrateDbFromMongo,
  type PaymentMethod,
  saveDb,
  type StoredVitalReading,
  sweepExpiredAppointments,
  toPublicUser,
} from './server/store.ts';
import type { ConsultationMode } from './src/types/telehealth.ts';

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';
const isVercel = process.env.VERCEL === '1';

function getAllowedOrigins(): string[] {
  const raw = [
    process.env.CLIENT_URL,
    process.env.APP_URL,
    ...(process.env.CORS_ORIGINS || '').split(','),
    'http://localhost:3000',
    'http://localhost:5173',
  ];
  return Array.from(
    new Set(
      raw
        .map((v) => String(v || '').trim().replace(/\/+$/, ''))
        .filter(Boolean)
    )
  );
}

function isOriginAllowed(origin: string | undefined, allowed: string[]): boolean {
  if (!origin) return true;
  const cleaned = origin.trim().replace(/\/+$/, '');
  if (allowed.includes(cleaned)) return true;
  try {
    const parsed = new URL(cleaned);
    if (
      parsed.protocol === 'https:' &&
      (parsed.hostname.endsWith('.vercel.app') || parsed.hostname.endsWith('.run.app'))
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export async function createApiApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  const allowedOrigins = getAllowedOrigins();

  // CORS + basic security headers for split client/server deployments
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && isOriginAllowed(origin, allowedOrigins)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Requested-With'
      );
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Connect MongoDB Atlas automatically when MONGODB_URI is configured
  const remoteSnapshot = await connectMongoIfConfigured();
  if (remoteSnapshot) {
    hydrateDbFromMongo(remoteSnapshot);
  } else {
    getDb();
    await flushDbToMongo(true);
  }

  // Keep every serverless instance synced with MongoDB Atlas on reads & flush writes before responding
  app.use('/api', async (req, res, next) => {
    if (req.path === '/health' || req.path === '/events') {
      next();
      return;
    }
    const freshSnapshot = await syncMongoSnapshotIfStale();
    if (freshSnapshot) {
      hydrateDbFromMongo(freshSnapshot);
    }
    const method = req.method.toUpperCase();
    if (method === 'POST' || method === 'PATCH' || method === 'PUT' || method === 'DELETE') {
      const originalJson = res.json.bind(res);
      res.json = ((body: unknown) => {
        flushDbToMongo()
          .catch((err) => {
            console.error('Failed to flush DB to MongoDB:', err instanceof Error ? err.message : err);
          })
          .finally(() => {
            originalJson(body);
          });
        return res;
      }) as typeof res.json;
    }
    next();
  });

  // Root status route for split serverless deployments (Vercel)
  if (isVercel) {
    app.get('/', (_req, res) => {
      res.json({
        ok: true,
        service: 'medinova-api',
        health: '/api/health',
        database: getDatabaseStatus(),
      });
    });
  }

  // Health check + live integration readiness (booleans only, never secrets)
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'medinova-api',
      timestamp: new Date().toISOString(),
      database: getDatabaseStatus(),
      integrations: {
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
        googleOAuthConfigured: Boolean(process.env.GOOGLE_CLIENT_ID?.trim()),
        imgbbConfigured: Boolean(process.env.IMGBB_API_KEY?.trim()),
        stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY?.trim()),
      },
    });
  });

  // Real-time Server-Sent Events stream for instant cross-portal sync
  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
    const unsubscribe = subscribeEvents(res);
    req.on('close', () => {
      unsubscribe();
    });
  });

  // ---------------------------------------------------------------------------
  // Public Catalog & Compound Search / Pagination (Challenge 4)
  // ---------------------------------------------------------------------------
  app.get('/api/departments', (_req, res) => {
    const db = getDb();
    const enriched = db.departments.map((dept) => ({
      ...dept,
      doctorCount: db.doctors.filter(
        (d) => d.departmentId === dept.id && !d.suspended
      ).length,
    }));
    res.json({ items: enriched });
  });

  app.get('/api/testimonials', (_req, res) => {
    res.json({ items: getDb().testimonials });
  });

  app.get('/api/doctors', (req, res) => {
    const db = getDb();
    const q = sanitizeString(req.query.q, 120).toLowerCase();
    const department = sanitizeString(req.query.department ?? req.query.departmentId, 80).toLowerCase();
    const city = sanitizeString(req.query.city, 80).toLowerCase();
    const mode = sanitizeString(req.query.mode, 40);
    const minFee = Number(req.query.minFee) || 0;
    const maxFee = Number(req.query.maxFee) || Number.MAX_SAFE_INTEGER;
    const sort = sanitizeString(req.query.sort, 40) || 'rating';
    const includeSuspended = req.query.includeSuspended === 'true' && getOptionalUser(req)?.role === 'admin';
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 12));

    let items = db.doctors.filter((doc) => {
      if (!includeSuspended && doc.suspended) return false;
      if (department && doc.departmentId.toLowerCase() !== department && doc.specialty.toLowerCase() !== department) {
        return false;
      }
      if (city && doc.city.toLowerCase() !== city) return false;
      if (mode && mode !== 'all' && !doc.modes.includes(mode as ConsultationMode)) return false;
      if (doc.fee < minFee || doc.fee > maxFee) return false;
      if (q) {
        const hay = `${doc.name} ${doc.specialty} ${doc.hospital} ${doc.city} ${doc.roleSubtitle}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sort === 'fee-asc' || sort === 'fee-low') items = [...items].sort((a, b) => a.fee - b.fee);
    else if (sort === 'fee-desc' || sort === 'fee-high') items = [...items].sort((a, b) => b.fee - a.fee);
    else if (sort === 'experience') items = [...items].sort((a, b) => b.experienceYears - a.experienceYears);
    else items = [...items].sort((a, b) => b.rating - a.rating);

    const total = items.length;
    const skip = (page - 1) * limit;
    const paged = items.slice(skip, skip + limit);

    res.json({
      items: paged,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  });

  app.get('/api/doctors/:id', (req, res) => {
    const doc = getDb().doctors.find((d) => d.id === req.params.id);
    if (!doc) {
      res.status(404).json({ error: 'Specialist not found.' });
      return;
    }
    res.json({ doctor: doc });
  });

  app.get('/api/slots/:doctorId', (req, res) => {
    const doc = getDb().doctors.find((d) => d.id === req.params.doctorId);
    if (!doc) {
      res.status(404).json({ error: 'Specialist not found.' });
      return;
    }
    res.json({ slots: doc.slots });
  });

  // Public Contact & Support Ticket Submission
  app.post('/api/contact', (req, res) => {
    const name = sanitizeString(req.body?.name, 100);
    const email = sanitizeString(req.body?.email, 160).toLowerCase();
    const subject = sanitizeString(req.body?.subject, 160);
    const message = sanitizeString(req.body?.message, 2000);

    if (!name || !email.includes('@') || !subject || !message) {
      res.status(400).json({ error: 'Please complete all fields with a valid email address.' });
      return;
    }

    const db = getDb();
    const ticket = {
      id: createId('tkt'),
      name,
      email,
      subject,
      message,
      status: 'Open' as const,
      createdAt: new Date().toISOString(),
    };
    db.tickets.unshift(ticket);
    saveDb();
    emitDataChange('tickets', 'New support ticket submitted');

    res.status(201).json({ ticket, message: 'Support ticket submitted successfully.' });
  });

  // ---------------------------------------------------------------------------
  // Authentication & Role-Isolated Sessions (Challenge 3)
  // ---------------------------------------------------------------------------
  app.get('/api/auth/admin/status', (_req, res) => {
    const db = getDb();
    const envManaged = Boolean(process.env.ADMIN_PASSCODE?.trim());
    res.json({
      configured: envManaged || Boolean(db.adminSetupComplete && db.adminPasswordHash),
      envManaged,
    });
  });

  app.post('/api/auth/admin/setup', (req, res) => {
    const db = getDb();
    if (process.env.ADMIN_PASSCODE?.trim()) {
      res.status(403).json({ error: 'Admin password is already managed by server configuration.' });
      return;
    }
    if (db.adminSetupComplete && db.adminPasswordHash) {
      res.status(409).json({ error: 'Admin account has already been set up.' });
      return;
    }

    const name = sanitizeString(req.body?.name, 100) || 'Platform Administrator';
    const email = sanitizeString(req.body?.email, 160).toLowerCase();
    const password = String(req.body?.password || '');

    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'Please provide a valid admin email address.' });
      return;
    }
    const pwdErr = validatePasswordStrength(password);
    if (pwdErr) {
      res.status(400).json({ error: pwdErr });
      return;
    }

    db.adminPasswordHash = hashPassword(password);
    db.adminSetupComplete = true;

    let adminUser = db.users.find((u) => u.role === 'admin');
    if (!adminUser) {
      adminUser = {
        id: createId('adm'),
        name,
        email,
        role: 'admin',
        passwordHash: db.adminPasswordHash,
        savedDoctorIds: [],
        provider: 'email',
        createdAt: new Date().toISOString(),
      };
      db.users.unshift(adminUser);
    } else {
      adminUser.name = name;
      adminUser.email = email;
      adminUser.passwordHash = db.adminPasswordHash;
    }
    saveDb();
    emitDataChange('users', 'Admin account configured');

    const token = signJwt({
      sub: adminUser.id,
      email: adminUser.email,
      name: adminUser.name,
      role: 'admin',
    });
    setSessionCookie(res, token);
    res.status(201).json({ token, user: toPublicUser(adminUser) });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const found = db.users.find((u) => u.id === req.user!.sub);
    if (!found) {
      res.status(401).json({ error: 'Account not found.' });
      return;
    }
    res.json({ user: toPublicUser(found) });
  });

  app.post('/api/auth/register', (req, res) => {
    const db = getDb();
    const roleRaw = sanitizeString(req.body?.role, 20);
    if (roleRaw !== 'patient' && roleRaw !== 'doctor') {
      res.status(403).json({ error: 'Self-registration is only allowed for patient or doctor accounts.' });
      return;
    }
    const role: ServerUserRole = roleRaw;
    const name = sanitizeString(req.body?.name, 100);
    const email = sanitizeString(req.body?.email, 160).toLowerCase();
    const password = String(req.body?.password || '');
    const phone = sanitizeString(req.body?.phone, 40);
    const city = sanitizeString(req.body?.city, 60);
    const ageRaw = Number(req.body?.age);
    const age = Number.isFinite(ageRaw) ? Math.round(ageRaw) : NaN;
    const bmdcReg = sanitizeString(req.body?.bmdcReg, 40);
    const specialty = sanitizeString(req.body?.specialty, 80) || 'General Medicine';
    const hospital = sanitizeString(req.body?.hospital, 140) || 'MediNova Partner Clinic';
    const avatarRaw = sanitizeString(req.body?.avatar, 300);
    const avatar = avatarRaw && isValidSafeUrl(avatarRaw) ? avatarRaw : undefined;

    if (!name) {
      res.status(400).json({ error: 'Full name is required.' });
      return;
    }
    if (!phone || phone.length < 7) {
      res.status(400).json({ error: 'A valid phone number is required.' });
      return;
    }
    if (!Number.isInteger(age) || age < 1 || age > 120) {
      res.status(400).json({ error: 'Please enter a valid age between 1 and 120.' });
      return;
    }
    if (!city) {
      res.status(400).json({ error: 'City is required.' });
      return;
    }
    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'A valid email address is required.' });
      return;
    }
    const pwdErr = validatePasswordStrength(password);
    if (pwdErr) {
      res.status(400).json({ error: pwdErr });
      return;
    }
    if (db.users.some((u) => u.email.toLowerCase() === email && u.role === role)) {
      res.status(409).json({ error: `An account with this email already exists in the ${role} portal.` });
      return;
    }
    if (role === 'doctor' && !bmdcReg) {
      res.status(400).json({ error: 'BMDC registration number is required for doctors.' });
      return;
    }

    const displayName =
      role === 'doctor' && !name.toLowerCase().startsWith('dr.') ? `Dr. ${name}` : name;

    let doctorId: string | undefined;
    if (role === 'doctor') {
      doctorId = createId('dr');
      db.applications.unshift({
        id: createId('app'),
        name: displayName,
        specialty,
        hospital,
        city,
        bmdcReg,
        submittedAt: new Date().toLocaleDateString('en-GB', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        }),
        fee: 1000,
        status: 'Pending',
      });
    }

    const newUser = {
      id: createId(role === 'doctor' ? 'doc' : 'usr'),
      name: displayName,
      email,
      passwordHash: hashPassword(password),
      role,
      phone,
      age,
      city,
      avatar,
      bmdcReg: role === 'doctor' ? bmdcReg : undefined,
      specialty: role === 'doctor' ? specialty : undefined,
      hospital: role === 'doctor' ? hospital : undefined,
      doctorId: role === 'doctor' ? doctorId : undefined,
      savedDoctorIds: [],
      provider: 'email' as const,
      createdAt: new Date().toISOString(),
    };

    db.users.unshift(newUser);
    saveDb();
    emitDataChange(
      role === 'doctor' ? ['users', 'applications'] : 'users',
      `New ${role} account registered`
    );

    const token = signJwt({
      sub: newUser.id,
      email: newUser.email,
      name: newUser.name,
      role: newUser.role,
      doctorId: newUser.doctorId,
    });
    setSessionCookie(res, token);
    res.status(201).json({ token, user: toPublicUser(newUser) });
  });

  app.post('/api/auth/login', (req, res) => {
    const db = getDb();
    const roleRaw = sanitizeString(req.body?.role, 20) as ServerUserRole;
    const email = sanitizeString(req.body?.email, 160).toLowerCase();
    const password = String(req.body?.password || '');

    if (!['patient', 'doctor', 'admin'].includes(roleRaw)) {
      res.status(400).json({ error: 'Invalid portal role.' });
      return;
    }
    if (!email || !email.includes('@') || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    // Special handling for Admin backed by ADMIN_PASSCODE or claimed hash
    if (roleRaw === 'admin') {
      const envPasscode = process.env.ADMIN_PASSCODE?.trim();
      let ok = false;
      if (envPasscode) {
        ok = password === envPasscode;
      } else if (db.adminPasswordHash) {
        ok = verifyPassword(password, db.adminPasswordHash);
      } else {
        res.status(403).json({
          error: 'Admin password has not been configured yet. Please complete first-time setup.',
        });
        return;
      }

      if (!ok) {
        res.status(401).json({ error: 'Invalid admin credentials.' });
        return;
      }

      let adminUser = db.users.find((u) => u.role === 'admin');
      if (!adminUser) {
        adminUser = {
          id: 'adm-env-root',
          name: 'Platform Administrator',
          email,
          role: 'admin',
          savedDoctorIds: [],
          provider: 'email',
          createdAt: new Date().toISOString(),
        };
        db.users.unshift(adminUser);
        saveDb();
      }

      const token = signJwt({
        sub: adminUser.id,
        email: adminUser.email,
        name: adminUser.name,
        role: 'admin',
      });
      setSessionCookie(res, token);
      res.json({ token, user: toPublicUser(adminUser) });
      return;
    }

    const user = db.users.find((u) => u.email.toLowerCase() === email && u.role === roleRaw);
    if (!user || !user.passwordHash) {
      res.status(401).json({ error: 'Invalid email or password for this portal.' });
      return;
    }
    if (user.suspended) {
      res.status(403).json({ error: 'This account is currently suspended. Contact support.' });
      return;
    }
    if (!verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password for this portal.' });
      return;
    }

    const token = signJwt({
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      doctorId: user.doctorId,
    });
    setSessionCookie(res, token);
    res.json({ token, user: toPublicUser(user) });
  });

  app.get('/api/auth/google/config', (_req, res) => {
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim() || process.env.VITE_GOOGLE_CLIENT_ID?.trim() || '';
    res.json({ configured: Boolean(clientId), clientId: clientId || null });
  });

  app.post('/api/auth/google', async (req, res) => {
    const roleRaw = sanitizeString(req.body?.role, 20);
    if (roleRaw !== 'patient' && roleRaw !== 'doctor') {
      res.status(403).json({ error: 'Google sign-in is only enabled for Patient and Doctor portals.' });
      return;
    }

    const googleClientId =
      process.env.GOOGLE_CLIENT_ID?.trim() || process.env.VITE_GOOGLE_CLIENT_ID?.trim() || '';
    if (!googleClientId) {
      res.status(503).json({
        error:
          'Google Sign-In is not configured yet. Please add GOOGLE_CLIENT_ID in Settings > Secrets, or register/sign in with email and password.',
      });
      return;
    }

    const credential = sanitizeString(req.body?.credential, 4096);
    const accessToken = sanitizeString(req.body?.accessToken, 4096);
    if (!credential && !accessToken) {
      res.status(400).json({ error: 'Missing Google authentication token.' });
      return;
    }

    try {
      let verifiedEmail = '';
      let verifiedName = '';
      let verifiedPicture: string | undefined;

      if (credential) {
        const verifyRes = await fetch(
          `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`
        );
        if (!verifyRes.ok) {
          res.status(401).json({ error: 'Google credential could not be verified.' });
          return;
        }
        const claims = (await verifyRes.json()) as {
          aud?: string;
          email?: string;
          email_verified?: string;
          name?: string;
          picture?: string;
        };
        if (claims.aud !== googleClientId || claims.email_verified !== 'true' || !claims.email) {
          res.status(401).json({ error: 'Invalid or unverified Google account token.' });
          return;
        }
        verifiedEmail = claims.email.toLowerCase();
        verifiedName = sanitizeString(claims.name, 100) || verifiedEmail.split('@')[0];
        verifiedPicture = claims.picture;
      } else {
        const tokenInfoRes = await fetch(
          `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`
        );
        if (!tokenInfoRes.ok) {
          res.status(401).json({ error: 'Google access token could not be verified.' });
          return;
        }
        const tokenInfo = (await tokenInfoRes.json()) as {
          aud?: string;
          azp?: string;
        };
        if (tokenInfo.aud !== googleClientId && tokenInfo.azp !== googleClientId) {
          res.status(401).json({ error: 'Google token audience mismatch.' });
          return;
        }
        const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!profileRes.ok) {
          res.status(401).json({ error: 'Unable to fetch Google account profile.' });
          return;
        }
        const profile = (await profileRes.json()) as {
          email?: string;
          email_verified?: boolean;
          name?: string;
          picture?: string;
        };
        if (!profile.email || profile.email_verified !== true) {
          res.status(401).json({ error: 'Unverified Google email address.' });
          return;
        }
        verifiedEmail = profile.email.toLowerCase();
        verifiedName = sanitizeString(profile.name, 100) || verifiedEmail.split('@')[0];
        verifiedPicture = profile.picture;
      }

      const db = getDb();
      const role: ServerUserRole = roleRaw;
      const email = verifiedEmail;
      const name = verifiedName;
      const claims = { picture: verifiedPicture };

      let user = db.users.find((u) => u.email.toLowerCase() === email && u.role === role);
      if (user?.suspended) {
        res.status(403).json({ error: 'This account is currently suspended. Contact support.' });
        return;
      }
      if (!user) {
        const displayName =
          role === 'doctor' && !name.toLowerCase().startsWith('dr.') ? `Dr. ${name}` : name;
        let newDoctorId: string | undefined;
        let newBmdcReg: string | undefined;
        if (role === 'doctor') {
          newDoctorId = createId('dr');
          newBmdcReg = `PENDING-${Date.now().toString().slice(-5)}`;
          db.applications.unshift({
            id: createId('app'),
            name: displayName,
            specialty: 'General Medicine',
            hospital: 'MediNova Partner Clinic',
            city: 'Dhaka',
            bmdcReg: newBmdcReg,
            submittedAt: new Date().toLocaleDateString('en-GB', {
              day: '2-digit',
              month: 'short',
              year: 'numeric',
            }),
            fee: 1000,
            status: 'Pending',
          });
        }
        user = {
          id: createId(role === 'doctor' ? 'doc' : 'usr'),
          name: displayName,
          email,
          role,
          city: 'Dhaka',
          avatar: claims.picture && isValidSafeUrl(claims.picture) ? claims.picture : undefined,
          doctorId: newDoctorId,
          bmdcReg: newBmdcReg,
          specialty: role === 'doctor' ? 'General Medicine' : undefined,
          hospital: role === 'doctor' ? 'MediNova Partner Clinic' : undefined,
          savedDoctorIds: [],
          provider: 'google',
          createdAt: new Date().toISOString(),
        };
        db.users.unshift(user);
        saveDb();
        emitDataChange(
          role === 'doctor' ? ['users', 'applications'] : 'users',
          'New Google account registered'
        );
      }

      const token = signJwt({
        sub: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        doctorId: user.doctorId,
      });
      setSessionCookie(res, token);
      res.json({ token, user: toPublicUser(user) });
    } catch {
      res.status(502).json({ error: 'Unable to verify Google Sign-In right now. Please try again.' });
    }
  });

  app.post('/api/auth/logout', (_req, res) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // Profile & Wishlist
  // ---------------------------------------------------------------------------
  app.patch('/api/profile', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const user = db.users.find((u) => u.id === req.user!.sub);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    if (req.body?.name) user.name = sanitizeString(req.body.name, 100);
    if (req.body?.phone !== undefined) user.phone = sanitizeString(req.body.phone, 40);
    if (req.body?.city !== undefined) user.city = sanitizeString(req.body.city, 80);
    if (req.body?.bio !== undefined) user.bio = sanitizeString(req.body.bio, 500);
    if (req.body?.bloodGroup !== undefined) user.bloodGroup = sanitizeString(req.body.bloodGroup, 16);
    if (req.body?.allergies !== undefined) user.allergies = sanitizeString(req.body.allergies, 200);
    if (req.body?.medicineRemindersEnabled !== undefined) {
      user.medicineRemindersEnabled = Boolean(req.body.medicineRemindersEnabled);
    }
    if (req.body?.avatar) {
      const candidate = sanitizeString(req.body.avatar, 350);
      if (!isValidSafeUrl(candidate)) {
        res.status(400).json({ error: 'Avatar URL must use http://, https://, or a local path.' });
        return;
      }
      user.avatar = candidate;
    }

    if (user.role === 'doctor' && user.doctorId) {
      const linkedDoc = db.doctors.find((d) => d.id === user.doctorId);
      if (linkedDoc) {
        if (req.body?.name) linkedDoc.name = user.name;
        if (req.body?.city !== undefined && String(req.body.city).trim()) {
          linkedDoc.city = sanitizeString(req.body.city, 80);
        }
        if (req.body?.hospital !== undefined && String(req.body.hospital).trim()) {
          linkedDoc.hospital = sanitizeString(req.body.hospital, 140);
          user.hospital = linkedDoc.hospital;
        }
        if (req.body?.bio !== undefined) {
          linkedDoc.about = sanitizeString(req.body.bio, 800);
        }
        if (req.body?.departmentId) {
          const dept = db.departments.find((d) => d.id === sanitizeString(req.body.departmentId, 80));
          if (dept) {
            linkedDoc.departmentId = dept.id;
            linkedDoc.specialty = dept.name;
            user.specialty = dept.name;
          }
        }
        const parsedFee = Number(req.body?.fee);
        if (Number.isFinite(parsedFee) && parsedFee >= 100 && parsedFee <= 50000) {
          linkedDoc.fee = parsedFee;
        }
        const parsedExp = Number(req.body?.experienceYears);
        if (Number.isFinite(parsedExp) && parsedExp >= 0 && parsedExp <= 80) {
          linkedDoc.experienceYears = parsedExp;
        }
      }
    }

    saveDb();
    emitDataChange(user.role === 'doctor' ? ['users', 'doctors', 'departments'] : 'users', 'Profile updated');
    res.json({ user: toPublicUser(user) });
  });

  // Server-side ImgBB Avatar Upload Proxy (keeps IMGBB_API_KEY strictly on server)
  app.post('/api/upload/avatar', requireAuth, async (req: AuthedRequest, res) => {
    const imgbbKey = process.env.IMGBB_API_KEY?.trim();
    if (!imgbbKey) {
      res.status(503).json({
        error:
          'Avatar upload requires IMGBB_API_KEY in Settings > Secrets. You can paste a public https:// image URL instead.',
      });
      return;
    }

    const imageBase64 = sanitizeString(req.body?.imageBase64, 6_000_000);
    if (!imageBase64) {
      res.status(400).json({ error: 'No image data provided.' });
      return;
    }

    try {
      const form = new URLSearchParams();
      form.set('image', imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, ''));
      const upstream = await fetch(`https://api.imgbb.com/1/upload?key=${encodeURIComponent(imgbbKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      });
      const json = (await upstream.json()) as { data?: { url?: string }; error?: { message?: string } };
      if (!upstream.ok || !json?.data?.url) {
        res.status(502).json({ error: json?.error?.message || 'ImgBB upload failed.' });
        return;
      }
      res.json({ url: json.data.url });
    } catch {
      res.status(502).json({ error: 'Unable to reach ImgBB right now.' });
    }
  });

  app.post('/api/profile/saved-doctors/:doctorId', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const user = db.users.find((u) => u.id === req.user!.sub);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const doctorId = String(
      Array.isArray(req.params.doctorId) ? req.params.doctorId[0] : req.params.doctorId
    );
    if (!db.doctors.some((d) => d.id === doctorId)) {
      res.status(404).json({ error: 'Specialist not found.' });
      return;
    }
    if (user.savedDoctorIds.includes(doctorId)) {
      user.savedDoctorIds = user.savedDoctorIds.filter((id) => id !== doctorId);
    } else {
      user.savedDoctorIds.push(doctorId);
    }
    saveDb();
    emitDataChange('users', 'Saved doctors updated');
    res.json({ savedDoctorIds: user.savedDoctorIds });
  });

  // ---------------------------------------------------------------------------
  // Slots Management (Challenge 2 — Overlap / Collision Prevention)
  // ---------------------------------------------------------------------------
  app.post('/api/slots', requireRole('doctor', 'admin'), (req: AuthedRequest, res) => {
    const db = getDb();
    const targetDoctorId =
      req.user!.role === 'admin'
        ? sanitizeString(req.body?.doctorId, 80) || db.doctors[0]?.id
        : req.user!.doctorId || db.doctors[0]?.id;

    const doctor = db.doctors.find((d) => d.id === targetDoctorId);
    if (!doctor) {
      res.status(404).json({ error: 'Doctor profile not found.' });
      return;
    }

    const day = sanitizeString(req.body?.day, 20) || 'Today';
    const date = sanitizeString(req.body?.date, 30);
    const time = sanitizeString(req.body?.time, 20);
    const modeRaw = sanitizeString(req.body?.mode, 30);
    const mode: ConsultationMode = modeRaw === 'In-Person' ? 'In-Person' : 'Online Video';
    const fee = Number(req.body?.fee);

    if (!date || !time) {
      res.status(400).json({ error: 'Date and time are required.' });
      return;
    }
    if (hasSlotCollision(doctor.slots, date, time)) {
      res.status(409).json({
        error: `Slot collision detected: another slot already exists near ${time} on ${date}.`,
      });
      return;
    }

    if (Number.isFinite(fee) && fee >= 100 && fee <= 50000) {
      doctor.fee = fee;
    }

    const newSlot = {
      id: createId('slot'),
      day,
      date,
      time,
      mode,
      available: true,
    };
    doctor.slots.push(newSlot);
    saveDb();
    emitDataChange(['slots', 'doctors'], 'Slot added');

    res.status(201).json({ slot: newSlot, slots: doctor.slots });
  });

  app.patch('/api/slots/:doctorId/:slotId', requireRole('doctor', 'admin'), (req: AuthedRequest, res) => {
    const db = getDb();
    const targetDoctorId =
      req.user!.role === 'admin'
        ? req.params.doctorId
        : req.user!.doctorId || db.doctors[0]?.id;
    const doctor = db.doctors.find((d) => d.id === targetDoctorId);
    if (!doctor) {
      res.status(404).json({ error: 'Doctor not found.' });
      return;
    }
    const slot = doctor.slots.find((s) => s.id === req.params.slotId);
    if (!slot) {
      res.status(404).json({ error: 'Slot not found.' });
      return;
    }
    const nextDate = sanitizeString(req.body?.date, 30) || slot.date;
    const nextTime = sanitizeString(req.body?.time, 20) || slot.time;
    const nextDay = sanitizeString(req.body?.day, 20) || slot.day;
    const nextMode: ConsultationMode =
      req.body?.mode === 'In-Person'
        ? 'In-Person'
        : req.body?.mode === 'Online Video'
        ? 'Online Video'
        : slot.mode;

    if (hasSlotCollision(doctor.slots, nextDate, nextTime, slot.id)) {
      res.status(409).json({
        error: `Slot collision detected: another slot already exists near ${nextTime} on ${nextDate}.`,
      });
      return;
    }

    slot.day = nextDay;
    slot.date = nextDate;
    slot.time = nextTime;
    slot.mode = nextMode;
    if (typeof req.body?.available === 'boolean') slot.available = req.body.available;

    const fee = Number(req.body?.fee);
    if (Number.isFinite(fee) && fee >= 100 && fee <= 50000) {
      doctor.fee = fee;
    }

    saveDb();
    emitDataChange(['slots', 'doctors'], 'Slot updated');
    res.json({ slot, slots: doctor.slots });
  });

  app.delete('/api/slots/:doctorId/:slotId', requireRole('doctor', 'admin'), (req: AuthedRequest, res) => {
    const db = getDb();
    const targetDoctorId =
      req.user!.role === 'admin'
        ? req.params.doctorId
        : req.user!.doctorId || db.doctors[0]?.id;
    const doctor = db.doctors.find((d) => d.id === targetDoctorId);
    if (!doctor) {
      res.status(404).json({ error: 'Doctor not found.' });
      return;
    }
    doctor.slots = doctor.slots.filter((s) => s.id !== req.params.slotId);
    saveDb();
    emitDataChange(['slots', 'doctors'], 'Slot removed');
    res.json({ slots: doctor.slots });
  });

  // ---------------------------------------------------------------------------
  // Appointments & Double-Booking Collision Prevention (Challenge 2)
  // ---------------------------------------------------------------------------
  app.get('/api/appointments', requireAuth, (req: AuthedRequest, res) => {
    sweepExpiredAppointments();
    const db = getDb();
    const user = req.user!;
    let list = db.appointments;
    if (user.role === 'patient') {
      list = list.filter((a) => !a.patientId || a.patientId === user.sub);
    } else if (user.role === 'doctor') {
      const linkedDoctor = user.doctorId
        ? db.doctors.find((d) => d.id === user.doctorId)
        : undefined;
      list = linkedDoctor ? list.filter((a) => a.doctorId === linkedDoctor.id) : [];
    }
    res.json({ items: list });
  });

  app.post('/api/appointments', requireRole('patient'), (req: AuthedRequest, res) => {
    sweepExpiredAppointments();
    const db = getDb();
    const doctorId = sanitizeString(req.body?.doctorId, 80);
    const date = sanitizeString(req.body?.date, 40);
    const time = sanitizeString(req.body?.time, 30);
    const modeRaw = sanitizeString(req.body?.mode, 30);
    const mode: ConsultationMode = modeRaw === 'In-Person' ? 'In-Person' : 'Online Video';
    const reason = sanitizeString(req.body?.reason, 500) || 'General specialist consultation';

    const doctor = db.doctors.find((d) => d.id === doctorId && !d.suspended);
    if (!doctor) {
      res.status(404).json({ error: 'Selected specialist is unavailable.' });
      return;
    }
    if (!date || !time) {
      res.status(400).json({ error: 'Please select a valid date and time slot.' });
      return;
    }

    // Challenge 2: Double-booking prevention
    const collided = db.appointments.some(
      (a) =>
        a.doctorId === doctor.id &&
        a.date.toLowerCase() === date.toLowerCase() &&
        a.time.toLowerCase() === time.toLowerCase() &&
        a.status !== 'Cancelled'
    );
    if (collided) {
      res.status(409).json({
        error: 'This time slot has already been booked. Please pick another available slot.',
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const isOnline = mode === 'Online Video';
    const tokenNumber = `MN-2026-${Math.floor(1000 + Math.random() * 8999)}`;
    const patient = db.users.find((u) => u.id === req.user!.sub);
    const newApt = {
      id: createId('apt'),
      doctorId: doctor.id,
      doctorName: doctor.name,
      specialty: doctor.specialty,
      doctorAvatar: doctor.avatar,
      hospital: doctor.hospital,
      city: doctor.city,
      date,
      time,
      mode,
      status: 'Upcoming' as const,
      fee: doctor.fee,
      reason,
      tokenNumber,
      patientId: req.user!.sub,
      patientName: patient?.name || req.user!.name,
      paymentStatus: 'Unpaid' as const,
      createdAt: nowIso,
      bookedViaAi: false,
      bookingRef: tokenNumber,
    };

    db.appointments.unshift(newApt);
    db.whatsappLogs.unshift({
      id: createId('wa'),
      patientId: req.user!.sub,
      phone: patient?.phone || '',
      category: 'appointment',
      message: isOnline
        ? `MediNova: Online appointment reserved with ${doctor.name} (${doctor.specialty}) on ${date} at ${time}. Booking ID: ${tokenNumber}. Complete immediate payment of ৳${doctor.fee.toLocaleString()} to confirm. Missed consultations qualify for a 60% refund.`
        : `MediNova: In-Person chamber appointment reserved with ${doctor.name} (${doctor.specialty}) at ${doctor.hospital}, ${doctor.city} on ${date} at ${time}. Booking ID: ${tokenNumber}. Complete immediate payment of ৳${doctor.fee.toLocaleString()} to confirm. Missed consultations qualify for a 60% refund.`,
      createdAt: nowIso,
    });
    saveDb();
    emitDataChange(['appointments', 'slots', 'doctors'], 'New appointment booked');
    res.status(201).json({ appointment: newApt });
  });

  app.patch('/api/appointments/:id/status', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const apt = db.appointments.find((a) => a.id === req.params.id);
    if (!apt) {
      res.status(404).json({ error: 'Appointment not found.' });
      return;
    }

    const nextStatus = sanitizeString(req.body?.status, 30);
    if (!['Upcoming', 'In Consultation', 'Completed', 'Cancelled', 'Missed'].includes(nextStatus)) {
      res.status(400).json({ error: 'Invalid appointment status.' });
      return;
    }

    if (req.user!.role === 'patient') {
      if (apt.patientId && apt.patientId !== req.user!.sub) {
        res.status(403).json({ error: 'You cannot modify another patient’s appointment.' });
        return;
      }
      if (nextStatus !== 'Cancelled' && nextStatus !== 'Missed') {
        res.status(403).json({ error: 'Patients can only cancel or request a missed-visit refund.' });
        return;
      }
    } else if (req.user!.role === 'doctor') {
      if (!req.user!.doctorId || apt.doctorId !== req.user!.doctorId) {
        res.status(403).json({ error: 'You can only update appointments assigned to you.' });
        return;
      }
    }

    apt.status = nextStatus as typeof apt.status;
    if (nextStatus === 'Cancelled' && apt.paymentStatus === 'Paid') {
      apt.paymentStatus = 'Refunded';
      apt.refundAmount = apt.fee;
      apt.refundReason =
        apt.mode === 'In-Person'
          ? 'Offline appointment cancelled after payment — full refund issued.'
          : 'Appointment cancelled — refund issued.';
      for (const p of db.payments) {
        if (p.appointmentId === apt.id && p.status === 'Paid') {
          p.status = 'Refunded';
          p.refundAmount = apt.fee;
        }
      }
    } else if (nextStatus === 'Missed' && apt.paymentStatus === 'Paid') {
      const refund = Math.round(apt.fee * 0.6);
      apt.paymentStatus = 'Partial Refund';
      apt.refundAmount = refund;
      apt.refundReason = 'Missed doctor consultation — 60% refund issued.';
      for (const p of db.payments) {
        if (p.appointmentId === apt.id && p.status === 'Paid') {
          p.status = 'Partial Refund';
          p.refundAmount = refund;
        }
      }
    }
    if (req.user!.role === 'admin' && typeof req.body?.paymentStatus === 'string') {
      const nextPay = sanitizeString(req.body.paymentStatus, 24);
      if (['Paid', 'Unpaid', 'Refunded', 'Partial Refund'].includes(nextPay)) {
        apt.paymentStatus = nextPay as typeof apt.paymentStatus;
      }
    }
    if (typeof req.body?.notes === 'string') {
      apt.notes = sanitizeString(req.body.notes, 1000);
    }
    saveDb();
    emitDataChange(['appointments', 'payments', 'doctors'], 'Appointment updated');
    res.json({ appointment: apt });
  });

  app.post('/api/appointments/:id/miss-refund', requireRole('patient'), (req: AuthedRequest, res) => {
    const db = getDb();
    const apt = db.appointments.find((a) => a.id === req.params.id);
    if (!apt) {
      res.status(404).json({ error: 'Appointment not found.' });
      return;
    }
    if (apt.patientId && apt.patientId !== req.user!.sub) {
      res.status(403).json({ error: 'You cannot modify another patient’s appointment.' });
      return;
    }
    if (apt.paymentStatus !== 'Paid') {
      res.status(400).json({ error: 'Only paid appointments are eligible for the 60% missed-consultation refund.' });
      return;
    }
    if (apt.status === 'Completed' || apt.status === 'Cancelled' || apt.status === 'Missed') {
      res.status(409).json({ error: 'This appointment is no longer eligible for a missed-visit refund.' });
      return;
    }

    const allowedMethods = ['bKash', 'Nagad', 'Rocket', 'Bank Card', 'Stripe'];
    const rawMethod = sanitizeString(req.body?.refundMethod, 30);
    const refundMethod = allowedMethods.includes(rawMethod) ? rawMethod : 'bKash';
    const refundAccount = sanitizeString(req.body?.refundAccount, 80);
    const customReason = sanitizeString(req.body?.reason, 240);

    const refundAmount = Math.round(apt.fee * 0.6);
    apt.status = 'Missed';
    apt.paymentStatus = 'Partial Refund';
    apt.refundAmount = refundAmount;
    apt.refundMethod = refundMethod;
    if (refundAccount) apt.refundAccount = refundAccount;
    apt.refundReason = customReason
      ? `Missed visit (60% refund via ${refundMethod}): ${customReason}`
      : `Missed doctor consultation — 60% refund claimed via ${refundMethod}${refundAccount ? ` (${refundAccount})` : ''}.`;

    for (const p of db.payments) {
      if (p.appointmentId === apt.id && p.status === 'Paid') {
        p.status = 'Partial Refund';
        p.refundAmount = refundAmount;
        p.refundMethod = refundMethod;
        if (refundAccount) p.refundAccount = refundAccount;
      }
    }
    const patient = db.users.find((u) => u.id === req.user!.sub);
    db.whatsappLogs.unshift({
      id: createId('wa'),
      patientId: req.user!.sub,
      phone: patient?.phone || refundAccount || '',
      category: 'payment-reminder',
      message: `MediNova 60% Refund Claimed: Booking ID ${apt.tokenNumber} (${apt.doctorName}) marked as missed consultation. Refund of ৳${refundAmount.toLocaleString()} will be sent to ${refundMethod}${refundAccount ? ` (${refundAccount})` : ''} within 24–48 hours.`,
      createdAt: new Date().toISOString(),
    });
    saveDb();
    emitDataChange(['appointments', 'payments'], '60% missed consultation refund claimed');
    res.json({ appointment: apt, refundAmount, refundMethod, refundAccount });
  });

  // ---------------------------------------------------------------------------
  // Prescriptions & Lab Reports
  // ---------------------------------------------------------------------------
  app.get('/api/prescriptions', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const list =
      req.user!.role === 'patient'
        ? db.prescriptions.filter((rx) => !rx.patientId || rx.patientId === req.user!.sub)
        : db.prescriptions;
    res.json({ items: list });
  });

  app.post('/api/prescriptions', requireRole('doctor'), (req: AuthedRequest, res) => {
    const db = getDb();
    const appointmentId = sanitizeString(req.body?.appointmentId, 100) || undefined;
    const matchedApt = appointmentId
      ? db.appointments.find((a) => a.id === appointmentId)
      : undefined;
    const patientId =
      sanitizeString(req.body?.patientId, 100) || matchedApt?.patientId || undefined;
    const patientName =
      sanitizeString(req.body?.patientName, 100) || matchedApt?.patientName || 'Patient';
    const diagnosis = sanitizeString(req.body?.diagnosis, 200) || 'Consultation Note';
    const advice = sanitizeString(req.body?.advice, 1000);
    const doctor = db.doctors.find((d) => d.id === req.user!.doctorId) || db.doctors[0];

    const rx = {
      id: createId('rx'),
      patientId,
      doctorName: req.user!.name || doctor.name,
      specialty: doctor.specialty,
      date: new Date().toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }),
      diagnosis,
      medications: Array.isArray(req.body?.medications) && req.body.medications.length > 0
        ? req.body.medications.slice(0, 10).map((m: Record<string, unknown>) => ({
            name: sanitizeString(m.name, 120) || 'Prescribed medicine',
            dosage: sanitizeString(m.dosage, 120) || 'As directed',
            duration: sanitizeString(m.duration, 60) || '7 days',
            note: sanitizeString(m.note, 200),
          }))
        : [
            {
              name: 'Follow consultation advice',
              dosage: 'As noted by physician',
              duration: 'Until follow-up',
              note: advice.slice(0, 160),
            },
          ],
      advice,
      patientName,
    };

    db.prescriptions.unshift(rx);
    saveDb();
    emitDataChange(['prescriptions', 'appointments'], 'Prescription saved');
    res.status(201).json({ prescription: rx });
  });

  app.get('/api/lab-reports', requireAuth, (_req, res) => {
    res.json({ items: getDb().labReports });
  });

  // ---------------------------------------------------------------------------
  // Stripe Payment Flow (Live Checkout when STRIPE_SECRET_KEY set, Sandbox otherwise)
  // ---------------------------------------------------------------------------
  app.get('/api/payments', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const list =
      req.user!.role === 'admin'
        ? db.payments
        : req.user!.role === 'doctor'
        ? req.user!.doctorId
          ? db.payments.filter((p) => p.doctorId === req.user!.doctorId)
          : []
        : db.payments.filter((p) => p.patientId === req.user!.sub);
    res.json({ items: list });
  });

  app.post('/api/payments/init', requireRole('patient'), (req: AuthedRequest, res) => {
    sweepExpiredAppointments();
    const db = getDb();
    const appointmentId = sanitizeString(req.body?.appointmentId, 80);
    const methodRaw = sanitizeString(req.body?.method, 30);
    const allowedMethods: PaymentMethod[] = ['Stripe', 'bKash', 'Nagad', 'Rocket', 'Bank Card'];
    const method: PaymentMethod = allowedMethods.includes(methodRaw as PaymentMethod)
      ? (methodRaw as PaymentMethod)
      : 'Stripe';
    const bankName = sanitizeString(req.body?.bankName, 80) || undefined;
    const accountLast4Raw = sanitizeString(req.body?.accountLast4, 4).replace(/[^\d]/g, '');
    const accountLast4 = accountLast4Raw ? accountLast4Raw.slice(-4) : undefined;

    const apt = db.appointments.find((a) => a.id === appointmentId);
    if (!apt) {
      res.status(404).json({ error: 'Appointment not found for payment.' });
      return;
    }
    if (apt.patientId && apt.patientId !== req.user!.sub) {
      res.status(403).json({ error: 'You can only pay for your own appointments.' });
      return;
    }
    if (apt.status === 'Cancelled') {
      res.status(409).json({ error: 'This appointment was cancelled and can no longer be paid.' });
      return;
    }

    const prefixMap: Record<PaymentMethod, string> = {
      Stripe: 'STR',
      bKash: 'BK',
      Nagad: 'NG',
      Rocket: 'RK',
      'Bank Card': 'BC',
    };
    const txnId = `${prefixMap[method]}-MN-${Date.now().toString().slice(-6)}`;
    const stripeConfigured = Boolean(process.env.STRIPE_SECRET_KEY?.trim());
    const payment = {
      id: createId('pay'),
      txnId,
      bookingRef: apt.tokenNumber,
      appointmentId: apt.id,
      patientId: req.user!.sub,
      patientName: req.user!.name,
      doctorId: apt.doctorId,
      doctorName: apt.doctorName,
      amount: apt.fee,
      currency: 'BDT' as const,
      method,
      bankName,
      accountLast4,
      status: 'Pending' as const,
      createdAt: new Date().toISOString(),
    };
    db.payments.unshift(payment);
    saveDb();
    emitDataChange('payments', 'Payment session initiated');

    res.status(201).json({
      payment,
      stripeConfigured: method === 'Stripe' && stripeConfigured,
      gateway: method,
    });
  });

  app.post('/api/payments/stripe/session', requireRole('patient'), async (req: AuthedRequest, res) => {
    const stripeSecret = process.env.STRIPE_SECRET_KEY?.trim();
    if (!stripeSecret) {
      res.status(503).json({
        error:
          'Stripe live checkout requires STRIPE_SECRET_KEY in Settings > Secrets. Use Stripe Sandbox below to test the booking flow.',
      });
      return;
    }

    const db = getDb();
    const paymentId = sanitizeString(req.body?.paymentId, 80);
    const payment = db.payments.find((p) => p.id === paymentId);
    if (!payment) {
      res.status(404).json({ error: 'Payment session not found.' });
      return;
    }
    if (payment.patientId !== req.user!.sub) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    if (payment.status === 'Paid') {
      res.status(409).json({ error: 'This appointment is already paid.' });
      return;
    }

    let baseUrl = '';
    const originHeader =
      typeof req.headers.origin === 'string' && isOriginAllowed(req.headers.origin, allowedOrigins)
        ? req.headers.origin.trim()
        : '';
    const configuredUrl =
      process.env.CLIENT_URL?.trim() || originHeader || process.env.APP_URL?.trim();
    if (configuredUrl) {
      try {
        const parsed = new URL(configuredUrl);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          baseUrl = parsed.origin;
        }
      } catch {
        // fall through to host header check
      }
    }
    if (!baseUrl) {
      const rawHost = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
      if (/^[a-zA-Z0-9.-]+(:\d+)?$/.test(rawHost)) {
        const proto = req.headers['x-forwarded-proto'] === 'https' || req.protocol === 'https' ? 'https' : 'http';
        baseUrl = `${proto}://${rawHost}`;
      } else {
        res.status(400).json({ error: 'Unable to determine valid callback URL for Stripe.' });
        return;
      }
    }

    try {
      const params = new URLSearchParams();
      params.set('mode', 'payment');
      params.set('success_url', `${baseUrl}/patient?stripe_payment=success&session_id={CHECKOUT_SESSION_ID}`);
      params.set('cancel_url', `${baseUrl}/patient?stripe_payment=cancelled`);
      params.set('customer_email', req.user!.email);
      params.set('client_reference_id', payment.id);
      params.set('line_items[0][quantity]', '1');
      params.set('line_items[0][price_data][currency]', 'bdt');
      params.set('line_items[0][price_data][unit_amount]', String(Math.round(payment.amount * 100)));
      params.set('line_items[0][price_data][product_data][name]', `Consultation with ${payment.doctorName}`);
      params.set('line_items[0][price_data][product_data][description]', `Booking Ref: ${payment.bookingRef}`);
      params.set('metadata[paymentId]', payment.id);
      params.set('metadata[appointmentId]', payment.appointmentId);

      const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${stripeSecret}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params.toString(),
      });
      const session = (await stripeRes.json()) as { id?: string; url?: string; error?: { message?: string } };
      if (!stripeRes.ok || !session.url) {
        res.status(502).json({ error: session.error?.message || 'Unable to create Stripe checkout session.' });
        return;
      }
      res.json({ sessionId: session.id, url: session.url });
    } catch {
      res.status(502).json({ error: 'Unable to reach Stripe right now.' });
    }
  });

  app.post('/api/payments/stripe/verify', requireRole('patient'), async (req: AuthedRequest, res) => {
    const stripeSecret = process.env.STRIPE_SECRET_KEY?.trim();
    if (!stripeSecret) {
      res.status(503).json({ error: 'Stripe is not configured on the server.' });
      return;
    }
    const sessionId = sanitizeString(req.body?.sessionId, 160);
    if (!sessionId || !/^cs_[a-zA-Z0-9_]+$/.test(sessionId)) {
      res.status(400).json({ error: 'Invalid Stripe session ID.' });
      return;
    }
    try {
      const stripeRes = await fetch(
        `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`,
        {
          headers: { Authorization: `Bearer ${stripeSecret}` },
        }
      );
      const session = (await stripeRes.json()) as {
        payment_status?: string;
        metadata?: { paymentId?: string };
        client_reference_id?: string;
        error?: { message?: string };
      };
      if (!stripeRes.ok) {
        res.status(502).json({ error: session.error?.message || 'Unable to verify Stripe session.' });
        return;
      }
      const paymentId = session.metadata?.paymentId || session.client_reference_id;
      const db = getDb();
      const payment = db.payments.find((p) => p.id === paymentId);
      if (!payment || payment.patientId !== req.user!.sub) {
        res.status(404).json({ error: 'Matching payment record not found.' });
        return;
      }
      const apt = db.appointments.find((a) => a.id === payment.appointmentId);
      if (session.payment_status === 'paid') {
        payment.status = 'Paid';
        if (apt) {
          apt.paymentStatus = 'Paid';
          apt.txnId = payment.txnId;
        }
        saveDb();
        emitDataChange(['payments', 'appointments'], 'Stripe payment verified');
      }
      res.json({ payment, appointment: apt ?? null, paid: session.payment_status === 'paid' });
    } catch {
      res.status(502).json({ error: 'Unable to verify Stripe payment right now.' });
    }
  });

  app.post('/api/payments/complete', requireRole('patient'), (req: AuthedRequest, res) => {
    sweepExpiredAppointments();
    const db = getDb();
    const paymentId = sanitizeString(req.body?.paymentId, 80);
    const outcome = sanitizeString(req.body?.outcome, 20);
    const payment = db.payments.find((p) => p.id === paymentId);
    if (!payment) {
      res.status(404).json({ error: 'Payment session not found.' });
      return;
    }
    if (payment.patientId !== req.user!.sub) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    if (
      outcome === 'success' &&
      payment.method === 'Stripe' &&
      Boolean(process.env.STRIPE_SECRET_KEY?.trim())
    ) {
      res.status(403).json({
        error: 'Live Stripe mode is active. Please complete checkout via Stripe.',
      });
      return;
    }

    const methodRaw = sanitizeString(req.body?.method, 30);
    const allowedMethods: PaymentMethod[] = ['Stripe', 'bKash', 'Nagad', 'Rocket', 'Bank Card'];
    if (methodRaw && allowedMethods.includes(methodRaw as PaymentMethod)) {
      payment.method = methodRaw as PaymentMethod;
    }
    if (req.body?.bankName) {
      payment.bankName = sanitizeString(req.body.bankName, 80) || undefined;
    }
    if (req.body?.accountLast4) {
      const last4 = sanitizeString(req.body.accountLast4, 4).replace(/[^\d]/g, '').slice(-4);
      if (last4) payment.accountLast4 = last4;
    }

    const apt = db.appointments.find((a) => a.id === payment.appointmentId);
    if (apt && apt.status === 'Cancelled' && outcome === 'success') {
      res.status(409).json({ error: 'Appointment was cancelled before payment completed.' });
      return;
    }

    if (outcome === 'success') {
      payment.status = 'Paid';
      if (apt) {
        apt.paymentStatus = 'Paid';
        apt.txnId = payment.txnId;
        apt.paymentDeadlineAt = undefined;
      }
    } else if (outcome === 'fail') {
      payment.status = 'Failed';
    } else {
      payment.status = 'Cancelled';
      if (apt) apt.status = 'Cancelled';
    }
    saveDb();
    emitDataChange(['payments', 'appointments'], 'Payment updated');

    res.json({ payment, appointment: apt ?? null });
  });

  // ---------------------------------------------------------------------------
  // Daily Vitals Tracker & Clinical Trend Analysis
  // ---------------------------------------------------------------------------
  function evaluateVitals(reading: StoredVitalReading, previous: StoredVitalReading | null) {
    const bpStatus: 'Normal' | 'Watch' | 'Elevated' =
      reading.systolic >= 140 || reading.diastolic >= 90
        ? 'Elevated'
        : reading.systolic >= 130 || reading.diastolic >= 80 || reading.systolic < 90
        ? 'Watch'
        : 'Normal';
    const bpTrend: 'improving' | 'stable' | 'worsening' = previous
      ? Math.abs(reading.systolic - 118) < Math.abs(previous.systolic - 118) - 2
        ? 'improving'
        : Math.abs(reading.systolic - 118) > Math.abs(previous.systolic - 118) + 2
        ? 'worsening'
        : 'stable'
      : 'stable';

    const hrStatus: 'Normal' | 'Watch' | 'Elevated' =
      reading.heartRate > 105 || reading.heartRate < 50
        ? 'Elevated'
        : reading.heartRate > 95 || reading.heartRate < 58
        ? 'Watch'
        : 'Normal';
    const hrTrend: 'improving' | 'stable' | 'worsening' = previous
      ? Math.abs(reading.heartRate - 72) < Math.abs(previous.heartRate - 72) - 3
        ? 'improving'
        : Math.abs(reading.heartRate - 72) > Math.abs(previous.heartRate - 72) + 3
        ? 'worsening'
        : 'stable'
      : 'stable';

    const gluStatus: 'Normal' | 'Watch' | 'Elevated' =
      reading.fastingGlucose >= 7.0 || reading.fastingGlucose < 3.9
        ? 'Elevated'
        : reading.fastingGlucose >= 5.6
        ? 'Watch'
        : 'Normal';
    const gluTrend: 'improving' | 'stable' | 'worsening' = previous
      ? Math.abs(reading.fastingGlucose - 5.2) < Math.abs(previous.fastingGlucose - 5.2) - 0.2
        ? 'improving'
        : Math.abs(reading.fastingGlucose - 5.2) > Math.abs(previous.fastingGlucose - 5.2) + 0.2
        ? 'worsening'
        : 'stable'
      : 'stable';

    const bmiStatus: 'Normal' | 'Watch' | 'Elevated' =
      reading.bmi >= 30 || reading.bmi < 17
        ? 'Elevated'
        : reading.bmi >= 25 || reading.bmi < 18.5
        ? 'Watch'
        : 'Normal';
    const bmiTrend: 'improving' | 'stable' | 'worsening' = previous
      ? Math.abs(reading.bmi - 22) < Math.abs(previous.bmi - 22) - 0.3
        ? 'improving'
        : Math.abs(reading.bmi - 22) > Math.abs(previous.bmi - 22) + 0.3
        ? 'worsening'
        : 'stable'
      : 'stable';

    const metrics = [
      {
        key: 'bp' as const,
        label: 'Blood Pressure',
        value: `${reading.systolic}/${reading.diastolic}`,
        unit: 'mmHg',
        status: bpStatus,
        trend: bpTrend,
        messageEn:
          bpStatus === 'Normal'
            ? bpTrend === 'improving'
              ? 'Improving nicely and within healthy range.'
              : 'Blood pressure is in a healthy normal range.'
            : bpStatus === 'Watch'
            ? 'Slightly outside ideal range — reduce salt and recheck.'
            : 'Elevated blood pressure — consider consulting a Cardiologist.',
        messageBn:
          bpStatus === 'Normal'
            ? bpTrend === 'improving'
              ? 'রক্তচাপ ভালোর দিকে যাচ্ছে এবং স্বাভাবিক সীমায় আছে।'
              : 'রক্তচাপ সম্পূর্ণ স্বাভাবিক আছে।'
            : bpStatus === 'Watch'
            ? 'স্বাভাবিকের চেয়ে সামান্য বেশি — লবণ কম খান এবং পুনরায় মাপুন।'
            : 'রক্তচাপ বেশি — দ্রুত কার্ডিওলজিস্ট দেখানোর পরামর্শ দেওয়া হচ্ছে।',
      },
      {
        key: 'hr' as const,
        label: 'Heart Rate',
        value: String(reading.heartRate),
        unit: 'bpm',
        status: hrStatus,
        trend: hrTrend,
        messageEn:
          hrStatus === 'Normal'
            ? 'Resting heart rate looks healthy and steady.'
            : hrStatus === 'Watch'
            ? 'Mild variation from ideal resting pulse — hydrate and rest.'
            : 'Unusual resting heart rate — consult a physician promptly.',
        messageBn:
          hrStatus === 'Normal'
            ? 'হৃদস্পন্দন স্বাভাবিক ও স্থিতিশীল আছে।'
            : hrStatus === 'Watch'
            ? 'হৃদস্পন্দনে কিছুটা তারতম্য আছে — বিশ্রাম নিন ও পানি পান করুন।'
            : 'হৃদস্পন্দন অস্বাভাবিক — ডাক্তারের সাথে পরামর্শ করুন।',
      },
      {
        key: 'glucose' as const,
        label: 'Fasting Glucose',
        value: reading.fastingGlucose.toFixed(1),
        unit: 'mmol/L',
        status: gluStatus,
        trend: gluTrend,
        messageEn:
          gluStatus === 'Normal'
            ? gluTrend === 'improving'
              ? 'Fasting sugar is improving and well controlled.'
              : 'Blood sugar is well within normal range.'
            : gluStatus === 'Watch'
            ? 'Borderline elevated — limit refined sugar and track daily.'
            : 'High/low fasting glucose — consult an Endocrinology specialist.',
        messageBn:
          gluStatus === 'Normal'
            ? gluTrend === 'improving'
              ? 'রক্তের শর্করা ভালোর দিকে যাচ্ছে ও নিয়ন্ত্রণে আছে।'
              : 'খালি পেটে সুগার স্বাভাবিক আছে।'
            : gluStatus === 'Watch'
            ? 'সুগার কিছুটা বেশি — মিষ্টি ও ভাত-রুটির পরিমাণ নিয়ন্ত্রণ করুন।'
            : 'সুগার ঝুঁকিপূর্ণ মাত্রায় — ডায়াবেটিস বিশেষজ্ঞ দেখান।',
      },
      {
        key: 'bmi' as const,
        label: 'Body Mass Index',
        value: reading.bmi.toFixed(1),
        unit: 'kg/m²',
        status: bmiStatus,
        trend: bmiTrend,
        messageEn:
          bmiStatus === 'Normal'
            ? 'Healthy BMI range — keep up balanced meals and movement.'
            : bmiStatus === 'Watch'
            ? 'Slightly above or below ideal weight — adjust diet & walking.'
            : 'Outside healthy weight range — plan a personalized review.',
        messageBn:
          bmiStatus === 'Normal'
            ? 'ওজন ও BMI স্বাভাবিক আছে — এই অভ্যাস বজায় রাখুন।'
            : bmiStatus === 'Watch'
            ? 'আদর্শ ওজনের চেয়ে কিছুটা কম বা বেশি — হাঁটা ও খাবারে নজর দিন।'
            : 'BMI অস্বাভাবিক সীমায় — ডাক্তারের পরামর্শ নিয়ে ডায়েট প্ল্যান করুন।',
      },
    ];

    const hasElevated = metrics.some((m) => m.status === 'Elevated');
    const worseningCount = metrics.filter((m) => m.trend === 'worsening').length;
    const improvingCount = metrics.filter((m) => m.trend === 'improving').length;

    const overall: 'improving' | 'stable' | 'needs-attention' =
      hasElevated || worseningCount >= 2
        ? 'needs-attention'
        : improvingCount > 0 && worseningCount === 0
        ? 'improving'
        : 'stable';

    const recommendedDepartmentId =
      bpStatus === 'Elevated' || hrStatus === 'Elevated'
        ? 'cardiology'
        : gluStatus === 'Elevated' || bmiStatus === 'Elevated'
        ? 'endocrinology'
        : 'general-medicine';

    const summaryEn =
      overall === 'needs-attention'
        ? 'One or more readings need medical attention or are trending worse. Review the notes below and consider booking a specialist checkup.'
        : overall === 'improving'
        ? 'Great progress! Your latest vitals are trending better compared to your previous log and look encouraging.'
        : 'Your vital signs look stable and mostly within healthy reference ranges. Keep tracking daily.';

    const summaryBn =
      overall === 'needs-attention'
        ? 'আপনার এক বা একাধিক রিডিং খারাপের দিকে যাচ্ছে বা স্বাভাবিকের চেয়ে বেশি। নিচের বিশ্লেষণ দেখে প্রয়োজনে বিশেষজ্ঞ ডাক্তার দেখান।'
        : overall === 'improving'
        ? 'দারুণ উন্নতি! আগের তুলনায় আপনার হেলথ রিডিংগুলো ভালোর দিকে যাচ্ছে।'
        : 'আপনার রক্তচাপ, হৃদস্পন্দন, সুগার ও BMI স্থিতিশীল ও ভালো অবস্থায় আছে। নিয়মিত আপডেট রাখুন।';

    return {
      reading,
      previous,
      overall,
      summaryEn,
      summaryBn,
      recommendedDepartmentId,
      metrics,
    };
  }

  app.get('/api/vitals', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const list = db.vitals
      .filter((v) => v.patientId === req.user!.sub)
      .sort((a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt));
    const latest = list[0] ?? null;
    const previous = list[1] ?? null;
    res.json({
      items: list.slice(0, 20),
      analysis: latest ? evaluateVitals(latest, previous) : null,
    });
  });

  app.post('/api/vitals', requireRole('patient'), (req: AuthedRequest, res) => {
    const db = getDb();
    const systolic = Number(req.body?.systolic);
    const diastolic = Number(req.body?.diastolic);
    const heartRate = Number(req.body?.heartRate);
    const fastingGlucose = Number(req.body?.fastingGlucose);
    const heightCm = Number(req.body?.heightCm);
    const weightKg = Number(req.body?.weightKg);

    if (
      !Number.isFinite(systolic) || systolic < 60 || systolic > 260 ||
      !Number.isFinite(diastolic) || diastolic < 35 || diastolic > 160 ||
      !Number.isFinite(heartRate) || heartRate < 30 || heartRate > 220 ||
      !Number.isFinite(fastingGlucose) || fastingGlucose < 1.5 || fastingGlucose > 35 ||
      !Number.isFinite(heightCm) || heightCm < 80 || heightCm > 240 ||
      !Number.isFinite(weightKg) || weightKg < 10 || weightKg > 300
    ) {
      res.status(400).json({ error: 'Please enter valid clinical ranges for all vital measurements.' });
      return;
    }

    const heightM = heightCm / 100;
    const bmi = Number((weightKg / (heightM * heightM)).toFixed(1));
    const prevList = db.vitals
      .filter((v) => v.patientId === req.user!.sub)
      .sort((a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt));
    const previous = prevList[0] ?? null;

    const reading: StoredVitalReading = {
      id: createId('vit'),
      patientId: req.user!.sub,
      systolic: Math.round(systolic),
      diastolic: Math.round(diastolic),
      heartRate: Math.round(heartRate),
      fastingGlucose: Number(fastingGlucose.toFixed(1)),
      heightCm: Math.round(heightCm),
      weightKg: Number(weightKg.toFixed(1)),
      bmi,
      recordedAt: new Date().toISOString(),
    };

    db.vitals.unshift(reading);
    saveDb();
    emitDataChange('vitals', 'New vitals reading saved');
    res.status(201).json(evaluateVitals(reading, previous));
  });

  // ---------------------------------------------------------------------------
  // WhatsApp Notification Log
  // ---------------------------------------------------------------------------
  app.get('/api/whatsapp/logs', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const list = db.whatsappLogs
      .filter((w) => w.patientId === req.user!.sub)
      .slice(0, 30);
    res.json({ items: list });
  });

  app.post('/api/whatsapp/logs', requireRole('patient'), (req: AuthedRequest, res) => {
    const db = getDb();
    const user = db.users.find((u) => u.id === req.user!.sub);
    const categoryRaw = sanitizeString(req.body?.category, 30);
    const category = (
      ['appointment', 'medicine', 'payment-reminder', 'followup-reminder'].includes(categoryRaw)
        ? categoryRaw
        : 'medicine'
    ) as 'appointment' | 'medicine' | 'payment-reminder' | 'followup-reminder';
    const message = sanitizeString(req.body?.message, 1500);
    const phone = sanitizeString(req.body?.phone, 40) || user?.phone || '';

    if (!message) {
      res.status(400).json({ error: 'Message content is required.' });
      return;
    }

    const item = {
      id: createId('wa'),
      patientId: req.user!.sub,
      phone,
      category,
      message,
      createdAt: new Date().toISOString(),
    };
    db.whatsappLogs.unshift(item);
    saveDb();
    emitDataChange('whatsapp', 'WhatsApp alert logged');
    res.status(201).json({ item });
  });

  // ---------------------------------------------------------------------------
  // Doctor Visit Follow-Up Reminders (WhatsApp + Email Alerts)
  // ---------------------------------------------------------------------------
  const enrichReminder = (r: (typeof getDb extends () => infer S ? (S extends { reminders: infer R } ? (R extends (infer T)[] ? T : never) : never) : never)) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const target = new Date(`${r.targetDate}T00:00:00`);
    const daysLeft = Number.isNaN(target.getTime())
      ? 999
      : Math.ceil((target.getTime() - today.getTime()) / 86400000);
    const isDueSoon = daysLeft >= -1 && daysLeft <= r.remindBeforeDays;
    return { ...r, daysLeft, isDueSoon };
  };

  const buildReminderAlertText = (
    patientName: string,
    r: {
      doctorName: string;
      specialty: string;
      hospital: string;
      city: string;
      targetDate: string;
      note?: string;
    }
  ) => {
    const niceDate = new Date(`${r.targetDate}T12:00:00`).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    const noteLine = r.note ? `\nNote: ${r.note}` : '';
    return `MediNova Doctor Visit Reminder\nHi ${patientName}, your planned visit is coming up soon!\n\nDoctor: ${r.doctorName} (${r.specialty})\nHospital: ${r.hospital}, ${r.city}\nTarget Date: ${niceDate}${noteLine}\n\nOpen MediNova to confirm your appointment slot.`;
  };

  app.get('/api/reminders', requireRole('patient'), (req: AuthedRequest, res) => {
    const db = getDb();
    const list = db.reminders
      .filter((r) => r.patientId === req.user!.sub)
      .sort((a, b) => a.targetDate.localeCompare(b.targetDate))
      .map((r) => enrichReminder(r));
    res.json({ items: list });
  });

  app.post('/api/reminders', requireRole('patient'), (req: AuthedRequest, res) => {
    const db = getDb();
    const user = db.users.find((u) => u.id === req.user!.sub);
    const doctorId = sanitizeString(req.body?.doctorId, 80);
    const targetDate = sanitizeString(req.body?.targetDate, 20);
    const remindBeforeDays = Math.min(30, Math.max(0, Number(req.body?.remindBeforeDays ?? 3)));
    const note = sanitizeString(req.body?.note, 300);
    const sendWhatsapp = req.body?.sendWhatsapp !== false;
    const sendEmail = req.body?.sendEmail !== false;

    if (!doctorId) {
      res.status(400).json({ error: 'Please select a doctor for the reminder.' });
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
      res.status(400).json({ error: 'Please choose a valid target date.' });
      return;
    }

    const doctor = db.doctors.find((d) => d.id === doctorId);
    if (!doctor) {
      res.status(404).json({ error: 'Selected doctor was not found.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const reminder = {
      id: createId('rem'),
      patientId: req.user!.sub,
      doctorId: doctor.id,
      doctorName: doctor.name,
      specialty: doctor.specialty,
      hospital: doctor.hospital,
      city: doctor.city,
      targetDate,
      remindBeforeDays,
      note: note || undefined,
      sendWhatsapp,
      sendEmail,
      createdAt: nowIso,
      lastWhatsappSentAt: undefined as string | undefined,
      lastEmailSentAt: undefined as string | undefined,
    };

    const enriched = enrichReminder(reminder);
    if (enriched.isDueSoon && user) {
      const alertText = buildReminderAlertText(user.name, reminder);
      if (sendWhatsapp) {
        reminder.lastWhatsappSentAt = nowIso;
        db.whatsappLogs.unshift({
          id: createId('wa'),
          patientId: user.id,
          phone: user.phone || '',
          category: 'followup-reminder',
          message: alertText,
          createdAt: nowIso,
        });
      }
      if (sendEmail) {
        reminder.lastEmailSentAt = nowIso;
      }
    }

    db.reminders.unshift(reminder);
    saveDb();
    res.status(201).json({ item: enrichReminder(reminder) });
  });

  app.delete('/api/reminders/:id', requireRole('patient'), (req: AuthedRequest, res) => {
    const db = getDb();
    const id = sanitizeString(req.params.id, 80);
    const idx = db.reminders.findIndex((r) => r.id === id && r.patientId === req.user!.sub);
    if (idx === -1) {
      res.status(404).json({ error: 'Reminder not found.' });
      return;
    }
    db.reminders.splice(idx, 1);
    saveDb();
    res.json({ deleted: true });
  });

  app.post('/api/reminders/:id/send', requireRole('patient'), (req: AuthedRequest, res) => {
    const db = getDb();
    const user = db.users.find((u) => u.id === req.user!.sub);
    const id = sanitizeString(req.params.id, 80);
    const reminder = db.reminders.find((r) => r.id === id && r.patientId === req.user!.sub);
    if (!reminder || !user) {
      res.status(404).json({ error: 'Reminder not found.' });
      return;
    }
    const channelRaw = sanitizeString(req.body?.channel, 20);
    const channel = channelRaw === 'email' ? 'email' : 'whatsapp';
    const nowIso = new Date().toISOString();
    const message = buildReminderAlertText(user.name, reminder);

    if (channel === 'whatsapp') {
      reminder.lastWhatsappSentAt = nowIso;
      db.whatsappLogs.unshift({
        id: createId('wa'),
        patientId: user.id,
        phone: user.phone || '',
        category: 'followup-reminder',
        message,
        createdAt: nowIso,
      });
    } else {
      reminder.lastEmailSentAt = nowIso;
    }
    saveDb();
    res.json({
      item: enrichReminder(reminder),
      message,
      phone: user.phone || '',
      email: user.email || '',
      subject: `MediNova Visit Reminder: ${reminder.doctorName} (${reminder.targetDate})`,
    });
  });

  // ---------------------------------------------------------------------------
  // Analytics Pipelines (Challenge 1)
  // ---------------------------------------------------------------------------
  app.get('/api/analytics/operator', requireRole('doctor', 'admin'), (req: AuthedRequest, res) => {
    const requestedDoctorId =
      req.user!.role === 'admin'
        ? sanitizeString(req.query.doctorId, 80) || undefined
        : req.user!.doctorId || getDb().doctors[0]?.id;
    res.json(aggregateOperatorAnalytics(requestedDoctorId));
  });

  app.get('/api/admin/analytics', requireRole('admin'), (_req, res) => {
    res.json(aggregateAdminAnalytics());
  });

  // ---------------------------------------------------------------------------
  // Admin Governance Routes
  // ---------------------------------------------------------------------------
  app.get('/api/admin/applications', requireRole('admin'), (_req, res) => {
    res.json({ items: getDb().applications });
  });

  app.patch('/api/admin/applications/:id', requireRole('admin'), (req, res) => {
    const db = getDb();
    const appItem = db.applications.find((a) => a.id === req.params.id);
    if (!appItem) {
      res.status(404).json({ error: 'Application not found.' });
      return;
    }
    const status = sanitizeString(req.body?.status, 20);
    if (status !== 'Approved' && status !== 'Rejected') {
      res.status(400).json({ error: 'Status must be Approved or Rejected.' });
      return;
    }
    appItem.status = status;

    if (status === 'Approved') {
      const linkedUser = db.users.find(
        (u) =>
          u.role === 'doctor' &&
          Boolean(appItem.bmdcReg) &&
          u.bmdcReg?.toLowerCase() === appItem.bmdcReg.toLowerCase()
      );
      const existingDoc = db.doctors.find((d) => d.bmdcReg === appItem.bmdcReg);
      if (existingDoc) {
        existingDoc.verified = true;
        existingDoc.suspended = false;
        if (linkedUser && linkedUser.doctorId !== existingDoc.id) {
          linkedUser.doctorId = existingDoc.id;
        }
      } else {
        const deptId = appItem.specialty.toLowerCase().replace(/\s+/g, '-');
        const newDocId = linkedUser?.doctorId || createId('dr');
        db.doctors.push({
          id: newDocId,
          name: appItem.name,
          credentials: 'MBBS, Verified Specialist',
          roleSubtitle: `${appItem.specialty} Specialist`,
          specialty: appItem.specialty,
          departmentId: deptId,
          hospital: appItem.hospital,
          city: appItem.city,
          experienceYears: 8,
          rating: 4.8,
          reviewCount: 1,
          fee: appItem.fee,
          followUpFee: Math.round(appItem.fee * 0.65),
          avatar: linkedUser?.avatar || '/images/doctor_tanvir_ahmed_1797662432290.jpg',
          languages: ['Bangla', 'English'],
          modes: ['Online Video', 'In-Person'],
          nextAvailable: 'Tomorrow, 5:00 PM',
          about: `Verified specialist practicing at ${appItem.hospital}, ${appItem.city}.`,
          bmdcReg: appItem.bmdcReg,
          verified: true,
          suspended: false,
          slots: [
            {
              id: createId('slot'),
              day: 'Tomorrow',
              date: '20 Dec 2026',
              time: '5:00 PM',
              mode: 'Online Video',
              available: true,
            },
          ],
        });
        if (linkedUser) {
          linkedUser.doctorId = newDocId;
        }
      }
    }

    saveDb();
    emitDataChange(['applications', 'doctors', 'departments'], 'Application updated');
    res.json({ application: appItem });
  });

  app.post('/api/admin/doctors', requireRole('admin'), (req, res) => {
    const db = getDb();
    const name = sanitizeString(req.body?.name, 100);
    const specialty = sanitizeString(req.body?.specialty, 80);
    const departmentId =
      sanitizeString(req.body?.departmentId, 80) ||
      specialty.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const hospital = sanitizeString(req.body?.hospital, 140) || 'MediNova Partner Clinic';
    const city = sanitizeString(req.body?.city, 60) || 'Dhaka';
    const bmdcReg = sanitizeString(req.body?.bmdcReg, 40) || `A-${Math.floor(40000 + Math.random() * 30000)}`;
    const fee = Math.max(200, Number(req.body?.fee) || 1200);
    const experienceYears = Math.max(1, Number(req.body?.experienceYears) || 6);
    const credentials = sanitizeString(req.body?.credentials, 120) || 'MBBS, Verified Specialist';

    if (!name || !specialty) {
      res.status(400).json({ error: 'Doctor name and specialty are required.' });
      return;
    }

    const newDoctor = {
      id: createId('dr'),
      name: name.startsWith('Dr.') ? name : `Dr. ${name}`,
      credentials,
      roleSubtitle: `${specialty} Consultant`,
      specialty,
      departmentId,
      hospital,
      city,
      experienceYears,
      rating: 4.8,
      reviewCount: 1,
      fee,
      followUpFee: Math.round(fee * 0.6),
      avatar: '/images/doctor_tanvir_ahmed_1797662432290.jpg',
      languages: ['Bangla', 'English'],
      modes: ['Online Video', 'In-Person'] as ConsultationMode[],
      nextAvailable: 'Today, 5:00 PM',
      about: `${specialty} specialist practicing at ${hospital}, ${city}.`,
      bmdcReg,
      verified: true,
      suspended: false,
      slots: [
        {
          id: createId('slot'),
          day: 'Today',
          date: '19 Dec',
          time: '5:00 PM',
          mode: 'Online Video' as ConsultationMode,
          available: true,
        },
        {
          id: createId('slot'),
          day: 'Tomorrow',
          date: '20 Dec',
          time: '11:00 AM',
          mode: 'In-Person' as ConsultationMode,
          available: true,
        },
      ],
    };

    db.doctors.unshift(newDoctor);
    saveDb();
    emitDataChange(['doctors', 'departments'], 'Specialist added');
    res.status(201).json({ doctor: newDoctor });
  });

  app.patch('/api/admin/doctors/:id', requireRole('admin'), (req, res) => {
    const db = getDb();
    const doc = db.doctors.find((d) => d.id === req.params.id);
    if (!doc) {
      res.status(404).json({ error: 'Doctor not found.' });
      return;
    }
    if (typeof req.body?.verified === 'boolean') doc.verified = req.body.verified;
    if (typeof req.body?.suspended === 'boolean') doc.suspended = req.body.suspended;
    if (typeof req.body?.fee === 'number' && req.body.fee >= 100 && req.body.fee <= 50000) {
      doc.fee = req.body.fee;
    }
    if (typeof req.body?.hospital === 'string' && req.body.hospital.trim()) {
      doc.hospital = sanitizeString(req.body.hospital, 140);
    }
    saveDb();
    emitDataChange(['doctors', 'departments'], 'Specialist updated');
    res.json({ doctor: doc });
  });

  app.post('/api/admin/departments', requireRole('admin'), (req, res) => {
    const db = getDb();
    const name = sanitizeString(req.body?.name, 80);
    const description = sanitizeString(req.body?.description, 320);
    const feeRange = sanitizeString(req.body?.feeRange, 50) || '৳800 – ৳1,500';
    const avgWait = sanitizeString(req.body?.avgWait, 30) || '15 mins';
    const rawIcon = sanitizeString(req.body?.iconKey, 30) || 'general';
    const validIcons = [
      'cardiology',
      'dermatology',
      'general',
      'neurology',
      'orthopedics',
      'pediatrics',
      'gynecology',
      'psychiatry',
      'ent',
      'ophthalmology',
      'gastroenterology',
      'endocrinology',
    ];
    const iconKey = (validIcons.includes(rawIcon) ? rawIcon : 'general') as
      | 'cardiology'
      | 'dermatology'
      | 'general'
      | 'neurology'
      | 'orthopedics'
      | 'pediatrics'
      | 'gynecology'
      | 'psychiatry'
      | 'ent'
      | 'ophthalmology'
      | 'gastroenterology'
      | 'endocrinology';

    if (!name || !description) {
      res.status(400).json({ error: 'Department name and description are required.' });
      return;
    }
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    if (db.departments.some((d) => d.id === id)) {
      res.status(409).json({ error: 'A department with this name already exists.' });
      return;
    }
    const dept = {
      id,
      name,
      description,
      doctorCount: 0,
      iconKey,
      feeRange,
      avgWait,
      commonConditions: String(req.body?.commonConditions || '')
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean)
        .slice(0, 6),
    };
    db.departments.push(dept);
    saveDb();
    emitDataChange('departments', 'Department added');
    res.status(201).json({ department: dept });
  });

  app.patch('/api/admin/departments/:id', requireRole('admin'), (req, res) => {
    const db = getDb();
    const dept = db.departments.find((d) => d.id === req.params.id);
    if (!dept) {
      res.status(404).json({ error: 'Department not found.' });
      return;
    }
    const nextName = sanitizeString(req.body?.name, 80);
    const nextDesc = sanitizeString(req.body?.description, 320);
    if (nextName && nextName !== dept.name) {
      if (db.departments.some((d) => d.id !== dept.id && d.name.toLowerCase() === nextName.toLowerCase())) {
        res.status(409).json({ error: 'A department with this name already exists.' });
        return;
      }
      const oldName = dept.name;
      dept.name = nextName;
      for (const doc of db.doctors) {
        if (doc.departmentId === dept.id || doc.specialty === oldName) {
          doc.specialty = nextName;
        }
      }
    }
    if (nextDesc) dept.description = nextDesc;
    if (req.body?.feeRange !== undefined) {
      const fr = sanitizeString(req.body.feeRange, 50);
      if (fr) dept.feeRange = fr;
    }
    if (req.body?.avgWait !== undefined) {
      const aw = sanitizeString(req.body.avgWait, 30);
      if (aw) dept.avgWait = aw;
    }
    if (req.body?.status === 'Active' || req.body?.status === 'Inactive') {
      (dept as { status?: 'Active' | 'Inactive' }).status = req.body.status;
    }
    saveDb();
    emitDataChange(['departments', 'doctors'], 'Department updated');
    res.json({ department: dept });
  });

  app.delete('/api/admin/departments/:id', requireRole('admin'), (req, res) => {
    const db = getDb();
    const dept = db.departments.find((d) => d.id === req.params.id);
    if (!dept) {
      res.status(404).json({ error: 'Department not found.' });
      return;
    }
    const assigned = db.doctors.some((d) => d.departmentId === dept.id || d.specialty === dept.name);
    if (assigned) {
      res.status(409).json({ error: 'Reassign specialists before deleting this department.' });
      return;
    }
    db.departments = db.departments.filter((d) => d.id !== dept.id);
    saveDb();
    emitDataChange('departments', 'Department deleted');
    res.json({ deleted: dept.id });
  });

  app.get('/api/admin/users', requireRole('admin'), (_req, res) => {
    res.json({ items: getDb().users.map(toPublicUser) });
  });

  app.patch('/api/admin/users/:id/role', requireRole('admin'), (req, res) => {
    const db = getDb();
    const target = db.users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const nextRole = sanitizeString(req.body?.role, 20);
    if (!['patient', 'doctor', 'admin'].includes(nextRole)) {
      res.status(400).json({ error: 'Invalid role.' });
      return;
    }
    target.role = nextRole as ServerUserRole;
    saveDb();
    emitDataChange('users', 'User role updated');
    res.json({ user: toPublicUser(target) });
  });

  app.get('/api/admin/tickets', requireRole('admin'), (_req, res) => {
    res.json({ items: getDb().tickets });
  });

  app.patch('/api/admin/tickets/:id', requireRole('admin'), (req, res) => {
    const db = getDb();
    const ticket = db.tickets.find((t) => t.id === req.params.id);
    if (!ticket) {
      res.status(404).json({ error: 'Ticket not found.' });
      return;
    }
    ticket.status = req.body?.status === 'Resolved' ? 'Resolved' : 'Open';
    saveDb();
    emitDataChange('tickets', 'Support ticket updated');
    res.json({ ticket });
  });

  // ---------------------------------------------------------------------------
  // Unified Smart AI Guide Endpoint (Gemini + Accurate 18-Dept Fallback + Guided Booking)
  // ---------------------------------------------------------------------------
  app.post('/api/ai/guide', async (req, res) => {
    sweepExpiredAppointments();
    const db = getDb();
    const rawMsg = sanitizeString(req.body?.message, 1500);
    if (!rawMsg) {
      res.status(400).json({ error: 'Please say or type a message.' });
      return;
    }

    const requestedLang = sanitizeString(req.body?.lang, 16).toLowerCase();
    const fallbackLang: 'bn' | 'en' =
      requestedLang === 'bn' || requestedLang === 'en'
        ? (requestedLang as 'bn' | 'en')
        : 'en';
    const lower = rawMsg.toLowerCase();

    // Match user's actual spoken/typed language (Bangla/Banglish -> 'bn', English -> 'en');
    // only fall back to the toggle for short/ambiguous inputs like "Dhaka" or "5:00 PM".
    const lang: 'bn' | 'en' = detectMessageLanguage(rawMsg, fallbackLang);

    const t = (bn: string, en: string) => (lang === 'bn' ? bn : en);

    const authUser = getOptionalUser(req);
    const patient = authUser ? db.users.find((u) => u.id === authUser.sub) : null;

    // Incoming guided booking draft from previous turn
    const rawDraft = req.body?.draft && typeof req.body.draft === 'object' ? req.body.draft : {};
    const draft: {
      active?: boolean;
      city?: string;
      departmentId?: string;
      doctorId?: string;
      mode?: ConsultationMode;
      date?: string;
      time?: string;
      reason?: string;
    } = {
      active: Boolean(rawDraft.active),
      city: sanitizeString(rawDraft.city, 60) || undefined,
      departmentId: sanitizeString(rawDraft.departmentId, 60) || undefined,
      doctorId: sanitizeString(rawDraft.doctorId, 80) || undefined,
      mode:
        rawDraft.mode === 'Online Video' || rawDraft.mode === 'In-Person'
          ? rawDraft.mode
          : undefined,
      date: sanitizeString(rawDraft.date, 40) || undefined,
      time: sanitizeString(rawDraft.time, 30) || undefined,
      reason: sanitizeString(rawDraft.reason, 300) || undefined,
    };

    const cityList = [
      'Dhaka', 'Chattogram', 'Sylhet', 'Rajshahi', 'Khulna', 'Barishal',
      'Rangpur', 'Mymensingh', 'Cumilla', 'Gazipur', 'Narayanganj', "Cox's Bazar",
    ];
    const cityAliases: Record<string, string> = {
      ঢাকা: 'Dhaka',
      dhaka: 'Dhaka',
      চট্টগ্রাম: 'Chattogram',
      chittagong: 'Chattogram',
      chattogram: 'Chattogram',
      সিলেট: 'Sylhet',
      sylhet: 'Sylhet',
      রাজশাহী: 'Rajshahi',
      rajshahi: 'Rajshahi',
      খুলনা: 'Khulna',
      khulna: 'Khulna',
      বরিশাল: 'Barishal',
      barisal: 'Barishal',
      barishal: 'Barishal',
      রংপুর: 'Rangpur',
      rangpur: 'Rangpur',
      ময়মনসিংহ: 'Mymensingh',
      mymensingh: 'Mymensingh',
      কুমিল্লা: 'Cumilla',
      comilla: 'Cumilla',
      cumilla: 'Cumilla',
      গাজীপুর: 'Gazipur',
      gazipur: 'Gazipur',
      নারায়ণগঞ্জ: 'Narayanganj',
      narayanganj: 'Narayanganj',
      কক্সবাজার: "Cox's Bazar",
      "cox's bazar": "Cox's Bazar",
      coxsbazar: "Cox's Bazar",
    };

    const detectedCity = Object.entries(cityAliases).find(([alias]) =>
      lower.includes(alias.toLowerCase())
    )?.[1];
    if (detectedCity) draft.city = detectedCity;

    const deptRules: {
      id: string;
      name: string;
      bn: string;
      keywords: string[];
      urgency: 'Routine' | 'Prompt (24–48h)' | 'Urgent Evaluation';
      adviceEn: string;
      adviceBn: string;
      causesEn: string[];
      causesBn: string[];
      tipsEn: string[];
      tipsBn: string[];
      redFlagsEn: string[];
      redFlagsBn: string[];
    }[] = [
      {
        id: 'cardiology',
        name: 'Cardiology',
        bn: 'কার্ডিওলজি (হৃদরোগ)',
        keywords: ['chest', 'heart', 'bp', 'blood pressure', 'hypertension', 'heartbeat', 'palpitation', 'cholesterol', 'buk', 'buke', 'বুক', 'হার্ট', 'রক্তচাপ', 'প্রেসার', 'বুক ধড়ফড়'],
        urgency: 'Prompt (24–48h)',
        adviceEn: 'Heart-related concerns like chest tightness, high blood pressure, or palpitations should be evaluated promptly by a Cardiologist. Rest quietly and avoid heavy exertion until checked.',
        adviceBn: 'বুকে ব্যথা/চাপ, উচ্চ রক্তচাপ বা বুক ধড়ফড়ের সমস্যা হলে দ্রুত একজন কার্ডিওলজিস্ট দেখানো জরুরি। আপাতত বিশ্রামে থাকুন এবং ভারী পরিশ্রম এড়িয়ে চলুন।',
        causesEn: ['Blood pressure fluctuation', 'Stress or cardiac rhythm change', 'Acid reflux mimicking chest discomfort', 'Muscle strain'],
        causesBn: ['রক্তচাপের ওঠানামা', 'মানসিক চাপ বা হার্টবিট পরিবর্তন', 'গ্যাস্ট্রিক বা এসিডিটি', 'পেশির টান'],
        tipsEn: ['Sit calmly and check blood pressure twice', 'Reduce salt and caffeine intake', 'Keep a log of when discomfort starts and lasts'],
        tipsBn: ['শান্ত হয়ে বসে রক্তচাপ মাপুন', 'লবণ ও অতিরিক্ত চা/কফি কমান', 'কখন ও কতক্ষণ ব্যথা হচ্ছে লিখে রাখুন'],
        redFlagsEn: ['Pain spreading to left arm, jaw, or back', 'Cold sweating or shortness of breath'],
        redFlagsBn: ['বাম হাত, চোয়াল বা পিঠে ব্যথা ছড়ানো', 'ঘাম ঝরা বা শ্বাসকষ্ট হওয়া'],
      },
      {
        id: 'neurology',
        name: 'Neurology',
        bn: 'নিউরোলজি (স্নায়ুরোগ)',
        keywords: ['headache', 'migraine', 'dizzy', 'vertigo', 'nerve', 'numb', 'tingling', 'seizure', 'stroke', 'memory', 'matha', 'মাথা', 'মাইগ্রেন', 'মাথা ঘোরা', 'ঝিমঝিম', 'অবশ', 'খিঁচুনি'],
        urgency: 'Routine',
        adviceEn: 'Recurring headaches, migraine, dizziness, or nerve tingling are best assessed by a Neurologist. Tracking duration, sleep, and hydration helps your doctor pinpoint the cause faster.',
        adviceBn: 'বারবার মাথাব্যথা, মাইগ্রেন, মাথা ঘোরা বা হাত-পা ঝিমঝিম/অবশ লাগলে নিউরোলজিস্ট দেখানো সবচেয়ে ভালো। ঘুম ও পানিশূন্যতার অবস্থা নোট করে রাখুন।',
        causesEn: ['Migraine or tension headache', 'Dehydration or irregular sleep', 'Inner-ear vertigo', 'Cervical nerve irritation'],
        causesBn: ['মাইগ্রেন বা টেনশন হেডেক', 'পানিশূন্যতা বা ঘুমের অনিয়ম', 'ভার্টিগো', 'ঘাড়ের স্নায়ুর চাপ'],
        tipsEn: ['Drink plenty of water and rest in a quiet dim room', 'Limit bright screen exposure', 'Maintain regular meal and sleep times'],
        tipsBn: ['পর্যাপ্ত পানি পান করে শান্ত, কম আলোযুক্ত ঘরে বিশ্রাম নিন', 'স্ক্রিন টাইম কমান', 'নিয়মিত ঘুম ও খাবার সময় বজায় রাখুন'],
        redFlagsEn: ['Sudden worst headache of life', 'Weakness on one side, slurred speech, or vision loss'],
        redFlagsBn: ['হঠাৎ তীব্র মাথাব্যথা', 'শরীরের একপাশ অবশ বা কথা জড়িয়ে যাওয়া'],
      },
      {
        id: 'pediatrics',
        name: 'Pediatrics',
        bn: 'পেডিয়াট্রিক্স (শিশুরোগ)',
        keywords: ['child', 'baby', 'kid', 'infant', 'newborn', 'son', 'daughter', 'toddler', 'vaccination', 'baccha', 'shishu', 'বাচ্চা', 'শিশু', 'নবজাতক', 'সন্তান', 'টিকা'],
        urgency: 'Prompt (24–48h)',
        adviceEn: 'For infants and children, a Pediatrician can safely check symptoms, fever patterns, nutrition, and weight-appropriate care.',
        adviceBn: 'শিশু ও নবজাতকের যেকোনো সমস্যা, জ্বর, কাশি বা পুষ্টির জন্য শিশু বিশেষজ্ঞের (পেডিয়াট্রিশিয়ান) পরামর্শ নেওয়া নিরাপদ।',
        causesEn: ['Viral upper respiratory infection', 'Mild stomach bug or teething', 'Seasonal allergy'],
        causesBn: ['ভাইরাল জ্বর বা সর্দি-কাশি', 'পেটের সংক্রমণ', 'সিজনাল অ্যালার্জি'],
        tipsEn: ['Keep the child hydrated with ORS or fluids', 'Monitor temperature regularly', 'Dress in light breathable cotton'],
        tipsBn: ['পর্যাপ্ত পানি/ওরস্যালাইন খাওয়ান', 'নিয়মিত জ্বর মাপুন', 'হালকা সুতি কাপড় পরান'],
        redFlagsEn: ['High fever in an infant under 3 months', 'Lethargy, fast breathing, or refusing fluids'],
        redFlagsBn: ['৩ মাসের কম বয়সী শিশুর জ্বর', 'অতিরিক্ত ঝিমানো, দ্রুত শ্বাস নেওয়া বা খাবার না খাওয়া'],
      },
      {
        id: 'dermatology',
        name: 'Dermatology',
        bn: 'ডার্মাটোলজি (চর্মরোগ)',
        keywords: ['skin', 'rash', 'itch', 'acne', 'pimple', 'eczema', 'fungal', 'ringworm', 'hair', 'dandruff', 'allergy', 'hives', 'chulkani', 'ত্বক', 'চুলকানি', 'ব্রণ', 'চুল পড়া', 'খুশকি', 'অ্যালার্জি', 'দাদ'],
        urgency: 'Routine',
        adviceEn: 'Skin rashes, itching, acne, fungal patches, or hair fall are best checked by a Dermatologist so you receive the right targeted treatment instead of trial-and-error creams.',
        adviceBn: 'ত্বকের র‍্যাশ, চুলকানি, ব্রণ, ফাঙ্গাল ইনফেকশন বা চুল পড়ার জন্য একজন চর্মরোগ বিশেষজ্ঞ (ডার্মাটোলজিস্ট) দেখানো সবচেয়ে কার্যকর।',
        causesEn: ['Contact dermatitis or allergy', 'Fungal infection in humid weather', 'Hormonal or clogged-pore acne', 'Nutritional deficiency affecting hair'],
        causesBn: ['অ্যালার্জি বা একজিমা', 'আর্দ্র আবহাওয়ায় ফাঙ্গাল সংক্রমণ', 'ব্রণ', 'পুষ্টিঘাটতিজনিত চুল পড়া'],
        tipsEn: ['Avoid scratching and steroid creams without advice', 'Wash gently with mild soap and keep skin dry', 'Note any new skincare product or food trigger'],
        tipsBn: ['চুলকাবেন না এবং ডাক্তারের পরামর্শ ছাড়া স্টেরয়েড ক্রিম ব্যবহার করবেন না', 'ত্বক পরিষ্কার ও শুষ্ক রাখুন', 'নতুন খাবার বা প্রোডাক্টের প্রতিক্রিয়া লক্ষ্য করুন'],
        redFlagsEn: ['Swelling of lips/face or difficulty breathing', 'Rapidly spreading painful blistered rash with fever'],
        redFlagsBn: ['ঠোঁট বা মুখ ফুলে যাওয়া বা শ্বাসকষ্ট', 'জ্বরসহ দ্রুত ছড়ানো ব্যথাযুক্ত ফোসকা'],
      },
      {
        id: 'orthopedics',
        name: 'Orthopedics',
        bn: 'অর্থোপেডিক্স (হাড় ও জোড়া)',
        keywords: ['bone', 'joint', 'knee', 'back pain', 'back', 'spine', 'neck pain', 'fracture', 'shoulder', 'ankle', 'arthritis', 'sprain', 'komor', 'hatu', 'কোমর', 'হাঁটু', 'হাড়', 'ব্যথা', 'মচকে'],
        urgency: 'Routine',
        adviceEn: 'Joint pain, knee stiffness, backache, or sports injuries should be evaluated by an Orthopedic specialist to protect mobility and rule out disc or ligament strain.',
        adviceBn: 'হাঁটু, কোমর, ঘাড় বা হাড়-জোড়ার ব্যথা এবং আঘাতের জন্য অর্থোপেডিক্স বিশেষজ্ঞ দেখানো ভালো।',
        causesEn: ['Muscle or ligament strain', 'Posture-related back/neck stress', 'Early joint wear or arthritis', 'Minor tendon inflammation'],
        causesBn: ['পেশি বা লিগামেন্টে টান', 'ভুল ভঙ্গিতে বসা/কাজ করা', 'আর্থ্রাইটিস বা জোড়ার ক্ষয়', 'টেন্ডনের প্রদাহ'],
        tipsEn: ['Avoid heavy lifting and high-impact bending', 'Apply a warm or cold compress for 15 minutes', 'Take short posture breaks if sitting long hours'],
        tipsBn: ['ভারী জিনিস তোলা এড়িয়ে চলুন', '১৫ মিনিট গরম বা ঠান্ডা সেঁক নিন', 'দীর্ঘক্ষণ বসে কাজ করলে মাঝে মাঝে হাঁটুন'],
        redFlagsEn: ['Severe swelling or inability to bear weight', 'Back pain with leg numbness or bladder issues'],
        redFlagsBn: ['তীব্র ফোলা বা হাঁটতে না পারা', 'কোমর ব্যথার সাথে পায়ে অবশ ভাব'],
      },
      {
        id: 'gynecology',
        name: 'Gynecology & Obstetrics',
        bn: 'গাইনোকোলজি ও প্রসূতিরোগ',
        keywords: ['pregnancy', 'pregnant', 'period', 'menstrual', 'pcos', 'gyne', 'ovary', 'uterus', 'fertility', 'discharge', 'মাসিক', 'গর্ভ', 'গর্ভাবস্থা', 'নারী', 'পিসিওএস', 'বন্ধ্যাত্ব'],
        urgency: 'Routine',
        adviceEn: 'For menstrual changes, PCOS, pelvic pain, or pregnancy care, a Gynecologist & Obstetrician will provide tailored evaluation and safe guidance.',
        adviceBn: 'অনিয়মিত মাসিক, পিসিওএস, তলপেটে ব্যথা বা গর্ভাবস্থার যত্নের জন্য গাইনোকোলজি বিশেষজ্ঞের পরামর্শ নিন।',
        causesEn: ['Hormonal imbalance or PCOS', 'Nutritional anemia or stress', 'Routine prenatal monitoring needs'],
        causesBn: ['হরমোনাল ভারসাম্যহীনতা বা পিসিওএস', 'রক্তশূন্যতা বা মানসিক চাপ', 'গর্ভকালীন নিয়মিত চেকআপ প্রয়োজন'],
        tipsEn: ['Track cycle dates and symptoms for 2–3 months', 'Stay hydrated and eat iron-rich foods', 'Keep prenatal or ultrasound reports handy'],
        tipsBn: ['মাসিকের তারিখ ও উপসর্গ নোট করুন', 'পর্যাপ্ত পানি ও আয়রনসমৃদ্ধ খাবার খান', 'আগের রিপোর্ট সাথে রাখুন'],
        redFlagsEn: ['Heavy bleeding soaking a pad every hour', 'Severe lower abdominal pain or fainting in pregnancy'],
        redFlagsBn: ['অতিরিক্ত রক্তক্ষরণ', 'গর্ভাবস্থায় তীব্র তলপেটে ব্যথা বা রক্তপাত'],
      },
      {
        id: 'ent',
        name: 'ENT & Head-Neck',
        bn: 'ইএনটি (নাক-কান-গলা)',
        keywords: ['ear', 'nose', 'throat', 'sinus', 'tonsil', 'sore throat', 'hearing', 'blocked nose', 'snoring', 'কান', 'নাক', 'গলা', 'সাইনাস', 'টনসিল', 'গলাব্যথা'],
        urgency: 'Routine',
        adviceEn: 'Ear pain, sinus blockage, recurring tonsillitis, or throat soreness are best treated by an ENT specialist.',
        adviceBn: 'কানে ব্যথা, সাইনাস, নাক বন্ধ বা বারবার টনসিল/গলাব্যথার জন্য নাক-কান-গলা (ইএনটি) বিশেষজ্ঞ দেখান।',
        causesEn: ['Viral or bacterial throat infection', 'Sinus congestion or allergic rhinitis', 'Earwax buildup or middle-ear inflammation'],
        causesBn: ['ভাইরাল বা ব্যাকটেরিয়াল গলার সংক্রমণ', 'সাইনাস বা অ্যালার্জি', 'কানের ময়লা বা প্রদাহ'],
        tipsEn: ['Gargle gently with warm salt water for sore throat', 'Use steam inhalation for nasal blockage', 'Avoid inserting cotton buds into the ear canal'],
        tipsBn: ['কুসুম গরম লবণ-পানিতে গার্গল করুন', 'নাক বন্ধে গরম ভাপ নিন', 'কানে কটনবাড ঢোকাবেন না'],
        redFlagsEn: ['Difficulty swallowing saliva or breathing', 'High fever with severe one-sided throat/ear swelling'],
        redFlagsBn: ['গিলতে বা শ্বাস নিতে কষ্ট', 'তীব্র জ্বরসহ কান বা গলা ফুলে যাওয়া'],
      },
      {
        id: 'ophthalmology',
        name: 'Ophthalmology',
        bn: 'অফথালমোলজি (চক্ষুরোগ)',
        keywords: ['eye', 'eyes', 'vision', 'blur', 'blurry', 'red eye', 'cataract', 'glasses', 'watery eye', 'chokh', 'চোখ', 'ঝাপসা', 'চশমা', 'ছানি'],
        urgency: 'Routine',
        adviceEn: 'Blurry vision, eye redness, strain, or watering should be checked by an Ophthalmologist with a proper eye exam.',
        adviceBn: 'চোখে ঝাপসা দেখা, লাল হওয়া, ব্যথা বা পানি পড়ার জন্য চক্ষুরোগ বিশেষজ্ঞ দেখানো জরুরি।',
        causesEn: ['Digital eye strain or dry eyes', 'Refractive error (need for glasses)', 'Conjunctivitis or ocular allergy'],
        causesBn: ['অতিরিক্ত স্ক্রিন ব্যবহারে চোখের ক্লান্তি বা শুষ্কতা', 'চশমার পাওয়ার পরিবর্তন', 'চোখ ওঠা বা অ্যালার্জি'],
        tipsEn: ['Follow the 20-20-20 rule during screen use', 'Do not rub itchy or red eyes', 'Avoid unprescribed steroid eye drops'],
        tipsBn: ['২০ মিনিট পরপর দূরে তাকান', 'চোখ কচলাবেন না', 'পরামর্শ ছাড়া স্টেরয়েড আই ড্রপ ব্যবহার করবেন না'],
        redFlagsEn: ['Sudden loss of vision or flashes/floaters', 'Severe eye pain after chemical splash or injury'],
        redFlagsBn: ['হঠাৎ দৃষ্টিশক্তি কমে যাওয়া', 'চোখে আঘাত বা রাসায়নিক লাগার পর তীব্র ব্যথা'],
      },
      {
        id: 'gastroenterology',
        name: 'Gastroenterology',
        bn: 'গ্যাস্ট্রোএন্টারোলজি (পরিপাক ও লিভার)',
        keywords: ['stomach', 'gas', 'gastric', 'acidity', 'heartburn', 'ulcer', 'liver', 'jaundice', 'diarrhea', 'constipation', 'vomit', 'nausea', 'abdomen', 'belly', 'pet', 'পেট', 'গ্যাস', 'গ্যাস্ট্রিক', 'এসিডিটি', 'বমি', 'জন্ডিস', 'ডায়রিয়া', 'কোষ্ঠকাঠিন্য'],
        urgency: 'Routine',
        adviceEn: 'Persistent stomach pain, gastric acidity, bloating, vomiting, or liver/jaundice concerns should be checked by a Gastroenterologist.',
        adviceBn: 'দীর্ঘদিন পেটব্যথা, গ্যাস্ট্রিক/এসিডিটি, পেট ফাঁপা, বমি বা লিভারের সমস্যার জন্য গ্যাস্ট্রোএন্টারোলজিস্ট দেখানো সবচেয়ে ভালো।',
        causesEn: ['Acid reflux or gastritis', 'Food intolerance or mild gut infection', 'Irritable bowel or sluggish digestion'],
        causesBn: ['এসিডিটি বা গ্যাস্ট্রাইটিস', 'খাদ্যজনিত হজমের সমস্যা বা সংক্রমণ', 'অনিয়মিত খাদ্যাভ্যাস'],
        tipsEn: ['Eat smaller, bland, low-oil meals on time', 'Stay hydrated with safe water or ORS', 'Avoid lying flat right after eating'],
        tipsBn: ['অল্প অল্প করে কম তেল-মশলাযুক্ত খাবার খান', 'পর্যাপ্ত বিশুদ্ধ পানি বা ওরস্যালাইন পান করুন', 'খাওয়ার পরপরই শুয়ে পড়বেন না'],
        redFlagsEn: ['Black/bloody stools or vomiting blood', 'Yellow eyes/skin or severe persistent right-sided pain'],
        redFlagsBn: ['কালো/রক্তযুক্ত পায়খানা বা রক্তবমি', 'চোখ হলুদ হওয়া বা তীব্র পেটব্যথা'],
      },
      {
        id: 'endocrinology',
        name: 'Endocrinology & Diabetes',
        bn: 'এন্ডোক্রাইনোলজি (ডায়াবেটিস ও হরমোন)',
        keywords: ['diabetes', 'sugar', 'glucose', 'thyroid', 'insulin', 'hba1c', 'hormone', 'weight gain', 'weight loss', 'ডায়াবেটিস', 'সুগার', 'থাইরয়েড', 'ইনসুলিন', 'হরমোন'],
        urgency: 'Routine',
        adviceEn: 'Blood sugar swings, thyroid imbalance, fatigue with weight change, or HbA1c follow-up are best managed by an Endocrinologist.',
        adviceBn: 'ডায়াবেটিস, থাইরয়েড, ইনসুলিন অ্যাডজাস্টমেন্ট বা হরমোনজনিত সমস্যার জন্য এন্ডোক্রাইনোলজি বিশেষজ্ঞ দেখান।',
        causesEn: ['Elevated fasting/post-meal glucose', 'Hypo- or hyperthyroidism', 'Metabolic or hormonal shift'],
        causesBn: ['রক্তে সুগারের মাত্রা বেড়ে যাওয়া', 'থাইরয়েড হরমোনের তারতম্য', 'মেটাবলিক পরিবর্তন'],
        tipsEn: ['Log fasting and 2-hour post-meal sugar readings', 'Walk 25–30 minutes daily after meals if advised', 'Keep recent HbA1c or TSH reports ready'],
        tipsBn: ['খালি পেটে ও খাওয়ার ২ ঘণ্টা পর সুগার নোট করুন', 'নিয়মিত হাঁটাহাঁটি করুন', 'সাম্প্রতিক HbA1c বা TSH রিপোর্ট সাথে রাখুন'],
        redFlagsEn: ['Very low sugar (<3.9 mmol/L) with sweating/confusion', 'Persistent vomiting with very high sugar'],
        redFlagsBn: ['সুগার অতিরিক্ত কমে যাওয়া বা অজ্ঞান ভাব', 'অতিরিক্ত সুগারের সাথে বমি'],
      },
      {
        id: 'pulmonology',
        name: 'Pulmonology & Chest',
        bn: 'পালমোনোলজি (শ্বাসরোগ ও বক্ষব্যাধি)',
        keywords: ['asthma', 'breath', 'shortness of breath', 'wheezing', 'lungs', 'copd', 'cough', 'phlegm', 'pneumonia', 'tb', 'bronchitis', 'শ্বাস', 'শ্বাসকষ্ট', 'হাঁপানি', 'কাশি', 'কফ', 'ফুসফুস', 'kashi'],
        urgency: 'Prompt (24–48h)',
        adviceEn: 'Ongoing cough, wheezing, asthma flare-ups, or breathing difficulty should be assessed by a Pulmonologist (Chest Specialist).',
        adviceBn: 'দীর্ঘদিন কাশি, হাঁপানি, বুকে শোঁ-শোঁ শব্দ বা শ্বাসকষ্ট হলে পালমোনোলজিস্ট (বক্ষব্যাধি বিশেষজ্ঞ) দেখানো উচিত।',
        causesEn: ['Asthma or airway sensitivity', 'Viral/post-viral bronchitis', 'Dust/smoke allergy or lung infection'],
        causesBn: ['অ্যাজমা বা হাঁপানি', 'ব্রংকাইটিস বা সংক্রমণ', 'ধুলাবালি/ধোঁয়ার অ্যালার্জি'],
        tipsEn: ['Avoid smoke, dust, and strong fragrances', 'Drink warm fluids to loosen mucus', 'Sit upright when breathing feels tight'],
        tipsBn: ['ধোঁয়া ও ধুলাবালি এড়িয়ে চলুন', 'কুসুম গরম পানি বা চা পান করুন', 'শ্বাস নিতে কষ্ট হলে সোজা হয়ে বসুন'],
        redFlagsEn: ['Difficulty speaking full sentences or bluish lips', 'Coughing up blood or rapidly worsening breathlessness'],
        redFlagsBn: ['কথা বলতে হাঁপিয়ে ওঠা বা ঠোঁট নীল হয়ে যাওয়া', 'কাশির সাথে রক্ত পড়া বা তীব্র শ্বাসকষ্ট'],
      },
      {
        id: 'nephrology',
        name: 'Nephrology (Kidney Care)',
        bn: 'নেফ্রোলজি (কিডনি রোগ)',
        keywords: ['kidney', 'creatinine', 'egfr', 'protein', 'dialysis', 'swelling feet', 'foamy urine', 'কিডনি', 'ক্রিয়েটিনিন', 'পা ফোলা'],
        urgency: 'Prompt (24–48h)',
        adviceEn: 'Elevated creatinine, foot/eye puffiness, or foamy urine should be evaluated promptly by a Nephrologist (Kidney Specialist).',
        adviceBn: 'ক্রিয়েটিনিন বেড়ে যাওয়া, পা বা চোখের নিচে ফোলা ভাব বা প্রস্রাবে ফেনা দেখা দিলে নেফ্রোলজিস্ট (কিডনি বিশেষজ্ঞ) দেখান।',
        causesEn: ['Dehydration or urinary strain', 'Blood pressure or diabetes-related kidney stress', 'Electrolyte imbalance'],
        causesBn: ['পানিশূন্যতা', 'উচ্চ রক্তচাপ বা ডায়াবেটিসজনিত কিডনির চাপ', 'লবণ-পানির ভারসাম্যহীনতা'],
        tipsEn: ['Avoid unnecessary painkillers (NSAIDs)', 'Limit excess dietary salt', 'Bring your serum creatinine & urine R/E reports'],
        tipsBn: ['অপ্রয়োজনীয় ব্যথানাশক ওষুধ এড়িয়ে চলুন', 'লবণ কম খান', 'ক্রিয়েটিনিন ও প্রস্রাব পরীক্ষার রিপোর্ট সাথে রাখুন'],
        redFlagsEn: ['Very little or no urination', 'Severe shortness of breath with rapid leg/face swelling'],
        redFlagsBn: ['প্রস্রাব খুব কমে যাওয়া', 'দ্রুত মুখ-পা ফুলে গিয়ে শ্বাসকষ্ট'],
      },
      {
        id: 'urology',
        name: 'Urology',
        bn: 'ইউরোলজি (মূত্রনালি ও প্রোস্টেট)',
        keywords: ['prostate', 'stone', 'kidney stone', 'bladder', 'uti', 'burning urine', 'urine', 'পাথর', 'ইউটিআই', 'প্রস্রাব', 'জ্বালাপোড়া'],
        urgency: 'Prompt (24–48h)',
        adviceEn: 'Burning urination, suspected urinary tract infection (UTI), kidney stones, or prostate symptoms are best evaluated by a Urologist.',
        adviceBn: 'প্রস্রাবে জ্বালাপোড়া, ইউটিআই, কিডনিতে পাথর বা প্রোস্টেটের সমস্যার জন্য ইউরোলজি বিশেষজ্ঞ দেখানো ভালো।',
        causesEn: ['Urinary tract infection (UTI)', 'Kidney or ureteric stone', 'Prostate enlargement in older men'],
        causesBn: ['ইউরিন ইনফেকশন (ইউটিআই)', 'কিডনি বা মূত্রথলিতে পাথর', 'প্রোস্টেট বৃদ্ধি'],
        tipsEn: ['Drink clean water steadily throughout the day', 'Do not hold urine for long periods', 'Avoid overly spicy or caffeinated drinks'],
        tipsBn: ['সারাদিন পর্যাপ্ত পানি পান করুন', 'প্রস্রাব চেপে রাখবেন না', 'অতিরিক্ত ঝাল ও ক্যাফেইন কমান'],
        redFlagsEn: ['High fever with chills and flank pain', 'Inability to pass urine or visible blood in urine'],
        redFlagsBn: ['কাঁপুনিসহ জ্বর ও কোমরের পাশে ব্যথা', 'প্রস্রাব আটকে যাওয়া বা রক্ত পড়া'],
      },
      {
        id: 'dental',
        name: 'Dental & Maxillofacial',
        bn: 'ডেন্টাল (দাঁত ও মুখগহ্বর)',
        keywords: ['tooth', 'teeth', 'gum', 'gums', 'dental', 'cavity', 'toothache', 'jaw', 'wisdom tooth', 'দাঁত', 'মাড়ি', 'দাঁতে ব্যথা'],
        urgency: 'Routine',
        adviceEn: 'Toothache, bleeding gums, sensitivity, or jaw swelling are best checked by a Dental Surgeon before decay or infection spreads.',
        adviceBn: 'দাঁতে ব্যথা, মাড়ি ফোলা/রক্ত পড়া বা গর্ত হলে দ্রুত ডেন্টাল সার্জন দেখিয়ে নেওয়া ভালো।',
        causesEn: ['Dental cavity or enamel sensitivity', 'Gum inflammation (gingivitis)', 'Impacted wisdom tooth'],
        causesBn: ['দাঁতের ক্ষয় বা ক্যাভিটি', 'মাড়ির প্রদাহ', 'আক্কেল দাঁতের চাপ'],
        tipsEn: ['Rinse gently with warm salt water', 'Avoid very hot, cold, or sugary foods on that side', 'Brush softly twice daily'],
        tipsBn: ['কুসুম গরম লবণ-পানিতে কুলকুচি করুন', 'অতিরিক্ত ঠান্ডা/গরম ও মিষ্টি খাবার এড়িয়ে চলুন', 'নরম ব্রাশ দিয়ে দুবেলা দাঁত মাজুন'],
        redFlagsEn: ['Rapid facial/cheek swelling with fever', 'Trouble opening mouth or swallowing'],
        redFlagsBn: ['জ্বরসহ মুখ বা গাল ফুলে যাওয়া', 'মুখ খুলতে বা গিলতে অসুবিধা'],
      },
      {
        id: 'oncology',
        name: 'Oncology (Cancer Care)',
        bn: 'অনকোলজি (ক্যান্সার কেয়ার)',
        keywords: ['cancer', 'tumor', 'lump', 'biopsy', 'chemo', 'oncology', 'ক্যান্সার', 'টিউমার', 'চাকা', 'বায়োপসি'],
        urgency: 'Prompt (24–48h)',
        adviceEn: 'Any unexplained lump, biopsy report review, or oncology follow-up deserves timely evaluation by a board-certified Oncologist.',
        adviceBn: 'অস্বাভাবিক চাকা/টিউমার, বায়োপসি রিপোর্ট রিভিউ বা ক্যান্সার ফলো-আপের জন্য অনকোলজিস্টের সাথে দ্রুত পরামর্শ নিন।',
        causesEn: ['Benign cyst or fibroma (needs testing to confirm)', 'Inflammatory lymph node', 'Early growth requiring specialist biopsy review'],
        causesBn: ['নিরীহ সিস্ট বা টিউমার', 'লিম্ফ নোডের প্রদাহ', 'বিশেষজ্ঞ পরীক্ষার প্রয়োজন এমন কোষবৃদ্ধি'],
        tipsEn: ['Collect all prior pathology, CT/MRI, and biopsy reports', 'Write down dates of symptoms or weight changes', 'Consider bringing a family member for your consultation'],
        tipsBn: ['সব বায়োপসি ও ইমেজিং রিপোর্ট সাথে রাখুন', 'উপসর্গ শুরুর তারিখ লিখে রাখুন', 'পরামর্শের সময় একজন পরিবারের সদস্যকে সাথে রাখুন'],
        redFlagsEn: ['Rapidly growing lump with unexplained weight loss', 'Persistent unexplained bleeding or severe pain'],
        redFlagsBn: ['দ্রুত বড় হওয়া চাকা ও ওজন কমে যাওয়া', 'অস্বাভাবিক রক্তপাত বা তীব্র ব্যথা'],
      },
      {
        id: 'physiotherapy',
        name: 'Physiotherapy & Rehab',
        bn: 'ফিজিওথেরাপি ও পুনর্বাসন',
        keywords: ['physio', 'therapy', 'rehab', 'stiff', 'frozen shoulder', 'sciatica', 'posture', 'recovery', 'ফিজিও', 'ফিজিওথেরাপি', 'ব্যায়াম', 'জমে যাওয়া'],
        urgency: 'Routine',
        adviceEn: 'Muscle stiffness, frozen shoulder, sciatica, or post-injury recovery benefit greatly from guided assessment by a Physiotherapist.',
        adviceBn: 'মাংসপেশির জড়তা, ফ্রোজেন শোল্ডার, সায়াটিকা বা আঘাত পরবর্তী সুস্থতার জন্য ফিজিওথেরাপিস্ট দেখানো খুবই কার্যকর।',
        causesEn: ['Muscular tightness or sedentary posture', 'Repetitive movement strain', 'Post-fracture or surgery stiffness'],
        causesBn: ['পেশির টান বা দীর্ঘক্ষণ বসে থাকা', 'একই কাজের পুনরাবৃত্ত চাপ', 'আঘাত বা অপারেশন পরবর্তী জড়তা'],
        tipsEn: ['Use gentle heat before light stretching', 'Do not force painful movements', 'Adjust chair and desk ergonomics'],
        tipsBn: ['হালকা স্ট্রেচিংয়ের আগে গরম সেঁক নিন', 'ব্যথা বাড়ে এমন নড়াচড়া জোর করে করবেন না', 'বসার ভঙ্গি ঠিক করুন'],
        redFlagsEn: ['Sudden progressive weakness in limbs', 'Loss of bladder/bowel control'],
        redFlagsBn: ['হঠাৎ হাত-পা দুর্বল হয়ে যাওয়া', 'প্রস্রাব-পায়খানার নিয়ন্ত্রণ হারানো'],
      },
      {
        id: 'psychiatry',
        name: 'Psychiatry & Mental Health',
        bn: 'সাইকিয়াট্রি (মানসিক স্বাস্থ্য)',
        keywords: ['anxiety', 'depression', 'stress', 'panic', 'sleep', 'insomnia', 'sad', 'mental', 'overthinking', 'fear', 'মানসিক', 'ঘুম', 'চিন্তা', 'দুশ্চিন্তা', 'হতাশা', 'অনিদ্রা'],
        urgency: 'Routine',
        adviceEn: 'Ongoing stress, anxiety, low mood, panic episodes, or poor sleep are real health concerns — speaking with a Psychiatrist in a private, supportive session helps enormously.',
        adviceBn: 'অতিরিক্ত দুশ্চিন্তা, মানসিক চাপ, ঘুমের সমস্যা বা মন খারাপ দীর্ঘস্থায়ী হলে একজন মনোরোগ বিশেষজ্ঞের (সাইকিয়াট্রিস্ট) সাথে কথা বলা খুবই উপকারী।',
        causesEn: ['Chronic stress or burnout', 'Anxiety or depressive disorder', 'Disrupted sleep rhythm'],
        causesBn: ['দীর্ঘমেয়াদি মানসিক চাপ', 'অ্যাংজাইটি বা ডিপ্রেশন', 'ঘুমের অনিয়ম'],
        tipsEn: ['Try slow box breathing (4s in, 4s hold, 4s out)', 'Keep a consistent sleep window with less late caffeine', 'Talk openly with someone you trust'],
        tipsBn: ['ধীরে ধীরে গভীর শ্বাস নেওয়ার ব্যায়াম করুন', 'রাতের দিকে চা/কফি কমিয়ে নির্দিষ্ট সময়ে ঘুমান', 'বিশ্বস্ত কারো সাথে মনের কথা বলুন'],
        redFlagsEn: ['Thoughts of self-harm or feeling unsafe', 'Severe panic or inability to sleep for several days'],
        redFlagsBn: ['নিজের ক্ষতি করার চিন্তা আসা', 'টানা কয়েকদিন ঘুমাতে না পারা বা তীব্র প্যানিক'],
      },
      {
        id: 'general-medicine',
        name: 'General Medicine',
        bn: 'জেনারেল মেডিসিন (সাধারণ রোগ)',
        keywords: ['fever', 'cold', 'flu', 'viral', 'weak', 'weakness', 'fatigue', 'body ache', 'dengue', 'typhoid', 'infection', 'tired', 'jor', 'jwar', 'জ্বর', 'ঠান্ডা', 'সর্দি', 'দুর্বল', 'ক্লান্ত', 'গা ব্যথা', 'ডেঙ্গু'],
        urgency: 'Routine',
        adviceEn: 'For fever, body ache, cold/flu, fatigue, or general checkups, a General Medicine specialist is the right first doctor to evaluate you and guide tests if needed.',
        adviceBn: 'জ্বর, সর্দি, গা ব্যথা, দুর্বলতা বা সাধারণ স্বাস্থ্য পরীক্ষার জন্য জেনারেল মেডিসিন বিশেষজ্ঞ দেখানো সবচেয়ে ভালো।',
        causesEn: ['Seasonal viral infection or flu', 'Dehydration, fatigue, or nutritional gap', 'Bacterial infection if fever persists'],
        causesBn: ['সিজনাল ভাইরাল জ্বর বা সর্দি', 'পানিশূন্যতা বা ক্লান্তি', 'দীর্ঘস্থায়ী জ্বরের ক্ষেত্রে সংক্রমণ'],
        tipsEn: ['Drink plenty of fluids and get full rest', 'Record temperature every 6–8 hours', 'Avoid self-starting antibiotics without a doctor'],
        tipsBn: ['পর্যাপ্ত পানি/তরল পান করুন ও বিশ্রাম নিন', '৬–৮ ঘণ্টা পরপর জ্বর মাপুন', 'ডাক্তারের পরামর্শ ছাড়া অ্যান্টিবায়োটিক খাবেন না'],
        redFlagsEn: ['High fever lasting more than 3 days', 'Severe headache, bleeding spots, or breathing trouble'],
        redFlagsBn: ['৩ দিনের বেশি উচ্চ জ্বর থাকা', 'তীব্র মাথাব্যথা, র‍্যাশ/রক্তপাত বা শ্বাসকষ্ট'],
      },
    ];

    const matchedDeptRule = deptRules.find((r) =>
      r.keywords.some((kw) => lower.includes(kw.toLowerCase()))
    );
    if (matchedDeptRule) {
      draft.departmentId = matchedDeptRule.id;
      if (!draft.reason) draft.reason = rawMsg.slice(0, 280);
    }

    // Helper: format a doctor's Online & Offline schedule clearly
    const formatDoctorSchedule = (d: (typeof db.doctors)[number]) => {
      const onlineSlots = d.slots.filter((s) => s.available && s.mode === 'Online Video');
      const offlineSlots = d.slots.filter((s) => s.available && s.mode === 'In-Person');
      const onlineText =
        onlineSlots.length > 0
          ? onlineSlots.map((s) => `${s.day} ${s.time}`).join(', ')
          : d.modes.includes('Online Video')
          ? '5:00 PM – 9:00 PM'
          : t('উপলব্ধ নয়', 'Not available');
      const offlineText =
        offlineSlots.length > 0
          ? offlineSlots.map((s) => `${s.day} ${s.time}`).join(', ')
          : d.modes.includes('In-Person')
          ? '10:00 AM – 2:00 PM'
          : t('উপলব্ধ নয়', 'Not available');
      return { onlineSlots, offlineSlots, onlineText, offlineText };
    };

    // Match explicit doctor name (from text or existing draft)
    const explicitDoctor = db.doctors.find((d) => {
      if (d.suspended) return false;
      const fullNorm = d.name.toLowerCase().replace(/^dr\.\s*/, '').trim();
      if (lower.includes(fullNorm) || lower.includes(d.name.toLowerCase())) return true;
      const tokens = fullNorm.split(/\s+/).filter((tok) => tok.length >= 4);
      return tokens.some((tok) => new RegExp(`\\b${tok}\\b`, 'i').test(lower));
    });
    if (explicitDoctor) {
      draft.doctorId = explicitDoctor.id;
      draft.departmentId = explicitDoctor.departmentId;
      if (!draft.city) draft.city = explicitDoctor.city;
    }

    // Detect mode choice (Online Video vs In-Person / Offline)
    const wantsOnline = /\b(online|video|telehealth|অনলাইন|ভিডিও)\b/i.test(rawMsg) || lower.includes('অনলাইন') || lower.includes('ভিডিও');
    const wantsOffline = /\b(offline|in-person|in person|chamber|hospital|visit|অফলাইন|চেম্বার|সরাসরি)\b/i.test(rawMsg) || lower.includes('অফলাইন') || lower.includes('চেম্বার');
    if (wantsOnline && !wantsOffline) draft.mode = 'Online Video';
    else if (wantsOffline && !wantsOnline) draft.mode = 'In-Person';

    // Normalize Bangla digits (০-৯) to ASCII digits (0-9) for reliable time/date parsing
    const asciiMsg = rawMsg.replace(/[০-৯]/g, (ch) =>
      String('০১২৩৪৫৬৭৮৯'.indexOf(ch))
    );
    const asciiLower = asciiMsg.toLowerCase();

    // Detect explicit time choice (supports "2:15 PM", "5.30 pm", "5 p.m.", "17:00", "সকাল ১০টা", "বিকাল ৫টা", "রাত ৮টা", "bikal 5")
    const parseExplicitTime = (): string | undefined => {
      // 1) 12-hour format with AM/PM (colon or dot separator)
      const match12 = asciiMsg.match(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/i);
      if (match12) {
        const hr = Number(match12[1]);
        const min = match12[2] || '00';
        const mer = match12[3].toLowerCase().startsWith('p') ? 'PM' : 'AM';
        if (hr >= 1 && hr <= 12 && Number(min) <= 59) {
          return `${hr}:${min} ${mer}`;
        }
      }
      // 2) Bangla / Banglish period + hour (e.g. "সকাল ১০টা", "বিকাল ৫:৩০", "রাত ৮টা", "sokal 10", "bikal 5")
      const bnPeriodMatch = asciiLower.match(
        /(সকাল|সকালে|ভোর|দুপুর|দুপুরে|বিকাল|বিকালে|বিকেল|বিকেলে|সন্ধ্যা|সন্ধ্যায়|রাত|রাতে|sokal|sokale|dupur|dupure|bikal|bikale|bikel|shondha|sondha|rat|rate|raat)\s*(\d{1,2})(?:[:.](\d{2}))?/i
      );
      if (bnPeriodMatch) {
        const period = bnPeriodMatch[1];
        let hr = Number(bnPeriodMatch[2]);
        const min = bnPeriodMatch[3] || '00';
        const isMorning = /সকাল|ভোর|sokal/.test(period);
        if (hr >= 1 && hr <= 12 && Number(min) <= 59) {
          const mer = isMorning && hr < 12 ? 'AM' : 'PM';
          return `${hr}:${min} ${mer}`;
        }
      }
      // 3) 24-hour HH:MM (e.g. 17:00, 19:30, 14:00)
      const match24 = asciiMsg.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
      if (match24) {
        const rawHr = Number(match24[1]);
        const min = match24[2];
        if (rawHr >= 13) {
          return `${rawHr - 12}:${min} PM`;
        }
        if (rawHr === 12) {
          return `12:${min} PM`;
        }
        if (rawHr === 0) {
          return `12:${min} AM`;
        }
        // Only treat bare AM/PM-less HH:MM as time when user is actively picking a slot
        if (draft.active) {
          return `${rawHr}:${min} ${rawHr >= 8 && rawHr <= 11 ? 'AM' : 'PM'}`;
        }
      }
      return undefined;
    };
    const parsedTime = parseExplicitTime();
    if (parsedTime) draft.time = parsedTime;

    // Detect if user wants AI to auto-pick the best/earliest available doctor & slot
    const wantsQuickBooking =
      /\b(any doctor|any specialist|any time|anytime|any slot|first available|earliest|asap|book now|book it|confirm now|jekono|ekhon|taratari)\b/i.test(
        asciiLower
      ) ||
      lower.includes('যেকোনো') ||
      lower.includes('যেকোন') ||
      lower.includes('যে কোনো') ||
      lower.includes('তাড়াতাড়ি') ||
      lower.includes('এখনই বুক') ||
      lower.includes('প্রথম স্লট');

    // Detect date choice
    const parseDateLabel = (): string | undefined => {
      const isoMatch = rawMsg.match(/\b(\d{4}-\d{2}-\d{2})\b/);
      if (isoMatch) {
        const dt = new Date(`${isoMatch[1]}T12:00:00`);
        if (!Number.isNaN(dt.getTime())) {
          return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
        }
      }
      const dayMonthMatch = rawMsg.match(/\b(\d{1,2})\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*/i);
      if (dayMonthMatch) {
        return `${dayMonthMatch[1].padStart(2, '0')} ${dayMonthMatch[2].slice(0, 3).replace(/^./, (c) => c.toUpperCase())} 2026`;
      }
      if (lower.includes('day after') || lower.includes('পরশু') || /\bporshu\b/i.test(lower)) {
        return new Date(Date.now() + 2 * 86400000).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
      }
      if (lower.includes('today') || lower.includes('আজকে') || /\b(ajke|aj)\b/i.test(lower)) {
        return new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
      }
      if (
        lower.includes('tomorrow') ||
        lower.includes('আগামীকাল') ||
        /(^|\s)কাল(\s|$)/.test(lower) ||
        /\b(kal|kalke|agamikal)\b/i.test(lower)
      ) {
        return new Date(Date.now() + 86400000).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
      }
      return undefined;
    };
    const parsedDate = parseDateLabel();
    if (parsedDate) draft.date = parsedDate;

    // Reset booking draft if user says cancel/stop
    if (/\b(cancel booking|reset|stop|nevermind)\b/i.test(lower) || lower.includes('বাতিল')) {
      res.json({
        lang,
        draft: null,
        reply: t(
          'ঠিক আছে, বুকিং প্রক্রিয়াটি বাতিল করা হয়েছে। আপনি অন্য কোনো প্রশ্ন করতে বা নতুন করে অ্যাপয়েন্টমেন্ট বুক করতে পারেন।',
          'Okay, I cleared the booking request. Ask me anything else or start a new appointment anytime.'
        ),
        recommendedDoctors: [],
      });
      return;
    }

    // Check daily vitals trend query
    const askingVitals =
      ['vital', 'blood pressure', 'bp', 'heart rate', 'glucose', 'bmi', 'sugar', 'প্রেসার', 'সুগার'].some(
        (kw) => lower.includes(kw)
      ) &&
      (lower.includes('my') || lower.includes('amar') || lower.includes('আমার') || lower.includes('check') || lower.includes('trend') || lower.includes('কেমন'));

    if (askingVitals && !draft.active) {
      if (!patient) {
        res.json({
          lang,
          requiresAuth: true,
          redirectToLogin: false,
          reply: t(
            'আপনার ডেইলি ভাইটাল (BP, Heart Rate, Glucose, BMI) দেখতে অনুগ্রহ করে আগে Patient Account এ লগইন করুন।',
            'Please sign in to your Patient Account to view your daily vitals trend.'
          ),
          recommendedDoctors: [],
        });
        return;
      }
      const vitals = db.vitals
        .filter((v) => v.patientId === patient.id)
        .sort((a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt));
      if (vitals.length === 0) {
        res.json({
          lang,
          reply: t(
            `${patient.name}, আপনার এখনো কোনো ডেইলি ভাইটাল সেভ করা নেই। Patient Portal থেকে আপনার রিডিং আপডেট করুন, আমি সাথে সাথে জানিয়ে দেব ভালোর দিকে যাচ্ছে না খারাপের দিকে।`,
            `${patient.name}, you have not logged any daily vitals yet. Update your Blood Pressure, Heart Rate, Fasting Glucose, and BMI in the Patient Portal and I will analyze your trend right away.`
          ),
          recommendedDoctors: [],
        });
        return;
      }
      const analysis = evaluateVitals(vitals[0], vitals[1] ?? null);
      res.json({
        lang,
        reply: t(analysis.summaryBn, analysis.summaryEn),
        vitalsSummary: analysis,
        recommendedDoctors: db.doctors
          .filter((d) => !d.suspended && d.departmentId === analysis.recommendedDepartmentId)
          .slice(0, 2),
      });
      return;
    }

    // Check booking intent (includes common typos, voice phrases, English & Banglish triggers)
    const isBookingTrigger =
      draft.active ||
      [
        'book', 'booking', 'boking', 'bokking', 'booke', 'bok ',
        'appointment', 'appoinment', 'apointment', 'apoinment', 'apointmnt', 'appoinmnt',
        'schedule', 'slot', 'reserve', 'serial',
        'see doctor', 'see a doctor', 'need doctor', 'need a doctor', 'consult a doctor',
        'daktar dekhate', 'daktar dekhabo', 'doctor lagbe', 'daktar lagbe',
        'বুক', 'অ্যাপয়েন্টমেন্ট', 'অ্যাপোয়েন্টমেন্ট', 'এপয়েন্টমেন্ট',
        'সিরিয়াল', 'দেখাতে চাই', 'দেখাবো', 'dekhate', 'dekhabo',
      ].some((kw) => lower.includes(kw));

    const deptId = draft.departmentId || matchedDeptRule?.id;
    const deptRule = deptRules.find((r) => r.id === deptId);
    const problemOptions =
      lang === 'bn'
        ? ['জ্বর ও কাশি', 'বুকে ব্যথা / প্রেসার', 'মাথাব্যথা / মাইগ্রেন', 'শিশু সমস্যা', 'ত্বকের সমস্যা', 'গ্যাস্ট্রিক / পেটব্যথা', 'হাঁটু / কোমর ব্যথা', 'ডায়াবেটিস / থাইরয়েড']
        : ['Fever & Cough', 'Chest Pain / BP', 'Headache / Migraine', 'Child Care', 'Skin / Allergy', 'Stomach / Gastric', 'Joint / Back Pain', 'Diabetes / Thyroid'];

    if (isBookingTrigger) {
      // Show clear inline login button in chat instead of abruptly redirecting mid-chat
      if (!patient || patient.role !== 'patient') {
        res.json({
          lang,
          draft: null,
          requiresAuth: true,
          redirectToLogin: false,
          reply: t(
            'অ্যাপয়েন্টমেন্ট বুক করার জন্য অনুগ্রহ করে আগে আপনার **Patient Account** এ লগইন করুন। নিচের বাটনে ক্লিক করে লগইন করলেই আমি সাথে সাথে আপনার অ্যাপয়েন্টমেন্ট বুক করে দেব।',
            'Please sign in to your **Patient Account** first so I can confirm and save your appointment. Tap the button below to log in.'
          ),
          recommendedDoctors: [],
        });
        return;
      }

      draft.active = true;

      // Step 1a: Neither city nor problem/doctor specified — ask BOTH together!
      if (!draft.city && !deptId && !draft.doctorId) {
        res.json({
          lang,
          draft,
          bookingStep: 'city-and-problem',
          cityOptions: cityList,
          problemOptions,
          reply: t(
            'অ্যাপয়েন্টমেন্ট বুক করার জন্য অনুগ্রহ করে আমাকে দুটি তথ্য দিন:\n\n১) আপনি **কোন শহরে** ডাক্তার দেখাতে চান?\n২) আপনার **কী সমস্যা** হচ্ছে (যার জন্য ডাক্তার দেখাবেন)?\n\nতথ্যগুলো বললে আমি আপনার সমস্যার জন্য সেরা বিশেষজ্ঞ ও তাঁদের **অনলাইন ও অফলাইন সময়সূচি** সাজেস্ট করব।',
            'To help you book the right specialist, please tell me two things:\n\n1) Which **city** would you like to book in?\n2) What **health problem or symptom** do you need to see a doctor for?\n\nOnce you share both, I will suggest matching specialists along with their **Online and Offline timings**.'
          ),
          recommendedDoctors: [],
        });
        return;
      }

      // Step 1b: Problem known, city still missing — recommend specialty & ask city
      if (!draft.city) {
        const deptNameText = deptRule ? (lang === 'bn' ? deptRule.bn : deptRule.name) : t('বিশেষজ্ঞ', 'specialist');
        res.json({
          lang,
          draft,
          bookingStep: 'city',
          cityOptions: cityList,
          reply: t(
            `আপনার সমস্যার জন্য **${deptNameText}** দেখানো সবচেয়ে ভালো হবে।\n\nএখন দয়া করে জানান আপনি **কোন শহরে** অ্যাপয়েন্টমেন্ট বুক করতে চান? আমি সেই শহরের সেরা ডাক্তারদের **অনলাইন ও অফলাইন সময়** দেখিয়ে দেব।`,
            `Based on your problem, a **${deptNameText}** would be the best fit.\n\nNow please tell me which **city** you want to book in, and I will show you available specialists with their **Online and Offline schedules**.`
          ),
          recommendedDoctors: [],
        });
        return;
      }

      // Step 1c: City known, problem/doctor still missing — ask what problem + show city doctors
      if (!deptId && !draft.doctorId) {
        const cityDocsPreview = db.doctors
          .filter((d) => !d.suspended && d.city.toLowerCase() === draft.city!.toLowerCase())
          .slice(0, 4);
        res.json({
          lang,
          draft,
          bookingStep: 'problem',
          problemOptions,
          recommendedDoctors: cityDocsPreview,
          reply: t(
            `দারুণ! আপনি **${draft.city}** শহর বেছে নিয়েছেন।\n\nএবার জানান আপনার **কী সমস্যা** হচ্ছে (যেমন: জ্বর, বুকে ব্যথা, মাথাব্যথা, ত্বকের সমস্যা, শিশু সমস্যা) — তাহলে আমি সঠিক বিশেষজ্ঞ সাজেস্ট করব। অথবা নিচে **${draft.city}** শহরের একজন ডাক্তার বেছে নিতে পারেন:`,
            `Great, you selected **${draft.city}**!\n\nNow tell me what **problem or symptom** you need a doctor for (for example: fever, chest pain, headache, skin allergy, or child care) so I can recommend the best specialist. You can also select a doctor in **${draft.city}** below:`
          ),
        });
        return;
      }

      // Filter verified doctors by selected city (and department if known)
      const cityDoctors = db.doctors.filter(
        (d) => !d.suspended && d.city.toLowerCase() === draft.city!.toLowerCase()
      );
      const deptInCity = deptId
        ? cityDoctors.filter((d) => d.departmentId === deptId)
        : cityDoctors;
      const availableDocs =
        deptInCity.length > 0
          ? deptInCity.slice(0, 4)
          : cityDoctors.length > 0
          ? cityDoctors.slice(0, 4)
          : db.doctors.filter((d) => !d.suspended && (!deptId || d.departmentId === deptId)).slice(0, 4);

      // Step 2: Match selected doctor — or auto-select best match on one-shot / quick booking!
      let selectedDoctor = draft.doctorId
        ? db.doctors.find((d) => d.id === draft.doctorId && !d.suspended)
        : undefined;
      if (
        !selectedDoctor &&
        availableDocs.length > 0 &&
        (wantsQuickBooking || Boolean(draft.mode && (draft.time || draft.date)))
      ) {
        selectedDoctor = availableDocs[0];
        draft.doctorId = selectedDoctor.id;
        if (!draft.departmentId) draft.departmentId = selectedDoctor.departmentId;
      }
      if (!selectedDoctor) {
        const listLines = availableDocs.map((d, i) => {
          const sched = formatDoctorSchedule(d);
          return t(
            `${i + 1}. **${d.name}** (${d.specialty}, ${d.hospital} · ফি ৳${d.fee.toLocaleString()})\n   • অনলাইন সময়: ${sched.onlineText}\n   • অফলাইন চেম্বার: ${sched.offlineText}`,
            `${i + 1}. **${d.name}** (${d.specialty}, ${d.hospital} · Fee ৳${d.fee.toLocaleString()})\n   • Online: ${sched.onlineText}\n   • Offline Chamber: ${sched.offlineText}`
          );
        });
        const problemHint = deptRule
          ? t(` আপনার সমস্যার (${deptRule.bn}) জন্য নিচে সেরা`, ` Best matching **${deptRule.name}**`)
          : '';
        res.json({
          lang,
          draft,
          bookingStep: 'doctor',
          recommendedDoctors: availableDocs,
          reply: t(
            `**${draft.city}** শহরে${problemHint} ডাক্তাররা উপলব্ধ আছেন:\n\n${listLines.join('\n\n')}\n\nআপনি **কোন ডাক্তার**, **অনলাইন নাকি ইন-পারসন (অফলাইন)** এবং **কোন সময়টি** বেছে নিতে চান?`,
            `Here are${problemHint} specialists available in **${draft.city}** with their Online & Offline timings:\n\n${listLines.join('\n\n')}\n\nPlease tell me **which doctor** you want, whether you prefer **Online Video or In-Person (Offline)**, and your **preferred time slot**.`
          ),
        });
        return;
      }

      const sched = formatDoctorSchedule(selectedDoctor);

      // Step 3: Ask Online Video vs In-Person (Offline) — or default to Online Video on quick booking
      if (!draft.mode && wantsQuickBooking) {
        draft.mode = selectedDoctor.modes.includes('Online Video') ? 'Online Video' : 'In-Person';
      }
      if (!draft.mode) {
        res.json({
          lang,
          draft,
          bookingStep: 'mode',
          modeOptions: [
            { label: 'Online Video', value: 'Online Video' },
            { label: 'In-Person (Offline)', value: 'In-Person' },
          ],
          recommendedDoctors: [selectedDoctor],
          reply: t(
            `আপনি **${selectedDoctor.name}** (${selectedDoctor.specialty}, ${selectedDoctor.hospital}) বেছে নিয়েছেন।\n\n• **অনলাইন ভিডিও সময়:** ${sched.onlineText}\n• **অফলাইন চেম্বার সময়:** ${sched.offlineText}\n\nআপনি কি **অনলাইন ভিডিও** নাকি **ইন-পারসন (অফলাইন)** বুক করতে চান?`,
            `You selected **${selectedDoctor.name}** (${selectedDoctor.specialty}, ${selectedDoctor.hospital}).\n\n• **Online Video times:** ${sched.onlineText}\n• **Offline Chamber times:** ${sched.offlineText}\n\nWould you like to book **Online Video** or **In-Person (Offline)**?`
          ),
        });
        return;
      }

      // Step 4: Ask exact Time Slot for chosen doctor & mode!
      const modeSlots =
        draft.mode === 'Online Video' ? sched.onlineSlots : sched.offlineSlots;
      const fallbackTimes =
        draft.mode === 'Online Video'
          ? [
              { date: parsedDate || new Date(Date.now() + 86400000).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }), time: '5:00 PM' },
              { date: parsedDate || new Date(Date.now() + 86400000).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }), time: '7:00 PM' },
              { date: parsedDate || new Date(Date.now() + 86400000).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }), time: '8:30 PM' },
            ]
          : [
              { date: parsedDate || new Date(Date.now() + 86400000).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }), time: '10:30 AM' },
              { date: parsedDate || new Date(Date.now() + 86400000).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }), time: '12:00 PM' },
              { date: parsedDate || new Date(Date.now() + 86400000).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }), time: '4:00 PM' },
            ];
      const slotOptions =
        modeSlots.length > 0
          ? modeSlots.map((s) => ({ date: s.date, time: s.time, label: `${s.date} · ${s.time}` }))
          : fallbackTimes.map((s) => ({ date: s.date, time: s.time, label: `${s.date} · ${s.time}` }));

      // Step 4: Auto-pick earliest slot when user requests quick/anytime booking
      if (!draft.time && wantsQuickBooking && slotOptions.length > 0) {
        draft.date = draft.date || slotOptions[0].date;
        draft.time = slotOptions[0].time;
      }
      if (!draft.time) {
        const modeLabel =
          draft.mode === 'Online Video'
            ? t('অনলাইন ভিডিও', 'Online Video')
            : t('ইন-পারসন (অফলাইন)', 'In-Person (Offline)');
        res.json({
          lang,
          draft,
          bookingStep: 'time',
          slotOptions,
          recommendedDoctors: [selectedDoctor],
          reply: t(
            `দারুণ! **${selectedDoctor.name}** এর সাথে **${modeLabel}** এর উপলব্ধ সময়সূচি:\n${slotOptions.map((s) => `• ${s.label}`).join('\n')}\n\nআপনার পছন্দের সময়টি বলুন বা নিচে ক্লিক করুন, আমি সাথে সাথে বুক করে দেব।`,
            `Great! Here are the available **${modeLabel}** times for **${selectedDoctor.name}**:\n${slotOptions.map((s) => `• ${s.label}`).join('\n')}\n\nPick or type your preferred time and I will complete the booking right away.`
          ),
        });
        return;
      }

      // Commit the real appointment!
      const finalDate =
        draft.date ||
        modeSlots.find((s) => s.time.toLowerCase() === draft.time!.toLowerCase())?.date ||
        slotOptions[0]?.date ||
        new Date(Date.now() + 86400000).toLocaleDateString('en-GB', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        });
      const finalMode: ConsultationMode = draft.mode;
      const isOnline = finalMode === 'Online Video';
      const nowIso = new Date().toISOString();
      const deadlineIso = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
      const tokenNumber = `MN-2026-${Math.floor(1000 + Math.random() * 8999)}`;

      const newApt = {
        id: createId('apt'),
        doctorId: selectedDoctor.id,
        doctorName: selectedDoctor.name,
        specialty: selectedDoctor.specialty,
        doctorAvatar: selectedDoctor.avatar,
        hospital: selectedDoctor.hospital,
        city: selectedDoctor.city,
        date: finalDate,
        time: draft.time,
        mode: finalMode,
        status: 'Upcoming' as const,
        fee: selectedDoctor.fee,
        reason: draft.reason || 'Consultation booked via MediNova AI Guide',
        tokenNumber,
        patientId: patient.id,
        patientName: patient.name,
        paymentStatus: 'Unpaid' as const,
        createdAt: nowIso,
        paymentDeadlineAt: deadlineIso,
        bookedViaAi: true,
        bookingRef: tokenNumber,
      };

      db.appointments.unshift(newApt);
      // Reserve matching slot on doctor profile so others cannot double-book the same slot
      if (Array.isArray(selectedDoctor.slots)) {
        const matchedSlot = selectedDoctor.slots.find(
          (s) =>
            s.available &&
            s.time.toLowerCase() === newApt.time.toLowerCase() &&
            (s.date.toLowerCase() === finalDate.toLowerCase() || s.mode === finalMode)
        );
        if (matchedSlot) {
          matchedSlot.available = false;
        }
      }
      const deadlineLabel = new Date(deadlineIso).toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
      });
      saveDb();
      emitDataChange(['appointments', 'slots', 'doctors'], 'AI booked appointment');

      res.status(201).json({
        lang,
        draft: null,
        bookedAppointment: newApt,
        recommendedDoctors: [selectedDoctor],
        reply: t(
          `আপনার **${finalMode}** অ্যাপয়েন্টমেন্ট সফলভাবে বুক হয়েছে! নিচে আপনার **Appointment Booking Receipt** দেওয়া হলো।\n\n⚠️ **গুরুত্বপূর্ণ:** অনুগ্রহ করে **২ ঘণ্টার মধ্যে (${deadlineLabel} এর আগে)** পেমেন্ট সম্পন্ন করুন। **২ ঘণ্টার মধ্যে পেমেন্ট না করলে আপনার অ্যাপয়েন্টমেন্টটি অটোমেটিকভাবে বাতিল (Auto-Cancelled) হয়ে যাবে।**\nকোনো কারণে ডাক্তার দেখাতে মিস করলে **৬০% টাকা রিফান্ড** ক্লেইম করতে পারবেন।`,
          `Your **${finalMode}** appointment is booked! Your **Appointment Booking Receipt** is shown below.\n\n⚠️ **Important:** Please complete payment within **2 hours (before ${deadlineLabel})**. **If payment is not completed within 2 hours, your appointment will be automatically cancelled.**\nIf you miss the consultation, you can claim a **60% refund**.`
        ),
      });
      return;
    }

    // Symptom / Health Question — Try real Gemini AI first, fall back cleanly to accurate 18-dept clinical knowledge
    const targetCity = draft.city || patient?.city || '';
    const fallbackDept = deptRule ?? deptRules.find((r) => r.id === 'general-medicine')!;

    let aiResult: Awaited<ReturnType<typeof runHealthTriage>> | null = null;
    try {
      aiResult = await runHealthTriage(rawMsg, [], lang, targetCity || undefined);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'AI_UNAVAILABLE';
      console.warn('[MediNova AI Guide] Using clinical knowledge fallback:', errMsg);
    }

    const chosenDeptId = aiResult?.departmentId && db.departments.some((d) => d.id === aiResult!.departmentId)
      ? aiResult.departmentId
      : fallbackDept.id;
    const chosenDeptRule = deptRules.find((r) => r.id === chosenDeptId) ?? fallbackDept;
    const chosenDeptName = aiResult?.departmentName || (lang === 'bn' ? chosenDeptRule.bn : chosenDeptRule.name);

    const cityMatches = targetCity
      ? db.doctors.filter(
          (d) =>
            !d.suspended &&
            d.departmentId === chosenDeptId &&
            d.city.toLowerCase() === targetCity.toLowerCase()
        )
      : [];
    const fallbackDeptDocs = db.doctors.filter(
      (d) => !d.suspended && d.departmentId === chosenDeptId
    );
    const geminiDocs = aiResult?.recommendedDoctorIds
      ? db.doctors.filter((d) => aiResult!.recommendedDoctorIds.includes(d.id) && !d.suspended && d.departmentId === chosenDeptId)
      : [];

    const recommendedDoctors = explicitDoctor
      ? [explicitDoctor, ...fallbackDeptDocs.filter((d) => d.id !== explicitDoctor.id)].slice(0, 3)
      : [...cityMatches, ...geminiDocs.filter((d) => !cityMatches.some((c) => c.id === d.id)), ...fallbackDeptDocs.filter((d) => !cityMatches.some((c) => c.id === d.id) && !geminiDocs.some((g) => g.id === d.id))].slice(0, 3);

    const schedulePreview = recommendedDoctors
      .map((d) => {
        const sc = formatDoctorSchedule(d);
        return `• **${d.name}** (${d.city}, ${d.hospital} · ৳${d.fee.toLocaleString()}) — Online: ${sc.onlineText} | Offline: ${sc.offlineText}`;
      })
      .join('\n');

    const clinicalSummary = aiResult?.summary
      ? aiResult.summary
      : t(chosenDeptRule.adviceBn, chosenDeptRule.adviceEn);

    const reply = t(
      `${clinicalSummary}\n\nপ্রস্তাবিত বিভাগ: **${chosenDeptName}**\n${schedulePreview}\n\nঅ্যাপয়েন্টমেন্ট বুক করতে বলুন **"অ্যাপয়েন্টমেন্ট বুক করবো"** — আমি আপনার শহর, অনলাইন/ইন-পারসন ও সময় জেনে বুক করে দেব।`,
      `${clinicalSummary}\n\nRecommended Department: **${chosenDeptName}**\n${schedulePreview}\n\nTo book, just say **"Book an appointment"** — I'll ask your city and concern, match online or clinic slots, and confirm your booking.`
    );

    res.json({
      lang,
      departmentId: chosenDeptId,
      departmentName: chosenDeptName,
      urgency: aiResult?.urgency ?? chosenDeptRule.urgency,
      possibleCauses: aiResult?.possibleCauses ?? (lang === 'bn' ? chosenDeptRule.causesBn : chosenDeptRule.causesEn),
      selfCareTips: aiResult?.selfCareTips ?? (lang === 'bn' ? chosenDeptRule.tipsBn : chosenDeptRule.tipsEn),
      redFlags: aiResult?.redFlags ?? (lang === 'bn' ? chosenDeptRule.redFlagsBn : chosenDeptRule.redFlagsEn),
      recommendedDoctors,
      reply,
    });
  });

  // ---------------------------------------------------------------------------
  // Real Gemini AI Health Assistant Endpoint (Bangla / English)
  // ---------------------------------------------------------------------------
  app.post('/api/ai/triage', async (req, res) => {
    const message = sanitizeString(req.body?.message, 1500);
    if (!message) {
      res.status(400).json({ error: 'Please enter a symptom or health question.' });
      return;
    }
    const history = Array.isArray(req.body?.history)
      ? req.body.history
          .filter(
            (m: unknown): m is { role: 'user' | 'assistant'; text: string } =>
              Boolean(m) &&
              typeof m === 'object' &&
              ((m as { role?: string }).role === 'user' ||
                (m as { role?: string }).role === 'assistant') &&
              typeof (m as { text?: unknown }).text === 'string'
          )
          .slice(-6)
      : [];

    try {
      const detectedLang = detectMessageLanguage(message);
      const result = await runHealthTriage(message, history, detectedLang);
      const db = getDb();
      const recommendedDoctors = db.doctors.filter(
        (d) => result.recommendedDoctorIds.includes(d.id) && !d.suspended
      );
      res.json({
        ...result,
        recommendedDoctors:
          recommendedDoctors.length > 0
            ? recommendedDoctors
            : db.doctors.filter((d) => d.departmentId === result.departmentId).slice(0, 2),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI_ERROR';
      if (msg === 'GEMINI_API_KEY_MISSING') {
        res.status(503).json({
          error:
            'AI Assistant is unavailable because GEMINI_API_KEY is not configured in Settings > Secrets.',
        });
        return;
      }
      if (msg.includes('free tier is not available') || msg.includes('403') || msg.includes('billing')) {
        res.status(403).json({
          error:
            'Gemini API billing is not enabled for this project API key. Please enable billing in Google AI Studio or add a billed GEMINI_API_KEY in Settings > Secrets.',
        });
        return;
      }
      res.status(502).json({
        error: 'Unable to reach the AI Health Assistant right now. Please try again shortly.',
      });
    }
  });

  // Auto-cancel expired AI-held bookings
  sweepExpiredAppointments();
  if (!isVercel) {
    setInterval(() => {
      const cancelled = sweepExpiredAppointments();
      if (cancelled > 0) {
        emitDataChange(['appointments', 'payments'], 'Auto-cancelled expired AI bookings');
      }
    }, 60_000);
  }

  return app;
}

async function bootstrap() {
  const app = await createApiApp();

  // ---------------------------------------------------------------------------
  // Frontend Serving (Vite in dev, static dist + SPA fallback in prod)
  // ---------------------------------------------------------------------------
  if (!isProd) {
    const { createServer: createViteServer } = await import(String('vite'));
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        const indexFile = path.join(distDir, 'index.html');
        if (fs.existsSync(indexFile)) {
          res.sendFile(indexFile);
        } else {
          res.status(404).send('Build output not found. Run npm run build.');
        }
      });
    } else {
      app.get('/', (_req, res) => {
        res.json({ ok: true, service: 'medinova-api', health: '/api/health' });
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MediNova full-stack server running on http://localhost:${PORT}`);
  });
}

let cachedApiAppPromise: Promise<express.Express> | null = null;
const defaultExpressApp = express();

defaultExpressApp.use(async (req, res, next) => {
  try {
    if (!cachedApiAppPromise) {
      cachedApiAppPromise = createApiApp().catch((err) => {
        cachedApiAppPromise = null;
        throw err;
      });
    }
    const apiApp = await cachedApiAppPromise;
    return apiApp(req, res, next);
  } catch (err) {
    console.error('MediNova API initialization failed:', err);
    const origin = req.headers.origin;
    if (origin && isOriginAllowed(origin, getAllowedOrigins())) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
    }
    res.status(500).json({
      error: 'Server initialization failed.',
      detail: err instanceof Error ? err.message : 'Unknown error',
    });
  }
});

export default defaultExpressApp;

if (!isVercel) {
  bootstrap().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
