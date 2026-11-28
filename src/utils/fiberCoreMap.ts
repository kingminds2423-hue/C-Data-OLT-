import {
  CustomerProfile,
  FiberCableCoreCount,
  FiberCoreHop,
  OltPort,
  OnuDevice,
  OnuFiberRouteConfig,
} from '../types/olt';
import {
  LineOpticalAnalysis,
  TjBoxTelemetry,
  analyzeLineOpticalPath,
} from './opticalPath';

export const DEFAULT_FIBER_CABLE_CORES: FiberCableCoreCount = 4;
export const FIBER_CABLE_CORE_OPTIONS: FiberCableCoreCount[] = [2, 4, 6, 8, 12, 24];
export const PON_CABLE_CORES_STORAGE_KEY = 'olt_pon_cable_cores_v1';

export function normalizeCableCoreCount(value: unknown): FiberCableCoreCount {
  const num = Number(value);
  if (num === 2 || num === 4 || num === 6 || num === 8 || num === 12 || num === 24) {
    return num;
  }
  return DEFAULT_FIBER_CABLE_CORES;
}

export function fitStandardCableCapacity(maxCoreNumber: number): FiberCableCoreCount {
  if (maxCoreNumber <= 2) return 2;
  if (maxCoreNumber <= 4) return 4;
  if (maxCoreNumber <= 6) return 6;
  if (maxCoreNumber <= 8) return 8;
  if (maxCoreNumber <= 12) return 12;
  return 24;
}

export function loadPonCableCoreCounts(): Record<string, FiberCableCoreCount> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(PON_CABLE_CORES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const result: Record<string, FiberCableCoreCount> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (k) result[k] = normalizeCableCoreCount(v);
    }
    return result;
  } catch {
    return {};
  }
}

