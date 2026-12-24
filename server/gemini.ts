import { GoogleGenAI } from '@google/genai';
import { getDb } from './store.ts';

let cachedClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY_MISSING');
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

export interface ChatHistoryTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface AiTriageResponse {
  language: 'bn' | 'en';
  departmentId: string;
  departmentName: string;
  urgency: 'Routine' | 'Prompt (24–48h)' | 'Urgent Evaluation';
  summary: string;
  possibleCauses: string[];
  selfCareTips: string[];
  redFlags: string[];
  recommendedQuestions: string[];
  safetyDisclaimer: string;
  recommendedDoctorIds: string[];
}

function buildLanguageRule(text: string, preferredLang?: 'bn' | 'en'): string {
  const hasBanglaScript = /[\u0980-\u09FF]/.test(text);
  const lang: 'bn' | 'en' = preferredLang === 'bn' || preferredLang === 'en'
    ? preferredLang
    : hasBanglaScript
    ? 'bn'
    : 'en';
  if (lang === 'bn') {
    return 'Respond strictly in clear, warm, natural Bangla (বাংলা) for EVERY text field (summary, departmentName, possibleCauses, selfCareTips, redFlags, recommendedQuestions, safetyDisclaimer), and set language="bn".';
  }
  return 'Respond strictly in clear, warm, accurate English for EVERY text field, and set language="en".';
}

export async function runHealthTriage(
  userMessage: string,
  history: ChatHistoryTurn[] = [],
  preferredLang?: 'bn' | 'en',
  preferredCity?: string
): Promise<AiTriageResponse> {
  const db = getDb();
  const deptList = db.departments.map((d) => `${d.id} (${d.name})`).join(', ');
  const activeDoctors = db.doctors.filter((d) => d.verified && !d.suspended);
  const cityPool = preferredCity
    ? activeDoctors.filter((d) => d.city.toLowerCase() === preferredCity.toLowerCase())
    : [];
  const docContextPool = (cityPool.length >= 6 ? [...cityPool, ...activeDoctors.filter((d) => !cityPool.includes(d))] : activeDoctors).slice(0, 60);
  const doctorList = docContextPool
    .map((d) => `${d.id}: ${d.name} | ${d.departmentId} (${d.specialty}) | ${d.city} | ${d.hospital} | ৳${d.fee}`)
    .join('\n');

  const languageRule = buildLanguageRule(userMessage, preferredLang);
  const cityRule = preferredCity
    ? `Patient's preferred city: ${preferredCity}. Strongly prioritize matching verified doctors from ${preferredCity} in the exact right department.`
    : 'If no city is specified, pick the best matching verified doctors for the exact department.';
  const recentContext =
    history.length > 0
      ? `Recent conversation context:\n${history
          .slice(-6)
          .map((m) => `${m.role === 'user' ? 'Patient' : 'Assistant'}: ${m.text}`)
          .join('\n')}\n\nLatest patient message:\n${userMessage}`
      : userMessage;

  const ai = getAiClient();
  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: recentContext,
    system_instruction: `You are MediNova's senior clinical AI Health Assistant supporting patients in Bangladesh.
Respond ONLY with valid JSON matching the required schema.

LANGUAGE RULE (CRITICAL):
${languageRule}

CITY MATCHING RULE:
${cityRule}

Available departments (always return the single MOST medically accurate departmentId from this exact list):
${deptList}

Available verified doctors (always return 2–3 exact doctor IDs matching the chosen departmentId):
${doctorList}

Clinical accuracy & communication guidelines:
- Answer the patient's exact health question directly and accurately — whether it is about symptoms, chronic conditions, test values, prevention, lifestyle, child care, women's health, skin, eyes, teeth, digestion, bones/joints, mental health, or general wellness.
- In "summary": give a clear, practical, empathetic answer in 3–4 focused sentences. Explain likely possibilities, safe next steps, and naturally name the right specialist department. Never diagnose definitively.
- In "possibleCauses": list 2–4 medically plausible causes in plain language.
- In "selfCareTips": list 2–4 safe, evidence-based home care steps (never prescribe prescription-only drug doses).
- In "redFlags": list 2–3 concrete warning signs requiring prompt in-person or emergency care.
- In "recommendedQuestions": list 2–3 useful questions to ask the doctor.
- Match "urgency" accurately: "Routine", "Prompt (24–48h)", or "Urgent Evaluation" for serious warning symptoms (chest pain radiating to arm/jaw, severe shortness of breath, sudden weakness/numbness on one side, stroke signs, infant high fever, heavy bleeding, severe allergic reaction).
- Keep "safetyDisclaimer" brief and calm in the same language.`,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          language: { type: 'string', enum: ['bn', 'en'] },
          departmentId: { type: 'string' },
          departmentName: { type: 'string' },
          urgency: {
            type: 'string',
            enum: ['Routine', 'Prompt (24–48h)', 'Urgent Evaluation'],
          },
          summary: { type: 'string' },
          possibleCauses: { type: 'array', items: { type: 'string' } },
          selfCareTips: { type: 'array', items: { type: 'string' } },
          redFlags: { type: 'array', items: { type: 'string' } },
          recommendedQuestions: { type: 'array', items: { type: 'string' } },
          safetyDisclaimer: { type: 'string' },
          recommendedDoctorIds: { type: 'array', items: { type: 'string' } },
        },
        required: [
          'language',
          'departmentId',
          'departmentName',
          'urgency',
          'summary',
          'possibleCauses',
          'selfCareTips',
          'redFlags',
          'recommendedQuestions',
          'safetyDisclaimer',
          'recommendedDoctorIds',
        ],
      },
    },
  });

  const rawText = (interaction as { output_text?: string; text?: string }).output_text?.trim() ?? (interaction as { text?: string }).text?.trim();
  if (!rawText) {
    throw new Error('EMPTY_AI_RESPONSE');
  }

  return JSON.parse(rawText) as AiTriageResponse;
}
