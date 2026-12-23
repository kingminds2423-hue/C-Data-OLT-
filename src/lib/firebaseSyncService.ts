import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  auth,
  db,
  ensureFirestoreNetworkOnline,
  formatFirebaseAuthError,
  googleProvider,
  handleFirestoreError,
  isFirestoreQuotaError,
  OperationType,
} from './firebase';
import { cancelActiveSync } from './safeSync';
import {
  CompanyProfileSettings,
  CustomerProfile,
  FiberHealthAlert,
  FieldStaffMember,
  FieldWorkOrder,
  OnuDevice,
  SpeedTestResult,
  TeamMemberProfile,
  WarmRebootSchedule,
} from '../types/olt';
import {
  loadMergedOltBilling,
  MergedOltBillingRowDto,
  OltBillingSyncMeta,
} from '../utils/oltBillingClient';
import { sanitizeTeamMemberProfile } from '../utils/orgProfileStore';
import type { DailyPowerLossLogEntry } from '../utils/powerLossSyncEngine';

const FIRESTORE_QUOTA_PAUSE_KEY = 'olt_firestore_quota_paused_until_v1';
const SNAPSHOT_MIN_INTERVAL_MS = 5 * 60 * 1000; // Max 1 automatic workspace snapshot write per 5 min
let lastSnapshotSavedAtMs = 0;
let lastSnapshotHash = '';
const lastMergedRowDigests = new Map<string, string>();
let lastMergedMetaDigest = '';

function nextUtcResetEpochMs(): number {
  const now = new Date();
  // Daily Firestore quotas reset at midnight Pacific time (~08:00 UTC); pause until next reset window (min 2h, max 16h)
  const target = new Date(now.getTime());
  target.setUTCHours(8, 15, 0, 0);
  if (target.getTime() <= now.getTime()) {
    target.setUTCDate(target.getUTCDate() + 1);
  }
  return Math.min(now.getTime() + 16 * 60 * 60 * 1000, Math.max(now.getTime() + 2 * 60 * 60 * 1000, target.getTime()));
}

export function isFirestoreWritePaused(): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    const raw = localStorage.getItem(FIRESTORE_QUOTA_PAUSE_KEY);
    if (!raw) return false;
    const until = Number(raw);
    if (!Number.isFinite(until) || Date.now() >= until) {
      localStorage.removeItem(FIRESTORE_QUOTA_PAUSE_KEY);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function getFirestoreQuotaPausedUntil(): number | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(FIRESTORE_QUOTA_PAUSE_KEY);
    const until = raw ? Number(raw) : 0;
    return Number.isFinite(until) && until > Date.now() ? until : null;
  } catch {
    return null;
  }
}

export function clearFirestoreQuotaCircuitBreaker(): void {
  try {
    localStorage.removeItem(FIRESTORE_QUOTA_PAUSE_KEY);
  } catch {
    // ignore storage errors
  }
}

function tripQuotaCircuitBreaker(error: unknown): boolean {
  if (!isFirestoreQuotaError(error)) return false;
  const until = nextUtcResetEpochMs();
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FIRESTORE_QUOTA_PAUSE_KEY, String(until));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('olt-firestore-quota-exceeded', {
          detail: { pausedUntil: until, message: error instanceof Error ? error.message : String(error) },
        })
      );
    }
  } catch {
    // ignore storage/event errors
  }
  return true;
}

function fastStringDigest(input: string): string {
  let h1 = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h1 ^= input.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
  }
  return `${input.length}:${(h1 >>> 0).toString(36)}`;
}

const sanitizeId = (raw: string, fallbackPrefix: string): string => {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 110);
  return cleaned || `${fallbackPrefix}_${Date.now()}`;
};

const clip = (val: unknown, max: number, fallback = ''): string => {
  const s = typeof val === 'string' ? val.trim() : val !== undefined && val !== null ? String(val).trim() : fallback;
  return (s || fallback).slice(0, max);
};

