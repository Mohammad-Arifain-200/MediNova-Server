import crypto from 'crypto';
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

// Real normalized MongoDB collections inside the `medinova` database
const ENTITY_COLLECTIONS: { stateKey: string; collectionName: string }[] = [
  { stateKey: 'users', collectionName: 'users' },
  { stateKey: 'doctors', collectionName: 'doctors' },
  { stateKey: 'departments', collectionName: 'departments' },
  { stateKey: 'appointments', collectionName: 'appointments' },
  { stateKey: 'payments', collectionName: 'payments' },
  { stateKey: 'prescriptions', collectionName: 'prescriptions' },
  { stateKey: 'labReports', collectionName: 'lab_reports' },
  { stateKey: 'applications', collectionName: 'applications' },
  { stateKey: 'tickets', collectionName: 'tickets' },
  { stateKey: 'testimonials', collectionName: 'testimonials' },
  { stateKey: 'vitals', collectionName: 'vitals' },
  { stateKey: 'whatsappLogs', collectionName: 'whatsapp_logs' },
  { stateKey: 'reminders', collectionName: 'reminders' },
];

const SETTINGS_COLLECTION = 'settings';

let connected = false;
let lastError = '';
let lastSyncedUpdatedAtMs = 0;
let ensuredEmptyCollections = false;
const lastCollectionHashes = new Map<string, string>();
let lastCollectionCounts: Record<string, number> = {};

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

function hashPayload(value: unknown): string {
  return crypto.createHash('sha1').update(JSON.stringify(value)).digest('hex');
}

function sanitizeDocForMongo(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null;
  const copy = { ...(raw as Record<string, unknown>) };
  delete copy._id;
  if (typeof copy.id !== 'string' || !copy.id.trim()) return null;
  return copy;
}

async function ensureCollectionsExist(): Promise<void> {
  if (ensuredEmptyCollections || !isMongoConnected()) return;
  const mongoDb = mongoose.connection.db;
  if (!mongoDb) return;
  try {
    const existing = await mongoDb.listCollections({}, { nameOnly: true }).toArray();
    const names = new Set(existing.map((c) => c.name));
    const required = [
      ...ENTITY_COLLECTIONS.map((c) => c.collectionName),
      SETTINGS_COLLECTION,
    ];
    for (const name of required) {
      if (!names.has(name)) {
        await mongoDb.createCollection(name).catch(() => {});
      }
    }
    ensuredEmptyCollections = true;
  } catch (err) {
    console.warn(
      'MongoDB createCollection check skipped:',
      err instanceof Error ? err.message : err
    );
  }
}

