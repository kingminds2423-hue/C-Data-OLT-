import {
  CustomerProfile,
  FiberCableCoreCount,
  OltPort,
  OnuDevice,
  PonThresholdConfig,
} from '../types/olt';
import { buildCustomerOnuIndex } from './customerOnuMatcher';
import {
  CustomerOpticalCableTrace,
  FiberColorSpec,
  buildCustomerOpticalCableTrace,
  fitStandardCableCapacity,
  getConfiguredPonCableCoreCount,
  getFiberColor,
} from './fiberCoreMap';
import { SPLITTER_LOSS_DB } from './opticalPath';
import { getEffectivePonThreshold } from './ponThresholds';

export type AuditWavelengthNm = '1490' | '1310' | '1550';
export type AuditVerdict = 'PASS' | 'WARN' | 'FAIL';

export interface OtdrEvent {
  index: number;
  type: 'Launch' | 'Splice' | 'Splitter' | 'Connector' | 'End' | 'Break';
  label: string;
  distanceKm: number;
  distanceMeters: number;
  eventLossDb: number;
  reflectanceDb: number | null;
  cumulativeDb: number;
  status: AuditVerdict;
  noteEn: string;
  noteBn: string;
}

export interface OtdrTracePoint {
  distanceKm: number;
  distanceMeters: number;
  db: number;
  expectedDb: number;
  eventLabel?: string;
}

export interface AuditedCableLink {
  id: string;
  traceNumber: number;
  onu: OnuDevice;
  ponPort: OltPort | null;
  customer: CustomerProfile | null;
  cableTrace: CustomerOpticalCableTrace;
  wavelengthNm: AuditWavelengthNm;
  attenuationDbPerKm: number;
  oltTxDbm: number;
  expectedRxDbm: number;
  actualRxDbm: number | null;
  totalExpectedLossDb: number;
  actualTotalLossDb: number;
  excessLossDb: number;
  linkMarginDb: number;
  distanceKm: number;
  distanceMeters: number;
  documentedDistanceMeters: number;
  distanceMismatchMeters: number;
  splitterRatio: string;
  splitterLossDb: number;
  tjCount: number;
  connectorCount: number;
  verdict: AuditVerdict;
  faultCategory:
    | 'Optimal'
    | 'Fiber Cut / LOS'
    | 'Critical High Loss'
    | 'Macro-Bend / Dirty Connector'
    | 'High Power Overload'
    | 'Dying Gasp (Power)'
    | 'CRC / Packet Loss'
    | 'Duplicate Core Conflict';
  faultDistanceKm: number | null;
  diagnosisEn: string;
  diagnosisBn: string;
  recommendedActionEn: string;
  recommendedActionBn: string;
  needsRouteDocumentation: boolean;
  hasCoreConflict: boolean;
  coreConflicts: CoreConflictDetail[];
  events: OtdrEvent[];
  tracePoints: OtdrTracePoint[];
}

export interface CoreConflictDetail {
  id: string;
  ponPortId: string;
  scope: 'OLT Trunk Core' | 'Drop / TJ Core' | 'Splitter Core' | 'TJ Hop Core';
  tjBoxName: string;
  coreNumber: number;
  color: FiberColorSpec;
  affectedOnuIds: string[];
  affectedLabels: string[];
  affectedCustomers: Array<{
    onuId: string;
    customerName: string;
    mac: string;
  }>;
  severity: 'WARN' | 'FAIL';
  reasonEn: string;
  reasonBn: string;
}

export interface PonCoreSlotAudit {
  coreNumber: number;
  color: FiberColorSpec;
  assignedLinks: AuditedCableLink[];
  hasConflict: boolean;
  hasFault: boolean;
}

export interface PonTrunkAuditSummary {
  ponPortId: string;
  label: string;
  slotPort: string;
  txPowerDbm: number;
  measuredTrunkMeters: number | null;
  totalLinks: number;
  passCount: number;
  warnCount: number;
  failCount: number;
  avgRxDbm: number | null;
  maxExcessLossDb: number;
  capacity: FiberCableCoreCount;
  usedCores: number;
  conflictCount: number;
  coreSlots: PonCoreSlotAudit[];
}

export interface CableInfrastructureAuditReport {
  wavelengthNm: AuditWavelengthNm;
  auditedAtIso: string;
  links: AuditedCableLink[];
  ponSummaries: PonTrunkAuditSummary[];
  conflicts: CoreConflictDetail[];
  kpis: {
    totalLinks: number;
    passCount: number;
    warnCount: number;
    failCount: number;
    coreConflictCount: number;
    unmappedRouteCount: number;
    distanceMismatchCount: number;
    avgExcessLossDb: number;
    avgRxDbm: number | null;
  };
}

export interface CableAuditSignoffRecord {
  id: string;
  onuId: string;
  onuName: string;
  mac: string;
  ponPortId: string;
  wavelengthNm: AuditWavelengthNm;
  verdict: AuditVerdict;
  measuredRxDbm: number | null;
  expectedRxDbm: number;
  excessLossDb: number;
  distanceKm: number;
  faultCategory: string;
  auditorName: string;
  notes: string;
  auditedAtIso: string;
  dispatchedTicket?: boolean;
}

export const CABLE_AUDIT_RECORDS_STORAGE_KEY = 'olt_cable_audit_records_v1';

export const WAVELENGTH_ATTENUATION_DB_KM: Record<AuditWavelengthNm, number> = {
  '1490': 0.25,
  '1310': 0.35,
  '1550': 0.2,
};

export interface AuditOptions {
  wavelengthNm?: AuditWavelengthNm;
  connectorCount?: number;
  thresholds?: PonThresholdConfig;
  manualOverride?: {
    oltTxDbm?: number;
    distanceMeters?: number;
    splitterRatio?: string;
    tjCount?: number;
    connectorCount?: number;
    actualRxDbm?: number | null;
  };
}

