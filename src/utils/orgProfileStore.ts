import type {
  CompanyProfileSettings,
  NavTab,
  PortalPermissionKey,
  TeamMemberProfile,
  TeamRoleType,
} from '../types/olt';

const COMPANY_SETTINGS_KEY = 'olt_company_profile_settings_v1';
const TEAM_PROFILES_KEY = 'olt_team_access_profiles_v1';
const ACTIVE_PROFILE_ID_KEY = 'olt_active_team_profile_id_v1';

export const DEFAULT_COMPANY_SETTINGS: CompanyProfileSettings = {
  companyName: 'DIP BHOLA NETWORK',
  directorName: 'Zahidul Islam',
  logoDataUrl: '',
  address: 'Sadar Road, Bhola-8300',
  mobile: '+880 1711-000000',
  gmail: 'bholanet.isp@gmail.com',
  updatedAt: new Date().toISOString(),
  updatedBy: 'Admin',
};

export const ALL_PORTALS_ENABLED: Record<PortalPermissionKey, boolean> = {
  billing: true,
  olt: true,
  fiberAuditor: true,
  complaints: true,
  sfp: true,
  otherPortals: true,
};

export const PORTAL_PERMISSION_META: ReadonlyArray<{
  key: PortalPermissionKey;
  labelEn: string;
  labelBn: string;
  descBn: string;
}> = [
  {
    key: 'billing',
    labelEn: 'Billing Portal',
    labelBn: 'Billing পোর্টাল',
    descBn: 'গ্রাহক বিলিং, বকেয়া, অনলাইন/অফলাইন স্ট্যাটাস ও সার্চ (Edit/Delete বন্ধ)',
  },
  {
    key: 'olt',
    labelEn: 'OLT Portal',
    labelBn: 'OLT পোর্টাল',
    descBn: 'ONU তালিকা, PON পোর্ট, MAC/SN ম্যাচিং ও লাইন ডায়াগনস্টিকস সার্চ',
  },
  {
    key: 'fiberAuditor',
    labelEn: 'Optical Fiber Auditor',
    labelBn: 'Optical Fiber Auditor',
    descBn: 'OTDR ফাইবার অডিট, লস (dB), দূরত্ব ও কোর তথ্য সার্চ',
  },
  {
    key: 'complaints',
    labelEn: 'Complaint System',
    labelBn: 'Complaint সিস্টেম',
    descBn: 'গ্রাহকের অভিযোগ, ফিল্ড ওয়ার্ক অর্ডার ও সমস্যা সমাধানের তথ্য দেখা',
  },
  {
    key: 'sfp',
    labelEn: 'SFP Telemetry Portal',
    labelBn: 'SFP Telemetry পোর্টাল',
    descBn: 'SFP Tx/Rx পাওয়ার, তাপমাত্রা ও ব্যান্ডউইথ ডিসপ্লে পর্যবেক্ষণ',
  },
  {
    key: 'otherPortals',
    labelEn: 'Other Portals & Reports',
    labelBn: 'অন্যান্য পোর্টাল ও রিপোর্ট',
    descBn: 'স্ট্যাটিস্টিক্স, টপোলজি ম্যাপ ও সহায়ক পোর্টাল ভিউ (Read-Only)',
  },
];

