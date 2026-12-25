import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  ADMIN_PATIENTS,
  DEPARTMENTS,
  DOCTORS,
  INITIAL_ADMIN_APPLICATIONS,
  INITIAL_APPOINTMENTS,
  INITIAL_LAB_REPORTS,
  INITIAL_PRESCRIPTIONS,
  TESTIMONIALS,
} from '../src/data/mockData.ts';
import type {
  Appointment,
  Department,
  Doctor,
  LabReport,
  PatientTestimonial,
  Prescription,
  TimeSlot,
} from '../src/types/telehealth.ts';
import {
  isMongoConnected,
  persistSnapshotToMongoAsync,
} from './mongo.ts';
import type { ServerUserRole } from './security.ts';

export interface StoredUser {
  id: string;
  name: string;
  email: string;
  passwordHash?: string;
  role: ServerUserRole;
  phone?: string;
  age?: number;
  city?: string;
  bio?: string;
  avatar?: string;
  bloodGroup?: string;
  allergies?: string;
  medicineRemindersEnabled?: boolean;
  bmdcReg?: string;
  specialty?: string;
  hospital?: string;
  doctorId?: string;
  savedDoctorIds: string[];
  provider: 'email' | 'google';
  suspended?: boolean;
  createdAt: string;
}

export type PaymentMethod = 'Stripe' | 'bKash' | 'Nagad' | 'Rocket' | 'Bank Card';

export interface StoredPayment {
  id: string;
  txnId: string;
  bookingRef: string;
  appointmentId: string;
  patientId: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  amount: number;
  currency: 'BDT';
  method: PaymentMethod;
  bankName?: string;
  accountLast4?: string;
  status: 'Paid' | 'Pending' | 'Failed' | 'Cancelled' | 'Refunded' | 'Partial Refund';
  refundAmount?: number;
  refundMethod?: string;
  refundAccount?: string;
  createdAt: string;
}

export interface StoredVitalReading {
  id: string;
  patientId: string;
  systolic: number;
  diastolic: number;
  heartRate: number;
  fastingGlucose: number;
  heightCm: number;
  weightKg: number;
  bmi: number;
  recordedAt: string;
}

export interface StoredWhatsappLog {
  id: string;
  patientId: string;
  phone: string;
  category: 'appointment' | 'medicine' | 'payment-reminder' | 'followup-reminder';
  message: string;
  createdAt: string;
}

export interface StoredReminder {
  id: string;
  patientId: string;
  doctorId: string;
  doctorName: string;
  specialty: string;
  hospital: string;
  city: string;
  targetDate: string; // YYYY-MM-DD
  remindBeforeDays: number;
  note?: string;
  sendWhatsapp: boolean;
  sendEmail: boolean;
  lastWhatsappSentAt?: string;
  lastEmailSentAt?: string;
  createdAt: string;
}

export interface StoredApplication {
  id: string;
  name: string;
  specialty: string;
  hospital: string;
  city: string;
  bmdcReg: string;
  licenseDocUrl?: string;
  submittedAt: string;
  fee: number;
  status: 'Pending' | 'Approved' | 'Rejected';
}

export interface StoredTicket {
  id: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  status: 'Open' | 'Resolved';
  createdAt: string;
}

export interface DatabaseState {
  adminSetupComplete: boolean;
  adminPasswordHash?: string;
  users: StoredUser[];
  departments: Department[];
  doctors: (Doctor & { verified: boolean; suspended?: boolean })[];
  appointments: (Appointment & {
    patientId?: string;
    patientName?: string;
    city?: string;
    paymentStatus?: 'Paid' | 'Unpaid' | 'Refunded' | 'Partial Refund';
    paymentDeadlineAt?: string;
    bookedViaAi?: boolean;
    autoCancelledReason?: string;
    refundAmount?: number;
    refundReason?: string;
    refundMethod?: string;
    refundAccount?: string;
    createdAt?: string;
    txnId?: string;
    bookingRef?: string;
    notes?: string;
  })[];
  prescriptions: (Prescription & { patientId?: string; patientName?: string })[];
  labReports: (LabReport & { patientId?: string })[];
  applications: StoredApplication[];
  payments: StoredPayment[];
  tickets: StoredTicket[];
  testimonials: PatientTestimonial[];
  vitals: StoredVitalReading[];
  whatsappLogs: StoredWhatsappLog[];
  reminders: StoredReminder[];
}