function deterministicJitter(seedKey: string, step: number): number {
  let h = 23 + step * 17;
  for (let i = 0; i < seedKey.length; i++) {
    h = (h * 31 + seedKey.charCodeAt(i)) % 997;
  }
  return ((h % 100) / 100 - 0.5) * 0.28;
}

function buildOtdrTracePoints(
  totalDistanceKm: number,
  events: OtdrEvent[],
  attenuationPerKm: number,
  isBrokenOrLos: boolean,
  seedKey: string
): OtdrTracePoint[] {
  const safeSpanKm = Math.max(0.4, totalDistanceKm);
  const maxPlotKm = +(safeSpanKm * 1.18).toFixed(3);
  const sampleCount = 90;
  const points: OtdrTracePoint[] = [];

  const nonLaunchEvents = events.filter((e) => e.index > 0);
  const endEvent = events[events.length - 1];
  const endDistKm = endEvent ? endEvent.distanceKm : safeSpanKm;

  for (let i = 0; i <= sampleCount; i++) {
    const distKm = +((i / sampleCount) * maxPlotKm).toFixed(3);
    const distM = Math.round(distKm * 1000);

    // Compute expected baseline (ideal G.652D fiber + normal splitters/connectors)
    let expectedDrop = distKm * attenuationPerKm + 0.3;
    for (const ev of nonLaunchEvents) {
      if (distKm >= ev.distanceKm && ev.type !== 'End' && ev.type !== 'Break') {
        const nominalLoss = ev.type === 'Splitter' ? ev.eventLossDb : ev.type === 'Connector' ? 0.3 : 0.1;
        expectedDrop += nominalLoss;
      }
    }
    const expectedDb = +Math.max(-58, -expectedDrop).toFixed(2);

    if (distKm > endDistKm + 0.025) {
      // Post-end noise floor (-52 to -59 dB) like real OTDR hardware trace
      const noise = Math.abs(deterministicJitter(`${seedKey}-nf`, i)) * 12;
      const floorDb = +(-52.5 - noise).toFixed(2);
      points.push({
        distanceKm: distKm,
        distanceMeters: distM,
        db: Math.max(-59.5, floorDb),
        expectedDb: distKm > safeSpanKm + 0.04 ? -56 : expectedDb,
      });
      continue;
    }

    // Active backscatter trace with event step-downs + Fresnel reflection spikes
    let actualDrop = distKm * attenuationPerKm + 0.3;
    let spikeDb = 0;
    let eventLabel: string | undefined;

    for (const ev of nonLaunchEvents) {
      const delta = distKm - ev.distanceKm;
      if (Math.abs(delta) <= maxPlotKm / sampleCount) {
        eventLabel = `${ev.index}-${ev.type}`;
        if (ev.type === 'Connector' || ev.type === 'End' || ev.type === 'Break') {
          spikeDb = ev.type === 'Break' ? 5.8 : ev.status !== 'PASS' ? 4.4 : 2.6;
        }
      }
      if (distKm >= ev.distanceKm) {
        if (ev.type === 'End' || ev.type === 'Break') {
          actualDrop += isBrokenOrLos ? 24 : 18;
        } else {
          actualDrop += ev.eventLossDb;
        }
      }
    }

    const jitter = deterministicJitter(seedKey, i) * 0.45;
    const rawDb = -actualDrop + spikeDb + jitter;
    const clampedDb = +Math.max(-59, Math.min(2, rawDb)).toFixed(2);

    points.push({
      distanceKm: distKm,
      distanceMeters: distM,
      db: clampedDb,
      expectedDb,
      ...(eventLabel ? { eventLabel } : {}),
    });
  }

  return points;
}

