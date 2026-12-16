import {
  CustomerProfile,
  FiberHealthAlert,
  FieldWorkOrder,
  OltPort,
  OltSystemInfo,
  OnuDevice,
} from '../types/olt';
import { buildCustomerOpticalCableTrace, CustomerOpticalCableTrace } from './fiberCoreMap';
import { analyzeLineOpticalPath, LineOpticalAnalysis } from './opticalPath';
import {
  buildWhatsAppDirectTextUrl,
  DEFAULT_WHATSAPP_GROUP_URL,
  getWhatsAppGroupUrl,
} from './whatsappReport';

export type PowerLossSeverity = 'los' | 'critical' | 'excess-loss';
export type PowerLossRemediationState = 'pending' | 'in-field' | 'resolved';
export type SyncMatchType = 'linked-id' | 'mac-match' | 'hint-match' | 'unlinked-olt';

export interface HighLossSyncedRecord {
  id: string;
  onu: OnuDevice;
  customer: CustomerProfile | null;
  ponPort: OltPort | null;
  syncMatchType: SyncMatchType;
  severity: PowerLossSeverity;
  rxPowerDbm: number | null;
  txPowerDbm: number | null;
  oltRxPowerDbm: number | null;
  thresholdDbm: number;
  lossOverThresholdDb: number;
  distanceMeters: number;
  opticalAnalysis: LineOpticalAnalysis;
  cableTrace: CustomerOpticalCableTrace;
  excessLossDb: number;
  expectedRxDbm: number;
  likelyCauseBn: string;
  recommendedFixBn: string;
  activeWorkOrder: FieldWorkOrder | null;
  activeFiberAlert: FiberHealthAlert | null;
  remediationState: PowerLossRemediationState;
  lastSyncedLabel: string;
}

export interface HighLossDailyCustomerSnapshot {
  customerCode: string;
  customerName: string;
  phone: string;
  areaZone: string;
  address: string;
  billingStatus: string;
  packageName: string;
  dueAmountBdt: number;
  ponPortId: string;
  onuIndex: number;
  onuMac: string;
  onuStatus: string;
  rxPowerDbm: number | null;
  txPowerDbm: number | null;
  excessLossDb: number;
  distanceMeters: number;
  splitterRatio: string;
  feederTjName: string;
  coreRouteSummary: string;
  severity: PowerLossSeverity;
  recommendedFixBn: string;
}

export type DailyPowerLossDispatchStatus =
  | 'sent'
  | 'prepared-auto'
  | 'webhook-unconfigured'
  | 'failed';

export interface DailyPowerLossLogEntry {
  id: string;
  dateKey: string; // YYYY-MM-DD
  dateLabel: string; // DD/MM/YYYY
  timeLabel: string; // hh:mm:ss A
  generatedAt: string; // ISO
  trigger: 'scheduled' | 'auto-sync' | 'manual';
  status: DailyPowerLossDispatchStatus;
  groupUrl: string;
  thresholdDbm: number;
  totalFlagged: number;
  syncedCustomerCount: number;
  criticalCount: number;
  excessLossCount: number;
  losCount: number;
  reportText: string;
  waDirectUrl: string;
  customersSummary: HighLossDailyCustomerSnapshot[];
  error?: string;
}

export interface PowerLossDailyConfig {
  enabled: boolean;
  autoUpdateOnSync: boolean;
  scheduleTime: string; // HH:MM
  timezoneOffsetMinutes: number;
  thresholdDbm: number;
  includeLos: boolean;
  groupUrl: string;
  lastSentDateKey: string | null;
  lastSentAt: string | null;
  lastAutoSyncDateKey: string | null;
  lastAutoSyncAt: string | null;
  lastStatus: DailyPowerLossDispatchStatus | null;
  dailyLogs: DailyPowerLossLogEntry[];
}

export const DEFAULT_POWER_LOSS_CONFIG: PowerLossDailyConfig = {
  enabled: true,
  autoUpdateOnSync: true,
  scheduleTime: '09:00',
  timezoneOffsetMinutes:
    typeof window !== 'undefined' ? -new Date().getTimezoneOffset() : 360,
  thresholdDbm: -23,
  includeLos: true,
  groupUrl: DEFAULT_WHATSAPP_GROUP_URL,
  lastSentDateKey: null,
  lastSentAt: null,
  lastAutoSyncDateKey: null,
  lastAutoSyncAt: null,
  lastStatus: null,
  dailyLogs: [],
};