const DATA_DIR =
  process.env.VERCEL === '1'
    ? path.join('/tmp', 'medinova-data')
    : path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'medinova-store.json');

function buildInitialState(): DatabaseState {
  const initialUsers: StoredUser[] = [
    ...ADMIN_PATIENTS.map((p, i) => ({
      id: p.id.toLowerCase(),
      name: p.name,
      email: `${p.name.toLowerCase().replace(/[^a-z]+/g, '.')}${i}@medinova.example`,
      role: 'patient' as const,
      city: p.city,
      phone: '+880 1711-000000',
      bloodGroup: i % 2 === 0 ? 'O+' : 'A+',
      allergies: 'None reported',
      savedDoctorIds: ['dr-nusrat-jahan', 'dr-imran-khan'],
      provider: 'email' as const,
      createdAt: new Date(Date.now() - (i + 1) * 86400000 * 10).toISOString(),
    })),
  ];

  const seededPayments: StoredPayment[] = INITIAL_APPOINTMENTS.map((apt, idx) => ({
    id: `pay-${idx + 1}`,
    txnId: `STR-MN-${20261200 + idx}`,
    bookingRef: apt.tokenNumber,
    appointmentId: apt.id,
    patientId: 'pt-demo-guest',
    patientName: 'Registered Patient',
    doctorId: apt.doctorId,
    doctorName: apt.doctorName,
    amount: apt.fee,
    currency: 'BDT',
    method: 'Stripe',
    status: apt.status === 'Cancelled' ? 'Cancelled' : 'Paid',
    createdAt: new Date(Date.now() - (idx + 1) * 86400000).toISOString(),
  }));

  return {
    adminSetupComplete: false,
    users: initialUsers,
    departments: DEPARTMENTS.map((d) => ({ ...d })),
    doctors: DOCTORS.map((d) => ({
      ...d,
      verified: true,
      suspended: false,
      slots: d.slots.map((s) => ({ ...s })),
    })),
    appointments: INITIAL_APPOINTMENTS.map((a, idx) => ({
      ...a,
      patientName: 'Registered Patient',
      paymentStatus: a.status === 'Cancelled' ? 'Unpaid' : 'Paid',
      txnId: seededPayments[idx]?.txnId,
      bookingRef: a.tokenNumber,
    })),
    prescriptions: INITIAL_PRESCRIPTIONS.map((rx) => ({ ...rx })),
    labReports: INITIAL_LAB_REPORTS.map((lab) => ({ ...lab })),
    applications: INITIAL_ADMIN_APPLICATIONS.map((app) => ({ ...app })),
    payments: seededPayments,
    tickets: [],
    testimonials: TESTIMONIALS.map((t) => ({ ...t })),
    vitals: [],
    whatsappLogs: [],
    reminders: [],
  };
}

let memoryState: DatabaseState | null = null;

function ensureDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function getDb(): DatabaseState {
  if (memoryState) return memoryState;
  ensureDir();
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const loaded = JSON.parse(raw) as DatabaseState;
      let changed = false;

      // Merge any newly added seed departments without overwriting existing edits
      for (const dept of DEPARTMENTS) {
        if (!loaded.departments.some((d) => d.id === dept.id)) {
          loaded.departments.push({ ...dept });
          changed = true;
        }
      }

      // Merge any newly added seed doctors without overwriting existing live slots/edits
      for (const doc of DOCTORS) {
        if (!loaded.doctors.some((d) => d.id === doc.id)) {
          loaded.doctors.push({
            ...doc,
            verified: true,
            suspended: false,
            slots: doc.slots.map((s) => ({ ...s })),
          });
          changed = true;
        }
      }

      // Normalize any legacy SSLCommerz payment records to Stripe while keeping valid local methods
      const allowedMethods = new Set(['Stripe', 'bKash', 'Nagad', 'Rocket', 'Bank Card']);
      if (Array.isArray(loaded.payments)) {
        for (const p of loaded.payments) {
          if (!allowedMethods.has(p.method as string)) {
            p.method = 'Stripe';
            if (typeof p.txnId === 'string' && p.txnId.startsWith('SSL-')) {
              p.txnId = p.txnId.replace(/^SSL-/, 'STR-');
            }
            changed = true;
          }
        }
      }
      if (!Array.isArray(loaded.vitals)) {
        loaded.vitals = [];
        changed = true;
      }
      if (!Array.isArray(loaded.whatsappLogs)) {
        loaded.whatsappLogs = [];
        changed = true;
      }
      if (!Array.isArray(loaded.reminders)) {
        loaded.reminders = [];
        changed = true;
      }

      // Normalize any legacy /src/assets/images/ paths to public /images/
      for (const d of loaded.doctors) {
        if (typeof d.avatar === 'string' && d.avatar.startsWith('/src/assets/images/')) {
          d.avatar = d.avatar.replace('/src/assets/images/', '/images/');
          changed = true;
        }
      }
      if (Array.isArray(loaded.appointments)) {
        for (const a of loaded.appointments) {
          if (typeof a.doctorAvatar === 'string' && a.doctorAvatar.startsWith('/src/assets/images/')) {
            a.doctorAvatar = a.doctorAvatar.replace('/src/assets/images/', '/images/');
            changed = true;
          }
        }
      }

      memoryState = loaded;
      if (changed) saveDb();
      return memoryState;
    } catch {
      memoryState = buildInitialState();
      saveDb();
      return memoryState;
    }
  }
  memoryState = buildInitialState();
  saveDb();
  return memoryState;
}

export function hydrateDbFromMongo(remote: unknown): void {
  if (!remote || typeof remote !== 'object') return;
  const loaded = remote as DatabaseState;
  if (!Array.isArray(loaded.doctors) || !Array.isArray(loaded.departments)) return;
  for (const dept of DEPARTMENTS) {
    if (!loaded.departments.some((d) => d.id === dept.id)) {
      loaded.departments.push({ ...dept });
    }
  }
  for (const doc of DOCTORS) {
    if (!loaded.doctors.some((d) => d.id === doc.id)) {
      loaded.doctors.push({
        ...doc,
        verified: true,
        suspended: false,
        slots: doc.slots.map((s) => ({ ...s })),
      });
    }
  }
  const allowedMethods = new Set(['Stripe', 'bKash', 'Nagad', 'Rocket', 'Bank Card']);
  if (Array.isArray(loaded.payments)) {
    for (const p of loaded.payments) {
      if (!allowedMethods.has(p.method as string)) {
        p.method = 'Stripe';
        if (typeof p.txnId === 'string' && p.txnId.startsWith('SSL-')) {
          p.txnId = p.txnId.replace(/^SSL-/, 'STR-');
        }
      }
    }
  }
  if (!Array.isArray(loaded.vitals)) loaded.vitals = [];
  if (!Array.isArray(loaded.whatsappLogs)) loaded.whatsappLogs = [];
  if (!Array.isArray(loaded.reminders)) loaded.reminders = [];
  for (const d of loaded.doctors) {
    if (typeof d.avatar === 'string' && d.avatar.startsWith('/src/assets/images/')) {
      d.avatar = d.avatar.replace('/src/assets/images/', '/images/');
    }
  }
  if (Array.isArray(loaded.appointments)) {
    for (const a of loaded.appointments) {
      if (typeof a.doctorAvatar === 'string' && a.doctorAvatar.startsWith('/src/assets/images/')) {
        a.doctorAvatar = a.doctorAvatar.replace('/src/assets/images/', '/images/');
      }
    }
  }
  memoryState = loaded;
}