export const DEFAULT_TEAM_PROFILES: TeamMemberProfile[] = [
  {
    id: 'profile-admin-primary',
    fullName: 'Zahidul Islam',
    username: 'adminisp',
    role: 'admin',
    designationBn: 'পরিচালক / এডমিন',
    phone: '+880 1711-000000',
    gmail: 'bholanet.isp@gmail.com',
    areaZone: 'Bhola Sadar HQ',
    avatarDataUrl: '',
    bio: 'সিস্টেম পরিচালক ও পূর্ণ নিয়ন্ত্রণকারী অ্যাডমিন।',
    active: true,
    allowedPortals: { ...ALL_PORTALS_ENABLED },
    canViewFinancials: true,
    canSearchDetails: true,
    canEditPortals: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'profile-staff-default',
    fullName: 'Field Support Staff',
    username: 'staff01',
    role: 'staff',
    designationBn: 'স্টাফ / টেকনিশিয়ান',
    phone: '+880 1700-112233',
    gmail: 'staff.support@gmail.com',
    areaZone: 'Bhola Sadar Zone-A',
    avatarDataUrl: '',
    bio: 'স্টাফ প্রোফাইল: নির্ধারিত পোর্টাল সার্চ করে লাইনের সমস্যা খুঁজতে ও সমাধান করতে পারবেন, কিন্তু কোনো তথ্য Edit বা Delete করতে পারবেন না।',
    active: true,
    allowedPortals: {
      billing: true,
      olt: true,
      fiberAuditor: true,
      complaints: true,
      sfp: true,
      otherPortals: false,
    },
    canViewFinancials: false,
    canSearchDetails: true,
    canEditPortals: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'profile-partner-default',
    fullName: 'Share Partner',
    username: 'partner01',
    role: 'share_partner',
    designationBn: 'শেয়ার পার্টনার',
    phone: '+880 1800-445566',
    gmail: 'partner.bhola@gmail.com',
    areaZone: 'All Partner Zones',
    sharePercent: 25,
    avatarDataUrl: '',
    bio: 'শেয়ার পার্টনার প্রোফাইল: অনুমোদিত পোর্টাল ও কালেকশন/লাইন স্ট্যাটাস সার্চ করে দেখতে পারবেন, কিন্তু কোনো তথ্য Edit বা Delete করতে পারবেন না।',
    active: true,
    allowedPortals: {
      billing: true,
      olt: true,
      fiberAuditor: true,
      complaints: true,
      sfp: true,
      otherPortals: true,
    },
    canViewFinancials: true,
    canSearchDetails: true,
    canEditPortals: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

export function getRoleDefaultDesignationBn(role: TeamRoleType): string {
  if (role === 'admin') return 'পরিচালক / এডমিন';
  if (role === 'share_partner') return 'শেয়ার পার্টনার';
  return 'স্টাফ / টেকনিশিয়ান';
}

export function sanitizeTeamMemberProfile(raw: Partial<TeamMemberProfile>): TeamMemberProfile {
  const role: TeamRoleType =
    raw.role === 'admin' || raw.role === 'share_partner' || raw.role === 'staff'
      ? raw.role
      : 'staff';
  const nowIso = new Date().toISOString();
  const isAdmin = role === 'admin';
  const rawAllowed = (raw.allowedPortals || {}) as Partial<Record<PortalPermissionKey, boolean>>;
  return {
    id:
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim().slice(0, 128)
        : `profile-${role}-${Date.now().toString(36)}`,
    fullName:
      typeof raw.fullName === 'string' && raw.fullName.trim()
        ? raw.fullName.trim().slice(0, 80)
        : getRoleDefaultDesignationBn(role),
    username:
      typeof raw.username === 'string' && raw.username.trim()
        ? raw.username.trim().toLowerCase().slice(0, 64)
        : `${role}_${Date.now().toString(36)}`,
    role,
    designationBn:
      typeof raw.designationBn === 'string' && raw.designationBn.trim()
        ? raw.designationBn.trim().slice(0, 80)
        : getRoleDefaultDesignationBn(role),
    phone: typeof raw.phone === 'string' ? raw.phone.trim().slice(0, 32) : '',
    gmail: typeof raw.gmail === 'string' ? raw.gmail.trim().slice(0, 120) : '',
    areaZone:
      typeof raw.areaZone === 'string' && raw.areaZone.trim()
        ? raw.areaZone.trim().slice(0, 80)
        : 'Bhola Sadar',
    sharePercent:
      typeof raw.sharePercent === 'number' && Number.isFinite(raw.sharePercent)
        ? Math.max(0, Math.min(100, raw.sharePercent))
        : undefined,
    avatarDataUrl: typeof raw.avatarDataUrl === 'string' ? raw.avatarDataUrl.slice(0, 180000) : '',
    bio: typeof raw.bio === 'string' ? raw.bio.trim().slice(0, 300) : '',
    active: raw.active !== false,
    allowedPortals: isAdmin
      ? { ...ALL_PORTALS_ENABLED }
      : {
          billing: rawAllowed.billing !== false,
          olt: rawAllowed.olt !== false,
          fiberAuditor: rawAllowed.fiberAuditor !== false,
          complaints: rawAllowed.complaints !== false,
          sfp: rawAllowed.sfp !== false,
          otherPortals: Boolean(rawAllowed.otherPortals),
        },
    canViewFinancials: isAdmin ? true : Boolean(raw.canViewFinancials),
    canSearchDetails: isAdmin ? true : raw.canSearchDetails !== false,
    // Strictly enforced: Staff and Share Partner NEVER get edit/delete capability
    canEditPortals: isAdmin,
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : nowIso,
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : nowIso,
  };
}

export function loadCompanySettings(): CompanyProfileSettings {
  try {
    const raw = localStorage.getItem(COMPANY_SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CompanyProfileSettings>;
      if (parsed && typeof parsed === 'object') {
        return {
          companyName:
            typeof parsed.companyName === 'string' && parsed.companyName.trim()
              ? parsed.companyName.trim()
              : DEFAULT_COMPANY_SETTINGS.companyName,
          directorName:
            typeof parsed.directorName === 'string' && parsed.directorName.trim()
              ? parsed.directorName.trim()
              : DEFAULT_COMPANY_SETTINGS.directorName,
          logoDataUrl:
            typeof parsed.logoDataUrl === 'string' ? parsed.logoDataUrl.slice(0, 180000) : '',
          address:
            typeof parsed.address === 'string' && parsed.address.trim()
              ? parsed.address.trim()
              : DEFAULT_COMPANY_SETTINGS.address,
          mobile:
            typeof parsed.mobile === 'string' && parsed.mobile.trim()
              ? parsed.mobile.trim()
              : DEFAULT_COMPANY_SETTINGS.mobile,
          gmail:
            typeof parsed.gmail === 'string' && parsed.gmail.trim()
              ? parsed.gmail.trim()
              : DEFAULT_COMPANY_SETTINGS.gmail,
          updatedAt:
            typeof parsed.updatedAt === 'string' && parsed.updatedAt
              ? parsed.updatedAt
              : DEFAULT_COMPANY_SETTINGS.updatedAt,
          updatedBy:
            typeof parsed.updatedBy === 'string' && parsed.updatedBy
              ? parsed.updatedBy
              : 'Admin',
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_COMPANY_SETTINGS };
}

export function saveCompanySettings(settings: CompanyProfileSettings): void {
  try {
    localStorage.setItem(COMPANY_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

export function loadTeamProfiles(): TeamMemberProfile[] {
  try {
    const raw = localStorage.getItem(TEAM_PROFILES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed
          .filter((item): item is Partial<TeamMemberProfile> => Boolean(item && typeof item === 'object'))
          .map(sanitizeTeamMemberProfile);
      }
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_TEAM_PROFILES.map((p) => ({
    ...p,
    allowedPortals: { ...p.allowedPortals },
  }));
}

export function saveTeamProfiles(profiles: TeamMemberProfile[]): void {
  try {
    localStorage.setItem(TEAM_PROFILES_KEY, JSON.stringify(profiles));
  } catch {
    // ignore storage errors
  }
}

export function loadActiveProfileId(): string {
  try {
    return localStorage.getItem(ACTIVE_PROFILE_ID_KEY) || 'profile-admin-primary';
  } catch {
    return 'profile-admin-primary';
  }
}

export function saveActiveProfileId(profileId: string): void {
  try {
    localStorage.setItem(ACTIVE_PROFILE_ID_KEY, profileId);
  } catch {
    // ignore
  }
}

export function canProfileAccessPortal(
  profile: TeamMemberProfile | null | undefined,
  portal: PortalPermissionKey
): boolean {
  if (!profile) return true;
  if (profile.role === 'admin') return true;
  return Boolean(profile.allowedPortals?.[portal]);
}

export function mapNavTabToPortalPermission(tab: NavTab): PortalPermissionKey | null {
  switch (tab) {
    case 'customers':
      return 'billing';
    case 'overview':
    case 'onu':
    case 'bandwidth':
    case 'mac-matching':
    case 'deployment':
      return 'olt';
    case 'cable-auditor':
    case 'power-loss-portal':
      return 'fiberAuditor';
    case 'field-staff':
      return 'complaints';
    case 'sfp-telemetry':
      return 'sfp';
    case 'home-systems':
    case 'statistics':
    case 'configuration':
    case 'maintenance':
    case 'ai-intelligence':
      return 'otherPortals';
    case 'live-olt':
    case 'my-dashboard':
    default:
      return null;
  }
}

export function canProfileAccessTab(
  profile: TeamMemberProfile | null | undefined,
  tab: NavTab
): boolean {
  if (!profile || profile.role === 'admin') return true;
  // Configuration & Maintenance edit areas are admin-only unless explicitly allowed in otherPortals (and even then strictly read-only)
  if (tab === 'my-dashboard') return true;
  if (tab === 'power-loss-portal') {
    return Boolean(
      profile.allowedPortals?.olt ||
        profile.allowedPortals?.fiberAuditor ||
        profile.allowedPortals?.billing
    );
  }
  if (tab === 'live-olt') {
    return Object.values(profile.allowedPortals).some(Boolean);
  }
  const key = mapNavTabToPortalPermission(tab);
  if (!key) return true;
  return Boolean(profile.allowedPortals?.[key]);
}

/**
 * Resizes an uploaded logo or avatar image on an HTML canvas to a compact <= 192x192px Data URL
 * (~10-25 KB) so it persists smoothly in localStorage, Express JSON, and Firestore.
 */
export async function resizeProfileImageFile(file: File, maxSize = 192): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('অনুগ্রহ করে একটি সঠিক ইমেজ ফাইল (PNG, JPG, WebP) নির্বাচন করুন।');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('ছবিটি লোড করা যায়নি।'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, maxSize / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round((img.width || maxSize) * scale));
    const height = Math.max(1, Math.round((img.height || maxSize) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('ব্রাউজার ইমেজ ক্যানভাস সাপোর্ট করছে না।');
    }
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const webp = canvas.toDataURL('image/webp', 0.84);
    if (webp.startsWith('data:image/webp') && webp.length < 140_000) {
      return webp;
    }
    return canvas.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function fetchOrgStateFromServer(): Promise<{
  company?: CompanyProfileSettings;
  profiles?: TeamMemberProfile[];
} | null> {
  try {
    const resp = await fetch('/api/org/state', { cache: 'no-store' });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      ok?: boolean;
      company?: CompanyProfileSettings;
      profiles?: TeamMemberProfile[];
    };
    if (!data.ok) return null;
    return {
      company: data.company,
      profiles: Array.isArray(data.profiles)
        ? data.profiles.map(sanitizeTeamMemberProfile)
        : undefined,
    };
  } catch {
    return null;
  }
}

export async function saveOrgStateToServer(payload: {
  company?: CompanyProfileSettings;
  profiles?: TeamMemberProfile[];
  actorRole: TeamRoleType;
}): Promise<boolean> {
  try {
    const resp = await fetch('/api/org/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return resp.ok;
  } catch {
    return false;
  }
}