const REMEDIATION_STORAGE_KEY = 'olt_power_loss_remediation_v1';

export interface StoredRemediationNote {
  state: PowerLossRemediationState;
  note?: string;
  updatedAt: string;
}

export function loadRemediationMap(): Record<string, StoredRemediationNote> {
  try {
    const raw = localStorage.getItem(REMEDIATION_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object') {
      return parsed as Record<string, StoredRemediationNote>;
    }
  } catch {
    // ignore storage errors
  }
  return {};
}

export function saveRemediationMap(map: Record<string, StoredRemediationNote>): void {
  try {
    localStorage.setItem(REMEDIATION_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

function normalizeMacHex(raw?: string | null): string {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-F0-9]/g, '');
}

export function formatExactDateAndTime(dateInput: Date | string | number = new Date()): {
  dateKey: string;
  dateLabel: string;
  weekdayLabel: string;
  timeLabel: string;
  fullDateTimeLabel: string;
} {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const valid = Number.isFinite(d.getTime()) ? d : new Date();
  const y = valid.getFullYear();
  const m = String(valid.getMonth() + 1).padStart(2, '0');
  const day = String(valid.getDate()).padStart(2, '0');
  const dateKey = `${y}-${m}-${day}`;
  const dateLabel = `${day}/${m}/${y}`;
  const weekdayLabel = valid.toLocaleDateString('en-US', { weekday: 'short' });
  const timeLabel = valid.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
  return {
    dateKey,
    dateLabel,
    weekdayLabel,
    timeLabel,
    fullDateTimeLabel: `${dateLabel} (${weekdayLabel}) · ${timeLabel}`,
  };
}

export function buildHighLossSyncedRecords(params: {
  onus: OnuDevice[];
  customers: CustomerProfile[];
  ports: OltPort[];
  fiberHealthAlerts?: FiberHealthAlert[];
  fieldTasks?: FieldWorkOrder[];
  remediationMap?: Record<string, StoredRemediationNote>;
  thresholdDbm?: number;
  includeLos?: boolean;
  lastSyncedAt?: string;
}): HighLossSyncedRecord[] {
  const {
    onus,
    customers,
    ports,
    fiberHealthAlerts = [],
    fieldTasks = [],
    remediationMap = {},
    thresholdDbm = -23,
    includeLos = true,
    lastSyncedAt,
  } = params;

  const portById = new Map<string, OltPort>();
  for (const p of ports) {
    portById.set(p.id, p);
  }

  // Index customers for deterministic OLT <-> Billing synchronization
  const custByOnuId = new Map<string, CustomerProfile>();
  const custByMac = new Map<string, CustomerProfile>();
  const custByCodeOrName = new Map<string, CustomerProfile>();

  for (const c of customers) {
    if (c.linkedOnuId && !custByOnuId.has(c.linkedOnuId)) {
      custByOnuId.set(c.linkedOnuId, c);
    }
    const rMac = normalizeMacHex(c.routerMac);
    if (rMac.length >= 12 && !custByMac.has(rMac)) {
      custByMac.set(rMac, c);
    }
    const codeKey = String(c.customerCode || '').trim().toLowerCase();
    if (codeKey && !custByCodeOrName.has(codeKey)) {
      custByCodeOrName.set(codeKey, c);
    }
    const nameKey = String(c.fullName || '').trim().toLowerCase();
    if (nameKey && !custByCodeOrName.has(nameKey)) {
      custByCodeOrName.set(nameKey, c);
    }
  }

  const results: HighLossSyncedRecord[] = [];
  const lastSyncedLabel = lastSyncedAt
    ? formatExactDateAndTime(lastSyncedAt).fullDateTimeLabel
    : formatExactDateAndTime().fullDateTimeLabel;

  for (const onu of onus) {
    const rx =
      onu.rxPowerDbm !== null && Number.isFinite(onu.rxPowerDbm) ? onu.rxPowerDbm : null;
    const isLosLike = onu.status === 'LOS' || (rx === null && onu.status !== 'Online');
    const isHighNumericLoss = rx !== null && rx <= thresholdDbm;

    if (!isHighNumericLoss && !(includeLos && isLosLike)) {
      continue;
    }

    // Match customer from Billing Portal
    let customer: CustomerProfile | null = null;
    let syncMatchType: SyncMatchType = 'unlinked-olt';

    if (custByOnuId.has(onu.id)) {
      customer = custByOnuId.get(onu.id)!;
      syncMatchType = 'linked-id';
    } else {
      const onuMacHex = normalizeMacHex(onu.mac);
      if (onuMacHex.length >= 12 && custByMac.has(onuMacHex)) {
        customer = custByMac.get(onuMacHex)!;
        syncMatchType = 'mac-match';
      } else if (onu.clientMacs && onu.clientMacs.length > 0) {
        for (const cm of onu.clientMacs) {
          const cmHex = normalizeMacHex(cm);
          if (cmHex.length >= 12 && custByMac.has(cmHex)) {
            customer = custByMac.get(cmHex)!;
            syncMatchType = 'mac-match';
            break;
          }
        }
      }
    }

    if (!customer) {
      const onuNameLower = String(onu.name || '').trim().toLowerCase();
      const matchedHint = customers.find((c) => {
        const portHint = String(c.onuPortHint || '').trim().toLowerCase();
        const code = String(c.customerCode || '').trim().toLowerCase();
        const name = String(c.fullName || '').trim().toLowerCase();
        if (code && onuNameLower.includes(code)) return true;
        if (name.length > 3 && onuNameLower.includes(name)) return true;
        if (
          portHint &&
          portHint.includes(onu.ponPortId.toLowerCase()) &&
          (portHint.includes(`#${onu.onuIndex}`) || portHint.endsWith(`/${onu.onuIndex}`))
        ) {
          return true;
        }
        return false;
      });
      if (matchedHint) {
        customer = matchedHint;
        syncMatchType = 'hint-match';
      }
    }

    const ponPort = portById.get(onu.ponPortId) || null;
    const opticalAnalysis = analyzeLineOpticalPath(onu, ponPort);
    const cableTrace = buildCustomerOpticalCableTrace(onu, ponPort, customer);

    const firstGraphPoint = opticalAnalysis.opticalGraphPoints[opticalAnalysis.opticalGraphPoints.length - 1];
    const expectedRxDbm = firstGraphPoint ? firstGraphPoint.expectedDbm : -19.5;
    const excessLossDb =
      rx !== null ? Math.max(0, Number((expectedRxDbm - rx).toFixed(2))) : 18.0;

    const severity: PowerLossSeverity = isLosLike
      ? 'los'
      : rx !== null && rx <= -27
      ? 'critical'
      : 'excess-loss';

    const lossOverThresholdDb =
      rx !== null ? Math.max(0, Number((thresholdDbm - rx).toFixed(2))) : 20;

    const distanceMeters = Math.max(0, Math.round(onu.distanceKm * 1000));

    let likelyCauseBn = '';
    let recommendedFixBn = '';
    if (isLosLike) {
      likelyCauseBn = `ফাইবার সংযোগ বিচ্ছিন্ন (${onu.status}) · ${cableTrace.feederTjName} বা ড্রপ অংশে লাইন কাটা/প্যাচ লুজ`;
      recommendedFixBn = `${distanceMeters}m রেঞ্জে ড্রপ কেবল, রোজেট ও ${cableTrace.feederTjName} (Core #${cableTrace.dropCoreNumber}) চেক ও রিস্প্লাইস করুন`;
    } else if (rx !== null && rx <= -27) {
      likelyCauseBn = `অতিরিক্ত ক্রিটিক্যাল অ্যাটেনুয়েশন (${rx.toFixed(2)} dBm · Excess +${excessLossDb.toFixed(2)} dB) — বেন্ডিং বা দুর্বল স্প্লাইস`;
      recommendedFixBn = `${cableTrace.feederTjName} থেকে ড্রপ Core #${cableTrace.dropCoreNumber} (${cableTrace.dropCoreColor.nameBn}) রিস্প্লাইস ও কানেক্টর পরিষ্কার করুন`;
    } else {
      likelyCauseBn = `সীমা (${thresholdDbm} dBm) অতিক্রান্ত পাওয়ার লস (${rx !== null ? rx.toFixed(2) : 'N/A'} dBm · লস +${excessLossDb.toFixed(2)} dB)`;
      recommendedFixBn = `স্প্লিটার (${onu.splitterRatio}) পোর্ট পাওয়ার, প্যাচ কর্ড ও ড্রপ বেন্ডিং পরীক্ষা করুন`;
    }

    const onuMacNorm = normalizeMacHex(onu.mac);
    const activeWorkOrder =
      fieldTasks.find(
        (t) =>
          t.status !== 'verified-resolved' &&
          (t.onuId === onu.id ||
            (onuMacNorm.length >= 12 && normalizeMacHex(t.onuMac) === onuMacNorm) ||
            (customer && t.customerId === customer.id))
      ) || null;

    const activeFiberAlert =
      fiberHealthAlerts.find(
        (a) =>
          !a.acknowledged &&
          (a.onuId === onu.id ||
            (onuMacNorm.length >= 12 && normalizeMacHex(a.onuMac) === onuMacNorm))
      ) || null;

    const storedRem = remediationMap[onu.id];
    const remediationState: PowerLossRemediationState =
      storedRem?.state || (activeWorkOrder ? 'in-field' : 'pending');

    results.push({
      id: `${onu.id}::${customer?.id || 'unlinked'}`,
      onu,
      customer,
      ponPort,
      syncMatchType,
      severity,
      rxPowerDbm: rx,
      txPowerDbm: onu.txPowerDbm,
      oltRxPowerDbm: onu.oltRxPowerDbm,
      thresholdDbm,
      lossOverThresholdDb,
      distanceMeters,
      opticalAnalysis,
      cableTrace,
      excessLossDb,
      expectedRxDbm,
      likelyCauseBn,
      recommendedFixBn,
      activeWorkOrder,
      activeFiberAlert,
      remediationState,
      lastSyncedLabel,
    });
  }

  // Sort: LOS first, then worst Rx power (lowest numeric dBm first), then highest excess loss
  results.sort((a, b) => {
    const sevRank: Record<PowerLossSeverity, number> = {
      los: 0,
      critical: 1,
      'excess-loss': 2,
    };
    const rDiff = sevRank[a.severity] - sevRank[b.severity];
    if (rDiff !== 0) return rDiff;
    const rxA = a.rxPowerDbm ?? -99;
    const rxB = b.rxPowerDbm ?? -99;
    if (rxA !== rxB) return rxA - rxB;
    return b.excessLossDb - a.excessLossDb;
  });

  return results;
}

export function toCustomerSnapshotSummary(
  rec: HighLossSyncedRecord
): HighLossDailyCustomerSnapshot {
  const c = rec.customer;
  return {
    customerCode: c?.customerCode || `${rec.onu.ponPortId}/#${rec.onu.onuIndex}`,
    customerName: c?.fullName || rec.onu.name,
    phone: c?.phone || 'N/A',
    areaZone: c?.areaZone || rec.onu.location || 'Bhola Sadar',
    address: c?.address || rec.onu.location || 'N/A',
    billingStatus: c?.billingStatus || 'Unlinked',
    packageName: c?.packageName || rec.onu.lineProfile || 'Standard',
    dueAmountBdt: c?.billingStatus === 'Due' ? Math.max(0, c.monthlyFeeBdt || 0) : 0,
    ponPortId: rec.onu.ponPortId,
    onuIndex: rec.onu.onuIndex,
    onuMac: rec.onu.mac,
    onuStatus: rec.onu.status,
    rxPowerDbm: rec.rxPowerDbm,
    txPowerDbm: rec.txPowerDbm,
    excessLossDb: rec.excessLossDb,
    distanceMeters: rec.distanceMeters,
    splitterRatio: rec.onu.splitterRatio || '1:8',
    feederTjName: rec.cableTrace.feederTjName,
    coreRouteSummary: rec.cableTrace.coreToCoreSummary,
    severity: rec.severity,
    recommendedFixBn: rec.recommendedFixBn,
  };
}

export function splitWhatsAppReportChunks(fullText: string, maxChars = 3700): string[] {
  if (fullText.length <= maxChars) return [fullText];

  const blocks = fullText.split('\n\n');
  const chunks: string[] = [];
  let current = '';

  for (const block of blocks) {
    const candidate = current ? `${current}\n\n${block}` : block;
    if (candidate.length > maxChars && current) {
      chunks.push(current);
      current = block;
    } else if (block.length > maxChars) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      for (let i = 0; i < block.length; i += maxChars) {
        chunks.push(block.slice(i, i + maxChars));
      }
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);

  if (chunks.length <= 1) return chunks;
  return chunks.map(
    (c, idx) => `📄 *[Part ${idx + 1}/${chunks.length}]*\n${c}`
  );
}

export function compileHighLossDailyWhatsAppReport(params: {
  records: HighLossSyncedRecord[];
  systemInfo: OltSystemInfo;
  thresholdDbm: number;
  groupUrl?: string;
  generatedAt?: Date | string;
}): {
  reportText: string;
  chunks: string[];
  waDirectUrl: string;
  dateKey: string;
  dateLabel: string;
  timeLabel: string;
  metrics: {
    totalFlagged: number;
    syncedCustomerCount: number;
    criticalCount: number;
    excessLossCount: number;
    losCount: number;
    dueBillingCount: number;
  };
} {
  const {
    records,
    systemInfo,
    thresholdDbm,
    groupUrl = getWhatsAppGroupUrl(),
    generatedAt = new Date(),
  } = params;

  const dt = formatExactDateAndTime(generatedAt);
  const criticalCount = records.filter((r) => r.severity === 'critical').length;
  const excessLossCount = records.filter((r) => r.severity === 'excess-loss').length;
  const losCount = records.filter((r) => r.severity === 'los').length;
  const syncedCustomerCount = records.filter((r) => Boolean(r.customer)).length;
  const dueBillingCount = records.filter(
    (r) => r.customer && r.customer.billingStatus !== 'Active'
  ).length;

  const headerLines = [
    `🌐 *DIP BHOLA NETWORK · HIGH-LOSS ONU SYNC PORTAL*`,
    `📉 *দৈনিক অতিরিক্ত পাওয়ার লস (≤ ${thresholdDbm} dBm) ও বিলিং-OLT সমন্বিত রিপোর্ট*`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `📅 *তারিখ:* ${dt.dateLabel} (${dt.weekdayLabel})`,
    `🕒 *সময়:* ${dt.timeLabel}`,
    `🖥️ *OLT:* ${systemInfo.hostname || 'OLT-CORE'} (${systemInfo.mgmtIp || '-'})`,
    `📊 *সারসংক্ষেপ:* মোট *${records.length}টি* লাইন · বিলিং ম্যাচ: *${syncedCustomerCount}* · ক্রিটিক্যাল (≤-27): *${criticalCount}* · লস (≤${thresholdDbm}): *${excessLossCount}* · LOS: *${losCount}*${
      dueBillingCount > 0 ? ` · বিল বকেয়া/বন্ধ: *${dueBillingCount}*` : ''
    }`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
  ];

  const bodyBlocks: string[] = [];

  if (records.length === 0) {
    bodyBlocks.push(
      `✅ *আলহামদুলিল্লাহ! বর্তমানে ${thresholdDbm} dBm-এর চেয়ে বেশি লস বা LOS কোনো ONU নেই।* সব গ্রাহকের অপটিক্যাল সিগন্যাল স্বাভাবিক রয়েছে।`
    );
  } else {
    records.forEach((rec, idx) => {
      const c = rec.customer;
      const o = rec.onu;
      const sevIcon =
        rec.severity === 'los' ? '✂️' : rec.severity === 'critical' ? '🔴' : '🟡';
      const sevTag =
        rec.severity === 'los'
          ? 'LOS / NO SIGNAL'
          : rec.severity === 'critical'
          ? 'CRITICAL LOSS'
          : 'EXCESS LOSS';
      const rxLabel =
        rec.rxPowerDbm !== null ? `${rec.rxPowerDbm.toFixed(2)} dBm` : 'LOS (No Signal)';
      const txLabel =
        rec.txPowerDbm !== null ? `${rec.txPowerDbm.toFixed(2)} dBm` : 'N/A';

      const custTitle = c
        ? `${c.fullName} (\`${c.customerCode}\`)`
        : `${o.name} [Billing Unlinked]`;
      const phoneStr = c?.phone ? ` | 📞 ${c.phone}` : '';
      const areaStr = c?.address || o.location || 'N/A';
      const billStr = c
        ? `💳 বিলিং: *${c.billingStatus}* (${c.packageName}${
            c.monthlyFeeBdt ? ` · ৳${c.monthlyFeeBdt}` : ''
          })${c.sessionIp ? ` · IP: \`${c.sessionIp}\`` : ''}`
        : `💳 বিলিং: ⚠️ গ্রাহক এখনো লিংক করা হয়নি`;

      const blockLines = [
        `${sevIcon} *${idx + 1}. ${custTitle}*${phoneStr}`,
        `   🏷️ [${sevTag}] RX: *${rxLabel}* | TX: ${txLabel} | অতিরিক্ত লস: *+${rec.excessLossDb.toFixed(2)} dB*`,
        `   📡 OLT: ${o.ponPortId}/#${o.onuIndex} (${o.status}) | MAC: \`${o.mac}\` | দূরত্ব: ${rec.distanceMeters}m`,
        `   ${billStr}`,
        `   📍 এলাকা: ${areaStr}${c?.areaZone ? ` (${c.areaZone})` : ''}`,
        `   🧬 রুট: ${rec.cableTrace.feederTjName} · ${o.splitterRatio} · Core #${rec.cableTrace.dropCoreNumber} (${rec.cableTrace.dropCoreColor.nameBn})`,
        `   🧰 করণীয়: ${rec.recommendedFixBn}`,
      ];
      bodyBlocks.push(blockLines.join('\n'));
    });
  }

  const footer = [
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `🔄 *অটো-সিঙ্ক স্ট্যাম্প:* ${dt.dateLabel} · ${dt.timeLabel}`,
    `💬 *WhatsApp Group:* ${groupUrl || DEFAULT_WHATSAPP_GROUP_URL}`,
  ].join('\n');

  const reportText = [headerLines.join('\n'), ...bodyBlocks, footer].join('\n\n');
  const chunks = splitWhatsAppReportChunks(reportText, 3700);

  return {
    reportText,
    chunks,
    waDirectUrl: buildWhatsAppDirectTextUrl(chunks[0] || reportText),
    dateKey: dt.dateKey,
    dateLabel: dt.dateLabel,
    timeLabel: dt.timeLabel,
    metrics: {
      totalFlagged: records.length,
      syncedCustomerCount,
      criticalCount,
      excessLossCount,
      losCount,
      dueBillingCount,
    },
  };
}