export function savePonCableCoreCount(
  ponPortId: string,
  cores: FiberCableCoreCount
): Record<string, FiberCableCoreCount> {
  const current = loadPonCableCoreCounts();
  const next: Record<string, FiberCableCoreCount> = {
    ...current,
    [ponPortId]: normalizeCableCoreCount(cores),
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PON_CABLE_CORES_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function saveAllPonCableCoreCounts(
  cores: FiberCableCoreCount,
  ponPortIds: string[]
): Record<string, FiberCableCoreCount> {
  const normalized = normalizeCableCoreCount(cores);
  const current = loadPonCableCoreCounts();
  const next: Record<string, FiberCableCoreCount> = { ...current };
  for (const id of ponPortIds) {
    if (id) next[id] = normalized;
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PON_CABLE_CORES_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function getConfiguredPonCableCoreCount(
  ponPort?: OltPort | null,
  ponPortId?: string
): FiberCableCoreCount {
  if (ponPort?.cableCoreCount) {
    return normalizeCableCoreCount(ponPort.cableCoreCount);
  }
  const targetId = ponPortId || ponPort?.id;
  if (targetId) {
    const saved = loadPonCableCoreCounts()[targetId];
    if (saved) return saved;
  }
  return DEFAULT_FIBER_CABLE_CORES;
}

export interface FiberColorSpec {
  number: number; // 1..12 standard TIA-598-A
  nameEn: string;
  nameBn: string;
  hex: string;
  borderHex: string;
  isLight: boolean;
}

export const TIA_FIBER_COLORS: FiberColorSpec[] = [
  { number: 1, nameEn: 'Blue', nameBn: 'নীল', hex: '#2563EB', borderHex: '#60A5FA', isLight: false },
  { number: 2, nameEn: 'Orange', nameBn: 'কমলা', hex: '#F97316', borderHex: '#FDBA74', isLight: false },
  { number: 3, nameEn: 'Green', nameBn: 'সবুজ', hex: '#16A34A', borderHex: '#4ADE80', isLight: false },
  { number: 4, nameEn: 'Brown', nameBn: 'বাদামি', hex: '#92400E', borderHex: '#D97706', isLight: false },
  { number: 5, nameEn: 'Slate', nameBn: 'ধূসর', hex: '#64748B', borderHex: '#94A3B8', isLight: false },
  { number: 6, nameEn: 'White', nameBn: 'সাদা', hex: '#F8FAFC', borderHex: '#CBD5E1', isLight: true },
  { number: 7, nameEn: 'Red', nameBn: 'লাল', hex: '#DC2626', borderHex: '#F87171', isLight: false },
  { number: 8, nameEn: 'Black', nameBn: 'কালো', hex: '#1E293B', borderHex: '#475569', isLight: false },
  { number: 9, nameEn: 'Yellow', nameBn: 'হলুদ', hex: '#EAB308', borderHex: '#FDE047', isLight: true },
  { number: 10, nameEn: 'Violet', nameBn: 'বেগুনি', hex: '#9333EA', borderHex: '#C084FC', isLight: false },
  { number: 11, nameEn: 'Rose', nameBn: 'গোলাপি', hex: '#EC4899', borderHex: '#F472B6', isLight: false },
  { number: 12, nameEn: 'Aqua', nameBn: 'আকাশি', hex: '#06B6D4', borderHex: '#67E8F9', isLight: true },
];

export function getFiberColor(coreNumber: number): FiberColorSpec {
  const safe = Math.max(1, Math.round(coreNumber || 1));
  const idx = (safe - 1) % 12;
  return TIA_FIBER_COLORS[idx];
}

export function getFiberTubeNumber(coreNumber: number): number {
  const safe = Math.max(1, Math.round(coreNumber || 1));
  return Math.floor((safe - 1) / 12) + 1;
}

export interface ResolvedTjHop {
  id: string;
  stepIndex: number;
  segmentLabel: string;
  fromLocation: string;
  tjBoxName: string;
  cableSpec: string;
  distanceMeters: number;
  fromCoreNumber: number;
  fromColor: FiberColorSpec;
  toCoreNumber: number;
  toColor: FiberColorSpec;
  inPowerDbm: number;
  outPowerDbm: number;
  spliceLossDb: number;
  splitterApplied?: string;
  status: TjBoxTelemetry['status'];
  noteBn: string;
  isFaultPoint: boolean;
}

export interface CustomerOpticalCableTrace {
  onuId: string;
  ponPortId: string;
  onuIndex: number;
  cableCoreCount: FiberCableCoreCount;
  customerName: string;
  customerCode: string;
  phone: string;
  onuName: string;
  areaZone: string;
  address: string;
  whereLineRuns: string;
  feederArea: string;
  cableType: string;
  feederTjName: string;
  tubeNumber: number;
  tubeColor: FiberColorSpec;
  oltCoreNumber: number;
  oltCoreColor: FiberColorSpec;
  dropCoreNumber: number;
  dropCoreColor: FiberColorSpec;
  colorSummaryBn: string;
  coreToCoreSummary: string;
  hops: ResolvedTjHop[];
  faultSeverity: 'Healthy' | 'Warning' | 'Critical';
  faultLogo: string;
  faultTagBn: string;
  faultLocationBn: string;
  faultReasonBn: string;
  recommendedActionBn: string;
  opticalAnalysis: LineOpticalAnalysis;
  routeConfig: OnuFiberRouteConfig;
  isCustomRoute: boolean;
}

const PON_CORRIDOR_NAMES: Record<string, string[]> = {
  PON1: ['OLT সার্ভার রুম', 'ভোলা সদর মেইন রোড', 'উকিলপাড়া মোড়'],
  PON2: ['OLT সার্ভার রুম', 'নতুন বাজার ব্রিজ', 'বাপ্তা রোড'],
  PON3: ['OLT সার্ভার রুম', 'বিশ্বরোড লিংক', 'পরানগঞ্জ বাজার'],
  PON4: ['OLT সার্ভার রুম', 'চরজংলা / ইলিশা রোড', 'ভেদুরিয়া ফিডার'],
};

const TJ_LANDMARK_NAMES: string[] = [
  'মেইন পোল জয়েন্ট',
  'মোড় ডিস্ট্রিবিউশন বক্স',
  'বাজার স্প্লিটার পোল',
  'মসজিদ গলি টিজে',
  'স্কুল রোড টিজে',
  'কাস্টমার ড্রপ বক্স',
];

function buildDefaultHops(
  onu: OnuDevice,
  analysis: LineOpticalAnalysis,
  areaClean: string,
  cableCoreCount: FiberCableCoreCount
): FiberCoreHop[] {
  const safeIdx = Math.max(1, Number(onu.onuIndex) || 1);
  // Deterministic core strictly within physical cable core count (e.g. 1..4 for 4F cable)
  const feederCore = ((safeIdx - 1) % cableCoreCount) + 1;
  const hops: FiberCoreHop[] = [];
  const totalTjs = analysis.tjBoxes.length;

  for (let i = 0; i < totalTjs; i++) {
    const tj = analysis.tjBoxes[i];
    const isFirst = i === 0;
    const isLast = i === totalTjs - 1;

    const cableSpec = isFirst
      ? `${cableCoreCount}F Fiber Cable`
      : isLast
      ? '2F FTTH Drop'
      : `${cableCoreCount <= 4 ? cableCoreCount : Math.min(cableCoreCount, 6)}F Distribution`;

    const landmark = isFirst
      ? `${onu.ponPortId} Feeder TJ`
      : isLast
      ? `${areaClean} Drop TJ`
      : `${areaClean} ${TJ_LANDMARK_NAMES[(i + safeIdx) % TJ_LANDMARK_NAMES.length]}`;

    const tjBoxName = `TJ-${i + 1} (${landmark})`;
    const fromLocation = isFirst
      ? `OLT ${onu.ponPortId}`
      : hops[i - 1]?.tjBoxName || `TJ-${i}`;

    hops.push({
      id: `hop-${onu.id}-${i + 1}`,
      segmentLabel: isFirst ? `OLT → TJ-1` : isLast ? `TJ-${i} → Drop TJ-${i + 1}` : `TJ-${i} → TJ-${i + 1}`,
      fromLocation,
      tjBoxName,
      cableSpec,
      fromCoreNumber: feederCore,
      toCoreNumber: feederCore,
      distanceMeters: tj.distanceMeters,
      note: tj.splitterApplied ? `${tj.splitterApplied} স্প্লিটার যুক্ত` : undefined,
    });
  }

  return hops;
}

export function buildCustomerOpticalCableTrace(
  onu: OnuDevice,
  ponPort?: OltPort | null,
  customer?: CustomerProfile | null
): CustomerOpticalCableTrace {
  const opticalAnalysis = analyzeLineOpticalPath(onu, ponPort);

  const customerName = customer?.fullName || onu.name;
  const customerCode = customer?.customerCode || `${onu.ponPortId}/#${onu.onuIndex}`;
  const phone = customer?.phone || '';
  const areaZone = customer?.areaZone || (onu.location || onu.ponPortId).split('(')[0].trim();
  const address = customer?.address || onu.location || areaZone;

  const custom = onu.fiberRoute;
  const isCustomRoute = Boolean(
    custom &&
      (custom.hops?.length ||
        custom.primaryTjName ||
        custom.feederArea ||
        custom.cableType ||
        custom.tubeColorNumber)
  );

  const cableCoreCount = custom?.cableCoreCount
    ? normalizeCableCoreCount(custom.cableCoreCount)
    : getConfiguredPonCableCoreCount(ponPort, onu.ponPortId);

  const defaultCorridor = (PON_CORRIDOR_NAMES[onu.ponPortId] || PON_CORRIDOR_NAMES.PON1).join(' → ');
  const feederArea = custom?.feederArea?.trim() || `${defaultCorridor} → ${areaZone}`;
  const defaultCableType =
    cableCoreCount <= 4
      ? `${cableCoreCount}F Fiber → 2F Drop`
      : `${cableCoreCount}F Trunk → ${Math.min(cableCoreCount, 6)}F Dist → 2F Drop`;
  const cableType = custom?.cableType?.trim() || defaultCableType;

  const rawHops =
    custom?.hops && custom.hops.length > 0
      ? custom.hops
      : buildDefaultHops(onu, opticalAnalysis, areaZone, cableCoreCount);

  const maxCoreAllowed = isCustomRoute ? Math.max(cableCoreCount, 24) : cableCoreCount;
  const totalTjs = Math.max(rawHops.length, opticalAnalysis.tjBoxes.length);
  const hops: ResolvedTjHop[] = rawHops.map((hop, idx) => {
    const tjTelemetry =
      opticalAnalysis.tjBoxes[Math.min(idx, opticalAnalysis.tjBoxes.length - 1)] ||
      opticalAnalysis.tjBoxes[0];

    const fromCore = Math.max(1, Math.min(maxCoreAllowed, Math.round(hop.fromCoreNumber || 1)));
    const toCore = Math.max(1, Math.min(maxCoreAllowed, Math.round(hop.toCoreNumber || fromCore)));
    const isFaultPoint =
      tjTelemetry.status === 'Cut / LOS' ||
      tjTelemetry.status === 'High Loss' ||
      tjTelemetry.status === 'High Power';

    return {
      id: hop.id || `hop-${idx + 1}`,
      stepIndex: idx + 1,
      segmentLabel: hop.segmentLabel || `হপ ${idx + 1}`,
      fromLocation: hop.fromLocation || (idx === 0 ? `OLT ${onu.ponPortId}` : `TJ-${idx}`),
      tjBoxName: hop.tjBoxName || tjTelemetry.name,
      cableSpec:
        hop.cableSpec ||
        (idx === 0
          ? `${cableCoreCount}F Fiber Cable`
          : idx === totalTjs - 1
          ? '2F FTTH Drop'
          : `${cableCoreCount <= 4 ? cableCoreCount : 4}F Dist`),
      distanceMeters: hop.distanceMeters ?? tjTelemetry.distanceMeters,
      fromCoreNumber: fromCore,
      fromColor: getFiberColor(fromCore),
      toCoreNumber: toCore,
      toColor: getFiberColor(toCore),
      inPowerDbm: tjTelemetry.inPowerDbm,
      outPowerDbm: tjTelemetry.outPowerDbm,
      spliceLossDb: tjTelemetry.lossDb,
      splitterApplied: tjTelemetry.splitterApplied,
      status: tjTelemetry.status,
      noteBn: hop.note || tjTelemetry.noteBn,
      isFaultPoint,
    };
  });

  const firstHop = hops[0];
  const lastHop = hops[hops.length - 1];
  const feederTjName =
    custom?.primaryTjName?.trim() || lastHop?.tjBoxName || firstHop?.tjBoxName || 'TJ-1';

  const oltCoreNumber = firstHop?.fromCoreNumber || 1;
  const oltCoreColor = getFiberColor(oltCoreNumber);
  const dropCoreNumber = lastHop?.toCoreNumber || oltCoreNumber;
  const dropCoreColor = getFiberColor(dropCoreNumber);
  const tubeNumber = custom?.tubeColorNumber
    ? Math.max(1, Math.min(24, Math.round(custom.tubeColorNumber)))
    : getFiberTubeNumber(oltCoreNumber);
  const tubeColor = getFiberColor(tubeNumber);

  const colorSummaryBn = `${cableCoreCount}F ক্যাবল · OLT কোর #${oltCoreColor.number} (${oltCoreColor.nameBn}/${oltCoreColor.nameEn}) → ড্রপ কোর #${dropCoreColor.number} (${dropCoreColor.nameBn}/${dropCoreColor.nameEn})`;

  const hopTokens = hops.map((h) => {
    const same = h.fromCoreNumber === h.toCoreNumber;
    return same
      ? `${h.tjBoxName.split('(')[0].trim()} (#${h.fromCoreNumber} ${h.fromColor.nameBn})`
      : `${h.tjBoxName.split('(')[0].trim()} (#${h.fromCoreNumber} ${h.fromColor.nameBn} → #${h.toCoreNumber} ${h.toColor.nameBn})`;
  });
  const coreToCoreSummary = `OLT ${onu.ponPortId} কোর #${oltCoreNumber} (${oltCoreColor.nameBn}) → ${hopTokens.join(' → ')} → ${customerName} (${customerCode})`;

  const whereLineRuns = `OLT ${onu.ponPortId} → ${feederArea} (${opticalAnalysis.cableLengthMeters}m)`;

  // Diagnose exact fault node ("কোথায় সমস্যা") and reason ("কি সমস্যা হয়েছে")
  const cutTj = hops.find((h) => h.status === 'Cut / LOS');
  const highLossTj = hops.find((h) => h.status === 'High Loss');
  const highPowerTj = hops.find((h) => h.status === 'High Power');

  let faultSeverity: CustomerOpticalCableTrace['faultSeverity'] = 'Healthy';
  let faultLogo = '✅';
  let faultTagBn = 'লাইন সচল';
  let faultLocationBn = 'কোনো সমস্যা নেই — OLT থেকে গ্রাহক প্রান্ত পর্যন্ত সম্পূর্ণ লাইন সচল';
  let faultReasonBn = `সিগন্যাল ও স্প্লাইস স্বাভাবিক (${onu.rxPowerDbm !== null ? `${onu.rxPowerDbm.toFixed(2)} dBm` : 'OK'})`;
  let recommendedActionBn = 'নিয়মিত মনিটরিং চালু আছে, আপাতত কোনো কাজ প্রয়োজন নেই।';

  if (onu.status === 'LOS' || cutTj) {
    faultSeverity = 'Critical';
    faultLogo = '✂️';
    faultTagBn = 'ফাইবার কাট / LOS';
    faultLocationBn = cutTj
      ? `${cutTj.tjBoxName} ও গ্রাহক ড্রপ প্রান্ত (${cutTj.distanceMeters}m – ${opticalAnalysis.cableLengthMeters}m)`
      : `${feederTjName} এর পর থেকে গ্রাহক ড্রপ কেবল (${opticalAnalysis.cableLengthMeters}m)`;
    faultReasonBn = `অপটিক্যাল সিগন্যাল সম্পূর্ণ বিচ্ছিন্ন (LOS) — কোর #${dropCoreColor.number} (${dropCoreColor.nameBn}) লাইনে সংযোগ পাচ্ছে না।`;
    recommendedActionBn = `${feederTjName}-এ #${dropCoreColor.number} (${dropCoreColor.nameBn}) কোরের স্প্লাইস ও ড্রপ কেবল পরীক্ষা করুন।`;
  } else if (onu.status === 'Dying Gasp') {
    faultSeverity = 'Warning';
    faultLogo = '🪫';
    faultTagBn = 'বিদ্যুৎ সংযোগ বন্ধ';
    faultLocationBn = `গ্রাহকের বাসা / প্রান্ত (${address})`;
    faultReasonBn = 'গ্রাহকের ONU বিদ্যুৎ সংযোগ হারিয়েছে (Dying Gasp) — ফাইবার লাইন অক্ষত আছে।';
    recommendedActionBn = 'গ্রাহকের বাসার বিদ্যুৎ বা ONU অ্যাডাপ্টার চেক করতে কল করুন।';
  } else if (onu.status === 'Offline') {
    faultSeverity = 'Critical';
    faultLogo = '🔴';
    faultTagBn = 'ONU অফলাইন';
    faultLocationBn = `${feederTjName} → গ্রাহক ONU প্রান্ত (${opticalAnalysis.cableLengthMeters}m)`;
    faultReasonBn = 'ONU অফলাইন অবস্থায় রয়েছে — পাওয়ার বা ড্রপ কেবল বিচ্ছিন্ন হতে পারে।';
    recommendedActionBn = 'গ্রাহকের বিদ্যুৎ ও প্যাচ কর্ড / TJ স্প্লাইস যাচাই করুন।';
  } else if (onu.rxPowerDbm !== null && onu.rxPowerDbm > -8) {
    faultSeverity = 'Warning';
    faultLogo = '🔥';
    faultTagBn = 'হাই পাওয়ার ওভারলোড';
    faultLocationBn = highPowerTj
      ? `${highPowerTj.tjBoxName} (${highPowerTj.distanceMeters}m পয়েন্ট)`
      : `OLT ${onu.ponPortId} → ${feederTjName} প্রান্ত`;
    faultReasonBn = `গ্রাহকের ONU-তে অতিরিক্ত অপটিক্যাল পাওয়ার যাচ্ছে (${onu.rxPowerDbm.toFixed(2)} dBm > -8 dBm)।`;
    recommendedActionBn = `${feederTjName}-এ স্প্লিটার অনুপাত বা অ্যাটেনুয়েটর যাচাই করুন।`;
  } else if (highLossTj || (onu.rxPowerDbm !== null && onu.rxPowerDbm < -25)) {
    const isCrit = onu.rxPowerDbm !== null && onu.rxPowerDbm < -27;
    faultSeverity = isCrit ? 'Critical' : 'Warning';
    faultLogo = '📉';
    faultTagBn = isCrit ? 'ক্রিটিক্যাল হাই লস' : 'দুর্বল সিগন্যাল / লস';
    faultLocationBn = highLossTj
      ? `${highLossTj.tjBoxName} (${highLossTj.distanceMeters}m · স্প্লাইস লস ${highLossTj.spliceLossDb} dB)`
      : `${feederTjName} → গ্রাহক ড্রপ কেবল (${opticalAnalysis.cableLengthMeters}m)`;
    faultReasonBn = `অতিরিক্ত ফাইবার লস ধরা পড়েছে — RX পাওয়ার ${
      onu.rxPowerDbm !== null ? `${onu.rxPowerDbm.toFixed(2)} dBm` : 'দুর্বল'
    } (কোর #${dropCoreColor.number} ${dropCoreColor.nameBn})।`;
    recommendedActionBn = `${highLossTj ? highLossTj.tjBoxName : feederTjName}-এ কোর #${dropCoreColor.number} (${dropCoreColor.nameBn}) রিস্প্লাইস ও বেন্ডিং চেক করুন।`;
  } else if (onu.crcErrors > 0 || onu.packetLossPct > 1) {
    faultSeverity = 'Warning';
    faultLogo = '🛠️';
    faultTagBn = 'CRC / প্যাকেট লস';
    faultLocationBn = `${feederTjName} → গ্রাহক প্যাচ কর্ড / কানেক্টর`;
    faultReasonBn = `লাইনে CRC এরর (${onu.crcErrors}) ও প্যাকেট লস (${onu.packetLossPct}%) শনাক্ত হয়েছে।`;
    recommendedActionBn = 'ড্রপ প্যাচ কর্ড ও TJ কানেক্টর পরিষ্কার করুন বা রিস্প্লাইস দিন।';
  } else if (customer && customer.billingStatus !== 'Active') {
    faultSeverity = 'Warning';
    faultLogo = '💳';
    faultTagBn = `বিলিং ${customer.billingStatus}`;
    faultLocationBn = `বিলিং ও PPPoE অ্যাকাউন্ট (${customer.customerCode})`;
    faultReasonBn = `গ্রাহকের বিলিং স্ট্যাটাস "${customer.billingStatus}" — অপটিক্যাল লাইন ঠিক আছে।`;
    recommendedActionBn = 'বিলিং প্যানেল থেকে বকেয়া বা মেয়াদ আপডেট করুন।';
  }

  return {
    onuId: onu.id,
    ponPortId: onu.ponPortId,
    onuIndex: onu.onuIndex,
    cableCoreCount,
    customerName,
    customerCode,
    phone,
    onuName: onu.name,
    areaZone,
    address,
    whereLineRuns,
    feederArea,
    cableType,
    feederTjName,
    tubeNumber,
    tubeColor,
    oltCoreNumber,
    oltCoreColor,
    dropCoreNumber,
    dropCoreColor,
    colorSummaryBn,
    coreToCoreSummary,
    hops,
    faultSeverity,
    faultLogo,
    faultTagBn,
    faultLocationBn,
    faultReasonBn,
    recommendedActionBn,
    opticalAnalysis,
    routeConfig: {
      cableCoreCount,
      cableType,
      feederArea,
      primaryTjName: feederTjName,
      tubeColorNumber: tubeNumber,
      hops: rawHops,
      updatedAt: custom?.updatedAt,
    },
    isCustomRoute,
  };
}
