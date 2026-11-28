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
  tgHops?: UplinkTgHopConfig[];
}

export interface UplinkProbeState {
  reachable?: boolean;
  latencyMs?: number;
  checkedAt?: string;
  error?: string;
}

export interface UplinkTelemetrySummary {
  port: OltPort;
  peerName: string;
  targetIp: string;
  isFiber: boolean;
  isUp: boolean;
  lengthMeters: number;
  lengthKm: number;
  downloadMbps: number;
  uploadMbps: number;
  totalMbps: number;
  ratedMbps: number;
  utilizationPct: number;
  txPowerDbm: number | null;
  rxPowerDbm: number | null;
  opticalBudgetLossDb: number | null;
  temperatureC: number | null;
  voltageV: number | null;
  biasMa: number | null;
  pingMs: number | null;
  pingMode: 'live-probe' | 'link-estimate' | 'down';
  pingStatus: 'Reachable' | 'High Latency' | 'Packet Loss' | 'Link Down';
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
  if (lengthMeters <= 0 && port.status !== 'Up') return [];

  const effectiveLength = Math.max(2, lengthMeters || (port.status === 'Up' ? 18 : 0));
  if (port.media === 'Copper') {
    return [
      {
        id: `${port.id}-tg-1`,
        label: 'TG1 (Patch Panel)',
        location: 'OLT Rack Cat6A Patch',
        distanceMeters: Math.max(1, Math.round(effectiveLength * 0.45)),
        spliceLossDb: 0.1,
      },
      {
        id: `${port.id}-tg-2`,
        label: `TG2 (${peerName})`,
        location: peerName,
        distanceMeters: effectiveLength,
        spliceLossDb: 0.1,
      },
    ];
  }

  if (effectiveLength <= 120) {
    return [
      {
        id: `${port.id}-tg-1`,
        label: 'TG1 (Rack ODF)',
        location: 'OLT Distribution Frame',
        distanceMeters: Math.max(1, Math.round(effectiveLength * 0.4)),
        spliceLossDb: 0.45,
      },
      {
        id: `${port.id}-tg-2`,
        label: `TG2 (${peerName})`,
        location: peerName,
        distanceMeters: effectiveLength,
        spliceLossDb: 0.55,
      },
    ];
  }