export function buildSingleCustomerLossWhatsAppText(
  rec: HighLossSyncedRecord,
  systemInfo: OltSystemInfo,
  generatedAt: Date | string = new Date()
): string {
  const dt = formatExactDateAndTime(generatedAt);
  const c = rec.customer;
  const o = rec.onu;
  const rxLabel =
    rec.rxPowerDbm !== null ? `${rec.rxPowerDbm.toFixed(2)} dBm` : 'LOS (No Signal)';
  const txLabel =
    rec.txPowerDbm !== null ? `${rec.txPowerDbm.toFixed(2)} dBm` : 'N/A';

  return [
    `🌐 *DIP BHOLA NETWORK · HIGH-LOSS CUSTOMER TICKET*`,
    `📅 *তারিখ ও সময়:* ${dt.fullDateTimeLabel}`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `👤 *গ্রাহক:* ${c ? `${c.fullName} (\`${c.customerCode}\`)` : o.name}`,
    c?.phone ? `📞 *মোবাইল:* ${c.phone}` : '',
    `📍 *ঠিকানা / এলাকা:* ${c?.address || o.location || 'N/A'}${c?.areaZone ? ` (${c.areaZone})` : ''}`,
    c
      ? `💳 *বিলিং পোর্টাল:* *${c.billingStatus}* · ${c.packageName} · ৳${c.monthlyFeeBdt}${
          c.expiryDate ? ` · মেয়াদ: ${c.expiryDate}` : ''
        }${c.sessionIp ? ` · IP: \`${c.sessionIp}\`` : ''}`
      : `💳 *বিলিং পোর্টাল:* এখনো ম্যাচ করা হয়নি`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `📡 *OLT পোর্টাল (${systemInfo.hostname}):* ${o.ponPortId} · ONU #${o.onuIndex} · *${o.status}*`,
    `🔗 *MAC / SN:* \`${o.mac}\` | \`${o.sn}\``,
    `🔦 *অপটিক্যাল পাওয়ার:* RX *${rxLabel}* (প্রত্যাশিত ${rec.expectedRxDbm.toFixed(2)} dBm) | TX *${txLabel}*`,
    `📉 *অতিরিক্ত লস:* *+${rec.excessLossDb.toFixed(2)} dB* (থ্রেশহোল্ড ${rec.thresholdDbm} dBm)`,
    `📏 *দূরত্ব ও স্প্লিটার:* ${rec.distanceMeters} মিটার · ${o.splitterRatio} · ${o.tjCount} TJ`,
    `🎨 *ফাইবার কোর রুট:* ${rec.cableTrace.coreToCoreSummary}`,
    `📦 *ফিডার TJ:* ${rec.cableTrace.feederTjName}`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `🔍 *শনাক্তকৃত কারণ:* ${rec.likelyCauseBn}`,
    `🧰 *সমাধান করণীয়:* ${rec.recommendedFixBn}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export async function fetchPowerLossDailyConfig(): Promise<{
  ok: boolean;
  config: PowerLossDailyConfig;
  whatsappConfigured: boolean;
  defaultGroupUrl: string;
  error?: string;
}> {
  try {
    const resp = await fetch('/api/power-loss/daily-config', { cache: 'no-store' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return (await resp.json()) as {
      ok: boolean;
      config: PowerLossDailyConfig;
      whatsappConfigured: boolean;
      defaultGroupUrl: string;
      error?: string;
    };
  } catch (err) {
    return {
      ok: false,
      config: DEFAULT_POWER_LOSS_CONFIG,
      whatsappConfigured: false,
      defaultGroupUrl: DEFAULT_WHATSAPP_GROUP_URL,
      error: err instanceof Error ? err.message : 'Failed to load power-loss daily config',
    };
  }
}

export async function updatePowerLossDailyConfig(
  patch: Partial<
    Pick<
      PowerLossDailyConfig,
      | 'enabled'
      | 'autoUpdateOnSync'
      | 'scheduleTime'
      | 'timezoneOffsetMinutes'
      | 'thresholdDbm'
      | 'includeLos'
      | 'groupUrl'
    >
  >
): Promise<{
  ok: boolean;
  config: PowerLossDailyConfig;
  whatsappConfigured: boolean;
  defaultGroupUrl: string;
  error?: string;
}> {
  try {
    const resp = await fetch('/api/power-loss/daily-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = (await resp.json()) as {
      ok: boolean;
      config: PowerLossDailyConfig;
      whatsappConfigured: boolean;
      defaultGroupUrl: string;
      error?: string;
    };
    return data;
  } catch (err) {
    return {
      ok: false,
      config: DEFAULT_POWER_LOSS_CONFIG,
      whatsappConfigured: false,
      defaultGroupUrl: DEFAULT_WHATSAPP_GROUP_URL,
      error: err instanceof Error ? err.message : 'Failed to update power-loss daily config',
    };
  }
}

export async function syncAndSendPowerLossDailyReport(payload: {
  trigger: 'auto-sync' | 'manual';
  dispatchWhatsApp: boolean;
  thresholdDbm: number;
  includeLos: boolean;
  groupUrl?: string;
  reportText: string;
  metrics: {
    totalFlagged: number;
    syncedCustomerCount: number;
    criticalCount: number;
    excessLossCount: number;
    losCount: number;
  };
  customersSummary: HighLossDailyCustomerSnapshot[];
}): Promise<{
  ok: boolean;
  config?: PowerLossDailyConfig;
  entry?: DailyPowerLossLogEntry;
  whatsappConfigured?: boolean;
  error?: string;
}> {
  try {
    const resp = await fetch('/api/power-loss/daily-send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return (await resp.json()) as {
      ok: boolean;
      config?: PowerLossDailyConfig;
      entry?: DailyPowerLossLogEntry;
      whatsappConfigured?: boolean;
      error?: string;
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to sync/send daily power-loss report',
    };
  }
}