export async function signInFirebaseOperator(): Promise<User | null> {
  await ensureFirestoreNetworkOnline();
  let user: User | null = null;
  try {
    const cred = await signInWithPopup(auth, googleProvider);
    user = cred.user;
  } catch (err) {
    throw new Error(formatFirebaseAuthError(err));
  }
  if (user && user.emailVerified) {
    const userPath = `users/${user.uid}`;
    try {
      const ref = doc(db, 'users', user.uid);
      const existingSnap = await getDoc(ref);
      if (!existingSnap.exists()) {
        await setDoc(ref, {
          uid: user.uid,
          email: clip(user.email, 254, 'operator@bhola.net'),
          displayName: clip(user.displayName || user.email?.split('@')[0], 120, 'OLT Operator'),
          role: 'operator',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(
          ref,
          {
            displayName: clip(user.displayName || user.email?.split('@')[0], 120, 'OLT Operator'),
            email: clip(user.email, 254, 'operator@bhola.net'),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, userPath);
    }
  }
  return user;
}

export async function loginStaffWithEmail(email: string, password: string): Promise<User> {
  await ensureFirestoreNetworkOnline();
  let user: User;
  try {
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    user = cred.user;
  } catch (err) {
    throw new Error(formatFirebaseAuthError(err));
  }
  if (user && user.emailVerified) {
    const userPath = `users/${user.uid}`;
    try {
      const ref = doc(db, 'users', user.uid);
      const existingSnap = await getDoc(ref);
      if (!existingSnap.exists()) {
        await setDoc(ref, {
          uid: user.uid,
          email: clip(user.email, 254, 'operator@bhola.net'),
          displayName: clip(user.displayName || user.email?.split('@')[0], 120, 'OLT Staff'),
          role: 'operator',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(
          ref,
          {
            displayName: clip(user.displayName || user.email?.split('@')[0], 120, 'OLT Staff'),
            email: clip(user.email, 254, 'operator@bhola.net'),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, userPath);
    }
  }
  return user;
}

export async function logoutStaff(): Promise<void> {
  cancelActiveSync();
  await signOut(auth);
}

export async function signOutFirebaseOperator(): Promise<void> {
  cancelActiveSync();
  await signOut(auth);
}

export function waitForSignedInUser(timeoutMs = 10_000): Promise<User> {
  if (auth.currentUser) {
    return Promise.resolve(auth.currentUser);
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      unsubscribe();
      reject(new Error('User is not signed in'));
    }, timeoutMs);

    const unsubscribe = onAuthStateChanged(
      auth,
      (user) => {
        if (user) {
          clearTimeout(timer);
          unsubscribe();
          resolve(user);
        }
      },
      (err) => {
        clearTimeout(timer);
        unsubscribe();
        reject(new Error(formatFirebaseAuthError(err)));
      }
    );
  });
}

/**
 * Push merged Billing + OLT subscriber records using user's exact sync-bridge schema:
 * { memberId, name, mobile, billStatus, mac, ponPort, lengthMeter, rxPower, txPower, status, losReason, lastSynced }
 */
export async function syncCustomersToFirestore(
  customers: CustomerProfile[],
  onus: OnuDevice[]
): Promise<number> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || isFirestoreWritePaused()) return 0;
  await ensureFirestoreNetworkOnline();

  const onuById = new Map<string, OnuDevice>();
  const onuByMac = new Map<string, OnuDevice>();
  for (const o of onus) {
    onuById.set(o.id, o);
    const macKey = o.mac.toUpperCase().replace(/[^A-F0-9]/g, '');
    if (macKey) onuByMac.set(macKey, o);
    for (const cm of o.clientMacs || []) {
      const cKey = cm.toUpperCase().replace(/[^A-F0-9]/g, '');
      if (cKey && !onuByMac.has(cKey)) onuByMac.set(cKey, o);
    }
  }

  const nowIso = new Date().toISOString();
  const subset = customers.slice(0, 400);
  const path = 'synced_customers';
  let written = 0;

  const uidSuffix = sanitizeId(user.uid, 'op').slice(0, 14);
  try {
    // Check existing docs owned by this user so createdAt stays immutable on updates
    const existingSnap = await getDocs(
      query(collection(db, path), where('ownerUid', '==', user.uid))
    );
    const existingDocs = new Set<string>();
    existingSnap.forEach((d) => existingDocs.add(d.id));

    for (let i = 0; i < subset.length; i += 200) {
      const chunk = subset.slice(i, i + 200);
      const batch = writeBatch(db);
      for (const c of chunk) {
        const basePart = sanitizeId(c.customerCode || c.id, 'cust').slice(0, 96);
        const docId = sanitizeId(`${basePart}_${uidSuffix}`, 'cust');
        const macKey = (c.routerMac || '').toUpperCase().replace(/[^A-F0-9]/g, '');
        const liveOlt = (c.linkedOnuId ? onuById.get(c.linkedOnuId) : undefined) || onuByMac.get(macKey);

        const payload: Record<string, unknown> = {
          memberId: clip(c.customerCode || c.id, 64, docId),
          name: clip(c.fullName, 160, 'Subscriber'),
          mobile: clip(c.phone, 40, ''),
          billStatus: c.billingStatus === 'Due' || c.billingStatus === 'Suspended' ? c.billingStatus : 'Active',
          mac: clip(liveOlt?.mac || c.routerMac || 'N/A', 32, 'N/A'),
          ponPort: clip(liveOlt?.ponPortId || c.onuPortHint || 'N/A', 24, 'N/A'),
          lengthMeter: liveOlt ? Math.max(0, Math.round(liveOlt.distanceKm * 1000)) : 0,
          rxPower: liveOlt && liveOlt.rxPowerDbm !== null ? `${liveOlt.rxPowerDbm.toFixed(2)} dBm` : 'Offline',
          txPower: liveOlt && liveOlt.txPowerDbm !== null ? `${liveOlt.txPowerDbm.toFixed(2)} dBm` : 'N/A',
          status: liveOlt?.status || 'Offline',
          losReason: clip(
            liveOlt?.offlineReason || (liveOlt?.status === 'LOS' ? 'Fiber LOS' : 'None'),
            160,
            'None'
          ),
          packageName: clip(c.packageName, 100, 'Standard'),
          address: clip(c.address, 240, ''),
          areaZone: clip(c.areaZone, 100, 'Bhola Sadar'),
          downMbps: liveOlt ? Number(liveOlt.rxMbps.toFixed(2)) : 0,
          upMbps: liveOlt ? Number(liveOlt.txMbps.toFixed(2)) : 0,
          monthlyFeeBdt: Math.max(0, Number(c.monthlyFeeBdt) || 0),
          lastSynced: clip(nowIso, 64),
          ownerUid: user.uid,
          updatedAt: serverTimestamp(),
        };

        const ref = doc(db, path, docId);
        if (existingDocs.has(docId)) {
          batch.set(ref, payload, { merge: true });
        } else {
          batch.set(ref, { ...payload, createdAt: serverTimestamp() });
        }
        written++;
      }
      await batch.commit();
    }
    return written;
  } catch (error) {
    tripQuotaCircuitBreaker(error);
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveWarmRebootScheduleToFirestore(
  schedule: WarmRebootSchedule
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || isFirestoreWritePaused()) return;
  const uidSuffix = sanitizeId(user.uid, 'op').slice(0, 14);
  const baseDocId = sanitizeId(schedule.id, 'sched').slice(0, 96);
  const docId = sanitizeId(`${baseDocId}_${uidSuffix}`, 'sched');
  const path = `warm_reboot_schedules/${docId}`;
  try {
    const ref = doc(db, 'warm_reboot_schedules', docId);
    const snap = await getDoc(ref);
    const basePayload = {
      ponPort: schedule.ponPortId,
      windowTime: clip(schedule.windowTime, 5, '03:30'),
      recurrence: schedule.recurrence,
      weekdays: (schedule.weekdays || []).slice(0, 7).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6),
      onlyIfStuckSessions: Boolean(schedule.onlyIfStuckSessions),
      enabled: Boolean(schedule.enabled),
      ...(schedule.lastExecutedAt ? { lastExecutedAt: clip(schedule.lastExecutedAt, 64) } : {}),
      ...(schedule.note ? { note: clip(schedule.note, 200) } : {}),
      ownerUid: user.uid,
      updatedAt: serverTimestamp(),
    };
    if (snap.exists()) {
      await setDoc(ref, basePayload, { merge: true });
    } else {
      await setDoc(ref, { ...basePayload, createdAt: serverTimestamp() });
    }
  } catch (error) {
    tripQuotaCircuitBreaker(error);
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

const fiberAlertSyncCache = new Map<string, string>();
const fiberAlertInFlight = new Map<string, Promise<void>>();

export async function saveFiberHealthAlertToFirestore(
  alert: FiberHealthAlert
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || isFirestoreWritePaused()) return;
  const uidSuffix = sanitizeId(user.uid, 'op').slice(0, 14);
  const baseDocId = sanitizeId(alert.id, 'fha').slice(0, 96);
  const docId = sanitizeId(`${baseDocId}_${uidSuffix}`, 'fha');
  const path = `fiber_health_alerts/${docId}`;

  const prevRx = Number.isFinite(alert.previousRxDbm)
    ? Math.max(-60, Math.min(20, alert.previousRxDbm))
    : -35;
  const currRx = Number.isFinite(alert.currentRxDbm)
    ? Math.max(-60, Math.min(20, alert.currentRxDbm))
    : -35;
  const dropVal = Number.isFinite(alert.dropDbm)
    ? Math.max(0, Math.min(80, alert.dropDbm))
    : 0;
  const distVal = Number.isFinite(alert.distanceMeters)
    ? Math.max(0, Math.min(100000, Math.round(alert.distanceMeters)))
    : 0;
  const severity = alert.severity === 'warning' ? 'warning' : 'critical';
  const losReason = clip(alert.reason, 160, 'Rx Drop > 3 dBm');
  const detectedAt = clip(alert.detectedAt, 64);
  const ack = Boolean(alert.acknowledged);
  const digest = `${ack}|${prevRx}|${currRx}|${dropVal}|${severity}|${losReason}`;

  if (fiberAlertSyncCache.get(docId) === digest) return;

  const priorFlight = fiberAlertInFlight.get(docId);
  if (priorFlight) {
    await priorFlight.catch(() => undefined);
    if (fiberAlertSyncCache.get(docId) === digest) return;
  }

  const run = (async () => {
    try {
      const ref = doc(db, 'fiber_health_alerts', docId);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        const existingData = snap.data() as Record<string, unknown> | undefined;
        const alreadyAcked = Boolean(existingData?.acknowledged);
        // Terminal lock: once acknowledged in Firestore, non-admin updates are disallowed and unnecessary
        if (alreadyAcked) {
          fiberAlertSyncCache.set(docId, digest);
          return;
        }
        if (ack) {
          await setDoc(
            ref,
            {
              acknowledged: true,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
          fiberAlertSyncCache.set(docId, digest);
          return;
        }
        const unchanged =
          existingData?.previousRxDbm === prevRx &&
          existingData?.currentRxDbm === currRx &&
          existingData?.dropDbm === dropVal &&
          existingData?.severity === severity &&
          existingData?.losReason === losReason;
        if (unchanged) {
          fiberAlertSyncCache.set(docId, digest);
          return;
        }
        await setDoc(
          ref,
          {
            previousRxDbm: prevRx,
            currentRxDbm: currRx,
            dropDbm: dropVal,
            severity,
            losReason,
            detectedAt,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        fiberAlertSyncCache.set(docId, digest);
      } else {
        await setDoc(ref, {
          onuId: clip(alert.onuId, 128, 'onu-0'),
          onuName: clip(alert.onuName, 160, 'ONU'),
          onuMac: clip(alert.onuMac, 32, '00:00:00:00:00:00'),
          ponPort: clip(alert.ponPortId, 24, 'PON1'),
          previousRxDbm: prevRx,
          currentRxDbm: currRx,
          dropDbm: dropVal,
          distanceMeters: distVal,
          severity,
          acknowledged: false,
          losReason,
          detectedAt,
          ownerUid: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        if (ack) {
          await setDoc(
            ref,
            {
              acknowledged: true,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        }
        fiberAlertSyncCache.set(docId, digest);
      }
    } catch (error) {
      if (tripQuotaCircuitBreaker(error)) return;
      handleFirestoreError(error, OperationType.WRITE, path);
    } finally {
      fiberAlertInFlight.delete(docId);
    }
  })();

  fiberAlertInFlight.set(docId, run);
  await run;
}

export async function saveSpeedTestResultToFirestore(
  result: SpeedTestResult
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || isFirestoreWritePaused()) return;
  const uidSuffix = sanitizeId(user.uid, 'op').slice(0, 14);
  const baseDocId = sanitizeId(result.id, 'spd').slice(0, 96);
  const docId = sanitizeId(`${baseDocId}_${uidSuffix}`, 'spd');
  const path = `speed_test_results/${docId}`;
  try {
    const ref = doc(db, 'speed_test_results', docId);
    const snap = await getDoc(ref);
    const payload = {
      customerId: clip(result.customerId, 128, 'cust'),
      customerName: clip(result.customerName, 160, 'Customer'),
      customerCode: clip(result.customerCode, 64, ''),
      ponPort: clip(result.ponPortId, 24, 'N/A'),
      mac: clip(result.mac, 32, 'N/A'),
      pingMs: Number.isFinite(result.pingMs) ? Math.max(0, Math.min(10000, result.pingMs)) : 0,
      jitterMs: Number.isFinite(result.jitterMs) ? Math.max(0, Math.min(5000, result.jitterMs)) : 0,
      packetLossPct: Number.isFinite(result.packetLossPct) ? Math.max(0, Math.min(100, result.packetLossPct)) : 0,
      downloadMbps: Number.isFinite(result.downloadMbps) ? Math.max(0, Math.min(100000, result.downloadMbps)) : 0,
      uploadMbps: Number.isFinite(result.uploadMbps) ? Math.max(0, Math.min(100000, result.uploadMbps)) : 0,
      rxPowerDbm: Number.isFinite(result.rxPowerDbm) ? Math.max(-60, Math.min(20, result.rxPowerDbm)) : -35,
      txPowerDbm: Number.isFinite(result.txPowerDbm) ? Math.max(-60, Math.min(20, result.txPowerDbm)) : 0,
      lengthMeters: Number.isFinite(result.lengthMeters) ? Math.max(0, Math.min(100000, Math.round(result.lengthMeters))) : 0,
      losStatus: clip(result.losStatus, 40, 'Online'),
      ownerUid: user.uid,
      updatedAt: serverTimestamp(),
    };
    if (snap.exists()) {
      await setDoc(
        ref,
        {
          pingMs: payload.pingMs,
          jitterMs: payload.jitterMs,
          packetLossPct: payload.packetLossPct,
          downloadMbps: payload.downloadMbps,
          uploadMbps: payload.uploadMbps,
          losStatus: payload.losStatus,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    tripQuotaCircuitBreaker(error);
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface CustomerHistoricalTelemetryPoint {
  id: string;
  source: 'speed_test' | 'synced_customer';
  timestampMs: number;
  timestampIso: string;
  timeLabel: string;
  downloadMbps: number;
  uploadMbps: number;
  pingMs: number | null;
  rxPowerDbm: number | null;
  txPowerDbm: number | null;
  jitterMs?: number;
  packetLossPct?: number;
  losStatus: string;
  ponPort: string;
  mac: string;
}

function parseTimestampMs(raw: unknown, fallbackIso?: string): { ms: number; iso: string } {
  if (raw instanceof Timestamp) {
    const d = raw.toDate();
    return { ms: d.getTime(), iso: d.toISOString() };
  }
  if (raw && typeof raw === 'object' && 'seconds' in (raw as Record<string, unknown>)) {
    const secs = Number((raw as { seconds: unknown }).seconds);
    if (Number.isFinite(secs)) {
      const d = new Date(secs * 1000);
      return { ms: d.getTime(), iso: d.toISOString() };
    }
  }
  if (typeof raw === 'string' && raw.trim()) {
    const t = Date.parse(raw);
    if (Number.isFinite(t)) return { ms: t, iso: new Date(t).toISOString() };
  }
  if (fallbackIso) {
    const t = Date.parse(fallbackIso);
    if (Number.isFinite(t)) return { ms: t, iso: new Date(t).toISOString() };
  }
  const now = Date.now();
  return { ms: now, iso: new Date(now).toISOString() };
}

function parseDbmString(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw !== 'string') return null;
  const m = raw.match(/-?\d+(?:\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : null;
}

function formatPointLabel(ms: number): string {
  const d = new Date(ms);
  return `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

/**
 * Subscribe in real time to Firestore `speed_test_results` and `synced_customers`
 * for a specific customer, returning chronological historical Download/Upload/Ping/Power points.
 */
export function subscribeToCustomerFirestoreHistory(
  customer: CustomerProfile,
  linkedOnu: OnuDevice | undefined,
  onUpdate: (payload: {
    points: CustomerHistoricalTelemetryPoint[];
    speedTestDocsCount: number;
    syncedCustomerDocsCount: number;
    errorMessage?: string;
  }) => void
): () => void {
  const user = auth.currentUser;
  if (!user) {
    onUpdate({
      points: [],
      speedTestDocsCount: 0,
      syncedCustomerDocsCount: 0,
    });
    return () => undefined;
  }
  void ensureFirestoreNetworkOnline();

  const custIdLower = customer.id.trim().toLowerCase();
  const custCodeLower = customer.customerCode.trim().toLowerCase();
  const macKeys = new Set<string>();
  const addMac = (m?: string | null) => {
    if (!m) return;
    const hex = m.toUpperCase().replace(/[^A-F0-9]/g, '');
    if (hex.length >= 12) macKeys.add(hex);
  };
  addMac(customer.routerMac);
  addMac(linkedOnu?.mac);
  for (const cm of linkedOnu?.clientMacs || []) addMac(cm);

  let speedPoints: CustomerHistoricalTelemetryPoint[] = [];
  let syncedPoints: CustomerHistoricalTelemetryPoint[] = [];
  let lastErr: string | undefined;

  const emit = () => {
    const merged = [...syncedPoints, ...speedPoints].sort((a, b) => a.timestampMs - b.timestampMs);
    onUpdate({
      points: merged,
      speedTestDocsCount: speedPoints.length,
      syncedCustomerDocsCount: syncedPoints.length,
      errorMessage: lastErr,
    });
  };

  const speedPath = 'speed_test_results';
  const unsubSpeed = onSnapshot(
    query(collection(db, speedPath), where('ownerUid', '==', user.uid)),
    (snap) => {
      const matched: CustomerHistoricalTelemetryPoint[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        const docCustId = String(d.customerId || '').trim().toLowerCase();
        const docCustCode = String(d.customerCode || '').trim().toLowerCase();
        const docMacHex = String(d.mac || '').toUpperCase().replace(/[^A-F0-9]/g, '');
        const isMatch =
          (docCustId && docCustId === custIdLower) ||
          (docCustCode && docCustCode === custCodeLower) ||
          (docMacHex.length >= 12 && macKeys.has(docMacHex));
        if (!isMatch) return;

        const { ms, iso } = parseTimestampMs(d.createdAt || d.updatedAt);
        matched.push({
          id: docSnap.id,
          source: 'speed_test',
          timestampMs: ms,
          timestampIso: iso,
          timeLabel: formatPointLabel(ms),
          downloadMbps: Number(Number(d.downloadMbps ?? 0).toFixed(1)),
          uploadMbps: Number(Number(d.uploadMbps ?? 0).toFixed(1)),
          pingMs: typeof d.pingMs === 'number' && Number.isFinite(d.pingMs) ? Math.round(d.pingMs) : null,
          rxPowerDbm:
            typeof d.rxPowerDbm === 'number' && Number.isFinite(d.rxPowerDbm)
              ? Number(d.rxPowerDbm.toFixed(2))
              : null,
          txPowerDbm:
            typeof d.txPowerDbm === 'number' && Number.isFinite(d.txPowerDbm)
              ? Number(d.txPowerDbm.toFixed(2))
              : null,
          jitterMs: typeof d.jitterMs === 'number' ? d.jitterMs : undefined,
          packetLossPct: typeof d.packetLossPct === 'number' ? d.packetLossPct : undefined,
          losStatus: String(d.losStatus || 'Online'),
          ponPort: String(d.ponPort || linkedOnu?.ponPortId || 'N/A'),
          mac: String(d.mac || linkedOnu?.mac || customer.routerMac || 'N/A'),
        });
      });
      speedPoints = matched;
      lastErr = undefined;
      emit();
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, speedPath);
      } catch (wrapped) {
        lastErr = wrapped instanceof Error ? wrapped.message : String(error);
        emit();
      }
    }
  );

  const syncedPath = 'synced_customers';
  const unsubSynced = onSnapshot(
    query(collection(db, syncedPath), where('ownerUid', '==', user.uid)),
    (snap) => {
      const matched: CustomerHistoricalTelemetryPoint[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        const docMemberId = String(d.memberId || '').trim().toLowerCase();
        const docMacHex = String(d.mac || '').toUpperCase().replace(/[^A-F0-9]/g, '');
        const isMatch =
          (docMemberId && (docMemberId === custCodeLower || docMemberId === custIdLower)) ||
          (docMacHex.length >= 12 && macKeys.has(docMacHex));
        if (!isMatch) return;

        const { ms, iso } = parseTimestampMs(d.updatedAt || d.createdAt, typeof d.lastSynced === 'string' ? d.lastSynced : undefined);
        const rxVal = parseDbmString(d.rxPower);
        const txVal = parseDbmString(d.txPower);
        const statusStr = String(d.status || 'Offline');
        const derivedPing =
          statusStr === 'Online'
            ? Math.max(2, Math.round(3 + (Number(d.lengthMeter || 0) / 1000) * 1.6 + (rxVal !== null && rxVal < -25 ? 12 : 0)))
            : null;

        matched.push({
          id: `sync-${docSnap.id}`,
          source: 'synced_customer',
          timestampMs: ms,
          timestampIso: iso,
          timeLabel: formatPointLabel(ms),
          downloadMbps: Number(Number(d.downMbps ?? 0).toFixed(1)),
          uploadMbps: Number(Number(d.upMbps ?? 0).toFixed(1)),
          pingMs: derivedPing,
          rxPowerDbm: rxVal,
          txPowerDbm: txVal,
          losStatus: d.losReason && d.losReason !== 'None' ? `${statusStr} (${d.losReason})` : statusStr,
          ponPort: String(d.ponPort || 'N/A'),
          mac: String(d.mac || 'N/A'),
        });
      });
      syncedPoints = matched;
      emit();
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, syncedPath);
      } catch (wrapped) {
        lastErr = wrapped instanceof Error ? wrapped.message : String(error);
        emit();
      }
    }
  );

  return () => {
    unsubSpeed();
    unsubSynced();
  };
}

export async function syncFieldStaffMemberToFirestore(
  member: FieldStaffMember
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || isFirestoreWritePaused()) return;
  const baseDocId = sanitizeId(member.id, 'staff');
  let targetDocId = baseDocId;
  let path = `field_staff_members/${targetDocId}`;
  try {
    let ref = doc(db, 'field_staff_members', targetDocId);
    let snap;
    try {
      snap = await getDoc(ref);
    } catch {
      targetDocId = sanitizeId(`${baseDocId}_${user.uid.slice(0, 14)}`, 'staff');
      path = `field_staff_members/${targetDocId}`;
      ref = doc(db, 'field_staff_members', targetDocId);
      snap = await getDoc(ref);
    }
    const payload = {
      staffId: clip(member.id, 128, baseDocId),
      name: clip(member.name, 80, 'Field Staff'),
      phone: clip(member.phone, 32, 'N/A'),
      role: member.role,
      areaZone: clip(member.areaZone, 80, 'Bhola Sadar'),
      status: member.status === 'online' ? 'online' : 'offline',
      verifiedCount: Math.max(0, Math.min(100000, Math.round(member.verifiedCount || 0))),
      lastSeenAt: clip(member.lastSeenAt || new Date().toISOString(), 64),
      ownerUid: user.uid,
      updatedAt: serverTimestamp(),
    };
    if (snap.exists()) {
      await setDoc(ref, payload, { merge: true });
    } else {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    }
  } catch (error) {
    if (tripQuotaCircuitBreaker(error)) return;
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveFieldWorkOrderToFirestore(
  order: FieldWorkOrder
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || isFirestoreWritePaused()) return;
  const baseDocId = sanitizeId(order.id, 'order');
  let targetDocId = baseDocId;
  let path = `field_work_orders/${targetDocId}`;
  try {
    let ref = doc(db, 'field_work_orders', targetDocId);
    let snap;
    try {
      snap = await getDoc(ref);
    } catch {
      targetDocId = sanitizeId(`${baseDocId}_${user.uid.slice(0, 14)}`, 'order');
      path = `field_work_orders/${targetDocId}`;
      ref = doc(db, 'field_work_orders', targetDocId);
      snap = await getDoc(ref);
    }
    const beforeRx =
      typeof order.beforeSnapshot?.rxPowerDbm === 'number' && Number.isFinite(order.beforeSnapshot.rxPowerDbm)
        ? Math.max(-60, Math.min(20, order.beforeSnapshot.rxPowerDbm))
        : -40;
    const afterRx =
      typeof order.verification?.afterSnapshot?.rxPowerDbm === 'number' &&
      Number.isFinite(order.verification.afterSnapshot.rxPowerDbm)
        ? Math.max(-60, Math.min(20, order.verification.afterSnapshot.rxPowerDbm))
        : undefined;

    const payload: Record<string, unknown> = {
      orderId: clip(order.id, 128, baseDocId),
      title: clip(order.title, 180, 'Field Fiber Repair'),
      issueType: clip(order.issueType, 80, 'LOS / Fiber Cut'),
      priority: order.priority === 'critical' || order.priority === 'high' ? order.priority : 'normal',
      status: order.status,
      ...(order.ponPortId ? { ponPort: clip(order.ponPortId, 24) } : {}),
      ...(order.onuMac ? { onuMac: clip(order.onuMac, 32) } : {}),
      ...(order.customerName ? { customerName: clip(order.customerName, 140) } : {}),
      ...(order.customerPhone ? { customerPhone: clip(order.customerPhone, 40) } : {}),
      address: clip(order.address, 240, 'Bhola Sadar'),
      ...(order.assignedStaffId ? { assignedStaffId: clip(order.assignedStaffId, 128) } : {}),
      ...(order.assignedStaffName ? { assignedStaffName: clip(order.assignedStaffName, 80) } : {}),
      fieldNotes: clip(order.fieldNotes, 1000, ''),
      ...(order.repairAction ? { repairAction: clip(order.repairAction, 140) } : {}),
      beforeRxDbm: beforeRx,
      ...(afterRx !== undefined ? { afterRxDbm: afterRx } : {}),
      verifiedVerdict: order.verification?.verdict || 'pending',
      ...(order.verification?.verifiedAt ? { verifiedAt: clip(order.verification.verifiedAt, 64) } : {}),
      ...(order.checkIn && Number.isFinite(order.checkIn.latitude) && Number.isFinite(order.checkIn.longitude)
        ? {
            checkInLat: Math.max(-90, Math.min(90, Number(order.checkIn.latitude.toFixed(6)))),
            checkInLng: Math.max(-180, Math.min(180, Number(order.checkIn.longitude.toFixed(6)))),
            ...(typeof order.checkIn.accuracyMeters === 'number' && Number.isFinite(order.checkIn.accuracyMeters)
              ? { checkInAccuracyM: Math.max(0, Math.min(50000, Math.round(order.checkIn.accuracyMeters))) }
              : {}),
            checkedInAt: clip(order.checkIn.checkedInAt || new Date().toISOString(), 64),
            checkedInBy: clip(order.checkIn.checkedInBy || 'Field Staff', 80),
            checkInCount: Math.max(1, Math.min(1000, order.checkInLogs?.length || 1)),
          }
        : {}),
      ownerUid: user.uid,
      updatedAt: serverTimestamp(),
    };
    if (snap.exists()) {
      await setDoc(ref, payload, { merge: true });
    } else {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    }
  } catch (error) {
    if (tripQuotaCircuitBreaker(error)) return;
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface OltBillingMergedFirestoreRow extends MergedOltBillingRowDto {
  id: string;
  syncedAt?: string;
  ownerUid: string;
}

export interface OltSyncMetaFirestoreDoc {
  totalRows: number;
  attentionCount?: number;
  mode?: string;
  oltIp?: string;
  pollSource?: string;
  persistedAt?: string;
  ownerUid: string;
}

export async function saveOltBillingMergedToFirestore(
  rows: MergedOltBillingRowDto[],
  meta?: Partial<OltBillingSyncMeta>
): Promise<{ savedCount: number; persistedAt: string }> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Firestore-এ ডেটা সেভ করতে অনুগ্রহ করে Google দিয়ে ভেরিফাইড সাইন-ইন করুন।');
  }
  if (isFirestoreWritePaused()) {
    throw new Error(
      'Firestore দৈনিক ফ্রি Write কোটা সীমা পূর্ণ হয়েছে — লোকাল ও সার্ভার ব্যাকআপে ডেটা নিরাপদ আছে, কোটা রিসেটের পর আবার সিঙ্ক হবে।'
    );
  }
  await ensureFirestoreNetworkOnline();

  const nowIso = new Date().toISOString();
  const mergedPath = 'olt_billing_merged';
  const uidSuffix = sanitizeId(user.uid, 'op').slice(0, 14);

  // Deduplicate by deterministic per-operator docId and skip unchanged rows to save daily write units
  const deduped = new Map<string, MergedOltBillingRowDto>();
  for (const r of Array.isArray(rows) ? rows : []) {
    const rawKey = String(r.customerId || r.onuMac || r.pppoeUser || '').trim();
    if (!rawKey) continue;
    const basePart = sanitizeId(rawKey, 'merged').slice(0, 96);
    const docId = sanitizeId(`${basePart}_${uidSuffix}`, 'merged');
    deduped.set(docId, r);
  }

  const allEntries = Array.from(deduped.entries()).slice(0, 1000);
  const changedEntries = allEntries.filter(([docId, r]) => {
    const digest = `${r.name}|${r.phone}|${r.pppoeUser}|${r.ponPort}|${r.onuMac}|${r.oltStatus}|${r.rxPowerDbm}|${r.distanceMeters}|${r.dueAmount}|${r.billingStatus}|${r.needsAttention}`;
    return lastMergedRowDigests.get(docId) !== digest;
  });

  if (changedEntries.length === 0 && lastMergedMetaDigest === `${allEntries.length}|${meta?.oltIp || ''}|${meta?.mode || ''}`) {
    return { savedCount: 0, persistedAt: nowIso };
  }

  const entries = changedEntries;
  let savedCount = 0;

  try {
    const existingSnap = await getDocs(
      query(collection(db, mergedPath), where('ownerUid', '==', user.uid))
    );
    const existingIds = new Set<string>();
    existingSnap.forEach((d) => existingIds.add(d.id));

    for (let i = 0; i < entries.length; i += 200) {
      const chunk = entries.slice(i, i + 200);
      const batch = writeBatch(db);

      for (const [docId, r] of chunk) {
        const ref = doc(db, mergedPath, docId);
        const rxVal =
          typeof r.rxPowerDbm === 'number' && Number.isFinite(r.rxPowerDbm)
            ? Math.max(-60, Math.min(20, Number(r.rxPowerDbm.toFixed(2))))
            : null;
        const distVal =
          typeof r.distanceMeters === 'number' && Number.isFinite(r.distanceMeters)
            ? Math.max(0, Math.min(100000, Math.round(r.distanceMeters)))
            : null;
        const dueVal =
          typeof r.dueAmount === 'number' && Number.isFinite(r.dueAmount)
            ? Math.max(0, Math.min(1000000, Number(r.dueAmount)))
            : 0;

        const payload: Record<string, unknown> = {
          customerId: clip(r.customerId || docId, 128, docId),
          name: clip(r.name, 160, 'Subscriber'),
          phone: clip(r.phone, 40, ''),
          pppoeUser: clip(r.pppoeUser, 80, ''),
          oltIp: clip(r.oltIp, 80, '103.148.72.28'),
          ponPort: r.ponPort ? clip(r.ponPort, 40) : null,
          onuMac: r.onuMac ? clip(String(r.onuMac).toUpperCase(), 32) : null,
          oltStatus: clip(r.oltStatus, 24, 'UNKNOWN'),
          rxPowerDbm: rxVal,
          distanceMeters: distVal,
          packageName: clip(r.packageName, 100, 'Standard'),
          dueAmount: dueVal,
          billingStatus: clip(r.billingStatus, 24, 'UNKNOWN'),
          lastPaidAt: r.lastPaidAt ? clip(r.lastPaidAt, 64) : null,
          needsAttention: Boolean(r.needsAttention),
          syncedAt: clip(nowIso, 64),
          ownerUid: user.uid,
          updatedAt: serverTimestamp(),
        };

        if (existingIds.has(docId)) {
          batch.set(ref, payload, { merge: true });
        } else {
          batch.set(ref, { ...payload, createdAt: serverTimestamp() });
        }
        savedCount++;
      }

      await batch.commit();
      for (const [docId, r] of chunk) {
        const digest = `${r.name}|${r.phone}|${r.pppoeUser}|${r.ponPort}|${r.onuMac}|${r.oltStatus}|${r.rxPowerDbm}|${r.distanceMeters}|${r.dueAmount}|${r.billingStatus}|${r.needsAttention}`;
        lastMergedRowDigests.set(docId, digest);
      }
    }
  } catch (error) {
    tripQuotaCircuitBreaker(error);
    handleFirestoreError(error, OperationType.WRITE, mergedPath);
  }

  const metaId = sanitizeId(`latest_${user.uid}`, 'meta');
  const metaPath = `olt_sync_meta/${metaId}`;
  try {
    const metaRef = doc(db, 'olt_sync_meta', metaId);
    const metaSnap = await getDoc(metaRef);
    const attentionTotal = allEntries.reduce((acc, [, r]) => acc + (r.needsAttention ? 1 : 0), 0);
    const metaPayload = {
      totalRows: Math.max(0, Math.min(100000, Math.trunc(allEntries.length))),
      attentionCount: Math.max(0, Math.min(100000, Math.trunc(attentionTotal))),
      mode: clip(meta?.mode || 'snmp', 16, 'snmp'),
      oltIp: clip(meta?.oltIp || '103.148.72.28', 80, '103.148.72.28'),
      pollSource: clip(meta?.lastPollSource || 'workspace-fallback', 32, 'workspace-fallback'),
      persistedAt: clip(nowIso, 64),
      ownerUid: user.uid,
      updatedAt: serverTimestamp(),
    };
    if (metaSnap.exists()) {
      await setDoc(metaRef, metaPayload, { merge: true });
    } else {
      await setDoc(metaRef, { ...metaPayload, createdAt: serverTimestamp() });
    }
    lastMergedMetaDigest = `${allEntries.length}|${meta?.oltIp || ''}|${meta?.mode || ''}`;
  } catch (error) {
    tripQuotaCircuitBreaker(error);
    handleFirestoreError(error, OperationType.WRITE, metaPath);
  }

  return { savedCount, persistedAt: nowIso };
}

export async function fetchAndSaveMergedToFirestore(options: {
  search?: string;
  status?: string;
  attentionOnly?: boolean;
  apiBase?: string;
  apiKey?: string;
} = {}): Promise<{
  savedCount: number;
  persistedAt: string;
  meta: OltBillingSyncMeta;
  rows: MergedOltBillingRowDto[];
}> {
  const res = await loadMergedOltBilling(options);
  const rows = Array.isArray(res.data) ? res.data : [];
  const { savedCount, persistedAt } = await saveOltBillingMergedToFirestore(rows, res.meta);
  return {
    savedCount,
    persistedAt,
    meta: res.meta,
    rows,
  };
}

export function subscribeToOltBillingMerged(
  ownerUid: string,
  onUpdate: (payload: {
    rows: OltBillingMergedFirestoreRow[];
    syncMeta: OltSyncMetaFirestoreDoc | null;
  }) => void,
  onError: (message: string) => void
): () => void {
  if (!ownerUid) {
    onUpdate({ rows: [], syncMeta: null });
    return () => undefined;
  }
  void ensureFirestoreNetworkOnline();

  let latestRows: OltBillingMergedFirestoreRow[] = [];
  let latestMeta: OltSyncMetaFirestoreDoc | null = null;

  const emit = () => {
    onUpdate({ rows: latestRows, syncMeta: latestMeta });
  };

  const mergedPath = 'olt_billing_merged';
  const unsubRows = onSnapshot(
    query(collection(db, mergedPath), where('ownerUid', '==', ownerUid)),
    (snapshot) => {
      const list: OltBillingMergedFirestoreRow[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          customerId: String(d.customerId || docSnap.id),
          name: String(d.name || ''),
          phone: String(d.phone || ''),
          pppoeUser: String(d.pppoeUser || ''),
          oltIp: String(d.oltIp || '103.148.72.28'),
          ponPort: d.ponPort ? String(d.ponPort) : null,
          onuMac: d.onuMac ? String(d.onuMac) : null,
          oltStatus: String(d.oltStatus || 'UNKNOWN'),
          rxPowerDbm: typeof d.rxPowerDbm === 'number' ? d.rxPowerDbm : null,
          distanceMeters: typeof d.distanceMeters === 'number' ? d.distanceMeters : null,
          packageName: String(d.packageName || 'N/A'),
          dueAmount: typeof d.dueAmount === 'number' ? d.dueAmount : 0,
          billingStatus: String(d.billingStatus || 'UNKNOWN'),
          lastPaidAt: d.lastPaidAt ? String(d.lastPaidAt) : null,
          needsAttention: Boolean(d.needsAttention),
          syncedAt: typeof d.syncedAt === 'string' ? d.syncedAt : undefined,
          updatedAt: typeof d.syncedAt === 'string' ? d.syncedAt : new Date().toISOString(),
          ownerUid: String(d.ownerUid || ownerUid),
        };
      });
      list.sort((a, b) => {
        const attnDiff = Number(Boolean(b.needsAttention)) - Number(Boolean(a.needsAttention));
        if (attnDiff !== 0) return attnDiff;
        return Number(b.dueAmount || 0) - Number(a.dueAmount || 0);
      });
      latestRows = list;
      emit();
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, mergedPath);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped.message : String(error));
      }
    }
  );

  const metaId = sanitizeId(`latest_${ownerUid}`, 'meta');
  const metaPath = `olt_sync_meta/${metaId}`;
  const unsubMeta = onSnapshot(
    doc(db, 'olt_sync_meta', metaId),
    (docSnap) => {
      if (docSnap.exists()) {
        const d = docSnap.data();
        latestMeta = {
          totalRows: typeof d.totalRows === 'number' ? d.totalRows : 0,
          attentionCount: typeof d.attentionCount === 'number' ? d.attentionCount : 0,
          mode: typeof d.mode === 'string' ? d.mode : undefined,
          oltIp: typeof d.oltIp === 'string' ? d.oltIp : undefined,
          pollSource: typeof d.pollSource === 'string' ? d.pollSource : undefined,
          persistedAt: typeof d.persistedAt === 'string' ? d.persistedAt : undefined,
          ownerUid: String(d.ownerUid || ownerUid),
        };
      } else {
        latestMeta = null;
      }
      emit();
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, metaPath);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped.message : String(error));
      }
    }
  );

  return () => {
    unsubRows();
    unsubMeta();
  };
}

export function startAuthGuardedAutoSave(options: {
  apiBase?: string;
  apiKey?: string;
  intervalMs?: number;
  onRowsSaved?: (result: {
    savedCount: number;
    persistedAt: string;
    meta: OltBillingSyncMeta;
    rows: MergedOltBillingRowDto[];
  }) => void;
  onAuthRequired?: () => void;
  onError?: (message: string) => void;
}): () => void {
  const {
    apiBase,
    apiKey,
    intervalMs = 60_000,
    onRowsSaved,
    onAuthRequired,
    onError,
  } = options;

  let intervalId: ReturnType<typeof setInterval> | null = null;
  let isRunning = false;

  async function runOnce() {
    const user = auth.currentUser;
    if (!user || !user.emailVerified || isRunning) return;
    if (isFirestoreWritePaused()) {
      onError?.(
        'Firestore দৈনিক ফ্রি কোটা পূর্ণ থাকায় Auto-Save সাময়িকভাবে স্থগিত রয়েছে (লোকাল ক্যাশ চালু আছে)।'
      );
      return;
    }
    isRunning = true;
    try {
      const result = await fetchAndSaveMergedToFirestore({
        search: '',
        status: 'ALL',
        attentionOnly: false,
        apiBase,
        apiKey,
      });
      onRowsSaved?.(result);
    } catch (err) {
      tripQuotaCircuitBreaker(err);
      const msg = err instanceof Error ? err.message : 'Auth auto-save error';
      onError?.(msg);
    } finally {
      isRunning = false;
    }
  }

  const unsubscribeAuth = onAuthStateChanged(
    auth,
    (user) => {
      if (intervalId) {
        clearInterval(intervalId);
        intervalId = null;
      }

      if (!user) {
        onAuthRequired?.();
        return;
      }

      if (!user.emailVerified) {
        onError?.(
          'এই অ্যাকাউন্টের ইমেইল ভেরিফাইড নয় — Firestore-এ লিখতে ভেরিফাইড ইমেইল বা Google Sign-In ব্যবহার করুন।'
        );
        return;
      }

      void runOnce();
      intervalId = setInterval(() => {
        void runOnce();
      }, intervalMs);
    },
    (err) => {
      console.warn('Auth guarded auto-save skipped safely:', formatFirebaseAuthError(err));
      onAuthRequired?.();
    }
  );

  return () => {
    if (intervalId) clearInterval(intervalId);
    unsubscribeAuth();
  };
}

const WORKSPACE_CHUNK_SIZE = 80;
const WORKSPACE_CHUNK_MIN_INTERVAL_MS = 10 * 60 * 1000;
const lastSavedChunkDigests = new Map<string, string>();
let lastChunkBatchSavedAtMs = 0;

function sanitizeFirestoreValue(val: unknown, depth = 0): unknown {
  if (depth > 8) return null;
  if (val === null || val === undefined) return null;
  if (typeof val === 'string') return val;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'boolean') return val;
  if (Array.isArray(val)) {
    const out: unknown[] = [];
    for (const item of val) {
      if (item === undefined || typeof item === 'function' || typeof item === 'symbol') continue;
      out.push(sanitizeFirestoreValue(item, depth + 1));
    }
    return out;
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue;
      out[k] = sanitizeFirestoreValue(v, depth + 1);
    }
    return out;
  }
  return String(val);
}

function sanitizeChunkRecord(record: unknown): Record<string, unknown> | null {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return null;
  const cleaned = sanitizeFirestoreValue(record, 0);
  if (!cleaned || typeof cleaned !== 'object' || Array.isArray(cleaned)) return null;
  return cleaned as Record<string, unknown>;
}

export interface FirestoreRecoveryChunk {
  source: 'workspace_chunks' | 'synced_customers' | 'olt_billing_merged';
  chunkId: string;
  chunkType: 'onu' | 'customer' | 'mixed';
  chunkIndex: number;
  updatedAtMs: number;
  onus: Record<string, unknown>[];
  customers: Record<string, unknown>[];
}

export interface FirestoreChunkFetchResponse {
  authenticated: boolean;
  uid: string | null;
  chunks: FirestoreRecoveryChunk[];
  updatedAtMs: number;
  errors: string[];
}

export async function saveWorkspaceChunksClientToFirestore(params: {
  onus: OnuDevice[];
  customers: CustomerProfile[];
  updatedAtMs?: number;
  force?: boolean;
}): Promise<{ savedChunks: number; totalChunks: number; quotaPaused?: boolean }> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    return { savedChunks: 0, totalChunks: 0 };
  }
  if (isFirestoreWritePaused()) {
    return { savedChunks: 0, totalChunks: 0, quotaPaused: true };
  }
  await ensureFirestoreNetworkOnline();

  const nowMs =
    typeof params.updatedAtMs === 'number' && Number.isFinite(params.updatedAtMs)
      ? Math.max(0, Math.round(params.updatedAtMs))
      : Date.now();

  if (!params.force && Date.now() - lastChunkBatchSavedAtMs < WORKSPACE_CHUNK_MIN_INTERVAL_MS) {
    return { savedChunks: 0, totalChunks: 0 };
  }

  const uidPrefix = sanitizeId(user.uid, 'op').slice(0, 64);
  const desiredChunks: Array<{
    docId: string;
    chunkType: 'onu' | 'customer';
    chunkIndex: number;
    totalChunks: number;
    records: Record<string, unknown>[];
    digest: string;
  }> = [];

  const cleanOnus = (Array.isArray(params.onus) ? params.onus : [])
    .slice(0, 4000)
    .map((o) => sanitizeChunkRecord(o))
    .filter((o): o is Record<string, unknown> => Boolean(o));
  const cleanCustomers = (Array.isArray(params.customers) ? params.customers : [])
    .slice(0, 4000)
    .map((c) => sanitizeChunkRecord(c))
    .filter((c): c is Record<string, unknown> => Boolean(c));

  const onuTotal = cleanOnus.length > 0 ? Math.ceil(cleanOnus.length / WORKSPACE_CHUNK_SIZE) : 0;
  for (let i = 0; i < onuTotal; i++) {
    const records = cleanOnus.slice(i * WORKSPACE_CHUNK_SIZE, (i + 1) * WORKSPACE_CHUNK_SIZE);
    const docId = sanitizeId(`${uidPrefix}__onu__${i}`, 'chunk');
    desiredChunks.push({
      docId,
      chunkType: 'onu',
      chunkIndex: i,
      totalChunks: onuTotal,
      records,
      digest: fastStringDigest(`onu:${onuTotal}:${JSON.stringify(records)}`),
    });
  }

  const custTotal =
    cleanCustomers.length > 0 ? Math.ceil(cleanCustomers.length / WORKSPACE_CHUNK_SIZE) : 0;
  for (let i = 0; i < custTotal; i++) {
    const records = cleanCustomers.slice(
      i * WORKSPACE_CHUNK_SIZE,
      (i + 1) * WORKSPACE_CHUNK_SIZE
    );
    const docId = sanitizeId(`${uidPrefix}__customer__${i}`, 'chunk');
    desiredChunks.push({
      docId,
      chunkType: 'customer',
      chunkIndex: i,
      totalChunks: custTotal,
      records,
      digest: fastStringDigest(`customer:${custTotal}:${JSON.stringify(records)}`),
    });
  }

  const changedChunks = desiredChunks.filter(
    (c) => params.force || lastSavedChunkDigests.get(c.docId) !== c.digest
  );

  if (changedChunks.length === 0) {
    return { savedChunks: 0, totalChunks: desiredChunks.length };
  }

  const chunksPath = 'workspace_chunks';
  let savedChunks = 0;

  try {
    const existingSnap = await getDocs(
      query(collection(db, chunksPath), where('ownerUid', '==', user.uid))
    );
    const existingIds = new Set<string>();
    existingSnap.forEach((d) => existingIds.add(d.id));

    const desiredIds = new Set(desiredChunks.map((c) => c.docId));
    const staleIds = Array.from(existingIds).filter((id) => !desiredIds.has(id));

    for (let i = 0; i < changedChunks.length; i += 20) {
      const slice = changedChunks.slice(i, i + 20);
      const batch = writeBatch(db);
      for (const item of slice) {
        const ref = doc(db, chunksPath, item.docId);
        const payload = {
          ownerUid: user.uid,
          chunkType: item.chunkType,
          chunkIndex: item.chunkIndex,
          totalChunks: item.totalChunks,
          updatedAtMs: nowMs,
          records: item.records,
          updatedAt: serverTimestamp(),
        };
        if (existingIds.has(item.docId)) {
          batch.set(ref, payload, { merge: true });
        } else {
          batch.set(ref, { ...payload, createdAt: serverTimestamp() });
        }
        savedChunks += 1;
      }
      await batch.commit();
      for (const item of slice) {
        lastSavedChunkDigests.set(item.docId, item.digest);
      }
    }

    if (staleIds.length > 0) {
      for (let i = 0; i < staleIds.length; i += 40) {
        const batch = writeBatch(db);
        for (const staleId of staleIds.slice(i, i + 40)) {
          batch.delete(doc(db, chunksPath, staleId));
          lastSavedChunkDigests.delete(staleId);
        }
        await batch.commit();
      }
    }

    lastChunkBatchSavedAtMs = Date.now();
    return { savedChunks, totalChunks: desiredChunks.length };
  } catch (error) {
    if (tripQuotaCircuitBreaker(error)) {
      return { savedChunks, totalChunks: desiredChunks.length, quotaPaused: true };
    }
    handleFirestoreError(error, OperationType.WRITE, chunksPath);
  }
}

function parseDbmStringToNumber(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/dbm/gi, '').trim();
  if (!cleaned || cleaned.toLowerCase() === 'offline' || cleaned.toUpperCase() === 'N/A') {
    return null;
  }
  const parsed = Number.parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

function mapOltStatusToOnuStatus(rawStatus: unknown, rxPowerDbm: number | null): string {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (s.includes('dying') || s.includes('gasp')) return 'Dying Gasp';
  if (s.includes('los')) return 'LOS';
  if (s === 'online' || s === 'up' || s === 'working') return 'Online';
  if (s === 'offline' || s === 'down') return 'Offline';
  return rxPowerDbm !== null ? 'Online' : 'Offline';
}

function mapSyncedCustomerDocToChunkRecords(
  docId: string,
  d: Record<string, unknown>
): { onu?: Record<string, unknown>; customer: Record<string, unknown> } {
  const memberId = String(d.memberId || docId).trim() || docId;
  const macRaw = String(d.mac || '').trim();
  const hasRealMac = Boolean(macRaw) && macRaw.toUpperCase() !== 'N/A';
  const ponRaw = String(d.ponPort || '').trim();
  const hasRealPon = Boolean(ponRaw) && ponRaw.toUpperCase() !== 'N/A';
  const rxPowerDbm = parseDbmStringToNumber(d.rxPower);
  const txPowerDbm = parseDbmStringToNumber(d.txPower);
  const statusStr = mapOltStatusToOnuStatus(d.status, rxPowerDbm);
  const lengthMeter =
    typeof d.lengthMeter === 'number' && Number.isFinite(d.lengthMeter) ? d.lengthMeter : 0;
  const linkedOnuId =
    hasRealMac || hasRealPon
      ? `onu-fs-${sanitizeId(`${ponRaw || 'pon'}_${macRaw || memberId}`, 'onu')}`
      : undefined;

  const customer: Record<string, unknown> = {
    id: `cust-fs-${sanitizeId(memberId, 'cust')}`,
    customerCode: memberId,
    fullName: String(d.name || memberId).trim() || memberId,
    phone: String(d.mobile || '').trim(),
    address: String(d.address || 'Bhola Sadar').trim() || 'Bhola Sadar',
    areaZone: String(d.areaZone || 'Bhola Sadar').trim() || 'Bhola Sadar',
    packageName: String(d.packageName || 'Standard').trim() || 'Standard',
    monthlyFeeBdt:
      typeof d.monthlyFeeBdt === 'number' && Number.isFinite(d.monthlyFeeBdt)
        ? Math.max(0, d.monthlyFeeBdt)
        : 0,
    billingStatus:
      d.billStatus === 'Due' || d.billStatus === 'Suspended' ? d.billStatus : 'Active',
    connectionStatus: statusStr === 'Online' ? 'Online' : 'Offline',
    ...(hasRealMac ? { routerMac: macRaw.toUpperCase() } : {}),
    ...(hasRealPon ? { onuPortHint: ponRaw } : {}),
    ...(linkedOnuId ? { linkedOnuId } : {}),
    installationDate:
      typeof d.lastSynced === 'string' && d.lastSynced.length >= 10
        ? d.lastSynced.slice(0, 10)
        : new Date().toISOString().slice(0, 10),
  };

  if (!hasRealMac && !hasRealPon) {
    return { customer };
  }

  const onu: Record<string, unknown> = {
    id: linkedOnuId,
    ponPortId: hasRealPon ? ponRaw : 'PON1',
    name: String(d.name || memberId).trim() || memberId,
    mac: hasRealMac ? macRaw.toUpperCase() : '',
    sn: macRaw ? macRaw.replace(/[^a-zA-Z0-9]/g, '').slice(-8) : memberId,
    status: statusStr,
    active: statusStr === 'Online',
    hasAlarm: statusStr === 'LOS' || statusStr === 'Dying Gasp',
    rxPowerDbm,
    txPowerDbm,
    distanceKm: Number((Math.max(0, lengthMeter) / 1000).toFixed(3)),
    rxMbps:
      typeof d.downMbps === 'number' && Number.isFinite(d.downMbps) ? Math.max(0, d.downMbps) : 0,
    txMbps: typeof d.upMbps === 'number' && Number.isFinite(d.upMbps) ? Math.max(0, d.upMbps) : 0,
    offlineReason:
      typeof d.losReason === 'string' && d.losReason !== 'None' ? d.losReason : undefined,
    lastSeen:
      typeof d.lastSynced === 'string' && d.lastSynced ? d.lastSynced : new Date().toISOString(),
    location: String(d.areaZone || d.address || 'Unknown').trim() || 'Unknown',
  };

  return { onu, customer };
}

function mapOltBillingMergedDocToChunkRecords(
  docId: string,
  d: Record<string, unknown>
): { onu?: Record<string, unknown>; customer: Record<string, unknown> } {
  const customerCode =
    String(d.pppoeUser || d.customerId || docId).trim() || String(d.customerId || docId);
  const macRaw = String(d.onuMac || '').trim();
  const hasRealMac = Boolean(macRaw) && macRaw.toUpperCase() !== 'N/A';
  const ponRaw = String(d.ponPort || '').trim();
  const hasRealPon = Boolean(ponRaw) && ponRaw.toUpperCase() !== 'N/A';
  const rxPowerDbm =
    typeof d.rxPowerDbm === 'number' && Number.isFinite(d.rxPowerDbm) ? d.rxPowerDbm : null;
  const distMeters =
    typeof d.distanceMeters === 'number' && Number.isFinite(d.distanceMeters)
      ? Math.max(0, d.distanceMeters)
      : 0;
  const statusStr = mapOltStatusToOnuStatus(d.oltStatus, rxPowerDbm);
  const billingRaw = String(d.billingStatus || '').toLowerCase();
  const billingStatus = billingRaw.includes('suspend') || billingRaw.includes('block')
    ? 'Suspended'
    : billingRaw.includes('due') || (typeof d.dueAmount === 'number' && d.dueAmount > 0)
    ? 'Due'
    : 'Active';
  const linkedOnuId =
    hasRealMac || hasRealPon
      ? `onu-fs-${sanitizeId(`${ponRaw || 'pon'}_${macRaw || customerCode}`, 'onu')}`
      : undefined;

  const customer: Record<string, unknown> = {
    id: `cust-merged-${sanitizeId(String(d.customerId || customerCode), 'cust')}`,
    customerCode,
    fullName: String(d.name || customerCode).trim() || customerCode,
    phone: String(d.phone || '').trim(),
    address: 'Bhola Sadar',
    areaZone: 'Bhola Sadar',
    packageName: String(d.packageName || 'Standard').trim() || 'Standard',
    monthlyFeeBdt: 0,
    billingStatus,
    balanceBdt:
      typeof d.dueAmount === 'number' && Number.isFinite(d.dueAmount) ? -Math.abs(d.dueAmount) : 0,
    connectionStatus: statusStr === 'Online' ? 'Online' : 'Offline',
    ...(hasRealMac ? { routerMac: macRaw.toUpperCase() } : {}),
    ...(hasRealPon ? { onuPortHint: ponRaw } : {}),
    ...(typeof d.oltIp === 'string' && d.oltIp.trim() ? { oltNameHint: d.oltIp.trim() } : {}),
    ...(linkedOnuId ? { linkedOnuId } : {}),
    installationDate:
      typeof d.syncedAt === 'string' && d.syncedAt.length >= 10
        ? d.syncedAt.slice(0, 10)
        : new Date().toISOString().slice(0, 10),
  };

  if (!hasRealMac && !hasRealPon) {
    return { customer };
  }

  const onu: Record<string, unknown> = {
    id: linkedOnuId,
    ponPortId: hasRealPon ? ponRaw : 'PON1',
    name: String(d.name || customerCode).trim() || customerCode,
    mac: hasRealMac ? macRaw.toUpperCase() : '',
    sn: macRaw ? macRaw.replace(/[^a-zA-Z0-9]/g, '').slice(-8) : customerCode,
    status: statusStr,
    active: statusStr === 'Online',
    hasAlarm: statusStr === 'LOS' || statusStr === 'Dying Gasp',
    rxPowerDbm,
    distanceKm: Number((distMeters / 1000).toFixed(3)),
    ...(typeof d.oltIp === 'string' && d.oltIp.trim() ? { oltHost: d.oltIp.trim() } : {}),
    lastSeen: typeof d.syncedAt === 'string' && d.syncedAt ? d.syncedAt : new Date().toISOString(),
    location: 'Bhola Sadar',
  };

  return { onu, customer };
}

export async function fetchWorkspaceRecoveryChunksFromFirestore(): Promise<FirestoreChunkFetchResponse> {
  const authReadyFn = (auth as unknown as { authStateReady?: () => Promise<void> }).authStateReady;
  if (!auth.currentUser && typeof authReadyFn === 'function') {
    await Promise.race([
      authReadyFn.call(auth).catch(() => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, 900)),
    ]);
  }

  const user = auth.currentUser;
  if (!user) {
    return { authenticated: false, uid: null, chunks: [], updatedAtMs: 0, errors: [] };
  }
  await ensureFirestoreNetworkOnline();

  const chunks: FirestoreRecoveryChunk[] = [];
  const errors: string[] = [];
  let maxUpdatedAtMs = 0;

  const [wsChunksRes, syncedRes, mergedRes] = await Promise.allSettled([
    getDocs(query(collection(db, 'workspace_chunks'), where('ownerUid', '==', user.uid))),
    getDocs(query(collection(db, 'synced_customers'), where('ownerUid', '==', user.uid))),
    getDocs(query(collection(db, 'olt_billing_merged'), where('ownerUid', '==', user.uid))),
  ]);

  if (wsChunksRes.status === 'fulfilled') {
    const rawWsChunks: FirestoreRecoveryChunk[] = [];
    wsChunksRes.value.forEach((docSnap) => {
      const d = docSnap.data() as Record<string, unknown>;
      const chunkType = d.chunkType === 'onu' ? 'onu' : 'customer';
      const chunkIndex =
        typeof d.chunkIndex === 'number' && Number.isFinite(d.chunkIndex) ? d.chunkIndex : 0;
      const updatedAtMs =
        typeof d.updatedAtMs === 'number' && Number.isFinite(d.updatedAtMs) ? d.updatedAtMs : 0;
      if (updatedAtMs > maxUpdatedAtMs) maxUpdatedAtMs = updatedAtMs;
      const records = Array.isArray(d.records)
        ? d.records.filter(
            (r): r is Record<string, unknown> =>
              Boolean(r) && typeof r === 'object' && !Array.isArray(r)
          )
        : [];
      rawWsChunks.push({
        source: 'workspace_chunks',
        chunkId: docSnap.id,
        chunkType,
        chunkIndex,
        updatedAtMs,
        onus: chunkType === 'onu' ? records : [],
        customers: chunkType === 'customer' ? records : [],
      });
    });
    rawWsChunks.sort((a, b) => {
      if (a.chunkType !== b.chunkType) return a.chunkType.localeCompare(b.chunkType);
      return a.chunkIndex - b.chunkIndex;
    });
    chunks.push(...rawWsChunks);
  } else {
    try {
      handleFirestoreError(wsChunksRes.reason, OperationType.LIST, 'workspace_chunks');
    } catch (wrapped) {
      errors.push(wrapped instanceof Error ? wrapped.message : String(wsChunksRes.reason));
    }
  }

  if (syncedRes.status === 'fulfilled') {
    const onus: Record<string, unknown>[] = [];
    const customers: Record<string, unknown>[] = [];
    let syncedTsMs = 0;
    syncedRes.value.forEach((docSnap) => {
      const d = docSnap.data() as Record<string, unknown>;
      const mapped = mapSyncedCustomerDocToChunkRecords(docSnap.id, d);
      if (mapped.onu) onus.push(mapped.onu);
      customers.push(mapped.customer);
      if (typeof d.lastSynced === 'string') {
        const parsedMs = Date.parse(d.lastSynced);
        if (Number.isFinite(parsedMs) && parsedMs > syncedTsMs) syncedTsMs = parsedMs;
      }
    });
    if (syncedTsMs > maxUpdatedAtMs) maxUpdatedAtMs = syncedTsMs;
    if (onus.length > 0 || customers.length > 0) {
      chunks.push({
        source: 'synced_customers',
        chunkId: 'synced_customers_all',
        chunkType: 'mixed',
        chunkIndex: 0,
        updatedAtMs: syncedTsMs,
        onus,
        customers,
      });
    }
  } else {
    try {
      handleFirestoreError(syncedRes.reason, OperationType.LIST, 'synced_customers');
    } catch (wrapped) {
      errors.push(wrapped instanceof Error ? wrapped.message : String(syncedRes.reason));
    }
  }

  if (mergedRes.status === 'fulfilled') {
    const onus: Record<string, unknown>[] = [];
    const customers: Record<string, unknown>[] = [];
    let mergedTsMs = 0;
    mergedRes.value.forEach((docSnap) => {
      const d = docSnap.data() as Record<string, unknown>;
      const mapped = mapOltBillingMergedDocToChunkRecords(docSnap.id, d);
      if (mapped.onu) onus.push(mapped.onu);
      customers.push(mapped.customer);
      if (typeof d.syncedAt === 'string') {
        const parsedMs = Date.parse(d.syncedAt);
        if (Number.isFinite(parsedMs) && parsedMs > mergedTsMs) mergedTsMs = parsedMs;
      }
    });
    if (mergedTsMs > maxUpdatedAtMs) maxUpdatedAtMs = mergedTsMs;
    if (onus.length > 0 || customers.length > 0) {
      chunks.push({
        source: 'olt_billing_merged',
        chunkId: 'olt_billing_merged_all',
        chunkType: 'mixed',
        chunkIndex: 0,
        updatedAtMs: mergedTsMs,
        onus,
        customers,
      });
    }
  } else {
    try {
      handleFirestoreError(mergedRes.reason, OperationType.LIST, 'olt_billing_merged');
    } catch (wrapped) {
      errors.push(wrapped instanceof Error ? wrapped.message : String(mergedRes.reason));
    }
  }

  return {
    authenticated: true,
    uid: user.uid,
    chunks,
    updatedAtMs: maxUpdatedAtMs || Date.now(),
    errors,
  };
}

export async function saveWorkspaceSnapshotClientToFirestore(
  snapshot: Record<string, unknown>,
  options?: { force?: boolean; signal?: AbortSignal }
): Promise<{ saved: boolean; updatedAtMs: number; quotaPaused?: boolean }> {
  if (options?.signal?.aborted) {
    return { saved: false, updatedAtMs: 0 };
  }
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    return { saved: false, updatedAtMs: 0 };
  }
  if (isFirestoreWritePaused()) {
    return { saved: false, updatedAtMs: 0, quotaPaused: true };
  }
  await ensureFirestoreNetworkOnline();

  const nowMs =
    typeof snapshot.updatedAtMs === 'number' && Number.isFinite(snapshot.updatedAtMs)
      ? Math.max(0, Math.round(snapshot.updatedAtMs))
      : Date.now();
  const updatedAtIso =
    typeof snapshot.updatedAt === 'string' && snapshot.updatedAt.trim()
      ? clip(snapshot.updatedAt, 64)
      : new Date(nowMs).toISOString();

  const rawDatasetState = String(snapshot.datasetState || 'custom');
  const datasetState =
    rawDatasetState === 'demo' || rawDatasetState === 'cleared' ? rawDatasetState : 'custom';

  const rawOnus = Array.isArray(snapshot.onus) ? (snapshot.onus as OnuDevice[]) : [];
  const rawCustomers = Array.isArray(snapshot.customers)
    ? (snapshot.customers as CustomerProfile[])
    : [];

  let payloadJson = JSON.stringify(snapshot);
  let snapshotOverflowed = false;
  if (payloadJson.length > 880_000) {
    snapshotOverflowed = true;
    const compactPayload = {
      ...snapshot,
      snapshotOverflowed: true,
      onus: Array.isArray(snapshot.onus) ? snapshot.onus.slice(0, 450) : undefined,
      customers: Array.isArray(snapshot.customers) ? snapshot.customers.slice(0, 550) : undefined,
    };
    payloadJson = JSON.stringify(compactPayload);
    if (payloadJson.length > 940_000) {
      if (rawOnus.length > 0 || rawCustomers.length > 0) {
        const chunkRes = await saveWorkspaceChunksClientToFirestore({
          onus: rawOnus,
          customers: rawCustomers,
          updatedAtMs: nowMs,
          force: options?.force,
        });
        return {
          saved: chunkRes.savedChunks > 0,
          updatedAtMs: chunkRes.savedChunks > 0 ? nowMs : 0,
          quotaPaused: chunkRes.quotaPaused,
        };
      }
      return { saved: false, updatedAtMs: 0 };
    }
  }

  // Deduplicate & throttle automatic large snapshot writes to conserve daily Firestore write units
  const digest = fastStringDigest(payloadJson);
  if (!options?.force) {
    if (digest === lastSnapshotHash && Date.now() - lastSnapshotSavedAtMs < 30 * 60 * 1000) {
      return { saved: false, updatedAtMs: lastSnapshotSavedAtMs };
    }
    if (Date.now() - lastSnapshotSavedAtMs < SNAPSHOT_MIN_INTERVAL_MS) {
      return { saved: false, updatedAtMs: lastSnapshotSavedAtMs };
    }
  }

  const path = `workspace_snapshots/${user.uid}`;
  try {
    const ref = doc(db, 'workspace_snapshots', user.uid);
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await setDoc(
        ref,
        {
          datasetState,
          updatedAt: updatedAtIso,
          updatedAtMs: nowMs,
          payloadJson,
        },
        { merge: true }
      );
    } else {
      await setDoc(ref, {
        ownerUid: user.uid,
        datasetState,
        updatedAt: updatedAtIso,
        updatedAtMs: nowMs,
        payloadJson,
        createdAt: serverTimestamp(),
      });
    }
    lastSnapshotHash = digest;
    lastSnapshotSavedAtMs = Date.now();

    if ((snapshotOverflowed || options?.force) && (rawOnus.length > 0 || rawCustomers.length > 0)) {
      void saveWorkspaceChunksClientToFirestore({
        onus: rawOnus,
        customers: rawCustomers,
        updatedAtMs: nowMs,
        force: options?.force,
      }).catch(() => undefined);
    }

    return { saved: true, updatedAtMs: nowMs };
  } catch (error) {
    if (tripQuotaCircuitBreaker(error)) {
      return { saved: false, updatedAtMs: 0, quotaPaused: true };
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadWorkspaceSnapshotClientFromFirestore(options?: {
  preferServer?: boolean;
}): Promise<{
  snapshot: Record<string, unknown> | null;
  updatedAtMs: number;
  fromServer?: boolean;
}> {
  const user = auth.currentUser;
  if (!user) {
    return { snapshot: null, updatedAtMs: 0, fromServer: false };
  }
  const isOnline = await ensureFirestoreNetworkOnline();
  const preferServer = options?.preferServer !== false && isOnline;

  const path = `workspace_snapshots/${user.uid}`;
  try {
    const ref = doc(db, 'workspace_snapshots', user.uid);
    let snap;
    let fromServer = false;
    if (preferServer) {
      try {
        snap = await getDocFromServer(ref);
        fromServer = true;
      } catch {
        snap = await getDoc(ref);
      }
    } else {
      snap = await getDoc(ref);
    }
    if (!snap.exists()) {
      return { snapshot: null, updatedAtMs: 0, fromServer };
    }
    const raw = snap.data() as Record<string, unknown>;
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
    return { snapshot: merged, updatedAtMs: ms, fromServer };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveCompanyProfileToFirestore(
  settings: CompanyProfileSettings
): Promise<{ saved: boolean; quotaPaused?: boolean }> {
  const user = auth.currentUser;
  if (!user || isFirestoreWritePaused()) {
    return { saved: false, quotaPaused: isFirestoreWritePaused() };
  }
  await ensureFirestoreNetworkOnline();
  const path = `company_settings/${user.uid}`;
  try {
    const ref = doc(db, 'company_settings', user.uid);
    const existingSnap = await getDoc(ref);
    const payload = {
      companyName: String(settings.companyName || 'DIP BHOLA NETWORK').slice(0, 120),
      directorName: String(settings.directorName || 'Zahidul Islam').slice(0, 80),
      logoDataUrl: String(settings.logoDataUrl || '').slice(0, 180000),
      address: String(settings.address || '').slice(0, 200),
      mobile: String(settings.mobile || '').slice(0, 40),
      gmail: String(settings.gmail || '').slice(0, 120),
      updatedBy: String(settings.updatedBy || user.email || 'Admin').slice(0, 80),
      ownerUid: user.uid,
      updatedAt: serverTimestamp(),
    };
    if (existingSnap.exists()) {
      await setDoc(ref, payload, { merge: true });
    } else {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    }
    return { saved: true };
  } catch (error) {
    if (tripQuotaCircuitBreaker(error)) {
      return { saved: false, quotaPaused: true };
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadCompanyProfileFromFirestore(): Promise<CompanyProfileSettings | null> {
  const user = auth.currentUser;
  if (!user) return null;
  const isOnline = await ensureFirestoreNetworkOnline();
  const path = `company_settings/${user.uid}`;
  try {
    const ref = doc(db, 'company_settings', user.uid);
    let snap;
    if (isOnline) {
      try {
        snap = await getDocFromServer(ref);
      } catch {
        snap = await getDoc(ref);
      }
    } else {
      snap = await getDoc(ref);
    }
    if (!snap.exists()) return null;
    const d = snap.data() as Record<string, unknown>;
    return {
      companyName: String(d.companyName || 'DIP BHOLA NETWORK'),
      directorName: String(d.directorName || 'Zahidul Islam'),
      logoDataUrl: String(d.logoDataUrl || ''),
      address: String(d.address || ''),
      mobile: String(d.mobile || ''),
      gmail: String(d.gmail || ''),
      updatedAt: new Date().toISOString(),
      updatedBy: String(d.updatedBy || 'Admin'),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveTeamProfilesToFirestore(
  profiles: TeamMemberProfile[]
): Promise<{ saved: number; quotaPaused?: boolean }> {
  const user = auth.currentUser;
  if (!user || isFirestoreWritePaused()) {
    return { saved: 0, quotaPaused: isFirestoreWritePaused() };
  }
  await ensureFirestoreNetworkOnline();
  const colPath = 'team_profiles';
  let saved = 0;
  try {
    const existingSnap = await getDocs(
      query(collection(db, colPath), where('ownerUid', '==', user.uid))
    );
    const existingIds = new Set<string>();
    existingSnap.forEach((d) => existingIds.add(d.id));

    const batch = writeBatch(db);
    for (const p of profiles.slice(0, 40)) {
      const safeId = sanitizeId(`${user.uid}_${p.id}`, 'profile');
      const ref = doc(db, colPath, safeId);
      const isAdmin = p.role === 'admin';
      const payload = {
        profileId: p.id.slice(0, 128),
        fullName: p.fullName.slice(0, 80),
        username: p.username.slice(0, 64),
        role: p.role,
        designationBn: p.designationBn.slice(0, 80),
        phone: (p.phone || '').slice(0, 32),
        gmail: (p.gmail || '').slice(0, 120),
        areaZone: (p.areaZone || '').slice(0, 80),
        ...(typeof p.sharePercent === 'number' ? { sharePercent: p.sharePercent } : {}),
        avatarDataUrl: (p.avatarDataUrl || '').slice(0, 180000),
        active: Boolean(p.active),
        canViewFinancials: Boolean(p.canViewFinancials),
        canSearchDetails: Boolean(p.canSearchDetails),
        canEditPortals: isAdmin,
        allowedPortalsJson: JSON.stringify(p.allowedPortals).slice(0, 1000),
        ownerUid: user.uid,
        updatedAt: serverTimestamp(),
      };
      if (existingIds.has(safeId)) {
        batch.set(ref, payload, { merge: true });
      } else {
        batch.set(ref, { ...payload, createdAt: serverTimestamp() });
      }
      saved += 1;
    }
    await batch.commit();
    return { saved };
  } catch (error) {
    if (tripQuotaCircuitBreaker(error)) {
      return { saved, quotaPaused: true };
    }
    handleFirestoreError(error, OperationType.WRITE, colPath);
  }
}

export async function loadTeamProfilesFromFirestore(): Promise<TeamMemberProfile[]> {
  const user = auth.currentUser;
  if (!user) return [];
  const isOnline = await ensureFirestoreNetworkOnline();
  const colPath = 'team_profiles';
  try {
    const q = query(collection(db, colPath), where('ownerUid', '==', user.uid));
    let snap;
    if (isOnline) {
      try {
        snap = await getDocsFromServer(q);
      } catch {
        snap = await getDocs(q);
      }
    } else {
      snap = await getDocs(q);
    }
    const list: TeamMemberProfile[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data() as Record<string, unknown>;
      let parsedPortals: Partial<TeamMemberProfile['allowedPortals']> = {};
      if (typeof d.allowedPortalsJson === 'string' && d.allowedPortalsJson.trim()) {
        try {
          const parsed = JSON.parse(d.allowedPortalsJson) as unknown;
          if (parsed && typeof parsed === 'object') {
            parsedPortals = parsed as Partial<TeamMemberProfile['allowedPortals']>;
          }
        } catch {
          // ignore invalid JSON
        }
      }
      list.push(
        sanitizeTeamMemberProfile({
          id: typeof d.profileId === 'string' && d.profileId ? d.profileId : docSnap.id,
          fullName: typeof d.fullName === 'string' ? d.fullName : '',
          username: typeof d.username === 'string' ? d.username : '',
          role:
            d.role === 'admin' || d.role === 'share_partner' || d.role === 'staff'
              ? d.role
              : 'staff',
          designationBn: typeof d.designationBn === 'string' ? d.designationBn : undefined,
          phone: typeof d.phone === 'string' ? d.phone : '',
          gmail: typeof d.gmail === 'string' ? d.gmail : '',
          areaZone: typeof d.areaZone === 'string' ? d.areaZone : 'Bhola Sadar',
          sharePercent: typeof d.sharePercent === 'number' ? d.sharePercent : undefined,
          avatarDataUrl: typeof d.avatarDataUrl === 'string' ? d.avatarDataUrl : '',
          active: d.active !== false,
          canViewFinancials: Boolean(d.canViewFinancials),
          canSearchDetails: d.canSearchDetails !== false,
          allowedPortals: parsedPortals as TeamMemberProfile['allowedPortals'],
        })
      );
    });
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, colPath);
  }
}

export async function savePowerLossDailyReportToFirestore(
  entry: DailyPowerLossLogEntry
): Promise<{ saved: boolean; quotaPaused?: boolean }> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || isFirestoreWritePaused()) {
    return { saved: false, quotaPaused: isFirestoreWritePaused() };
  }
  await ensureFirestoreNetworkOnline();
  const safeDocId = sanitizeId(`${user.uid}_${entry.id}`, 'pl_daily');
  const path = `power_loss_daily_reports/${safeDocId}`;
  try {
    const ref = doc(db, 'power_loss_daily_reports', safeDocId);
    const existingSnap = await getDoc(ref);
    const payload = {
      reportId: clip(entry.id, 128, safeDocId),
      dateKey: clip(entry.dateKey, 10, '2026-01-01'),
      dateLabel: clip(entry.dateLabel, 24, '01/01/2026'),
      timeLabel: clip(entry.timeLabel, 24, '12:00:00 PM'),
      generatedAt: clip(entry.generatedAt, 64, new Date().toISOString()),
      trigger: entry.trigger,
      status: entry.status,
      groupUrl: clip(entry.groupUrl, 300, ''),
      thresholdDbm: Math.min(0, Math.max(-45, Number(entry.thresholdDbm) || -23)),
      totalFlagged: Math.max(0, Math.round(Number(entry.totalFlagged) || 0)),
      syncedCustomerCount: Math.max(0, Math.round(Number(entry.syncedCustomerCount) || 0)),
      criticalCount: Math.max(0, Math.round(Number(entry.criticalCount) || 0)),
      excessLossCount: Math.max(0, Math.round(Number(entry.excessLossCount) || 0)),
      losCount: Math.max(0, Math.round(Number(entry.losCount) || 0)),
      reportText: String(entry.reportText || '').slice(0, 60000),
      ownerUid: user.uid,
      updatedAt: serverTimestamp(),
    };
    if (existingSnap.exists()) {
      await setDoc(ref, payload, { merge: true });
    } else {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    }
    return { saved: true };
  } catch (error) {
    if (tripQuotaCircuitBreaker(error)) {
      return { saved: false, quotaPaused: true };
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
