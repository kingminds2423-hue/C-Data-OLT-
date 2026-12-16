import { OltPort } from '../types/olt';
import { OpticalGraphPoint, TjBoxTelemetry } from './opticalPath';

export interface UplinkTgHopConfig {
  id: string;
  label: string;
  location: string;
  distanceMeters: number;
  spliceLossDb?: number;
}

export interface UplinkCustomConfig {
  targetIp?: string;
  peerName?: string;
  cableLengthMeters?: number;
  /** Optional optical TX power (dBm) at the Main Company / Remote Core SFP */
  companyTxDbm?: number;
  tgHops?: UplinkTgHopConfig[];
}

export interface UplinkProbeState {
  reachable?: boolean;
  latencyMs?: number | null;
  minMs?: number | null;
  maxMs?: number | null;
  jitterMs?: number | null;
  packetLossPct?: number | null;
  checkedAt?: string;
  error?: string;
}

export type UplinkFaultType =
  | 'none'
  | 'fiber-cut-los'
  | 'high-attenuation-bend'
  | 'packet-loss-crc'
  | 'ping-timeout-unreachable'
  | 'link-down'
  | 'length-unconfigured';

export interface UplinkFaultLocalization {
  hasFault: boolean;
  severity: 'healthy' | 'warning' | 'critical' | 'unconfigured';
  faultType: UplinkFaultType;
  title: string;
  detail: string;
  estimatedFaultMeter: number | null;
  faultRangeMinM: number | null;
  faultRangeMaxM: number | null;
  distanceFromOltM: number | null;
  faultSpanLabel: string;
  excessLossDb: number | null;
}

export interface UplinkTelemetrySummary {
  port: OltPort;
  peerName: string;
  targetIp: string;
  isFiber: boolean;
  isUp: boolean;
  lengthMeters: number;
  lengthKm: number;
  lengthConfigured: boolean;
  lengthSource: 'configured' | 'olt-measured' | 'optical-estimated' | 'unset';
  estimatedOpticalLengthMeters: number | null;
  companyTxDbm: number | null;
  downloadMbps: number;
  uploadMbps: number;
  totalMbps: number;
  ratedMbps: number;
  utilizationPct: number;
  txPowerDbm: number | null;
  rxPowerDbm: number | null;
  opticalBudgetLossDb: number | null;
  expectedBudgetLossDb: number | null;
  temperatureC: number | null;
  voltageV: number | null;
  biasMa: number | null;
  pingMs: number | null;
  jitterMs: number | null;
  pingMode: 'live-probe' | 'unreachable' | 'pending' | 'down';
  pingStatus:
    | 'Reachable'
    | 'High Latency'
    | 'Packet Loss'
    | 'Cloud Unreachable'
    | 'Probing...'
    | 'Link Down';
  packetLossPct: number;
  tgBoxes: TjBoxTelemetry[];
  opticalGraphPoints: OpticalGraphPoint[];
  tgPathSummary: string;
  totalTgLossDb: number;
  avgTgLossDb: number;
  maxSingleTgLossDb: number;
  faultSpanCount: number;
  worstSpanLabel: string;
  overallHealth: 'Optimal' | 'Warning' | 'Critical' | 'Standby';
  hasCustomConfig: boolean;
  tgPowerEstimated: boolean;
  faultLocalization: UplinkFaultLocalization;
}

const UPLINK_CONFIG_STORAGE_KEY = 'olt_uplink_tg_config_v1';

export function parseUplinkRatedSpeedMbps(speedStr: string): number {
  const s = (speedStr || '').toUpperCase();
  if (s.includes('40G')) return 40000;
  if (s.includes('25G')) return 25000;
  if (s.includes('10G')) return 10000;
  if (s.includes('2.5G')) return 2500;
  if (s.includes('1.25G')) return 1250;
  const num = parseFloat(s.replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(num) || num <= 0) return 1000;
  return s.includes('G') ? num * 1000 : num;
}