export function auditOnuCableLink(
  onu: OnuDevice,
  ponPort: OltPort | null,
  customer: CustomerProfile | null,
  traceNumber: number,
  options: AuditOptions = {}
): AuditedCableLink {
  const wavelengthNm: AuditWavelengthNm = options.wavelengthNm || '1490';
  const attenuationDbPerKm = WAVELENGTH_ATTENUATION_DB_KM[wavelengthNm];
  const ov = options.manualOverride;

  const oltTxDbm = +(ov?.oltTxDbm ?? ponPort?.txPowerDbm ?? 5.2).toFixed(2);
  const distanceMeters = Math.max(
    50,
    Math.round(ov?.distanceMeters ?? Math.max(0.05, onu.distanceKm || 0.25) * 1000)
  );
  const distanceKm = +(distanceMeters / 1000).toFixed(3);
  const splitterRatio = ov?.splitterRatio ?? onu.splitterRatio ?? '1:8';
  const splitterLossDb = SPLITTER_LOSS_DB[splitterRatio] ?? 10.5;
  const tjCount = Math.max(1, Math.min(24, Math.round(ov?.tjCount ?? (onu.tjCount || 2))));
  const connectorCount = Math.max(1, Math.min(8, Math.round(ov?.connectorCount ?? options.connectorCount ?? 2)));

  const effectiveOnu: OnuDevice = ov
    ? {
        ...onu,
        distanceKm,
        splitterRatio,
        tjCount,
        rxPowerDbm: ov.actualRxDbm !== undefined ? ov.actualRxDbm : onu.rxPowerDbm,
      }
    : onu;

  const cableTrace = buildCustomerOpticalCableTrace(effectiveOnu, ponPort, customer);

  // ITU-T G.652D Link Budget Calculation
  const fiberLossDb = +(distanceKm * attenuationDbPerKm).toFixed(2);
  const spliceLossDb = +(tjCount * 0.1).toFixed(2);
  const connectorLossDb = +(connectorCount * 0.3).toFixed(2);
  const totalExpectedLossDb = +(fiberLossDb + splitterLossDb + spliceLossDb + connectorLossDb).toFixed(2);
  const expectedRxDbm = +(oltTxDbm - totalExpectedLossDb).toFixed(2);

  const actualRxDbm =
    ov?.actualRxDbm !== undefined
      ? ov.actualRxDbm
      : onu.rxPowerDbm !== null && Number.isFinite(onu.rxPowerDbm)
      ? +onu.rxPowerDbm.toFixed(2)
      : null;

  const isLosOrCut = onu.status === 'LOS' || onu.status === 'Offline' || actualRxDbm === null || actualRxDbm < -32;
  const effectiveRxForLoss = actualRxDbm ?? -38.0;
  const actualTotalLossDb = +(oltTxDbm - effectiveRxForLoss).toFixed(2);
  const excessLossDb =
    actualRxDbm !== null ? +Math.max(0, expectedRxDbm - actualRxDbm).toFixed(2) : +(totalExpectedLossDb + 12.5).toFixed(2);

  const ponThreshold = options.thresholds
    ? getEffectivePonThreshold(options.thresholds, onu.ponPortId)
    : { minRxDbm: -27, maxRxDbm: -8, maxMbps: 1000 };

  const linkMarginDb =
    actualRxDbm !== null ? +(actualRxDbm - ponThreshold.minRxDbm).toFixed(2) : -10.0;

  const lastHopDist = cableTrace.hops[cableTrace.hops.length - 1]?.distanceMeters ?? distanceMeters;
  const documentedDistanceMeters = Math.max(50, lastHopDist);
  const distanceMismatchMeters = Math.abs(distanceMeters - documentedDistanceMeters);

  // Build OTDR Events (Launch + Hops/Splitter/Connectors + End/Break)
  const events: OtdrEvent[] = [
    {
      index: 0,
      type: 'Launch',
      label: `OLT ${onu.ponPortId} Launch (SC/APC)`,
      distanceKm: 0,
      distanceMeters: 0,
      eventLossDb: 0.3,
      reflectanceDb: -48.5,
      cumulativeDb: -0.3,
      status: 'PASS',
      noteEn: `OLT SFP port launch at +${oltTxDbm} dBm (${wavelengthNm} nm)`,
      noteBn: `OLT SFP পোর্ট থেকে +${oltTxDbm} dBm আউটপুট (${wavelengthNm} nm)`,
    },
  ];

  const hops = cableTrace.hops;
  const splitterHopIdx = Math.max(0, Math.min(hops.length - 1, Math.floor(hops.length * 0.5)));
  let cumLoss = 0.3;

  // Estimate where extra attenuation happens if excessLossDb > 1.2
  const problemHopIdx = isLosOrCut
    ? Math.max(0, hops.length - 1)
    : excessLossDb > 3.0 && hops.length >= 2
    ? Math.floor(hops.length / 2)
    : hops.length - 1;

  let faultDistanceKm: number | null = null;

  hops.forEach((hop, idx) => {
    const hopDistM = Math.min(distanceMeters - 15, Math.max(40, hop.distanceMeters || Math.round(((idx + 1) / (hops.length + 0.35)) * distanceMeters)));
    const hopDistKm = +(hopDistM / 1000).toFixed(3);
    const prevDistKm = idx === 0 ? 0 : events[events.length - 1].distanceKm;
    const spanKm = Math.max(0.02, hopDistKm - prevDistKm);

    const isSplitterHere = idx === splitterHopIdx && splitterLossDb > 0;
    const isFaultHere = idx === problemHopIdx && (isLosOrCut || excessLossDb > 1.5);

    let evLoss = +(0.1 + (isSplitterHere ? splitterLossDb : 0)).toFixed(2);
    let evType: OtdrEvent['type'] = isSplitterHere ? 'Splitter' : idx === hops.length - 1 ? 'Connector' : 'Splice';
    let evStatus: AuditVerdict = 'PASS';
    let refl: number | null = evType === 'Connector' ? -44.0 : -56.0;
    let noteEn = isSplitterHere
      ? `${splitterRatio} optical splitter insertion (${splitterLossDb} dB)`
      : `Fusion splice clean at ${hop.tjBoxName}`;
    let noteBn = isSplitterHere
      ? `${splitterRatio} স্প্লিটার লস (${splitterLossDb} dB)`
      : `${hop.tjBoxName}-এ ফিউশন স্প্লাইস স্বাভাবিক`;

    if (isLosOrCut && idx === problemHopIdx) {
      evType = 'Break';
      evLoss = +Math.max(12.0, excessLossDb).toFixed(2);
      evStatus = 'FAIL';
      refl = -14.2;
      faultDistanceKm = hopDistKm;
      noteEn = `High-reflectance fiber break / open connector near ${hop.tjBoxName} (${hopDistKm} km)`;
      noteBn = `${hop.tjBoxName} (${hopDistKm} km) পয়েন্টে ফাইবার কাটা বা সংযোগ বিচ্ছিন্ন`;
    } else if (isFaultHere && excessLossDb > 3.0) {
      evLoss = +(evLoss + excessLossDb * 0.72).toFixed(2);
      evStatus = 'FAIL';
      refl = evType === 'Connector' ? -29.5 : -41.0;
      faultDistanceKm = hopDistKm;
      noteEn = `Excessive splice/bend loss (+${(excessLossDb * 0.72).toFixed(2)} dB) at ${hop.tjBoxName}`;
      noteBn = `${hop.tjBoxName}-এ অতিরিক্ত স্প্লাইস/বেন্ড লস (+${(excessLossDb * 0.72).toFixed(2)} dB)`;
    } else if (isFaultHere && excessLossDb > 1.5) {
      evLoss = +(evLoss + excessLossDb * 0.65).toFixed(2);
      evStatus = 'WARN';
      refl = -35.8;
      faultDistanceKm = hopDistKm;
      noteEn = `Moderate attenuation (+${(excessLossDb * 0.65).toFixed(2)} dB) — check macro-bend or SC ferrule`;
      noteBn = `মাঝারি অতিরিক্ত লস (+${(excessLossDb * 0.65).toFixed(2)} dB) — কানেক্টর/বেন্ড চেক করুন`;
    }

    cumLoss = +(cumLoss + spanKm * attenuationDbPerKm + evLoss).toFixed(2);

    events.push({
      index: idx + 1,
      type: evType,
      label: isSplitterHere
        ? `Splitter ${splitterRatio} · ${hop.tjBoxName.split('(')[0].trim()}`
        : `${hop.tjBoxName.split('(')[0].trim()} (#${hop.fromCoreNumber}→#${hop.toCoreNumber})`,
      distanceKm: hopDistKm,
      distanceMeters: hopDistM,
      eventLossDb: evLoss,
      reflectanceDb: refl,
      cumulativeDb: -cumLoss,
      status: evStatus,
      noteEn,
      noteBn,
    });
  });

  // Final End / ONU termination event
  const endDistKm = isLosOrCut && faultDistanceKm !== null ? faultDistanceKm : distanceKm;
  const endDistM = Math.round(endDistKm * 1000);
  const finalCumLoss = isLosOrCut ? actualTotalLossDb : +(cumLoss + 0.3).toFixed(2);

  events.push({
    index: events.length,
    type: isLosOrCut ? 'Break' : 'End',
    label: isLosOrCut ? `Open / Fiber Cut (${onu.name})` : `End · ONU SC/APC (${onu.mac.slice(-5)})`,
    distanceKm: endDistKm,
    distanceMeters: endDistM,
    eventLossDb: 0.3,
    reflectanceDb: isLosOrCut ? -14.2 : -46.8,
    cumulativeDb: -finalCumLoss,
    status: isLosOrCut ? 'FAIL' : actualRxDbm !== null && actualRxDbm < ponThreshold.minRxDbm ? 'FAIL' : 'PASS',
    noteEn: isLosOrCut
      ? `Signal terminates early at ${endDistKm} km (LOS)`
      : `Clean ONU SC/APC termination at ${endDistKm} km`,
    noteBn: isLosOrCut
      ? `${endDistKm} km-এ সিগন্যাল বিচ্ছিন্ন (LOS)`
      : `${endDistKm} km-এ ONU প্রান্তে পরিষ্কার টার্মিনেশন`,
  });

  // Determine overall verdict & diagnosis
  let verdict: AuditVerdict = 'PASS';
  let faultCategory: AuditedCableLink['faultCategory'] = 'Optimal';
  let diagnosisEn = `Link passes ITU-T G.652D budget with ${linkMarginDb >= 0 ? `+${linkMarginDb}` : linkMarginDb} dB margin.`;
  let diagnosisBn = `ফাইবার লিংক স্ট্যান্ডার্ড অনুযায়ী ঠিক আছে (মার্জিন ${linkMarginDb >= 0 ? `+${linkMarginDb}` : linkMarginDb} dB)।`;
  let recommendedActionEn = 'No field intervention needed. Baseline verified.';
  let recommendedActionBn = 'ক্যাবল ও জয়েন্ট ভালো আছে। আপাতত কোনো ফিল্ড কাজ প্রয়োজন নেই।';

  if (onu.status === 'LOS' || onu.status === 'Offline' || actualRxDbm === null) {
    verdict = 'FAIL';
    faultCategory = 'Fiber Cut / LOS';
    const cutM = Math.round((faultDistanceKm ?? distanceKm) * 1000);
    diagnosisEn = `Optical LOS — no return power detected. Suspected break or open SC/APC around ${cutM}m.`;
    diagnosisBn = `অপটিক্যাল সিগন্যাল বিচ্ছিন্ন (LOS)। আনুমানিক ${cutM} মিটার দূরত্বে ফাইবার কাটা বা প্যাচ কর্ড খোলা।`;
    recommendedActionEn = `Run VFL/OTDR from ${cableTrace.feederTjName} toward drop terminal (${cutM}m).`;
    recommendedActionBn = `${cableTrace.feederTjName} থেকে ড্রপ কেবল (${cutM}m) পর্যন্ত VFL বা OTDR দিয়ে চেক করুন।`;
  } else if (actualRxDbm < ponThreshold.minRxDbm || excessLossDb >= 4.0) {
    verdict = 'FAIL';
    faultCategory = 'Critical High Loss';
    diagnosisEn = `Rx ${actualRxDbm} dBm is below ${ponThreshold.minRxDbm} dBm threshold (${excessLossDb} dB excess attenuation).`;
    diagnosisBn = `Rx পাওয়ার ${actualRxDbm} dBm (ন্যূনতম সীমা ${ponThreshold.minRxDbm} dBm-এর নিচে) এবং ${excessLossDb} dB অতিরিক্ত লস!`;
    recommendedActionEn = `Re-splice at ${cableTrace.feederTjName} and inspect cable for tight bends or water ingress.`;
    recommendedActionBn = `${cableTrace.feederTjName}-এ রিস্প্লাইস করুন এবং ক্যাবলে ভাঁজ বা পানি ঢুকেছে কিনা দেখুন।`;
  } else if (actualRxDbm > ponThreshold.maxRxDbm) {
    verdict = 'WARN';
    faultCategory = 'High Power Overload';
    diagnosisEn = `Optical Rx (${actualRxDbm} dBm) exceeds high-power limit (${ponThreshold.maxRxDbm} dBm).`;
    diagnosisBn = `অতিরিক্ত হাই পাওয়ার (${actualRxDbm} dBm > ${ponThreshold.maxRxDbm} dBm) — ONU অপটিকস ক্ষতিগ্রস্ত হতে পারে।`;
    recommendedActionEn = `Insert a higher split ratio or optical attenuator before ONU.`;
    recommendedActionBn = `ONU-এর আগে বড় স্প্লিটার বা অপটিক্যাল অ্যাটেনুয়েটর ব্যবহার করুন।`;
  } else if (onu.status === 'Dying Gasp') {
    verdict = 'WARN';
    faultCategory = 'Dying Gasp (Power)';
    diagnosisEn = `Cable continuity intact (${actualRxDbm} dBm), but ONU reported power loss (Dying Gasp).`;
    diagnosisBn = `ফাইবার লাইন অক্ষত (${actualRxDbm} dBm), তবে গ্রাহকের ONU-তে বিদ্যুৎ সংযোগ বন্ধ রয়েছে।`;
    recommendedActionEn = `Confirm customer 12V adapter / AC power before dispatching fiber team.`;
    recommendedActionBn = 'ফাইবার টিম পাঠানোর আগে গ্রাহকের বাসার বিদ্যুৎ ও অ্যাডাপ্টার যাচাই করুন।';
  } else if (excessLossDb > 1.5) {
    verdict = 'WARN';
    faultCategory = 'Macro-Bend / Dirty Connector';
    diagnosisEn = `Excess loss of +${excessLossDb} dB over expected ${expectedRxDbm} dBm budget.`;
    diagnosisBn = `হিসাবের তুলনায় +${excessLossDb} dB অতিরিক্ত লস (প্রত্যাশিত ${expectedRxDbm} dBm, প্রাপ্ত ${actualRxDbm} dBm)।`;
    recommendedActionEn = `Clean SC/APC patch cords with alcohol swab and inspect TJ bend radius (>=30mm).`;
    recommendedActionBn = 'প্যাচ কর্ড পরিষ্কার করুন এবং TJ বক্সে ফাইবার বেন্ডিং রেডিয়াস (>=৩০মিমি) ঠিক করুন।';
  } else if (onu.crcErrors > 5 || onu.packetLossPct > 1) {
    verdict = 'WARN';
    faultCategory = 'CRC / Packet Loss';
    diagnosisEn = `Optical power nominal (${actualRxDbm} dBm), but ${onu.crcErrors} CRC errors & ${onu.packetLossPct}% packet loss.`;
    diagnosisBn = `অপটিক্যাল পাওয়ার স্বাভাবিক (${actualRxDbm} dBm), কিন্তু ${onu.crcErrors} CRC এরর ও ${onu.packetLossPct}% প্যাকেট লস আছে।`;
    recommendedActionEn = `Replace suspect patch cord or re-seat ONU SC connector.`;
    recommendedActionBn = 'গ্রাহকের ড্রপ প্যাচ কর্ড ও SC কানেক্টর বদলে পরীক্ষা করুন।';
  }

  const tracePoints = buildOtdrTracePoints(
    distanceKm,
    events,
    attenuationDbPerKm,
    isLosOrCut,
    `${onu.id}-${wavelengthNm}`
  );

  return {
    id: onu.id,
    traceNumber,
    onu,
    ponPort,
    customer,
    cableTrace,
    wavelengthNm,
    attenuationDbPerKm,
    oltTxDbm,
    expectedRxDbm,
    actualRxDbm,
    totalExpectedLossDb,
    actualTotalLossDb,
    excessLossDb,
    linkMarginDb,
    distanceKm,
    distanceMeters,
    documentedDistanceMeters,
    distanceMismatchMeters,
    splitterRatio,
    splitterLossDb,
    tjCount,
    connectorCount,
    verdict,
    faultCategory,
    faultDistanceKm,
    diagnosisEn,
    diagnosisBn,
    recommendedActionEn,
    recommendedActionBn,
    needsRouteDocumentation: !cableTrace.isCustomRoute,
    hasCoreConflict: false,
    coreConflicts: [],
    events,
    tracePoints,
  };
}

