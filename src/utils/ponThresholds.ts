import { OltPort, OnuDevice, PonPortThreshold, PonThresholdConfig } from '../types/olt';

export const DEFAULT_PON_THRESHOLDS: PonThresholdConfig = {
  defaultMinRxDbm: -25,
  defaultMaxRxDbm: -8,
  defaultMaxMbps: 800,
  perPon: {},
};

export const PON_THRESHOLD_STORAGE_KEY = 'olt_pon_thresholds_v1';

export function loadPonThresholds(): PonThresholdConfig {
  try {
    const raw = localStorage.getItem(PON_THRESHOLD_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PonThresholdConfig>;
      return {
        defaultMinRxDbm:
          typeof parsed.defaultMinRxDbm === 'number' && Number.isFinite(parsed.defaultMinRxDbm)
            ? parsed.defaultMinRxDbm
            : DEFAULT_PON_THRESHOLDS.defaultMinRxDbm,
        defaultMaxRxDbm:
          typeof parsed.defaultMaxRxDbm === 'number' && Number.isFinite(parsed.defaultMaxRxDbm)
            ? parsed.defaultMaxRxDbm
            : DEFAULT_PON_THRESHOLDS.defaultMaxRxDbm,
        defaultMaxMbps:
          typeof parsed.defaultMaxMbps === 'number' && Number.isFinite(parsed.defaultMaxMbps)
            ? parsed.defaultMaxMbps
            : DEFAULT_PON_THRESHOLDS.defaultMaxMbps,
        perPon: parsed.perPon && typeof parsed.perPon === 'object' ? parsed.perPon : {},
      };
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_PON_THRESHOLDS;
}

export function savePonThresholds(config: PonThresholdConfig): void {
  try {
    localStorage.setItem(PON_THRESHOLD_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore storage errors
  }
}

export function getEffectivePonThreshold(
  config: PonThresholdConfig,
  ponId: string
): PonPortThreshold {
  const override = config.perPon[ponId] || {};
  return {
    minRxDbm:
      typeof override.minRxDbm === 'number' && Number.isFinite(override.minRxDbm)
        ? override.minRxDbm
        : config.defaultMinRxDbm,
    maxRxDbm:
      typeof override.maxRxDbm === 'number' && Number.isFinite(override.maxRxDbm)
        ? override.maxRxDbm
        : config.defaultMaxRxDbm,
    maxMbps:
      typeof override.maxMbps === 'number' && Number.isFinite(override.maxMbps)
        ? override.maxMbps
        : config.defaultMaxMbps,
  };
}

export interface PonThresholdEvaluation {
  ponId: string;
  threshold: PonPortThreshold;
  downMbps: number;
  upMbps: number;
  aggregateMbps: number;
  mbpsExceeded: boolean;
  portRxOutOfRange: boolean;
  weakOnusCount: number;
  overloadOnusCount: number;
  worstOnuRxDbm: number | null;
  avgOnuRxDbm: number | null;
  rxDbmBreached: boolean;
  sfpIssueReasons: string[];
  hasSfpIssue: boolean;
  hasAlert: boolean;
  alertSummary: string[];
}

export function evaluatePonPort(
  port: OltPort,
  portOnus: OnuDevice[],
  config: PonThresholdConfig
): PonThresholdEvaluation {
  const threshold = getEffectivePonThreshold(config, port.id);
  const activeOnus = portOnus.filter((o) => o.status === 'Online' && o.active);
  const onuDown = activeOnus.reduce((s, o) => s + (o.rxMbps || 0), 0);
  const onuUp = activeOnus.reduce((s, o) => s + (o.txMbps || 0), 0);

  const downMbps = port.status === 'Up' ? (port.txMbps > 0 ? port.txMbps : onuDown) : 0;
  const upMbps = port.status === 'Up' ? (port.rxMbps > 0 ? port.rxMbps : onuUp) : 0;
  const aggregateMbps = Number((downMbps + upMbps).toFixed(1));

  const mbpsExceeded = port.status === 'Up' && aggregateMbps > threshold.maxMbps;

  const rxValues = portOnus
    .map((o) => o.rxPowerDbm)
    .filter((v): v is number => v !== null && Number.isFinite(v));

  const weakOnusCount = rxValues.filter((v) => v < threshold.minRxDbm).length;
  const overloadOnusCount = rxValues.filter((v) => v > threshold.maxRxDbm).length;
  const worstOnuRxDbm = rxValues.length > 0 ? Math.min(...rxValues) : null;
  const avgOnuRxDbm =
    rxValues.length > 0
      ? Number((rxValues.reduce((s, v) => s + v, 0) / rxValues.length).toFixed(2))
      : null;

  const portRxOutOfRange =
    port.status === 'Up' &&
    port.rxPowerDbm !== null &&
    (port.rxPowerDbm < threshold.minRxDbm - 4 || port.rxPowerDbm > threshold.maxRxDbm);

  const rxDbmBreached = weakOnusCount > 0 || overloadOnusCount > 0 || portRxOutOfRange;

  const sfpIssueReasons: string[] = [];
  if (port.status !== 'Up' && portOnus.length > 0) {
    sfpIssueReasons.push(`SFP Port ${port.status}`);
  }
  if (port.txPowerDbm !== null && port.txPowerDbm < 1.5) {
    sfpIssueReasons.push(`Low SFP Tx (${port.txPowerDbm.toFixed(1)} dBm)`);
  }
  if (port.rxPowerDbm !== null && port.rxPowerDbm < threshold.minRxDbm - 4) {
    sfpIssueReasons.push(`Weak OLT Rx (${port.rxPowerDbm.toFixed(1)} dBm)`);
  }
  if (port.temperatureC !== null && port.temperatureC > 60) {
    sfpIssueReasons.push(`High SFP Temp (${port.temperatureC.toFixed(1)}°C)`);
  }
  if (port.biasMa !== null && port.biasMa > 65) {
    sfpIssueReasons.push(`High Laser Bias (${port.biasMa.toFixed(1)} mA)`);
  }
  if (port.crcErrors > 0 || port.dropErrors > 0) {
    sfpIssueReasons.push(`CRC/Drop Errors (${port.crcErrors}/${port.dropErrors})`);
  }

  const losCount = portOnus.filter((o) => o.status === 'LOS' || o.status === 'Offline').length;
  const highLossOnus = portOnus.filter((o) => o.status === 'Online' && o.packetLossPct > 1).length;
  if (highLossOnus > 0) {
    sfpIssueReasons.push(`${highLossOnus} ONU Ping Loss >1%`);
  }
  if (losCount > 0 && portOnus.length > 0 && losCount === portOnus.length) {
    sfpIssueReasons.push('All ONUs Offline/LOS');
  }

  const alertSummary: string[] = [];
  if (mbpsExceeded) {
    alertSummary.push(`Traffic ${aggregateMbps.toFixed(0)} > ${threshold.maxMbps} Mbps`);
  }
  if (weakOnusCount > 0) {
    alertSummary.push(`${weakOnusCount} ONU < ${threshold.minRxDbm} dBm`);
  }
  if (overloadOnusCount > 0) {
    alertSummary.push(`${overloadOnusCount} ONU > ${threshold.maxRxDbm} dBm`);
  }
  if (portRxOutOfRange && port.rxPowerDbm !== null) {
    alertSummary.push(`SFP Rx ${port.rxPowerDbm.toFixed(1)} dBm`);
  }

  const hasSfpIssue = sfpIssueReasons.length > 0;
  const hasAlert = mbpsExceeded || rxDbmBreached;

  return {
    ponId: port.id,
    threshold,
    downMbps: Number(downMbps.toFixed(1)),
    upMbps: Number(upMbps.toFixed(1)),
    aggregateMbps,
    mbpsExceeded,
    portRxOutOfRange,
    weakOnusCount,
    overloadOnusCount,
    worstOnuRxDbm,
    avgOnuRxDbm,
    rxDbmBreached,
    sfpIssueReasons,
    hasSfpIssue,
    hasAlert,
    alertSummary,
  };
}