async function syncCollectionsToMongo(
  snapshot: unknown,
  opts?: { force?: boolean }
): Promise<boolean> {
  if (!isMongoConnected() || !snapshot || typeof snapshot !== 'object') return false;
  const mongoDb = mongoose.connection.db;
  if (!mongoDb) return false;

  const state = snapshot as Record<string, unknown>;
  const force = Boolean(opts?.force);

  try {
    await ensureCollectionsExist();

    const tasks: Promise<void>[] = [];
    const nextCounts: Record<string, number> = { ...lastCollectionCounts };

    for (const { stateKey, collectionName } of ENTITY_COLLECTIONS) {
      const rawList = Array.isArray(state[stateKey]) ? (state[stateKey] as unknown[]) : [];
      const docs = rawList
        .map(sanitizeDocForMongo)
        .filter((d): d is Record<string, unknown> => d !== null);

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
                  upsert: true,
                },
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

    // Sync admin config into `settings` collection
    const settingsDoc = {
      id: 'admin_config',
      adminSetupComplete: Boolean(state.adminSetupComplete),
      ...(typeof state.adminPasswordHash === 'string' && state.adminPasswordHash
        ? { adminPasswordHash: state.adminPasswordHash }
        : {}),
      updatedAt: new Date().toISOString(),
    };
    nextCounts[SETTINGS_COLLECTION] = 1;
    const settingsHash = hashPayload({
      adminSetupComplete: settingsDoc.adminSetupComplete,
      adminPasswordHash: settingsDoc.adminPasswordHash ?? '',
    });
    if (force || lastCollectionHashes.get(SETTINGS_COLLECTION) !== settingsHash) {
      tasks.push(
        (async () => {
          await mongoDb.collection(SETTINGS_COLLECTION).replaceOne(
            { id: 'admin_config' },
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
    lastError = err instanceof Error ? err.message : 'MongoDB collection sync failed.';
    console.error('MongoDB collection sync error:', lastError);
    return false;
  }
}

async function readSnapshotFromCollections(): Promise<Record<string, unknown> | null> {
  if (!isMongoConnected()) return null;
  const mongoDb = mongoose.connection.db;
  if (!mongoDb) return null;

  try {
    const reconstructed: Record<string, unknown> = { adminSetupComplete: false };
    let totalDocs = 0;

    await Promise.all(
      ENTITY_COLLECTIONS.map(async ({ stateKey, collectionName }) => {
        const docs = await mongoDb
          .collection(collectionName)
          .find({}, { projection: { _id: 0 } })
          .toArray();
        reconstructed[stateKey] = docs;
        totalDocs += docs.length;
        lastCollectionCounts[collectionName] = docs.length;
        lastCollectionHashes.set(collectionName, hashPayload(docs));
      })
    );

    const settingsDoc = await mongoDb
      .collection(SETTINGS_COLLECTION)
      .findOne({ id: 'admin_config' }, { projection: { _id: 0 } });
    if (settingsDoc) {
      reconstructed.adminSetupComplete = Boolean(settingsDoc.adminSetupComplete);
      if (typeof settingsDoc.adminPasswordHash === 'string' && settingsDoc.adminPasswordHash) {
        reconstructed.adminPasswordHash = settingsDoc.adminPasswordHash;
      }
      lastCollectionCounts[SETTINGS_COLLECTION] = 1;
    }

    return totalDocs > 0 ? reconstructed : null;
  } catch (err) {
    console.warn(
      'MongoDB collection restore skipped:',
      err instanceof Error ? err.message : err
    );
    return null;
  }
}

export function getDatabaseStatus(): {
  mode: 'mongodb' | 'local-json';
  connected: boolean;
  configured: boolean;
  collections?: Record<string, number>;
  error?: string;
} {
  const { uri } = normalizeMongoUri(process.env.MONGODB_URI);
  return {
    mode: isMongoConnected() ? 'mongodb' : 'local-json',
    connected: isMongoConnected(),
    configured: Boolean(uri),
    ...(Object.keys(lastCollectionCounts).length > 0
      ? { collections: { ...lastCollectionCounts } }
      : {}),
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
    if (doc?.payload) {
      // Backfill/mirror existing caresync_state snapshot into real individual collections
      await syncCollectionsToMongo(doc.payload, { force: true });
      return doc.payload;
    }

    // Fallback: reconstruct from individual collections if caresync_state was removed
    const fromCollections = await readSnapshotFromCollections();
    if (fromCollections) {
      await persistSnapshotToMongoAsync(fromCollections);
      return fromCollections;
    }

    return null;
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
    if (doc?.payload && typeof doc.payload === 'object') {
      const state = doc.payload as Record<string, unknown>;
      for (const { stateKey, collectionName } of ENTITY_COLLECTIONS) {
        if (Array.isArray(state[stateKey])) {
          const docs = (state[stateKey] as unknown[])
            .map(sanitizeDocForMongo)
            .filter((d): d is Record<string, unknown> => d !== null);
          lastCollectionCounts[collectionName] = docs.length;
          lastCollectionHashes.set(collectionName, hashPayload(docs));
        }
      }
      lastCollectionCounts[SETTINGS_COLLECTION] = 1;
      lastCollectionHashes.set(
        SETTINGS_COLLECTION,
        hashPayload({
          adminSetupComplete: Boolean(state.adminSetupComplete),
          adminPasswordHash:
            typeof state.adminPasswordHash === 'string' ? state.adminPasswordHash : '',
        })
      );
    }
    return doc?.payload ?? null;
  } catch (err) {
    console.warn('MongoDB staleness check skipped:', err instanceof Error ? err.message : err);
    return null;
  }
}

export async function persistSnapshotToMongoAsync(
  snapshot: unknown,
  opts?: { forceCollections?: boolean }
): Promise<boolean> {
  if (!isMongoConnected()) return false;
  try {
    const now = new Date();
    const [updated, collectionsOk] = await Promise.all([
      StateModel.findOneAndUpdate(
        { key: 'primary' },
        { payload: snapshot, updatedAt: now },
        { upsert: true, new: true }
      ).lean(),
      syncCollectionsToMongo(snapshot, { force: opts?.forceCollections }),
    ]);
    lastSyncedUpdatedAtMs = updated?.updatedAt
      ? new Date(updated.updatedAt).getTime()
      : now.getTime();
    return collectionsOk;
  } catch (err) {
    lastError = err instanceof Error ? err.message : 'MongoDB snapshot sync failed.';
    console.error('MongoDB snapshot sync error:', lastError);
    return false;
  }
}

export function persistSnapshotToMongo(snapshot: unknown): void {
  void persistSnapshotToMongoAsync(snapshot);
}
