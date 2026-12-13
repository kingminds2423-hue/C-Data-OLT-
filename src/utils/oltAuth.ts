import type {
  PersonalShiftNote,
  PersonalWorkTask,
  UserAccountProfile,
} from '../types/olt';

export interface StoredOltAuth {
  username: string;
  passwordHash: string;
  updatedAt: string;
}

const AUTH_STORAGE_KEY = 'olt_app_auth_record_v1';
const SESSION_UNLOCKED_KEY = 'olt_session_unlocked_v1';
const SESSION_USER_KEY = 'olt_session_user_v1';
const SESSION_ROLE_KEY = 'olt_session_role_v1';
const SESSION_STAFF_ID_KEY = 'olt_session_staff_id_v1';
const SESSION_STAFF_PHONE_KEY = 'olt_session_staff_phone_v1';
const SESSION_PROFILE_KEY = 'olt_session_profile_v1';
const REMEMBER_DEVICE_KEY = 'olt_remember_device_v1';
const PERSONAL_WORK_STORAGE_KEY = 'olt_personal_work_v1';

export type AppSessionRole = 'admin' | 'staff' | 'share_partner' | 'member';

export interface AppSessionState {
  unlocked: boolean;
  operatorName: string;
  role: AppSessionRole;
  activeProfileId?: string;
  staffId?: string;
  staffPhone?: string;
  userId?: string;
  fullName?: string;
  email?: string;
  accountRole?: string;
  areaZone?: string;
  bio?: string;
  avatarUrl?: string;
  createdAt?: string;
}

// Server-verified Bearer token kept strictly in JS memory (never written to localStorage/sessionStorage)
let inMemoryAuthToken: string | null = null;

export function getInMemoryAuthToken(): string | null {
  return inMemoryAuthToken;
}

export function setInMemoryAuthToken(token: string | null): void {
  inMemoryAuthToken = token && token.trim() ? token.trim() : null;
}

export function clearInMemoryAuthToken(): void {
  inMemoryAuthToken = null;
}

// Deterministic SHA-256 hex digest with pure-JS fallback when crypto.subtle is unavailable
export async function hashSecret(input: string): Promise<string> {
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    const encoded = new TextEncoder().encode(input);
    const buf = await window.crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `fb-${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0)
    .toString(16)
    .padStart(8, '0')}`;
}

