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
let lastSyncedUpdatedAtMs = 0;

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

  // Safely handle passwords containing unencoded "@" (e.g., user:p@ss@cluster0.mongodb.net/)
  const schemeMatch = cleaned.match(/^(mongodb(?:\+srv)?:\/\/)(.*)$/i);
  if (schemeMatch) {
    const scheme = schemeMatch[1];
    const rest = schemeMatch[2];
    const pathStart = rest.search(/[/?#]/);
    const authority = pathStart === -1 ? rest : rest.slice(0, pathStart);
    const suffix = pathStart === -1 ? '' : rest.slice(pathStart);
    const lastAt = authority.lastIndexOf('@');
    if (lastAt !== -1) {
      const userinfo = authority.slice(0, lastAt);
      const host = authority.slice(lastAt + 1);
      const colonIdx = userinfo.indexOf(':');
      if (colonIdx !== -1) {
        const user = userinfo.slice(0, colonIdx);
        const pass = userinfo.slice(colonIdx + 1);
        if (pass.includes('@')) {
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
    if (doc?.updatedAt) {
      lastSyncedUpdatedAtMs = new Date(doc.updatedAt).getTime();
    }
    return doc?.payload ?? null;
  } catch (err) {
    connected = false;
    lastError = err instanceof Error ? err.message : 'MongoDB connection failed.';
    console.warn('MongoDB connection unavailable; using local JSON store:', lastError);
    return null;
  }
}

export async function syncMongoSnapshotIfStale(): Promise<unknown | null> {
  if (!isMongoConnected()) return null;
  try {
    const meta = await StateModel.findOne({ key: 'primary' }, { updatedAt: 1 }).lean();
    if (!meta?.updatedAt) return null;
    const remoteMs = new Date(meta.updatedAt).getTime();
    if (remoteMs <= lastSyncedUpdatedAtMs) return null;
    const doc = await StateModel.findOne({ key: 'primary' }).lean();
    if (doc?.updatedAt) {
      lastSyncedUpdatedAtMs = new Date(doc.updatedAt).getTime();
    }
    return doc?.payload ?? null;
  } catch (err) {
    console.warn('MongoDB staleness check skipped:', err instanceof Error ? err.message : err);
    return null;
  }
}

export async function persistSnapshotToMongoAsync(snapshot: unknown): Promise<boolean> {
  if (!isMongoConnected()) return false;
  try {
    const now = new Date();
    const updated = await StateModel.findOneAndUpdate(
      { key: 'primary' },
      { payload: snapshot, updatedAt: now },
      { upsert: true, new: true }
    ).lean();
    lastSyncedUpdatedAtMs = updated?.updatedAt
      ? new Date(updated.updatedAt).getTime()
      : now.getTime();
    return true;
  } catch (err) {
    lastError = err instanceof Error ? err.message : 'MongoDB snapshot sync failed.';
    console.error('MongoDB snapshot sync error:', lastError);
    return false;
  }
}

export function persistSnapshotToMongo(snapshot: unknown): void {
  void persistSnapshotToMongoAsync(snapshot);
}
