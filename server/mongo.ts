import mongoose from 'mongoose';

const StateSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    payload: { type: mongoose.Schema.Types.Mixed, required: true },
    updatedAt: { type: Date, default: Date.now },
  },
  { collection: 'caresync_state' }
);

const StateModel =
  (mongoose.models.CareSyncState as mongoose.Model<{
    key: string;
    payload: unknown;
    updatedAt: Date;
  }>) || mongoose.model('CareSyncState', StateSchema);

let connected = false;
let lastError = '';

export function isMongoConnected(): boolean {
  return connected && mongoose.connection.readyState === 1;
}

function normalizeMongoUri(raw?: string): {
  uri: string | null;
  present: boolean;
  invalidReason?: string;
} {
  if (!raw) return { uri: null, present: false };
  let cleaned = raw.trim();
  if (!cleaned) return { uri: null, present: false };

  // Strip wrapping quotes if pasted like "mongodb+srv://..." or 'mongodb+srv://...'
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  // Strip accidental key prefix if pasted like MONGODB_URI=mongodb+srv://...
  if (/^MONGODB_URI\s*=/i.test(cleaned)) {
    cleaned = cleaned.replace(/^MONGODB_URI\s*=/i, '').trim();
    if (
      (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
      (cleaned.startsWith("'") && cleaned.endsWith("'"))
    ) {
      cleaned = cleaned.slice(1, -1).trim();
    }
  }

  if (!cleaned) return { uri: null, present: false };

  if (!/^mongodb(\+srv)?:\/\//i.test(cleaned)) {
    return {
      uri: null,
      present: true,
      invalidReason:
        'MONGODB_URI must start with "mongodb://" or "mongodb+srv://". Update it in Settings > Secrets.',
    };
  }

  return { uri: cleaned, present: true };
}

export function getDatabaseStatus(): {
  mode: 'mongodb' | 'local-json';
  connected: boolean;
  configured: boolean;
  error?: string;
} {
  const { uri } = normalizeMongoUri(process.env.MONGODB_URI);
  return {
    mode: isMongoConnected() ? 'mongodb' : 'local-json',
    connected: isMongoConnected(),
    configured: Boolean(uri),
    ...(lastError ? { error: lastError } : {}),
  };
}

export async function connectMongoIfConfigured(): Promise<unknown | null> {
  const { uri, present, invalidReason } = normalizeMongoUri(process.env.MONGODB_URI);
  if (!uri) {
    connected = false;
    lastError = invalidReason ?? '';
    if (present && invalidReason) {
      console.warn(`Skipping MongoDB connection (${invalidReason}) Using local JSON store.`);
    }
    return null;
  }

  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 6000 });
    connected = true;
    lastError = '';
    console.log('Connected to MongoDB Atlas successfully.');
    const doc = await StateModel.findOne({ key: 'primary' }).lean();
    return doc?.payload ?? null;
  } catch (err) {
    connected = false;
    lastError = err instanceof Error ? err.message : 'MongoDB connection failed.';
    console.warn('MongoDB connection unavailable; using local JSON store:', lastError);
    return null;
  }
}

export function persistSnapshotToMongo(snapshot: unknown): void {
  if (!isMongoConnected()) return;
  StateModel.findOneAndUpdate(
    { key: 'primary' },
    { payload: snapshot, updatedAt: new Date() },
    { upsert: true }
  ).catch((err) => {
    console.error('MongoDB snapshot sync error:', err instanceof Error ? err.message : err);
  });
}