export function getStoredOltAuth(): StoredOltAuth | null {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredOltAuth;
    if (parsed && typeof parsed.username === 'string' && typeof parsed.passwordHash === 'string') {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function isCustomOltPasswordSet(): boolean {
  return getStoredOltAuth() !== null;
}

export async function verifyOltAppCredentials(
  username: string,
  password: string
): Promise<{ valid: boolean; normalizedUser: string }> {
  const cleanUser = username.trim();
  const stored = getStoredOltAuth();

  if (stored) {
    const candidateHash = await hashSecret(`${stored.username.toLowerCase()}:${password}`);
    const valid =
      cleanUser.toLowerCase() === stored.username.toLowerCase() &&
      candidateHash === stored.passwordHash;
    return { valid, normalizedUser: stored.username };
  }

  const trimmedPass = password.trim();
  const defaultMatches =
    (cleanUser.toLowerCase() === 'admin' && (password === 'admin' || trimmedPass === 'admin')) ||
    (cleanUser.toLowerCase() === 'adminisp' && (password === 'admin' || trimmedPass === 'admin'));
  return { valid: defaultMatches, normalizedUser: cleanUser || 'admin' };
}

export async function setCustomOltCredentials(
  newUsername: string,
  newPassword: string
): Promise<StoredOltAuth> {
  const cleanUser = newUsername.trim() || 'adminisp';
  const passwordHash = await hashSecret(`${cleanUser.toLowerCase()}:${newPassword}`);
  const record: StoredOltAuth = {
    username: cleanUser,
    passwordHash,
    updatedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // ignore storage errors
  }
  return record;
}

export function clearCustomOltCredentials(): void {
  try {
    localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    // ignore
  }
}

function parseStoredProfile(raw: string | null): Partial<UserAccountProfile> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Partial<UserAccountProfile>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function normalizeSessionRole(rawRole: string | null | undefined): AppSessionRole {
  if (rawRole === 'staff') return 'staff';
  if (rawRole === 'share_partner') return 'share_partner';
  if (rawRole === 'member') return 'member';
  return 'admin';
}

export function getInitialSessionState(): AppSessionState {
  try {
    if (localStorage.getItem(REMEMBER_DEVICE_KEY) === 'true') {
      const rememberedUser =
        localStorage.getItem(SESSION_USER_KEY) || getStoredOltAuth()?.username || 'adminisp';
      const role = normalizeSessionRole(localStorage.getItem(SESSION_ROLE_KEY));
      const staffId = localStorage.getItem(SESSION_STAFF_ID_KEY) || undefined;
      const staffPhone = localStorage.getItem(SESSION_STAFF_PHONE_KEY) || undefined;
      const profile = parseStoredProfile(localStorage.getItem(SESSION_PROFILE_KEY));
      return {
        unlocked: true,
        operatorName: rememberedUser,
        role,
        activeProfileId: localStorage.getItem('olt_active_team_profile_id_v1') || undefined,
        staffId,
        staffPhone,
        userId: profile.id,
        fullName: profile.fullName,
        email: profile.email,
        accountRole: profile.role,
        areaZone: profile.areaZone,
        bio: profile.bio,
        avatarUrl: profile.avatarUrl,
        createdAt: profile.createdAt,
      };
    }
    if (sessionStorage.getItem(SESSION_UNLOCKED_KEY) === 'true') {
      const sessionUser =
        sessionStorage.getItem(SESSION_USER_KEY) || getStoredOltAuth()?.username || 'adminisp';
      const role = normalizeSessionRole(sessionStorage.getItem(SESSION_ROLE_KEY));
      const staffId = sessionStorage.getItem(SESSION_STAFF_ID_KEY) || undefined;
      const staffPhone = sessionStorage.getItem(SESSION_STAFF_PHONE_KEY) || undefined;
      const profile = parseStoredProfile(sessionStorage.getItem(SESSION_PROFILE_KEY));
      return {
        unlocked: true,
        operatorName: sessionUser,
        role,
        activeProfileId: localStorage.getItem('olt_active_team_profile_id_v1') || undefined,
        staffId,
        staffPhone,
        userId: profile.id,
        fullName: profile.fullName,
        email: profile.email,
        accountRole: profile.role,
        areaZone: profile.areaZone,
        bio: profile.bio,
        avatarUrl: profile.avatarUrl,
        createdAt: profile.createdAt,
      };
    }
  } catch {
    // ignore
  }
  return {
    unlocked: false,
    operatorName: getStoredOltAuth()?.username || 'adminisp',
    role: 'admin',
  };
}

export function markSessionUnlocked(
  operatorName: string,
  rememberDevice: boolean,
  options?: {
    role?: AppSessionRole;
    activeProfileId?: string;
    staffId?: string;
    staffPhone?: string;
    profile?: Partial<UserAccountProfile>;
  }
): void {
  const role: AppSessionRole = normalizeSessionRole(options?.role);
  const profileJson = options?.profile ? JSON.stringify(options.profile) : null;
  if (options?.activeProfileId) {
    try {
      localStorage.setItem('olt_active_team_profile_id_v1', options.activeProfileId);
    } catch {
      // ignore
    }
  }

  try {
    sessionStorage.setItem(SESSION_UNLOCKED_KEY, 'true');
    sessionStorage.setItem(SESSION_USER_KEY, operatorName);
    sessionStorage.setItem(SESSION_ROLE_KEY, role);
    if (options?.staffId) {
      sessionStorage.setItem(SESSION_STAFF_ID_KEY, options.staffId);
    } else {
      sessionStorage.removeItem(SESSION_STAFF_ID_KEY);
    }
    if (options?.staffPhone) {
      sessionStorage.setItem(SESSION_STAFF_PHONE_KEY, options.staffPhone);
    } else {
      sessionStorage.removeItem(SESSION_STAFF_PHONE_KEY);
    }
    if (profileJson) {
      sessionStorage.setItem(SESSION_PROFILE_KEY, profileJson);
    } else {
      sessionStorage.removeItem(SESSION_PROFILE_KEY);
    }

    if (rememberDevice) {
      localStorage.setItem(REMEMBER_DEVICE_KEY, 'true');
      localStorage.setItem(SESSION_USER_KEY, operatorName);
      localStorage.setItem(SESSION_ROLE_KEY, role);
      if (options?.staffId) {
        localStorage.setItem(SESSION_STAFF_ID_KEY, options.staffId);
      } else {
        localStorage.removeItem(SESSION_STAFF_ID_KEY);
      }
      if (options?.staffPhone) {
        localStorage.setItem(SESSION_STAFF_PHONE_KEY, options.staffPhone);
      } else {
        localStorage.removeItem(SESSION_STAFF_PHONE_KEY);
      }
      if (profileJson) {
        localStorage.setItem(SESSION_PROFILE_KEY, profileJson);
      } else {
        localStorage.removeItem(SESSION_PROFILE_KEY);
      }
    } else {
      localStorage.removeItem(REMEMBER_DEVICE_KEY);
      localStorage.removeItem(SESSION_USER_KEY);
      localStorage.removeItem(SESSION_ROLE_KEY);
      localStorage.removeItem(SESSION_STAFF_ID_KEY);
      localStorage.removeItem(SESSION_STAFF_PHONE_KEY);
      localStorage.removeItem(SESSION_PROFILE_KEY);
    }
  } catch {
    // ignore
  }
}

export function lockOltAppSession(): void {
  clearInMemoryAuthToken();
  try {
    sessionStorage.removeItem(SESSION_UNLOCKED_KEY);
    sessionStorage.removeItem(SESSION_USER_KEY);
    sessionStorage.removeItem(SESSION_ROLE_KEY);
    sessionStorage.removeItem(SESSION_STAFF_ID_KEY);
    sessionStorage.removeItem(SESSION_STAFF_PHONE_KEY);
    sessionStorage.removeItem(SESSION_PROFILE_KEY);
    localStorage.removeItem(REMEMBER_DEVICE_KEY);
    localStorage.removeItem(SESSION_USER_KEY);
    localStorage.removeItem(SESSION_ROLE_KEY);
    localStorage.removeItem(SESSION_STAFF_ID_KEY);
    localStorage.removeItem(SESSION_STAFF_PHONE_KEY);
    localStorage.removeItem(SESSION_PROFILE_KEY);
  } catch {
    // ignore
  }
}

export interface AuthApiResult {
  ok: boolean;
  user?: UserAccountProfile;
  error?: string;
}

export async function registerUserAccount(input: {
  fullName: string;
  username: string;
  email: string;
  phone: string;
  role: string;
  areaZone: string;
  password: string;
}): Promise<AuthApiResult> {
  try {
    const resp = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      user?: UserAccountProfile;
      token?: string;
      error?: string;
    };
    if (!resp.ok || !data.ok || !data.user) {
      return { ok: false, error: data.error || 'অ্যাকাউন্ট তৈরি করা যায়নি।' };
    }
    if (data.token) {
      setInMemoryAuthToken(data.token);
    }
    return { ok: true, user: data.user };
  } catch {
    return { ok: false, error: 'সার্ভারের সাথে সংযোগ করা যায়নি।' };
  }
}

export async function loginRegisteredUserAccount(
  username: string,
  password: string
): Promise<AuthApiResult> {
  try {
    const resp = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: username.trim(), password }),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      user?: UserAccountProfile;
      token?: string;
      error?: string;
    };
    if (!resp.ok || !data.ok || !data.user) {
      return { ok: false, error: data.error || 'Invalid username or password.' };
    }
    if (data.token) {
      setInMemoryAuthToken(data.token);
    }
    return { ok: true, user: data.user };
  } catch {
    return { ok: false, error: 'সার্ভারের সাথে সংযোগ করা যায়নি।' };
  }
}

