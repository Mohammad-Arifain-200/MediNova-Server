export type AppRoute =
  | 'home'
  | 'specialists'
  | 'departments'
  | 'how-it-works'
  | 'assistant'
  | 'about'
  | 'contact'
  | 'login'
  | 'doctor-login'
  | 'admin-login'
  | 'patient'
  | 'doctor'
  | 'admin';

export type ConsultationMode = 'Online Video' | 'In-Person';

export type UserRole = 'guest' | 'patient' | 'doctor' | 'admin';

export interface TimeSlot {
  id: string;
  day: string;
  date: string;
  time: string;
  mode: ConsultationMode;
  available: boolean;
}

export interface Doctor {
  id: string;
  name: string;
  credentials: string;
  roleSubtitle: string;
  specialty: string;
  departmentId: string;
  hospital: string;
  city: string;
  experienceYears: number;
  rating: number;
  reviewCount: number;
  fee: number;
  followUpFee: number;
  avatar: string;
  languages: string[];
  modes: ConsultationMode[];
  nextAvailable: string;
  about: string;
  bmdcReg: string;
  slots: TimeSlot[];
}

export interface PatientTestimonial {
  id: string;
  quote: string;
  author: string;
  city: string;
  rating: number;
  label: string;
}

export interface Department {
  id: string;
  name: string;
  description: string;
  doctorCount: number;
  iconKey:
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
    | 'endocrinology'
    | 'pulmonology'
    | 'nephrology'
    | 'urology'
    | 'dental'
    | 'oncology'
    | 'physiotherapy';
  feeRange: string;
  avgWait: string;
  commonConditions: string[];
}

export interface Appointment {
  id: string;
  doctorId: string;
  doctorName: string;
  specialty: string;
  doctorAvatar: string;
  hospital: string;
  date: string;
  time: string;
  mode: ConsultationMode;
  status: 'Upcoming' | 'In Consultation' | 'Completed' | 'Cancelled' | 'Missed';
  fee: number;
  reason: string;
  tokenNumber: string;
}

export interface Prescription {
  id: string;
  doctorName: string;
  specialty: string;
  date: string;
  diagnosis: string;
  medications: { name: string; dosage: string; duration: string; note: string }[];
  advice: string;
}

export interface LabReport {
  id: string;
  title: string;
  labName: string;
  date: string;
  status: 'Ready' | 'Pending';
  summary: string;
  doctorName: string;
}

export interface PatientVital {
  id: string;
  label: string;
  value: string;
  unit: string;
  recordedAt: string;
  status: 'Normal' | 'Watch' | 'Elevated';
}

export interface DoctorQueueItem {
  id: string;
  token: string;
  patientName: string;
  age: number;
  gender: string;
  time: string;
  mode: ConsultationMode;
  reason: string;
  status: 'Waiting' | 'In Consultation' | 'Completed';
}

export interface TriageRule {
  id: string;
  symptomLabel: string;
  keywords: string[];
  departmentId: string;
  departmentName: string;
  urgency: 'Routine' | 'Prompt (24–48h)' | 'Urgent Evaluation';
  summary: string;
  recommendedQuestions: string[];
}
