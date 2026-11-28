import fs from 'node:fs';
import path from 'node:path';
import type express from 'express';
import { applicationDefault, getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

export interface VerifiedCallerResult {
  status: 'authenticated' | 'unauthenticated' | 'invalid-token';
  uid?: string;
  email?: string;
  isAdmin?: boolean;
  error?: string;
}

export interface FirestoreWorkspaceSnapshotResult {
  ok: boolean;
  permissionDenied?: boolean;
  snapshot?: Record<string, unknown> | null;
  updatedAtMs?: number;
  error?: string;
}

const ADMIN_OWNER_EMAIL = 'kingminds2423@gmail.com';

let cachedInitAttempted = false;
let cachedAdminApp: App | null = null;
let cachedAdminAuth: Auth | null = null;
let cachedAdminDb: Firestore | null = null;
let cachedConfigError: string | null = null;

function loadFirebaseAppletConfig(): FirebaseAppletConfig | null {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as FirebaseAppletConfig;
    if (
      !parsed?.projectId ||
      parsed.projectId === 'remixed-project-id' ||
      parsed.firestoreDatabaseId === 'remixed-firestore-database-id'
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function ensureFirebaseAdmin(): {
  app: App | null;
  auth: Auth | null;
  db: Firestore | null;
  error: string | null;
} {
  if (cachedInitAttempted) {
    return {
      app: cachedAdminApp,
      auth: cachedAdminAuth,
      db: cachedAdminDb,
      error: cachedConfigError,
    };
  }
  cachedInitAttempted = true;

  const cfg = loadFirebaseAppletConfig();
  if (!cfg?.projectId) {
    cachedConfigError = 'firebase-applet-config.json is missing or unconfigured.';
    return { app: null, auth: null, db: null, error: cachedConfigError };
  }

  try {
    const app = getApps().length
      ? getApp()
      : initializeApp({
          credential: applicationDefault(),
          projectId: cfg.projectId,
        });

    const dbId =
      cfg.firestoreDatabaseId && cfg.firestoreDatabaseId !== '(default)'
        ? cfg.firestoreDatabaseId
        : undefined;

    cachedAdminApp = app;
    cachedAdminAuth = getAuth(app);
    cachedAdminDb = dbId ? getFirestore(app, dbId) : getFirestore(app);
    cachedConfigError = null;
  } catch (err) {
    cachedConfigError = err instanceof Error ? err.message : 'Firebase Admin initialization failed';
  }

  return {
    app: cachedAdminApp,
    auth: cachedAdminAuth,
    db: cachedAdminDb,
    error: cachedConfigError,
  };
}

function isPermissionDeniedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const anyErr = err as { code?: unknown; message?: unknown };
  const code = anyErr.code;
  const msg = String(anyErr.message || '');
  return (
    code === 7 ||
    code === 'permission-denied' ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('Could not load the default credentials') ||
    msg.includes('Unable to detect a Project Id')
  );
}

/**
 * Verifies the caller's Firebase ID token from Authorization: Bearer <token>.
 * Note: Token signature verification works on all projects without IAM.
 */
export async function verifyFirebaseBearer(req: express.Request): Promise<VerifiedCallerResult> {
  const authHeader = String(req.headers.authorization || '').trim();
  if (!authHeader) {
    return { status: 'unauthenticated' };
  }

  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match || !match[1]) {
    return { status: 'invalid-token', error: 'Malformed Authorization Bearer header' };
  }

  const { auth, error } = ensureFirebaseAdmin();
  if (!auth) {
    return { status: 'unauthenticated', error: error || 'Firebase Admin unavailable' };
  }

  try {
    const decoded = await auth.verifyIdToken(match[1].trim());
    const email = String(decoded.email || '').trim().toLowerCase();
    const isAdmin = email === ADMIN_OWNER_EMAIL && Boolean(decoded.email_verified);
    return {
      status: 'authenticated',
      uid: decoded.uid,
      email,
      isAdmin,
    };
  } catch (err) {
    return {
      status: 'invalid-token',
      error: err instanceof Error ? err.message : 'Invalid Firebase ID token',
    };
  }
}

/**
 * Queries Firestore `workspace_snapshots` for the authenticated user's most recent workspace snapshot.
 * Enforces ownerUid / admin authorization in server code because Admin SDK bypasses firestore.rules.
 */
export async function queryLatestWorkspaceSnapshotFromFirestore(
  uid: string,
  isAdmin = false
): Promise<FirestoreWorkspaceSnapshotResult> {
  const { db, error } = ensureFirebaseAdmin();
  if (!db) {
    return { ok: false, error: error || 'Firestore Admin unavailable' };
  }

  try {
    const col = db.collection('workspace_snapshots');

    // Direct doc lookup by UID + single-field query (no composite index required)
    const [directSnap, querySnap] = await Promise.all([
      col.doc(uid).get(),
      col.where('ownerUid', '==', uid).limit(10).get(),
    ]);

    const candidates: Array<{ data: Record<string, unknown>; updatedAtMs: number }> = [];

    const considerDoc = (raw: Record<string, unknown> | undefined) => {
      if (!raw) return;
      const ownerUid = String(raw.ownerUid || '');
      if (ownerUid !== uid && !isAdmin) return;

      let parsedPayload: Record<string, unknown> | null = null;
      if (typeof raw.payloadJson === 'string' && raw.payloadJson.trim()) {
        try {
          parsedPayload = JSON.parse(raw.payloadJson) as Record<string, unknown>;
        } catch {
          parsedPayload = null;
        }
      }

      const merged = parsedPayload ? { ...raw, ...parsedPayload } : raw;
      const ms =
        typeof merged.updatedAtMs === 'number' && Number.isFinite(merged.updatedAtMs)
          ? merged.updatedAtMs
          : typeof merged.updatedAt === 'string'
          ? Date.parse(merged.updatedAt) || 0
          : 0;

      candidates.push({ data: merged, updatedAtMs: ms });
    };

    if (directSnap.exists) {
      considerDoc(directSnap.data() as Record<string, unknown>);
    }
    querySnap.forEach((docSnap) => {
      considerDoc(docSnap.data() as Record<string, unknown>);
    });

    if (candidates.length === 0) {
      return { ok: true, snapshot: null, updatedAtMs: 0 };
    }

    candidates.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    const latest = candidates[0];
    return {
      ok: true,
      snapshot: latest.data,
      updatedAtMs: latest.updatedAtMs,
    };
  } catch (err) {
    const permissionDenied = isPermissionDeniedError(err);
    return {
      ok: false,
      permissionDenied,
      error: err instanceof Error ? err.message : 'Firestore workspace query failed',
    };
  }
}

let serverFirestoreQuotaPausedUntilMs = 0;
let lastServerSnapshotSavedAtMs = 0;

function isServerQuotaExhaustedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const anyErr = err as { code?: unknown; message?: unknown };
  const code = String(anyErr.code || '').toLowerCase();
  const msg = String(anyErr.message || '').toLowerCase();
  return (
    code === '8' ||
    code === 'resource-exhausted' ||
    msg.includes('resource_exhausted') ||
    msg.includes('resource-exhausted') ||
    msg.includes('quota exceeded') ||
    msg.includes('quota limit exceeded')
  );
}