export function auditCableInfrastructure(
  ports: OltPort[],
  onus: OnuDevice[],
  customers: CustomerProfile[],
  thresholds?: PonThresholdConfig,
  wavelengthNm: AuditWavelengthNm = '1490'
): CableInfrastructureAuditReport {
  const ponPorts = ports.filter((p) => p.group === 'PON');
  const sourcePorts = ponPorts.length > 0 ? ponPorts : ports;
  const portMap = new Map<string, OltPort>();
  for (const p of ports) portMap.set(p.id, p);

  const customerIndex = buildCustomerOnuIndex(onus, customers);

  const links: AuditedCableLink[] = onus.map((onu, idx) => {
    const cust = customerIndex.getCustomerForOnu(onu);
    const ponPort = portMap.get(onu.ponPortId) || null;
    return auditOnuCableLink(onu, ponPort, cust, idx + 1, {
      wavelengthNm,
      thresholds,
    });
  });

  // Detect TIA-598 core conflicts across Drop/TJ, Splitter, OLT Trunk, and intermediate TJ hops
  const conflicts: CoreConflictDetail[] = [];
  const seenConflictIds = new Set<string>();

  const dedupeBucketByOnu = (bucket: AuditedCableLink[]): AuditedCableLink[] => {
    const map = new Map<string, AuditedCableLink>();
    for (const l of bucket) {
      if (!map.has(l.onu.id)) map.set(l.onu.id, l);
    }
    return Array.from(map.values());
  };

  const countDistinctCustomers = (bucket: AuditedCableLink[]): number => {
    const ids = new Set<string>();
    for (const l of bucket) {
      ids.add(l.customer?.id || l.onu.id);
    }
    return ids.size;
  };

  const buildAffectedMeta = (bucket: AuditedCableLink[]) => ({
    affectedOnuIds: bucket.map((l) => l.onu.id),
    affectedLabels: bucket.map((l) => `${l.customer?.fullName || l.onu.name} (${l.onu.mac})`),
    affectedCustomers: bucket.map((l) => ({
      onuId: l.onu.id,
      customerName: l.customer?.fullName || l.onu.name,
      mac: l.onu.mac,
    })),
  });

  const pushConflict = (detail: CoreConflictDetail) => {
    if (seenConflictIds.has(detail.id)) return;
    seenConflictIds.add(detail.id);
    conflicts.push(detail);
  };

  // Rule A: Drop / TJ Core Conflict (explicit custom-mapped routes sharing the same PON + TJ + Drop Core)
  const dropCoreBuckets = new Map<string, AuditedCableLink[]>();
  for (const link of links) {
    if (!link.cableTrace.isCustomRoute) continue;
    const tjKey = link.cableTrace.feederTjName.trim().toLowerCase();
    const coreKey = `${link.onu.ponPortId}::${tjKey}::${link.cableTrace.dropCoreNumber}`;
    const existing = dropCoreBuckets.get(coreKey) || [];
    existing.push(link);
    dropCoreBuckets.set(coreKey, existing);
  }

  dropCoreBuckets.forEach((rawBucket) => {
    const bucket = dedupeBucketByOnu(rawBucket);
    if (bucket.length < 2 || countDistinctCustomers(bucket) < 2) return;
    const first = bucket[0];
    const color = getFiberColor(first.cableTrace.dropCoreNumber);
    const meta = buildAffectedMeta(bucket);
    pushConflict({
      id: `conflict-drop-${first.onu.ponPortId}-${first.cableTrace.dropCoreNumber}-${first.cableTrace.feederTjName.trim().toLowerCase()}`,
      ponPortId: first.onu.ponPortId,
      scope: 'Drop / TJ Core',
      tjBoxName: first.cableTrace.feederTjName,
      coreNumber: first.cableTrace.dropCoreNumber,
      color,
      ...meta,
      severity: 'FAIL',
      reasonEn: `${bucket.length} customers are assigned to the same drop core #${color.number} (${color.nameEn}) at ${first.cableTrace.feederTjName}.`,
      reasonBn: `${first.cableTrace.feederTjName}-এ ${bucket.length} জন গ্রাহক একই ড্রপ কোর #${color.number} (${color.nameBn}) ব্যবহার করছেন।`,
    });
  });

  // Rule B: Splitter Core Conflict (any two customers assigned to the exact same splitter port core)
  const splitterCoreBuckets = new Map<string, AuditedCableLink[]>();
  for (const link of links) {
    const spCore = link.onu.fiberRoute?.splitterCoreNumber;
    if (!spCore || spCore <= 0) continue;
    const spIdentity = (
      link.onu.fiberRoute?.splitterId ||
      link.onu.fiberRoute?.splitterName ||
      link.cableTrace.feederTjName
    )
      .trim()
      .toLowerCase();
    const key = `${link.onu.ponPortId}::${spIdentity}::${spCore}`;
    const existing = splitterCoreBuckets.get(key) || [];
    existing.push(link);
    splitterCoreBuckets.set(key, existing);
  }

  splitterCoreBuckets.forEach((rawBucket) => {
    const bucket = dedupeBucketByOnu(rawBucket);
    if (bucket.length < 2 || countDistinctCustomers(bucket) < 2) return;
    const first = bucket[0];
    const spCore = first.onu.fiberRoute?.splitterCoreNumber || first.cableTrace.dropCoreNumber;
    const color = getFiberColor(spCore);
    const spLabel =
      first.onu.fiberRoute?.splitterName || first.cableTrace.feederTjName;
    const meta = buildAffectedMeta(bucket);
    pushConflict({
      id: `conflict-splitter-${first.onu.ponPortId}-${spCore}-${spLabel.trim().toLowerCase()}`,
      ponPortId: first.onu.ponPortId,
      scope: 'Splitter Core',
      tjBoxName: spLabel,
      coreNumber: spCore,
      color,
      ...meta,
      severity: 'FAIL',
      reasonEn: `${bucket.length} customers share Splitter output core #${color.number} (${color.nameEn}) on ${spLabel}.`,
      reasonBn: `${spLabel}-এ ${bucket.length} জন গ্রাহক একই স্প্লিটার কোর #${color.number} (${color.nameBn}) শেয়ার করছেন।`,
    });
  });

  // Rule C: OLT Trunk Core Conflict
  // C1: Un-split / 1:1 direct OLT trunk core shared by 2+ customers
  // C2: Custom-mapped routes sharing an OLT trunk core toward different TJs/splitters without a shared splitter
  const oltCoreBuckets = new Map<string, AuditedCableLink[]>();
  for (const link of links) {
    const key = `${link.onu.ponPortId}::${link.cableTrace.oltCoreNumber}`;
    const existing = oltCoreBuckets.get(key) || [];
    existing.push(link);
    oltCoreBuckets.set(key, existing);
  }

  oltCoreBuckets.forEach((rawBucket) => {
    const bucket = dedupeBucketByOnu(rawBucket);
    if (bucket.length < 2 || countDistinctCustomers(bucket) < 2) return;
    const first = bucket[0];
    const oltCoreNum = first.cableTrace.oltCoreNumber;
    const color = getFiberColor(oltCoreNum);

    const hasUnsplitLink = bucket.some(
      (l) => l.splitterRatio === 'None' || l.splitterRatio === '1:1'
    );
    if (hasUnsplitLink) {
      const meta = buildAffectedMeta(bucket);
      pushConflict({
        id: `conflict-olt-unsplit-${first.onu.ponPortId}-${oltCoreNum}`,
        ponPortId: first.onu.ponPortId,
        scope: 'OLT Trunk Core',
        tjBoxName: `OLT ${first.onu.ponPortId} Trunk (Direct / Un-split)`,
        coreNumber: oltCoreNum,
        color,
        ...meta,
        severity: 'FAIL',
        reasonEn: `${bucket.length} customers share un-split OLT trunk core #${color.number} (${color.nameEn}) on ${first.onu.ponPortId}.`,
        reasonBn: `${first.onu.ponPortId}-এ স্প্লিটার ছাড়া সরাসরি OLT ট্রাংক কোর #${color.number} (${color.nameBn}) ${bucket.length} জন গ্রাহক ব্যবহার করছেন।`,
      });
      return;
    }

    const customBucket = bucket.filter((l) => l.cableTrace.isCustomRoute);
    if (customBucket.length >= 2 && countDistinctCustomers(customBucket) >= 2) {
      const splitterKeys = new Set(
        customBucket.map((l) =>
          (
            l.onu.fiberRoute?.splitterId ||
            l.onu.fiberRoute?.splitterName ||
            `tj:${l.cableTrace.feederTjName}`
          )
            .trim()
            .toLowerCase()
        )
      );
      if (splitterKeys.size > 1) {
        const meta = buildAffectedMeta(customBucket);
        pushConflict({
          id: `conflict-olt-trunk-${first.onu.ponPortId}-${oltCoreNum}`,
          ponPortId: first.onu.ponPortId,
          scope: 'OLT Trunk Core',
          tjBoxName: `OLT ${first.onu.ponPortId} Feeder Trunk`,
          coreNumber: oltCoreNum,
          color,
          ...meta,
          severity: 'FAIL',
          reasonEn: `${customBucket.length} custom-mapped customers on ${first.onu.ponPortId} use OLT trunk core #${color.number} (${color.nameEn}) across separate feeders/splitters.`,
          reasonBn: `${first.onu.ponPortId}-এর OLT ট্রাংক কোর #${color.number} (${color.nameBn}) ভিন্ন ভিন্ন ফিডার/স্প্লিটারে ${customBucket.length} জন কাস্টম-ম্যাপড গ্রাহকে বরাদ্দ রয়েছে।`,
        });
      }
    }
  });

  // Rule D: Intermediate TJ Hop Core Conflict (custom routes traversing same intermediate TJ outgoing core without splitter)
  const hopBuckets = new Map<string, AuditedCableLink[]>();
  for (const link of links) {
    if (!link.cableTrace.isCustomRoute || link.cableTrace.hops.length < 2) continue;
    link.cableTrace.hops.forEach((hop, idx) => {
      if (idx >= link.cableTrace.hops.length - 1 || hop.splitterApplied) return;
      const tjKey = hop.tjBoxName.trim().toLowerCase();
      const key = `${link.onu.ponPortId}::${tjKey}::${hop.toCoreNumber}`;
      const existing = hopBuckets.get(key) || [];
      existing.push(link);
      hopBuckets.set(key, existing);
    });
  }

  hopBuckets.forEach((rawBucket, key) => {
    const bucket = dedupeBucketByOnu(rawBucket);
    if (bucket.length < 2 || countDistinctCustomers(bucket) < 2) return;
    const destinations = new Set(
      bucket.map(
        (l) => `${l.cableTrace.feederTjName.trim().toLowerCase()}::${l.cableTrace.dropCoreNumber}`
      )
    );
    if (destinations.size < 2) return;
    const [, tjKey, coreStr] = key.split('::');
    const coreNum = Number(coreStr) || 1;
    const first = bucket[0];
    const matchingHop = first.cableTrace.hops.find(
      (h) => h.tjBoxName.trim().toLowerCase() === tjKey && h.toCoreNumber === coreNum
    );
    const color = getFiberColor(coreNum);
    const meta = buildAffectedMeta(bucket);
    pushConflict({
      id: `conflict-hop-${first.onu.ponPortId}-${coreNum}-${tjKey}`,
      ponPortId: first.onu.ponPortId,
      scope: 'TJ Hop Core',
      tjBoxName: matchingHop?.tjBoxName || first.cableTrace.feederTjName,
      coreNumber: coreNum,
      color,
      ...meta,
      severity: 'WARN',
      reasonEn: `${bucket.length} customer paths exit ${matchingHop?.tjBoxName || tjKey} on the same hop core #${color.number} (${color.nameEn}) without a splitter.`,
      reasonBn: `স্প্লিটার ছাড়াই ${matchingHop?.tjBoxName || tjKey}-এর আউটগোয়িং কোর #${color.number} (${color.nameBn}) ${bucket.length}টি গ্রাহক রুটে ব্যবহার হচ্ছে।`,
    });
  });

  // Propagate detected core conflicts onto individual AuditedCableLink objects
  const conflictsByOnuId = new Map<string, CoreConflictDetail[]>();
  for (const conflict of conflicts) {
    for (const onuId of conflict.affectedOnuIds) {
      const list = conflictsByOnuId.get(onuId) || [];
      list.push(conflict);
      conflictsByOnuId.set(onuId, list);
    }
  }

  for (let i = 0; i < links.length; i++) {
    const link = links[i];
    const onuConflicts = conflictsByOnuId.get(link.onu.id);
    if (!onuConflicts || onuConflicts.length === 0) continue;

    const hasFailConflict = onuConflicts.some((c) => c.severity === 'FAIL');
    const peerNames = Array.from(
      new Set(
        onuConflicts.flatMap((c) =>
          c.affectedCustomers
            .filter((ac) => ac.onuId !== link.onu.id)
            .map((ac) => ac.customerName)
        )
      )
    );
    const peerLabel = peerNames.slice(0, 3).join(', ') + (peerNames.length > 3 ? ` +${peerNames.length - 3}` : '');
    const conflictSummaryEn = onuConflicts.map((c) => `${c.scope} #${c.coreNumber} (${c.tjBoxName})`).join('; ');
    const conflictSummaryBn = onuConflicts.map((c) => `${c.scope} #${c.coreNumber} (${c.tjBoxName})`).join('; ');

    const nextVerdict: AuditVerdict =
      link.verdict === 'FAIL' || hasFailConflict
        ? 'FAIL'
        : link.verdict === 'WARN'
        ? 'WARN'
        : 'WARN';

    const nextCategory: AuditedCableLink['faultCategory'] =
      link.faultCategory === 'Optimal' ? 'Duplicate Core Conflict' : link.faultCategory;

    const nextDiagnosisEn =
      link.faultCategory === 'Optimal'
        ? `Duplicate fiber core conflict (${conflictSummaryEn})${peerLabel ? ` shared with ${peerLabel}` : ''}.`
        : `${link.diagnosisEn} [Core Conflict: ${conflictSummaryEn}${peerLabel ? ` with ${peerLabel}` : ''}]`;

    const nextDiagnosisBn =
      link.faultCategory === 'Optimal'
        ? `ডুপ্লিকেট ফাইবার কোর কনফ্লিক্ট (${conflictSummaryBn})${peerLabel ? ` — একই কোরে: ${peerLabel}` : ''}।`
        : `${link.diagnosisBn} [কোর কনফ্লিক্ট: ${conflictSummaryBn}${peerLabel ? ` (${peerLabel})` : ''}]`;

    const conflictActionEn = `Reassign one customer to an available free core in TJ & Route Editor (${conflictSummaryEn}).`;
    const conflictActionBn = `TJ ও রুট এডিটরে একজন গ্রাহককে খালি কোরে স্থানান্তর করুন (${conflictSummaryBn})।`;

    links[i] = {
      ...link,
      verdict: nextVerdict,
      faultCategory: nextCategory,
      diagnosisEn:
        link.faultCategory === 'Optimal' ? nextDiagnosisEn : nextDiagnosisEn,
      diagnosisBn: nextDiagnosisBn,
      recommendedActionEn:
        link.faultCategory === 'Optimal'
          ? conflictActionEn
          : `${link.recommendedActionEn} ${conflictActionEn}`,
      recommendedActionBn:
        link.faultCategory === 'Optimal'
          ? conflictActionBn
          : `${link.recommendedActionBn} ${conflictActionBn}`,
      hasCoreConflict: true,
      coreConflicts: onuConflicts,
    };
  }

  // Per-PON Trunk Summary & Core Matrix
  const ponSummaries: PonTrunkAuditSummary[] = sourcePorts.map((port) => {
    const ponLinks = links.filter((l) => l.onu.ponPortId === port.id);
    const configuredCapacity = getConfiguredPonCableCoreCount(port, port.id);
    const maxCustomCore = ponLinks.reduce(
      (acc, l) =>
        l.cableTrace.isCustomRoute
          ? Math.max(acc, l.cableTrace.oltCoreNumber, l.cableTrace.dropCoreNumber)
          : acc,
      0
    );
    const capacity: FiberCableCoreCount =
      maxCustomCore > configuredCapacity
        ? fitStandardCableCapacity(maxCustomCore)
        : configuredCapacity;

    const coreMap = new Map<number, AuditedCableLink[]>();
    for (const l of ponLinks) {
      const cNum = Math.max(1, Math.min(capacity, l.cableTrace.oltCoreNumber || 1));
      const arr = coreMap.get(cNum) || [];
      arr.push(l);
      coreMap.set(cNum, arr);
    }

    const ponConflicts = conflicts.filter((c) => c.ponPortId === port.id);
    const conflictedOnuIds = new Set(ponConflicts.flatMap((c) => c.affectedOnuIds));

    const coreSlots: PonCoreSlotAudit[] = [];
    let usedCores = 0;
    for (let num = 1; num <= capacity; num++) {
      const assignedLinks = coreMap.get(num) || [];
      if (assignedLinks.length > 0) usedCores += 1;
      const slotHasOltConflict = ponConflicts.some(
        (c) => c.scope === 'OLT Trunk Core' && c.coreNumber === num
      );
      coreSlots.push({
        coreNumber: num,
        color: getFiberColor(num),
        assignedLinks,
        hasConflict:
          slotHasOltConflict ||
          assignedLinks.some((l) => l.hasCoreConflict || conflictedOnuIds.has(l.onu.id)),
        hasFault: assignedLinks.some((l) => l.verdict !== 'PASS'),
      });
    }

    const validRx = ponLinks
      .map((l) => l.actualRxDbm)
      .filter((v): v is number => v !== null);
    const avgRxDbm =
      validRx.length > 0
        ? +(validRx.reduce((a, b) => a + b, 0) / validRx.length).toFixed(2)
        : null;
    const maxExcessLossDb =
      ponLinks.length > 0
        ? +Math.max(...ponLinks.map((l) => l.excessLossDb)).toFixed(2)
        : 0;

    return {
      ponPortId: port.id,
      label: port.label,
      slotPort: port.slotPort,
      txPowerDbm: port.txPowerDbm ?? 5.2,
      measuredTrunkMeters: port.measuredCableLengthMeters ?? null,
      totalLinks: ponLinks.length,
      passCount: ponLinks.filter((l) => l.verdict === 'PASS').length,
      warnCount: ponLinks.filter((l) => l.verdict === 'WARN').length,
      failCount: ponLinks.filter((l) => l.verdict === 'FAIL').length,
      avgRxDbm,
      maxExcessLossDb,
      capacity,
      usedCores,
      conflictCount: ponConflicts.length,
      coreSlots,
    };
  });

  const validFleetRx = links
    .map((l) => l.actualRxDbm)
    .filter((v): v is number => v !== null);
  const avgRxDbm =
    validFleetRx.length > 0
      ? +(validFleetRx.reduce((a, b) => a + b, 0) / validFleetRx.length).toFixed(2)
      : null;

  const onlineExcessLosses = links
    .filter((l) => l.actualRxDbm !== null && l.onu.status === 'Online')
    .map((l) => l.excessLossDb);
  const avgExcessLossDb =
    onlineExcessLosses.length > 0
      ? +(onlineExcessLosses.reduce((a, b) => a + b, 0) / onlineExcessLosses.length).toFixed(2)
      : 0;

  return {
    wavelengthNm,
    auditedAtIso: new Date().toISOString(),
    links,
    ponSummaries,
    conflicts,
    kpis: {
      totalLinks: links.length,
      passCount: links.filter((l) => l.verdict === 'PASS').length,
      warnCount: links.filter((l) => l.verdict === 'WARN').length,
      failCount: links.filter((l) => l.verdict === 'FAIL').length,
      coreConflictCount: conflicts.length,
      unmappedRouteCount: links.filter((l) => l.needsRouteDocumentation).length,
      distanceMismatchCount: links.filter((l) => l.distanceMismatchMeters > 120).length,
      avgExcessLossDb,
      avgRxDbm,
    },
  };
}

export function loadCableAuditRecords(): CableAuditSignoffRecord[] {
  try {
    const raw = localStorage.getItem(CABLE_AUDIT_RECORDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is CableAuditSignoffRecord =>
        Boolean(r && typeof r === 'object' && typeof (r as CableAuditSignoffRecord).id === 'string')
    );
  } catch {
    return [];
  }
}

export function saveCableAuditRecords(records: CableAuditSignoffRecord[]): void {
  try {
    localStorage.setItem(CABLE_AUDIT_RECORDS_STORAGE_KEY, JSON.stringify(records.slice(0, 80)));
  } catch {
    // Ignore localStorage quota errors
  }
}
