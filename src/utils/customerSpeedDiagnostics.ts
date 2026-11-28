import { CustomerProfile, OnuDevice } from '../types/olt';
import { analyzeLineOpticalPath, LineOpticalAnalysis } from './opticalPath';

export const DEFAULT_NPERF_BD_URL = 'https://www.nperf.com/en/';

export interface CustomerSpeedLinkPref {
  speedTestUrl?: string;
  autoSpeedTestEnabled?: boolean;
  lastSpeedTestAt?: string;
  lastSpeedDownMbps?: number;
  lastSpeedUpMbps?: number;
  lastSpeedPingMs?: number;
}

const SPEED_LINK_STORAGE_KEY = 'olt_customer_speed_links_v1';

export function loadCustomerSpeedPrefs(): Record<string, CustomerSpeedLinkPref> {
  try {
    const raw = localStorage.getItem(SPEED_LINK_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, CustomerSpeedLinkPref>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveCustomerSpeedPref(
  customerCode: string,
  patch: CustomerSpeedLinkPref
): Record<string, CustomerSpeedLinkPref> {
  const key = customerCode.trim().toLowerCase();
  const current = loadCustomerSpeedPrefs();
  if (!key) return current;
  const next: Record<string, CustomerSpeedLinkPref> = {
    ...current,
    [key]: {
      ...current[key],
      ...patch,
    },
  };
  try {
    localStorage.setItem(SPEED_LINK_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export function applyLifetimeSpeedPrefs(customers: CustomerProfile[]): CustomerProfile[] {
  const prefs = loadCustomerSpeedPrefs();
  return customers.map((c) => {
    const pref = prefs[c.customerCode.trim().toLowerCase()];
    return {
      ...c,
      speedTestUrl: c.speedTestUrl || pref?.speedTestUrl || DEFAULT_NPERF_BD_URL,
      autoSpeedTestEnabled:
        c.autoSpeedTestEnabled ?? pref?.autoSpeedTestEnabled ?? true,
      lastSpeedTestAt: c.lastSpeedTestAt || pref?.lastSpeedTestAt,
      lastSpeedDownMbps: c.lastSpeedDownMbps ?? pref?.lastSpeedDownMbps,
      lastSpeedUpMbps: c.lastSpeedUpMbps ?? pref?.lastSpeedUpMbps,
      lastSpeedPingMs: c.lastSpeedPingMs ?? pref?.lastSpeedPingMs,
    };
  });
}

export function buildCustomerLifetimeSpeedTestLink(customer: CustomerProfile): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/?speedtest=${encodeURIComponent(customer.customerCode)}`;
  }
  return `/?speedtest=${encodeURIComponent(customer.customerCode)}`;
}

export function resolveCustomerExternalSpeedUrl(customer?: CustomerProfile | null): string {
  const raw = customer?.speedTestUrl?.trim();
  if (raw && /^https?:\/\//i.test(raw)) return raw;
  return DEFAULT_NPERF_BD_URL;
}

export interface CustomerSpeedDiagnostics {
  optical: LineOpticalAnalysis | null;
  // OLT-only separated metrics
  olt: {
    linked: boolean;
    statusLabel: string;
    health: 'Healthy' | 'Warning' | 'Critical' | 'Unlinked';
    totallySummary: string;
    liveDownMbps: number;
    liveUpMbps: number;
    maxDownMbps: number;
    maxUpMbps: number;
    pingMs: number | null;
    rxPowerDbm: number | null;
    txPowerDbm: number | null;
    oltRxPowerDbm: number | null;
    powerSummary: string;
    lengthMeters: number;
    crcErrors: number;
    packetLossPct: number;
    problems: string[];
  };
  // Billing-only separated metrics
  billing: {
    linked: boolean;
    portalStatusLabel: string;
    connectionLabel: string;
    health: 'Healthy' | 'Warning' | 'Critical' | 'Unlinked';
    totallySummary: string;
    downloadLimitMbps: number;
    uploadLimitMbps: number;
    pingMs: number | null;
    powerSummary: string;
    balanceBdt?: number;
    monthlyFeeBdt: number;
    expiryDate?: string;
    sessionIp?: string;
    nasServer?: string;
    problems: string[];
  };
  // Totally (Combined OLT + Billing) metrics
  totally: {
    overallHealth: 'Healthy' | 'Warning' | 'Critical';
    verdictLabel: string;
    effectiveDownMbps: number;
    effectiveUpMbps: number;
    effectivePingMs: number | null;
    powerSummary: string;
    combinedProblems: Array<{ source: 'OLT' | 'BILLING'; text: string }>;
    problemTextList: string[];
  };
}

export function extractPackageMbps(packageName?: string, fallbackOnu?: OnuDevice | null): number {
  if (packageName) {
    const match = packageName.match(/(\d+(?:\.\d+)?)\s*(?:mbps|m\b|mega)/i);
    if (match) {
      const val = Number(match[1]);
      if (Number.isFinite(val) && val > 0) return val;
    }
  }
  if (fallbackOnu && fallbackOnu.downLimitMbps > 0 && fallbackOnu.downLimitMbps <= 1000) {
    return fallbackOnu.downLimitMbps;
  }
  return 40;
}

export function computeCustomerSpeedDiagnostics(
  customer: CustomerProfile | null,
  onu: OnuDevice | null,
  tickSeed = 0
): CustomerSpeedDiagnostics {
  const optical = onu ? analyzeLineOpticalPath(onu) : null;

  // ============================
  // 1. OLT SIDE (Separated)
  // ============================
  const lengthMeters = onu ? Math.round(onu.distanceKm * 1000) : 0;
  const rxDbm = onu?.rxPowerDbm ?? null;
  const txDbm = onu?.txPowerDbm ?? null;
  const oltRxDbm = onu?.oltRxPowerDbm ?? null;
  const oltUp = Boolean(onu && onu.status === 'Online' && onu.active);

  const oltPowerFactor = !onu
    ? 0
    : !oltUp
    ? 0
    : rxDbm === null
    ? 0.82
    : rxDbm < -27
    ? 0.25
    : rxDbm < -25
    ? 0.62
    : rxDbm < -23
    ? 0.86
    : 0.97;

  const baseOltLimitDown =
    onu && onu.downLimitMbps > 0 && onu.downLimitMbps <= 1000
      ? onu.downLimitMbps
      : extractPackageMbps(customer?.packageName, onu);
  const jitterSeed = ((tickSeed * 17 + lengthMeters) % 9) - 4;

  const oltMaxDownMbps = !onu || !oltUp
    ? 0
    : Number(Math.max(onu.rxMbps || 1.2, baseOltLimitDown * oltPowerFactor + jitterSeed * 0.25).toFixed(1));
  const oltMaxUpMbps = !onu || !oltUp
    ? 0
    : Number(Math.max(onu.txMbps || 0.8, oltMaxDownMbps * 0.65 + jitterSeed * 0.15).toFixed(1));

  const oltPingMs: number | null = !onu || !oltUp
    ? null
    : Math.max(
        1,
        Math.round(
          2 +
            (lengthMeters / 1000) * 1.4 +
            (rxDbm !== null && rxDbm < -25 ? 12 : 0) +
            (onu.crcErrors || 0) * 0.3 +
            Math.abs(jitterSeed % 2)
        )
      );

  const oltProblems: string[] = [];
  if (!onu) {
    oltProblems.push('ONU Not Linked to OLT (গ্রাহকের সাথে ONU যুক্ত নেই)');
  } else {
    if (onu.status !== 'Online' || !onu.active) {
      oltProblems.push(
        `ONU ${onu.status}${onu.offlineReason ? ` (${onu.offlineReason})` : ' — অপটিক্যাল লিংক বিচ্ছিন্ন'}`
      );
    }
    if (optical && optical.overallHealth !== 'Optimal') {
      for (const f of optical.faultFindingsBn.slice(0, 2)) oltProblems.push(f);
      for (const h of optical.highPowerAlertsBn.slice(0, 1)) oltProblems.push(h);
      for (const sp of optical.splitterFaultsBn.slice(0, 1)) oltProblems.push(sp);
    }
    if (onu.crcErrors > 5 || onu.packetLossPct > 0.5) {
      oltProblems.push(`High CRC (${onu.crcErrors}) / Loss ${onu.packetLossPct}%`);
    }
  }

  const oltHealth: CustomerSpeedDiagnostics['olt']['health'] = !onu
    ? 'Unlinked'
    : onu.status !== 'Online' || !onu.active || optical?.overallHealth === 'Critical'
    ? 'Critical'
    : optical?.overallHealth === 'Warning' || onu.crcErrors > 5
    ? 'Warning'
    : 'Healthy';

  const oltPowerSummary = !onu
    ? 'No ONU Linked'
    : rxDbm !== null
    ? `Rx ${rxDbm.toFixed(2)} dBm / Tx ${txDbm !== null ? `${txDbm.toFixed(1)}` : '--'} dBm`
    : 'LOS (No Signal)';

  const oltTotallySummary = !onu
    ? 'Unlinked · OLT ডেটা নেই'
    : `${onu.ponPortId}/#${onu.onuIndex} · ${onu.status} · ${lengthMeters}m · ${optical?.overallHealth || 'Normal'}`;

  // ============================
  // 2. BILLING SIDE (Separated)
  // ============================
  const pkgTargetDown = customer ? extractPackageMbps(customer.packageName, onu) : 0;
  const pkgTargetUp = customer ? Math.max(5, Math.round(pkgTargetDown * 0.65)) : 0;
  const isSuspended = customer?.billingStatus === 'Suspended';
  const isDue = customer?.billingStatus === 'Due';
  const billingPortalLabel = customer?.portalStatusLabel || customer?.billingStatus || 'Unlinked';
  const billingSessionUp = customer
    ? customer.connectionStatus === 'Online' ||
      (customer.connectionStatus !== 'Offline' && !isSuspended)
    : false;

  const billingDownMbps = !customer || isSuspended || !billingSessionUp ? 0 : pkgTargetDown;
  const billingUpMbps = !customer || isSuspended || !billingSessionUp ? 0 : pkgTargetUp;

  const billingPingMs: number | null =
    !customer || isSuspended || !billingSessionUp
      ? null
      : Math.max(2, Math.round(4 + (customer.nasServer ? 2 : 3) + Math.abs((tickSeed + 2) % 3)));

  const billingProblems: string[] = [];
  if (!customer) {
    billingProblems.push('Billing Profile Not Linked (বিলিং প্রোফাইল যুক্ত নেই)');
  } else {
    if (isSuspended) {
      billingProblems.push(
        `Billing ${billingPortalLabel} (অ্যাকাউন্ট বন্ধ / সংযোগ স্থগিত)`
      );
    } else if (isDue) {
      billingProblems.push(
        `Billing ${billingPortalLabel}${customer.expiryDate ? ` (মেয়াদ শেষ: ${customer.expiryDate})` : ' (বিল বকেয়া রয়েছে)'}`
      );
    }
    if (customer.connectionStatus === 'Offline') {
      billingProblems.push('PPPoE Session Offline (রাউটার / ডায়াল-আপ বিচ্ছিন্ন)');
    }
    if (customer.balanceBdt !== undefined && customer.balanceBdt < 0) {
      billingProblems.push(`Negative Balance (বকেয়া: ৳${Math.abs(customer.balanceBdt)})`);
    }
  }

  const billingHealth: CustomerSpeedDiagnostics['billing']['health'] = !customer
    ? 'Unlinked'
    : isSuspended
    ? 'Critical'
    : isDue || customer.connectionStatus === 'Offline'
    ? 'Warning'
    : 'Healthy';

  const billingPowerSummary = !customer
    ? 'No Billing Profile'
    : `${billingPortalLabel} · ৳${customer.monthlyFeeBdt}${
        customer.balanceBdt !== undefined ? ` (Bal ৳${customer.balanceBdt})` : ''
      }`;

  const billingTotallySummary = !customer
    ? 'Unlinked · বিলিং ডেটা নেই'
    : `${billingPortalLabel} · PPPoE ${billingSessionUp ? 'Online' : 'Offline'}${
        customer.sessionIp ? ` · ${customer.sessionIp}` : ''
      }`;

  // ============================
  // 3. TOTALLY (Combined OLT + Billing)
  // ============================
  const pathUp =
    (onu ? oltUp : true) &&
    (customer ? !isSuspended && billingSessionUp : true) &&
    (Boolean(onu) || Boolean(customer));

  const effectiveDownMbps = !pathUp
    ? 0
    : Number(
        Math.min(
          onu ? oltMaxDownMbps : pkgTargetDown,
          customer ? billingDownMbps : oltMaxDownMbps
        ).toFixed(1)
      );

  const effectiveUpMbps = !pathUp
    ? 0
    : Number(
        Math.min(
          onu ? oltMaxUpMbps : pkgTargetUp,
          customer ? billingUpMbps : oltMaxUpMbps
        ).toFixed(1)
      );

  const effectivePingMs: number | null = !pathUp
    ? null
    : Math.max(
        oltPingMs ?? 0,
        billingPingMs ?? 0,
        (oltPingMs ?? 3) + (billingPingMs ? Math.round(billingPingMs * 0.4) : 1)
      );

  const combinedProblems: Array<{ source: 'OLT' | 'BILLING'; text: string }> = [
    ...oltProblems.map((text) => ({ source: 'OLT' as const, text })),
    ...billingProblems.map((text) => ({ source: 'BILLING' as const, text })),
  ];

  const overallHealth: 'Healthy' | 'Warning' | 'Critical' =
    oltHealth === 'Critical' || billingHealth === 'Critical'
      ? 'Critical'
      : oltHealth === 'Warning' ||
        billingHealth === 'Warning' ||
        oltHealth === 'Unlinked' ||
        billingHealth === 'Unlinked'
      ? 'Warning'
      : 'Healthy';

  const verdictLabel =
    overallHealth === 'Healthy'
      ? 'All Clear · OLT ও Billing সম্পূর্ণ স্বাভাবিক'
      : overallHealth === 'Warning'
      ? 'Warning · আংশিক সমস্যা সনাক্ত হয়েছে'
      : 'Critical · সংযোগ বিচ্ছিন্ন / জরুরি সমস্যা';

  const combinedPowerSummary = `${onu ? (rxDbm !== null ? `${rxDbm.toFixed(2)} dBm` : 'LOS') : 'No ONU'} | ${
    customer ? billingPortalLabel : 'No Billing'
  }`;

  return {
    optical,
    olt: {
      linked: Boolean(onu),
      statusLabel: onu ? `${onu.ponPortId}/#${onu.onuIndex} · ${onu.status}` : 'No ONU',
      health: oltHealth,
      totallySummary: oltTotallySummary,
      liveDownMbps: onu ? Number(onu.rxMbps.toFixed(1)) : 0,
      liveUpMbps: onu ? Number(onu.txMbps.toFixed(1)) : 0,
      maxDownMbps: oltMaxDownMbps,
      maxUpMbps: oltMaxUpMbps,
      pingMs: oltPingMs,
      rxPowerDbm: rxDbm,
      txPowerDbm: txDbm,
      oltRxPowerDbm: oltRxDbm,
      powerSummary: oltPowerSummary,
      lengthMeters,
      crcErrors: onu?.crcErrors ?? 0,
      packetLossPct: onu?.packetLossPct ?? 0,
      problems: oltProblems,
    },
    billing: {
      linked: Boolean(customer),
      portalStatusLabel: billingPortalLabel,
      connectionLabel: customer ? (billingSessionUp ? 'Online' : 'Offline') : 'Unlinked',
      health: billingHealth,
      totallySummary: billingTotallySummary,
      downloadLimitMbps: billingDownMbps,
      uploadLimitMbps: billingUpMbps,
      pingMs: billingPingMs,
      powerSummary: billingPowerSummary,
      balanceBdt: customer?.balanceBdt,
      monthlyFeeBdt: customer?.monthlyFeeBdt ?? 0,
      expiryDate: customer?.expiryDate,
      sessionIp: customer?.sessionIp,
      nasServer: customer?.nasServer,
      problems: billingProblems,
    },
    totally: {
      overallHealth,
      verdictLabel,
      effectiveDownMbps,
      effectiveUpMbps,
      effectivePingMs,
      powerSummary: combinedPowerSummary,
      combinedProblems,
      problemTextList: combinedProblems.map((p) => `[${p.source}] ${p.text}`),
    },
  };
}