export function loadUplinkConfigs(): Record<string, UplinkCustomConfig> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(UPLINK_CONFIG_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveUplinkConfig(
  portId: string,
  config: UplinkCustomConfig | null
): Record<string, UplinkCustomConfig> {
  const current = loadUplinkConfigs();
  const next = { ...current };
  if (!config) {
    delete next[portId];
  } else {
    next[portId] = config;
  }
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(UPLINK_CONFIG_STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new Event('olt-uplink-config-updated'));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

export function isUplinkPort(port: OltPort): boolean {
  return port.group === 'GE_SFP' || port.group === 'XGE' || port.group === 'GE_COPPER';
}

export function buildDefaultUplinkTgHops(
  port: OltPort,
  lengthMeters: number,
  peerName: string
): UplinkTgHopConfig[] {
  if (!Number.isFinite(lengthMeters) || lengthMeters <= 0) return [];

  const effectiveLength = Math.max(2, Math.round(lengthMeters));
  if (port.media === 'Copper') {
    return [
      {
        id: `${port.id}-tg-1`,
        label: 'TG1 (Patch Panel)',
        location: `${peerName} Patch`,
        distanceMeters: Math.max(1, Math.round(effectiveLength * 0.45)),
        spliceLossDb: 0.1,
      },
      {
        id: `${port.id}-tg-2`,
        label: `OLT ${port.label}`,
        location: 'OLT Rack RJ45',
        distanceMeters: effectiveLength,
        spliceLossDb: 0.1,
      },
    ];
  }

  if (effectiveLength <= 150) {
    return [
      {
        id: `${port.id}-tg-1`,
        label: 'TG1 (ODF Patch)',
        location: `${peerName} / Rack ODF`,
        distanceMeters: Math.max(1, Math.round(effectiveLength * 0.45)),
        spliceLossDb: 0.35,
      },
      {
        id: `${port.id}-tg-2`,
        label: `OLT ${port.label}`,
        location: 'OLT Uplink SFP Slot',
        distanceMeters: effectiveLength,
        spliceLossDb: 0.35,
      },
    ];
  }

  return [
    {
      id: `${port.id}-tg-1`,
      label: 'TG1 (Company Exit)',
      location: `${peerName} Main Splice`,
      distanceMeters: Math.max(10, Math.round(effectiveLength * 0.28)),
      spliceLossDb: 0.35,
    },
    {
      id: `${port.id}-tg-2`,
      label: 'TG2 (Trunk Joint)',
      location: 'Mid-Route Trunk TJ Box',
      distanceMeters: Math.max(20, Math.round(effectiveLength * 0.66)),
      spliceLossDb: 0.4,
    },
    {
      id: `${port.id}-tg-3`,
      label: `OLT ${port.label}`,
      location: 'OLT Server Room ODF',
      distanceMeters: effectiveLength,
      spliceLossDb: 0.35,
    },
  ];
}

export function analyzeUplinkPort(
  port: OltPort,
  probe?: UplinkProbeState | null,
  customConfig?: UplinkCustomConfig | null
): UplinkTelemetrySummary {
  const isUp = port.status === 'Up';
  const isFiber = port.media === 'Fiber' || port.group === 'GE_SFP' || port.group === 'XGE';
  const peerName =
    (customConfig?.peerName || '').trim() ||
    port.description ||
    (port.group === 'GE_SFP' || port.group === 'XGE' ? 'Main Company SFP' : 'Switch Uplink');
  const targetIp = (customConfig?.targetIp || '').trim() || 'Core Gateway';

  const txPowerDbm =
    port.txPowerDbm !== null && Number.isFinite(port.txPowerDbm)
      ? Number(port.txPowerDbm.toFixed(2))
      : null;
  const rxPowerDbm =
    port.rxPowerDbm !== null && Number.isFinite(port.rxPowerDbm)
      ? Number(port.rxPowerDbm.toFixed(2))
      : null;
  const companyTxDbm =
    customConfig?.companyTxDbm !== undefined && Number.isFinite(customConfig.companyTxDbm)
      ? Number(customConfig.companyTxDbm.toFixed(2))
      : null;

  // Optical link budget loss: compare Company/CCR TX (or local TX reference) vs Local OLT SFP RX
  const referenceTxDbm = companyTxDbm ?? txPowerDbm;
  const rawOpticalDiff =
    isFiber &&
    referenceTxDbm !== null &&
    rxPowerDbm !== null &&
    (companyTxDbm !== null || referenceTxDbm >= rxPowerDbm)
      ? Number(Math.max(0, referenceTxDbm - rxPowerDbm).toFixed(2))
      : null;

  // Estimated optical distance from net fiber attenuation (after ~0.55 dB LC/ODF connector loss, 0.35 dB/km @ 1310nm)
  const estimatedOpticalLengthMeters =
    isFiber && isUp && rawOpticalDiff !== null && rxPowerDbm !== null && rxPowerDbm > -35
      ? Math.max(2, Math.round((Math.max(0, rawOpticalDiff - 0.55) / 0.35) * 1000))
      : null;

  const customLen =
    customConfig?.cableLengthMeters !== undefined &&
    Number.isFinite(customConfig.cableLengthMeters) &&
    customConfig.cableLengthMeters > 0
      ? Math.round(customConfig.cableLengthMeters)
      : 0;
  const portMeasuredLen =
    typeof port.measuredCableLengthMeters === 'number' &&
    Number.isFinite(port.measuredCableLengthMeters) &&
    port.measuredCableLengthMeters > 0
      ? Math.round(port.measuredCableLengthMeters)
      : 0;

  let lengthMeters = 0;
  let lengthSource: UplinkTelemetrySummary['lengthSource'] = 'unset';
  if (customLen > 0) {
    lengthMeters = customLen;
    lengthSource = 'configured';
  } else if (portMeasuredLen > 0) {
    lengthMeters = portMeasuredLen;
    lengthSource = 'olt-measured';
  } else if (estimatedOpticalLengthMeters !== null) {
    lengthMeters = estimatedOpticalLengthMeters;
    lengthSource = 'optical-estimated';
  }

  const lengthConfigured = lengthMeters > 0;
  const lengthKm = Number((lengthMeters / 1000).toFixed(3));

  // On Uplink ports: Rx = ingress downloading from Main Company into OLT; Tx = egress uploading from OLT to Main Company
  const ratedMbps = parseUplinkRatedSpeedMbps(port.speed);
  const rawDownMbps = isUp ? Math.max(0, port.rxMbps || 0) : 0;
  const rawUpMbps = isUp ? Math.max(0, port.txMbps || 0) : 0;
  const peakRawMbps = Math.max(rawDownMbps, rawUpMbps);
  const physicalScale = ratedMbps > 0 && peakRawMbps > ratedMbps ? (ratedMbps * 0.88) / peakRawMbps : 1;
  const downloadMbps = Number((rawDownMbps * physicalScale).toFixed(1));
  const uploadMbps = Number((rawUpMbps * physicalScale).toFixed(1));
  const totalMbps = Number((downloadMbps + uploadMbps).toFixed(1));
  const utilizationPct =
    ratedMbps > 0
      ? Math.min(100, Number(((Math.max(downloadMbps, uploadMbps) / ratedMbps) * 100).toFixed(1)))
      : 0;

  // Real Ping & Packet Loss diagnostics (never invent fake 1.4ms latency when probe failed)
  const counterLossPct =
    !isUp
      ? 100
      : port.packetsRx > 0 && port.dropErrors > 0
      ? Number(Math.min(100, (port.dropErrors / Math.max(200, port.packetsRx)) * 100).toFixed(2))
      : port.dropErrors > 0
      ? 0.05
      : 0;

  const packetLossPct = !isUp
    ? 100
    : probe && typeof probe.packetLossPct === 'number' && Number.isFinite(probe.packetLossPct)
    ? Math.max(counterLossPct, probe.packetLossPct)
    : probe && probe.reachable === false
    ? 100
    : counterLossPct;

  let pingMs: number | null = null;
  let jitterMs: number | null = null;
  let pingMode: UplinkTelemetrySummary['pingMode'] = 'down';
  if (!isUp) {
    pingMode = 'down';
  } else if (probe?.reachable && typeof probe.latencyMs === 'number' && probe.latencyMs > 0) {
    pingMs = Number(probe.latencyMs.toFixed(1));
    jitterMs =
      typeof probe.jitterMs === 'number' && Number.isFinite(probe.jitterMs)
        ? Number(probe.jitterMs.toFixed(1))
        : null;
    pingMode = 'live-probe';
  } else if (probe && probe.reachable === false) {
    pingMode = 'unreachable';
  } else {
    pingMode = 'pending';
  }

  const pingStatus: UplinkTelemetrySummary['pingStatus'] = !isUp
    ? 'Link Down'
    : pingMode === 'unreachable'
    ? 'Cloud Unreachable'
    : pingMode === 'pending'
    ? 'Probing...'
    : packetLossPct > 1
    ? 'Packet Loss'
    : pingMs !== null && pingMs > 25
    ? 'High Latency'
    : 'Reachable';

  // Build Main Company -> TG1 -> TG2 -> OLT SFP span segments ONLY when configured or length > 0
  const configuredHops =
    customConfig?.tgHops && customConfig.tgHops.length > 0
      ? customConfig.tgHops
      : lengthMeters > 0
      ? buildDefaultUplinkTgHops(port, lengthMeters, peerName)
      : [];

  const tgBoxes: TjBoxTelemetry[] = [];
  const tgPowerEstimated = isFiber && referenceTxDbm === null;
  const startPowerDbm = referenceTxDbm !== null ? referenceTxDbm : isFiber ? -3.0 : null;

  const opticalGraphPoints: OpticalGraphPoint[] =
    configuredHops.length > 0 && startPowerDbm !== null
      ? [
          {
            step: 0,
            label: peerName.length > 14 ? 'Company SFP' : peerName,
            distanceMeters: 0,
            powerDbm: Number(startPowerDbm.toFixed(2)),
            expectedDbm: Number(startPowerDbm.toFixed(2)),
            hopLossDb: 0,
            stageType: 'OLT',
          },
        ]
      : [];

  const expectedBaseTotal =
    configuredHops.reduce((sum, hop) => sum + (hop.spliceLossDb ?? (isFiber ? 0.35 : 0.1)), 0) +
    (isFiber ? (lengthMeters / 1000) * 0.35 : 0.2);

  const expectedBudgetLossDb =
    configuredHops.length > 0 || lengthMeters > 0
      ? Number(expectedBaseTotal.toFixed(2))
      : null;

  const extraLinkLoss =
    rawOpticalDiff !== null && isUp ? Math.max(0, rawOpticalDiff - expectedBaseTotal) : 0;

  let runningPower = startPowerDbm ?? 0;
  let runningExpected = startPowerDbm ?? 0;
  let prevDist = 0;

  let maxSingleTgLossDb = 0;
  let totalTgLossDb = 0;
  let faultSpanCount = 0;
  let worstSpanLabel = configuredHops.length > 0 ? 'Nominal' : 'Length Not Configured';

  let criticalSpanRange: {
    startM: number;
    endM: number;
    label: string;
    lossDb: number;
  } | null = null;

  configuredHops.forEach((hop, idx) => {
    const hopDist = Math.max(prevDist + 1, Math.round(hop.distanceMeters || prevDist + 1));
    const spanMeters = Math.max(1, hopDist - prevDist);
    const fiberLoss = isFiber ? (spanMeters / 1000) * 0.35 : 0.05;
    const baseSplice = hop.spliceLossDb ?? (isFiber ? 0.35 : 0.1);
    const isLast = idx === configuredHops.length - 1;
    const isMainTrunkSpan = configuredHops.length >= 3 ? idx === 1 : isLast;
    const extraHere = isMainTrunkSpan
      ? extraLinkLoss * 0.65
      : extraLinkLoss * (0.35 / Math.max(1, configuredHops.length - 1));

    const isCutHere = (!isUp || (isFiber && rxPowerDbm !== null && rxPowerDbm <= -35)) && isMainTrunkSpan;
    const hopLossDb = isCutHere
      ? Number(Math.max(14.0, fiberLoss + baseSplice + 14).toFixed(2))
      : Number((fiberLoss + baseSplice + extraHere).toFixed(2));
    const expectedHopLoss = Number((fiberLoss + baseSplice).toFixed(2));

    const inPowerDbm = startPowerDbm !== null ? Number(runningPower.toFixed(2)) : 0;
    const outPowerDbm =
      startPowerDbm !== null ? Number((inPowerDbm - hopLossDb).toFixed(2)) : 0;
    runningPower = outPowerDbm;
    runningExpected = Number((runningExpected - expectedHopLoss).toFixed(2));

    const status: TjBoxTelemetry['status'] = isCutHere
      ? 'Cut / LOS'
      : hopLossDb > 2.2 || (startPowerDbm !== null && isFiber && outPowerDbm < -24)
      ? 'High Loss'
      : 'OK';

    if (status === 'Cut / LOS' || status === 'High Loss') {
      faultSpanCount++;
    }

    totalTgLossDb += hopLossDb;
    const fromLabel =
      idx === 0 ? 'Company SFP' : configuredHops[idx - 1].label.split(' ')[0];
    const toLabel = hop.label.split(' ')[0];
    const spanLabelText = `${fromLabel} (${prevDist}m) → ${toLabel} (${hopDist}m)`;

    if (hopLossDb > maxSingleTgLossDb) {
      maxSingleTgLossDb = hopLossDb;
      worstSpanLabel = spanLabelText;
    }

    if (
      status === 'Cut / LOS' ||
      (!criticalSpanRange && status === 'High Loss') ||
      (status === 'High Loss' && criticalSpanRange && hopLossDb > criticalSpanRange.lossDb)
    ) {
      criticalSpanRange = {
        startM: prevDist,
        endM: hopDist,
        label: spanLabelText,
        lossDb: hopLossDb,
      };
    }

    tgBoxes.push({
      id: hop.id || `${port.id}-tg-${idx + 1}`,
      name: hop.label,
      location: hop.location || peerName,
      distanceMeters: hopDist,
      inPowerDbm,
      outPowerDbm,
      lossDb: hopLossDb,
      status,
      noteBn:
        status === 'Cut / LOS'
          ? `এই স্প্যানে (${prevDist}m–${hopDist}m) ফাইবার কেবল কাটা বা LOS হয়েছে!`
          : status === 'High Loss'
          ? `এই স্প্যানে (${prevDist}m–${hopDist}m) সিগন্যাল লস বা ব্যান্ডিং বেশি।`
          : 'আপলিংক ফাইবার স্প্যান ও জয়েন্ট স্বাভাবিক।',
    });

    if (startPowerDbm !== null) {
      opticalGraphPoints.push({
        step: idx + 1,
        label: toLabel,
        distanceMeters: hopDist,
        powerDbm: outPowerDbm,
        expectedDbm: runningExpected,
        hopLossDb,
        stageType: isLast ? 'ONU' : 'TJ',
      });
    }

    prevDist = hopDist;
  });

  totalTgLossDb = Number(totalTgLossDb.toFixed(2));
  const avgTgLossDb =
    tgBoxes.length > 0 ? Number((totalTgLossDb / tgBoxes.length).toFixed(2)) : 0;

  const tgPathSummary =
    tgBoxes.length > 0
      ? [peerName, ...tgBoxes.map((b) => b.name.split(' ')[0])].join(' → ')
      : isUp
      ? `${peerName} → OLT ${port.label} (Length Not Set)`
      : `Standby / ${port.status}`;

  const opticalBudgetLossDb = rawOpticalDiff;
  const excessLossDb =
    rawOpticalDiff !== null && expectedBudgetLossDb !== null
      ? Number(Math.max(0, rawOpticalDiff - expectedBudgetLossDb).toFixed(2))
      : null;

  const tempHigh = port.temperatureC !== null && port.temperatureC >= 65;
  const isOpticalLos = isFiber && rxPowerDbm !== null && rxPowerDbm <= -35;
  const rxWeak = isFiber && isUp && rxPowerDbm !== null && rxPowerDbm < -22;
  const highAttenuation =
    isFiber && isUp && ((excessLossDb !== null && excessLossDb >= 2.5) || rxWeak);

  // Fault & Fiber-Cut Distance Localization (pinpoints exact meter span from Company POP and OLT Rack)
  let faultLocalization: UplinkFaultLocalization;
  if (!isUp || isOpticalLos) {
    if (lengthMeters > 0) {
      const targetSpan = criticalSpanRange || {
        startM: Math.round(lengthMeters * 0.25),
        endM: Math.round(lengthMeters * 0.7),
        label: `Company (${Math.round(lengthMeters * 0.25)}m) → OLT (${Math.round(lengthMeters * 0.7)}m)`,
        lossDb: 15,
      };
      const estM = Math.round((targetSpan.startM + targetSpan.endM) / 2);
      const fromOltM = Math.max(0, lengthMeters - estM);
      faultLocalization = {
        hasFault: true,
        severity: 'critical',
        faultType: 'fiber-cut-los',
        title: `ফাইবার কেবল কাটা / LOS (${targetSpan.startM}m – ${targetSpan.endM}m)`,
        detail: `${port.label} লিংক ডাউন বা Optical RX নেই (${
          rxPowerDbm !== null ? `${rxPowerDbm.toFixed(2)} dBm` : 'No RX'
        })। ${targetSpan.label} অংশে প্রায় ${estM} মিটার (OLT থেকে ~${fromOltM} মিটার) দূরত্বে তার কাটা বা কানেক্টর খোলা থাকতে পারে।`,
        estimatedFaultMeter: estM,
        faultRangeMinM: targetSpan.startM,
        faultRangeMaxM: targetSpan.endM,
        distanceFromOltM: fromOltM,
        faultSpanLabel: targetSpan.label,
        excessLossDb,
      };
    } else {
      faultLocalization = {
        hasFault: true,
        severity: port.description.toLowerCase().includes('standby') ? 'unconfigured' : 'critical',
        faultType: 'link-down',
        title: `${port.label} Link Down (${port.status})`,
        detail:
          'কত মিটারের মধ্যে সমস্যা তা নির্ণয় করতে উপরে কেবল দৈর্ঘ্য (মিটার) সেট করুন।',
        estimatedFaultMeter: null,
        faultRangeMinM: null,
        faultRangeMaxM: null,
        distanceFromOltM: null,
        faultSpanLabel: 'Length Not Set',
        excessLossDb,
      };
    }
  } else if (highAttenuation) {
    const targetSpan = criticalSpanRange || {
      startM: lengthMeters > 0 ? Math.round(lengthMeters * 0.3) : 0,
      endM: lengthMeters > 0 ? Math.round(lengthMeters * 0.8) : 0,
      label:
        lengthMeters > 0
          ? `TG Span (${Math.round(lengthMeters * 0.3)}m – ${Math.round(lengthMeters * 0.8)}m)`
          : 'Trunk Fiber Span',
      lossDb: excessLossDb ?? 3,
    };
    const estM =
      lengthMeters > 0 ? Math.round((targetSpan.startM + targetSpan.endM) / 2) : null;
    const fromOltM =
      estM !== null && lengthMeters > 0 ? Math.max(0, lengthMeters - estM) : null;
    faultLocalization = {
      hasFault: true,
      severity: 'warning',
      faultType: 'high-attenuation-bend',
      title:
        estM !== null
          ? `হাই লস / তার বাঁকা (${targetSpan.startM}m – ${targetSpan.endM}m)`
          : `অতিরিক্ত Optical Loss (${rxPowerDbm !== null ? `${rxPowerDbm.toFixed(2)} dBm` : '--'})`,
      detail: `${port.label} RX পাওয়ার দুর্বল (${
        rxPowerDbm !== null ? `${rxPowerDbm.toFixed(2)} dBm` : '--'
      }${excessLossDb !== null ? `, অতিরিক্ত লস -${excessLossDb} dB` : ''})। ${
        estM !== null
          ? `${targetSpan.label} স্প্যানে (~${estM}m / OLT থেকে ~${fromOltM}m) জয়েন্ট বা ফাইবার ব্যান্ড চেক করুন।`
          : 'SFP প্যাচকর্ড বা ট্রাংক জয়েন্ট পরিষ্কার ও চেক করুন।'
      }`,
      estimatedFaultMeter: estM,
      faultRangeMinM: lengthMeters > 0 ? targetSpan.startM : null,
      faultRangeMaxM: lengthMeters > 0 ? targetSpan.endM : null,
      distanceFromOltM: fromOltM,
      faultSpanLabel: targetSpan.label,
      excessLossDb,
    };
  } else if (port.crcErrors > 5 || packetLossPct >= 0.5) {
    faultLocalization = {
      hasFault: true,
      severity: 'warning',
      faultType: 'packet-loss-crc',
      title: `প্যাকেট লস / CRC এরর (${port.crcErrors} CRC · ${packetLossPct}% Loss)`,
      detail: `${port.label} পোর্টে CRC/Drop ত্রুটি পাওয়া গেছে — SFP ট্রান্সসিভার বা প্যাচকর্ড কানেকশন চেক করুন।`,
      estimatedFaultMeter: lengthMeters > 0 ? Math.max(0, lengthMeters - 5) : null,
      faultRangeMinM: lengthMeters > 0 ? Math.max(0, lengthMeters - 20) : null,
      faultRangeMaxM: lengthMeters > 0 ? lengthMeters : null,
      distanceFromOltM: 5,
      faultSpanLabel: `OLT ${port.label} SFP Patch`,
      excessLossDb,
    };
  } else if (pingMode === 'unreachable') {
    faultLocalization = {
      hasFault: true,
      severity: 'warning',
      faultType: 'ping-timeout-unreachable',
      title: 'ক্লাউড সার্ভার থেকে OLT Ping Timeout',
      detail: `${port.label} ফিজিক্যালি Up থাকলেও দূরবর্তী ক্লাউড প্রোব OLT IP-তে পৌঁছাতে পারছে না (লোকাল LAN/ফায়ারওয়াল হতে পারে)।`,
      estimatedFaultMeter: null,
      faultRangeMinM: null,
      faultRangeMaxM: null,
      distanceFromOltM: null,
      faultSpanLabel: 'IP / Firewall Path',
      excessLossDb,
    };
  } else if (!lengthConfigured) {
    faultLocalization = {
      hasFault: false,
      severity: 'unconfigured',
      faultType: 'length-unconfigured',
      title: 'কেবল দৈর্ঘ্য (Meter) সেট করা নেই',
      detail:
        'মূল কোম্পানি থেকে আপনার OLT পর্যন্ত কত মিটার ফাইবার কেবল ও কোথায় কোথায় TG বক্স আছে তা সেট করলে লাইন কাটার সাথে সাথে মিটার হিসাব দেখাবে।',
      estimatedFaultMeter: null,
      faultRangeMinM: null,
      faultRangeMaxM: null,
      distanceFromOltM: null,
      faultSpanLabel: 'Configure Length',
      excessLossDb,
    };
  } else {
    faultLocalization = {
      hasFault: false,
      severity: 'healthy',
      faultType: 'none',
      title: `লাইন সম্পূর্ণ সচল (${lengthMeters.toLocaleString()} m)`,
      detail: `${port.label} স্বাভাবিক গতিতে কাজ করছে (${
        rxPowerDbm !== null ? `RX ${rxPowerDbm.toFixed(2)} dBm` : 'Signal OK'
      }${pingMs !== null ? ` · Ping ${pingMs} ms` : ''})।`,
      estimatedFaultMeter: null,
      faultRangeMinM: null,
      faultRangeMaxM: null,
      distanceFromOltM: null,
      faultSpanLabel: 'Nominal',
      excessLossDb,
    };
  }

  const overallHealth: UplinkTelemetrySummary['overallHealth'] = !isUp
    ? port.description.toLowerCase().includes('standby') && lengthMeters === 0
      ? 'Standby'
      : 'Critical'
    : isOpticalLos
    ? 'Critical'
    : faultSpanCount > 0 ||
      rxWeak ||
      tempHigh ||
      port.crcErrors > 5 ||
      packetLossPct > 1
    ? 'Warning'
    : 'Optimal';

  return {
    port,
    peerName,
    targetIp,
    isFiber,
    isUp,
    lengthMeters,
    lengthKm,
    lengthConfigured,
    lengthSource,
    estimatedOpticalLengthMeters,
    companyTxDbm,
    downloadMbps,
    uploadMbps,
    totalMbps,
    ratedMbps,
    utilizationPct,
    txPowerDbm,
    rxPowerDbm,
    opticalBudgetLossDb,
    expectedBudgetLossDb,
    temperatureC: port.temperatureC,
    voltageV: port.voltageV,
    biasMa: port.biasMa,
    pingMs,
    jitterMs,
    pingMode,
    pingStatus,
    packetLossPct,
    tgBoxes,
    opticalGraphPoints,
    tgPathSummary,
    totalTgLossDb,
    avgTgLossDb,
    maxSingleTgLossDb: Number(maxSingleTgLossDb.toFixed(2)),
    faultSpanCount,
    worstSpanLabel,
    overallHealth,
    hasCustomConfig: Boolean(customConfig),
    tgPowerEstimated,
    faultLocalization,
  };
}