  return [
    {
      id: `${port.id}-tg-1`,
      label: 'TG1 (OLT ODF)',
      location: 'OLT Server Room ODF',
      distanceMeters: Math.max(5, Math.round(effectiveLength * 0.25)),
      spliceLossDb: 0.35,
    },
    {
      id: `${port.id}-tg-2`,
      label: 'TG2 (Trunk TJ)',
      location: 'Main Trunk Joint Box',
      distanceMeters: Math.max(10, Math.round(effectiveLength * 0.65)),
      spliceLossDb: 0.4,
    },
    {
      id: `${port.id}-tg-3`,
      label: `TG3 (${peerName})`,
      location: peerName,
      distanceMeters: effectiveLength,
      spliceLossDb: 0.45,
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
    (port.group === 'GE_SFP' || port.group === 'XGE' ? 'Core Router Uplink' : 'Switch Uplink');
  const targetIp = (customConfig?.targetIp || '').trim() || 'Core Gateway';

  const lengthMeters = Math.max(
    0,
    Math.round(
      customConfig?.cableLengthMeters !== undefined &&
        Number.isFinite(customConfig.cableLengthMeters)
        ? customConfig.cableLengthMeters
        : port.measuredCableLengthMeters ?? (isUp ? 18 : 0)
    )
  );
  const lengthKm = Number((lengthMeters / 1000).toFixed(3));

  // On Uplink ports: Rx = ingress traffic downloading from Core into OLT; Tx = egress uploading from OLT to Core
  const downloadMbps = isUp ? Number(Math.max(0, port.rxMbps || 0).toFixed(1)) : 0;
  const uploadMbps = isUp ? Number(Math.max(0, port.txMbps || 0).toFixed(1)) : 0;
  const totalMbps = Number((downloadMbps + uploadMbps).toFixed(1));
  const ratedMbps = parseUplinkRatedSpeedMbps(port.speed);
  const utilizationPct =
    ratedMbps > 0 ? Math.min(100, Number(((totalMbps / ratedMbps) * 100).toFixed(1))) : 0;

  const txPowerDbm =
    port.txPowerDbm !== null && Number.isFinite(port.txPowerDbm) ? Number(port.txPowerDbm.toFixed(2)) : null;
  const rxPowerDbm =
    port.rxPowerDbm !== null && Number.isFinite(port.rxPowerDbm) ? Number(port.rxPowerDbm.toFixed(2)) : null;

  // Compute optical link attenuation when both TX and RX are reported
  const rawOpticalDiff =
    isFiber && txPowerDbm !== null && rxPowerDbm !== null
      ? Number(Math.max(0.2, Math.abs(txPowerDbm - rxPowerDbm)).toFixed(2))
      : null;

  // Ping & packet loss telemetry
  const packetLossPct = !isUp
    ? 100
    : port.packetsRx > 0 && port.dropErrors > 0
    ? Number(Math.min(100, (port.dropErrors / Math.max(200, port.packetsRx)) * 100).toFixed(3))
    : port.dropErrors > 0
    ? 0.02
    : 0;

  const propagationDelayMs = (lengthMeters / 1000) * 0.01;
  const errorPenaltyMs = port.crcErrors * 0.4 + port.dropErrors * 0.2;
  let pingMs: number | null = null;
  let pingMode: UplinkTelemetrySummary['pingMode'] = 'down';
  if (isUp) {
    if (probe?.reachable && typeof probe.latencyMs === 'number' && probe.latencyMs > 0) {
      pingMs = Number(
        Math.max(0.5, Math.min(80, probe.latencyMs) + propagationDelayMs + errorPenaltyMs).toFixed(1)
      );
      pingMode = 'live-probe';
    } else {
      const baseRtt = isFiber ? 1.4 : 1.1;
      pingMs = Number((baseRtt + propagationDelayMs + errorPenaltyMs).toFixed(1));
      pingMode = 'link-estimate';
    }
  }

  const pingStatus: UplinkTelemetrySummary['pingStatus'] = !isUp
    ? 'Link Down'
    : packetLossPct > 1
    ? 'Packet Loss'
    : pingMs !== null && pingMs > 20
    ? 'High Latency'
    : 'Reachable';

  // Build TG-to-TG span segments
  const configuredHops =
    customConfig?.tgHops && customConfig.tgHops.length > 0
      ? customConfig.tgHops
      : buildDefaultUplinkTgHops(port, lengthMeters, peerName);

  const tgBoxes: TjBoxTelemetry[] = [];
  const startPowerDbm =
    txPowerDbm !== null
      ? txPowerDbm
      : isFiber
      ? isUp
        ? -3.0
        : -4.2
      : 0;

  const opticalGraphPoints: OpticalGraphPoint[] =
    configuredHops.length > 0
      ? [
          {
            step: 0,
            label: `OLT ${port.label}`,
            distanceMeters: 0,
            powerDbm: Number(startPowerDbm.toFixed(2)),
            expectedDbm: Number(startPowerDbm.toFixed(2)),
            hopLossDb: 0,
            stageType: 'OLT',
          },
        ]
      : [];

  let runningPower = startPowerDbm;
  let runningExpected = startPowerDbm;
  let prevDist = 0;

  // Match total optical attenuation across hops when RX is present
  const expectedBaseTotal =
    configuredHops.reduce((sum, hop) => sum + (hop.spliceLossDb ?? 0.35), 0) +
    (lengthMeters / 1000) * 0.35;
  const targetTotalLoss =
    rawOpticalDiff !== null && isUp ? Math.max(expectedBaseTotal, rawOpticalDiff) : expectedBaseTotal;
  const extraLinkLoss = Math.max(0, targetTotalLoss - expectedBaseTotal);

  let maxSingleTgLossDb = 0;
  let totalTgLossDb = 0;
  let faultSpanCount = 0;
  let worstSpanLabel = configuredHops.length > 0 ? 'Nominal' : 'Not Configured';

  configuredHops.forEach((hop, idx) => {
    const hopDist = Math.max(prevDist + 1, Math.round(hop.distanceMeters || prevDist + 1));
    const spanMeters = Math.max(1, hopDist - prevDist);
    const fiberLoss = isFiber ? (spanMeters / 1000) * 0.35 : 0.05;
    const baseSplice = hop.spliceLossDb ?? (isFiber ? 0.35 : 0.1);
    const isLast = idx === configuredHops.length - 1;
    const extraHere = isLast ? extraLinkLoss : extraLinkLoss * (1 / Math.max(1, configuredHops.length)) * 0.4;
    const hopLossDb = !isUp && isLast && lengthMeters > 0
      ? Number(Math.max(12.0, fiberLoss + baseSplice + 12).toFixed(2))
      : Number((fiberLoss + baseSplice + extraHere).toFixed(2));
    const expectedHopLoss = Number((fiberLoss + baseSplice).toFixed(2));

    const inPowerDbm = Number(runningPower.toFixed(2));
    const outPowerDbm = Number((inPowerDbm - hopLossDb).toFixed(2));
    runningPower = outPowerDbm;
    runningExpected = Number((runningExpected - expectedHopLoss).toFixed(2));

    const status: TjBoxTelemetry['status'] =
      !isUp && isLast && lengthMeters > 0
        ? 'Cut / LOS'
        : hopLossDb > 2.0 || (isFiber && outPowerDbm < -24)
        ? 'High Loss'
        : 'OK';

    if (status === 'Cut / LOS' || status === 'High Loss') {
      faultSpanCount++;
    }

    totalTgLossDb += hopLossDb;
    if (hopLossDb > maxSingleTgLossDb) {
      maxSingleTgLossDb = hopLossDb;
      const fromLabel = idx === 0 ? `OLT ${port.label}` : configuredHops[idx - 1].label.split(' ')[0];
      const toLabel = hop.label.split(' ')[0];
      worstSpanLabel = `${fromLabel} → ${toLabel} (${hopDist}m)`;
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
          ? 'এই আপলিংক সেগমেন্টে লিংক ডাউন বা ফাইবার LOS!'
          : status === 'High Loss'
          ? 'আপলিংক পাথ বা প্যাচকর্ডে অ্যাটেনুয়েশন বেশি।'
          : 'আপলিংক ফাইবার স্প্যান ও জয়েন্ট স্বাভাবিক।',
    });

    opticalGraphPoints.push({
      step: idx + 1,
      label: hop.label.split(' ')[0],
      distanceMeters: hopDist,
      powerDbm: outPowerDbm,
      expectedDbm: runningExpected,
      hopLossDb,
      stageType: isLast ? 'ONU' : 'TJ',
    });

    prevDist = hopDist;
  });

  totalTgLossDb = Number(totalTgLossDb.toFixed(2));
  const avgTgLossDb =
    tgBoxes.length > 0 ? Number((totalTgLossDb / tgBoxes.length).toFixed(2)) : 0;

  const tgPathSummary =
    tgBoxes.length > 0
      ? [`OLT ${port.label}`, ...tgBoxes.map((b) => b.name.split(' ')[0])].join(' → ')
      : isUp
      ? `OLT ${port.label} → ${peerName}`
      : 'Standby / No Trunk Configured';

  const opticalBudgetLossDb =
    rawOpticalDiff !== null
      ? rawOpticalDiff
      : tgBoxes.length > 0 && isFiber
      ? totalTgLossDb
      : null;

  const tempHigh = port.temperatureC !== null && port.temperatureC >= 65;
  const rxWeak = isFiber && isUp && rxPowerDbm !== null && rxPowerDbm < -24;

  const overallHealth: UplinkTelemetrySummary['overallHealth'] = !isUp
    ? port.description.toLowerCase().includes('standby') ||
      port.description.toLowerCase().includes('copper') ||
      lengthMeters === 0
      ? 'Standby'
      : 'Critical'
    : faultSpanCount > 0 || rxWeak || tempHigh || port.crcErrors > 5 || packetLossPct > 1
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
    downloadMbps,
    uploadMbps,
    totalMbps,
    ratedMbps,
    utilizationPct,
    txPowerDbm,
    rxPowerDbm,
    opticalBudgetLossDb,
    temperatureC: port.temperatureC,
    voltageV: port.voltageV,
    biasMa: port.biasMa,
    pingMs,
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
  };
}
