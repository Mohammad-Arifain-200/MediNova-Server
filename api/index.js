// server.ts
import "dotenv/config";
import express from "express";
import fs2 from "fs";
import path2 from "path";

// server/events.ts
var clients = /* @__PURE__ */ new Set();
function subscribeEvents(res) {
  clients.add(res);
  const keepAlive = setInterval(() => {
    try {
      res.write(": ping\n\n");
    } catch {
      clearInterval(keepAlive);
      clients.delete(res);
    }
  }, 25e3);
  return () => {
    clearInterval(keepAlive);
    clients.delete(res);
  };
}
function emitDataChange(topics, detail) {
  const list = Array.isArray(topics) ? topics : [topics];
  const payload = JSON.stringify({
    topics: list,
    detail: detail ?? "",
    timestamp: (/* @__PURE__ */ new Date()).toISOString()
  });
  const chunk = `event: sync
data: ${payload}

`;
  for (const res of clients) {
    try {
      res.write(chunk);
    } catch {
      clients.delete(res);
    }
  }
}

// server/gemini.ts
import { GoogleGenAI } from "@google/genai";

// server/store.ts
import crypto2 from "crypto";
import fs from "fs";
import path from "path";

// src/data/mockData.ts
var DEPARTMENTS = [
  {
    id: "cardiology",
    name: "Cardiology",
    description: "Comprehensive cardiovascular care covering hypertension, arrhythmia, ECG review, chest pain evaluation, and preventive heart screening.",
    doctorCount: 2,
    iconKey: "cardiology",
    feeRange: "\u09F31,200 \u2013 \u09F31,800",
    avgWait: "18 mins",
    commonConditions: ["Hypertension", "Chest discomfort", "Palpitations", "Cholesterol"]
  },
  {
    id: "dermatology",
    name: "Dermatology",
    description: "Clinical dermatology for skin allergies, eczema, acne management, fungal infections, hair loss, and scalp diagnostics.",
    doctorCount: 2,
    iconKey: "dermatology",
    feeRange: "\u09F3900 \u2013 \u09F31,400",
    avgWait: "12 mins",
    commonConditions: ["Skin rash", "Acne", "Eczema", "Hair fall"]
  },
  {
    id: "general-medicine",
    name: "General Medicine",
    description: "Primary adult healthcare, acute illness triage, chronic disease management, fever evaluation, and diabetes follow-up.",
    doctorCount: 2,
    iconKey: "general",
    feeRange: "\u09F3650 \u2013 \u09F31,000",
    avgWait: "9 mins",
    commonConditions: ["Fever & cough", "Diabetes", "Thyroid", "Fatigue"]
  },
  {
    id: "neurology",
    name: "Neurology",
    description: "Specialist diagnosis and long-term care for migraines, vertigo, nerve pain, sleep disorders, and stroke rehabilitation.",
    doctorCount: 2,
    iconKey: "neurology",
    feeRange: "\u09F31,200 \u2013 \u09F31,600",
    avgWait: "22 mins",
    commonConditions: ["Migraine", "Dizziness", "Numbness", "Memory concerns"]
  },
  {
    id: "orthopedics",
    name: "Orthopedics",
    description: "Musculoskeletal consultations for joint pain, backache, sports injuries, fracture follow-up, and mobility rehabilitation.",
    doctorCount: 2,
    iconKey: "orthopedics",
    feeRange: "\u09F31,000 \u2013 \u09F31,500",
    avgWait: "16 mins",
    commonConditions: ["Knee pain", "Lower back pain", "Sprains", "Arthritis"]
  },
  {
    id: "pediatrics",
    name: "Pediatrics",
    description: "Dedicated child and adolescent healthcare covering vaccination planning, pediatric fever, nutrition, asthma, and growth milestones.",
    doctorCount: 2,
    iconKey: "pediatrics",
    feeRange: "\u09F3850 \u2013 \u09F31,200",
    avgWait: "11 mins",
    commonConditions: ["Child fever", "Vaccination", "Growth check", "Allergies"]
  },
  {
    id: "gynecology",
    name: "Gynecology & Obstetrics",
    description: "Women\u2019s health, prenatal and postnatal care, PCOS management, menstrual health consultations, and preventive screening.",
    doctorCount: 1,
    iconKey: "gynecology",
    feeRange: "\u09F31,000 \u2013 \u09F31,500",
    avgWait: "15 mins",
    commonConditions: ["PCOS", "Pregnancy care", "Hormonal balance", "Pelvic pain"]
  },
  {
    id: "psychiatry",
    name: "Psychiatry & Mental Health",
    description: "Confidential consultations for anxiety, depression, stress management, sleep disorders, and cognitive behavioral support.",
    doctorCount: 1,
    iconKey: "psychiatry",
    feeRange: "\u09F31,100 \u2013 \u09F31,800",
    avgWait: "14 mins",
    commonConditions: ["Anxiety", "Insomnia", "Work stress", "Mood support"]
  },
  {
    id: "ent",
    name: "ENT & Head-Neck",
    description: "Diagnosis and treatment for sinusitis, tonsillitis, ear infections, hearing loss, tinnitus, and voice or throat disorders.",
    doctorCount: 1,
    iconKey: "ent",
    feeRange: "\u09F3900 \u2013 \u09F31,300",
    avgWait: "13 mins",
    commonConditions: ["Sinusitis", "Ear pain", "Sore throat", "Allergic rhinitis"]
  },
  {
    id: "ophthalmology",
    name: "Ophthalmology",
    description: "Eye care consultations covering blurred vision, digital eye strain, conjunctivitis, cataract assessment, and diabetic retinopathy.",
    doctorCount: 1,
    iconKey: "ophthalmology",
    feeRange: "\u09F3800 \u2013 \u09F31,300",
    avgWait: "10 mins",
    commonConditions: ["Dry eyes", "Blurred vision", "Eye infection", "Glaucoma"]
  },
  {
    id: "gastroenterology",
    name: "Gastroenterology",
    description: "Digestive and liver health consultations for acid reflux, gastritis, IBS, hepatitis follow-up, and endoscopy report reviews.",
    doctorCount: 1,
    iconKey: "gastroenterology",
    feeRange: "\u09F31,100 \u2013 \u09F31,600",
    avgWait: "17 mins",
    commonConditions: ["Gastritis", "Acid reflux", "IBS", "Fatty liver"]
  },
  {
    id: "endocrinology",
    name: "Endocrinology & Diabetes",
    description: "Hormonal and metabolic care focused on Type 1 & Type 2 diabetes, thyroid disorders, insulin planning, and weight management.",
    doctorCount: 2,
    iconKey: "endocrinology",
    feeRange: "\u09F31,000 \u2013 \u09F31,600",
    avgWait: "15 mins",
    commonConditions: ["Diabetes", "Thyroid", "Metabolic health", "Vitamin D"]
  },
  {
    id: "pulmonology",
    name: "Pulmonology & Chest",
    description: "Respiratory care covering asthma, COPD, chronic cough, post-viral breathlessness, sleep apnea, and chest X-ray consultations.",
    doctorCount: 2,
    iconKey: "pulmonology",
    feeRange: "\u09F31,000 \u2013 \u09F31,500",
    avgWait: "14 mins",
    commonConditions: ["Asthma", "Chronic cough", "Shortness of breath", "COPD"]
  },
  {
    id: "nephrology",
    name: "Nephrology (Kidney Care)",
    description: "Kidney function screening, chronic kidney disease management, high creatinine evaluation, dialysis guidance, and blood pressure control.",
    doctorCount: 2,
    iconKey: "nephrology",
    feeRange: "\u09F31,200 \u2013 \u09F31,700",
    avgWait: "18 mins",
    commonConditions: ["High creatinine", "Kidney stones", "Swelling", "CKD care"]
  },
  {
    id: "urology",
    name: "Urology",
    description: "Specialist diagnosis for urinary tract infections, kidney stones, prostate health, bladder concerns, and minimally invasive surgical review.",
    doctorCount: 2,
    iconKey: "urology",
    feeRange: "\u09F31,100 \u2013 \u09F31,600",
    avgWait: "16 mins",
    commonConditions: ["UTI", "Kidney stone", "Prostate care", "Bladder pain"]
  },
  {
    id: "dental",
    name: "Dental & Maxillofacial",
    description: "Oral health consultations for toothache, gum care, wisdom teeth, orthodontics, root canal second opinions, and jaw discomfort.",
    doctorCount: 2,
    iconKey: "dental",
    feeRange: "\u09F3700 \u2013 \u09F31,200",
    avgWait: "11 mins",
    commonConditions: ["Tooth pain", "Gum bleeding", "Braces", "Wisdom tooth"]
  },
  {
    id: "oncology",
    name: "Oncology (Cancer Care)",
    description: "Compassionate second opinions, biopsy and staging review, chemotherapy follow-up, palliative comfort care, and preventive screening.",
    doctorCount: 1,
    iconKey: "oncology",
    feeRange: "\u09F31,500 \u2013 \u09F32,200",
    avgWait: "20 mins",
    commonConditions: ["Biopsy review", "Screening", "Chemo follow-up", "Second opinion"]
  },
  {
    id: "physiotherapy",
    name: "Physiotherapy & Rehab",
    description: "Guided mobility recovery, post-surgery rehabilitation, neck and lumbar exercise plans, stroke recovery, and posture therapy.",
    doctorCount: 2,
    iconKey: "physiotherapy",
    feeRange: "\u09F3700 \u2013 \u09F31,200",
    avgWait: "10 mins",
    commonConditions: ["Back rehab", "Frozen shoulder", "Sports recovery", "Neck stiffness"]
  }
];
var DOCTORS = [
  {
    id: "dr-nusrat-jahan",
    name: "Dr. Nusrat Jahan",
    credentials: "MBBS, DCH, FCPS (Pediatrics)",
    roleSubtitle: "Pediatric & Adolescent Specialist",
    specialty: "Pediatrics",
    departmentId: "pediatrics",
    hospital: "Crescent Children Care Clinic",
    city: "Chattogram",
    experienceYears: 9,
    rating: 4.9,
    reviewCount: 342,
    fee: 1e3,
    followUpFee: 600,
    avatar: "/images/doctor_nusrat_jahan_1797662434142.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 4:30 PM",
    about: "Senior consultant pediatrician specializing in newborn care, childhood immunization schedules, pediatric respiratory infections, and balanced nutrition plans.",
    bmdcReg: "A-58412",
    slots: [
      { id: "nj-1", day: "Today", date: "19 Dec", time: "4:30 PM", mode: "Online Video", available: true },
      { id: "nj-2", day: "Today", date: "19 Dec", time: "5:15 PM", mode: "Online Video", available: true },
      { id: "nj-3", day: "Today", date: "19 Dec", time: "6:30 PM", mode: "In-Person", available: true },
      { id: "nj-4", day: "Tomorrow", date: "20 Dec", time: "10:30 AM", mode: "Online Video", available: true },
      { id: "nj-5", day: "Tomorrow", date: "20 Dec", time: "11:30 AM", mode: "In-Person", available: true },
      { id: "nj-6", day: "Mon", date: "21 Dec", time: "5:00 PM", mode: "Online Video", available: true }
    ]
  },
  {
    id: "dr-tasneem-ahmed",
    name: "Dr. Tasneem Ahmed",
    credentials: "MBBS, FCPS (Medicine)",
    roleSubtitle: "Internal Medicine & Primary Care Physician",
    specialty: "General Medicine",
    departmentId: "general-medicine",
    hospital: "MediNova Telehealth Hub",
    city: "Dhaka",
    experienceYears: 7,
    rating: 4.9,
    reviewCount: 294,
    fee: 800,
    followUpFee: 500,
    avatar: "/images/doctor_sharmin_akter_1797662435766.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 2:30 PM",
    about: "Internal medicine physician specializing in acute fever care, diabetes & thyroid management, blood pressure monitoring, and annual wellness reviews.",
    bmdcReg: "A-55182",
    slots: [
      { id: "ta-1", day: "Today", date: "19 Dec", time: "2:30 PM", mode: "Online Video", available: true },
      { id: "ta-2", day: "Today", date: "19 Dec", time: "3:30 PM", mode: "Online Video", available: true },
      { id: "ta-3", day: "Today", date: "19 Dec", time: "5:00 PM", mode: "In-Person", available: true },
      { id: "ta-4", day: "Tomorrow", date: "20 Dec", time: "9:30 AM", mode: "Online Video", available: true }
    ]
  },
  {
    id: "dr-imran-khan",
    name: "Dr. Imran Khan",
    credentials: "MBBS, MD (Cardiology), FSCAI",
    roleSubtitle: "Interventional & Preventive Cardiologist",
    specialty: "Cardiology",
    departmentId: "cardiology",
    hospital: "MediNova Heart & Vascular Center",
    city: "Dhaka",
    experienceYears: 12,
    rating: 4.9,
    reviewCount: 418,
    fee: 1500,
    followUpFee: 800,
    avatar: "/images/doctor_tanvir_ahmed_1797662432290.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 6:00 PM",
    about: "Clinical and preventive cardiologist focused on hypertension control, ECG & echocardiogram review, lipid optimization, and post-procedure follow-up care.",
    bmdcReg: "A-49208",
    slots: [
      { id: "ik-1", day: "Today", date: "19 Dec", time: "6:00 PM", mode: "Online Video", available: true },
      { id: "ik-2", day: "Today", date: "19 Dec", time: "7:00 PM", mode: "In-Person", available: true },
      { id: "ik-3", day: "Tomorrow", date: "20 Dec", time: "11:00 AM", mode: "Online Video", available: true },
      { id: "ik-4", day: "Tomorrow", date: "20 Dec", time: "4:00 PM", mode: "In-Person", available: true },
      { id: "ik-5", day: "Mon", date: "21 Dec", time: "6:30 PM", mode: "Online Video", available: true }
    ]
  },
  {
    id: "dr-f-rahman",
    name: "Dr. F. Rahman",
    credentials: "MBBS, MS (Orthopedics)",
    roleSubtitle: "Orthopedic & Sports Injury Surgeon",
    specialty: "Orthopedics",
    departmentId: "orthopedics",
    hospital: "Metro Bone & Joint Center",
    city: "Sylhet",
    experienceYears: 14,
    rating: 4.8,
    reviewCount: 215,
    fee: 1300,
    followUpFee: 650,
    avatar: "/images/doctor_kamrul_islam_1797662435798.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Tomorrow, 11:15 AM",
    about: "Orthopedic consultant focusing on knee osteoarthritis, lower back pain, ligament injuries, posture-related pain, and X-ray/MRI second opinions.",
    bmdcReg: "A-52704",
    slots: [
      { id: "fr-1", day: "Tomorrow", date: "20 Dec", time: "11:15 AM", mode: "Online Video", available: true },
      { id: "fr-2", day: "Tomorrow", date: "20 Dec", time: "4:30 PM", mode: "In-Person", available: true },
      { id: "fr-3", day: "Mon", date: "21 Dec", time: "10:00 AM", mode: "Online Video", available: true },
      { id: "fr-4", day: "Tue", date: "22 Dec", time: "5:15 PM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-nasir-uddin",
    name: "Dr. Nasir Uddin",
    credentials: "MBBS, MD (Neurology)",
    roleSubtitle: "Consultant Neurologist",
    specialty: "Neurology",
    departmentId: "neurology",
    hospital: "Dhaka NeuroScience Institute",
    city: "Dhaka",
    experienceYears: 10,
    rating: 4.8,
    reviewCount: 389,
    fee: 1400,
    followUpFee: 800,
    avatar: "/images/doctor_mahmudul_hasan_1797662434272.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Tomorrow, 10:00 AM",
    about: "Consultant neurologist treating chronic migraine, vertigo, peripheral neuropathy, seizure management, and cognitive health assessments.",
    bmdcReg: "A-41067",
    slots: [
      { id: "nu-1", day: "Tomorrow", date: "20 Dec", time: "10:00 AM", mode: "Online Video", available: true },
      { id: "nu-2", day: "Tomorrow", date: "20 Dec", time: "3:00 PM", mode: "In-Person", available: true },
      { id: "nu-3", day: "Mon", date: "21 Dec", time: "11:30 AM", mode: "Online Video", available: true },
      { id: "nu-4", day: "Mon", date: "21 Dec", time: "6:00 PM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-anjali-rahman",
    name: "Dr. Anjali Rahman",
    credentials: "MBBS, MD (Dermatology & Venereology)",
    roleSubtitle: "Clinical Dermatologist & Allergist",
    specialty: "Dermatology",
    departmentId: "dermatology",
    hospital: "Apex Skin & Laser Care",
    city: "Dhaka",
    experienceYears: 8,
    rating: 4.7,
    reviewCount: 276,
    fee: 1200,
    followUpFee: 700,
    avatar: "/images/doctor_farhana_rahman_1797662435403.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 3:45 PM",
    about: "Dermatologist experienced in photo-assisted telehealth diagnosis for acne, eczema, allergic rashes, fungal infections, and chronic scalp conditions.",
    bmdcReg: "A-63195",
    slots: [
      { id: "ar-1", day: "Today", date: "19 Dec", time: "3:45 PM", mode: "Online Video", available: true },
      { id: "ar-2", day: "Today", date: "19 Dec", time: "4:45 PM", mode: "Online Video", available: true },
      { id: "ar-3", day: "Tomorrow", date: "20 Dec", time: "12:00 PM", mode: "In-Person", available: true },
      { id: "ar-4", day: "Tomorrow", date: "20 Dec", time: "5:30 PM", mode: "Online Video", available: true }
    ]
  },
  {
    id: "dr-samira-sultana",
    name: "Dr. Samira Sultana",
    credentials: "MBBS, FCPS (Gynecology & Obstetrics)",
    roleSubtitle: "Women\u2019s Health & Fertility Consultant",
    specialty: "Gynecology & Obstetrics",
    departmentId: "gynecology",
    hospital: "Evercare Women & Mother Centre",
    city: "Dhaka",
    experienceYears: 11,
    rating: 4.9,
    reviewCount: 312,
    fee: 1300,
    followUpFee: 700,
    avatar: "/images/doctor_sharmin_akter_1797662435766.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 5:30 PM",
    about: "Experienced obstetrician and gynecologist supporting high-risk pregnancy follow-up, PCOS care, hormonal therapy, and adolescent women\u2019s health.",
    bmdcReg: "A-51904",
    slots: [
      { id: "ss-1", day: "Today", date: "19 Dec", time: "5:30 PM", mode: "Online Video", available: true },
      { id: "ss-2", day: "Tomorrow", date: "20 Dec", time: "10:00 AM", mode: "In-Person", available: true },
      { id: "ss-3", day: "Mon", date: "21 Dec", time: "4:00 PM", mode: "Online Video", available: true }
    ]
  },
  {
    id: "dr-mahmud-karim",
    name: "Dr. Mahmud Karim",
    credentials: "MBBS, MD (Psychiatry), MRCPsych",
    roleSubtitle: "Consultant Psychiatrist & Sleep Specialist",
    specialty: "Psychiatry & Mental Health",
    departmentId: "psychiatry",
    hospital: "MindBridge Wellness Clinic",
    city: "Dhaka",
    experienceYears: 13,
    rating: 4.9,
    reviewCount: 248,
    fee: 1600,
    followUpFee: 900,
    avatar: "/images/doctor_mahmudul_hasan_1797662434272.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 7:30 PM",
    about: "Compassionate psychiatrist specializing in anxiety disorders, clinical depression, chronic insomnia, ADHD assessment, and stress resilience therapy.",
    bmdcReg: "A-47812",
    slots: [
      { id: "mk-1", day: "Today", date: "19 Dec", time: "7:30 PM", mode: "Online Video", available: true },
      { id: "mk-2", day: "Tomorrow", date: "20 Dec", time: "6:00 PM", mode: "Online Video", available: true },
      { id: "mk-3", day: "Mon", date: "21 Dec", time: "5:00 PM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-farhana-yasmin",
    name: "Dr. Farhana Yasmin",
    credentials: "MBBS, DLO, FCPS (ENT)",
    roleSubtitle: "ENT & Head-Neck Specialist",
    specialty: "ENT & Head-Neck",
    departmentId: "ent",
    hospital: "Chattogram Medical Plaza",
    city: "Chattogram",
    experienceYears: 9,
    rating: 4.8,
    reviewCount: 192,
    fee: 1e3,
    followUpFee: 550,
    avatar: "/images/doctor_farhana_rahman_1797662435403.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Tomorrow, 11:00 AM",
    about: "Treats allergic sinusitis, chronic ear discharge, vertigo, tonsil problems, voice hoarseness, and pediatric adenoid conditions.",
    bmdcReg: "A-60322",
    slots: [
      { id: "fy-1", day: "Tomorrow", date: "20 Dec", time: "11:00 AM", mode: "Online Video", available: true },
      { id: "fy-2", day: "Tomorrow", date: "20 Dec", time: "5:00 PM", mode: "In-Person", available: true },
      { id: "fy-3", day: "Mon", date: "21 Dec", time: "3:00 PM", mode: "Online Video", available: true }
    ]
  },
  {
    id: "dr-ashraful-alam",
    name: "Dr. Ashraful Alam",
    credentials: "MBBS, DO, FCPS (Ophthalmology)",
    roleSubtitle: "Anterior Segment & Retina Consultant",
    specialty: "Ophthalmology",
    departmentId: "ophthalmology",
    hospital: "VisionCare Eye Hospital",
    city: "Rajshahi",
    experienceYears: 15,
    rating: 4.8,
    reviewCount: 229,
    fee: 900,
    followUpFee: 500,
    avatar: "/images/doctor_kamrul_islam_1797662435798.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 4:00 PM",
    about: "Experienced ophthalmologist caring for digital eye strain, dry eye syndrome, allergic conjunctivitis, diabetic retina screening, and cataract referrals.",
    bmdcReg: "A-39814",
    slots: [
      { id: "aa-1", day: "Today", date: "19 Dec", time: "4:00 PM", mode: "Online Video", available: true },
      { id: "aa-2", day: "Tomorrow", date: "20 Dec", time: "9:30 AM", mode: "In-Person", available: true },
      { id: "aa-3", day: "Mon", date: "21 Dec", time: "11:00 AM", mode: "Online Video", available: true }
    ]
  },
  {
    id: "dr-rezwanul-haque",
    name: "Dr. Rezwanul Haque",
    credentials: "MBBS, MD (Gastroenterology)",
    roleSubtitle: "Hepatology & Digestive Health Specialist",
    specialty: "Gastroenterology",
    departmentId: "gastroenterology",
    hospital: "Square Digestive Care, Dhaka",
    city: "Dhaka",
    experienceYears: 11,
    rating: 4.8,
    reviewCount: 304,
    fee: 1400,
    followUpFee: 750,
    avatar: "/images/doctor_tanvir_ahmed_1797662432290.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 6:45 PM",
    about: "Focuses on GERD, peptic ulcer, IBS, fatty liver disease, hepatitis B/C monitoring, and personalized gut nutrition guidance.",
    bmdcReg: "A-50983",
    slots: [
      { id: "rh-1", day: "Today", date: "19 Dec", time: "6:45 PM", mode: "Online Video", available: true },
      { id: "rh-2", day: "Tomorrow", date: "20 Dec", time: "4:30 PM", mode: "In-Person", available: true },
      { id: "rh-3", day: "Tue", date: "22 Dec", time: "7:00 PM", mode: "Online Video", available: true }
    ]
  },
  {
    id: "dr-sabrina-chowdhury",
    name: "Dr. Sabrina Chowdhury",
    credentials: "MBBS, DEM, MD (Endocrinology)",
    roleSubtitle: "Diabetes & Thyroid Specialist",
    specialty: "Endocrinology & Diabetes",
    departmentId: "endocrinology",
    hospital: "Sylhet Metabolic & Diabetes Clinic",
    city: "Sylhet",
    experienceYears: 10,
    rating: 4.9,
    reviewCount: 263,
    fee: 1200,
    followUpFee: 650,
    avatar: "/images/doctor_nusrat_jahan_1797662434142.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 3:00 PM",
    about: "Dedicated endocrinologist helping patients manage Type 2 diabetes, gestational diabetes, hypothyroidism, PCOS hormone balance, and HbA1c targets.",
    bmdcReg: "A-56241",
    slots: [
      { id: "sc-1", day: "Today", date: "19 Dec", time: "3:00 PM", mode: "Online Video", available: true },
      { id: "sc-2", day: "Tomorrow", date: "20 Dec", time: "11:30 AM", mode: "In-Person", available: true },
      { id: "sc-3", day: "Mon", date: "21 Dec", time: "4:30 PM", mode: "Online Video", available: true }
    ]
  },
  {
    id: "dr-rakibul-islam",
    name: "Dr. Rakibul Islam",
    credentials: "MBBS, MD (Cardiology)",
    roleSubtitle: "Clinical Cardiologist & Echocardiographer",
    specialty: "Cardiology",
    departmentId: "cardiology",
    hospital: "Chattogram Heart Foundation",
    city: "Chattogram",
    experienceYears: 10,
    rating: 4.8,
    reviewCount: 184,
    fee: 1300,
    followUpFee: 700,
    avatar: "/images/doctor_kamrul_islam_1797662435798.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Tomorrow, 5:00 PM",
    about: "Provides evidence-based management for high blood pressure, heart failure follow-up, palpitations, and preventive cardiac risk screening.",
    bmdcReg: "A-57310",
    slots: [
      { id: "ri-1", day: "Tomorrow", date: "20 Dec", time: "5:00 PM", mode: "Online Video", available: true },
      { id: "ri-2", day: "Mon", date: "21 Dec", time: "6:00 PM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-mehjabin-akter",
    name: "Dr. Mehjabin Akter",
    credentials: "MBBS, DDV (Dermatology)",
    roleSubtitle: "Skin Allergy & Cosmetic Dermatologist",
    specialty: "Dermatology",
    departmentId: "dermatology",
    hospital: "Khulna Skin Wellness Center",
    city: "Khulna",
    experienceYears: 6,
    rating: 4.7,
    reviewCount: 149,
    fee: 900,
    followUpFee: 500,
    avatar: "/images/doctor_farhana_rahman_1797662435403.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 4:15 PM",
    about: "Consults on recurring skin rashes, acne scarring, fungal infections, pediatric eczema, and scalp hair thinning with practical home routines.",
    bmdcReg: "A-68204",
    slots: [
      { id: "ma-1", day: "Today", date: "19 Dec", time: "4:15 PM", mode: "Online Video", available: true },
      { id: "ma-2", day: "Tomorrow", date: "20 Dec", time: "12:30 PM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-tanmoy-roy",
    name: "Dr. Tanmoy Roy",
    credentials: "MBBS, MD (Neurology)",
    roleSubtitle: "Headache & Stroke Care Specialist",
    specialty: "Neurology",
    departmentId: "neurology",
    hospital: "Rajshahi Neuro Clinic",
    city: "Rajshahi",
    experienceYears: 9,
    rating: 4.8,
    reviewCount: 171,
    fee: 1200,
    followUpFee: 650,
    avatar: "/images/doctor_mahmudul_hasan_1797662434272.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Tomorrow, 3:30 PM",
    about: "Helps patients manage tension headaches, migraine prevention, carpal tunnel numbness, tremors, and post-stroke recovery plans.",
    bmdcReg: "A-59102",
    slots: [
      { id: "tr-1", day: "Tomorrow", date: "20 Dec", time: "3:30 PM", mode: "Online Video", available: true },
      { id: "tr-2", day: "Mon", date: "21 Dec", time: "5:30 PM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-saiful-islam",
    name: "Dr. Saiful Islam",
    credentials: "MBBS, MS (Ortho)",
    roleSubtitle: "Joint Care & Spine Consultant",
    specialty: "Orthopedics",
    departmentId: "orthopedics",
    hospital: "Khulna Bone & Rehab Hospital",
    city: "Khulna",
    experienceYears: 12,
    rating: 4.7,
    reviewCount: 162,
    fee: 1100,
    followUpFee: 600,
    avatar: "/images/doctor_kamrul_islam_1797662435798.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Tomorrow, 10:30 AM",
    about: "Specializes in cervical spondylosis, disc prolapse guidance, sports knee sprains, arthritis pain relief, and physiotherapy coordination.",
    bmdcReg: "A-53889",
    slots: [
      { id: "si-1", day: "Tomorrow", date: "20 Dec", time: "10:30 AM", mode: "Online Video", available: true },
      { id: "si-2", day: "Mon", date: "21 Dec", time: "4:00 PM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-tania-parvin",
    name: "Dr. Tania Parvin",
    credentials: "MBBS, MD (Pediatrics)",
    roleSubtitle: "Neonatal & Child Nutrition Consultant",
    specialty: "Pediatrics",
    departmentId: "pediatrics",
    hospital: "Sylhet Mother & Child Hospital",
    city: "Sylhet",
    experienceYears: 8,
    rating: 4.9,
    reviewCount: 205,
    fee: 900,
    followUpFee: 500,
    avatar: "/images/doctor_nusrat_jahan_1797662434142.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 6:00 PM",
    about: "Supports parents on newborn feeding, childhood asthma, seasonal viral fever, vaccination catch-up, and picky eating nutrition plans.",
    bmdcReg: "A-62411",
    slots: [
      { id: "tp-1", day: "Today", date: "19 Dec", time: "6:00 PM", mode: "Online Video", available: true },
      { id: "tp-2", day: "Tomorrow", date: "20 Dec", time: "9:00 AM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-kazi-arif",
    name: "Dr. Kazi Arifur Rahman",
    credentials: "MBBS, BCS (Health), FCPS (Medicine)",
    roleSubtitle: "Consultant Physician & Fever Specialist",
    specialty: "General Medicine",
    departmentId: "general-medicine",
    hospital: "Popular Diagnostic Centre, Rajshahi",
    city: "Rajshahi",
    experienceYears: 9,
    rating: 4.8,
    reviewCount: 256,
    fee: 700,
    followUpFee: 400,
    avatar: "/images/doctor_tanvir_ahmed_1797662432290.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 2:00 PM",
    about: "Primary adult consultant for dengue/viral fever monitoring, blood pressure checks, gastric complaints, cough, and lab report interpretation.",
    bmdcReg: "A-57904",
    slots: [
      { id: "ka-1", day: "Today", date: "19 Dec", time: "2:00 PM", mode: "Online Video", available: true },
      { id: "ka-2", day: "Today", date: "19 Dec", time: "5:45 PM", mode: "In-Person", available: true },
      { id: "ka-3", day: "Tomorrow", date: "20 Dec", time: "10:15 AM", mode: "Online Video", available: true }
    ]
  },
  {
    id: "dr-mahfuz-chowdhury",
    name: "Dr. Mahfuz Chowdhury",
    credentials: "MBBS, MD (Pulmonology), FCCP",
    roleSubtitle: "Chest & Respiratory Medicine Specialist",
    specialty: "Pulmonology & Chest",
    departmentId: "pulmonology",
    hospital: "Evercare Hospital, Bashundhara",
    city: "Dhaka",
    experienceYears: 13,
    rating: 4.9,
    reviewCount: 278,
    fee: 1400,
    followUpFee: 700,
    avatar: "/images/doctor_kamrul_islam_1797662435798.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 5:00 PM",
    about: "Consultant pulmonologist managing adult asthma, COPD, persistent post-viral cough, sleep apnea, and chest imaging reviews.",
    bmdcReg: "A-47120",
    slots: [
      { id: "mc-1", day: "Today", date: "19 Dec", time: "5:00 PM", mode: "Online Video", available: true },
      { id: "mc-2", day: "Tomorrow", date: "20 Dec", time: "11:00 AM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-farzana-akter",
    name: "Dr. Farzana Akter",
    credentials: "MBBS, FCPS (Medicine), MD (Chest)",
    roleSubtitle: "Asthma & Allergy Pulmonologist",
    specialty: "Pulmonology & Chest",
    departmentId: "pulmonology",
    hospital: "Max Hospital & Diagnostic, Chattogram",
    city: "Chattogram",
    experienceYears: 9,
    rating: 4.8,
    reviewCount: 164,
    fee: 1100,
    followUpFee: 600,
    avatar: "/images/doctor_farhana_rahman_1797662435403.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Tomorrow, 3:00 PM",
    about: "Specializes in allergic airway disease, inhaler technique coaching, tuberculosis screening, and seasonal bronchitis care.",
    bmdcReg: "A-61045",
    slots: [
      { id: "fa-1", day: "Tomorrow", date: "20 Dec", time: "3:00 PM", mode: "Online Video", available: true },
      { id: "fa-2", day: "Mon", date: "21 Dec", time: "6:00 PM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-zahirul-haque",
    name: "Dr. Zahirul Haque",
    credentials: "MBBS, MD (Nephrology)",
    roleSubtitle: "Senior Kidney & Hypertension Specialist",
    specialty: "Nephrology (Kidney Care)",
    departmentId: "nephrology",
    hospital: "Square Hospital, Panthapath",
    city: "Dhaka",
    experienceYears: 15,
    rating: 4.9,
    reviewCount: 312,
    fee: 1600,
    followUpFee: 850,
    avatar: "/images/doctor_mahmudul_hasan_1797662434272.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 7:00 PM",
    about: "Experienced nephrologist caring for chronic kidney disease, diabetic nephropathy, electrolyte disorders, and hemodialysis planning.",
    bmdcReg: "A-44908",
    slots: [
      { id: "zh-1", day: "Today", date: "19 Dec", time: "7:00 PM", mode: "Online Video", available: true },
      { id: "zh-2", day: "Tomorrow", date: "20 Dec", time: "4:00 PM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-nafisa-tabassum",
    name: "Dr. Nafisa Tabassum",
    credentials: "MBBS, MD (Nephrology)",
    roleSubtitle: "Consultant Nephrologist",
    specialty: "Nephrology (Kidney Care)",
    departmentId: "nephrology",
    hospital: "Sher-e-Bangla Medical Chamber",
    city: "Barishal",
    experienceYears: 8,
    rating: 4.8,
    reviewCount: 139,
    fee: 1200,
    followUpFee: 600,
    avatar: "/images/doctor_sharmin_akter_1797662435766.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Tomorrow, 10:00 AM",
    about: "Provides accessible kidney function reviews, urine report evaluation, and blood pressure optimization for patients across Barishal.",
    bmdcReg: "A-63820",
    slots: [
      { id: "nt-1", day: "Tomorrow", date: "20 Dec", time: "10:00 AM", mode: "Online Video", available: true },
      { id: "nt-2", day: "Mon", date: "21 Dec", time: "4:30 PM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-rafiq-uddin",
    name: "Dr. Rafiq Uddin",
    credentials: "MBBS, MS (Urology)",
    roleSubtitle: "Urologist & Endourology Consultant",
    specialty: "Urology",
    departmentId: "urology",
    hospital: "Labaid Specialized Hospital, Dhanmondi",
    city: "Dhaka",
    experienceYears: 14,
    rating: 4.9,
    reviewCount: 229,
    fee: 1500,
    followUpFee: 750,
    avatar: "/images/doctor_tanvir_ahmed_1797662432290.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 6:30 PM",
    about: "Focuses on kidney stone prevention, benign prostate enlargement, recurrent UTIs, and minimally invasive urological guidance.",
    bmdcReg: "A-48315",
    slots: [
      { id: "ru-1", day: "Today", date: "19 Dec", time: "6:30 PM", mode: "Online Video", available: true },
      { id: "ru-2", day: "Tomorrow", date: "20 Dec", time: "5:00 PM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-asif-mahmood",
    name: "Dr. Asif Mahmood",
    credentials: "MBBS, MS (Urology)",
    roleSubtitle: "Kidney Stone & Prostate Specialist",
    specialty: "Urology",
    departmentId: "urology",
    hospital: "Rangpur Community Medical Hospital",
    city: "Rangpur",
    experienceYears: 10,
    rating: 4.7,
    reviewCount: 118,
    fee: 1100,
    followUpFee: 550,
    avatar: "/images/doctor_kamrul_islam_1797662435798.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Tomorrow, 1:00 PM",
    about: "Consultant urologist providing ultrasound review, urinary tract infection treatment, and surgical preparation across Rangpur.",
    bmdcReg: "A-59102",
    slots: [
      { id: "am-1", day: "Tomorrow", date: "20 Dec", time: "1:00 PM", mode: "Online Video", available: true },
      { id: "am-2", day: "Mon", date: "21 Dec", time: "3:30 PM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-sharin-kabir",
    name: "Dr. Sharin Kabir",
    credentials: "BDS, FCPS (Orthodontics)",
    roleSubtitle: "Dental Surgeon & Orthodontist",
    specialty: "Dental & Maxillofacial",
    departmentId: "dental",
    hospital: "United Hospital Dental Wing, Gulshan",
    city: "Dhaka",
    experienceYears: 9,
    rating: 4.9,
    reviewCount: 247,
    fee: 1e3,
    followUpFee: 500,
    avatar: "/images/doctor_nusrat_jahan_1797662434142.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 4:00 PM",
    about: "Provides braces and aligner consultations, toothache triage, cosmetic smile planning, and painless root canal guidance.",
    bmdcReg: "D-04218",
    slots: [
      { id: "sk-1", day: "Today", date: "19 Dec", time: "4:00 PM", mode: "Online Video", available: true },
      { id: "sk-2", day: "Tomorrow", date: "20 Dec", time: "11:30 AM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-ashikur-rahman",
    name: "Dr. Ashikur Rahman",
    credentials: "BDS, MS (Oral & Maxillofacial Surgery)",
    roleSubtitle: "Oral Surgeon & Gum Care Specialist",
    specialty: "Dental & Maxillofacial",
    departmentId: "dental",
    hospital: "Swadesh Hospital Dental Centre",
    city: "Mymensingh",
    experienceYears: 7,
    rating: 4.8,
    reviewCount: 141,
    fee: 800,
    followUpFee: 400,
    avatar: "/images/doctor_tanvir_ahmed_1797662432290.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Tomorrow, 5:30 PM",
    about: "Treats impacted wisdom teeth, dental infections, gum bleeding, jaw joint pain, and oral surgical referrals.",
    bmdcReg: "D-06119",
    slots: [
      { id: "ar-1", day: "Tomorrow", date: "20 Dec", time: "5:30 PM", mode: "In-Person", available: true },
      { id: "ar-2", day: "Mon", date: "21 Dec", time: "10:30 AM", mode: "Online Video", available: true }
    ]
  },
  {
    id: "dr-anwar-hossain",
    name: "Dr. Anwar Hossain",
    credentials: "MBBS, MD (Medical Oncology)",
    roleSubtitle: "Senior Clinical Oncologist",
    specialty: "Oncology (Cancer Care)",
    departmentId: "oncology",
    hospital: "United Hospital Cancer Centre, Gulshan",
    city: "Dhaka",
    experienceYears: 16,
    rating: 4.9,
    reviewCount: 194,
    fee: 1800,
    followUpFee: 900,
    avatar: "/images/doctor_mahmudul_hasan_1797662434272.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Tomorrow, 2:00 PM",
    about: "Offers structured oncology second opinions, biopsy/PET-CT staging review, targeted therapy planning, and survivorship follow-up.",
    bmdcReg: "A-41802",
    slots: [
      { id: "ah-1", day: "Tomorrow", date: "20 Dec", time: "2:00 PM", mode: "Online Video", available: true },
      { id: "ah-2", day: "Mon", date: "21 Dec", time: "4:00 PM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-mim-sultana",
    name: "Dr. Mim Sultana",
    credentials: "BPT, MPT (Musculoskeletal Rehab)",
    roleSubtitle: "Lead Physiotherapist & Rehab Specialist",
    specialty: "Physiotherapy & Rehab",
    departmentId: "physiotherapy",
    hospital: "Cumilla Medical Centre & Rehab",
    city: "Cumilla",
    experienceYears: 8,
    rating: 4.9,
    reviewCount: 183,
    fee: 800,
    followUpFee: 450,
    avatar: "/images/doctor_farhana_rahman_1797662435403.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 3:30 PM",
    about: "Designs guided home exercise programs for lower back pain, frozen shoulder, neck spondylosis, and post-injury recovery.",
    bmdcReg: "PT-2241",
    slots: [
      { id: "ms-1", day: "Today", date: "19 Dec", time: "3:30 PM", mode: "Online Video", available: true },
      { id: "ms-2", day: "Tomorrow", date: "20 Dec", time: "11:00 AM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-sabbir-ahmed",
    name: "Dr. Sabbir Ahmed",
    credentials: "MBBS, FCPS (Medicine), DEM",
    roleSubtitle: "Diabetes & Thyroid Consultant",
    specialty: "Endocrinology & Diabetes",
    departmentId: "endocrinology",
    hospital: "Shaheed Tajuddin Diagnostic Chamber",
    city: "Gazipur",
    experienceYears: 10,
    rating: 4.8,
    reviewCount: 176,
    fee: 1100,
    followUpFee: 600,
    avatar: "/images/doctor_tanvir_ahmed_1797662432290.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 6:15 PM",
    about: "Manages Type 2 diabetes, insulin titration, thyroid imbalance, gestational diabetes, and metabolic weight management.",
    bmdcReg: "A-56490",
    slots: [
      { id: "sa-1", day: "Today", date: "19 Dec", time: "6:15 PM", mode: "Online Video", available: true },
      { id: "sa-2", day: "Tomorrow", date: "20 Dec", time: "4:00 PM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-rehana-begum",
    name: "Dr. Rehana Begum",
    credentials: "BPT, MSc (Neuro Rehab)",
    roleSubtitle: "Stroke & Mobility Physiotherapist",
    specialty: "Physiotherapy & Rehab",
    departmentId: "physiotherapy",
    hospital: "Popular Diagnostic Centre, Narayanganj",
    city: "Narayanganj",
    experienceYears: 11,
    rating: 4.8,
    reviewCount: 152,
    fee: 900,
    followUpFee: 500,
    avatar: "/images/doctor_sharmin_akter_1797662435766.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Tomorrow, 9:30 AM",
    about: "Helps patients recover strength and balance after stroke, joint replacement, knee ligament surgery, and chronic posture strain.",
    bmdcReg: "PT-1984",
    slots: [
      { id: "rb-1", day: "Tomorrow", date: "20 Dec", time: "9:30 AM", mode: "Online Video", available: true },
      { id: "rb-2", day: "Mon", date: "21 Dec", time: "5:00 PM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-tarik-ul-islam",
    name: "Dr. Tarik Ul Islam",
    credentials: "MBBS, BCS (Health), FCPS (Medicine)",
    roleSubtitle: "Internal Medicine & Family Physician",
    specialty: "General Medicine",
    departmentId: "general-medicine",
    hospital: "Cox's Bazar Digital Hospital",
    city: "Cox's Bazar",
    experienceYears: 9,
    rating: 4.9,
    reviewCount: 168,
    fee: 750,
    followUpFee: 450,
    avatar: "/images/doctor_kamrul_islam_1797662435798.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 4:45 PM",
    about: "Trusted primary care physician supporting fever evaluation, blood pressure monitoring, gastric issues, and tourist emergency triage.",
    bmdcReg: "A-60319",
    slots: [
      { id: "ti-1", day: "Today", date: "19 Dec", time: "4:45 PM", mode: "Online Video", available: true },
      { id: "ti-2", day: "Tomorrow", date: "20 Dec", time: "10:30 AM", mode: "In-Person", available: true }
    ]
  },
  // --- Expanded Regional Coverage: Rajshahi (+2 -> 6) ---
  {
    id: "dr-ashraful-alam-raj",
    name: "Dr. Ashraful Alam",
    credentials: "MBBS, MD (Cardiology)",
    roleSubtitle: "Senior Cardiologist",
    specialty: "Cardiology",
    departmentId: "cardiology",
    hospital: "Rajshahi Medical College & Heart Centre",
    city: "Rajshahi",
    experienceYears: 13,
    rating: 4.9,
    reviewCount: 284,
    fee: 1100,
    followUpFee: 600,
    avatar: "/images/doctor_tanvir_ahmed_1797662432290.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 5:30 PM",
    about: "Specializes in hypertension management, chest pain evaluation, ECG review, and preventive heart care.",
    bmdcReg: "A-47120",
    slots: [
      { id: "aar-1", day: "Today", date: "19 Dec", time: "5:30 PM", mode: "Online Video", available: true },
      { id: "aar-2", day: "Tomorrow", date: "20 Dec", time: "11:00 AM", mode: "In-Person", available: true },
      { id: "aar-3", day: "Tomorrow", date: "20 Dec", time: "7:00 PM", mode: "Online Video", available: true }
    ]
  },
  {
    id: "dr-saima-sultana-raj",
    name: "Dr. Saima Sultana",
    credentials: "MBBS, FCPS (Obs & Gynae)",
    roleSubtitle: "Consultant Gynecologist",
    specialty: "Gynecology & Obstetrics",
    departmentId: "gynecology",
    hospital: "Ibn Sina Diagnostic, Rajshahi",
    city: "Rajshahi",
    experienceYears: 9,
    rating: 4.8,
    reviewCount: 215,
    fee: 950,
    followUpFee: 550,
    avatar: "/images/doctor_nusrat_jahan_1797662434142.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 6:15 PM",
    about: "Women\u2019s health consultant focused on prenatal care, PCOS, menstrual wellness, and maternal follow-ups.",
    bmdcReg: "A-58912",
    slots: [
      { id: "ssr-1", day: "Today", date: "19 Dec", time: "6:15 PM", mode: "Online Video", available: true },
      { id: "ssr-2", day: "Tomorrow", date: "20 Dec", time: "3:30 PM", mode: "In-Person", available: true }
    ]
  },
  // --- Expanded Regional Coverage: Khulna (+3 -> 6) ---
  {
    id: "dr-kamruzzaman-khl",
    name: "Dr. Kamruzzaman Khan",
    credentials: "MBBS, MS (Orthopedics)",
    roleSubtitle: "Orthopedic & Spine Specialist",
    specialty: "Orthopedics",
    departmentId: "orthopedics",
    hospital: "Khulna City Medical College Hospital",
    city: "Khulna",
    experienceYears: 11,
    rating: 4.8,
    reviewCount: 198,
    fee: 1e3,
    followUpFee: 600,
    avatar: "/images/doctor_mahmudul_hasan_1797662434272.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 4:30 PM",
    about: "Experienced in joint pain, back pain, sports injuries, arthritis care, and fracture rehabilitation.",
    bmdcReg: "A-49831",
    slots: [
      { id: "kkk-1", day: "Today", date: "19 Dec", time: "4:30 PM", mode: "Online Video", available: true },
      { id: "kkk-2", day: "Tomorrow", date: "20 Dec", time: "10:00 AM", mode: "In-Person", available: true },
      { id: "kkk-3", day: "Tomorrow", date: "20 Dec", time: "6:30 PM", mode: "Online Video", available: true }
    ]
  },
  {
    id: "dr-nasima-begum-khl",
    name: "Dr. Nasima Begum",
    credentials: "MBBS, FCPS (Pediatrics)",
    roleSubtitle: "Child Health Specialist",
    specialty: "Pediatrics",
    departmentId: "pediatrics",
    hospital: "Gazi Medical College Hospital, Khulna",
    city: "Khulna",
    experienceYears: 10,
    rating: 4.9,
    reviewCount: 242,
    fee: 900,
    followUpFee: 500,
    avatar: "/images/doctor_farhana_rahman_1797662435403.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 7:00 PM",
    about: "Trusted pediatrician for newborn care, childhood fever, vaccination guidance, and nutrition planning.",
    bmdcReg: "A-53420",
    slots: [
      { id: "nbk-1", day: "Today", date: "19 Dec", time: "7:00 PM", mode: "Online Video", available: true },
      { id: "nbk-2", day: "Tomorrow", date: "20 Dec", time: "11:30 AM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-habibur-rahman-khl",
    name: "Dr. Habibur Rahman",
    credentials: "MBBS, MD (Gastroenterology)",
    roleSubtitle: "Liver & Digestive Care Specialist",
    specialty: "Gastroenterology",
    departmentId: "gastroenterology",
    hospital: "Popular Diagnostic Centre, Khulna",
    city: "Khulna",
    experienceYears: 12,
    rating: 4.8,
    reviewCount: 176,
    fee: 1050,
    followUpFee: 550,
    avatar: "/images/doctor_kamrul_islam_1797662435798.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Tomorrow, 9:30 AM",
    about: "Treats gastric acidity, IBS, peptic ulcer, fatty liver disease, and chronic digestive complaints.",
    bmdcReg: "A-46704",
    slots: [
      { id: "hrk-1", day: "Tomorrow", date: "20 Dec", time: "9:30 AM", mode: "In-Person", available: true },
      { id: "hrk-2", day: "Tomorrow", date: "20 Dec", time: "8:00 PM", mode: "Online Video", available: true }
    ]
  },
  // --- Expanded Regional Coverage: Barishal (+5 -> 6) ---
  {
    id: "dr-rezaul-karim-bar",
    name: "Dr. Rezaul Karim",
    credentials: "MBBS, MD (Cardiology)",
    roleSubtitle: "Clinical Cardiologist",
    specialty: "Cardiology",
    departmentId: "cardiology",
    hospital: "Sher-e-Bangla Medical Centre, Barishal",
    city: "Barishal",
    experienceYears: 14,
    rating: 4.9,
    reviewCount: 231,
    fee: 1e3,
    followUpFee: 550,
    avatar: "/images/doctor_tanvir_ahmed_1797662432290.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 5:00 PM",
    about: "Dedicated heart specialist covering high blood pressure, chest discomfort, lipid control, and ECG advice.",
    bmdcReg: "A-42910",
    slots: [
      { id: "rkb-1", day: "Today", date: "19 Dec", time: "5:00 PM", mode: "Online Video", available: true },
      { id: "rkb-2", day: "Tomorrow", date: "20 Dec", time: "10:30 AM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-tahmina-akter-bar",
    name: "Dr. Tahmina Akter",
    credentials: "MBBS, FCPS (Obs & Gynae)",
    roleSubtitle: "Gynecology & Women Health",
    specialty: "Gynecology & Obstetrics",
    departmentId: "gynecology",
    hospital: "Rahat Anwar Hospital, Barishal",
    city: "Barishal",
    experienceYears: 9,
    rating: 4.8,
    reviewCount: 164,
    fee: 850,
    followUpFee: 500,
    avatar: "/images/doctor_sharmin_akter_1797662435766.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 6:30 PM",
    about: "Compassionate care for antenatal checkups, hormonal imbalance, PCOS, and women\u2019s preventive wellness.",
    bmdcReg: "A-57214",
    slots: [
      { id: "tab-1", day: "Today", date: "19 Dec", time: "6:30 PM", mode: "Online Video", available: true },
      { id: "tab-2", day: "Tomorrow", date: "20 Dec", time: "4:00 PM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-shafiqul-islam-bar",
    name: "Dr. Shafiqul Islam",
    credentials: "MBBS, MD (Neurology)",
    roleSubtitle: "Neurology & Migraine Specialist",
    specialty: "Neurology",
    departmentId: "neurology",
    hospital: "Medinova Diagnostic, Barishal",
    city: "Barishal",
    experienceYears: 10,
    rating: 4.7,
    reviewCount: 142,
    fee: 1e3,
    followUpFee: 550,
    avatar: "/images/doctor_mahmudul_hasan_1797662434272.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Tomorrow, 11:00 AM",
    about: "Specializes in chronic headaches, vertigo, numbness, stroke follow-up, and nerve disorders.",
    bmdcReg: "A-51108",
    slots: [
      { id: "sib-1", day: "Tomorrow", date: "20 Dec", time: "11:00 AM", mode: "In-Person", available: true },
      { id: "sib-2", day: "Tomorrow", date: "20 Dec", time: "7:30 PM", mode: "Online Video", available: true }
    ]
  },
  {
    id: "dr-moushumi-das-bar",
    name: "Dr. Moushumi Das",
    credentials: "MBBS, DCH (Pediatrics)",
    roleSubtitle: "Pediatrician & Child Specialist",
    specialty: "Pediatrics",
    departmentId: "pediatrics",
    hospital: "Islami Bank Hospital, Barishal",
    city: "Barishal",
    experienceYears: 8,
    rating: 4.9,
    reviewCount: 189,
    fee: 750,
    followUpFee: 450,
    avatar: "/images/doctor_nusrat_jahan_1797662434142.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 4:00 PM",
    about: "Dedicated to pediatric fever, respiratory infections, allergies, and growth monitoring.",
    bmdcReg: "A-61409",
    slots: [
      { id: "mdb-1", day: "Today", date: "19 Dec", time: "4:00 PM", mode: "Online Video", available: true },
      { id: "mdb-2", day: "Tomorrow", date: "20 Dec", time: "10:00 AM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-firoz-mahmud-bar",
    name: "Dr. Firoz Mahmud",
    credentials: "MBBS, DDV (Dermatology)",
    roleSubtitle: "Skin, Hair & Allergy Specialist",
    specialty: "Dermatology",
    departmentId: "dermatology",
    hospital: "Popular Diagnostic Centre, Barishal",
    city: "Barishal",
    experienceYears: 9,
    rating: 4.8,
    reviewCount: 151,
    fee: 800,
    followUpFee: 450,
    avatar: "/images/doctor_kamrul_islam_1797662435798.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 8:00 PM",
    about: "Treats eczema, acne, fungal skin infections, dandruff, and seasonal skin allergies.",
    bmdcReg: "A-59843",
    slots: [
      { id: "fmb-1", day: "Today", date: "19 Dec", time: "8:00 PM", mode: "Online Video", available: true },
      { id: "fmb-2", day: "Tomorrow", date: "20 Dec", time: "5:00 PM", mode: "In-Person", available: true }
    ]
  },
  // --- Expanded Regional Coverage: Rangpur (+5 -> 6) ---
  {
    id: "dr-mostafizur-rng",
    name: "Dr. Mostafizur Rahman",
    credentials: "MBBS, FCPS (Medicine)",
    roleSubtitle: "Internal Medicine Consultant",
    specialty: "General Medicine",
    departmentId: "general-medicine",
    hospital: "Rangpur Community Medical College",
    city: "Rangpur",
    experienceYears: 12,
    rating: 4.8,
    reviewCount: 204,
    fee: 750,
    followUpFee: 450,
    avatar: "/images/doctor_tanvir_ahmed_1797662432290.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 4:30 PM",
    about: "Handles fever, viral infections, diabetes follow-up, blood pressure control, and adult primary care.",
    bmdcReg: "A-48321",
    slots: [
      { id: "mrr-1", day: "Today", date: "19 Dec", time: "4:30 PM", mode: "Online Video", available: true },
      { id: "mrr-2", day: "Tomorrow", date: "20 Dec", time: "10:00 AM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-rokeya-sultana-rng",
    name: "Dr. Rokeya Sultana",
    credentials: "MBBS, MS (Obs & Gynae)",
    roleSubtitle: "Senior Gynecologist",
    specialty: "Gynecology & Obstetrics",
    departmentId: "gynecology",
    hospital: "Prime Medical College Hospital, Rangpur",
    city: "Rangpur",
    experienceYears: 11,
    rating: 4.9,
    reviewCount: 221,
    fee: 900,
    followUpFee: 500,
    avatar: "/images/doctor_farhana_rahman_1797662435403.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 6:00 PM",
    about: "Provides pregnancy supervision, fertility counseling, menstrual care, and postpartum follow-up.",
    bmdcReg: "A-50922",
    slots: [
      { id: "rsr-1", day: "Today", date: "19 Dec", time: "6:00 PM", mode: "Online Video", available: true },
      { id: "rsr-2", day: "Tomorrow", date: "20 Dec", time: "3:00 PM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-anik-chowdhury-rng",
    name: "Dr. Anik Chowdhury",
    credentials: "MBBS, MD (Cardiology)",
    roleSubtitle: "Consultant Cardiologist",
    specialty: "Cardiology",
    departmentId: "cardiology",
    hospital: "Doctors Community Hospital, Rangpur",
    city: "Rangpur",
    experienceYears: 10,
    rating: 4.8,
    reviewCount: 173,
    fee: 1e3,
    followUpFee: 550,
    avatar: "/images/doctor_kamrul_islam_1797662435798.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Tomorrow, 11:30 AM",
    about: "Manages coronary risk factors, chest tightness, palpitations, cholesterol, and ECG reporting.",
    bmdcReg: "A-54116",
    slots: [
      { id: "acr-1", day: "Tomorrow", date: "20 Dec", time: "11:30 AM", mode: "In-Person", available: true },
      { id: "acr-2", day: "Tomorrow", date: "20 Dec", time: "7:00 PM", mode: "Online Video", available: true }
    ]
  },
  {
    id: "dr-nilufa-yeasmin-rng",
    name: "Dr. Nilufa Yeasmin",
    credentials: "MBBS, FCPS (Pediatrics)",
    roleSubtitle: "Neonatal & Child Specialist",
    specialty: "Pediatrics",
    departmentId: "pediatrics",
    hospital: "Popular Diagnostic Centre, Rangpur",
    city: "Rangpur",
    experienceYears: 8,
    rating: 4.9,
    reviewCount: 158,
    fee: 800,
    followUpFee: 450,
    avatar: "/images/doctor_nusrat_jahan_1797662434142.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 5:15 PM",
    about: "Specializes in infant feeding, childhood cough & asthma, fever care, and immunization schedules.",
    bmdcReg: "A-62115",
    slots: [
      { id: "nyr-1", day: "Today", date: "19 Dec", time: "5:15 PM", mode: "Online Video", available: true },
      { id: "nyr-2", day: "Tomorrow", date: "20 Dec", time: "9:30 AM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-zahid-hasan-rng",
    name: "Dr. Zahid Hasan",
    credentials: "MBBS, DLO (ENT)",
    roleSubtitle: "Ear, Nose & Throat Specialist",
    specialty: "ENT & Head-Neck",
    departmentId: "ent",
    hospital: "Labaid Diagnostic, Rangpur",
    city: "Rangpur",
    experienceYears: 9,
    rating: 4.7,
    reviewCount: 134,
    fee: 850,
    followUpFee: 450,
    avatar: "/images/doctor_mahmudul_hasan_1797662434272.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Tomorrow, 4:00 PM",
    about: "Treats sinusitis, tonsillitis, ear pain, voice hoarseness, and allergic rhinitis.",
    bmdcReg: "A-58430",
    slots: [
      { id: "zhr-1", day: "Tomorrow", date: "20 Dec", time: "4:00 PM", mode: "In-Person", available: true },
      { id: "zhr-2", day: "Tomorrow", date: "20 Dec", time: "8:15 PM", mode: "Online Video", available: true }
    ]
  },
  // --- Expanded Regional Coverage: Mymensingh (+5 -> 6) ---
  {
    id: "dr-monirul-islam-mym",
    name: "Dr. Monirul Islam",
    credentials: "MBBS, MD (Cardiology)",
    roleSubtitle: "Preventive Cardiologist",
    specialty: "Cardiology",
    departmentId: "cardiology",
    hospital: "Mymensingh Heart Care Centre",
    city: "Mymensingh",
    experienceYears: 12,
    rating: 4.9,
    reviewCount: 248,
    fee: 1e3,
    followUpFee: 550,
    avatar: "/images/doctor_tanvir_ahmed_1797662432290.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 6:00 PM",
    about: "Focuses on hypertension, heart rhythm checks, chest pain screening, and post-stent follow-up.",
    bmdcReg: "A-47910",
    slots: [
      { id: "mim-1", day: "Today", date: "19 Dec", time: "6:00 PM", mode: "Online Video", available: true },
      { id: "mim-2", day: "Tomorrow", date: "20 Dec", time: "10:30 AM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-sabina-yasmin-mym",
    name: "Dr. Sabina Yasmin",
    credentials: "MBBS, FCPS (Obs & Gynae)",
    roleSubtitle: "Consultant Gynecologist",
    specialty: "Gynecology & Obstetrics",
    departmentId: "gynecology",
    hospital: "Nexus Cardiac & General Hospital, Mymensingh",
    city: "Mymensingh",
    experienceYears: 10,
    rating: 4.8,
    reviewCount: 193,
    fee: 900,
    followUpFee: 500,
    avatar: "/images/doctor_sharmin_akter_1797662435766.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 5:00 PM",
    about: "Women\u2019s specialist offering maternal care, irregular period management, and thyroid-pregnancy support.",
    bmdcReg: "A-55824",
    slots: [
      { id: "sym-1", day: "Today", date: "19 Dec", time: "5:00 PM", mode: "Online Video", available: true },
      { id: "sym-2", day: "Tomorrow", date: "20 Dec", time: "3:30 PM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-towhid-ahmed-mym",
    name: "Dr. Towhid Ahmed",
    credentials: "MBBS, MD (Neurology)",
    roleSubtitle: "Consultant Neurologist",
    specialty: "Neurology",
    departmentId: "neurology",
    hospital: "Popular Diagnostic Centre, Mymensingh",
    city: "Mymensingh",
    experienceYears: 9,
    rating: 4.8,
    reviewCount: 162,
    fee: 1050,
    followUpFee: 600,
    avatar: "/images/doctor_mahmudul_hasan_1797662434272.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Tomorrow, 11:00 AM",
    about: "Treats migraine, dizziness, neuropathy, seizure management, and sleep-related headaches.",
    bmdcReg: "A-56290",
    slots: [
      { id: "tam-1", day: "Tomorrow", date: "20 Dec", time: "11:00 AM", mode: "In-Person", available: true },
      { id: "tam-2", day: "Tomorrow", date: "20 Dec", time: "7:30 PM", mode: "Online Video", available: true }
    ]
  },
  {
    id: "dr-farzana-kabir-mym",
    name: "Dr. Farzana Kabir",
    credentials: "MBBS, MD (Dermatology)",
    roleSubtitle: "Clinical Dermatologist",
    specialty: "Dermatology",
    departmentId: "dermatology",
    hospital: "Sodesh Hospital, Mymensingh",
    city: "Mymensingh",
    experienceYears: 7,
    rating: 4.8,
    reviewCount: 147,
    fee: 850,
    followUpFee: 500,
    avatar: "/images/doctor_farhana_rahman_1797662435403.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 7:15 PM",
    about: "Skin and allergy specialist for acne, pigmentation, hair loss, eczema, and rash evaluation.",
    bmdcReg: "A-64102",
    slots: [
      { id: "fkm-1", day: "Today", date: "19 Dec", time: "7:15 PM", mode: "Online Video", available: true },
      { id: "fkm-2", day: "Tomorrow", date: "20 Dec", time: "4:30 PM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-saiful-alam-mym",
    name: "Dr. Saiful Alam",
    credentials: "MBBS, FCPS (Medicine)",
    roleSubtitle: "Medicine & Diabetes Physician",
    specialty: "General Medicine",
    departmentId: "general-medicine",
    hospital: "Pranto Specialised Hospital, Mymensingh",
    city: "Mymensingh",
    experienceYears: 11,
    rating: 4.9,
    reviewCount: 201,
    fee: 750,
    followUpFee: 450,
    avatar: "/images/doctor_kamrul_islam_1797662435798.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 4:00 PM",
    about: "Trusted physician for fever, cough, diabetes, thyroid care, and annual preventive health reviews.",
    bmdcReg: "A-49380",
    slots: [
      { id: "sam-1", day: "Today", date: "19 Dec", time: "4:00 PM", mode: "Online Video", available: true },
      { id: "sam-2", day: "Tomorrow", date: "20 Dec", time: "12:00 PM", mode: "In-Person", available: true }
    ]
  },
  // --- Expanded Regional Coverage: Cumilla (+5 -> 6) ---
  {
    id: "dr-mahfuzur-cum",
    name: "Dr. Mahfuzur Rahman",
    credentials: "MBBS, MD (Cardiology)",
    roleSubtitle: "Interventional Cardiologist",
    specialty: "Cardiology",
    departmentId: "cardiology",
    hospital: "Cumilla Medical Centre (Tower)",
    city: "Cumilla",
    experienceYears: 13,
    rating: 4.9,
    reviewCount: 263,
    fee: 1050,
    followUpFee: 600,
    avatar: "/images/doctor_tanvir_ahmed_1797662432290.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 5:30 PM",
    about: "Experienced in hypertension, ischemic heart disease, echo/ECG review, and preventive cardiology.",
    bmdcReg: "A-46218",
    slots: [
      { id: "mrc-1", day: "Today", date: "19 Dec", time: "5:30 PM", mode: "Online Video", available: true },
      { id: "mrc-2", day: "Tomorrow", date: "20 Dec", time: "10:30 AM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-jesmin-nahar-cum",
    name: "Dr. Jesmin Nahar",
    credentials: "MBBS, FCPS (Pediatrics)",
    roleSubtitle: "Child & Adolescent Specialist",
    specialty: "Pediatrics",
    departmentId: "pediatrics",
    hospital: "Moon Hospital, Cumilla",
    city: "Cumilla",
    experienceYears: 9,
    rating: 4.8,
    reviewCount: 185,
    fee: 850,
    followUpFee: 450,
    avatar: "/images/doctor_nusrat_jahan_1797662434142.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 6:45 PM",
    about: "Helps families manage childhood fever, cough, tummy upsets, nutrition, and vaccine schedules.",
    bmdcReg: "A-57804",
    slots: [
      { id: "jnc-1", day: "Today", date: "19 Dec", time: "6:45 PM", mode: "Online Video", available: true },
      { id: "jnc-2", day: "Tomorrow", date: "20 Dec", time: "11:00 AM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-arif-hossain-cum",
    name: "Dr. Arif Hossain",
    credentials: "MBBS, MS (Orthopedics)",
    roleSubtitle: "Bone, Joint & Trauma Specialist",
    specialty: "Orthopedics",
    departmentId: "orthopedics",
    hospital: "CD Path & Hospital, Cumilla",
    city: "Cumilla",
    experienceYears: 10,
    rating: 4.8,
    reviewCount: 171,
    fee: 950,
    followUpFee: 500,
    avatar: "/images/doctor_mahmudul_hasan_1797662434272.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Tomorrow, 10:00 AM",
    about: "Specializes in knee arthritis, slip disc, back pain, ligament injuries, and post-cast rehab.",
    bmdcReg: "A-52411",
    slots: [
      { id: "ahc-1", day: "Tomorrow", date: "20 Dec", time: "10:00 AM", mode: "In-Person", available: true },
      { id: "ahc-2", day: "Tomorrow", date: "20 Dec", time: "7:30 PM", mode: "Online Video", available: true }
    ]
  },
  {
    id: "dr-rumana-islam-cum",
    name: "Dr. Rumana Islam",
    credentials: "MBBS, DGO (Obs & Gynae)",
    roleSubtitle: "Gynecology & Maternal Care",
    specialty: "Gynecology & Obstetrics",
    departmentId: "gynecology",
    hospital: "Cumilla Trauma Centre & Hospital",
    city: "Cumilla",
    experienceYears: 8,
    rating: 4.8,
    reviewCount: 159,
    fee: 800,
    followUpFee: 450,
    avatar: "/images/doctor_sharmin_akter_1797662435766.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 4:30 PM",
    about: "Supports women through pregnancy follow-ups, hormonal balance, PCOS, and reproductive health.",
    bmdcReg: "A-61932",
    slots: [
      { id: "ric-1", day: "Today", date: "19 Dec", time: "4:30 PM", mode: "Online Video", available: true },
      { id: "ric-2", day: "Tomorrow", date: "20 Dec", time: "3:30 PM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-tanmoy-roy-cum",
    name: "Dr. Tanmoy Roy",
    credentials: "MBBS, MD (Endocrinology)",
    roleSubtitle: "Diabetes & Thyroid Specialist",
    specialty: "Endocrinology & Diabetes",
    departmentId: "endocrinology",
    hospital: "Popular Diagnostic Centre, Cumilla",
    city: "Cumilla",
    experienceYears: 9,
    rating: 4.9,
    reviewCount: 146,
    fee: 1e3,
    followUpFee: 550,
    avatar: "/images/doctor_kamrul_islam_1797662435798.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Tomorrow, 5:00 PM",
    about: "Expert in fasting glucose control, insulin titration, thyroid disorders, and weight management.",
    bmdcReg: "A-56603",
    slots: [
      { id: "trc-1", day: "Tomorrow", date: "20 Dec", time: "5:00 PM", mode: "In-Person", available: true },
      { id: "trc-2", day: "Tomorrow", date: "20 Dec", time: "8:30 PM", mode: "Online Video", available: true }
    ]
  },
  // --- Expanded Regional Coverage: Gazipur (+5 -> 6) ---
  {
    id: "dr-khaled-mahmud-gaz",
    name: "Dr. Khaled Mahmud",
    credentials: "MBBS, FCPS (Medicine)",
    roleSubtitle: "Senior Medicine Physician",
    specialty: "General Medicine",
    departmentId: "general-medicine",
    hospital: "Tairunnessa Memorial Hospital, Gazipur",
    city: "Gazipur",
    experienceYears: 11,
    rating: 4.8,
    reviewCount: 196,
    fee: 800,
    followUpFee: 450,
    avatar: "/images/doctor_kamrul_islam_1797662435798.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 5:00 PM",
    about: "Primary care specialist for fever, seasonal flu, gastric pain, blood pressure, and routine checkups.",
    bmdcReg: "A-50284",
    slots: [
      { id: "kmg-1", day: "Today", date: "19 Dec", time: "5:00 PM", mode: "Online Video", available: true },
      { id: "kmg-2", day: "Tomorrow", date: "20 Dec", time: "10:00 AM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-israt-jahan-gaz",
    name: "Dr. Israt Jahan",
    credentials: "MBBS, FCPS (Obs & Gynae)",
    roleSubtitle: "Gynecology & Obstetrics",
    specialty: "Gynecology & Obstetrics",
    departmentId: "gynecology",
    hospital: "City Medical College Hospital, Gazipur",
    city: "Gazipur",
    experienceYears: 10,
    rating: 4.9,
    reviewCount: 211,
    fee: 950,
    followUpFee: 500,
    avatar: "/images/doctor_farhana_rahman_1797662435403.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 6:15 PM",
    about: "Caring obstetrician and gynecologist for antenatal monitoring, PCOS, and women\u2019s wellness.",
    bmdcReg: "A-54991",
    slots: [
      { id: "ijg-1", day: "Today", date: "19 Dec", time: "6:15 PM", mode: "Online Video", available: true },
      { id: "ijg-2", day: "Tomorrow", date: "20 Dec", time: "4:00 PM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-rakibul-hasan-gaz",
    name: "Dr. Rakibul Hasan",
    credentials: "MBBS, MD (Cardiology)",
    roleSubtitle: "Consultant Cardiologist",
    specialty: "Cardiology",
    departmentId: "cardiology",
    hospital: "Ibn Sina Diagnostic, Gazipur",
    city: "Gazipur",
    experienceYears: 9,
    rating: 4.8,
    reviewCount: 164,
    fee: 1050,
    followUpFee: 600,
    avatar: "/images/doctor_tanvir_ahmed_1797662432290.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Tomorrow, 11:00 AM",
    about: "Focuses on chest discomfort, BP titration, lipid profile management, and preventive heart screening.",
    bmdcReg: "A-58112",
    slots: [
      { id: "rhg-1", day: "Tomorrow", date: "20 Dec", time: "11:00 AM", mode: "In-Person", available: true },
      { id: "rhg-2", day: "Tomorrow", date: "20 Dec", time: "7:45 PM", mode: "Online Video", available: true }
    ]
  },
  {
    id: "dr-tania-rahman-gaz",
    name: "Dr. Tania Rahman",
    credentials: "MBBS, DCH (Pediatrics)",
    roleSubtitle: "Pediatrician",
    specialty: "Pediatrics",
    departmentId: "pediatrics",
    hospital: "Popular Diagnostic Centre, Gazipur",
    city: "Gazipur",
    experienceYears: 8,
    rating: 4.9,
    reviewCount: 179,
    fee: 800,
    followUpFee: 450,
    avatar: "/images/doctor_nusrat_jahan_1797662434142.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 4:15 PM",
    about: "Experienced in infant fever, breathing trouble, allergies, and routine child growth advice.",
    bmdcReg: "A-61844",
    slots: [
      { id: "trg-1", day: "Today", date: "19 Dec", time: "4:15 PM", mode: "Online Video", available: true },
      { id: "trg-2", day: "Tomorrow", date: "20 Dec", time: "10:30 AM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-mehedi-hasan-gaz",
    name: "Dr. Mehedi Hasan",
    credentials: "MBBS, MD (Pulmonology)",
    roleSubtitle: "Chest & Asthma Specialist",
    specialty: "Pulmonology & Chest",
    departmentId: "pulmonology",
    hospital: "Sheikh Fazilatunnessa Hospital, Gazipur",
    city: "Gazipur",
    experienceYears: 10,
    rating: 4.8,
    reviewCount: 152,
    fee: 950,
    followUpFee: 500,
    avatar: "/images/doctor_mahmudul_hasan_1797662434272.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 8:00 PM",
    about: "Treats asthma, chronic cough, bronchitis, shortness of breath, and post-infection lung care.",
    bmdcReg: "A-53820",
    slots: [
      { id: "mhg-1", day: "Today", date: "19 Dec", time: "8:00 PM", mode: "Online Video", available: true },
      { id: "mhg-2", day: "Tomorrow", date: "20 Dec", time: "5:00 PM", mode: "In-Person", available: true }
    ]
  },
  // --- Expanded Regional Coverage: Narayanganj (+5 -> 6) ---
  {
    id: "dr-delwar-hossain-nar",
    name: "Dr. Delwar Hossain",
    credentials: "MBBS, MD (Cardiology)",
    roleSubtitle: "Cardiology Consultant",
    specialty: "Cardiology",
    departmentId: "cardiology",
    hospital: "Medinova Medical Services, Narayanganj",
    city: "Narayanganj",
    experienceYears: 13,
    rating: 4.9,
    reviewCount: 229,
    fee: 1100,
    followUpFee: 600,
    avatar: "/images/doctor_tanvir_ahmed_1797662432290.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 5:30 PM",
    about: "Specialized in heart health checks, blood pressure control, chest pain, and lipid management.",
    bmdcReg: "A-44903",
    slots: [
      { id: "dhn-1", day: "Today", date: "19 Dec", time: "5:30 PM", mode: "Online Video", available: true },
      { id: "dhn-2", day: "Tomorrow", date: "20 Dec", time: "11:00 AM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-shahnaz-parvin-nar",
    name: "Dr. Shahnaz Parvin",
    credentials: "MBBS, FCPS (Obs & Gynae)",
    roleSubtitle: "Senior Gynecologist",
    specialty: "Gynecology & Obstetrics",
    departmentId: "gynecology",
    hospital: "Popular Diagnostic Centre, Narayanganj",
    city: "Narayanganj",
    experienceYears: 11,
    rating: 4.9,
    reviewCount: 204,
    fee: 950,
    followUpFee: 550,
    avatar: "/images/doctor_sharmin_akter_1797662435766.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 6:00 PM",
    about: "Dedicated to safe pregnancy care, menstrual health, PCOS, and reproductive medicine.",
    bmdcReg: "A-51822",
    slots: [
      { id: "spn-1", day: "Today", date: "19 Dec", time: "6:00 PM", mode: "Online Video", available: true },
      { id: "spn-2", day: "Tomorrow", date: "20 Dec", time: "4:00 PM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-nazmul-haque-nar",
    name: "Dr. Nazmul Haque",
    credentials: "MBBS, MS (Orthopedics)",
    roleSubtitle: "Orthopedic Surgeon",
    specialty: "Orthopedics",
    departmentId: "orthopedics",
    hospital: "Khanpur General Hospital, Narayanganj",
    city: "Narayanganj",
    experienceYears: 10,
    rating: 4.8,
    reviewCount: 168,
    fee: 950,
    followUpFee: 500,
    avatar: "/images/doctor_mahmudul_hasan_1797662434272.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Tomorrow, 9:30 AM",
    about: "Treats knee pain, lumbar disc issues, arthritis, bone fractures, and sports sprains.",
    bmdcReg: "A-53107",
    slots: [
      { id: "nhn-1", day: "Tomorrow", date: "20 Dec", time: "9:30 AM", mode: "In-Person", available: true },
      { id: "nhn-2", day: "Tomorrow", date: "20 Dec", time: "7:00 PM", mode: "Online Video", available: true }
    ]
  },
  {
    id: "dr-sumaiya-rahman-nar",
    name: "Dr. Sumaiya Rahman",
    credentials: "MBBS, MD (Dermatology)",
    roleSubtitle: "Skin & Allergy Specialist",
    specialty: "Dermatology",
    departmentId: "dermatology",
    hospital: "Modern Diagnostic, Narayanganj",
    city: "Narayanganj",
    experienceYears: 7,
    rating: 4.8,
    reviewCount: 138,
    fee: 850,
    followUpFee: 450,
    avatar: "/images/doctor_farhana_rahman_1797662435403.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 7:30 PM",
    about: "Focuses on acne, eczema, fungal skin issues, hair fall, and allergic rashes.",
    bmdcReg: "A-65201",
    slots: [
      { id: "srn-1", day: "Today", date: "19 Dec", time: "7:30 PM", mode: "Online Video", available: true },
      { id: "srn-2", day: "Tomorrow", date: "20 Dec", time: "3:30 PM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-asaduzzaman-nar",
    name: "Dr. Asaduzzaman Mia",
    credentials: "MBBS, FCPS (Medicine)",
    roleSubtitle: "Internal Medicine Specialist",
    specialty: "General Medicine",
    departmentId: "general-medicine",
    hospital: "Labaid Diagnostic, Narayanganj",
    city: "Narayanganj",
    experienceYears: 12,
    rating: 4.8,
    reviewCount: 187,
    fee: 800,
    followUpFee: 450,
    avatar: "/images/doctor_kamrul_islam_1797662435798.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 4:00 PM",
    about: "General physician for viral fevers, diabetes monitoring, thyroid issues, and chest infections.",
    bmdcReg: "A-47612",
    slots: [
      { id: "amn-1", day: "Today", date: "19 Dec", time: "4:00 PM", mode: "Online Video", available: true },
      { id: "amn-2", day: "Tomorrow", date: "20 Dec", time: "12:00 PM", mode: "In-Person", available: true }
    ]
  },
  // --- Expanded Regional Coverage: Cox's Bazar (+5 -> 6) ---
  {
    id: "dr-salma-akter-cox",
    name: "Dr. Salma Akter",
    credentials: "MBBS, FCPS (Obs & Gynae)",
    roleSubtitle: "Gynecology & Women Health",
    specialty: "Gynecology & Obstetrics",
    departmentId: "gynecology",
    hospital: "Cox's Bazar Medical College Hospital",
    city: "Cox's Bazar",
    experienceYears: 10,
    rating: 4.9,
    reviewCount: 184,
    fee: 900,
    followUpFee: 500,
    avatar: "/images/doctor_nusrat_jahan_1797662434142.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 5:30 PM",
    about: "Provides antenatal checkups, PCOS treatment, maternal counseling, and safe delivery planning.",
    bmdcReg: "A-56114",
    slots: [
      { id: "sac-1", day: "Today", date: "19 Dec", time: "5:30 PM", mode: "Online Video", available: true },
      { id: "sac-2", day: "Tomorrow", date: "20 Dec", time: "11:00 AM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-jashim-uddin-cox",
    name: "Dr. Jashim Uddin",
    credentials: "MBBS, MD (Cardiology)",
    roleSubtitle: "Cardiology Specialist",
    specialty: "Cardiology",
    departmentId: "cardiology",
    hospital: "Chevron Clinical Lab, Cox's Bazar",
    city: "Cox's Bazar",
    experienceYears: 11,
    rating: 4.8,
    reviewCount: 162,
    fee: 1050,
    followUpFee: 600,
    avatar: "/images/doctor_tanvir_ahmed_1797662432290.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 6:30 PM",
    about: "Specialist in hypertension, chest tightness, lipid management, and preventive heart care.",
    bmdcReg: "A-52019",
    slots: [
      { id: "juc-1", day: "Today", date: "19 Dec", time: "6:30 PM", mode: "Online Video", available: true },
      { id: "juc-2", day: "Tomorrow", date: "20 Dec", time: "4:00 PM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-nafisa-tabassum-cox",
    name: "Dr. Nafisa Tabassum",
    credentials: "MBBS, DCH (Pediatrics)",
    roleSubtitle: "Child Specialist",
    specialty: "Pediatrics",
    departmentId: "pediatrics",
    hospital: "Union Hospital, Cox's Bazar",
    city: "Cox's Bazar",
    experienceYears: 8,
    rating: 4.9,
    reviewCount: 149,
    fee: 800,
    followUpFee: 450,
    avatar: "/images/doctor_sharmin_akter_1797662435766.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 4:00 PM",
    about: "Trusted pediatrician for children\u2019s fevers, coughs, travel illnesses, and immunization planning.",
    bmdcReg: "A-61042",
    slots: [
      { id: "ntc-1", day: "Today", date: "19 Dec", time: "4:00 PM", mode: "Online Video", available: true },
      { id: "ntc-2", day: "Tomorrow", date: "20 Dec", time: "10:30 AM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-shamsul-alam-cox",
    name: "Dr. Shamsul Alam",
    credentials: "MBBS, DDV (Dermatology)",
    roleSubtitle: "Skin, Sun & Allergy Specialist",
    specialty: "Dermatology",
    departmentId: "dermatology",
    hospital: "Coastal Care Diagnostic, Cox's Bazar",
    city: "Cox's Bazar",
    experienceYears: 9,
    rating: 4.8,
    reviewCount: 137,
    fee: 850,
    followUpFee: 450,
    avatar: "/images/doctor_mahmudul_hasan_1797662434272.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Tomorrow, 11:30 AM",
    about: "Specializes in sun allergy, rashes, fungal infections, eczema, acne, and hair care.",
    bmdcReg: "A-58320",
    slots: [
      { id: "sacx-1", day: "Tomorrow", date: "20 Dec", time: "11:30 AM", mode: "In-Person", available: true },
      { id: "sacx-2", day: "Tomorrow", date: "20 Dec", time: "7:45 PM", mode: "Online Video", available: true }
    ]
  },
  {
    id: "dr-lubna-karim-cox",
    name: "Dr. Lubna Karim",
    credentials: "MBBS, DLO (ENT)",
    roleSubtitle: "ENT & Head-Neck Specialist",
    specialty: "ENT & Head-Neck",
    departmentId: "ent",
    hospital: "Fuad Al-Khatib Hospital, Cox's Bazar",
    city: "Cox's Bazar",
    experienceYears: 7,
    rating: 4.7,
    reviewCount: 121,
    fee: 850,
    followUpFee: 450,
    avatar: "/images/doctor_farhana_rahman_1797662435403.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Tomorrow, 5:00 PM",
    about: "Handles ear pain, sinus headaches, tonsillitis, throat infections, and nasal allergy.",
    bmdcReg: "A-63918",
    slots: [
      { id: "lkc-1", day: "Tomorrow", date: "20 Dec", time: "5:00 PM", mode: "In-Person", available: true },
      { id: "lkc-2", day: "Tomorrow", date: "20 Dec", time: "8:15 PM", mode: "Online Video", available: true }
    ]
  },
  // --- Top-up: Chattogram (+2 -> 6), Sylhet (+3 -> 6), Rajshahi (+1 -> 6), Khulna (+1 -> 6) ---
  {
    id: "dr-imtiaj-ahmed-ctg",
    name: "Dr. Imtiaj Ahmed",
    credentials: "MBBS, MD (Neurology)",
    roleSubtitle: "Neurology & Headache Consultant",
    specialty: "Neurology",
    departmentId: "neurology",
    hospital: "Evercare Hospital, Chattogram",
    city: "Chattogram",
    experienceYears: 11,
    rating: 4.9,
    reviewCount: 234,
    fee: 1200,
    followUpFee: 700,
    avatar: "/images/doctor_mahmudul_hasan_1797662434272.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 6:00 PM",
    about: "Treats chronic migraine, vertigo, nerve pain, seizure care, and stroke recovery follow-ups.",
    bmdcReg: "A-49511",
    slots: [
      { id: "iac-1", day: "Today", date: "19 Dec", time: "6:00 PM", mode: "Online Video", available: true },
      { id: "iac-2", day: "Tomorrow", date: "20 Dec", time: "11:30 AM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-nusrat-chowdhury-ctg",
    name: "Dr. Nusrat Chowdhury",
    credentials: "MBBS, MD (Dermatology)",
    roleSubtitle: "Skin & Allergy Specialist",
    specialty: "Dermatology",
    departmentId: "dermatology",
    hospital: "Chevron Clinical Laboratory, Chattogram",
    city: "Chattogram",
    experienceYears: 8,
    rating: 4.8,
    reviewCount: 192,
    fee: 1e3,
    followUpFee: 550,
    avatar: "/images/doctor_farhana_rahman_1797662435403.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 7:30 PM",
    about: "Treats eczema, acne, skin allergies, scalp conditions, and fungal infections.",
    bmdcReg: "A-61452",
    slots: [
      { id: "ncc-1", day: "Today", date: "19 Dec", time: "7:30 PM", mode: "Online Video", available: true },
      { id: "ncc-2", day: "Tomorrow", date: "20 Dec", time: "4:00 PM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-faruque-ahmed-syl",
    name: "Dr. Faruque Ahmed",
    credentials: "MBBS, MD (Cardiology)",
    roleSubtitle: "Senior Cardiologist",
    specialty: "Cardiology",
    departmentId: "cardiology",
    hospital: "Sylhet MAG Osmani Heart Wing",
    city: "Sylhet",
    experienceYears: 14,
    rating: 4.9,
    reviewCount: 256,
    fee: 1100,
    followUpFee: 600,
    avatar: "/images/doctor_tanvir_ahmed_1797662432290.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 5:15 PM",
    about: "Specializes in high blood pressure, chest discomfort, lipid control, and ECG evaluation.",
    bmdcReg: "A-43820",
    slots: [
      { id: "fas-1", day: "Today", date: "19 Dec", time: "5:15 PM", mode: "Online Video", available: true },
      { id: "fas-2", day: "Tomorrow", date: "20 Dec", time: "10:00 AM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-mahbuba-begum-syl",
    name: "Dr. Mahbuba Begum",
    credentials: "MBBS, FCPS (Obs & Gynae)",
    roleSubtitle: "Gynecology & Obstetrics",
    specialty: "Gynecology & Obstetrics",
    departmentId: "gynecology",
    hospital: "Mount Adora Hospital, Sylhet",
    city: "Sylhet",
    experienceYears: 10,
    rating: 4.9,
    reviewCount: 218,
    fee: 950,
    followUpFee: 500,
    avatar: "/images/doctor_sharmin_akter_1797662435766.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 6:30 PM",
    about: "Provides antenatal care, PCOS management, safe motherhood counseling, and postpartum follow-up.",
    bmdcReg: "A-54901",
    slots: [
      { id: "mbs-1", day: "Today", date: "19 Dec", time: "6:30 PM", mode: "Online Video", available: true },
      { id: "mbs-2", day: "Tomorrow", date: "20 Dec", time: "3:30 PM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-shajahan-mia-syl",
    name: "Dr. Shajahan Mia",
    credentials: "MBBS, MS (Orthopedics)",
    roleSubtitle: "Orthopedic & Joint Specialist",
    specialty: "Orthopedics",
    departmentId: "orthopedics",
    hospital: "Ibn Sina Hospital, Sylhet",
    city: "Sylhet",
    experienceYears: 11,
    rating: 4.8,
    reviewCount: 184,
    fee: 1e3,
    followUpFee: 550,
    avatar: "/images/doctor_kamrul_islam_1797662435798.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Tomorrow, 11:00 AM",
    about: "Specializes in back pain, knee arthritis, sports sprains, fractures, and joint recovery.",
    bmdcReg: "A-50119",
    slots: [
      { id: "sms-1", day: "Tomorrow", date: "20 Dec", time: "11:00 AM", mode: "In-Person", available: true },
      { id: "sms-2", day: "Tomorrow", date: "20 Dec", time: "7:45 PM", mode: "Online Video", available: true }
    ]
  },
  {
    id: "dr-zakia-sultana-raj",
    name: "Dr. Zakia Sultana",
    credentials: "MBBS, DCH (Pediatrics)",
    roleSubtitle: "Child Specialist",
    specialty: "Pediatrics",
    departmentId: "pediatrics",
    hospital: "Popular Diagnostic Centre, Rajshahi",
    city: "Rajshahi",
    experienceYears: 8,
    rating: 4.8,
    reviewCount: 169,
    fee: 850,
    followUpFee: 450,
    avatar: "/images/doctor_nusrat_jahan_1797662434142.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 4:30 PM",
    about: "Dedicated pediatrician for child fever, cough, tummy care, nutrition, and immunization schedules.",
    bmdcReg: "A-60918",
    slots: [
      { id: "zsr-1", day: "Today", date: "19 Dec", time: "4:30 PM", mode: "Online Video", available: true },
      { id: "zsr-2", day: "Tomorrow", date: "20 Dec", time: "10:30 AM", mode: "In-Person", available: true }
    ]
  },
  {
    id: "dr-sadiqur-rahman-khl",
    name: "Dr. Sadiqur Rahman",
    credentials: "MBBS, MD (Endocrinology)",
    roleSubtitle: "Diabetes & Hormone Specialist",
    specialty: "Endocrinology & Diabetes",
    departmentId: "endocrinology",
    hospital: "Islami Bank Hospital, Khulna",
    city: "Khulna",
    experienceYears: 10,
    rating: 4.9,
    reviewCount: 181,
    fee: 1e3,
    followUpFee: 550,
    avatar: "/images/doctor_tanvir_ahmed_1797662432290.jpg",
    languages: ["Bangla", "English"],
    modes: ["Online Video", "In-Person"],
    nextAvailable: "Today, 7:15 PM",
    about: "Helps patients manage fasting glucose, HbA1c, insulin titration, thyroid balance, and BMI goals.",
    bmdcReg: "A-53612",
    slots: [
      { id: "srk-1", day: "Today", date: "19 Dec", time: "7:15 PM", mode: "Online Video", available: true },
      { id: "srk-2", day: "Tomorrow", date: "20 Dec", time: "4:00 PM", mode: "In-Person", available: true }
    ]
  }
];
var TESTIMONIALS = [
  {
    id: "t1",
    quote: "I found a cardiologist close to home and booked in minutes. Knowing the exact fee up front made everything effortless.",
    author: "Nusrat A.",
    city: "Dhaka",
    rating: 5,
    label: "Patient Feedback",
    specialty: "Cardiology \xB7 Online Video",
    avatarBg: "from-[#0d9488] to-[#0f766e]"
  },
  {
    id: "t2",
    quote: "Booking an evening video call for my daughter\u2019s fever saved us a late-night trip. The digital prescription arrived instantly.",
    author: "Tanvir R.",
    city: "Chattogram",
    rating: 5,
    label: "Verified Visit",
    specialty: "Pediatrics \xB7 Online Video",
    avatarBg: "from-[#124d8c] to-[#0284c7]"
  },
  {
    id: "t3",
    quote: "The symptom guide directed me straight to Neurology instead of guessing which clinic to visit. Slot confirmation was seamless.",
    author: "Farhana S.",
    city: "Sylhet",
    rating: 5,
    label: "Verified Visit",
    specialty: "Neurology \xB7 In-Person",
    avatarBg: "from-[#059669] to-[#047857]"
  },
  {
    id: "t4",
    quote: "My skin consultation over video was thorough and respectful. I received a clear treatment plan and pharmacy checklist right away.",
    author: "Mehedi H.",
    city: "Rajshahi",
    rating: 5,
    label: "Verified Visit",
    specialty: "Dermatology \xB7 Online Video",
    avatarBg: "from-[#0369a1] to-[#0d9488]"
  },
  {
    id: "t5",
    quote: "Reviewing my CBC report with a verified physician online saved hours of waiting in clinic queues. Reminders worked perfectly.",
    author: "Sadia Afrin",
    city: "Khulna",
    rating: 5,
    label: "Verified Visit",
    specialty: "General Medicine \xB7 Online Video",
    avatarBg: "from-[#0f766e] to-[#124d8c]"
  }
];
var INITIAL_ADMIN_APPLICATIONS = [
  {
    id: "app-01",
    name: "Dr. Kamrul Hasan",
    specialty: "Cardiology",
    bmdcReg: "A-61209",
    hospital: "United Heart Care, Gulshan",
    city: "Dhaka",
    submittedAt: "18 Dec 2026",
    fee: 1400,
    status: "Pending"
  },
  {
    id: "app-02",
    name: "Dr. Maliha Chowdhury",
    specialty: "Dermatology",
    bmdcReg: "A-66941",
    hospital: "Chattogram Skin Hub",
    city: "Chattogram",
    submittedAt: "17 Dec 2026",
    fee: 1e3,
    status: "Pending"
  },
  {
    id: "app-03",
    name: "Dr. Sajidul Islam",
    specialty: "Pediatrics",
    bmdcReg: "A-59810",
    hospital: "Sylhet Child Clinic",
    city: "Sylhet",
    submittedAt: "15 Dec 2026",
    fee: 900,
    status: "Approved"
  }
];
var ADMIN_PATIENTS = [
  {
    id: "PT-8821",
    name: "Amina Khatun",
    city: "Dhaka",
    visits: 4,
    lastVisit: "19 Dec 2026",
    status: "Active"
  },
  {
    id: "PT-8790",
    name: "Rafiqul Islam",
    city: "Dhaka",
    visits: 7,
    lastVisit: "18 Dec 2026",
    status: "Active"
  },
  {
    id: "PT-8744",
    name: "Sadia Afrin",
    city: "Chattogram",
    visits: 2,
    lastVisit: "16 Dec 2026",
    status: "Active"
  },
  {
    id: "PT-8698",
    name: "Mehedi Hasan",
    city: "Sylhet",
    visits: 3,
    lastVisit: "12 Dec 2026",
    status: "Active"
  }
];
var INITIAL_APPOINTMENTS = [
  {
    id: "apt-101",
    doctorId: "dr-nusrat-jahan",
    doctorName: "Dr. Nusrat Jahan",
    specialty: "Pediatrics",
    doctorAvatar: "/images/doctor_nusrat_jahan_1797662434142.jpg",
    hospital: "Chattogram Child Care Centre",
    date: "19 Dec 2026",
    time: "4:30 PM",
    mode: "Online Video",
    status: "Upcoming",
    fee: 1e3,
    reason: "Follow-up on seasonal cough and vitamin review",
    tokenNumber: "MN-204"
  },
  {
    id: "apt-102",
    doctorId: "dr-imran-khan",
    doctorName: "Dr. Imran Khan",
    specialty: "Cardiology",
    doctorAvatar: "/images/doctor_tanvir_ahmed_1797662432290.jpg",
    hospital: "National Heart Care Clinic",
    date: "22 Dec 2026",
    time: "6:00 PM",
    mode: "In-Person",
    status: "Upcoming",
    fee: 1500,
    reason: "Annual blood pressure & ECG review",
    tokenNumber: "MN-319"
  },
  {
    id: "apt-099",
    doctorId: "dr-tasneem-ahmed",
    doctorName: "Dr. Tasneem Ahmed",
    specialty: "General Medicine",
    doctorAvatar: "/images/doctor_sharmin_akter_1797662435766.jpg",
    hospital: "Sylhet Health Hub",
    date: "05 Dec 2026",
    time: "3:00 PM",
    mode: "Online Video",
    status: "Completed",
    fee: 800,
    reason: "General fatigue & routine CBC blood panel review",
    tokenNumber: "MN-118"
  }
];
var INITIAL_PRESCRIPTIONS = [
  {
    id: "rx-501",
    doctorName: "Dr. Tasneem Ahmed",
    specialty: "General Medicine",
    date: "05 Dec 2026",
    diagnosis: "Mild Iron Deficiency & Seasonal Fatigue",
    medications: [
      {
        name: "Tab. Ferrous Sulfate 325mg",
        dosage: "1 tablet daily after lunch",
        duration: "30 days",
        note: "Take with citrus or vitamin C for better absorption."
      },
      {
        name: "Cap. Cholecalciferol 2000 IU",
        dosage: "1 capsule daily after breakfast",
        duration: "60 days",
        note: "Maintain consistent morning timing."
      }
    ],
    advice: "Ensure 7\u20138 hours of sleep, hydrate with 2.5L water daily, and repeat CBC + Serum Ferritin in 6 weeks."
  },
  {
    id: "rx-488",
    doctorName: "Dr. Anjali Rahman",
    specialty: "Dermatology",
    date: "18 Nov 2026",
    diagnosis: "Mild Contact Dermatitis",
    medications: [
      {
        name: "Hydrocortisone Cream 1%",
        dosage: "Apply thin layer twice daily",
        duration: "7 days",
        note: "Apply only to affected dry patches."
      },
      {
        name: "Cetirizine 10mg",
        dosage: "1 tablet at night if itching persists",
        duration: "5 days",
        note: "May cause mild drowsiness."
      }
    ],
    advice: "Use fragrance-free gentle cleanser and lukewarm water."
  }
];
var INITIAL_LAB_REPORTS = [
  {
    id: "lab-801",
    title: "Complete Blood Count (CBC)",
    labName: "Popular Diagnostic Centre, Dhaka",
    date: "03 Dec 2026",
    status: "Ready",
    summary: "Hemoglobin 12.1 g/dL (slightly low-normal), WBC and platelets within range.",
    doctorName: "Dr. Tasneem Ahmed"
  },
  {
    id: "lab-802",
    title: "Lipid Profile (Fasting)",
    labName: "Ibn Sina Diagnostics, Dhanmondi",
    date: "27 Nov 2026",
    status: "Ready",
    summary: "Total cholesterol 186 mg/dL, LDL 112 mg/dL, HDL 49 mg/dL \u2014 desirable.",
    doctorName: "Dr. Imran Khan"
  },
  {
    id: "lab-803",
    title: "HbA1c & Thyroid Panel (TSH)",
    labName: "Popular Diagnostic Centre, Dhaka",
    date: "19 Dec 2026",
    status: "Pending",
    summary: "Sample collected; digital report expected within 24 hours.",
    doctorName: "Dr. Tasneem Ahmed"
  }
];

// server/mongo.ts
import crypto from "crypto";
import mongoose from "mongoose";
var StateSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    payload: { type: mongoose.Schema.Types.Mixed, required: true },
    updatedAt: { type: Date, default: Date.now }
  },
  { collection: "caresync_state" }
);
var StateModel = mongoose.models.CareSyncState || mongoose.model("CareSyncState", StateSchema);
var ENTITY_COLLECTIONS = [
  { stateKey: "users", collectionName: "users" },
  { stateKey: "doctors", collectionName: "doctors" },
  { stateKey: "departments", collectionName: "departments" },
  { stateKey: "appointments", collectionName: "appointments" },
  { stateKey: "payments", collectionName: "payments" },
  { stateKey: "prescriptions", collectionName: "prescriptions" },
  { stateKey: "labReports", collectionName: "lab_reports" },
  { stateKey: "applications", collectionName: "applications" },
  { stateKey: "tickets", collectionName: "tickets" },
  { stateKey: "testimonials", collectionName: "testimonials" },
  { stateKey: "vitals", collectionName: "vitals" },
  { stateKey: "whatsappLogs", collectionName: "whatsapp_logs" },
  { stateKey: "reminders", collectionName: "reminders" }
];
var SETTINGS_COLLECTION = "settings";
var connected = false;
var lastError = "";
var lastSyncedUpdatedAtMs = 0;
var ensuredEmptyCollections = false;
var lastCollectionHashes = /* @__PURE__ */ new Map();
var lastCollectionCounts = {};
function isMongoConnected() {
  return connected && mongoose.connection.readyState === 1;
}
function normalizeMongoUri(raw) {
  if (!raw) return { uri: null, present: false };
  let cleaned = raw.trim();
  if (!cleaned) return { uri: null, present: false };
  if (cleaned.startsWith('"') && cleaned.endsWith('"') || cleaned.startsWith("'") && cleaned.endsWith("'")) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  if (/^MONGODB_URI\s*=/i.test(cleaned)) {
    cleaned = cleaned.replace(/^MONGODB_URI\s*=/i, "").trim();
    if (cleaned.startsWith('"') && cleaned.endsWith('"') || cleaned.startsWith("'") && cleaned.endsWith("'")) {
      cleaned = cleaned.slice(1, -1).trim();
    }
  }
  if (!cleaned) return { uri: null, present: false };
  if (!/^mongodb(\+srv)?:\/\//i.test(cleaned)) {
    return {
      uri: null,
      present: true,
      invalidReason: 'MONGODB_URI must start with "mongodb://" or "mongodb+srv://". Update it in Settings > Secrets.'
    };
  }
  const schemeMatch = cleaned.match(/^(mongodb(?:\+srv)?:\/\/)(.*)$/i);
  if (schemeMatch) {
    const scheme = schemeMatch[1];
    const rest = schemeMatch[2];
    const pathStart = rest.search(/[/?#]/);
    const authority = pathStart === -1 ? rest : rest.slice(0, pathStart);
    const suffix = pathStart === -1 ? "" : rest.slice(pathStart);
    const lastAt = authority.lastIndexOf("@");
    if (lastAt !== -1) {
      const userinfo = authority.slice(0, lastAt);
      const host = authority.slice(lastAt + 1);
      const colonIdx = userinfo.indexOf(":");
      if (colonIdx !== -1) {
        const user = userinfo.slice(0, colonIdx);
        const pass = userinfo.slice(colonIdx + 1);
        if (pass.includes("@")) {
          let decodedPass = pass;
          try {
            decodedPass = decodeURIComponent(pass);
          } catch {
            decodedPass = pass;
          }
          cleaned = `${scheme}${user}:${encodeURIComponent(decodedPass)}@${host}${suffix}`;
        }
      }
    }
  }
  return { uri: cleaned, present: true };
}
function hashPayload(value) {
  return crypto.createHash("sha1").update(JSON.stringify(value)).digest("hex");
}
function sanitizeDocForMongo(raw) {
  if (!raw || typeof raw !== "object") return null;
  const copy = { ...raw };
  delete copy._id;
  if (typeof copy.id !== "string" || !copy.id.trim()) return null;
  return copy;
}
async function ensureCollectionsExist() {
  if (ensuredEmptyCollections || !isMongoConnected()) return;
  const mongoDb = mongoose.connection.db;
  if (!mongoDb) return;
  try {
    const existing = await mongoDb.listCollections({}, { nameOnly: true }).toArray();
    const names = new Set(existing.map((c) => c.name));
    const required = [
      ...ENTITY_COLLECTIONS.map((c) => c.collectionName),
      SETTINGS_COLLECTION
    ];
    for (const name of required) {
      if (!names.has(name)) {
        await mongoDb.createCollection(name).catch(() => {
        });
      }
    }
    ensuredEmptyCollections = true;
  } catch (err) {
    console.warn(
      "MongoDB createCollection check skipped:",
      err instanceof Error ? err.message : err
    );
  }
}
async function syncCollectionsToMongo(snapshot, opts) {
  if (!isMongoConnected() || !snapshot || typeof snapshot !== "object") return false;
  const mongoDb = mongoose.connection.db;
  if (!mongoDb) return false;
  const state = snapshot;
  const force = Boolean(opts?.force);
  try {
    await ensureCollectionsExist();
    const tasks = [];
    const nextCounts = { ...lastCollectionCounts };
    for (const { stateKey, collectionName } of ENTITY_COLLECTIONS) {
      const rawList = Array.isArray(state[stateKey]) ? state[stateKey] : [];
      const docs = rawList.map(sanitizeDocForMongo).filter((d) => d !== null);
      nextCounts[collectionName] = docs.length;
      const digest = hashPayload(docs);
      if (!force && lastCollectionHashes.get(collectionName) === digest) {
        continue;
      }
      tasks.push(
        (async () => {
          const col = mongoDb.collection(collectionName);
          const ids = docs.map((d) => String(d.id));
          if (docs.length > 0) {
            await col.bulkWrite(
              docs.map((doc) => ({
                replaceOne: {
                  filter: { id: String(doc.id) },
                  replacement: doc,
                  upsert: true
                }
              })),
              { ordered: false }
            );
            await col.deleteMany({ id: { $nin: ids } });
          } else {
            await col.deleteMany({});
          }
          lastCollectionHashes.set(collectionName, digest);
        })()
      );
    }
    const settingsDoc = {
      id: "admin_config",
      adminSetupComplete: Boolean(state.adminSetupComplete),
      ...typeof state.adminPasswordHash === "string" && state.adminPasswordHash ? { adminPasswordHash: state.adminPasswordHash } : {},
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    nextCounts[SETTINGS_COLLECTION] = 1;
    const settingsHash = hashPayload({
      adminSetupComplete: settingsDoc.adminSetupComplete,
      adminPasswordHash: settingsDoc.adminPasswordHash ?? ""
    });
    if (force || lastCollectionHashes.get(SETTINGS_COLLECTION) !== settingsHash) {
      tasks.push(
        (async () => {
          await mongoDb.collection(SETTINGS_COLLECTION).replaceOne(
            { id: "admin_config" },
            settingsDoc,
            { upsert: true }
          );
          lastCollectionHashes.set(SETTINGS_COLLECTION, settingsHash);
        })()
      );
    }
    await Promise.all(tasks);
    lastCollectionCounts = nextCounts;
    return true;
  } catch (err) {
    lastError = err instanceof Error ? err.message : "MongoDB collection sync failed.";
    console.error("MongoDB collection sync error:", lastError);
    return false;
  }
}
async function readSnapshotFromCollections() {
  if (!isMongoConnected()) return null;
  const mongoDb = mongoose.connection.db;
  if (!mongoDb) return null;
  try {
    const reconstructed = { adminSetupComplete: false };
    let totalDocs = 0;
    await Promise.all(
      ENTITY_COLLECTIONS.map(async ({ stateKey, collectionName }) => {
        const docs = await mongoDb.collection(collectionName).find({}, { projection: { _id: 0 } }).toArray();
        reconstructed[stateKey] = docs;
        totalDocs += docs.length;
        lastCollectionCounts[collectionName] = docs.length;
        lastCollectionHashes.set(collectionName, hashPayload(docs));
      })
    );
    const settingsDoc = await mongoDb.collection(SETTINGS_COLLECTION).findOne({ id: "admin_config" }, { projection: { _id: 0 } });
    if (settingsDoc) {
      reconstructed.adminSetupComplete = Boolean(settingsDoc.adminSetupComplete);
      if (typeof settingsDoc.adminPasswordHash === "string" && settingsDoc.adminPasswordHash) {
        reconstructed.adminPasswordHash = settingsDoc.adminPasswordHash;
      }
      lastCollectionCounts[SETTINGS_COLLECTION] = 1;
    }
    return totalDocs > 0 ? reconstructed : null;
  } catch (err) {
    console.warn(
      "MongoDB collection restore skipped:",
      err instanceof Error ? err.message : err
    );
    return null;
  }
}
function getDatabaseStatus() {
  const { uri } = normalizeMongoUri(process.env.MONGODB_URI);
  return {
    mode: isMongoConnected() ? "mongodb" : "local-json",
    connected: isMongoConnected(),
    configured: Boolean(uri),
    ...Object.keys(lastCollectionCounts).length > 0 ? { collections: { ...lastCollectionCounts } } : {},
    ...lastError ? { error: lastError } : {}
  };
}
async function connectMongoIfConfigured() {
  const { uri, present, invalidReason } = normalizeMongoUri(process.env.MONGODB_URI);
  if (!uri) {
    connected = false;
    lastError = invalidReason ?? "";
    if (present && invalidReason) {
      console.warn(`Skipping MongoDB connection (${invalidReason}) Using local JSON store.`);
    }
    return null;
  }
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 6e3 });
    connected = true;
    lastError = "";
    console.log("Connected to MongoDB Atlas successfully.");
    const doc = await StateModel.findOne({ key: "primary" }).lean();
    if (doc?.updatedAt) {
      lastSyncedUpdatedAtMs = new Date(doc.updatedAt).getTime();
    }
    if (doc?.payload) {
      await syncCollectionsToMongo(doc.payload, { force: true });
      return doc.payload;
    }
    const fromCollections = await readSnapshotFromCollections();
    if (fromCollections) {
      await persistSnapshotToMongoAsync(fromCollections);
      return fromCollections;
    }
    return null;
  } catch (err) {
    connected = false;
    lastError = err instanceof Error ? err.message : "MongoDB connection failed.";
    console.warn("MongoDB connection unavailable; using local JSON store:", lastError);
    return null;
  }
}
async function syncMongoSnapshotIfStale() {
  if (!isMongoConnected()) return null;
  try {
    const meta = await StateModel.findOne({ key: "primary" }, { updatedAt: 1 }).lean();
    if (!meta?.updatedAt) return null;
    const remoteMs = new Date(meta.updatedAt).getTime();
    if (remoteMs <= lastSyncedUpdatedAtMs) return null;
    const doc = await StateModel.findOne({ key: "primary" }).lean();
    if (doc?.updatedAt) {
      lastSyncedUpdatedAtMs = new Date(doc.updatedAt).getTime();
    }
    if (doc?.payload && typeof doc.payload === "object") {
      const state = doc.payload;
      for (const { stateKey, collectionName } of ENTITY_COLLECTIONS) {
        if (Array.isArray(state[stateKey])) {
          const docs = state[stateKey].map(sanitizeDocForMongo).filter((d) => d !== null);
          lastCollectionCounts[collectionName] = docs.length;
          lastCollectionHashes.set(collectionName, hashPayload(docs));
        }
      }
      lastCollectionCounts[SETTINGS_COLLECTION] = 1;
      lastCollectionHashes.set(
        SETTINGS_COLLECTION,
        hashPayload({
          adminSetupComplete: Boolean(state.adminSetupComplete),
          adminPasswordHash: typeof state.adminPasswordHash === "string" ? state.adminPasswordHash : ""
        })
      );
    }
    return doc?.payload ?? null;
  } catch (err) {
    console.warn("MongoDB staleness check skipped:", err instanceof Error ? err.message : err);
    return null;
  }
}
async function persistSnapshotToMongoAsync(snapshot, opts) {
  if (!isMongoConnected()) return false;
  try {
    const now = /* @__PURE__ */ new Date();
    const [updated, collectionsOk] = await Promise.all([
      StateModel.findOneAndUpdate(
        { key: "primary" },
        { payload: snapshot, updatedAt: now },
        { upsert: true, new: true }
      ).lean(),
      syncCollectionsToMongo(snapshot, { force: opts?.forceCollections })
    ]);
    lastSyncedUpdatedAtMs = updated?.updatedAt ? new Date(updated.updatedAt).getTime() : now.getTime();
    return collectionsOk;
  } catch (err) {
    lastError = err instanceof Error ? err.message : "MongoDB snapshot sync failed.";
    console.error("MongoDB snapshot sync error:", lastError);
    return false;
  }
}

// server/store.ts
var DATA_DIR = process.env.VERCEL === "1" ? path.join("/tmp", "medinova-data") : path.resolve(process.cwd(), "data");
var DB_FILE = path.join(DATA_DIR, "medinova-store.json");
function buildInitialState() {
  const initialUsers = [
    ...ADMIN_PATIENTS.map((p, i) => ({
      id: p.id.toLowerCase(),
      name: p.name,
      email: `${p.name.toLowerCase().replace(/[^a-z]+/g, ".")}${i}@medinova.example`,
      role: "patient",
      city: p.city,
      phone: "+880 1711-000000",
      bloodGroup: i % 2 === 0 ? "O+" : "A+",
      allergies: "None reported",
      savedDoctorIds: ["dr-nusrat-jahan", "dr-imran-khan"],
      provider: "email",
      createdAt: new Date(Date.now() - (i + 1) * 864e5 * 10).toISOString()
    }))
  ];
  const seededPayments = INITIAL_APPOINTMENTS.map((apt, idx) => ({
    id: `pay-${idx + 1}`,
    txnId: `STR-MN-${20261200 + idx}`,
    bookingRef: apt.tokenNumber,
    appointmentId: apt.id,
    patientId: "pt-demo-guest",
    patientName: "Registered Patient",
    doctorId: apt.doctorId,
    doctorName: apt.doctorName,
    amount: apt.fee,
    currency: "BDT",
    method: "Stripe",
    status: apt.status === "Cancelled" ? "Cancelled" : "Paid",
    createdAt: new Date(Date.now() - (idx + 1) * 864e5).toISOString()
  }));
  return {
    adminSetupComplete: false,
    users: initialUsers,
    departments: DEPARTMENTS.map((d) => ({ ...d })),
    doctors: DOCTORS.map((d) => ({
      ...d,
      verified: true,
      suspended: false,
      slots: d.slots.map((s) => ({ ...s }))
    })),
    appointments: INITIAL_APPOINTMENTS.map((a, idx) => ({
      ...a,
      patientName: "Registered Patient",
      paymentStatus: a.status === "Cancelled" ? "Unpaid" : "Paid",
      txnId: seededPayments[idx]?.txnId,
      bookingRef: a.tokenNumber
    })),
    prescriptions: INITIAL_PRESCRIPTIONS.map((rx) => ({ ...rx })),
    labReports: INITIAL_LAB_REPORTS.map((lab) => ({ ...lab })),
    applications: INITIAL_ADMIN_APPLICATIONS.map((app) => ({ ...app })),
    payments: seededPayments,
    tickets: [],
    testimonials: TESTIMONIALS.map((t) => ({ ...t })),
    vitals: [],
    whatsappLogs: [],
    reminders: []
  };
}
var memoryState = null;
function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}
function getDb() {
  if (memoryState) return memoryState;
  ensureDir();
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, "utf8");
      const loaded = JSON.parse(raw);
      let changed = false;
      for (const dept of DEPARTMENTS) {
        if (!loaded.departments.some((d) => d.id === dept.id)) {
          loaded.departments.push({ ...dept });
          changed = true;
        }
      }
      for (const doc of DOCTORS) {
        if (!loaded.doctors.some((d) => d.id === doc.id)) {
          loaded.doctors.push({
            ...doc,
            verified: true,
            suspended: false,
            slots: doc.slots.map((s) => ({ ...s }))
          });
          changed = true;
        }
      }
      const allowedMethods = /* @__PURE__ */ new Set(["Stripe", "bKash", "Nagad", "Rocket", "Bank Card"]);
      if (Array.isArray(loaded.payments)) {
        for (const p of loaded.payments) {
          if (!allowedMethods.has(p.method)) {
            p.method = "Stripe";
            if (typeof p.txnId === "string" && p.txnId.startsWith("SSL-")) {
              p.txnId = p.txnId.replace(/^SSL-/, "STR-");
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
      for (const d of loaded.doctors) {
        if (typeof d.avatar === "string" && d.avatar.startsWith("/src/assets/images/")) {
          d.avatar = d.avatar.replace("/src/assets/images/", "/images/");
          changed = true;
        }
      }
      if (Array.isArray(loaded.appointments)) {
        for (const a of loaded.appointments) {
          if (typeof a.doctorAvatar === "string" && a.doctorAvatar.startsWith("/src/assets/images/")) {
            a.doctorAvatar = a.doctorAvatar.replace("/src/assets/images/", "/images/");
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
function hydrateDbFromMongo(remote) {
  if (!remote || typeof remote !== "object") return;
  const loaded = remote;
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
        slots: doc.slots.map((s) => ({ ...s }))
      });
    }
  }
  const allowedMethods = /* @__PURE__ */ new Set(["Stripe", "bKash", "Nagad", "Rocket", "Bank Card"]);
  if (Array.isArray(loaded.payments)) {
    for (const p of loaded.payments) {
      if (!allowedMethods.has(p.method)) {
        p.method = "Stripe";
        if (typeof p.txnId === "string" && p.txnId.startsWith("SSL-")) {
          p.txnId = p.txnId.replace(/^SSL-/, "STR-");
        }
      }
    }
  }
  if (!Array.isArray(loaded.vitals)) loaded.vitals = [];
  if (!Array.isArray(loaded.whatsappLogs)) loaded.whatsappLogs = [];
  if (!Array.isArray(loaded.reminders)) loaded.reminders = [];
  for (const d of loaded.doctors) {
    if (typeof d.avatar === "string" && d.avatar.startsWith("/src/assets/images/")) {
      d.avatar = d.avatar.replace("/src/assets/images/", "/images/");
    }
  }
  if (Array.isArray(loaded.appointments)) {
    for (const a of loaded.appointments) {
      if (typeof a.doctorAvatar === "string" && a.doctorAvatar.startsWith("/src/assets/images/")) {
        a.doctorAvatar = a.doctorAvatar.replace("/src/assets/images/", "/images/");
      }
    }
  }
  memoryState = loaded;
}
var dbDirtyForMongo = false;
function saveDb() {
  if (!memoryState) return;
  ensureDir();
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(memoryState, null, 2), "utf8");
  fs.renameSync(tmpFile, DB_FILE);
  if (isMongoConnected()) {
    dbDirtyForMongo = true;
  }
}
async function flushDbToMongo(force = false) {
  if (!dbDirtyForMongo && !force || !memoryState || !isMongoConnected()) return;
  dbDirtyForMongo = false;
  const ok = await persistSnapshotToMongoAsync(memoryState, { forceCollections: force });
  if (!ok) {
    dbDirtyForMongo = true;
  }
}
function createId(prefix) {
  return `${prefix}-${crypto2.randomBytes(5).toString("hex")}`;
}
function toPublicUser(user) {
  const { passwordHash: _removed, ...rest } = user;
  return rest;
}
function sweepExpiredAppointments() {
  const db = getDb();
  const now = Date.now();
  let cancelledCount = 0;
  for (const apt of db.appointments) {
    if (apt.status === "Upcoming" && apt.paymentStatus !== "Paid" && apt.bookedViaAi && apt.paymentDeadlineAt) {
      const deadlineMs = Date.parse(apt.paymentDeadlineAt);
      if (Number.isFinite(deadlineMs) && now > deadlineMs) {
        apt.status = "Cancelled";
        apt.autoCancelledReason = "Automatically cancelled after 2 hours without payment (AI booking hold).";
        cancelledCount += 1;
        const doc = db.doctors.find((d) => d.id === apt.doctorId);
        if (doc && Array.isArray(doc.slots)) {
          const matchedSlot = doc.slots.find(
            (s) => s.time.toLowerCase() === apt.time.toLowerCase() && (s.date.toLowerCase() === apt.date.toLowerCase() || s.mode === apt.mode)
          );
          if (matchedSlot) {
            matchedSlot.available = true;
          }
        }
        for (const p of db.payments) {
          if (p.appointmentId === apt.id && p.status === "Pending") {
            p.status = "Cancelled";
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
function parseTimeToMinutes(timeStr) {
  const cleaned = timeStr.trim().toUpperCase();
  const match12 = cleaned.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/);
  if (match12) {
    let hour = Number(match12[1]);
    const min = Number(match12[2]);
    if (hour === 12) hour = 0;
    if (match12[3] === "PM") hour += 12;
    return hour * 60 + min;
  }
  const match24 = cleaned.match(/^(\d{1,2}):(\d{2})$/);
  if (match24) {
    return Number(match24[1]) * 60 + Number(match24[2]);
  }
  return null;
}
function hasSlotCollision(existingSlots, date, startTime, ignoreSlotId) {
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
function aggregateOperatorAnalytics(doctorId) {
  const db = getDb();
  const matchedApts = db.appointments.filter(
    (a) => a.status !== "Cancelled" && (!doctorId || a.doctorId === doctorId)
  );
  const matchedDocs = db.doctors.filter((d) => !doctorId || d.id === doctorId);
  const groupMap = /* @__PURE__ */ new Map();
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
      monthlyVolume: {}
    });
  }
  for (const apt of matchedApts) {
    const entry = groupMap.get(apt.doctorId);
    if (!entry) continue;
    entry.totalAppointments += 1;
    entry.totalRevenue += apt.fee;
    if (apt.status === "Completed") entry.completedCount += 1;
    if (apt.mode === "Online Video") entry.onlineCount += 1;
    else entry.inPersonCount += 1;
    const monthKey = apt.date.split(" ").slice(1).join(" ") || "Dec 2026";
    entry.monthlyVolume[monthKey] = (entry.monthlyVolume[monthKey] || 0) + 1;
  }
  const perDoctor = Array.from(groupMap.values()).map((g) => ({
    doctorId: g.doctorId,
    doctorName: g.doctorName,
    specialty: g.specialty,
    totalRevenue: g.totalRevenue,
    totalAppointments: g.totalAppointments,
    completionRate: g.totalAppointments > 0 ? Math.round(g.completedCount / g.totalAppointments * 100) : 0,
    onlineCount: g.onlineCount,
    inPersonCount: g.inPersonCount,
    avgRating: g.avgRating,
    monthlyVolume: g.monthlyVolume
  }));
  const totals = perDoctor.reduce(
    (acc, item) => ({
      totalRevenue: acc.totalRevenue + item.totalRevenue,
      totalAppointments: acc.totalAppointments + item.totalAppointments,
      onlineCount: acc.onlineCount + item.onlineCount,
      inPersonCount: acc.inPersonCount + item.inPersonCount
    }),
    { totalRevenue: 0, totalAppointments: 0, onlineCount: 0, inPersonCount: 0 }
  );
  const avgRating = perDoctor.length > 0 ? Number(
    (perDoctor.reduce((sum, item) => sum + item.avgRating, 0) / perDoctor.length).toFixed(2)
  ) : 0;
  return {
    pipeline: ["$match (active appointments)", "$group (by doctorId)", "$project (KPIs & monthly volume)"],
    totals: { ...totals, avgRating },
    perDoctor
  };
}
function aggregateAdminAnalytics() {
  const db = getDb();
  const paidPayments = db.payments.filter((p) => p.status === "Paid");
  const totalRevenue = paidPayments.reduce((sum, p) => sum + p.amount, 0);
  const specialtyMap = /* @__PURE__ */ new Map();
  for (const apt of db.appointments) {
    if (apt.status === "Cancelled") continue;
    const prev = specialtyMap.get(apt.specialty) || {
      specialty: apt.specialty,
      bookings: 0,
      revenue: 0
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
    activeAppointments: db.appointments.filter((a) => a.status !== "Cancelled").length,
    pendingApplications: db.applications.filter((a) => a.status === "Pending").length,
    openTickets: db.tickets.filter((t) => t.status === "Open").length,
    topSpecialties: Array.from(specialtyMap.values()).sort((a, b) => b.revenue - a.revenue)
  };
}

// server/gemini.ts
var cachedClient = null;
function getAiClient() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY_MISSING");
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    });
  }
  return cachedClient;
}
var BANGLISH_HINT_REGEX = /\b(ami|amar|amake|amader|tumi|tomar|apni|apnar|koro|korun|korte|korbo|korchi|kortesi|chai|chacchi|lagbe|dorkar|daktar|dekhabo|dekhate|dekhben|ache|ase|nai|nei|hobe|hoy|hoise|hoyeche|kore|dao|din|den|kemon|kothay|kobe|kokhon|keno|ki|kisu|kichu|bhalo|valo|kharap|khub|onek|ektu|ekta|ekti|akta|shomossa|somossa|betha|byatha|jor|jwar|kashi|sordi|thanda|matha|gola|pet|buk|buke|hatu|komor|chulkani|chokh|daat|dat|aaj|aj|ajke|kal|kalke|agamikal|porshu|sokal|dupur|bikal|bikel|shondha|sondha|rat|rate|raat|ekhon|jekono|taratari|taka|koto|parbo|parchi|parina|bolo|bolen|bolun|khabar|khao|khete|osudh|oshudh|presar|suger|diabetis|gastrik|serial|boking|bok|batil)\b/i;
var ENGLISH_HINT_REGEX = /\b(the|is|are|was|were|have|has|had|can|could|would|should|will|want|need|please|hello|hi|hey|good|morning|evening|night|today|tomorrow|book|booking|appointment|doctor|specialist|fever|cough|cold|pain|chest|headache|migraine|stomach|skin|rash|itch|allergy|child|baby|kidney|liver|heart|pressure|blood|sugar|diabetes|thyroid|tooth|dental|eye|vision|ear|throat|bone|joint|knee|back|sleep|anxiety|stress|depression|mental|pregnant|pregnancy|period|medicine|prescription|symptom|symptoms|check|help|what|which|when|where|how|why|feeling|feel|suffering|days|week|hours)\b/i;
function detectMessageLanguage(text, fallback) {
  if (/[\u0980-\u09FF]/.test(text)) return "bn";
  if (BANGLISH_HINT_REGEX.test(text)) return "bn";
  if (ENGLISH_HINT_REGEX.test(text)) return "en";
  return fallback === "bn" || fallback === "en" ? fallback : "en";
}
function buildLanguageRule(text, preferredLang) {
  const lang = detectMessageLanguage(text, preferredLang);
  if (lang === "bn") {
    return 'Respond strictly in clear, warm, natural Bangla (\u09AC\u09BE\u0982\u09B2\u09BE) script for EVERY text field (summary, departmentName, possibleCauses, selfCareTips, redFlags, recommendedQuestions, safetyDisclaimer), even if the patient typed in Romanized Banglish, and set language="bn".';
  }
  return 'Respond strictly in clear, warm, accurate English for EVERY text field, and set language="en".';
}
async function runHealthTriage(userMessage, history = [], preferredLang, preferredCity) {
  const db = getDb();
  const deptList = db.departments.map((d) => `${d.id} (${d.name})`).join(", ");
  const activeDoctors = db.doctors.filter((d) => d.verified && !d.suspended);
  const cityPool = preferredCity ? activeDoctors.filter((d) => d.city.toLowerCase() === preferredCity.toLowerCase()) : [];
  const docContextPool = (cityPool.length >= 6 ? [...cityPool, ...activeDoctors.filter((d) => !cityPool.includes(d))] : activeDoctors).slice(0, 60);
  const doctorList = docContextPool.map((d) => `${d.id}: ${d.name} | ${d.departmentId} (${d.specialty}) | ${d.city} | ${d.hospital} | \u09F3${d.fee}`).join("\n");
  const languageRule = buildLanguageRule(userMessage, preferredLang);
  const cityRule = preferredCity ? `Patient's preferred city: ${preferredCity}. Strongly prioritize matching verified doctors from ${preferredCity} in the exact right department.` : "If no city is specified, pick the best matching verified doctors for the exact department.";
  const recentContext = history.length > 0 ? `Recent conversation context:
${history.slice(-6).map((m) => `${m.role === "user" ? "Patient" : "Assistant"}: ${m.text}`).join("\n")}

Latest patient message:
${userMessage}` : userMessage;
  const ai = getAiClient();
  const interaction = await ai.interactions.create({
    model: "gemini-helium",
    input: recentContext,
    system_instruction: `You are MediNova's senior clinical AI Health Assistant supporting patients in Bangladesh.
Respond ONLY with valid JSON matching the required schema.

LANGUAGE RULE (CRITICAL):
${languageRule}

CITY MATCHING RULE:
${cityRule}

Available departments (always return the single MOST medically accurate departmentId from this exact list):
${deptList}

Available verified doctors (always return 2\u20133 exact doctor IDs matching the chosen departmentId):
${doctorList}

Clinical accuracy & communication guidelines:
- Answer the patient's exact health question directly and accurately \u2014 whether it is about symptoms, chronic conditions, test values, prevention, lifestyle, child care, women's health, skin, eyes, teeth, digestion, bones/joints, mental health, or general wellness.
- In "summary": give a clear, practical, empathetic answer in 3\u20134 focused sentences. Explain likely possibilities, safe next steps, and naturally name the right specialist department. Never diagnose definitively.
- In "possibleCauses": list 2\u20134 medically plausible causes in plain language.
- In "selfCareTips": list 2\u20134 safe, evidence-based home care steps (never prescribe prescription-only drug doses).
- In "redFlags": list 2\u20133 concrete warning signs requiring prompt in-person or emergency care.
- In "recommendedQuestions": list 2\u20133 useful questions to ask the doctor.
- Match "urgency" accurately: "Routine", "Prompt (24\u201348h)", or "Urgent Evaluation" for serious warning symptoms (chest pain radiating to arm/jaw, severe shortness of breath, sudden weakness/numbness on one side, stroke signs, infant high fever, heavy bleeding, severe allergic reaction).
- Keep "safetyDisclaimer" brief and calm in the same language.`,
    store: false,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          language: { type: "string", enum: ["bn", "en"] },
          departmentId: { type: "string" },
          departmentName: { type: "string" },
          urgency: {
            type: "string",
            enum: ["Routine", "Prompt (24\u201348h)", "Urgent Evaluation"]
          },
          summary: { type: "string" },
          possibleCauses: { type: "array", items: { type: "string" } },
          selfCareTips: { type: "array", items: { type: "string" } },
          redFlags: { type: "array", items: { type: "string" } },
          recommendedQuestions: { type: "array", items: { type: "string" } },
          safetyDisclaimer: { type: "string" },
          recommendedDoctorIds: { type: "array", items: { type: "string" } }
        },
        required: [
          "language",
          "departmentId",
          "departmentName",
          "urgency",
          "summary",
          "possibleCauses",
          "selfCareTips",
          "redFlags",
          "recommendedQuestions",
          "safetyDisclaimer",
          "recommendedDoctorIds"
        ]
      }
    }
  });
  const rawText = interaction.output_text?.trim() ?? interaction.text?.trim();
  if (!rawText) {
    throw new Error("EMPTY_AI_RESPONSE");
  }
  return JSON.parse(rawText);
}

// server/security.ts
import crypto3 from "crypto";
var SESSION_COOKIE = "medinova_session";
var EPHEMERAL_SECRET = crypto3.randomBytes(32).toString("hex");
function getJwtSecret() {
  return process.env.JWT_SECRET?.trim() || EPHEMERAL_SECRET;
}
function base64UrlEncode(input) {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf.toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function base64UrlDecode(input) {
  let normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  while (normalized.length % 4 !== 0) {
    normalized += "=";
  }
  return Buffer.from(normalized, "base64").toString("utf8");
}
function signJwt(payload, expiresInSeconds = 60 * 60 * 24 * 7) {
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const now = Math.floor(Date.now() / 1e3);
  const fullPayload = {
    ...payload,
    iat: now,
    exp: now + expiresInSeconds
  };
  const body = base64UrlEncode(JSON.stringify(fullPayload));
  const data = `${header}.${body}`;
  const sig = base64UrlEncode(
    crypto3.createHmac("sha256", getJwtSecret()).update(data).digest()
  );
  return `${data}.${sig}`;
}
function verifyJwt(token) {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [header, body, sig] = parts;
    const data = `${header}.${body}`;
    const expected = base64UrlEncode(
      crypto3.createHmac("sha256", getJwtSecret()).update(data).digest()
    );
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto3.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const parsed = JSON.parse(base64UrlDecode(body));
    if (!parsed?.sub || !parsed?.role || !parsed?.exp) return null;
    if (parsed.exp < Math.floor(Date.now() / 1e3)) return null;
    return parsed;
  } catch {
    return null;
  }
}
function hashPassword(password) {
  const salt = crypto3.randomBytes(16).toString("hex");
  const derived = crypto3.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}
function verifyPassword(password, storedHash) {
  const [salt, key] = storedHash.split(":");
  if (!salt || !key) return false;
  const derived = crypto3.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, "hex");
  if (derived.length !== keyBuf.length) return false;
  return crypto3.timingSafeEqual(derived, keyBuf);
}
function validatePasswordStrength(password) {
  if (typeof password !== "string" || password.length < 8) {
    return "Password must be at least 8 characters long.";
  }
  if (!/[A-Z]/.test(password)) {
    return "Password must contain at least 1 uppercase letter.";
  }
  if (!/[a-z]/.test(password)) {
    return "Password must contain at least 1 lowercase letter.";
  }
  if (!/\d/.test(password)) {
    return "Password must contain at least 1 number.";
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return "Password must contain at least 1 special character.";
  }
  return null;
}
function isValidSafeUrl(raw) {
  if (!raw || typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (trimmed.startsWith("/")) return !trimmed.startsWith("//");
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}
function parseCookies(cookieHeader) {
  if (!cookieHeader) return {};
  const result = {};
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = decodeURIComponent(part.slice(idx + 1).trim());
    result[k] = v;
  }
  return result;
}
function setSessionCookie(res, token) {
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=${60 * 60 * 24 * 7}`
  );
}
function clearSessionCookie(res) {
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=0`
  );
}
function extractToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return { token, fromCookie: false };
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE]) {
    return { token: cookies[SESSION_COOKIE], fromCookie: true };
  }
  return { token: null, fromCookie: false };
}
function verifySameOriginOrHeader(req) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method.toUpperCase())) return true;
  if (req.headers["x-requested-with"]) return true;
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const fwdHost = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim().toLowerCase();
    if (!fwdHost) return false;
    return originHost === fwdHost;
  } catch {
    return false;
  }
}
function requireAuth(req, res, next) {
  const { token, fromCookie } = extractToken(req);
  if (!token) {
    res.status(401).json({ error: "Authentication required. Please sign in." });
    return;
  }
  if (fromCookie && !verifySameOriginOrHeader(req)) {
    res.status(403).json({ error: "Cross-origin request denied." });
    return;
  }
  const payload = verifyJwt(token);
  if (!payload) {
    res.status(401).json({ error: "Session expired or invalid. Please sign in again." });
    return;
  }
  req.user = payload;
  next();
}
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    requireAuth(req, res, () => {
      if (!req.user || !allowedRoles.includes(req.user.role)) {
        res.status(403).json({
          error: `Access denied. Requires ${allowedRoles.join(" or ")} privileges.`
        });
        return;
      }
      next();
    });
  };
}
function getOptionalUser(req) {
  const { token } = extractToken(req);
  return token ? verifyJwt(token) : null;
}
function sanitizeString(val, maxLen = 500) {
  if (typeof val !== "string") return "";
  return val.trim().slice(0, maxLen);
}

// server.ts
var PORT = Number(process.env.PORT || 3e3);
var isProd = process.env.NODE_ENV === "production";
var isVercel = process.env.VERCEL === "1";
function getAllowedOrigins() {
  const raw = [
    process.env.CLIENT_URL,
    process.env.APP_URL,
    ...(process.env.CORS_ORIGINS || "").split(","),
    "http://localhost:3000",
    "http://localhost:5173"
  ];
  return Array.from(
    new Set(
      raw.map((v) => String(v || "").trim().replace(/\/+$/, "")).filter(Boolean)
    )
  );
}
function isOriginAllowed(origin, allowed) {
  if (!origin) return true;
  const cleaned = origin.trim().replace(/\/+$/, "");
  if (allowed.includes(cleaned)) return true;
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol === "https:" && (parsed.hostname.endsWith(".vercel.app") || parsed.hostname.endsWith(".run.app"))) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}
async function createApiApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "1mb" }));
  const allowedOrigins = getAllowedOrigins();
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && isOriginAllowed(origin, allowedOrigins)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
      res.setHeader(
        "Access-Control-Allow-Headers",
        "Content-Type, Authorization, X-Requested-With"
      );
    }
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });
  const remoteSnapshot = await connectMongoIfConfigured();
  if (remoteSnapshot) {
    hydrateDbFromMongo(remoteSnapshot);
  } else {
    getDb();
    await flushDbToMongo(true);
  }
  app.use("/api", async (req, res, next) => {
    if (req.path === "/health" || req.path === "/events") {
      next();
      return;
    }
    const freshSnapshot = await syncMongoSnapshotIfStale();
    if (freshSnapshot) {
      hydrateDbFromMongo(freshSnapshot);
    }
    const method = req.method.toUpperCase();
    if (method === "POST" || method === "PATCH" || method === "PUT" || method === "DELETE") {
      const originalJson = res.json.bind(res);
      res.json = ((body) => {
        flushDbToMongo().catch((err) => {
          console.error("Failed to flush DB to MongoDB:", err instanceof Error ? err.message : err);
        }).finally(() => {
          originalJson(body);
        });
        return res;
      });
    }
    next();
  });
  if (isVercel) {
    app.get("/", (_req, res) => {
      res.json({
        ok: true,
        service: "medinova-api",
        health: "/api/health",
        database: getDatabaseStatus()
      });
    });
  }
  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      service: "medinova-api",
      timestamp: (/* @__PURE__ */ new Date()).toISOString(),
      database: getDatabaseStatus(),
      integrations: {
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
        googleOAuthConfigured: Boolean(process.env.GOOGLE_CLIENT_ID?.trim()),
        imgbbConfigured: Boolean(process.env.IMGBB_API_KEY?.trim()),
        stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY?.trim())
      }
    });
  });
  app.get("/api/events", (req, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();
    res.write(`event: connected
data: ${JSON.stringify({ ok: true })}

`);
    const unsubscribe = subscribeEvents(res);
    req.on("close", () => {
      unsubscribe();
    });
  });
  app.get("/api/departments", (_req, res) => {
    const db = getDb();
    const enriched = db.departments.map((dept) => ({
      ...dept,
      doctorCount: db.doctors.filter(
        (d) => d.departmentId === dept.id && !d.suspended
      ).length
    }));
    res.json({ items: enriched });
  });
  app.get("/api/testimonials", (_req, res) => {
    res.json({ items: getDb().testimonials });
  });
  app.get("/api/doctors", (req, res) => {
    const db = getDb();
    const q = sanitizeString(req.query.q, 120).toLowerCase();
    const department = sanitizeString(req.query.department ?? req.query.departmentId, 80).toLowerCase();
    const city = sanitizeString(req.query.city, 80).toLowerCase();
    const mode = sanitizeString(req.query.mode, 40);
    const minFee = Number(req.query.minFee) || 0;
    const maxFee = Number(req.query.maxFee) || Number.MAX_SAFE_INTEGER;
    const sort = sanitizeString(req.query.sort, 40) || "rating";
    const includeSuspended = req.query.includeSuspended === "true" && getOptionalUser(req)?.role === "admin";
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 12));
    let items = db.doctors.filter((doc) => {
      if (!includeSuspended && doc.suspended) return false;
      if (department && doc.departmentId.toLowerCase() !== department && doc.specialty.toLowerCase() !== department) {
        return false;
      }
      if (city && doc.city.toLowerCase() !== city) return false;
      if (mode && mode !== "all" && !doc.modes.includes(mode)) return false;
      if (doc.fee < minFee || doc.fee > maxFee) return false;
      if (q) {
        const hay = `${doc.name} ${doc.specialty} ${doc.hospital} ${doc.city} ${doc.roleSubtitle}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (sort === "fee-asc" || sort === "fee-low") items = [...items].sort((a, b) => a.fee - b.fee);
    else if (sort === "fee-desc" || sort === "fee-high") items = [...items].sort((a, b) => b.fee - a.fee);
    else if (sort === "experience") items = [...items].sort((a, b) => b.experienceYears - a.experienceYears);
    else items = [...items].sort((a, b) => b.rating - a.rating);
    const total = items.length;
    const skip = (page - 1) * limit;
    const paged = items.slice(skip, skip + limit);
    res.json({
      items: paged,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit))
    });
  });
  app.get("/api/doctors/:id", (req, res) => {
    const doc = getDb().doctors.find((d) => d.id === req.params.id);
    if (!doc) {
      res.status(404).json({ error: "Specialist not found." });
      return;
    }
    res.json({ doctor: doc });
  });
  app.get("/api/slots/:doctorId", (req, res) => {
    const doc = getDb().doctors.find((d) => d.id === req.params.doctorId);
    if (!doc) {
      res.status(404).json({ error: "Specialist not found." });
      return;
    }
    res.json({ slots: doc.slots });
  });
  app.post("/api/contact", (req, res) => {
    const name = sanitizeString(req.body?.name, 100);
    const email = sanitizeString(req.body?.email, 160).toLowerCase();
    const subject = sanitizeString(req.body?.subject, 160);
    const message = sanitizeString(req.body?.message, 2e3);
    if (!name || !email.includes("@") || !subject || !message) {
      res.status(400).json({ error: "Please complete all fields with a valid email address." });
      return;
    }
    const db = getDb();
    const ticket = {
      id: createId("tkt"),
      name,
      email,
      subject,
      message,
      status: "Open",
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    db.tickets.unshift(ticket);
    saveDb();
    emitDataChange("tickets", "New support ticket submitted");
    res.status(201).json({ ticket, message: "Support ticket submitted successfully." });
  });
  app.get("/api/auth/admin/status", (_req, res) => {
    const db = getDb();
    const envManaged = Boolean(process.env.ADMIN_PASSCODE?.trim());
    res.json({
      configured: envManaged || Boolean(db.adminSetupComplete && db.adminPasswordHash),
      envManaged
    });
  });
  app.post("/api/auth/admin/setup", (req, res) => {
    const db = getDb();
    if (process.env.ADMIN_PASSCODE?.trim()) {
      res.status(403).json({ error: "Admin password is already managed by server configuration." });
      return;
    }
    if (db.adminSetupComplete && db.adminPasswordHash) {
      res.status(409).json({ error: "Admin account has already been set up." });
      return;
    }
    const name = sanitizeString(req.body?.name, 100) || "Platform Administrator";
    const email = sanitizeString(req.body?.email, 160).toLowerCase();
    const password = String(req.body?.password || "");
    if (!email || !email.includes("@")) {
      res.status(400).json({ error: "Please provide a valid admin email address." });
      return;
    }
    const pwdErr = validatePasswordStrength(password);
    if (pwdErr) {
      res.status(400).json({ error: pwdErr });
      return;
    }
    db.adminPasswordHash = hashPassword(password);
    db.adminSetupComplete = true;
    let adminUser = db.users.find((u) => u.role === "admin");
    if (!adminUser) {
      adminUser = {
        id: createId("adm"),
        name,
        email,
        role: "admin",
        passwordHash: db.adminPasswordHash,
        savedDoctorIds: [],
        provider: "email",
        createdAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      db.users.unshift(adminUser);
    } else {
      adminUser.name = name;
      adminUser.email = email;
      adminUser.passwordHash = db.adminPasswordHash;
    }
    saveDb();
    emitDataChange("users", "Admin account configured");
    const token = signJwt({
      sub: adminUser.id,
      email: adminUser.email,
      name: adminUser.name,
      role: "admin"
    });
    setSessionCookie(res, token);
    res.status(201).json({ token, user: toPublicUser(adminUser) });
  });
  app.get("/api/auth/me", requireAuth, (req, res) => {
    const db = getDb();
    const found = db.users.find((u) => u.id === req.user.sub);
    if (!found) {
      res.status(401).json({ error: "Account not found." });
      return;
    }
    res.json({ user: toPublicUser(found) });
  });
  app.post("/api/auth/register", (req, res) => {
    const db = getDb();
    const roleRaw = sanitizeString(req.body?.role, 20);
    if (roleRaw !== "patient" && roleRaw !== "doctor") {
      res.status(403).json({ error: "Self-registration is only allowed for patient or doctor accounts." });
      return;
    }
    const role = roleRaw;
    const name = sanitizeString(req.body?.name, 100);
    const email = sanitizeString(req.body?.email, 160).toLowerCase();
    const password = String(req.body?.password || "");
    const phone = sanitizeString(req.body?.phone, 40);
    const city = sanitizeString(req.body?.city, 60);
    const ageRaw = Number(req.body?.age);
    const age = Number.isFinite(ageRaw) ? Math.round(ageRaw) : NaN;
    const bmdcReg = sanitizeString(req.body?.bmdcReg, 40);
    const specialty = sanitizeString(req.body?.specialty, 80) || "General Medicine";
    const hospital = sanitizeString(req.body?.hospital, 140) || "MediNova Partner Clinic";
    const avatarRaw = sanitizeString(req.body?.avatar, 300);
    const avatar = avatarRaw && isValidSafeUrl(avatarRaw) ? avatarRaw : void 0;
    if (!name) {
      res.status(400).json({ error: "Full name is required." });
      return;
    }
    if (!phone || phone.length < 7) {
      res.status(400).json({ error: "A valid phone number is required." });
      return;
    }
    if (!Number.isInteger(age) || age < 1 || age > 120) {
      res.status(400).json({ error: "Please enter a valid age between 1 and 120." });
      return;
    }
    if (!city) {
      res.status(400).json({ error: "City is required." });
      return;
    }
    if (!email || !email.includes("@")) {
      res.status(400).json({ error: "A valid email address is required." });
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
    if (role === "doctor" && !bmdcReg) {
      res.status(400).json({ error: "BMDC registration number is required for doctors." });
      return;
    }
    const displayName = role === "doctor" && !name.toLowerCase().startsWith("dr.") ? `Dr. ${name}` : name;
    let doctorId;
    if (role === "doctor") {
      doctorId = createId("dr");
      db.applications.unshift({
        id: createId("app"),
        name: displayName,
        specialty,
        hospital,
        city,
        bmdcReg,
        submittedAt: (/* @__PURE__ */ new Date()).toLocaleDateString("en-GB", {
          day: "2-digit",
          month: "short",
          year: "numeric"
        }),
        fee: 1e3,
        status: "Pending"
      });
    }
    const newUser = {
      id: createId(role === "doctor" ? "doc" : "usr"),
      name: displayName,
      email,
      passwordHash: hashPassword(password),
      role,
      phone,
      age,
      city,
      avatar,
      bmdcReg: role === "doctor" ? bmdcReg : void 0,
      specialty: role === "doctor" ? specialty : void 0,
      hospital: role === "doctor" ? hospital : void 0,
      doctorId: role === "doctor" ? doctorId : void 0,
      savedDoctorIds: [],
      provider: "email",
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    db.users.unshift(newUser);
    saveDb();
    emitDataChange(
      role === "doctor" ? ["users", "applications"] : "users",
      `New ${role} account registered`
    );
    const token = signJwt({
      sub: newUser.id,
      email: newUser.email,
      name: newUser.name,
      role: newUser.role,
      doctorId: newUser.doctorId
    });
    setSessionCookie(res, token);
    res.status(201).json({ token, user: toPublicUser(newUser) });
  });
  app.post("/api/auth/login", (req, res) => {
    const db = getDb();
    const roleRaw = sanitizeString(req.body?.role, 20);
    const email = sanitizeString(req.body?.email, 160).toLowerCase();
    const password = String(req.body?.password || "");
    if (!["patient", "doctor", "admin"].includes(roleRaw)) {
      res.status(400).json({ error: "Invalid portal role." });
      return;
    }
    if (!email || !email.includes("@") || !password) {
      res.status(400).json({ error: "Email and password are required." });
      return;
    }
    if (roleRaw === "admin") {
      const envPasscode = process.env.ADMIN_PASSCODE?.trim();
      let ok = false;
      if (envPasscode) {
        ok = password === envPasscode;
      } else if (db.adminPasswordHash) {
        ok = verifyPassword(password, db.adminPasswordHash);
      } else {
        res.status(403).json({
          error: "Admin password has not been configured yet. Please complete first-time setup."
        });
        return;
      }
      if (!ok) {
        res.status(401).json({ error: "Invalid admin credentials." });
        return;
      }
      let adminUser = db.users.find((u) => u.role === "admin");
      if (!adminUser) {
        adminUser = {
          id: "adm-env-root",
          name: "Platform Administrator",
          email,
          role: "admin",
          savedDoctorIds: [],
          provider: "email",
          createdAt: (/* @__PURE__ */ new Date()).toISOString()
        };
        db.users.unshift(adminUser);
        saveDb();
      }
      const token2 = signJwt({
        sub: adminUser.id,
        email: adminUser.email,
        name: adminUser.name,
        role: "admin"
      });
      setSessionCookie(res, token2);
      res.json({ token: token2, user: toPublicUser(adminUser) });
      return;
    }
    const user = db.users.find((u) => u.email.toLowerCase() === email && u.role === roleRaw);
    if (!user || !user.passwordHash) {
      res.status(401).json({ error: "Invalid email or password for this portal." });
      return;
    }
    if (user.suspended) {
      res.status(403).json({ error: "This account is currently suspended. Contact support." });
      return;
    }
    if (!verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: "Invalid email or password for this portal." });
      return;
    }
    const token = signJwt({
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      doctorId: user.doctorId
    });
    setSessionCookie(res, token);
    res.json({ token, user: toPublicUser(user) });
  });
  app.get("/api/auth/google/config", (_req, res) => {
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim() || process.env.VITE_GOOGLE_CLIENT_ID?.trim() || "";
    res.json({ configured: Boolean(clientId), clientId: clientId || null });
  });
  app.post("/api/auth/google", async (req, res) => {
    const roleRaw = sanitizeString(req.body?.role, 20);
    if (roleRaw !== "patient" && roleRaw !== "doctor") {
      res.status(403).json({ error: "Google sign-in is only enabled for Patient and Doctor portals." });
      return;
    }
    const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim() || process.env.VITE_GOOGLE_CLIENT_ID?.trim() || "";
    if (!googleClientId) {
      res.status(503).json({
        error: "Google Sign-In is not configured yet. Please add GOOGLE_CLIENT_ID in Settings > Secrets, or register/sign in with email and password."
      });
      return;
    }
    const credential = sanitizeString(req.body?.credential, 4096);
    const accessToken = sanitizeString(req.body?.accessToken, 4096);
    if (!credential && !accessToken) {
      res.status(400).json({ error: "Missing Google authentication token." });
      return;
    }
    try {
      let verifiedEmail = "";
      let verifiedName = "";
      let verifiedPicture;
      if (credential) {
        const verifyRes = await fetch(
          `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`
        );
        if (!verifyRes.ok) {
          res.status(401).json({ error: "Google credential could not be verified." });
          return;
        }
        const claims2 = await verifyRes.json();
        if (claims2.aud !== googleClientId || claims2.email_verified !== "true" || !claims2.email) {
          res.status(401).json({ error: "Invalid or unverified Google account token." });
          return;
        }
        verifiedEmail = claims2.email.toLowerCase();
        verifiedName = sanitizeString(claims2.name, 100) || verifiedEmail.split("@")[0];
        verifiedPicture = claims2.picture;
      } else {
        const tokenInfoRes = await fetch(
          `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`
        );
        if (!tokenInfoRes.ok) {
          res.status(401).json({ error: "Google access token could not be verified." });
          return;
        }
        const tokenInfo = await tokenInfoRes.json();
        if (tokenInfo.aud !== googleClientId && tokenInfo.azp !== googleClientId) {
          res.status(401).json({ error: "Google token audience mismatch." });
          return;
        }
        const profileRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
          headers: { Authorization: `Bearer ${accessToken}` }
        });
        if (!profileRes.ok) {
          res.status(401).json({ error: "Unable to fetch Google account profile." });
          return;
        }
        const profile = await profileRes.json();
        if (!profile.email || profile.email_verified !== true) {
          res.status(401).json({ error: "Unverified Google email address." });
          return;
        }
        verifiedEmail = profile.email.toLowerCase();
        verifiedName = sanitizeString(profile.name, 100) || verifiedEmail.split("@")[0];
        verifiedPicture = profile.picture;
      }
      const db = getDb();
      const role = roleRaw;
      const email = verifiedEmail;
      const name = verifiedName;
      const claims = { picture: verifiedPicture };
      let user = db.users.find((u) => u.email.toLowerCase() === email && u.role === role);
      if (user?.suspended) {
        res.status(403).json({ error: "This account is currently suspended. Contact support." });
        return;
      }
      if (!user) {
        const displayName = role === "doctor" && !name.toLowerCase().startsWith("dr.") ? `Dr. ${name}` : name;
        let newDoctorId;
        let newBmdcReg;
        if (role === "doctor") {
          newDoctorId = createId("dr");
          newBmdcReg = `PENDING-${Date.now().toString().slice(-5)}`;
          db.applications.unshift({
            id: createId("app"),
            name: displayName,
            specialty: "General Medicine",
            hospital: "MediNova Partner Clinic",
            city: "Dhaka",
            bmdcReg: newBmdcReg,
            submittedAt: (/* @__PURE__ */ new Date()).toLocaleDateString("en-GB", {
              day: "2-digit",
              month: "short",
              year: "numeric"
            }),
            fee: 1e3,
            status: "Pending"
          });
        }
        user = {
          id: createId(role === "doctor" ? "doc" : "usr"),
          name: displayName,
          email,
          role,
          city: "Dhaka",
          avatar: claims.picture && isValidSafeUrl(claims.picture) ? claims.picture : void 0,
          doctorId: newDoctorId,
          bmdcReg: newBmdcReg,
          specialty: role === "doctor" ? "General Medicine" : void 0,
          hospital: role === "doctor" ? "MediNova Partner Clinic" : void 0,
          savedDoctorIds: [],
          provider: "google",
          createdAt: (/* @__PURE__ */ new Date()).toISOString()
        };
        db.users.unshift(user);
        saveDb();
        emitDataChange(
          role === "doctor" ? ["users", "applications"] : "users",
          "New Google account registered"
        );
      }
      const token = signJwt({
        sub: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        doctorId: user.doctorId
      });
      setSessionCookie(res, token);
      res.json({ token, user: toPublicUser(user) });
    } catch {
      res.status(502).json({ error: "Unable to verify Google Sign-In right now. Please try again." });
    }
  });
  app.post("/api/auth/logout", (_req, res) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });
  app.patch("/api/profile", requireAuth, (req, res) => {
    const db = getDb();
    const user = db.users.find((u) => u.id === req.user.sub);
    if (!user) {
      res.status(404).json({ error: "User not found." });
      return;
    }
    if (req.body?.name) user.name = sanitizeString(req.body.name, 100);
    if (req.body?.phone !== void 0) user.phone = sanitizeString(req.body.phone, 40);
    if (req.body?.city !== void 0) user.city = sanitizeString(req.body.city, 80);
    if (req.body?.bio !== void 0) user.bio = sanitizeString(req.body.bio, 500);
    if (req.body?.bloodGroup !== void 0) user.bloodGroup = sanitizeString(req.body.bloodGroup, 16);
    if (req.body?.allergies !== void 0) user.allergies = sanitizeString(req.body.allergies, 200);
    if (req.body?.medicineRemindersEnabled !== void 0) {
      user.medicineRemindersEnabled = Boolean(req.body.medicineRemindersEnabled);
    }
    if (req.body?.avatar) {
      const candidate = sanitizeString(req.body.avatar, 350);
      if (!isValidSafeUrl(candidate)) {
        res.status(400).json({ error: "Avatar URL must use http://, https://, or a local path." });
        return;
      }
      user.avatar = candidate;
    }
    if (user.role === "doctor" && user.doctorId) {
      const linkedDoc = db.doctors.find((d) => d.id === user.doctorId);
      if (linkedDoc) {
        if (req.body?.name) linkedDoc.name = user.name;
        if (req.body?.city !== void 0 && String(req.body.city).trim()) {
          linkedDoc.city = sanitizeString(req.body.city, 80);
        }
        if (req.body?.hospital !== void 0 && String(req.body.hospital).trim()) {
          linkedDoc.hospital = sanitizeString(req.body.hospital, 140);
          user.hospital = linkedDoc.hospital;
        }
        if (req.body?.bio !== void 0) {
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
        if (Number.isFinite(parsedFee) && parsedFee >= 100 && parsedFee <= 5e4) {
          linkedDoc.fee = parsedFee;
        }
        const parsedExp = Number(req.body?.experienceYears);
        if (Number.isFinite(parsedExp) && parsedExp >= 0 && parsedExp <= 80) {
          linkedDoc.experienceYears = parsedExp;
        }
      }
    }
    saveDb();
    emitDataChange(user.role === "doctor" ? ["users", "doctors", "departments"] : "users", "Profile updated");
    res.json({ user: toPublicUser(user) });
  });
  app.post("/api/upload/avatar", requireAuth, async (req, res) => {
    const imgbbKey = process.env.IMGBB_API_KEY?.trim();
    if (!imgbbKey) {
      res.status(503).json({
        error: "Avatar upload requires IMGBB_API_KEY in Settings > Secrets. You can paste a public https:// image URL instead."
      });
      return;
    }
    const imageBase64 = sanitizeString(req.body?.imageBase64, 6e6);
    if (!imageBase64) {
      res.status(400).json({ error: "No image data provided." });
      return;
    }
    try {
      const form = new URLSearchParams();
      form.set("image", imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, ""));
      const upstream = await fetch(`https://api.imgbb.com/1/upload?key=${encodeURIComponent(imgbbKey)}`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString()
      });
      const json = await upstream.json();
      if (!upstream.ok || !json?.data?.url) {
        res.status(502).json({ error: json?.error?.message || "ImgBB upload failed." });
        return;
      }
      res.json({ url: json.data.url });
    } catch {
      res.status(502).json({ error: "Unable to reach ImgBB right now." });
    }
  });
  app.post("/api/profile/saved-doctors/:doctorId", requireAuth, (req, res) => {
    const db = getDb();
    const user = db.users.find((u) => u.id === req.user.sub);
    if (!user) {
      res.status(404).json({ error: "User not found." });
      return;
    }
    const doctorId = String(
      Array.isArray(req.params.doctorId) ? req.params.doctorId[0] : req.params.doctorId
    );
    if (!db.doctors.some((d) => d.id === doctorId)) {
      res.status(404).json({ error: "Specialist not found." });
      return;
    }
    if (user.savedDoctorIds.includes(doctorId)) {
      user.savedDoctorIds = user.savedDoctorIds.filter((id) => id !== doctorId);
    } else {
      user.savedDoctorIds.push(doctorId);
    }
    saveDb();
    emitDataChange("users", "Saved doctors updated");
    res.json({ savedDoctorIds: user.savedDoctorIds });
  });
  app.post("/api/slots", requireRole("doctor", "admin"), (req, res) => {
    const db = getDb();
    const targetDoctorId = req.user.role === "admin" ? sanitizeString(req.body?.doctorId, 80) || db.doctors[0]?.id : req.user.doctorId || db.doctors[0]?.id;
    const doctor = db.doctors.find((d) => d.id === targetDoctorId);
    if (!doctor) {
      res.status(404).json({ error: "Doctor profile not found." });
      return;
    }
    const day = sanitizeString(req.body?.day, 20) || "Today";
    const date = sanitizeString(req.body?.date, 30);
    const time = sanitizeString(req.body?.time, 20);
    const modeRaw = sanitizeString(req.body?.mode, 30);
    const mode = modeRaw === "In-Person" ? "In-Person" : "Online Video";
    const fee = Number(req.body?.fee);
    if (!date || !time) {
      res.status(400).json({ error: "Date and time are required." });
      return;
    }
    if (hasSlotCollision(doctor.slots, date, time)) {
      res.status(409).json({
        error: `Slot collision detected: another slot already exists near ${time} on ${date}.`
      });
      return;
    }
    if (Number.isFinite(fee) && fee >= 100 && fee <= 5e4) {
      doctor.fee = fee;
    }
    const newSlot = {
      id: createId("slot"),
      day,
      date,
      time,
      mode,
      available: true
    };
    doctor.slots.push(newSlot);
    saveDb();
    emitDataChange(["slots", "doctors"], "Slot added");
    res.status(201).json({ slot: newSlot, slots: doctor.slots });
  });
  app.patch("/api/slots/:doctorId/:slotId", requireRole("doctor", "admin"), (req, res) => {
    const db = getDb();
    const targetDoctorId = req.user.role === "admin" ? req.params.doctorId : req.user.doctorId || db.doctors[0]?.id;
    const doctor = db.doctors.find((d) => d.id === targetDoctorId);
    if (!doctor) {
      res.status(404).json({ error: "Doctor not found." });
      return;
    }
    const slot = doctor.slots.find((s) => s.id === req.params.slotId);
    if (!slot) {
      res.status(404).json({ error: "Slot not found." });
      return;
    }
    const nextDate = sanitizeString(req.body?.date, 30) || slot.date;
    const nextTime = sanitizeString(req.body?.time, 20) || slot.time;
    const nextDay = sanitizeString(req.body?.day, 20) || slot.day;
    const nextMode = req.body?.mode === "In-Person" ? "In-Person" : req.body?.mode === "Online Video" ? "Online Video" : slot.mode;
    if (hasSlotCollision(doctor.slots, nextDate, nextTime, slot.id)) {
      res.status(409).json({
        error: `Slot collision detected: another slot already exists near ${nextTime} on ${nextDate}.`
      });
      return;
    }
    slot.day = nextDay;
    slot.date = nextDate;
    slot.time = nextTime;
    slot.mode = nextMode;
    if (typeof req.body?.available === "boolean") slot.available = req.body.available;
    const fee = Number(req.body?.fee);
    if (Number.isFinite(fee) && fee >= 100 && fee <= 5e4) {
      doctor.fee = fee;
    }
    saveDb();
    emitDataChange(["slots", "doctors"], "Slot updated");
    res.json({ slot, slots: doctor.slots });
  });
  app.delete("/api/slots/:doctorId/:slotId", requireRole("doctor", "admin"), (req, res) => {
    const db = getDb();
    const targetDoctorId = req.user.role === "admin" ? req.params.doctorId : req.user.doctorId || db.doctors[0]?.id;
    const doctor = db.doctors.find((d) => d.id === targetDoctorId);
    if (!doctor) {
      res.status(404).json({ error: "Doctor not found." });
      return;
    }
    doctor.slots = doctor.slots.filter((s) => s.id !== req.params.slotId);
    saveDb();
    emitDataChange(["slots", "doctors"], "Slot removed");
    res.json({ slots: doctor.slots });
  });
  app.get("/api/appointments", requireAuth, (req, res) => {
    sweepExpiredAppointments();
    const db = getDb();
    const user = req.user;
    let list = db.appointments;
    if (user.role === "patient") {
      list = list.filter((a) => !a.patientId || a.patientId === user.sub);
    } else if (user.role === "doctor") {
      const linkedDoctor = user.doctorId ? db.doctors.find((d) => d.id === user.doctorId) : void 0;
      list = linkedDoctor ? list.filter((a) => a.doctorId === linkedDoctor.id) : [];
    }
    res.json({ items: list });
  });
  app.post("/api/appointments", requireRole("patient"), (req, res) => {
    sweepExpiredAppointments();
    const db = getDb();
    const doctorId = sanitizeString(req.body?.doctorId, 80);
    const date = sanitizeString(req.body?.date, 40);
    const time = sanitizeString(req.body?.time, 30);
    const modeRaw = sanitizeString(req.body?.mode, 30);
    const mode = modeRaw === "In-Person" ? "In-Person" : "Online Video";
    const reason = sanitizeString(req.body?.reason, 500) || "General specialist consultation";
    const doctor = db.doctors.find((d) => d.id === doctorId && !d.suspended);
    if (!doctor) {
      res.status(404).json({ error: "Selected specialist is unavailable." });
      return;
    }
    if (!date || !time) {
      res.status(400).json({ error: "Please select a valid date and time slot." });
      return;
    }
    const collided = db.appointments.some(
      (a) => a.doctorId === doctor.id && a.date.toLowerCase() === date.toLowerCase() && a.time.toLowerCase() === time.toLowerCase() && a.status !== "Cancelled"
    );
    if (collided) {
      res.status(409).json({
        error: "This time slot has already been booked. Please pick another available slot."
      });
      return;
    }
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const isOnline = mode === "Online Video";
    const tokenNumber = `MN-2026-${Math.floor(1e3 + Math.random() * 8999)}`;
    const patient = db.users.find((u) => u.id === req.user.sub);
    const newApt = {
      id: createId("apt"),
      doctorId: doctor.id,
      doctorName: doctor.name,
      specialty: doctor.specialty,
      doctorAvatar: doctor.avatar,
      hospital: doctor.hospital,
      city: doctor.city,
      date,
      time,
      mode,
      status: "Upcoming",
      fee: doctor.fee,
      reason,
      tokenNumber,
      patientId: req.user.sub,
      patientName: patient?.name || req.user.name,
      paymentStatus: "Unpaid",
      createdAt: nowIso,
      bookedViaAi: false,
      bookingRef: tokenNumber
    };
    db.appointments.unshift(newApt);
    db.whatsappLogs.unshift({
      id: createId("wa"),
      patientId: req.user.sub,
      phone: patient?.phone || "",
      category: "appointment",
      message: isOnline ? `MediNova: Online appointment reserved with ${doctor.name} (${doctor.specialty}) on ${date} at ${time}. Booking ID: ${tokenNumber}. Complete immediate payment of \u09F3${doctor.fee.toLocaleString()} to confirm. Missed consultations qualify for a 60% refund.` : `MediNova: In-Person chamber appointment reserved with ${doctor.name} (${doctor.specialty}) at ${doctor.hospital}, ${doctor.city} on ${date} at ${time}. Booking ID: ${tokenNumber}. Complete immediate payment of \u09F3${doctor.fee.toLocaleString()} to confirm. Missed consultations qualify for a 60% refund.`,
      createdAt: nowIso
    });
    saveDb();
    emitDataChange(["appointments", "slots", "doctors"], "New appointment booked");
    res.status(201).json({ appointment: newApt });
  });
  app.patch("/api/appointments/:id/status", requireAuth, (req, res) => {
    const db = getDb();
    const apt = db.appointments.find((a) => a.id === req.params.id);
    if (!apt) {
      res.status(404).json({ error: "Appointment not found." });
      return;
    }
    const nextStatus = sanitizeString(req.body?.status, 30);
    if (!["Upcoming", "In Consultation", "Completed", "Cancelled", "Missed"].includes(nextStatus)) {
      res.status(400).json({ error: "Invalid appointment status." });
      return;
    }
    if (req.user.role === "patient") {
      if (apt.patientId && apt.patientId !== req.user.sub) {
        res.status(403).json({ error: "You cannot modify another patient\u2019s appointment." });
        return;
      }
      if (nextStatus !== "Cancelled" && nextStatus !== "Missed") {
        res.status(403).json({ error: "Patients can only cancel or request a missed-visit refund." });
        return;
      }
    } else if (req.user.role === "doctor") {
      if (!req.user.doctorId || apt.doctorId !== req.user.doctorId) {
        res.status(403).json({ error: "You can only update appointments assigned to you." });
        return;
      }
    }
    apt.status = nextStatus;
    if (nextStatus === "Cancelled" && apt.paymentStatus === "Paid") {
      apt.paymentStatus = "Refunded";
      apt.refundAmount = apt.fee;
      apt.refundReason = apt.mode === "In-Person" ? "Offline appointment cancelled after payment \u2014 full refund issued." : "Appointment cancelled \u2014 refund issued.";
      for (const p of db.payments) {
        if (p.appointmentId === apt.id && p.status === "Paid") {
          p.status = "Refunded";
          p.refundAmount = apt.fee;
        }
      }
    } else if (nextStatus === "Missed" && apt.paymentStatus === "Paid") {
      const refund = Math.round(apt.fee * 0.6);
      apt.paymentStatus = "Partial Refund";
      apt.refundAmount = refund;
      apt.refundReason = "Missed doctor consultation \u2014 60% refund issued.";
      for (const p of db.payments) {
        if (p.appointmentId === apt.id && p.status === "Paid") {
          p.status = "Partial Refund";
          p.refundAmount = refund;
        }
      }
    }
    if (req.user.role === "admin" && typeof req.body?.paymentStatus === "string") {
      const nextPay = sanitizeString(req.body.paymentStatus, 24);
      if (["Paid", "Unpaid", "Refunded", "Partial Refund"].includes(nextPay)) {
        apt.paymentStatus = nextPay;
      }
    }
    if (typeof req.body?.notes === "string") {
      apt.notes = sanitizeString(req.body.notes, 1e3);
    }
    saveDb();
    emitDataChange(["appointments", "payments", "doctors"], "Appointment updated");
    res.json({ appointment: apt });
  });
  app.post("/api/appointments/:id/miss-refund", requireRole("patient"), (req, res) => {
    const db = getDb();
    const apt = db.appointments.find((a) => a.id === req.params.id);
    if (!apt) {
      res.status(404).json({ error: "Appointment not found." });
      return;
    }
    if (apt.patientId && apt.patientId !== req.user.sub) {
      res.status(403).json({ error: "You cannot modify another patient\u2019s appointment." });
      return;
    }
    if (apt.paymentStatus !== "Paid") {
      res.status(400).json({ error: "Only paid appointments are eligible for the 60% missed-consultation refund." });
      return;
    }
    if (apt.status === "Completed" || apt.status === "Cancelled" || apt.status === "Missed") {
      res.status(409).json({ error: "This appointment is no longer eligible for a missed-visit refund." });
      return;
    }
    const allowedMethods = ["bKash", "Nagad", "Rocket", "Bank Card", "Stripe"];
    const rawMethod = sanitizeString(req.body?.refundMethod, 30);
    const refundMethod = allowedMethods.includes(rawMethod) ? rawMethod : "bKash";
    const refundAccount = sanitizeString(req.body?.refundAccount, 80);
    const customReason = sanitizeString(req.body?.reason, 240);
    const refundAmount = Math.round(apt.fee * 0.6);
    apt.status = "Missed";
    apt.paymentStatus = "Partial Refund";
    apt.refundAmount = refundAmount;
    apt.refundMethod = refundMethod;
    if (refundAccount) apt.refundAccount = refundAccount;
    apt.refundReason = customReason ? `Missed visit (60% refund via ${refundMethod}): ${customReason}` : `Missed doctor consultation \u2014 60% refund claimed via ${refundMethod}${refundAccount ? ` (${refundAccount})` : ""}.`;
    for (const p of db.payments) {
      if (p.appointmentId === apt.id && p.status === "Paid") {
        p.status = "Partial Refund";
        p.refundAmount = refundAmount;
        p.refundMethod = refundMethod;
        if (refundAccount) p.refundAccount = refundAccount;
      }
    }
    const patient = db.users.find((u) => u.id === req.user.sub);
    db.whatsappLogs.unshift({
      id: createId("wa"),
      patientId: req.user.sub,
      phone: patient?.phone || refundAccount || "",
      category: "payment-reminder",
      message: `MediNova 60% Refund Claimed: Booking ID ${apt.tokenNumber} (${apt.doctorName}) marked as missed consultation. Refund of \u09F3${refundAmount.toLocaleString()} will be sent to ${refundMethod}${refundAccount ? ` (${refundAccount})` : ""} within 24\u201348 hours.`,
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    });
    saveDb();
    emitDataChange(["appointments", "payments"], "60% missed consultation refund claimed");
    res.json({ appointment: apt, refundAmount, refundMethod, refundAccount });
  });
  app.get("/api/prescriptions", requireAuth, (req, res) => {
    const db = getDb();
    const list = req.user.role === "patient" ? db.prescriptions.filter((rx) => !rx.patientId || rx.patientId === req.user.sub) : db.prescriptions;
    res.json({ items: list });
  });
  app.post("/api/prescriptions", requireRole("doctor"), (req, res) => {
    const db = getDb();
    const appointmentId = sanitizeString(req.body?.appointmentId, 100) || void 0;
    const matchedApt = appointmentId ? db.appointments.find((a) => a.id === appointmentId) : void 0;
    const patientId = sanitizeString(req.body?.patientId, 100) || matchedApt?.patientId || void 0;
    const patientName = sanitizeString(req.body?.patientName, 100) || matchedApt?.patientName || "Patient";
    const diagnosis = sanitizeString(req.body?.diagnosis, 200) || "Consultation Note";
    const advice = sanitizeString(req.body?.advice, 1e3);
    const doctor = db.doctors.find((d) => d.id === req.user.doctorId) || db.doctors[0];
    const rx = {
      id: createId("rx"),
      patientId,
      doctorName: req.user.name || doctor.name,
      specialty: doctor.specialty,
      date: (/* @__PURE__ */ new Date()).toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric"
      }),
      diagnosis,
      medications: Array.isArray(req.body?.medications) && req.body.medications.length > 0 ? req.body.medications.slice(0, 10).map((m) => ({
        name: sanitizeString(m.name, 120) || "Prescribed medicine",
        dosage: sanitizeString(m.dosage, 120) || "As directed",
        duration: sanitizeString(m.duration, 60) || "7 days",
        note: sanitizeString(m.note, 200)
      })) : [
        {
          name: "Follow consultation advice",
          dosage: "As noted by physician",
          duration: "Until follow-up",
          note: advice.slice(0, 160)
        }
      ],
      advice,
      patientName
    };
    db.prescriptions.unshift(rx);
    saveDb();
    emitDataChange(["prescriptions", "appointments"], "Prescription saved");
    res.status(201).json({ prescription: rx });
  });
  app.get("/api/lab-reports", requireAuth, (_req, res) => {
    res.json({ items: getDb().labReports });
  });
  app.get("/api/payments", requireAuth, (req, res) => {
    const db = getDb();
    const list = req.user.role === "admin" ? db.payments : req.user.role === "doctor" ? req.user.doctorId ? db.payments.filter((p) => p.doctorId === req.user.doctorId) : [] : db.payments.filter((p) => p.patientId === req.user.sub);
    res.json({ items: list });
  });
  app.post("/api/payments/init", requireRole("patient"), (req, res) => {
    sweepExpiredAppointments();
    const db = getDb();
    const appointmentId = sanitizeString(req.body?.appointmentId, 80);
    const methodRaw = sanitizeString(req.body?.method, 30);
    const allowedMethods = ["Stripe", "bKash", "Nagad", "Rocket", "Bank Card"];
    const method = allowedMethods.includes(methodRaw) ? methodRaw : "Stripe";
    const bankName = sanitizeString(req.body?.bankName, 80) || void 0;
    const accountLast4Raw = sanitizeString(req.body?.accountLast4, 4).replace(/[^\d]/g, "");
    const accountLast4 = accountLast4Raw ? accountLast4Raw.slice(-4) : void 0;
    const apt = db.appointments.find((a) => a.id === appointmentId);
    if (!apt) {
      res.status(404).json({ error: "Appointment not found for payment." });
      return;
    }
    if (apt.patientId && apt.patientId !== req.user.sub) {
      res.status(403).json({ error: "You can only pay for your own appointments." });
      return;
    }
    if (apt.status === "Cancelled") {
      res.status(409).json({ error: "This appointment was cancelled and can no longer be paid." });
      return;
    }
    const prefixMap = {
      Stripe: "STR",
      bKash: "BK",
      Nagad: "NG",
      Rocket: "RK",
      "Bank Card": "BC"
    };
    const txnId = `${prefixMap[method]}-MN-${Date.now().toString().slice(-6)}`;
    const stripeConfigured = Boolean(process.env.STRIPE_SECRET_KEY?.trim());
    const payment = {
      id: createId("pay"),
      txnId,
      bookingRef: apt.tokenNumber,
      appointmentId: apt.id,
      patientId: req.user.sub,
      patientName: req.user.name,
      doctorId: apt.doctorId,
      doctorName: apt.doctorName,
      amount: apt.fee,
      currency: "BDT",
      method,
      bankName,
      accountLast4,
      status: "Pending",
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    db.payments.unshift(payment);
    saveDb();
    emitDataChange("payments", "Payment session initiated");
    res.status(201).json({
      payment,
      stripeConfigured: method === "Stripe" && stripeConfigured,
      gateway: method
    });
  });
  app.post("/api/payments/stripe/session", requireRole("patient"), async (req, res) => {
    const stripeSecret = process.env.STRIPE_SECRET_KEY?.trim();
    if (!stripeSecret) {
      res.status(503).json({
        error: "Stripe live checkout requires STRIPE_SECRET_KEY in Settings > Secrets. Use Stripe Sandbox below to test the booking flow."
      });
      return;
    }
    const db = getDb();
    const paymentId = sanitizeString(req.body?.paymentId, 80);
    const payment = db.payments.find((p) => p.id === paymentId);
    if (!payment) {
      res.status(404).json({ error: "Payment session not found." });
      return;
    }
    if (payment.patientId !== req.user.sub) {
      res.status(403).json({ error: "Forbidden." });
      return;
    }
    if (payment.status === "Paid") {
      res.status(409).json({ error: "This appointment is already paid." });
      return;
    }
    let baseUrl = "";
    const originHeader = typeof req.headers.origin === "string" && isOriginAllowed(req.headers.origin, allowedOrigins) ? req.headers.origin.trim() : "";
    const configuredUrl = process.env.CLIENT_URL?.trim() || originHeader || process.env.APP_URL?.trim();
    if (configuredUrl) {
      try {
        const parsed = new URL(configuredUrl);
        if (parsed.protocol === "https:" || parsed.protocol === "http:") {
          baseUrl = parsed.origin;
        }
      } catch {
      }
    }
    if (!baseUrl) {
      const rawHost = String(req.headers["x-forwarded-host"] || req.get("host") || "").split(",")[0].trim();
      if (/^[a-zA-Z0-9.-]+(:\d+)?$/.test(rawHost)) {
        const proto = req.headers["x-forwarded-proto"] === "https" || req.protocol === "https" ? "https" : "http";
        baseUrl = `${proto}://${rawHost}`;
      } else {
        res.status(400).json({ error: "Unable to determine valid callback URL for Stripe." });
        return;
      }
    }
    try {
      const params = new URLSearchParams();
      params.set("mode", "payment");
      params.set("success_url", `${baseUrl}/patient?stripe_payment=success&session_id={CHECKOUT_SESSION_ID}`);
      params.set("cancel_url", `${baseUrl}/patient?stripe_payment=cancelled`);
      params.set("customer_email", req.user.email);
      params.set("client_reference_id", payment.id);
      params.set("line_items[0][quantity]", "1");
      params.set("line_items[0][price_data][currency]", "bdt");
      params.set("line_items[0][price_data][unit_amount]", String(Math.round(payment.amount * 100)));
      params.set("line_items[0][price_data][product_data][name]", `Consultation with ${payment.doctorName}`);
      params.set("line_items[0][price_data][product_data][description]", `Booking Ref: ${payment.bookingRef}`);
      params.set("metadata[paymentId]", payment.id);
      params.set("metadata[appointmentId]", payment.appointmentId);
      const stripeRes = await fetch("https://api.stripe.com/v1/checkout/sessions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${stripeSecret}`,
          "Content-Type": "application/x-www-form-urlencoded"
        },
        body: params.toString()
      });
      const session = await stripeRes.json();
      if (!stripeRes.ok || !session.url) {
        res.status(502).json({ error: session.error?.message || "Unable to create Stripe checkout session." });
        return;
      }
      res.json({ sessionId: session.id, url: session.url });
    } catch {
      res.status(502).json({ error: "Unable to reach Stripe right now." });
    }
  });
  app.post("/api/payments/stripe/verify", requireRole("patient"), async (req, res) => {
    const stripeSecret = process.env.STRIPE_SECRET_KEY?.trim();
    if (!stripeSecret) {
      res.status(503).json({ error: "Stripe is not configured on the server." });
      return;
    }
    const sessionId = sanitizeString(req.body?.sessionId, 160);
    if (!sessionId || !/^cs_[a-zA-Z0-9_]+$/.test(sessionId)) {
      res.status(400).json({ error: "Invalid Stripe session ID." });
      return;
    }
    try {
      const stripeRes = await fetch(
        `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`,
        {
          headers: { Authorization: `Bearer ${stripeSecret}` }
        }
      );
      const session = await stripeRes.json();
      if (!stripeRes.ok) {
        res.status(502).json({ error: session.error?.message || "Unable to verify Stripe session." });
        return;
      }
      const paymentId = session.metadata?.paymentId || session.client_reference_id;
      const db = getDb();
      const payment = db.payments.find((p) => p.id === paymentId);
      if (!payment || payment.patientId !== req.user.sub) {
        res.status(404).json({ error: "Matching payment record not found." });
        return;
      }
      const apt = db.appointments.find((a) => a.id === payment.appointmentId);
      if (session.payment_status === "paid") {
        payment.status = "Paid";
        if (apt) {
          apt.paymentStatus = "Paid";
          apt.txnId = payment.txnId;
        }
        saveDb();
        emitDataChange(["payments", "appointments"], "Stripe payment verified");
      }
      res.json({ payment, appointment: apt ?? null, paid: session.payment_status === "paid" });
    } catch {
      res.status(502).json({ error: "Unable to verify Stripe payment right now." });
    }
  });
  app.post("/api/payments/complete", requireRole("patient"), (req, res) => {
    sweepExpiredAppointments();
    const db = getDb();
    const paymentId = sanitizeString(req.body?.paymentId, 80);
    const outcome = sanitizeString(req.body?.outcome, 20);
    const payment = db.payments.find((p) => p.id === paymentId);
    if (!payment) {
      res.status(404).json({ error: "Payment session not found." });
      return;
    }
    if (payment.patientId !== req.user.sub) {
      res.status(403).json({ error: "Forbidden." });
      return;
    }
    if (outcome === "success" && payment.method === "Stripe" && Boolean(process.env.STRIPE_SECRET_KEY?.trim())) {
      res.status(403).json({
        error: "Live Stripe mode is active. Please complete checkout via Stripe."
      });
      return;
    }
    const methodRaw = sanitizeString(req.body?.method, 30);
    const allowedMethods = ["Stripe", "bKash", "Nagad", "Rocket", "Bank Card"];
    if (methodRaw && allowedMethods.includes(methodRaw)) {
      payment.method = methodRaw;
    }
    if (req.body?.bankName) {
      payment.bankName = sanitizeString(req.body.bankName, 80) || void 0;
    }
    if (req.body?.accountLast4) {
      const last4 = sanitizeString(req.body.accountLast4, 4).replace(/[^\d]/g, "").slice(-4);
      if (last4) payment.accountLast4 = last4;
    }
    const apt = db.appointments.find((a) => a.id === payment.appointmentId);
    if (apt && apt.status === "Cancelled" && outcome === "success") {
      res.status(409).json({ error: "Appointment was cancelled before payment completed." });
      return;
    }
    if (outcome === "success") {
      payment.status = "Paid";
      if (apt) {
        apt.paymentStatus = "Paid";
        apt.txnId = payment.txnId;
        apt.paymentDeadlineAt = void 0;
      }
    } else if (outcome === "fail") {
      payment.status = "Failed";
    } else {
      payment.status = "Cancelled";
      if (apt) apt.status = "Cancelled";
    }
    saveDb();
    emitDataChange(["payments", "appointments"], "Payment updated");
    res.json({ payment, appointment: apt ?? null });
  });
  function evaluateVitals(reading, previous) {
    const bpStatus = reading.systolic >= 140 || reading.diastolic >= 90 ? "Elevated" : reading.systolic >= 130 || reading.diastolic >= 80 || reading.systolic < 90 ? "Watch" : "Normal";
    const bpTrend = previous ? Math.abs(reading.systolic - 118) < Math.abs(previous.systolic - 118) - 2 ? "improving" : Math.abs(reading.systolic - 118) > Math.abs(previous.systolic - 118) + 2 ? "worsening" : "stable" : "stable";
    const hrStatus = reading.heartRate > 105 || reading.heartRate < 50 ? "Elevated" : reading.heartRate > 95 || reading.heartRate < 58 ? "Watch" : "Normal";
    const hrTrend = previous ? Math.abs(reading.heartRate - 72) < Math.abs(previous.heartRate - 72) - 3 ? "improving" : Math.abs(reading.heartRate - 72) > Math.abs(previous.heartRate - 72) + 3 ? "worsening" : "stable" : "stable";
    const gluStatus = reading.fastingGlucose >= 7 || reading.fastingGlucose < 3.9 ? "Elevated" : reading.fastingGlucose >= 5.6 ? "Watch" : "Normal";
    const gluTrend = previous ? Math.abs(reading.fastingGlucose - 5.2) < Math.abs(previous.fastingGlucose - 5.2) - 0.2 ? "improving" : Math.abs(reading.fastingGlucose - 5.2) > Math.abs(previous.fastingGlucose - 5.2) + 0.2 ? "worsening" : "stable" : "stable";
    const bmiStatus = reading.bmi >= 30 || reading.bmi < 17 ? "Elevated" : reading.bmi >= 25 || reading.bmi < 18.5 ? "Watch" : "Normal";
    const bmiTrend = previous ? Math.abs(reading.bmi - 22) < Math.abs(previous.bmi - 22) - 0.3 ? "improving" : Math.abs(reading.bmi - 22) > Math.abs(previous.bmi - 22) + 0.3 ? "worsening" : "stable" : "stable";
    const metrics = [
      {
        key: "bp",
        label: "Blood Pressure",
        value: `${reading.systolic}/${reading.diastolic}`,
        unit: "mmHg",
        status: bpStatus,
        trend: bpTrend,
        messageEn: bpStatus === "Normal" ? bpTrend === "improving" ? "Improving nicely and within healthy range." : "Blood pressure is in a healthy normal range." : bpStatus === "Watch" ? "Slightly outside ideal range \u2014 reduce salt and recheck." : "Elevated blood pressure \u2014 consider consulting a Cardiologist.",
        messageBn: bpStatus === "Normal" ? bpTrend === "improving" ? "\u09B0\u0995\u09CD\u09A4\u099A\u09BE\u09AA \u09AD\u09BE\u09B2\u09CB\u09B0 \u09A6\u09BF\u0995\u09C7 \u09AF\u09BE\u099A\u09CD\u099B\u09C7 \u098F\u09AC\u0982 \u09B8\u09CD\u09AC\u09BE\u09AD\u09BE\u09AC\u09BF\u0995 \u09B8\u09C0\u09AE\u09BE\u09AF\u09BC \u0986\u099B\u09C7\u0964" : "\u09B0\u0995\u09CD\u09A4\u099A\u09BE\u09AA \u09B8\u09AE\u09CD\u09AA\u09C2\u09B0\u09CD\u09A3 \u09B8\u09CD\u09AC\u09BE\u09AD\u09BE\u09AC\u09BF\u0995 \u0986\u099B\u09C7\u0964" : bpStatus === "Watch" ? "\u09B8\u09CD\u09AC\u09BE\u09AD\u09BE\u09AC\u09BF\u0995\u09C7\u09B0 \u099A\u09C7\u09AF\u09BC\u09C7 \u09B8\u09BE\u09AE\u09BE\u09A8\u09CD\u09AF \u09AC\u09C7\u09B6\u09BF \u2014 \u09B2\u09AC\u09A3 \u0995\u09AE \u0996\u09BE\u09A8 \u098F\u09AC\u0982 \u09AA\u09C1\u09A8\u09B0\u09BE\u09AF\u09BC \u09AE\u09BE\u09AA\u09C1\u09A8\u0964" : "\u09B0\u0995\u09CD\u09A4\u099A\u09BE\u09AA \u09AC\u09C7\u09B6\u09BF \u2014 \u09A6\u09CD\u09B0\u09C1\u09A4 \u0995\u09BE\u09B0\u09CD\u09A1\u09BF\u0993\u09B2\u099C\u09BF\u09B8\u09CD\u099F \u09A6\u09C7\u0996\u09BE\u09A8\u09CB\u09B0 \u09AA\u09B0\u09BE\u09AE\u09B0\u09CD\u09B6 \u09A6\u09C7\u0993\u09AF\u09BC\u09BE \u09B9\u099A\u09CD\u099B\u09C7\u0964"
      },
      {
        key: "hr",
        label: "Heart Rate",
        value: String(reading.heartRate),
        unit: "bpm",
        status: hrStatus,
        trend: hrTrend,
        messageEn: hrStatus === "Normal" ? "Resting heart rate looks healthy and steady." : hrStatus === "Watch" ? "Mild variation from ideal resting pulse \u2014 hydrate and rest." : "Unusual resting heart rate \u2014 consult a physician promptly.",
        messageBn: hrStatus === "Normal" ? "\u09B9\u09C3\u09A6\u09B8\u09CD\u09AA\u09A8\u09CD\u09A6\u09A8 \u09B8\u09CD\u09AC\u09BE\u09AD\u09BE\u09AC\u09BF\u0995 \u0993 \u09B8\u09CD\u09A5\u09BF\u09A4\u09BF\u09B6\u09C0\u09B2 \u0986\u099B\u09C7\u0964" : hrStatus === "Watch" ? "\u09B9\u09C3\u09A6\u09B8\u09CD\u09AA\u09A8\u09CD\u09A6\u09A8\u09C7 \u0995\u09BF\u099B\u09C1\u099F\u09BE \u09A4\u09BE\u09B0\u09A4\u09AE\u09CD\u09AF \u0986\u099B\u09C7 \u2014 \u09AC\u09BF\u09B6\u09CD\u09B0\u09BE\u09AE \u09A8\u09BF\u09A8 \u0993 \u09AA\u09BE\u09A8\u09BF \u09AA\u09BE\u09A8 \u0995\u09B0\u09C1\u09A8\u0964" : "\u09B9\u09C3\u09A6\u09B8\u09CD\u09AA\u09A8\u09CD\u09A6\u09A8 \u0985\u09B8\u09CD\u09AC\u09BE\u09AD\u09BE\u09AC\u09BF\u0995 \u2014 \u09A1\u09BE\u0995\u09CD\u09A4\u09BE\u09B0\u09C7\u09B0 \u09B8\u09BE\u09A5\u09C7 \u09AA\u09B0\u09BE\u09AE\u09B0\u09CD\u09B6 \u0995\u09B0\u09C1\u09A8\u0964"
      },
      {
        key: "glucose",
        label: "Fasting Glucose",
        value: reading.fastingGlucose.toFixed(1),
        unit: "mmol/L",
        status: gluStatus,
        trend: gluTrend,
        messageEn: gluStatus === "Normal" ? gluTrend === "improving" ? "Fasting sugar is improving and well controlled." : "Blood sugar is well within normal range." : gluStatus === "Watch" ? "Borderline elevated \u2014 limit refined sugar and track daily." : "High/low fasting glucose \u2014 consult an Endocrinology specialist.",
        messageBn: gluStatus === "Normal" ? gluTrend === "improving" ? "\u09B0\u0995\u09CD\u09A4\u09C7\u09B0 \u09B6\u09B0\u09CD\u0995\u09B0\u09BE \u09AD\u09BE\u09B2\u09CB\u09B0 \u09A6\u09BF\u0995\u09C7 \u09AF\u09BE\u099A\u09CD\u099B\u09C7 \u0993 \u09A8\u09BF\u09AF\u09BC\u09A8\u09CD\u09A4\u09CD\u09B0\u09A3\u09C7 \u0986\u099B\u09C7\u0964" : "\u0996\u09BE\u09B2\u09BF \u09AA\u09C7\u099F\u09C7 \u09B8\u09C1\u0997\u09BE\u09B0 \u09B8\u09CD\u09AC\u09BE\u09AD\u09BE\u09AC\u09BF\u0995 \u0986\u099B\u09C7\u0964" : gluStatus === "Watch" ? "\u09B8\u09C1\u0997\u09BE\u09B0 \u0995\u09BF\u099B\u09C1\u099F\u09BE \u09AC\u09C7\u09B6\u09BF \u2014 \u09AE\u09BF\u09B7\u09CD\u099F\u09BF \u0993 \u09AD\u09BE\u09A4-\u09B0\u09C1\u099F\u09BF\u09B0 \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3 \u09A8\u09BF\u09AF\u09BC\u09A8\u09CD\u09A4\u09CD\u09B0\u09A3 \u0995\u09B0\u09C1\u09A8\u0964" : "\u09B8\u09C1\u0997\u09BE\u09B0 \u099D\u09C1\u0981\u0995\u09BF\u09AA\u09C2\u09B0\u09CD\u09A3 \u09AE\u09BE\u09A4\u09CD\u09B0\u09BE\u09AF\u09BC \u2014 \u09A1\u09BE\u09AF\u09BC\u09BE\u09AC\u09C7\u099F\u09BF\u09B8 \u09AC\u09BF\u09B6\u09C7\u09B7\u099C\u09CD\u099E \u09A6\u09C7\u0996\u09BE\u09A8\u0964"
      },
      {
        key: "bmi",
        label: "Body Mass Index",
        value: reading.bmi.toFixed(1),
        unit: "kg/m\xB2",
        status: bmiStatus,
        trend: bmiTrend,
        messageEn: bmiStatus === "Normal" ? "Healthy BMI range \u2014 keep up balanced meals and movement." : bmiStatus === "Watch" ? "Slightly above or below ideal weight \u2014 adjust diet & walking." : "Outside healthy weight range \u2014 plan a personalized review.",
        messageBn: bmiStatus === "Normal" ? "\u0993\u099C\u09A8 \u0993 BMI \u09B8\u09CD\u09AC\u09BE\u09AD\u09BE\u09AC\u09BF\u0995 \u0986\u099B\u09C7 \u2014 \u098F\u0987 \u0985\u09AD\u09CD\u09AF\u09BE\u09B8 \u09AC\u099C\u09BE\u09AF\u09BC \u09B0\u09BE\u0996\u09C1\u09A8\u0964" : bmiStatus === "Watch" ? "\u0986\u09A6\u09B0\u09CD\u09B6 \u0993\u099C\u09A8\u09C7\u09B0 \u099A\u09C7\u09AF\u09BC\u09C7 \u0995\u09BF\u099B\u09C1\u099F\u09BE \u0995\u09AE \u09AC\u09BE \u09AC\u09C7\u09B6\u09BF \u2014 \u09B9\u09BE\u0981\u099F\u09BE \u0993 \u0996\u09BE\u09AC\u09BE\u09B0\u09C7 \u09A8\u099C\u09B0 \u09A6\u09BF\u09A8\u0964" : "BMI \u0985\u09B8\u09CD\u09AC\u09BE\u09AD\u09BE\u09AC\u09BF\u0995 \u09B8\u09C0\u09AE\u09BE\u09AF\u09BC \u2014 \u09A1\u09BE\u0995\u09CD\u09A4\u09BE\u09B0\u09C7\u09B0 \u09AA\u09B0\u09BE\u09AE\u09B0\u09CD\u09B6 \u09A8\u09BF\u09AF\u09BC\u09C7 \u09A1\u09BE\u09AF\u09BC\u09C7\u099F \u09AA\u09CD\u09B2\u09CD\u09AF\u09BE\u09A8 \u0995\u09B0\u09C1\u09A8\u0964"
      }
    ];
    const hasElevated = metrics.some((m) => m.status === "Elevated");
    const worseningCount = metrics.filter((m) => m.trend === "worsening").length;
    const improvingCount = metrics.filter((m) => m.trend === "improving").length;
    const overall = hasElevated || worseningCount >= 2 ? "needs-attention" : improvingCount > 0 && worseningCount === 0 ? "improving" : "stable";
    const recommendedDepartmentId = bpStatus === "Elevated" || hrStatus === "Elevated" ? "cardiology" : gluStatus === "Elevated" || bmiStatus === "Elevated" ? "endocrinology" : "general-medicine";
    const summaryEn = overall === "needs-attention" ? "One or more readings need medical attention or are trending worse. Review the notes below and consider booking a specialist checkup." : overall === "improving" ? "Great progress! Your latest vitals are trending better compared to your previous log and look encouraging." : "Your vital signs look stable and mostly within healthy reference ranges. Keep tracking daily.";
    const summaryBn = overall === "needs-attention" ? "\u0986\u09AA\u09A8\u09BE\u09B0 \u098F\u0995 \u09AC\u09BE \u098F\u0995\u09BE\u09A7\u09BF\u0995 \u09B0\u09BF\u09A1\u09BF\u0982 \u0996\u09BE\u09B0\u09BE\u09AA\u09C7\u09B0 \u09A6\u09BF\u0995\u09C7 \u09AF\u09BE\u099A\u09CD\u099B\u09C7 \u09AC\u09BE \u09B8\u09CD\u09AC\u09BE\u09AD\u09BE\u09AC\u09BF\u0995\u09C7\u09B0 \u099A\u09C7\u09AF\u09BC\u09C7 \u09AC\u09C7\u09B6\u09BF\u0964 \u09A8\u09BF\u099A\u09C7\u09B0 \u09AC\u09BF\u09B6\u09CD\u09B2\u09C7\u09B7\u09A3 \u09A6\u09C7\u0996\u09C7 \u09AA\u09CD\u09B0\u09AF\u09BC\u09CB\u099C\u09A8\u09C7 \u09AC\u09BF\u09B6\u09C7\u09B7\u099C\u09CD\u099E \u09A1\u09BE\u0995\u09CD\u09A4\u09BE\u09B0 \u09A6\u09C7\u0996\u09BE\u09A8\u0964" : overall === "improving" ? "\u09A6\u09BE\u09B0\u09C1\u09A3 \u0989\u09A8\u09CD\u09A8\u09A4\u09BF! \u0986\u0997\u09C7\u09B0 \u09A4\u09C1\u09B2\u09A8\u09BE\u09AF\u09BC \u0986\u09AA\u09A8\u09BE\u09B0 \u09B9\u09C7\u09B2\u09A5 \u09B0\u09BF\u09A1\u09BF\u0982\u0997\u09C1\u09B2\u09CB \u09AD\u09BE\u09B2\u09CB\u09B0 \u09A6\u09BF\u0995\u09C7 \u09AF\u09BE\u099A\u09CD\u099B\u09C7\u0964" : "\u0986\u09AA\u09A8\u09BE\u09B0 \u09B0\u0995\u09CD\u09A4\u099A\u09BE\u09AA, \u09B9\u09C3\u09A6\u09B8\u09CD\u09AA\u09A8\u09CD\u09A6\u09A8, \u09B8\u09C1\u0997\u09BE\u09B0 \u0993 BMI \u09B8\u09CD\u09A5\u09BF\u09A4\u09BF\u09B6\u09C0\u09B2 \u0993 \u09AD\u09BE\u09B2\u09CB \u0985\u09AC\u09B8\u09CD\u09A5\u09BE\u09AF\u09BC \u0986\u099B\u09C7\u0964 \u09A8\u09BF\u09AF\u09BC\u09AE\u09BF\u09A4 \u0986\u09AA\u09A1\u09C7\u099F \u09B0\u09BE\u0996\u09C1\u09A8\u0964";
    return {
      reading,
      previous,
      overall,
      summaryEn,
      summaryBn,
      recommendedDepartmentId,
      metrics
    };
  }
  app.get("/api/vitals", requireAuth, (req, res) => {
    const db = getDb();
    const list = db.vitals.filter((v) => v.patientId === req.user.sub).sort((a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt));
    const latest = list[0] ?? null;
    const previous = list[1] ?? null;
    res.json({
      items: list.slice(0, 20),
      analysis: latest ? evaluateVitals(latest, previous) : null
    });
  });
  app.post("/api/vitals", requireRole("patient"), (req, res) => {
    const db = getDb();
    const systolic = Number(req.body?.systolic);
    const diastolic = Number(req.body?.diastolic);
    const heartRate = Number(req.body?.heartRate);
    const fastingGlucose = Number(req.body?.fastingGlucose);
    const heightCm = Number(req.body?.heightCm);
    const weightKg = Number(req.body?.weightKg);
    if (!Number.isFinite(systolic) || systolic < 60 || systolic > 260 || !Number.isFinite(diastolic) || diastolic < 35 || diastolic > 160 || !Number.isFinite(heartRate) || heartRate < 30 || heartRate > 220 || !Number.isFinite(fastingGlucose) || fastingGlucose < 1.5 || fastingGlucose > 35 || !Number.isFinite(heightCm) || heightCm < 80 || heightCm > 240 || !Number.isFinite(weightKg) || weightKg < 10 || weightKg > 300) {
      res.status(400).json({ error: "Please enter valid clinical ranges for all vital measurements." });
      return;
    }
    const heightM = heightCm / 100;
    const bmi = Number((weightKg / (heightM * heightM)).toFixed(1));
    const prevList = db.vitals.filter((v) => v.patientId === req.user.sub).sort((a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt));
    const previous = prevList[0] ?? null;
    const reading = {
      id: createId("vit"),
      patientId: req.user.sub,
      systolic: Math.round(systolic),
      diastolic: Math.round(diastolic),
      heartRate: Math.round(heartRate),
      fastingGlucose: Number(fastingGlucose.toFixed(1)),
      heightCm: Math.round(heightCm),
      weightKg: Number(weightKg.toFixed(1)),
      bmi,
      recordedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    db.vitals.unshift(reading);
    saveDb();
    emitDataChange("vitals", "New vitals reading saved");
    res.status(201).json(evaluateVitals(reading, previous));
  });
  app.get("/api/whatsapp/logs", requireAuth, (req, res) => {
    const db = getDb();
    const list = db.whatsappLogs.filter((w) => w.patientId === req.user.sub).slice(0, 30);
    res.json({ items: list });
  });
  app.post("/api/whatsapp/logs", requireRole("patient"), (req, res) => {
    const db = getDb();
    const user = db.users.find((u) => u.id === req.user.sub);
    const categoryRaw = sanitizeString(req.body?.category, 30);
    const category = ["appointment", "medicine", "payment-reminder", "followup-reminder"].includes(categoryRaw) ? categoryRaw : "medicine";
    const message = sanitizeString(req.body?.message, 1500);
    const phone = sanitizeString(req.body?.phone, 40) || user?.phone || "";
    if (!message) {
      res.status(400).json({ error: "Message content is required." });
      return;
    }
    const item = {
      id: createId("wa"),
      patientId: req.user.sub,
      phone,
      category,
      message,
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    db.whatsappLogs.unshift(item);
    saveDb();
    emitDataChange("whatsapp", "WhatsApp alert logged");
    res.status(201).json({ item });
  });
  const enrichReminder = (r) => {
    const today = /* @__PURE__ */ new Date();
    today.setHours(0, 0, 0, 0);
    const target = /* @__PURE__ */ new Date(`${r.targetDate}T00:00:00`);
    const daysLeft = Number.isNaN(target.getTime()) ? 999 : Math.ceil((target.getTime() - today.getTime()) / 864e5);
    const isDueSoon = daysLeft >= -1 && daysLeft <= r.remindBeforeDays;
    return { ...r, daysLeft, isDueSoon };
  };
  const buildReminderAlertText = (patientName, r) => {
    const niceDate = (/* @__PURE__ */ new Date(`${r.targetDate}T12:00:00`)).toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric"
    });
    const noteLine = r.note ? `
Note: ${r.note}` : "";
    return `MediNova Doctor Visit Reminder
Hi ${patientName}, your planned visit is coming up soon!

Doctor: ${r.doctorName} (${r.specialty})
Hospital: ${r.hospital}, ${r.city}
Target Date: ${niceDate}${noteLine}

Open MediNova to confirm your appointment slot.`;
  };
  app.get("/api/reminders", requireRole("patient"), (req, res) => {
    const db = getDb();
    const list = db.reminders.filter((r) => r.patientId === req.user.sub).sort((a, b) => a.targetDate.localeCompare(b.targetDate)).map((r) => enrichReminder(r));
    res.json({ items: list });
  });
  app.post("/api/reminders", requireRole("patient"), (req, res) => {
    const db = getDb();
    const user = db.users.find((u) => u.id === req.user.sub);
    const doctorId = sanitizeString(req.body?.doctorId, 80);
    const targetDate = sanitizeString(req.body?.targetDate, 20);
    const remindBeforeDays = Math.min(30, Math.max(0, Number(req.body?.remindBeforeDays ?? 3)));
    const note = sanitizeString(req.body?.note, 300);
    const sendWhatsapp = req.body?.sendWhatsapp !== false;
    const sendEmail = req.body?.sendEmail !== false;
    if (!doctorId) {
      res.status(400).json({ error: "Please select a doctor for the reminder." });
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
      res.status(400).json({ error: "Please choose a valid target date." });
      return;
    }
    const doctor = db.doctors.find((d) => d.id === doctorId);
    if (!doctor) {
      res.status(404).json({ error: "Selected doctor was not found." });
      return;
    }
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const reminder = {
      id: createId("rem"),
      patientId: req.user.sub,
      doctorId: doctor.id,
      doctorName: doctor.name,
      specialty: doctor.specialty,
      hospital: doctor.hospital,
      city: doctor.city,
      targetDate,
      remindBeforeDays,
      note: note || void 0,
      sendWhatsapp,
      sendEmail,
      createdAt: nowIso,
      lastWhatsappSentAt: void 0,
      lastEmailSentAt: void 0
    };
    const enriched = enrichReminder(reminder);
    if (enriched.isDueSoon && user) {
      const alertText = buildReminderAlertText(user.name, reminder);
      if (sendWhatsapp) {
        reminder.lastWhatsappSentAt = nowIso;
        db.whatsappLogs.unshift({
          id: createId("wa"),
          patientId: user.id,
          phone: user.phone || "",
          category: "followup-reminder",
          message: alertText,
          createdAt: nowIso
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
  app.delete("/api/reminders/:id", requireRole("patient"), (req, res) => {
    const db = getDb();
    const id = sanitizeString(req.params.id, 80);
    const idx = db.reminders.findIndex((r) => r.id === id && r.patientId === req.user.sub);
    if (idx === -1) {
      res.status(404).json({ error: "Reminder not found." });
      return;
    }
    db.reminders.splice(idx, 1);
    saveDb();
    res.json({ deleted: true });
  });
  app.post("/api/reminders/:id/send", requireRole("patient"), (req, res) => {
    const db = getDb();
    const user = db.users.find((u) => u.id === req.user.sub);
    const id = sanitizeString(req.params.id, 80);
    const reminder = db.reminders.find((r) => r.id === id && r.patientId === req.user.sub);
    if (!reminder || !user) {
      res.status(404).json({ error: "Reminder not found." });
      return;
    }
    const channelRaw = sanitizeString(req.body?.channel, 20);
    const channel = channelRaw === "email" ? "email" : "whatsapp";
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const message = buildReminderAlertText(user.name, reminder);
    if (channel === "whatsapp") {
      reminder.lastWhatsappSentAt = nowIso;
      db.whatsappLogs.unshift({
        id: createId("wa"),
        patientId: user.id,
        phone: user.phone || "",
        category: "followup-reminder",
        message,
        createdAt: nowIso
      });
    } else {
      reminder.lastEmailSentAt = nowIso;
    }
    saveDb();
    res.json({
      item: enrichReminder(reminder),
      message,
      phone: user.phone || "",
      email: user.email || "",
      subject: `MediNova Visit Reminder: ${reminder.doctorName} (${reminder.targetDate})`
    });
  });
  app.get("/api/analytics/operator", requireRole("doctor", "admin"), (req, res) => {
    const requestedDoctorId = req.user.role === "admin" ? sanitizeString(req.query.doctorId, 80) || void 0 : req.user.doctorId || getDb().doctors[0]?.id;
    res.json(aggregateOperatorAnalytics(requestedDoctorId));
  });
  app.get("/api/admin/analytics", requireRole("admin"), (_req, res) => {
    res.json(aggregateAdminAnalytics());
  });
  app.get("/api/admin/applications", requireRole("admin"), (_req, res) => {
    res.json({ items: getDb().applications });
  });
  app.patch("/api/admin/applications/:id", requireRole("admin"), (req, res) => {
    const db = getDb();
    const appItem = db.applications.find((a) => a.id === req.params.id);
    if (!appItem) {
      res.status(404).json({ error: "Application not found." });
      return;
    }
    const status = sanitizeString(req.body?.status, 20);
    if (status !== "Approved" && status !== "Rejected") {
      res.status(400).json({ error: "Status must be Approved or Rejected." });
      return;
    }
    appItem.status = status;
    if (status === "Approved") {
      const linkedUser = db.users.find(
        (u) => u.role === "doctor" && Boolean(appItem.bmdcReg) && u.bmdcReg?.toLowerCase() === appItem.bmdcReg.toLowerCase()
      );
      const existingDoc = db.doctors.find((d) => d.bmdcReg === appItem.bmdcReg);
      if (existingDoc) {
        existingDoc.verified = true;
        existingDoc.suspended = false;
        if (linkedUser && linkedUser.doctorId !== existingDoc.id) {
          linkedUser.doctorId = existingDoc.id;
        }
      } else {
        const deptId = appItem.specialty.toLowerCase().replace(/\s+/g, "-");
        const newDocId = linkedUser?.doctorId || createId("dr");
        db.doctors.push({
          id: newDocId,
          name: appItem.name,
          credentials: "MBBS, Verified Specialist",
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
          avatar: linkedUser?.avatar || "/images/doctor_tanvir_ahmed_1797662432290.jpg",
          languages: ["Bangla", "English"],
          modes: ["Online Video", "In-Person"],
          nextAvailable: "Tomorrow, 5:00 PM",
          about: `Verified specialist practicing at ${appItem.hospital}, ${appItem.city}.`,
          bmdcReg: appItem.bmdcReg,
          verified: true,
          suspended: false,
          slots: [
            {
              id: createId("slot"),
              day: "Tomorrow",
              date: "20 Dec 2026",
              time: "5:00 PM",
              mode: "Online Video",
              available: true
            }
          ]
        });
        if (linkedUser) {
          linkedUser.doctorId = newDocId;
        }
      }
    }
    saveDb();
    emitDataChange(["applications", "doctors", "departments"], "Application updated");
    res.json({ application: appItem });
  });
  app.post("/api/admin/doctors", requireRole("admin"), (req, res) => {
    const db = getDb();
    const name = sanitizeString(req.body?.name, 100);
    const specialty = sanitizeString(req.body?.specialty, 80);
    const departmentId = sanitizeString(req.body?.departmentId, 80) || specialty.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const hospital = sanitizeString(req.body?.hospital, 140) || "MediNova Partner Clinic";
    const city = sanitizeString(req.body?.city, 60) || "Dhaka";
    const bmdcReg = sanitizeString(req.body?.bmdcReg, 40) || `A-${Math.floor(4e4 + Math.random() * 3e4)}`;
    const fee = Math.max(200, Number(req.body?.fee) || 1200);
    const experienceYears = Math.max(1, Number(req.body?.experienceYears) || 6);
    const credentials = sanitizeString(req.body?.credentials, 120) || "MBBS, Verified Specialist";
    if (!name || !specialty) {
      res.status(400).json({ error: "Doctor name and specialty are required." });
      return;
    }
    const newDoctor = {
      id: createId("dr"),
      name: name.startsWith("Dr.") ? name : `Dr. ${name}`,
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
      avatar: "/images/doctor_tanvir_ahmed_1797662432290.jpg",
      languages: ["Bangla", "English"],
      modes: ["Online Video", "In-Person"],
      nextAvailable: "Today, 5:00 PM",
      about: `${specialty} specialist practicing at ${hospital}, ${city}.`,
      bmdcReg,
      verified: true,
      suspended: false,
      slots: [
        {
          id: createId("slot"),
          day: "Today",
          date: "19 Dec",
          time: "5:00 PM",
          mode: "Online Video",
          available: true
        },
        {
          id: createId("slot"),
          day: "Tomorrow",
          date: "20 Dec",
          time: "11:00 AM",
          mode: "In-Person",
          available: true
        }
      ]
    };
    db.doctors.unshift(newDoctor);
    saveDb();
    emitDataChange(["doctors", "departments"], "Specialist added");
    res.status(201).json({ doctor: newDoctor });
  });
  app.patch("/api/admin/doctors/:id", requireRole("admin"), (req, res) => {
    const db = getDb();
    const doc = db.doctors.find((d) => d.id === req.params.id);
    if (!doc) {
      res.status(404).json({ error: "Doctor not found." });
      return;
    }
    if (typeof req.body?.verified === "boolean") doc.verified = req.body.verified;
    if (typeof req.body?.suspended === "boolean") doc.suspended = req.body.suspended;
    if (typeof req.body?.fee === "number" && req.body.fee >= 100 && req.body.fee <= 5e4) {
      doc.fee = req.body.fee;
    }
    if (typeof req.body?.hospital === "string" && req.body.hospital.trim()) {
      doc.hospital = sanitizeString(req.body.hospital, 140);
    }
    saveDb();
    emitDataChange(["doctors", "departments"], "Specialist updated");
    res.json({ doctor: doc });
  });
  app.post("/api/admin/departments", requireRole("admin"), (req, res) => {
    const db = getDb();
    const name = sanitizeString(req.body?.name, 80);
    const description = sanitizeString(req.body?.description, 320);
    const feeRange = sanitizeString(req.body?.feeRange, 50) || "\u09F3800 \u2013 \u09F31,500";
    const avgWait = sanitizeString(req.body?.avgWait, 30) || "15 mins";
    const rawIcon = sanitizeString(req.body?.iconKey, 30) || "general";
    const validIcons = [
      "cardiology",
      "dermatology",
      "general",
      "neurology",
      "orthopedics",
      "pediatrics",
      "gynecology",
      "psychiatry",
      "ent",
      "ophthalmology",
      "gastroenterology",
      "endocrinology"
    ];
    const iconKey = validIcons.includes(rawIcon) ? rawIcon : "general";
    if (!name || !description) {
      res.status(400).json({ error: "Department name and description are required." });
      return;
    }
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    if (db.departments.some((d) => d.id === id)) {
      res.status(409).json({ error: "A department with this name already exists." });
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
      commonConditions: String(req.body?.commonConditions || "").split(",").map((c) => c.trim()).filter(Boolean).slice(0, 6)
    };
    db.departments.push(dept);
    saveDb();
    emitDataChange("departments", "Department added");
    res.status(201).json({ department: dept });
  });
  app.patch("/api/admin/departments/:id", requireRole("admin"), (req, res) => {
    const db = getDb();
    const dept = db.departments.find((d) => d.id === req.params.id);
    if (!dept) {
      res.status(404).json({ error: "Department not found." });
      return;
    }
    const nextName = sanitizeString(req.body?.name, 80);
    const nextDesc = sanitizeString(req.body?.description, 320);
    if (nextName && nextName !== dept.name) {
      if (db.departments.some((d) => d.id !== dept.id && d.name.toLowerCase() === nextName.toLowerCase())) {
        res.status(409).json({ error: "A department with this name already exists." });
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
    if (req.body?.feeRange !== void 0) {
      const fr = sanitizeString(req.body.feeRange, 50);
      if (fr) dept.feeRange = fr;
    }
    if (req.body?.avgWait !== void 0) {
      const aw = sanitizeString(req.body.avgWait, 30);
      if (aw) dept.avgWait = aw;
    }
    if (req.body?.status === "Active" || req.body?.status === "Inactive") {
      dept.status = req.body.status;
    }
    saveDb();
    emitDataChange(["departments", "doctors"], "Department updated");
    res.json({ department: dept });
  });
  app.delete("/api/admin/departments/:id", requireRole("admin"), (req, res) => {
    const db = getDb();
    const dept = db.departments.find((d) => d.id === req.params.id);
    if (!dept) {
      res.status(404).json({ error: "Department not found." });
      return;
    }
    const assigned = db.doctors.some((d) => d.departmentId === dept.id || d.specialty === dept.name);
    if (assigned) {
      res.status(409).json({ error: "Reassign specialists before deleting this department." });
      return;
    }
    db.departments = db.departments.filter((d) => d.id !== dept.id);
    saveDb();
    emitDataChange("departments", "Department deleted");
    res.json({ deleted: dept.id });
  });
  app.get("/api/admin/users", requireRole("admin"), (_req, res) => {
    res.json({ items: getDb().users.map(toPublicUser) });
  });
  app.patch("/api/admin/users/:id/role", requireRole("admin"), (req, res) => {
    const db = getDb();
    const target = db.users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: "User not found." });
      return;
    }
    const nextRole = sanitizeString(req.body?.role, 20);
    if (!["patient", "doctor", "admin"].includes(nextRole)) {
      res.status(400).json({ error: "Invalid role." });
      return;
    }
    target.role = nextRole;
    saveDb();
    emitDataChange("users", "User role updated");
    res.json({ user: toPublicUser(target) });
  });
  app.get("/api/admin/tickets", requireRole("admin"), (_req, res) => {
    res.json({ items: getDb().tickets });
  });
  app.patch("/api/admin/tickets/:id", requireRole("admin"), (req, res) => {
    const db = getDb();
    const ticket = db.tickets.find((t) => t.id === req.params.id);
    if (!ticket) {
      res.status(404).json({ error: "Ticket not found." });
      return;
    }
    ticket.status = req.body?.status === "Resolved" ? "Resolved" : "Open";
    saveDb();
    emitDataChange("tickets", "Support ticket updated");
    res.json({ ticket });
  });
  app.post("/api/ai/guide", async (req, res) => {
    sweepExpiredAppointments();
    const db = getDb();
    const rawMsg = sanitizeString(req.body?.message, 1500);
    if (!rawMsg) {
      res.status(400).json({ error: "Please say or type a message." });
      return;
    }
    const requestedLang = sanitizeString(req.body?.lang, 16).toLowerCase();
    const fallbackLang = requestedLang === "bn" || requestedLang === "en" ? requestedLang : "en";
    const lower = rawMsg.toLowerCase();
    const lang = detectMessageLanguage(rawMsg, fallbackLang);
    const t = (bn, en) => lang === "bn" ? bn : en;
    const authUser = getOptionalUser(req);
    const patient = authUser ? db.users.find((u) => u.id === authUser.sub) : null;
    const rawDraft = req.body?.draft && typeof req.body.draft === "object" ? req.body.draft : {};
    const draft = {
      active: Boolean(rawDraft.active),
      city: sanitizeString(rawDraft.city, 60) || void 0,
      departmentId: sanitizeString(rawDraft.departmentId, 60) || void 0,
      doctorId: sanitizeString(rawDraft.doctorId, 80) || void 0,
      mode: rawDraft.mode === "Online Video" || rawDraft.mode === "In-Person" ? rawDraft.mode : void 0,
      date: sanitizeString(rawDraft.date, 40) || void 0,
      time: sanitizeString(rawDraft.time, 30) || void 0,
      reason: sanitizeString(rawDraft.reason, 300) || void 0
    };
    const cityList = [
      "Dhaka",
      "Chattogram",
      "Sylhet",
      "Rajshahi",
      "Khulna",
      "Barishal",
      "Rangpur",
      "Mymensingh",
      "Cumilla",
      "Gazipur",
      "Narayanganj",
      "Cox's Bazar"
    ];
    const cityAliases = {
      \u09A2\u09BE\u0995\u09BE: "Dhaka",
      dhaka: "Dhaka",
      \u099A\u099F\u09CD\u099F\u0997\u09CD\u09B0\u09BE\u09AE: "Chattogram",
      chittagong: "Chattogram",
      chattogram: "Chattogram",
      \u09B8\u09BF\u09B2\u09C7\u099F: "Sylhet",
      sylhet: "Sylhet",
      \u09B0\u09BE\u099C\u09B6\u09BE\u09B9\u09C0: "Rajshahi",
      rajshahi: "Rajshahi",
      \u0996\u09C1\u09B2\u09A8\u09BE: "Khulna",
      khulna: "Khulna",
      \u09AC\u09B0\u09BF\u09B6\u09BE\u09B2: "Barishal",
      barisal: "Barishal",
      barishal: "Barishal",
      \u09B0\u0982\u09AA\u09C1\u09B0: "Rangpur",
      rangpur: "Rangpur",
      \u09AE\u09AF\u09BC\u09AE\u09A8\u09B8\u09BF\u0982\u09B9: "Mymensingh",
      mymensingh: "Mymensingh",
      \u0995\u09C1\u09AE\u09BF\u09B2\u09CD\u09B2\u09BE: "Cumilla",
      comilla: "Cumilla",
      cumilla: "Cumilla",
      \u0997\u09BE\u099C\u09C0\u09AA\u09C1\u09B0: "Gazipur",
      gazipur: "Gazipur",
      \u09A8\u09BE\u09B0\u09BE\u09AF\u09BC\u09A3\u0997\u099E\u09CD\u099C: "Narayanganj",
      narayanganj: "Narayanganj",
      \u0995\u0995\u09CD\u09B8\u09AC\u09BE\u099C\u09BE\u09B0: "Cox's Bazar",
      "cox's bazar": "Cox's Bazar",
      coxsbazar: "Cox's Bazar"
    };
    const detectedCity = Object.entries(cityAliases).find(
      ([alias]) => lower.includes(alias.toLowerCase())
    )?.[1];
    if (detectedCity) draft.city = detectedCity;
    const deptRules = [
      {
        id: "cardiology",
        name: "Cardiology",
        bn: "\u0995\u09BE\u09B0\u09CD\u09A1\u09BF\u0993\u09B2\u099C\u09BF (\u09B9\u09C3\u09A6\u09B0\u09CB\u0997)",
        keywords: ["chest", "heart", "bp", "blood pressure", "hypertension", "heartbeat", "palpitation", "cholesterol", "buk", "buke", "\u09AC\u09C1\u0995", "\u09B9\u09BE\u09B0\u09CD\u099F", "\u09B0\u0995\u09CD\u09A4\u099A\u09BE\u09AA", "\u09AA\u09CD\u09B0\u09C7\u09B8\u09BE\u09B0", "\u09AC\u09C1\u0995 \u09A7\u09A1\u09BC\u09AB\u09A1\u09BC"],
        urgency: "Prompt (24\u201348h)",
        adviceEn: "Heart-related concerns like chest tightness, high blood pressure, or palpitations should be evaluated promptly by a Cardiologist. Rest quietly and avoid heavy exertion until checked.",
        adviceBn: "\u09AC\u09C1\u0995\u09C7 \u09AC\u09CD\u09AF\u09A5\u09BE/\u099A\u09BE\u09AA, \u0989\u099A\u09CD\u099A \u09B0\u0995\u09CD\u09A4\u099A\u09BE\u09AA \u09AC\u09BE \u09AC\u09C1\u0995 \u09A7\u09A1\u09BC\u09AB\u09A1\u09BC\u09C7\u09B0 \u09B8\u09AE\u09B8\u09CD\u09AF\u09BE \u09B9\u09B2\u09C7 \u09A6\u09CD\u09B0\u09C1\u09A4 \u098F\u0995\u099C\u09A8 \u0995\u09BE\u09B0\u09CD\u09A1\u09BF\u0993\u09B2\u099C\u09BF\u09B8\u09CD\u099F \u09A6\u09C7\u0996\u09BE\u09A8\u09CB \u099C\u09B0\u09C1\u09B0\u09BF\u0964 \u0986\u09AA\u09BE\u09A4\u09A4 \u09AC\u09BF\u09B6\u09CD\u09B0\u09BE\u09AE\u09C7 \u09A5\u09BE\u0995\u09C1\u09A8 \u098F\u09AC\u0982 \u09AD\u09BE\u09B0\u09C0 \u09AA\u09B0\u09BF\u09B6\u09CD\u09B0\u09AE \u098F\u09A1\u09BC\u09BF\u09AF\u09BC\u09C7 \u099A\u09B2\u09C1\u09A8\u0964",
        causesEn: ["Blood pressure fluctuation", "Stress or cardiac rhythm change", "Acid reflux mimicking chest discomfort", "Muscle strain"],
        causesBn: ["\u09B0\u0995\u09CD\u09A4\u099A\u09BE\u09AA\u09C7\u09B0 \u0993\u09A0\u09BE\u09A8\u09BE\u09AE\u09BE", "\u09AE\u09BE\u09A8\u09B8\u09BF\u0995 \u099A\u09BE\u09AA \u09AC\u09BE \u09B9\u09BE\u09B0\u09CD\u099F\u09AC\u09BF\u099F \u09AA\u09B0\u09BF\u09AC\u09B0\u09CD\u09A4\u09A8", "\u0997\u09CD\u09AF\u09BE\u09B8\u09CD\u099F\u09CD\u09B0\u09BF\u0995 \u09AC\u09BE \u098F\u09B8\u09BF\u09A1\u09BF\u099F\u09BF", "\u09AA\u09C7\u09B6\u09BF\u09B0 \u099F\u09BE\u09A8"],
        tipsEn: ["Sit calmly and check blood pressure twice", "Reduce salt and caffeine intake", "Keep a log of when discomfort starts and lasts"],
        tipsBn: ["\u09B6\u09BE\u09A8\u09CD\u09A4 \u09B9\u09AF\u09BC\u09C7 \u09AC\u09B8\u09C7 \u09B0\u0995\u09CD\u09A4\u099A\u09BE\u09AA \u09AE\u09BE\u09AA\u09C1\u09A8", "\u09B2\u09AC\u09A3 \u0993 \u0985\u09A4\u09BF\u09B0\u09BF\u0995\u09CD\u09A4 \u099A\u09BE/\u0995\u09AB\u09BF \u0995\u09AE\u09BE\u09A8", "\u0995\u0996\u09A8 \u0993 \u0995\u09A4\u0995\u09CD\u09B7\u09A3 \u09AC\u09CD\u09AF\u09A5\u09BE \u09B9\u099A\u09CD\u099B\u09C7 \u09B2\u09BF\u0996\u09C7 \u09B0\u09BE\u0996\u09C1\u09A8"],
        redFlagsEn: ["Pain spreading to left arm, jaw, or back", "Cold sweating or shortness of breath"],
        redFlagsBn: ["\u09AC\u09BE\u09AE \u09B9\u09BE\u09A4, \u099A\u09CB\u09AF\u09BC\u09BE\u09B2 \u09AC\u09BE \u09AA\u09BF\u09A0\u09C7 \u09AC\u09CD\u09AF\u09A5\u09BE \u099B\u09A1\u09BC\u09BE\u09A8\u09CB", "\u0998\u09BE\u09AE \u099D\u09B0\u09BE \u09AC\u09BE \u09B6\u09CD\u09AC\u09BE\u09B8\u0995\u09B7\u09CD\u099F \u09B9\u0993\u09AF\u09BC\u09BE"]
      },
      {
        id: "neurology",
        name: "Neurology",
        bn: "\u09A8\u09BF\u0989\u09B0\u09CB\u09B2\u099C\u09BF (\u09B8\u09CD\u09A8\u09BE\u09AF\u09BC\u09C1\u09B0\u09CB\u0997)",
        keywords: ["headache", "migraine", "dizzy", "vertigo", "nerve", "numb", "tingling", "seizure", "stroke", "memory", "matha", "\u09AE\u09BE\u09A5\u09BE", "\u09AE\u09BE\u0987\u0997\u09CD\u09B0\u09C7\u09A8", "\u09AE\u09BE\u09A5\u09BE \u0998\u09CB\u09B0\u09BE", "\u099D\u09BF\u09AE\u099D\u09BF\u09AE", "\u0985\u09AC\u09B6", "\u0996\u09BF\u0981\u099A\u09C1\u09A8\u09BF"],
        urgency: "Routine",
        adviceEn: "Recurring headaches, migraine, dizziness, or nerve tingling are best assessed by a Neurologist. Tracking duration, sleep, and hydration helps your doctor pinpoint the cause faster.",
        adviceBn: "\u09AC\u09BE\u09B0\u09AC\u09BE\u09B0 \u09AE\u09BE\u09A5\u09BE\u09AC\u09CD\u09AF\u09A5\u09BE, \u09AE\u09BE\u0987\u0997\u09CD\u09B0\u09C7\u09A8, \u09AE\u09BE\u09A5\u09BE \u0998\u09CB\u09B0\u09BE \u09AC\u09BE \u09B9\u09BE\u09A4-\u09AA\u09BE \u099D\u09BF\u09AE\u099D\u09BF\u09AE/\u0985\u09AC\u09B6 \u09B2\u09BE\u0997\u09B2\u09C7 \u09A8\u09BF\u0989\u09B0\u09CB\u09B2\u099C\u09BF\u09B8\u09CD\u099F \u09A6\u09C7\u0996\u09BE\u09A8\u09CB \u09B8\u09AC\u099A\u09C7\u09AF\u09BC\u09C7 \u09AD\u09BE\u09B2\u09CB\u0964 \u0998\u09C1\u09AE \u0993 \u09AA\u09BE\u09A8\u09BF\u09B6\u09C2\u09A8\u09CD\u09AF\u09A4\u09BE\u09B0 \u0985\u09AC\u09B8\u09CD\u09A5\u09BE \u09A8\u09CB\u099F \u0995\u09B0\u09C7 \u09B0\u09BE\u0996\u09C1\u09A8\u0964",
        causesEn: ["Migraine or tension headache", "Dehydration or irregular sleep", "Inner-ear vertigo", "Cervical nerve irritation"],
        causesBn: ["\u09AE\u09BE\u0987\u0997\u09CD\u09B0\u09C7\u09A8 \u09AC\u09BE \u099F\u09C7\u09A8\u09B6\u09A8 \u09B9\u09C7\u09A1\u09C7\u0995", "\u09AA\u09BE\u09A8\u09BF\u09B6\u09C2\u09A8\u09CD\u09AF\u09A4\u09BE \u09AC\u09BE \u0998\u09C1\u09AE\u09C7\u09B0 \u0985\u09A8\u09BF\u09AF\u09BC\u09AE", "\u09AD\u09BE\u09B0\u09CD\u099F\u09BF\u0997\u09CB", "\u0998\u09BE\u09A1\u09BC\u09C7\u09B0 \u09B8\u09CD\u09A8\u09BE\u09AF\u09BC\u09C1\u09B0 \u099A\u09BE\u09AA"],
        tipsEn: ["Drink plenty of water and rest in a quiet dim room", "Limit bright screen exposure", "Maintain regular meal and sleep times"],
        tipsBn: ["\u09AA\u09B0\u09CD\u09AF\u09BE\u09AA\u09CD\u09A4 \u09AA\u09BE\u09A8\u09BF \u09AA\u09BE\u09A8 \u0995\u09B0\u09C7 \u09B6\u09BE\u09A8\u09CD\u09A4, \u0995\u09AE \u0986\u09B2\u09CB\u09AF\u09C1\u0995\u09CD\u09A4 \u0998\u09B0\u09C7 \u09AC\u09BF\u09B6\u09CD\u09B0\u09BE\u09AE \u09A8\u09BF\u09A8", "\u09B8\u09CD\u0995\u09CD\u09B0\u09BF\u09A8 \u099F\u09BE\u0987\u09AE \u0995\u09AE\u09BE\u09A8", "\u09A8\u09BF\u09AF\u09BC\u09AE\u09BF\u09A4 \u0998\u09C1\u09AE \u0993 \u0996\u09BE\u09AC\u09BE\u09B0 \u09B8\u09AE\u09AF\u09BC \u09AC\u099C\u09BE\u09AF\u09BC \u09B0\u09BE\u0996\u09C1\u09A8"],
        redFlagsEn: ["Sudden worst headache of life", "Weakness on one side, slurred speech, or vision loss"],
        redFlagsBn: ["\u09B9\u09A0\u09BE\u09CE \u09A4\u09C0\u09AC\u09CD\u09B0 \u09AE\u09BE\u09A5\u09BE\u09AC\u09CD\u09AF\u09A5\u09BE", "\u09B6\u09B0\u09C0\u09B0\u09C7\u09B0 \u098F\u0995\u09AA\u09BE\u09B6 \u0985\u09AC\u09B6 \u09AC\u09BE \u0995\u09A5\u09BE \u099C\u09A1\u09BC\u09BF\u09AF\u09BC\u09C7 \u09AF\u09BE\u0993\u09AF\u09BC\u09BE"]
      },
      {
        id: "pediatrics",
        name: "Pediatrics",
        bn: "\u09AA\u09C7\u09A1\u09BF\u09AF\u09BC\u09BE\u099F\u09CD\u09B0\u09BF\u0995\u09CD\u09B8 (\u09B6\u09BF\u09B6\u09C1\u09B0\u09CB\u0997)",
        keywords: ["child", "baby", "kid", "infant", "newborn", "son", "daughter", "toddler", "vaccination", "baccha", "shishu", "\u09AC\u09BE\u099A\u09CD\u099A\u09BE", "\u09B6\u09BF\u09B6\u09C1", "\u09A8\u09AC\u099C\u09BE\u09A4\u0995", "\u09B8\u09A8\u09CD\u09A4\u09BE\u09A8", "\u099F\u09BF\u0995\u09BE"],
        urgency: "Prompt (24\u201348h)",
        adviceEn: "For infants and children, a Pediatrician can safely check symptoms, fever patterns, nutrition, and weight-appropriate care.",
        adviceBn: "\u09B6\u09BF\u09B6\u09C1 \u0993 \u09A8\u09AC\u099C\u09BE\u09A4\u0995\u09C7\u09B0 \u09AF\u09C7\u0995\u09CB\u09A8\u09CB \u09B8\u09AE\u09B8\u09CD\u09AF\u09BE, \u099C\u09CD\u09AC\u09B0, \u0995\u09BE\u09B6\u09BF \u09AC\u09BE \u09AA\u09C1\u09B7\u09CD\u099F\u09BF\u09B0 \u099C\u09A8\u09CD\u09AF \u09B6\u09BF\u09B6\u09C1 \u09AC\u09BF\u09B6\u09C7\u09B7\u099C\u09CD\u099E\u09C7\u09B0 (\u09AA\u09C7\u09A1\u09BF\u09AF\u09BC\u09BE\u099F\u09CD\u09B0\u09BF\u09B6\u09BF\u09AF\u09BC\u09BE\u09A8) \u09AA\u09B0\u09BE\u09AE\u09B0\u09CD\u09B6 \u09A8\u09C7\u0993\u09AF\u09BC\u09BE \u09A8\u09BF\u09B0\u09BE\u09AA\u09A6\u0964",
        causesEn: ["Viral upper respiratory infection", "Mild stomach bug or teething", "Seasonal allergy"],
        causesBn: ["\u09AD\u09BE\u0987\u09B0\u09BE\u09B2 \u099C\u09CD\u09AC\u09B0 \u09AC\u09BE \u09B8\u09B0\u09CD\u09A6\u09BF-\u0995\u09BE\u09B6\u09BF", "\u09AA\u09C7\u099F\u09C7\u09B0 \u09B8\u0982\u0995\u09CD\u09B0\u09AE\u09A3", "\u09B8\u09BF\u099C\u09A8\u09BE\u09B2 \u0985\u09CD\u09AF\u09BE\u09B2\u09BE\u09B0\u09CD\u099C\u09BF"],
        tipsEn: ["Keep the child hydrated with ORS or fluids", "Monitor temperature regularly", "Dress in light breathable cotton"],
        tipsBn: ["\u09AA\u09B0\u09CD\u09AF\u09BE\u09AA\u09CD\u09A4 \u09AA\u09BE\u09A8\u09BF/\u0993\u09B0\u09B8\u09CD\u09AF\u09BE\u09B2\u09BE\u0987\u09A8 \u0996\u09BE\u0993\u09AF\u09BC\u09BE\u09A8", "\u09A8\u09BF\u09AF\u09BC\u09AE\u09BF\u09A4 \u099C\u09CD\u09AC\u09B0 \u09AE\u09BE\u09AA\u09C1\u09A8", "\u09B9\u09BE\u09B2\u0995\u09BE \u09B8\u09C1\u09A4\u09BF \u0995\u09BE\u09AA\u09A1\u09BC \u09AA\u09B0\u09BE\u09A8"],
        redFlagsEn: ["High fever in an infant under 3 months", "Lethargy, fast breathing, or refusing fluids"],
        redFlagsBn: ["\u09E9 \u09AE\u09BE\u09B8\u09C7\u09B0 \u0995\u09AE \u09AC\u09AF\u09BC\u09B8\u09C0 \u09B6\u09BF\u09B6\u09C1\u09B0 \u099C\u09CD\u09AC\u09B0", "\u0985\u09A4\u09BF\u09B0\u09BF\u0995\u09CD\u09A4 \u099D\u09BF\u09AE\u09BE\u09A8\u09CB, \u09A6\u09CD\u09B0\u09C1\u09A4 \u09B6\u09CD\u09AC\u09BE\u09B8 \u09A8\u09C7\u0993\u09AF\u09BC\u09BE \u09AC\u09BE \u0996\u09BE\u09AC\u09BE\u09B0 \u09A8\u09BE \u0996\u09BE\u0993\u09AF\u09BC\u09BE"]
      },
      {
        id: "dermatology",
        name: "Dermatology",
        bn: "\u09A1\u09BE\u09B0\u09CD\u09AE\u09BE\u099F\u09CB\u09B2\u099C\u09BF (\u099A\u09B0\u09CD\u09AE\u09B0\u09CB\u0997)",
        keywords: ["skin", "rash", "itch", "acne", "pimple", "eczema", "fungal", "ringworm", "hair", "dandruff", "allergy", "hives", "chulkani", "\u09A4\u09CD\u09AC\u0995", "\u099A\u09C1\u09B2\u0995\u09BE\u09A8\u09BF", "\u09AC\u09CD\u09B0\u09A3", "\u099A\u09C1\u09B2 \u09AA\u09A1\u09BC\u09BE", "\u0996\u09C1\u09B6\u0995\u09BF", "\u0985\u09CD\u09AF\u09BE\u09B2\u09BE\u09B0\u09CD\u099C\u09BF", "\u09A6\u09BE\u09A6"],
        urgency: "Routine",
        adviceEn: "Skin rashes, itching, acne, fungal patches, or hair fall are best checked by a Dermatologist so you receive the right targeted treatment instead of trial-and-error creams.",
        adviceBn: "\u09A4\u09CD\u09AC\u0995\u09C7\u09B0 \u09B0\u200D\u09CD\u09AF\u09BE\u09B6, \u099A\u09C1\u09B2\u0995\u09BE\u09A8\u09BF, \u09AC\u09CD\u09B0\u09A3, \u09AB\u09BE\u0999\u09CD\u0997\u09BE\u09B2 \u0987\u09A8\u09AB\u09C7\u0995\u09B6\u09A8 \u09AC\u09BE \u099A\u09C1\u09B2 \u09AA\u09A1\u09BC\u09BE\u09B0 \u099C\u09A8\u09CD\u09AF \u098F\u0995\u099C\u09A8 \u099A\u09B0\u09CD\u09AE\u09B0\u09CB\u0997 \u09AC\u09BF\u09B6\u09C7\u09B7\u099C\u09CD\u099E (\u09A1\u09BE\u09B0\u09CD\u09AE\u09BE\u099F\u09CB\u09B2\u099C\u09BF\u09B8\u09CD\u099F) \u09A6\u09C7\u0996\u09BE\u09A8\u09CB \u09B8\u09AC\u099A\u09C7\u09AF\u09BC\u09C7 \u0995\u09BE\u09B0\u09CD\u09AF\u0995\u09B0\u0964",
        causesEn: ["Contact dermatitis or allergy", "Fungal infection in humid weather", "Hormonal or clogged-pore acne", "Nutritional deficiency affecting hair"],
        causesBn: ["\u0985\u09CD\u09AF\u09BE\u09B2\u09BE\u09B0\u09CD\u099C\u09BF \u09AC\u09BE \u098F\u0995\u099C\u09BF\u09AE\u09BE", "\u0986\u09B0\u09CD\u09A6\u09CD\u09B0 \u0986\u09AC\u09B9\u09BE\u0993\u09AF\u09BC\u09BE\u09AF\u09BC \u09AB\u09BE\u0999\u09CD\u0997\u09BE\u09B2 \u09B8\u0982\u0995\u09CD\u09B0\u09AE\u09A3", "\u09AC\u09CD\u09B0\u09A3", "\u09AA\u09C1\u09B7\u09CD\u099F\u09BF\u0998\u09BE\u099F\u09A4\u09BF\u099C\u09A8\u09BF\u09A4 \u099A\u09C1\u09B2 \u09AA\u09A1\u09BC\u09BE"],
        tipsEn: ["Avoid scratching and steroid creams without advice", "Wash gently with mild soap and keep skin dry", "Note any new skincare product or food trigger"],
        tipsBn: ["\u099A\u09C1\u09B2\u0995\u09BE\u09AC\u09C7\u09A8 \u09A8\u09BE \u098F\u09AC\u0982 \u09A1\u09BE\u0995\u09CD\u09A4\u09BE\u09B0\u09C7\u09B0 \u09AA\u09B0\u09BE\u09AE\u09B0\u09CD\u09B6 \u099B\u09BE\u09A1\u09BC\u09BE \u09B8\u09CD\u099F\u09C7\u09B0\u09AF\u09BC\u09C7\u09A1 \u0995\u09CD\u09B0\u09BF\u09AE \u09AC\u09CD\u09AF\u09AC\u09B9\u09BE\u09B0 \u0995\u09B0\u09AC\u09C7\u09A8 \u09A8\u09BE", "\u09A4\u09CD\u09AC\u0995 \u09AA\u09B0\u09BF\u09B7\u09CD\u0995\u09BE\u09B0 \u0993 \u09B6\u09C1\u09B7\u09CD\u0995 \u09B0\u09BE\u0996\u09C1\u09A8", "\u09A8\u09A4\u09C1\u09A8 \u0996\u09BE\u09AC\u09BE\u09B0 \u09AC\u09BE \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F\u09C7\u09B0 \u09AA\u09CD\u09B0\u09A4\u09BF\u0995\u09CD\u09B0\u09BF\u09AF\u09BC\u09BE \u09B2\u0995\u09CD\u09B7\u09CD\u09AF \u0995\u09B0\u09C1\u09A8"],
        redFlagsEn: ["Swelling of lips/face or difficulty breathing", "Rapidly spreading painful blistered rash with fever"],
        redFlagsBn: ["\u09A0\u09CB\u0981\u099F \u09AC\u09BE \u09AE\u09C1\u0996 \u09AB\u09C1\u09B2\u09C7 \u09AF\u09BE\u0993\u09AF\u09BC\u09BE \u09AC\u09BE \u09B6\u09CD\u09AC\u09BE\u09B8\u0995\u09B7\u09CD\u099F", "\u099C\u09CD\u09AC\u09B0\u09B8\u09B9 \u09A6\u09CD\u09B0\u09C1\u09A4 \u099B\u09A1\u09BC\u09BE\u09A8\u09CB \u09AC\u09CD\u09AF\u09A5\u09BE\u09AF\u09C1\u0995\u09CD\u09A4 \u09AB\u09CB\u09B8\u0995\u09BE"]
      },
      {
        id: "orthopedics",
        name: "Orthopedics",
        bn: "\u0985\u09B0\u09CD\u09A5\u09CB\u09AA\u09C7\u09A1\u09BF\u0995\u09CD\u09B8 (\u09B9\u09BE\u09A1\u09BC \u0993 \u099C\u09CB\u09A1\u09BC\u09BE)",
        keywords: ["bone", "joint", "knee", "back pain", "back", "spine", "neck pain", "fracture", "shoulder", "ankle", "arthritis", "sprain", "komor", "hatu", "\u0995\u09CB\u09AE\u09B0", "\u09B9\u09BE\u0981\u099F\u09C1", "\u09B9\u09BE\u09A1\u09BC", "\u09AC\u09CD\u09AF\u09A5\u09BE", "\u09AE\u099A\u0995\u09C7"],
        urgency: "Routine",
        adviceEn: "Joint pain, knee stiffness, backache, or sports injuries should be evaluated by an Orthopedic specialist to protect mobility and rule out disc or ligament strain.",
        adviceBn: "\u09B9\u09BE\u0981\u099F\u09C1, \u0995\u09CB\u09AE\u09B0, \u0998\u09BE\u09A1\u09BC \u09AC\u09BE \u09B9\u09BE\u09A1\u09BC-\u099C\u09CB\u09A1\u09BC\u09BE\u09B0 \u09AC\u09CD\u09AF\u09A5\u09BE \u098F\u09AC\u0982 \u0986\u0998\u09BE\u09A4\u09C7\u09B0 \u099C\u09A8\u09CD\u09AF \u0985\u09B0\u09CD\u09A5\u09CB\u09AA\u09C7\u09A1\u09BF\u0995\u09CD\u09B8 \u09AC\u09BF\u09B6\u09C7\u09B7\u099C\u09CD\u099E \u09A6\u09C7\u0996\u09BE\u09A8\u09CB \u09AD\u09BE\u09B2\u09CB\u0964",
        causesEn: ["Muscle or ligament strain", "Posture-related back/neck stress", "Early joint wear or arthritis", "Minor tendon inflammation"],
        causesBn: ["\u09AA\u09C7\u09B6\u09BF \u09AC\u09BE \u09B2\u09BF\u0997\u09BE\u09AE\u09C7\u09A8\u09CD\u099F\u09C7 \u099F\u09BE\u09A8", "\u09AD\u09C1\u09B2 \u09AD\u0999\u09CD\u0997\u09BF\u09A4\u09C7 \u09AC\u09B8\u09BE/\u0995\u09BE\u099C \u0995\u09B0\u09BE", "\u0986\u09B0\u09CD\u09A5\u09CD\u09B0\u09BE\u0987\u099F\u09BF\u09B8 \u09AC\u09BE \u099C\u09CB\u09A1\u09BC\u09BE\u09B0 \u0995\u09CD\u09B7\u09AF\u09BC", "\u099F\u09C7\u09A8\u09CD\u09A1\u09A8\u09C7\u09B0 \u09AA\u09CD\u09B0\u09A6\u09BE\u09B9"],
        tipsEn: ["Avoid heavy lifting and high-impact bending", "Apply a warm or cold compress for 15 minutes", "Take short posture breaks if sitting long hours"],
        tipsBn: ["\u09AD\u09BE\u09B0\u09C0 \u099C\u09BF\u09A8\u09BF\u09B8 \u09A4\u09CB\u09B2\u09BE \u098F\u09A1\u09BC\u09BF\u09AF\u09BC\u09C7 \u099A\u09B2\u09C1\u09A8", "\u09E7\u09EB \u09AE\u09BF\u09A8\u09BF\u099F \u0997\u09B0\u09AE \u09AC\u09BE \u09A0\u09BE\u09A8\u09CD\u09A1\u09BE \u09B8\u09C7\u0981\u0995 \u09A8\u09BF\u09A8", "\u09A6\u09C0\u09B0\u09CD\u0998\u0995\u09CD\u09B7\u09A3 \u09AC\u09B8\u09C7 \u0995\u09BE\u099C \u0995\u09B0\u09B2\u09C7 \u09AE\u09BE\u099D\u09C7 \u09AE\u09BE\u099D\u09C7 \u09B9\u09BE\u0981\u099F\u09C1\u09A8"],
        redFlagsEn: ["Severe swelling or inability to bear weight", "Back pain with leg numbness or bladder issues"],
        redFlagsBn: ["\u09A4\u09C0\u09AC\u09CD\u09B0 \u09AB\u09CB\u09B2\u09BE \u09AC\u09BE \u09B9\u09BE\u0981\u099F\u09A4\u09C7 \u09A8\u09BE \u09AA\u09BE\u09B0\u09BE", "\u0995\u09CB\u09AE\u09B0 \u09AC\u09CD\u09AF\u09A5\u09BE\u09B0 \u09B8\u09BE\u09A5\u09C7 \u09AA\u09BE\u09AF\u09BC\u09C7 \u0985\u09AC\u09B6 \u09AD\u09BE\u09AC"]
      },
      {
        id: "gynecology",
        name: "Gynecology & Obstetrics",
        bn: "\u0997\u09BE\u0987\u09A8\u09CB\u0995\u09CB\u09B2\u099C\u09BF \u0993 \u09AA\u09CD\u09B0\u09B8\u09C2\u09A4\u09BF\u09B0\u09CB\u0997",
        keywords: ["pregnancy", "pregnant", "period", "menstrual", "pcos", "gyne", "ovary", "uterus", "fertility", "discharge", "\u09AE\u09BE\u09B8\u09BF\u0995", "\u0997\u09B0\u09CD\u09AD", "\u0997\u09B0\u09CD\u09AD\u09BE\u09AC\u09B8\u09CD\u09A5\u09BE", "\u09A8\u09BE\u09B0\u09C0", "\u09AA\u09BF\u09B8\u09BF\u0993\u098F\u09B8", "\u09AC\u09A8\u09CD\u09A7\u09CD\u09AF\u09BE\u09A4\u09CD\u09AC"],
        urgency: "Routine",
        adviceEn: "For menstrual changes, PCOS, pelvic pain, or pregnancy care, a Gynecologist & Obstetrician will provide tailored evaluation and safe guidance.",
        adviceBn: "\u0985\u09A8\u09BF\u09AF\u09BC\u09AE\u09BF\u09A4 \u09AE\u09BE\u09B8\u09BF\u0995, \u09AA\u09BF\u09B8\u09BF\u0993\u098F\u09B8, \u09A4\u09B2\u09AA\u09C7\u099F\u09C7 \u09AC\u09CD\u09AF\u09A5\u09BE \u09AC\u09BE \u0997\u09B0\u09CD\u09AD\u09BE\u09AC\u09B8\u09CD\u09A5\u09BE\u09B0 \u09AF\u09A4\u09CD\u09A8\u09C7\u09B0 \u099C\u09A8\u09CD\u09AF \u0997\u09BE\u0987\u09A8\u09CB\u0995\u09CB\u09B2\u099C\u09BF \u09AC\u09BF\u09B6\u09C7\u09B7\u099C\u09CD\u099E\u09C7\u09B0 \u09AA\u09B0\u09BE\u09AE\u09B0\u09CD\u09B6 \u09A8\u09BF\u09A8\u0964",
        causesEn: ["Hormonal imbalance or PCOS", "Nutritional anemia or stress", "Routine prenatal monitoring needs"],
        causesBn: ["\u09B9\u09B0\u09AE\u09CB\u09A8\u09BE\u09B2 \u09AD\u09BE\u09B0\u09B8\u09BE\u09AE\u09CD\u09AF\u09B9\u09C0\u09A8\u09A4\u09BE \u09AC\u09BE \u09AA\u09BF\u09B8\u09BF\u0993\u098F\u09B8", "\u09B0\u0995\u09CD\u09A4\u09B6\u09C2\u09A8\u09CD\u09AF\u09A4\u09BE \u09AC\u09BE \u09AE\u09BE\u09A8\u09B8\u09BF\u0995 \u099A\u09BE\u09AA", "\u0997\u09B0\u09CD\u09AD\u0995\u09BE\u09B2\u09C0\u09A8 \u09A8\u09BF\u09AF\u09BC\u09AE\u09BF\u09A4 \u099A\u09C7\u0995\u0986\u09AA \u09AA\u09CD\u09B0\u09AF\u09BC\u09CB\u099C\u09A8"],
        tipsEn: ["Track cycle dates and symptoms for 2\u20133 months", "Stay hydrated and eat iron-rich foods", "Keep prenatal or ultrasound reports handy"],
        tipsBn: ["\u09AE\u09BE\u09B8\u09BF\u0995\u09C7\u09B0 \u09A4\u09BE\u09B0\u09BF\u0996 \u0993 \u0989\u09AA\u09B8\u09B0\u09CD\u0997 \u09A8\u09CB\u099F \u0995\u09B0\u09C1\u09A8", "\u09AA\u09B0\u09CD\u09AF\u09BE\u09AA\u09CD\u09A4 \u09AA\u09BE\u09A8\u09BF \u0993 \u0986\u09AF\u09BC\u09B0\u09A8\u09B8\u09AE\u09C3\u09A6\u09CD\u09A7 \u0996\u09BE\u09AC\u09BE\u09B0 \u0996\u09BE\u09A8", "\u0986\u0997\u09C7\u09B0 \u09B0\u09BF\u09AA\u09CB\u09B0\u09CD\u099F \u09B8\u09BE\u09A5\u09C7 \u09B0\u09BE\u0996\u09C1\u09A8"],
        redFlagsEn: ["Heavy bleeding soaking a pad every hour", "Severe lower abdominal pain or fainting in pregnancy"],
        redFlagsBn: ["\u0985\u09A4\u09BF\u09B0\u09BF\u0995\u09CD\u09A4 \u09B0\u0995\u09CD\u09A4\u0995\u09CD\u09B7\u09B0\u09A3", "\u0997\u09B0\u09CD\u09AD\u09BE\u09AC\u09B8\u09CD\u09A5\u09BE\u09AF\u09BC \u09A4\u09C0\u09AC\u09CD\u09B0 \u09A4\u09B2\u09AA\u09C7\u099F\u09C7 \u09AC\u09CD\u09AF\u09A5\u09BE \u09AC\u09BE \u09B0\u0995\u09CD\u09A4\u09AA\u09BE\u09A4"]
      },
      {
        id: "ent",
        name: "ENT & Head-Neck",
        bn: "\u0987\u098F\u09A8\u099F\u09BF (\u09A8\u09BE\u0995-\u0995\u09BE\u09A8-\u0997\u09B2\u09BE)",
        keywords: ["ear", "nose", "throat", "sinus", "tonsil", "sore throat", "hearing", "blocked nose", "snoring", "\u0995\u09BE\u09A8", "\u09A8\u09BE\u0995", "\u0997\u09B2\u09BE", "\u09B8\u09BE\u0987\u09A8\u09BE\u09B8", "\u099F\u09A8\u09B8\u09BF\u09B2", "\u0997\u09B2\u09BE\u09AC\u09CD\u09AF\u09A5\u09BE"],
        urgency: "Routine",
        adviceEn: "Ear pain, sinus blockage, recurring tonsillitis, or throat soreness are best treated by an ENT specialist.",
        adviceBn: "\u0995\u09BE\u09A8\u09C7 \u09AC\u09CD\u09AF\u09A5\u09BE, \u09B8\u09BE\u0987\u09A8\u09BE\u09B8, \u09A8\u09BE\u0995 \u09AC\u09A8\u09CD\u09A7 \u09AC\u09BE \u09AC\u09BE\u09B0\u09AC\u09BE\u09B0 \u099F\u09A8\u09B8\u09BF\u09B2/\u0997\u09B2\u09BE\u09AC\u09CD\u09AF\u09A5\u09BE\u09B0 \u099C\u09A8\u09CD\u09AF \u09A8\u09BE\u0995-\u0995\u09BE\u09A8-\u0997\u09B2\u09BE (\u0987\u098F\u09A8\u099F\u09BF) \u09AC\u09BF\u09B6\u09C7\u09B7\u099C\u09CD\u099E \u09A6\u09C7\u0996\u09BE\u09A8\u0964",
        causesEn: ["Viral or bacterial throat infection", "Sinus congestion or allergic rhinitis", "Earwax buildup or middle-ear inflammation"],
        causesBn: ["\u09AD\u09BE\u0987\u09B0\u09BE\u09B2 \u09AC\u09BE \u09AC\u09CD\u09AF\u09BE\u0995\u099F\u09C7\u09B0\u09BF\u09AF\u09BC\u09BE\u09B2 \u0997\u09B2\u09BE\u09B0 \u09B8\u0982\u0995\u09CD\u09B0\u09AE\u09A3", "\u09B8\u09BE\u0987\u09A8\u09BE\u09B8 \u09AC\u09BE \u0985\u09CD\u09AF\u09BE\u09B2\u09BE\u09B0\u09CD\u099C\u09BF", "\u0995\u09BE\u09A8\u09C7\u09B0 \u09AE\u09AF\u09BC\u09B2\u09BE \u09AC\u09BE \u09AA\u09CD\u09B0\u09A6\u09BE\u09B9"],
        tipsEn: ["Gargle gently with warm salt water for sore throat", "Use steam inhalation for nasal blockage", "Avoid inserting cotton buds into the ear canal"],
        tipsBn: ["\u0995\u09C1\u09B8\u09C1\u09AE \u0997\u09B0\u09AE \u09B2\u09AC\u09A3-\u09AA\u09BE\u09A8\u09BF\u09A4\u09C7 \u0997\u09BE\u09B0\u09CD\u0997\u09B2 \u0995\u09B0\u09C1\u09A8", "\u09A8\u09BE\u0995 \u09AC\u09A8\u09CD\u09A7\u09C7 \u0997\u09B0\u09AE \u09AD\u09BE\u09AA \u09A8\u09BF\u09A8", "\u0995\u09BE\u09A8\u09C7 \u0995\u099F\u09A8\u09AC\u09BE\u09A1 \u09A2\u09CB\u0995\u09BE\u09AC\u09C7\u09A8 \u09A8\u09BE"],
        redFlagsEn: ["Difficulty swallowing saliva or breathing", "High fever with severe one-sided throat/ear swelling"],
        redFlagsBn: ["\u0997\u09BF\u09B2\u09A4\u09C7 \u09AC\u09BE \u09B6\u09CD\u09AC\u09BE\u09B8 \u09A8\u09BF\u09A4\u09C7 \u0995\u09B7\u09CD\u099F", "\u09A4\u09C0\u09AC\u09CD\u09B0 \u099C\u09CD\u09AC\u09B0\u09B8\u09B9 \u0995\u09BE\u09A8 \u09AC\u09BE \u0997\u09B2\u09BE \u09AB\u09C1\u09B2\u09C7 \u09AF\u09BE\u0993\u09AF\u09BC\u09BE"]
      },
      {
        id: "ophthalmology",
        name: "Ophthalmology",
        bn: "\u0985\u09AB\u09A5\u09BE\u09B2\u09AE\u09CB\u09B2\u099C\u09BF (\u099A\u0995\u09CD\u09B7\u09C1\u09B0\u09CB\u0997)",
        keywords: ["eye", "eyes", "vision", "blur", "blurry", "red eye", "cataract", "glasses", "watery eye", "chokh", "\u099A\u09CB\u0996", "\u099D\u09BE\u09AA\u09B8\u09BE", "\u099A\u09B6\u09AE\u09BE", "\u099B\u09BE\u09A8\u09BF"],
        urgency: "Routine",
        adviceEn: "Blurry vision, eye redness, strain, or watering should be checked by an Ophthalmologist with a proper eye exam.",
        adviceBn: "\u099A\u09CB\u0996\u09C7 \u099D\u09BE\u09AA\u09B8\u09BE \u09A6\u09C7\u0996\u09BE, \u09B2\u09BE\u09B2 \u09B9\u0993\u09AF\u09BC\u09BE, \u09AC\u09CD\u09AF\u09A5\u09BE \u09AC\u09BE \u09AA\u09BE\u09A8\u09BF \u09AA\u09A1\u09BC\u09BE\u09B0 \u099C\u09A8\u09CD\u09AF \u099A\u0995\u09CD\u09B7\u09C1\u09B0\u09CB\u0997 \u09AC\u09BF\u09B6\u09C7\u09B7\u099C\u09CD\u099E \u09A6\u09C7\u0996\u09BE\u09A8\u09CB \u099C\u09B0\u09C1\u09B0\u09BF\u0964",
        causesEn: ["Digital eye strain or dry eyes", "Refractive error (need for glasses)", "Conjunctivitis or ocular allergy"],
        causesBn: ["\u0985\u09A4\u09BF\u09B0\u09BF\u0995\u09CD\u09A4 \u09B8\u09CD\u0995\u09CD\u09B0\u09BF\u09A8 \u09AC\u09CD\u09AF\u09AC\u09B9\u09BE\u09B0\u09C7 \u099A\u09CB\u0996\u09C7\u09B0 \u0995\u09CD\u09B2\u09BE\u09A8\u09CD\u09A4\u09BF \u09AC\u09BE \u09B6\u09C1\u09B7\u09CD\u0995\u09A4\u09BE", "\u099A\u09B6\u09AE\u09BE\u09B0 \u09AA\u09BE\u0993\u09AF\u09BC\u09BE\u09B0 \u09AA\u09B0\u09BF\u09AC\u09B0\u09CD\u09A4\u09A8", "\u099A\u09CB\u0996 \u0993\u09A0\u09BE \u09AC\u09BE \u0985\u09CD\u09AF\u09BE\u09B2\u09BE\u09B0\u09CD\u099C\u09BF"],
        tipsEn: ["Follow the 20-20-20 rule during screen use", "Do not rub itchy or red eyes", "Avoid unprescribed steroid eye drops"],
        tipsBn: ["\u09E8\u09E6 \u09AE\u09BF\u09A8\u09BF\u099F \u09AA\u09B0\u09AA\u09B0 \u09A6\u09C2\u09B0\u09C7 \u09A4\u09BE\u0995\u09BE\u09A8", "\u099A\u09CB\u0996 \u0995\u099A\u09B2\u09BE\u09AC\u09C7\u09A8 \u09A8\u09BE", "\u09AA\u09B0\u09BE\u09AE\u09B0\u09CD\u09B6 \u099B\u09BE\u09A1\u09BC\u09BE \u09B8\u09CD\u099F\u09C7\u09B0\u09AF\u09BC\u09C7\u09A1 \u0986\u0987 \u09A1\u09CD\u09B0\u09AA \u09AC\u09CD\u09AF\u09AC\u09B9\u09BE\u09B0 \u0995\u09B0\u09AC\u09C7\u09A8 \u09A8\u09BE"],
        redFlagsEn: ["Sudden loss of vision or flashes/floaters", "Severe eye pain after chemical splash or injury"],
        redFlagsBn: ["\u09B9\u09A0\u09BE\u09CE \u09A6\u09C3\u09B7\u09CD\u099F\u09BF\u09B6\u0995\u09CD\u09A4\u09BF \u0995\u09AE\u09C7 \u09AF\u09BE\u0993\u09AF\u09BC\u09BE", "\u099A\u09CB\u0996\u09C7 \u0986\u0998\u09BE\u09A4 \u09AC\u09BE \u09B0\u09BE\u09B8\u09BE\u09AF\u09BC\u09A8\u09BF\u0995 \u09B2\u09BE\u0997\u09BE\u09B0 \u09AA\u09B0 \u09A4\u09C0\u09AC\u09CD\u09B0 \u09AC\u09CD\u09AF\u09A5\u09BE"]
      },
      {
        id: "gastroenterology",
        name: "Gastroenterology",
        bn: "\u0997\u09CD\u09AF\u09BE\u09B8\u09CD\u099F\u09CD\u09B0\u09CB\u098F\u09A8\u09CD\u099F\u09BE\u09B0\u09CB\u09B2\u099C\u09BF (\u09AA\u09B0\u09BF\u09AA\u09BE\u0995 \u0993 \u09B2\u09BF\u09AD\u09BE\u09B0)",
        keywords: ["stomach", "gas", "gastric", "acidity", "heartburn", "ulcer", "liver", "jaundice", "diarrhea", "constipation", "vomit", "nausea", "abdomen", "belly", "pet", "\u09AA\u09C7\u099F", "\u0997\u09CD\u09AF\u09BE\u09B8", "\u0997\u09CD\u09AF\u09BE\u09B8\u09CD\u099F\u09CD\u09B0\u09BF\u0995", "\u098F\u09B8\u09BF\u09A1\u09BF\u099F\u09BF", "\u09AC\u09AE\u09BF", "\u099C\u09A8\u09CD\u09A1\u09BF\u09B8", "\u09A1\u09BE\u09AF\u09BC\u09B0\u09BF\u09AF\u09BC\u09BE", "\u0995\u09CB\u09B7\u09CD\u09A0\u0995\u09BE\u09A0\u09BF\u09A8\u09CD\u09AF"],
        urgency: "Routine",
        adviceEn: "Persistent stomach pain, gastric acidity, bloating, vomiting, or liver/jaundice concerns should be checked by a Gastroenterologist.",
        adviceBn: "\u09A6\u09C0\u09B0\u09CD\u0998\u09A6\u09BF\u09A8 \u09AA\u09C7\u099F\u09AC\u09CD\u09AF\u09A5\u09BE, \u0997\u09CD\u09AF\u09BE\u09B8\u09CD\u099F\u09CD\u09B0\u09BF\u0995/\u098F\u09B8\u09BF\u09A1\u09BF\u099F\u09BF, \u09AA\u09C7\u099F \u09AB\u09BE\u0981\u09AA\u09BE, \u09AC\u09AE\u09BF \u09AC\u09BE \u09B2\u09BF\u09AD\u09BE\u09B0\u09C7\u09B0 \u09B8\u09AE\u09B8\u09CD\u09AF\u09BE\u09B0 \u099C\u09A8\u09CD\u09AF \u0997\u09CD\u09AF\u09BE\u09B8\u09CD\u099F\u09CD\u09B0\u09CB\u098F\u09A8\u09CD\u099F\u09BE\u09B0\u09CB\u09B2\u099C\u09BF\u09B8\u09CD\u099F \u09A6\u09C7\u0996\u09BE\u09A8\u09CB \u09B8\u09AC\u099A\u09C7\u09AF\u09BC\u09C7 \u09AD\u09BE\u09B2\u09CB\u0964",
        causesEn: ["Acid reflux or gastritis", "Food intolerance or mild gut infection", "Irritable bowel or sluggish digestion"],
        causesBn: ["\u098F\u09B8\u09BF\u09A1\u09BF\u099F\u09BF \u09AC\u09BE \u0997\u09CD\u09AF\u09BE\u09B8\u09CD\u099F\u09CD\u09B0\u09BE\u0987\u099F\u09BF\u09B8", "\u0996\u09BE\u09A6\u09CD\u09AF\u099C\u09A8\u09BF\u09A4 \u09B9\u099C\u09AE\u09C7\u09B0 \u09B8\u09AE\u09B8\u09CD\u09AF\u09BE \u09AC\u09BE \u09B8\u0982\u0995\u09CD\u09B0\u09AE\u09A3", "\u0985\u09A8\u09BF\u09AF\u09BC\u09AE\u09BF\u09A4 \u0996\u09BE\u09A6\u09CD\u09AF\u09BE\u09AD\u09CD\u09AF\u09BE\u09B8"],
        tipsEn: ["Eat smaller, bland, low-oil meals on time", "Stay hydrated with safe water or ORS", "Avoid lying flat right after eating"],
        tipsBn: ["\u0985\u09B2\u09CD\u09AA \u0985\u09B2\u09CD\u09AA \u0995\u09B0\u09C7 \u0995\u09AE \u09A4\u09C7\u09B2-\u09AE\u09B6\u09B2\u09BE\u09AF\u09C1\u0995\u09CD\u09A4 \u0996\u09BE\u09AC\u09BE\u09B0 \u0996\u09BE\u09A8", "\u09AA\u09B0\u09CD\u09AF\u09BE\u09AA\u09CD\u09A4 \u09AC\u09BF\u09B6\u09C1\u09A6\u09CD\u09A7 \u09AA\u09BE\u09A8\u09BF \u09AC\u09BE \u0993\u09B0\u09B8\u09CD\u09AF\u09BE\u09B2\u09BE\u0987\u09A8 \u09AA\u09BE\u09A8 \u0995\u09B0\u09C1\u09A8", "\u0996\u09BE\u0993\u09AF\u09BC\u09BE\u09B0 \u09AA\u09B0\u09AA\u09B0\u0987 \u09B6\u09C1\u09AF\u09BC\u09C7 \u09AA\u09A1\u09BC\u09AC\u09C7\u09A8 \u09A8\u09BE"],
        redFlagsEn: ["Black/bloody stools or vomiting blood", "Yellow eyes/skin or severe persistent right-sided pain"],
        redFlagsBn: ["\u0995\u09BE\u09B2\u09CB/\u09B0\u0995\u09CD\u09A4\u09AF\u09C1\u0995\u09CD\u09A4 \u09AA\u09BE\u09AF\u09BC\u0996\u09BE\u09A8\u09BE \u09AC\u09BE \u09B0\u0995\u09CD\u09A4\u09AC\u09AE\u09BF", "\u099A\u09CB\u0996 \u09B9\u09B2\u09C1\u09A6 \u09B9\u0993\u09AF\u09BC\u09BE \u09AC\u09BE \u09A4\u09C0\u09AC\u09CD\u09B0 \u09AA\u09C7\u099F\u09AC\u09CD\u09AF\u09A5\u09BE"]
      },
      {
        id: "endocrinology",
        name: "Endocrinology & Diabetes",
        bn: "\u098F\u09A8\u09CD\u09A1\u09CB\u0995\u09CD\u09B0\u09BE\u0987\u09A8\u09CB\u09B2\u099C\u09BF (\u09A1\u09BE\u09AF\u09BC\u09BE\u09AC\u09C7\u099F\u09BF\u09B8 \u0993 \u09B9\u09B0\u09AE\u09CB\u09A8)",
        keywords: ["diabetes", "sugar", "glucose", "thyroid", "insulin", "hba1c", "hormone", "weight gain", "weight loss", "\u09A1\u09BE\u09AF\u09BC\u09BE\u09AC\u09C7\u099F\u09BF\u09B8", "\u09B8\u09C1\u0997\u09BE\u09B0", "\u09A5\u09BE\u0987\u09B0\u09AF\u09BC\u09C7\u09A1", "\u0987\u09A8\u09B8\u09C1\u09B2\u09BF\u09A8", "\u09B9\u09B0\u09AE\u09CB\u09A8"],
        urgency: "Routine",
        adviceEn: "Blood sugar swings, thyroid imbalance, fatigue with weight change, or HbA1c follow-up are best managed by an Endocrinologist.",
        adviceBn: "\u09A1\u09BE\u09AF\u09BC\u09BE\u09AC\u09C7\u099F\u09BF\u09B8, \u09A5\u09BE\u0987\u09B0\u09AF\u09BC\u09C7\u09A1, \u0987\u09A8\u09B8\u09C1\u09B2\u09BF\u09A8 \u0985\u09CD\u09AF\u09BE\u09A1\u099C\u09BE\u09B8\u09CD\u099F\u09AE\u09C7\u09A8\u09CD\u099F \u09AC\u09BE \u09B9\u09B0\u09AE\u09CB\u09A8\u099C\u09A8\u09BF\u09A4 \u09B8\u09AE\u09B8\u09CD\u09AF\u09BE\u09B0 \u099C\u09A8\u09CD\u09AF \u098F\u09A8\u09CD\u09A1\u09CB\u0995\u09CD\u09B0\u09BE\u0987\u09A8\u09CB\u09B2\u099C\u09BF \u09AC\u09BF\u09B6\u09C7\u09B7\u099C\u09CD\u099E \u09A6\u09C7\u0996\u09BE\u09A8\u0964",
        causesEn: ["Elevated fasting/post-meal glucose", "Hypo- or hyperthyroidism", "Metabolic or hormonal shift"],
        causesBn: ["\u09B0\u0995\u09CD\u09A4\u09C7 \u09B8\u09C1\u0997\u09BE\u09B0\u09C7\u09B0 \u09AE\u09BE\u09A4\u09CD\u09B0\u09BE \u09AC\u09C7\u09A1\u09BC\u09C7 \u09AF\u09BE\u0993\u09AF\u09BC\u09BE", "\u09A5\u09BE\u0987\u09B0\u09AF\u09BC\u09C7\u09A1 \u09B9\u09B0\u09AE\u09CB\u09A8\u09C7\u09B0 \u09A4\u09BE\u09B0\u09A4\u09AE\u09CD\u09AF", "\u09AE\u09C7\u099F\u09BE\u09AC\u09B2\u09BF\u0995 \u09AA\u09B0\u09BF\u09AC\u09B0\u09CD\u09A4\u09A8"],
        tipsEn: ["Log fasting and 2-hour post-meal sugar readings", "Walk 25\u201330 minutes daily after meals if advised", "Keep recent HbA1c or TSH reports ready"],
        tipsBn: ["\u0996\u09BE\u09B2\u09BF \u09AA\u09C7\u099F\u09C7 \u0993 \u0996\u09BE\u0993\u09AF\u09BC\u09BE\u09B0 \u09E8 \u0998\u09A3\u09CD\u099F\u09BE \u09AA\u09B0 \u09B8\u09C1\u0997\u09BE\u09B0 \u09A8\u09CB\u099F \u0995\u09B0\u09C1\u09A8", "\u09A8\u09BF\u09AF\u09BC\u09AE\u09BF\u09A4 \u09B9\u09BE\u0981\u099F\u09BE\u09B9\u09BE\u0981\u099F\u09BF \u0995\u09B0\u09C1\u09A8", "\u09B8\u09BE\u09AE\u09CD\u09AA\u09CD\u09B0\u09A4\u09BF\u0995 HbA1c \u09AC\u09BE TSH \u09B0\u09BF\u09AA\u09CB\u09B0\u09CD\u099F \u09B8\u09BE\u09A5\u09C7 \u09B0\u09BE\u0996\u09C1\u09A8"],
        redFlagsEn: ["Very low sugar (<3.9 mmol/L) with sweating/confusion", "Persistent vomiting with very high sugar"],
        redFlagsBn: ["\u09B8\u09C1\u0997\u09BE\u09B0 \u0985\u09A4\u09BF\u09B0\u09BF\u0995\u09CD\u09A4 \u0995\u09AE\u09C7 \u09AF\u09BE\u0993\u09AF\u09BC\u09BE \u09AC\u09BE \u0985\u099C\u09CD\u099E\u09BE\u09A8 \u09AD\u09BE\u09AC", "\u0985\u09A4\u09BF\u09B0\u09BF\u0995\u09CD\u09A4 \u09B8\u09C1\u0997\u09BE\u09B0\u09C7\u09B0 \u09B8\u09BE\u09A5\u09C7 \u09AC\u09AE\u09BF"]
      },
      {
        id: "pulmonology",
        name: "Pulmonology & Chest",
        bn: "\u09AA\u09BE\u09B2\u09AE\u09CB\u09A8\u09CB\u09B2\u099C\u09BF (\u09B6\u09CD\u09AC\u09BE\u09B8\u09B0\u09CB\u0997 \u0993 \u09AC\u0995\u09CD\u09B7\u09AC\u09CD\u09AF\u09BE\u09A7\u09BF)",
        keywords: ["asthma", "breath", "shortness of breath", "wheezing", "lungs", "copd", "cough", "phlegm", "pneumonia", "tb", "bronchitis", "\u09B6\u09CD\u09AC\u09BE\u09B8", "\u09B6\u09CD\u09AC\u09BE\u09B8\u0995\u09B7\u09CD\u099F", "\u09B9\u09BE\u0981\u09AA\u09BE\u09A8\u09BF", "\u0995\u09BE\u09B6\u09BF", "\u0995\u09AB", "\u09AB\u09C1\u09B8\u09AB\u09C1\u09B8", "kashi"],
        urgency: "Prompt (24\u201348h)",
        adviceEn: "Ongoing cough, wheezing, asthma flare-ups, or breathing difficulty should be assessed by a Pulmonologist (Chest Specialist).",
        adviceBn: "\u09A6\u09C0\u09B0\u09CD\u0998\u09A6\u09BF\u09A8 \u0995\u09BE\u09B6\u09BF, \u09B9\u09BE\u0981\u09AA\u09BE\u09A8\u09BF, \u09AC\u09C1\u0995\u09C7 \u09B6\u09CB\u0981-\u09B6\u09CB\u0981 \u09B6\u09AC\u09CD\u09A6 \u09AC\u09BE \u09B6\u09CD\u09AC\u09BE\u09B8\u0995\u09B7\u09CD\u099F \u09B9\u09B2\u09C7 \u09AA\u09BE\u09B2\u09AE\u09CB\u09A8\u09CB\u09B2\u099C\u09BF\u09B8\u09CD\u099F (\u09AC\u0995\u09CD\u09B7\u09AC\u09CD\u09AF\u09BE\u09A7\u09BF \u09AC\u09BF\u09B6\u09C7\u09B7\u099C\u09CD\u099E) \u09A6\u09C7\u0996\u09BE\u09A8\u09CB \u0989\u099A\u09BF\u09A4\u0964",
        causesEn: ["Asthma or airway sensitivity", "Viral/post-viral bronchitis", "Dust/smoke allergy or lung infection"],
        causesBn: ["\u0985\u09CD\u09AF\u09BE\u099C\u09AE\u09BE \u09AC\u09BE \u09B9\u09BE\u0981\u09AA\u09BE\u09A8\u09BF", "\u09AC\u09CD\u09B0\u0982\u0995\u09BE\u0987\u099F\u09BF\u09B8 \u09AC\u09BE \u09B8\u0982\u0995\u09CD\u09B0\u09AE\u09A3", "\u09A7\u09C1\u09B2\u09BE\u09AC\u09BE\u09B2\u09BF/\u09A7\u09CB\u0981\u09AF\u09BC\u09BE\u09B0 \u0985\u09CD\u09AF\u09BE\u09B2\u09BE\u09B0\u09CD\u099C\u09BF"],
        tipsEn: ["Avoid smoke, dust, and strong fragrances", "Drink warm fluids to loosen mucus", "Sit upright when breathing feels tight"],
        tipsBn: ["\u09A7\u09CB\u0981\u09AF\u09BC\u09BE \u0993 \u09A7\u09C1\u09B2\u09BE\u09AC\u09BE\u09B2\u09BF \u098F\u09A1\u09BC\u09BF\u09AF\u09BC\u09C7 \u099A\u09B2\u09C1\u09A8", "\u0995\u09C1\u09B8\u09C1\u09AE \u0997\u09B0\u09AE \u09AA\u09BE\u09A8\u09BF \u09AC\u09BE \u099A\u09BE \u09AA\u09BE\u09A8 \u0995\u09B0\u09C1\u09A8", "\u09B6\u09CD\u09AC\u09BE\u09B8 \u09A8\u09BF\u09A4\u09C7 \u0995\u09B7\u09CD\u099F \u09B9\u09B2\u09C7 \u09B8\u09CB\u099C\u09BE \u09B9\u09AF\u09BC\u09C7 \u09AC\u09B8\u09C1\u09A8"],
        redFlagsEn: ["Difficulty speaking full sentences or bluish lips", "Coughing up blood or rapidly worsening breathlessness"],
        redFlagsBn: ["\u0995\u09A5\u09BE \u09AC\u09B2\u09A4\u09C7 \u09B9\u09BE\u0981\u09AA\u09BF\u09AF\u09BC\u09C7 \u0993\u09A0\u09BE \u09AC\u09BE \u09A0\u09CB\u0981\u099F \u09A8\u09C0\u09B2 \u09B9\u09AF\u09BC\u09C7 \u09AF\u09BE\u0993\u09AF\u09BC\u09BE", "\u0995\u09BE\u09B6\u09BF\u09B0 \u09B8\u09BE\u09A5\u09C7 \u09B0\u0995\u09CD\u09A4 \u09AA\u09A1\u09BC\u09BE \u09AC\u09BE \u09A4\u09C0\u09AC\u09CD\u09B0 \u09B6\u09CD\u09AC\u09BE\u09B8\u0995\u09B7\u09CD\u099F"]
      },
      {
        id: "nephrology",
        name: "Nephrology (Kidney Care)",
        bn: "\u09A8\u09C7\u09AB\u09CD\u09B0\u09CB\u09B2\u099C\u09BF (\u0995\u09BF\u09A1\u09A8\u09BF \u09B0\u09CB\u0997)",
        keywords: ["kidney", "creatinine", "egfr", "protein", "dialysis", "swelling feet", "foamy urine", "\u0995\u09BF\u09A1\u09A8\u09BF", "\u0995\u09CD\u09B0\u09BF\u09AF\u09BC\u09C7\u099F\u09BF\u09A8\u09BF\u09A8", "\u09AA\u09BE \u09AB\u09CB\u09B2\u09BE"],
        urgency: "Prompt (24\u201348h)",
        adviceEn: "Elevated creatinine, foot/eye puffiness, or foamy urine should be evaluated promptly by a Nephrologist (Kidney Specialist).",
        adviceBn: "\u0995\u09CD\u09B0\u09BF\u09AF\u09BC\u09C7\u099F\u09BF\u09A8\u09BF\u09A8 \u09AC\u09C7\u09A1\u09BC\u09C7 \u09AF\u09BE\u0993\u09AF\u09BC\u09BE, \u09AA\u09BE \u09AC\u09BE \u099A\u09CB\u0996\u09C7\u09B0 \u09A8\u09BF\u099A\u09C7 \u09AB\u09CB\u09B2\u09BE \u09AD\u09BE\u09AC \u09AC\u09BE \u09AA\u09CD\u09B0\u09B8\u09CD\u09B0\u09BE\u09AC\u09C7 \u09AB\u09C7\u09A8\u09BE \u09A6\u09C7\u0996\u09BE \u09A6\u09BF\u09B2\u09C7 \u09A8\u09C7\u09AB\u09CD\u09B0\u09CB\u09B2\u099C\u09BF\u09B8\u09CD\u099F (\u0995\u09BF\u09A1\u09A8\u09BF \u09AC\u09BF\u09B6\u09C7\u09B7\u099C\u09CD\u099E) \u09A6\u09C7\u0996\u09BE\u09A8\u0964",
        causesEn: ["Dehydration or urinary strain", "Blood pressure or diabetes-related kidney stress", "Electrolyte imbalance"],
        causesBn: ["\u09AA\u09BE\u09A8\u09BF\u09B6\u09C2\u09A8\u09CD\u09AF\u09A4\u09BE", "\u0989\u099A\u09CD\u099A \u09B0\u0995\u09CD\u09A4\u099A\u09BE\u09AA \u09AC\u09BE \u09A1\u09BE\u09AF\u09BC\u09BE\u09AC\u09C7\u099F\u09BF\u09B8\u099C\u09A8\u09BF\u09A4 \u0995\u09BF\u09A1\u09A8\u09BF\u09B0 \u099A\u09BE\u09AA", "\u09B2\u09AC\u09A3-\u09AA\u09BE\u09A8\u09BF\u09B0 \u09AD\u09BE\u09B0\u09B8\u09BE\u09AE\u09CD\u09AF\u09B9\u09C0\u09A8\u09A4\u09BE"],
        tipsEn: ["Avoid unnecessary painkillers (NSAIDs)", "Limit excess dietary salt", "Bring your serum creatinine & urine R/E reports"],
        tipsBn: ["\u0985\u09AA\u09CD\u09B0\u09AF\u09BC\u09CB\u099C\u09A8\u09C0\u09AF\u09BC \u09AC\u09CD\u09AF\u09A5\u09BE\u09A8\u09BE\u09B6\u0995 \u0993\u09B7\u09C1\u09A7 \u098F\u09A1\u09BC\u09BF\u09AF\u09BC\u09C7 \u099A\u09B2\u09C1\u09A8", "\u09B2\u09AC\u09A3 \u0995\u09AE \u0996\u09BE\u09A8", "\u0995\u09CD\u09B0\u09BF\u09AF\u09BC\u09C7\u099F\u09BF\u09A8\u09BF\u09A8 \u0993 \u09AA\u09CD\u09B0\u09B8\u09CD\u09B0\u09BE\u09AC \u09AA\u09B0\u09C0\u0995\u09CD\u09B7\u09BE\u09B0 \u09B0\u09BF\u09AA\u09CB\u09B0\u09CD\u099F \u09B8\u09BE\u09A5\u09C7 \u09B0\u09BE\u0996\u09C1\u09A8"],
        redFlagsEn: ["Very little or no urination", "Severe shortness of breath with rapid leg/face swelling"],
        redFlagsBn: ["\u09AA\u09CD\u09B0\u09B8\u09CD\u09B0\u09BE\u09AC \u0996\u09C1\u09AC \u0995\u09AE\u09C7 \u09AF\u09BE\u0993\u09AF\u09BC\u09BE", "\u09A6\u09CD\u09B0\u09C1\u09A4 \u09AE\u09C1\u0996-\u09AA\u09BE \u09AB\u09C1\u09B2\u09C7 \u0997\u09BF\u09AF\u09BC\u09C7 \u09B6\u09CD\u09AC\u09BE\u09B8\u0995\u09B7\u09CD\u099F"]
      },
      {
        id: "urology",
        name: "Urology",
        bn: "\u0987\u0989\u09B0\u09CB\u09B2\u099C\u09BF (\u09AE\u09C2\u09A4\u09CD\u09B0\u09A8\u09BE\u09B2\u09BF \u0993 \u09AA\u09CD\u09B0\u09CB\u09B8\u09CD\u099F\u09C7\u099F)",
        keywords: ["prostate", "stone", "kidney stone", "bladder", "uti", "burning urine", "urine", "\u09AA\u09BE\u09A5\u09B0", "\u0987\u0989\u099F\u09BF\u0986\u0987", "\u09AA\u09CD\u09B0\u09B8\u09CD\u09B0\u09BE\u09AC", "\u099C\u09CD\u09AC\u09BE\u09B2\u09BE\u09AA\u09CB\u09A1\u09BC\u09BE"],
        urgency: "Prompt (24\u201348h)",
        adviceEn: "Burning urination, suspected urinary tract infection (UTI), kidney stones, or prostate symptoms are best evaluated by a Urologist.",
        adviceBn: "\u09AA\u09CD\u09B0\u09B8\u09CD\u09B0\u09BE\u09AC\u09C7 \u099C\u09CD\u09AC\u09BE\u09B2\u09BE\u09AA\u09CB\u09A1\u09BC\u09BE, \u0987\u0989\u099F\u09BF\u0986\u0987, \u0995\u09BF\u09A1\u09A8\u09BF\u09A4\u09C7 \u09AA\u09BE\u09A5\u09B0 \u09AC\u09BE \u09AA\u09CD\u09B0\u09CB\u09B8\u09CD\u099F\u09C7\u099F\u09C7\u09B0 \u09B8\u09AE\u09B8\u09CD\u09AF\u09BE\u09B0 \u099C\u09A8\u09CD\u09AF \u0987\u0989\u09B0\u09CB\u09B2\u099C\u09BF \u09AC\u09BF\u09B6\u09C7\u09B7\u099C\u09CD\u099E \u09A6\u09C7\u0996\u09BE\u09A8\u09CB \u09AD\u09BE\u09B2\u09CB\u0964",
        causesEn: ["Urinary tract infection (UTI)", "Kidney or ureteric stone", "Prostate enlargement in older men"],
        causesBn: ["\u0987\u0989\u09B0\u09BF\u09A8 \u0987\u09A8\u09AB\u09C7\u0995\u09B6\u09A8 (\u0987\u0989\u099F\u09BF\u0986\u0987)", "\u0995\u09BF\u09A1\u09A8\u09BF \u09AC\u09BE \u09AE\u09C2\u09A4\u09CD\u09B0\u09A5\u09B2\u09BF\u09A4\u09C7 \u09AA\u09BE\u09A5\u09B0", "\u09AA\u09CD\u09B0\u09CB\u09B8\u09CD\u099F\u09C7\u099F \u09AC\u09C3\u09A6\u09CD\u09A7\u09BF"],
        tipsEn: ["Drink clean water steadily throughout the day", "Do not hold urine for long periods", "Avoid overly spicy or caffeinated drinks"],
        tipsBn: ["\u09B8\u09BE\u09B0\u09BE\u09A6\u09BF\u09A8 \u09AA\u09B0\u09CD\u09AF\u09BE\u09AA\u09CD\u09A4 \u09AA\u09BE\u09A8\u09BF \u09AA\u09BE\u09A8 \u0995\u09B0\u09C1\u09A8", "\u09AA\u09CD\u09B0\u09B8\u09CD\u09B0\u09BE\u09AC \u099A\u09C7\u09AA\u09C7 \u09B0\u09BE\u0996\u09AC\u09C7\u09A8 \u09A8\u09BE", "\u0985\u09A4\u09BF\u09B0\u09BF\u0995\u09CD\u09A4 \u099D\u09BE\u09B2 \u0993 \u0995\u09CD\u09AF\u09BE\u09AB\u09C7\u0987\u09A8 \u0995\u09AE\u09BE\u09A8"],
        redFlagsEn: ["High fever with chills and flank pain", "Inability to pass urine or visible blood in urine"],
        redFlagsBn: ["\u0995\u09BE\u0981\u09AA\u09C1\u09A8\u09BF\u09B8\u09B9 \u099C\u09CD\u09AC\u09B0 \u0993 \u0995\u09CB\u09AE\u09B0\u09C7\u09B0 \u09AA\u09BE\u09B6\u09C7 \u09AC\u09CD\u09AF\u09A5\u09BE", "\u09AA\u09CD\u09B0\u09B8\u09CD\u09B0\u09BE\u09AC \u0986\u099F\u0995\u09C7 \u09AF\u09BE\u0993\u09AF\u09BC\u09BE \u09AC\u09BE \u09B0\u0995\u09CD\u09A4 \u09AA\u09A1\u09BC\u09BE"]
      },
      {
        id: "dental",
        name: "Dental & Maxillofacial",
        bn: "\u09A1\u09C7\u09A8\u09CD\u099F\u09BE\u09B2 (\u09A6\u09BE\u0981\u09A4 \u0993 \u09AE\u09C1\u0996\u0997\u09B9\u09CD\u09AC\u09B0)",
        keywords: ["tooth", "teeth", "gum", "gums", "dental", "cavity", "toothache", "jaw", "wisdom tooth", "\u09A6\u09BE\u0981\u09A4", "\u09AE\u09BE\u09A1\u09BC\u09BF", "\u09A6\u09BE\u0981\u09A4\u09C7 \u09AC\u09CD\u09AF\u09A5\u09BE"],
        urgency: "Routine",
        adviceEn: "Toothache, bleeding gums, sensitivity, or jaw swelling are best checked by a Dental Surgeon before decay or infection spreads.",
        adviceBn: "\u09A6\u09BE\u0981\u09A4\u09C7 \u09AC\u09CD\u09AF\u09A5\u09BE, \u09AE\u09BE\u09A1\u09BC\u09BF \u09AB\u09CB\u09B2\u09BE/\u09B0\u0995\u09CD\u09A4 \u09AA\u09A1\u09BC\u09BE \u09AC\u09BE \u0997\u09B0\u09CD\u09A4 \u09B9\u09B2\u09C7 \u09A6\u09CD\u09B0\u09C1\u09A4 \u09A1\u09C7\u09A8\u09CD\u099F\u09BE\u09B2 \u09B8\u09BE\u09B0\u09CD\u099C\u09A8 \u09A6\u09C7\u0996\u09BF\u09AF\u09BC\u09C7 \u09A8\u09C7\u0993\u09AF\u09BC\u09BE \u09AD\u09BE\u09B2\u09CB\u0964",
        causesEn: ["Dental cavity or enamel sensitivity", "Gum inflammation (gingivitis)", "Impacted wisdom tooth"],
        causesBn: ["\u09A6\u09BE\u0981\u09A4\u09C7\u09B0 \u0995\u09CD\u09B7\u09AF\u09BC \u09AC\u09BE \u0995\u09CD\u09AF\u09BE\u09AD\u09BF\u099F\u09BF", "\u09AE\u09BE\u09A1\u09BC\u09BF\u09B0 \u09AA\u09CD\u09B0\u09A6\u09BE\u09B9", "\u0986\u0995\u09CD\u0995\u09C7\u09B2 \u09A6\u09BE\u0981\u09A4\u09C7\u09B0 \u099A\u09BE\u09AA"],
        tipsEn: ["Rinse gently with warm salt water", "Avoid very hot, cold, or sugary foods on that side", "Brush softly twice daily"],
        tipsBn: ["\u0995\u09C1\u09B8\u09C1\u09AE \u0997\u09B0\u09AE \u09B2\u09AC\u09A3-\u09AA\u09BE\u09A8\u09BF\u09A4\u09C7 \u0995\u09C1\u09B2\u0995\u09C1\u099A\u09BF \u0995\u09B0\u09C1\u09A8", "\u0985\u09A4\u09BF\u09B0\u09BF\u0995\u09CD\u09A4 \u09A0\u09BE\u09A8\u09CD\u09A1\u09BE/\u0997\u09B0\u09AE \u0993 \u09AE\u09BF\u09B7\u09CD\u099F\u09BF \u0996\u09BE\u09AC\u09BE\u09B0 \u098F\u09A1\u09BC\u09BF\u09AF\u09BC\u09C7 \u099A\u09B2\u09C1\u09A8", "\u09A8\u09B0\u09AE \u09AC\u09CD\u09B0\u09BE\u09B6 \u09A6\u09BF\u09AF\u09BC\u09C7 \u09A6\u09C1\u09AC\u09C7\u09B2\u09BE \u09A6\u09BE\u0981\u09A4 \u09AE\u09BE\u099C\u09C1\u09A8"],
        redFlagsEn: ["Rapid facial/cheek swelling with fever", "Trouble opening mouth or swallowing"],
        redFlagsBn: ["\u099C\u09CD\u09AC\u09B0\u09B8\u09B9 \u09AE\u09C1\u0996 \u09AC\u09BE \u0997\u09BE\u09B2 \u09AB\u09C1\u09B2\u09C7 \u09AF\u09BE\u0993\u09AF\u09BC\u09BE", "\u09AE\u09C1\u0996 \u0996\u09C1\u09B2\u09A4\u09C7 \u09AC\u09BE \u0997\u09BF\u09B2\u09A4\u09C7 \u0985\u09B8\u09C1\u09AC\u09BF\u09A7\u09BE"]
      },
      {
        id: "oncology",
        name: "Oncology (Cancer Care)",
        bn: "\u0985\u09A8\u0995\u09CB\u09B2\u099C\u09BF (\u0995\u09CD\u09AF\u09BE\u09A8\u09CD\u09B8\u09BE\u09B0 \u0995\u09C7\u09AF\u09BC\u09BE\u09B0)",
        keywords: ["cancer", "tumor", "lump", "biopsy", "chemo", "oncology", "\u0995\u09CD\u09AF\u09BE\u09A8\u09CD\u09B8\u09BE\u09B0", "\u099F\u09BF\u0989\u09AE\u09BE\u09B0", "\u099A\u09BE\u0995\u09BE", "\u09AC\u09BE\u09AF\u09BC\u09CB\u09AA\u09B8\u09BF"],
        urgency: "Prompt (24\u201348h)",
        adviceEn: "Any unexplained lump, biopsy report review, or oncology follow-up deserves timely evaluation by a board-certified Oncologist.",
        adviceBn: "\u0985\u09B8\u09CD\u09AC\u09BE\u09AD\u09BE\u09AC\u09BF\u0995 \u099A\u09BE\u0995\u09BE/\u099F\u09BF\u0989\u09AE\u09BE\u09B0, \u09AC\u09BE\u09AF\u09BC\u09CB\u09AA\u09B8\u09BF \u09B0\u09BF\u09AA\u09CB\u09B0\u09CD\u099F \u09B0\u09BF\u09AD\u09BF\u0989 \u09AC\u09BE \u0995\u09CD\u09AF\u09BE\u09A8\u09CD\u09B8\u09BE\u09B0 \u09AB\u09B2\u09CB-\u0986\u09AA\u09C7\u09B0 \u099C\u09A8\u09CD\u09AF \u0985\u09A8\u0995\u09CB\u09B2\u099C\u09BF\u09B8\u09CD\u099F\u09C7\u09B0 \u09B8\u09BE\u09A5\u09C7 \u09A6\u09CD\u09B0\u09C1\u09A4 \u09AA\u09B0\u09BE\u09AE\u09B0\u09CD\u09B6 \u09A8\u09BF\u09A8\u0964",
        causesEn: ["Benign cyst or fibroma (needs testing to confirm)", "Inflammatory lymph node", "Early growth requiring specialist biopsy review"],
        causesBn: ["\u09A8\u09BF\u09B0\u09C0\u09B9 \u09B8\u09BF\u09B8\u09CD\u099F \u09AC\u09BE \u099F\u09BF\u0989\u09AE\u09BE\u09B0", "\u09B2\u09BF\u09AE\u09CD\u09AB \u09A8\u09CB\u09A1\u09C7\u09B0 \u09AA\u09CD\u09B0\u09A6\u09BE\u09B9", "\u09AC\u09BF\u09B6\u09C7\u09B7\u099C\u09CD\u099E \u09AA\u09B0\u09C0\u0995\u09CD\u09B7\u09BE\u09B0 \u09AA\u09CD\u09B0\u09AF\u09BC\u09CB\u099C\u09A8 \u098F\u09AE\u09A8 \u0995\u09CB\u09B7\u09AC\u09C3\u09A6\u09CD\u09A7\u09BF"],
        tipsEn: ["Collect all prior pathology, CT/MRI, and biopsy reports", "Write down dates of symptoms or weight changes", "Consider bringing a family member for your consultation"],
        tipsBn: ["\u09B8\u09AC \u09AC\u09BE\u09AF\u09BC\u09CB\u09AA\u09B8\u09BF \u0993 \u0987\u09AE\u09C7\u099C\u09BF\u0982 \u09B0\u09BF\u09AA\u09CB\u09B0\u09CD\u099F \u09B8\u09BE\u09A5\u09C7 \u09B0\u09BE\u0996\u09C1\u09A8", "\u0989\u09AA\u09B8\u09B0\u09CD\u0997 \u09B6\u09C1\u09B0\u09C1\u09B0 \u09A4\u09BE\u09B0\u09BF\u0996 \u09B2\u09BF\u0996\u09C7 \u09B0\u09BE\u0996\u09C1\u09A8", "\u09AA\u09B0\u09BE\u09AE\u09B0\u09CD\u09B6\u09C7\u09B0 \u09B8\u09AE\u09AF\u09BC \u098F\u0995\u099C\u09A8 \u09AA\u09B0\u09BF\u09AC\u09BE\u09B0\u09C7\u09B0 \u09B8\u09A6\u09B8\u09CD\u09AF\u0995\u09C7 \u09B8\u09BE\u09A5\u09C7 \u09B0\u09BE\u0996\u09C1\u09A8"],
        redFlagsEn: ["Rapidly growing lump with unexplained weight loss", "Persistent unexplained bleeding or severe pain"],
        redFlagsBn: ["\u09A6\u09CD\u09B0\u09C1\u09A4 \u09AC\u09A1\u09BC \u09B9\u0993\u09AF\u09BC\u09BE \u099A\u09BE\u0995\u09BE \u0993 \u0993\u099C\u09A8 \u0995\u09AE\u09C7 \u09AF\u09BE\u0993\u09AF\u09BC\u09BE", "\u0985\u09B8\u09CD\u09AC\u09BE\u09AD\u09BE\u09AC\u09BF\u0995 \u09B0\u0995\u09CD\u09A4\u09AA\u09BE\u09A4 \u09AC\u09BE \u09A4\u09C0\u09AC\u09CD\u09B0 \u09AC\u09CD\u09AF\u09A5\u09BE"]
      },
      {
        id: "physiotherapy",
        name: "Physiotherapy & Rehab",
        bn: "\u09AB\u09BF\u099C\u09BF\u0993\u09A5\u09C7\u09B0\u09BE\u09AA\u09BF \u0993 \u09AA\u09C1\u09A8\u09B0\u09CD\u09AC\u09BE\u09B8\u09A8",
        keywords: ["physio", "therapy", "rehab", "stiff", "frozen shoulder", "sciatica", "posture", "recovery", "\u09AB\u09BF\u099C\u09BF\u0993", "\u09AB\u09BF\u099C\u09BF\u0993\u09A5\u09C7\u09B0\u09BE\u09AA\u09BF", "\u09AC\u09CD\u09AF\u09BE\u09AF\u09BC\u09BE\u09AE", "\u099C\u09AE\u09C7 \u09AF\u09BE\u0993\u09AF\u09BC\u09BE"],
        urgency: "Routine",
        adviceEn: "Muscle stiffness, frozen shoulder, sciatica, or post-injury recovery benefit greatly from guided assessment by a Physiotherapist.",
        adviceBn: "\u09AE\u09BE\u0982\u09B8\u09AA\u09C7\u09B6\u09BF\u09B0 \u099C\u09A1\u09BC\u09A4\u09BE, \u09AB\u09CD\u09B0\u09CB\u099C\u09C7\u09A8 \u09B6\u09CB\u09B2\u09CD\u09A1\u09BE\u09B0, \u09B8\u09BE\u09AF\u09BC\u09BE\u099F\u09BF\u0995\u09BE \u09AC\u09BE \u0986\u0998\u09BE\u09A4 \u09AA\u09B0\u09AC\u09B0\u09CD\u09A4\u09C0 \u09B8\u09C1\u09B8\u09CD\u09A5\u09A4\u09BE\u09B0 \u099C\u09A8\u09CD\u09AF \u09AB\u09BF\u099C\u09BF\u0993\u09A5\u09C7\u09B0\u09BE\u09AA\u09BF\u09B8\u09CD\u099F \u09A6\u09C7\u0996\u09BE\u09A8\u09CB \u0996\u09C1\u09AC\u0987 \u0995\u09BE\u09B0\u09CD\u09AF\u0995\u09B0\u0964",
        causesEn: ["Muscular tightness or sedentary posture", "Repetitive movement strain", "Post-fracture or surgery stiffness"],
        causesBn: ["\u09AA\u09C7\u09B6\u09BF\u09B0 \u099F\u09BE\u09A8 \u09AC\u09BE \u09A6\u09C0\u09B0\u09CD\u0998\u0995\u09CD\u09B7\u09A3 \u09AC\u09B8\u09C7 \u09A5\u09BE\u0995\u09BE", "\u098F\u0995\u0987 \u0995\u09BE\u099C\u09C7\u09B0 \u09AA\u09C1\u09A8\u09B0\u09BE\u09AC\u09C3\u09A4\u09CD\u09A4 \u099A\u09BE\u09AA", "\u0986\u0998\u09BE\u09A4 \u09AC\u09BE \u0985\u09AA\u09BE\u09B0\u09C7\u09B6\u09A8 \u09AA\u09B0\u09AC\u09B0\u09CD\u09A4\u09C0 \u099C\u09A1\u09BC\u09A4\u09BE"],
        tipsEn: ["Use gentle heat before light stretching", "Do not force painful movements", "Adjust chair and desk ergonomics"],
        tipsBn: ["\u09B9\u09BE\u09B2\u0995\u09BE \u09B8\u09CD\u099F\u09CD\u09B0\u09C7\u099A\u09BF\u0982\u09AF\u09BC\u09C7\u09B0 \u0986\u0997\u09C7 \u0997\u09B0\u09AE \u09B8\u09C7\u0981\u0995 \u09A8\u09BF\u09A8", "\u09AC\u09CD\u09AF\u09A5\u09BE \u09AC\u09BE\u09A1\u09BC\u09C7 \u098F\u09AE\u09A8 \u09A8\u09A1\u09BC\u09BE\u099A\u09A1\u09BC\u09BE \u099C\u09CB\u09B0 \u0995\u09B0\u09C7 \u0995\u09B0\u09AC\u09C7\u09A8 \u09A8\u09BE", "\u09AC\u09B8\u09BE\u09B0 \u09AD\u0999\u09CD\u0997\u09BF \u09A0\u09BF\u0995 \u0995\u09B0\u09C1\u09A8"],
        redFlagsEn: ["Sudden progressive weakness in limbs", "Loss of bladder/bowel control"],
        redFlagsBn: ["\u09B9\u09A0\u09BE\u09CE \u09B9\u09BE\u09A4-\u09AA\u09BE \u09A6\u09C1\u09B0\u09CD\u09AC\u09B2 \u09B9\u09AF\u09BC\u09C7 \u09AF\u09BE\u0993\u09AF\u09BC\u09BE", "\u09AA\u09CD\u09B0\u09B8\u09CD\u09B0\u09BE\u09AC-\u09AA\u09BE\u09AF\u09BC\u0996\u09BE\u09A8\u09BE\u09B0 \u09A8\u09BF\u09AF\u09BC\u09A8\u09CD\u09A4\u09CD\u09B0\u09A3 \u09B9\u09BE\u09B0\u09BE\u09A8\u09CB"]
      },
      {
        id: "psychiatry",
        name: "Psychiatry & Mental Health",
        bn: "\u09B8\u09BE\u0987\u0995\u09BF\u09AF\u09BC\u09BE\u099F\u09CD\u09B0\u09BF (\u09AE\u09BE\u09A8\u09B8\u09BF\u0995 \u09B8\u09CD\u09AC\u09BE\u09B8\u09CD\u09A5\u09CD\u09AF)",
        keywords: ["anxiety", "depression", "stress", "panic", "sleep", "insomnia", "sad", "mental", "overthinking", "fear", "\u09AE\u09BE\u09A8\u09B8\u09BF\u0995", "\u0998\u09C1\u09AE", "\u099A\u09BF\u09A8\u09CD\u09A4\u09BE", "\u09A6\u09C1\u09B6\u09CD\u099A\u09BF\u09A8\u09CD\u09A4\u09BE", "\u09B9\u09A4\u09BE\u09B6\u09BE", "\u0985\u09A8\u09BF\u09A6\u09CD\u09B0\u09BE"],
        urgency: "Routine",
        adviceEn: "Ongoing stress, anxiety, low mood, panic episodes, or poor sleep are real health concerns \u2014 speaking with a Psychiatrist in a private, supportive session helps enormously.",
        adviceBn: "\u0985\u09A4\u09BF\u09B0\u09BF\u0995\u09CD\u09A4 \u09A6\u09C1\u09B6\u09CD\u099A\u09BF\u09A8\u09CD\u09A4\u09BE, \u09AE\u09BE\u09A8\u09B8\u09BF\u0995 \u099A\u09BE\u09AA, \u0998\u09C1\u09AE\u09C7\u09B0 \u09B8\u09AE\u09B8\u09CD\u09AF\u09BE \u09AC\u09BE \u09AE\u09A8 \u0996\u09BE\u09B0\u09BE\u09AA \u09A6\u09C0\u09B0\u09CD\u0998\u09B8\u09CD\u09A5\u09BE\u09AF\u09BC\u09C0 \u09B9\u09B2\u09C7 \u098F\u0995\u099C\u09A8 \u09AE\u09A8\u09CB\u09B0\u09CB\u0997 \u09AC\u09BF\u09B6\u09C7\u09B7\u099C\u09CD\u099E\u09C7\u09B0 (\u09B8\u09BE\u0987\u0995\u09BF\u09AF\u09BC\u09BE\u099F\u09CD\u09B0\u09BF\u09B8\u09CD\u099F) \u09B8\u09BE\u09A5\u09C7 \u0995\u09A5\u09BE \u09AC\u09B2\u09BE \u0996\u09C1\u09AC\u0987 \u0989\u09AA\u0995\u09BE\u09B0\u09C0\u0964",
        causesEn: ["Chronic stress or burnout", "Anxiety or depressive disorder", "Disrupted sleep rhythm"],
        causesBn: ["\u09A6\u09C0\u09B0\u09CD\u0998\u09AE\u09C7\u09AF\u09BC\u09BE\u09A6\u09BF \u09AE\u09BE\u09A8\u09B8\u09BF\u0995 \u099A\u09BE\u09AA", "\u0985\u09CD\u09AF\u09BE\u0982\u099C\u09BE\u0987\u099F\u09BF \u09AC\u09BE \u09A1\u09BF\u09AA\u09CD\u09B0\u09C7\u09B6\u09A8", "\u0998\u09C1\u09AE\u09C7\u09B0 \u0985\u09A8\u09BF\u09AF\u09BC\u09AE"],
        tipsEn: ["Try slow box breathing (4s in, 4s hold, 4s out)", "Keep a consistent sleep window with less late caffeine", "Talk openly with someone you trust"],
        tipsBn: ["\u09A7\u09C0\u09B0\u09C7 \u09A7\u09C0\u09B0\u09C7 \u0997\u09AD\u09C0\u09B0 \u09B6\u09CD\u09AC\u09BE\u09B8 \u09A8\u09C7\u0993\u09AF\u09BC\u09BE\u09B0 \u09AC\u09CD\u09AF\u09BE\u09AF\u09BC\u09BE\u09AE \u0995\u09B0\u09C1\u09A8", "\u09B0\u09BE\u09A4\u09C7\u09B0 \u09A6\u09BF\u0995\u09C7 \u099A\u09BE/\u0995\u09AB\u09BF \u0995\u09AE\u09BF\u09AF\u09BC\u09C7 \u09A8\u09BF\u09B0\u09CD\u09A6\u09BF\u09B7\u09CD\u099F \u09B8\u09AE\u09AF\u09BC\u09C7 \u0998\u09C1\u09AE\u09BE\u09A8", "\u09AC\u09BF\u09B6\u09CD\u09AC\u09B8\u09CD\u09A4 \u0995\u09BE\u09B0\u09CB \u09B8\u09BE\u09A5\u09C7 \u09AE\u09A8\u09C7\u09B0 \u0995\u09A5\u09BE \u09AC\u09B2\u09C1\u09A8"],
        redFlagsEn: ["Thoughts of self-harm or feeling unsafe", "Severe panic or inability to sleep for several days"],
        redFlagsBn: ["\u09A8\u09BF\u099C\u09C7\u09B0 \u0995\u09CD\u09B7\u09A4\u09BF \u0995\u09B0\u09BE\u09B0 \u099A\u09BF\u09A8\u09CD\u09A4\u09BE \u0986\u09B8\u09BE", "\u099F\u09BE\u09A8\u09BE \u0995\u09AF\u09BC\u09C7\u0995\u09A6\u09BF\u09A8 \u0998\u09C1\u09AE\u09BE\u09A4\u09C7 \u09A8\u09BE \u09AA\u09BE\u09B0\u09BE \u09AC\u09BE \u09A4\u09C0\u09AC\u09CD\u09B0 \u09AA\u09CD\u09AF\u09BE\u09A8\u09BF\u0995"]
      },
      {
        id: "general-medicine",
        name: "General Medicine",
        bn: "\u099C\u09C7\u09A8\u09BE\u09B0\u09C7\u09B2 \u09AE\u09C7\u09A1\u09BF\u09B8\u09BF\u09A8 (\u09B8\u09BE\u09A7\u09BE\u09B0\u09A3 \u09B0\u09CB\u0997)",
        keywords: ["fever", "cold", "flu", "viral", "weak", "weakness", "fatigue", "body ache", "dengue", "typhoid", "infection", "tired", "jor", "jwar", "\u099C\u09CD\u09AC\u09B0", "\u09A0\u09BE\u09A8\u09CD\u09A1\u09BE", "\u09B8\u09B0\u09CD\u09A6\u09BF", "\u09A6\u09C1\u09B0\u09CD\u09AC\u09B2", "\u0995\u09CD\u09B2\u09BE\u09A8\u09CD\u09A4", "\u0997\u09BE \u09AC\u09CD\u09AF\u09A5\u09BE", "\u09A1\u09C7\u0999\u09CD\u0997\u09C1"],
        urgency: "Routine",
        adviceEn: "For fever, body ache, cold/flu, fatigue, or general checkups, a General Medicine specialist is the right first doctor to evaluate you and guide tests if needed.",
        adviceBn: "\u099C\u09CD\u09AC\u09B0, \u09B8\u09B0\u09CD\u09A6\u09BF, \u0997\u09BE \u09AC\u09CD\u09AF\u09A5\u09BE, \u09A6\u09C1\u09B0\u09CD\u09AC\u09B2\u09A4\u09BE \u09AC\u09BE \u09B8\u09BE\u09A7\u09BE\u09B0\u09A3 \u09B8\u09CD\u09AC\u09BE\u09B8\u09CD\u09A5\u09CD\u09AF \u09AA\u09B0\u09C0\u0995\u09CD\u09B7\u09BE\u09B0 \u099C\u09A8\u09CD\u09AF \u099C\u09C7\u09A8\u09BE\u09B0\u09C7\u09B2 \u09AE\u09C7\u09A1\u09BF\u09B8\u09BF\u09A8 \u09AC\u09BF\u09B6\u09C7\u09B7\u099C\u09CD\u099E \u09A6\u09C7\u0996\u09BE\u09A8\u09CB \u09B8\u09AC\u099A\u09C7\u09AF\u09BC\u09C7 \u09AD\u09BE\u09B2\u09CB\u0964",
        causesEn: ["Seasonal viral infection or flu", "Dehydration, fatigue, or nutritional gap", "Bacterial infection if fever persists"],
        causesBn: ["\u09B8\u09BF\u099C\u09A8\u09BE\u09B2 \u09AD\u09BE\u0987\u09B0\u09BE\u09B2 \u099C\u09CD\u09AC\u09B0 \u09AC\u09BE \u09B8\u09B0\u09CD\u09A6\u09BF", "\u09AA\u09BE\u09A8\u09BF\u09B6\u09C2\u09A8\u09CD\u09AF\u09A4\u09BE \u09AC\u09BE \u0995\u09CD\u09B2\u09BE\u09A8\u09CD\u09A4\u09BF", "\u09A6\u09C0\u09B0\u09CD\u0998\u09B8\u09CD\u09A5\u09BE\u09AF\u09BC\u09C0 \u099C\u09CD\u09AC\u09B0\u09C7\u09B0 \u0995\u09CD\u09B7\u09C7\u09A4\u09CD\u09B0\u09C7 \u09B8\u0982\u0995\u09CD\u09B0\u09AE\u09A3"],
        tipsEn: ["Drink plenty of fluids and get full rest", "Record temperature every 6\u20138 hours", "Avoid self-starting antibiotics without a doctor"],
        tipsBn: ["\u09AA\u09B0\u09CD\u09AF\u09BE\u09AA\u09CD\u09A4 \u09AA\u09BE\u09A8\u09BF/\u09A4\u09B0\u09B2 \u09AA\u09BE\u09A8 \u0995\u09B0\u09C1\u09A8 \u0993 \u09AC\u09BF\u09B6\u09CD\u09B0\u09BE\u09AE \u09A8\u09BF\u09A8", "\u09EC\u2013\u09EE \u0998\u09A3\u09CD\u099F\u09BE \u09AA\u09B0\u09AA\u09B0 \u099C\u09CD\u09AC\u09B0 \u09AE\u09BE\u09AA\u09C1\u09A8", "\u09A1\u09BE\u0995\u09CD\u09A4\u09BE\u09B0\u09C7\u09B0 \u09AA\u09B0\u09BE\u09AE\u09B0\u09CD\u09B6 \u099B\u09BE\u09A1\u09BC\u09BE \u0985\u09CD\u09AF\u09BE\u09A8\u09CD\u099F\u09BF\u09AC\u09BE\u09AF\u09BC\u09CB\u099F\u09BF\u0995 \u0996\u09BE\u09AC\u09C7\u09A8 \u09A8\u09BE"],
        redFlagsEn: ["High fever lasting more than 3 days", "Severe headache, bleeding spots, or breathing trouble"],
        redFlagsBn: ["\u09E9 \u09A6\u09BF\u09A8\u09C7\u09B0 \u09AC\u09C7\u09B6\u09BF \u0989\u099A\u09CD\u099A \u099C\u09CD\u09AC\u09B0 \u09A5\u09BE\u0995\u09BE", "\u09A4\u09C0\u09AC\u09CD\u09B0 \u09AE\u09BE\u09A5\u09BE\u09AC\u09CD\u09AF\u09A5\u09BE, \u09B0\u200D\u09CD\u09AF\u09BE\u09B6/\u09B0\u0995\u09CD\u09A4\u09AA\u09BE\u09A4 \u09AC\u09BE \u09B6\u09CD\u09AC\u09BE\u09B8\u0995\u09B7\u09CD\u099F"]
      }
    ];
    const matchedDeptRule = deptRules.find(
      (r) => r.keywords.some((kw) => lower.includes(kw.toLowerCase()))
    );
    if (matchedDeptRule) {
      draft.departmentId = matchedDeptRule.id;
      if (!draft.reason) draft.reason = rawMsg.slice(0, 280);
    }
    const formatDoctorSchedule = (d) => {
      const onlineSlots = d.slots.filter((s) => s.available && s.mode === "Online Video");
      const offlineSlots = d.slots.filter((s) => s.available && s.mode === "In-Person");
      const onlineText = onlineSlots.length > 0 ? onlineSlots.map((s) => `${s.day} ${s.time}`).join(", ") : d.modes.includes("Online Video") ? "5:00 PM \u2013 9:00 PM" : t("\u0989\u09AA\u09B2\u09AC\u09CD\u09A7 \u09A8\u09AF\u09BC", "Not available");
      const offlineText = offlineSlots.length > 0 ? offlineSlots.map((s) => `${s.day} ${s.time}`).join(", ") : d.modes.includes("In-Person") ? "10:00 AM \u2013 2:00 PM" : t("\u0989\u09AA\u09B2\u09AC\u09CD\u09A7 \u09A8\u09AF\u09BC", "Not available");
      return { onlineSlots, offlineSlots, onlineText, offlineText };
    };
    const explicitDoctor = db.doctors.find((d) => {
      if (d.suspended) return false;
      const fullNorm = d.name.toLowerCase().replace(/^dr\.\s*/, "").trim();
      if (lower.includes(fullNorm) || lower.includes(d.name.toLowerCase())) return true;
      const tokens = fullNorm.split(/\s+/).filter((tok) => tok.length >= 4);
      return tokens.some((tok) => new RegExp(`\\b${tok}\\b`, "i").test(lower));
    });
    if (explicitDoctor) {
      draft.doctorId = explicitDoctor.id;
      draft.departmentId = explicitDoctor.departmentId;
      if (!draft.city) draft.city = explicitDoctor.city;
    }
    const wantsOnline = /\b(online|video|telehealth|অনলাইন|ভিডিও)\b/i.test(rawMsg) || lower.includes("\u0985\u09A8\u09B2\u09BE\u0987\u09A8") || lower.includes("\u09AD\u09BF\u09A1\u09BF\u0993");
    const wantsOffline = /\b(offline|in-person|in person|chamber|hospital|visit|অফলাইন|চেম্বার|সরাসরি)\b/i.test(rawMsg) || lower.includes("\u0985\u09AB\u09B2\u09BE\u0987\u09A8") || lower.includes("\u099A\u09C7\u09AE\u09CD\u09AC\u09BE\u09B0");
    if (wantsOnline && !wantsOffline) draft.mode = "Online Video";
    else if (wantsOffline && !wantsOnline) draft.mode = "In-Person";
    const asciiMsg = rawMsg.replace(
      /[০-৯]/g,
      (ch) => String("\u09E6\u09E7\u09E8\u09E9\u09EA\u09EB\u09EC\u09ED\u09EE\u09EF".indexOf(ch))
    );
    const asciiLower = asciiMsg.toLowerCase();
    const parseExplicitTime = () => {
      const match12 = asciiMsg.match(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/i);
      if (match12) {
        const hr = Number(match12[1]);
        const min = match12[2] || "00";
        const mer = match12[3].toLowerCase().startsWith("p") ? "PM" : "AM";
        if (hr >= 1 && hr <= 12 && Number(min) <= 59) {
          return `${hr}:${min} ${mer}`;
        }
      }
      const bnPeriodMatch = asciiLower.match(
        /(সকাল|সকালে|ভোর|দুপুর|দুপুরে|বিকাল|বিকালে|বিকেল|বিকেলে|সন্ধ্যা|সন্ধ্যায়|রাত|রাতে|sokal|sokale|dupur|dupure|bikal|bikale|bikel|shondha|sondha|rat|rate|raat)\s*(\d{1,2})(?:[:.](\d{2}))?/i
      );
      if (bnPeriodMatch) {
        const period = bnPeriodMatch[1];
        let hr = Number(bnPeriodMatch[2]);
        const min = bnPeriodMatch[3] || "00";
        const isMorning = /সকাল|ভোর|sokal/.test(period);
        if (hr >= 1 && hr <= 12 && Number(min) <= 59) {
          const mer = isMorning && hr < 12 ? "AM" : "PM";
          return `${hr}:${min} ${mer}`;
        }
      }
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
        if (draft.active) {
          return `${rawHr}:${min} ${rawHr >= 8 && rawHr <= 11 ? "AM" : "PM"}`;
        }
      }
      return void 0;
    };
    const parsedTime = parseExplicitTime();
    if (parsedTime) draft.time = parsedTime;
    const wantsQuickBooking = /\b(any doctor|any specialist|any time|anytime|any slot|first available|earliest|asap|book now|book it|confirm now|jekono|ekhon|taratari)\b/i.test(
      asciiLower
    ) || lower.includes("\u09AF\u09C7\u0995\u09CB\u09A8\u09CB") || lower.includes("\u09AF\u09C7\u0995\u09CB\u09A8") || lower.includes("\u09AF\u09C7 \u0995\u09CB\u09A8\u09CB") || lower.includes("\u09A4\u09BE\u09A1\u09BC\u09BE\u09A4\u09BE\u09A1\u09BC\u09BF") || lower.includes("\u098F\u0996\u09A8\u0987 \u09AC\u09C1\u0995") || lower.includes("\u09AA\u09CD\u09B0\u09A5\u09AE \u09B8\u09CD\u09B2\u099F");
    const parseDateLabel = () => {
      const isoMatch = rawMsg.match(/\b(\d{4}-\d{2}-\d{2})\b/);
      if (isoMatch) {
        const dt = /* @__PURE__ */ new Date(`${isoMatch[1]}T12:00:00`);
        if (!Number.isNaN(dt.getTime())) {
          return dt.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
        }
      }
      const dayMonthMatch = rawMsg.match(/\b(\d{1,2})\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*/i);
      if (dayMonthMatch) {
        return `${dayMonthMatch[1].padStart(2, "0")} ${dayMonthMatch[2].slice(0, 3).replace(/^./, (c) => c.toUpperCase())} 2026`;
      }
      if (lower.includes("day after") || lower.includes("\u09AA\u09B0\u09B6\u09C1") || /\bporshu\b/i.test(lower)) {
        return new Date(Date.now() + 2 * 864e5).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
      }
      if (lower.includes("today") || lower.includes("\u0986\u099C\u0995\u09C7") || /\b(ajke|aj)\b/i.test(lower)) {
        return (/* @__PURE__ */ new Date()).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
      }
      if (lower.includes("tomorrow") || lower.includes("\u0986\u0997\u09BE\u09AE\u09C0\u0995\u09BE\u09B2") || /(^|\s)কাল(\s|$)/.test(lower) || /\b(kal|kalke|agamikal)\b/i.test(lower)) {
        return new Date(Date.now() + 864e5).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
      }
      return void 0;
    };
    const parsedDate = parseDateLabel();
    if (parsedDate) draft.date = parsedDate;
    if (/\b(cancel booking|reset|stop|nevermind)\b/i.test(lower) || lower.includes("\u09AC\u09BE\u09A4\u09BF\u09B2")) {
      res.json({
        lang,
        draft: null,
        reply: t(
          "\u09A0\u09BF\u0995 \u0986\u099B\u09C7, \u09AC\u09C1\u0995\u09BF\u0982 \u09AA\u09CD\u09B0\u0995\u09CD\u09B0\u09BF\u09AF\u09BC\u09BE\u099F\u09BF \u09AC\u09BE\u09A4\u09BF\u09B2 \u0995\u09B0\u09BE \u09B9\u09AF\u09BC\u09C7\u099B\u09C7\u0964 \u0986\u09AA\u09A8\u09BF \u0985\u09A8\u09CD\u09AF \u0995\u09CB\u09A8\u09CB \u09AA\u09CD\u09B0\u09B6\u09CD\u09A8 \u0995\u09B0\u09A4\u09C7 \u09AC\u09BE \u09A8\u09A4\u09C1\u09A8 \u0995\u09B0\u09C7 \u0985\u09CD\u09AF\u09BE\u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F\u09AE\u09C7\u09A8\u09CD\u099F \u09AC\u09C1\u0995 \u0995\u09B0\u09A4\u09C7 \u09AA\u09BE\u09B0\u09C7\u09A8\u0964",
          "Okay, I cleared the booking request. Ask me anything else or start a new appointment anytime."
        ),
        recommendedDoctors: []
      });
      return;
    }
    const askingVitals = ["vital", "blood pressure", "bp", "heart rate", "glucose", "bmi", "sugar", "\u09AA\u09CD\u09B0\u09C7\u09B8\u09BE\u09B0", "\u09B8\u09C1\u0997\u09BE\u09B0"].some(
      (kw) => lower.includes(kw)
    ) && (lower.includes("my") || lower.includes("amar") || lower.includes("\u0986\u09AE\u09BE\u09B0") || lower.includes("check") || lower.includes("trend") || lower.includes("\u0995\u09C7\u09AE\u09A8"));
    if (askingVitals && !draft.active) {
      if (!patient) {
        res.json({
          lang,
          requiresAuth: true,
          redirectToLogin: false,
          reply: t(
            "\u0986\u09AA\u09A8\u09BE\u09B0 \u09A1\u09C7\u0987\u09B2\u09BF \u09AD\u09BE\u0987\u099F\u09BE\u09B2 (BP, Heart Rate, Glucose, BMI) \u09A6\u09C7\u0996\u09A4\u09C7 \u0985\u09A8\u09C1\u0997\u09CD\u09B0\u09B9 \u0995\u09B0\u09C7 \u0986\u0997\u09C7 Patient Account \u098F \u09B2\u0997\u0987\u09A8 \u0995\u09B0\u09C1\u09A8\u0964",
            "Please sign in to your Patient Account to view your daily vitals trend."
          ),
          recommendedDoctors: []
        });
        return;
      }
      const vitals = db.vitals.filter((v) => v.patientId === patient.id).sort((a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt));
      if (vitals.length === 0) {
        res.json({
          lang,
          reply: t(
            `${patient.name}, \u0986\u09AA\u09A8\u09BE\u09B0 \u098F\u0996\u09A8\u09CB \u0995\u09CB\u09A8\u09CB \u09A1\u09C7\u0987\u09B2\u09BF \u09AD\u09BE\u0987\u099F\u09BE\u09B2 \u09B8\u09C7\u09AD \u0995\u09B0\u09BE \u09A8\u09C7\u0987\u0964 Patient Portal \u09A5\u09C7\u0995\u09C7 \u0986\u09AA\u09A8\u09BE\u09B0 \u09B0\u09BF\u09A1\u09BF\u0982 \u0986\u09AA\u09A1\u09C7\u099F \u0995\u09B0\u09C1\u09A8, \u0986\u09AE\u09BF \u09B8\u09BE\u09A5\u09C7 \u09B8\u09BE\u09A5\u09C7 \u099C\u09BE\u09A8\u09BF\u09AF\u09BC\u09C7 \u09A6\u09C7\u09AC \u09AD\u09BE\u09B2\u09CB\u09B0 \u09A6\u09BF\u0995\u09C7 \u09AF\u09BE\u099A\u09CD\u099B\u09C7 \u09A8\u09BE \u0996\u09BE\u09B0\u09BE\u09AA\u09C7\u09B0 \u09A6\u09BF\u0995\u09C7\u0964`,
            `${patient.name}, you have not logged any daily vitals yet. Update your Blood Pressure, Heart Rate, Fasting Glucose, and BMI in the Patient Portal and I will analyze your trend right away.`
          ),
          recommendedDoctors: []
        });
        return;
      }
      const analysis = evaluateVitals(vitals[0], vitals[1] ?? null);
      res.json({
        lang,
        reply: t(analysis.summaryBn, analysis.summaryEn),
        vitalsSummary: analysis,
        recommendedDoctors: db.doctors.filter((d) => !d.suspended && d.departmentId === analysis.recommendedDepartmentId).slice(0, 2)
      });
      return;
    }
    const isBookingTrigger = draft.active || [
      "book",
      "booking",
      "boking",
      "bokking",
      "booke",
      "bok ",
      "appointment",
      "appoinment",
      "apointment",
      "apoinment",
      "apointmnt",
      "appoinmnt",
      "schedule",
      "slot",
      "reserve",
      "serial",
      "see doctor",
      "see a doctor",
      "need doctor",
      "need a doctor",
      "consult a doctor",
      "daktar dekhate",
      "daktar dekhabo",
      "doctor lagbe",
      "daktar lagbe",
      "\u09AC\u09C1\u0995",
      "\u0985\u09CD\u09AF\u09BE\u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F\u09AE\u09C7\u09A8\u09CD\u099F",
      "\u0985\u09CD\u09AF\u09BE\u09AA\u09CB\u09AF\u09BC\u09C7\u09A8\u09CD\u099F\u09AE\u09C7\u09A8\u09CD\u099F",
      "\u098F\u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F\u09AE\u09C7\u09A8\u09CD\u099F",
      "\u09B8\u09BF\u09B0\u09BF\u09AF\u09BC\u09BE\u09B2",
      "\u09A6\u09C7\u0996\u09BE\u09A4\u09C7 \u099A\u09BE\u0987",
      "\u09A6\u09C7\u0996\u09BE\u09AC\u09CB",
      "dekhate",
      "dekhabo"
    ].some((kw) => lower.includes(kw));
    const deptId = draft.departmentId || matchedDeptRule?.id;
    const deptRule = deptRules.find((r) => r.id === deptId);
    const problemOptions = lang === "bn" ? ["\u099C\u09CD\u09AC\u09B0 \u0993 \u0995\u09BE\u09B6\u09BF", "\u09AC\u09C1\u0995\u09C7 \u09AC\u09CD\u09AF\u09A5\u09BE / \u09AA\u09CD\u09B0\u09C7\u09B8\u09BE\u09B0", "\u09AE\u09BE\u09A5\u09BE\u09AC\u09CD\u09AF\u09A5\u09BE / \u09AE\u09BE\u0987\u0997\u09CD\u09B0\u09C7\u09A8", "\u09B6\u09BF\u09B6\u09C1 \u09B8\u09AE\u09B8\u09CD\u09AF\u09BE", "\u09A4\u09CD\u09AC\u0995\u09C7\u09B0 \u09B8\u09AE\u09B8\u09CD\u09AF\u09BE", "\u0997\u09CD\u09AF\u09BE\u09B8\u09CD\u099F\u09CD\u09B0\u09BF\u0995 / \u09AA\u09C7\u099F\u09AC\u09CD\u09AF\u09A5\u09BE", "\u09B9\u09BE\u0981\u099F\u09C1 / \u0995\u09CB\u09AE\u09B0 \u09AC\u09CD\u09AF\u09A5\u09BE", "\u09A1\u09BE\u09AF\u09BC\u09BE\u09AC\u09C7\u099F\u09BF\u09B8 / \u09A5\u09BE\u0987\u09B0\u09AF\u09BC\u09C7\u09A1"] : ["Fever & Cough", "Chest Pain / BP", "Headache / Migraine", "Child Care", "Skin / Allergy", "Stomach / Gastric", "Joint / Back Pain", "Diabetes / Thyroid"];
    if (isBookingTrigger) {
      if (!patient || patient.role !== "patient") {
        res.json({
          lang,
          draft: null,
          requiresAuth: true,
          redirectToLogin: false,
          reply: t(
            "\u0985\u09CD\u09AF\u09BE\u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F\u09AE\u09C7\u09A8\u09CD\u099F \u09AC\u09C1\u0995 \u0995\u09B0\u09BE\u09B0 \u099C\u09A8\u09CD\u09AF \u0985\u09A8\u09C1\u0997\u09CD\u09B0\u09B9 \u0995\u09B0\u09C7 \u0986\u0997\u09C7 \u0986\u09AA\u09A8\u09BE\u09B0 **Patient Account** \u098F \u09B2\u0997\u0987\u09A8 \u0995\u09B0\u09C1\u09A8\u0964 \u09A8\u09BF\u099A\u09C7\u09B0 \u09AC\u09BE\u099F\u09A8\u09C7 \u0995\u09CD\u09B2\u09BF\u0995 \u0995\u09B0\u09C7 \u09B2\u0997\u0987\u09A8 \u0995\u09B0\u09B2\u09C7\u0987 \u0986\u09AE\u09BF \u09B8\u09BE\u09A5\u09C7 \u09B8\u09BE\u09A5\u09C7 \u0986\u09AA\u09A8\u09BE\u09B0 \u0985\u09CD\u09AF\u09BE\u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F\u09AE\u09C7\u09A8\u09CD\u099F \u09AC\u09C1\u0995 \u0995\u09B0\u09C7 \u09A6\u09C7\u09AC\u0964",
            "Please sign in to your **Patient Account** first so I can confirm and save your appointment. Tap the button below to log in."
          ),
          recommendedDoctors: []
        });
        return;
      }
      draft.active = true;
      if (!draft.city && !deptId && !draft.doctorId) {
        res.json({
          lang,
          draft,
          bookingStep: "city-and-problem",
          cityOptions: cityList,
          problemOptions,
          reply: t(
            "\u0985\u09CD\u09AF\u09BE\u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F\u09AE\u09C7\u09A8\u09CD\u099F \u09AC\u09C1\u0995 \u0995\u09B0\u09BE\u09B0 \u099C\u09A8\u09CD\u09AF \u0985\u09A8\u09C1\u0997\u09CD\u09B0\u09B9 \u0995\u09B0\u09C7 \u0986\u09AE\u09BE\u0995\u09C7 \u09A6\u09C1\u099F\u09BF \u09A4\u09A5\u09CD\u09AF \u09A6\u09BF\u09A8:\n\n\u09E7) \u0986\u09AA\u09A8\u09BF **\u0995\u09CB\u09A8 \u09B6\u09B9\u09B0\u09C7** \u09A1\u09BE\u0995\u09CD\u09A4\u09BE\u09B0 \u09A6\u09C7\u0996\u09BE\u09A4\u09C7 \u099A\u09BE\u09A8?\n\u09E8) \u0986\u09AA\u09A8\u09BE\u09B0 **\u0995\u09C0 \u09B8\u09AE\u09B8\u09CD\u09AF\u09BE** \u09B9\u099A\u09CD\u099B\u09C7 (\u09AF\u09BE\u09B0 \u099C\u09A8\u09CD\u09AF \u09A1\u09BE\u0995\u09CD\u09A4\u09BE\u09B0 \u09A6\u09C7\u0996\u09BE\u09AC\u09C7\u09A8)?\n\n\u09A4\u09A5\u09CD\u09AF\u0997\u09C1\u09B2\u09CB \u09AC\u09B2\u09B2\u09C7 \u0986\u09AE\u09BF \u0986\u09AA\u09A8\u09BE\u09B0 \u09B8\u09AE\u09B8\u09CD\u09AF\u09BE\u09B0 \u099C\u09A8\u09CD\u09AF \u09B8\u09C7\u09B0\u09BE \u09AC\u09BF\u09B6\u09C7\u09B7\u099C\u09CD\u099E \u0993 \u09A4\u09BE\u0981\u09A6\u09C7\u09B0 **\u0985\u09A8\u09B2\u09BE\u0987\u09A8 \u0993 \u0985\u09AB\u09B2\u09BE\u0987\u09A8 \u09B8\u09AE\u09AF\u09BC\u09B8\u09C2\u099A\u09BF** \u09B8\u09BE\u099C\u09C7\u09B8\u09CD\u099F \u0995\u09B0\u09AC\u0964",
            "To help you book the right specialist, please tell me two things:\n\n1) Which **city** would you like to book in?\n2) What **health problem or symptom** do you need to see a doctor for?\n\nOnce you share both, I will suggest matching specialists along with their **Online and Offline timings**."
          ),
          recommendedDoctors: []
        });
        return;
      }
      if (!draft.city) {
        const deptNameText = deptRule ? lang === "bn" ? deptRule.bn : deptRule.name : t("\u09AC\u09BF\u09B6\u09C7\u09B7\u099C\u09CD\u099E", "specialist");
        res.json({
          lang,
          draft,
          bookingStep: "city",
          cityOptions: cityList,
          reply: t(
            `\u0986\u09AA\u09A8\u09BE\u09B0 \u09B8\u09AE\u09B8\u09CD\u09AF\u09BE\u09B0 \u099C\u09A8\u09CD\u09AF **${deptNameText}** \u09A6\u09C7\u0996\u09BE\u09A8\u09CB \u09B8\u09AC\u099A\u09C7\u09AF\u09BC\u09C7 \u09AD\u09BE\u09B2\u09CB \u09B9\u09AC\u09C7\u0964

\u098F\u0996\u09A8 \u09A6\u09AF\u09BC\u09BE \u0995\u09B0\u09C7 \u099C\u09BE\u09A8\u09BE\u09A8 \u0986\u09AA\u09A8\u09BF **\u0995\u09CB\u09A8 \u09B6\u09B9\u09B0\u09C7** \u0985\u09CD\u09AF\u09BE\u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F\u09AE\u09C7\u09A8\u09CD\u099F \u09AC\u09C1\u0995 \u0995\u09B0\u09A4\u09C7 \u099A\u09BE\u09A8? \u0986\u09AE\u09BF \u09B8\u09C7\u0987 \u09B6\u09B9\u09B0\u09C7\u09B0 \u09B8\u09C7\u09B0\u09BE \u09A1\u09BE\u0995\u09CD\u09A4\u09BE\u09B0\u09A6\u09C7\u09B0 **\u0985\u09A8\u09B2\u09BE\u0987\u09A8 \u0993 \u0985\u09AB\u09B2\u09BE\u0987\u09A8 \u09B8\u09AE\u09AF\u09BC** \u09A6\u09C7\u0996\u09BF\u09AF\u09BC\u09C7 \u09A6\u09C7\u09AC\u0964`,
            `Based on your problem, a **${deptNameText}** would be the best fit.

Now please tell me which **city** you want to book in, and I will show you available specialists with their **Online and Offline schedules**.`
          ),
          recommendedDoctors: []
        });
        return;
      }
      if (!deptId && !draft.doctorId) {
        const cityDocsPreview = db.doctors.filter((d) => !d.suspended && d.city.toLowerCase() === draft.city.toLowerCase()).slice(0, 4);
        res.json({
          lang,
          draft,
          bookingStep: "problem",
          problemOptions,
          recommendedDoctors: cityDocsPreview,
          reply: t(
            `\u09A6\u09BE\u09B0\u09C1\u09A3! \u0986\u09AA\u09A8\u09BF **${draft.city}** \u09B6\u09B9\u09B0 \u09AC\u09C7\u099B\u09C7 \u09A8\u09BF\u09AF\u09BC\u09C7\u099B\u09C7\u09A8\u0964

\u098F\u09AC\u09BE\u09B0 \u099C\u09BE\u09A8\u09BE\u09A8 \u0986\u09AA\u09A8\u09BE\u09B0 **\u0995\u09C0 \u09B8\u09AE\u09B8\u09CD\u09AF\u09BE** \u09B9\u099A\u09CD\u099B\u09C7 (\u09AF\u09C7\u09AE\u09A8: \u099C\u09CD\u09AC\u09B0, \u09AC\u09C1\u0995\u09C7 \u09AC\u09CD\u09AF\u09A5\u09BE, \u09AE\u09BE\u09A5\u09BE\u09AC\u09CD\u09AF\u09A5\u09BE, \u09A4\u09CD\u09AC\u0995\u09C7\u09B0 \u09B8\u09AE\u09B8\u09CD\u09AF\u09BE, \u09B6\u09BF\u09B6\u09C1 \u09B8\u09AE\u09B8\u09CD\u09AF\u09BE) \u2014 \u09A4\u09BE\u09B9\u09B2\u09C7 \u0986\u09AE\u09BF \u09B8\u09A0\u09BF\u0995 \u09AC\u09BF\u09B6\u09C7\u09B7\u099C\u09CD\u099E \u09B8\u09BE\u099C\u09C7\u09B8\u09CD\u099F \u0995\u09B0\u09AC\u0964 \u0985\u09A5\u09AC\u09BE \u09A8\u09BF\u099A\u09C7 **${draft.city}** \u09B6\u09B9\u09B0\u09C7\u09B0 \u098F\u0995\u099C\u09A8 \u09A1\u09BE\u0995\u09CD\u09A4\u09BE\u09B0 \u09AC\u09C7\u099B\u09C7 \u09A8\u09BF\u09A4\u09C7 \u09AA\u09BE\u09B0\u09C7\u09A8:`,
            `Great, you selected **${draft.city}**!

Now tell me what **problem or symptom** you need a doctor for (for example: fever, chest pain, headache, skin allergy, or child care) so I can recommend the best specialist. You can also select a doctor in **${draft.city}** below:`
          )
        });
        return;
      }
      const cityDoctors = db.doctors.filter(
        (d) => !d.suspended && d.city.toLowerCase() === draft.city.toLowerCase()
      );
      const deptInCity = deptId ? cityDoctors.filter((d) => d.departmentId === deptId) : cityDoctors;
      const availableDocs = deptInCity.length > 0 ? deptInCity.slice(0, 4) : cityDoctors.length > 0 ? cityDoctors.slice(0, 4) : db.doctors.filter((d) => !d.suspended && (!deptId || d.departmentId === deptId)).slice(0, 4);
      let selectedDoctor = draft.doctorId ? db.doctors.find((d) => d.id === draft.doctorId && !d.suspended) : void 0;
      if (!selectedDoctor && availableDocs.length > 0 && (wantsQuickBooking || Boolean(draft.mode && (draft.time || draft.date)))) {
        selectedDoctor = availableDocs[0];
        draft.doctorId = selectedDoctor.id;
        if (!draft.departmentId) draft.departmentId = selectedDoctor.departmentId;
      }
      if (!selectedDoctor) {
        const listLines = availableDocs.map((d, i) => {
          const sched2 = formatDoctorSchedule(d);
          return t(
            `${i + 1}. **${d.name}** (${d.specialty}, ${d.hospital} \xB7 \u09AB\u09BF \u09F3${d.fee.toLocaleString()})
   \u2022 \u0985\u09A8\u09B2\u09BE\u0987\u09A8 \u09B8\u09AE\u09AF\u09BC: ${sched2.onlineText}
   \u2022 \u0985\u09AB\u09B2\u09BE\u0987\u09A8 \u099A\u09C7\u09AE\u09CD\u09AC\u09BE\u09B0: ${sched2.offlineText}`,
            `${i + 1}. **${d.name}** (${d.specialty}, ${d.hospital} \xB7 Fee \u09F3${d.fee.toLocaleString()})
   \u2022 Online: ${sched2.onlineText}
   \u2022 Offline Chamber: ${sched2.offlineText}`
          );
        });
        const problemHint = deptRule ? t(` \u0986\u09AA\u09A8\u09BE\u09B0 \u09B8\u09AE\u09B8\u09CD\u09AF\u09BE\u09B0 (${deptRule.bn}) \u099C\u09A8\u09CD\u09AF \u09A8\u09BF\u099A\u09C7 \u09B8\u09C7\u09B0\u09BE`, ` Best matching **${deptRule.name}**`) : "";
        res.json({
          lang,
          draft,
          bookingStep: "doctor",
          recommendedDoctors: availableDocs,
          reply: t(
            `**${draft.city}** \u09B6\u09B9\u09B0\u09C7${problemHint} \u09A1\u09BE\u0995\u09CD\u09A4\u09BE\u09B0\u09B0\u09BE \u0989\u09AA\u09B2\u09AC\u09CD\u09A7 \u0986\u099B\u09C7\u09A8:

${listLines.join("\n\n")}

\u0986\u09AA\u09A8\u09BF **\u0995\u09CB\u09A8 \u09A1\u09BE\u0995\u09CD\u09A4\u09BE\u09B0**, **\u0985\u09A8\u09B2\u09BE\u0987\u09A8 \u09A8\u09BE\u0995\u09BF \u0987\u09A8-\u09AA\u09BE\u09B0\u09B8\u09A8 (\u0985\u09AB\u09B2\u09BE\u0987\u09A8)** \u098F\u09AC\u0982 **\u0995\u09CB\u09A8 \u09B8\u09AE\u09AF\u09BC\u099F\u09BF** \u09AC\u09C7\u099B\u09C7 \u09A8\u09BF\u09A4\u09C7 \u099A\u09BE\u09A8?`,
            `Here are${problemHint} specialists available in **${draft.city}** with their Online & Offline timings:

${listLines.join("\n\n")}

Please tell me **which doctor** you want, whether you prefer **Online Video or In-Person (Offline)**, and your **preferred time slot**.`
          )
        });
        return;
      }
      const sched = formatDoctorSchedule(selectedDoctor);
      if (!draft.mode && wantsQuickBooking) {
        draft.mode = selectedDoctor.modes.includes("Online Video") ? "Online Video" : "In-Person";
      }
      if (!draft.mode) {
        res.json({
          lang,
          draft,
          bookingStep: "mode",
          modeOptions: [
            { label: "Online Video", value: "Online Video" },
            { label: "In-Person (Offline)", value: "In-Person" }
          ],
          recommendedDoctors: [selectedDoctor],
          reply: t(
            `\u0986\u09AA\u09A8\u09BF **${selectedDoctor.name}** (${selectedDoctor.specialty}, ${selectedDoctor.hospital}) \u09AC\u09C7\u099B\u09C7 \u09A8\u09BF\u09AF\u09BC\u09C7\u099B\u09C7\u09A8\u0964

\u2022 **\u0985\u09A8\u09B2\u09BE\u0987\u09A8 \u09AD\u09BF\u09A1\u09BF\u0993 \u09B8\u09AE\u09AF\u09BC:** ${sched.onlineText}
\u2022 **\u0985\u09AB\u09B2\u09BE\u0987\u09A8 \u099A\u09C7\u09AE\u09CD\u09AC\u09BE\u09B0 \u09B8\u09AE\u09AF\u09BC:** ${sched.offlineText}

\u0986\u09AA\u09A8\u09BF \u0995\u09BF **\u0985\u09A8\u09B2\u09BE\u0987\u09A8 \u09AD\u09BF\u09A1\u09BF\u0993** \u09A8\u09BE\u0995\u09BF **\u0987\u09A8-\u09AA\u09BE\u09B0\u09B8\u09A8 (\u0985\u09AB\u09B2\u09BE\u0987\u09A8)** \u09AC\u09C1\u0995 \u0995\u09B0\u09A4\u09C7 \u099A\u09BE\u09A8?`,
            `You selected **${selectedDoctor.name}** (${selectedDoctor.specialty}, ${selectedDoctor.hospital}).

\u2022 **Online Video times:** ${sched.onlineText}
\u2022 **Offline Chamber times:** ${sched.offlineText}

Would you like to book **Online Video** or **In-Person (Offline)**?`
          )
        });
        return;
      }
      const modeSlots = draft.mode === "Online Video" ? sched.onlineSlots : sched.offlineSlots;
      const fallbackTimes = draft.mode === "Online Video" ? [
        { date: parsedDate || new Date(Date.now() + 864e5).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }), time: "5:00 PM" },
        { date: parsedDate || new Date(Date.now() + 864e5).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }), time: "7:00 PM" },
        { date: parsedDate || new Date(Date.now() + 864e5).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }), time: "8:30 PM" }
      ] : [
        { date: parsedDate || new Date(Date.now() + 864e5).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }), time: "10:30 AM" },
        { date: parsedDate || new Date(Date.now() + 864e5).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }), time: "12:00 PM" },
        { date: parsedDate || new Date(Date.now() + 864e5).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }), time: "4:00 PM" }
      ];
      const slotOptions = modeSlots.length > 0 ? modeSlots.map((s) => ({ date: s.date, time: s.time, label: `${s.date} \xB7 ${s.time}` })) : fallbackTimes.map((s) => ({ date: s.date, time: s.time, label: `${s.date} \xB7 ${s.time}` }));
      if (!draft.time && wantsQuickBooking && slotOptions.length > 0) {
        draft.date = draft.date || slotOptions[0].date;
        draft.time = slotOptions[0].time;
      }
      if (!draft.time) {
        const modeLabel = draft.mode === "Online Video" ? t("\u0985\u09A8\u09B2\u09BE\u0987\u09A8 \u09AD\u09BF\u09A1\u09BF\u0993", "Online Video") : t("\u0987\u09A8-\u09AA\u09BE\u09B0\u09B8\u09A8 (\u0985\u09AB\u09B2\u09BE\u0987\u09A8)", "In-Person (Offline)");
        res.json({
          lang,
          draft,
          bookingStep: "time",
          slotOptions,
          recommendedDoctors: [selectedDoctor],
          reply: t(
            `\u09A6\u09BE\u09B0\u09C1\u09A3! **${selectedDoctor.name}** \u098F\u09B0 \u09B8\u09BE\u09A5\u09C7 **${modeLabel}** \u098F\u09B0 \u0989\u09AA\u09B2\u09AC\u09CD\u09A7 \u09B8\u09AE\u09AF\u09BC\u09B8\u09C2\u099A\u09BF:
${slotOptions.map((s) => `\u2022 ${s.label}`).join("\n")}

\u0986\u09AA\u09A8\u09BE\u09B0 \u09AA\u099B\u09A8\u09CD\u09A6\u09C7\u09B0 \u09B8\u09AE\u09AF\u09BC\u099F\u09BF \u09AC\u09B2\u09C1\u09A8 \u09AC\u09BE \u09A8\u09BF\u099A\u09C7 \u0995\u09CD\u09B2\u09BF\u0995 \u0995\u09B0\u09C1\u09A8, \u0986\u09AE\u09BF \u09B8\u09BE\u09A5\u09C7 \u09B8\u09BE\u09A5\u09C7 \u09AC\u09C1\u0995 \u0995\u09B0\u09C7 \u09A6\u09C7\u09AC\u0964`,
            `Great! Here are the available **${modeLabel}** times for **${selectedDoctor.name}**:
${slotOptions.map((s) => `\u2022 ${s.label}`).join("\n")}

Pick or type your preferred time and I will complete the booking right away.`
          )
        });
        return;
      }
      const finalDate = draft.date || modeSlots.find((s) => s.time.toLowerCase() === draft.time.toLowerCase())?.date || slotOptions[0]?.date || new Date(Date.now() + 864e5).toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric"
      });
      const finalMode = draft.mode;
      const isOnline = finalMode === "Online Video";
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      const deadlineIso = new Date(Date.now() + 2 * 60 * 60 * 1e3).toISOString();
      const tokenNumber = `MN-2026-${Math.floor(1e3 + Math.random() * 8999)}`;
      const newApt = {
        id: createId("apt"),
        doctorId: selectedDoctor.id,
        doctorName: selectedDoctor.name,
        specialty: selectedDoctor.specialty,
        doctorAvatar: selectedDoctor.avatar,
        hospital: selectedDoctor.hospital,
        city: selectedDoctor.city,
        date: finalDate,
        time: draft.time,
        mode: finalMode,
        status: "Upcoming",
        fee: selectedDoctor.fee,
        reason: draft.reason || "Consultation booked via MediNova AI Guide",
        tokenNumber,
        patientId: patient.id,
        patientName: patient.name,
        paymentStatus: "Unpaid",
        createdAt: nowIso,
        paymentDeadlineAt: deadlineIso,
        bookedViaAi: true,
        bookingRef: tokenNumber
      };
      db.appointments.unshift(newApt);
      if (Array.isArray(selectedDoctor.slots)) {
        const matchedSlot = selectedDoctor.slots.find(
          (s) => s.available && s.time.toLowerCase() === newApt.time.toLowerCase() && (s.date.toLowerCase() === finalDate.toLowerCase() || s.mode === finalMode)
        );
        if (matchedSlot) {
          matchedSlot.available = false;
        }
      }
      const deadlineLabel = new Date(deadlineIso).toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit"
      });
      saveDb();
      emitDataChange(["appointments", "slots", "doctors"], "AI booked appointment");
      res.status(201).json({
        lang,
        draft: null,
        bookedAppointment: newApt,
        recommendedDoctors: [selectedDoctor],
        reply: t(
          `\u0986\u09AA\u09A8\u09BE\u09B0 **${finalMode}** \u0985\u09CD\u09AF\u09BE\u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F\u09AE\u09C7\u09A8\u09CD\u099F \u09B8\u09AB\u09B2\u09AD\u09BE\u09AC\u09C7 \u09AC\u09C1\u0995 \u09B9\u09AF\u09BC\u09C7\u099B\u09C7! \u09A8\u09BF\u099A\u09C7 \u0986\u09AA\u09A8\u09BE\u09B0 **Appointment Booking Receipt** \u09A6\u09C7\u0993\u09AF\u09BC\u09BE \u09B9\u09B2\u09CB\u0964

\u26A0\uFE0F **\u0997\u09C1\u09B0\u09C1\u09A4\u09CD\u09AC\u09AA\u09C2\u09B0\u09CD\u09A3:** \u0985\u09A8\u09C1\u0997\u09CD\u09B0\u09B9 \u0995\u09B0\u09C7 **\u09E8 \u0998\u09A3\u09CD\u099F\u09BE\u09B0 \u09AE\u09A7\u09CD\u09AF\u09C7 (${deadlineLabel} \u098F\u09B0 \u0986\u0997\u09C7)** \u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F \u09B8\u09AE\u09CD\u09AA\u09A8\u09CD\u09A8 \u0995\u09B0\u09C1\u09A8\u0964 **\u09E8 \u0998\u09A3\u09CD\u099F\u09BE\u09B0 \u09AE\u09A7\u09CD\u09AF\u09C7 \u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F \u09A8\u09BE \u0995\u09B0\u09B2\u09C7 \u0986\u09AA\u09A8\u09BE\u09B0 \u0985\u09CD\u09AF\u09BE\u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F\u09AE\u09C7\u09A8\u09CD\u099F\u099F\u09BF \u0985\u099F\u09CB\u09AE\u09C7\u099F\u09BF\u0995\u09AD\u09BE\u09AC\u09C7 \u09AC\u09BE\u09A4\u09BF\u09B2 (Auto-Cancelled) \u09B9\u09AF\u09BC\u09C7 \u09AF\u09BE\u09AC\u09C7\u0964**
\u0995\u09CB\u09A8\u09CB \u0995\u09BE\u09B0\u09A3\u09C7 \u09A1\u09BE\u0995\u09CD\u09A4\u09BE\u09B0 \u09A6\u09C7\u0996\u09BE\u09A4\u09C7 \u09AE\u09BF\u09B8 \u0995\u09B0\u09B2\u09C7 **\u09EC\u09E6% \u099F\u09BE\u0995\u09BE \u09B0\u09BF\u09AB\u09BE\u09A8\u09CD\u09A1** \u0995\u09CD\u09B2\u09C7\u0987\u09AE \u0995\u09B0\u09A4\u09C7 \u09AA\u09BE\u09B0\u09AC\u09C7\u09A8\u0964`,
          `Your **${finalMode}** appointment is booked! Your **Appointment Booking Receipt** is shown below.

\u26A0\uFE0F **Important:** Please complete payment within **2 hours (before ${deadlineLabel})**. **If payment is not completed within 2 hours, your appointment will be automatically cancelled.**
If you miss the consultation, you can claim a **60% refund**.`
        )
      });
      return;
    }
    const targetCity = draft.city || patient?.city || "";
    const fallbackDept = deptRule ?? deptRules.find((r) => r.id === "general-medicine");
    let aiResult = null;
    try {
      aiResult = await runHealthTriage(rawMsg, [], lang, targetCity || void 0);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : "AI_UNAVAILABLE";
      console.warn("[MediNova AI Guide] Using clinical knowledge fallback:", errMsg);
    }
    const chosenDeptId = aiResult?.departmentId && db.departments.some((d) => d.id === aiResult.departmentId) ? aiResult.departmentId : fallbackDept.id;
    const chosenDeptRule = deptRules.find((r) => r.id === chosenDeptId) ?? fallbackDept;
    const chosenDeptName = aiResult?.departmentName || (lang === "bn" ? chosenDeptRule.bn : chosenDeptRule.name);
    const cityMatches = targetCity ? db.doctors.filter(
      (d) => !d.suspended && d.departmentId === chosenDeptId && d.city.toLowerCase() === targetCity.toLowerCase()
    ) : [];
    const fallbackDeptDocs = db.doctors.filter(
      (d) => !d.suspended && d.departmentId === chosenDeptId
    );
    const geminiDocs = aiResult?.recommendedDoctorIds ? db.doctors.filter((d) => aiResult.recommendedDoctorIds.includes(d.id) && !d.suspended && d.departmentId === chosenDeptId) : [];
    const recommendedDoctors = explicitDoctor ? [explicitDoctor, ...fallbackDeptDocs.filter((d) => d.id !== explicitDoctor.id)].slice(0, 3) : [...cityMatches, ...geminiDocs.filter((d) => !cityMatches.some((c) => c.id === d.id)), ...fallbackDeptDocs.filter((d) => !cityMatches.some((c) => c.id === d.id) && !geminiDocs.some((g) => g.id === d.id))].slice(0, 3);
    const schedulePreview = recommendedDoctors.map((d) => {
      const sc = formatDoctorSchedule(d);
      return `\u2022 **${d.name}** (${d.city}, ${d.hospital} \xB7 \u09F3${d.fee.toLocaleString()}) \u2014 Online: ${sc.onlineText} | Offline: ${sc.offlineText}`;
    }).join("\n");
    const clinicalSummary = aiResult?.summary ? aiResult.summary : t(chosenDeptRule.adviceBn, chosenDeptRule.adviceEn);
    const reply = t(
      `${clinicalSummary}

\u09AA\u09CD\u09B0\u09B8\u09CD\u09A4\u09BE\u09AC\u09BF\u09A4 \u09AC\u09BF\u09AD\u09BE\u0997: **${chosenDeptName}**
${schedulePreview}

\u0985\u09CD\u09AF\u09BE\u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F\u09AE\u09C7\u09A8\u09CD\u099F \u09AC\u09C1\u0995 \u0995\u09B0\u09A4\u09C7 \u09AC\u09B2\u09C1\u09A8 **"\u0985\u09CD\u09AF\u09BE\u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F\u09AE\u09C7\u09A8\u09CD\u099F \u09AC\u09C1\u0995 \u0995\u09B0\u09AC\u09CB"** \u2014 \u0986\u09AE\u09BF \u0986\u09AA\u09A8\u09BE\u09B0 \u09B6\u09B9\u09B0, \u0985\u09A8\u09B2\u09BE\u0987\u09A8/\u0987\u09A8-\u09AA\u09BE\u09B0\u09B8\u09A8 \u0993 \u09B8\u09AE\u09AF\u09BC \u099C\u09C7\u09A8\u09C7 \u09AC\u09C1\u0995 \u0995\u09B0\u09C7 \u09A6\u09C7\u09AC\u0964`,
      `${clinicalSummary}

Recommended Department: **${chosenDeptName}**
${schedulePreview}

To book, just say **"Book an appointment"** \u2014 I'll ask your city and concern, match online or clinic slots, and confirm your booking.`
    );
    res.json({
      lang,
      departmentId: chosenDeptId,
      departmentName: chosenDeptName,
      urgency: aiResult?.urgency ?? chosenDeptRule.urgency,
      possibleCauses: aiResult?.possibleCauses ?? (lang === "bn" ? chosenDeptRule.causesBn : chosenDeptRule.causesEn),
      selfCareTips: aiResult?.selfCareTips ?? (lang === "bn" ? chosenDeptRule.tipsBn : chosenDeptRule.tipsEn),
      redFlags: aiResult?.redFlags ?? (lang === "bn" ? chosenDeptRule.redFlagsBn : chosenDeptRule.redFlagsEn),
      recommendedDoctors,
      reply
    });
  });
  app.post("/api/ai/triage", async (req, res) => {
    const message = sanitizeString(req.body?.message, 1500);
    if (!message) {
      res.status(400).json({ error: "Please enter a symptom or health question." });
      return;
    }
    const history = Array.isArray(req.body?.history) ? req.body.history.filter(
      (m) => Boolean(m) && typeof m === "object" && (m.role === "user" || m.role === "assistant") && typeof m.text === "string"
    ).slice(-6) : [];
    try {
      const detectedLang = detectMessageLanguage(message);
      const result = await runHealthTriage(message, history, detectedLang);
      const db = getDb();
      const recommendedDoctors = db.doctors.filter(
        (d) => result.recommendedDoctorIds.includes(d.id) && !d.suspended
      );
      res.json({
        ...result,
        recommendedDoctors: recommendedDoctors.length > 0 ? recommendedDoctors : db.doctors.filter((d) => d.departmentId === result.departmentId).slice(0, 2)
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "AI_ERROR";
      if (msg === "GEMINI_API_KEY_MISSING") {
        res.status(503).json({
          error: "AI Assistant is unavailable because GEMINI_API_KEY is not configured in Settings > Secrets."
        });
        return;
      }
      if (msg.includes("free tier is not available") || msg.includes("403") || msg.includes("billing")) {
        res.status(403).json({
          error: "Gemini API billing is not enabled for this project API key. Please enable billing in Google AI Studio or add a billed GEMINI_API_KEY in Settings > Secrets."
        });
        return;
      }
      res.status(502).json({
        error: "Unable to reach the AI Health Assistant right now. Please try again shortly."
      });
    }
  });
  sweepExpiredAppointments();
  if (!isVercel) {
    setInterval(() => {
      const cancelled = sweepExpiredAppointments();
      if (cancelled > 0) {
        emitDataChange(["appointments", "payments"], "Auto-cancelled expired AI bookings");
      }
    }, 6e4);
  }
  return app;
}
async function bootstrap() {
  const app = await createApiApp();
  if (!isProd) {
    const { createServer: createViteServer } = await import(String("vite"));
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path2.resolve(process.cwd(), "dist");
    if (fs2.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req, res) => {
        const indexFile = path2.join(distDir, "index.html");
        if (fs2.existsSync(indexFile)) {
          res.sendFile(indexFile);
        } else {
          res.status(404).send("Build output not found. Run npm run build.");
        }
      });
    } else {
      app.get("/", (_req, res) => {
        res.json({ ok: true, service: "medinova-api", health: "/api/health" });
      });
    }
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`MediNova full-stack server running on http://localhost:${PORT}`);
  });
}
var cachedApiAppPromise = null;
var defaultExpressApp = express();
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
    console.error("MediNova API initialization failed:", err);
    const origin = req.headers.origin;
    if (origin && isOriginAllowed(origin, getAllowedOrigins())) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Vary", "Origin");
    }
    res.status(500).json({
      error: "Server initialization failed.",
      detail: err instanceof Error ? err.message : "Unknown error"
    });
  }
});
var server_default = defaultExpressApp;
if (!isVercel) {
  bootstrap().catch((err) => {
    console.error("Failed to start server:", err);
    process.exit(1);
  });
}
export {
  createApiApp,
  server_default as default
};