export async function updateRegisteredUserProfile(patch: {
  fullName?: string;
  phone?: string;
  areaZone?: string;
  role?: string;
  bio?: string;
}): Promise<AuthApiResult> {
  const token = getInMemoryAuthToken();
  if (!token) {
    return { ok: false, error: 'Session token not active in memory.' };
  }
  try {
    const resp = await fetch('/api/auth/profile', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(patch),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      user?: UserAccountProfile;
      error?: string;
    };
    if (!resp.ok || !data.ok || !data.user) {
      return { ok: false, error: data.error || 'Failed to update profile.' };
    }
    return { ok: true, user: data.user };
  } catch {
    return { ok: false, error: 'Network error while updating profile.' };
  }
}

export async function resetRegisteredUserPassword(input: {
  identifier: string;
  verifyContact: string;
  newPassword: string;
}): Promise<{ ok: boolean; username?: string; error?: string }> {
  try {
    const resp = await fetch('/api/auth/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      username?: string;
      error?: string;
    };
    if (!resp.ok || !data.ok) {
      return { ok: false, error: data.error || 'পাসওয়ার্ড রিসেট করা যায়নি।' };
    }
    return { ok: true, username: data.username };
  } catch {
    return { ok: false, error: 'সার্ভারের সাথে সংযোগ করা যায়নি।' };
  }
}

export interface LocalPersonalWorkPayload {
  tasks: PersonalWorkTask[];
  notes: PersonalShiftNote[];
}

export function getPersonalWorkUserKey(session: AppSessionState): string {
  if (session.userId && session.userId.trim()) return session.userId.trim();
  if (session.staffId && session.staffId.trim()) return `staff:${session.staffId.trim()}`;
  return `op:${(session.operatorName || 'admin').trim().toLowerCase()}`;
}

export function loadLocalPersonalWork(userKey: string): LocalPersonalWorkPayload {
  try {
    const raw = localStorage.getItem(PERSONAL_WORK_STORAGE_KEY);
    if (!raw) return { tasks: [], notes: [] };
    const dict = JSON.parse(raw) as Record<string, LocalPersonalWorkPayload>;
    const entry = dict?.[userKey];
    if (!entry || typeof entry !== 'object') return { tasks: [], notes: [] };
    return {
      tasks: Array.isArray(entry.tasks) ? entry.tasks : [],
      notes: Array.isArray(entry.notes) ? entry.notes : [],
    };
  } catch {
    return { tasks: [], notes: [] };
  }
}

export function saveLocalPersonalWork(
  userKey: string,
  payload: LocalPersonalWorkPayload
): void {
  try {
    const raw = localStorage.getItem(PERSONAL_WORK_STORAGE_KEY);
    const dict: Record<string, LocalPersonalWorkPayload> = raw
      ? (JSON.parse(raw) as Record<string, LocalPersonalWorkPayload>)
      : {};
    dict[userKey] = {
      tasks: payload.tasks.slice(0, 300),
      notes: payload.notes.slice(0, 150),
    };
    localStorage.setItem(PERSONAL_WORK_STORAGE_KEY, JSON.stringify(dict));
  } catch {
    // ignore storage errors
  }
}