/**
 * Persists the authenticated user's latest workspace snapshot into Firestore `workspace_snapshots/{uid}`
 * keeping payload safely under Firestore's 1MB document limit.
 */
export async function saveWorkspaceSnapshotToFirestore(
  uid: string,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; permissionDenied?: boolean; quotaExceeded?: boolean; error?: string }> {
  if (Date.now() < serverFirestoreQuotaPausedUntilMs) {
    return { ok: false, quotaExceeded: true, error: 'Firestore daily quota paused.' };
  }
  if (Date.now() - lastServerSnapshotSavedAtMs < 5 * 60 * 1000) {
    return { ok: false, error: 'Skipped within 5-minute server snapshot cooldown.' };
  }

  const { db, error } = ensureFirebaseAdmin();
  if (!db) {
    return { ok: false, error: error || 'Firestore Admin unavailable' };
  }

  try {
    let payloadJson = JSON.stringify(payload);
    // Keep well under Firestore 1 MiB document size limit
    if (Buffer.byteLength(payloadJson, 'utf8') > 880_000) {
      const compactPayload = {
        ...payload,
        onus: Array.isArray(payload.onus) ? payload.onus.slice(0, 500) : undefined,
        customers: Array.isArray(payload.customers) ? payload.customers.slice(0, 600) : undefined,
      };
      payloadJson = JSON.stringify(compactPayload);
      if (Buffer.byteLength(payloadJson, 'utf8') > 950_000) {
        return { ok: false, error: 'Snapshot exceeds Firestore 1MB document limit' };
      }
    }

    const updatedAt =
      typeof payload.updatedAt === 'string' && payload.updatedAt
        ? payload.updatedAt
        : new Date().toISOString();
    const updatedAtMs =
      typeof payload.updatedAtMs === 'number' && Number.isFinite(payload.updatedAtMs)
        ? payload.updatedAtMs
        : Date.now();

    const docRef = db.collection('workspace_snapshots').doc(uid);
    await docRef.set(
      {
        ownerUid: uid,
        datasetState: String(payload.datasetState || 'custom').slice(0, 24),
        updatedAt,
        updatedAtMs,
        payloadJson,
      },
      { merge: true }
    );
    lastServerSnapshotSavedAtMs = Date.now();
    return { ok: true };
  } catch (err) {
    const quotaExceeded = isServerQuotaExhaustedError(err);
    if (quotaExceeded) {
      serverFirestoreQuotaPausedUntilMs = Date.now() + 2 * 60 * 60 * 1000;
    }
    return {
      ok: false,
      permissionDenied: isPermissionDeniedError(err),
      quotaExceeded,
      error: err instanceof Error ? err.message : 'Firestore workspace save failed',
    };
  }
}