let dbDirtyForMongo = false;

export function saveDb(): void {
  if (!memoryState) return;
  ensureDir();
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(memoryState, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
  if (isMongoConnected()) {
    dbDirtyForMongo = true;
  }
}

export async function flushDbToMongo(force = false): Promise<void> {
  if ((!dbDirtyForMongo && !force) || !memoryState || !isMongoConnected()) return;
  dbDirtyForMongo = false;
  const ok = await persistSnapshotToMongoAsync(memoryState, { forceCollections: force });
  if (!ok) {
    dbDirtyForMongo = true;
  }
}

export function createId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(5).toString('hex')}`;
}

export function toPublicUser(user: StoredUser) {
  const { passwordHash: _removed, ...rest } = user;
  return rest;
}

export function sweepExpiredAppointments(): number {
  const db = getDb();
  const now = Date.now();
  let cancelledCount = 0;

  for (const apt of db.appointments) {
    if (
      apt.status === 'Upcoming' &&
      apt.paymentStatus !== 'Paid' &&
      apt.bookedViaAi &&
      apt.paymentDeadlineAt
    ) {
      const deadlineMs = Date.parse(apt.paymentDeadlineAt);
      if (Number.isFinite(deadlineMs) && now > deadlineMs) {
        apt.status = 'Cancelled';
        apt.autoCancelledReason = 'Automatically cancelled after 2 hours without payment (AI booking hold).';
        cancelledCount += 1;

        const doc = db.doctors.find((d) => d.id === apt.doctorId);
        if (doc && Array.isArray(doc.slots)) {
          const matchedSlot = doc.slots.find(
            (s) =>
              s.time.toLowerCase() === apt.time.toLowerCase() &&
              (s.date.toLowerCase() === apt.date.toLowerCase() || s.mode === apt.mode)
          );
          if (matchedSlot) {
            matchedSlot.available = true;
          }
        }

        for (const p of db.payments) {
          if (p.appointmentId === apt.id && p.status === 'Pending') {
            p.status = 'Cancelled';
          }
        }
      }
    }
  }

  if (cancelledCount > 0) {
    saveDb();
  }
  return cancelledCount;
}

// Parse "4:30 PM" or "16:30" into minutes from midnight for collision detection
export function parseTimeToMinutes(timeStr: string): number | null {
  const cleaned = timeStr.trim().toUpperCase();
  const match12 = cleaned.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/);
  if (match12) {
    let hour = Number(match12[1]);
    const min = Number(match12[2]);
    if (hour === 12) hour = 0;
    if (match12[3] === 'PM') hour += 12;
    return hour * 60 + min;
  }
  const match24 = cleaned.match(/^(\d{1,2}):(\d{2})$/);
  if (match24) {
    return Number(match24[1]) * 60 + Number(match24[2]);
  }
  return null;
}

export function hasSlotCollision(
  existingSlots: TimeSlot[],
  date: string,
  startTime: string,
  ignoreSlotId?: string
): boolean {
  const newMin = parseTimeToMinutes(startTime);
  const normDate = date.trim().toLowerCase();
  return existingSlots.some((s) => {
    if (ignoreSlotId && s.id === ignoreSlotId) return false;
    if (s.date.trim().toLowerCase() !== normDate) return false;
    const exMin = parseTimeToMinutes(s.time);
    if (newMin !== null && exMin !== null) {
      return Math.abs(newMin - exMin) < 30;
    }
    return s.time.trim().toLowerCase() === startTime.trim().toLowerCase();
  });
}

// Challenge 1: Aggregation Pipeline ($match -> $group -> $project)
export function aggregateOperatorAnalytics(doctorId?: string) {
  const db = getDb();
  // $match
  const matchedApts = db.appointments.filter(
    (a) => a.status !== 'Cancelled' && (!doctorId || a.doctorId === doctorId)
  );
  const matchedDocs = db.doctors.filter((d) => !doctorId || d.id === doctorId);

  // $group by doctorId
  const groupMap = new Map<
    string,
    {
      doctorId: string;
      doctorName: string;
      specialty: string;
      totalRevenue: number;
      totalAppointments: number;
      completedCount: number;
      onlineCount: number;
      inPersonCount: number;
      avgRating: number;
      monthlyVolume: Record<string, number>;
    }
  >();

  for (const doc of matchedDocs) {
    groupMap.set(doc.id, {
      doctorId: doc.id,
      doctorName: doc.name,
      specialty: doc.specialty,
      totalRevenue: 0,
      totalAppointments: 0,
      completedCount: 0,
      onlineCount: 0,
      inPersonCount: 0,
      avgRating: doc.rating,
      monthlyVolume: {},
    });
  }

  for (const apt of matchedApts) {
    const entry = groupMap.get(apt.doctorId);
    if (!entry) continue;
    entry.totalAppointments += 1;
    entry.totalRevenue += apt.fee;
    if (apt.status === 'Completed') entry.completedCount += 1;
    if (apt.mode === 'Online Video') entry.onlineCount += 1;
    else entry.inPersonCount += 1;
    const monthKey = apt.date.split(' ').slice(1).join(' ') || 'Dec 2026';
    entry.monthlyVolume[monthKey] = (entry.monthlyVolume[monthKey] || 0) + 1;
  }

  // $project
  const perDoctor = Array.from(groupMap.values()).map((g) => ({
    doctorId: g.doctorId,
    doctorName: g.doctorName,
    specialty: g.specialty,
    totalRevenue: g.totalRevenue,
    totalAppointments: g.totalAppointments,
    completionRate:
      g.totalAppointments > 0 ? Math.round((g.completedCount / g.totalAppointments) * 100) : 0,
    onlineCount: g.onlineCount,
    inPersonCount: g.inPersonCount,
    avgRating: g.avgRating,
    monthlyVolume: g.monthlyVolume,
  }));

  const totals = perDoctor.reduce(
    (acc, item) => ({
      totalRevenue: acc.totalRevenue + item.totalRevenue,
      totalAppointments: acc.totalAppointments + item.totalAppointments,
      onlineCount: acc.onlineCount + item.onlineCount,
      inPersonCount: acc.inPersonCount + item.inPersonCount,
    }),
    { totalRevenue: 0, totalAppointments: 0, onlineCount: 0, inPersonCount: 0 }
  );

  const avgRating =
    perDoctor.length > 0
      ? Number(
          (perDoctor.reduce((sum, item) => sum + item.avgRating, 0) / perDoctor.length).toFixed(2)
        )
      : 0;

  return {
    pipeline: ['$match (active appointments)', '$group (by doctorId)', '$project (KPIs & monthly volume)'],
    totals: { ...totals, avgRating },
    perDoctor,
  };
}

export function aggregateAdminAnalytics() {
  const db = getDb();
  const paidPayments = db.payments.filter((p) => p.status === 'Paid');
  const totalRevenue = paidPayments.reduce((sum, p) => sum + p.amount, 0);

  const specialtyMap = new Map<string, { specialty: string; bookings: number; revenue: number }>();
  for (const apt of db.appointments) {
    if (apt.status === 'Cancelled') continue;
    const prev = specialtyMap.get(apt.specialty) || {
      specialty: apt.specialty,
      bookings: 0,
      revenue: 0,
    };
    prev.bookings += 1;
    prev.revenue += apt.fee;
    specialtyMap.set(apt.specialty, prev);
  }

  return {
    totalRevenue,
    totalUsers: db.users.length,
    totalDoctors: db.doctors.length,
    verifiedDoctors: db.doctors.filter((d) => d.verified && !d.suspended).length,
    activeAppointments: db.appointments.filter((a) => a.status !== 'Cancelled').length,
    pendingApplications: db.applications.filter((a) => a.status === 'Pending').length,
    openTickets: db.tickets.filter((t) => t.status === 'Open').length,
    topSpecialties: Array.from(specialtyMap.values()).sort((a, b) => b.revenue - a.revenue),
  };
}
